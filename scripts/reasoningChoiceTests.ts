/**
 * Reasoning-choice step tests (rev.13).
 * Run: tsx scripts/reasoningChoiceTests.ts  (also part of `npm test`)
 */
import assert from 'node:assert/strict';
import {
  buildReasoningOptions,
  classifyReasoningOutcome,
  isMemorisationQuestion,
  isReasoningChoiceEligible,
  resolveReasoningCorrect,
  summarizeReasoningOutcomes,
} from '../src/lib/reasoningChoice';
import type { ExamModeType, Question } from '../src/types/exam';
import { CURATED_M1_EXPANSION_120 } from '../server/questionBank/curatedM1Expansion120.ts';
import { SAFE_HINT_OVERRIDES, sanitizeHint } from '../server/questionBank/hintOverrides.ts';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

function q(partial: Partial<Question>): Question {
  return {
    id: 'test-q',
    code: 'TEST',
    subject: 'math',
    topic: '',
    subtopic: '',
    difficulty: 'NORMAL',
    question: '',
    choices: ['', '', '', ''],
    hint: '',
    recommendedSeconds: 60,
    active: true,
    illustration_type: 'none',
    ...partial,
  };
}

/* Examples from the user's screenshots */
const circleQ = q({
  subject: 'math',
  topic: 'วงกลม',
  subtopic: 'พื้นที่วงกลม',
  question: 'วงกลมมีรัศมี 7 เซนติเมตร มีพื้นที่เท่าใด (กำหนด π ≈ 22/7)',
  choices: ['154 ตารางเซนติเมตร', '44 ตารางเซนติเมตร', '49 ตารางเซนติเมตร', '22 ตารางเซนติเมตร'],
  correctIndex: 0,
});
const discountQ = q({
  subject: 'math',
  topic: 'ร้อยละ',
  subtopic: 'ส่วนลด',
  question: 'เสื้อราคา 800 บาท ลดราคา 25% จะต้องจ่ายเงินกี่บาท',
  choices: ['600 บาท', '200 บาท', '775 บาท', '825 บาท'],
  correctIndex: 0,
});
const mothersDayQ = q({
  subject: 'social',
  topic: 'วันสำคัญ',
  subtopic: 'วันแม่แห่งชาติ',
  question: 'วันแม่แห่งชาติตรงกับวันที่เท่าใด',
  choices: ['12 สิงหาคม', '5 ธันวาคม', '13 เมษายน', '1 มกราคม'],
  correctIndex: 0,
});

check('only practice and daily_pretest are eligible modes', () => {
  const forbidden: ExamModeType[] = [
    'exam',
    'full_mock',
    'speed',
    'adaptive',
    'weak_point',
    'wrong_book',
    'learning',
  ];
  for (const mode of forbidden) {
    assert.equal(isReasoningChoiceEligible(mode, circleQ), false, mode);
    assert.equal(isReasoningChoiceEligible(mode, discountQ), false, mode);
  }
  assert.equal(isReasoningChoiceEligible('practice', circleQ), true);
  assert.equal(isReasoningChoiceEligible('daily_pretest', circleQ), true);
  assert.equal(isReasoningChoiceEligible('practice', discountQ), true);
  assert.equal(isReasoningChoiceEligible('daily_pretest', discountQ), true);
});

check('memorisation questions skip the step (Mother\'s Day etc.)', () => {
  assert.equal(isMemorisationQuestion(mothersDayQ), true);
  assert.equal(isReasoningChoiceEligible('practice', mothersDayQ), false);
  assert.equal(isReasoningChoiceEligible('daily_pretest', mothersDayQ), false);

  const memorisation: Array<Partial<Question>> = [
    { subject: 'thai', topic: 'ลักษณะนาม', question: 'ช้างหนึ่งตัวใช้ลักษณะนามว่าอะไร' },
    { subject: 'thai', topic: 'ราชาศัพท์', question: 'คำราชาศัพท์ของคำว่า กิน คือข้อใด' },
    { subject: 'thai', topic: 'สำนวนไทย', question: 'สำนวน "น้ำขึ้นให้รีบตัก" หมายความว่าอย่างไร' },
    { subject: 'english', topic: 'Vocabulary', question: 'คำศัพท์ "brave" แปลว่าอะไร' },
    { subject: 'social', topic: 'ภูมิศาสตร์', question: 'เมืองหลวงของประเทศญี่ปุ่นคือเมืองใด' },
    { subject: 'social', topic: 'วันสำคัญ', question: 'วันพ่อแห่งชาติตรงกับวันที่ 5 ธันวาคมของทุกปี ใช่หรือไม่' },
  ];
  for (const m of memorisation) {
    assert.equal(isReasoningChoiceEligible('practice', q(m)), false, JSON.stringify(m));
    assert.equal(isReasoningChoiceEligible('daily_pretest', q(m)), false, JSON.stringify(m));
  }
});

check('structured question types skip (they carry their own reason step)', () => {
  for (const questionType of ['step_fill', 'matching', 'ordering', 'answer_reason'] as const) {
    assert.equal(
      isReasoningChoiceEligible('practice', q({ ...circleQ, questionType })),
      false,
      questionType
    );
  }
});

check('circle-area options: method only, no 154 / no correct-choice text', () => {
  const options = buildReasoningOptions(circleQ, 'session-a:circle');
  assert.equal(options.length, 4);
  assert.equal(options.filter((o) => o.isCorrect).length, 1);
  const correct = options.find((o) => o.isCorrect)!;
  assert.match(correct.text, /สูตรพื้นที่วงกลม/);
  assert.match(correct.text, /ยกกำลังสอง/);
  for (const opt of options) {
    assert.ok(!opt.text.includes('154'), opt.text);
    assert.ok(!/[0-9๐-๙]/.test(opt.text), `digits leaked: ${opt.text}`);
    assert.ok(!opt.text.includes(circleQ.choices[0]), opt.text);
  }
});

check('percent-discount options: method only, no 600/200 result', () => {
  const options = buildReasoningOptions(discountQ, 'session-a:discount');
  assert.equal(options.length, 4);
  const correct = options.find((o) => o.isCorrect)!;
  assert.match(correct.text, /หาส่วนลดจากราคาเต็มก่อน/);
  assert.match(correct.text, /ลบออกจากราคาเต็ม/);
  for (const opt of options) {
    assert.ok(!opt.text.includes('600'), opt.text);
    assert.ok(!opt.text.includes('200'), opt.text);
    assert.ok(!/[0-9๐-๙]/.test(opt.text), `digits leaked: ${opt.text}`);
    assert.ok(!opt.text.includes(discountQ.choices[0]), opt.text);
  }
});

check('common-topic templates resolve to their template ids', () => {
  const cases: Array<[Partial<Question>, string]> = [
    [{ topic: 'วงกลม', question: 'วงกลมรัศมี 7 ซม. เส้นรอบวงยาวเท่าใด' }, 'circle_circumference'],
    [{ topic: 'ห.ร.ม. และ ค.ร.น.', question: 'ห.ร.ม. ของ 12 และ 18 คือเท่าใด' }, 'gcd_lcm'],
    [{ topic: 'เศษส่วน', question: 'เศษส่วน 1/2 + 1/3 เท่ากับเท่าใด' }, 'fraction'],
    [{ topic: 'สมการ', question: 'ถ้า x + 5 = 12 แล้ว x มีค่าเท่าใด' }, 'equation'],
    [{ topic: 'อัตราเร็ว', question: 'รถวิ่งระยะทาง 120 กิโลเมตร ใช้เวลา 2 ชั่วโมง อัตราเร็วเท่าใด' }, 'ratio_speed'],
    [{ topic: 'อนุกรม', question: 'อนุกรม 2, 4, 8, 16 พจน์ถัดไปคือเท่าใด' }, 'sequence_pattern'],
    [
      { subject: 'science', topic: 'โซ่อาหาร', question: 'ในโซ่อาหาร พลังงานถ่ายทอดจากผู้ผลิตไปยังผู้บริโภคอย่างไร' },
      'food_chain',
    ],
    [
      { subject: 'science', topic: 'การทดลอง', question: 'การทดลองปลูกพืชโดยเปลี่ยนปริมาณแสง ตัวแปรต้นคืออะไร' },
      'science_experiment',
    ],
    [
      // ลำดับ wording must not pull a food-chain question into sequence_pattern
      {
        subject: 'science',
        topic: 'ระบบนิเวศ',
        question: 'ในโซ่อาหาร หากผู้บริโภคลำดับหนึ่งลดจำนวนลง จะเกิดผลอย่างไร',
      },
      'food_chain',
    ],
    [
      { subject: 'english', topic: 'Grammar: Present Simple Tense', question: 'She ___ to school every day.' },
      'english_present_simple',
    ],
  ];
  for (const [partial, templateId] of cases) {
    const question = q(partial);
    assert.equal(isReasoningChoiceEligible('practice', question), true, templateId);
    const options = buildReasoningOptions(question, `seed:${templateId}`);
    assert.equal(options[0].templateId, templateId);
    assert.equal(options.length, 4);
    assert.equal(options.filter((o) => o.isCorrect).length, 1);
    for (const opt of options) {
      assert.ok(!/[0-9๐-๙]/.test(opt.text), `${templateId} digits leaked: ${opt.text}`);
    }
  }
});

check('deterministic shuffle: same seed same order, different seeds vary', () => {
  const a = buildReasoningOptions(circleQ, 'session-1:q1').map((o) => o.id);
  const b = buildReasoningOptions(circleQ, 'session-1:q1').map((o) => o.id);
  assert.deepEqual(a, b);
  const orders = new Set(
    Array.from({ length: 24 }, (_, i) =>
      buildReasoningOptions(circleQ, `session-${i}:q1`)
        .map((o) => o.text)
        .join('|')
    )
  );
  assert.ok(orders.size > 1, 'expected different seeds to produce different orders');
});

check('stored record carries no correctness and resolves back', () => {
  const seed = 'session-9:q9';
  const options = buildReasoningOptions(discountQ, seed);
  const correct = options.find((o) => o.isCorrect)!;
  const wrong = options.find((o) => !o.isCorrect)!;
  const record = { optionId: correct.id, templateId: correct.templateId, chosenAt: '2026-12-30T00:00:00.000Z' };
  assert.ok(!('isCorrect' in record));
  assert.ok(!/correct/i.test(record.optionId));
  assert.equal(resolveReasoningCorrect(discountQ, seed, record), true);
  assert.equal(
    resolveReasoningCorrect(discountQ, seed, { ...record, optionId: wrong.id }),
    false
  );
  assert.equal(resolveReasoningCorrect(discountQ, seed, null), null);
});

check('classify: รู้จริง / เดาถูก / ผิด', () => {
  assert.equal(classifyReasoningOutcome(true, true), 'known');
  assert.equal(classifyReasoningOutcome(true, false), 'guessed');
  assert.equal(classifyReasoningOutcome(false, true), 'wrong');
  assert.equal(classifyReasoningOutcome(false, false), 'wrong');
  assert.deepEqual(
    summarizeReasoningOutcomes([
      { answerCorrect: true, reasoningCorrect: true },
      { answerCorrect: true, reasoningCorrect: false },
      { answerCorrect: false, reasoningCorrect: true },
      { answerCorrect: false, reasoningCorrect: false },
    ]),
    { total: 4, known: 1, guessed: 1, wrong: 2, methodCorrect: 2 }
  );
});

check('real bank sample: eligible options never contain the correct choice or its numbers', () => {
  const eligible = CURATED_M1_EXPANSION_120.filter((question) =>
    isReasoningChoiceEligible('practice', question)
  );
  assert.ok(eligible.length >= 10, `expected a usable sample, got ${eligible.length}`);
  let checkedNumeric = 0;
  for (const question of eligible) {
    const options = buildReasoningOptions(question, `bank:${question.id}`);
    assert.equal(options.length, 4, question.id);
    const correctChoice = question.choices[question.correctIndex];
    const numericTokens = correctChoice.replace(/,/g, '').match(/[0-9]+(?:\.[0-9]+)?/g) ?? [];
    for (const opt of options) {
      assert.ok(!/[0-9๐-๙]/.test(opt.text), `${question.id} digits leaked: ${opt.text}`);
      if (correctChoice.trim().length >= 3) {
        assert.ok(
          !opt.text.includes(correctChoice.trim()),
          `${question.id} correct choice leaked: ${opt.text}`
        );
      }
      for (const token of numericTokens) {
        assert.ok(!opt.text.includes(token), `${question.id} number ${token} leaked`);
        checkedNumeric += 1;
      }
    }
  }
  console.log(
    `  (bank sample: ${eligible.length}/${CURATED_M1_EXPANSION_120.length} eligible, ${checkedNumeric} numeric-token checks)`
  );
});

check('non-reasoning recall-style questions stay out via the generic gate', () => {
  const recall: Array<Partial<Question>> = [
    { subject: 'science', topic: 'ร่างกายมนุษย์', question: 'อวัยวะใดทำหน้าที่สูบฉีดเลือด' },
    { subject: 'english', topic: 'Daily life', question: 'Which one is a fruit?' },
    { subject: 'thai', topic: 'วรรณคดี', question: 'ตัวละครเอกในเรื่องสังข์ทองคือใคร' },
    { subject: 'social', topic: 'ประวัติศาสตร์', question: 'อาณาจักรสุโขทัยก่อตั้งในสมัยใด' },
  ];
  for (const r of recall) {
    assert.equal(isReasoningChoiceEligible('practice', q(r)), false, JSON.stringify(r));
  }
});

check('subject-specific templates for math/science/thai/social/aptitude', () => {
  const cases: Array<[Partial<Question>, string]> = [
    [{ subject: 'math', topic: 'ร้อยละ', question: 'ซื้อของต้นทุน 400 บาท ขายได้กำไรร้อยละ 20 ขายราคาเท่าใด' }, 'math_profit_loss'],
    [{ subject: 'science', topic: 'การทดลอง', question: 'ทดลองปลูกพืช เปลี่ยนปริมาณแสง ตัวแปรต้นคืออะไร' }, 'science_experiment'],
    [{ subject: 'thai', topic: 'การอ่าน', question: 'ข้อใดเป็นข้อเท็จจริงและข้อใดเป็นข้อคิดเห็น' }, 'thai_fact_opinion'],
    [{ subject: 'social', topic: 'เศรษฐศาสตร์', question: 'เมื่อสินค้ามีน้อยกว่าปกติ ราคาในตลาดจะเปลี่ยนอย่างไร' }, 'social_economics_market'],
    [{ subject: 'aptitude', topic: 'อุปมาอุปไมย', question: 'ครู : โรงเรียน :: แพทย์ : ?' }, 'aptitude_analogy'],
    [{ subject: 'social', topic: 'ภูมิศาสตร์', question: 'แผนที่มาตราส่วน 1 เซนติเมตร ต่อ 10 กิโลเมตร ระยะจริงเท่าใด' }, 'social_geography_map'],
  ];
  for (const [partial, templateId] of cases) {
    const question = q(partial);
    assert.equal(isReasoningChoiceEligible('practice', question), true, templateId);
    const options = buildReasoningOptions(question, `seed:${templateId}`);
    assert.equal(options[0].templateId, templateId);
    for (const opt of options) {
      assert.ok(!/[0-9๐-๙]/.test(opt.text), `${templateId} digits leaked: ${opt.text}`);
    }
  }
});

check('cross-subject guard: social consumer/producer never hits food_chain', () => {
  const socialQ = q({
    subject: 'social',
    topic: 'เศรษฐศาสตร์',
    question: 'ผู้บริโภคและผู้ผลิตในตลาดสัมพันธ์กันอย่างไรเมื่อราคาสินค้าเปลี่ยน',
  });
  assert.notEqual(buildReasoningOptions(socialQ, 'seed:x')[0].templateId, 'food_chain');
  const saltQ = q({
    subject: 'science',
    topic: 'สารละลาย',
    question: 'น้ำเค็มกับน้ำจืดมีสัดส่วนเกลือต่างกันอย่างไร',
  });
  assert.notEqual(buildReasoningOptions(saltQ, 'seed:y')[0].templateId, 'ratio_speed');
});

check('safe hint overrides: 43 known leaks replaced, future leaks fall back', () => {
  assert.equal(Object.keys(SAFE_HINT_OVERRIDES).length, 43);
  const leaked = sanitizeHint('q-soc-012', 'ตามรัฐธรรมนูญระบุไว้ 12 ปี', '12 ปี', 'social');
  assert.ok(!leaked.includes('12 ปี'));
  const future = sanitizeHint('q-unknown', 'คำตอบคือ สีแดงสด', 'สีแดงสด', 'aptitude');
  assert.ok(!future.includes('สีแดงสด'));
  const clean = sanitizeHint('q-unknown', 'ลองแยกเงื่อนไขของโจทย์ก่อน', 'สีแดงสด', 'aptitude');
  assert.equal(clean, 'ลองแยกเงื่อนไขของโจทย์ก่อน');
  for (const [id, hint] of Object.entries(SAFE_HINT_OVERRIDES)) {
    assert.ok(hint.length > 10, id);
  }
});

console.log(`\nreasoningChoiceTests: ${passed} checks passed`);
