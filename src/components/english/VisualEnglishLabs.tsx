import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lightbulb,
  Puzzle,
  RotateCcw,
  Search,
  Undo2,
} from 'lucide-react';
import type { EnglishVisualLabId } from '../../lib/englishFunLabTypes';
import { createSeededRng, rngInt, rngPick, shuffleWithRng, visualLabStatusLabel } from '../../lib/visualLabDaily';
import {
  playCorrectChime as playCorrectAnswer,
  playVictoryFanfare,
  playWrongBuzz as playWrongAnswer,
} from '../../lib/gameSoundFx';

export interface VisualLabCheckOutcome {
  isCorrect: boolean;
  firstCorrect: boolean;
  cleared: boolean;
  detail?: Record<string, unknown>;
  state?: Record<string, unknown>;
  explanationTh?: string;
}

export interface VisualLabInitialAnswer {
  firstCorrect: boolean;
  attempts: number;
  cleared: boolean;
  state?: Record<string, unknown>;
}

interface VisualEnglishLabProps {
  alreadyPassed: boolean;
  todayPassed?: boolean;
  dailySeed?: string;
  saving: boolean;
  missionCount?: number;
  serverMissions?: Array<Record<string, unknown> & { id: number }>;
  initialAnswers?: Record<string, VisualLabInitialAnswer>;
  onCheckMission?: (missionId: number, answer: unknown) => Promise<VisualLabCheckOutcome>;
  onCompleteLab: (labId: EnglishVisualLabId, challengesCleared: number) => Promise<void>;
}

function initialClearedIds(
  missions: Array<{ id: number }>,
  initialAnswers?: Record<string, VisualLabInitialAnswer>
): number[] {
  return missions.filter((m) => initialAnswers?.[String(m.id)]?.cleared).map((m) => m.id);
}

function firstUnclearedIndex(
  missions: Array<{ id: number }>,
  initialAnswers?: Record<string, VisualLabInitialAnswer>
): number {
  const idx = missions.findIndex((m) => !initialAnswers?.[String(m.id)]?.cleared);
  return idx >= 0 ? idx : 0;
}

/* ============================================================================
 * LAB 1: SENTENCE BUILDER LAB (เครื่องประกอบประโยค S + V + O + Time)
 * ============================================================================ */

interface SentenceChallenge {
  id: number;
  titleTh: string;
  thaiMeaning: string;
  patternHint: string;
  slotLabels: string[];
  correctTokens?: string[];
  bankTokens: string[];
  explanationTh?: string;
}

const BASE_SENTENCE_CHALLENGES: SentenceChallenge[] = [
  {
    id: 1,
    titleTh: 'ภารกิจ 1/3 · ประโยคบอกเล่ากิจวัตร (Present Simple)',
    thaiMeaning: 'เธอเล่นเทนนิสทุกวันอาทิตย์',
    patternHint: 'โครงสร้างกิจวัตร: ประธาน + กริยา (ประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้าย) + กรรม + คำบอกเวลา — ลองจับคู่บล็อกแต่ละใบกับหน้าที่ของมันก่อนวาง',
    slotLabels: ['ประธาน (S)', 'กริยา (V)', 'กรรม (O)', 'คำบอกเวลา (Time)'],
    correctTokens: ['She', 'plays', 'tennis', 'every Sunday'],
    bankTokens: ['tennis', 'every Sunday', 'She', 'plays'],
    explanationTh: 'ประธาน She (เอกพจน์) + กริยา plays (เติม s) + กรรม tennis + คำบอกเวลา every Sunday วางท้ายประโยคเสมอ',
  },
  {
    id: 2,
    titleTh: 'ภารกิจ 2/3 · เหตุการณ์กำลังเกิดขึ้นตอนนี้ (Present Continuous)',
    thaiMeaning: 'พวกเขากำลังเรียนภาษาอังกฤษอยู่ในตอนนี้',
    patternHint: 'โครงสร้างเหตุการณ์กำลังเกิด: ประธาน + กริยา be ให้ตรงจำนวนประธาน + กริยาเติม ing + กรรม + คำบอกเวลา — บล็อกใบไหนทำหน้าที่อะไร?',
    slotLabels: ['ประธาน (S)', 'Verb to be', 'กริยา V-ing', 'กรรม (O)', 'เวลา (Time)'],
    correctTokens: ['They', 'are', 'studying', 'English', 'now'],
    bankTokens: ['studying', 'now', 'They', 'English', 'are'],
    explanationTh: 'Present Continuous เรียงเป็น They + are + studying + English + now',
  },
  {
    id: 3,
    titleTh: 'ภารกิจ 3/3 · ประโยคคำถามอดีต (Past Simple Question)',
    thaiMeaning: 'คุณได้ไปเที่ยวสวนสัตว์เมื่อวานนี้ไหม?',
    patternHint: 'โครงสร้างคำถามอดีต: กริยาช่วยอดีต + ประธาน + กริยาช่อง 1 รูปเดิม + สถานที่ + คำบอกเวลา — เมื่อกริยาช่วยบอกอดีตไปแล้ว กริยาแท้ต้องผันซ้ำหรือไม่?',
    slotLabels: ['กริยาช่วยอดีต', 'ประธาน (S)', 'กริยาช่อง 1 (V1)', 'สถานที่', 'เวลา (Time)'],
    correctTokens: ['Did', 'you', 'visit', 'the zoo', 'yesterday?'],
    bankTokens: ['the zoo', 'visit', 'Did', 'yesterday?', 'you'],
    explanationTh: 'ประโยคคำถามอดีตขึ้นต้นด้วย Did + ประธาน + กริยาช่อง 1 (visit ไม่เติม ed) + ส่วนขยาย',
  },
];


function normalizeMissionCount(raw?: number): number {
  return [10, 20, 30, 40, 50].includes(Number(raw)) ? Number(raw) : 10;
}
function rotateTokens(tokens: string[], seed: number): string[] {
  const k = ((seed % tokens.length) + tokens.length) % tokens.length;
  const rotated = [...tokens.slice(k), ...tokens.slice(0, k)];
  return rotated.every((t, i) => t === tokens[i]) && tokens.length > 1
    ? [...tokens.slice(1), tokens[0]]
    : rotated;
}
const SENTENCE_SUBJECTS = [
  { en: 'She', th: 'เธอ', third: true, be: 'is' },
  { en: 'He', th: 'เขา', third: true, be: 'is' },
  { en: 'They', th: 'พวกเขา', third: false, be: 'are' },
  { en: 'We', th: 'พวกเรา', third: false, be: 'are' },
  { en: 'My sister', th: 'พี่สาวของฉัน', third: true, be: 'is' },
  { en: 'The boys', th: 'เด็กผู้ชายเหล่านั้น', third: false, be: 'are' },
  { en: 'My brother', th: 'น้องชายของฉัน', third: true, be: 'is' },
  { en: 'The girls', th: 'เด็กผู้หญิงเหล่านั้น', third: false, be: 'are' },
  { en: 'Namo', th: 'นะโม', third: true, be: 'is' },
  { en: 'My friends', th: 'เพื่อน ๆ ของฉัน', third: false, be: 'are' },
];
const SENTENCE_VERBS = [
  { base: 'play', third: 'plays', ing: 'playing', past: 'played', th: 'เล่น', object: 'football', objectTh: 'ฟุตบอล' },
  { base: 'read', third: 'reads', ing: 'reading', past: 'read', th: 'อ่าน', object: 'a story book', objectTh: 'หนังสือเรื่องเล่า' },
  { base: 'study', third: 'studies', ing: 'studying', past: 'studied', th: 'เรียน', object: 'English', objectTh: 'ภาษาอังกฤษ' },
  { base: 'watch', third: 'watches', ing: 'watching', past: 'watched', th: 'ดู', object: 'a cartoon', objectTh: 'การ์ตูน' },
  { base: 'draw', third: 'draws', ing: 'drawing', past: 'drew', th: 'วาด', object: 'a picture', objectTh: 'รูปภาพ' },
  { base: 'visit', third: 'visits', ing: 'visiting', past: 'visited', th: 'ไปเที่ยว', object: 'the zoo', objectTh: 'สวนสัตว์' },
  { base: 'cook', third: 'cooks', ing: 'cooking', past: 'cooked', th: 'ทำอาหาร', object: 'fried rice', objectTh: 'ข้าวผัด' },
  { base: 'practice', third: 'practices', ing: 'practicing', past: 'practiced', th: 'ฝึก', object: 'the piano', objectTh: 'เปียโน' },
  { base: 'clean', third: 'cleans', ing: 'cleaning', past: 'cleaned', th: 'ทำความสะอาด', object: 'the classroom', objectTh: 'ห้องเรียน' },
  { base: 'help', third: 'helps', ing: 'helping', past: 'helped', th: 'ช่วย', object: 'the teacher', objectTh: 'คุณครู' },
  { base: 'water', third: 'waters', ing: 'watering', past: 'watered', th: 'รดน้ำ', object: 'the flowers', objectTh: 'ดอกไม้' },
  { base: 'build', third: 'builds', ing: 'building', past: 'built', th: 'สร้าง', object: 'a sand castle', objectTh: 'ปราสาททราย' },
];
const SENTENCE_TIMES = [
  { en: 'every day', th: 'ทุกวัน' },
  { en: 'every Sunday', th: 'ทุกวันอาทิตย์' },
  { en: 'after school', th: 'หลังเลิกเรียน' },
  { en: 'every morning', th: 'ทุกเช้า' },
];
export function buildSentenceChallenges(count: number, dailySeed = ''): SentenceChallenge[] {
  const rng = createSeededRng(`${dailySeed}|sentence|${count}`);
  const out: SentenceChallenge[] = BASE_SENTENCE_CHALLENGES.map((c) => ({ ...c }));
  const seen = new Set(out.map((c) => (c.correctTokens ?? []).join(' ')));
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const subj = rngPick(rng, SENTENCE_SUBJECTS);
    const verb = rngPick(rng, SENTENCE_VERBS);
    const time = rngPick(rng, SENTENCE_TIMES);
    const pattern = rngInt(rng, 0, 3);
    let tokens: string[];
    let thaiMeaning: string;
    let patternHint: string;
    let slotLabels: string[];
    let explanationTh: string;
    if (pattern === 0) {
      tokens = [subj.en, subj.third ? verb.third : verb.base, verb.object, time.en];
      thaiMeaning = `${subj.th}${verb.th}${verb.objectTh}${time.th}`;
      patternHint = 'โครงสร้างกิจวัตร: ประธาน + กริยา (ประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้าย) + กรรม + คำบอกเวลา';
      slotLabels = ['ประธาน (S)', 'กริยา (V)', 'กรรม (O)', 'คำบอกเวลา (Time)'];
      explanationTh = `กิจวัตรใช้ Present Simple ประธาน${subj.third ? 'เอกพจน์บุรุษที่สาม กริยาต้องเติม s/es' : 'พหูพจน์ กริยาใช้รูปเดิม'}`;
    } else if (pattern === 1) {
      tokens = [subj.en, subj.be, verb.ing, verb.object, 'now'];
      thaiMeaning = `${subj.th}กำลัง${verb.th}${verb.objectTh}อยู่ในตอนนี้`;
      patternHint = 'โครงสร้างเหตุการณ์กำลังเกิด: ประธาน + กริยา be ให้ตรงจำนวนประธาน + กริยาเติม ing + กรรม + คำบอกเวลา';
      slotLabels = ['ประธาน (S)', 'Verb to be', 'กริยา V-ing', 'กรรม (O)', 'เวลา (Time)'];
      explanationTh = `เหตุการณ์กำลังเกิดใช้ Present Continuous คือ be + กริยาเติม ing`;
    } else if (pattern === 2) {
      tokens = ['Did', subj.en === 'They' || subj.en === 'We' ? subj.en.toLowerCase() : 'you', verb.base, verb.object, 'yesterday?'];
      thaiMeaning = `${tokens[1] === 'you' ? 'คุณ' : subj.th}ได้${verb.th}${verb.objectTh}เมื่อวานนี้ไหม?`;
      patternHint = 'โครงสร้างคำถามอดีต: กริยาช่วยอดีต + ประธาน + กริยาช่อง 1 รูปเดิม + กรรม + คำบอกเวลา';
      slotLabels = ['กริยาช่วยอดีต', 'ประธาน (S)', 'กริยาช่อง 1 (V1)', 'กรรม (O)', 'เวลา (Time)'];
      explanationTh = 'คำถามอดีตขึ้นต้นด้วย Did แล้วกริยาแท้ใช้ช่อง 1 รูปเดิม ไม่ผันซ้ำ';
    } else {
      tokens = [subj.en, 'will', verb.base, verb.object, 'tomorrow'];
      thaiMeaning = `${subj.th}จะ${verb.th}${verb.objectTh}พรุ่งนี้`;
      patternHint = 'โครงสร้างอนาคต: ประธาน + กริยาช่วยบอกอนาคต + กริยารูปเดิม + กรรม + คำบอกเวลา';
      slotLabels = ['ประธาน (S)', 'กริยาช่วยอนาคต', 'กริยารูปเดิม (V1)', 'กรรม (O)', 'เวลา (Time)'];
      explanationTh = 'อนาคตใช้ will + กริยารูปเดิมเสมอ ไม่ว่าประธานจะเป็นใคร';
    }
    const key = tokens.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      thaiMeaning,
      patternHint,
      slotLabels,
      correctTokens: tokens,
      bankTokens: (() => { const b = shuffleWithRng(rng, tokens); return b.every((t, idx) => t === tokens[idx]) ? rotateTokens(b, 1) : b; })(),
      explanationTh,
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((c, idx) => ({
    ...c,
    id: idx + 1,
    titleTh: `ภารกิจ ${idx + 1}/${count} · ประกอบประโยคให้ตรงความหมาย`,
  }));
}
const TENSE_VERBS = [
  { base: 'drink', past: 'drank', ing: 'drinking', object: 'milk' },
  { base: 'buy', past: 'bought', ing: 'buying', object: 'a cake' },
  { base: 'start', past: 'started', ing: 'starting', object: 'a project' },
  { base: 'read', past: 'read', ing: 'reading', object: 'a book' },
  { base: 'play', past: 'played', ing: 'playing', object: 'football' },
  { base: 'write', past: 'wrote', ing: 'writing', object: 'a letter' },
  { base: 'visit', past: 'visited', ing: 'visiting', object: 'grandma' },
  { base: 'draw', past: 'drew', ing: 'drawing', object: 'a picture' },
  { base: 'cook', past: 'cooked', ing: 'cooking', object: 'dinner' },
  { base: 'study', past: 'studied', ing: 'studying', object: 'science' },
];
const TENSE_SUBJECTS = [
  { en: 'Ben', be: 'is', third: true },
  { en: 'Mali', be: 'is', third: true },
  { en: 'They', be: 'are', third: false },
  { en: 'We', be: 'are', third: false },
  { en: 'The cat', be: 'is', third: true },
  { en: 'My friends', be: 'are', third: false },
];
export function buildTenseChallenges(count: number, dailySeed = ''): TenseChallenge[] {
  const rng = createSeededRng(`${dailySeed}|tense|${count}`);
  const out: TenseChallenge[] = BASE_TENSE_CHALLENGES.map((c) => ({ ...c }));
  const seen = new Set(out.map((c) => `${c.sentenceBefore}|${c.sentenceAfter}|${c.keyword}`));
  const markers = [
    { zone: 'past' as const, word: 'Yesterday', place: 'before' },
    { zone: 'past' as const, word: 'last night', place: 'after' },
    { zone: 'now' as const, word: 'right now', place: 'after' },
    { zone: 'now' as const, word: 'Look!', place: 'before' },
    { zone: 'future' as const, word: 'Tomorrow', place: 'before' },
    { zone: 'future' as const, word: 'next week', place: 'after' },
  ];
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const subj = rngPick(rng, TENSE_SUBJECTS);
    const verb = rngPick(rng, TENSE_VERBS);
    const marker = rngPick(rng, markers);
    const correctForm = marker.zone === 'past' ? verb.past : marker.zone === 'now' ? `${subj.be} ${verb.ing}` : `will ${verb.base}`;
    const forms = [verb.past, `${subj.be} ${verb.ing}`, `will ${verb.base}`];
    const order = shuffleWithRng(rng, forms) as [string, string, string];
    const sentenceBefore = marker.place === 'before' ? `${marker.word}, ${subj.en}` : subj.en;
    const sentenceAfter = marker.place === 'after' ? `${verb.object} ${marker.word}.` : `${verb.object}.`;
    const key = `${sentenceBefore}|${sentenceAfter}|${marker.word}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      sentenceBefore,
      sentenceAfter,
      keyword: marker.word,
      correctZone: marker.zone,
      verbOptions: order,
      correctVerbIndex: order.indexOf(correctForm),
      hintTh: 'สังเกตคำบอกเวลาในประโยคก่อนว่าเหตุการณ์จบแล้ว กำลังเกิด หรือยังไม่เกิด แล้วเลื่อนเข็มเวลาและเลือกรูปกริยาให้เข้าคู่กัน',
      explanationTh: `คำบอกเวลา "${marker.word}" บอกช่วงเวลา${marker.zone === 'past' ? 'อดีต' : marker.zone === 'now' ? 'ปัจจุบันที่กำลังเกิด' : 'อนาคต'} จึงใช้รูปกริยา "${correctForm}"`,
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((c, idx) => ({
    ...c,
    id: idx + 1,
    titleTh: `ภารกิจ ${idx + 1}/${count} · เลื่อนเข็มเวลาให้ตรงคำบอกเวลา`,
  }));
}
export function buildContextChallenges(count: number, dailySeed = ''): ContextChallenge[] {
  const rng = createSeededRng(`${dailySeed}|context|${count}`);
  const out: ContextChallenge[] = BASE_CONTEXT_CHALLENGES.map((c) => ({ ...c }));
  const seen = new Set(out.map((c) => c.dialogueLines.join('|')));
  const times = ['7:00 a.m.', '8:30 a.m.', '12:00 p.m.', '3:45 p.m.', '6:15 p.m.', '9:00 a.m.', '10:20 a.m.', '1:30 p.m.', '4:00 p.m.', '5:50 p.m.'];
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const months = ['January', 'March', 'May', 'August', 'October', 'December', 'February', 'April', 'June', 'September'];
  const nouns = [
    { word: 'umbrella', vowel: true }, { word: 'apple', vowel: true }, { word: 'egg', vowel: true },
    { word: 'book', vowel: false }, { word: 'pencil', vowel: false }, { word: 'dog', vowel: false },
    { word: 'orange', vowel: true }, { word: 'elephant', vowel: true }, { word: 'cat', vowel: false }, { word: 'ruler', vowel: false },
  ];
  const push = (c: Omit<ContextChallenge, 'id' | 'titleTh'>) => {
    const key = c.dialogueLines.join('|');
    if (seen.has(key) || out.length >= count) return;
    seen.add(key);
    const shuffledOptions = shuffleWithRng(rng, c.options.map((o, idx) => ({ ...o, wasCorrect: idx === (c.correctIdx ?? -1) })));
    out.push({
      ...c,
      options: shuffledOptions.map(({ wasCorrect: _wasCorrect, ...o }) => o),
      correctIdx: shuffledOptions.findIndex((o) => o.wasCorrect),
      id: out.length + 1,
      titleTh: '',
    });
  };
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const kind = rngInt(rng, 0, 5);
    const round = rngInt(rng, 0, 59);
    if (kind === 0) {
      const t = times[round % times.length];
      push({
        sceneLabelTh: 'สถานที่: ป้ายประกาศโรงเรียน',
        dialogueLines: [`NOTICE: The school gate opens ___ ${t} every day.`, 'Please arrive on time.'],
        cluePhrase: `${t} (เวลาบอกนาฬิกาที่แน่นอน)`,
        clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่าง: เป็นเวลาแบบนาฬิกาเป๊ะ ๆ ชื่อวัน หรือชื่อเดือน? บุพบทแต่ละคำใช้กับกลุ่มเวลาต่างกัน',
        options: [
          { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' }, { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
          { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'under', glossTh: 'ข้างใต้' },
        ],
        correctIdx: 0,
        explanationTh: `${t} เป็นเวลาบอกนาฬิกาที่เจาะจง จึงใช้ "at ${t}"`,
      });
    } else if (kind === 1) {
      const d = days[round % days.length];
      push({
        sceneLabelTh: 'สถานที่: ตารางเรียนหน้าห้อง',
        dialogueLines: [`We have science class ___ ${d}.`, 'Bring your science book.'],
        cluePhrase: `${d} (ชื่อวัน)`,
        clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่างว่าเป็นชื่อวัน เวลานาฬิกา หรือชื่อเดือน แล้วเลือกบุพบทของกลุ่มนั้น',
        options: [
          { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
          { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' }, { word: 'behind', glossTh: 'ข้างหลัง' },
        ],
        correctIdx: 1,
        explanationTh: `ชื่อวันใช้บุพบท "on ${d}"`,
      });
    } else if (kind === 2) {
      const m = months[round % months.length];
      push({
        sceneLabelTh: 'สถานที่: ปฏิทินโรงเรียน',
        dialogueLines: [`The school fair is ___ ${m}.`, 'Everyone is excited.'],
        cluePhrase: `${m} (ชื่อเดือน)`,
        clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่างว่าเป็นชื่อเดือน ชื่อวัน หรือเวลานาฬิกา แล้วเลือกบุพบทของกลุ่มนั้น',
        options: [
          { word: 'on', glossTh: 'ใช้กับวัน / วันที่' }, { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' },
          { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'above', glossTh: 'เหนือ' },
        ],
        correctIdx: 2,
        explanationTh: `ชื่อเดือนใช้บุพบท "in ${m}"`,
      });
    } else if (kind === 3) {
      const n = nouns[round % nouns.length];
      push({
        sceneLabelTh: 'สถานที่: ร้านค้าใกล้โรงเรียน',
        dialogueLines: [`I bought ___ ${n.word} at the shop.`, 'It was not expensive.'],
        cluePhrase: `${n.word} (คำนามเอกพจน์นับได้)`,
        clueMeaningTh: 'ฟังเสียงแรกของคำนามหลังช่องว่างว่าเป็นเสียงสระหรือพยัญชนะ แล้วเลือกคำนำหน้านามให้เข้ากับเสียงนั้น',
        options: [
          { word: 'a', glossTh: 'ใช้นำหน้าคำนามเอกพจน์เสียงพยัญชนะ' },
          { word: 'an', glossTh: 'ใช้นำหน้าคำนามเอกพจน์เสียงสระ' },
          { word: 'many', glossTh: 'หลาย (ใช้กับพหูพจน์)' },
          { word: 'some', glossTh: 'บ้าง (ใช้กับพหูพจน์/นับไม่ได้)' },
        ],
        correctIdx: n.vowel ? 1 : 0,
        explanationTh: `${n.word} ขึ้นต้นด้วยเสียง${n.vowel ? 'สระ จึงใช้ "an"' : 'พยัญชนะ จึงใช้ "a"'}`,
      });
    } else if (kind === 4) {
      const places = ['the library', 'the classroom', 'the hospital', 'the museum', 'the exam room', 'the temple', 'the cinema', 'the train', 'the meeting room', 'the nursery'];
      const p = places[round % places.length];
      push({
        sceneLabelTh: `สถานที่: ${p}`,
        dialogueLines: [`Please be quiet. You ___ make noise in ${p}.`, 'Other people are working.'],
        cluePhrase: 'Please be quiet (กรุณาเงียบ)',
        clueMeaningTh: 'ดูน้ำเสียงของประโยคแรกว่าเป็นคำขอร้องให้ทำ หรือห้ามทำ แล้วเลือกกริยาช่วยที่บอกข้อห้าม',
        options: [
          { word: 'must', glossTh: 'ต้อง (บังคับให้ทำ)' }, { word: 'can', glossTh: 'สามารถ' },
          { word: "mustn't", glossTh: 'ห้าม (บังคับไม่ให้ทำ)' }, { word: 'will', glossTh: 'จะ (อนาคต)' },
        ],
        correctIdx: 2,
        explanationTh: `ขอให้เงียบแปลว่าห้ามส่งเสียง จึงใช้ "mustn't"`,
      });
    } else {
      const pairs = [
        ['an elephant', 'a mouse', 'big'], ['a giraffe', 'a dog', 'tall'],
        ['a plane', 'a bicycle', 'fast'], ['a whale', 'a fish', 'big'],
        ['a mountain', 'a hill', 'high'], ['a truck', 'a car', 'heavy'],
        ['a cheetah', 'a turtle', 'fast'], ['a bear', 'a rabbit', 'strong'], ['a river', 'a stream', 'long'], ['a building', 'a house', 'tall'],
      ] as const;
      const [a, b, adj] = pairs[round % pairs.length];
      const comparative = adj === 'big' ? 'bigger' : adj === 'heavy' ? 'heavier' : `${adj}er`;
      const superlative = adj === 'big' ? 'biggest' : adj === 'heavy' ? 'heaviest' : `${adj}est`;
      push({
        sceneLabelTh: 'สถานที่: ห้องเรียนวิทยาศาสตร์',
        dialogueLines: [`${a[0].toUpperCase()}${a.slice(1)} is ___ than ${b}.`, 'Look at the picture.'],
        cluePhrase: `than (คำบอกการเปรียบเทียบ)`,
        clueMeaningTh: 'เห็นคำว่า than หลังช่องว่าง แปลว่าเป็นการเปรียบเทียบสองสิ่ง รูปคำคุณศัพท์ต้องเปลี่ยนอย่างไร?',
        options: [
          { word: adj, glossTh: 'รูปปกติ ไม่เปรียบเทียบ' },
          { word: comparative, glossTh: 'รูปเปรียบเทียบขั้นกว่า' },
          { word: superlative, glossTh: 'รูปเปรียบเทียบขั้นสุด' },
          { word: `most ${adj}`, glossTh: 'รูปขั้นสุดของคำยาว' },
        ],
        correctIdx: 1,
        explanationTh: `เปรียบเทียบสองสิ่งและมี than ตามหลัง ใช้ขั้นกว่า "${comparative} than"`,
      });
    }
  }
  return shuffleWithRng(rng, out).slice(0, count).map((c, idx) => ({
    ...c,
    id: idx + 1,
    titleTh: `ภารกิจ ${idx + 1}/${count} · เดาความหมายจากบริบท`,
  }));
}

export const SentenceBuilderLab: React.FC<VisualEnglishLabProps> = ({
  alreadyPassed,
  todayPassed,
  dailySeed,
  saving,
  missionCount,
  serverMissions,
  initialAnswers,
  onCheckMission,
  onCompleteLab,
}) => {
  const SENTENCE_CHALLENGES = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as SentenceChallenge[])
        : buildSentenceChallenges(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [challengeIdx, setChallengeIdx] = useState(() =>
    firstUnclearedIndex(SENTENCE_CHALLENGES, initialAnswers)
  );
  const [selectedBankIndices, setSelectedBankIndices] = useState<number[]>([]);
  const [clearedSet, setClearedSet] = useState<Set<number>>(
    () => new Set(initialClearedIds(SENTENCE_CHALLENGES, initialAnswers))
  );
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ch = SENTENCE_CHALLENGES[challengeIdx];
  const assembledTokens = selectedBankIndices.map((idx) => ch.bankTokens[idx]);
  const allCleared = clearedSet.size >= SENTENCE_CHALLENGES.length;

  const switchChallenge = (nextIdx: number) => {
    setChallengeIdx(nextIdx);
    setSelectedBankIndices([]);
    setFeedback(null);
  };

  const handlePickToken = (bankIdx: number) => {
    if (selectedBankIndices.includes(bankIdx)) return;
    setSelectedBankIndices((prev) => [...prev, bankIdx]);
    setFeedback(null);
  };

  const handleRemoveSlot = (slotPos: number) => {
    setSelectedBankIndices((prev) => prev.filter((_, idx) => idx !== slotPos));
    setFeedback(null);
  };

  const handleCheck = async () => {
    const slotCount = ch.slotLabels.length;
    if (assembledTokens.length !== slotCount) {
      playWrongAnswer();
      setFeedback({
        kind: 'error',
        text: `กรุณาวางบล็อกคำศัพท์ให้ครบทั้ง ${slotCount} ช่องก่อนตรวจคำตอบครับ`,
      });
      return;
    }

    let isExact: boolean;
    let explanationTh = ch.explanationTh ?? '';
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(ch.id, { tokens: assembledTokens });
        isExact = result.cleared;
        explanationTh = result.explanationTh ?? explanationTh;
      } catch (err) {
        playWrongAnswer();
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
        return;
      } finally {
        setChecking(false);
      }
    } else {
      isExact = (ch.correctTokens ?? []).every((tok, idx) => assembledTokens[idx] === tok);
    }
    if (!isExact) {
      playWrongAnswer();
      setFeedback({
        kind: 'error',
        text: `ลำดับยังไม่ตรงนิดเดียวครับ ลองดูคำใบ้โครงสร้าง: ${ch.patternHint}`,
      });
      return;
    }

    const nextCleared = new Set(clearedSet);
    nextCleared.add(ch.id);
    setClearedSet(nextCleared);

    if (nextCleared.size >= SENTENCE_CHALLENGES.length) {
      playVictoryFanfare();
      setFeedback({
        kind: 'success',
        text: `ถูกต้อง! "${assembledTokens.join(' ')}" — ${explanationTh}`,
      });
      await onCompleteLab('sentence_builder', nextCleared.size);
    } else {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `เก่งมาก! "${assembledTokens.join(' ')}" — ${explanationTh}`,
      });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <Puzzle className="h-4 w-4" />
            ห้องทดลองที่ 1 · เครื่องประกอบประโยค (Sentence Builder)
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">{ch.titleTh}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 max-w-full max-h-32 overflow-y-auto">
          {SENTENCE_CHALLENGES.map((item, idx) => {
            const done = clearedSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchChallenge(idx)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  idx === challengeIdx
                    ? 'bg-[#0F4C81] text-white'
                    : done
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                ภารกิจ {item.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Two-zone Educational Sandbox */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Interactive Sentence Rail */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div>
            <div className="text-xs font-semibold text-slate-500">ความหมายภาษาไทยที่ต้องการประกอบ:</div>
            <div className="mt-1 text-lg font-bold text-slate-900">“{ch.thaiMeaning}”</div>
          </div>

          {/* Visual Grammar Slots */}
          <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            {ch.slotLabels.map((slotLabel, idx) => {
              const token = assembledTokens[idx];
              return (
                <button
                  key={slotLabel}
                  type="button"
                  onClick={() => token && handleRemoveSlot(idx)}
                  disabled={!token}
                  className={`flex min-h-[76px] flex-col items-center justify-center rounded-xl border-2 px-3 py-2.5 text-center transition-all ${
                    token
                      ? 'border-[#0F4C81] bg-white text-slate-900 hover:bg-sky-50'
                      : 'border-dashed border-slate-300 bg-slate-100/80 text-slate-400'
                  }`}
                >
                  <span className="text-[10px] font-semibold text-slate-500">{slotLabel}</span>
                  <span className="mt-1 text-sm font-bold text-[#0F4C81]">
                    {token || 'ว่าง'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Live Assembled Preview */}
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500">ประโยคที่ประกอบได้ตอนนี้:</div>
            <div className="mt-1 min-h-[28px] font-mono text-base font-bold text-slate-900">
              {assembledTokens.length > 0 ? assembledTokens.join(' ') : 'กดเลือกบล็อกคำศัพท์ด้านล่างเพื่อเรียงประโยค...'}
            </div>
          </div>

          {/* Word Bank Tiles */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600">คลังคำศัพท์ (กดทีละคำเพื่อวางลงช่อง):</div>
            <div className="flex flex-wrap gap-2">
              {ch.bankTokens.map((tok, idx) => {
                const used = selectedBankIndices.includes(idx);
                return (
                  <button
                    key={`${tok}_${idx}`}
                    type="button"
                    disabled={used}
                    onClick={() => handlePickToken(idx)}
                    className={`min-h-[42px] rounded-xl border px-4 py-2 text-sm font-bold transition-all whitespace-nowrap ${
                      used
                        ? 'border-slate-200 bg-slate-100 text-slate-400 line-through'
                        : 'border-indigo-200 bg-white text-slate-900 hover:border-[#0F4C81] hover:bg-sky-50'
                    }`}
                  >
                    {tok}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Control & Concept Deck */}
        <div className="lg:col-span-4 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-950">
              <Lightbulb className="h-4 w-4 shrink-0 text-[#0F4C81] mt-0.5" />
              <span>{ch.patternHint}</span>
            </div>

            <div className="text-xs text-slate-600 tabular-nums">
              ความคืบหน้าห้องนี้:{' '}
              <strong className="text-slate-900">
                ข้อที่ {challengeIdx + 1}/{SENTENCE_CHALLENGES.length} · ผ่านแล้ว {clearedSet.size}/{SENTENCE_CHALLENGES.length} ภารกิจ
              </strong>
              {alreadyPassed && <span className="ml-2 font-bold text-emerald-700">· {visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}</span>}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedBankIndices.length === 0}
                onClick={() => setSelectedBankIndices((prev) => prev.slice(0, -1))}
                className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
              >
                <Undo2 className="h-3.5 w-3.5" />
                ถอย 1 คำ
              </button>
              <button
                type="button"
                disabled={selectedBankIndices.length === 0}
                onClick={() => {
                  setSelectedBankIndices([]);
                  setFeedback(null);
                }}
                className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                ล้างช่อง
              </button>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheck()}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึกผล...' : 'ตรวจประโยคนี้'}
            </button>

            {clearedSet.has(ch.id) && challengeIdx < SENTENCE_CHALLENGES.length - 1 && (
              <button
                type="button"
                onClick={() => switchChallenge(challengeIdx + 1)}
                className="w-full min-h-[40px] rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                ไปภารกิจถัดไป ({challengeIdx + 2}/{SENTENCE_CHALLENGES.length}) →
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <CheckCircle2
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              feedback.kind === 'success' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <span>{feedback.text}</span>
        </div>
      )}

      {allCleared && !alreadyPassed && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
          ผ่านครบทุกภารกิจในชุดในห้องเครื่องประกอบประโยคแล้ว!
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * LAB 2: TENSE TIMELINE LAB (ไทม์ไลน์กาลเวลา อดีต – ปัจจุบัน – อนาคต)
 * ============================================================================ */

type TimeZoneKey = 'past' | 'now' | 'future';

interface TenseChallenge {
  id: number;
  titleTh: string;
  sentenceBefore: string;
  sentenceAfter: string;
  keyword: string;
  correctZone?: TimeZoneKey;
  verbOptions: [string, string, string];
  correctVerbIndex?: number;
  hintTh: string;
  explanationTh?: string;
}

const BASE_TENSE_CHALLENGES: TenseChallenge[] = [
  {
    id: 1,
    titleTh: 'ภารกิจ 1/3 · สังเกตคำบอกเวลาในประโยค',
    sentenceBefore: 'Look! The cat',
    sentenceAfter: 'milk right now.',
    keyword: 'Look! / right now',
    correctZone: 'now',
    verbOptions: ['drank', 'is drinking', 'will drink'],
    correctVerbIndex: 1,
    hintTh: 'สังเกตคำเรียกให้ดูและคำบอกเวลาท้ายประโยค: เหตุการณ์กำลังเกิดต่อหน้า จบไปแล้ว หรือยังไม่เกิด? เลื่อนเข็มเวลาไปฝั่งที่ตรงกับช่วงเวลานั้น แล้วเลือกรูปกริยาที่เข้าคู่กับช่วงเวลาและจำนวนประธาน',
    explanationTh: 'right now คือปัจจุบันที่กำลังเกิดขึ้น (Present Continuous) และ The cat = 1 ตัว จึงใช้ "is drinking"',
  },
  {
    id: 2,
    titleTh: 'ภารกิจ 2/3 · เหตุการณ์นี้เกิดช่วงเวลาไหน',
    sentenceBefore: 'Yesterday, Ben',
    sentenceAfter: 'a huge cake for his mom.',
    keyword: 'Yesterday',
    correctZone: 'past',
    verbOptions: ['buys', 'bought', 'will buy'],
    correctVerbIndex: 1,
    hintTh: 'สังเกตคำบอกเวลาต้นประโยค: เหตุการณ์จบไปแล้วหรือยัง? กริยาแปลว่าซื้อเป็นกริยาผิดปกติ รูปอดีตของมันเปลี่ยนรูปพิเศษ ไม่เติมตัวลงท้ายตามกฎ — เลื่อนเข็มเวลาและเลือกรูปกริยาให้เข้าคู่กัน',
    explanationTh: 'Yesterday คืออดีต (Past Simple) กริยาช่อง 2 ของ buy คือ "bought"',
  },
  {
    id: 3,
    titleTh: 'ภารกิจ 3/3 · เลื่อนเข็มเวลาให้ตรงคำบอกเวลา',
    sentenceBefore: 'Next week, we',
    sentenceAfter: 'a science project together.',
    keyword: 'Next week',
    correctZone: 'future',
    verbOptions: ['started', 'are starting', 'will start'],
    correctVerbIndex: 2,
    hintTh: 'สังเกตคำบอกเวลาต้นประโยค: เหตุการณ์ยังไม่เกิดขึ้นใช่หรือไม่? โครงสร้างบอกอนาคตใช้กริยาช่วยตามด้วยกริยารูปเดิม — เลื่อนเข็มเวลาไปฝั่งที่ตรง แล้วเลือกรูปกริยาสองส่วนที่เข้าคู่กัน',
    explanationTh: 'Next week คืออนาคต (Future Simple) ใช้ will + V1 = "will start"',
  },
];

const ZONE_META: Array<{ key: TimeZoneKey; labelEn: string; labelTh: string; cx: number }> = [
  { key: 'past', labelEn: 'PAST', labelTh: 'อดีต (V2)', cx: 110 },
  { key: 'now', labelEn: 'NOW', labelTh: 'ปัจจุบัน (V1 / V-ing)', cx: 300 },
  { key: 'future', labelEn: 'FUTURE', labelTh: 'อนาคต (will + V1)', cx: 490 },
];

export const TenseTimelineLab: React.FC<VisualEnglishLabProps> = ({
  alreadyPassed,
  todayPassed,
  dailySeed,
  saving,
  missionCount,
  serverMissions,
  initialAnswers,
  onCheckMission,
  onCompleteLab,
}) => {
  const TENSE_CHALLENGES = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as TenseChallenge[])
        : buildTenseChallenges(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [challengeIdx, setChallengeIdx] = useState(() =>
    firstUnclearedIndex(TENSE_CHALLENGES, initialAnswers)
  );
  const [selectedZone, setSelectedZone] = useState<TimeZoneKey>('now');
  const [selectedVerbIdx, setSelectedVerbIdx] = useState<number | null>(null);
  const [clearedSet, setClearedSet] = useState<Set<number>>(
    () => new Set(initialClearedIds(TENSE_CHALLENGES, initialAnswers))
  );
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ch = TENSE_CHALLENGES[challengeIdx];
  const activeZoneObj = useMemo(
    () => ZONE_META.find((z) => z.key === selectedZone) ?? ZONE_META[1],
    [selectedZone]
  );

  const switchChallenge = (idx: number) => {
    setChallengeIdx(idx);
    setSelectedVerbIdx(null);
    setFeedback(null);
  };

  const handleCheck = async () => {
    if (selectedVerbIdx === null) {
      playWrongAnswer();
      setFeedback({
        kind: 'error',
        text: 'กรุณาเลือกรูปกริยาด้านขวาให้ครบก่อนตรวจคำตอบครับ',
      });
      return;
    }

    let ok: boolean;
    let zoneCorrect: boolean;
    let explanationTh = ch.explanationTh ?? '';
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(ch.id, {
          zone: selectedZone,
          verbIndex: selectedVerbIdx,
        });
        ok = result.cleared;
        zoneCorrect = result.detail?.zoneCorrect === true;
        explanationTh = result.explanationTh ?? explanationTh;
      } catch (err) {
        playWrongAnswer();
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
        return;
      } finally {
        setChecking(false);
      }
    } else {
      zoneCorrect = selectedZone === ch.correctZone;
      ok = zoneCorrect && selectedVerbIdx === ch.correctVerbIndex;
    }

    if (!ok) {
      playWrongAnswer();
      const reason = !zoneCorrect
        ? `เข็มเวลายังไม่ตรงกับคีย์เวิร์ด "${ch.keyword}" ครับ ลองเลื่อนเข็มเวลาบนเส้นไทม์ไลน์ใหม่!`
        : `เข็มเวลาตรงแล้ว แต่รูปกริยายังไม่เข้าคู่กับช่วงเวลานี้ครับ — ${ch.hintTh}`;
      setFeedback({ kind: 'error', text: reason });
      return;
    }

    const nextCleared = new Set(clearedSet);
    nextCleared.add(ch.id);
    setClearedSet(nextCleared);
    const chosenVerb = ch.verbOptions[selectedVerbIdx];

    if (nextCleared.size >= TENSE_CHALLENGES.length) {
      playVictoryFanfare();
      setFeedback({
        kind: 'success',
        text: `แม่นมาก! "${ch.sentenceBefore} ${chosenVerb} ${ch.sentenceAfter}" — ${explanationTh}`,
      });
      await onCompleteLab('tense_timeline', nextCleared.size);
    } else {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `ถูกต้อง! "${ch.sentenceBefore} ${chosenVerb} ${ch.sentenceAfter}" — ${explanationTh}`,
      });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <Clock className="h-4 w-4" />
            ห้องทดลองที่ 2 · ไทม์ไลน์กาลเวลา (Tense Timeline)
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">{ch.titleTh}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 max-w-full max-h-32 overflow-y-auto">
          {TENSE_CHALLENGES.map((item, idx) => {
            const done = clearedSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchChallenge(idx)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  idx === challengeIdx
                    ? 'bg-[#0F4C81] text-white'
                    : done
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                ภารกิจ {item.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Interactive SVG Timeline Stage */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">
              คีย์เวิร์ดบอกเวลาที่ตรวจพบ:{' '}
              <span className="font-mono font-bold text-amber-700">{ch.keyword}</span>
            </div>
            <div className="mt-2 font-mono text-base sm:text-lg font-bold text-slate-900 leading-relaxed">
              {ch.sentenceBefore}{' '}
              <span className="inline-block min-w-[110px] border-b-2 border-[#0F4C81] px-2 text-center text-[#0F4C81]">
                {selectedVerbIdx !== null ? ch.verbOptions[selectedVerbIdx] : '________'}
              </span>{' '}
              {ch.sentenceAfter}
            </div>
          </div>

          {/* Interactive SVG Timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <svg viewBox="0 0 600 130" className="w-full h-auto" role="img" aria-label="Tense Timeline">
              {/* Base Axis */}
              <line x1="50" y1="62" x2="550" y2="62" stroke="#CBD5E1" strokeWidth="6" strokeLinecap="round" />
              <polygon points="555,62 542,54 542,70" fill="#94A3B8" />
              <polygon points="45,62 58,54 58,70" fill="#94A3B8" />

              {/* Active Highlight Segment */}
              <circle
                cx={activeZoneObj.cx}
                cy="62"
                r="24"
                fill="#0F4C81"
                fillOpacity="0.14"
              />

              {/* 3 Interactive Nodes */}
              {ZONE_META.map((z) => {
                const isSelected = selectedZone === z.key;
                return (
                  <g
                    key={z.key}
                    onClick={() => {
                      setSelectedZone(z.key);
                      setFeedback(null);
                    }}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={z.cx}
                      cy="62"
                      r={isSelected ? 15 : 11}
                      fill={isSelected ? '#0F4C81' : '#FFFFFF'}
                      stroke={isSelected ? '#0F4C81' : '#64748B'}
                      strokeWidth="3"
                    />
                    <text
                      x={z.cx}
                      y="30"
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill={isSelected ? '#0F4C81' : '#475569'}
                    >
                      {z.labelEn}
                    </text>
                    <text
                      x={z.cx}
                      y="104"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="600"
                      fill={isSelected ? '#0F172A' : '#64748B'}
                    >
                      {z.labelTh}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Accessible 3-Button Timeline Picker */}
          <div className="grid grid-cols-3 gap-2">
            {ZONE_META.map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => {
                  setSelectedZone(z.key);
                  setFeedback(null);
                }}
                className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                  selectedZone === z.key
                    ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {z.labelEn} · {z.labelTh.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Right Verb Form & Concept Deck */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-bold text-slate-800">
              ขั้นที่ 2 · เลือกรูปกริยาให้ตรงช่วงเวลา ({activeZoneObj.labelEn})
            </div>
            <div className="space-y-2">
              {ch.verbOptions.map((verb, idx) => (
                <button
                  key={verb}
                  type="button"
                  onClick={() => {
                    setSelectedVerbIdx(idx);
                    setFeedback(null);
                  }}
                  className={`flex min-h-[46px] w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left font-mono text-sm font-bold transition-colors ${
                    selectedVerbIdx === idx
                      ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span>{verb}</span>
                  <span className="text-xs font-sans font-semibold text-slate-500">
                    {selectedVerbIdx === idx ? 'เลือกอยู่' : 'เลือก'}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-950">
              <Lightbulb className="h-4 w-4 shrink-0 text-[#0F4C81] mt-0.5" />
              <span>{ch.hintTh}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs text-slate-600 tabular-nums">
              ความคืบหน้าห้องนี้:{' '}
              <strong className="text-slate-900">
                ข้อที่ {challengeIdx + 1}/{TENSE_CHALLENGES.length} · ผ่านแล้ว {clearedSet.size}/{TENSE_CHALLENGES.length} ภารกิจ
              </strong>
              {alreadyPassed && <span className="ml-2 font-bold text-emerald-700">· {visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}</span>}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheck()}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึกผล...' : 'ตรวจช่วงเวลาและกริยา'}
            </button>

            {clearedSet.has(ch.id) && challengeIdx < TENSE_CHALLENGES.length - 1 && (
              <button
                type="button"
                onClick={() => switchChallenge(challengeIdx + 1)}
                className="w-full min-h-[40px] rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                ไปภารกิจถัดไป ({challengeIdx + 2}/{TENSE_CHALLENGES.length}) →
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <CheckCircle2
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              feedback.kind === 'success' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * LAB 3: VOCAB CONTEXT DETECTIVE LAB (นักสืบคำศัพท์ & บริบท)
 * ============================================================================ */

interface ContextChallenge {
  id: number;
  titleTh: string;
  sceneLabelTh: string;
  dialogueLines: string[];
  cluePhrase: string;
  clueMeaningTh: string;
  options: Array<{ word: string; glossTh: string }>;
  correctIdx?: number;
  explanationTh?: string;
}

const BASE_CONTEXT_CHALLENGES: ContextChallenge[] = [
  {
    id: 1,
    titleTh: 'ภารกิจ 1/3 · ป้ายประกาศที่โรงเรียน',
    sceneLabelTh: 'สถานที่: หน้าห้องสมุดโรงเรียน (School Library)',
    dialogueLines: [
      'NOTICE: The library closes ___ 4:30 p.m. on weekdays.',
      'Please return all books before leaving.',
    ],
    cluePhrase: '4:30 p.m. (เวลาบอกนาฬิกาที่แน่นอน)',
    clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่าง: เป็นเวลาแบบนาฬิกาเป๊ะ ๆ ชื่อวัน หรือชื่อเดือน? บุพบทแต่ละคำใช้กับกลุ่มเวลาต่างกัน ลองเทียบคำอธิบายใต้ตัวเลือกกับกลุ่มเวลาที่เห็น',
    options: [
      { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' },
      { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
      { word: 'in', glossTh: 'ใช้กับเดือน / ปี' },
      { word: 'under', glossTh: 'ข้างใต้' },
    ],
    correctIdx: 0,
    explanationTh: '4:30 p.m. เป็นเวลาบอกนาฬิกาที่เจาะจง จึงใช้ "at 4:30 p.m."',
  },
  {
    id: 2,
    titleTh: 'ภารกิจ 2/3 · บทสนทนาวันฝนตก',
    sceneLabelTh: 'สถานที่: หน้าประตูโรงเรียนตอนเย็น',
    dialogueLines: [
      'A: Why did you bring an umbrella today?',
      'B: I brought it ___ the sky looked dark and cloudy.',
    ],
    cluePhrase: 'Why ...? (ถามหาเหตุผล)',
    clueMeaningTh: 'ดูคำถามของฝ่ายแรก: เขาถามหาสาเหตุใช่หรือไม่? และประโยคหลังช่องว่างเล่าอะไร — เป็นสาเหตุ ผลลัพธ์ หรือเรื่องขัดแย้ง? เลือกคำเชื่อมที่บอกความสัมพันธ์นั้น',
    options: [
      { word: 'but', glossTh: 'แต่ (ขัดแย้ง)' },
      { word: 'because', glossTh: 'เพราะว่า (บอกเหตุผล)' },
      { word: 'or', glossTh: 'หรือ (ให้เลือก)' },
      { word: 'and', glossTh: 'และ (คล้อยตาม)' },
    ],
    correctIdx: 1,
    explanationTh: 'เมื่อตอบคำถาม Why และประโยคหลังคือสาเหตุ (ท้องฟ้ามืดครึ้ม) ต้องใช้ "because"',
  },
  {
    id: 3,
    titleTh: 'ภารกิจ 3/3 · เดาคำศัพท์จากความรู้สึกในเรื่อง',
    sceneLabelTh: 'สถานที่: ห้องประกาศผลสอบเข้า ม.1',
    dialogueLines: [
      'Namo studied hard every evening and won first place!',
      'His parents were very ___ of his success.',
    ],
    cluePhrase: 'won first place / success (สอบได้ที่ 1 / ความสำเร็จ)',
    clueMeaningTh: 'ดูอารมณ์ของเรื่อง: เป็นข่าวดีหรือข่าวร้าย? และสังเกตคำเล็ก ๆ ที่ตามหลังช่องว่าง — คำแสดงความรู้สึกคำไหนใช้คู่กับคำนั้นได้ ลองเทียบความหมายใต้ตัวเลือก',
    options: [
      { word: 'angry', glossTh: 'โกรธ' },
      { word: 'bored', glossTh: 'เบื่อ' },
      { word: 'proud', glossTh: 'ภูมิใจ (proud of)' },
      { word: 'sleepy', glossTh: 'ง่วงนอน' },
    ],
    correctIdx: 2,
    explanationTh: 'สอบได้ที่ 1 เป็นความสำเร็จ และคู่คำที่ออกสอบบ่อยคือ "proud of" (ภูมิใจใน...)',
  },
];

export const VocabContextLab: React.FC<VisualEnglishLabProps> = ({
  alreadyPassed,
  todayPassed,
  dailySeed,
  saving,
  missionCount,
  serverMissions,
  initialAnswers,
  onCheckMission,
  onCompleteLab,
}) => {
  const CONTEXT_CHALLENGES = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as ContextChallenge[])
        : buildContextChallenges(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [challengeIdx, setChallengeIdx] = useState(() =>
    firstUnclearedIndex(CONTEXT_CHALLENGES, initialAnswers)
  );
  const [clueInspected, setClueInspected] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [clearedSet, setClearedSet] = useState<Set<number>>(
    () => new Set(initialClearedIds(CONTEXT_CHALLENGES, initialAnswers))
  );
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ch = CONTEXT_CHALLENGES[challengeIdx];

  const switchChallenge = (idx: number) => {
    setChallengeIdx(idx);
    setClueInspected(false);
    setSelectedIdx(null);
    setFeedback(null);
  };

  const handleCheck = async () => {
    if (selectedIdx === null) {
      playWrongAnswer();
      setFeedback({ kind: 'error', text: 'กรุณาเลือกคำศัพท์ 1 คำก่อนกดตรวจคำตอบครับ' });
      return;
    }

    let ok: boolean;
    let explanationTh = ch.explanationTh ?? '';
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(ch.id, { selectedIdx });
        ok = result.cleared;
        explanationTh = result.explanationTh ?? explanationTh;
      } catch (err) {
        playWrongAnswer();
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
        return;
      } finally {
        setChecking(false);
      }
    } else {
      ok = selectedIdx === ch.correctIdx;
    }

    if (!ok) {
      playWrongAnswer();
      setClueInspected(true);
      setFeedback({
        kind: 'error',
        text: `ยังไม่ตรงบริบทครับ! ระบบเปิด "แว่นขยายคำใบ้" ให้ด้านซ้ายแล้ว ลองอ่านคำใบ้แล้วเลือกใหม่ได้เลย`,
      });
      return;
    }

    const nextCleared = new Set(clearedSet);
    nextCleared.add(ch.id);
    setClearedSet(nextCleared);
    const chosenWord = ch.options[selectedIdx].word;

    if (nextCleared.size >= CONTEXT_CHALLENGES.length) {
      playVictoryFanfare();
      setFeedback({
        kind: 'success',
        text: `เยี่ยมมาก! คำตอบคือ "${chosenWord}" — ${explanationTh}`,
      });
      await onCompleteLab('vocab_context', nextCleared.size);
    } else {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `ถูกต้อง! คำตอบคือ "${chosenWord}" — ${explanationTh}`,
      });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <Search className="h-4 w-4" />
            ห้องทดลองที่ 3 · นักสืบคำศัพท์ & บริบท (Context Detective)
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">{ch.titleTh}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 max-w-full max-h-32 overflow-y-auto">
          {CONTEXT_CHALLENGES.map((item, idx) => {
            const done = clearedSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchChallenge(idx)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  idx === challengeIdx
                    ? 'bg-[#0F4C81] text-white'
                    : done
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                ภารกิจ {item.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Scene & Clue Magnifier Stage */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div className="text-xs font-semibold text-slate-600">{ch.sceneLabelTh}</div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            {ch.dialogueLines.map((line, idx) => (
              <p key={idx} className="font-mono text-sm sm:text-base font-bold text-slate-900 leading-relaxed">
                {selectedIdx !== null
                  ? line.replace('___', `[ ${ch.options[selectedIdx].word} ]`)
                  : line}
              </p>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setClueInspected((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" />
              {clueInspected ? 'ซ่อนแว่นขยายคำใบ้' : 'ส่องแว่นขยายหาคำใบ้บริบท'}
            </button>
            <span className="text-xs text-slate-500">ไม่หักคะแนนเมื่อกดดูคำใบ้</span>
          </div>

          {clueInspected && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-4 space-y-1 text-xs text-sky-950">
              <div className="font-bold">คำใบ้ที่พบในประโยค: {ch.cluePhrase}</div>
              <p className="leading-relaxed">{ch.clueMeaningTh}</p>
            </div>
          )}
        </div>

        {/* Word Choices & Submit Deck */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-800">เลือกคำที่เติมลงในช่องว่างได้ถูกต้องที่สุด:</div>
            {ch.options.map((opt, idx) => (
              <button
                key={opt.word}
                type="button"
                onClick={() => {
                  setSelectedIdx(idx);
                  setFeedback(null);
                }}
                className={`flex min-h-[48px] w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left transition-colors ${
                  selectedIdx === idx
                    ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="font-mono text-sm font-bold">{opt.word}</span>
                <span className="text-[11px] text-slate-500">{opt.glossTh}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="text-xs text-slate-600 tabular-nums">
              ความคืบหน้าห้องนี้:{' '}
              <strong className="text-slate-900">
                ข้อที่ {challengeIdx + 1}/{CONTEXT_CHALLENGES.length} · ผ่านแล้ว {clearedSet.size}/{CONTEXT_CHALLENGES.length} ภารกิจ
              </strong>
              {alreadyPassed && <span className="ml-2 font-bold text-emerald-700">· {visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}</span>}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheck()}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึกผล...' : 'ตรวจคำตอบนักสืบ'}
            </button>

            {clearedSet.has(ch.id) && challengeIdx < CONTEXT_CHALLENGES.length - 1 && (
              <button
                type="button"
                onClick={() => switchChallenge(challengeIdx + 1)}
                className="w-full min-h-[40px] rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                ไปภารกิจถัดไป ({challengeIdx + 2}/{CONTEXT_CHALLENGES.length}) →
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <CheckCircle2
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              feedback.kind === 'success' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};
