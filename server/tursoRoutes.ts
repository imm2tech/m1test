import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  adminListActiveSessions,
  adminRevokeSessions,
  bootstrapFirstSuperAdmin,
  claimOwnerPassword,
  createSession,
  loginWithPassword,
  recoverPasswordWithCode,
  registerWithPassword,
  resolveLoginAccountId,
  resolveSessionUser,
  revokeAllSessions,
  revokeSession,
  setUserPassword,
  verifyUserPassword,
  userHasPassword,
  verifySessionTokenSignature,
} from './tursoAuth.ts';
import {
  clearRateLimit,
  peekRateLimit,
  peekRateLimits,
  recordRateLimitHit,
  recordRateLimitHits,
} from './rateLimiter.ts';
import type { RateLimitRule } from './rateLimiter.ts';
import { publicErrorMessage, serverErrorMessage } from './publicError.ts';
import {
  buildLoginBuckets as buildLoginBucketKeys,
  isAuthenticatedButBlockedMessage,
  isLoginCredentialFailureMessage,
  loginAccountKey,
  rateLimitedMessage,
} from '../src/lib/loginRateLimitPolicy.ts';
import { getCurfewStatus, pauseStudentSessionsForCurfew } from './curfewService.ts';
import { getSystemSettings as getGovernanceSettings } from './governanceService.ts';
import { getOfflineAccessStatus, setOfflineAccessCode, verifyOfflineAccessCode } from './offlineAccessStore.ts';
import {
  claimLegacyRecords,
  getBootstrapStatus,
  getExamHistoryPage,
  getStudentState,
  getSystemSettings,
  getTursoUser,
  getVenueChecklist,
  saveVenueChecklistItem,
  importFirestoreBackup,
  listAnnouncements,
  saveStudentState,
} from './tursoStore.ts';
import type { FirestoreImportPayload, TursoAuthUser } from './tursoStore.ts';
import {
  adminResetUserPassword,
  adminDeleteUser,
  adminCreateUserRecord,
  adminSetUsername,
  adminSetUserEmail,
  adminGetAuditLogs,
  adminGetSecuritySummary,
  adminGetStudentInsight,
  adminListParentLinks,
  adminListUsers,
  adminSetParentLinkStatus,
  adminSetUserGrade,
  adminSetUserRole,
  adminSetUserPassword,
  adminSetUserAdminHidden,
  adminSetUserStatus,
  adminUpdateDisplayName,
  approveSharedQuestion,
  deleteAnnouncement,
  isAdminRole,
  listSharedQuestions,
  queueSharedQuestions,
  rejectSharedQuestion,
  saveAnnouncement,
  saveSystemSettings,
} from './tursoAdminStore.ts';
import {
  createStudentInviteCode,
  deleteMyAccount,
  exportMyAccountData,
  getParentChildren,
  getStudentLinks,
  linkParentWithCode,
  revokeParentStudentLink,
  updateParentChildGoals,
} from './tursoParentStore.ts';
import { listIntegrityEvents } from './tursoIntegrityStore.ts';
import {
  handleFunLabIntegrityEvent,
  handleFunLabIntegrityHeartbeat,
} from './funLabIntegrity.ts';
import { getSecondaryAdminPermissionsFromTurso } from './secondaryAdminService.ts';
import { isPreviewMockEnabled } from './previewEnv.ts';
import { ensurePreviewAccounts, findPreviewAccount } from './previewMode.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
import {
  clearGameArenaRun,
  getGameArenaProfile,
  getGameArenaRun,
  saveGameArenaProfile,
  saveGameArenaRun,
} from './tursoGameArenaStore.ts';

/**
 * Phase 3 Turso API. Mounted under /api by server/routes.ts.
 * Identity: our own session token (Bearer or smart_m1_sid cookie).
 * Role/status come from Turso users. No Firebase.
 */

interface TursoRequest extends Request {
  verified?: { sub: string };
  tursoUser?: TursoAuthUser;
  sessionToken?: string;
}

export interface TursoRouterOptions {
  // Kept for call-site compatibility; phase 3 ignores Firebase options.
  googleTokenVerifier?: unknown;
  db?: DatabaseSync;
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  const cookie = String(req.headers.cookie || '');
  const match = cookie.match(/(?:^|;\s*)smart_m1_sid=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto.split(',')[0].trim() === 'https' || process.env.NODE_ENV === 'production';
}

function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  expiresAt: string,
  rememberMe = true
): void {
  const https = isHttpsRequest(req);
  // rememberMe=false must be a browser-session cookie: a persistent
  // Expires cookie would keep the session alive on a shared computer
  // after the browser closes, even though the token storage was
  // session-only.
  const expiry = rememberMe ? `; Expires=${new Date(expiresAt).toUTCString()}` : '';
  const sameSiteAttrs = https ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `smart_m1_sid=${encodeURIComponent(token)}; HttpOnly; Path=/${sameSiteAttrs}${expiry}`
  );
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const sameSiteAttrs = https ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax';
  res.setHeader('Set-Cookie', `smart_m1_sid=; HttpOnly; Path=/${sameSiteAttrs}; Max-Age=0`);
}

export function createTursoRouter(options: TursoRouterOptions = {}): Router {
  const router = express.Router();
  void options;

  const clientIp = (req: TursoRequest): string =>
    // trust proxy = 1 (server.ts): req.ip is proxy-vouched. The first
    // X-Forwarded-For entry is client-spoofable and would bypass every
    // per-IP limiter below and fake the session IP shown to admins.
    String(req.ip || req.socket?.remoteAddress || 'unknown').trim().slice(0, 64);

  const requireFirebase = async (req: TursoRequest, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      const user = await resolveSessionUser(token, undefined, { userAgent: String(req.headers['user-agent'] || ''), ipAddress: clientIp(req) });
      if (!user) return res.status(401).json({ error: 'Invalid or expired session' });
      req.sessionToken = token;
      req.verified = { sub: user.id };
      req.tursoUser = user;
      return next();
    } catch (err) {
      return res.status(503).json({ error: err instanceof Error ? err.message : 'Turso unavailable' });
    }
  };

  const requireActiveUser = async (req: TursoRequest, res: Response, next: NextFunction) => {
    try {
      const user = await getTursoUser(req.verified!.sub);
      if (!user) return res.status(403).json({ error: 'ACCOUNT_NOT_PROVISIONED' });
      if (user.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Account is not active' });
      }
      req.tursoUser = user;
      return next();
    } catch (err) {
      return res.status(503).json({ error: err instanceof Error ? err.message : 'Turso unavailable' });
    }
  };

  const requireAdmin = async (req: TursoRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.tursoUser || (await getTursoUser(req.verified!.sub));
      if (!user || user.status !== 'ACTIVE' || !isAdminRole(user.role)) {
        return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ (ADMIN/SUPER_ADMIN) เท่านั้น' });
      }
      req.tursoUser = user;
      return next();
    } catch (err) {
      return res.status(503).json({ error: err instanceof Error ? err.message : 'Turso unavailable' });
    }
  };

  /**
   * Granular secondary-admin permission gate. SUPER_ADMIN always passes;
   * an ADMIN with no saved record keeps the legacy all-true defaults, but
   * restrictions saved by the SUPER_ADMIN (now durable in Turso) are
   * enforced here too, not only in the panels that already checked them.
   */
  const requirePermission =
    (key: SecondaryAdminPermissionKey) =>
    async (req: TursoRequest, res: Response, next: NextFunction) => {
      const user = req.tursoUser;
      if (!user) return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
      if (user.role === 'SUPER_ADMIN') return next();
      try {
        const perms = await getSecondaryAdminPermissionsFromTurso(user.id);
        if (perms && !perms[key]) {
          return res
            .status(403)
            .json({ error: 'บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์ส่วนนี้จากแอดมินหลัก' });
        }
        return next();
      } catch {
        return next();
      }
    };

  const handle =
    (fn: (req: TursoRequest, res: Response) => Promise<unknown>) =>
    async (req: TursoRequest, res: Response) => {
      try {
        await fn(req, res);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 429) {
          // Server-busy (e.g. scrypt queue full), not a wrong password:
          // answer a clear JSON 429 with the real wait. This path never
          // records a login failure bucket.
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil(Number((err as { retryAfterSeconds?: number })?.retryAfterSeconds) || 2)
          );
          res.setHeader('Retry-After', String(retryAfterSeconds));
          return res.status(429).json({
            error: rateLimitedMessage(retryAfterSeconds, 'ระบบกำลังประมวลผลคำขอจำนวนมาก'),
            code: 'RATE_LIMITED',
            retryAfterSeconds,
            retryAfterSec: retryAfterSeconds,
          });
        }
        if (status === 409) {
          return res.status(409).json({
            error: 'VERSION_CONFLICT',
            currentVersion: (err as { currentVersion?: number }).currentVersion,
          });
        }
        const rawMessage = err instanceof Error ? err.message : 'Internal error';
        if (/unique constraint/i.test(rawMessage)) {
          return res
            .status(409)
            .json({ error: 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น' });
        }
        const message = rawMessage;
        const code = /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง|รหัสผ่านเดิมไม่ถูกต้อง|รหัสผ่านไม่ถูกต้อง|รหัสกู้คืนไม่ถูกต้อง/.test(message)
          ? 401
          : /รหัสตั้งค่าครั้งแรกไม่ถูกต้อง/.test(message)
            ? 403
            : /ถูกใช้แล้ว|มีบัญชีอยู่แล้ว/.test(message)
              ? 409
              : /ถูกระงับ|อนุญาตเฉพาะ|ตั้งค่า SUPER_ADMIN|เฉพาะ|ไม่สามารถ|อยู่ระหว่างรอ|รอผู้ดูแลระบบอนุมัติ/.test(message)
                ? 403
                : /ไม่พบ/.test(message)
                  ? 404
                  : /กรุณา|ต้องมี|ต้องไม่|ไม่ถูกต้อง|รูปแบบ|ระดับชั้น|สถานะบัญชี|บทบาท|ชื่อแสดงผล|ข้อมูลบัญชี|venueId|เดาง่าย|อย่างน้อย/.test(message)
                    ? 400
                    : 500;
        const safeMessage =
          code >= 500
            ? serverErrorMessage(err, 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง')
            : publicErrorMessage(err, 'ไม่สามารถดำเนินการได้ กรุณาตรวจสอบข้อมูลอีกครั้ง');
        return res.status(code).json({ error: safeMessage });
      }
    };

  // Login rules/buckets live in src/lib/loginRateLimitPolicy.ts:
  // account+IP pair first (two children / shared Pages-proxy IP never
  // share a counter across accounts), higher account-only guard for
  // distributed guessing. Only real credential failures are recorded.
  const REGISTER_IP_RULE: RateLimitRule = { limit: 21, windowMs: 10 * 60_000 };
  const BOOTSTRAP_IP_RULE: RateLimitRule = { limit: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 };
  const SET_PASSWORD_RULE: RateLimitRule = { limit: 10, windowMs: 5 * 60_000, lockMs: 2 * 60_000 };
  const OFFLINE_CODE_RULE: RateLimitRule = { limit: 10, windowMs: 5 * 60_000, lockMs: 2 * 60_000 };
  const PARENT_INVITE_RULE: RateLimitRule = { limit: 11, windowMs: 60 * 60_000 };
  const PARENT_LINK_RULE: RateLimitRule = { limit: 10, windowMs: 10 * 60_000, lockMs: 5 * 60_000 };
  const ACCOUNT_DELETE_RULE: RateLimitRule = { limit: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 };
  const RECOVERY_CODE_RULE: RateLimitRule = { limit: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 };
  // Cloud sync has its OWN bucket, keyed by user — never the login
  // buckets, so syncing can never lock a child out of logging in.
  const SYNC_RULE: RateLimitRule = { limit: 181, windowMs: 60_000, lockMs: 30_000 };

  const sendRateLimited = (res: Response, retryAfterSeconds: number, prefix = 'พยายามเข้าสู่ระบบผิดหลายครั้ง'): void => {
    const secs = Math.max(1, Math.ceil(retryAfterSeconds));
    res.setHeader('Retry-After', String(secs));
    res.status(429).json({
      error: rateLimitedMessage(secs, prefix),
      code: 'RATE_LIMITED',
      retryAfterSeconds: secs,
      retryAfterSec: secs,
    });
  };

  const buildLoginBuckets = async (req: TursoRequest, identifier: string) => {
    const uid = await resolveLoginAccountId(identifier);
    return buildLoginBucketKeys(clientIp(req), loginAccountKey(uid, identifier));
  };

  const isCredentialFailure = (err: unknown): boolean =>
    err instanceof Error && isLoginCredentialFailureMessage(err.message);

  // AI Studio Preview / local mock accounts. The gate is re-checked
  // on every request: with Turso or Render env present (the real
  // site) status reports previewMode=false and login answers 404,
  // so mock accounts can never appear or sign in there.
  router.get('/preview/status', handle(async (_req, res) => {
    if (!isPreviewMockEnabled()) {
      res.json({ previewMode: false, accounts: [] });
      return;
    }
    const accounts = await ensurePreviewAccounts();
    res.json({
      previewMode: true,
      accounts: accounts.map((a) => ({
        username: a.username,
        labelTh: a.labelTh,
        role: a.role,
        gradeLevel: a.gradeLevel,
      })),
    });
  }));

  router.post('/preview/login', handle(async (req, res) => {
    if (!isPreviewMockEnabled()) {
      res.status(404).json({ error: 'ไม่พบเส้นทางนี้' });
      return;
    }
    const account = findPreviewAccount(String(req.body?.username || ''));
    if (!account) {
      res.status(404).json({ error: 'ไม่พบบัญชีจำลองนี้' });
      return;
    }
    await ensurePreviewAccounts();
    const user = await getTursoUser(account.uid);
    if (!user || user.status !== 'ACTIVE') {
      res.status(503).json({ error: 'บัญชีจำลองยังไม่พร้อม กรุณาลองใหม่อีกครั้ง' });
      return;
    }
    const session = await createSession(user.id, true, undefined, {
      userAgent: String(req.headers['user-agent'] || ''),
      ipAddress: clientIp(req),
    });
    setSessionCookie(req, res, session.token, session.expiresAt, true);
    res.json({ token: session.token, expiresAt: session.expiresAt, user });
  }));

  router.post('/auth/login', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    const rememberMe = req.body?.rememberMe === true;
    if (!identifier.trim() || !String(req.body?.password || '')) {
      // Empty form is not a password guess; never count it.
      res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
      return;
    }
    const buckets = await buildLoginBuckets(req, identifier);
    const peek = await peekRateLimits(buckets);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds);
      return;
    }
    let result;
    try {
      result = await loginWithPassword(
        identifier,
        String(req.body?.password || ''),
        rememberMe,
        undefined,
        { userAgent: String(req.headers['user-agent'] || ''), ipAddress: clientIp(req) }
      );
    } catch (err) {
      if (isCredentialFailure(err)) {
        const hit = await recordRateLimitHits(buckets);
        if (!hit.allowed) {
          sendRateLimited(res, hit.retryAfterSeconds);
          return;
        }
      } else if (err instanceof Error && isAuthenticatedButBlockedMessage(err.message)) {
        // Password was correct; the block is administrative, so earlier
        // typo failures should not keep the child locked out.
        await Promise.all(buckets.map((b) => clearRateLimit(b.bucket)));
      }
      throw err;
    }
    // Successful login clears every failure bucket for this account+IP.
    await Promise.all(buckets.map((b) => clearRateLimit(b.bucket)));
    // Whole-system per-student curfew: a student inside their curfew
    // window cannot log in at all (server Bangkok time). The fresh
    // session is revoked so the token cannot be used elsewhere.
    if (options.db && result.user.role === 'STUDENT') {
      const settings = getGovernanceSettings(options.db);
      const curfew = getCurfewStatus(options.db, {
        uid: result.user.id,
        role: result.user.role,
        masterEnabled: settings.curfewEnabled,
        defaultStartTime: `${String(settings.curfewStartHour).padStart(2, '0')}:00`,
      });
      if (curfew.activeNow) {
        pauseStudentSessionsForCurfew(options.db, result.user.id);
        await revokeSession(result.token).catch(() => undefined);
        clearSessionCookie(req, res);
        res.status(403).json({ error: curfew.messageTh, code: 'CURFEW_ACTIVE', curfew });
        return;
      }
    }
    setSessionCookie(req, res, result.token, result.expiresAt, rememberMe);
    res.json(result);
  }));

  router.post('/auth/register', handle(async (req, res) => {
    const bucket = `register:ip:${clientIp(req)}`;
    const hit = await recordRateLimitHit(bucket, REGISTER_IP_RULE);
    if (!hit.allowed) {
      sendRateLimited(res, hit.retryAfterSeconds, 'สมัครสมาชิกบ่อยเกินไป');
      return;
    }
    res.json(await registerWithPassword(req.body || {}));
  }));

  router.post('/auth/bootstrap-super-admin', handle(async (req, res) => {
    const bucket = `bootstrap:ip:${clientIp(req)}`;
    const peek = await peekRateLimit(bucket, BOOTSTRAP_IP_RULE);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds, 'กรอกรหัสตั้งค่าครั้งแรกผิดหลายครั้ง');
      return;
    }
    let result;
    try {
      result = await bootstrapFirstSuperAdmin(
        {
          username: String(req.body?.username || ''),
          email: String(req.body?.email || ''),
          displayName: String(req.body?.displayName || ''),
          password: String(req.body?.password || ''),
          bootstrapSecret:
            typeof req.body?.bootstrapSecret === 'string' ? req.body.bootstrapSecret : undefined,
        },
        undefined,
        { userAgent: String(req.headers['user-agent'] || ''), ipAddress: clientIp(req) }
      );
    } catch (err) {
      if (err instanceof Error && /รหัสตั้งค่าครั้งแรกไม่ถูกต้อง/.test(err.message)) {
        const hit = await recordRateLimitHit(bucket, BOOTSTRAP_IP_RULE);
        if (!hit.allowed) {
          sendRateLimited(res, hit.retryAfterSeconds, 'กรอกรหัสตั้งค่าครั้งแรกผิดหลายครั้ง');
          return;
        }
      }
      throw err;
    }
    await clearRateLimit(bucket);
    setSessionCookie(req, res, result.token, result.expiresAt, true);
    res.status(201).json(result);
  }));

  router.post('/auth/claim-owner-password', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    const buckets = await buildLoginBuckets(req, identifier);
    const peek = await peekRateLimits(buckets);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds);
      return;
    }
    let result;
    try {
      result = await claimOwnerPassword(
        identifier,
        String(req.body?.setupCode || ''),
        String(req.body?.newPassword || '')
      );
    } catch (err) {
      if (isCredentialFailure(err)) {
        const hit = await recordRateLimitHits(buckets);
        if (!hit.allowed) {
          sendRateLimited(res, hit.retryAfterSeconds);
          return;
        }
      }
      throw err;
    }
    await Promise.all(buckets.map((b) => clearRateLimit(b.bucket)));
    setSessionCookie(req, res, result.token, result.expiresAt, true);
    res.json(result);
  }));

  router.post('/auth/logout', handle(async (req, res) => {
    const token = bearerToken(req);
    if (token) await revokeSession(token);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  }));

  router.get('/auth/me', requireFirebase, handle(async (req, res) => {
    res.json({ user: req.tursoUser });
  }));

  router.post('/auth/set-password', requireFirebase, handle(async (req, res) => {
    const user = req.tursoUser!;
    if (user.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'บัญชีนี้ไม่ได้เปิดใช้งาน' });
    }
    const current = String(req.body?.currentPassword || '');
    if ((await userHasPassword(user.id)) && !current) {
      throw new Error('กรุณากรอกรหัสผ่านเดิมเพื่อยืนยันตัวตนก่อนเปลี่ยนรหัสผ่าน');
    }
    if (current) {
      const bucket = `set-password:user:${user.id}`;
      const peek = await peekRateLimit(bucket, SET_PASSWORD_RULE);
      if (!peek.allowed) {
        sendRateLimited(res, peek.retryAfterSeconds, 'กรอกรหัสผ่านเดิมผิดหลายครั้ง');
        return;
      }
      if (!(await verifyUserPassword(user.id, current))) {
        const hit = await recordRateLimitHit(bucket, SET_PASSWORD_RULE);
        if (!hit.allowed) {
          sendRateLimited(res, hit.retryAfterSeconds, 'กรอกรหัสผ่านเดิมผิดหลายครั้ง');
          return;
        }
        throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
      }
      await clearRateLimit(bucket);
      if (String(req.body?.newPassword || '') === current) {
        throw new Error('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิมหรือรหัสชั่วคราว กรุณาตั้งรหัสของตนเอง');
      }
    }
    await setUserPassword(user.id, String(req.body?.newPassword || ''), undefined, {
      mustChangePassword: false,
    });
    clearSessionCookie(req, res);
    res.json({ ok: true, message: 'ตั้งรหัสผ่านใหม่สำเร็จ กรุณาเข้าสู่ระบบอีกครั้ง' });
  }));

  // Own sessions (Turso). These shadow the legacy SQLite handlers in
  // routes.ts, which reported success while revoking nothing real.
  router.get('/auth/sessions', requireFirebase, handle(async (req, res) => {
    const sessions = (await adminListActiveSessions()).filter(
      (s) => s.userId === req.tursoUser!.id
    );
    const currentSessionId = verifySessionTokenSignature(req.sessionToken || '')?.sid || '';
    res.json({
      sessions: sessions.map((s) => ({ ...s, current: s.id === currentSessionId })),
      currentSessionId,
    });
  }));

  router.post('/auth/revoke-all-sessions', requireFirebase, handle(async (req, res) => {
    await revokeAllSessions(req.tursoUser!.id);
    clearSessionCookie(req, res);
    res.json({ ok: true, message: 'ออกจากระบบทุกอุปกรณ์แล้ว กรุณาเข้าสู่ระบบอีกครั้ง' });
  }));

  // Phase 3 has no email verification / email password reset. Answer
  // here so the legacy SQLite handlers (separate ephemeral account
  // table) are never reached.
  const legacyAuthGone = (_req: TursoRequest, res: Response) =>
    res.status(410).json({
      error: 'ระบบใหม่ไม่มีลิงก์ยืนยันอีเมลหรือรีเซ็ตรหัสผ่านทางอีเมล กรุณาให้ผู้ดูแลระบบตั้งรหัสผ่านใหม่ให้',
    });
  router.post('/auth/request-email-verification', legacyAuthGone);
  router.post('/auth/verify-email', legacyAuthGone);
  // No self-service reset by username/email: an admin must issue a
  // one-time recovery code first (Admin Center), then it is redeemed
  // here. Guessing a username alone can never reset a password.
  router.post('/auth/request-password-reset', legacyAuthGone);
  router.post('/auth/reset-password', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    const uid = await resolveLoginAccountId(identifier).catch(() => null);
    const buckets = [
      { bucket: `recovery:pair:${clientIp(req)}:${uid ? `uid:${uid}` : `id:${identifier.trim().toLowerCase()}`}`, rule: RECOVERY_CODE_RULE },
      { bucket: `recovery:account:${uid ? `uid:${uid}` : `id:${identifier.trim().toLowerCase()}`}`, rule: RECOVERY_CODE_RULE },
    ];
    const peek = await peekRateLimits(buckets);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds, 'กรอกรหัสกู้คืนผิดหลายครั้ง');
      return;
    }
    try {
      const result = await recoverPasswordWithCode(
        identifier,
        String(req.body?.recoveryCode || ''),
        String(req.body?.newPassword || '')
      );
      await Promise.all(buckets.map((b) => clearRateLimit(b.bucket)));
      res.json(result);
    } catch (err) {
      if (err instanceof Error && /รหัสกู้คืนไม่ถูกต้อง/.test(err.message)) {
        const hit = await recordRateLimitHits(buckets);
        if (!hit.allowed) {
          sendRateLimited(res, hit.retryAfterSeconds, 'กรอกรหัสกู้คืนผิดหลายครั้ง');
          return;
        }
      }
      throw err;
    }
  }));

  // Username -> email lookup is retired: phase 3 logs in with the
  // username directly, so handing the account email to anyone who
  // knows a username is a needless PII leak.
  router.post('/auth/username-lookup', (_req, res) => {
    res.status(410).json({
      error: 'เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่านได้โดยตรง ไม่ต้องใช้อีเมล',
    });
  });

  router.post(
    '/auth/resolve-profile',
    requireFirebase,
    handle(async (req, res) => {
      const user = req.tursoUser!;
      if (user.status === 'SUSPENDED') {
        return res.json({ user: null, message: 'บัญชีนี้ถูกระงับการใช้งาน' });
      }
      if (user.status !== 'ACTIVE') {
        return res.json({ user: null, requiresAdminApproval: true, message: 'บัญชีอยู่ระหว่างรอผู้ดูแลระบบอนุมัติ' });
      }
      res.json({ user });
    })
  );

  router.get(
    '/bootstrap-status',
    handle(async (_req, res) => {
      res.json(await getBootstrapStatus());
    })
  );

  router.post(
    '/bootstrap/claim-owner',
    requireFirebase,
    handle(async (req, res) => {
      // Phase 3: owner already exists in Turso; first password is set via
      // /auth/claim-owner-password with OWNER_SETUP_CODE.
      res.json({ user: req.tursoUser });
    })
  );

  router.get(
    '/student-state',
    requireFirebase,
    requireActiveUser,
    handle(async (req, res) => {
      const limit = Number(req.query.historyLimit || 100);
      res.json(await getStudentState(req.verified!.sub, limit));
    })
  );

  router.get(
    '/student-state/history',
    requireFirebase,
    requireActiveUser,
    handle(async (req, res) => {
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
      const limit = Number(req.query.limit || 100);
      res.json(await getExamHistoryPage(req.verified!.sub, cursor, limit));
    })
  );

  router.put(
    '/student-state',
    requireFirebase,
    requireActiveUser,
    handle(async (req, res) => {
      const hit = await recordRateLimitHit(`sync:v1:${req.verified!.sub}`, SYNC_RULE);
      if (!hit.allowed) {
        res.setHeader('Retry-After', String(hit.retryAfterSeconds));
        return res.status(429).json({
          error: 'ซิงก์ข้อมูลถี่เกินไปชั่วคราว ระบบจะลองซิงก์ใหม่อัตโนมัติ',
          code: 'SYNC_RATE_LIMITED',
          retryAfterSeconds: hit.retryAfterSeconds,
        });
      }
      const result = await saveStudentState(req.verified!.sub, req.body || {});
      res.json(result);
    })
  );

  router.post(
    '/student-state/claim-legacy',
    requireFirebase,
    requireActiveUser,
    handle(async (req, res) => {
      if (!req.body?.ownershipConfirmed) {
        return res.status(400).json({ error: 'กรุณายืนยันความเป็นเจ้าของข้อมูลก่อนโอนย้าย' });
      }
      res.json(await claimLegacyRecords(req.verified!.sub, req.body));
    })
  );

  router.get('/offline-access/status', handle(async (_req, res) => {
    res.json(await getOfflineAccessStatus());
  }));
  router.post('/offline-access/verify', handle(async (req, res) => {
    const bucket = `offline-access:ip:${clientIp(req)}`;
    const peek = await peekRateLimit(bucket, OFFLINE_CODE_RULE);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds, 'กรอกรหัสออฟไลน์ผิดหลายครั้ง');
      return;
    }
    const result = await verifyOfflineAccessCode(String(req.body?.code || ''));
    if (result === 'not_configured') return res.status(404).json({ error: 'ผู้ดูแลระบบยังไม่ได้ตั้งรหัสออฟไลน์ กรุณาล็อกอินเป็นแอดมินแล้วตั้งรหัสใน Admin Center ก่อน', configured: false });
    if (result !== 'ok') {
      const hit = await recordRateLimitHit(bucket, OFFLINE_CODE_RULE);
      if (!hit.allowed) {
        sendRateLimited(res, hit.retryAfterSeconds, 'กรอกรหัสออฟไลน์ผิดหลายครั้ง');
        return;
      }
      return res.status(401).json({ error: 'รหัสออฟไลน์ไม่ถูกต้อง', configured: true });
    }
    await clearRateLimit(bucket);
    res.json({ ok: true, configured: true });
  }));
  router.post('/admin/offline-access-code', requireFirebase, requireAdmin, requirePermission('canManageGovernance'), handle(async (req, res) => {
    res.json(await setOfflineAccessCode(req.tursoUser!, String(req.body?.code || '')));
  }));

  router.get(
    '/system-settings',
    requireFirebase,
    handle(async (_req, res) => {
      res.json(await getSystemSettings());
    })
  );

  router.get(
    '/venue-checklist',
    requireFirebase,
    handle(async (req, res) => {
      res.json({ checklist: await getVenueChecklist(req.verified!.sub) });
    })
  );

  router.put(
    '/venue-checklist',
    requireFirebase,
    handle(async (req, res) => {
      res.json({
        checklist: await saveVenueChecklistItem(req.verified!.sub, req.body || {}),
      });
    })
  );

  router.get(
    '/announcements',
    requireFirebase,
    handle(async (req, res) => {
      const includeInactive = req.query.includeInactive === '1';
      if (includeInactive) {
        const user = await getTursoUser(req.verified!.sub);
        if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
          return res.status(403).json({ error: 'Admin only' });
        }
      }
      res.json({ announcements: await listAnnouncements(includeInactive) });
    })
  );

  // Restore-after-cutover import. SUPER_ADMIN only, merge by id, idempotent.
  router.post(
    '/admin/import-firestore',
    requireFirebase,
    handle(async (req, res) => {
      const user = await getTursoUser(req.verified!.sub);
      if (!user || user.role !== 'SUPER_ADMIN' || user.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'SUPER_ADMIN only' });
      }
      const counts = await importFirestoreBackup((req.body || {}) as FirestoreImportPayload);
      res.json({ ok: true, counts });
    })
  );

  /* ===== Fun Lab integrity (เกณฑ์เดียวกับข้อสอบหลัก บันทึกลง integrity_events) ===== */

  router.post('/fun-lab/integrity-event', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const result = await handleFunLabIntegrityEvent(req.tursoUser!.id, req.body || {});
    res.json({
      ok: result.ok,
      cancelled: result.cancel,
      reasonCode: result.reasonCode,
      reasonTh: result.reasonTh,
    });
  }));

  router.post('/fun-lab/integrity-heartbeat', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const result = await handleFunLabIntegrityHeartbeat({
      uid: req.tursoUser!.id,
      context: req.body?.context,
      instanceId: req.body?.instanceId,
      counts: req.body?.counts,
    });
    res.json({
      ok: result.ok,
      concurrent: result.concurrent,
      concurrentCount: result.concurrentCount,
      warningTh: result.warningTh,
      cancelled: result.cancel,
      reasonCode: result.reasonCode,
      reasonTh: result.reasonTh,
    });
  }));

  router.get('/admin/integrity-events', requireFirebase, requireAdmin, handle(async (_req, res) => {
    res.json({ events: await listIntegrityEvents(100) });
  }));

  /* ==================== PHASE 2 ADMIN ==================== */

  router.get('/admin/sessions', requireFirebase, requireAdmin, handle(async (req, res) => {
    const sessions = await adminListActiveSessions();
    res.json({ sessions, currentUserId: req.tursoUser!.id, currentSessionId: verifySessionTokenSignature(req.sessionToken || '')?.sid || '' });
  }));

  router.post('/admin/sessions/revoke', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    const sessionId = String(req.body?.sessionId || '').trim() || undefined;
    const targetUserId = String(req.body?.targetUserId || '').trim() || undefined;
    if (!sessionId && !targetUserId) return res.status(400).json({ error: 'ระบุเซสชันหรือผู้ใช้ที่ต้องการบังคับออก' });
    const revokedCount = await adminRevokeSessions({ sessionId, targetUserId }, undefined, {
      id: req.tursoUser!.id,
      role: req.tursoUser!.role,
      currentSessionId: verifySessionTokenSignature(req.sessionToken || '')?.sid || '',
    });
    res.json({ ok: true, revokedCount });
  }));

  router.get('/admin/users', requireFirebase, requireAdmin, handle(async (_req, res) => {
    res.json(await adminListUsers());
  }));

  router.post('/admin/users/:uid/status', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUserStatus(req.tursoUser!, req.params.uid, req.body?.status));
  }));

  router.post('/admin/users/:uid/admin-hidden', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUserAdminHidden(req.tursoUser!, req.params.uid, req.body?.hidden));
  }));

  router.post('/admin/users/:uid/role', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetUserRole(req.tursoUser!, req.params.uid, req.body?.role));
  }));

  router.post('/admin/users/:uid/grade', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUserGrade(req.tursoUser!, req.params.uid, req.body?.gradeLevel));
  }));

  router.post('/admin/users/:uid/display-name', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminUpdateDisplayName(req.tursoUser!, req.params.uid, req.body?.displayName));
  }));

  router.post('/admin/users/:uid/password-reset', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminResetUserPassword(req.tursoUser!, req.params.uid, {
      mode: String(req.body?.mode || 'temporary'),
      newPassword: typeof req.body?.newPassword === 'string' ? req.body.newPassword : undefined,
    }));
  }));

  router.delete('/admin/users/:uid', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminDeleteUser(req.tursoUser!, req.params.uid));
  }));

  router.post('/admin/users/:uid/set-password', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUserPassword(req.tursoUser!, req.params.uid, String(req.body?.newPassword || '')));
  }));

  router.post('/admin/users/create-record', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminCreateUserRecord(req.tursoUser!, req.body || {}));
  }));

  router.post('/admin/users/:uid/username', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUsername(req.tursoUser!, req.params.uid, req.body?.username));
  }));

  router.post('/admin/users/:uid/email', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUserEmail(req.tursoUser!, req.params.uid, req.body?.email));
  }));

  router.get('/admin/audit-logs', requireFirebase, requireAdmin, handle(async (_req, res) => {
    res.json(await adminGetAuditLogs());
  }));

  router.get('/admin/security-summary', requireFirebase, requireAdmin, handle(async (_req, res) => {
    res.json(await adminGetSecuritySummary());
  }));

  router.get('/admin/parent-links', requireFirebase, requireAdmin, handle(async (_req, res) => {
    res.json(await adminListParentLinks());
  }));

  router.post('/admin/parent-links/:linkId/status', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetParentLinkStatus(req.tursoUser!, req.params.linkId, req.body?.status));
  }));

  router.get('/admin/students/:uid/insight', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminGetStudentInsight(req.params.uid));
  }));

  router.get('/shared-questions', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const includePending = isAdminRole(req.tursoUser?.role);
    res.json(await listSharedQuestions(includePending));
  }));

  router.post('/admin/shared-questions/queue', requireFirebase, requireAdmin, requirePermission('canManageQuestions'), handle(async (req, res) => {
    res.json(await queueSharedQuestions(req.tursoUser!, req.body?.questions || []));
  }));

  router.post('/admin/shared-questions/:id/approve', requireFirebase, requireAdmin, requirePermission('canManageQuestions'), handle(async (req, res) => {
    res.json(await approveSharedQuestion(req.tursoUser!, req.params.id));
  }));

  router.post('/admin/shared-questions/:id/reject', requireFirebase, requireAdmin, requirePermission('canManageQuestions'), handle(async (req, res) => {
    res.json(await rejectSharedQuestion(req.tursoUser!, req.params.id));
  }));

  router.put('/system-settings', requireFirebase, requireAdmin, requirePermission('canManageGovernance'), handle(async (req, res) => {
    res.json(await saveSystemSettings(req.tursoUser!, req.body || {}));
  }));

  router.post('/admin/announcements', requireFirebase, requireAdmin, requirePermission('canManageGovernance'), handle(async (req, res) => {
    res.json(await saveAnnouncement(req.tursoUser!, req.body || {}));
  }));

  router.delete('/admin/announcements/:id', requireFirebase, requireAdmin, requirePermission('canManageGovernance'), handle(async (req, res) => {
    res.json(await deleteAnnouncement(req.tursoUser!, req.params.id));
  }));

  /* ===== Parent links + own account (final migration sweep) ===== */
  router.post('/parent/invite-code', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const bucket = `parent-invite:user:${req.tursoUser!.id}`;
    const hit = await recordRateLimitHit(bucket, PARENT_INVITE_RULE);
    if (!hit.allowed) {
      sendRateLimited(res, hit.retryAfterSeconds, 'สร้างรหัสเชิญผู้ปกครองบ่อยเกินไป');
      return;
    }
    res.json(await createStudentInviteCode(req.tursoUser!));
  }));
  router.get('/parent/student-links', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await getStudentLinks(req.tursoUser!));
  }));
  router.post('/parent/link', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const bucket = `parent-link:user:${req.tursoUser!.id}`;
    const peek = await peekRateLimit(bucket, PARENT_LINK_RULE);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds, 'กรอกรหัสเชิญผู้ปกครองผิดหลายครั้ง');
      return;
    }
    try {
      const linked = await linkParentWithCode(req.tursoUser!, String(req.body?.code || ''));
      await clearRateLimit(bucket);
      res.json(linked);
    } catch (err) {
      const hit = await recordRateLimitHit(bucket, PARENT_LINK_RULE);
      if (!hit.allowed) {
        sendRateLimited(res, hit.retryAfterSeconds, 'กรอกรหัสเชิญผู้ปกครองผิดหลายครั้ง');
        return;
      }
      throw err;
    }
  }));
  router.get('/parent/children', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await getParentChildren(req.tursoUser!));
  }));
  router.post('/parent/children/:studentId/goals', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await updateParentChildGoals(req.tursoUser!, req.params.studentId, req.body || {}));
  }));
  router.delete('/parent/links/:linkId', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await revokeParentStudentLink(req.tursoUser!, req.params.linkId));
  }));
  router.get('/account/export', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await exportMyAccountData(req.tursoUser!));
  }));
  router.post('/account/delete', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const bucket = `account-delete:user:${req.tursoUser!.id}`;
    const peek = await peekRateLimit(bucket, ACCOUNT_DELETE_RULE);
    if (!peek.allowed) {
      sendRateLimited(res, peek.retryAfterSeconds, 'ยืนยันรหัสผ่านเพื่อลบบัญชีผิดหลายครั้ง');
      return;
    }
    try {
      const deleted = await deleteMyAccount(req.tursoUser!, req.body || {});
      await clearRateLimit(bucket);
      clearSessionCookie(req, res);
      res.json(deleted);
    } catch (err) {
      if (err instanceof Error && /รหัสผ่าน/.test(err.message)) {
        const hit = await recordRateLimitHit(bucket, ACCOUNT_DELETE_RULE);
        if (!hit.allowed) {
          sendRateLimited(res, hit.retryAfterSeconds, 'ยืนยันรหัสผ่านเพื่อลบบัญชีผิดหลายครั้ง');
          return;
        }
      }
      throw err;
    }
  }));

  /* ===== Game Arena profile + in-progress run on Turso ===== */
  router.get('/game-arena/profile', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await getGameArenaProfile(req.tursoUser!));
  }));
  router.put('/game-arena/profile', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await saveGameArenaProfile(req.tursoUser!, req.body || {}));
  }));
  router.get('/game-arena/run/:mode', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await getGameArenaRun(req.tursoUser!, String(req.params.mode || '')));
  }));
  router.put('/game-arena/run/:mode', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await saveGameArenaRun(req.tursoUser!, String(req.params.mode || ''), req.body || {}));
  }));
  router.delete('/game-arena/run/:mode', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await clearGameArenaRun(req.tursoUser!, String(req.params.mode || '')));
  }));

  return router;
}
