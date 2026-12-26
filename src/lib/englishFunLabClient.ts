import { getSessionToken } from './sessionToken';
import { recordFirestoreRead, recordFirestoreWrite } from './firestoreUsage';
import {
  ENGLISH_QUEST_STAGE_IDS,
  ENGLISH_VISUAL_LAB_IDS,
  EnglishFoundationGateEvaluation,
  EnglishQuestStageId,
  EnglishVisualLabId,
  UserEnglishFoundationProgress,
  createDefaultEnglishFoundationProgress,
  normalizeEnglishFoundationProgress,
} from './englishFunLabTypes';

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

function mergeEnglishProgress(
  uid: string,
  a: UserEnglishFoundationProgress,
  b: UserEnglishFoundationProgress
): UserEnglishFoundationProgress {
  const out = createDefaultEnglishFoundationProgress(uid);
  for (const labId of ENGLISH_VISUAL_LAB_IDS) {
    const la = a.labs[labId];
    const lb = b.labs[labId];
    out.labs[labId] = {
      passed: Boolean(la?.passed || lb?.passed),
      challengesCleared: Math.max(la?.challengesCleared || 0, lb?.challengesCleared || 0),
      passedAt: la?.passedAt || lb?.passedAt || '',
    };
  }
  for (const stId of ENGLISH_QUEST_STAGE_IDS) {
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
    ENGLISH_VISUAL_LAB_IDS.every((id) => out.labs[id].passed) &&
    ENGLISH_QUEST_STAGE_IDS.every((id) => out.stages[id].passed);
  out.completedAt = out.completed ? a.completedAt || b.completedAt || new Date().toISOString() : '';
  out.updatedAt = newer.updatedAt || new Date().toISOString();
  return out;
}

async function mirrorEnglishProgressToFirestore(
  progress: UserEnglishFoundationProgress
): Promise<void> {
  if (!firebaseAuth.currentUser) return;
  try {
    await setDoc(doc(firestoreDb, 'english_foundation', progress.uid), {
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

export interface MyEnglishFoundationResponse {
  ok: boolean;
  progress: UserEnglishFoundationProgress;
  gate: EnglishFoundationGateEvaluation;
}

export async function fetchMyEnglishFoundationProgress(
  uid: string
): Promise<UserEnglishFoundationProgress> {
  let serverRec = createDefaultEnglishFoundationProgress(uid);
  let gotServer = false;
  try {
    const res = await apiJson<MyEnglishFoundationResponse>('/api/english-foundation/me');
    if (res?.progress) {
      serverRec = normalizeEnglishFoundationProgress(uid, res.progress);
      gotServer = true;
    }
  } catch {
    // Try Firestore below
  }

  if (firebaseAuth.currentUser) {
    try {
      const snap = await getDoc(doc(firestoreDb, 'english_foundation', uid));
      recordFirestoreRead(1);
      if (snap.exists()) {
        const raw = snap.data() as Record<string, unknown>;
        const fsRec = normalizeEnglishFoundationProgress(uid, {
          ...raw,
          updatedAt: toIsoString(raw.updatedAt),
        });
        return gotServer ? mergeEnglishProgress(uid, serverRec, fsRec) : fsRec;
      }
    } catch {
      // Return serverRec
    }
  }
  return serverRec;
}

export interface CompleteEnglishLabResponse {
  ok: boolean;
  labId: EnglishVisualLabId;
  coinsAwarded: number;
  completionBonusAwarded: number;
  progress: UserEnglishFoundationProgress;
  gate: EnglishFoundationGateEvaluation;
}

export async function submitEnglishVisualLabCompletion(
  labId: EnglishVisualLabId,
  challengesCleared: number
): Promise<CompleteEnglishLabResponse> {
  const res = await apiJson<CompleteEnglishLabResponse>('/api/english-foundation/lab-complete', {
    method: 'POST',
    body: JSON.stringify({ labId, challengesCleared }),
  });
  const normalized = normalizeEnglishFoundationProgress(res.progress.uid, res.progress);
  void mirrorEnglishProgressToFirestore(normalized);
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
  options?: { questionCount?: number; sessionSeed?: number }
): Promise<CompleteEnglishStageResponse> {
  const res = await apiJson<CompleteEnglishStageResponse>(
    '/api/english-foundation/stage-complete',
    {
      method: 'POST',
      body: JSON.stringify({
        stageId,
        answers,
        hintsUsed,
        ...(options?.questionCount !== undefined ? { questionCount: options.questionCount } : {}),
        ...(options?.sessionSeed !== undefined ? { sessionSeed: options.sessionSeed } : {}),
      }),
    }
  );
  const normalized = normalizeEnglishFoundationProgress(res.progress.uid, res.progress);
  void mirrorEnglishProgressToFirestore(normalized);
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

  try {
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
  } catch {
    // Fallback to Firestore
  }

  if (firebaseAuth.currentUser) {
    try {
      const snap = await getDocs(
        query(collection(firestoreDb, 'english_foundation'), limit(200))
      );
      recordFirestoreRead(snap.size);
      snap.forEach((docSnap) => {
        const raw = docSnap.data() as Record<string, unknown>;
        const fsRec = normalizeEnglishFoundationProgress(docSnap.id, {
          ...raw,
          updatedAt: toIsoString(raw.updatedAt),
        });
        progressByUid[docSnap.id] = progressByUid[docSnap.id]
          ? mergeEnglishProgress(docSnap.id, progressByUid[docSnap.id], fsRec)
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
  const normalized = normalizeEnglishFoundationProgress(targetUid, res.progress);
  await mirrorEnglishProgressToFirestore(normalized);
  return normalized;
}
