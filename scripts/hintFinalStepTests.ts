import assert from 'node:assert/strict';
import { hintLeaksFinalFormula, sanitizeHintText } from '../src/lib/hintSafety.ts';
import { deriveThreeStepHints } from '../src/lib/ruleAnswerGrader.ts';

// Queue question from the user screenshot: final hint must not hand over
// the substituted formula.
const queuePrompt =
  'นักเรียนเข้าแถวเรียงเดี่ยวเพื่อซื้ออาหาร หากมุกยืนอยู่เป็นคนที่ 14 เมื่อนับจากหัวแถว และเป็นคนที่ 19 เมื่อนับจากท้ายแถว แถวนี้มีนักเรียนทั้งหมดกี่คน';
assert.equal(hintLeaksFinalFormula(queuePrompt, 'ขั้นสุดท้ายคำนวณ 14 + 19 − 1'), true);
assert.equal(hintLeaksFinalFormula(queuePrompt, 'หากนำ 14 + 19 โดยตรง ตัวของมุกจะถูกนับกี่ครั้ง'), true);
const queueSafe = sanitizeHintText(queuePrompt, 'ขั้นสุดท้ายคำนวณ 14 + 19 − 1', 'aptitude', 2);
assert.ok(queueSafe.includes('คนนับซ้ำคือใคร'));
assert.ok(!queueSafe.includes('14'));
assert.ok(!queueSafe.includes('19'));

// Math: restating the whole expression is the final calculation.
const mathPrompt = 'หาค่าของ 25 + 15 × 2';
assert.equal(hintLeaksFinalFormula(mathPrompt, 'ทำคูณก่อน: 15 × 2 แล้วบวก 25'), true);
assert.ok(!sanitizeHintText(mathPrompt, 'คำนวณ 25 + 15 × 2', 'math', 2).includes('25'));

// English word problem with prices.
const englishPrompt = 'A book costs 55 baht and a pen costs 35 baht. How much change from 100 baht?';
assert.equal(hintLeaksFinalFormula(englishPrompt, 'บวกราคา 55 + 35 = 90 แล้วลบจาก 100 บาท'), true);
assert.ok(sanitizeHintText(englishPrompt, '55 + 35', 'english', 2).includes('บริบท'));

// Science speed substitution.
const sciencePrompt = 'รถวิ่งได้ระยะทาง 60 กิโลเมตรในเวลา 1 ชั่วโมง อัตราเร็วเฉลี่ยเป็นเท่าใด';
assert.equal(hintLeaksFinalFormula(sciencePrompt, 'แทนตัวเลข ระยะทาง 60 กิโลเมตร หารด้วยเวลา 1 ชั่วโมง'), false);
assert.equal(hintLeaksFinalFormula(sciencePrompt, 'คำนวณ 60 ÷ 1'), true);

// Safe method hints, fractions, times and ranges stay untouched.
assert.equal(
  sanitizeHintText(queuePrompt, 'ลองวาดแถวและทำเครื่องหมายตำแหน่งของมุกจากทั้งสองด้าน', 'aptitude', 0),
  'ลองวาดแถวและทำเครื่องหมายตำแหน่งของมุกจากทั้งสองด้าน'
);
assert.equal(hintLeaksFinalFormula('เศษส่วน 3/4 ของ 20 คือเท่าไร', 'ลองคูณทั้งตัวเศษและตัวส่วนของ 3/4 ด้วยจำนวนนับเดียวกัน'), false);
assert.equal(
  hintLeaksFinalFormula('ห้องสมุดเปิด 13:00–15:30 น. เปิดกี่ชั่วโมง', 'ตรวจสอบช่วงเวลา 13:00–15:30 ก่อน'),
  false
);

// Combined 3-step hint: only the leaking segment is replaced.
const combined = sanitizeHintText(
  queuePrompt,
  'ขั้นที่ 1: วาดแถว | ขั้นที่ 2: ดูคนนับซ้ำ | ขั้นที่ 3: คำนวณ 14 + 19 − 1',
  'aptitude'
);
assert.ok(combined.includes('ขั้นที่ 1: วาดแถว'));
assert.ok(!combined.includes('14 + 19'));

// deriveThreeStepHints sanitises stored steps at render time.
const derived = deriveThreeStepHints({
  question: queuePrompt,
  subject: 'aptitude',
  topic: 'ตรรกะการจัดแถว',
  subtopic: 'ตำแหน่งในแถวตรง',
  hint: '',
  hints: ['วาดแถว', 'ดูคนนับซ้ำ', 'ขั้นสุดท้ายคำนวณ 14 + 19 − 1'],
});
assert.equal(derived[0], 'วาดแถว');
assert.ok(derived[2].includes('คนนับซ้ำคือใคร'));
assert.ok(!derived.join(' ').includes('14 + 19'));

console.log('hintFinalStepTests: PASS');
