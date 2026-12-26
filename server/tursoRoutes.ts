import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import {
  claimOwnerPassword,
  loginWithPassword,
  registerWithPassword,
  resolveSessionUser,
  revokeSession,
  setUserPassword,
  userHasPassword,
} from './tursoAuth.ts';
import {
  claimLegacyRecords,
  getBootstrapStatus,
  getExamHistoryPage,
  getStudentState,
  getSystemSettings,
  getTursoUser,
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

  const requireFirebase = async (req: TursoRequest, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      const user = await resolveSessionUser(token);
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


  const loginHits = new Map<string, number[]>();
  const loginRateLimit = (req: TursoRequest, res: Response): boolean => {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const now = Date.now();
    const hits = (loginHits.get(ip) || []).filter((ts) => now - ts < 10 * 60_000);
    if (hits.length >= 20) {
      res.status(429).json({ error: 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่' });
      return false;
    }
    hits.push(now); loginHits.set(ip, hits);
    return true;
  };

  router.post('/auth/login', handle(async (req, res) => {
    if (!loginRateLimit(req, res)) return;
    const result = await loginWithPassword(
      String(req.body?.identifier || ''),
      String(req.body?.password || ''),
      req.body?.rememberMe !== false
    );
    setSessionCookie(res, result.token, result.expiresAt);
    res.json(result);
  }));

  router.post('/auth/register', handle(async (req, res) => {
    if (!loginRateLimit(req, res)) return;
    res.json(await registerWithPassword(req.body || {}));
  }));

  router.post('/auth/claim-owner-password', handle(async (req, res) => {
    if (!loginRateLimit(req, res)) return;
    const result = await claimOwnerPassword(
      String(req.body?.identifier || ''),
      String(req.body?.setupCode || ''),
      String(req.body?.newPassword || '')
    );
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

  const lookupHits = new Map<string, number[]>();
  router.post('/auth/username-lookup', handle(async (req, res) => {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const now = Date.now();
    const hits = (lookupHits.get(ip) || []).filter((ts) => now - ts < 60_000);
    if (hits.length >= 20) return res.status(429).json({ error: 'ลองบ่อยเกินไป กรุณารอสักครู่' });
    hits.push(now); lookupHits.set(ip, hits);
    const email = await lookupEmailByUsername(String(req.body?.username || ''));
    if (!email) return res.status(404).json({ error: 'ไม่พบชื่อผู้ใช้นี้ กรุณาตรวจสอบชื่อผู้ใช้หรือใช้อีเมลเข้าสู่ระบบ' });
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

  router.get(
    '/system-settings',
    requireFirebase,
    handle(async (_req, res) => {
      res.json(await getSystemSettings());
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

  /* ==================== PHASE 2 ADMIN ==================== */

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

  return router;
}
