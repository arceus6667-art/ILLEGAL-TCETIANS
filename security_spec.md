# Security Specification (Phase 2 + Phase 3 + Phase 4)

## Data Invariants
1. **Deny-by-default**: Any unmatched Firestore path is denied for read and write.
2. **Server-only financial & order state**: `/wallets/{uid}`, `/topupIntents/{id}`, `/topupSettlements/{id}`, `/quotes/{id}`, `/orderIdempotency/{id}`, `/orders/{id}`, and `/coinTransactions/{id}` forbid ALL client writes (`allow write: if false`). Only trusted Cloud Functions using atomic Firestore transactions may mutate balances, append ledger entries, create orders, or issue refunds.
3. **Live suspension lockout**: Every approved-student read/write rule re-reads `/studentApprovals/{request.auth.uid}` so suspending a student immediately blocks active sessions.
4. **Admin-editable catalog**: Only verified admins may create, update, or delete `/catalogConfig/{configId}`, `/catalogSubjects/{subjectId}`, and `/catalogServices/{serviceId}` with strict schema validation.
5. **Two-student isolation**: Students can read only their own `/wallets/{uid}`, `/quotes/{id}`, `/orders/{id}`, `/topupIntents/{id}`, `/coinTransactions/{id}`, and `/users/{uid}/private/profile`.

## Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)
1. Client attempts `setDoc('/wallets/studentA', { balanceCoins: 99999 })` -> DENIED (`allow write: if false`).
2. Client attempts `updateDoc('/users/studentA', { smashCoins: 5000 })` -> DENIED (`smashCoins` omitted from owner editable keys).
3. Client attempts `setDoc('/quotes/QTE-FAKE', { totalCoins: 1 })` -> DENIED (`allow write: if false`).
4. Client attempts `setDoc('/orders/ORD-FAKE', { totalCoins: 0 })` -> DENIED (`allow write: if false`).
5. Client attempts `updateDoc('/orders/ORD-1', { status: 'cancelled' })` directly bypassing Cloud Function -> DENIED (`allow write: if false`).
6. Client attempts `setDoc('/coinTransactions/TX-FAKE', { amount: 500 })` -> DENIED (`allow write: if false`).
7. Client attempts `setDoc('/topupIntents/TOPUP-FAKE', { status: 'credited' })` -> DENIED (`allow write: if false`).
8. Student A attempts `getDoc('/wallets/studentB')` or `getDoc('/topupIntents/studentB_intent')` -> DENIED (owner check).
9. Student A attempts `getDoc('/users/studentB/private/profile')` -> DENIED (owner-only private profile).
10. Non-admin approved student attempts `updateDoc('/catalogServices/engineering-mechanics', { baseCoins: 1 })` -> DENIED (`isAdmin()` required).
11. Suspended student attempts `getDoc('/catalogServices/journal-support')` or `getDoc('/wallets/suspendedUid')` -> DENIED (`isApprovedStudent()` fails).
12. Student attempts shadow field injection (`{ isAdmin: true }`) on `/users/{uid}` or invalid `javascript:` social URL on `/users/{uid}/private/profile` -> DENIED (`hasOnly` + HTTPS allowlist regex).
