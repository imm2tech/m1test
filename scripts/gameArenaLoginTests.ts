/**
 * Game Arena "กรุณาเข้าสู่ระบบก่อนดำเนินการ" while logged in.
 * Root cause: learning-suite requireVerifiedUser hashed the cookie
 * and looked it up in local SQLite sessions (empty after deploy);
 * the real cookie is the signed Turso session token, same as Bearer.
 * After reload only the cookie remains, so Sprint30 answered 401.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) =>
  fs.readFileSync(path.resolve(import.meta.dirname, '..', rel), 'utf8');

const suite = read('server/learningSuiteRoutes.ts');
const admin = read('server/adminCommandRoutes.ts');
const client = read('src/lib/learningSuiteClient.ts');
const app = read('src/App.tsx');
const arena = read('src/views/GameArenaView.tsx');

// Both routers resolve a 3-part signed token from cookie OR Bearer.
for (const [name, src] of [['learningSuite', suite], ['adminCommand', admin]] as const) {
  assert.match(src, /\[bearerToken, cookieToken\]\.find\(/, `${name}: cookie+bearer signed token`);
  assert.match(src, /t\.split\('\.'\)\.length === 3/, `${name}: 3-part check`);
  assert.match(src, /rawSid\.split\('\.'\)\.length !== 3/, `${name}: legacy local only for opaque`);
}
assert.match(suite, /code: 'SESSION_EXPIRED'/, 'suite 401 carries SESSION_EXPIRED');

// Client tells the shell on 401; shell goes to login cleanly.
assert.match(client, /smart-m1:session-expired/, 'client dispatches session-expired');
assert.match(app, /addEventListener\('smart-m1:session-expired'/, 'app listens');
assert.match(app, /onSessionExpired[\s\S]{0,400}setAuthUser\(null\)/, 'app clears user to login');

// Header stats must not squeeze/overlap at screenshot or 360-390px.
assert.match(arena, /xl:flex-row/, 'hero row only at xl');
assert.match(arena, /min-\[480px\]:grid-cols-4/, 'stats grid wraps below 480');
assert.match(arena, /whitespace-nowrap text-xs text-slate-500">เหรียญสะสม/, 'stat label no wrap');

// Simulated token selection (mirrors server logic).
function pickSigned(bearer: string, cookie: string): string | undefined {
  return [bearer, cookie].find((t) => t && t.split('.').length === 3);
}
const signed = 'aaa.bbb.ccc';
assert.equal(pickSigned('', signed), signed, 'cookie-only after reload resolves');
assert.equal(pickSigned(signed, ''), signed, 'token login resolves');
assert.equal(pickSigned('', ''), undefined, 'no session -> 401 SESSION_EXPIRED');
assert.equal(pickSigned('', 'opaque-legacy-id'), undefined, 'legacy opaque -> local path');

console.log('gameArenaLoginTests: PASS');
