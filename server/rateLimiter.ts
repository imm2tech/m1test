import type { Client } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { sha256Hex } from './authCrypto.ts';

/**
 * Durable fixed-window rate limiter backed by Turso (auth_rate_limits),
 * replacing the per-process in-memory Maps that reset on every
 * deploy/restart and could be dodged by rotating IPs.
 *
 * Semantics: a bucket counts hits inside a fixed window. When the
 * count reaches rule.limit the bucket locks until now + rule.lockMs
 * (or until the window ends when lockMs is omitted). After a lock
 * expires the next hit starts a fresh window, so a lock is always a
 * short pause, never a permanent ban.
 *
 * Callers choose how `limit` reads:
 * - Failure limiters (login, code redeem, ...): peekRateLimit before
 *   the attempt, recordRateLimitHit after a failure with limit = the
 *   number of failures that triggers the lock (that failure itself
 *   already answers 429).
 * - Attempt caps (register, invite creation): recordRateLimitHit up
 *   front with limit = maxAttempts + 1, so the attempt that would
 *   exceed the cap is the one that locks and is denied.
 *
 * The increment is a single atomic upsert (no read-modify-write race),
 * and bucket keys are stored only as SHA-256 hashes.
 *
 * Fallback: if Turso is unreachable the same logic runs against an
 * in-process Map instead of failing open. Every successful Turso
 * read/write is mirrored into that Map, so counts gathered before an
 * outage are still enforced during it (within this process). Hits
 * recorded only in memory during an outage are not written back when
 * Turso recovers; the durable counts simply resume.
 */

export interface RateLimitRule {
  /** Hit count inside the window that triggers the lock. */
  limit: number;
  windowMs: number;
  /** Lock duration once triggered; defaults to "until window end". */
  lockMs?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  count: number;
}

interface BucketState {
  windowStart: number;
  count: number;
  lockedUntil: number;
  updatedAt: number;
}

const PRUNE_AGE_MS = 24 * 60 * 60 * 1000;
const memoryBuckets = new Map<string, BucketState>();
let hitsSincePrune = 0;
let lastFallbackWarnAt = 0;

function warnFallback(err: unknown): void {
  const now = Date.now();
  if (now - lastFallbackWarnAt < 60_000) return;
  lastFallbackWarnAt = now;
  console.warn(
    '[rateLimiter] Turso unavailable, enforcing limits from in-process memory:',
    err instanceof Error ? err.message : String(err)
  );
}

function decisionFromState(state: BucketState | null, now: number): RateLimitDecision {
  if (state && state.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((state.lockedUntil - now) / 1000)),
      count: state.count,
    };
  }
  return { allowed: true, retryAfterSeconds: 0, count: state?.count ?? 0 };
}

/** Pure state transition shared by the memory fallback (mirrors the SQL). */
function applyHit(
  prev: BucketState | null,
  rule: RateLimitRule,
  now: number
): BucketState {
  if (prev && prev.lockedUntil > now) {
    return { ...prev, updatedAt: now };
  }
  const reset =
    !prev ||
    prev.windowStart <= now - rule.windowMs ||
    (prev.lockedUntil > 0 && prev.count >= rule.limit);
  const count = reset ? 1 : prev.count + 1;
  const windowStart = reset ? now : prev.windowStart;
  const lockedUntil =
    count >= rule.limit
      ? rule.lockMs && rule.lockMs > 0
        ? now + rule.lockMs
        : windowStart + rule.windowMs
      : 0;
  return { windowStart, count, lockedUntil, updatedAt: now };
}

function pruneMemory(now: number): void {
  if (memoryBuckets.size < 1000) return;
  for (const [key, state] of memoryBuckets) {
    if (state.lockedUntil <= now && state.updatedAt < now - PRUNE_AGE_MS) {
      memoryBuckets.delete(key);
    }
  }
}

function maybePruneTurso(db: Client, now: number): void {
  hitsSincePrune += 1;
  if (hitsSincePrune < 100) return;
  hitsSincePrune = 0;
  pruneMemory(now);
  void db
    .execute({
      sql: 'DELETE FROM auth_rate_limits WHERE updated_at < ? AND locked_until < ?',
      args: [now - PRUNE_AGE_MS, now],
    })
    .catch(() => undefined);
}

function rowToState(row: Record<string, unknown> | undefined): BucketState | null {
  if (!row) return null;
  return {
    windowStart: Number(row.window_start || 0),
    count: Number(row.count || 0),
    lockedUntil: Number(row.locked_until || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

/** Checks whether a bucket is currently locked, without counting a hit. */
export async function peekRateLimit(
  bucket: string,
  rule: RateLimitRule,
  db: Client = getTursoClient()
): Promise<RateLimitDecision> {
  void rule; // lock state already encodes the rule that produced it
  const key = sha256Hex(bucket);
  const now = Date.now();
  try {
    await ensureTursoSchema(db);
    const res = await db.execute({
      sql: 'SELECT window_start, count, locked_until, updated_at FROM auth_rate_limits WHERE bucket_key = ?',
      args: [key],
    });
    const state = rowToState(res.rows[0] as Record<string, unknown> | undefined);
    if (state) memoryBuckets.set(key, state);
    else memoryBuckets.delete(key);
    return decisionFromState(state, now);
  } catch (err) {
    warnFallback(err);
    return decisionFromState(memoryBuckets.get(key) ?? null, now);
  }
}

/**
 * Atomically counts one hit and returns the resulting decision.
 * allowed=false means this hit triggered (or hit) the lock.
 */
export async function recordRateLimitHit(
  bucket: string,
  rule: RateLimitRule,
  db: Client = getTursoClient()
): Promise<RateLimitDecision> {
  const key = sha256Hex(bucket);
  const now = Date.now();
  const lockMs = rule.lockMs && rule.lockMs > 0 ? rule.lockMs : 0;
  try {
    await ensureTursoSchema(db);
    // Single-statement upsert: window rollover, expired-lock reset and
    // lock triggering all happen inside SQLite, so concurrent hits
    // cannot lose increments or slip past the limit together.
    const resetCond = `(auth_rate_limits.window_start <= ? OR (auth_rate_limits.locked_until > 0 AND auth_rate_limits.count >= ?))`;
    const newCount = `(CASE WHEN ${resetCond} THEN 1 ELSE auth_rate_limits.count + 1 END)`;
    const newWindowStart = `(CASE WHEN ${resetCond} THEN ? ELSE auth_rate_limits.window_start END)`;
    const res = await db.execute({
      sql: `INSERT INTO auth_rate_limits (bucket_key, window_start, count, locked_until, updated_at)
            VALUES (?, ?, 1, CASE WHEN 1 >= ? THEN ? ELSE 0 END, ?)
            ON CONFLICT(bucket_key) DO UPDATE SET
              count = CASE
                WHEN auth_rate_limits.locked_until > ? THEN auth_rate_limits.count
                ELSE ${newCount}
              END,
              window_start = CASE
                WHEN auth_rate_limits.locked_until > ? THEN auth_rate_limits.window_start
                ELSE ${newWindowStart}
              END,
              locked_until = CASE
                WHEN auth_rate_limits.locked_until > ? THEN auth_rate_limits.locked_until
                WHEN ${newCount} >= ? THEN CASE WHEN ? > 0 THEN ? + ? ELSE ${newWindowStart} + ? END
                ELSE 0
              END,
              updated_at = ?
            RETURNING window_start, count, locked_until, updated_at`,
      args: [
        key,
        now,
        rule.limit,
        lockMs > 0 ? now + lockMs : now + rule.windowMs,
        now,
        // count CASE
        now,
        now - rule.windowMs,
        rule.limit,
        // window_start CASE
        now,
        now - rule.windowMs,
        rule.limit,
        now,
        // locked_until CASE
        now,
        now - rule.windowMs,
        rule.limit,
        rule.limit,
        lockMs,
        now,
        lockMs,
        now - rule.windowMs,
        rule.limit,
        now,
        rule.windowMs,
        // updated_at
        now,
      ],
    });
    const state = rowToState(res.rows[0] as Record<string, unknown> | undefined);
    if (state) memoryBuckets.set(key, state);
    maybePruneTurso(db, now);
    return decisionFromState(state, now);
  } catch (err) {
    warnFallback(err);
    const next = applyHit(memoryBuckets.get(key) ?? null, rule, now);
    memoryBuckets.set(key, next);
    pruneMemory(now);
    return decisionFromState(next, now);
  }
}

/** Clears a bucket (e.g. after a successful login). Best-effort. */
export async function clearRateLimit(
  bucket: string,
  db: Client = getTursoClient()
): Promise<void> {
  const key = sha256Hex(bucket);
  memoryBuckets.delete(key);
  try {
    await ensureTursoSchema(db);
    await db.execute({
      sql: 'DELETE FROM auth_rate_limits WHERE bucket_key = ?',
      args: [key],
    });
  } catch (err) {
    warnFallback(err);
  }
}

/** Peeks several buckets; denied when any one is locked. */
export async function peekRateLimits(
  buckets: Array<{ bucket: string; rule: RateLimitRule }>
): Promise<RateLimitDecision> {
  const decisions = await Promise.all(
    buckets.map(({ bucket, rule }) => peekRateLimit(bucket, rule))
  );
  return decisions.reduce<RateLimitDecision>(
    (worst, d) =>
      !d.allowed && d.retryAfterSeconds > worst.retryAfterSeconds ? d : worst,
    { allowed: true, retryAfterSeconds: 0, count: 0 }
  );
}

/** Records a hit on several buckets; denied when any one locks. */
export async function recordRateLimitHits(
  buckets: Array<{ bucket: string; rule: RateLimitRule }>
): Promise<RateLimitDecision> {
  const decisions = await Promise.all(
    buckets.map(({ bucket, rule }) => recordRateLimitHit(bucket, rule))
  );
  return decisions.reduce<RateLimitDecision>(
    (worst, d) =>
      !d.allowed && d.retryAfterSeconds > worst.retryAfterSeconds ? d : worst,
    { allowed: true, retryAfterSeconds: 0, count: 0 }
  );
}
