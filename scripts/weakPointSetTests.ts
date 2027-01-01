import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { averageAnsweredSeconds } from '../src/lib/questionTimer';
import { pieChartDiagram } from '../server/questionBank/questionIllustrationEnricher';

// Screenshot case: Q1 48s, Q2 54s answered, Q3 28s in progress.
// Average per answered question is 51, not elapsed(122)/2 = 61.
assert.equal(
  averageAnsweredSeconds([
    { answered: true, timeSpentSec: 48 },
    { answered: true, timeSpentSec: 54 },
    { answered: false, timeSpentSec: 28 },
  ]),
  51
);
assert.equal(averageAnsweredSeconds([{ answered: false, timeSpentSec: 28 }]), 0);
assert.equal(averageAnsweredSeconds([]), 0);

// Pie chart from the exact screenshot question.
const pie = pieChartDiagram({
  subject: 'math',
  topic: 'สถิติและแผนภูมิวงกลม',
  subtopic: 'อ่านแผนภูมิรูปวงกลม',
  question:
    'แผนภูมิรูปวงกลมแสดงงานอดิเรกของนักเรียน 360 คน พบว่า อ่านหนังสือ 35%, เล่นกีฬา 30%, วาดภาพ 20% และที่เหลือเล่นดนตรี มีนักเรียนเล่นดนตรีกี่คน',
  illustration_type: 'none',
  illustration_data: null,
} as never);
assert.ok(pie, 'pie diagram must be produced');
assert.equal(pie.type, 'chart_table');
assert.equal(pie.data.kind, 'pie');
const slices = pie.data.slices as Array<{ label: string; pct: number; isUnknown?: boolean }>;
assert.deepEqual(
  slices.map((s) => [s.label, s.pct, Boolean(s.isUnknown)]),
  [
    ['อ่านหนังสือ', 35, false],
    ['เล่นกีฬา', 30, false],
    ['วาดภาพ', 20, false],
    ['เล่นดนตรี', 15, true],
  ]
);
// Remainder percent/count must not be printed in rows/caption.
const rows = pie.data.rows as string[][];
assert.equal(rows[3][1], '?%');
assert.ok(!JSON.stringify(rows).includes('15%'));
assert.equal(pie.data.totalLabel, 'ทั้งหมด 360 คน');

// Other real bank shapes.
const pie2 = pieChartDiagram({
  subject: 'math', topic: 'แผนภูมิรูปวงกลม', subtopic: '',
  question: 'แผนภูมิรูปวงกลมแสดงรายจ่ายประจำเดือนของครอบครัวหนึ่งรวม 24,000 บาท แบ่งเป็นค่าอาหาร 35% ค่าที่พัก 25% ค่าเล่าเรียน 15% ค่าเดินทาง 10% และที่เหลือเป็นเงินออม ครอบครัวนี้ออมเงินเดือนละกี่บาท',
  illustration_type: 'none', illustration_data: null,
} as never);
assert.ok(pie2);
const slices2 = pie2.data.slices as Array<{ label: string; pct: number; isUnknown?: boolean }>;
assert.equal(slices2.length, 5);
assert.equal(slices2[4].pct, 15);
assert.equal(slices2[4].isUnknown, true);

// Single-percent pie question falls back (no invented slices).
assert.equal(
  pieChartDiagram({
    subject: 'math', topic: 'แผนภูมิวงกลม', subtopic: '',
    question: 'แผนภูมิรูปวงกลมแสดงงานอดิเรกของนักเรียน ป.6 จำนวน 200 คน พบว่านักเรียนที่ชอบอ่านหนังสือคิดเป็น 35% มีนักเรียนชอบอ่านหนังสือกี่คน',
    illustration_type: 'none', illustration_data: null,
  } as never),
  null
);

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
// Weak-point set tops up to the promised count; wrong-book never does.
const store = read('server/secureQuestionStore.ts');
assert.ok(store.includes("params.mode === 'weak_point'"));
assert.ok(store.includes('ordered.length < safeCount'));
assert.ok(!store.includes("params.mode === 'wrong_book' || params.mode === 'practice'"));
// Title retitled to the real delivered count.
const routes = read('server/secureExamRoutes.ts');
assert.ok(routes.includes('จัดได้ ${sessionTotalQuestions} ข้อจากคลังที่เปิดใช้'));
// Pie renderer + printable pie exist; remainder drawn as '?'.
const illus = read('src/components/QuestionIllustration.tsx');
assert.ok(illus.includes('renderPieChartSvg'));
assert.ok(illus.includes("sl.isUnknown ? '?'"));
assert.ok(read('src/lib/printableExamBuilder.ts').includes("d.kind === 'pie'"));
// Missing-voice badge only after pressing play.
const audio = read('src/components/ThaiAudioBar.tsx');
assert.ok(audio.includes('const isMissingVoice = missingNotice;'));
assert.ok(!audio.includes("voiceState === 'missing' || missingNotice"));
// Navigator labels: set time vs break time are unambiguous, avg label honest.
const runner = read('src/components/ExamRunner.tsx');
assert.ok(runner.includes('เวลาทำทั้งชุด'));
assert.ok(runner.includes('เวลาพักรวม (ไม่นับทำข้อสอบ)'));
assert.ok(runner.includes('เวลาเฉลี่ยข้อที่ตอบแล้ว'));
assert.ok(runner.includes('averageAnsweredSeconds('));

console.log('weakPointSetTests: PASS');
