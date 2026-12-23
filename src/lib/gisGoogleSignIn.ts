/**
 * Direct Google Identity Services (GIS) OAuth helper for Firebase `signInWithCredential`.
 *
 * Why this exists:
 * Firebase's default `signInWithPopup` embeds a hidden cross-origin iframe to
 * `https://<project>.firebaseapp.com/__/auth/iframe` via `gapi.iframes` and waits on
 * a 5-second `iframe.ping()`. Inside nested iframes (such as AI Studio preview) or
 * browsers with strict storage partitioning / tracking protection (Safari ITP, Brave
 * Shields, Chrome Incognito), that hidden iframe handshake times out and throws
 * `auth/network-request-failed` even when internet & `identitytoolkit.googleapis.com`
 * are 100% reachable.
 *
 * Google Identity Services (`accounts.google.com/gsi/client`) opens a direct first-party
 * Google OAuth popup using the allowlisted JavaScript origin and returns an `access_token`
 * that exchanges cleanly via `signInWithCredential(auth, GoogleAuthProvider.credential(null, accessToken))`
 * with ZERO hidden cross-origin iframes.
 *
 * Security separation:
 * Strictly requests basic identity scopes ONLY (`openid email profile`).
 * NEVER requests Google Drive or Google Sheets scopes.
 */

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface GisErrorCallbackPayload {
  type?: 'popup_closed' | 'popup_failed_to_open' | 'unknown' | string;
  message?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GisOAuth2Api {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: string;
    callback: (response: GisTokenResponse) => void;
    error_callback?: (error: GisErrorCallbackPayload) => void;
  }) => GisTokenClient;
}

interface WindowWithGoogleGis extends Window {
  google?: {
    accounts?: {
      oauth2?: GisOAuth2Api;
    };
  };
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const BASIC_IDENTITY_SCOPES = 'openid email profile';

let gisLoadPromise: Promise<GisOAuth2Api> | null = null;

export class GisAuthError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'GisAuthError';
    this.code = code;
  }
}

export function isRunningInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    // Cross-origin access to window.top throws SecurityError when embedded in an iframe
    return true;
  }
}

export function getGoogleOAuth2Api(): GisOAuth2Api | null {
  if (typeof window === 'undefined') return null;
  const w = window as WindowWithGoogleGis;
  return w.google?.accounts?.oauth2 ?? null;
}

export function isGoogleIdentityReady(): boolean {
  return Boolean(getGoogleOAuth2Api()?.initTokenClient);
}

/**
 * Determines whether the current runtime environment benefits from Direct GIS Sign-In
 * by default (bypassing Firebase Auth's hidden `firebaseapp.com/__/auth/iframe`).
 */
export function shouldPreferDirectGisSignIn(oAuthClientId?: string): boolean {
  if (!oAuthClientId || !oAuthClientId.trim()) return false;
  if (typeof window === 'undefined') return false;
  if (isRunningInsideIframe()) return true;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app')
  );
}

export function loadGoogleIdentityScript(timeoutMs = 8000): Promise<GisOAuth2Api> {
  const existing = getGoogleOAuth2Api();
  if (existing?.initTokenClient) {
    return Promise.resolve(existing);
  }
  if (typeof document === 'undefined') {
    return Promise.reject(
      new GisAuthError('gis/unavailable', 'Google Identity Services requires a browser environment')
    );
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<GisOAuth2Api>((resolve, reject) => {
    let settled = false;
    const finishResolve = (api: GisOAuth2Api) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      resolve(api);
    };
    const finishReject = (err: GisAuthError) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      gisLoadPromise = null;
      reject(err);
    };

    const timer = window.setTimeout(() => {
      finishReject(
        new GisAuthError(
          'gis/script-timeout',
          'โหลดสคริปต์ Google Identity Services ไม่ทันเวลา (accounts.google.com)'
        )
      );
    }, timeoutMs);

    const poll = window.setInterval(() => {
      const api = getGoogleOAuth2Api();
      if (api?.initTokenClient) {
        finishResolve(api);
      }
    }, 100);

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src^="${GIS_SCRIPT_URL}"]`
    );
    if (existingScript) {
      existingScript.addEventListener(
        'load',
        () => {
          const api = getGoogleOAuth2Api();
          if (api?.initTokenClient) finishResolve(api);
        },
        { once: true }
      );
      existingScript.addEventListener(
        'error',
        () => {
          finishReject(
            new GisAuthError(
              'gis/script-blocked',
              'ไม่สามารถโหลดสคริปต์ accounts.google.com/gsi/client ได้ (อาจถูกบล็อกโดยส่วนขยายหรือเครือข่าย)'
            )
          );
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const api = getGoogleOAuth2Api();
      if (api?.initTokenClient) {
        finishResolve(api);
      }
    };
    script.onerror = () => {
      script.remove();
      finishReject(
        new GisAuthError(
          'gis/script-blocked',
          'ไม่สามารถโหลดสคริปต์ accounts.google.com/gsi/client ได้ (อาจถูกบล็อกโดยส่วนขยายหรือเครือข่าย)'
        )
      );
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function invokeTokenClient(api: GisOAuth2Api, clientId: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new GisAuthError(
          'auth/popup-closed-by-user',
          'หมดเวลารอหน้าต่างเข้าสู่ระบบ Google กรุณากดลองใหม่อีกครั้ง'
        )
      );
    }, 120_000);

    const doneResolve = (token: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(token);
    };

    const doneReject = (err: GisAuthError) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      reject(err);
    };

    try {
      const tokenClient = api.initTokenClient({
        client_id: clientId,
        scope: BASIC_IDENTITY_SCOPES,
        prompt: 'select_account',
        callback: (response) => {
          if (response.error) {
            if (
              response.error === 'access_denied' ||
              response.error === 'popup_closed_by_user'
            ) {
              doneReject(
                new GisAuthError(
                  'auth/popup-closed-by-user',
                  'ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว'
                )
              );
              return;
            }
            doneReject(
              new GisAuthError(
                `gis/${response.error}`,
                response.error_description || response.error
              )
            );
            return;
          }
          if (!response.access_token) {
            doneReject(
              new GisAuthError(
                'gis/no-token',
                'ไม่ได้รับโทเคนยืนยันตัวตนจาก Google กรุณาลองใหม่อีกครั้ง'
              )
            );
            return;
          }
          doneResolve(response.access_token);
        },
        error_callback: (err) => {
          if (err.type === 'popup_closed') {
            doneReject(
              new GisAuthError(
                'auth/popup-closed-by-user',
                'ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว'
              )
            );
            return;
          }
          if (err.type === 'popup_failed_to_open') {
            doneReject(
              new GisAuthError(
                'auth/popup-blocked',
                'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัปของ Google กรุณาอนุญาตป๊อปอัปสำหรับเว็บนี้แล้วลองใหม่อีกครั้ง'
              )
            );
            return;
          }
          doneReject(
            new GisAuthError(
              `gis/${err.type || 'unknown'}`,
              err.message || 'ไม่สามารถเปิดหน้าต่าง Google Sign-In ได้'
            )
          );
        },
      });

      // Must execute synchronously inside user click gesture when GIS is already loaded
      tokenClient.requestAccessToken({ prompt: 'select_account' });
    } catch (err) {
      doneReject(
        new GisAuthError(
          'gis/init-failed',
          err instanceof Error ? err.message : String(err)
        )
      );
    }
  });
}

/**
 * Requests a basic-identity Google OAuth access token directly via GIS.
 * Preserves the synchronous user click gesture when GIS is already preloaded.
 */
export function requestGoogleIdentityAccessToken(clientId: string): Promise<string> {
  const readyApi = getGoogleOAuth2Api();
  if (readyApi?.initTokenClient) {
    return invokeTokenClient(readyApi, clientId);
  }
  return loadGoogleIdentityScript().then((api) => invokeTokenClient(api, clientId));
}
