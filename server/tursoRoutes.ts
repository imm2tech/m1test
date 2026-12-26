import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import {
  adminListActiveSessions,
  adminRevokeSessions,
  claimOwnerPassword,
  loginWithPassword,
  registerWithPassword,
  resolveSessionUser,
  revokeSession,
  setUserPassword,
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
  lookupEmailByUsername,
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

function setSessionCookie(res: Response, token: string, expiresAt: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `smart_m1_sid=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Expires=${new Date(expiresAt).toUTCString()}${secure}`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', 'smart_m1_sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

export function createTursoRouter(options: TursoRouterOptions = {}): Router {
  const router = express.Router();
  void options;

  const clientIp = (req: TursoRequest): string =>
    String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();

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

  const handle =
    (fn: (req: TursoRequest, res: Response) => Promise<unknown>) =>
    async (req: TursoRequest, res: Response) => {
      try {
        await fn(req, res);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 409) {
          return res.status(409).json({
            error: 'VERSION_CONFLICT',
            currentVersion: (err as { currentVersion?: number }).currentVersion,
          });
        }
        const message = err instanceof Error ? err.message : 'Internal error';
        const code = /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง|รหัสตั้งค่าครั้งแรกไม่ถูกต้อง/.test(message) ? 401 : /ถูกใช้แล้ว|มีบัญชีอยู่แล้ว/.test(message) ? 409 : /ถูกระงับ|อนุญาตเฉพาะ|ตั้งค่า SUPER_ADMIN|เฉพาะ|ไม่สามารถ/.test(message)
          ? 403
          : /ไม่พบ/.test(message)
            ? 404
            : 500;
        return res.status(code).json({ error: message });
      }
    };


  // Family-friendly login limiter: count only FAILED attempts, keyed by
  // username+IP so one person's typos never lock out the other person on
  // the same home IP. 10 failures within 5 minutes locks that
  // username+IP for 2 minutes; a successful login clears the counter.
  const LOGIN_FAIL_LIMIT = 10;
  const LOGIN_FAIL_WINDOW_MS = 5 * 60_000;
  const LOGIN_LOCK_MS = 2 * 60_000;
  interface LoginFailBucket { failures: number[]; lockedUntil: number }
  const loginFailures = new Map<string, LoginFailBucket>();

  const loginKey = (req: TursoRequest, identifier: string): string =>
    `${clientIp(req)}:${String(identifier || '').trim().toLowerCase()}`;

  const sendLoginLocked = (res: Response, lockedUntil: number): void => {
    const retryAfterSeconds = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000));
    const minutes = Math.floor(retryAfterSeconds / 60);
    const seconds = retryAfterSeconds % 60;
    const waitText = minutes > 0 ? `${minutes} นาที ${seconds} วินาที` : `${seconds} วินาที`;
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: `พยายามเข้าสู่ระบบผิดหลายครั้ง กรุณารออีก ${waitText}แล้วลองใหม่`,
      retryAfterSeconds,
    });
  };

  // Returns false (and responds 429) when this username+IP is locked.
  const checkLoginLock = (req: TursoRequest, res: Response, identifier: string): boolean => {
    const bucket = loginFailures.get(loginKey(req, identifier));
    if (bucket && bucket.lockedUntil > Date.now()) {
      sendLoginLocked(res, bucket.lockedUntil);
      return false;
    }
    return true;
  };

  // Records one failed attempt. Returns true when this failure just
  // triggered the lock (caller should respond 429 instead of 401).
  const recordLoginFailure = (req: TursoRequest, res: Response, identifier: string): boolean => {
    const key = loginKey(req, identifier);
    const now = Date.now();
    const bucket = loginFailures.get(key) || { failures: [], lockedUntil: 0 };
    bucket.failures = bucket.failures.filter((ts) => now - ts < LOGIN_FAIL_WINDOW_MS);
    bucket.failures.push(now);
    if (bucket.failures.length >= LOGIN_FAIL_LIMIT) {
      bucket.lockedUntil = now + LOGIN_LOCK_MS;
      bucket.failures = [];
      loginFailures.set(key, bucket);
      sendLoginLocked(res, bucket.lockedUntil);
      return true;
    }
    loginFailures.set(key, bucket);
    // Opportunistic prune so the map cannot grow unbounded.
    if (loginFailures.size > 1000) {
      for (const [k, v] of loginFailures) {
        if (v.lockedUntil <= now && v.failures.every((ts) => now - ts >= LOGIN_FAIL_WINDOW_MS)) {
          loginFailures.delete(k);
        }
      }
    }
    return false;
  };

  const clearLoginFailures = (req: TursoRequest, identifier: string): void => {
    loginFailures.delete(loginKey(req, identifier));
  };

  const isCredentialFailure = (err: unknown): boolean =>
    err instanceof Error && /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง|รหัสตั้งค่าครั้งแรกไม่ถูกต้อง/.test(err.message);

  router.post('/auth/login', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    if (!checkLoginLock(req, res, identifier)) return;
    let result;
    try {
      result = await loginWithPassword(
        identifier,
        String(req.body?.password || ''),
        req.body?.rememberMe !== false,
        undefined,
        { userAgent: String(req.headers['user-agent'] || ''), ipAddress: clientIp(req) }
      );
    } catch (err) {
      if (isCredentialFailure(err) && recordLoginFailure(req, res, identifier)) return;
      throw err;
    }
    clearLoginFailures(req, identifier);
    setSessionCookie(res, result.token, result.expiresAt);
    res.json(result);
  }));

  // Registration keeps its own generous per-IP attempt cap so it can
  // never consume or trigger the login lock.
  const registerHits = new Map<string, number[]>();
  router.post('/auth/register', handle(async (req, res) => {
    const ip = clientIp(req);
    const now = Date.now();
    const hits = (registerHits.get(ip) || []).filter((ts) => now - ts < 10 * 60_000);
    if (hits.length >= 20) {
      return res.status(429).json({ error: 'สมัครสมาชิกบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่' });
    }
    hits.push(now); registerHits.set(ip, hits);
    res.json(await registerWithPassword(req.body || {}));
  }));

  router.post('/auth/claim-owner-password', handle(async (req, res) => {
    const identifier = String(req.body?.identifier || '');
    if (!checkLoginLock(req, res, identifier)) return;
    let result;
    try {
      result = await claimOwnerPassword(
        identifier,
        String(req.body?.setupCode || ''),
        String(req.body?.newPassword || '')
      );
    } catch (err) {
      if (isCredentialFailure(err) && recordLoginFailure(req, res, identifier)) return;
      throw err;
    }
    clearLoginFailures(req, identifier);
    setSessionCookie(res, result.token, result.expiresAt);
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
    // Changing an existing password requires the current one; first-time
    // set (no password yet) is allowed with a valid session.
    const current = String(req.body?.currentPassword || '');
    if ((await userHasPassword(user.id)) && !current) {
      throw new Error('กรุณากรอกรหัสผ่านเดิมเพื่อยืนยันตัวตนก่อนเปลี่ยนรหัสผ่าน');
    }
    if (current) {
      await loginWithPassword(user.username || user.email, current, false).catch(() => {
        throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      });
    }
    await setUserPassword(user.id, String(req.body?.newPassword || ''));
    clearSessionCookie(res);
    res.json({ ok: true, message: 'ตั้งรหัสผ่านใหม่สำเร็จ กรุณาเข้าสู่ระบบอีกครั้ง' });
  }));

  // Username lookup: count only misses (60/minute/IP) so normal family
  // use is never blocked; found lookups clear nothing and cost nothing.
  const lookupMisses = new Map<string, number[]>();
  router.post('/auth/username-lookup', handle(async (req, res) => {
    const ip = clientIp(req);
    const now = Date.now();
    const misses = (lookupMisses.get(ip) || []).filter((ts) => now - ts < 60_000);
    if (misses.length >= 60) {
      const retryAfterSeconds = Math.max(1, Math.ceil((misses[0] + 60_000 - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: `ลองบ่อยเกินไป กรุณารออีก ${retryAfterSeconds} วินาทีแล้วลองใหม่`,
        retryAfterSeconds,
      });
    }
    const email = await lookupEmailByUsername(String(req.body?.username || ''));
    if (!email) {
      misses.push(now); lookupMisses.set(ip, misses);
      return res.status(404).json({ error: 'ไม่พบชื่อผู้ใช้นี้ กรุณาตรวจสอบชื่อผู้ใช้หรือใช้อีเมลเข้าสู่ระบบ' });
    }
    res.json({ email });
  }));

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
    const result = await verifyOfflineAccessCode(String(req.body?.code || ''));
    if (result === 'not_configured') return res.status(404).json({ error: 'ผู้ดูแลระบบยังไม่ได้ตั้งรหัสออฟไลน์ กรุณาล็อกอินเป็นแอดมินแล้วตั้งรหัสใน Admin Center ก่อน', configured: false });
    if (result !== 'ok') return res.status(401).json({ error: 'รหัสออฟไลน์ไม่ถูกต้อง', configured: true });
    res.json({ ok: true, configured: true });
  }));
  router.post('/admin/offline-access-code', requireFirebase, requireAdmin, handle(async (req, res) => {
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

  router.post('/admin/sessions/revoke', requireFirebase, requireAdmin, handle(async (req, res) => {
    const sessionId = String(req.body?.sessionId || '').trim() || undefined;
    const targetUserId = String(req.body?.targetUserId || '').trim() || undefined;
    if (!sessionId && !targetUserId) return res.status(400).json({ error: 'ระบุเซสชันหรือผู้ใช้ที่ต้องการบังคับออก' });
    const revokedCount = await adminRevokeSessions({ sessionId, targetUserId });
    res.json({ ok: true, revokedCount });
  }));

  router.get('/admin/users', requireFirebase, requireAdmin, handle(async (_req, res) => {
    res.json(await adminListUsers());
  }));

  router.post('/admin/users/:uid/status', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetUserStatus(req.tursoUser!, req.params.uid, req.body?.status));
  }));

  router.post('/admin/users/:uid/role', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetUserRole(req.tursoUser!, req.params.uid, req.body?.role));
  }));

  router.post('/admin/users/:uid/grade', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetUserGrade(req.tursoUser!, req.params.uid, req.body?.gradeLevel));
  }));

  router.post('/admin/users/:uid/display-name', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminUpdateDisplayName(req.tursoUser!, req.params.uid, req.body?.displayName));
  }));

  router.post('/admin/users/:uid/password-reset', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminAuthorizePasswordReset(req.tursoUser!, req.params.uid));
  }));

  router.delete('/admin/users/:uid', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminDeleteUser(req.tursoUser!, req.params.uid));
  }));

  router.post('/admin/users/:uid/set-password', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetUserPassword(req.tursoUser!, req.params.uid, String(req.body?.newPassword || '')));
  }));

  router.post('/admin/users/create-record', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminCreateUserRecord(req.tursoUser!, req.body || {}));
  }));

  router.post('/admin/users/:uid/username', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetUsername(req.tursoUser!, req.params.uid, req.body?.username));
  }));

  router.post('/admin/users/:uid/email', requireFirebase, requireAdmin, handle(async (req, res) => {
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

  router.post('/admin/parent-links/:linkId/status', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminSetParentLinkStatus(req.tursoUser!, req.params.linkId, req.body?.status));
  }));

  router.get('/admin/students/:uid/insight', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await adminGetStudentInsight(req.params.uid));
  }));

  router.get('/shared-questions', requireFirebase, requireActiveUser, handle(async (req, res) => {
    const includePending = isAdminRole(req.tursoUser?.role);
    res.json(await listSharedQuestions(includePending));
  }));

  router.post('/admin/shared-questions/queue', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await queueSharedQuestions(req.tursoUser!, req.body?.questions || []));
  }));

  router.post('/admin/shared-questions/:id/approve', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await approveSharedQuestion(req.tursoUser!, req.params.id));
  }));

  router.post('/admin/shared-questions/:id/reject', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await rejectSharedQuestion(req.tursoUser!, req.params.id));
  }));

  router.put('/system-settings', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await saveSystemSettings(req.tursoUser!, req.body || {}));
  }));

  router.post('/admin/announcements', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await saveAnnouncement(req.tursoUser!, req.body || {}));
  }));

  router.delete('/admin/announcements/:id', requireFirebase, requireAdmin, handle(async (req, res) => {
    res.json(await deleteAnnouncement(req.tursoUser!, req.params.id));
  }));

  /* ===== Parent links + own account (final migration sweep) ===== */
  router.post('/parent/invite-code', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await createStudentInviteCode(req.tursoUser!));
  }));
  router.get('/parent/student-links', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await getStudentLinks(req.tursoUser!));
  }));
  router.post('/parent/link', requireFirebase, requireActiveUser, handle(async (req, res) => {
    res.json(await linkParentWithCode(req.tursoUser!, String(req.body?.code || '')));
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
    res.json(await deleteMyAccount(req.tursoUser!, req.body || {}));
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
