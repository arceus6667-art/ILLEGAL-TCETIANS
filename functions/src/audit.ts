import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { clampText } from './validation';

export interface AdminAuditInput {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId: string;
  reason?: string;
  summary: string;
  nowMs?: number;
}

export function buildAdminAuditDoc(input: AdminAuditInput): {
  auditId: string;
  payload: Record<string, unknown>;
} {
  const nowMs = input.nowMs ?? Date.now();
  const ts = nowMs.toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 7).toUpperCase();
  const auditId = `AUD-${ts}-${rnd}`.replace(/[^a-zA-Z0-9_-]/g, '');

  return {
    auditId,
    payload: {
      auditId,
      actorUid: clampText(input.actorUid, 128),
      actorEmail: clampText(input.actorEmail.toLowerCase(), 254),
      action: clampText(input.action, 64),
      targetCollection: clampText(input.targetCollection, 48),
      targetId: clampText(input.targetId, 128),
      reason: clampText(input.reason ?? '', 300),
      summary: clampText(input.summary, 300),
      createdAtMs: nowMs,
      createdAt: FieldValue.serverTimestamp(),
    },
  };
}

export async function recordAdminAuditLog(
  db: Firestore,
  input: AdminAuditInput,
): Promise<string> {
  const { auditId, payload } = buildAdminAuditDoc(input);
  await db.doc(`adminAuditLogs/${auditId}`).set(payload);
  return auditId;
}
