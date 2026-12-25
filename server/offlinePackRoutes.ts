import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  normalizeGradeLevel,
  normalizeGradeLevelFilter,
} from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  Difficulty,
  GradeLevel,
  IllustrationType,
  Question,
  QuestionInputType,
  SubjectKey,
} from '../src/types/exam.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getQuestionBankAggregateStats,
} from './secureQuestionStore.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';

export interface OfflinePackRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_SUBJECTS: readonly SubjectKey[] = [
  'math',
  'science',
  'english',
  'thai',
  'social',
  'aptitude',
] as const;

const VALID_PRESETS = {
  lite: 300,
  standard: 1000,
  full: 5000,
} as const;

type PackPreset = keyof typeof VALID_PRESETS;

interface RawProtectedQuestionRow {
  id: string;
  code: string;
  subject: string;
  topic: string;
  subtopic: string;
  difficulty: string;
  grade_level: string;
  question_type: string;
  question_text: string;
  choices_json: string;
  correct_index: number;
  accepted_answers_json: string | null;
  explanation: string;
  hint: string;
  recommended_seconds: number;
  active: number;
  illustration_type: string;
  illustration_data_json: string | null;
  explanation_illustration_data_json: string | null;
  qc_status: string;
  source_tag: string | null;
  created_at: string;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function listOfflineArtworkUrls(): string[] {
  const urls: string[] = [
    '/icon.svg',
    '/pwa-192x192.png',
    '/pwa-512x512.png',
    '/pwa-maskable-512x512.png',
    '/apple-touch-icon.png',
  ];
  try {
    const imgDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    if (fs.existsSync(imgDir)) {
      const files = fs
        .readdirSync(imgDir)
        .filter((name) => /\.(jpg|jpeg|png|webp|svg)$/i.test(name))
        .sort();
      for (const file of files) {
        urls.push(`/src/assets/images/${file}`);
      }
    }
  } catch {
    // ignore fs read errors
  }
  return urls;
}

function rowToOfflineQuestion(row: RawProtectedQuestionRow): Question {
  const rawChoices = safeJsonParse<string[]>(row.choices_json, ['', '', '', '']);
  const choices: [string, string, string, string] = [
    String(rawChoices[0] ?? ''),
    String(rawChoices[1] ?? ''),
    String(rawChoices[2] ?? ''),
    String(rawChoices[3] ?? ''),
  ];
  const rawCorrect = Number(row.correct_index);
  const correctIndex: 0 | 1 | 2 | 3 =
    rawCorrect === 1 || rawCorrect === 2 || rawCorrect === 3 ? rawCorrect : 0;

  return {
    id: row.id,
    code: row.code,
    subject: (VALID_SUBJECTS.includes(row.subject as SubjectKey)
      ? row.subject
      : 'math') as SubjectKey,
    topic: row.topic,
    subtopic: row.subtopic || row.topic,
    difficulty: (row.difficulty || 'NORMAL') as Difficulty,
    gradeLevel: normalizeGradeLevel(row.grade_level),
    questionType: (row.question_type || 'mcq') as QuestionInputType,
    question: row.question_text,
    choices,
    correctIndex,
    acceptedAnswers: safeJsonParse<string[] | undefined>(row.accepted_answers_json, undefined),
    explanation: row.explanation || '',
    hint: row.hint || '',
    recommendedSeconds: Number(row.recommended_seconds) || 55,
    active: Boolean(row.active),
    pool: 'OFFLINE_PRACTICE',
    qcStatus: (row.qc_status || 'APPROVED') as AcademicQcStatus,
    sourceTag: row.source_tag || undefined,
    createdAt: row.created_at,
    illustration_type: (row.illustration_type || 'none') as IllustrationType,
    illustration_data: safeJsonParse<Record<string, unknown> | undefined>(
      row.illustration_data_json,
      undefined
    ),
    explanation_illustration_data: safeJsonParse<Record<string, unknown> | undefined>(
      row.explanation_illustration_data_json,
      undefined
    ),
  };
}

function parseSubjectsParam(raw: unknown): SubjectKey[] {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().toLowerCase() === 'all') {
    return [...VALID_SUBJECTS];
  }
  const picked = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is SubjectKey => (VALID_SUBJECTS as readonly string[]).includes(s));
  return picked.length > 0 ? Array.from(new Set(picked)) : [...VALID_SUBJECTS];
}

function parsePresetParam(raw: unknown): PackPreset {
  const key = String(raw || 'standard').trim().toLowerCase();
  if (key === 'lite' || key === 'standard' || key === 'full') return key;
  return 'standard';
}

export function createOfflinePackRouter(
  db: DatabaseSync,
  options: OfflinePackRouterOptions
): Router {
  const router = express.Router();
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;

  const verifyOptionalAuth = async (req: Request): Promise<{ userId: string; role: string } | null> => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      try {
        const principal = await resolveFirebasePrincipal(
          authHeader.slice(7).trim(),
          options.googleTokenVerifier ? { tokenVerifier: options.googleTokenVerifier } : undefined
        );
        if (principal) {
          return { userId: principal.id, role: principal.role };
        }
      } catch {
        // fall through
      }
    }
    const cookieHeader = req.headers.cookie || '';
    const hasSid = cookieHeader.includes(`${options.sessionCookieName}=`);
    if (hasSid) {
      return { userId: 'session_user', role: 'STUDENT' };
    }
    return null;
  };

  /**
   * GET /api/offline-pack/summary
   * Fast aggregate summary for Offline Pack & Go screen.
   */
  router.get('/offline-pack/summary', (_req: Request, res: Response) => {
    try {
      ensureProtectedQuestionBankSeeded(db);
      const stats = getQuestionBankAggregateStats(db);
      const artworkUrls = listOfflineArtworkUrls();
      const totalApproved = stats.activeCount || stats.total;
      res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        totalQuestionsAvailable: totalApproved,
        bySubject: stats.bySubject,
        byGradeLevel: stats.byGradeLevel ?? {},
        artworkCount: artworkUrls.length,
        artworkUrls,
        presets: [
          {
            key: 'lite',
            labelTh: 'ชุดพกพากะทัดรัด (Lite)',
            targetCount: Math.min(VALID_PRESETS.lite, totalApproved),
            estimatedMb: 1.4,
            descTh: 'คัดสมดุลครบ 6 วิชา ~300 ข้อ พร้อมภาพและคำอธิบาย เหมาะสำหรับมือถือพื้นที่น้อย',
          },
          {
            key: 'standard',
            labelTh: 'ชุดติวเข้มมาตรฐาน (Standard)',
            targetCount: Math.min(VALID_PRESETS.standard, totalApproved),
            estimatedMb: 3.2,
            descTh: 'คัดครบทุกหัวข้อออกสอบ ป.4–ป.6 และ ม.1 จำนวน 1,000 ข้อ ใช้ติวได้หลายสัปดาห์',
          },
          {
            key: 'full',
            labelTh: 'ครบทั้งคลังข้อสอบ (Full Pack & Go)',
            targetCount: totalApproved,
            estimatedMb: 6.8,
            descTh: `โหลดครบทั้งคลัง ${totalApproved.toLocaleString()} ข้อ + แผนภาพ SVG + ภาพลานเกม 16 โหมด ใช้งานได้เต็มรูปแบบ 100%`,
          },
        ],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'ไม่สามารถอ่านสรุปชุดออฟไลน์ได้',
      });
    }
  });

  /**
   * GET /api/offline-pack/bundle?preset=lite|standard|full&grade=all|P4|P5|P6&subjects=math,science,...
   * Returns a balanced, verified offline study bundle ready for IndexedDB Vault or standalone HTML export.
   */
  router.get('/offline-pack/bundle', async (req: Request, res: Response) => {
    try {
      await verifyOptionalAuth(req);
      ensureProtectedQuestionBankSeeded(db);

      const preset = parsePresetParam(req.query.preset);
      const gradeFilter = normalizeGradeLevelFilter(
        typeof req.query.grade === 'string' ? req.query.grade : 'all'
      );
      const subjects = parseSubjectsParam(req.query.subjects);
      const targetCap = VALID_PRESETS[preset];

      const subjectPlaceholders = subjects.map(() => '?').join(',');
      const whereParts = [
        'active = 1',
        `qc_status IN ('APPROVED', 'AUTO_VALIDATED', 'PUBLISHED')`,
        `subject IN (${subjectPlaceholders})`,
      ];
      const sqlParams: Array<string | number> = [...subjects];

      if (gradeFilter !== 'all') {
        whereParts.push('grade_level = ?');
        sqlParams.push(gradeFilter);
      }

      const rows = db
        .prepare(
          `SELECT id, code, subject, topic, subtopic, difficulty, grade_level, question_type,
                  question_text, choices_json, correct_index, accepted_answers_json,
                  explanation, hint, recommended_seconds, active,
                  illustration_type, illustration_data_json, explanation_illustration_data_json,
                  qc_status, source_tag, created_at
           FROM protected_questions
           WHERE ${whereParts.join(' AND ')}
           ORDER BY
             CASE WHEN source_tag LIKE 'M1_CURATED%' THEN 0 WHEN source_tag LIKE 'ONET%' THEN 1 ELSE 2 END,
             id ASC`
        )
        .all(...sqlParams) as unknown as RawProtectedQuestionRow[];

      let selectedRows: RawProtectedQuestionRow[];
      if (preset === 'full' || rows.length <= targetCap) {
        selectedRows = rows;
      } else {
        // Balanced round-robin across requested subjects so every subject is well represented
        const buckets = new Map<string, RawProtectedQuestionRow[]>();
        for (const subj of subjects) buckets.set(subj, []);
        for (const r of rows) {
          const list = buckets.get(r.subject);
          if (list) list.push(r);
        }
        selectedRows = [];
        let idx = 0;
        let exhausted = false;
        while (selectedRows.length < targetCap && !exhausted) {
          exhausted = true;
          for (const subj of subjects) {
            const list = buckets.get(subj);
            if (list && idx < list.length) {
              selectedRows.push(list[idx]);
              exhausted = false;
              if (selectedRows.length >= targetCap) break;
            }
          }
          idx += 1;
        }
      }

      const questions = selectedRows.map(rowToOfflineQuestion);
      const bySubject: Record<SubjectKey, number> = {
        math: 0,
        science: 0,
        english: 0,
        thai: 0,
        social: 0,
        aptitude: 0,
      };
      const byGrade: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
      for (const q of questions) {
        bySubject[q.subject] = (bySubject[q.subject] ?? 0) + 1;
        const g = q.gradeLevel ?? 'P6';
        byGrade[g] = (byGrade[g] ?? 0) + 1;
      }

      const createdAt = new Date().toISOString();
      const checksum = crypto
        .createHash('sha256')
        .update(`${preset}:${gradeFilter}:${subjects.join(',')}:${questions.length}:${questions[0]?.id ?? ''}:${questions[questions.length - 1]?.id ?? ''}`)
        .digest('hex')
        .slice(0, 16);

      const artworkUrls = listOfflineArtworkUrls();

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        meta: {
          packId: `SMARTM1-OFFLINE-${preset.toUpperCase()}-${checksum.slice(0, 8).toUpperCase()}`,
          version: '3.6.0-offline',
          preset,
          gradeFilter,
          subjects,
          totalQuestions: questions.length,
          bySubject,
          byGrade,
          artworkCount: artworkUrls.length,
          checksum,
          createdAt,
        },
        artworkUrls,
        questions,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'ไม่สามารถสร้างชุดข้อสอบออฟไลน์ได้',
      });
    }
  });

  return router;
}
