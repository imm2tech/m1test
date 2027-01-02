/**
 * Regression tests: แผน ป.6 / ปฏิทินสนามสอบ 2570 (เรื่อง A)
 * รัน: node scripts/p6PlanCalendarTests.ts  (หรือ tsx scripts/p6PlanCalendarTests.ts)
 * ไม่แตะข้อมูลจริง ไม่ต่อ Turso — ใช้ฟังก์ชันบริสุทธิ์ + ตรวจข้อความต้นฉบับคอมโพเนนต์
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildP6DailyPlan } from '../src/lib/p6DailyPlan.ts';
import {
  DEFAULT_PRETEST_VENUES,
  NTUN_SIMULATOR_STRUCTURES,
  computeExamTimeline,
  computeP6PretestApplyPopupItems,
  computeVenueReminders,
} from '../src/lib/gradePolicy.ts';
import { OFFICIAL_EXAM_ROUNDS_2570 } from '../src/data/examCalendar2570.ts';

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}
const at = (ymd: string) => `${ymd}T12:00:00+07:00`;

/* ---------- พรีเทส 3 รอบ ---------- */
check('พรีเทสครบ 3 รอบ วันสอบ/ปิดรับตรงประกาศ', () => {
  const rounds = new Map<string, { applyEnd?: string; count: number }>();
  for (const v of DEFAULT_PRETEST_VENUES) {
    const r = rounds.get(v.examDate) ?? { applyEnd: v.applyEndDate, count: 0 };
    assert.equal(r.applyEnd, v.applyEndDate);
    r.count += 1;
    rounds.set(v.examDate, r);
  }
  assert.deepEqual([...rounds.keys()].sort(), ['2027-01-24', '2027-01-31', '2027-02-14']);
  assert.equal(rounds.get('2027-01-24')?.applyEnd, '2027-01-22'); // เตรียมน้อมเกล้า EP/Gifted
  assert.equal(rounds.get('2027-01-24')?.count, 2);
  assert.equal(rounds.get('2027-01-31')?.applyEnd, '2027-01-27'); // สตรีวิทยา ๒
  assert.equal(rounds.get('2027-02-14')?.applyEnd, '2027-02-12'); // เตรียมน้อมเกล้า ห้องปกติ
});

check('การ์ดสอบจำลอง NTUN ยังมีครบ 3 โครงสร้าง (ฝึกได้ทุกชั้น ไม่ผูกปฏิทิน)', () => {
  assert.deepEqual(Object.keys(NTUN_SIMULATOR_STRUCTURES).sort(), [
    'NTUN_EP',
    'NTUN_GENERAL',
    'NTUN_GIFTED',
  ]);
});

/* ---------- หมุด 8 วันในเส้นเวลา ป.6 ---------- */
check('เส้นเวลา ป.6 มีหมุดสำคัญครบ 8 วัน', () => {
  const tl = computeExamTimeline('P6', { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2027-01-02'));
  const examDates = new Set(tl.milestones.filter((m) => m.isExamDay).map((m) => m.date));
  for (const d of ['2027-01-24', '2027-01-30', '2027-01-31', '2027-02-14', '2027-02-27', '2027-03-06', '2027-03-27']) {
    assert.ok(examDates.has(d), `missing exam day ${d}`);
  }
  const seat = tl.milestones.find((m) => m.id === 'onet-seat');
  assert.equal(seat?.date, '2027-01-08'); // ประกาศเลขที่นั่ง O-NET = หมุดที่ 8
  assert.equal(tl.venues.filter((v) => v.examStatus !== 'PASSED').length, 8);
});

check('ปฏิทินทางการ 4 รอบ วันสอบตรง (O-NET/พิเศษ/วัตถุประสงค์พิเศษ/ทั่วไป)', () => {
  assert.deepEqual(
    OFFICIAL_EXAM_ROUNDS_2570.map((r) => r.examDateIso),
    ['2027-01-30', '2027-02-27', '2027-03-06', '2027-03-27']
  );
  assert.ok(OFFICIAL_EXAM_ROUNDS_2570[0].milestones.some((m) => m.dateTh.includes('8 ม.ค.')));
});

check('ป.4/ป.5 เส้นเวลาไม่มีสนามพรีเทสของรุ่น ป.6 ปน', () => {
  for (const grade of ['P4', 'P5'] as const) {
    const tl = computeExamTimeline(grade, { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2027-01-02'));
    assert.equal(tl.venues.some((v) => v.venueKey === 'PRETEST'), false, grade);
    assert.equal(tl.milestones.some((m) => m.venueKey === 'PRETEST'), false, grade);
  }
  // แอดมินบังคับดูได้ทุกสนาม
  const admin = computeExamTimeline(
    'P5',
    { pretestVenues: DEFAULT_PRETEST_VENUES, includePretestVenues: true },
    at('2027-01-02')
  );
  assert.equal(admin.venues.filter((v) => v.venueKey === 'PRETEST').length, 4);
});

/* ---------- เตือนสมัครก่อนปิดรับ (popup ครบ 3 รอบ) ---------- */
check('popup เตือนสมัคร ป.6 ครบ 3 รอบ รวมห้องปกติปิดรับ 12 ก.พ.', () => {
  const items = computeP6PretestApplyPopupItems('P6', DEFAULT_PRETEST_VENUES, [], '2027-01-02');
  assert.deepEqual(
    items.map((i) => [i.id, i.applyEndDate, i.examDate]),
    [
      ['ntun-pretest', '2027-01-22', '2027-01-24'],
      ['nmrsw2-pre-entrance', '2027-01-27', '2027-01-31'],
      ['ntun-general-pretest', '2027-02-12', '2027-02-14'],
    ]
  );
});

check('popup ไม่เตือน ป.4/ป.5, ไม่เตือนรอบที่สมัครแล้วหรือพ้นปิดรับ', () => {
  assert.deepEqual(computeP6PretestApplyPopupItems('P4', DEFAULT_PRETEST_VENUES, [], '2027-01-02'), []);
  assert.deepEqual(computeP6PretestApplyPopupItems('P5', DEFAULT_PRETEST_VENUES, [], '2027-01-02'), []);
  const appliedEp = computeP6PretestApplyPopupItems(
    'P6',
    DEFAULT_PRETEST_VENUES,
    [{ venueId: 'ntun-ep', applied: true, paid: false }],
    '2027-01-02'
  );
  assert.deepEqual(appliedEp.map((i) => i.id), ['nmrsw2-pre-entrance', 'ntun-general-pretest']);
  const onLastDay = computeP6PretestApplyPopupItems('P6', DEFAULT_PRETEST_VENUES, [], '2027-02-12');
  assert.deepEqual(onLastDay.map((i) => [i.id, i.daysLeft]), [['ntun-general-pretest', 0]]);
  assert.deepEqual(computeP6PretestApplyPopupItems('P6', DEFAULT_PRETEST_VENUES, [], '2027-02-13'), []);
});

/* ---------- เตือนกรอกเลขที่นั่งตั้งแต่ 8 ม.ค. ---------- */
check('เตือนเลขที่นั่ง O-NET เริ่ม 8 ม.ค. เฉพาะ ป.6 และหายเมื่อกรอกแล้ว', () => {
  const before = computeExamTimeline('P6', { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2027-01-07'));
  assert.equal(computeVenueReminders(before, DEFAULT_PRETEST_VENUES, []).some((r) => r.venueId === 'ONET'), false);
  const onDay = computeExamTimeline('P6', { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2027-01-08'));
  assert.equal(computeVenueReminders(onDay, DEFAULT_PRETEST_VENUES, []).some((r) => r.venueId === 'ONET'), true);
  assert.equal(
    computeVenueReminders(onDay, DEFAULT_PRETEST_VENUES, [
      { venueId: 'ONET', applied: true, paid: false, seatNumber: '12345' },
    ]).some((r) => r.venueId === 'ONET'),
    false
  );
  // ป.5 เส้นเวลาเลื่อนปี: พ้นวันประกาศของรุ่นตัวเองก็ต้องไม่เตือน (ปฏิทินเป็นของ ป.6)
  const p5 = computeExamTimeline('P5', { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2028-01-09'));
  assert.deepEqual(computeVenueReminders(p5, DEFAULT_PRETEST_VENUES, []), []);
});

check('เตือนใกล้ปิดรับสมัครพรีเทสภายใน 7 วัน และเตือนเลขที่นั่งสนามที่สมัครแล้ว', () => {
  const tl = computeExamTimeline('P6', { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2027-01-16'));
  const reminders = computeVenueReminders(tl, DEFAULT_PRETEST_VENUES, []);
  assert.ok(reminders.some((r) => r.venueId === 'ntun-ep' && r.messageTh.includes('ปิดรับสมัคร')));
  const tl2 = computeExamTimeline('P6', { pretestVenues: DEFAULT_PRETEST_VENUES }, at('2027-01-20'));
  const seatReminders = computeVenueReminders(tl2, DEFAULT_PRETEST_VENUES, [
    { venueId: 'ntun-ep', applied: true, paid: true },
  ]);
  assert.ok(seatReminders.some((r) => r.venueId === 'ntun-ep' && r.messageTh.includes('เลขที่นั่ง')));
});

/* ---------- แผนรายวัน ป.6 ---------- */
const baseInput = {
  dailyDone: false,
  weakQuestionsDone: 0,
  foundationTodayBySubject: {},
  timedDoneThisWeekend: false,
  subjectStats: [
    { subject: 'math', attempted: 40, accuracy: 80 },
    { subject: 'science', attempted: 40, accuracy: 45 },
    { subject: 'english', attempted: 40, accuracy: 70 },
  ],
};

check('วันธรรมดา Daily20 → จุดอ่อน10 → พื้นฐานคิดสนุก 1 ด่านวิชาอ่อนสุด รวม 25 นาที', () => {
  const plan = buildP6DailyPlan({ ...baseInput, dateKey: '2027-01-04' }); // จันทร์
  assert.equal(plan.weekend, false);
  assert.deepEqual(plan.steps.map((s) => s.key), ['daily', 'weak', 'foundation']);
  assert.equal(plan.totalMinutes, 25);
  assert.equal(plan.focusSubject, 'science');
  assert.equal(plan.steps[2].subject, 'science');
  assert.ok(plan.steps[0].titleTh.includes('20'));
  assert.ok(plan.steps[1].titleTh.includes('10'));
});

check('สุดสัปดาห์ Daily → ชุดจับเวลา → จุดอ่อน10', () => {
  const plan = buildP6DailyPlan({ ...baseInput, dateKey: '2027-01-02' }); // เสาร์
  assert.equal(plan.weekend, true);
  assert.deepEqual(plan.steps.map((s) => s.key), ['daily', 'timed', 'weak']);
});

check('โบนัสไม่เพิ่มขั้นบังคับและไม่เพิ่มเป้าพรุ่งนี้', () => {
  const plain = buildP6DailyPlan({ ...baseInput, dateKey: '2027-01-04' });
  const bonus = buildP6DailyPlan({ ...baseInput, dateKey: '2027-01-04', bonusSetsToday: 2 });
  assert.equal(bonus.requiredSteps, plain.requiredSteps);
  assert.equal(bonus.totalMinutes, plain.totalMinutes);
  assert.ok(bonus.bonusNoteTh.includes('เป้าหลักพรุ่งนี้ยังเท่าเดิม'));
});

check('สนามใกล้สุดไม่หายหลัง 31 ม.ค. (พรีเทสห้องปกติ → ม.1 ทั้ง 3 รอบ)', () => {
  const feb1 = buildP6DailyPlan({ ...baseInput, dateKey: '2027-02-01' });
  assert.equal(feb1.nearestExam?.dateKey, '2027-02-14');
  assert.equal(feb1.nearestExam?.daysLeft, 13);
  assert.equal(buildP6DailyPlan({ ...baseInput, dateKey: '2027-02-15' }).nearestExam?.dateKey, '2027-02-27');
  assert.equal(buildP6DailyPlan({ ...baseInput, dateKey: '2027-02-28' }).nearestExam?.dateKey, '2027-03-06');
  assert.equal(buildP6DailyPlan({ ...baseInput, dateKey: '2027-03-07' }).nearestExam?.dateKey, '2027-03-27');
  assert.equal(buildP6DailyPlan({ ...baseInput, dateKey: '2027-03-28' }).nearestExam, null);
});

check('วิชาอ่อนสุดนอกกลุ่มพื้นฐานคิดสนุก: ข้อความบอกเหตุผล ไม่หลอกว่าเป็นวิชาอ่อนสุด', () => {
  const plan = buildP6DailyPlan({
    ...baseInput,
    dateKey: '2027-01-04',
    subjectStats: [
      { subject: 'thai', attempted: 40, accuracy: 30 },
      { subject: 'math', attempted: 40, accuracy: 80 },
    ],
  });
  assert.equal(plan.focusSubject, 'thai');
  assert.equal(plan.steps[2].subject, 'math');
  assert.ok(plan.steps[2].detailTh.includes('ภาษาไทย'));
});

/* ---------- คอมโพเนนต์: ปิดปฏิทิน ป.4/ป.5 สนิท ---------- */
const readSrc = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

check('การ์ดปฏิทินทางการ: ป.4/ป.5 ไม่แสดงเลย แอดมินใช้ forceShow ได้', () => {
  const src = readSrc('../src/components/OfficialExamCalendar2570Card.tsx');
  assert.ok(src.includes('if (!isCurrentP6Cohort && !forceShow) return null;'));
  assert.ok(src.includes('forceShow?: boolean'));
});

check('GovernanceBanner: ป.4/ป.5 ไม่ดึงสนาม/เช็กลิสต์ ไม่คำนวณเส้นเวลา มีช่องเลขที่นั่ง O-NET', () => {
  const src = readSrc('../src/components/GovernanceBanner.tsx');
  assert.ok(src.includes("data.gate.grade.effectiveGrade === 'P6' || data.gate.isExemptRole"));
  assert.ok(src.includes('const timeline = showExamCalendar'));
  assert.ok(src.includes("checklist.find((c) => c.venueId === 'ONET')"));
  assert.ok(!src.includes('พรีเทสสองสนามนี้'));
  // polling เรื่อง C: cadence governance 60 วิผ่าน panelPolling มี gate พักเมื่อซ่อน
  assert.ok(src.includes('PANEL_POLL_INTERVAL_MS.governance'));
  assert.ok(src.includes('shouldPollPanel'));
});

console.log(`\nPASS ${passed} checks`);
