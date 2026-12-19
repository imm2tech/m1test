import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  DIFFICULTY_ORDER,
  isSecureExamMode,
  normalizeGradeLevel,
  normalizeGradeLevelFilter,
} from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  AdaptiveAnswerUpdate,
  AdaptiveSessionState,
  AdaptiveStepDirection,
  AttemptConfidence,
  Difficulty,
  ExamIntegritySummary,
  ExamModeType,
  ExamSession,
  ProtectedQuestion,
  Question,
  QuestionAttempt,
  RevealedAnswerDetail,
  SessionRegradeRecord,
  SubjectKey,
  UnseenShortfallNotice,
  UnseenShortfallResolution,
} from '../src/types/exam.ts';
import {
  classifyAttemptEvidence,
  gradeRuleBasedAnswer,
  hasStructuredAnswerValue,
  normalizeAllowlistText,
  parseStrictRational,
} from '../src/lib/ruleAnswerGrader.ts';
import type { DbUserRow, UserRole } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getOrComputeAcademicQcReport,
  getProtectedQuestionById,
  getProtectedQuestionsByIds,
  getQuestionBankAggregateStats,
  getStudentSeenQuestionIds,
  listQuestionMetadataIndex,
  pickNextAdaptiveQuestion,
  queryProtectedQuestionsPaginated,
  revalidateProtectedQuestionsAdmin,
  selectQuestionsForExam,
  selectQuestionsWithShortfallAnalysis,
  toSanitizedPublicQuestion,
  updateQuestionQcStatusAdmin,
  upsertProtectedQuestionAdmin,
} from './secureQuestionStore.ts';
import { runAcademicQualityControlAudit } from './academicQcValidator.ts';
import { extractQuestionsFromExamMedia } from './questionImportExtractor.ts';
import {
  executeQuestionWithdrawalAndRegrade,
  listQuestionWithdrawalAudits,
  normalizeRegradePolicyMode,
  parseRegradeHistoryFromIntegrityJson,
  previewQuestionWithdrawal,
  QuestionWithdrawalError,
} from './questionWithdrawalService.ts';
import {
  getMasteryPolicyStateFromDb,
  MasteryPolicyServiceError,
  previewMasteryPolicyUpdate,
  saveMasteryPolicyConfig,
} from './masteryPolicyService.ts';

interface SecureExamRequest extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

interface SecureExamSessionRow {
  id: string;
  owner_user_id: string;
  mode: ExamModeType;
  is_secure_mode: number;
  title: string;
  subject_filter: SubjectKey | 'all';
  question_ids_json: string;
  attempts_json: string;
  current_index: number;
  elapsed_sec: number;
  time_limit_sec: number | null;
  per_question_target_sec: number | null;
  is_paused: number;
  status: 'in_progress' | 'completed';
  score: number;
  total_questions: number;
  accuracy: number;
  avg_time_per_question_sec: number;
  started_at: string;
  updated_at: string;
  completed_at: string | null;
  choice_orders_json?: string | null;
  integrity_json?: string | null;
  adaptive_meta_json?: string | null;
}

const VALID_MODES = new Set<ExamModeType>([
  'practice',
  'learning',
  'speed',
  'daily_pretest',
  'exam',
  'full_mock',
  'weak_point',
  'wrong_book',
  'adaptive',
]);

const VALID_QC_STATUSES = new Set<AcademicQcStatus>([
  'DRAFT',
  'AUTO_VALIDATED',
  'REVIEW_REQUIRED',
  'APPROVED',
  'REJECTED',
  'PUBLISHED',
]);

const FORBIDDEN_TAMPER_FIELDS = [
  'score',
  'accuracy',
  'isCorrect',
  'correctIndex',
  'correctAnswers',
  'status',
  'role',
  'ownerUserId',
];

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function detectClientTamperFields(body: unknown): string[] {
  if (!body || typeof body !== 'object') return [];
  const obj = body as Record<string, unknown>;
  return FORBIDDEN_TAMPER_FIELDS.filter((field) => field in obj && obj[field] !== undefined);
}

function normalizeTextAnswer(val: string): string {
  return val.trim().toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ');
}

type ChoicePermutation = [number, number, number, number];
type ChoiceOrdersMap = Record<string, ChoicePermutation>;

const POSITIONAL_CHOICE_PATTERN =
  /ถูกทุกข้อ|ผิดทุกข้อ|ถูกทั้ง|ข้อ\s*[กขคง]|ทั้ง\s*[กขคง]|all of the above|none of the above|both\s+[ab]/i;

function isSafeToShuffleChoices(q: ProtectedQuestion): boolean {
  if (q.questionType === 'numeric' || q.questionType === 'short_answer') return false;
  if (!Array.isArray(q.choices) || q.choices.length !== 4) return false;
  return !q.choices.some((c) => POSITIONAL_CHOICE_PATTERN.test(c));
}

function generateChoicePermutation(q: ProtectedQuestion, shouldShuffle: boolean): ChoicePermutation {
  const perm: ChoicePermutation = [0, 1, 2, 3];
  if (!shouldShuffle || !isSafeToShuffleChoices(q)) return perm;
  for (let i = perm.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  return perm;
}

function isValidChoicePermutation(val: unknown): val is ChoicePermutation {
  if (!Array.isArray(val) || val.length !== 4) return false;
  const seen = new Set<number>();
  for (const item of val) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 3) return false;
    seen.add(item);
  }
  return seen.size === 4;
}

function parseChoiceOrders(raw: string | null | undefined): ChoiceOrdersMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') return parsed as ChoiceOrdersMap;
  } catch {
    // ignore malformed legacy JSON
  }
  return {};
}

function applyChoicePermutation(q: Question, perm?: ChoicePermutation): Question {
  if (!perm || perm.length !== 4 || q.choices.length !== 4) return q;
  return {
    ...q,
    choices: [
      q.choices[perm[0]],
      q.choices[perm[1]],
      q.choices[perm[2]],
      q.choices[perm[3]],
    ],
  };
}

function getDisplayedCorrectIndex(
  origCorrectIndex: 0 | 1 | 2 | 3,
  perm?: ChoicePermutation
): 0 | 1 | 2 | 3 {
  if (!perm || perm.length !== 4) return origCorrectIndex;
  const idx = perm.indexOf(origCorrectIndex);
  return idx >= 0 && idx <= 3 ? (idx as 0 | 1 | 2 | 3) : origCorrectIndex;
}

function sanitizeStructuredAnswerPayload(
  raw: unknown,
  fallback: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (raw === null) return null;
  if (raw === undefined) return fallback;
  if (typeof raw !== 'object' || Array.isArray(raw)) return fallback;

  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (src.steps && typeof src.steps === 'object' && !Array.isArray(src.steps)) {
    const stepsOut: Record<string, string> = {};
    for (const [k, v] of Object.entries(src.steps as Record<string, unknown>).slice(0, 16)) {
      const cleanKey = sanitizeText(k, 48);
      if (cleanKey && typeof v === 'string') {
        stepsOut[cleanKey] = v.trim().slice(0, 160);
      }
    }
    out.steps = stepsOut;
  }

  if (src.pairs && typeof src.pairs === 'object' && !Array.isArray(src.pairs)) {
    const pairsOut: Record<string, string> = {};
    for (const [k, v] of Object.entries(src.pairs as Record<string, unknown>).slice(0, 16)) {
      const cleanKey = sanitizeText(k, 64);
      if (cleanKey && typeof v === 'string') {
        const cleanVal = v.trim().slice(0, 120);
        if (cleanVal) pairsOut[cleanKey] = cleanVal;
      }
    }
    out.pairs = pairsOut;
  }

  if (Array.isArray(src.order)) {
    out.order = src.order
      .slice(0, 16)
      .map((item) => (typeof item === 'string' ? item.trim().slice(0, 120) : String(item ?? '').trim().slice(0, 120)))
      .filter(Boolean);
  }

  if (typeof src.answerText === 'string') {
    out.answerText = src.answerText.trim().slice(0, 160);
  }

  if (typeof src.reasonId === 'string') {
    out.reasonId = src.reasonId.trim().slice(0, 80);
  }

  return Object.keys(out).length > 0 ? out : null;
}

function createInitialIntegrity(choicesShuffled: boolean): ExamIntegritySummary {
  return {
    choicesShuffled,
    tabSwitchCount: 0,
    copyAttemptCount: 0,
    fullscreenExitCount: 0,
    rapidGuessCount: 0,
    sameChoiceStreakMax: 0,
    guessingFlag: false,
    idleLocked: false,
    violationLocked: false,
    integrityLevel: 'CLEAN',
    notes: [],
  };
}

function parseIntegrityState(
  raw: string | null | undefined,
  choicesShuffledFallback: boolean
): ExamIntegritySummary {
  if (!raw) return createInitialIntegrity(choicesShuffledFallback);
  try {
    const parsed = JSON.parse(raw) as Partial<ExamIntegritySummary>;
    if (parsed && typeof parsed === 'object') {
      return {
        choicesShuffled: Boolean(parsed.choicesShuffled ?? choicesShuffledFallback),
        tabSwitchCount: Math.max(0, Number(parsed.tabSwitchCount) || 0),
        copyAttemptCount: Math.max(0, Number(parsed.copyAttemptCount) || 0),
        fullscreenExitCount: Math.max(0, Number(parsed.fullscreenExitCount) || 0),
        rapidGuessCount: Math.max(0, Number(parsed.rapidGuessCount) || 0),
        sameChoiceStreakMax: Math.max(0, Number(parsed.sameChoiceStreakMax) || 0),
        guessingFlag: Boolean(parsed.guessingFlag),
        idleLocked: Boolean(parsed.idleLocked),
        violationLocked: Boolean(parsed.violationLocked),
        integrityLevel:
          parsed.integrityLevel === 'WARNING' || parsed.integrityLevel === 'NOTICE'
            ? parsed.integrityLevel
            : 'CLEAN',
        notes: Array.isArray(parsed.notes) ? parsed.notes.map(String) : [],
      };
    }
  } catch {
    // ignore
  }
  return createInitialIntegrity(choicesShuffledFallback);
}

function parseShortfallMetaFromIntegrityJson(
  raw: string | null | undefined
): UnseenShortfallNotice | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { __unseenShortfall?: unknown };
    const sf = parsed?.__unseenShortfall;
    if (
      sf &&
      typeof sf === 'object' &&
      typeof (sf as UnseenShortfallNotice).requested === 'number' &&
      typeof (sf as UnseenShortfallNotice).unseenAvailable === 'number' &&
      typeof (sf as UnseenShortfallNotice).repeatedCount === 'number'
    ) {
      return sf as UnseenShortfallNotice;
    }
  } catch {
    // ignore
  }
  return undefined;
}

interface TargetBlueprintMeta {
  targetPassPct?: number;
  targetBlueprintLabel?: string;
}

function parseTargetMetaFromIntegrityJson(
  raw: string | null | undefined
): TargetBlueprintMeta | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { __targetMeta?: unknown };
    const tm = parsed?.__targetMeta as TargetBlueprintMeta | undefined;
    if (tm && typeof tm === 'object') {
      const out: TargetBlueprintMeta = {};
      if (typeof tm.targetPassPct === 'number' && Number.isFinite(tm.targetPassPct)) {
        out.targetPassPct = Math.max(1, Math.min(100, Math.round(tm.targetPassPct)));
      }
      if (typeof tm.targetBlueprintLabel === 'string' && tm.targetBlueprintLabel.trim()) {
        out.targetBlueprintLabel = tm.targetBlueprintLabel.trim().slice(0, 120);
      }
      if (out.targetPassPct !== undefined || out.targetBlueprintLabel !== undefined) {
        return out;
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

function parseAdaptiveState(raw: string | null | undefined): AdaptiveSessionState | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<AdaptiveSessionState>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.targetCount === 'number' &&
      typeof parsed.currentDifficulty === 'string'
    ) {
      return {
        targetCount: Math.max(1, Math.min(120, Math.floor(parsed.targetCount))),
        currentDifficulty: parsed.currentDifficulty as Difficulty,
        startingDifficulty: (parsed.startingDifficulty as Difficulty) || 'NORMAL',
        correctStreak: Math.max(0, Number(parsed.correctStreak) || 0),
        wrongStreak: Math.max(0, Number(parsed.wrongStreak) || 0),
        answeredCount: Math.max(0, Number(parsed.answeredCount) || 0),
        gradeLevel: parsed.gradeLevel,
        subject: parsed.subject,
        subjects: Array.isArray(parsed.subjects) ? parsed.subjects : undefined,
        examTrack: parsed.examTrack,
        lastDirection: parsed.lastDirection ?? 'stay',
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    }
  } catch {
    // ignore
  }
  return undefined;
}

function serializeIntegrityWithMeta(
  integrity: ExamIntegritySummary,
  unseenShortfall?: UnseenShortfallNotice,
  regradeHistory?: SessionRegradeRecord[],
  targetMeta?: TargetBlueprintMeta
): string {
  const hasRegrade = Array.isArray(regradeHistory) && regradeHistory.length > 0;
  const hasTarget = Boolean(
    targetMeta && (targetMeta.targetPassPct !== undefined || targetMeta.targetBlueprintLabel)
  );
  if (!unseenShortfall && !hasRegrade && !hasTarget) {
    return JSON.stringify(integrity);
  }
  return JSON.stringify({
    ...integrity,
    ...(unseenShortfall ? { __unseenShortfall: unseenShortfall } : {}),
    ...(hasRegrade ? { __regradeHistory: regradeHistory } : {}),
    ...(hasTarget ? { __targetMeta: targetMeta } : {}),
  });
}

function computeFinalIntegritySummary(
  base: ExamIntegritySummary,
  questionIds: string[],
  attempts: Record<string, QuestionAttempt>
): ExamIntegritySummary {
  let rapidGuessCount = 0;
  let sameChoiceStreakMax = 0;
  let currentStreak = 0;
  let prevChoice: number | null = null;

  for (const qId of questionIds) {
    const att = attempts[qId];
    if (!att || att.isUnknown || att.skipped) {
      currentStreak = 0;
      prevChoice = null;
      continue;
    }
    const answered =
      att.selectedIndex !== null ||
      Boolean(att.textAnswer && att.textAnswer.trim()) ||
      hasStructuredAnswerValue(att.structuredAnswer);
    if (!answered) {
      currentStreak = 0;
      prevChoice = null;
      continue;
    }
    if (att.selectedIndex !== null && att.timeSpentSec <= 4) {
      rapidGuessCount += 1;
    }
    if (att.selectedIndex !== null) {
      if (att.selectedIndex === prevChoice) {
        currentStreak += 1;
      } else {
        currentStreak = 1;
        prevChoice = att.selectedIndex;
      }
      if (currentStreak > sameChoiceStreakMax) {
        sameChoiceStreakMax = currentStreak;
      }
    } else {
      currentStreak = 0;
      prevChoice = null;
    }
  }

  const totalQuestions = questionIds.length;
  const rapidThreshold = Math.max(3, Math.ceil(totalQuestions * 0.3));
  const guessingFlag =
    rapidGuessCount >= rapidThreshold || (totalQuestions >= 8 && sameChoiceStreakMax >= 6);

  const notes: string[] = [];
  if (base.tabSwitchCount > 0) {
    notes.push(`ตรวจพบการสลับหน้าจอ/ออกจากหน้าสอบ ${base.tabSwitchCount} ครั้ง`);
  }
  if (base.copyAttemptCount > 0) {
    notes.push(`ตรวจพบความพยายามคัดลอกโจทย์/คลิกขวา ${base.copyAttemptCount} ครั้ง`);
  }
  if (base.fullscreenExitCount > 0) {
    notes.push(`ออกจากโหมดเต็มจอระหว่างสอบ ${base.fullscreenExitCount} ครั้ง`);
  }
  if (rapidGuessCount > 0) {
    notes.push(`ตอบเร็ว (ไม่เกิน 4 วินาที/ข้อ) จำนวน ${rapidGuessCount} ข้อ — ต้องยืนยันความเข้าใจเพิ่มเติม`);
  }
  if (totalQuestions >= 8 && sameChoiceStreakMax >= 6) {
    notes.push(`เลือกตัวเลือกตำแหน่งเดิมซ้ำติดกันสูงสุด ${sameChoiceStreakMax} ข้อ — แนะนำทบทวนเพื่อยืนยันความเข้าใจ`);
  }

  if (base.idleLocked) {
    notes.push('ล็อกข้อสอบอัตโนมัติเนื่องจากไม่มีการทำข้อสอบภายใน 5 นาที');
  }
  if (base.violationLocked) {
    notes.push('ล็อกข้อสอบอัตโนมัติเนื่องจากสลับหน้าจอหรือออกจากโหมดเต็มจอครบ 3 ครั้ง (บันทึกเหตุการณ์ ไม่ถือเป็นหลักฐานโกง)');
  }

  const integrityLevel: ExamIntegritySummary['integrityLevel'] =
    base.idleLocked ||
    base.violationLocked ||
    base.tabSwitchCount >= 2 ||
    base.copyAttemptCount >= 2 ||
    guessingFlag
      ? 'WARNING'
      : base.tabSwitchCount >= 1 || base.copyAttemptCount >= 1 || rapidGuessCount >= 2
        ? 'NOTICE'
        : 'CLEAN';

  return {
    ...base,
    rapidGuessCount,
    sameChoiceStreakMax,
    guessingFlag,
    integrityLevel,
    notes,
  };
}

function evaluateSingleAttempt(
  question: ProtectedQuestion,
  attempt: QuestionAttempt,
  perm?: ChoicePermutation
): boolean {
  if (attempt.isUnknown || attempt.skipped) return false;

  // P2-ANSWER: Explicit deterministic zero-eval rule takes highest priority
  if (question.answerCheckRule) {
    const res = gradeRuleBasedAnswer(question.answerCheckRule, {
      selectedIndex: attempt.selectedIndex,
      textAnswer: attempt.textAnswer,
      structuredAnswer: attempt.structuredAnswer,
    });
    return res.isCorrect;
  }

  const qType = question.questionType ?? 'mcq';
  if (qType !== 'mcq') {
    const raw = typeof attempt.textAnswer === 'string' ? attempt.textAnswer.trim() : '';
    if (!raw) return false;
    const accepted =
      question.acceptedAnswers && question.acceptedAnswers.length > 0
        ? question.acceptedAnswers
        : [question.choices[question.correctIndex]];

    if (qType === 'fraction') {
      return gradeRuleBasedAnswer(
        { kind: 'fraction', expected: accepted, allowEquivalent: true, allowDecimal: true },
        { textAnswer: raw }
      ).isCorrect;
    }

    const normRaw = normalizeAllowlistText(raw);
    return accepted.some((acc) => {
      const normAcc = normalizeAllowlistText(acc);
      if (normRaw === normAcc) return true;
      if (qType === 'numeric') {
        const pA = parseStrictRational(raw);
        const pB = parseStrictRational(acc);
        if (pA && pB && Math.abs(pA.value - pB.value) < 1e-6) {
          return true;
        }
      }
      return false;
    });
  }
  const displayedCorrect = getDisplayedCorrectIndex(question.correctIndex, perm);
  return attempt.selectedIndex !== null && attempt.selectedIndex === displayedCorrect;
}

function sanitizeAttemptsForInProgress(
  attempts: Record<string, QuestionAttempt>,
  isSecureMode: boolean
): Record<string, QuestionAttempt> {
  const out: Record<string, QuestionAttempt> = {};
  for (const [qId, att] of Object.entries(attempts)) {
    out[qId] = {
      ...att,
      // In secure modes, NEVER include isCorrect while in progress
      isCorrect: isSecureMode ? null : att.isCorrect,
    };
  }
  return out;
}

/**
 * PHASE 6 SERVER-AUTHORITATIVE TIMING:
 * Computes authoritative elapsed seconds for a session.
 * - While paused (`row.is_paused === 1`), server wall-clock delta is strictly frozen (0).
 * - In secure exam mode (`row.is_secure_mode === 1`), adds real server wall-clock delta since
 *   `row.updated_at` so client clock freezing, throttling, or background-tab sleep cannot cheat or lose time.
 */
function computeAuthoritativeElapsedSec(
  row: SecureExamSessionRow,
  clientElapsedRaw: unknown,
  nowMs = Date.now()
): number {
  const clientElapsed =
    typeof clientElapsedRaw === 'number' && Number.isFinite(clientElapsedRaw)
      ? Math.max(row.elapsed_sec, Math.min(28800, Math.floor(clientElapsedRaw)))
      : row.elapsed_sec;

  let derived = clientElapsed;
  if (row.status === 'in_progress' && row.is_secure_mode === 1 && row.is_paused === 0) {
    const lastMs = Date.parse(row.updated_at);
    if (Number.isFinite(lastMs) && nowMs > lastMs) {
      const wallDeltaSec = Math.min(14400, Math.floor((nowMs - lastMs) / 1000));
      const serverDerived = row.elapsed_sec + wallDeltaSec;
      derived = Math.max(clientElapsed, serverDerived);
    }
  }
  if (row.time_limit_sec !== null && row.time_limit_sec > 0) {
    return Math.min(row.time_limit_sec, derived);
  }
  return Math.min(28800, derived);
}

function computeServerDeadlineIso(row: SecureExamSessionRow): string | null {
  if (row.is_secure_mode !== 1 || row.time_limit_sec === null || row.time_limit_sec <= 0) {
    return null;
  }
  const startMs = Date.parse(row.started_at);
  if (!Number.isFinite(startMs)) return null;
  return new Date(startMs + row.time_limit_sec * 1000).toISOString();
}

function sanitizeConfidence(raw: unknown): AttemptConfidence | null {
  return raw === 'confident' || raw === 'unsure' || raw === 'guess' ? raw : null;
}

function sanitizeHintsUsedCount(raw: unknown, prev = 0): 0 | 1 | 2 | 3 {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : prev;
  const clamped = Math.max(prev, Math.max(0, Math.min(3, n)));
  return clamped as 0 | 1 | 2 | 3;
}

function rowToExamSession(
  row: SecureExamSessionRow,
  revealedAnswers?: Record<string, RevealedAnswerDetail>
): ExamSession {
  const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;
  const isCompleted = row.status === 'completed';
  const choiceOrders = parseChoiceOrders(row.choice_orders_json);
  const integrity = row.integrity_json
    ? parseIntegrityState(row.integrity_json, Boolean(row.is_secure_mode))
    : undefined;
  const unseenShortfall = parseShortfallMetaFromIntegrityJson(row.integrity_json);
  const regradeHistory = parseRegradeHistoryFromIntegrityJson(row.integrity_json);
  const targetMeta = parseTargetMetaFromIntegrityJson(row.integrity_json);
  const adaptiveState = parseAdaptiveState(row.adaptive_meta_json);
  const deadlineAt = computeServerDeadlineIso(row);
  return {
    id: row.id,
    mode: row.mode,
    title: row.title,
    subjectFilter: row.subject_filter,
    questionIds: JSON.parse(row.question_ids_json) as string[],
    attempts: isCompleted
      ? attempts
      : sanitizeAttemptsForInProgress(attempts, Boolean(row.is_secure_mode)),
    currentIndex: row.current_index,
    elapsedSec: row.elapsed_sec,
    timeLimitSec: row.time_limit_sec,
    deadlineAt,
    perQuestionTargetSec: row.per_question_target_sec,
    isPaused: Boolean(row.is_paused),
    status: row.status,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    score: isCompleted ? row.score : 0,
    totalQuestions: row.total_questions,
    accuracy: isCompleted ? row.accuracy : 0,
    avgTimePerQuestionSec: isCompleted ? row.avg_time_per_question_sec : 0,
    serverManaged: true,
    ...(Object.keys(choiceOrders).length > 0 ? { choiceOrders } : {}),
    ...(isCompleted && revealedAnswers ? { revealedAnswers } : {}),
    ...(integrity ? { integrity } : {}),
    ...(unseenShortfall ? { unseenShortfall } : {}),
    ...(regradeHistory.length > 0 ? { regradeHistory } : {}),
    ...(adaptiveState ? { adaptiveState } : {}),
    ...(targetMeta?.targetPassPct !== undefined ? { targetPassPct: targetMeta.targetPassPct } : {}),
    ...(targetMeta?.targetBlueprintLabel ? { targetBlueprintLabel: targetMeta.targetBlueprintLabel } : {}),
  };
}

export interface SecureExamRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  /** Optional override in automated tests to resolve a Firebase principal without live Firestore HTTP */
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

export function createSecureExamRouter(
  db: DatabaseSync,
  options: SecureExamRouterOptions
): Router {
  const router = express.Router();
  ensureProtectedQuestionBankSeeded(db);

  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ??
    ((token: string, opts?: { bypassCache?: boolean }) =>
      resolveFirebaseBearerPrincipal(token, {
        ...opts,
        tokenVerifier: options.googleTokenVerifier,
      }));

  const logAudit = (params: {
    actorUserId?: string | null;
    actorRole?: string | null;
    eventType: string;
    targetId?: string | null;
    status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    ipAddress?: string;
    detail: string;
  }) => {
    try {
      db.prepare(`
        INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        `aud_${crypto.randomUUID()}`,
        new Date().toISOString(),
        params.actorUserId ?? null,
        params.actorRole ?? null,
        params.eventType,
        params.targetId ?? null,
        params.status,
        params.ipAddress ?? 'unknown',
        params.detail.slice(0, 400)
      );
    } catch {
      // ignore audit write errors in read-only edge cases
    }
  };

  /**
   * Unified server-side authentication middleware supporting:
   *  1. Firebase Auth ID Token (Authorization: Bearer <jwt>) -> verified cryptographically + Firestore status/role check
   *  2. SQLite Session Token (Authorization: Bearer <opaque> or HttpOnly cookie) -> verified against hashed sessions + users
   * Rejects unauthenticated (401) and SUSPENDED / non-ACTIVE accounts (403).
   */
  const requireVerifiedUser = (opts: { bypassCache?: boolean } = {}) => {
    return async (req: SecureExamRequest, res: Response, next: NextFunction) => {
      const authHeader = req.headers.authorization;
      let rawToken = '';
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        rawToken = authHeader.slice(7).trim();
      } else {
        const cookies = parseCookies(req.headers.cookie);
        rawToken = cookies[options.sessionCookieName] || '';
      }

      if (!rawToken) {
        return res.status(401).json({ error: 'Authentication required' });
      }

      // Case 1: 3-part JWT => Firebase Auth ID token
      if (rawToken.split('.').length === 3) {
        try {
          const principal = await resolveFirebasePrincipal(rawToken, {
            bypassCache: opts.bypassCache,
          });
          if (principal.status === 'SUSPENDED') {
            logAudit({
              actorUserId: principal.id,
              actorRole: principal.role,
              eventType: 'EXAM_SUSPENDED_BLOCKED',
              status: 'BLOCKED',
              ipAddress: getClientIp(req),
              detail: `Suspended Firebase user blocked on ${req.method} ${req.path}`,
            });
            return res.status(403).json({ error: 'Account has been suspended by an administrator' });
          }
          if (principal.status !== 'ACTIVE') {
            return res.status(403).json({ error: 'Account is not active' });
          }
          req.verifiedPrincipal = principal;
          return next();
        } catch (err) {
          const code = err instanceof Error ? err.message : 'INVALID_TOKEN';
          if (code === 'EMAIL_NOT_VERIFIED') {
            return res.status(403).json({ error: 'Email verification is required' });
          }
          if (code === 'ACCOUNT_NOT_PROVISIONED') {
            return res.status(403).json({ error: 'User profile is not provisioned' });
          }
          return res.status(401).json({ error: 'Invalid or expired authentication token' });
        }
      }

      // Case 2: Opaque session token => SQLite sessions table
      const tokenHash = sha256Hex(rawToken);
      const sessionRow = db
        .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
        .get(tokenHash) as
        | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
        | undefined;

      if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
        return res.status(401).json({ error: 'Invalid or expired session' });
      }

      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(sessionRow.user_id) as unknown as DbUserRow | undefined;

      if (!userRow) {
        return res.status(401).json({ error: 'Account not found' });
      }
      if (userRow.status === 'SUSPENDED') {
        logAudit({
          actorUserId: userRow.id,
          actorRole: userRow.role,
          eventType: 'EXAM_SUSPENDED_BLOCKED',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Suspended user blocked on ${req.method} ${req.path}`,
        });
        return res.status(403).json({ error: 'Account has been suspended by an administrator' });
      }
      if (userRow.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Account is pending administrator approval' });
      }

      req.verifiedPrincipal = {
        id: userRow.id,
        email: userRow.email,
        displayName: userRow.display_name,
        role: userRow.role,
        status: userRow.status,
        authSource: 'sqlite_session',
      };
      return next();
    };
  };

  const requireAdminPrincipal = (req: SecureExamRequest, res: Response, next: NextFunction) => {
    const p = req.verifiedPrincipal;
    if (!p) return res.status(401).json({ error: 'Authentication required' });
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      logAudit({
        actorUserId: p.id,
        actorRole: p.role,
        eventType: 'ADMIN_QUESTION_API_DENIED',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Non-admin role ${p.role} attempted ${req.method} ${req.path}`,
      });
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    return next();
  };

  /* ==================== PHASE 1 & 6: SERVER-ONLY QUESTION BANK ENDPOINTS ==================== */

  // Lightweight metadata index (NO question text bulk dump, NO choices, NO answers, NO explanations)
  router.get('/questions/metadata', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const limit = Number(req.query.limit ?? 1000);
    const offset = Number(req.query.offset ?? 0);
    const stats = getQuestionBankAggregateStats(db);
    const items = listQuestionMetadataIndex(db, { limit, offset });
    res.json({
      stats,
      items,
      serverProtected: true,
    });
  });

  // Paginated Question Bank catalog (max 100/page to prevent unauthorized bulk downloads; zero answer keys for non-admins)
  router.get('/questions/catalog', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const isAdmin = principal.role === 'ADMIN' || principal.role === 'SUPER_ADMIN';
    const page = Number(req.query.page ?? 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    const subject = (typeof req.query.subject === 'string' ? req.query.subject : 'all') as
      | SubjectKey
      | 'all';
    const difficulty = (typeof req.query.difficulty === 'string' ? req.query.difficulty : 'all') as
      | Difficulty
      | 'all';
    const gradeLevel = normalizeGradeLevelFilter(
      typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : undefined
    );
    const qcStatus = (typeof req.query.qcStatus === 'string' ? req.query.qcStatus : 'all') as
      | AcademicQcStatus
      | 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const result = queryProtectedQuestionsPaginated(db, {
      page,
      limit,
      subject,
      difficulty,
      gradeLevel,
      qcStatus: isAdmin ? qcStatus : 'all',
      search,
      includeAnswerKeys: isAdmin,
    });
    const stats = getQuestionBankAggregateStats(db);

    res.json({
      ...result,
      stats,
      includesAnswerKeys: isAdmin,
    });
  });

  // Single-question authorized review (reveals answer ONLY if admin OR student already completed this question & not in an active exam)
  router.get('/questions/:id/review', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const questionId = sanitizeText(req.params.id, 128);
    const question = getProtectedQuestionById(db, questionId);
    if (!question) {
      return res.status(404).json({ error: 'Question not found' });
    }

    const isAdmin = principal.role === 'ADMIN' || principal.role === 'SUPER_ADMIN';
    if (!isAdmin) {
      // Check user's sessions: must NOT be in an active in_progress secure session, AND must have appeared in a completed session
      const userSessions = db
        .prepare('SELECT status, is_secure_mode, question_ids_json FROM secure_exam_sessions WHERE owner_user_id = ?')
        .all(principal.id) as Array<{
        status: 'in_progress' | 'completed';
        is_secure_mode: number;
        question_ids_json: string;
      }>;

      let inActiveExam = false;
      let hasCompleted = false;
      for (const s of userSessions) {
        const ids = JSON.parse(s.question_ids_json) as string[];
        if (!ids.includes(questionId)) continue;
        if (s.status === 'in_progress' && s.is_secure_mode) {
          inActiveExam = true;
        }
        if (s.status === 'completed') {
          hasCompleted = true;
        }
      }

      if (inActiveExam || !hasCompleted) {
        return res.status(403).json({
          error: inActiveExam
            ? 'Answer key is locked while this question is in an active unsubmitted exam'
            : 'Answer key is only available after completing an exam containing this question',
        });
      }
    }

    return res.json({
      questionId: question.id,
      code: question.code,
      question: question.question,
      choices: question.choices,
      correctIndex: question.correctIndex,
      acceptedAnswers: question.acceptedAnswers,
      explanation: question.explanation,
      illustration_type: question.illustration_type,
      illustration_data: question.illustration_data,
      explanation_illustration_data: question.explanation_illustration_data,
    });
  });

  /* ==================== ADMIN QUESTION BANK & PHASE 5 ACADEMIC QC ENDPOINTS ==================== */

  router.get(
    '/questions/admin/list',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const page = Number(req.query.page ?? 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
      const subject = (typeof req.query.subject === 'string' ? req.query.subject : 'all') as
        | SubjectKey
        | 'all';
      const difficulty = (typeof req.query.difficulty === 'string' ? req.query.difficulty : 'all') as
        | Difficulty
        | 'all';
      const gradeLevel = normalizeGradeLevelFilter(
        typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : undefined
      );
      const qcStatus = (typeof req.query.qcStatus === 'string' ? req.query.qcStatus : 'all') as
        | AcademicQcStatus
        | 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';

      const result = queryProtectedQuestionsPaginated(db, {
        page,
        limit,
        subject,
        difficulty,
        gradeLevel,
        qcStatus,
        search,
        includeAnswerKeys: true,
      });
      res.json({
        ...result,
        stats: getQuestionBankAggregateStats(db),
      });
    }
  );

  router.get(
    '/questions/admin/qc-report',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const force = req.query.refresh === 'true';
      const report = getOrComputeAcademicQcReport(db, force);
      res.json({ report });
    }
  );

  router.post(
    '/questions/admin/revalidate',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const questionId =
        typeof req.body?.questionId === 'string' && req.body.questionId.trim()
          ? sanitizeText(req.body.questionId, 128)
          : undefined;
      const result = revalidateProtectedQuestionsAdmin(db, questionId);
      logAudit({
        actorUserId: req.verifiedPrincipal!.id,
        actorRole: req.verifiedPrincipal!.role,
        eventType: 'QUESTION_QC_REVALIDATED',
        targetId: questionId ?? 'ALL_QUESTIONS',
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: questionId
          ? `Revalidated question ${questionId} (status=${result.updatedQuestion?.qcStatus ?? 'unknown'})`
          : `Revalidated all ${result.report.totalQuestions} questions (blocked=${result.report.blockedFromExamCount})`,
      });
      return res.json({
        ok: true,
        report: result.report,
        ...(result.updatedQuestion ? { question: result.updatedQuestion } : {}),
      });
    }
  );

  router.get(
    '/questions/admin/withdrawal-audits',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const questionId =
        typeof req.query.questionId === 'string'
          ? sanitizeText(req.query.questionId, 128)
          : undefined;
      const limit =
        typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const audits = listQuestionWithdrawalAudits(db, { questionId, limit });
      return res.json({ audits });
    }
  );

  router.post(
    '/questions/admin/:id/withdraw-preview',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const id = sanitizeText(req.params.id, 128);
      const policyMode = normalizeRegradePolicyMode(req.body?.policyMode);
      try {
        const preview = previewQuestionWithdrawal(db, { questionId: id, policyMode });
        return res.json({ ok: true, preview });
      } catch (err) {
        if (err instanceof QuestionWithdrawalError) {
          return res.status(err.statusCode).json({ error: err.message, code: err.code });
        }
        return res.status(500).json({ error: 'ไม่สามารถคำนวณผลกระทบการถอนข้อสอบได้' });
      }
    }
  );

  router.post(
    '/questions/admin/:id/withdraw',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const id = sanitizeText(req.params.id, 128);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const confirmed = req.body?.confirmed === true;
      const policyMode = normalizeRegradePolicyMode(req.body?.policyMode);
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string'
          ? sanitizeText(req.body.idempotencyKey, 128)
          : undefined;

      try {
        const result = executeQuestionWithdrawalAndRegrade(db, {
          questionId: id,
          actorUserId: req.verifiedPrincipal!.id,
          actorRole: req.verifiedPrincipal!.role,
          reason,
          confirmed,
          policyMode,
          idempotencyKey,
          ipAddress: getClientIp(req),
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof QuestionWithdrawalError) {
          return res.status(err.statusCode).json({ error: err.message, code: err.code });
        }
        return res.status(500).json({ error: 'ไม่สามารถถอนข้อสอบและปรับคะแนนได้ (ธุรกรรมถูกยกเลิกอย่างปลอดภัย)' });
      }
    }
  );

  // ==================== WP-05: VERSIONED MASTERY POLICY CONFIG ====================
  router.get('/system/mastery-policy', (_req, res) => {
    const state = getMasteryPolicyStateFromDb(db, 1);
    return res.json({
      activePolicy: state.activePolicy,
      defaultPolicy: state.defaultPolicy,
      isDefault: state.isDefault,
      lastUpdatedAt: state.lastUpdatedAt,
    });
  });

  router.get(
    '/admin/mastery-policy',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const limit =
        typeof req.query.limit === 'string' ? Number(req.query.limit) : 30;
      const state = getMasteryPolicyStateFromDb(db, limit);
      return res.json(state);
    }
  );

  router.post(
    '/admin/mastery-policy/preview',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const candidate =
        req.body?.policy && typeof req.body.policy === 'object'
          ? (req.body.policy as Record<string, unknown>)
          : (req.body as Record<string, unknown>);
      const preview = previewMasteryPolicyUpdate(db, candidate);
      return res.json({ ok: preview.valid, preview });
    }
  );

  router.put(
    '/admin/mastery-policy',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const candidate =
        req.body?.policy && typeof req.body.policy === 'object'
          ? (req.body.policy as Record<string, unknown>)
          : {};
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const confirmed = req.body?.confirmed === true;

      try {
        const result = saveMasteryPolicyConfig(db, {
          candidate,
          reason,
          confirmed,
          actorUserId: req.verifiedPrincipal!.id,
          actorRole: req.verifiedPrincipal!.role,
          actorEmail: req.verifiedPrincipal!.email,
          ipAddress: getClientIp(req),
          isResetToDefault: false,
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof MasteryPolicyServiceError) {
          return res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
            ...(err.errors ? { errors: err.errors } : {}),
          });
        }
        return res.status(500).json({ error: 'ไม่สามารถบันทึกนโยบาย Mastery ได้' });
      }
    }
  );

  router.post(
    '/admin/mastery-policy/reset',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const confirmed = req.body?.confirmed === true;

      try {
        const result = saveMasteryPolicyConfig(db, {
          candidate: {},
          reason,
          confirmed,
          actorUserId: req.verifiedPrincipal!.id,
          actorRole: req.verifiedPrincipal!.role,
          actorEmail: req.verifiedPrincipal!.email,
          ipAddress: getClientIp(req),
          isResetToDefault: true,
        });
        return res.json(result);
      } catch (err) {
        if (err instanceof MasteryPolicyServiceError) {
          return res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
            ...(err.errors ? { errors: err.errors } : {}),
          });
        }
        return res.status(500).json({ error: 'ไม่สามารถคืนค่านโยบาย Mastery เป็นค่าเริ่มต้นได้' });
      }
    }
  );

  router.get(
    '/questions/admin/:id',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const id = sanitizeText(req.params.id, 128);
      const question = getProtectedQuestionById(db, id);
      if (!question) return res.status(404).json({ error: 'Question not found' });
      const qcResult = runAcademicQualityControlAudit([question]).results[0];
      return res.json({ question, qcResult });
    }
  );

  router.patch(
    '/questions/admin/:id/qc-status',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const id = sanitizeText(req.params.id, 128);
      const qcStatus = String(req.body?.qcStatus || '').toUpperCase() as AcademicQcStatus;
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      if (!VALID_QC_STATUSES.has(qcStatus)) {
        return res.status(400).json({ error: 'Invalid QC status' });
      }
      const updated = updateQuestionQcStatusAdmin(db, id, qcStatus, note);
      if (!updated) return res.status(404).json({ error: 'Question not found' });
      logAudit({
        actorUserId: req.verifiedPrincipal!.id,
        actorRole: req.verifiedPrincipal!.role,
        eventType: 'QUESTION_QC_STATUS_UPDATED',
        targetId: id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Updated QC status of ${updated.code} to ${qcStatus}`,
      });
      return res.json({ ok: true, question: updated });
    }
  );

  router.post(
    '/questions/admin',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const q = req.body?.question as Partial<ProtectedQuestion> | undefined;
      if (
        !q ||
        !q.code ||
        !q.subject ||
        !q.question ||
        !Array.isArray(q.choices) ||
        q.choices.length !== 4 ||
        typeof q.correctIndex !== 'number' ||
        q.correctIndex < 0 ||
        q.correctIndex > 3 ||
        !q.explanation
      ) {
        return res.status(400).json({ error: 'Invalid question payload' });
      }
      try {
        const saved = upsertProtectedQuestionAdmin(db, {
          ...(q as ProtectedQuestion),
          id: q.id || `q-custom-${Date.now()}`,
          subtopic: q.subtopic || q.topic || '',
          difficulty: q.difficulty || 'NORMAL',
          gradeLevel: normalizeGradeLevel(q.gradeLevel),
          hint: q.hint || '',
          recommendedSeconds: Number(q.recommendedSeconds) || 60,
          active: q.active !== false,
          illustration_type: q.illustration_type || 'none',
          qcStatus: q.qcStatus && VALID_QC_STATUSES.has(q.qcStatus) ? q.qcStatus : 'DRAFT',
        });
        return res.status(201).json({ ok: true, question: saved });
      } catch (err) {
        return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save question' });
      }
    }
  );

  // Admin Bulk Import (CSV / Excel / Google Sheets / JSON / Extracted PDF/Image drafts)
  router.post(
    '/questions/admin/bulk-import',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const rawList = req.body?.questions;
      if (!Array.isArray(rawList) || rawList.length === 0) {
        return res.status(400).json({ error: 'กรุณาส่งรายการข้อสอบอย่างน้อย 1 ข้อ' });
      }
      if (rawList.length > 300) {
        return res.status(400).json({ error: 'นำเข้าได้สูงสุดครั้งละ 300 ข้อ เพื่อป้องกันโหลดเกินกำหนด' });
      }

      const VALID_SUBJECT_SET = new Set<SubjectKey>([
        'math',
        'science',
        'english',
        'thai',
        'social',
        'aptitude',
      ]);
      const VALID_DIFF_SET = new Set<Difficulty>(['BASIC', 'NORMAL', 'HARD', 'EXPERT']);
      const SUBJECT_PREFIX: Record<SubjectKey, string> = {
        math: 'MAT',
        science: 'SCI',
        english: 'ENG',
        thai: 'THA',
        social: 'SOC',
        aptitude: 'APT',
      };

      const rawDefaultQc = String(req.body?.defaultQcStatus || 'REVIEW_REQUIRED').toUpperCase() as AcademicQcStatus;
      const defaultQcStatus: AcademicQcStatus =
        rawDefaultQc === 'APPROVED' || rawDefaultQc === 'DRAFT' || rawDefaultQc === 'REVIEW_REQUIRED'
          ? rawDefaultQc
          : 'REVIEW_REQUIRED';
      const batchSourceTag = sanitizeText(req.body?.sourceTag || 'BULK_IMPORT', 80);

      const imported: ProtectedQuestion[] = [];
      const errors: Array<{ index: number; message: string }> = [];
      const batchStamp = Date.now().toString(36).toUpperCase().slice(-5);

      for (let i = 0; i < rawList.length; i += 1) {
        const item = rawList[i] as Partial<ProtectedQuestion> | null;
        if (!item || typeof item !== 'object') {
          errors.push({ index: i + 1, message: 'รูปแบบรายการไม่ถูกต้อง' });
          continue;
        }
        const subject = String(item.subject || '').trim().toLowerCase() as SubjectKey;
        if (!VALID_SUBJECT_SET.has(subject)) {
          errors.push({ index: i + 1, message: `ไม่รู้จักวิชา "${String(item.subject || '')}"` });
          continue;
        }
        const questionText = String(item.question || '').trim();
        if (questionText.length < 4) {
          errors.push({ index: i + 1, message: 'ข้อความโจทย์สั้นเกินไปหรือว่างเปล่า' });
          continue;
        }
        const rawChoices = Array.isArray(item.choices)
          ? item.choices.map((c) => String(c ?? '').trim())
          : [];
        if (rawChoices.length !== 4 || rawChoices.some((c) => !c)) {
          errors.push({ index: i + 1, message: 'ต้องมีตัวเลือกครบทั้ง 4 ข้อ (ก–ง) และห้ามว่าง' });
          continue;
        }
        const correctIdx = Number(item.correctIndex);
        if (!Number.isInteger(correctIdx) || correctIdx < 0 || correctIdx > 3) {
          errors.push({ index: i + 1, message: 'ตำแหน่งเฉลย (correctIndex) ต้องเป็น 0–3' });
          continue;
        }

        const difficultyRaw = String(item.difficulty || 'NORMAL').trim().toUpperCase() as Difficulty;
        const difficulty: Difficulty = VALID_DIFF_SET.has(difficultyRaw) ? difficultyRaw : 'NORMAL';
        const topic = sanitizeText(item.topic || 'แนวข้อสอบนำเข้า', 120) || 'แนวข้อสอบนำเข้า';
        const subtopic = sanitizeText(item.subtopic || topic, 120) || topic;
        const explanation =
          String(item.explanation || '').trim() ||
          `คำตอบที่ถูกต้องคือตัวเลือกที่ ${correctIdx + 1}: ${rawChoices[correctIdx]}`;
        const hint = sanitizeText(item.hint || '', 240);
        const sourceTag = sanitizeText(item.sourceTag || batchSourceTag, 80);

        const uniqueSuffix = `${batchStamp}-${String(i + 1).padStart(3, '0')}`;
        const code =
          sanitizeText(item.code || `IMP-${SUBJECT_PREFIX[subject]}-${uniqueSuffix}`, 48) ||
          `IMP-${SUBJECT_PREFIX[subject]}-${uniqueSuffix}`;
        const id =
          sanitizeText(item.id || `q-imp-${subject}-${Date.now()}-${i}-${crypto.randomBytes(2).toString('hex')}`, 96);

        try {
          const saved = upsertProtectedQuestionAdmin(db, {
            id,
            code,
            subject,
            topic,
            subtopic,
            difficulty,
            gradeLevel: normalizeGradeLevel(item.gradeLevel ?? req.body?.defaultGradeLevel),
            pool: 'SECURE_EXAM',
            questionType: 'mcq',
            question: questionText.slice(0, 2000),
            choices: [rawChoices[0], rawChoices[1], rawChoices[2], rawChoices[3]],
            correctIndex: correctIdx as 0 | 1 | 2 | 3,
            explanation: explanation.slice(0, 2500),
            hint,
            recommendedSeconds: Math.max(15, Math.min(300, Number(item.recommendedSeconds) || 60)),
            active: item.active !== false,
            illustration_type: 'none',
            qcStatus:
              item.qcStatus && VALID_QC_STATUSES.has(item.qcStatus) ? item.qcStatus : defaultQcStatus,
            sourceTag,
          });
          imported.push(saved);
        } catch (err) {
          errors.push({
            index: i + 1,
            message: err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อสอบนี้ได้',
          });
        }
      }

      logAudit({
        actorUserId: req.verifiedPrincipal!.id,
        actorRole: req.verifiedPrincipal!.role,
        eventType: 'QUESTIONS_BULK_IMPORTED',
        targetId: batchSourceTag,
        status: imported.length > 0 ? 'SUCCESS' : 'FAILURE',
        ipAddress: getClientIp(req),
        detail: `Bulk imported ${imported.length}/${rawList.length} questions (qcStatus=${defaultQcStatus}, source=${batchSourceTag})`,
      });

      return res.status(imported.length > 0 ? 201 : 400).json({
        ok: imported.length > 0,
        importedCount: imported.length,
        skippedCount: errors.length,
        errors,
        imported,
      });
    }
  );

  // Admin PDF / Image Exam Sheet Multimodal Extraction (Server-side Gemini API)
  router.post(
    '/questions/admin/extract-media',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    async (req: SecureExamRequest, res) => {
      try {
        const fileName = sanitizeText(req.body?.fileName || 'exam-sheet', 140);
        const mimeType = sanitizeText(req.body?.mimeType || '', 64);
        const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
        const defaultSubject = (typeof req.body?.defaultSubject === 'string'
          ? req.body.defaultSubject
          : 'auto') as SubjectKey | 'auto';
        const defaultDifficulty = (typeof req.body?.defaultDifficulty === 'string'
          ? req.body.defaultDifficulty
          : 'auto') as Difficulty | 'auto';
        const sourceTag = sanitizeText(req.body?.sourceTag || fileName, 80);

        const drafts = await extractQuestionsFromExamMedia({
          fileName,
          mimeType,
          base64Data,
          defaultSubject,
          defaultDifficulty,
          sourceTag,
        });

        logAudit({
          actorUserId: req.verifiedPrincipal!.id,
          actorRole: req.verifiedPrincipal!.role,
          eventType: 'QUESTIONS_MEDIA_EXTRACTED',
          targetId: fileName,
          status: 'SUCCESS',
          ipAddress: getClientIp(req),
          detail: `Extracted ${drafts.length} draft questions from ${fileName} (${mimeType})`,
        });

        return res.json({
          ok: true,
          fileName,
          model: 'gemini-4-hydrogen',
          count: drafts.length,
          drafts,
        });
      } catch (err) {
        const statusCode =
          typeof (err as { statusCode?: number; status?: number })?.statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : typeof (err as { status?: number })?.status === 'number'
              ? (err as { status: number }).status
              : 500;
        const message = err instanceof Error ? err.message : 'ไม่สามารถถอดข้อสอบจากไฟล์ได้';
        logAudit({
          actorUserId: req.verifiedPrincipal!.id,
          actorRole: req.verifiedPrincipal!.role,
          eventType: 'QUESTIONS_MEDIA_EXTRACTED',
          targetId: sanitizeText(req.body?.fileName || 'exam-sheet', 140),
          status: 'FAILURE',
          ipAddress: getClientIp(req),
          detail: message.slice(0, 220),
        });
        return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
          error: message,
        });
      }
    }
  );

  router.patch(
    '/questions/admin/:id/toggle',
    requireVerifiedUser({ bypassCache: true }),
    requireAdminPrincipal,
    (req: SecureExamRequest, res) => {
      const id = sanitizeText(req.params.id, 128);
      const existing = getProtectedQuestionById(db, id);
      if (!existing) return res.status(404).json({ error: 'Question not found' });
      const nextActive = existing.active ? 0 : 1;
      db.prepare('UPDATE protected_questions SET active = ?, updated_at = ? WHERE id = ?').run(
        nextActive,
        new Date().toISOString(),
        id
      );
      return res.json({ ok: true, id, active: Boolean(nextActive) });
    }
  );

  /* ==================== PHASE 2 & 3: SECURE EXAM SESSION ENDPOINTS ==================== */

  // 1. Create exam session
  router.post(
    '/exam/sessions',
    requireVerifiedUser({ bypassCache: true }),
    (req: SecureExamRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const tampered = detectClientTamperFields(req.body);
      if (tampered.length > 0) {
        logAudit({
          actorUserId: principal.id,
          actorRole: principal.role,
          eventType: 'EXAM_CREATE_TAMPER_REJECTED',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Rejected forbidden client fields on session create: ${tampered.join(', ')}`,
        });
        return res.status(400).json({
          error: `Forbidden client-supplied fields rejected: ${tampered.join(', ')}`,
        });
      }

      const mode = String(req.body?.mode || 'exam') as ExamModeType;
      if (!VALID_MODES.has(mode)) {
        return res.status(400).json({ error: 'Invalid examination mode' });
      }

      const VALID_SUBJECT_KEYS = new Set<SubjectKey>([
        'math',
        'science',
        'english',
        'thai',
        'social',
        'aptitude',
      ]);
      const subject = (typeof req.body?.subject === 'string' ? req.body.subject : 'all') as
        | SubjectKey
        | 'all';
      const subjects: SubjectKey[] | undefined = Array.isArray(req.body?.subjects)
        ? Array.from(
            new Set(
              (req.body.subjects as unknown[])
                .filter((s): s is SubjectKey => typeof s === 'string' && VALID_SUBJECT_KEYS.has(s as SubjectKey))
            )
          )
        : undefined;
      const effectiveSubjects = subjects && subjects.length > 0 ? subjects : undefined;

      const difficulty = (typeof req.body?.difficulty === 'string' ? req.body.difficulty : 'all') as
        | Difficulty
        | 'all';
      const gradeLevel = normalizeGradeLevelFilter(req.body?.gradeLevel);
      const rawTrack = typeof req.body?.examTrack === 'string' ? req.body.examTrack : 'all';
      const examTrack: 'all' | 'pretest' | 'general' | 'gifted' =
        rawTrack === 'pretest' || rawTrack === 'general' || rawTrack === 'gifted'
          ? rawTrack
          : 'all';
      const requestedCount = Number(
        req.body?.count ?? (mode === 'full_mock' ? 100 : mode === 'adaptive' ? 15 : 10)
      );
      const count = Math.max(1, Math.min(120, Number.isFinite(requestedCount) ? Math.floor(requestedCount) : 10));
      const requestedQuestionIds = Array.isArray(req.body?.questionIds)
        ? (req.body.questionIds.filter((x: unknown): x is string => typeof x === 'string'))
        : undefined;
      const clientSeenQuestionIds = Array.isArray(req.body?.seenQuestionIds)
        ? (req.body.seenQuestionIds.filter((x: unknown): x is string => typeof x === 'string'))
        : undefined;
      const rawResolution = req.body?.shortfallResolution;
      const shortfallResolution: UnseenShortfallResolution =
        rawResolution === 'use_unseen_only' || rawResolution === 'include_review_repeats'
          ? rawResolution
          : 'require_confirm';

      const rawSourceTag = typeof req.body?.sourceTag === 'string' ? req.body.sourceTag.trim() : '';
      const sourceTag =
        rawSourceTag.length > 0 && /^[A-Za-z0-9_-]{1,64}$/.test(rawSourceTag)
          ? rawSourceTag
          : undefined;

      const targetMeta: TargetBlueprintMeta | undefined =
        typeof req.body?.targetPassPct === 'number' || typeof req.body?.targetBlueprintLabel === 'string'
          ? {
              ...(typeof req.body?.targetPassPct === 'number' && Number.isFinite(req.body.targetPassPct)
                ? { targetPassPct: Math.max(1, Math.min(100, Math.round(req.body.targetPassPct))) }
                : {}),
              ...(typeof req.body?.targetBlueprintLabel === 'string' && req.body.targetBlueprintLabel.trim()
                ? { targetBlueprintLabel: sanitizeText(req.body.targetBlueprintLabel, 120) }
                : {}),
            }
          : undefined;

      const seenQuestionIds = getStudentSeenQuestionIds(db, principal.id, clientSeenQuestionIds);

      let selected: ProtectedQuestion[] = [];
      let unseenShortfall: UnseenShortfallNotice | undefined;
      let adaptiveMetaJson: string | null = null;
      let sessionTotalQuestions = count;

      if (mode === 'adaptive') {
        const startingDifficulty: Difficulty =
          difficulty !== 'all' && DIFFICULTY_ORDER.includes(difficulty)
            ? difficulty
            : examTrack === 'gifted'
              ? 'HARD'
              : 'NORMAL';
        const firstQ = pickNextAdaptiveQuestion(db, {
          targetDifficulty: startingDifficulty,
          subject,
          subjects: effectiveSubjects,
          gradeLevel,
          excludeIds: new Set<string>(),
          seenQuestionIds,
        });
        if (!firstQ) {
          return res.status(400).json({ error: 'No active questions matched the requested adaptive criteria' });
        }
        selected = [firstQ];
        const initialAdaptiveState: AdaptiveSessionState = {
          targetCount: count,
          currentDifficulty: firstQ.difficulty,
          startingDifficulty: firstQ.difficulty,
          correctStreak: 0,
          wrongStreak: 0,
          answeredCount: 0,
          gradeLevel,
          subject,
          subjects: effectiveSubjects,
          examTrack,
          lastDirection: 'stay',
          history: [],
        };
        adaptiveMetaJson = JSON.stringify(initialAdaptiveState);
        sessionTotalQuestions = count;
      } else {
        const selection = selectQuestionsWithShortfallAnalysis(db, {
          mode,
          subject,
          subjects: effectiveSubjects,
          difficulty,
          gradeLevel,
          examTrack,
          sourceTag,
          count,
          requestedQuestionIds,
          seenQuestionIds,
          shortfallResolution,
        });

        if (selection.status === 'shortfall_confirmation_required' && selection.proposal) {
          const sf = selection.proposal;
          const msg =
            sf.unseenAvailable === 0
              ? `คุณทำข้อสอบใหม่ที่ผ่านเกณฑ์ในเงื่อนไขนี้ครบหมดแล้ว (ข้อใหม่คงเหลือ 0 ข้อ จากคลังที่เปิดใช้ ${sf.totalEligible} ข้อ) กรุณาเลือกทางเลือกก่อนเริ่ม`
              : `ข้อสอบใหม่ที่ผ่านเกณฑ์มีไม่พอตามจำนวนที่ขอ (ขอ ${sf.requested} ข้อ · มีข้อใหม่ ${sf.unseenAvailable} ข้อ) กรุณายืนยันทางเลือกก่อนเริ่ม`;
          return res.status(409).json({
            error: msg,
            code: 'UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED',
            shortfall: sf,
          });
        }

        if (selection.status === 'no_unseen_available' && selection.proposal) {
          return res.status(409).json({
            error: 'ไม่มีข้อสอบใหม่คงเหลือในเงื่อนไขนี้ กรุณาเลือกทบทวนข้อเดิมหรือเปลี่ยนวิชา/ระดับความยาก',
            code: 'NO_UNSEEN_QUESTIONS_AVAILABLE',
            shortfall: selection.proposal,
          });
        }

        selected = selection.selected;
        unseenShortfall = selection.unseenShortfall;
        sessionTotalQuestions = selected.length;
        if (selection.status === 'no_eligible_questions' || selected.length === 0) {
          return res.status(400).json({ error: 'No active questions matched the requested criteria' });
        }
      }

      const secureMode = isSecureExamMode(mode);
      const nowIso = new Date().toISOString();
      const sessionId = `SES-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const title = sanitizeText(req.body?.title || `ชุดข้อสอบ (${mode})`, 160);
      const baseTimeLimitSec =
        typeof req.body?.timeLimitSec === 'number' && req.body.timeLimitSec > 0
          ? Math.min(14400, Math.floor(req.body.timeLimitSec))
          : mode === 'full_mock'
            ? 120 * 60
            : null;
      // Scale time proportionally when user confirms fewer unseen-only questions
      const timeLimitSec =
        baseTimeLimitSec !== null &&
        unseenShortfall?.resolution === 'use_unseen_only' &&
        selected.length < count
          ? Math.max(60, Math.round((baseTimeLimitSec * selected.length) / count))
          : baseTimeLimitSec;
      const perQuestionTargetSec =
        typeof req.body?.perQuestionTargetSec === 'number' && req.body.perQuestionTargetSec > 0
          ? Math.min(600, Math.floor(req.body.perQuestionTargetSec))
          : null;

      const attempts: Record<string, QuestionAttempt> = {};
      for (const q of selected) {
        attempts[q.id] = {
          questionId: q.id,
          selectedIndex: null,
          textAnswer: null,
          isUnknown: false,
          skipped: false,
          isCorrect: null,
          timeSpentSec: 0,
          flagged: false,
          answeredAt: null,
        };
      }

      const questionIds = selected.map((q) => q.id);
      const choiceOrders: ChoiceOrdersMap = {};
      for (const q of selected) {
        choiceOrders[q.id] = generateChoicePermutation(q, secureMode);
      }
      const initialIntegrity = createInitialIntegrity(secureMode);
      const integrityJson = serializeIntegrityWithMeta(
        initialIntegrity,
        unseenShortfall,
        undefined,
        targetMeta
      );

      db.prepare(`
        INSERT INTO secure_exam_sessions (
          id, owner_user_id, mode, is_secure_mode, title, subject_filter,
          question_ids_json, attempts_json, current_index, elapsed_sec,
          time_limit_sec, per_question_target_sec, is_paused, status,
          score, total_questions, accuracy, avg_time_per_question_sec,
          started_at, updated_at, completed_at, choice_orders_json, integrity_json, adaptive_meta_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 0, 'in_progress', 0, ?, 0, 0, ?, ?, NULL, ?, ?, ?)
      `).run(
        sessionId,
        principal.id,
        mode,
        secureMode ? 1 : 0,
        title,
        subject,
        JSON.stringify(questionIds),
        JSON.stringify(attempts),
        timeLimitSec,
        perQuestionTargetSec,
        sessionTotalQuestions,
        nowIso,
        nowIso,
        JSON.stringify(choiceOrders),
        integrityJson,
        adaptiveMetaJson
      );

      const row = db
        .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
        .get(sessionId) as unknown as SecureExamSessionRow;

      // STRICT SANITIZATION: Never include correctIndex, explanation, acceptedAnswers, or explanation diagrams!
      const sanitizedQuestions = selected.map((q) =>
        applyChoicePermutation(
          toSanitizedPublicQuestion(q, { includeHint: !secureMode }),
          choiceOrders[q.id]
        )
      );

      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'SECURE_EXAM_CREATED',
        targetId: sessionId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Started ${mode} session (${sessionTotalQuestions} questions, grade=${gradeLevel}, secure=${secureMode})`,
      });

      return res.status(201).json({
        session: rowToExamSession(row),
        questions: sanitizedQuestions,
      });
    }
  );

  // 1b. Restore an interrupted in-progress session (e.g. after ephemeral server restart) from verified question bank
  router.post(
    '/exam/sessions/restore',
    requireVerifiedUser(),
    (req: SecureExamRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        id?: string;
        mode?: ExamModeType;
        title?: string;
        subjectFilter?: SubjectKey | 'all';
        questionIds?: string[];
        attempts?: Record<
          string,
          {
            selectedIndex?: number | null;
            textAnswer?: string | null;
            isUnknown?: boolean;
            skipped?: boolean;
            flagged?: boolean;
            timeSpentSec?: number;
            answeredAt?: string | null;
          }
        >;
        currentIndex?: number;
        elapsedSec?: number;
        timeLimitSec?: number | null;
        perQuestionTargetSec?: number | null;
        startedAt?: string;
        integrity?: {
          tabSwitchCount?: number;
          copyAttemptCount?: number;
          fullscreenExitCount?: number;
          idleLocked?: boolean;
          violationLocked?: boolean;
        };
        choiceOrders?: Record<string, unknown>;
      };

      const requestedId = sanitizeText(body.id, 128);
      if (requestedId) {
        const existingRow = db
          .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
          .get(requestedId) as unknown as SecureExamSessionRow | undefined;
        if (existingRow) {
          if (existingRow.owner_user_id !== principal.id) {
            return res.status(403).json({ error: 'Cannot restore another user’s exam session' });
          }
          if (existingRow.status === 'completed') {
            return res.status(409).json({
              error: 'ชุดข้อสอบนี้ถูกส่งตรวจเรียบร้อยแล้ว',
              code: 'ALREADY_SUBMITTED',
            });
          }
          const qIds = JSON.parse(existingRow.question_ids_json) as string[];
          const choiceOrders = parseChoiceOrders(existingRow.choice_orders_json);
          const secureExisting = existingRow.is_secure_mode === 1;
          const sanitizedQuestions = qIds
            .map((id) => getProtectedQuestionById(db, id))
            .filter((q): q is ProtectedQuestion => Boolean(q))
            .map((q) =>
              applyChoicePermutation(
                toSanitizedPublicQuestion(q, { includeHint: !secureExisting }),
                choiceOrders[q.id]
              )
            );
          return res.json({
            session: rowToExamSession(existingRow),
            questions: sanitizedQuestions,
          });
        }
      }

      const rawIds = Array.isArray(body.questionIds)
        ? body.questionIds.map((id) => sanitizeText(id, 64)).filter(Boolean)
        : [];
      const selected = rawIds
        .map((id) => getProtectedQuestionById(db, id))
        .filter((q): q is ProtectedQuestion => Boolean(q));

      if (selected.length === 0) {
        return res.status(400).json({ error: 'ไม่พบข้อสอบที่ตรงกับชุดค้างไว้ในคลังเซิร์ฟเวอร์' });
      }

      const mode = VALID_MODES.has(body.mode as ExamModeType)
        ? (body.mode as ExamModeType)
        : 'practice';
      const secureMode = isSecureExamMode(mode);
      const validSubjects = new Set<SubjectKey | 'all'>([
        'all',
        'math',
        'science',
        'english',
        'thai',
        'social',
        'aptitude',
      ]);
      const subject = validSubjects.has(body.subjectFilter as SubjectKey | 'all')
        ? (body.subjectFilter as SubjectKey | 'all')
        : 'all';
      const title = sanitizeText(body.title, 180) || `ชุดข้อสอบกู้คืน (${selected.length} ข้อ)`;
      const timeLimitSec =
        typeof body.timeLimitSec === 'number' && body.timeLimitSec > 0
          ? Math.min(18000, Math.round(body.timeLimitSec))
          : null;
      const perQuestionTargetSec =
        typeof body.perQuestionTargetSec === 'number' && body.perQuestionTargetSec > 0
          ? Math.min(600, Math.round(body.perQuestionTargetSec))
          : null;
      const elapsedSec = Math.max(0, Math.min(86400, Math.round(Number(body.elapsedSec ?? 0))));
      const currentIndex = Math.max(
        0,
        Math.min(selected.length - 1, Math.round(Number(body.currentIndex ?? 0)))
      );

      const sessionId =
        requestedId && /^[a-zA-Z0-9_-]{4,128}$/.test(requestedId)
          ? requestedId
          : `ses-${crypto.randomUUID().slice(0, 12)}`;
      const nowIso = new Date().toISOString();
      const startedAt = sanitizeText(body.startedAt, 64) || nowIso;

      const incomingAttempts = body.attempts ?? {};
      const attempts: Record<string, QuestionAttempt> = {};
      const choiceOrders: ChoiceOrdersMap = {};
      for (const q of selected) {
        const rawAtt = incomingAttempts[q.id];
        const selIdx =
          typeof rawAtt?.selectedIndex === 'number' &&
          rawAtt.selectedIndex >= 0 &&
          rawAtt.selectedIndex <= 3
            ? Math.round(rawAtt.selectedIndex)
            : null;
        const txtAns =
          typeof rawAtt?.textAnswer === 'string' && rawAtt.textAnswer.trim()
            ? rawAtt.textAnswer.trim().slice(0, 120)
            : null;
        attempts[q.id] = {
          questionId: q.id,
          selectedIndex: selIdx,
          textAnswer: txtAns,
          isUnknown: Boolean(rawAtt?.isUnknown) && selIdx === null && !txtAns,
          skipped: Boolean(rawAtt?.skipped) && selIdx === null && !txtAns,
          isCorrect: null, // Server NEVER trusts client correctness
          timeSpentSec: Math.max(0, Math.min(7200, Math.round(Number(rawAtt?.timeSpentSec ?? 0)))),
          flagged: Boolean(rawAtt?.flagged),
          answeredAt:
            selIdx !== null || txtAns || rawAtt?.isUnknown
              ? sanitizeText(rawAtt?.answeredAt, 64) || nowIso
              : null,
        };
        const incomingPerm =
          body.choiceOrders && typeof body.choiceOrders === 'object'
            ? body.choiceOrders[q.id]
            : undefined;
        choiceOrders[q.id] = isValidChoicePermutation(incomingPerm)
          ? ([incomingPerm[0], incomingPerm[1], incomingPerm[2], incomingPerm[3]] as ChoicePermutation)
          : [0, 1, 2, 3];
      }

      const integrity = createInitialIntegrity(
        Object.values(choiceOrders).some((p) => p[0] !== 0 || p[1] !== 1 || p[2] !== 2 || p[3] !== 3)
      );
      integrity.tabSwitchCount = Math.max(0, Math.round(Number(body.integrity?.tabSwitchCount ?? 0)));
      integrity.copyAttemptCount = Math.max(
        0,
        Math.round(Number(body.integrity?.copyAttemptCount ?? 0))
      );
      integrity.fullscreenExitCount = Math.max(
        0,
        Math.round(Number(body.integrity?.fullscreenExitCount ?? 0))
      );
      integrity.idleLocked = Boolean(body.integrity?.idleLocked);
      integrity.violationLocked = Boolean(body.integrity?.violationLocked);

      db.prepare(`
        INSERT OR REPLACE INTO secure_exam_sessions (
          id, owner_user_id, mode, is_secure_mode, title, subject_filter,
          question_ids_json, attempts_json, current_index, elapsed_sec,
          time_limit_sec, per_question_target_sec, is_paused, status,
          score, total_questions, accuracy, avg_time_per_question_sec,
          started_at, updated_at, completed_at, choice_orders_json, integrity_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'in_progress', 0, ?, 0, 0, ?, ?, NULL, ?, ?)
      `).run(
        sessionId,
        principal.id,
        mode,
        secureMode ? 1 : 0,
        title,
        subject,
        JSON.stringify(selected.map((q) => q.id)),
        JSON.stringify(attempts),
        currentIndex,
        elapsedSec,
        timeLimitSec,
        perQuestionTargetSec,
        selected.length,
        startedAt,
        nowIso,
        JSON.stringify(choiceOrders),
        JSON.stringify(integrity)
      );

      const row = db
        .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
        .get(sessionId) as unknown as SecureExamSessionRow;

      const sanitizedQuestions = selected.map((q) =>
        applyChoicePermutation(
          toSanitizedPublicQuestion(q, { includeHint: !secureMode }),
          choiceOrders[q.id]
        )
      );

      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'SECURE_EXAM_RESTORED',
        targetId: sessionId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Restored interrupted ${mode} session (${selected.length} questions)`,
      });

      return res.status(200).json({
        session: rowToExamSession(row),
        questions: sanitizedQuestions,
      });
    }
  );

  // 2. List caller's own exam sessions (resumable + completed)
  router.get('/exam/sessions', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const rows = db
      .prepare(
        'SELECT * FROM secure_exam_sessions WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 100'
      )
      .all(principal.id) as unknown as SecureExamSessionRow[];

    const activeSessions: ExamSession[] = [];
    const completedSessions: ExamSession[] = [];
    for (const row of rows) {
      const s = rowToExamSession(row);
      if (row.status === 'in_progress') activeSessions.push(s);
      else completedSessions.push(s);
    }
    res.json({ activeSessions, completedSessions });
  });

  // 3. Retrieve authorized exam session & questions (for Resume or Review)
  router.get('/exam/sessions/:id', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as unknown as SecureExamSessionRow | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Exam session not found' });
    }
    const isAdmin = principal.role === 'ADMIN' || principal.role === 'SUPER_ADMIN';
    if (row.owner_user_id !== principal.id && !isAdmin) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'EXAM_CROSS_USER_BLOCKED',
        targetId: sessionId,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Cross-user read attempt on session ${sessionId}`,
      });
      return res.status(403).json({ error: 'Cross-user exam session access is strictly forbidden' });
    }

    const questionIds = JSON.parse(row.question_ids_json) as string[];
    const choiceOrders = parseChoiceOrders(row.choice_orders_json);
    const qMap = getProtectedQuestionsByIds(db, questionIds);
    const isSecure = Boolean(row.is_secure_mode);
    const isCompleted = row.status === 'completed';

    const questions = questionIds
      .map((id) => qMap.get(id))
      .filter((q): q is ProtectedQuestion => Boolean(q))
      .map((q) =>
        applyChoicePermutation(
          toSanitizedPublicQuestion(q, { includeHint: !isSecure || isCompleted }),
          choiceOrders[q.id]
        )
      );

    let revealedAnswers: Record<string, RevealedAnswerDetail> | undefined;
    if (isCompleted) {
      const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;
      revealedAnswers = {};
      for (const qId of questionIds) {
        const q = qMap.get(qId);
        const att = attempts[qId];
        if (!q || !att) continue;
        revealedAnswers[qId] = {
          questionId: q.id,
          isCorrect: Boolean(att.isCorrect),
          correctIndex: getDisplayedCorrectIndex(q.correctIndex, choiceOrders[qId]),
          acceptedAnswers: q.acceptedAnswers,
          explanation: q.explanation,
          explanation_illustration_data: q.explanation_illustration_data,
        };
      }
    }

    // Phase 6: Synchronize authoritative server wall-clock elapsed time on resume in secure exam mode
    let effectiveRow = row;
    if (!isCompleted && isSecure && row.is_paused === 0) {
      const authElapsed = computeAuthoritativeElapsedSec(row, row.elapsed_sec);
      if (authElapsed > row.elapsed_sec) {
        const nowIso = new Date().toISOString();
        db.prepare('UPDATE secure_exam_sessions SET elapsed_sec = ?, updated_at = ? WHERE id = ?').run(
          authElapsed,
          nowIso,
          sessionId
        );
        effectiveRow = { ...row, elapsed_sec: authElapsed, updated_at: nowIso };
      }
    }

    return res.json({
      session: rowToExamSession(effectiveRow, revealedAnswers),
      questions,
    });
  });

  // 4. Save answer (supports MCQ + Numeric/Short-Answer; rejects client score tampering; reveals ONLY in Practice/Learning after answering)
  router.post('/exam/sessions/:id/answer', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const tampered = detectClientTamperFields(req.body);
    if (tampered.length > 0) {
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'EXAM_ANSWER_TAMPER_REJECTED',
        targetId: req.params.id,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Rejected forbidden fields on answer save: ${tampered.join(', ')}`,
      });
      return res.status(400).json({
        error: `Client-submitted scoring/status fields are forbidden: ${tampered.join(', ')}`,
      });
    }

    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as unknown as SecureExamSessionRow | undefined;

    if (!row) return res.status(404).json({ error: 'Exam session not found' });
    if (row.owner_user_id !== principal.id) {
      return res.status(403).json({ error: 'Cross-user exam mutation is strictly forbidden' });
    }
    if (row.status === 'completed') {
      return res.status(409).json({
        error: 'Exam session has already been submitted and locked',
        code: 'SESSION_ALREADY_COMPLETED',
      });
    }

    // P2-TIME: Server-authoritative deadline enforcement for timed secure exams (refresh/clock edits cannot extend)
    const serverDeadlineIso = computeServerDeadlineIso(row);
    if (serverDeadlineIso && Date.now() > Date.parse(serverDeadlineIso) + 2000) {
      return res.status(409).json({
        error: 'หมดเวลาการทำข้อสอบตามเวลาเซิร์ฟเวอร์แล้ว กรุณากดส่งตรวจคำตอบ',
        code: 'EXAM_DEADLINE_EXCEEDED',
        deadlineAt: serverDeadlineIso,
      });
    }

    const questionId = sanitizeText(req.body?.questionId, 128);
    const questionIds = JSON.parse(row.question_ids_json) as string[];
    if (!questionIds.includes(questionId)) {
      return res.status(400).json({ error: 'Question does not belong to this exam session' });
    }

    const question = getProtectedQuestionById(db, questionId);
    if (!question) return res.status(404).json({ error: 'Question not found' });

    const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;
    const prevAttempt = attempts[questionId] ?? {
      questionId,
      selectedIndex: null,
      textAnswer: null,
      structuredAnswer: null,
      isUnknown: false,
      skipped: false,
      isCorrect: null,
      timeSpentSec: 0,
      flagged: false,
      answeredAt: null,
      assistanceTracked: true,
      hintsUsedCount: 0,
      hintEvents: [],
      revealEvents: [],
    };

    const rawSel = req.body?.selectedIndex;
    const selectedIndex =
      rawSel === null || rawSel === undefined
        ? null
        : Number.isInteger(rawSel) && rawSel >= 0 && rawSel <= 3
          ? (rawSel as number)
          : null;
    const textAnswer =
      typeof req.body?.textAnswer === 'string' ? req.body.textAnswer.trim().slice(0, 160) : null;
    const structuredAnswer = sanitizeStructuredAnswerPayload(
      req.body?.structuredAnswer,
      prevAttempt.structuredAnswer ?? null
    );
    const confidence =
      req.body?.confidence !== undefined
        ? sanitizeConfidence(req.body.confidence)
        : (prevAttempt.confidence ?? null);
    const isSecure = Boolean(row.is_secure_mode);
    const hintsUsedCount = isSecure
      ? 0
      : sanitizeHintsUsedCount(req.body?.hintsUsedCount, prevAttempt.hintsUsedCount ?? 0);
    const incomingHintEvents = Array.isArray(req.body?.hintEvents)
      ? (req.body.hintEvents as Array<{ step?: unknown; at?: unknown }>)
          .filter(
            (ev) =>
              (ev.step === 1 || ev.step === 2 || ev.step === 3) &&
              typeof ev.at === 'string'
          )
          .slice(0, 6)
          .map((ev) => ({ step: ev.step as 1 | 2 | 3, at: String(ev.at) }))
      : prevAttempt.hintEvents ?? [];
    const timeSpentSec =
      typeof req.body?.timeSpentSec === 'number' && Number.isFinite(req.body.timeSpentSec)
        ? Math.max(prevAttempt.timeSpentSec, Math.min(7200, Math.floor(req.body.timeSpentSec)))
        : prevAttempt.timeSpentSec;
    const elapsedSec = computeAuthoritativeElapsedSec(row, req.body?.elapsedSec);
    const currentIndex =
      typeof req.body?.currentIndex === 'number' && Number.isInteger(req.body.currentIndex)
        ? Math.max(0, Math.min(questionIds.length - 1, req.body.currentIndex))
        : row.current_index;

    const nowIso = new Date().toISOString();
    const hasAnswer =
      selectedIndex !== null ||
      (textAnswer !== null && textAnswer.length > 0) ||
      hasStructuredAnswerValue(structuredAnswer);
    const prevHadReveal =
      Boolean(prevAttempt.firstAttempt) || (prevAttempt.revealEvents?.length ?? 0) > 0;

    const nextAttempt: QuestionAttempt = {
      ...prevAttempt,
      selectedIndex,
      textAnswer,
      structuredAnswer,
      confidence,
      assistanceTracked: true,
      hintsUsedCount,
      hintEvents: incomingHintEvents,
      isUnknown: false,
      skipped: false,
      isCorrect: null,
      timeSpentSec,
      answeredAt: hasAnswer ? nowIso : null,
      ...(prevHadReveal && !isSecure
        ? {
            isRetryAfterReveal: true,
            retryCount: (prevAttempt.retryCount ?? 0) + 1,
          }
        : {}),
    };

    const choiceOrders = parseChoiceOrders(row.choice_orders_json);
    let revealed: RevealedAnswerDetail | null = null;

    // Practice / Learning / Weak / Wrong / Adaptive may reveal answer ONLY AFTER submitting an answer
    if (!isSecure && hasAnswer && req.body?.reveal !== false) {
      const perm = choiceOrders[questionId];
      const isCorrect = evaluateSingleAttempt(question, nextAttempt, perm);
      nextAttempt.isCorrect = isCorrect;

      // P2-ATTEMPT: Preserve immutable firstAttempt snapshot on first Practice reveal
      if (!prevAttempt.firstAttempt) {
        nextAttempt.firstAttempt = {
          selectedIndex,
          textAnswer,
          structuredAnswer,
          isCorrect,
          confidence,
          hintsUsedCount,
          recordedAt: nowIso,
        };
      }
      const evClass = classifyAttemptEvidence(nextAttempt, {
        isCorrectOverride: isCorrect,
        isTextInput: (question.questionType ?? 'mcq') !== 'mcq',
      });
      nextAttempt.evidenceStatus = evClass.evidenceStatus;
      nextAttempt.needsVerification = evClass.needsVerification;

      const prevReveals = Array.isArray(prevAttempt.revealEvents) ? prevAttempt.revealEvents : [];
      nextAttempt.revealEvents = [
        ...prevReveals.slice(-9),
        { kind: prevHadReveal ? 'retry_check' : 'explanation', at: nowIso },
      ];

      revealed = {
        questionId: question.id,
        isCorrect,
        correctIndex: getDisplayedCorrectIndex(question.correctIndex, perm),
        acceptedAnswers: question.acceptedAnswers,
        explanation: question.explanation,
        explanation_illustration_data: question.explanation_illustration_data,
      };
    }

    attempts[questionId] = nextAttempt;

    // V3.3.0 Adaptive Exam Engine: step difficulty up/down on first reveal & append next unseen question
    let nextQuestionPayload: Question | undefined;
    let adaptiveStateOut: AdaptiveSessionState | undefined;
    let adaptiveUpdateOut: AdaptiveAnswerUpdate | undefined;
    let nextAdaptiveMetaJson: string | null = row.adaptive_meta_json ?? null;

    if (row.mode === 'adaptive' && revealed && !prevHadReveal) {
      const existingAdaptive = parseAdaptiveState(row.adaptive_meta_json);
      if (existingAdaptive && !existingAdaptive.history.some((h) => h.questionId === questionId)) {
        const previousDifficulty = existingAdaptive.currentDifficulty;
        const prevIdx = Math.max(0, DIFFICULTY_ORDER.indexOf(previousDifficulty));
        let nextDifficulty: Difficulty = previousDifficulty;
        let direction: AdaptiveStepDirection = 'stay';
        let correctStreak = existingAdaptive.correctStreak;
        let wrongStreak = existingAdaptive.wrongStreak;

        if (revealed.isCorrect) {
          correctStreak += 1;
          wrongStreak = 0;
          if (correctStreak >= 2) {
            if (prevIdx < DIFFICULTY_ORDER.length - 1) {
              nextDifficulty = DIFFICULTY_ORDER[prevIdx + 1];
              direction = 'up';
            }
            correctStreak = 0;
          }
        } else {
          wrongStreak += 1;
          correctStreak = 0;
          if (wrongStreak >= 2) {
            if (prevIdx > 0) {
              nextDifficulty = DIFFICULTY_ORDER[prevIdx - 1];
              direction = 'down';
            }
            wrongStreak = 0;
          }
        }

        const answeredCount = existingAdaptive.answeredCount + 1;
        const nextHistory = [
          ...existingAdaptive.history,
          {
            questionId,
            difficulty: question.difficulty,
            isCorrect: revealed.isCorrect,
            nextDifficulty,
            direction,
          },
        ];

        // Dynamically pick and append the next unseen adaptive question if target not yet reached
        if (questionIds.length < existingAdaptive.targetCount) {
          const seenIds = getStudentSeenQuestionIds(db, principal.id);
          const excludeIds = new Set(questionIds);
          const nextQ = pickNextAdaptiveQuestion(db, {
            targetDifficulty: nextDifficulty,
            subject: existingAdaptive.subject ?? 'all',
            subjects: existingAdaptive.subjects,
            gradeLevel: existingAdaptive.gradeLevel ?? 'all',
            excludeIds,
            seenQuestionIds: seenIds,
          });
          if (nextQ) {
            questionIds.push(nextQ.id);
            attempts[nextQ.id] = {
              questionId: nextQ.id,
              selectedIndex: null,
              textAnswer: null,
              isUnknown: false,
              skipped: false,
              isCorrect: null,
              timeSpentSec: 0,
              flagged: false,
              answeredAt: null,
            };
            const nextPerm = generateChoicePermutation(nextQ, false);
            choiceOrders[nextQ.id] = nextPerm;
            nextQuestionPayload = applyChoicePermutation(
              toSanitizedPublicQuestion(nextQ, { includeHint: true }),
              nextPerm
            );
          }
        }

        adaptiveStateOut = {
          ...existingAdaptive,
          currentDifficulty: nextDifficulty,
          correctStreak,
          wrongStreak,
          answeredCount,
          lastDirection: direction,
          history: nextHistory,
        };
        nextAdaptiveMetaJson = JSON.stringify(adaptiveStateOut);
        adaptiveUpdateOut = {
          previousDifficulty,
          currentDifficulty: nextDifficulty,
          direction,
          correctStreak,
          wrongStreak,
          answeredCount,
          targetCount: existingAdaptive.targetCount,
          completedTarget: answeredCount >= existingAdaptive.targetCount,
        };
      }
    }

    db.prepare(`
      UPDATE secure_exam_sessions
      SET question_ids_json = ?, attempts_json = ?, choice_orders_json = ?, current_index = ?, elapsed_sec = ?, adaptive_meta_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify(questionIds),
      JSON.stringify(attempts),
      JSON.stringify(choiceOrders),
      currentIndex,
      elapsedSec,
      nextAdaptiveMetaJson,
      nowIso,
      sessionId
    );

    return res.json({
      ok: true,
      attempt: nextAttempt,
      updatedAt: nowIso,
      ...(revealed ? { revealed } : {}),
      ...(nextQuestionPayload ? { nextQuestion: nextQuestionPayload } : {}),
      ...(adaptiveStateOut ? { adaptiveState: adaptiveStateOut } : {}),
      ...(adaptiveUpdateOut ? { adaptiveUpdate: adaptiveUpdateOut } : {}),
    });
  });

  // 5. Skip question
  router.post('/exam/sessions/:id/skip', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as unknown as SecureExamSessionRow | undefined;

    if (!row) return res.status(404).json({ error: 'Exam session not found' });
    if (row.owner_user_id !== principal.id) {
      return res.status(403).json({ error: 'Cross-user exam mutation is strictly forbidden' });
    }
    if (row.status === 'completed') {
      return res.status(409).json({
        error: 'Exam session has already been submitted',
        code: 'SESSION_ALREADY_COMPLETED',
      });
    }

    const questionId = sanitizeText(req.body?.questionId, 128);
    const questionIds = JSON.parse(row.question_ids_json) as string[];
    if (!questionIds.includes(questionId)) {
      return res.status(400).json({ error: 'Question does not belong to this exam session' });
    }

    const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;
    const prev = attempts[questionId];
    const timeSpentSec =
      typeof req.body?.timeSpentSec === 'number' && Number.isFinite(req.body.timeSpentSec)
        ? Math.max(prev?.timeSpentSec ?? 0, Math.min(7200, Math.floor(req.body.timeSpentSec)))
        : prev?.timeSpentSec ?? 0;
    const elapsedSec = computeAuthoritativeElapsedSec(row, req.body?.elapsedSec);

    const nextIndex = Math.min(questionIds.length - 1, (row.current_index ?? 0) + 1);
    attempts[questionId] = {
      ...(prev ?? {
        questionId,
        selectedIndex: null,
        textAnswer: null,
        isUnknown: false,
        skipped: true,
        isCorrect: null,
        timeSpentSec,
        flagged: false,
        answeredAt: null,
      }),
      selectedIndex: null,
      textAnswer: null,
      structuredAnswer: null,
      isUnknown: false,
      skipped: true,
      isCorrect: null,
      timeSpentSec,
      answeredAt: null,
    };

    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE secure_exam_sessions
      SET attempts_json = ?, current_index = ?, elapsed_sec = ?, updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(attempts), nextIndex, elapsedSec, nowIso, sessionId);

    return res.json({ ok: true, attempt: attempts[questionId], currentIndex: nextIndex });
  });

  // 6. Mark Unknown Answer ("ไม่ทราบคำตอบ")
  router.post('/exam/sessions/:id/unknown', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as unknown as SecureExamSessionRow | undefined;

    if (!row) return res.status(404).json({ error: 'Exam session not found' });
    if (row.owner_user_id !== principal.id) {
      return res.status(403).json({ error: 'Cross-user exam mutation is strictly forbidden' });
    }
    if (row.status === 'completed') {
      return res.status(409).json({
        error: 'Exam session has already been submitted',
        code: 'SESSION_ALREADY_COMPLETED',
      });
    }

    const questionId = sanitizeText(req.body?.questionId, 128);
    const questionIds = JSON.parse(row.question_ids_json) as string[];
    if (!questionIds.includes(questionId)) {
      return res.status(400).json({ error: 'Question does not belong to this exam session' });
    }

    const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;
    const prev = attempts[questionId];
    const timeSpentSec =
      typeof req.body?.timeSpentSec === 'number' && Number.isFinite(req.body.timeSpentSec)
        ? Math.max(prev?.timeSpentSec ?? 0, Math.min(7200, Math.floor(req.body.timeSpentSec)))
        : prev?.timeSpentSec ?? 0;
    const elapsedSec = computeAuthoritativeElapsedSec(row, req.body?.elapsedSec);

    const nowIso = new Date().toISOString();
    attempts[questionId] = {
      ...(prev ?? {
        questionId,
        selectedIndex: null,
        textAnswer: null,
        isUnknown: true,
        skipped: false,
        isCorrect: null,
        timeSpentSec,
        flagged: false,
        answeredAt: null,
      }),
      selectedIndex: null,
      textAnswer: null,
      structuredAnswer: null,
      isUnknown: true,
      skipped: false,
      isCorrect: null,
      timeSpentSec,
      answeredAt: nowIso,
    };

    db.prepare(`
      UPDATE secure_exam_sessions
      SET attempts_json = ?, elapsed_sec = ?, updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(attempts), elapsedSec, nowIso, sessionId);

    return res.json({ ok: true, attempt: attempts[questionId] });
  });

  // 7. Save elapsed time, current index, pause state, and question flag (Resume support)
  router.patch('/exam/sessions/:id/progress', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const tampered = detectClientTamperFields(req.body);
    if (tampered.length > 0) {
      return res.status(400).json({
        error: `Forbidden client fields on progress update: ${tampered.join(', ')}`,
      });
    }

    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as unknown as SecureExamSessionRow | undefined;

    if (!row) return res.status(404).json({ error: 'Exam session not found' });
    if (row.owner_user_id !== principal.id) {
      return res.status(403).json({ error: 'Cross-user exam mutation is strictly forbidden' });
    }
    if (row.status === 'completed') {
      return res.status(409).json({
        error: 'Exam session has already been submitted',
        code: 'SESSION_ALREADY_COMPLETED',
      });
    }

    const questionIds = JSON.parse(row.question_ids_json) as string[];
    const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;

    if (req.body?.questionTimes && typeof req.body.questionTimes === 'object') {
      for (const [qId, sec] of Object.entries(req.body.questionTimes as Record<string, unknown>)) {
        if (attempts[qId] && typeof sec === 'number' && Number.isFinite(sec)) {
          attempts[qId].timeSpentSec = Math.max(
            attempts[qId].timeSpentSec,
            Math.min(7200, Math.floor(sec))
          );
        }
      }
    }
    if (typeof req.body?.flagQuestionId === 'string' && attempts[req.body.flagQuestionId]) {
      attempts[req.body.flagQuestionId].flagged = Boolean(req.body.flagged);
    }

    const elapsedSec = computeAuthoritativeElapsedSec(row, req.body?.elapsedSec);
    const currentIndex =
      typeof req.body?.currentIndex === 'number' && Number.isInteger(req.body.currentIndex)
        ? Math.max(0, Math.min(questionIds.length - 1, req.body.currentIndex))
        : row.current_index;
    // Strict Exam Mode: disallow pausing on server in secure exam sessions
    const isPaused =
      row.is_secure_mode === 1
        ? 0
        : typeof req.body?.isPaused === 'boolean'
          ? req.body.isPaused
            ? 1
            : 0
          : row.is_paused;

    // Anti-cheat integrity telemetry (strictly monotonic increments on server)
    const integrity = parseIntegrityState(row.integrity_json, Boolean(row.is_secure_mode));
    const evtType = req.body?.integrityEvent?.type;
    if (evtType === 'tab_switch') {
      integrity.tabSwitchCount += 1;
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'EXAM_INTEGRITY_TAB_SWITCH',
        targetId: sessionId,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Detected tab/window switch #${integrity.tabSwitchCount} during exam ${sessionId}`,
      });
    } else if (evtType === 'copy_attempt') {
      integrity.copyAttemptCount += 1;
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'EXAM_INTEGRITY_COPY_BLOCKED',
        targetId: sessionId,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Blocked copy/contextmenu attempt #${integrity.copyAttemptCount} during exam ${sessionId}`,
      });
    } else if (evtType === 'fullscreen_exit') {
      integrity.fullscreenExitCount += 1;
    } else if (evtType === 'idle_lock') {
      integrity.idleLocked = true;
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'EXAM_IDLE_LOCKED',
        targetId: sessionId,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Exam ${sessionId} automatically locked after 5 minutes of inactivity`,
      });
    } else if (evtType === 'violation_lock') {
      integrity.violationLocked = true;
      logAudit({
        actorUserId: principal.id,
        actorRole: principal.role,
        eventType: 'EXAM_VIOLATION_LOCKED',
        targetId: sessionId,
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Exam ${sessionId} automatically locked after 3 tab-switch/fullscreen-exit violations`,
      });
    }

    if (req.body?.integrityCounts && typeof req.body.integrityCounts === 'object') {
      const c = req.body.integrityCounts as Record<string, unknown>;
      if (typeof c.tabSwitchCount === 'number' && Number.isFinite(c.tabSwitchCount)) {
        integrity.tabSwitchCount = Math.max(
          integrity.tabSwitchCount,
          Math.min(500, Math.floor(c.tabSwitchCount))
        );
      }
      if (typeof c.copyAttemptCount === 'number' && Number.isFinite(c.copyAttemptCount)) {
        integrity.copyAttemptCount = Math.max(
          integrity.copyAttemptCount,
          Math.min(500, Math.floor(c.copyAttemptCount))
        );
      }
      if (typeof c.fullscreenExitCount === 'number' && Number.isFinite(c.fullscreenExitCount)) {
        integrity.fullscreenExitCount = Math.max(
          integrity.fullscreenExitCount,
          Math.min(500, Math.floor(c.fullscreenExitCount))
        );
      }
      if (c.idleLocked === true) {
        integrity.idleLocked = true;
      }
      if (c.violationLocked === true) {
        integrity.violationLocked = true;
      }
    }

    const nowIso = new Date().toISOString();

    const preservedShortfall = parseShortfallMetaFromIntegrityJson(row.integrity_json);
    const preservedRegradeHistory = parseRegradeHistoryFromIntegrityJson(row.integrity_json);
    const preservedTargetMeta = parseTargetMetaFromIntegrityJson(row.integrity_json);

    db.prepare(`
      UPDATE secure_exam_sessions
      SET attempts_json = ?, current_index = ?, elapsed_sec = ?, is_paused = ?, integrity_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify(attempts),
      currentIndex,
      elapsedSec,
      isPaused,
      serializeIntegrityWithMeta(integrity, preservedShortfall, preservedRegradeHistory, preservedTargetMeta),
      nowIso,
      sessionId
    );

    return res.json({ ok: true, elapsedSec, currentIndex, isPaused: Boolean(isPaused), updatedAt: nowIso });
  });

  // 8. Authoritative Submit & Server-Side Grading (rejects duplicate submissions & client score tampering!)
  router.post(
    '/exam/sessions/:id/submit',
    requireVerifiedUser({ bypassCache: true }),
    (req: SecureExamRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const sessionId = sanitizeText(req.params.id, 128);

      // T05: Explicitly reject client score/correctness/status tampering attempts
      const tampered = detectClientTamperFields(req.body);
      if (tampered.length > 0) {
        logAudit({
          actorUserId: principal.id,
          actorRole: principal.role,
          eventType: 'EXAM_SCORE_TAMPER_REJECTED',
          targetId: sessionId,
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Blocked client score tampering on submit: ${tampered.join(', ')}`,
        });
        return res.status(400).json({
          error: `Client-submitted score/correctness tampering rejected (${tampered.join(', ')})`,
        });
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db
          .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
          .get(sessionId) as unknown as SecureExamSessionRow | undefined;

        if (!row) {
          db.exec('ROLLBACK');
          return res.status(404).json({ error: 'Exam session not found' });
        }
        if (row.owner_user_id !== principal.id) {
          db.exec('ROLLBACK');
          logAudit({
            actorUserId: principal.id,
            actorRole: principal.role,
            eventType: 'EXAM_SUBMIT_CROSS_USER_BLOCKED',
            targetId: sessionId,
            status: 'BLOCKED',
            ipAddress: getClientIp(req),
            detail: `Cross-user submit attempt on session ${sessionId}`,
          });
          return res.status(403).json({ error: 'Cross-user exam submission is strictly forbidden' });
        }
        if (row.status === 'completed') {
          db.exec('ROLLBACK');
          logAudit({
            actorUserId: principal.id,
            actorRole: principal.role,
            eventType: 'EXAM_DUPLICATE_SUBMIT_REJECTED',
            targetId: sessionId,
            status: 'BLOCKED',
            ipAddress: getClientIp(req),
            detail: `Rejected duplicate submission for completed session ${sessionId}`,
          });
          return res.status(409).json({
            error: 'Duplicate submission rejected: exam already submitted',
            code: 'ALREADY_SUBMITTED',
          });
        }

        const questionIds = JSON.parse(row.question_ids_json) as string[];
        const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;

        // Optional final sync of elapsed timing & unsent local selections (strictly ignoring any score/isCorrect!)
        if (req.body?.finalAnswers && typeof req.body.finalAnswers === 'object') {
          for (const [qId, raw] of Object.entries(
            req.body.finalAnswers as Record<string, Record<string, unknown>>
          )) {
            if (!questionIds.includes(qId) || !raw || typeof raw !== 'object') continue;
            if ('isCorrect' in raw || 'score' in raw || 'correctIndex' in raw) {
              db.exec('ROLLBACK');
              return res.status(400).json({
                error: 'Client-submitted per-question score/correctness fields are forbidden',
              });
            }
            const cur = attempts[qId] ?? {
              questionId: qId,
              selectedIndex: null,
              textAnswer: null,
              isUnknown: false,
              skipped: false,
              isCorrect: null,
              timeSpentSec: 0,
              flagged: false,
              answeredAt: null,
            };
            const sel =
              typeof raw.selectedIndex === 'number' &&
              Number.isInteger(raw.selectedIndex) &&
              raw.selectedIndex >= 0 &&
              raw.selectedIndex <= 3
                ? raw.selectedIndex
                : null;
            const txt =
              typeof raw.textAnswer === 'string' && raw.textAnswer.trim().length > 0
                ? raw.textAnswer.trim().slice(0, 160)
                : null;
            const rawIsUnknown = Boolean(raw.isUnknown);
            const rawSkipped = Boolean(raw.skipped);
            const timeSec =
              typeof raw.timeSpentSec === 'number' && Number.isFinite(raw.timeSpentSec)
                ? Math.max(cur.timeSpentSec, Math.min(7200, Math.floor(raw.timeSpentSec)))
                : cur.timeSpentSec;

            const incomingStructured = sanitizeStructuredAnswerPayload(
              raw.structuredAnswer,
              cur.structuredAnswer ?? null
            );
            const hasIncomingStructured = hasStructuredAnswerValue(incomingStructured);
            const hasServerStructured = hasStructuredAnswerValue(cur.structuredAnswer);

            // Multi-tab safety: if a stale tab sends a completely blank attempt while the server
            // already holds a persisted answer for this question, preserve the server's saved answer.
            const incomingBlank =
              sel === null && !txt && !hasIncomingStructured && !rawIsUnknown && !rawSkipped;
            const serverHasAnswer =
              cur.selectedIndex !== null ||
              (typeof cur.textAnswer === 'string' && cur.textAnswer.trim().length > 0) ||
              hasServerStructured ||
              Boolean(cur.isUnknown);

            if (incomingBlank && serverHasAnswer) {
              attempts[qId] = {
                ...cur,
                flagged: Boolean(raw.flagged) || cur.flagged,
                timeSpentSec: timeSec,
                confidence: raw.confidence !== undefined ? sanitizeConfidence(raw.confidence) : (cur.confidence ?? null),
                assistanceTracked: true,
                hintsUsedCount: Boolean(row.is_secure_mode)
                  ? 0
                  : sanitizeHintsUsedCount(raw.hintsUsedCount, cur.hintsUsedCount ?? 0),
              };
            } else {
              attempts[qId] = {
                ...cur,
                selectedIndex: sel,
                textAnswer: txt,
                structuredAnswer: incomingStructured,
                confidence: raw.confidence !== undefined ? sanitizeConfidence(raw.confidence) : (cur.confidence ?? null),
                assistanceTracked: true,
                hintsUsedCount: Boolean(row.is_secure_mode)
                  ? 0
                  : sanitizeHintsUsedCount(raw.hintsUsedCount, cur.hintsUsedCount ?? 0),
                isUnknown: rawIsUnknown && sel === null && !txt && !hasIncomingStructured,
                skipped: rawSkipped && sel === null && !txt && !hasIncomingStructured && !rawIsUnknown,
                flagged: Boolean(raw.flagged),
                timeSpentSec: timeSec,
                answeredAt:
                  sel !== null || (txt && txt.length > 0) || hasIncomingStructured || rawIsUnknown
                    ? cur.answeredAt || new Date().toISOString()
                    : null,
              };
            }
          }
        }

        const elapsedSec = computeAuthoritativeElapsedSec(row, req.body?.elapsedSec);
        const choiceOrders = parseChoiceOrders(row.choice_orders_json);

        // AUTHORITATIVE SERVER-SIDE GRADING against server-only protected_questions (with saved choice permutations)
        const qMap = getProtectedQuestionsByIds(db, questionIds);
        let score = 0;
        let totalTime = 0;
        const gradedAttempts: Record<string, QuestionAttempt> = {};
        const revealedAnswers: Record<string, RevealedAnswerDetail> = {};

        for (const qId of questionIds) {
          const q = qMap.get(qId);
          const perm = choiceOrders[qId];
          const att = attempts[qId] ?? {
            questionId: qId,
            selectedIndex: null,
            textAnswer: null,
            isUnknown: false,
            skipped: false,
            isCorrect: false,
            timeSpentSec: 0,
            flagged: false,
            answeredAt: null,
            assistanceTracked: true,
            hintsUsedCount: 0,
          };
          const rawIsCorrect = q ? evaluateSingleAttempt(q, att, perm) : false;
          const isWithdrawnExcluded = att.withdrawn?.effectiveRule === 'exclude_from_total';
          const isWithdrawnCredited = Boolean(att.withdrawn) && !isWithdrawnExcluded;
          const isCorrect: boolean | null = isWithdrawnExcluded
            ? null
            : isWithdrawnCredited
              ? true
              : rawIsCorrect;
          if (isCorrect === true) score += 1;
          totalTime += att.timeSpentSec;
          const evClass = classifyAttemptEvidence(
            { ...att, assistanceTracked: att.assistanceTracked ?? true },
            { isCorrectOverride: rawIsCorrect, isTextInput: q ? (q.questionType ?? 'mcq') !== 'mcq' : false }
          );
          gradedAttempts[qId] = {
            ...att,
            assistanceTracked: att.assistanceTracked ?? true,
            isCorrect,
            evidenceStatus: evClass.evidenceStatus,
            needsVerification: evClass.needsVerification,
            ...(att.withdrawn
              ? {
                  originalGradeSnapshot: att.originalGradeSnapshot ?? {
                    isCorrect: rawIsCorrect,
                    evidenceStatus: evClass.evidenceStatus,
                    selectedIndex: att.selectedIndex ?? null,
                    textAnswer: att.textAnswer ?? null,
                    structuredAnswer: att.structuredAnswer ?? null,
                    isUnknown: Boolean(att.isUnknown),
                    skipped: Boolean(att.skipped),
                    recordedAt: att.answeredAt || new Date().toISOString(),
                  },
                }
              : {}),
          };

          if (q) {
            revealedAnswers[qId] = {
              questionId: q.id,
              isCorrect: isCorrect === true,
              correctIndex: getDisplayedCorrectIndex(q.correctIndex, perm),
              acceptedAnswers: q.acceptedAnswers,
              explanation: q.explanation,
              explanation_illustration_data: q.explanation_illustration_data,
            };
          }
        }

        // Merge any final monotonic integrity counters and compute authoritative anti-guessing summary
        const baseIntegrity = parseIntegrityState(row.integrity_json, Boolean(row.is_secure_mode));
        if (req.body?.integrityCounts && typeof req.body.integrityCounts === 'object') {
          const c = req.body.integrityCounts as Record<string, unknown>;
          if (typeof c.tabSwitchCount === 'number' && Number.isFinite(c.tabSwitchCount)) {
            baseIntegrity.tabSwitchCount = Math.max(
              baseIntegrity.tabSwitchCount,
              Math.min(500, Math.floor(c.tabSwitchCount))
            );
          }
          if (typeof c.copyAttemptCount === 'number' && Number.isFinite(c.copyAttemptCount)) {
            baseIntegrity.copyAttemptCount = Math.max(
              baseIntegrity.copyAttemptCount,
              Math.min(500, Math.floor(c.copyAttemptCount))
            );
          }
          if (typeof c.fullscreenExitCount === 'number' && Number.isFinite(c.fullscreenExitCount)) {
            baseIntegrity.fullscreenExitCount = Math.max(
              baseIntegrity.fullscreenExitCount,
              Math.min(500, Math.floor(c.fullscreenExitCount))
            );
          }
          if (c.idleLocked === true) {
            baseIntegrity.idleLocked = true;
          }
          if (c.violationLocked === true) {
            baseIntegrity.violationLocked = true;
          }
        }
        const finalIntegrity = computeFinalIntegritySummary(
          baseIntegrity,
          questionIds,
          gradedAttempts
        );

        const excludedWithdrawnCount = questionIds.filter(
          (qId) => gradedAttempts[qId]?.withdrawn?.effectiveRule === 'exclude_from_total'
        ).length;
        const totalQuestions = Math.max(0, questionIds.length - excludedWithdrawnCount);
        const accuracy =
          totalQuestions > 0 ? Math.round((score / totalQuestions) * 1000) / 10 : 0;
        const avgTimePerQuestionSec =
          questionIds.length > 0
            ? Math.round((Math.max(totalTime, elapsedSec) / questionIds.length) * 10) / 10
            : 0;
        const nowIso = new Date().toISOString();

        const preservedShortfall = parseShortfallMetaFromIntegrityJson(row.integrity_json);
        const preservedRegradeHistory = parseRegradeHistoryFromIntegrityJson(row.integrity_json);
        const preservedTargetMeta = parseTargetMetaFromIntegrityJson(row.integrity_json);

        db.prepare(`
          UPDATE secure_exam_sessions
          SET attempts_json = ?, elapsed_sec = ?, is_paused = 0, status = 'completed',
              score = ?, total_questions = ?, accuracy = ?, avg_time_per_question_sec = ?,
              integrity_json = ?, updated_at = ?, completed_at = ?
          WHERE id = ?
        `).run(
          JSON.stringify(gradedAttempts),
          elapsedSec,
          score,
          totalQuestions,
          accuracy,
          avgTimePerQuestionSec,
          serializeIntegrityWithMeta(finalIntegrity, preservedShortfall, preservedRegradeHistory, preservedTargetMeta),
          nowIso,
          nowIso,
          sessionId
        );

        const updatedRow = db
          .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
          .get(sessionId) as unknown as SecureExamSessionRow;

        db.exec('COMMIT');

        logAudit({
          actorUserId: principal.id,
          actorRole: principal.role,
          eventType: 'SECURE_EXAM_SUBMITTED',
          targetId: sessionId,
          status: 'SUCCESS',
          ipAddress: getClientIp(req),
          detail: `Authoritatively graded ${sessionId}: ${score}/${totalQuestions} (${accuracy}%) | integrity=${finalIntegrity.integrityLevel} tabSwitch=${finalIntegrity.tabSwitchCount} rapidGuess=${finalIntegrity.rapidGuessCount}`,
        });

        const questions = questionIds
          .map((id) => qMap.get(id))
          .filter((q): q is ProtectedQuestion => Boolean(q))
          .map((q) =>
            applyChoicePermutation(
              toSanitizedPublicQuestion(q, { includeHint: true }),
              choiceOrders[q.id]
            )
          );

        return res.json({
          session: rowToExamSession(updatedRow, revealedAnswers),
          questions,
          revealedAnswers,
        });
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({ error: 'Failed to submit and grade exam session' });
      }
    }
  );

  // 9. Retrieve authorized post-submission results (403 if still in_progress or cross-user!)
  router.get('/exam/sessions/:id/result', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as unknown as SecureExamSessionRow | undefined;

    if (!row) return res.status(404).json({ error: 'Exam session not found' });
    const isAdmin = principal.role === 'ADMIN' || principal.role === 'SUPER_ADMIN';
    if (row.owner_user_id !== principal.id && !isAdmin) {
      return res.status(403).json({ error: 'Cross-user exam result access is strictly forbidden' });
    }
    if (row.status !== 'completed') {
      return res.status(403).json({
        error: 'Exam results and answer keys are not available before final submission',
      });
    }

    const questionIds = JSON.parse(row.question_ids_json) as string[];
    const choiceOrders = parseChoiceOrders(row.choice_orders_json);
    const attempts = JSON.parse(row.attempts_json) as Record<string, QuestionAttempt>;
    const qMap = getProtectedQuestionsByIds(db, questionIds);
    const revealedAnswers: Record<string, RevealedAnswerDetail> = {};
    const questions = [];

    for (const qId of questionIds) {
      const q = qMap.get(qId);
      const att = attempts[qId];
      if (!q || !att) continue;
      questions.push(
        applyChoicePermutation(
          toSanitizedPublicQuestion(q, { includeHint: true }),
          choiceOrders[qId]
        )
      );
      revealedAnswers[qId] = {
        questionId: q.id,
        isCorrect: Boolean(att.isCorrect),
        correctIndex: getDisplayedCorrectIndex(q.correctIndex, choiceOrders[qId]),
        acceptedAnswers: q.acceptedAnswers,
        explanation: q.explanation,
        explanation_illustration_data: q.explanation_illustration_data,
      };
    }

    return res.json({
      session: rowToExamSession(row, revealedAnswers),
      questions,
      revealedAnswers,
    });
  });

  // 10. Delete an in_progress session owned by caller
  router.delete('/exam/sessions/:id', requireVerifiedUser(), (req: SecureExamRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id, 128);
    const row = db
      .prepare('SELECT owner_user_id, status FROM secure_exam_sessions WHERE id = ?')
      .get(sessionId) as { owner_user_id: string; status: string } | undefined;

    if (!row) return res.status(404).json({ error: 'Exam session not found' });
    if (row.owner_user_id !== principal.id) {
      return res.status(403).json({ error: 'Cannot delete another user’s exam session' });
    }
    if (row.status === 'completed') {
      return res.status(409).json({ error: 'Completed exam history records cannot be deleted here' });
    }
    db.prepare('DELETE FROM secure_exam_sessions WHERE id = ?').run(sessionId);
    return res.json({ ok: true, id: sessionId });
  });

  return router;
}
