import { formatRetryWaitTh, parseRetryAfterSeconds } from './loginRateLimitPolicy.ts';

/**
 * Transient-failure handling for exam-session creation.
 *
 * 429/502/503/504 here usually come from the pages proxy / host during
 * deploy churn (heartbeat + snapshot traffic shares the same egress, and
 * the origin swaps mid-request), not from the child. Every create carries
 * a clientRequestId and the server returns the already-created set for a
 * repeated request id instead of minting a duplicate (Daily also reuses
 * its pending set), so bounded automatic retries with the SAME request id
 * are safe for every create mode. Answer/reward submissions never use
 * this helper — they have no such idempotency guarantee.
 */
export const EXAM_CREATE_AUTO_RETRY_MAX_WAIT_SEC = 10;

export function examCreateRateLimitMessage(retryAfterSeconds: number | null): string {
  return retryAfterSeconds
    ? `เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก กรุณารออีก ${formatRetryWaitTh(retryAfterSeconds)}แล้วลองใหม่`
    : 'เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก กรุณารอสักครู่แล้วลองใหม่';
}

export const EXAM_CREATE_TRANSIENT_STATUSES = [502, 503, 504] as const;
export const EXAM_CREATE_TRANSIENT_MAX_RETRIES = 3;
const TRANSIENT_WAITS_SEC = [2, 4, 8];

export function isExamCreateTransientStatus(status: number | undefined): boolean {
  return status !== undefined && (EXAM_CREATE_TRANSIENT_STATUSES as readonly number[]).includes(status);
}

/** Thai message for a gateway/deploy-swap failure; never bare English. */
export function examCreateTransientMessage(status: number | undefined): string {
  return status === 504
    ? 'เซิร์ฟเวอร์ใช้เวลานานกว่าปกติ ชุดยังไม่เริ่ม กรุณากดลองใหม่อีกครั้ง'
    : 'เซิร์ฟเวอร์กำลังสลับเวอร์ชันหรือขัดข้องชั่วคราว ชุดยังไม่เริ่ม กรุณากดลองใหม่อีกครั้ง';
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
  attempt: number,
  errorCode?: string | null
): number | null {
  void mode; // idempotent request id makes every create mode safe to retry
  // A client-side timeout means the server may still be creating the set
  // (same clientRequestId returns it). Retry once to collect the result;
  // retrying a 20s timeout three more times is what made Daily spin for
  // minutes with no way out.
  if (errorCode === 'REQUEST_TIMEOUT') return attempt === 0 ? 1 : null;
  if (status === 429) {
    if (attempt !== 0) return null;
    const wait = retryAfterSeconds && retryAfterSeconds > 0 ? Math.ceil(retryAfterSeconds) : 2;
    if (wait > EXAM_CREATE_AUTO_RETRY_MAX_WAIT_SEC) return null;
    return Math.max(1, wait);
  }
  if (!isExamCreateTransientStatus(status)) return null;
  if (attempt < 0 || attempt >= EXAM_CREATE_TRANSIENT_MAX_RETRIES) return null;
  const hinted = retryAfterSeconds && retryAfterSeconds > 0 ? Math.ceil(retryAfterSeconds) : null;
  const wait = hinted ?? TRANSIENT_WAITS_SEC[attempt];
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

export interface ExamCreateRetryInfo {
  status: number | undefined;
  attempt: number;
  waitSec: number;
}

/**
 * Run one idempotent exam-create request, retrying transient gateway
 * failures (502/503/504) and one short 429 with the same request body —
 * the caller closes over a single clientRequestId, so the server returns
 * the already-created set instead of minting a duplicate.
 */
export async function runExamCreateWithRetry<T>(
  mode: string,
  request: () => Promise<T>,
  options: {
    sleep?: (ms: number) => Promise<void>;
    onRetry?: (info: ExamCreateRetryInfo) => void;
  } = {}
): Promise<T> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request();
    } catch (err) {
      const typed = err as { status?: number; retryAfterSeconds?: number | null; code?: string } | null;
      const waitSec = examAutoRetryWaitSec(mode, typed?.status, typed?.retryAfterSeconds, attempt, typed?.code);
      if (waitSec === null) throw err;
      options.onRetry?.({ status: typed?.status, attempt, waitSec });
      await sleep(waitSec * 1000);
    }
  }
}
