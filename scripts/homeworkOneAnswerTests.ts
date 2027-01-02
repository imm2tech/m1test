import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE assignment_first_answers (
  assignment_id TEXT NOT NULL, student_id TEXT NOT NULL, question_id TEXT NOT NULL,
  selected_index INTEGER NOT NULL, is_correct INTEGER NOT NULL,
  reasoning_choice_text TEXT NOT NULL DEFAULT '', reasoning_text TEXT NOT NULL DEFAULT '',
  answered_at TEXT NOT NULL, repeat_attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (assignment_id, student_id, question_id)
);
CREATE TABLE problem_reports (
  id TEXT PRIMARY KEY, student_id TEXT NOT NULL, category TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
  admin_reply TEXT NOT NULL DEFAULT '', screenshot_data_url TEXT
);
`);

function answer(selected: number, reasoning: string) {
  const r = db.prepare(
    `INSERT OR IGNORE INTO assignment_first_answers
     (assignment_id, student_id, question_id, selected_index, is_correct, reasoning_choice_text, answered_at)
     VALUES ('hw1','kid1','q1',?,?,?,?)`
  ).run(selected, selected === 2 ? 1 : 0, reasoning, new Date().toISOString());
  if (Number(r.changes) === 0) {
    db.prepare(
      `UPDATE assignment_first_answers SET repeat_attempts = repeat_attempts + 1
       WHERE assignment_id='hw1' AND student_id='kid1' AND question_id='q1'`
    ).run();
  }
  return db.prepare(
    `SELECT selected_index, is_correct, reasoning_choice_text, repeat_attempts
     FROM assignment_first_answers WHERE assignment_id='hw1' AND student_id='kid1' AND question_id='q1'`
  ).get() as any;
}

// Wrong first, refresh, then correct guess: first answer/reasoning/score stay.
let row = answer(0, 'วิธีคิดแรก');
assert.equal(row.selected_index, 0);
row = answer(2, 'วิธีคิดหลังเห็นเฉลย');
assert.equal(row.selected_index, 0);
assert.equal(row.is_correct, 0);
assert.equal(row.reasoning_choice_text, 'วิธีคิดแรก');
assert.equal(row.repeat_attempts, 1);

// Two windows / concurrent requests race on the same primary key.
db.exec('DELETE FROM assignment_first_answers');
const results = [answer(1, 'หน้าต่าง A'), answer(2, 'หน้าต่าง B')];
assert.equal(results[0].selected_index, 1);
assert.equal(results[1].selected_index, 1);
assert.equal(results[1].is_correct, 0);

// Problem report: student sends with screenshot, admin sees and replies.
db.prepare(
  `INSERT INTO problem_reports (id, student_id, category, message, screenshot_data_url)
   VALUES ('pr1','kid1','wrong_image','ภาพไม่ตรงโจทย์','data:image/jpeg;base64,abc')`
).run();
const adminRows = db.prepare(
  `SELECT * FROM problem_reports WHERE status='new' ORDER BY id`
).all() as any[];
assert.equal(adminRows.length, 1);
assert.equal(adminRows[0].category, 'wrong_image');
assert.ok(adminRows[0].screenshot_data_url.startsWith('data:image/jpeg'));
db.prepare(`UPDATE problem_reports SET status='resolved', admin_reply='แก้ภาพแล้ว' WHERE id='pr1'`).run();
const mine = db.prepare(`SELECT status, admin_reply FROM problem_reports WHERE student_id='kid1'`).get() as any;
assert.equal(mine.status, 'resolved');
assert.equal(mine.admin_reply, 'แก้ภาพแล้ว');

// Source guards for the real routes/UI.
const routes = readFileSync('server/learningSuiteRoutes.ts', 'utf8');
assert.match(routes, /INSERT OR IGNORE INTO assignment_first_answers/);
assert.match(routes, /REASONING_REQUIRED/);
assert.match(routes, /resumedExistingSet/);
assert.match(routes, /HOMEWORK_ANSWERS_INCOMPLETE/);
assert.match(routes, /problem_reports/);
assert.match(routes, /PROBLEM_REPORT_RATE_LIMITED/);
assert.doesNotMatch(routes, /maxAttemptsPerQuestion: 2/);
const panel = readFileSync('src/components/learning/StudentAssignmentsPanel.tsx', 'utf8');
assert.match(panel, /buildReasoningOptions/);
assert.match(panel, /เขียนวิธีทำเองเสริม/);
assert.match(panel, /คำตอบและวิธีคิดแรกถูกล็อกแล้ว/);
const reportButton = readFileSync('src/components/ProblemReportButton.tsx', 'utf8');
assert.match(reportButton, /จับภาพหน้าปัจจุบัน/);
assert.match(reportButton, /เลือกภาพจากเครื่อง/);
assert.match(reportButton, /ลบภาพ/);
assert.match(reportButton, /data-snapshot-ignore/);
const funlab = readFileSync('server/funLabStageSessions.ts', 'utf8');
assert.match(funlab, /rec\.firstSelectedIndex === item\.correctIndex/);

console.log('homeworkOneAnswerTests: PASS');
