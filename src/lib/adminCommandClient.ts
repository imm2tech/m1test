import { firebaseAuth } from './firebaseClient';
import { getSessionToken } from './sessionToken';
import { recordFirestoreRead } from './firestoreUsage';
import {
  adminListUsersFirestore,
  adminSetUserStatusFirestore,
} from './firestoreAuthStore';
import { adminFetchActivityOverview } from './activityMonitorClient';
import {
  evaluateMathFoundationGate,
  normalizeMathFoundationProgress,
} from './mathFunLabTypes';
import {
  evaluateEnglishFoundationGate,
  normalizeEnglishFoundationProgress,
} from './englishFunLabTypes';
import {
  evaluateScienceFoundationGate,
  normalizeScienceFoundationProgress,
} from './scienceFunLabTypes';
import {
  DEFAULT_GLOBAL_LIVE_CONTROL,
  normalizeGlobalLiveControl,
  normalizeUserControlRecord,
  type UserLockScope,
} from './userControlTypes';
import type { AuthUser } from '../types/auth';

export type AdminSubjectKey = 'math' | 'science' | 'english' | 'thai' | 'social';

const SUBJECT_META: Array<{ key: AdminSubjectKey; labelTh: string }> = [
  { key: 'math', labelTh: 'คณิตศาสตร์' },
  { key: 'science', labelTh: 'วิทยาศาสตร์' },
  { key: 'english', labelTh: 'ภาษาอังกฤษ' },
  { key: 'thai', labelTh: 'ภาษาไทย' },
  { key: 'social', labelTh: 'สังคมศึกษา' },
];

export interface AdminCommandKpis {
  totalUsers: number;
  totalStudents: number;
  totalParents: number;
  activeLast24h: number;
  onlineNow: number;
  activeSessionsCount: number;
  pendingApprovalsCount: number;
  avgExamAccuracyPct: number | null;
  totalCompletedExams: number;
  mathFoundationMandatory: boolean;
  mathFoundationPassedCount: number;
  mathFoundationTotalStudents: number;
  lockedAccountsCount: number;
  questionBankApproved: number;
  questionBankPending: number;
  speedAlerts7d: number;
}

export interface AdminSubjectCohortRow {
  subjectKey: AdminSubjectKey;
  labelTh: string;
  totalAttempts: number;
  avgAccuracyPct: number | null;
  studentsBelow60: number;
  weakestTopic: string | null;
}

export interface AdminStudentRiskFlag {
  code: string;
  labelTh: string;
  severity: 'high' | 'medium';
}

export interface AdminCohortStudentRow {
  id: string;
  username: string;
  displayName: string;
  email: string;
  status: string;
  gradeLevel: 'P4' | 'P5' | 'P6';
  isOnline: boolean;
  activityState: string;
  lastLoginAt: string | null;
  lastSeenAt: string | null;
  currentLabel: string;
  examCount: number;
  avgAccuracyPct: number | null;
  mathAccuracyPct: number | null;
  subjectAccuracies: Record<AdminSubjectKey, number | null>;
  mathFoundationPassedUnits: number;
  mathFoundationCompleted: boolean;
  mathFoundationBypassed: boolean;
  englishFoundationPassedUnits: number;
  englishFoundationCompleted: boolean;
  englishFoundationBypassed: boolean;
  scienceFoundationPassedUnits: number;
  scienceFoundationCompleted: boolean;
  scienceFoundationBypassed: boolean;
  allFoundationsPassed: boolean;
  gameRunsCount: number;
  coins: number;
  level: number;
  activeSessionCount: number;
  linkedParentCount: number;
  isLocked: boolean;
  lockScope: UserLockScope;
  lockReason: string;
  speedAlerts7d: number;
  adminHidden?: boolean;
  riskFlags: AdminStudentRiskFlag[];
}

export interface AdminActiveSessionRow {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  role: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrentSession: boolean;
}

export interface AdminCommandOverviewResponse {
  generatedAt: string;
  dataSource?: 'firestore_merged' | 'server_only';
  kpis: AdminCommandKpis;
  subjectSummary: AdminSubjectCohortRow[];
  students: AdminCohortStudentRow[];
  hiddenStudents?: AdminCohortStudentRow[];
  hiddenCount?: number;
  pendingUsers?: AuthUser[];
  activeSessions: AdminActiveSessionRow[];
}

export interface AdminGrantCoinsResponse {
  ok: boolean;
  recipientsCount: number;
  coinsEach: number;
  totalCoinsGranted: number;
  recipients: Array<{ id: string; displayName: string }>;
}

export interface AdminBatchApproveResponse {
  ok: boolean;
  approvedCount: number;
  approvedUserIds: string[];
}

export interface AdminDirectParentLinkResponse {
  ok: boolean;
  linkId: string;
  parentName: string;
  studentName: string;
  reactivated: boolean;
}

export interface AdminRevokeSessionResponse {
  ok: boolean;
  revokedCount: number;
}

async function getAdminAuthHeaders(includeJsonContentType = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SmartM1Client',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function adminCmdJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAdminAuthHeaders(true);
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    const msg =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error ?? '')
        : '';
    throw new Error(msg.trim() || `HTTP ${res.status}`);
  }
  return parsed as T;
}

function normalizeGradeLevel(raw: unknown): 'P4' | 'P5' | 'P6' {
  if (raw === 'P4' || raw === 'P5' || raw === 'P6') return raw;
  return 'P6';
}

function normalizeSubjectKey(raw: unknown): AdminSubjectKey | null {
  if (
    raw === 'math' ||
    raw === 'science' ||
    raw === 'english' ||
    raw === 'thai' ||
    raw === 'social'
  ) {
    return raw;
  }
  return null;
}

function parseTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

interface FirestoreExamHistoryEntry {
  subjectFilter?: string;
  accuracy?: number;
  score?: number;
  totalQuestions?: number;
  completedAt?: string;
  sessionData?: {
    subjectFilter?: string;
    accuracy?: number;
    score?: number;
    totalQuestions?: number;
    completedAt?: string;
    subjectBreakdown?: Record<string, { correct?: number; total?: number; accuracy?: number }>;
    attempts?: Array<{
      subject?: string;
      topic?: string;
      isCorrect?: boolean;
    }>;
  };
}

/**
 * Dual-source Cohort Overview loader:
 * Merges persistent Firebase Firestore (`users`, `student_states`, `exam_history`,
 * `math_foundation`, `english_foundation`, `science_foundation`, `user_controls`,
 * `parent_links`, `system_config/live_control`) with Express backend APIs
 * (`/api/admin/command/overview` + `/api/admin/activity/overview`).
 *
 * Prevents ephemeral-SQLite hosts (e.g. Render) from ever showing "0 students".
 */
export async function adminFetchCommandOverview(
  managedUsersInput?: AuthUser[]
): Promise<AdminCommandOverviewResponse> {
  const [serverOverview, activityOverview, tursoSessions] = await Promise.all([
    adminCmdJson<AdminCommandOverviewResponse>('/api/admin/command/overview', {
      method: 'GET',
    }).catch(() => null),
    adminFetchActivityOverview().catch(() => null),
    adminCmdJson<{ sessions: Array<Omit<AdminActiveSessionRow, 'isCurrentSession'>>; currentUserId: string; currentSessionId: string }>(
      '/api/admin/sessions',
      { method: 'GET' }
    ).catch(() => null),
  ]);
  const realSessions: AdminActiveSessionRow[] = (tursoSessions?.sessions ?? []).map((s) => ({
    ...s,
    isCurrentSession: s.id === tursoSessions?.currentSessionId,
  }));

  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser) {
    // Phase 3: no Firebase. Accounts live in Turso, so counts and the
    // student list must come from the Turso user list (same source as
    // Users & Roles). The legacy server overview reads an ephemeral
    // SQLite table and can report 0 students after a deploy, so merge:
    // Turso decides who exists and the KPI counts, the server row (when
    // present) contributes exam/activity detail per student.
    const users =
      managedUsersInput && managedUsersInput.length > 0
        ? managedUsersInput
        : await adminListUsersFirestore()
            .then((r) => r.users)
            .catch(() => [] as AuthUser[]);
    const serverStudentById = new Map(
      (serverOverview?.students ?? []).map((row) => [row.id, row])
    );
    const activityById = new Map(
      (activityOverview?.users ?? []).map((au) => [au.userId, au])
    );
    const dayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
    // Presence truth source: real Turso sessions. Activity heartbeat rows
    // live in ephemeral server storage and vanish on deploy, which made
    // active students show offline. A session seen within 5 minutes (the
    // server refreshes last_seen_at every 60s on any API call) is online.
    const sessionByUser = new Map<string, { count: number; lastSeenMs: number }>();
    for (const sess of realSessions) {
      const cur = sessionByUser.get(sess.userId) ?? { count: 0, lastSeenMs: 0 };
      cur.count += 1;
      cur.lastSeenMs = Math.max(cur.lastSeenMs, parseTimeMs(sess.lastSeenAt));
      sessionByUser.set(sess.userId, cur);
    }
    const onlineWindowMs = Date.now() - 5 * 60 * 1000;
    const allStudentRows = users
      .filter((u) => u.role === 'STUDENT')
      .map((u) => {
        const srv = serverStudentById.get(u.id);
        const act = activityById.get(u.id) as
          | { isOnline?: boolean; activityState?: string; lastSeenAt?: string | null; currentLabel?: string }
          | undefined;
        const riskFlags: AdminStudentRiskFlag[] = [...(srv?.riskFlags ?? [])];
        const hasFlag = (code: string) => riskFlags.some((f) => f.code === code);
        if (u.status === 'PENDING_APPROVAL' && !hasFlag('PENDING_APPROVAL')) {
          riskFlags.push({ code: 'PENDING_APPROVAL', labelTh: 'รออนุมัติบัญชี', severity: 'high' });
        }
        if (u.status === 'SUSPENDED' && !hasFlag('ACCOUNT_LOCKED')) {
          riskFlags.push({ code: 'ACCOUNT_LOCKED', labelTh: 'บัญชีถูกล็อก/ระงับ', severity: 'high' });
        }
        if (!srv && !hasFlag('NO_EXAMS_YET')) {
          riskFlags.push({ code: 'NO_EXAMS_YET', labelTh: 'ยังไม่เคยทำข้อสอบ', severity: 'medium' });
        }
        const sessInfo = sessionByUser.get(u.id);
        const lastSeenMs = Math.max(parseTimeMs(act?.lastSeenAt || u.lastLoginAt), sessInfo?.lastSeenMs ?? 0);
        if ((!lastSeenMs || lastSeenMs < Date.now() - 3 * 24 * 60 * 60 * 1000) && !hasFlag('INACTIVE_3D')) {
          riskFlags.push({ code: 'INACTIVE_3D', labelTh: 'ไม่ได้เข้าเรียนเกิน 3 วัน', severity: 'medium' });
        }
        return {
          id: u.id,
          username: u.username || '',
          displayName: u.displayName || u.username || u.email,
          email: u.email,
          status: u.status,
          gradeLevel: normalizeGradeLevel((u as Partial<AuthUser>).gradeLevel),
          isOnline: Boolean(act?.isOnline ?? srv?.isOnline) || (sessInfo ? sessInfo.lastSeenMs >= onlineWindowMs : false),
          activityState: act?.activityState || srv?.activityState || 'OFFLINE',
          lastLoginAt: u.lastLoginAt ?? srv?.lastLoginAt ?? null,
          lastSeenAt: lastSeenMs > 0 ? new Date(lastSeenMs).toISOString() : (act?.lastSeenAt ?? srv?.lastSeenAt ?? null),
          currentLabel: act?.currentLabel || srv?.currentLabel || '',
          examCount: srv?.examCount ?? 0,
          avgAccuracyPct: srv?.avgAccuracyPct ?? null,
          mathAccuracyPct: srv?.mathAccuracyPct ?? null,
          subjectAccuracies:
            srv?.subjectAccuracies ??
            { math: null, science: null, english: null, thai: null, social: null },
          mathFoundationPassedUnits: srv?.mathFoundationPassedUnits ?? 0,
          mathFoundationCompleted: Boolean(srv?.mathFoundationCompleted),
          mathFoundationBypassed: Boolean(srv?.mathFoundationBypassed),
          englishFoundationPassedUnits: srv?.englishFoundationPassedUnits ?? 0,
          englishFoundationCompleted: Boolean(srv?.englishFoundationCompleted),
          englishFoundationBypassed: Boolean(srv?.englishFoundationBypassed),
          scienceFoundationPassedUnits: srv?.scienceFoundationPassedUnits ?? 0,
          scienceFoundationCompleted: Boolean(srv?.scienceFoundationCompleted),
          scienceFoundationBypassed: Boolean(srv?.scienceFoundationBypassed),
          allFoundationsPassed: Boolean(srv?.allFoundationsPassed),
          gameRunsCount: srv?.gameRunsCount ?? 0,
          coins: srv?.coins ?? 0,
          level: srv?.level ?? 1,
          activeSessionCount: sessInfo?.count ?? srv?.activeSessionCount ?? 0,
          linkedParentCount: srv?.linkedParentCount ?? 0,
          isLocked: Boolean(srv?.isLocked) || u.status === 'SUSPENDED',
          lockScope: srv?.lockScope || (u.status === 'SUSPENDED' ? ('FULL_APP' as const) : ('NONE' as const)),
          lockReason: srv?.lockReason || '',
          speedAlerts7d: srv?.speedAlerts7d ?? 0,
          adminHidden: Boolean(u.adminHidden),
          riskFlags,
        };
      });
    const students = allStudentRows.filter((st) => !st.adminHidden);
    const hiddenStudents = allStudentRows.filter((st) => st.adminHidden);
    const visibleUsers = users.filter((u) => !u.adminHidden);
    const visibleUserIds = new Set(visibleUsers.map((u) => u.id));
    const visibleSessions = realSessions.filter((sess) => visibleUserIds.has(sess.userId));
    const activeLast24h = visibleUsers.filter((u) => {
      const act = activityById.get(u.id) as { lastSeenAt?: string | null } | undefined;
      return parseTimeMs(act?.lastSeenAt || u.lastLoginAt) >= dayAgoMs;
    }).length;
    return {
      generatedAt: serverOverview?.generatedAt ?? new Date().toISOString(),
      dataSource: 'server_only',
      kpis: {
        totalUsers: visibleUsers.length,
        totalStudents: students.length,
        totalParents: visibleUsers.filter((u) => u.role === 'PARENT').length,
        activeLast24h: Math.max(activeLast24h, serverOverview?.kpis.activeLast24h ?? 0),
        onlineNow: students.filter((st) => st.isOnline).length,
        activeSessionsCount: visibleSessions.length,
        pendingApprovalsCount: visibleUsers.filter((u) => u.status === 'PENDING_APPROVAL').length,
        avgExamAccuracyPct: serverOverview?.kpis.avgExamAccuracyPct ?? null,
        totalCompletedExams: serverOverview?.kpis.totalCompletedExams ?? 0,
        mathFoundationMandatory: serverOverview?.kpis.mathFoundationMandatory ?? false,
        mathFoundationPassedCount: serverOverview?.kpis.mathFoundationPassedCount ?? 0,
        mathFoundationTotalStudents: students.length,
        lockedAccountsCount: students.filter((st) => st.isLocked).length,
        questionBankApproved: serverOverview?.kpis.questionBankApproved ?? 0,
        questionBankPending: serverOverview?.kpis.questionBankPending ?? 0,
        speedAlerts7d: serverOverview?.kpis.speedAlerts7d ?? 0,
      },
      subjectSummary: serverOverview?.subjectSummary ?? [],
      students,
      hiddenStudents,
      hiddenCount: users.filter((u) => u.adminHidden).length,
      pendingUsers: visibleUsers.filter((u) => u.status === 'PENDING_APPROVAL'),
      activeSessions: visibleSessions,
    };
  }

  // Load persistent Firestore collections in parallel
  const [
    usersList,
    mathSnap,
    engSnap,
    sciSnap,
    controlsSnap,
    globalCtrlSnap,
    parentLinksSnap,
    studentStatesSnap,
  ] = await Promise.all([
    managedUsersInput && managedUsersInput.length > 0
      ? Promise.resolve(managedUsersInput)
      : adminListUsersFirestore()
          .then((r) => r.users)
          .catch(() => [] as AuthUser[]),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
    Promise.resolve(null as null | { size: number; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void; exists: () => boolean; data: () => unknown }),
  ]);

  recordFirestoreRead(
    (mathSnap?.size ?? 0) +
      (engSnap?.size ?? 0) +
      (sciSnap?.size ?? 0) +
      (controlsSnap?.size ?? 0) +
      (globalCtrlSnap ? 1 : 0) +
      (parentLinksSnap?.size ?? 0) +
      (studentStatesSnap?.size ?? 0)
  );

  // Maps from Firestore docs
  const mathFoundMap = new Map<string, ReturnType<typeof normalizeMathFoundationProgress>>();
  mathSnap?.forEach((d) => {
    mathFoundMap.set(d.id, normalizeMathFoundationProgress(d.id, d.data()));
  });

  const engFoundMap = new Map<string, ReturnType<typeof normalizeEnglishFoundationProgress>>();
  engSnap?.forEach((d) => {
    engFoundMap.set(d.id, normalizeEnglishFoundationProgress(d.id, d.data()));
  });

  const sciFoundMap = new Map<string, ReturnType<typeof normalizeScienceFoundationProgress>>();
  sciSnap?.forEach((d) => {
    sciFoundMap.set(d.id, normalizeScienceFoundationProgress(d.id, d.data()));
  });

  const userControlMap = new Map<string, ReturnType<typeof normalizeUserControlRecord>>();
  controlsSnap?.forEach((d) => {
    userControlMap.set(d.id, normalizeUserControlRecord(d.id, d.data()));
  });

  const globalControl = globalCtrlSnap?.exists()
    ? normalizeGlobalLiveControl(globalCtrlSnap.data())
    : { ...DEFAULT_GLOBAL_LIVE_CONTROL };

  const linkedParentCountMap = new Map<string, number>();
  parentLinksSnap?.forEach((d) => {
    const data = d.data() as Record<string, unknown>;
    if (data.status === 'ACTIVE' && typeof data.studentUid === 'string') {
      linkedParentCountMap.set(
        data.studentUid,
        (linkedParentCountMap.get(data.studentUid) ?? 0) + 1
      );
    }
  });

  const existingStateUids = new Set<string>();
  studentStatesSnap?.forEach((d) => {
    existingStateUids.add(d.id);
  });

  // Fetch exam_history for students that have a student_states doc (batched for speed)
  const studentUidsWithState = usersList
    .filter((u) => u.role === 'STUDENT' && existingStateUids.has(u.id))
    .map((u) => u.id)
    .slice(0, 60);

  const examHistoryByUid = new Map<string, FirestoreExamHistoryEntry[]>();
  const BATCH_SIZE = 10;
  for (let i = 0; i < studentUidsWithState.length; i += BATCH_SIZE) {
    const batch = studentUidsWithState.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (uid) => {
        try {
          return { uid, items: [] as FirestoreExamHistoryEntry[] };
        } catch {
          return { uid, items: [] as FirestoreExamHistoryEntry[] };
        }
      })
    );
    for (const r of results) {
      examHistoryByUid.set(r.uid, r.items);
    }
  }

  // Index serverOverview students & activityOverview users by id
  const serverStudentMap = new Map<string, AdminCohortStudentRow>();
  for (const s of serverOverview?.students ?? []) {
    serverStudentMap.set(s.id, s);
  }
  const activityUserMap = new Map(
    (activityOverview?.users ?? []).map((au) => [au.userId, au])
  );

  // Merge user directory (Firestore users + any SQLite-only users)
  const allUsersById = new Map<string, AuthUser>();
  for (const u of usersList) {
    allUsersById.set(u.id, u);
  }
  for (const srvS of serverOverview?.students ?? []) {
    if (!allUsersById.has(srvS.id)) {
      allUsersById.set(srvS.id, {
        id: srvS.id,
        username: srvS.username,
        email: srvS.email,
        displayName: srvS.displayName,
        role: 'STUDENT',
        status: (srvS.status as AuthUser['status']) || 'ACTIVE',
        gradeLevel: normalizeGradeLevel((srvS as Partial<AdminCohortStudentRow>).gradeLevel),
        emailVerified: true,
        parentalConsentAccepted: true,
        parentalConsentAt: null,
        authProvider: 'LOCAL',
        lastLoginAt: srvS.lastLoginAt,
        createdAt: srvS.lastLoginAt || new Date().toISOString(),
        updatedAt: srvS.lastLoginAt || new Date().toISOString(),
      });
    }
  }

  const nowMs = Date.now();
  const twentyFourHoursAgoMs = nowMs - 24 * 60 * 60 * 1000;
  const fiveMinutesAgoMs = nowMs - 5 * 60 * 1000;
  const threeDaysAgoMs = nowMs - 3 * 24 * 60 * 60 * 1000;

  let totalStudents = 0;
  let totalParents = 0;
  let pendingApprovalsCount = 0;
  let activeLast24h = 0;
  let onlineNow = 0;
  let mathFoundationPassedCount = 0;
  let lockedAccountsCount = 0;
  let totalCompletedExams = 0;
  let sumExamAccuracies = 0;
  let totalSpeedAlerts7d = serverOverview?.kpis.speedAlerts7d ?? 0;

  const cohortSubjTotals: Record<
    AdminSubjectKey,
    {
      correct: number;
      total: number;
      attempts: number;
      topicStats: Map<string, { correct: number; total: number }>;
    }
  > = {
    math: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    science: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    english: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    thai: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    social: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
  };
  const studentsBelow60BySubject: Record<AdminSubjectKey, number> = {
    math: 0,
    science: 0,
    english: 0,
    thai: 0,
    social: 0,
  };

  const pendingUsers: AuthUser[] = [];
  const students: AdminCohortStudentRow[] = [];

  for (const u of allUsersById.values()) {
    const act = activityUserMap.get(u.id);
    const ctrl = userControlMap.get(u.id);
    const isLocked =
      u.status === 'SUSPENDED' ||
      ctrl?.lockScope === 'FULL_APP' ||
      ctrl?.lockScope === 'GAME_ONLY';

    if (u.status === 'PENDING_APPROVAL') {
      pendingApprovalsCount++;
      pendingUsers.push(u);
    }
    if (u.role === 'PARENT') totalParents++;
    if (isLocked) lockedAccountsCount++;

    const lastSeenIso = act?.lastSeenAt || u.lastLoginAt || null;
    const lastSeenMs = parseTimeMs(lastSeenIso);
    const isOnline =
      Boolean(act && act.liveStatus !== 'OFFLINE') ||
      (lastSeenMs > 0 && lastSeenMs >= fiveMinutesAgoMs);

    if (isOnline) onlineNow++;
    if (lastSeenMs >= twentyFourHoursAgoMs || parseTimeMs(u.lastLoginAt) >= twentyFourHoursAgoMs) {
      activeLast24h++;
    }

    if (u.role !== 'STUDENT') continue;
    totalStudents++;

    const srv = serverStudentMap.get(u.id);

    // 1. Foundations (Math / English / Science)
    const mathProg = mathFoundMap.get(u.id) ?? normalizeMathFoundationProgress(u.id, null);
    const mathGate = evaluateMathFoundationGate({
      role: 'STUDENT',
      mandatoryEnabled: globalControl.mathFoundationMandatory,
      progress: mathProg,
    });
    const mathPassedUnits = Math.max(
      mathGate.totalPassedUnits,
      srv?.mathFoundationPassedUnits ?? 0
    );
    const mathBypassed = Boolean(mathProg.adminBypassed) || Boolean(srv?.mathFoundationBypassed);
    const mathCompleted =
      mathGate.isPassed || mathBypassed || Boolean(srv?.mathFoundationCompleted);
    if (mathCompleted) mathFoundationPassedCount++;

    const engProg = engFoundMap.get(u.id) ?? normalizeEnglishFoundationProgress(u.id, null);
    const engGate = evaluateEnglishFoundationGate({
      role: 'STUDENT',
      mandatoryEnabled: globalControl.englishFoundationMandatory,
      progress: engProg,
    });
    const engBypassed = Boolean(engProg.adminBypassed);

    const sciProg = sciFoundMap.get(u.id) ?? normalizeScienceFoundationProgress(u.id, null);
    const sciGate = evaluateScienceFoundationGate({
      role: 'STUDENT',
      mandatoryEnabled: globalControl.scienceFoundationMandatory,
      progress: sciProg,
    });
    const sciBypassed = Boolean(sciGate.isBypassed || sciProg.adminBypassed);

    // 2. Exam History Aggregation (Firestore exam_history merged with server stats)
    const fsExams = examHistoryByUid.get(u.id) ?? [];
    const stuSubj: Record<AdminSubjectKey, { correct: number; total: number }> = {
      math: { correct: 0, total: 0 },
      science: { correct: 0, total: 0 },
      english: { correct: 0, total: 0 },
      thai: { correct: 0, total: 0 },
      social: { correct: 0, total: 0 },
    };

    let fsExamAccSum = 0;
    let fsExamCount = 0;

    for (const ex of fsExams) {
      const sd = ex.sessionData;
      const totalQ = Number(sd?.totalQuestions ?? ex.totalQuestions ?? 0);
      const score = Number(sd?.score ?? ex.score ?? 0);
      const rawAcc = Number(sd?.accuracy ?? ex.accuracy);
      const acc = Number.isFinite(rawAcc)
        ? Math.max(0, Math.min(100, rawAcc))
        : totalQ > 0
          ? Math.round((score / totalQ) * 100)
          : 0;

      fsExamCount++;
      fsExamAccSum += acc;

      let countedDetailed = false;
      if (Array.isArray(sd?.attempts) && sd.attempts.length > 0) {
        countedDetailed = true;
        for (const att of sd.attempts) {
          const sk = normalizeSubjectKey(att.subject);
          if (!sk) continue;
          const ok = Boolean(att.isCorrect);
          stuSubj[sk].total += 1;
          if (ok) stuSubj[sk].correct += 1;
          cohortSubjTotals[sk].total += 1;
          cohortSubjTotals[sk].attempts += 1;
          if (ok) cohortSubjTotals[sk].correct += 1;
          if (typeof att.topic === 'string' && att.topic.trim()) {
            const topicKey = att.topic.trim().slice(0, 80);
            const cur = cohortSubjTotals[sk].topicStats.get(topicKey) ?? { correct: 0, total: 0 };
            cur.total += 1;
            if (ok) cur.correct += 1;
            cohortSubjTotals[sk].topicStats.set(topicKey, cur);
          }
        }
      } else if (sd?.subjectBreakdown && typeof sd.subjectBreakdown === 'object') {
        countedDetailed = true;
        for (const [k, bd] of Object.entries(sd.subjectBreakdown)) {
          const sk = normalizeSubjectKey(k);
          if (!sk || !bd) continue;
          const t = Math.max(0, Number(bd.total ?? 0));
          const c = Math.max(0, Number(bd.correct ?? 0));
          if (t > 0) {
            stuSubj[sk].total += t;
            stuSubj[sk].correct += c;
            cohortSubjTotals[sk].total += t;
            cohortSubjTotals[sk].attempts += t;
            cohortSubjTotals[sk].correct += c;
          }
        }
      }

      if (!countedDetailed && totalQ > 0) {
        const sk = normalizeSubjectKey(sd?.subjectFilter ?? ex.subjectFilter);
        if (sk) {
          stuSubj[sk].total += totalQ;
          stuSubj[sk].correct += score;
          cohortSubjTotals[sk].total += totalQ;
          cohortSubjTotals[sk].attempts += totalQ;
          cohortSubjTotals[sk].correct += score;
        }
      }
    }

    const subjectAccuracies: Record<AdminSubjectKey, number | null> = {
      math: null,
      science: null,
      english: null,
      thai: null,
      social: null,
    };
    for (const meta of SUBJECT_META) {
      const s = stuSubj[meta.key];
      const fsPct = s.total > 0 ? Math.round((s.correct / s.total) * 100) : null;
      const mergedPct = fsPct ?? srv?.subjectAccuracies?.[meta.key] ?? null;
      subjectAccuracies[meta.key] = mergedPct;
      if (mergedPct !== null && mergedPct < 60) {
        studentsBelow60BySubject[meta.key] += 1;
      }
    }

    const examCount = Math.max(fsExamCount, srv?.examCount ?? 0);
    const avgAccuracyPct =
      fsExamCount > 0
        ? Math.round((fsExamAccSum / fsExamCount) * 10) / 10
        : srv?.avgAccuracyPct ?? null;

    if (fsExamCount > 0) {
      totalCompletedExams += fsExamCount;
      sumExamAccuracies += fsExamAccSum;
    } else if (srv && srv.examCount > 0 && srv.avgAccuracyPct !== null) {
      totalCompletedExams += srv.examCount;
      sumExamAccuracies += srv.avgAccuracyPct * srv.examCount;
    }

    const actCoins = Math.max(
      Number(act?.gameProfile?.coins ?? 0) || 0,
      Number(act?.coinAnomaly?.reportedCoins ?? 0) || 0
    );
    const actLevel = Number(act?.gameProfile?.level ?? 1) || 1;
    const coins = Math.max(actCoins, srv?.coins ?? 0);
    const gameRunsCount = Math.max(act?.totalGameRuns ?? 0, srv?.gameRunsCount ?? 0);
    const level = Math.max(actLevel, srv?.level ?? 1);
    const linkedParentCount = Math.max(
      linkedParentCountMap.get(u.id) ?? 0,
      srv?.linkedParentCount ?? 0
    );
    const speedAlerts7d = Math.max(act?.integrityAlerts ?? 0, srv?.speedAlerts7d ?? 0);
    if (!serverOverview) totalSpeedAlerts7d += speedAlerts7d;

    // 3. Risk Flags
    const riskFlags: AdminStudentRiskFlag[] = [];
    if (u.status === 'PENDING_APPROVAL') {
      riskFlags.push({ code: 'PENDING_APPROVAL', labelTh: 'รออนุมัติบัญชี', severity: 'high' });
    }
    if (isLocked) {
      riskFlags.push({ code: 'ACCOUNT_LOCKED', labelTh: 'บัญชีถูกล็อก/ระงับ', severity: 'high' });
    }
    if (globalControl.mathFoundationMandatory && !mathCompleted && u.status === 'ACTIVE') {
      riskFlags.push({
        code: 'MATH_FOUNDATION_PENDING',
        labelTh: `ยังไม่ผ่านคณิตพื้นฐาน (${mathPassedUnits}/8)`,
        severity: 'medium',
      });
    }
    if (avgAccuracyPct !== null && avgAccuracyPct < 60) {
      riskFlags.push({
        code: 'LOW_ACCURACY',
        labelTh: `คะแนนเฉลี่ยต่ำ (${avgAccuracyPct}%)`,
        severity: 'high',
      });
    }
    if (subjectAccuracies.math !== null && subjectAccuracies.math < 60) {
      riskFlags.push({
        code: 'WEAK_MATH',
        labelTh: `คณิตศาสตร์อ่อน (${subjectAccuracies.math}%)`,
        severity: 'high',
      });
    }
    if (speedAlerts7d > 0) {
      riskFlags.push({
        code: 'SPEED_ALERT',
        labelTh: `เตือนตอบเร็วผิดปกติ ${speedAlerts7d} ครั้ง`,
        severity: 'medium',
      });
    }
    if (u.status === 'ACTIVE' && lastSeenMs > 0 && lastSeenMs < threeDaysAgoMs) {
      riskFlags.push({
        code: 'INACTIVE_3D',
        labelTh: 'ไม่ได้เข้าเรียนเกิน 3 วัน',
        severity: 'medium',
      });
    }

    const engCompleted = engGate.isPassed || engBypassed;
    const sciCompleted = sciGate.isPassed || sciBypassed;

    students.push({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      email: u.email,
      status: u.status,
      gradeLevel: normalizeGradeLevel(u.gradeLevel),
      isOnline,
      activityState: isOnline ? act?.activityState || 'ACTIVE' : 'OFFLINE',
      lastLoginAt: u.lastLoginAt || srv?.lastLoginAt || null,
      lastSeenAt: lastSeenIso || srv?.lastSeenAt || null,
      currentLabel: act?.currentLabel || srv?.currentLabel || '',
      examCount,
      avgAccuracyPct,
      mathAccuracyPct: subjectAccuracies.math,
      subjectAccuracies,
      mathFoundationPassedUnits: mathPassedUnits,
      mathFoundationCompleted: mathCompleted,
      mathFoundationBypassed: mathBypassed,
      englishFoundationPassedUnits: engGate.totalPassedUnits,
      englishFoundationCompleted: engCompleted,
      englishFoundationBypassed: engBypassed,
      scienceFoundationPassedUnits: sciGate.totalPassedUnits,
      scienceFoundationCompleted: sciCompleted,
      scienceFoundationBypassed: sciBypassed,
      allFoundationsPassed: mathCompleted && engCompleted && sciCompleted,
      gameRunsCount,
      coins,
      level,
      activeSessionCount: srv?.activeSessionCount ?? (isOnline ? 1 : 0),
      linkedParentCount,
      isLocked,
      lockScope: ctrl?.lockScope ?? (u.status === 'SUSPENDED' ? 'FULL_APP' : 'NONE'),
      lockReason: ctrl?.lockReason ?? '',
      speedAlerts7d,
      riskFlags,
    });
  }

  // Sort: PENDING_APPROVAL first -> high-risk count -> online -> lowest accuracy
  students.sort((a, b) => {
    const aPend = a.status === 'PENDING_APPROVAL' ? 1 : 0;
    const bPend = b.status === 'PENDING_APPROVAL' ? 1 : 0;
    if (aPend !== bPend) return bPend - aPend;
    const aHigh = a.riskFlags.filter((f) => f.severity === 'high').length;
    const bHigh = b.riskFlags.filter((f) => f.severity === 'high').length;
    if (aHigh !== bHigh) return bHigh - aHigh;
    if (a.riskFlags.length !== b.riskFlags.length) return b.riskFlags.length - a.riskFlags.length;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.displayName.localeCompare(b.displayName, 'th');
  });

  // Build 5-subject cohort summary (merging Firestore exam_history + serverOverview fallback)
  const subjectSummary: AdminSubjectCohortRow[] = SUBJECT_META.map((meta) => {
    const agg = cohortSubjTotals[meta.key];
    const srvRow = serverOverview?.subjectSummary.find((r) => r.subjectKey === meta.key);
    if (agg.total > 0) {
      let weakestTopic: string | null = null;
      let weakestPct = 101;
      for (const [topic, stat] of agg.topicStats.entries()) {
        if (stat.total < 2) continue;
        const pct = Math.round((stat.correct / stat.total) * 100);
        if (pct < weakestPct) {
          weakestPct = pct;
          weakestTopic = `${topic} (${pct}%)`;
        }
      }
      return {
        subjectKey: meta.key,
        labelTh: meta.labelTh,
        totalAttempts: agg.attempts,
        avgAccuracyPct: Math.round((agg.correct / agg.total) * 1000) / 10,
        studentsBelow60: studentsBelow60BySubject[meta.key],
        weakestTopic,
      };
    }
    return (
      srvRow ?? {
        subjectKey: meta.key,
        labelTh: meta.labelTh,
        totalAttempts: 0,
        avgAccuracyPct: null,
        studentsBelow60: studentsBelow60BySubject[meta.key],
        weakestTopic: null,
      }
    );
  });

  return {
    generatedAt: new Date().toISOString(),
    dataSource: 'firestore_merged',
    kpis: {
      totalUsers: allUsersById.size,
      totalStudents,
      totalParents,
      activeLast24h,
      onlineNow,
      activeSessionsCount: Math.max(
        serverOverview?.kpis.activeSessionsCount ?? 0,
        onlineNow
      ),
      pendingApprovalsCount,
      avgExamAccuracyPct:
        totalCompletedExams > 0
          ? Math.round((sumExamAccuracies / totalCompletedExams) * 10) / 10
          : serverOverview?.kpis.avgExamAccuracyPct ?? null,
      totalCompletedExams: Math.max(
        totalCompletedExams,
        serverOverview?.kpis.totalCompletedExams ?? 0
      ),
      mathFoundationMandatory: globalControl.mathFoundationMandatory,
      mathFoundationPassedCount,
      mathFoundationTotalStudents: totalStudents,
      lockedAccountsCount,
      questionBankApproved: serverOverview?.kpis.questionBankApproved ?? 0,
      questionBankPending: serverOverview?.kpis.questionBankPending ?? 0,
      speedAlerts7d: totalSpeedAlerts7d,
    },
    subjectSummary,
    students,
    pendingUsers,
    activeSessions: realSessions,
  };
}

export async function adminGrantCoins(payload: {
  targetMode: 'single' | 'all_students' | 'math_foundation_passed';
  targetUserId?: string;
  targetDisplayName?: string;
  recipients?: Array<{ id: string; displayName: string }>;
  coins: number;
  reason: string;
}): Promise<AdminGrantCoinsResponse> {
  return adminCmdJson<AdminGrantCoinsResponse>('/api/admin/command/grant-coins', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminBatchApprovePendingUsers(
  userIds?: string[]
): Promise<AdminBatchApproveResponse> {
  const approvedIds = new Set<string>();

  // 1. Approve directly in Turso (authoritative persistent store)
  {
    let targetIds = userIds;
    if (!targetIds || targetIds.length === 0) {
      const { users } = await adminListUsersFirestore();
      targetIds = users
        .filter((u) => u.status === 'PENDING_APPROVAL')
        .map((u) => u.id);
    }
    for (const uid of targetIds) {
      try {
        await adminSetUserStatusFirestore(uid, 'ACTIVE');
        approvedIds.add(uid);
      } catch {
        // Continue approving remaining users
      }
    }
  }

  // 2. Also mirror to SQLite backend (best-effort)
  try {
    const apiRes = await adminCmdJson<AdminBatchApproveResponse>(
      '/api/admin/command/batch-approve',
      {
        method: 'POST',
        body: JSON.stringify(userIds ? { userIds } : {}),
      }
    );
    for (const id of apiRes.approvedUserIds ?? []) {
      approvedIds.add(id);
    }
  } catch {
    if (approvedIds.size === 0) {
      throw new Error('อนุมัติบัญชีแบบกลุ่มไม่สำเร็จ');
    }
  }

  return {
    ok: true,
    approvedCount: approvedIds.size,
    approvedUserIds: Array.from(approvedIds),
  };
}

export async function adminCreateDirectParentLink(
  parentId: string,
  studentId: string
): Promise<AdminDirectParentLinkResponse> {
  return adminCmdJson<AdminDirectParentLinkResponse>('/api/admin/command/parent-link', {
    method: 'POST',
    body: JSON.stringify({ parentId, studentId }),
  });
}

export async function adminRevokeUserSession(payload: {
  sessionId?: string;
  targetUserId?: string;
}): Promise<AdminRevokeSessionResponse> {
  return adminCmdJson<AdminRevokeSessionResponse>('/api/admin/sessions/revoke', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

function csvSafeCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  str = str.replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function adminDownloadCohortCsv(
  overviewData?: AdminCommandOverviewResponse | null
): Promise<void> {
  if (overviewData && overviewData.students.length > 0) {
    const headers = [
      'ชื่อนักเรียน',
      'Username',
      'อีเมล',
      'ระดับชั้น',
      'สถานะบัญชี',
      'คณิตพื้นฐาน (/8)',
      'อังกฤษพื้นฐาน (/8)',
      'วิทย์พื้นฐาน (/8)',
      'จำนวนครั้งที่สอบ',
      'ความแม่นยำเฉลี่ย (%)',
      'คณิต (%)',
      'วิทย์ (%)',
      'อังกฤษ (%)',
      'ไทย (%)',
      'สังคม (%)',
      'เหรียญสะสม',
      'รอบเกม',
      'ผู้ปกครองเชื่อมต่อ',
      'ประเด็นต้องดูแล',
    ];
    const rows = overviewData.students.map((s) =>
      [
        s.displayName,
        s.username,
        s.email,
        s.gradeLevel === 'P4' ? 'ป.4' : s.gradeLevel === 'P5' ? 'ป.5' : 'ป.6',
        s.status,
        `${s.mathFoundationPassedUnits}/8${s.mathFoundationCompleted ? ' (ผ่าน)' : ''}`,
        `${s.englishFoundationPassedUnits}/8${s.englishFoundationCompleted ? ' (ผ่าน)' : ''}`,
        `${s.scienceFoundationPassedUnits}/8${s.scienceFoundationCompleted ? ' (ผ่าน)' : ''}`,
        s.examCount,
        s.avgAccuracyPct ?? '-',
        s.subjectAccuracies.math ?? '-',
        s.subjectAccuracies.science ?? '-',
        s.subjectAccuracies.english ?? '-',
        s.subjectAccuracies.thai ?? '-',
        s.subjectAccuracies.social ?? '-',
        s.coins,
        s.gameRunsCount,
        s.linkedParentCount,
        s.riskFlags.map((f) => f.labelTh).join(' | ') || 'ปกติ',
      ]
        .map(csvSafeCell)
        .join(',')
    );
    const csvContent = '\uFEFF' + [headers.map(csvSafeCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-m1-cohort-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return;
  }

  const headers = await getAdminAuthHeaders(false);
  const res = await fetch('/api/admin/command/export-csv', {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    const text = await res.text();
    let errMsg = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) errMsg = parsed.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smart-m1-cohort-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
