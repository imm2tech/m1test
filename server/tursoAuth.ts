import crypto from 'node:crypto';
import type { Client } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { getDeploymentOwnerEmail, isDeploymentOwnerEmail } from './ownerEmail.ts';
import { isPreviewMockEnabled } from './previewEnv.ts';
import {
  getTursoUser,
  isUsernameTaken,
  rowToUser,
  sanitizeUsername,
} from './tursoStore.ts';
import type { TursoAuthUser } from './tursoStore.ts';
import {
  generateOpaqueToken,
  hashPassword,
  normalizeEmail,
  sha256Hex,
  timingSafeStringEqual,
  validateEmail,
  validatePasswordForRole,
  validatePasswordStrength,
  validateUsername,
  verifyPassword,
} from './authCrypto.ts';

/**
 * Phase 3: own username/password auth on Turso. No Firebase.
 *
 * Session token is JWT-shaped (header.payload.signature, HMAC-SHA256) so the
 * existing governance / secure-exam / legacy routers, which route 3-part
 * tokens to resolveFirebaseBearerPrincipal(), keep working unchanged; that
 * resolver now verifies THIS token plus the auth_sessions row in Turso.
 * Sessions live in Turso, so deploys/restarts do not log anyone out.
 *
 * Signing secret: SESSION_SECRET, falling back to PRETEST_PASS_SECRET
 * (already set on Render). Set SESSION_SECRET to rotate independently.
 */

const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

let previewSessionSecret: string | null = null;

function sessionSecret(): string {
  const secret = (process.env.SESSION_SECRET || process.env.PRETEST_PASS_SECRET || '').trim();
  if (secret) return secret;
  // AI Studio Preview / local mock mode has no real secret and must
  // never be given one. Mint a random per-process secret so preview
  // sessions work; preview mode is impossible when Turso or Render
  // env is present (see previewEnv.ts), so this cannot weaken the
  // real site.
  if (isPreviewMockEnabled()) {
    previewSessionSecret ??= crypto.randomUUID();
    return previewSessionSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET (or PRETEST_PASS_SECRET) is not configured');
  }
  return 'dev-only-session-secret-change-me';
}

function nowIso(): string {
  return new Date().toISOString();
}

function b64url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function signToken(payload: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'SM1' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', sessionSecret())
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export interface SessionPayload {
  sid: string;
  uid: string;
  exp: number;
}

export function verifySessionTokenSignature(token: string): SessionPayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  let expected: string;
  try {
    expected = crypto
      .createHmac('sha256', sessionSecret())
      .update(`${header}.${body}`)
      .digest('base64url');
  } catch {
    return null;
  }
  if (!timingSafeStringEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.sid || !payload.uid || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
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
    // best-effort
  }
}

export interface SessionDeviceInfo { userAgent?: string; ipAddress?: string }

export async function createSession(
  uid: string,
  rememberMe: boolean,
  db: Client = getTursoClient(),
  device: SessionDeviceInfo = {}
): Promise<{ token: string; expiresAt: string }> {
  await ensureTursoSchema(db);
  const sid = `ses_${crypto.randomUUID()}`;
  const ttl = rememberMe ? SESSION_TTL_REMEMBER_MS : SESSION_TTL_MS;
  const expiresAtMs = Date.now() + ttl;
  const token = signToken({ sid, uid, exp: expiresAtMs });
  await db.execute({
    sql: `INSERT INTO auth_sessions (id, user_uid, token_hash, expires_at, revoked_at, created_at, last_seen_at, user_agent, ip_address)
          VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
    args: [sid, uid, sha256Hex(token), new Date(expiresAtMs).toISOString(), nowIso(), nowIso(), String(device.userAgent || '').slice(0, 300) || null, String(device.ipAddress || '').slice(0, 64) || null],
  });
  return { token, expiresAt: new Date(expiresAtMs).toISOString() };
}

/** Resolves a session token to the Turso user, or null. Checks signature + DB row. */
export async function resolveSessionUser(
  token: string,
  db: Client = getTursoClient(),
  device: SessionDeviceInfo = {}
): Promise<TursoAuthUser | null> {
  const payload = verifySessionTokenSignature(token);
  if (!payload) return null;
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT user_uid, token_hash, expires_at, revoked_at, last_seen_at, user_agent, ip_address FROM auth_sessions WHERE id = ?',
    args: [payload.sid],
  });
  const row = res.rows[0];
  if (!row || row.revoked_at) return null;
  if (String(row.user_uid) !== payload.uid) return null;
  if (!timingSafeStringEqual(String(row.token_hash || ''), sha256Hex(token))) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) return null;
  // Refresh last_seen_at at most every 60 seconds so presence in the
  // admin panel is truthful, and backfill device/IP for sessions created
  // before those columns existed (or when the device/IP changed) from the
  // current request, so admins do not have to wait for a fresh login.
  const lastSeenMs = row.last_seen_at ? new Date(String(row.last_seen_at)).getTime() : 0;
  const ua = String(device.userAgent || '').slice(0, 300);
  const ip = String(device.ipAddress || '').slice(0, 64);
  const needDevice = (ua && ua !== String(row.user_agent || '')) || (ip && ip !== String(row.ip_address || ''));
  if (Date.now() - lastSeenMs > 60_000 || needDevice) {
    void db.execute({
      sql: "UPDATE auth_sessions SET last_seen_at = ?, user_agent = COALESCE(NULLIF(?, ''), user_agent), ip_address = COALESCE(NULLIF(?, ''), ip_address) WHERE id = ?",
      args: [nowIso(), ua, ip, payload.sid],
    }).catch(() => undefined);
  }
  const sessionUser = await getTursoUser(payload.uid, db);
  if (
    sessionUser &&
    sessionUser.adminHidden &&
    sessionUser.role !== 'ADMIN' &&
    sessionUser.role !== 'SUPER_ADMIN'
  ) {
    return null;
  }
  return sessionUser;
}

export async function revokeSession(
  token: string,
  db: Client = getTursoClient()
): Promise<void> {
  const payload = verifySessionTokenSignature(token);
  if (!payload) return;
  await ensureTursoSchema(db);
  await db.execute({
    sql: 'UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
    args: [nowIso(), payload.sid],
  });
}

export async function revokeAllSessions(
  uid: string,
  db: Client = getTursoClient()
): Promise<void> {
  await ensureTursoSchema(db);
  await db.execute({
    sql: 'UPDATE auth_sessions SET revoked_at = ? WHERE user_uid = ? AND revoked_at IS NULL',
    args: [nowIso(), uid],
  });
}

async function findUserRowByIdentifier(identifier: string, db: Client) {
  let clean = String(identifier || '').trim().toLowerCase();
  if (!clean) return null;
  if (clean.startsWith('@') && !clean.slice(1).includes('@')) {
    clean = clean.slice(1);
  }
  const res = clean.includes('@')
    ? await db.execute({
        sql: 'SELECT * FROM users WHERE lower(email) = ? LIMIT 1',
        args: [normalizeEmail(clean)],
      })
    : await db.execute({
        sql: 'SELECT * FROM users WHERE lower(username) = ? LIMIT 1',
        args: [sanitizeUsername(clean, '')],
      });
  return res.rows[0] || null;
}

export interface LoginResult {
  token: string;
  expiresAt: string;
  user: TursoAuthUser;
}

// Precomputed dummy credential so unknown-user logins pay the same
// scrypt cost as wrong-password logins (no timing enumeration). The
// hash/salt pair is a throwaway value in the normal stored format,
// embedded so module load never runs scrypt.
const DUMMY_CREDENTIAL = {
  hash: '6f79c5b522bf79fd79d66fc98ce0d92ae128eba1a8a77bb9b88fd991d28f40a3dae878b3070e4a73f93c9149b11981af70a87ed30ac395121b68e133a46dd93f',
  salt: '5a68f5063741b3dd87a382648e6bde71',
};

/**
 * Resolves a login identifier (username or email) to the account id,
 * so rate limiting can key on the account itself instead of letting
 * username and email attempts count in separate buckets. Returns
 * null when no account matches.
 */
export async function resolveLoginAccountId(
  identifier: string,
  db: Client = getTursoClient()
): Promise<string | null> {
  await ensureTursoSchema(db);
  const row = await findUserRowByIdentifier(identifier, db);
  return row ? String(row.uid) : null;
}

export async function loginWithPassword(
  identifier: string,
  password: string,
  rememberMe: boolean,
  db: Client = getTursoClient(),
  device: SessionDeviceInfo = {}
): Promise<LoginResult> {
  await ensureTursoSchema(db);
  const row = await findUserRowByIdentifier(identifier, db);
  // Same generic error (and same scrypt cost) for unknown user / wrong password.
  if (!row) {
    await verifyPassword(String(password || ''), DUMMY_CREDENTIAL.hash, DUMMY_CREDENTIAL.salt);
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  const hash = typeof row.password_hash === 'string' ? row.password_hash : '';
  const salt = typeof row.password_salt === 'string' ? row.password_salt : '';
  if (!hash || !salt) {
    throw new Error(
      'บัญชีนี้ยังไม่ได้ตั้งรหัสผ่านในระบบใหม่ กรุณาให้ผู้ดูแลระบบตั้งรหัสผ่านให้ก่อน (เจ้าของระบบใช้รหัสตั้งค่าครั้งแรก)'
    );
  }
  if (!(await verifyPassword(String(password || ''), hash, salt))) {
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  if (
    Number(row.must_change_password || 0) === 1 &&
    typeof row.temporary_password_expires_at === 'string' &&
    row.temporary_password_expires_at &&
    new Date(row.temporary_password_expires_at).getTime() <= Date.now()
  ) {
    throw new Error('รหัสผ่านชั่วคราวหมดอายุแล้ว กรุณาติดต่อผู้ดูแลระบบเพื่อออกรหัสชั่วคราวหรือรหัสกู้คืนใหม่');
  }
  const user = rowToUser(row);
  if (user.adminHidden && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    throw new Error('บัญชีนี้ถูกซ่อนและปิดการเข้าใช้งานโดยผู้ดูแลระบบ ข้อมูลเดิมยังอยู่ครบ กรุณาติดต่อผู้ดูแลระบบ');
  }
  if (user.status === 'SUSPENDED') throw new Error('บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
  if (user.status !== 'ACTIVE') {
    throw new Error('บัญชีนี้อยู่ระหว่างรอผู้ดูแลระบบอนุมัติ');
  }
  const now = nowIso();
  await db.execute({
    sql: "UPDATE users SET last_login_at = ?, auth_provider = 'password', updated_at = ? WHERE uid = ?",
    args: [now, now, user.id],
  });
  const session = await createSession(user.id, rememberMe, db, device);
  await writeAudit(db, user.id, user.role, 'LOGIN', user.id, `Login as ${user.username}`);
  return { token: session.token, expiresAt: session.expiresAt, user: { ...user, lastLoginAt: now } };
}

export async function registerWithPassword(
  payload: {
    username: string;
    email: string;
    displayName: string;
    password: string;
    role: 'STUDENT' | 'PARENT';
    gradeLevel?: 'P4' | 'P5' | 'P6';
    parentalConsentAccepted: boolean;
  },
  db: Client = getTursoClient()
): Promise<{ user: TursoAuthUser; message: string }> {
  await ensureTursoSchema(db);
  if (payload.role && payload.role !== 'STUDENT' && payload.role !== 'PARENT') {
    throw new Error('ไม่สามารถสมัครเป็น ADMIN หรือ SUPER_ADMIN ด้วยตนเองได้ ต้องได้รับการอนุมัติจากผู้ดูแลระบบ');
  }
  const role = payload.role === 'PARENT' ? 'PARENT' : 'STUDENT';
  // Validate the raw username, not a sanitized version: sanitizing a
  // Thai-only or symbol-only name silently produced the shared fallback
  // "user_", which then collided for every such registrant and could
  // not be used with username lookup.
  const username = String(payload.username || '').trim().toLowerCase();
  const usernameError = validateUsername(username);
  if (usernameError) throw new Error(usernameError);
  if (username.startsWith('user_')) {
    throw new Error('ชื่อผู้ใช้ต้องไม่ขึ้นต้นด้วย user_ กรุณาเลือกชื่ออื่น');
  }
  const email = normalizeEmail(payload.email || '');
  const emailError = validateEmail(email);
  if (emailError) throw new Error(emailError);
  const passwordError = validatePasswordStrength(payload.password || '');
  if (passwordError) throw new Error(passwordError);
  if (role === 'STUDENT' && !payload.parentalConsentAccepted) {
    throw new Error('กรุณายืนยันความยินยอมจากผู้ปกครองก่อนสมัครบัญชีนักเรียน');
  }
  // One generic duplicate message for username AND email: telling the
  // caller which one collided lets anyone enumerate registered
  // usernames/emails one guess at a time.
  const duplicateError = () =>
    new Error(
      'สมัครบัญชีไม่สำเร็จ ชื่อผู้ใช้หรืออีเมลนี้อาจถูกใช้แล้วหรือข้อมูลไม่ถูกต้อง กรุณาตรวจสอบและลองใหม่อีกครั้ง'
    );
  if (await isUsernameTaken(username, null, db)) {
    throw duplicateError();
  }
  const emailTaken = await db.execute({
    sql: 'SELECT uid FROM users WHERE lower(email) = ? LIMIT 1',
    args: [email],
  });
  if (emailTaken.rows[0]) throw duplicateError();
  const uid = `usr_${crypto.randomUUID()}`;
  const displayName =
    String(payload.displayName || username).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80) ||
    username;
  if (role === 'STUDENT' && !['P4', 'P5', 'P6'].includes(String(payload.gradeLevel))) {
    throw new Error('กรุณาเลือกระดับชั้นเรียน (ป.4 / ป.5 / ป.6) ก่อนสมัครบัญชีนักเรียน');
  }
  const gradeLevel = ['P4', 'P5', 'P6'].includes(String(payload.gradeLevel))
    ? String(payload.gradeLevel)
    : 'P6';
  const gradeAcademicYear =
    role === 'STUDENT'
      ? (() => {
          const shifted = new Date(Date.now() + 7 * 60 * 60 * 1000);
          return shifted.getUTCMonth() + 1 >= 5
            ? shifted.getUTCFullYear()
            : shifted.getUTCFullYear() - 1;
        })()
      : null;
  const { hash, salt } = await hashPassword(payload.password);
  const now = nowIso();
  try {
    await db.execute({
    sql: `INSERT INTO users (uid, username, email, display_name, role, status, auth_provider,
            email_verified, parental_consent_at, grade_level, grade_academic_year, grade_locked,
            password_hash, password_salt, created_at, updated_at, last_login_at)
          VALUES (?, ?, ?, ?, ?, 'PENDING_APPROVAL', 'password', 0, ?, ?, ?, 1, ?, ?, ?, ?, NULL)`,
    args: [
      uid,
      username,
      email,
      displayName,
      role,
      payload.parentalConsentAccepted ? now : null,
      role === 'STUDENT' ? gradeLevel : null,
      gradeAcademicYear,
      hash,
      salt,
      now,
      now,
    ],
    });
  } catch (err) {
    if (/unique constraint/i.test(err instanceof Error ? err.message : '')) {
      throw duplicateError();
    }
    throw err;
  }
  await writeAudit(db, uid, role, 'REGISTER', uid, `Self-registered ${username} (${email}) pending approval`);
  const user = await getTursoUser(uid, db);
  if (!user) throw new Error('สมัครบัญชีไม่สำเร็จ');
  return { user, message: 'สมัครบัญชีสำเร็จ กรุณารอผู้ดูแลระบบอนุมัติก่อนเข้าสู่ระบบ' };
}

/** Verifies a user's current password without creating a session. */
export async function verifyUserPassword(
  uid: string,
  password: string,
  db: Client = getTursoClient()
): Promise<boolean> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT password_hash, password_salt FROM users WHERE uid = ?',
    args: [uid],
  });
  const hash = res.rows[0]?.password_hash;
  const salt = res.rows[0]?.password_salt;
  if (typeof hash !== 'string' || typeof salt !== 'string' || !hash || !salt) return false;
  return verifyPassword(String(password || ''), hash, salt);
}

/** Sets a user's password hash and revokes all their sessions. */
export async function setUserPassword(
  uid: string,
  newPassword: string,
  db: Client = getTursoClient(),
  options: { mustChangePassword?: boolean; temporaryExpiresAt?: string | null } = {}
): Promise<void> {
  await ensureTursoSchema(db);
  // Privileged accounts get the stricter policy (10+ chars, no common
  // passwords); students/parents keep the 6-character minimum. The
  // role is read from the account itself, never from the caller.
  const roleRow = await db.execute({
    sql: 'SELECT role FROM users WHERE uid = ?',
    args: [uid],
  });
  const targetRole = String(roleRow.rows[0]?.role || '');
  const passwordError = validatePasswordForRole(newPassword || '', targetRole);
  if (passwordError) throw new Error(passwordError);
  const { hash, salt } = await hashPassword(newPassword);
  const now = nowIso();
  await db.execute({
    sql: `UPDATE users SET password_hash = ?, password_salt = ?, auth_provider = 'password',
            must_change_password = ?, temporary_password_expires_at = ?, updated_at = ?
          WHERE uid = ?`,
    args: [
      hash,
      salt,
      options.mustChangePassword ? 1 : 0,
      options.mustChangePassword ? options.temporaryExpiresAt ?? null : null,
      now,
      uid,
    ],
  });
  // Any password change kills every existing session of THIS account
  // only; other accounts are untouched.
  await revokeAllSessions(uid, db);
}

export const TEMPORARY_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;
export const RECOVERY_CODE_TTL_MS = 30 * 60 * 1000;

const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCodeChars(length: number): string {
  const bytes = crypto.randomBytes(length);
  let raw = '';
  for (let i = 0; i < length; i++) raw += UNAMBIGUOUS_ALPHABET[bytes[i] % UNAMBIGUOUS_ALPHABET.length];
  return raw;
}

/** Kid-typable temporary password, e.g. K7MP-4QXN-9TBD (14 chars). */
export function generateTemporaryPassword(): string {
  const raw = randomCodeChars(12);
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeRecoveryCode(raw: string): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function recoveryCodeHash(uid: string, normalizedCode: string): string {
  // Bound to the account so a code issued for one user can never be
  // replayed against another username.
  return sha256Hex(`password-recovery:${uid}:${normalizedCode}`);
}

/**
 * Issues a one-time recovery code for an account. Only the hash is
 * stored; the plain code is returned once for the admin to hand over.
 * Issuing a new code invalidates every older unused code and revokes
 * the account's sessions, so a forgotten-password account cannot stay
 * signed in elsewhere while the code is outstanding.
 */
export async function issuePasswordRecoveryCode(
  uid: string,
  createdByUid: string,
  db: Client = getTursoClient()
): Promise<{ recoveryCode: string; expiresAt: string }> {
  await ensureTursoSchema(db);
  const raw = randomCodeChars(12);
  const recoveryCode = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  const now = nowIso();
  const expiresAt = new Date(Date.now() + RECOVERY_CODE_TTL_MS).toISOString();
  await db.execute({
    sql: 'UPDATE password_recovery_codes SET used_at = ? WHERE user_uid = ? AND used_at IS NULL',
    args: [now, uid],
  });
  await db.execute({
    sql: `INSERT INTO password_recovery_codes (code_hash, user_uid, created_by_uid, expires_at, used_at, created_at)
          VALUES (?, ?, ?, ?, NULL, ?)`,
    args: [recoveryCodeHash(uid, raw), uid, createdByUid, expiresAt, now],
  });
  await revokeAllSessions(uid, db);
  return { recoveryCode, expiresAt };
}

/**
 * Redeems an admin-issued recovery code and sets the user's own new
 * password. There is deliberately no way to start this without the
 * code: knowing a username alone resets nothing. Hidden/suspended
 * accounts may still set a new password, but no session is issued and
 * sign-in stays blocked until an admin shows/reactivates the account.
 */
export async function recoverPasswordWithCode(
  identifier: string,
  recoveryCode: string,
  newPassword: string,
  db: Client = getTursoClient()
): Promise<{ ok: true; message: string; canSignIn: boolean }> {
  await ensureTursoSchema(db);
  const generic = new Error('ชื่อผู้ใช้หรือรหัสกู้คืนไม่ถูกต้อง รหัสอาจหมดอายุหรือถูกใช้ไปแล้ว กรุณาติดต่อผู้ดูแลระบบ');
  const row = await findUserRowByIdentifier(identifier, db);
  const normalized = normalizeRecoveryCode(recoveryCode);
  if (!row || normalized.length !== 12) throw generic;
  const user = rowToUser(row);
  const passwordError = validatePasswordForRole(newPassword || '', user.role);
  if (passwordError) throw new Error(passwordError);
  const codeHash = recoveryCodeHash(user.id, normalized);
  const now = nowIso();
  // Atomically claim the code first so the same code cannot be spent
  // twice by parallel requests.
  const claimed = await db.execute({
    sql: `UPDATE password_recovery_codes SET used_at = ?
          WHERE code_hash = ? AND user_uid = ? AND used_at IS NULL AND expires_at > ?`,
    args: [now, codeHash, user.id, now],
  });
  if (Number(claimed.rowsAffected || 0) !== 1) throw generic;
  try {
    await setUserPassword(user.id, newPassword, db, { mustChangePassword: false });
  } catch (err) {
    // Give the code back if the password write itself failed.
    await db.execute({
      sql: 'UPDATE password_recovery_codes SET used_at = NULL WHERE code_hash = ? AND used_at = ?',
      args: [codeHash, now],
    }).catch(() => undefined);
    throw err;
  }
  await writeAudit(db, user.id, user.role, 'PASSWORD_RECOVERED_WITH_CODE', user.id, `Password reset with admin-issued recovery code for ${user.username}`);
  const canSignIn =
    user.status === 'ACTIVE' &&
    !(user.adminHidden && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN');
  return {
    ok: true,
    canSignIn,
    message: canSignIn
      ? 'ตั้งรหัสผ่านใหม่สำเร็จ กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่'
      : 'ตั้งรหัสผ่านใหม่สำเร็จ แต่บัญชียังถูกซ่อนหรือระงับอยู่ กรุณาติดต่อผู้ดูแลระบบเพื่อเปิดใช้งานก่อนเข้าสู่ระบบ',
  };
}

/**
 * One-time transition for the deployment owner, whose account predates own
 * passwords. Requires OWNER_SETUP_CODE env (set a random code on Render,
 * claim once, then remove the env var). Only works while the SUPER_ADMIN
 * account has no password yet; afterwards this endpoint is dead.
 */
export async function claimOwnerPassword(
  identifier: string,
  setupCode: string,
  newPassword: string,
  db: Client = getTursoClient()
): Promise<LoginResult> {
  await ensureTursoSchema(db);
  const expected = (process.env.OWNER_SETUP_CODE || '').trim();
  if (!expected || !getDeploymentOwnerEmail()) {
    // Closed unless BOTH the one-time setup code and the deployment
    // owner email are configured. There is no hard-coded owner
    // fallback any more.
    throw new Error('ยังไม่ได้ตั้งค่า OWNER_SETUP_CODE และ DEPLOYMENT_OWNER_EMAIL บนเซิร์ฟเวอร์ กรุณาตั้งค่าก่อนตั้งรหัสผ่านครั้งแรก');
  }
  if (!setupCode || !timingSafeStringEqual(String(setupCode).trim(), expected)) {
    throw new Error('รหัสตั้งค่าครั้งแรกไม่ถูกต้อง');
  }
  const row = await findUserRowByIdentifier(identifier, db);
  if (!row) throw new Error('ไม่พบบัญชีเจ้าของระบบ');
  const user = rowToUser(row);
  if (
    user.role !== 'SUPER_ADMIN' ||
    user.status !== 'ACTIVE' ||
    !isDeploymentOwnerEmail(user.email)
  ) {
    throw new Error('อนุญาตเฉพาะบัญชีเจ้าของระบบ (SUPER_ADMIN) เท่านั้น');
  }
  if (typeof row.password_hash === 'string' && row.password_hash) {
    throw new Error('บัญชีนี้ตั้งรหัสผ่านแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านเดิม');
  }
  await setUserPassword(user.id, newPassword, db);
  await writeAudit(db, user.id, user.role, 'OWNER_PASSWORD_CLAIMED', user.id, 'Owner set first own password');
  // Short session by default; remember-me is an explicit opt-in.
  return loginWithPassword(identifier, newPassword, false, db);
}

/**
 * One-time first-run SUPER_ADMIN provisioning for fresh/local databases
 * that have no active SUPER_ADMIN yet. Permanently locks itself via an
 * atomic system_config ('bootstrap') row once claimed. If ADMIN_BOOTSTRAP_SECRET
 * or OWNER_SETUP_CODE is configured in env, the caller must supply it.
 */
export async function bootstrapFirstSuperAdmin(
  payload: {
    username: string;
    email: string;
    displayName: string;
    password: string;
    bootstrapSecret?: string;
  },
  db: Client = getTursoClient(),
  device: SessionDeviceInfo = {}
): Promise<LoginResult> {
  await ensureTursoSchema(db);
  const expectedSecret = (
    process.env.INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET ||
    process.env.ADMIN_BOOTSTRAP_SECRET ||
    process.env.OWNER_SETUP_CODE ||
    ''
  ).trim();
  if (expectedSecret) {
    const provided = String(payload.bootstrapSecret || '').trim();
    if (!provided || !timingSafeStringEqual(provided, expectedSecret)) {
      throw new Error('รหัสตั้งค่าครั้งแรกไม่ถูกต้อง');
    }
  }

  const username = String(payload.username || '').trim().toLowerCase();
  const usernameError = validateUsername(username);
  if (usernameError) throw new Error(usernameError);
  if (username.startsWith('user_')) {
    throw new Error('ชื่อผู้ใช้ต้องไม่ขึ้นต้นด้วย user_ กรุณาเลือกชื่ออื่น');
  }
  const email = normalizeEmail(payload.email || '');
  const emailError = validateEmail(email);
  if (emailError) throw new Error(emailError);
  const passwordError = validatePasswordStrength(payload.password || '');
  if (passwordError) throw new Error(passwordError);

  const superCount = await db.execute(
    "SELECT COUNT(*) AS c FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'"
  );
  if (Number(superCount.rows[0]?.c || 0) > 0) {
    throw new Error('ตั้งค่า SUPER_ADMIN คนแรกเรียบร้อยแล้ว ไม่สามารถตั้งค่าซ้ำได้');
  }
  if (await isUsernameTaken(username, null, db)) {
    throw new Error('ชื่อผู้ใช้ (username) นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น');
  }
  const emailTaken = await db.execute({
    sql: 'SELECT uid FROM users WHERE lower(email) = ? LIMIT 1',
    args: [email],
  });
  if (emailTaken.rows[0]) {
    throw new Error('อีเมลนี้มีบัญชีอยู่แล้ว กรุณาใช้อีเมลอื่น');
  }

  const uid = `usr_${crypto.randomUUID()}`;
  const displayName =
    String(payload.displayName || username)
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 80) || username;
  const now = nowIso();

  // Atomically claim the one-time bootstrap lock so concurrent callers cannot race.
  const lockRes = await db.execute({
    sql: `INSERT OR IGNORE INTO system_config (key, value_json, updated_by_uid, updated_at)
          VALUES ('bootstrap', ?, ?, ?)`,
    args: [JSON.stringify({ initialized: true, superAdminUid: uid, lockedAt: now }), uid, now],
  });
  if (Number(lockRes.rowsAffected || 0) === 0) {
    throw new Error('ตั้งค่า SUPER_ADMIN คนแรกเรียบร้อยแล้ว ไม่สามารถตั้งค่าซ้ำได้');
  }

  const { hash, salt } = await hashPassword(payload.password);
  try {
    await db.execute({
      sql: `INSERT INTO users (uid, username, email, display_name, role, status, auth_provider,
              email_verified, parental_consent_at, grade_level, grade_academic_year, grade_locked,
              password_hash, password_salt, created_at, updated_at, last_login_at)
            VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', 'password', 1, NULL, NULL, NULL, 1, ?, ?, ?, ?, ?)`,
      args: [uid, username, email, displayName, hash, salt, now, now, now],
    });
  } catch (err) {
    await db.execute({
      sql: "DELETE FROM system_config WHERE key = 'bootstrap' AND updated_by_uid = ?",
      args: [uid],
    }).catch(() => undefined);
    if (/unique constraint/i.test(err instanceof Error ? err.message : '')) {
      throw new Error('ชื่อผู้ใช้ (username) นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น');
    }
    throw err;
  }

  const user = await getTursoUser(uid, db);
  if (!user) throw new Error('สร้างบัญชี SUPER_ADMIN ไม่สำเร็จ');
  const session = await createSession(user.id, true, db, device);
  await writeAudit(
    db,
    user.id,
    user.role,
    'BOOTSTRAP_SUPER_ADMIN',
    user.id,
    `Initial SUPER_ADMIN created (${user.username})`
  );
  return { token: session.token, expiresAt: session.expiresAt, user };
}

export async function userHasPassword(
  uid: string,
  db: Client = getTursoClient()
): Promise<boolean> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT password_hash FROM users WHERE uid = ?',
    args: [uid],
  });
  const hash = res.rows[0]?.password_hash;
  return typeof hash === 'string' && hash.length > 0;
}

export { generateOpaqueToken };

export interface AdminSessionRow {
  id: string; userId: string; username: string; displayName: string; role: string;
  ipAddress: string; userAgent: string; createdAt: string; lastSeenAt: string; expiresAt: string;
}

/** Real active sessions from Turso auth_sessions (not legacy cookie table). */
export async function adminListActiveSessions(db: Client = getTursoClient()): Promise<AdminSessionRow[]> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: `SELECT s.id, s.user_uid, s.created_at, s.last_seen_at, s.expires_at, s.user_agent, s.ip_address,
                 u.username, u.display_name, u.role
          FROM auth_sessions s JOIN users u ON u.uid = s.user_uid
          WHERE s.revoked_at IS NULL AND s.expires_at > ?
          ORDER BY s.last_seen_at DESC LIMIT 500`,
    args: [nowIso()],
  });
  return res.rows.map((r) => ({
    id: String(r.id), userId: String(r.user_uid),
    username: String(r.username || ''), displayName: String(r.display_name || r.username || ''),
    role: String(r.role || ''), ipAddress: String(r.ip_address || '-'),
    userAgent: String(r.user_agent || '-'), createdAt: String(r.created_at || ''),
    lastSeenAt: String(r.last_seen_at || r.created_at || ''), expiresAt: String(r.expires_at || ''),
  }));
}

/** Force sign-out one session or every session of a user. Returns revoked count. */
export async function adminRevokeSessions(
  target: { sessionId?: string; targetUserId?: string },
  db: Client = getTursoClient(),
  actor?: { id: string; role: string; currentSessionId?: string }
): Promise<number> {
  await ensureTursoSchema(db);
  if (actor) {
    if (target.sessionId && actor.currentSessionId && target.sessionId === actor.currentSessionId) {
      throw new Error('ไม่สามารถตัดเซสชันปัจจุบันที่คุณกำลังใช้งานอยู่ได้ กรุณาใช้ปุ่มออกจากระบบ');
    }
    if (target.targetUserId && target.targetUserId === actor.id) {
      throw new Error('ไม่สามารถบังคับออกจากระบบบัญชีของตนเองได้ กรุณาใช้ปุ่มออกจากระบบ');
    }
    if (actor.role !== 'SUPER_ADMIN') {
      const owner = target.sessionId
        ? await db.execute({
            sql: 'SELECT u.role AS role, u.uid AS uid FROM auth_sessions s JOIN users u ON u.uid = s.user_uid WHERE s.id = ?',
            args: [target.sessionId],
          })
        : await db.execute({
            sql: 'SELECT role, uid FROM users WHERE uid = ?',
            args: [target.targetUserId || ''],
          });
      const ownerRole = String(owner.rows[0]?.role || '');
      const ownerUid = String(owner.rows[0]?.uid || '');
      if (ownerUid && ownerUid !== actor.id && (ownerRole === 'ADMIN' || ownerRole === 'SUPER_ADMIN')) {
        throw new Error('เฉพาะ SUPER_ADMIN เท่านั้นที่บังคับออกจากระบบผู้ดูแลอื่นได้');
      }
    }
  }
  const before = target.sessionId
    ? await db.execute({ sql: 'SELECT COUNT(*) AS c FROM auth_sessions WHERE id = ? AND revoked_at IS NULL', args: [target.sessionId] })
    : await db.execute({ sql: 'SELECT COUNT(*) AS c FROM auth_sessions WHERE user_uid = ? AND revoked_at IS NULL', args: [target.targetUserId || ''] });
  const count = Number(before.rows[0]?.c || 0);
  if (count === 0) return 0;
  if (target.sessionId) {
    await db.execute({ sql: 'UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', args: [nowIso(), target.sessionId] });
  } else {
    await db.execute({ sql: 'UPDATE auth_sessions SET revoked_at = ? WHERE user_uid = ? AND revoked_at IS NULL', args: [nowIso(), target.targetUserId || ''] });
  }
  return count;
}
