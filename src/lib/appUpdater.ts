/**
 * Client-side Auto-Update Version Detector & Cache-Clearing Hard Reloader.
 *
 * Guarantees:
 * 1. Anti-loop safety: persists handled admin `forceRefreshSeq` AND enforces a 90s
 *    cooldown on automatic version-check reloads so reload loops are impossible.
 * 2. Offline-pack safety: clears Service Worker / Workbox CacheStorage buckets only
 *    (student answers & encrypted Offline Pack live in localStorage/IndexedDB and are never touched).
 * 3. Zero false positives in dev: bundle asset hashing only compares when live DOM
 *    actually serves production `/assets/*` bundles.
 */

import { CLIENT_BUILD_INFO, fetchServerSystemVersion } from './appVersion';
import {
  isAttemptedUpdateStillBlocking,
  parseAttemptedUpdateRecord,
  serializeAttemptedUpdateRecord,
} from './updatePolicy';
import type { ServerForceRefreshInfo, ServerSystemVersionInfo } from './appVersion';
import type { ForceRefreshMode } from './userControlTypes';

export const HANDLED_FORCE_REFRESH_SEQ_KEY = 'smart_m1_handled_force_refresh_seq_v1';
export const LAST_AUTO_RELOAD_MS_KEY = 'smart_m1_last_auto_reload_ms_v1';
export const UPDATE_DEADLINE_STORAGE_KEY = 'smart_m1_update_deadline_v1';
export const UPDATE_ATTEMPTED_FINGERPRINT_KEY = 'smart_m1_update_attempted_fingerprint_v1';
export const AUTO_RELOAD_COOLDOWN_MS = 90_000;
export const FORCE_REFRESH_RECENT_WINDOW_MS = 12 * 60 * 60 * 1000; // 12 hours
/**
 * Legacy 15-minute deadline helpers, kept for compatibility with older
 * stored state and tests. Since 2027-01-02 updates are applied before
 * sign-in or quietly on the next navigation (see updatePolicy.ts);
 * there is no mandatory deadline modal any more.
 */
export const UPDATE_MANDATORY_DEADLINE_MS = 15 * 60 * 1000;
export const FINAL_AUTO_RELOAD_COUNTDOWN_SEC = 10;

export interface PendingAppRefreshRequest {
  source: 'admin_force' | 'auto_version' | 'sw_update';
  mode: ForceRefreshMode;
  seq?: number;
  reason: string;
  triggeredBy?: string;
  triggeredAt?: string;
  versionTag?: string;
  detectedAtMs?: number;
  deadlineAtMs?: number;
}

export interface ServerUpdateCheckResult {
  updateAvailable: boolean;
  reason: string;
  serverVersionTag: string;
  serverForceRefresh: ServerForceRefreshInfo | null;
}

function readStorageNumber(storage: Storage | undefined, key: string): number {
  if (!storage) return 0;
  try {
    const raw = storage.getItem(key);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function getHandledForceRefreshSeq(): number {
  if (typeof window === 'undefined') return 0;
  const fromLocal = readStorageNumber(window.localStorage, HANDLED_FORCE_REFRESH_SEQ_KEY);
  const fromSession = readStorageNumber(window.sessionStorage, HANDLED_FORCE_REFRESH_SEQ_KEY);
  return Math.max(fromLocal, fromSession);
}

export function markForceRefreshSeqHandled(seq: number): void {
  if (typeof window === 'undefined' || !Number.isFinite(seq) || seq <= 0) return;
  const next = Math.max(Math.floor(seq), getHandledForceRefreshSeq());
  try {
    window.localStorage.setItem(HANDLED_FORCE_REFRESH_SEQ_KEY, String(next));
  } catch {
    // Ignore storage quota errors
  }
  try {
    window.sessionStorage.setItem(HANDLED_FORCE_REFRESH_SEQ_KEY, String(next));
  } catch {
    // Ignore storage errors
  }
}

export function canAutoReloadNow(
  nowMs: number = Date.now(),
  lastReloadMsOverride?: number
): boolean {
  const lastReloadMs =
    typeof lastReloadMsOverride === 'number'
      ? lastReloadMsOverride
      : typeof window !== 'undefined'
        ? readStorageNumber(window.sessionStorage, LAST_AUTO_RELOAD_MS_KEY)
        : 0;
  if (lastReloadMs <= 0) return true;
  return nowMs - lastReloadMs >= AUTO_RELOAD_COOLDOWN_MS;
}

export function markAutoReloadTriggered(nowMs: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(LAST_AUTO_RELOAD_MS_KEY, String(Math.floor(nowMs)));
  } catch {
    // Ignore storage errors
  }
}

export function isRecentForceRefresh(
  triggeredAt: string | undefined | null,
  nowMs: number = Date.now(),
  maxAgeMs: number = FORCE_REFRESH_RECENT_WINDOW_MS
): boolean {
  if (!triggeredAt) return false;
  const ts = Date.parse(triggeredAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts >= -60_000 && nowMs - ts <= maxAgeMs;
}

export function buildUpdateFingerprint(
  req: Pick<PendingAppRefreshRequest, 'source' | 'seq' | 'versionTag'>
): string {
  if (req.source === 'admin_force' && req.seq) return `admin_${req.seq}`;
  if (req.versionTag && req.versionTag.trim()) return `ver_${req.versionTag.trim()}`;
  return `src_${req.source}`;
}

/**
 * Returns a stable deadline timestamp for the current pending update so that
 * clicking "ไว้ภายหลัง" or switching pages never resets the 15-minute limit.
 */
export function getOrCreateUpdateDeadlineMs(
  fingerprint: string,
  nowMs: number = Date.now(),
  deadlineWindowMs: number = UPDATE_MANDATORY_DEADLINE_MS
): number {
  const fallback = nowMs + deadlineWindowMs;
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.sessionStorage.getItem(UPDATE_DEADLINE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { fingerprint?: string; deadlineAtMs?: number };
      if (
        parsed.fingerprint === fingerprint &&
        typeof parsed.deadlineAtMs === 'number' &&
        Number.isFinite(parsed.deadlineAtMs)
      ) {
        return parsed.deadlineAtMs;
      }
    }
    window.sessionStorage.setItem(
      UPDATE_DEADLINE_STORAGE_KEY,
      JSON.stringify({ fingerprint, deadlineAtMs: fallback })
    );
  } catch {
    // Ignore storage quota errors
  }
  return fallback;
}

export function clearStoredUpdateDeadline(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(UPDATE_DEADLINE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getRemainingUpdateDeadlineMs(
  deadlineAtMs: number | undefined,
  nowMs: number = Date.now()
): number {
  if (typeof deadlineAtMs !== 'number' || !Number.isFinite(deadlineAtMs)) {
    return UPDATE_MANDATORY_DEADLINE_MS;
  }
  return Math.max(0, deadlineAtMs - nowMs);
}

export function isUpdateDeadlineExpired(
  deadlineAtMs: number | undefined,
  nowMs: number = Date.now()
): boolean {
  if (typeof deadlineAtMs !== 'number' || !Number.isFinite(deadlineAtMs)) return false;
  return nowMs >= deadlineAtMs;
}

export function formatRemainingDeadlineTh(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} นาที`;
}

let swUpdatePending = false;
const swUpdateListeners = new Set<() => void>();

export function notifyServiceWorkerUpdateReady(): void {
  swUpdatePending = true;
  for (const cb of swUpdateListeners) {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeServiceWorkerUpdateReady(cb: () => void): () => void {
  swUpdateListeners.add(cb);
  if (swUpdatePending) {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  }
  return () => {
    swUpdateListeners.delete(cb);
  };
}

let cachedDomBundleHashPromise: Promise<string> | null = null;

async function computeCurrentDomBundleHash(): Promise<string> {
  if (typeof document === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
    return '';
  }
  if (cachedDomBundleHashPromise) return cachedDomBundleHashPromise;

  cachedDomBundleHashPromise = (async () => {
    try {
      const refs = new Set<string>();
      const nodes = document.querySelectorAll('script[src], link[href]');
      nodes.forEach((el) => {
        const raw = el.getAttribute('src') || el.getAttribute('href') || '';
        if (!raw) return;
        try {
          const url = new URL(raw, window.location.origin);
          if (url.origin === window.location.origin && url.pathname.startsWith('/assets/')) {
            refs.add(url.pathname);
          }
        } catch {
          if (raw.startsWith('/assets/')) {
            refs.add(raw);
          }
        }
      });

      const sorted = Array.from(refs).sort();
      if (sorted.length === 0) return '';

      const bytes = new TextEncoder().encode(sorted.join('|'));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return hex.slice(0, 12);
    } catch {
      return '';
    }
  })();

  return cachedDomBundleHashPromise;
}

function parseVersionParts(version: string, revision: string): number[] | null {
  const v = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  const r = /^rev\.(\d+)$/i.exec(revision.trim());
  if (!v || !r) return null;
  return [Number(v[1]), Number(v[2]), Number(v[3]), Number(r[1])];
}

/**
 * Pure version comparator (exported for unit tests).
 *
 * The frontend is built by Cloudflare Pages while the API server on Render
 * builds its own dist, so bundle hashes / commit SHAs of the two builds can
 * differ even for the exact same release. Version + revision are therefore
 * the source of truth: when both are known and the server is not newer than
 * the client, a bundle/commit difference alone must never prompt an update
 * (it would loop forever, since refreshing can never make the two builds
 * identical). Bundle/commit comparison is only a fallback for when version
 * info is missing.
 */
export function evaluateServerVersionMismatch(params: {
  clientAppVersion: string;
  clientAppRevision: string;
  clientCommitSha: string;
  clientBundleHash: string;
  server: Pick<
    ServerSystemVersionInfo,
    'appVersion' | 'appRevision' | 'commitSha' | 'clientBundleHash' | 'versionTag'
  >;
  hasWaitingServiceWorker?: boolean;
}): { updateAvailable: boolean; reason: string } {
  const {
    clientAppVersion,
    clientAppRevision,
    clientCommitSha,
    clientBundleHash,
    server,
    hasWaitingServiceWorker,
  } = params;

  const serverParts =
    server.appVersion && server.appRevision
      ? parseVersionParts(server.appVersion, server.appRevision)
      : null;
  const clientParts =
    clientAppVersion && clientAppRevision
      ? parseVersionParts(clientAppVersion, clientAppRevision)
      : null;

  if (serverParts && clientParts) {
    let cmp = 0;
    for (let i = 0; i < serverParts.length && cmp === 0; i += 1) {
      cmp = serverParts[i] - clientParts[i];
    }
    if (cmp > 0) {
      return {
        updateAvailable: true,
        reason: `พบโปรแกรมเวอร์ชันใหม่ (${server.versionTag || `v.${server.appVersion} ${server.appRevision}`}) ระบบจะรีเฟรชเพื่อรับอัปเดตล่าสุดครับ`,
      };
    }
    // Server is the same release (or older, e.g. Render still deploying
    // while Cloudflare already serves the new frontend): never prompt from
    // bundle hash / commit SHA differences between the two builds.
    if (hasWaitingServiceWorker) {
      return {
        updateAvailable: true,
        reason: 'พร้อมอัปเดตแอปเป็นเวอร์ชันใหม่ล่าสุดแล้ว ระบบจะรีเฟรชหน้าจอให้อัตโนมัติครับ',
      };
    }
    return { updateAvailable: false, reason: '' };
  }

  if (server.appVersion && clientAppVersion && server.appVersion !== clientAppVersion) {
    return {
      updateAvailable: true,
      reason: `พบโปรแกรมเวอร์ชันใหม่ (${server.versionTag || `v.${server.appVersion}`}) ระบบจะรีเฟรชเพื่อรับอัปเดตล่าสุดครับ`,
    };
  }

  if (server.appRevision && clientAppRevision && server.appRevision !== clientAppRevision) {
    return {
      updateAvailable: true,
      reason: `พบอัปเดตระบบใหม่ (${server.versionTag || `${server.appVersion} ${server.appRevision}`}) ระบบจะรีเฟรชให้อัตโนมัติครับ`,
    };
  }

  if (server.commitSha && clientCommitSha && server.commitSha !== clientCommitSha) {
    return {
      updateAvailable: true,
      reason: 'ระบบมีการปล่อยอัปเดตเวอร์ชันใหม่ล่าสุด กรุณารีเฟรชหน้าจอเพื่อใช้งานเวอร์ชันใหม่ครับ',
    };
  }

  if (server.clientBundleHash && clientBundleHash && server.clientBundleHash !== clientBundleHash) {
    return {
      updateAvailable: true,
      reason: 'ตรวจพบไฟล์โปรแกรมรุ่นใหม่บนเซิร์ฟเวอร์ ระบบจะล้างแคชและรีเฟรชหน้าจอให้อัตโนมัติครับ',
    };
  }

  if (hasWaitingServiceWorker) {
    return {
      updateAvailable: true,
      reason: 'พร้อมอัปเดตแอปเป็นเวอร์ชันใหม่ล่าสุดแล้ว ระบบจะรีเฟรชหน้าจอให้อัตโนมัติครับ',
    };
  }

  return { updateAvailable: false, reason: '' };
}

export async function checkForServerAppUpdate(): Promise<ServerUpdateCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      updateAvailable: false,
      reason: '',
      serverVersionTag: CLIENT_BUILD_INFO.versionTag,
      serverForceRefresh: null,
    };
  }

  let hasWaitingServiceWorker = false;
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => undefined);
        if (reg.waiting) {
          hasWaitingServiceWorker = true;
        }
      }
    } catch {
      // Ignore SW check errors
    }
  }

  const server = await fetchServerSystemVersion();
  if (!server) {
    return {
      updateAvailable: hasWaitingServiceWorker,
      reason: hasWaitingServiceWorker
        ? 'พร้อมอัปเดตแอปเป็นเวอร์ชันใหม่ล่าสุดแล้ว ระบบจะรีเฟรชหน้าจอให้อัตโนมัติครับ'
        : '',
      serverVersionTag: CLIENT_BUILD_INFO.versionTag,
      serverForceRefresh: null,
    };
  }

  const clientBundleHash = await computeCurrentDomBundleHash();
  const cmp = evaluateServerVersionMismatch({
    clientAppVersion: CLIENT_BUILD_INFO.appVersion,
    clientAppRevision: CLIENT_BUILD_INFO.appRevision,
    clientCommitSha: CLIENT_BUILD_INFO.commitSha,
    clientBundleHash,
    server,
    hasWaitingServiceWorker,
  });

  return {
    updateAvailable: cmp.updateAvailable,
    reason: cmp.reason,
    serverVersionTag: server.versionTag || `v.${server.appVersion}`,
    serverForceRefresh: server.forceRefresh ?? null,
  };
}

/**
 * Anti-loop: remember which update fingerprint was already attempted in
 * this browser session. After the reload the new build normally runs
 * and no update is detected; if the same fingerprint is still offered
 * (update failed / server still serving the old shell), we stay on the
 * current version with a floating warning instead of reloading again.
 */
export function getAttemptedUpdateFingerprint(): string {
  if (typeof window === 'undefined') return '';
  try {
    const record = parseAttemptedUpdateRecord(
      window.sessionStorage.getItem(UPDATE_ATTEMPTED_FINGERPRINT_KEY)
    );
    return record?.fingerprint || '';
  } catch {
    return '';
  }
}

export function markUpdateAttempted(fingerprint: string): void {
  if (typeof window === 'undefined' || !fingerprint) return;
  try {
    // Record which build attempted the update, not just the
    // fingerprint: the version tag inside the fingerprint is the
    // same across deploys, so after a successful update the new
    // build would otherwise still look "already attempted" and the
    // page would warn that the update failed (see updatePolicy.ts).
    window.sessionStorage.setItem(
      UPDATE_ATTEMPTED_FINGERPRINT_KEY,
      serializeAttemptedUpdateRecord({
        fingerprint,
        clientBuildTime: CLIENT_BUILD_INFO.buildTime,
      })
    );
  } catch {
    // Ignore storage errors; the 90s reload cooldown still guards loops.
  }
}

export function hasAttemptedUpdate(fingerprint: string): boolean {
  if (!fingerprint || typeof window === 'undefined') return false;
  try {
    const record = parseAttemptedUpdateRecord(
      window.sessionStorage.getItem(UPDATE_ATTEMPTED_FINGERPRINT_KEY)
    );
    const blocking = isAttemptedUpdateStillBlocking({
      record,
      fingerprint,
      currentBuildTime: CLIENT_BUILD_INFO.buildTime,
    });
    if (
      !blocking &&
      record?.clientBuildTime &&
      CLIENT_BUILD_INFO.buildTime &&
      record.clientBuildTime !== CLIENT_BUILD_INFO.buildTime
    ) {
      // The recorded attempt produced this newer build; drop the
      // stale record so a genuinely newer deploy later in this
      // session is not suppressed by it.
      window.sessionStorage.removeItem(UPDATE_ATTEMPTED_FINGERPRINT_KEY);
    }
    return blocking;
  } catch {
    return false;
  }
}

type ServiceWorkerUpdater = (reloadPage?: boolean) => Promise<void>;
let serviceWorkerUpdater: ServiceWorkerUpdater | null = null;

/** main.tsx registers vite-plugin-pwa's updateSW here. */
export function registerServiceWorkerUpdater(fn: ServiceWorkerUpdater): void {
  serviceWorkerUpdater = fn;
}

/**
 * Apply a waiting service-worker update (SKIP_WAITING + reload on
 * controllerchange, handled by vite-plugin-pwa). Resolves false when
 * there is no waiting worker or it does not take over in time, so the
 * caller can fall back to a hard refresh or stay on this version.
 * The session cookie, localStorage and IndexedDB are never touched.
 */
export async function applyServiceWorkerUpdate(timeoutMs = 8_000): Promise<boolean> {
  if (!serviceWorkerUpdater) return false;
  // Only take this path when a new worker is actually waiting;
  // otherwise updateSW resolves without reloading and the caller
  // would wait forever on the updating screen.
  try {
    const reg =
      typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? await navigator.serviceWorker.getRegistration()
        : undefined;
    if (!reg?.waiting) return false;
  } catch {
    return false;
  }
  try {
    await Promise.race([
      serviceWorkerUpdater(true),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('sw-update-timeout')), timeoutMs)
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}

let hardRefreshInFlight = false;

/**
 * Clears Service Worker / Workbox caches (never touching localStorage/IndexedDB
 * exam answers or Offline Pack) and performs a clean hard page reload.
 */
export async function performHardAppRefresh(options?: {
  handledForceRefreshSeq?: number;
}): Promise<boolean> {
  if (typeof window === 'undefined' || hardRefreshInFlight) return false;
  hardRefreshInFlight = true;

  if (options?.handledForceRefreshSeq && options.handledForceRefreshSeq > 0) {
    markForceRefreshSeqHandled(options.handledForceRefreshSeq);
  }
  clearStoredUpdateDeadline();
  markAutoReloadTriggered(Date.now());

  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(
        keys.map((key) => window.caches.delete(key).catch(() => false))
      );
    }
  } catch {
    // Non-fatal
  }

  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            await reg.unregister();
          } catch {
            // Non-fatal
          }
        })
      );
    }
  } catch {
    // Non-fatal
  }

  try {
    window.location.reload();
    return true;
  } catch {
    hardRefreshInFlight = false;
    return false;
  }
}

/**
 * Apply an available update once: prefer the waiting service worker,
 * fall back to the cache-clearing hard refresh. Returns false when
 * neither could start, so the caller stays on the current version and
 * warns instead of looping. Marks the fingerprint as attempted before
 * reloading so a still-offered same update never reloads twice.
 */
export async function applyAppUpdate(options?: {
  fingerprint?: string;
  handledForceRefreshSeq?: number;
}): Promise<boolean> {
  if (options?.fingerprint) markUpdateAttempted(options.fingerprint);
  if (options?.handledForceRefreshSeq && options.handledForceRefreshSeq > 0) {
    markForceRefreshSeqHandled(options.handledForceRefreshSeq);
  }
  const viaServiceWorker = await applyServiceWorkerUpdate();
  if (viaServiceWorker) return true;
  return performHardAppRefresh({
    handledForceRefreshSeq: options?.handledForceRefreshSeq,
  });
}
