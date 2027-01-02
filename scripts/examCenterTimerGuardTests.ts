// Source guard: Exam Center timed sets (overnight round 1, 2027-01-02).
// Run: npx tsx scripts/examCenterTimerGuardTests.ts
// Covers: server-deadline auto-submit even while idle/violation locked,
// weighted simulator score when a weighted subject is missing from the
// delivered set, and secure mode never revealing right/wrong mid-exam.
// It does NOT prove the live screen — that still needs a real-device pass.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
let pass = 0;
let fail = 0;
function check(name: string, ok: boolean): void {
  if (ok) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name}`); }
}

const runner = read('src/components/ExamRunner.tsx');
const routes = read('server/secureExamRoutes.ts');

// 1. Deadline watcher exists, fires once, and is not gated on the lock
//    state that freezes the elapsed tick.
check('deadline watcher present', runner.includes('deadlineAutoSubmitRef'));
check('deadline watcher checks server deadlineAt',
  runner.includes('Date.parse(session.deadlineAt)') &&
  runner.includes('if (Date.now() < deadlineMs) return;'));
check('deadline watcher not blocked by isLocked',
  !/deadlineAutoSubmitRef[\s\S]{0,600}isLocked/.test(
    runner.slice(runner.indexOf('deadlineAutoSubmitRef = useRef'), runner.indexOf('deadlineAutoSubmitRef = useRef') + 2000)
  ));
check('deadline watcher submits at full time limit',
  runner.includes('Math.max(latest.elapsedSec, latest.timeLimitSec)'));
check('deadline watcher rechecks on visibility return',
  runner.includes("document.addEventListener('visibilitychange', onVisibilityChange)"));

// 2. Weighted score: missing weighted subject counts 0, never dropped
//    and renormalized away.
check('weighted score keeps missing subject weight in denominator',
  routes.includes('weightSum += weight;') &&
  !routes.includes('if (!entry || entry.total === 0 || !weight) continue;'));

// Simulate the fixed formula: NTUN Gifted weights math40 science40 eng20,
// delivered set has no english, math 35/35, science 35/35 -> 80, not 100.
function weightedScore(
  weights: Record<string, number>,
  perSubject: Record<string, { correct: number; total: number }>
): number {
  let weighted = 0;
  let weightSum = 0;
  for (const [subject, weight] of Object.entries(weights)) {
    if (!weight) continue;
    const entry = perSubject[subject];
    if (entry && entry.total > 0) weighted += (entry.correct / entry.total) * weight;
    weightSum += weight;
  }
  return weightSum > 0 ? Math.round((weighted / weightSum) * 1000) / 10 : 0;
}
check('weighted sim missing subject = 80 not 100',
  weightedScore({ math: 40, science: 40, english: 20 },
    { math: { correct: 35, total: 35 }, science: { correct: 35, total: 35 } }) === 80);
check('weighted sim full set unchanged',
  weightedScore({ math: 40, science: 40, english: 20 },
    { math: { correct: 35, total: 35 }, science: { correct: 0, total: 35 }, english: { correct: 10, total: 20 } }) === 50);

// 3. Secure mode never reveals right/wrong during the exam.
check('revealed answers hidden in secure mode',
  runner.includes('const revealedForCurrent = !secureMode ? session.revealedAnswers?.[currentQId] : undefined;'));

console.log(`examCenterTimerGuard: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
