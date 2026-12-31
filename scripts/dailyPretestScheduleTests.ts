/**
 * Daily Pretest all-day default + per-date admin schedule tests:
 * migration 18 -> 05:00 once, morning gate, curfew still wins,
 * date override beats default, other dates unaffected, delete falls
 * back, presets, admin re-setting evening hour is not re-migrated.
 * Run: npx tsx scripts/dailyPretestScheduleTests.ts
 */
import { getAuthDatabase, resetSingletonDbForTests } from '../server/db.ts';
import {
  evaluateAccessGate,
  getSystemSettings,
  updateSystemSettings,
} from '../server/governanceService.ts';
import {
  DAILY_PRETEST_PRESETS,
  deleteDailyPretestSchedule,
  listDailyPretestSchedule,
  presetStartHour,
  upsertDailyPretestSchedule,
} from '../server/dailyPretestSchedule.ts';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', msg);
  }
}
const bkk = (dateKey: string, hhmm: string) => new Date(`${dateKey}T${hhmm}:00.000+07:00`);

process.env.TURSO_LOCAL_PATH = `/tmp/m1test-daily-schedule-${process.pid}.db`;
resetSingletonDbForTests();
const db = getAuthDatabase(':memory:');

/* ---------- Migration: stored 18 -> 05:00 once ---------- */
db.prepare(
  `INSERT INTO system_settings (key, value_json, updated_by, updated_at)
   VALUES ('governance', ?, 'admin-old', ?)`
).run(JSON.stringify({ pretestEnabled: true, pretestStartHour: 18, pretestPassScore: 14 }), new Date().toISOString());
{
  const s = getSystemSettings(db);
  check(s.pretestStartHour === 5, `stored 18 migrated to 5 (got ${s.pretestStartHour})`);
  check(s.pretestStartMigrationVersion === 1, 'migration marker persisted in settings');
  const again = getSystemSettings(db);
  check(again.pretestStartHour === 5, 'migration idempotent on re-read');
}

/* ---------- Morning: Daily required from 05:00, startable at 06:00 ---------- */
{
  const morning = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-04', '06:00'),
  });
  check(morning.pretest.startHour === 5, `effective start 05:00 (got ${morning.pretest.startHour})`);
  check(morning.pretest.requiredNow, 'daily required at 06:00 (no waiting for evening)');
  check(!morning.allowed && morning.blockReason === 'DAILY_PRETEST_REQUIRED',
    'other exam blocked until daily passed in the morning');
  check(Boolean(morning.messageTh?.includes('05:00')), 'message shows 05:00');
  check(!morning.messageTh?.includes('18:00'), 'message has no stale 18:00');

  const daily = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'daily_pretest', now: bkk('2027-01-04', '06:00'),
  });
  check(daily.allowed, 'standard daily set can start at 06:00');
}

/* ---------- Curfew still wins before 05:00 ---------- */
{
  const night = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'daily_pretest', now: bkk('2027-01-04', '04:30'),
  });
  check(!night.allowed && night.blockReason === 'WEEKDAY_CURFEW_ACTIVE',
    'curfew blocks daily before 05:00');
  const evening = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'daily_pretest', now: bkk('2027-01-04', '20:30'),
  });
  check(!evening.allowed && evening.blockReason === 'WEEKDAY_CURFEW_ACTIVE',
    'curfew blocks daily after 20:00');
}

/* ---------- Presets ---------- */
check(presetStartHour('all_day') === 5, 'preset all_day = 05:00');
check(presetStartHour('school_day') === 18, 'preset school_day = 18:00');
check(presetStartHour('holiday') === 8, 'preset holiday = 08:00');
check(DAILY_PRETEST_PRESETS.length === 3, 'three presets offered');

/* ---------- Per-date override beats default, other dates unaffected ---------- */
upsertDailyPretestSchedule(db, {
  date: '2027-01-05', startHour: presetStartHour('school_day')!,
  preset: 'school_day', note: 'วันเรียนปกติ', updatedBy: 'admin1',
});
{
  const morning = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-05', '06:00'),
  });
  check(morning.pretest.startHour === 18, 'override date uses 18:00');
  check(!morning.pretest.requiredNow && morning.allowed,
    'override date: morning free before evening daily');
  check(morning.pretest.scheduleOverride?.preset === 'school_day', 'override reported to client');

  const evening = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-05', '18:30'),
  });
  check(evening.pretest.requiredNow && !evening.allowed, 'override date: daily required from 18:00');
  check(Boolean(evening.messageTh?.includes('18:00')), 'message shows override hour');

  const nextDay = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-06', '06:00'),
  });
  check(nextDay.pretest.startHour === 5 && nextDay.pretest.requiredNow,
    'other dates keep all-day default');
  check(nextDay.pretest.scheduleOverride === null, 'no override leaked to next day');
}

/* ---------- Holiday + custom overrides, list, delete falls back ---------- */
upsertDailyPretestSchedule(db, {
  date: '2027-01-09', startHour: presetStartHour('holiday')!,
  preset: 'holiday', note: 'ปิดเทอม', updatedBy: 'admin1',
});
upsertDailyPretestSchedule(db, {
  date: '2027-01-10', startHour: 9, preset: 'custom', updatedBy: 'admin1',
});
{
  const listed = listDailyPretestSchedule(db, '2027-01-01');
  check(listed.length === 3, `schedule lists 3 rows (got ${listed.length})`);
  check(listed[1].presetLabelTh.includes('ปิดเทอม'), 'holiday label in Thai');

  const holidayMorning = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-09', '07:00'),
  });
  check(holidayMorning.pretest.startHour === 8 && !holidayMorning.pretest.requiredNow,
    'holiday: free before 08:00');
  const customMorning = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-10', '09:30'),
  });
  check(customMorning.pretest.startHour === 9 && customMorning.pretest.requiredNow,
    'custom hour applies');

  check(deleteDailyPretestSchedule(db, '2027-01-05'), 'delete override works');
  const afterDelete = evaluateAccessGate(db, {
    userId: 'stu1', role: 'STUDENT', targetAction: 'exam', now: bkk('2027-01-05', '06:00'),
  });
  check(afterDelete.pretest.startHour === 5 && afterDelete.pretest.requiredNow,
    'deleted override falls back to all-day default');
}

/* ---------- Admin re-setting evening default is not re-migrated ---------- */
{
  updateSystemSettings(db, { pretestStartHour: 18 }, 'admin1');
  const s = getSystemSettings(db);
  check(s.pretestStartHour === 18, 'admin-set 18 stays 18 after migration marker');
  updateSystemSettings(db, { pretestStartHour: 5 }, 'admin1');
  check(getSystemSettings(db).pretestStartHour === 5, 'admin can set back to all-day');
}

if (failures > 0) {
  console.error(`dailyPretestScheduleTests: ${failures} failure(s)`);
  process.exit(1);
}
console.log('dailyPretestScheduleTests: all passed');
