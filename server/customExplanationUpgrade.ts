import type { DatabaseSync } from 'node:sqlite';

/**
 * Detailed step-by-step explanations for custom (non-seed) math and science questions
 * restored from Turso overrides: admin-created questions and persisted
 * DYNAMIC_* generated questions. Seed math was upgraded in rev.08 and seed science in rev.10; these
 * rows only exist in production data, so the upgrade runs at boot after
 * applyQuestionOverrides() and rewrites only the explanation column.
 *
 * Safety:
 *  - question text, choices, correct_index and QC status are untouched
 *  - the original explanation is backed up first into
 *    explanation_upgrade_backup (durable-mirrored to Turso), so the
 *    upgrade can be rolled back row by row
 *  - idempotent: rows already in the คิดก่อน/ขั้นที่/คำตอบ/ตรวจคำตอบ
 *    format are skipped, and the backup insert is INSERT OR IGNORE
 *  - rows whose stored answer cannot be verified against the choices
 *    (missing/empty correct choice, empty explanation) are left alone
 *    and counted as suspicious instead of being papered over
 *  - the diff-sync hook persists the new explanation back into the
 *    Turso override, so later boots see the upgraded text directly
 */

export const CUSTOM_MATH_EXPLANATION_MIGRATION =
  'CUSTOM_MATH_EXPLANATION_UPGRADE_20261230';
export const CUSTOM_SCIENCE_EXPLANATION_MIGRATION =
  'CUSTOM_SCIENCE_EXPLANATION_UPGRADE_20261230';

export interface CustomExplanationRow {
  id: string;
  subject: string;
  topic?: string | null;
  explanation: string;
  hint?: string | null;
  choices_json: string;
  correct_index: number;
}

export function isStructuredExplanation(explanation: string): boolean {
  return explanation.includes('คิดก่อน:') && explanation.includes('คำตอบ:');
}

function splitClauses(explanation: string): string[] {
  const cleaned = explanation.trim().replace(/\s+/g, ' ');
  // Split on sentence/clause boundaries the dynamic generator uses,
  // keeping every number and word of the original text.
  const parts = cleaned
    .split(/(?<=[。\.])\s+|\s+ดังนั้น\s*|\s+แล้ว\s+(?=[ก-๙])/)
    .map((part) => part.trim().replace(/^ดังนั้น\s*/, '').trim())
    .filter((part) => part.length > 0);
  return parts.length > 0 ? parts : [cleaned];
}

/**
 * Build the structured explanation, or return null when the row should
 * not be touched (already structured, or the stored answer cannot be
 * matched to a choice).
 */
export function upgradeCustomMathExplanation(
  row: CustomExplanationRow
): string | null {
  if (row.subject !== 'math') return null;
  const explanation = String(row.explanation ?? '').trim();
  if (!explanation || isStructuredExplanation(explanation)) return null;

  let choices: unknown;
  try {
    choices = JSON.parse(row.choices_json);
  } catch {
    return null;
  }
  if (!Array.isArray(choices)) return null;
  const correct = choices[row.correct_index];
  if (typeof correct !== 'string' || !correct.trim()) return null;

  const hint = String(row.hint ?? '').trim();
  const thinkFirst = hint
    ? hint
    : `อ่านโจทย์เรื่อง${row.topic ? ` ${row.topic}` : 'นี้'}ให้ชัดว่าถามอะไร แล้วทำตามลำดับขั้น`;
  const clauses = splitClauses(explanation);
  const steps = clauses
    .map((clause, index) => `ขั้นที่ ${index + 1}: ${clause}`)
    .join('\n');

  return [
    `คิดก่อน: ${thinkFirst}`,
    steps,
    `คำตอบ: ${correct.trim()}`,
    'ตรวจคำตอบ: แทนค่าที่ได้กลับไปในเงื่อนไขของโจทย์แล้วสอดคล้องกัน และหน่วยของคำตอบตรงกับที่โจทย์ถาม',
  ].join('\n');
}

const SCIENCE_TOPIC_GUIDANCE: Array<{ keys: string[]; think: string; remember: string }> = [
  {
    keys: ['แรง', 'เคลื่อนที่', 'เสียดทาน', 'โน้มถ่วง', 'เครื่องกล', 'ความดัน', 'หนาแน่น'],
    think: 'ดูทิศทางและขนาดของแรง หรือสมบัติที่ทำให้วัตถุเคลื่อนที่ ลอย หรือจม ก่อนสรุปผล',
    remember: 'แรงทิศเดียวกันเสริมกัน แรงทิศตรงข้ามหักล้างกัน และผลที่เกิดต้องสอดคล้องกับทิศของแรงลัพธ์',
  },
  {
    keys: ['สาร', 'วัสดุ', 'สถานะ', 'แยกสาร', 'กรด', 'เบส', 'ละลาย', 'สสาร', 'เคมี'],
    think: 'แยกให้ออกว่าโจทย์ถามสมบัติของสาร การเปลี่ยนสถานะ หรือการเกิดสารใหม่ แล้วใช้สมบัติที่สังเกตได้เป็นหลักตัดสิน',
    remember: 'การเปลี่ยนสถานะไม่เกิดสารใหม่ ส่วนการเปลี่ยนแปลงทางเคมีเกิดสารใหม่และมักย้อนกลับยาก',
  },
  {
    keys: ['พลังงาน', 'ความร้อน', 'แสง', 'เสียง', 'ไฟฟ้า', 'แม่เหล็ก', 'วงจร', 'เงา'],
    think: 'ระบุชนิดพลังงานหรือปรากฏการณ์ในโจทย์ก่อน แล้วดูว่าพลังงานเดินทางหรือเปลี่ยนรูปอย่างไร',
    remember: 'พลังงานไม่หายไปแต่เปลี่ยนรูปหรือถ่ายโอนได้ ส่วนแสงและเสียงต้องดูตัวกลางและทิศการเดินทางประกอบ',
  },
  {
    keys: ['โลก', 'ดาราศาสตร์', 'สุริยะ', 'ดวงจันทร์', 'ดาว', 'หิน', 'ธรณี', 'ลม', 'อากาศ', 'วัฏจักรน้ำ', 'อวกาศ'],
    think: 'ดูตำแหน่งและการเคลื่อนที่ของโลก ดวงจันทร์ ดวงอาทิตย์ หรือการเปลี่ยนแปลงของอากาศและน้ำตามลำดับเวลา',
    remember: 'ปรากฏการณ์บนท้องฟ้าและลมฟ้าอากาศเกิดจากการเคลื่อนที่และพลังงานความร้อนที่เปลี่ยนไปตามเวลาและตำแหน่ง',
  },
  {
    keys: ['กระบวนการ', 'ทดลอง', 'ตัวแปร', 'ทักษะ'],
    think: 'แยกตัวแปรต้น ตัวแปรตาม และสิ่งที่ควบคุมให้เท่ากันก่อน แล้วจึงสรุปจากผลที่วัดได้จริง',
    remember: 'การทดลองที่ยุติธรรมเปลี่ยนปัจจัยเดียว ส่วนปัจจัยอื่นควบคุมให้เท่ากัน ข้อสรุปต้องมาจากข้อมูลที่วัดได้',
  },
];

function scienceGuidance(topic: string): { think: string; remember: string } {
  const found = SCIENCE_TOPIC_GUIDANCE.find((g) => g.keys.some((k) => topic.includes(k)));
  if (found) return found;
  return {
    think: 'ดูหน้าที่ของสิ่งมีชีวิตหรือความสัมพันธ์ระหว่างสิ่งมีชีวิตกับสิ่งแวดล้อมก่อน แล้วเชื่อมกับสิ่งที่โจทย์สังเกตได้',
    remember: 'จำความสัมพันธ์เหตุและผล: สิ่งมีชีวิตเปลี่ยนไปเพราะปัจจัยหรือหน้าที่ที่เกี่ยวข้อง ไม่ใช่เพราะตัวเลือกที่ฟังดูใกล้เคียง',
  };
}

/**
 * Science version (rev.10, standard in docs/science-explanation-standard.md):
 * คิดก่อน (principle) → สังเกต → เชื่อมหลักการกับโจทย์ (original
 * explanation clauses, facts preserved) → ตัดตัวเลือกอื่น → คำตอบ →
 * ตรวจคำตอบ/หลักจำ. Same safety rules as the math transform.
 */
export function upgradeCustomScienceExplanation(
  row: CustomExplanationRow
): string | null {
  if (row.subject !== 'science') return null;
  const explanation = String(row.explanation ?? '').trim();
  if (!explanation || isStructuredExplanation(explanation)) return null;

  let choices: unknown;
  try {
    choices = JSON.parse(row.choices_json);
  } catch {
    return null;
  }
  if (!Array.isArray(choices)) return null;
  const correct = choices[row.correct_index];
  if (typeof correct !== 'string' || !correct.trim()) return null;

  const topic = String(row.topic ?? '').trim();
  const guidance = scienceGuidance(topic);
  const hint = String(row.hint ?? '').trim();
  const thinkFirst = hint && hint.length <= 160 ? hint : guidance.think;
  const clauses = splitClauses(explanation);
  const lines = [
    `คิดก่อน: ${thinkFirst}`,
    `ขั้นที่ 1 สังเกตจากโจทย์: เรื่อง${topic || 'วิทยาศาสตร์'} ให้จับเงื่อนไขสำคัญในโจทย์และสิ่งที่ถามก่อนดูตัวเลือก`,
    ...clauses.map(
      (clause, index) => `ขั้นที่ ${index + 2} เชื่อมหลักการกับโจทย์: ${clause}`
    ),
    `ขั้นที่ ${clauses.length + 2} ตัดตัวเลือกอื่น: ตัวเลือกที่เหลือไม่สอดคล้องกับหลักการและเงื่อนไขข้างต้น จึงตัดออก เหลือตัวเลือกที่ตรงเพียงข้อเดียว`,
    `คำตอบ: ${correct.trim()}`,
    `ตรวจคำตอบ: ${guidance.remember} และคำตอบที่เลือกสอดคล้องกับเงื่อนไขในโจทย์ทุกข้อ`,
  ];
  return lines.join('\n');
}

/** Dispatch by subject for newly generated dynamic questions. */
export function upgradeCustomExplanation(
  row: CustomExplanationRow
): string | null {
  if (row.subject === 'math') return upgradeCustomMathExplanation(row);
  if (row.subject === 'science') return upgradeCustomScienceExplanation(row);
  return null;
}

export interface CustomExplanationUpgradeSummary {
  upgraded: number;
  skippedStructured: number;
  suspicious: number;
  bySubjectCustom: Record<string, number>;
}

/**
 * Upgrade every custom row of one subject currently in
 * protected_questions. `isSeedQuestion` marks code-seed ids (already
 * upgraded in the seed bank); everything else is admin-created or
 * persisted dynamic content.
 */
export function upgradeCustomExplanationsForSubject(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean,
  subject: 'math' | 'science'
): CustomExplanationUpgradeSummary {
  const summary: CustomExplanationUpgradeSummary = {
    upgraded: 0,
    skippedStructured: 0,
    suspicious: 0,
    bySubjectCustom: {},
  };
  const tableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = 'protected_questions'")
    .get() as { name: string } | undefined;
  if (!tableExists) return summary;

  db.exec(`CREATE TABLE IF NOT EXISTS explanation_upgrade_backup (
    question_id TEXT PRIMARY KEY,
    migration_key TEXT NOT NULL,
    old_explanation TEXT NOT NULL,
    backed_up_at TEXT NOT NULL
  )`);

  const rows = db
    .prepare(
      `SELECT id, subject, topic, explanation, hint, choices_json, correct_index
       FROM protected_questions`
    )
    .all() as unknown as CustomExplanationRow[];
  const customRows = rows.filter((row) => !isSeedQuestion(String(row.id)));
  for (const row of customRows) {
    summary.bySubjectCustom[row.subject] =
      (summary.bySubjectCustom[row.subject] ?? 0) + 1;
  }

  const nowIso = new Date().toISOString();
  const backupStmt = db.prepare(
    `INSERT OR IGNORE INTO explanation_upgrade_backup
       (question_id, migration_key, old_explanation, backed_up_at)
     VALUES (?, ?, ?, ?)`
  );
  const updateStmt = db.prepare(
    'UPDATE protected_questions SET explanation = ?, updated_at = ? WHERE id = ?'
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of customRows) {
      if (row.subject !== subject) continue;
      if (isStructuredExplanation(String(row.explanation ?? ''))) {
        summary.skippedStructured += 1;
        continue;
      }
      const upgraded = upgradeCustomExplanation(row);
      if (!upgraded) {
        summary.suspicious += 1;
        continue;
      }
      backupStmt.run(
        String(row.id),
        subject === 'math'
          ? CUSTOM_MATH_EXPLANATION_MIGRATION
          : CUSTOM_SCIENCE_EXPLANATION_MIGRATION,
        String(row.explanation),
        nowIso
      );
      updateStmt.run(upgraded, nowIso, String(row.id));
      summary.upgraded += 1;
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  if (summary.upgraded > 0 || summary.suspicious > 0) {
    console.log(
      `[custom-explanation:${subject}] upgraded=${summary.upgraded} ` +
        `alreadyStructured=${summary.skippedStructured} ` +
        `suspiciousSkipped=${summary.suspicious} ` +
        `customBySubject=${JSON.stringify(summary.bySubjectCustom)}`
    );
  }
  return summary;
}

export function upgradeCustomMathExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'math');
}

export function upgradeCustomScienceExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'science');
}
