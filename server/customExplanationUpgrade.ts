import type { DatabaseSync } from 'node:sqlite';

/**
 * Detailed step-by-step explanations for custom (non-seed) math questions
 * restored from Turso overrides: admin-created questions and persisted
 * DYNAMIC_* generated questions. Seed math was upgraded in rev.08; these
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

export interface CustomExplanationUpgradeSummary {
  upgraded: number;
  skippedStructured: number;
  suspicious: number;
  bySubjectCustom: Record<string, number>;
}

/**
 * Upgrade every custom math row currently in protected_questions.
 * `isSeedQuestion` marks code-seed ids (already upgraded in rev.08);
 * everything else is admin-created or persisted dynamic content.
 */
export function upgradeCustomMathExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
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
      if (row.subject !== 'math') continue;
      if (isStructuredExplanation(String(row.explanation ?? ''))) {
        summary.skippedStructured += 1;
        continue;
      }
      const upgraded = upgradeCustomMathExplanation(row);
      if (!upgraded) {
        summary.suspicious += 1;
        continue;
      }
      backupStmt.run(
        String(row.id),
        CUSTOM_MATH_EXPLANATION_MIGRATION,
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
      `[custom-explanation] upgraded=${summary.upgraded} ` +
        `alreadyStructured=${summary.skippedStructured} ` +
        `suspiciousSkipped=${summary.suspicious} ` +
        `customBySubject=${JSON.stringify(summary.bySubjectCustom)}`
    );
  }
  return summary;
}
