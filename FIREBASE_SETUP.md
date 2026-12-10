# ILLEGAL TCETIANS deployment

The Vite frontend ships to Vercel. Firebase owns Google and email/password sign-in,
Firestore, and trusted Cloud Functions in `asia-south1`.

## Firebase project and database

The registered project for the existing repository is
`gen-lang-client-0592234671`. The frontend reads its registered web config unless
`VITE_FIREBASE_*` overrides are supplied. Its named Firestore database is
`ai-studio-13f08c7c-cace-4d1b-af77-0fe79d1c9354`. If using another project or
database, update the Firebase JSON rules target, the frontend variables, the
Functions environment, and the Vercel auth proxy target together.

Enable Google and Email/Password under Firebase Authentication. Add the final
Vercel hostname to authorized domains. For the same-origin Google redirect,
set `VITE_FIREBASE_AUTH_DOMAIN` to the Vercel hostname and authorize its
`/__/auth/handler` callback in the associated Google OAuth configuration. Set
`VITE_USE_CLOUD_FUNCTIONS=true` after publishing the backend. The app requires
verified `@tcetmumbai.in` student accounts and enrollment approval. The
exclusive admin is the verified Google account `admin@skillsetgoedutech.is`.
The admin no longer needs a bootstrap document.

Set the named database ID and public URL in `functions/.env.<project-id>`.
Set `PARTNER_WHATSAPP_INVITE` to the actual WhatsApp group invitation URL.
Partner group access is through the private invite button. Additions take
place through WhatsApp. Partner earnings are recorded in INR after collection,
based on 60% of the order's service price excluding the separate paper charge.

Run `npm ci` in both the project root and `functions`. Build Functions with
`npm --prefix functions run build`. Deploy rules, indexes, and functions with
`firebase deploy --project gen-lang-client-0592234671 --only firestore,functions`.
The named database configuration is in `firebase.json`. Verify against the
target before running a production Firebase deployment.

## Cashfree

Configure the sandbox and production secrets in Firebase Functions Secret
Manager, and the matching Cashfree webhook and allowlisted Vercel domain.
Keep live payments disabled until the merchant setup is complete. The
Vercel website can be deployed independently of the Firebase and Cashfree
configuration steps. Certification work uses a quote request until an
actual price is defined.

## Local verification

Run `npm run lint`, `npm run build`, and `npm --prefix functions run build`.
The Vite app supports explicit local emulator configuration through `.env.example`.
The preloader uses the supplied animation with a synthesized title voiceover.
Browsers that block audible autoplay play it muted and offer Play with sound.
