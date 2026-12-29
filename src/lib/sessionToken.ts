/**
 * Session token handling: HttpOnly cookie first, memory only in JS.
 *
 * The server sets the real session in an HttpOnly cookie
 * (smart_m1_sid) and every API client sends credentials:'include',
 * so the cookie alone authenticates REST, SSE and the multiplayer
 * WebSocket (same-origin upgrade carries cookies). The token returned
 * in the login JSON is kept ONLY in module memory for the current
 * page load — never in localStorage/sessionStorage, where any XSS
 * could read and exfiltrate a 30-day credential. After a reload the
 * memory copy is gone and the cookie carries the session;
 * hasActiveSession() remembers that the server confirmed a cookie
 * session so "am I logged in?" checks keep working.
 *
 * Legacy tokens persisted by older builds are purged on load.
 */

const LEGACY_KEY = 'smart_m1_session_token_v1';
const LEGACY_EXP_KEY = 'smart_m1_session_expires_v1';

let memoryToken: string | null = null;
let memoryExpiresAt: string | null = null;
let cookieSessionConfirmed = false;

function purgeLegacyStoredToken(): void {
  try {
    localStorage.removeItem(LEGACY_KEY);
    localStorage.removeItem(LEGACY_EXP_KEY);
    sessionStorage.removeItem(LEGACY_KEY);
    sessionStorage.removeItem(LEGACY_EXP_KEY);
  } catch {
    // storage unavailable; nothing persisted to purge
  }
}

purgeLegacyStoredToken();

export function getSessionToken(): string | null {
  return memoryToken;
}

export function getSessionExpiresAt(): string | null {
  return memoryExpiresAt;
}

/** True when this page load holds a token or the server confirmed
 *  the HttpOnly cookie session (e.g. after a reload). */
export function hasActiveSession(): boolean {
  return Boolean(memoryToken) || cookieSessionConfirmed;
}

/** Records that the server accepted the cookie session. */
export function markCookieSessionActive(expiresAt?: string | null): void {
  cookieSessionConfirmed = true;
  if (expiresAt) memoryExpiresAt = expiresAt;
  purgeLegacyStoredToken();
}

export function setSessionToken(
  token: string,
  expiresAt: string,
  _rememberMe?: boolean
): void {
  // Memory only, regardless of remember-me: persistence is the
  // HttpOnly cookie's job (30-day cookie vs browser-session cookie
  // is decided server-side).
  memoryToken = token || null;
  memoryExpiresAt = expiresAt || null;
  cookieSessionConfirmed = Boolean(token);
  purgeLegacyStoredToken();
}

export function clearSessionToken(): void {
  memoryToken = null;
  memoryExpiresAt = null;
  cookieSessionConfirmed = false;
  purgeLegacyStoredToken();
}

export function authHeaders(): Record<string, string> {
  return memoryToken ? { Authorization: `Bearer ${memoryToken}` } : {};
}
