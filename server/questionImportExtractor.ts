import { GoogleGenAI } from '@google/genai';
import { verifyBase64FileSignature } from './fileSignature.ts';
import type { AcademicQcStatus, Difficulty, SubjectKey } from '../src/types/exam.ts';

export interface ExtractedQuestionDraft {
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  hint: string;
  sourceTag: string;
  qcStatus: AcademicQcStatus;
  confidenceNote?: string;
}

const VALID_SUBJECTS = new Set<SubjectKey>([
  'math',
  'science',
  'english',
  'thai',
  'social',
  'aptitude',
]);

const VALID_DIFFICULTIES = new Set<Difficulty>([
  'BASIC',
  'NORMAL',
  'HARD',
  'EXPERT',
]);

const ALLOWED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const MAX_BASE64_BYTES = 10 * 1024 * 1024; // 10 MB decoded binary limit
const FALLBACK_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

function createGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error(
      'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ (ไม่สามารถใช้ระบบถอดข้อสอบจาก PDF/รูปภาพได้ — กรุณาตั้งค่า GEMINI_API_KEY ใน Environment Variables หรือใช้การนำเข้าแบบ CSV/Excel แทน)'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  return (
    status === 429 ||
    status === 503 ||
    status === 500 ||
    status === 504 ||
    /429|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|rate limit|ECONNRESET|ETIMEDOUT/i.test(msg)
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeSubject(raw: unknown, fallback: SubjectKey): SubjectKey {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_SUBJECTS.has(val as SubjectKey)) return val as SubjectKey;
  if (val.includes('คณิต') || val.includes('math')) return 'math';
  if (val.includes('วิทย') || val.includes('sci')) return 'science';
  if (val.includes('อังก') || val.includes('eng')) return 'english';
  if (val.includes('ไทย') || val.includes('thai')) return 'thai';
  if (val.includes('สังค') || val.includes('soc')) return 'social';
  if (val.includes('ถนัด') || val.includes('ตรรก') || val.includes('apt') || val.includes('iq')) {
    return 'aptitude';
  }
  return fallback;
}

function normalizeDifficulty(raw: unknown, fallback: Difficulty): Difficulty {
  const val = String(raw || '').trim().toUpperCase();
  if (VALID_DIFFICULTIES.has(val as Difficulty)) return val as Difficulty;
  if (val === 'EASY' || val.includes('ง่าย')) return 'BASIC';
  if (val === 'MEDIUM' || val.includes('กลาง')) return 'NORMAL';
  if (val.includes('ยากมาก') || val.includes('แข่งขัน')) return 'EXPERT';
  if (val.includes('ยาก')) return 'HARD';
  return fallback;
}

export async function extractQuestionsFromExamMedia(params: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  defaultSubject?: SubjectKey | 'auto';
  defaultDifficulty?: Difficulty | 'auto';
  sourceTag?: string;
}): Promise<ExtractedQuestionDraft[]> {
  const mimeType = String(params.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    const err = new Error(
      'รองรับเฉพาะไฟล์ PDF, PNG, JPG/JPEG และ WebP เท่านั้น'
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const cleanBase64 = String(params.base64Data || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!cleanBase64) {
    const err = new Error('ไม่พบข้อมูลไฟล์สำหรับถอดข้อสอบ') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  // Magic bytes decide, not the client-claimed MIME type: a renamed
  // non-image/non-PDF payload is rejected before it reaches Gemini.
  const signatureError = verifyBase64FileSignature(mimeType, cleanBase64);
  if (signatureError) {
    const err = new Error(signatureError) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes > MAX_BASE64_BYTES) {
    const err = new Error('ไฟล์มีขนาดใหญ่เกิน 10 MB กรุณาแยกไฟล์หรือลดขนาดก่อนอัปโหลด') as Error & {
      statusCode?: number;
    };
    err.statusCode = 413;
    throw err;
  }

  const ai = createGeminiClient();

  const fallbackSubject: SubjectKey =
    params.defaultSubject && params.defaultSubject !== 'auto' && VALID_SUBJECTS.has(params.defaultSubject)
      ? params.defaultSubject
      : 'math';
  const fallbackDifficulty: Difficulty =
    params.defaultDifficulty &&
    params.defaultDifficulty !== 'auto' &&
    VALID_DIFFICULTIES.has(params.defaultDifficulty)
      ? params.defaultDifficulty
      : 'NORMAL';

  const sourceTag = String(params.sourceTag || params.fileName || 'IMPORTED_MEDIA')
    .trim()
    .slice(0, 80);

  const subjectDirective =
    params.defaultSubject && params.defaultSubject !== 'auto'
      ? `The target subject is "${params.defaultSubject}".`
      : 'Infer the best subject from: "math", "science", "english", "thai", "social", "aptitude".';

  const difficultyDirective =
    params.defaultDifficulty && params.defaultDifficulty !== 'auto'
      ? `Default difficulty is "${params.defaultDifficulty}" unless clearly easier or harder.`
      : 'Classify difficulty accurately as one of: "BASIC", "NORMAL", "HARD", "EXPERT".';

  const prompt = [
    'You are an expert Thai Grade 4–6 -> M.1 (สอบเข้า ม.1) exam digitization assistant.',
    'Carefully read the attached exam sheet (PDF or image) and extract EVERY multiple-choice question faithfully in Thai (or English if it is an English exam).',
    subjectDirective,
    difficultyDirective,
    'Rules:',
    '1. Extract the exact question text without losing numbers, units, or formulas.',
    '2. Every question MUST have exactly 4 distinct choices (remove leading labels like "ก.", "ข.", "1.", "A." from each choice string).',
    '3. Determine correctIndex (0, 1, 2, or 3). If an answer key is visible on the sheet, follow it; otherwise solve carefully and verify before setting correctIndex.',
    '4. Provide a clear, concise Thai explanation showing how to arrive at the correct answer, plus a short helpful hint WITHOUT revealing the final answer.',
    '5. Set topic and subtopic concisely in Thai matching Thai M.1 curriculum.',
    '6. If any question relies on a complex diagram not fully readable from text alone, note that clearly in confidenceNote so a human reviewer checks it.',
    '7. Extract up to 50 questions per file. Return an empty JSON array [] if no valid multiple-choice questions exist.',
  ].join('\n');

  const mediaBlockType = mimeType === 'application/pdf' ? 'document' : 'image';
  const jsonSchema = {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        subject: {
          type: 'string',
          description: 'One of math, science, english, thai, social, aptitude',
        },
        topic: { type: 'string' },
        subtopic: { type: 'string' },
        difficulty: {
          type: 'string',
          description: 'One of BASIC, NORMAL, HARD, EXPERT',
        },
        question: { type: 'string' },
        choices: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exactly 4 answer choices without leading ก./ข./A./B. labels',
        },
        correctIndex: {
          type: 'integer',
          description: '0-based index (0, 1, 2, or 3) of the correct choice',
        },
        explanation: { type: 'string' },
        hint: { type: 'string' },
        confidenceNote: { type: 'string' },
      },
      required: ['subject', 'topic', 'difficulty', 'question', 'choices', 'correctIndex', 'explanation'],
    },
  };

  let rawText = '[]';
  let lastError: unknown = null;

  // Exponential backoff retry + fallback model chain on 503 / 429
  for (const modelName of FALLBACK_MODELS) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const interaction = await ai.interactions.create({
          model: modelName,
          input: [
            {
              type: mediaBlockType,
              mime_type: mimeType,
              data: cleanBase64,
            } as unknown as { type: 'image'; mime_type: string; data: string },
            {
              type: 'text',
              text: prompt,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: jsonSchema,
          },
          store: false,
        });
        rawText = (interaction.output_text ?? '[]').trim();
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        if (!isRetryableGeminiError(err)) {
          throw err;
        }
        const backoffMs = 600 * Math.pow(2, attempt);
        await sleepMs(backoffMs);
      }
    }
    if (!lastError) break;
  }

  if (lastError) {
    const err = new Error(
      `บริการ Gemini API ขัดข้องชั่วคราว (503/429) หลังลองใหม่และสลับโมเดลสำรองแล้ว กรุณาลองอีกครั้งภายหลัง`
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('ไม่สามารถแปลงผลลัพธ์จากระบบถอดข้อสอบเป็น JSON ได้ กรุณาลองอัปโหลดภาพที่คมชัดขึ้น');
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const drafts: ExtractedQuestionDraft[] = [];
  for (const item of parsed.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const qText = String(obj.question || '').trim();
    const rawChoices = Array.isArray(obj.choices)
      ? obj.choices.map((c) => String(c || '').trim()).filter((c) => c.length > 0)
      : [];
    if (!qText || rawChoices.length < 4) continue;

    const fourChoices: [string, string, string, string] = [
      rawChoices[0],
      rawChoices[1],
      rawChoices[2],
      rawChoices[3],
    ];
    const idxNum = Number(obj.correctIndex);
    const correctIndex: 0 | 1 | 2 | 3 =
      Number.isInteger(idxNum) && idxNum >= 0 && idxNum <= 3
        ? (idxNum as 0 | 1 | 2 | 3)
        : 0;

    const topic = String(obj.topic || 'แนวข้อสอบนำเข้า').trim().slice(0, 120) || 'แนวข้อสอบนำเข้า';
    const subtopic = String(obj.subtopic || topic).trim().slice(0, 120) || topic;
    const explanation =
      String(obj.explanation || '').trim() ||
      `คำตอบที่ถูกต้องคือตัวเลือกที่ ${correctIndex + 1}: ${fourChoices[correctIndex]}`;
    const hint = String(obj.hint || '').trim().slice(0, 240);
    const confidenceNote = String(obj.confidenceNote || '').trim().slice(0, 200);

    // STRICT POLICY: Every AI-extracted draft is ALWAYS REVIEW_REQUIRED — AI never self-approves!
    drafts.push({
      subject: normalizeSubject(obj.subject, fallbackSubject),
      topic,
      subtopic,
      difficulty: normalizeDifficulty(obj.difficulty, fallbackDifficulty),
      question: qText.slice(0, 2000),
      choices: fourChoices,
      correctIndex,
      explanation: explanation.slice(0, 2500),
      hint,
      sourceTag,
      qcStatus: 'REVIEW_REQUIRED',
      ...(confidenceNote ? { confidenceNote } : {}),
    });
  }

  return drafts;
}
