import crypto from 'node:crypto';
import express from 'express';
import {
  checkAdminPermissionAsync,
  requireSecondaryPermission,
} from './secondaryAdminService.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
import type { NextFunction, Request, Response, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { DbUserRow } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import { getStudentGradeRecord } from './governanceService.ts';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import { computeEffectiveGradeLevel } from '../src/lib/gradePolicy.ts';
import {
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  recordStudentSeenQuestions,
} from './secureQuestionStore.ts';
import { withMathScienceIllustration } from './questionBank/questionIllustrationEnricher.ts';
import type { GradeLevel, IllustrationType, SubjectKey } from '../src/types/exam.ts';
import { serverErrorMessage } from './publicError.ts';
import {
  ASSIGNMENT_GRADE_SHORT_LABELS,
  EXTRA_FUN_LAB_STAGE_IDS,
  FORMULA_FLASHCARDS,
  SCIENCE_ALL_LABS_BONUS_COINS,
  SCIENCE_LAB_REWARD_COINS,
  SCIENCE_VISUAL_LABS,
  SCIENCE_VISUAL_LAB_IDS,
  createDefaultLearningSuiteProgress,
  mergeExtraFunLabRecord,
  normalizeLearningSuiteProgress,
} from '../src/lib/learningSuiteTypes.ts';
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

function normalizeAssignmentGradeTarget(raw: unknown): AssignmentGradeTarget {
  if (typeof raw !== 'string') return 'ALL';
  const normalized = raw.trim().toUpperCase() as AssignmentGradeTarget;
  return ALLOWED_ASSIGNMENT_GRADES.has(normalized) ? normalized : 'ALL';
}

function normalizeStudentGradeOrDefault(raw: unknown, fallback: GradeLevel = 'P6'): GradeLevel {
  if (typeof raw === 'string') {
    const u = raw.trim().toUpperCase();
    if (u === 'P4' || u === 'P5' || u === 'P6') return u;
  }
  return fallback;
}

function normalizeMaxAttemptsPerQuestion(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 2;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 2;
  return Math.max(1, Math.min(2, n));
}

function resolveStudentEffectiveGrade(db: DatabaseSync, user: VerifiedExamPrincipal): GradeLevel {
  if (user.gradeLevel === 'P4' || user.gradeLevel === 'P5' || user.gradeLevel === 'P6') {
    return user.gradeLevel;
  }
  return getStudentGradeRecord(db, user.id).effectiveGrade;
}

function checkStudentAssignmentAccess(
  assignment: DailyAssignmentRecord,
  user: VerifiedExamPrincipal,
  studentGrade: GradeLevel
): { allowed: true } | { allowed: false; error: string } {
  if (user.role !== 'STUDENT') return { allowed: true };
  if (assignment.targetStudentIds.length > 0 && !assignment.targetStudentIds.includes(user.id)) {
    return { allowed: false, error: 'การบ้านนี้ไม่ได้มอบหมายให้บัญชีของคุณ' };
  }
  if (assignment.targetGradeLevel !== 'ALL' && assignment.targetGradeLevel !== studentGrade) {
    return {
      allowed: false,
      error: `การบ้านนี้สำหรับนักเรียนระดับชั้น ${ASSIGNMENT_GRADE_SHORT_LABELS[assignment.targetGradeLevel]} เท่านั้น`,
    };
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
  target_grade_levels_json?: string;
  note_th: string;
  active: number;
  created_by_uid: string;
  created_by_name: string;
  created_at: string;
}


export type AssignmentGradeLevel = 'P4' | 'P5' | 'P6';

export function sanitizeTargetGradeLevels(raw: unknown): AssignmentGradeLevel[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set(['P4', 'P5', 'P6']);
  return Array.from(
    new Set(
      raw
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim().toUpperCase())
        .filter((x) => allowed.has(x))
    )
  ) as AssignmentGradeLevel[];
}

function parseTargetGradeLevelsJson(raw: string | undefined): AssignmentGradeLevel[] {
  try {
    return sanitizeTargetGradeLevels(JSON.parse(raw || '[]'));
  } catch {
    return [];
  }
}

/**
 * คัดรายชื่อนักเรียนตามระดับชั้นจริงตอนสร้างการบ้าน (snapshot)
 * ใช้ grade_level + ปีการศึกษาใน Turso คำนวณชั้นปัจจุบัน ไม่เชื่อรายชื่อจาก client
 */
async function resolveStudentIdsByGrades(
  tdb: Awaited<ReturnType<typeof turso>>,
  grades: AssignmentGradeLevel[]
): Promise<string[]> {
  if (grades.length === 0) return [];
  const rows = (
    await tdb.execute(
      `SELECT uid AS id, grade_level, grade_academic_year FROM users
       WHERE role = 'STUDENT' AND status = 'ACTIVE'`
    )
  ).rows as unknown as Array<{
    id: string;
    grade_level: string | null;
    grade_academic_year: number | null;
  }>;
  const wanted = new Set(grades);
  return rows
    .filter((r) => {
      if (!r.grade_level) return false;
      const effective = computeEffectiveGradeLevel(
        r.grade_level,
        r.grade_academic_year ?? null,
        new Date()
      ).effectiveGrade;
      return wanted.has(effective as AssignmentGradeLevel);
    })
    .map((r) => r.id);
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
  const subj = ALLOWED_SUBJECTS.has(row.subject as LearningSubjectFilter)
    ? (row.subject as LearningSubjectFilter)
    : 'math';
  return {
    id: row.id,
    title: row.title,
    subject: subj,
    topic: row.topic,
    targetGradeLevel: normalizeAssignmentGradeTarget(row.target_grade_level),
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
    targetGradeLevels: parseTargetGradeLevelsJson(row.target_grade_levels_json),
    noteTh: row.note_th || '',
    active: Boolean(row.active),
    createdByUid: row.created_by_uid,
    createdByName: row.created_by_name || 'ผู้ดูแลระบบ',
    createdAt: row.created_at,
  };
}

/** Homework data lives in Turso so assignments survive Render deploys.
 *  Legacy SQLite only keeps wallet/progress/audit for now. */
/** dueAt is a datetime-local string entered in Asia/Bangkok; parse it as +07:00. */
function parseAssignmentDueMs(dueAt: string): number | null {
  if (!dueAt) return null;
  const raw = dueAt.trim();
  const withTz = /(Z|[+-]\d{2}:?\d{2})$/.test(raw)
    ? raw
    : `${raw.length === 10 ? `${raw}T23:59:59` : raw}+07:00`;
  const ms = Date.parse(withTz);
  return Number.isFinite(ms) ? ms : null;
}

async function turso() {
  const client = getTursoClient();
  await ensureTursoSchema(client);
  return client;
}

export interface AutopilotHomeworkConfigRow {
  enabled: boolean;
  /** ชั้นเป้าหมายการบ้านอัตโนมัติ (ว่าง = ทุกคน ค่าเริ่มต้นเดิม) */
  targetGradeLevels: AssignmentGradeLevel[];
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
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
      `SELECT enabled, target_questions, target_min_accuracy_pct, reward_coins, updated_by, updated_at, target_grade_levels_json
       FROM autopilot_homework_config WHERE id = 1`
    )
    .get() as
    | {
        enabled: number;
        target_questions: number;
        target_min_accuracy_pct: number;
        reward_coins: number;
        updated_by: string;
        updated_at: string;
        target_grade_levels_json?: string;
      }
    | undefined;
  if (!row) {
    return {
      enabled: true,
      targetGradeLevels: [],
      targetQuestions: 10,
      targetMinAccuracyPct: 70,
      rewardCoins: 45,
      updatedBy: 'system',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    enabled: Boolean(row.enabled),
    targetGradeLevels: parseTargetGradeLevelsJson(row.target_grade_levels_json),
    targetQuestions: Math.max(5, Math.min(30, Math.round(Number(row.target_questions) || 10))),
    targetMinAccuracyPct: Math.max(
      50,
      Math.min(95, Math.round(Number(row.target_min_accuracy_pct) || 70))
    ),
    rewardCoins: Math.max(10, Math.min(200, Math.round(Number(row.reward_coins) || 45))),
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

  // แยกตามชั้น: คัดรายชื่อตามชั้นจริงตอนสร้าง ถ้าชั้นนั้นไม่มีนักเรียนเลย
  // ไม่สร้างชุด (กันหลุดเป็นส่งทุกคนเพราะรายชื่อว่าง = ทุกคน)
  let targetStudentIds: string[] = [];
  if (cfg.targetGradeLevels.length > 0) {
    targetStudentIds = await resolveStudentIdsByGrades(tdb, cfg.targetGradeLevels);
    if (targetStudentIds.length === 0) {
      return { dateKey, assignmentId, generated: false };
    }
  }
  const autopilotGradeTag =
    cfg.targetGradeLevels.length === 1 ? cfg.targetGradeLevels[0] : 'ALL';
  try {
    await tdb.execute({
      sql: `INSERT OR IGNORE INTO daily_assignments
        (id, title, subject, topic, target_grade_level, max_attempts_per_question, target_questions, target_min_accuracy_pct, reward_coins, due_at, target_student_ids_json, target_grade_levels_json, note_th, active, created_by_uid, created_by_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?, 1, 'system_autopilot', 'ระบบ Autopilot รายวัน', ?, ?)`,
      args: [
        assignmentId,
        title,
        plan.subject,
        plan.topic,
        autopilotGradeTag,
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

export function createLearningSuiteRouter(
  db: DatabaseSync,
  options: LearningSuiteRouterOptions
): Router {
  const router = express.Router();
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: SuiteReq) => req.verifiedPrincipal);
  const verifyGoogleToken = options.googleTokenVerifier ?? verifyFirebaseGoogleIdToken;
  const resolveFbPrincipal = options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;

  // Server-authoritative per-question homework attempt tracker (prevents attempt-1 answer leaks)
  interface HomeworkAttemptState {
    attempts: number;
    eliminatedChoices: number[];
    locked: boolean;
    updatedAt: number;
  }
  const homeworkCheckAttempts = new Map<string, HomeworkAttemptState>();
  const HOMEWORK_ATTEMPT_TTL_MS = 24 * 60 * 60 * 1000;
  const clearAssignmentAttemptsForUser = (userId: string, assignmentId: string) => {
    const prefix = `${userId}:${assignmentId}:`;
    for (const key of homeworkCheckAttempts.keys()) {
      if (key.startsWith(prefix)) homeworkCheckAttempts.delete(key);
    }
  };
  const pruneHomeworkAttempts = (nowMs: number) => {
    if (homeworkCheckAttempts.size < 10_000) return;
    for (const [k, v] of homeworkCheckAttempts) {
      if (nowMs - v.updatedAt > HOMEWORK_ATTEMPT_TTL_MS) {
        homeworkCheckAttempts.delete(k);
      }
    }
  };

  // Ensure Autopilot Homework config table exists (enabled by default for zero-touch daily operation)
  db.exec(`
    CREATE TABLE IF NOT EXISTS autopilot_homework_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      target_questions INTEGER NOT NULL DEFAULT 10,
      target_min_accuracy_pct INTEGER NOT NULL DEFAULT 70,
      reward_coins INTEGER NOT NULL DEFAULT 45,
      updated_by TEXT NOT NULL DEFAULT 'system',
      updated_at TEXT NOT NULL,
      target_grade_levels_json TEXT NOT NULL DEFAULT '[]'
    );
  `);
  try {
    const cols = db.prepare('PRAGMA table_info(autopilot_homework_config)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'target_grade_levels_json')) {
      db.exec("ALTER TABLE autopilot_homework_config ADD COLUMN target_grade_levels_json TEXT NOT NULL DEFAULT '[]'");
    }
  } catch {
    // ตารางเพิ่งสร้างพร้อมคอลัมน์แล้ว
  }
  db.prepare(
    `INSERT OR IGNORE INTO autopilot_homework_config
      (id, enabled, target_questions, target_min_accuracy_pct, reward_coins, updated_by, updated_at)
     VALUES (1, 1, 10, 70, 45, 'system', ?)`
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
    const cookies = parseCookies(req.headers.cookie);
    const rawSid = cookies[options.sessionCookieName];
    if (rawSid && rawSid.length >= 16) {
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

    return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนดำเนินการ' });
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
   * Draw sessions: server-issued question sets without answer keys.
   * Draw responses never include correctIndex/explanation. The first answer
   * per question is recorded server-side; only then is the key revealed.
   * Scores for save/submit are computed from those first answers, never
   * from client-supplied score/total.
   * ========================================================================== */
  type DrawKind = 'extra_lab' | 'sprint30' | 'assignment';
  interface DrawAnswerRecord {
    selectedIndex: number;
    isCorrect: boolean;
    answeredAt: string;
  }
  interface DrawSessionRow {
    id: string;
    user_id: string;
    kind: DrawKind;
    context_key: string;
    question_ids_json: string;
    answers_json: string;
    lifeline_used: number;
    lifeline_question_id: string | null;
    lifeline_eliminated_json: string | null;
    created_at: string;
    expires_at: string;
    completed_at: string | null;
  }
  const DRAW_SESSION_TTL_MS = 6 * 60 * 60 * 1000;

  const parseDrawQuestionIds = (row: DrawSessionRow): string[] => {
    try {
      const parsed = JSON.parse(row.question_ids_json) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : [];
    } catch {
      return [];
    }
  };
  const parseDrawAnswers = (row: DrawSessionRow): Record<string, DrawAnswerRecord> => {
    try {
      const parsed = JSON.parse(row.answers_json) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, DrawAnswerRecord> = {};
      for (const [qid, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!v || typeof v !== 'object') continue;
        const rec = v as Partial<DrawAnswerRecord>;
        if (
          typeof rec.selectedIndex === 'number' &&
          Number.isInteger(rec.selectedIndex) &&
          rec.selectedIndex >= 0 &&
          rec.selectedIndex <= 3 &&
          typeof rec.isCorrect === 'boolean'
        ) {
          out[qid] = {
            selectedIndex: rec.selectedIndex,
            isCorrect: rec.isCorrect,
            answeredAt: typeof rec.answeredAt === 'string' ? rec.answeredAt : '',
          };
        }
      }
      return out;
    } catch {
      return {};
    }
  };

  const createDrawSession = (
    userId: string,
    kind: DrawKind,
    contextKey: string,
    questionIds: string[]
  ): { id: string; expiresAt: string } => {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DRAW_SESSION_TTL_MS).toISOString();
    const id = `lds_${crypto.randomUUID()}`;
    // Opportunistic prune so expired sets do not accumulate forever.
    // Completed sessions are kept 90 days: their recorded wrong answers are
    // the evidence mistake-fixer/hydrate uses to unlock answer keys.
    const evidenceCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `DELETE FROM learning_draw_sessions
       WHERE expires_at < ?
         AND ((completed_at IS NULL AND answers_json = '{}') OR created_at < ?)`
    ).run(now.toISOString(), evidenceCutoff);
    db.prepare(
      `INSERT INTO learning_draw_sessions
        (id, user_id, kind, context_key, question_ids_json, answers_json, lifeline_used, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, '{}', 0, ?, ?)`
    ).run(id, userId, kind, contextKey, JSON.stringify(questionIds), now.toISOString(), expiresAt);
    return { id, expiresAt };
  };

  type DrawSessionLookup =
    | { ok: true; row: DrawSessionRow; questionIds: string[]; answers: Record<string, DrawAnswerRecord> }
    | { ok: false; status: number; error: string };

  const loadDrawSession = (
    rawId: unknown,
    userId: string,
    expect: { kind: DrawKind; contextKey: string }
  ): DrawSessionLookup => {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || !VALID_ID_REGEX.test(id)) {
      return { ok: false, status: 400, error: 'ไม่พบชุดข้อสอบที่เซิร์ฟเวอร์ออกให้ กรุณาเริ่มชุดใหม่' };
    }
    const row = db
      .prepare('SELECT * FROM learning_draw_sessions WHERE id = ?')
      .get(id) as DrawSessionRow | undefined;
    // Same response for missing and other users' sessions: no existence leak.
    if (!row || row.user_id !== userId) {
      return { ok: false, status: 404, error: 'ไม่พบชุดข้อสอบนี้ กรุณาเริ่มชุดใหม่' };
    }
    if (row.kind !== expect.kind || row.context_key !== expect.contextKey) {
      return { ok: false, status: 400, error: 'ชุดข้อสอบนี้ไม่ตรงกับด่าน/การบ้านที่กำลังทำ' };
    }
    if (row.expires_at <= new Date().toISOString()) {
      return { ok: false, status: 410, error: 'ชุดข้อสอบนี้หมดอายุแล้ว กรุณาเริ่มชุดใหม่' };
    }
    return { ok: true, row, questionIds: parseDrawQuestionIds(row), answers: parseDrawAnswers(row) };
  };

  /** Records the first answer for a question in the set (later answers are
   *  ignored and the original result is returned). Caller must have already
   *  verified the question belongs to the set. Returns null if the question
   *  is no longer in the bank. */
  const recordFirstDrawAnswer = (
    session: Extract<DrawSessionLookup, { ok: true }>,
    questionId: string,
    selectedIndex: number
  ): { record: DrawAnswerRecord; correctIndex: number; explanation: string; alreadyAnswered: boolean } | null => {
    const q = getProtectedQuestionsByIds(db, [questionId]).get(questionId);
    if (!q || !q.active || q.qcStatus === 'REJECTED') return null;
    const existing = session.answers[questionId];
    if (existing) {
      return {
        record: existing,
        correctIndex: q.correctIndex,
        explanation: q.explanation || '',
        alreadyAnswered: true,
      };
    }
    const record: DrawAnswerRecord = {
      selectedIndex,
      isCorrect: selectedIndex === q.correctIndex,
      answeredAt: new Date().toISOString(),
    };
    session.answers[questionId] = record;
    db.prepare('UPDATE learning_draw_sessions SET answers_json = ? WHERE id = ?').run(
      JSON.stringify(session.answers),
      session.row.id
    );
    return { record, correctIndex: q.correctIndex, explanation: q.explanation || '', alreadyAnswered: false };
  };

  /** Records/updates the graded answer for homework, where a wrong first
   *  attempt may be retried: only the final (correct or last) attempt is
   *  recorded, so the second chance can still earn the point. */
  const recordFinalDrawAnswer = (
    session: Extract<DrawSessionLookup, { ok: true }>,
    questionId: string,
    selectedIndex: number,
    isCorrect: boolean
  ): DrawAnswerRecord => {
    const record: DrawAnswerRecord = {
      selectedIndex,
      isCorrect,
      answeredAt: new Date().toISOString(),
    };
    session.answers[questionId] = record;
    db.prepare('UPDATE learning_draw_sessions SET answers_json = ? WHERE id = ?').run(
      JSON.stringify(session.answers),
      session.row.id
    );
    return record;
  };

  const computeDrawScore = (
    session: Extract<DrawSessionLookup, { ok: true }>
  ): { score: number; total: number } => {
    const total = session.questionIds.length;
    const score = session.questionIds.filter((qid) => session.answers[qid]?.isCorrect).length;
    return { score, total };
  };

  const markDrawSessionCompleted = (sessionId: string): void => {
    db.prepare(
      'UPDATE learning_draw_sessions SET completed_at = ? WHERE id = ? AND completed_at IS NULL'
    ).run(new Date().toISOString(), sessionId);
  };

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/draw-sessions/:id/check
   * Reveal the key for one question AFTER the first answer is recorded.
   * ========================================================================== */
  router.post(
    '/learning-suite/draw-sessions/:id/check',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { questionId?: unknown; selectedIndex?: unknown };
      const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
      const selectedIndex = Number(body.selectedIndex);
      if (!questionId || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
        return res.status(400).json({ error: 'คำตอบไม่ถูกต้อง' });
      }
      // Kind/context are read from the session itself here; the save/submit
      // endpoints re-validate them against the stage/day/assignment.
      const id = (req.params.id || '').trim();
      const row = VALID_ID_REGEX.test(id)
        ? (db.prepare('SELECT * FROM learning_draw_sessions WHERE id = ?').get(id) as
            | DrawSessionRow
            | undefined)
        : undefined;
      if (!row || row.user_id !== user.id) {
        return res.status(404).json({ error: 'ไม่พบชุดข้อสอบนี้ กรุณาเริ่มชุดใหม่' });
      }
      if (row.expires_at <= new Date().toISOString()) {
        return res.status(410).json({ error: 'ชุดข้อสอบนี้หมดอายุแล้ว กรุณาเริ่มชุดใหม่' });
      }
      if (row.completed_at) {
        return res.status(409).json({ error: 'ชุดข้อสอบนี้ส่งผลไปแล้ว' });
      }
      if (row.kind === 'assignment') {
        return res.status(400).json({
          error: 'การบ้านต้องตรวจผ่าน endpoint การบ้านเท่านั้น (มีกฎจำนวนครั้งตอบ)',
        });
      }
      const session: Extract<DrawSessionLookup, { ok: true }> = {
        ok: true,
        row,
        questionIds: parseDrawQuestionIds(row),
        answers: parseDrawAnswers(row),
      };
      if (!session.questionIds.includes(questionId)) {
        return res.status(400).json({ error: 'ข้อนี้ไม่ได้อยู่ในชุดที่เซิร์ฟเวอร์ออกให้' });
      }
      const result = recordFirstDrawAnswer(session, questionId, selectedIndex);
      if (!result) {
        return res.status(404).json({ error: 'ไม่พบข้อนี้ในคลังข้อสอบ' });
      }
      return res.json({
        ok: true,
        questionId,
        selectedIndex: result.record.selectedIndex,
        isCorrect: result.record.isCorrect,
        correctIndex: result.correctIndex,
        explanation: result.explanation,
        alreadyAnswered: result.alreadyAnswered,
      });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/draw-sessions/:id/lifeline
   * Sprint 30 50/50: once per session, only for an unanswered question in
   * the issued set. Returns two wrong choice indices to eliminate.
   * ========================================================================== */
  router.post(
    '/learning-suite/draw-sessions/:id/lifeline',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { questionId?: unknown };
      const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
      if (!questionId) {
        return res.status(400).json({ error: 'คำตอบไม่ถูกต้อง' });
      }
      const id = (req.params.id || '').trim();
      const row = VALID_ID_REGEX.test(id)
        ? (db.prepare('SELECT * FROM learning_draw_sessions WHERE id = ?').get(id) as
            | DrawSessionRow
            | undefined)
        : undefined;
      if (!row || row.user_id !== user.id) {
        return res.status(404).json({ error: 'ไม่พบชุดข้อสอบนี้ กรุณาเริ่มชุดใหม่' });
      }
      if (row.kind !== 'sprint30') {
        return res.status(400).json({ error: 'ตัวช่วย 50/50 ใช้ได้เฉพาะภารกิจ 30 วัน' });
      }
      if (row.expires_at <= new Date().toISOString()) {
        return res.status(410).json({ error: 'ชุดข้อสอบนี้หมดอายุแล้ว กรุณาเริ่มชุดใหม่' });
      }
      if (row.completed_at) {
        return res.status(409).json({ error: 'ชุดข้อสอบนี้ส่งผลไปแล้ว' });
      }
      const questionIds = parseDrawQuestionIds(row);
      if (!questionIds.includes(questionId)) {
        return res.status(400).json({ error: 'ข้อนี้ไม่ได้อยู่ในชุดที่เซิร์ฟเวอร์ออกให้' });
      }
      if (row.lifeline_used) {
        if (row.lifeline_question_id === questionId && row.lifeline_eliminated_json) {
          try {
            const eliminated = JSON.parse(row.lifeline_eliminated_json) as number[];
            return res.json({ ok: true, questionId, eliminatedIndices: eliminated, alreadyUsed: true });
          } catch {
            // fall through to conflict below
          }
        }
        return res.status(409).json({ error: 'ใช้ตัวช่วย 50/50 ในชุดนี้ไปแล้ว' });
      }
      const answers = parseDrawAnswers(row);
      if (answers[questionId]) {
        return res.status(409).json({ error: 'ตอบข้อนี้ไปแล้ว ใช้ตัวช่วยไม่ได้' });
      }
      const q = getProtectedQuestionsByIds(db, [questionId]).get(questionId);
      if (!q || !q.active || q.qcStatus === 'REJECTED') {
        return res.status(404).json({ error: 'ไม่พบข้อนี้ในคลังข้อสอบ' });
      }
      const wrong = [0, 1, 2, 3].filter((i) => i !== q.correctIndex);
      for (let i = wrong.length - 1; i > 0; i -= 1) {
        const j = crypto.randomInt(0, i + 1);
        [wrong[i], wrong[j]] = [wrong[j], wrong[i]];
      }
      const eliminatedIndices = wrong.slice(0, 2).sort((a, b) => a - b);
      db.prepare(
        `UPDATE learning_draw_sessions
         SET lifeline_used = 1, lifeline_question_id = ?, lifeline_eliminated_json = ?
         WHERE id = ? AND lifeline_used = 0`
      ).run(questionId, JSON.stringify(eliminatedIndices), row.id);
      return res.json({ ok: true, questionId, eliminatedIndices, alreadyUsed: false });
    }
  );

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
        'SELECT * FROM daily_assignments WHERE active = 1 ORDER BY created_at DESC LIMIT 50'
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

    const studentGrade = resolveStudentEffectiveGrade(db, user);
    const assignments: StudentAssignmentView[] = [];
    const adminSeesAllAssignments =
      user.role === 'SUPER_ADMIN' ||
      (user.role === 'ADMIN' &&
        (await checkAdminPermissionAsync(db, user, 'canManageHomework')).allowed);
    for (const row of assignmentRows) {
      const a = rowToAssignment(row);
      const access = checkStudentAssignmentAccess(a, user, studentGrade);
      if (!access.allowed) continue;
      if (
        user.role === 'ADMIN' &&
        !adminSeesAllAssignments &&
        a.targetStudentIds.length > 0 &&
        !a.targetStudentIds.includes(user.id)
      ) {
        continue;
      }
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
   * STUDENT: POST /api/learning-suite/flashcards/save
   * ========================================================================== */
  router.post(
    '/learning-suite/flashcards/save',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { masteredCardIds?: unknown };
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

      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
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
          error: serverErrorMessage(err, 'บันทึกความคืบหน้าการ์ดสูตรไม่สำเร็จ'),
        });
      }

      return res.json({ ok: true, progress: nextProgress, coinsAwarded });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mental-math/finish
   * ========================================================================== */
  router.post(
    '/learning-suite/mental-math/finish',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        correctCount?: unknown;
        attemptedCount?: unknown;
        maxStreak?: unknown;
        level?: unknown;
      };

      const correctCount = Math.max(0, Math.min(120, Math.round(Number(body.correctCount) || 0)));
      const attemptedCount = Math.max(
        correctCount,
        Math.min(150, Math.round(Number(body.attemptedCount) || 0))
      );
      const maxStreak = Math.max(0, Math.min(correctCount, Math.round(Number(body.maxStreak) || 0)));
      const level = Math.max(1, Math.min(4, Math.round(Number(body.level) || 1)));

      const nowIso = new Date().toISOString();
      const todayKey = getBangkokDateKey(new Date());
      let coinsAwarded = 0;
      let nextProgress: UserLearningSuiteProgress;

      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const runsToday =
          current.mentalMathRewardedDate === todayKey ? current.mentalMathRewardedRunsToday : 0;

        // Reward up to 3 sprint sessions per day, capped at 30 coins per run
        if (correctCount >= 5 && runsToday < 3) {
          const calcCoins = Math.min(30, Math.max(10, Math.round(correctCount * 1.5 + maxStreak * 0.5)));
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: calcCoins,
            sourceLabel: `คิดเลขเร็ว 2 นาที (ระดับ ${level})`,
            detail: `ตอบถูก ${correctCount}/${attemptedCount} ข้อ · ต่อเนื่องสูงสุด ${maxStreak} ข้อ`,
            relatedRunId: `mm_${todayKey}_${runsToday + 1}_${crypto.randomBytes(3).toString('hex')}`,
            nowIso,
          });
          coinsAwarded = r.awarded;
        }

        nextProgress = saveUserSuiteProgress(db, {
          ...current,
          mentalMathBestScore: Math.max(current.mentalMathBestScore, correctCount),
          mentalMathTotalRuns: current.mentalMathTotalRuns + 1,
          mentalMathRewardedDate: todayKey,
          mentalMathRewardedRunsToday: coinsAwarded > 0 ? runsToday + 1 : runsToday,
        });
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: serverErrorMessage(err, 'บันทึกผลคิดเลขเร็วไม่สำเร็จ'),
        });
      }

      return res.json({ ok: true, progress: nextProgress, coinsAwarded });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mistake-fixer/record
   * ========================================================================== */
  router.post(
    '/learning-suite/mistake-fixer/record',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        results?: Array<{ questionId?: unknown; correct?: unknown }>;
      };

      if (!Array.isArray(body.results) || body.results.length === 0 || body.results.length > 20) {
        return res.status(400).json({ error: 'รายการผลติวซ่อมไม่ถูกต้อง' });
      }

      const nowIso = new Date().toISOString();
      let newlyGraduatedCount = 0;
      let coinsAwarded = 0;
      let nextProgress: UserLearningSuiteProgress;

      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const mp = { ...current.mistakeProgress };
        const gradSet = new Set(current.graduatedMistakeIds);

        for (const item of body.results) {
          const qid = typeof item.questionId === 'string' ? item.questionId.trim().slice(0, 120) : '';
          if (!qid) continue;
          const isCorrect = Boolean(item.correct);
          const prev = mp[qid] ?? {
            consecutiveCorrect: 0,
            totalAttempts: 0,
            graduated: gradSet.has(qid),
            lastPracticedAt: '',
          };
          const nextConsec = isCorrect ? prev.consecutiveCorrect + 1 : 0;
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
        }

        if (newlyGraduatedCount > 0) {
          const grant = Math.min(60, newlyGraduatedCount * 15);
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: grant,
            sourceLabel: 'ติวซ่อมข้อผิดปิดจุดอ่อนสำเร็จ',
            detail: `แก้ข้อผิดถูกติดกัน 2 รอบและปิดจุดอ่อนได้เพิ่ม ${newlyGraduatedCount} ข้อ`,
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
          // ignore
        }
        return res.status(500).json({
          error: serverErrorMessage(err, 'บันทึกผลติวซ่อมข้อผิดไม่สำเร็จ'),
        });
      }

      return res.json({
        ok: true,
        progress: nextProgress,
        newlyGraduatedCount,
        coinsAwarded,
      });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/science-lab/complete
   * ========================================================================== */
  router.post(
    '/learning-suite/science-lab/complete',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { labId?: unknown; challengesCleared?: unknown };
      const labId = typeof body.labId === 'string' ? (body.labId.trim() as ScienceVisualLabId) : null;
      const challengesCleared = Math.round(Number(body.challengesCleared) || 0);

      if (!labId || !SCIENCE_VISUAL_LAB_IDS.includes(labId)) {
        return res.status(400).json({ error: 'รหัสห้องทดลองวิทยาศาสตร์ไม่ถูกต้อง' });
      }
      if (challengesCleared < 3) {
        return res.status(400).json({ error: 'ต้องทำภารกิจครบทั้ง 3 ข้อในห้องทดลองก่อน' });
      }

      const labMeta = SCIENCE_VISUAL_LABS.find((l) => l.id === labId)!;
      const nowIso = new Date().toISOString();
      let coinsAwarded = 0;
      let allLabsBonusAwarded = 0;
      let nextProgress: UserLearningSuiteProgress;

      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const alreadyPassed = current.scienceLabs[labId].passed;

        if (!alreadyPassed) {
          const r = creditWalletAndLedger(db, {
            userId: user.id,
            displayName: user.displayName,
            coins: SCIENCE_LAB_REWARD_COINS,
            sourceLabel: `ผ่านห้องทดลองวิทย์: ${labMeta.shortTitleTh}`,
            detail: `ทำภารกิจครบ 3/3 ใน ${labMeta.titleTh}`,
            relatedRunId: `scilab_${labId}`,
            nowIso,
          });
          coinsAwarded += r.awarded;
        }

        const nextScienceLabs = {
          ...current.scienceLabs,
          [labId]: {
            passed: true,
            challengesCleared: Math.max(current.scienceLabs[labId].challengesCleared, challengesCleared),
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
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: serverErrorMessage(err, 'บันทึกผลห้องทดลองวิทยาศาสตร์ไม่สำเร็จ'),
        });
      }

      return res.json({
        ok: true,
        progress: nextProgress,
        coinsAwarded,
        allLabsBonusAwarded,
      });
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
        // Legacy score/total are accepted in the payload shape but ignored:
        // the score is computed from first answers recorded server-side.
        score?: unknown;
        total?: unknown;
      };
      const stageId = typeof body.stageId === 'string' ? body.stageId.trim() : '';
      if (!stageId || !allowedExtraStageSet.has(stageId)) {
        return res.status(400).json({ error: 'รหัสด่าน Fun Lab ไม่ถูกต้อง' });
      }
      const session = loadDrawSession(body.drawSessionId, user.id, {
        kind: 'extra_lab',
        contextKey: stageId,
      });
      if (!session.ok) {
        return res.status(session.status).json({ error: session.error });
      }
      const { score, total } = computeDrawScore(session);
      if (total < 1) {
        return res.status(400).json({ error: 'ชุดข้อสอบนี้ไม่มีข้อสอบ กรุณาเริ่มชุดใหม่' });
      }
      if (session.row.completed_at) {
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
        markDrawSessionCompleted(session.row.id);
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
          error: serverErrorMessage(err, 'บันทึกดาว Fun Lab ไม่สำเร็จ'),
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

  const pickUnseenFirst = <T extends { id: string }>(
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
    return {
      picked: [...unseen, ...seenSorted].slice(0, limit),
      unseenCount: unseen.length,
    };
  };

  router.post(
    '/learning-suite/extra-labs/draw',
    requireCsrfHeader,
    requireVerifiedUser,
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { stageId?: unknown; count?: unknown };
      const stageId = typeof body.stageId === 'string' ? body.stageId.trim() : '';
      const spec = EXTRA_FUN_LAB_STAGE_SPECS[stageId];
      if (!spec) {
        return res.status(400).json({ error: 'รหัสด่าน Fun Lab ไม่ถูกต้อง' });
      }
      const requested = Math.max(1, Math.min(12, Math.round(Number(body.count) || 8)));

      const rows = db
        .prepare(
          `SELECT id, subject, topic, subtopic, difficulty, question_text, choices_json, correct_index,
                  hint, explanation, illustration_type, illustration_data_json
           FROM protected_questions
           WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ?`
        )
        .all(spec.subject) as RawProtectedRow[];

      const validRows = rows.filter((r) => {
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
      recordStudentSeenQuestions(db, user.id, picked.map((r) => r.id));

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
        // No correctIndex/explanation before answering: the key is revealed
        // by POST /draw-sessions/:id/check after the first answer is stored.
        return {
          id: r.id,
          subject: r.subject,
          topic: r.topic || '',
          subtopic: r.subtopic || '',
          difficulty: r.difficulty || 'NORMAL',
          question: r.question_text,
          choices,
          hint: r.hint || '',
          illustration_type: enriched.illustration_type || 'none',
          illustration_data: enriched.illustration_data || undefined,
        };
      });

      const drawSession = createDrawSession(
        user.id,
        'extra_lab',
        stageId,
        picked.map((r) => r.id)
      );
      return res.json({
        ok: true,
        drawSessionId: drawSession.id,
        drawSessionExpiresAt: drawSession.expiresAt,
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
    (req: SuiteReq, res: Response) => {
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
    (req: SuiteReq, res: Response) => {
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
           WHERE active = 1 AND qc_status != 'REJECTED' AND subject IN (${placeholders})`
        )
        .all(...subjectList) as Array<RawProtectedRow & { source_tag: string | null }>;

      const validRows = allRows.filter((r) => {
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

      recordStudentSeenQuestions(db, user.id, selectedRows.map((r) => r.id));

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
        // No correctIndex/explanation before answering (see extra-labs draw).
        return {
          id: r.id,
          subject: r.subject,
          topic: r.topic || '',
          subtopic: r.subtopic || '',
          difficulty: r.difficulty || 'NORMAL',
          question: r.question_text,
          choices,
          hint: r.hint || '',
          illustration_type: enriched.illustration_type || 'none',
          illustration_data: enriched.illustration_data || undefined,
          sourceTag: isOnetRow(r) ? 'O-NET ป.6' : 'สอบเข้า ม.1',
          trapKeywords: detectTrapKeywords(r.question_text),
        };
      });

      const drawSession = createDrawSession(
        user.id,
        'sprint30',
        String(spec.day),
        selectedRows.map((r) => r.id)
      );
      return res.json({
        ok: true,
        drawSessionId: drawSession.id,
        drawSessionExpiresAt: drawSession.expiresAt,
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
    (req: SuiteReq, res: Response) => {
      const user = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        day?: unknown;
        drawSessionId?: unknown;
        // Legacy score/total are ignored; score comes from recorded answers.
        score?: unknown;
        total?: unknown;
        elapsedSec?: unknown;
        trapsSpotted?: unknown;
      };
      const spec = getSprint30DaySpec(Number(body.day));
      if (!spec) {
        return res.status(400).json({ error: 'หมายเลขวันที่ภารกิจ 30 วันไม่ถูกต้อง' });
      }
      const session = loadDrawSession(body.drawSessionId, user.id, {
        kind: 'sprint30',
        contextKey: String(spec.day),
      });
      if (!session.ok) {
        return res.status(session.status).json({ error: session.error });
      }
      const { score, total } = computeDrawScore(session);
      if (total < 1) {
        return res.status(400).json({ error: 'ชุดข้อสอบนี้ไม่มีข้อสอบ กรุณาเริ่มชุดใหม่' });
      }
      const elapsedSec = Math.max(1, Math.min(3600, Math.round(Number(body.elapsedSec) || 60)));
      const trapsSpotted = Math.max(0, Math.min(30, Math.round(Number(body.trapsSpotted) || 0)));
      if (session.row.completed_at) {
        const current = getUserSuiteProgress(db, user.id);
        return res.json({
          ok: true,
          score,
          total,
          alreadySaved: true,
          record: current.sprint30Records[String(spec.day)] ?? null,
          records: current.sprint30Records,
        });
      }
      const nowIso = new Date().toISOString();

      try {
        db.exec('BEGIN IMMEDIATE');
        const current = getUserSuiteProgress(db, user.id);
        const key = String(spec.day);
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
        markDrawSessionCompleted(session.row.id);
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
          error: serverErrorMessage(err, 'บันทึกผลภารกิจ 30 วันไม่สำเร็จ'),
        });
      }
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/mistake-fixer/hydrate
   * Hydrates real wrong-book question IDs from protected_questions so Smart
   * Mistake Fixer drills actual missed questions instead of repeating fallbacks.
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

      // STUDENT: exposure alone is not enough anymore (that made hydrate an
      // answer oracle for any drawn question). Require server-side evidence
      // of a wrong first answer: a learning draw session answer, or a secure
      // exam attempt answered incorrectly.
      const wrongEvidenceIds = (): Set<string> => {
        const evidence = new Set<string>();
        const drawRows = db
          .prepare(
            `SELECT answers_json FROM learning_draw_sessions
             WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`
          )
          .all(user.id) as Array<{ answers_json: string }>;
        for (const r of drawRows) {
          try {
            const parsed = JSON.parse(r.answers_json) as Record<
              string,
              { selectedIndex?: unknown; isCorrect?: unknown }
            >;
            for (const [qid, rec] of Object.entries(parsed)) {
              if (rec && rec.isCorrect === false && typeof rec.selectedIndex === 'number') {
                evidence.add(qid);
              }
            }
          } catch {
            // ignore malformed rows
          }
        }
        const examRows = db
          .prepare(
            `SELECT attempts_json FROM secure_exam_sessions
             WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 200`
          )
          .all(user.id) as Array<{ attempts_json: string }>;
        for (const r of examRows) {
          try {
            const parsed = JSON.parse(r.attempts_json) as Record<
              string,
              {
                questionId?: unknown;
                selectedIndex?: unknown;
                isCorrect?: unknown;
                firstAttempt?: { selectedIndex?: unknown; isCorrect?: unknown } | null;
              }
            >;
            for (const [key, att] of Object.entries(parsed)) {
              if (!att || typeof att !== 'object') continue;
              const qid = typeof att.questionId === 'string' ? att.questionId : key;
              const first = att.firstAttempt;
              const wrongFirst =
                first && first.isCorrect === false && typeof first.selectedIndex === 'number';
              const wrongAttempt =
                att.isCorrect === false && typeof att.selectedIndex === 'number';
              if (wrongFirst || wrongAttempt) evidence.add(qid);
            }
          } catch {
            // ignore malformed rows
          }
        }
        return evidence;
      };
      const evidenceIds = user.role === 'STUDENT' ? wrongEvidenceIds() : null;
      const allowedIds = evidenceIds ? ids.filter((id) => evidenceIds.has(id)) : ids;
      if (allowedIds.length === 0) {
        return res.json({ ok: true, items: [] });
      }

      const qMap = getProtectedQuestionsByIds(db, allowedIds);
      const qRows = Array.from(qMap.values());
      const items = qRows
        .filter(
          (q) =>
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
          return {
            questionId: q.id,
            subject: subj,
            topic: q.topic || 'ทบทวนข้อที่เคยผิด',
            questionText: q.question,
            choices: [q.choices[0], q.choices[1], q.choices[2], q.choices[3]],
            correctIndex: q.correctIndex,
            hints: [
              q.hint || 'ลองอ่านเงื่อนไขโจทย์และตัดตัวเลือกที่ไม่สมเหตุสมผลออกก่อน',
              q.explanation ? `แนวคิดหลัก: ${q.explanation.slice(0, 120)}` : 'ค่อยๆ แทนค่าตรวจคำตอบทีละขั้น',
            ],
            explanationTh: q.explanation || 'ทบทวนวิธีคิดจากคำตอบที่ถูกต้อง',
            source: 'wrong_book' as const,
            wrongCount: countMap.get(q.id) ?? 1,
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
      const studentGrade = resolveStudentEffectiveGrade(db, user);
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
      const exposureMap = getStudentQuestionExposureMap(db, user.id);
      const picked: Array<{
        id: string;
        subject: string;
        topic: string;
        gradeLevel: GradeLevel;
        questionText: string;
        choices: string[];
      }> = [];
      const seenInBatch = new Set<string>();

      const collect = (subject: LearningSubjectFilter, search: string) => {
        if (picked.length >= target) return;
        const params: Array<string> = [effectiveQuestionGrade];
        let sql = `SELECT id, subject, topic, subtopic, difficulty, question_text, choices_json, correct_index,
                          hint, explanation, illustration_type, illustration_data_json
                   FROM protected_questions
                   WHERE active = 1 AND grade_level = ? AND qc_status != 'REJECTED'`;
        if (subject !== 'all') {
          sql += ' AND subject = ?';
          params.push(subject);
        }
        if (search) {
          const like = `%${search}%`;
          sql += ' AND (topic LIKE ? OR subtopic LIKE ? OR question_text LIKE ?)';
          params.push(like, like, like);
        }
        const candidates = (db.prepare(sql).all(...params) as RawProtectedRow[]).filter((q) => {
          if (seenInBatch.has(q.id) || !q.question_text || !q.choices_json) return false;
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
          const choices = JSON.parse(q.choices_json) as string[];
          picked.push({
            id: q.id,
            subject: q.subject,
            topic: q.topic || assignment.topic || '',
            gradeLevel: effectiveQuestionGrade,
            questionText: q.question_text,
            choices: choices.slice(0, 4),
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

      clearAssignmentAttemptsForUser(user.id, assignmentId);
      recordStudentSeenQuestions(db, user.id, picked.map((q) => q.id));
      const drawSession = createDrawSession(
        user.id,
        'assignment',
        assignmentId,
        picked.map((q) => q.id)
      );
      return res.json({
        ok: true,
        assignmentId,
        drawSessionId: drawSession.id,
        drawSessionExpiresAt: drawSession.expiresAt,
        targetQuestions: target,
        targetGradeLevel: assignment.targetGradeLevel,
        effectiveGradeLevel: effectiveQuestionGrade,
        maxAttemptsPerQuestion: assignment.maxAttemptsPerQuestion,
        questions: picked,
      });
    }
  );


  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/assignments/:id/check
   * Supports up to assignment.maxAttemptsPerQuestion (default 2) chances per question.
   * On wrong attempt 1, withholds correctIndex & explanation and returns a hint
   * so the student gets a fair second chance without answer leakage.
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
      };
      const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
      const selectedIndex = Number(body.selectedIndex);
      if (!questionId || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
        return res.status(400).json({ error: 'คำตอบไม่ถูกต้อง' });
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
      const studentGrade = resolveStudentEffectiveGrade(db, user);
      const access = checkStudentAssignmentAccess(assignment, user, studentGrade);
      if (!access.allowed) {
        return res.status(403).json({ error: access.error });
      }
      // The question must belong to the set issued to this user for this
      // assignment; subject matching alone was an answer oracle.
      const session = loadDrawSession(body.drawSessionId, user.id, {
        kind: 'assignment',
        contextKey: assignmentId,
      });
      if (!session.ok) {
        return res.status(session.status).json({ error: session.error });
      }
      if (session.row.completed_at) {
        return res.status(409).json({ error: 'การบ้านชุดนี้ส่งไปแล้ว' });
      }
      if (!session.questionIds.includes(questionId)) {
        return res.status(400).json({ error: 'ข้อนี้ไม่ได้อยู่ในชุดการบ้านที่เซิร์ฟเวอร์ออกให้' });
      }
      const q = getProtectedQuestionsByIds(db, [questionId]).get(questionId);
      const requiredGrade: GradeLevel | null =
        assignment.targetGradeLevel !== 'ALL'
          ? assignment.targetGradeLevel
          : user.role === 'STUDENT'
            ? studentGrade
            : null;
      if (
        !q ||
        !q.active ||
        q.qcStatus === 'REJECTED' ||
        (assignment.subject !== 'all' && q.subject !== assignment.subject) ||
        (requiredGrade && q.gradeLevel !== requiredGrade)
      ) {
        return res.status(404).json({ error: 'ไม่พบข้อนี้ในชุดการบ้าน' });
      }

      const nowMs = Date.now();
      pruneHomeworkAttempts(nowMs);
      const maxAttempts = assignment.maxAttemptsPerQuestion;
      const attemptKey = `${user.id}:${assignmentId}:${questionId}`;
      const existing = homeworkCheckAttempts.get(attemptKey);
      const isCorrect = selectedIndex === q.correctIndex;

      if (existing?.locked) {
        const recorded = session.answers[questionId];
        return res.json({
          ok: true,
          questionId,
          selectedIndex: recorded?.selectedIndex ?? selectedIndex,
          isCorrect: recorded?.isCorrect ?? isCorrect,
          attemptNumber: existing.attempts,
          maxAttempts,
          attemptsRemaining: 0,
          canRetry: false,
          correctIndex: q.correctIndex,
          explanation: q.explanation || '',
          alreadyAnswered: true,
        });
      }

      if (existing && existing.eliminatedChoices.includes(selectedIndex)) {
        return res.status(400).json({
          error: 'คุณเลือกตัวเลือกนี้ไปแล้วในครั้งที่ 1 กรุณาเลือกคำตอบอื่น',
        });
      }

      const nextAttempt = (existing?.attempts ?? 0) + 1;
      const nextEliminated = isCorrect
        ? existing?.eliminatedChoices ?? []
        : Array.from(new Set([...(existing?.eliminatedChoices ?? []), selectedIndex]));

      if (isCorrect || nextAttempt >= maxAttempts) {
        homeworkCheckAttempts.set(attemptKey, {
          attempts: nextAttempt,
          eliminatedChoices: nextEliminated,
          locked: true,
          updatedAt: nowMs,
        });
        recordFinalDrawAnswer(session, questionId, selectedIndex, isCorrect);
        return res.json({
          ok: true,
          questionId,
          selectedIndex,
          isCorrect,
          attemptNumber: nextAttempt,
          maxAttempts,
          attemptsRemaining: 0,
          canRetry: false,
          correctIndex: q.correctIndex,
          explanation: q.explanation || '',
        });
      }

      homeworkCheckAttempts.set(attemptKey, {
        attempts: nextAttempt,
        eliminatedChoices: nextEliminated,
        locked: false,
        updatedAt: nowMs,
      });
      return res.json({
        ok: true,
        questionId,
        selectedIndex,
        isCorrect: false,
        attemptNumber: nextAttempt,
        maxAttempts,
        attemptsRemaining: maxAttempts - nextAttempt,
        canRetry: true,
        hint: q.hint || '',
      });
    }
  );

  /* ==========================================================================
   * STUDENT: POST /api/learning-suite/assignments/:id/submit
   * The server grades the submitted answers against the protected bank;
   * client-supplied score/totalQuestions are never trusted.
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
      const studentGrade = resolveStudentEffectiveGrade(db, user);
      const access = checkStudentAssignmentAccess(assignment, user, studentGrade);
      if (!access.allowed) {
        return res.status(403).json({ error: access.error });
      }

      const body = (req.body ?? {}) as { drawSessionId?: unknown; answers?: unknown };
      const session = loadDrawSession(body.drawSessionId, user.id, {
        kind: 'assignment',
        contextKey: assignmentId,
      });
      if (!session.ok) {
        return res.status(session.status).json({ error: session.error });
      }
      const rawAnswers = body.answers === undefined ? [] : body.answers;
      if (!Array.isArray(rawAnswers) || rawAnswers.length > 50) {
        return res.status(400).json({ error: 'รูปแบบคำตอบรายข้อไม่ถูกต้อง' });
      }
      const issuedSet = new Set(session.questionIds);
      const submitted = new Map<string, number>();
      for (const item of rawAnswers as Array<{ questionId?: unknown; selectedIndex?: unknown }>) {
        const qid = typeof item?.questionId === 'string' ? item.questionId.trim() : '';
        const sel = Number(item?.selectedIndex);
        if (!qid || !Number.isInteger(sel) || sel < 0 || sel > 3) {
          return res.status(400).json({ error: 'รูปแบบคำตอบรายข้อไม่ถูกต้อง' });
        }
        if (!issuedSet.has(qid)) {
          return res
            .status(400)
            .json({ error: 'มีข้อที่ไม่ได้อยู่ในชุดการบ้านที่เซิร์ฟเวอร์ออกให้' });
        }
        if (!submitted.has(qid)) submitted.set(qid, sel);
      }
      // Record answers that were never checked. Questions already checked
      // keep their recorded final answer (correct or last attempt), so
      // seeing the explanation cannot be used to change the graded answer.
      // A wrong first attempt with a retry left is not recorded by check,
      // so the submitted (second-attempt) answer is what gets graded.
      for (const [qid, sel] of submitted) {
        if (!session.answers[qid]) {
          recordFirstDrawAnswer(session, qid, sel);
        }
      }
      const { score, total: totalQuestions } = computeDrawScore(session);
      if (totalQuestions === 0) {
        return res.status(400).json({ error: 'ชุดการบ้านนี้ไม่มีข้อสอบ กรุณาเริ่มชุดใหม่' });
      }
      clearAssignmentAttemptsForUser(user.id, assignmentId);
      const accuracyPct = Math.round((score / totalQuestions) * 1000) / 10;
      const passed = accuracyPct >= assignment.targetMinAccuracyPct;
      const dueMs = parseAssignmentDueMs(assignment.dueAt);
      const late = dueMs !== null && Date.now() > dueMs;

      const nowIso = new Date().toISOString();
      let coinsAwarded = 0;

      try {
        const prevSub = (
          await tdb.execute({
            sql: 'SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?',
            args: [assignmentId, user.id],
          })
        ).rows[0] as unknown as
          | { id: string; score: number; total_questions: number; accuracy_pct: number; passed: number; coins_awarded: number }
          | undefined;

        let recordedCoins = Number(prevSub?.coins_awarded || 0);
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

        const bestPassed = passed || Boolean(prevSub?.passed);
        const totalCoinsRecorded = recordedCoins;

        if (prevSub) {
          const prevAccuracy = Number(prevSub.accuracy_pct || 0);
          const prevScore = Number(prevSub.score || 0);
          const isBetterAttempt =
            (passed && !prevSub.passed) ||
            accuracyPct > prevAccuracy ||
            (accuracyPct === prevAccuracy && score > prevScore);
          await tdb.execute({
            sql: `UPDATE assignment_submissions
             SET score = ?, total_questions = ?, accuracy_pct = ?, passed = ?, coins_awarded = ?, submitted_at = ?
             WHERE id = ?`,
            args: [
              isBetterAttempt ? score : prevScore,
              isBetterAttempt ? totalQuestions : Number(prevSub.total_questions || totalQuestions),
              isBetterAttempt ? accuracyPct : prevAccuracy,
              bestPassed ? 1 : 0,
              totalCoinsRecorded,
              nowIso,
              prevSub.id,
            ],
          });
        } else {
          await tdb.execute({
            sql: `INSERT INTO assignment_submissions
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
        }
      } catch (err) {
        return res.status(500).json({
          error: serverErrorMessage(err, 'บันทึกการส่งการบ้านไม่สำเร็จ'),
        });
      }

      markDrawSessionCompleted(session.row.id);
      return res.json({
        ok: true,
        score,
        totalQuestions,
        accuracyPct,
        passed,
        late,
        coinsAwarded,
      });
    }
  );

  /* ==========================================================================
   * ADMIN: GET /api/admin/assignments
   * ========================================================================== */
  router.get('/admin/assignments', requireVerifiedUser, requireAdmin, requirePerm('canManageHomework'), async (_req: SuiteReq, res: Response) => {
    const tdb = await turso();
    await ensureTodayAutoHomework(db, tdb);
    const rows = (
      await tdb.execute(
        'SELECT * FROM daily_assignments ORDER BY active DESC, created_at DESC LIMIT 60'
      )
    ).rows as unknown as RawAssignmentRow[];

    // Students live in Turso now; legacy SQLite users table is empty after deploy.
    const sqliteStudents = (
      await tdb.execute(
        `SELECT uid AS id, username, display_name, grade_level FROM users
         WHERE role = 'STUDENT' AND status = 'ACTIVE' ORDER BY display_name ASC`
      )
    ).rows as unknown as Array<{
      id: string;
      username: string;
      display_name: string;
      grade_level?: string | null;
    }>;

    const presenceRows = db
      .prepare(
        `SELECT user_id, email, display_name, role, current_label, last_seen_at
         FROM user_presence
         ORDER BY last_seen_at DESC
         LIMIT 250`
      )
      .all() as Array<{
      user_id: string;
      email: string | null;
      display_name: string | null;
      role: string | null;
      current_label: string | null;
      last_seen_at: string | null;
    }>;

    const nowMs = Date.now();
    const ONLINE_WINDOW_MS = 90_000;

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

    for (const s of sqliteStudents) {
      const p = presenceByUid.get(s.id);
      const lastSeenMs = p?.last_seen_at ? Date.parse(p.last_seen_at) : NaN;
      const isOnline = Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= ONLINE_WINDOW_MS;
      const resolvedGrade = s.grade_level
        ? normalizeStudentGradeOrDefault(s.grade_level, 'P6')
        : getStudentGradeRecord(db, s.id).effectiveGrade;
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
      const lastSeenMs = p.last_seen_at ? Date.parse(p.last_seen_at) : NaN;
      const isOnline = Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= ONLINE_WINDOW_MS;
      const emailLocal = p.email && p.email.includes('@') ? p.email.split('@')[0] : p.email || p.user_id.slice(0, 10);
      studentMap.set(p.user_id, {
        id: p.user_id,
        username: emailLocal,
        display_name: (p.display_name || '').trim() || emailLocal,
        gradeLevel: getStudentGradeRecord(db, p.user_id).effectiveGrade,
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
      });
      subsByAssignment.set(s.assignment_id, arr);
    }

    const assignments = rows.map((r) => {
      const a = rowToAssignment(r);
      const gradeFilteredPool =
        a.targetGradeLevel === 'ALL'
          ? activeStudents
          : activeStudents.filter((st) => st.gradeLevel === a.targetGradeLevel);
      const targetPool =
        a.targetStudentIds.length > 0
          ? gradeFilteredPool.filter((st) => a.targetStudentIds.includes(st.id))
          : gradeFilteredPool;
      const submissions = subsByAssignment.get(a.id) ?? [];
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

    return res.json({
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
    requireAdmin, requirePerm('canManageHomework'),
    async (_req: SuiteReq, res: Response) => {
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
    requirePerm('canManageHomework'),
    async (req: SuiteReq, res: Response) => {
      const admin = req.verifiedPrincipal!;

      const body = (req.body ?? {}) as {
        enabled?: unknown;
        targetQuestions?: unknown;
        targetMinAccuracyPct?: unknown;
        rewardCoins?: unknown;
        targetGradeLevels?: unknown;
      };
      const current = getAutopilotConfig(db);
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled;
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
      const targetGradeLevels =
        body.targetGradeLevels !== undefined
          ? sanitizeTargetGradeLevels(body.targetGradeLevels)
          : current.targetGradeLevels;
      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE autopilot_homework_config
         SET enabled = ?, target_questions = ?, target_min_accuracy_pct = ?, reward_coins = ?, target_grade_levels_json = ?, updated_by = ?, updated_at = ?
         WHERE id = 1`
      ).run(
        enabled ? 1 : 0,
        targetQuestions,
        targetMinAccuracyPct,
        rewardCoins,
        JSON.stringify(targetGradeLevels),
        admin.displayName || admin.id,
        nowIso
      );

      // ชุดอัตโนมัติของวันนี้ที่สร้างไปแล้ว: ปรับผู้รับตามชั้นที่ตั้งใหม่ทันที
      try {
        const tdb = await turso();
        const todayId = `hw_auto_${getBangkokDateKey()}`;
        const ids =
          targetGradeLevels.length > 0
            ? await resolveStudentIdsByGrades(tdb, targetGradeLevels)
            : [];
        if (targetGradeLevels.length === 0 || ids.length > 0) {
          await tdb.execute({
            sql: `UPDATE daily_assignments
                  SET target_student_ids_json = ?, target_grade_levels_json = ?, updated_at = ?
                  WHERE id = ? AND created_by_uid = 'system_autopilot'`,
            args: [JSON.stringify(ids), JSON.stringify(targetGradeLevels), nowIso, todayId],
          });
        }
      } catch {
        // ชุดวันนี้ยังไม่ถูกสร้าง ensureTodayAutoHomework จะคัดตามชั้นตอนสร้าง
      }

      let todayGenerated = false;
      const todayDateKey = getBangkokDateKey();
      const todayAssignmentId = `hw_auto_${todayDateKey}`;
      if (enabled) {
        try {
          const tdb = await turso();
          const gen = await ensureTodayAutoHomework(db, tdb);
          todayGenerated = gen.generated;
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
        detail: `Autopilot homework ${enabled ? 'ENABLED' : 'PAUSED'} (${targetQuestions}Q, >=${targetMinAccuracyPct}%, +${rewardCoins} coins)`,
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
    requirePerm('canManageHomework'),
    async (req: SuiteReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        title?: unknown;
        subject?: unknown;
        topic?: unknown;
        targetGradeLevel?: unknown;
        maxAttemptsPerQuestion?: unknown;
        targetQuestions?: unknown;
        targetMinAccuracyPct?: unknown;
        rewardCoins?: unknown;
        dueAt?: unknown;
        targetStudentIds?: unknown;
        targetGradeLevels?: unknown;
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
      const targetGradeLevel = normalizeAssignmentGradeTarget(body.targetGradeLevel);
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

      const targetStudentIds = Array.isArray(body.targetStudentIds)
        ? Array.from(
            new Set(
              body.targetStudentIds
                .filter((x): x is string => typeof x === 'string' && VALID_ID_REGEX.test(x.trim()))
                .map((x) => x.trim())
            )
          ).slice(0, 100)
        : [];

      const targetGradeLevels = sanitizeTargetGradeLevels(body.targetGradeLevels);
      const id = `hw_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      const tdb = await turso();
      // แยกตามชั้น: เซิร์ฟเวอร์คัดรายชื่อตามชั้นจริง ไม่เชื่อรายชื่อจาก client
      let resolvedTargetStudentIds = targetStudentIds;
      if (targetGradeLevels.length > 0) {
        resolvedTargetStudentIds = await resolveStudentIdsByGrades(tdb, targetGradeLevels);
        if (resolvedTargetStudentIds.length === 0) {
          return res.status(400).json({
            error: `ไม่พบนักเรียนที่ใช้งานอยู่ในชั้น ${targetGradeLevels.map((g) => `ป.${g.slice(1)}`).join(', ')} จึงยังสั่งการบ้านแยกชั้นไม่ได้`,
          });
        }
      }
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
          JSON.stringify(resolvedTargetStudentIds),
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
        detail: `Created daily assignment "${title}" (${subject}, grade=${targetGradeLevel}, attempts=${maxAttemptsPerQuestion}, ${targetQuestions}Q, +${rewardCoins} coins)`,
      });

      return res.status(201).json({
        ok: true,
        assignment: {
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
          targetStudentIds: resolvedTargetStudentIds,
          targetGradeLevels,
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
    requirePerm('canManageHomework'),
    async (req: SuiteReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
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

  return router;
}
