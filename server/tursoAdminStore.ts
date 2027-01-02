import crypto from 'node:crypto';
import type { Client, Row } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import {
  getStudentState,
  getSystemSettings,
  getTursoUser,
  isUsernameTaken,
  rowToUser,
  sanitizeUsername,
} from './tursoStore.ts';
import {
  DEFAULT_P6_M1_EXAM_DATE,
  DEFAULT_P6_M1_SPECIAL_EXAM_DATE,
  DEFAULT_P6_ONET_EXAM_DATE,
  normalizePretestVenues,
} from '../src/lib/gradePolicy.ts';
import type { TursoAuthUser, TursoRole, TursoStatus } from './tursoStore.ts';
import { hashPassword, validateEmail, validatePasswordForRole, validateUsername } from './authCrypto.ts';
import { isDeploymentOwnerEmail } from './ownerEmail.ts';
import {
  generateTemporaryPassword,
  issuePasswordRecoveryCode,
  revokeAllSessions,
  setUserPassword,
  TEMPORARY_PASSWORD_TTL_MS,
} from './tursoAuth.ts';

/**
 * Phase 2 admin domain logic on Turso.
 * Authorization is enforced here (actor comes from Turso users, resolved from
 * the verified Firebase token in tursoRoutes), mirroring the old Firestore
 * client rules: ADMIN manages STUDENT/PARENT, only SUPER_ADMIN changes roles,
 * nobody can demote/suspend themselves or the deployment owner, and the last
 * active SUPER_ADMIN cannot be removed.
 */

// Owner identity is env-only (see ownerEmail.ts). When the owner
// email env var is unset these comparisons match nobody, so no
// account gets owner protection/reservation by accident.
const isOwnerEmail = (email: string | null | undefined): boolean =>
  isDeploymentOwnerEmail(email);

function nowIso(): string {
  return new Date().toISOString();
}

function bangkokAcademicYear(now = new Date()): number {
  const shifted = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  return month >= 5 ? year : year - 1;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeId(raw: string, fallback = 'id'): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 180) || fallback;
}

export function isAdminRole(role: string | undefined): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

async function writeAudit(
  db: Client,
  actor: TursoAuthUser,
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
        actor.id,
        actor.role,
        eventType.slice(0, 64),
        targetId.slice(0, 128),
        detail.slice(0, 500),
        nowIso(),
      ],
    });
  } catch {
    // best-effort
  }
}

async function requireTarget(uid: string, db: Client): Promise<TursoAuthUser> {
  const target = await getTursoUser(uid, db);
  if (!target) throw new Error('ไม่พบบัญชีผู้ใช้');
  return target;
}

function assertCanManageTarget(actor: TursoAuthUser, target: TursoAuthUser): void {
  if (
    actor.role === 'ADMIN' &&
    actor.id !== target.id &&
    isAdminRole(target.role)
  ) {
    throw new Error('ADMIN จัดการได้เฉพาะบัญชี STUDENT และ PARENT เท่านั้น');
  }
}

/**
 * Hiding is a visibility/counter tool, not a way to sideline the main
 * admin: nobody may hide a SUPER_ADMIN or the deployment owner except
 * that account itself (self-hiding from student panels/counters stays
 * allowed, and un-hiding is always allowed so a mistaken hide can be
 * undone by any admin). Enforced here on the server, not just by
 * hiding the button. Pure/exported so tests can prove the rule.
 */
export function assertCanSetAdminHidden(
  actor: Pick<TursoAuthUser, 'id' | 'role'>,
  target: Pick<TursoAuthUser, 'id' | 'role' | 'email'>,
  hidden: boolean,
  targetIsOwner: boolean = isOwnerEmail(target.email)
): void {
  if (!hidden) return;
  if (actor.id === target.id) return;
  if (target.role === 'SUPER_ADMIN' || targetIsOwner) {
    throw new Error(
      'ไม่สามารถซ่อนบัญชีแอดมินหลักหรือเจ้าของระบบได้ (ซ่อนได้เฉพาะบัญชีของตนเองเท่านั้น)'
    );
  }
}

async function countActiveSuperAdmins(db: Client): Promise<number> {
  const res = await db.execute(
    "SELECT COUNT(*) AS c FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'"
  );
  return Number(res.rows[0]?.c || 0);
}

/* ==================== USERS ==================== */

export async function adminListUsers(db: Client = getTursoClient()) {
  await ensureTursoSchema(db);
  // Single query (was N+1 with LIMIT 200, which silently hid every user
  // beyond the newest 200 from Admin Center).
  const res = await db.execute('SELECT * FROM users ORDER BY created_at DESC LIMIT 2000');
  const users = res.rows.map((row) => rowToUser(row));
  users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { users };
}

export async function adminSetUserStatus(
  actor: TursoAuthUser,
  targetUid: string,
  status: TursoStatus,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (!['ACTIVE', 'SUSPENDED', 'PENDING_APPROVAL'].includes(status)) {
    throw new Error('สถานะบัญชีไม่ถูกต้อง');
  }
  const target = await requireTarget(targetUid, db);
  assertCanManageTarget(actor, target);
  if (status !== 'ACTIVE') {
    // Covers SUSPENDED and PENDING_APPROVAL alike: sending yourself or
    // the last active SUPER_ADMIN back to pending locks the whole
    // system out just as surely as suspending them.
    if (target.id === actor.id) throw new Error('ไม่สามารถระงับหรือส่งบัญชีตนเองกลับไปรออนุมัติได้');
    if (isOwnerEmail(target.email)) {
      throw new Error('ไม่สามารถระงับบัญชีเจ้าของระบบได้');
    }
    if (
      target.role === 'SUPER_ADMIN' &&
      target.status === 'ACTIVE' &&
      (await countActiveSuperAdmins(db)) <= 1
    ) {
      throw new Error('ไม่สามารถระงับ SUPER_ADMIN คนสุดท้ายของระบบได้');
    }
  }
  const now = nowIso();
  await db.execute({
    sql: 'UPDATE users SET status = ?, updated_at = ? WHERE uid = ?',
    args: [status, now, target.id],
  });
  if (status !== 'ACTIVE') {
    // UI promises immediate sign-out on suspend; actually revoke sessions
    // so a suspended account cannot keep using routes that only check
    // identity, and does not silently regain access on reactivation.
    await revokeAllSessions(target.id, db);
  }
  await writeAudit(
    db,
    actor,
    status === 'SUSPENDED'
      ? 'ADMIN_SUSPEND_USER'
      : target.status === 'PENDING_APPROVAL' && status === 'ACTIVE'
        ? 'ADMIN_APPROVE_USER'
        : 'ADMIN_ACTIVATE_USER',
    target.id,
    `Changed status of ${target.username} from ${target.status} to ${status}`
  );
  return { ok: true, user: { ...target, status, updatedAt: now } };
}

export async function adminSetUserAdminHidden(
  actor: TursoAuthUser,
  targetUid: string,
  hidden: boolean,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (typeof hidden !== 'boolean') throw new Error('ค่าซ่อน/แสดงบัญชีไม่ถูกต้อง');
  const target = await requireTarget(targetUid, db);
  // Any admin may toggle visibility of student/parent/test accounts and
  // of themselves: hiding never blocks an ADMIN/SUPER_ADMIN login, it
  // only removes the account from student panels/counters. For
  // non-admin accounts hiding also closes sign-in until shown again;
  // data is kept. A SUPER_ADMIN / the deployment owner can only be
  // hidden by themselves (see assertCanSetAdminHidden).
  assertCanSetAdminHidden(actor, target, hidden);
  const now = nowIso();
  await db.execute({
    sql: 'UPDATE users SET admin_hidden = ?, updated_at = ? WHERE uid = ?',
    args: [hidden ? 1 : 0, now, target.id],
  });
  if (hidden && !isAdminRole(target.role)) {
    await revokeAllSessions(target.id, db);
  }
  await writeAudit(
    db,
    actor,
    hidden ? 'ADMIN_HIDE_USER' : 'ADMIN_SHOW_USER',
    target.id,
    `${hidden ? 'Hid' : 'Showed'} account ${target.username} in admin panels`
  );
  return { ok: true, user: { ...target, adminHidden: hidden, updatedAt: now } };
}

export async function adminSetUserRole(
  actor: TursoAuthUser,
  targetUid: string,
  role: TursoRole,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สามารถเปลี่ยนแปลงบทบาทผู้ใช้ได้');
  }
  if (!['STUDENT', 'PARENT', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
    throw new Error('บทบาทผู้ใช้ไม่ถูกต้อง');
  }
  if (targetUid === actor.id) throw new Error('ไม่สามารถเปลี่ยนบทบาทบัญชีตนเองได้');
  const target = await requireTarget(targetUid, db);
  if (isOwnerEmail(target.email) && role !== 'SUPER_ADMIN') {
    throw new Error('ไม่สามารถลดบทบาทเจ้าของระบบได้');
  }
  if (
    target.role === 'SUPER_ADMIN' &&
    role !== 'SUPER_ADMIN' &&
    (await countActiveSuperAdmins(db)) <= 1
  ) {
    throw new Error('ไม่สามารถลดบทบาท SUPER_ADMIN คนสุดท้ายของระบบได้');
  }
  const now = nowIso();
  await db.execute({
    sql: 'UPDATE users SET role = ?, updated_at = ? WHERE uid = ?',
    args: [role, now, target.id],
  });
  await writeAudit(
    db,
    actor,
    'SUPER_ADMIN_CHANGE_ROLE',
    target.id,
    `Changed role of ${target.username} from ${target.role} to ${role}`
  );
  return { ok: true, user: { ...target, role, updatedAt: now } };
}

export async function adminSetUserGrade(
  actor: TursoAuthUser,
  targetUid: string,
  gradeLevel: 'P4' | 'P5' | 'P6',
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (!['P4', 'P5', 'P6'].includes(gradeLevel)) throw new Error('ระดับชั้นไม่ถูกต้อง');
  const target = await requireTarget(targetUid, db);
  assertCanManageTarget(actor, target);
  if (target.role !== 'STUDENT') throw new Error('ตั้งระดับชั้นได้สำหรับบัญชีนักเรียนเท่านั้น');
  const academicYear = bangkokAcademicYear();
  await db.execute({
    sql: `UPDATE users SET grade_level = ?, grade_academic_year = ?, grade_locked = 1,
            updated_at = ? WHERE uid = ?`,
    args: [gradeLevel, academicYear, nowIso(), target.id],
  });
  await writeAudit(
    db,
    actor,
    'ADMIN_SET_USER_GRADE',
    target.id,
    `Admin changed student grade to ${gradeLevel} (academicYear=${academicYear})`
  );
  return { ok: true, gradeLevel, gradeAcademicYear: academicYear };
}

export async function adminUpdateDisplayName(
  actor: TursoAuthUser,
  targetUid: string,
  displayName: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const cleanName = String(displayName || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (cleanName.length < 1 || cleanName.length > 80) {
    throw new Error('ชื่อแสดงผลต้องมีความยาว 1–80 ตัวอักษร');
  }
  const target = await requireTarget(targetUid, db);
  assertCanManageTarget(actor, target);
  const now = nowIso();
  await db.execute({
    sql: 'UPDATE users SET display_name = ?, updated_at = ? WHERE uid = ?',
    args: [cleanName, now, target.id],
  });
  await writeAudit(
    db,
    actor,
    'ADMIN_UPDATE_DISPLAY_NAME',
    target.id,
    `Updated displayName of ${target.username} to "${cleanName}"`
  );
  return { ok: true, user: { ...target, displayName: cleanName, updatedAt: now } };
}

export type AdminPasswordResetMode = 'temporary' | 'recovery-code';

export interface AdminPasswordResetResult {
  ok: true;
  mode: AdminPasswordResetMode;
  username: string;
  message: string;
  /** Shown to the admin exactly once; never stored or logged in plain text. */
  temporaryPassword?: string;
  recoveryCode?: string;
  expiresAt: string;
  /** Hidden/suspended/pending accounts can be reset but still cannot sign in. */
  canSignIn: boolean;
}

/**
 * Admin password reset for one account.
 * - temporary: sets a random (or admin-chosen) temporary password that
 *   expires in 24h and forces the user to choose their own password at
 *   first sign-in.
 * - recovery-code: issues a one-time code (30 minutes, hash-only in
 *   Turso) the user redeems on the forgot-password screen to set their
 *   own password. Knowing a username alone can never start a reset.
 * Either way only the target account's sessions are revoked.
 */
export async function adminResetUserPassword(
  actor: TursoAuthUser,
  targetUid: string,
  options: { mode?: string; newPassword?: string } = {},
  db: Client = getTursoClient()
): Promise<AdminPasswordResetResult> {
  await ensureTursoSchema(db);
  const target = await requireTarget(targetUid, db);
  assertCanManageTarget(actor, target);
  if (target.id === actor.id) {
    throw new Error('บัญชีของตนเองให้ใช้เมนูจัดการรหัสผ่านและกรอกรหัสผ่านเดิม ไม่ใช้การรีเซ็ตให้ผู้อื่น');
  }
  const mode: AdminPasswordResetMode = options.mode === 'recovery-code' ? 'recovery-code' : 'temporary';
  const canSignIn =
    target.status === 'ACTIVE' &&
    !(target.adminHidden && target.role !== 'ADMIN' && target.role !== 'SUPER_ADMIN');
  const blockedNote = canSignIn
    ? ''
    : ' บัญชียังถูกซ่อนหรือระงับอยู่ จึงยังเข้าสู่ระบบไม่ได้จนกว่าแอดมินจะแสดงหรือเปิดใช้งานบัญชี';
  if (mode === 'recovery-code') {
    const issued = await issuePasswordRecoveryCode(target.id, actor.id, db);
    await writeAudit(
      db,
      actor,
      'ADMIN_ISSUE_RECOVERY_CODE',
      target.id,
      `Issued one-time password recovery code for ${target.username} (expires ${issued.expiresAt})`
    );
    return {
      ok: true,
      mode,
      username: target.username,
      message: `ออกรหัสกู้คืนให้ ${target.username} สำเร็จ ใช้ได้ครั้งเดียวภายใน 30 นาที${blockedNote}`,
      recoveryCode: issued.recoveryCode,
      expiresAt: issued.expiresAt,
      canSignIn,
    };
  }
  const temporaryPassword = String(options.newPassword || '').trim() || generateTemporaryPassword();
  const passwordError = validatePasswordForRole(temporaryPassword, target.role);
  if (passwordError) throw new Error(passwordError);
  const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_TTL_MS).toISOString();
  await setUserPassword(target.id, temporaryPassword, db, {
    mustChangePassword: true,
    temporaryExpiresAt: expiresAt,
  });
  // A temporary password supersedes any outstanding recovery code.
  await db.execute({
    sql: 'UPDATE password_recovery_codes SET used_at = ? WHERE user_uid = ? AND used_at IS NULL',
    args: [nowIso(), target.id],
  }).catch(() => undefined);
  await writeAudit(
    db,
    actor,
    'ADMIN_RESET_PASSWORD_TEMPORARY',
    target.id,
    `Reset temporary password for ${target.username} (expires ${expiresAt}, must change at first sign-in)`
  );
  return {
    ok: true,
    mode,
    username: target.username,
    message: `รีเซ็ตรหัสผ่านชั่วคราวให้ ${target.username} สำเร็จ ใช้ได้ภายใน 24 ชั่วโมงและต้องเปลี่ยนรหัสเมื่อเข้าสู่ระบบครั้งแรก${blockedNote}`,
    temporaryPassword,
    expiresAt,
    canSignIn,
  };
}

/** Back-compat wrapper: old set-password callers now get a temporary
 *  password with forced change instead of a permanent admin-known one. */
export async function adminSetUserPassword(
  actor: TursoAuthUser,
  targetUid: string,
  newPassword: string,
  db: Client = getTursoClient()
) {
  const result = await adminResetUserPassword(actor, targetUid, { mode: 'temporary', newPassword }, db);
  return { ok: true, message: result.message, expiresAt: result.expiresAt, canSignIn: result.canSignIn };
}

export async function adminCreateUserRecord(
  actor: TursoAuthUser,
  payload: { uid?: string; email: string; username: string; displayName: string; role: string; gradeLevel?: string; password?: string },
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const role = String(payload.role || 'STUDENT');
  if (!['STUDENT', 'PARENT', 'ADMIN'].includes(role)) throw new Error('บทบาทผู้ใช้ไม่ถูกต้อง');
  if (role === 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สร้างบัญชี ADMIN ได้');
  }
  const uid = String(payload.uid || '').trim() || `usr_${crypto.randomUUID()}`;
  const email = String(payload.email || '').trim().toLowerCase();
  const emailError = validateEmail(email);
  if (emailError) throw new Error(emailError);
  const emailTaken = await db.execute({
    sql: 'SELECT uid FROM users WHERE lower(email) = ? LIMIT 1',
    args: [email],
  });
  if (emailTaken.rows[0]) throw new Error('อีเมลนี้มีบัญชีอยู่แล้ว กรุณาใช้อีเมลอื่น');
  const passwordError = validatePasswordForRole(payload.password || '', role);
  if (passwordError) throw new Error(passwordError);
  const { hash: passwordHash, salt: passwordSalt } = await hashPassword(payload.password as string);
  const username = String(payload.username || email.split('@')[0]).trim().toLowerCase();
  const usernameError = validateUsername(username);
  if (usernameError) throw new Error(usernameError);
  if (username.startsWith('user_')) throw new Error('ชื่อผู้ใช้ต้องไม่ขึ้นต้นด้วย user_ กรุณาเลือกชื่ออื่น');
  if (await isUsernameTaken(username, uid, db)) throw new Error('ชื่อผู้ใช้ (username) นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น');
  const displayName = String(payload.displayName || username).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80) || username;
  const gradeLevel = ['P4', 'P5', 'P6'].includes(String(payload.gradeLevel)) ? String(payload.gradeLevel) : 'P6';
  const now = nowIso();
  const existing = await getTursoUser(uid, db);
  if (existing) throw new Error('บัญชีนี้มีอยู่ในระบบแล้ว');
  await db.execute({
    sql: `INSERT INTO users (uid, username, email, display_name, role, status, auth_provider,
            email_verified, parental_consent_at, grade_level, grade_academic_year, grade_locked,
            password_hash, password_salt, created_at, updated_at, last_login_at)
          VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'password', 0, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    args: [uid, username, email, displayName, role, now,
      role === 'STUDENT' ? gradeLevel : null,
      role === 'STUDENT' ? bangkokAcademicYear() : null, passwordHash, passwordSalt, now, now, now],
  });
  await writeAudit(db, actor, 'ADMIN_CREATE_USER', uid, `Created ${role} account ${username} (${email})`);
  const user = await getTursoUser(uid, db);
  return { ok: true, user, message: `สร้างบัญชี ${username} สำเร็จ ใช้งานได้ทันที` };
}

/**
 * Permanent delete: removes the user row and everything keyed by uid in
 * Turso, freeing username/email for immediate reuse. Audit log is kept
 * (and records the deletion). SUPER_ADMIN can delete anyone except
 * themselves and the deployment owner; ADMIN only STUDENT/PARENT.
 */
export async function adminDeleteUser(
  actor: TursoAuthUser,
  targetUid: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่สามารถลบบัญชีถาวรได้');
  }
  const target = await requireTarget(targetUid, db);
  if (target.id === actor.id) throw new Error('ไม่สามารถลบบัญชีของตัวเองได้');
  if (isOwnerEmail(target.email)) {
    throw new Error('ไม่สามารถลบบัญชีเจ้าของระบบได้');
  }
  assertCanManageTarget(actor, target);
  if (target.role === 'SUPER_ADMIN') {
    const remaining = await countActiveSuperAdmins(db);
    if (target.status === 'ACTIVE' && remaining <= 1) {
      throw new Error('ไม่สามารถลบ SUPER_ADMIN คนสุดท้ายได้');
    }
  }
  // Remove the uid from homework target lists so pending-student counts
  // do not keep counting a permanently deleted student.
  try {
    const hwRows = await db.execute({
      sql: 'SELECT id, target_student_ids_json FROM daily_assignments WHERE target_student_ids_json LIKE ?',
      args: [`%${target.id}%`],
    });
    for (const row of hwRows.rows) {
      let ids: unknown = [];
      try { ids = JSON.parse(String(row.target_student_ids_json || '[]')); } catch { ids = []; }
      if (Array.isArray(ids) && ids.includes(target.id)) {
        await db.execute({
          sql: 'UPDATE daily_assignments SET target_student_ids_json = ? WHERE id = ?',
          args: [JSON.stringify(ids.filter((x) => x !== target.id)), String(row.id)],
        });
      }
    }
  } catch {
    // best-effort: core deletion below must still proceed
  }
  await db.batch(
    [
      { sql: 'DELETE FROM auth_sessions WHERE user_uid = ?', args: [target.id] },
      { sql: 'DELETE FROM password_recovery_codes WHERE user_uid = ?', args: [target.id] },
      { sql: 'DELETE FROM assignment_submissions WHERE student_id = ?', args: [target.id] },
      { sql: 'DELETE FROM exam_sessions WHERE owner_user_id = ?', args: [target.id] },
      { sql: 'DELETE FROM integrity_events WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM exam_history WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM student_states WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM funlab_progress WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM game_arena_profiles WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM game_arena_runs WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM venue_checklist WHERE uid = ?', args: [target.id] },
      { sql: 'DELETE FROM parent_links WHERE parent_uid = ? OR student_uid = ?', args: [target.id, target.id] },
      { sql: 'DELETE FROM parent_invites WHERE student_uid = ? OR created_by_uid = ?', args: [target.id, target.id] },
      { sql: 'UPDATE shared_questions SET created_by_uid = NULL WHERE created_by_uid = ?', args: [target.id] },
      { sql: 'DELETE FROM users WHERE uid = ?', args: [target.id] },
    ],
    'write'
  );
  await writeAudit(
    db,
    actor,
    'ADMIN_DELETE_USER',
    target.id,
    `Permanently deleted ${target.role} account ${target.username} (${target.email})`
  );
  return {
    ok: true,
    message: `ลบบัญชี ${target.username} ถาวรแล้ว ชื่อผู้ใช้และอีเมลนี้สร้างใหม่ได้ทันที`,
  };
}

export async function adminSetUsername(
  actor: TursoAuthUser,
  targetUid: string,
  usernameRaw: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const target = await requireTarget(targetUid, db);
  assertCanManageTarget(actor, target);
  const username = String(usernameRaw || '').trim().toLowerCase();
  if (validateUsername(username) || username.startsWith('user_')) {
    throw new Error('ชื่อผู้ใช้ต้องมี 3–32 ตัวอักษร ใช้ a-z 0-9 _ . - เท่านั้น และไม่ขึ้นต้นด้วย user_');
  }
  if (await isUsernameTaken(username, target.id, db)) {
    throw new Error('ชื่อผู้ใช้ (username) นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น');
  }
  const now = nowIso();
  await db.execute({ sql: 'UPDATE users SET username = ?, updated_at = ? WHERE uid = ?', args: [username, now, target.id] });
  await writeAudit(db, actor, 'ADMIN_SET_USERNAME', target.id, `Set username of ${target.email} to ${username}`);
  return { ok: true, user: { ...target, username, updatedAt: now } };
}

export async function adminSetUserEmail(
  actor: TursoAuthUser,
  targetUid: string,
  emailRaw: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const target = await requireTarget(targetUid, db);
  assertCanManageTarget(actor, target);
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  }
  if (isOwnerEmail(target.email) && !isOwnerEmail(email)) {
    throw new Error('ไม่สามารถเปลี่ยนอีเมลของบัญชีเจ้าของระบบได้');
  }
  if (isOwnerEmail(email) && !isOwnerEmail(target.email)) {
    throw new Error('อีเมลนี้สงวนไว้สำหรับบัญชีเจ้าของระบบ');
  }
  const dup = await db.execute({
    sql: 'SELECT uid FROM users WHERE lower(email) = ? AND uid <> ? LIMIT 1',
    args: [email, target.id],
  });
  if (dup.rows.length > 0) {
    throw new Error('อีเมลนี้ถูกใช้แล้ว กรุณาใช้อีเมลอื่น');
  }
  const now = nowIso();
  await db.execute({
    sql: 'UPDATE users SET email = ?, email_verified = 0, updated_at = ? WHERE uid = ?',
    args: [email, now, target.id],
  });
  await writeAudit(
    db,
    actor,
    'ADMIN_SET_EMAIL',
    target.id,
    `Set email of ${target.username} from ${target.email} to ${email}`
  );
  return { ok: true, user: { ...target, email, emailVerified: false, updatedAt: now } };
}

/* ==================== AUDIT / SECURITY ==================== */

function rowToAudit(row: Row) {
  return {
    id: String(row.id),
    timestamp: String(row.created_at || ''),
    actor_user_id: typeof row.actor_uid === 'string' ? row.actor_uid : null,
    actor_role: typeof row.actor_role === 'string' ? row.actor_role : null,
    event_type: String(row.event_type || 'EVENT'),
    target_id: typeof row.target_id === 'string' ? row.target_id : null,
    status: ['SUCCESS', 'FAILURE', 'BLOCKED'].includes(String(row.status))
      ? String(row.status)
      : 'SUCCESS',
    ip_address: 'Turso API Enforced',
    detail: String(row.detail || ''),
  };
}

export async function adminGetAuditLogs(db: Client = getTursoClient()) {
  await ensureTursoSchema(db);
  const res = await db.execute('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100');
  return { logs: res.rows.map(rowToAudit) };
}

function rowToParentLink(row: Row) {
  return {
    linkId: String(row.link_id),
    parentUid: String(row.parent_uid || ''),
    parentName: String(row.parent_name || 'ผู้ปกครอง'),
    parentEmail: String(row.parent_email || ''),
    studentUid: String(row.student_uid || ''),
    studentName: String(row.student_name || 'นักเรียน'),
    studentUsername: String(row.student_username || ''),
    status: row.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
    linkedAt: String(row.linked_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function adminListParentLinks(db: Client = getTursoClient()) {
  await ensureTursoSchema(db);
  const res = await db.execute(
    'SELECT * FROM parent_links ORDER BY linked_at DESC LIMIT 200'
  );
  return { links: res.rows.map(rowToParentLink) };
}

export async function adminSetParentLinkStatus(
  actor: TursoAuthUser,
  linkId: string,
  status: 'ACTIVE' | 'REVOKED',
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (status !== 'ACTIVE' && status !== 'REVOKED') throw new Error('สถานะการเชื่อมไม่ถูกต้อง');
  const safeId = sanitizeId(linkId, 'lnk');
  const res = await db.execute({
    sql: 'UPDATE parent_links SET status = ?, updated_at = ? WHERE link_id = ?',
    args: [status, nowIso(), safeId],
  });
  if (!Number(res.rowsAffected || 0)) throw new Error('ไม่พบรายการเชื่อมผู้ปกครอง');
  await writeAudit(
    db,
    actor,
    'ADMIN_UPDATE_PARENT_LINK',
    safeId,
    `Updated parent-student link ${safeId} status to ${status}`
  );
  return { ok: true };
}

/** One counting basis for the security summary: visible accounts are
 * the headline numbers, hidden/test accounts are reported separately
 * and never added into them (no double count, nothing deleted).
 * Pure/exported so tests can prove the split without a database. */
export function summarizeAdminSecurityUsers<
  T extends Pick<TursoAuthUser, 'id' | 'role' | 'status' | 'adminHidden'>,
>(
  users: T[],
  links: Array<{ parentUid: string; studentUid: string; status: string }>
) {
  const visible = users.filter((u) => !u.adminHidden);
  const hidden = users.filter((u) => u.adminHidden);
  const hiddenIds = new Set(hidden.map((u) => u.id));
  const countRoles = (list: T[]) =>
    (['SUPER_ADMIN', 'ADMIN', 'PARENT', 'STUDENT'] as TursoRole[]).map((role) => ({
      role,
      count: list.filter((u) => u.role === role).length,
    }));
  return {
    visibleUsers: visible,
    hiddenUsers: hidden,
    summary: {
      totalUsers: visible.length,
      hiddenUsers: hidden.length,
      totalUsersIncludingHidden: users.length,
      suspendedUsers: visible.filter((u) => u.status === 'SUSPENDED').length,
      activeSessions: visible.filter((u) => u.status === 'ACTIVE').length,
      // A link to a hidden/test account is not a live family link.
      activeLinks: links.filter(
        (l) =>
          l.status === 'ACTIVE' && !hiddenIds.has(l.parentUid) && !hiddenIds.has(l.studentUid)
      ).length,
      roleCounts: countRoles(visible),
      hiddenRoleCounts: countRoles(hidden),
    },
  };
}

export async function adminGetSecuritySummary(db: Client = getTursoClient()) {
  await ensureTursoSchema(db);
  const [{ users }, { logs }, { links }] = await Promise.all([
    adminListUsers(db),
    adminGetAuditLogs(db),
    adminListParentLinks(db),
  ]);
  const states = await db.execute(
    'SELECT uid, legacy_claimed_at, updated_at FROM student_states ORDER BY updated_at DESC LIMIT 200'
  );
  const { visibleUsers, summary } = summarizeAdminSecurityUsers(users, links);
  const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
  const blockedEvents24h = logs.filter(
    (l) => l.status === 'BLOCKED' && new Date(l.timestamp).getTime() >= cutoff24h
  ).length;
  return {
    summary: {
      ...summary,
      blockedEvents24h,
    },
    cloudSyncMetadata: {
      // Hidden/test accounts stay out of the exported directory too;
      // only their count travels, in summary.hiddenUsers.
      usersDirectory: visibleUsers.map((u) => ({
        userId: u.id,
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        status: u.status,
        authProvider: u.authProvider,
        emailVerified: u.emailVerified,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
      })),
      linksDirectory: links.map((l) => ({
        id: l.linkId,
        parent_id: l.parentUid,
        student_id: l.studentUid,
        status: l.status,
        linked_at: l.linkedAt,
        revoked_at: l.status === 'REVOKED' ? l.updatedAt : null,
      })),
      studentRecordsIndex: states.rows.map((r) => ({
        owner_user_id: String(r.uid),
        legacy_claimed_at:
          typeof r.legacy_claimed_at === 'string' ? r.legacy_claimed_at : null,
        updated_at: String(r.updated_at || ''),
      })),
      recentAuditForCloud: logs.slice(0, 100).map((l) => ({
        id: l.id,
        timestamp: l.timestamp,
        actor_user_id: l.actor_user_id,
        actor_role: l.actor_role,
        event_type: l.event_type,
        status: l.status,
        detail: l.detail,
      })),
    },
  };
}

export async function adminGetStudentInsight(
  targetUid: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const user = await requireTarget(targetUid, db);
  const state = await getStudentState(user.id, 50, db);
  const linksRes = await db.execute({
    sql: 'SELECT * FROM parent_links WHERE student_uid = ? ORDER BY linked_at DESC LIMIT 20',
    args: [user.id],
  });
  const history = (state.history || []) as Array<Record<string, unknown>>;
  const wrongBook = (state.wrongBook || {}) as Record<string, { mastered?: boolean }>;
  const wrongEntries = Object.values(wrongBook);
  const totalExams = history.length;
  const avgAccuracy =
    totalExams > 0
      ? Math.round(
          history.reduce((sum, h) => sum + (Number(h.accuracy) || 0), 0) / totalExams
        )
      : 0;
  const subjectStats = new Map<string, { scoreSum: number; totalSum: number }>();
  for (const h of history) {
    const subject = String(h.subjectFilter || '');
    if (!subject || subject === 'all') continue;
    const prev = subjectStats.get(subject) ?? { scoreSum: 0, totalSum: 0 };
    prev.scoreSum += Number(h.score) || 0;
    prev.totalSum += Number(h.totalQuestions) || 0;
    subjectStats.set(subject, prev);
  }
  const weakSubjects = Array.from(subjectStats.entries())
    .filter(([, v]) => v.totalSum > 0)
    .map(([subject, v]) => ({
      subject,
      accuracy: Math.round((v.scoreSum / v.totalSum) * 100),
      answered: v.totalSum,
    }))
    .sort((a, b) => a.accuracy - b.accuracy);
  const dailyPretest = (state.dailyPretest || {}) as Record<string, unknown>;
  return {
    user,
    profile: {
      name: user.displayName,
      grade: 'ป.6',
      targetSchool: 'โรงเรียนเป้าหมาย ม.1',
      dailyGoalQuestions: 20,
      parentPin: '',
      ...((state.profile as Record<string, unknown>) || {}),
    },
    history,
    activeSessionsCount: Array.isArray(state.activeSessions) ? state.activeSessions.length : 0,
    wrongBookCount: wrongEntries.length,
    unmasteredWrongCount: wrongEntries.filter((w) => !w.mastered).length,
    dailyStreak: Number(dailyPretest.currentStreak) || 0,
    avgAccuracy,
    totalExams,
    weakSubjects,
    linkedParents: linksRes.rows.map(rowToParentLink),
  };
}

/* ==================== SHARED QUESTIONS ==================== */

export async function listSharedQuestions(
  includePending: boolean,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const res = includePending
    ? await db.execute(
        'SELECT question_json, review_status FROM shared_questions ORDER BY updated_at DESC LIMIT 300'
      )
    : await db.execute(
        `SELECT question_json, review_status FROM shared_questions
         WHERE review_status = 'approved' ORDER BY updated_at DESC LIMIT 200`
      );
  const approved: unknown[] = [];
  const pending: unknown[] = [];
  for (const row of res.rows) {
    const q = parseJson<Record<string, unknown> | null>(row.question_json, null);
    if (!q) continue;
    if (row.review_status === 'approved') approved.push(q);
    else if (row.review_status === 'pending_review') pending.push(q);
  }
  return { approved, pending };
}

export async function queueSharedQuestions(
  actor: TursoAuthUser,
  questions: unknown[],
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const sliced = (Array.isArray(questions) ? questions : []).slice(0, 100);
  const now = nowIso();
  let queued = 0;
  for (const item of sliced) {
    if (!item || typeof item !== 'object') continue;
    const q = item as Record<string, unknown>;
    const safeId = sanitizeId(String(q.id || ''), 'q');
    await db.execute({
      sql: `INSERT INTO shared_questions
              (id, code, review_status, subject, difficulty, question_json,
               created_by_uid, created_at, updated_at)
            VALUES (?, ?, 'pending_review', ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              code = excluded.code, review_status = 'pending_review',
              subject = excluded.subject, difficulty = excluded.difficulty,
              question_json = excluded.question_json, updated_at = excluded.updated_at`,
      args: [
        safeId,
        String(q.code || safeId).slice(0, 64),
        String(q.subject || 'math').slice(0, 32),
        String(q.difficulty || 'NORMAL').slice(0, 32),
        JSON.stringify({ ...q, id: safeId, reviewStatus: 'pending_review' }),
        actor.id,
        now,
        now,
      ],
    });
    queued += 1;
  }
  if (queued) {
    await writeAudit(db, actor, 'ADMIN_QUEUE_QUESTIONS', actor.id, `Queued ${queued} shared questions`);
  }
  return { ok: true, queued };
}

export async function approveSharedQuestion(
  actor: TursoAuthUser,
  questionId: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const safeId = sanitizeId(questionId, 'q');
  const res = await db.execute({
    sql: 'SELECT question_json FROM shared_questions WHERE id = ?',
    args: [safeId],
  });
  if (!res.rows[0]) throw new Error('ไม่พบข้อสอบในคิวตรวจ');
  const existing = parseJson<Record<string, unknown>>(res.rows[0].question_json, {});
  const approved = { ...existing, id: safeId, active: true, reviewStatus: 'approved' };
  await db.execute({
    sql: `UPDATE shared_questions SET review_status = 'approved', approved_by_uid = ?,
            question_json = ?, updated_at = ? WHERE id = ?`,
    args: [actor.id, JSON.stringify(approved), nowIso(), safeId],
  });
  await writeAudit(db, actor, 'ADMIN_APPROVE_QUESTION', safeId, `Approved shared question ${safeId}`);
  return { ok: true, question: approved };
}

export async function rejectSharedQuestion(
  actor: TursoAuthUser,
  questionId: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const safeId = sanitizeId(questionId, 'q');
  const res = await db.execute({
    sql: 'DELETE FROM shared_questions WHERE id = ?',
    args: [safeId],
  });
  if (!Number(res.rowsAffected || 0)) throw new Error('ไม่พบข้อสอบในคิวตรวจ');
  await writeAudit(db, actor, 'ADMIN_REJECT_QUESTION', safeId, `Rejected shared question ${safeId}`);
  return { ok: true };
}

/* ==================== SETTINGS / ANNOUNCEMENTS (write) ==================== */

export async function saveSystemSettings(
  actor: TursoAuthUser,
  settings: Record<string, unknown>,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  // รวมกับค่าเดิมเสมอ บันทึกสนาม pretest ต้องไม่ล้างวันสอบ/นโยบายอื่น และกลับกัน
  const current = await getSystemSettings(db);
  const pickDate = (raw: unknown, fallback: string) => {
    const v = String(raw || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(v) && v !== '2027-03-20' ? v : fallback;
  };
  const payload: Record<string, unknown> = {
    m1ExamDateP6: pickDate(settings.m1ExamDateP6, current.m1ExamDateP6 || DEFAULT_P6_M1_EXAM_DATE),
    m1SpecialExamDateP6: pickDate(
      settings.m1SpecialExamDateP6,
      current.m1SpecialExamDateP6 || DEFAULT_P6_M1_SPECIAL_EXAM_DATE
    ),
    onetExamDateP6: pickDate(settings.onetExamDateP6, current.onetExamDateP6 || DEFAULT_P6_ONET_EXAM_DATE),
    pretestVenues:
      settings.pretestVenues !== undefined
        ? normalizePretestVenues(settings.pretestVenues)
        : current.pretestVenues,
    // บันทึกครั้งแรกถือว่าแอดมินรับทราบสนามค่าเริ่มต้นแล้ว ลบสนามค่าเริ่มต้นทิ้งได้ถาวร
    pretestVenuesSeeded: true,
    pretestEnabled:
      settings.pretestEnabled !== undefined ? Boolean(settings.pretestEnabled) : current.pretestEnabled,
    pretestStartHour: clampInt(settings.pretestStartHour, 0, 23, current.pretestStartHour ?? 5),
    pretestPassScore: clampInt(settings.pretestPassScore, 1, 20, current.pretestPassScore ?? 14),
    curfewEnabled:
      settings.curfewEnabled !== undefined ? Boolean(settings.curfewEnabled) : current.curfewEnabled,
    curfewStartHour: clampInt(settings.curfewStartHour, 12, 23, current.curfewStartHour ?? 20),
  };
  if (settings.enabledGameModes && typeof settings.enabledGameModes === 'object') {
    payload.enabledGameModes = settings.enabledGameModes;
  }
  if (settings.antiGuessingPolicy && typeof settings.antiGuessingPolicy === 'object') {
    payload.antiGuessingPolicy = settings.antiGuessingPolicy;
  }
  const now = nowIso();
  await db.execute({
    sql: `INSERT INTO system_config (key, value_json, updated_by_uid, updated_at)
          VALUES ('settings', ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json,
            updated_by_uid = excluded.updated_by_uid, updated_at = excluded.updated_at`,
    args: [JSON.stringify(payload), actor.id, now],
  });
  await writeAudit(db, actor, 'ADMIN_SAVE_SYSTEM_SETTINGS', 'settings', 'Updated system settings');
  return { ...payload, updatedByUid: actor.id, updatedAt: now };
}

export async function saveAnnouncement(
  actor: TursoAuthUser,
  payload: { id?: string; title: string; body: string; severity: string; active: boolean },
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const id = sanitizeId(
    payload.id || `ann_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    'ann'
  );
  const title = String(payload.title || '').trim().slice(0, 140);
  const body = String(payload.body || '').trim().slice(0, 1000);
  const severity =
    payload.severity === 'urgent' || payload.severity === 'warning'
      ? payload.severity
      : 'info';
  const active = payload.active ? 1 : 0;
  const now = nowIso();
  const existing = await db.execute({
    sql: 'SELECT created_at, created_by_uid FROM announcements WHERE id = ?',
    args: [id],
  });
  const createdAt = existing.rows[0] ? String(existing.rows[0].created_at || now) : now;
  const createdByUid = existing.rows[0]
    ? String(existing.rows[0].created_by_uid || actor.id)
    : actor.id;
  await db.execute({
    sql: `INSERT INTO announcements (id, title, body, severity, active, created_by_uid, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body,
            severity = excluded.severity, active = excluded.active,
            updated_at = excluded.updated_at`,
    args: [id, title, body, severity, active, createdByUid, createdAt, now],
  });
  await writeAudit(db, actor, 'ADMIN_SAVE_ANNOUNCEMENT', id, `Saved announcement "${title}"`);
  return {
    id,
    title,
    body,
    severity,
    active: Boolean(active),
    createdByUid,
    createdAt,
    updatedAt: now,
  };
}

export async function deleteAnnouncement(
  actor: TursoAuthUser,
  id: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const safeId = sanitizeId(id, 'ann');
  const res = await db.execute({
    sql: 'DELETE FROM announcements WHERE id = ?',
    args: [safeId],
  });
  if (!Number(res.rowsAffected || 0)) throw new Error('ไม่พบประกาศ');
  await writeAudit(db, actor, 'ADMIN_DELETE_ANNOUNCEMENT', safeId, `Deleted announcement ${safeId}`);
  return { ok: true };
}
