import {
  Auth,
  GoogleAuthProvider,
  User as FirebaseUser,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  inMemoryPersistence,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  AccountStatus,
  AdminParentLinkRecord,
  AdminSecurityDashboardData,
  AdminStudentInsight,
  AuditLogItem,
  AuthSessionSummary,
  AuthUser,
  BootstrapStatus,
  LinkedChildSummary,
  ServerStudentState,
  StudentParentLinkInfo,
  UserRole,
} from '../types/auth';
import { Question } from '../types/exam';
import {
  DEPLOYMENT_OWNER_EMAIL,
  firebaseAuth,
  firebaseClientConfig,
} from './firebaseClient';
import { DEFAULT_P6_M1_EXAM_DATE } from './gradePolicy';
import { normalizeCalendarDateYmd } from './dateUtils';
import {
  GisAuthError,
  requestGoogleIdentityAccessToken,
  shouldPreferDirectGisSignIn,
} from './gisGoogleSignIn';

/**
 * Phase 1 Turso migration: Firebase Auth only on the client.
 * Profile / student state / settings / announcements go through the Render
 * server API backed by Turso. Parent/admin features are phase 2 and return a
 * clear temporary-unavailable error instead of calling Firestore.
 * Filename and exported names are kept so authClient/App imports do not change.
 */

const PENDING_SIGNUP_META_KEY = 'smart_m1_pending_signup_meta_v302';
const PHASE2_MESSAGE =
  'ฟีเจอร์นี้ปิดชั่วคราวระหว่างย้ายฐานข้อมูล (เฟส 2) กรุณาลองใหม่ภายหลัง';

interface PendingSignupMeta {
  username: string;
  displayName: string;
  role: 'STUDENT' | 'PARENT';
  gradeLevel?: 'P4' | 'P5' | 'P6';
  parentalConsentAccepted: boolean;
}

export interface PersistentAuthResult {
  user: AuthUser | null;
  requiresEmailVerification?: boolean;
  requiresAdminApproval?: boolean;
  needsOwnerBootstrap?: boolean;
  firebaseEmail?: string | null;
  message?: string;
}

export interface SqliteMigrationSnapshot {
  source: string;
  exportedAt: string;
  checksum: string;
  counts: { users: number; studentStates: number; parentLinks: number; auditLogs: number };
  users: unknown[];
  studentStates: unknown[];
  parentLinks: unknown[];
}

export interface MigrationRunResult {
  ok: boolean;
  message?: string;
  [key: string]: unknown;
}

let cachedCurrentUser: AuthUser | null = null;
let cachedStateVersion: number | null = null;
const loginAttemptTimestamps: number[] = [];

function phase2Error(): Error {
  return new Error(PHASE2_MESSAGE);
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('Authentication required');
  const token = await fbUser.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'SmartM1Client',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`);
  }
  return data as T;
}

function savePendingSignupMeta(meta: PendingSignupMeta): void {
  try {
    sessionStorage.setItem(PENDING_SIGNUP_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

function readPendingSignupMeta(): PendingSignupMeta | null {
  try {
    const raw = sessionStorage.getItem(PENDING_SIGNUP_META_KEY);
    return raw ? (JSON.parse(raw) as PendingSignupMeta) : null;
  } catch {
    return null;
  }
}

function clearPendingSignupMeta(): void {
  try {
    sessionStorage.removeItem(PENDING_SIGNUP_META_KEY);
  } catch {
    // ignore
  }
}

export function isDeploymentOwnerUser(fbUser: FirebaseUser | null): boolean {
  if (!fbUser) return false;
  return (
    fbUser.emailVerified === true &&
    (fbUser.email || '').trim().toLowerCase() === DEPLOYMENT_OWNER_EMAIL.toLowerCase()
  );
}

export function getCachedAuthUser(): AuthUser | null {
  return cachedCurrentUser;
}

export function clearFirestoreClientCaches(): void {
  cachedCurrentUser = null;
  cachedStateVersion = null;
}

export async function getBootstrapStatusFirestore(): Promise<BootstrapStatus> {
  if (!firebaseAuth.currentUser) {
    return { hasSuperAdmin: true, requiresBootstrapSecret: false, totalUsers: 0 };
  }
  try {
    return await apiFetch<BootstrapStatus>('/api/bootstrap-status');
  } catch {
    return { hasSuperAdmin: true, requiresBootstrapSecret: false, totalUsers: 0 };
  }
}

export async function resolveFirebaseUserProfile(
  fbUser: FirebaseUser,
  signupDefaults?: {
    username?: string;
    displayName?: string;
    role?: 'STUDENT' | 'PARENT';
    gradeLevel?: 'P4' | 'P5' | 'P6';
    parentalConsentAccepted?: boolean;
    authProvider?: 'google' | 'password';
    autoClaimOwnerBootstrap?: boolean;
  }
): Promise<PersistentAuthResult> {
  const pending = readPendingSignupMeta();
  const merged = {
    username: signupDefaults?.username ?? pending?.username,
    displayName: signupDefaults?.displayName ?? pending?.displayName,
    role: signupDefaults?.role ?? pending?.role,
    gradeLevel: signupDefaults?.gradeLevel ?? pending?.gradeLevel,
    parentalConsentAccepted:
      signupDefaults?.parentalConsentAccepted ?? pending?.parentalConsentAccepted,
    authProvider:
      signupDefaults?.authProvider ??
      (fbUser.providerData.some((p) => p.providerId === 'google.com') ? 'google' : 'password'),
    autoClaimOwnerBootstrap: signupDefaults?.autoClaimOwnerBootstrap,
  };
  const result = await apiFetch<PersistentAuthResult>('/api/auth/resolve-profile', {
    method: 'POST',
    body: JSON.stringify({ signupDefaults: merged }),
  });
  if (result.user) {
    cachedCurrentUser = result.user;
    clearPendingSignupMeta();
  } else {
    cachedCurrentUser = null;
  }
  return result;
}

export async function claimOwnerSuperAdminBootstrapFirestore(
  _fbUserParam?: FirebaseUser | null
): Promise<AuthUser> {
  const res = await apiFetch<{ user: AuthUser }>('/api/bootstrap/claim-owner', {
    method: 'POST',
    body: '{}',
  });
  cachedCurrentUser = res.user;
  clearPendingSignupMeta();
  return res.user;
}

export async function loadStudentStateFirestore(): Promise<ServerStudentState> {
  const state = await apiFetch<ServerStudentState & { version?: number }>(
    '/api/student-state?historyLimit=100'
  );
  if (typeof state.version === 'number') cachedStateVersion = state.version;
  return state;
}

export async function saveStudentStateFirestore(payload: {
  profile: unknown;
  activeSessions: unknown[];
  history: unknown[];
  wrongBook: Record<string, unknown>;
  dailyPretest: unknown;
  studyPlan: unknown;
  targetSchools: unknown[];
}): Promise<{ ok: boolean; ownerUserId: string; updatedAt: string }> {
  try {
    const res = await apiFetch<{ ok: boolean; ownerUserId: string; updatedAt: string; version: number }>(
      '/api/student-state',
      {
        method: 'PUT',
        body: JSON.stringify({ ...payload, version: cachedStateVersion ?? undefined }),
      }
    );
    cachedStateVersion = res.version;
    return res;
  } catch (err) {
    // Another tab/device saved first: reload version once and retry without it
    // so the newest local state still lands instead of failing the save.
    if (err instanceof Error && err.message === 'VERSION_CONFLICT') {
      const fresh = await apiFetch<{ version?: number }>('/api/student-state?historyLimit=1');
      cachedStateVersion = typeof fresh.version === 'number' ? fresh.version : null;
      const res = await apiFetch<{ ok: boolean; ownerUserId: string; updatedAt: string; version: number }>(
        '/api/student-state',
        {
          method: 'PUT',
          body: JSON.stringify({ ...payload, version: cachedStateVersion ?? undefined }),
        }
      );
      cachedStateVersion = res.version;
      return res;
    }
    throw err;
  }
}

export async function claimLegacyRecordsFirestore(payload: {
  ownershipConfirmed: true;
  history: unknown[];
  wrongBook: Record<string, unknown>;
}): Promise<{ ok: boolean; backupId: string; mergedHistoryCount: number; mergedWrongCount: number }> {
  return apiFetch('/api/student-state/claim-legacy', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface FirestoreSystemSettings {
  m1ExamDateP6: string;
  pretestEnabled: boolean;
  pretestStartHour: number;
  pretestPassScore: number;
  curfewEnabled: boolean;
  curfewStartHour: number;
  enabledGameModes?: Record<string, boolean>;
  antiGuessingPolicy?: Record<string, unknown>;
  updatedByUid?: string;
  updatedAt?: string;
}

export async function getSystemSettingsFirestore(): Promise<FirestoreSystemSettings> {
  const defaults: FirestoreSystemSettings = {
    m1ExamDateP6: DEFAULT_P6_M1_EXAM_DATE,
    pretestEnabled: true,
    pretestStartHour: 18,
    pretestPassScore: 14,
    curfewEnabled: true,
    curfewStartHour: 20,
  };
  if (!firebaseAuth.currentUser) return defaults;
  try {
    const d = await apiFetch<FirestoreSystemSettings>('/api/system-settings');
    return {
      ...defaults,
      ...d,
      m1ExamDateP6: normalizeCalendarDateYmd(d.m1ExamDateP6, DEFAULT_P6_M1_EXAM_DATE),
    };
  } catch {
    return defaults;
  }
}

export async function saveSystemSettingsFirestore(
  settings: Omit<FirestoreSystemSettings, 'updatedByUid' | 'updatedAt'>
): Promise<FirestoreSystemSettings> {
  return apiFetch<FirestoreSystemSettings>('/api/system-settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export interface FirestoreAnnouncement {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'urgent';
  active: boolean;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export async function listAnnouncementsFirestore(
  includeInactive = false
): Promise<FirestoreAnnouncement[]> {
  if (!firebaseAuth.currentUser) return [];
  try {
    const res = await apiFetch<{ announcements: FirestoreAnnouncement[] }>(
      `/api/announcements${includeInactive ? '?includeInactive=1' : ''}`
    );
    return res.announcements || [];
  } catch {
    return [];
  }
}

export async function saveAnnouncementFirestore(payload: {
  id?: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'urgent';
  active: boolean;
}): Promise<FirestoreAnnouncement> {
  return apiFetch<FirestoreAnnouncement>('/api/admin/announcements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteAnnouncementFirestore(id: string): Promise<void> {
  await apiFetch(`/api/admin/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function archiveActivityToFirestore(_params: {
  category: string;
  eventType: string;
  title: string;
  detail: string;
  durationSec?: number;
  pausedSec?: number;
}): Promise<void> {
  // Best-effort archive; phase 2. Never block the learning flow.
  return;
}

/* ==================== PARENT (phase 2 remaining) / ADMIN / SHARED ==================== */

export async function createStudentInviteCodeFirestore(): Promise<{ inviteId: string; code: string; expiresAt: string; ttlMinutes: number }> {
  throw phase2Error();
}
export async function getStudentLinksFirestore(): Promise<{ links: StudentParentLinkInfo[] }> {
  throw phase2Error();
}
export async function linkParentWithCodeFirestore(
  _code: string
): Promise<{ ok: boolean; linkId: string; alreadyLinked?: boolean; student?: { id: string; displayName: string; username: string } }> {
  throw phase2Error();
}
export async function getParentChildrenFirestore(): Promise<{ children: LinkedChildSummary[] }> {
  throw phase2Error();
}
export async function updateParentChildGoalsFirestore(
  _studentId: string,
  _payload: { targetSchool?: string; dailyGoalQuestions?: number; examDate?: string }
): Promise<{ ok: boolean }> {
  throw phase2Error();
}
export async function revokeParentStudentLinkFirestore(_linkId: string): Promise<{ ok: boolean }> {
  throw phase2Error();
}
let cachedSharedQuestions: {
  fetchedAt: number;
  forAdmin: boolean;
  approved: Question[];
  pending: Question[];
} | null = null;

export async function getSharedQuestionsFirestore(
  forceRefresh = false
): Promise<{
  approved: Question[];
  pending: Question[];
}> {
  const isAdmin =
    cachedCurrentUser?.role === 'ADMIN' || cachedCurrentUser?.role === 'SUPER_ADMIN';
  if (
    !forceRefresh &&
    cachedSharedQuestions &&
    cachedSharedQuestions.forAdmin === isAdmin &&
    Date.now() - cachedSharedQuestions.fetchedAt < 5 * 60 * 1000
  ) {
    return {
      approved: cachedSharedQuestions.approved,
      pending: cachedSharedQuestions.pending,
    };
  }
  const res = await apiFetch<{ approved: Question[]; pending: Question[] }>(
    '/api/shared-questions'
  );
  cachedSharedQuestions = {
    fetchedAt: Date.now(),
    forAdmin: isAdmin,
    approved: res.approved || [],
    pending: res.pending || [],
  };
  return { approved: cachedSharedQuestions.approved, pending: cachedSharedQuestions.pending };
}
export async function queueAdminQuestionsFirestore(
  questions: Question[]
): Promise<{ ok: boolean; queued: number }> {
  const res = await apiFetch<{ ok: boolean; queued: number }>(
    '/api/admin/shared-questions/queue',
    { method: 'POST', body: JSON.stringify({ questions: questions.slice(0, 100) }) }
  );
  cachedSharedQuestions = null;
  return res;
}
export async function approveAdminQuestionFirestore(
  questionId: string
): Promise<{ ok: boolean; question: Question }> {
  const res = await apiFetch<{ ok: boolean; question: Question }>(
    `/api/admin/shared-questions/${encodeURIComponent(questionId)}/approve`,
    { method: 'POST', body: JSON.stringify({}) }
  );
  cachedSharedQuestions = null;
  return res;
}
export async function rejectAdminQuestionFirestore(
  questionId: string
): Promise<{ ok: boolean }> {
  const res = await apiFetch<{ ok: boolean }>(
    `/api/admin/shared-questions/${encodeURIComponent(questionId)}/reject`,
    { method: 'POST', body: JSON.stringify({}) }
  );
  cachedSharedQuestions = null;
  return res;
}
export async function adminListUsersFirestore(): Promise<{ users: AuthUser[] }> {
  return apiFetch<{ users: AuthUser[] }>('/api/admin/users');
}
export async function adminSetUserStatusFirestore(
  userId: string,
  status: AccountStatus
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}/status`,
    { method: 'POST', body: JSON.stringify({ status }) }
  );
}
export async function adminSetUserRoleFirestore(
  userId: string,
  role: UserRole
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}/role`,
    { method: 'POST', body: JSON.stringify({ role }) }
  );
}
export async function adminGetAuditLogsFirestore(): Promise<{ logs: AuditLogItem[] }> {
  return apiFetch<{ logs: AuditLogItem[] }>('/api/admin/audit-logs');
}
export async function adminGetSecuritySummaryFirestore(): Promise<AdminSecurityDashboardData> {
  return apiFetch<AdminSecurityDashboardData>('/api/admin/security-summary');
}
export async function adminUpdateUserDisplayNameFirestore(
  userId: string,
  displayName: string
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/users/${encodeURIComponent(userId)}/display-name`,
    { method: 'POST', body: JSON.stringify({ displayName }) }
  );
}
export async function adminSendUserPasswordResetFirestore(
  userId: string
): Promise<{ ok: boolean; message?: string }> {
  const res = await apiFetch<{ ok: boolean; email: string }>(
    `/api/admin/users/${encodeURIComponent(userId)}/password-reset`,
    { method: 'POST', body: JSON.stringify({}) }
  );
  try {
    await sendPasswordResetEmail(firebaseAuth, res.email);
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
  return { ok: true, message: `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปยัง ${res.email} เรียบร้อยแล้ว` };
}
export async function adminCreateUserWithPasswordFirestore(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: 'STUDENT' | 'PARENT' | 'ADMIN';
}): Promise<{ ok: true; user: AuthUser; message: string }> {
  const actor = cachedCurrentUser;
  if (!firebaseAuth.currentUser || !actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
    throw new Error('เฉพาะผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) เท่านั้นที่สร้างบัญชีผู้ใช้พร้อมรหัสผ่านได้');
  }
  if (payload.role === 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สร้างบัญชี ADMIN ได้');
  }
  const email = payload.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  }
  if (!payload.displayName.trim()) throw new Error('กรุณาระบุชื่อแสดงผลของผู้ใช้');
  if (payload.password.length < 6) throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  if (payload.password.length > 128) throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  const apiKey = (firebaseClientConfig as { apiKey?: string }).apiKey;
  if (!apiKey) throw new Error('ไม่พบการตั้งค่า Firebase สำหรับสร้างบัญชี');
  // REST signUp creates the Firebase account without touching the admin session.
  const signUpRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: payload.password, returnSecureToken: false }),
    }
  );
  const signUpData = await signUpRes.json().catch(() => ({}));
  if (!signUpRes.ok || typeof signUpData.localId !== 'string') {
    const code = String(signUpData?.error?.message || '');
    if (code.includes('EMAIL_EXISTS')) throw new Error('อีเมลนี้มีบัญชีอยู่แล้ว กรุณาใช้อีเมลอื่นหรืออนุมัติบัญชีเดิมในรายชื่อผู้ใช้');
    if (code.includes('WEAK_PASSWORD')) throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
    throw new Error('สร้างบัญชีใน Firebase ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
  }
  return apiFetch<{ ok: true; user: AuthUser; message: string }>('/api/admin/users/create-record', {
    method: 'POST',
    body: JSON.stringify({
      uid: signUpData.localId,
      email,
      username: payload.username,
      displayName: payload.displayName,
      role: payload.role,
    }),
  });
}

export async function adminSetUsernameFirestore(
  userId: string,
  username: string
): Promise<{ ok: boolean; user: AuthUser }> {
  return apiFetch<{ ok: boolean; user: AuthUser }>(
    `/api/admin/users/${encodeURIComponent(userId)}/username`,
    { method: 'POST', body: JSON.stringify({ username }) }
  );
}
export async function adminListParentLinksFirestore(): Promise<{
  links: AdminParentLinkRecord[];
}> {
  return apiFetch<{ links: AdminParentLinkRecord[] }>('/api/admin/parent-links');
}
export async function adminSetParentLinkStatusFirestore(
  linkId: string,
  status: 'ACTIVE' | 'REVOKED'
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/parent-links/${encodeURIComponent(linkId)}/status`,
    { method: 'POST', body: JSON.stringify({ status }) }
  );
}
export async function adminGetStudentInsightFirestore(
  studentId: string
): Promise<AdminStudentInsight> {
  return apiFetch<AdminStudentInsight>(
    `/api/admin/students/${encodeURIComponent(studentId)}/insight`
  );
}
export async function superAdminDeleteUserAccountFirestore(
  _userId: string
): Promise<{ ok: boolean }> {
  throw phase2Error();
}
export async function exportMyAccountDataFirestore(): Promise<Record<string, unknown>> {
  throw phase2Error();
}
export async function deleteMyAccountFirestore(_payload: {
  password?: string;
  confirmPhrase?: string;
}): Promise<{ ok: boolean }> {
  throw phase2Error();
}
export async function fetchSqliteMigrationExportFromServer(): Promise<SqliteMigrationSnapshot> {
  throw phase2Error();
}
export async function runIdempotentSqliteToFirestoreMigration(): Promise<MigrationRunResult> {
  throw phase2Error();
}
export async function adminSetUserGradeFirestore(
  userId: string,
  gradeLevel: 'P4' | 'P5' | 'P6'
): Promise<{ ok: boolean; gradeLevel: 'P4' | 'P5' | 'P6'; gradeAcademicYear: number }> {
  return apiFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/grade`,
    { method: 'POST', body: JSON.stringify({ gradeLevel }) }
  );
}

function checkClientLoginRateLimit(): void {
  const now = Date.now();
  while (loginAttemptTimestamps.length > 0 && now - loginAttemptTimestamps[0] > 10 * 60 * 1000) {
    loginAttemptTimestamps.shift();
  }
  if (loginAttemptTimestamps.length >= 10) {
    throw new Error('พยายามเข้าสู่ระบบผิดพลาดบ่อยเกินกำหนด กรุณารอสักครู่แล้วลองใหม่อีกครั้ง');
  }
}

function recordFailedLoginAttempt(): void {
  loginAttemptTimestamps.push(Date.now());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}


function isFirebaseNetworkError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const raw = err instanceof Error ? err.message : String(err);
  return (
    code === 'auth/network-request-failed' ||
    raw.includes('auth/network-request-failed') ||
    raw.toLowerCase().includes('network-request-failed')
  );
}

async function applySafeAuthPersistence(
  authInstance: Auth,
  rememberMe: boolean
): Promise<void> {
  const candidates = rememberMe
    ? [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence]
    : [browserSessionPersistence, inMemoryPersistence];
  for (const persistence of candidates) {
    try {
      await setPersistence(authInstance, persistence);
      return;
    } catch {
      // Fallback gracefully when embedded iframe or private browsing restricts IndexedDB/localStorage
    }
  }
}

async function withAuthNetworkRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (!isFirebaseNetworkError(err) || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = 600 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function mapFirebaseError(err: unknown, contextFlow?: string): string {
  const errCode =
    err instanceof GisAuthError
      ? err.code
      : typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
  const raw = err instanceof Error ? err.message : String(err);
  const combined = `${errCode} ${raw}`;

  if (
    combined.includes('auth/invalid-credential') ||
    combined.includes('auth/wrong-password') ||
    combined.includes('auth/user-not-found')
  ) {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  }
  if (combined.includes('auth/email-already-in-use')) {
    return 'อีเมลนี้ถูกสมัครใช้งานแล้ว กรุณาเข้าสู่ระบบหรือใช้ฟังก์ชันรีเซ็ตรหัสผ่าน';
  }
  if (combined.includes('auth/weak-password')) {
    return 'รหัสผ่านสั้นเกินไป กรุณาตั้งอย่างน้อย 6 ตัวอักษร';
  }
  if (combined.includes('auth/too-many-requests')) {
    return 'มีการส่งคำขอถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่อีกครั้ง';
  }
  if (
    combined.includes('auth/popup-closed-by-user') ||
    combined.includes('auth/cancelled-popup-request')
  ) {
    return 'ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว';
  }
  if (combined.includes('auth/popup-blocked')) {
    return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัปของ Google กรุณาอนุญาตป๊อปอัปสำหรับเว็บนี้แล้วลองใหม่อีกครั้ง';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `โดเมนปัจจุบัน (${host || 'unknown'}) ยังไม่ได้รับอนุญาตใน Firebase Authorized Domains กรุณาเปิดผ่านลิงก์แอปหลักหรือเพิ่มโดเมนใน Firebase Console`;
  }
  if (combined.includes('auth/web-storage-unsupported')) {
    return 'เบราว์เซอร์ปิดการเก็บข้อมูลชั่วคราว (Cookies/Storage) กรุณาเปิดอนุญาตคุกกี้แล้วลองใหม่อีกครั้ง';
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'ผู้ดูแลระบบยังไม่ได้เปิดใช้งาน Email/Password Sign-In ใน Firebase Console (Authentication → Sign-in method) — สามารถใช้ปุ่ม Sign in with Google ได้ทันที';
  }
  if (combined.includes('gis/script-blocked') || combined.includes('gis/script-timeout')) {
    return `ไม่สามารถโหลดสคริปต์ Google Sign-In โหมดตรงได้ (${errCode}) — ลองกดปุ่ม "เข้าสู่ระบบ Google (โหมดป๊อปอัปมาตรฐาน)" ด้านล่าง หรือเข้าสู่ระบบด้วยอีเมลและรหัสผ่านแทน`;
  }
  if (errCode.startsWith('gis/')) {
    return `ไม่สามารถยืนยันตัวตน Google โหมดตรงได้ (${errCode}: ${raw}) — ลองกดปุ่ม "เข้าสู่ระบบ Google (โหมดป๊อปอัปมาตรฐาน)" ด้านล่าง หรือใช้อีเมล/รหัสผ่าน`;
  }
  if (combined.includes('auth/network-request-failed')) {
    const flowTag = contextFlow ? ` [${contextFlow}]` : '';
    return `ไม่สามารถเชื่อมต่อเครือข่าย Firebase ได้ (auth/network-request-failed${flowTag}) — มักเกิดจากเบราว์เซอร์จำกัดการเชื่อมต่อ iframe ซ่อนของ Firebase หรือส่วนขยายบล็อกโฆษณา ลองกดปุ่ม "เข้าสู่ระบบ Google (โหมดตรง ไม่ผ่าน Iframe)" ด้านล่าง หรือเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน`;
  }
  if (combined.includes('permission-denied') || combined.includes('Missing or insufficient permissions')) {
    return 'ไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้ (Firestore Security Rules ตรวจสอบสิทธิ์แล้วปฏิเสธคำขอ)';
  }
  return raw;
}


export function subscribePersistentAuth(
  onReady: (result: PersistentAuthResult) => void
): () => void {
  return onAuthStateChanged(firebaseAuth, async (fbUser) => {
    if (!fbUser) {
      clearFirestoreClientCaches();
      onReady({ user: null });
      return;
    }
    try {
      const resolved = await resolveFirebaseUserProfile(fbUser);
      onReady(resolved);
    } catch (err) {
      clearFirestoreClientCaches();
      onReady({
        user: null,
        message: mapFirebaseError(err),
      });
    }
  });
}

/**
 * Basic identity Google Sign-In for Students, Parents, and Owner Admin.
 * STRICTLY requests basic identity only (ZERO Drive or Sheets scopes!).
 */
export async function signInGooglePersistent(options: {
  role?: 'STUDENT' | 'PARENT';
  gradeLevel?: 'P4' | 'P5' | 'P6';
  rememberMe?: boolean;
  parentalConsentAccepted?: boolean;
  autoClaimOwnerBootstrap?: boolean;
  preferDirectGis?: boolean;
  forceFirebasePopup?: boolean;
}): Promise<PersistentAuthResult> {
  const oAuthClientId =
    typeof firebaseClientConfig.oAuthClientId === 'string'
      ? firebaseClientConfig.oAuthClientId.trim()
      : '';
  const useDirectGis =
    !options.forceFirebasePopup &&
    Boolean(oAuthClientId) &&
    (Boolean(options.preferDirectGis) || shouldPreferDirectGisSignIn(oAuthClientId));

  if (useDirectGis) {
    try {
      // Request Google OAuth access token synchronously inside the user click gesture
      // (zero hidden firebaseapp.com/__/auth/iframe, zero gapi.iframes ping timeout)
      const accessToken = await requestGoogleIdentityAccessToken(oAuthClientId);
      if (options.rememberMe === false) {
        await applySafeAuthPersistence(firebaseAuth, false);
      }
      const credential = GoogleAuthProvider.credential(null, accessToken);
      const cred = await withAuthNetworkRetry(() =>
        signInWithCredential(firebaseAuth, credential)
      );
      return await resolveFirebaseUserProfile(cred.user, {
        role: options.role ?? 'STUDENT',
        gradeLevel: options.gradeLevel,
        parentalConsentAccepted: options.parentalConsentAccepted ?? true,
        authProvider: 'google',
        autoClaimOwnerBootstrap: options.autoClaimOwnerBootstrap,
      });
    } catch (err) {
      throw new Error(mapFirebaseError(err, 'google_direct_gis'));
    }
  }

  try {
    // Only adjust persistence when explicitly switching to session-only;
    // keeping signInWithPopup synchronous inside the click gesture prevents popup/iframe stalls.
    if (options.rememberMe === false) {
      await applySafeAuthPersistence(firebaseAuth, false);
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(firebaseAuth, provider, browserPopupRedirectResolver);
    return await resolveFirebaseUserProfile(cred.user, {
      role: options.role ?? 'STUDENT',
      gradeLevel: options.gradeLevel,
      parentalConsentAccepted: options.parentalConsentAccepted ?? true,
      authProvider: 'google',
      autoClaimOwnerBootstrap: options.autoClaimOwnerBootstrap,
    });
  } catch (err) {
    throw new Error(mapFirebaseError(err, 'google_firebase_popup'));
  }
}

export async function registerEmailPasswordPersistent(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: 'STUDENT' | 'PARENT';
  gradeLevel?: 'P4' | 'P5' | 'P6';
  parentalConsentAccepted: boolean;
}): Promise<PersistentAuthResult> {
  if (payload.role === 'STUDENT' && !payload.parentalConsentAccepted) {
    throw new Error('กรุณายืนยันความยินยอมจากผู้ปกครอง (Parental Consent) ก่อนสมัครบัญชีนักเรียน');
  }
  if (payload.role === 'STUDENT' && !payload.gradeLevel) {
    throw new Error('กรุณาเลือกระดับชั้นเรียน (ป.4 / ป.5 / ป.6) ก่อนสมัครบัญชีนักเรียน');
  }
  if (payload.password.trim().length === 0 || payload.password.length < 6) {
    throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  }
  if (payload.password.length > 128) {
    throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  }

  savePendingSignupMeta({
    username: payload.username,
    displayName: payload.displayName || payload.username,
    role: payload.role,
    gradeLevel: payload.gradeLevel,
    parentalConsentAccepted: true,
  });

  try {
    await applySafeAuthPersistence(firebaseAuth, true);
    const cred = await withAuthNetworkRetry(() =>
      createUserWithEmailAndPassword(
        firebaseAuth,
        payload.email.trim().toLowerCase(),
        payload.password
      )
    );
    if (payload.displayName.trim()) {
      await updateProfile(cred.user, { displayName: payload.displayName.trim().slice(0, 80) });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Non-fatal: user can still be approved directly by ADMIN in Admin Center
    }
    // Immediately provision PENDING_APPROVAL profile in Firestore so Admin sees & can approve right away
    return await resolveFirebaseUserProfile(cred.user, {
      username: payload.username,
      displayName: payload.displayName || payload.username,
      role: payload.role,
      gradeLevel: payload.gradeLevel,
      parentalConsentAccepted: true,
      authProvider: 'password',
    });
  } catch (err) {
    clearPendingSignupMeta();
    throw new Error(mapFirebaseError(err));
  }
}

export async function loginEmailPasswordPersistent(payload: {
  identifier: string;
  password: string;
  rememberMe: boolean;
}): Promise<PersistentAuthResult> {
  checkClientLoginRateLimit();
  let email = payload.identifier.trim().toLowerCase();
  if (!email.includes('@')) {
    const lookupRes = await fetch('/api/auth/username-lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
      body: JSON.stringify({ username: email }),
    }).catch(() => null);
    const lookupData = lookupRes ? await lookupRes.json().catch(() => ({})) : {};
    if (!lookupRes?.ok || typeof lookupData.email !== 'string') {
      throw new Error(
        typeof lookupData.error === 'string'
          ? lookupData.error
          : 'ไม่พบชื่อผู้ใช้นี้ กรุณาตรวจสอบชื่อผู้ใช้หรือใช้อีเมลเข้าสู่ระบบ'
      );
    }
    email = lookupData.email.trim().toLowerCase();
  }
  try {
    await applySafeAuthPersistence(firebaseAuth, payload.rememberMe);
    const cred = await withAuthNetworkRetry(() =>
      signInWithEmailAndPassword(firebaseAuth, email, payload.password)
    );
    return await resolveFirebaseUserProfile(cred.user, { authProvider: 'password' });
  } catch (err) {
    if (!isFirebaseNetworkError(err)) {
      recordFailedLoginAttempt();
    }
    throw new Error(mapFirebaseError(err, 'email_password'));
  }
}

export async function resendVerificationEmailPersistent(): Promise<void> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) throw new Error('ไม่พบบัญชีที่กำลังเข้าสู่ระบบ');
  if (fbUser.emailVerified) return;
  try {
    await withAuthNetworkRetry(() => sendEmailVerification(fbUser));
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function reloadEmailVerificationStatusPersistent(): Promise<PersistentAuthResult> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) return { user: null };
  await withAuthNetworkRetry(() => fbUser.reload());
  await withAuthNetworkRetry(() => fbUser.getIdToken(true));
  return await resolveFirebaseUserProfile(fbUser);
}

export async function sendPasswordResetPersistent(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes('@')) {
    throw new Error('กรุณากรอกอีเมลที่ลงทะเบียนไว้เพื่อรับลิงก์ตั้งรหัสผ่านใหม่');
  }
  try {
    await withAuthNetworkRetry(() => sendPasswordResetEmail(firebaseAuth, normalized));
    return `ส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ไปยัง ${normalized} เรียบร้อยแล้ว กรุณาตรวจสอบกล่องจดหมาย (และโฟลเดอร์ Spam)`;
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function logoutPersistent(): Promise<void> {
  clearFirestoreClientCaches();
  await signOut(firebaseAuth);
}

export function listCurrentFirebaseSessionSummary(): AuthSessionSummary[] {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) return [];
  const lastSignIn = fbUser.metadata.lastSignInTime
    ? new Date(fbUser.metadata.lastSignInTime).toISOString()
    : new Date().toISOString();
  const created = fbUser.metadata.creationTime
    ? new Date(fbUser.metadata.creationTime).toISOString()
    : lastSignIn;
  return [
    {
      id: `fb_${fbUser.uid.slice(0, 16)}`,
      current: true,
      rememberMe: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      ipAddress: 'Firebase Managed Auth',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : null,
      createdAt: created,
      lastSeenAt: lastSignIn,
    },
  ];
}

/* ==================== STUDENT STATE & SUBCOLLECTION EXAM HISTORY ==================== */

export function generateStrongPassword(length = 12): string {
  const safeLen = Math.max(8, Math.min(32, Math.round(length)));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string): string => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < safeLen) {
    chars.push(pick(all));
  }
  // Fisher-Yates shuffle with CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function getMyPasswordProviderStatus(): {
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  email: string | null;
} {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) {
    return { hasPasswordProvider: false, hasGoogleProvider: false, email: null };
  }
  const providers = fbUser.providerData.map((p) => p.providerId);
  return {
    hasPasswordProvider: providers.includes('password'),
    hasGoogleProvider: providers.includes('google.com'),
    email: fbUser.email ?? null,
  };
}

/**
 * Allows the signed-in Admin or User to create/link an Email+Password login (if Google-only)
 * OR update their existing password cleanly via Firebase Auth + immutable audit log.
 */
export async function setOrChangeMyPasswordFirestore(payload: {
  currentPassword?: string;
  newPassword: string;
}): Promise<{ ok: boolean; mode: 'created' | 'updated'; message: string }> {
  const fbUser = firebaseAuth.currentUser;
  const actor = cachedCurrentUser;
  if (!fbUser || !actor || !fbUser.email) {
    throw new Error('กรุณาเข้าสู่ระบบด้วยบัญชีที่มีอีเมลก่อนตั้งหรือแก้ไขรหัสผ่าน');
  }

  const newPassword = payload.newPassword;
  if (typeof newPassword !== 'string' || newPassword.trim().length === 0 || newPassword.length < 6) {
    throw new Error('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  }
  if (newPassword.length > 128) {
    throw new Error('รหัสผ่านใหม่ต้องไม่เกิน 128 ตัวอักษร');
  }

  const { hasPasswordProvider, hasGoogleProvider } = getMyPasswordProviderStatus();

  try {
    if (!hasPasswordProvider) {
      // Account signed in via Google only -> link a new email/password credential
      const cred = EmailAuthProvider.credential(fbUser.email, newPassword);
      try {
        await linkWithCredential(fbUser, cred);
      } catch (linkErr: unknown) {
        const code = (linkErr as { code?: string })?.code ?? '';
        if (code === 'auth/requires-recent-login' && hasGoogleProvider) {
          await reauthenticateWithPopup(fbUser, new GoogleAuthProvider());
          await linkWithCredential(fbUser, cred);
        } else {
          throw linkErr;
        }
      }
      return {
        ok: true,
        mode: 'created',
        message: 'กำหนดและสร้างรหัสผ่านสำหรับบัญชีของคุณเรียบร้อยแล้ว (สามารถใช้เข้าสู่ระบบด้วยอีเมล+รหัสผ่านได้ทันที)',
      };
    }

    // Account already has email/password -> reauthenticate then update password
    if (payload.currentPassword && payload.currentPassword.length > 0) {
      const currentCred = EmailAuthProvider.credential(fbUser.email, payload.currentPassword);
      await reauthenticateWithCredential(fbUser, currentCred);
    } else if (hasGoogleProvider) {
      await reauthenticateWithPopup(fbUser, new GoogleAuthProvider());
    } else {
      throw new Error('กรุณากรอกรหัสผ่านเดิมเพื่อยืนยันตัวตนก่อนเปลี่ยนรหัสผ่าน');
    }

    await updatePassword(fbUser, newPassword);

    return {
      ok: true,
      mode: 'updated',
      message: 'แก้ไขรหัสผ่านบัญชีของคุณเรียบร้อยแล้ว',
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('รหัสผ่านเดิมไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่อีกครั้ง');
    }
    if (code === 'auth/weak-password') {
      throw new Error('รหัสผ่านใหม่ยังไม่ปลอดภัยพอ กรุณาตั้งอย่างน้อย 6 ตัวอักษรขึ้นไป');
    }
    if (code === 'auth/requires-recent-login') {
      throw new Error('กรุณากรอกรหัสผ่านเดิม หรือออกจากระบบแล้วเข้าสู่ระบบใหม่ก่อนเปลี่ยนรหัสผ่าน');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('ยังไม่ได้เปิดใช้งาน Email/Password Sign-in ใน Firebase Console ของโปรเจกต์นี้');
    }
    throw new Error(err instanceof Error ? mapFirebaseError(err) : 'ไม่สามารถบันทึกรหัสผ่านได้');
  }
}

/**
 * Admin / SUPER_ADMIN creates a new user account with a chosen password via an isolated
 * secondary Firebase App (in-memory persistence) so the Admin stays signed in.
 * Strictly respects existing Firestore Security Rules without weakening any rule.
 */
