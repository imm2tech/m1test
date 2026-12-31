/**
 * เทสต์เคอร์ฟิวทั้งระบบรายคน: ก่อนเวลา/ระหว่าง/หลังเวลา ข้ามเที่ยงคืน
 * ตั้งเวลาแยกคน ยกเว้นรายคน ปลดล็อกคืนเดียว แอดมินไม่โดน
 * พัก/กลับมาทำชุดต่อ และ API ปฏิเสธจริงฝั่ง server
 * รัน: npx tsx scripts/curfewTests.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { getAuthDatabase, resetSingletonDbForTests } from '../server/db.ts';
import { SESSION_COOKIE_NAME, createApiRouter } from '../server/routes.ts';
import { sha256Hex } from '../server/authCrypto.ts';
import { createJsonBodyParser } from '../server/bodyLimits.ts';
import {
  evaluateCurfewWindow,
  getCurfewStatus,
  pauseStudentSessionsForCurfew,
  resumeStudentSessionsAfterCurfew,
  upsertStudentCurfewSetting,
} from '../server/curfewService.ts';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', msg);
  }
}

/** Bangkok wall time -> instant. */
const bkk = (dateKey: string, hhmm: string) => new Date(`${dateKey}T${hhmm}:00.000+07:00`);

/* ---------- Pure window evaluation (default 20:00–05:00) ---------- */
{
  const before = evaluateCurfewWindow('20:00', '05:00', bkk('2026-12-31', '19:45'));
  check(!before.inWindow, '19:45 before curfew is open');
  check(before.minutesUntilStart === 15, `15 min warning point (got ${before.minutesUntilStart})`);

  const warn5 = evaluateCurfewWindow('20:00', '05:00', bkk('2026-12-31', '19:55'));
  check(warn5.minutesUntilStart === 5, '5 min warning point');

  const evening = evaluateCurfewWindow('20:00', '05:00', bkk('2026-12-31', '20:00'));
  check(evening.inWindow, '20:00 exactly is curfew');
  check(evening.windowStartDateKey === '2026-12-31', 'evening window starts today');
  check(
    evening.opensAt.getTime() === bkk('2027-01-01', '05:00').getTime(),
    'opens next morning 05:00'
  );

  const afterMidnight = evaluateCurfewWindow('20:00', '05:00', bkk('2027-01-01', '02:30'));
  check(afterMidnight.inWindow, '02:30 after midnight still curfew');
  check(afterMidnight.windowStartDateKey === '2026-12-31', 'window started yesterday');
  check(
    afterMidnight.opensAt.getTime() === bkk('2027-01-01', '05:00').getTime(),
    'opens same morning 05:00'
  );

  const morning = evaluateCurfewWindow('20:00', '05:00', bkk('2027-01-01', '05:00'));
  check(!morning.inWindow, '05:00 exactly opens again');

  const daytime = evaluateCurfewWindow('20:00', '05:00', bkk('2027-01-01', '12:00'));
  check(!daytime.inWindow && daytime.minutesUntilStart === 480, 'daytime open, 8h to curfew');

  // Same-day window + degenerate window.
  check(evaluateCurfewWindow('13:00', '15:00', bkk('2026-12-31', '14:00')).inWindow, 'same-day window inside');
  check(!evaluateCurfewWindow('13:00', '15:00', bkk('2026-12-31', '16:00')).inWindow, 'same-day window after');
  check(!evaluateCurfewWindow('20:00', '20:00', bkk('2026-12-31', '21:00')).inWindow, 'start==end never blocks');
}

/* ---------- Service: defaults, per-student, exempt, unlock, roles ---------- */
process.env.TURSO_LOCAL_PATH = `/tmp/m1test-curfew-${process.pid}.db`;
resetSingletonDbForTests();
const db = getAuthDatabase(':memory:');
const night = bkk('2026-12-31', '21:30');
const day = bkk('2026-12-31', '10:00');

{
  const def = getCurfewStatus(db, { uid: 'stu_default', role: 'STUDENT', now: night });
  check(def.enabled && def.startTime === '20:00' && def.endTime === '05:00', 'default 20:00-05:00 enabled');
  check(def.activeNow, 'default student blocked at 21:30');
  check(Boolean(def.messageTh?.includes('05:00')), 'message says reopen time');

  const defDay = getCurfewStatus(db, { uid: 'stu_default', role: 'STUDENT', now: day });
  check(!defDay.activeNow, 'default student open at 10:00');

  for (const role of ['ADMIN', 'SUPER_ADMIN', 'PARENT']) {
    const st = getCurfewStatus(db, { uid: 'boss', role, now: night });
    check(!st.activeNow && st.isExemptRole, `${role} never curfewed`);
  }

  const masterOff = getCurfewStatus(db, {
    uid: 'stu_default', role: 'STUDENT', now: night, masterEnabled: false,
  });
  check(!masterOff.activeNow, 'master switch off lifts everyone');
}

{
  // Per-student different times: A curfew 21:00, B default 20:00.
  upsertStudentCurfewSetting(db, 'stu_a', { startTime: '21:00', endTime: '06:00' }, 'admin1');
  const at2030 = bkk('2026-12-31', '20:30');
  check(!getCurfewStatus(db, { uid: 'stu_a', role: 'STUDENT', now: at2030 }).activeNow,
    'student A (21:00) open at 20:30');
  check(getCurfewStatus(db, { uid: 'stu_b', role: 'STUDENT', now: at2030 }).activeNow,
    'student B (default 20:00) blocked at 20:30');
  check(getCurfewStatus(db, { uid: 'stu_a', role: 'STUDENT', now: bkk('2027-01-01', '05:30') }).activeNow,
    'student A still blocked 05:30 (ends 06:00)');

  // Disabled for one student only.
  upsertStudentCurfewSetting(db, 'stu_off', { enabled: false }, 'admin1');
  check(!getCurfewStatus(db, { uid: 'stu_off', role: 'STUDENT', now: night }).activeNow,
    'curfew disabled per student');

  // Permanent exemption until admin turns it off.
  upsertStudentCurfewSetting(db, 'stu_exempt', { exempt: true }, 'admin1');
  check(!getCurfewStatus(db, { uid: 'stu_exempt', role: 'STUDENT', now: night }).activeNow,
    'permanent exemption lifts curfew');
  upsertStudentCurfewSetting(db, 'stu_exempt', { exempt: false }, 'admin1');
  check(getCurfewStatus(db, { uid: 'stu_exempt', role: 'STUDENT', now: night }).activeNow,
    'removing exemption restores curfew');
}

{
  // One-night unlock covers past midnight (window started yesterday).
  db.prepare(
    `INSERT INTO curfew_unlocks (id, student_user_id, bangkok_date, unlocked_by_user_id, unlocked_by_role, reason, created_at)
     VALUES ('cu_test1', 'stu_unlock', '2026-12-31', 'parent1', 'PARENT', 'test', ?)`
  ).run(bkk('2026-12-31', '21:00').toISOString());
  check(!getCurfewStatus(db, { uid: 'stu_unlock', role: 'STUDENT', now: night }).activeNow,
    'tonight unlock lifts evening curfew');
  check(!getCurfewStatus(db, { uid: 'stu_unlock', role: 'STUDENT', now: bkk('2027-01-01', '02:00') }).activeNow,
    'tonight unlock still lifts after midnight');
  check(getCurfewStatus(db, { uid: 'stu_unlock', role: 'STUDENT', now: bkk('2027-01-01', '21:00') }).activeNow,
    'unlock does not carry to next night');
}

/* ---------- Pause / resume in-progress set ---------- */
{
  const startedAt = bkk('2026-12-31', '19:50');
  db.prepare(
    `INSERT INTO secure_exam_sessions
       (id, owner_user_id, mode, is_secure_mode, title, subject_filter, question_ids_json,
        attempts_json, current_index, elapsed_sec, time_limit_sec, is_paused, status,
        score, total_questions, started_at, updated_at)
     VALUES ('sess_curfew', 'stu_pause', 'exam', 1, 'ชุดสอบ', 'math', '["q1"]',
        '{"q1":{"selectedIndex":2}}', 0, 600, 1800, 0, 'in_progress',
        0, 10, ?, ?)`
  ).run(startedAt.toISOString(), startedAt.toISOString());

  const paused = pauseStudentSessionsForCurfew(db, 'stu_pause', bkk('2026-12-31', '20:00'));
  check(paused === 1, 'curfew pauses in-progress session');
  check(pauseStudentSessionsForCurfew(db, 'stu_pause', bkk('2026-12-31', '20:05')) === 0,
    'pause is idempotent');

  const resumed = resumeStudentSessionsAfterCurfew(db, 'stu_pause', bkk('2027-01-01', '05:00'));
  check(resumed === 1, 'resume after curfew');
  const row = db
    .prepare('SELECT started_at, is_paused, curfew_paused_at, attempts_json, status FROM secure_exam_sessions WHERE id = ?')
    .get('sess_curfew') as {
    started_at: string; is_paused: number; curfew_paused_at: string | null;
    attempts_json: string; status: string;
  };
  // Frozen 20:00 -> 05:00 = 9h; started_at shifts by exactly that so the
  // 30-min timed deadline keeps the same remaining time.
  check(
    Date.parse(row.started_at) - startedAt.getTime() === 9 * 60 * 60 * 1000,
    'deadline shifted by frozen duration'
  );
  check(row.is_paused === 0 && row.curfew_paused_at === null, 'session unfrozen');
  check(row.attempts_json.includes('"selectedIndex":2'), 'saved answers untouched');
  check(row.status === 'in_progress', 'session not submitted/cancelled by curfew');
}

/* ---------- API enforcement (real router, local session) ---------- */
function seedUser(id: string, role: string): string {
  const now = new Date().toISOString();
  const rawToken = `tok_${crypto.randomBytes(16).toString('hex')}`;
  db.prepare(
    `INSERT OR REPLACE INTO users (id, username, email, display_name, password_hash, password_salt, role, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'h', 's', ?, 'ACTIVE', ?, ?)`
  ).run(id, id, `${id}@example.com`, id, role, now, now);
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    `sess_${crypto.randomBytes(8).toString('hex')}`,
    id,
    sha256Hex(rawToken),
    new Date(Date.now() + 86400_000).toISOString(),
    now,
    now
  );
  return rawToken;
}

/** Curfew window that contains the current Bangkok time, whatever it is. */
function windowAroundNow(): { startTime: string; endTime: string } {
  const shifted = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const mins = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const fmt = (m: number) => {
    const v = ((m % 1440) + 1440) % 1440;
    return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
  };
  return { startTime: fmt(mins - 60), endTime: fmt(mins + 60) };
}

async function apiTests() {
  const app = express();
  app.use(createJsonBodyParser());
  app.use('/api', createApiRouter(db));
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const win = windowAroundNow();
    upsertStudentCurfewSetting(db, 'api_student', win, 'admin1');
    upsertStudentCurfewSetting(db, 'api_exempt', { ...win, exempt: true }, 'admin1');
    const studentToken = seedUser('api_student', 'STUDENT');
    const exemptToken = seedUser('api_exempt', 'STUDENT');
    const adminToken = seedUser('api_admin', 'ADMIN');
    const headers = (token: string) => ({
      Cookie: `${SESSION_COOKIE_NAME}=${token}`,
      'X-Requested-With': 'SmartM1Client',
      'Content-Type': 'application/json',
    });

    // Blocked: a normal student API is rejected server-side.
    const blocked = await fetch(`${base}/api/exam/sessions`, { headers: headers(studentToken) });
    const blockedBody = (await blocked.json()) as { code?: string; error?: string };
    check(blocked.status === 403 && blockedBody.code === 'CURFEW_ACTIVE',
      `student API rejected during curfew (got ${blocked.status} ${blockedBody.code})`);
    check(Boolean(blockedBody.error?.includes('เคอร์ฟิว')), 'rejection explains curfew in Thai');

    // Allowlisted: own governance status still readable for curfew screen.
    const status = await fetch(`${base}/api/governance/status?action=status`, {
      headers: headers(studentToken),
    });
    check(status.status === 200, `governance status readable during curfew (got ${status.status})`);
    const statusBody = (await status.json()) as {
      gate: { curfew: { activeNow: boolean; startTime: string } };
    };
    check(statusBody.gate.curfew.activeNow === true, 'status reports active curfew');

    // Exempt student and admin pass the middleware.
    const exemptRes = await fetch(`${base}/api/exam/sessions`, { headers: headers(exemptToken) });
    check(exemptRes.status === 200, `exempt student passes (got ${exemptRes.status})`);
    const adminRes = await fetch(`${base}/api/governance/admin/curfew-students?ids=api_student,api_exempt`, {
      headers: headers(adminToken),
    });
    check(adminRes.status === 200, `admin curfew table API works (got ${adminRes.status})`);
    const adminBody = (await adminRes.json()) as {
      students: Array<{ uid: string; status: { activeNow: boolean; exempt: boolean } }>;
    };
    const stuRow = adminBody.students.find((s) => s.uid === 'api_student');
    const exRow = adminBody.students.find((s) => s.uid === 'api_exempt');
    check(stuRow?.status.activeNow === true, 'admin sees student currently curfewed');
    check(exRow?.status.exempt === true && exRow?.status.activeNow === false,
      'admin sees exempt student');

    // Admin lifts curfew for the student -> API opens again.
    const put = await fetch(`${base}/api/governance/admin/curfew-students/api_student`, {
      method: 'PUT',
      headers: headers(adminToken),
      body: JSON.stringify({ exempt: true }),
    });
    check(put.status === 200, `admin exempt update works (got ${put.status})`);
    const after = await fetch(`${base}/api/exam/sessions`, { headers: headers(studentToken) });
    check(after.status === 200, `student API opens after exemption (got ${after.status})`);

    // Invalid time rejected.
    const badPut = await fetch(`${base}/api/governance/admin/curfew-students/api_student`, {
      method: 'PUT',
      headers: headers(adminToken),
      body: JSON.stringify({ startTime: '25:99' }),
    });
    check(badPut.status === 400, `invalid curfew time rejected (got ${badPut.status})`);
  } finally {
    server.close();
  }
}

apiTests()
  .then(() => {
    if (failures > 0) {
      console.error(`curfewTests: ${failures} failure(s)`);
      process.exit(1);
    }
    console.log('curfewTests: all passed');
  })
  .catch((err) => {
    console.error('curfewTests crashed:', err);
    process.exit(1);
  });
