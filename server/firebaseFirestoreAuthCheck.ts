import type { AccountStatus, UserRole } from './db.ts';
import { resolveSessionUser } from './tursoAuth.ts';

export interface VerifiedExamPrincipal {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  gradeLevel?: 'P4' | 'P5' | 'P6';
  gradeAcademicYear?: number;
  mustChangePassword?: boolean;
  authSource: 'firebase' | 'sqlite_session' | 'turso_session';
}

/**
 * Phase 3: verifies OUR OWN session token (HMAC-signed, session row in
 * Turso auth_sessions) and loads role/status from Turso users.
 * Filename and export name kept so governance / secure-exam / legacy
 * routers do not change; they route 3-part tokens here and our session
 * token is deliberately JWT-shaped. The old Firebase tokenVerifier
 * option is accepted for signature compatibility and ignored.
 */
export async function resolveFirebaseBearerPrincipal(
  token: string,
  _options: {
    bypassCache?: boolean;
    tokenVerifier?: unknown;
  } = {}
): Promise<VerifiedExamPrincipal> {
  const user = await resolveSessionUser(token);
  if (!user) {
    throw new Error('INVALID_TOKEN');
  }
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role as UserRole,
    status: user.status as AccountStatus,
    gradeLevel: user.gradeLevel,
    gradeAcademicYear: user.gradeAcademicYear,
    mustChangePassword: user.mustChangePassword,
    authSource: 'turso_session',
  };
}

export const resolveSessionPrincipal = resolveFirebaseBearerPrincipal;

export function clearVerifiedPrincipalCache(_uid?: string): void {
  // No principal cache in phase 3; role/status always read fresh from Turso.
}
