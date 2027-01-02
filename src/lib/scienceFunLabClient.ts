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
  ScienceFoundationGateEvaluation,
  ScienceQuestStageId,
  ScienceVisualLabId,
  UserScienceFoundationProgress,
  createDefaultScienceFoundationProgress,
  normalizeScienceFoundationProgress,
} from './scienceFunLabTypes';

/**
 * Fun Lab progress lives on Turso via the server API
 * (/api/science-foundation/*). No Firestore reads or writes here, so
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

export interface MyScienceFoundationResponse {
  ok: boolean;
  progress: UserScienceFoundationProgress;
  gate: ScienceFoundationGateEvaluation;
}

export async function fetchMyScienceFoundationProgress(
  uid: string
): Promise<UserScienceFoundationProgress> {
  try {
    const res = await apiJson<MyScienceFoundationResponse>('/api/science-foundation/me');
    if (res?.progress) {
      return normalizeScienceFoundationProgress(uid, res.progress);
    }
  } catch {
    // Offline / not signed in yet: show default progress, server stays authoritative
  }
  return createDefaultScienceFoundationProgress(uid);
}

export interface CompleteScienceLabResponse {
  ok: boolean;
  labId: ScienceVisualLabId;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  clearedCount: number;
  passMinCorrect: number;
  alreadyCompleted?: boolean;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserScienceFoundationProgress;
  gate: ScienceFoundationGateEvaluation;
}

export interface ScienceVisualLabSessionResponse {
  ok: boolean;
  sessionId: string;
  labId: ScienceVisualLabId;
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

export interface ScienceVisualLabCheckResponse {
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
export async function startScienceVisualLabSession(
  labId: ScienceVisualLabId,
  missionCount?: number,
  options?: { forceNew?: boolean }
): Promise<ScienceVisualLabSessionResponse> {
  return apiJson<ScienceVisualLabSessionResponse>('/api/science-foundation/lab-session', {
    method: 'POST',
    body: JSON.stringify({ labId, missionCount, forceNew: options?.forceNew === true }),
  });
}

/** Submit one mission check/action; the first one locks the score. */
export async function checkScienceVisualLabMission(payload: {
  labId: ScienceVisualLabId;
  sessionId: string;
  missionId: number;
  answer: unknown;
}): Promise<ScienceVisualLabCheckResponse> {
  return apiJson<ScienceVisualLabCheckResponse>('/api/science-foundation/lab-check', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitScienceVisualLabCompletion(
  labId: ScienceVisualLabId,
  sessionId: string,
  integrity?: FunLabIntegritySubmitPayload
): Promise<CompleteScienceLabResponse> {
  const res = await apiJson<CompleteScienceLabResponse>('/api/science-foundation/lab-complete', {
    method: 'POST',
    body: JSON.stringify({ labId, sessionId, ...(integrity ? { integrity } : {}) }),
  });
  const normalized = normalizeScienceFoundationProgress(res.progress.uid, res.progress);
  return { ...res, progress: normalized };
}

export interface CompleteScienceStageResponse {
  ok: boolean;
  stageId: ScienceQuestStageId;
  correctCount: number;
  totalQuestions: number;
  passMinCorrect?: number;
  passed: boolean;
  questionResults: Record<string, boolean>;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserScienceFoundationProgress;
  gate: ScienceFoundationGateEvaluation;
}

export async function submitScienceQuestStageAnswers(
  stageId: ScienceQuestStageId,
  answers: Record<string, number>,
  hintsUsed: number,
  options?: { questionCount?: number; sessionSeed?: number; drawSessionId?: string; gradeLevel?: string; integrity?: FunLabIntegritySubmitPayload }
): Promise<CompleteScienceStageResponse> {
  const res = await apiJson<CompleteScienceStageResponse>('/api/science-foundation/stage-complete', {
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
  const normalized = normalizeScienceFoundationProgress(res.progress.uid, res.progress);
  return { ...res, progress: normalized };
}

export interface AdminScienceFoundationOverviewResponse {
  ok: boolean;
  mandatoryEnabled: boolean;
  mandatoryMessageTh: string;
  progressByUid: Record<string, UserScienceFoundationProgress>;
}

export async function adminFetchScienceFoundationOverview(): Promise<AdminScienceFoundationOverviewResponse> {
  const progressByUid: Record<string, UserScienceFoundationProgress> = {};
  let mandatoryEnabled = true;
  let mandatoryMessageTh = '';

  const res = await apiJson<AdminScienceFoundationOverviewResponse>(
    '/api/admin/science-foundation/overview'
  );
  mandatoryEnabled = res.mandatoryEnabled !== false;
  mandatoryMessageTh = res.mandatoryMessageTh || '';
  if (res.progressByUid) {
    for (const [uid, rec] of Object.entries(res.progressByUid)) {
      progressByUid[uid] = normalizeScienceFoundationProgress(uid, rec);
    }
  }

  return {
    ok: true,
    mandatoryEnabled,
    mandatoryMessageTh,
    progressByUid,
  };
}

export async function adminScienceFoundationAction(
  targetUid: string,
  action: 'bypass' | 'unbypass' | 'reset'
): Promise<UserScienceFoundationProgress> {
  const res = await apiJson<{
    ok: boolean;
    action: string;
    progress: UserScienceFoundationProgress;
  }>(`/api/admin/science-foundation/${encodeURIComponent(targetUid)}/action`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
  return normalizeScienceFoundationProgress(targetUid, res.progress);
}
