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
import {
  SERVER_SHOP_CATALOG,
  claimServerDailyQuest,
  consumeServerPowerup,
  equipCosmeticServer,
  getServerDailyQuests,
  getServerWalletDto,
  grantServerReward,
  normalizeStoredBreakdown,
  openServerTreasureChest,
  reconcileLegacyWallet,
  purchaseShopItemServer,
} from './economyService.ts';
import type { WalletEquipped, WalletInventory } from './economyService.ts';
import {
  evaluateAccessGate,
  getStudentGradeRecord,
  getSystemSettings,
  hasParentCurfewPin,
  recordAntiSpeedAlert,
  resetDailyPretestForStudent,
  setParentCurfewPin,
  setStudentGradeRecord,
  unlockCurfewByAdmin,
  unlockCurfewWithParentPin,
  updateSystemSettings,
} from './governanceService.ts';
import {
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  recordStudentSeenQuestions,
  selectQuestionsForExam,
  shuffleChoicesForDelivery,
  toSanitizedPublicQuestion,
} from './secureQuestionStore.ts';
import { sanitizeHint } from './questionBank/hintOverrides.ts';
import { normalizeStudentGradeLevel } from '../src/lib/gradePolicy.ts';
import type { SubjectKey } from '../src/types/exam.ts';
import { publicErrorMessage } from './publicError.ts';
import {
  getCurfewStatus,
  getStudentCurfewSetting,
  normalizeCurfewTime,
  resumeStudentSessionsAfterCurfew,
  upsertStudentCurfewSetting,
} from './curfewService.ts';
import {
  DAILY_PRETEST_PRESETS,
  deleteDailyPretestSchedule,
  isValidScheduleDate,
  listDailyPretestSchedule,
  presetStartHour,
  upsertDailyPretestSchedule,
} from './dailyPretestSchedule.ts';
import type { DailyPretestPresetKey } from './dailyPretestSchedule.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import { getGlobalLiveControlFromDb, getUserControlFromDb } from './userControlRoutes.ts';
import {
  mapLoggedGameModeToToggleKey,
  resolveEffectiveGameAccess,
} from '../src/lib/userControlTypes.ts';

interface GovRequest extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface GovernanceEconomyRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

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

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  str = str.replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  // Guard against spreadsheet formula injection (=, +, -, @, tab),
  // same as the admin command export.
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface JsonResult {
  status: number;
  body: unknown;
}

function jsonResult(status: number, body: unknown): JsonResult {
  return { status, body };
}

/**
 * Run a synchronous unit of work inside BEGIN IMMEDIATE so the
 * read-check-write sequences in the economy / game-session handlers
 * (idempotency check + wallet write, session read + answer append,
 * finish status flip + reward grant) are atomic against concurrent
 * requests on the same connection pool. Same pattern as
 * server/activitySessionService.ts: re-entrant when already inside a
 * transaction, best-effort busy_timeout, callback MUST be sync
 * (never await inside the transaction), COMMIT on success and
 * ROLLBACK on throw. Handlers return a JsonResult instead of writing
 * the response themselves, so the COMMIT always happens before the
 * response is sent and a thrown error rolls back every partial write
 * instead of being caught inside the transaction and committed.
 */
function withImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  try {
    db.exec('PRAGMA busy_timeout = 5000');
  } catch {
    // best-effort only; BEGIN IMMEDIATE below is the real guard
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // transaction may already be gone; surface the original error
    }
    throw err;
  }
}

export function createGovernanceEconomyRouter(
  db: DatabaseSync,
  options: GovernanceEconomyRouterOptions
): Router {
  const router = express.Router();
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: GovRequest) => req.verifiedPrincipal);
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ??
    ((token: string, opts?: { bypassCache?: boolean }) =>
      resolveFirebaseBearerPrincipal(token, {
        ...opts,
        tokenVerifier: options.googleTokenVerifier,
      }));

  const requireVerifiedUser = async (req: GovRequest, res: Response, next: NextFunction) => {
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

  const requireAdmin = (req: GovRequest, res: Response, next: NextFunction) => {
    const p = req.verifiedPrincipal;
    if (!p) return res.status(401).json({ error: 'Authentication required' });
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    return next();
  };

  /**
   * Wrap a synchronous handler in an immediate transaction. The handler
   * returns { status, body }; the response is written only after COMMIT.
   * A thrown error rolls back, then maps to the same 400 + Thai message
   * the handler used to produce in its own catch block. Pass
   * fallbackErrorTh = null to rethrow (preserves the previous
   * bubble-to-Express behaviour for handlers that had no catch block).
   */
  const transactional =
    (handler: (req: GovRequest) => JsonResult, fallbackErrorTh: string | null) =>
    (req: GovRequest, res: Response) => {
      try {
        const out = withImmediateTransaction(db, () => handler(req));
        return res.status(out.status).json(out.body);
      } catch (err) {
        if (fallbackErrorTh === null) throw err;
        return res.status(400).json({ error: publicErrorMessage(err, fallbackErrorTh) });
      }
    };

  /* ==================== GOVERNANCE: STATUS, GRADE LOCK, CURFEW & SETTINGS ==================== */

  router.get('/governance/status', requireVerifiedUser, (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const targetAction = (typeof req.query.action === 'string' ? req.query.action : 'status') as
      | 'exam'
      | 'game'
      | 'multiplayer'
      | 'daily_pretest'
      | 'status';
    const gate = evaluateAccessGate(db, {
      userId: p.id,
      role: p.role,
      targetAction,
      passToken: req.header('x-pretest-pass-token') ?? null,
      gradeLevel: p.gradeLevel ?? null,
      gradeAcademicYear: p.gradeAcademicYear ?? null,
    });
    const announcements = db
      .prepare(
        'SELECT id, title, body, severity, active, created_by, created_at, updated_at FROM system_announcements WHERE active = 1 ORDER BY updated_at DESC LIMIT 10'
      )
      .all() as Array<Record<string, unknown>>;

    const wallet = getServerWalletDto(db, p.id);
    const parentHasPin = p.role === 'PARENT' ? hasParentCurfewPin(db, p.id) : false;

    res.json({
      gate,
      announcements: announcements.map((a) => ({
        id: String(a.id),
        title: String(a.title),
        body: String(a.body),
        severity: String(a.severity),
        active: Boolean(a.active),
        createdAt: String(a.created_at),
        updatedAt: String(a.updated_at),
      })),
      wallet,
      parentHasPin,
    });
  });

  router.post('/governance/grade/lock', requireVerifiedUser, async (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { userId?: string; gradeLevel?: string };
    const isAdmin = p.role === 'ADMIN' || p.role === 'SUPER_ADMIN';
    const targetUserId = isAdmin && body.userId ? sanitizeText(body.userId, 128) : p.id;

    if (!isAdmin && targetUserId !== p.id) {
      return res.status(403).json({ error: 'Cannot change another student grade' });
    }
    if (isAdmin && targetUserId !== p.id) {
      const perm = await checkAdminPermissionAsync(db, p, 'canManageUsers');
      if (!perm.allowed) return res.status(perm.status).json({ error: perm.error });
    }
    const gradeLevel = normalizeStudentGradeLevel(body.gradeLevel, 'P6');
    try {
      const record = setStudentGradeRecord(db, {
        userId: targetUserId,
        gradeLevel,
        actorUserId: p.id,
        actorRole: p.role,
      });
      return res.json({ ok: true, grade: record });
    } catch (err) {
      return res.status(403).json({ error: publicErrorMessage(err, 'ระดับชั้นถูกล็อกไว้ ไม่สามารถเปลี่ยนได้') });
    }
  });

  router.post('/governance/parent-pin/set', requireVerifiedUser, async (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    if (p.role !== 'PARENT' && p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'เฉพาะบัญชีผู้ปกครองเท่านั้นที่ตั้งรหัสปลดล็อกเคอร์ฟิวได้' });
    }
    const body = (req.body ?? {}) as { pin?: string };
    try {
      await setParentCurfewPin(db, p.id, String(body.pin ?? ''));
      return res.json({ ok: true, message: 'บันทึกรหัส PIN ปลดล็อกเคอร์ฟิวแบบเข้ารหัสเรียบร้อยแล้ว' });
    } catch (err) {
      const status = (err as { status?: number })?.status === 429 ? 429 : 400;
      return res.status(status).json({ error: publicErrorMessage(err, 'รหัส PIN ไม่ถูกต้อง') });
    }
  });

  router.post('/governance/curfew/unlock', requireVerifiedUser, async (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      studentUserId?: string;
      pin?: string;
      reason?: string;
      parentLinkVerified?: boolean;
    };
    const studentUserId = sanitizeText(body.studentUserId || '', 128);
    if (!studentUserId) {
      return res.status(400).json({ error: 'กรุณาระบุรหัสนักเรียนที่ต้องการปลดล็อกเคอร์ฟิว' });
    }

    if (p.role === 'ADMIN' || p.role === 'SUPER_ADMIN') {
      const result = unlockCurfewByAdmin(db, {
        adminUserId: p.id,
        adminRole: p.role,
        studentUserId,
        reason: sanitizeText(body.reason || 'แอดมินปลดล็อกเคอร์ฟิวคืนนี้', 200),
      });
      resumeStudentSessionsAfterCurfew(db, studentUserId);
      return res.json(result);
    }

    if (p.role !== 'PARENT') {
      return res.status(403).json({ error: 'เฉพาะผู้ปกครองที่เชื่อมโยงกับลูกหรือผู้ดูแลระบบเท่านั้นที่ปลดล็อกเคอร์ฟิวได้' });
    }

    try {
      const result = await unlockCurfewWithParentPin(db, {
        parentUserId: p.id,
        studentUserId,
        pin: String(body.pin ?? ''),
        reason: sanitizeText(body.reason || '', 200),
      });
      resumeStudentSessionsAfterCurfew(db, studentUserId);
      return res.json(result);
    } catch (err) {
      const msg = publicErrorMessage(err, 'ปลดล็อกเคอร์ฟิวไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      const status = (err as { status?: number })?.status === 429 || msg.includes('พัก') ? 429 : msg.includes('เฉพาะบัญชีลูก') ? 403 : 400;
      return res.status(status).json({ error: msg });
    }
  });

  router.get('/governance/settings', requireVerifiedUser, (_req, res) => {
    res.json({ settings: getSystemSettings(db) });
  });

  router.put('/governance/settings', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as Partial<{
      m1ExamDateP6: string;
      onetExamDateP6: string;
      pretestEnabled: boolean;
      pretestStartHour: number;
      pretestPassScore: number;
      curfewEnabled: boolean;
      curfewStartHour: number;
      enabledGameModes: Record<string, boolean>;
      gradeGamePolicies: Record<string, unknown>;
      antiGuessingPolicy: Record<string, unknown>;
    }>;
    const settings = updateSystemSettings(db, body as Parameters<typeof updateSystemSettings>[1], p.id);
    res.json({ ok: true, settings });
  });

  router.get('/governance/announcements', requireVerifiedUser, async (req: GovRequest, res) => {
    const isAdmin = req.verifiedPrincipal!.role === 'ADMIN' || req.verifiedPrincipal!.role === 'SUPER_ADMIN';
    const includeInactive =
      isAdmin &&
      req.query.all === 'true' &&
      (await checkAdminPermissionAsync(db, req.verifiedPrincipal!, 'canManageGovernance')).allowed;
    const rows = (
      includeInactive
        ? db.prepare('SELECT * FROM system_announcements ORDER BY updated_at DESC LIMIT 50').all()
        : db.prepare('SELECT * FROM system_announcements WHERE active = 1 ORDER BY updated_at DESC LIMIT 15').all()
    ) as Array<Record<string, unknown>>;

    res.json({
      announcements: rows.map((a) => ({
        id: String(a.id),
        title: String(a.title),
        body: String(a.body),
        severity: String(a.severity),
        active: Boolean(a.active),
        createdBy: String(a.created_by),
        createdAt: String(a.created_at),
        updatedAt: String(a.updated_at),
      })),
    });
  });

  router.post('/governance/announcements', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      id?: string;
      title?: string;
      body?: string;
      severity?: string;
      active?: boolean;
    };
    const title = sanitizeText(body.title || '', 140);
    const content = sanitizeText(body.body || '', 1000);
    if (!title || !content) {
      return res.status(400).json({ error: 'กรุณาระบุหัวข้อและข้อความประกาศ' });
    }
    const severity = body.severity === 'urgent' || body.severity === 'warning' ? body.severity : 'info';
    const active = body.active !== false ? 1 : 0;
    const id = body.id ? sanitizeText(body.id, 80) : `ann_${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO system_announcements (id, title, body, severity, active, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        body = excluded.body,
        severity = excluded.severity,
        active = excluded.active,
        updated_at = excluded.updated_at
    `).run(id, title, content, severity, active, p.id, nowIso, nowIso);

    return res.status(201).json({ ok: true, id });
  });

  router.delete('/governance/announcements/:id', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const id = sanitizeText(req.params.id || '', 80);
    db.prepare('DELETE FROM system_announcements WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  router.post('/governance/admin/reset-pretest', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { studentUserId?: string };
    const studentUserId = sanitizeText(body.studentUserId || '', 128);
    if (!studentUserId) {
      return res.status(400).json({ error: 'กรุณาระบุรหัสนักเรียน' });
    }
    const result = resetDailyPretestForStudent(db, studentUserId);
    res.json({ ok: true, ...result });
  });

  router.get('/governance/admin/speed-alerts', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80)));
    const userId = typeof req.query.userId === 'string' ? sanitizeText(req.query.userId, 128) : '';
    const rows = (
      userId
        ? db
            .prepare('SELECT * FROM anti_speed_alerts WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
            .all(userId, limit)
        : db.prepare('SELECT * FROM anti_speed_alerts ORDER BY created_at DESC LIMIT ?').all(limit)
    ) as Array<Record<string, unknown>>;

    res.json({
      alerts: rows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        displayName: String(r.display_name || ''),
        sessionId: String(r.session_id),
        mode: String(r.mode),
        questionId: String(r.question_id),
        elapsedMs: Number(r.elapsed_ms),
        createdAt: String(r.created_at),
      })),
    });
  });

  // Per-student whole-system curfew settings + live status for admin.
  // Student identities live in Turso, so the client passes the student
  // ids it already lists; settings/status are computed here.
  router.get('/governance/admin/curfew-students', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req, res) => {
    const settings = getSystemSettings(db);
    const defaultStartTime = `${String(settings.curfewStartHour).padStart(2, '0')}:00`;
    const ids = String(req.query.ids || '')
      .split(',')
      .map((id) => sanitizeText(id.trim(), 128))
      .filter(Boolean)
      .slice(0, 200);
    res.json({
      masterEnabled: settings.curfewEnabled,
      defaultStartTime,
      students: ids.map((uid) => ({
        uid,
        setting: getStudentCurfewSetting(db, uid, defaultStartTime),
        status: getCurfewStatus(db, {
          uid,
          role: 'STUDENT',
          masterEnabled: settings.curfewEnabled,
          defaultStartTime,
        }),
      })),
    });
  });

  router.put('/governance/admin/curfew-students/:uid', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const uid = sanitizeText(req.params.uid || '', 128);
    if (!uid) return res.status(400).json({ error: 'กรุณาระบุรหัสนักเรียน' });
    const body = (req.body ?? {}) as {
      enabled?: unknown;
      startTime?: unknown;
      endTime?: unknown;
      exempt?: unknown;
    };
    const settings = getSystemSettings(db);
    const defaultStartTime = `${String(settings.curfewStartHour).padStart(2, '0')}:00`;
    const current = getStudentCurfewSetting(db, uid, defaultStartTime);
    const startTime =
      body.startTime !== undefined ? normalizeCurfewTime(body.startTime, '') : current.startTime;
    const endTime =
      body.endTime !== undefined ? normalizeCurfewTime(body.endTime, '') : current.endTime;
    if (!startTime || !endTime) {
      return res.status(400).json({ error: 'เวลาเคอร์ฟิวต้องเป็นรูปแบบ HH:MM เช่น 20:00' });
    }
    if (startTime === endTime) {
      return res.status(400).json({ error: 'เวลาเริ่มและเวลาสิ้นสุดเคอร์ฟิวต้องไม่เท่ากัน' });
    }
    const setting = upsertStudentCurfewSetting(
      db,
      uid,
      {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        startTime,
        endTime,
        exempt: typeof body.exempt === 'boolean' ? body.exempt : undefined,
      },
      p.id,
      defaultStartTime
    );
    const status = getCurfewStatus(db, {
      uid,
      role: 'STUDENT',
      masterEnabled: settings.curfewEnabled,
      defaultStartTime,
    });
    if (!status.activeNow) resumeStudentSessionsAfterCurfew(db, uid);
    return res.json({ ok: true, setting, status });
  });

  // Daily Pretest per-date start-hour overrides (school day / holiday /
  // custom). Default applies all day from the governance start hour.
  router.get('/governance/admin/daily-schedule', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req, res) => {
    const settings = getSystemSettings(db);
    const from =
      typeof req.query.from === 'string' && isValidScheduleDate(req.query.from)
        ? req.query.from
        : getBangkokDateKey(new Date());
    res.json({
      defaultStartHour: settings.pretestStartHour,
      presets: DAILY_PRETEST_PRESETS,
      schedule: listDailyPretestSchedule(db, from),
    });
  });

  router.put('/governance/admin/daily-schedule/:date', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const date = sanitizeText(req.params.date || '', 10);
    if (!isValidScheduleDate(date)) {
      return res.status(400).json({ error: 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD' });
    }
    const body = (req.body ?? {}) as {
      preset?: unknown;
      startHour?: unknown;
      note?: unknown;
    };
    const presetRaw = typeof body.preset === 'string' ? body.preset : 'custom';
    const preset: DailyPretestPresetKey =
      presetRaw === 'all_day' || presetRaw === 'school_day' || presetRaw === 'holiday'
        ? presetRaw
        : 'custom';
    let startHour: number;
    if (preset !== 'custom') {
      startHour = presetStartHour(preset)!;
    } else {
      const n = Math.floor(Number(body.startHour));
      if (!Number.isFinite(n) || n < 0 || n > 23) {
        return res.status(400).json({ error: 'เวลาเริ่ม Daily ต้องเป็นชั่วโมง 0–23' });
      }
      startHour = n;
    }
    const row = upsertDailyPretestSchedule(db, {
      date,
      startHour,
      preset,
      note: sanitizeText(body.note || '', 120),
      updatedBy: p.id,
    });
    return res.json({ ok: true, row });
  });

  router.delete('/governance/admin/daily-schedule/:date', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req, res) => {
    const date = sanitizeText(req.params.date || '', 10);
    if (!isValidScheduleDate(date)) {
      return res.status(400).json({ error: 'วันที่ต้องเป็นรูปแบบ YYYY-MM-DD' });
    }
    const deleted = deleteDailyPretestSchedule(db, date);
    return res.json({ ok: true, deleted });
  });

  router.get('/governance/admin/curfew-unlocks', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM curfew_unlocks ORDER BY created_at DESC LIMIT 100')
      .all() as Array<Record<string, unknown>>;
    res.json({
      unlocks: rows.map((r) => ({
        id: String(r.id),
        studentUserId: String(r.student_user_id),
        bangkokDate: String(r.bangkok_date),
        unlockedByUserId: String(r.unlocked_by_user_id),
        unlockedByRole: String(r.unlocked_by_role),
        reason: String(r.reason || ''),
        createdAt: String(r.created_at),
      })),
    });
  });

  router.get('/governance/admin/export-csv', requireVerifiedUser, requireAdmin, requirePerm('canManageGovernance'), (req, res) => {
    const type = typeof req.query.type === 'string' ? req.query.type : 'ledger';
    const userId = typeof req.query.userId === 'string' ? sanitizeText(req.query.userId, 128) : '';
    const fromIso = typeof req.query.from === 'string' ? sanitizeText(req.query.from, 40) : '';
    const toIso = typeof req.query.to === 'string' ? sanitizeText(req.query.to, 40) : '';

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];
    if (userId) {
      whereClauses.push('user_id = ?');
      params.push(userId);
    }
    if (fromIso) {
      whereClauses.push('created_at >= ?');
      params.push(fromIso);
    }
    if (toIso) {
      whereClauses.push('created_at <= ?');
      params.push(toIso);
    }
    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    let csv = '';
    if (type === 'activity') {
      const rows = db
        .prepare(
          `SELECT id, user_id, display_name, category, event_type, module_key, title, detail, duration_sec, paused_sec, created_at FROM user_activity_events ${whereSql} ORDER BY created_at DESC LIMIT 5000`
        )
        .all(...params) as Array<Record<string, unknown>>;
      const header = 'id,user_id,display_name,category,event_type,module_key,title,detail,duration_sec,paused_sec,created_at';
      const lines = rows.map((r) =>
        [
          r.id, r.user_id, r.display_name, r.category, r.event_type, r.module_key,
          r.title, r.detail, r.duration_sec, r.paused_sec, r.created_at,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      csv = `\uFEFF${header}\n${lines.join('\n')}`;
    } else if (type === 'speed_alerts') {
      const rows = db
        .prepare(
          `SELECT id, user_id, display_name, session_id, mode, question_id, elapsed_ms, created_at FROM anti_speed_alerts ${whereSql} ORDER BY created_at DESC LIMIT 5000`
        )
        .all(...params) as Array<Record<string, unknown>>;
      const header = 'id,user_id,display_name,session_id,mode,question_id,elapsed_ms,created_at';
      const lines = rows.map((r) =>
        [r.id, r.user_id, r.display_name, r.session_id, r.mode, r.question_id, r.elapsed_ms, r.created_at]
          .map(escapeCsvCell)
          .join(',')
      );
      csv = `\uFEFF${header}\n${lines.join('\n')}`;
    } else {
      const rows = db
        .prepare(
          `SELECT id, user_id, display_name, direction, source_type, source_label, delta_coins, delta_xp, balance_after, detail, created_at FROM user_coin_ledger ${whereSql} ORDER BY created_at DESC LIMIT 5000`
        )
        .all(...params) as Array<Record<string, unknown>>;
      const header = 'id,user_id,display_name,direction,source_type,source_label,delta_coins,delta_xp,balance_after,detail,created_at';
      const lines = rows.map((r) =>
        [
          r.id, r.user_id, r.display_name, r.direction, r.source_type, r.source_label,
          r.delta_coins, r.delta_xp, r.balance_after, r.detail, r.created_at,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      csv = `\uFEFF${header}\n${lines.join('\n')}`;
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="smart_m1_${type}.csv"`);
    res.send(csv);
  });

  /* ==================== SERVER-AUTHORITATIVE ECONOMY ==================== */

  router.get('/economy/wallet', requireVerifiedUser, (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const wallet = getServerWalletDto(db, p.id);
    const quests = getServerDailyQuests(db, p.id);
    const ledger = db
      .prepare('SELECT * FROM user_coin_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
      .all(p.id) as Array<Record<string, unknown>>;

    res.json({
      wallet,
      shopCatalog: SERVER_SHOP_CATALOG,
      dailyQuests: quests,
      recentLedger: ledger.map((r) => ({
        id: String(r.id),
        direction: String(r.direction),
        sourceType: String(r.source_type),
        sourceLabel: String(r.source_label),
        deltaCoins: Number(r.delta_coins),
        deltaXp: Number(r.delta_xp),
        balanceAfter: Number(r.balance_after),
        detail: String(r.detail || ''),
        ...(() => {
          const normalized = normalizeStoredBreakdown(r.breakdown_json, Number(r.delta_coins));
          return { breakdown: normalized.breakdown, capNoticeTh: normalized.capNoticeTh };
        })(),
        createdAt: String(r.created_at),
      })),
    });
  });

  // One-way upward migration of legacy arena-profile coins/XP into the
  // wallet (profile 834 vs wallet 45). Never lowers the wallet.
  router.post('/economy/wallet/reconcile-legacy', requireVerifiedUser, (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { legacyCoins?: number; legacyXp?: number };
    const result = reconcileLegacyWallet(db, {
      userId: p.id,
      displayName: p.displayName,
      legacyCoins: Number(body.legacyCoins ?? 0),
      legacyXp: Number(body.legacyXp ?? 0),
    });
    return res.json({ ok: true, ...result });
  });

  // Explicitly reject direct client wallet overwrites (anti-cheat guard!)
  router.put('/economy/wallet', requireVerifiedUser, (_req, res) => {
    return res
      .status(403)
      .json({ error: 'Client cannot directly overwrite coins, XP, or level — server is the sole source of truth' });
  });

  router.post('/economy/reward', requireVerifiedUser, (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    // Anti-cheat: requestedCoins/requestedXp come from the caller, so this
    // endpoint must never be reachable by students (or parents) — a student
    // could otherwise mint coins up to the caps without playing. Real game
    // rewards are computed server-side (/api/activity/game-run,
    // /api/activity/coin-ledger, game-session finish). Admins keep access
    // for manual adjustment tooling.
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({
        error:
          'นักเรียนรับรางวัลผ่านช่องทางนี้ไม่ได้ รางวัลเหรียญและ XP ต้องมาจากเซิร์ฟเวอร์คำนวณให้เองจากการเล่นจริงเท่านั้น',
        code: 'CLIENT_REWARD_FORBIDDEN',
      });
    }
    const body = (req.body ?? {}) as {
      idempotencyKey?: string;
      sourceType?: string;
      sourceLabel?: string;
      requestedCoins?: number;
      requestedXp?: number;
      detail?: string;
      relatedRunId?: string;
      abandoned?: boolean;
      answeredCount?: number;
      activeSec?: number;
      speedAlerts?: number;
      breakdown?: Array<{ label: string; coins: number }> | null;
    };
    const idem = sanitizeText(body.idempotencyKey || '', 160);
    if (!idem) {
      return res.status(400).json({ error: 'idempotencyKey is required' });
    }
    try {
      const result = grantServerReward(db, {
        userId: p.id,
        displayName: p.displayName,
        idempotencyKey: idem,
        sourceType: sanitizeText(body.sourceType || 'game_run', 40),
        sourceLabel: sanitizeText(body.sourceLabel || 'รางวัลจากกิจกรรม', 120),
        requestedCoins: Number(body.requestedCoins ?? 0),
        requestedXp: Number(body.requestedXp ?? 0),
        detail: sanitizeText(body.detail || '', 400),
        relatedRunId: body.relatedRunId ? sanitizeText(body.relatedRunId, 120) : null,
        abandoned: Boolean(body.abandoned),
        answeredCount: typeof body.answeredCount === 'number' ? body.answeredCount : undefined,
        activeSec: typeof body.activeSec === 'number' ? body.activeSec : undefined,
        speedAlerts: typeof body.speedAlerts === 'number' ? body.speedAlerts : undefined,
        breakdown: Array.isArray(body.breakdown) ? body.breakdown.slice(0, 12) : null,
      });
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: publicErrorMessage(err, 'รับรางวัลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง') });
    }
  });

  const handleShopBuy = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { itemId?: string; idempotencyKey?: string; priceCoins?: number };
    // Never trust body.priceCoins — server catalog is authoritative!
    const result = purchaseShopItemServer(db, {
      userId: p.id,
      displayName: p.displayName,
      itemId: sanitizeText(body.itemId || '', 64),
      idempotencyKey: body.idempotencyKey ? sanitizeText(body.idempotencyKey, 100) : undefined,
    });
    return jsonResult(200, result);
  };
  router.post(
    '/economy/shop/buy',
    requireVerifiedUser,
    transactional(handleShopBuy, 'ซื้อไอเทมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
  );

  const handleCosmeticEquip = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { slot?: string; itemId?: string };
    const slot = body.slot as keyof WalletEquipped;
    if (slot !== 'skin' && slot !== 'frame' && slot !== 'pet') {
      return jsonResult(400, { error: 'Invalid cosmetic slot' });
    }
    const wallet = equipCosmeticServer(db, p.id, slot, sanitizeText(body.itemId || '', 64));
    return jsonResult(200, { ok: true, wallet });
  };
  router.post(
    '/economy/cosmetic/equip',
    requireVerifiedUser,
    transactional(handleCosmeticEquip, 'สวมใส่ไอเทมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
  );

  const handlePowerupConsume = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { powerupKey?: string };
    const key = body.powerupKey as keyof WalletInventory;
    if (!['fiftyFifty', 'timeFreeze', 'hintRadar', 'shield'].includes(key)) {
      return jsonResult(400, { error: 'Invalid powerupKey' });
    }
    const result = consumeServerPowerup(db, p.id, key);
    return jsonResult(200, result);
  };
  router.post(
    '/economy/powerup/consume',
    requireVerifiedUser,
    transactional(handlePowerupConsume, 'ใช้ไอเทมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
  );

  const handleChestOpen = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const result = openServerTreasureChest(db, {
      userId: p.id,
      displayName: p.displayName,
    });
    return jsonResult(200, result);
  };
  router.post(
    '/economy/chest/open',
    requireVerifiedUser,
    transactional(handleChestOpen, 'เปิดหีบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
  );

  const handleQuestClaim = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { questId?: string };
    const result = claimServerDailyQuest(db, {
      userId: p.id,
      displayName: p.displayName,
      questId: sanitizeText(body.questId || '', 64),
    });
    return jsonResult(200, result);
  };
  router.post(
    '/economy/quest/claim',
    requireVerifiedUser,
    transactional(handleQuestClaim, 'รับรางวัลภารกิจไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
  );

  /* ==================== SERVER-JUDGED SINGLE-PLAYER GAME SESSIONS ==================== */
  const parseGameChoiceOrders = (
    raw: unknown
  ): Record<string, [number, number, number, number]> => {
    try {
      const parsed = JSON.parse(String(raw || '{}')) as Record<string, unknown>;
      const out: Record<string, [number, number, number, number]> = {};
      for (const [qid, value] of Object.entries(parsed)) {
        if (
          Array.isArray(value) &&
          value.length === 4 &&
          value.every((n) => Number.isInteger(n) && n >= 0 && n <= 3) &&
          new Set(value).size === 4
        ) {
          out[qid] = value as [number, number, number, number];
        }
      }
      return out;
    } catch {
      return {};
    }
  };
  const gameDisplayedQuestion = (
    q: ReturnType<typeof toSanitizedPublicQuestion>,
    orders: Record<string, [number, number, number, number]>
  ) => {
    const order = orders[q.id] ?? [0, 1, 2, 3];
    return { ...q, choices: order.map((i) => q.choices[i] ?? '') };
  };
  const gameDisplayedCorrect = (
    q: { id: string; correctIndex: number },
    orders: Record<string, [number, number, number, number]>
  ): number => {
    const order = orders[q.id] ?? [0, 1, 2, 3];
    const idx = order.indexOf(q.correctIndex);
    return idx >= 0 ? idx : q.correctIndex;
  };

  router.post('/game-session/start', requireVerifiedUser, (req: GovRequest, res) => {
    const p = req.verifiedPrincipal!;
    const gate = evaluateAccessGate(db, {
      userId: p.id,
      role: p.role,
      targetAction: 'game',
      passToken: req.header('x-pretest-pass-token') ?? null,
      gradeLevel: p.gradeLevel ?? null,
      gradeAcademicYear: p.gradeAcademicYear ?? null,
    });
    if (!gate.allowed) {
      return res.status(403).json({
        error: gate.messageTh || 'ไม่สามารถเริ่มเกมได้ในขณะนี้',
        blockReason: gate.blockReason,
        gate,
      });
    }

    const body = (req.body ?? {}) as {
      gameMode?: string;
      subject?: SubjectKey | 'all';
      count?: number;
    };
    const gameMode = sanitizeText(body.gameMode || 'boss_battle', 40);
    const subjectFilter = (body.subject || 'all') as SubjectKey | 'all';
    const requestedCount = Number(body.count ?? 12);
    const count = Math.min(30, Math.max(5, Number.isFinite(requestedCount) ? requestedCount : 12));
    const grade = getStudentGradeRecord(db, p.id);

    // The mode itself must be a known toggle key and must be enabled for
    // this student's grade/account (same effective-access resolution the
    // multiplayer routes use). Unknown modes used to start a session and
    // earn rewards under an unregulated sourceType; disabled modes could
    // be started by calling this endpoint directly. Admins are exempt
    // from the disabled check (resolveEffectiveGameAccess already exempts
    // them from locks/kill-switches; the explicit check here also covers
    // a globally-off toggle so admins can still test a closed mode).
    const toggleKey = mapLoggedGameModeToToggleKey(gameMode);
    if (!toggleKey) {
      return res.status(400).json({
        error: 'โหมดเกมไม่ถูกต้อง กรุณาเลือกโหมดเกมจากลานเกมอีกครั้ง',
        code: 'INVALID_GAME_MODE',
      });
    }
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      const settings = getSystemSettings(db);
      const effective = resolveEffectiveGameAccess({
        role: p.role,
        globalModes: settings.enabledGameModes,
        userControl: getUserControlFromDb(db, p.id),
        globalControl: getGlobalLiveControlFromDb(db),
        gradeLevel: grade.effectiveGrade,
        gradeGamePolicies: settings.gradeGamePolicies,
      });
      if (!effective.gameArenaAllowed || !effective.enabledModes[toggleKey]) {
        return res.status(403).json({
          error:
            effective.blockReasonTh ||
            'ผู้ดูแลระบบปิดโหมดเกมนี้สำหรับระดับชั้นหรือบัญชีของคุณชั่วคราว กรุณาเลือกโหมดอื่นหรือทำแบบฝึกหัดก่อนครับ',
          code: 'MODE_DISABLED',
        });
      }
    }

    const exposureMap = getStudentQuestionExposureMap(db, p.id);
    const seenQuestionIds = new Set(exposureMap.keys());
    const selected = selectQuestionsForExam(db, {
      subject: subjectFilter,
      gradeLevel: grade.effectiveGrade,
      count,
      seenQuestionIds,
      exposureMap,
      usageTier: 'practice',
    });
    if (selected.length === 0) {
      return res.status(404).json({ error: 'ไม่พบข้อสอบสำหรับโหมดเกมนี้' });
    }
    recordStudentSeenQuestions(db, p.id, selected.map((q) => q.id));

    const sessionId = `gs_${crypto.randomUUID()}`;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const choiceOrders: Record<string, [number, number, number, number]> = {};
    for (const q of selected) {
      choiceOrders[q.id] = shuffleChoicesForDelivery(q.choices, q.correctIndex).choiceOrder;
    }
    db.prepare(`
      INSERT INTO server_game_sessions (
        id, user_id, game_mode, subject_filter, grade_level, question_ids_json, choice_orders_json,
        current_index, question_sent_at_ms, answers_json, powerups_used_json,
        speed_alerts, status, started_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, '[]', '[]', 0, 'in_progress', ?, ?)
    `).run(
      sessionId,
      p.id,
      gameMode,
      subjectFilter,
      grade.effectiveGrade,
      JSON.stringify(selected.map((q) => q.id)),
      JSON.stringify(choiceOrders),
      nowMs,
      nowIso,
      nowIso
    );

    return res.status(201).json({
      sessionId,
      gameMode,
      totalQuestions: selected.length,
      currentIndex: 0,
      question: gameDisplayedQuestion(toSanitizedPublicQuestion(selected[0]), choiceOrders),
      wallet: getServerWalletDto(db, p.id),
    });
  });

  const handleGameSessionAnswer = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id || '', 80);
    const body = (req.body ?? {}) as { questionIndex?: number; selectedIndex?: number };

    const row = db
      .prepare('SELECT * FROM server_game_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, p.id) as Record<string, unknown> | undefined;

    if (!row) {
      return jsonResult(404, { error: 'ไม่พบรอบเกมที่ระบุ (อาจถูกรีเซ็ตจากเซิร์ฟเวอร์)' });
    }
    if (row.status !== 'in_progress') {
      return jsonResult(409, { error: 'รอบเกมนี้จบไปแล้ว ไม่สามารถตอบซ้ำได้' });
    }

    const questionIds = JSON.parse(String(row.question_ids_json)) as string[];
    const currentIndex = Number(row.current_index);
    if (typeof body.questionIndex === 'number' && body.questionIndex !== currentIndex) {
      return jsonResult(409, { error: 'ลำดับข้อไม่ตรงกัน ห้ามตอบซ้ำหรือข้ามข้อ' });
    }

    const qId = questionIds[currentIndex];
    const qMap = getProtectedQuestionsByIds(db, [qId]);
    const question = qMap.get(qId);
    if (!question) {
      return jsonResult(404, { error: 'Question not found' });
    }

    const nowMs = Date.now();
    const elapsedMs = Math.max(0, nowMs - Number(row.question_sent_at_ms || 0));
    const speedFlagged = elapsedMs < 300;
    const selectedIndex =
      typeof body.selectedIndex === 'number' && Number.isInteger(body.selectedIndex)
        ? body.selectedIndex
        : -1;
    const choiceOrders = parseGameChoiceOrders(row.choice_orders_json);
    const displayedCorrect = gameDisplayedCorrect(question, choiceOrders);
    const isCorrect = !speedFlagged && selectedIndex === displayedCorrect;

    let speedAlerts = Number(row.speed_alerts || 0);
    if (speedFlagged) {
      speedAlerts += 1;
      recordAntiSpeedAlert(db, {
        userId: p.id,
        displayName: p.displayName,
        sessionId,
        mode: String(row.game_mode),
        questionId: qId,
        elapsedMs,
      });
    }

    const answers = JSON.parse(String(row.answers_json || '[]')) as Array<Record<string, unknown>>;
    answers.push({
      questionId: qId,
      selectedIndex,
      isCorrect,
      elapsedMs,
      speedFlagged,
    });

    const nextIndex = currentIndex + 1;
    const finished = nextIndex >= questionIds.length;
    const nextQ = !finished
      ? getProtectedQuestionsByIds(db, [questionIds[nextIndex]]).get(questionIds[nextIndex])
      : undefined;

    db.prepare(`
      UPDATE server_game_sessions
      SET current_index = ?, question_sent_at_ms = ?, answers_json = ?, speed_alerts = ?, updated_at = ?
      WHERE id = ? AND status = 'in_progress' AND current_index = ?
    `).run(nextIndex, nowMs, JSON.stringify(answers), speedAlerts, new Date(nowMs).toISOString(), sessionId, currentIndex);

    return jsonResult(200, {
      isCorrect,
      speedFlagged,
      elapsedMs,
      correctIndex: displayedCorrect,
      explanation: question.explanation,
      currentIndex: nextIndex,
      hasNext: !finished,
      nextQuestion: nextQ
        ? gameDisplayedQuestion(toSanitizedPublicQuestion(nextQ), choiceOrders)
        : null,
      speedAlerts,
    });
  };
  router.post(
    '/game-session/:id/answer',
    requireVerifiedUser,
    transactional(handleGameSessionAnswer, null)
  );

  const handleGameSessionPowerup = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id || '', 80);
    const body = (req.body ?? {}) as { powerupKey?: string };
    const key = body.powerupKey as keyof WalletInventory;
    if (!['fiftyFifty', 'timeFreeze', 'hintRadar', 'shield'].includes(key)) {
      return jsonResult(400, { error: 'Invalid powerupKey' });
    }

    const row = db
      .prepare('SELECT * FROM server_game_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, p.id) as Record<string, unknown> | undefined;
    if (!row || row.status !== 'in_progress') {
      return jsonResult(404, { error: 'ไม่พบรอบเกมที่กำลังเล่นอยู่' });
    }

    const used = JSON.parse(String(row.powerups_used_json || '[]')) as string[];
    if (used.includes(key)) {
      return jsonResult(409, { error: 'ใช้ตัวช่วยนี้ครบโควตา 1 ครั้ง/รอบแล้ว' });
    }

    // Consume + record-used commit or roll back together: a failure after
    // consuming must not eat the item without recording it (or vice versa).
    const consumed = consumeServerPowerup(db, p.id, key);
    used.push(key);
    db.prepare(
      "UPDATE server_game_sessions SET powerups_used_json = ?, updated_at = ? WHERE id = ? AND status = 'in_progress'"
    ).run(JSON.stringify(used), new Date().toISOString(), sessionId);

    const questionIds = JSON.parse(String(row.question_ids_json)) as string[];
    const currentQId = questionIds[Number(row.current_index)];
    const currentQ = currentQId ? getProtectedQuestionsByIds(db, [currentQId]).get(currentQId) : undefined;

    let eliminatedIndices: number[] | undefined;
    let hint: string | undefined;
    if (key === 'fiftyFifty' && currentQ) {
      const orders = parseGameChoiceOrders(row.choice_orders_json);
      const wrongs = [0, 1, 2, 3].filter(
        (idx) => idx !== gameDisplayedCorrect(currentQ, orders)
      );
      eliminatedIndices = wrongs.slice(0, 2);
    }
    if (key === 'hintRadar' && currentQ) {
      hint = sanitizeHint(currentQ.id, currentQ.hint || '', currentQ.choices[currentQ.correctIndex], currentQ.subject, currentQ.question);
    }

    return jsonResult(200, {
      ok: true,
      powerupKey: key,
      eliminatedIndices,
      hint,
      wallet: consumed.wallet,
    });
  };
  router.post(
    '/game-session/:id/powerup',
    requireVerifiedUser,
    transactional(handleGameSessionPowerup, 'ใช้ตัวช่วยไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
  );

  const handleGameSessionFinish = (req: GovRequest): JsonResult => {
    const p = req.verifiedPrincipal!;
    const sessionId = sanitizeText(req.params.id || '', 80);
    const body = (req.body ?? {}) as { abandoned?: boolean };

    const row = db
      .prepare('SELECT * FROM server_game_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, p.id) as Record<string, unknown> | undefined;
    if (!row) {
      return jsonResult(404, { error: 'ไม่พบรอบเกมที่ระบุ' });
    }

    const answers = JSON.parse(String(row.answers_json || '[]')) as Array<{
      isCorrect?: boolean;
      elapsedMs?: number;
    }>;
    const correctCount = answers.filter((a) => a.isCorrect).length;
    const startedMs = Date.parse(String(row.started_at));
    const speedAlerts = Number(row.speed_alerts || 0);

    // Idempotent finish: a session that already ended keeps its stored
    // status forever (a retry can no longer flip completed <-> abandoned)
    // and the reward is re-read through the same idempotency key, so the
    // client gets the original result (reward.duplicate === true) without
    // any second payment. Amounts derive from the STORED status, not the
    // retry body, so an abandoned round can never be upgraded to a paid
    // completion. Status flip + grant commit in one transaction, so an
    // ended session always has its grant recorded.
    const alreadyFinished = row.status !== 'in_progress';
    if (alreadyFinished && row.status !== 'completed' && row.status !== 'abandoned') {
      return jsonResult(409, {
        error: 'รอบเกมนี้จบไปแล้ว ไม่สามารถจบซ้ำได้',
        code: 'SESSION_ALREADY_FINISHED',
      });
    }
    const abandoned = alreadyFinished ? row.status === 'abandoned' : Boolean(body.abandoned);
    const completedMs = alreadyFinished ? Date.parse(String(row.completed_at || '')) : NaN;
    const endMs = Number.isFinite(completedMs) ? completedMs : Date.now();
    const activeSec = Math.max(0, Math.round((endMs - startedMs) / 1000));

    if (!alreadyFinished) {
      db.prepare(
        "UPDATE server_game_sessions SET status = ?, completed_at = ?, updated_at = ? WHERE id = ? AND status = 'in_progress'"
      ).run(
        abandoned ? 'abandoned' : 'completed',
        new Date().toISOString(),
        new Date().toISOString(),
        sessionId
      );
    }

    const requestedCoins = abandoned ? 0 : correctCount * 6 + (correctCount >= 8 ? 15 : 0);
    const requestedXp = abandoned ? 0 : correctCount * 9 + (correctCount >= 8 ? 20 : 0);

    const reward = grantServerReward(db, {
      userId: p.id,
      displayName: p.displayName,
      idempotencyKey: `game_session:${sessionId}`,
      sourceType: String(row.game_mode),
      sourceLabel: `จบเกม ${String(row.game_mode)} (ตรวจคำตอบฝั่งเซิร์ฟเวอร์)`,
      requestedCoins,
      requestedXp,
      detail: `ถูก ${correctCount}/${answers.length} ข้อ | เวลา ${activeSec} วิ`,
      relatedRunId: sessionId,
      abandoned,
      answeredCount: answers.length,
      activeSec,
      speedAlerts,
    });

    return jsonResult(200, {
      ok: true,
      sessionId,
      status: abandoned ? 'abandoned' : 'completed',
      alreadyFinished,
      correctCount,
      answeredCount: answers.length,
      activeSec,
      speedAlerts,
      reward,
    });
  };
  router.post(
    '/game-session/:id/finish',
    requireVerifiedUser,
    transactional(handleGameSessionFinish, null)
  );

  return router;
}
