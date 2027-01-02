import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  buildEnglishStageQuestions,
  buildMathStageQuestions,
  buildScienceStageQuestions,
  computeFunLabPassMinCorrect,
  normalizeFunLabQuestionCount,
} from '../src/lib/funLabQuestionExpander.ts';
import type {
  FunLabGradeLevel,
  FunLabQuestionCount,
  FunLabSubjectKey,
} from '../src/lib/funLabQuestionExpander.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import {
  areQuestionStemsNearDuplicates,
  getAutomaticQuestionDecisions,
  getStudentQuestionExposureMap,
  recordStudentSeenQuestions,
  shuffleChoicesForDelivery,
} from './secureQuestionStore.ts';
import { sanitizeHint } from './questionBank/hintOverrides.ts';

/**
 * Server-issued Fun Lab stage sets (math / science / english foundation).
 *
 * Composition: the curated stage set (first 10) stays, and any extra
 * questions the student asked for (20/30/40/50) are filled with real
 * questions from the protected bank — same subject, stage topic keywords,
 * grade-appropriate, unseen-first — instead of number-swapped templates.
 * Templates are only the last-resort filler when the bank pool runs dry.
 *
 * The draw payload never carries correctIndex/explanation. Checking is
 * per-question on the server with the original gentle flow: a first miss
 * may retry once (no key revealed), the second answer is final and only
 * then is the key + explanation revealed. Final score is computed from
 * the recorded final answers, never from client-supplied totals.
 */

export type FunLabStageSubject = FunLabSubjectKey;

export interface FunLabStageItem {
  id: string;
  promptTh: string;
  visualCueTh: string;
  choices: string[];
  hints: [string, string, string];
  levelTag: string;
  source: 'curated' | 'bank' | 'generated';
  correctIndex: number;
  explanationTh: string;
}

export interface PublicFunLabStageQuestion {
  id: string;
  promptTh: string;
  visualCueTh: string;
  choices: string[];
  hints: [string, string, string];
  levelTag: string;
  source: 'curated' | 'bank' | 'generated';
}

interface FunLabAnswerRecord {
  attempts: number;
  /** ตัวเลือกครั้งแรกที่ผิด (ยังไม่ final ถ้า attempts === 1 และผิด) */
  firstSelectedIndex: number;
  finalSelectedIndex: number | null;
  isCorrect: boolean | null;
  answeredAt: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  subject: string;
  stage_id: string;
  grade_level: string;
  question_count: number;
  date_key: string;
  items_json: string;
  answers_json: string;
  created_at: string;
  expires_at: string;
  completed_at: string | null;
}

const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const STAGE_TOPIC_KEYWORDS: Record<FunLabStageSubject, Record<string, string[]>> = {
  math: {
    stage_1: ['บวก', 'ลบ', 'คูณ', 'หาร', 'ลำดับการคำนวณ', 'จำนวนนับ', 'โจทย์ปัญหา', 'ค่าประจำหลัก'],
    stage_2: ['เศษส่วน', 'ทศนิยม'],
    stage_3: ['ร้อยละ', 'เปอร์เซ็นต์', 'บัญญัติไตรยางศ์', 'อัตราส่วน', 'เงิน', 'เวลา', 'การวัด', 'ปริมาตร', 'ความจุ'],
    stage_4: ['แบบรูป', 'สมการ', 'พีชคณิต', 'ความสัมพันธ์', 'อนุกรม'],
    stage_5: ['เรขาคณิต', 'มุม', 'พื้นที่', 'เส้นรอบรูป', 'รูปสี่เหลี่ยม', 'วงกลม', 'สามเหลี่ยม', 'เส้นขนาน'],
  },
  science: {
    stage_1: ['พืช', 'เซลล์', 'สังเคราะห์ด้วยแสง', 'สัตว์', 'สิ่งมีชีวิต'],
    stage_2: ['ร่างกาย', 'อาหาร', 'ระบบนิเวศ', 'โซ่อาหาร', 'สิ่งแวดล้อม', 'อวัยวะ'],
    stage_3: ['สสาร', 'สถานะ', 'วัสดุ', 'ความหนาแน่น', 'การเปลี่ยนแปลงของสาร', 'แยกสาร'],
    stage_4: ['แรง', 'ไฟฟ้า', 'แสง', 'เสียง', 'แม่เหล็ก', 'การเคลื่อนที่', 'วงจร'],
    stage_5: ['โลก', 'ดาราศาสตร์', 'ดวงจันทร์', 'ระบบสุริยะ', 'อวกาศ', 'กระบวนการทางวิทยาศาสตร์', 'ลมฟ้าอากาศ'],
  },
  english: {
    stage_1: ['article', 'noun', 'plural', 'vocabulary', 'a, an, the'],
    stage_2: ['pronoun', 'subject-verb', 'verb to be', 'have', 'has'],
    stage_3: ['tense', 'present simple', 'present continuous', 'past simple', 'future', 'routine', 'can'],
    stage_4: ['preposition', 'question word', 'where', 'what', 'who', 'how'],
    stage_5: ['conversation', 'dialogue', 'greeting', 'everyday', 'signs', 'notice'],
  },
};

function coreStageId(stageId: string): string {
  const n = Number(stageId.replace('stage_', ''));
  return n >= 6 && n <= 10 ? `stage_${n - 5}` : stageId;
}

function secureShuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

interface BankRow {
  id: string;
  topic: string;
  subtopic: string | null;
  difficulty: string | null;
  grade_level: string | null;
  question_text: string;
  choices_json: string;
  correct_index: number;
  hint: string | null;
  explanation: string | null;
}

const P4_EXCLUDED_TOPIC =
  /gifted|olympiad|โอลิมปิก|แข่งขัน|สสวท|tedet|\bEP\b|hard|advanced/i;

/** ตัวเลขในตัวเลือกห่างจากคำตอบเกินสิบเท่าโดยไม่มีเหตุผลเชิงหลักค่า = ตัดง่ายเกินไปสำหรับ ป.4 */
function p4ChoicesPlausible(choices: string[], correctIndex: number): boolean {
  const vals = choices.map((c) => {
    const m = String(c).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : null;
  });
  if (vals.some((v) => v === null)) return true;
  const ans = vals[correctIndex]!;
  if (!(ans > 0)) return true;
  return vals.every((v, i) => i === correctIndex || (v! > 0 && v! / ans <= 10 && v! / ans >= 0.1));
}

function bankHints(row: BankRow, subject: FunLabStageSubject): [string, string, string] {
  const topic = (row.topic || '').trim();
  const bankHint = sanitizeHint(row.id, row.hint || '', (JSON.parse(row.choices_json) as string[])[row.correct_index] || '', subject, row.question_text).trim();
  const approach =
    subject === 'math'
      ? 'อ่านโจทย์แล้วขีดเส้นใต้ตัวเลขสำคัญกับสิ่งที่โจทย์ถามก่อนเลือกวิธีคิด'
      : subject === 'science'
        ? 'นึกถึงเหตุและผลของปรากฏการณ์ในโจทย์ แล้วตัดตัวเลือกที่ไม่เกี่ยวกับเรื่องนั้นออกก่อน'
        : 'ดูประธาน คำบอกเวลา และคำสำคัญรอบช่องว่างก่อนเลือกคำตอบ';
  return [
    topic ? `ข้อนี้อยู่ในหัวข้อ ${topic} — ${approach}` : approach,
    bankHint || 'ลองตัดตัวเลือกที่ขัดกับเงื่อนไขในโจทย์ออกทีละข้อ จะเหลือตัวเลือกที่เป็นไปได้จริงน้อยลง',
    'เทียบตัวเลือกที่เหลือกับเงื่อนไขทุกข้อในโจทย์อีกครั้ง แล้วเลือกข้อที่ตรงครบทุกเงื่อนไข',
  ];
}

function pickBankQuestions(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: FunLabStageSubject;
    stageId: string;
    gradeLevel: FunLabGradeLevel;
    needed: number;
    usedPrompts: Set<string>;
  }
): FunLabStageItem[] {
  if (params.needed <= 0) return [];
  const rows = db
    .prepare(
      `SELECT id, topic, subtopic, difficulty, grade_level, question_text, choices_json,
              correct_index, hint, explanation
       FROM protected_questions
       WHERE active = 1 AND qc_status != 'REJECTED' AND subject = ?`
    )
    .all(params.subject) as unknown as BankRow[];

  const gradeOk = (r: BankRow): boolean => {
    const grade = String(r.grade_level || 'P6').toUpperCase();
    const difficulty = String(r.difficulty || 'NORMAL').toUpperCase();
    if (params.gradeLevel === 'P4') {
      // ป.4: ข้อระดับ ป.4 เท่านั้น ระดับพื้นฐาน/ปกติ ไม่เอาชุดแข่งขัน/EP
      if (grade !== 'P4') return false;
      if (difficulty !== 'BASIC' && difficulty !== 'NORMAL') return false;
      if (P4_EXCLUDED_TOPIC.test(`${r.topic} ${r.subtopic || ''}`)) return false;
      return true;
    }
    if (params.gradeLevel === 'P5') {
      return (grade === 'P5' || grade === 'P6') && difficulty !== 'EXPERT';
    }
    return grade === 'P6' || grade === 'P5';
  };

  const decisions = getAutomaticQuestionDecisions(db);
  const valid = rows.filter((r) => {
    if (!decisions.get(r.id)?.practiceEligible) return false;
    if (!gradeOk(r)) return false;
    if (!r.question_text || params.usedPrompts.has(r.question_text.trim())) return false;
    if (typeof r.correct_index !== 'number' || r.correct_index < 0 || r.correct_index > 3) return false;
    try {
      const parsed = JSON.parse(r.choices_json) as unknown;
      if (!Array.isArray(parsed) || parsed.length !== 4) return false;
      if (params.gradeLevel === 'P4' && !p4ChoicesPlausible(parsed as string[], r.correct_index)) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  });

  const keywords = STAGE_TOPIC_KEYWORDS[params.subject][coreStageId(params.stageId)] ?? [];
  const topicMatched = valid.filter((r) => {
    const blob = `${r.topic || ''} ${r.subtopic || ''} ${r.question_text || ''}`.toLowerCase();
    return keywords.some((kw) => blob.includes(kw.toLowerCase()));
  });
  // หัวข้อตรงด่านก่อน ถ้าไม่พอค่อยขยายเป็นทั้งวิชา (ยังคุมระดับชั้นเดิม)
  const tiers = [topicMatched, valid];
  const exposure = getStudentQuestionExposureMap(db, params.userId);
  const picked: BankRow[] = [];
  const pickedIds = new Set<string>();
  for (const tier of tiers) {
    if (picked.length >= params.needed) break;
    const unseen = secureShuffle(tier.filter((r) => !exposure.has(r.id) && !pickedIds.has(r.id)));
    const seen = secureShuffle(tier.filter((r) => exposure.has(r.id) && !pickedIds.has(r.id))).sort(
      (a, b) => {
        const ea = exposure.get(a.id);
        const eb = exposure.get(b.id);
        const diff = (ea?.seenCount ?? 1) - (eb?.seenCount ?? 1);
        return diff !== 0 ? diff : (ea?.lastSeenOrder ?? 0) - (eb?.lastSeenOrder ?? 0);
      }
    );
    for (const row of [...unseen, ...seen]) {
      if (picked.length >= params.needed) break;
      if (pickedIds.has(row.id)) continue;
      if (picked.some((kept) => areQuestionStemsNearDuplicates(kept.question_text, row.question_text))) continue;
      pickedIds.add(row.id);
      picked.push(row);
    }
  }

  if (picked.length > 0) {
    recordStudentSeenQuestions(db, params.userId, picked.map((r) => r.id));
  }

  return picked.map((r) => ({
    id: `bank_${r.id}`,
    promptTh: r.question_text,
    visualCueTh:
      params.gradeLevel === 'P4'
        ? `🌱 ข้อจากคลังหลักระดับ ป.4 · ${r.topic || ''}`.trim()
        : `📚 ข้อจากคลังหลัก · ${r.topic || ''}`.trim(),
    choices: (JSON.parse(r.choices_json) as string[]).slice(0, 4),
    hints: bankHints(r, params.subject),
    levelTag: params.gradeLevel === 'P4' ? 'ป.4' : String(r.difficulty || 'NORMAL'),
    source: 'bank' as const,
    correctIndex: r.correct_index,
    explanationTh: r.explanation || '',
  }));
}

function curatedAndGenerated(
  subject: FunLabStageSubject,
  stageId: string,
  count: FunLabQuestionCount,
  seed: number,
  gradeLevel: FunLabGradeLevel
): FunLabStageItem[] {
  const built =
    subject === 'math'
      ? buildMathStageQuestions(stageId as never, count, seed, gradeLevel)
      : subject === 'science'
        ? buildScienceStageQuestions(stageId as never, count, seed, gradeLevel)
        : buildEnglishStageQuestions(stageId as never, count, seed, gradeLevel);
  return built.map((q) => ({
    id: q.id,
    promptTh: q.promptTh,
    visualCueTh: q.visualCueTh ?? '',
    choices: [...q.choices],
    hints: [q.hints[0]!, q.hints[1]!, q.hints[2]!],
    levelTag: String((q as { levelTag?: unknown }).levelTag ?? ''),
    source: 'curated' as const,
    correctIndex: q.correctIndex,
    explanationTh: q.explanationTh,
  }));
}

export interface FunLabStageDrawResult {
  sessionId: string;
  expiresAt: string;
  dateKey: string;
  gradeLevel: FunLabGradeLevel;
  passMinCorrect: number;
  questions: PublicFunLabStageQuestion[];
  composition: { curated: number; bank: number; generated: number };
}

export function createFunLabStageSession(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: FunLabStageSubject;
    stageId: string;
    count: unknown;
    gradeLevel: FunLabGradeLevel;
  }
): FunLabStageDrawResult {
  const count = normalizeFunLabQuestionCount(params.count);
  const seed = crypto.randomInt(1, 900_000_000);
  const expanded = curatedAndGenerated(params.subject, params.stageId, count, seed, params.gradeLevel);
  const base = expanded.slice(0, Math.min(10, count));
  const usedPrompts = new Set(base.map((q) => q.promptTh.trim()));
  const items: FunLabStageItem[] = [...base];

  if (count > base.length) {
    const bankItems = pickBankQuestions(db, {
      userId: params.userId,
      subject: params.subject,
      stageId: params.stageId,
      gradeLevel: params.gradeLevel,
      needed: count - base.length,
      usedPrompts,
    });
    for (const item of bankItems) {
      if (items.length >= count) break;
      if (usedPrompts.has(item.promptTh.trim())) continue;
      usedPrompts.add(item.promptTh.trim());
      items.push(item);
    }
  }
  // สำรองสุดท้ายเท่านั้น: แม่แบบ/ข้อเสริมจากตัวสร้างเดิมเมื่อคลังหัวข้อนั้นไม่พอ
  for (const item of expanded.slice(base.length)) {
    if (items.length >= count) break;
    if (usedPrompts.has(item.promptTh.trim())) continue;
    usedPrompts.add(item.promptTh.trim());
    items.push({ ...item, source: 'generated' });
  }

  for (const item of items) {
    const shuffled = shuffleChoicesForDelivery(item.choices, item.correctIndex);
    item.choices = [...shuffled.choices];
    item.correctIndex = shuffled.correctIndex;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  const id = `fls_${crypto.randomUUID()}`;
  db.prepare('DELETE FROM funlab_stage_sessions WHERE expires_at < ? AND completed_at IS NULL').run(
    now.toISOString()
  );
  db.prepare(
    `INSERT INTO funlab_stage_sessions
      (id, user_id, subject, stage_id, grade_level, question_count, date_key, items_json, answers_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)`
  ).run(
    id,
    params.userId,
    params.subject,
    params.stageId,
    params.gradeLevel,
    items.length,
    getBangkokDateKey(now),
    JSON.stringify(items),
    now.toISOString(),
    expiresAt
  );

  const composition = { curated: 0, bank: 0, generated: 0 };
  for (const item of items) composition[item.source] += 1;

  return {
    sessionId: id,
    expiresAt,
    dateKey: getBangkokDateKey(now),
    gradeLevel: params.gradeLevel,
    passMinCorrect: computeFunLabPassMinCorrect(items.length),
    composition,
    questions: items.map(({ correctIndex: _c, explanationTh: _e, ...pub }) => pub),
  };
}

type SessionLookup =
  | { ok: true; row: SessionRow; items: FunLabStageItem[]; answers: Record<string, FunLabAnswerRecord> }
  | { ok: false; status: number; error: string };

function loadSession(
  db: DatabaseSync,
  rawId: unknown,
  userId: string,
  expect: { subject: FunLabStageSubject; stageId: string }
): SessionLookup {
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  if (!id || !VALID_ID_REGEX.test(id)) {
    return { ok: false, status: 400, error: 'ไม่พบชุดข้อสอบที่เซิร์ฟเวอร์ออกให้ กรุณาเริ่มชุดใหม่' };
  }
  const row = db.prepare('SELECT * FROM funlab_stage_sessions WHERE id = ?').get(id) as
    | SessionRow
    | undefined;
  if (!row || row.user_id !== userId) {
    return { ok: false, status: 404, error: 'ไม่พบชุดข้อสอบนี้ กรุณาเริ่มชุดใหม่' };
  }
  if (row.subject !== expect.subject || row.stage_id !== expect.stageId) {
    return { ok: false, status: 400, error: 'ชุดข้อสอบนี้ไม่ตรงกับด่านที่กำลังทำ' };
  }
  if (row.expires_at <= new Date().toISOString()) {
    return { ok: false, status: 410, error: 'ชุดข้อสอบนี้หมดอายุแล้ว กรุณาเริ่มชุดใหม่' };
  }
  let items: FunLabStageItem[] = [];
  let answers: Record<string, FunLabAnswerRecord> = {};
  try {
    items = JSON.parse(row.items_json) as FunLabStageItem[];
  } catch {
    items = [];
  }
  try {
    answers = JSON.parse(row.answers_json) as Record<string, FunLabAnswerRecord>;
  } catch {
    answers = {};
  }
  return { ok: true, row, items, answers };
}

export interface FunLabStageCheckResult {
  ok: true;
  questionId: string;
  isCorrect: boolean;
  canRetry: boolean;
  final: boolean;
  correctIndex?: number;
  explanationTh?: string;
}

export function checkFunLabStageAnswer(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: FunLabStageSubject;
    stageId: string;
    sessionId: unknown;
    questionId: unknown;
    selectedIndex: unknown;
  }
): FunLabStageCheckResult | { ok: false; status: number; error: string } {
  const questionId = typeof params.questionId === 'string' ? params.questionId.trim() : '';
  const selectedIndex = Number(params.selectedIndex);
  if (!questionId || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    return { ok: false, status: 400, error: 'คำตอบไม่ถูกต้อง' };
  }
  const session = loadSession(db, params.sessionId, params.userId, {
    subject: params.subject,
    stageId: params.stageId,
  });
  if (!session.ok) return session;
  if (session.row.completed_at) {
    return { ok: false, status: 409, error: 'ชุดข้อสอบนี้ส่งผลไปแล้ว' };
  }
  const item = session.items.find((q) => q.id === questionId);
  if (!item) {
    return { ok: false, status: 400, error: 'ข้อนี้ไม่ได้อยู่ในชุดที่เซิร์ฟเวอร์ออกให้' };
  }
  const existing = session.answers[questionId];
  if (existing && existing.finalSelectedIndex !== null) {
    return {
      ok: true,
      questionId,
      isCorrect: Boolean(existing.isCorrect),
      canRetry: false,
      final: true,
      correctIndex: item.correctIndex,
      explanationTh: item.explanationTh,
    };
  }
  const isCorrect = selectedIndex === item.correctIndex;
  const attempts = (existing?.attempts ?? 0) + 1;
  // ผิดครั้งแรก: ยังไม่เฉลย ให้ลองใหม่ 1 ครั้งตาม UX เดิม
  if (!isCorrect && attempts === 1) {
    session.answers[questionId] = {
      attempts,
      firstSelectedIndex: selectedIndex,
      finalSelectedIndex: null,
      isCorrect: null,
      answeredAt: new Date().toISOString(),
    };
    db.prepare('UPDATE funlab_stage_sessions SET answers_json = ? WHERE id = ?').run(
      JSON.stringify(session.answers),
      session.row.id
    );
    return { ok: true, questionId, isCorrect: false, canRetry: true, final: false };
  }
  session.answers[questionId] = {
    attempts,
    firstSelectedIndex: existing?.firstSelectedIndex ?? selectedIndex,
    finalSelectedIndex: selectedIndex,
    // Learning retry may reveal the method, but score stays on first answer.
    isCorrect: existing ? existing.firstSelectedIndex === item.correctIndex : isCorrect,
    answeredAt: new Date().toISOString(),
  };
  db.prepare('UPDATE funlab_stage_sessions SET answers_json = ? WHERE id = ?').run(
    JSON.stringify(session.answers),
    session.row.id
  );
  return {
    ok: true,
    questionId,
    isCorrect,
    canRetry: false,
    final: true,
    correctIndex: item.correctIndex,
    explanationTh: item.explanationTh,
  };
}

export interface FunLabStageScore {
  correctCount: number;
  totalQuestions: number;
  passMinCorrect: number;
  passed: boolean;
  questionResults: Record<string, boolean>;
  gradeLevel: FunLabGradeLevel;
  dateKey: string;
}

/** คะแนนจากคำตอบแรกที่บันทึกไว้ฝั่งเซิร์ฟเวอร์ การลองแก้เพื่อเรียนรู้ไม่เพิ่มคะแนน */
export function scoreFunLabStageSession(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: FunLabStageSubject;
    stageId: string;
    sessionId: unknown;
  }
): { ok: true; score: FunLabStageScore } | { ok: false; status: number; error: string } {
  const session = loadSession(db, params.sessionId, params.userId, {
    subject: params.subject,
    stageId: params.stageId,
  });
  if (!session.ok) return session;
  const questionResults: Record<string, boolean> = {};
  let correctCount = 0;
  for (const item of session.items) {
    const rec = session.answers[item.id];
    const ok = rec?.firstSelectedIndex !== null && rec?.firstSelectedIndex !== undefined
      ? rec.firstSelectedIndex === item.correctIndex
      : false;
    questionResults[item.id] = ok;
    if (ok) correctCount += 1;
  }
  const totalQuestions = session.items.length;
  const passMinCorrect = computeFunLabPassMinCorrect(totalQuestions);
  db.prepare(
    'UPDATE funlab_stage_sessions SET completed_at = ? WHERE id = ? AND completed_at IS NULL'
  ).run(new Date().toISOString(), session.row.id);
  return {
    ok: true,
    score: {
      correctCount,
      totalQuestions,
      passMinCorrect,
      passed: correctCount >= passMinCorrect,
      questionResults,
      gradeLevel: session.row.grade_level as FunLabGradeLevel,
      dateKey: session.row.date_key,
    },
  };
}
