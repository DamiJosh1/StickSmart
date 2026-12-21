import rawAppletConfig from '../../firebase-applet-config.json';

export type AppEnvironment = 'dev' | 'staging' | 'prod';

export interface FirebaseClientConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

function readEnv(key: string): string | undefined {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    if (metaEnv && key in metaEnv && metaEnv[key]) {
      return metaEnv[key];
    }
  } catch {
    // Node/test context fallback
  }
  if (typeof process !== 'undefined' && process.env?.[key]) {
    return process.env[key];
  }
  return undefined;
}

export function detectAppEnvironment(): AppEnvironment {
  const configured = readEnv('VITE_APP_ENV')?.toLowerCase();
  if (configured === 'dev' || configured === 'staging' || configured === 'prod') {
    return configured;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('ais-dev-')) {
      return 'dev';
    }
    if (host.startsWith('ais-pre-') || host.includes('staging')) {
      return 'staging';
    }
  }
  return 'dev';
}

export const APP_ENV: AppEnvironment = detectAppEnvironment();
export const IS_NON_PROD = APP_ENV !== 'prod';

const isLocalhost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const USE_EMULATORS =
  readEnv('VITE_USE_EMULATORS') === 'true' && isLocalhost && APP_ENV === 'dev';

export const firebaseConfig: FirebaseClientConfig = {
  projectId: rawAppletConfig.projectId || readEnv('VITE_FIREBASE_PROJECT_ID') || '',
  appId: rawAppletConfig.appId || readEnv('VITE_FIREBASE_APP_ID') || '',
  apiKey: rawAppletConfig.apiKey || readEnv('VITE_FIREBASE_API_KEY') || '',
  authDomain: rawAppletConfig.authDomain || readEnv('VITE_FIREBASE_AUTH_DOMAIN') || '',
  firestoreDatabaseId: (() => {
    const envDbId = readEnv('VITE_FIREBASE_DATABASE_ID');
    const validEnvDbId = envDbId && !/^\d+$/.test(envDbId) ? envDbId : undefined;
    return rawAppletConfig.firestoreDatabaseId || validEnvDbId || '(default)';
  })(),
  storageBucket: rawAppletConfig.storageBucket || readEnv('VITE_FIREBASE_STORAGE_BUCKET') || '',
  messagingSenderId: rawAppletConfig.messagingSenderId,
  measurementId: rawAppletConfig.measurementId || '',
  oAuthClientId: rawAppletConfig.oAuthClientId || '',
  recaptchaSiteKey: rawAppletConfig.recaptchaSiteKey || '',
};

/**
 * Startup safeguard checking environment parity and rejecting invalid/placeholder configs.
 */
export function assertEnvironmentConfig(): void {
  if (
    !firebaseConfig.projectId ||
    firebaseConfig.projectId.includes('remixed-project-id') ||
    firebaseConfig.projectId.startsWith('REPLACE_WITH_')
  ) {
    throw new Error('Firebase configuration is missing or unprovisioned for this environment.');
  }
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('REPLACE_WITH_')) {
    throw new Error('Firebase public client configuration is incomplete.');
  }
  if (APP_ENV === 'dev' && typeof window !== 'undefined' && window.location.hostname.includes('sticksmart.app')) {
    throw new Error('Development build cannot execute on the production hostname.');
  }
}
