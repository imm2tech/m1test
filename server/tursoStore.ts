import crypto from 'node:crypto';
import type { Client, Row } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import type { VerifiedFirebaseIdToken } from './googleTokenVerify.ts';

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

const OWNER_EMAIL = (
  process.env.DEPLOYMENT_OWNER_EMAIL || 'immb251@gmail.com'
).trim().toLowerCase();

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

function rowToUser(row: Row): TursoAuthUser {
  const grade = typeof row.grade_level === 'string' ? row.grade_level : null;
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
    ...(typeof row.grade_academic_year === 'number'
      ? { gradeAcademicYear: row.grade_academic_year }
      : {}),
    gradeLocked: Number(row.grade_locked ?? 1) === 1,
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
      reminderTime: '18:00',
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      records: [],
    },
    studyPlan: {
      startDate: todayBkk,
      examDate: '2027-03-20',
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
  return {
    hasSuperAdmin: initialized || Number(superCount.rows[0]?.c || 0) > 0,
    requiresBootstrapSecret: false,
    totalUsers: Number(count.rows[0]?.c || 0),
  };
}

function isOwner(verified: VerifiedFirebaseIdToken): boolean {
  return verified.emailVerified && verified.email.trim().toLowerCase() === OWNER_EMAIL;
}

export async function claimOwnerBootstrap(
  verified: VerifiedFirebaseIdToken,
  db: Client = getTursoClient()
): Promise<TursoAuthUser> {
  await ensureTursoSchema(db);
  if (!isOwner(verified)) {
    throw new Error('อนุญาตเฉพาะบัญชีเจ้าของระบบที่ยืนยันอีเมลแล้วเท่านั้น');
  }
  const status = await getBootstrapStatus(db);
  const existing = await getTursoUser(verified.sub, db);
  if (status.hasSuperAdmin && existing?.role !== 'SUPER_ADMIN') {
    throw new Error('ระบบตั้งค่า SUPER_ADMIN คนแรกไปแล้ว');
  }
  const now = nowIso();
  const email = verified.email.trim().toLowerCase();
  const displayName = (verified.name || 'Super Admin').slice(0, 80);
  await db.batch(
    [
      {
        sql: `INSERT INTO system_config (key, value_json, updated_by_uid, updated_at)
              VALUES ('bootstrap', ?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json,
                updated_by_uid = excluded.updated_by_uid, updated_at = excluded.updated_at`,
        args: [
          JSON.stringify({ initialized: true, superAdminUid: verified.sub, lockedAt: now }),
          verified.sub,
          now,
        ],
      },
      {
        sql: `INSERT INTO users (uid, username, email, display_name, role, status, auth_provider,
                email_verified, parental_consent_at, created_at, updated_at, last_login_at)
              VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', 'google', 1, ?, ?, ?, ?)
              ON CONFLICT(uid) DO UPDATE SET role = 'SUPER_ADMIN', status = 'ACTIVE',
                email_verified = 1, updated_at = excluded.updated_at,
                last_login_at = excluded.last_login_at`,
        args: [
          verified.sub,
          sanitizeUsername(email.split('@')[0] || 'superadmin', verified.sub),
          email,
          displayName,
          now,
          existing?.createdAt || now,
          now,
          now,
        ],
      },
    ],
    'write'
  );
  await insertDefaultStudentState(db, verified.sub, displayName, 'P6');
  await writeAudit(db, verified.sub, 'SUPER_ADMIN', 'OWNER_BOOTSTRAP_CLAIMED', verified.sub, 'Owner claimed SUPER_ADMIN via Turso');
  const user = await getTursoUser(verified.sub, db);
  if (!user) throw new Error('Bootstrap failed');
  return user;
}

/**
 * Mirrors the old Firestore resolveFirebaseUserProfile rules on Turso:
 * SUSPENDED rejected, PENDING_APPROVAL auto-activates when email verified,
 * ADMIN/SUPER_ADMIN require verified email, new users are STUDENT/PARENT only,
 * verified deployment owner can claim one-time SUPER_ADMIN bootstrap.
 */
export async function resolveProfile(
  verified: VerifiedFirebaseIdToken,
  defaults: SignupDefaults = {},
  db: Client = getTursoClient()
): Promise<ResolveProfileResult> {
  await ensureTursoSchema(db);
  const existing = await getTursoUser(verified.sub, db);

  if (existing) {
    if (existing.status === 'SUSPENDED') {
      throw new Error('บัญชีนี้ถูกระงับการใช้งานโดยผู้ดูแลระบบ กรุณาติดต่อผู้ดูแลระบบ');
    }
    if (existing.status === 'PENDING_APPROVAL') {
      if (!verified.emailVerified) {
        return {
          user: null,
          requiresEmailVerification: true,
          requiresAdminApproval: true,
          firebaseEmail: verified.email,
          message:
            'บัญชีนี้อยู่ในสถานะรออนุมัติ — สามารถกดลิงก์ยืนยันในอีเมลเพื่อเข้าใช้งานทันที หรือแจ้งผู้ดูแลระบบ (ADMIN) กดอนุมัติในหน้า Admin Center',
        };
      }
      await db.execute({
        sql: `UPDATE users SET status = 'ACTIVE', email_verified = 1, updated_at = ?, last_login_at = ? WHERE uid = ?`,
        args: [nowIso(), nowIso(), verified.sub],
      });
      existing.status = 'ACTIVE';
      existing.emailVerified = true;
    }
    if ((existing.role === 'ADMIN' || existing.role === 'SUPER_ADMIN') && !verified.emailVerified) {
      return {
        user: null,
        requiresEmailVerification: true,
        firebaseEmail: verified.email,
        message: 'บัญชีผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) ต้องยืนยันอีเมลก่อนเข้าใช้งาน',
      };
    }
    // Throttle last_login writes: only when older than one hour.
    const lastMs = existing.lastLoginAt ? Date.parse(existing.lastLoginAt) : 0;
    if (!lastMs || Date.now() - lastMs > 60 * 60 * 1000) {
      await db.execute({
        sql: 'UPDATE users SET last_login_at = ?, email_verified = ? WHERE uid = ?',
        args: [nowIso(), verified.emailVerified ? 1 : 0, verified.sub],
      });
      existing.lastLoginAt = nowIso();
    }
    existing.emailVerified = verified.emailVerified;
    return { user: existing };
  }

  // New account. Owner bootstrap first (cutover before Firestore restore:
  // the owner must be able to regain SUPER_ADMIN on the empty Turso DB).
  if (isOwner(verified)) {
    const status = await getBootstrapStatus(db);
    if (!status.hasSuperAdmin) {
      if (defaults.autoClaimOwnerBootstrap) {
        return { user: await claimOwnerBootstrap(verified, db) };
      }
      return {
        user: null,
        needsOwnerBootstrap: true,
        firebaseEmail: verified.email,
        message: 'ตรวจพบเจ้าของระบบที่ยืนยันตัวตนแล้ว พร้อมตั้งค่า SUPER_ADMIN คนแรกอย่างปลอดภัย',
      };
    }
  }

  const safeRole: 'STUDENT' | 'PARENT' = defaults.role === 'PARENT' ? 'PARENT' : 'STUDENT';
  const gradeLevel: 'P4' | 'P5' | 'P6' =
    defaults.gradeLevel === 'P4' || defaults.gradeLevel === 'P5' ? defaults.gradeLevel : 'P6';
  const email = (verified.email || `${verified.sub}@users.local`).trim().toLowerCase();
  const displayName = (defaults.displayName || verified.name || email.split('@')[0] || 'นักเรียน').slice(0, 80);
  const username = await makeUniqueUsername(
    sanitizeUsername(defaults.username || email.split('@')[0] || verified.sub, verified.sub),
    verified.sub,
    db
  );
  const provider = defaults.authProvider || 'google';
  const now = nowIso();
  const status: TursoStatus = verified.emailVerified ? 'ACTIVE' : 'PENDING_APPROVAL';

  await db.execute({
    sql: `INSERT OR IGNORE INTO users (uid, username, email, display_name, role, status, auth_provider,
            email_verified, parental_consent_at, grade_level, grade_academic_year, grade_locked,
            created_at, updated_at, last_login_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    args: [
      verified.sub,
      username,
      email,
      displayName,
      safeRole,
      status,
      provider,
      verified.emailVerified ? 1 : 0,
      now,
      safeRole === 'STUDENT' ? gradeLevel : null,
      safeRole === 'STUDENT' ? bangkokAcademicYear() : null,
      now,
      now,
      now,
    ],
  });
  await insertDefaultStudentState(db, verified.sub, displayName, gradeLevel);
  await writeAudit(db, verified.sub, safeRole, 'USER_REGISTERED', verified.sub, `New ${safeRole} account provisioned via ${provider}`);

  if (!verified.emailVerified) {
    return {
      user: null,
      requiresEmailVerification: true,
      requiresAdminApproval: true,
      firebaseEmail: verified.email,
      message:
        'สร้างบัญชีสำเร็จแล้ว (สถานะ: รออนุมัติ) — สามารถคลิกลิงก์ยืนยันในอีเมล หรือแจ้งผู้ดูแลระบบ (ADMIN) กดอนุมัติในหน้า Admin Center ได้ทันที',
    };
  }
  const created = await getTursoUser(verified.sub, db);
  return { user: created };
}

/* ==================== STUDENT STATE ==================== */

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
  m1ExamDateP6: '2027-03-20',
  pretestEnabled: true,
  pretestStartHour: 18,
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
      typeof d.m1ExamDateP6 === 'string' && d.m1ExamDateP6.length === 10
        ? d.m1ExamDateP6
        : DEFAULT_SYSTEM_SETTINGS.m1ExamDateP6,
    pretestEnabled: typeof d.pretestEnabled === 'boolean' ? d.pretestEnabled : true,
    pretestStartHour: typeof d.pretestStartHour === 'number' ? d.pretestStartHour : 18,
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
  const counts = { users: 0, adminsApplied: 0, studentStates: 0, examHistory: 0, systemConfig: 0, announcements: 0, skippedNewer: 0 };
  const now = nowIso();
  const iso = (v: unknown): string | null =>
    typeof v === 'string' && v ? v : null;

  for (const u of payload.users || []) {
    const uid = String(u.uid || u.id || '');
    if (!uid) continue;
    const existing = await getTursoUser(uid, db);
    const backupUpdated = iso(u.updatedAt) || '';
    if (existing && existing.updatedAt > backupUpdated && existing.role !== 'STUDENT') {
      counts.skippedNewer += 1;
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
    const uid = String(a.uid || a.id || '');
    if (!uid || (a.role !== 'ADMIN' && a.role !== 'SUPER_ADMIN')) continue;
    const res = await db.execute({
      sql: `UPDATE users SET role = ?, status = CASE WHEN ? = 'SUSPENDED' THEN 'SUSPENDED' ELSE status END,
              updated_at = ? WHERE uid = ?`,
      args: [String(a.role), String(a.status || 'ACTIVE'), now, uid],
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
    const uid = String(s.ownerUid || s.uid || s.id || '');
    if (!uid) continue;
    const backupUpdated = iso(s.updatedAt) || '';
    const existing = await db.execute({
      sql: 'SELECT updated_at, version FROM student_states WHERE uid = ?',
      args: [uid],
    });
    const existingUpdated = existing.rows[0] ? String(existing.rows[0].updated_at || '') : '';
    // Merge rule: keep whichever side is newer; equal/older backup never clobbers new data.
    if (existing.rows[0] && existingUpdated > backupUpdated) {
      counts.skippedNewer += 1;
      continue;
    }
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
    const uid = String(h.ownerUid || h.uid || '');
    if (!uid) continue;
    const sess = (h.sessionData && typeof h.sessionData === 'object' ? h.sessionData : h) as Record<string, unknown>;
    const withId = { ...sess, id: String(sess.id || h.id || ''), completedAt: sess.completedAt || h.completedAt };
    if (!byUid.has(uid)) byUid.set(uid, []);
    byUid.get(uid)!.push(withId);
  }
  for (const [uid, items] of byUid) {
    counts.examHistory += await insertHistoryItems(db, uid, items);
  }

  for (const c of payload.systemConfig || []) {
    const key = String(c.key || c.id || '');
    if (!key || key === 'bootstrap') continue;
    await db.execute({
      sql: `INSERT INTO system_config (key, value_json, updated_by_uid, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json,
              updated_by_uid = excluded.updated_by_uid, updated_at = excluded.updated_at`,
      args: [key, JSON.stringify(c.value ?? c), iso(c.updatedByUid), iso(c.updatedAt) || now],
    });
    counts.systemConfig += 1;
  }

  for (const a of payload.announcements || []) {
    const id = String(a.id || '');
    if (!id) continue;
    await db.execute({
      sql: `INSERT OR IGNORE INTO announcements (id, title, body, severity, active, created_by_uid, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        String(a.title || ''),
        String(a.body || ''),
        a.severity === 'urgent' || a.severity === 'warning' ? String(a.severity) : 'info',
        a.active === false ? 0 : 1,
        String(a.createdByUid || ''),
        iso(a.createdAt) || now,
        iso(a.updatedAt) || now,
      ],
    });
    counts.announcements += 1;
  }

  return counts;
}
