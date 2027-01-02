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
  clearSessionToken,
  getSessionExpiresAt,
  getSessionToken,
  hasActiveSession,
  markCookieSessionActive,
  setSessionToken,
} from './sessionToken';
import {
  DEFAULT_P6_M1_EXAM_DATE,
  DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
  DEFAULT_P6_ONET_EXAM_DATE,
  DEFAULT_PRETEST_VENUES,
  normalizePretestVenues,
} from './gradePolicy';
import { normalizeCalendarDateYmd } from './dateUtils';
import { apiErrorMessage, loginErrorMessage, parseRetryAfterSeconds } from './loginRateLimitPolicy';

/**
 * Phase 3: own username/password auth on Turso. No Firebase.
 * Filename and exported names are kept so authClient/App imports do not change.
 */

const PENDING_SIGNUP_META_KEY = 'smart_m1_pending_signup_meta_v302';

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

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  // Hard deadline so a hung request can never pend forever (the boot
  // hang: session restore waited on an API that never answered). The
  // default is deliberately generous: this helper also carries
  // student-state saves/loads, shared-question loads and admin insight
  // on a free instance that can take tens of seconds to wake, and
  // aborting those mid-flight would lose saves. Only the auth/profile
  // path below passes the short 10s deadline, because it blocks the
  // first screen and its caller already retries transient failures.
  // (Daily/set creation does not go through this helper.)
  timeoutMs = 60_000
): Promise<T> {
  // After a reload / PWA update the in-memory token is gone by design;
  // the HttpOnly session cookie (30 days with remember-me) is the
  // credential. Never refuse to call the API just because the memory
  // copy is absent — that forced a fresh login after every update
  // even though the server session was still valid in Turso.
  const token = getSessionToken();
  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;
  // Respect a caller-supplied signal as well as our deadline.
  const callerSignal = init.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  let res: Response;
  let data: Record<string, unknown>;
  try {
    res = await fetch(path, {
      ...init,
      signal: controller.signal,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
    // The deadline covers reading the body too, not just the headers:
    // a response that stalls mid-body must settle the same way.
    data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (timedOut) {
      throw new Error('หมดเวลารอเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง');
    }
  } catch (err) {
    if (timedOut && !(err instanceof Error && err.message.startsWith('หมดเวลารอเซิร์ฟเวอร์'))) {
      throw new Error('หมดเวลารอเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง');
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }
  if (!res.ok) {
    const retryAfterSeconds = parseRetryAfterSeconds(data, res.headers.get('Retry-After'));
    const err = new Error(apiErrorMessage(res.status, data.error, retryAfterSeconds)) as Error & {
      status?: number;
      retryAfterSeconds?: number | null;
      code?: string;
    };
    err.status = res.status;
    err.retryAfterSeconds = retryAfterSeconds;
    if (typeof data.code === 'string') err.code = data.code;
    throw err;
  }
  return data as T;
}

async function publicFetch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // A proxy 429 may carry no JSON body; surface the real wait from
    // Retry-After instead of a bare "HTTP 429".
    const retryAfterSeconds = parseRetryAfterSeconds(data, res.headers.get('Retry-After'));
    const err = new Error(loginErrorMessage(res.status, data.error, retryAfterSeconds)) as Error & {
      status?: number;
      retryAfterSeconds?: number | null;
      code?: string;
    };
    err.status = res.status;
    err.retryAfterSeconds = retryAfterSeconds;
    if (typeof data.code === 'string') err.code = data.code;
    throw err;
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

export function isDeploymentOwnerUser(user: AuthUser | null): boolean {
  return Boolean(user && user.role === 'SUPER_ADMIN' && user.status === 'ACTIVE');
}

export function getCachedAuthUser(): AuthUser | null {
  return cachedCurrentUser;
}

export function clearFirestoreClientCaches(): void {
  cachedCurrentUser = null;
  cachedStateVersion = null;
}

export async function getBootstrapStatusFirestore(): Promise<BootstrapStatus> {
  try {
    const res = await fetch('/api/bootstrap-status');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as BootstrapStatus;
  } catch {
    return { hasSuperAdmin: true, requiresBootstrapSecret: false, totalUsers: 0 };
  }
}

export async function resolveFirebaseUserProfile(
  // Short deadline: this blocks session restore on the first screen.
  // subscribePersistentAuth retries transient failures (including this
  // timeout) before settling to the login screen, so a slow-but-alive
  // server still gets several chances; a hung one now settles instead
  // of leaving the boot screen up forever.
  timeoutMs = 10_000
): Promise<PersistentAuthResult> {
  const result = await apiFetch<PersistentAuthResult>(
    '/api/auth/resolve-profile',
    {
      method: 'POST',
      body: '{}',
    },
    timeoutMs
  );
  cachedCurrentUser = result.user ?? null;
  if (result.user) {
    markCookieSessionActive();
    clearPendingSignupMeta();
  }
  return result;
}

export async function claimOwnerSuperAdminBootstrapFirestore(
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
  m1SpecialExamDateP6?: string;
  onetExamDateP6: string;
  pretestVenues?: import('./gradePolicy').PretestVenue[];
  pretestVenuesSeeded?: boolean;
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
    m1SpecialExamDateP6: DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
    onetExamDateP6: DEFAULT_P6_ONET_EXAM_DATE,
    pretestVenues: normalizePretestVenues(DEFAULT_PRETEST_VENUES),
    pretestEnabled: true,
    pretestStartHour: 5,
    pretestPassScore: 14,
    curfewEnabled: true,
    curfewStartHour: 20,
  };
  try {
    const d = await apiFetch<FirestoreSystemSettings>('/api/system-settings');
    return {
      ...defaults,
      ...d,
      m1ExamDateP6: normalizeCalendarDateYmd(d.m1ExamDateP6, DEFAULT_P6_M1_EXAM_DATE),
      onetExamDateP6: normalizeCalendarDateYmd(d.onetExamDateP6, DEFAULT_P6_ONET_EXAM_DATE),
      m1SpecialExamDateP6: normalizeCalendarDateYmd(
        d.m1SpecialExamDateP6,
        DEFAULT_P6_M1_SPECIAL_EXAM_DATE
      ),
      pretestVenues: normalizePretestVenues(d.pretestVenues),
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

/* ==================== PARENT / ADMIN / SHARED (all on Turso) ==================== */

export async function createStudentInviteCodeFirestore(): Promise<{ inviteId: string; code: string; expiresAt: string; ttlMinutes: number }> {
  return apiFetch('/api/parent/invite-code', { method: 'POST', body: '{}' });
}
export async function getStudentLinksFirestore(): Promise<{ links: StudentParentLinkInfo[] }> {
  return apiFetch('/api/parent/student-links');
}
export async function linkParentWithCodeFirestore(
  code: string
): Promise<{ ok: boolean; linkId: string; alreadyLinked?: boolean; student?: { id: string; displayName: string; username: string } }> {
  return apiFetch('/api/parent/link', { method: 'POST', body: JSON.stringify({ code }) });
}
export async function getParentChildrenFirestore(): Promise<{ children: LinkedChildSummary[] }> {
  return apiFetch('/api/parent/children');
}
export async function updateParentChildGoalsFirestore(
  studentId: string,
  payload: { targetSchool?: string; dailyGoalQuestions?: number; examDate?: string }
): Promise<{ ok: boolean }> {
  return apiFetch(`/api/parent/children/${encodeURIComponent(studentId)}/goals`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
export async function revokeParentStudentLinkFirestore(linkId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/parent/links/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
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
): Promise<{ ok: boolean; user?: AuthUser }> {
  return apiFetch<{ ok: boolean; user?: AuthUser }>(
    `/api/admin/users/${encodeURIComponent(userId)}/status`,
    { method: 'POST', body: JSON.stringify({ status }) }
  );
}
export async function adminSetUserAdminHiddenFirestore(
  userId: string,
  hidden: boolean
): Promise<{ ok: boolean; user?: AuthUser }> {
  return apiFetch<{ ok: boolean; user?: AuthUser }>(
    `/api/admin/users/${encodeURIComponent(userId)}/admin-hidden`,
    { method: 'POST', body: JSON.stringify({ hidden }) }
  );
}
export async function adminSetUserRoleFirestore(
  userId: string,
  role: UserRole
): Promise<{ ok: boolean; user?: AuthUser }> {
  return apiFetch<{ ok: boolean; user?: AuthUser }>(
    `/api/admin/users/${encodeURIComponent(userId)}/role`,
    { method: 'POST', body: JSON.stringify({ role }) }
  );
}
export async function adminGetAuditLogsFirestore(): Promise<{ logs: AuditLogItem[] }> {
  return apiFetch<{ logs: AuditLogItem[] }>('/api/admin/audit-logs');
}

export interface AdminIntegrityEvent {
  id: string;
  uid: string;
  session_id: string;
  mode: string | null;
  event_type: string;
  reason_code: string | null;
  detail: string | null;
  counts_json: string | null;
  created_at: string;
  display_name: string | null;
  username: string | null;
  grade_level: string | null;
  cancel_total: number;
}

export async function adminGetIntegrityEventsFirestore(): Promise<{ events: AdminIntegrityEvent[] }> {
  return apiFetch<{ events: AdminIntegrityEvent[] }>('/api/admin/integrity-events');
}
export async function adminGetSecuritySummaryFirestore(): Promise<AdminSecurityDashboardData> {
  return apiFetch<AdminSecurityDashboardData>('/api/admin/security-summary');
}
export async function adminUpdateUserDisplayNameFirestore(
  userId: string,
  displayName: string
): Promise<{ ok: boolean; user?: AuthUser }> {
  return apiFetch<{ ok: boolean; user?: AuthUser }>(
    `/api/admin/users/${encodeURIComponent(userId)}/display-name`,
    { method: 'POST', body: JSON.stringify({ displayName }) }
  );
}
export interface AdminPasswordResetReceipt {
  ok: boolean;
  mode: 'temporary' | 'recovery-code';
  username: string;
  message: string;
  /** Plain secret returned once by the server; keep only in the modal. */
  temporaryPassword?: string;
  recoveryCode?: string;
  expiresAt: string;
  canSignIn: boolean;
}

export async function adminResetUserPasswordFirestore(
  userId: string,
  options: { mode: 'temporary' | 'recovery-code'; newPassword?: string }
): Promise<AdminPasswordResetReceipt> {
  return apiFetch<AdminPasswordResetReceipt>(
    `/api/admin/users/${encodeURIComponent(userId)}/password-reset`,
    {
      method: 'POST',
      body: JSON.stringify({
        mode: options.mode,
        ...(options.mode === 'temporary' && options.newPassword
          ? { newPassword: options.newPassword }
          : {}),
      }),
    }
  );
}

/** Back-compat name; now a temporary reset with forced change. The
 *  plain temporary password is NOT put in the message, so it cannot
 *  leak into admin logs that record success messages. */
export async function adminSendUserPasswordResetFirestore(
  userId: string,
  newPassword?: string
): Promise<{ ok: boolean; message?: string }> {
  const res = await adminResetUserPasswordFirestore(userId, {
    mode: 'temporary',
    newPassword: newPassword && newPassword.length >= 6 ? newPassword : undefined,
  });
  return { ok: true, message: res.message };
}

/** Redeem an admin-issued one-time recovery code (forgot-password tab). */
export async function recoverPasswordWithCodeFirestore(payload: {
  identifier: string;
  recoveryCode: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string; canSignIn: boolean }> {
  return publicFetch('/api/auth/reset-password', payload);
}

export async function adminCreateUserWithPasswordFirestore(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: 'STUDENT' | 'PARENT' | 'ADMIN';
}): Promise<{ ok: true; user: AuthUser; message: string }> {
  const actor = cachedCurrentUser;
  if (!hasActiveSession() || !actor || (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN')) {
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
  return apiFetch<{ ok: true; user: AuthUser; message: string }>('/api/admin/users/create-record', {
    method: 'POST',
    body: JSON.stringify({
      email,
      username: payload.username,
      displayName: payload.displayName,
      role: payload.role,
      password: payload.password,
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
export async function adminSetUserEmailFirestore(
  userId: string,
  email: string
): Promise<{ ok: boolean; user: AuthUser }> {
  return apiFetch<{ ok: boolean; user: AuthUser }>(
    `/api/admin/users/${encodeURIComponent(userId)}/email`,
    { method: 'POST', body: JSON.stringify({ email }) }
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
  userId: string
): Promise<{ ok: boolean; message?: string }> {
  return apiFetch<{ ok: boolean; message?: string }>(
    `/api/admin/users/${encodeURIComponent(userId)}`,
    { method: 'DELETE' }
  );
}
export async function exportMyAccountDataFirestore(): Promise<Record<string, unknown>> {
  return apiFetch('/api/account/export');
}
export async function deleteMyAccountFirestore(payload: {
  password?: string;
  confirmPhrase?: string;
}): Promise<{ ok: boolean }> {
  const result = await apiFetch<{ ok: boolean }>('/api/account/delete', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  clearSessionToken();
  cachedCurrentUser = null;
  return result;
}
export async function fetchSqliteMigrationExportFromServer(): Promise<SqliteMigrationSnapshot> {
  // Migration finished: all data lives on Turso, nothing left to export from SQLite.
  return {
    source: 'turso',
    exportedAt: new Date().toISOString(),
    checksum: 'turso',
    counts: { users: 0, studentStates: 0, parentLinks: 0, auditLogs: 0 },
    users: [],
    studentStates: [],
    parentLinks: [],
  };
}
export async function runIdempotentSqliteToFirestoreMigration(): Promise<MigrationRunResult> {
  // Migration finished: all data lives on Turso, nothing left to migrate.
  return {
    ok: true,
    message: 'ย้ายฐานข้อมูลเสร็จแล้ว ข้อมูลทั้งหมดอยู่บน Turso ไม่ต้องทำ Migration อีก',
    backupDocId: 'turso',
    sourceChecksum: 'turso',
    migratedUsers: 0,
    skippedExistingUsers: 0,
    migratedStates: 0,
    migratedExamHistory: 0,
  };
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

// No client-side login counter: it shared one bucket across accounts
// on the same browser and counted every error (server-busy 429,
// network, deploy refresh) as a wrong password. The server limiter
// (account+IP, credential failures only, success clears) is the
// single authority.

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
  while (chars.length < safeLen) chars.push(pick(all));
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

interface LoginResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

function acceptLogin(res: LoginResponse, rememberMe: boolean): PersistentAuthResult {
  setSessionToken(res.token, res.expiresAt, rememberMe);
  cachedCurrentUser = res.user;
  clearPendingSignupMeta();
  return { user: res.user };
}

export function subscribePersistentAuth(
  onReady: (result: PersistentAuthResult) => void
): () => void {
  let cancelled = false;
  (async () => {
    const expiresAt = getSessionExpiresAt();
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
      clearSessionToken();
      clearFirestoreClientCaches();
      if (!cancelled) onReady({ user: null });
      return;
    }
    // Always ask the server who the HttpOnly cookie belongs to, even
    // with no in-memory token: a reload, a PWA update hard-refresh and
    // a Render deploy all wipe module memory but must not wipe the
    // login. No cookie / expired / revoked / hidden account answers
    // 401 and lands on the login screen exactly as before.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const resolved = await resolveFirebaseUserProfile();
        if (!resolved.user) {
          // Pending/suspended: the session must not linger in storage.
          clearSessionToken();
          clearFirestoreClientCaches();
        }
        if (!cancelled) onReady(resolved);
        return;
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403) {
          clearSessionToken();
          clearFirestoreClientCaches();
          if (!cancelled) onReady({ user: null });
          return;
        }
        // Transient failure (deploy window 502/503, network blip):
        // retry briefly instead of dumping a logged-in user back to
        // the login screen mid-update.
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
          if (cancelled) return;
          continue;
        }
        if (!cancelled) onReady({ user: null });
        return;
      }
    }
  })();
  return () => {
    cancelled = true;
  };
}

/** Google sign-in was removed in phase 3 (own username/password only). */
export async function signInGooglePersistent(_options: {
  role?: 'STUDENT' | 'PARENT';
  gradeLevel?: 'P4' | 'P5' | 'P6';
  rememberMe?: boolean;
  parentalConsentAccepted?: boolean;
  autoClaimOwnerBootstrap?: boolean;
  preferDirectGis?: boolean;
  forceFirebasePopup?: boolean;
}): Promise<PersistentAuthResult> {
  throw new Error('ปิดการเข้าสู่ระบบด้วย Google แล้ว กรุณาใช้ชื่อผู้ใช้และรหัสผ่าน');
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
  if (payload.password.length < 6) throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  if (payload.password.length > 128) throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  const res = await publicFetch<{ user: AuthUser; message: string }>('/api/auth/register', payload);
  return { user: null, requiresAdminApproval: true, message: res.message };
}

export async function loginEmailPasswordPersistent(payload: {
  identifier: string;
  password: string;
  rememberMe: boolean;
}): Promise<PersistentAuthResult> {
  const res = await publicFetch<LoginResponse>('/api/auth/login', {
    identifier: payload.identifier.trim().toLowerCase(),
    password: payload.password,
    rememberMe: payload.rememberMe,
  });
  return acceptLogin(res, payload.rememberMe);
}

export interface PreviewAccountInfo {
  username: string;
  labelTh: string;
  role: string;
  gradeLevel: string | null;
}

export interface PreviewStatus {
  previewMode: boolean;
  accounts: PreviewAccountInfo[];
}

/**
 * AI Studio Preview / local mock accounts. The server answers
 * previewMode=false on the real site (Turso/Render env present), so
 * the mock buttons never render there.
 */
export async function getPreviewStatus(): Promise<PreviewStatus> {
  try {
    const res = await fetch('/api/preview/status');
    if (!res.ok) return { previewMode: false, accounts: [] };
    const data = (await res.json().catch(() => ({}))) as Partial<PreviewStatus>;
    return {
      previewMode: data.previewMode === true,
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
    };
  } catch {
    return { previewMode: false, accounts: [] };
  }
}

export async function loginPreviewAccount(username: string): Promise<PersistentAuthResult> {
  const res = await publicFetch<LoginResponse>('/api/preview/login', { username });
  return acceptLogin(res, true);
}

/** One-time first-run SUPER_ADMIN setup when no SUPER_ADMIN exists yet. */
export async function bootstrapFirstSuperAdminPersistent(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  bootstrapSecret?: string;
}): Promise<PersistentAuthResult> {
  if (payload.password.length < 6) throw new Error('รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
  if (payload.password.length > 128) throw new Error('รหัสผ่านต้องไม่เกิน 128 ตัวอักษร');
  const res = await publicFetch<LoginResponse>('/api/auth/bootstrap-super-admin', {
    username: payload.username.trim().toLowerCase(),
    email: payload.email.trim().toLowerCase(),
    displayName: (payload.displayName || payload.username).trim(),
    password: payload.password,
    ...(payload.bootstrapSecret ? { bootstrapSecret: payload.bootstrapSecret.trim() } : {}),
  });
  return acceptLogin(res, true);
}

/** One-time owner transition: set first own password with OWNER_SETUP_CODE. */
export async function claimOwnerPasswordPersistent(payload: {
  identifier: string;
  setupCode: string;
  newPassword: string;
}): Promise<PersistentAuthResult> {
  const res = await publicFetch<LoginResponse>('/api/auth/claim-owner-password', payload);
  return acceptLogin(res, true);
}

export async function resendVerificationEmailPersistent(): Promise<void> {
  // Phase 3 has no email verification; admin approval is the gate.
}

export async function reloadEmailVerificationStatusPersistent(): Promise<PersistentAuthResult> {
  return resolveFirebaseUserProfile();
}

export async function sendPasswordResetPersistent(_email: string): Promise<string> {
  throw new Error('ระบบใหม่ไม่มีลิงก์รีเซ็ตรหัสผ่านทางอีเมล กรุณาให้ผู้ดูแลระบบตั้งรหัสผ่านใหม่ให้');
}

export async function logoutPersistent(): Promise<void> {
  try {
    // Send the Bearer token explicitly: relying on the cookie alone
    // leaves the server session alive whenever the cookie is absent.
    const token = getSessionToken();
    const res = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: '{}',
    });
    void res;
  } catch {
    // still clear locally
  }
  clearSessionToken();
  clearFirestoreClientCaches();
}

export function listCurrentFirebaseSessionSummary(): AuthSessionSummary[] {
  if (!hasActiveSession() || !cachedCurrentUser) return [];
  const now = new Date().toISOString();
  return [
    {
      id: `ses_${cachedCurrentUser.id.slice(0, 16)}`,
      current: true,
      rememberMe: true,
      expiresAt: getSessionExpiresAt() || now,
      ipAddress: 'Turso session',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : null,
      createdAt: now,
      lastSeenAt: now,
    },
  ];
}

export function getMyPasswordProviderStatus(): {
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  email: string | null;
  role: string | null;
  mustChangePassword: boolean;
} {
  return {
    hasPasswordProvider: Boolean(cachedCurrentUser),
    hasGoogleProvider: false,
    email: cachedCurrentUser?.email ?? null,
    role: cachedCurrentUser?.role ?? null,
    mustChangePassword: Boolean(cachedCurrentUser?.mustChangePassword),
  };
}

export async function setOrChangeMyPasswordFirestore(payload: {
  currentPassword?: string;
  newPassword: string;
}): Promise<{ ok: boolean; mode: 'created' | 'updated'; message: string }> {
  if (!hasActiveSession() || !cachedCurrentUser) {
    throw new Error('กรุณาเข้าสู่ระบบก่อนตั้งหรือแก้ไขรหัสผ่าน');
  }
  const minLength =
    cachedCurrentUser.role === 'ADMIN' || cachedCurrentUser.role === 'SUPER_ADMIN' ? 10 : 6;
  if (payload.newPassword.length < minLength)
    throw new Error(`รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย ${minLength} ตัวอักษร`);
  if (payload.newPassword.length > 128) throw new Error('รหัสผ่านใหม่ต้องไม่เกิน 128 ตัวอักษร');
  const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/set-password', {
    method: 'POST',
    body: JSON.stringify({
      currentPassword: payload.currentPassword || '',
      newPassword: payload.newPassword,
    }),
  });
  clearSessionToken();
  clearFirestoreClientCaches();
  return { ok: true, mode: 'updated', message: res.message };
}


export interface VenueChecklistItem {
  venueId: string;
  applied: boolean;
  paid: boolean;
  seatNumber?: string;
  examSite?: string;
  updatedAt?: string;
}

export async function getVenueChecklistFirestore(): Promise<VenueChecklistItem[]> {
  try {
    const d = await apiFetch<{ checklist: VenueChecklistItem[] }>('/api/venue-checklist');
    return Array.isArray(d.checklist) ? d.checklist : [];
  } catch {
    return [];
  }
}

export async function saveVenueChecklistItemFirestore(
  item: VenueChecklistItem
): Promise<VenueChecklistItem[]> {
  const d = await apiFetch<{ checklist: VenueChecklistItem[] }>('/api/venue-checklist', {
    method: 'PUT',
    body: JSON.stringify(item),
  });
  return Array.isArray(d.checklist) ? d.checklist : [];
}
