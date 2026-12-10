# TCET Desk — Pilot Launch, Firebase & Cashfree Release Setup Guide

This guide covers everything required to run, verify, and deploy **TCET Desk** for the invite-only First-Year (Engineering Sciences and Humanities) pilot on Firebase Hosting, Cloud Firestore, Cloud Functions v2 (`asia-south1`), and Cashfree Hosted Checkout (UPI).

---

## 1. Firebase Project & Blaze Billing Prerequisite

- **Active Project ID**: `gen-lang-client-0592234671` (or your target Firebase project).
- **Named Firestore Database**: `ai-studio-13f08c7c-cace-4d1b-af77-0fe79d1c9354` (configured in `firebase-applet-config.json` and passed to Functions via `FIRESTORE_DATABASE_ID`).
- **Firebase Blaze (Pay-as-you-go) Plan**: Required before deploying Cloud Functions v2, Secret Manager secrets (`CASHFREE_*`), and outbound HTTPS requests to Cashfree (`sandbox.cashfree.com` / `api.cashfree.com`).
  1. Open Firebase Console -> **Project Settings -> Usage and billing -> Modify plan -> Blaze**.
  2. Set a monthly budget alert in Google Cloud Billing (e.g., ₹500 / $5) before enabling the invite-only pilot.

---

## 2. Authorized Domains (Firebase Authentication)

In Firebase Console -> **Authentication -> Settings -> Authorized domains**, confirm every domain below is listed:

- **Local Development & Emulators**:
  - `localhost`
  - `127.0.0.1`
- **Firebase Hosting (Staging / Pilot)**:
  - `<YOUR_PROJECT_ID>.web.app`
  - `<YOUR_PROJECT_ID>.firebaseapp.com`
- **AI Studio Preview (if testing in preview)**:
  - Your active `*.run.app` preview origin
- **Eventual Custom Domain**:
  - `tcetdesk.in`
  - `www.tcetdesk.in`

> Mobile Chrome, iOS Safari, and in-app WebViews that block popups automatically fall back to `signInWithRedirect` + `getRedirectResult`. The opening MP4 preloader is explicitly suppressed on Google OAuth redirect returns, Cashfree payment returns, and direct order links.

---

## 3. Admin Bootstrap Command (Explicit Target Project)

Trusted admin privileges are controlled strictly server-side. Always pass an explicit `--project` flag:

```bash
# Live Firebase project (requires gcloud auth application-default login)
node scripts/bootstrap-admin.mjs \
  --project <YOUR_PROJECT_ID> \
  --email <COORDINATOR_GMAIL@gmail.com> \
  --database <FIRESTORE_DATABASE_ID>

# Local Emulator Suite
node scripts/bootstrap-admin.mjs \
  --project <YOUR_PROJECT_ID> \
  --email <COORDINATOR_GMAIL@gmail.com> \
  --emulator
```

After signing in as admin, open **Admin Desk -> Catalog & Limits** and click **Seed First-Year Catalog** once to populate `catalogConfig/active`, `catalogSubjects`, and `catalogServices`.

---

## 4. Cashfree Sandbox & Production Setup (UPI + Closed-Loop Credits)

TCET Desk uses **Cashfree Payment Gateway API `v2025-01-01`** with hosted checkout (`https://sdk.cashfree.com/js/v3/cashfree.js`).

- **Default Payment Mode**: **Sandbox** (`defaultEnvironment: 'sandbox'`).
- **Live Payments Switch**: **Disabled by default** (`CASHFREE_LIVE_ENABLED="false"` in Cloud Functions AND `walletPolicy.livePaymentsEnabled = false` in Firestore).

### A. Store Gateway Secrets in Firebase Functions Secrets (Zero Secrets in Frontend or Git)
Never commit Cashfree keys to Git or expose them in `VITE_*` variables:

```bash
# 1. Sandbox credentials (for pilot verification & QA)
firebase functions:secrets:set CASHFREE_SANDBOX_CLIENT_ID --project <YOUR_PROJECT_ID>
firebase functions:secrets:set CASHFREE_SANDBOX_CLIENT_SECRET --project <YOUR_PROJECT_ID>

# 2. Production credentials (only after KYC, UPI, & closed-loop approval)
firebase functions:secrets:set CASHFREE_PROD_CLIENT_ID --project <YOUR_PROJECT_ID>
firebase functions:secrets:set CASHFREE_PROD_CLIENT_SECRET --project <YOUR_PROJECT_ID>
```

### B. Cashfree Merchant Checklist & Webhook Configuration
1. **Merchant Activation & UPI**: Ensure UPI Intent / Collect / QR is enabled on the Cashfree Sandbox and Production merchant accounts.
2. **Closed-Loop Compliance**: Confirm with Cashfree compliance that the account is approved for closed-loop, account-bound service credits (₹1 = 1 whole Smash Coin usable only on TCET Desk services — no transfers, no cash-out, no third-party spending).
3. **Whitelist Domains** in Cashfree Dashboard (Sandbox & Production):
   - `https://<YOUR_PROJECT_ID>.web.app`
   - `https://<YOUR_PROJECT_ID>.firebaseapp.com`
   - `https://tcetdesk.in`
4. **Register Webhook URL** in Cashfree Dashboard -> **Developers -> Webhooks**:
   - Endpoint: `https://asia-south1-<YOUR_PROJECT_ID>.cloudfunctions.net/cashfreeWebhook`
   - Events: `PAYMENT_SUCCESS_WEBHOOK`, `PAYMENT_FAILED_WEBHOOK`, `PAYMENT_USER_DROPPED_WEBHOOK`
   - Security: Verified server-side using HMAC-SHA256 Base64 (`x-webhook-timestamp + "." + rawBody`) over the exact raw request body with `crypto.timingSafeEqual`. Credits occur **only** on server-verified settlement (webhook or server-to-server `recheckTopupStatus`), never on client redirects.

### C. Enabling Live Production Payments Later (Dual-Switch Gate)
Production top-ups remain blocked (`failed-precondition`) until **both** gates are enabled:
1. Set Cloud Functions environment variable `CASHFREE_LIVE_ENABLED=true` (in `functions/.env.<PROJECT_ID>` or Cloud Run service env vars) and redeploy functions.
2. Toggle **Cashfree Production Switch** in **Admin Desk -> Catalog & Limits** and save (recorded in `adminAuditLogs`).

---

## 5. Deploy Firestore Rules, Indexes, Functions & Hosting

```bash
# 1. Authenticate Firebase CLI
firebase login

# 2. Build frontend & Cloud Functions
npm run build
npm --prefix functions run build

# 3. Validate Firestore rules & indexes, then deploy
npx eslint firestore.rules
firebase deploy --project <YOUR_PROJECT_ID> --only firestore:rules,firestore:indexes,functions,hosting
```

> **Static Media Asset**: The 3D intro video lives at `public/media/intro.mp4` and builds to `dist/media/intro.mp4`, served at `/media/intro.mp4` with `Cache-Control: public, max-age=31536000, immutable` and HTTP byte-range (`206 Partial Content`) support.

---

## 6. Connecting Eventual Custom Domain (`tcetdesk.in`)

1. Open Firebase Console -> **Hosting -> Add custom domain** and enter `tcetdesk.in` (plus `www.tcetdesk.in` redirecting to apex).
2. Add the TXT ownership verification record and A/AAAA records provided by Firebase at your DNS registrar.
3. Wait for Firebase Hosting to provision the managed TLS certificate (usually 15–60 minutes).
4. Add `tcetdesk.in` to:
   - **Firebase Auth -> Authorized domains**
   - **Cashfree Dashboard -> Whitelisted domains** (Sandbox & Production)
5. Update `SITE_CONFIG.domain` in `src/config/siteConfig.ts` if the custom domain changes.

---

## 7. Local Firebase Emulator Suite & Automated QA

Requires **Java 21+** (for Firestore & Auth emulators) and Node 22+:

```bash
# Start full local emulator stack
npm --prefix functions run build
firebase emulators:start --project <YOUR_PROJECT_ID>

# Run Vite against local emulators
VITE_USE_FIREBASE_EMULATORS=true npm run dev

# Run deterministic pricing, wallet, order lifecycle, audit, and isolation QA suite
npx tsx scripts/verify-release-qa.ts
```

> Emulator-only Smash Coins fixtures (`grantEmulatorCoinFixture`) strictly verify `FUNCTIONS_EMULATOR === "true"` and cannot execute against live Firestore.
