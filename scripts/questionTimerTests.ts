import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isPracticeTimerFrozen,
  questionTimerLabelTh,
  setTimerLabelTh,
} from '../src/lib/questionTimer';

const base = {
  secureMode: false,
  guidedRetryPending: false,
  hasRevealedAnswer: false,
  hasFirstAttempt: false,
  revealEventCount: 0,
};

// Answering: clock runs.
assert.equal(isPracticeTimerFrozen(base), false);
// Answered + explanation shown: per-question and set clocks freeze.
assert.equal(isPracticeTimerFrozen({ ...base, hasRevealedAnswer: true }), true);
assert.equal(isPracticeTimerFrozen({ ...base, hasFirstAttempt: true }), true);
assert.equal(isPracticeTimerFrozen({ ...base, revealEventCount: 1 }), true);
// Guided retry is still answering: clock keeps running.
assert.equal(
  isPracticeTimerFrozen({ ...base, guidedRetryPending: true, hasFirstAttempt: true }),
  false
);
// Secure exam never freezes mid-set; label must say the exam clock runs.
assert.equal(isPracticeTimerFrozen({ ...base, secureMode: true, hasRevealedAnswer: true }), false);
assert.equal(questionTimerLabelTh(true), 'เวลาข้อนี้หยุดแล้ว');
assert.equal(setTimerLabelTh(true, false), 'เวลาสอบรวมยังเดิน');
assert.equal(setTimerLabelTh(false, true), 'เวลารวมหยุดระหว่างอ่านเฉลย');

// Simulated ticking: frozen seconds never accumulate; next question resumes.
let elapsed = 42;
let perQuestion = 17;
for (let i = 0; i < 30; i += 1) {
  if (!isPracticeTimerFrozen({ ...base, hasRevealedAnswer: true })) {
    elapsed += 1;
    perQuestion += 1;
  }
}
assert.equal(elapsed, 42);
assert.equal(perQuestion, 17);
perQuestion = 0; // next question
for (let i = 0; i < 5; i += 1) {
  if (!isPracticeTimerFrozen(base)) {
    elapsed += 1;
    perQuestion += 1;
  }
}
assert.equal(elapsed, 47);
assert.equal(perQuestion, 5);

// Wiring: ExamRunner must consult the policy in its wall-clock ticker and
// Sprint30 must label its whole-set countdown while explanations are read.
const root = path.resolve(import.meta.dirname, '..');
const runner = fs.readFileSync(path.join(root, 'src/components/ExamRunner.tsx'), 'utf8');
assert.match(runner, /isPracticeTimerFrozen/);
assert.match(runner, /practiceTimerFrozen/);
assert.match(runner, /เวลาข้อนี้หยุดแล้ว|questionTimerLabelTh/);
const sprint = fs.readFileSync(
  path.join(root, 'src/components/learning/Sprint30CampaignPanel.tsx'),
  'utf8'
);
assert.match(sprint, /เวลาสอบรวมยังเดินระหว่างอ่านเฉลย/);
assert.match(sprint, /เวลาข้อนี้หยุดแล้ว/);

console.log('questionTimerTests: PASS');
