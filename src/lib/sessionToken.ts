/**
 * Phase 3 own-auth session token storage.
 * Remember-me: localStorage. Session-only: sessionStorage.
 * The server also sets an HttpOnly cookie; the Bearer token is what the
 * API clients send explicitly.
 */

const KEY = 'smart_m1_session_token_v1';
const EXP_KEY = 'smart_m1_session_expires_v1';

export function getSessionToken(): string | null {
  try {
    return localStorage.getItem(KEY) || sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function getSessionExpiresAt(): string | null {
  try {
    return localStorage.getItem(EXP_KEY) || sessionStorage.getItem(EXP_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string, expiresAt: string, rememberMe: boolean): void {
  try {
    const store = rememberMe ? localStorage : sessionStorage;
    const other = rememberMe ? sessionStorage : localStorage;
    other.removeItem(KEY);
    other.removeItem(EXP_KEY);
    store.setItem(KEY, token);
    store.setItem(EXP_KEY, expiresAt);
  } catch {
    // storage unavailable; HttpOnly cookie still carries the session
  }
}

export function clearSessionToken(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(EXP_KEY);
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(EXP_KEY);
  } catch {
    // ignore
  }
}

export function authHeaders(): Record<string, string> {
  const token = getSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
