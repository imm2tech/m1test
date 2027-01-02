import { getSessionToken } from './sessionToken';
import type {
  FunLabIntegrityContext,
  FunLabIntegrityCounts,
} from './funLabIntegrity';

export interface FunLabIntegritySubmitPayload {
  context: FunLabIntegrityContext;
  counts: FunLabIntegrityCounts;
}
import {
  EnglishFoundationGateEvaluation,
  EnglishQuestStageId,
  EnglishVisualLabId,
  UserEnglishFoundationProgress,
  createDefaultEnglishFoundationProgress,
  normalizeEnglishFoundationProgress,
} from './englishFunLabTypes';

/**
 * Fun Lab progress lives on Turso via the server API
 * (/api/english-foundation/*). No Firestore reads or writes here, so
 * passed labs/stages survive deploys and never consume Firestore quota.
 */

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  try {
    const token = getSessionToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Fallback to session cookie
  }
  return headers;
}

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const rawErr =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error ?? '')
        : '';
    throw new Error(rawErr.trim() || `HTTP ${res.status}`);
  }
  return data as T;
}

export interface MyEnglishFoundationResponse {
  ok: boolean;
  progress: UserEnglishFoundationProgress;
  gate: EnglishFoundationGateEvaluation;
}

export async function fetchMyEnglishFoundationProgress(
  uid: string
): Promise<UserEnglishFoundationProgress> {
  try {
    const res = await apiJson<MyEnglishFoundationResponse>('/api/english-foundation/me');
    if (res?.progress) {
      return normalizeEnglishFoundationProgress(uid, res.progress);
    }
  } catch {
    // Offline / not signed in yet: show default progress, server stays authoritative
  }
  return createDefaultEnglishFoundationProgress(uid);
}

export interface CompleteEnglishLabResponse {
  ok: boolean;
  labId: EnglishVisualLabId;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  clearedCount: number;
  passMinCorrect: number;
  alreadyCompleted?: boolean;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserEnglishFoundationProgress;
  gate: EnglishFoundationGateEvaluation;
}

export interface EnglishVisualLabSessionResponse {
  ok: boolean;
  sessionId: string;
  labId: EnglishVisualLabId;
  missionCount: number;
  passMinCorrect: number;
  expiresAt: string;
  resumed: boolean;
  // Server-issued missions (answer-key fields stripped server-side).
  missions: Array<Record<string, unknown> & { id: number }>;
  answers: Record<
    string,
    { firstCorrect: boolean; attempts: number; cleared: boolean; state?: Record<string, unknown> }
  >;
}

export interface EnglishVisualLabCheckResponse {
  ok: boolean;
  missionId: number;
  isCorrect: boolean;
  firstCorrect: boolean;
  firstAttempt: boolean;
  cleared: boolean;
  attempts: number;
  clearedCount: number;
  correctCount: number;
  totalQuestions: number;
  detail?: Record<string, unknown>;
  state?: Record<string, unknown>;
  explanationTh?: string;
}

/** Start or resume (refresh-safe) the server-issued visual-lab session. */
export async function startEnglishVisualLabSession(
  labId: EnglishVisualLabId,
  missionCount?: number,
  options?: { forceNew?: boolean }
): Promise<EnglishVisualLabSessionResponse> {
  return apiJson<EnglishVisualLabSessionResponse>('/api/english-foundation/lab-session', {
    method: 'POST',
    body: JSON.stringify({ labId, missionCount, forceNew: options?.forceNew === true }),
  });
}

/** Submit one mission check/action; the first one locks the score. */
export async function checkEnglishVisualLabMission(payload: {
  labId: EnglishVisualLabId;
  sessionId: string;
  missionId: number;
  answer: unknown;
}): Promise<EnglishVisualLabCheckResponse> {
  return apiJson<EnglishVisualLabCheckResponse>('/api/english-foundation/lab-check', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitEnglishVisualLabCompletion(
  labId: EnglishVisualLabId,
  sessionId: string,
  integrity?: FunLabIntegritySubmitPayload
): Promise<CompleteEnglishLabResponse> {
  const res = await apiJson<CompleteEnglishLabResponse>('/api/english-foundation/lab-complete', {
    method: 'POST',
    body: JSON.stringify({ labId, sessionId, ...(integrity ? { integrity } : {}) }),
  });
  const normalized = normalizeEnglishFoundationProgress(res.progress.uid, res.progress);
  return { ...res, progress: normalized };
}

export interface CompleteEnglishStageResponse {
  ok: boolean;
  stageId: EnglishQuestStageId;
  correctCount: number;
  totalQuestions: number;
  passMinCorrect?: number;
  passed: boolean;
  questionResults: Record<string, boolean>;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserEnglishFoundationProgress;
  gate: EnglishFoundationGateEvaluation;
}

export async function submitEnglishQuestStageAnswers(
  stageId: EnglishQuestStageId,
  answers: Record<string, number>,
  hintsUsed: number,
  options?: { questionCount?: number; sessionSeed?: number; drawSessionId?: string; gradeLevel?: string; integrity?: FunLabIntegritySubmitPayload }
): Promise<CompleteEnglishStageResponse> {
  const res = await apiJson<CompleteEnglishStageResponse>('/api/english-foundation/stage-complete', {
    method: 'POST',
    body: JSON.stringify({
      stageId,
      answers,
      hintsUsed,
      ...(options?.questionCount !== undefined ? { questionCount: options.questionCount } : {}),
      ...(options?.sessionSeed !== undefined ? { sessionSeed: options.sessionSeed } : {}),
        ...(options?.drawSessionId ? { drawSessionId: options.drawSessionId } : {}),
      ...(options?.integrity ? { integrity: options.integrity } : {}),
      ...(options?.gradeLevel !== undefined ? { gradeLevel: options.gradeLevel } : {}),
    }),
  });
  const normalized = normalizeEnglishFoundationProgress(res.progress.uid, res.progress);
  return { ...res, progress: normalized };
}

export interface AdminEnglishFoundationOverviewResponse {
  ok: boolean;
  mandatoryEnabled: boolean;
  mandatoryMessageTh: string;
  progressByUid: Record<string, UserEnglishFoundationProgress>;
}

export async function adminFetchEnglishFoundationOverview(): Promise<AdminEnglishFoundationOverviewResponse> {
  const progressByUid: Record<string, UserEnglishFoundationProgress> = {};
  let mandatoryEnabled = true;
  let mandatoryMessageTh = '';

  const res = await apiJson<AdminEnglishFoundationOverviewResponse>(
    '/api/admin/english-foundation/overview'
  );
  mandatoryEnabled = res.mandatoryEnabled !== false;
  mandatoryMessageTh = res.mandatoryMessageTh || '';
  if (res.progressByUid) {
    for (const [uid, rec] of Object.entries(res.progressByUid)) {
      progressByUid[uid] = normalizeEnglishFoundationProgress(uid, rec);
    }
  }

  return {
    ok: true,
    mandatoryEnabled,
    mandatoryMessageTh,
    progressByUid,
  };
}

export async function adminEnglishFoundationAction(
  targetUid: string,
  action: 'bypass' | 'unbypass' | 'reset'
): Promise<UserEnglishFoundationProgress> {
  const res = await apiJson<{
    ok: boolean;
    action: string;
    progress: UserEnglishFoundationProgress;
  }>(`/api/admin/english-foundation/${encodeURIComponent(targetUid)}/action`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
  return normalizeEnglishFoundationProgress(targetUid, res.progress);
}
