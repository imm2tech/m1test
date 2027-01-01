/**
 * Shared login rate-limit policy (server + client message formatting).
 *
 * Only real credential failures count: a wrong password (or unknown
 * account, which answers the same generic error). Session restore,
 * health checks, general API calls, server-busy 429s, curfew/suspended
 * blocks after a correct password, and empty-form submissions never
 * add to these buckets.
 *
 * Buckets are account+IP first, so two children in one house (or many
 * users behind the Cloudflare Pages proxy egress IP) never share a
 * counter across accounts. A much higher account-only guard still
 * slows distributed password guessing against one account.
 *
 * Bucket keys are versioned (v2): the old keys mixed in the shared
 * Pages-proxy IP and a client-side counter that counted every error,
 * so existing locks from that scheme are intentionally not carried
 * over. New failures count from zero under the corrected policy.
 */
export interface LoginRateLimitRule {
  limit: number;
  windowMs: number;
  lockMs: number;
}

/** Wrong passwords for one account from one IP: 10 in 10 min -> 2 min pause. */
export const LOGIN_PAIR_RULE: LoginRateLimitRule = {
  limit: 10,
  windowMs: 10 * 60_000,
  lockMs: 2 * 60_000,
};

/** Distributed-guessing guard for one account across IPs: 30 in 15 min -> 5 min pause. */
export const LOGIN_ACCOUNT_RULE: LoginRateLimitRule = {
  limit: 30,
  windowMs: 15 * 60_000,
  lockMs: 5 * 60_000,
};

export function normalizeLoginIdentifier(identifier: string): string {
  let clean = String(identifier || '').trim().toLowerCase();
  if (clean.startsWith('@') && !clean.slice(1).includes('@')) clean = clean.slice(1);
  return clean;
}

export function loginAccountKey(uid: string | null, identifier: string): string {
  return uid ? `uid:${uid}` : `id:${normalizeLoginIdentifier(identifier)}`;
}

export function buildLoginBuckets(ip: string, accountKey: string) {
  const cleanIp = String(ip || 'unknown').trim().slice(0, 64) || 'unknown';
  return [
    { bucket: `login:v2:pair:${cleanIp}:${accountKey}`, rule: LOGIN_PAIR_RULE },
    { bucket: `login:v2:account:${accountKey}`, rule: LOGIN_ACCOUNT_RULE },
  ];
}

/** True only for a real credential failure worth counting. */
export function isLoginCredentialFailureMessage(message: string): boolean {
  return /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง|รหัสตั้งค่าครั้งแรกไม่ถูกต้อง/.test(message);
}

/**
 * Correct password but blocked afterwards (suspended / hidden /
 * pending / expired temporary password / curfew). These must not
 * count as guessing and should clear earlier failure counters.
 */
export function isAuthenticatedButBlockedMessage(message: string): boolean {
  return /บัญชีนี้ถูกซ่อน|บัญชีนี้ถูกระงับ|อยู่ระหว่างรอผู้ดูแลระบบอนุมัติ|รหัสผ่านชั่วคราวหมดอายุ/.test(
    message
  );
}

export function formatRetryWaitTh(retryAfterSeconds: number): string {
  const secs = Math.max(1, Math.ceil(retryAfterSeconds));
  const minutes = Math.floor(secs / 60);
  const rem = secs % 60;
  if (minutes > 0 && rem > 0) return `${minutes} นาที ${rem} วินาที`;
  if (minutes > 0) return `${minutes} นาที`;
  return `${rem} วินาที`;
}

export function rateLimitedMessage(
  retryAfterSeconds: number,
  prefix = 'พยายามเข้าสู่ระบบผิดหลายครั้ง'
): string {
  return `${prefix} กรุณารออีก ${formatRetryWaitTh(retryAfterSeconds)}แล้วลองใหม่`;
}

/** Retry wait from a JSON body field or a Retry-After header (seconds or HTTP date). */
export function parseRetryAfterSeconds(
  body: Record<string, unknown> | null | undefined,
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  const fromBody = Number(body?.retryAfterSeconds ?? body?.retryAfterSec);
  if (Number.isFinite(fromBody) && fromBody > 0) return Math.ceil(fromBody);
  const header = String(headerValue || '').trim();
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs) && secs > 0) return Math.ceil(secs);
  const at = Date.parse(header);
  if (Number.isFinite(at) && at > nowMs) return Math.ceil((at - nowMs) / 1000);
  return null;
}

/**
 * Client-facing login error text. A 429 from a proxy may have no JSON
 * body at all; never surface a bare "HTTP 429" to a child.
 */
export function loginErrorMessage(
  status: number,
  bodyError: unknown,
  retryAfterSeconds: number | null
): string {
  if (typeof bodyError === 'string' && bodyError.trim()) return bodyError;
  if (status === 429) {
    return retryAfterSeconds
      ? rateLimitedMessage(retryAfterSeconds)
      : 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่';
  }
  return `HTTP ${status}`;
}

/** Caps-lock / keyboard-language tip is only for a wrong-password 401, never for 429. */
export function shouldShowPasswordTypingTip(tab: string, errorStatus: number | null): boolean {
  return tab === 'login' && errorStatus === 401;
}

/**
 * Generic authenticated-API error text. A 429 on sync/exam/etc. is NOT a
 * login failure and must never say "เข้าสู่ระบบบ่อยเกินไป" — that wording
 * is reserved for the login form (loginErrorMessage above).
 */
export function apiErrorMessage(
  status: number,
  bodyError: unknown,
  retryAfterSeconds: number | null
): string {
  if (typeof bodyError === 'string' && bodyError.trim()) return bodyError;
  if (status === 429) {
    return retryAfterSeconds
      ? `คำขอถี่เกินไปชั่วคราว กรุณารออีก ${formatRetryWaitTh(retryAfterSeconds)}แล้วลองใหม่`
      : 'คำขอถี่เกินไปชั่วคราว กรุณารอสักครู่แล้วลองใหม่';
  }
  if (status === 502 || status === 503 || status === 504) {
    return 'เซิร์ฟเวอร์ตอบสนองช้าชั่วคราว กรุณาลองใหม่อีกครั้ง';
  }
  return `HTTP ${status}`;
}

/** Sync failures worth an automatic spaced retry (never a 401/403). */
export function isRetryableSyncStatus(status: number | null | undefined): boolean {
  return status == null || [408, 425, 429, 500, 502, 503, 504].includes(status);
}

/** Backoff for the cloud-sync queue: 5s, 15s, 30s, 60s, then 120s. */
export function syncRetryDelayMs(
  attempt: number,
  retryAfterSeconds?: number | null
): number {
  const steps = [5_000, 15_000, 30_000, 60_000, 120_000];
  const base = steps[Math.min(Math.max(attempt, 0), steps.length - 1)];
  const hinted = retryAfterSeconds ? retryAfterSeconds * 1000 : 0;
  return Math.min(Math.max(base, hinted), 180_000);
}
