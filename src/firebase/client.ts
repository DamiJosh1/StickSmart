import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import {
  connectStorageEmulator,
  getStorage,
  type FirebaseStorage,
} from 'firebase/storage';
import { assertEnvironmentConfig, firebaseConfig, USE_EMULATORS } from './config';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let storageInstance: FirebaseStorage | null = null;
let emulatorsConnected = false;

export function getFirebaseApp(): FirebaseApp {
  if (appInstance) return appInstance;
  assertEnvironmentConfig();
  appInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return appInstance;
}

export function getFirebaseAuth(): Auth {
  if (authInstance) return authInstance;
  const app = getFirebaseApp();
  authInstance = getAuth(app);
  connectEmulatorsOnce();
  return authInstance;
}

export function getFirebaseDb(): Firestore {
  if (dbInstance) return dbInstance;
  const app = getFirebaseApp();
  try {
    const settings =
      typeof window !== 'undefined'
        ? {
            experimentalForceLongPolling: true,
            experimentalLongPollingOptions: { timeoutSeconds: 20 },
          }
        : {};
    dbInstance = initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId);
  } catch {
    dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  connectEmulatorsOnce();
  return dbInstance;
}

export function getFirebaseStorage(): FirebaseStorage {
  if (storageInstance) return storageInstance;
  const app = getFirebaseApp();
  storageInstance = getStorage(app);
  connectEmulatorsOnce();
  return storageInstance;
}

function connectEmulatorsOnce(): void {
  if (!USE_EMULATORS || emulatorsConnected || typeof window === 'undefined') return;
  emulatorsConnected = true;
  if (authInstance) {
    connectAuthEmulator(authInstance, 'http://127.0.0.1:9099', { disableWarnings: true });
  }
  if (dbInstance) {
    connectFirestoreEmulator(dbInstance, '127.0.0.1', 8080);
  }
  if (storageInstance) {
    connectStorageEmulator(storageInstance, '127.0.0.1', 9199);
  }
}

export const app = getFirebaseApp();
export const auth = getFirebaseAuth();
export const db = getFirebaseDb();
export const storage = getFirebaseStorage();

let activeConnectionTest: Promise<boolean> | null = null;

/**
 * Startup connectivity verification required by Firebase SDK guidelines.
 */
export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  if (activeConnectionTest) return activeConnectionTest;

  activeConnectionTest = (async () => {
    const checkOnce = async (): Promise<boolean> => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        return true;
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          return false;
        }
        return true;
      }
    };

    if (await checkOnce()) return true;

    // Allow WebChannel long-polling one retry after initial connection negotiation settles
    await new Promise((resolve) => setTimeout(resolve, 2500));
    if (await checkOnce()) return true;

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      console.error(
        'Please check your Firebase configuration and network connection (Firestore client offline).'
      );
    }
    return false;
  })().finally(() => {
    activeConnectionTest = null;
  });

  return activeConnectionTest;
}

export async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
}

export const RECENT_AUTH_WINDOW_MS = 5 * 60 * 1000;

export function hasRecentAuthentication(user: User | null): boolean {
  if (!user) return false;
  const lastSignInTime = user.metadata?.lastSignInTime;
  if (!lastSignInTime) return false;
  const ts = Date.parse(lastSignInTime);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= RECENT_AUTH_WINDOW_MS;
}

export async function sha256Hex(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildStoreMediaPath(
  merchantId: string,
  storeId: string,
  folder: 'receipts' | 'invoices' | 'shelf_images',
  fileId: string
): string {
  return `merchants/${merchantId}/stores/${storeId}/${folder}/${fileId}`;
}

export function buildUserAvatarPath(uid: string, fileId: string): string {
  return `users/${uid}/avatar/${fileId}`;
}
