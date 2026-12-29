import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  WORKSPACE_SCOPES,
  inspectAccessTokenScopes,
  redactSensitiveTokens,
} from './googleWorkspaceScopes';
import type {
  ScopeInspectionResult,
  WorkspaceAuthSnapshot,
} from './googleWorkspaceScopes';

export {
  WORKSPACE_SCOPES,
  inspectAccessTokenScopes,
  redactSensitiveTokens,
} from './googleWorkspaceScopes';
export type {
  ScopeInspectionResult,
  WorkspaceScope,
  WorkspaceAuthSnapshot,
} from './googleWorkspaceScopes';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// In-memory access token cache ONLY (never persisted to localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedScopeInspection: ScopeInspectionResult | null = null;

function buildFreshProvider(options?: { forceSelectAccount?: boolean; loginHint?: string | null }): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
  const customParams: Record<string, string> = {
    prompt: options?.forceSelectAccount ? 'consent select_account' : 'consent',
    include_granted_scopes: 'true',
  };
  if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  provider.setCustomParameters(customParams);
  return provider;
}

export function clearCachedAccessToken(): void {
  cachedAccessToken = null;
  cachedScopeInspection = null;
}

export const initGoogleAuth = (
  onAuthChange?: (snapshot: WorkspaceAuthSnapshot) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      clearCachedAccessToken();
      onAuthChange?.({
        authenticated: false,
        authorized: false,
        user: null,
        hasToken: false,
        scopeInspection: null,
      });
      return;
    }

    if (!isSigningIn) {
      // On fresh page load Firebase restores user identity, but in-memory OAuth token is absent.
      // Report authenticated=true, authorized=false honestly until fresh consent grants token.
      const authorized = Boolean(
        cachedAccessToken && cachedScopeInspection?.allRequiredGranted
      );
      onAuthChange?.({
        authenticated: true,
        authorized,
        user,
        hasToken: Boolean(cachedAccessToken),
        scopeInspection: cachedScopeInspection,
      });
    }
  });
};

async function performPopupAuthorization(options?: {
  forceSelectAccount?: boolean;
  loginHint?: string | null;
}): Promise<{
  user: User;
  accessToken: string;
  scopeInspection: ScopeInspectionResult;
}> {
  // Always discard any stale token before requesting fresh authorization
  clearCachedAccessToken();

  try {
    isSigningIn = true;
    const freshProvider = buildFreshProvider(options);
    const result = await signInWithPopup(auth, freshProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่สามารถรับโทเค็นสิทธิ์ Google Drive และ Google Sheets ได้');
    }

    const token = credential.accessToken;
    const scopeInspection = await inspectAccessTokenScopes(token);

    if (scopeInspection.allRequiredGranted) {
      cachedAccessToken = token;
      cachedScopeInspection = scopeInspection;
    } else {
      // Discard insufficient token immediately so stale/under-scoped tokens cannot be used
      clearCachedAccessToken();
      cachedScopeInspection = scopeInspection;
    }

    return {
      user: result.user,
      accessToken: scopeInspection.allRequiredGranted ? token : '',
      scopeInspection,
    };
  } catch (err) {
    clearCachedAccessToken();
    throw new Error(redactSensitiveTokens(err instanceof Error ? err.message : String(err)));
  } finally {
    isSigningIn = false;
  }
}

export const signInWithGoogleWorkspace = async () => {
  return performPopupAuthorization({ forceSelectAccount: true });
};

/** Requests incremental/fresh consent for missing Drive & Sheets scopes, discarding stale tokens. */
export const reauthorizeGoogleWorkspace = async (emailHint?: string | null) => {
  return performPopupAuthorization({
    forceSelectAccount: !emailHint,
    loginHint: emailHint ?? auth.currentUser?.email ?? null,
  });
};

export const getWorkspaceAccessToken = (): string | null => {
  if (!cachedAccessToken || !cachedScopeInspection?.allRequiredGranted) {
    return null;
  }
  return cachedAccessToken;
};

export const getCachedScopeInspection = (): ScopeInspectionResult | null => cachedScopeInspection;

export const signOutGoogleWorkspace = async (): Promise<void> => {
  clearCachedAccessToken();
  await auth.signOut();
};
