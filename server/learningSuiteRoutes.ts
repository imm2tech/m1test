import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { DbUserRow } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import { checkAdminPermissionAsync } from './secondaryAdminService.ts';
import { getStudentGradeRecord } from './governanceService.ts';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { adminListActiveSessions } from './tursoAuth.ts';
import { defaultAdminHidden, resolveAdminHidden } from './tursoStore.ts';
import { verifyBase64FileSignature } from './problemReportImage.ts';
import { collapseDuplicatedProblemMessage } from '../src/lib/problemReportText.ts';
import {
  assignmentTargetsStudent,
  homeworkTotalsForStudents,
  isAdminOnline,
  parseAssignmentDueMs,
} from './adminCounters.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import {
  areQuestionStemsNearDuplicates,
  getAutomaticQuestionDecisions,
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  isQuestionAllowedForUsage,
  recordStudentSeenQuestions,
  shuffleChoicesForDelivery,
} from './secureQuestionStore.ts';
import { sanitizeHint } from './questionBank/hintOverrides.ts';
import { withMathScienceIllustration } from './questionBank/questionIllustrationEnricher.ts';
import type { GradeLevel, IllustrationType, SubjectKey } from '../src/types/exam.ts';
import {
  ASSIGNMENT_GRADE_SHORT_LABELS,
  EXTRA_FUN_LAB_STAGE_IDS,
  FORMULA_FLASHCARDS,
  MISTAKE_FIXER_FALLBACK_ITEMS,
  SCIENCE_ALL_LABS_BONUS_COINS,
  SCIENCE_LAB_REWARD_COINS,
  SCIENCE_VISUAL_LABS,
  SCIENCE_VISUAL_LAB_IDS,
  createDefaultLearningSuiteProgress,
  generateMentalMathQuestion,
  mergeExtraFunLabRecord,
  normalizeLearningSuiteProgress,
} from '../src/lib/learningSuiteTypes.ts';
import {
  checkMentalMathAnswer,
  checkVisualLabMission,
  claimMentalMathFinish,
  claimVisualLabCompletion,
  getFormulaFlippedCardIds,
  recordFormulaCardFlip,
  startOrResumeFormulaSession,
  startOrResumeMentalMathSession,
  startOrResumeVisualLabSession,
} from './activitySessionService.ts';
import {
  detectTrapKeywords,
  getSprint30DaySpec,
  mergeSprint30Record,
} from '../src/lib/sprint30Plan.ts';
import type {
  AssignmentGradeTarget,
  AssignmentSubmissionRecord,
  DailyAssignmentRecord,
  LearningSubjectFilter,
  ScienceVisualLabId,
  StudentAssignmentView,
  UserLearningSuiteProgress,
} from '../src/lib/learningSuiteTypes.ts';

interface SuiteReq extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface LearningSuiteRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_SUBJECTS = new Set<LearningSubjectFilter>([
  'math',
  'science',
  'english',
  'thai',
  'social',
  'all',
]);
const ALLOWED_ASSIGNMENT_GRADES = new Set<AssignmentGradeTarget>(['ALL', 'P4', 'P5', 'P6']);

/**
 * Run a fully synchronous read-check-write section under BEGIN IMMEDIATE
 * so two concurrent requests (even from another process sharing the DB
 * file) cannot both read the same stale state and then both write.
 * Re-entrancy-safe: when a transaction is already open on this
 * connection the callback just runs inside it (no nested BEGIN, and the
 * outer owner keeps commit/rollback). The callback MUST NOT await.
 * Every return path commits; a throw rolls back and rethrows.
 */
export function withImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  try {
    db.exec('PRAGMA busy_timeout = 5000');
  } catch {
    // Best effort only; BEGIN IMMEDIATE below still serializes writers.
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Transaction may already be finished (e.g. COMMIT itself failed).
    }
    throw err;
  }
}

function normalizeAssignmentGradeTarget(raw: unknown): AssignmentGradeTarget {
  if (typeof raw !== 'string') return 'ALL';
  const normalized = raw.trim().toUpperCase() as AssignmentGradeTarget;
  return ALLOWED_ASSIGNMENT_GRADES.has(normalized) ? normalized : 'ALL';
}

function normalizeTargetGradeLevels(raw: unknown): GradeLevel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<GradeLevel>();
  const out: GradeLevel[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const u = item.trim().toUpperCase();
    if ((u === 'P4' || u === 'P5' || u === 'P6') && !seen.has(u)) {
      seen.add(u);
      out.push(u);
    }
  }
  return out;
}

function normalizeStudentGradeOrDefault(raw: unknown, fallback: GradeLevel = 'P6'): GradeLevel {
  if (typeof raw === 'string') {
    const u = raw.trim().toUpperCase();
    if (u === 'P4' || u === 'P5' || u === 'P6') return u;
  }
  return fallback;
}

function normalizeMaxAttemptsPerQuestion(_raw?: unknown): number {
  // Homework is one locked first answer per question. Legacy rows/configs
  // that still say 2 must not reopen guessing after a wrong reveal.
  return 1;
}

function resolveStudentEffectiveGrade(db: DatabaseSync, user: VerifiedExamPrincipal): GradeLevel {
  if (user.gradeLevel === 'P4' || user.gradeLevel === 'P5' || user.gradeLevel === 'P6') {
    return user.gradeLevel;
  }
  return getStudentGradeRecord(db, user.id).effectiveGrade;
}

/**
 * Grade authority for grade-gated question routes: Turso users.grade_level
 * first (admin-controlled, durable across deploys), then the verified
 * principal, then a recorded local grade. Returns null when no recorded
 * grade exists anywhere so gated routes fail closed instead of assuming
 * P6 (the old local default) for a younger child.
 */
async function resolveStudentGradeFromTurso(
  db: DatabaseSync,
  user: VerifiedExamPrincipal
): Promise<GradeLevel | null> {
  try {
    const tdb = await turso();
    const rows = (
      await tdb.execute({
        sql: 'SELECT grade_level FROM users WHERE uid = ? LIMIT 1',
        args: [user.id],
      })
    ).rows as unknown as Array<{ grade_level?: string | null }>;
    const raw = rows[0]?.grade_level;
    if (typeof raw === 'string') {
      const u = raw.trim().toUpperCase();
      if (u === 'P4' || u === 'P5' || u === 'P6') return u;
    }
  } catch {
    // Turso unreachable (preview/offline): fall through to local records.
  }
  if (user.gradeLevel === 'P4' || user.gradeLevel === 'P5' || user.gradeLevel === 'P6') {
    return user.gradeLevel;
  }
  const local = getStudentGradeRecord(db, user.id);
  return local.isRecorded ? local.effectiveGrade : null;
}

async function resolveStudentIdsForGrades(
  db: DatabaseSync,
  tdb: Awaited<ReturnType<typeof turso>>,
  grades: GradeLevel[]
): Promise<string[]> {
  if (grades.length === 0) return [];
  const gradeSet = new Set<GradeLevel>(grades);
  const rows = (
    await tdb.execute(
      `SELECT uid, grade_level FROM users
       WHERE role = 'STUDENT' AND status = 'ACTIVE'`
    )
  ).rows as unknown as Array<{ uid: string; grade_level?: string | null }>;
  const matched: string[] = [];
  for (const r of rows) {
    if (!r.uid) continue;
    const effective = r.grade_level
      ? normalizeStudentGradeOrDefault(r.grade_level, 'P6')
      : getStudentGradeRecord(db, r.uid).effectiveGrade;
    if (gradeSet.has(effective)) {
      matched.push(r.uid);
    }
  }
  return matched;
}

function checkStudentAssignmentAccess(
  assignment: DailyAssignmentRecord,
  user: VerifiedExamPrincipal,
  studentGrade: GradeLevel
): { allowed: true } | { allowed: false; error: string } {
  if (user.role !== 'STUDENT') return { allowed: true };
  // Same targeting rule the counters use (adminCounters): an explicit
  // student list overrides grade targeting. The old AND-of-all-three
  // rule counted homework as pending for a named student who could
  // never open it when the grade fields disagreed.
  const targeted = assignmentTargetsStudent(
    {
      id: assignment.id,
      active: assignment.active,
      dueAt: assignment.dueAt,
      targetStudentIds: assignment.targetStudentIds,
      targetGradeLevels: (assignment.targetGradeLevels ?? []) as string[],
      targetGradeLevel: assignment.targetGradeLevel,
    },
    user.id,
    studentGrade
  );
  if (!targeted) {
    return { allowed: false, error: 'การบ้านนี้ไม่ได้มอบหมายให้บัญชีของคุณ' };
  }
  return { allowed: true };
}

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

function getUserSuiteProgress(db: DatabaseSync, uid: string): UserLearningSuiteProgress {
  const row = db
    .prepare('SELECT data_json FROM user_learning_suite WHERE uid = ?')
    .get(uid) as { data_json: string } | undefined;
  if (!row?.data_json) return createDefaultLearningSuiteProgress(uid);
  try {
    return normalizeLearningSuiteProgress(uid, JSON.parse(row.data_json));
  } catch {
    return createDefaultLearningSuiteProgress(uid);
  }
}

function saveUserSuiteProgress(
  db: DatabaseSync,
  progress: UserLearningSuiteProgress
): UserLearningSuiteProgress {
  const nowIso = new Date().toISOString();
  const normalized = normalizeLearningSuiteProgress(progress.uid, {
    ...progress,
    updatedAt: nowIso,
  });
  db.prepare(
    `INSERT INTO user_learning_suite (uid, data_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
  ).run(normalized.uid, JSON.stringify(normalized), nowIso);
  return normalized;
}

function creditWalletAndLedger(
  db: DatabaseSync,
  params: {
    userId: string;
    displayName: string;
    coins: number;
    sourceLabel: string;
    detail: string;
    relatedRunId: string;
    nowIso: string;
  }
): { awarded: number; balanceAfter: number; alreadyAwarded?: number } {
  const coins = Number.isFinite(params.coins)
    ? Math.max(0, Math.min(500, Math.round(params.coins)))
    : 0;
  if (coins <= 0) {
    const cur = db
      .prepare('SELECT coins FROM user_wallets WHERE user_id = ?')
      .get(params.userId) as { coins?: number } | undefined;
    return { awarded: 0, balanceAfter: Number(cur?.coins ?? 0) };
  }

  // Idempotency guard via related_run_id
  const dup = db
    .prepare(
      `SELECT id, balance_after, delta_coins FROM user_coin_ledger
       WHERE user_id = ? AND related_run_id = ? LIMIT 1`
    )
    .get(params.userId, params.relatedRunId) as
    | { id?: string; balance_after?: number; delta_coins?: number }
    | undefined;
  if (dup?.id) {
    return {
      awarded: 0,
      balanceAfter: Number(dup.balance_after ?? 0),
      alreadyAwarded: Math.max(0, Number(dup.delta_coins ?? 0)),
    };
  }

  const existingWallet = db
    .prepare('SELECT coins, xp, level FROM user_wallets WHERE user_id = ?')
    .get(params.userId) as { coins: number; xp: number; level: number } | undefined;

  const xpGain = Math.round(coins * 1.2);
  const nextCoins = Number(existingWallet?.coins ?? 0) + coins;
  const nextXp = Number(existingWallet?.xp ?? 0) + xpGain;
  const nextLevel = Math.max(1, Math.floor(nextXp / 250) + 1);

  if (existingWallet) {
    db.prepare(
      `UPDATE user_wallets SET coins = ?, xp = ?, level = ?, updated_at = ? WHERE user_id = ?`
    ).run(nextCoins, nextXp, nextLevel, params.nowIso, params.userId);
  } else {
    db.prepare(
      `INSERT INTO user_wallets (user_id, coins, xp, level, updated_at) VALUES (?, ?, ?, ?, ?)`
    ).run(params.userId, nextCoins, nextXp, nextLevel, params.nowIso);
  }

  db.prepare(
    `INSERT INTO user_coin_ledger
      (id, user_id, display_name, direction, source_type, source_label, delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at)
     VALUES (?, ?, ?, 'EARN', 'system_reward', ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `ls_${crypto.randomBytes(8).toString('hex')}`,
    params.userId,
    sanitizeText(params.displayName || 'นักเรียน', 80),
    sanitizeText(params.sourceLabel, 120),
    coins,
    xpGain,
    nextCoins,
    sanitizeText(params.detail, 280),
    JSON.stringify([{ label: params.sourceLabel, coins }]),
    params.relatedRunId,
    params.nowIso
  );

  return { awarded: coins, balanceAfter: nextCoins };
}

interface RawAssignmentRow {
  id: string;
  title: string;
  subject: string;
  topic: string;
  target_grade_level?: string | null;
  max_attempts_per_question?: number | null;
  target_questions: number;
  target_min_accuracy_pct: number;
  reward_coins: number;
  due_at: string;
  target_student_ids_json: string;
  target_grade_levels_json?: string | null;
  note_th: string;
  active: number;
  created_by_uid: string;
  created_by_name: string;
  created_at: string;
}

function rowToAssignment(row: RawAssignmentRow): DailyAssignmentRecord {
  let targetIds: string[] = [];
  try {
    const parsed = JSON.parse(row.target_student_ids_json);
    if (Array.isArray(parsed)) {
      targetIds = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
    }
  } catch {
    targetIds = [];
  }
  let targetGradeLevels: GradeLevel[] = [];
  if (typeof row.target_grade_levels_json === 'string' && row.target_grade_levels_json.trim()) {
    try {
      targetGradeLevels = normalizeTargetGradeLevels(JSON.parse(row.target_grade_levels_json));
    } catch {
      targetGradeLevels = [];
    }
  }
  const subj = ALLOWED_SUBJECTS.has(row.subject as LearningSubjectFilter)
    ? (row.subject as LearningSubjectFilter)
    : 'math';
  return {
    id: row.id,
    title: row.title,
    subject: subj,
    topic: row.topic,
    targetGradeLevel: normalizeAssignmentGradeTarget(row.target_grade_level),
    targetGradeLevels,
    maxAttemptsPerQuestion: normalizeMaxAttemptsPerQuestion(row.max_attempts_per_question),
    targetQuestions: Math.max(
      1,
      Math.min(50, Math.round(Number(row.target_questions)) || 10)
    ),
    targetMinAccuracyPct: Math.max(
      1,
      Math.min(100, Math.round(Number(row.target_min_accuracy_pct)) || 70)
    ),
    rewardCoins: Math.max(0, Math.min(300, Math.round(Number(row.reward_coins)) || 0)),
    dueAt: row.due_at || '',
    targetStudentIds: targetIds,
    noteTh: row.note_th || '',
    active: Boolean(row.active),
    createdByUid: row.created_by_uid,
    createdByName: row.created_by_name || 'ผู้ดูแลระบบ',
    createdAt: row.created_at,
  };
}

/** Homework data lives in Turso so assignments survive Render deploys.
 *  Legacy SQLite only keeps wallet/progress/audit for now. */

async function turso() {
  const client = getTursoClient();
  await ensureTursoSchema(client);
  return client;
}

export interface AutopilotHomeworkConfigRow {
  enabled: boolean;
  targetGradeLevels: GradeLevel[];
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  maxAttemptsPerQuestion: number;
  updatedBy: string;
  updatedAt: string;
}

interface AutopilotDayPlan {
  weekday: number;
  dayLabel: string;
  subject: LearningSubjectFilter;
  topic: string;
  titlePrefix: string;
  noteTh: string;
}

const AUTOPILOT_WEEKLY_SCHEDULE: Record<number, AutopilotDayPlan> = {
  1: {
    weekday: 1,
    dayLabel: 'วันจันทร์',
    subject: 'math',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (จันทร์): คณิตศาสตร์ ม.1',
    noteTh: 'ระบบจัดชุดคณิตศาสตร์ประจำวันให้โดยอัตโนมัติ ทำทีละข้อไม่ต้องรีบครับ',
  },
  2: {
    weekday: 2,
    dayLabel: 'วันอังคาร',
    subject: 'science',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (อังคาร): วิทยาศาสตร์ ม.1',
    noteTh: 'ระบบจัดชุดวิทยาศาสตร์ประจำวันให้โดยอัตโนมัติ อ่านโจทย์และภาพประกอบให้ละเอียดครับ',
  },
  3: {
    weekday: 3,
    dayLabel: 'วันพุธ',
    subject: 'english',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (พุธ): ภาษาอังกฤษ ม.1',
    noteTh: 'ระบบจัดชุดภาษาอังกฤษประจำวันให้โดยอัตโนมัติ ฝึก Grammar และคำศัพท์อย่างสม่ำเสมอ',
  },
  4: {
    weekday: 4,
    dayLabel: 'วันพฤหัสบดี',
    subject: 'thai',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (พฤหัส): ภาษาไทย ม.1',
    noteTh: 'ระบบจัดชุดภาษาไทยประจำวันให้โดยอัตโนมัติ ฝึกอ่านจับใจความและหลักภาษา',
  },
  5: {
    weekday: 5,
    dayLabel: 'วันศุกร์',
    subject: 'social',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (ศุกร์): สังคมศึกษา ม.1',
    noteTh: 'ระบบจัดชุดสังคมศึกษาประจำวันให้โดยอัตโนมัติ ทบทวนประวัติศาสตร์ ภูมิศาสตร์ และหน้าที่พลเมือง',
  },
  6: {
    weekday: 6,
    dayLabel: 'วันเสาร์',
    subject: 'all',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (เสาร์): รวม 5 วิชาสุดสัปดาห์',
    noteTh: 'ชุดทบทวนรวม 5 วิชาประจำวันเสาร์ ฝึกสลับวิชาเหมือนสนามสอบจริง',
  },
  0: {
    weekday: 0,
    dayLabel: 'วันอาทิตย์',
    subject: 'all',
    topic: '',
    titlePrefix: 'การบ้านอัตโนมัติ (อาทิตย์): รวม 5 วิชาเตรียมสอบ ม.1',
    noteTh: 'ชุดสรุปรวม 5 วิชาประจำวันอาทิตย์ เก็บโบนัสเหรียญปิดท้ายสัปดาห์',
  },
};

function getBangkokWeekday(dateKey: string): number {
  const ms = Date.parse(`${dateKey}T12:00:00+07:00`);
  if (!Number.isFinite(ms)) return 1;
  return new Date(ms).getUTCDay();
}

function getAutopilotConfig(db: DatabaseSync): AutopilotHomeworkConfigRow {
  const row = db
    .prepare(
      `SELECT enabled, target_grade_levels_json, target_questions, target_min_accuracy_pct, reward_coins, max_attempts_per_question, updated_by, updated_at
       FROM autopilot_homework_config WHERE id = 1`
    )
    .get() as
    | {
        enabled: number;
        target_grade_levels_json?: string | null;
        target_questions: number;
        target_min_accuracy_pct: number;
        reward_coins: number;
        max_attempts_per_question?: number | null;
        updated_by: string;
        updated_at: string;
      }
    | undefined;
  if (!row) {
    // Default OFF: the system must never create homework on its
    // own; an admin explicitly enabling autopilot (PUT) is the
    // only way this turns on.
    return {
      enabled: false,
      targetGradeLevels: [],
      targetQuestions: 10,
      targetMinAccuracyPct: 70,
      rewardCoins: 45,
      maxAttemptsPerQuestion: 1,
      updatedBy: 'system',
      updatedAt: new Date().toISOString(),
    };
  }
  let targetGradeLevels: GradeLevel[] = [];
  if (typeof row.target_grade_levels_json === 'string' && row.target_grade_levels_json.trim()) {
    try {
      targetGradeLevels = normalizeTargetGradeLevels(JSON.parse(row.target_grade_levels_json));
    } catch {
      targetGradeLevels = [];
    }
  }
  return {
    enabled: Boolean(row.enabled),
    targetGradeLevels,
    targetQuestions: Math.max(5, Math.min(30, Math.round(Number(row.target_questions) || 10))),
    targetMinAccuracyPct: Math.max(
      50,
      Math.min(95, Math.round(Number(row.target_min_accuracy_pct) || 70))
    ),
    rewardCoins: Math.max(10, Math.min(200, Math.round(Number(row.reward_coins) || 45))),
    maxAttemptsPerQuestion: normalizeMaxAttemptsPerQuestion(row.max_attempts_per_question),
    updatedBy: row.updated_by || 'system',
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

async function ensureTodayAutoHomework(
  db: DatabaseSync,
  tdb: Awaited<ReturnType<typeof turso>>
): Promise<{ dateKey: string; assignmentId: string; generated: boolean }> {
  const dateKey = getBangkokDateKey();
  const assignmentId = `hw_auto_${dateKey}`;
  const cfg = getAutopilotConfig(db);
  if (!cfg.enabled) {
    return { dateKey, assignmentId, generated: false };
  }

  const weekday = getBangkokWeekday(dateKey);
  const plan = AUTOPILOT_WEEKLY_SCHEDULE[weekday] ?? AUTOPILOT_WEEKLY_SCHEDULE[1];
  const nowIso = new Date().toISOString();
  const title = `${plan.titlePrefix} (${cfg.targetQuestions} ข้อ)`;
  const dueAt = `${dateKey}T21:00`;
  const targetStudentIds =
    cfg.targetGradeLevels.length > 0
      ? await resolveStudentIdsForGrades(db, tdb, cfg.targetGradeLevels)
      : [];
  const targetGradeLevel: AssignmentGradeTarget =
    cfg.targetGradeLevels.length === 1 ? cfg.targetGradeLevels[0] : 'ALL';

  try {
    await tdb.execute({
      sql: `INSERT OR IGNORE INTO daily_assignments
        (id, title, subject, topic, target_grade_level, max_attempts_per_question, target_questions, target_min_accuracy_pct, reward_coins, due_at, target_student_ids_json, target_grade_levels_json, note_th, active, created_by_uid, created_by_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'system_autopilot', 'ระบบ Autopilot รายวัน', ?, ?)`,
      args: [
        assignmentId,
        title,
        plan.subject,
        plan.topic,
        targetGradeLevel,
        cfg.maxAttemptsPerQuestion,
        cfg.targetQuestions,
        cfg.targetMinAccuracyPct,
        cfg.rewardCoins,
        dueAt,
        JSON.stringify(targetStudentIds),
        JSON.stringify(cfg.targetGradeLevels),
        plan.noteTh,
        nowIso,
        nowIso,
      ],
    });
    return { dateKey, assignmentId, generated: true };
  } catch {
    return { dateKey, assignmentId, generated: false };
  }
}

type DrawSessionKind = 'extra_lab' | 'sprint30' | 'assignment';

interface DrawSessionAnswerEntry {
  selectedIndex: number;
  isCorrect: boolean;
  attempts: number;
  eliminatedChoices: number[];
  locked: boolean;
  answeredAt: string;
  reasoningChoiceId?: string;
  reasoningChoiceText?: string;
  reasoningText?: string;
  repeatAttempts?: number;
}

interface DrawSessionRecord {
  id: string;
  userId: string;
  kind: DrawSessionKind;
  targetId: string;
  questionIds: string[];
  choiceOrders: Record<string, [number, number, number, number]>;
  answers: Record<string, DrawSessionAnswerEntry>;
  lifelineUsedQuestionId: string | null;
  savedAt: string | null;
  createdAt: string;
  expiresAt: string;
}

const DRAW_SESSION_TTL_MS = 6 * 60 * 60 * 1000;

export function createLearningSuiteRouter(
  db: DatabaseSync,
  options: LearningSuiteRouterOptions
): Router {
  const router = express.Router();
  const verifyGoogleToken = options.googleTokenVerifier ?? verifyFirebaseGoogleIdToken;
  const resolveFbPrincipal = options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;

  // Server-authoritative draw sessions & wrong-answer evidence (anti-oracle & anti-tamper)
  db.exec(`
    CREATE TABLE IF NOT EXISTS learning_suite_draw_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      question_ids_json TEXT NOT NULL,
      choice_orders_json TEXT,
      answers_json TEXT NOT NULL DEFAULT '{}',
      lifeline_used_question_id TEXT,
      saved_at TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ls_draw_sessions_user
      ON learning_suite_draw_sessions(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS learning_suite_wrong_evidence (
      user_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      first_wrong_at TEXT NOT NULL,
      last_wrong_at TEXT NOT NULL,
      PRIMARY KEY (user_id, question_id)
    );
  `);

  try {
    const drawCols = db.prepare('PRAGMA table_info(learning_suite_draw_sessions)').all() as Array<{ name: string }>;
    if (!drawCols.some((c) => c.name === 'choice_orders_json')) {
      db.exec('ALTER TABLE learning_suite_draw_sessions ADD COLUMN choice_orders_json TEXT');
    }
  } catch {
    // Fresh table creation above includes the column on new databases.
  }

  const createDrawSession = (
    userId: string,
    kind: DrawSessionKind,
    targetId: string,
    questionIds: string[]
  ): {
    drawSessionId: string;
    drawSessionExpiresAt: string;
    choiceOrders: Record<string, [number, number, number, number]>;
  } => {
    const id = `ds_${crypto.randomUUID()}`;
    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + DRAW_SESSION_TTL_MS).toISOString();
    const bank = getProtectedQuestionsByIds(db, questionIds);
    const choiceOrders: Record<string, [number, number, number, number]> = {};
    for (const qid of questionIds) {
      const q = bank.get(qid);
      choiceOrders[qid] = q
        ? shuffleChoicesForDelivery(q.choices, q.correctIndex).choiceOrder
        : [0, 1, 2, 3];
    }
    db.prepare(
      `INSERT INTO learning_suite_draw_sessions
        (id, user_id, kind, target_id, question_ids_json, choice_orders_json, answers_json, lifeline_used_question_id, saved_at, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, '{}', NULL, NULL, ?, ?)`
    ).run(
      id,
      userId,
      kind,
      targetId,
      JSON.stringify(questionIds),
      JSON.stringify(choiceOrders),
      createdAt,
      expiresAt
    );
    return { drawSessionId: id, drawSessionExpiresAt: expiresAt, choiceOrders };
  };

  const displayedChoices = (
    questionId: string,
    choices: string[],
    choiceOrders: Record<string, [number, number, number, number]>
  ): string[] => {
    const order = choiceOrders[questionId] ?? [0, 1, 2, 3];
    return order.map((i) => choices[i] ?? '');
  };
  const displayedCorrectIndex = (
    session: DrawSessionRecord,
    questionId: string,
    originalCorrectIndex: number
  ): number => {
    const order = session.choiceOrders[questionId] ?? [0, 1, 2, 3];
    const idx = order.indexOf(originalCorrectIndex);
    return idx >= 0 ? idx : originalCorrectIndex;
  };

  const loadDrawSession = (
    drawSessionId: string,
    userId: string,
    expectedKind?: DrawSessionKind,
    expectedTargetId?: string
  ): DrawSessionRecord | null => {
    if (!drawSessionId || !VALID_ID_REGEX.test(drawSessionId)) return null;
    const row = db
      .prepare(
        `SELECT id, user_id, kind, target_id, question_ids_json, choice_orders_json, answers_json, lifeline_used_question_id, saved_at, created_at, expires_at
         FROM learning_suite_draw_sessions
         WHERE id = ? AND user_id = ?`
      )
      .get(drawSessionId, userId) as
      | {
          id: string;
          user_id: string;
          kind: DrawSessionKind;
          target_id: string;
          question_ids_json: string;
          choice_orders_json: string | null;
          answers_json: string;
          lifeline_used_question_id: string | null;
          saved_at: string | null;
          created_at: string;
          expires_at: string;
        }
      | undefined;
    if (!row) return null;
    if (row.expires_at <= new Date().toISOString()) return null;
    if (expectedKind && row.kind !== expectedKind) return null;
    if (expectedTargetId !== undefined && row.target_id !== expectedTargetId) return null;
    let questionIds: string[] = [];
    let choiceOrders: Record<string, [number, number, number, number]> = {};
    let answers: Record<string, DrawSessionAnswerEntry> = {};
    try {
      const parsedIds = JSON.parse(row.question_ids_json);
      if (Array.isArray(parsedIds)) {
        questionIds = parsedIds.filter((x): x is string => typeof x === 'string' && x.length > 0);
      }
    } catch {
      questionIds = [];
    }
    try {
      const parsedOrders = JSON.parse(row.choice_orders_json || '{}');
      if (parsedOrders && typeof parsedOrders === 'object' && !Array.isArray(parsedOrders)) {
        for (const [qid, raw] of Object.entries(parsedOrders as Record<string, unknown>)) {
          if (
            Array.isArray(raw) &&
            raw.length === 4 &&
            raw.every((n) => Number.isInteger(n) && n >= 0 && n <= 3) &&
            new Set(raw).size === 4
          ) {
            choiceOrders[qid] = raw as [number, number, number, number];
          }
        }
      }
    } catch {
      choiceOrders = {};
    }
    try {
      const parsedAns = JSON.parse(row.answers_json);
      if (parsedAns && typeof parsedAns === 'object' && !Array.isArray(parsedAns)) {
        answers = parsedAns as Record<string, DrawSessionAnswerEntry>;
      }
    } catch {
      answers = {};
    }
    return {
      id: row.id,
      userId: row.user_id,
      kind: row.kind,
      targetId: row.target_id,
      questionIds,
      choiceOrders,
      answers,
      lifelineUsedQuestionId: row.lifeline_used_question_id ?? null,
      savedAt: row.saved_at ?? null,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  };

  const saveDrawSessionAnswers = (
    drawSessionId: string,
    answers: Record<string, DrawSessionAnswerEntry>
  ) => {
    db.prepare(
      'UPDATE learning_suite_draw_sessions SET answers_json = ? WHERE id = ?'
    ).run(JSON.stringify(answers), drawSessionId);
  };


  const restoreAssignmentDrawSession = (params: {
    drawSessionId: string;
    userId: string;
    assignmentId: string;
    questionIds: string[];
    choiceOrders: Record<string, [number, number, number, number]>;
    answers: Record<string, DrawSessionAnswerEntry>;
    createdAt: string;
    expiresAt: string;
  }) => {
    db.prepare(
      `INSERT INTO learning_suite_draw_sessions
        (id, user_id, kind, target_id, question_ids_json, choice_orders_json, answers_json, lifeline_used_question_id, saved_at, created_at, expires_at)
       VALUES (?, ?, 'assignment', ?, ?, ?, ?, NULL, NULL, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         question_ids_json = excluded.question_ids_json,
         choice_orders_json = excluded.choice_orders_json,
         answers_json = excluded.answers_json,
         expires_at = excluded.expires_at`
    ).run(
      params.drawSessionId,
      params.userId,
      params.assignmentId,
      JSON.stringify(params.questionIds),
      JSON.stringify(params.choiceOrders),
      JSON.stringify(params.answers),
      params.createdAt,
      params.expiresAt
    );
  };

  type AssignmentFirstAnswerRow = {
    question_id: string;
    selected_index: number;
    is_correct: number;
    reasoning_choice_id: string;
    reasoning_choice_text: string;
    reasoning_text: string;
    answered_at: string;
    repeat_attempts: number;
  };

  const loadAssignmentFirstAnswers = async (
    tdb: Awaited<ReturnType<typeof turso>>,
    assignmentId: string,
    studentId: string
  ): Promise<Map<string, AssignmentFirstAnswerRow>> => {
    const rows = (
      await tdb.execute({
        sql: `SELECT question_id, selected_index, is_correct, reasoning_choice_id,
                     reasoning_choice_text, reasoning_text, answered_at, repeat_attempts
              FROM assignment_first_answers
              WHERE assignment_id = ? AND student_id = ?`,
        args: [assignmentId, studentId],
      })
    ).rows as unknown as AssignmentFirstAnswerRow[];
    return new Map(rows.map((r) => [String(r.question_id), r]));
  };

  const firstAnswersToDrawAnswers = (
    rows: Map<string, AssignmentFirstAnswerRow>
  ): Record<string, DrawSessionAnswerEntry> => {
    const out: Record<string, DrawSessionAnswerEntry> = {};
    for (const [qid, r] of rows) {
      out[qid] = {
        selectedIndex: Number(r.selected_index),
        isCorrect: Boolean(r.is_correct),
        attempts: 1,
        eliminatedChoices: r.is_correct ? [] : [Number(r.selected_index)],
        locked: true,
        answeredAt: String(r.answered_at),
        reasoningChoiceId: String(r.reasoning_choice_id || ''),
        reasoningChoiceText: String(r.reasoning_choice_text || ''),
        reasoningText: String(r.reasoning_text || ''),
        repeatAttempts: Number(r.repeat_attempts || 0),
      };
    }
    return out;
  };

  const recordWrongEvidence = (userId: string, questionIds: string[]) => {
    if (questionIds.length === 0) return;
    const nowIso = new Date().toISOString();
    const stmt = db.prepare(
      `INSERT INTO learning_suite_wrong_evidence (user_id, question_id, first_wrong_at, last_wrong_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, question_id) DO UPDATE SET last_wrong_at = excluded.last_wrong_at`
    );
    for (const qid of questionIds) {
      if (qid) stmt.run(userId, qid, nowIso, nowIso);
    }
  };

  const getWrongEvidenceSet = (
    userId: string,
    progress: UserLearningSuiteProgress
  ): Set<string> => {
    const out = new Set<string>(Object.keys(progress.mistakeProgress));
    const rows = db
      .prepare('SELECT question_id FROM learning_suite_wrong_evidence WHERE user_id = ?')
      .all(userId) as Array<{ question_id: string }>;
    for (const r of rows) {
      if (r.question_id) out.add(r.question_id);
    }
    return out;
  };

  // Ensure Autopilot Homework config table exists (disabled by default: homework is admin-assigned only)
  db.exec(`
    CREATE TABLE IF NOT EXISTS autopilot_homework_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 0,
      target_grade_levels_json TEXT NOT NULL DEFAULT '[]',
      target_questions INTEGER NOT NULL DEFAULT 10,
      target_min_accuracy_pct INTEGER NOT NULL DEFAULT 70,
      reward_coins INTEGER NOT NULL DEFAULT 45,
      max_attempts_per_question INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL
    );
  `);
  const autoCols = db
    .prepare('PRAGMA table_info(autopilot_homework_config)')
    .all() as Array<{ name: string }>;
  if (!autoCols.some((c) => c.name === 'max_attempts_per_question')) {
    db.exec(
      'ALTER TABLE autopilot_homework_config ADD COLUMN max_attempts_per_question INTEGER NOT NULL DEFAULT 1;'
    );
  }
  if (!autoCols.some((c) => c.name === 'target_grade_levels_json')) {
    db.exec(
      "ALTER TABLE autopilot_homework_config ADD COLUMN target_grade_levels_json TEXT NOT NULL DEFAULT '[]';"
    );
  }
  db.prepare(
    `INSERT OR IGNORE INTO autopilot_homework_config
      (id, enabled, target_grade_levels_json, target_questions, target_min_accuracy_pct, reward_coins, max_attempts_per_question, updated_by, updated_at)
     VALUES (1, 0, '[]', 10, 70, 45, 1, 'system', ?)`
  ).run(new Date().toISOString());
  // One-way seed correction: a config row still carrying the old
  // seeded default (enabled=1, updated_by='system', never touched
  // by an admin PUT, which stamps the admin's name) is turned off.
  // An admin who explicitly enabled autopilot keeps it, and no
  // already-assigned homework is deleted or deactivated here.
  db.prepare(
    `UPDATE autopilot_homework_config
     SET enabled = 0, updated_at = ?
     WHERE id = 1 AND enabled = 1 AND updated_by = 'system'`
  ).run(new Date().toISOString());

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
      db.prepare(
        `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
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
      // ignore audit errors
    }
  };

  const requireCsrfHeader = (req: Request, res: Response, next: NextFunction) => {
    const xrw = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
    if (typeof xrw === 'string' && xrw.trim().length > 0) return next();
    if (typeof origin === 'string' && host) {
      try {
        if (new URL(origin).host === host) return next();
      } catch {
        // ignore
      }
    }
    return res.status(403).json({ error: 'ไม่ผ่านการตรวจสอบความปลอดภัยคำขอ (CSRF protection)' });
  };

  const requireVerifiedUser = async (req: SuiteReq, res: Response, next: NextFunction) => {
    // Cookie and Bearer carry the SAME signed Turso session token.
    // After a reload/update the in-memory Bearer copy is gone and only
    // the HttpOnly cookie remains, so a 3-part token from either place
    // must resolve against Turso auth_sessions (like every other
    // router). The old code hashed the cookie and looked it up in the
    // local SQLite sessions table, which is empty after deploy, so
    // Sprint30/Game Arena answered 401 while the child was logged in.
    const authHeaderEarly = req.headers.authorization;
    const bearerToken =
      typeof authHeaderEarly === 'string' && authHeaderEarly.startsWith('Bearer ')
        ? authHeaderEarly.slice(7).trim()
        : '';
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[options.sessionCookieName] || '';
    const signedToken = [bearerToken, cookieToken].find(
      (t) => t && t.split('.').length === 3
    );
    if (signedToken) {
      try {
        const principal = await resolveFbPrincipal(signedToken, {
          tokenVerifier: verifyGoogleToken,
        });
        if (principal && principal.status === 'ACTIVE') {
          req.verifiedPrincipal = principal;
          return next();
        }
      } catch {
        // fall through to legacy local session / 401 below
      }
    }
    const rawSid = cookieToken;
    if (rawSid && rawSid.length >= 16 && rawSid.split('.').length !== 3) {
      const tokenHash = sha256Hex(rawSid);
      const sess = db
        .prepare(
          `SELECT s.expires_at, s.revoked_at, u.*
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ?`
        )
        .get(tokenHash) as (DbUserRow & { expires_at: string; revoked_at: string | null }) | undefined;
      if (sess && !sess.revoked_at && sess.expires_at > new Date().toISOString() && sess.status === 'ACTIVE') {
        req.verifiedPrincipal = {
          id: sess.id,
          email: sess.email,
          displayName: sess.display_name,
          role: sess.role,
          status: sess.status,
          authSource: 'sqlite_session',
        };
        return next();
      }
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.slice(7).trim();
      if (idToken) {
        try {
          const principal = await resolveFbPrincipal(idToken, {
            tokenVerifier: verifyGoogleToken,
          });
          if (principal && principal.status === 'ACTIVE') {
            req.verifiedPrincipal = principal;
            return next();
          }
        } catch {
          // fall through
        }
      }
    }

    return res
      .status(401)
      .json({ error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง', code: 'SESSION_EXPIRED' });
  };

  // Sprint30 is a P.6 O-NET / M.1 campaign: only P6 students (and admins
  // previewing) may draw, check, save or read its progress. Grade comes
  // from Turso, never from the request body.
  const sprint30GradeAllowed = async (
    req: SuiteReq,
    res: Response
  ): Promise<boolean> => {
    const user = req.verifiedPrincipal!;
    if (user.role !== 'STUDENT') return true;
    const grade = await resolveStudentGradeFromTurso(db, user);
    if (grade === 'P6') return true;
    res.status(403).json({
      error:
        grade === null
          ? 'ยังไม่พบระดับชั้นของบัญชีนี้ในระบบ กรุณาแจ้งผู้ดูแลระบบก่อนใช้ภารกิจ 30 วัน'
          : `ภารกิจ 30 วัน ม.1 & O-NET สำหรับนักเรียน ป.6 เท่านั้น บัญชีนี้อยู่ระดับ ${grade === 'P4' ? 'ป.4' : 'ป.5'}`,
      code: 'SPRINT30_P6_ONLY',
      gradeLevel: grade,
    });
    return false;
  };

  const requireAdmin = (req: SuiteReq, res: Response, next: NextFunction) => {
    const p = req.verifiedPrincipal;
    if (!p) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อน' });
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) เท่านั้น' });
    }
    return next();
  };

  /* ==========================================================================
   * STUDENT: GET /api/learning-suite/me
   * ========================================================================== */
  router.get('/learning-suite/me', requireVerifiedUser, async (req: SuiteReq, res: Response) => {
    const user = req.verifiedPrincipal!;
    const progress = getUserSuiteProgress(db, user.id);

    const tdb = await turso();
    await ensureTodayAutoHomework(db, tdb);
    const assignmentRows = (
      await tdb.execute(
        'SELECT * FROM daily_assignments WHERE active = 1 ORDER BY created_at DESC LIMIT 500'
      )
    ).rows as unknown as RawAssignmentRow[];

    const subRows = (
      await tdb.execute({
        sql: 'SELECT * FROM assignment_submissions WHERE student_id = ?',
        args: [user.id],
      })
    ).rows as unknown as Array<{
      id: string;
      assignment_id: string;
      student_id: string;
      score: number;
      total_questions: number;
      accuracy_pct: number;
      passed: number;
      coins_awarded: number;
      submitted_at: string;
    }>;
    const subMap = new Map<string, AssignmentSubmissionRecord>(
      subRows.map((s) => [
        s.assignment_id,
        {
          id: s.id,
          assignmentId: s.assignment_id,
          studentId: s.student_id,
          score: Number(s.score || 0),
          totalQuestions: Number(s.total_questions || 0),
          accuracyPct: Number(s.accuracy_pct || 0),
          passed: Boolean(s.passed),
          coinsAwarded: Number(s.coins_awarded || 0),
          submittedAt: s.submitted_at,
        },
      ])
    );

    const studentGrade =
      (await resolveStudentGradeFromTurso(db, user)) ?? resolveStudentEffectiveGrade(db, user);
    const assignments: StudentAssignmentView[] = [];
    for (const row of assignmentRows) {
      const a = rowToAssignment(row);
      const access = checkStudentAssignmentAccess(a, user, studentGrade);
      if (!access.allowed) continue;
      assignments.push({
        ...a,
        submission: subMap.get(a.id) ?? null,
      });
    }

    return res.json({
      progress,
      assignments,
      studentGradeLevel: studentGrade,
    });
  });

  /* ==========================================================================
   * STUDENT: activity sessions (formula cards / mental-math sprint /
   * supplementary science labs) — server-issued, first answer locked.
   * POST /api/learning-suite/activity/start  { kind, level?, labId? }
   * POST /api/learning-suite/activity/flip   { sessionId, cardId }
   * POST /api/learning-suite/activity/check  { kind, sessionId, ... }
   * ========================================================================== */
  router.post(
    '/learning-suite/activity/start',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { kind?: unknown; level?: unknown; labId?: unknown; forceNew?: unknown };
      if (body.kind === 'formula_cards') {
        return res.json(startOrResumeFormulaSession(db, { userId: user.id }));
      }
      if (body.kind === 'mental_math') {
        return res.json(
          startOrResumeMentalMathSession(db, {
            userId: user.id,
            level: body.level,
            generateQuestion: (level, seq) =>
              generateMentalMathQuestion(level as 1 | 2 | 3 | 4, seq),
            forceNew: body.forceNew === true,
          })
        );
      }
      if (body.kind === 'science_lab') {
        const labId = typeof body.labId === 'string' ? body.labId.trim() : '';
        if (!SCIENCE_VISUAL_LAB_IDS.includes(labId as ScienceVisualLabId)) {
          return res.status(400).json({ error: 'รหัสห้องทดลองวิทยาศาสตร์ไม่ถูกต้อง' });
        }
        const result = startOrResumeVisualLabSession(db, {
          userId: user.id,
          subject: 'science',
          labId,
          missionCount: 3,
          kind: 'science_supplement_lab',
          forceNew: body.forceNew === true,
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        return res.json(result);
      }
      return res.status(400).json({ error: 'ชนิดกิจกรรมไม่ถูกต้อง' });
    }
  );

  router.post(
    '/learning-suite/activity/flip',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { sessionId?: unknown; cardId?: unknown };
      const result = recordFormulaCardFlip(db, {
        userId: user.id,
        sessionId: body.sessionId,
        cardId: body.cardId,
        validCardIds: new Set(FORMULA_FLASHCARDS.map((c) => c.id)),
      });
      if (!result.ok) return res.status(result.status).json({ error: result.error, code: result.code });
      return res.json(result);
    }
  );

  router.post(
    '/learning-suite/activity/check',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        kind?: unknown;
        sessionId?: unknown;
        questionId?: unknown;
        selectedIndex?: unknown;
        labId?: unknown;
        missionId?: unknown;
        answer?: unknown;
      };
      if (body.kind === 'mental_math') {
        const result = checkMentalMathAnswer(db, {
          userId: user.id,
          sessionId: body.sessionId,
          questionId: body.questionId,
          selectedIndex: body.selectedIndex,
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error, code: result.code });
        return res.json(result);
      }
      if (body.kind === 'science_lab') {
        const labId = typeof body.labId === 'string' ? body.labId.trim() : '';
        if (!SCIENCE_VISUAL_LAB_IDS.includes(labId as ScienceVisualLabId)) {
          return res.status(400).json({ error: 'รหัสห้องทดลองวิทยาศาสตร์ไม่ถูกต้อง' });
        }
        const result = checkVisualLabMission(db, {
          userId: user.id,
          subject: 'science',
          labId,
          sessionId: body.sessionId,
          missionId: body.missionId,
          answer: body.answer,
          kind: 'science_supplement_lab',
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error, code: result.code });
        return res.json(result);
      }
      return res.status(400).json({ error: 'ชนิดกิจกรรมไม่ถูกต้อง' });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/flashcards/save
   * Requires the day's formula activity session; a card can only be newly
   * marked mastered after it was actually flipped in that session.
   * ========================================================================== */
  router.post(
    '/learning-suite/flashcards/save',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { masteredCardIds?: unknown; sessionId?: unknown };
      if (!Array.isArray(body.masteredCardIds)) {
        return res.status(400).json({ error: 'รูปแบบรายการการ์ดไม่ถูกต้อง' });
      }
      const validIds = new Set(FORMULA_FLASHCARDS.map((c) => c.id));
      const cleanIds = Array.from(
        new Set(
          body.masteredCardIds.filter((x): x is string => typeof x === 'string' && validIds.has(x))
        )
      );

      const nowIso = new Date().toISOString();
      let coinsAwarded = 0;
      let nextProgress: UserLearningSuiteProgress;
      let flippedCardIds: string[] = [];

      try {
        db.exec('BEGIN IMMEDIATE');
        const flipped = getFormulaFlippedCardIds(db, {
          userId: user.id,
          sessionId: body.sessionId,
        });
        if (!flipped.ok) {
          db.exec('ROLLBACK');
          return res
            .status(flipped.status)
            .json({ error: flipped.error, code: flipped.code, coinsAwarded: 0 });
        }
        flippedCardIds = Array.from(flipped.flippedCardIds);
        const current = getUserSuiteProgress(db, user.id);
        const alreadyMastered = new Set(current.masteredFlashcardIds);
        const unflipped = cleanIds.filter(
          (id) => !alreadyMastered.has(id) && !flipped.flippedCardIds.has(id)
        );
        if (unflipped.length > 0) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: 'ต้องเปิดพลิกการ์ดดูก่อนจึงจะบันทึกว่าจำแม่นได้',
            code: 'CARD_NOT_FLIPPED',
            unflippedCardIds: unflipped,
            coinsAwarded: 0,
          });
        }
        const claimed = new Set(current.flashcardMilestonesClaimed);

        if (cleanIds.length >= 12 && !claimed.has(12)) {
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: 30,
            sourceLabel: 'จำสูตรคณิต–วิทย์ครบ 12 การ์ด',
            detail: 'โบนัสทบทวนการ์ดสูตรสำคัญ ม.1 ครบครึ่งทาง (12/24 การ์ด)',
            relatedRunId: 'fc_milestone_12',
            nowIso,
          });
          coinsAwarded += r.awarded;
          claimed.add(12);
        }

        if (cleanIds.length >= FORMULA_FLASHCARDS.length && !claimed.has(24)) {
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: 50,
            sourceLabel: 'จำสูตรคณิต–วิทย์ครบทั้ง 24 การ์ด',
            detail: 'โบนัสความสำเร็จทบทวนการ์ดสูตร ม.1 ครบทุกใบ!',
            relatedRunId: 'fc_milestone_24',
            nowIso,
          });
          coinsAwarded += r.awarded;
          claimed.add(24);
        }

        nextProgress = saveUserSuiteProgress(db, {
          ...current,
          masteredFlashcardIds: cleanIds,
          flashcardMilestonesClaimed: Array.from(claimed),
        });
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'บันทึกความคืบหน้าการ์ดสูตรไม่สำเร็จ',
        });
      }

      return res.json({ ok: true, progress: nextProgress, coinsAwarded, flippedCardIds });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mental-math/finish
   * Score/streak/level come from the locked answers in the server sprint
   * session; correctCount/attemptedCount/maxStreak from the client are
   * ignored. Claiming is atomic — concurrent finishes award coins once.
   * ========================================================================== */
  router.post(
    '/learning-suite/mental-math/finish',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { sessionId?: unknown };
      if (!body.sessionId) {
        return res.status(400).json({
          error: 'ต้องเริ่มรอบคิดเลขเร็วจากชุดที่เซิร์ฟเวอร์ออกให้ก่อน',
          code: 'ACTIVITY_SESSION_REQUIRED',
          coinsAwarded: 0,
        });
      }
      const nowIso = new Date().toISOString();
      const todayKey = getBangkokDateKey(new Date());
      try {
        const claim = claimMentalMathFinish(
          db,
          { userId: user.id, sessionId: body.sessionId },
          (score) => {
            const current = getUserSuiteProgress(db, user.id);
            const runsToday =
              current.mentalMathRewardedDate === todayKey
                ? current.mentalMathRewardedRunsToday
                : 0;
            let awarded = 0;
            // Reward up to 3 sprint sessions per day, capped at 30 coins per run
            if (score.correctCount >= 5 && runsToday < 3) {
              const calcCoins = Math.min(
                30,
                Math.max(10, Math.round(score.correctCount * 1.5 + score.maxStreak * 0.5))
              );
              const r = creditWalletAndLedger(db, {
                userId: user.id,
                displayName: user.displayName,
                coins: calcCoins,
                sourceLabel: `คิดเลขเร็ว 2 นาที (ระดับ ${score.level})`,
                detail: `ตอบถูก ${score.correctCount}/${score.attemptedCount} ข้อ · ต่อเนื่องสูงสุด ${score.maxStreak} ข้อ`,
                relatedRunId: `mm_${String(body.sessionId)}`,
                nowIso,
              });
              awarded = r.awarded;
            }
            saveUserSuiteProgress(db, {
              ...current,
              mentalMathBestScore: Math.max(current.mentalMathBestScore, score.correctCount),
              mentalMathTotalRuns: current.mentalMathTotalRuns + 1,
              mentalMathRewardedDate: todayKey,
              mentalMathRewardedRunsToday: awarded > 0 ? runsToday + 1 : runsToday,
            });
            return awarded;
          }
        );
        if (!claim.ok) {
          return res
            .status(claim.status)
            .json({ error: claim.error, code: claim.code, coinsAwarded: 0 });
        }
        return res.json({
          ok: true,
          progress: getUserSuiteProgress(db, user.id),
          coinsAwarded: claim.claimed ? claim.score.coinsAwarded : 0,
          alreadyCompleted: !claim.claimed,
          correctCount: claim.score.correctCount,
          attemptedCount: claim.score.attemptedCount,
          maxStreak: claim.score.maxStreak,
          level: claim.score.level,
        });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'บันทึกผลคิดเลขเร็วไม่สำเร็จ',
        });
      }
    }
  );

  /* ==========================================================================
   * Smart Mistake Fixer (check / record / hydrate further below)
   *
   * Remaining holes after the first-answer audit fix, closed here:
   * 1. hydrate used to send correctIndex + explanation before answering.
   *    It now sends neither; check reveals them only after locking.
   * 2. record accepted ANY bank question id, so a student could farm
   *    graduation/coins on questions they never got wrong. Bank questions
   *    now require server-side wrong-answer evidence for STUDENTs (403).
   *    The fixed public fallback trap set stays available without
   *    evidence (its answers are already in the client bundle), and
   *    non-student preview keeps the same exemption hydrate already had.
   * 3. There was no first-answer lock: wrong-then-correct the same day
   *    (after seeing the reveal) still built a streak. Today's first
   *    answer (Asia/Bangkok) is now locked in a table shared by check
   *    and record; progress/coins are applied exactly once per day via
   *    progress_applied_at, inside BEGIN IMMEDIATE, so same-day repeats
   *    and concurrent duplicate submissions cannot re-apply.
   * Graduation still needs correct answers on two different Bangkok
   * days: the daily lock makes a second applied answer the same day
   * impossible, and the legacy same-day streak guard is kept for
   * progress rows written before the lock table existed.
   * ========================================================================== */
  interface MistakeFixerLockedAnswer {
    questionId: string;
    selectedChoiceText: string;
    isCorrect: boolean;
    progressAppliedAt: string | null;
    alreadyAnswered: boolean;
  }
  interface MistakeFixerResolvedQuestion {
    questionId: string;
    choices: string[];
    correctChoiceText: string;
    explanationTh: string;
    isFallback: boolean;
  }
  class MistakeFixerHttpError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }

  const ensureMistakeFixerAnswerTable = () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS learning_suite_mistake_fixer_answers (
        user_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        bangkok_date TEXT NOT NULL,
        selected_choice_text TEXT NOT NULL,
        is_correct INTEGER NOT NULL,
        progress_applied_at TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, question_id, bangkok_date)
      );
    `);
  };

  const mistakeFixerFallbackById = new Map(
    MISTAKE_FIXER_FALLBACK_ITEMS.map((f) => [f.questionId, f])
  );

  /**
   * Resolve a question from the real bank (or the public fallback set) and
   * enforce the wrong-evidence gate. Throws MistakeFixerHttpError(403) for
   * unknown/inactive/not-practice-allowed ids and for bank questions the
   * student has no server-side wrong-answer evidence for, so the endpoint
   * cannot be used as an answer oracle for unseen questions.
   */
  const resolveMistakeFixerQuestion = (
    user: VerifiedExamPrincipal,
    progress: UserLearningSuiteProgress,
    questionId: string,
    bankById: ReturnType<typeof getProtectedQuestionsByIds>
  ): MistakeFixerResolvedQuestion => {
    const fallbackQ = mistakeFixerFallbackById.get(questionId);
    if (fallbackQ) {
      return {
        questionId,
        choices: fallbackQ.choices.map((c) => String(c).trim()),
        correctChoiceText: String(fallbackQ.choices[fallbackQ.correctIndex] ?? '').trim(),
        explanationTh: fallbackQ.explanationTh,
        isFallback: true,
      };
    }
    const bankQ = bankById.get(questionId);
    if (
      !bankQ ||
      !bankQ.active ||
      !Array.isArray(bankQ.choices) ||
      bankQ.choices.length < 4 ||
      typeof bankQ.correctIndex !== 'number' ||
      bankQ.correctIndex < 0 ||
      bankQ.correctIndex > 3 ||
      !isQuestionAllowedForUsage(db, bankQ, 'practice')
    ) {
      throw new MistakeFixerHttpError(403, 'ข้อนี้ไม่อยู่ในรายการติวซ่อมข้อผิดของคุณ');
    }
    if (user.role === 'STUDENT' && !getWrongEvidenceSet(user.id, progress).has(questionId)) {
      throw new MistakeFixerHttpError(
        403,
        'ข้อนี้ไม่มีหลักฐานว่าเคยตอบผิด จึงติวซ่อมข้อนี้ไม่ได้'
      );
    }
    return {
      questionId,
      choices: bankQ.choices.map((c) => String(c).trim()),
      correctChoiceText: String(bankQ.choices[bankQ.correctIndex] ?? '').trim(),
      explanationTh: bankQ.explanation || 'ทบทวนวิธีคิดจากคำตอบที่ถูกต้อง',
      isFallback: false,
    };
  };

  /**
   * Get-or-create today's locked first answer. Caller must already hold
   * BEGIN IMMEDIATE. A retry (check or record, any selected text) returns
   * the original locked answer; only a brand-new lock validates that the
   * submitted text is one of the real choices (400 otherwise, no lock).
   */
  const lockMistakeFixerFirstAnswer = (params: {
    userId: string;
    resolved: MistakeFixerResolvedQuestion;
    selectedChoiceText: string;
    bangkokDate: string;
    nowIso: string;
  }): MistakeFixerLockedAnswer => {
    const existing = db
      .prepare(
        `SELECT selected_choice_text, is_correct, progress_applied_at
         FROM learning_suite_mistake_fixer_answers
         WHERE user_id = ? AND question_id = ? AND bangkok_date = ?`
      )
      .get(params.userId, params.resolved.questionId, params.bangkokDate) as
      | { selected_choice_text: string; is_correct: number; progress_applied_at: string | null }
      | undefined;
    if (existing) {
      return {
        questionId: params.resolved.questionId,
        selectedChoiceText: existing.selected_choice_text,
        isCorrect: Boolean(existing.is_correct),
        progressAppliedAt: existing.progress_applied_at,
        alreadyAnswered: true,
      };
    }
    const selected = params.selectedChoiceText.trim();
    if (!selected || selected.length > 500 || !params.resolved.choices.includes(selected)) {
      throw new MistakeFixerHttpError(400, 'คำตอบที่ส่งมาไม่ใช่ตัวเลือกของข้อนี้');
    }
    const isCorrect = selected === params.resolved.correctChoiceText;
    db.prepare(
      `INSERT INTO learning_suite_mistake_fixer_answers
        (user_id, question_id, bangkok_date, selected_choice_text, is_correct, progress_applied_at, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      params.userId,
      params.resolved.questionId,
      params.bangkokDate,
      selected,
      isCorrect ? 1 : 0,
      params.nowIso
    );
    return {
      questionId: params.resolved.questionId,
      selectedChoiceText: selected,
      isCorrect,
      progressAppliedAt: null,
      alreadyAnswered: false,
    };
  };

  const mistakeFixerErrorResponse = (res: Response, err: unknown, fallback: string) => {
    if (err instanceof MistakeFixerHttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    const message = err instanceof Error ? err.message : fallback;
    // A second process holding the write lock must not double-apply;
    // ask the client to retry, by then the applied flag will be visible.
    if (/database is locked|database table is locked|SQLITE_BUSY/i.test(message)) {
      return res
        .status(409)
        .json({ error: 'กำลังบันทึกคำตอบอยู่ กรุณาลองอีกครั้ง', retryable: true });
    }
    return res.status(500).json({ error: message || fallback });
  };

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mistake-fixer/check
   * Judges + locks today's first answer, then reveals the correct choice
   * and explanation. Does not apply streak/coins (record does, once).
   * ========================================================================== */
  router.post(
    '/learning-suite/mistake-fixer/check',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { questionId?: unknown; selectedChoiceText?: unknown };
      const questionId =
        typeof body.questionId === 'string' ? body.questionId.trim().slice(0, 128) : '';
      const selectedChoiceText =
        typeof body.selectedChoiceText === 'string' ? body.selectedChoiceText : '';
      if (!questionId || !VALID_ID_REGEX.test(questionId)) {
        return res.status(400).json({ error: 'รหัสข้อสอบไม่ถูกต้อง' });
      }
      const now = new Date();
      const nowIso = now.toISOString();
      try {
        ensureMistakeFixerAnswerTable();
        db.exec('BEGIN IMMEDIATE');
        const progress = getUserSuiteProgress(db, user.id);
        const resolved = resolveMistakeFixerQuestion(
          user,
          progress,
          questionId,
          getProtectedQuestionsByIds(db, [questionId])
        );
        const locked = lockMistakeFixerFirstAnswer({
          userId: user.id,
          resolved,
          selectedChoiceText,
          bangkokDate: getBangkokDateKey(now),
          nowIso,
        });
        db.exec('COMMIT');
        return res.json({
          ok: true,
          questionId,
          selectedChoiceText: locked.selectedChoiceText,
          isCorrect: locked.isCorrect,
          correctChoiceText: resolved.correctChoiceText,
          explanationTh: resolved.explanationTh,
          alreadyAnswered: locked.alreadyAnswered,
        });
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore (no transaction active)
        }
        return mistakeFixerErrorResponse(res, err, 'ตรวจคำตอบติวซ่อมไม่สำเร็จ');
      }
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mistake-fixer/record
   * Applies streak/graduation/coins from the LOCKED first answers only,
   * exactly once per question per Bangkok day. A batch containing a
   * question without wrong-evidence is rejected whole (403, atomic).
   * ========================================================================== */
  router.post(
    '/learning-suite/mistake-fixer/record',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        results?: Array<{ questionId?: unknown; selectedChoiceText?: unknown }>;
      };

      if (!Array.isArray(body.results) || body.results.length === 0 || body.results.length > 20) {
        return res.status(400).json({ error: 'รายการผลติวซ่อมไม่ถูกต้อง' });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const todayKey = getBangkokDateKey(now);
      let newlyGraduatedCount = 0;
      let coinsAwarded = 0;
      let nextProgress: UserLearningSuiteProgress;
      const resultRows: Array<{
        questionId: string;
        selectedChoiceText: string;
        isCorrect: boolean;
        alreadyApplied: boolean;
        graduated: boolean;
      }> = [];

      try {
        ensureMistakeFixerAnswerTable();
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const mp = { ...current.mistakeProgress };
        const gradSet = new Set(current.graduatedMistakeIds);

        // ข้อเดียวกันในคำขอเดียวคิดครั้งเดียว (รายการแรกชนะ)
        const seenInRequest = new Set<string>();
        const deduped: Array<{ questionId: string; selectedChoiceText: string }> = [];
        for (const item of body.results) {
          const qid =
            typeof item?.questionId === 'string' ? item.questionId.trim().slice(0, 128) : '';
          if (!qid || !VALID_ID_REGEX.test(qid)) {
            throw new MistakeFixerHttpError(400, 'รหัสข้อสอบในรายการผลติวซ่อมไม่ถูกต้อง');
          }
          if (seenInRequest.has(qid)) continue;
          seenInRequest.add(qid);
          deduped.push({
            questionId: qid,
            selectedChoiceText:
              typeof item.selectedChoiceText === 'string' ? item.selectedChoiceText : '',
          });
        }

        const bankById = getProtectedQuestionsByIds(
          db,
          deduped.map((d) => d.questionId)
        );
        // Resolve + evidence-gate every item before locking/applying any,
        // so a forbidden question rejects the whole batch atomically.
        const resolvedById = new Map(
          deduped.map((d) => [
            d.questionId,
            resolveMistakeFixerQuestion(user, current, d.questionId, bankById),
          ])
        );

        for (const item of deduped) {
          const qid = item.questionId;
          const locked = lockMistakeFixerFirstAnswer({
            userId: user.id,
            resolved: resolvedById.get(qid)!,
            selectedChoiceText: item.selectedChoiceText,
            bangkokDate: todayKey,
            nowIso,
          });
          const prev = mp[qid] ?? {
            consecutiveCorrect: 0,
            totalAttempts: 0,
            graduated: gradSet.has(qid),
            lastPracticedAt: '',
          };
          if (locked.progressAppliedAt) {
            // ตอบซ้ำวันเดียวกัน / ส่งซ้ำ / ส่งพร้อมกัน: ไม่เพิ่มสตรีค
            // ไม่ปิดจุดอ่อนเพิ่ม และไม่จ่ายเหรียญซ้ำ
            resultRows.push({
              questionId: qid,
              selectedChoiceText: locked.selectedChoiceText,
              isCorrect: locked.isCorrect,
              alreadyApplied: true,
              graduated: prev.graduated || gradSet.has(qid),
            });
            continue;
          }
          // ปิดจุดอ่อนต้องถูกติดกันคนละวันเวลาไทย: ล็อกประจำวันกันการ
          // apply ซ้ำวันเดียวกันอยู่แล้ว ส่วน guard นี้กันแถวความก้าวหน้า
          // เดิม (ก่อนมีตารางล็อก) ที่ถูกวันนี้ไปแล้วไม่ให้สตรีคเพิ่มอีก
          const lastDateKey = prev.lastPracticedAt
            ? getBangkokDateKey(new Date(prev.lastPracticedAt))
            : '';
          const legacySameDayCorrect =
            locked.isCorrect && prev.consecutiveCorrect > 0 && lastDateKey === todayKey;
          const nextConsec = locked.isCorrect
            ? legacySameDayCorrect
              ? Math.min(2, prev.consecutiveCorrect)
              : Math.min(2, prev.consecutiveCorrect + 1)
            : 0;
          const wasGrad = prev.graduated || gradSet.has(qid);
          const nowGrad = wasGrad || nextConsec >= 2;
          if (nowGrad && !wasGrad) {
            newlyGraduatedCount++;
            gradSet.add(qid);
          }
          mp[qid] = {
            consecutiveCorrect: nextConsec,
            totalAttempts: prev.totalAttempts + 1,
            graduated: nowGrad,
            lastPracticedAt: nowIso,
          };
          db.prepare(
            `UPDATE learning_suite_mistake_fixer_answers
             SET progress_applied_at = ?
             WHERE user_id = ? AND question_id = ? AND bangkok_date = ?`
          ).run(nowIso, user.id, qid, todayKey);
          resultRows.push({
            questionId: qid,
            selectedChoiceText: locked.selectedChoiceText,
            isCorrect: locked.isCorrect,
            alreadyApplied: false,
            graduated: nowGrad,
          });
        }

        if (newlyGraduatedCount > 0) {
          const grant = Math.min(60, newlyGraduatedCount * 15);
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: grant,
            sourceLabel: 'ติวซ่อมข้อผิดปิดจุดอ่อนสำเร็จ',
            detail: `แก้ข้อผิดถูกติดกัน 2 รอบคนละวันและปิดจุดอ่อนได้เพิ่ม ${newlyGraduatedCount} ข้อ`,
            relatedRunId: `mf_${crypto.randomBytes(6).toString('hex')}`,
            nowIso,
          });
          coinsAwarded = r.awarded;
        }

        nextProgress = saveUserSuiteProgress(db, {
          ...current,
          mistakeProgress: mp,
          graduatedMistakeIds: Array.from(gradSet),
        });
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore (no transaction active)
        }
        return mistakeFixerErrorResponse(res, err, 'บันทึกผลติวซ่อมข้อผิดไม่สำเร็จ');
      }

      return res.json({
        ok: true,
        progress: nextProgress,
        newlyGraduatedCount,
        coinsAwarded,
        results: resultRows,
      });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/science-lab/complete
   * Supplementary science labs: server-issued 3-mission session, first
   * answer locked per mission; challengesCleared from the client is
   * ignored and a missing sessionId is a 400.
   * ========================================================================== */
  router.post(
    '/learning-suite/science-lab/complete',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { labId?: unknown; sessionId?: unknown };
      const labId =
        typeof body.labId === 'string' ? (body.labId.trim() as ScienceVisualLabId) : null;

      if (!labId || !SCIENCE_VISUAL_LAB_IDS.includes(labId)) {
        return res.status(400).json({ error: 'รหัสห้องทดลองวิทยาศาสตร์ไม่ถูกต้อง' });
      }
      if (!body.sessionId) {
        return res.status(400).json({
          error: 'ต้องเริ่มห้องทดลองจากชุดที่เซิร์ฟเวอร์ออกให้ก่อน',
          code: 'ACTIVITY_SESSION_REQUIRED',
          coinsAwarded: 0,
        });
      }

      const labMeta = SCIENCE_VISUAL_LABS.find((l) => l.id === labId)!;
      const nowIso = new Date().toISOString();
      let coinsAwarded = 0;
      let allLabsBonusAwarded = 0;
      let nextProgress: UserLearningSuiteProgress;

      try {
        const claim = claimVisualLabCompletion(
          db,
          {
            userId: user.id,
            subject: 'science',
            labId,
            sessionId: body.sessionId,
            kind: 'science_supplement_lab',
          },
          (score) =>
            creditWalletAndLedger(db, {
              userId: user.id,
              displayName: user.displayName,
              coins: SCIENCE_LAB_REWARD_COINS,
              sourceLabel: `ผ่านห้องทดลองวิทย์: ${labMeta.shortTitleTh}`,
              detail: `ตอบถูกครั้งแรก ${score.correctCount}/${score.totalQuestions} ใน ${labMeta.titleTh}`,
              relatedRunId: `scilab_${labId}`,
              nowIso,
            }).awarded
        );
        if (!claim.ok) {
          return res
            .status(claim.status)
            .json({ error: claim.error, code: claim.code, coinsAwarded: 0 });
        }
        coinsAwarded = claim.claimed ? claim.score.coinsAwarded : 0;

        db.exec('BEGIN IMMEDIATE');
        try {
          const current = getUserSuiteProgress(db, user.id);
          if (!claim.score.passed) {
            nextProgress = current;
          } else {
            const nextScienceLabs = {
              ...current.scienceLabs,
              [labId]: {
                passed: true,
                challengesCleared: Math.max(
                  current.scienceLabs[labId].challengesCleared,
                  claim.missionCount
                ),
                passedAt: current.scienceLabs[labId].passedAt || nowIso,
              },
            };
            const allCleared = SCIENCE_VISUAL_LAB_IDS.every((id) => nextScienceLabs[id].passed);
            let bonusClaimed = current.scienceAllCompletedBonusClaimed;
            if (allCleared && !bonusClaimed) {
              const rBonus = creditWalletAndLedger(db, {
                userId: user.id,
                displayName: user.displayName,
                coins: SCIENCE_ALL_LABS_BONUS_COINS,
                sourceLabel: 'โบนัสผ่านวิทยาศาสตร์สนุกครบ 3 ห้องทดลอง',
                detail: 'ผ่านครบวงจรไฟฟ้า ความหนาแน่น และข้างขึ้น-ข้างแรมแล้ว!',
                relatedRunId: 'scilab_all_bonus',
                nowIso,
              });
              allLabsBonusAwarded = rBonus.awarded;
              coinsAwarded += rBonus.awarded;
              bonusClaimed = true;
            }
            nextProgress = saveUserSuiteProgress(db, {
              ...current,
              scienceLabs: nextScienceLabs,
              scienceAllCompletedBonusClaimed: bonusClaimed,
            });
          }
          db.exec('COMMIT');
        } catch (err) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // ignore
          }
          throw err;
        }

        return res.json({
          ok: true,
          progress: nextProgress,
          passed: claim.score.passed,
          correctCount: claim.score.correctCount,
          totalQuestions: claim.score.totalQuestions,
          passMinCorrect: claim.score.passMinCorrect,
          alreadyCompleted: !claim.claimed,
          coinsAwarded,
          allLabsBonusAwarded,
        });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'บันทึกผลห้องทดลองวิทยาศาสตร์ไม่สำเร็จ',
        });
      }
    }
  );

  /* ==========================================================================
   * STUDENT: GET /api/learning-suite/extra-labs/progress
   * Sync Thai/Social & Aptitude Fun Lab stage stars across devices.
   * ========================================================================== */
  router.get(
    '/learning-suite/extra-labs/progress',
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const current = getUserSuiteProgress(db, user.id);
      return res.json({
        ok: true,
        records: current.extraFunLabRecords,
      });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/extra-labs/save
   * ========================================================================== */
  const allowedExtraStageSet = new Set<string>(EXTRA_FUN_LAB_STAGE_IDS);
  router.post(
    '/learning-suite/extra-labs/save',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        stageId?: unknown;
        drawSessionId?: unknown;
      };
      const stageId = typeof body.stageId === 'string' ? body.stageId.trim() : '';
      if (!stageId || !allowedExtraStageSet.has(stageId)) {
        return res.status(400).json({ error: 'รหัสด่าน Fun Lab ไม่ถูกต้อง' });
      }
      const drawSessionId = typeof body.drawSessionId === 'string' ? body.drawSessionId.trim() : '';
      const session = loadDrawSession(drawSessionId, user.id, 'extra_lab', stageId);
      if (!session || session.questionIds.length === 0) {
        return res.status(400).json({ error: 'ไม่พบชุดคำถามที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' });
      }

      const total = session.questionIds.length;
      const score = session.questionIds.reduce((acc, qid) => {
        const entry = session.answers[qid];
        return acc + (entry?.locked && entry.isCorrect ? 1 : 0);
      }, 0);

      if (session.savedAt) {
        const current = getUserSuiteProgress(db, user.id);
        return res.json({
          ok: true,
          score,
          total,
          alreadySaved: true,
          records: current.extraFunLabRecords,
        });
      }

      const nowIso = new Date().toISOString();
      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const merged = mergeExtraFunLabRecord(
          current.extraFunLabRecords[stageId],
          score,
          total,
          nowIso
        );
        const nextProgress = saveUserSuiteProgress(db, {
          ...current,
          extraFunLabRecords: {
            ...current.extraFunLabRecords,
            [stageId]: merged,
          },
        });
        db.prepare('UPDATE learning_suite_draw_sessions SET saved_at = ? WHERE id = ?').run(
          nowIso,
          session.id
        );
        db.exec('COMMIT');
        return res.json({
          ok: true,
          score,
          total,
          records: nextProgress.extraFunLabRecords,
        });
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'บันทึกดาว Fun Lab ไม่สำเร็จ',
        });
      }
    }
  );


  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/extra-labs/draw
   * Serves real, unseen-first questions directly from protected_questions for
   * Thai/Social & Aptitude Fun Labs (the client only stores blank metadata).
   * ========================================================================== */
  const EXTRA_FUN_LAB_STAGE_SPECS: Record<
    string,
    { subject: 'thai' | 'social' | 'aptitude'; keywords: string[] }
  > = {
    thai_sound: {
      subject: 'thai',
      keywords: ['ไตรยางศ์', 'อักษร', 'วรรณยุกต์', 'มาตรา', 'ตัวสะกด', 'ควบกล้ำ', 'พยางค์'],
    },
    thai_royal: {
      subject: 'thai',
      keywords: ['ราชาศัพท์', 'ทรง', 'สุภาพ', 'บุพบท', 'สันธาน', 'คำซ้อน', 'สมาส', 'สนธิ', 'ชนิดของคำ'],
    },
    thai_idiom: {
      subject: 'thai',
      keywords: ['สำนวน', 'สุภาษิต', 'คำพังเพย', 'กลอน', 'กาพย์', 'โคลง', 'ฉันทลักษณ์', 'ภาพพจน์', 'จับใจความ', 'โดยนัย'],
    },
    soc_geo: {
      subject: 'social',
      keywords: ['ภูมิศาสตร์', 'แผนที่', 'มาตราส่วน', 'ทิศ', 'ภาค', 'ละติจูด', 'ลองจิจูด', 'อาเซียน', 'มรสุม'],
    },
    soc_hist: {
      subject: 'social',
      keywords: ['ประวัติศาสตร์', 'สุโขทัย', 'อยุธยา', 'ธนบุรี', 'รัตนโกสินทร์', 'รัชกาล', 'พ.ศ.', 'ค.ศ.', 'ราชธานี'],
    },
    soc_civic: {
      subject: 'social',
      keywords: ['หน้าที่พลเมือง', 'เศรษฐศาสตร์', 'อำนาจ', 'สิทธิ', 'สหกรณ์', 'พอเพียง', 'ภาษี', 'อุปสงค์', 'ปัจจัย'],
    },
    apt_series: {
      subject: 'aptitude',
      keywords: ['อนุกรม', 'แบบรูป', 'จำนวนถัดไป', 'ลำดับ', 'เลขถัดไป', 'พจน์', 'pattern', 'series'],
    },
    apt_spatial: {
      subject: 'aptitude',
      keywords: ['มิติสัมพันธ์', 'ลูกเต๋า', 'พับ', 'รูปคลี่', 'หมุน', 'เงา', 'ภาพ', 'นับ', 'ลูกบาศก์', 'สมมาตร'],
    },
    apt_analogy: {
      subject: 'aptitude',
      keywords: ['อุปมา', 'คู่คำ', 'สัมพันธ์', 'หมวด', 'เปรียบเทียบ', 'เหมือนกับ', 'เช่นเดียวกับ', 'analogy'],
    },
    apt_logic: {
      subject: 'aptitude',
      keywords: ['ตรรกะ', 'เงื่อนไข', 'สรุป', 'จริง', 'เท็จ', 'ถ้า', 'อันดับ', 'สูงกว่า', 'หนักกว่า', 'มากกว่า'],
    },
    apt_calendar: {
      subject: 'aptitude',
      keywords: ['ปฏิทิน', 'วัน', 'นาฬิกา', 'เข็ม', 'คิว', 'แถว', 'เสา', 'ระยะห่าง', 'จับมือ', 'รอบ'],
    },
    apt_quant: {
      subject: 'aptitude',
      keywords: ['สัญลักษณ์', 'นิยาม', 'แทน', 'เครื่องจักร', 'รหัส', 'ปริศนา', 'อายุ', 'หัว', 'ขา', 'เหรียญ'],
    },
  };

  const secureShuffle = <T,>(arr: T[]): T[] => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  type RawProtectedRow = {
    id: string;
    subject: string;
    topic: string;
    subtopic: string | null;
    difficulty: string | null;
    question_text: string;
    choices_json: string;
    correct_index: number;
    hint: string | null;
    explanation: string | null;
    illustration_type: string | null;
    illustration_data_json: string | null;
  };

  const pickUnseenFirst = <T extends { id: string; question_text?: string }>(
    candidates: T[],
    exposureMap: ReturnType<typeof getStudentQuestionExposureMap>,
    limit: number
  ): { picked: T[]; unseenCount: number } => {
    const unseen = secureShuffle(candidates.filter((c) => !exposureMap.has(c.id)));
    const seenSorted = secureShuffle(candidates.filter((c) => exposureMap.has(c.id))).sort(
      (a, b) => {
        const ea = exposureMap.get(a.id);
        const eb = exposureMap.get(b.id);
        const cntDiff = (ea?.seenCount ?? 1) - (eb?.seenCount ?? 1);
        if (cntDiff !== 0) return cntDiff;
        return (ea?.lastSeenOrder ?? 0) - (eb?.lastSeenOrder ?? 0);
      }
    );
    const picked: T[] = [];
    for (const candidate of [...unseen, ...seenSorted]) {
      if (picked.length >= limit) break;
      if (
        candidate.question_text &&
        picked.some(
          (kept) =>
            kept.question_text &&
            areQuestionStemsNearDuplicates(kept.question_text, candidate.question_text!)
        )
      ) {
        continue;
      }
      picked.push(candidate);
    }
    return { picked, unseenCount: unseen.length };
  };

  router.post(
    '/learning-suite/extra-labs/draw',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { stageId?: unknown; count?: unknown };
      const stageId = typeof body.stageId === 'string' ? body.stageId.trim() : '';
      const spec = EXTRA_FUN_LAB_STAGE_SPECS[stageId];
      if (!spec) {
        return res.status(400).json({ error: 'รหัสด่าน Fun Lab ไม่ถูกต้อง' });
      }
      const requested = Math.max(1, Math.min(12, Math.round(Number(body.count) || 8)));

      // Never serve above-grade questions: a P4/P5 student only draws
      // from their own grade or below (admins may preview any pool).
      let allowedGrades: GradeLevel[] = ['P4', 'P5', 'P6'];
      if (user.role === 'STUDENT') {
        const grade = await resolveStudentGradeFromTurso(db, user);
        if (!grade) {
          return res.status(403).json({
            error: 'ยังไม่พบระดับชั้นของบัญชีนี้ในระบบ กรุณาแจ้งผู้ดูแลระบบก่อนเริ่มด่าน',
            code: 'GRADE_NOT_RECORDED',
          });
        }
        allowedGrades = grade === 'P4' ? ['P4'] : grade === 'P5' ? ['P4', 'P5'] : ['P4', 'P5', 'P6'];
      }
      const gradePlaceholders = allowedGrades.map(() => '?').join(', ');
      const rows = db
        .prepare(
          `SELECT id, subject, topic, subtopic, difficulty, question_text, choices_json, correct_index,
                  hint, explanation, illustration_type, illustration_data_json, grade_level
           FROM protected_questions
           WHERE active = 1 AND subject = ? AND grade_level IN (${gradePlaceholders})`
        )
        .all(spec.subject, ...allowedGrades) as Array<RawProtectedRow & { grade_level: string }>;

      const decisions = getAutomaticQuestionDecisions(db);
      const validRows = rows.filter((r) => {
        if (!decisions.get(r.id)?.practiceEligible) return false;
        if (!r.question_text || !r.choices_json) return false;
        if (typeof r.correct_index !== 'number' || r.correct_index < 0 || r.correct_index > 3) return false;
        try {
          const parsed = JSON.parse(r.choices_json);
          return Array.isArray(parsed) && parsed.length === 4;
        } catch {
          return false;
        }
      });

      const keywordMatched = validRows.filter((r) => {
        const blob = `${r.topic || ''} ${r.subtopic || ''} ${r.question_text || ''}`.toLowerCase();
        return spec.keywords.some((kw) => blob.includes(kw.toLowerCase()));
      });
      const pool = keywordMatched.length >= requested ? keywordMatched : validRows;

      const exposureMap = getStudentQuestionExposureMap(db, user.id);
      const { picked, unseenCount } = pickUnseenFirst(pool, exposureMap, requested);
      if (picked.length === 0) {
        return res.status(404).json({ error: 'ยังไม่พบข้อสอบในหมวดนี้' });
      }

      // Record globally so subsequent draws & exams rotate fresh unseen questions
      const pickedIds = picked.map((r) => r.id);
      recordStudentSeenQuestions(db, user.id, pickedIds);
      const { drawSessionId, drawSessionExpiresAt, choiceOrders } = createDrawSession(
        user.id,
        'extra_lab',
        stageId,
        pickedIds
      );

      const questions = picked.map((r) => {
        const choices = (JSON.parse(r.choices_json) as string[]).slice(0, 4);
        let illData: Record<string, unknown> | null = null;
        if (r.illustration_data_json) {
          try {
            illData = JSON.parse(r.illustration_data_json) as Record<string, unknown>;
          } catch {
            illData = null;
          }
        }
        const enriched = withMathScienceIllustration({
          id: r.id,
          subject: r.subject as SubjectKey,
          topic: r.topic || '',
          subtopic: r.subtopic || '',
          question: r.question_text,
          choices,
          correctIndex: r.correct_index,
          illustration_type: (r.illustration_type || 'none') as IllustrationType,
          illustration_data: illData ?? undefined,
        });
        return {
          id: r.id,
          subject: r.subject,
          topic: r.topic || '',
          subtopic: r.subtopic || '',
          difficulty: r.difficulty || 'NORMAL',
          question: r.question_text,
          choices: displayedChoices(r.id, choices, choiceOrders),
          hint: sanitizeHint(r.id, r.hint || '', choices[r.correct_index], r.subject, r.question_text),
          illustration_type: enriched.illustration_type || 'none',
          illustration_data: enriched.illustration_data || undefined,
        };
      });

      return res.json({
        ok: true,
        drawSessionId,
        drawSessionExpiresAt,
        stageId,
        poolTotal: pool.length,
        unseenRemaining: Math.max(0, unseenCount - picked.filter((p) => !exposureMap.has(p.id)).length),
        questions,
      });
    }
  );

  /* ==========================================================================
   * STUDENT: 30-Day M.1 & O-NET Sprint Campaign
   * GET  /api/learning-suite/sprint30/progress
   * POST /api/learning-suite/sprint30/draw
   * POST /api/learning-suite/sprint30/save
   * ========================================================================== */
  router.get(
    '/learning-suite/sprint30/progress',
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      if (!(await sprint30GradeAllowed(req, res))) return;
      const user = req.verifiedPrincipal!;
      const current = getUserSuiteProgress(db, user.id);
      return res.json({
        ok: true,
        records: current.sprint30Records,
      });
    }
  );

  router.post(
    '/learning-suite/sprint30/draw',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      if (!(await sprint30GradeAllowed(req, res))) return;
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { day?: unknown };
      const spec = getSprint30DaySpec(Number(body.day));
      if (!spec) {
        return res.status(400).json({ error: 'หมายเลขวันที่ภารกิจ 30 วันไม่ถูกต้อง (ต้องอยู่ระหว่าง 1–30)' });
      }

      const subjectList = spec.subjects;
      const placeholders = subjectList.map(() => '?').join(', ');
      const allRows = db
        .prepare(
          `SELECT id, subject, topic, subtopic, difficulty, question_text, choices_json, correct_index,
                  hint, explanation, illustration_type, illustration_data_json, source_tag
           FROM protected_questions
           WHERE active = 1 AND subject IN (${placeholders})`
        )
        .all(...subjectList) as Array<RawProtectedRow & { source_tag: string | null }>;

      const decisions = getAutomaticQuestionDecisions(db);
      const validRows = allRows.filter((r) => {
        if (!decisions.get(r.id)?.examEligible) return false;
        if (!r.question_text || !r.choices_json) return false;
        if (typeof r.correct_index !== 'number' || r.correct_index < 0 || r.correct_index > 3) return false;
        try {
          const parsed = JSON.parse(r.choices_json);
          return Array.isArray(parsed) && parsed.length === 4;
        } catch {
          return false;
        }
      });

      const isOnetRow = (r: { id: string; source_tag: string | null }) =>
        r.id.toLowerCase().includes('onet') || String(r.source_tag || '').toLowerCase().includes('onet');

      const exposureMap = getStudentQuestionExposureMap(db, user.id);
      let selectedRows: typeof validRows = [];
      let poolTotal = 0;
      let unseenTotal = 0;

      if (spec.mode === 'onet') {
        const onetPool = validRows.filter(isOnetRow);
        const pool = onetPool.length >= spec.questionCount ? onetPool : validRows;
        poolTotal = pool.length;
        const { picked, unseenCount } = pickUnseenFirst(pool, exposureMap, spec.questionCount);
        selectedRows = picked;
        unseenTotal = unseenCount;
      } else if (spec.mode === 'm1') {
        const m1Pool = validRows.filter((r) => !isOnetRow(r));
        const pool = m1Pool.length >= spec.questionCount ? m1Pool : validRows;
        poolTotal = pool.length;
        const { picked, unseenCount } = pickUnseenFirst(pool, exposureMap, spec.questionCount);
        selectedRows = picked;
        unseenTotal = unseenCount;
      } else {
        // mixed_boss: 50% real O-NET + 50% M.1 entrance unseen-first
        const halfOnet = Math.floor(spec.questionCount / 2);
        const halfM1 = spec.questionCount - halfOnet;
        const onetPool = validRows.filter(isOnetRow);
        const m1Pool = validRows.filter((r) => !isOnetRow(r));
        const onetRes = pickUnseenFirst(onetPool, exposureMap, halfOnet);
        const usedIds = new Set(onetRes.picked.map((p) => p.id));
        const m1Filtered = m1Pool.filter((r) => !usedIds.has(r.id));
        const m1Res = pickUnseenFirst(m1Filtered, exposureMap, halfM1);
        selectedRows = secureShuffle([...onetRes.picked, ...m1Res.picked]);
        if (selectedRows.length < spec.questionCount) {
          const pickedSet = new Set(selectedRows.map((p) => p.id));
          const extra = pickUnseenFirst(validRows.filter((r) => !pickedSet.has(r.id)), exposureMap, spec.questionCount - selectedRows.length);
          selectedRows = secureShuffle([...selectedRows, ...extra.picked]);
        }
        poolTotal = validRows.length;
        unseenTotal = onetRes.unseenCount + m1Res.unseenCount;
      }

      if (selectedRows.length === 0) {
        return res.status(404).json({ error: 'ยังไม่พบข้อสอบในชุดวันนี้' });
      }

      const selectedIds = selectedRows.map((r) => r.id);
      recordStudentSeenQuestions(db, user.id, selectedIds);
      const { drawSessionId, drawSessionExpiresAt, choiceOrders } = createDrawSession(
        user.id,
        'sprint30',
        String(spec.day),
        selectedIds
      );

      const questions = selectedRows.map((r) => {
        const choices = (JSON.parse(r.choices_json) as string[]).slice(0, 4);
        let illData: Record<string, unknown> | null = null;
        if (r.illustration_data_json) {
          try {
            illData = JSON.parse(r.illustration_data_json) as Record<string, unknown>;
          } catch {
            illData = null;
          }
        }
        const enriched = withMathScienceIllustration({
          id: r.id,
          subject: r.subject as SubjectKey,
          topic: r.topic || '',
          subtopic: r.subtopic || '',
          question: r.question_text,
          choices,
          correctIndex: r.correct_index,
          illustration_type: (r.illustration_type || 'none') as IllustrationType,
          illustration_data: illData ?? undefined,
        });
        return {
          id: r.id,
          subject: r.subject,
          topic: r.topic || '',
          subtopic: r.subtopic || '',
          difficulty: r.difficulty || 'NORMAL',
          question: r.question_text,
          choices: displayedChoices(r.id, choices, choiceOrders),
          hint: sanitizeHint(r.id, r.hint || '', choices[r.correct_index], r.subject, r.question_text),
          illustration_type: enriched.illustration_type || 'none',
          illustration_data: enriched.illustration_data || undefined,
          sourceTag: isOnetRow(r) ? 'O-NET ป.6' : 'สอบเข้า ม.1',
          trapKeywords: detectTrapKeywords(r.question_text),
        };
      });

      return res.json({
        ok: true,
        drawSessionId,
        drawSessionExpiresAt,
        day: spec.day,
        poolTotal,
        unseenRemaining: Math.max(0, unseenTotal - selectedRows.filter((r) => !exposureMap.has(r.id)).length),
        questions,
      });
    }
  );

  router.post(
    '/learning-suite/sprint30/save',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      if (!(await sprint30GradeAllowed(req, res))) return;
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        day?: unknown;
        drawSessionId?: unknown;
        elapsedSec?: unknown;
        trapsSpotted?: unknown;
      };
      const spec = getSprint30DaySpec(Number(body.day));
      if (!spec) {
        return res.status(400).json({ error: 'หมายเลขวันที่ภารกิจ 30 วันไม่ถูกต้อง' });
      }
      const drawSessionId = typeof body.drawSessionId === 'string' ? body.drawSessionId.trim() : '';
      const session = loadDrawSession(drawSessionId, user.id, 'sprint30', String(spec.day));
      if (!session || session.questionIds.length === 0) {
        return res.status(400).json({ error: 'ไม่พบชุดคำถามที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' });
      }
      const total = session.questionIds.length;
      const score = session.questionIds.reduce((acc, qid) => {
        const entry = session.answers[qid];
        return acc + (entry?.locked && entry.isCorrect ? 1 : 0);
      }, 0);
      const elapsedSec = Math.max(1, Math.min(3600, Math.round(Number(body.elapsedSec) || 60)));
      const trapsSpotted = Math.max(0, Math.min(30, Math.round(Number(body.trapsSpotted) || 0)));
      const key = String(spec.day);

      if (session.savedAt) {
        const current = getUserSuiteProgress(db, user.id);
        return res.json({
          ok: true,
          score,
          total,
          alreadySaved: true,
          record: current.sprint30Records[key],
          records: current.sprint30Records,
        });
      }

      const nowIso = new Date().toISOString();
      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const merged = mergeSprint30Record(
          current.sprint30Records[key],
          spec.day,
          score,
          total,
          elapsedSec,
          trapsSpotted,
          nowIso
        );
        const nextProgress = saveUserSuiteProgress(db, {
          ...current,
          sprint30Records: {
            ...current.sprint30Records,
            [key]: merged,
          },
        });
        db.prepare('UPDATE learning_suite_draw_sessions SET saved_at = ? WHERE id = ?').run(
          nowIso,
          session.id
        );
        db.exec('COMMIT');
        return res.json({
          ok: true,
          score,
          total,
          record: merged,
          records: nextProgress.sprint30Records,
        });
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'บันทึกผลภารกิจ 30 วันไม่สำเร็จ',
        });
      }
    }
  );

  /* ==========================================================================
   * STUDENT: Server-issued Draw Session Check & 50/50 Lifeline
   * POST /api/learning-suite/draw-sessions/:drawSessionId/check
   * POST /api/learning-suite/draw-sessions/:drawSessionId/lifeline
   * ========================================================================== */
  router.post(
    '/learning-suite/draw-sessions/:drawSessionId/check',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const drawSessionId = (req.params.drawSessionId || '').trim();
      // Peek only to learn the session kind for the async grade gate;
      // the authoritative state is reloaded inside the transaction
      // below, after the await, so a concurrent request that locked
      // an answer in the meantime always wins.
      const peek = loadDrawSession(drawSessionId, user.id);
      if (!peek) {
        return res.status(400).json({ error: 'ไม่พบชุดคำถามที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' });
      }
      if (peek.kind === 'sprint30' && !(await sprint30GradeAllowed(req, res))) return;
      const body = (req.body ?? {}) as { questionId?: unknown; selectedIndex?: unknown };
      const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
      const selectedIndex = Number(body.selectedIndex);
      if (!questionId || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
        return res.status(400).json({ error: 'คำตอบไม่ถูกต้อง' });
      }
      const outcome = withImmediateTransaction(
        db,
        (): { status: number; body: Record<string, unknown> } => {
          const session = loadDrawSession(drawSessionId, user.id);
          if (!session) {
            return {
              status: 400,
              body: { error: 'ไม่พบชุดคำถามที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' },
            };
          }
          if (!session.questionIds.includes(questionId)) {
            return {
              status: 400,
              body: { error: 'ข้อสอบนี้ไม่ได้อยู่ในชุดคำถามที่ระบบสุ่มให้' },
            };
          }
          const q = getProtectedQuestionsByIds(db, [questionId]).get(questionId);
          if (!q || !q.active) {
            return { status: 404, body: { error: 'ไม่พบข้อสอบนี้ในคลัง' } };
          }

          const existing = session.answers[questionId];
          if (existing?.locked) {
            // First locked answer always wins, even against a
            // concurrent duplicate request with a different choice.
            return {
              status: 200,
              body: {
                ok: true,
                questionId,
                selectedIndex: existing.selectedIndex,
                isCorrect: existing.isCorrect,
                correctIndex: displayedCorrectIndex(session, questionId, q.correctIndex),
                explanation: q.explanation || '',
                alreadyAnswered: true,
              },
            };
          }

          const isCorrect =
            selectedIndex === displayedCorrectIndex(session, questionId, q.correctIndex);
          const nowIso = new Date().toISOString();
          session.answers[questionId] = {
            selectedIndex,
            isCorrect,
            attempts: 1,
            eliminatedChoices: isCorrect ? [] : [selectedIndex],
            locked: true,
            answeredAt: nowIso,
          };
          saveDrawSessionAnswers(session.id, session.answers);
          if (!isCorrect) {
            recordWrongEvidence(user.id, [questionId]);
          }

          return {
            status: 200,
            body: {
              ok: true,
              questionId,
              selectedIndex,
              isCorrect,
              correctIndex: displayedCorrectIndex(session, questionId, q.correctIndex),
              explanation: q.explanation || '',
            },
          };
        }
      );
      return res.status(outcome.status).json(outcome.body);
    }
  );

  router.post(
    '/learning-suite/draw-sessions/:drawSessionId/lifeline',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const drawSessionId = (req.params.drawSessionId || '').trim();
      // Peek only for the async grade gate; authoritative state is
      // reloaded inside the transaction after the await, so the
      // 50/50 can be claimed exactly once per session even when two
      // requests race on different questions.
      const peek = loadDrawSession(drawSessionId, user.id);
      if (!peek) {
        return res.status(400).json({ error: 'ไม่พบชุดคำถามที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' });
      }
      if (peek.kind === 'sprint30' && !(await sprint30GradeAllowed(req, res))) return;
      const body = (req.body ?? {}) as { questionId?: unknown };
      const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
      if (!questionId) {
        return res.status(400).json({ error: 'ข้อสอบนี้ไม่ได้อยู่ในชุดคำถามที่ระบบสุ่มให้' });
      }
      const outcome = withImmediateTransaction(
        db,
        (): { status: number; body: Record<string, unknown> } => {
          const session = loadDrawSession(drawSessionId, user.id);
          if (!session) {
            return {
              status: 400,
              body: { error: 'ไม่พบชุดคำถามที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' },
            };
          }
          if (!session.questionIds.includes(questionId)) {
            return {
              status: 400,
              body: { error: 'ข้อสอบนี้ไม่ได้อยู่ในชุดคำถามที่ระบบสุ่มให้' },
            };
          }
          if (session.lifelineUsedQuestionId) {
            return { status: 409, body: { error: 'ใช้ตัวช่วย 50/50 ในรอบนี้ไปแล้ว' } };
          }
          if (session.answers[questionId]?.locked) {
            return {
              status: 409,
              body: { error: 'ตอบข้อนี้ไปแล้ว ไม่สามารถใช้ตัวช่วยได้' },
            };
          }
          const q = getProtectedQuestionsByIds(db, [questionId]).get(questionId);
          if (!q || !q.active) {
            return { status: 404, body: { error: 'ไม่พบข้อสอบนี้ในคลัง' } };
          }
          const wrongIndices = secureShuffle(
            [0, 1, 2, 3].filter(
              (idx) => idx !== displayedCorrectIndex(session, questionId, q.correctIndex)
            )
          )
            .slice(0, 2)
            .sort((a, b) => a - b);
          db.prepare(
            'UPDATE learning_suite_draw_sessions SET lifeline_used_question_id = ? WHERE id = ?'
          ).run(questionId, session.id);

          return {
            status: 200,
            body: {
              ok: true,
              questionId,
              eliminatedIndices: wrongIndices,
            },
          };
        }
      );
      return res.status(outcome.status).json(outcome.body);
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mistake-fixer/hydrate
   * Hydrates real wrong-book question IDs from protected_questions so Smart
   * Mistake Fixer drills actual missed questions instead of repeating fallbacks.
   * For STUDENT role, requires server-side wrong-answer evidence (exposure alone
   * must never unlock answer keys). The response carries NO correctIndex and
   * NO explanation: check reveals them only after today's first answer is
   * locked. Mixed batches return only the evidenced subset; a batch where
   * every requested id lacks evidence is blocked with 403.
   * ========================================================================== */
  router.post(
    '/learning-suite/mistake-fixer/hydrate',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        entries?: Array<{ questionId?: unknown; wrongCount?: unknown }>;
      };
      const rawEntries = Array.isArray(body.entries) ? body.entries.slice(0, 40) : [];
      const currentProgress = getUserSuiteProgress(db, user.id);
      const graduated = new Set(currentProgress.graduatedMistakeIds);

      const countMap = new Map<string, number>();
      for (const e of rawEntries) {
        if (!e || typeof e !== 'object') continue;
        const qid = typeof e.questionId === 'string' ? e.questionId.trim() : '';
        if (!qid || !VALID_ID_REGEX.test(qid) || graduated.has(qid)) continue;
        const wc = Math.max(1, Math.min(99, Math.round(Number(e.wrongCount) || 1)));
        countMap.set(qid, Math.max(countMap.get(qid) ?? 0, wc));
      }

      const ids = Array.from(countMap.keys());
      if (ids.length === 0) {
        return res.json({ ok: true, items: [] });
      }

      const wrongEvidenceIds =
        user.role === 'STUDENT' ? getWrongEvidenceSet(user.id, currentProgress) : null;
      const allowedIds = wrongEvidenceIds ? ids.filter((id) => wrongEvidenceIds.has(id)) : ids;
      if (allowedIds.length === 0) {
        return res.status(403).json({
          error: 'ข้อที่ขอไม่มีหลักฐานว่าเคยตอบผิด จึงโหลดข้อติวซ่อมไม่ได้',
          items: [],
        });
      }

      // ข้อที่ล็อกคำตอบแรกของวันนี้ (เวลาไทย) แล้ว ให้ panel ข้ามไปก่อน
      ensureMistakeFixerAnswerTable();
      const answeredTodayIds = new Set(
        (
          db
            .prepare(
              `SELECT question_id FROM learning_suite_mistake_fixer_answers
               WHERE user_id = ? AND bangkok_date = ?`
            )
            .all(user.id, getBangkokDateKey(new Date())) as Array<{ question_id: string }>
        ).map((r) => r.question_id)
      );

      const qMap = getProtectedQuestionsByIds(db, allowedIds);
      const qRows = Array.from(qMap.values());
      const items = qRows
        .filter(
          (q) =>
            isQuestionAllowedForUsage(db, q, 'practice') &&
            q.active &&
            q.question &&
            Array.isArray(q.choices) &&
            q.choices.length >= 4 &&
            typeof q.correctIndex === 'number' &&
            q.correctIndex >= 0 &&
            q.correctIndex <= 3
        )
        .map((q) => {
          const subj =
            q.subject === 'math' ||
            q.subject === 'science' ||
            q.subject === 'english' ||
            q.subject === 'thai' ||
            q.subject === 'social'
              ? q.subject
              : 'math';
          const shuffled = shuffleChoicesForDelivery(q.choices, q.correctIndex);
          return {
            questionId: q.id,
            subject: subj,
            topic: q.topic || 'ทบทวนข้อที่เคยผิด',
            questionText: q.question,
            choices: shuffled.choices,
            hints: [
              sanitizeHint(q.id, q.hint || '', q.choices[q.correctIndex], q.subject, q.question) ||
                'ลองอ่านเงื่อนไขโจทย์และตัดตัวเลือกที่ไม่สมเหตุสมผลออกก่อน',
              'ตัดตัวเลือกที่ขัดกับเงื่อนไขในโจทย์ออก แล้วตรวจสิ่งที่โจทย์ถามและหน่วยอีกครั้งก่อนตอบ',
            ],
            source: 'wrong_book' as const,
            wrongCount: countMap.get(q.id) ?? 1,
            answeredToday: answeredTodayIds.has(q.id),
          };
        })
        .sort((a, b) => b.wrongCount - a.wrongCount);

      return res.json({ ok: true, items });
    }
  );


  /* ==========================================================================
   * STUDENT: GET /api/learning-suite/assignments/:id/questions
   * Pulls from the FULL active bank (never stuck on page 1 / first 100 rows),
   * prioritizes unseen questions first, and records exposure globally.
   * ========================================================================== */
  router.get(
    '/learning-suite/assignments/:id/questions',
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const assignmentId = (req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(assignmentId)) {
        return res.status(400).json({ error: 'รหัสการบ้านไม่ถูกต้อง' });
      }
      const tdb = await turso();
      const row = (
        await tdb.execute({
          sql: 'SELECT * FROM daily_assignments WHERE id = ? AND active = 1',
          args: [assignmentId],
        })
      ).rows[0] as unknown as RawAssignmentRow | undefined;
      if (!row) {
        return res.status(404).json({ error: 'ไม่พบการบ้านนี้หรือถูกปิดรับแล้ว' });
      }
      const assignment = rowToAssignment(row);
      const studentGrade =
        (await resolveStudentGradeFromTurso(db, user)) ?? resolveStudentEffectiveGrade(db, user);
      const access = checkStudentAssignmentAccess(assignment, user, studentGrade);
      if (!access.allowed) {
        return res.status(403).json({ error: access.error });
      }

      const requestedPreviewGrade =
        user.role !== 'STUDENT' && typeof req.query.grade === 'string'
          ? normalizeStudentGradeOrDefault(req.query.grade, 'P6')
          : null;
      const effectiveQuestionGrade: GradeLevel =
        assignment.targetGradeLevel !== 'ALL'
          ? assignment.targetGradeLevel
          : requestedPreviewGrade ?? studentGrade;

      const target = Math.max(1, Math.min(50, Math.round(assignment.targetQuestions || 10)));

      // Refresh / second window / deploy: the same homework set, choice
      // order and locked first answers come back. Never draw a fresh set
      // for the same student+assignment.
      const persistentSession = (
        await tdb.execute({
          sql: `SELECT draw_session_id, question_ids_json, choice_orders_json, created_at, expires_at, submitted_at
                FROM assignment_attempt_sessions
                WHERE assignment_id = ? AND student_id = ?`,
          args: [assignmentId, user.id],
        })
      ).rows[0] as unknown as
        | {
            draw_session_id: string;
            question_ids_json: string;
            choice_orders_json: string;
            created_at: string;
            expires_at: string;
            submitted_at: string | null;
          }
        | undefined;
      if (persistentSession) {
        let questionIds: string[] = [];
        let choiceOrders: Record<string, [number, number, number, number]> = {};
        try { questionIds = JSON.parse(persistentSession.question_ids_json); } catch { questionIds = []; }
        try { choiceOrders = JSON.parse(persistentSession.choice_orders_json || '{}'); } catch { choiceOrders = {}; }
        const firstAnswers = await loadAssignmentFirstAnswers(tdb, assignmentId, user.id);
        const answers = firstAnswersToDrawAnswers(firstAnswers);
        const expiresAt = persistentSession.expires_at > new Date().toISOString()
          ? persistentSession.expires_at
          : new Date(Date.now() + DRAW_SESSION_TTL_MS).toISOString();
        restoreAssignmentDrawSession({
          drawSessionId: persistentSession.draw_session_id,
          userId: user.id,
          assignmentId,
          questionIds,
          choiceOrders,
          answers,
          createdAt: persistentSession.created_at,
          expiresAt,
        });
        const bank = getProtectedQuestionsByIds(db, questionIds);
        const questions = questionIds.flatMap((qid) => {
          const q = bank.get(qid);
          if (!q) return [];
          const enriched = withMathScienceIllustration({
            id: q.id,
            subject: q.subject as SubjectKey,
            topic: q.topic || '',
            subtopic: q.subtopic || '',
            question: q.question,
            choices: q.choices.slice(0, 4),
            correctIndex: q.correctIndex,
            illustration_type: (q.illustration_type || 'none') as IllustrationType,
            illustration_data: q.illustration_data as Record<string, unknown> | undefined,
          });
          const locked = answers[qid];
          return [{
            id: q.id,
            subject: q.subject,
            topic: q.topic || assignment.topic || '',
            gradeLevel: effectiveQuestionGrade,
            questionText: q.question,
            choices: displayedChoices(q.id, q.choices.slice(0, 4), choiceOrders),
            illustrationType: (enriched.illustration_type || 'none') as IllustrationType,
            illustrationData: enriched.illustration_data as Record<string, unknown> | undefined,
            lockedAnswer: locked
              ? {
                  selectedIndex: locked.selectedIndex,
                  isCorrect: locked.isCorrect,
                  correctIndex: displayedCorrectIndex(
                    { choiceOrders } as DrawSessionRecord,
                    q.id,
                    q.correctIndex
                  ),
                  explanation: q.explanation || '',
                  reasoningChoiceId: locked.reasoningChoiceId || '',
                  reasoningChoiceText: locked.reasoningChoiceText || '',
                  reasoningText: locked.reasoningText || '',
                  answeredAt: locked.answeredAt,
                  repeatAttempts: locked.repeatAttempts || 0,
                }
              : null,
          }];
        });
        return res.json({
          ok: true,
          drawSessionId: persistentSession.draw_session_id,
          drawSessionExpiresAt: expiresAt,
          assignmentId,
          targetQuestions: target,
          targetGradeLevel: assignment.targetGradeLevel,
          effectiveGradeLevel: effectiveQuestionGrade,
          maxAttemptsPerQuestion: 1,
          resumedExistingSet: true,
          alreadySubmitted: Boolean(persistentSession.submitted_at),
          questions,
        });
      }

      const exposureMap = getStudentQuestionExposureMap(db, user.id);
      const picked: Array<{
        id: string;
        subject: string;
        topic: string;
        gradeLevel: GradeLevel;
        questionText: string;
        choices: string[];
        illustrationType?: IllustrationType;
        illustrationData?: Record<string, unknown>;
      }> = [];
      const seenInBatch = new Set<string>();

      const collect = (subject: LearningSubjectFilter, search: string) => {
        if (picked.length >= target) return;
        const params: Array<string> = [effectiveQuestionGrade];
        let sql = `SELECT id, subject, topic, subtopic, difficulty, question_text, choices_json, correct_index,
                          hint, explanation, illustration_type, illustration_data_json
                   FROM protected_questions
                   WHERE active = 1 AND grade_level = ?`;
        if (subject !== 'all') {
          sql += ' AND subject = ?';
          params.push(subject);
        }
        if (search) {
          const like = `%${search}%`;
          sql += ' AND (topic LIKE ? OR subtopic LIKE ? OR question_text LIKE ?)';
          params.push(like, like, like);
        }
        const decisions = getAutomaticQuestionDecisions(db);
        const candidates = (db.prepare(sql).all(...params) as RawProtectedRow[]).filter((q) => {
          if (!decisions.get(q.id)?.practiceEligible) return false;
          if (seenInBatch.has(q.id) || !q.question_text || !q.choices_json) return false;
          if (
            picked.some((kept) => areQuestionStemsNearDuplicates(kept.questionText, q.question_text))
          ) {
            return false;
          }
          if (typeof q.correct_index !== 'number' || q.correct_index < 0 || q.correct_index > 3) return false;
          try {
            const c = JSON.parse(q.choices_json);
            return Array.isArray(c) && c.length >= 4;
          } catch {
            return false;
          }
        });
        const { picked: ordered } = pickUnseenFirst(candidates, exposureMap, target - picked.length);
        for (const q of ordered) {
          if (picked.length >= target) break;
          seenInBatch.add(q.id);
          const choices = (JSON.parse(q.choices_json) as string[]).slice(0, 4);
          let parsedIllData: Record<string, unknown> | undefined;
          if (q.illustration_data_json) {
            try {
              const rawIll = JSON.parse(q.illustration_data_json);
              if (rawIll && typeof rawIll === 'object') {
                parsedIllData = rawIll as Record<string, unknown>;
              }
            } catch {
              parsedIllData = undefined;
            }
          }
          const enriched = withMathScienceIllustration({
            id: q.id,
            subject: q.subject as SubjectKey,
            topic: q.topic || '',
            subtopic: q.subtopic || '',
            question: q.question_text,
            choices,
            correctIndex: q.correct_index,
            illustration_type: (q.illustration_type || 'none') as IllustrationType,
            illustration_data: parsedIllData,
          });
          picked.push({
            id: q.id,
            subject: q.subject,
            topic: q.topic || assignment.topic || '',
            gradeLevel: effectiveQuestionGrade,
            questionText: q.question_text,
            choices,
            illustrationType: (enriched.illustration_type || 'none') as IllustrationType,
            illustrationData: enriched.illustration_data as Record<string, unknown> | undefined,
          });
        }
      };

      // Topic first, then the assigned subject, then any subject within the same grade level —
      // always prioritizing unseen questions across the grade-matched active bank.
      if (assignment.topic.trim()) collect(assignment.subject, assignment.topic.trim());
      collect(assignment.subject, '');
      if (picked.length < target) collect('all', '');

      if (picked.length < target) {
        return res.status(409).json({
          error: `คลังข้อสอบระดับชั้น ${ASSIGNMENT_GRADE_SHORT_LABELS[effectiveQuestionGrade]} มีข้อพร้อมใช้เพียง ${picked.length}/${target} ข้อ กรุณาแจ้งผู้ดูแลระบบ`,
          availableQuestions: picked.length,
          targetQuestions: target,
        });
      }

      const pickedIds = picked.map((q) => q.id);
      recordStudentSeenQuestions(db, user.id, pickedIds);
      const { drawSessionId, drawSessionExpiresAt, choiceOrders } = createDrawSession(
        user.id,
        'assignment',
        assignmentId,
        pickedIds
      );
      const nowIso = new Date().toISOString();
      await tdb.execute({
        sql: `INSERT OR IGNORE INTO assignment_attempt_sessions
              (assignment_id, student_id, draw_session_id, question_ids_json, choice_orders_json, created_at, expires_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          assignmentId,
          user.id,
          drawSessionId,
          JSON.stringify(pickedIds),
          JSON.stringify(choiceOrders),
          nowIso,
          drawSessionExpiresAt,
        ],
      });
      const winner = (
        await tdb.execute({
          sql: `SELECT draw_session_id FROM assignment_attempt_sessions
                WHERE assignment_id = ? AND student_id = ?`,
          args: [assignmentId, user.id],
        })
      ).rows[0] as unknown as { draw_session_id: string } | undefined;
      if (winner && winner.draw_session_id !== drawSessionId) {
        // Another window won the race; its set is the only set. The next
        // draw call resumes it instead of exposing this losing draw.
        return res.status(409).json({
          error: 'ชุดการบ้านเดิมกำลังเปิดอยู่ กรุณาโหลดชุดเดิมอีกครั้ง',
          code: 'ASSIGNMENT_SET_ALREADY_DRAWN',
          retryDraw: true,
        });
      }
      for (const item of picked) {
        item.choices = displayedChoices(item.id, item.choices, choiceOrders);
      }
      return res.json({
        ok: true,
        drawSessionId,
        drawSessionExpiresAt,
        assignmentId,
        targetQuestions: target,
        targetGradeLevel: assignment.targetGradeLevel,
        effectiveGradeLevel: effectiveQuestionGrade,
        maxAttemptsPerQuestion: 1,
        resumedExistingSet: false,
        questions: picked.map((q) => ({ ...q, lockedAnswer: null })),
      });
    }
  );


  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/assignments/:id/check
   * Requires a server-issued drawSessionId (no foreign question oracle).
   * One locked first answer per question, submitted with a reasoning choice
   * (or short own working) before any reveal. Refresh/repeat returns the
   * stored first answer and never changes score.
   * ========================================================================== */
  router.post(
    '/learning-suite/assignments/:id/check',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const assignmentId = (req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(assignmentId)) {
        return res.status(400).json({ error: 'รหัสการบ้านไม่ถูกต้อง' });
      }
      const body = (req.body ?? {}) as {
        drawSessionId?: unknown;
        questionId?: unknown;
        selectedIndex?: unknown;
        reasoningChoiceId?: unknown;
        reasoningChoiceText?: unknown;
        reasoningText?: unknown;
      };
      const drawSessionId = typeof body.drawSessionId === 'string' ? body.drawSessionId.trim() : '';
      const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
      const selectedIndex = Number(body.selectedIndex);
      const reasoningChoiceId = sanitizeText(body.reasoningChoiceId, 80).trim();
      const reasoningChoiceText = sanitizeText(body.reasoningChoiceText, 240).trim();
      const reasoningText = sanitizeText(body.reasoningText, 500).trim();
      if (!questionId || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
        return res.status(400).json({ error: 'คำตอบไม่ถูกต้อง' });
      }
      if (!reasoningChoiceId && reasoningText.length < 3) {
        return res.status(400).json({
          error: 'เลือกวิธีคิดก่อนส่งคำตอบ หรือเขียนวิธีทำสั้น ๆ ของตัวเอง',
          code: 'REASONING_REQUIRED',
        });
      }
      const session = loadDrawSession(drawSessionId, user.id, 'assignment', assignmentId);
      if (!session) {
        return res.status(400).json({ error: 'ไม่พบชุดการบ้านที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' });
      }
      if (!session.questionIds.includes(questionId)) {
        return res.status(400).json({ error: 'ข้อสอบนี้ไม่ได้อยู่ในชุดการบ้านที่ระบบสุ่มให้' });
      }

      const tdb = await turso();
      const row = (
        await tdb.execute({
          sql: 'SELECT * FROM daily_assignments WHERE id = ? AND active = 1',
          args: [assignmentId],
        })
      ).rows[0] as unknown as RawAssignmentRow | undefined;
      if (!row) return res.status(404).json({ error: 'ไม่พบการบ้านนี้หรือถูกปิดรับแล้ว' });
      const assignment = rowToAssignment(row);
      const studentGrade =
        (await resolveStudentGradeFromTurso(db, user)) ?? resolveStudentEffectiveGrade(db, user);
      const access = checkStudentAssignmentAccess(assignment, user, studentGrade);
      if (!access.allowed) {
        return res.status(403).json({ error: access.error });
      }
      const q = getProtectedQuestionsByIds(db, [questionId]).get(questionId);
      if (!q || !q.active) {
        return res.status(404).json({ error: 'ไม่พบข้อนี้ในชุดการบ้าน' });
      }

      const maxAttempts = 1;
      const isCorrect = selectedIndex === displayedCorrectIndex(session, questionId, q.correctIndex);
      const nowIso = new Date().toISOString();

      // Atomic first-answer lock in Turso. Concurrent windows/requests race
      // on the primary key; only the winner's answer+reasoning is stored.
      const inserted = await tdb.execute({
        sql: `INSERT OR IGNORE INTO assignment_first_answers
              (assignment_id, student_id, question_id, draw_session_id, selected_index,
               is_correct, reasoning_choice_id, reasoning_choice_text, reasoning_text, answered_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          assignmentId,
          user.id,
          questionId,
          session.id,
          selectedIndex,
          isCorrect ? 1 : 0,
          reasoningChoiceId,
          reasoningChoiceText,
          reasoningText,
          nowIso,
        ],
      });
      const first = (await loadAssignmentFirstAnswers(tdb, assignmentId, user.id)).get(questionId);
      if (!first) {
        return res.status(500).json({ error: 'บันทึกคำตอบแรกไม่สำเร็จ กรุณาลองอีกครั้ง' });
      }
      const alreadyAnswered = Number(inserted.rowsAffected || 0) === 0;
      let repeatAttempts = Number(first.repeat_attempts || 0);
      if (alreadyAnswered) {
        await tdb.execute({
          sql: `UPDATE assignment_first_answers
                SET repeat_attempts = repeat_attempts + 1, last_repeat_at = ?
                WHERE assignment_id = ? AND student_id = ? AND question_id = ?`,
          args: [nowIso, assignmentId, user.id, questionId],
        });
        repeatAttempts += 1;
      }
      const lockedEntry: DrawSessionAnswerEntry = {
        selectedIndex: Number(first.selected_index),
        isCorrect: Boolean(first.is_correct),
        attempts: 1,
        eliminatedChoices: first.is_correct ? [] : [Number(first.selected_index)],
        locked: true,
        answeredAt: String(first.answered_at),
        reasoningChoiceId: String(first.reasoning_choice_id || ''),
        reasoningChoiceText: String(first.reasoning_choice_text || ''),
        reasoningText: String(first.reasoning_text || ''),
        repeatAttempts,
      };
      session.answers[questionId] = lockedEntry;
      saveDrawSessionAnswers(session.id, session.answers);
      if (!alreadyAnswered && !lockedEntry.isCorrect) {
        recordWrongEvidence(user.id, [questionId]);
      }
      return res.json({
        ok: true,
        questionId,
        selectedIndex: lockedEntry.selectedIndex,
        isCorrect: lockedEntry.isCorrect,
        attemptNumber: 1,
        maxAttempts,
        attemptsRemaining: 0,
        canRetry: false,
        correctIndex: displayedCorrectIndex(session, questionId, q.correctIndex),
        explanation: q.explanation || '',
        alreadyAnswered,
        reasoningChoiceId: lockedEntry.reasoningChoiceId,
        reasoningChoiceText: lockedEntry.reasoningChoiceText,
        reasoningText: lockedEntry.reasoningText,
        answeredAt: lockedEntry.answeredAt,
        repeatAttempts,
      });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/assignments/:id/submit
   * Requires a server-issued drawSessionId. Grades strictly over issued questions
   * using locked first-final answers from /check whenever present so post-reveal
   * tampering cannot alter scores.
   * ========================================================================== */
  router.post(
    '/learning-suite/assignments/:id/submit',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const assignmentId = (req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(assignmentId)) {
        return res.status(400).json({ error: 'รหัสการบ้านไม่ถูกต้อง' });
      }

      const body = (req.body ?? {}) as { drawSessionId?: unknown; answers?: unknown };
      const drawSessionId = typeof body.drawSessionId === 'string' ? body.drawSessionId.trim() : '';
      const session = loadDrawSession(drawSessionId, user.id, 'assignment', assignmentId);
      if (!session || session.questionIds.length === 0) {
        return res.status(400).json({ error: 'ไม่พบชุดการบ้านที่ระบบสุ่มให้หรือเซสชันหมดอายุแล้ว' });
      }

      const tdb = await turso();
      const row = (
        await tdb.execute({
          sql: 'SELECT * FROM daily_assignments WHERE id = ? AND active = 1',
          args: [assignmentId],
        })
      ).rows[0] as unknown as RawAssignmentRow | undefined;
      if (!row) {
        return res.status(404).json({ error: 'ไม่พบการบ้านนี้หรือถูกปิดรับแล้ว' });
      }

      const assignment = rowToAssignment(row);
      const studentGrade =
        (await resolveStudentGradeFromTurso(db, user)) ?? resolveStudentEffectiveGrade(db, user);
      const access = checkStudentAssignmentAccess(assignment, user, studentGrade);
      if (!access.allowed) {
        return res.status(403).json({ error: access.error });
      }

      // Score only the atomic first answers stored in Turso. Client-sent
      // answers at submit time are ignored, so refresh/repeat/guessing
      // after reveal can never raise the score.
      const firstAnswers = await loadAssignmentFirstAnswers(tdb, assignmentId, user.id);
      const unanswered = session.questionIds.filter((qid) => !firstAnswers.has(qid));
      if (unanswered.length > 0) {
        return res.status(400).json({
          error: `ยังตอบไม่ครบ เหลือ ${unanswered.length} ข้อ กรุณาตอบพร้อมเลือกวิธีคิดให้ครบก่อนส่ง`,
          code: 'HOMEWORK_ANSWERS_INCOMPLETE',
          unansweredCount: unanswered.length,
        });
      }
      const bank = getProtectedQuestionsByIds(db, session.questionIds);
      let score = 0;
      let totalQuestions = 0;
      const missedQuestionIds: string[] = [];
      for (const qid of session.questionIds) {
        const q = bank.get(qid);
        if (!q || !q.active) continue;
        totalQuestions += 1;
        if (firstAnswers.get(qid)?.is_correct) score += 1;
        else missedQuestionIds.push(qid);
      }
      if (totalQuestions === 0) {
        return res.status(400).json({ error: 'ไม่พบข้อสอบที่ตรวจได้ในคำตอบที่ส่งมา' });
      }
      const nowIso = new Date().toISOString();
      const existingSubmission = (
        await tdb.execute({
          sql: 'SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?',
          args: [assignmentId, user.id],
        })
      ).rows[0] as unknown as
        | { score: number; total_questions: number; accuracy_pct: number; passed: number }
        | undefined;
      if (existingSubmission) {
        return res.json({
          ok: true,
          score: Number(existingSubmission.score || 0),
          totalQuestions: Number(existingSubmission.total_questions || totalQuestions),
          accuracyPct: Number(existingSubmission.accuracy_pct || 0),
          passed: Boolean(existingSubmission.passed),
          coinsAwarded: 0,
          missedAddedToFixer: 0,
          alreadySubmitted: true,
        });
      }
      db.prepare('UPDATE learning_suite_draw_sessions SET saved_at = ? WHERE id = ?').run(
        nowIso,
        session.id
      );
      if (missedQuestionIds.length > 0) {
        recordWrongEvidence(user.id, missedQuestionIds);
      }
      const accuracyPct = Math.round((score / totalQuestions) * 1000) / 10;
      const passed =
        totalQuestions >= assignment.targetQuestions &&
        accuracyPct >= assignment.targetMinAccuracyPct;
      const dueMs = parseAssignmentDueMs(assignment.dueAt);
      const late = dueMs !== null && Date.now() > dueMs;

      let coinsAwarded = 0;

      // Auto-feed any missed homework questions into Smart Mistake Fixer (2x)
      if (missedQuestionIds.length > 0) {
        try {
          const currentSuite = getUserSuiteProgress(db, user.id);
          const nextMistakeProgress = { ...currentSuite.mistakeProgress };
          const nextGraduated = new Set(currentSuite.graduatedMistakeIds);
          for (const mqid of missedQuestionIds) {
            nextGraduated.delete(mqid);
            const prevRec = nextMistakeProgress[mqid];
            nextMistakeProgress[mqid] = {
              consecutiveCorrect: 0,
              totalAttempts: (prevRec?.totalAttempts ?? 0) + 1,
              graduated: false,
              lastPracticedAt: nowIso,
            };
          }
          saveUserSuiteProgress(db, {
            ...currentSuite,
            mistakeProgress: nextMistakeProgress,
            graduatedMistakeIds: Array.from(nextGraduated),
          });
        } catch {
          // non-fatal: homework grading still succeeds
        }
      }

      try {
        const prevSub = (
          await tdb.execute({
            sql: 'SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?',
            args: [assignmentId, user.id],
          })
        ).rows[0] as unknown as
          | { id: string; score: number; total_questions: number; accuracy_pct: number; passed: number; coins_awarded: number }
          | undefined;

        if (prevSub) {
          return res.json({
            ok: true,
            score: Number(prevSub.score || 0),
            totalQuestions: Number(prevSub.total_questions || totalQuestions),
            accuracyPct: Number(prevSub.accuracy_pct || 0),
            passed: Boolean(prevSub.passed),
            late,
            coinsAwarded: 0,
            missedAddedToFixer: 0,
            alreadySubmitted: true,
          });
        }
        let recordedCoins = 0;
        if (passed && !late && recordedCoins === 0) {
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: assignment.rewardCoins,
            sourceLabel: `ส่งการบ้านผ่านเกณฑ์: ${assignment.title}`,
            detail: `ทำได้ ${score}/${totalQuestions} ข้อ (${accuracyPct}%)`,
            relatedRunId: `hw_${assignmentId}`,
            nowIso,
          });
          coinsAwarded = r.awarded;
          recordedCoins = Math.max(recordedCoins, r.awarded, r.alreadyAwarded ?? 0);
        }

        const bestPassed = passed;
        const totalCoinsRecorded = recordedCoins;
        await tdb.execute({
          sql: `INSERT OR IGNORE INTO assignment_submissions
            (id, assignment_id, student_id, score, total_questions, accuracy_pct, passed, coins_awarded, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            `hws_${crypto.randomUUID()}`,
            assignmentId,
            user.id,
            score,
            totalQuestions,
            accuracyPct,
            bestPassed ? 1 : 0,
            totalCoinsRecorded,
            nowIso,
          ],
        });
        await tdb.execute({
          sql: `UPDATE assignment_attempt_sessions SET submitted_at = COALESCE(submitted_at, ?)
                WHERE assignment_id = ? AND student_id = ?`,
          args: [nowIso, assignmentId, user.id],
        });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'บันทึกการส่งการบ้านไม่สำเร็จ',
        });
      }

      return res.json({
        ok: true,
        score,
        totalQuestions,
        accuracyPct,
        passed,
        late,
        coinsAwarded,
        missedAddedToFixer: missedQuestionIds.length,
      });
    }
  );

  /* ==========================================================================
   * ADMIN: GET /api/admin/assignments
   * ========================================================================== */
  router.get('/admin/assignments', requireVerifiedUser, requireAdmin, async (req: SuiteReq, res: Response) => {
    const hwPerm = await checkAdminPermissionAsync(db, req.verifiedPrincipal!, 'canManageHomework');
    if (!hwPerm.allowed) {
      return res.status(hwPerm.status).json({ error: hwPerm.error });
    }
    const tdb = await turso();
    await ensureTodayAutoHomework(db, tdb);
    // Same window as per-student analysis: every active assignment
    // must be visible here, or open/pending counts disagree.
    const rows = (
      await tdb.execute(
        'SELECT * FROM daily_assignments ORDER BY active DESC, created_at DESC LIMIT 500'
      )
    ).rows as unknown as RawAssignmentRow[];

    // Students live in Turso now; legacy SQLite users table is empty after deploy.
    // Do NOT filter admin_hidden in SQL with COALESCE(admin_hidden, 0):
    // a NULL flag means "use the default" (test accounts hidden), not
    // "visible". Fetch every active student and apply the same
    // resolveAdminHidden rule the other admin panels use, so an
    // explicit admin_hidden = 0 (admin chose to show) still wins over
    // the name-based default.
    const sqliteStudents = (
      await tdb.execute(
        `SELECT uid AS id, username, display_name, grade_level, role, admin_hidden FROM users
         WHERE role = 'STUDENT' AND status = 'ACTIVE'
         ORDER BY display_name ASC`
      )
    ).rows as unknown as Array<{
      id: string;
      username: string;
      display_name: string;
      grade_level?: string | null;
      role?: string | null;
      admin_hidden?: number | null;
    }>;
    const hiddenStudentIds = new Set<string>();
    const visibleStudents = sqliteStudents.filter((st) => {
      const hidden = resolveAdminHidden({
        username: st.username,
        display_name: st.display_name,
        role: st.role ?? 'STUDENT',
        admin_hidden: st.admin_hidden ?? null,
      } as unknown as Parameters<typeof resolveAdminHidden>[0]);
      if (hidden) hiddenStudentIds.add(st.id);
      return !hidden;
    });

    // Presence is auxiliary online decoration only. The local table is
    // ephemeral (empty after every deploy); if it is missing or fails,
    // the Turso homework truth below must still render, never zeros.
    let presenceRows: Array<{
      user_id: string;
      email: string | null;
      display_name: string | null;
      role: string | null;
      current_label: string | null;
      last_seen_at: string | null;
    }> = [];
    try {
      presenceRows = db
        .prepare(
          `SELECT user_id, email, display_name, role, current_label, last_seen_at
           FROM user_presence
           ORDER BY last_seen_at DESC
           LIMIT 250`
        )
        .all() as typeof presenceRows;
    } catch {
      presenceRows = [];
    }

    const nowMs = Date.now();
    // Online truth matches the today panel: Turso auth session seen
    // within 5 minutes counts even when the ephemeral local presence
    // table is empty after a deploy.
    const sessionSeenByUid = new Map<string, string>();
    try {
      for (const sess of await adminListActiveSessions()) {
        const prev = sessionSeenByUid.get(sess.userId);
        if (!prev || sess.lastSeenAt > prev) sessionSeenByUid.set(sess.userId, sess.lastSeenAt);
      }
    } catch {
      // Presence heartbeat alone still drives the online count.
    }

    const presenceByUid = new Map(presenceRows.map((p) => [p.user_id, p]));
    const studentMap = new Map<
      string,
      {
        id: string;
        username: string;
        display_name: string;
        gradeLevel: GradeLevel;
        isOnline: boolean;
        currentLabel?: string;
        lastSeenAt?: string;
      }
    >();

    for (const s of visibleStudents) {
      const p = presenceByUid.get(s.id);
      const isOnline = isAdminOnline({
        nowMs,
        presenceSeenAt: p?.last_seen_at,
        sessionSeenAt: sessionSeenByUid.get(s.id),
      });
      let resolvedGrade: GradeLevel;
      if (s.grade_level) {
        resolvedGrade = normalizeStudentGradeOrDefault(s.grade_level, 'P6');
      } else {
        try {
          resolvedGrade = getStudentGradeRecord(db, s.id).effectiveGrade;
        } catch {
          resolvedGrade = 'P6';
        }
      }
      studentMap.set(s.id, {
        id: s.id,
        username: s.username,
        display_name: s.display_name,
        gradeLevel: resolvedGrade,
        isOnline,
        currentLabel: p?.current_label || undefined,
        lastSeenAt: p?.last_seen_at || undefined,
      });
    }

    // Include Firebase-authenticated students present in user_presence (not stored in local SQLite users table)
    for (const p of presenceRows) {
      const normalizedRole = String(p.role || 'STUDENT').toUpperCase();
      if (normalizedRole !== 'STUDENT') continue;
      if (studentMap.has(p.user_id)) continue;
      // Presence must never resurrect an account the admin-hidden
      // rule removed from the Turso student list above.
      if (hiddenStudentIds.has(p.user_id)) continue;
      // A presence-only account with no Turso row has no explicit
      // admin_hidden flag, so the same default applies: test
      // accounts stay out of the visible-student totals.
      const presenceEmailLocal =
        p.email && p.email.includes('@') ? p.email.split('@')[0] : p.email || '';
      if (
        defaultAdminHidden(
          presenceEmailLocal,
          (p.display_name || '').trim(),
          normalizedRole
        )
      ) {
        continue;
      }
      const isOnline = isAdminOnline({
        nowMs,
        presenceSeenAt: p.last_seen_at,
        sessionSeenAt: sessionSeenByUid.get(p.user_id),
      });
      const emailLocal = p.email && p.email.includes('@') ? p.email.split('@')[0] : p.email || p.user_id.slice(0, 10);
      studentMap.set(p.user_id, {
        id: p.user_id,
        username: emailLocal,
        display_name: (p.display_name || '').trim() || emailLocal,
        gradeLevel: (() => {
          try {
            return getStudentGradeRecord(db, p.user_id).effectiveGrade;
          } catch {
            return 'P6' as GradeLevel;
          }
        })(),
        isOnline,
        currentLabel: p.current_label || undefined,
        lastSeenAt: p.last_seen_at || undefined,
      });
    }

    const activeStudents = Array.from(studentMap.values()).sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return a.display_name.localeCompare(b.display_name, 'th');
    });

    const subs = (
      await tdb.execute(
        `SELECT s.*,
                COALESCE(u.display_name, s.student_id) AS resolved_display_name,
                COALESCE(u.username, s.student_id) AS resolved_username,
                u.grade_level AS resolved_grade_level
         FROM assignment_submissions s
         LEFT JOIN users u ON u.uid = s.student_id
         ORDER BY s.submitted_at DESC`
      )
    ).rows as unknown as Array<{
      id: string;
      assignment_id: string;
      student_id: string;
      resolved_display_name: string;
      resolved_username: string;
      resolved_grade_level?: string | null;
      score: number;
      total_questions: number;
      accuracy_pct: number;
      passed: number;
      coins_awarded: number;
      submitted_at: string;
    }>;

    let firstAnswerRows: Array<Record<string, unknown>> = [];
    try {
      firstAnswerRows = (
        await tdb.execute(
          `SELECT fa.assignment_id, fa.student_id, fa.question_id, fa.selected_index, fa.is_correct,
                  fa.reasoning_choice_text, fa.reasoning_text, fa.answered_at, fa.repeat_attempts,
                  s.choice_orders_json
           FROM assignment_first_answers fa
           LEFT JOIN assignment_attempt_sessions s
             ON s.assignment_id = fa.assignment_id AND s.student_id = fa.student_id
           ORDER BY fa.answered_at ASC`
        )
      ).rows as unknown as Array<Record<string, unknown>>;
    } catch {
      firstAnswerRows = [];
    }
    const firstAnswersBySubmission = new Map<string, AssignmentSubmissionRecord['firstAnswers']>();
    // Question text for the first-answer detail is decoration; a bank
    // lookup failure must not fail the whole homework panel into zeros.
    let firstAnswerBank = new Map<string, { question: string; choices: string[] }>();
    try {
      firstAnswerBank = getProtectedQuestionsByIds(
        db,
        Array.from(new Set(firstAnswerRows.map((r) => String(r.question_id))))
      ) as typeof firstAnswerBank;
    } catch {
      firstAnswerBank = new Map();
    }
    for (const r of firstAnswerRows) {
      const key = `${String(r.assignment_id)}::${String(r.student_id)}`;
      const arr = firstAnswersBySubmission.get(key) ?? [];
      const q = firstAnswerBank.get(String(r.question_id));
      let choiceOrders: Record<string, number[]> = {};
      try { choiceOrders = JSON.parse(String(r.choice_orders_json || '{}')); } catch { choiceOrders = {}; }
      const displayedIndex = Number(r.selected_index);
      const originalIndex = choiceOrders[String(r.question_id)]?.[displayedIndex] ?? displayedIndex;
      arr.push({
        questionId: String(r.question_id),
        questionText: q?.question || '',
        selectedIndex: displayedIndex,
        selectedText: q?.choices[originalIndex] || '',
        isCorrect: Boolean(r.is_correct),
        reasoningChoiceText: String(r.reasoning_choice_text || ''),
        reasoningText: String(r.reasoning_text || ''),
        answeredAt: String(r.answered_at || ''),
        repeatAttempts: Number(r.repeat_attempts || 0),
      });
      firstAnswersBySubmission.set(key, arr);
    }

    const subsByAssignment = new Map<string, AssignmentSubmissionRecord[]>();
    for (const s of subs) {
      const arr = subsByAssignment.get(s.assignment_id) ?? [];
      arr.push({
        id: s.id,
        assignmentId: s.assignment_id,
        studentId: s.student_id,
        studentName: s.resolved_display_name,
        studentUsername: s.resolved_username,
        studentGradeLevel: s.resolved_grade_level
          ? normalizeStudentGradeOrDefault(s.resolved_grade_level, 'P6')
          : studentMap.get(s.student_id)?.gradeLevel,
        score: Number(s.score || 0),
        totalQuestions: Number(s.total_questions || 0),
        accuracyPct: Number(s.accuracy_pct || 0),
        passed: Boolean(s.passed),
        coinsAwarded: Number(s.coins_awarded || 0),
        submittedAt: s.submitted_at,
        firstAnswers: firstAnswersBySubmission.get(`${s.assignment_id}::${s.student_id}`) ?? [],
      });
      subsByAssignment.set(s.assignment_id, arr);
    }

    const assignments = rows.map((r) => {
      const a = rowToAssignment(r);
      const gradeFilteredPool =
        a.targetGradeLevels && a.targetGradeLevels.length > 0
          ? activeStudents.filter((st) => a.targetGradeLevels!.includes(st.gradeLevel))
          : a.targetGradeLevel === 'ALL'
            ? activeStudents
            : activeStudents.filter((st) => st.gradeLevel === a.targetGradeLevel);
      const targetPool =
        a.targetStudentIds.length > 0
          ? activeStudents.filter((st) => a.targetStudentIds.includes(st.id))
          : gradeFilteredPool;
      const visibleIds = new Set(activeStudents.map((st) => st.id));
      const submissions = (subsByAssignment.get(a.id) ?? []).filter((sub) =>
        visibleIds.has(sub.studentId)
      );
      const submittedIdSet = new Set(submissions.map((s) => s.studentId));
      const pendingStudents = targetPool
        .filter((st) => !submittedIdSet.has(st.id))
        .map((st) => ({
          id: st.id,
          displayName: st.display_name,
          username: st.username,
          gradeLevel: st.gradeLevel,
        }));

      return {
        ...a,
        totalAssigned: targetPool.length,
        submittedCount: submissions.length,
        passedCount: submissions.filter((s) => s.passed).length,
        submissions,
        pendingStudents,
      };
    });

    const assignmentLikes = assignments.map((a) => ({
      id: a.id,
      active: a.active,
      dueAt: a.dueAt,
      targetStudentIds: a.targetStudentIds,
      targetGradeLevels: (a.targetGradeLevels ?? []) as string[],
      targetGradeLevel: a.targetGradeLevel,
    }));
    const submittedByStudent = new Map<string, Set<string>>();
    for (const sub of subs) {
      if (!submittedByStudent.has(sub.student_id)) {
        submittedByStudent.set(sub.student_id, new Set());
      }
      submittedByStudent.get(sub.student_id)!.add(sub.assignment_id);
    }
    // One aggregation over visible students only: headline totals,
    // per-student rows and per-student analysis all read this truth.
    const { totals: homeworkTotals, perStudent } = homeworkTotalsForStudents(
      assignmentLikes,
      submittedByStudent,
      activeStudents.map((st) => ({ id: st.id, gradeLevel: st.gradeLevel })),
      nowMs
    );
    const homeworkSummary = activeStudents.map((st) => ({
      studentId: st.id,
      displayName: st.display_name,
      username: st.username,
      gradeLevel: st.gradeLevel,
      isOnline: st.isOnline,
      ...(perStudent.get(st.id) ?? { open: 0, pending: 0, overdue: 0, submitted: 0 }),
    }));

    return res.json({
      homeworkTotals,
      homeworkSummary,
      onlineNow: activeStudents.filter((st) => st.isOnline).length,
      assignments,
      students: activeStudents.map((s) => ({
        id: s.id,
        username: s.username,
        displayName: s.display_name,
        gradeLevel: s.gradeLevel,
        isOnline: s.isOnline,
        currentLabel: s.currentLabel,
        lastSeenAt: s.lastSeenAt,
      })),
    });
  });

  /* ==========================================================================
   * ADMIN: GET /api/admin/assignments/autopilot
   * ========================================================================== */
  router.get(
    '/admin/assignments/autopilot',
    requireVerifiedUser,
    requireAdmin,
    async (req: SuiteReq, res: Response) => {
      const hwPerm = await checkAdminPermissionAsync(db, req.verifiedPrincipal!, 'canManageHomework');
      if (!hwPerm.allowed) {
        return res.status(403).json({ error: hwPerm.error });
      }
      const config = getAutopilotConfig(db);
      const todayDateKey = getBangkokDateKey();
      const todayAssignmentId = `hw_auto_${todayDateKey}`;
      const weekday = getBangkokWeekday(todayDateKey);
      const todaySchedule = AUTOPILOT_WEEKLY_SCHEDULE[weekday] ?? AUTOPILOT_WEEKLY_SCHEDULE[1];

      let todayGenerated = false;
      try {
        const tdb = await turso();
        const existing = await tdb.execute({
          sql: 'SELECT id FROM daily_assignments WHERE id = ? LIMIT 1',
          args: [todayAssignmentId],
        });
        todayGenerated = existing.rows.length > 0;
      } catch {
        todayGenerated = false;
      }

      return res.json({
        config,
        todayDateKey,
        todayAssignmentId,
        todayGenerated,
        todaySchedule: {
          dayLabel: todaySchedule.dayLabel,
          subject: todaySchedule.subject,
          titlePrefix: todaySchedule.titlePrefix,
        },
      });
    }
  );

  /* ==========================================================================
   * ADMIN: PUT /api/admin/assignments/autopilot
   * ========================================================================== */
  router.put(
    '/admin/assignments/autopilot',
    requireCsrfHeader,
    requireVerifiedUser,
    requireAdmin,
    async (req: SuiteReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const hwPerm = await checkAdminPermissionAsync(db, admin, 'canManageHomework');
      if (!hwPerm.allowed) {
        return res.status(403).json({ error: hwPerm.error });
      }

      const body = (req.body ?? {}) as {
        enabled?: unknown;
        targetGradeLevels?: unknown;
        targetQuestions?: unknown;
        targetMinAccuracyPct?: unknown;
        rewardCoins?: unknown;
        maxAttemptsPerQuestion?: unknown;
      };
      const current = getAutopilotConfig(db);
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled;
      const targetGradeLevels =
        body.targetGradeLevels !== undefined
          ? normalizeTargetGradeLevels(body.targetGradeLevels)
          : current.targetGradeLevels;
      const targetQuestions =
        body.targetQuestions !== undefined
          ? Math.max(5, Math.min(30, Math.round(Number(body.targetQuestions) || current.targetQuestions)))
          : current.targetQuestions;
      const targetMinAccuracyPct =
        body.targetMinAccuracyPct !== undefined
          ? Math.max(
              50,
              Math.min(95, Math.round(Number(body.targetMinAccuracyPct) || current.targetMinAccuracyPct))
            )
          : current.targetMinAccuracyPct;
      const rewardCoins =
        body.rewardCoins !== undefined
          ? Math.max(10, Math.min(200, Math.round(Number(body.rewardCoins) || current.rewardCoins)))
          : current.rewardCoins;
      const maxAttemptsPerQuestion =
        body.maxAttemptsPerQuestion !== undefined
          ? normalizeMaxAttemptsPerQuestion(body.maxAttemptsPerQuestion)
          : current.maxAttemptsPerQuestion;
      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE autopilot_homework_config
         SET enabled = ?, target_grade_levels_json = ?, target_questions = ?, target_min_accuracy_pct = ?, reward_coins = ?, max_attempts_per_question = ?, updated_by = ?, updated_at = ?
         WHERE id = 1`
      ).run(
        enabled ? 1 : 0,
        JSON.stringify(targetGradeLevels),
        targetQuestions,
        targetMinAccuracyPct,
        rewardCoins,
        maxAttemptsPerQuestion,
        admin.displayName || admin.id,
        nowIso
      );

      let todayGenerated = false;
      const todayDateKey = getBangkokDateKey();
      const todayAssignmentId = `hw_auto_${todayDateKey}`;
      if (enabled) {
        try {
          const tdb = await turso();
          const gen = await ensureTodayAutoHomework(db, tdb);
          todayGenerated = gen.generated;
          const targetStudentIds =
            targetGradeLevels.length > 0
              ? await resolveStudentIdsForGrades(db, tdb, targetGradeLevels)
              : [];
          const singleGrade: AssignmentGradeTarget =
            targetGradeLevels.length === 1 ? targetGradeLevels[0] : 'ALL';
          await tdb.execute({
            sql: `UPDATE daily_assignments
                  SET target_grade_level = ?, max_attempts_per_question = ?, target_questions = ?, target_min_accuracy_pct = ?, reward_coins = ?, target_student_ids_json = ?, target_grade_levels_json = ?, updated_at = ?
                  WHERE id = ?`,
            args: [
              singleGrade,
              maxAttemptsPerQuestion,
              targetQuestions,
              targetMinAccuracyPct,
              rewardCoins,
              JSON.stringify(targetStudentIds),
              JSON.stringify(targetGradeLevels),
              nowIso,
              todayAssignmentId,
            ],
          });
        } catch {
          todayGenerated = false;
        }
      }

      logAudit({
        actorUserId: admin.id,
        actorRole: admin.role,
        eventType: 'ADMIN_UPDATE_AUTOPILOT_HOMEWORK',
        targetId: 'autopilot_homework_config',
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Autopilot homework ${enabled ? 'ENABLED' : 'PAUSED'} (${targetQuestions}Q, grades=${targetGradeLevels.join(',') || 'ALL'}, attempts=${maxAttemptsPerQuestion}, >=${targetMinAccuracyPct}%, +${rewardCoins} coins)`,
      });

      const updatedConfig = getAutopilotConfig(db);
      const weekday = getBangkokWeekday(todayDateKey);
      const todaySchedule = AUTOPILOT_WEEKLY_SCHEDULE[weekday] ?? AUTOPILOT_WEEKLY_SCHEDULE[1];

      return res.json({
        ok: true,
        config: updatedConfig,
        todayDateKey,
        todayAssignmentId,
        todayGenerated,
        todaySchedule: {
          dayLabel: todaySchedule.dayLabel,
          subject: todaySchedule.subject,
          titlePrefix: todaySchedule.titlePrefix,
        },
      });
    }
  );

  /* ==========================================================================
   * ADMIN: POST /api/admin/assignments
   * ========================================================================== */
  router.post(
    '/admin/assignments',
    requireCsrfHeader,
    requireVerifiedUser,
    requireAdmin,
    async (req: SuiteReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const hwPerm = await checkAdminPermissionAsync(db, admin, 'canManageHomework');
      if (!hwPerm.allowed) {
        return res.status(403).json({ error: hwPerm.error });
      }
      const body = (req.body ?? {}) as {
        title?: unknown;
        subject?: unknown;
        topic?: unknown;
        targetGradeLevel?: unknown;
        targetGradeLevels?: unknown;
        maxAttemptsPerQuestion?: unknown;
        targetQuestions?: unknown;
        targetMinAccuracyPct?: unknown;
        rewardCoins?: unknown;
        dueAt?: unknown;
        targetStudentIds?: unknown;
        noteTh?: unknown;
      };

      const title = sanitizeText(typeof body.title === 'string' ? body.title : '', 140).trim();
      if (title.length < 3) {
        return res.status(400).json({ error: 'กรุณากรอกชื่อการบ้านอย่างน้อย 3 ตัวอักษร' });
      }

      const subjectRaw = typeof body.subject === 'string' ? body.subject.trim() : 'math';
      const subject: LearningSubjectFilter = ALLOWED_SUBJECTS.has(subjectRaw as LearningSubjectFilter)
        ? (subjectRaw as LearningSubjectFilter)
        : 'math';
      const topic = sanitizeText(typeof body.topic === 'string' ? body.topic : '', 100).trim();
      if (
        body.targetGradeLevel !== undefined &&
        (typeof body.targetGradeLevel !== 'string' ||
          !ALLOWED_ASSIGNMENT_GRADES.has(
            body.targetGradeLevel.trim().toUpperCase() as AssignmentGradeTarget
          ))
      ) {
        return res.status(400).json({ error: 'ระดับชั้นเป้าหมายไม่ถูกต้อง (รองรับ ALL, P4, P5, P6)' });
      }
      const targetGradeLevels = normalizeTargetGradeLevels(body.targetGradeLevels);
      const targetGradeLevel: AssignmentGradeTarget =
        body.targetGradeLevel !== undefined
          ? normalizeAssignmentGradeTarget(body.targetGradeLevel)
          : targetGradeLevels.length === 1
            ? targetGradeLevels[0]
            : 'ALL';
      const maxAttemptsPerQuestion = normalizeMaxAttemptsPerQuestion(body.maxAttemptsPerQuestion);
      const targetQuestions = Math.max(3, Math.min(30, Math.round(Number(body.targetQuestions) || 10)));
      const targetMinAccuracyPct = Math.max(
        50,
        Math.min(100, Math.round(Number(body.targetMinAccuracyPct) || 70))
      );
      const rewardCoins = Math.max(10, Math.min(300, Math.round(Number(body.rewardCoins) || 40)));
      const dueAt = sanitizeText(typeof body.dueAt === 'string' ? body.dueAt : '', 40).trim();
      if (dueAt) {
        const dueMs = parseAssignmentDueMs(dueAt);
        if (dueMs === null) {
          return res.status(400).json({ error: 'รูปแบบวันกำหนดส่งไม่ถูกต้อง' });
        }
        if (dueMs <= Date.now()) {
          return res.status(400).json({ error: 'วันกำหนดส่งต้องอยู่ในอนาคต' });
        }
      }
      const noteTh = sanitizeText(typeof body.noteTh === 'string' ? body.noteTh : '', 300).trim();

      const tdb = await turso();
      // When targetGradeLevels is non-empty, resolve recipients strictly server-side by student grade
      // (ignoring any forged/stale client targetStudentIds).
      const targetStudentIds =
        targetGradeLevels.length > 0
          ? await resolveStudentIdsForGrades(db, tdb, targetGradeLevels)
          : Array.isArray(body.targetStudentIds)
            ? Array.from(
                new Set(
                  body.targetStudentIds
                    .filter((x): x is string => typeof x === 'string' && VALID_ID_REGEX.test(x.trim()))
                    .map((x) => x.trim())
                )
              ).slice(0, 100)
            : [];

      const id = `hw_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await tdb.execute({
        sql: `INSERT INTO daily_assignments
          (id, title, subject, topic, target_grade_level, max_attempts_per_question, target_questions, target_min_accuracy_pct, reward_coins, due_at, target_student_ids_json, target_grade_levels_json, note_th, active, created_by_uid, created_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        args: [
          id,
          title,
          subject,
          topic,
          targetGradeLevel,
          maxAttemptsPerQuestion,
          targetQuestions,
          targetMinAccuracyPct,
          rewardCoins,
          dueAt,
          JSON.stringify(targetStudentIds),
          JSON.stringify(targetGradeLevels),
          noteTh,
          admin.id,
          admin.displayName,
          nowIso,
          nowIso,
        ],
      });

      logAudit({
        actorUserId: admin.id,
        actorRole: admin.role,
        eventType: 'ADMIN_CREATE_ASSIGNMENT',
        targetId: id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Created daily assignment "${title}" (${subject}, grade=${targetGradeLevel}, grades=${targetGradeLevels.join(',') || 'ALL'}, attempts=${maxAttemptsPerQuestion}, ${targetQuestions}Q, +${rewardCoins} coins)`,
      });

      return res.status(201).json({
        ok: true,
        assignment: {
          id,
          title,
          subject,
          topic,
          targetGradeLevel,
          targetGradeLevels,
          maxAttemptsPerQuestion,
          targetQuestions,
          targetMinAccuracyPct,
          rewardCoins,
          dueAt,
          targetStudentIds,
          noteTh,
          active: true,
          createdByUid: admin.id,
          createdByName: admin.displayName,
          createdAt: nowIso,
        },
      });
    }
  );

  /* ==========================================================================
   * ADMIN: DELETE /api/admin/assignments/:id (Deactivate / Archive)
   * ========================================================================== */
  router.delete(
    '/admin/assignments/:id',
    requireCsrfHeader,
    requireVerifiedUser,
    requireAdmin,
    async (req: SuiteReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const hwPerm = await checkAdminPermissionAsync(db, admin, 'canManageHomework');
      if (!hwPerm.allowed) {
        return res.status(403).json({ error: hwPerm.error });
      }
      const id = (req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(id)) {
        return res.status(400).json({ error: 'รหัสการบ้านไม่ถูกต้อง' });
      }
      const nowIso = new Date().toISOString();
      const tdb = await turso();
      const r = await tdb.execute({
        sql: 'UPDATE daily_assignments SET active = 0, updated_at = ? WHERE id = ?',
        args: [nowIso, id],
      });
      if (Number(r.rowsAffected || 0) === 0) {
        return res.status(404).json({ error: 'ไม่พบการบ้านที่ต้องการปิด' });
      }
      logAudit({
        actorUserId: admin.id,
        actorRole: admin.role,
        eventType: 'ADMIN_ARCHIVE_ASSIGNMENT',
        targetId: id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Archived assignment ${id}`,
      });
      return res.json({ ok: true });
    }
  );

  /* Problem reports from students (no answer keys are ever returned). */
  const PROBLEM_CATEGORIES = new Set([
    'wrong_question', 'wrong_choices', 'wrong_image', 'no_audio',
    'cannot_click', 'slow_loading', 'other',
  ]);
  router.post('/learning-suite/problem-reports', requireCsrfHeader, requireVerifiedUser, async (req: SuiteReq, res: Response) => {
    const user = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const category = sanitizeText(body.category, 40).trim();
    const message = collapseDuplicatedProblemMessage(sanitizeText(body.message, 500).trim());
    if (!PROBLEM_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'เลือกประเภทปัญหาก่อนส่ง' });
    }
    const screenshot = typeof body.screenshotDataUrl === 'string' ? body.screenshotDataUrl : '';
    if (screenshot && screenshot.length > 360000) {
      return res.status(400).json({ error: 'ภาพหน้าจอใหญ่เกินไป กรุณาลบภาพหรือเลือกภาพที่เล็กกว่า' });
    }
    if (screenshot) {
      const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(screenshot);
      if (!match) {
        // A data URL claiming some other type is a type problem;
        // anything else malformed is simply not a valid image file.
        if (/^data:[^;,]+;base64,/.test(screenshot)) {
          return res.status(400).json({
            error: 'ชนิดไฟล์ภาพไม่รองรับ รองรับเฉพาะภาพ PNG, JPG หรือ WebP เท่านั้น',
          });
        }
        return res.status(400).json({ error: 'ไฟล์ภาพไม่ถูกต้อง กรุณาเลือกภาพใหม่อีกครั้ง' });
      }
      const claimedType = match[1] as 'jpeg' | 'png' | 'webp';
      if (!verifyBase64FileSignature(match[2], claimedType)) {
        return res.status(400).json({ error: 'ไฟล์ภาพไม่ถูกต้อง กรุณาเลือกภาพใหม่อีกครั้ง' });
      }
    }
    const tdb = await turso();
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recent = Number((await tdb.execute({
      sql: 'SELECT COUNT(*) AS c FROM problem_reports WHERE student_id = ? AND created_at >= ?',
      args: [user.id, since],
    })).rows[0]?.c || 0);
    if (recent >= 5) {
      return res.status(429).json({ error: 'ส่งปัญหาไปหลายครั้งแล้ว รอสักครู่แล้วค่อยส่งใหม่', code: 'PROBLEM_REPORT_RATE_LIMITED' });
    }
    const duplicate = (await tdb.execute({
      sql: `SELECT id FROM problem_reports
            WHERE student_id = ? AND category = ? AND message = ? AND question_id = ? AND created_at >= ?
            LIMIT 1`,
      args: [user.id, category, message, sanitizeText(body.questionId, 128).trim(), new Date(Date.now() - 10 * 60 * 1000).toISOString()],
    })).rows[0] as unknown as { id: string } | undefined;
    if (duplicate) return res.json({ ok: true, id: duplicate.id, duplicate: true });
    const id = `pr_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const grade = user.role === 'STUDENT'
      ? (await resolveStudentGradeFromTurso(db, user)) ?? resolveStudentEffectiveGrade(db, user)
      : '';
    await tdb.execute({
      sql: `INSERT INTO problem_reports
            (id, student_id, student_name, username, grade_level, category, message,
             page_label, session_id, question_id, screenshot_data_url, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
      args: [
        id, user.id, sanitizeText(user.displayName, 80),
        sanitizeText(
          (user as { username?: string }).username ||
            (typeof user.email === 'string' && user.email.includes('@')
              ? user.email.split('@')[0]
              : user.email || ''),
          80
        ),
        grade,
        category, message, sanitizeText(body.pageLabel, 120).trim(),
        sanitizeText(body.sessionId, 128).trim(), sanitizeText(body.questionId, 128).trim(),
        screenshot || null, nowIso, nowIso,
      ],
    });
    return res.status(201).json({ ok: true, id });
  });

  router.get('/learning-suite/problem-reports/mine', requireVerifiedUser, async (req: SuiteReq, res: Response) => {
    const user = req.verifiedPrincipal!;
    const tdb = await turso();
    const rows = (await tdb.execute({
      sql: `SELECT id, category, message, page_label, question_id, status, admin_reply, created_at, updated_at,
                   CASE WHEN screenshot_data_url IS NULL THEN 0 ELSE 1 END AS has_screenshot
            FROM problem_reports WHERE student_id = ? ORDER BY created_at DESC LIMIT 30`,
      args: [user.id],
    })).rows;
    return res.json({ ok: true, reports: rows });
  });

  router.get('/admin/problem-reports', requireVerifiedUser, requireAdmin, async (req: SuiteReq, res: Response) => {
    const status = sanitizeText(req.query.status, 20).trim();
    const tdb = await turso();
    const rows = (await tdb.execute({
      sql: `SELECT id, student_id, student_name, username, grade_level, category, message,
                   page_label, session_id, question_id, status, admin_reply, created_at, updated_at,
                   CASE WHEN screenshot_data_url IS NULL THEN 0 ELSE 1 END AS has_screenshot
            FROM problem_reports
            WHERE (? = '' OR status = ?)
            ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'read' THEN 1 ELSE 2 END, created_at DESC
            LIMIT 200`,
      args: [status, status],
    })).rows;
    return res.json({ ok: true, reports: rows });
  });

  router.get('/admin/problem-reports/:id/screenshot', requireVerifiedUser, requireAdmin, async (req: SuiteReq, res: Response) => {
    const id = sanitizeText(req.params.id, 128).trim();
    const tdb = await turso();
    const row = (await tdb.execute({
      sql: 'SELECT screenshot_data_url FROM problem_reports WHERE id = ?',
      args: [id],
    })).rows[0] as unknown as { screenshot_data_url: string | null } | undefined;
    if (!row?.screenshot_data_url) return res.status(404).json({ error: 'ไม่มีภาพแนบ' });
    return res.json({ ok: true, screenshotDataUrl: row.screenshot_data_url });
  });

  router.patch('/admin/problem-reports/:id', requireCsrfHeader, requireVerifiedUser, requireAdmin, async (req: SuiteReq, res: Response) => {
    const id = sanitizeText(req.params.id, 128).trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = sanitizeText(body.status, 20).trim();
    if (!['new', 'read', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'สถานะไม่ถูกต้อง' });
    }
    const tdb = await turso();
    const r = await tdb.execute({
      sql: 'UPDATE problem_reports SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?',
      args: [status, sanitizeText(body.adminReply, 500).trim(), new Date().toISOString(), id],
    });
    if (Number(r.rowsAffected || 0) === 0) return res.status(404).json({ error: 'ไม่พบรายการแจ้งปัญหา' });
    return res.json({ ok: true });
  });


  return router;
}
