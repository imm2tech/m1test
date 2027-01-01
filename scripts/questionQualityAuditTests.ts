import assert from 'node:assert';
import { runAcademicQualityControlAudit } from '../server/academicQcValidator.ts';
import {
  dedupeQuestionsForDelivery,
  shuffleChoicesForDelivery,
} from '../server/secureQuestionStore.ts';
import { sanitizeHint } from '../server/questionBank/hintOverrides.ts';
import type { ProtectedQuestion } from '../src/types/exam.ts';

// Regression tests for the 2027-01-01 question-bank quality audit fixes.
// Synthetic items only; no bank content is changed by these tests.

function makeQuestion(overrides: Partial<ProtectedQuestion>): ProtectedQuestion {
  return {
    id: 'test-q',
    code: 'TEST-Q',
    subject: 'math',
    topic: 'เศษส่วน',
    subtopic: 'เศษส่วน',
    difficulty: 'NORMAL',
    gradeLevel: 'P5',
    question: 'จำนวนในข้อใดมีค่ามากที่สุดในบรรดาจำนวนต่อไปนี้ทั้งหมด',
    choices: ['1/2', '0.4', '30%', '1/5'],
    correctIndex: 0,
    explanation: 'คิดก่อน: แปลงทุกจำนวนเป็นทศนิยม\nคำตอบ: 1/2',
    hint: 'แปลงเศษส่วนและร้อยละให้เป็นทศนิยมก่อนเปรียบเทียบ',
    recommendedSeconds: 60,
    active: true,
    illustration_type: 'none',
    ...overrides,
  } as ProtectedQuestion;
}

function flagsOf(q: ProtectedQuestion): string[] {
  const { results } = runAcademicQualityControlAudit([q]);
  return results[0].flags;
}

// 1. Percent choice equivalent to a fraction choice is flagged (85% == 17/20),
//    even though the correct answer itself is unique.
{
  const flags = flagsOf(
    makeQuestion({ choices: ['7/8', '0.865', '85%', '17/20'], explanation: 'คิดก่อน: แปลงเป็นทศนิยม\nคำตอบ: 7/8' })
  );
  assert.ok(
    flags.some((f) => f.includes('same numerical value')),
    `percent/fraction equivalence must be flagged, got: ${flags.join(' | ')}`
  );
}

// 2. Same number with different units is NOT an equivalent-choice collision.
{
  const flags = flagsOf(
    makeQuestion({
      question: 'เชือกเส้นหนึ่งยาวเท่าใดเมื่อวัดด้วยไม้บรรทัดมาตรฐานของห้องเรียน',
      choices: ['5 เมตร', '5 เซนติเมตร', '6 เมตร', '7 เมตร'],
      explanation: 'คิดก่อน: อ่านค่าจากไม้บรรทัด\nคำตอบ: 5 เมตร',
    })
  );
  assert.ok(
    !flags.some((f) => f.includes('same numerical value')),
    `different units must not collide, got: ${flags.join(' | ')}`
  );
}

// 3. Identical stem with different choice sets is flagged near-duplicate
//    (previously escaped because the exact key included illustration data).
{
  const a = makeQuestion({
    id: 'test-a',
    subject: 'thai',
    topic: 'คำราชาศัพท์',
    subtopic: 'คำราชาศัพท์',
    gradeLevel: 'P6',
    question: 'ข้อใดใช้คำสำหรับพระภิกษุสงฆ์ได้ถูกต้องทั้งหมด',
    choices: ['ถวายภัตตาหาร', 'ประชวร', 'บรรทม', 'สวรรคต'],
    explanation: 'คิดก่อน: แยกคำพระสงฆ์ออกจากราชาศัพท์\nคำตอบ: ถวายภัตตาหาร',
    hint: 'แยกคำสำหรับพระสงฆ์ออกจากคำสำหรับพระมหากษัตริย์',
  });
  const b = makeQuestion({
    id: 'test-b',
    subject: 'thai',
    topic: 'คำราชาศัพท์',
    subtopic: 'คำราชาศัพท์',
    gradeLevel: 'P5',
    question: 'ข้อใดใช้คำสำหรับ "พระภิกษุสงฆ์" ได้ถูกต้องทั้งหมด',
    choices: ['นิมนต์ ฉัน จังหัน', 'เสวย ประชวร', 'บรรทม สวรรคต', 'ประทับ เสด็จ'],
    explanation: 'คิดก่อน: แยกคำพระสงฆ์ออกจากราชาศัพท์\nคำตอบ: นิมนต์ ฉัน จังหัน',
    hint: 'แยกคำสำหรับพระสงฆ์ออกจากคำสำหรับพระมหากษัตริย์',
  });
  const { results } = runAcademicQualityControlAudit([a, b]);
  assert.ok(
    results[1].flags.some((f) => f.includes('Near-duplicate')),
    `same stem different choices must be flagged, got: ${results[1].flags.join(' | ')}`
  );
  assert.notEqual(results[1].status, 'REJECTED', 'same stem different choices is review, not hard block');
}

// 4. Superscript powers in explanations are not arithmetic errors (1+3 = 2²).
{
  const flags = flagsOf(
    makeQuestion({
      question: 'ผลบวกของจำนวนคี่ 25 จำนวนแรกมีค่าเท่าใดกันแน่',
      choices: ['600', '650', '1250', '625'],
      correctIndex: 3,
      explanation: 'คิดก่อน: สังเกตแบบรูป 1=1², 1+3=2², 1+3+5=3²\nคำตอบ: 625',
    })
  );
  assert.ok(
    !flags.some((f) => f.includes('arithmetic error')),
    `superscript pattern must not be an arithmetic error, got: ${flags.join(' | ')}`
  );
}

// 5. Hint containing the correct choice verbatim is flagged as a leak.
{
  const flags = flagsOf(
    makeQuestion({
      choices: ['ถวายภัตตาหาร', 'ประชวร', 'บรรทม', 'สวรรคต'],
      explanation: 'คิดก่อน: แยกคำพระสงฆ์ออกจากราชาศัพท์\nคำตอบ: ถวายภัตตาหาร',
      hint: 'คำตอบคือถวายภัตตาหารเพราะเป็นคำสำหรับพระสงฆ์',
    })
  );
  assert.ok(
    flags.some((f) => f.includes('answer leak')),
    `hint leak must be flagged, got: ${flags.join(' | ')}`
  );
}

// 6. Explanation final-answer line disagreeing with the marked choice is flagged.
{
  const flags = flagsOf(
    makeQuestion({ explanation: 'คิดก่อน: แปลงเป็นทศนิยม\nคำตอบ: 0.4' })
  );
  assert.ok(
    flags.some((f) => f.includes('does not match marked choice')),
    `final answer mismatch must be flagged, got: ${flags.join(' | ')}`
  );
}

// 7. Topic grade label disagreeing with gradeLevel is a critical topic error.
{
  const { results } = runAcademicQualityControlAudit([
    makeQuestion({ gradeLevel: 'P4', topic: 'เศษส่วน ป.6', subtopic: 'เศษส่วน ป.6' }),
  ]);
  assert.ok(
    results[0].flags.some((f) => f.includes('does not match question gradeLevel')),
    `grade mismatch must be flagged, got: ${results[0].flags.join(' | ')}`
  );
  assert.equal(results[0].status, 'REJECTED');
}

// 8. Near-duplicate scan covers items beyond the first 1,200 questions.
{
  const filler: ProtectedQuestion[] = Array.from({ length: 1300 }, (_, i) =>
    makeQuestion({
      id: `filler-${i}`,
      question: `โจทย์เฉพาะข้อที่ ${i} เกี่ยวกับการบวกเลข ${i} กับ ${i + 7} ได้ผลลัพธ์เท่าใด`,
      choices: [`${i + 7}`, `${i + 8}`, `${i + 9}`, `${i + 10}`],
      explanation: `คิดก่อน: บวกเลขตรง ๆ\nคำตอบ: ${i + 7}`,
      hint: 'บวกจำนวนทั้งสองเข้าด้วยกัน',
    })
  );
  const stem = 'นักเรียนต้องการทดสอบว่าแสงแดดมีผลต่อการเจริญเติบโตของต้นถั่วเขียวหรือไม่ควรจัดชุดทดลองอย่างไร';
  const late1 = makeQuestion({
    id: 'late-1',
    subject: 'science',
    topic: 'การทดลอง',
    subtopic: 'ตัวแปร',
    question: stem,
    choices: ['ชุดที่ได้รับแสงแดด', 'ชุดที่ไม่ได้รับแสง', 'ทั้งสองชุดเหมือนกัน', 'ไม่ต้องมีชุดควบคุม'],
    explanation: 'คิดก่อน: แยกตัวแปรต้นและตาม\nคำตอบ: ชุดที่ได้รับแสงแดด',
    hint: 'ตัวแปรต้นคือสิ่งที่จงใจเปลี่ยน',
  });
  const late2 = makeQuestion({
    id: 'late-2',
    subject: 'science',
    topic: 'การทดลอง',
    subtopic: 'ตัวแปร',
    question: `${stem}จึงสรุปได้`,
    choices: ['ชุดที่ได้รับแสงแดด', 'ชุดที่ไม่ได้รับแสง', 'ทั้งสองชุดเหมือนกัน', 'ไม่ต้องมีชุดควบคุม'],
    explanation: 'คิดก่อน: แยกตัวแปรต้นและตาม\nคำตอบ: ชุดที่ได้รับแสงแดด',
    hint: 'ตัวแปรต้นคือสิ่งที่จงใจเปลี่ยน',
  });
  const { results } = runAcademicQualityControlAudit([...filler, late1, late2]);
  const late2Result = results[results.length - 1];
  assert.ok(
    late2Result.flags.some((f) => f.includes('Near-duplicate') || f.includes('Exact duplicate')),
    `near-duplicate beyond index 1200 must be scanned, got: ${late2Result.flags.join(' | ')}`
  );
}


// 9. Automatic policy: equivalent choices quarantine even with legacy APPROVED.
{
  const { results } = runAcademicQualityControlAudit([
    makeQuestion({
      qcStatus: 'APPROVED',
      choices: ['7/8', '0.865', '85%', '17/20'],
      explanation: 'คิดก่อน: แปลงเป็นทศนิยม\nคำตอบ: 7/8',
    }),
  ]);
  assert.equal(results[0].automaticDecision, 'QUARANTINE');
  assert.equal(results[0].examEligible, false);
  assert.equal(results[0].practiceEligible, false);
}

// 10. Solver contradiction quarantines; solver proof opens important exams.
{
  const wrong = runAcademicQualityControlAudit([
    makeQuestion({
      question: '25 + 15 มีค่าเท่ากับข้อใด',
      choices: ['40', '35', '45', '50'],
      correctIndex: 1,
      explanation: 'คิดก่อน: บวกหลักหน่วยและหลักสิบ\nคำตอบ: 35',
      hint: 'บวกหลักหน่วยก่อนแล้วจึงบวกหลักสิบ',
    }),
  ]).results[0];
  assert.equal(wrong.automaticDecision, 'QUARANTINE');

  const right = runAcademicQualityControlAudit([
    makeQuestion({
      question: '25 + 15 มีค่าเท่ากับข้อใด',
      choices: ['40', '35', '45', '50'],
      correctIndex: 0,
      explanation: 'คิดก่อน: บวกหลักหน่วยและหลักสิบ\nคำตอบ: 40',
      hint: 'บวกหลักหน่วยก่อนแล้วจึงบวกหลักสิบ',
    }),
  ]).results[0];
  assert.equal(right.automaticDecision, 'EXAM_ELIGIBLE_DETERMINISTIC');
  assert.equal(right.examEligible, true);
}

// 11. Qualitative item with a warning is practice-only; clean multi-evidence
// qualitative item can enter important exams without a teacher label.
{
  const warned = runAcademicQualityControlAudit([
    makeQuestion({
      subject: 'thai',
      topic: 'คำราชาศัพท์',
      subtopic: 'คำราชาศัพท์',
      gradeLevel: 'P6',
      question: 'ข้อใดใช้คำสำหรับพระภิกษุสงฆ์ได้ถูกต้องทั้งหมด',
      choices: ['ถวายภัตตาหาร', 'ประชวร', 'บรรทม', 'สวรรคต'],
      explanation: 'คิดก่อน: แยกคำพระสงฆ์ออกจากราชาศัพท์\nคำตอบ: ถวายภัตตาหาร',
      hint: 'คำตอบคือถวายภัตตาหารเพราะเป็นคำสำหรับพระสงฆ์',
    }),
  ]).results[0];
  assert.equal(warned.automaticDecision, 'PRACTICE_ONLY');
  assert.equal(warned.practiceEligible, true);
  assert.equal(warned.examEligible, false);
  assert.ok(!sanitizeHint('test-q', 'คำตอบคือถวายภัตตาหาร', 'ถวายภัตตาหาร').includes('ถวายภัตตาหาร'));

  const clean = runAcademicQualityControlAudit([
    makeQuestion({
      subject: 'thai',
      topic: 'คำราชาศัพท์',
      subtopic: 'คำราชาศัพท์',
      gradeLevel: 'P6',
      question: 'ข้อใดใช้คำสำหรับพระภิกษุสงฆ์ได้ถูกต้องทั้งหมด',
      choices: ['ถวายภัตตาหาร', 'ประชวร', 'บรรทม', 'สวรรคต'],
      explanation: 'คิดก่อน: แยกคำพระสงฆ์ออกจากราชาศัพท์\nคำตอบ: ถวายภัตตาหาร',
      hint: 'แยกคำสำหรับพระสงฆ์ออกจากคำสำหรับพระมหากษัตริย์',
    }),
  ]).results[0];
  assert.equal(clean.automaticDecision, 'EXAM_ELIGIBLE_CONSENSUS');
  assert.match(clean.automaticReasonTh, /ไม่ใช่ครูตรวจ/);
}

// 12. One delivered set keeps one canonical duplicate and shuffling keeps key.
{
  const a = makeQuestion({ id: 'dup-a' });
  const b = makeQuestion({ id: 'dup-b' });
  assert.equal(dedupeQuestionsForDelivery([a, b]).length, 1);
  const shuffled = shuffleChoicesForDelivery(['ก', 'ข', 'ค', 'ง'], 2, () => 0);
  assert.equal(shuffled.choices[shuffled.correctIndex], 'ค');
  const positionSafe = shuffleChoicesForDelivery(['ก', 'ข', 'ถูกทุกข้อ', 'ง'], 2, () => 0);
  assert.deepEqual(positionSafe.choiceOrder, [0, 1, 2, 3]);
}

console.log('questionQualityAuditTests: PASS');
