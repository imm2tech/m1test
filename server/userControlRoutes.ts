import crypto from 'node:crypto';
import express from 'express';
import {
  checkAdminPermissionAsync,
  requireSecondaryPermission,
} from './secondaryAdminService.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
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
  evaluateUserGameGoalStatus,
  getBangkokDateKeyFromIso,
  mapLoggedGameModeToToggleKey,
  normalizeAlertSeverity,
  normalizeForceRefreshMode,
  normalizeGlobalLiveControl,
  normalizeLockScope,
  normalizeUserControlRecord,
  normalizeUserGameGoalConfig,
  sanitizeControlText,
} from '../src/lib/userControlTypes.ts';
import type {
  ForceRefreshMode,
  GlobalLiveControlRecord,
  UserControlRecord,
  UserDailyGameGoalProgress,
  UserGameGoalConfig,
} from '../src/lib/userControlTypes.ts';
import {
  getEffectivePermissionsForPrincipal,
  listSecondaryAdminRecords,
  saveSecondaryAdminRecord,
} from './secondaryAdminService.ts';
import type { SecondaryAdminPermissions } from '../src/lib/secondaryAdminTypes.ts';
import { getServerWalletDto, grantServerReward } from './economyService.ts';
import { serverErrorMessage } from './publicError.ts';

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

const GAME_SESSION_TITLE_PREFIXES = [
  'Boss Battle:',
  'Speed Blitz',
  'หอคอยนักปราชญ์',
  'Tower Climb',
];

function getBangkokDayWindowUtc(dateKey: string): { startIso: string; endIso: string } {
  const startMs = Date.parse(`${dateKey}T00:00:00+07:00`);
  const safeStartMs = Number.isFinite(startMs) ? startMs : Date.now() - 86_400_000;
  return {
    startIso: new Date(safeStartMs).toISOString(),
    endIso: new Date(safeStartMs + 24 * 60 * 60 * 1000).toISOString(),
  };
}

export function computeUserDailyGameGoalProgress(
  db: DatabaseSync,
  uid: string,
  goalInput: UserGameGoalConfig,
  dateKeyInput?: string
): UserDailyGameGoalProgress {
  const dateKey = dateKeyInput || getBangkokDateKeyFromIso();
  if (!VALID_UID_REGEX.test(uid)) {
    return {
      dateKey,
      examQuestionsToday: 0,
      gameRoundsToday: 0,
      gameActiveSecToday: 0,
      qualifyingGoalRoundsToday: 0,
      bestAccuracyToday: 0,
      goalRewardClaimedToday: false,
    };
  }
  const goal = normalizeUserGameGoalConfig(goalInput);
  const { startIso, endIso } = getBangkokDayWindowUtc(dateKey);

  // 1) Count real exam / practice / adaptive / pretest questions answered today (excluding Game Arena runs)
  let examQuestionsToday = 0;
  try {
    const examRows = db
      .prepare(
        `SELECT title, status, total_questions, attempts_json
         FROM secure_exam_sessions
         WHERE owner_user_id = ?
           AND updated_at >= ?
           AND updated_at < ?`
      )
      .all(uid, startIso, endIso) as Array<{
      title: string;
      status: string;
      total_questions: number;
      attempts_json: string;
    }>;

    for (const row of examRows) {
      const title = String(row.title || '').trim();
      if (GAME_SESSION_TITLE_PREFIXES.some((prefix) => title.startsWith(prefix))) {
        continue;
      }
      try {
        const parsed = JSON.parse(row.attempts_json || '{}') as unknown;
        const attemptList: Array<{
          selectedIndex?: number | null;
          textAnswer?: string | null;
          structuredAnswer?: Record<string, unknown> | null;
          answeredAt?: string | null;
        }> = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object'
            ? Object.values(parsed as Record<string, Record<string, unknown>>)
            : [];

        let sessionAnsweredToday = 0;
        for (const a of attemptList) {
          const hasAnswer =
            (typeof a?.selectedIndex === 'number' && a.selectedIndex >= 0) ||
            (typeof a?.textAnswer === 'string' && a.textAnswer.trim().length > 0) ||
            (a?.structuredAnswer !== null &&
              typeof a?.structuredAnswer === 'object' &&
              Object.keys(a.structuredAnswer).length > 0);
          if (!hasAnswer) continue;
          if (a.answeredAt) {
            if (getBangkokDateKeyFromIso(a.answeredAt) === dateKey) {
              sessionAnsweredToday += 1;
            }
          } else {
            sessionAnsweredToday += 1;
          }
        }
        if (sessionAnsweredToday > 0) {
          examQuestionsToday += sessionAnsweredToday;
        } else if (row.status === 'completed' && Number(row.total_questions) > 0) {
          examQuestionsToday += Math.max(0, Math.floor(Number(row.total_questions)));
        }
      } catch {
        // Skip malformed attempts JSON
      }
    }
  } catch {
    // Non-fatal if table empty
  }

  // 2) Count game runs & active seconds today + qualifying rounds for Personal Game Goal
  let gameRoundsToday = 0;
  let gameActiveSecToday = 0;
  let qualifyingGoalRoundsToday = 0;
  let bestAccuracyToday = 0;

  try {
    const runRows = db
      .prepare(
        `SELECT game_mode, accuracy, active_sec
         FROM user_game_runs
         WHERE user_id = ?
           AND completed_at >= ?
           AND completed_at < ?`
      )
      .all(uid, startIso, endIso) as Array<{
        game_mode: string;
        accuracy: number;
        active_sec: number;
      }>;

    const focusSet = new Set(goal.focusModes);
    for (const r of runRows) {
      gameRoundsToday += 1;
      const activeSec = Math.max(0, Math.min(7200, Math.round(Number(r.active_sec) || 0)));
      gameActiveSecToday += activeSec;
      const acc = Math.max(0, Math.min(100, Number(r.accuracy) || 0));
      if (acc > bestAccuracyToday) bestAccuracyToday = Math.round(acc);

      const modeKey = mapLoggedGameModeToToggleKey(r.game_mode);
      const modeMatches = focusSet.size === 0 || (modeKey !== null && focusSet.has(modeKey));
      if (modeMatches && acc >= goal.targetMinAccuracyPct) {
        qualifyingGoalRoundsToday += 1;
      }
    }
  } catch {
    // Non-fatal
  }

  // 3) Check if today's personal game goal bonus reward has already been claimed
  let goalRewardClaimedToday = false;
  try {
    const claimRow = db
      .prepare(
        `SELECT id FROM user_coin_ledger
         WHERE user_id = ?
           AND source_type = 'game_goal_bonus'
           AND related_run_id = ?
         LIMIT 1`
      )
      .get(uid, `game_goal:${dateKey}`) as { id?: string } | undefined;
    goalRewardClaimedToday = Boolean(claimRow?.id);
  } catch {
    goalRewardClaimedToday = false;
  }

  return {
    dateKey,
    examQuestionsToday,
    gameRoundsToday,
    gameActiveSecToday,
    qualifyingGoalRoundsToday,
    bestAccuracyToday,
    goalRewardClaimedToday,
  };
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
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: ControlRequest) => req.verifiedPrincipal);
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

  router.get('/live-control/stream', requireVerifiedUser, async (req: ControlRequest, res) => {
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

    const isAdminUser =
      p.role === 'SUPER_ADMIN' ||
      (p.role === 'ADMIN' &&
        (await checkAdminPermissionAsync(db, p, 'canManageLiveControl')).allowed);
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
    const globalControl = getGlobalLiveControlFromDb(db);
    if (globalControl.globalAlertId && globalControl.globalAlertId === alertId) {
      if (current.globalAlertAckId === alertId) {
        return res.json({ ok: true, userControl: current });
      }
      const updated = saveUserControlToDb(
        db,
        {
          ...current,
          globalAlertAckId: alertId,
          globalAlertAckAt: new Date().toISOString(),
        },
        current.updatedByUid || p.id
      );
      pushUserControlUpdate(p.id, updated);
      return res.json({ ok: true, userControl: updated });
    }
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

  router.get('/live-control/game-goal-progress', requireVerifiedUser, (req: ControlRequest, res) => {
    const p = req.verifiedPrincipal!;
    const userControl = getUserControlFromDb(db, p.id);
    const progress = computeUserDailyGameGoalProgress(db, p.id, userControl.gameGoal);
    const evaluation = evaluateUserGameGoalStatus({
      role: p.role,
      goal: userControl.gameGoal,
      progress,
    });
    return res.json({
      ok: true,
      dateKey: progress.dateKey,
      goal: userControl.gameGoal,
      progress,
      evaluation,
      serverTime: new Date().toISOString(),
    });
  });

  router.post('/live-control/claim-game-goal-reward', requireVerifiedUser, (req: ControlRequest, res) => {
    const p = req.verifiedPrincipal!;
    const userControl = getUserControlFromDb(db, p.id);
    const goal = userControl.gameGoal;
    const progress = computeUserDailyGameGoalProgress(db, p.id, goal);
    const evaluation = evaluateUserGameGoalStatus({
      role: p.role,
      goal,
      progress,
    });

    if (!goal.enabled || !evaluation.missionActive) {
      return res.status(400).json({ error: 'ยังไม่ได้ตั้งเป้าหมายเกมรายวันสำหรับบัญชีนี้' });
    }
    if (!evaluation.missionCompleted) {
      return res.status(400).json({
        error: `ยังไม่ครบเป้าหมายวันนี้ (${progress.qualifyingGoalRoundsToday}/${goal.targetRounds} รอบที่แม่นยำ ≥ ${goal.targetMinAccuracyPct}%)`,
      });
    }
    if (goal.bonusCoins <= 0) {
      return res.status(400).json({ error: 'เป้าหมายนี้ไม่ได้กำหนดเหรียญโบนัส' });
    }

    const relatedKey = `game_goal:${progress.dateKey}`;
    const nowIso = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      const existingClaim = db
        .prepare(
          `SELECT id, delta_coins, balance_after
           FROM user_coin_ledger
           WHERE user_id = ?
             AND source_type = 'game_goal_bonus'
             AND related_run_id = ?
           LIMIT 1`
        )
        .get(p.id, relatedKey) as
        | { id: string; delta_coins: number; balance_after: number }
        | undefined;

      if (existingClaim) {
        db.exec('COMMIT');
        const nextProgress = { ...progress, goalRewardClaimedToday: true };
        return res.json({
          ok: true,
          alreadyClaimed: true,
          coinsAwarded: 0,
          balanceAfter: getServerWalletDto(db, p.id).coins,
          wallet: getServerWalletDto(db, p.id),
          progress: nextProgress,
          evaluation: evaluateUserGameGoalStatus({
            role: p.role,
            goal,
            progress: nextProgress,
          }),
        });
      }

      const bonusCoins = Math.max(1, Math.min(300, Math.round(goal.bonusCoins)));
      // Credit the server wallet (single source of truth), not just history.
      const grant = grantServerReward(db, {
        userId: p.id,
        displayName: p.displayName,
        idempotencyKey: `game-goal:${p.id}:${progress.dateKey}`,
        sourceType: 'game_goal_bonus',
        sourceLabel: 'โบนัสเป้าหมายการเล่นเกมรายวัน',
        requestedCoins: bonusCoins,
        requestedXp: 0,
        detail: `พิชิตเป้าหมาย ${progress.qualifyingGoalRoundsToday}/${goal.targetRounds} รอบ (แม่น ≥ ${goal.targetMinAccuracyPct}%) ประจำวันที่ ${progress.dateKey}`,
        breakdown: [{ label: 'โบนัสพิชิตเป้าหมายเกมรายวัน', coins: bonusCoins }],
        relatedRunId: relatedKey,
        bypassMinActivityCheck: true,
        applyDiminishingReturns: false,
      });
      const balanceAfter = grant.wallet.coins;

      db.exec('COMMIT');

      const nextProgress: UserDailyGameGoalProgress = {
        ...progress,
        goalRewardClaimedToday: true,
      };
      return res.json({
        ok: true,
        alreadyClaimed: false,
        coinsAwarded: bonusCoins,
        balanceAfter,
        progress: nextProgress,
        evaluation: evaluateUserGameGoalStatus({
          role: p.role,
          goal,
          progress: nextProgress,
        }),
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      return res.status(500).json({
        error: serverErrorMessage(err, 'ไม่สามารถบันทึกเหรียญโบนัสเป้าหมายได้'),
      });
    }
  });

  /* ==================== ADMIN LIVE CONTROLS ==================== */

  router.get('/admin/user-controls', requireVerifiedUser, requireAdmin, requirePerm('canManageLiveControl'), (_req: ControlRequest, res) => {
    const controls = getAllUserControlsFromDb(db);
    const globalControl = getGlobalLiveControlFromDb(db);
    const dateKey = getBangkokDateKeyFromIso();
    const todayProgressByUid: Record<string, UserDailyGameGoalProgress> = {};
    try {
      const uidRows = db
        .prepare('SELECT id FROM users ORDER BY created_at DESC LIMIT 300')
        .all() as Array<{ id: string }>;
      const allUids = new Set<string>([
        ...Object.keys(controls),
        ...uidRows.map((r) => r.id),
      ]);
      for (const uid of allUids) {
        const ctrl = controls[uid] ?? createDefaultUserControl(uid);
        todayProgressByUid[uid] = computeUserDailyGameGoalProgress(db, uid, ctrl.gameGoal, dateKey);
      }
    } catch {
      // Non-fatal
    }
    return res.json({
      controls,
      globalControl,
      todayProgressByUid,
      onlineUserIds: Array.from(userStreams.keys()),
      serverTime: new Date().toISOString(),
    });
  });

  router.put('/admin/user-controls/:targetUid', requireVerifiedUser, requireAdmin, requirePerm('canManageLiveControl'), (req: ControlRequest, res) => {
    const actor = req.verifiedPrincipal!;
    const targetUid = sanitizeText(String(req.params.targetUid || ''), 128);
    if (!VALID_UID_REGEX.test(targetUid)) {
      return res.status(400).json({ error: 'Invalid target user ID' });
    }
    if (targetUid === actor.id) {
      return res.status(400).json({ error: 'ไม่สามารถล็อกหรือบังคับปิดเกมบัญชีของตัวคุณเองได้' });
    }

    // Protect SUPER_ADMIN and other ADMIN accounts from being locked by regular ADMIN
    const targetDbUser = db
      .prepare('SELECT role FROM users WHERE id = ?')
      .get(targetUid) as { role?: string } | undefined;
    if (
      (targetDbUser?.role === 'SUPER_ADMIN' || targetDbUser?.role === 'ADMIN') &&
      actor.role !== 'SUPER_ADMIN'
    ) {
      return res.status(403).json({ error: 'แอดมินรองไม่สามารถล็อกหรือควบคุมบัญชีแอดมินด้วยกันได้' });
    }

    const body = (req.body ?? {}) as {
      lockScope?: string;
      lockReason?: string;
      useCustomGameAccess?: boolean;
      gameArenaEnabled?: boolean;
      allowedGameModes?: Record<string, boolean>;
      gameGoal?: Partial<UserGameGoalConfig>;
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
    if (body.gameGoal && typeof body.gameGoal === 'object') {
      next.gameGoal = normalizeUserGameGoalConfig({
        ...current.gameGoal,
        ...body.gameGoal,
      });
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
          `lock=${saved.lockScope}, customGame=${saved.useCustomGameAccess}, arena=${saved.gameArenaEnabled}, goalOn=${saved.gameGoal.enabled}, reqExam=${saved.gameGoal.requireExamQuestionsBeforeGame}, maxR=${saved.gameGoal.dailyMaxRounds}, maxMin=${saved.gameGoal.dailyMaxMinutes}, forceCloseSeq=${saved.forceCloseGameSeq}, alert=${saved.activeAlertId ? saved.activeAlertTitle : 'none'}`,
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

  router.post('/admin/user-controls/global', requireVerifiedUser, requireAdmin, async (req: ControlRequest, res) => {
    const actor = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      systemLocked?: boolean;
      systemLockReason?: string;
      triggerForceCloseAllGames?: boolean;
      forceCloseAllReason?: string;
      globalGameKillSwitch?: boolean;
      globalGameKillReason?: string;
      mathFoundationMandatory?: boolean;
      mathFoundationMessageTh?: string;
      englishFoundationMandatory?: boolean;
      englishFoundationMessageTh?: string;
      scienceFoundationMandatory?: boolean;
      scienceFoundationMessageTh?: string;
      sendGlobalAlert?: {
        title?: string;
        body?: string;
        severity?: string;
      };
      clearGlobalAlert?: boolean;
      triggerForceRefresh?: boolean;
      forceRefreshMode?: ForceRefreshMode;
      forceRefreshReason?: string;
    };

    const touchesSystemLock =
      typeof body.systemLocked === 'boolean' || typeof body.systemLockReason === 'string';
    const touchesOtherLiveControl =
      typeof body.globalGameKillSwitch === 'boolean' ||
      Boolean(body.triggerForceCloseAllGames) ||
      Boolean(body.triggerForceRefresh) ||
      Boolean(body.sendGlobalAlert) ||
      Boolean(body.clearGlobalAlert) ||
      typeof body.mathFoundationMandatory === 'boolean' ||
      typeof body.mathFoundationMessageTh === 'string' ||
      typeof body.englishFoundationMandatory === 'boolean' ||
      typeof body.englishFoundationMessageTh === 'string' ||
      typeof body.scienceFoundationMandatory === 'boolean' ||
      typeof body.scienceFoundationMessageTh === 'string';

    if (touchesSystemLock) {
      const lockPerm = await checkAdminPermissionAsync(db, actor, 'canToggleSystemLock');
      if (!lockPerm.allowed) {
        return res.status(lockPerm.status).json({ error: lockPerm.error });
      }
    }
    if (touchesOtherLiveControl) {
      const livePerm = await checkAdminPermissionAsync(db, actor, 'canManageLiveControl');
      if (!livePerm.allowed) {
        return res.status(livePerm.status).json({ error: livePerm.error });
      }
    }

    const current = getGlobalLiveControlFromDb(db);
    const nowIso = new Date().toISOString();
    const next: GlobalLiveControlRecord = { ...current };

    if (typeof body.systemLocked === 'boolean') {
      next.systemLocked = body.systemLocked;
      if (body.systemLocked) {
        next.systemLockReason = sanitizeControlText(
          body.systemLockReason ||
            'ระบบถูกปิดล็อกชั่วคราวโดยผู้ดูแลระบบ กรุณารอผู้ดูแลระบบเปิดใช้งานอีกครั้งครับ',
          300
        );
        next.systemLockedAt = nowIso;
        next.systemLockedByName = sanitizeControlText(
          actor.displayName || actor.email || 'ผู้ดูแลระบบ',
          80
        );
        // Immediately eject any active games when the whole system is locked
        next.forceCloseAllGamesSeq = Math.max(
          current.forceCloseAllGamesSeq + 1,
          Math.floor(Date.now() / 1000)
        );
        next.forceCloseAllReason = next.systemLockReason;
      } else {
        next.systemLockReason = '';
        next.systemLockedAt = '';
        next.systemLockedByName = '';
      }
    } else if (typeof body.systemLockReason === 'string' && next.systemLocked) {
      next.systemLockReason = sanitizeControlText(body.systemLockReason, 300);
    }

    if (typeof body.mathFoundationMandatory === 'boolean') {
      next.mathFoundationMandatory = body.mathFoundationMandatory;
    }
    if (typeof body.mathFoundationMessageTh === 'string') {
      next.mathFoundationMessageTh =
        sanitizeControlText(body.mathFoundationMessageTh, 300) ||
        DEFAULT_GLOBAL_LIVE_CONTROL.mathFoundationMessageTh;
    }
    if (typeof body.englishFoundationMandatory === 'boolean') {
      next.englishFoundationMandatory = body.englishFoundationMandatory;
    }
    if (typeof body.englishFoundationMessageTh === 'string') {
      next.englishFoundationMessageTh =
        sanitizeControlText(body.englishFoundationMessageTh, 300) ||
        DEFAULT_GLOBAL_LIVE_CONTROL.englishFoundationMessageTh;
    }
    if (typeof body.scienceFoundationMandatory === 'boolean') {
      next.scienceFoundationMandatory = body.scienceFoundationMandatory;
    }
    if (typeof body.scienceFoundationMessageTh === 'string') {
      next.scienceFoundationMessageTh =
        sanitizeControlText(body.scienceFoundationMessageTh, 300) ||
        DEFAULT_GLOBAL_LIVE_CONTROL.scienceFoundationMessageTh;
    }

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

    if (body.triggerForceRefresh) {
      next.forceRefreshSeq = Math.max(
        current.forceRefreshSeq + 1,
        Math.floor(Date.now() / 1000)
      );
      next.forceRefreshMode = normalizeForceRefreshMode(body.forceRefreshMode);
      next.forceRefreshReason = sanitizeControlText(
        body.forceRefreshReason ||
          'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ กรุณารีเฟรชหน้าจอเพื่อรับฟีเจอร์ล่าสุดครับ',
        300
      );
      next.forceRefreshTriggeredAt = nowIso;
      next.forceRefreshByName = sanitizeControlText(
        actor.displayName || actor.email || 'ผู้ดูแลระบบ',
        80
      );
    }

    const saved = saveGlobalLiveControlToDb(db, next, actor.id);
    pushGlobalControlUpdate(saved);

    // Record audit trail for global system lock / live control changes
    try {
      db.prepare(`
        INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, ip_address, status, detail)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?)
      `).run(
        `aud_${crypto.randomBytes(8).toString('hex')}`,
        nowIso,
        actor.id,
        actor.role,
        touchesSystemLock
          ? 'ADMIN_SYSTEM_LOCK_TOGGLED'
          : body.triggerForceRefresh
            ? 'ADMIN_FORCE_REFRESH_BROADCAST'
            : 'ADMIN_GLOBAL_LIVE_CONTROL',
        'system_global',
        String(req.ip || ''),
        sanitizeText(
          `systemLocked=${saved.systemLocked}, reason="${saved.systemLockReason}", gameKill=${saved.globalGameKillSwitch}, forceRefreshSeq=${saved.forceRefreshSeq}, forceRefreshMode=${saved.forceRefreshMode}`,
          400
        )
      );
    } catch {
      // Non-fatal
    }

    return res.json({
      ok: true,
      globalControl: saved,
      connectedUsersCount: userStreams.size,
    });
  });

  /* ==================== SECONDARY ADMIN PERMISSIONS MANAGEMENT ==================== */

  router.get('/admin/secondary-admins/me', requireVerifiedUser, requireAdmin, (req: ControlRequest, res) => {
    const actor = req.verifiedPrincipal!;
    const effective = getEffectivePermissionsForPrincipal(db, actor);
    return res.json({
      ok: true,
      uid: actor.id,
      role: actor.role,
      adminLabel: effective.adminLabel,
      permissions: effective.permissions,
    });
  });

  router.get('/admin/secondary-admins', requireVerifiedUser, requireAdmin, (req: ControlRequest, res) => {
    const actor = req.verifiedPrincipal!;
    if (actor.role === 'SUPER_ADMIN') {
      return res.json({
        ok: true,
        records: listSecondaryAdminRecords(db),
      });
    }
    const mine = getEffectivePermissionsForPrincipal(db, actor);
    return res.json({
      ok: true,
      records: {
        [actor.id]: {
          uid: actor.id,
          adminLabel: mine.adminLabel,
          permissions: mine.permissions,
          updatedByUid: '',
          updatedAt: '',
        },
      },
    });
  });

  router.put(
    '/admin/secondary-admins/:targetUid/permissions',
    requireVerifiedUser,
    requireAdmin,
    (req: ControlRequest, res) => {
      const actor = req.verifiedPrincipal!;
      if (actor.role !== 'SUPER_ADMIN') {
        return res.status(403).json({
          error: 'เฉพาะแอดมินหลัก (SUPER_ADMIN) เท่านั้นที่สามารถกำหนดสิทธิ์แอดมินรองได้',
        });
      }
      const targetUid = sanitizeText(String(req.params.targetUid || ''), 128);
      if (!VALID_UID_REGEX.test(targetUid)) {
        return res.status(400).json({ error: 'รหัสผู้ใช้แอดมินรองไม่ถูกต้อง' });
      }
      if (targetUid === actor.id) {
        return res.status(400).json({ error: 'ไม่สามารถแก้ไขสิทธิ์แอดมินรองของบัญชีแอดมินหลักตนเองได้' });
      }

      const body = (req.body ?? {}) as {
        adminLabel?: string;
        permissions?: Partial<SecondaryAdminPermissions>;
      };

      const saved = saveSecondaryAdminRecord(db, {
        uid: targetUid,
        adminLabel: typeof body.adminLabel === 'string' ? body.adminLabel : undefined,
        permissions: body.permissions && typeof body.permissions === 'object' ? body.permissions : {},
        updatedByUid: actor.id,
      });

      const nowIso = new Date().toISOString();
      try {
        db.prepare(`
          INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, ip_address, status, detail)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?)
        `).run(
          `aud_${crypto.randomBytes(8).toString('hex')}`,
          nowIso,
          actor.id,
          actor.role,
          'SUPER_ADMIN_UPDATE_SUB_ADMIN_PERMISSIONS',
          targetUid,
          String(req.ip || ''),
          sanitizeText(
            `label="${saved.adminLabel}", perms=${JSON.stringify(saved.permissions)}`,
            400
          )
        );
      } catch {
        // Non-fatal
      }

      return res.json({
        ok: true,
        record: saved,
      });
    }
  );

  return router;
}
