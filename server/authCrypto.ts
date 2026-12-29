import crypto from 'node:crypto';

export const PASSWORD_MIN_LENGTH = 6;
export const ADMIN_PASSWORD_MIN_LENGTH = 10;

/**
 * Password hashing: async scrypt (never scryptSync on a request path —
 * one derivation blocks the event loop for tens of ms, so a handful of
 * concurrent logins used to stall every other request).
 *
 * Stored format is unchanged from the sync era: 16-byte random salt as
 * hex, scrypt(password, saltHex, 64) with Node's default cost
 * (N=16384, r=8, p=1), derived key as hex. Existing hashes verify as-is.
 *
 * Concurrency is bounded by a semaphore: scrypt runs on the libuv
 * threadpool (4 threads by default), so more than a few parallel
 * derivations only queue inside libuv where nothing can shed load.
 * At most SCRYPT_MAX_CONCURRENT run at once and SCRYPT_MAX_QUEUE wait;
 * beyond that the caller gets ScryptBusyError (HTTP 429) immediately
 * instead of an unbounded queue of hanging login requests.
 */
const SCRYPT_MAX_CONCURRENT = 4;
const SCRYPT_MAX_QUEUE = 32;

export class ScryptBusyError extends Error {
  readonly status = 429;
  readonly retryAfterSeconds = 2;
  constructor() {
    super('ระบบกำลังประมวลผลคำขอจำนวนมาก กรุณารอสักครู่แล้วลองใหม่');
    this.name = 'ScryptBusyError';
  }
}

let scryptRunning = 0;
const scryptWaiters: Array<() => void> = [];

async function acquireScryptSlot(): Promise<void> {
  if (scryptRunning < SCRYPT_MAX_CONCURRENT) {
    scryptRunning += 1;
    return;
  }
  if (scryptWaiters.length >= SCRYPT_MAX_QUEUE) {
    throw new ScryptBusyError();
  }
  await new Promise<void>((resolve) => scryptWaiters.push(resolve));
  // Slot ownership transfers from the releaser; scryptRunning is unchanged.
}

function releaseScryptSlot(): void {
  const next = scryptWaiters.shift();
  if (next) {
    next();
  } else {
    scryptRunning -= 1;
  }
}

/** Test/ops visibility into the scrypt semaphore. */
export function getScryptQueueStats(): { running: number; queued: number } {
  return { running: scryptRunning, queued: scryptWaiters.length };
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

async function deriveKey(password: string, salt: string): Promise<Buffer> {
  await acquireScryptSlot();
  try {
    return await scryptAsync(password, salt);
  } finally {
    releaseScryptSlot();
  }
}

export async function hashPassword(
  password: string
): Promise<{ hash: string; salt: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await deriveKey(password, salt);
  return { hash: derived.toString('hex'), salt };
}

export async function verifyPassword(
  password: string,
  hashHex: string,
  saltHex: string
): Promise<boolean> {
  if (!hashHex || !saltHex) return false;
  // Passwords are capped at 128 chars when set; a far longer candidate
  // can never match, so pay the usual scrypt cost on a fixed stand-in
  // instead of hashing an attacker-sized input.
  const oversized = password.length > 512;
  try {
    const derived = await deriveKey(
      oversized ? 'oversized-password-candidate' : password,
      saltHex
    );
    if (oversized) return false;
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch (err) {
    if (err instanceof ScryptBusyError) throw err;
    return false;
  }
}

export function generateOpaqueToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateInviteCode(): string {
  // 8-character unambiguous uppercase alphanumeric code (e.g., ABCD-2345)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function generateRecoveryKey(): string {
  // 16-character one-time backup recovery key (XXXX-XXXX-XXXX-XXXX)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  let raw = '';
  for (let i = 0; i < 16; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.trim().length === 0 || password.length < PASSWORD_MIN_LENGTH) {
    return `รหัสผ่านต้องมีความยาวอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
  }
  if (password.length > 128) {
    return 'รหัสผ่านต้องไม่เกิน 128 ตัวอักษร';
  }
  return null;
}

/**
 * Common-password denylist for ADMIN / SUPER_ADMIN accounts only.
 * Students/parents keep the friendly 6-character minimum; privileged
 * accounts must use at least 10 characters and not a password that
 * appears in every credential-stuffing list. Existing passwords are
 * never re-validated at login, so nobody is locked out by this rule.
 */
const COMMON_ADMIN_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'passw0rd', 'p@ssw0rd',
  '123456', '1234567', '12345678', '123456789', '1234567890',
  '123123123', '1111111111', '0000000000', 'qwerty', 'qwerty123',
  'qwertyuiop', 'abc123456', 'abcd1234', 'admin', 'admin123',
  'admin1234', 'administrator', 'letmein', 'letmein123', 'welcome',
  'welcome123', 'iloveyou', 'monkey123', 'dragon123', 'football',
  'baseball', 'sunshine', 'princess', 'superman', 'trustno1',
  'thailand', 'thailand123', 'bangkok', 'bangkok123', 'smartm1',
  'smartm1123', 'm1test', 'm1test123', 'exam1234', 'teacher123',
  'student123', 'school123', 'changeme', 'changeme123', 'secret123',
  'superadmin', 'superadmin123',
]);

export function validateAdminPasswordStrength(password: string): string | null {
  if (
    typeof password !== 'string' ||
    password.trim().length === 0 ||
    password.length < ADMIN_PASSWORD_MIN_LENGTH
  ) {
    return `รหัสผ่านผู้ดูแลระบบต้องมีความยาวอย่างน้อย ${ADMIN_PASSWORD_MIN_LENGTH} ตัวอักษร`;
  }
  if (password.length > 128) {
    return 'รหัสผ่านต้องไม่เกิน 128 ตัวอักษร';
  }
  const normalized = password.trim().toLowerCase();
  // Also catch trivial variants like "Password123!" / "admin2026".
  const stripped = normalized.replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
  if (
    COMMON_ADMIN_PASSWORDS.has(normalized) ||
    COMMON_ADMIN_PASSWORDS.has(stripped) ||
    /^(.)\1+$/.test(normalized) ||
    '0123456789'.includes(normalized) ||
    '9876543210'.includes(normalized)
  ) {
    return 'รหัสผ่านนี้เดาง่ายเกินไปสำหรับบัญชีผู้ดูแลระบบ กรุณาใช้รหัสที่คาดเดายากกว่านี้';
  }
  return null;
}

/** Picks the right password policy for an account role. */
export function validatePasswordForRole(password: string, role: string): string | null {
  return role === 'ADMIN' || role === 'SUPER_ADMIN'
    ? validateAdminPasswordStrength(password)
    : validatePasswordStrength(password);
}

export function validateUsername(username: string): string | null {
  const clean = normalizeUsername(username);
  if (!/^[a-z0-9._-]{3,32}$/.test(clean)) {
    return 'ชื่อผู้ใช้ต้องมี 3–32 ตัวอักษร (a-z, 0-9, ., _, -)';
  }
  return null;
}

export function validateEmail(email: string): string | null {
  const clean = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) || clean.length > 120) {
    return 'รูปแบบอีเมลไม่ถูกต้อง';
  }
  return null;
}

export function sanitizeText(value: unknown, maxLen: number = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}
