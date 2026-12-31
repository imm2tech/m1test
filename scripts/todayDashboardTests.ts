/**
 * เทสต์ Dashboard วันนี้ในหน้า Admin: Daily ผ่าน/ไม่ผ่าน/ไม่เริ่ม
 * พื้นฐานบางส่วน/ครบ ข้ามวันไทย นักเรียนไม่มีข้อมูล ชุดถูกยกเลิก
 * รัน: npx tsx scripts/todayDashboardTests.ts
 */
import assert from 'node:assert/strict';
import { getAuthDatabase, resetSingletonDbForTests } from '../server/db.ts';
import { buildAdminTodayDashboard, bangkokDayBoundsIso } from '../server/todayDashboard.ts';
import { createDefaultMathFoundationProgress } from '../src/lib/mathFunLabTypes.ts';

process.env.TURSO_LOCAL_PATH = `/tmp/m1test-today-${process.pid}.db`;
resetSingletonDbForTests();
const db = getAuthDatabase(':memory:');

const bkk = (dateKey: string, hhmm: string) => new Date(`${dateKey}T${hhmm}:00.000+07:00`);
const now = bkk('2026-12-31', '10:00');

function addStudent(id: string, name: string) {
  db.prepare(
    `INSERT INTO users (id, username, email, display_name, role, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'STUDENT', 'ACTIVE', ?, ?)`
  ).run(id, id, `${id}@example.com`, name, now.toISOString(), now.toISOString());
}
addStudent('stu-pass', 'เด็กผ่าน');
addStudent('stu-fail', 'เด็กไม่ผ่าน');
addStudent('stu-none', 'เด็กไม่มีข้อมูล');

// Daily: pass today, fail today, pass yesterday only (must not count today)
db.prepare(
  `INSERT INTO daily_pretest_passes (id, student_user_id, bangkok_date, session_id, score, total_questions, passed, created_at)
   VALUES ('p1', 'stu-pass', '2026-12-31', 's1', 16, 20, 1, ?),
          ('p2', 'stu-fail', '2026-12-31', 's2', 9, 20, 0, ?),
          ('p3', 'stu-none', '2026-12-30', 's3', 18, 20, 1, ?)`
).run(bkk('2026-12-31', '07:30').toISOString(), bkk('2026-12-31', '08:00').toISOString(), bkk('2026-12-30', '19:00').toISOString());

// Streak
db.prepare(
  `INSERT INTO student_states (owner_user_id, profile_json, daily_pretest_json, updated_at)
   VALUES ('stu-pass', '{}', '{"currentStreak": 5}', ?)`
).run(now.toISOString());

// Foundation: math complete today (3 labs + 5 stages), science partial
const math = createDefaultMathFoundationProgress('stu-pass');
for (const lab of Object.values(math.labs)) {
  lab.passed = true;
  lab.lastDailyPassedDate = '2026-12-31';
}
for (const [id, stage] of Object.entries(math.stages)) {
  if (['stage_1', 'stage_2', 'stage_3', 'stage_4', 'stage_5'].includes(id)) {
    stage.passed = true;
    stage.lastDailyPassedDate = '2026-12-31';
  }
}
db.prepare(
  `INSERT INTO user_math_foundation (uid, data_json, completed, updated_at) VALUES ('stu-pass', ?, 1, ?)`
).run(JSON.stringify(math), now.toISOString());

// Sessions today: completed + cancelled with reason; yesterday completed ignored
db.prepare(
  `INSERT INTO secure_exam_sessions (id, owner_user_id, mode, title, subject_filter, question_ids_json, attempts_json, status, score, total_questions, elapsed_sec, started_at, updated_at, completed_at, integrity_json)
   VALUES ('e1', 'stu-pass', 'practice', 'ฝึกคณิต', 'math', '[]', '[]', 'completed', 8, 10, 600, ?, ?, ?, NULL),
          ('e2', 'stu-fail', 'exam', 'สอบจำลอง', 'all', '[]', '[]', 'cancelled', 0, 20, 120, ?, ?, NULL, ?),
          ('e3', 'stu-pass', 'practice', 'ฝึกเมื่อวาน', 'math', '[]', '[]', 'completed', 10, 10, 600, ?, ?, ?, NULL)`
).run(
  bkk('2026-12-31', '09:00').toISOString(), bkk('2026-12-31', '09:10').toISOString(), bkk('2026-12-31', '09:10').toISOString(),
  bkk('2026-12-31', '09:20').toISOString(), bkk('2026-12-31', '09:25').toISOString(),
  JSON.stringify({ cancelled: true, cancelReasonTh: 'สลับแท็บหรือออกจากหน้าสอบครบ 3 ครั้ง เกินเกณฑ์ 3 ครั้ง' }),
  bkk('2026-12-30', '09:00').toISOString(), bkk('2026-12-30', '09:10').toISOString(), bkk('2026-12-30', '09:10').toISOString()
);

// Presence: online now, paused, stale offline
db.prepare(
  `INSERT INTO user_presence (user_id, display_name, current_label, activity_state, last_seen_at, updated_at)
   VALUES ('stu-pass', 'เด็กผ่าน', 'Daily Pretest', 'ACTIVE', ?, ?),
          ('stu-fail', 'เด็กไม่ผ่าน', 'หน้าหลัก', 'PAUSED', ?, ?),
          ('stu-none', 'เด็กไม่มีข้อมูล', 'หน้าหลัก', 'ACTIVE', ?, ?)`
).run(
  new Date(now.getTime() - 20_000).toISOString(), now.toISOString(),
  new Date(now.getTime() - 100_000).toISOString(), now.toISOString(),
  bkk('2026-12-31', '06:00').toISOString(), now.toISOString()
);

// Curfew exemption for one student
db.prepare(
  `INSERT INTO student_curfew_settings (uid, enabled, start_time, end_time, exempt, updated_at)
   VALUES ('stu-fail', 1, '21:00', '05:00', 1, ?)`
).run(now.toISOString());

const dash = buildAdminTodayDashboard(db, now);
assert.equal(dash.dateKey, '2026-12-31');
assert.equal(dash.summary.studentsTotal, 3);
assert.equal(dash.summary.dailyPassed, 1);
assert.equal(dash.summary.dailyNotPassed, 2);
assert.equal(dash.summary.onlineNow, 2);

const pass = dash.students.find((s) => s.uid === 'stu-pass')!;
assert.equal(pass.daily.state, 'passed');
assert.equal(pass.daily.score, 16);
assert.equal(pass.daily.streak, 5);
assert.equal(pass.foundation.find((f) => f.subject === 'math')!.todayUnits, 8);
assert.equal(pass.foundation.find((f) => f.subject === 'math')!.permanentUnits, 8);
assert.equal(pass.activity.setsCompletedToday, 1, 'yesterday set must not count');
assert.equal(pass.activity.latestScore, 8);
assert.equal(pass.activity.studySecToday, 600);
assert.equal(pass.presence.state, 'ONLINE');
assert.equal(pass.curfew.startTime, '20:00');

const fail = dash.students.find((s) => s.uid === 'stu-fail')!;
assert.equal(fail.daily.state, 'attempted');
assert.equal(fail.presence.state, 'PAUSED');
assert.equal(fail.curfew.exempt, true);
assert.equal(fail.curfew.startTime, '21:00');
assert.equal(fail.activity.cancelledToday.length, 1);
assert.match(fail.activity.cancelledToday[0].reasonTh, /สลับแท็บ/);

const none = dash.students.find((s) => s.uid === 'stu-none')!;
assert.equal(none.daily.state, 'not_started', 'yesterday pass must not count as today');
assert.equal(none.foundationTodayTotal, 0);
assert.equal(none.presence.state, 'OFFLINE');
assert.equal(none.activity.setsCompletedToday, 0);

// Bangkok day bounds: midnight Bangkok = 17:00 UTC previous day
const bounds = bangkokDayBoundsIso('2026-12-31');
assert.equal(bounds.startIso, '2026-12-30T17:00:00.000Z');
assert.equal(bounds.endIso, '2026-12-31T17:00:00.000Z');

// Next Bangkok day: yesterday's pass no longer counts
const tomorrow = buildAdminTodayDashboard(db, bkk('2027-01-01', '10:00'));
assert.equal(tomorrow.summary.dailyPassed, 0);
assert.equal(tomorrow.students.find((s) => s.uid === 'stu-pass')!.foundationTodayTotal, 0);

console.log('todayDashboardTests: all passed');
