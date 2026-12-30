import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import {
  isStructuredExplanation,
  upgradeCustomMathExplanation,
  upgradeCustomMathExplanations,
} from '../server/customExplanationUpgrade.ts';

// Pure transform: dynamic-style math explanation becomes structured,
// preserving every number and the stored answer.
const upgraded = upgradeCustomMathExplanation({
  id: 'q-dyn-math-p6-x',
  subject: 'math',
  topic: 'ร้อยละและเปอร์เซ็นต์',
  explanation:
    'ส่วนลด = (20/100) × 500 = 100 บาท ดังนั้นต้องจ่ายเงิน 500 − 100 = 400 บาท',
  hint: 'คิดส่วนลด 20% ของ 500 บาทก่อน แล้วนำไปลบออกจากราคาเต็ม',
  choices_json: JSON.stringify(['350 บาท', '400 บาท', '450 บาท', '480 บาท']),
  correct_index: 1,
});
assert.ok(upgraded);
assert.ok(isStructuredExplanation(upgraded));
assert.ok(upgraded.includes('คิดก่อน: คิดส่วนลด 20%'));
assert.ok(upgraded.includes('ขั้นที่ 1: ส่วนลด = (20/100) × 500 = 100 บาท'));
assert.ok(upgraded.includes('ขั้นที่ 2: ต้องจ่ายเงิน 500 − 100 = 400 บาท'));
assert.ok(upgraded.includes('คำตอบ: 400 บาท'));

// Non-math, already-structured, and unverifiable rows are left alone.
assert.equal(
  upgradeCustomMathExplanation({
    id: 'x', subject: 'science', explanation: 'เพราะ...', hint: '',
    choices_json: '["a","b","c","d"]', correct_index: 0,
  }),
  null
);
assert.equal(
  upgradeCustomMathExplanation({
    id: 'x', subject: 'math',
    explanation: 'คิดก่อน: ก\nขั้นที่ 1: ข\nคำตอบ: 1\nตรวจคำตอบ: ค',
    hint: '', choices_json: '["1","2","3","4"]', correct_index: 0,
  }),
  null
);
assert.equal(
  upgradeCustomMathExplanation({
    id: 'x', subject: 'math', explanation: 'เฉลยสั้น', hint: '',
    choices_json: 'not-json', correct_index: 0,
  }),
  null
);
assert.equal(
  upgradeCustomMathExplanation({
    id: 'x', subject: 'math', explanation: 'เฉลยสั้น', hint: '',
    choices_json: '["","2","3","4"]', correct_index: 0,
  }),
  null
);

// Boot upgrade over a simulated production restore: seed rows untouched,
// custom math upgraded once with backup, other subjects counted only,
// suspicious rows skipped, second run is a no-op.
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE protected_questions (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, topic TEXT NOT NULL,
  explanation TEXT NOT NULL, hint TEXT NOT NULL,
  choices_json TEXT NOT NULL, correct_index INTEGER NOT NULL,
  updated_at TEXT NOT NULL
)`);
const insert = db.prepare(
  'INSERT INTO protected_questions VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
);
insert.run('Q-SEED-1', 'math', 'เศษส่วน', 'เฉลยเดิมในคลัง', 'hint', '["1","2","3","4"]', 0, '2026-01-01');
insert.run('q-dyn-math-1', 'math', 'ร้อยละ', 'ส่วนลด = 100 บาท ดังนั้นจ่าย 400 บาท', 'คิดส่วนลดก่อน', '["350 บาท","400 บาท","450 บาท","480 บาท"]', 1, '2026-01-01');
insert.run('q-dyn-math-2', 'math', 'สมการ', 'คิดก่อน: ก\nขั้นที่ 1: ข\nคำตอบ: 8\nตรวจคำตอบ: ค', 'hint', '["8","9","10","11"]', 0, '2026-01-01');
insert.run('q-dyn-math-bad', 'math', 'สมการ', 'เฉลยที่ตรวจไม่ได้', 'hint', 'broken', 0, '2026-01-01');
insert.run('q-dyn-science-1', 'science', 'แรง', 'เฉลยวิทย์สั้น', 'hint', '["a","b","c","d"]', 2, '2026-01-01');
insert.run('admin-thai-1', 'thai', 'ภาษา', 'เฉลยไทยสั้น', 'hint', '["a","b","c","d"]', 1, '2026-01-01');

const isSeed = (id: string) => id.startsWith('Q-SEED');
const first = upgradeCustomMathExplanations(db, isSeed);
assert.equal(first.upgraded, 1);
assert.equal(first.skippedStructured, 1);
assert.equal(first.suspicious, 1);
assert.deepEqual(first.bySubjectCustom, { math: 3, science: 1, thai: 1 });

const seedRow = db.prepare("SELECT explanation FROM protected_questions WHERE id='Q-SEED-1'").get() as { explanation: string };
assert.equal(seedRow.explanation, 'เฉลยเดิมในคลัง');
const dynRow = db.prepare("SELECT explanation FROM protected_questions WHERE id='q-dyn-math-1'").get() as { explanation: string };
assert.ok(isStructuredExplanation(dynRow.explanation));
const backup = db.prepare("SELECT old_explanation FROM explanation_upgrade_backup WHERE question_id='q-dyn-math-1'").get() as { old_explanation: string };
assert.equal(backup.old_explanation, 'ส่วนลด = 100 บาท ดังนั้นจ่าย 400 บาท');
const scienceRow = db.prepare("SELECT explanation FROM protected_questions WHERE id='q-dyn-science-1'").get() as { explanation: string };
assert.equal(scienceRow.explanation, 'เฉลยวิทย์สั้น');

const second = upgradeCustomMathExplanations(db, isSeed);
assert.equal(second.upgraded, 0);
assert.equal(second.skippedStructured, 2);
const backupCount = db.prepare('SELECT COUNT(*) AS c FROM explanation_upgrade_backup').get() as { c: number };
assert.equal(backupCount.c, 1);

console.log('customExplanationUpgradeTests: all passed');
