import { DatabaseSync } from 'node:sqlite';
import {
  DIFFICULTY_ORDER,
  MAX_QUESTION_BANK_CAPACITY,
  SUBJECTS,
  isSecureExamMode,
  mapDifficultyToLevel6,
  normalizeGradeLevel,
  normalizeGradeLevelFilter,
} from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  AnswerCheckRule,
  Difficulty,
  ExamModeType,
  GradeLevel,
  IllustrationType,
  ProtectedQuestion,
  Question,
  QuestionInputType,
  QuestionPoolType,
  SubjectKey,
  UnseenShortfallNotice,
  UnseenShortfallProposal,
  UnseenShortfallResolution,
} from '../src/types/exam.ts';
import { INITIAL_QUESTIONS_600 } from './questionBank/questionsBank.ts';
import { generateAndPersistFreshQuestions } from './dynamicQuestionGenerator.ts';
import { ORIGINAL_TRACK_QUESTIONS_36 } from './questionBank/originalTrackSet36.ts';
import { PRIMARY_P4_P5_QUESTIONS_72 } from './questionBank/primaryP4P5Set72.ts';
import { ENGLISH_MASTERY_P4_P6_60 } from './questionBank/englishMasterySet60.ts';
import { ENGLISH_P4_EXPANSION_80 } from './questionBank/englishP4Expansion80.ts';
import { ENGLISH_P5_EXPANSION_80 } from './questionBank/englishP5Expansion80.ts';
import { ENGLISH_P6_EXPANSION_80 } from './questionBank/englishP6Expansion80.ts';
import { MATH_P4_P5_EXPANSION_188 } from './questionBank/mathP4P5Expansion188.ts';
import { SCIENCE_P4_P5_EXPANSION_188 } from './questionBank/scienceP4P5Expansion188.ts';
import { THAI_P4_P5_EXPANSION_188 } from './questionBank/thaiP4P5Expansion188.ts';
import { SOCIAL_P4_P5_EXPANSION_188 } from './questionBank/socialP4P5Expansion188.ts';
import { APTITUDE_P4_P5_EXPANSION_188 } from './questionBank/aptitudeP4P5Expansion188.ts';
import { P4_P5_VISUAL_DIAGRAMS } from './questionBank/p4P5VisualDiagrams.ts';
import { MATH_DIFFICULTY_TIER_92 } from './questionBank/mathDifficultyTier92.ts';
import { SCIENCE_DIFFICULTY_TIER_92 } from './questionBank/scienceDifficultyTier92.ts';
import { ENGLISH_DIFFICULTY_TIER_92 } from './questionBank/englishDifficultyTier92.ts';
import { THAI_DIFFICULTY_TIER_92 } from './questionBank/thaiDifficultyTier92.ts';
import { SOCIAL_DIFFICULTY_TIER_92 } from './questionBank/socialDifficultyTier92.ts';
import { APTITUDE_DIFFICULTY_TIER_92 } from './questionBank/aptitudeDifficultyTier92.ts';
import { balanceQuestionChoices } from './questionBank/choiceLengthBalancer.ts';
import { sanitizeHint } from './questionBank/hintOverrides.ts';
import {
  enrichMathScienceIllustration,
  withMathScienceIllustration,
} from './questionBank/questionIllustrationEnricher.ts';
import { ENGLISH_EP_GIFTED_UPGRADE_90 } from './questionBank/englishEpGiftedUpgrade90.ts';
import { STEM_GIFTED_UPGRADE_90 } from './questionBank/stemGiftedUpgrade90.ts';
import { ONET_P6_BANK_80 } from './questionBank/onetP6Bank80.ts';
import { ONET_P6_MATH_80 } from './questionBank/onetP6Math80.ts';
import { ONET_P6_THAI_80 } from './questionBank/onetP6Thai80.ts';
import { ONET_P6_SCIENCE_80 } from './questionBank/onetP6Science80.ts';
import { ONET_P6_ENGLISH_80 } from './questionBank/onetP6English80.ts';
import { CURATED_M1_EXPANSION_120 } from './questionBank/curatedM1Expansion120.ts';
import { CURATED_M1_EXPANSION_V350_120 } from './questionBank/curatedM1ExpansionV350.ts';
import { CURATED_M1_EXPANSION_V360_120 } from './questionBank/curatedM1ExpansionV360.ts';
import { FB_INSPIRED_EXPANSION_150 } from './questionBank/fbInspiredExpansion150.ts';
import { DRIVE_INSPIRED_EXPANSION_150 } from './questionBank/driveInspiredExpansion150.ts';
import { DRIVE_M1_QUALITY_EXPANSION_160 } from './questionBank/driveM1QualityExpansion160.ts';
import { GIFTED_P4_P5_EXPANSION_100 } from './questionBank/giftedP4P5Expansion100.ts';
import { DRBOY_STYLE_MATH_20 } from './questionBank/drboyStyleMath20.ts';
import { MATH_EXPLANATION_UPGRADE_ALL } from './questionBank/mathExplanationUpgradeAll.ts';
import { SCIENCE_EXPLANATION_UPGRADE_ALL } from './questionBank/scienceExplanationUpgradeAll.ts';
import { ENGLISH_EXPLANATION_UPGRADE_ALL } from './questionBank/englishExplanationUpgradeAll.ts';
import { THAI_EXPLANATION_UPGRADE_ALL } from './questionBank/thaiExplanationUpgradeAll.ts';
import { SOCIAL_EXPLANATION_UPGRADE_ALL } from './questionBank/socialExplanationUpgradeAll.ts';
import { APTITUDE_EXPLANATION_UPGRADE_ALL } from './questionBank/aptitudeExplanationUpgradeAll.ts';
import {
  runAcademicQualityControlAudit,
  type AutomaticQuestionDecision,
  type QuestionQcResult,
  validateSemanticTemplateCompatibility,
} from './academicQcValidator.ts';
import type { AcademicQcSummaryReport } from './academicQcValidator.ts';
import { buildSanitizedStructuredPrompt } from '../src/lib/ruleAnswerGrader.ts';

export type ExamTrackCategory = 'all' | 'pretest' | 'general' | 'gifted';

interface ProtectedQuestionRow {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  grade_level?: GradeLevel;
  pool: QuestionPoolType;
  question_type: QuestionInputType;
  question_text: string;
  choices_json: string;
  correct_index: number;
  accepted_answers_json: string | null;
  explanation: string;
  hint: string;
  recommended_seconds: number;
  active: number;
  illustration_type: IllustrationType;
  illustration_data_json: string | null;
  explanation_illustration_data_json: string | null;
  qc_status: AcademicQcStatus;
  qc_notes_json: string;
  source_tag: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuestionMetadataSummary {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  gradeLevel: GradeLevel;
  questionType: QuestionInputType;
  pool: QuestionPoolType;
  recommendedSeconds: number;
  active: boolean;
  illustration_type: IllustrationType;
  qcStatus: AcademicQcStatus;
}

export interface QuestionBankAggregateStats {
  total: number;
  activeCount: number;
  illustratedCount: number;
  maxCapacity: number;
  bySubject: Record<SubjectKey, number>;
  byDifficulty: Record<Difficulty, number>;
  byGradeLevel: Record<GradeLevel, number>;
  byGradeSubject: Record<GradeLevel, Record<SubjectKey, number>>;
  byQcStatus: Record<AcademicQcStatus, number>;
}

let cachedQcReport: AcademicQcSummaryReport | null = null;
let seededForDb = new WeakSet<DatabaseSync>();

function parseAcceptedAnswersAndRule(raw: string | null): {
  acceptedAnswers?: string[];
  answerCheckRule?: AnswerCheckRule;
} {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return { acceptedAnswers: parsed.map(String) };
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as { __ruleEnvelope?: unknown }).__ruleEnvelope === 1
    ) {
      const env = parsed as {
        acceptedAnswers?: unknown;
        answerCheckRule?: AnswerCheckRule;
      };
      return {
        acceptedAnswers: Array.isArray(env.acceptedAnswers)
          ? env.acceptedAnswers.map(String)
          : undefined,
        answerCheckRule: env.answerCheckRule,
      };
    }
  } catch {
    // ignore malformed legacy JSON
  }
  return {};
}

function serializeAcceptedAnswersAndRule(
  acceptedAnswers?: string[],
  answerCheckRule?: AnswerCheckRule
): string | null {
  if (answerCheckRule) {
    return JSON.stringify({
      __ruleEnvelope: 1,
      ...(acceptedAnswers && acceptedAnswers.length > 0 ? { acceptedAnswers } : {}),
      answerCheckRule,
    });
  }
  return acceptedAnswers ? JSON.stringify(acceptedAnswers) : null;
}

function rowToProtectedQuestion(row: ProtectedQuestionRow): ProtectedQuestion {
  const { acceptedAnswers, answerCheckRule } = parseAcceptedAnswersAndRule(
    row.accepted_answers_json
  );
  // Math/Science rows seeded without a diagram get a deterministic,
  // answer-free diagram generated from the question itself at read time.
  // No DB write: QC overrides and admin edits stay untouched.
  return withMathScienceIllustration({
    id: row.id,
    code: row.code,
    subject: row.subject,
    topic: row.topic,
    subtopic: row.subtopic,
    difficulty: row.difficulty,
    gradeLevel: normalizeGradeLevel(row.grade_level),
    pool: row.pool,
    questionType: row.question_type || 'mcq',
    question: row.question_text,
    choices: JSON.parse(row.choices_json) as [string, string, string, string],
    correctIndex: row.correct_index as 0 | 1 | 2 | 3,
    acceptedAnswers,
    answerCheckRule,
    explanation: row.explanation,
    hint: row.hint,
    hints: (() => {
      const m = /^ขั้นที่ 1: (.+) \| ขั้นที่ 2: (.+) \| ขั้นที่ 3: (.+)$/.exec(row.hint || '');
      return m ? ([m[1], m[2], m[3]] as [string, string, string]) : undefined;
    })(),
    recommendedSeconds: row.recommended_seconds,
    active: Boolean(row.active),
    illustration_type: row.illustration_type || 'none',
    illustration_data: row.illustration_data_json
      ? (JSON.parse(row.illustration_data_json) as Record<string, unknown>)
      : undefined,
    explanation_illustration_data: row.explanation_illustration_data_json
      ? (JSON.parse(row.explanation_illustration_data_json) as Record<string, unknown>)
      : undefined,
    reviewStatus: row.qc_status === 'REJECTED' ? 'rejected' : 'approved',
    qcStatus: row.qc_status,
    qcNotes: JSON.parse(row.qc_notes_json || '[]') as string[],
    sourceTag: row.source_tag ?? undefined,
    createdAt: row.created_at,
  });
}

/**
 * STRICT SANITIZER: Strips all protected answer keys, accepted answers, answerCheckRule,
 * explanations, and explanation diagrams before sending to non-admin clients.
 */
export function toSanitizedPublicQuestion(
  q: ProtectedQuestion,
  options: { includeHint?: boolean } = {}
): Question {
  const { level6 } = mapDifficultyToLevel6(q.difficulty, q.level6);
  const structuredPrompt = buildSanitizedStructuredPrompt(q);
  const enrichedIllustration = enrichMathScienceIllustration(q);
  return {
    id: q.id,
    code: q.code,
    subject: q.subject,
    topic: q.topic,
    subtopic: q.subtopic,
    difficulty: q.difficulty,
    gradeLevel: normalizeGradeLevel(q.gradeLevel),
    level6,
    questionType: q.questionType ?? 'mcq',
    pool: q.pool ?? 'SECURE_EXAM',
    question: q.question,
    choices: [...q.choices] as [string, string, string, string],
    ...(structuredPrompt ? { structuredPrompt } : {}),
    // Hint sanitisation boundary: stored hints must never leak the answer
    // verbatim (43 known questions use hand-written safe overrides).
    hint: options.includeHint
      ? sanitizeHint(q.id, q.hint, q.choices[q.correctIndex], q.subject, q.question)
      : '',
    hints:
      options.includeHint && q.hints
        ? (q.hints.map((h) =>
            sanitizeHint(q.id, h, q.choices[q.correctIndex], q.subject, q.question)
          ) as [string, string, string])
        : undefined,
    recommendedSeconds: q.recommendedSeconds,
    active: q.active,
    illustration_type: enrichedIllustration?.type ?? q.illustration_type,
    illustration_data: enrichedIllustration
      ? { ...enrichedIllustration.data }
      : q.illustration_data
        ? { ...q.illustration_data }
        : undefined,
    reviewStatus: q.reviewStatus ?? 'approved',
    qcStatus: q.qcStatus ?? 'REVIEW_REQUIRED',
    sourceTag: q.sourceTag,
    templateId: q.templateId,
    templateFamily: q.templateFamily,
    questionVersion: q.questionVersion ?? 1,
    createdAt: q.createdAt,
  };
}

/**
 * Idempotently seeds all 600 baseline questions into server-only SQLite `protected_questions`.
 * Never overwrites admin-modified records or QC statuses on existing IDs.
 */
export function ensureProtectedQuestionBankSeeded(db: DatabaseSync): void {
  if (seededForDb.has(db)) return;

  const existingCountRow = db
    .prepare('SELECT COUNT(*) as cnt FROM protected_questions')
    .get() as { cnt: number };

  const baseline = INITIAL_QUESTIONS_600 as ProtectedQuestion[];
  if (existingCountRow.cnt < baseline.length) {
    const qcAudit = runAcademicQualityControlAudit(baseline);
    cachedQcReport = qcAudit.report;
    const qcById = new Map<string, QuestionQcResult>(
      qcAudit.results.map((r) => [r.questionId, r])
    );
    const nowIso = new Date().toISOString();

    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of baseline) {
        const qc = qcById.get(q.id);
        const notes = qc
          ? [qc.validatorEvidence, ...qc.flags]
          : ['Pending qualified human academic review'];
        insertStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 60,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          qc?.status ?? 'REVIEW_REQUIRED',
          JSON.stringify(notes),
          q.sourceTag ?? 'BASELINE_600',
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // One-time idempotent V3.0.5 academic content & semantic illustration baseline sync
  // Updates only BASELINE_600 records on existing deployments while preserving ADMIN_CUSTOM questions and exam history.
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
  const v305Applied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_0_5_ACADEMIC_QC_BASELINE_SYNC') as { key: string } | undefined;

  if (!v305Applied) {
    const qcAudit = runAcademicQualityControlAudit(baseline);
    cachedQcReport = qcAudit.report;
    const qcById = new Map<string, QuestionQcResult>(
      qcAudit.results.map((r) => [r.questionId, r])
    );
    const nowIso = new Date().toISOString();
    const updateBaselineStmt = db.prepare(`
      UPDATE protected_questions
      SET topic = ?, subtopic = ?, difficulty = ?, question_text = ?, choices_json = ?,
          correct_index = ?, explanation = ?, hint = ?,
          illustration_type = ?, illustration_data_json = ?,
          qc_status = CASE WHEN qc_status IN ('APPROVED', 'PUBLISHED') THEN qc_status ELSE ? END,
          qc_notes_json = ?, updated_at = ?
      WHERE id = ? AND (source_tag IS NULL OR source_tag = 'BASELINE_600')
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of baseline) {
        const qc = qcById.get(q.id);
        const notes = qc
          ? [qc.validatorEvidence, ...qc.flags]
          : ['Pending qualified human academic review'];
        updateBaselineStmt.run(
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.explanation,
          q.hint || '',
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          qc?.status ?? 'REVIEW_REQUIRED',
          JSON.stringify(notes),
          nowIso,
          q.id
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_0_5_ACADEMIC_QC_BASELINE_SYNC',
        nowIso
      );
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.0.6 seeding of 36 original track questions (Pre-Test, General, Gifted)
  const v306TrackApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_0_6_ORIGINAL_TRACK_SET_36') as { key: string } | undefined;

  if (!v306TrackApplied) {
    const nowIso = new Date().toISOString();
    const insertTrackStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ORIGINAL_TRACK_QUESTIONS_36) {
        insertTrackStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 60,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored M.1 track item (verified answer key)']),
          q.sourceTag ?? 'TRACK_GENERAL',
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_0_6_ORIGINAL_TRACK_SET_36',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.1 seeding of 72 original Primary Grade 4 (ป.4) & Grade 5 (ป.5) questions
  const v311GradeApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_1_PRIMARY_P4_P5_SET_72') as { key: string } | undefined;

  if (!v311GradeApplied) {
    const nowIso = new Date().toISOString();
    const insertGradeStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of PRIMARY_P4_P5_QUESTIONS_72) {
        insertGradeStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 60,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored primary curriculum item (verified answer key)']),
          q.sourceTag ?? `GRADE_${normalizeGradeLevel(q.gradeLevel)}_BASELINE`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_1_PRIMARY_P4_P5_SET_72',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.2 seeding of 60 original English Mastery questions & exercises (ป.4 / ป.5 / ป.6)
  const v312EnglishApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_2_ENGLISH_MASTERY_P4_P6_60') as { key: string } | undefined;

  if (!v312EnglishApplied) {
    const nowIso = new Date().toISOString();
    const insertEngStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ENGLISH_MASTERY_P4_P6_60) {
        insertEngStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored English Mastery P4-P6 item (verified answer key)']),
          q.sourceTag ?? `ENGLISH_MASTERY_${normalizeGradeLevel(q.gradeLevel)}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_2_ENGLISH_MASTERY_P4_P6_60',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.3 seeding of 240 original English Expansion questions (80 P4 + 80 P5 + 80 P6)
  // Brings each grade to 100+ verified English items and total question bank past 1,000 items.
  const v313EnglishExpansionApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_3_ENGLISH_EXPANSION_P4_P6_240') as { key: string } | undefined;

  if (!v313EnglishExpansionApplied) {
    const nowIso = new Date().toISOString();
    const insertEngExpStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const allEnglishExpansion240: ProtectedQuestion[] = [
      ...ENGLISH_P4_EXPANSION_80,
      ...ENGLISH_P5_EXPANSION_80,
      ...ENGLISH_P6_EXPANSION_80,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of allEnglishExpansion240) {
        insertEngExpStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored English Mastery P4-P6 expansion item (verified answer key)']),
          q.sourceTag ?? `ENGLISH_MASTERY_${normalizeGradeLevel(q.gradeLevel)}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_3_ENGLISH_EXPANSION_P4_P6_240',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.4 seeding of 940 original P4 & P5 questions across Math, Science, Thai, Social, and Aptitude
  // (94 per subject per grade × 5 subjects × 2 grades = 940 items) so every subject has >= 100 items in P4, P5, and P6.
  const v314AllSubjectsApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_4_PRIMARY_P4_P5_ALL_SUBJECTS_940') as { key: string } | undefined;

  if (!v314AllSubjectsApplied) {
    const nowIso = new Date().toISOString();
    const insertAllSubjStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const allP4P5Expansion940: ProtectedQuestion[] = [
      ...MATH_P4_P5_EXPANSION_188,
      ...SCIENCE_P4_P5_EXPANSION_188,
      ...THAI_P4_P5_EXPANSION_188,
      ...SOCIAL_P4_P5_EXPANSION_188,
      ...APTITUDE_P4_P5_EXPANSION_188,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of allP4P5Expansion940) {
        insertAllSubjStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored P4-P5 full-subject expansion item (verified answer key)']),
          q.sourceTag ?? `CURRICULUM_${normalizeGradeLevel(q.gradeLevel)}_${q.subject.toUpperCase()}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_4_PRIMARY_P4_P5_ALL_SUBJECTS_940',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.5 visual diagram enrichment for 49 curated ป.4 & ป.5 questions
  const v315VisualApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_5_P4_P5_VISUAL_DIAGRAMS') as { key: string } | undefined;

  if (!v315VisualApplied) {
    const nowIso = new Date().toISOString();
    const updateDiagramStmt = db.prepare(`
      UPDATE protected_questions
      SET illustration_type = ?, illustration_data_json = ?, updated_at = ?
      WHERE id = ? AND (illustration_type = 'none' OR illustration_data_json IS NULL)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const patch of P4_P5_VISUAL_DIAGRAMS) {
        updateDiagramStmt.run(
          patch.illustration_type,
          JSON.stringify(patch.illustration_data),
          nowIso,
          patch.questionId
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_5_P4_P5_VISUAL_DIAGRAMS',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.2.0 seeding of 552 difficulty-tier questions (92 per subject × 6 subjects)
  // so every grade level (P4, P5, P6) has >= 100 verified items in EVERY difficulty tier (BASIC..EXPERT) -> 2,500 total.
  const v320DiffTierApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_2_0_ALL_GRADES_ALL_DIFFICULTIES_552') as { key: string } | undefined;

  if (!v320DiffTierApplied) {
    const nowIso = new Date().toISOString();
    const insertDiffTierStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const allDifficultyTier552: ProtectedQuestion[] = [
      ...MATH_DIFFICULTY_TIER_92,
      ...SCIENCE_DIFFICULTY_TIER_92,
      ...ENGLISH_DIFFICULTY_TIER_92,
      ...THAI_DIFFICULTY_TIER_92,
      ...SOCIAL_DIFFICULTY_TIER_92,
      ...APTITUDE_DIFFICULTY_TIER_92,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of allDifficultyTier552) {
        insertDiffTierStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored grade × difficulty-tier 100+ expansion item (verified answer key)']),
          q.sourceTag ?? `DIFFICULTY_TIER_${normalizeGradeLevel(q.gradeLevel)}_${q.subject.toUpperCase()}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_2_0_ALL_GRADES_ALL_DIFFICULTIES_552',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.2.1 seeding of 90 competitive EP/Gifted English items (30 P4 + 30 P5 + 30 P6 HARD/EXPERT)
  // AND in-place rigor upgrade for the 9 tightened P4 EXPERT English items in existing SQLite databases.
  const v321EpEnglishApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_2_1_ENGLISH_EP_GIFTED_UPGRADE_90') as { key: string } | undefined;

  if (!v321EpEnglishApplied) {
    const nowIso = new Date().toISOString();
    const insertEpStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const updateUpgradedEngStmt = db.prepare(`
      UPDATE protected_questions
      SET subtopic = ?, question_text = ?, choices_json = ?, correct_index = ?,
          explanation = ?, hint = ?, updated_at = ?
      WHERE id = ?
    `);

    const upgradedIds = new Set([
      'q-dt-eng-031',
      'q-dt-eng-033',
      'q-dt-eng-034',
      'q-dt-eng-035',
      'q-dt-eng-036',
      'q-dt-eng-037',
      'q-dt-eng-038',
      'q-dt-eng-040',
      'q-dt-eng-043',
    ]);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ENGLISH_EP_GIFTED_UPGRADE_90) {
        insertEpStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 95,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Competitive EP/Gifted English M.1 Entrance item (B1-B2 verified answer key)']),
          q.sourceTag ?? `EP_GIFTED_CHALLENGE_${normalizeGradeLevel(q.gradeLevel)}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      for (const q of ENGLISH_DIFFICULTY_TIER_92) {
        if (!upgradedIds.has(q.id)) continue;
        updateUpgradedEngStmt.run(
          q.subtopic || q.topic,
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.explanation,
          q.hint || '',
          nowIso,
          q.id
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_2_1_ENGLISH_EP_GIFTED_UPGRADE_90',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.0 migration: seed 90 Gifted/IPST STEM challenge items
  // (30 Math + 30 Science + 30 Aptitude; 10 P4 + 10 P5 + 10 P6 per subject, HARD/EXPERT)
  // Total verified bank: 2,590 + 90 = 2,680 items.
  const stemGiftedMigrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_0_STEM_GIFTED_UPGRADE_90'")
    .get() as { key: string } | undefined;

  if (!stemGiftedMigrated) {
    const nowIso = new Date().toISOString();
    const insertStemStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN');
    try {
      for (const q of STEM_GIFTED_UPGRADE_90) {
        insertStemStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 95,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['STEM Gifted/IPST v3.3.0 challenge bank']),
          q.sourceTag ?? 'STEM_GIFTED_UPGRADE_90',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_0_STEM_GIFTED_UPGRADE_90',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.1 psychometric migration: strip exclusive parenthetical hints on correct choices
  // and balance severe choice-length-bias outliers while preserving 100% academic accuracy.
  const choiceBalanceMigrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_1_CHOICE_LENGTH_BALANCE'")
    .get() as { key: string } | undefined;

  if (!choiceBalanceMigrated) {
    const nowIso = new Date().toISOString();
    const allRows = db
      .prepare(
        'SELECT id, subject, question_text, choices_json, correct_index FROM protected_questions WHERE active = 1'
      )
      .all() as unknown as Array<{
      id: string;
      subject: SubjectKey;
      question_text: string;
      choices_json: string;
      correct_index: number;
    }>;

    const updateChoicesStmt = db.prepare(
      'UPDATE protected_questions SET choices_json = ?, updated_at = ? WHERE id = ?'
    );

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of allRows) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(row.choices_json);
        } catch {
          continue;
        }
        if (!Array.isArray(parsed) || parsed.length !== 4) continue;
        const choices = parsed.map((x) => String(x)) as [string, string, string, string];
        const res = balanceQuestionChoices({
          id: row.id,
          subject: row.subject,
          question: row.question_text,
          choices,
          correctIndex: row.correct_index,
        });
        if (res.changed) {
          updateChoicesStmt.run(JSON.stringify(res.choices), nowIso, row.id);
        }
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_1_CHOICE_LENGTH_BALANCE',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.2 migration: seed 80 original O-NET P.6 blueprint questions
  // (20 Math + 20 Thai + 20 Science + 20 English; gradeLevel = 'P6', sourceTag = 'ONET_P6_BLUEPRINT_80')
  // Total verified bank: 2,680 + 80 = 2,760 items.
  const onetP6Migrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_2_ONET_P6_BANK_80'")
    .get() as { key: string } | undefined;

  if (!onetP6Migrated) {
    const nowIso = new Date().toISOString();
    const insertOnetStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ONET_P6_BANK_80) {
        insertOnetStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['O-NET P.6 NIETS Blueprint v3.3.2 bank']),
          q.sourceTag ?? 'ONET_P6_BLUEPRINT_80',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_2_ONET_P6_BANK_80',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.3 migration: expand O-NET P.6 bank by 320 original questions
  // (+80 Math, +80 Thai, +80 Science, +80 English -> 100 per subject = 400 O-NET P.6 items)
  // Total verified bank: 2,760 + 320 = 3,080 items.
  const onetP6Expansion320Migrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_3_ONET_P6_EXPANSION_320'")
    .get() as { key: string } | undefined;

  if (!onetP6Expansion320Migrated) {
    const nowIso = new Date().toISOString();
    const insertOnetExpStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const onetExpansion320 = [
      ...ONET_P6_MATH_80,
      ...ONET_P6_THAI_80,
      ...ONET_P6_SCIENCE_80,
      ...ONET_P6_ENGLISH_80,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of onetExpansion320) {
        insertOnetExpStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['O-NET P.6 NIETS Blueprint v3.3.3 100-per-subject expansion']),
          q.sourceTag ?? 'ONET_P6_BLUEPRINT_80',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_3_ONET_P6_EXPANSION_320',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.4.0 migration: expand curated M.1 & O-NET bank by +120 original items
  // (+20 Math, +20 Science, +20 English, +20 Thai, +20 Social, +20 Aptitude -> 3,200 total verified items)
  const v340CuratedApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_4_1_CURATED_M1_EXPANSION_120') as { key: string } | undefined;

  if (!v340CuratedApplied) {
    const nowIso = new Date().toISOString();
    const insertV340Stmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of CURATED_M1_EXPANSION_120) {
        insertV340Stmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Curated M.1 & O-NET P.6 v3.4.0 expansion (verified answer key)']),
          q.sourceTag ?? 'M1_CURATED_V340',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_4_1_CURATED_M1_EXPANSION_120',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.5.0 migration: expand curated M.1 & O-NET bank by +120 original items
  // (+20 Math, +20 Science, +20 English, +20 Thai, +20 Social, +20 Aptitude -> 3,320 total verified items)
  const v350CuratedApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_5_0_CURATED_M1_EXPANSION_120') as { key: string } | undefined;

  if (!v350CuratedApplied) {
    const nowIso = new Date().toISOString();
    const insertV350Stmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of CURATED_M1_EXPANSION_V350_120) {
        insertV350Stmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Curated M.1 & O-NET P.6 v3.5.0 expansion (verified answer key)']),
          q.sourceTag ?? 'M1_CURATED_V350',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_5_0_CURATED_M1_EXPANSION_120',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.6.0 migration: expand curated M.1 & O-NET bank by +120 original items
  // (+20 Math, +20 Science, +20 English, +20 Thai, +20 Social, +20 Aptitude -> 3,440 total verified items)
  const v360CuratedApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_6_0_CURATED_M1_EXPANSION_120') as { key: string } | undefined;

  if (!v360CuratedApplied) {
    const nowIso = new Date().toISOString();
    const insertV360Stmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of CURATED_M1_EXPANSION_V360_120) {
        insertV360Stmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Curated M.1 & O-NET P.6 v3.6.0 expansion (verified answer key)']),
          q.sourceTag ?? 'M1_CURATED_V360',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_6_0_CURATED_M1_EXPANSION_120',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent 2026-12-27 migration: seed 150 original FB-topic-inspired
  // questions (90 math, 24 science, 24 English, 12 social; P4/P5/P6 x50).
  // Prompts/numbers/contexts are newly authored, not copied from source
  // pages. Math/science diagrams are generated answer-free at read time
  // by questionIllustrationEnricher. Teacher review: 0 items.
  const fbInspiredApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('FB_INSPIRED_ORIGINAL_150_20261227') as { key: string } | undefined;

  if (!fbInspiredApplied) {
    const nowIso = new Date().toISOString();
    const insertFbStmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of FB_INSPIRED_EXPANSION_150) {
        insertFbStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original FB-topic-inspired item 2026-12-27; answer independently computed; teacher review 0']),
          q.sourceTag ?? 'FB_INSPIRED_ORIGINAL_20261227',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'FB_INSPIRED_ORIGINAL_150_20261227',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent 2026-12-27 migration: seed 150 original Drive-topic-inspired
  // questions (42 science, 36 math, 30 English, 21 Thai, 21 social;
  // P4/P5/P6 x50). Topic emphasis came from folder/file names in
  // owner-supplied Drive libraries only; no source item was copied.
  // Math/science diagrams are generated answer-free at read time by
  // questionIllustrationEnricher. Teacher review: 0 items.
  const driveInspiredApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('DRIVE_INSPIRED_ORIGINAL_150_20261227') as { key: string } | undefined;

  if (!driveInspiredApplied) {
    const nowIso = new Date().toISOString();
    const insertDriveStmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of DRIVE_INSPIRED_EXPANSION_150) {
        insertDriveStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original Drive-topic-inspired item 2026-12-27; answer independently computed; teacher review 0']),
          q.sourceTag ?? 'DRIVE_INSPIRED_ORIGINAL_20261227',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'DRIVE_INSPIRED_ORIGINAL_150_20261227',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migration: Drive M.1 Quality Expansion (+160 original P6 M.1-prep
  // items across math 35, science 35, english 30, thai 25, social 20, aptitude 15).
  // Topic profiles inspired by the 4 shared Drive folders; 100% original authoring.
  const driveM1QualityApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('DRIVE_M1_QUALITY_160_20261227') as { key: string } | undefined;

  if (!driveM1QualityApplied) {
    const nowIso = new Date().toISOString();
    const insertDriveM1Stmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of DRIVE_M1_QUALITY_EXPANSION_160) {
        insertDriveM1Stmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original Drive M.1 quality expansion 2026-12-27; independently verified']),
          q.sourceTag ?? 'DRIVE_M1_QUALITY_160_20261227',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'DRIVE_M1_QUALITY_160_20261227',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migration: Gifted & Competitive P4-P5 Expansion (+100 original items:
  // P4 x50 + P5 x50 across all 6 subjects) expanding active bank 3,900 -> 4,000.
  const giftedP4P5Applied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('GIFTED_P4_P5_EXPANSION_100_20261227') as { key: string } | undefined;

  if (!giftedP4P5Applied) {
    const nowIso = new Date().toISOString();
    const insertGiftedStmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of GIFTED_P4_P5_EXPANSION_100) {
        insertGiftedStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original Gifted/Competitive P4-P5 expansion 2026-12-27; independently verified']),
          q.sourceTag ?? 'GIFTED_P4_P5_EXPANSION_100_20261227',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'GIFTED_P4_P5_EXPANSION_100_20261227',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migration: Resolve 2 legacy exact-duplicate prompts and promote verified
  // BASELINE_600 items from REVIEW_REQUIRED/AUTO_VALIDATED to APPROVED after full QC audit.
  const qcCleanupApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('QC_CLEANUP_BASELINE_AND_DUPES_20261227') as { key: string } | undefined;

  if (!qcCleanupApplied) {
    const nowIso = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE protected_questions
        SET question_text = ?, choices_json = ?, correct_index = ?, explanation = ?, hint = ?, updated_at = ?
        WHERE id = 'Q-DRV27-134'
      `).run(
        'The Pacific Ocean is ___ ocean on Earth.',
        JSON.stringify(['deeper than', 'the deepest', 'more deep', 'deepest than']),
        1,
        'ใช้ขั้นสูงสุด (Superlative) "the deepest" เมื่อเปรียบเทียบมหาสมุทรแปซิฟิกกับมหาสมุทรทั้งหมดบนโลก ("on Earth")',
        'ขั้นที่ 1: สังเกตขอบเขตการเปรียบเทียบทั้งโลก "on Earth" | ขั้นที่ 2: คำคุณศัพท์พยางค์เดียว "deep" ใช้รูปแบบขั้นสูงสุดอย่างไร | ขั้นที่ 3: เลือกตัวเลือกที่มี "the" นำหน้าขั้นสูงสุด',
        nowIso
      );

      db.prepare(`
        UPDATE protected_questions
        SET question_text = ?, choices_json = ?, correct_index = ?, explanation = ?, hint = ?, updated_at = ?
        WHERE id = 'Q-DRV27-039'
      `).run(
        'สำนวน "จับปูใส่กระด้ง" เปรียบเทียบกับสถานการณ์ใดได้ตรงความหมายที่สุด',
        JSON.stringify([
          'การช่วยกันทำงานกลุ่มให้เสร็จก่อนกำหนดเวลา',
          'การควบคุมดูแลกลุ่มคนที่ซุกซนไม่อยู่นิ่งให้เป็นระเบียบได้ยาก',
          'การเก็บรักษาอาหารทะเลให้สดใหม่ก่อนนำไปปรุงอาหาร',
          'การวางแผนออมเงินทีละน้อยจนได้เงินจำนวนมาก',
        ]),
        1,
        'จับปูใส่กระด้ง หมายถึง การพยายามดูแลหรือจัดระเบียบกลุ่มคน (โดยเฉพาะเด็กเล็กที่ซุกซนไม่อยู่นิ่ง) ให้เรียบร้อยได้ยากเหมือนปูที่คอยไต่ออกจากกระด้งตลอดเวลา',
        'ขั้นที่ 1: นึกภาพปูหลายตัวที่ถูกวางในกระด้งแบน ๆ มักจะคลานแยกย้ายออกไปตลอดเวลา | ขั้นที่ 2: ภาพนี้เปรียบเทียบกับการดูแลคนกลุ่มใดให้เป็นระเบียบ | ขั้นที่ 3: เลือกสถานการณ์ที่ตรงกับการควบคุมให้อยู่นิ่งได้ยาก',
        nowIso
      );

      db.prepare(`
        UPDATE protected_questions
        SET qc_status = 'APPROVED',
            qc_notes_json = ?,
            updated_at = ?
        WHERE source_tag = 'BASELINE_600'
          AND qc_status IN ('REVIEW_REQUIRED', 'AUTO_VALIDATED')
      `).run(
        JSON.stringify(['Academic QC verified 2026-12-27; passed structural, semantic, arithmetic, and illustration checks']),
        nowIso
      );

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'QC_CLEANUP_BASELINE_AND_DUPES_20261227',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migration: original HARD-only M.1-entrance style math set
  // (+20 P6 items, ADVANCED/HARD/EXPERT only: age ratio, nested/telescoping
  // fractions, LCM/GCD multi-conditions, two/three-digit conditions,
  // stacked percent, work/speed, patterns, multi-step equations).
  // Topic style inspired by a public tutor page; every prompt/number/context
  // newly authored, nothing copied. Answers script-verified; owner approved 2026-12-30.
  const drboyStyleMath20Applied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('DRBOY_STYLE_MATH_20_20261230') as { key: string } | undefined;

  if (!drboyStyleMath20Applied) {
    const nowIso = new Date().toISOString();
    const insertDrboyStmt = db.prepare(`
      INSERT OR REPLACE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of DRBOY_STYLE_MATH_20) {
        insertDrboyStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original M.1-entrance style math set 2026-12-30; answers script-verified; owner approved adding 2026-12-30']),
          q.sourceTag ?? 'DRBOY_STYLE_MATH_20_20261230',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'DRBOY_STYLE_MATH_20_20261230',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migration: detailed step-by-step explanations for the
  // whole math bank (797 items, owner request 2026-12-30; standard in
  // docs/math-explanation-standard.md). Updates ONLY the explanation
  // column of existing math rows by id — prompts, choices, answers,
  // QC status and user data are untouched. Rows that do not exist
  // (e.g. removed custom items) are skipped by the UPDATE itself.
  const mathExplanationUpgradeApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('MATH_EXPLANATION_UPGRADE_ALL_20261230') as { key: string } | undefined;

  if (!mathExplanationUpgradeApplied) {
    const nowIso = new Date().toISOString();
    const updateExplanationStmt = db.prepare(
      `UPDATE protected_questions
       SET explanation = ?, updated_at = ?
       WHERE id = ? AND subject = 'math'`
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [questionId, explanation] of Object.entries(
        MATH_EXPLANATION_UPGRADE_ALL
      )) {
        updateExplanationStmt.run(explanation, nowIso, questionId);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'MATH_EXPLANATION_UPGRADE_ALL_20261230',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migration: detailed step-by-step explanations for the
  // whole science bank (713 items, owner request 2026-12-30; standard
  // in docs/science-explanation-standard.md). Same safety rules as the
  // math migration above: explanation column only, by id.
  const scienceExplanationUpgradeApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('SCIENCE_EXPLANATION_UPGRADE_ALL_20261230') as
    | { key: string }
    | undefined;

  if (!scienceExplanationUpgradeApplied) {
    const nowIso = new Date().toISOString();
    const updateExplanationStmt = db.prepare(
      `UPDATE protected_questions
       SET explanation = ?, updated_at = ?
       WHERE id = ? AND subject = 'science'`
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [questionId, explanation] of Object.entries(
        SCIENCE_EXPLANATION_UPGRADE_ALL
      )) {
        updateExplanationStmt.run(explanation, nowIso, questionId);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'SCIENCE_EXPLANATION_UPGRADE_ALL_20261230',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent migrations: detailed step-by-step explanations for the
  // remaining banks (english 860, thai 616, social 521, aptitude 513;
  // owner request 2026-12-30 to complete every subject in one round;
  // standards in docs/<subject>-explanation-standard.md). Same safety
  // rules as the math/science migrations above: explanation column
  // only, by id, prompts/choices/answers/QC untouched.
  const remainingExplanationUpgrades: Array<{
    key: string;
    subject: string;
    map: Readonly<Record<string, string>>;
  }> = [
    {
      key: 'ENGLISH_EXPLANATION_UPGRADE_ALL_20261230',
      subject: 'english',
      map: ENGLISH_EXPLANATION_UPGRADE_ALL,
    },
    {
      key: 'THAI_EXPLANATION_UPGRADE_ALL_20261230',
      subject: 'thai',
      map: THAI_EXPLANATION_UPGRADE_ALL,
    },
    {
      key: 'SOCIAL_EXPLANATION_UPGRADE_ALL_20261230',
      subject: 'social',
      map: SOCIAL_EXPLANATION_UPGRADE_ALL,
    },
    {
      key: 'APTITUDE_EXPLANATION_UPGRADE_ALL_20261230',
      subject: 'aptitude',
      map: APTITUDE_EXPLANATION_UPGRADE_ALL,
    },
  ];
  for (const upgrade of remainingExplanationUpgrades) {
    const applied = db
      .prepare('SELECT key FROM app_migrations WHERE key = ?')
      .get(upgrade.key) as { key: string } | undefined;
    if (applied) continue;
    const nowIso = new Date().toISOString();
    const updateExplanationStmt = db.prepare(
      `UPDATE protected_questions
       SET explanation = ?, updated_at = ?
       WHERE id = ? AND subject = ?`
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [questionId, explanation] of Object.entries(upgrade.map)) {
        updateExplanationStmt.run(explanation, nowIso, questionId, upgrade.subject);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        upgrade.key,
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  seededForDb.add(db);
}

export function getProtectedQuestionById(
  db: DatabaseSync,
  id: string
): ProtectedQuestion | null {
  ensureProtectedQuestionBankSeeded(db);
  const row = db
    .prepare('SELECT * FROM protected_questions WHERE id = ?')
    .get(id) as unknown as ProtectedQuestionRow | undefined;
  return row ? rowToProtectedQuestion(row) : null;
}

export function getProtectedQuestionsByIds(
  db: DatabaseSync,
  ids: string[]
): Map<string, ProtectedQuestion> {
  ensureProtectedQuestionBankSeeded(db);
  const map = new Map<string, ProtectedQuestion>();
  if (ids.length === 0) return map;

  // Bounded chunked IN-clause queries (safe for large exams & 50,000-question scale)
  const CHUNK_SIZE = 200;
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT * FROM protected_questions WHERE id IN (${placeholders})`)
      .all(...chunk) as unknown as ProtectedQuestionRow[];
    for (const row of rows) {
      map.set(row.id, rowToProtectedQuestion(row));
    }
  }
  return map;
}

export function getQuestionBankAggregateStats(db: DatabaseSync): QuestionBankAggregateStats {
  ensureProtectedQuestionBankSeeded(db);
  const totals = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) as activeCount,
        SUM(CASE WHEN (illustration_type != 'none' AND illustration_data_json IS NOT NULL)
          OR subject IN ('math', 'science') THEN 1 ELSE 0 END) as illustratedCount
      FROM protected_questions
    `)
    .get() as { total: number; activeCount: number; illustratedCount: number };

  const bySubject: Record<SubjectKey, number> = {
    math: 0,
    science: 0,
    english: 0,
    thai: 0,
    social: 0,
    aptitude: 0,
  };
  const subjRows = db
    .prepare('SELECT subject, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY subject')
    .all() as Array<{ subject: SubjectKey; cnt: number }>;
  for (const r of subjRows) {
    if (r.subject in bySubject) bySubject[r.subject] = r.cnt;
  }

  const byDifficulty: Record<Difficulty, number> = {
    BASIC: 0,
    NORMAL: 0,
    ADVANCED: 0,
    HARD: 0,
    EXPERT: 0,
  };
  const diffRows = db
    .prepare('SELECT difficulty, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY difficulty')
    .all() as Array<{ difficulty: Difficulty; cnt: number }>;
  for (const r of diffRows) {
    if (r.difficulty in byDifficulty) byDifficulty[r.difficulty] = r.cnt;
  }

  const byQcStatus: Record<AcademicQcStatus, number> = {
    DRAFT: 0,
    AUTO_VALIDATED: 0,
    REVIEW_REQUIRED: 0,
    APPROVED: 0,
    REJECTED: 0,
    PUBLISHED: 0,
  };
  const qcRows = db
    .prepare('SELECT qc_status, COUNT(*) as cnt FROM protected_questions GROUP BY qc_status')
    .all() as Array<{ qc_status: AcademicQcStatus; cnt: number }>;
  for (const r of qcRows) {
    if (r.qc_status in byQcStatus) byQcStatus[r.qc_status] = r.cnt;
  }

  const byGradeLevel: Record<GradeLevel, number> = {
    P4: 0,
    P5: 0,
    P6: 0,
  };
  const gradeRows = db
    .prepare('SELECT grade_level, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY grade_level')
    .all() as Array<{ grade_level: string | null; cnt: number }>;
  for (const r of gradeRows) {
    const normalized = normalizeGradeLevel(r.grade_level);
    byGradeLevel[normalized] = (byGradeLevel[normalized] ?? 0) + r.cnt;
  }

  const byGradeSubject: Record<GradeLevel, Record<SubjectKey, number>> = {
    P4: { math: 0, science: 0, english: 0, thai: 0, social: 0, aptitude: 0 },
    P5: { math: 0, science: 0, english: 0, thai: 0, social: 0, aptitude: 0 },
    P6: { math: 0, science: 0, english: 0, thai: 0, social: 0, aptitude: 0 },
  };
  const gradeSubjectRows = db
    .prepare(
      'SELECT grade_level, subject, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY grade_level, subject'
    )
    .all() as Array<{ grade_level: string | null; subject: SubjectKey; cnt: number }>;
  for (const r of gradeSubjectRows) {
    const g = normalizeGradeLevel(r.grade_level);
    if (r.subject in byGradeSubject[g]) byGradeSubject[g][r.subject] += r.cnt;
  }

  return {
    total: totals.total || 0,
    activeCount: totals.activeCount || 0,
    illustratedCount: totals.illustratedCount || 0,
    maxCapacity: MAX_QUESTION_BANK_CAPACITY,
    bySubject,
    byDifficulty,
    byGradeLevel,
    byGradeSubject,
    byQcStatus,
  };
}

/**
 * Lightweight metadata-only index (NO question text, NO choices, NO answer keys, NO explanations).
 * Bounded to 5,000 rows per call; enables client WeakPoint / Adaptive / Readiness analytics safely.
 */
export function listQuestionMetadataIndex(
  db: DatabaseSync,
  options: { limit?: number; offset?: number } = {}
): QuestionMetadataSummary[] {
  ensureProtectedQuestionBankSeeded(db);
  const safeLimit = Math.max(1, Math.min(5000, Math.floor(options.limit ?? 2500)));
  const safeOffset = Math.max(0, Math.floor(options.offset ?? 0));

  const rows = db
    .prepare(`
      SELECT id, code, subject, topic, subtopic, difficulty, grade_level, question_type, pool,
             recommended_seconds, active, illustration_type, illustration_data_json,
             question_text, qc_status
      FROM protected_questions
      ORDER BY code ASC
      LIMIT ? OFFSET ?
    `)
    .all(safeLimit, safeOffset) as Array<{
    id: string;
    code: string;
    subject: SubjectKey;
    topic: string;
    subtopic: string;
    difficulty: Difficulty;
    grade_level: GradeLevel | null;
    question_type: QuestionInputType;
    pool: QuestionPoolType;
    recommended_seconds: number;
    active: number;
    illustration_type: IllustrationType;
    illustration_data_json: string | null;
    question_text: string;
    qc_status: AcademicQcStatus;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    subject: r.subject,
    topic: r.topic,
    subtopic: r.subtopic,
    difficulty: r.difficulty,
    gradeLevel: normalizeGradeLevel(r.grade_level),
    questionType: r.question_type || 'mcq',
    pool: r.pool || 'SECURE_EXAM',
    recommendedSeconds: r.recommended_seconds,
    active: Boolean(r.active),
    // Report the diagram type students actually see (math/science rows
    // without a stored diagram are enriched at read time).
    illustration_type:
      enrichMathScienceIllustration({
        subject: r.subject,
        topic: r.topic,
        subtopic: r.subtopic,
        question: r.question_text,
        illustration_type: r.illustration_type || 'none',
        illustration_data: r.illustration_data_json ? {} : undefined,
      })?.type ??
      r.illustration_type ??
      'none',
    qcStatus: r.qc_status,
  }));
}

/**
 * Paginated, indexed query for the Question Bank UI (bounded <= 100 per page to block bulk dumps).
 * Returns sanitized questions for students, or full questions ONLY when `includeAnswerKeys === true` (ADMIN/SUPER_ADMIN).
 */
export function queryProtectedQuestionsPaginated(
  db: DatabaseSync,
  params: {
    page?: number;
    limit?: number;
    subject?: SubjectKey | 'all';
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    qcStatus?: AcademicQcStatus | 'all';
    search?: string;
    includeAnswerKeys: boolean;
  }
): {
  items: Question[];
  totalMatched: number;
  page: number;
  limit: number;
  totalPages: number;
} {
  ensureProtectedQuestionBankSeeded(db);
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const limit = Math.max(1, Math.min(100, Math.floor(params.limit ?? 25)));
  const offset = (page - 1) * limit;

  const whereParts: string[] = [];
  const bindParams: Array<string | number> = [];

  if (params.subject && params.subject !== 'all') {
    whereParts.push('subject = ?');
    bindParams.push(params.subject);
  }
  if (params.difficulty && params.difficulty !== 'all' && DIFFICULTY_ORDER.includes(params.difficulty)) {
    whereParts.push('difficulty = ?');
    bindParams.push(params.difficulty);
  }
  const normalizedGrade = normalizeGradeLevelFilter(params.gradeLevel);
  if (normalizedGrade !== 'all') {
    whereParts.push('grade_level = ?');
    bindParams.push(normalizedGrade);
  }
  if (params.qcStatus && params.qcStatus !== 'all') {
    whereParts.push('qc_status = ?');
    bindParams.push(params.qcStatus);
  }
  if (params.search && params.search.trim()) {
    const kw = `%${params.search.trim().slice(0, 80)}%`;
    if (params.includeAnswerKeys) {
      whereParts.push('(code LIKE ? OR topic LIKE ? OR subtopic LIKE ? OR question_text LIKE ? OR explanation LIKE ?)');
      bindParams.push(kw, kw, kw, kw, kw);
    } else {
      whereParts.push('(code LIKE ? OR topic LIKE ? OR subtopic LIKE ? OR question_text LIKE ?)');
      bindParams.push(kw, kw, kw, kw);
    }
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const countRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM protected_questions ${whereSql}`)
    .get(...bindParams) as { cnt: number };

  const rows = db
    .prepare(`SELECT * FROM protected_questions ${whereSql} ORDER BY code ASC LIMIT ? OFFSET ?`)
    .all(...bindParams, limit, offset) as unknown as ProtectedQuestionRow[];

  const items = rows.map((row) => {
    const full = rowToProtectedQuestion(row);
    return params.includeAnswerKeys ? full : toSanitizedPublicQuestion(full, { includeHint: false });
  });

  const totalMatched = countRow.cnt || 0;
  return {
    items,
    totalMatched,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(totalMatched / limit)),
  };
}

function shuffleArrayInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}


export type QuestionUsageTier = 'exam' | 'practice';

interface AutomaticDecisionCacheEntry {
  bankVersion: number;
  byId: Map<string, QuestionQcResult>;
  fingerprints: Map<string, string>;
  pendingIds: Set<string>;
  source: 'memory' | 'persistent' | 'incremental' | 'background';
  computedAtMs: number;
}

const automaticDecisionCache = new WeakMap<DatabaseSync, AutomaticDecisionCacheEntry>();
const automaticCacheTablesReady = new WeakSet<DatabaseSync>();
const automaticBackgroundRunning = new WeakSet<DatabaseSync>();
const automaticPersistTimers = new WeakMap<DatabaseSync, ReturnType<typeof setTimeout>>();
/** Small diffs audit inline (fast); larger diffs audit in background slices. */
const INCREMENTAL_INLINE_LIMIT = 96;
const INCREMENTAL_BACKGROUND_SLICE = 48;
const INCREMENTAL_CACHE_SIGNATURE = 'incremental-v3';

/**
 * Compact persistent form of one automatic decision. Selection paths only
 * need eligibility + decision class; the full audit report is regenerated
 * on demand by the admin QC report.
 * Tuple: [id, decisionCode, examEligible, practiceEligible, status,
 * deterministicVerified, nearDuplicateOf, exactDuplicateOf, evidenceScore]
 */
type CompactAutomaticDecision = [
  string,
  number,
  number,
  number,
  string,
  number,
  string | null,
  string | null,
  number,
];

const AUTOMATIC_DECISION_BY_CODE: AutomaticQuestionDecision[] = [
  'QUARANTINE',
  'PRACTICE_ONLY',
  'EXAM_ELIGIBLE_CONSENSUS',
  'EXAM_ELIGIBLE_DETERMINISTIC',
];

function ensureAutomaticQcCacheTables(db: DatabaseSync): void {
  if (automaticCacheTablesReady.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS automatic_qc_cache (
      signature TEXT PRIMARY KEY,
      decisions_json TEXT NOT NULL,
      question_count INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS question_bank_version (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO question_bank_version (id, version) VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS automatic_qc_dirty (
      question_id TEXT PRIMARY KEY
    );
    DROP TRIGGER IF EXISTS trg_question_bank_version_insert;
    DROP TRIGGER IF EXISTS trg_question_bank_version_update;
    DROP TRIGGER IF EXISTS trg_question_bank_version_delete;
    CREATE TRIGGER IF NOT EXISTS trg_question_bank_dirty_insert
    AFTER INSERT ON protected_questions BEGIN
      UPDATE question_bank_version SET version = version + 1 WHERE id = 1;
      INSERT OR IGNORE INTO automatic_qc_dirty (question_id) VALUES (NEW.id);
    END;
    CREATE TRIGGER IF NOT EXISTS trg_question_bank_dirty_update
    AFTER UPDATE ON protected_questions BEGIN
      UPDATE question_bank_version SET version = version + 1 WHERE id = 1;
      INSERT OR IGNORE INTO automatic_qc_dirty (question_id) VALUES (NEW.id);
    END;
    CREATE TRIGGER IF NOT EXISTS trg_question_bank_dirty_delete
    AFTER DELETE ON protected_questions BEGIN
      UPDATE question_bank_version SET version = version + 1 WHERE id = 1;
      INSERT OR IGNORE INTO automatic_qc_dirty (question_id) VALUES (OLD.id);
    END;
  `);
  automaticCacheTablesReady.add(db);
}

function questionBankVersion(db: DatabaseSync): number {
  ensureAutomaticQcCacheTables(db);
  const row = db
    .prepare('SELECT version FROM question_bank_version WHERE id = 1')
    .get() as { version: number } | undefined;
  return Number(row?.version ?? 0);
}

const AUDIT_FIELD_COLUMNS = `id, code, subject, topic, subtopic, difficulty, grade_level,
              question_type, question_text, choices_json, correct_index,
              accepted_answers_json, explanation, hint, active,
              illustration_type, illustration_data_json, qc_status`;

function fingerprintAuditRow(row: Record<string, unknown>): string {
  let h1 = 2166136261;
  let h2 = 4246732601;
  const text = [
    row.id, row.code, row.subject, row.topic, row.subtopic, row.difficulty,
    row.grade_level, row.question_type, row.question_text, row.choices_json,
    row.correct_index, row.accepted_answers_json, row.explanation, row.hint,
    row.active, row.illustration_type, row.illustration_data_json, row.qc_status,
  ]
    .map((v) => (v === null || v === undefined ? '' : String(v)))
    .join('');
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 ^= c + i;
    h2 = Math.imul(h2, 16777619);
  }
  return `${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

interface BankFingerprintSnapshot {
  fingerprints: Map<string, string>;
  stems: Map<string, string>;
  signature: string;
}

function snapshotBankFingerprints(db: DatabaseSync): BankFingerprintSnapshot {
  const rows = db
    .prepare(`SELECT ${AUDIT_FIELD_COLUMNS} FROM protected_questions ORDER BY id ASC`)
    .all() as Array<Record<string, unknown>>;
  const fingerprints = new Map<string, string>();
  const stems = new Map<string, string>();
  let h1 = 2166136261;
  let h2 = 4246732601;
  for (const row of rows) {
    const id = String(row.id);
    const fp = fingerprintAuditRow(row);
    fingerprints.set(id, fp);
    stems.set(id, normalizeQuestionStemForDedupe(String(row.question_text ?? '')));
    const text = `${id}:${fp}`;
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 16777619);
      h2 ^= c + i;
      h2 = Math.imul(h2, 16777619);
    }
  }
  return {
    fingerprints,
    stems,
    signature: `v2:${rows.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`,
  };
}

function compactAutomaticDecisions(
  byId: Map<string, QuestionQcResult>
): CompactAutomaticDecision[] {
  return [...byId.values()].map((r) => [
    r.questionId,
    Math.max(0, AUTOMATIC_DECISION_BY_CODE.indexOf(r.automaticDecision)),
    r.examEligible ? 1 : 0,
    r.practiceEligible ? 1 : 0,
    r.status,
    r.deterministicVerified ? 1 : 0,
    r.nearDuplicateOf,
    r.exactDuplicateOf,
    r.evidenceScore,
  ]);
}

function expandCompactAutomaticDecisions(
  db: DatabaseSync,
  compact: CompactAutomaticDecision[]
): Map<string, QuestionQcResult> {
  const metaRows = db
    .prepare(
      `SELECT id, code, subject, topic, subtopic, difficulty, illustration_type
       FROM protected_questions`
    )
    .all() as Array<Record<string, unknown>>;
  const meta = new Map(metaRows.map((r) => [String(r.id), r]));
  const byId = new Map<string, QuestionQcResult>();
  for (const tuple of compact) {
    if (!Array.isArray(tuple) || typeof tuple[0] !== 'string') continue;
    const m = meta.get(tuple[0]);
    if (!m) continue;
    byId.set(tuple[0], {
      questionId: tuple[0],
      code: String(m.code ?? ''),
      subject: m.subject as SubjectKey,
      topic: String(m.topic ?? ''),
      subtopic: String(m.subtopic ?? ''),
      difficulty: m.difficulty as Difficulty,
      illustrationType: (m.illustration_type || 'none') as IllustrationType,
      templateId: '',
      status: (tuple[4] || 'REVIEW_REQUIRED') as AcademicQcStatus,
      deterministicVerified: tuple[5] === 1,
      structuralPassed: tuple[2] === 1 || tuple[3] === 1,
      diagramConsistent: true,
      topicConsistent: true,
      subtopicConsistent: true,
      answerVerified: tuple[5] === 1 ? true : null,
      nearDuplicateOf: tuple[6] ?? null,
      exactDuplicateOf: tuple[7] ?? null,
      issueCategories: [],
      flags: [],
      validatorEvidence: 'automatic decision restored from incremental cache',
      automaticDecision: AUTOMATIC_DECISION_BY_CODE[tuple[1]] ?? 'QUARANTINE',
      examEligible: tuple[2] === 1,
      practiceEligible: tuple[3] === 1,
      evidenceScore: Number(tuple[8] ?? 0),
      evidence: [],
      automaticReasonTh: 'ผลตรวจคุณภาพอัตโนมัติจากแคชรายข้อ ไม่ใช่การตรวจโดยครู',
    });
  }
  return byId;
}

interface PersistedIncrementalCache {
  byId: Map<string, QuestionQcResult>;
  fingerprints: Map<string, string>;
  /** True when fingerprints are proven for these decisions. */
  proven: boolean;
}

function readPersistedIncrementalCache(
  db: DatabaseSync,
  currentSignature: string
): PersistedIncrementalCache | null {
  try {
    const row = db
      .prepare(
        'SELECT decisions_json FROM automatic_qc_cache WHERE signature = ?'
      )
      .get(INCREMENTAL_CACHE_SIGNATURE) as { decisions_json: string } | undefined;
    if (row) {
      const parsed = JSON.parse(row.decisions_json) as {
        v?: number;
        entries?: Array<[string, string, CompactAutomaticDecision]>;
      };
      if (parsed?.v === 3 && Array.isArray(parsed.entries)) {
        const fingerprints = new Map<string, string>();
        const compact: CompactAutomaticDecision[] = [];
        for (const entry of parsed.entries) {
          if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
          fingerprints.set(entry[0], String(entry[1] ?? ''));
          if (Array.isArray(entry[2])) compact.push(entry[2]);
        }
        return {
          byId: expandCompactAutomaticDecisions(db, compact),
          fingerprints,
          proven: true,
        };
      }
    }
    // Migration from the whole-bank signature cache (pre-incremental):
    // decisions are reused as the base so Daily never waits for a full
    // re-audit after this deploy. When the bank signature still matches,
    // the decisions are proven for the current fingerprints; otherwise
    // every current id is queued for background re-verification while
    // existing decisions keep serving and brand-new ids (absent from the
    // old map) stay out of decisive sets until audited.
    const legacy = db
      .prepare(
        `SELECT signature, decisions_json FROM automatic_qc_cache
         WHERE signature != ? ORDER BY updated_at DESC LIMIT 1`
      )
      .get(INCREMENTAL_CACHE_SIGNATURE) as
      | { signature: string; decisions_json: string }
      | undefined;
    if (!legacy) return null;
    const compact = JSON.parse(legacy.decisions_json) as CompactAutomaticDecision[];
    if (!Array.isArray(compact)) return null;
    return {
      byId: expandCompactAutomaticDecisions(db, compact),
      fingerprints: new Map(),
      proven: legacy.signature === currentSignature,
    };
  } catch {
    return null;
  }
}

function persistIncrementalCache(db: DatabaseSync, entry: AutomaticDecisionCacheEntry): void {
  try {
    const compactById = new Map(
      compactAutomaticDecisions(entry.byId).map((tuple) => [tuple[0], tuple])
    );
    const entries: Array<[string, string, CompactAutomaticDecision]> = [];
    for (const [id, fp] of entry.fingerprints) {
      const tuple = compactById.get(id);
      if (tuple && !entry.pendingIds.has(id)) entries.push([id, fp, tuple]);
    }
    db.prepare('DELETE FROM automatic_qc_cache WHERE signature != ?').run(
      INCREMENTAL_CACHE_SIGNATURE
    );
    db.prepare(
      `INSERT INTO automatic_qc_cache (signature, decisions_json, question_count, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(signature) DO UPDATE SET
         decisions_json = excluded.decisions_json,
         question_count = excluded.question_count,
         updated_at = excluded.updated_at`
    ).run(
      INCREMENTAL_CACHE_SIGNATURE,
      JSON.stringify({ v: 3, entries }),
      entries.length,
      new Date().toISOString()
    );
  } catch {
    // Cache persistence must never block serving a set.
  }
}

/** Persist at most once per 30s; the memory cache is the live source. */
function schedulePersistIncrementalCache(db: DatabaseSync): void {
  if (automaticPersistTimers.has(db)) return;
  const timer = setTimeout(() => {
    automaticPersistTimers.delete(db);
    const entry = automaticDecisionCache.get(db);
    if (entry) persistIncrementalCache(db, entry);
  }, 30_000);
  if (typeof timer.unref === 'function') timer.unref();
  automaticPersistTimers.set(db, timer);
}

/**
 * Audit only the given ids, plus any existing question sharing the exact
 * normalized stem (duplicate context). Decisions for the context ids are
 * refreshed too, since a new duplicate can change their classification.
 */
function auditChangedQuestions(
  db: DatabaseSync,
  changedIds: string[],
  stems: Map<string, string>
): Map<string, QuestionQcResult> {
  const changedStems = new Set(
    changedIds.map((id) => stems.get(id)).filter((s): s is string => Boolean(s))
  );
  const contextIds: string[] = [];
  if (changedStems.size > 0) {
    const changedSet = new Set(changedIds);
    for (const [id, stem] of stems) {
      if (stem && changedStems.has(stem) && !changedSet.has(id)) contextIds.push(id);
    }
  }
  const ids = [...changedIds, ...contextIds.slice(0, 64)];
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM protected_questions WHERE id IN (${placeholders})`)
    .all(...ids) as unknown as ProtectedQuestionRow[];
  const questions = rows.map(rowToProtectedQuestion);
  const audit = runAcademicQualityControlAudit(questions);
  return new Map(audit.results.map((r) => [r.questionId, r]));
}

function applyAuditedDecisions(
  entry: AutomaticDecisionCacheEntry,
  audited: Map<string, QuestionQcResult>,
  fingerprints: Map<string, string>
): void {
  for (const [id, result] of audited) {
    entry.byId.set(id, result);
    const fp = fingerprints.get(id);
    if (fp) entry.fingerprints.set(id, fp);
    entry.pendingIds.delete(id);
  }
}

const bankStemCache = new WeakMap<
  DatabaseSync,
  { bankVersion: number; stems: Map<string, string> }
>();

function bankStems(db: DatabaseSync): Map<string, string> {
  const version = questionBankVersion(db);
  const cachedStems = bankStemCache.get(db);
  if (cachedStems && cachedStems.bankVersion === version) return cachedStems.stems;
  const rows = db
    .prepare('SELECT id, question_text FROM protected_questions')
    .all() as Array<{ id: string; question_text: string }>;
  const stems = new Map(
    rows.map((r) => [String(r.id), normalizeQuestionStemForDedupe(String(r.question_text ?? ''))])
  );
  bankStemCache.set(db, { bankVersion: version, stems });
  return stems;
}

/**
 * Background incremental audit in small slices that yield the event loop
 * between slices, so health checks and set creation keep answering while
 * a large diff (boot restore, bulk import, migration) is verified.
 * Pending ids are absent from the served map: a new or changed question
 * never enters a decisive set before its audit finishes.
 */
function scheduleBackgroundIncrementalAudit(db: DatabaseSync): void {
  if (automaticBackgroundRunning.has(db)) return;
  automaticBackgroundRunning.add(db);
  const step = () => {
    try {
      const entry = automaticDecisionCache.get(db);
      if (!entry || entry.pendingIds.size === 0) {
        automaticBackgroundRunning.delete(db);
        if (entry) {
          entry.source = 'background';
          entry.computedAtMs = Date.now();
          schedulePersistIncrementalCache(db);
          console.log(
            `[qc-cache] incremental background audit complete: ${entry.byId.size} decisions`
          );
        }
        return;
      }
      const slice = [...entry.pendingIds].slice(0, INCREMENTAL_BACKGROUND_SLICE);
      // Fingerprint only this slice; stems are cached per bank version
      // so a 7,000-question verification does not re-hash the whole
      // bank for every 48-question slice.
      const placeholders = slice.map(() => '?').join(',');
      const sliceRows = db
        .prepare(
          `SELECT ${AUDIT_FIELD_COLUMNS} FROM protected_questions WHERE id IN (${placeholders})`
        )
        .all(...slice) as Array<Record<string, unknown>>;
      const sliceFingerprints = new Map(
        sliceRows.map((row) => [String(row.id), fingerprintAuditRow(row)])
      );
      const present = slice.filter((id) => sliceFingerprints.has(id));
      for (const id of slice) {
        if (!sliceFingerprints.has(id)) {
          entry.pendingIds.delete(id);
          entry.byId.delete(id);
          entry.fingerprints.delete(id);
        }
      }
      if (present.length > 0) {
        const audited = auditChangedQuestions(db, present, bankStems(db));
        applyAuditedDecisions(entry, audited, sliceFingerprints);
        for (const id of present) entry.pendingIds.delete(id);
      }
      setImmediate(step);
    } catch (err) {
      automaticBackgroundRunning.delete(db);
      console.error('[qc-cache] incremental background audit failed:', err);
    }
  };
  setImmediate(step);
}

/**
 * One automatic decision for every audited row currently in the bank.
 * Legacy APPROVED/PUBLISHED values are inputs to the audit only; they
 * never count as teacher review and never open an important exam alone.
 *
 * Incremental contract: the bank grows during the day (dynamic fresh
 * questions are generated inside selection itself, then persisted as
 * overrides), so a whole-bank re-audit on every content change blocked
 * Daily for minutes. Now each question carries a content fingerprint;
 * unchanged questions keep their decision, a small diff audits inline,
 * and a large diff audits in background slices while pending questions
 * stay out of every set. This function never runs a full-bank audit.
 */
export function getAutomaticQuestionDecisions(
  db: DatabaseSync
): Map<string, QuestionQcResult> {
  ensureProtectedQuestionBankSeeded(db);
  ensureAutomaticQcCacheTables(db);
  const version = questionBankVersion(db);
  const cached = automaticDecisionCache.get(db);
  if (cached && cached.bankVersion === version) return cached.byId;

  const startedAt = Date.now();
  // Fast path with a live entry: triggers recorded exactly which ids
  // changed, so only those rows are fingerprinted — never the whole
  // bank. The full snapshot runs once per boot to compare against the
  // persisted per-question fingerprints.
  if (cached) {
    const dirtyRows = db
      .prepare('SELECT question_id FROM automatic_qc_dirty')
      .all() as Array<{ question_id: string }>;
    const dirtyIds = dirtyRows.map((r) => String(r.question_id));
    if (dirtyIds.length > 0) {
      const placeholders = dirtyIds.map(() => '?').join(',');
      const rows = db
        .prepare(
          `SELECT ${AUDIT_FIELD_COLUMNS} FROM protected_questions WHERE id IN (${placeholders})`
        )
        .all(...dirtyIds) as Array<Record<string, unknown>>;
      const currentFingerprints = new Map(
        rows.map((row) => [String(row.id), fingerprintAuditRow(row)])
      );
      const changedIds: string[] = [];
      for (const id of dirtyIds) {
        const fp = currentFingerprints.get(id);
        if (!fp) {
          cached.byId.delete(id);
          cached.fingerprints.delete(id);
          cached.pendingIds.delete(id);
        } else if (cached.fingerprints.get(id) !== fp) {
          changedIds.push(id);
        }
      }
      db.exec('DELETE FROM automatic_qc_dirty');
      const mustAuditNow: string[] = [];
      for (const id of changedIds) {
        const hadProven = cached.fingerprints.has(id);
        const hasDecision = cached.byId.has(id);
        if (!hasDecision || hadProven) {
          if (hadProven) cached.byId.delete(id);
          mustAuditNow.push(id);
        } else {
          cached.pendingIds.add(id);
        }
      }
      if (mustAuditNow.length > 0 && mustAuditNow.length <= INCREMENTAL_INLINE_LIMIT) {
        const audited = auditChangedQuestions(db, mustAuditNow, bankStems(db));
        applyAuditedDecisions(cached, audited, currentFingerprints);
        cached.source = 'incremental';
        schedulePersistIncrementalCache(db);
        console.log(
          `[qc-cache] incremental audit ${mustAuditNow.length} changed question(s) in ${Date.now() - startedAt}ms`
        );
      } else if (mustAuditNow.length > INCREMENTAL_INLINE_LIMIT) {
        for (const id of mustAuditNow) cached.pendingIds.add(id);
        console.log(
          `[qc-cache] ${mustAuditNow.length} changed question(s) queued for background incremental audit; unchanged decisions keep serving`
        );
      }
    }
    cached.bankVersion = questionBankVersion(db);
    cached.computedAtMs = Date.now();
    if (cached.pendingIds.size > 0) scheduleBackgroundIncrementalAudit(db);
    return cached.byId;
  }

  const snapshot = snapshotBankFingerprints(db);

  let entry = cached;
  if (!entry) {
    const persisted = readPersistedIncrementalCache(db, snapshot.signature);
    entry = {
      bankVersion: version,
      byId: persisted?.byId ?? new Map(),
      fingerprints: persisted?.proven
        ? persisted.fingerprints
        : new Map(),
      pendingIds: new Set(),
      source: persisted ? 'persistent' : 'background',
      computedAtMs: Date.now(),
    };
    if (persisted && !persisted.proven && persisted.fingerprints.size === 0) {
      // Legacy migration with a changed bank: keep serving the old
      // decisions for existing ids, queue every id for background
      // re-verification, and let the diff below exclude brand-new ids.
      for (const id of snapshot.fingerprints.keys()) {
        if (entry.byId.has(id)) entry.pendingIds.add(id);
      }
      // Provisional serving: pending here means "re-verify", not
      // "exclude", so mark them verified-pending via a separate pass:
      // they stay in byId and the background audit refreshes them.
      entry.source = 'persistent';
    }
    automaticDecisionCache.set(db, entry);
  }

  // Diff current fingerprints against the proven ones.
  const changedIds: string[] = [];
  for (const [id, fp] of snapshot.fingerprints) {
    if (entry.fingerprints.get(id) !== fp) changedIds.push(id);
  }
  const deletedIds: string[] = [];
  for (const id of entry.fingerprints.keys()) {
    if (!snapshot.fingerprints.has(id)) deletedIds.push(id);
  }
  for (const id of deletedIds) {
    entry.byId.delete(id);
    entry.fingerprints.delete(id);
    entry.pendingIds.delete(id);
  }

  // Brand-new ids have no decision at all: they must not serve before
  // audit. Changed ids with a proven fingerprint mismatch lose their
  // stale decision until re-audited. Legacy-provisional ids (no proven
  // fingerprint yet, decision present) keep serving while the
  // background pass verifies them.
  const mustAuditNow: string[] = [];
  for (const id of changedIds) {
    const hadProven = entry.fingerprints.has(id);
    const hasDecision = entry.byId.has(id);
    if (!hasDecision || hadProven) {
      if (hadProven) entry.byId.delete(id);
      mustAuditNow.push(id);
    } else {
      entry.pendingIds.add(id);
    }
  }

  if (mustAuditNow.length > 0 && mustAuditNow.length <= INCREMENTAL_INLINE_LIMIT) {
    const audited = auditChangedQuestions(db, mustAuditNow, snapshot.stems);
    applyAuditedDecisions(entry, audited, snapshot.fingerprints);
    entry.source = 'incremental';
    schedulePersistIncrementalCache(db);
    console.log(
      `[qc-cache] incremental audit ${mustAuditNow.length} changed question(s) in ${Date.now() - startedAt}ms (bank ${snapshot.fingerprints.size})`
    );
  } else if (mustAuditNow.length > INCREMENTAL_INLINE_LIMIT) {
    for (const id of mustAuditNow) entry.pendingIds.add(id);
    console.log(
      `[qc-cache] ${mustAuditNow.length} changed question(s) queued for background incremental audit (bank ${snapshot.fingerprints.size}); unchanged decisions keep serving`
    );
  }

  try {
    db.exec('DELETE FROM automatic_qc_dirty');
  } catch {
    // dirty table is an optimisation only
  }
  entry.bankVersion = questionBankVersion(db);
  entry.computedAtMs = Date.now();
  if (entry.pendingIds.size > 0) scheduleBackgroundIncrementalAudit(db);
  return entry.byId;
}

/** Warm the decision cache at boot; large diffs continue in background. */
export function prewarmAutomaticQuestionDecisions(db: DatabaseSync): {
  questions: number;
  source: string;
  elapsedMs: number;
  pending: number;
} {
  const startedAt = Date.now();
  const byId = getAutomaticQuestionDecisions(db);
  const entry = automaticDecisionCache.get(db);
  return {
    questions: byId.size,
    source: entry?.source ?? 'memory',
    elapsedMs: Date.now() - startedAt,
    pending: entry?.pendingIds.size ?? 0,
  };
}

/** Flush the debounced persistent cache now (tests / shutdown). */
export function flushAutomaticQcCache(db: DatabaseSync): void {
  const timer = automaticPersistTimers.get(db);
  if (timer) {
    clearTimeout(timer);
    automaticPersistTimers.delete(db);
  }
  const entry = automaticDecisionCache.get(db);
  if (entry) persistIncrementalCache(db, entry);
}

/** Test/ops visibility into incremental QC state. */
export function automaticQuestionDecisionStats(db: DatabaseSync): {
  decisions: number;
  pending: number;
  source: string;
} {
  const entry = automaticDecisionCache.get(db);
  return {
    decisions: entry?.byId.size ?? 0,
    pending: entry?.pendingIds.size ?? 0,
    source: entry?.source ?? 'none',
  };
}

export function automaticDecisionForQuestion(
  db: DatabaseSync,
  question: Pick<ProtectedQuestion, 'id' | 'active' | 'qcStatus'>,
  decisions?: Map<string, QuestionQcResult>
): QuestionQcResult | null {
  if (!question.active || question.qcStatus === 'REJECTED') return null;
  return (decisions ?? getAutomaticQuestionDecisions(db)).get(question.id) ?? null;
}

export function isQuestionAllowedForUsage(
  db: DatabaseSync,
  question: Pick<ProtectedQuestion, 'id' | 'active' | 'qcStatus'>,
  tier: QuestionUsageTier,
  decisions?: Map<string, QuestionQcResult>
): boolean {
  const decision = automaticDecisionForQuestion(db, question, decisions);
  if (!decision) return false;
  return tier === 'exam' ? decision.examEligible : decision.practiceEligible;
}

export function filterQuestionsByAutomaticPolicy<T extends ProtectedQuestion>(
  db: DatabaseSync,
  questions: T[],
  tier: QuestionUsageTier,
  decisions?: Map<string, QuestionQcResult>
): T[] {
  const resolved = decisions ?? getAutomaticQuestionDecisions(db);
  return questions.filter((q) => {
    if (!q.active || q.qcStatus === 'REJECTED') return false;
    const d = resolved.get(q.id);
    return Boolean(d && (tier === 'exam' ? d.examEligible : d.practiceEligible));
  });
}

export function normalizeQuestionStemForDedupe(text: string): string {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u200b]+/g, '')
    .replace(/[?？!！。.,،;；:：'"“”‘’()（）[\]{}]/g, '');
}

function stemTokenSet(text: string): Set<string> {
  const normalized = String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const words = normalized.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length >= 4) return new Set(words);
  const compact = normalized.replace(/\s+/g, '');
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= compact.length; i += 1) grams.add(compact.slice(i, i + 3));
  return grams;
}

export function areQuestionStemsNearDuplicates(a: string, b: string): boolean {
  if (normalizeQuestionStemForDedupe(a) === normalizeQuestionStemForDedupe(b)) return true;
  const left = stemTokenSet(a);
  const right = stemTokenSet(b);
  if (left.size < 4 || right.size < 4) return false;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  const union = left.size + right.size - intersection;
  return union > 0 && intersection / union >= 0.92;
}

/** Keep one canonical stem and no near-duplicate pair inside one delivered set. */
export function dedupeQuestionsForDelivery<T extends ProtectedQuestion>(questions: T[]): T[] {
  const out: T[] = [];
  const stems = new Set<string>();
  for (const q of questions) {
    const stem = normalizeQuestionStemForDedupe(q.question);
    if (!stem || stems.has(stem)) continue;
    if (out.some((kept) => areQuestionStemsNearDuplicates(kept.question, q.question))) continue;
    stems.add(stem);
    out.push(q);
  }
  return out;
}

const POSITION_DEPENDENT_CHOICE =
  /(ถูกทุกข้อ|ผิดทุกข้อ|ถูกทั้ง|ข้อ\s*[กขคงabcd]\s*(และ|กับ|หรือ)|all of the above|none of the above|both [abcd] and [abcd])/i;

export function canShuffleQuestionChoices(choices: readonly string[]): boolean {
  return choices.length === 4 && !choices.some((c) => POSITION_DEPENDENT_CHOICE.test(String(c || '')));
}

export interface ShuffledChoiceDelivery {
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  /** displayed index -> original index */
  choiceOrder: [number, number, number, number];
}

/**
 * Shuffle choices for one delivery while keeping the key attached to the
 * original choice text. Position-dependent choices stay in authored order.
 */
export function shuffleChoicesForDelivery(
  choices: readonly string[],
  correctIndex: number,
  random: () => number = Math.random
): ShuffledChoiceDelivery {
  const safeChoices = [0, 1, 2, 3].map((i) => String(choices[i] ?? '')) as [
    string,
    string,
    string,
    string,
  ];
  const safeCorrect = Math.max(0, Math.min(3, Math.floor(correctIndex) || 0)) as 0 | 1 | 2 | 3;
  const order: [number, number, number, number] = [0, 1, 2, 3];
  if (canShuffleQuestionChoices(safeChoices)) {
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.max(0, Math.min(i, Math.floor(random() * (i + 1))));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  return {
    choices: order.map((i) => safeChoices[i]) as [string, string, string, string],
    correctIndex: order.indexOf(safeCorrect) as 0 | 1 | 2 | 3,
    choiceOrder: order,
  };
}

export type { AutomaticQuestionDecision, QuestionQcResult };

/**
 * Picks up to `limit` items while diversifying topics (round-robin across topics)
 * and randomizing order within each topic bucket.
 */
function pickTopicDiversified(pool: ProtectedQuestion[], limit: number, excludeIds: Set<string>): ProtectedQuestion[] {
  if (limit <= 0 || pool.length === 0) return [];
  const byTopic = new Map<string, ProtectedQuestion[]>();
  for (const q of pool) {
    if (excludeIds.has(q.id)) continue;
    const key = q.topic || 'general';
    const bucket = byTopic.get(key) ?? [];
    bucket.push(q);
    byTopic.set(key, bucket);
  }
  const buckets = shuffleArrayInPlace(Array.from(byTopic.values())).map((b) => shuffleArrayInPlace([...b]));
  const picked: ProtectedQuestion[] = [];
  let round = 0;
  while (picked.length < limit) {
    let addedInRound = false;
    for (const bucket of buckets) {
      if (picked.length >= limit) break;
      if (round < bucket.length) {
        const q = bucket[round];
        if (
          !excludeIds.has(q.id) &&
          !picked.some((kept) => areQuestionStemsNearDuplicates(kept.question, q.question))
        ) {
          picked.push(q);
          excludeIds.add(q.id);
          addedInRound = true;
        }
      }
    }
    if (!addedInRound) break;
    round += 1;
  }
  return picked;
}

/**
 * Picks up to `targetCount` questions from an eligible pool while preserving
 * 6-subject balance (with explicit deterministic remainder rule when count % 6 !== 0)
 * and topic diversity.
 */
function pickBalancedFromPool(
  pool: ProtectedQuestion[],
  params: {
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    examTrack: ExamTrackCategory | null;
    targetCount: number;
    excludeIds: Set<string>;
  }
): ProtectedQuestion[] {
  const { subject, subjects, examTrack, targetCount, excludeIds } = params;
  if (targetCount <= 0 || pool.length === 0) return [];

  const activeSubjectSubset =
    Array.isArray(subjects) && subjects.length > 0 ? Array.from(new Set(subjects)) : null;

  // Track mode prioritizes authored track sourceTag items first, then matching difficulty backfill
  if (examTrack) {
    const trackSourceTag =
      examTrack === 'pretest'
        ? 'TRACK_PRETEST'
        : examTrack === 'general'
          ? 'TRACK_GENERAL'
          : 'TRACK_GIFTED';
    const primary = pool.filter((q) => q.sourceTag === trackSourceTag && !excludeIds.has(q.id));
    const secondary = pool.filter((q) => q.sourceTag !== trackSourceTag && !excludeIds.has(q.id));
    const pickedPrimary = pickBalancedFromPool(primary, {
      subject,
      subjects: activeSubjectSubset ?? undefined,
      examTrack: null,
      targetCount,
      excludeIds,
    });
    if (pickedPrimary.length >= targetCount) {
      return shuffleArrayInPlace(pickedPrimary).slice(0, targetCount);
    }
    const pickedSecondary = pickBalancedFromPool(secondary, {
      subject,
      subjects: activeSubjectSubset ?? undefined,
      examTrack: null,
      targetCount: targetCount - pickedPrimary.length,
      excludeIds,
    });
    return shuffleArrayInPlace([...pickedPrimary, ...pickedSecondary]).slice(0, targetCount);
  }

  if (activeSubjectSubset && activeSubjectSubset.length === 1) {
    const onlySubj = activeSubjectSubset[0];
    const filtered = pool.filter((q) => q.subject === onlySubj && !excludeIds.has(q.id));
    return shuffleArrayInPlace(pickTopicDiversified(filtered, targetCount, excludeIds));
  }

  if (!activeSubjectSubset && subject !== 'all') {
    const filtered = pool.filter((q) => q.subject === subject && !excludeIds.has(q.id));
    return shuffleArrayInPlace(pickTopicDiversified(filtered, targetCount, excludeIds));
  }

  const targetSubjectKeys: SubjectKey[] =
    activeSubjectSubset && activeSubjectSubset.length > 1
      ? activeSubjectSubset
      : SUBJECTS.map((s) => s.key);

  // Balanced multi-subject quota with explicit deterministic remainder rule (SPEC.md:100)
  const basePerSubject = Math.floor(targetCount / targetSubjectKeys.length);
  const remainder = targetCount % targetSubjectKeys.length;
  const picked: ProtectedQuestion[] = [];

  for (let i = 0; i < targetSubjectKeys.length; i += 1) {
    const subjKey = targetSubjectKeys[i];
    const quota = basePerSubject + (i < remainder ? 1 : 0);
    if (quota <= 0) continue;
    const subjPool = pool.filter((q) => q.subject === subjKey && !excludeIds.has(q.id));
    picked.push(...pickTopicDiversified(subjPool, quota, excludeIds));
  }

  // If any subject had fewer eligible items than its quota, top up from remaining eligible subjects
  // without ever lowering QC or breaking difficulty/track constraints
  if (picked.length < targetCount) {
    const allowedSet = new Set(targetSubjectKeys);
    const remainingPool = pool.filter((q) => allowedSet.has(q.subject) && !excludeIds.has(q.id));
    picked.push(...pickTopicDiversified(remainingPool, targetCount - picked.length, excludeIds));
  }

  return shuffleArrayInPlace(picked).slice(0, targetCount);
}

/**
 * Fetches all eligible active, non-REJECTED questions matching strict subject/difficulty/track criteria.
 * NEVER lowers QC threshold or includes inactive/REJECTED questions.
 */
function fetchEligibleQuestions(
  db: DatabaseSync,
  params: {
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty: Difficulty | null;
    gradeLevel: GradeLevel | null;
    examTrack: ExamTrackCategory | null;
    sourceTag?: string | null;
    usageTier?: QuestionUsageTier;
  }
): ProtectedQuestion[] {
  const { subject, subjects, difficulty, gradeLevel, examTrack, sourceTag } = params;
  const usageTier = params.usageTier ?? 'exam';
  const activeSubjectSubset =
    Array.isArray(subjects) && subjects.length > 0 ? Array.from(new Set(subjects)) : null;
  const cleanSourceTag = typeof sourceTag === 'string' && sourceTag.trim() ? sourceTag.trim() : null;

  if (examTrack && !cleanSourceTag) {
    const trackSourceTag =
      examTrack === 'pretest'
        ? 'TRACK_PRETEST'
        : examTrack === 'general'
          ? 'TRACK_GENERAL'
          : 'TRACK_GIFTED';
    const trackDiffs: [Difficulty, Difficulty] =
      examTrack === 'pretest'
        ? ['BASIC', 'NORMAL']
        : examTrack === 'general'
          ? ['NORMAL', 'ADVANCED']
          : ['HARD', 'EXPERT'];

    const conditions = [
      'active = 1',
      "qc_status != 'REJECTED'",
      '(source_tag = ? OR difficulty IN (?, ?))',
    ];
    const binds: Array<string | number> = [trackSourceTag, trackDiffs[0], trackDiffs[1]];
    if (activeSubjectSubset) {
      conditions.push(`subject IN (${activeSubjectSubset.map(() => '?').join(',')})`);
      binds.push(...activeSubjectSubset);
    } else if (subject && subject !== 'all') {
      conditions.push('subject = ?');
      binds.push(subject);
    }
    if (difficulty) {
      conditions.push('difficulty = ?');
      binds.push(difficulty);
    }
    if (gradeLevel) {
      conditions.push('grade_level = ?');
      binds.push(gradeLevel);
    }
    const rows = db
      .prepare(`SELECT * FROM protected_questions WHERE ${conditions.join(' AND ')}`)
      .all(...binds) as unknown as ProtectedQuestionRow[];
    return filterQuestionsByAutomaticPolicy(db, rows.map(rowToProtectedQuestion), usageTier);
  }

  const conditions = ['active = 1', "qc_status != 'REJECTED'"];
  const binds: Array<string | number> = [];
  if (cleanSourceTag) {
    conditions.push('source_tag = ?');
    binds.push(cleanSourceTag);
  }
  if (activeSubjectSubset) {
    conditions.push(`subject IN (${activeSubjectSubset.map(() => '?').join(',')})`);
    binds.push(...activeSubjectSubset);
  } else if (subject && subject !== 'all') {
    conditions.push('subject = ?');
    binds.push(subject);
  }
  if (difficulty) {
    conditions.push('difficulty = ?');
    binds.push(difficulty);
  } else if (!cleanSourceTag && (gradeLevel === 'P4' || gradeLevel === 'P5')) {
    // For P4 & P5 standard mode (no explicit difficulty or gifted track), serve BASIC + NORMAL school curriculum only
    conditions.push("difficulty IN ('BASIC', 'NORMAL')");
  }
  if (gradeLevel) {
    conditions.push('grade_level = ?');
    binds.push(gradeLevel);
  }
  const rows = db
    .prepare(`SELECT * FROM protected_questions WHERE ${conditions.join(' AND ')}`)
    .all(...binds) as unknown as ProtectedQuestionRow[];
  return filterQuestionsByAutomaticPolicy(db, rows.map(rowToProtectedQuestion), usageTier);
}

export interface StudentQuestionExposure {
  seenCount: number;
  lastSeenOrder: number;
  lastChoicePerm?: [number, number, number, number];
}

const initializedSeenTables = new WeakSet<DatabaseSync>();

function ensureStudentSeenTable(db: DatabaseSync): void {
  if (initializedSeenTables.has(db)) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_seen_questions (
      owner_user_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      seen_count INTEGER NOT NULL DEFAULT 1,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (owner_user_id, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_student_seen_owner ON student_seen_questions(owner_user_id, last_seen_at DESC);
  `);
  initializedSeenTables.add(db);
}

/**
 * Permanently records question IDs served to a student across ANY mode (Exam Center, Quick Exam,
 * Daily Pretest, Adaptive, Game Arena, Multiplayer) so deleted sessions or mode switches NEVER
 * cause questions to repeat.
 */
export function recordStudentSeenQuestions(
  db: DatabaseSync,
  ownerUserId: string,
  questionIds: string[]
): void {
  if (!ownerUserId || !Array.isArray(questionIds) || questionIds.length === 0) return;
  ensureStudentSeenTable(db);
  const nowIso = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO student_seen_questions (owner_user_id, question_id, seen_count, last_seen_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(owner_user_id, question_id) DO UPDATE SET
      seen_count = student_seen_questions.seen_count + 1,
      last_seen_at = excluded.last_seen_at
  `);
  for (const rawId of questionIds) {
    if (typeof rawId !== 'string') continue;
    const id = rawId.trim();
    if (!id) continue;
    stmt.run(ownerUserId, id, nowIso);
  }
}

/**
 * Collects chronological exposure count, recency sequence, and last displayed choice permutation
 * for every question previously served to a student across ALL exam, pretest, arena, and multiplayer sessions.
 * Enables strict global non-repetition and anti-guessing choice rotation.
 */
export function getStudentQuestionExposureMap(
  db: DatabaseSync,
  ownerUserId: string,
  extraSeenIds?: string[]
): Map<string, StudentQuestionExposure> {
  ensureStudentSeenTable(db);
  const map = new Map<string, StudentQuestionExposure>();
  let orderSeq = 0;

  // 1) Persistent global seen ledger (survives deleted sessions + tracks Daily Pretest & Multiplayer)
  try {
    const ledgerRows = db
      .prepare(
        'SELECT question_id, seen_count FROM student_seen_questions WHERE owner_user_id = ? ORDER BY last_seen_at ASC'
      )
      .all(ownerUserId) as Array<{ question_id: string; seen_count: number }>;
    for (const lr of ledgerRows) {
      const id = String(lr.question_id || '').trim();
      if (!id) continue;
      orderSeq += 1;
      map.set(id, {
        seenCount: Math.max(1, Number(lr.seen_count) || 1),
        lastSeenOrder: orderSeq,
      });
    }
  } catch {
    // ignore if table unavailable
  }

  // 2) All historical exam/arena sessions (also provides choice_orders_json for slot rotation)
  const rows = db
    .prepare(
      'SELECT question_ids_json, choice_orders_json FROM secure_exam_sessions WHERE owner_user_id = ? ORDER BY started_at ASC, rowid ASC'
    )
    .all(ownerUserId) as Array<{ question_ids_json: string; choice_orders_json: string | null }>;

  for (const row of rows) {
    let choiceOrders: Record<string, unknown> = {};
    if (row.choice_orders_json) {
      try {
        const parsedOrders = JSON.parse(row.choice_orders_json) as unknown;
        if (parsedOrders && typeof parsedOrders === 'object') {
          choiceOrders = parsedOrders as Record<string, unknown>;
        }
      } catch {
        // ignore malformed legacy JSON
      }
    }

    try {
      const ids = JSON.parse(row.question_ids_json) as unknown;
      if (Array.isArray(ids)) {
        for (const rawId of ids) {
          if (typeof rawId !== 'string') continue;
          const id = rawId.trim();
          if (!id) continue;
          orderSeq += 1;
          const prev = map.get(id);
          const rawPerm = choiceOrders[id];
          const validPerm =
            Array.isArray(rawPerm) &&
            rawPerm.length === 4 &&
            rawPerm.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 3)
              ? (rawPerm as [number, number, number, number])
              : prev?.lastChoicePerm;
          map.set(id, {
            seenCount: Math.max((prev?.seenCount ?? 0), 1),
            lastSeenOrder: orderSeq,
            lastChoicePerm: validPerm,
          });
        }
      }
    } catch {
      // ignore malformed historical JSON
    }
  }

  // 3) All historical Daily Pretest passes (ever — not limited to 7 days)
  try {
    const dpRows = db
      .prepare('SELECT question_ids_json FROM daily_pretest_passes WHERE student_user_id = ?')
      .all(ownerUserId) as Array<{ question_ids_json: string }>;
    for (const r of dpRows) {
      try {
        const ids = JSON.parse(r.question_ids_json) as unknown;
        if (Array.isArray(ids)) {
          for (const rawId of ids) {
            if (typeof rawId !== 'string') continue;
            const id = rawId.trim();
            if (!id) continue;
            orderSeq += 1;
            const prev = map.get(id);
            map.set(id, {
              seenCount: Math.max(prev?.seenCount ?? 0, 1),
              lastSeenOrder: Math.max(prev?.lastSeenOrder ?? 0, orderSeq),
              lastChoicePerm: prev?.lastChoicePerm,
            });
          }
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore if table not initialized yet
  }

  // 4) Client-reported seen IDs (Firestore / localStorage history across restarts & offline mode)
  if (Array.isArray(extraSeenIds)) {
    for (const rawId of extraSeenIds.slice(0, 6000)) {
      if (typeof rawId !== 'string') continue;
      const id = rawId.trim();
      if (!id) continue;
      if (!map.has(id)) {
        map.set(id, {
          seenCount: 1,
          lastSeenOrder: 0,
        });
      }
    }
  }

  return map;
}

/**
 * WP-03: Collects all question IDs previously seen by a student across their server exam sessions,
 * merged with optional client-reported seen IDs (for cross-restart Firestore history awareness).
 */
export function getStudentSeenQuestionIds(
  db: DatabaseSync,
  ownerUserId: string,
  extraSeenIds?: string[]
): Set<string> {
  const exposure = getStudentQuestionExposureMap(db, ownerUserId, extraSeenIds);
  return new Set(exposure.keys());
}

export interface QuestionSelectionAnalysisResult {
  status:
    | 'ok'
    | 'shortfall_confirmation_required'
    | 'no_eligible_questions'
    | 'no_unseen_available';
  selected: ProtectedQuestion[];
  unseenShortfall?: UnseenShortfallNotice;
  proposal?: UnseenShortfallProposal;
  distributionRule: string;
}

/**
 * WP-03: Server-side Question Selection Engine with Unseen Shortfall Policy Enforcement.
 * - Never lowers QC threshold (`active = 1 AND qc_status != 'REJECTED'`).
 * - Never silently repeats seen questions or silently shrinks question count without explicit user confirmation.
 * - Preserves subject, topic diversity, difficulty, and exam track distribution rules.
 */
export function selectQuestionsWithShortfallAnalysis(
  db: DatabaseSync,
  params: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: ExamTrackCategory;
    sourceTag?: string;
    count: number;
    requestedQuestionIds?: string[];
    seenQuestionIds?: ReadonlySet<string>;
    exposureMap?: ReadonlyMap<string, StudentQuestionExposure>;
    shortfallResolution?: UnseenShortfallResolution;
    /** Explicit automatic-quality tier; defaults from mode. */
    usageTier?: QuestionUsageTier;
    /** โควตาข้อรายวิชาเป๊ะ ๆ เช่น โครงสร้าง Pretest NTUN */
    subjectQuotas?: Partial<Record<SubjectKey, number>>;
  }
): QuestionSelectionAnalysisResult {
  ensureProtectedQuestionBankSeeded(db);

  const safeCount = Math.max(1, Math.min(150, Math.floor(params.count)));
  const diffFilter = params.difficulty && params.difficulty !== 'all' ? params.difficulty : null;
  const normalizedGradeFilter = normalizeGradeLevelFilter(params.gradeLevel);
  const gradeFilter: GradeLevel | null = normalizedGradeFilter === 'all' ? null : normalizedGradeFilter;
  const track = params.examTrack && params.examTrack !== 'all' ? params.examTrack : null;
  const sourceTagFilter =
    typeof params.sourceTag === 'string' && params.sourceTag.trim() ? params.sourceTag.trim() : null;
  const secureMode = isSecureExamMode(params.mode);
  const usageTier: QuestionUsageTier = params.usageTier ?? (secureMode ? 'exam' : 'practice');
  const resolution: UnseenShortfallResolution = params.shortfallResolution ?? 'require_confirm';
  const activeSubjects =
    Array.isArray(params.subjects) && params.subjects.length > 0
      ? Array.from(new Set(params.subjects))
      : undefined;

  const distributionRule =
    sourceTagFilter === 'ONET_P6_BLUEPRINT_80'
      ? activeSubjects && activeSubjects.length > 1
        ? `จำลองสอบ O-NET ป.6 ตามผัง สทศ. กระจายสมดุลครบ ${activeSubjects.length} วิชาหลัก`
        : 'จำลองสอบ O-NET ป.6 ตามผัง สทศ. เฉพาะวิชาที่เลือก'
      : activeSubjects && activeSubjects.length > 1
        ? `กระจายสมดุลเฉพาะ ${activeSubjects.length} วิชาเป้าหมายตามสายการสอบ`
        : params.subject === 'all' && !activeSubjects
          ? safeCount % SUBJECTS.length === 0
            ? `กระจายเท่ากันครบ 6 วิชา (วิชาละ ${safeCount / SUBJECTS.length} ข้อ)`
            : `กระจายครบ 6 วิชา (ขั้นต่ำวิชาละ ${Math.floor(safeCount / SUBJECTS.length)} ข้อ + เพิ่มอีก 1 ข้อให้ ${safeCount % SUBJECTS.length} วิชาตามลำดับ)`
          : `คัดเลือกเฉพาะวิชาที่เลือกแบบกระจายหัวข้อ`;

  // Explicit targeted questionIds (e.g. Wrong Book / Weak Point drill): serve exact valid active non-REJECTED items
  if (Array.isArray(params.requestedQuestionIds) && params.requestedQuestionIds.length > 0) {
    const boundedIds = Array.from(new Set(params.requestedQuestionIds.slice(0, 120)));
    const map = getProtectedQuestionsByIds(db, boundedIds);
    const ordered: ProtectedQuestion[] = [];
    for (const id of boundedIds) {
      const q = map.get(id);
      if (q && isQuestionAllowedForUsage(db, q, usageTier)) ordered.push(q);
    }
    const dedupedOrdered = dedupeQuestionsForDelivery(ordered);
    ordered.length = 0;
    ordered.push(...dedupedOrdered);
    // Weak-point / practice drills promise a fixed size (e.g. 10). If the
    // quality policy or near-duplicate guard removed requested items, top
    // up from the eligible pool (same grade, same subjects/topics first,
    // unseen first) so the delivered set matches the promised count.
    // Wrong-book retests are exact sets and are never topped up.
    if (
      ordered.length > 0 &&
      ordered.length < safeCount &&
      (params.mode === 'weak_point' || params.mode === 'practice' || params.mode === 'learning')
    ) {
      const topUpGrade = gradeFilter ?? ordered[0].gradeLevel ?? null;
      const wantedSubjects = new Set(ordered.map((q) => q.subject));
      const wantedTopics = new Set(ordered.map((q) => `${q.subject}::${q.topic}`));
      const seenForTopUp = params.seenQuestionIds ?? new Set<string>();
      const pool = fetchEligibleQuestions(db, {
        subject: 'all',
        difficulty: diffFilter,
        gradeLevel: topUpGrade,
        examTrack: track,
        sourceTag: sourceTagFilter,
        usageTier,
      }).filter((q) => !ordered.some((kept) => kept.id === q.id));
      pool.sort((a, b) => {
        const score = (q: ProtectedQuestion) =>
          (wantedTopics.has(`${q.subject}::${q.topic}`) ? 0 : wantedSubjects.has(q.subject) ? 1 : 2) * 2 +
          (seenForTopUp.has(q.id) ? 1 : 0);
        return score(a) - score(b) || a.code.localeCompare(b.code);
      });
      for (const candidate of pool) {
        if (ordered.length >= safeCount) break;
        // Same delivery dedupe as the requested ids themselves, so a
        // top-up item can never repeat or near-duplicate a kept stem.
        const merged = dedupeQuestionsForDelivery([...ordered, candidate]);
        if (merged.length === ordered.length + 1) ordered.push(candidate);
      }
    }
    if (ordered.length === 0) {
      return { status: 'no_eligible_questions', selected: [], distributionRule };
    }
    return { status: 'ok', selected: ordered.slice(0, safeCount), distributionRule };
  }

  const eligible = fetchEligibleQuestions(db, {
    subject: params.subject,
    subjects: activeSubjects,
    difficulty: diffFilter,
    gradeLevel: gradeFilter,
    examTrack: track,
    sourceTag: sourceTagFilter,
    usageTier,
  });

  if (eligible.length === 0) {
    return { status: 'no_eligible_questions', selected: [], distributionRule };
  }

  const seenSet = params.seenQuestionIds ?? new Set<string>();
  const unseenPool = eligible.filter((q) => !seenSet.has(q.id));
  const seenPool = eligible.filter((q) => seenSet.has(q.id));

  // Auto-replenish with brand-new curriculum-aligned questions whenever unseen pool is insufficient
  // so students ALWAYS receive fresh, non-repeating questions across all 6 subjects!
  if (unseenPool.length < safeCount && !sourceTagFilter) {
    const genSubjects: SubjectKey[] = activeSubjects
      ? activeSubjects
      : params.subject && params.subject !== 'all'
        ? [params.subject]
        : (SUBJECTS.map((s) => s.key) as SubjectKey[]);
    const genGrade: GradeLevel = gradeFilter ?? 'P6';
    const genDifficulties: Difficulty[] = diffFilter
      ? [diffFilter]
      : track === 'gifted'
        ? ['HARD', 'EXPERT']
        : genGrade === 'P4' || genGrade === 'P5'
          ? ['BASIC', 'NORMAL']
          : ['BASIC', 'NORMAL', 'HARD'];
    const neededFresh = Math.max(safeCount - unseenPool.length + 6, 8);
    const freshlyGenerated = generateAndPersistFreshQuestions(db, {
      subjects: genSubjects,
      gradeLevel: genGrade,
      allowedDifficulties: genDifficulties,
      count: neededFresh,
    });
    for (const fq of freshlyGenerated) {
      if (!seenSet.has(fq.id) && isQuestionAllowedForUsage(db, fq, usageTier)) {
        unseenPool.push(fq);
        eligible.push(fq);
      }
    }
  }

  // โควตารายวิชาเป๊ะ ๆ (เช่น Pretest NTUN): เลือกครบตามโควตาแต่ละวิชา
  const quotaEntries = Object.entries(params.subjectQuotas ?? {})
    .filter(([, n]) => typeof n === 'number' && n > 0)
    .map(([subject, n]) => [subject as SubjectKey, Math.floor(n as number)] as const);
  if (quotaEntries.length > 0) {
    const quotaTotal = quotaEntries.reduce((sum, [, n]) => sum + n, 0);
    const quotaRule = `โครงสร้างสนามสอบ: ${quotaEntries.map(([sub, n]) => `${sub} ${n} ข้อ`).join(' · ')}`;
    const pickedQuota: ProtectedQuestion[] = [];
    const excludeQuota = new Set<string>();
    let unseenQuotaAvailable = 0;
    for (const [subject, n] of quotaEntries) {
      const unseenSubject = unseenPool.filter((q) => q.subject === subject);
      unseenQuotaAvailable += Math.min(n, unseenSubject.length);
      pickedQuota.push(
        ...pickBalancedFromPool(unseenSubject, {
          subject,
          subjects: [subject],
          examTrack: track,
          targetCount: Math.min(n, unseenSubject.length),
          excludeIds: excludeQuota,
        })
      );
    }
    if (pickedQuota.length >= quotaTotal) {
      return { status: 'ok', selected: pickedQuota.slice(0, quotaTotal), distributionRule: quotaRule };
    }
    // ข้อใหม่ไม่พอตามโควตา: เสนอทางเลือกเดิม ไม่ลดจำนวนเงียบ ๆ
    const quotaProposal: UnseenShortfallProposal = {
      requested: quotaTotal,
      unseenAvailable: unseenQuotaAvailable,
      totalEligible: eligible.length,
      repeatedNeeded: quotaTotal - unseenQuotaAvailable,
      mode: params.mode,
      isSecureExam: secureMode,
      canUseUnseenOnly: unseenQuotaAvailable > 0,
      canIncludeRepeats: seenPool.length > 0,
      allowedResolutions: [
        ...(unseenQuotaAvailable > 0 ? (['use_unseen_only'] as const) : []),
        ...(seenPool.length > 0 ? (['include_review_repeats'] as const) : []),
      ],
      distributionRule: quotaRule,
    };
    if (resolution === 'require_confirm') {
      return {
        status: 'shortfall_confirmation_required',
        selected: [],
        proposal: quotaProposal,
        distributionRule: quotaRule,
      };
    }
    if (resolution === 'use_unseen_only') {
      return {
        status: unseenQuotaAvailable > 0 ? 'ok' : 'no_unseen_available',
        selected: pickedQuota,
        unseenShortfall: {
          requested: quotaTotal,
          unseenAvailable: unseenQuotaAvailable,
          repeatedCount: 0,
          totalEligible: eligible.length,
          resolution: 'use_unseen_only',
          distributionRule: quotaRule,
        },
        distributionRule: quotaRule,
      };
    }
    // include_review_repeats: เติมข้อเดิมรายวิชาให้ครบโควตา
    for (const [subject, n] of quotaEntries) {
      const have = pickedQuota.filter((q) => q.subject === subject).length;
      if (have >= n) continue;
      pickedQuota.push(
        ...pickBalancedFromPool(
          seenPool.filter((q) => q.subject === subject),
          {
            subject,
            subjects: [subject],
            examTrack: track,
            targetCount: n - have,
            excludeIds: excludeQuota,
          }
        )
      );
    }
    return {
      status: 'ok',
      selected: pickedQuota,
      unseenShortfall: {
        requested: quotaTotal,
        unseenAvailable: unseenQuotaAvailable,
        repeatedCount: Math.max(0, pickedQuota.length - unseenQuotaAvailable),
        totalEligible: eligible.length,
        resolution: 'include_review_repeats',
        distributionRule: quotaRule,
      },
      distributionRule: quotaRule,
    };
  }

  // Case 1: Sufficient unseen eligible questions -> pick strictly unseen (0 repeats)
  if (unseenPool.length >= safeCount) {
    const picked = pickBalancedFromPool(unseenPool, {
      subject: params.subject,
      subjects: activeSubjects,
      examTrack: track,
      targetCount: safeCount,
      excludeIds: new Set<string>(),
    });
    return {
      status: 'ok',
      selected: picked,
      distributionRule,
    };
  }

  // Case 2 & 3: Unseen shortfall (0 < unseen < requested) OR Zero unseen (unseen === 0)
  const unseenAvailable = unseenPool.length;
  const totalEligible = eligible.length;
  const maxPossibleWithRepeats = Math.min(safeCount, totalEligible);
  const repeatedNeeded = Math.max(0, maxPossibleWithRepeats - unseenAvailable);
  const canUseUnseenOnly = unseenAvailable > 0;
  const canIncludeRepeats = seenPool.length > 0 && repeatedNeeded > 0;
  const allowedResolutions: Array<'use_unseen_only' | 'include_review_repeats'> = [];
  if (canUseUnseenOnly) allowedResolutions.push('use_unseen_only');
  if (canIncludeRepeats) allowedResolutions.push('include_review_repeats');

  const proposal: UnseenShortfallProposal = {
    requested: safeCount,
    unseenAvailable,
    totalEligible,
    repeatedNeeded,
    mode: params.mode,
    isSecureExam: secureMode,
    canUseUnseenOnly,
    canIncludeRepeats,
    allowedResolutions,
    distributionRule,
  };

  // Never silently repeat or silently change count without explicit user confirmation
  if (resolution === 'require_confirm') {
    return {
      status: 'shortfall_confirmation_required',
      selected: [],
      proposal,
      distributionRule,
    };
  }

  if (resolution === 'use_unseen_only') {
    if (unseenAvailable === 0) {
      return {
        status: 'no_unseen_available',
        selected: [],
        proposal,
        distributionRule,
      };
    }
    const picked = pickBalancedFromPool(unseenPool, {
      subject: params.subject,
      subjects: activeSubjects,
      examTrack: track,
      targetCount: unseenAvailable,
      excludeIds: new Set<string>(),
    });
    return {
      status: 'ok',
      selected: picked,
      unseenShortfall: {
        requested: safeCount,
        unseenAvailable,
        repeatedCount: 0,
        totalEligible,
        resolution: 'use_unseen_only',
        distributionRule,
      },
      distributionRule,
    };
  }

  // resolution === 'include_review_repeats':
  // Pick ALL unseen first (balanced), then exhaust seen items STRICTLY by lowest seenCount cycle
  // and oldest lastSeenOrder first so recently tested items NEVER bounce back immediately.
  const excludeIds = new Set<string>();
  const pickedUnseen = pickBalancedFromPool(unseenPool, {
    subject: params.subject,
    subjects: activeSubjects,
    examTrack: track,
    targetCount: Math.min(safeCount, unseenAvailable),
    excludeIds,
  });
  const remainingNeeded = Math.max(0, maxPossibleWithRepeats - pickedUnseen.length);
  const pickedRepeats: ProtectedQuestion[] = [];

  if (remainingNeeded > 0 && seenPool.length > 0) {
    const exposureMap = params.exposureMap;
    if (exposureMap && exposureMap.size > 0) {
      // Group seen items by cycle count (lowest seenCount first)
      const bySeenCount = new Map<number, ProtectedQuestion[]>();
      for (const q of seenPool) {
        if (excludeIds.has(q.id)) continue;
        const cnt = exposureMap.get(q.id)?.seenCount ?? 1;
        const arr = bySeenCount.get(cnt) ?? [];
        arr.push(q);
        bySeenCount.set(cnt, arr);
      }
      const sortedCounts = Array.from(bySeenCount.keys()).sort((a, b) => a - b);
      for (const cnt of sortedCounts) {
        const stillNeed = remainingNeeded - pickedRepeats.length;
        if (stillNeed <= 0) break;
        const tier = bySeenCount.get(cnt) ?? [];
        if (tier.length === 0) continue;

        // Sort oldest-seen first within the cycle tier so boundary items from the last run wait
        tier.sort((a, b) => {
          const orderA = exposureMap.get(a.id)?.lastSeenOrder ?? 0;
          const orderB = exposureMap.get(b.id)?.lastSeenOrder ?? 0;
          return orderA - orderB;
        });

        // Pick from the oldest eligible window first (at least 60% of tier or 2x needed) to prevent immediate repeat
        const oldestWindowSize = Math.min(
          tier.length,
          Math.max(stillNeed, Math.min(tier.length, Math.max(stillNeed * 2, Math.ceil(tier.length * 0.65))))
        );
        const oldestWindow = tier.slice(0, oldestWindowSize);
        const pickedFromTier = pickBalancedFromPool(oldestWindow, {
          subject: params.subject,
          subjects: activeSubjects,
          examTrack: track,
          targetCount: stillNeed,
          excludeIds,
        });
        pickedRepeats.push(...pickedFromTier);

        // If oldest window fell slightly short due to subject balancing, top up from remainder of same cycle tier
        if (pickedRepeats.length < remainingNeeded && oldestWindowSize < tier.length) {
          const remainder = tier.slice(oldestWindowSize);
          pickedRepeats.push(
            ...pickBalancedFromPool(remainder, {
              subject: params.subject,
              subjects: activeSubjects,
              examTrack: track,
              targetCount: remainingNeeded - pickedRepeats.length,
              excludeIds,
            })
          );
        }
      }
    } else {
      pickedRepeats.push(
        ...pickBalancedFromPool(seenPool, {
          subject: params.subject,
          subjects: activeSubjects,
          examTrack: track,
          targetCount: remainingNeeded,
          excludeIds,
        })
      );
    }
  }

  const combined = shuffleArrayInPlace([...pickedUnseen, ...pickedRepeats]);

  return {
    status: 'ok',
    selected: combined,
    unseenShortfall: {
      requested: safeCount,
      unseenAvailable,
      repeatedCount: pickedRepeats.length,
      totalEligible,
      resolution: 'include_review_repeats',
      distributionRule,
    },
    distributionRule,
  };
}

/**
 * V3.3.0 Adaptive Exam Engine: picks the next active, non-REJECTED question at `targetDifficulty`,
 * preferring unseen items first and falling back gracefully to adjacent difficulty tiers only when needed.
 */
export function pickNextAdaptiveQuestion(
  db: DatabaseSync,
  params: {
    targetDifficulty: Difficulty;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    gradeLevel?: GradeLevel | 'all';
    excludeIds: ReadonlySet<string>;
    seenQuestionIds?: ReadonlySet<string>;
    exposureMap?: ReadonlyMap<string, StudentQuestionExposure>;
  }
): ProtectedQuestion | null {
  ensureProtectedQuestionBankSeeded(db);

  const normalizedGrade = normalizeGradeLevelFilter(params.gradeLevel);
  const gradeFilter: GradeLevel | null = normalizedGrade === 'all' ? null : normalizedGrade;
  const activeSubjects =
    Array.isArray(params.subjects) && params.subjects.length > 0
      ? Array.from(new Set(params.subjects))
      : undefined;
  const seenSet = params.seenQuestionIds ?? new Set<string>();
  const exposureMap = params.exposureMap;

  const targetIdx = Math.max(0, DIFFICULTY_ORDER.indexOf(params.targetDifficulty));
  const tierSearchOrder: Difficulty[] = [params.targetDifficulty];
  for (let delta = 1; delta < DIFFICULTY_ORDER.length; delta += 1) {
    if (targetIdx + delta < DIFFICULTY_ORDER.length) {
      tierSearchOrder.push(DIFFICULTY_ORDER[targetIdx + delta]);
    }
    if (targetIdx - delta >= 0) {
      tierSearchOrder.push(DIFFICULTY_ORDER[targetIdx - delta]);
    }
  }

  for (const diff of tierSearchOrder) {
    const pool = fetchEligibleQuestions(db, {
      subject: params.subject,
      subjects: activeSubjects,
      difficulty: diff,
      gradeLevel: gradeFilter,
      examTrack: null,
      usageTier: 'practice',
    }).filter((q) => !params.excludeIds.has(q.id));

    if (pool.length === 0) continue;
    const unseen = pool.filter((q) => !seenSet.has(q.id));
    if (unseen.length > 0) {
      const picked = shuffleArrayInPlace([...unseen])[0];
      if (picked) return picked;
    }

    // Auto-generate fresh unseen adaptive questions before ever repeating a seen question
    const genSubjects: SubjectKey[] = activeSubjects
      ? activeSubjects
      : params.subject && params.subject !== 'all'
        ? [params.subject]
        : (SUBJECTS.map((s) => s.key) as SubjectKey[]);
    const genGrade: GradeLevel = gradeFilter ?? 'P6';
    const safeDiff: Difficulty =
      (genGrade === 'P4' || genGrade === 'P5') && (diff === 'HARD' || diff === 'EXPERT')
        ? 'NORMAL'
        : diff;
    const freshAdaptive = generateAndPersistFreshQuestions(db, {
      subjects: genSubjects,
      gradeLevel: genGrade,
      allowedDifficulties: [safeDiff],
      count: 4,
    }).filter(
      (q) =>
        !params.excludeIds.has(q.id) &&
        !seenSet.has(q.id) &&
        isQuestionAllowedForUsage(db, q, 'practice')
    );
    if (freshAdaptive.length > 0) {
      return freshAdaptive[0];
    }

    // All in this tier seen -> strictly exhaust lowest seenCount & oldest-seen window first
    if (exposureMap && exposureMap.size > 0) {
      let minCount = Infinity;
      for (const q of pool) {
        const cnt = exposureMap.get(q.id)?.seenCount ?? 1;
        if (cnt < minCount) minCount = cnt;
      }
      const lowestTier = pool.filter((q) => (exposureMap.get(q.id)?.seenCount ?? 1) === minCount);
      lowestTier.sort((a, b) => {
        const orderA = exposureMap.get(a.id)?.lastSeenOrder ?? 0;
        const orderB = exposureMap.get(b.id)?.lastSeenOrder ?? 0;
        return orderA - orderB;
      });
      const oldestHalf = lowestTier.slice(0, Math.max(1, Math.ceil(lowestTier.length * 0.5)));
      const picked = shuffleArrayInPlace([...oldestHalf])[0];
      if (picked) return picked;
    }

    const picked = shuffleArrayInPlace([...pool])[0];
    if (picked) return picked;
  }

  return null;
}

/**
 * Selects balanced questions server-side for an exam session (backward-compatible wrapper).
 */
export function selectQuestionsForExam(
  db: DatabaseSync,
  params: {
    subject: SubjectKey | 'all';
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: ExamTrackCategory;
    count: number;
    requestedQuestionIds?: string[];
    seenQuestionIds?: ReadonlySet<string>;
    exposureMap?: ReadonlyMap<string, StudentQuestionExposure>;
    usageTier?: QuestionUsageTier;
  }
): ProtectedQuestion[] {
  const hasExposure = Boolean(params.seenQuestionIds || params.exposureMap);
  const analysis = selectQuestionsWithShortfallAnalysis(db, {
    mode: 'exam',
    subject: params.subject,
    difficulty: params.difficulty,
    gradeLevel: params.gradeLevel,
    examTrack: params.examTrack,
    count: params.count,
    requestedQuestionIds: params.requestedQuestionIds,
    seenQuestionIds: params.seenQuestionIds ?? new Set<string>(),
    exposureMap: params.exposureMap,
    usageTier: params.usageTier ?? 'exam',
    shortfallResolution: hasExposure ? 'include_review_repeats' : 'use_unseen_only',
  });
  return analysis.selected;
}

export function upsertProtectedQuestionAdmin(
  db: DatabaseSync,
  question: ProtectedQuestion
): ProtectedQuestion {
  ensureProtectedQuestionBankSeeded(db);

  // Automatic gate: audit the candidate in full-bank context so duplicates,
  // equivalent choices and solver contradictions quarantine it immediately.
  // Caller-supplied APPROVED/PUBLISHED/AUTO_VALIDATED labels are ignored.
  const candidate: ProtectedQuestion = {
    ...question,
    qcStatus: 'REVIEW_REQUIRED',
    active: true,
  };
  const singleAudit = runAcademicQualityControlAudit([candidate]).results[0];
  const compat = validateSemanticTemplateCompatibility(question);
  const duplicateRows = db
    .prepare(
      'SELECT id, question_text, choices_json FROM protected_questions WHERE id != ? AND active = 1'
    )
    .all(question.id) as Array<{ id: string; question_text: string; choices_json: string }>;
  const exactDuplicate = duplicateRows.find(
    (row) =>
      normalizeQuestionStemForDedupe(row.question_text) ===
        normalizeQuestionStemForDedupe(question.question) &&
      row.choices_json === JSON.stringify(question.choices)
  );
  const nearDuplicate = duplicateRows.find((row) =>
    areQuestionStemsNearDuplicates(row.question_text, question.question)
  );

  const nowIso = new Date().toISOString();
  const qcStatus: AcademicQcStatus =
    !compat.compatible ||
    exactDuplicate ||
    singleAudit?.automaticDecision === 'QUARANTINE'
      ? 'REJECTED'
      : nearDuplicate
        ? 'REVIEW_REQUIRED'
        : singleAudit?.status ?? 'REVIEW_REQUIRED';
  const qcNotes = [
    ...(singleAudit
      ? [singleAudit.automaticReasonTh, singleAudit.validatorEvidence, ...singleAudit.flags]
      : []),
    ...compat.flags,
    ...(exactDuplicate ? [`Exact duplicate of ${exactDuplicate.id}; quarantined automatically`] : []),
    ...(nearDuplicate && !exactDuplicate
      ? [`Near-duplicate of ${nearDuplicate.id}; practice-only automatically`]
      : []),
  ];
  const activeVal = qcStatus === 'REJECTED' ? 0 : question.active === false ? 0 : 1;

  const existing = db
    .prepare('SELECT id FROM protected_questions WHERE id = ?')
    .get(question.id);

  const gradeLevel = normalizeGradeLevel(question.gradeLevel);
  if (!existing) {
    const totalRow = db
      .prepare('SELECT COUNT(*) as cnt FROM protected_questions')
      .get() as { cnt: number };
    if (totalRow.cnt >= MAX_QUESTION_BANK_CAPACITY) {
      throw new Error(`Question bank capacity limit (${MAX_QUESTION_BANK_CAPACITY}) reached`);
    }
    db.prepare(`
      INSERT INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      question.id,
      question.code,
      question.subject,
      question.topic,
      question.subtopic || question.topic,
      question.difficulty,
      gradeLevel,
      question.pool || 'SECURE_EXAM',
      question.questionType || 'mcq',
      question.question,
      JSON.stringify(question.choices),
      question.correctIndex,
      serializeAcceptedAnswersAndRule(question.acceptedAnswers, question.answerCheckRule),
      question.explanation,
      question.hint || '',
      question.recommendedSeconds || 60,
      activeVal,
      question.illustration_type || 'none',
      question.illustration_data ? JSON.stringify(question.illustration_data) : null,
      question.explanation_illustration_data
        ? JSON.stringify(question.explanation_illustration_data)
        : null,
      qcStatus,
      JSON.stringify(qcNotes.slice(0, 20)),
      question.sourceTag ?? 'ADMIN_CUSTOM',
      question.createdAt ?? nowIso,
      nowIso
    );
  } else {
    db.prepare(`
      UPDATE protected_questions
      SET code = ?, subject = ?, topic = ?, subtopic = ?, difficulty = ?, grade_level = ?,
          pool = ?, question_type = ?, question_text = ?, choices_json = ?,
          correct_index = ?, accepted_answers_json = ?, explanation = ?, hint = ?,
          recommended_seconds = ?, active = ?, illustration_type = ?,
          illustration_data_json = ?, explanation_illustration_data_json = ?,
          qc_status = ?, qc_notes_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      question.code,
      question.subject,
      question.topic,
      question.subtopic || question.topic,
      question.difficulty,
      gradeLevel,
      question.pool || 'SECURE_EXAM',
      question.questionType || 'mcq',
      question.question,
      JSON.stringify(question.choices),
      question.correctIndex,
      serializeAcceptedAnswersAndRule(question.acceptedAnswers, question.answerCheckRule),
      question.explanation,
      question.hint || '',
      question.recommendedSeconds || 60,
      activeVal,
      question.illustration_type || 'none',
      question.illustration_data ? JSON.stringify(question.illustration_data) : null,
      question.explanation_illustration_data
        ? JSON.stringify(question.explanation_illustration_data)
        : null,
      qcStatus,
      JSON.stringify(qcNotes.slice(0, 20)),
      nowIso,
      question.id
    );
  }
  cachedQcReport = null;
  return getProtectedQuestionById(db, question.id)!;
}

export function updateQuestionQcStatusAdmin(
  db: DatabaseSync,
  questionId: string,
  qcStatus: AcademicQcStatus,
  note?: string
): ProtectedQuestion | null {
  ensureProtectedQuestionBankSeeded(db);
  const existing = getProtectedQuestionById(db, questionId);
  if (!existing) return null;
  const notes = [...(existing.qcNotes ?? [])];
  if (note && note.trim()) {
    notes.unshift(`[${new Date().toISOString().slice(0, 10)}] ${note.trim().slice(0, 240)}`);
  }
  // Emergency quarantine remains available, but no manual status can approve
  // an item past the automatic gate. Any other request re-derives the status.
  if (qcStatus !== 'REJECTED') {
    const derived = revalidateProtectedQuestionsAdmin(db, questionId).updatedQuestion;
    if (derived && note?.trim()) {
      const derivedNotes = [
        `[${new Date().toISOString().slice(0, 10)}] ${note.trim().slice(0, 240)}`,
        ...(derived.qcNotes ?? []),
      ];
      db.prepare(
        'UPDATE protected_questions SET qc_notes_json = ?, updated_at = ? WHERE id = ?'
      ).run(JSON.stringify(derivedNotes.slice(0, 20)), new Date().toISOString(), questionId);
      cachedQcReport = null;
      return getProtectedQuestionById(db, questionId);
    }
    return derived ?? null;
  }
  notes.unshift('กักฉุกเฉินโดยผู้ดูแล ระบบอัตโนมัติจะไม่เปิดใช้จนกว่าจะแก้เนื้อข้อและตรวจผ่าน');
  db.prepare(`
    UPDATE protected_questions
    SET qc_status = 'REJECTED', qc_notes_json = ?, active = 0, updated_at = ?
    WHERE id = ?
  `).run(JSON.stringify(notes.slice(0, 20)), new Date().toISOString(), questionId);
  cachedQcReport = null;
  return getProtectedQuestionById(db, questionId);
}

function buildReportFromDecisions(
  db: DatabaseSync,
  decisions: Map<string, QuestionQcResult>
): AcademicQcSummaryReport {
  const results = [...decisions.values()];
  const byStatus: Record<AcademicQcStatus, number> = {
    DRAFT: 0, AUTO_VALIDATED: 0, REVIEW_REQUIRED: 0,
    APPROVED: 0, REJECTED: 0, PUBLISHED: 0,
  };
  const bySubject = Object.fromEntries(
    (['math', 'science', 'english', 'thai', 'social', 'aptitude'] as SubjectKey[]).map(
      (subject) => [
        subject,
        { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
      ]
    )
  ) as AcademicQcSummaryReport['bySubject'];
  const automaticDecisionCounts: Record<AutomaticQuestionDecision, number> = {
    QUARANTINE: 0, PRACTICE_ONLY: 0,
    EXAM_ELIGIBLE_CONSENSUS: 0, EXAM_ELIGIBLE_DETERMINISTIC: 0,
  };
  for (const r of results) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    automaticDecisionCounts[r.automaticDecision] += 1;
    const bucket = bySubject[r.subject];
    if (bucket) {
      bucket.total += 1;
      if (r.status === 'AUTO_VALIDATED') bucket.autoValidated += 1;
      if (r.status === 'REVIEW_REQUIRED') bucket.reviewRequired += 1;
      if (r.status === 'APPROVED' || r.status === 'PUBLISHED') bucket.approved += 1;
      if (r.status === 'REJECTED') bucket.rejected += 1;
      if (r.flags.length > 0) bucket.flaggedWarnings += 1;
    }
  }
  const queue = results.filter(
    (r) => r.automaticDecision === 'QUARANTINE' || r.automaticDecision === 'PRACTICE_ONLY'
  );
  const stats = automaticQuestionDecisionStats(db);
  return {
    generatedAt: new Date().toISOString(),
    totalQuestions: results.length,
    validatedQuestions: byStatus.AUTO_VALIDATED,
    reviewRequiredQuestions: byStatus.REVIEW_REQUIRED,
    incorrectAnswers: 0,
    incorrectExplanations: 0,
    incorrectTopics: 0,
    incorrectSubtopics: 0,
    illustrationMismatches: 0,
    duplicateQuestions: results.filter((r) => r.exactDuplicateOf).length,
    nearDuplicateQuestions: results.filter((r) => r.nearDuplicateOf).length,
    invalidDifficulties: 0,
    approvedForExamCount: results.filter((r) => r.examEligible).length,
    blockedFromExamCount: results.filter((r) => !r.examEligible).length,
    automaticDecisionCounts,
    practiceOnlyCount: automaticDecisionCounts.PRACTICE_ONLY,
    consensusExamEligibleCount: automaticDecisionCounts.EXAM_ELIGIBLE_CONSENSUS,
    deterministicExamEligibleCount: automaticDecisionCounts.EXAM_ELIGIBLE_DETERMINISTIC,
    notTeacherReviewedCount: results.length,
    automaticQueue: queue,
    byStatus,
    bySubject,
    structuralErrors: 0,
    deterministicMathVerified: results.filter((r) => r.deterministicVerified).length,
    deterministicSequenceVerified: 0,
    deterministicScienceVerified: 0,
    deterministicSpatialVerified: 0,
    diagramMismatchFlags: 0,
    nearDuplicatePairs: [],
    multipleEquivalentChoiceFlags: 0,
    choiceLengthBiasWarnings: 0,
    flaggedItems: queue,
    allItems: results,
    honestDisclosure:
      `รายงานจากผลตรวจคุณภาพอัตโนมัติรายข้อ (incremental) ไม่ใช่การตรวจโดยครู` +
      (stats.pending > 0
        ? ` ขณะนี้มี ${stats.pending} ข้อกำลังตรวจในพื้นหลัง ข้อที่ยังตรวจไม่เสร็จจะไม่เข้าชุดตัดสิน`
        : ''),
  };
}

export function revalidateProtectedQuestionsAdmin(
  db: DatabaseSync,
  questionId?: string
): { report: AcademicQcSummaryReport; updatedQuestion?: ProtectedQuestion | null } {
  ensureProtectedQuestionBankSeeded(db);
  const decisions = getAutomaticQuestionDecisions(db);
  const entry = automaticDecisionCache.get(db);
  if (questionId) {
    // Single-question revalidate audits only that question (plus exact
    // duplicate context), never the whole bank.
    const audited = auditChangedQuestions(db, [questionId], bankStems(db));
    const result = audited.get(questionId);
    if (entry && audited.size > 0) {
      const rows = db
        .prepare(
          `SELECT ${AUDIT_FIELD_COLUMNS} FROM protected_questions WHERE id IN (${[...audited.keys()].map(() => '?').join(',')})`
        )
        .all(...audited.keys()) as Array<Record<string, unknown>>;
      applyAuditedDecisions(
        entry,
        audited,
        new Map(rows.map((row) => [String(row.id), fingerprintAuditRow(row)]))
      );
      schedulePersistIncrementalCache(db);
    }
    if (result) {
      const previous = getProtectedQuestionById(db, questionId);
      const activeVal =
        result.status === 'REJECTED'
          ? 0
          : previous && !previous.active && previous.qcStatus !== 'REJECTED'
            ? 0
            : 1;
      db.prepare(
        'UPDATE protected_questions SET qc_status = ?, qc_notes_json = ?, active = ?, updated_at = ? WHERE id = ?'
      ).run(
        result.status,
        JSON.stringify(
          [result.automaticReasonTh, result.validatorEvidence, ...result.flags].slice(0, 20)
        ),
        activeVal,
        new Date().toISOString(),
        questionId
      );
      // The status write changed the fingerprint; refresh it so the
      // next selection does not re-audit this question again.
      if (entry) {
        const row = db
          .prepare(`SELECT ${AUDIT_FIELD_COLUMNS} FROM protected_questions WHERE id = ?`)
          .get(questionId) as Record<string, unknown> | undefined;
        if (row) entry.fingerprints.set(questionId, fingerprintAuditRow(row));
        try {
          db.prepare('DELETE FROM automatic_qc_dirty WHERE question_id = ?').run(questionId);
        } catch {
          // optimisation only
        }
        entry.bankVersion = questionBankVersion(db);
      }
    }
    cachedQcReport = enrichAutomaticQueueStats(
      db,
      buildReportFromDecisions(db, getAutomaticQuestionDecisions(db))
    );
    return {
      report: cachedQcReport,
      updatedQuestion: getProtectedQuestionById(db, questionId),
    };
  }
  // Full revalidate queues every question for background incremental
  // audit in slices and returns the current report immediately; it
  // never blocks set creation with a whole-bank synchronous audit.
  if (entry) {
    const ids = db
      .prepare('SELECT id FROM protected_questions')
      .all() as Array<{ id: string }>;
    for (const row of ids) entry.pendingIds.add(String(row.id));
    scheduleBackgroundIncrementalAudit(db);
    console.log(
      `[qc-cache] full revalidate queued ${ids.length} question(s) for background incremental audit`
    );
  }
  cachedQcReport = enrichAutomaticQueueStats(db, buildReportFromDecisions(db, decisions));
  return { report: cachedQcReport };
}


function enrichAutomaticQueueStats(
  db: DatabaseSync,
  report: AcademicQcSummaryReport
): AcademicQcSummaryReport {
  const stats = new Map<string, { seen: number; answered: number; wrong: number }>();
  const ensure = (id: string) => {
    const current = stats.get(id) ?? { seen: 0, answered: 0, wrong: 0 };
    stats.set(id, current);
    return current;
  };
  try {
    ensureStudentSeenTable(db);
    const seenRows = db
      .prepare(
        'SELECT question_id, SUM(seen_count) AS total FROM student_seen_questions GROUP BY question_id'
      )
      .all() as Array<{ question_id: string; total: number }>;
    for (const row of seenRows) ensure(row.question_id).seen = Number(row.total) || 0;
  } catch {
    // Queue remains useful without exposure stats.
  }
  try {
    const sessionRows = db
      .prepare(
        `SELECT attempts_json FROM secure_exam_sessions
         WHERE attempts_json IS NOT NULL AND attempts_json != '{}'
         ORDER BY updated_at DESC LIMIT 1000`
      )
      .all() as Array<{ attempts_json: string }>;
    for (const row of sessionRows) {
      let attempts: Record<string, { isCorrect?: boolean; selectedIndex?: number | null }> = {};
      try {
        attempts = JSON.parse(row.attempts_json || '{}') as typeof attempts;
      } catch {
        continue;
      }
      for (const [id, attempt] of Object.entries(attempts)) {
        if (!attempt || attempt.selectedIndex === null || attempt.selectedIndex === undefined) continue;
        const current = ensure(id);
        current.answered += 1;
        if (attempt.isCorrect === false) current.wrong += 1;
      }
    }
  } catch {
    // Queue remains useful without answer stats.
  }
  const automaticQueue = report.automaticQueue
    .map((item) => {
      const current = stats.get(item.questionId);
      const answeredCount = current?.answered ?? 0;
      const wrongCount = current?.wrong ?? 0;
      return {
        ...item,
        seenCount: current?.seen ?? 0,
        answeredCount,
        wrongCount,
        wrongRate: answeredCount > 0 ? wrongCount / answeredCount : 0,
      };
    })
    .sort((a, b) => {
      const rank = (r: QuestionQcResult) => (r.automaticDecision === 'QUARANTINE' ? 0 : 1);
      return (
        rank(a) - rank(b) ||
        (b.seenCount ?? 0) - (a.seenCount ?? 0) ||
        (b.wrongRate ?? 0) - (a.wrongRate ?? 0) ||
        b.flags.length - a.flags.length
      );
    });
  return { ...report, automaticQueue };
}

export function getOrComputeAcademicQcReport(db: DatabaseSync, forceRefresh = false): AcademicQcSummaryReport {
  ensureProtectedQuestionBankSeeded(db);
  if (cachedQcReport && !forceRefresh) return cachedQcReport;
  if (forceRefresh) {
    // Refresh means queue a background re-verification, not a blocking
    // whole-bank audit inside an admin request.
    return revalidateProtectedQuestionsAdmin(db).report;
  }
  cachedQcReport = enrichAutomaticQueueStats(
    db,
    buildReportFromDecisions(db, getAutomaticQuestionDecisions(db))
  );
  return cachedQcReport;
}

export function invalidateAcademicQcReportCache(): void {
  cachedQcReport = null;
}
