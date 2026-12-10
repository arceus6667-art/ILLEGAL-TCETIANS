"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildAdminAuditDoc = buildAdminAuditDoc;
exports.recordAdminAuditLog = recordAdminAuditLog;
const firestore_1 = require("firebase-admin/firestore");
const validation_1 = require("./validation");
function buildAdminAuditDoc(input) {
    const nowMs = input.nowMs ?? Date.now();
    const ts = nowMs.toString(36).toUpperCase();
    const rnd = Math.random().toString(36).slice(2, 7).toUpperCase();
    const auditId = `AUD-${ts}-${rnd}`.replace(/[^a-zA-Z0-9_-]/g, '');
    return {
        auditId,
        payload: {
            auditId,
            actorUid: (0, validation_1.clampText)(input.actorUid, 128),
            actorEmail: (0, validation_1.clampText)(input.actorEmail.toLowerCase(), 254),
            action: (0, validation_1.clampText)(input.action, 64),
            targetCollection: (0, validation_1.clampText)(input.targetCollection, 48),
            targetId: (0, validation_1.clampText)(input.targetId, 128),
            reason: (0, validation_1.clampText)(input.reason ?? '', 300),
            summary: (0, validation_1.clampText)(input.summary, 300),
            createdAtMs: nowMs,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        },
    };
}
async function recordAdminAuditLog(db, input) {
    const { auditId, payload } = buildAdminAuditDoc(input);
    await db.doc(`adminAuditLogs/${auditId}`).set(payload);
    return auditId;
}
//# sourceMappingURL=audit.js.map