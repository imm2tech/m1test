import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  checkAdminPermissionAsync,
  requireSecondaryPermission,
} from './secondaryAdminService.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
import type { Request, Response, NextFunction, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { toPublicUser } from './db.ts';
import type {
  AccountStatus,
  DbUserRow,
  PublicUserDto,
  UserRole,
} from './db.ts';
import {
  generateInviteCode,
  generateOpaqueToken,
  generateRecoveryKey,
  hashPassword,
  normalizeEmail,
  normalizeUsername,
  sanitizeText,
  sha256Hex,
  timingSafeStringEqual,
  validateEmail,
  validateAdminPasswordStrength,
  validatePasswordForRole,
  validatePasswordStrength,
  validateUsername,
  verifyPassword,
} from './authCrypto.ts';
import { createSecureExamRouter } from './secureExamRoutes.ts';
import { createTursoRouter } from './tursoRoutes.ts';
import { createActivityMonitorRouter } from './activityMonitorRoutes.ts';
import { createBandwidthMiddleware } from './bandwidthStats.ts';
import { createGovernanceEconomyRouter } from './governanceEconomyRoutes.ts';
import { createUserControlRouter, getGlobalLiveControlFromDb } from './userControlRoutes.ts';
import { createMathFoundationRouter } from './mathFoundationRoutes.ts';
import { createEnglishFoundationRouter } from './englishFoundationRoutes.ts';
import { createScienceFoundationRouter } from './scienceFoundationRoutes.ts';
import { createAdminCommandRouter } from './adminCommandRoutes.ts';
import { createLearningSuiteRouter } from './learningSuiteRoutes.ts';
import { createMultiplayerHub } from './multiplayerRoutes.ts';
import type { MultiplayerHub } from './multiplayerRoutes.ts';
import { createOfflinePackRouter } from './offlinePackRoutes.ts';
import { createPrintableExamRouter } from './printableExamRoutes.ts';
import { getQuestionBankAggregateStats } from './secureQuestionStore.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedFirebaseIdToken } from './googleTokenVerify.ts';
import { getTursoUser } from './tursoStore.ts';
import {
  clearRateLimit,
  peekRateLimit,
  recordRateLimitHit,
} from './rateLimiter.ts';
import { getBangkokDateKey, normalizeCalendarDateYmd } from '../src/lib/dateUtils.ts';
import { LOGIN_PAIR_RULE, rateLimitedMessage } from '../src/lib/loginRateLimitPolicy.ts';
import { createSecurityHeadersMiddleware } from './securityHeaders.ts';
import { getDeploymentOwnerEmail, isDeploymentOwnerEmail } from './ownerEmail.ts';
import { publicErrorMessage, serverErrorMessage } from './publicError.ts';
import {
  getCurfewStatus,
  pauseStudentSessionsForCurfew,
  resumeStudentSessionsAfterCurfew,
} from './curfewService.ts';
import { getSystemSettings } from './governanceService.ts';
import { verifySessionTokenSignature } from './tursoAuth.ts';
import { isPreviewMockEnabled } from './previewEnv.ts';

export const SESSION_COOKIE_NAME = 'smart_m1_sid';
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000; // 12 hours
const REMEMBER_ME_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const INVITE_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const VERIFY_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 5;

interface AuthenticatedRequest extends Request {
  authUser?: DbUserRow;
  authSessionId?: string;
}

export interface ApiRouterOptions {
  /** Optional override for Google ID token verifier in automated tests */
  googleTokenVerifier?: (idToken: string) => Promise<VerifiedFirebaseIdToken>;
  /** Optional override for Firebase Bearer principal resolver in automated tests */
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
  /** Optional callback invoked with the MultiplayerHub so server.ts can attach WebSocket upgrades */
  onMultiplayerHubCreated?: (hub: MultiplayerHub) => void;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function getClientIp(req: Request): string {
  // server.ts sets trust proxy = 1, so req.ip is the address Render's
  // proxy vouches for. Taking the first X-Forwarded-For entry instead
  // would let any client spoof its IP (rate-limit bypass, fake session IP).
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function setSessionCookie(res: Response, token: string, rememberMe: boolean): void {
  const maxAgeSec = Math.floor((rememberMe ? REMEMBER_ME_SESSION_MS : SHORT_SESSION_MS) / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  if (rememberMe) {
    parts.push(`Max-Age=${maxAgeSec}`);
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

export function createApiRouter(db: DatabaseSync, options: ApiRouterOptions = {}): Router {
  const router = express.Router();
  // API responses carry the same security headers even if this router is
  // mounted without server.ts in front of it.
  // Preview-mock mode (AI Studio / local SQLite only) needs the dev
  // CSP for Vite and the relaxed frame-ancestors; the middleware
  // itself re-checks the preview gate, and real deployments keep
  // production headers.
  router.use(
    createSecurityHeadersMiddleware({ production: !isPreviewMockEnabled() })
  );
  router.use(createBandwidthMiddleware(db));

  const logAudit = (params: {
    actorUserId?: string | null;
    actorRole?: string | null;
    eventType: string;
    targetId?: string | null;
    status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    ipAddress?: string;
    detail: string;
  }) => {
    const stmt = db.prepare(`
      INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      `aud_${crypto.randomUUID()}`,
      new Date().toISOString(),
      params.actorUserId ?? null,
      params.actorRole ?? null,
      params.eventType,
      params.targetId ?? null,
      params.status,
      params.ipAddress ?? 'unknown',
      params.detail.slice(0, 400)
    );
  };

  const LEGACY_RATE_RULE = {
    limit: RATE_LIMIT_MAX_ATTEMPTS,
    windowMs: RATE_LIMIT_WINDOW_MS,
  };

  const checkRateLimit = async (
    key: string,
    rule: { limit: number; windowMs: number; lockMs?: number } = LEGACY_RATE_RULE
  ): Promise<{ allowed: boolean; retryAfterSec: number }> => {
    const decision = await peekRateLimit(`legacy:${key}`, rule);
    return { allowed: decision.allowed, retryAfterSec: decision.retryAfterSeconds };
  };

  const recordRateFailure = async (
    key: string,
    rule: { limit: number; windowMs: number; lockMs?: number } = LEGACY_RATE_RULE
  ): Promise<void> => {
    await recordRateLimitHit(`legacy:${key}`, rule);
  };

  const clearRateBucket = async (key: string): Promise<void> => {
    await clearRateLimit(`legacy:${key}`);
  };

  // Async scrypt with a response-ready failure path (429 when the
  // scrypt queue is saturated) for the legacy handlers below, which
  // have no central error wrapper.
  const hashPasswordOrRespond = async (
    res: Response,
    password: string
  ): Promise<{ hash: string; salt: string } | null> => {
    try {
      return await hashPassword(password);
    } catch (err) {
      const status = (err as { status?: number })?.status === 429 ? 429 : 500;
      if (status === 429) res.setHeader('Retry-After', '2');
      res.status(status).json({
        error: publicErrorMessage(err, 'ไม่สามารถประมวลผลรหัสผ่านได้ กรุณาลองใหม่อีกครั้ง'),
      });
      return null;
    }
  };

  const verifyPasswordOrRespond = async (
    res: Response,
    password: string,
    hash: string,
    salt: string
  ): Promise<boolean | null> => {
    try {
      return await verifyPassword(password, hash, salt);
    } catch (err) {
      const status = (err as { status?: number })?.status === 429 ? 429 : 500;
      if (status === 429) res.setHeader('Retry-After', '2');
      res.status(status).json({
        error: publicErrorMessage(err, 'ไม่สามารถตรวจสอบรหัสผ่านได้ กรุณาลองใหม่อีกครั้ง'),
      });
      return null;
    }
  };

  const createSession = (userId: string, rememberMe: boolean, req: Request): {
    sessionId: string;
    token: string;
    expiresAt: string;
  } => {
    const now = new Date();
    const ttlMs = rememberMe ? REMEMBER_ME_SESSION_MS : SHORT_SESSION_MS;
    const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
    const token = generateOpaqueToken(32);
    const tokenHash = sha256Hex(token);
    const sessionId = `ses_${crypto.randomUUID()}`;
    const ip = getClientIp(req);
    const ua = sanitizeText(req.headers['user-agent'] || 'unknown', 180);

    db.prepare(`
      INSERT INTO sessions (id, token_hash, user_id, remember_me, expires_at, revoked_at, ip_address, user_agent, created_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `).run(sessionId, tokenHash, userId, rememberMe ? 1 : 0, expiresAt, ip, ua, now.toISOString(), now.toISOString());

    return { sessionId, token, expiresAt };
  };

  const ensureStudentStateRow = (userId: string, displayName: string) => {
    const existing = db
      .prepare('SELECT owner_user_id FROM student_states WHERE owner_user_id = ?')
      .get(userId);
    if (!existing) {
      const defaultProfile = JSON.stringify({
        name: displayName,
        grade: 'ป.6',
        targetSchool: 'โรงเรียนเป้าหมาย ม.1',
        dailyGoalQuestions: 20,
      });
      db.prepare(`
        INSERT INTO student_states (
          owner_user_id, profile_json, active_sessions_json, history_json,
          wrong_book_json, daily_pretest_json, study_plan_json, target_schools_json, updated_at
        ) VALUES (?, ?, '[]', '[]', '{}', '{}', '{}', '[]', ?)
      `).run(userId, defaultProfile, new Date().toISOString());
    }
  };

  const issueVerificationToken = (userId: string, purpose: 'email_verify' | 'password_reset'): {
    rawToken: string;
    expiresAt: string;
  } => {
    const rawToken = generateOpaqueToken(24);
    const tokenHash = sha256Hex(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + VERIFY_TOKEN_TTL_MS).toISOString();
    db.prepare(`
      INSERT INTO verification_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?)
    `).run(`vtok_${crypto.randomUUID()}`, userId, purpose, tokenHash, expiresAt, now.toISOString());
    return { rawToken, expiresAt };
  };

  // Security headers for all API responses (no wildcard CORS, no sniffing, no caching of sensitive JSON)
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // CSRF Protection on all state-changing requests (Origin host validation + custom header)
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
      return next();
    }
    const xrw = req.headers['x-requested-with'];
    if (xrw !== 'SmartM1Client') {
      logAudit({
        eventType: 'CSRF_BLOCKED',
        status: 'BLOCKED',
        ipAddress: getClientIp(req),
        detail: `Missing or invalid X-Requested-With header on ${req.method} ${req.path}`,
      });
      return res.status(403).json({ error: 'CSRF validation failed: missing client header' });
    }

    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.trim()) {
      try {
        const parsedOrigin = new URL(origin);
        const allowedHosts = new Set<string>();
        const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
        if (hostHeader) allowedHosts.add(hostHeader);
        if (req.headers.host) allowedHosts.add(String(req.headers.host).trim());
        const appUrlEnv = (process.env.APP_URL || '').trim();
        if (appUrlEnv) {
          try {
            allowedHosts.add(new URL(appUrlEnv).host);
          } catch {
            // ignore invalid APP_URL
          }
        }
        // The frontend is also served from Cloudflare Pages, which proxies
        // /api/* to this Render origin, so the browser Origin is the Pages
        // host while Host here is the Render host. Allow only this project's
        // Pages domain and its preview subdomains (<hash>.m1test.pages.dev),
        // which are owned by the same Cloudflare project.
        const isPagesOrigin =
          parsedOrigin.protocol === 'https:' &&
          (parsedOrigin.host === 'm1test.pages.dev' ||
            parsedOrigin.host.endsWith('.m1test.pages.dev'));
        if (allowedHosts.size > 0 && !allowedHosts.has(parsedOrigin.host) && !isPagesOrigin) {
          logAudit({
            eventType: 'CSRF_ORIGIN_MISMATCH',
            status: 'BLOCKED',
            ipAddress: getClientIp(req),
            detail: `Origin ${parsedOrigin.host} does not match allowed Host (${Array.from(allowedHosts).join(', ')})`,
          });
          return res.status(403).json({ error: 'Cross-origin state mutation blocked' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid Origin header' });
      }
    }
    return next();
  });

  // Server-side Authentication Middleware. Firebase ID tokens (JWT, 3 parts)
  // are verified with role/status from Turso; legacy opaque session tokens
  // still check the SQLite session table. Previously every token was checked
  // only against SQLite sessions, so Firebase users got Invalid session
  // after each deploy wiped the ephemeral session table.
  const requireAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    let rawToken = '';
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      rawToken = cookies[SESSION_COOKIE_NAME] || '';
    }

    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (rawToken.split('.').length === 3) {
      try {
        const resolver = options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;
        const principal = await resolver(rawToken, {
          tokenVerifier: options.googleTokenVerifier,
        });
        if (principal.status === 'SUSPENDED') {
          return res.status(403).json({ error: 'Account has been suspended by an administrator' });
        }
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'Account is pending administrator approval' });
        }
        const tursoUser = await getTursoUser(principal.id).catch(() => null);
        const nowIso = new Date().toISOString();
        req.authUser = {
          id: principal.id,
          username: tursoUser?.username ?? '',
          email: principal.email,
          display_name: principal.displayName,
          role: principal.role,
          status: principal.status,
          auth_provider: tursoUser?.authProvider ?? 'firebase',
          google_sub: principal.id,
          password_hash: null,
          password_salt: null,
          recovery_key_hash: null,
          email_verified: tursoUser?.emailVerified ? 1 : 0,
          parental_consent_accepted: tursoUser?.parentalConsentAccepted ? 1 : 0,
          parental_consent_at: tursoUser?.parentalConsentAt ?? null,
          created_at: tursoUser?.createdAt ?? nowIso,
          updated_at: tursoUser?.updatedAt ?? nowIso,
          last_login_at: tursoUser?.lastLoginAt ?? null,
        };
        req.authSessionId = `firebase:${principal.id}`;
        return next();
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (message === 'EMAIL_NOT_VERIFIED') {
          return res.status(403).json({ error: 'Email verification required' });
        }
        return res.status(401).json({ error: 'Invalid session' });
      }
    }

    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!sessionRow) {
      return res.status(401).json({ error: 'Invalid session' });
    }
    if (sessionRow.revoked_at) {
      return res.status(401).json({ error: 'Session has been revoked' });
    }
    if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'Session expired' });
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as unknown as DbUserRow | undefined;

    if (!userRow) {
      return res.status(401).json({ error: 'Account not found' });
    }
    if (userRow.status === 'SUSPENDED') {
      return res.status(403).json({ error: 'Account has been suspended by an administrator' });
    }
    if (userRow.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is pending administrator approval' });
    }

    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      sessionRow.id
    );

    req.authUser = userRow;
    req.authSessionId = sessionRow.id;
    return next();
  };

  // Server-side RBAC Middleware (never trusts client-supplied role)
  const requireRole = (allowed: UserRole[]) => {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      const user = req.authUser;
      if (!user) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (!allowed.includes(user.role)) {
        logAudit({
          actorUserId: user.id,
          actorRole: user.role,
          eventType: 'RBAC_DENIED',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Role ${user.role} attempted ${req.method} ${req.path} (requires ${allowed.join('/')})`,
        });
        return res.status(403).json({ error: 'Insufficient permissions for this resource' });
      }
      return next();
    };
  };

  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: AuthenticatedRequest) => req.authUser);


  // Forced password change gate: after an admin temporary-password
  // reset the account may only read itself, set its own password, or
  // log out. Every other API (exam, games, admin, legacy routers) is
  // blocked server-side until the temporary password is replaced.
  // Cache is keyed by session id: a reset revokes old sessions, so a
  // cached "false" can never carry into the post-reset login.
  const MUST_CHANGE_ALLOWLIST = new Set([
    '/health',
    '/system/version',
    '/auth/me',
    '/auth/set-password',
    '/auth/logout',
    '/auth/resolve-profile',
    '/bootstrap-status',
    '/preview/status',
    '/preview/login',
  ]);
  const mustChangeCache = new Map<string, { mustChange: boolean; expiresAt: number }>();
  router.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (MUST_CHANGE_ALLOWLIST.has(req.path)) return next();
      const authHeader = req.headers.authorization;
      let rawToken = '';
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        rawToken = authHeader.slice(7).trim();
      } else {
        rawToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME] || '';
      }
      if (!rawToken || rawToken.split('.').length !== 3) return next();
      const payload = verifySessionTokenSignature(rawToken);
      if (!payload) return next();
      const cached = mustChangeCache.get(payload.sid);
      let mustChange: boolean;
      if (cached && cached.expiresAt > Date.now()) {
        mustChange = cached.mustChange;
      } else {
        const tursoUser = await getTursoUser(payload.uid).catch(() => null);
        if (!tursoUser) return next(); // downstream auth decides
        mustChange = tursoUser.mustChangePassword;
        if (mustChangeCache.size > 5000) mustChangeCache.clear();
        mustChangeCache.set(payload.sid, { mustChange, expiresAt: Date.now() + 60_000 });
      }
      if (mustChange) {
        return res.status(403).json({
          error: 'กรุณาตั้งรหัสผ่านของตนเองก่อนใช้งานต่อ รหัสชั่วคราวใช้ได้เฉพาะครั้งแรก',
          code: 'MUST_CHANGE_PASSWORD',
        });
      }
      return next();
    } catch {
      return next();
    }
  });

  // Whole-system per-student curfew enforcement (server-side, Bangkok
  // time). Every student API is rejected during their curfew window
  // except the small allowlist needed to log in/out, read their own
  // curfew status, and let a parent/admin unlock tonight. Admins
  // (incl. secondary admins) and parents are never curfewed. When the
  // curfew catches a student mid-set, in-progress sessions are frozen
  // (answers already saved per question) and resumed afterwards with
  // the timed deadline shifted by the frozen span.
  const CURFEW_ALLOWLIST = new Set([
    '/health',
    '/system/version',
    '/auth/login',
    '/auth/register',
    '/auth/bootstrap-super-admin',
    '/auth/claim-owner-password',
    '/auth/logout',
    '/auth/me',
    '/auth/set-password',
    '/auth/request-password-reset',
    '/auth/reset-password',
    '/auth/username-lookup',
    '/auth/bootstrap-status',
    '/governance/status',
    '/governance/curfew/unlock',
    '/preview/status',
    '/preview/login',
  ]);
  const curfewRoleCache = new Map<string, { role: string; expiresAt: number }>();
  const curfewResumeCheckedAt = new Map<string, number>();
  router.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (CURFEW_ALLOWLIST.has(req.path)) return next();
      const authHeader = req.headers.authorization;
      let rawToken = '';
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        rawToken = authHeader.slice(7).trim();
      } else {
        rawToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME] || '';
      }
      if (!rawToken) return next(); // downstream auth returns 401

      let uid = '';
      let role = '';
      if (rawToken.split('.').length === 3) {
        const payload = verifySessionTokenSignature(rawToken);
        if (!payload) return next();
        uid = payload.uid;
        const cached = curfewRoleCache.get(uid);
        if (cached && cached.expiresAt > Date.now()) {
          role = cached.role;
        } else {
          const tursoUser = await getTursoUser(uid).catch(() => null);
          if (!tursoUser) return next(); // downstream auth decides
          role = tursoUser.role;
          curfewRoleCache.set(uid, { role, expiresAt: Date.now() + 60_000 });
        }
      } else {
        const sessionRow = db
          .prepare('SELECT user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
          .get(sha256Hex(rawToken)) as
          | { user_id: string; expires_at: string; revoked_at: string | null }
          | undefined;
        if (!sessionRow || sessionRow.revoked_at) return next();
        const userRow = db
          .prepare('SELECT id, role FROM users WHERE id = ?')
          .get(sessionRow.user_id) as { id: string; role: string } | undefined;
        if (!userRow) return next();
        uid = userRow.id;
        role = userRow.role;
      }
      if (role !== 'STUDENT') return next();

      const settings = getSystemSettings(db);
      const status = getCurfewStatus(db, {
        uid,
        role,
        masterEnabled: settings.curfewEnabled,
        defaultStartTime: `${String(settings.curfewStartHour).padStart(2, '0')}:00`,
      });
      if (status.activeNow) {
        pauseStudentSessionsForCurfew(db, uid);
        return res.status(403).json({
          error: status.messageTh,
          code: 'CURFEW_ACTIVE',
          curfew: status,
        });
      }
      // First allowed requests after curfew/unlock: unfreeze sessions.
      const lastResumeCheck = curfewResumeCheckedAt.get(uid) ?? 0;
      if (Date.now() - lastResumeCheck > 60_000) {
        curfewResumeCheckedAt.set(uid, Date.now());
        resumeStudentSessionsAfterCurfew(db, uid);
      }
      return next();
    } catch {
      // Never let curfew plumbing take the API down; downstream auth
      // and route handlers still enforce their own checks.
      return next();
    }
  });

  // Turso API mounted BEFORE legacy routes so migrated endpoints win
  // collisions (auth login/register/logout/me, admin users/audit/security).
  // Unmatched paths fall through to the legacy routes below.
  router.use(
    createTursoRouter({
      googleTokenVerifier: options.googleTokenVerifier,
      db,
    })
  );

  /* ==================== HEALTH & BOOTSTRAP ==================== */
  const serverStartedAt = new Date().toISOString();
  let serverAppVersion = '3.3.2';
  let serverAppRevision = 'rev.22';
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const pkgRaw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      version?: string;
      revision?: string;
    };
    if (pkgRaw.version && pkgRaw.version.trim()) {
      serverAppVersion = pkgRaw.version.trim();
    }
    if (pkgRaw.revision && pkgRaw.revision.trim()) {
      serverAppRevision = pkgRaw.revision.trim();
    }
  } catch {
    // fallback preserved
  }
  const serverVersionTag = `v.${serverAppVersion} ${serverAppRevision}`;
  const LEGACY_SCHEMA_VERSION = '3.0.5';

  router.get('/health', (_req, res) => {
    const stats = getQuestionBankAggregateStats(db);
    res.json({
      ok: true,
      bankReady: stats.activeCount > 0,
      activeQuestions: stats.activeCount,
      uptimeSec: Math.round(process.uptime()),
      version: serverAppVersion,
      revision: serverAppRevision,
      versionTag: serverVersionTag,
      timestamp: new Date().toISOString(),
    });
  });

  // Counts only (no question text/answers): every screen shows the
  // real server bank size by grade/subject instead of the local seed.
  router.get('/question-bank/stats', (_req, res) => {
    const stats = getQuestionBankAggregateStats(db);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({
      total: stats.total,
      activeCount: stats.activeCount,
      byGradeLevel: stats.byGradeLevel,
      bySubject: stats.bySubject,
      byGradeSubject: stats.byGradeSubject,
    });
  });

  router.get('/system/version', (_req, res) => {
    const stats = getQuestionBankAggregateStats(db);
    const retiredCount = Math.max(0, stats.total - stats.activeCount);
    const commitSha =
      process.env.RENDER_GIT_COMMIT ||
      process.env.GITHUB_SHA ||
      process.env.COMMIT_SHA ||
      '';
    const runtimeEnv =
      process.env.RENDER === 'true'
        ? 'Render'
        : process.env.APP_URL?.includes('run.app') || process.env.DISABLE_HMR === 'true'
          ? 'AI Studio'
          : 'Local / Preview';

    const bankLatestRow = db
      .prepare('SELECT MAX(updated_at) AS latest_updated_at FROM protected_questions')
      .get() as { latest_updated_at: string | null } | undefined;
    const latestMigrationRow = db
      .prepare('SELECT key, applied_at FROM app_migrations ORDER BY applied_at DESC LIMIT 1')
      .get() as { key: string; applied_at: string } | undefined;

    const lastBankUpdatedAt = bankLatestRow?.latest_updated_at ?? null;
    const lastMigrationAppliedAt = latestMigrationRow?.applied_at ?? null;
    const lastMigrationKey = latestMigrationRow?.key ?? null;

    const timestampCandidates = [lastBankUpdatedAt, lastMigrationAppliedAt, serverStartedAt].filter(
      (v): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
    );
    const lastUpdatedAt =
      timestampCandidates.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? serverStartedAt;

    let clientBundleHash = '';
    try {
      const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
      if (fs.existsSync(distIndexPath)) {
        const html = fs.readFileSync(distIndexPath, 'utf8');
        const assetMatches = Array.from(
          html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/gi),
          (m) => m[1]
        );
        const uniqueSorted = Array.from(new Set(assetMatches)).sort();
        if (uniqueSorted.length > 0) {
          clientBundleHash = crypto
            .createHash('sha256')
            .update(uniqueSorted.join('|'))
            .digest('hex')
            .slice(0, 12);
        }
      }
    } catch {
      clientBundleHash = '';
    }

    const globalLive = getGlobalLiveControlFromDb(db);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.json({
      appVersion: serverAppVersion,
      appRevision: serverAppRevision,
      versionTag: serverVersionTag,
      schemaVersion: LEGACY_SCHEMA_VERSION,
      runtimeEnv,
      commitSha,
      clientBundleHash,
      startedAt: serverStartedAt,
      lastUpdatedAt,
      lastBankUpdatedAt,
      lastMigrationKey,
      lastMigrationAppliedAt,
      forceRefresh: {
        seq: globalLive.forceRefreshSeq,
        mode: globalLive.forceRefreshMode,
        reason: globalLive.forceRefreshReason,
        triggeredAt: globalLive.forceRefreshTriggeredAt,
        byName: globalLive.forceRefreshByName,
      },
      questionBank: {
        total: stats.total,
        activeCount: stats.activeCount,
        retiredCount,
        publishedCount:
          (stats.byQcStatus.PUBLISHED ?? 0) +
          (stats.byQcStatus.APPROVED ?? 0) +
          (stats.byQcStatus.AUTO_VALIDATED ?? 0),
        draftCount: stats.byQcStatus.DRAFT ?? 0,
        reviewRequiredCount: stats.byQcStatus.REVIEW_REQUIRED ?? 0,
        approvedCount: stats.byQcStatus.APPROVED ?? 0,
        rejectedCount: stats.byQcStatus.REJECTED ?? 0,
        byQcStatus: stats.byQcStatus,
        bankVersion: `v.${serverAppVersion}-${serverAppRevision}-live-${stats.total}q`,
      },
    });
  });

  router.get('/auth/bootstrap-status', (_req, res) => {
    const superRow = db
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPER_ADMIN'")
      .get() as { cnt: number };
    const totalRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
    const envSecret = (process.env.INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET || '').trim();
    res.json({
      hasSuperAdmin: superRow.cnt > 0,
      requiresBootstrapSecret: envSecret.length > 0,
      totalUsers: totalRow.cnt,
    });
  });

  /**
   * Secure First-Admin Provisioning (Zero Hardcoded Credentials).
   * Atomically creates the very first SUPER_ADMIN once and permanently locks afterwards.
   */
  router.post('/auth/bootstrap-super-admin', async (req, res) => {
    const ip = getClientIp(req);
    const envSecret = (process.env.INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET || '').trim();
    const providedSecret = typeof req.body?.bootstrapSecret === 'string' ? req.body.bootstrapSecret.trim() : '';
    const googleIdToken = typeof req.body?.googleIdToken === 'string' ? req.body.googleIdToken.trim() : '';
    const deploymentOwnerEmail = getDeploymentOwnerEmail();

    // Legacy SQLite is ephemeral on Render (wiped every deploy), so an
    // unguarded first-admin bootstrap would reopen to anyone after each
    // deploy. The real owner already exists in Turso; this legacy path
    // must stay locked unless a bootstrap secret is configured.
    if (envSecret.length === 0 || deploymentOwnerEmail.length === 0) {
      logAudit({
        eventType: 'BOOTSTRAP_LOCKED_NO_SECRET',
        status: 'BLOCKED',
        ipAddress: ip,
        detail: 'Legacy first-admin bootstrap denied: bootstrap secret or deployment owner email is not configured',
      });
      return res.status(403).json({
        error: 'ปิดการตั้งค่า SUPER_ADMIN ครั้งแรกแล้ว บัญชีเจ้าของระบบอยู่ใน Turso กรุณาเข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่าน',
      });
    }
    {
      // Strict per-IP limit on secret guesses: 5 failures / 15 min
      // locks this endpoint for that IP for 15 minutes. Durable in
      // Turso (in-process fallback), so deploys do not reset it.
      const bootstrapBucket = `bootstrap:ip:${ip}`;
      const bootstrapRule = { limit: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 };
      const peek = await peekRateLimit(bootstrapBucket, bootstrapRule);
      if (!peek.allowed) {
        res.setHeader('Retry-After', String(peek.retryAfterSeconds));
        return res.status(429).json({
          error: 'พยายามตั้งค่า SUPER_ADMIN ผิดหลายครั้ง กรุณารอสักครู่แล้วลองใหม่',
          retryAfterSeconds: peek.retryAfterSeconds,
        });
      }
      const secretOk = providedSecret.length > 0 && timingSafeStringEqual(providedSecret, envSecret);
      const ownerTokenOk = false;
      void googleIdToken;
      void deploymentOwnerEmail;
      if (!secretOk && !ownerTokenOk) {
        const after = await recordRateLimitHit(bootstrapBucket, bootstrapRule);
        logAudit({
          eventType: 'BOOTSTRAP_SECRET_INVALID',
          status: 'BLOCKED',
          ipAddress: ip,
          detail: 'First-admin claim denied: requires valid INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET or verified deployment-owner Google ID token',
        });
        if (!after.allowed) {
          res.setHeader('Retry-After', String(after.retryAfterSeconds));
          return res.status(429).json({
            error: 'พยายามตั้งค่า SUPER_ADMIN ผิดหลายครั้ง กรุณารอสักครู่แล้วลองใหม่',
            retryAfterSeconds: after.retryAfterSeconds,
          });
        }
        return res.status(403).json({
          error: 'Bootstrap authorization failed: provide a valid bootstrap secret or sign in as the verified deployment owner',
        });
      }
      await clearRateLimit(bootstrapBucket);
    }

    const username = normalizeUsername(String(req.body?.username || ''));
    const email = normalizeEmail(String(req.body?.email || ''));
    const displayName = sanitizeText(req.body?.displayName || username, 80);
    const password = String(req.body?.password || '');

    const uErr = validateUsername(username);
    if (uErr) return res.status(400).json({ error: uErr });
    const eErr = validateEmail(email);
    if (eErr) return res.status(400).json({ error: eErr });
    if (!isDeploymentOwnerEmail(email)) {
      return res.status(403).json({
        error: 'อีเมลนี้ไม่ใช่บัญชีเจ้าของระบบที่ตั้งค่าไว้',
      });
    }
    const pErr = validateAdminPasswordStrength(password);
    if (pErr) return res.status(400).json({ error: pErr });

    // Hash before opening the SQLite transaction: scrypt is async now
    // and must never run while BEGIN IMMEDIATE is held.
    const hashed = await hashPasswordOrRespond(res, password);
    if (!hashed) return;
    const { hash, salt } = hashed;

    db.exec('BEGIN IMMEDIATE');
    try {
      const superRow = db
        .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPER_ADMIN'")
        .get() as { cnt: number };
      if (superRow.cnt > 0) {
        db.exec('ROLLBACK');
        logAudit({
          eventType: 'BOOTSTRAP_ALREADY_LOCKED',
          status: 'BLOCKED',
          ipAddress: ip,
          detail: 'Attempted first-admin bootstrap after SUPER_ADMIN already exists',
        });
        return res.status(403).json({ error: 'Super Admin is already provisioned and bootstrap is locked' });
      }

      const dup = db
        .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
        .get(username, email);
      if (dup) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้งานแล้ว' });
      }

      const nowIso = new Date().toISOString();
      const userId = `usr_${crypto.randomUUID()}`;
      const recoveryKey = generateRecoveryKey();

      db.prepare(`
        INSERT INTO users (
          id, username, email, display_name, role, status, auth_provider,
          password_hash, password_salt, recovery_key_hash, email_verified,
          parental_consent_accepted, parental_consent_at, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', 'password', ?, ?, ?, 1, 1, ?, ?, ?, ?)
      `).run(
        userId,
        username,
        email,
        displayName,
        hash,
        salt,
        sha256Hex(recoveryKey),
        nowIso,
        nowIso,
        nowIso,
        nowIso
      );

      ensureStudentStateRow(userId, displayName);
      db.exec('COMMIT');

      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUserRow;
      const session = createSession(userId, false, req);
      setSessionCookie(res, session.token, false);

      logAudit({
        actorUserId: userId,
        actorRole: 'SUPER_ADMIN',
        eventType: 'SUPER_ADMIN_BOOTSTRAPPED',
        targetId: userId,
        status: 'SUCCESS',
        ipAddress: ip,
        detail: `First SUPER_ADMIN provisioned (${username}) — bootstrap permanently locked`,
      });

      return res.status(201).json({
        user: toPublicUser(userRow),
        sessionToken: session.token,
        expiresAt: session.expiresAt,
        recoveryKey,
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      return res.status(500).json({ error: 'Failed to provision first Super Admin' });
    }
  });

  /* ==================== REGISTRATION & LOGIN ==================== */
  router.post('/auth/register', async (req, res) => {
    const ip = getClientIp(req);
    const requestedRole = String(req.body?.role || 'STUDENT').toUpperCase();

    // Server-side RBAC: NEVER allow self-registration as ADMIN or SUPER_ADMIN
    if (requestedRole !== 'STUDENT' && requestedRole !== 'PARENT') {
      logAudit({
        eventType: 'PRIVILEGE_ESCALATION_REGISTER',
        status: 'BLOCKED',
        ipAddress: ip,
        detail: `Blocked attempt to self-register with privileged role: ${requestedRole}`,
      });
      return res
        .status(403)
        .json({ error: 'ไม่สามารถสมัครเป็น ADMIN หรือ SUPER_ADMIN ด้วยตนเองได้ ต้องได้รับการอนุมัติจากผู้ดูแลระบบ' });
    }

    const username = normalizeUsername(String(req.body?.username || ''));
    const email = normalizeEmail(String(req.body?.email || ''));
    const displayName = sanitizeText(req.body?.displayName || username, 80);
    const password = String(req.body?.password || '');
    const parentalConsentAccepted = Boolean(req.body?.parentalConsentAccepted);

    const uErr = validateUsername(username);
    if (uErr) return res.status(400).json({ error: uErr });
    const eErr = validateEmail(email);
    if (eErr) return res.status(400).json({ error: eErr });
    const pErr = validatePasswordStrength(password);
    if (pErr) return res.status(400).json({ error: pErr });
    if (requestedRole === 'STUDENT' && !parentalConsentAccepted) {
      return res
        .status(400)
        .json({ error: 'บัญชีนักเรียนต้องได้รับการยินยอมจากผู้ปกครองและยอมรับนโยบายคุ้มครองข้อมูลส่วนบุคคล' });
    }

    const dup = db
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .get(username, email);
    if (dup) {
      return res.status(409).json({ error: 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่ในระบบแล้ว' });
    }

    const nowIso = new Date().toISOString();
    const userId = `usr_${crypto.randomUUID()}`;
    const hashed = await hashPasswordOrRespond(res, password);
    if (!hashed) return;
    const { hash, salt } = hashed;
    const recoveryKey = generateRecoveryKey();

    db.prepare(`
      INSERT INTO users (
        id, username, email, display_name, role, status, auth_provider,
        password_hash, password_salt, recovery_key_hash, email_verified,
        parental_consent_accepted, parental_consent_at, created_at, updated_at, last_login_at
      ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'password', ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `).run(
      userId,
      username,
      email,
      displayName,
      requestedRole,
      hash,
      salt,
      sha256Hex(recoveryKey),
      parentalConsentAccepted ? 1 : 0,
      parentalConsentAccepted ? nowIso : null,
      nowIso,
      nowIso,
      nowIso
    );

    if (requestedRole === 'STUDENT') {
      ensureStudentStateRow(userId, displayName);
    }

    const verifyTok = issueVerificationToken(userId, 'email_verify');
    const session = createSession(userId, false, req);
    setSessionCookie(res, session.token, false);

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUserRow;
    logAudit({
      actorUserId: userId,
      actorRole: requestedRole,
      eventType: 'REGISTER_SUCCESS',
      targetId: userId,
      status: 'SUCCESS',
      ipAddress: ip,
      detail: `Registered ${requestedRole} account (${username})`,
    });

    return res.status(201).json({
      user: toPublicUser(userRow),
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      recoveryKey,
      emailVerificationToken: verifyTok.rawToken,
      emailDeliveryMode: 'in_app_verification_code',
    });
  });

  router.post('/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const identifier = sanitizeText(req.body?.identifier || req.body?.username || '', 120).toLowerCase();
    const password = String(req.body?.password || '');
    const rememberMe = Boolean(req.body?.rememberMe);

    if (!identifier || !password) {
      return res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้/อีเมล และรหัสผ่าน' });
    }

    // v2 key + pair rule: same corrected policy as the Turso login;
    // old shared-IP locks are not carried over. Only wrong passwords
    // below record a failure; success clears the bucket.
    const rateKey = `login:v2:${ip}:${identifier}`;
    const rl = await checkRateLimit(rateKey, LOGIN_PAIR_RULE);
    if (!rl.allowed) {
      logAudit({
        eventType: 'LOGIN_RATE_LIMITED',
        status: 'BLOCKED',
        ipAddress: ip,
        detail: `Rate limit exceeded for identifier ${identifier} (retry in ${rl.retryAfterSec}s)`,
      });
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({
        error: rateLimitedMessage(rl.retryAfterSec),
        code: 'RATE_LIMITED',
        retryAfterSeconds: rl.retryAfterSec,
        retryAfterSec: rl.retryAfterSec,
      });
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
      .get(identifier, identifier) as unknown as DbUserRow | undefined;

    if (!userRow || !userRow.password_hash || !userRow.password_salt) {
      await recordRateFailure(rateKey, LOGIN_PAIR_RULE);
      logAudit({
        eventType: 'LOGIN_FAILED',
        status: 'FAILURE',
        ipAddress: ip,
        detail: `Failed login attempt for ${identifier}`,
      });
      return res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }

    const passwordOk = await verifyPasswordOrRespond(
      res,
      password,
      userRow.password_hash,
      userRow.password_salt
    );
    if (passwordOk === null) return;
    if (!passwordOk) {
      await recordRateFailure(rateKey, LOGIN_PAIR_RULE);
      logAudit({
        actorUserId: userRow.id,
        actorRole: userRow.role,
        eventType: 'LOGIN_FAILED',
        targetId: userRow.id,
        status: 'FAILURE',
        ipAddress: ip,
        detail: `Invalid password for ${userRow.username}`,
      });
      return res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }

    if (userRow.status === 'SUSPENDED') {
      logAudit({
        actorUserId: userRow.id,
        actorRole: userRow.role,
        eventType: 'LOGIN_SUSPENDED_BLOCKED',
        targetId: userRow.id,
        status: 'BLOCKED',
        ipAddress: ip,
        detail: `Suspended account login blocked (${userRow.username})`,
      });
      return res.status(403).json({ error: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ' });
    }

    await clearRateBucket(rateKey);
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(
      nowIso,
      nowIso,
      userRow.id
    );
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userRow.id) as unknown as DbUserRow;

    const session = createSession(userRow.id, rememberMe, req);
    setSessionCookie(res, session.token, rememberMe);

    logAudit({
      actorUserId: userRow.id,
      actorRole: userRow.role,
      eventType: 'LOGIN_SUCCESS',
      targetId: userRow.id,
      status: 'SUCCESS',
      ipAddress: ip,
      detail: `Password login succeeded (rememberMe=${rememberMe})`,
    });

    return res.json({
      user: toPublicUser(updatedUser),
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      rememberMe,
    });
  });

  /**
   * Google Sign-In for Students/Parents/Users (STRICTLY separate from Admin Drive/Sheets OAuth).
   * Verifies real Firebase ID Token RS256 signature against Google public x509 certs.
   */
  router.post('/auth/google', async (_req, res) => {
    return res.status(410).json({ error: 'ปิดการเข้าสู่ระบบด้วย Google แล้ว กรุณาใช้ชื่อผู้ใช้และรหัสผ่าน' });
  });

  /* ==================== SESSION, VERIFICATION & RECOVERY ==================== */
  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const ses = db
      .prepare('SELECT id, remember_me, expires_at, created_at, last_seen_at FROM sessions WHERE id = ?')
      .get(req.authSessionId!) as
      | { id: string; remember_me: number; expires_at: string; created_at: string; last_seen_at: string }
      | undefined;

    res.json({
      user: toPublicUser(user),
      session: ses
        ? {
            id: ses.id,
            rememberMe: Boolean(ses.remember_me),
            expiresAt: ses.expires_at,
            createdAt: ses.created_at,
            lastSeenAt: ses.last_seen_at,
          }
        : null,
    });
  });

  router.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(nowIso, req.authSessionId!);
    clearSessionCookie(res);
    logAudit({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      eventType: 'LOGOUT',
      targetId: req.authSessionId!,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: 'Session revoked on logout',
    });
    res.json({ ok: true });
  });

  router.post('/auth/revoke-all-sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
      nowIso,
      req.authUser!.id
    );
    clearSessionCookie(res);
    logAudit({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      eventType: 'SESSIONS_REVOKED_ALL',
      targetId: req.authUser!.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: 'All active sessions revoked by user',
    });
    res.json({ ok: true });
  });

  router.get('/auth/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`
        SELECT id, remember_me, expires_at, revoked_at, ip_address, user_agent, created_at, last_seen_at
        FROM sessions
        WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
        ORDER BY last_seen_at DESC
        LIMIT 20
      `)
      .all(req.authUser!.id, new Date().toISOString()) as Array<{
      id: string;
      remember_me: number;
      expires_at: string;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
      last_seen_at: string;
    }>;

    res.json({
      sessions: rows.map((r) => ({
        id: r.id,
        current: r.id === req.authSessionId,
        rememberMe: Boolean(r.remember_me),
        expiresAt: r.expires_at,
        ipAddress: r.ip_address,
        userAgent: r.user_agent,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
      })),
    });
  });

  router.post('/auth/request-email-verification', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (user.email_verified) {
      return res.json({ alreadyVerified: true });
    }
    const tok = issueVerificationToken(user.id, 'email_verify');
    return res.json({
      emailVerificationToken: tok.rawToken,
      expiresAt: tok.expiresAt,
      deliveryMode: 'in_app_verification_code',
    });
  });

  router.post('/auth/verify-email', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) return res.status(400).json({ error: 'กรุณาระบุรหัสยืนยันอีเมล' });

    const tokenHash = sha256Hex(token);
    const row = db
      .prepare(
        "SELECT id, user_id, expires_at, used_at FROM verification_tokens WHERE token_hash = ? AND purpose = 'email_verify'"
      )
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      return res.status(400).json({ error: 'รหัสยืนยันอีเมลไม่ถูกต้องหรือหมดอายุแล้ว' });
    }

    const nowIso = new Date().toISOString();
    db.prepare('UPDATE verification_tokens SET used_at = ? WHERE id = ?').run(nowIso, row.id);
    db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(
      nowIso,
      row.user_id
    );

    logAudit({
      actorUserId: row.user_id,
      eventType: 'EMAIL_VERIFIED',
      targetId: row.user_id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: 'Email address verified via single-use token',
    });

    res.json({ ok: true });
  });

  router.post('/auth/request-password-reset', async (req, res) => {
    const ip = getClientIp(req);
    const identifier = sanitizeText(req.body?.identifier || '', 120).toLowerCase();
    const rateKey = `reset:${ip}`;
    const rl = await checkRateLimit(rateKey);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'คำขอรีเซ็ตรหัสผ่านถี่เกินไป กรุณารอสักครู่' });
    }
    await recordRateFailure(rateKey);

    const userRow = db
      .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
      .get(identifier, identifier) as unknown as DbUserRow | undefined;

    if (userRow && userRow.status === 'ACTIVE') {
      issueVerificationToken(userRow.id, 'password_reset');
      logAudit({
        actorUserId: userRow.id,
        actorRole: userRow.role,
        eventType: 'PASSWORD_RESET_REQUESTED',
        targetId: userRow.id,
        status: 'SUCCESS',
        ipAddress: ip,
        detail: 'Password reset token generated (external SMTP not configured; recovery key supported)',
      });
    }

    // Non-enumerating response: never disclose whether account exists or leak reset token publicly
    res.json({
      ok: true,
      smtpConfigured: false,
      message:
        'ระบบสร้างคำขอกู้คืนแล้ว หากยังไม่ได้เชื่อมต่อ SMTP กรุณาใช้รหัสกู้คืนสำรอง (Recovery Key) ที่ได้รับตอนสมัครเพื่อตั้งรหัสผ่านใหม่ทันที หรือติดต่อผู้ดูแลระบบ',
    });
  });

  router.post('/auth/reset-password', async (req, res) => {
    const ip = getClientIp(req);
    const identifier = sanitizeText(req.body?.identifier || '', 120).toLowerCase();
    const recoveryKey = sanitizeText(req.body?.recoveryKey || '', 40).toUpperCase();
    const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
    const newPassword = String(req.body?.newPassword || '');

    const rateKey = `reset_exec:${ip}:${identifier || 'tok'}`;
    const rl = await checkRateLimit(rateKey);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'พยายามรีเซ็ตรหัสผ่านเกินกำหนด กรุณารอสักครู่' });
    }

    const pErr = validatePasswordStrength(newPassword);
    if (pErr) return res.status(400).json({ error: pErr });

    let targetUser: DbUserRow | undefined;
    let usedResetTokenId: string | null = null;

    if (resetToken) {
      const tokRow = db
        .prepare(
          "SELECT id, user_id, expires_at, used_at FROM verification_tokens WHERE token_hash = ? AND purpose = 'password_reset'"
        )
        .get(sha256Hex(resetToken)) as
        | { id: string; user_id: string; expires_at: string; used_at: string | null }
        | undefined;
      if (!tokRow || tokRow.used_at || new Date(tokRow.expires_at).getTime() <= Date.now()) {
        await recordRateFailure(rateKey);
        return res.status(400).json({ error: 'โทเค็นรีเซ็ตรหัสผ่านไม่ถูกต้องหรือหมดอายุ' });
      }
      usedResetTokenId = tokRow.id;
      targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(tokRow.user_id) as unknown as
        | DbUserRow
        | undefined;
    } else if (identifier && recoveryKey) {
      const userRow = db
        .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
        .get(identifier, identifier) as unknown as DbUserRow | undefined;
      if (!userRow || !userRow.recovery_key_hash) {
        await recordRateFailure(rateKey);
        return res.status(400).json({ error: 'ชื่อผู้ใช้หรือรหัสกู้คืนไม่ถูกต้อง' });
      }
      if (!timingSafeStringEqual(sha256Hex(recoveryKey), userRow.recovery_key_hash)) {
        await recordRateFailure(rateKey);
        logAudit({
          actorUserId: userRow.id,
          actorRole: userRow.role,
          eventType: 'PASSWORD_RESET_FAILED',
          targetId: userRow.id,
          status: 'FAILURE',
          ipAddress: ip,
          detail: 'Invalid recovery key supplied during password reset',
        });
        return res.status(400).json({ error: 'ชื่อผู้ใช้หรือรหัสกู้คืนไม่ถูกต้อง' });
      }
      targetUser = userRow;
    } else {
      return res.status(400).json({ error: 'กรุณาระบุชื่อผู้ใช้พร้อมรหัสกู้คืน (Recovery Key) หรือโทเค็นรีเซ็ต' });
    }

    if (!targetUser || targetUser.status === 'SUSPENDED') {
      return res.status(403).json({ error: 'ไม่สามารถรีเซ็ตรหัสผ่านสำหรับบัญชีนี้ได้' });
    }
    const rolePassErr = validatePasswordForRole(newPassword, targetUser.role);
    if (rolePassErr) return res.status(400).json({ error: rolePassErr });

    const nowIso = new Date().toISOString();
    const hashed = await hashPasswordOrRespond(res, newPassword);
    if (!hashed) return;
    const { hash, salt } = hashed;
    const nextRecoveryKey = generateRecoveryKey();

    db.prepare(`
      UPDATE users
      SET password_hash = ?, password_salt = ?, recovery_key_hash = ?, updated_at = ?
      WHERE id = ?
    `).run(hash, salt, sha256Hex(nextRecoveryKey), nowIso, targetUser.id);

    if (usedResetTokenId) {
      db.prepare('UPDATE verification_tokens SET used_at = ? WHERE id = ?').run(
        nowIso,
        usedResetTokenId
      );
    }

    // Revoke ALL active sessions immediately on password reset
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
      nowIso,
      targetUser.id
    );
    await clearRateBucket(rateKey);

    logAudit({
      actorUserId: targetUser.id,
      actorRole: targetUser.role,
      eventType: 'PASSWORD_RESET_SUCCESS',
      targetId: targetUser.id,
      status: 'SUCCESS',
      ipAddress: ip,
      detail: 'Password reset completed, recovery key rotated, and all sessions revoked',
    });

    res.json({
      ok: true,
      newRecoveryKey: nextRecoveryKey,
      message: 'ตั้งรหัสผ่านใหม่สำเร็จ เซสชันเก่าทั้งหมดถูกยกเลิกแล้ว กรุณาบันทึกรหัสกู้คืนชุดใหม่และเข้าสู่ระบบอีกครั้ง',
    });
  });

  /* ==================== STUDENT ISOLATED DATA ==================== */
  // Legacy student-state path (pre-Turso). No client uses it any more;
  // answer 410 instead of touching the local mirror tables.
  const legacyStudentStateGone = (_req: AuthenticatedRequest, res: Response) =>
    res.status(410).json({ error: 'เส้นทางนี้เลิกใช้แล้ว กรุณาใช้ /api/student-state' });
  router.get('/student/state', requireAuth, legacyStudentStateGone);
  router.put('/student/state', requireAuth, legacyStudentStateGone);
  router.post('/student/legacy-claim', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    if (req.body?.ownershipConfirmed !== true) {
      return res.status(400).json({ error: 'ต้องยืนยันความเป็นเจ้าของข้อมูลเดิมก่อนนำเข้าบัญชี' });
    }

    ensureStudentStateRow(user.id, user.display_name);
    const current = db
      .prepare('SELECT * FROM student_states WHERE owner_user_id = ?')
      .get(user.id) as {
      profile_json: string;
      active_sessions_json: string;
      history_json: string;
      wrong_book_json: string;
      daily_pretest_json: string;
      study_plan_json: string;
      target_schools_json: string;
      legacy_claimed_at: string | null;
    };

    const nowIso = new Date().toISOString();
    // 1. Pre-migration server backup
    const backupPayload = JSON.stringify({
      ownerUserId: user.id,
      before: current,
      incomingSummary: {
        historyCount: Array.isArray(req.body?.history) ? req.body.history.length : 0,
        wrongCount: req.body?.wrongBook ? Object.keys(req.body.wrongBook).length : 0,
      },
    });
    const backupId = `bkp_mig_${Date.now()}`;
    db.prepare(`
      INSERT INTO server_backups (id, created_at, created_by_user_id, reason, checksum, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      backupId,
      nowIso,
      user.id,
      'PRE_LEGACY_OWNERSHIP_CLAIM',
      sha256Hex(backupPayload).slice(0, 16),
      backupPayload
    );

    // 2. Idempotent merge by session id / questionId
    const prevHistory = JSON.parse(current.history_json) as Array<{ id: string }>;
    const incomingHistory = Array.isArray(req.body?.history)
      ? (req.body.history as Array<{ id: string }>)
      : [];
    const seenHist = new Set(prevHistory.map((h) => h.id));
    const mergedHistory = [
      ...prevHistory,
      ...incomingHistory.filter((h) => h && typeof h.id === 'string' && !seenHist.has(h.id)),
    ].slice(0, 500);

    const prevWrong = JSON.parse(current.wrong_book_json) as Record<string, unknown>;
    const incomingWrong =
      req.body?.wrongBook && typeof req.body.wrongBook === 'object'
        ? (req.body.wrongBook as Record<string, unknown>)
        : {};
    const mergedWrong = { ...incomingWrong, ...prevWrong };

    db.prepare(`
      UPDATE student_states
      SET history_json = ?, wrong_book_json = ?, legacy_claimed_at = ?, updated_at = ?
      WHERE owner_user_id = ?
    `).run(JSON.stringify(mergedHistory), JSON.stringify(mergedWrong), nowIso, nowIso, user.id);

    logAudit({
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'LEGACY_RECORDS_CLAIMED',
      targetId: backupId,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Claimed legacy records into owner ${user.id} (backup ${backupId}, merged history=${mergedHistory.length})`,
    });

    res.json({
      ok: true,
      backupId,
      mergedHistoryCount: mergedHistory.length,
      mergedWrongCount: Object.keys(mergedWrong).length,
    });
  });

  /* ==================== PARENT-STUDENT LINKING (SINGLE-USE EXPIRING INVITE CODES) ==================== */
  router.post(
    '/student/invite-code',
    requireAuth,
    requireRole(['STUDENT']),
    (req: AuthenticatedRequest, res) => {
      const student = req.authUser!;
      const rawCode = generateInviteCode();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + INVITE_CODE_TTL_MS).toISOString();

      // Invalidate any previous unused codes for hygiene
      db.prepare(
        'UPDATE parent_invite_codes SET used_at = ? WHERE student_id = ? AND used_at IS NULL'
      ).run(now.toISOString(), student.id);

      const inviteId = `inv_${crypto.randomUUID()}`;
      db.prepare(`
        INSERT INTO parent_invite_codes (id, student_id, code_hash, expires_at, used_at, used_by_parent_id, created_at)
        VALUES (?, ?, ?, ?, NULL, NULL, ?)
      `).run(inviteId, student.id, sha256Hex(rawCode), expiresAt, now.toISOString());

      logAudit({
        actorUserId: student.id,
        actorRole: student.role,
        eventType: 'INVITE_CODE_CREATED',
        targetId: inviteId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Student generated single-use parent link code (expires ${expiresAt})`,
      });

      res.status(201).json({
        inviteId,
        code: rawCode,
        expiresAt,
        ttlMinutes: 15,
      });
    }
  );

  router.get(
    '/student/links',
    requireAuth,
    requireRole(['STUDENT']),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(`
          SELECT l.id, l.parent_id, l.status, l.linked_at, u.display_name, u.email
          FROM parent_student_links l
          JOIN users u ON u.id = l.parent_id
          WHERE l.student_id = ? AND l.status = 'ACTIVE'
          ORDER BY l.linked_at DESC
        `)
        .all(req.authUser!.id) as Array<{
        id: string;
        parent_id: string;
        status: string;
        linked_at: string;
        display_name: string;
        email: string;
      }>;

      res.json({
        links: rows.map((r) => ({
          id: r.id,
          parentId: r.parent_id,
          parentName: r.display_name,
          parentEmail: r.email,
          linkedAt: r.linked_at,
        })),
      });
    }
  );

  router.post(
    '/parent/link',
    requireAuth,
    requireRole(['PARENT']),
    (req: AuthenticatedRequest, res) => {
      const parent = req.authUser!;
      const ip = getClientIp(req);
      const rawCode = sanitizeText(req.body?.code || '', 32).toUpperCase();
      if (!rawCode) {
        return res.status(400).json({ error: 'กรุณากรอกรหัสเชิญจากบัญชีนักเรียน' });
      }

      const codeHash = sha256Hex(rawCode);
      const nowIso = new Date().toISOString();

      let txOutcome:
        | { status: 'not_found' }
        | { status: 'used' }
        | { status: 'expired' }
        | { status: 'self_link' }
        | { status: 'already_linked'; linkId: string; studentId: string }
        | { status: 'linked'; linkId: string; studentId: string };

      db.exec('BEGIN IMMEDIATE');
      try {
        const invite = db
          .prepare('SELECT * FROM parent_invite_codes WHERE code_hash = ?')
          .get(codeHash) as
          | {
              id: string;
              student_id: string;
              expires_at: string;
              used_at: string | null;
            }
          | undefined;

        if (!invite) {
          db.exec('ROLLBACK');
          txOutcome = { status: 'not_found' };
        } else if (invite.student_id === parent.id) {
          db.exec('ROLLBACK');
          txOutcome = { status: 'self_link' };
        } else if (invite.used_at) {
          db.exec('ROLLBACK');
          txOutcome = { status: 'used' };
        } else if (new Date(invite.expires_at).getTime() <= Date.now()) {
          db.exec('ROLLBACK');
          txOutcome = { status: 'expired' };
        } else {
          const existingActive = db
            .prepare(
              "SELECT id FROM parent_student_links WHERE parent_id = ? AND student_id = ? AND status = 'ACTIVE'"
            )
            .get(parent.id, invite.student_id) as { id: string } | undefined;

          if (existingActive) {
            db.exec('COMMIT');
            txOutcome = {
              status: 'already_linked',
              linkId: existingActive.id,
              studentId: invite.student_id,
            };
          } else {
            // Atomic single-use claim: only 1 concurrent caller can match used_at IS NULL
            const claimRes = db
              .prepare(
                'UPDATE parent_invite_codes SET used_at = ?, used_by_parent_id = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?'
              )
              .run(nowIso, parent.id, invite.id, nowIso);

            if (Number(claimRes.changes) !== 1) {
              db.exec('ROLLBACK');
              txOutcome = { status: 'used' };
            } else {
              const existingRevoked = db
                .prepare(
                  "SELECT id FROM parent_student_links WHERE parent_id = ? AND student_id = ? AND status = 'REVOKED' ORDER BY linked_at DESC LIMIT 1"
                )
                .get(parent.id, invite.student_id) as { id: string } | undefined;

              let linkId: string;
              if (existingRevoked) {
                linkId = existingRevoked.id;
                db.prepare(
                  "UPDATE parent_student_links SET status = 'ACTIVE', linked_at = ?, revoked_at = NULL, revoked_by_user_id = NULL WHERE id = ?"
                ).run(nowIso, linkId);
              } else {
                linkId = `lnk_${crypto.randomUUID()}`;
                db.prepare(`
                  INSERT INTO parent_student_links (id, parent_id, student_id, status, linked_at)
                  VALUES (?, ?, ?, 'ACTIVE', ?)
                `).run(linkId, parent.id, invite.student_id, nowIso);
              }
              db.exec('COMMIT');
              txOutcome = { status: 'linked', linkId, studentId: invite.student_id };
            }
          }
        }
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }

      if (txOutcome.status === 'not_found') {
        logAudit({
          actorUserId: parent.id,
          actorRole: parent.role,
          eventType: 'PARENT_LINK_FAILED',
          status: 'FAILURE',
          ipAddress: ip,
          detail: 'Invalid parent invitation code',
        });
        return res.status(400).json({ error: 'รหัสเชิญไม่ถูกต้อง' });
      }
      if (txOutcome.status === 'self_link') {
        return res.status(400).json({ error: 'ไม่สามารถเชื่อมโยงบัญชีของตนเองได้' });
      }
      if (txOutcome.status === 'used') {
        return res.status(400).json({ error: 'รหัสเชิญนี้ถูกใช้งานไปแล้ว (ใช้ได้เพียงครั้งเดียว)' });
      }
      if (txOutcome.status === 'expired') {
        return res.status(400).json({ error: 'รหัสเชิญหมดอายุแล้ว กรุณาขอรหัสใหม่จากนักเรียน' });
      }
      if (txOutcome.status === 'already_linked') {
        return res.json({ ok: true, linkId: txOutcome.linkId, alreadyLinked: true });
      }

      const studentRow = db
        .prepare('SELECT id, display_name, username FROM users WHERE id = ?')
        .get(txOutcome.studentId) as { id: string; display_name: string; username: string };

      logAudit({
        actorUserId: parent.id,
        actorRole: parent.role,
        eventType: 'PARENT_STUDENT_LINKED',
        targetId: txOutcome.studentId,
        status: 'SUCCESS',
        ipAddress: ip,
        detail: `Parent ${parent.id} linked with Student ${txOutcome.studentId} (${txOutcome.linkId})`,
      });

      res.status(201).json({
        ok: true,
        linkId: txOutcome.linkId,
        student: {
          id: studentRow.id,
          displayName: studentRow.display_name,
          username: studentRow.username,
        },
      });
    }
  );

  router.get(
    '/parent/children',
    requireAuth,
    requireRole(['PARENT']),
    (req: AuthenticatedRequest, res) => {
      const parent = req.authUser!;
      const rows = db
        .prepare(`
          SELECT l.id as link_id, l.linked_at, u.id as student_id, u.username, u.display_name, u.last_login_at,
                 s.profile_json, s.history_json, s.daily_pretest_json, s.study_plan_json, s.wrong_book_json
          FROM parent_student_links l
          JOIN users u ON u.id = l.student_id
          LEFT JOIN student_states s ON s.owner_user_id = u.id
          WHERE l.parent_id = ? AND l.status = 'ACTIVE' AND u.status = 'ACTIVE'
          ORDER BY l.linked_at DESC
        `)
        .all(parent.id) as Array<{
        link_id: string;
        linked_at: string;
        student_id: string;
        username: string;
        display_name: string;
        last_login_at: string | null;
        profile_json: string | null;
        history_json: string | null;
        daily_pretest_json: string | null;
        study_plan_json: string | null;
        wrong_book_json: string | null;
      }>;

      const children = rows.map((r) => {
        const profile = r.profile_json
          ? JSON.parse(r.profile_json)
          : { name: r.display_name, grade: 'ป.6', targetSchool: '-', dailyGoalQuestions: 20 };
        const history = r.history_json ? JSON.parse(r.history_json) : [];
        const dailyPretest = r.daily_pretest_json ? JSON.parse(r.daily_pretest_json) : {};
        const studyPlan = r.study_plan_json ? JSON.parse(r.study_plan_json) : {};
        const wrongBook = r.wrong_book_json ? JSON.parse(r.wrong_book_json) : {};
        return {
          linkId: r.link_id,
          linkedAt: r.linked_at,
          studentId: r.student_id,
          username: r.username,
          displayName: r.display_name,
          lastLoginAt: r.last_login_at,
          profile,
          history,
          dailyPretest,
          studyPlan,
          wrongBook,
        };
      });

      res.json({ children });
    }
  );

  router.get(
    '/parent/children/:studentId/progress',
    requireAuth,
    requireRole(['PARENT']),
    (req: AuthenticatedRequest, res) => {
      const parent = req.authUser!;
      const studentId = String(req.params.studentId || '');
      const link = db
        .prepare(
          "SELECT id FROM parent_student_links WHERE parent_id = ? AND student_id = ? AND status = 'ACTIVE'"
        )
        .get(parent.id, studentId) as { id: string } | undefined;

      if (!link) {
        logAudit({
          actorUserId: parent.id,
          actorRole: parent.role,
          eventType: 'PARENT_IDOR_BLOCKED',
          targetId: studentId,
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Parent ${parent.id} tried to access unlinked student ${studentId}`,
        });
        return res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงข้อมูลนักเรียนที่ไม่ได้เชื่อมต่อกัน' });
      }

      const studentRow = db
        .prepare('SELECT id, username, display_name, last_login_at FROM users WHERE id = ?')
        .get(studentId) as { id: string; username: string; display_name: string; last_login_at: string | null } | undefined;

      if (!studentRow) {
        return res.status(404).json({ error: 'Student not found' });
      }
      ensureStudentStateRow(studentRow.id, studentRow.display_name);
      const state = db
        .prepare('SELECT * FROM student_states WHERE owner_user_id = ?')
        .get(studentId) as {
        profile_json: string;
        history_json: string;
        wrong_book_json: string;
        daily_pretest_json: string;
        study_plan_json: string;
        target_schools_json: string;
        updated_at: string;
      };

      res.json({
        linkId: link.id,
        student: {
          id: studentRow.id,
          username: studentRow.username,
          displayName: studentRow.display_name,
          lastLoginAt: studentRow.last_login_at,
        },
        profile: JSON.parse(state.profile_json),
        history: JSON.parse(state.history_json),
        wrongBook: JSON.parse(state.wrong_book_json),
        dailyPretest: JSON.parse(state.daily_pretest_json),
        studyPlan: JSON.parse(state.study_plan_json),
        targetSchools: JSON.parse(state.target_schools_json),
        updatedAt: state.updated_at,
      });
    }
  );

  router.put(
    '/parent/children/:studentId/goals',
    requireAuth,
    requireRole(['PARENT']),
    (req: AuthenticatedRequest, res) => {
      const parent = req.authUser!;
      const studentId = String(req.params.studentId || '');
      const link = db
        .prepare(
          "SELECT id FROM parent_student_links WHERE parent_id = ? AND student_id = ? AND status = 'ACTIVE'"
        )
        .get(parent.id, studentId) as { id: string } | undefined;

      if (!link) {
        logAudit({
          actorUserId: parent.id,
          actorRole: parent.role,
          eventType: 'PARENT_GOAL_IDOR_BLOCKED',
          targetId: studentId,
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Parent ${parent.id} tried to edit goals of unlinked student ${studentId}`,
        });
        return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขเป้าหมายของนักเรียนที่ไม่ได้เชื่อมต่อกัน' });
      }

      const state = db
        .prepare('SELECT profile_json, study_plan_json FROM student_states WHERE owner_user_id = ?')
        .get(studentId) as { profile_json: string; study_plan_json: string } | undefined;
      if (!state) return res.status(404).json({ error: 'Student state not found' });

      const profile = JSON.parse(state.profile_json);
      const studyPlan = JSON.parse(state.study_plan_json || '{}');

      const nowIso = new Date().toISOString();
      const effectiveFrom = getBangkokDateKey();

      if (typeof req.body?.targetSchool === 'string') {
        profile.targetSchool = sanitizeText(req.body.targetSchool, 100);
      }
      if (typeof req.body?.dailyGoalQuestions === 'number') {
        const previousDaily = Number(profile.dailyGoalQuestions) || 20;
        const nextDaily = Math.max(6, Math.min(100, Math.round(req.body.dailyGoalQuestions)));
        profile.dailyGoalQuestions = nextDaily;
        studyPlan.dailyTargetQuestions = nextDaily;
        if (nextDaily !== previousDaily || !profile.dailyGoalEffectiveFrom) {
          profile.dailyGoalEffectiveFrom = effectiveFrom;
          const prevHistory = Array.isArray(profile.goalHistory) ? profile.goalHistory : [];
          profile.goalHistory = [
            ...prevHistory.slice(-19),
            {
              type: 'daily',
              previousTarget: previousDaily,
              nextTarget: nextDaily,
              effectiveFrom,
              updatedAt: nowIso,
              updatedBy: 'parent',
            },
          ];
        }
      }
      if (typeof req.body?.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.examDate)) {
        studyPlan.examDate = normalizeCalendarDateYmd(req.body.examDate);
      }

      db.prepare(
        'UPDATE student_states SET profile_json = ?, study_plan_json = ?, updated_at = ? WHERE owner_user_id = ?'
      ).run(JSON.stringify(profile), JSON.stringify(studyPlan), nowIso, studentId);

      logAudit({
        actorUserId: parent.id,
        actorRole: parent.role,
        eventType: 'PARENT_UPDATED_GOALS',
        targetId: studentId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Parent updated study goals for student ${studentId}`,
      });

      res.json({ ok: true, profile, studyPlan });
    }
  );

  router.delete('/links/:linkId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const linkId = String(req.params.linkId || '');
    const link = db
      .prepare('SELECT id, parent_id, student_id, status FROM parent_student_links WHERE id = ?')
      .get(linkId) as
      | { id: string; parent_id: string; student_id: string; status: string }
      | undefined;

    if (!link) return res.status(404).json({ error: 'ไม่พบการเชื่อมต่อนี้' });

    const isOwner = link.parent_id === actor.id || link.student_id === actor.id;
    const isAdmin =
      actor.role === 'SUPER_ADMIN' ||
      (actor.role === 'ADMIN' &&
        (await checkAdminPermissionAsync(db, actor, 'canManageUsers')).allowed);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'ไม่มีสิทธิ์ยกเลิกการเชื่อมต่อของผู้อื่น' });
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      "UPDATE parent_student_links SET status = 'REVOKED', revoked_at = ?, revoked_by_user_id = ? WHERE id = ?"
    ).run(nowIso, actor.id, linkId);

    logAudit({
      actorUserId: actor.id,
      actorRole: actor.role,
      eventType: 'PARENT_LINK_REVOKED',
      targetId: linkId,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `Link ${linkId} (${link.parent_id} <-> ${link.student_id}) revoked`,
    });

    res.json({ ok: true });
  });

  /* ==================== SHARED QUESTIONS (ADMIN APPROVAL WORKFLOW) ==================== */
  router.get('/questions/shared', requireAuth, async (req: AuthenticatedRequest, res) => {
    const isAdmin =
      req.authUser!.role === 'SUPER_ADMIN' ||
      (req.authUser!.role === 'ADMIN' &&
        (await checkAdminPermissionAsync(db, req.authUser!, 'canManageQuestions')).allowed);
    const approvedRows = db
      .prepare("SELECT data_json FROM shared_questions WHERE review_status = 'approved' ORDER BY updated_at DESC")
      .all() as Array<{ data_json: string }>;

    const pendingRows = isAdmin
      ? (db
          .prepare("SELECT data_json FROM shared_questions WHERE review_status = 'pending_review' ORDER BY updated_at DESC")
          .all() as Array<{ data_json: string }>)
      : [];

    res.json({
      approved: approvedRows.map((r) => JSON.parse(r.data_json)),
      pending: pendingRows.map((r) => JSON.parse(r.data_json)),
    });
  });

  router.post(
    '/admin/questions/queue',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageQuestions'),
    (req: AuthenticatedRequest, res) => {
      const questions = Array.isArray(req.body?.questions) ? req.body.questions : [];
      if (questions.length === 0 || questions.length > 200) {
        return res.status(400).json({ error: 'Batch size must be between 1 and 200 questions' });
      }
      const nowIso = new Date().toISOString();
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO shared_questions (id, code, review_status, data_json, created_by_user_id, updated_at)
        VALUES (?, ?, 'pending_review', ?, ?, ?)
      `);
      let queued = 0;
      for (const q of questions) {
        if (!q || typeof q.id !== 'string' || typeof q.code !== 'string') continue;
        const info = stmt.run(q.id, q.code, JSON.stringify({ ...q, reviewStatus: 'pending_review' }), req.authUser!.id, nowIso);
        if (info.changes > 0) queued += 1;
      }

      logAudit({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        eventType: 'QUESTIONS_QUEUED',
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Queued ${queued} questions for review`,
      });
      res.status(201).json({ ok: true, queued });
    }
  );

  router.post(
    '/admin/questions/:questionId/approve',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageQuestions'),
    (req: AuthenticatedRequest, res) => {
      const qId = String(req.params.questionId || '');
      const row = db
        .prepare('SELECT data_json FROM shared_questions WHERE id = ?')
        .get(qId) as { data_json: string } | undefined;
      if (!row) return res.status(404).json({ error: 'Question not found in review queue' });
      const parsed = JSON.parse(row.data_json);
      const updated = { ...parsed, active: true, reviewStatus: 'approved' };
      db.prepare(
        "UPDATE shared_questions SET review_status = 'approved', data_json = ?, approved_by_user_id = ?, updated_at = ? WHERE id = ?"
      ).run(JSON.stringify(updated), req.authUser!.id, new Date().toISOString(), qId);

      logAudit({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        eventType: 'QUESTION_APPROVED',
        targetId: qId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Approved question ${updated.code}`,
      });
      res.json({ ok: true, question: updated });
    }
  );

  router.post(
    '/admin/questions/:questionId/reject',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageQuestions'),
    (req: AuthenticatedRequest, res) => {
      const qId = String(req.params.questionId || '');
      db.prepare(
        "UPDATE shared_questions SET review_status = 'rejected', updated_at = ? WHERE id = ?"
      ).run(new Date().toISOString(), qId);
      res.json({ ok: true });
    }
  );

  /* ==================== ADMIN & SUPER_ADMIN USER MANAGEMENT + SECURITY DASHBOARD ==================== */
  router.get(
    '/admin/users',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageUsers'),
    (_req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 500')
        .all() as unknown as DbUserRow[];
      res.json({ users: rows.map(toPublicUser) });
    }
  );

  router.patch(
    '/admin/users/:userId/status',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageUsers'),
    async (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const targetId = String(req.params.userId || '');
      const nextStatus = String(req.body?.status || '').toUpperCase() as AccountStatus;

      if (!['ACTIVE', 'SUSPENDED'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid status (must be ACTIVE or SUSPENDED)' });
      }
      if (targetId === actor.id) {
        return res.status(400).json({ error: 'ไม่สามารถระงับบัญชีของตนเองได้' });
      }

      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as
        | DbUserRow
        | undefined;
      if (!target) return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });

      // Only SUPER_ADMIN can suspend or reactivate ADMIN / SUPER_ADMIN
      if ((target.role === 'ADMIN' || target.role === 'SUPER_ADMIN') && actor.role !== 'SUPER_ADMIN') {
        logAudit({
          actorUserId: actor.id,
          actorRole: actor.role,
          eventType: 'ADMIN_STATUS_DENIED',
          targetId,
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: 'ADMIN attempted to change status of privileged account',
        });
        return res.status(403).json({ error: 'เฉพาะ SUPER_ADMIN เท่านั้นที่จัดการสถานะของ ADMIN ได้' });
      }

      const nowIso = new Date().toISOString();
      db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        nowIso,
        targetId
      );
      if (nextStatus === 'SUSPENDED') {
        db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
          nowIso,
          targetId
        );
      }

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as DbUserRow;
      logAudit({
        actorUserId: actor.id,
        actorRole: actor.role,
        eventType: nextStatus === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_ACTIVATED',
        targetId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Changed ${target.username} status to ${nextStatus}`,
      });

      res.json({ ok: true, user: toPublicUser(updated) });
    }
  );

  router.patch(
    '/admin/users/:userId/role',
    requireAuth,
    requireRole(['SUPER_ADMIN']),
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const targetId = String(req.params.userId || '');
      const nextRole = String(req.body?.role || '').toUpperCase() as UserRole;

      if (!['STUDENT', 'PARENT', 'ADMIN', 'SUPER_ADMIN'].includes(nextRole)) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as
        | DbUserRow
        | undefined;
      if (!target) return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });

      // Never allow demoting the last remaining active SUPER_ADMIN
      if (target.role === 'SUPER_ADMIN' && nextRole !== 'SUPER_ADMIN') {
        const superCount = db
          .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'")
          .get() as { cnt: number };
        if (superCount.cnt <= 1) {
          return res.status(400).json({ error: 'ไม่สามารถลดสิทธิ์ SUPER_ADMIN คนสุดท้ายในระบบได้' });
        }
      }

      const nowIso = new Date().toISOString();
      db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(
        nextRole,
        nowIso,
        targetId
      );
      if (nextRole === 'STUDENT') {
        ensureStudentStateRow(targetId, target.display_name);
      }

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as DbUserRow;
      logAudit({
        actorUserId: actor.id,
        actorRole: actor.role,
        eventType: 'ROLE_UPDATED',
        targetId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `SUPER_ADMIN changed ${target.username} role from ${target.role} to ${nextRole}`,
      });

      res.json({ ok: true, user: toPublicUser(updated) });
    }
  );

  router.post(
    '/admin/users',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageUsers'),
    async (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const rawUsername = String(req.body?.username || '');
      const rawEmail = String(req.body?.email || '');
      const rawDisplayName = sanitizeText(req.body?.displayName, 80);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const requestedRole = String(req.body?.role || 'STUDENT').toUpperCase() as UserRole;

      if (!['STUDENT', 'PARENT', 'ADMIN'].includes(requestedRole)) {
        return res
          .status(400)
          .json({ error: 'บทบาทที่อนุญาตให้สร้างได้คือ STUDENT, PARENT หรือ ADMIN เท่านั้น' });
      }
      if (requestedRole === 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
        logAudit({
          actorUserId: actor.id,
          actorRole: actor.role,
          eventType: 'ADMIN_CREATE_USER_DENIED',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: 'ADMIN attempted to create privileged ADMIN account',
        });
        return res
          .status(403)
          .json({ error: 'เฉพาะ SUPER_ADMIN เท่านั้นที่สร้างบัญชี ADMIN ได้' });
      }

      const usernameErr = validateUsername(rawUsername);
      if (usernameErr) return res.status(400).json({ error: usernameErr });
      const emailErr = validateEmail(rawEmail);
      if (emailErr) return res.status(400).json({ error: emailErr });
      const passErr = validatePasswordForRole(password, requestedRole);
      if (passErr) return res.status(400).json({ error: passErr });

      const username = normalizeUsername(rawUsername);
      const email = normalizeEmail(rawEmail);
      const displayName = rawDisplayName || username;

      const existing = db
        .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
        .get(username, email) as { id: string } | undefined;
      if (existing) {
        return res.status(409).json({ error: 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้งานในระบบแล้ว' });
      }

      const nowIso = new Date().toISOString();
      const userId = `usr_${crypto.randomUUID()}`;
      const hashed = await hashPasswordOrRespond(res, password);
      if (!hashed) return;
      const { hash, salt } = hashed;
      const recoveryKey = generateRecoveryKey();
      const recoveryKeyHash = sha256Hex(recoveryKey);

      db.prepare(
        `INSERT INTO users (
          id, username, email, display_name, role, status, auth_provider,
          password_hash, password_salt, recovery_key_hash, email_verified,
          parental_consent_accepted, parental_consent_at, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'password', ?, ?, ?, 1, 1, ?, ?, ?, ?)`
      ).run(
        userId,
        username,
        email,
        displayName,
        requestedRole,
        hash,
        salt,
        recoveryKeyHash,
        nowIso,
        nowIso,
        nowIso,
        nowIso
      );

      if (requestedRole === 'STUDENT') {
        ensureStudentStateRow(userId, displayName);
      }

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUserRow;
      logAudit({
        actorUserId: actor.id,
        actorRole: actor.role,
        eventType: 'ADMIN_CREATE_USER_WITH_PASSWORD',
        targetId: userId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `${actor.role} created ${requestedRole} account @${username} (${email})`,
      });

      res.status(201).json({ ok: true, user: toPublicUser(created) });
    }
  );

  router.patch(
    '/admin/users/:userId/password',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageUsers'),
    async (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const targetId = String(req.params.userId || '');
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as
        | DbUserRow
        | undefined;
      if (!target) return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });
      const passErr = validatePasswordForRole(newPassword, target.role);
      if (passErr) return res.status(400).json({ error: passErr });

      if (
        target.id !== actor.id &&
        (target.role === 'ADMIN' || target.role === 'SUPER_ADMIN') &&
        actor.role !== 'SUPER_ADMIN'
      ) {
        logAudit({
          actorUserId: actor.id,
          actorRole: actor.role,
          eventType: 'ADMIN_PASSWORD_CHANGE_DENIED',
          targetId,
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: 'ADMIN attempted to set password of another privileged account',
        });
        return res
          .status(403)
          .json({ error: 'เฉพาะ SUPER_ADMIN เท่านั้นที่แก้ไขรหัสผ่านของบัญชี ADMIN/SUPER_ADMIN อื่นได้' });
      }

      const nowIso = new Date().toISOString();
      const hashed = await hashPasswordOrRespond(res, newPassword);
      if (!hashed) return;
      const { hash, salt } = hashed;
      const nextProvider =
        target.auth_provider === 'google' ? 'hybrid' : target.auth_provider || 'password';

      db.prepare(
        `UPDATE users
         SET password_hash = ?, password_salt = ?, auth_provider = ?, updated_at = ?
         WHERE id = ?`
      ).run(hash, salt, nextProvider, nowIso, targetId);

      // Immediately revoke active sessions (preserve actor's own current session if self-updating)
      if (target.id === actor.id && req.authSessionId) {
        db.prepare(
          'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL'
        ).run(nowIso, targetId, req.authSessionId);
      } else {
        db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
          nowIso,
          targetId
        );
      }

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as unknown as DbUserRow;
      logAudit({
        actorUserId: actor.id,
        actorRole: actor.role,
        eventType: 'ADMIN_SET_USER_PASSWORD',
        targetId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `${actor.role} updated password for @${target.username} and revoked prior sessions`,
      });

      res.json({
        ok: true,
        user: toPublicUser(updated),
        message: `บันทึกรหัสผ่านใหม่ให้ @${target.username} เรียบร้อยแล้ว`,
      });
    }
  );

  router.get(
    '/admin/audit-logs',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageGovernance'),
    (_req: AuthenticatedRequest, res) => {
      const logs = db
        .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 200')
        .all();
      res.json({ logs });
    }
  );

  router.get(
    '/admin/security-summary',
    requireAuth,
    requireRole(['ADMIN', 'SUPER_ADMIN']),
    requirePerm('canManageGovernance'),
    (_req: AuthenticatedRequest, res) => {
      const nowIso = new Date().toISOString();
      const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      const suspendedUsers = (
        db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'SUSPENDED'").get() as { c: number }
      ).c;
      const activeSessions = (
        db
          .prepare('SELECT COUNT(*) as c FROM sessions WHERE revoked_at IS NULL AND expires_at > ?')
          .get(nowIso) as { c: number }
      ).c;
      const activeLinks = (
        db.prepare("SELECT COUNT(*) as c FROM parent_student_links WHERE status = 'ACTIVE'").get() as {
          c: number;
        }
      ).c;
      const blockedEvents24h = (
        db
          .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE status IN ('BLOCKED', 'FAILURE') AND timestamp > ?")
          .get(new Date(Date.now() - 86400000).toISOString()) as { c: number }
      ).c;
      const roleCounts = db
        .prepare('SELECT role, COUNT(*) as count FROM users GROUP BY role')
        .all() as Array<{ role: UserRole; count: number }>;

      // Non-sensitive metadata export for Admin Google Sheets Cloud Sync (STRICTLY NO passwords/hashes/tokens)
      const usersDirectory = (
        db.prepare('SELECT * FROM users ORDER BY created_at ASC').all() as unknown as DbUserRow[]
      ).map((u) => ({
        userId: u.id,
        username: u.username,
        displayName: u.display_name,
        role: u.role,
        status: u.status,
        authProvider: u.auth_provider,
        emailVerified: Boolean(u.email_verified),
        createdAt: u.created_at,
        lastLoginAt: u.last_login_at,
      }));

      const linksDirectory = db
        .prepare('SELECT id, parent_id, student_id, status, linked_at, revoked_at FROM parent_student_links')
        .all();

      const studentRecordsIndex = db
        .prepare('SELECT owner_user_id, legacy_claimed_at, updated_at FROM student_states')
        .all();

      const recentAuditForCloud = db
        .prepare('SELECT id, timestamp, actor_user_id, actor_role, event_type, status, detail FROM audit_logs ORDER BY timestamp DESC LIMIT 100')
        .all();

      res.json({
        summary: {
          totalUsers,
          suspendedUsers,
          activeSessions,
          activeLinks,
          blockedEvents24h,
          roleCounts,
        },
        cloudSyncMetadata: {
          usersDirectory,
          linksDirectory,
          studentRecordsIndex,
          recentAuditForCloud,
        },
      });
    }
  );

  /* ==================== DATA PROTECTION: EXPORT & ACCOUNT DELETION ==================== */
  router.get('/account/export', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const studentState = db
      .prepare('SELECT * FROM student_states WHERE owner_user_id = ?')
      .get(user.id) as Record<string, unknown> | undefined;
    const links = db
      .prepare('SELECT id, parent_id, student_id, status, linked_at, revoked_at FROM parent_student_links WHERE parent_id = ? OR student_id = ?')
      .all(user.id, user.id);

    logAudit({
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'DATA_EXPORTED',
      targetId: user.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: 'User exported personal account data (PDPA/GDPR self-service)',
    });

    res.json({
      exportedAt: new Date().toISOString(),
      account: toPublicUser(user),
      studentState: studentState
        ? {
            ownerUserId: user.id,
            profile: JSON.parse(String(studentState.profile_json)),
            history: JSON.parse(String(studentState.history_json)),
            wrongBook: JSON.parse(String(studentState.wrong_book_json)),
            dailyPretest: JSON.parse(String(studentState.daily_pretest_json)),
            studyPlan: JSON.parse(String(studentState.study_plan_json)),
            targetSchools: JSON.parse(String(studentState.target_schools_json)),
          }
        : null,
      links,
    });
  });

  router.post('/account/delete', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPhrase = typeof req.body?.confirmPhrase === 'string' ? req.body.confirmPhrase.trim() : '';

    if (user.role === 'SUPER_ADMIN') {
      const superCount = db
        .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'")
        .get() as { cnt: number };
      if (superCount.cnt <= 1) {
        return res.status(400).json({ error: 'ไม่สามารถลบบัญชี SUPER_ADMIN คนสุดท้ายในระบบได้' });
      }
    }

    if (user.password_hash && user.password_salt) {
      const passwordOk = await verifyPasswordOrRespond(
        res,
        password,
        user.password_hash,
        user.password_salt
      );
      if (passwordOk === null) return;
      if (!passwordOk) {
        return res.status(401).json({ error: 'รหัสผ่านยืนยันไม่ถูกต้อง' });
      }
    } else if (confirmPhrase !== 'DELETE_MY_ACCOUNT') {
      return res.status(400).json({ error: 'กรุณาพิมพ์ DELETE_MY_ACCOUNT เพื่อยืนยันการลบบัญชี' });
    }

    logAudit({
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'ACCOUNT_DELETED',
      targetId: user.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      detail: `User ${user.username} permanently deleted account and cascading personal data`,
    });

    // Cascades to sessions, verification_tokens, parent_invite_codes, parent_student_links, student_states
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    clearSessionCookie(res);

    res.json({ ok: true });
  });

  /* ==================== SQLITE → FIRESTORE SANITIZED MIGRATION EXPORT ==================== */
  router.get('/admin/sqlite-migration-export', async (req, res) => {
    const deploymentOwnerEmail = getDeploymentOwnerEmail();
    if (!deploymentOwnerEmail) {
      return res.status(403).json({
        error: 'ปิดการส่งออกข้อมูล migration แล้ว (ยังไม่ได้ตั้งค่าอีเมลเจ้าของระบบ)',
      });
    }
    const authHeader = req.headers.authorization || '';
    const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME] || '';
    const idToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : cookieToken;
    if (!idToken) {
      return res.status(401).json({ error: 'Session token required for migration export' });
    }
    try {
      const principal = await resolveFirebaseBearerPrincipal(idToken);
      if (principal.role !== 'SUPER_ADMIN' || principal.email.trim().toLowerCase() !== deploymentOwnerEmail) {
        logAudit({
          eventType: 'MIGRATION_EXPORT_DENIED',
          status: 'BLOCKED',
          ipAddress: getClientIp(req),
          detail: `Unauthorized migration export attempt by ${principal.email}`,
        });
        return res.status(403).json({ error: 'Only the deployment owner may export SQLite migration data' });
      }
    } catch {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const userRows = db
      .prepare('SELECT * FROM users ORDER BY created_at ASC')
      .all() as unknown as DbUserRow[];
    const stateRows = db
      .prepare('SELECT * FROM student_states')
      .all() as Array<Record<string, unknown>>;
    const linkRows = db
      .prepare('SELECT id, parent_id, student_id, status, linked_at FROM parent_student_links')
      .all() as Array<Record<string, unknown>>;
    const auditCountRow = db
      .prepare('SELECT COUNT(*) as cnt FROM audit_logs')
      .get() as { cnt: number };

    // Strictly sanitized payload: ZERO password hashes, salts, recovery hashes, or session tokens
    const sanitizedUsers = userRows.map((row) => ({
      ...toPublicUser(row),
      requiresPasswordReset: Boolean(row.password_hash) && row.auth_provider === 'password',
    }));

    const sanitizedStates = stateRows.map((row) => ({
      ownerUserId: String(row.owner_user_id),
      profile: JSON.parse(String(row.profile_json || '{}')),
      activeSessions: JSON.parse(String(row.active_sessions_json || '[]')),
      history: JSON.parse(String(row.history_json || '[]')),
      wrongBook: JSON.parse(String(row.wrong_book_json || '{}')),
      dailyPretest: JSON.parse(String(row.daily_pretest_json || '{}')),
      studyPlan: JSON.parse(String(row.study_plan_json || '{}')),
      targetSchools: JSON.parse(String(row.target_schools_json || '[]')),
      legacyClaimedAt: row.legacy_claimed_at ? String(row.legacy_claimed_at) : null,
    }));

    const sanitizedLinks = linkRows.map((row) => ({
      id: String(row.id),
      parentId: String(row.parent_id),
      studentId: String(row.student_id),
      status: String(row.status),
      linkedAt: String(row.linked_at),
    }));

    const payloadBody = {
      source: 'sqlite_auth_db',
      exportedAt: new Date().toISOString(),
      counts: {
        users: sanitizedUsers.length,
        studentStates: sanitizedStates.length,
        parentLinks: sanitizedLinks.length,
        auditLogs: auditCountRow.cnt,
      },
      users: sanitizedUsers,
      studentStates: sanitizedStates,
      parentLinks: sanitizedLinks,
    };

    const checksum = sha256Hex(JSON.stringify(payloadBody));
    return res.json({ ...payloadBody, checksum });
  });

  // V3.0.4 Server-Only Protected Question Bank & Secure Exam Engine API
  router.use(
    createSecureExamRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Full User Activity, Play/Pause History, Game Runs & Latest Screen Snapshot Monitor API
  router.use(
    createActivityMonitorRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Governance (Pretest/Curfew/Parent PIN/Settings/Announcements/CSV) + Server-Authoritative Economy & Game Sessions
  router.use(
    createGovernanceEconomyRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Real-Time Per-User Live Controls (Instant Lock, Per-User Game Access, Force-Close Game, Instant Alerts + SSE Hub)
  router.use(
    createUserControlRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Mandatory Math Fun Lab & 5-Stage Scaffolded Math Quest (Server-Authoritative Verification & Rewards)
  router.use(
    createMathFoundationRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Mandatory English Fun Lab & 5-Stage Scaffolded English Quest (Server-Authoritative Verification & Rewards)
  router.use(
    createEnglishFoundationRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Mandatory Science Fun Lab & 5-Stage Scaffolded Science Quest (Server-Authoritative Verification & Rewards)
  router.use(
    createScienceFoundationRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Admin Executive Analytics, Direct Parent Linking, Batch Approval, Reward Grants, Session Revocation & CSV Export
  router.use(
    createAdminCommandRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Daily Assignments, Formula Flashcards, Mental Math Sprint, Smart Mistake Fixer & Visual Science Labs
  router.use(
    createLearningSuiteRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Real-Time Multiplayer Arena (PvP 1v1, Classroom Tournament 30p, Team 2v2, 4-Tier AI Boss)
  const mpHub = createMultiplayerHub(db, {
    sessionCookieName: SESSION_COOKIE_NAME,
    googleTokenVerifier: options.googleTokenVerifier,
    firebasePrincipalResolver: options.firebasePrincipalResolver,
  });
  router.use(mpHub.router);
  options.onMultiplayerHubCreated?.(mpHub);

  // Offline Pack & Go Bundler (Summary + Verified Balanced Question Vault Export)
  router.use(
    createOfflinePackRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Printable A4 Exam Sheet + OMR Bubble Sheet + Role-Authorized Answer Key
  router.use(
    createPrintableExamRouter(db, {
      sessionCookieName: SESSION_COOKIE_NAME,
      googleTokenVerifier: options.googleTokenVerifier,
      firebasePrincipalResolver: options.firebasePrincipalResolver,
    })
  );

  // Catch-all JSON error handler for /api/* so unhandled route errors log
  // server-side and return a safe Thai JSON error instead of raw HTML 500.
  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    console.error(`[api] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    return res.status(500).json({
      error: serverErrorMessage(err, 'เซิร์ฟเวอร์ขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง'),
    });
  });

  return router;
}
