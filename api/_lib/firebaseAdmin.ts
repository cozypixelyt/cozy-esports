import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeApp, getApps, cert, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getAuth, type Auth } from 'firebase-admin/auth';

export const ADMIN_EMAILS = ['nk6931390@gmail.com', 'cozypixelboy@gmail.com'];

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedAppletConfig: AppletFirebaseConfig | null = null;
let cachedApp: App | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;
let initError: string | null = null;

export function getAppletFirebaseConfig(): AppletFirebaseConfig {
  if (cachedAppletConfig) return cachedAppletConfig;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '../../firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        cachedAppletConfig = JSON.parse(raw) as AppletFirebaseConfig;
        return cachedAppletConfig;
      }
    } catch {
      // continue to next path
    }
  }
  cachedAppletConfig = {
    projectId: process.env.FIREBASE_PROJECT_ID || 'amazing-stream-9xq1s',
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID ||
      'ai-studio-cozyesportstourn-f03247c1-0079-4c7f-b2f9-252e639d0278',
  };
  return cachedAppletConfig;
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const rawEnv = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!rawEnv) return null;

  let jsonText = rawEnv;
  if (!rawEnv.startsWith('{')) {
    try {
      jsonText = Buffer.from(rawEnv, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const projectId = String(parsed.project_id || parsed.projectId || '');
    const clientEmail = String(parsed.client_email || parsed.clientEmail || '');
    const rawKey = String(parsed.private_key || parsed.privateKey || '');
    if (!projectId || !clientEmail || !rawKey) return null;

    return {
      projectId,
      clientEmail,
      privateKey: rawKey.replace(/\\n/g, '\n'),
    };
  } catch {
    return null;
  }
}

function ensureAdminApp(): App | null {
  if (cachedApp) return cachedApp;
  const serviceAccount = parseServiceAccountFromEnv();
  if (!serviceAccount) {
    initError = 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured';
    return null;
  }

  try {
    const existing = getApps();
    if (existing.length > 0) {
      cachedApp = existing[0];
    } else {
      cachedApp = initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.projectId,
      });
    }
    initError = null;
    return cachedApp;
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Firebase Admin initialization failed';
    return null;
  }
}

export function isFirebaseAdminReady(): boolean {
  return Boolean(ensureAdminApp());
}

export function getFirebaseAdminInitError(): string | null {
  ensureAdminApp();
  return initError;
}

export function getAdminFirestore(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = ensureAdminApp();
  if (!app) return null;
  const config = getAppletFirebaseConfig();
  const databaseId = config.firestoreDatabaseId;
  cachedDb = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  return cachedDb;
}

export function getAdminAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const app = ensureAdminApp();
  if (!app) return null;
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export async function verifyBearerUser(authHeader?: string): Promise<VerifiedCaller | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const adminAuth = getAdminAuth();
  if (!adminAuth) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = String(decoded.email || '').toLowerCase();
    const emailVerified = Boolean(decoded.email_verified);
    let isAdmin = emailVerified && ADMIN_EMAILS.includes(email);

    if (!isAdmin && emailVerified) {
      const adminDb = getAdminFirestore();
      if (adminDb) {
        const adminDoc = await adminDb.collection('admins').doc(decoded.uid).get();
        if (adminDoc.exists) {
          isAdmin = true;
        }
      }
    }

    return {
      uid: decoded.uid,
      email,
      emailVerified,
      isAdmin,
    };
  } catch {
    return null;
  }
}
