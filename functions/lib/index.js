"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requestCertificationCompletion = exports.submitPartnerJob = exports.assignPartnerJob = exports.getPartnerInvite = exports.enrollPartner = exports.grantEmulatorCoinFixture = exports.cashfreeWebhook = exports.recheckTopupStatus = exports.createTopupIntent = exports.transitionOrderStatus = exports.placeServiceOrder = exports.generateOfficialQuote = exports.updateStudentPrivateProfile = exports.adminManageAllowlist = exports.adminReviewStudentAccess = exports.submitEnrollmentRequest = exports.syncStudentAccess = void 0;
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const validation_1 = require("./validation");
const partnerFunctions_1 = require("./partnerFunctions");
const orderFunctions_1 = require("./orderFunctions");
const walletFunctions_1 = require("./walletFunctions");
const audit_1 = require("./audit");
const app = (0, app_1.getApps)().length ? (0, app_1.getApp)() : (0, app_1.initializeApp)();
const databaseId = process.env.FIRESTORE_DATABASE_ID?.trim();
const db = databaseId && databaseId !== '(default)'
    ? (0, firestore_1.getFirestore)(app, databaseId)
    : (0, firestore_1.getFirestore)(app);
const adminAuth = (0, auth_1.getAuth)(app);
const REGION = 'asia-south1';
const ADMIN_EMAIL = 'admin@skillsetgoedutech.is';
function requireVerifiedCaller(auth) {
    if (!auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Sign in with Google first.');
    }
    const email = (0, validation_1.normalizeEmail)(String(auth.token.email ?? ''));
    const emailVerified = auth.token.email_verified === true;
    if (!emailVerified || !email) {
        throw new https_1.HttpsError('permission-denied', 'A verified email is required.');
    }
    const provider = auth.token.firebase?.sign_in_provider;
    const isAdmin = email === ADMIN_EMAIL && provider === 'google.com';
    if (!isAdmin && !(0, validation_1.isVerifiedStudentEmail)(email, emailVerified)) {
        throw new https_1.HttpsError('permission-denied', 'Use a verified TCET student account.');
    }
    return { uid: auth.uid, email, emailVerified, isAdmin };
}
function assertAdminCaller(caller) {
    if (!caller.isAdmin)
        throw new https_1.HttpsError('permission-denied', 'Admin privileges required.');
}
async function assertApprovedCaller(uid) {
    const approvalDoc = await db.doc(`studentApprovals/${uid}`).get();
    if (!approvalDoc.exists || approvalDoc.data()?.status !== 'approved') {
        throw new https_1.HttpsError('permission-denied', 'Active approved student status is required.');
    }
}
/**
 * Syncs authoritative student/admin approval status and custom claims on sign-in.
 * Enforces personal @tcetmumbai.in eligibility, exact-email allowlist, and suspension persistence.
 */
exports.syncStudentAccess = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(request.auth);
    const isAdmin = caller.isAdmin;
    if (!isAdmin && !(0, validation_1.isVerifiedStudentEmail)(caller.email, caller.emailVerified)) {
        throw new https_1.HttpsError('permission-denied', 'Only verified TCET @tcetmumbai.in accounts are eligible.');
    }
    const approvalRef = db.doc(`studentApprovals/${caller.uid}`);
    const existing = await approvalRef.get();
    if (existing.exists) {
        const data = existing.data();
        // Keep custom claims aligned with current Firestore approval record (including suspension)
        await adminAuth.setCustomUserClaims(caller.uid, {
            role: isAdmin ? 'admin' : 'student',
            accessStatus: data.status,
        });
        return { approval: data };
    }
    if (isAdmin) {
        const now = firestore_1.FieldValue.serverTimestamp();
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
        const now = firestore_1.FieldValue.serverTimestamp();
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
exports.submitEnrollmentRequest = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(request.auth);
    if (!(0, validation_1.isVerifiedStudentEmail)(caller.email, caller.emailVerified)) {
        throw new https_1.HttpsError('permission-denied', 'Only verified TCET @tcetmumbai.in accounts can request student access.');
    }
    const approvalRef = db.doc(`studentApprovals/${caller.uid}`);
    const existingApproval = await approvalRef.get();
    if (existingApproval.exists &&
        existingApproval.data()?.status === 'suspended') {
        throw new https_1.HttpsError('permission-denied', 'Suspended accounts cannot submit new enrollment requests.');
    }
    const body = (request.data ?? {});
    const fullName = (0, validation_1.clampText)(body.fullName, 100);
    const branch = (0, validation_1.clampText)(body.branch, 40);
    const semester = (0, validation_1.clampText)(body.semester, 16);
    const division = (0, validation_1.clampText)(body.division, 16);
    const admissionRef = (0, validation_1.clampText)(body.admissionRef, 40);
    const reason = (0, validation_1.clampText)(body.reason, 400) || 'TCET first-year enrollment verification.';
    if (!fullName ||
        !branch ||
        !division ||
        !validation_1.VALID_SEMESTERS.includes(semester)) {
        throw new https_1.HttpsError('invalid-argument', 'Provide valid fullName, branch, semester (Sem 1 or Sem 2), and division.');
    }
    const requestId = `REQ-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;
    const now = firestore_1.FieldValue.serverTimestamp();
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
    }
    else if (existingApproval.data()?.status === 'rejected') {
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
});
/**
 * Admin-only callable to approve, reject, or suspend a student.
 * Suspension revokes refresh tokens AND updates /studentApprovals/{uid} immediately.
 */
exports.adminReviewStudentAccess = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(request.auth);
    assertAdminCaller(caller);
    const body = (request.data ?? {});
    const targetUid = (0, validation_1.clampText)(body.targetUid, 128);
    const status = (0, validation_1.clampText)(body.status, 20);
    const reviewNote = (0, validation_1.clampText)(body.reviewNote, 300);
    const requestId = (0, validation_1.clampText)(body.requestId, 64);
    if (!targetUid || !['approved', 'rejected', 'suspended'].includes(status)) {
        throw new https_1.HttpsError('invalid-argument', 'Provide targetUid and status (approved | rejected | suspended).');
    }
    const now = firestore_1.FieldValue.serverTimestamp();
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
    const { auditId, payload: auditPayload } = (0, audit_1.buildAdminAuditDoc)({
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
});
/**
 * Admin-only exact-email allowlist manager.
 */
exports.adminManageAllowlist = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(request.auth);
    assertAdminCaller(caller);
    const body = (request.data ?? {});
    const action = (0, validation_1.clampText)(body.action, 16);
    const email = (0, validation_1.normalizeEmail)(String(body.email ?? ''));
    const note = (0, validation_1.clampText)(body.note, 160);
    if (!(0, validation_1.isVerifiedStudentEmail)(email, true)) {
        throw new https_1.HttpsError('invalid-argument', 'Allowlist entries must be valid @tcetmumbai.in addresses.');
    }
    const ref = db.doc(`enrollmentAllowlist/${email}`);
    if (action === 'remove') {
        await ref.delete();
        await (0, audit_1.recordAdminAuditLog)(db, {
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
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await (0, audit_1.recordAdminAuditLog)(db, {
        actorUid: caller.uid,
        actorEmail: caller.email,
        action: 'allowlist_add',
        targetCollection: 'enrollmentAllowlist',
        targetId: email,
        reason: note || 'Added to enrollment allowlist.',
        summary: `Added ${email} to exact-email enrollment allowlist.`,
    });
    return { ok: true, action: 'added', email };
});
/**
 * Server-validated private profile & theme update for approved students.
 * Enforces HTTPS + allowlisted hostnames for LinkedIn, Instagram, Facebook, and Reddit.
 */
exports.updateStudentPrivateProfile = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(request.auth);
    await assertApprovedCaller(caller.uid);
    const body = (request.data ?? {});
    const displayName = (0, validation_1.clampText)(body.displayName, 100);
    if (displayName.length < 2) {
        throw new https_1.HttpsError('invalid-argument', 'Display name must be at least 2 characters.');
    }
    const socialCheck = (0, validation_1.validateServerSocialLinks)(body.socialLinks);
    if (!socialCheck.valid) {
        throw new https_1.HttpsError('invalid-argument', socialCheck.error || 'Invalid social profile URL.');
    }
    if (!(0, validation_1.isValidTheme)(body.theme)) {
        throw new https_1.HttpsError('invalid-argument', 'Theme must be light, dark, midnight, or system.');
    }
    const branch = (0, validation_1.clampText)(body.branch, 40);
    const semester = (0, validation_1.clampText)(body.semester, 16);
    const division = (0, validation_1.clampText)(body.division, 16);
    const rollNumber = (0, validation_1.clampText)(body.rollNumber, 24);
    const phone = (0, validation_1.clampText)(body.phone, 20);
    const now = firestore_1.FieldValue.serverTimestamp();
    const batch = db.batch();
    batch.set(db.doc(`users/${caller.uid}/private/profile`), {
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
    }, { merge: true });
    batch.set(db.doc(`users/${caller.uid}`), {
        displayName,
        branch,
        division,
        rollNumber,
        phone,
        updatedAt: now,
    }, { merge: true });
    await batch.commit();
    return { ok: true };
});
const orderFns = (0, orderFunctions_1.createOrderFunctions)({
    db,
    requireVerifiedCaller,
    assertApprovedCaller,
});
const walletFns = (0, walletFunctions_1.createWalletFunctions)({
    db,
    requireVerifiedCaller,
    assertApprovedCaller,
});
exports.generateOfficialQuote = orderFns.generateOfficialQuote;
exports.placeServiceOrder = orderFns.placeServiceOrder;
exports.transitionOrderStatus = orderFns.transitionOrderStatus;
exports.createTopupIntent = walletFns.createTopupIntent;
exports.recheckTopupStatus = walletFns.recheckTopupStatus;
exports.cashfreeWebhook = walletFns.cashfreeWebhook;
exports.grantEmulatorCoinFixture = walletFns.grantEmulatorCoinFixture;
const partnerFns = (0, partnerFunctions_1.createPartnerFunctions)({ db, requireVerifiedCaller, assertApprovedCaller });
exports.enrollPartner = partnerFns.enrollPartner;
exports.getPartnerInvite = partnerFns.getPartnerInvite;
exports.assignPartnerJob = partnerFns.assignPartnerJob;
exports.submitPartnerJob = partnerFns.submitPartnerJob;
exports.requestCertificationCompletion = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(request.auth);
    await assertApprovedCaller(caller.uid);
    const details = (0, validation_1.clampText)(request.data?.details, 1000);
    if (details.length < 10)
        throw new https_1.HttpsError('invalid-argument', 'Describe the request in at least 10 characters.');
    const ref = db.collection('certificationRequests').doc();
    await ref.create({ uid: caller.uid, email: caller.email, details, status: 'requested', createdAt: firestore_1.FieldValue.serverTimestamp() });
    return { requestId: ref.id };
});
//# sourceMappingURL=index.js.map