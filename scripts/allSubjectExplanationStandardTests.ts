/**
 * Explanation standard tests for the remaining subjects
 * (english/thai/social/aptitude, docs/<subject>-explanation-standard.md).
 * - Every upgraded seed explanation carries the structure
 *   (คิดก่อน / สังเกต / เชื่อมหลักการหรือคิดทีละขั้น / ตัดตัวเลือกอื่น /
 *   คำตอบ / ตรวจคำตอบ) and is not a one-liner.
 * - The migrations update every row of the four subjects in a fresh
 *   local DB.
 * - Custom rows of each subject upgrade at boot with backup,
 *   suspicious rows are skipped, and a second run is a no-op.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ENGLISH_EXPLANATION_UPGRADE_ALL } from '../server/questionBank/englishExplanationUpgradeAll.ts';
import { THAI_EXPLANATION_UPGRADE_ALL } from '../server/questionBank/thaiExplanationUpgradeAll.ts';
import { SOCIAL_EXPLANATION_UPGRADE_ALL } from '../server/questionBank/socialExplanationUpgradeAll.ts';
import { APTITUDE_EXPLANATION_UPGRADE_ALL } from '../server/questionBank/aptitudeExplanationUpgradeAll.ts';
import {
  isStructuredExplanation,
  upgradeCustomAptitudeExplanations,
  upgradeCustomEnglishExplanation,
  upgradeCustomEnglishExplanations,
  upgradeCustomExplanation,
  upgradeCustomSocialExplanations,
  upgradeCustomThaiExplanations,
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

const banks: Array<{
  subject: string;
  map: Readonly<Record<string, string>>;
  expected: number;
}> = [
  { subject: 'english', map: ENGLISH_EXPLANATION_UPGRADE_ALL, expected: 860 },
  { subject: 'thai', map: THAI_EXPLANATION_UPGRADE_ALL, expected: 616 },
  { subject: 'social', map: SOCIAL_EXPLANATION_UPGRADE_ALL, expected: 521 },
  { subject: 'aptitude', map: APTITUDE_EXPLANATION_UPGRADE_ALL, expected: 513 },
];

for (const bank of banks) {
  const entries = Object.entries(bank.map);
  check(
    `${bank.subject} upgrade covers whole bank (${bank.expected})`,
    entries.length === bank.expected,
    `got ${entries.length}`
  );
  for (const [id, explanation] of entries) {
    check(
      `${id} structure`,
      explanation.includes('คิดก่อน:') &&
        explanation.includes('ขั้นที่ 1 สังเกต') &&
        (explanation.includes('เชื่อมหลัก') ||
          explanation.includes('คิดทีละขั้น')) &&
        explanation.includes('ตัดตัวเลือกอื่น') &&
        explanation.includes('คำตอบ:') &&
        explanation.includes('ตรวจคำตอบ:') &&
        explanation.length >= 180,
      `len=${explanation.length}`
    );
    if (failures > 20) break;
  }
}

// Pure transforms for dynamic-style rows of each subject.
const dynamicRows = [
  {
    id: 'q-dyn-english-1', subject: 'english', topic: 'Tenses & Verb Forms',
    explanation: 'มีคำบอกเวลา "right now" ใช้ Present Continuous จึงตอบ "is reading"',
    hint: 'สังเกตคำว่า Look! และคำบอกเวลาขณะนี้',
    choices_json: JSON.stringify(['reads', 'is reading', 'read', 'reading']),
    correct_index: 1,
  },
  {
    id: 'q-dyn-thai-1', subject: 'thai', topic: 'หลักภาษาไทย',
    explanation: 'วิ่ง เป็นคำแสดงอาการกระทำ จึงเป็นคำกริยา',
    hint: 'ถามว่าคำนั้นบอกชื่อหรือบอกการกระทำ',
    choices_json: JSON.stringify(['คำนาม', 'คำกริยา', 'คำบุพบท', 'คำอุทาน']),
    correct_index: 1,
  },
  {
    id: 'q-dyn-social-1', subject: 'social', topic: 'ภูมิศาสตร์ประเทศไทย',
    explanation: 'เชียงใหม่และเชียงรายอยู่ตอนบนของประเทศ จึงอยู่ในภาคเหนือ',
    hint: 'นึกถึงตำแหน่งของสองจังหวัดนี้บนแผนที่ประเทศไทย',
    choices_json: JSON.stringify(['ภาคเหนือ', 'ภาคกลาง', 'ภาคใต้', 'ภาคตะวันออก']),
    correct_index: 0,
  },
  {
    id: 'q-dyn-aptitude-1', subject: 'aptitude', topic: 'แบบรูปและความสัมพันธ์ (อนุกรม)',
    explanation: 'ผลต่างเพิ่มขึ้นทีละ 2 ดังนั้นตัวถัดไปคือ 20 + 10 = 30',
    hint: 'เขียนผลต่างระหว่างตัวติดกันก่อน',
    choices_json: JSON.stringify(['28', '29', '30', '32']),
    correct_index: 2,
  },
];
for (const row of dynamicRows) {
  const upgraded = upgradeCustomExplanation(row);
  check(
    `custom ${row.subject} transform`,
    Boolean(upgraded) && isStructuredExplanation(upgraded as string)
  );
  const correct = JSON.parse(row.choices_json)[row.correct_index];
  check(
    `custom ${row.subject} answer kept`,
    Boolean(upgraded?.includes(`คำตอบ: ${correct}`))
  );
}

// Wrong-subject and unverifiable rows are left alone.
check(
  'thai row untouched by english transform',
  upgradeCustomEnglishExplanation({
    id: 'x', subject: 'thai', explanation: 'เฉลยสั้น', hint: '',
    choices_json: '["a","b","c","d"]', correct_index: 0,
  }) === null
);
check(
  'broken choices skipped',
  upgradeCustomExplanation({
    id: 'x', subject: 'social', explanation: 'เฉลยสั้น', hint: '',
    choices_json: 'not-json', correct_index: 0,
  }) === null
);

// Boot upgrade over a simulated production restore, all four subjects.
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
insert.run('Q-SEED-ENG-1', 'english', 'Grammar', 'เฉลยเดิมในคลัง', 'hint', '["a","b","c","d"]', 0, '2026-01-01');
for (const row of dynamicRows) {
  insert.run(row.id, row.subject, row.topic, row.explanation, row.hint, row.choices_json, row.correct_index, '2026-01-01');
}
insert.run('q-dyn-thai-bad', 'thai', 'หลักภาษา', 'เฉลยที่ตรวจไม่ได้', 'hint', 'broken', 0, '2026-01-01');

const isSeed = (id: string) => id.startsWith('Q-SEED');
const bootUpgrades = [
  upgradeCustomEnglishExplanations,
  upgradeCustomThaiExplanations,
  upgradeCustomSocialExplanations,
  upgradeCustomAptitudeExplanations,
];
for (const bootUpgrade of bootUpgrades) {
  const first = bootUpgrade(db, isSeed);
  check('boot upgraded 1', first.upgraded === 1, JSON.stringify(first));
  const second = bootUpgrade(db, isSeed);
  check('second run no-op', second.upgraded === 0 && second.skippedStructured === 1);
}
const thaiBad = upgradeCustomThaiExplanations(db, isSeed);
check('thai suspicious counted', thaiBad.suspicious === 1, JSON.stringify(thaiBad));
for (const row of dynamicRows) {
  const stored = db
    .prepare('SELECT explanation FROM protected_questions WHERE id = ?')
    .get(row.id) as { explanation: string };
  check(`boot ${row.subject} row structured`, isStructuredExplanation(stored.explanation));
  const backup = db
    .prepare('SELECT old_explanation FROM explanation_upgrade_backup WHERE question_id = ?')
    .get(row.id) as { old_explanation: string } | undefined;
  check(`boot ${row.subject} backup kept`, backup?.old_explanation === row.explanation);
}

// Migrations on a fresh local DB: every row of the four subjects upgraded.
const dir = mkdtempSync(join(tmpdir(), 'm1-all-expl-'));
try {
  const localDb = getAuthDatabase(join(dir, 'test.db'));
  ensureProtectedQuestionBankSeeded(localDb);
  for (const bank of banks) {
    const count = (
      localDb
        .prepare('SELECT COUNT(*) AS c FROM protected_questions WHERE subject = ?')
        .get(bank.subject) as { c: number }
    ).c;
    const upgradedCount = (
      localDb
        .prepare(
          `SELECT COUNT(*) AS c FROM protected_questions
           WHERE subject = ? AND explanation LIKE '%คิดก่อน:%'
             AND explanation LIKE '%ตรวจคำตอบ:%'`
        )
        .get(bank.subject) as { c: number }
    ).c;
    check(
      `migration upgrades all ${bank.subject} rows`,
      count === bank.expected && upgradedCount === bank.expected,
      `${bank.subject}=${count} upgraded=${upgradedCount}`
    );
    const migration = localDb
      .prepare('SELECT key FROM app_migrations WHERE key = ?')
      .get(`${bank.subject.toUpperCase()}_EXPLANATION_UPGRADE_ALL_20261230`) as
      | { key: string }
      | undefined;
    check(`${bank.subject} migration key recorded`, Boolean(migration));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`allSubjectExplanationStandardTests: ${failures} failure(s)`);
  process.exit(1);
}
console.log('allSubjectExplanationStandardTests: all passed');
