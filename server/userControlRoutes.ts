import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { DbUserRow } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import { normalizeEnabledGameModes } from '../src/lib/gameModeToggles.ts';
import {
  DEFAULT_GLOBAL_LIVE_CONTROL,
  createDefaultUserControl,
  normalizeAlertSeverity,
  normalizeGlobalLiveControl,
  normalizeLockScope,
  normalizeUserControlRecord,
  sanitizeControlText,
} from '../src/lib/userControlTypes.ts';
import type {
  GlobalLiveControlRecord,
  UserControlRecord,
} from '../src/lib/userControlTypes.ts';

interface ControlRequest extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface UserControlRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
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

export function getUserControlFromDb(db: DatabaseSync, uid: string): UserControlRecord {
  if (!VALID_UID_REGEX.test(uid)) return createDefaultUserControl(uid);
  const row = db
    .prepare('SELECT data_json FROM user_controls WHERE uid = ?')
    .get(uid) as { data_json: string } | undefined;
  if (!row?.data_json) return createDefaultUserControl(uid);
  try {
    return normalizeUserControlRecord(uid, JSON.parse(row.data_json));
  } catch {
    return createDefaultUserControl(uid);
  }
}

export function getAllUserControlsFromDb(db: DatabaseSync): Record<string, UserControlRecord> {
  const rows = db
    .prepare('SELECT uid, data_json FROM user_controls ORDER BY updated_at DESC LIMIT 500')
    .all() as Array<{ uid: string; data_json: string }>;
  const map: Record<string, UserControlRecord> = {};
  for (const row of rows) {
    try {
      map[row.uid] = normalizeUserControlRecord(row.uid, JSON.parse(row.data_json));
    } catch {
      map[row.uid] = createDefaultUserControl(row.uid);
    }
  }
  return map;
}

export function saveUserControlToDb(db: DatabaseSync, record: UserControlRecord, updatedBy: string): UserControlRecord {
  const nowIso = new Date().toISOString();
  const normalized: UserControlRecord = {
    ...normalizeUserControlRecord(record.uid, record),
    updatedByUid: updatedBy,
    updatedAt: nowIso,
  };
  db.prepare(`
    INSERT INTO user_controls (uid, data_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      data_json = excluded.data_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(normalized.uid, JSON.stringify(normalized), updatedBy, nowIso);
  return normalized;
}

export function getGlobalLiveControlFromDb(db: DatabaseSync): GlobalLiveControlRecord {
  const row = db
    .prepare("SELECT value_json FROM system_settings WHERE key = 'live_control'")
    .get() as { value_json: string } | undefined;
  if (!row?.value_json) return { ...DEFAULT_GLOBAL_LIVE_CONTROL };
  try {
    return normalizeGlobalLiveControl(JSON.parse(row.value_json));
  } catch {
    return { ...DEFAULT_GLOBAL_LIVE_CONTROL };
  }
}

export function saveGlobalLiveControlToDb(
  db: DatabaseSync,
  record: GlobalLiveControlRecord,
  updatedBy: string
): GlobalLiveControlRecord {
  const nowIso = new Date().toISOString();
  const normalized: GlobalLiveControlRecord = {
    ...normalizeGlobalLiveControl(record),
    updatedByUid: updatedBy,
    updatedAt: nowIso,
  };
  db.prepare(`
    INSERT INTO system_settings (key, value_json, updated_by, updated_at)
    VALUES ('live_control', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(JSON.stringify(normalized), updatedBy, nowIso);
  return normalized;
}

export function createUserControlRouter(
  db: DatabaseSync,
  options: UserControlRouterOptions
): Router {
  const router = express.Router();
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ??
    ((token: string, opts?: { bypassCache?: boolean }) =>
      resolveFirebaseBearerPrincipal(token, {
        ...opts,
        tokenVerifier: options.googleTokenVerifier,
      }));

  // Live SSE subscriber registries for instant sub-second push
  const userStreams = new Map<string, Set<Response>>();
  const adminStreams = new Set<Response>();

  const sendSseEvent = (res: Response, eventName: string, payload: unknown) => {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      // Closed stream cleanup handled on 'close'
    }
  };

  const pushUserControlUpdate = (targetUid: string, userControl: UserControlRecord) => {
    const globalControl = getGlobalLiveControlFromDb(db);
    const targets = userStreams.get(targetUid);
    if (targets) {
      for (const res of targets) {
        sendSseEvent(res, 'sync', {
          userControl,
          globalControl,
          serverTime: new Date().toISOString(),
        });
      }
    }
    for (const adminRes of adminStreams) {
      sendSseEvent(adminRes, 'admin_sync', {
        uid: targetUid,
        userControl,
        globalControl,
        onlineUserIds: Array.from(userStreams.keys()),
      });
    }
  };

  const pushGlobalControlUpdate = (globalControl: GlobalLiveControlRecord) => {
    const nowIso = new Date().toISOString();
    for (const [uid, sockets] of userStreams.entries()) {
      const userControl = getUserControlFromDb(db, uid);
      for (const res of sockets) {
        sendSseEvent(res, 'sync', {
          userControl,
          globalControl,
          serverTime: nowIso,
        });
      }
    }
    for (const adminRes of adminStreams) {
      sendSseEvent(adminRes, 'admin_global_sync', {
        globalControl,
        onlineUserIds: Array.from(userStreams.keys()),
      });
    }
  };

  const requireVerifiedUser = async (req: ControlRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    let rawToken = '';
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      rawToken = cookies[options.sessionCookieName] || '';
    }
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (rawToken.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(rawToken);
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'Account is not active' });
        }
        req.verifiedPrincipal = principal;
        return next();
      } catch {
        return res.status(401).json({ error: 'Invalid or expired authentication token' });
      }
    }

    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as unknown as DbUserRow | undefined;

    if (!userRow || userRow.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    req.verifiedPrincipal = {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role,
      status: userRow.status,
      authSource: 'sqlite_session',
    };
    return next();
  };

  const requireAdmin = (req: ControlRequest, res: Response, next: NextFunction) => {
    const p = req.verifiedPrincipal;
    if (!p) return res.status(401).json({ error: 'Authentication required' });
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    return next();
  };

  /* ==================== CLIENT LIVE STREAM & ACK ==================== */

  router.get('/live-control/me', requireVerifiedUser, (req: ControlRequest, res) => {
    const p = req.verifiedPrincipal!;
    const userControl = getUserControlFromDb(db, p.id);
    const globalControl = getGlobalLiveControlFromDb(db);
    return res.json({
      userControl,
      globalControl,
      serverTime: new Date().toISOString(),
    });
  });

  router.get('/live-control/stream', requireVerifiedUser, (req: ControlRequest, res) => {
    const p = req.verifiedPrincipal!;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let bucket = userStreams.get(p.id);
    if (!bucket) {
      bucket = new Set<Response>();
      userStreams.set(p.id, bucket);
    }
    bucket.add(res);

    const isAdminUser = p.role === 'ADMIN' || p.role === 'SUPER_ADMIN';
    if (isAdminUser) {
      adminStreams.add(res);
    }

    // Immediate initial sync
    sendSseEvent(res, 'sync', {
      userControl: getUserControlFromDb(db, p.id),
      globalControl: getGlobalLiveControlFromDb(db),
      serverTime: new Date().toISOString(),
    });

    // Notify admin monitors about updated online presence
    for (const adminRes of adminStreams) {
      if (adminRes !== res) {
        sendSseEvent(adminRes, 'presence', {
          onlineUserIds: Array.from(userStreams.keys()),
        });
      }
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      const b = userStreams.get(p.id);
      if (b) {
        b.delete(res);
        if (b.size === 0) {
          userStreams.delete(p.id);
        }
      }
      if (isAdminUser) {
        adminStreams.delete(res);
      }
      for (const adminRes of adminStreams) {
        sendSseEvent(adminRes, 'presence', {
          onlineUserIds: Array.from(userStreams.keys()),
        });
      }
    });
  });

  router.post('/live-control/ack-alert', requireVerifiedUser, (req: ControlRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { alertId?: string };
    const alertId = sanitizeControlText(body.alertId, 80);
    if (!alertId) {
      return res.status(400).json({ error: 'alertId is required' });
    }
    const current = getUserControlFromDb(db, p.id);
    if (current.activeAlertId && current.activeAlertId === alertId) {
      const updated = saveUserControlToDb(
        db,
        {
          ...current,
          alertAckId: alertId,
          alertAckAt: new Date().toISOString(),
        },
        current.updatedByUid || p.id
      );
      pushUserControlUpdate(p.id, updated);
      return res.json({ ok: true, userControl: updated });
    }
    return res.json({ ok: true, userControl: current });
  });

  /* ==================== ADMIN LIVE CONTROLS ==================== */

  router.get('/admin/user-controls', requireVerifiedUser, requireAdmin, (_req: ControlRequest, res) => {
    const controls = getAllUserControlsFromDb(db);
    const globalControl = getGlobalLiveControlFromDb(db);
    return res.json({
      controls,
      globalControl,
      onlineUserIds: Array.from(userStreams.keys()),
      serverTime: new Date().toISOString(),
    });
  });

  router.put('/admin/user-controls/:targetUid', requireVerifiedUser, requireAdmin, (req: ControlRequest, res) => {
    const actor = req.verifiedPrincipal!;
    const targetUid = sanitizeText(String(req.params.targetUid || ''), 128);
    if (!VALID_UID_REGEX.test(targetUid)) {
      return res.status(400).json({ error: 'Invalid target user ID' });
    }
    if (targetUid === actor.id) {
      return res.status(400).json({ error: 'ไม่สามารถล็อกหรือบังคับปิดเกมบัญชีของตัวคุณเองได้' });
    }

    // Protect SUPER_ADMIN accounts from being locked by regular ADMIN
    const targetDbUser = db
      .prepare('SELECT role FROM users WHERE id = ?')
      .get(targetUid) as { role?: string } | undefined;
    if (targetDbUser?.role === 'SUPER_ADMIN' && actor.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'ไม่สามารถควบคุมบัญชี SUPER_ADMIN ได้' });
    }

    const body = (req.body ?? {}) as {
      lockScope?: string;
      lockReason?: string;
      useCustomGameAccess?: boolean;
      gameArenaEnabled?: boolean;
      allowedGameModes?: Record<string, boolean>;
      triggerForceCloseGame?: boolean;
      forceCloseReason?: string;
      sendAlert?: {
        title?: string;
        body?: string;
        severity?: string;
      };
      clearAlert?: boolean;
    };

    const current = getUserControlFromDb(db, targetUid);
    const nowIso = new Date().toISOString();
    const next: UserControlRecord = { ...current };

    if (body.lockScope !== undefined) {
      const scope = normalizeLockScope(body.lockScope);
      next.lockScope = scope;
      if (scope === 'NONE') {
        next.lockReason = '';
        next.lockedByUid = '';
        next.lockedAt = '';
      } else {
        next.lockReason = sanitizeControlText(
          body.lockReason ??
            (scope === 'FULL_APP'
              ? 'บัญชีของคุณถูกล็อกการใช้งานชั่วคราวโดยผู้ดูแลระบบ'
              : 'ผู้ดูแลระบบล็อกลานเกมของคุณชั่วคราว กรุณากลับไปทำข้อสอบ'),
          300
        );
        next.lockedByUid = actor.id;
        next.lockedAt = nowIso;
        // Also immediately force-close any running game when locking!
        next.forceCloseGameSeq = Math.max(current.forceCloseGameSeq + 1, Math.floor(Date.now() / 1000));
        next.forceCloseReason = next.lockReason;
      }
    } else if (body.lockReason !== undefined) {
      next.lockReason = sanitizeControlText(body.lockReason, 300);
    }

    if (typeof body.useCustomGameAccess === 'boolean') {
      next.useCustomGameAccess = body.useCustomGameAccess;
    }
    if (typeof body.gameArenaEnabled === 'boolean') {
      next.gameArenaEnabled = body.gameArenaEnabled;
      if (!body.gameArenaEnabled) {
        next.forceCloseGameSeq = Math.max(current.forceCloseGameSeq + 1, Math.floor(Date.now() / 1000));
        next.forceCloseReason = sanitizeControlText(
          body.forceCloseReason || 'ผู้ดูแลระบบปิดสิทธิ์เข้าลานเกมของคุณแล้ว',
          300
        );
      }
    }
    if (body.allowedGameModes && typeof body.allowedGameModes === 'object') {
      next.allowedGameModes = normalizeEnabledGameModes(body.allowedGameModes, current.allowedGameModes);
    }

    if (body.triggerForceCloseGame) {
      next.forceCloseGameSeq = Math.max(current.forceCloseGameSeq + 1, Math.floor(Date.now() / 1000));
      next.forceCloseReason = sanitizeControlText(
        body.forceCloseReason || 'ผู้ดูแลระบบสั่งปิดเกมทันที กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบครับ',
        300
      );
    }

    if (body.clearAlert) {
      next.activeAlertId = '';
      next.activeAlertTitle = '';
      next.activeAlertBody = '';
      next.activeAlertSentAt = '';
      next.activeAlertSentByName = '';
      next.alertAckId = '';
      next.alertAckAt = '';
    } else if (body.sendAlert) {
      const title = sanitizeControlText(body.sendAlert.title, 140);
      const alertBody = sanitizeControlText(body.sendAlert.body, 600);
      if (!title && !alertBody) {
        return res.status(400).json({ error: 'กรุณาระบุหัวข้อหรือข้อความแจ้งเตือน' });
      }
      next.activeAlertId = `ualert_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      next.activeAlertTitle = title || 'ข้อความด่วนจากผู้ดูแลระบบ';
      next.activeAlertBody = alertBody || title;
      next.activeAlertSeverity = normalizeAlertSeverity(body.sendAlert.severity);
      next.activeAlertSentAt = nowIso;
      next.activeAlertSentByName = sanitizeControlText(actor.displayName || actor.email || 'ผู้ดูแลระบบ', 80);
      next.alertAckId = '';
      next.alertAckAt = '';
    }

    const saved = saveUserControlToDb(db, next, actor.id);
    pushUserControlUpdate(targetUid, saved);

    // Record audit trail
    try {
      db.prepare(`
        INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, ip_address, status, detail)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?)
      `).run(
        `aud_${crypto.randomBytes(8).toString('hex')}`,
        nowIso,
        actor.id,
        actor.role,
        'ADMIN_LIVE_USER_CONTROL',
        targetUid,
        String(req.ip || ''),
        sanitizeText(
          `lock=${saved.lockScope}, customGame=${saved.useCustomGameAccess}, arena=${saved.gameArenaEnabled}, forceCloseSeq=${saved.forceCloseGameSeq}, alert=${saved.activeAlertId ? saved.activeAlertTitle : 'none'}`,
          400
        )
      );
    } catch {
      // Non-fatal if audit_logs schema differs
    }

    return res.json({
      ok: true,
      userControl: saved,
      deliveredLive: (userStreams.get(targetUid)?.size ?? 0) > 0,
    });
  });

  router.post('/admin/user-controls/global', requireVerifiedUser, requireAdmin, (req: ControlRequest, res) => {
    const actor = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      triggerForceCloseAllGames?: boolean;
      forceCloseAllReason?: string;
      globalGameKillSwitch?: boolean;
      globalGameKillReason?: string;
      sendGlobalAlert?: {
        title?: string;
        body?: string;
        severity?: string;
      };
      clearGlobalAlert?: boolean;
    };

    const current = getGlobalLiveControlFromDb(db);
    const nowIso = new Date().toISOString();
    const next: GlobalLiveControlRecord = { ...current };

    if (typeof body.globalGameKillSwitch === 'boolean') {
      next.globalGameKillSwitch = body.globalGameKillSwitch;
      next.globalGameKillReason = body.globalGameKillSwitch
        ? sanitizeControlText(
            body.globalGameKillReason || 'ผู้ดูแลระบบปิดลานเกมทั้งระบบชั่วคราว กรุณากลับไปทำข้อสอบก่อนครับ',
            300
          )
        : '';
      if (body.globalGameKillSwitch) {
        next.forceCloseAllGamesSeq = Math.max(
          current.forceCloseAllGamesSeq + 1,
          Math.floor(Date.now() / 1000)
        );
        next.forceCloseAllReason = next.globalGameKillReason;
      }
    }

    if (body.triggerForceCloseAllGames) {
      next.forceCloseAllGamesSeq = Math.max(
        current.forceCloseAllGamesSeq + 1,
        Math.floor(Date.now() / 1000)
      );
      next.forceCloseAllReason = sanitizeControlText(
        body.forceCloseAllReason || 'ผู้ดูแลระบบสั่งปิดเกมทุกคนทันที กรุณากลับไปเตรียมตัวสอบครับ',
        300
      );
    }

    if (body.clearGlobalAlert) {
      next.globalAlertId = '';
      next.globalAlertTitle = '';
      next.globalAlertBody = '';
      next.globalAlertSentAt = '';
      next.globalAlertSentByName = '';
    } else if (body.sendGlobalAlert) {
      const title = sanitizeControlText(body.sendGlobalAlert.title, 140);
      const alertBody = sanitizeControlText(body.sendGlobalAlert.body, 600);
      if (!title && !alertBody) {
        return res.status(400).json({ error: 'กรุณาระบุหัวข้อหรือข้อความแจ้งเตือนทุกคน' });
      }
      next.globalAlertId = `galert_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      next.globalAlertTitle = title || 'ประกาศด่วนจากผู้ดูแลระบบ';
      next.globalAlertBody = alertBody || title;
      next.globalAlertSeverity = normalizeAlertSeverity(body.sendGlobalAlert.severity);
      next.globalAlertSentAt = nowIso;
      next.globalAlertSentByName = sanitizeControlText(actor.displayName || actor.email || 'ผู้ดูแลระบบ', 80);
    }

    const saved = saveGlobalLiveControlToDb(db, next, actor.id);
    pushGlobalControlUpdate(saved);

    return res.json({
      ok: true,
      globalControl: saved,
      connectedUsersCount: userStreams.size,
    });
  });

  return router;
}
