import type { AccountStatus, UserRole } from './db.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { getTursoUser } from './tursoStore.ts';

export interface VerifiedExamPrincipal {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  authSource: 'firebase' | 'sqlite_session';
}

interface CachedPrincipal {
  principal: VerifiedExamPrincipal;
  expiresAtMs: number;
}

const principalCache = new Map<string, CachedPrincipal>();
const PRINCIPAL_CACHE_TTL_MS = 60_000;

/**
 * Cryptographically verifies a Firebase Auth ID token and loads the user's
 * authoritative role & account status from Turso `users` (phase 1 migration;
 * previously read Firestore /users/{uid} + /admins/{uid} on every call).
 * Never trusts client-supplied roles or statuses.
 * Filename kept so existing imports in routes do not change.
 */
export async function resolveFirebaseBearerPrincipal(
  idToken: string,
  options: {
    bypassCache?: boolean;
    tokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  } = {}
): Promise<VerifiedExamPrincipal> {
  const verifier = options.tokenVerifier ?? verifyFirebaseGoogleIdToken;
  const verified = await verifier(idToken);

  const now = Date.now();
  if (!options.bypassCache) {
    const cached = principalCache.get(verified.sub);
    if (cached && cached.expiresAtMs > now) {
      return cached.principal;
    }
  }

  const user = await getTursoUser(verified.sub);
  if (!user) {
    throw new Error('ACCOUNT_NOT_PROVISIONED');
  }

  if (
    (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') &&
    user.status === 'ACTIVE' &&
    !verified.emailVerified
  ) {
    throw new Error('EMAIL_NOT_VERIFIED');
  }

  const principal: VerifiedExamPrincipal = {
    id: verified.sub,
    email: verified.email,
    displayName: user.displayName || verified.name,
    role: user.role as UserRole,
    status: user.status as AccountStatus,
    authSource: 'firebase',
  };

  principalCache.set(verified.sub, {
    principal,
    expiresAtMs: now + PRINCIPAL_CACHE_TTL_MS,
  });

  return principal;
}

export function clearVerifiedPrincipalCache(uid?: string): void {
  if (uid) principalCache.delete(uid);
  else principalCache.clear();
}
