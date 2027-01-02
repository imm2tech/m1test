import { getSessionToken } from './sessionToken';
import type {
  AssignmentGradeTarget,
  AssignmentSubmissionRecord,
  DailyAssignmentRecord,
  ExtraFunLabStageRecord,
  LearningSubjectFilter,
  MistakeFixerItem,
  ScienceVisualLabId,
  StudentAssignmentView,
  UserLearningSuiteProgress,
} from './learningSuiteTypes';
import type { GradeLevel, IllustrationType, Question } from '../types/exam';
import type { Sprint30DayRecord } from './sprint30Plan';

export interface MyLearningSuiteResponse {
  progress: UserLearningSuiteProgress;
  assignments: StudentAssignmentView[];
  studentGradeLevel?: GradeLevel;
}

export interface AdminAssignmentWithStats extends DailyAssignmentRecord {
  totalAssigned: number;
  submittedCount: number;
  passedCount: number;
  submissions: AssignmentSubmissionRecord[];
  pendingStudents: Array<{
    id: string;
    displayName: string;
    username: string;
    gradeLevel?: GradeLevel;
  }>;
}

export interface AdminAssignmentsOverviewResponse {
  /** Headline totals over visible students; overdue is a subset of pending. */
  homeworkTotals?: {
    open: number;
    pending: number;
    overdue: number;
    submitted: number;
  };
  /** Per-student counts with the same definition as student analysis. */
  homeworkSummary?: Array<{
    studentId: string;
    displayName: string;
    username: string;
    gradeLevel?: GradeLevel;
    isOnline: boolean;
    open: number;
    pending: number;
    overdue: number;
    submitted: number;
  }>;
  onlineNow?: number;
  assignments: AdminAssignmentWithStats[];
  students: Array<{
    id: string;
    username: string;
    displayName: string;
    gradeLevel?: GradeLevel;
    isOnline?: boolean;
    currentLabel?: string;
    lastSeenAt?: string;
  }>;
}

async function getHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  // Phase 3 own-auth: send our session token. firebaseAuth.currentUser is
  // always null in the stub firebaseClient, so the old getIdToken path sent
  // no Authorization at all and the server answered 401.
  const token = getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

const DRAW_PATHS = ['/extra-labs/draw', '/sprint30/draw'];

function dispatchDrawProgress(
  stage: 'connecting' | 'selecting' | 'done' | 'failed',
  startedAtMs: number
): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('smart-m1:exam-create-progress', {
        detail: { stage, attempt: 0, startedAtMs, mode: 'learning_suite_draw' },
      })
    );
  }
}

async function suiteFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getHeaders();
  // Every suite request has a bounded timeout; draws (Sprint30,
  // extra-labs) also emit the shared set-creation progress so their
  // buttons show stage + elapsed instead of spinning silently.
  const isDraw = DRAW_PATHS.some((suffix) => path.endsWith(suffix));
  const startedAtMs = Date.now();
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), isDraw ? 12000 : 15000);
  if (isDraw) dispatchDrawProgress('connecting', startedAtMs);
  const selectingTimer = isDraw
    ? globalThis.setTimeout(() => dispatchDrawProgress('selecting', startedAtMs), 3000)
    : null;
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: 'include',
      signal: controller.signal,
      headers: {
        ...headers,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    if (isDraw) dispatchDrawProgress('failed', startedAtMs);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('เซิร์ฟเวอร์ตอบสนองช้ากว่ากำหนด ชุดยังไม่เริ่ม กรุณากดลองใหม่อีกครั้ง');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
    if (selectingTimer) globalThis.clearTimeout(selectingTimer);
  }
  if (isDraw) dispatchDrawProgress(res.ok ? 'done' : 'failed', startedAtMs);
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      // Session truly expired/revoked: tell the app shell so it goes
      // to the login screen instead of showing "logged in" next to a
      // contradictory login-required error box.
      window.dispatchEvent(new CustomEvent('smart-m1:session-expired'));
    }
    const msg =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error ?? '')
        : '';
    const err = new Error(msg.trim() || `HTTP ${res.status}`) as Error & { status?: number; code?: string; retryDraw?: boolean };
    err.status = res.status;
    if (parsed && typeof parsed === 'object') {
      err.code = String((parsed as { code?: unknown }).code || '');
      err.retryDraw = Boolean((parsed as { retryDraw?: unknown }).retryDraw);
    }
    throw err;
  }
  return parsed as T;
}

export async function fetchMyLearningSuite(): Promise<MyLearningSuiteResponse> {
  return suiteFetch<MyLearningSuiteResponse>('/api/learning-suite/me', { method: 'GET' });
}

export interface FormulaActivitySessionResponse {
  ok: boolean;
  sessionId: string;
  expiresAt: string;
  resumed: boolean;
  flippedCardIds: string[];
}

export interface MentalMathQuestionPublic {
  id: string;
  level: number;
  prompt: string;
  choices: string[];
}

export interface MentalMathActivitySessionResponse {
  ok: boolean;
  sessionId: string;
  level: number;
  resumed: boolean;
  expired: boolean;
  endsAt: string;
  timeLeftSec: number;
  currentQuestion: MentalMathQuestionPublic | null;
  correctCount: number;
  attemptedCount: number;
  streak: number;
  maxStreak: number;
}

export interface MentalMathCheckResponse {
  ok: boolean;
  questionId: string;
  isCorrect: boolean;
  answerText: string;
  trickTh: string;
  prompt: string;
  nextQuestion: MentalMathQuestionPublic | null;
  correctCount: number;
  attemptedCount: number;
  streak: number;
  maxStreak: number;
  timeLeftSec: number;
  duplicate?: boolean;
}

export async function startFormulaActivitySession(): Promise<FormulaActivitySessionResponse> {
  return suiteFetch('/api/learning-suite/activity/start', {
    method: 'POST',
    body: JSON.stringify({ kind: 'formula_cards' }),
  });
}

export async function recordFormulaCardFlip(payload: {
  sessionId: string;
  cardId: string;
}): Promise<{ ok: boolean; flippedCardIds: string[] }> {
  return suiteFetch('/api/learning-suite/activity/flip', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function saveMasteredFlashcards(
  masteredCardIds: string[],
  sessionId: string
): Promise<{
  ok: boolean;
  progress: UserLearningSuiteProgress;
  coinsAwarded: number;
  flippedCardIds: string[];
}> {
  return suiteFetch('/api/learning-suite/flashcards/save', {
    method: 'POST',
    body: JSON.stringify({ masteredCardIds, sessionId }),
  });
}

/** Start or resume (refresh-safe) a server-issued mental-math sprint. */
export async function startMentalMathActivitySession(
  level: number,
  options?: { forceNew?: boolean }
): Promise<MentalMathActivitySessionResponse> {
  return suiteFetch('/api/learning-suite/activity/start', {
    method: 'POST',
    body: JSON.stringify({ kind: 'mental_math', level, forceNew: options?.forceNew === true }),
  });
}

export async function checkMentalMathAnswer(payload: {
  sessionId: string;
  questionId: string;
  selectedIndex: number;
}): Promise<MentalMathCheckResponse> {
  return suiteFetch('/api/learning-suite/activity/check', {
    method: 'POST',
    body: JSON.stringify({ kind: 'mental_math', ...payload }),
  });
}

export async function finishMentalMathSprint(payload: {
  sessionId: string;
}): Promise<{
  ok: boolean;
  progress: UserLearningSuiteProgress;
  coinsAwarded: number;
  alreadyCompleted?: boolean;
  correctCount: number;
  attemptedCount: number;
  maxStreak: number;
  level: number;
}> {
  return suiteFetch('/api/learning-suite/mental-math/finish', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface MistakeFixerCheckResult {
  ok: boolean;
  questionId: string;
  /** The locked first answer for today (Asia/Bangkok), not a later retry. */
  selectedChoiceText: string;
  isCorrect: boolean;
  /** Revealed only after the first answer is locked. */
  correctChoiceText: string;
  explanationTh: string;
  alreadyAnswered: boolean;
}

/**
 * Server judges the answer from the real bank and locks today's first
 * answer. Retrying check/record the same day returns the locked result.
 */
export async function checkMistakeFixerAnswer(
  questionId: string,
  selectedChoiceText: string
): Promise<MistakeFixerCheckResult> {
  return suiteFetch('/api/learning-suite/mistake-fixer/check', {
    method: 'POST',
    body: JSON.stringify({ questionId, selectedChoiceText }),
  });
}

export async function recordMistakeFixerResults(
  results: Array<{ questionId: string; selectedChoiceText: string }>
): Promise<{
  ok: boolean;
  progress: UserLearningSuiteProgress;
  newlyGraduatedCount: number;
  coinsAwarded: number;
  results?: Array<{
    questionId: string;
    selectedChoiceText: string;
    isCorrect: boolean;
    alreadyApplied: boolean;
    graduated: boolean;
  }>;
}> {
  return suiteFetch('/api/learning-suite/mistake-fixer/record', {
    method: 'POST',
    body: JSON.stringify({ results }),
  });
}

export interface ScienceLabActivitySessionResponse {
  ok: boolean;
  sessionId: string;
  labId: ScienceVisualLabId;
  missionCount: number;
  passMinCorrect: number;
  expiresAt: string;
  resumed: boolean;
  missions: Array<Record<string, unknown> & { id: number }>;
  answers: Record<
    string,
    { firstCorrect: boolean; attempts: number; cleared: boolean; state?: Record<string, unknown> }
  >;
}

export async function startScienceLabActivitySession(
  labId: ScienceVisualLabId,
  options?: { forceNew?: boolean }
): Promise<ScienceLabActivitySessionResponse> {
  return suiteFetch('/api/learning-suite/activity/start', {
    method: 'POST',
    body: JSON.stringify({ kind: 'science_lab', labId, forceNew: options?.forceNew === true }),
  });
}

export async function checkScienceLabMission(payload: {
  labId: ScienceVisualLabId;
  sessionId: string;
  missionId: number;
  answer: unknown;
}): Promise<{
  ok: boolean;
  missionId: number;
  isCorrect: boolean;
  firstCorrect: boolean;
  cleared: boolean;
  clearedCount: number;
  correctCount: number;
  totalQuestions: number;
  detail?: Record<string, unknown>;
}> {
  return suiteFetch('/api/learning-suite/activity/check', {
    method: 'POST',
    body: JSON.stringify({ kind: 'science_lab', ...payload }),
  });
}

export async function completeScienceVisualLab(
  labId: ScienceVisualLabId,
  sessionId: string
): Promise<{
  ok: boolean;
  progress: UserLearningSuiteProgress;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  passMinCorrect: number;
  alreadyCompleted?: boolean;
  coinsAwarded: number;
  allLabsBonusAwarded: number;
}> {
  return suiteFetch('/api/learning-suite/science-lab/complete', {
    method: 'POST',
    body: JSON.stringify({ labId, sessionId }),
  });
}

export async function fetchExtraFunLabRecords(): Promise<{
  ok: boolean;
  records: Record<string, ExtraFunLabStageRecord>;
}> {
  return suiteFetch('/api/learning-suite/extra-labs/progress', {
    method: 'GET',
  });
}

export async function saveExtraFunLabStageRecord(payload: {
  stageId: string;
  drawSessionId: string;
}): Promise<{
  ok: boolean;
  score: number;
  total: number;
  alreadySaved?: boolean;
  records: Record<string, ExtraFunLabStageRecord>;
}> {
  return suiteFetch('/api/learning-suite/extra-labs/save', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function drawExtraFunLabQuestions(
  stageId: string,
  count = 8
): Promise<{
  ok: boolean;
  drawSessionId: string;
  drawSessionExpiresAt?: string;
  stageId: string;
  poolTotal: number;
  unseenRemaining: number;
  questions: Question[];
}> {
  return suiteFetch('/api/learning-suite/extra-labs/draw', {
    method: 'POST',
    body: JSON.stringify({ stageId, count }),
  });
}

export async function hydrateMistakeFixerQuestions(
  entries: Array<{ questionId: string; wrongCount: number }>
): Promise<{
  ok: boolean;
  items: MistakeFixerItem[];
}> {
  return suiteFetch('/api/learning-suite/mistake-fixer/hydrate', {
    method: 'POST',
    body: JSON.stringify({ entries }),
  });
}

export interface Sprint30DrawnQuestion extends Question {
  sourceTag?: string;
  trapKeywords?: string[];
}

export async function fetchSprint30Records(): Promise<{
  ok: boolean;
  records: Record<string, Sprint30DayRecord>;
}> {
  return suiteFetch('/api/learning-suite/sprint30/progress', {
    method: 'GET',
  });
}

export async function drawSprint30Questions(day: number): Promise<{
  ok: boolean;
  drawSessionId: string;
  drawSessionExpiresAt?: string;
  day: number;
  poolTotal: number;
  unseenRemaining: number;
  questions: Sprint30DrawnQuestion[];
}> {
  return suiteFetch('/api/learning-suite/sprint30/draw', {
    method: 'POST',
    body: JSON.stringify({ day }),
  });
}

export interface DrawSessionCheckResult {
  ok: boolean;
  questionId: string;
  selectedIndex: number;
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  alreadyAnswered?: boolean;
  reasoningChoiceId?: string;
  reasoningChoiceText?: string;
  reasoningText?: string;
  answeredAt?: string;
  repeatAttempts?: number;
}

/** Reveal the key for one question in a server-issued set, after the first
 *  answer has been recorded server-side. */
export async function checkDrawSessionAnswer(
  drawSessionId: string,
  answer: HomeworkAnswerInput
): Promise<DrawSessionCheckResult> {
  return suiteFetch(
    `/api/learning-suite/draw-sessions/${encodeURIComponent(drawSessionId)}/check`,
    {
      method: 'POST',
      body: JSON.stringify(answer),
    }
  );
}

/** Sprint 30 50/50 lifeline: once per draw session, unanswered questions only. */
export async function useDrawSessionLifeline(
  drawSessionId: string,
  questionId: string
): Promise<{ ok: boolean; questionId: string; eliminatedIndices: number[]; alreadyUsed?: boolean }> {
  return suiteFetch(
    `/api/learning-suite/draw-sessions/${encodeURIComponent(drawSessionId)}/lifeline`,
    {
      method: 'POST',
      body: JSON.stringify({ questionId }),
    }
  );
}

export async function saveSprint30DayRecord(payload: {
  day: number;
  drawSessionId: string;
  elapsedSec: number;
  trapsSpotted: number;
}): Promise<{
  ok: boolean;
  score: number;
  total: number;
  alreadySaved?: boolean;
  record: Sprint30DayRecord;
  records: Record<string, Sprint30DayRecord>;
}> {
  return suiteFetch('/api/learning-suite/sprint30/save', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}


export interface HomeworkLockedAnswer {
  selectedIndex: number;
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  reasoningChoiceId: string;
  reasoningChoiceText: string;
  reasoningText: string;
  answeredAt: string;
  repeatAttempts: number;
}

export interface HomeworkQuestionItem {
  id: string;
  subject: string;
  topic: string;
  gradeLevel?: GradeLevel;
  questionText: string;
  choices: string[];
  illustrationType?: IllustrationType;
  illustrationData?: Record<string, unknown>;
  lockedAnswer?: HomeworkLockedAnswer | null;
}

export interface HomeworkAnswerInput {
  questionId: string;
  selectedIndex: number;
  reasoningChoiceId?: string;
  reasoningChoiceText?: string;
  reasoningText?: string;
}

export interface HomeworkCheckResponse {
  ok: boolean;
  questionId: string;
  isCorrect: boolean;
  attemptNumber: number;
  maxAttempts: number;
  attemptsRemaining: number;
  canRetry: boolean;
  hint?: string;
  correctIndex?: number;
  explanation?: string;
  selectedIndex?: number;
  alreadyAnswered?: boolean;
}

export async function checkStudentAssignmentAnswer(
  assignmentId: string,
  drawSessionId: string,
  answer: HomeworkAnswerInput
): Promise<HomeworkCheckResponse> {
  return suiteFetch(`/api/learning-suite/assignments/${encodeURIComponent(assignmentId)}/check`, {
    method: 'POST',
    body: JSON.stringify({ drawSessionId, ...answer }),
  });
}

export async function fetchStudentAssignmentQuestions(
  assignmentId: string
): Promise<{
  ok: boolean;
  drawSessionId: string;
  drawSessionExpiresAt?: string;
  targetQuestions: number;
  targetGradeLevel?: AssignmentGradeTarget;
  effectiveGradeLevel?: GradeLevel;
  maxAttemptsPerQuestion?: number;
  resumedExistingSet?: boolean;
  alreadySubmitted?: boolean;
  questions: HomeworkQuestionItem[];
}> {
  const path = `/api/learning-suite/assignments/${encodeURIComponent(assignmentId)}/questions`;
  try {
    return await suiteFetch(path, { method: 'GET' });
  } catch (err) {
    const e = err as Error & { retryDraw?: boolean; code?: string };
    if (e.retryDraw || e.code === 'ASSIGNMENT_SET_ALREADY_DRAWN') {
      // Another window drew the persistent set first; resume that same set.
      return suiteFetch(path, { method: 'GET' });
    }
    throw err;
  }
}

export async function submitStudentAssignment(
  assignmentId: string,
  payload: { drawSessionId: string; answers: HomeworkAnswerInput[] }
): Promise<{
  ok: boolean;
  score: number;
  totalQuestions: number;
  accuracyPct: number;
  passed: boolean;
  late?: boolean;
  coinsAwarded: number;
  missedAddedToFixer?: number;
  alreadySubmitted?: boolean;
}> {
  return suiteFetch(`/api/learning-suite/assignments/${encodeURIComponent(assignmentId)}/submit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminFetchAssignments(): Promise<AdminAssignmentsOverviewResponse> {
  return suiteFetch<AdminAssignmentsOverviewResponse>('/api/admin/assignments', {
    method: 'GET',
  });
}

export async function adminCreateAssignment(payload: {
  title: string;
  subject: LearningSubjectFilter;
  topic: string;
  targetGradeLevel: AssignmentGradeTarget;
  maxAttemptsPerQuestion: number;
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  dueAt: string;
  targetStudentIds: string[];
  targetGradeLevels?: string[];
  noteTh: string;
}): Promise<{ ok: boolean; assignment: DailyAssignmentRecord }> {
  return suiteFetch('/api/admin/assignments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminArchiveAssignment(id: string): Promise<{ ok: boolean }> {
  return suiteFetch(`/api/admin/assignments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface AutopilotHomeworkConfig {
  enabled: boolean;
  targetGradeLevels?: string[];
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  maxAttemptsPerQuestion?: number;
  updatedBy: string;
  updatedAt: string;
}

export interface AutopilotHomeworkResponse {
  ok?: boolean;
  config: AutopilotHomeworkConfig;
  todayDateKey: string;
  todayAssignmentId: string;
  todayGenerated: boolean;
  todaySchedule: {
    dayLabel: string;
    subject: LearningSubjectFilter;
    titlePrefix: string;
  };
}

export async function adminFetchAutopilotHomeworkConfig(): Promise<AutopilotHomeworkResponse> {
  return suiteFetch<AutopilotHomeworkResponse>('/api/admin/assignments/autopilot', {
    method: 'GET',
  });
}

export async function adminUpdateAutopilotHomeworkConfig(payload: {
  enabled: boolean;
  targetGradeLevels?: string[];
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  maxAttemptsPerQuestion?: number;
}): Promise<AutopilotHomeworkResponse> {
  return suiteFetch<AutopilotHomeworkResponse>('/api/admin/assignments/autopilot', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

