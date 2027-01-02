import { domToJpeg } from 'modern-screenshot';
import { getSessionToken } from './sessionToken';
import { isBackgroundCoolingDown, isForegroundBusy, markBackgroundCooldown } from './backgroundTrafficPolicy';
import type { SnapshotClientStatus } from './snapshotFreshness';
export type { SnapshotClientStatus } from './snapshotFreshness';

export type ActivityCategory =
  | 'NAV'
  | 'EXAM'
  | 'GAME'
  | 'PAUSE'
  | 'INTEGRITY'
  | 'AUTH'
  | 'SYSTEM';

export type ActivityLiveState = 'ACTIVE' | 'PAUSED' | 'IN_EXAM' | 'IN_GAME' | 'IDLE';

export type GameModeKey =
  | 'boss_battle'
  | 'tower_climb'
  | 'match_blitz'
  | 'speed_blitz'
  | 'bomb_defusal'
  | 'castle_defense'
  | 'maze_escape'
  | 'airship_race'
  | 'alchemy_forge'
  | 'treasure_island'
  | 'starlight_shield'
  | 'chrono_express'
  | 'deep_sea_reef'
  | 'volcano_escape'
  | 'cloud_glider';

export type CoinLedgerSourceType =
  | 'boss_battle'
  | 'tower_climb'
  | 'match_blitz'
  | 'speed_blitz'
  | 'bomb_defusal'
  | 'castle_defense'
  | 'maze_escape'
  | 'airship_race'
  | 'alchemy_forge'
  | 'treasure_island'
  | 'starlight_shield'
  | 'chrono_express'
  | 'deep_sea_reef'
  | 'volcano_escape'
  | 'cloud_glider'
  | 'quest_claim'
  | 'game_goal_bonus'
  | 'math_foundation_bonus'
  | 'english_foundation_bonus'
  | 'science_foundation_bonus'
  | 'treasure_chest'
  | 'pet_feed'
  | 'shop_accessory'
  | 'shop_powerup'
  | 'evo_bonus'
  | 'system_reward'
  | 'admin_reset';

export type CoinResetMode = 'RECALCULATE_LEGIT' | 'RESET_TO_BASE' | 'CUSTOM_SET';

export interface CoinBreakdownItem {
  label: string;
  coins: number;
}

export interface CoinAnomalyReport {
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

export interface CoinAdjustmentRecord {
  id: string;
  userId: string;
  adminUserId: string;
  adminDisplayName: string;
  mode: string;
  previousCoins: number;
  targetCoins: number;
  deltaCoins: number;
  lockChestsToday: boolean;
  reason: string;
  anomalyFlags: string[] | null;
  status: string;
  createdAt: string;
  appliedAt: string | null;
}

export interface CoinLedgerRecord {
  id: string;
  userId: string;
  displayName: string;
  direction: 'EARN' | 'SPEND';
  sourceType: string;
  sourceLabel: string;
  deltaCoins: number;
  deltaXp: number;
  balanceAfter: number;
  detail: string;
  breakdown: CoinBreakdownItem[] | null;
  capNoticeTh?: string | null;
  relatedRunId: string | null;
  createdAt: string;
}

export interface CoinLedgerSummary {
  totalEarned: number;
  totalSpent: number;
  netCoins: number;
  transactionCount: number;
  earnedBySource: Record<string, number>;
}

export interface WalletBalanceDto {
  coins: number;
  xp: number;
  updatedAt?: string;
}

export interface MyGameLedgerResponse {
  generatedAt: string;
  userId: string;
  wallet?: WalletBalanceDto;
  coinSummary: CoinLedgerSummary;
  coinLedger: CoinLedgerRecord[];
  gameRuns: UserGameRunRecord[];
  events: UserActivityEventRecord[];
  pendingCoinAdjustment?: CoinAdjustmentRecord | null;
}

export interface ArenaLeaderboardEntry {
  rank: number;
  displayName: string;
  isMe: boolean;
  totalRuns: number;
  totalVictories: number;
  totalGameCoins: number;
  totalXp: number;
  bestScore: number;
  bestCombo: number;
  avgAccuracy: number;
  bestCastleWave: number;
  bestMazeFloor?: number;
  favoriteMode: string;
}

export interface ArenaLeaderboardResponse {
  generatedAt: string;
  modeFilter: string;
  totalPlayers: number;
  entries: ArenaLeaderboardEntry[];
  myRank: ArenaLeaderboardEntry | null;
}

export interface UserScreenSnapshotRecord {
  id: string;
  moduleKey: string;
  screenLabel: string;
  activityState: string;
  triggerReason: string;
  viewportWidth: number;
  viewportHeight: number;
  imageDataUrl: string;
  capturedAt: string;
}

export interface UserActivityEventRecord {
  id: string;
  userId: string;
  displayName: string;
  category: string;
  eventType: string;
  moduleKey: string;
  title: string;
  detail: string;
  durationSec: number;
  pausedSec: number;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface UserGameRunRecord {
  id: string;
  gameMode: string;
  title: string;
  subjectFilter: string;
  victory: boolean;
  score: number;
  totalItems: number;
  accuracy: number;
  maxCombo: number;
  floorsCleared: number;
  starsEarned: number;
  activeSec: number;
  pausedSec: number;
  coinsEarned: number;
  xpEarned: number;
  meta: Record<string, unknown> | null;
  completedAt: string;
}

export interface AdminExamSessionRecord {
  id: string;
  mode: string;
  title: string;
  subjectFilter: string;
  status: string;
  score: number;
  totalQuestions: number;
  answeredCount: number;
  accuracy: number;
  elapsedSec: number;
  pausedDurationSec: number;
  avgTimePerQuestionSec: number;
  isPaused: boolean;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  integritySummary: Record<string, unknown> | null;
  integrityAlertCount: number;
}

export interface AdminUserActivitySummary {
  userId: string;
  displayName: string;
  email: string;
  role: string;
  liveStatus: 'ONLINE' | 'PAUSED' | 'IN_EXAM' | 'IN_GAME' | 'OFFLINE';
  activityState: string;
  currentModule: string;
  currentLabel: string;
  lastSeenAt: string | null;
  totalActiveSec: number;
  totalPausedSec: number;
  totalPauseEvents: number;
  totalExams: number;
  completedExams: number;
  inProgressExams: number;
  totalGameRuns: number;
  totalEvents: number;
  integrityAlerts: number;
  gameProfile: Record<string, unknown> | null;
  coinAnomaly?: CoinAnomalyReport;
  pendingCoinResetCount?: number;
  snapshotStatus?: SnapshotClientStatus | null;
  lastEventAt?: string | null;
  latestSnapshot: UserScreenSnapshotRecord | null;
}

export interface AdminActivityOverviewResponse {
  generatedAt: string;
  users: AdminUserActivitySummary[];
  recentEvents: UserActivityEventRecord[];
}

export interface AdminUserActivityDetailResponse {
  generatedAt: string;
  userId: string;
  presence: {
    userId: string;
    displayName: string;
    email: string;
    role: string;
    currentModule: string;
    currentLabel: string;
    activityState: string;
    totalActiveSec: number;
    totalPausedSec: number;
    totalGameRuns: number;
    totalPauseEvents: number;
    gameProfile: Record<string, unknown> | null;
    snapshotStatus?: SnapshotClientStatus | null;
    lastSeenAt: string;
    updatedAt: string;
  } | null;
  snapshots: UserScreenSnapshotRecord[];
  events: UserActivityEventRecord[];
  gameRuns: UserGameRunRecord[];
  examSessions: AdminExamSessionRecord[];
  coinSummary?: CoinLedgerSummary;
  coinLedger?: CoinLedgerRecord[];
  coinAnomaly?: CoinAnomalyReport;
  coinAdjustments?: CoinAdjustmentRecord[];
}

// ~142 KB binary cap: 840px-wide JPEG q0.62 snapshot. Headings and main
// text stay readable for the admin live view while each upload is about
// a quarter smaller than the previous 1024px q0.70 cap.
const MAX_UPLOAD_DATA_URL_CHARS = 190_000;
const CAPTURE_TIMEOUT_MS = 20_000;
let isCapturingSnapshot = false;
let lastSnapshotUploadedAtMs = 0;
let lastSnapshotAttemptAtMs = 0;
let snapshotConsecutiveFailures = 0;
let lastSnapshotStatus: SnapshotClientStatus | null = null;
let lastSnapshotFingerprint = '';

function recordSnapshotStatus(state: SnapshotClientStatus['state'], reason: string): void {
  lastSnapshotStatus = {
    state,
    reason,
    at: new Date().toISOString(),
    consecutiveFailures: snapshotConsecutiveFailures,
    lastSuccessAt: lastSnapshotUploadedAtMs ? new Date(lastSnapshotUploadedAtMs).toISOString() : null,
  };
}

export function markSnapshotSkipped(reason: string): void {
  recordSnapshotStatus('skipped', reason);
}

export function getSnapshotClientStatus(): SnapshotClientStatus | null {
  return lastSnapshotStatus;
}

export function getSnapshotTiming(): { lastSuccessAtMs: number; lastAttemptAtMs: number; consecutiveFailures: number } {
  return {
    lastSuccessAtMs: lastSnapshotUploadedAtMs,
    lastAttemptAtMs: lastSnapshotAttemptAtMs,
    consecutiveFailures: snapshotConsecutiveFailures,
  };
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  const token = getSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function activityFetch<T>(url: string, init: RequestInit): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    if (res.status === 429) {
      markBackgroundCooldown(Number(res.headers.get('Retry-After')) || null);
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      typeof (errBody as { error?: unknown }).error === 'string'
        ? (errBody as { error: string }).error
        : `HTTP ${res.status}`
    );
  }
  return (await res.json()) as T;
}

let heartbeatInFlight = false;
let lastHeartbeatAtMs = 0;

export async function sendActivityHeartbeat(payload: {
  currentModule: string;
  currentLabel: string;
  activityState: ActivityLiveState;
  deltaActiveSec: number;
  deltaPausedSec: number;
  gameProfile?: Record<string, unknown> | null;
}): Promise<void> {
  const nowMs = Date.now();
  if (heartbeatInFlight) return;
  if (payload.activityState !== 'PAUSED') {
    if (nowMs - lastHeartbeatAtMs < 20_000) return;
    if (isForegroundBusy(nowMs) || isBackgroundCoolingDown(nowMs)) return;
  }
  heartbeatInFlight = true;
  lastHeartbeatAtMs = nowMs;
  try {
    await activityFetch('/api/activity/heartbeat', {
      method: 'POST',
      body: JSON.stringify({ ...payload, snapshotStatus: lastSnapshotStatus }),
    });
  } catch {
    // Non-blocking background telemetry
  } finally {
    heartbeatInFlight = false;
  }
}

export async function logUserActivityEvent(payload: {
  category: ActivityCategory;
  eventType: string;
  moduleKey?: string;
  screenLabel?: string;
  activityState?: ActivityLiveState;
  title: string;
  detail?: string;
  durationSec?: number;
  pausedSec?: number;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    await activityFetch('/api/activity/event', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    // Never interrupt student workflow if offline
  }
}

export interface CoinGrantResult {
  ok: boolean;
  grantedCoins?: number;
  grantedXp?: number;
  capNoticeTh?: string | null;
  breakdown?: CoinBreakdownItem[];
  wallet?: WalletBalanceDto;
}

/** Broadcast the authoritative wallet balance to TopBar/Dashboard/Arena. */
export function publishWalletUpdate(detail: {
  wallet?: WalletBalanceDto | null;
  grantedCoins?: number;
  grantedXp?: number;
  capNoticeTh?: string | null;
  breakdown?: CoinBreakdownItem[];
  kind?: string;
}): void {
  if (typeof window === 'undefined' || !detail.wallet) return;
  window.dispatchEvent(new CustomEvent('smart-m1:wallet-updated', { detail }));
}

function newIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${rand}`;
}

export async function logUserGameRun(payload: {
  gameMode: GameModeKey;
  title: string;
  subjectFilter?: string;
  victory: boolean;
  score: number;
  totalItems: number;
  accuracy: number;
  maxCombo: number;
  floorsCleared?: number;
  starsEarned?: number;
  activeSec: number;
  pausedSec?: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown?: CoinBreakdownItem[];
  balanceAfter?: number;
  meta?: Record<string, unknown>;
  gameProfile?: Record<string, unknown> | null;
}): Promise<CoinGrantResult | null> {
  try {
    const res = await activityFetch<CoinGrantResult>('/api/activity/game-run', {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey: newIdempotencyKey('run') }),
    });
    publishWalletUpdate({ ...res, kind: 'game-run' });
    return res;
  } catch {
    // Never interrupt gameplay if offline; load-time wallet sync reconciles.
    return null;
  }
}

export async function logUserCoinLedger(payload: {
  sourceType: CoinLedgerSourceType;
  sourceLabel: string;
  deltaCoins: number;
  deltaXp?: number;
  balanceAfter: number;
  detail?: string;
  breakdown?: CoinBreakdownItem[];
  relatedRunId?: string;
  gameProfile?: Record<string, unknown> | null;
}): Promise<CoinGrantResult | null> {
  try {
    const res = await activityFetch<CoinGrantResult>('/api/activity/coin-ledger', {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey: newIdempotencyKey('coin') }),
    });
    publishWalletUpdate({ ...res, kind: 'coin-ledger' });
    return res;
  } catch {
    // Non-blocking background sync; load-time wallet sync reconciles.
    return null;
  }
}

export async function fetchMyGameLedger(): Promise<MyGameLedgerResponse> {
  return activityFetch<MyGameLedgerResponse>('/api/activity/my-ledger', {
    method: 'GET',
  });
}

export async function fetchArenaLeaderboard(
  mode: 'all' | GameModeKey = 'all'
): Promise<ArenaLeaderboardResponse> {
  const qs = mode && mode !== 'all' ? `?mode=${encodeURIComponent(mode)}` : '';
  return activityFetch<ArenaLeaderboardResponse>(`/api/activity/leaderboard${qs}`, {
    method: 'GET',
  });
}

function hasVisiblePasswordInput(): boolean {
  if (typeof document === 'undefined') return false;
  const inputs = document.querySelectorAll('input[type="password"]');
  for (const el of Array.from(inputs)) {
    const htmlEl = el as HTMLElement;
    if (htmlEl.offsetParent !== null) return true;
  }
  return false;
}

async function shrinkJpegDataUrl(dataUrl: string, targetMaxWidth: number, quality: number): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, targetMaxWidth / Math.max(img.width, 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function captureAndUploadScreenSnapshot(params: {
  moduleKey: string;
  screenLabel: string;
  activityState: ActivityLiveState;
  triggerReason: string;
  force?: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (document.visibilityState !== 'visible') {
    recordSnapshotStatus('skipped', 'tab_hidden');
    return false;
  }
  if (isCapturingSnapshot) {
    recordSnapshotStatus('skipped', 'busy');
    return false;
  }
  // Never capture screens containing active password / PIN entry fields
  if (hasVisiblePasswordInput()) {
    recordSnapshotStatus('skipped', 'password_field');
    return false;
  }

  const nowMs = Date.now();
  if (nowMs - lastSnapshotUploadedAtMs < 45_000 || isForegroundBusy(nowMs) || isBackgroundCoolingDown(nowMs)) {
    recordSnapshotStatus('skipped', 'throttled');
    return false;
  }

  isCapturingSnapshot = true;
  lastSnapshotAttemptAtMs = nowMs;
  try {
    const targetNode = document.getElementById('root') || document.body;
    const vw = Math.max(320, Math.min(2560, window.innerWidth || 1280));
    const vh = Math.max(320, Math.min(1440, window.innerHeight || 720));
    // Target ~840px-wide image: headings and main text stay readable while
    // each upload/download is smaller than the previous 1024px capture.
    const targetWidth = Math.min(840, vw * 2);
    const scale = targetWidth / vw;

    let dataUrl = await Promise.race([
      domToJpeg(targetNode, {
      quality: 0.62,
      scale,
      width: vw,
      height: vh,
      backgroundColor: '#f8fafc',
      font: false,
      fetch: {
        requestInit: { mode: 'cors', credentials: 'same-origin' },
      },
      filter: (node) => {
        if (!(node instanceof Element)) return true;
        if (node.getAttribute('data-snapshot-ignore') === 'true') return false;
        if (node.tagName === 'INPUT' && (node as HTMLInputElement).type === 'password') {
          return false;
        }
        return true;
      },
      }),
      new Promise<never>((_resolve, reject) => {
        window.setTimeout(() => reject(new Error('capture_timeout')), CAPTURE_TIMEOUT_MS);
      }),
    ]);

    // Only step down further if the JPEG is unusually large (photo-heavy
    // screens); keep each step as sharp as possible.
    if (dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      dataUrl = await shrinkJpegDataUrl(dataUrl, 720, 0.55);
    }
    if (dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      dataUrl = await shrinkJpegDataUrl(dataUrl, 640, 0.48);
    }
    if (dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      dataUrl = await shrinkJpegDataUrl(dataUrl, 560, 0.42);
    }
    if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > MAX_UPLOAD_DATA_URL_CHARS) {
      snapshotConsecutiveFailures += 1;
      recordSnapshotStatus('failed', 'too_large');
      return false;
    }

    // Skip byte-identical/near-identical periodic captures. Sampling the
    // base64 at fixed strides is cheap and catches an unchanged screen
    // without hashing the whole image on a child's device.
    const fingerprint = `${params.moduleKey}:${dataUrl.length}:${
      [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => dataUrl.slice(Math.floor(dataUrl.length * f), Math.floor(dataUrl.length * f) + 64)).join('|')
    }`;
    if (!params.force && fingerprint === lastSnapshotFingerprint) {
      recordSnapshotStatus('skipped', 'unchanged');
      return true;
    }

    try {
      await activityFetch('/api/activity/snapshot', {
      method: 'POST',
      body: JSON.stringify({
        moduleKey: params.moduleKey,
        screenLabel: params.screenLabel,
        activityState: params.activityState,
        triggerReason: params.triggerReason,
        viewportWidth: vw,
        viewportHeight: vh,
        imageDataUrl: dataUrl,
      }),
      });
    } catch (err) {
      snapshotConsecutiveFailures += 1;
      recordSnapshotStatus('failed', 'upload_failed');
      throw err;
    }
    lastSnapshotUploadedAtMs = Date.now();
    lastSnapshotFingerprint = fingerprint;
    snapshotConsecutiveFailures = 0;
    recordSnapshotStatus('ok', 'uploaded');
    return true;
  } catch (err) {
    // upload_failed/too_large already recorded above; anything else here is capture-side.
    if (lastSnapshotStatus?.state !== 'failed' || lastSnapshotStatus.at < new Date(lastSnapshotAttemptAtMs).toISOString()) {
      snapshotConsecutiveFailures += 1;
      recordSnapshotStatus(
        'failed',
        err instanceof Error && err.message === 'capture_timeout' ? 'capture_timeout' : 'capture_failed',
      );
    }
    return false;
  } finally {
    isCapturingSnapshot = false;
  }
}

// The Executive panel and the Activity panel both request the overview
// when Admin Center opens; share one in-flight/recent response instead
// of hitting the heaviest admin endpoint twice at once.
let overviewCache: { at: number; promise: Promise<AdminActivityOverviewResponse> } | null = null;

export async function adminFetchActivityOverview(): Promise<AdminActivityOverviewResponse> {
  const now = Date.now();
  if (overviewCache && now - overviewCache.at < 30_000) {
    return overviewCache.promise;
  }
  const promise = activityFetch<AdminActivityOverviewResponse>('/api/admin/activity/overview', {
    method: 'GET',
  });
  overviewCache = { at: now, promise };
  promise.catch(() => {
    if (overviewCache?.promise === promise) overviewCache = null;
  });
  return promise;
}

export async function adminFetchUserActivityDetail(
  userId: string
): Promise<AdminUserActivityDetailResponse> {
  return activityFetch<AdminUserActivityDetailResponse>(
    `/api/admin/activity/user/${encodeURIComponent(userId)}`,
    { method: 'GET' }
  );
}

export async function adminResetUserCoins(
  userId: string,
  payload: {
    mode: CoinResetMode;
    customCoins?: number;
    reason?: string;
    lockChestsToday?: boolean;
  }
): Promise<{
  ok: boolean;
  adjustment: CoinAdjustmentRecord;
  previousCoins: number;
  targetCoins: number;
  deltaCoins: number;
}> {
  return activityFetch(`/api/admin/activity/user/${encodeURIComponent(userId)}/reset-coins`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function ackPendingCoinAdjustment(adjustmentId: string): Promise<void> {
  try {
    await activityFetch('/api/activity/ack-coin-adjustment', {
      method: 'POST',
      body: JSON.stringify({ adjustmentId }),
    });
  } catch {
    // non-fatal; will retry on next sync
  }
}

// Snapshot images live behind Bearer auth, which an <img> tag cannot
// send. Fetch them with the session token and hand back an object URL,
// cached per snapshot URL so the 15-second admin poll never re-downloads.
const snapshotObjectUrlCache = new Map<string, Promise<string>>();
export function fetchSnapshotObjectUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return Promise.resolve(url);
  let cached = snapshotObjectUrlCache.get(url);
  if (!cached) {
    cached = (async () => {
      const token = getSessionToken();
      const res = await fetch(url, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return URL.createObjectURL(await res.blob());
    })();
    cached.catch(() => snapshotObjectUrlCache.delete(url));
    snapshotObjectUrlCache.set(url, cached);
  }
  return cached;
}

export interface BandwidthDayCounters {
  snapshotUploadCount: number; snapshotUploadBytes: number;
  snapshotDownloadCount: number; snapshotDownloadBytes: number;
  heartbeatCount: number; heartbeatBytes: number;
  apiOtherBytesIn: number; apiOtherBytesOut: number;
  totalBytes: number;
}
export interface AdminBandwidthSummary {
  date: string; month: string; quotaBytes: number;
  today: BandwidthDayCounters;
  monthTotals: BandwidthDayCounters;
  monthPercentOfQuota: number;
  avgBytesPerDay: number;
  forecastMonthBytes: number;
  daysElapsedInMonth: number; daysInMonth: number;
  note: string;
}
export async function adminFetchBandwidth(): Promise<AdminBandwidthSummary> {
  return activityFetch<AdminBandwidthSummary>('/api/admin/bandwidth', { method: 'GET' });
}

export interface AdminQuotaItem {
  id: string; label: string; used: number | null; limit: number | null;
  unit: string; percent: number | null; remaining: number | null;
  resetLabel: string; source: string;
  sourceKind?: 'measured' | 'app_estimate' | 'unknown';
  status: 'ok' | 'warn' | 'danger' | 'unknown'; detail: string;
}
export interface AdminQuotaDashboard {
  generatedAt: string; dateKey: string;
  sourceSummary?: { measured: number; appEstimate: number; unknown: number; total: number };
  app: { version: string; revision: string; commit: string | null; uptimeSec: number; nodeEnv: string };
  groups: Array<{ id: string; title: string; note: string; items: AdminQuotaItem[] }>;
  envConfigured: Array<{ name: string; configured: boolean }>;
}
export async function adminFetchQuota(): Promise<AdminQuotaDashboard> {
  return activityFetch<AdminQuotaDashboard>('/api/admin/quota', { method: 'GET' });
}

export interface TodayFoundationSubject {
  subject: 'math' | 'science' | 'english';
  labelTh: string;
  todayUnits: number;
  todayTargetUnits: number;
  permanentUnits: number;
  totalUnits: number;
  unlocked: boolean;
}
export interface TodayStudentRow {
  uid: string;
  displayName: string;
  username: string;
  gradeLevel?: 'P4' | 'P5' | 'P6';
  daily: {
    state: 'passed' | 'attempted' | 'in_progress' | 'not_started';
    score: number | null;
    totalQuestions: number | null;
    passedAt: string | null;
    attemptsToday: number;
    streak: number;
  };
  foundation: TodayFoundationSubject[];
  p6Plan: null | { completedSteps: number; requiredSteps: number; complete: boolean; weekend: boolean; focusSubject: string; focusLabelTh: string; nearestExamLabelTh: string | null; bonusSetsToday: number; bonusNoteTh: string; steps: Array<{ key: string; titleTh: string; done: boolean; optional: boolean }> };
  foundationTodayTotal: number;
  foundationTodayTarget: number;
  foundationTargetLabelTh: string;
  foundationTargetNoteTh: string;
  foundationPermanentTotal: number;
  foundationTodayMax: number;
  presence: {
    state: 'ONLINE' | 'PAUSED' | 'OFFLINE';
    currentLabel: string;
    lastSeenAt: string | null;
    lastActivityTitle: string | null;
    lastActivityAt: string | null;
  };
  curfew: {
    startTime: string;
    endTime: string;
    exempt: boolean;
    unlockedTonight: boolean;
    disabled: boolean;
    activeNow: boolean;
  };
  activity: {
    setsCompletedToday: number;
    setsInProgress: number;
    latestScore: number | null;
    latestTotal: number | null;
    latestMode: string | null;
    latestTitle: string | null;
    latestAt: string | null;
    cancelledToday: Array<{
      title: string;
      reasonTh: string;
      at: string;
      kind: 'integrity' | 'superseded';
    }>;
    studySecToday: number;
  };
}
export interface AdminTodayDashboard {
  dateKey: string;
  generatedAt: string;
  summary: {
    studentsTotal: number;
    dailyPassed: number;
    dailyNotPassed: number;
    foundationCompleteToday: number;
    foundationCompletePermanent: number;
    onlineNow: number;
  };
  students: TodayStudentRow[];
  hiddenStudents?: TodayStudentRow[];
  hiddenCount?: number;
}
export async function adminFetchTodayDashboard(): Promise<AdminTodayDashboard> {
  return activityFetch<AdminTodayDashboard>('/api/admin/today-dashboard', { method: 'GET' });
}

export interface StudentAnalysisSubject {
  subject: string; labelTh: string; attempted: number; correct: number;
  accuracyPct: number | null; avgTimeSec: number | null;
  recentAttempted: number; recentAccuracyPct: number | null;
  wrongBookOpen: number; evidence: 'sufficient' | 'thin' | 'none';
}
export interface StudentAnalysisFocusTopic {
  subject: string; subjectLabelTh: string; topic: string;
  attempted: number; correct: number; accuracyPct: number;
  wrongBookOpen: number; repeatMistakes: number; priority: number;
  reasonTh: string; practiceTh: string;
  questionsPerDay: number; minutesPerDay: number;
}
export interface StudentAnalysisHomeworkSuggestion {
  title: string; subject: string; subjectLabelTh: string; topic: string;
  targetQuestions: number; targetMinAccuracyPct: number;
  dueInDays: number; noteTh: string;
}
export interface StudentAnalysis {
  generatedAt: string; dateKey: string;
  student: { uid: string; displayName: string; username: string; gradeLevel: string; gradeLabelTh: string };
  facts: {
    completedSets: number; countedAttempts: number;
    overallAccuracyPct: number | null; recent30dAttempts: number;
    recent30dAccuracyPct: number | null; avgTimePerQuestionSec: number | null;
    hintsUsedTotal: number; dailyRecords14d: number; dailyPassDays14d: number;
    dailyStreak: number; foundationPermanent: string; foundationToday: string;
    homeworkPending: number; homeworkOverdue: number; homeworkSubmitted: number;
    wrongBookOpen: number; wrongBookDue: number; inProgressSets: number;
    cancelledSets30d: number; integrityEvents30d: number;
    setsCompletedToday: number; studyMinutesToday: number;
  };
  readiness: { score: number | null; levelTh: string; evidenceTh: string; reasonsTh: string[]; disclaimerTh: string };
  subjects: StudentAnalysisSubject[];
  focusTopics: StudentAnalysisFocusTopic[];
  insufficientTopics: Array<{ subjectLabelTh: string; topic: string; attempted: number }>;
  dailyPlanTh: string[];
  venues: Array<{ venue: string; fit: string; reasonTh: string; keyDatesTh: string }>;
  weeklyPlanTh: string[];
  adminAdviceTh: string[];
  homeworkSuggestions: StudentAnalysisHomeworkSuggestion[];
  unknownsTh: string[];
  methodTh: string;
}
export async function adminFetchStudentAnalysis(uid: string): Promise<StudentAnalysis> {
  return activityFetch<StudentAnalysis>(`/api/admin/student-analysis/${encodeURIComponent(uid)}`, { method: 'GET' });
}
/** Assign one suggested homework to one student. Caller must confirm first. */
export async function adminAssignHomeworkFromAnalysis(
  uid: string,
  suggestion: StudentAnalysisHomeworkSuggestion
): Promise<{ ok: boolean }> {
  const dueAt = new Date(Date.now() + suggestion.dueInDays * 24 * 60 * 60 * 1000).toISOString();
  return activityFetch<{ ok: boolean }>('/api/admin/assignments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
    body: JSON.stringify({
      title: suggestion.title,
      subject: suggestion.subject,
      topic: suggestion.topic,
      targetQuestions: suggestion.targetQuestions,
      targetMinAccuracyPct: suggestion.targetMinAccuracyPct,
      rewardCoins: 40,
      maxAttemptsPerQuestion: 1,
      dueAt,
      targetStudentIds: [uid],
      targetGradeLevels: [],
      noteTh: suggestion.noteTh,
    }),
  });
}
