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
  MathFoundationGateEvaluation,
  MathQuestStageId,
  MathVisualLabId,
  UserMathFoundationProgress,
  createDefaultMathFoundationProgress,
  normalizeMathFoundationProgress,
} from './mathFunLabTypes';

/**
 * Fun Lab progress lives on Turso via the server API
 * (/api/math-foundation/*). No Firestore reads or writes here, so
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

export interface MyMathFoundationResponse {
  ok: boolean;
  progress: UserMathFoundationProgress;
  gate: MathFoundationGateEvaluation;
}

export async function fetchMyMathFoundationProgress(
  uid: string
): Promise<UserMathFoundationProgress> {
  try {
    const res = await apiJson<MyMathFoundationResponse>('/api/math-foundation/me');
    if (res?.progress) {
      return normalizeMathFoundationProgress(uid, res.progress);
    }
  } catch {
    // Offline / not signed in yet: show default progress, server stays authoritative
  }
  return createDefaultMathFoundationProgress(uid);
}

export interface CompleteMathLabResponse {
  ok: boolean;
  labId: MathVisualLabId;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  clearedCount: number;
  passMinCorrect: number;
  alreadyCompleted?: boolean;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserMathFoundationProgress;
  gate: MathFoundationGateEvaluation;
}

export interface MathVisualLabSessionResponse {
  ok: boolean;
  sessionId: string;
  labId: MathVisualLabId;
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

export interface MathVisualLabCheckResponse {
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
export async function startMathVisualLabSession(
  labId: MathVisualLabId,
  missionCount?: number,
  options?: { forceNew?: boolean }
): Promise<MathVisualLabSessionResponse> {
  return apiJson<MathVisualLabSessionResponse>('/api/math-foundation/lab-session', {
    method: 'POST',
    body: JSON.stringify({ labId, missionCount, forceNew: options?.forceNew === true }),
  });
}

/** Submit one mission check/action; the first one locks the score. */
export async function checkMathVisualLabMission(payload: {
  labId: MathVisualLabId;
  sessionId: string;
  missionId: number;
  answer: unknown;
}): Promise<MathVisualLabCheckResponse> {
  return apiJson<MathVisualLabCheckResponse>('/api/math-foundation/lab-check', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitMathVisualLabCompletion(
  labId: MathVisualLabId,
  sessionId: string,
  integrity?: FunLabIntegritySubmitPayload
): Promise<CompleteMathLabResponse> {
  const res = await apiJson<CompleteMathLabResponse>('/api/math-foundation/lab-complete', {
    method: 'POST',
    body: JSON.stringify({ labId, sessionId, ...(integrity ? { integrity } : {}) }),
  });
  const normalized = normalizeMathFoundationProgress(res.progress.uid, res.progress);
  return { ...res, progress: normalized };
}

export interface CompleteMathStageResponse {
  ok: boolean;
  stageId: MathQuestStageId;
  correctCount: number;
  totalQuestions: number;
  passMinCorrect?: number;
  passed: boolean;
  questionResults: Record<string, boolean>;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserMathFoundationProgress;
  gate: MathFoundationGateEvaluation;
}

export async function submitMathQuestStageAnswers(
  stageId: MathQuestStageId,
  answers: Record<string, number>,
  hintsUsed: number,
  options?: { questionCount?: number; sessionSeed?: number; drawSessionId?: string; gradeLevel?: string; integrity?: FunLabIntegritySubmitPayload }
): Promise<CompleteMathStageResponse> {
  const res = await apiJson<CompleteMathStageResponse>('/api/math-foundation/stage-complete', {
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
  const normalized = normalizeMathFoundationProgress(res.progress.uid, res.progress);
  return { ...res, progress: normalized };
}

export interface AdminMathFoundationOverviewResponse {
  ok: boolean;
  mandatoryEnabled: boolean;
  mandatoryMessageTh: string;
  progressByUid: Record<string, UserMathFoundationProgress>;
}

export async function adminFetchMathFoundationOverview(): Promise<AdminMathFoundationOverviewResponse> {
  const progressByUid: Record<string, UserMathFoundationProgress> = {};
  let mandatoryEnabled = true;
  let mandatoryMessageTh = '';

  const res = await apiJson<AdminMathFoundationOverviewResponse>(
    '/api/admin/math-foundation/overview'
  );
  mandatoryEnabled = res.mandatoryEnabled !== false;
  mandatoryMessageTh = res.mandatoryMessageTh || '';
  if (res.progressByUid) {
    for (const [uid, rec] of Object.entries(res.progressByUid)) {
      progressByUid[uid] = normalizeMathFoundationProgress(uid, rec);
    }
  }

  return {
    ok: true,
    mandatoryEnabled,
    mandatoryMessageTh,
    progressByUid,
  };
}

export async function adminMathFoundationAction(
  targetUid: string,
  action: 'bypass' | 'unbypass' | 'reset'
): Promise<UserMathFoundationProgress> {
  const res = await apiJson<{
    ok: boolean;
    action: string;
    progress: UserMathFoundationProgress;
  }>(`/api/admin/math-foundation/${encodeURIComponent(targetUid)}/action`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
  return normalizeMathFoundationProgress(targetUid, res.progress);
}
