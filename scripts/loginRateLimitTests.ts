/**
 * Login HTTP 429 regression tests.
 *
 * Simulates the server flow with the shared policy: peek buckets,
 * record only real credential failures, clear on success. Session
 * restore / health / general API never touch the buckets.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LOGIN_ACCOUNT_RULE,
  LOGIN_PAIR_RULE,
  buildLoginBuckets,
  formatRetryWaitTh,
  isAuthenticatedButBlockedMessage,
  isLoginCredentialFailureMessage,
  loginAccountKey,
  loginErrorMessage,
  normalizeLoginIdentifier,
  parseRetryAfterSeconds,
  rateLimitedMessage,
  shouldShowPasswordTypingTip,
} from '../src/lib/loginRateLimitPolicy';

interface BucketState {
  count: number;
  windowStart: number;
  lockedUntil: number;
}

/** Fixed-window limiter mirroring server/rateLimiter.ts semantics. */
class FakeLimiter {
  private buckets = new Map<string, BucketState>();
  now = 1_000_000;

  peek(keys: ReturnType<typeof buildLoginBuckets>) {
    let retry = 0;
    for (const { bucket } of keys) {
      const s = this.buckets.get(bucket);
      if (s && s.lockedUntil > this.now) {
        retry = Math.max(retry, Math.ceil((s.lockedUntil - this.now) / 1000));
      }
    }
    return { allowed: retry === 0, retryAfterSeconds: retry };
  }

  hit(keys: ReturnType<typeof buildLoginBuckets>) {
    for (const { bucket, rule } of keys) {
      const prev = this.buckets.get(bucket);
      if (prev && prev.lockedUntil > this.now) continue;
      const reset =
        !prev || prev.windowStart <= this.now - rule.windowMs || prev.lockedUntil > 0;
      const count = reset ? 1 : prev.count + 1;
      this.buckets.set(bucket, {
        count,
        windowStart: reset ? this.now : prev.windowStart,
        lockedUntil: count >= rule.limit ? this.now + rule.lockMs : 0,
      });
    }
    return this.peek(keys);
  }

  clear(keys: ReturnType<typeof buildLoginBuckets>) {
    for (const { bucket } of keys) this.buckets.delete(bucket);
  }

  count(bucket: string) {
    return this.buckets.get(bucket)?.count ?? 0;
  }
}

type LoginOutcome = 'ok' | 'wrong' | 'busy429' | 'blocked' | 'empty';

/** Mirrors POST /api/auth/login in server/tursoRoutes.ts. */
function simulateLogin(
  limiter: FakeLimiter,
  ip: string,
  uid: string,
  outcome: LoginOutcome
): { status: number; retryAfterSeconds?: number } {
  if (outcome === 'empty') return { status: 400 }; // never counted
  const keys = buildLoginBuckets(ip, loginAccountKey(uid, uid));
  const peek = limiter.peek(keys);
  if (!peek.allowed) return { status: 429, retryAfterSeconds: peek.retryAfterSeconds };
  if (outcome === 'wrong') {
    const hit = limiter.hit(keys);
    return hit.allowed
      ? { status: 401 }
      : { status: 429, retryAfterSeconds: hit.retryAfterSeconds };
  }
  if (outcome === 'busy429') return { status: 429, retryAfterSeconds: 2 }; // not counted
  // ok, or correct password but administratively blocked: clear counters
  limiter.clear(keys);
  return { status: outcome === 'ok' ? 200 : 403 };
}

const IP_HOME = '203.0.113.10';

// 1. Wrong passwords lock only that account+IP after the pair limit,
//    with the real wait (2 minutes), and the lock expires.
{
  const limiter = new FakeLimiter();
  for (let i = 1; i < LOGIN_PAIR_RULE.limit; i += 1) {
    assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'wrong').status, 401);
  }
  const locked = simulateLogin(limiter, IP_HOME, 'uid-mali', 'wrong');
  assert.equal(locked.status, 429);
  assert.equal(locked.retryAfterSeconds, LOGIN_PAIR_RULE.lockMs / 1000);
  assert.match(rateLimitedMessage(locked.retryAfterSeconds!), /รออีก 2 นาที/);
  // Even the correct password waits out the short pause...
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'ok').status, 429);
  // ...then succeeds once the pause ends.
  limiter.now += LOGIN_PAIR_RULE.lockMs + 1000;
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'ok').status, 200);
}

// 2. Two accounts, same house IP: one child's failures never lock the other.
{
  const limiter = new FakeLimiter();
  for (let i = 0; i < LOGIN_PAIR_RULE.limit; i += 1) {
    simulateLogin(limiter, IP_HOME, 'uid-mali', 'wrong');
  }
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'ok').status, 429);
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mung', 'ok').status, 200);
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mung', 'wrong').status, 401);
}

// 3. Success clears the counter: typos below the limit never accumulate
//    across a successful login.
{
  const limiter = new FakeLimiter();
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < LOGIN_PAIR_RULE.limit - 1; i += 1) {
      assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'wrong').status, 401);
    }
    assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'ok').status, 200);
  }
  const keys = buildLoginBuckets(IP_HOME, loginAccountKey('uid-mali', 'mali'));
  assert.equal(limiter.count(keys[0].bucket), 0);
  assert.equal(limiter.count(keys[1].bucket), 0);
}

// 4. Non-credential outcomes never count: empty form, server-busy 429,
//    correct-but-blocked. Session restore / health / general API do not
//    touch login buckets at all (no simulate call exists for them).
{
  const limiter = new FakeLimiter();
  for (let i = 0; i < 30; i += 1) {
    assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'empty').status, 400);
    assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'busy429').status, 429);
  }
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'ok').status, 200);

  for (let i = 0; i < LOGIN_PAIR_RULE.limit - 1; i += 1) {
    simulateLogin(limiter, IP_HOME, 'uid-mali', 'wrong');
  }
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'blocked').status, 403);
  assert.equal(simulateLogin(limiter, IP_HOME, 'uid-mali', 'ok').status, 200);
}

// 5. Distributed guessing against one account still locks via the
//    account guard even when IPs rotate.
{
  const limiter = new FakeLimiter();
  let last = { status: 0, retryAfterSeconds: undefined as number | undefined };
  for (let i = 0; i < LOGIN_ACCOUNT_RULE.limit; i += 1) {
    last = simulateLogin(limiter, `198.51.100.${i + 1}`, 'uid-mali', 'wrong');
  }
  assert.equal(last.status, 429);
  assert.equal(last.retryAfterSeconds, LOGIN_ACCOUNT_RULE.lockMs / 1000);
  assert.match(rateLimitedMessage(last.retryAfterSeconds!), /รออีก 5 นาที/);
}

// 6. Bucket keys: v2 namespace, account separated, @username normalized.
{
  assert.equal(normalizeLoginIdentifier(' @Mali '), 'mali');
  assert.equal(loginAccountKey(null, '@Mali'), 'id:mali');
  const a = buildLoginBuckets(IP_HOME, loginAccountKey('uid-mali', 'mali'));
  const b = buildLoginBuckets(IP_HOME, loginAccountKey('uid-mung', 'mung'));
  assert.ok(a[0].bucket.startsWith('login:v2:pair:'));
  assert.notEqual(a[0].bucket, b[0].bucket);
  assert.notEqual(a[1].bucket, b[1].bucket);
}

// 7. Message formatting: real minutes/seconds, proxy 429 without JSON,
//    Retry-After parsing, typing tip only for 401.
{
  assert.equal(formatRetryWaitTh(45), '45 วินาที');
  assert.equal(formatRetryWaitTh(120), '2 นาที');
  assert.equal(formatRetryWaitTh(125), '2 นาที 5 วินาที');
  assert.equal(
    loginErrorMessage(429, undefined, 125),
    'พยายามเข้าสู่ระบบผิดหลายครั้ง กรุณารออีก 2 นาที 5 วินาทีแล้วลองใหม่'
  );
  assert.ok(!loginErrorMessage(429, undefined, null).includes('HTTP 429'));
  assert.equal(loginErrorMessage(429, 'ข้อความจากเซิร์ฟเวอร์', 60), 'ข้อความจากเซิร์ฟเวอร์');
  assert.equal(parseRetryAfterSeconds({ retryAfterSeconds: 90 }, null), 90);
  assert.equal(parseRetryAfterSeconds({}, '75'), 75);
  assert.equal(parseRetryAfterSeconds(null, null), null);
  assert.equal(shouldShowPasswordTypingTip('login', 401), true);
  assert.equal(shouldShowPasswordTypingTip('login', 429), false);
  assert.equal(shouldShowPasswordTypingTip('register', 401), false);
  assert.equal(isLoginCredentialFailureMessage('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'), true);
  assert.equal(isLoginCredentialFailureMessage('บัญชีนี้ถูกระงับการใช้งาน'), false);
  assert.equal(isAuthenticatedButBlockedMessage('บัญชีนี้ถูกระงับการใช้งาน'), true);
}

// 8. Source wiring: no client counter, tip gated on 401, server counts
//    only credential failures, restore/health handlers record nothing.
{
  const root = path.resolve(import.meta.dirname, '..');
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
  const client = read('src/lib/firestoreAuthStore.ts');
  assert.ok(!client.includes('loginAttemptTimestamps'));
  assert.ok(!client.includes('checkClientLoginRateLimit'));
  assert.ok(client.includes('parseRetryAfterSeconds'));
  const authView = read('src/views/AuthView.tsx');
  assert.ok(authView.includes('shouldShowPasswordTypingTip(tab, errorStatus)'));
  const turso = read('server/tursoRoutes.ts');
  assert.ok(turso.includes('buildLoginBucketKeys'));
  assert.ok(turso.includes("code: 'RATE_LIMITED'"));
  assert.ok(turso.includes('Empty form is not a password guess'));
  const meHandler = turso.slice(turso.indexOf("router.get('/auth/me'"));
  assert.ok(!meHandler.slice(0, 300).includes('recordRateLimitHit'));
  const pkg = JSON.parse(read('package.json')) as { scripts: { test: string } };
  assert.ok(pkg.scripts.test.includes('loginRateLimitTests.ts'));
}

console.log('loginRateLimitTests: PASS');
