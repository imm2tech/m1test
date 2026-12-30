/**
 * Science explanation standard tests
 * (docs/science-explanation-standard.md).
 * - Every upgraded explanation carries the structure
 *   (คิดก่อน / สังเกต / เชื่อมหลักการ / ตัดตัวเลือกอื่น / คำตอบ /
 *   ตรวจคำตอบ) and is not a one-liner.
 * - The migration updates every science row in a fresh local DB.
 * - Custom science rows upgrade at boot with backup, suspicious rows
 *   are skipped, and a second run is a no-op.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCIENCE_EXPLANATION_UPGRADE_ALL } from '../server/questionBank/scienceExplanationUpgradeAll.ts';
import {
  isStructuredExplanation,
  upgradeCustomScienceExplanation,
  upgradeCustomScienceExplanations,
} from '../server/customExplanationUpgrade.ts';
import { getAuthDatabase } from '../server/db.ts';
import { ensureProtectedQuestionBankSeeded } from '../server/secureQuestionStore.ts';

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${name} ${detail}`);
  }
}

const entries = Object.entries(SCIENCE_EXPLANATION_UPGRADE_ALL);
check('upgrade covers whole science bank (713)', entries.length === 713, `got ${entries.length}`);
for (const [id, explanation] of entries) {
  check(
    `${id} structure`,
    explanation.includes('คิดก่อน:') &&
      (explanation.includes('สังเกตจากโจทย์') || explanation.includes('สังเกตและวางแผน')) &&
      explanation.includes('เชื่อมหลักการกับโจทย์') &&
      explanation.includes('ตัดตัวเลือกอื่น') &&
      explanation.includes('คำตอบ:') &&
      explanation.includes('ตรวจคำตอบ:') &&
      explanation.length >= 180,
    `len=${explanation.length}`
  );
  if (failures > 20) break;
}

// Pure transform for a dynamic-style science row.
const upgraded = upgradeCustomScienceExplanation({
  id: 'q-dyn-science-p6-x',
  subject: 'science',
  topic: 'แรงและการเคลื่อนที่',
  explanation:
    'แรงทั้งสองมีทิศทางตรงข้ามกัน จึงนำขนาดแรงมาลบกัน: 20 − 8 = 12 นิวตัน (ไปทางขวา)',
  hint: 'แรงทิศทางเดียวกันให้นำมาบวกกัน แรงทิศทางตรงข้ามกันให้นำมาลบกัน',
  choices_json: JSON.stringify(['10 นิวตัน', '12 นิวตัน', '28 นิวตัน', '4 นิวตัน']),
  correct_index: 1,
});
check('custom science transform', Boolean(upgraded) && isStructuredExplanation(upgraded as string));
check('custom science keeps facts', Boolean(upgraded?.includes('20 − 8 = 12')));
check('custom science answer', Boolean(upgraded?.includes('คำตอบ: 12 นิวตัน')));

// Non-science, already-structured, and unverifiable rows are left alone.
check(
  'math row untouched by science transform',
  upgradeCustomScienceExplanation({
    id: 'x', subject: 'math', explanation: 'เพราะ...', hint: '',
    choices_json: '["a","b","c","d"]', correct_index: 0,
  }) === null
);
check(
  'broken choices skipped',
  upgradeCustomScienceExplanation({
    id: 'x', subject: 'science', explanation: 'เฉลยสั้น', hint: '',
    choices_json: 'not-json', correct_index: 0,
  }) === null
);

// Boot upgrade over a simulated production restore.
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
insert.run('Q-SEED-SCI-1', 'science', 'พืช', 'เฉลยเดิมในคลัง', 'hint', '["a","b","c","d"]', 0, '2026-01-01');
insert.run('q-dyn-science-1', 'science', 'ไฟฟ้าและวงจรไฟฟ้า', 'ลวดทองแดงเป็นตัวนำไฟฟ้า หลอดไฟจึงสว่าง', 'โลหะนำไฟฟ้าได้', '["ลวดทองแดง","ยางลบ","ไม้แห้ง","โฟม"]', 0, '2026-01-01');
insert.run('q-dyn-science-bad', 'science', 'แรง', 'เฉลยที่ตรวจไม่ได้', 'hint', 'broken', 0, '2026-01-01');
insert.run('admin-thai-1', 'thai', 'ภาษา', 'เฉลยไทยสั้น', 'hint', '["a","b","c","d"]', 1, '2026-01-01');

const isSeed = (id: string) => id.startsWith('Q-SEED');
const first = upgradeCustomScienceExplanations(db, isSeed);
check('boot upgraded 1', first.upgraded === 1, JSON.stringify(first));
check('boot suspicious 1', first.suspicious === 1);
check(
  'boot counts custom by subject',
  first.bySubjectCustom.science === 2 && first.bySubjectCustom.thai === 1
);
const dynRow = db
  .prepare("SELECT explanation FROM protected_questions WHERE id='q-dyn-science-1'")
  .get() as { explanation: string };
check('boot row structured', isStructuredExplanation(dynRow.explanation));
const backup = db
  .prepare("SELECT old_explanation FROM explanation_upgrade_backup WHERE question_id='q-dyn-science-1'")
  .get() as { old_explanation: string } | undefined;
check('backup kept', backup?.old_explanation === 'ลวดทองแดงเป็นตัวนำไฟฟ้า หลอดไฟจึงสว่าง');
const second = upgradeCustomScienceExplanations(db, isSeed);
check('second run no-op', second.upgraded === 0 && second.skippedStructured === 1);

// Migration on a fresh local DB: all science rows upgraded.
const dir = mkdtempSync(join(tmpdir(), 'm1-sci-expl-'));
try {
  const localDb = getAuthDatabase(join(dir, 'test.db'));
  ensureProtectedQuestionBankSeeded(localDb);
  const scienceCount = (
    localDb
      .prepare(`SELECT COUNT(*) AS c FROM protected_questions WHERE subject = 'science'`)
      .get() as { c: number }
  ).c;
  const upgradedCount = (
    localDb
      .prepare(
        `SELECT COUNT(*) AS c FROM protected_questions
         WHERE subject = 'science' AND explanation LIKE '%คิดก่อน:%'
           AND explanation LIKE '%ตรวจคำตอบ:%'`
      )
      .get() as { c: number }
  ).c;
  check(
    'migration upgrades all science rows',
    scienceCount === 713 && upgradedCount === 713,
    `science=${scienceCount} upgraded=${upgradedCount}`
  );
  const migration = localDb
    .prepare(`SELECT key FROM app_migrations WHERE key = 'SCIENCE_EXPLANATION_UPGRADE_ALL_20261230'`)
    .get() as { key: string } | undefined;
  check('migration key recorded', Boolean(migration));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`scienceExplanationStandardTests: ${failures} failure(s)`);
  process.exit(1);
}
console.log('scienceExplanationStandardTests: all passed');
