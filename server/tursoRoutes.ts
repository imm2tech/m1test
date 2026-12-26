import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import type { VerifiedFirebaseIdToken } from './googleTokenVerify.ts';
import {
  claimLegacyRecords,
  claimOwnerBootstrap,
  getBootstrapStatus,
  getExamHistoryPage,
  getStudentState,
  getSystemSettings,
  getTursoUser,
  importFirestoreBackup,
  listAnnouncements,
  resolveProfile,
  saveStudentState,
} from './tursoStore.ts';
import type { FirestoreImportPayload, SignupDefaults } from './tursoStore.ts';

/**
 * Phase 1 Turso API. Mounted under /api by server/routes.ts.
 * Identity: Firebase ID token (Bearer). Role/status come from Turso users.
 */

interface TursoRequest extends Request {
  verified?: VerifiedFirebaseIdToken;
}

export interface TursoRouterOptions {
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ')
    ? header.slice(7).trim()
    : '';
}

export function createTursoRouter(options: TursoRouterOptions = {}): Router {
  const router = express.Router();
  const verifier = options.googleTokenVerifier ?? verifyFirebaseGoogleIdToken;

  const requireFirebase = async (req: TursoRequest, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      req.verified = await verifier(token);
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication token' });
    }
  };

  const requireActiveUser = async (req: TursoRequest, res: Response, next: NextFunction) => {
    try {
      const user = await getTursoUser(req.verified!.sub);
      if (!user) return res.status(403).json({ error: 'ACCOUNT_NOT_PROVISIONED' });
      if (user.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Account is not active' });
      }
      (req as TursoRequest & { tursoUser?: unknown }).tursoUser = user;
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
        const code = /ถูกระงับ|อนุญาตเฉพาะ|ตั้งค่า SUPER_ADMIN/.test(message) ? 403 : 500;
        return res.status(code).json({ error: message });
      }
    };

  router.post(
    '/auth/resolve-profile',
    requireFirebase,
    handle(async (req, res) => {
      const defaults = (req.body?.signupDefaults || {}) as SignupDefaults;
      const result = await resolveProfile(req.verified!, defaults);
      res.json(result);
    })
  );

  router.get(
    '/bootstrap-status',
    requireFirebase,
    handle(async (_req, res) => {
      res.json(await getBootstrapStatus());
    })
  );

  router.post(
    '/bootstrap/claim-owner',
    requireFirebase,
    handle(async (req, res) => {
      const user = await claimOwnerBootstrap(req.verified!);
      res.json({ user });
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

  return router;
}
