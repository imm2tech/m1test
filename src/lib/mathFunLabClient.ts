import { getSessionToken } from './sessionToken';
import { recordFirestoreRead, recordFirestoreWrite } from './firestoreUsage';
import {
  MATH_QUEST_STAGE_IDS,
  MATH_VISUAL_LAB_IDS,
  MathFoundationGateEvaluation,
  MathQuestStageId,
  MathVisualLabId,
  UserMathFoundationProgress,
  createDefaultMathFoundationProgress,
  normalizeMathFoundationProgress,
} from './mathFunLabTypes';

// Phase 3: Firestore mirror removed. These stubs keep the old guarded
// mirror blocks compiling; they are never reached because
// firebaseAuth.currentUser is always null in the stub firebaseClient.
const _fsStub = (..._args: unknown[]): never => {
  throw new Error('Firestore removed in phase 3');
};
const doc = _fsStub as (...args: unknown[]) => unknown;
const collection = _fsStub as (...args: unknown[]) => unknown;
const getDoc = _fsStub as (...args: unknown[]) => Promise<never>;
const getDocs = _fsStub as (...args: unknown[]) => Promise<never>;
const setDoc = _fsStub as (...args: unknown[]) => Promise<never>;
const updateDoc = _fsStub as (...args: unknown[]) => Promise<never>;
const onSnapshot = _fsStub as (...args: unknown[]) => () => void;
const serverTimestamp = _fsStub as (...args: unknown[]) => unknown;
const query = _fsStub as (...args: unknown[]) => unknown;
const limit = _fsStub as (...args: unknown[]) => unknown;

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

function toIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function mergeMathProgress(
  uid: string,
  a: UserMathFoundationProgress,
  b: UserMathFoundationProgress
): UserMathFoundationProgress {
  const out = createDefaultMathFoundationProgress(uid);
  for (const labId of MATH_VISUAL_LAB_IDS) {
    const la = a.labs[labId];
    const lb = b.labs[labId];
    out.labs[labId] = {
      passed: Boolean(la?.passed || lb?.passed),
      challengesCleared: Math.max(la?.challengesCleared || 0, lb?.challengesCleared || 0),
      passedAt: la?.passedAt || lb?.passedAt || '',
    };
  }
  for (const stId of MATH_QUEST_STAGE_IDS) {
    const sa = a.stages[stId];
    const sb = b.stages[stId];
    const ta = Math.max(5, sa?.totalQuestions || 5);
    const tb = Math.max(5, sb?.totalQuestions || 5);
    const ra = (sa?.bestScore || 0) / ta;
    const rb = (sb?.bestScore || 0) / tb;
    const pickB = rb > ra || (Math.abs(rb - ra) < 1e-6 && tb > ta);
    out.stages[stId] = {
      passed: Boolean(sa?.passed || sb?.passed),
      bestScore: pickB ? sb?.bestScore || 0 : sa?.bestScore || 0,
      totalQuestions: pickB ? tb : ta,
      attempts: Math.max(sa?.attempts || 0, sb?.attempts || 0),
      hintsUsedTotal: Math.max(sa?.hintsUsedTotal || 0, sb?.hintsUsedTotal || 0),
      passedAt: sa?.passedAt || sb?.passedAt || '',
    };
  }
  const aMs = Date.parse(a.updatedAt || '') || 0;
  const bMs = Date.parse(b.updatedAt || '') || 0;
  const newer = bMs > aMs ? b : a;
  out.adminBypassed = newer.adminBypassed;
  out.adminBypassByUid = newer.adminBypassByUid;
  out.adminBypassAt = newer.adminBypassAt;
  out.completionBonusClaimed = Boolean(a.completionBonusClaimed || b.completionBonusClaimed);
  out.completed =
    MATH_VISUAL_LAB_IDS.every((id) => out.labs[id].passed) &&
    MATH_QUEST_STAGE_IDS.every((id) => out.stages[id].passed);
  out.completedAt = out.completed ? a.completedAt || b.completedAt || new Date().toISOString() : '';
  out.updatedAt = newer.updatedAt || new Date().toISOString();
  return out;
}

async function mirrorMathProgressToFirestore(progress: UserMathFoundationProgress): Promise<void> {
  if (!firebaseAuth.currentUser) return;
  try {
    await setDoc(doc(firestoreDb, 'math_foundation', progress.uid), {
      uid: progress.uid,
      labs: progress.labs,
      stages: progress.stages,
      completed: progress.completed,
      completedAt: progress.completedAt,
      completionBonusClaimed: progress.completionBonusClaimed,
      adminBypassed: progress.adminBypassed,
      adminBypassByUid: progress.adminBypassByUid,
      adminBypassAt: progress.adminBypassAt,
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite(1);
  } catch {
    // Non-fatal; SQLite remains authoritative
  }
}

export interface MyMathFoundationResponse {
  ok: boolean;
  progress: UserMathFoundationProgress;
  gate: MathFoundationGateEvaluation;
}

export async function fetchMyMathFoundationProgress(
  uid: string
): Promise<UserMathFoundationProgress> {
  let serverRec = createDefaultMathFoundationProgress(uid);
  let gotServer = false;
  try {
    const res = await apiJson<MyMathFoundationResponse>('/api/math-foundation/me');
    if (res?.progress) {
      serverRec = normalizeMathFoundationProgress(uid, res.progress);
      gotServer = true;
    }
  } catch {
    // Try Firestore below
  }

  if (firebaseAuth.currentUser) {
    try {
      const snap = await getDoc(doc(firestoreDb, 'math_foundation', uid));
      recordFirestoreRead(1);
      if (snap.exists()) {
        const raw = snap.data() as Record<string, unknown>;
        const fsRec = normalizeMathFoundationProgress(uid, {
          ...raw,
          updatedAt: toIsoString(raw.updatedAt),
        });
        return gotServer ? mergeMathProgress(uid, serverRec, fsRec) : fsRec;
      }
    } catch {
      // Return serverRec
    }
  }
  return serverRec;
}

export interface CompleteMathLabResponse {
  ok: boolean;
  labId: MathVisualLabId;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserMathFoundationProgress;
  gate: MathFoundationGateEvaluation;
}

export async function submitMathVisualLabCompletion(
  labId: MathVisualLabId,
  challengesCleared: number
): Promise<CompleteMathLabResponse> {
  const res = await apiJson<CompleteMathLabResponse>('/api/math-foundation/lab-complete', {
    method: 'POST',
    body: JSON.stringify({ labId, challengesCleared }),
  });
  const normalized = normalizeMathFoundationProgress(res.progress.uid, res.progress);
  void mirrorMathProgressToFirestore(normalized);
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
  options?: { questionCount?: number; sessionSeed?: number }
): Promise<CompleteMathStageResponse> {
  const res = await apiJson<CompleteMathStageResponse>('/api/math-foundation/stage-complete', {
    method: 'POST',
    body: JSON.stringify({
      stageId,
      answers,
      hintsUsed,
      ...(options?.questionCount !== undefined ? { questionCount: options.questionCount } : {}),
      ...(options?.sessionSeed !== undefined ? { sessionSeed: options.sessionSeed } : {}),
    }),
  });
  const normalized = normalizeMathFoundationProgress(res.progress.uid, res.progress);
  void mirrorMathProgressToFirestore(normalized);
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

  try {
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
  } catch {
    // Fallback to Firestore
  }

  if (firebaseAuth.currentUser) {
    try {
      const snap = await getDocs(query(collection(firestoreDb, 'math_foundation'), limit(200)));
      recordFirestoreRead(snap.size);
      snap.forEach((docSnap) => {
        const raw = docSnap.data() as Record<string, unknown>;
        const fsRec = normalizeMathFoundationProgress(docSnap.id, {
          ...raw,
          updatedAt: toIsoString(raw.updatedAt),
        });
        progressByUid[docSnap.id] = progressByUid[docSnap.id]
          ? mergeMathProgress(docSnap.id, progressByUid[docSnap.id], fsRec)
          : fsRec;
      });
    } catch {
      // Keep API results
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
  const normalized = normalizeMathFoundationProgress(targetUid, res.progress);
  await mirrorMathProgressToFirestore(normalized);
  return normalized;
}
