import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  markFirestoreQuotaExceededHit,
  recordFirestoreReadDocs,
} from '../services/firestoreQuotaTracker';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// Initialize Firestore with specific database ID
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-aplikasipresensi-f9fc9fe7-5669-4e48-9f16-09de6ff4e51e';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';
export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${encodeURIComponent(
  firebaseConfig.projectId
)}/firestore/databases/${encodeURIComponent(firestoreDatabaseId)}/data?openUpgradeDialog=true`;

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

export function isQuotaExceededError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  return (
    msg.includes('quota exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('free daily')
  );
}

type QuotaListener = (info: FirestoreErrorInfo) => void;
const quotaListeners = new Set<QuotaListener>();
let lastQuotaErrorInfo: FirestoreErrorInfo | null = null;

export function subscribeFirestoreQuotaExceeded(listener: QuotaListener): () => void {
  quotaListeners.add(listener);
  if (lastQuotaErrorInfo) {
    listener(lastQuotaErrorInfo);
  }
  return () => {
    quotaListeners.delete(listener);
  };
}

function notifyFirestoreQuotaExceeded(info: FirestoreErrorInfo): void {
  lastQuotaErrorInfo = info;
  quotaListeners.forEach((cb) => {
    try {
      cb(info);
    } catch {
      // ignore listener errors
    }
  });
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  options?: { suppressThrowOnQuota?: boolean }
) {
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
  const quotaHit = isQuotaExceededError(error);
  if (quotaHit) {
    if (!lastQuotaErrorInfo) {
      console.warn('Firestore Quota Exceeded:', JSON.stringify(errInfo));
    }
    markFirestoreQuotaExceededHit(path);
    notifyFirestoreQuotaExceeded(errInfo);
    if (options?.suppressThrowOnQuota) {
      return;
    }
  } else {
    console.error('Firestore Error:', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

// Initial connection test as instructed by skill
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    const snap = await getDocFromServer(doc(db, 'test', 'connection'));
    recordFirestoreReadDocs(snap.exists() ? [snap.data()] : []);
    return true;
  } catch (error) {
    if (isQuotaExceededError(error)) {
      handleFirestoreError(error, OperationType.GET, 'test/connection', {
        suppressThrowOnQuota: true,
      });
      return false;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client is operating offline.');
      return false;
    }
    return true;
  }
}
