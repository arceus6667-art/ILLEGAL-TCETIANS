"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPartnerFunctions = createPartnerFunctions;
const node_crypto_1 = require("node:crypto");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const audit_1 = require("./audit");
const REGION = 'asia-south1';
function documentId(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
        throw new https_1.HttpsError('invalid-argument', 'Select a valid order and partner.');
    }
    return value;
}
function createPartnerFunctions({ db, requireVerifiedCaller, assertApprovedCaller }) {
    const enrollPartner = (0, https_1.onCall)({ region: REGION }, async ({ auth }) => {
        const caller = requireVerifiedCaller(auth);
        await assertApprovedCaller(caller.uid);
        const partnerRef = db.doc(`partners/${caller.uid}`);
        return db.runTransaction(async (tx) => {
            const previous = await tx.get(partnerRef);
            if (previous.exists)
                return { partnerId: String(previous.get('partnerId')) };
            const partnerId = `DED_SHANA_${(0, node_crypto_1.randomBytes)(5).toString('hex').toUpperCase()}`;
            tx.create(db.doc(`partnerIds/${partnerId}`), { uid: caller.uid });
            tx.create(partnerRef, {
                partnerId,
                email: caller.email,
                createdAt: firestore_1.FieldValue.serverTimestamp(),
            });
            return { partnerId };
        });
    });
    const getPartnerInvite = (0, https_1.onCall)({ region: REGION }, async ({ auth }) => {
        const caller = requireVerifiedCaller(auth);
        await assertApprovedCaller(caller.uid);
        if (!(await db.doc(`partners/${caller.uid}`).get()).exists) {
            throw new https_1.HttpsError('permission-denied', 'Join as a partner to access the invite.');
        }
        const invite = process.env.PARTNER_WHATSAPP_INVITE?.trim() ?? '';
        return { invite: /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+\/?$/.test(invite) ? invite : null };
    });
    const assignPartnerJob = (0, https_1.onCall)({ region: REGION }, async ({ auth, data }) => {
        const caller = requireVerifiedCaller(auth);
        if (!caller.isAdmin)
            throw new https_1.HttpsError('permission-denied', 'Admin privileges required.');
        const orderId = documentId(data?.orderId);
        const partnerUid = documentId(data?.partnerUid);
        await db.runTransaction(async (tx) => {
            const orderRef = db.doc(`orders/${orderId}`);
            const jobRef = db.doc(`partnerJobs/${orderId}`);
            const [orderSnap, partner, approval, existing] = await Promise.all([
                tx.get(orderRef), tx.get(db.doc(`partners/${partnerUid}`)),
                tx.get(db.doc(`studentApprovals/${partnerUid}`)), tx.get(jobRef),
            ]);
            const order = orderSnap.data();
            if (!order || !['confirmed', 'awaiting_paper', 'in_progress'].includes(order.status)) {
                throw new https_1.HttpsError('failed-precondition', 'Confirm the order before assigning a partner.');
            }
            if (!partner.exists || approval.get('status') !== 'approved' || order.userId === partnerUid) {
                throw new https_1.HttpsError('failed-precondition', 'Select an approved partner who did not place the order.');
            }
            if (existing.exists) {
                if (existing.get('partnerUid') === partnerUid)
                    return;
                throw new https_1.HttpsError('already-exists', 'A partner is already assigned to this order.');
            }
            const servicePaise = Math.max(0, Number(order.totalCoins) - Number(order.snapshot?.paperCoins ?? 0)) * 100;
            tx.create(jobRef, {
                orderId,
                partnerUid,
                partnerId: partner.get('partnerId'),
                serviceTitle: String(order.snapshot?.serviceTitle ?? 'Service order'),
                subject: String(order.snapshot?.subjectLabel ?? order.snapshot?.subjectCode ?? ''),
                status: 'assigned',
                sharePaise: Math.round(servicePaise * 0.60),
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            const audit = (0, audit_1.buildAdminAuditDoc)({
                actorUid: caller.uid, actorEmail: caller.email, action: 'partner_job_assigned',
                targetCollection: 'partnerJobs', targetId: orderId, reason: 'Partner assignment',
                summary: `Assigned ${orderId} to ${partner.get('partnerId')}`,
            });
            tx.set(db.doc(`adminAuditLogs/${audit.auditId}`), audit.payload);
        });
        return { ok: true };
    });
    const submitPartnerJob = (0, https_1.onCall)({ region: REGION }, async ({ auth, data }) => {
        const caller = requireVerifiedCaller(auth);
        await assertApprovedCaller(caller.uid);
        const orderId = documentId(data?.orderId);
        const jobRef = db.doc(`partnerJobs/${orderId}`);
        await db.runTransaction(async (tx) => {
            const [job, order] = await Promise.all([tx.get(jobRef), tx.get(db.doc(`orders/${orderId}`))]);
            if (job.get('partnerUid') !== caller.uid) {
                throw new https_1.HttpsError('permission-denied', 'This job is not assigned to your account.');
            }
            if (job.get('status') === 'submitted')
                return;
            if (job.get('status') !== 'assigned' || !['confirmed', 'in_progress'].includes(order.get('status'))) {
                throw new https_1.HttpsError('failed-precondition', 'This job is not open for handoff.');
            }
            tx.update(jobRef, { status: 'submitted', updatedAt: firestore_1.FieldValue.serverTimestamp() });
        });
        return { ok: true };
    });
    return { enrollPartner, getPartnerInvite, assignPartnerJob, submitPartnerJob };
}
//# sourceMappingURL=partnerFunctions.js.map