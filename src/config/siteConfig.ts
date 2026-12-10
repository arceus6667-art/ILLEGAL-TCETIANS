export interface IntegrationStatusItem {
  id: string;
  name: string;
  status: 'connected' | 'setup_required' | 'phase_2';
  summary: string;
  nextStep: string;
}

const viteEnv = (import.meta.env ?? {}) as Record<string, unknown>;

function resolvePublicAssetPath(assetPath: string): string {
  if (/^https?:\/\//i.test(assetPath)) {
    return assetPath;
  }
  const base = (String(viteEnv.BASE_URL ?? '/') || '/').replace(/\/+$/, '');
  const normalized = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  return `${base}${normalized}`;
}

const rawIntroPath =
  (viteEnv.VITE_INTRO_VIDEO_SRC as string | undefined)?.trim() ||
  '/media/intro-voice.mp4';

const cashfreeMode = (
  viteEnv.VITE_CASHFREE_MODE as string | undefined
)?.trim();

const useEmulators =
  Boolean(viteEnv.DEV) &&
  (viteEnv.VITE_USE_FIREBASE_EMULATORS as string | undefined) === 'true';

const useCloudFunctions =
  (viteEnv.VITE_USE_CLOUD_FUNCTIONS as string | undefined) === 'true' ||
  useEmulators;

export const SITE_CONFIG = {
  brand: {
    name: 'ILLEGAL TCETIANS',
    shortName: 'ILLEGAL TCETIANS',
    tagline: 'Independent DED SHANA service for TCET students',
    disclaimer:
      'Independent student-run initiative for TCET first-year students. Not affiliated with or endorsed by TCET administration.',
  },
  domain: {
    eventualDomain: 'illegal-tcetians.vercel.app',
    displayUrl: 'https://illegal-tcetians.vercel.app',
    allowedStudentEmailDomain: 'tcetmumbai.in',
  },
  auth: {
    redirectPendingSessionKey: 'tcet_desk_auth_redirect_pending_v1',
    authorizedDomains: {
      development: ['localhost', '127.0.0.1'],
      hosting: [
        '<YOUR_PROJECT_ID>.web.app',
        '<YOUR_PROJECT_ID>.firebaseapp.com',
        'illegal-tcetians.vercel.app',
      ],
    },
  },
  support: {
    email: 'admin@skillsetgoedutech.is',
    whatsappLabel: 'Helpdesk contact is shared after confirmation',
    pickupLocation: 'Pickup location is shared after confirmation',
    deskHours: 'Mon–Sat, 8:30 AM – 5:30 PM',
  },
  admin: {
    bootstrapEmail: 'admin@skillsetgoedutech.is',
  },
  media: {
    introAssetRelativePath: 'public/media/intro-voice.mp4',
    introVideoSrc: resolvePublicAssetPath(rawIntroPath),
    introPosterSrc: resolvePublicAssetPath('/media/intro-poster.jpg'),
    introStartTimeoutMs: 2000,
    introMaxDurationMs: 5000,
    introSessionKey: 'tcet_desk_intro_seen_v1',
  },
  smashCoins: {
    name: 'Smash Coins',
    inrPerCoin: 1,
    closedLoopPolicy:
      'Account-bound credits usable only on ILLEGAL TCETIANS services. No transfers, cash-out, or third-party spending.',
  },
  firebase: {
    useEmulators,
    useCloudFunctions,
    functionsRegion:
      (viteEnv.VITE_FIREBASE_FUNCTIONS_REGION as string | undefined) ||
      'asia-south1',
  },
  dev: {
    isDevelopmentBuild: Boolean(viteEnv.DEV),
    defaultFixturesEnabled:
      Boolean(viteEnv.DEV) &&
      viteEnv.VITE_ENABLE_DEV_FIXTURES === 'true',
  },
  integrations: {
    cashfreeConfigured: Boolean(cashfreeMode),
    cashfreeMode: cashfreeMode || 'sandbox',
  },
  integrationChecklist: [
    {
      id: 'firebase-auth',
      name: 'Firebase Google Sign-In (@tcetmumbai.in + Redirect)',
      status: 'connected',
      summary:
        'Popup + mobile redirect return enabled. Verifies personal @tcetmumbai.in ownership before checking TCET enrollment approval.',
      nextStep:
        'Add tcetdesk.in and your Firebase Hosting domains to Authentication -> Settings -> Authorized domains.',
    },
    {
      id: 'firestore-catalog',
      name: 'Editable First-Year Catalog & Official Quotes',
      status: 'connected',
      summary:
        'Engineering Sciences and Humanities (Physics/Chemistry slots, Maths I/II, 5 offers) with server-verified quotes, 1.75x rush math, and Asia/Kolkata due clocks.',
      nextStep:
        'Use the Admin -> Catalog tab to seed Firestore, adjust slot-to-semester mapping, or open AI & DS / AI & ML / CS branches later.',
    },
    {
      id: 'cloud-functions',
      name: 'Cloud Functions (Orders, 8-State Lifecycle & Wallet)',
      status: useCloudFunctions ? 'connected' : 'setup_required',
      summary:
        'Atomic transactions for Smash Coins debit, idempotent order placement, exactly-once cancellation refunds, and raw-body Cashfree webhook settlement.',
      nextStep:
        'Deploy functions with firebase deploy --only functions and set VITE_USE_CLOUD_FUNCTIONS=true.',
    },
    {
      id: 'cashfree-wallet',
      name: 'Cashfree Hosted Checkout (UPI · Sandbox Default)',
      status: cashfreeMode ? 'connected' : 'setup_required',
      summary:
        '₹1 = 1 whole Smash Coin closed-loop wallet using Cashfree PG API v2025-01-01. Server live switch starts disabled until production approval.',
      nextStep:
        'Configure Firebase Functions secrets (CASHFREE_SANDBOX_CLIENT_ID / SECRET), whitelist domains, and verify closed-loop merchant approval.',
    },
    {
      id: 'firebase-hosting',
      name: 'Firebase Hosting Target',
      status: 'connected',
      summary:
        'firebase.json configured for dist/ SPA rewrites, immutable /media caching, functions, and Emulator Suite ports.',
      nextStep: 'Run npm run build && firebase deploy --only hosting when ready.',
    },
  ] satisfies IntegrationStatusItem[],
} as const;
