import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response, Router } from 'express';
import {
  adminListActiveSessions,
  adminRevokeSessions,
  claimOwnerPassword,
  loginWithPassword,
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
  adminAuthorizePasswordReset,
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
import { checkAdminPermissionAsync } from './secondaryAdminService.ts';
import {
  clearRateLimit,
  peekRateLimit,
  peekRateLimits,
  recordRateLimitHit,
  recordRateLimitHits,
} from './rateLimiter.ts';
import type { RateLimitDecision, RateLimitRule } from './rateLimiter.ts';
import { isClientSafeMessage, publicErrorMessage, serverErrorMessage } from './publicError.ts';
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
  /** Local SQLite handle, used only to cross-check secondary-admin records. */
  db: DatabaseSync;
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

function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: string,
  // Remember-me is an explicit opt-in: a missing flag means a short
  // browser-session cookie, never a silent 30-day session.
  rememberMe = false
): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  // rememberMe=false must be a browser-session cookie: a persistent
  // Expires cookie would keep the session alive on a shared computer
  // after the browser closes, even though the token storage was
  // session-only.
  const expiry = rememberMe ? `; Expires=${new Date(expiresAt).toUTCString()}` : '';
  res.setHeader(
    'Set-Cookie',
    `smart_m1_sid=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${expiry}${secure}`
  );
}

function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `smart_m1_sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`);
}

export function createTursoRouter(options: TursoRouterOptions): Router {
  const router = express.Router();
  const db = options.db;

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
      return res.status(503).json({ error: serverErrorMessage(err, 'ระบบฐานข้อมูลไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง') });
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
      return res.status(503).json({ error: serverErrorMessage(err, 'ระบบฐานข้อมูลไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง') });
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
      return res.status(503).json({ error: serverErrorMessage(err, 'ระบบฐานข้อมูลไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง') });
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
      // Fail-closed: a Turso lookup failure denies the ADMIN (503) instead
      // of silently dropping restrictions saved by the SUPER_ADMIN.
      const check = await checkAdminPermissionAsync(db, user, key);
      if (!check.allowed) {
        return res.status(check.status).json({ error: check.error });
      }
      return next();
    };

  const handle =
    (fn: (req: TursoRequest, res: Response) => Promise<unknown>) =>
    async (req: TursoRequest, res: Response) => {
      try {
        await fn(req, res);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 429) {
          const retryAfterSeconds =
            (err as { retryAfterSeconds?: number })?.retryAfterSeconds || 2;
          res.setHeader('Retry-After', String(retryAfterSeconds));
          return res.status(429).json({
            error: err instanceof Error ? err.message : 'คำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',
            retryAfterSeconds,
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
            .json({
              error:
                'สมัครบัญชีไม่สำเร็จ ชื่อผู้ใช้หรืออีเมลนี้อาจถูกใช้แล้วหรือข้อมูลไม่ถูกต้อง กรุณาตรวจสอบและลองใหม่อีกครั้ง',
            });
        }
        const message = rawMessage;
        const code = /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง|รหัสตั้งค่าครั้งแรกไม่ถูกต้อง|รหัสผ่านเดิมไม่ถูกต้อง/.test(message)
          ? 401
          : /ถูกใช้แล้ว|มีบัญชีอยู่แล้ว/.test(message)
            ? 409
            : /ถูกระงับ|อนุญาตเฉพาะ|ตั้งค่า SUPER_ADMIN|เฉพาะ|ไม่สามารถ|อยู่ระหว่างรอ|รอผู้ดูแลระบบอนุมัติ/.test(message)
              ? 403
              : /ไม่พบ/.test(message)
                ? 404
                : /กรุณา|ต้องมี|ต้องไม่|ไม่ถูกต้อง|รูปแบบ|ระดับชั้น|สถานะบัญชี|บทบาท|ชื่อแสดงผล|ข้อมูลบัญชี|venueId/.test(message)
                  ? 400
                  : 500;
        // 5xx and anything that looks like a raw DB/driver error is
        // logged here and answered with a generic Thai message;
        // intended Thai domain errors keep their wording.
        if (code >= 500 || !isClientSafeMessage(message)) {
          return res.status(code >= 500 ? code : 400).json({
            error: serverErrorMessage(
              err,
              code >= 500
                ? 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง'
                : 'คำขอไม่ถูกต้อง กรุณาตรวจสอบข้อมูลแล้วลองใหม่อีกครั้ง'
            ),
          });
        }
        return res.status(code).json({ error: message });
      }
    };


  /* ===== Durable rate limiting (Turso-backed, see rateLimiter.ts) =====
   * Only FAILED credential attempts count, so a family/school sharing
   * one IP is not punished for successful logins. Login is limited on
   * three dimensions at once, all of which must pass:
   *  - IP+account pair: 10 failures / 5 min, lock 2 min (the original
   *    family-friendly behaviour: one person's typos never lock out
   *    another person on the same home IP).
   *  - Account alone: 20 failures / 10 min, lock 2 min. The identifier
   *    is resolved to the account id first, so username and email
   *    attempts share one bucket and rotating IPs no longer resets
   *    the budget. The lock is deliberately short and a successful
   *    login clears it, so an outsider can at worst pause a victim
   *    for 2 minutes at a time, never lock them out permanently.
   *  - IP alone: 100 failures / 5 min, lock 2 min, against credential
   *    stuffing across many accounts. The ceiling is high because a
   *    whole classroom may share one school IP at the start of a lesson.
   */
  const LOGIN_PAIR_RULE: RateLimitRule = { limit: 10, windowMs: 5 * 60_000, lockMs: 2 * 60_000 };
  const LOGIN_ACCOUNT_RULE: RateLimitRule = { limit: 20, windowMs: 10 * 60_000, lockMs: 2 * 60_000 };
  const LOGIN_IP_RULE: RateLimitRule = { limit: 100, windowMs: 5 * 60_000, lockMs: 2 * 60_000 };

  const sendTooMany = (res: Response, retryAfterSeconds: number, message: string): void => {
    const minutes = Math.floor(retryAfterSeconds / 60);
    const seconds = retryAfterSeconds % 60;
    const waitText = minutes > 0 ? `${minutes} นาที ${seconds} วินาที` : `${seconds} วินาที`;
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: `${message} กรุณารออีก ${waitText}แล้วลองใหม่`,
      retryAfterSeconds,
    });
  };

  const sendLoginLocked = (res: Response, retryAfterSeconds: number): void =>
    sendTooMany(res, retryAfterSeconds, 'พยายามเข้าสู่ระบบผิดหลายครั้ง');

  type BucketSpec = { bucket: string; rule: RateLimitRule };

  const loginBuckets = async (
    req: TursoRequest,
    identifier: string
  ): Promise<{ buckets: BucketSpec[]; accountBucket: string; pairBucket: string }> => {
    const ip = clientIp(req);
    const uid = await resolveLoginAccountId(identifier).catch(() => null);
    const accountKey = uid
      ? `uid:${uid}`
      : `id:${String(identifier || '').trim().toLowerCase().slice(0, 120)}`;
    const accountBucket = `login:account:${accountKey}`;
    const pairBucket = `login:pair:${ip}:${accountKey}`;
    return {
      accountBucket,
      pairBucket,
      buckets: [
        { bucket: pairBucket, rule: LOGIN_PAIR_RULE },
        { bucket: accountBucket, rule: LOGIN_ACCOUNT_RULE },
        { bucket: `login:ip:${ip}`, rule: LOGIN_IP_RULE },
      ],
    };
  };

  // Returns false (and responds 429) when any login bucket is locked.
  const checkLoginLock = async (
    res: Response,
    buckets: BucketSpec[]
  ): Promise<boolean> => {
    const decision = await peekRateLimits(buckets);
    if (!decision.allowed) {
      sendLoginLocked(res, decision.retryAfterSeconds);
      return false;
    }
    return true;
  };

  // Records one failed attempt on every bucket. Returns true when this
  // failure triggered a lock (caller responds 429 instead of 401).
  const recordLoginFailure = async (
    res: Response,
    buckets: BucketSpec[]
  ): Promise<boolean> => {
    const decision = await recordRateLimitHits(buckets);
    if (!decision.allowed) {
      sendLoginLocked(res, decision.retryAfterSeconds);
      return true;
    }
    return false;
  };

  // Successful login clears the account and pair counters. The IP
  // bucket keeps its failure history so one success cannot launder a
  // credential-stuffing run from the same address.
  const clearLoginFailures = async (accountBucket: string, pairBucket: string): Promise<void> => {
    await Promise.all([clearRateLimit(accountBucket), clearRateLimit(pairBucket)]);
  };

  /** Single-bucket failure limiter helper for the endpoints below. */
  const failureBucket = async (
    res: Response,
    bucket: string,
    rule: RateLimitRule,
    message: string
  ): Promise<{
    locked: boolean;
    recordFailure: () => Promise<boolean>;
    clear: () => Promise<void>;
  }> => {
    const decision: RateLimitDecision = await peekRateLimit(bucket, rule);
    if (!decision.allowed) sendTooMany(res, decision.retryAfterSeconds, message);
    return {
      locked: !decision.allowed,
      recordFailure: async () => {
        const after = await recordRateLimitHit(bucket, rule);
        if (!after.allowed) {
          sendTooMany(res, after.retryAfterSeconds, message);
          return true;
        }
        return false;
      },
      clear: () => clearRateLimit(bucket),
    };
  };

  const isCredentialFailure = (err: unknown): boolean =>
    err instanceof Error && /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง|รหัสตั้งค่าครั้งแรกไม่ถูกต้อง/.test(err.message);

  router.post('/auth/login', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    const { buckets, accountBucket, pairBucket } = await loginBuckets(req, identifier);
    if (!(await checkLoginLock(res, buckets))) return;
    let result;
    try {
      result = await loginWithPassword(
        identifier,
        String(req.body?.password || ''),
        req.body?.rememberMe === true,
        undefined,
        { userAgent: String(req.headers['user-agent'] || ''), ipAddress: clientIp(req) }
      );
    } catch (err) {
      if (isCredentialFailure(err) && (await recordLoginFailure(res, buckets))) return;
      throw err;
    }
    await clearLoginFailures(accountBucket, pairBucket);
    setSessionCookie(res, result.token, result.expiresAt, req.body?.rememberMe === true);
    res.json(result);
  }));

  // Registration keeps its own generous per-IP attempt cap (20 per
  // 10 minutes, as before) so it can never consume or trigger the
  // login lock. Attempt caps pass limit = max + 1 (see rateLimiter).
  router.post('/auth/register', handle(async (req, res) => {
    const decision = await recordRateLimitHit(`register:ip:${clientIp(req)}`, {
      limit: 21,
      windowMs: 10 * 60_000,
    });
    if (!decision.allowed) {
      return sendTooMany(res, decision.retryAfterSeconds, 'สมัครสมาชิกบ่อยเกินไป');
    }
    res.json(await registerWithPassword(req.body || {}));
  }));

  router.post('/auth/claim-owner-password', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    // Same buckets as login: guessing the one-time setup code burns
    // the same budget as guessing the owner's password.
    const { buckets, accountBucket, pairBucket } = await loginBuckets(req, identifier);
    if (!(await checkLoginLock(res, buckets))) return;
    let result;
    try {
      result = await claimOwnerPassword(
        identifier,
        String(req.body?.setupCode || ''),
        String(req.body?.newPassword || '')
      );
    } catch (err) {
      if (isCredentialFailure(err) && (await recordLoginFailure(res, buckets))) return;
      throw err;
    }
    await clearLoginFailures(accountBucket, pairBucket);
    setSessionCookie(res, result.token, result.expiresAt, false);
    res.json(result);
  }));

  router.post('/auth/logout', handle(async (req, res) => {
    const token = bearerToken(req);
    if (token) await revokeSession(token);
    clearSessionCookie(res);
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
    // Changing an existing password requires the current one; first-time
    // set (no password yet) is allowed with a valid session. Verify
    // directly (loginWithPassword would mint a throwaway session and
    // write a LOGIN audit row) and rate-limit guesses like login, so a
    // stolen session cannot brute-force the current password.
    const current = String(req.body?.currentPassword || '');
    if ((await userHasPassword(user.id)) && !current) {
      throw new Error('กรุณากรอกรหัสผ่านเดิมเพื่อยืนยันตัวตนก่อนเปลี่ยนรหัสผ่าน');
    }
    if (current) {
      const limiter = await failureBucket(
        res,
        `set-password:user:${user.id}`,
        LOGIN_PAIR_RULE,
        'พยายามยืนยันรหัสผ่านเดิมผิดหลายครั้ง'
      );
      if (limiter.locked) return;
      if (!(await verifyUserPassword(user.id, current))) {
        if (await limiter.recordFailure()) return;
        throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
      }
      await limiter.clear();
    }
    await setUserPassword(user.id, String(req.body?.newPassword || ''));
    clearSessionCookie(res);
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
    clearSessionCookie(res);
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
  router.post('/auth/request-password-reset', legacyAuthGone);
  router.post('/auth/reset-password', legacyAuthGone);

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
    // Same failed-attempt limiter as login: this single shared code
    // unlocks offline mode and (as the pack key) the answer vault, so
    // unauthenticated guessing must not be unlimited.
    const limiter = await failureBucket(
      res,
      `offline-access:ip:${clientIp(req)}`,
      LOGIN_PAIR_RULE,
      'พยายามใส่รหัสออฟไลน์ผิดหลายครั้ง'
    );
    if (limiter.locked) return;
    const result = await verifyOfflineAccessCode(String(req.body?.code || ''));
    if (result === 'not_configured') return res.status(404).json({ error: 'ผู้ดูแลระบบยังไม่ได้ตั้งรหัสออฟไลน์ กรุณาล็อกอินเป็นแอดมินแล้วตั้งรหัสใน Admin Center ก่อน', configured: false });
    if (result !== 'ok') {
      if (await limiter.recordFailure()) return;
      return res.status(401).json({ error: 'รหัสออฟไลน์ไม่ถูกต้อง', configured: true });
    }
    await limiter.clear();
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
    const result = await handleFunLabIntegrityEvent(req.tursoUser!.id, req.body || {}, req.tursoUser!.role);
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
      role: req.tursoUser!.role,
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

  router.get('/admin/integrity-events', requireFirebase, requireAdmin, requirePermission('canManageLiveControl'), handle(async (_req, res) => {
    res.json({ events: await listIntegrityEvents(100) });
  }));

  /* ==================== PHASE 2 ADMIN ==================== */

  router.get('/admin/sessions', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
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

  router.get('/admin/users', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (_req, res) => {
    res.json(await adminListUsers());
  }));

  router.post('/admin/users/:uid/status', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetUserStatus(req.tursoUser!, req.params.uid, req.body?.status));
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
    res.json(await adminAuthorizePasswordReset(req.tursoUser!, req.params.uid));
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

  router.get('/admin/audit-logs', requireFirebase, requireAdmin, requirePermission('canManageGovernance'), handle(async (_req, res) => {
    res.json(await adminGetAuditLogs());
  }));

  router.get('/admin/security-summary', requireFirebase, requireAdmin, requirePermission('canManageGovernance'), handle(async (_req, res) => {
    res.json(await adminGetSecuritySummary());
  }));

  router.get('/admin/parent-links', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (_req, res) => {
    res.json(await adminListParentLinks());
  }));

  router.post('/admin/parent-links/:linkId/status', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminSetParentLinkStatus(req.tursoUser!, req.params.linkId, req.body?.status));
  }));

  router.get('/admin/students/:uid/insight', requireFirebase, requireAdmin, requirePermission('canManageUsers'), handle(async (req, res) => {
    res.json(await adminGetStudentInsight(req.params.uid));
  }));

  router.get('/shared-questions', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const includePending =
      isAdminRole(req.tursoUser?.role) &&
      (await checkAdminPermissionAsync(db, req.tursoUser!, 'canManageQuestions')).allowed;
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
    // Cap code creation per student (10/hour). Creating a new code
    // also revokes the student's previous unused codes, so a flood
    // of live codes can never accumulate.
    const decision = await recordRateLimitHit(
      `parent-invite-create:user:${req.tursoUser!.id}`,
      { limit: 11, windowMs: 60 * 60_000 }
    );
    if (!decision.allowed) {
      return sendTooMany(res, decision.retryAfterSeconds, 'สร้างรหัสเชิญผู้ปกครองบ่อยเกินไป');
    }
    res.json(await createStudentInviteCode(req.tursoUser!));
  }));
  router.get('/parent/student-links', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await getStudentLinks(req.tursoUser!));
  }));
  router.post('/parent/link', requireFirebase, requireActiveUser, handle(async (req, res) => {
    // Redeeming a code is a credential guess: limit failures per
    // parent account (10/10 min, lock 5 min) and per IP (30/10 min,
    // lock 5 min, generous for a shared home/school address).
    const buckets: BucketSpec[] = [
      {
        bucket: `parent-link:user:${req.tursoUser!.id}`,
        rule: { limit: 10, windowMs: 10 * 60_000, lockMs: 5 * 60_000 },
      },
      {
        bucket: `parent-link:ip:${clientIp(req)}`,
        rule: { limit: 30, windowMs: 10 * 60_000, lockMs: 5 * 60_000 },
      },
    ];
    const peek = await peekRateLimits(buckets);
    if (!peek.allowed) {
      return sendTooMany(res, peek.retryAfterSeconds, 'พยายามเชื่อมบัญชีด้วยรหัสเชิญผิดหลายครั้ง');
    }
    try {
      const result = await linkParentWithCode(req.tursoUser!, String(req.body?.code || ''));
      await clearRateLimit(buckets[0].bucket);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (/รหัสเชิญ/.test(message)) {
        const after = await recordRateLimitHits(buckets);
        if (!after.allowed) {
          return sendTooMany(res, after.retryAfterSeconds, 'พยายามเชื่อมบัญชีด้วยรหัสเชิญผิดหลายครั้ง');
        }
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
    // Wrong-password guesses against this destructive endpoint are
    // limited per account: 5 failures / 10 min locks for 5 minutes.
    const limiter = await failureBucket(
      res,
      `account-delete:user:${req.tursoUser!.id}`,
      { limit: 5, windowMs: 10 * 60_000, lockMs: 5 * 60_000 },
      'พยายามยืนยันรหัสผ่านเพื่อลบบัญชีผิดหลายครั้ง'
    );
    if (limiter.locked) return;
    try {
      res.json(await deleteMyAccount(req.tursoUser!, req.body || {}));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (/รหัสผ่านไม่ถูกต้อง/.test(message) && (await limiter.recordFailure())) return;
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
