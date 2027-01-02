/**
 * Background-traffic policy (2027-01-02): heartbeat, snapshots, curfew
 * and version polls, live-control SSE and cloud sync used to fire from
 * every open window at once. The shared pages-proxy/host then answered
 * 429 and the foreground work that matters (Daily create, durable
 * sync) failed with it. Rules:
 * - Only ONE leader tab per browser runs background polls.
 * - Hidden tabs run none of them.
 * - While foreground work (exam create / cloud sync) is in flight, or
 *   during a 429 cooldown, background traffic pauses.
 * - Sync payloads that did not change are never re-sent, and queued
 *   syncs coalesce into one.
 */

export const BACKGROUND_LEADER_KEY = 'smart-m1:bg-leader';
export const BACKGROUND_LEADER_STALE_MS = 25_000;
export const SYNC_COALESCE_MS = 4_000;

export interface LeaderRecord { tabId: string; at: number }

export function parseLeaderRecord(raw: string | null): LeaderRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LeaderRecord>;
    if (typeof v.tabId === 'string' && typeof v.at === 'number') return { tabId: v.tabId, at: v.at };
  } catch { /* ignore */ }
  return null;
}

/** Claim leadership when nobody holds it, it is stale, or it is ours. */
export function shouldClaimLeadership(
  current: LeaderRecord | null,
  tabId: string,
  now: number,
): boolean {
  if (!current) return true;
  if (current.tabId === tabId) return true;
  return now - current.at > BACKGROUND_LEADER_STALE_MS;
}

let foregroundBusyUntilMs = 0;
let backgroundCooldownUntilMs = 0;

/** Foreground work (exam create / sync) asks background traffic to wait. */
export function markForegroundBusy(ms = 15_000, now = Date.now()): void {
  foregroundBusyUntilMs = Math.max(foregroundBusyUntilMs, now + ms);
}
export function clearForegroundBusy(): void { foregroundBusyUntilMs = 0; }
export function isForegroundBusy(now = Date.now()): boolean {
  return now < foregroundBusyUntilMs;
}

/** After any 429, background traffic cools down for the real wait. */
export function markBackgroundCooldown(retryAfterSeconds: number | null, now = Date.now()): void {
  const secs = Math.min(120, Math.max(10, retryAfterSeconds ?? 30));
  backgroundCooldownUntilMs = Math.max(backgroundCooldownUntilMs, now + secs * 1000);
}
export function isBackgroundCoolingDown(now = Date.now()): boolean {
  return now < backgroundCooldownUntilMs;
}

export function shouldRunBackground(input: {
  visible: boolean;
  isLeader: boolean;
  now?: number;
}): boolean {
  const now = input.now ?? Date.now();
  if (!input.visible) return false;
  if (!input.isLeader) return false;
  if (isForegroundBusy(now)) return false;
  if (isBackgroundCoolingDown(now)) return false;
  return true;
}

/** Cheap stable fingerprint so unchanged sync payloads are skipped. */
export function syncPayloadFingerprint(payload: unknown): string {
  const text = JSON.stringify(payload) ?? '';
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  }
  return `${text.length}:${hash.toString(36)}`;
}

/** SSE reconnect backoff: 5s doubling to 60s, honoring Retry-After. */
export function sseReconnectDelayMs(attempt: number, retryAfterSeconds: number | null): number {
  if (retryAfterSeconds && retryAfterSeconds > 0) {
    return Math.min(120_000, Math.max(5_000, retryAfterSeconds * 1000));
  }
  return Math.min(60_000, 5_000 * 2 ** Math.min(attempt, 4));
}

const RATE_TEXT = /429|คำขอจำนวนมาก|ถี่เกินไป|รอสักครู่|ลองใหม่อีกครั้ง/;

/**
 * When cloud sync and exam-create both fail with rate-limit text, the
 * child sees ONE notice: data is safe locally, retry is automatic,
 * nobody has to press anything.
 */
export function mergedRateNotice(
  cloudSyncError: string | null,
  examError: string | null,
): string | null {
  if (!cloudSyncError || !examError) return null;
  if (!RATE_TEXT.test(cloudSyncError) && !RATE_TEXT.test(examError)) return null;
  const wait = cloudSyncError.match(/ใน\s*(\d+)\s*วินาที/);
  return `เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก ข้อมูลยังเก็บอยู่ในเครื่องนี้ไม่หาย ระบบจะลองซิงก์และเริ่มชุดใหม่อัตโนมัติ${wait ? `ใน ${wait[1]} วินาที` : 'อีกสักครู่'} ไม่ต้องกดเอง`;
}
