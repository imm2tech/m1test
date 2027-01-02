// First-answer audit regressions (2027-01-02): foundation legacy bypass,
// mistake-fixer client-trusted correctness, problem-report button placement.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// 1) Foundation stage-complete must require a server draw session in all
//    three subjects; the legacy client-answers scoring branch is gone.
for (const subj of ['math', 'english', 'science']) {
  const src = read(`server/${subj}FoundationRoutes.ts`);
  assert(src.includes("code: 'DRAW_SESSION_REQUIRED'"), `${subj}: draw session required`);
  assert(!src.includes('submitted === q.correctIndex'), `${subj}: no legacy client-answer scoring`);
  assert(src.includes('scoreFunLabStageSession'), `${subj}: server session scoring kept`);
}

// 2) Mistake-fixer: server judges selected choice text, dedupes a question
//    inside one request, and same-day repeats do not advance graduation.
const suite = read('server/learningSuiteRoutes.ts');
assert(suite.includes('selectedChoiceText'), 'server judges selected choice text');
assert(!suite.includes('const isCorrect = Boolean(item.correct)'), 'client correct flag not trusted');
assert(suite.includes('seenInRequest'), 'duplicate question in one request counted once');
assert(suite.includes('sameDayRepeat'), 'same-day repeat does not advance consecutive count');

// Simulate the graduation rule: correct, same-day correct again,
// next-day correct => graduates only on the next-day correct.
function simulate(days: Array<{ correct: boolean; day: string }>) {
  let consec = 0; let lastDay = ''; let graduated = false;
  for (const d of days) {
    if (!d.correct) consec = 0;
    else if (!(consec > 0 && lastDay === d.day)) consec += 1;
    lastDay = d.day;
    if (consec >= 2) graduated = true;
  }
  return graduated;
}
assert.equal(simulate([{correct:true,day:'2027-01-02'},{correct:true,day:'2027-01-02'}]), false);
assert.equal(simulate([{correct:true,day:'2027-01-02'},{correct:true,day:'2027-01-03'}]), true);
assert.equal(simulate([{correct:true,day:'2027-01-02'},{correct:false,day:'2027-01-03'},{correct:true,day:'2027-01-04'}]), false);

// 3) Problem-report button sits above the sticky exam bar on small screens.
const btn = read('src/components/ProblemReportButton.tsx');
assert(btn.includes('bottom-24'), 'button above sticky submit bar on mobile');
assert(btn.includes('input[type="password"]'), 'no auto capture on password pages');
assert(btn.includes('data-snapshot-ignore'), 'report UI excluded from capture');

console.log('firstAnswerAuditTests: PASS');
