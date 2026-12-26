import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Phase 1 Turso migration: Firebase is kept for Auth only.
 * Firestore SDK is no longer initialized on the client; all data goes
 * through the Render server API backed by Turso.
 */

export const DEPLOYMENT_OWNER_EMAIL = 'immb251@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const firebaseClientConfig = Object.freeze({ ...firebaseConfig });

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
// คง export ไว้ให้โมดูลเฟส 2 (Fun Lab progress ฯลฯ) build ผ่าน เส้นทางเฟส 1 ไม่เรียกใช้แล้ว
export const firestoreDb = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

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

/**
 * Kept for interface compatibility with App.tsx. Now checks the Render
 * server health endpoint instead of reading Firestore.
 */
export async function testFirestoreConnection(): Promise<FirestoreConnectivityStatus> {
  try {
    const res = await fetch('/api/health', { method: 'GET' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return {
      ok: true,
      offline: false,
      databaseId: 'turso',
      projectId: FIREBASE_PROJECT_ID,
      message: 'เชื่อมต่อเซิร์ฟเวอร์สำเร็จ',
    };
  } catch {
    return {
      ok: false,
      offline: true,
      databaseId: 'turso',
      projectId: FIREBASE_PROJECT_ID,
      message: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต',
    };
  }
}

export const diagnoseFirebaseConnectivity = testFirestoreConnection;
