/**
 * Phase 3: Firebase removed entirely. This stub keeps old import sites
 * compiling; firebaseAuth.currentUser is always null so every legacy
 * Firestore mirror block guarded by it is dead code. New code must use
 * sessionToken.ts + the Render/Turso API instead.
 */

export const DEPLOYMENT_OWNER_EMAIL = 'immb251@gmail.com';
export const FIREBASE_PROJECT_ID = '';
export const FIRESTORE_DATABASE_ID = 'turso';
export const firebaseClientConfig = Object.freeze({}) as Record<string, string>;

export const firebaseApp = null;
export const firebaseAuth: {
  currentUser: {
    uid: string;
    email?: string | null;
    getIdToken: (forceRefresh?: boolean) => Promise<string>;
  } | null;
} = { currentUser: null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const firestoreDb: any = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(
  error: unknown,
  _operationType: OperationType,
  _path: string | null
): never {
  throw error instanceof Error ? error : new Error(String(error));
}

export interface FirestoreConnectivityStatus {
  ok: boolean;
  offline: boolean;
  databaseId: string;
  projectId: string;
  message: string;
}

export async function testFirestoreConnection(): Promise<FirestoreConnectivityStatus> {
  try {
    const res = await fetch('/api/health', { method: 'GET' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return {
      ok: true,
      offline: false,
      databaseId: 'turso',
      projectId: '',
      message: 'เชื่อมต่อเซิร์ฟเวอร์สำเร็จ',
    };
  } catch {
    return {
      ok: false,
      offline: true,
      databaseId: 'turso',
      projectId: '',
      message: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต',
    };
  }
}

export const diagnoseFirebaseConnectivity = testFirestoreConnection;
export type FirebaseConnectivityDiagnostic = FirestoreConnectivityStatus;
