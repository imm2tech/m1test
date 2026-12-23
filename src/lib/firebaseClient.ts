import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { recordFirestoreQuotaError, recordFirestoreRead } from './firestoreUsage';

export const DEPLOYMENT_OWNER_EMAIL = 'immb251@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const firebaseClientConfig = Object.freeze({ ...firebaseConfig });

// Reuse existing initialized Firebase app across all modules (Admin Workspace OAuth & User Auth)
export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);

// CRITICAL: Explicitly pass the provisioned named Firestore database ID with auto long-polling fallback
// so restrictive school/corporate Wi-Fi or proxies do not stall WebChannel connections.
function createConfiguredFirestore(): Firestore {
  try {
    return initializeFirestore(
      firebaseApp,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
  }
}

export const firestoreDb = createConfiguredFirestore();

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errMessage = error instanceof Error ? error.message : String(error);
  if (
    errMessage.toLowerCase().includes('quota') ||
    errMessage.toLowerCase().includes('resource-exhausted')
  ) {
    recordFirestoreQuotaError(errMessage);
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };

  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirestoreConnectivityStatus {
  ok: boolean;
  offline: boolean;
  databaseId: string;
  projectId: string;
  message: string;
}

/**
 * Verifies live connectivity against the provisioned Firestore database.
 */
export async function testFirestoreConnection(): Promise<FirestoreConnectivityStatus> {
  if (!firebaseAuth.currentUser) {
    return {
      ok: true,
      offline: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: FIREBASE_PROJECT_ID,
      message: 'พร้อมเชื่อมต่อ Cloud Firestore (รอการยืนยันตัวตน)',
    };
  }
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
    recordFirestoreRead(1);
    return {
      ok: true,
      offline: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: FIREBASE_PROJECT_ID,
      message: 'เชื่อมต่อ Cloud Firestore สำเร็จ',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client offline).');
      return {
        ok: false,
        offline: true,
        databaseId: FIRESTORE_DATABASE_ID,
        projectId: FIREBASE_PROJECT_ID,
        message: 'ไม่สามารถเชื่อมต่อ Cloud Firestore ได้ (client offline) กรุณาตรวจสอบเครือข่ายและการตั้งค่า Firebase',
      };
    }
    // Permission denied on /test/connection before sign-in still confirms Firestore endpoint is reachable
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
      return {
        ok: true,
        offline: false,
        databaseId: FIRESTORE_DATABASE_ID,
        projectId: FIREBASE_PROJECT_ID,
        message: 'เชื่อมต่อ Cloud Firestore สำเร็จ (รอการยืนยันตัวตน)',
      };
    }
    return {
      ok: false,
      offline: false,
      databaseId: FIRESTORE_DATABASE_ID,
      projectId: FIREBASE_PROJECT_ID,
      message: msg,
    };
  }
}

export interface FirebaseConnectivityDiagnostic {
  browserOnline: boolean;
  identityToolkitReachable: boolean;
  authDomainReachable: boolean;
  googleApisReachable: boolean;
  gisReachable: boolean;
  isEmbeddedIframe: boolean;
  appServerReachable: boolean;
  summaryTh: string;
  recommendationTh: string;
}

async function probeUrlReachable(
  url: string,
  options?: { mode?: RequestMode; timeoutMs?: number }
): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), options?.timeoutMs ?? 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      mode: options?.mode ?? 'cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    if ((options?.mode ?? 'cors') === 'no-cors') {
      return true;
    }
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Probes Firebase Auth & Google Sign-In endpoints directly from the user's browser
 * to pinpoint whether `auth/network-request-failed` is caused by offline internet,
 * a blocked ad-blocker/firewall, or nested cross-origin iframe restrictions.
 */
export async function diagnoseFirebaseConnectivity(): Promise<FirebaseConnectivityDiagnostic> {
  const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }

  if (!browserOnline) {
    return {
      browserOnline: false,
      identityToolkitReachable: false,
      authDomainReachable: false,
      googleApisReachable: false,
      gisReachable: false,
      isEmbeddedIframe,
      appServerReachable: false,
      summaryTh: 'เบราว์เซอร์อยู่ในสถานะออฟไลน์ (ไม่มีการเชื่อมต่ออินเทอร์เน็ต)',
      recommendationTh: 'กรุณาเชื่อมต่อ Wi-Fi หรือเน็ตมือถือ แล้วกดลองเข้าสู่ระบบอีกครั้ง',
    };
  }

  const [
    identityToolkitReachable,
    authDomainReachable,
    googleApisReachable,
    gisReachable,
    appServerReachable,
  ] = await Promise.all([
    probeUrlReachable(
      `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      { mode: 'cors', timeoutMs: 5000 }
    ),
    probeUrlReachable(`https://${firebaseConfig.authDomain}/__/auth/iframe`, {
      mode: 'no-cors',
      timeoutMs: 5000,
    }),
    probeUrlReachable('https://apis.google.com/js/api.js', {
      mode: 'no-cors',
      timeoutMs: 5000,
    }),
    probeUrlReachable('https://accounts.google.com/gsi/client', {
      mode: 'no-cors',
      timeoutMs: 5000,
    }),
    probeUrlReachable('/api/health', { mode: 'same-origin', timeoutMs: 4000 }),
  ]);

  if (identityToolkitReachable && (gisReachable || (authDomainReachable && googleApisReachable))) {
    return {
      browserOnline,
      identityToolkitReachable,
      authDomainReachable,
      googleApisReachable,
      gisReachable,
      isEmbeddedIframe,
      appServerReachable,
      summaryTh: 'เชื่อมต่อเซิร์ฟเวอร์ Firebase และ Google Sign-In ได้ปกติแล้ว',
      recommendationTh:
        'อินเทอร์เน็ตปกติครับ — อาการเมื่อสักครู่มักเกิดจากเบราว์เซอร์จำกัด iframe ซ่อนของ Firebase Auth กดปุ่ม "เข้าสู่ระบบ Google (โหมดตรง ไม่ผ่าน Iframe)" ด้านบน หรือใช้อีเมล/รหัสผ่านได้เลยครับ',
    };
  }

  if (identityToolkitReachable && (!authDomainReachable || !googleApisReachable)) {
    return {
      browserOnline,
      identityToolkitReachable,
      authDomainReachable,
      googleApisReachable,
      gisReachable,
      isEmbeddedIframe,
      appServerReachable,
      summaryTh:
        'เชื่อมต่อ Firebase Auth API ได้ แต่เบราว์เซอร์หรือเครือข่ายกำลังบล็อกสคริปต์/โดเมนของ Google Sign-In',
      recommendationTh:
        'แนะนำให้ปิดตัวบล็อกโฆษณา (AdBlock / Brave Shields) ชั่วคราว หรือใช้การเข้าสู่ระบบด้วยอีเมลและรหัสผ่านด้านล่างแทนได้ทันที',
    };
  }

  return {
    browserOnline,
    identityToolkitReachable,
    authDomainReachable,
    googleApisReachable,
    gisReachable,
    isEmbeddedIframe,
    appServerReachable,
    summaryTh: 'เบราว์เซอร์ไม่สามารถติดต่อเซิร์ฟเวอร์ยืนยันตัวตนของ Firebase ได้ในขณะนี้',
    recommendationTh:
      'อาจเกิดจากเครือข่าย Wi-Fi โรงเรียน/องค์กร VPN หรือส่วนขยายเบราว์เซอร์บล็อก googleapis.com ลองสลับเครือข่าย (เช่น 4G/5G) หรือปิดส่วนขยายบล็อกโฆษณาแล้วลองใหม่',
  };
}

