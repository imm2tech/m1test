import crypto from 'node:crypto';
import type { Client, Row } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { importFunLabProgressRows } from './tursoFunLabStore.ts';
import {
  computeEffectiveGradeLevel,
  DEFAULT_P6_M1_EXAM_DATE,
  DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
  DEFAULT_P6_ONET_EXAM_DATE,
  DEFAULT_PRETEST_VENUES,
  normalizePretestVenues,
} from '../src/lib/gradePolicy.ts';

/**
 * Phase 1 domain logic on Turso. Every function takes an optional client so
 * tests can run against a local libSQL file without production credentials.
 * The uid always comes from the verified Firebase token, never from the body.
 */

export type TursoRole = 'STUDENT' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
export type TursoStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_APPROVAL';

export interface TursoAuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: TursoRole;
  status: TursoStatus;
  authProvider: string;
  emailVerified: boolean;
  parentalConsentAccepted: boolean;
  parentalConsentAt: string | null;
  gradeLevel?: 'P4' | 'P5' | 'P6';
  gradeAcademicYear?: number;
  gradeLocked?: boolean;
  /** Hidden from admin student panels/counters. Explicit admin toggle wins;
   *  unset defaults hide ADMIN/SUPER_ADMIN and test accounts. */
  adminHidden: boolean;
  /** True after an admin temporary-password reset until the user sets
   *  their own password. The API gate blocks everything except
   *  me / set-password / logout while this is set. */
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface ResolveProfileResult {
  user: TursoAuthUser | null;
  requiresEmailVerification?: boolean;
  requiresAdminApproval?: boolean;
  needsOwnerBootstrap?: boolean;
  firebaseEmail?: string | null;
  message?: string;
}

export interface SignupDefaults {
  username?: string;
  displayName?: string;
  role?: 'STUDENT' | 'PARENT';
  gradeLevel?: 'P4' | 'P5' | 'P6';
  parentalConsentAccepted?: boolean;
  authProvider?: 'google' | 'password';
  autoClaimOwnerBootstrap?: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function bangkokAcademicYear(now = new Date()): number {
  const shifted = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  // Thai academic year starts in May; Jan-Apr belong to previous academic year.
  return month >= 5 ? year : year - 1;
}

export function sanitizeUsername(raw: string, fallbackUid: string): string {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 40);
  return cleaned || `user_${fallbackUid.slice(0, 8).toLowerCase()}`;
}

const DEFAULT_HIDDEN_USERNAMES = new Set(['mungstd', 'malistd', 'test']);
export function defaultAdminHidden(username: string, displayName: string, role: string): boolean {
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
  const u = username.trim().toLowerCase();
  if (DEFAULT_HIDDEN_USERNAMES.has(u)) return true;
  return /(^|[^a-z])test([^a-z]|$)/.test(u) || displayName.includes('ทดสอบ');
}
export function resolveAdminHidden(row: Row): boolean {
  if (row.admin_hidden !== null && row.admin_hidden !== undefined) {
    return Number(row.admin_hidden) === 1;
  }
  return defaultAdminHidden(
    String(row.username || ''),
    String(row.display_name || ''),
    String(row.role || 'STUDENT')
  );
}

export function rowToUser(row: Row): TursoAuthUser {
  const rawGrade = typeof row.grade_level === 'string' ? row.grade_level : null;
  // Grade is admin-set, then auto-promotes every May 1 (see gradePolicy).
  // Rows registered before grade_academic_year was recorded derive the
  // stored year from created_at so promotion still happens for them.
  const createdMs = typeof row.created_at === 'string' ? Date.parse(row.created_at) : NaN;
  const storedYear =
    typeof row.grade_academic_year === 'number'
      ? row.grade_academic_year
      : Number.isFinite(createdMs)
        ? bangkokAcademicYear(new Date(createdMs))
        : undefined;
  const effective =
    rawGrade === 'P4' || rawGrade === 'P5' || rawGrade === 'P6'
      ? computeEffectiveGradeLevel(rawGrade, storedYear)
      : null;
  const grade = effective ? effective.effectiveGrade : null;
  return {
    id: String(row.uid),
    username: String(row.username || ''),
    email: String(row.email || ''),
    displayName: String(row.display_name || row.username || 'ผู้ใช้'),
    role: (String(row.role || 'STUDENT') as TursoRole),
    status: (String(row.status || 'ACTIVE') as TursoStatus),
    authProvider: String(row.auth_provider || 'google'),
    emailVerified: Number(row.email_verified || 0) === 1,
    parentalConsentAccepted: Boolean(row.parental_consent_at),
    parentalConsentAt:
      typeof row.parental_consent_at === 'string' ? row.parental_consent_at : null,
    ...(grade === 'P4' || grade === 'P5' || grade === 'P6'
      ? { gradeLevel: grade as 'P4' | 'P5' | 'P6' }
      : {}),
    ...(effective ? { gradeAcademicYear: effective.storedAcademicYear } : {}),
    gradeLocked: Number(row.grade_locked ?? 1) === 1,
    adminHidden: resolveAdminHidden(row),
    mustChangePassword: Number(row.must_change_password || 0) === 1,
    createdAt: String(row.created_at || nowIso()),
    updatedAt: String(row.updated_at || nowIso()),
    lastLoginAt: typeof row.last_login_at === 'string' ? row.last_login_at : null,
  };
}

export async function lookupEmailByUsername(
  usernameRaw: string,
  db: Client = getTursoClient()
): Promise<string | null> {
  await ensureTursoSchema(db);
  const username = sanitizeUsername(usernameRaw || '', '');
  if (!username || username.startsWith('user_')) return null;
  const res = await db.execute({
    sql: `SELECT email FROM users WHERE username = ? AND email IS NOT NULL AND email <> '' LIMIT 1`,
    args: [username],
  });
  const email = res.rows[0]?.email;
  return typeof email === 'string' && email ? email.trim().toLowerCase() : null;
}

export async function isUsernameTaken(
  username: string,
  exceptUid: string | null,
  db: Client = getTursoClient()
): Promise<boolean> {
  await ensureTursoSchema(db);
  const res = exceptUid
    ? await db.execute({ sql: 'SELECT uid FROM users WHERE username = ? AND uid <> ? LIMIT 1', args: [username, exceptUid] })
    : await db.execute({ sql: 'SELECT uid FROM users WHERE username = ? LIMIT 1', args: [username] });
  return Boolean(res.rows[0]);
}

async function makeUniqueUsername(base: string, uid: string, db: Client): Promise<string> {
  let candidate = base;
  for (let i = 2; i <= 50; i++) {
    if (!(await isUsernameTaken(candidate, uid, db))) return candidate;
    candidate = `${base.slice(0, 34)}_${i}`;
  }
  return sanitizeUsername(`${base}_${uid.slice(0, 8)}`, uid);
}

export async function getTursoUser(
  uid: string,
  db: Client = getTursoClient()
): Promise<TursoAuthUser | null> {
  await ensureTursoSchema(db);
  const res = await db.execute({ sql: 'SELECT * FROM users WHERE uid = ?', args: [uid] });
  return res.rows[0] ? rowToUser(res.rows[0]) : null;
}

async function writeAudit(
  db: Client,
  actorUid: string,
  actorRole: string,
  eventType: string,
  targetId: string,
  detail: string
): Promise<void> {
  try {
    await db.execute({
      sql: `INSERT OR IGNORE INTO audit_logs (id, actor_uid, actor_role, event_type, target_id, status, detail, created_at)
            VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?, ?)`,
      args: [
        `log_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
        actorUid,
        actorRole.slice(0, 32),
        eventType.slice(0, 64),
        targetId.slice(0, 128),
        detail.slice(0, 500),
        nowIso(),
      ],
    });
  } catch {
    // best-effort, never block auth
  }
}

function defaultStudentState(displayName: string, gradeLevel: 'P4' | 'P5' | 'P6') {
  const thaiGrade = gradeLevel === 'P4' ? 'ป.4' : gradeLevel === 'P5' ? 'ป.5' : 'ป.6';
  const shifted = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const todayBkk = shifted.toISOString().slice(0, 10);
  return {
    profile: {
      name: displayName.slice(0, 80) || `นักเรียน ${thaiGrade}`,
      grade: thaiGrade,
      targetSchool: 'โรงเรียนเตรียมอุดมศึกษาพัฒนาการ / ห้องเรียนพิเศษ Gifted',
      dailyGoalQuestions: 20,
    },
    activeSessions: [] as unknown[],
    wrongBook: {} as Record<string, unknown>,
    dailyPretest: {
      defaultCount: 20,
      reminderEnabled: true,
      reminderTime: '07:00',
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      records: [],
    },
    studyPlan: {
      startDate: todayBkk,
      examDate: DEFAULT_P6_M1_EXAM_DATE,
      baseDailyQuestions: 20,
      autoAdjustWorkload: true,
      completedMilestones: [],
    },
    targetSchools: [] as unknown[],
  };
}

async function insertDefaultStudentState(
  db: Client,
  uid: string,
  displayName: string,
  gradeLevel: 'P4' | 'P5' | 'P6'
): Promise<void> {
  const s = defaultStudentState(displayName, gradeLevel);
  await db.execute({
    sql: `INSERT OR IGNORE INTO student_states
          (uid, profile_json, active_sessions_json, wrong_book_json, daily_pretest_json,
           study_plan_json, target_schools_json, version, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    args: [
      uid,
      JSON.stringify(s.profile),
      JSON.stringify(s.activeSessions),
      JSON.stringify(s.wrongBook),
      JSON.stringify(s.dailyPretest),
      JSON.stringify(s.studyPlan),
      JSON.stringify(s.targetSchools),
      nowIso(),
    ],
  });
}

export async function getBootstrapStatus(db: Client = getTursoClient()) {
  await ensureTursoSchema(db);
  const boot = await db.execute({
    sql: "SELECT value_json FROM system_config WHERE key = 'bootstrap'",
    args: [],
  });
  const count = await db.execute('SELECT COUNT(*) AS c FROM users');
  const superCount = await db.execute(
    "SELECT COUNT(*) AS c FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'"
  );
  let initialized = false;
  if (boot.rows[0]) {
    try {
      initialized = Boolean(JSON.parse(String(boot.rows[0].value_json))?.initialized);
    } catch {
      initialized = false;
    }
  }
  const hasBootstrapSecret = Boolean(
    (
      process.env.INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET ||
      process.env.ADMIN_BOOTSTRAP_SECRET ||
      process.env.OWNER_SETUP_CODE ||
      ''
    ).trim()
  );
  return {
    hasSuperAdmin: initialized || Number(superCount.rows[0]?.c || 0) > 0,
    requiresBootstrapSecret: hasBootstrapSecret,
    totalUsers: Number(count.rows[0]?.c || 0),
  };
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getStudentState(
  uid: string,
  historyLimit = 100,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  let res = await db.execute({ sql: 'SELECT * FROM student_states WHERE uid = ?', args: [uid] });
  if (!res.rows[0]) {
    const user = await getTursoUser(uid, db);
    await insertDefaultStudentState(db, uid, user?.displayName || 'นักเรียน', user?.gradeLevel || 'P6');
    res = await db.execute({ sql: 'SELECT * FROM student_states WHERE uid = ?', args: [uid] });
  }
  const row = res.rows[0];
  const limit = Math.max(1, Math.min(1000, Math.floor(historyLimit) || 100));
  const hist = await db.execute({
    sql: `SELECT session_json FROM exam_history WHERE uid = ?
          ORDER BY completed_at DESC LIMIT ?`,
    args: [uid, limit + 1],
  });
  const hasMore = hist.rows.length > limit;
  const history = hist.rows.slice(0, limit).map((r) => {
    const sess = parseJson<Record<string, unknown>>(r.session_json, {});
    return { ...sess, status: 'completed' };
  });
  return {
    ownerUserId: uid,
    profile: parseJson(row.profile_json, {}),
    activeSessions: parseJson(row.active_sessions_json, []),
    history,
    historyScope: { loadedCount: history.length, hasMore, maxLoadedCap: limit },
    wrongBook: parseJson(row.wrong_book_json, {}),
    dailyPretest: parseJson(row.daily_pretest_json, {}),
    studyPlan: parseJson(row.study_plan_json, {}),
    targetSchools: parseJson(row.target_schools_json, []),
    legacyClaimedAt: typeof row.legacy_claimed_at === 'string' ? row.legacy_claimed_at : null,
    version: Number(row.version || 1),
    updatedAt: String(row.updated_at || nowIso()),
  };
}

export async function getExamHistoryPage(
  uid: string,
  cursor: string | null,
  limitRaw: number,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const limit = Math.max(1, Math.min(200, Math.floor(limitRaw) || 100));
  const res = cursor
    ? await db.execute({
        sql: `SELECT session_json, completed_at, session_id FROM exam_history
              WHERE uid = ? AND completed_at < ?
              ORDER BY completed_at DESC LIMIT ?`,
        args: [uid, cursor, limit + 1],
      })
    : await db.execute({
        sql: `SELECT session_json, completed_at, session_id FROM exam_history
              WHERE uid = ? ORDER BY completed_at DESC LIMIT ?`,
        args: [uid, limit + 1],
      });
  const hasMore = res.rows.length > limit;
  const rows = res.rows.slice(0, limit);
  return {
    history: rows.map((r) => ({ ...parseJson<Record<string, unknown>>(r.session_json, {}), status: 'completed' })),
    nextCursor: hasMore && rows.length ? String(rows[rows.length - 1].completed_at || '') : null,
    hasMore,
  };
}

function sanitizeSessionId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 180) || 'sess';
}

async function insertHistoryItems(
  db: Client,
  uid: string,
  items: unknown[]
): Promise<number> {
  let inserted = 0;
  for (const item of items.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const sess = item as Record<string, unknown>;
    if (typeof sess.id !== 'string' || !sess.id) continue;
    const { revealedAnswers: _omit, ...clean } = sess;
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO exam_history
            (uid, session_id, mode, title, subject_filter, score, total_questions,
             accuracy, elapsed_sec, completed_at, session_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        uid,
        sanitizeSessionId(sess.id),
        String(sess.mode || 'practice').slice(0, 32),
        String(sess.title || 'ชุดข้อสอบ').slice(0, 200),
        String(sess.subjectFilter || 'all').slice(0, 32),
        Math.max(0, Number(sess.score) || 0),
        Math.max(0, Number(sess.totalQuestions) || 0),
        Math.max(0, Math.min(100, Number(sess.accuracy) || 0)),
        Math.max(0, Number(sess.elapsedSec) || 0),
        String(sess.completedAt || nowIso()).slice(0, 64),
        JSON.stringify(clean),
        nowIso(),
      ],
    });
    inserted += Number(res.rowsAffected || 0);
  }
  return inserted;
}

export async function saveStudentState(
  uid: string,
  payload: {
    profile?: unknown;
    activeSessions?: unknown[];
    history?: unknown[];
    wrongBook?: Record<string, unknown>;
    dailyPretest?: unknown;
    studyPlan?: unknown;
    targetSchools?: unknown[];
    version?: number;
  },
  db: Client = getTursoClient()
): Promise<{ ok: boolean; ownerUserId: string; updatedAt: string; version: number; historyInserted: number }> {
  await ensureTursoSchema(db);
  const current = await db.execute({
    sql: 'SELECT version FROM student_states WHERE uid = ?',
    args: [uid],
  });
  if (!current.rows[0]) {
    const user = await getTursoUser(uid, db);
    await insertDefaultStudentState(db, uid, user?.displayName || 'นักเรียน', user?.gradeLevel || 'P6');
  }
  const currentVersion = Number(
    (await db.execute({ sql: 'SELECT version FROM student_states WHERE uid = ?', args: [uid] }))
      .rows[0]?.version || 1
  );
  // Optimistic concurrency only when the client sends a version it loaded.
  if (typeof payload.version === 'number' && payload.version !== currentVersion) {
    const err = new Error('VERSION_CONFLICT') as Error & { status?: number; currentVersion?: number };
    err.status = 409;
    err.currentVersion = currentVersion;
    throw err;
  }
  const now = nowIso();
  const nextVersion = currentVersion + 1;
  await db.execute({
    sql: `UPDATE student_states SET
            profile_json = ?, active_sessions_json = ?, wrong_book_json = ?,
            daily_pretest_json = ?, study_plan_json = ?, target_schools_json = ?,
            version = ?, updated_at = ?
          WHERE uid = ?`,
    args: [
      JSON.stringify(payload.profile && typeof payload.profile === 'object' ? payload.profile : {}),
      JSON.stringify(Array.isArray(payload.activeSessions) ? payload.activeSessions.slice(0, 15) : []),
      JSON.stringify(payload.wrongBook && typeof payload.wrongBook === 'object' ? payload.wrongBook : {}),
      JSON.stringify(payload.dailyPretest && typeof payload.dailyPretest === 'object' ? payload.dailyPretest : {}),
      JSON.stringify(payload.studyPlan && typeof payload.studyPlan === 'object' ? payload.studyPlan : {}),
      JSON.stringify(Array.isArray(payload.targetSchools) ? payload.targetSchools.slice(0, 30) : []),
      nextVersion,
      now,
      uid,
    ],
  });
  const historyInserted = Array.isArray(payload.history)
    ? await insertHistoryItems(db, uid, payload.history)
    : 0;
  return { ok: true, ownerUserId: uid, updatedAt: now, version: nextVersion, historyInserted };
}

export async function claimLegacyRecords(
  uid: string,
  payload: { history?: unknown[]; wrongBook?: Record<string, unknown> },
  db: Client = getTursoClient()
) {
  const current = await getStudentState(uid, 1000, db);
  const mergedWrong = { ...(payload.wrongBook || {}), ...(current.wrongBook as Record<string, unknown>) };
  const existingIds = new Set((current.history as Array<{ id?: string }>).map((h) => h.id));
  const extra = (Array.isArray(payload.history) ? payload.history : []).filter(
    (h) => h && typeof h === 'object' && typeof (h as { id?: unknown }).id === 'string' && !existingIds.has((h as { id: string }).id)
  );
  const now = nowIso();
  await db.execute({
    sql: 'UPDATE student_states SET wrong_book_json = ?, legacy_claimed_at = ?, updated_at = ? WHERE uid = ?',
    args: [JSON.stringify(mergedWrong), now, now, uid],
  });
  const inserted = await insertHistoryItems(db, uid, extra);
  await writeAudit(db, uid, 'STUDENT', 'LEGACY_RECORDS_CLAIMED', uid, `Claimed ${inserted} legacy sessions`);
  return {
    ok: true,
    backupId: `legacy_${Date.now()}`,
    mergedHistoryCount: current.history.length + inserted,
    mergedWrongCount: Object.keys(mergedWrong).length,
  };
}

/* ==================== SETTINGS / ANNOUNCEMENTS (read-only phase 1) ==================== */

export const DEFAULT_SYSTEM_SETTINGS = {
  m1ExamDateP6: DEFAULT_P6_M1_EXAM_DATE,
  m1SpecialExamDateP6: DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
  onetExamDateP6: DEFAULT_P6_ONET_EXAM_DATE,
  pretestVenues: normalizePretestVenues(DEFAULT_PRETEST_VENUES),
  pretestVenuesSeeded: true,
  pretestEnabled: true,
  pretestStartHour: 5,
  pretestPassScore: 14,
  curfewEnabled: true,
  curfewStartHour: 20,
};

export async function getSystemSettings(db: Client = getTursoClient()) {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: "SELECT value_json, updated_by_uid, updated_at FROM system_config WHERE key = 'settings'",
    args: [],
  });
  if (!res.rows[0]) return { ...DEFAULT_SYSTEM_SETTINGS };
  const d = parseJson<Record<string, unknown>>(res.rows[0].value_json, {});
  return {
    m1ExamDateP6:
      typeof d.m1ExamDateP6 === 'string' &&
      d.m1ExamDateP6.length === 10 &&
      d.m1ExamDateP6 !== '2027-03-20'
        ? d.m1ExamDateP6
        : DEFAULT_SYSTEM_SETTINGS.m1ExamDateP6,
    m1SpecialExamDateP6:
      typeof d.m1SpecialExamDateP6 === 'string' && d.m1SpecialExamDateP6.length === 10
        ? d.m1SpecialExamDateP6
        : DEFAULT_SYSTEM_SETTINGS.m1SpecialExamDateP6,
    onetExamDateP6:
      typeof d.onetExamDateP6 === 'string' && d.onetExamDateP6.length === 10
        ? d.onetExamDateP6
        : DEFAULT_SYSTEM_SETTINGS.onetExamDateP6,
    // สนาม pretest ค่าเริ่มต้น (NTUN/สตรีวิทยา ๒) ใส่ครั้งเดียว แอดมินลบแล้วไม่กลับมาเอง
    pretestVenues: d.pretestVenuesSeeded === true
      ? normalizePretestVenues(d.pretestVenues)
      : normalizePretestVenues([
          ...DEFAULT_PRETEST_VENUES,
          ...normalizePretestVenues(d.pretestVenues).filter(
            (v) => !DEFAULT_PRETEST_VENUES.some((dflt) => dflt.id === v.id)
          ),
        ]),
    pretestVenuesSeeded: true,
    pretestEnabled: typeof d.pretestEnabled === 'boolean' ? d.pretestEnabled : true,
    pretestStartHour: typeof d.pretestStartHour === 'number' ? d.pretestStartHour : 5,
    pretestPassScore: typeof d.pretestPassScore === 'number' ? d.pretestPassScore : 14,
    curfewEnabled: typeof d.curfewEnabled === 'boolean' ? d.curfewEnabled : true,
    curfewStartHour: typeof d.curfewStartHour === 'number' ? d.curfewStartHour : 20,
    ...(d.enabledGameModes && typeof d.enabledGameModes === 'object'
      ? { enabledGameModes: d.enabledGameModes as Record<string, boolean> }
      : {}),
    ...(d.antiGuessingPolicy && typeof d.antiGuessingPolicy === 'object'
      ? { antiGuessingPolicy: d.antiGuessingPolicy as Record<string, unknown> }
      : {}),
    updatedByUid: typeof res.rows[0].updated_by_uid === 'string' ? res.rows[0].updated_by_uid : undefined,
    updatedAt: typeof res.rows[0].updated_at === 'string' ? res.rows[0].updated_at : undefined,
  };
}

export interface VenueChecklistItem {
  venueId: string;
  applied: boolean;
  paid: boolean;
  seatNumber?: string;
  examSite?: string;
  updatedAt?: string;
}

export async function getVenueChecklist(
  uid: string,
  db: Client = getTursoClient()
): Promise<VenueChecklistItem[]> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT venue_id, applied, paid, seat_number, exam_site, updated_at FROM venue_checklist WHERE uid = ?',
    args: [uid],
  });
  return res.rows.map((r) => ({
    venueId: String(r.venue_id),
    applied: Number(r.applied || 0) === 1,
    paid: Number(r.paid || 0) === 1,
    ...(r.seat_number ? { seatNumber: String(r.seat_number) } : {}),
    ...(r.exam_site ? { examSite: String(r.exam_site) } : {}),
    ...(r.updated_at ? { updatedAt: String(r.updated_at) } : {}),
  }));
}

export async function saveVenueChecklistItem(
  uid: string,
  item: VenueChecklistItem,
  db: Client = getTursoClient()
): Promise<VenueChecklistItem[]> {
  await ensureTursoSchema(db);
  const venueId = String(item.venueId || '').trim().slice(0, 64);
  if (!venueId) throw new Error('venueId required');
  const now = nowIso();
  await db.execute({
    sql: `INSERT INTO venue_checklist (uid, venue_id, applied, paid, seat_number, exam_site, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(uid, venue_id) DO UPDATE SET applied = excluded.applied,
            paid = excluded.paid, seat_number = excluded.seat_number,
            exam_site = excluded.exam_site, updated_at = excluded.updated_at`,
    args: [
      uid,
      venueId,
      item.applied ? 1 : 0,
      item.paid ? 1 : 0,
      item.seatNumber ? String(item.seatNumber).trim().slice(0, 64) : null,
      item.examSite ? String(item.examSite).trim().slice(0, 120) : null,
      now,
    ],
  });
  return getVenueChecklist(uid, db);
}

export async function listAnnouncements(
  includeInactive = false,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const res = includeInactive
    ? await db.execute('SELECT * FROM announcements ORDER BY updated_at DESC LIMIT 25')
    : await db.execute('SELECT * FROM announcements WHERE active = 1 ORDER BY updated_at DESC LIMIT 15');
  return res.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title || ''),
    body: String(r.body || ''),
    severity: r.severity === 'urgent' || r.severity === 'warning' ? String(r.severity) : 'info',
    active: Number(r.active || 0) === 1,
    createdByUid: String(r.created_by_uid || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  }));
}

/* ==================== FIRESTORE RESTORE IMPORT (merge by id) ==================== */

export interface FirestoreImportPayload {
  users?: Array<Record<string, unknown>>;
  admins?: Array<Record<string, unknown>>;
  studentStates?: Array<Record<string, unknown>>;
  examHistory?: Array<Record<string, unknown>>;
  systemConfig?: Array<Record<string, unknown>>;
  announcements?: Array<Record<string, unknown>>;
  // Fun Lab progress docs from Firestore collections
  // math_foundation / english_foundation / science_foundation ({ id/uid, labs, stages, ... })
  mathFoundation?: Array<Record<string, unknown>>;
  englishFoundation?: Array<Record<string, unknown>>;
  scienceFoundation?: Array<Record<string, unknown>>;
  parentLinks?: Array<Record<string, unknown>>;
  sharedQuestions?: Array<Record<string, unknown>>;
  dailyAssignments?: Array<Record<string, unknown>>;
  assignmentSubmissions?: Array<Record<string, unknown>>;
}

/**
 * Merge-import a Firestore backup taken after quota reset.
 * Rules: never downgrade role/status of an existing newer row, never overwrite
 * a student_state whose updated_at is newer than the backup, history is
 * INSERT OR IGNORE by (uid, session_id). Safe to run repeatedly.
 */
export async function importFirestoreBackup(
  payload: FirestoreImportPayload,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const counts = { users: 0, adminsApplied: 0, studentStates: 0, examHistory: 0, systemConfig: 0, announcements: 0, mathFoundation: 0, englishFoundation: 0, scienceFoundation: 0, parentLinks: 0, sharedQuestions: 0, dailyAssignments: 0, assignmentSubmissions: 0, skippedNewer: 0, skippedExisting: 0, unmappedUids: 0 };
  // Map legacy Firebase uid -> current Turso uid by username/email so data
  // lands on the recreated accounts (@mali/@mung/@immb251) instead of ghosts.
  const uidMap = new Map<string, string>();
  {
    const cur = await db.execute('SELECT uid, username, email FROM users');
    const byName = new Map<string, string>();
    const byEmail = new Map<string, string>();
    for (const r of cur.rows) {
      if (r.username) byName.set(String(r.username).toLowerCase(), String(r.uid));
      if (r.email) byEmail.set(String(r.email).toLowerCase(), String(r.uid));
    }
    for (const u of payload.users || []) {
      const oldUid = String(u.uid || u.id || '');
      if (!oldUid) continue;
      const unameHit =
        typeof u.username === 'string' && u.username
          ? byName.get(u.username.toLowerCase())
          : undefined;
      const uemailHit =
        typeof u.email === 'string' && u.email
          ? byEmail.get(u.email.toLowerCase())
          : undefined;
      const hit = unameHit || uemailHit;
      if (hit && hit !== oldUid) uidMap.set(oldUid, hit);
    }
  }
  const mapUid = (uid: string): string => {
    const hit = uidMap.get(uid);
    if (!hit && uid) counts.unmappedUids += 0; // counted at call sites needing it
    return hit || uid;
  };
  const now = nowIso();
  const iso = (v: unknown): string | null =>
    typeof v === 'string' && v ? v : null;

  for (const u of payload.users || []) {
    const uid = String(u.uid || u.id || '');
    if (!uid) continue;
    const existing = await getTursoUser(uid, db);
    const backupUpdated = iso(u.updatedAt) || '';
    // Restore must never overwrite a current account (profile/role/status/
    // grade/password live on Turso now). Only insert accounts Turso lacks,
    // and skip ones already mapped to a recreated account.
    if (existing || uidMap.has(uid)) {
      counts.skippedExisting += 1;
      continue;
    }
    await db.execute({
      sql: `INSERT INTO users (uid, username, email, display_name, role, status, auth_provider,
              email_verified, parental_consent_at, grade_level, grade_academic_year, grade_locked,
              created_at, updated_at, last_login_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(uid) DO UPDATE SET
              username = excluded.username, email = excluded.email,
              display_name = excluded.display_name,
              role = CASE WHEN users.role IN ('ADMIN','SUPER_ADMIN') AND excluded.role NOT IN ('ADMIN','SUPER_ADMIN')
                          THEN users.role ELSE excluded.role END,
              status = CASE WHEN users.status = 'SUSPENDED' THEN users.status ELSE excluded.status END,
              grade_level = COALESCE(excluded.grade_level, users.grade_level),
              grade_academic_year = COALESCE(excluded.grade_academic_year, users.grade_academic_year),
              updated_at = excluded.updated_at`,
      args: [
        uid,
        String(u.username || ''),
        String(u.email || ''),
        String(u.displayName || ''),
        ['STUDENT', 'PARENT', 'ADMIN', 'SUPER_ADMIN'].includes(String(u.role)) ? String(u.role) : 'STUDENT',
        ['ACTIVE', 'SUSPENDED', 'PENDING_APPROVAL'].includes(String(u.status)) ? String(u.status) : 'ACTIVE',
        String(u.authProvider || 'google'),
        u.emailVerified ? 1 : 0,
        iso(u.parentalConsentAt),
        typeof u.gradeLevel === 'string' ? u.gradeLevel : null,
        typeof u.gradeAcademicYear === 'number' ? u.gradeAcademicYear : null,
        u.gradeLocked === false ? 0 : 1,
        iso(u.createdAt) || now,
        backupUpdated || now,
        iso(u.lastLoginAt),
      ],
    });
    counts.users += 1;
  }

  for (const a of payload.admins || []) {
    const uid = mapUid(String(a.uid || a.id || ''));
    if (!uid || (a.role !== 'ADMIN' && a.role !== 'SUPER_ADMIN')) continue;
    // Upgrade-only: never downgrade SUPER_ADMIN, never suspend from backup.
    const res = await db.execute({
      sql: `UPDATE users SET role = CASE
              WHEN users.role = 'SUPER_ADMIN' THEN users.role
              WHEN ? = 'SUPER_ADMIN' THEN 'SUPER_ADMIN'
              WHEN users.role = 'ADMIN' THEN users.role
              ELSE 'ADMIN' END,
              updated_at = ? WHERE uid = ?`,
      args: [String(a.role), now, uid],
    });
    counts.adminsApplied += Number(res.rowsAffected || 0);
    if (a.role === 'SUPER_ADMIN') {
      await db.execute({
        sql: `INSERT OR IGNORE INTO system_config (key, value_json, updated_by_uid, updated_at)
              VALUES ('bootstrap', ?, ?, ?)`,
        args: [JSON.stringify({ initialized: true, superAdminUid: uid, lockedAt: now }), uid, now],
      });
    }
  }

  for (const s of payload.studentStates || []) {
    const uid = mapUid(String(s.ownerUid || s.uid || s.id || ''));
    if (!uid) continue;
    const backupUpdated = iso(s.updatedAt) || '';
    const existing = await db.execute({
      sql: 'SELECT updated_at, version FROM student_states WHERE uid = ?',
      args: [uid],
    });
    const existingUpdated = existing.rows[0] ? String(existing.rows[0].updated_at || '') : '';
    // Current Turso state always wins; backup state only fills a missing row.
    if (existing.rows[0]) {
      counts.skippedExisting += 1;
      continue;
    }
    void existingUpdated;
    await db.execute({
      sql: `INSERT INTO student_states (uid, profile_json, active_sessions_json, wrong_book_json,
              daily_pretest_json, study_plan_json, target_schools_json, legacy_claimed_at, version, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(uid) DO UPDATE SET
              profile_json = excluded.profile_json,
              active_sessions_json = excluded.active_sessions_json,
              wrong_book_json = excluded.wrong_book_json,
              daily_pretest_json = excluded.daily_pretest_json,
              study_plan_json = excluded.study_plan_json,
              target_schools_json = excluded.target_schools_json,
              legacy_claimed_at = COALESCE(excluded.legacy_claimed_at, student_states.legacy_claimed_at),
              version = student_states.version + 1,
              updated_at = excluded.updated_at`,
      args: [
        uid,
        JSON.stringify(s.profile && typeof s.profile === 'object' ? s.profile : {}),
        JSON.stringify(Array.isArray(s.activeSessions) ? s.activeSessions.slice(0, 15) : []),
        JSON.stringify(s.wrongBook && typeof s.wrongBook === 'object' ? s.wrongBook : {}),
        JSON.stringify(s.dailyPretest && typeof s.dailyPretest === 'object' ? s.dailyPretest : {}),
        JSON.stringify(s.studyPlan && typeof s.studyPlan === 'object' ? s.studyPlan : {}),
        JSON.stringify(Array.isArray(s.targetSchools) ? s.targetSchools.slice(0, 30) : []),
        iso(s.legacyClaimedAt),
        backupUpdated || now,
      ],
    });
    counts.studentStates += 1;
  }

  // examHistory entries: { uid/ownerUid, session } or flat session with ownerUid.
  const byUid = new Map<string, unknown[]>();
  for (const h of payload.examHistory || []) {
    const uid = mapUid(String(h.ownerUid || h.uid || ''));
    if (!uid) continue;
    const sess = (h.sessionData && typeof h.sessionData === 'object' ? h.sessionData : h) as Record<string, unknown>;
    const withId = { ...sess, id: String(sess.id || h.id || ''), completedAt: sess.completedAt || h.completedAt };
    if (!byUid.has(uid)) byUid.set(uid, []);
    byUid.get(uid)!.push(withId);
  }
  for (const [uid, items] of byUid) {
    counts.examHistory += await insertHistoryItems(db, uid, items);
  }

  // systemConfig from backup is never applied: current settings win.
  counts.skippedExisting += (payload.systemConfig || []).length;

  for (const a of payload.announcements || []) {
    const id = String(a.id || '');
    if (!id) continue;
    const annRes = await db.execute({
      sql: `INSERT OR IGNORE INTO announcements (id, title, body, severity, active, created_by_uid, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        String(a.title || ''),
        String(a.body || ''),
        a.severity === 'urgent' || a.severity === 'warning' ? String(a.severity) : 'info',
        a.active === false ? 0 : 1,
        mapUid(String(a.createdByUid || '')),
        iso(a.createdAt) || now,
        iso(a.updatedAt) || now,
      ],
    });
    counts.announcements += Number(annRes.rowsAffected || 0);
  }

  // Fun Lab progress: merge pass-by-pass so neither Firestore nor newer
  // Turso progress is ever lost (see mergeFunLabProgressData).
  const mapRows = (rows: Array<Record<string, unknown>>) => rows.map((r) => ({ ...r, id: mapUid(String(r.id || r.uid || '')), uid: mapUid(String(r.uid || r.id || '')) }));
  counts.mathFoundation = await importFunLabProgressRows('math', mapRows(payload.mathFoundation || []), db);
  counts.englishFoundation = await importFunLabProgressRows('english', mapRows(payload.englishFoundation || []), db);
  counts.scienceFoundation = await importFunLabProgressRows('science', mapRows(payload.scienceFoundation || []), db);

  for (const l of payload.parentLinks || []) {
    const id = String(l.id || l.linkId || '');
    const studentUid = mapUid(String(l.studentUid || ''));
    const parentUid = mapUid(String(l.parentUid || ''));
    if (!id || !studentUid || !parentUid) continue;
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO parent_links (link_id, student_uid, parent_uid, status, linked_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [id, studentUid, parentUid, String(l.status || 'ACTIVE'), iso(l.createdAt) || now, iso(l.updatedAt) || now],
    });
    counts.parentLinks += Number(res.rowsAffected || 0);
  }

  for (const q of payload.sharedQuestions || []) {
    const id = String(q.id || '');
    if (!id) continue;
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO shared_questions (id, question_json, review_status, created_by_uid, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        JSON.stringify(q.data && typeof q.data === 'object' ? q.data : q),
        String(q.reviewStatus || q.status || 'pending'),
        mapUid(String(q.createdByUid || '')),
        iso(q.createdAt) || now,
        iso(q.updatedAt) || now,
      ],
    });
    counts.sharedQuestions += Number(res.rowsAffected || 0);
  }

  for (const a of payload.dailyAssignments || []) {
    const id = String(a.id || '');
    if (!id) continue;
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO daily_assignments (id, title, subject, topic, target_questions,
              target_min_accuracy_pct, reward_coins, due_at, target_student_ids_json, note_th,
              active, created_by_uid, created_by_name, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, String(a.title || 'การบ้าน'), String(a.subject || 'math'), String(a.topic || ''),
        Number(a.targetQuestions || a.target_questions || 10),
        Number(a.targetMinAccuracyPct || a.target_min_accuracy_pct || 70),
        Number(a.rewardCoins || a.reward_coins || 40), String(a.dueAt || a.due_at || ''),
        JSON.stringify(Array.isArray(a.targetStudentIds) ? a.targetStudentIds.map((x) => mapUid(String(x))) : []),
        String(a.noteTh || a.note_th || ''), a.active === false ? 0 : 1,
        mapUid(String(a.createdByUid || a.created_by_uid || '')), String(a.createdByName || ''),
        iso(a.createdAt) || now, iso(a.updatedAt) || now],
    });
    counts.dailyAssignments += Number(res.rowsAffected || 0);
  }
  for (const sub of payload.assignmentSubmissions || []) {
    const id = String(sub.id || '');
    const assignmentId = String(sub.assignmentId || sub.assignment_id || '');
    const studentId = mapUid(String(sub.studentId || sub.student_id || ''));
    if (!id || !assignmentId || !studentId) continue;
    const res = await db.execute({
      sql: `INSERT OR IGNORE INTO assignment_submissions (id, assignment_id, student_id, score,
              total_questions, accuracy_pct, passed, coins_awarded, submitted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, assignmentId, studentId, Number(sub.score || 0),
        Number(sub.totalQuestions || sub.total_questions || 0),
        Number(sub.accuracyPct || sub.accuracy_pct || 0),
        sub.passed ? 1 : 0, Number(sub.coinsAwarded || sub.coins_awarded || 0),
        iso(sub.submittedAt) || now],
    });
    counts.assignmentSubmissions += Number(res.rowsAffected || 0);
  }

  return counts;
}
