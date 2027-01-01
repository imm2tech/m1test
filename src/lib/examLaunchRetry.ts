import { formatRetryWaitTh, parseRetryAfterSeconds } from './loginRateLimitPolicy.ts';

/**
 * 429 handling for exam-session creation.
 *
 * A 429 here usually comes from the pages proxy / host during deploy
 * churn (heartbeat + snapshot traffic shares the same egress), not from
 * the child. Every create carries a clientRequestId and the server
 * returns the already-created set for a repeated request id instead of
 * minting a duplicate (Daily also reuses its pending set), so one
 * automatic retry after a short wait is safe for every mode.
 */
export const EXAM_CREATE_AUTO_RETRY_MAX_WAIT_SEC = 10;

export function examCreateRateLimitMessage(retryAfterSeconds: number | null): string {
  return retryAfterSeconds
    ? `เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก กรุณารออีก ${formatRetryWaitTh(retryAfterSeconds)}แล้วลองใหม่`
    : 'เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก กรุณารอสักครู่แล้วลองใหม่';
}

export function parseExamRetryAfterSeconds(
  body: Record<string, unknown> | null | undefined,
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  return parseRetryAfterSeconds(body, headerValue, nowMs);
}

/** Seconds to wait before the single automatic retry, or null = do not retry. */
export function examAutoRetryWaitSec(
  mode: string,
  status: number | undefined,
  retryAfterSeconds: number | null | undefined,
  attempt: number
): number | null {
  void mode; // idempotent request id makes every mode safe to retry once
  if (status !== 429 || attempt !== 0) return null;
  const wait = retryAfterSeconds && retryAfterSeconds > 0 ? Math.ceil(retryAfterSeconds) : 2;
  if (wait > EXAM_CREATE_AUTO_RETRY_MAX_WAIT_SEC) return null;
  return Math.max(1, wait);
}

/** Per-user, per-mode bucket: shared-IP/proxy traffic never mixes children. */
export function examCreateBucket(userId: string, mode: string): string {
  return `exam-create:v1:${userId}:${mode}`;
}

export function examCreateRule(mode: string): { limit: number; windowMs: number; lockMs: number } {
  // recordRateLimitHit denies the hit that reaches `limit`, so these
  // allow 60 Daily starts/min (server reuses the pending set) and 20
  // other exam creates/min per child — far above real use, while
  // heartbeat/snapshot/login traffic lives in separate buckets.
  return mode === 'daily_pretest'
    ? { limit: 61, windowMs: 60_000, lockMs: 30_000 }
    : { limit: 21, windowMs: 60_000, lockMs: 30_000 };
}
