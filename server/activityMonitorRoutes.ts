import crypto from 'node:crypto';
import { bandwidthSummary } from './bandwidthStats.ts';
import { buildAdminTodayDashboardLive } from './todayDashboard.ts';
import { buildQuotaDashboard } from './quotaDashboard.ts';
import { buildStudentAnalysisLive } from './studentAnalysis.ts';
import express from 'express';
import { requireSecondaryPermission } from './secondaryAdminService.ts';
import { verifyBase64FileSignature } from './fileSignature.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
import type { NextFunction, Request, Response, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import type { DbUserRow, UserRole } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import {
  getServerWalletDto,
  grantServerReward,
  normalizeStoredBreakdown,
  setServerWalletCoinsForAdmin,
  spendServerCoins,
} from './economyService.ts';

interface ActivityRequest extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface ActivityMonitorRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_CATEGORIES = new Set([
  'NAV',
  'EXAM',
  'GAME',
  'PAUSE',
  'INTEGRITY',
  'AUTH',
  'SYSTEM',
]);

const VALID_ACTIVITY_STATES = new Set([
  'ACTIVE',
  'PAUSED',
  'IN_EXAM',
  'IN_GAME',
  'IDLE',
]);

const VALID_GAME_MODES = new Set([
  'boss_battle',
  'tower_climb',
  'match_blitz',
  'speed_blitz',
  'bomb_defusal',
  'castle_defense',
  'maze_escape',
  'airship_race',
  'alchemy_forge',
  'treasure_island',
  'starlight_shield',
  'chrono_express',
  'deep_sea_reef',
  'volcano_escape',
  'cloud_glider',
  'pvp_1v1',
  'classroom_tournament',
  'team_2v2',
  'ai_boss_coop',
]);

const VALID_COIN_SOURCES = new Set([
  'boss_battle',
  'tower_climb',
  'match_blitz',
  'speed_blitz',
  'bomb_defusal',
  'castle_defense',
  'maze_escape',
  'airship_race',
  'alchemy_forge',
  'treasure_island',
  'starlight_shield',
  'chrono_express',
  'deep_sea_reef',
  'volcano_escape',
  'cloud_glider',
  'pvp_1v1',
  'classroom_tournament',
  'team_2v2',
  'ai_boss_coop',
  'daily_pretest',
  'exam_reward',
  'quest_claim',
  'treasure_chest',
  'pet_feed',
  'shop_accessory',
  'shop_powerup',
  'evo_bonus',
  'system_reward',
  'admin_reset',
  'legacy_wallet_migration',
  'game_goal_bonus',
  'math_foundation_bonus',
  'english_foundation_bonus',
  'science_foundation_bonus',
]);

const VALID_RESET_MODES = new Set(['RECALCULATE_LEGIT', 'RESET_TO_BASE', 'CUSTOM_SET']);
const BASE_STARTING_COINS = 90;

const SNAPSHOT_DATA_URL_REGEX = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
const MAX_SNAPSHOT_CHARS = 260_000; // ~195 KB cap: client sends 840px-wide JPEG q0.62 snapshots; headroom for photo-heavy screens
const MAX_SNAPSHOTS_PER_USER = 20;
const MAX_EVENTS_PER_USER = 500;
const MAX_LEDGER_PER_USER = 500;
const EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const SNAPSHOT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_PERIODIC_SNAPSHOT_INTERVAL_MS = 4_000;

// Snapshots are served as binary images from a dedicated endpoint
// instead of inline base64 in JSON: the admin overview polls every
// 15 s and previously re-sent every user's latest snapshot (up to
// ~1.5 MB of base64 each) on every poll, which alone could burn the
// free Render workspace's 5 GB/month outbound bandwidth. The image
// URL is immutable per snapshot id, so the browser caches it and
// repeat polls transfer no image bytes at all.
function snapshotImageUrl(snapshotId: unknown): string {
  return `/api/admin/activity/snapshot/${encodeURIComponent(String(snapshotId))}/image`;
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

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function clampNonNegativeInt(val: unknown, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n));
}

const VALID_SNAPSHOT_STATES = new Set(['ok', 'failed', 'skipped']);
const VALID_SNAPSHOT_REASONS = new Set([
  'uploaded', 'tab_hidden', 'password_field', 'busy', 'throttled',
  'capture_timeout', 'capture_failed', 'upload_failed', 'too_large',
]);

/** Whitelist-sanitize the client's snapshot status before storing/showing it. */
function sanitizeSnapshotStatus(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const state = typeof r.state === 'string' && VALID_SNAPSHOT_STATES.has(r.state) ? r.state : null;
  const reason = typeof r.reason === 'string' && VALID_SNAPSHOT_REASONS.has(r.reason) ? r.reason : null;
  if (!state || !reason) return null;
  const at = typeof r.at === 'string' && Number.isFinite(Date.parse(r.at)) ? r.at : new Date().toISOString();
  const lastSuccessAt =
    typeof r.lastSuccessAt === 'string' && Number.isFinite(Date.parse(r.lastSuccessAt))
      ? r.lastSuccessAt
      : null;
  return JSON.stringify({
    state,
    reason,
    at,
    consecutiveFailures: clampNonNegativeInt(r.consecutiveFailures, 10_000),
    lastSuccessAt,
  });
}

export function createActivityMonitorRouter(
  db: DatabaseSync,
  options: ActivityMonitorRouterOptions
): Router {
  const router = express.Router();
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: ActivityRequest) => req.verifiedPrincipal);
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;
  const lastPeriodicSnapshotAt = new Map<string, number>();

  const requireVerifiedUser = async (
    req: ActivityRequest,
    res: Response,
    next: NextFunction
  ) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req.headers.cookie);
    // The client keeps the session token in memory only, so after a
    // page reload requests carry no Bearer header and rely on the
    // HttpOnly cookie — which holds the same JWT-shaped Turso session
    // token. Resolve 3-part tokens from either source, exactly like
    // the other routers (routes.ts, englishFoundationRoutes.ts);
    // previously only the Bearer copy was resolved and the cookie
    // copy fell through to the legacy SQLite session table, which
    // never contains Turso sessions, so every reload produced
    // "Invalid or expired session" in the admin activity panel.
    const rawToken = bearer || cookies[options.sessionCookieName] || '';

    // 1) Current Turso session token (JWT-shaped, 3 parts)
    if (rawToken && rawToken.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(rawToken, {
          tokenVerifier: options.googleTokenVerifier,
        });
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'Account is not active' });
        }
        req.verifiedPrincipal = principal;
        return next();
      } catch {
        return res.status(401).json({ error: 'Invalid or expired session' });
      }
    }

    // 2) Fallback: legacy SQLite opaque session token
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (
      !sessionRow ||
      sessionRow.revoked_at ||
      new Date(sessionRow.expires_at).getTime() <= Date.now()
    ) {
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

  const requireAdminRole = (
    req: ActivityRequest,
    res: Response,
    next: NextFunction
  ) => {
    const principal = req.verifiedPrincipal;
    if (!principal) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const allowed: UserRole[] = ['ADMIN', 'SUPER_ADMIN'];
    if (!allowed.includes(principal.role)) {
      try {
        db.prepare(
          `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
           VALUES (?, ?, ?, ?, 'RBAC_DENIED', ?, 'BLOCKED', ?, ?)`
        ).run(
          `aud_${crypto.randomUUID()}`,
          new Date().toISOString(),
          principal.id,
          principal.role,
          req.path,
          String(req.ip || 'unknown').slice(0, 64),
          `Non-admin role ${principal.role} attempted ${req.method} ${req.path}`
        );
      } catch {
        // ignore audit write error
      }
      return res.status(403).json({ error: 'Admin privileges required' });
    }
    return next();
  };

  const requireCsrfHeader = (
    req: ActivityRequest,
    res: Response,
    next: NextFunction
  ) => {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      return next();
    }
    const xrw = String(req.headers['x-requested-with'] || '').trim();
    if (xrw === 'SmartM1Client') {
      return next();
    }
    const origin = String(req.headers.origin || '').trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (origin && host) {
      try {
        if (new URL(origin).host === host) {
          return next();
        }
      } catch {
        // invalid origin header
      }
    }
    return res.status(403).json({ error: 'CSRF protection header required' });
  };

  interface CoinAnomalyReport {
    isSuspicious: boolean;
    severity: 'NONE' | 'WARN' | 'HIGH';
    reportedCoins: number;
    estimatedLegitCoins: number;
    excessCoins: number;
    totalGameRuns: number;
    totalGameCoins: number;
    chestOpensRecorded: number;
    maxChestOpensInOneDay: number;
    chestNetCoins: number;
    reasons: string[];
  }

  const detectUserCoinAnomaly = (
    userId: string,
    gameProfile: Record<string, unknown> | null
  ): CoinAnomalyReport => {
    const runAgg = db
      .prepare(
        `SELECT COUNT(*) as run_count, COALESCE(SUM(coins_earned), 0) as total_coins
         FROM user_game_runs
         WHERE user_id = ?`
      )
      .get(userId) as { run_count?: number; total_coins?: number } | undefined;

    const totalGameRuns = Number(runAgg?.run_count || 0);
    const totalGameCoins = Math.max(0, Number(runAgg?.total_coins || 0));

    const ledgerRows = db
      .prepare(
        `SELECT source_type, direction, delta_coins, balance_after, created_at
         FROM user_coin_ledger
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 500`
      )
      .all(userId) as Array<{
      source_type: string;
      direction: string;
      delta_coins: number;
      balance_after: number;
      created_at: string;
    }>;

    const chestEventRows = db
      .prepare(
        `SELECT created_at
         FROM user_activity_events
         WHERE user_id = ? AND event_type = 'TREASURE_CHEST_OPEN'
         ORDER BY created_at DESC
         LIMIT 300`
      )
      .all(userId) as Array<{ created_at: string }>;

    const chestDayCounts = new Map<string, number>();
    let rapidChestBurstCount = 0;
    for (let i = 0; i < chestEventRows.length; i++) {
      const iso = String(chestEventRows[i].created_at || '');
      const dayKey = iso.slice(0, 10);
      if (dayKey) {
        chestDayCounts.set(dayKey, (chestDayCounts.get(dayKey) ?? 0) + 1);
      }
      if (i > 0) {
        const tCur = new Date(chestEventRows[i].created_at).getTime();
        const tPrev = new Date(chestEventRows[i - 1].created_at).getTime();
        if (Number.isFinite(tCur) && Number.isFinite(tPrev) && Math.abs(tPrev - tCur) <= 15_000) {
          rapidChestBurstCount += 1;
        }
      }
    }

    let questCoins = 0;
    let legitSpends = 0;
    let chestNetCoins = 0;
    let chestLedgerOpens = 0;
    const chestLedgerDays = new Set<string>();
    for (const row of ledgerRows) {
      const delta = Number(row.delta_coins || 0);
      if (row.source_type === 'quest_claim' && delta > 0) {
        questCoins += delta;
      } else if (
        (row.source_type === 'pet_feed' ||
          row.source_type === 'shop_accessory' ||
          row.source_type === 'shop_powerup') &&
        delta < 0
      ) {
        legitSpends += Math.abs(delta);
      } else if (row.source_type === 'treasure_chest') {
        chestNetCoins += delta;
        if (delta > 0) {
          chestLedgerOpens += 1;
          const d = String(row.created_at || '').slice(0, 10);
          if (d) chestLedgerDays.add(d);
        }
      }
    }

    const chestOpensRecorded = Math.max(chestEventRows.length, chestLedgerOpens);
    let maxChestOpensInOneDay = 0;
    for (const count of chestDayCounts.values()) {
      if (count > maxChestOpensInOneDay) maxChestOpensInOneDay = count;
    }

    const activeChestDays = Math.max(1, chestDayCounts.size, chestLedgerDays.size);
    const legitFreeChestAllowance = Math.min(chestOpensRecorded, activeChestDays) * 45;
    // Allow small grace for in-progress runs or offline answers recorded before server sync
    const rawEstimated =
      BASE_STARTING_COINS +
      totalGameCoins +
      questCoins +
      legitFreeChestAllowance -
      legitSpends;
    const estimatedLegitCoins = Math.max(BASE_STARTING_COINS, Math.round(rawEstimated));

    const profileCoins =
      gameProfile && typeof gameProfile.coins === 'number' && Number.isFinite(gameProfile.coins)
        ? Math.max(0, Math.round(gameProfile.coins))
        : null;
    const latestLedgerBalance =
      ledgerRows.length > 0 ? Math.max(0, Math.round(Number(ledgerRows[0].balance_after || 0))) : 0;
    const reportedCoins = profileCoins !== null ? profileCoins : latestLedgerBalance;

    const excessCoins = Math.max(0, reportedCoins - estimatedLegitCoins);
    const reasons: string[] = [];

    if (maxChestOpensInOneDay > 3) {
      reasons.push(`เปิดหีบสมบัติเกินโควตา (${maxChestOpensInOneDay} ครั้งในวันเดียว)`);
    }
    if (rapidChestBurstCount >= 3) {
      reasons.push(`กดเปิดหีบสมบัติรัวต่อเนื่อง ${rapidChestBurstCount + 1} ครั้งภายในไม่กี่วินาที`);
    }
    if (chestNetCoins > 120) {
      reasons.push(`ได้กำไรเหรียญจากหีบสมบัติสูงผิดปกติ (+${chestNetCoins} เหรียญสุทธิ)`);
    }
    if (excessCoins >= 250) {
      reasons.push(
        `ยอดเหรียญปัจจุบัน (${reportedCoins}) สูงกว่ายอดที่คำนวณจากการเล่นจริง (${estimatedLegitCoins}) เกิน +${excessCoins} เหรียญ`
      );
    }

    const severity: 'NONE' | 'WARN' | 'HIGH' =
      excessCoins >= 500 || maxChestOpensInOneDay >= 6 || chestNetCoins >= 240
        ? 'HIGH'
        : reasons.length > 0
        ? 'WARN'
        : 'NONE';

    return {
      isSuspicious: reasons.length > 0,
      severity,
      reportedCoins,
      estimatedLegitCoins,
      excessCoins,
      totalGameRuns,
      totalGameCoins,
      chestOpensRecorded,
      maxChestOpensInOneDay,
      chestNetCoins,
      reasons,
    };
  };

  // Overview variant of coin-anomaly detection: three aggregate queries
  // for ALL users instead of detectUserCoinAnomaly per user (3 queries
  // and up to 800 rows each), which blocked the single event loop on
  // every admin poll and 502'd the 512 MB Render instance. The detail
  // endpoint still runs the full per-user check (incl. rapid-burst).
  const buildOverviewCoinAnomalies = (
    gameCoinsByUser: Map<string, { runs: number; coins: number }>,
    profileCoinsByUser: Map<string, number | null>
  ): Map<string, CoinAnomalyReport> => {
    const ledgerAgg = db
      .prepare(
        `SELECT user_id,
                SUM(CASE WHEN source_type = 'quest_claim' AND delta_coins > 0 THEN delta_coins ELSE 0 END) AS quest_coins,
                SUM(CASE WHEN source_type IN ('pet_feed','shop_accessory','shop_powerup') AND delta_coins < 0 THEN -delta_coins ELSE 0 END) AS legit_spends,
                SUM(CASE WHEN source_type = 'treasure_chest' THEN delta_coins ELSE 0 END) AS chest_net,
                SUM(CASE WHEN source_type = 'treasure_chest' AND delta_coins > 0 THEN 1 ELSE 0 END) AS chest_opens,
                COUNT(DISTINCT CASE WHEN source_type = 'treasure_chest' AND delta_coins > 0 THEN substr(created_at, 1, 10) END) AS chest_days
         FROM user_coin_ledger GROUP BY user_id`
      )
      .all() as Array<Record<string, unknown>>;
    const chestAgg = db
      .prepare(
        `SELECT user_id, COUNT(*) AS opens, COUNT(DISTINCT substr(created_at, 1, 10)) AS days,
                (SELECT MAX(c) FROM (
                   SELECT COUNT(*) AS c FROM user_activity_events e2
                   WHERE e2.user_id = e.user_id AND e2.event_type = 'TREASURE_CHEST_OPEN'
                   GROUP BY substr(e2.created_at, 1, 10))) AS max_per_day
         FROM user_activity_events e
         WHERE event_type = 'TREASURE_CHEST_OPEN' GROUP BY user_id`
      )
      .all() as Array<Record<string, unknown>>;
    const latestBalance = db
      .prepare(
        `SELECT user_id, balance_after FROM user_coin_ledger
         WHERE (user_id, created_at) IN (
           SELECT user_id, MAX(created_at) FROM user_coin_ledger GROUP BY user_id)
         GROUP BY user_id`
      )
      .all() as Array<Record<string, unknown>>;

    const ledgerMap = new Map(ledgerAgg.map((r) => [String(r.user_id), r]));
    const chestMap = new Map(chestAgg.map((r) => [String(r.user_id), r]));
    const balanceMap = new Map(
      latestBalance.map((r) => [String(r.user_id), Number(r.balance_after || 0)])
    );
    const result = new Map<string, CoinAnomalyReport>();
    const userIds = new Set<string>([
      ...ledgerMap.keys(),
      ...chestMap.keys(),
      ...gameCoinsByUser.keys(),
      ...profileCoinsByUser.keys(),
    ]);
    for (const uid of userIds) {
      const l = ledgerMap.get(uid);
      const c = chestMap.get(uid);
      const g = gameCoinsByUser.get(uid) ?? { runs: 0, coins: 0 };
      const questCoins = Number(l?.quest_coins || 0);
      const legitSpends = Number(l?.legit_spends || 0);
      const chestNetCoins = Number(l?.chest_net || 0);
      const chestOpensRecorded = Math.max(Number(c?.opens || 0), Number(l?.chest_opens || 0));
      const maxChestOpensInOneDay = Number(c?.max_per_day || 0);
      const activeChestDays = Math.max(1, Number(c?.days || 0), Number(l?.chest_days || 0));
      const legitFreeChestAllowance = Math.min(chestOpensRecorded, activeChestDays) * 45;
      const estimatedLegitCoins = Math.max(
        BASE_STARTING_COINS,
        Math.round(
          BASE_STARTING_COINS + g.coins + questCoins + legitFreeChestAllowance - legitSpends
        )
      );
      const profileCoins = profileCoinsByUser.get(uid) ?? null;
      const reportedCoins =
        profileCoins !== null
          ? profileCoins
          : Math.max(0, Math.round(balanceMap.get(uid) || 0));
      const excessCoins = Math.max(0, reportedCoins - estimatedLegitCoins);
      const reasons: string[] = [];
      if (maxChestOpensInOneDay > 3) {
        reasons.push(`เปิดหีบสมบัติเกินโควตา (${maxChestOpensInOneDay} ครั้งในวันเดียว)`);
      }
      if (chestNetCoins > 120) {
        reasons.push(`ได้กำไรเหรียญจากหีบสมบัติสูงผิดปกติ (+${chestNetCoins} เหรียญสุทธิ)`);
      }
      if (excessCoins >= 250) {
        reasons.push(
          `ยอดเหรียญปัจจุบัน (${reportedCoins}) สูงกว่ายอดที่คำนวณจากการเล่นจริง (${estimatedLegitCoins}) เกิน +${excessCoins} เหรียญ`
        );
      }
      result.set(uid, {
        isSuspicious: reasons.length > 0,
        severity:
          excessCoins >= 500 || maxChestOpensInOneDay >= 6 || chestNetCoins >= 240
            ? 'HIGH'
            : reasons.length > 0
            ? 'WARN'
            : 'NONE',
        reportedCoins,
        estimatedLegitCoins,
        excessCoins,
        totalGameRuns: g.runs,
        totalGameCoins: g.coins,
        chestOpensRecorded,
        maxChestOpensInOneDay,
        chestNetCoins,
        reasons,
      });
    }
    return result;
  };

  const mapAdjustmentRow = (r: Record<string, unknown>) => ({
    id: String(r.id),
    userId: String(r.user_id),
    adminUserId: String(r.admin_user_id),
    adminDisplayName: String(r.admin_display_name || 'ผู้ดูแลระบบ'),
    mode: String(r.mode),
    previousCoins: Number(r.previous_coins || 0),
    targetCoins: Number(r.target_coins || 0),
    deltaCoins: Number(r.delta_coins || 0),
    lockChestsToday: Boolean(r.lock_chests_today),
    reason: String(r.reason || ''),
    anomalyFlags: safeJsonParse<string[] | null>(r.anomaly_flags_json, null),
    status: String(r.status || 'PENDING'),
    createdAt: String(r.created_at),
    appliedAt: r.applied_at ? String(r.applied_at) : null,
  });

  const upsertPresence = (
    principal: VerifiedExamPrincipal,
    patch: {
      currentModule?: string;
      currentLabel?: string;
      activityState?: string;
      addActiveSec?: number;
      addPausedSec?: number;
      addGameRuns?: number;
      addPauseEvents?: number;
      gameProfileJson?: string | null;
      snapshotStatusJson?: string | null;
    }
  ) => {
    const nowIso = new Date().toISOString();
    const existing = db
      .prepare('SELECT * FROM user_presence WHERE user_id = ?')
      .get(principal.id) as Record<string, unknown> | undefined;

    const safeModule = sanitizeText(
      patch.currentModule || String(existing?.current_module || 'dashboard'),
      48
    );
    const safeLabel = sanitizeText(
      patch.currentLabel || String(existing?.current_label || 'หน้าหลัก'),
      120
    );
    const safeState =
      patch.activityState && VALID_ACTIVITY_STATES.has(patch.activityState)
        ? patch.activityState
        : String(existing?.activity_state || 'ACTIVE');

    if (!existing) {
      db.prepare(
        `INSERT INTO user_presence (
          user_id, display_name, email, role, current_module, current_label,
          activity_state, total_active_sec, total_paused_sec, total_game_runs,
          total_pause_events, game_profile_json, snapshot_status_json, last_seen_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        principal.id,
        sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
        sanitizeText(principal.email || '', 160),
        principal.role,
        safeModule,
        safeLabel,
        safeState,
        clampNonNegativeInt(patch.addActiveSec, 86_400),
        clampNonNegativeInt(patch.addPausedSec, 86_400),
        clampNonNegativeInt(patch.addGameRuns, 100),
        clampNonNegativeInt(patch.addPauseEvents, 100),
        patch.gameProfileJson ?? null,
        patch.snapshotStatusJson ?? null,
        nowIso,
        nowIso
      );
      return;
    }

    db.prepare(
      `UPDATE user_presence
       SET display_name = ?,
           email = ?,
           role = ?,
           current_module = ?,
           current_label = ?,
           activity_state = ?,
           total_active_sec = total_active_sec + ?,
           total_paused_sec = total_paused_sec + ?,
           total_game_runs = total_game_runs + ?,
           total_pause_events = total_pause_events + ?,
           game_profile_json = COALESCE(?, game_profile_json),
           snapshot_status_json = COALESCE(?, snapshot_status_json),
           last_seen_at = ?,
           updated_at = ?
       WHERE user_id = ?`
    ).run(
      sanitizeText(principal.displayName || principal.email || String(existing.display_name || 'ผู้ใช้งาน'), 80),
      sanitizeText(principal.email || String(existing.email || ''), 160),
      principal.role,
      safeModule,
      safeLabel,
      safeState,
      clampNonNegativeInt(patch.addActiveSec, 3_600),
      clampNonNegativeInt(patch.addPausedSec, 3_600),
      clampNonNegativeInt(patch.addGameRuns, 10),
      clampNonNegativeInt(patch.addPauseEvents, 10),
      patch.gameProfileJson ?? null,
      patch.snapshotStatusJson ?? null,
      nowIso,
      nowIso,
      principal.id
    );
  };

  const insertActivityEvent = (
    principal: VerifiedExamPrincipal,
    params: {
      category: string;
      eventType: string;
      moduleKey?: string;
      title: string;
      detail?: string;
      durationSec?: number;
      pausedSec?: number;
      meta?: Record<string, unknown> | null;
    }
  ): string => {
    const id = `evt_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const safeCategory = VALID_CATEGORIES.has(params.category) ? params.category : 'SYSTEM';
    const safeEventType = sanitizeText(params.eventType || 'EVENT', 64);
    const safeModule = sanitizeText(params.moduleKey || '', 48);
    const safeTitle = sanitizeText(params.title || safeEventType, 180);
    const safeDetail = sanitizeText(params.detail || '', 400);
    const metaJson = params.meta ? JSON.stringify(params.meta).slice(0, 2000) : null;

    db.prepare(
      `INSERT INTO user_activity_events (
        id, user_id, display_name, category, event_type, module_key,
        title, detail, duration_sec, paused_sec, meta_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      principal.id,
      sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
      safeCategory,
      safeEventType,
      safeModule,
      safeTitle,
      safeDetail,
      clampNonNegativeInt(params.durationSec, 86_400),
      clampNonNegativeInt(params.pausedSec, 86_400),
      metaJson,
      nowIso
    );

    // Keep storage bounded to latest MAX_EVENTS_PER_USER per user and 90-day retention
    const eventCutoffIso = new Date(Date.now() - EVENT_RETENTION_MS).toISOString();
    db.prepare(
      `DELETE FROM user_activity_events
       WHERE user_id = ?
         AND (
           created_at < ?
           OR id NOT IN (
             SELECT id FROM user_activity_events
             WHERE user_id = ?
             ORDER BY created_at DESC
             LIMIT ?
           )
         )`
    ).run(principal.id, eventCutoffIso, principal.id, MAX_EVENTS_PER_USER);

    return id;
  };

  const sanitizeBreakdownList = (
    raw: unknown
  ): Array<{ label: string; coins: number }> | null => {
    if (!Array.isArray(raw)) return null;
    const cleaned = raw
      .slice(0, 12)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as { label?: unknown; coins?: unknown };
        const label = sanitizeText(String(obj.label ?? ''), 80);
        const coinsNum = Number(obj.coins);
        if (!label || !Number.isFinite(coinsNum)) return null;
        const clamped = Math.max(-100_000, Math.min(100_000, Math.round(coinsNum)));
        return { label, coins: clamped };
      })
      .filter((x): x is { label: string; coins: number } => x !== null);
    return cleaned.length > 0 ? cleaned : null;
  };

  const insertCoinLedgerEntry = (
    principal: VerifiedExamPrincipal,
    params: {
      sourceType: string;
      sourceLabel: string;
      deltaCoins: number;
      deltaXp?: number;
      balanceAfter?: number;
      detail?: string;
      breakdown?: Array<{ label: string; coins: number }> | null;
      relatedRunId?: string | null;
    }
  ): string => {
    const id = `coin_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const safeSource = VALID_COIN_SOURCES.has(params.sourceType)
      ? params.sourceType
      : 'system_reward';
    const safeLabel = sanitizeText(params.sourceLabel || safeSource, 140);
    const safeDeltaCoins = Math.max(
      -100_000,
      Math.min(100_000, Math.round(Number(params.deltaCoins) || 0))
    );
    const direction = safeDeltaCoins < 0 ? 'SPEND' : 'EARN';
    const safeDeltaXp = clampNonNegativeInt(params.deltaXp, 100_000);
    const safeBalance = clampNonNegativeInt(params.balanceAfter, 10_000_000);
    const safeDetail = sanitizeText(params.detail || '', 300);
    const safeRelated = params.relatedRunId ? sanitizeText(params.relatedRunId, 80) : null;
    const breakdownJson = params.breakdown ? JSON.stringify(params.breakdown).slice(0, 2000) : null;

    db.prepare(
      `INSERT INTO user_coin_ledger (
        id, user_id, display_name, direction, source_type, source_label,
        delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      principal.id,
      sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
      direction,
      safeSource,
      safeLabel,
      safeDeltaCoins,
      safeDeltaXp,
      safeBalance,
      safeDetail,
      breakdownJson,
      safeRelated,
      nowIso
    );

    db.prepare(
      `DELETE FROM user_coin_ledger
       WHERE user_id = ?
         AND id NOT IN (
           SELECT id FROM user_coin_ledger
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT ?
         )`
    ).run(principal.id, principal.id, MAX_LEDGER_PER_USER);

    return id;
  };

  const mapLedgerRowsAndSummary = (rows: Array<Record<string, unknown>>) => {
    let totalEarned = 0;
    let totalSpent = 0;
    const earnedBySource: Record<string, number> = {};

    const ledger = rows.map((r) => {
      const deltaCoins = Number(r.delta_coins || 0);
      const sourceType = String(r.source_type || 'system_reward');
      if (deltaCoins > 0) {
        totalEarned += deltaCoins;
        earnedBySource[sourceType] = (earnedBySource[sourceType] ?? 0) + deltaCoins;
      } else if (deltaCoins < 0) {
        totalSpent += Math.abs(deltaCoins);
      }
      return {
        id: String(r.id),
        userId: String(r.user_id),
        displayName: String(r.display_name || r.user_id),
        direction: (deltaCoins < 0 ? 'SPEND' : 'EARN') as 'EARN' | 'SPEND',
        sourceType,
        sourceLabel: String(r.source_label || sourceType),
        deltaCoins,
        deltaXp: Number(r.delta_xp || 0),
        balanceAfter: Number(r.balance_after || 0),
        detail: String(r.detail || ''),
        ...(() => {
          const normalized = normalizeStoredBreakdown(r.breakdown_json, deltaCoins);
          return { breakdown: normalized.breakdown, capNoticeTh: normalized.capNoticeTh };
        })(),
        relatedRunId: r.related_run_id ? String(r.related_run_id) : null,
        createdAt: String(r.created_at),
      };
    });

    return {
      coinLedger: ledger,
      coinSummary: {
        totalEarned,
        totalSpent,
        netCoins: totalEarned - totalSpent,
        transactionCount: ledger.length,
        earnedBySource,
      },
    };
  };

  /* ==================== USER ACTIVITY TELEMETRY ENDPOINTS ==================== */

  // 1. Lightweight heartbeat tracking active play time vs pause/break time
  router.post('/activity/heartbeat', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const currentModule =
      typeof req.body?.currentModule === 'string' ? req.body.currentModule : undefined;
    const currentLabel =
      typeof req.body?.currentLabel === 'string' ? req.body.currentLabel : undefined;
    const activityState =
      typeof req.body?.activityState === 'string' ? req.body.activityState : 'ACTIVE';
    const deltaActiveSec = clampNonNegativeInt(req.body?.deltaActiveSec, 120);
    const deltaPausedSec = clampNonNegativeInt(req.body?.deltaPausedSec, 120);
    const gameProfile =
      req.body?.gameProfile && typeof req.body.gameProfile === 'object'
        ? JSON.stringify(req.body.gameProfile).slice(0, 4000)
        : null;

    upsertPresence(principal, {
      currentModule,
      currentLabel,
      activityState,
      addActiveSec: deltaActiveSec,
      addPausedSec: deltaPausedSec,
      gameProfileJson: gameProfile,
      snapshotStatusJson: sanitizeSnapshotStatus(req.body?.snapshotStatus),
    });

    return res.json({ ok: true, recordedAt: new Date().toISOString() });
  });

  // 2. Log any granular activity event (navigation, pause, resume, exam, game, integrity)
  router.post('/activity/event', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const category = typeof req.body?.category === 'string' ? req.body.category.toUpperCase() : 'SYSTEM';
    const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType : 'ACTIVITY';
    const moduleKey = typeof req.body?.moduleKey === 'string' ? req.body.moduleKey : '';
    const screenLabel = typeof req.body?.screenLabel === 'string' ? req.body.screenLabel : '';
    const activityState =
      typeof req.body?.activityState === 'string' && VALID_ACTIVITY_STATES.has(req.body.activityState)
        ? req.body.activityState
        : undefined;
    const title = typeof req.body?.title === 'string' ? req.body.title : eventType;
    const detail = typeof req.body?.detail === 'string' ? req.body.detail : '';
    const durationSec = clampNonNegativeInt(req.body?.durationSec, 86_400);
    const pausedSec = clampNonNegativeInt(req.body?.pausedSec, 86_400);
    const meta =
      req.body?.meta && typeof req.body.meta === 'object'
        ? (req.body.meta as Record<string, unknown>)
        : null;

    const eventId = insertActivityEvent(principal, {
      category,
      eventType,
      moduleKey,
      title,
      detail,
      durationSec,
      pausedSec,
      meta,
    });

    const isPauseStart =
      eventType === 'EXAM_PAUSED' ||
      eventType === 'EXAM_SAVE_EXIT' ||
      eventType === 'GAME_PAUSED' ||
      eventType === 'TAB_HIDDEN_BREAK' ||
      eventType === 'BREAK_STARTED';

    upsertPresence(principal, {
      currentModule: moduleKey || undefined,
      currentLabel: screenLabel || undefined,
      activityState,
      addPauseEvents: isPauseStart ? 1 : 0,
    });

    return res.json({ ok: true, eventId });
  });

  // 3. Log structured Game Arena run completion + synced Game Arena profile
  router.post('/activity/game-run', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const rawMode = typeof req.body?.gameMode === 'string' ? req.body.gameMode : 'boss_battle';
    const gameMode = VALID_GAME_MODES.has(rawMode) ? rawMode : 'boss_battle';
    const title = sanitizeText(String(req.body?.title || 'Game Arena Run'), 160);
    const subjectFilter = sanitizeText(String(req.body?.subjectFilter || 'all'), 40);
    const victory = req.body?.victory ? 1 : 0;
    const score = clampNonNegativeInt(req.body?.score, 100_000);
    const totalItems = clampNonNegativeInt(req.body?.totalItems, 10_000);
    const accuracyRaw = Number(req.body?.accuracy);
    const accuracy = Number.isFinite(accuracyRaw)
      ? Math.max(0, Math.min(100, Math.round(accuracyRaw * 10) / 10))
      : 0;
    const maxCombo = clampNonNegativeInt(req.body?.maxCombo, 1000);
    const floorsCleared = clampNonNegativeInt(req.body?.floorsCleared, 1000);
    const starsEarned = clampNonNegativeInt(req.body?.starsEarned, 3);
    const activeSec = clampNonNegativeInt(req.body?.activeSec, 86_400);
    const pausedSec = clampNonNegativeInt(req.body?.pausedSec, 86_400);
    const requestedCoins = clampNonNegativeInt(req.body?.coinsEarned, 100_000);
    const requestedXp = clampNonNegativeInt(req.body?.xpEarned, 100_000);
    const meta =
      req.body?.meta && typeof req.body.meta === 'object'
        ? (req.body.meta as Record<string, unknown>)
        : null;
    const gameProfileJson =
      req.body?.gameProfile && typeof req.body.gameProfile === 'object'
        ? JSON.stringify(req.body.gameProfile).slice(0, 4000)
        : null;

    const runId = `grun_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    const modeLabelMap: Record<string, string> = {
      boss_battle: 'ปราบบอส',
      tower_climb: 'หอคอยนักปราชญ์',
      match_blitz: 'จับคู่สายฟ้า',
      speed_blitz: 'Speed Blitz 60 วิ',
      bomb_defusal: 'กู้ระเบิดถูก-ผิด',
      castle_defense: 'ป้องกันป้อมปราการ',
      maze_escape: 'เขาวงกตมหาปราชญ์',
      airship_race: 'เรือเหาะพิชิตฟ้า',
      alchemy_forge: 'ห้องปรุงยานักปราชญ์',
      treasure_island: 'เกาะมหาสมบัติความรู้',
      starlight_shield: 'หอดูดาวพิทักษ์จักรวาล',
      chrono_express: 'รถไฟด่วนกาลเวลา ม.1',
      deep_sea_reef: 'เรือดำน้ำใต้สมุทรความรู้',
      volcano_escape: 'ฝ่าภูเขาไฟลาวาความรู้',
      cloud_glider: 'เมืองเมฆาพิทักษ์สายฟ้า',
    };

    const coinBreakdown = sanitizeBreakdownList(req.body?.coinBreakdown);
    // Server wallet is the single source of truth: grant here (per-run +
    // mode-daily + global-daily caps, diminishing on repeats) and ledger
    // exactly what entered the wallet, breakdown reconciled to that amount.
    const grant = grantServerReward(db, {
      userId: principal.id,
      displayName: principal.displayName,
      idempotencyKey: `game-run:${sanitizeText(String(req.body?.idempotencyKey || runId), 120)}`,
      sourceType: gameMode,
      sourceLabel: `${modeLabelMap[gameMode] || gameMode}: ${title}`,
      requestedCoins,
      requestedXp,
      detail: `คะแนน ${score}${totalItems > 0 ? `/${totalItems}` : ''} · แม่นยำ ${accuracy}% · คอมโบ x${maxCombo}`,
      breakdown: coinBreakdown,
      relatedRunId: runId,
      answeredCount: totalItems > 0 ? totalItems : undefined,
      activeSec: activeSec > 0 ? activeSec : undefined,
      bypassMinActivityCheck: true,
    });
    const coinsEarned = grant.grantedCoins;
    const xpEarned = grant.grantedXp;

    db.prepare(
      `INSERT INTO user_game_runs (
        id, user_id, display_name, game_mode, title, subject_filter,
        victory, score, total_items, accuracy, max_combo, floors_cleared,
        stars_earned, active_sec, paused_sec, coins_earned, xp_earned,
        meta_json, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runId,
      principal.id,
      sanitizeText(principal.displayName || principal.email || 'ผู้ใช้งาน', 80),
      gameMode,
      title,
      subjectFilter,
      victory,
      score,
      totalItems,
      accuracy,
      maxCombo,
      floorsCleared,
      starsEarned,
      activeSec,
      pausedSec,
      coinsEarned,
      xpEarned,
      meta ? JSON.stringify(meta).slice(0, 2000) : null,
      nowIso
    );

    insertActivityEvent(principal, {
      category: 'GAME',
      eventType: `GAME_RUN_${gameMode.toUpperCase()}`,
      moduleKey: 'game_arena',
      title: `จบเกม ${modeLabelMap[gameMode] || gameMode}: ${title}`,
      detail: `คะแนน ${score}${totalItems > 0 ? `/${totalItems}` : ''} · คอมโบ x${maxCombo} · +${coinsEarned} เหรียญ · +${xpEarned} XP${grant.capNoticeTh ? ` · ${grant.capNoticeTh}` : ''}`,
      durationSec: activeSec,
      pausedSec,
      meta: { runId, gameMode, victory: Boolean(victory), floorsCleared, starsEarned },
    });

    upsertPresence(principal, {
      currentModule: 'game_arena',
      currentLabel: `Game Arena · ${modeLabelMap[gameMode] || gameMode}`,
      activityState: 'ACTIVE',
      addGameRuns: 1,
      gameProfileJson,
    });

    return res.json({
      ok: true,
      runId,
      grantedCoins: coinsEarned,
      grantedXp: xpEarned,
      requestedCoins,
      requestedXp,
      cappedReason: grant.cappedReason,
      capNoticeTh: grant.capNoticeTh,
      breakdown: grant.breakdown,
      wallet: grant.wallet,
    });
  });

  // 3b. Record any detailed coin earn/spend movement (quest claim, chest, pet treat, shop purchase)
  router.post('/activity/coin-ledger', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const rawSourceType =
      typeof req.body?.sourceType === 'string' ? req.body.sourceType : 'system_reward';
    const sourceType = VALID_COIN_SOURCES.has(rawSourceType) ? rawSourceType : 'system_reward';
    const sourceLabel =
      typeof req.body?.sourceLabel === 'string' ? req.body.sourceLabel : sourceType;
    const deltaCoinsRaw = Number(req.body?.deltaCoins);
    const deltaCoins = Number.isFinite(deltaCoinsRaw) ? Math.round(deltaCoinsRaw) : 0;
    const deltaXp = clampNonNegativeInt(req.body?.deltaXp, 100_000);
    const detail = typeof req.body?.detail === 'string' ? req.body.detail : '';
    const breakdown = sanitizeBreakdownList(req.body?.breakdown);
    const relatedRunId =
      typeof req.body?.relatedRunId === 'string' ? req.body.relatedRunId : null;
    const gameProfileJson =
      req.body?.gameProfile && typeof req.body.gameProfile === 'object'
        ? JSON.stringify(req.body.gameProfile).slice(0, 4000)
        : null;

    if (deltaCoins === 0 && deltaXp === 0) {
      return res.json({ ok: true, skipped: true, wallet: getServerWalletDto(db, principal.id) });
    }

    // Earn/spend must move the same server wallet every screen reads;
    // writing history alone is what split profile coins from wallet coins.
    let ledgerId: string | null = null;
    let wallet = getServerWalletDto(db, principal.id);
    let actualDeltaCoins = 0;
    let actualDeltaXp = 0;
    let capNoticeTh: string | null = null;
    let resultBreakdown = breakdown;
    if (deltaCoins < 0) {
      const spend = spendServerCoins(db, {
        userId: principal.id,
        displayName: principal.displayName,
        sourceType,
        sourceLabel,
        amountCoins: Math.abs(deltaCoins),
        detail,
        breakdown,
      });
      ledgerId = spend.ledgerId;
      wallet = spend.wallet;
      actualDeltaCoins = -spend.spentCoins;
      resultBreakdown = breakdown;
    } else {
      const grant = grantServerReward(db, {
        userId: principal.id,
        displayName: principal.displayName,
        idempotencyKey: `coin-ledger:${sanitizeText(String(req.body?.idempotencyKey || crypto.randomUUID()), 120)}`,
        sourceType,
        sourceLabel,
        requestedCoins: deltaCoins,
        requestedXp: deltaXp,
        detail,
        breakdown,
        relatedRunId,
        bypassMinActivityCheck: true,
        applyDiminishingReturns: false,
      });
      ledgerId = grant.ledgerId;
      wallet = grant.wallet;
      actualDeltaCoins = grant.grantedCoins;
      actualDeltaXp = grant.grantedXp;
      capNoticeTh = grant.capNoticeTh;
      resultBreakdown = grant.breakdown;
    }

    if (gameProfileJson) {
      upsertPresence(principal, {
        currentModule: 'game_arena',
        gameProfileJson,
      });
    }

    return res.json({
      ok: true,
      ledgerId,
      grantedCoins: actualDeltaCoins,
      grantedXp: actualDeltaXp,
      capNoticeTh,
      breakdown: resultBreakdown,
      wallet,
    });
  });

  // 3c. Authenticated student/user self-service view of their own detailed Game History & Coin Ledger
  router.get('/activity/my-ledger', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;

    const gameRunRows = db
      .prepare(
        `SELECT id, game_mode, title, subject_filter, victory, score, total_items,
                accuracy, max_combo, floors_cleared, stars_earned, active_sec, paused_sec,
                coins_earned, xp_earned, completed_at
         FROM user_game_runs
         WHERE user_id = ?
         ORDER BY completed_at DESC
         LIMIT 100`
      )
      .all(principal.id) as Array<Record<string, unknown>>;

    const ledgerRows = db
      .prepare(
        `SELECT id, user_id, display_name, direction, source_type, source_label,
                delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
         FROM user_coin_ledger
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 250`
      )
      .all(principal.id) as Array<Record<string, unknown>>;

    const eventRows = db
      .prepare(
        `SELECT id, user_id, display_name, category, event_type, module_key,
                title, detail, duration_sec, paused_sec, meta_json, created_at
         FROM user_activity_events
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 120`
      )
      .all(principal.id) as Array<Record<string, unknown>>;

    const { coinLedger, coinSummary } = mapLedgerRowsAndSummary(ledgerRows);

    return res.json({
      generatedAt: new Date().toISOString(),
      userId: principal.id,
      wallet: getServerWalletDto(db, principal.id),
      coinSummary,
      coinLedger,
      gameRuns: gameRunRows.map((g) => ({
        id: String(g.id),
        gameMode: String(g.game_mode),
        title: String(g.title),
        subjectFilter: String(g.subject_filter),
        victory: Boolean(g.victory),
        score: Number(g.score || 0),
        totalItems: Number(g.total_items || 0),
        accuracy: Number(g.accuracy || 0),
        maxCombo: Number(g.max_combo || 0),
        floorsCleared: Number(g.floors_cleared || 0),
        starsEarned: Number(g.stars_earned || 0),
        activeSec: Number(g.active_sec || 0),
        pausedSec: Number(g.paused_sec || 0),
        coinsEarned: Number(g.coins_earned || 0),
        xpEarned: Number(g.xp_earned || 0),
        meta: null,
        completedAt: String(g.completed_at),
      })),
      events: eventRows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        displayName: String(r.display_name || principal.id),
        category: String(r.category),
        eventType: String(r.event_type),
        moduleKey: String(r.module_key || ''),
        title: String(r.title),
        detail: String(r.detail || ''),
        durationSec: Number(r.duration_sec || 0),
        pausedSec: Number(r.paused_sec || 0),
        meta: null,
        createdAt: String(r.created_at),
      })),
      pendingCoinAdjustment: (() => {
        const pendingRow = db
          .prepare(
            `SELECT *
             FROM user_coin_adjustments
             WHERE user_id = ? AND status = 'PENDING'
             ORDER BY created_at DESC
             LIMIT 1`
          )
          .get(principal.id) as Record<string, unknown> | undefined;
        return pendingRow ? mapAdjustmentRow(pendingRow) : null;
      })(),
    });
  });

  // 3C. Acknowledge and confirm client-side sync of a server-issued Admin coin adjustment
  router.post(
    '/activity/ack-coin-adjustment',
    requireVerifiedUser,
    requireCsrfHeader,
    (req: ActivityRequest, res) => {
      const principal = req.verifiedPrincipal!;
      const adjustmentId = sanitizeText(String(req.body?.adjustmentId || ''), 80);
      if (!adjustmentId) {
        return res.status(400).json({ error: 'adjustmentId is required' });
      }
      const existing = db
        .prepare(
          `SELECT id, user_id, target_coins, status
           FROM user_coin_adjustments
           WHERE id = ? AND user_id = ?`
        )
        .get(adjustmentId, principal.id) as
        | { id: string; user_id: string; target_coins: number; status: string }
        | undefined;
      if (!existing) {
        return res.status(404).json({ error: 'Coin adjustment not found' });
      }
      const nowIso = new Date().toISOString();
      if (existing.status === 'PENDING') {
        db.prepare(
          `UPDATE user_coin_adjustments
           SET status = 'APPLIED', applied_at = ?
           WHERE id = ? AND user_id = ?`
        ).run(nowIso, adjustmentId, principal.id);
      }
      return res.json({ ok: true, id: adjustmentId, status: 'APPLIED', appliedAt: nowIso });
    }
  );

  // 3D. Privacy-safe Arena Leaderboard ranked strictly by server-recorded legitimate game runs
  router.get('/activity/leaderboard', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const rawMode = typeof req.query?.mode === 'string' ? req.query.mode.trim() : 'all';
    const modeFilter = rawMode !== 'all' && VALID_GAME_MODES.has(rawMode) ? rawMode : 'all';

    const whereClause = modeFilter === 'all' ? '' : 'WHERE r.game_mode = ?';
    const queryParams = modeFilter === 'all' ? [] : [modeFilter];

    const aggRows = db
      .prepare(
        `SELECT
           r.user_id,
           COALESCE(NULLIF(p.display_name, ''), MAX(r.display_name), 'ผู้เรียน') AS raw_name,
           COUNT(*) AS total_runs,
           SUM(CASE WHEN r.victory = 1 THEN 1 ELSE 0 END) AS total_victories,
           SUM(CASE WHEN r.coins_earned > 0 THEN r.coins_earned ELSE 0 END) AS total_game_coins,
           SUM(CASE WHEN r.xp_earned > 0 THEN r.xp_earned ELSE 0 END) AS total_xp,
           MAX(r.score) AS best_score,
           MAX(r.max_combo) AS best_combo,
           ROUND(AVG(r.accuracy)) AS avg_accuracy,
           MAX(CASE WHEN r.game_mode = 'castle_defense' THEN r.floors_cleared ELSE 0 END) AS best_castle_wave,
           MAX(CASE WHEN r.game_mode = 'maze_escape' THEN r.floors_cleared ELSE 0 END) AS best_maze_floor
         FROM user_game_runs r
         LEFT JOIN user_presence p ON p.user_id = r.user_id
         ${whereClause}
         GROUP BY r.user_id
         ORDER BY total_game_coins DESC, total_victories DESC, best_score DESC, total_runs DESC
         LIMIT 200`
      )
      .all(...queryParams) as Array<Record<string, unknown>>;

    // Compute favorite mode per user via parameterized lookup
    const favModeRows = db
      .prepare(
        `SELECT user_id, game_mode, COUNT(*) AS cnt
         FROM user_game_runs
         GROUP BY user_id, game_mode
         ORDER BY cnt DESC`
      )
      .all() as Array<{ user_id: string; game_mode: string; cnt: number }>;
    const favModeByUser = new Map<string, string>();
    for (const row of favModeRows) {
      if (!favModeByUser.has(row.user_id)) {
        favModeByUser.set(row.user_id, String(row.game_mode));
      }
    }

    const maskPublicName = (raw: string): string => {
      const cleaned = sanitizeText(raw, 48).trim();
      if (!cleaned) return 'นักผจญภัย';
      if (cleaned.includes('@')) {
        const local = cleaned.split('@')[0]?.trim() || 'นักผจญภัย';
        return local.slice(0, 20);
      }
      return cleaned;
    };

    const rankedAll = aggRows.map((row, idx) => {
      const uid = String(row.user_id);
      return {
        rank: idx + 1,
        displayName: maskPublicName(String(row.raw_name || 'ผู้เรียน')),
        isMe: uid === principal.id,
        totalRuns: Number(row.total_runs || 0),
        totalVictories: Number(row.total_victories || 0),
        totalGameCoins: Number(row.total_game_coins || 0),
        totalXp: Number(row.total_xp || 0),
        bestScore: Number(row.best_score || 0),
        bestCombo: Number(row.best_combo || 0),
        avgAccuracy: Number(row.avg_accuracy || 0),
        bestCastleWave: Number(row.best_castle_wave || 0),
        bestMazeFloor: Number(row.best_maze_floor || 0),
        favoriteMode: favModeByUser.get(uid) || 'boss_battle',
      };
    });

    const myEntry = rankedAll.find((e) => e.isMe) ?? null;

    return res.json({
      generatedAt: new Date().toISOString(),
      modeFilter,
      totalPlayers: rankedAll.length,
      entries: rankedAll.slice(0, 20),
      myRank: myEntry,
    });
  });

  // 4. Upload latest compressed screen snapshot (strict format & size validation)
  router.post('/activity/snapshot', requireVerifiedUser, (req: ActivityRequest, res) => {
    const principal = req.verifiedPrincipal!;
    const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';
    const triggerReason = sanitizeText(String(req.body?.triggerReason || 'periodic'), 48);
    const moduleKey = sanitizeText(String(req.body?.moduleKey || 'dashboard'), 48);
    const screenLabel = sanitizeText(String(req.body?.screenLabel || 'หน้าจอระบบ'), 120);
    const activityState =
      typeof req.body?.activityState === 'string' && VALID_ACTIVITY_STATES.has(req.body.activityState)
        ? req.body.activityState
        : 'ACTIVE';
    const viewportWidth = clampNonNegativeInt(req.body?.viewportWidth, 8000);
    const viewportHeight = clampNonNegativeInt(req.body?.viewportHeight, 8000);

    if (!imageDataUrl || imageDataUrl.length > MAX_SNAPSHOT_CHARS) {
      return res.status(400).json({ error: 'Snapshot exceeds maximum allowed size' });
    }
    const snapshotMatch = SNAPSHOT_DATA_URL_REGEX.exec(imageDataUrl);
    if (!snapshotMatch) {
      return res.status(400).json({ error: 'Invalid snapshot image format' });
    }
    // Magic bytes must match the declared image type, not just the
    // data-URL prefix a client can write by hand.
    const snapshotBase64 = imageDataUrl.slice(imageDataUrl.indexOf(',') + 1);
    if (verifyBase64FileSignature(`image/${snapshotMatch[1]}`, snapshotBase64)) {
      return res.status(400).json({ error: 'Invalid snapshot image format' });
    }

    const nowMs = Date.now();
    if (triggerReason === 'periodic') {
      const prevMs = lastPeriodicSnapshotAt.get(principal.id) ?? 0;
      if (nowMs - prevMs < MIN_PERIODIC_SNAPSHOT_INTERVAL_MS) {
        return res.json({ ok: true, throttled: true });
      }
      lastPeriodicSnapshotAt.set(principal.id, nowMs);
    }

    const snapId = `snp_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO user_screen_snapshots (
        id, user_id, module_key, screen_label, activity_state, trigger_reason,
        viewport_width, viewport_height, image_data_url, captured_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      snapId,
      principal.id,
      moduleKey,
      screenLabel,
      activityState,
      triggerReason,
      viewportWidth,
      viewportHeight,
      imageDataUrl,
      nowIso
    );

    // Prune older snapshots per user: retain latest MAX_SNAPSHOTS_PER_USER (20) and <= 30 days
    const snapCutoffIso = new Date(Date.now() - SNAPSHOT_RETENTION_MS).toISOString();
    db.prepare(
      `DELETE FROM user_screen_snapshots
       WHERE user_id = ?
         AND (
           captured_at < ?
           OR id NOT IN (
             SELECT id FROM user_screen_snapshots
             WHERE user_id = ?
             ORDER BY captured_at DESC
             LIMIT ?
           )
         )`
    ).run(principal.id, snapCutoffIso, principal.id, MAX_SNAPSHOTS_PER_USER);

    upsertPresence(principal, {
      currentModule: moduleKey,
      currentLabel: screenLabel,
      activityState,
    });

    return res.json({ ok: true, snapshotId: snapId, capturedAt: nowIso });
  });

  /* ==================== ADMIN LIVE MONITOR & FULL HISTORY ENDPOINTS ==================== */

  // 5a. Admin snapshot image (binary, cacheable). Overview/detail JSON
  // only carry this URL, never the base64 payload.
  router.get(
    '/admin/activity/snapshot/:snapshotId/image',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    (req: ActivityRequest, res) => {
      const snapshotId = sanitizeText(String(req.params.snapshotId || ''), 128);
      const row = db
        .prepare('SELECT image_data_url FROM user_screen_snapshots WHERE id = ?')
        .get(snapshotId) as { image_data_url?: string } | undefined;
      const dataUrl = String(row?.image_data_url || '');
      const match = /^data:image\/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        return res.status(404).json({ error: 'Snapshot not found' });
      }
      const body = Buffer.from(match[2], 'base64');
      // Immutable per snapshot id; private because it is a student's
      // screen. ETag lets repeat admin polls answer 304 with no body.
      const etag = `"snap-${snapshotId}-${body.length}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      if (String(req.headers['if-none-match'] || '') === etag) {
        return res.status(304).end();
      }
      res.setHeader('Content-Type', `image/${match[1]}`);
      res.setHeader('Content-Length', String(body.length));
      return res.end(body);
    }
  );

  // Admin "วันนี้" dashboard: Daily Pretest / foundation / presence /
  // curfew / today's activity per student (Bangkok date).
  router.get(
    '/admin/today-dashboard',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    async (_req: ActivityRequest, res) => {
      try {
        return res.json(await buildAdminTodayDashboardLive(db));
      } catch (err) {
        console.error('[admin/today-dashboard] failed:', err);
        return res.status(500).json({ error: 'โหลดข้อมูลวันนี้ไม่สำเร็จ' });
      }
    },
  );

  // Admin per-student analysis: rule-based from real Turso records.
  // Loads only when the admin presses วิเคราะห์ on a student card.
  router.get(
    '/admin/student-analysis/:uid',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    async (req: ActivityRequest, res) => {
      try {
        const uid = sanitizeText(String(req.params.uid || ''), 128);
        const analysis = await buildStudentAnalysisLive(db, uid);
        if (!analysis) {
          return res.status(404).json({ error: 'ไม่พบบัญชีนักเรียนที่แสดงอยู่' });
        }
        return res.json(analysis);
      } catch (err) {
        console.error('[admin/student-analysis] failed:', err);
        return res.status(500).json({ error: 'วิเคราะห์รายคนไม่สำเร็จ' });
      }
    },
  );

  // Admin quota panel: loads only when opened / refreshed (no polling),
  // so checking quotas does not itself consume provider quota.
  router.get(
    '/admin/quota',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    async (_req: ActivityRequest, res) => {
      try {
        return res.json(await buildQuotaDashboard(db));
      } catch (err) {
        console.error('[admin/quota] failed:', err);
        return res.status(500).json({ error: 'โหลดข้อมูลโควตาไม่สำเร็จ' });
      }
    },
  );

  router.get(
    '/admin/bandwidth',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    (_req: ActivityRequest, res) => res.json(bandwidthSummary(db)),
  );

  // 5. Admin Overview: All users with live status, latest screen snapshot, play/pause totals, game/exam counts
  router.get(
    '/admin/activity/overview',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    (_req: ActivityRequest, res) => {
      // Explicit columns only: game_profile_json can be large, so pull
      // just the four fields the panel renders via json_extract.
      const presenceRows = db
        .prepare(
          `SELECT user_id, display_name, email, role, current_module, current_label,
                  activity_state, total_active_sec, total_paused_sec, total_game_runs,
                  total_pause_events, last_seen_at, snapshot_status_json,
                  CAST(json_extract(game_profile_json, '$.coins') AS INTEGER) AS profile_coins,
                  CAST(json_extract(game_profile_json, '$.level') AS INTEGER) AS profile_level,
                  CAST(json_extract(game_profile_json, '$.bestTowerFloor') AS INTEGER) AS profile_tower,
                  CAST(json_extract(game_profile_json, '$.bestMatchScore') AS INTEGER) AS profile_match
           FROM user_presence ORDER BY last_seen_at DESC LIMIT 100`
        )
        .all() as Array<Record<string, unknown>>;

      const examAggRows = db
        .prepare(
          `SELECT owner_user_id,
                  COUNT(*) as total_exams,
                  SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_exams,
                  SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress_exams,
                  SUM(elapsed_sec) as exam_active_sec
           FROM secure_exam_sessions
           GROUP BY owner_user_id`
        )
        .all() as Array<Record<string, unknown>>;
      const examAggMap = new Map<string, Record<string, unknown>>();
      for (const r of examAggRows) {
        examAggMap.set(String(r.owner_user_id), r);
      }

      // Aggregate paused sec & integrity alerts inside SQLite. Loading
      // every integrity_json into JS on each 15s admin poll blocked the
      // event loop and spiked memory on the 512 MB Render instance
      // (intermittent 502s once cookie auth made this endpoint reachable).
      const examIntegrityRows = db
        .prepare(
          `SELECT owner_user_id,
                  SUM(MIN(MAX(COALESCE(
                    CAST(json_extract(integrity_json, '$.__pausedDurationSec') AS INTEGER),
                    CAST(json_extract(integrity_json, '$.pausedDurationSec') AS INTEGER),
                    0), 0), 864000)) AS paused_sec,
                  SUM(MAX(
                    COALESCE(CAST(json_extract(integrity_json, '$.totalViolations') AS INTEGER), 0),
                    COALESCE(json_array_length(integrity_json, '$.evidenceLog'), 0),
                    COALESCE(json_array_length(integrity_json, '$.events'), 0)
                  )) AS integrity_alerts
           FROM secure_exam_sessions
           WHERE integrity_json IS NOT NULL AND json_valid(integrity_json)
           GROUP BY owner_user_id`
        )
        .all() as Array<{ owner_user_id: string; paused_sec: number; integrity_alerts: number }>;
      const examMetaMap = new Map<string, { pausedSec: number; integrityAlerts: number }>();
      for (const row of examIntegrityRows) {
        examMetaMap.set(row.owner_user_id, {
          pausedSec: clampNonNegativeInt(row.paused_sec, 864_000_000),
          integrityAlerts: clampNonNegativeInt(row.integrity_alerts, 1_000_000),
        });
      }

      const gameAggRows = db
        .prepare(
          `SELECT user_id,
                  COUNT(*) as total_runs,
                  SUM(active_sec) as game_active_sec,
                  SUM(paused_sec) as game_paused_sec,
                  SUM(coins_earned) as game_coins,
                  MAX(completed_at) as last_game_at
           FROM user_game_runs
           GROUP BY user_id`
        )
        .all() as Array<Record<string, unknown>>;
      const gameAggMap = new Map<string, Record<string, unknown>>();
      for (const r of gameAggRows) {
        gameAggMap.set(String(r.user_id), r);
      }

      const eventAggRows = db
        .prepare(
          `SELECT user_id,
                  COUNT(*) as total_events,
                  MAX(created_at) as last_event_at,
                  SUM(CASE WHEN category = 'INTEGRITY' THEN 1 ELSE 0 END) as integrity_events
           FROM user_activity_events
           GROUP BY user_id`
        )
        .all() as Array<Record<string, unknown>>;
      const eventAggMap = new Map<string, Record<string, unknown>>();
      for (const r of eventAggRows) {
        eventAggMap.set(String(r.user_id), r);
      }

      // Latest snapshot per user
      const latestSnapRows = db
        .prepare(
          `SELECT s.id, s.user_id, s.module_key, s.screen_label,
                  s.activity_state, s.trigger_reason, s.viewport_width,
                  s.viewport_height, s.captured_at
           FROM user_screen_snapshots s
           INNER JOIN (
             SELECT user_id, MAX(captured_at) as max_at
             FROM user_screen_snapshots
             GROUP BY user_id
           ) latest
           ON s.user_id = latest.user_id AND s.captured_at = latest.max_at`
        )
        .all() as Array<Record<string, unknown>>;
      const snapMap = new Map<string, Record<string, unknown>>();
      for (const s of latestSnapRows) {
        snapMap.set(String(s.user_id), s);
      }

      // Merge all user IDs present in presence, exams, games, or snapshots
      const allUserIds = new Set<string>();
      presenceRows.forEach((r) => allUserIds.add(String(r.user_id)));
      examAggRows.forEach((r) => allUserIds.add(String(r.owner_user_id)));
      gameAggRows.forEach((r) => allUserIds.add(String(r.user_id)));
      latestSnapRows.forEach((r) => allUserIds.add(String(r.user_id)));

      const presenceMap = new Map<string, Record<string, unknown>>();
      presenceRows.forEach((r) => presenceMap.set(String(r.user_id), r));

      const pendingAdjMap = new Map<string, number>(
        (
          db
            .prepare(
              "SELECT user_id, COUNT(*) AS c FROM user_coin_adjustments WHERE status = 'PENDING' GROUP BY user_id"
            )
            .all() as Array<{ user_id: string; c: number }>
        ).map((r) => [String(r.user_id), Number(r.c || 0)])
      );
      const anomalyMap = buildOverviewCoinAnomalies(
        new Map(
          gameAggRows.map((r) => [
            String(r.user_id),
            {
              runs: Number(r.total_runs || 0),
              coins: Math.max(0, Number(r.game_coins || 0)),
            },
          ])
        ),
        new Map(
          presenceRows.map((r) => [
            String(r.user_id),
            r.profile_coins === null || r.profile_coins === undefined
              ? null
              : Math.max(0, Number(r.profile_coins)),
          ])
        )
      );

      const nowMs = Date.now();
      const users = Array.from(allUserIds).map((uid) => {
        const p = presenceMap.get(uid);
        const ex = examAggMap.get(uid);
        const exMeta = examMetaMap.get(uid) ?? { pausedSec: 0, integrityAlerts: 0 };
        const gm = gameAggMap.get(uid);
        const ev = eventAggMap.get(uid);
        const snap = snapMap.get(uid);

        const lastSeenAt = p
          ? String(p.last_seen_at)
          : snap
          ? String(snap.captured_at)
          : gm?.last_game_at
          ? String(gm.last_game_at)
          : null;
        const msSinceSeen = lastSeenAt ? nowMs - new Date(lastSeenAt).getTime() : Number.POSITIVE_INFINITY;
        const rawState = p ? String(p.activity_state || 'ACTIVE') : 'IDLE';
        // Visible tabs heartbeat every 45s; hidden tabs send one PAUSED
        // heartbeat and then stay silent until they return. Windows:
        // active 150s (tolerates two missed beats), paused 10 min so a
        // background tab still shows as paused, never as actively online.
        const isOnline = msSinceSeen <= (rawState === 'PAUSED' ? 600_000 : 150_000);
        const liveStatus: 'ONLINE' | 'PAUSED' | 'IN_EXAM' | 'IN_GAME' | 'OFFLINE' = !isOnline
          ? 'OFFLINE'
          : rawState === 'PAUSED'
          ? 'PAUSED'
          : rawState === 'IN_EXAM'
          ? 'IN_EXAM'
          : rawState === 'IN_GAME'
          ? 'IN_GAME'
          : 'ONLINE';

        const totalActiveSec = Math.max(
          Number(p?.total_active_sec || 0),
          Number(ex?.exam_active_sec || 0) + Number(gm?.game_active_sec || 0)
        );
        const totalPausedSec = Math.max(
          Number(p?.total_paused_sec || 0),
          exMeta.pausedSec + Number(gm?.game_paused_sec || 0)
        );

        const parsedGameProfile = p
          ? {
              coins: Number(p.profile_coins || 0),
              level: Number(p.profile_level || 1),
              bestTowerFloor: Number(p.profile_tower || 0),
              bestMatchScore: Number(p.profile_match || 0),
            }
          : null;
        const coinAnomaly = anomalyMap.get(uid) ?? null;
        const pendingAdjCount = pendingAdjMap.get(uid) ?? 0;

        return {
          userId: uid,
          displayName: p ? String(p.display_name || uid) : uid,
          email: p ? String(p.email || '') : '',
          role: p ? String(p.role || 'STUDENT') : 'STUDENT',
          liveStatus,
          activityState: rawState,
          currentModule: p ? String(p.current_module || 'dashboard') : snap ? String(snap.module_key || '') : '',
          currentLabel: p ? String(p.current_label || '') : snap ? String(snap.screen_label || '') : '',
          lastSeenAt,
          totalActiveSec,
          totalPausedSec,
          totalPauseEvents: Number(p?.total_pause_events || 0),
          totalExams: Number(ex?.total_exams || 0),
          completedExams: Number(ex?.completed_exams || 0),
          inProgressExams: Number(ex?.in_progress_exams || 0),
          totalGameRuns: Math.max(Number(p?.total_game_runs || 0), Number(gm?.total_runs || 0)),
          totalEvents: Number(ev?.total_events || 0),
          integrityAlerts: exMeta.integrityAlerts + Number(ev?.integrity_events || 0),
          gameProfile: parsedGameProfile,
          coinAnomaly,
          pendingCoinResetCount: pendingAdjCount,
          snapshotStatus: p ? safeJsonParse(p.snapshot_status_json, null) : null,
          lastEventAt: ev?.last_event_at ? String(ev.last_event_at) : null,
          latestSnapshot: snap
            ? {
                id: String(snap.id),
                moduleKey: String(snap.module_key || ''),
                screenLabel: String(snap.screen_label || ''),
                activityState: String(snap.activity_state || 'ACTIVE'),
                triggerReason: String(snap.trigger_reason || 'periodic'),
                viewportWidth: Number(snap.viewport_width || 0),
                viewportHeight: Number(snap.viewport_height || 0),
                imageDataUrl: snapshotImageUrl(snap.id),
                capturedAt: String(snap.captured_at),
              }
            : null,
        };
      });

      users.sort((a, b) => {
        const ta = a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0;
        const tb = b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0;
        return tb - ta;
      });

      const recentEvents = db
        .prepare(
          `SELECT id, user_id, display_name, category, event_type, module_key,
                  title, detail, duration_sec, paused_sec, created_at
           FROM user_activity_events
           ORDER BY created_at DESC
           LIMIT 30`
        )
        .all()
        .map((r: Record<string, unknown>) => ({
          id: String(r.id),
          userId: String(r.user_id),
          displayName: String(r.display_name || r.user_id),
          category: String(r.category),
          eventType: String(r.event_type),
          moduleKey: String(r.module_key || ''),
          title: String(r.title),
          detail: String(r.detail || ''),
          durationSec: Number(r.duration_sec || 0),
          pausedSec: Number(r.paused_sec || 0),
          meta: null,
          createdAt: String(r.created_at),
        }));

      return res.json({
        generatedAt: new Date().toISOString(),
        users,
        recentEvents,
      });
    }
  );

  // 6. Admin Deep-Dive Inspector for a single user (snapshots, all events, all game runs, all exams)
  router.get(
    '/admin/activity/user/:userId',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageLiveControl'),
    (req: ActivityRequest, res) => {
      const targetUserId = sanitizeText(String(req.params.userId || ''), 128);
      if (!targetUserId) {
        return res.status(400).json({ error: 'Invalid userId' });
      }

      const presenceRow = db
        .prepare(
          `SELECT user_id, display_name, email, role, current_module, current_label,
                  activity_state, total_active_sec, total_paused_sec, total_game_runs,
                  total_pause_events, last_seen_at, updated_at, snapshot_status_json,
                  CAST(json_extract(game_profile_json, '$.coins') AS INTEGER) AS profile_coins,
                  CAST(json_extract(game_profile_json, '$.level') AS INTEGER) AS profile_level,
                  CAST(json_extract(game_profile_json, '$.bestTowerFloor') AS INTEGER) AS profile_tower,
                  CAST(json_extract(game_profile_json, '$.bestMatchScore') AS INTEGER) AS profile_match
           FROM user_presence WHERE user_id = ?`
        )
        .get(targetUserId) as Record<string, unknown> | undefined;

      const snapshotRows = db
        .prepare(
          `SELECT id, module_key, screen_label, activity_state, trigger_reason,
                  viewport_width, viewport_height, captured_at
           FROM user_screen_snapshots
           WHERE user_id = ?
           ORDER BY captured_at DESC
           LIMIT ?`
        )
        .all(targetUserId, MAX_SNAPSHOTS_PER_USER) as Array<Record<string, unknown>>;

      const eventRows = db
        .prepare(
          `SELECT id, user_id, display_name, category, event_type, module_key,
                  title, detail, duration_sec, paused_sec, created_at
           FROM user_activity_events
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 120`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const gameRunRows = db
        .prepare(
          `SELECT id, game_mode, title, subject_filter, victory, score, total_items,
                  accuracy, max_combo, floors_cleared, stars_earned, active_sec, paused_sec,
                  coins_earned, xp_earned, completed_at
           FROM user_game_runs
           WHERE user_id = ?
           ORDER BY completed_at DESC
           LIMIT 50`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      // Compute answered/paused/alert counts inside SQLite; never pull
      // integrity_json/attempts_json (the largest columns) into JS.
      const examRows = db
        .prepare(
          `SELECT id, mode, title, subject_filter, status, score, total_questions,
                  accuracy, elapsed_sec, avg_time_per_question_sec, is_paused,
                  started_at, updated_at, completed_at,
                  COALESCE((SELECT COUNT(*) FROM json_each(CASE WHEN json_valid(attempts_json) THEN attempts_json ELSE '{}' END)
                            WHERE json_extract(value, '$.selectedIndex') IS NOT NULL), 0)
                    AS answered_count,
                  MIN(MAX(COALESCE(
                    CAST(json_extract(integrity_json, '$.__pausedDurationSec') AS INTEGER),
                    CAST(json_extract(integrity_json, '$.pausedDurationSec') AS INTEGER),
                    0), 0), 864000) AS paused_duration_sec,
                  MAX(
                    COALESCE(CAST(json_extract(integrity_json, '$.totalViolations') AS INTEGER), 0),
                    COALESCE(json_array_length(integrity_json, '$.evidenceLog'), 0),
                    COALESCE(json_array_length(integrity_json, '$.events'), 0)
                  ) AS integrity_alert_count,
                  CAST(json_extract(integrity_json, '$.totalViolations') AS INTEGER)
                    AS total_violations
           FROM secure_exam_sessions
           WHERE owner_user_id = ?
           ORDER BY updated_at DESC
           LIMIT 40`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const examSessions = examRows.map((row) => ({
        id: String(row.id),
        mode: String(row.mode),
        title: String(row.title),
        subjectFilter: String(row.subject_filter),
        status: String(row.status),
        score: Number(row.score || 0),
        totalQuestions: Number(row.total_questions || 0),
        answeredCount: Number(row.answered_count || 0),
        accuracy: Number(row.accuracy || 0),
        elapsedSec: Number(row.elapsed_sec || 0),
        pausedDurationSec: clampNonNegativeInt(row.paused_duration_sec, 864_000),
        avgTimePerQuestionSec: Number(row.avg_time_per_question_sec || 0),
        isPaused: Boolean(row.is_paused),
        startedAt: String(row.started_at),
        updatedAt: String(row.updated_at),
        completedAt: row.completed_at ? String(row.completed_at) : null,
        integritySummary:
          row.total_violations === null || row.total_violations === undefined
            ? null
            : { totalViolations: Number(row.total_violations) },
        integrityAlertCount: Number(row.integrity_alert_count || 0),
      }));

      const ledgerRows = db
        .prepare(
          `SELECT id, user_id, display_name, direction, source_type, source_label,
                  delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
           FROM user_coin_ledger
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 120`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      const { coinLedger, coinSummary } = mapLedgerRowsAndSummary(ledgerRows);
      const parsedPresenceProfile = presenceRow
        ? {
            coins: Number(presenceRow.profile_coins || 0),
            level: Number(presenceRow.profile_level || 1),
            bestTowerFloor: Number(presenceRow.profile_tower || 0),
            bestMatchScore: Number(presenceRow.profile_match || 0),
          }
        : null;
      const coinAnomaly = detectUserCoinAnomaly(targetUserId, parsedPresenceProfile);
      const adjustmentRows = db
        .prepare(
          `SELECT *
           FROM user_coin_adjustments
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 20`
        )
        .all(targetUserId) as Array<Record<string, unknown>>;

      return res.json({
        generatedAt: new Date().toISOString(),
        userId: targetUserId,
        presence: presenceRow
          ? {
              userId: String(presenceRow.user_id),
              displayName: String(presenceRow.display_name || targetUserId),
              email: String(presenceRow.email || ''),
              role: String(presenceRow.role || 'STUDENT'),
              currentModule: String(presenceRow.current_module || 'dashboard'),
              currentLabel: String(presenceRow.current_label || ''),
              activityState: String(presenceRow.activity_state || 'ACTIVE'),
              totalActiveSec: Number(presenceRow.total_active_sec || 0),
              totalPausedSec: Number(presenceRow.total_paused_sec || 0),
              totalGameRuns: Number(presenceRow.total_game_runs || 0),
              totalPauseEvents: Number(presenceRow.total_pause_events || 0),
              gameProfile: parsedPresenceProfile,
              snapshotStatus: safeJsonParse(presenceRow.snapshot_status_json, null),
              lastSeenAt: String(presenceRow.last_seen_at),
              updatedAt: String(presenceRow.updated_at),
            }
          : null,
        snapshots: snapshotRows.map((s) => ({
          id: String(s.id),
          moduleKey: String(s.module_key || ''),
          screenLabel: String(s.screen_label || ''),
          activityState: String(s.activity_state || 'ACTIVE'),
          triggerReason: String(s.trigger_reason || 'periodic'),
          viewportWidth: Number(s.viewport_width || 0),
          viewportHeight: Number(s.viewport_height || 0),
          imageDataUrl: snapshotImageUrl(s.id),
          capturedAt: String(s.captured_at),
        })),
        events: eventRows.map((r) => ({
          id: String(r.id),
          userId: String(r.user_id),
          displayName: String(r.display_name || targetUserId),
          category: String(r.category),
          eventType: String(r.event_type),
          moduleKey: String(r.module_key || ''),
          title: String(r.title),
          detail: String(r.detail || ''),
          durationSec: Number(r.duration_sec || 0),
          pausedSec: Number(r.paused_sec || 0),
          meta: null,
          createdAt: String(r.created_at),
        })),
        gameRuns: gameRunRows.map((g) => ({
          id: String(g.id),
          gameMode: String(g.game_mode),
          title: String(g.title),
          subjectFilter: String(g.subject_filter),
          victory: Boolean(g.victory),
          score: Number(g.score || 0),
          totalItems: Number(g.total_items || 0),
          accuracy: Number(g.accuracy || 0),
          maxCombo: Number(g.max_combo || 0),
          floorsCleared: Number(g.floors_cleared || 0),
          starsEarned: Number(g.stars_earned || 0),
          activeSec: Number(g.active_sec || 0),
          pausedSec: Number(g.paused_sec || 0),
          coinsEarned: Number(g.coins_earned || 0),
          xpEarned: Number(g.xp_earned || 0),
          meta: null,
          completedAt: String(g.completed_at),
        })),
        examSessions,
        coinSummary,
        coinLedger,
        coinAnomaly,
        coinAdjustments: adjustmentRows.map(mapAdjustmentRow),
      });
    }
  );

  // 7. Admin Reset / Reconcile Abnormal Coins for a Target User
  router.post(
    '/admin/activity/user/:userId/reset-coins',
    requireVerifiedUser,
    requireAdminRole, requirePerm('canManageGovernance'),
    requireCsrfHeader,
    (req: ActivityRequest, res) => {
      const admin = req.verifiedPrincipal!;
      const targetUserId = sanitizeText(String(req.params.userId || ''), 128);
      if (!targetUserId) {
        return res.status(400).json({ error: 'target userId is required' });
      }

      const rawMode = String(req.body?.mode || 'RECALCULATE_LEGIT').toUpperCase();
      if (!VALID_RESET_MODES.has(rawMode)) {
        return res.status(400).json({ error: 'Invalid reset mode' });
      }

      const presenceRow = db
        .prepare(
          `SELECT user_id, display_name, email, role, current_module, current_label,
                  activity_state, total_active_sec, total_paused_sec, total_game_runs,
                  total_pause_events, last_seen_at, updated_at,
                  CAST(json_extract(game_profile_json, '$.coins') AS INTEGER) AS profile_coins,
                  CAST(json_extract(game_profile_json, '$.level') AS INTEGER) AS profile_level,
                  CAST(json_extract(game_profile_json, '$.bestTowerFloor') AS INTEGER) AS profile_tower,
                  CAST(json_extract(game_profile_json, '$.bestMatchScore') AS INTEGER) AS profile_match
           FROM user_presence WHERE user_id = ?`
        )
        .get(targetUserId) as Record<string, unknown> | undefined;
      const existingProfile = safeJsonParse<Record<string, unknown> | null>(
        presenceRow?.game_profile_json,
        null
      );
      const anomaly = detectUserCoinAnomaly(targetUserId, existingProfile);

      let targetCoins = anomaly.estimatedLegitCoins;
      if (rawMode === 'RESET_TO_BASE') {
        targetCoins = BASE_STARTING_COINS;
      } else if (rawMode === 'CUSTOM_SET') {
        const parsedCustom = Number(req.body?.customCoins);
        if (!Number.isFinite(parsedCustom) || parsedCustom < 0 || parsedCustom > 50_000) {
          return res.status(400).json({ error: 'customCoins must be between 0 and 50000' });
        }
        targetCoins = Math.round(parsedCustom);
      }

      const previousCoins = anomaly.reportedCoins;
      const deltaCoins = targetCoins - previousCoins;
      const lockChestsToday = req.body?.lockChestsToday !== false;
      const defaultReason =
        rawMode === 'RECALCULATE_LEGIT'
          ? 'ปรับยอดเหรียญกลับตามสถิติการเล่นจริง (ตัดเหรียญผิดปกติจากการเปิดหีบเกินโควตา)'
          : rawMode === 'RESET_TO_BASE'
          ? 'รีเซ็ตเหรียญเกมกลับเป็นค่าเริ่มต้น 90 เหรียญ'
          : `ผู้ดูแลระบบปรับยอดเหรียญเป็น ${targetCoins} เหรียญ`;
      const reason = sanitizeText(String(req.body?.reason || '').trim() || defaultReason, 240);
      const nowIso = new Date().toISOString();
      const adjId = `adj_${crypto.randomUUID()}`;

      // Supersede older pending adjustments for this user so only the latest command applies
      db.prepare(
        `UPDATE user_coin_adjustments
         SET status = 'SUPERSEDED'
         WHERE user_id = ? AND status = 'PENDING'`
      ).run(targetUserId);

      db.prepare(
        `INSERT INTO user_coin_adjustments (
          id, user_id, admin_user_id, admin_display_name, mode,
          previous_coins, target_coins, delta_coins, lock_chests_today,
          reason, anomaly_flags_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
      ).run(
        adjId,
        targetUserId,
        admin.id,
        sanitizeText(admin.displayName || admin.email || 'Admin', 120),
        rawMode,
        previousCoins,
        targetCoins,
        deltaCoins,
        lockChestsToday ? 1 : 0,
        reason,
        anomaly.reasons.length > 0 ? JSON.stringify(anomaly.reasons) : null,
        nowIso
      );

      // Update user_presence game_profile_json immediately so Admin Monitor reflects new balance
      if (presenceRow) {
        const nextProfile = {
          ...(existingProfile ?? {}),
          coins: targetCoins,
        };
        db.prepare(
          `UPDATE user_presence
           SET game_profile_json = ?, updated_at = ?
           WHERE user_id = ?`
        ).run(JSON.stringify(nextProfile), nowIso, targetUserId);
      }

      // Wallet follows the admin target immediately (single source of truth)
      const walletSet = setServerWalletCoinsForAdmin(db, targetUserId, targetCoins);

      // Append immutable coin ledger audit row
      const targetDisplayName = presenceRow
        ? String(presenceRow.display_name || targetUserId)
        : targetUserId;
      insertCoinLedgerEntry(
        {
          id: targetUserId,
          displayName: targetDisplayName,
          email: presenceRow ? String(presenceRow.email || '') : '',
          role: 'STUDENT',
          status: 'ACTIVE',
          authSource: 'sqlite_session',
        },
        {
          sourceType: 'admin_reset',
          sourceLabel: `ผู้ดูแลระบบรีเซ็ต/ปรับยอดเหรียญ (${rawMode === 'RECALCULATE_LEGIT' ? 'คำนวณตามการเล่นจริง' : rawMode === 'RESET_TO_BASE' ? 'รีเซ็ตค่าเริ่มต้น' : 'กำหนดยอดเอง'})`,
          deltaCoins: walletSet.deltaFromWallet,
          deltaXp: 0,
          balanceAfter: targetCoins,
          detail: `${reason} · โดย ${admin.displayName || admin.email} · ยอดโปรไฟล์เดิม ${previousCoins} เหรียญ`,
          breakdown: [
            { label: 'ส่วนต่างที่ปรับปรุงในกระเป๋าเซิร์ฟเวอร์', coins: walletSet.deltaFromWallet },
          ],
        }
      );

      // Record in user_activity_events and server audit_logs
      db.prepare(
        `INSERT INTO user_activity_events (
          id, user_id, display_name, category, event_type, module_key,
          title, detail, duration_sec, paused_sec, meta_json, created_at
        ) VALUES (?, ?, ?, 'SYSTEM', 'ADMIN_COIN_RESET', 'game_arena', ?, ?, 0, 0, ?, ?)`
      ).run(
        `evt_${crypto.randomUUID()}`,
        targetUserId,
        targetDisplayName,
        `รีเซ็ตยอดเหรียญจาก ${previousCoins} → ${targetCoins} เหรียญ`,
        `${reason} (โดย ${admin.displayName || admin.email})`,
        JSON.stringify({ adjustmentId: adjId, mode: rawMode, previousCoins, targetCoins, deltaCoins }),
        nowIso
      );

      try {
        db.prepare(
          `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
           VALUES (?, ?, ?, ?, 'ADMIN_COIN_RESET', ?, 'SUCCESS', ?, ?)`
        ).run(
          `aud_${crypto.randomUUID()}`,
          nowIso,
          admin.id,
          admin.role,
          targetUserId,
          String(req.ip || 'unknown').slice(0, 64),
          `mode=${rawMode} ${previousCoins}->${targetCoins} (${deltaCoins}) reason=${reason}`
        );
      } catch {
        // ignore audit write failure
      }

      const createdRow = db
        .prepare('SELECT * FROM user_coin_adjustments WHERE id = ?')
        .get(adjId) as Record<string, unknown>;

      return res.json({
        ok: true,
        adjustment: mapAdjustmentRow(createdRow),
        previousCoins,
        targetCoins,
        deltaCoins,
      });
    }
  );

  return router;
}
