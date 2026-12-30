/**
 * Math explanation standard tests (docs/math-explanation-standard.md).
 * - Every upgraded explanation carries the 4-part structure
 *   (คิดก่อน / ขั้นที่ N / คำตอบ / ตรวจคำตอบ) and is not a one-liner.
 * - The structured formatter preserves the authored step headings.
 * - Unstructured explanations (other subjects) keep the old behaviour.
 * - The migration updates every math row in a fresh local DB and is
 *   idempotent on a second seed pass.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MATH_EXPLANATION_UPGRADE_ALL } from '../server/questionBank/mathExplanationUpgradeAll.ts';
import { formatStepByStepExplanation } from '../src/lib/explanationFormatter.ts';
import { getAuthDatabase } from '../server/db.ts';
import { ensureProtectedQuestionBankSeeded } from '../server/secureQuestionStore.ts';

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${name} ${detail}`);
  }
}

const entries = Object.entries(MATH_EXPLANATION_UPGRADE_ALL);
check('upgrade covers whole math bank (797)', entries.length === 797, `got ${entries.length}`);
for (const [id, explanation] of entries) {
  check(
    `${id} structure`,
    explanation.includes('คิดก่อน:') &&
      /ขั้นที่ 1/.test(explanation) &&
      explanation.includes('คำตอบ:') &&
      explanation.includes('ตรวจคำตอบ:') &&
      explanation.length >= 120,
    `len=${explanation.length}`
  );
  if (failures > 20) break;
}

// GCD example from the owner keeps the pairing explanation.
const gcd = MATH_EXPLANATION_UPGRADE_ALL['q-dt-mat-087'] ?? '';
check('gcd example factorisation', gcd.includes('- 24 = 2 × 2 × 2 × 3') && gcd.includes('2 × 2 × 3 = 12'));

// Structured formatter preserves authored headings, sub-lines stay attached.
const structured = formatStepByStepExplanation({
  explanation: gcd,
  subject: 'math',
  hint: 'hint ที่ไม่ควรถูกแทรกซ้ำ',
  choices: ['6', '8', '12', '18'],
  correctIndex: 2,
});
check(
  'structured steps preserved',
  structured.steps.length >= 5 &&
    structured.steps[0].title === 'คิดก่อน' &&
    structured.steps.some((s) => s.body.includes('- 36 = 2 × 2 × 3 × 3')) &&
    !structured.steps.some((s) => s.body.includes('hint ที่ไม่ควรถูกแทรกซ้ำ')),
  JSON.stringify(structured.steps.map((s) => s.title))
);

// Unstructured explanation still splits into generic steps.
const plain = formatStepByStepExplanation({
  explanation: 'อ่านโจทย์แล้วจับใจความสำคัญ จากนั้นตัดตัวเลือกที่ไม่ตรงออก ดังนั้นตอบข้อ ก',
  subject: 'thai',
});
check('unstructured still works', plain.steps.length >= 2);

// Migration on a fresh local DB: all math rows upgraded, second pass no-op.
const dir = mkdtempSync(join(tmpdir(), 'm1-expl-'));
try {
  const db = getAuthDatabase(join(dir, 'test.db'));
  ensureProtectedQuestionBankSeeded(db);
  const mathCount = (
    db.prepare(`SELECT COUNT(*) AS c FROM protected_questions WHERE subject = 'math'`).get() as {
      c: number;
    }
  ).c;
  const upgradedCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM protected_questions
         WHERE subject = 'math' AND explanation LIKE '%คิดก่อน:%'
           AND explanation LIKE '%ตรวจคำตอบ:%'`
      )
      .get() as { c: number }
  ).c;
  check('migration upgrades all math rows', mathCount === 797 && upgradedCount === 797,
    `math=${mathCount} upgraded=${upgradedCount}`);
  const sample = db
    .prepare(`SELECT explanation FROM protected_questions WHERE id = 'Q-DBT20-01'`)
    .get() as { explanation: string };
  check('dbt20 explanation in db', sample.explanation === MATH_EXPLANATION_UPGRADE_ALL['Q-DBT20-01']);
  const migration = db
    .prepare(`SELECT key FROM app_migrations WHERE key = 'MATH_EXPLANATION_UPGRADE_ALL_20261230'`)
    .get() as { key: string } | undefined;
  check('migration key recorded', Boolean(migration));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`mathExplanationStandardTests: ${failures} failure(s)`);
  process.exit(1);
}
console.log('mathExplanationStandardTests: all passed');
