"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CASHFREE_API_VERSION = void 0;
exports.getCashfreeBaseUrl = getCashfreeBaseUrl;
exports.verifyCashfreeWebhookSignature = verifyCashfreeWebhookSignature;
exports.createCashfreeOrderWithRetry = createCashfreeOrderWithRetry;
exports.fetchCashfreeOrder = fetchCashfreeOrder;
exports.fetchCashfreeOrderPayments = fetchCashfreeOrderPayments;
exports.settleTopupTransaction = settleTopupTransaction;
const node_crypto_1 = __importDefault(require("node:crypto"));
const firestore_1 = require("firebase-admin/firestore");
exports.CASHFREE_API_VERSION = '2025-01-01';
function getCashfreeBaseUrl(env) {
    return env === 'production'
        ? 'https://api.cashfree.com/pg'
        : 'https://sandbox.cashfree.com/pg';
}
/**
 * Verifies Cashfree webhook HMAC-SHA256 signature using the EXACT raw request body.
 * Cashfree v2025-01-01 signed payload: `${x-webhook-timestamp}.${rawBody}` (or `${x-webhook-timestamp}${rawBody}` on legacy headers).
 * Always uses crypto.timingSafeEqual to prevent timing side-channels.
 */
function verifyCashfreeWebhookSignature(params) {
    const { rawBody, timestampHeader, signatureHeader, secret } = params;
    if (!rawBody || !timestampHeader || !signatureHeader || !secret) {
        return false;
    }
    const candidates = [
        `${timestampHeader}.${rawBody}`,
        `${timestampHeader}${rawBody}`,
    ];
    const receivedBuf = Buffer.from(signatureHeader.trim(), 'utf8');
    for (const signedPayload of candidates) {
        const computed = node_crypto_1.default
            .createHmac('sha256', secret)
            .update(signedPayload, 'utf8')
            .digest('base64');
        const computedBuf = Buffer.from(computed, 'utf8');
        if (computedBuf.length === receivedBuf.length &&
            node_crypto_1.default.timingSafeEqual(computedBuf, receivedBuf)) {
            return true;
        }
    }
    return false;
}
/**
 * Creates a Cashfree PG Order (`v2025-01-01`) outside any Firestore transaction.
 * Supports safe recoverable retry: if a transient error occurs or Cashfree reports
 * the stable `order_id` already exists (HTTP 409), fetches the existing order session.
 */
async function createCashfreeOrderWithRetry(req) {
    const baseUrl = getCashfreeBaseUrl(req.environment);
    const headers = {
        'Content-Type': 'application/json',
        'x-api-version': exports.CASHFREE_API_VERSION,
        'x-client-id': req.clientId,
        'x-client-secret': req.clientSecret,
    };
    const payload = {
        order_id: req.orderId,
        order_amount: Number((req.amountPaise / 100).toFixed(2)),
        order_currency: 'INR',
        customer_details: {
            customer_id: req.customerUid,
            customer_name: req.customerName,
            customer_email: req.customerEmail,
            customer_phone: req.customerPhone,
        },
        order_meta: {
            return_url: req.returnUrl,
            notify_url: req.notifyUrl,
            payment_methods: 'upi,cc,dc,nb',
        },
        order_note: 'ILLEGAL TCETIANS Smash Coins closed-loop top-up (1 INR = 1 Smash Coin)',
    };
    let lastError = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            const response = await fetch(`${baseUrl}/orders`, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
            });
            if (response.ok) {
                const data = (await response.json());
                if (!data.payment_session_id) {
                    throw new Error('Cashfree response missing payment_session_id.');
                }
                return data;
            }
            // Recoverable duplicate order_id: fetch existing order session
            if (response.status === 409) {
                return await fetchCashfreeOrder({
                    orderId: req.orderId,
                    environment: req.environment,
                    clientId: req.clientId,
                    clientSecret: req.clientSecret,
                });
            }
            if (response.status >= 500 && attempt < 2) {
                await new Promise((r) => setTimeout(r, 350));
                continue;
            }
            const errText = await response.text();
            throw new Error(`Cashfree create order failed (${response.status}): ${errText.slice(0, 200)}`);
        }
        catch (err) {
            lastError = err instanceof Error ? err : new Error(String(err));
            if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 350));
            }
        }
    }
    throw lastError ?? new Error('Cashfree create order failed after retries.');
}
async function fetchCashfreeOrder(params) {
    const baseUrl = getCashfreeBaseUrl(params.environment);
    const res = await fetch(`${baseUrl}/orders/${encodeURIComponent(params.orderId)}`, {
        method: 'GET',
        headers: {
            'x-api-version': exports.CASHFREE_API_VERSION,
            'x-client-id': params.clientId,
            'x-client-secret': params.clientSecret,
        },
    });
    if (!res.ok) {
        throw new Error(`Cashfree fetch order failed (${res.status})`);
    }
    return (await res.json());
}
async function fetchCashfreeOrderPayments(params) {
    const baseUrl = getCashfreeBaseUrl(params.environment);
    const res = await fetch(`${baseUrl}/orders/${encodeURIComponent(params.orderId)}/payments`, {
        method: 'GET',
        headers: {
            'x-api-version': exports.CASHFREE_API_VERSION,
            'x-client-id': params.clientId,
            'x-client-secret': params.clientSecret,
        },
    });
    if (!res.ok) {
        throw new Error(`Cashfree fetch payments failed (${res.status})`);
    }
    const data = (await res.json());
    return Array.isArray(data) ? data : [];
}
/**
 * Shared atomic settlement transaction used by BOTH verified Cashfree webhooks
 * and authenticated `recheckTopupStatus` calls.
 *
 * Guarantees:
 * - Zero external API calls inside the Firestore transaction.
 * - Strict verification of order ID, integer paise amount, INR currency, and environment.
 * - Uniqueness enforced on BOTH `topupIntents/{topupOrderId}` AND `topupSettlements/{providerPaymentId}`.
 * - Safe under duplicate webhooks, out-of-order events, and concurrent service purchases.
 */
async function settleTopupTransaction(db, input) {
    const intentRef = db.doc(`topupIntents/${input.topupOrderId}`);
    const cleanPaymentId = input.providerPaymentId
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '_');
    return await db.runTransaction(async (tx) => {
        const intentSnap = await tx.get(intentRef);
        if (!intentSnap.exists) {
            return {
                outcome: 'mismatch_rejected',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: null,
                reason: 'Top-up intent not found.',
            };
        }
        const intent = intentSnap.data();
        const uid = String(intent.uid);
        const expectedPaise = Number(intent.amountPaise);
        const expectedCoins = Number(intent.expectedCoins);
        const expectedEnv = String(intent.environment);
        const expectedProviderOrderId = String(intent.providerOrderId);
        // Already credited: idempotent no-op (even if out-of-order failed/duplicate webhook arrives later)
        if (intent.status === 'credited') {
            return {
                outcome: 'already_credited',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: intent.ledgerTxId || null,
            };
        }
        // Strict provider order ID, environment, currency, and integer paise verification
        if (input.providerOrderId !== expectedProviderOrderId ||
            input.environment !== expectedEnv ||
            input.reportedCurrency.toUpperCase() !== 'INR') {
            return {
                outcome: 'mismatch_rejected',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: null,
                reason: 'Order ID, environment, or currency mismatch.',
            };
        }
        // Non-success statuses never credit coins
        if (input.reportedStatus === 'PENDING') {
            tx.update(intentRef, {
                status: 'pending_verification',
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return {
                outcome: 'pending_verification',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: null,
            };
        }
        if (input.reportedStatus === 'USER_DROPPED') {
            tx.update(intentRef, {
                status: 'cancelled',
                failureReason: input.failureReason || 'Payment cancelled before completion.',
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return {
                outcome: 'cancelled',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: null,
            };
        }
        if (input.reportedStatus === 'FAILED') {
            tx.update(intentRef, {
                status: 'failed',
                failureReason: input.failureReason || 'Payment failed at Cashfree.',
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return {
                outcome: 'failed',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: null,
            };
        }
        // SUCCESS: require exact integer paise match and non-empty providerPaymentId
        if (!cleanPaymentId || input.reportedAmountPaise !== expectedPaise) {
            tx.update(intentRef, {
                status: 'failed',
                failureReason: `Amount mismatch: expected ${expectedPaise} paise, got ${input.reportedAmountPaise} paise.`,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return {
                outcome: 'mismatch_rejected',
                creditedCoins: 0,
                balanceAfter: null,
                ledgerTxId: null,
                reason: 'Amount mismatch — zero coins credited.',
            };
        }
        // Enforce global uniqueness on providerPaymentId + deterministic ledgerTxId
        const settlementRef = db.doc(`topupSettlements/${expectedEnv}_${cleanPaymentId}`);
        const ledgerTxId = `TOPUP_${input.topupOrderId}`;
        const ledgerRef = db.doc(`coinTransactions/${ledgerTxId}`);
        const walletRef = db.doc(`wallets/${uid}`);
        const userRef = db.doc(`users/${uid}`);
        const [settlementSnap, ledgerSnap, walletSnap, userSnap] = await Promise.all([
            tx.get(settlementRef),
            tx.get(ledgerRef),
            tx.get(walletRef),
            tx.get(userRef),
        ]);
        if (settlementSnap.exists || ledgerSnap.exists) {
            return {
                outcome: 'already_credited',
                creditedCoins: 0,
                balanceAfter: walletSnap.exists
                    ? Number(walletSnap.data()?.balanceCoins ?? 0)
                    : null,
                ledgerTxId,
            };
        }
        const currentBalance = walletSnap.exists
            ? Number(walletSnap.data()?.balanceCoins ?? 0)
            : Number(userSnap.data()?.smashCoins ?? 0);
        const currentSandboxBalance = walletSnap.exists
            ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0)
            : 0;
        const nextBalance = currentBalance + expectedCoins;
        const nextSandboxBalance = expectedEnv === 'sandbox'
            ? currentSandboxBalance + expectedCoins
            : currentSandboxBalance;
        const now = firestore_1.FieldValue.serverTimestamp();
        tx.set(walletRef, {
            uid,
            balanceCoins: nextBalance,
            sandboxBalanceCoins: nextSandboxBalance,
            lifetimeTopupCoins: (walletSnap.exists ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0) : 0) +
                expectedCoins,
            lifetimeSpentCoins: walletSnap.exists
                ? Number(walletSnap.data()?.lifetimeSpentCoins ?? 0)
                : 0,
            lifetimeRefundedCoins: walletSnap.exists
                ? Number(walletSnap.data()?.lifetimeRefundedCoins ?? 0)
                : 0,
            updatedAt: now,
        }, { merge: true });
        if (userSnap.exists) {
            tx.update(userRef, {
                smashCoins: nextBalance,
                updatedAt: now,
            });
        }
        tx.set(ledgerRef, {
            txId: ledgerTxId,
            userId: uid,
            orderId: input.topupOrderId,
            type: 'topup_credit',
            amount: expectedCoins,
            balanceAfter: nextBalance,
            description: `Wallet top-up (₹${expectedCoins} · ${expectedEnv})`,
            environment: expectedEnv,
            providerOrderId: input.providerOrderId,
            providerPaymentId: input.providerPaymentId,
            createdAt: now,
        });
        tx.set(settlementRef, {
            providerPaymentId: input.providerPaymentId,
            topupOrderId: input.topupOrderId,
            providerOrderId: input.providerOrderId,
            uid,
            amountPaise: expectedPaise,
            creditedCoins: expectedCoins,
            environment: expectedEnv,
            bankReference: input.bankReference,
            paymentMethodGroup: input.paymentMethodGroup,
            settledAt: now,
        });
        tx.update(intentRef, {
            status: 'credited',
            cfOrderId: input.cfOrderId || intent.cfOrderId || null,
            providerPaymentId: input.providerPaymentId,
            bankReference: input.bankReference,
            paymentMethodGroup: input.paymentMethodGroup,
            failureReason: null,
            ledgerTxId,
            creditedAt: now,
            updatedAt: now,
        });
        return {
            outcome: 'credited',
            creditedCoins: expectedCoins,
            balanceAfter: nextBalance,
            ledgerTxId,
        };
    });
}
//# sourceMappingURL=cashfree.js.map