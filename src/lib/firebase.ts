import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import firebaseConfig from '../../firebase-applet-config.json';
import { SITE_CONFIG } from '../config/siteConfig';

const env = import.meta.env;
const app = initializeApp({
  ...firebaseConfig,
  apiKey: env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || firebaseConfig.appId,
});

const databaseId = env.VITE_FIREBASE_DATABASE_ID || (env.VITE_FIREBASE_PROJECT_ID ? undefined : firebaseConfig.firestoreDatabaseId);
export const db = databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
export const auth = getAuth(app);
export const functions = getFunctions(app, SITE_CONFIG.firebase.functionsRegion);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure session survives browser reloads
void setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Could not set browserLocalPersistence:', err);
});

// Optional local Firebase Emulator Suite connection (explicit DEV opt-in only)
if (SITE_CONFIG.firebase.useEmulators) {
  const authHost =
    (import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST as string | undefined) ||
    '127.0.0.1:9099';
  const firestoreHostRaw =
    (import.meta.env.VITE_FIREBASE_FIRESTORE_EMULATOR_HOST as
      | string
      | undefined) || '127.0.0.1:8080';
  const functionsHostRaw =
    (import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_HOST as
      | string
      | undefined) || '127.0.0.1:5001';

  const [fsHost, fsPort] = firestoreHostRaw.split(':');
  const [fnHost, fnPort] = functionsHostRaw.split(':');

  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  connectFirestoreEmulator(db, fsHost || '127.0.0.1', Number(fsPort || 8080));
  connectFunctionsEmulator(
    functions,
    fnHost || '127.0.0.1',
    Number(fnPort || 5001),
  );
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error(
        'Please check your Firebase configuration (client is offline).',
      );
    }
  }
}

void testConnection();
