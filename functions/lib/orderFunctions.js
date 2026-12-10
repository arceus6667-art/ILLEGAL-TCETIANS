"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.executePlaceOrderTransaction = executePlaceOrderTransaction;
exports.executeOrderTransitionTransaction = executeOrderTransitionTransaction;
exports.createOrderFunctions = createOrderFunctions;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const catalogEngine_1 = require("./catalogEngine");
const validation_1 = require("./validation");
const audit_1 = require("./audit");
const REGION = 'asia-south1';
function safeId(prefix) {
    const ts = Date.now().toString(36).toUpperCase();
    const rnd = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `${prefix}-${ts}-${rnd}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
function sanitizeKey(raw) {
    return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}
/**
 * Pure transactional order placement core (exported so unit/emulator tests can exercise
 * duplicate submissions, insufficient balance, rush math, and concurrent wallet debits).
 */
async function executePlaceOrderTransaction(params) {
    const { db, uid, quoteId, idempotencyKey } = params;
    const nowMs = params.nowMs ?? Date.now();
    const cleanKey = sanitizeKey(idempotencyKey);
    if (!cleanKey || cleanKey.length < 6) {
        throw new https_1.HttpsError('invalid-argument', 'A valid idempotencyKey (min 6 chars) is required.');
    }
    const idemRef = db.doc(`orderIdempotency/${uid}_${cleanKey}`);
    const quoteRef = db.doc(`quotes/${quoteId}`);
    const walletRef = db.doc(`wallets/${uid}`);
    const userRef = db.doc(`users/${uid}`);
    const configRef = db.doc('catalogConfig/active');
    const approvalRef = db.doc(`studentApprovals/${uid}`);
    return await db.runTransaction(async (tx) => {
        const [idemSnap, approvalSnap, quoteSnap, walletSnap, userSnap, configSnap] = await Promise.all([
            tx.get(idemRef),
            tx.get(approvalRef),
            tx.get(quoteRef),
            tx.get(walletRef),
            tx.get(userRef),
            tx.get(configRef),
        ]);
        // 1. Idempotency check: repeat submissions return the exact original order
        if (idemSnap.exists) {
            const existingOrderId = String(idemSnap.data()?.orderId ?? '');
            const existingOrderSnap = await tx.get(db.doc(`orders/${existingOrderId}`));
            if (existingOrderSnap.exists) {
                return {
                    order: existingOrderSnap.data(),
                    duplicate: true,
                };
            }
        }
        // 2. Enforce server-side active student approval inside transaction
        if (!approvalSnap.exists || approvalSnap.data()?.status !== 'approved') {
            throw new https_1.HttpsError('permission-denied', 'Active approved student status is required to place orders.');
        }
        // 3. Validate server-issued quote ownership, status, and expiry
        if (!quoteSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Official quote not found.');
        }
        const quote = quoteSnap.data();
        if (quote.uid !== uid) {
            throw new https_1.HttpsError('permission-denied', 'Quote belongs to another student.');
        }
        if (quote.status !== 'issued') {
            throw new https_1.HttpsError('failed-precondition', 'This quote has already been used or expired. Generate a fresh quote.');
        }
        if (Number(quote.expiresAtMs ?? 0) < nowMs) {
            tx.update(quoteRef, { status: 'expired', updatedAt: firestore_1.FieldValue.serverTimestamp() });
            throw new https_1.HttpsError('failed-precondition', 'Quote expired. Refresh the official quote before confirming.');
        }
        // 4. Verify Standard & Rush capacity atomically
        if (configSnap.exists) {
            const cap = configSnap.data()?.capacity ?? {};
            if (quote.deliveryTier === 'rush') {
                const slotsLeft = Number(cap.rushSlotsRemaining ?? 0);
                if (!cap.rushEnabled || slotsLeft <= 0) {
                    throw new https_1.HttpsError('failed-precondition', 'Rush capacity is no longer available. Generate a standard 24-hour quote.');
                }
                tx.update(configRef, {
                    'capacity.rushSlotsRemaining': slotsLeft - 1,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
            }
            else if (cap.standardEnabled === false ||
                (typeof cap.standardSlotsRemaining === 'number' &&
                    Number(cap.standardSlotsRemaining) <= 0)) {
                throw new https_1.HttpsError('failed-precondition', 'Standard daily delivery capacity is currently full.');
            }
            else if (typeof cap.standardSlotsRemaining === 'number') {
                tx.update(configRef, {
                    'capacity.standardSlotsRemaining': Math.max(0, Number(cap.standardSlotsRemaining) - 1),
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
            }
        }
        // 5. Verify Smash Coins balance inside transaction
        const totalCoins = Number(quote.totalCoins);
        const currentBalance = walletSnap.exists
            ? Number(walletSnap.data()?.balanceCoins ?? 0)
            : Number(userSnap.data()?.smashCoins ?? 0);
        if (currentBalance < totalCoins) {
            const shortfallCoins = totalCoins - currentBalance;
            throw new https_1.HttpsError('failed-precondition', `INSUFFICIENT_BALANCE:${shortfallCoins}:${currentBalance}:${totalCoins}`, {
                code: 'INSUFFICIENT_BALANCE',
                shortfallCoins,
                balanceCoins: currentBalance,
                totalCoins,
            });
        }
        const nextBalance = currentBalance - totalCoins;
        const orderId = safeId('ORD');
        const debitTxId = `DEBIT_${orderId}`;
        const serverNow = firestore_1.FieldValue.serverTimestamp();
        const snapshot = {
            academicYear: String(quote.academicYear ?? ''),
            departmentName: String(quote.departmentName ?? 'Engineering Sciences and Humanities'),
            branchId: String(quote.branchId ?? 'fe-common'),
            semester: String(quote.semester ?? 'Sem 1'),
            slot: quote.slot,
            subjectId: String(quote.subjectId ?? ''),
            subjectCode: String(quote.subjectCode ?? ''),
            subjectName: String(quote.subjectName ?? ''),
            serviceId: String(quote.serviceId ?? ''),
            serviceTitle: String(quote.serviceTitle ?? ''),
            variantId: String(quote.variantId ?? ''),
            variantLabel: String(quote.variantLabel ?? ''),
            pricingMode: quote.pricingMode,
            pageCount: quote.pageCount ?? null,
            baseServiceCoins: Number(quote.baseServiceCoins ?? 0),
            deliveryTier: quote.deliveryTier,
            rushMultiplierApplied: Number(quote.rushMultiplierApplied ?? 1),
            serviceCoinsAfterTier: Number(quote.serviceCoinsAfterTier ?? 0),
            paperOption: quote.paperOption,
            paperCoins: Number(quote.paperCoins ?? 0),
            paperSpecSummary: String(quote.paperSpecSummary ?? ''),
            totalCoins,
            deliveryPromiseLabel: String(quote.deliveryPromiseLabel ?? ''),
            deliveryHours: Number(quote.deliveryHours ?? 24),
            catalogVersion: Number(quote.catalogVersion ?? 1),
        };
        const orderDoc = {
            orderId,
            quoteId,
            idempotencyKey: cleanKey,
            userId: uid,
            studentName: params.studentName,
            studentEmail: params.studentEmail,
            division: params.division,
            rollNumber: params.rollNumber,
            notes: params.notes,
            snapshot,
            totalCoins,
            debitTxId,
            refunded: false,
            refundTxId: null,
            status: 'requested',
            statusNote: 'Order requested and Smash Coins debited. Awaiting coordinator confirmation.',
            confirmedAtMs: null,
            paperHandoverAtMs: null,
            clockStartedAtMs: null,
            dueAtMs: null,
            dueAtKolkataLabel: null,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
            createdAt: serverNow,
            updatedAt: serverNow,
        };
        // 6. Atomic debit + append-only ledger + immutable snapshot order + quote consume + idempotency lock
        tx.set(walletRef, {
            uid,
            balanceCoins: nextBalance,
            sandboxBalanceCoins: walletSnap.exists
                ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0)
                : 0,
            lifetimeTopupCoins: walletSnap.exists
                ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0)
                : 0,
            lifetimeSpentCoins: (walletSnap.exists ? Number(walletSnap.data()?.lifetimeSpentCoins ?? 0) : 0) +
                totalCoins,
            lifetimeRefundedCoins: walletSnap.exists
                ? Number(walletSnap.data()?.lifetimeRefundedCoins ?? 0)
                : 0,
            updatedAt: serverNow,
        }, { merge: true });
        if (userSnap.exists) {
            tx.update(userRef, {
                smashCoins: nextBalance,
                updatedAt: serverNow,
            });
        }
        tx.set(db.doc(`coinTransactions/${debitTxId}`), {
            txId: debitTxId,
            userId: uid,
            orderId,
            type: 'purchase_debit',
            amount: -totalCoins,
            balanceAfter: nextBalance,
            description: `${snapshot.serviceTitle} (${snapshot.subjectCode} · ${snapshot.variantLabel})`,
            createdAt: serverNow,
        });
        tx.set(db.doc(`orders/${orderId}`), orderDoc);
        tx.update(quoteRef, {
            status: 'consumed',
            orderId,
            updatedAt: serverNow,
        });
        tx.set(idemRef, {
            uid,
            idempotencyKey: cleanKey,
            orderId,
            quoteId,
            createdAt: serverNow,
        });
        return { order: orderDoc, duplicate: false };
    });
}
/**
 * Pure transactional order lifecycle transition & exactly-once refund core.
 */
async function executeOrderTransitionTransaction(params) {
    const { db, callerUid, callerIsAdmin, orderId, targetStatus } = params;
    const nowMs = params.nowMs ?? Date.now();
    const orderRef = db.doc(`orders/${orderId}`);
    return await db.runTransaction(async (tx) => {
        const jobRef = db.doc(`partnerJobs/${orderId}`);
        const [orderSnap, jobSnap] = await Promise.all([tx.get(orderRef), tx.get(jobRef)]);
        if (!orderSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Order not found.');
        }
        const order = orderSnap.data();
        const currentStatus = order.status;
        const ownerUid = String(order.userId);
        const snapshot = order.snapshot;
        if (!callerIsAdmin) {
            const studentCanCancel = ownerUid === callerUid &&
                targetStatus === 'cancelled' &&
                (currentStatus === 'requested' || currentStatus === 'awaiting_paper');
            if (!studentCanCancel) {
                throw new https_1.HttpsError('permission-denied', 'Students may only cancel their own Requested or Awaiting Paper orders.');
            }
        }
        // For student-supplied paper, confirming transitions directly to awaiting_paper
        let resolvedTarget = targetStatus;
        if (currentStatus === 'requested' &&
            targetStatus === 'confirmed' &&
            snapshot.paperOption === 'student_supplied') {
            resolvedTarget = 'awaiting_paper';
        }
        if (!(0, catalogEngine_1.isValidOrderTransition)(currentStatus, resolvedTarget)) {
            throw new https_1.HttpsError('failed-precondition', `Invalid status transition from "${currentStatus}" to "${resolvedTarget}".`);
        }
        let confirmedAtMs = typeof order.confirmedAtMs === 'number' ? order.confirmedAtMs : null;
        let paperHandoverAtMs = typeof order.paperHandoverAtMs === 'number' ? order.paperHandoverAtMs : null;
        if ((resolvedTarget === 'confirmed' || resolvedTarget === 'awaiting_paper') &&
            !confirmedAtMs) {
            confirmedAtMs = nowMs;
        }
        if (currentStatus === 'awaiting_paper' &&
            resolvedTarget === 'in_progress' &&
            !paperHandoverAtMs) {
            paperHandoverAtMs = nowMs;
            if (!confirmedAtMs)
                confirmedAtMs = nowMs;
        }
        const clock = (0, catalogEngine_1.computeServerDeliveryClock)({
            paperOption: snapshot.paperOption,
            deliveryHours: Number(snapshot.deliveryHours || 24),
            confirmedAtMs,
            paperHandoverAtMs,
        });
        const serverNow = firestore_1.FieldValue.serverTimestamp();
        let refunded = Boolean(order.refunded);
        let refundTxId = order.refundTxId || null;
        let refundAmount = 0;
        // Eligible rejection or cancellation reverses original debit EXACTLY ONCE
        if (resolvedTarget === 'rejected' || resolvedTarget === 'cancelled') {
            const deterministicRefundId = `REFUND_${orderId}`;
            const refundRef = db.doc(`coinTransactions/${deterministicRefundId}`);
            const walletRef = db.doc(`wallets/${ownerUid}`);
            const userRef = db.doc(`users/${ownerUid}`);
            const [refundSnap, walletSnap, userSnap] = await Promise.all([
                tx.get(refundRef),
                tx.get(walletRef),
                tx.get(userRef),
            ]);
            if (!refunded && !refundSnap.exists) {
                const debitAmount = Number(order.totalCoins ?? 0);
                const currentBalance = walletSnap.exists
                    ? Number(walletSnap.data()?.balanceCoins ?? 0)
                    : Number(userSnap.data()?.smashCoins ?? 0);
                const nextBalance = currentBalance + debitAmount;
                tx.set(walletRef, {
                    uid: ownerUid,
                    balanceCoins: nextBalance,
                    sandboxBalanceCoins: walletSnap.exists
                        ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0)
                        : 0,
                    lifetimeTopupCoins: walletSnap.exists
                        ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0)
                        : 0,
                    lifetimeSpentCoins: walletSnap.exists
                        ? Number(walletSnap.data()?.lifetimeSpentCoins ?? 0)
                        : 0,
                    lifetimeRefundedCoins: (walletSnap.exists
                        ? Number(walletSnap.data()?.lifetimeRefundedCoins ?? 0)
                        : 0) + debitAmount,
                    updatedAt: serverNow,
                }, { merge: true });
                if (userSnap.exists) {
                    tx.update(userRef, {
                        smashCoins: nextBalance,
                        updatedAt: serverNow,
                    });
                }
                tx.set(refundRef, {
                    txId: deterministicRefundId,
                    userId: ownerUid,
                    orderId,
                    type: 'order_refund',
                    amount: debitAmount,
                    balanceAfter: nextBalance,
                    description: `Refund (${resolvedTarget}) · ${snapshot.serviceTitle}`,
                    createdAt: serverNow,
                });
                refunded = true;
                refundTxId = deterministicRefundId;
                refundAmount = debitAmount;
            }
        }
        const resolvedNote = (0, validation_1.clampText)(params.statusNote, 300) ||
            `Order updated to ${resolvedTarget.replace('_', ' ')}.`;
        tx.update(orderRef, {
            status: resolvedTarget,
            statusNote: resolvedNote,
            confirmedAtMs,
            paperHandoverAtMs,
            clockStartedAtMs: clock.clockStartedAtMs,
            dueAtMs: clock.dueAtMs,
            dueAtKolkataLabel: clock.dueAtKolkataLabel,
            refunded,
            refundTxId,
            updatedAtMs: nowMs,
            updatedAt: serverNow,
        });
        if (jobSnap.exists) {
            const jobStatus = jobSnap.data()?.status;
            const nextJobStatus = resolvedTarget === 'collected' ? 'earned' :
                resolvedTarget === 'rejected' || resolvedTarget === 'cancelled' ? 'cancelled' : jobStatus;
            if (nextJobStatus !== jobStatus) {
                tx.update(jobRef, { status: nextJobStatus, updatedAt: serverNow });
            }
        }
        let auditId = null;
        if (callerIsAdmin) {
            const built = (0, audit_1.buildAdminAuditDoc)({
                actorUid: callerUid,
                actorEmail: params.callerEmail || 'admin@tcetdesk.in',
                action: `order_${resolvedTarget}`,
                targetCollection: 'orders',
                targetId: orderId,
                reason: resolvedNote,
                summary: `Order ${orderId}: ${currentStatus} -> ${resolvedTarget}${refunded && refundAmount > 0 ? ` (refunded ${refundAmount} coins)` : ''}${clock.dueAtKolkataLabel ? ` · due ${clock.dueAtKolkataLabel}` : ''}`,
                nowMs,
            });
            auditId = built.auditId;
            tx.set(db.doc(`adminAuditLogs/${auditId}`), built.payload);
        }
        return {
            orderId,
            status: resolvedTarget,
            refunded,
            refundAmount,
            clockStartedAtMs: clock.clockStartedAtMs,
            dueAtMs: clock.dueAtMs,
            dueAtKolkataLabel: clock.dueAtKolkataLabel,
            auditId,
        };
    });
}
function createOrderFunctions(deps) {
    const { db, requireVerifiedCaller, assertApprovedCaller } = deps;
    const generateOfficialQuote = (0, https_1.onCall)({ region: REGION }, async (request) => {
        const caller = requireVerifiedCaller(request.auth);
        await assertApprovedCaller(caller.uid);
        const body = (request.data ?? {});
        const slot = (0, validation_1.clampText)(body.slot, 16);
        const subjectId = (0, validation_1.clampText)(body.subjectId, 40);
        const serviceId = (0, validation_1.clampText)(body.serviceId, 64);
        const variantId = (0, validation_1.clampText)(body.variantId, 64);
        const deliveryTier = (0, validation_1.clampText)(body.deliveryTier, 16);
        const paperOption = (0, validation_1.clampText)(body.paperOption, 24);
        const pageCount = body.pageCount === null || body.pageCount === undefined
            ? null
            : Number(body.pageCount);
        if (!['physics', 'chemistry'].includes(slot)) {
            throw new https_1.HttpsError('invalid-argument', 'Select physics or chemistry slot.');
        }
        if (!['standard', 'rush'].includes(deliveryTier)) {
            throw new https_1.HttpsError('invalid-argument', 'Select standard or rush delivery.');
        }
        const [configSnap, subjectSnap, serviceSnap] = await Promise.all([
            db.doc('catalogConfig/active').get(),
            db.doc(`catalogSubjects/${subjectId}`).get(),
            db.doc(`catalogServices/${serviceId}`).get(),
        ]);
        if (!configSnap.exists || !subjectSnap.exists || !serviceSnap.exists) {
            throw new https_1.HttpsError('failed-precondition', 'Catalog is not seeded or the selected subject/service does not exist.');
        }
        const config = configSnap.data();
        const subject = subjectSnap.data();
        const service = serviceSnap.data();
        let computed;
        try {
            computed = (0, catalogEngine_1.computeServerQuote)({
                config,
                subject,
                service,
                slot,
                variantId,
                pageCount,
                deliveryTier,
                paperOption,
            });
        }
        catch (err) {
            throw new https_1.HttpsError('failed-precondition', err instanceof Error ? err.message : 'Quote calculation failed.');
        }
        const nowMs = Date.now();
        const quoteId = safeId('QTE');
        const quotePayload = {
            quoteId,
            uid: caller.uid,
            academicYear: config.academicYear,
            departmentId: config.departmentId,
            departmentName: config.departmentName,
            branchId: 'fe-common',
            semester: computed.semester,
            slot,
            subjectId: subject.subjectId,
            subjectCode: subject.code,
            subjectName: subject.fullName,
            serviceId: service.serviceId,
            serviceTitle: service.title,
            variantId: computed.variantId,
            variantLabel: computed.variantLabel,
            pricingMode: service.pricingMode,
            pageCount: computed.pageCount,
            baseServiceCoins: computed.baseServiceCoins,
            deliveryTier,
            rushMultiplierApplied: computed.rushMultiplierApplied,
            serviceCoinsAfterTier: computed.serviceCoinsAfterTier,
            paperOption: computed.paperOption,
            paperCoins: computed.paperCoins,
            paperSpecSummary: computed.paperSpecSummary,
            totalCoins: computed.totalCoins,
            deliveryPromiseLabel: computed.deliveryPromiseLabel,
            deliveryHours: computed.deliveryHours,
            clockRuleSummary: computed.clockRuleSummary,
            catalogVersion: Number(service.catalogVersion ?? config.catalogVersion ?? 1),
            status: 'issued',
            orderId: null,
            createdAtMs: nowMs,
            expiresAtMs: nowMs + catalogEngine_1.QUOTE_TTL_MS,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        };
        await db.doc(`quotes/${quoteId}`).set(quotePayload);
        return { quote: quotePayload };
    });
    const placeServiceOrder = (0, https_1.onCall)({ region: REGION }, async (request) => {
        const caller = requireVerifiedCaller(request.auth);
        await assertApprovedCaller(caller.uid);
        const body = (request.data ?? {});
        const quoteId = (0, validation_1.clampText)(body.quoteId, 64);
        const idempotencyKey = (0, validation_1.clampText)(body.idempotencyKey, 80);
        const division = (0, validation_1.clampText)(body.division, 16);
        const rollNumber = (0, validation_1.clampText)(body.rollNumber, 24);
        const notes = (0, validation_1.clampText)(body.notes, 400);
        if (!quoteId || !division || !rollNumber) {
            throw new https_1.HttpsError('invalid-argument', 'Provide quoteId, division, and rollNumber.');
        }
        const privateSnap = await db.doc(`users/${caller.uid}/private/profile`).get();
        const studentName = (0, validation_1.clampText)(privateSnap.data()?.displayName, 100) ||
            caller.email.split('@')[0] ||
            'TCET Student';
        return await executePlaceOrderTransaction({
            db,
            uid: caller.uid,
            studentEmail: caller.email,
            studentName,
            quoteId,
            idempotencyKey,
            division,
            rollNumber,
            notes,
        });
    });
    const transitionOrderStatus = (0, https_1.onCall)({ region: REGION }, async (request) => {
        const caller = requireVerifiedCaller(request.auth);
        await assertApprovedCaller(caller.uid);
        const callerIsAdmin = caller.isAdmin;
        const body = (request.data ?? {});
        const orderId = (0, validation_1.clampText)(body.orderId, 64);
        const targetStatus = (0, validation_1.clampText)(body.targetStatus, 24);
        const statusNote = (0, validation_1.clampText)(body.statusNote, 300);
        if (!orderId || !targetStatus) {
            throw new https_1.HttpsError('invalid-argument', 'Provide orderId and targetStatus.');
        }
        return await executeOrderTransitionTransaction({
            db,
            callerUid: caller.uid,
            callerEmail: caller.email,
            callerIsAdmin,
            orderId,
            targetStatus,
            statusNote,
        });
    });
    return {
        generateOfficialQuote,
        placeServiceOrder,
        transitionOrderStatus,
    };
}
//# sourceMappingURL=orderFunctions.js.map