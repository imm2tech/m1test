import { DatabaseSync } from 'node:sqlite';
import {
  DIFFICULTY_ORDER,
  MAX_QUESTION_BANK_CAPACITY,
  SUBJECTS,
  mapDifficultyToLevel6,
} from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  Difficulty,
  IllustrationType,
  ProtectedQuestion,
  Question,
  QuestionInputType,
  QuestionPoolType,
  SubjectKey,
} from '../src/types/exam.ts';
import { INITIAL_QUESTIONS_600 } from './questionBank/questionsBank.ts';
import { ORIGINAL_TRACK_QUESTIONS_36 } from './questionBank/originalTrackSet36.ts';
import {
  runAcademicQualityControlAudit,
  validateSemanticTemplateCompatibility,
} from './academicQcValidator.ts';
import type {
  AcademicQcSummaryReport,
  QuestionQcResult,
} from './academicQcValidator.ts';

export type ExamTrackCategory = 'all' | 'pretest' | 'general' | 'gifted';

interface ProtectedQuestionRow {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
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
  byQcStatus: Record<AcademicQcStatus, number>;
}

let cachedQcReport: AcademicQcSummaryReport | null = null;
let seededForDb = new WeakSet<DatabaseSync>();

function rowToProtectedQuestion(row: ProtectedQuestionRow): ProtectedQuestion {
  return {
    id: row.id,
    code: row.code,
    subject: row.subject,
    topic: row.topic,
    subtopic: row.subtopic,
    difficulty: row.difficulty,
    pool: row.pool,
    questionType: row.question_type || 'mcq',
    question: row.question_text,
    choices: JSON.parse(row.choices_json) as [string, string, string, string],
    correctIndex: row.correct_index as 0 | 1 | 2 | 3,
    acceptedAnswers: row.accepted_answers_json
      ? (JSON.parse(row.accepted_answers_json) as string[])
      : undefined,
    explanation: row.explanation,
    hint: row.hint,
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
  };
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
  return {
    id: q.id,
    code: q.code,
    subject: q.subject,
    topic: q.topic,
    subtopic: q.subtopic,
    difficulty: q.difficulty,
    level6,
    questionType: q.questionType ?? 'mcq',
    pool: q.pool ?? 'SECURE_EXAM',
    question: q.question,
    choices: [...q.choices] as [string, string, string, string],
    hint: options.includeHint ? q.hint : '',
    hints: options.includeHint && q.hints ? ([...q.hints] as [string, string, string]) : undefined,
    recommendedSeconds: q.recommendedSeconds,
    active: q.active,
    illustration_type: q.illustration_type,
    illustration_data: q.illustration_data ? { ...q.illustration_data } : undefined,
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
        SUM(CASE WHEN illustration_type != 'none' AND illustration_data_json IS NOT NULL THEN 1 ELSE 0 END) as illustratedCount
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

  return {
    total: totals.total || 0,
    activeCount: totals.activeCount || 0,
    illustratedCount: totals.illustratedCount || 0,
    maxCapacity: MAX_QUESTION_BANK_CAPACITY,
    bySubject,
    byDifficulty,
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
  const safeLimit = Math.max(1, Math.min(2000, Math.floor(options.limit ?? 1000)));
  const safeOffset = Math.max(0, Math.floor(options.offset ?? 0));

  const rows = db
    .prepare(`
      SELECT id, code, subject, topic, subtopic, difficulty, question_type, pool,
             recommended_seconds, active, illustration_type, qc_status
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
    question_type: QuestionInputType;
    pool: QuestionPoolType;
    recommended_seconds: number;
    active: number;
    illustration_type: IllustrationType;
    qc_status: AcademicQcStatus;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    subject: r.subject,
    topic: r.topic,
    subtopic: r.subtopic,
    difficulty: r.difficulty,
    questionType: r.question_type || 'mcq',
    pool: r.pool || 'SECURE_EXAM',
    recommendedSeconds: r.recommended_seconds,
    active: Boolean(r.active),
    illustration_type: r.illustration_type || 'none',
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

/**
 * Selects balanced questions server-side for an exam session (never leaks unselected pool or answers).
 */
export function selectQuestionsForExam(
  db: DatabaseSync,
  params: {
    subject: SubjectKey | 'all';
    difficulty?: Difficulty | 'all';
    examTrack?: ExamTrackCategory;
    count: number;
    requestedQuestionIds?: string[];
  }
): ProtectedQuestion[] {
  ensureProtectedQuestionBankSeeded(db);

  if (Array.isArray(params.requestedQuestionIds) && params.requestedQuestionIds.length > 0) {
    const boundedIds = Array.from(new Set(params.requestedQuestionIds.slice(0, 120)));
    const map = getProtectedQuestionsByIds(db, boundedIds);
    const ordered: ProtectedQuestion[] = [];
    for (const id of boundedIds) {
      const q = map.get(id);
      // V3.0.5 Phase 5: NEVER serve inactive or QC-REJECTED questions in exams
      if (q && q.active && q.qcStatus !== 'REJECTED') ordered.push(q);
    }
    return ordered;
  }

  const safeCount = Math.max(1, Math.min(120, Math.floor(params.count)));
  const diffFilter = params.difficulty && params.difficulty !== 'all' ? params.difficulty : null;
  const track = params.examTrack && params.examTrack !== 'all' ? params.examTrack : null;

  // Dedicated Exam Track mode (Pre-Test / รอบทั่วไป / ห้องเรียนพิเศษ Gifted):
  // Prioritize original authored track items first, then backfill from matching difficulty tiers.
  if (track) {
    const trackSourceTag =
      track === 'pretest'
        ? 'TRACK_PRETEST'
        : track === 'general'
          ? 'TRACK_GENERAL'
          : 'TRACK_GIFTED';
    const trackDiffs: [Difficulty, Difficulty] =
      track === 'pretest'
        ? ['BASIC', 'NORMAL']
        : track === 'general'
          ? ['NORMAL', 'ADVANCED']
          : ['HARD', 'EXPERT'];

    const picked: ProtectedQuestion[] = [];
    const pickedIds = new Set<string>();

    const primaryRows =
      params.subject !== 'all'
        ? (db
            .prepare(
              "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND source_tag = ? AND subject = ? ORDER BY RANDOM() LIMIT ?"
            )
            .all(trackSourceTag, params.subject, safeCount) as unknown as ProtectedQuestionRow[])
        : (db
            .prepare(
              "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND source_tag = ? ORDER BY RANDOM() LIMIT ?"
            )
            .all(trackSourceTag, safeCount) as unknown as ProtectedQuestionRow[]);

    for (const r of primaryRows) {
      if (picked.length < safeCount && !pickedIds.has(r.id)) {
        picked.push(rowToProtectedQuestion(r));
        pickedIds.add(r.id);
      }
    }

    if (picked.length < safeCount) {
      const remaining = safeCount - picked.length;
      const backfillRows =
        params.subject !== 'all'
          ? (db
              .prepare(
                "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ? AND difficulty IN (?, ?) ORDER BY RANDOM() LIMIT ?"
              )
              .all(params.subject, trackDiffs[0], trackDiffs[1], remaining + 24) as unknown as ProtectedQuestionRow[])
          : (db
              .prepare(
                "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND difficulty IN (?, ?) ORDER BY RANDOM() LIMIT ?"
              )
              .all(trackDiffs[0], trackDiffs[1], remaining + 36) as unknown as ProtectedQuestionRow[]);

      for (const r of backfillRows) {
        if (picked.length >= safeCount) break;
        if (!pickedIds.has(r.id)) {
          picked.push(rowToProtectedQuestion(r));
          pickedIds.add(r.id);
        }
      }
    }

    for (let i = picked.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [picked[i], picked[j]] = [picked[j], picked[i]];
    }
    return picked.slice(0, safeCount);
  }

  if (params.subject !== 'all') {
    const rows = diffFilter
      ? (db
          .prepare(
            "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ? AND difficulty = ? ORDER BY RANDOM() LIMIT ?"
          )
          .all(params.subject, diffFilter, safeCount) as unknown as ProtectedQuestionRow[])
      : (db
          .prepare(
            "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ? ORDER BY RANDOM() LIMIT ?"
          )
          .all(params.subject, safeCount) as unknown as ProtectedQuestionRow[]);
    return rows.map(rowToProtectedQuestion);
  }

  // Balanced selection across all 6 subjects (strictly excluding REJECTED questions)
  const perSubject = Math.max(1, Math.floor(safeCount / SUBJECTS.length));
  const picked: ProtectedQuestion[] = [];
  const pickedIds = new Set<string>();

  for (const subj of SUBJECTS) {
    const rows = diffFilter
      ? (db
          .prepare(
            "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ? AND difficulty = ? ORDER BY RANDOM() LIMIT ?"
          )
          .all(subj.key, diffFilter, perSubject) as unknown as ProtectedQuestionRow[])
      : (db
          .prepare(
            "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ? ORDER BY RANDOM() LIMIT ?"
          )
          .all(subj.key, perSubject) as unknown as ProtectedQuestionRow[]);
    for (const r of rows) {
      if (picked.length < safeCount && !pickedIds.has(r.id)) {
        picked.push(rowToProtectedQuestion(r));
        pickedIds.add(r.id);
      }
    }
  }

  if (picked.length < safeCount) {
    const extraRows = diffFilter
      ? (db
          .prepare(
            "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' AND difficulty = ? ORDER BY RANDOM() LIMIT ?"
          )
          .all(diffFilter, safeCount + 20) as unknown as ProtectedQuestionRow[])
      : (db
          .prepare(
            "SELECT * FROM protected_questions WHERE active = 1 AND qc_status != 'REJECTED' ORDER BY RANDOM() LIMIT ?"
          )
          .all(safeCount + 20) as unknown as ProtectedQuestionRow[]);
    for (const r of extraRows) {
      if (picked.length >= safeCount) break;
      if (!pickedIds.has(r.id)) {
        picked.push(rowToProtectedQuestion(r));
        pickedIds.add(r.id);
      }
    }
  }

  // Shuffle combined selection
  for (let i = picked.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked.slice(0, safeCount);
}

export function upsertProtectedQuestionAdmin(
  db: DatabaseSync,
  question: ProtectedQuestion
): ProtectedQuestion {
  ensureProtectedQuestionBankSeeded(db);

  // Phase 3 Strict Template Compatibility Gate: reject incompatible subject/topic/subtopic/illustration pairs
  const compat = validateSemanticTemplateCompatibility(question);
  if (!compat.compatible) {
    throw new Error(`Semantic template validation rejected: ${compat.flags.join('; ')}`);
  }

  // Run single-question deterministic QC check
  const singleAudit = runAcademicQualityControlAudit([question]).results[0];
  if (singleAudit && singleAudit.issueCategories.includes('INCORRECT_ANSWER')) {
    throw new Error(`Deterministic answer check failed: ${singleAudit.flags.join('; ')}`);
  }

  const nowIso = new Date().toISOString();
  const qcStatus: AcademicQcStatus =
    question.qcStatus && question.qcStatus !== 'DRAFT'
      ? question.qcStatus
      : singleAudit?.status ?? 'REVIEW_REQUIRED';
  const qcNotes =
    question.qcNotes && question.qcNotes.length > 0
      ? question.qcNotes
      : singleAudit
        ? [singleAudit.validatorEvidence, ...singleAudit.flags]
        : [];
  const activeVal = qcStatus === 'REJECTED' ? 0 : question.active ? 1 : 0;

  const existing = db
    .prepare('SELECT id FROM protected_questions WHERE id = ?')
    .get(question.id);

  if (!existing) {
    const totalRow = db
      .prepare('SELECT COUNT(*) as cnt FROM protected_questions')
      .get() as { cnt: number };
    if (totalRow.cnt >= MAX_QUESTION_BANK_CAPACITY) {
      throw new Error(`Question bank capacity limit (${MAX_QUESTION_BANK_CAPACITY}) reached`);
    }
    db.prepare(`
      INSERT INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      question.id,
      question.code,
      question.subject,
      question.topic,
      question.subtopic || question.topic,
      question.difficulty,
      question.pool || 'SECURE_EXAM',
      question.questionType || 'mcq',
      question.question,
      JSON.stringify(question.choices),
      question.correctIndex,
      question.acceptedAnswers ? JSON.stringify(question.acceptedAnswers) : null,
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
      SET code = ?, subject = ?, topic = ?, subtopic = ?, difficulty = ?,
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
      question.pool || 'SECURE_EXAM',
      question.questionType || 'mcq',
      question.question,
      JSON.stringify(question.choices),
      question.correctIndex,
      question.acceptedAnswers ? JSON.stringify(question.acceptedAnswers) : null,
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
  // Automatically block REJECTED questions from exams; re-enable active when APPROVED/PUBLISHED
  const activeVal =
    qcStatus === 'REJECTED'
      ? 0
      : qcStatus === 'APPROVED' || qcStatus === 'PUBLISHED' || qcStatus === 'AUTO_VALIDATED'
        ? 1
        : existing.active
          ? 1
          : 0;
  db.prepare(`
    UPDATE protected_questions
    SET qc_status = ?, qc_notes_json = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(qcStatus, JSON.stringify(notes.slice(0, 20)), activeVal, new Date().toISOString(), questionId);
  cachedQcReport = null;
  return getProtectedQuestionById(db, questionId);
}

export function revalidateProtectedQuestionsAdmin(
  db: DatabaseSync,
  questionId?: string
): { report: AcademicQcSummaryReport; updatedQuestion?: ProtectedQuestion | null } {
  ensureProtectedQuestionBankSeeded(db);
  const rows = db
    .prepare('SELECT * FROM protected_questions ORDER BY code ASC LIMIT 5000')
    .all() as unknown as ProtectedQuestionRow[];
  const questions = rows.map(rowToProtectedQuestion);
  const audit = runAcademicQualityControlAudit(questions);
  const nowIso = new Date().toISOString();

  const targetResults = questionId
    ? audit.results.filter((r) => r.questionId === questionId)
    : audit.results;

  const updateStmt = db.prepare(`
    UPDATE protected_questions
    SET qc_status = ?, qc_notes_json = ?, active = ?, updated_at = ?
    WHERE id = ?
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of targetResults) {
      const notes = [r.validatorEvidence, ...r.flags];
      const activeVal = r.status === 'REJECTED' ? 0 : 1;
      updateStmt.run(r.status, JSON.stringify(notes.slice(0, 20)), activeVal, nowIso, r.questionId);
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

  cachedQcReport = audit.report;
  return {
    report: audit.report,
    updatedQuestion: questionId ? getProtectedQuestionById(db, questionId) : undefined,
  };
}

export function getOrComputeAcademicQcReport(db: DatabaseSync, forceRefresh = false): AcademicQcSummaryReport {
  ensureProtectedQuestionBankSeeded(db);
  if (cachedQcReport && !forceRefresh) return cachedQcReport;

  const rows = db
    .prepare('SELECT * FROM protected_questions ORDER BY code ASC LIMIT 5000')
    .all() as unknown as ProtectedQuestionRow[];
  const questions = rows.map(rowToProtectedQuestion);
  const audit = runAcademicQualityControlAudit(questions);
  cachedQcReport = audit.report;
  return audit.report;
}
