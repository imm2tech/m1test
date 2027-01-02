import { firebaseAuth } from './firebaseClient';
import { AuthUser } from '../types/auth';
import {
  Difficulty,
  ExamSession,
  GradeLevel,
  Question,
  SubjectKey,
} from '../types/exam';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import {
  EncryptedAnswerVault,
  EncryptedOfflinePayload,
  OFFLINE_VAULT_ALG,
  OFFLINE_VAULT_KDF,
  checkOfflineCodeVerifier,
  decryptOfflineAnswerVault,
  decryptOfflinePayload,
  encryptOfflinePayload,
  makeOfflineCodeVerifier,
} from './offlineVaultCrypto';
import { getSessionToken } from './sessionToken';

export type OfflinePackPresetKey = 'lite' | 'standard' | 'full';

export interface OfflinePackMeta {
  packId: string;
  version: string;
  preset: OfflinePackPresetKey;
  gradeFilter: GradeLevel | 'all';
  subjects: SubjectKey[];
  totalQuestions: number;
  bySubject: Record<SubjectKey, number>;
  byGrade: Record<GradeLevel, number>;
  artworkCount: number;
  cachedArtworkCount: number;
  checksum: string;
  createdAt: string;
  storedAt: string;
  estimatedSizeBytes: number;
  isEncrypted?: boolean;
  pinHint?: string;
  lockedBy?: string;
  lockedByRole?: string;
}

export interface OfflinePackBundle {
  meta: OfflinePackMeta;
  artworkUrls: string[];
  /** Sanitized questions (when isEncrypted=true, contains ZERO plaintext answers, explanations, or hints) */
  questions: Question[];
  /** Whole-pack encryption: questions are stored only inside this payload at rest / in exported files */
  encryptedQuestions?: EncryptedOfflinePayload;
  encryptedAnswerVault?: EncryptedAnswerVault;
}

export interface OfflinePackServerSummary {
  ok: boolean;
  serverTime: string;
  totalQuestionsAvailable: number;
  bySubject: Record<SubjectKey, number>;
  byGradeLevel: Record<string, number>;
  artworkCount: number;
  artworkUrls: string[];
  encryptionRequired?: boolean;
  presets: Array<{
    key: OfflinePackPresetKey;
    labelTh: string;
    targetCount: number;
    estimatedMb: number;
    descTh: string;
  }>;
}

export interface OfflinePendingSyncItem {
  id: string;
  kind: 'exam_session';
  userId: string;
  title: string;
  completedAt: string;
  score: number;
  totalQuestions: number;
  accuracy: number;
  session: ExamSession;
  synced: boolean;
}

const IDB_NAME = 'smart_m1_offline_vault_v1';
const IDB_VERSION = 1;
const STORE_PACKS = 'packs';
const PACK_KEY_PRIMARY = 'primary_pack';
const MEDIA_CACHE_NAME = 'smart-m1-offline-media-v1';

const META_LS_KEY = 'smart_m1_offline_pack_meta_v1';
const OFFLINE_AUTH_USER_KEY = 'smart_m1_offline_last_user_v1';
const OFFLINE_SYNC_OUTBOX_KEY = 'smart_m1_offline_sync_outbox_v1';
const OFFLINE_MODE_PREF_KEY = 'smart_m1_offline_force_mode_v1';

/* ==================== INDEXEDDB CORE ==================== */

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('เบราว์เซอร์นี้ไม่รองรับ IndexedDB'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PACKS)) {
        db.createObjectStore(STORE_PACKS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('ไม่สามารถเปิดคลังออฟไลน์ในเครื่องได้'));
  });
}

async function idbPut<T>(key: string, value: T): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PACKS, 'readwrite');
    tx.objectStore(STORE_PACKS).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('บันทึกชุดออฟไลน์ลงเครื่องไม่สำเร็จ'));
    };
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openVaultDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as T | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('อ่านคลังออฟไลน์ไม่สำเร็จ'));
      };
    });
  } catch {
    return null;
  }
}

async function idbDelete(key: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      tx.objectStore(STORE_PACKS).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('ลบข้อมูลคลังออฟไลน์ไม่สำเร็จ'));
      };
    });
  } catch {
    // ignore
  }
}

/* ==================== FAST LOCALSTORAGE META + OFFLINE AUTH ==================== */

export function getStoredOfflinePackMeta(): OfflinePackMeta | null {
  try {
    const raw = window.localStorage.getItem(META_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflinePackMeta;
    if (!parsed || typeof parsed.totalQuestions !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveOfflinePackMetaFast(meta: OfflinePackMeta | null): void {
  try {
    if (!meta) {
      window.localStorage.removeItem(META_LS_KEY);
    } else {
      window.localStorage.setItem(META_LS_KEY, JSON.stringify(meta));
    }
  } catch {
    // ignore quota errors
  }
}

export function saveLastAuthenticatedUserForOffline(user: AuthUser): void {
  try {
    const safeUser: AuthUser = {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      gradeLevel: user.gradeLevel,
      gradeAcademicYear: user.gradeAcademicYear,
      gradeLocked: user.gradeLocked,
      status: user.status,
      authProvider: user.authProvider,
      emailVerified: user.emailVerified,
      parentalConsentAccepted: user.parentalConsentAccepted,
      parentalConsentAt: user.parentalConsentAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      lastLoginAt: user.lastLoginAt,
    };
    window.localStorage.setItem(OFFLINE_AUTH_USER_KEY, JSON.stringify(safeUser));
  } catch {
    // ignore
  }
}

export function clearLastAuthenticatedUserForOffline(): void {
  try {
    window.localStorage.removeItem(OFFLINE_AUTH_USER_KEY);
  } catch {
    // ignore
  }
}

export function getLastAuthenticatedUserForOffline(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(OFFLINE_AUTH_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    if (!parsed || !parsed.id || !parsed.displayName) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createOfflineGuestUser(displayName = 'นักเรียนออฟไลน์ (Pack & Go)'): AuthUser {
  const now = new Date().toISOString();
  return {
    id: 'offline_pack_student_local',
    username: 'offline_student',
    email: 'offline@smart-m1.local',
    displayName,
    role: 'STUDENT',
    gradeLevel: 'P6',
    status: 'ACTIVE',
    authProvider: 'offline_pack',
    emailVerified: true,
    parentalConsentAccepted: true,
    parentalConsentAt: now,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };
}

export function isOfflineUser(user: AuthUser | null | undefined): boolean {
  return Boolean(user && (user.authProvider === 'offline_pack' || user.id === 'offline_pack_student_local'));
}

export function getOfflineForceModePref(): boolean {
  try {
    return window.localStorage.getItem(OFFLINE_MODE_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOfflineForceModePref(enabled: boolean): void {
  try {
    window.localStorage.setItem(OFFLINE_MODE_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

/* ===== Offline access code gate (admin-set) ===== */
const OFFLINE_UNLOCK_CACHE_KEY='smart-m1:offline-unlock-cache';
let offlineAccessCodeMemory='';

/* ===== On-device offline-code guessing lock =====
 * Online verification is already rate-limited server-side, but the
 * cached-verifier check and the answer-vault unlock run entirely on
 * the device, so guesses there were unbounded (PBKDF2 slowed each
 * try, nothing stopped a script). 5 definitively-wrong codes inside
 * 5 minutes lock further code entry on this device for 2 minutes.
 * Only definitive wrong-code results count: a missing/expired cache,
 * a not-configured code, a network failure or a broken pack never
 * lock a student or admin who typed the right code. A correct code
 * clears the counter. This is a speed bump on a device the attacker
 * already holds, not a substitute for a strong admin code. */
export const OFFLINE_CODE_LOCK_RULE = {
  maxFailures: 5,
  windowMs: 5 * 60_000,
  lockMs: 2 * 60_000,
} as const;
const OFFLINE_CODE_LOCK_KEY = 'smart_m1_offline_code_lock_v1';

export interface OfflineCodeLockState {
  failures: number[];
  lockedUntil: number;
}

export function evaluateOfflineCodeLock(
  state: OfflineCodeLockState,
  now: number
): { locked: boolean; retryAfterSeconds: number } {
  if (state.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((state.lockedUntil - now) / 1000)),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function applyOfflineCodeFailure(
  state: OfflineCodeLockState,
  now: number
): OfflineCodeLockState {
  if (state.lockedUntil > now) return state;
  const failures = [
    ...state.failures.filter((t) => t > now - OFFLINE_CODE_LOCK_RULE.windowMs),
    now,
  ];
  if (failures.length >= OFFLINE_CODE_LOCK_RULE.maxFailures) {
    return { failures: [], lockedUntil: now + OFFLINE_CODE_LOCK_RULE.lockMs };
  }
  return { failures, lockedUntil: 0 };
}

function readOfflineCodeLockState(): OfflineCodeLockState {
  try {
    const raw = window.localStorage.getItem(OFFLINE_CODE_LOCK_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<OfflineCodeLockState>) : null;
    return {
      failures: Array.isArray(parsed?.failures)
        ? parsed.failures.filter((t): t is number => typeof t === 'number')
        : [],
      lockedUntil: typeof parsed?.lockedUntil === 'number' ? parsed.lockedUntil : 0,
    };
  } catch {
    return { failures: [], lockedUntil: 0 };
  }
}

function writeOfflineCodeLockState(state: OfflineCodeLockState): void {
  try {
    window.localStorage.setItem(OFFLINE_CODE_LOCK_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable: lock simply does not persist
  }
}

export function assertOfflineCodeNotLocked(now: number = Date.now()): void {
  const { locked, retryAfterSeconds } = evaluateOfflineCodeLock(
    readOfflineCodeLockState(),
    now
  );
  if (locked) {
    throw new Error(
      `กรอกรหัสออฟไลน์ผิดหลายครั้ง กรุณารออีก ${retryAfterSeconds} วินาทีแล้วลองใหม่`
    );
  }
}

export function recordOfflineCodeFailure(now: number = Date.now()): void {
  writeOfflineCodeLockState(applyOfflineCodeFailure(readOfflineCodeLockState(), now));
}

export function clearOfflineCodeFailures(): void {
  writeOfflineCodeLockState({ failures: [], lockedUntil: 0 });
}

function isWrongOfflineCodeError(err: unknown): boolean {
  return err instanceof Error && err.message.includes('รหัสออฟไลน์') && err.message.includes('ไม่ถูกต้อง');
}

export function getOfflineAccessCodeMemory(){return offlineAccessCodeMemory;}
export async function verifyOfflineAccessCode(code:string):Promise<void>{
  const clean=code.trim(); if(clean.length<4) throw new Error('กรุณาใส่รหัสออฟไลน์ที่ผู้ดูแลระบบตั้งไว้');
  assertOfflineCodeNotLocked();
  // Online: server verifies against Turso hash
  try{
    const res=await fetch('/api/offline-access/verify',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-Requested-With':'SmartM1Client'},body:JSON.stringify({code:clean})});
    const data=await res.json().catch(()=>({}));
    if(res.ok&&data?.ok){
      const v=await makeOfflineCodeVerifier(clean);
      try{window.localStorage.setItem(OFFLINE_UNLOCK_CACHE_KEY,JSON.stringify({...v,expiresAt:Date.now()+7*24*3600*1000}));}catch{}
      clearOfflineCodeFailures();
      offlineAccessCodeMemory=clean; return;
    }
    if(res.status===401){
      // Definitive wrong code: counts toward the on-device lock.
      recordOfflineCodeFailure();
      throw new Error(typeof data?.error==='string'?data.error:'รหัสออฟไลน์ไม่ถูกต้อง');
    }
    if(res.status===403||res.status===429) throw new Error(typeof data?.error==='string'?data.error:'รหัสออฟไลน์ไม่ถูกต้อง');
    if(res.status===404) throw new Error(typeof data?.error==='string'?data.error:'ผู้ดูแลระบบยังไม่ได้ตั้งรหัสออฟไลน์ กรุณาล็อกอินเป็นแอดมินแล้วตั้งรหัสใน Admin Center ก่อน');
    throw new Error('offline');
  }catch(err){
    if(err instanceof Error && err.message!=='offline' && !/fetch|network/i.test(err.message)) throw err;
    // Offline: check cached verifier with expiry (7 days from last online verify)
    let cacheUsable=false;
    try{
      const raw=window.localStorage.getItem(OFFLINE_UNLOCK_CACHE_KEY);
      const cache=raw?JSON.parse(raw):null;
      cacheUsable=Boolean(cache&&cache.expiresAt>Date.now()&&cache.saltB64&&cache.verifierB64);
      if(cacheUsable&&await checkOfflineCodeVerifier(clean,cache.saltB64,cache.verifierB64)){
        clearOfflineCodeFailures();
        offlineAccessCodeMemory=clean; return;
      }
    }catch{}
    // Only a mismatch against a live cached verifier is a definitive
    // wrong code; no/expired cache may mean the right code typed on
    // a device that simply has not verified online recently.
    if(cacheUsable) recordOfflineCodeFailure();
    throw new Error('รหัสออฟไลน์ไม่ถูกต้อง หรือการปลดล็อกในเครื่องหมดอายุ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่');
  }
}
export async function adminSetOfflineAccessCode(code:string):Promise<void>{
  const clean=code.trim();
  if(clean.length<6||clean.length>32) throw new Error('รหัสออฟไลน์ต้องมี 6–32 ตัวอักษร');
  const token=getSessionToken();
  const res=await fetch('/api/admin/offline-access-code',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-Requested-With':'SmartM1Client',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({code:clean})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(typeof data?.error==='string'?data.error:'ตั้งรหัสออฟไลน์ไม่สำเร็จ');
  const st=await fetch('/api/offline-access/status',{credentials:'include',headers:{'X-Requested-With':'SmartM1Client'}}).then(r=>r.json()).catch(()=>null);
  if(!st?.configured) throw new Error('บันทึกรหัสออฟไลน์ไม่สำเร็จ กรุณาลองอีกครั้ง');
  // Keep this device in sync with the rotated code. Packs encrypted
  // with the old code still need a re-pack to open with the new one.
  offlineAccessCodeMemory=clean;
  try{
    const v=await makeOfflineCodeVerifier(clean);
    window.localStorage.setItem(OFFLINE_UNLOCK_CACHE_KEY,JSON.stringify({...v,expiresAt:Date.now()+7*24*3600*1000}));
  }catch{}
}
/* ==================== API HELPERS (ADMIN-ONLY + ENCRYPTED) ==================== */

async function buildAdminAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'X-Requested-With': 'SmartM1Client', ...(extra ?? {}) };
  const sessionToken = getSessionToken();
  if (sessionToken) headers['Authorization'] = `Bearer ${sessionToken}`;
  const fbUser = firebaseAuth.currentUser;
  if (fbUser) {
    try {
      const token = await fbUser.getIdToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    } catch {
      // ignore if offline
    }
  }
  return headers;
}

export async function fetchOfflinePackSummary(): Promise<OfflinePackServerSummary> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/offline-pack/summary', {
    method: 'GET',
    headers,
    credentials: 'include',
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
  }
  return data as OfflinePackServerSummary;
}

export async function fetchOfflinePackBundleFromServer(params: {
  preset: OfflinePackPresetKey;
  grade: GradeLevel | 'all';
  subjects: SubjectKey[];
  unlockPin: string;
  pinHint?: string;
}): Promise<{
  meta: Omit<OfflinePackMeta, 'cachedArtworkCount' | 'storedAt' | 'estimatedSizeBytes'>;
  artworkUrls: string[];
  questions: Question[];
  encryptedAnswerVault: EncryptedAnswerVault;
}> {
  const pin = params.unlockPin.trim();
  if (pin.length < 6 || pin.length > 32) {
    throw new Error('กรุณาใส่รหัสออฟไลน์ของแอดมิน 6–32 ตัวอักษร');
  }
  const headers = await buildAdminAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/offline-pack/bundle', {
    method: 'POST',
    headers,
    credentials: 'include',
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      preset: params.preset,
      grade: params.grade,
      subjects: params.subjects,
      unlockPin: pin,
      pinHint: params.pinHint?.trim() || undefined,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (
    !res.ok ||
    !Array.isArray(data?.questions) ||
    data.questions.length === 0 ||
    !data?.encryptedAnswerVault
  ) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'ดาวน์โหลดชุดข้อสอบออฟไลน์แบบเข้ารหัสไม่สำเร็จ (เซิร์ฟเวอร์ส่งชุดว่างกลับมา ชุดเดิมในเครื่องยังไม่ถูกแทนที่)'
    );
  }
  return data;
}

/* ==================== CACHE STORAGE MEDIA PRECACHER ==================== */

export async function precacheOfflineArtworkUrls(
  urls: string[],
  onProgress?: (done: number, total: number) => void
): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    onProgress?.(urls.length, urls.length);
    return 0;
  }
  let cachedCount = 0;
  try {
    const cache = await window.caches.open(MEDIA_CACHE_NAME);
    const uniqueUrls = Array.from(new Set(['/', '/index.html', ...urls]));
    let done = 0;
    const total = uniqueUrls.length;
    for (const url of uniqueUrls) {
      try {
        const res = await fetch(url, { cache: 'reload' });
        if (res.ok) {
          await cache.put(url, res.clone());
          if (url !== '/' && url !== '/index.html') {
            cachedCount += 1;
          }
        }
      } catch {
        // skip individual asset fetch error cleanly
      } finally {
        done += 1;
        onProgress?.(done, total);
      }
    }
  } catch {
    // ignore cache storage errors
  }
  return cachedCount;
}

/* ==================== PACK TO DEVICE (ENCRYPTED VAULT FLOW) ==================== */

export interface PackProgressState {
  stage: 'fetching' | 'saving_vault' | 'caching_media' | 'done';
  percent: number;
  labelTh: string;
}

function stripPlaintextAnswersForVault(q: Question): Question {
  const {
    correctIndex: _c,
    acceptedAnswers: _a,
    explanation: _e,
    hint: _h,
    explanation_illustration_data: _ei,
    ...rest
  } = q;
  return {
    ...rest,
    hint: '',
    pool: 'OFFLINE_PRACTICE',
  };
}

export async function downloadAndInstallOfflinePack(
  params: {
    preset: OfflinePackPresetKey;
    grade: GradeLevel | 'all';
    subjects: SubjectKey[];
    unlockPin: string;
    pinHint?: string;
    cacheArtwork?: boolean;
  },
  onProgress?: (state: PackProgressState) => void
): Promise<OfflinePackBundle> {
  onProgress?.({
    stage: 'fetching',
    percent: 15,
    labelTh: 'กำลังเข้ารหัสคลังเฉลย (AES-256) และดึงชุดข้อสอบจากเซิร์ฟเวอร์...',
  });

  const fetched = await fetchOfflinePackBundleFromServer({
    preset: params.preset,
    grade: params.grade,
    subjects: params.subjects,
    unlockPin: params.unlockPin,
    pinHint: params.pinHint,
  });

  onProgress?.({
    stage: 'saving_vault',
    percent: 55,
    labelTh: `กำลังบันทึกข้อสอบเข้ารหัส ${fetched.questions.length.toLocaleString()} ข้อลงคลังออฟไลน์ในเครื่อง...`,
  });

  let cachedArtworkCount = 0;
  if (params.cacheArtwork !== false && fetched.artworkUrls.length > 0) {
    onProgress?.({
      stage: 'caching_media',
      percent: 65,
      labelTh: `กำลังแคชภาพลานเกมและไอคอนแอป (${fetched.artworkUrls.length} ไฟล์)...`,
    });
    cachedArtworkCount = await precacheOfflineArtworkUrls(
      fetched.artworkUrls,
      (done, total) => {
        const pct = 65 + Math.round((done / Math.max(1, total)) * 30);
        onProgress?.({
          stage: 'caching_media',
          percent: Math.min(96, pct),
          labelTh: `กำลังแคชไฟล์ภาพออฟไลน์ (${done}/${total})...`,
        });
      }
    );
  }

  const sanitizedQuestions = fetched.questions.map(stripPlaintextAnswersForVault);
  const approxBytes = new Blob([
    JSON.stringify({ questions: sanitizedQuestions, encryptedAnswerVault: fetched.encryptedAnswerVault }),
  ]).size;

  const fullMeta: OfflinePackMeta = {
    ...fetched.meta,
    isEncrypted: true,
    cachedArtworkCount,
    storedAt: new Date().toISOString(),
    estimatedSizeBytes: approxBytes,
  };

  // Questions and answer vault must share one code: the pin the
  // server just verified, never a stale in-memory code from before
  // a rotation.
  const code = params.unlockPin.trim();
  offlineAccessCodeMemory = code;
  const encryptedQuestions = await encryptOfflinePayload(JSON.stringify(sanitizedQuestions), code);
  const bundle: OfflinePackBundle = {
    meta: fullMeta,
    artworkUrls: fetched.artworkUrls,
    questions: sanitizedQuestions,
    encryptedQuestions,
    encryptedAnswerVault: fetched.encryptedAnswerVault,
  };
  await idbPut(PACK_KEY_PRIMARY, { ...bundle, questions: [] });
  saveOfflinePackMetaFast(fullMeta);

  onProgress?.({
    stage: 'done',
    percent: 100,
    labelTh: `แพ็กและเข้ารหัสสำเร็จ! พร้อมใช้งานออฟไลน์ทันที (${fullMeta.totalQuestions.toLocaleString()} ข้อ)`,
  });

  return bundle;
}

export async function loadInstalledOfflinePack(
  codeOverride?: string
): Promise<OfflinePackBundle | null> {
  const bundle = await idbGet<OfflinePackBundle>(PACK_KEY_PRIMARY);
  if (!bundle) return null;
  if (bundle.encryptedQuestions) {
    const code = (codeOverride || offlineAccessCodeMemory || '').trim();
    if (!code) return null; // locked until admin code entered
    const questions = JSON.parse(await decryptOfflinePayload(bundle.encryptedQuestions, code)) as Question[];
    saveOfflinePackMetaFast(bundle.meta);
    return { ...bundle, questions };
  }
  // Legacy plaintext pack in device storage: refuse and clear it
  await idbDelete(PACK_KEY_PRIMARY); saveOfflinePackMetaFast(null);
  return null;
}
export async function exportEncryptedOfflinePack(bundle: OfflinePackBundle): Promise<string> {
  const code = offlineAccessCodeMemory;
  if (!code) throw new Error('กรุณาใส่รหัสออฟไลน์ก่อนส่งออกไฟล์');
  if (!bundle.encryptedAnswerVault) throw new Error('ไม่พบคลังเฉลยเข้ารหัสในชุดข้อสอบนี้');
  // Refuse to export a file whose answers do not open with the
  // current code (e.g. pack made before a code rotation).
  await decryptOfflineAnswerVault(bundle.encryptedAnswerVault, code);
  const encryptedQuestions = bundle.questions.length > 0
    ? await encryptOfflinePayload(JSON.stringify(bundle.questions.map(stripPlaintextAnswersForVault)), code)
    : bundle.encryptedQuestions;
  if (!encryptedQuestions) throw new Error('ไม่พบข้อสอบเข้ารหัสในชุดนี้ กรุณาแพ็กชุดใหม่ก่อนส่งออก');
  return JSON.stringify({ meta: bundle.meta, artworkUrls: bundle.artworkUrls, encryptedQuestions, encryptedAnswerVault: bundle.encryptedAnswerVault });
}

export async function loadAllOfflineVaultQuestions(): Promise<Question[]> {
  const bundle = await loadInstalledOfflinePack();
  if (bundle && bundle.questions.length > 0) {
    return bundle.questions;
  }
  return OFFLINE_PRACTICE_POOL;
}

function decodedBase64Length(value: unknown): number {
  if (typeof value !== 'string' || value.length === 0) return -1;
  // Canonical base64 only (real packs are produced by Buffer/btoa).
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return -1;
  }
  try {
    if (typeof atob === 'function') return atob(value).length;
    return Buffer.from(value, 'base64').length;
  } catch {
    return -1;
  }
}

/**
 * Strict envelope check for an imported pack, applied to BOTH the
 * encrypted questions and the encrypted answer vault before any
 * decryption: exact alg/kdf, present canonical-base64 salt/iv/tag/ct
 * with the real lengths (salt 16, iv 16, HMAC tag 32), and a sane
 * PBKDF2 iteration count. A legacy plaintext pack, a missing/partial
 * envelope, or a plaintext questions array riding along is refused
 * here; a tampered ciphertext then fails the HMAC tag check during
 * decryption in the import below.
 */
export function assertValidOfflinePackEnvelopes(parsed: Partial<OfflinePackBundle>): {
  encryptedQuestions: EncryptedOfflinePayload;
  encryptedAnswerVault: EncryptedAnswerVault;
} {
  const refuse = (detail: string): never => {
    throw new Error(
      `ปฏิเสธการนำเข้า: ${detail} กรุณาสร้างไฟล์ใหม่จากระบบ Offline Pack & Go ของแอดมิน`
    );
  };
  if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
    refuse('ไฟล์มีข้อสอบแบบไม่เข้ารหัส (แพ็กเก่า)');
  }
  const checkEnvelope = (envelope: unknown, label: string): void => {
    const env = envelope as Record<string, unknown> | null | undefined;
    if (!env || typeof env !== 'object') refuse(`ไม่พบส่วนเข้ารหัส${label}`);
    if (env!.alg !== OFFLINE_VAULT_ALG) refuse(`ส่วนเข้ารหัส${label}ใช้ alg ไม่ถูกต้อง`);
    if (env!.kdf !== OFFLINE_VAULT_KDF) refuse(`ส่วนเข้ารหัส${label}ใช้ kdf ไม่ถูกต้อง`);
    const iterations = Number(env!.iterations);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 600_000) {
      refuse(`ส่วนเข้ารหัส${label}มีจำนวนรอบ PBKDF2 ไม่ถูกต้อง`);
    }
    if (decodedBase64Length(env!.saltB64) !== 16) refuse(`ส่วนเข้ารหัส${label}ขาด salt ที่ถูกต้อง`);
    if (decodedBase64Length(env!.ivB64) !== 16) refuse(`ส่วนเข้ารหัส${label}ขาด iv ที่ถูกต้อง`);
    if (decodedBase64Length(env!.tagB64) !== 32) refuse(`ส่วนเข้ารหัส${label}ขาดแท็กยืนยันที่ถูกต้อง`);
    if (decodedBase64Length(env!.ctB64) <= 0) refuse(`ส่วนเข้ารหัส${label}ขาดข้อมูลเข้ารหัส`);
  };
  checkEnvelope(parsed?.encryptedQuestions, 'ข้อสอบทั้งชุด');
  checkEnvelope(parsed?.encryptedAnswerVault, 'เฉลย');
  return {
    encryptedQuestions: parsed.encryptedQuestions as EncryptedOfflinePayload,
    encryptedAnswerVault: parsed.encryptedAnswerVault as EncryptedAnswerVault,
  };
}

export async function importOfflinePackFromJsonFile(file: File): Promise<OfflinePackBundle> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<OfflinePackBundle>;
  const { encryptedQuestions, encryptedAnswerVault: vault } =
    assertValidOfflinePackEnvelopes(parsed);
  if (!offlineAccessCodeMemory) throw new Error('กรุณาใส่รหัสออฟไลน์ก่อนนำเข้าไฟล์');
  // HMAC tag verification inside decrypt refuses a tampered
  // ciphertext (or a pack made with a different code) for both parts.
  try {
    parsed.questions = JSON.parse(
      await decryptOfflinePayload(encryptedQuestions, offlineAccessCodeMemory)
    ) as Question[];
  } catch {
    throw new Error(
      'ปฏิเสธการนำเข้า: ข้อสอบในไฟล์นี้เปิดด้วยรหัสออฟไลน์ปัจจุบันไม่ได้ หรือไฟล์ถูกแก้ไข กรุณาแพ็กชุดใหม่ด้วยรหัสปัจจุบัน'
    );
  }
  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error('ปฏิเสธการนำเข้า: ไฟล์ชุดออฟไลน์นี้ไม่มีข้อสอบ กรุณาแพ็กชุดใหม่');
  }
  // Verify the answer vault opens with the same code before
  // overwriting the installed pack; otherwise the exam would start
  // fine and only fail at answer-unlock time.
  let answerMap: Awaited<ReturnType<typeof decryptOfflineAnswerVault>>;
  try {
    answerMap = await decryptOfflineAnswerVault(vault, offlineAccessCodeMemory);
  } catch {
    throw new Error(
      'ปฏิเสธการนำเข้า: เฉลยในไฟล์นี้เปิดด้วยรหัสออฟไลน์ปัจจุบันไม่ได้ (อาจแพ็กด้วยรหัสเก่า) กรุณาแพ็กชุดใหม่ด้วยรหัสปัจจุบัน'
    );
  }
  // Questions and vault must be a matched pair from one pack.
  if (
    (typeof vault.keyCount === 'number' && vault.keyCount !== parsed.questions.length) ||
    parsed.questions.some((q) => !q || typeof q.id !== 'string' || !answerMap[q.id])
  ) {
    throw new Error(
      'ปฏิเสธการนำเข้า: ข้อสอบกับเฉลยในไฟล์นี้ไม่ใช่ชุดเดียวกัน กรุณาแพ็กชุดใหม่จากระบบ Offline Pack & Go'
    );
  }

  const normalizedQuestions: Question[] = parsed.questions.map((q) =>
    stripPlaintextAnswersForVault(q)
  );
  const bySubject: Record<SubjectKey, number> = {
    math: 0,
    science: 0,
    english: 0,
    thai: 0,
    social: 0,
    aptitude: 0,
  };
  const byGrade: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
  for (const q of normalizedQuestions) {
    if (q.subject in bySubject) bySubject[q.subject] += 1;
    const g = (q.gradeLevel ?? 'P6') as GradeLevel;
    if (g in byGrade) byGrade[g] += 1;
  }
  const nowIso = new Date().toISOString();
  const meta: OfflinePackMeta = {
    packId: parsed.meta?.packId || `IMPORTED-LOCKED-${Date.now().toString(36).toUpperCase()}`,
    version: parsed.meta?.version || '3.7.0-offline-encrypted',
    preset: parsed.meta?.preset || 'full',
    gradeFilter: parsed.meta?.gradeFilter || 'all',
    subjects: parsed.meta?.subjects || ['math', 'science', 'english', 'thai', 'social', 'aptitude'],
    totalQuestions: normalizedQuestions.length,
    bySubject,
    byGrade,
    artworkCount: parsed.artworkUrls?.length ?? 0,
    cachedArtworkCount: parsed.meta?.cachedArtworkCount ?? 0,
    checksum: parsed.meta?.checksum || 'IMPORTED-ENC',
    createdAt: parsed.meta?.createdAt || nowIso,
    storedAt: nowIso,
    estimatedSizeBytes: text.length,
    isEncrypted: true,
    pinHint: vault.pinHint || parsed.meta?.pinHint,
    lockedBy: vault.lockedBy || parsed.meta?.lockedBy,
    lockedByRole: vault.lockedByRole || parsed.meta?.lockedByRole,
  };
  const bundle: OfflinePackBundle = {
    meta,
    artworkUrls: Array.isArray(parsed.artworkUrls) ? parsed.artworkUrls : [],
    questions: normalizedQuestions,
    encryptedQuestions,
    encryptedAnswerVault: vault,
  };
  await idbPut(PACK_KEY_PRIMARY, { ...bundle, questions: [] });
  saveOfflinePackMetaFast(meta);
  return bundle;
}

export async function clearInstalledOfflinePack(): Promise<void> {
  await idbDelete(PACK_KEY_PRIMARY);
  saveOfflinePackMetaFast(null);
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete(MEDIA_CACHE_NAME);
    } catch {
      // ignore
    }
  }
}

/* ==================== LOCAL QUESTION SELECTION + PIN DECRYPTION ==================== */

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const OFFLINE_SEEN_LEDGER_PREFIX = 'smart_m1_seen_questions_v1_';

export function getOfflineSeenQuestionIds(userId?: string | null): string[] {
  try {
    const key = `${OFFLINE_SEEN_LEDGER_PREFIX}${userId || 'local'}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recordOfflineSeenQuestionIds(
  userId: string | null | undefined,
  questionIds: string[]
): void {
  if (!Array.isArray(questionIds) || questionIds.length === 0) return;
  try {
    const key = `${OFFLINE_SEEN_LEDGER_PREFIX}${userId || 'local'}`;
    const existing = getOfflineSeenQuestionIds(userId);
    const merged = Array.from(new Set([...existing, ...questionIds])).slice(-5000);
    window.localStorage.setItem(key, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

function shuffleChoicesWithOrder(q: Question): {
  question: Question;
  order: [number, number, number, number] | null;
} {
  if (!Array.isArray(q.choices) || q.choices.length !== 4) {
    return { question: q, order: null };
  }
  const slots: [number, number, number, number] = [0, 1, 2, 3];
  for (let i = slots.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = slots[i];
    slots[i] = slots[j];
    slots[j] = tmp;
  }
  const nextChoices = slots.map((idx) => q.choices[idx]) as [string, string, string, string];
  if (typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3) {
    const nextCorrect = slots.indexOf(q.correctIndex) as 0 | 1 | 2 | 3;
    return {
      question: { ...q, choices: nextChoices, correctIndex: nextCorrect },
      order: slots,
    };
  }
  // Encrypted question (correctIndex not present) — still shuffle display choices and record permutation!
  return {
    question: { ...q, choices: nextChoices },
    order: slots,
  };
}

function pickBalancedOffline(pool: Question[], target: number, multiSubject: boolean): Question[] {
  if (!multiSubject || pool.length <= target) {
    return shuffleArray(pool).slice(0, target);
  }
  const bySubj = new Map<SubjectKey, Question[]>();
  for (const q of shuffleArray(pool)) {
    const arr = bySubj.get(q.subject) ?? [];
    arr.push(q);
    bySubj.set(q.subject, arr);
  }
  const subjKeys = shuffleArray(Array.from(bySubj.keys()));
  const picked: Question[] = [];
  const pickedIds = new Set<string>();
  let progress = true;
  while (picked.length < target && progress) {
    progress = false;
    for (const sk of subjKeys) {
      if (picked.length >= target) break;
      const bucket = bySubj.get(sk);
      if (bucket && bucket.length > 0) {
        const nextQ = bucket.shift()!;
        if (!pickedIds.has(nextQ.id)) {
          picked.push(nextQ);
          pickedIds.add(nextQ.id);
          progress = true;
        }
      }
    }
  }
  return shuffleArray(picked);
}

export function selectEncryptedOfflineExamSet(
  vaultQuestions: Question[],
  params: {
    subject?: SubjectKey | 'all';
    subjects?: SubjectKey[];
    gradeLevel?: GradeLevel | 'all';
    difficulty?: Difficulty | 'all';
    count: number;
    questionIds?: string[];
    seenQuestionIds?: string[];
  }
): {
  questions: Question[];
  choiceOrders: Record<string, [number, number, number, number]>;
} {
  const pool = vaultQuestions.length > 0 ? vaultQuestions : OFFLINE_PRACTICE_POOL;
  const choiceOrders: Record<string, [number, number, number, number]> = {};

  const finalizeShuffled = (rawList: Question[]) => {
    const questions = rawList.map((q) => {
      const { question, order } = shuffleChoicesWithOrder({ ...q, pool: 'OFFLINE_PRACTICE' });
      if (order) choiceOrders[q.id] = order;
      return question;
    });
    return { questions, choiceOrders };
  };

  if (params.questionIds && params.questionIds.length > 0) {
    const idMap = new Map(pool.map((q) => [q.id, q]));
    const exact = params.questionIds
      .map((id) => idMap.get(id))
      .filter((q): q is Question => Boolean(q));
    if (exact.length > 0) return finalizeShuffled(exact);
  }

  const isStrictLowerPrimary =
    (params.gradeLevel === 'P4' || params.gradeLevel === 'P5') &&
    (!params.difficulty || params.difficulty === 'all');

  let filtered = pool.filter((q) => {
    if (params.subjects && params.subjects.length > 0) {
      if (!params.subjects.includes(q.subject)) return false;
    } else if (params.subject && params.subject !== 'all') {
      if (q.subject !== params.subject) return false;
    }
    if (params.gradeLevel && params.gradeLevel !== 'all') {
      if ((q.gradeLevel ?? 'P6') !== params.gradeLevel) return false;
    }
    if (params.difficulty && params.difficulty !== 'all') {
      if (q.difficulty !== params.difficulty) return false;
    } else if (isStrictLowerPrimary) {
      if (q.difficulty !== 'BASIC' && q.difficulty !== 'NORMAL') return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    filtered = pool.filter((q) => {
      if (params.subjects && params.subjects.length > 0) {
        if (!params.subjects.includes(q.subject)) return false;
      } else if (params.subject && params.subject !== 'all') {
        if (q.subject !== params.subject) return false;
      }
      if (params.gradeLevel === 'P4' || params.gradeLevel === 'P5') {
        return (q.gradeLevel ?? 'P6') === params.gradeLevel;
      }
      return true;
    });
  }
  if (filtered.length === 0) filtered = [...pool];

  const seenSet = new Set(params.seenQuestionIds ?? []);
  const multiSubject =
    (Array.isArray(params.subjects) && params.subjects.length > 1) ||
    (!params.subjects && (!params.subject || params.subject === 'all'));
  const unseenPool = filtered.filter((q) => !seenSet.has(q.id));
  const seenPool = filtered.filter((q) => seenSet.has(q.id));
  const target = Math.max(1, Math.min(params.count, filtered.length));

  const pickedUnseen = pickBalancedOffline(unseenPool, Math.min(target, unseenPool.length), multiSubject);
  const remaining = target - pickedUnseen.length;
  const pickedSeen = remaining > 0 ? pickBalancedOffline(seenPool, remaining, multiSubject) : [];

  return finalizeShuffled(shuffleArray([...pickedUnseen, ...pickedSeen]));
}

export function selectQuestionsFromOfflineVault(
  vaultQuestions: Question[],
  params: {
    subject?: SubjectKey | 'all';
    subjects?: SubjectKey[];
    gradeLevel?: GradeLevel | 'all';
    difficulty?: Difficulty | 'all';
    count: number;
    questionIds?: string[];
    seenQuestionIds?: string[];
  }
): Question[] {
  return selectEncryptedOfflineExamSet(vaultQuestions, params).questions;
}

/**
 * Decrypts the locally stored AES-256 answer vault in memory using the unified admin offline code
 * and hydrates the session's questions (remapping correctIndex through choiceOrders).
 * Never writes plaintext answers back to IndexedDB or localStorage.
 */
export async function decryptAndHydrateOfflineSessionQuestions(params: {
  sessionQuestionIds: string[];
  questionMap: Map<string, Question>;
  choiceOrders?: Record<string, [number, number, number, number]>;
  pin: string;
}): Promise<Question[]> {
  assertOfflineCodeNotLocked();
  let bundle: OfflinePackBundle | null;
  let answerMap: Awaited<ReturnType<typeof decryptOfflineAnswerVault>>;
  try {
    bundle = await loadInstalledOfflinePack(params.pin);
    if (!bundle?.encryptedAnswerVault) {
      throw new Error('ไม่พบคลังเฉลยเข้ารหัสในเครื่องนี้');
    }
    answerMap = await decryptOfflineAnswerVault(bundle.encryptedAnswerVault, params.pin);
  } catch (err) {
    // A wrong unlock code counts toward the on-device lock; a
    // missing/broken pack does not.
    if (isWrongOfflineCodeError(err)) recordOfflineCodeFailure();
    throw err;
  }
  clearOfflineCodeFailures();
  const bundleMap = new Map(bundle!.questions.map((q) => [q.id, q]));

  const hydrated: Question[] = [];
  for (const qId of params.sessionQuestionIds) {
    const baseQ = params.questionMap.get(qId) ?? bundleMap.get(qId);
    if (!baseQ) continue;
    const entry = answerMap[qId];
    if (!entry) {
      hydrated.push(baseQ);
      continue;
    }
    const order = params.choiceOrders?.[qId];
    const mappedCorrectIndex: 0 | 1 | 2 | 3 =
      Array.isArray(order) && order.length === 4
        ? (Math.max(0, order.indexOf(entry.correctIndex)) as 0 | 1 | 2 | 3)
        : entry.correctIndex;

    hydrated.push({
      ...baseQ,
      correctIndex: mappedCorrectIndex,
      ...(entry.acceptedAnswers ? { acceptedAnswers: entry.acceptedAnswers } : {}),
      explanation: entry.explanation || '',
      ...(entry.hint ? { hint: entry.hint } : {}),
      ...(entry.explanation_illustration_data
        ? { explanation_illustration_data: entry.explanation_illustration_data }
        : {}),
    });
  }
  return hydrated;
}

/* ==================== OFFLINE SYNC OUTBOX ==================== */

export function listOfflinePendingSyncItems(): OfflinePendingSyncItem[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_SYNC_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflinePendingSyncItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineExamSync(userId: string, session: ExamSession): OfflinePendingSyncItem {
  const existing = listOfflinePendingSyncItems();
  const item: OfflinePendingSyncItem = {
    id: `sync_${session.id}`,
    kind: 'exam_session',
    userId,
    title: session.title,
    completedAt: session.completedAt || new Date().toISOString(),
    score: session.score,
    totalQuestions: session.totalQuestions,
    accuracy: session.accuracy,
    session,
    synced: false,
  };
  const deduped = [item, ...existing.filter((x) => x.id !== item.id)].slice(0, 60);
  try {
    window.localStorage.setItem(OFFLINE_SYNC_OUTBOX_KEY, JSON.stringify(deduped));
  } catch {
    // ignore quota errors
  }
  return item;
}

export function markAllOfflineSyncItemsSynced(): void {
  const existing = listOfflinePendingSyncItems();
  const updated = existing.map((item) => ({ ...item, synced: true }));
  try {
    window.localStorage.setItem(OFFLINE_SYNC_OUTBOX_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
}

export function clearSyncedOfflineOutbox(): void {
  const existing = listOfflinePendingSyncItems().filter((x) => !x.synced);
  try {
    window.localStorage.setItem(OFFLINE_SYNC_OUTBOX_KEY, JSON.stringify(existing));
  } catch {
    // ignore
  }
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
