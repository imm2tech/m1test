import type { User } from 'firebase/auth';

/** ส่วนเบาของ Google Workspace OAuth: scopes/inspection ไม่ดึง Firebase SDK */

// Minimum required OAuth scopes (strictly least-privilege, no full Drive access)
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

export type WorkspaceScope = (typeof WORKSPACE_SCOPES)[number];

export interface ScopeInspectionResult {
  inspectedAt: string;
  requestedScopes: WorkspaceScope[];
  grantedScopes: string[];
  missingScopes: WorkspaceScope[];
  hasDriveFile: boolean;
  hasSpreadsheets: boolean;
  allRequiredGranted: boolean;
  expiresInSec: number | null;
  tokenInfoReachable: boolean;
  error?: string;
}

export interface WorkspaceAuthSnapshot {
  authenticated: boolean;
  authorized: boolean;
  user: User | null;
  hasToken: boolean;
  scopeInspection: ScopeInspectionResult | null;
}

/** Redacts any accidental OAuth access token from error messages or logs. */
export function redactSensitiveTokens(text: string): string {
  return text
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');
}

/**
 * Inspects actually granted OAuth scopes for an access token via POST to Google tokeninfo.
 * Token is sent in POST body (never in URL query string) and never logged.
 */
export async function inspectAccessTokenScopes(token: string): Promise<ScopeInspectionResult> {
  const inspectedAt = new Date().toISOString();
  const requestedScopes: WorkspaceScope[] = [...WORKSPACE_SCOPES];

  try {
    const res = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ access_token: token }).toString(),
    });

    if (!res.ok) {
      return {
        inspectedAt,
        requestedScopes,
        grantedScopes: [],
        missingScopes: [...WORKSPACE_SCOPES],
        hasDriveFile: false,
        hasSpreadsheets: false,
        allRequiredGranted: false,
        expiresInSec: null,
        tokenInfoReachable: true,
        error: `Token inspection rejected (HTTP ${res.status})`,
      };
    }

    const data = (await res.json()) as { scope?: string; expires_in?: string | number };
    const grantedScopes = typeof data.scope === 'string'
      ? data.scope.split(/\s+/).map((s) => s.trim()).filter(Boolean)
      : [];

    const hasDriveFile =
      grantedScopes.includes('https://www.googleapis.com/auth/drive.file') ||
      grantedScopes.includes('https://www.googleapis.com/auth/drive');
    const hasSpreadsheets = grantedScopes.includes('https://www.googleapis.com/auth/spreadsheets');

    const missingScopes: WorkspaceScope[] = [];
    if (!hasDriveFile) missingScopes.push('https://www.googleapis.com/auth/drive.file');
    if (!hasSpreadsheets) missingScopes.push('https://www.googleapis.com/auth/spreadsheets');

    const expiresNum = Number(data.expires_in);
    return {
      inspectedAt,
      requestedScopes,
      grantedScopes,
      missingScopes,
      hasDriveFile,
      hasSpreadsheets,
      allRequiredGranted: missingScopes.length === 0,
      expiresInSec: Number.isFinite(expiresNum) ? expiresNum : null,
      tokenInfoReachable: true,
    };
  } catch (err) {
    return {
      inspectedAt,
      requestedScopes,
      grantedScopes: [],
      missingScopes: [...WORKSPACE_SCOPES],
      hasDriveFile: false,
      hasSpreadsheets: false,
      allRequiredGranted: false,
      expiresInSec: null,
      tokenInfoReachable: false,
      error: redactSensitiveTokens(err instanceof Error ? err.message : String(err)),
    };
  }
}

