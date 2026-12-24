import { firebaseAuth } from './firebaseClient';

export type AdminSubjectKey = 'math' | 'science' | 'english' | 'thai' | 'social';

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
  gameRunsCount: number;
  coins: number;
  level: number;
  activeSessionCount: number;
  linkedParentCount: number;
  isLocked: boolean;
  speedAlerts7d: number;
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
  kpis: AdminCommandKpis;
  subjectSummary: AdminSubjectCohortRow[];
  students: AdminCohortStudentRow[];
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
  try {
    const current = firebaseAuth?.currentUser;
    if (current) {
      const token = await current.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Fallback to session cookie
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

export async function adminFetchCommandOverview(): Promise<AdminCommandOverviewResponse> {
  return adminCmdJson<AdminCommandOverviewResponse>('/api/admin/command/overview', {
    method: 'GET',
  });
}

export async function adminGrantCoins(payload: {
  targetMode: 'single' | 'all_students' | 'math_foundation_passed';
  targetUserId?: string;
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
  return adminCmdJson<AdminBatchApproveResponse>('/api/admin/command/batch-approve', {
    method: 'POST',
    body: JSON.stringify(userIds ? { userIds } : {}),
  });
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
  return adminCmdJson<AdminRevokeSessionResponse>('/api/admin/command/revoke-session', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminDownloadCohortCsv(): Promise<void> {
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
