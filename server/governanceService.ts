import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  addDaysToYmd,
  getBangkokDateKey,
  normalizeCalendarDateYmd,
  parseCalendarYmd,
} from '../src/lib/dateUtils.ts';
import {
  DEFAULT_P6_M1_EXAM_DATE,
  DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
  computeExamTimeline,
  DEFAULT_P6_ONET_EXAM_DATE,
  computeDualTrackDailyPlan,
  computeEffectiveGradeLevel,
  computeM1ExamCountdown,
  computeOnetCountdown,
  getBangkokAcademicYear,
  normalizeStudentGradeLevel,
} from '../src/lib/gradePolicy.ts';
import { hashPassword, verifyPassword } from './authCrypto.ts';
import { grantServerReward } from './economyService.ts';
import {
  DEFAULT_ENABLED_GAME_MODES,
  DEFAULT_GRADE_GAME_POLICIES,
  type EnabledGameModesMap,
  type GradeGamePolicyMap,
  GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION,
  getGradeThaiLabel,
  migrateGameArenaSystemCeilingOnce,
  normalizeEnabledGameModes,
  normalizeGradeGamePolicies,
} from '../src/lib/gameModeToggles.ts';
import {
  type AntiGuessingPolicy,
  DEFAULT_ANTI_GUESSING_POLICY,
  normalizeAntiGuessingPolicy,
} from '../src/lib/antiGuessingGuard.ts';
import type { GradeLevel, ProtectedQuestion, SubjectKey } from '../src/types/exam.ts';
import {
  getDailyPretestPolicy,
  requiredDailyPretestPassScore,
} from '../src/lib/pretestGradePolicy.ts';
import {
  areQuestionStemsNearDuplicates,
  getAutomaticQuestionDecisions,
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  type StudentQuestionExposure,
} from './secureQuestionStore.ts';
import { generateAndPersistFreshQuestions } from './dynamicQuestionGenerator.ts';
import { runAcademicQualityControlAudit } from './academicQcValidator.ts';
import { getCurfewStatus } from './curfewService.ts';
import { resolveDailyPretestStartHour } from './dailyPretestSchedule.ts';

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/* ===== Daily Pretest pass token (survives deploy/restart) =====
 * SQLite บน Render แผนฟรีอยู่บนพื้นที่ชั่วคราว deploy/รีสตาร์ทแล้วบันทึกสอบผ่านหาย
 * จึงออก token ที่เซ็นด้วย PRETEST_PASS_SECRET (เก็บใน env ของ Render ไม่หายตาม deploy)
 * ให้ client เก็บไว้และแนบกลับมาทุกครั้งที่เช็ก gate เซิร์ฟเวอร์ตรวจลายเซ็น+ผู้ใช้+วันที่
 */
function pretestPassSecret(): string {
  return (process.env.PRETEST_PASS_SECRET ?? '').trim();
}

export function signDailyPretestPassToken(params: {
  studentUserId: string;
  bangkokDate: string;
  score: number;
  totalQuestions: number;
}): string | null {
  const secret = pretestPassSecret();
  if (!secret) return null;
  const payload = Buffer.from(
    JSON.stringify({
      u: params.studentUserId,
      d: params.bangkokDate,
      s: params.score,
      t: params.totalQuestions,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyDailyPretestPassToken(
  token: string | null | undefined,
  params: { studentUserId: string; bangkokDate: string; passScore: number }
): { score: number; totalQuestions: number } | null {
  const secret = pretestPassSecret();
  if (!secret || !token || typeof token !== 'string' || token.length > 1024) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      u?: string; d?: string; s?: number; t?: number;
    };
    if (data.u !== params.studentUserId || data.d !== params.bangkokDate) return null;
    const score = Number(data.s) || 0;
    const totalQuestions = Number(data.t) || 0;
    if (score < params.passScore || totalQuestions < 1) return null;
    return { score, totalQuestions };
  } catch {
    return null;
  }
}

const PIN_LOCKOUT_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_MINUTES = 10;

// P6 defaults kept for backward compatibility; per-grade policy lives in
// src/lib/pretestGradePolicy.ts (P4: 12 pass 7, P5: 18 pass 11, P6: 20 pass 14).
export const DAILY_PRETEST_QUOTA: Record<SubjectKey, number> =
  getDailyPretestPolicy('P6').quota;
export const DAILY_PRETEST_TOTAL = getDailyPretestPolicy('P6').totalQuestions;
export const DAILY_PRETEST_REWARD_COINS = getDailyPretestPolicy('P6').rewardCoins;
export const DAILY_PRETEST_REWARD_XP = getDailyPretestPolicy('P6').rewardXp;

export interface SystemGovernanceSettings {
  m1ExamDateP6: string;
  m1SpecialExamDateP6: string;
  onetExamDateP6: string;
  pretestEnabled: boolean;
  pretestStartHour: number;
  /** One-time migration marker: 18:00 default -> all-day from 05:00. */
  pretestStartMigrationVersion: number;
  pretestPassScore: number;
  curfewEnabled: boolean;
  curfewStartHour: number;
  enabledGameModes: EnabledGameModesMap;
  gradeGamePolicies: GradeGamePolicyMap;
  gameArenaSystemCeilingMigrationVersion: number;
  antiGuessingPolicy: AntiGuessingPolicy;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export const DEFAULT_GOVERNANCE_SETTINGS: SystemGovernanceSettings = {
  m1ExamDateP6: DEFAULT_P6_M1_EXAM_DATE,
  m1SpecialExamDateP6: DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
  onetExamDateP6: DEFAULT_P6_ONET_EXAM_DATE,
  pretestEnabled: true,
  pretestStartHour: 5,
  pretestStartMigrationVersion: 1,
  pretestPassScore: 14,
  curfewEnabled: true,
  curfewStartHour: 20,
  enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
  gradeGamePolicies: normalizeGradeGamePolicies(DEFAULT_GRADE_GAME_POLICIES),
  gameArenaSystemCeilingMigrationVersion: GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION,
  antiGuessingPolicy: { ...DEFAULT_ANTI_GUESSING_POLICY },
};

function persistGovernanceSettings(
  db: DatabaseSync,
  settings: SystemGovernanceSettings,
  updatedBy: string,
  updatedAt: string
): void {
  const { updatedBy: _ignoredBy, updatedAt: _ignoredAt, ...stored } = settings;
  db.prepare(`
    INSERT INTO system_settings (key, value_json, updated_by, updated_at)
    VALUES ('governance', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(JSON.stringify(stored), updatedBy, updatedAt);
}

export function getBangkokClockInfo(now: Date = new Date()): {
  bangkokDate: string;
  hour: number;
  minute: number;
  dayOfWeek: number; // 0=Sun, 1=Mon..5=Fri, 6=Sat
  isWeekday: boolean;
} {
  const shifted = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  const bangkokDate = getBangkokDateKey(now);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const dayOfWeek = shifted.getUTCDay();
  const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
  return { bangkokDate, hour, minute, dayOfWeek, isWeekday };
}

export function getSystemSettings(db: DatabaseSync): SystemGovernanceSettings {
  const row = db
    .prepare("SELECT value_json, updated_by, updated_at FROM system_settings WHERE key = 'governance'")
    .get() as { value_json: string; updated_by: string | null; updated_at: string } | undefined;

  if (!row) {
    return {
      ...DEFAULT_GOVERNANCE_SETTINGS,
      enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
      gradeGamePolicies: normalizeGradeGamePolicies(DEFAULT_GRADE_GAME_POLICIES),
      gameArenaSystemCeilingMigrationVersion: GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION,
      antiGuessingPolicy: { ...DEFAULT_ANTI_GUESSING_POLICY },
    };
  }
  try {
    const parsed = JSON.parse(row.value_json) as Partial<SystemGovernanceSettings>;
    const parsedSettings: SystemGovernanceSettings = {
      m1ExamDateP6: normalizeCalendarDateYmd(
        // ค่าเดิม 2027-03-20 ไม่ตรงรอบจริง ถือเป็นค่าเริ่มต้นเก่า ใช้รอบทั่วไป 27 มี.ค. แทน
        parsed.m1ExamDateP6 === '2027-03-20' ? null : parsed.m1ExamDateP6,
        DEFAULT_P6_M1_EXAM_DATE
      ),
      m1SpecialExamDateP6: normalizeCalendarDateYmd(
        parsed.m1SpecialExamDateP6,
        DEFAULT_P6_M1_SPECIAL_EXAM_DATE
      ),
      onetExamDateP6: normalizeCalendarDateYmd(parsed.onetExamDateP6, DEFAULT_P6_ONET_EXAM_DATE),
      pretestEnabled:
        typeof parsed.pretestEnabled === 'boolean'
          ? parsed.pretestEnabled
          : DEFAULT_GOVERNANCE_SETTINGS.pretestEnabled,
      pretestStartHour:
        typeof parsed.pretestStartHour === 'number' && Number.isFinite(parsed.pretestStartHour)
          ? Math.max(0, Math.min(23, Math.floor(parsed.pretestStartHour)))
          : DEFAULT_GOVERNANCE_SETTINGS.pretestStartHour,
      pretestStartMigrationVersion:
        Number(parsed.pretestStartMigrationVersion) || 0,
      pretestPassScore:
        typeof parsed.pretestPassScore === 'number' && Number.isFinite(parsed.pretestPassScore)
          ? Math.max(1, Math.min(20, Math.floor(parsed.pretestPassScore)))
          : DEFAULT_GOVERNANCE_SETTINGS.pretestPassScore,
      curfewEnabled:
        typeof parsed.curfewEnabled === 'boolean'
          ? parsed.curfewEnabled
          : DEFAULT_GOVERNANCE_SETTINGS.curfewEnabled,
      curfewStartHour:
        typeof parsed.curfewStartHour === 'number' && Number.isFinite(parsed.curfewStartHour)
          ? Math.max(12, Math.min(23, Math.floor(parsed.curfewStartHour)))
          : DEFAULT_GOVERNANCE_SETTINGS.curfewStartHour,
      enabledGameModes: normalizeEnabledGameModes(parsed.enabledGameModes, DEFAULT_ENABLED_GAME_MODES),
      gradeGamePolicies: normalizeGradeGamePolicies(
        parsed.gradeGamePolicies,
        DEFAULT_GRADE_GAME_POLICIES
      ),
      gameArenaSystemCeilingMigrationVersion:
        Number(parsed.gameArenaSystemCeilingMigrationVersion) || 0,
      antiGuessingPolicy: normalizeAntiGuessingPolicy(
        parsed.antiGuessingPolicy,
        DEFAULT_ANTI_GUESSING_POLICY
      ),
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    };
    // Owner-approved one-time migration: open the system ceiling to 16/16
    // so per-grade policies control play. Grade/user policies untouched.
    // The persisted version marker prevents reopening after an admin
    // deliberately lowers the ceiling again.
    const { migrated, ...migratedSettings } =
      migrateGameArenaSystemCeilingOnce(parsedSettings);
    if (migrated) {
      try {
        persistGovernanceSettings(
          db,
          migratedSettings,
          row.updated_by || 'system-migration',
          new Date().toISOString()
        );
      } catch {
        // Still serve the migrated ceiling for this request; the next
        // successful settings write persists the marker.
      }
    }
    // Owner-approved one-time migration: Daily Pretest applies all day
    // from 05:00 (right after curfew ends) instead of waiting for 18:00,
    // which left only an 18:00-20:00 window under the new curfew. Only the
    // old 18:00 default is moved; any other stored hour is kept. The
    // persisted marker stops this from overriding an admin who later
    // deliberately sets an evening start again (per-date overrides live in
    // daily_pretest_schedule and always win for their date).
    if ((migratedSettings.pretestStartMigrationVersion || 0) < 1) {
      if (migratedSettings.pretestStartHour === 18) {
        migratedSettings.pretestStartHour = 5;
      }
      migratedSettings.pretestStartMigrationVersion = 1;
      try {
        persistGovernanceSettings(
          db,
          migratedSettings,
          row.updated_by || 'system-migration',
          new Date().toISOString()
        );
      } catch {
        // Serve the migrated value now; next settings write persists it.
      }
    }
    return migratedSettings;
  } catch {
    return {
      ...DEFAULT_GOVERNANCE_SETTINGS,
      enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
      gradeGamePolicies: normalizeGradeGamePolicies(DEFAULT_GRADE_GAME_POLICIES),
      gameArenaSystemCeilingMigrationVersion: GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION,
      antiGuessingPolicy: { ...DEFAULT_ANTI_GUESSING_POLICY },
    };
  }
}

export function updateSystemSettings(
  db: DatabaseSync,
  patch: Partial<SystemGovernanceSettings>,
  updatedBy: string
): SystemGovernanceSettings {
  const current = getSystemSettings(db);
  const next: SystemGovernanceSettings = {
    m1ExamDateP6:
      patch.m1ExamDateP6 !== undefined
        ? normalizeCalendarDateYmd(patch.m1ExamDateP6, current.m1ExamDateP6)
        : current.m1ExamDateP6,
    m1SpecialExamDateP6:
      patch.m1SpecialExamDateP6 !== undefined
        ? normalizeCalendarDateYmd(patch.m1SpecialExamDateP6, current.m1SpecialExamDateP6)
        : current.m1SpecialExamDateP6,
    onetExamDateP6:
      patch.onetExamDateP6 !== undefined
        ? normalizeCalendarDateYmd(patch.onetExamDateP6, current.onetExamDateP6)
        : current.onetExamDateP6,
    pretestEnabled:
      typeof patch.pretestEnabled === 'boolean' ? patch.pretestEnabled : current.pretestEnabled,
    pretestStartHour:
      typeof patch.pretestStartHour === 'number' && Number.isFinite(patch.pretestStartHour)
        ? Math.max(0, Math.min(23, Math.floor(patch.pretestStartHour)))
        : current.pretestStartHour,
    // Marker is server-owned so an admin-set evening start is never
    // migrated back to 05:00 on a later boot.
    pretestStartMigrationVersion: Math.max(
      current.pretestStartMigrationVersion || 0,
      1
    ),
    pretestPassScore:
      typeof patch.pretestPassScore === 'number' && Number.isFinite(patch.pretestPassScore)
        ? Math.max(1, Math.min(20, Math.floor(patch.pretestPassScore)))
        : current.pretestPassScore,
    curfewEnabled:
      typeof patch.curfewEnabled === 'boolean' ? patch.curfewEnabled : current.curfewEnabled,
    curfewStartHour:
      typeof patch.curfewStartHour === 'number' && Number.isFinite(patch.curfewStartHour)
        ? Math.max(12, Math.min(23, Math.floor(patch.curfewStartHour)))
        : current.curfewStartHour,
    enabledGameModes:
      patch.enabledGameModes !== undefined
        ? normalizeEnabledGameModes(patch.enabledGameModes, current.enabledGameModes)
        : current.enabledGameModes,
    gradeGamePolicies:
      patch.gradeGamePolicies !== undefined
        ? normalizeGradeGamePolicies(patch.gradeGamePolicies, current.gradeGamePolicies)
        : current.gradeGamePolicies,
    // Marker is server-owned: a client patch can never downgrade it, so a
    // ceiling an admin lowers after the migration stays lowered.
    gameArenaSystemCeilingMigrationVersion: Math.max(
      current.gameArenaSystemCeilingMigrationVersion || 0,
      GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION
    ),
    antiGuessingPolicy:
      patch.antiGuessingPolicy !== undefined
        ? normalizeAntiGuessingPolicy(patch.antiGuessingPolicy, current.antiGuessingPolicy)
        : current.antiGuessingPolicy,
  };

  const nowIso = new Date().toISOString();
  persistGovernanceSettings(db, next, updatedBy, nowIso);

  return { ...next, updatedBy, updatedAt: nowIso };
}

export function getStudentGradeRecord(
  db: DatabaseSync,
  userId: string,
  now: Date = new Date()
) {
  const row = db
    .prepare('SELECT grade_level, academic_year, locked FROM student_grade_records WHERE user_id = ?')
    .get(userId) as { grade_level: GradeLevel; academic_year: number; locked: number } | undefined;

  if (row) {
    return {
      ...computeEffectiveGradeLevel(row.grade_level, row.academic_year, now),
      locked: Boolean(row.locked),
      isRecorded: true,
    };
  }

  const userRow = db
    .prepare('SELECT grade_level, grade_academic_year, grade_locked FROM users WHERE id = ?')
    .get(userId) as
    | { grade_level: string | null; grade_academic_year: number | null; grade_locked: number | null }
    | undefined;

  if (userRow?.grade_level) {
    return {
      ...computeEffectiveGradeLevel(userRow.grade_level, userRow.grade_academic_year, now),
      locked: Boolean(userRow.grade_locked ?? 1),
      isRecorded: true,
    };
  }

  return {
    ...computeEffectiveGradeLevel('P6', getBangkokAcademicYear(now), now),
    locked: false,
    isRecorded: false,
  };
}

export function setStudentGradeRecord(
  db: DatabaseSync,
  params: {
    userId: string;
    gradeLevel: GradeLevel;
    actorUserId: string;
    actorRole: string;
    now?: Date;
  }
) {
  const now = params.now ?? new Date();
  const current = getStudentGradeRecord(db, params.userId, now);
  const isAdmin = params.actorRole === 'ADMIN' || params.actorRole === 'SUPER_ADMIN';

  if (current.isRecorded && current.locked && !isAdmin) {
    throw new Error('ชั้นเรียนถูกล็อกแล้ว นักเรียนไม่สามารถเปลี่ยนชั้นเรียนเองได้ (กรุณาติดต่อผู้ดูแลระบบ)');
  }

  const normalized = normalizeStudentGradeLevel(params.gradeLevel, 'P6');
  const academicYear = getBangkokAcademicYear(now);
  const nowIso = now.toISOString();

  db.prepare(`
    INSERT INTO student_grade_records (user_id, grade_level, academic_year, locked, updated_by, updated_at)
    VALUES (?, ?, ?, 1, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      grade_level = excluded.grade_level,
      academic_year = excluded.academic_year,
      locked = 1,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(params.userId, normalized, academicYear, params.actorUserId, nowIso);

  db.prepare(
    'UPDATE users SET grade_level = ?, grade_academic_year = ?, grade_locked = 1, updated_at = ? WHERE id = ?'
  ).run(normalized, academicYear, nowIso, params.userId);

  return getStudentGradeRecord(db, params.userId, now);
}

export interface AccessGateEvaluation {
  allowed: boolean;
  blockReason:
    | 'SYSTEM_LOCKED'
    | 'DAILY_PRETEST_REQUIRED'
    | 'WEEKDAY_CURFEW_ACTIVE'
    | 'GRADE_GAME_ARENA_LOCKED'
    | null;
  messageTh: string | null;
  bangkokDate: string;
  bangkokHour: number;
  bangkokMinute: number;
  isWeekday: boolean;
  isExemptRole: boolean;
  pretest: {
    enabled: boolean;
    requiredNow: boolean;
    passedToday: boolean;
    passScore: number;
    totalQuestions: number;
    /** Effective start hour today (per-date override wins over default). */
    startHour: number;
    defaultStartHour: number;
    scheduleOverride: {
      date: string;
      preset: string;
      presetLabelTh: string;
      note: string;
    } | null;
    attemptsToday: number;
    bestScoreToday: number | null;
    gradeLevel: GradeLevel;
    rewardCoins: number;
    rewardXp: number;
  };
  curfew: {
    enabled: boolean;
    activeNow: boolean;
    unlockedTonight: boolean;
    startHour: number;
    unlockInfo: { unlockedByRole: string; reason: string; createdAt: string } | null;
    /** Per-student whole-system curfew (rev.19+). */
    perStudentEnabled: boolean;
    startTime: string;
    endTime: string;
    exempt: boolean;
    inWindowNow: boolean;
    closesAtIso: string | null;
    opensAtIso: string | null;
    minutesUntilStart: number | null;
    messageTh: string | null;
  };
  grade: ReturnType<typeof getStudentGradeRecord>;
  countdown: ReturnType<typeof computeM1ExamCountdown>;
  onetCountdown: ReturnType<typeof computeOnetCountdown>;
  dualTrackPlan: ReturnType<typeof computeDualTrackDailyPlan>;
  examTimeline: ReturnType<typeof computeExamTimeline>;
  settings: SystemGovernanceSettings;
}

/**
 * Authoritative Bangkok-time Access Gate for Daily Pretest (from the
 * effective start hour: per-date override or 05:00 all-day default) and
 * the per-student whole-system curfew (default 20:00–05:00 every day,
 * admin-adjustable per student; see curfewService.ts).
 * - Exempt roles: ADMIN, SUPER_ADMIN (incl. secondary admins), PARENT
 * - Curfew blocks every action including Daily Pretest; the global
 *   curfew middleware in routes.ts enforces it on all student APIs.
 * - In-progress sessions are frozen (answers already saved) and resume
 *   after curfew with the timed deadline shifted by the frozen span.
 */
export function evaluateAccessGate(
  db: DatabaseSync,
  params: {
    userId: string;
    role: string;
    targetAction?: 'exam' | 'game' | 'multiplayer' | 'daily_pretest' | 'status';
    now?: Date;
    passToken?: string | null;
    /** Grade from Turso users.grade_level (principal); falls back to legacy record. */
    gradeLevel?: GradeLevel | null;
    gradeAcademicYear?: number | null;
  }
): AccessGateEvaluation {
  const now = params.now ?? new Date();
  const clock = getBangkokClockInfo(now);
  const settings = getSystemSettings(db);
  const isExemptRole =
    params.role === 'ADMIN' || params.role === 'SUPER_ADMIN' || params.role === 'PARENT';
  const grade = params.gradeLevel
    ? {
        ...computeEffectiveGradeLevel(params.gradeLevel, params.gradeAcademicYear, now),
        locked: true,
        isRecorded: true,
      }
    : getStudentGradeRecord(db, params.userId, now);
  const pretestPolicy = getDailyPretestPolicy(grade.effectiveGrade);
  // Admin setting still overrides the P6 pass score; P4/P5 use grade policy.
  const pretestPassScore =
    grade.effectiveGrade === 'P6' ? settings.pretestPassScore : pretestPolicy.passScore;
  const countdown = computeM1ExamCountdown(grade.effectiveGrade, settings.m1ExamDateP6, now);
  const onetCountdown = computeOnetCountdown(grade.effectiveGrade, settings.onetExamDateP6, now);
  const dualTrackPlan = computeDualTrackDailyPlan(
    grade.effectiveGrade,
    {
      m1ExamDateP6: settings.m1ExamDateP6,
      m1SpecialExamDateP6: settings.m1SpecialExamDateP6,
      onetExamDateP6: settings.onetExamDateP6,
    },
    now
  );
  // เส้นเวลาสนามหลักจากเซิร์ฟเวอร์ สนาม pretest โรงเรียนเป้าหมายเก็บใน Turso settings
  // ฝั่ง client รวมเข้าเส้นเวลาเดียวกันตอนแสดงผล
  const examTimeline = computeExamTimeline(
    grade.effectiveGrade,
    {
      m1ExamDateP6: settings.m1ExamDateP6,
      m1SpecialExamDateP6: settings.m1SpecialExamDateP6,
      onetExamDateP6: settings.onetExamDateP6,
    },
    now
  );

  const pretestRows = db
    .prepare(
      'SELECT score, passed, total_questions FROM daily_pretest_passes WHERE student_user_id = ? AND bangkok_date = ? ORDER BY created_at DESC'
    )
    .all(params.userId, clock.bangkokDate) as Array<{ score: number; passed: number }>;

  // Re-validate stored passes against today's grade policy: a pass recorded
  // under a lower grade / lower admin pass score must not unlock a harder set.
  let passedToday = pretestRows.some((r) => {
    const rowTotal = Number(
      (r as { total_questions?: number }).total_questions ?? pretestPolicy.totalQuestions
    );
    return (
      r.passed === 1 &&
      r.score >= requiredDailyPretestPassScore(pretestPolicy, rowTotal, pretestPassScore)
    );
  });
  let bestScoreToday =
    pretestRows.length > 0 ? Math.max(...pretestRows.map((r) => r.score)) : null;

  // Fallback check: also recognize any completed daily_pretest session today in secure_exam_sessions
  if (!passedToday) {
    const startUtcIso = new Date(`${clock.bangkokDate}T00:00:00.000+07:00`).toISOString();
    const nextDayYmd = addDaysToYmd(clock.bangkokDate, 1);
    const endUtcIso = new Date(`${nextDayYmd}T00:00:00.000+07:00`).toISOString();
    const sessionRows = db
      .prepare(
        `SELECT score, total_questions
         FROM secure_exam_sessions
         WHERE owner_user_id = ?
           AND mode = 'daily_pretest'
           AND status = 'completed'
           AND completed_at >= ?
           AND completed_at < ?`
      )
      .all(params.userId, startUtcIso, endUtcIso) as Array<{
      score: number;
      total_questions: number;
    }>;
    for (const sr of sessionRows) {
      const sScore = Number(sr.score) || 0;
      if (bestScoreToday === null || sScore > bestScoreToday) {
        bestScoreToday = sScore;
      }
      if (
        sScore >=
        requiredDailyPretestPassScore(pretestPolicy, Number(sr.total_questions), pretestPassScore)
      ) {
        passedToday = true;
      }
    }
  }

  // Token ที่เซ็นไว้ตอนสอบผ่าน ใช้ยืนยันข้าม deploy/รีสตาร์ทที่ล้าง SQLite
  if (!passedToday && params.passToken) {
    const verified = verifyDailyPretestPassToken(params.passToken, {
      studentUserId: params.userId,
      bangkokDate: clock.bangkokDate,
      passScore: pretestPassScore,
    });
    if (
      verified &&
      verified.score >=
        requiredDailyPretestPassScore(pretestPolicy, verified.totalQuestions, pretestPassScore)
    ) {
      passedToday = true;
      if (bestScoreToday === null || verified.score > bestScoreToday) {
        bestScoreToday = verified.score;
      }
    }
  }

  const curfewStatus = getCurfewStatus(db, {
    uid: params.userId,
    role: params.role,
    now,
    masterEnabled: settings.curfewEnabled,
    defaultStartTime: `${String(settings.curfewStartHour).padStart(2, '0')}:00`,
  });
  const unlockedTonight = curfewStatus.unlockedTonight;
  // Per-date override (school day / holiday / custom) wins over the
  // default start hour for today only. Curfew above still blocks first.
  const dailySchedule = resolveDailyPretestStartHour(
    db,
    clock.bangkokDate,
    settings.pretestStartHour
  );
  const effectivePretestStartHour = dailySchedule.startHour;
  const pretestRequiredNow =
    !isExemptRole && settings.pretestEnabled && clock.hour >= effectivePretestStartHour && !passedToday;
  const curfewActiveNow = curfewStatus.activeNow;

  const isAdminRole = params.role === 'ADMIN' || params.role === 'SUPER_ADMIN';
  let systemLockedNow = false;
  let systemLockReasonTh = '';
  if (!isAdminRole) {
    try {
      const liveRow = db
        .prepare("SELECT value_json FROM system_settings WHERE key = 'live_control'")
        .get() as { value_json?: string } | undefined;
      if (liveRow?.value_json) {
        const parsedLive = JSON.parse(liveRow.value_json) as {
          systemLocked?: unknown;
          systemLockReason?: unknown;
        };
        if (parsedLive.systemLocked === true) {
          systemLockedNow = true;
          systemLockReasonTh =
            typeof parsedLive.systemLockReason === 'string' && parsedLive.systemLockReason.trim()
              ? parsedLive.systemLockReason.trim()
              : 'ระบบถูกปิดล็อกชั่วคราวโดยผู้ดูแลระบบ กรุณารอผู้ดูแลระบบเปิดใช้งานอีกครั้งครับ';
        }
      }
    } catch {
      // ignore malformed live_control json
    }
  }

  let allowed = true;
  let blockReason: AccessGateEvaluation['blockReason'] = null;
  let messageTh: string | null = null;

  const action = params.targetAction ?? 'status';
  if (systemLockedNow && action !== 'status') {
    allowed = false;
    blockReason = 'SYSTEM_LOCKED';
    messageTh = systemLockReasonTh;
  } else if (
    !isExemptRole &&
    (action === 'game' || action === 'multiplayer') &&
    settings.gradeGamePolicies[grade.effectiveGrade]?.enabled === false
  ) {
    const gradePolicy = settings.gradeGamePolicies[grade.effectiveGrade];
    allowed = false;
    blockReason = 'GRADE_GAME_ARENA_LOCKED';
    messageTh =
      gradePolicy.lockReasonTh ||
      `ผู้ดูแลระบบปิดใช้งานลานเกมสำหรับระดับชั้น ${getGradeThaiLabel(grade.effectiveGrade)} ชั่วคราว กรุณาทบทวนบทเรียนหรือทำแบบฝึกหัดก่อนครับ`;
  } else if (action !== 'status' && curfewActiveNow) {
    allowed = false;
    blockReason = 'WEEKDAY_CURFEW_ACTIVE';
    messageTh = curfewStatus.messageTh;
  } else if (action !== 'daily_pretest' && action !== 'status') {
    if (pretestRequiredNow) {
      allowed = false;
      blockReason = 'DAILY_PRETEST_REQUIRED';
      messageTh = `ตั้งแต่ ${String(effectivePretestStartHour).padStart(2, '0')}:00 น. เป็นต้นไป ต้องสอบผ่าน Daily Pretest ประจำวันระดับ${pretestPolicy.thaiLabel} (${pretestPassScore}/${pretestPolicy.totalQuestions} ข้อ) ก่อนเริ่มข้อสอบชุดอื่นหรือเล่นเกมทุกโหมด`;
    }
  }

  return {
    allowed,
    blockReason,
    messageTh,
    bangkokDate: clock.bangkokDate,
    bangkokHour: clock.hour,
    bangkokMinute: clock.minute,
    isWeekday: clock.isWeekday,
    isExemptRole,
    pretest: {
      enabled: settings.pretestEnabled,
      requiredNow: pretestRequiredNow,
      passedToday,
      passScore: pretestPassScore,
      totalQuestions: pretestPolicy.totalQuestions,
      startHour: effectivePretestStartHour,
      defaultStartHour: settings.pretestStartHour,
      scheduleOverride: dailySchedule.override
        ? {
            date: dailySchedule.override.date,
            preset: dailySchedule.override.preset,
            presetLabelTh: dailySchedule.override.presetLabelTh,
            note: dailySchedule.override.note,
          }
        : null,
      attemptsToday: pretestRows.length,
      bestScoreToday,
      gradeLevel: grade.effectiveGrade,
      rewardCoins: pretestPolicy.rewardCoins,
      rewardXp: pretestPolicy.rewardXp,
    },
    curfew: {
      enabled: curfewStatus.enabled,
      activeNow: curfewActiveNow,
      unlockedTonight,
      startHour: Number(curfewStatus.startTime.slice(0, 2)),
      unlockInfo: curfewStatus.unlockInfo,
      perStudentEnabled: curfewStatus.perStudentEnabled,
      startTime: curfewStatus.startTime,
      endTime: curfewStatus.endTime,
      exempt: curfewStatus.exempt,
      inWindowNow: curfewStatus.inWindowNow,
      closesAtIso: curfewStatus.closesAtIso,
      opensAtIso: curfewStatus.opensAtIso,
      minutesUntilStart: curfewStatus.minutesUntilStart,
      messageTh: curfewStatus.messageTh,
    },
    grade,
    countdown,
    onetCountdown,
    dualTrackPlan,
    examTimeline,
    settings,
  };
}

/**
 * Selects a fresh Daily Pretest matched to the student's grade, honouring
 * the grade policy subject quotas and excluding questions the student has
 * already seen whenever the pool allows.
 *
 * Performance contract (first Daily after a restart used to spin for a
 * very long time): automatic QC decisions are resolved once from the
 * signature cache, candidate rows are loaded as light metadata only
 * (id + stem for near-duplicate checks — no choices/explanation/hint/
 * illustration JSON for thousands of rows), the all-grade fallback pool
 * is loaded lazily only when the same-grade unseen pool is short, and
 * full rows are fetched once for the 12-20 picked questions.
 */
export function selectDailyPretestQuestions(
  db: DatabaseSync,
  studentUserId: string,
  gradeLevel: GradeLevel,
  now: Date = new Date(),
  extraSeenIds?: string[],
  requestedCount?: number,
  precomputedExposure?: ReadonlyMap<string, StudentQuestionExposure>
): ProtectedQuestion[] {
  const todayYmd = getBangkokDateKey(now);
  const cutoffYmd = addDaysToYmd(todayYmd, -6);

  // Exclude ALL questions previously seen by this student across ALL modes.
  // The create route already computed this map; reuse it instead of
  // rescanning the whole session history a second time.
  const globalExposure =
    precomputedExposure ?? getStudentQuestionExposureMap(db, studentUserId, extraSeenIds);
  const excludeIds = new Set<string>(globalExposure.keys());
  if (precomputedExposure && extraSeenIds) {
    for (const id of extraSeenIds) if (typeof id === 'string' && id) excludeIds.add(id);
  }

  const recentRows = db
    .prepare(
      'SELECT question_ids_json FROM daily_pretest_passes WHERE student_user_id = ? AND bangkok_date >= ?'
    )
    .all(studentUserId, cutoffYmd) as Array<{ question_ids_json: string }>;
  for (const r of recentRows) {
    try {
      const ids = JSON.parse(r.question_ids_json) as unknown;
      if (Array.isArray(ids)) {
        for (const id of ids) if (typeof id === 'string') excludeIds.add(id);
      }
    } catch {
      // ignore
    }
  }

  const openSessions = db
    .prepare(
      "SELECT question_ids_json FROM secure_exam_sessions WHERE owner_user_id = ? AND mode = 'daily_pretest' AND started_at >= ?"
    )
    .all(studentUserId, `${cutoffYmd}T00:00:00.000Z`) as Array<{ question_ids_json: string }>;
  for (const session of openSessions) {
    try {
      const ids = JSON.parse(session.question_ids_json) as unknown;
      if (Array.isArray(ids)) {
        for (const id of ids) if (typeof id === 'string') excludeIds.add(id);
      }
    } catch {
      // ignore
    }
  }

  // One decisions snapshot for the whole selection. Fresh questions
  // generated below are checked individually against the same snapshot
  // rules; they must not invalidate the cache mid-selection and trigger
  // another full-bank audit per subject.
  const decisions = getAutomaticQuestionDecisions(db);

  interface DailyCandidate {
    id: string;
    question: string;
  }
  const picked: DailyCandidate[] = [];
  const pickedIds = new Set<string>();
  const isStrictLowerPrimary = gradeLevel === 'P4' || gradeLevel === 'P5';

  const loadCandidates = (
    subject: SubjectKey,
    matchGrade: boolean,
    schoolCurriculumOnly = false
  ): DailyCandidate[] => {
    const diffClause = schoolCurriculumOnly ? " AND difficulty IN ('BASIC', 'NORMAL')" : '';
    const sql = matchGrade
      ? `SELECT id, question_text FROM protected_questions
         WHERE active = 1 AND subject = ? AND grade_level = ?${diffClause} AND qc_status != 'REJECTED'`
      : `SELECT id, question_text FROM protected_questions
         WHERE active = 1 AND subject = ?${diffClause} AND qc_status != 'REJECTED'`;
    const rows = (
      matchGrade ? db.prepare(sql).all(subject, gradeLevel) : db.prepare(sql).all(subject)
    ) as Array<{ id: string; question_text: string }>;
    // Daily is an important set: deterministic proof or multi-evidence
    // consensus only. Legacy APPROVED/PUBLISHED never opens it by itself.
    return rows
      .filter((r) => decisions.get(String(r.id))?.examEligible)
      .map((r) => ({ id: String(r.id), question: String(r.question_text) }));
  };

  const shuffleInPlace = <T,>(arr: T[]): T[] => {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  };

  const policy = getDailyPretestPolicy(gradeLevel);
  const targetCount = Math.max(
    6,
    Math.min(100, Math.round(requestedCount ?? policy.totalQuestions))
  );
  const quotaBySubject = ((): Record<SubjectKey, number> => {
    if (targetCount === policy.totalQuestions) return { ...policy.quota };
    const subjects = Object.keys(policy.quota) as SubjectKey[];
    const quota = Object.fromEntries(subjects.map((s) => [s, 1])) as Record<SubjectKey, number>;
    let remaining = targetCount - subjects.length;
    const remainders = subjects
      .map((s) => {
        const exact = (remaining * policy.quota[s]) / policy.totalQuestions;
        const whole = Math.floor(exact);
        quota[s] += whole;
        return { s, frac: exact - whole };
      })
      .sort((a, b) => b.frac - a.frac);
    remaining = targetCount - subjects.reduce((sum, s) => sum + quota[s], 0);
    for (const { s } of remainders) {
      if (remaining <= 0) break;
      quota[s] += 1;
      remaining -= 1;
    }
    return quota;
  })();

  const freshCandidates = (
    subject: SubjectKey,
    neededCount: number
  ): DailyCandidate[] => {
    if (neededCount <= 0) return [];
    const fresh = generateAndPersistFreshQuestions(db, {
      subjects: [subject],
      gradeLevel,
      allowedDifficulties: isStrictLowerPrimary
        ? ['BASIC', 'NORMAL']
        : ['BASIC', 'NORMAL', 'HARD'],
      count: neededCount + 2,
    });
    // Check only the handful of fresh rows. Asking the whole-bank
    // decision map here would see the bank version change from the
    // insert and re-audit all 7,020 questions mid-Daily.
    const freshDecisions = new Map(
      runAcademicQualityControlAudit(fresh).results.map((r) => [r.questionId, r])
    );
    return fresh
      .filter((q) => q.active && q.qcStatus !== 'REJECTED' && freshDecisions.get(q.id)?.examEligible)
      .map((q) => ({ id: q.id, question: q.question }));
  };

  for (const [subject, quota] of Object.entries(quotaBySubject) as Array<[SubjectKey, number]>) {
    let needed = quota;
    const takeFrom = (tier: DailyCandidate[]) => {
      for (const q of tier) {
        if (needed <= 0) break;
        if (pickedIds.has(q.id)) continue;
        if (picked.some((kept) => areQuestionStemsNearDuplicates(kept.question, q.question))) continue;
        picked.push(q);
        pickedIds.add(q.id);
        needed -= 1;
      }
    };

    if (isStrictLowerPrimary) {
      // P4 & P5: strictly same-grade BASIC + NORMAL school curriculum ONLY.
      const curriculumPool = shuffleInPlace(loadCandidates(subject, true, true));
      const unseenCurriculum = curriculumPool.filter(
        (q) => !excludeIds.has(q.id) && !pickedIds.has(q.id)
      );
      if (unseenCurriculum.length < quota) {
        unseenCurriculum.push(...freshCandidates(subject, quota - unseenCurriculum.length));
      }
      takeFrom(unseenCurriculum);
      if (needed > 0) takeFrom(curriculumPool.filter((q) => !pickedIds.has(q.id)));
    } else {
      // P6: same-grade unseen first, fresh generation before repeats, and
      // the all-grade fallback pool only when still short (lazy load).
      const gradePool = shuffleInPlace(loadCandidates(subject, true, false));
      const unseenGrade = gradePool.filter((q) => !excludeIds.has(q.id) && !pickedIds.has(q.id));
      if (unseenGrade.length < quota) {
        unseenGrade.push(...freshCandidates(subject, quota - unseenGrade.length));
      }
      takeFrom(unseenGrade);
      if (needed > 0) {
        const fallbackPool = shuffleInPlace(loadCandidates(subject, false, false));
        takeFrom(
          fallbackPool.filter((q) => !excludeIds.has(q.id) && !pickedIds.has(q.id))
        );
        if (needed > 0) takeFrom(gradePool.filter((q) => !pickedIds.has(q.id)));
        if (needed > 0) takeFrom(fallbackPool.filter((q) => !pickedIds.has(q.id)));
      }
    }
  }

  // Full rows only for the picked set, in one query. Seen-recording is
  // done by the create route after the session row exists, so a failed
  // insert never marks questions as seen and never double-writes.
  const pickedQuestionIds = picked.map((q) => q.id);
  const fullById = getProtectedQuestionsByIds(db, pickedQuestionIds);
  const full = pickedQuestionIds
    .map((id) => fullById.get(id))
    .filter((q): q is ProtectedQuestion => Boolean(q));
  return shuffleInPlace(full);
}

export function recordDailyPretestCompletion(
  db: DatabaseSync,
  params: {
    studentUserId: string;
    displayName?: string;
    sessionId: string;
    score: number;
    totalQuestions: number;
    questionIds: string[];
    now?: Date;
    gradeLevel?: GradeLevel | null;
  }
): {
  passed: boolean;
  firstPassToday: boolean;
  rewardCoins: number;
  rewardXp: number;
  passScoreRequired: number;
  score: number;
  totalQuestions: number;
  passToken: string | null;
} {
  const now = params.now ?? new Date();
  const bangkokDate = getBangkokDateKey(now);
  const settings = getSystemSettings(db);
  const policy = getDailyPretestPolicy(params.gradeLevel ?? 'P6');
  const basePassScore =
    policy.gradeLevel === 'P6' ? settings.pretestPassScore : policy.passScore;
  const scaledPassScore = requiredDailyPretestPassScore(
    policy,
    params.totalQuestions,
    basePassScore
  );
  // Warm-up sets report the standard pass score; they simply cannot pass.
  const passScoreRequired = Number.isFinite(scaledPassScore) ? scaledPassScore : basePassScore;
  const passed = params.score >= scaledPassScore;

  const alreadyPassed = db
    .prepare(
      'SELECT id FROM daily_pretest_passes WHERE student_user_id = ? AND bangkok_date = ? AND passed = 1 LIMIT 1'
    )
    .get(params.studentUserId, bangkokDate);

  const firstPassToday = passed && !alreadyPassed;
  let rewardCoins = 0;
  let rewardXp = 0;

  if (firstPassToday) {
    const grant = grantServerReward(db, {
      userId: params.studentUserId,
      displayName: params.displayName,
      idempotencyKey: `daily_pretest_pass:${params.studentUserId}:${bangkokDate}`,
      sourceType: 'daily_pretest',
      sourceLabel: `ผ่าน Daily Pretest ประจำวัน (${bangkokDate})`,
      requestedCoins: policy.rewardCoins,
      requestedXp: policy.rewardXp,
      detail: `สอบผ่าน Daily Pretest ครั้งแรกของวัน ${params.score}/${params.totalQuestions} คะแนน`,
      relatedRunId: params.sessionId,
      bypassMinActivityCheck: true,
      applyDiminishingReturns: false,
      now,
    });
    rewardCoins = grant.grantedCoins;
    rewardXp = grant.grantedXp;
  }

  db.prepare(`
    INSERT INTO daily_pretest_passes (
      id, student_user_id, bangkok_date, session_id, score, total_questions,
      passed, reward_granted, question_ids_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `dpp_${crypto.randomUUID()}`,
    params.studentUserId,
    bangkokDate,
    params.sessionId,
    params.score,
    params.totalQuestions,
    passed ? 1 : 0,
    firstPassToday ? 1 : 0,
    JSON.stringify(params.questionIds),
    now.toISOString()
  );

  return {
    passed,
    firstPassToday,
    rewardCoins,
    rewardXp,
    passScoreRequired,
    score: params.score,
    totalQuestions: params.totalQuestions,
    passToken: passed
      ? signDailyPretestPassToken({
          studentUserId: params.studentUserId,
          bangkokDate,
          score: params.score,
          totalQuestions: params.totalQuestions,
        })
      : null,
  };
}

export function resetDailyPretestForStudent(
  db: DatabaseSync,
  studentUserId: string,
  now: Date = new Date()
): { cleared: number; bangkokDate: string } {
  const bangkokDate = getBangkokDateKey(now);
  const res = db
    .prepare('DELETE FROM daily_pretest_passes WHERE student_user_id = ? AND bangkok_date = ?')
    .run(studentUserId, bangkokDate);
  return { cleared: Number(res.changes ?? 0), bangkokDate };
}

/* ==================== PARENT CURFEW PIN (HASHED + 5-FAIL 10-MIN LOCKOUT) ==================== */

export async function setParentCurfewPin(db: DatabaseSync, parentUserId: string, rawPin: string): Promise<void> {
  const cleanPin = rawPin.trim();
  if (!/^\d{4,8}$/.test(cleanPin)) {
    throw new Error('รหัสปลดล็อกเคอร์ฟิวต้องเป็นตัวเลข 4–8 หลัก');
  }
  const { hash, salt } = await hashPassword(cleanPin);
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO parent_curfew_pins (parent_user_id, pin_hash, pin_salt, failed_attempts, locked_until, updated_at)
    VALUES (?, ?, ?, 0, NULL, ?)
    ON CONFLICT(parent_user_id) DO UPDATE SET
      pin_hash = excluded.pin_hash,
      pin_salt = excluded.pin_salt,
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = excluded.updated_at
  `).run(parentUserId, hash, salt, nowIso);
}

export function hasParentCurfewPin(db: DatabaseSync, parentUserId: string): boolean {
  const row = db
    .prepare('SELECT parent_user_id FROM parent_curfew_pins WHERE parent_user_id = ?')
    .get(parentUserId);
  return Boolean(row);
}

export async function unlockCurfewWithParentPin(
  db: DatabaseSync,
  params: {
    parentUserId: string;
    studentUserId: string;
    pin: string;
    reason?: string;
    skipParentLinkCheckForTests?: boolean;
    now?: Date;
  }
): Promise<{ ok: true; unlockId: string; bangkokDate: string }> {
  const now = params.now ?? new Date();
  const bangkokDate = getBangkokDateKey(now);

  // Ensure parent is actively linked to THIS student (prevent unlocking someone else's child!)
  if (!params.skipParentLinkCheckForTests) {
    const link = db
      .prepare(
        "SELECT id FROM parent_student_links WHERE parent_id = ? AND student_id = ? AND status = 'ACTIVE' LIMIT 1"
      )
      .get(params.parentUserId, params.studentUserId);
    if (!link) {
      throw new Error('ผู้ปกครองสามารถปลดล็อกเคอร์ฟิวได้เฉพาะบัญชีลูกที่เชื่อมโยงไว้เท่านั้น');
    }
  }

  const pinRow = db
    .prepare(
      'SELECT pin_hash, pin_salt, failed_attempts, locked_until FROM parent_curfew_pins WHERE parent_user_id = ?'
    )
    .get(params.parentUserId) as
    | { pin_hash: string; pin_salt: string; failed_attempts: number; locked_until: string | null }
    | undefined;

  if (!pinRow) {
    throw new Error('ผู้ปกครองยังไม่ได้ตั้งรหัส PIN ปลดล็อกเคอร์ฟิว (ตั้งได้ที่หน้าแดชบอร์ดผู้ปกครอง)');
  }

  if (pinRow.locked_until) {
    const lockUntilMs = Date.parse(pinRow.locked_until);
    if (Number.isFinite(lockUntilMs) && lockUntilMs > now.getTime()) {
      const waitMin = Math.max(1, Math.ceil((lockUntilMs - now.getTime()) / 60000));
      throw new Error(
        `ใส่รหัสผิดครบ ${PIN_LOCKOUT_MAX_ATTEMPTS} ครั้ง ระบบพักการปลดล็อกชั่วคราว กรุณารออีกประมาณ ${waitMin} นาที`
      );
    }
  }

  const isMatch = await verifyPassword(params.pin.trim(), pinRow.pin_hash, pinRow.pin_salt);
  if (!isMatch) {
    const nextFails = (pinRow.failed_attempts || 0) + 1;
    const shouldLock = nextFails >= PIN_LOCKOUT_MAX_ATTEMPTS;
    const lockedUntil = shouldLock
      ? new Date(now.getTime() + PIN_LOCKOUT_MINUTES * 60 * 1000).toISOString()
      : null;

    db.prepare(
      'UPDATE parent_curfew_pins SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE parent_user_id = ?'
    ).run(shouldLock ? 0 : nextFails, lockedUntil, now.toISOString(), params.parentUserId);

    if (shouldLock) {
      throw new Error(
        `รหัส PIN ไม่ถูกต้องครบ ${PIN_LOCKOUT_MAX_ATTEMPTS} ครั้ง ระบบพักการใช้งาน ${PIN_LOCKOUT_MINUTES} นาที`
      );
    }
    throw new Error(
      `รหัส PIN ไม่ถูกต้อง (ผิดแล้ว ${nextFails}/${PIN_LOCKOUT_MAX_ATTEMPTS} ครั้ง)`
    );
  }

  // Success: reset failure counter and record tonight's unlock
  db.prepare(
    'UPDATE parent_curfew_pins SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE parent_user_id = ?'
  ).run(now.toISOString(), params.parentUserId);

  const unlockId = `cu_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO curfew_unlocks (id, student_user_id, bangkok_date, unlocked_by_user_id, unlocked_by_role, reason, created_at)
    VALUES (?, ?, ?, ?, 'PARENT', ?, ?)
  `).run(
    unlockId,
    params.studentUserId,
    bangkokDate,
    params.parentUserId,
    (params.reason || 'ผู้ปกครองปลดล็อกเคอร์ฟิวคืนนี้ด้วย PIN').slice(0, 200),
    now.toISOString()
  );

  return { ok: true, unlockId, bangkokDate };
}

export function unlockCurfewByAdmin(
  db: DatabaseSync,
  params: {
    adminUserId: string;
    adminRole: string;
    studentUserId: string;
    reason?: string;
    now?: Date;
  }
): { ok: true; unlockId: string; bangkokDate: string } {
  const now = params.now ?? new Date();
  const bangkokDate = getBangkokDateKey(now);
  const unlockId = `cu_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO curfew_unlocks (id, student_user_id, bangkok_date, unlocked_by_user_id, unlocked_by_role, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    unlockId,
    params.studentUserId,
    bangkokDate,
    params.adminUserId,
    params.adminRole,
    (params.reason || 'ผู้ดูแลระบบปลดล็อกเคอร์ฟิวคืนนี้').slice(0, 200),
    now.toISOString()
  );
  return { ok: true, unlockId, bangkokDate };
}

export function recordAntiSpeedAlert(
  db: DatabaseSync,
  params: {
    userId: string;
    displayName?: string;
    sessionId: string;
    mode: string;
    questionId: string;
    elapsedMs: number;
  }
): void {
  db.prepare(`
    INSERT INTO anti_speed_alerts (id, user_id, display_name, session_id, mode, question_id, elapsed_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `spd_${crypto.randomUUID()}`,
    params.userId,
    (params.displayName || '').slice(0, 80),
    params.sessionId,
    params.mode.slice(0, 40),
    params.questionId.slice(0, 80),
    Math.max(0, Math.round(params.elapsedMs)),
    new Date().toISOString()
  );
}
