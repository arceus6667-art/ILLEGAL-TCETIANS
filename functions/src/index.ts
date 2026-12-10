import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  clampText,
  isVerifiedStudentEmail,
  isValidTheme,
  normalizeEmail,
  VALID_SEMESTERS,
  validateServerSocialLinks,
} from './validation';
import { createPartnerFunctions } from './partnerFunctions';
import { createOrderFunctions } from './orderFunctions';
import { createWalletFunctions } from './walletFunctions';
import { buildAdminAuditDoc, recordAdminAuditLog } from './audit';

const app = getApps().length ? getApp() : initializeApp();
const databaseId = process.env.FIRESTORE_DATABASE_ID?.trim();
const db =
  databaseId && databaseId !== '(default)'
    ? getFirestore(app, databaseId)
    : getFirestore(app);
const adminAuth = getAuth(app);

const REGION = 'asia-south1';
const ADMIN_EMAIL = 'admin@skillsetgoedutech.is';

function requireVerifiedCaller(auth: { uid: string; token: Record<string, unknown> } | undefined) {
  if (!auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in with Google first.');
  }
  const email = normalizeEmail(String(auth.token.email ?? ''));
  const emailVerified = auth.token.email_verified === true;
  if (!emailVerified || !email) {
    throw new HttpsError('permission-denied', 'A verified email is required.');
  }
  const provider = (auth.token.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  const isAdmin = email === ADMIN_EMAIL && provider === 'google.com';
  if (!isAdmin && !isVerifiedStudentEmail(email, emailVerified)) {
    throw new HttpsError('permission-denied', 'Use a verified TCET student account.');
  }
  return { uid: auth.uid, email, emailVerified, isAdmin };
}

function assertAdminCaller(caller: ReturnType<typeof requireVerifiedCaller>): void {
  if (!caller.isAdmin) throw new HttpsError('permission-denied', 'Admin privileges required.');
}

async function assertApprovedCaller(uid: string): Promise<void> {
  const approvalDoc = await db.doc(`studentApprovals/${uid}`).get();
  if (!approvalDoc.exists || approvalDoc.data()?.status !== 'approved') {
    throw new HttpsError(
      'permission-denied',
      'Active approved student status is required.',
    );
  }
}

/**
 * Syncs authoritative student/admin approval status and custom claims on sign-in.
 * Enforces personal @tcetmumbai.in eligibility, exact-email allowlist, and suspension persistence.
 */
export const syncStudentAccess = onCall({ region: REGION }, async (request) => {
  const caller = requireVerifiedCaller(
    request.auth as { uid: string; token: Record<string, unknown> } | undefined,
  );

  const isAdmin = caller.isAdmin;

  if (!isAdmin && !isVerifiedStudentEmail(caller.email, caller.emailVerified)) {
    throw new HttpsError(
      'permission-denied',
      'Only verified TCET @tcetmumbai.in accounts are eligible.',
    );
  }

  const approvalRef = db.doc(`studentApprovals/${caller.uid}`);
  const existing = await approvalRef.get();

  if (existing.exists) {
    const data = existing.data()!;
    // Keep custom claims aligned with current Firestore approval record (including suspension)
    await adminAuth.setCustomUserClaims(caller.uid, {
      role: isAdmin ? 'admin' : 'student',
      accessStatus: data.status,
    });
    return { approval: data };
  }

  if (isAdmin) {
    const now = FieldValue.serverTimestamp();
    const record = {
      uid: caller.uid,
      email: caller.email,
      role: 'admin',
      status: 'approved',
      approvalSource: 'bootstrap_admin',
      branch: '',
      semester: '',
      division: '',
      reviewNote: '',
      reviewedBy: 'system',
      createdAt: now,
      updatedAt: now,
    };
    await approvalRef.set(record);
    await adminAuth.setCustomUserClaims(caller.uid, {
      role: 'admin',
      accessStatus: 'approved',
    });
    return { approval: record };
  }

  const allowSnap = await db.doc(`enrollmentAllowlist/${caller.email}`).get();
  if (allowSnap.exists && allowSnap.data()?.active === true) {
    const now = FieldValue.serverTimestamp();
    const record = {
      uid: caller.uid,
      email: caller.email,
      role: 'student',
      status: 'approved',
      approvalSource: 'allowlist',
      branch: '',
      semester: '',
      division: '',
      reviewNote: 'Approved via exact-email allowlist.',
      reviewedBy: 'allowlist',
      createdAt: now,
      updatedAt: now,
    };
    await approvalRef.set(record);
    await adminAuth.setCustomUserClaims(caller.uid, {
      role: 'student',
      accessStatus: 'approved',
    });
    return { approval: record };
  }

  return { approval: null };
});

/**
 * Lets a verified @tcetmumbai.in applicant submit branch, semester, and division for review.
 */
export const submitEnrollmentRequest = onCall(
  { region: REGION },
  async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );

    if (!isVerifiedStudentEmail(caller.email, caller.emailVerified)) {
      throw new HttpsError(
        'permission-denied',
        'Only verified TCET @tcetmumbai.in accounts can request student access.',
      );
    }

    const approvalRef = db.doc(`studentApprovals/${caller.uid}`);
    const existingApproval = await approvalRef.get();
    if (
      existingApproval.exists &&
      existingApproval.data()?.status === 'suspended'
    ) {
      throw new HttpsError(
        'permission-denied',
        'Suspended accounts cannot submit new enrollment requests.',
      );
    }

    const body = (request.data ?? {}) as Record<string, unknown>;
    const fullName = clampText(body.fullName, 100);
    const branch = clampText(body.branch, 40);
    const semester = clampText(body.semester, 16);
    const division = clampText(body.division, 16);
    const admissionRef = clampText(body.admissionRef, 40);
    const reason =
      clampText(body.reason, 400) || 'TCET first-year enrollment verification.';

    if (
      !fullName ||
      !branch ||
      !division ||
      !(VALID_SEMESTERS as readonly string[]).includes(semester)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Provide valid fullName, branch, semester (Sem 1 or Sem 2), and division.',
      );
    }

    const requestId = `REQ-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    const now = FieldValue.serverTimestamp();

    const requestPayload = {
      requestId,
      userId: caller.uid,
      fullName,
      email: caller.email,
      branch,
      semester,
      division,
      admissionRef,
      reason,
      status: 'pending',
      reviewNote: '',
      createdAt: now,
      updatedAt: now,
    };

    const batch = db.batch();
    batch.set(db.doc(`accessRequests/${requestId}`), requestPayload);

    if (!existingApproval.exists) {
      batch.set(approvalRef, {
        uid: caller.uid,
        email: caller.email,
        role: 'student',
        status: 'pending',
        approvalSource: 'request',
        branch,
        semester,
        division,
        reviewNote: '',
        reviewedBy: '',
        createdAt: now,
        updatedAt: now,
      });
    } else if (existingApproval.data()?.status === 'rejected') {
      batch.update(approvalRef, {
        status: 'pending',
        branch,
        semester,
        division,
        reviewNote: '',
        updatedAt: now,
      });
    }

    await batch.commit();
    await adminAuth.setCustomUserClaims(caller.uid, {
      role: 'student',
      accessStatus: 'pending',
    });

    return {
      request: {
        ...requestPayload,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      },
    };
  },
);

/**
 * Admin-only callable to approve, reject, or suspend a student.
 * Suspension revokes refresh tokens AND updates /studentApprovals/{uid} immediately.
 */
export const adminReviewStudentAccess = onCall(
  { region: REGION },
  async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    assertAdminCaller(caller);

    const body = (request.data ?? {}) as Record<string, unknown>;
    const targetUid = clampText(body.targetUid, 128);
    const status = clampText(body.status, 20);
    const reviewNote = clampText(body.reviewNote, 300);
    const requestId = clampText(body.requestId, 64);

    if (!targetUid || !['approved', 'rejected', 'suspended'].includes(status)) {
      throw new HttpsError(
        'invalid-argument',
        'Provide targetUid and status (approved | rejected | suspended).',
      );
    }

    const now = FieldValue.serverTimestamp();
    const batch = db.batch();

    batch.update(db.doc(`studentApprovals/${targetUid}`), {
      status,
      approvalSource: 'admin_review',
      reviewNote,
      reviewedBy: caller.email,
      updatedAt: now,
    });

    if (requestId && status !== 'suspended') {
      batch.update(db.doc(`accessRequests/${requestId}`), {
        status,
        reviewNote,
        updatedAt: now,
      });
    }

    const userSnap = await db.doc(`users/${targetUid}`).get();
    if (userSnap.exists) {
      batch.update(db.doc(`users/${targetUid}`), {
        accessStatus: status,
        updatedAt: now,
      });
    }

    const { auditId, payload: auditPayload } = buildAdminAuditDoc({
      actorUid: caller.uid,
      actorEmail: caller.email,
      action: `student_access_${status}`,
      targetCollection: 'studentApprovals',
      targetId: targetUid,
      reason: reviewNote || `Marked ${status} by coordinator.`,
      summary: `Set student ${targetUid} access status to ${status}${requestId ? ` (request ${requestId})` : ''}.`,
    });
    batch.set(db.doc(`adminAuditLogs/${auditId}`), auditPayload);

    await batch.commit();

    const isTargetAdmin = (await adminAuth.getUser(targetUid)).email?.toLowerCase() === ADMIN_EMAIL;
    await adminAuth.setCustomUserClaims(targetUid, {
      role: isTargetAdmin ? 'admin' : 'student',
      accessStatus: status,
    });

    if (status === 'suspended') {
      await adminAuth.revokeRefreshTokens(targetUid);
    }

    return { ok: true, targetUid, status, auditId };
  },
);

/**
 * Admin-only exact-email allowlist manager.
 */
export const adminManageAllowlist = onCall(
  { region: REGION },
  async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    assertAdminCaller(caller);

    const body = (request.data ?? {}) as Record<string, unknown>;
    const action = clampText(body.action, 16);
    const email = normalizeEmail(String(body.email ?? ''));
    const note = clampText(body.note, 160);

    if (!isVerifiedStudentEmail(email, true)) {
      throw new HttpsError(
        'invalid-argument',
        'Allowlist entries must be valid @tcetmumbai.in addresses.',
      );
    }

    const ref = db.doc(`enrollmentAllowlist/${email}`);
    if (action === 'remove') {
      await ref.delete();
      await recordAdminAuditLog(db, {
        actorUid: caller.uid,
        actorEmail: caller.email,
        action: 'allowlist_remove',
        targetCollection: 'enrollmentAllowlist',
        targetId: email,
        reason: note || 'Removed from enrollment allowlist.',
        summary: `Removed ${email} from exact-email enrollment allowlist.`,
      });
      return { ok: true, action: 'removed', email };
    }

    await ref.set({
      email,
      note,
      addedBy: caller.email,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    });
    await recordAdminAuditLog(db, {
      actorUid: caller.uid,
      actorEmail: caller.email,
      action: 'allowlist_add',
      targetCollection: 'enrollmentAllowlist',
      targetId: email,
      reason: note || 'Added to enrollment allowlist.',
      summary: `Added ${email} to exact-email enrollment allowlist.`,
    });
    return { ok: true, action: 'added', email };
  },
);

/**
 * Server-validated private profile & theme update for approved students.
 * Enforces HTTPS + allowlisted hostnames for LinkedIn, Instagram, Facebook, and Reddit.
 */
export const updateStudentPrivateProfile = onCall(
  { region: REGION },
  async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    await assertApprovedCaller(caller.uid);

    const body = (request.data ?? {}) as Record<string, unknown>;
    const displayName = clampText(body.displayName, 100);
    if (displayName.length < 2) {
      throw new HttpsError(
        'invalid-argument',
        'Display name must be at least 2 characters.',
      );
    }

    const socialCheck = validateServerSocialLinks(body.socialLinks);
    if (!socialCheck.valid) {
      throw new HttpsError(
        'invalid-argument',
        socialCheck.error || 'Invalid social profile URL.',
      );
    }

    if (!isValidTheme(body.theme)) {
      throw new HttpsError(
        'invalid-argument',
        'Theme must be light, dark, midnight, or system.',
      );
    }

    const branch = clampText(body.branch, 40);
    const semester = clampText(body.semester, 16);
    const division = clampText(body.division, 16);
    const rollNumber = clampText(body.rollNumber, 24);
    const phone = clampText(body.phone, 20);
    const now = FieldValue.serverTimestamp();

    const batch = db.batch();
    batch.set(
      db.doc(`users/${caller.uid}/private/profile`),
      {
        uid: caller.uid,
        displayName,
        branch,
        semester,
        division,
        rollNumber,
        phone,
        socialLinks: socialCheck.normalized,
        theme: body.theme,
        updatedAt: now,
      },
      { merge: true },
    );

    batch.set(
      db.doc(`users/${caller.uid}`),
      {
        displayName,
        branch,
        division,
        rollNumber,
        phone,
        updatedAt: now,
      },
      { merge: true },
    );

    await batch.commit();
    return { ok: true };
  },
);

const orderFns = createOrderFunctions({
  db,
  requireVerifiedCaller,
  assertApprovedCaller,
});

const walletFns = createWalletFunctions({
  db,
  requireVerifiedCaller,
  assertApprovedCaller,
});

export const generateOfficialQuote = orderFns.generateOfficialQuote;
export const placeServiceOrder = orderFns.placeServiceOrder;
export const transitionOrderStatus = orderFns.transitionOrderStatus;
export const createTopupIntent = walletFns.createTopupIntent;
export const recheckTopupStatus = walletFns.recheckTopupStatus;
export const cashfreeWebhook = walletFns.cashfreeWebhook;
export const grantEmulatorCoinFixture = walletFns.grantEmulatorCoinFixture;


const partnerFns = createPartnerFunctions({ db, requireVerifiedCaller, assertApprovedCaller });
export const enrollPartner = partnerFns.enrollPartner;
export const getPartnerInvite = partnerFns.getPartnerInvite;
export const assignPartnerJob = partnerFns.assignPartnerJob;
export const submitPartnerJob = partnerFns.submitPartnerJob;

export const requestCertificationCompletion = onCall({ region: REGION }, async (request) => {
  const caller = requireVerifiedCaller(request.auth);
  await assertApprovedCaller(caller.uid);
  const details = clampText(request.data?.details, 1000);
  if (details.length < 10) throw new HttpsError('invalid-argument', 'Describe the request in at least 10 characters.');
  const ref = db.collection('certificationRequests').doc();
  await ref.create({ uid: caller.uid, email: caller.email, details, status: 'requested', createdAt: FieldValue.serverTimestamp() });
  return { requestId: ref.id };
});
