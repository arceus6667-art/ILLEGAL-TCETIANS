#!/usr/bin/env node
/**
 * Explicit-target Firebase Admin Bootstrap Script for TCET Desk.
 *
 * Refuses to run unless --project <firebase-project-id> and --email <admin-gmail>
 * are explicitly supplied on the command line.
 *
 * Usage:
 *   node scripts/bootstrap-admin.mjs --project <PROJECT_ID> --email <ADMIN_GMAIL> [--database <DB_ID>] [--emulator]
 */

import process from 'node:process';
import { createRequire } from 'node:module';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--emulator') {
      args.emulator = true;
    } else if (token.startsWith('--')) {
      const key = token.slice(2);
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new Error(`Missing value for flag --${key}`);
      }
      args[key] = val;
      i += 1;
    }
  }
  return args;
}

function printUsage() {
  console.error(
    [
      'Usage:',
      '  node scripts/bootstrap-admin.mjs --project <FIREBASE_PROJECT_ID> --email <ADMIN_EMAIL> [--database <FIRESTORE_DB_ID>] [--emulator]',
      '',
      'Safety guard:',
      '  --project is REQUIRED so admin privileges are never accidentally written to the wrong Firebase project.',
    ].join('\n'),
  );
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    printUsage();
    process.exit(1);
  }

  const projectId = (args.project || '').trim();
  const email = (args.email || '').trim().toLowerCase();
  const databaseId = (args.database || '').trim();

  if (!projectId || !/^[a-z0-9-]+$/.test(projectId)) {
    console.error('Error: An explicit valid --project <FIREBASE_PROJECT_ID> is required.');
    printUsage();
    process.exit(1);
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Error: A valid --email <ADMIN_EMAIL> is required.');
    printUsage();
    process.exit(1);
  }

  if (args.emulator) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST =
      process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  }

  const require = createRequire(import.meta.url);
  let adminApp;
  let adminAuth;
  let adminFirestore;
  try {
    adminApp = require('../functions/node_modules/firebase-admin/app');
    adminAuth = require('../functions/node_modules/firebase-admin/auth');
    adminFirestore = require('../functions/node_modules/firebase-admin/firestore');
  } catch {
    console.error(
      'Error: firebase-admin not installed in functions/. Run `cd functions && npm install` first.',
    );
    process.exit(1);
  }

  const app = adminApp.initializeApp({ projectId });
  const auth = adminAuth.getAuth(app);
  const db =
    databaseId && databaseId !== '(default)'
      ? adminFirestore.getFirestore(app, databaseId)
      : adminFirestore.getFirestore(app);

  let userRecord;
  try {
    userRecord = await auth.getUserByEmail(email);
  } catch {
    if (args.emulator) {
      userRecord = await auth.createUser({
        email,
        emailVerified: true,
        displayName: 'TCET Admin',
      });
    } else {
      console.error(
        `Error: No Firebase Auth user found for ${email} in project "${projectId}". Have the admin sign in once first.`,
      );
      process.exit(1);
    }
  }

  await auth.setCustomUserClaims(userRecord.uid, {
    role: 'admin',
    accessStatus: 'approved',
  });

  const now = adminFirestore.FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.set(db.doc(`admins/${userRecord.uid}`), {
    uid: userRecord.uid,
    email,
    grantedAt: now,
  });
  batch.set(
    db.doc(`studentApprovals/${userRecord.uid}`),
    {
      uid: userRecord.uid,
      email,
      role: 'admin',
      status: 'approved',
      approvalSource: 'bootstrap_admin',
      branch: '',
      semester: '',
      division: '',
      reviewNote: 'Bootstrapped via CLI.',
      reviewedBy: 'bootstrap-cli',
      createdAt: now,
      updatedAt: now,
    },
    { merge: true },
  );
  await batch.commit();

  console.log(
    `Bootstrapped admin ${email} (uid=${userRecord.uid}) in Firebase project "${projectId}"${
      args.emulator ? ' [EMULATOR]' : ''
    }.`,
  );
}

void main();
