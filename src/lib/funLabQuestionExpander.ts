/**
 * Deterministic 10 / 20 / 30 / 40 Question Generator for Math, Science, and English Fun Labs.
 *
 * Pure TypeScript (zero DOM / Node imports) so BOTH Vite React client and Node 22 Express server
 * import this file to generate identical question sets from `(stageId, count, seed)` and perform
 * server-authoritative grading across 10, 20, 30, or 40 questions per stage.
 */

import {
  MATH_QUEST_STAGES,
  type MathQuestQuestion,
  type MathQuestStageId,
} from './mathFunLabTypes.ts';
import {
  SCIENCE_QUEST_STAGES,
  type ScienceQuestQuestion,
  type ScienceQuestStageId,
} from './scienceFunLabTypes.ts';
import {
  ENGLISH_QUEST_STAGES,
  type EnglishQuestQuestion,
  type EnglishQuestStageId,
} from './englishFunLabTypes.ts';

export const FUN_LAB_QUESTION_COUNT_OPTIONS = [10, 20, 30, 40] as const;

/** ด่านพิเศษ 6-10 ใช้ตัวสร้างโจทย์เสริมของด่านหลักหัวข้อเดียวกัน (6->1, 7->2, ..., 10->5) */
function coreStageId<T extends string>(stageId: T): T {
  const n = Number(String(stageId).replace('stage_', ''));
  return (n >= 6 && n <= 10 ? `stage_${n - 5}` : stageId) as T;
}
export type FunLabQuestionCount = (typeof FUN_LAB_QUESTION_COUNT_OPTIONS)[number];
export const DEFAULT_FUN_LAB_QUESTION_COUNT: FunLabQuestionCount = 10;

export function normalizeFunLabQuestionCount(raw: unknown): FunLabQuestionCount {
  const n = Number(raw);
  if (n === 10 || n === 20 || n === 30 || n === 40) return n;
  return DEFAULT_FUN_LAB_QUESTION_COUNT;
}

/**
 * เพดาน seed ต้องครอบคลุม seed ที่ client สร้างจริง
 * (Date.now() % 900_000_000 + สุ่มอีกไม่เกิน 90_000)
 * เดิมเพดาน 999_999 ทำให้เซิร์ฟเวอร์ตัด seed ของเด็กทิ้งแล้วสร้างข้อ
 * generated คนละชุดมาตรวจ เด็กตอบถูกหมดแต่ได้คะแนนเฉพาะข้อ curated
 * บวกข้อ generated ที่ดัชนีเฉลยบังเอิญตรงกัน
 */
export const FUN_LAB_SESSION_SEED_MAX = 999_999_999;

export function normalizeFunLabSessionSeed(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(FUN_LAB_SESSION_SEED_MAX, Math.floor(Math.abs(n))));
}

/**
 * Pass threshold scales cleanly with question count (75% accuracy):
 * 5 -> 4, 10 -> 8, 20 -> 15, 30 -> 23, 40 -> 30.
 */
export function computeFunLabPassMinCorrect(totalQuestions: number): number {
  if (totalQuestions <= 5) return 4;
  return Math.ceil(totalQuestions * 0.75);
}

/* ==================== DETERMINISTIC PRNG ==================== */

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedKey: string): () => number {
  let a = hashString(seedKey) || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickOne<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function shuffleWithRng<T>(rng: () => number, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function buildUniqueChoices(
  rng: () => number,
  correctStr: string,
  distractors: string[]
): { choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } {
  const uniqueWrong: string[] = [];
  for (const d of distractors) {
    const clean = d.trim();
    if (clean && clean !== correctStr && !uniqueWrong.includes(clean)) {
      uniqueWrong.push(clean);
    }
    if (uniqueWrong.length === 3) break;
  }
  let guard = 1;
  while (uniqueWrong.length < 3) {
    const fallback = `${correctStr} (${guard})`;
    if (!uniqueWrong.includes(fallback)) uniqueWrong.push(fallback);
    guard += 1;
  }
  const tagged = [
    { text: correctStr, isCorrect: true },
    { text: uniqueWrong[0]!, isCorrect: false },
    { text: uniqueWrong[1]!, isCorrect: false },
    { text: uniqueWrong[2]!, isCorrect: false },
  ];
  const shuffled = shuffleWithRng(rng, tagged);
  const correctIndex = shuffled.findIndex((item) => item.isCorrect) as 0 | 1 | 2 | 3;
  return {
    choices: [
      shuffled[0]!.text,
      shuffled[1]!.text,
      shuffled[2]!.text,
      shuffled[3]!.text,
    ],
    correctIndex,
  };
}

function buildUniqueNumericChoices(
  rng: () => number,
  correct: number,
  candidates: number[],
  suffix = ''
): { choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } {
  const fmt = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}${suffix}`;
  const wrongNums: number[] = [];
  for (const c of candidates) {
    if (Number.isFinite(c) && c >= 0 && Math.abs(c - correct) > 1e-6) {
      if (!wrongNums.some((w) => Math.abs(w - c) < 1e-6)) {
        wrongNums.push(c);
      }
    }
    if (wrongNums.length === 3) break;
  }
  let delta = 1;
  while (wrongNums.length < 3) {
    const cand = correct + delta;
    if (!wrongNums.some((w) => Math.abs(w - cand) < 1e-6)) wrongNums.push(cand);
    delta = delta > 0 ? -delta : -delta + 1;
    if (correct + delta < 0) delta = Math.abs(delta) + 2;
  }
  return buildUniqueChoices(
    rng,
    fmt(correct),
    wrongNums.map((n) => fmt(n))
  );
}

/* ==================== 1. MATH FUN LAB PROCEDURAL GENERATOR (UP TO 40/STAGE) ==================== */

const THAI_NAMES = ['น้องมิน', 'น้องต้น', 'น้องพลอย', 'น้องบีม', 'น้องกัส', 'น้องแพร', 'น้องพีท', 'น้องข้าว'];
const SHOP_ITEMS = [
  { name: 'สมุด', unit: 'เล่ม' },
  { name: 'ดินสอสี', unit: 'กล่อง' },
  { name: 'ปากกา', unit: 'ด้าม' },
  { name: 'ขนมปัง', unit: 'ชิ้น' },
  { name: 'นมกล่อง', unit: 'กล่อง' },
  { name: 'ยางลบ', unit: 'ก้อน' },
];

function generateMathExtraQuestion(
  stageId: MathQuestStageId,
  index: number,
  rng: () => number
): MathQuestQuestion {
  const id = `mf_${stageId}_g_${index}`;
  const levelTag: MathQuestQuestion['levelTag'] =
    index % 3 === 0 ? 'พื้นฐานง่าย' : index % 3 === 1 ? 'ฝึกคล่อง' : 'ท้าทาย ม.1';

  if (stageId === 'stage_1') {
    const pattern = index % 5;
    if (pattern === 0) {
      const a = randInt(rng, 12, 65);
      const b = randInt(rng, 4, 15);
      const c = randInt(rng, 2, 9);
      const ans = a + b * c;
      const wrongLeftToRight = (a + b) * c;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, ans, [
        wrongLeftToRight,
        ans + c,
        Math.max(1, ans - b),
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `หาผลลัพธ์ของ ${a} + ${b} × ${c} เท่ากับเท่าไร?`,
        visualCueTh: 'ลำดับการคำนวณ: ทำเครื่องหมายคูณ (×) ก่อนบวก (+) เสมอ',
        choices,
        correctIndex,
        hints: [
          'อย่าบวกจากซ้ายไปขวาทันที ให้มองหาเครื่องหมาย × ก่อน',
          `ขั้นแรกคำนวณ ${b} × ${c} ก่อน แล้วค่อยบวกกับ ${a}`,
          `${b} × ${c} = ${b * c} จากนั้นนำ ${a} + ${b * c} = ${ans}`,
        ],
        explanationTh: `ทำคูณก่อนบวก: ${b} × ${c} = ${b * c} แล้วนำ ${a} + ${b * c} = ${ans}`,
      };
    }
    if (pattern === 1) {
      const name = pickOne(rng, THAI_NAMES);
      const item = pickOne(rng, SHOP_ITEMS);
      const qty = randInt(rng, 3, 8);
      const price = randInt(rng, 12, 35);
      const cost = qty * price;
      const budget = cost + randInt(rng, 15, 120);
      const ans = budget - cost;
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        ans,
        [ans + price, Math.max(5, ans - 10), cost],
        ' บาท'
      );
      return {
        id,
        stageId,
        levelTag,
        promptTh: `${name}มีเงิน ${budget} บาท ซื้อ${item.name} ${qty} ${item.unit} ราคา${item.unit}ละ ${price} บาท จะเหลือเงินกี่บาท?`,
        visualCueTh: 'เงินที่เหลือ = เงินตั้งต้น − (จำนวนชิ้น × ราคาต่อชิ้น)',
        choices,
        correctIndex,
        hints: [
          `หาค่า${item.name}ทั้งหมดก่อน แล้วจึงลบออกจากเงิน ${budget} บาท`,
          `ตั้งประโยคสัญลักษณ์: ${budget} − (${qty} × ${price})`,
          `${qty} × ${price} = ${cost} บาท ดังนั้นเหลือเงิน ${budget} − ${cost} = ${ans} บาท`,
        ],
        explanationTh: `ค่า${item.name}ทั้งหมดคือ ${qty} × ${price} = ${cost} บาท เหลือเงิน ${budget} − ${cost} = ${ans} บาท`,
      };
    }
    if (pattern === 2) {
      const div = randInt(rng, 3, 9);
      const quot = randInt(rng, 4, 14);
      const dividend = div * quot;
      const m1 = randInt(rng, 3, 9);
      const m2 = randInt(rng, 3, 8);
      const ans = quot + m1 * m2;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, ans, [
        ans + div,
        Math.max(2, ans - m1),
        quot + m1 + m2,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `หาผลลัพธ์ของ (${dividend} ÷ ${div}) + (${m1} × ${m2}) เท่ากับข้อใด?`,
        visualCueTh: 'คำนวณในแต่ละวงเล็บให้เสร็จก่อน แล้วนำผลลัพธ์ทั้งสองมาบวกกัน',
        choices,
        correctIndex,
        hints: [
          `หาค่าในวงเล็บแรก (${dividend} ÷ ${div}) และวงเล็บหลัง (${m1} × ${m2}) แยกกัน`,
          `${dividend} ÷ ${div} = ${quot} และ ${m1} × ${m2} = ${m1 * m2}`,
          `นำมารวมกัน: ${quot} + ${m1 * m2} = ${ans}`,
        ],
        explanationTh: `${dividend} ÷ ${div} = ${quot} และ ${m1} × ${m2} = ${m1 * m2} รวมกันได้ ${ans}`,
      };
    }
    if (pattern === 3) {
      const perBag = randInt(rng, 6, 15);
      const bags = randInt(rng, 5, 16);
      const total = perBag * bags;
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        bags,
        [bags - 1, bags + 1, bags + 2],
        ' ถุง'
      );
      return {
        id,
        stageId,
        levelTag,
        promptTh: `มีคุกกี้ ${total} ชิ้น แบ่งใส่ถุง ถุงละ ${perBag} ชิ้นเท่าๆ กัน จะจัดได้ทั้งหมดกี่ถุง?`,
        visualCueTh: 'การแบ่งของเท่าๆ กัน คือการหาร: จำนวนทั้งหมด ÷ จำนวนต่อถุง',
        choices,
        correctIndex,
        hints: [
          `ตั้งการหารเพื่อหาจำนวนถุง: ${total} ÷ ${perBag}`,
          `ลองตรวจด้วยสูตรคูณ: ${perBag} คูณจำนวนใดได้ ${total}?`,
          `${perBag} × ${bags} = ${total} ดังนั้นจัดได้ ${bags} ถุงพอดี`,
        ],
        explanationTh: `${total} ÷ ${perBag} = ${bags} เพราะ ${perBag} × ${bags} = ${total} จึงจัดได้ ${bags} ถุง`,
      };
    }
    const g = pickOne(rng, [3, 4, 5, 6, 7, 8, 9, 12]);
    const coprimePairs: Array<[number, number]> = [
      [2, 3],
      [3, 4],
      [3, 5],
      [4, 5],
      [2, 5],
      [3, 7],
    ];
    const [u, v] = pickOne(rng, coprimePairs);
    const numA = g * u;
    const numB = g * v;
    const askLcm = index % 2 === 1;
    if (askLcm) {
      const lcm = (numA * numB) / gcd(numA, numB);
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, lcm, [
        g,
        lcm / 2,
        lcm + g,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `จำนวนใดเป็น ค.ร.น. (ตัวคูณร่วมน้อย) ของ ${numA} และ ${numB}?`,
        visualCueTh: 'ค.ร.น. = ตัวเลขที่น้อยที่สุดที่ทั้งสองจำนวนหารลงตัวพร้อมกัน',
        choices,
        correctIndex,
        hints: [
          `แยกตัวประกอบหรือหารสั้นด้วยตัวหารร่วม ${g} ก่อน`,
          `${numA} = ${g} × ${u} และ ${numB} = ${g} × ${v}`,
          `ค.ร.น. = ${g} × ${u} × ${v} = ${lcm}`,
        ],
        explanationTh: `${numA} = ${g}×${u} และ ${numB} = ${g}×${v} ดังนั้น ค.ร.น. = ${g}×${u}×${v} = ${lcm}`,
      };
    }
    const { choices, correctIndex } = buildUniqueNumericChoices(rng, g, [
      Math.max(1, g - 2),
      g * 2,
      u + v,
    ]);
    return {
      id,
      stageId,
      levelTag,
      promptTh: `จำนวนใดเป็น ห.ร.ม. (ตัวหารร่วมมาก) ของ ${numA} และ ${numB}?`,
      visualCueTh: `ห.ร.ม. = จำนวนที่มากที่สุดที่หารทั้ง ${numA} และ ${numB} ลงตัวพร้อมกัน`,
      choices,
      correctIndex,
      hints: [
        `ลองหาตัวเลขที่หารทั้ง ${numA} และ ${numB} ได้ลงตัวพร้อมกัน`,
        `${numA} = ${g} × ${u} และ ${numB} = ${g} × ${v}`,
        `เนื่องจาก ${u} และ ${v} ไม่มีตัวหารร่วมนอกจาก 1 ดังนั้น ห.ร.ม. คือ ${g}`,
      ],
      explanationTh: `${numA} ÷ ${g} = ${u} และ ${numB} ÷ ${g} = ${v} ไม่มีตัวหารร่วมอีก ดังนั้น ห.ร.ม. คือ ${g}`,
    };
  }

  if (stageId === 'stage_2') {
    const pattern = index % 5;
    if (pattern === 0) {
      const denom = pickOne(rng, [5, 6, 7, 8, 9, 10, 12]);
      const n1 = randInt(rng, 1, Math.max(1, denom - 2));
      const n2 = randInt(rng, 1, Math.max(1, denom - n1));
      const sum = n1 + n2;
      const g = gcd(sum, denom);
      const simpN = sum / g;
      const simpD = denom / g;
      const ansStr = simpD === 1 ? `${simpN}` : `${simpN}/${simpD}`;
      const { choices, correctIndex } = buildUniqueChoices(rng, ansStr, [
        `${sum}/${denom * 2}`,
        `${Math.max(1, sum - 1)}/${denom}`,
        `${sum + 1}/${denom}`,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `ผลบวกของ ${n1}/${denom} + ${n2}/${denom} (ทำเป็นเศษส่วนอย่างต่ำ) เท่ากับข้อใด?`,
        visualCueTh: 'ตัวส่วนเท่ากันแล้ว → บวกเฉพาะตัวเศษด้านบน ตัวส่วนคงเดิม แล้วตัดทอนเป็นเศษส่วนอย่างต่ำ',
        choices,
        correctIndex,
        hints: [
          `ห้ามนำตัวส่วน ${denom} + ${denom} เด็ดขาด ให้คงตัวส่วนไว้`,
          `บวกตัวเศษ: (${n1} + ${n2})/${denom} = ${sum}/${denom}`,
          g > 1
            ? `ตัดทอนด้วย ${g}: ${sum}/${denom} = ${ansStr}`
            : `คำตอบในรูปอย่างต่ำคือ ${ansStr}`,
        ],
        explanationTh: `(${n1} + ${n2})/${denom} = ${sum}/${denom}${g > 1 ? ` = ${ansStr}` : ''}`,
      };
    }
    if (pattern === 1) {
      const pairs: Array<[number, number, number]> = [
        [1, 4, 0.25],
        [3, 4, 0.75],
        [1, 5, 0.2],
        [2, 5, 0.4],
        [4, 5, 0.8],
        [3, 10, 0.3],
        [7, 10, 0.7],
        [9, 20, 0.45],
        [3, 20, 0.15],
        [7, 20, 0.35],
        [11, 25, 0.44],
        [6, 25, 0.24],
        [9, 25, 0.36],
        [1, 2, 0.5],
      ];
      const [num, den, dec] = pairs[index % pairs.length]!;
      const mult = 100 / den;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, dec, [
        Number((num / 10).toFixed(2)),
        Number((dec + 0.1).toFixed(2)),
        Number(Math.max(0.05, dec - 0.15).toFixed(2)),
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `เศษส่วน ${num}/${den} เมื่อเขียนในรูปทศนิยมตรงกับข้อใด?`,
        visualCueTh: 'ทำตัวส่วนให้เป็น 10 หรือ 100 โดยคูณทั้งเศษและส่วนด้วยจำนวนเดียวกัน',
        choices,
        correctIndex,
        hints: [
          `มองหาตัวเลขที่คูณ ${den} แล้วได้ 100 → คือ ${mult}`,
          `คูณทั้งเศษและส่วนด้วย ${mult}: (${num}×${mult})/(${den}×${mult}) = ${num * mult}/100`,
          `${num * mult} ส่วน 100 เขียนเป็นทศนิยมได้ ${dec}`,
        ],
        explanationTh: `${num}/${den} = ${num * mult}/100 = ${dec}`,
      };
    }
    if (pattern === 2) {
      const den = pickOne(rng, [3, 4, 5, 6, 8]);
      const num = randInt(rng, 1, den - 1);
      const mult = randInt(rng, 4, 15);
      const total = den * mult;
      const ans = num * mult;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, ans, [
        ans + mult,
        Math.max(1, ans - mult),
        total - ans,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `${num}/${den} ของ ${total} เท่ากับเท่าไร?`,
        visualCueTh: 'คำว่า "ของ" ในคณิตศาสตร์คือการคูณ: นำจำนวนทั้งหมดหารตัวส่วน แล้วคูณตัวเศษ',
        choices,
        correctIndex,
        hints: [
          `แบ่ง ${total} ออกเป็น ${den} ส่วนเท่าๆ กันก่อน`,
          `1 ส่วน = ${total} ÷ ${den} = ${mult}`,
          `ต้องการ ${num} ส่วน จึงนำ ${num} × ${mult} = ${ans}`,
        ],
        explanationTh: `(${num}/${den}) × ${total} = ${num} × (${total} ÷ ${den}) = ${num} × ${mult} = ${ans}`,
      };
    }
    if (pattern === 3) {
      const a = randInt(rng, 12, 85) / 10;
      const b = randInt(rng, 11, 65) / 10;
      const isAdd = index % 2 === 0;
      const x = isAdd ? a : Math.max(a, b) + 1.2;
      const y = isAdd ? b : Math.min(a, b);
      const ans = Number((isAdd ? x + y : x - y).toFixed(2));
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, ans, [
        Number((ans + 0.5).toFixed(2)),
        Number(Math.max(0.1, ans - 0.5).toFixed(2)),
        Number((ans + 1).toFixed(2)),
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `หาผลลัพธ์ของ ${x.toFixed(1)} ${isAdd ? '+' : '−'} ${y.toFixed(1)} เท่ากับข้อใด?`,
        visualCueTh: 'ตั้งจุดทศนิยมให้ตรงกันในแนวตั้ง แล้วบวกหรือลบเหมือนจำนวนนับปกติ',
        choices,
        correctIndex,
        hints: [
          'วางจุดทศนิยมของตัวตั้งและตัวบวก/ตัวลบให้ตรงกันเป๊ะ',
          `คิดหลักส่วนสิบหลังจุดก่อน แล้วค่อยคิดจำนวนเต็มหน้าจุด`,
          `${x.toFixed(1)} ${isAdd ? '+' : '−'} ${y.toFixed(1)} = ${ans}`,
        ],
        explanationTh: `ตั้งจุดทศนิยมให้ตรงกันจะได้ ${x.toFixed(1)} ${isAdd ? '+' : '−'} ${y.toFixed(1)} = ${ans}`,
      };
    }
    const baseDen = pickOne(rng, [2, 3, 4, 5]);
    const bigDen = baseDen * 2;
    const n1 = randInt(rng, 1, baseDen - 1);
    const n2 = randInt(rng, 1, Math.max(1, bigDen - n1 * 2 - 1));
    const sumNum = n1 * 2 + n2;
    const g = gcd(sumNum, bigDen);
    const ansStr = `${sumNum / g}/${bigDen / g}`;
    const { choices, correctIndex } = buildUniqueChoices(rng, ansStr, [
      `${n1 + n2}/${baseDen + bigDen}`,
      `${n1 + n2}/${bigDen}`,
      `${sumNum + 1}/${bigDen}`,
    ]);
    return {
      id,
      stageId,
      levelTag,
      promptTh: `หาผลบวกของ ${n1}/${baseDen} + ${n2}/${bigDen} เท่ากับข้อใด?`,
      visualCueTh: `ทำตัวส่วนให้เท่ากันเป็น ${bigDen} ก่อน แล้วจึงนำตัวเศษมาบวกกัน`,
      choices,
      correctIndex,
      hints: [
        `สังเกตว่า ${bigDen} เป็น 2 เท่าของ ${baseDen}`,
        `แปลง ${n1}/${baseDen} = (${n1}×2)/(${baseDen}×2) = ${n1 * 2}/${bigDen}`,
        `นำมาบวกกัน: ${n1 * 2}/${bigDen} + ${n2}/${bigDen} = ${sumNum}/${bigDen}${g > 1 ? ` = ${ansStr}` : ''}`,
      ],
      explanationTh: `แปลง ${n1}/${baseDen} = ${n1 * 2}/${bigDen} แล้วบวกกับ ${n2}/${bigDen} ได้ ${ansStr}`,
    };
  }

  if (stageId === 'stage_3') {
    const pattern = index % 5;
    if (pattern === 0) {
      const pct = pickOne(rng, [10, 15, 20, 25, 30, 40, 50, 60, 75]);
      const base = pickOne(rng, [40, 60, 80, 100, 120, 160, 200, 240, 300, 400]);
      const ans = (pct * base) / 100;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, ans, [
        ans + 10,
        Math.max(2, ans - 10),
        Math.round(base - ans),
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `ร้อยละ ${pct} (${pct}%) ของ ${base} เท่ากับเท่าไร?`,
        visualCueTh: `สูตรจำง่าย: (${pct} ÷ 100) × ${base}`,
        choices,
        correctIndex,
        hints: [
          `เปลี่ยน ${pct}% เป็นเศษส่วนคือ ${pct}/100`,
          `ตั้งการคำนวณ: (${pct} × ${base}) ÷ 100`,
          `${pct} × ${base} = ${pct * base} หารด้วย 100 ได้ ${ans}`,
        ],
        explanationTh: `${pct}% ของ ${base} = (${pct}/100) × ${base} = ${ans}`,
      };
    }
    if (pattern === 1) {
      const price = pickOne(rng, [200, 300, 400, 500, 600, 800, 1000]);
      const disc = pickOne(rng, [10, 15, 20, 25, 30, 40]);
      const saved = (price * disc) / 100;
      const pay = price - saved;
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        pay,
        [saved, pay + 20, Math.max(20, pay - 20)],
        ' บาท'
      );
      return {
        id,
        stageId,
        levelTag,
        promptTh: `กระเป๋าราคาป้าย ${price} บาท ร้านลดราคาให้ ${disc}% ผู้ซื้อต้องจ่ายเงินกี่บาท?`,
        visualCueTh: 'ราคาที่ต้องจ่าย = ราคาป้าย − ส่วนลด (ระวังอย่าตอบแค่ตัวเลขส่วนลด!)',
        choices,
        correctIndex,
        hints: [
          `หาส่วนลดก่อน: ${disc}% ของ ${price} บาท`,
          `ส่วนลด = (${disc}/100) × ${price} = ${saved} บาท`,
          `นำราคาป้ายลบส่วนลด: ${price} − ${saved} = ${pay} บาท`,
        ],
        explanationTh: `ลดราคา ${saved} บาท ดังนั้นต้องจ่ายเงิน ${price} − ${saved} = ${pay} บาท`,
      };
    }
    if (pattern === 2) {
      const unitPrice = randInt(rng, 8, 25);
      const q1 = randInt(rng, 2, 6);
      const q2 = q1 + randInt(rng, 2, 7);
      const p1 = unitPrice * q1;
      const ans = unitPrice * q2;
      const item = pickOne(rng, SHOP_ITEMS);
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        ans,
        [ans + unitPrice, Math.max(5, ans - unitPrice), p1 + q2],
        ' บาท'
      );
      return {
        id,
        stageId,
        levelTag,
        promptTh: `ซื้อ${item.name} ${q1} ${item.unit} ราคา ${p1} บาท ถ้าซื้อ${item.name}ชนิดเดียวกัน ${q2} ${item.unit} ต้องจ่ายเงินกี่บาท?`,
        visualCueTh: 'บัญญัติไตรยางศ์ 2 ขั้น: หาราคา 1 ชิ้นก่อน แล้วค่อยคูณจำนวนที่ต้องการ',
        choices,
        correctIndex,
        hints: [
          `หาราคาต่อ 1 ${item.unit} ก่อน โดยนำ ${p1} ÷ ${q1}`,
          `1 ${item.unit} ราคา ${p1} ÷ ${q1} = ${unitPrice} บาท`,
          `ซื้อ ${q2} ${item.unit} ราคา ${q2} × ${unitPrice} = ${ans} บาท`,
        ],
        explanationTh: `ราคาต่อ ${item.unit} = ${p1} ÷ ${q1} = ${unitPrice} บาท ดังนั้น ${q2} ${item.unit} ราคา ${ans} บาท`,
      };
    }
    if (pattern === 3) {
      const total = pickOne(rng, [20, 25, 40, 50]);
      const step = 100 / total;
      const score = randInt(rng, Math.ceil(total * 0.4), total - 2);
      const pct = Math.round(score * step);
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        pct,
        [pct + 5, Math.max(5, pct - 5), score],
        '%'
      );
      return {
        id,
        stageId,
        levelTag,
        promptTh: `นักเรียนทำข้อสอบได้ ${score} คะแนน จากคะแนนเต็ม ${total} คะแนน คิดเป็นร้อยละเท่าไร?`,
        visualCueTh: 'ร้อยละ = (คะแนนที่ได้ ÷ คะแนนเต็ม) × 100',
        choices,
        correctIndex,
        hints: [
          `ตั้งเศษส่วนคะแนนที่ได้ต่อคะแนนเต็ม: ${score}/${total}`,
          `คูณด้วย 100 เพื่อเทียบเป็นร้อยละ: (${score} ÷ ${total}) × 100`,
          `${score} × ${step} = ${pct}%`,
        ],
        explanationTh: `(${score}/${total}) × 100 = ${pct}%`,
      };
    }
    const cost = pickOne(rng, [100, 200, 300, 400, 500, 600]);
    const profitPct = pickOne(rng, [10, 15, 20, 25, 30]);
    const profit = (cost * profitPct) / 100;
    const sell = cost + profit;
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      sell,
      [cost - profit, profit, sell + 20],
      ' บาท'
    );
    return {
      id,
      stageId,
      levelTag,
      promptTh: `แม่ค้าซื้อผลไม้ต้นทุน ${cost} บาท ต้องการขายให้ได้กำไร ${profitPct}% ต้องตั้งราคาขายกี่บาท?`,
      visualCueTh: 'ราคาขาย = ต้นทุน + กำไร',
      choices,
      correctIndex,
      hints: [
        `คำนวณเงินกำไรก่อน: ${profitPct}% ของ ${cost} บาท`,
        `กำไร = (${profitPct}/100) × ${cost} = ${profit} บาท`,
        `ราคาขาย = ${cost} + ${profit} = ${sell} บาท`,
      ],
      explanationTh: `กำไร ${profit} บาท รวมกับต้นทุน ${cost} บาท ต้องขายราคา ${sell} บาท`,
    };
  }

  if (stageId === 'stage_4') {
    const pattern = index % 5;
    if (pattern === 0) {
      const x = randInt(rng, 6, 35);
      const a = randInt(rng, 9, 45);
      const b = x + a;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, x, [
        b + a,
        x + 2,
        Math.max(1, x - 3),
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `ถ้า x + ${a} = ${b} แล้ว ค่าของ x เท่ากับเท่าไร?`,
        visualCueTh: `หลักตาชั่งสมการ: ลบ ${a} ออกทั้งสองฝั่งเพื่อให้เหลือ x ตัวเดียว`,
        choices,
        correctIndex,
        hints: [
          `ฝั่งซ้ายมี +${a} ติดอยู่กับ x ต้องกำจัดออกด้วยวิธีตรงข้าม (ลบออก)`,
          `x = ${b} − ${a}`,
          `${b} − ${a} = ${x} (ตรวจคำตอบ: ${x} + ${a} = ${b})`,
        ],
        explanationTh: `ย้าย +${a} ไปลบฝั่งขวา: x = ${b} − ${a} = ${x}`,
      };
    }
    if (pattern === 1) {
      const m = randInt(rng, 2, 7);
      const x = randInt(rng, 3, 18);
      const b = randInt(rng, 4, 25);
      const c = m * x + b;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, x, [
        x + 1,
        Math.max(1, x - 1),
        x + 3,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `แก้สมการ ${m}x + ${b} = ${c} ค่าของ x คือข้อใด?`,
        visualCueTh: `ทำ 2 ขั้น: ขั้นที่ 1 ลบ ${b} ทั้งสองฝั่ง · ขั้นที่ 2 หารด้วย ${m}`,
        choices,
        correctIndex,
        hints: [
          `กำจัดตัวบวก +${b} ก่อน โดยนำ ${c} − ${b}`,
          `${m}x = ${c - b}`,
          `หารด้วย ${m} ทั้งสองฝั่ง: x = ${c - b} ÷ ${m} = ${x}`,
        ],
        explanationTh: `${m}x = ${c} − ${b} = ${c - b} ดังนั้น x = ${c - b} ÷ ${m} = ${x}`,
      };
    }
    if (pattern === 2) {
      const m = randInt(rng, 2, 6);
      const x = randInt(rng, 5, 16);
      const b = randInt(rng, 3, 15);
      const c = m * x - b;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, x, [
        x + 2,
        Math.max(1, x - 2),
        Math.round((c - b) / m) || x + 3,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `แก้สมการ ${m}x − ${b} = ${c} ค่าของ x เท่ากับข้อใด?`,
        visualCueTh: `ฝั่งซ้ายมี −${b} → บวก ${b} เข้าทั้งสองฝั่งก่อน แล้วจึงหารด้วย ${m}`,
        choices,
        correctIndex,
        hints: [
          `บวก ${b} ทั้งสองฝั่งเพื่อหักล้าง −${b}`,
          `${m}x = ${c} + ${b} = ${c + b}`,
          `หารด้วย ${m}: x = ${c + b} ÷ ${m} = ${x}`,
        ],
        explanationTh: `${m}x = ${c} + ${b} = ${c + b} ดังนั้น x = ${c + b} ÷ ${m} = ${x}`,
      };
    }
    if (pattern === 3) {
      const start = randInt(rng, 3, 25);
      const step = randInt(rng, 3, 11);
      const seq = [start, start + step, start + step * 2, start + step * 3];
      const ans = start + step * 4;
      const { choices, correctIndex } = buildUniqueNumericChoices(rng, ans, [
        ans + step,
        ans - 1,
        ans + 2,
      ]);
      return {
        id,
        stageId,
        levelTag,
        promptTh: `พิจารณาแบบรูปจำนวน: ${seq.join(', ')}, ___ จำนวนถัดไปคือข้อใด?`,
        visualCueTh: 'หาผลต่างระหว่างจำนวนที่อยู่ติดกัน เพื่อดูกฎการเพิ่มขึ้น',
        choices,
        correctIndex,
        hints: [
          `ลองลบเลขคู่ติดกัน: ${seq[1]} − ${seq[0]} = ?`,
          `แบบรูปนี้เพิ่มขึ้นทีละ ${step} อย่างสม่ำเสมอ`,
          `จำนวนถัดไป = ${seq[3]} + ${step} = ${ans}`,
        ],
        explanationTh: `แบบรูปเพิ่มทีละ ${step} ดังนั้นจำนวนถัดไปคือ ${seq[3]} + ${step} = ${ans}`,
      };
    }
    const mult = pickOne(rng, [2, 3, 4]);
    const younger = randInt(rng, 10, 45);
    const total = younger * (mult + 1);
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      younger,
      [younger * mult, Math.round(total / mult), younger + 5],
      ' บาท'
    );
    return {
      id,
      stageId,
      levelTag,
      promptTh: `พี่มีเงินเป็น ${mult} เท่าของน้อง ถ้ารวมเงินของพี่และน้องได้ ${total} บาท น้องมีเงินกี่บาท?`,
      visualCueTh: `ให้น้องมี x บาท พี่จะมี ${mult}x บาท รวมกันเป็น ${mult + 1}x = ${total}`,
      choices,
      correctIndex,
      hints: [
        `สมมติให้น้องมีเงิน x บาท พี่จะมี ${mult}x บาท`,
        `ตั้งสมการ: x + ${mult}x = ${total} → ${mult + 1}x = ${total}`,
        `แก้สมการ: x = ${total} ÷ ${mult + 1} = ${younger} บาท`,
      ],
      explanationTh: `รวมกันคิดเป็น ${mult + 1} ส่วนเท่ากัน ดังนั้น 1 ส่วน (เงินน้อง) = ${total} ÷ ${mult + 1} = ${younger} บาท`,
    };
  }

  // stage_5: Geometry (Area, Perimeter, Triangle, Angles, Volume)
  const pattern = index % 5;
  if (pattern === 0) {
    const w = randInt(rng, 4, 14);
    const l = w + randInt(rng, 2, 10);
    const area = w * l;
    const perim = 2 * (w + l);
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      area,
      [perim, area + w, Math.max(4, area - l)],
      ' ตร.ซม.'
    );
    return {
      id,
      stageId,
      levelTag,
      promptTh: `รูปสี่เหลี่ยมผืนผ้ากว้าง ${w} ซม. ยาว ${l} ซม. มีพื้นที่กี่ตารางเซนติเมตร?`,
      visualCueTh: 'พื้นที่สี่เหลี่ยมผืนผ้า = กว้าง × ยาว (อย่าสับสนกับเส้นรอบรูป!)',
      choices,
      correctIndex,
      hints: [
        'พื้นที่คือจำนวนตาราง 1×1 ซม. ทั้งหมดที่อยู่ด้านในรูป',
        `ตั้งสูตร: กว้าง × ยาว = ${w} × ${l}`,
        `${w} × ${l} = ${area} ตารางเซนติเมตร`,
      ],
      explanationTh: `พื้นที่สี่เหลี่ยมผืนผ้า = กว้าง × ยาว = ${w} × ${l} = ${area} ตร.ซม.`,
    };
  }
  if (pattern === 1) {
    const w = randInt(rng, 5, 16);
    const l = w + randInt(rng, 3, 12);
    const perim = 2 * (w + l);
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      perim,
      [w + l, w * l, perim + 4],
      ' ซม.'
    );
    return {
      id,
      stageId,
      levelTag,
      promptTh: `สนามรูปสี่เหลี่ยมผืนผ้ากว้าง ${w} ซม. ยาว ${l} ซม. มีความยาวรอบรูปกี่เซนติเมตร?`,
      visualCueTh: 'เส้นรอบรูปสี่เหลี่ยมผืนผ้า = 2 × (กว้าง + ยาว)',
      choices,
      correctIndex,
      hints: [
        'รูปสี่เหลี่ยมผืนผ้ามีด้านกว้าง 2 ด้าน และด้านยาว 2 ด้าน',
        `นำกว้าง + ยาว ก่อน: ${w} + ${l} = ${w + l} ซม.`,
        `คูณด้วย 2: 2 × ${w + l} = ${perim} ซม.`,
      ],
      explanationTh: `ความยาวรอบรูป = 2 × (${w} + ${l}) = 2 × ${w + l} = ${perim} ซม.`,
    };
  }
  if (pattern === 2) {
    const b = randInt(rng, 3, 12) * 2;
    const h = randInt(rng, 4, 15);
    const area = (b * h) / 2;
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      area,
      [b * h, area + b, Math.max(2, area - h)],
      ' ตร.ซม.'
    );
    return {
      id,
      stageId,
      levelTag,
      promptTh: `รูปสามเหลี่ยมมีฐานยาว ${b} ซม. และสูง ${h} ซม. มีพื้นที่กี่ตารางเซนติเมตร?`,
      visualCueTh: 'พื้นที่สามเหลี่ยม = 1/2 × ฐาน × สูง (ครึ่งหนึ่งของสี่เหลี่ยม!)',
      choices,
      correctIndex,
      hints: [
        'อย่าลืมคูณ 1/2 (หรือหาร 2) สำหรับรูปสามเหลี่ยม',
        `ตั้งสูตร: (1/2) × ${b} × ${h}`,
        `${b} ÷ 2 = ${b / 2} แล้วคูณ ${h} ได้ ${area} ตร.ซม.`,
      ],
      explanationTh: `พื้นที่สามเหลี่ยม = 1/2 × ${b} × ${h} = ${area} ตร.ซม.`,
    };
  }
  if (pattern === 3) {
    const a1 = randInt(rng, 30, 85);
    const a2 = randInt(rng, 25, 130 - a1);
    const a3 = 180 - a1 - a2;
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      a3,
      [a1 + a2, a3 + 10, Math.max(5, a3 - 10)],
      '°'
    );
    return {
      id,
      stageId,
      levelTag,
      promptTh: `รูปสามเหลี่ยมรูปหนึ่งมีมุมภายในสองมุมกาง ${a1}° และ ${a2}° มุมที่สามจะกางกี่องศา?`,
      visualCueTh: 'มุมภายในทั้ง 3 มุมของรูปสามเหลี่ยมรวมกันได้ 180° เสมอ!',
      choices,
      correctIndex,
      hints: [
        'จำกฎเหล็ก: มุม 1 + มุม 2 + มุม 3 = 180°',
        `รวมสองมุมที่รู้ก่อน: ${a1}° + ${a2}° = ${a1 + a2}°`,
        `มุมที่สาม = 180° − ${a1 + a2}° = ${a3}°`,
      ],
      explanationTh: `มุมภายในสามเหลี่ยมรวมได้ 180° ดังนั้นมุมที่สาม = 180 − (${a1} + ${a2}) = ${a3}°`,
    };
  }
  const w = randInt(rng, 3, 9);
  const l = randInt(rng, 4, 12);
  const h = randInt(rng, 2, 8);
  const vol = w * l * h;
  const { choices, correctIndex } = buildUniqueNumericChoices(
    rng,
    vol,
    [w + l + h, w * l, vol + w * l],
    ' ลบ.ซม.'
  );
  return {
    id,
    stageId,
    levelTag,
    promptTh: `กล่องทรงสี่เหลี่ยมมุมฉากกว้าง ${w} ซม. ยาว ${l} ซม. สูง ${h} ซม. มีปริมาตรกี่ลูกบาศก์เซนติเมตร?`,
    visualCueTh: 'ปริมาตรทรงสี่เหลี่ยมมุมฉาก = กว้าง × ยาว × สูง',
    choices,
    correctIndex,
    hints: [
      'หาพื้นที่ฐานก่อน (กว้าง × ยาว) แล้วค่อยคูณความสูง',
      `พื้นที่ฐาน = ${w} × ${l} = ${w * l} ตร.ซม.`,
      `ปริมาตร = ${w * l} × ${h} = ${vol} ลบ.ซม.`,
    ],
    explanationTh: `ปริมาตร = กว้าง × ยาว × สูง = ${w} × ${l} × ${h} = ${vol} ลบ.ซม.`,
  };
}

/* ==================== P4 (ป.4) GRADE-LEVEL QUESTION SETS ====================
 * เด็ก ป.4 ใช้ชุดข้อระดับ ป.4 แยกจากชุดเตรียมสอบเข้า ม.1 ของ ป.5/ป.6
 * เหตุผล: ชุดเดิมไม่มีเงื่อนไขชั้นเลย ทุกชั้นได้ข้อชุดเดียวกัน (พื้นฐานง่าย /
 * ฝึกคล่อง / ท้าทาย ม.1 เกณฑ์ผ่าน 75%) หัวข้ออย่างร้อยละ สมการ เซลล์
 * ความหนาแน่น และ 4 Tenses เกินหลักสูตร ป.4 เด็ก ป.4 จึงผ่านแล็บภาพ 3 ตัว
 * แต่ติดด่านเควส 5 ด่าน ค้างที่ 3/8
 * ชุด ป.4 คงโครงเดิมทุกอย่าง: 3 แล็บ + 5 ด่านบังคับ = 8 หน่วย เกณฑ์ผ่าน
 * 75% เท่าเดิม ด่านพิเศษ 6-10 ใช้หัวข้อเดียวกับด่านหลัก 1-5 (coreStageId)
 * แต่เป็นข้อระดับ ป.4 เช่นกัน ตัวสร้างเป็น deterministic จาก (stageId,
 * count, seed, gradeLevel) ฝั่ง client และ server จึงได้ชุดเดียวกันเป๊ะ
 */

export type FunLabGradeLevel = 'P4' | 'P5' | 'P6';

export function normalizeFunLabGradeLevel(raw: unknown): FunLabGradeLevel {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'P4' || s === 'ป.4' || s === 'ป4' || s === '4') return 'P4';
  if (s === 'P5' || s === 'ป.5' || s === 'ป5' || s === '5') return 'P5';
  return 'P6';
}

export type FunLabSubjectKey = 'math' | 'english' | 'science';

export interface FunLabP4StageTitle {
  titleTh: string;
  shortTitleTh: string;
  subtitleTh: string;
}

const P4_STAGE_TITLES: Record<FunLabSubjectKey, readonly FunLabP4StageTitle[]> = {
  math: [
    { titleTh: 'ด่าน 1 · คิดเลขและโจทย์ปัญหา (ระดับ ป.4)', shortTitleTh: 'คิดเลข ป.4', subtitleTh: 'บวก ลบ คูณ หาร และโจทย์ปัญหาในชีวิตประจำวัน ตัวเลขไม่เกินหลักหมื่น' },
    { titleTh: 'ด่าน 2 · เศษส่วนและทศนิยม (ระดับ ป.4)', shortTitleTh: 'เศษส่วน ป.4', subtitleTh: 'เศษส่วนตัวส่วนเท่ากัน เศษส่วนเท่ากัน และทศนิยมหนึ่งตำแหน่ง' },
    { titleTh: 'ด่าน 3 · เงิน เวลา และการวัด (ระดับ ป.4)', shortTitleTh: 'เงิน เวลา การวัด', subtitleTh: 'ทอนเงิน อ่านเวลา และแปลงหน่วยความยาว น้ำหนัก ปริมาตรที่ใช้ทุกวัน' },
    { titleTh: 'ด่าน 4 · แบบรูปและโจทย์ปัญหา 2 ขั้น (ระดับ ป.4)', shortTitleTh: 'แบบรูป ป.4', subtitleTh: 'มองแบบรูปจำนวน หาจำนวนที่หายไป และแก้โจทย์ปัญหาสองขั้นตอน' },
    { titleTh: 'ด่าน 5 · มุม พื้นที่ และเส้นรอบรูป (ระดับ ป.4)', shortTitleTh: 'เรขาคณิต ป.4', subtitleTh: 'ชนิดของมุม พื้นที่และเส้นรอบรูปสี่เหลี่ยมมุมฉาก และเส้นขนาน' },
  ],
  english: [
    { titleTh: 'ด่าน 1 · a / an และคำนามรอบตัว (ระดับ ป.4)', shortTitleTh: 'a/an ป.4', subtitleTh: 'คำศัพท์ใกล้ตัว a/an และคำนามพหูพจน์เติม s/es' },
    { titleTh: 'ด่าน 2 · is / are และสรรพนาม (ระดับ ป.4)', shortTitleTh: 'is/are ป.4', subtitleTh: 'I am, She is, They are และ have/has ในประโยคสั้น ๆ' },
    { titleTh: 'ด่าน 3 · กิจวัตรประจำวันและ can (ระดับ ป.4)', shortTitleTh: 'กิจวัตร ป.4', subtitleTh: 'บอกกิจวัตรประจำวันและสิ่งที่ทำได้ด้วย can' },
    { titleTh: 'ด่าน 4 · ตำแหน่งและคำถามง่าย ๆ (ระดับ ป.4)', shortTitleTh: 'ตำแหน่ง ป.4', subtitleTh: 'in, on, under, behind และคำถาม What / Where / Who / How' },
    { titleTh: 'ด่าน 5 · บทสนทนาในห้องเรียน (ระดับ ป.4)', shortTitleTh: 'บทสนทนา ป.4', subtitleTh: 'ทักทาย ขอบคุณ ขออนุญาต และประโยคที่ใช้ในห้องเรียนทุกวัน' },
  ],
  science: [
    { titleTh: 'ด่าน 1: พืชและสัตว์รอบตัว (ระดับ ป.4)', shortTitleTh: 'พืชและสัตว์', subtitleTh: 'ส่วนต่าง ๆ ของพืช และกลุ่มสัตว์ที่พบรอบตัวเรา' },
    { titleTh: 'ด่าน 2: ร่างกาย อาหาร และสิ่งแวดล้อม (ระดับ ป.4)', shortTitleTh: 'ร่างกายและอาหาร', subtitleTh: 'อาหาร 5 หมู่ อวัยวะสำคัญ และการดูแลสิ่งแวดล้อมใกล้ตัว' },
    { titleTh: 'ด่าน 3: วัสดุและสถานะของสสาร (ระดับ ป.4)', shortTitleTh: 'วัสดุและสสาร', subtitleTh: 'ของแข็ง ของเหลว แก๊ส และสมบัติของวัสดุที่ใช้ทุกวัน' },
    { titleTh: 'ด่าน 4: แรง แสง และเงา (ระดับ ป.4)', shortTitleTh: 'แรง แสง เงา', subtitleTh: 'แรงโน้มถ่วง แม่เหล็ก แหล่งกำเนิดแสง และการเกิดเงา' },
    { titleTh: 'ด่าน 5: ดวงอาทิตย์ โลก และดวงจันทร์ (ระดับ ป.4)', shortTitleTh: 'โลกและดวงจันทร์', subtitleTh: 'กลางวันกลางคืน การโคจร และข้างขึ้นข้างแรมเบื้องต้น' },
  ],
};

/** ชื่อด่านระดับ ป.4 สำหรับแสดงผล (ด่านพิเศษ 6-10 ใช้หัวข้อเดียวกับด่านหลัก) */
export function getFunLabP4StageTitle(
  subject: FunLabSubjectKey,
  stageId: string
): FunLabP4StageTitle {
  const core = coreStageId(stageId);
  const idx = Math.min(4, Math.max(0, Number(core.replace('stage_', '')) - 1));
  const base = P4_STAGE_TITLES[subject][idx]!;
  const n = Number(stageId.replace('stage_', ''));
  if (n >= 6 && n <= 10) {
    return {
      ...base,
      titleTh: base.titleTh.replace(/^ด่าน \d+/, `ด่านพิเศษ ${n}`),
    };
  }
  return base;
}

/** [โจทย์, คำตอบถูก, ตัวลวง1, ตัวลวง2, ตัวลวง3, คำใบ้หลัก, คำอธิบาย] */
type P4Seed = readonly [string, string, string, string, string, readonly [string, string, string], string];

function p4SeedToQuestion(
  seed: P4Seed,
  rng: () => number,
  cueTh: string
): { promptTh: string; visualCueTh: string; choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3; hints: [string, string, string]; explanationTh: string } {
  const { choices, correctIndex } = buildUniqueChoices(rng, seed[1], [seed[2], seed[3], seed[4]]);
  return {
    promptTh: seed[0],
    visualCueTh: cueTh,
    choices,
    correctIndex,
    hints: [seed[5][0], seed[5][1], seed[5][2]],
    explanationTh: seed[6],
  };
}

type P4RawQuestion = ReturnType<typeof p4SeedToQuestion>;

/**
 * ประกอบชุดข้อ ป.4: ข้อคัดสรร 10 ข้อแรก (สุ่มลำดับตาม seed) แล้วเติมด้วย
 * ตัวสร้างเสริมจนครบจำนวนที่เลือก (10/20/30/40) โดยไม่ซ้ำโจทย์
 */
function buildP4RawQuestions(params: {
  subject: FunLabSubjectKey;
  stageId: string;
  count: FunLabQuestionCount;
  seed: number;
  seeds: readonly P4Seed[];
  generateExtra: (index: number, rng: () => number) => P4RawQuestion;
}): P4RawQuestion[] {
  const rng = createRng(`${params.subject}:${params.stageId}:p4:${params.seed}`);
  const cueTh = `🌱 ${getFunLabP4StageTitle(params.subject, params.stageId).shortTitleTh} · ระดับ ป.4`;
  const shuffledSeeds = shuffleWithRng(rng, params.seeds);
  const result: P4RawQuestion[] = [];
  const seenPrompts = new Set<string>();
  for (const s of shuffledSeeds) {
    if (result.length >= params.count) break;
    if (seenPrompts.has(s[0])) continue;
    seenPrompts.add(s[0]);
    result.push(p4SeedToQuestion(s, rng, cueTh));
  }
  let idx = 0;
  let safety = 0;
  while (result.length < params.count && safety < 600) {
    safety += 1;
    const candidate = params.generateExtra(idx, rng);
    idx += 1;
    if (!seenPrompts.has(candidate.promptTh)) {
      seenPrompts.add(candidate.promptTh);
      result.push(candidate);
    }
  }
  return result;
}

/* ---------- คณิต ป.4: ข้อคัดสรร ---------- */

const P4_MATH_SEEDS: Record<string, readonly P4Seed[]> = {
  stage_1: [
    ['245 + 378 เท่ากับเท่าไร?', '623', '613', '633', '523', ['บวกเลขสามหลักให้เริ่มจากหลักหน่วย เพราะอาจมีตัวทดไปหลักถัดไป', 'หลักหน่วย 5 + 8 เกินสิบ จึงเขียนหลักหน่วยของผลนั้นและทดไปหลักสิบ จากนั้นบวกหลักสิบพร้อมตัวทด', 'เหลือบวกหลักร้อย 2 กับ 3 พร้อมตัวทดจากหลักสิบ ลองทำขั้นสุดท้ายเองแล้วเทียบตัวเลือก'], '245 + 378 = 623'],
    ['900 − 456 เท่ากับเท่าไร?', '444', '454', '434', '544', ['จุดยากคือหลักหน่วยและหลักสิบของ 900 เป็นศูนย์ จึงต้องยืมข้ามหลัก', 'ยืมจากหลักร้อยมาให้หลักสิบก่อน แล้วจึงยืมต่อให้หลักหน่วย จากนั้นลบหลักหน่วยและหลักสิบด้วยค่าที่ลดลงแล้ว', 'เหลือลบหลักร้อยที่ถูกยืมไปแล้วกับ 4 ลองลบเองแล้วเทียบตัวเลือก'], '900 − 456 = 444'],
    ['24 × 6 เท่ากับเท่าไร?', '144', '124', '154', '120', ['แยกตัวตั้งสองหลักเป็นหลักสิบกับหลักหน่วย จะคูณง่ายกว่าคูณตรง ๆ', 'แยก 24 เป็น 20 กับ 4 แล้วคูณแต่ละส่วนด้วย 6', 'เหลือนำผลคูณของสองส่วนมาบวกกัน ลองบวกเองแล้วเทียบตัวเลือก'], '24 × 6 = 120 + 24 = 144'],
    ['96 ÷ 8 เท่ากับเท่าไร?', '12', '11', '13', '14', ['การหารข้อนี้คิดย้อนด้วยสูตรคูณแม่ 8 ได้', 'แบ่ง 96 เป็นสองส่วนที่หารด้วย 8 ลงตัว เช่น ส่วนแรกใช้ 80 แล้วดูส่วนที่เหลือ', 'เหลือหาว่าแต่ละส่วนได้กี่เท่า แล้วรวมจำนวนเท่าทั้งสองส่วนเข้าด้วยกัน ลองทำเองแล้วเทียบตัวเลือก'], '8 × 12 = 96 ดังนั้น 96 ÷ 8 = 12'],
    ['มีลูกแก้ว 5 ถุง ถุงละ 12 ลูก แบ่งให้เพื่อน 4 คนเท่า ๆ กัน คนละกี่ลูก?', '15 ลูก', '12 ลูก', '16 ลูก', '20 ลูก', ['โจทย์มีสองขั้น ต้องรู้จำนวนลูกแก้วทั้งหมดก่อนจึงแบ่งให้เพื่อนได้', 'หาจำนวนทั้งหมดจาก 5 ถุง ถุงละ 12 ลูก ด้วยการคูณ', 'เหลือนำจำนวนทั้งหมดที่ได้ไปหารแบ่งให้เพื่อน 4 คนเท่า ๆ กัน ลองหารเองแล้วเทียบตัวเลือก'], 'ทั้งหมด 5 × 12 = 60 ลูก แบ่ง 4 คน คนละ 60 ÷ 4 = 15 ลูก'],
    ['3,405 อ่านว่าอย่างไร?', 'สามพันสี่ร้อยห้า', 'สามพันสี่สิบห้า', 'สามร้อยสี่สิบห้า', 'สามพันสี่ร้อยห้าสิบ', ['อ่านตามค่าประจำหลักจากซ้ายไปขวา และสังเกตหลักที่มีเลขศูนย์เป็นพิเศษ', '3 อยู่หลักพัน 4 อยู่หลักร้อย ส่วน 0 อยู่หลักสิบจึงไม่ออกเสียงหลักสิบ และ 5 อยู่หลักหน่วย', 'เหลือเรียงคำอ่านตามลำดับพัน ร้อย หน่วย แล้วเทียบตัวเลือกที่ไม่มีคำว่าสิบแทรกอยู่'], '3,405 อ่านว่า สามพันสี่ร้อยห้า'],
    ['จำนวนใดมากที่สุด?', '4,098', '4,089', '4,080', '4,008', ['ทุกจำนวนเป็นเลขสี่หลักและขึ้นต้นด้วย 4,0 เหมือนกัน จึงต้องตัดสินที่หลักถัดไป', 'เทียบหลักสิบของแต่ละจำนวนก่อน จำนวนที่มีหลักสิบมากที่สุดจะเป็นจำนวนที่มากที่สุดโดยไม่ต้องดูหลักหน่วย', 'เหลือไล่ดูหลักสิบในตัวเลือกทั้งสี่ แล้วเลือกจำนวนที่หลักสิบสูงกว่าเพื่อน'], 'เทียบหลักสิบ: 4,098 มีหลักสิบเป็น 9 มากที่สุด จึงเป็นจำนวนที่มากที่สุด'],
    ['15 + 27 + 35 เท่ากับเท่าไร?', '77', '67', '87', '72', ['มองหาเลขที่จับคู่บวกกันลงตัว', 'จับคู่ 15 กับ 35 ก่อนเพราะรวมกันเป็นเลขกลม', 'เหลือบวกผลจับคู่กับ 27 ลองบวกเองแล้วเทียบตัวเลือก'], '15 + 35 = 50 แล้ว 50 + 27 = 77'],
    ['ซื้อสมุด 7 เล่ม เล่มละ 9 บาท จ่ายเงิน 100 บาท จะได้เงินทอนกี่บาท?', '37 บาท', '27 บาท', '47 บาท', '63 บาท', ['เงินทอนคือส่วนต่างระหว่างเงินที่จ่ายกับราคาของทั้งหมด จึงต้องหาราคาสมุดก่อน', 'หาค่าสมุดจาก 7 เล่ม เล่มละ 9 บาท ด้วยสูตรคูณแม่ 9', 'เหลือนำค่าสมุดทั้งหมดไปลบออกจาก 100 บาท ลองลบเองแล้วเทียบตัวเลือก'], 'ค่าสมุด 7 × 9 = 63 บาท เงินทอน 100 − 63 = 37 บาท'],
    ['48 ÷ 6 + 5 เท่ากับเท่าไร?', '13', '11', '18', '3', ['โจทย์ระคนมีทั้งหารและบวก ลำดับการทำมีผลต่อคำตอบ', 'ทำการหาร 48 ÷ 6 ก่อน โดยนึกสูตรคูณแม่ 6 ที่ได้ 48', 'เหลือนำผลหารที่ได้ไปบวกกับ 5 ลองบวกเองแล้วเทียบตัวเลือก'], '48 ÷ 6 = 8 แล้ว 8 + 5 = 13'],
  ],
  stage_2: [
    ['2/5 + 1/5 เท่ากับเท่าไร?', '3/5', '3/10', '1/5', '4/5', ['ตัวส่วนเท่ากัน แปลว่าแบ่งเป็นชิ้นขนาดเดียวกัน จึงรวมจำนวนชิ้นได้เลย', 'บวกเฉพาะตัวเศษ 2 กับ 1 ส่วนตัวส่วน 5 คงเดิม ไม่นำมาบวกกัน', 'เหลือหาผลบวกของตัวเศษ แล้วเขียนไว้เหนือตัวส่วนเดิม ลองทำเองแล้วเทียบตัวเลือก'], '2/5 + 1/5 = 3/5'],
    ['7/8 − 3/8 เท่ากับเท่าไร?', '4/8', '4/16', '3/8', '10/8', ['ตัวส่วนเท่ากัน คือชิ้นมีขนาดเท่ากัน การลบจึงเป็นการเอาจำนวนชิ้นออก', 'ลบเฉพาะตัวเศษ 7 กับ 3 ส่วนตัวส่วน 8 คงเดิม ไม่นำมาลบกัน', 'เหลือหาผลลบของตัวเศษ แล้วเขียนไว้เหนือตัวส่วนเดิม ลองทำเองแล้วเทียบตัวเลือก'], '7/8 − 3/8 = 4/8'],
    ['เศษส่วนใดเท่ากับ 1/2?', '3/6', '2/6', '3/5', '4/6', ['เศษส่วนที่เท่ากับครึ่งหนึ่ง ต้องมีตัวเศษเป็นครึ่งหนึ่งของตัวส่วนพอดี', 'ตรวจแต่ละตัวเลือกว่าตัวเศษคูณด้วย 2 แล้วเท่ากับตัวส่วนหรือไม่', 'เหลือไล่ตรวจทีละตัวเลือก แล้วเลือกตัวที่ตัวเศษเป็นครึ่งหนึ่งของตัวส่วน'], '3/6 ตัดทอนด้วย 3 ได้ 1/2'],
    ['3/7 กับ 5/7 จำนวนใดมากกว่า?', '5/7 มากกว่า', '3/7 มากกว่า', 'เท่ากัน', 'บอกไม่ได้', ['ตัวส่วนเท่ากัน แปลว่าชิ้นมีขนาดเท่ากัน จึงเทียบจำนวนชิ้นได้ตรง ๆ', 'เทียบตัวเศษ 3 กับ 5 จำนวนชิ้นที่มากกว่าคือเศษส่วนที่มีค่ามากกว่า', 'เหลือเลือกตัวเลือกที่บอกว่าเศษส่วนซึ่งมีตัวเศษมากกว่าอยู่ฝั่งมากกว่า'], '5 มากกว่า 3 ดังนั้น 5/7 มากกว่า 3/7'],
    ['0.5 + 0.3 เท่ากับเท่าไร?', '0.8', '0.08', '0.53', '0.2', ['ทศนิยมหนึ่งตำแหน่งคือจำนวนส่วนสิบ จึงบวกกันแบบจำนวนเต็มของส่วนสิบได้', 'คิดเป็น 5 ส่วนสิบ บวกกับ 3 ส่วนสิบ โดยจุดทศนิยมยังอยู่ตำแหน่งเดิม', 'เหลือบวก 5 กับ 3 แล้วเขียนผลเป็นทศนิยมหนึ่งตำแหน่ง ลองทำเองแล้วเทียบตัวเลือก'], '0.5 + 0.3 = 0.8'],
    ['1.2 − 0.7 เท่ากับเท่าไร?', '0.5', '0.6', '1.9', '0.4', ['เปลี่ยนทั้งสองจำนวนให้เป็นส่วนสิบก่อน จะลบง่ายและไม่สับสนตำแหน่งจุด', '1.2 คือ 12 ส่วนสิบ และ 0.7 คือ 7 ส่วนสิบ', 'เหลือลบ 12 ส่วนสิบด้วย 7 ส่วนสิบ แล้วเขียนกลับเป็นทศนิยมหนึ่งตำแหน่ง'], '1.2 − 0.7 = 0.5'],
    ['ทศนิยมใดมากที่สุด?', '0.9', '0.09', '0.19', '0.89', ['เทียบทศนิยมให้ดูหลักส่วนสิบก่อน อย่าตัดสินจากจำนวนตัวเลขหลังจุด', 'เติมศูนย์ท้ายตัวเลือกที่มีทศนิยมหนึ่งตำแหน่งให้เป็นสองตำแหน่งก่อน แล้วเทียบทีละหลักจากส่วนสิบ', 'เหลือเทียบหลักส่วนสิบของทุกตัวเลือก ตัวที่หลักส่วนสิบสูงสุดคือตัวที่มากที่สุด'], '0.9 = 0.90 มากกว่า 0.89, 0.19 และ 0.09'],
    ['พิซซ่า 1 ถาดแบ่งเป็น 8 ชิ้นเท่า ๆ กัน กินไป 3 ชิ้น เหลือพิซซ่าเป็นเศษส่วนเท่าไรของถาด?', '5/8', '3/8', '5/5', '8/5', ['ตัวส่วนคือจำนวนชิ้นทั้งหมด ส่วนตัวเศษคือชิ้นที่เหลือ ไม่ใช่ชิ้นที่กินไป', 'หาชิ้นที่เหลือจากทั้งหมด 8 ชิ้น ลบชิ้นที่กินไป 3 ชิ้น', 'เหลือเขียนจำนวนชิ้นที่เหลือเป็นตัวเศษเหนือตัวส่วน 8 ลองคำนวณชิ้นที่เหลือเองแล้วเทียบตัวเลือก'], 'เหลือ 5 ชิ้นจาก 8 ชิ้น คือ 5/8 ของถาด'],
    ['เศษส่วนใดเป็นเศษส่วนแท้ (ตัวเศษน้อยกว่าตัวส่วน)?', '3/4', '5/4', '4/4', '7/5', ['เศษส่วนแท้มีค่าน้อยกว่าหนึ่งทั้งก้อน จึงต้องมีชิ้นน้อยกว่าจำนวนชิ้นทั้งหมด', 'ตรวจแต่ละตัวเลือกว่าตัวเศษน้อยกว่าตัวส่วนหรือไม่ ตัวที่เท่ากันหรือมากกว่าตัดออกได้', 'เหลือไล่เทียบตัวเศษกับตัวส่วนทีละตัวเลือก แล้วเลือกตัวเดียวที่ตัวเศษน้อยกว่า'], '3 น้อยกว่า 4 ดังนั้น 3/4 เป็นเศษส่วนแท้'],
    ['6/10 เขียนเป็นทศนิยมได้เท่าไร?', '0.6', '6.0', '0.06', '10.6', ['ตัวส่วน 10 บอกว่าหน่วยถูกแบ่งออกเป็นสิบส่วนเท่า ๆ กัน', 'เศษส่วนนี้คือ 6 ส่วนสิบ จึงเขียนเลข 6 ในหลักส่วนสิบหลังจุดทศนิยม โดยหลักหน่วยเป็นศูนย์', 'เหลือวางเลข 6 ไว้หลังจุดในหลักส่วนสิบ แล้วเทียบตัวเลือกที่มีจุดอยู่ตำแหน่งนั้น'], '6/10 คือ 6 ส่วนสิบ เขียนเป็น 0.6'],
  ],
  stage_3: [
    ['1 เมตร เท่ากับกี่เซนติเมตร?', '100 เซนติเมตร', '10 เซนติเมตร', '1,000 เซนติเมตร', '50 เซนติเมตร', ['เมตรเป็นหน่วยใหญ่กว่าเซนติเมตร หนึ่งเมตรจึงประกอบด้วยหลายเซนติเมตร ไม่ใช่เพียงสิบเซนติเมตร', 'นึกไม้บรรทัดยาว 30 เซนติเมตร หนึ่งเมตรยาวกว่าไม้บรรทัดสามอันต่อกันเล็กน้อย', 'เหลือเทียบตัวเลือกกับภาพไม้บรรทัดสามอันกว่า ๆ แล้วเลือกค่าที่ตรงกับความยาวนั้น'], '1 เมตร = 100 เซนติเมตร'],
    ['2 ชั่วโมง เท่ากับกี่นาที?', '120 นาที', '60 นาที', '100 นาที', '240 นาที', ['แปลงชั่วโมงเป็นนาทีต้องรู้ว่าแต่ละชั่วโมงมีกี่นาที แล้วจึงรวมสองชั่วโมง', 'หนึ่งชั่วโมงมี 60 นาที สองชั่วโมงจึงเป็นสองเท่าของ 60 นาที', 'เหลือคำนวณ 2 × 60 เองแล้วเทียบตัวเลือก'], '2 × 60 = 120 นาที'],
    ['มีเงิน 500 บาท ซื้อของราคา 275 บาท จะเหลือเงินกี่บาท?', '225 บาท', '235 บาท', '215 บาท', '325 บาท', ['เงินที่เหลือคือเงินตั้งต้นลบราคาของ และหลักหน่วยของตัวลบมากกว่าหลักหน่วยของตัวตั้ง', 'ลบทีละหลักจากหน่วยไปร้อย โดยหลักหน่วยต้องยืมจากหลักสิบ และหลักสิบต้องคิดหลังถูกยืมต่อเนื่องมาจากหลักร้อย', 'เหลือลบหลักร้อยหลังการยืมให้ครบ ลองทำขั้นสุดท้ายเองแล้วเทียบตัวเลือก'], '500 − 275 = 225 บาท'],
    ['เวลา 15:30 น. ตรงกับเวลาใด?', 'บ่ายสามโมงครึ่ง', 'ตีสามครึ่ง', 'สามทุ่มครึ่ง', 'บ่ายสองโมงครึ่ง', ['เวลาแบบ 24 ชั่วโมงที่เกินเที่ยง ต้องแปลงชั่วโมงกลับเป็นเวลาในช่วงบ่าย', 'นำ 15 ลบ 12 เพื่อหาชั่วโมงในช่วงบ่าย ส่วนนาที 30 คือครึ่งชั่วโมงและคงเดิม', 'เหลือจับคู่ชั่วโมงบ่ายที่ได้กับคำว่าครึ่ง แล้วเทียบตัวเลือกที่เป็นเวลาบ่าย'], '15:30 น. คือบ่ายสามโมงครึ่ง'],
    ['3 กิโลกรัม เท่ากับกี่กรัม?', '3,000 กรัม', '300 กรัม', '30 กรัม', '30,000 กรัม', ['กิโลกรัมเป็นหน่วยใหญ่กว่ากรัมมาก การแปลงจึงเป็นการคูณ ไม่ใช่การบวก', 'หนึ่งกิโลกรัมเท่ากับ 1,000 กรัม สามกิโลกรัมจึงเป็นสามเท่าของค่านั้น', 'เหลือคำนวณ 3 × 1,000 เอง แล้วเทียบตัวเลือกที่จำนวนศูนย์ครบ'], '3 × 1,000 = 3,000 กรัม'],
    ['เชือกยาว 250 เซนติเมตร คิดเป็นกี่เมตรกี่เซนติเมตร?', '2 เมตร 50 เซนติเมตร', '25 เมตร', '2 เมตร 5 เซนติเมตร', '1 เมตร 50 เซนติเมตร', ['แยกเซนติเมตรออกเป็นก้อนละร้อย เพราะทุก 100 เซนติเมตรคือหนึ่งเมตร', 'ใน 250 มีก้อนร้อยเต็มอยู่สองก้อน ส่วนที่เหลือไม่ถึงร้อยจึงยังเป็นเซนติเมตร', 'เหลือเขียนจำนวนก้อนร้อยเป็นเมตร และหาเศษจาก 250 ลบสองร้อยเป็นเซนติเมตร ลองหาเศษเอง'], '250 เซนติเมตร = 200 + 50 เซนติเมตร = 2 เมตร 50 เซนติเมตร'],
    ['เหรียญสิบบาท 4 เหรียญ กับเหรียญห้าบาท 2 เหรียญ รวมเป็นเงินกี่บาท?', '50 บาท', '40 บาท', '45 บาท', '60 บาท', ['แยกคิดเงินทีละชนิดเหรียญก่อน แล้วจึงรวม ไม่นับจำนวนเหรียญรวมกันตรง ๆ', 'เหรียญสิบบาท 4 เหรียญคิดด้วย 4 × 10 ส่วนเหรียญห้าบาท 2 เหรียญคิดด้วย 2 × 5', 'เหลือนำเงินของเหรียญทั้งสองชนิดมาบวกกัน ลองบวกเองแล้วเทียบตัวเลือก'], 'เหรียญสิบ 4 เหรียญ = 40 บาท เหรียญห้า 2 เหรียญ = 10 บาท รวม 50 บาท'],
    ['เริ่มเรียนเวลา 9:00 น. เรียนนาน 45 นาที จะเลิกเรียนเวลาใด?', '9:45 น.', '9:15 น.', '10:45 น.', '8:45 น.', ['เวลาเลิกคือเวลาเริ่มบวกช่วงเวลาเรียน และนาทีที่บวกยังไม่ครบหนึ่งชั่วโมง', 'ชั่วโมงจึงยังเป็น 9 โมงเดิม ส่วนนาทีเริ่มจากศูนย์แล้วเพิ่มขึ้นตามเวลาเรียน', 'เหลือนำ 45 นาทีไปวางเป็นนาทีของเวลาเลิก แล้วเทียบตัวเลือกที่ชั่วโมงยังไม่เปลี่ยน'], '9:00 น. บวก 45 นาที เป็น 9:45 น.'],
    ['น้ำ 1 ลิตร เท่ากับกี่มิลลิลิตร?', '1,000 มิลลิลิตร', '100 มิลลิลิตร', '10 มิลลิลิตร', '500 มิลลิลิตร', ['ลิตรเป็นหน่วยใหญ่กว่ามิลลิลิตรมาก หนึ่งลิตรจึงมีปริมาตรมากกว่าหลายร้อยมิลลิลิตร', 'นึกขวดน้ำเล็กขนาด 500 มิลลิลิตร หนึ่งลิตรเท่ากับขวดขนาดนั้นสองขวด', 'เหลือคำนวณสองเท่าของ 500 มิลลิลิตรเอง แล้วเทียบตัวเลือก'], '1 ลิตร = 1,000 มิลลิลิตร'],
    ['ของราคา 85 บาท จ่ายธนบัตร 100 บาท จะได้เงินทอนกี่บาท?', '15 บาท', '25 บาท', '5 บาท', '85 บาท', ['เงินทอนคือส่วนที่เงินจ่ายเกินราคาของ คิดแบบนับเพิ่มจากราคาของไปถึงเงินที่จ่ายได้', 'นับเพิ่มจาก 85 ขึ้นไปอีก 5 จะถึง 90 แล้วนับต่อจาก 90 ไปถึง 100', 'เหลือรวมจำนวนที่นับเพิ่มทั้งสองช่วงเข้าด้วยกัน ลองรวมเองแล้วเทียบตัวเลือก'], '100 − 85 = 15 บาท'],
  ],
  stage_4: [
    ['แบบรูป 5, 10, 15, 20, … จำนวนถัดไปคือข้อใด?', '25', '24', '30', '21', ['ดูผลต่างระหว่างจำนวนที่ติดกันก่อนว่าเพิ่มขึ้นคงที่หรือไม่', 'จาก 5 ไป 10 จาก 10 ไป 15 และจาก 15 ไป 20 เพิ่มขึ้นทีละ 5 ทุกครั้ง', 'เหลือนำ 20 บวกกับจำนวนที่เพิ่มขึ้นคงที่นั้น ลองบวกเองแล้วเทียบตัวเลือก'], 'เพิ่มขึ้นทีละ 5 จำนวนถัดไปคือ 20 + 5 = 25'],
    ['แบบรูป 3, 6, 12, 24, … จำนวนถัดไปคือข้อใด?', '48', '36', '30', '42', ['ผลต่างของแบบรูปนี้ไม่คงที่ ให้ดูว่าแต่ละจำนวนเป็นกี่เท่าของจำนวนก่อนหน้าแทน', 'แต่ละจำนวนเป็นสองเท่าของจำนวนก่อนหน้า ตั้งแต่ 3 เป็น 6 ไปจนถึง 12 เป็น 24', 'เหลือหาสองเท่าของ 24 ด้วยการคูณด้วย 2 ลองคำนวณเองแล้วเทียบตัวเลือก'], 'แต่ละจำนวนคูณด้วย 2 จำนวนถัดไปคือ 24 × 2 = 48'],
    ['□ + 17 = 40 จำนวนใน □ คือข้อใด?', '23', '57', '27', '13', ['จำนวนที่หายไปบวกกับ 17 แล้วได้ 40 จึงต้องน้อยกว่า 40 ไม่ใช่เอาสองจำนวนมาบวกกัน', 'ย้อนการบวกด้วยการลบ นำผลรวม 40 ลบจำนวนที่รู้แล้วคือ 17', 'เหลือคำนวณ 40 − 17 เอง แล้วตรวจว่าผลที่ได้บวกกลับกับ 17 ได้ 40 หรือไม่'], '□ = 40 − 17 = 23'],
    ['56 − □ = 29 จำนวนใน □ คือข้อใด?', '27', '85', '37', '17', ['จำนวนที่หายไปคือส่วนที่ถูกเอาออกจาก 56 แล้วทำให้เหลือ 29', 'ส่วนที่เอาออกหาได้จากจำนวนตั้งต้น 56 ลบส่วนที่เหลือ 29', 'เหลือคำนวณ 56 − 29 เองแล้วเทียบตัวเลือก'], '□ = 56 − 29 = 27'],
    ['มีสติกเกอร์ 4 แผ่น แผ่นละ 10 ดวง ให้เพื่อนไป 13 ดวง เหลือกี่ดวง?', '27 ดวง', '23 ดวง', '40 ดวง', '17 ดวง', ['ต้องรู้จำนวนสติกเกอร์ทั้งหมดก่อน แล้วจึงหักส่วนที่ให้เพื่อนไป', 'หาจำนวนทั้งหมดจาก 4 แผ่น แผ่นละ 10 ดวง ด้วยการคูณ 4 × 10', 'เหลือนำจำนวนทั้งหมดที่ได้ลบ 13 ดวงที่ให้เพื่อนไป ลองลบเองแล้วเทียบตัวเลือก'], 'ทั้งหมด 4 × 10 = 40 ดวง เหลือ 40 − 13 = 27 ดวง'],
    ['แบบรูป 100, 90, 80, … จำนวนถัดไปคือข้อใด?', '70', '75', '60', '85', ['ดูการลดลงระหว่างจำนวนที่ติดกันก่อนว่าลดลงคงที่หรือไม่', 'จาก 100 ไป 90 และจาก 90 ไป 80 ลดลงทีละ 10 คงที่', 'เหลือนำ 80 ลบ 10 เองแล้วเทียบตัวเลือก'], 'ลดลงทีละ 10 จำนวนถัดไปคือ 80 − 10 = 70'],
    ['□ × 5 = 45 จำนวนใน □ คือข้อใด?', '9', '8', '7', '40', ['คิดย้อนกลับด้วยสูตรคูณแม่ 5 แทนการเดาจำนวนในช่องว่าง', 'ไล่แม่ 5 เริ่มจาก 5 × 5 แล้วนับเพิ่มทีละ 5 ไปจนถึง 45', 'เหลือนับว่าไล่แม่ 5 ไปกี่ครั้งจึงถึง 45 จำนวนครั้งนั้นคือจำนวนในช่องว่าง'], '9 × 5 = 45 ดังนั้น □ = 9'],
    ['ซื้อปากกา 3 ด้าม ด้ามละ 12 บาท และสมุดอีก 1 เล่มราคา 20 บาท รวมจ่ายกี่บาท?', '56 บาท', '36 บาท', '32 บาท', '44 บาท', ['ราคาปากกามีหลายด้าม ต้องรวมค่าปากกาก่อน แล้วจึงบวกค่าสมุดเล่มเดียว', 'ค่าปากกาจาก 3 ด้าม ด้ามละ 12 บาท คิดด้วย 3 × 12 ส่วนค่าสมุด 20 บาทคงเดิม', 'เหลือนำค่าปากกาทั้งหมดบวกกับ 20 บาท ลองบวกเองแล้วเทียบตัวเลือก'], 'ปากกา 3 × 12 = 36 บาท รวมกับสมุด 20 บาท เป็น 56 บาท'],
    ['จำนวนคู่ที่อยู่ถัดจาก 18 คือข้อใด?', '20', '19', '21', '22', ['จำนวนคู่ลงท้ายด้วย 0, 2, 4, 6 หรือ 8 และเรียงห่างกันทีละสอง', '18 เป็นจำนวนคู่ จำนวนคู่ตัวถัดไปจึงข้ามจำนวนคี่ที่อยู่ติดกันไปหนึ่งตัว', 'เหลือบวก 18 ด้วย 2 เองแล้วเทียบตัวเลือก'], 'จำนวนคู่เรียงกัน: …, 16, 18, 20, … ถัดจาก 18 คือ 20'],
    ['แม่มีไข่ 30 ฟอง ใช้ไปครึ่งหนึ่ง จะเหลือไข่กี่ฟอง?', '15 ฟอง', '10 ฟอง', '20 ฟอง', '25 ฟอง', ['ใช้ไปครึ่งหนึ่งแปลว่าแบ่งไข่ทั้งหมดเป็นสองส่วนเท่า ๆ กัน ส่วนที่ใช้กับส่วนที่เหลือจึงเท่ากัน', 'หาครึ่งหนึ่งของ 30 ด้วยการหารด้วย 2 หรือคิดว่าจำนวนใดบวกกับตัวเองแล้วได้ 30', 'เหลือคำนวณครึ่งหนึ่งของ 30 เอง จำนวนนั้นคือส่วนที่เหลือด้วย แล้วเทียบตัวเลือก'], 'ใช้ไป 15 ฟอง เหลือ 30 − 15 = 15 ฟอง'],
  ],
  stage_5: [
    ['มุมฉากมีขนาดกี่องศา?', '90 องศา', '45 องศา', '180 องศา', '60 องศา', ['มุมฉากคือมุมที่แขนสองข้างตั้งฉากกัน เช่น มุมของหนังสือ ไม่ใช่มุมแคบหรือมุมเส้นตรง', 'มุมฉากเป็นหนึ่งในสี่ของมุมรอบจุด และเป็นครึ่งหนึ่งของมุมตรง', 'เหลือหาครึ่งหนึ่งของมุมตรง 180 องศาเอง แล้วเทียบตัวเลือก'], 'มุมฉากมีขนาด 90 องศา'],
    ['มุมแหลมมีขนาดเป็นอย่างไร?', 'น้อยกว่า 90 องศา', 'เท่ากับ 90 องศา', 'มากกว่า 90 องศา', 'เท่ากับ 180 องศา', ['เทียบมุมแหลมกับมุมฉากเป็นเกณฑ์ เพราะมุมแหลมแคบกว่ามุมฉาก', 'แขนของมุมแหลมเปิดน้อยกว่ามุมของหนังสือ ขนาดจึงต่ำกว่าเกณฑ์ของมุมฉาก', 'เหลือเลือกตัวเลือกที่บอกว่าน้อยกว่าขนาดของมุมฉาก ไม่ใช่เท่ากับหรือมากกว่า'], 'มุมแหลมมีขนาดน้อยกว่า 90 องศา'],
    ['สี่เหลี่ยมผืนผ้ากว้าง 4 เซนติเมตร ยาว 6 เซนติเมตร มีพื้นที่เท่าไร?', '24 ตารางเซนติเมตร', '10 ตารางเซนติเมตร', '20 ตารางเซนติเมตร', '26 ตารางเซนติเมตร', ['พื้นที่คือจำนวนตารางหน่วยที่คลุมรูป หาได้จากด้านกว้างคูณด้านยาว', 'จัดตารางหน่วยเป็น 4 แถว แถวละ 6 ตารางหน่วย จึงคิดด้วยการคูณด้านทั้งสองเข้าด้วยกัน', 'เหลือคำนวณ 4 × 6 เอง แล้วเลือกตัวเลือกที่มีหน่วยตารางเซนติเมตร'], 'พื้นที่ = 4 × 6 = 24 ตารางเซนติเมตร'],
    ['สี่เหลี่ยมจัตุรัสยาวด้านละ 5 เซนติเมตร มีเส้นรอบรูปยาวเท่าไร?', '20 เซนติเมตร', '10 เซนติเมตร', '25 เซนติเมตร', '15 เซนติเมตร', ['เส้นรอบรูปคือความยาวเดินรอบขอบรูปครบทั้งสี่ด้าน ไม่ใช่พื้นที่ข้างในรูป', 'สี่เหลี่ยมจัตุรัสมีสี่ด้านยาวเท่ากัน ด้านละ 5 เซนติเมตร จึงรวม 5 สี่ครั้งหรือคูณด้วย 4', 'เหลือคำนวณ 5 × 4 เอง แล้วเทียบตัวเลือกที่ใช้หน่วยเซนติเมตรธรรมดา'], 'เส้นรอบรูป = 5 + 5 + 5 + 5 = 20 เซนติเมตร'],
    ['รูปใดมีด้านทั้ง 4 ด้านยาวเท่ากันทุกด้าน?', 'สี่เหลี่ยมจัตุรัส', 'สี่เหลี่ยมผืนผ้า', 'สามเหลี่ยม', 'วงกลม', ['รูปที่ต้องการต้องมีสี่ด้านก่อน สามเหลี่ยมและวงกลมจึงตัดออกได้จากจำนวนด้าน', 'ระหว่างสี่เหลี่ยมสองชนิด ชนิดหนึ่งมีเพียงด้านตรงข้ามเท่ากัน แต่อีกชนิดยาวเท่ากันหมดทั้งสี่ด้าน', 'เหลือเลือกชื่อสี่เหลี่ยมที่นิยามบังคับให้ทุกด้านยาวเท่ากัน ไม่ใช่แค่ด้านตรงข้าม'], 'สี่เหลี่ยมจัตุรัสมีด้าน 4 ด้านยาวเท่ากันทุกด้าน'],
    ['สามเหลี่ยมมีมุมกี่มุม?', '3 มุม', '2 มุม', '4 มุม', '5 มุม', ['ชื่อของรูปบอกจำนวนด้านไว้ และทุกมุมเกิดที่จุดยอดซึ่งด้านสองด้านมาพบกัน', 'รูปนี้มีสามด้าน จึงมีจุดยอดที่ด้านมาพบกันสามจุด', 'เหลือนับจุดยอดทั้งสามจุดนั้น จำนวนจุดยอดคือจำนวนมุม แล้วเทียบตัวเลือก'], 'สามเหลี่ยมมี 3 ด้านและ 3 มุม'],
    ['สี่เหลี่ยมผืนผ้ากว้าง 3 เซนติเมตร ยาว 8 เซนติเมตร มีเส้นรอบรูปยาวเท่าไร?', '22 เซนติเมตร', '11 เซนติเมตร', '24 เซนติเมตร', '20 เซนติเมตร', ['เส้นรอบรูปต้องเดินครบทั้งสี่ด้าน โดยมีด้านกว้างและด้านยาวอย่างละสองด้าน', 'เรียงด้านรอบรูปเป็น 3, 8, 3, 8 เซนติเมตร หรือรวมกว้างบวกยาวแล้วคูณด้วยสอง', 'เหลือคำนวณผลรวมของด้านทั้งสี่เอง อย่าหยุดแค่กว้างบวกยาวเพียงครั้งเดียว'], 'เส้นรอบรูป = 3 + 8 + 3 + 8 = 22 เซนติเมตร'],
    ['มุมป้านมีขนาดเป็นอย่างไร?', 'มากกว่า 90 องศา แต่น้อยกว่า 180 องศา', 'น้อยกว่า 90 องศา', 'เท่ากับ 90 องศา', 'เท่ากับ 360 องศา', ['มุมป้านเปิดกว้างกว่ามุมฉาก แต่แขนทั้งสองยังไม่เหยียดออกเป็นเส้นตรง', 'ขนาดของมุมป้านจึงอยู่ระหว่างเกณฑ์ของมุมฉากกับมุมตรง', 'เหลือเลือกตัวเลือกที่บอกช่วงระหว่างมุมฉากกับมุมตรง ไม่ใช่ตัวที่เท่ากับมุมใดมุมหนึ่งพอดี'], 'มุมป้านมีขนาดมากกว่า 90 องศา แต่น้อยกว่า 180 องศา'],
    ['สี่เหลี่ยมจัตุรัสยาวด้านละ 7 เซนติเมตร มีพื้นที่เท่าไร?', '49 ตารางเซนติเมตร', '14 ตารางเซนติเมตร', '28 ตารางเซนติเมตร', '42 ตารางเซนติเมตร', ['พื้นที่สี่เหลี่ยมจัตุรัสคิดจากด้านคูณด้าน เพราะด้านกว้างและด้านยาวเท่ากัน', 'จัดตารางหน่วยเป็น 7 แถว แถวละ 7 ตารางหน่วย จึงใช้การคูณเลขเดียวกันกับตัวเอง', 'เหลือคำนวณ 7 × 7 เอง แล้วเลือกตัวเลือกที่มีหน่วยตารางเซนติเมตร'], 'พื้นที่ = 7 × 7 = 49 ตารางเซนติเมตร'],
    ['เส้นตรงสองเส้นที่ไม่ตัดกันเลย และอยู่ห่างกันเท่ากันตลอด เรียกว่าอะไร?', 'เส้นขนาน', 'เส้นตั้งฉาก', 'เส้นทแยงมุม', 'เส้นโค้ง', ['สังเกตเงื่อนไขสองข้อพร้อมกัน คือเส้นไม่ตัดกันเลย และอยู่ห่างกันเท่ากันตลอด', 'เส้นที่ตั้งฉากกันต้องตัดกัน ส่วนเส้นทแยงมุมเป็นเส้นภายในรูป จึงไม่ตรงเงื่อนไขของเส้นคู่ในโจทย์', 'เหลือเลือกชื่อเรียกของเส้นตรงคู่ที่วิ่งไปทิศเดียวกันโดยไม่บรรจบกัน'], 'เส้นตรงสองเส้นที่ไม่ตัดกันและห่างกันเท่ากันตลอดเรียกว่าเส้นขนาน'],
  ],
};

/* ---------- คณิต ป.4: ตัวสร้างเสริม (ตัวเลขเล็กตามระดับ ป.4) ---------- */

function p4MathNumeric(
  promptTh: string,
  answer: number,
  wrongs: number[],
  hints: readonly [string, string, string],
  explanationTh: string,
  rng: () => number,
  suffix = ''
): P4RawQuestion {
  const { choices, correctIndex } = buildUniqueNumericChoices(rng, answer, wrongs, suffix);
  return {
    promptTh,
    visualCueTh: '🌱 คณิตระดับ ป.4',
    choices,
    correctIndex,
    hints: [hints[0], hints[1], hints[2]],
    explanationTh,
  };
}

function generateP4MathExtra(coreStage: string, index: number, rng: () => number): P4RawQuestion {
  const variant = index % 5;
  if (coreStage === 'stage_1') {
    if (variant === 0) {
      const a = randInt(rng, 120, 850);
      const b = randInt(rng, 35, 480);
      return p4MathNumeric(`${a} + ${b} เท่ากับเท่าไร?`, a + b, [a + b + 10, a + b - 10, a + b + 100], [ 'ตั้งบวกให้หลักตรงกัน เริ่มจากหลักหน่วย', `หลักหน่วยคือ ${a % 10} บวก ${b % 10} ถ้าเกินเก้าให้ทดไปหลักสิบ`, 'บวกต่อหลักสิบและหลักร้อยพร้อมตัวทด แล้วเทียบตัวเลือก' ], `${a} + ${b} = ${a + b}`, rng);
    }
    if (variant === 1) {
      const a = randInt(rng, 300, 980);
      const b = randInt(rng, 45, a - 50);
      return p4MathNumeric(`${a} − ${b} เท่ากับเท่าไร?`, a - b, [a - b + 10, a - b - 10, a - b + 100], [ 'ตั้งลบให้หลักตรงกัน เริ่มจากหลักหน่วย', 'หลักไหนตัวตั้งน้อยกว่าตัวลบ ให้ยืมจากหลักถัดไปก่อนลบ', 'ลบต่อจนครบทุกหลัก แล้วเทียบตัวเลือก' ], `${a} − ${b} = ${a - b}`, rng);
    }
    if (variant === 2) {
      const a = randInt(rng, 13, 48);
      const b = randInt(rng, 3, 9);
      return p4MathNumeric(`${a} × ${b} เท่ากับเท่าไร?`, a * b, [a * b + b, a * b - b, a * b + 10], [ `แยก ${a} เป็นหลักสิบกับหลักหน่วย`, `คูณแต่ละส่วนด้วย ${b} ทีละส่วน`, 'เหลือบวกผลคูณสองส่วนเข้าด้วยกัน ลองบวกเองแล้วเทียบตัวเลือก' ], `${a} × ${b} = ${a * b}`, rng);
    }
    if (variant === 3) {
      const b = randInt(rng, 3, 9);
      const q = randInt(rng, 6, 28);
      return p4MathNumeric(`${b * q} ÷ ${b} เท่ากับเท่าไร?`, q, [q + 1, q - 1, q + 2], [ `การหารคือการถามกลับจากสูตรคูณแม่ ${b}`, `ไล่สูตรคูณแม่ ${b} ไปจนถึง ${b * q}`, 'ตัวคูณที่ทำให้ได้ผลนั้นคือคำตอบ ลองไล่เองแล้วเทียบตัวเลือก' ], `${b} × ${q} = ${b * q} ดังนั้น ${b * q} ÷ ${b} = ${q}`, rng);
    }
    const packs = randInt(rng, 3, 9);
    const each = randInt(rng, 4, 12);
    const used = randInt(rng, 2, packs * each - 2);
    const name = pickOne(rng, THAI_NAMES);
    return p4MathNumeric(
      `${name}มีขนม ${packs} ห่อ ห่อละ ${each} ชิ้น แบ่งให้เพื่อนไป ${used} ชิ้น เหลือขนมกี่ชิ้น?`,
      packs * each - used,
      [packs * each, packs * each - used + 5, Math.max(1, packs * each - used - 5)],
      [ 'โจทย์สองขั้น หาจำนวนขนมทั้งหมดก่อน', `ขนมทั้งหมดคือ ${packs} ห่อ คูณห่อละ ${each} ชิ้น`, `เหลือลบขนมที่แบ่งไป ${used} ชิ้นออกจากทั้งหมด ลองลบเองแล้วเทียบตัวเลือก` ],
      `ทั้งหมด ${packs} × ${each} = ${packs * each} ชิ้น เหลือ ${packs * each} − ${used} = ${packs * each - used} ชิ้น`,
      rng,
      ' ชิ้น'
    );
  }
  if (coreStage === 'stage_2') {
    const den = pickOne(rng, [4, 5, 6, 8, 10]);
    if (variant === 0) {
      const a = randInt(rng, 1, den - 2);
      const b = randInt(rng, 1, den - a - 1);
      const { choices, correctIndex } = buildUniqueChoices(rng, `${a + b}/${den}`, [`${a + b}/${den * 2}`, `${Math.abs(a - b)}/${den}`, `${a + b + 1}/${den}`]);
      return { promptTh: `${a}/${den} + ${b}/${den} เท่ากับเท่าไร?`, visualCueTh: '🌱 เศษส่วน ป.4', choices, correctIndex, hints: ['ตัวส่วนเท่ากัน บวกเฉพาะตัวเศษ', 'ตัวส่วนคงเดิม ไม่ต้องบวกตัวส่วนเข้าด้วยกัน', `ตัวเศษคือ ${a} + ${b}`], explanationTh: `${a}/${den} + ${b}/${den} = ${a + b}/${den}` };
    }
    if (variant === 1) {
      const a = randInt(rng, 3, den);
      const b = randInt(rng, 1, a - 1);
      const { choices, correctIndex } = buildUniqueChoices(rng, `${a - b}/${den}`, [`${a - b}/${den * 2}`, `${a + b}/${den}`, `${a - b + 1}/${den}`]);
      return { promptTh: `${a}/${den} − ${b}/${den} เท่ากับเท่าไร?`, visualCueTh: '🌱 เศษส่วน ป.4', choices, correctIndex, hints: ['ตัวส่วนเท่ากัน ลบเฉพาะตัวเศษ', 'ตัวส่วนคงเดิม', `ตัวเศษคือ ${a} − ${b}`], explanationTh: `${a}/${den} − ${b}/${den} = ${a - b}/${den}` };
    }
    if (variant === 2) {
      const a = randInt(rng, 1, 8);
      const b = randInt(rng, 1, 9 - a);
      const ans = (a + b) / 10;
      const { choices, correctIndex } = buildUniqueChoices(rng, ans.toFixed(1), [((a + b + 1) / 10).toFixed(1), ((a + b - 1) / 10).toFixed(1), `0.0${a + b}`]);
      return { promptTh: `0.${a} + 0.${b} เท่ากับเท่าไร?`, visualCueTh: '🌱 ทศนิยม ป.4', choices, correctIndex, hints: ['คิดเป็นส่วนสิบ: บวกเลขหลังจุดทศนิยมเข้าด้วยกัน', `${a} ส่วนสิบ บวก ${b} ส่วนสิบ`, 'จุดทศนิยมต้องตรงกัน'], explanationTh: `0.${a} + 0.${b} = ${ans.toFixed(1)}` };
    }
    if (variant === 3) {
      const a = randInt(rng, 4, 15);
      const b = randInt(rng, 1, a - 1);
      const fmt = (t: number) => (t / 10).toFixed(1);
      const { choices, correctIndex } = buildUniqueChoices(rng, fmt(a - b), [fmt(a - b + 1), fmt(a - b - 1), fmt(a + b)]);
      return { promptTh: `${fmt(a)} − ${fmt(b)} เท่ากับเท่าไร?`, visualCueTh: '🌱 ทศนิยม ป.4', choices, correctIndex, hints: ['คิดเป็นส่วนสิบแล้วลบกัน', `${a} ส่วนสิบ ลบ ${b} ส่วนสิบ`, 'จุดทศนิยมต้องตรงกัน'], explanationTh: `${fmt(a)} − ${fmt(b)} = ${fmt(a - b)}` };
    }
    const num = randInt(rng, 1, den - 1);
    const { choices, correctIndex } = buildUniqueChoices(rng, `${den - num}/${den}`, [`${num}/${den}`, `${den - num}/${den * 2}`, `${den}/${den}`]);
    return { promptTh: `เค้ก 1 ก้อนแบ่งเป็น ${den} ชิ้นเท่า ๆ กัน กินไป ${num} ชิ้น เหลือเค้กเป็นเศษส่วนเท่าไรของก้อน?`, visualCueTh: '🍰 เศษส่วนของก้อน', choices, correctIndex, hints: [`ทั้งหมด ${den} ชิ้น กินไป ${num} ชิ้น`, `เหลือ ${den} − ${num} ชิ้น`, 'ตัวส่วนคือจำนวนชิ้นทั้งหมด'], explanationTh: `เหลือ ${den - num} ชิ้นจาก ${den} ชิ้น คือ ${den - num}/${den} ของก้อน` };
  }
  if (coreStage === 'stage_3') {
    if (variant === 0) {
      const m = randInt(rng, 2, 9);
      return p4MathNumeric(`${m} เมตร เท่ากับกี่เซนติเมตร?`, m * 100, [m * 10, m * 1000, m * 100 + 50], [ 'แปลงเมตรเป็นเซนติเมตรต้องคูณด้วยหนึ่งร้อย', `มี ${m} เมตร แต่ละเมตรคือหนึ่งร้อยเซนติเมตร`, `เหลือคูณ ${m} ด้วยหนึ่งร้อย ลองคูณเองแล้วเทียบตัวเลือก` ], `${m} เมตร = ${m} × 100 = ${m * 100} เซนติเมตร`, rng, ' เซนติเมตร');
    }
    if (variant === 1) {
      const price = randInt(rng, 35, 480);
      const paid = price <= 100 ? 100 : 500;
      return p4MathNumeric(`ของราคา ${price} บาท จ่ายเงิน ${paid} บาท จะได้เงินทอนกี่บาท?`, paid - price, [paid - price + 10, Math.max(1, paid - price - 10), price], [ 'เงินทอนคือเงินที่จ่ายเกินราคาของ', `จ่าย ${paid} บาท ของราคา ${price} บาท`, 'เหลือเอาเงินที่จ่ายลบราคาของ ลองลบเองแล้วเทียบตัวเลือก' ], `เงินทอน = ${paid} − ${price} = ${paid - price} บาท`, rng, ' บาท');
    }
    if (variant === 2) {
      const h = randInt(rng, 2, 6);
      return p4MathNumeric(`${h} ชั่วโมง เท่ากับกี่นาที?`, h * 60, [h * 100, h * 60 + 30, h * 30], [ 'แปลงชั่วโมงเป็นนาทีต้องคูณด้วยหกสิบ', `มี ${h} ชั่วโมง แต่ละชั่วโมงคือหกสิบนาที`, `เหลือคูณ ${h} ด้วยหกสิบ ลองคูณเองแล้วเทียบตัวเลือก` ], `${h} ชั่วโมง = ${h} × 60 = ${h * 60} นาที`, rng, ' นาที');
    }
    if (variant === 3) {
      const kg = randInt(rng, 2, 8);
      return p4MathNumeric(`${kg} กิโลกรัม เท่ากับกี่กรัม?`, kg * 1000, [kg * 100, kg * 10000, kg * 1000 + 500], [ 'แปลงกิโลกรัมเป็นกรัมต้องคูณด้วยหนึ่งพัน', `มี ${kg} กิโลกรัม แต่ละกิโลกรัมคือหนึ่งพันกรัม`, `เหลือคูณ ${kg} ด้วยหนึ่งพัน ลองคูณเองแล้วเทียบตัวเลือก` ], `${kg} กิโลกรัม = ${kg} × 1,000 = ${kg * 1000} กรัม`, rng, ' กรัม');
    }
    const startH = randInt(rng, 7, 10);
    const mins = pickOne(rng, [20, 30, 40, 50]);
    const { choices, correctIndex } = buildUniqueChoices(rng, `${startH}:${String(mins).padStart(2, '0')} น.`, [`${startH + 1}:${String(mins).padStart(2, '0')} น.`, `${startH}:00 น.`, `${startH - 1}:${String(mins).padStart(2, '0')} น.`]);
    return { promptTh: `เริ่มทำการบ้านเวลา ${startH}:00 น. ทำนาน ${mins} นาที จะทำเสร็จเวลาใด?`, visualCueTh: '🕐 เวลา', choices, correctIndex, hints: ['บวกเวลาที่ใช้เข้ากับเวลาเริ่ม', `ชั่วโมงยังเป็น ${startH} นาฬิกา นาทีเพิ่มขึ้น ${mins} นาที`, 'ยังไม่ครบ 60 นาที ชั่วโมงจึงยังไม่เปลี่ยน'], explanationTh: `${startH}:00 น. บวก ${mins} นาที เป็น ${startH}:${String(mins).padStart(2, '0')} น.` };
  }
  if (coreStage === 'stage_4') {
    if (variant === 0) {
      const start = randInt(rng, 2, 20);
      const step = pickOne(rng, [3, 4, 5, 6, 10]);
      const seq = [start, start + step, start + step * 2, start + step * 3];
      return p4MathNumeric(`แบบรูป ${seq.join(', ')}, … จำนวนถัดไปคือข้อใด?`, start + step * 4, [start + step * 4 + step, start + step * 4 - 1, start + step * 4 + 1], [ 'ดูผลต่างระหว่างจำนวนที่ติดกัน', `แบบรูปนี้เพิ่มขึ้นทีละ ${step} ทุกครั้ง`, `เหลือบวก ${step} เข้ากับจำนวนสุดท้าย ลองบวกเองแล้วเทียบตัวเลือก` ], `เพิ่มขึ้นทีละ ${step} จำนวนถัดไปคือ ${seq[3]} + ${step} = ${start + step * 4}`, rng);
    }
    if (variant === 1) {
      const start = randInt(rng, 60, 200);
      const step = pickOne(rng, [5, 10, 15, 20]);
      const seq = [start, start - step, start - step * 2, start - step * 3];
      return p4MathNumeric(`แบบรูป ${seq.join(', ')}, … จำนวนถัดไปคือข้อใด?`, start - step * 4, [start - step * 4 + step, start - step * 4 - 5, start - step * 4 + 5], [ 'ดูผลต่างระหว่างจำนวนที่ติดกัน', `แบบรูปนี้ลดลงทีละ ${step} ทุกครั้ง`, `เหลือลบ ${step} ออกจากจำนวนสุดท้าย ลองลบเองแล้วเทียบตัวเลือก` ], `ลดลงทีละ ${step} จำนวนถัดไปคือ ${seq[3]} − ${step} = ${start - step * 4}`, rng);
    }
    if (variant === 2) {
      const x = randInt(rng, 8, 65);
      const a = randInt(rng, 9, 58);
      return p4MathNumeric(`□ + ${a} = ${x + a} จำนวนใน □ คือข้อใด?`, x, [x + 10, x - 5, x + a], [ 'ช่องว่างบวกกับจำนวนที่รู้แล้วได้ผลรวม', 'หาช่องว่างด้วยการเอาผลรวมลบจำนวนที่รู้แล้ว', `เหลือลบ ${a} ออกจากผลรวม ลองลบเองแล้วเทียบตัวเลือก` ], `□ = ${x + a} − ${a} = ${x}`, rng);
    }
    if (variant === 3) {
      const b = randInt(rng, 3, 9);
      const x = randInt(rng, 4, 12);
      return p4MathNumeric(`□ × ${b} = ${x * b} จำนวนใน □ คือข้อใด?`, x, [x + 1, x - 1, x + 2], [ `ช่องว่างคูณ ${b} แล้วได้ผลลัพธ์ที่โจทย์ให้`, `ไล่สูตรคูณแม่ ${b} ไปจนถึงผลลัพธ์นั้น`, 'ตัวคูณที่ทำให้ได้ผลนั้นคือช่องว่าง ลองไล่เองแล้วเทียบตัวเลือก' ], `${x} × ${b} = ${x * b} ดังนั้น □ = ${x}`, rng);
    }
    const packs = randInt(rng, 3, 8);
    const each = randInt(rng, 5, 15);
    const extra = randInt(rng, 4, 30);
    return p4MathNumeric(
      `ซื้อดินสอ ${packs} กล่อง กล่องละ ${each} บาท และยางลบอีก ${extra} บาท รวมจ่ายกี่บาท?`,
      packs * each + extra,
      [packs * each, packs * each + extra + 10, Math.max(1, packs * each + extra - 10)],
      [ 'โจทย์สองขั้น คิดค่าดินสอก่อน', `ดินสอ ${packs} กล่อง กล่องละ ${each} บาท คูณกันก่อน`, `เหลือบวกค่ายางลบ ${extra} บาทเข้ากับค่าดินสอ ลองบวกเองแล้วเทียบตัวเลือก` ],
      `ดินสอ ${packs} × ${each} = ${packs * each} บาท รวมกับยางลบ ${extra} บาท เป็น ${packs * each + extra} บาท`,
      rng,
      ' บาท'
    );
  }
  // stage_5 เรขาคณิต ป.4
  if (variant === 0) {
    const w = randInt(rng, 3, 12);
    const l = randInt(rng, 4, 15);
    return p4MathNumeric(`สี่เหลี่ยมผืนผ้ากว้าง ${w} เซนติเมตร ยาว ${l} เซนติเมตร มีพื้นที่เท่าไร?`, w * l, [w + l, 2 * (w + l), w * l + w], [ 'พื้นที่คือจำนวนตารางหน่วยที่คลุมรูปได้พอดี', `สี่เหลี่ยมนี้กว้าง ${w} และยาว ${l} เซนติเมตร`, 'เหลือคูณความกว้างกับความยาว ลองคูณเองแล้วเทียบตัวเลือก' ], `พื้นที่ = ${w} × ${l} = ${w * l} ตารางเซนติเมตร`, rng, ' ตารางเซนติเมตร');
  }
  if (variant === 1) {
    const w = randInt(rng, 3, 14);
    const l = randInt(rng, 5, 18);
    return p4MathNumeric(`สี่เหลี่ยมผืนผ้ากว้าง ${w} เซนติเมตร ยาว ${l} เซนติเมตร มีเส้นรอบรูปยาวเท่าไร?`, 2 * (w + l), [w + l, w * l, 2 * (w + l) + 2], [ 'เส้นรอบรูปคือเดินรอบรูปครบหนึ่งรอบ', `ด้านกว้าง ${w} และด้านยาว ${l} เซนติเมตร แต่ละด้านมีคู่ตรงข้ามเท่ากัน`, 'เหลือบวกความยาวทั้งสี่ด้านเข้าด้วยกัน ลองบวกเองแล้วเทียบตัวเลือก' ], `เส้นรอบรูป = ${w} + ${l} + ${w} + ${l} = ${2 * (w + l)} เซนติเมตร`, rng, ' เซนติเมตร');
  }
  if (variant === 2) {
    const side = randInt(rng, 4, 15);
    return p4MathNumeric(`สี่เหลี่ยมจัตุรัสยาวด้านละ ${side} เซนติเมตร มีเส้นรอบรูปยาวเท่าไร?`, side * 4, [side * 2, side * side, side * 4 + 4], [ 'เส้นรอบรูปคือเดินรอบรูปครบหนึ่งรอบ', `สี่เหลี่ยมจัตุรัสมีสี่ด้านยาวเท่ากัน ด้านละ ${side} เซนติเมตร`, 'เหลือบวกความยาวด้านเดิมสี่ครั้ง ลองบวกเองแล้วเทียบตัวเลือก' ], `เส้นรอบรูป = ${side} × 4 = ${side * 4} เซนติเมตร`, rng, ' เซนติเมตร');
  }
  if (variant === 3) {
    const side = randInt(rng, 3, 12);
    return p4MathNumeric(`สี่เหลี่ยมจัตุรัสยาวด้านละ ${side} เซนติเมตร มีพื้นที่เท่าไร?`, side * side, [side * 4, side * 2, side * side + side], [ 'พื้นที่คือจำนวนตารางหน่วยที่คลุมรูปได้พอดี', `สี่เหลี่ยมจัตุรัสด้านละ ${side} เซนติเมตร กว้างและยาวเท่ากัน`, 'เหลือคูณความยาวด้านกับตัวมันเอง ลองคูณเองแล้วเทียบตัวเลือก' ], `พื้นที่ = ${side} × ${side} = ${side * side} ตารางเซนติเมตร`, rng, ' ตารางเซนติเมตร');
  }
  const angle = pickOne(rng, [30, 45, 60, 80, 100, 120, 150]);
  const kind = angle < 90 ? 'มุมแหลม' : 'มุมป้าน';
  const { choices, correctIndex } = buildUniqueChoices(rng, kind, ['มุมฉาก', angle < 90 ? 'มุมป้าน' : 'มุมแหลม', 'มุมตรง']);
  return {
    promptTh: `มุมที่มีขนาด ${angle} องศา เป็นมุมชนิดใด?`,
    visualCueTh: '📐 ชนิดของมุม',
    choices,
    correctIndex,
    hints: ['เทียบกับมุมฉาก 90 องศาก่อน', angle < 90 ? 'มุมนี้แคบกว่ามุมฉาก' : 'มุมนี้กว้างกว่ามุมฉาก แต่ยังไม่เป็นเส้นตรง 180 องศา', 'เหลือตัดสินว่ามุมนี้เล็กหรือใหญ่กว่าเก้าสิบองศา แล้วเลือกชื่อมุมที่ตรงกับฝั่งนั้น'],
    explanationTh: `${angle} องศา ${angle < 90 ? 'น้อยกว่า' : 'มากกว่า'} 90 องศา จึงเป็น${kind}`,
  };
}

export function buildP4MathStageQuestions(
  stageId: MathQuestStageId,
  count: FunLabQuestionCount,
  seed = 1
): MathQuestQuestion[] {
  const core = coreStageId(stageId);
  const raw = buildP4RawQuestions({
    subject: 'math',
    stageId,
    count,
    seed,
    seeds: P4_MATH_SEEDS[core] ?? P4_MATH_SEEDS.stage_1!,
    generateExtra: (idx, rng) => generateP4MathExtra(core, idx, rng),
  });
  return raw.map((q, i) => ({ ...q, id: `mf_${stageId}_p4_${i + 1}`, stageId, levelTag: 'ป.4' as const }));
}

/* ---------- อังกฤษ / วิทย์ ป.4: ข้อคัดสรร ---------- */

const P4_ENGLISH_SEEDS: Record<string, readonly P4Seed[]> = {
  stage_1: [
    ['เติมคำที่ถูกต้อง: I have ___ apple.', 'an', 'a', 'the apples', 'some apple', ['ดูเสียงแรกของชื่อผลไม้หลังช่องว่าง ไม่ใช่ดูแค่ตัวอักษรแรกอย่างเดียว', 'ชื่อผลไม้ในข้อนี้ออกเสียงขึ้นต้นด้วยเสียงสระ', 'เลือกคำนำหน้าเอกพจน์ที่ใช้หน้าคำที่ขึ้นต้นด้วยเสียงสระ'], 'apple ขึ้นต้นด้วยเสียงสระ จึงใช้ an: "I have an apple."'],
    ['เติมคำที่ถูกต้อง: She has ___ book.', 'a', 'an', 'books', 'many book', ['ดูเสียงแรกของคำนามหลังช่องว่างและจำนวนของมัน', 'หนังสือในข้อนี้มีเล่มเดียวและออกเสียงขึ้นต้นด้วยเสียงพยัญชนะ บ', 'เลือกคำนำหน้าเอกพจน์ที่ใช้หน้าเสียงพยัญชนะ'], 'ใช้ a หน้าคำนามเอกพจน์ที่ขึ้นต้นด้วยเสียงพยัญชนะ: "She has a book."'],
    ['รูปพหูพจน์ของ cat คือข้อใด?', 'cats', 'cates', 'caties', 'cat', ['โจทย์ถามรูปเมื่อมีแมวมากกว่าหนึ่งตัว', 'คำนามทั่วไปส่วนใหญ่ทำพหูพจน์ด้วยการเติมตัวอักษร s ท้ายคำ', 'นำชื่อสัตว์ในโจทย์มาเติม s โดยไม่เปลี่ยนตัวอักษรอื่น'], 'cat หนึ่งตัว หลายตัวคือ cats'],
    ['รูปพหูพจน์ของ box คือข้อใด?', 'boxes', 'boxs', 'boxies', 'box', ['สังเกตตัวอักษรท้ายคำนามในโจทย์', 'คำที่ลงท้ายด้วย x ต้องเติม es เพื่อให้ออกเสียงท้ายคำได้ชัด', 'คงคำเดิมไว้แล้วเติม es ต่อท้าย'], 'box ลงท้ายด้วย x พหูพจน์คือ boxes'],
    ['คำว่า "โรงเรียน" ในภาษาอังกฤษคือข้อใด?', 'school', 'house', 'park', 'market', ['โจทย์ถามชื่อสถานที่ ไม่ใช่สิ่งของ', 'สถานที่ที่เด็กไปเรียนหนังสือกับครูทุกวันคือโรงเรียน', 'เลือกคำภาษาอังกฤษที่แปลว่าโรงเรียน'], 'โรงเรียน = school'],
    ['เติมคำที่ถูกต้อง: This is ___ egg.', 'an', 'a', 'eggs', 'many egg', ['ดูเสียงแรกของคำนามหลังช่องว่าง', 'คำว่าไข่ในภาษาอังกฤษออกเสียงขึ้นต้นด้วยเสียงสระ เอะ', 'เลือกคำนำหน้าเอกพจน์สำหรับเสียงสระ'], 'egg ขึ้นต้นด้วยเสียงสระ จึงใช้ an: "This is an egg."'],
    ['เติมคำที่ถูกต้อง: I see two ___.', 'dogs', 'dog', 'doges', 'a dog', ['ตัวเลขหน้าช่องว่างบอกจำนวน', 'two หมายถึงสอง จึงต้องใช้คำนามรูปพหูพจน์', 'เปลี่ยนชื่อสัตว์เอกพจน์ให้เป็นพหูพจน์ด้วยการเติม s'], 'หลัง two ใช้คำนามพหูพจน์ dogs'],
    ['ข้อใดเป็นผลไม้?', 'banana', 'car', 'chair', 'book', ['โจทย์ให้แยกประเภทอาหารออกจากสิ่งของ', 'ตัวเลือกที่เป็นผลไม้สีเหลืองยาวและปอกเปลือกได้', 'เลือกชื่อผลไม้นั้น ไม่ใช่ยานพาหนะหรือเฟอร์นิเจอร์'], 'banana คือกล้วย เป็นผลไม้'],
    ['เติมคำที่ถูกต้อง: We saw ___ elephant at the zoo.', 'an', 'a', 'elephants', 'many elephant', ['ดูเสียงแรกของชื่อสัตว์หลังช่องว่าง', 'ชื่อสัตว์ตัวใหญ่มีงวงในข้อนี้ออกเสียงขึ้นต้นด้วยเสียงสระ เอะ', 'เลือกคำนำหน้าเอกพจน์ที่ใช้หน้าเสียงสระ'], 'elephant ขึ้นต้นด้วยเสียงสระ จึงใช้ an'],
    ['รูปพหูพจน์ของ baby คือข้อใด?', 'babies', 'babys', 'babyes', 'baby', ['สังเกตตัวอักษรสองตัวท้ายคำนาม', 'คำลงท้ายด้วย y และตัวก่อนหน้า y เป็นพยัญชนะ b', 'เปลี่ยน y เป็น i แล้วเติม es ต่อท้าย'], 'baby เปลี่ยนเป็น babies'],
  ],
  stage_2: [
    ['เติมคำที่ถูกต้อง: She ___ my teacher.', 'is', 'are', 'am', 'be', ['ดูประธานต้นประโยคก่อนเลือกกริยา be', 'She หมายถึงผู้หญิงคนเดียว เป็นเอกพจน์บุรุษที่สาม', 'ใช้กริยา be รูปเอกพจน์สำหรับประธานคนเดียวที่ไม่ใช่ผู้พูดเอง'], '"She is my teacher."'],
    ['เติมคำที่ถูกต้อง: They ___ friends.', 'are', 'is', 'am', 'be', ['ดูประธานต้นประโยคก่อนเลือกกริยา be', 'They หมายถึงพวกเขาหลายคน', 'ใช้กริยา be รูปพหูพจน์สำหรับประธานหลายคน'], '"They are friends."'],
    ['เติมคำที่ถูกต้อง: I ___ a student.', 'am', 'is', 'are', 'be', ['ประธานในข้อนี้เป็นผู้พูดเอง', 'I มีรูปกริยา be เฉพาะตัว ไม่ใช้ร่วมกับประธานอื่น', 'เลือกกริยา be ที่จับคู่กับ I เสมอ'], '"I am a student."'],
    ['เติมคำที่ถูกต้อง: He ___ a red bag.', 'has', 'have', 'is have', 'having', ['ประโยคบอกการมีสิ่งของ ไม่ใช่บอกสภาพ', 'He เป็นผู้ชายคนเดียว ประธานเอกพจน์บุรุษที่สาม', 'ใช้กริยาแสดงความเป็นเจ้าของรูปเอกพจน์ที่ลงท้ายด้วย s'], '"He has a red bag."'],
    ['เติมคำที่ถูกต้อง: We ___ two dogs.', 'have', 'has', 'is', 'am', ['ประโยคบอกการมีสัตว์เลี้ยง ไม่ใช่บอกสภาพ', 'We หมายถึงพวกเรา มากกว่าหนึ่งคน', 'ใช้กริยาแสดงความเป็นเจ้าของรูปพื้นฐานสำหรับประธานพหูพจน์'], '"We have two dogs."'],
    ['เติมคำที่ถูกต้อง: ___ is my mother.', 'She', 'Her', 'Hers', 'They', ['ช่องว่างอยู่ต้นประโยค ทำหน้าที่ประธาน', 'แม่เป็นผู้หญิงคนเดียว จึงใช้สรรพนามประธานเพศหญิงเอกพจน์', 'เลือกสรรพนามประธาน ไม่ใช่รูปแสดงความเป็นเจ้าของ'], '"She is my mother."'],
    ['เติมคำที่ถูกต้อง: The cat ___ under the table.', 'is', 'are', 'am', 'be', ['ดูจำนวนของประธาน The cat', 'แมวมีตัวเดียว เป็นเอกพจน์', 'ใช้กริยา be รูปเอกพจน์บอกตำแหน่งของแมว'], '"The cat is under the table."'],
    ['เติมคำที่ถูกต้อง: You ___ kind.', 'are', 'is', 'am', 'be', ['ประธานคือผู้ที่เรากำลังพูดด้วย', 'You ใช้กริยา be รูปเดียวกับประธานพหูพจน์ แม้หมายถึงคนเดียว', 'เลือกกริยา be ที่จับคู่กับ You'], '"You are kind."'],
    ['เติมคำที่ถูกต้อง: My father ___ tall.', 'is', 'are', 'am', 'be', ['ดูประธาน My father', 'พ่อเป็นคนเดียว เอกพจน์บุรุษที่สาม', 'ใช้กริยา be รูปเอกพจน์หน้าคำคุณศัพท์บอกความสูง'], '"My father is tall."'],
    ['เติมคำที่ถูกต้อง: ___ are in the park.', 'We', 'I', 'He', 'She', ['ดูกริยาหลังช่องว่างเพื่อย้อนหาประธานที่เข้าคู่กัน', 'กริยารูปนั้นใช้กับประธานพหูพจน์หรือผู้ฟัง ไม่ใช้กับคนเดียวบุรุษที่สาม', 'ประโยคบอกว่ากลุ่มของผู้พูดอยู่ในสวน จึงเลือกสรรพนามประธานที่หมายถึงพวกเรา'], '"We are in the park."'],
  ],
  stage_3: [
    ['เติมคำที่ถูกต้อง: I ___ up at six every day.', 'get', 'gets', 'getting', 'got', ['every day บอกว่าเป็นกิจวัตรปัจจุบัน', 'ประธาน I ใช้กริยารูปพื้นฐาน ไม่เติม s', 'ใส่กริยาที่แปลว่าตื่นหรือลุก ในรูปพื้นฐานหน้าคำว่า up'], '"I get up at six every day."'],
    ['เติมคำที่ถูกต้อง: She ___ to school by bus.', 'goes', 'go', 'going', 'gone', ['ประโยคบอกการเดินทางไปโรงเรียนเป็นกิจวัตร', 'She เป็นคนเดียว กริยาหลักต้องเติม es เพราะลงท้ายด้วย o', 'นำกริยาที่แปลว่าไป มาเติม es ให้เข้ากับประธานเอกพจน์'], '"She goes to school by bus."'],
    ['เติมคำที่ถูกต้อง: I can ___.', 'swim', 'swims', 'swimming', 'swam', ['คำหน้าช่องว่างบอกความสามารถ', 'หลังคำบอกความสามารถ กริยาต้องคงรูปพื้นฐาน ไม่เติม s หรือ ing', 'ใส่กริยาที่แปลว่ายน้ำในรูปพื้นฐาน'], '"I can swim."'],
    ['เติมคำที่ถูกต้อง: He ___ football on Sunday.', 'plays', 'play', 'playing', 'played yesterday', ['on Sunday บอกกิจวัตรประจำสัปดาห์', 'He เป็นคนเดียว กริยาปัจจุบันต้องเติม s', 'นำกริยาที่แปลว่าเล่น มาเติม s ท้ายคำ'], '"He plays football on Sunday."'],
    ['เติมคำที่ถูกต้อง: We ___ breakfast at seven.', 'eat', 'eats', 'eating', 'ate yesterday', ['เวลาอาหารเช้าบอกกิจวัตรประจำวัน', 'We เป็นประธานพหูพจน์ กริยาไม่เติม s', 'ใส่กริยาที่แปลว่ารับประทานในรูปพื้นฐาน'], '"We eat breakfast at seven."'],
    ['ตอบคำถาม: Can you sing? — Yes, I ___.', 'can', 'am', 'do sing', 'singing', ['คำแรกของคำถามคือคำบอกความสามารถ', 'ตอบรับสั้น ๆ ให้ใช้กริยาช่วยตัวเดียวกับที่ขึ้นต้นคำถาม', 'หลังผู้พูด I ให้ใส่คำบอกความสามารถนั้นเพียงคำเดียว'], '"Yes, I can."'],
    ['เติมคำที่ถูกต้อง: She can ___ a bike.', 'ride', 'rides', 'riding', 'rode', ['ช่องว่างอยู่หลังคำบอกความสามารถ', 'หลังคำนั้น กริยาไม่เติม s แม้ประธานเป็น She', 'ใส่กริยาที่แปลว่าขี่ ในรูปพื้นฐานหน้าคำว่าจักรยาน'], '"She can ride a bike."'],
    ['เติมคำที่ถูกต้อง: They ___ books in the library.', 'read', 'reads', 'reading', 'is read', ['ประโยคบอกกิจกรรมในห้องสมุด', 'They เป็นประธานพหูพจน์ กริยาไม่เติม s', 'ใส่กริยาที่แปลว่าอ่าน ในรูปพื้นฐาน'], '"They read books in the library."'],
    ['เติมคำที่ถูกต้อง: I ___ my teeth every morning.', 'brush', 'brushes', 'brushing', 'brushed yesterday', ['every morning บอกกิจวัตรตอนเช้า', 'ประธาน I ใช้กริยารูปพื้นฐาน ไม่เติม es', 'ใส่กริยาที่แปลว่าแปรง ในรูปพื้นฐานหน้าคำว่าฟัน'], '"I brush my teeth every morning."'],
    ['เติมคำที่ถูกต้อง: He cannot ___ fast.', 'run', 'runs', 'running', 'ran', ['ช่องว่างอยู่หลังคำปฏิเสธความสามารถ', 'หลังคำปฏิเสธนั้น กริยาต้องคงรูปพื้นฐาน ไม่เติม s หรือ ing', 'ใส่กริยาที่แปลว่าวิ่ง ในรูปพื้นฐานหน้าคำว่าอย่างเร็ว'], '"He cannot run fast."'],
  ],
  stage_4: [
    ['หนังสืออยู่บนโต๊ะ: The book is ___ the table.', 'on', 'in', 'under', 'behind', ['ดูตำแหน่งหนังสือเทียบกับพื้นผิวโต๊ะ', 'หนังสือวางอยู่ด้านบนของโต๊ะ ไม่ได้อยู่ข้างในหรือด้านใต้', 'เลือกคำบุพบทที่แปลว่าบน'], '"The book is on the table."'],
    ['แมวอยู่ในกล่อง: The cat is ___ the box.', 'in', 'on', 'under', 'next to', ['ดูตำแหน่งแมวเทียบกับกล่อง', 'แมวอยู่ภายในพื้นที่ของกล่อง มีขอบกล่องล้อมรอบ', 'เลือกคำบุพบทที่แปลว่าข้างใน'], '"The cat is in the box."'],
    ['เติมคำที่ถูกต้อง: ___ is your name?', 'What', 'Where', 'Who', 'How old', ['คำตอบที่ต้องการคือชื่อของคน', 'ถามข้อมูลว่าเป็นอะไร ใช้คำถามสำหรับข้อมูล ไม่ใช่สถานที่หรือบุคคล', 'เลือกคำถามที่แปลว่าอะไร วางหน้ากริยา is'], '"What is your name?"'],
    ['เติมคำที่ถูกต้อง: ___ do you live?', 'Where', 'What', 'Who', 'How', ['กริยา live บอกการอยู่อาศัย', 'คำตอบที่ต้องการคือสถานที่บ้านหรือเมืองที่อยู่', 'เลือกคำถามที่แปลว่าที่ไหน'], '"Where do you live?"'],
    ['เติมคำที่ถูกต้อง: ___ is she? — She is my sister.', 'Who', 'What', 'Where', 'How', ['คำตอบบอกความสัมพันธ์ว่าเป็นพี่สาวหรือน้องสาว', 'ถามตัวบุคคลว่าเป็นใคร ไม่ได้ถามสิ่งของหรือสถานที่', 'เลือกคำถามที่ใช้ถามบุคคล'], '"Who is she?"'],
    ['ลูกบอลอยู่ใต้เก้าอี้: The ball is ___ the chair.', 'under', 'on', 'in', 'behind', ['ดูตำแหน่งลูกบอลเทียบกับเก้าอี้', 'ลูกบอลอยู่ด้านล่างของเก้าอี้ ไม่ได้วางบนที่นั่ง', 'เลือกคำบุพบทที่แปลว่าใต้'], '"The ball is under the chair."'],
    ['เติมคำที่ถูกต้อง: ___ old are you?', 'How', 'What', 'Where', 'Who', ['คำหลังช่องว่างเกี่ยวกับอายุ', 'สำนวนถามอายุใช้คำถามที่แปลว่าอย่างไร คู่กับคำบอกความแก่', 'เลือกคำถามตัวแรกของสำนวนถามอายุ'], '"How old are you?"'],
    ['โรงเรียนอยู่ข้างสวน: The school is ___ the park.', 'next to', 'in', 'on', 'under', ['ดูตำแหน่งโรงเรียนเทียบกับสวน', 'โรงเรียนอยู่ด้านข้างติดกับสวน ไม่ได้อยู่ภายในสวน', 'เลือกวลีบุพบทที่แปลว่าข้าง ๆ'], '"The school is next to the park."'],
    ['เติมคำที่ถูกต้อง: ___ is this? — It is a pen.', 'What', 'Where', 'Who', 'How old', ['คำตอบบอกชนิดของสิ่งของคือปากกา', 'ถามว่าสิ่งนี้คืออะไร ไม่ได้ถามว่าเป็นใครหรืออยู่ที่ไหน', 'เลือกคำถามที่แปลว่าอะไร'], '"What is this?"'],
    ['รองเท้าอยู่หลังประตู: My shoes are ___ the door.', 'behind', 'in', 'on', 'under', ['ดูตำแหน่งรองเท้าเทียบกับประตู', 'รองเท้าอยู่ด้านหลังประตู ไม่ได้อยู่ใต้หรือบนประตู', 'เลือกคำบุพบทที่แปลว่าข้างหลัง'], '"My shoes are behind the door."'],
  ],
  stage_5: [
    ['เพื่อนทักว่า "Good morning." เราควรตอบว่าอย่างไร?', 'Good morning.', 'Good night.', 'Thank you.', 'Goodbye.', ['ดูช่วงเวลาของคำทักทายที่เพื่อนพูด', 'เป็นคำทักทายตอนเช้า ไม่ใช่ตอนกลางคืนหรือคำลา', 'ตอบกลับด้วยคำทักทายตอนเช้าแบบเดียวกัน'], 'Good morning แปลว่า สวัสดีตอนเช้า ตอบกลับด้วยคำเดียวกัน'],
    ['ตอบคำถาม: How are you?', "I'm fine, thank you.", 'My name is Nok.', 'I am ten.', 'See you.', ['คำถามถามสภาพว่าเป็นอย่างไรบ้าง', 'คำตอบควรบอกว่าสบายดี ไม่ใช่บอกชื่อหรืออายุ', 'ตอบว่าสบายดีและกล่าวขอบคุณผู้ถาม'], '"I\'m fine, thank you." แปลว่า สบายดี ขอบคุณ'],
    ['ตอบคำถาม: What is your name?', 'My name is Nok.', "I'm fine.", 'I am ten years old.', "You're welcome.", ['คำถามถามชื่อของผู้ตอบ', 'คำตอบต้องแนะนำชื่อตัวเอง ไม่ใช่บอกอายุหรือสภาพ', 'ใช้ประโยคที่แปลว่าฉันชื่อ แล้วตามด้วยชื่อในตัวเลือก'], '"My name is Nok." แปลว่า ฉันชื่อนก'],
    ['เพื่อนพูดว่า "Thank you." เราควรตอบว่าอย่างไร?', "You're welcome.", 'Good night.', 'I am fine.', 'Stand up.', ['เพื่อนเพิ่งกล่าวขอบคุณเรา', 'คำตอบรับคำขอบคุณใช้บอกว่าไม่เป็นไรหรือยินดี', 'เลือกประโยคตอบรับคำขอบคุณ ไม่ใช่คำทักทายหรือคำสั่ง'], '"You\'re welcome." แปลว่า ไม่เป็นไร / ยินดี'],
    ['ขออนุญาตไปห้องน้ำ: "May I go to the toilet, please?" ครูตอบว่าอย่างไร?', 'Yes, you may.', 'No, I am not.', 'I am fine.', 'Good night.', ['ประโยคของเราขึ้นต้นด้วยการขออนุญาตไปห้องน้ำ', 'ครูอนุญาต จึงตอบรับด้วยรูปเดียวกับคำขออนุญาต', 'เลือกคำตอบที่แปลว่าได้ อนุญาตให้ไปได้'], '"Yes, you may." แปลว่า ได้เลย'],
    ['ครูพูดว่า "Stand up, please." หมายความว่าอย่างไร?', 'ลุกขึ้นยืน', 'นั่งลง', 'เปิดหนังสือ', 'เงียบ ๆ', ['แยกคำสั่งออกเป็นสองส่วน', 'stand แปลว่ายืน และ up บอกทิศขึ้น', 'รวมความหมายเป็นการเปลี่ยนจากท่านั่งไปเป็นท่ายืน'], 'Stand up, please. แปลว่า กรุณาลุกขึ้นยืน'],
    ['ตอบคำถาม: How old are you?', 'I am ten years old.', 'My name is Nok.', "I'm fine.", 'Thank you.', ['คำถามถามจำนวนอายุ', 'คำตอบต้องบอกตัวเลขอายุเป็นปี ไม่ใช่ชื่อ', 'ใช้ประโยคบอกอายุของผู้พูดตามด้วยจำนวนปี'], '"I am ten years old." แปลว่า ฉันอายุสิบขวบ'],
    ['เพื่อนใหม่พูดว่า "Nice to meet you." เราควรตอบว่าอย่างไร?', 'Nice to meet you, too.', 'Good night.', 'I am ten.', 'Stand up.', ['เพื่อนใหม่บอกว่ายินดีที่ได้รู้จักเรา', 'ตอบกลับด้วยความรู้สึกเดียวกัน และเพิ่มคำว่าเช่นกัน', 'เลือกประโยคยินดีที่ได้รู้จักที่มีคำว่าเช่นกันอยู่ท้ายประโยค'], '"Nice to meet you, too." แปลว่า ยินดีที่ได้รู้จักเช่นกัน'],
    ['เราพูดว่า "Sorry I\'m late." ครูตอบว่าอย่างไร?', "That's okay.", 'Good morning.', 'My name is Nok.', 'See you tomorrow.', ['เราขอโทษที่มาสาย', 'ครูตอบรับคำขอโทษว่าไม่เป็นไร ไม่ได้ทักทายหรือถามชื่อ', 'เลือกประโยคสั้น ๆ ที่แปลว่าไม่เป็นไร'], '"That\'s okay." แปลว่า ไม่เป็นไร'],
    ['เพื่อนพูดว่า "See you tomorrow." หมายความว่าอย่างไร?', 'แล้วเจอกันพรุ่งนี้', 'ราตรีสวัสดิ์', 'ขอบคุณมาก', 'สบายดีไหม', ['แยกประโยคตามคำสำคัญ', 'tomorrow แปลว่าพรุ่งนี้ ส่วน see you คือพบกัน', 'รวมเป็นความหมายว่านัดพบกันอีกในวันถัดไป'], 'See you tomorrow. แปลว่า แล้วเจอกันพรุ่งนี้'],
  ],
};

const P4_SCIENCE_SEEDS: Record<string, readonly P4Seed[]> = {
  stage_1: [
    ['ส่วนใดของพืชทำหน้าที่ดูดน้ำและแร่ธาตุจากดิน?', 'ราก', 'ใบ', 'ดอก', 'ผล', ['สังเกตตำแหน่งของส่วนที่ถาม: มันอยู่ใต้ดินและสัมผัสดินโดยตรง ไม่ได้อยู่บนกิ่งหรือปลายยอด', 'แยกหน้าที่แต่ละส่วน: ส่วนสีเขียวสร้างอาหาร ส่วนที่บานไว้สืบพันธุ์ ส่วนที่กลายเป็นผลไว้ห่อเมล็ด เหลือส่วนใต้ดินที่รับของจากดิน', 'เลือกส่วนที่อยู่ใต้ดินและทำหน้าที่ยึดต้นพร้อมรับน้ำจากดิน'], 'รากทำหน้าที่ยึดลำต้นและดูดน้ำกับแร่ธาตุจากดิน'],
    ['ส่วนใดของพืชทำหน้าที่สร้างอาหาร?', 'ใบ', 'ราก', 'ดอก', 'เมล็ด', ['สังเกตส่วนสีเขียวแผ่กว้างบนกิ่ง ทำหน้าที่รับแสงเป็นหลัก', 'พืชสร้างอาหารด้วยการสังเคราะห์ด้วยแสง ต้องใช้พื้นผิวสีเขียวที่มีคลอโรฟิลล์รับแสง น้ำ และอากาศ ส่วนใต้ดินรับน้ำ ส่วนที่บานสืบพันธุ์', 'เลือกส่วนสีเขียวแผ่นแบนที่อยู่ตามกิ่งและรับแสงแดดมากที่สุด'], 'ใบใช้แสงแดด น้ำ และอากาศสร้างอาหารให้พืช'],
    ['สัตว์ใดออกลูกเป็นไข่?', 'ไก่', 'สุนัข', 'แมว', 'วัว', ['แยกสัตว์ตามวิธีออกลูก: กลุ่มหนึ่งออกลูกเป็นตัวแล้วให้นม อีกกลุ่มวางไข่แล้วฟัก', 'สุนัข แมว วัว เป็นสัตว์เลี้ยงลูกด้วยนม ออกลูกเป็นตัวทั้งหมด จึงตัดออก เหลือสัตว์ปีกในตัวเลือก', 'เลือกสัตว์ปีกที่วางไข่ในรังและฟักไข่จนเป็นตัว'], 'ไก่ออกลูกเป็นไข่ ส่วนสุนัข แมว และวัวออกลูกเป็นตัว'],
    ['พืชต้องการสิ่งใดในการสร้างอาหาร?', 'แสงแดด น้ำ และอากาศ', 'ความมืดเท่านั้น', 'เสียงเพลง', 'น้ำแข็ง', ['การสังเคราะห์ด้วยแสงต้องมีวัตถุดิบจากสิ่งแวดล้อม ไม่ใช่เสียงหรือความเย็นจัด', 'นึกถึงตอนกลางวันใต้ต้นไม้: พืชรับพลังงานจากดวงอาทิตย์ ดูดของเหลวจากดิน และรับแก๊สจากรอบตัว', 'เลือกตัวเลือกที่รวมครบทั้งพลังงานจากดวงอาทิตย์ ของเหลวจากดิน และแก๊สในบรรยากาศ'], 'พืชใช้แสงแดด น้ำ และอากาศในการสร้างอาหาร'],
    ['สัตว์ใดเป็นสัตว์เลี้ยงลูกด้วยนม?', 'ช้าง', 'กบ', 'งู', 'นกกระจอก', ['สัตว์เลี้ยงลูกด้วยนมมีลักษณะเด่นคือออกลูกเป็นตัวและแม่ให้นมลูก', 'กบ งู ออกลูกเป็นไข่ ส่วนนกกระจอกก็วางไข่ เหลือสัตว์ตัวใหญ่ที่มีงวงและใบหูใหญ่', 'เลือกสัตว์บกตัวใหญ่ที่ออกลูกเป็นตัวและให้นมลูก'], 'ช้างออกลูกเป็นตัวและให้นมลูก จึงเป็นสัตว์เลี้ยงลูกด้วยนม'],
    ['ดอกไม้มีหน้าที่สำคัญอย่างไร?', 'สืบพันธุ์และสร้างเมล็ด', 'ดูดน้ำจากดิน', 'ยึดลำต้น', 'เก็บอาหารไว้ในดิน', ['สังเกตว่าหลังส่วนที่บานโรยไป มักมีผลเล็ก ๆ เกิดขึ้นแทนที่', 'หน้าที่ดูดน้ำและยึดลำต้นเป็นของส่วนใต้ดิน ส่วนเก็บอาหารในดินก็ไม่ใช่ของส่วนที่บาน หน้าที่ของส่วนที่บานเกี่ยวกับการขยายพันธุ์', 'เลือกตัวเลือกที่บอกว่าส่วนที่บานช่วยให้พืชขยายพันธุ์และเกิดรุ่นต่อไปในผล'], 'ดอกทำหน้าที่สืบพันธุ์ เมื่อผสมเกสรแล้วจะสร้างเมล็ด'],
    ['สัตว์ใดอาศัยอยู่ในน้ำเป็นหลัก?', 'ปลา', 'ไก่', 'แมว', 'ผีเสื้อ', ['สังเกตอวัยวะหายใจ: สัตว์ที่อยู่ในน้ำตลอดใช้เหงือกดึงออกซิเจนจากน้ำ', 'ไก่ แมว ผีเสื้อ ใช้ชีวิตบนบกและหายใจด้วยปอดหรือรูหายใจในอากาศ เหลือสัตว์ที่มีครีบและเกล็ด', 'เลือกสัตว์มีครีบที่ว่ายและหายใจใต้น้ำตลอดเวลา'], 'ปลาอาศัยอยู่ในน้ำและหายใจด้วยเหงือก'],
    ['เมล็ดพืชต้องการสิ่งใดจึงจะงอกได้?', 'น้ำและอากาศ', 'แสงแดดจัดเท่านั้น', 'น้ำแข็ง', 'ดินแห้งสนิท', ['เมล็ดที่แห้งสนิทจะยังนิ่ง ต้องได้รับความชื้นก่อนเปลือกจึงอ่อนและต้นอ่อนเริ่มโต', 'ความเย็นจัดและดินแห้งทำให้งอกไม่ได้ แสงจัดอย่างเดียวไม่พอเพราะเมล็ดใต้ดินยังงอกได้ถ้าชุ่มและหายใจได้', 'เลือกตัวเลือกที่มีทั้งความชื้นให้เมล็ดดูดเข้าไป และแก๊สสำหรับหายใจของต้นอ่อน'], 'เมล็ดต้องการน้ำ อากาศ และอุณหภูมิที่พอเหมาะในการงอก'],
    ['หนอนผีเสื้อกินอะไรเป็นอาหารหลัก?', 'ใบไม้', 'เนื้อสัตว์', 'น้ำหวานจากดอกไม้เท่านั้น', 'เมล็ดข้าว', ['สังเกตช่วงชีวิตก่อนเข้าดักแด้: ตัวอ่อนสีเขียวเกาะอยู่บนพืชและกัดกินส่วนสีเขียวของพืช', 'ตัวเต็มวัยดูดน้ำหวาน แต่ระยะหนอนต้องกินอาหารแข็งจากพืชเพื่อโตเร็ว ไม่กินเนื้อและไม่กินเมล็ดข้าวเป็นหลัก', 'เลือกอาหารที่เป็นส่วนสีเขียวของพืชที่หนอนกัดกินจนแหว่ง'], 'หนอนผีเสื้อกินใบไม้เป็นอาหารก่อนเข้าดักแด้'],
    ['ต้นไม้ช่วยโลกของเราอย่างไร?', 'ให้ออกซิเจนและร่มเงา', 'ทำให้อากาศร้อนขึ้น', 'ดูดแสงแดดจนหมด', 'ทำให้ฝนไม่ตก', ['ตอนพืชสร้างอาหาร พืชปล่อยแก๊สชนิดหนึ่งออกมาทางส่วนสีเขียว', 'แก๊สนั้นคือสิ่งที่มนุษย์และสัตว์ต้องหายใจเข้า ส่วนทรงพุ่มกว้างยังบังแสงแดดให้พื้นข้างล่างเย็นลง', 'เลือกตัวเลือกที่รวมประโยชน์สองอย่าง: ปล่อยแก๊สสำหรับหายใจ และบังแดดให้เกิดที่เย็นใต้ทรงพุ่ม'], 'ต้นไม้สร้างอาหารและปล่อยออกซิเจน ทั้งยังให้ร่มเงาและความชุ่มชื้น'],
  ],
  stage_2: [
    ['อาหารหมู่ใดให้พลังงานแก่ร่างกายเป็นหลัก?', 'ข้าว แป้ง และน้ำตาล', 'ผักใบเขียว', 'ผลไม้', 'น้ำมันและไขมันเท่านั้น', ['อาหารหมู่ที่ 1 เป็นหมู่ให้พลังงานหลัก กินปริมาณมากสุดในแต่ละมื้อ', 'ผักผลไม้ให้วิตามิน ไขมันให้พลังงานสำรอง แต่พลังงานหลักประจำวันมาจากอาหารจานหลักที่ทำให้อิ่มและมีแรงวิ่งเล่น', 'เลือกหมู่ที่เป็นอาหารหลักในจานทุกมื้อ ไม่ใช่หมู่ผัก ผลไม้ หรือไขมันล้วน'], 'ข้าวและแป้งเป็นอาหารหมู่ที่ให้พลังงานหลักแก่ร่างกาย'],
    ['อวัยวะใดทำหน้าที่สูบฉีดเลือดไปทั่วร่างกาย?', 'หัวใจ', 'ปอด', 'กระเพาะอาหาร', 'สมอง', ['คลำกลางอกจะรู้สึกการเต้นเป็นจังหวะตุ้บ ๆ ตลอดเวลาแม้ตอนนั่งนิ่ง', 'ปอดแลกเปลี่ยนแก๊ส กระเพาะย่อยอาหาร สมองสั่งการ ส่วนอวัยวะที่เต้นคือปั๊มดันของเหลวสีแดงไปทั่วตัว', 'เลือกอวัยวะในอกที่ทำหน้าที่เป็นปั๊มดันเลือดไปเลี้ยงทุกส่วน'], 'หัวใจสูบฉีดเลือดไปเลี้ยงส่วนต่าง ๆ ของร่างกาย'],
    ['ฟันมีหน้าที่อะไร?', 'บดเคี้ยวอาหาร', 'หายใจ', 'สูบฉีดเลือด', 'มองเห็น', ['สังเกตสิ่งที่อยู่ในปากและสัมผัสอาหารเป็นอย่างแรกเมื่อกัดคำแรก', 'การหายใจใช้จมูกและปอด การมองเห็นใช้ตา การดันเลือดใช้ปั๊มในอก ส่วนในปากใช้ตัดและบดอาหารให้ชิ้นเล็กลงก่อนกลืน', 'เลือกหน้าที่เกี่ยวกับการกัด ฉีก และบดอาหารในปากให้ละเอียด'], 'ฟันทำหน้าที่กัด ฉีก และบดเคี้ยวอาหารให้ละเอียด'],
    ['ผักและผลไม้ให้สารอาหารใดเป็นหลัก?', 'วิตามินและใยอาหาร', 'พลังงานจากแป้ง', 'โปรตีนจากเนื้อ', 'ไขมัน', ['ผักผลไม้ไม่ใช่แหล่งพลังงานหลักและไม่ใช่โปรตีน แต่ช่วยให้ร่างกายต้านโรคและขับถ่ายดี', 'สารกลุ่มหนึ่งช่วยป้องกันโรคขาดสารอาหาร อีกส่วนเป็นเส้นใยที่ลำไส้ย่อยไม่ได้แต่ช่วยกวาดของเสีย', 'เลือกตัวเลือกที่รวมสารป้องกันโรคขาดสารอาหารกับเส้นใยช่วยขับถ่าย'], 'ผักและผลไม้ให้วิตามิน เกลือแร่ และใยอาหาร'],
    ['ก่อนกินอาหาร เราควรทำสิ่งใดเพื่อป้องกันเชื้อโรค?', 'ล้างมือให้สะอาด', 'วิ่งเล่นก่อน', 'กินขนมก่อน', 'นอนหลับก่อน', ['มือสัมผัสโต๊ะ ลูกบิด และของเล่นมาทั้งวัน จึงมีเชื้อโรคติดอยู่แม้ดูไม่สกปรก', 'เชื้อโรคจากมือจะติดไปกับอาหารที่หยิบเข้าปาก วิธีตัดทางเข้าคือกำจัดเชื้อที่มือก่อนหยิบอาหาร ไม่ใช่การวิ่ง นอน หรือกินขนมก่อน', 'เลือกการกระทำที่ใช้สบู่กับน้ำทำความสะอาดมือทั้งสองข้างก่อนมื้ออาหาร'], 'การล้างมือก่อนกินอาหารช่วยป้องกันเชื้อโรคเข้าสู่ร่างกาย'],
    ['สัตว์ใดกินพืชเป็นอาหาร?', 'วัว', 'เสือ', 'สิงโต', 'จระเข้', ['สังเกตฟันและอาหาร: สัตว์กินพืชมีฟันบดแบนและเล็มหญ้าเป็นฝูงในทุ่ง', 'เสือ สิงโต จระเข้ ล่าเนื้อสัตว์กินทั้งหมด เหลือสัตว์เลี้ยงในฟาร์มที่กินหญ้าและฟาง', 'เลือกสัตว์เลี้ยงตัวใหญ่ที่เล็มหญ้าและเคี้ยวเอื้อง'], 'วัวกินหญ้าและพืชเป็นอาหาร'],
    ['สัตว์ใดกินสัตว์อื่นเป็นอาหาร?', 'เสือ', 'วัว', 'กระต่าย', 'ช้าง', ['สัตว์กินเนื้อมีเขี้ยวแหลม กรงเล็บ และล่าเหยื่อ', 'สัตว์เลี้ยงในฟาร์ม กระต่าย และช้างกินพืชทั้งหมด เหลือสัตว์นักล่าลายทางในป่า', 'เลือกสัตว์นักล่าลายทางที่มีเขี้ยวและกรงเล็บไว้จับเหยื่อ'], 'เสือล่าสัตว์อื่นกินเป็นอาหาร'],
    ['ทำไมต้นไม้จึงเป็น "ผู้ผลิต" ในธรรมชาติ?', 'เพราะสร้างอาหารเองได้', 'เพราะกินสัตว์อื่น', 'เพราะเคลื่อนที่ได้เร็ว', 'เพราะไม่มีชีวิต', ['คำว่า ผู้ผลิต ในห่วงโซ่อาหารหมายถึงสิ่งมีชีวิตที่ทำอาหารขึ้นมาเอง ไม่ต้องกินสิ่งมีชีวิตอื่น', 'ต้นไม้ใช้แสง น้ำ อากาศ ปรุงอาหารของตัวเอง ส่วนสัตว์ต้องกินพืชหรือสัตว์อื่นจึงเป็นผู้บริโภค', 'เลือกเหตุผลที่บอกว่าต้นไม้ปรุงอาหารของตัวเองได้โดยไม่ต้องล่า'], 'ต้นไม้สร้างอาหารเองจากแสงแดด จึงเป็นผู้ผลิตในห่วงโซ่อาหาร'],
    ['เราควรทิ้งขยะพลาสติกอย่างไร?', 'ทิ้งลงถังขยะและแยกขยะ', 'ทิ้งลงแม่น้ำ', 'ทิ้งไว้บนถนน', 'เผาในห้องเรียน', ['พลาสติกย่อยสลายยากหลายร้อยปี ถ้าลงแม่น้ำจะทำร้ายสัตว์น้ำและอุดตันทางน้ำ', 'วิธีที่ถูกคือเก็บให้พ้นแหล่งน้ำและถนน ใส่ภาชนะที่จัดไว้ และแยกประเภทเพื่อนำกลับไปใช้ใหม่ ไม่เผาในที่ปิด', 'เลือกวิธีที่นำพลาสติกไปใส่ภาชนะรองรับและแยกประเภทเพื่อรีไซเคิล'], 'ควรทิ้งขยะลงถังและแยกขยะเพื่อนำไปรีไซเคิล ไม่ทิ้งลงแหล่งน้ำ'],
    ['น้ำดื่มที่ปลอดภัยควรเป็นอย่างไร?', 'สะอาด ไม่มีสีและกลิ่นผิดปกติ', 'ขุ่นและมีตะกอน', 'มีกลิ่นเหม็น', 'มีแมลงลอยอยู่', ['น้ำที่ปลอดภัยต้องไม่มีเชื้อโรคและสิ่งปนเปื้อนที่ทำให้ท้องเสีย', 'น้ำขุ่นมีตะกอน น้ำมีกลิ่น หรือมีแมลงลอย ล้วนเป็นสัญญาณปนเปื้อน ต้องตัดออกทั้งหมด', 'เลือกน้ำที่ใส ไม่ขุ่น ไม่มีกลิ่นแปลก และไม่มีสิ่งลอยปนอยู่'], 'น้ำดื่มที่ปลอดภัยต้องสะอาด ไม่มีสี กลิ่น หรือสิ่งปนเปื้อน'],
  ],
  stage_3: [
    ['น้ำแข็งจัดอยู่ในสถานะใด?', 'ของแข็ง', 'ของเหลว', 'แก๊ส', 'พลาสมา', ['สถานะของสสารดูจากรูปร่าง: ถ้าหยิบจับเป็นก้อนและรูปร่างไม่เปลี่ยนตามภาชนะ แสดงว่าโมเลกุลเกาะกันแน่น', 'น้ำในแก้วไหลเปลี่ยนรูปตามแก้ว ไอน้ำฟุ้งกระจาย ส่วนก้อนน้ำแข็งคงรูปเดิมแม้ย้ายภาชนะ', 'เลือกสถานะที่ก้อนน้ำแข็งคงรูปร่างและปริมาตรเดิม ไม่ไหลตามภาชนะ'], 'น้ำแข็งเป็นของแข็ง มีรูปร่างและปริมาตรคงที่'],
    ['ไอน้ำจัดอยู่ในสถานะใด?', 'แก๊ส', 'ของแข็ง', 'ของเหลว', 'ของเหนียว', ['ไอน้ำมองเห็นเป็นควันขาวที่ลอยฟุ้งและกระจายเต็มพื้นที่ ไม่คงรูปเป็นก้อน', 'ของที่คงรูปคือก้อนน้ำแข็ง ของที่ไหลตามภาชนะคือน้ำ ส่วนสิ่งที่ฟุ้งกระจายเต็มภาชนะคือสถานะที่โมเลกุลห่างกันที่สุด', 'เลือกสถานะที่ฟุ้งกระจายเต็มภาชนะและไม่มีรูปร่างคงที่'], 'ไอน้ำเป็นแก๊ส กระจายเต็มภาชนะที่บรรจุ'],
    ['น้ำในแก้วจัดอยู่ในสถานะใด?', 'ของเหลว', 'ของแข็ง', 'แก๊ส', 'ผง', ['น้ำในแก้วเทย้ายไปขวดก็เปลี่ยนรูปร่างตามขวด แต่ปริมาณยังเท่าเดิม', 'ก้อนน้ำแข็งคงรูปเดิม ไอน้ำฟุ้งเต็มพื้นที่ ส่วนน้ำไหลได้และผิวด้านบนราบเรียบตามภาชนะ', 'เลือกสถานะที่ไหลได้ เปลี่ยนรูปตามภาชนะ แต่ปริมาตรคงที่'], 'น้ำเป็นของเหลว ไหลได้และมีรูปร่างตามภาชนะ'],
    ['วัสดุใดนำไฟฟ้าได้ดี?', 'ทองแดง', 'ไม้แห้ง', 'ยางลบ', 'พลาสติก', ['สายไฟต้องใช้วัสดุที่กระแสไฟฟ้าไหลผ่านได้ง่าย โลหะส่วนใหญ่มีสมบัตินี้', 'ไม้แห้ง ยางลบ พลาสติก เป็นฉนวนไฟฟ้าทั้งหมด เหลือโลหะสีส้มแดงที่ใช้ทำแกนสายไฟ', 'เลือกโลหะสีส้มแดงที่อยู่แกนกลางของสายไฟบ้าน'], 'ทองแดงเป็นโลหะที่นำไฟฟ้าได้ดี จึงใช้ทำสายไฟ'],
    ['วัสดุใดเป็นวัสดุจากธรรมชาติ?', 'ไม้', 'พลาสติก', 'แก้ว', 'เหล็กกล้า', ['วัสดุจากธรรมชาติคือวัสดุที่ได้จากสิ่งมีชีวิตหรือธรรมชาติโดยตรง ไม่ผ่านการสังเคราะห์ในโรงงาน', 'พลาสติก แก้ว เหล็กกล้า ล้วนผลิตและแปรรูปในโรงงาน เหลือวัสดุที่ตัดมาจากลำต้นของต้นพืชยืนต้น', 'เลือกวัสดุที่ได้จากการตัดลำต้นพืชยืนต้นมาแปรรูปเป็นแผ่น'], 'ไม้ได้จากต้นไม้ เป็นวัสดุจากธรรมชาติ'],
    ['น้ำแข็งจะหลอมเหลวเมื่อใด?', 'เมื่อได้รับความร้อน', 'เมื่ออยู่ในช่องแช่แข็ง', 'เมื่อไม่มีแสง', 'เมื่อถูกแช่น้ำเย็นจัด', ['การเปลี่ยนสถานะจากก้อนแข็งเป็นน้ำต้องใช้พลังงานความร้อนทำให้โมเลกุลเคลื่อนเร็วขึ้น', 'ในช่องแช่แข็งและน้ำเย็นจัด อุณหภูมิต่ำจึงคงเป็นก้อน ส่วนกลางแดดหรือในห้องอุ่น อุณหภูมิสูงขึ้นจนละลาย', 'เลือกเงื่อนไขที่อุณหภูมิรอบก้อนน้ำแข็งสูงขึ้นจนมันละลายเป็นน้ำ'], 'น้ำแข็งได้รับความร้อนจะหลอมเหลวกลายเป็นน้ำ'],
    ['เมื่อน้ำได้รับความร้อนจนเดือด จะกลายเป็นอะไร?', 'ไอน้ำ', 'น้ำแข็ง', 'เกลือ', 'น้ำมัน', ['เมื่อน้ำเดือด ฟองอากาศผุดขึ้นและมีควันขาวลอยจากปากกา', 'ความร้อนทำให้น้ำเปลี่ยนจากของเหลวกลายเป็นสถานะที่ฟุ้งกระจาย ไม่ใช่กลับไปเป็นก้อนแข็งหรือกลายเป็นเกลือ', 'เลือกสิ่งที่ลอยขึ้นจากน้ำเดือดเป็นควันขาวและกระจายในอากาศ'], 'น้ำเดือดจะระเหยกลายเป็นไอน้ำ'],
    ['วัตถุใดลอยน้ำได้?', 'ไม้แห้ง', 'ก้อนหิน', 'เหรียญโลหะ', 'ตะปูเหล็ก', ['วัตถุจะลอยถ้าความหนาแน่นน้อยกว่าน้ำและไม่ดูดน้ำจนหนัก', 'หิน เหรียญ ตะปู เป็นวัสดุหนักแน่นจมทันที เหลือท่อนวัสดุจากลำต้นพืชที่เบาและมีช่องอากาศ', 'เลือกท่อนวัสดุธรรมชาติเบา ๆ ที่วางบนผิวน้ำแล้วไม่จม'], 'ไม้แห้งมีความหนาแน่นน้อยกว่าน้ำ จึงลอยน้ำได้'],
    ['วัสดุใดโปร่งใส มองทะลุผ่านได้ชัดเจน?', 'กระจกใส', 'ไม้กระดาน', 'กระดาษแข็ง', 'ผ้าหนา', ['วัสดุโปร่งใสยอมให้แสงผ่านเกือบทั้งหมด จึงมองเห็นของอีกด้านชัดเจน', 'กระดาน กระดาษแข็ง ผ้าหนา ล้วนทึบแสงมองทะลุไม่ได้ เหลือวัสดุทำหน้าต่างและแว่นตา', 'เลือกวัสดุทำหน้าต่างที่แสงผ่านและมองเห็นทะลุชัดเจน'], 'กระจกใสเป็นวัสดุโปร่งใส แสงผ่านได้และมองเห็นทะลุ'],
    ['ผ้าชนิดใดเหมาะสำหรับเช็ดน้ำที่หกมากที่สุด?', 'ผ้าฝ้ายที่ดูดซับน้ำได้ดี', 'แผ่นพลาสติก', 'แผ่นโลหะ', 'กระดาษเคลือบมัน', ['วัสดุเช็ดน้ำต้องมีเส้นใยที่มีช่องเล็ก ๆ ดูดของเหลวเข้าไปเก็บไว้', 'พลาสติก โลหะ กระดาษเคลือบมัน น้ำกลิ้งบนผิวไม่ซึมเข้าไป เหลือผ้าจากเส้นใยธรรมชาติแบบผ้าเช็ดตัว', 'เลือกผ้าเส้นใยธรรมชาติที่ซับน้ำเข้าไปในเนื้อผ้าได้มาก'], 'ผ้าฝ้ายดูดซับน้ำได้ดี จึงเหมาะสำหรับเช็ดน้ำที่หก'],
  ],
  stage_4: [
    ['แรงโน้มถ่วงของโลกดึงวัตถุไปทางใด?', 'ดึงลงสู่พื้นโลก', 'ผลักขึ้นสู่ท้องฟ้า', 'ดึงไปทางทิศเหนือ', 'ผลักออกจากโลก', ['ปล่อยของจากมือ ของจะตกในทิศเดียวกันเสมอไม่ว่าจะปล่อยที่ไหนบนโลก', 'ถ้าแรงนี้ผลักขึ้น ของจะลอยไปท้องฟ้า ถ้าดึงไปทิศเหนือ ของจะไหลไปทางนั้น แต่จริง ๆ ของตกต่ำลงทุกครั้ง', 'เลือกทิศที่ลูกบอลตกลงเมื่อปล่อยจากมือ คือทิศต่ำลงหาพื้น'], 'แรงโน้มถ่วงดึงวัตถุทุกชิ้นลงสู่พื้นโลก'],
    ['เงาเกิดขึ้นเมื่อใด?', 'เมื่อวัตถุทึบแสงขวางทางแสง', 'เมื่อไม่มีวัตถุเลย', 'เมื่อแสงผ่านกระจกใส', 'เมื่ออยู่ในที่มืดสนิท', ['แสงเดินทางเป็นเส้นตรง เมื่อมีของทึบกั้น แสงผ่านไปด้านหลังไม่ได้', 'บริเวณด้านหลังของที่กั้นจึงมืดเป็นรูปตามของนั้น ถ้าไม่มีของกั้นหรือแสงผ่านกระจกใส จะไม่เกิดบริเวณมืดชัด', 'เลือกเงื่อนไขที่มีของทึบกั้นเส้นทางแสงจนเกิดบริเวณมืดด้านหลัง'], 'เงาเกิดเมื่อวัตถุทึบแสงขวางทางเดินของแสง'],
    ['ข้อใดเป็นแหล่งกำเนิดแสงจากธรรมชาติ?', 'ดวงอาทิตย์', 'หลอดไฟ', 'เทียนไข', 'ไฟฉาย', ['แหล่งแสงธรรมชาติคือสิ่งที่ให้แสงเองโดยมนุษย์ไม่ได้สร้าง', 'หลอดไฟ เทียน ไฟฉาย มนุษย์จุดหรือเปิดเองทั้งหมด เหลือดาวฤกษ์ที่ส่องโลกตอนกลางวัน', 'เลือกดาวฤกษ์ที่ให้แสงสว่างแก่โลกในเวลากลางวัน'], 'ดวงอาทิตย์เป็นแหล่งกำเนิดแสงจากธรรมชาติ'],
    ['วัสดุใดเป็นวัตถุทึบแสง?', 'ไม้กระดาน', 'กระจกใส', 'น้ำใส', 'พลาสติกใส', ['วัตถุทึบแสงคือวัตถุที่แสงผ่านไม่ได้เลย จึงเกิดเงาชัดด้านหลัง', 'กระจก น้ำ พลาสติกแบบใส แสงผ่านได้ทั้งหมด เหลือแผ่นวัสดุหนาจากลำต้นพืชที่ใช้ทำรั้วและโต๊ะ', 'เลือกแผ่นวัสดุหนาที่แสงผ่านไม่ได้และทำให้เกิดเงา'], 'ไม้กระดานเป็นวัตถุทึบแสง แสงผ่านไม่ได้จึงเกิดเงา'],
    ['แม่เหล็กดูดวัตถุใดได้?', 'ตะปูเหล็ก', 'ไม้บรรทัดพลาสติก', 'ยางลบ', 'กระดาษ', ['แม่เหล็กดูดเฉพาะโลหะกลุ่มเหล็ก ไม่ดูดพลาสติก ยาง หรือกระดาษ', 'ไม้บรรทัดพลาสติก ยางลบ กระดาษ ไม่ใช่โลหะกลุ่มนั้น เหลือของโลหะปลายแหลมที่ใช้ค้อนตอกยึดไม้', 'เลือกของโลหะปลายแหลมที่ถูกแม่เหล็กดูดติดเมื่อนำเข้าใกล้'], 'แม่เหล็กดูดเหล็กได้ เช่น ตะปูเหล็กและคลิปหนีบกระดาษ'],
    ['การผลักประตูทำให้ประตูเป็นอย่างไร?', 'เคลื่อนที่เปิดออก', 'หยุดนิ่งกว่าเดิม', 'เปลี่ยนสี', 'มีน้ำหนักมากขึ้น', ['แรงผลักคือแรงที่ดันวัตถุให้ห่างจากตัวผู้ผลัก', 'ประตูที่ปิดนิ่งเมื่อถูกดัน บานประตูจะหมุนรอบบานพับไปด้านหน้า ไม่เปลี่ยนสีและไม่หนักขึ้น', 'เลือกผลที่บานประตูหมุนเปิดไปด้านที่ถูกผลัก'], 'แรงผลักทำให้ประตูที่หยุดนิ่งเคลื่อนที่เปิดออก'],
    ['แสงเดินทางเป็นอย่างไร?', 'เดินทางเป็นเส้นตรง', 'เดินทางเป็นวงกลม', 'เดินทางโค้งไปมาเอง', 'ไม่เดินทางเลย', ['ลำแสงจากไฟฉายพุ่งไปข้างหน้าโดยไม่โค้งเลี้ยวเอง', 'เพราะแสงไม่โค้งอ้อมวัตถุ เมื่อมีของทึบกั้นจึงเกิดเงาด้านหลังพอดี ถ้าแสงโค้งได้เงาจะไม่เกิด', 'เลือกแบบการเดินทางของแสงที่พุ่งตรงไปข้างหน้าโดยไม่โค้ง'], 'แสงเดินทางเป็นเส้นตรง จึงเกิดเงาเมื่อมีวัตถุขวาง'],
    ['วัตถุที่หยุดนิ่งจะเริ่มเคลื่อนที่เมื่อใด?', 'เมื่อมีแรงมากระทำ', 'เมื่อไม่มีใครมอง', 'เมื่อเวลาผ่านไปเฉย ๆ', 'เมื่ออยู่ในที่มืด', ['วัตถุที่นิ่งจะนิ่งต่อไปเรื่อย ๆ จนกว่าจะมีอะไรมาดันหรือดึงมัน', 'ลูกบอลบนพื้นไม่กลิ้งเองเพราะเวลาผ่านหรือเพราะมืด ต้องมีเท้าเตะหรือมือผลักก่อน', 'เลือกเงื่อนไขที่มีการผลักหรือดึงจากภายนอกทำให้วัตถุเริ่มขยับ'], 'วัตถุจะเคลื่อนที่เมื่อมีแรงผลักหรือแรงดึงมากระทำ'],
    ['กระจกเงามีประโยชน์อย่างไร?', 'สะท้อนแสงทำให้เห็นภาพของเรา', 'สร้างแสงเองได้', 'ดูดเสียงทั้งหมด', 'ทำให้วัตถุหนักขึ้น', ['ผิวเรียบเงาของกระจกทำให้แสงที่ตกกระทบเด้งกลับอย่างเป็นระเบียบ', 'แสงจากหน้าเราไปตกบนผิวกระจกแล้วเด้งกลับเข้าตา เราจึงเห็นหน้าตัวเอง กระจกไม่ได้สร้างแสงเอง', 'เลือกประโยชน์ที่เกี่ยวกับแสงเด้งกลับจากผิวกระจกจนเห็นหน้าตัวเอง'], 'กระจกเงาสะท้อนแสง จึงทำให้เราเห็นภาพของตัวเอง'],
    ['เงาของเราจะยาวที่สุดเมื่อใด?', 'ตอนเช้าหรือเย็นที่ดวงอาทิตย์อยู่ต่ำ', 'ตอนเที่ยงที่ดวงอาทิตย์อยู่สูง', 'ตอนกลางคืน', 'เงายาวเท่ากันตลอดวัน', ['ความยาวเงาขึ้นกับมุมของแสง: แสงเฉียงต่ำทำให้เงาทอดไกล แสงตรงจากด้านบนทำให้เงาสั้น', 'ตอนเที่ยงดวงอาทิตย์อยู่สูงเกือบเหนือหัว เงาจึงสั้นอยู่ใต้เท้า ส่วนเวลาแสงเฉียงใกล้ขอบฟ้า เงาจะทอดยาวออกไป', 'เลือกเวลาที่แสงเฉียงต่ำใกล้ขอบฟ้าทั้งช่วงต้นวันและปลายวัน'], 'เมื่อดวงอาทิตย์อยู่ต่ำใกล้ขอบฟ้า เงาจะทอดยาวที่สุด'],
  ],
  stage_5: [
    ['โลกโคจรรอบสิ่งใด?', 'ดวงอาทิตย์', 'ดวงจันทร์', 'ดาวอังคาร', 'โลกไม่โคจรรอบสิ่งใด', ['โลกเป็นดาวเคราะห์ที่เดินทางเป็นวงรอบดาวฤกษ์ศูนย์กลางของระบบสุริยะ', 'ดวงจันทร์เป็นบริวารที่โคจรรอบโลก ไม่ใช่สิ่งที่โลกโคจรรอบ ส่วนดาวอังคารเป็นเพื่อนบ้านวงโคจรข้างเคียง', 'เลือกดาวฤกษ์ศูนย์กลางที่ให้แสงและความร้อนแก่โลกและโลกเดินทางรอบมัน'], 'โลกโคจรรอบดวงอาทิตย์ ใช้เวลาประมาณ 1 ปี'],
    ['ดวงจันทร์โคจรรอบสิ่งใด?', 'โลก', 'ดวงอาทิตย์โดยตรง', 'ดาวศุกร์', 'ดวงจันทร์ไม่เคลื่อนที่', ['ดวงจันทร์เป็นดาวบริวาร คือดาวที่โคจรรอบดาวเคราะห์ดวงหนึ่ง', 'ดาวเคราะห์ที่มนุษย์อาศัยอยู่คือดวงที่ดวงจันทร์เดินทางรอบ ใช้เวลาประมาณหนึ่งเดือนต่อรอบ', 'เลือกดาวเคราะห์บ้านของมนุษย์ที่ดวงจันทร์โคจรรอบ'], 'ดวงจันทร์โคจรรอบโลก จึงเห็นรูปร่างเปลี่ยนไปในแต่ละคืน'],
    ['กลางวันและกลางคืนเกิดขึ้นเพราะอะไร?', 'โลกหมุนรอบตัวเอง', 'ดวงอาทิตย์ดับลง', 'ดวงจันทร์บังดวงอาทิตย์ทุกคืน', 'เมฆบังแสงทุกคืน', ['กลางวันกลางคืนสลับกันทุก 24 ชั่วโมง เพราะด้านที่รับแสงเปลี่ยนไปเรื่อย ๆ', 'ดวงอาทิตย์ไม่ได้ดับและไม่ได้ถูกบังทุกคืน แต่ดาวเคราะห์บ้านเราหมุนรอบแกน ทำให้แต่ละด้านผลัดกันหันรับแสง', 'เลือกสาเหตุที่ดาวเคราะห์ของเราหมุนรอบแกนจนด้านรับแสงสลับกัน'], 'โลกหมุนรอบตัวเอง ด้านที่รับแสงเป็นกลางวัน ด้านตรงข้ามเป็นกลางคืน'],
    ['ดวงอาทิตย์ให้สิ่งใดแก่โลก?', 'แสงและความร้อน', 'น้ำฝนโดยตรง', 'ลมเท่านั้น', 'เสียง', ['พืชใช้พลังงานจากดาวฤกษ์ศูนย์กลางสร้างอาหาร และผิวโลกอุ่นขึ้นในเวลากลางวัน', 'ฝนเกิดจากวัฏจักรน้ำ ลมเกิดจากอากาศเคลื่อนที่ เสียงไม่ได้มาจากดาวดวงนั้น สิ่งที่ส่งมาตรง ๆ คือพลังงานที่ทำให้สว่างและอบอุ่น', 'เลือกสิ่งที่ทำให้โลกสว่างในกลางวันและมีอุณหภูมิเหมาะกับสิ่งมีชีวิต'], 'ดวงอาทิตย์ให้แสงและความร้อนแก่โลก'],
    ['ดาวเคราะห์ที่เราอาศัยอยู่คือดวงใด?', 'โลก', 'ดาวอังคาร', 'ดาวศุกร์', 'ดาวพฤหัสบดี', ['มนุษย์ สัตว์ พืช อาศัยอยู่บนดาวเคราะห์ที่มีน้ำและอากาศหายใจได้', 'ดาวอังคารแห้งเย็น ดาวศุกร์ร้อนจัด ดาวพฤหัสบดีเป็นดาวเคราะห์แก๊สยักษ์ไม่มีพื้นให้ยืน เหลือดาวเคราะห์สีน้ำเงินบ้านของเรา', 'เลือกดาวเคราะห์สีน้ำเงินที่มีมหาสมุทรและสิ่งมีชีวิตอาศัยอยู่'], 'เราอาศัยอยู่บนโลก'],
    ['ทำไมเราจึงเห็นดวงจันทร์สว่างในเวลากลางคืน?', 'ดวงจันทร์สะท้อนแสงอาทิตย์', 'ดวงจันทร์สร้างแสงเอง', 'ดวงจันทร์เป็นหลอดไฟ', 'แสงจากเมืองส่องไปถึง', ['ดวงจันทร์ไม่มีแสงของตัวเองเหมือนหลอดไฟ แต่ผิวของมันรับแสงแล้วเด้งแสงกลับมา', 'แสงจากดาวฤกษ์ศูนย์กลางตกบนผิวดวงจันทร์แล้วสะท้อนมายังตาเราในเวลากลางคืน', 'เลือกคำอธิบายที่แสงจากดาวฤกษ์ตกบนผิวดวงจันทร์แล้วเด้งกลับมายังเรา'], 'ดวงจันทร์สะท้อนแสงจากดวงอาทิตย์มายังโลก เราจึงเห็นมันสว่าง'],
    ['โลกใช้เวลาโคจรรอบดวงอาทิตย์ครบหนึ่งรอบนานเท่าไร?', 'ประมาณ 1 ปี', 'ประมาณ 1 วัน', 'ประมาณ 1 เดือน', 'ประมาณ 10 ปี', ['การโคจรครบหนึ่งรอบของโลกสัมพันธ์กับฤดูกาลที่หมุนเวียนครบหนึ่งชุด', 'หนึ่งวันคือโลกหมุนรอบแกนหนึ่งรอบ หนึ่งเดือนใกล้เคียงดวงจันทร์โคจรรอบโลก ส่วนฤดูกาลครบสี่ฤดูใช้เวลานานกว่านั้นมาก', 'เลือกช่วงเวลาที่ฤดูกาลหมุนเวียนครบหนึ่งชุดจนกลับมาฤดูเดิม'], 'โลกโคจรรอบดวงอาทิตย์ครบหนึ่งรอบใช้เวลาประมาณ 1 ปี'],
    ['ดวงอาทิตย์ขึ้นทางทิศใด?', 'ทิศตะวันออก', 'ทิศตะวันตก', 'ทิศเหนือ', 'ทิศใต้', ['สังเกตตอนเช้าตรู่ แสงแรกปรากฏที่ขอบฟ้าด้านหนึ่งเสมอ และตอนเย็นดวงอาทิตย์ลับขอบฟ้าด้านตรงข้าม', 'ด้านที่ลับขอบฟ้าตอนเย็นคือทิศตะวันตก ดังนั้นด้านที่โผล่ขึ้นตอนเช้าต้องเป็นทิศตรงข้ามกัน', 'เลือกทิศตรงข้ามกับทิศตะวันตก ซึ่งเป็นด้านที่แสงแรกของวันปรากฏ'], 'ดวงอาทิตย์ขึ้นทางทิศตะวันออกและตกทางทิศตะวันตก'],
    ['รูปร่างของดวงจันทร์ที่เราเห็นเปลี่ยนไปเพราะอะไร?', 'เราเห็นด้านสว่างของดวงจันทร์เปลี่ยนไปตามตำแหน่งที่โคจร', 'ดวงจันทร์เปลี่ยนรูปร่างจริงทุกคืน', 'เมฆตัดดวงจันทร์ออกเป็นชิ้น', 'ดวงจันทร์หดและขยายตัวเอง', ['ดวงจันทร์เป็นทรงกลมตลอดเวลา ไม่ได้แหว่งจริง ส่วนที่มืดคือด้านที่ไม่ได้รับแสง', 'เมื่อดวงจันทร์โคจรรอบโลก มุมที่เรามองเห็นส่วนสว่างเปลี่ยนไป บางคืนเห็นเสี้ยว บางคืนเห็นเต็มดวง', 'เลือกคำอธิบายที่ส่วนสว่างที่มองเห็นเปลี่ยนไปตามตำแหน่งการโคจร ไม่ใช่ตัวดวงจันทร์เปลี่ยนรูป'], 'ดวงจันทร์โคจรรอบโลก เราจึงเห็นส่วนสว่างของมันเปลี่ยนไป เกิดเป็นข้างขึ้นข้างแรม'],
    ['ดาวเคราะห์ดวงใดอยู่ใกล้ดวงอาทิตย์ที่สุด?', 'ดาวพุธ', 'โลก', 'ดาวอังคาร', 'ดาวพฤหัสบดี', ['เรียงดาวเคราะห์จากดาวฤกษ์ศูนย์กลางออกไป ดวงแรกสุดอยู่ใกล้ที่สุดและร้อนมาก', 'โลกเป็นดวงที่สาม ดาวอังคารดวงที่สี่ ดาวพฤหัสบดีดวงที่ห้า เหลือดวงแรกสุดในลำดับ', 'เลือกดาวเคราะห์ลำดับแรกสุดที่อยู่ชิดดาวฤกษ์ศูนย์กลางมากที่สุด'], 'ดาวพุธอยู่ใกล้ดวงอาทิตย์ที่สุดในระบบสุริยะ'],
  ],
};

/* ---------- อังกฤษ / วิทย์ ป.4: ตัวสร้างเสริมจากคลังคำ/การจัดกลุ่ม ---------- */

/** [คำอังกฤษ, ความหมายไทย] — สร้างข้อถามความหมายทั้งสองทิศทาง */
const P4_ENGLISH_WORDS: Record<string, readonly (readonly [string, string])[]> = {
  stage_1: [['apple', 'แอปเปิล'], ['banana', 'กล้วย'], ['cat', 'แมว'], ['dog', 'สุนัข'], ['book', 'หนังสือ'], ['pencil', 'ดินสอ'], ['school', 'โรงเรียน'], ['house', 'บ้าน'], ['fish', 'ปลา'], ['bird', 'นก'], ['egg', 'ไข่'], ['milk', 'นม'], ['chair', 'เก้าอี้'], ['table', 'โต๊ะ'], ['bag', 'กระเป๋า'], ['shoe', 'รองเท้า'], ['hat', 'หมวก'], ['ball', 'ลูกบอล'], ['tree', 'ต้นไม้'], ['flower', 'ดอกไม้']],
  stage_2: [['I', 'ฉัน'], ['you', 'คุณ'], ['he', 'เขา (ผู้ชาย)'], ['she', 'เธอ (ผู้หญิง)'], ['we', 'พวกเรา'], ['they', 'พวกเขา'], ['mother', 'แม่'], ['father', 'พ่อ'], ['sister', 'พี่สาว/น้องสาว'], ['brother', 'พี่ชาย/น้องชาย'], ['teacher', 'ครู'], ['friend', 'เพื่อน'], ['student', 'นักเรียน'], ['baby', 'ทารก'], ['grandmother', 'ยาย/ย่า'], ['grandfather', 'ตา/ปู่'], ['doctor', 'หมอ'], ['farmer', 'ชาวนา'], ['king', 'พระราชา'], ['queen', 'พระราชินี']],
  stage_3: [['eat', 'กิน'], ['drink', 'ดื่ม'], ['sleep', 'นอนหลับ'], ['run', 'วิ่ง'], ['walk', 'เดิน'], ['swim', 'ว่ายน้ำ'], ['sing', 'ร้องเพลง'], ['dance', 'เต้นรำ'], ['read', 'อ่าน'], ['write', 'เขียน'], ['draw', 'วาดภาพ'], ['cook', 'ทำอาหาร'], ['play', 'เล่น'], ['jump', 'กระโดด'], ['sit', 'นั่ง'], ['stand', 'ยืน'], ['open', 'เปิด'], ['close', 'ปิด'], ['wash', 'ล้าง'], ['help', 'ช่วยเหลือ']],
  stage_4: [['in', 'ใน'], ['on', 'บน'], ['under', 'ใต้'], ['behind', 'ข้างหลัง'], ['next to', 'ข้าง ๆ'], ['where', 'ที่ไหน'], ['what', 'อะไร'], ['who', 'ใคร'], ['how', 'อย่างไร'], ['when', 'เมื่อไร'], ['park', 'สวนสาธารณะ'], ['market', 'ตลาด'], ['hospital', 'โรงพยาบาล'], ['library', 'ห้องสมุด'], ['kitchen', 'ห้องครัว'], ['bedroom', 'ห้องนอน'], ['garden', 'สวน'], ['river', 'แม่น้ำ'], ['mountain', 'ภูเขา'], ['sea', 'ทะเล']],
  stage_5: [['Good morning', 'สวัสดีตอนเช้า'], ['Good afternoon', 'สวัสดีตอนบ่าย'], ['Good night', 'ราตรีสวัสดิ์'], ['Thank you', 'ขอบคุณ'], ['Sorry', 'ขอโทษ'], ['Please', 'กรุณา'], ['Goodbye', 'ลาก่อน'], ['Welcome', 'ยินดีต้อนรับ'], ['Congratulations', 'ยินดีด้วย'], ['Good luck', 'โชคดี'], ['Excuse me', 'ขอโทษ/ขอทาง'], ['See you later', 'แล้วเจอกัน'], ['How are you', 'สบายดีไหม'], ['I am fine', 'ฉันสบายดี'], ['Sit down', 'นั่งลง'], ['Stand up', 'ลุกขึ้นยืน'], ['Open your book', 'เปิดหนังสือ'], ['Close your book', 'ปิดหนังสือ'], ['Be quiet', 'เงียบ ๆ'], ['Listen carefully', 'ฟังอย่างตั้งใจ']],
};

function generateP4EnglishExtra(coreStage: string, index: number, rng: () => number): P4RawQuestion {
  const words = P4_ENGLISH_WORDS[coreStage] ?? P4_ENGLISH_WORDS.stage_1!;
  const itemIdx = Math.floor(index / 2) % words.length;
  const [en, th] = words[itemIdx]!;
  const reverse = index % 2 === 1;
  const wrongIdx = [1, 2, 3].map((off) => words[(itemIdx + off * 3 + Math.floor(rng() * 2)) % words.length]!);
  if (!reverse) {
    const { choices, correctIndex } = buildUniqueChoices(rng, th, wrongIdx.map((w) => w[1]));
    return {
      promptTh: `คำว่า "${en}" หมายความว่าอย่างไร?`,
      visualCueTh: '🌱 คำศัพท์ ป.4',
      choices,
      correctIndex,
      hints: [`ออกเสียงคำว่า ${en} ช้า ๆ ทีละพยางค์`, `คำนี้ขึ้นต้นด้วยตัวอักษร ${en.charAt(0).toUpperCase()} ลองนึกภาพของสิ่งที่คำนี้เรียก`, 'เลือกความหมายที่ตรงกับภาพนั้น ไม่ใช่คำอื่นในหมวดเดียวกัน'],
      explanationTh: `"${en}" แปลว่า ${th}`,
    };
  }
  const { choices, correctIndex } = buildUniqueChoices(rng, en, wrongIdx.map((w) => w[0]));
  return {
    promptTh: `คำว่า "${th}" ในภาษาอังกฤษคือข้อใด?`,
    visualCueTh: '🌱 คำศัพท์ ป.4',
    choices,
    correctIndex,
    hints: [`นึกภาพของ${th}ก่อน แล้วออกเสียงคำภาษาอังกฤษของสิ่งนั้น`, `คำนั้นขึ้นต้นด้วยตัวอักษร ${en.charAt(0).toUpperCase()} และมี ${en.replace(/ /g, '').length} ตัวอักษร`, 'เลือกตัวเลือกที่สะกดตรงกับเสียงที่ออก ไม่ใช่คำที่ความหมายใกล้กัน'],
    explanationTh: `${th} ในภาษาอังกฤษคือ "${en}"`,
  };
}

export function buildP4EnglishStageQuestions(
  stageId: EnglishQuestStageId,
  count: FunLabQuestionCount,
  seed = 1
): EnglishQuestQuestion[] {
  const core = coreStageId(stageId);
  const raw = buildP4RawQuestions({
    subject: 'english',
    stageId,
    count,
    seed,
    seeds: P4_ENGLISH_SEEDS[core] ?? P4_ENGLISH_SEEDS.stage_1!,
    generateExtra: (idx, rng) => generateP4EnglishExtra(core, idx, rng),
  });
  return raw.map((q, i) => ({ ...q, id: `ef_${stageId}_p4_${i + 1}`, stageId, levelTag: 'ป.4' as const }));
}

/** [ชื่อ, กลุ่ม] พร้อมรายการกลุ่มทั้งหมดของด่าน — สร้างข้อจัดกลุ่มทั้งสองทิศทาง */
const P4_SCIENCE_GROUPS: Record<string, { categories: readonly string[]; items: readonly (readonly [string, string])[] }> = {
  stage_1: {
    categories: ['สัตว์เลี้ยงลูกด้วยนม', 'นก', 'ปลา', 'สัตว์เลื้อยคลาน', 'แมลง'],
    items: [['ช้าง', 'สัตว์เลี้ยงลูกด้วยนม'], ['แมว', 'สัตว์เลี้ยงลูกด้วยนม'], ['วัว', 'สัตว์เลี้ยงลูกด้วยนม'], ['ค้างคาว', 'สัตว์เลี้ยงลูกด้วยนม'], ['ไก่', 'นก'], ['เป็ด', 'นก'], ['นกกระจอก', 'นก'], ['ปลาทู', 'ปลา'], ['ปลาดุก', 'ปลา'], ['ปลาทอง', 'ปลา'], ['งู', 'สัตว์เลื้อยคลาน'], ['จิ้งจก', 'สัตว์เลื้อยคลาน'], ['เต่า', 'สัตว์เลื้อยคลาน'], ['ผีเสื้อ', 'แมลง'], ['มด', 'แมลง'], ['ผึ้ง', 'แมลง'], ['สุนัข', 'สัตว์เลี้ยงลูกด้วยนม'], ['นกฮูก', 'นก'], ['ปลาช่อน', 'ปลา'], ['ตั๊กแตน', 'แมลง']],
  },
  stage_2: {
    categories: ['อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)', 'อาหารหมู่ข้าว แป้ง น้ำตาล', 'อาหารหมู่ผัก', 'อาหารหมู่ผลไม้', 'อาหารหมู่ไขมัน'],
    items: [['ไข่ต้ม', 'อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)'], ['นม', 'อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)'], ['เนื้อไก่', 'อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)'], ['ถั่วเหลือง', 'อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)'], ['ข้าวสวย', 'อาหารหมู่ข้าว แป้ง น้ำตาล'], ['ขนมปัง', 'อาหารหมู่ข้าว แป้ง น้ำตาล'], ['เส้นก๋วยเตี๋ยว', 'อาหารหมู่ข้าว แป้ง น้ำตาล'], ['มันเทศ', 'อาหารหมู่ข้าว แป้ง น้ำตาล'], ['ผักบุ้ง', 'อาหารหมู่ผัก'], ['แครอท', 'อาหารหมู่ผัก'], ['กะหล่ำปลี', 'อาหารหมู่ผัก'], ['แตงกวา', 'อาหารหมู่ผัก'], ['กล้วย', 'อาหารหมู่ผลไม้'], ['มะม่วง', 'อาหารหมู่ผลไม้'], ['ส้ม', 'อาหารหมู่ผลไม้'], ['แตงโม', 'อาหารหมู่ผลไม้'], ['น้ำมันพืช', 'อาหารหมู่ไขมัน'], ['เนย', 'อาหารหมู่ไขมัน'], ['กะทิ', 'อาหารหมู่ไขมัน'], ['ปลาทู', 'อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)']],
  },
  stage_3: {
    categories: ['ของแข็ง', 'ของเหลว', 'แก๊ส'],
    items: [['น้ำแข็ง', 'ของแข็ง'], ['ก้อนหิน', 'ของแข็ง'], ['ไม้บรรทัด', 'ของแข็ง'], ['เหรียญ', 'ของแข็ง'], ['ดินสอ', 'ของแข็ง'], ['น้ำดื่ม', 'ของเหลว'], ['นม', 'ของเหลว'], ['น้ำมันพืช', 'ของเหลว'], ['น้ำส้ม', 'ของเหลว'], ['น้ำผึ้ง', 'ของเหลว'], ['อากาศในลูกโป่ง', 'แก๊ส'], ['ไอน้ำ', 'แก๊ส'], ['แก๊สหุงต้ม', 'แก๊ส'], ['ออกซิเจนในอากาศ', 'แก๊ส'], ['เกลือ', 'ของแข็ง'], ['น้ำเชื่อม', 'ของเหลว'], ['ควันจากธูป', 'แก๊ส'], ['ทราย', 'ของแข็ง'], ['น้ำฝน', 'ของเหลว'], ['แก๊สในน้ำอัดลม', 'แก๊ส']],
  },
  stage_4: {
    categories: ['แหล่งกำเนิดแสง', 'วัสดุโปร่งใส', 'วัตถุทึบแสง', 'วัตถุที่แม่เหล็กดูดได้'],
    items: [['ดวงอาทิตย์', 'แหล่งกำเนิดแสง'], ['หลอดไฟที่เปิดอยู่', 'แหล่งกำเนิดแสง'], ['เทียนไขที่จุดอยู่', 'แหล่งกำเนิดแสง'], ['ไฟฉายที่เปิดอยู่', 'แหล่งกำเนิดแสง'], ['กระจกใส', 'วัสดุโปร่งใส'], ['น้ำใสในแก้ว', 'วัสดุโปร่งใส'], ['พลาสติกใส', 'วัสดุโปร่งใส'], ['ไม้กระดาน', 'วัตถุทึบแสง'], ['กระดาษแข็ง', 'วัตถุทึบแสง'], ['ผ้าหนา', 'วัตถุทึบแสง'], ['กำแพงอิฐ', 'วัตถุทึบแสง'], ['ตะปูเหล็ก', 'วัตถุที่แม่เหล็กดูดได้'], ['คลิปหนีบกระดาษโลหะ', 'วัตถุที่แม่เหล็กดูดได้'], ['เข็มเย็บผ้า', 'วัตถุที่แม่เหล็กดูดได้'], ['ดาวฤกษ์', 'แหล่งกำเนิดแสง'], ['แก้วใส', 'วัสดุโปร่งใส'], ['หนังสือปกแข็ง', 'วัตถุทึบแสง'], ['กรรไกรเหล็ก', 'วัตถุที่แม่เหล็กดูดได้'], ['หิ่งห้อยที่เรืองแสง', 'แหล่งกำเนิดแสง'], ['ประตูไม้', 'วัตถุทึบแสง']],
  },
  stage_5: {
    categories: ['ดาวฤกษ์', 'ดาวเคราะห์', 'ดาวบริวาร'],
    items: [['ดวงอาทิตย์', 'ดาวฤกษ์'], ['โลก', 'ดาวเคราะห์'], ['ดาวอังคาร', 'ดาวเคราะห์'], ['ดาวศุกร์', 'ดาวเคราะห์'], ['ดาวพฤหัสบดี', 'ดาวเคราะห์'], ['ดาวเสาร์', 'ดาวเคราะห์'], ['ดาวพุธ', 'ดาวเคราะห์'], ['ดาวยูเรนัส', 'ดาวเคราะห์'], ['ดาวเนปจูน', 'ดาวเคราะห์'], ['ดวงจันทร์ของโลก', 'ดาวบริวาร'], ['ดาวเหนือ', 'ดาวฤกษ์'], ['ดาวซิริอุส', 'ดาวฤกษ์'], ['ดวงจันทร์ไททันของดาวเสาร์', 'ดาวบริวาร'], ['ดวงจันทร์ยูโรปาของดาวพฤหัสบดี', 'ดาวบริวาร'], ['ดาวฤกษ์ในกลุ่มดาวนายพราน', 'ดาวฤกษ์']],
  },
};

/** ลักษณะประจำกลุ่มสำหรับคำใบ้ข้อจัดกลุ่ม ป.4 ไม่เอ่ยชื่อกลุ่มตรง ๆ */
const P4_SCIENCE_CATEGORY_TRAITS: Record<string, string> = {
  'สัตว์เลี้ยงลูกด้วยนม': 'กลุ่มนี้เลี้ยงลูกด้วยน้ำนมและมีขนปกคลุมตัว',
  'นก': 'กลุ่มนี้มีขนนก ปีก และปากเป็นจะงอย ออกลูกเป็นไข่',
  'ปลา': 'กลุ่มนี้อาศัยในน้ำ หายใจด้วยเหงือกและว่ายด้วยครีบ',
  'สัตว์เลื้อยคลาน': 'กลุ่มนี้ผิวหนังแห้งมีเกล็ด ส่วนใหญ่เคลื่อนที่เลื้อยไปกับพื้น',
  'แมลง': 'กลุ่มนี้มีขาหกขาและลำตัวแบ่งเป็นสามส่วน',
  'อาหารหมู่โปรตีน (เนื้อ นม ไข่ ถั่ว)': 'หมู่นี้ช่วยสร้างและซ่อมแซมร่างกาย มาจากเนื้อ นม ไข่ หรือถั่ว',
  'อาหารหมู่ข้าว แป้ง น้ำตาล': 'หมู่นี้ให้พลังงานหลักแก่ร่างกาย เป็นข้าว แป้ง หรือน้ำตาล',
  'อาหารหมู่ผัก': 'หมู่นี้เป็นพืชใบหรือส่วนของพืชที่กินเป็นผัก ช่วยเรื่องการขับถ่าย',
  'อาหารหมู่ผลไม้': 'หมู่นี้เป็นผลของพืชรสหวานหรือเปรี้ยว ให้วิตามิน',
  'อาหารหมู่ไขมัน': 'หมู่นี้เป็นน้ำมันหรือไขมัน ให้พลังงานและความอบอุ่น',
  'ของแข็ง': 'สถานะนี้มีรูปร่างและปริมาตรคงที่ จับเป็นก้อนได้',
  'ของเหลว': 'สถานะนี้ไหลได้ รูปร่างเปลี่ยนตามภาชนะแต่ปริมาตรคงที่',
  'แก๊ส': 'สถานะนี้ฟุ้งกระจายเต็มภาชนะ ไม่มีรูปร่างและปริมาตรคงที่',
  'แหล่งกำเนิดแสง': 'กลุ่มนี้ให้แสงออกมาเอง ไม่ใช่แค่สะท้อนแสงจากสิ่งอื่น',
  'วัสดุโปร่งใส': 'วัสดุกลุ่มนี้แสงผ่านได้เกือบหมด มองทะลุเห็นสิ่งข้างหลังชัด',
  'วัตถุทึบแสง': 'วัตถุกลุ่มนี้แสงผ่านไม่ได้เลย มองทะลุไม่เห็นและเกิดเงาชัด',
  'วัตถุที่แม่เหล็กดูดได้': 'วัตถุกลุ่มนี้ทำจากเหล็กหรือโลหะที่แม่เหล็กดึงดูด',
  'ดาวฤกษ์': 'กลุ่มนี้เป็นดาวที่มีแสงสว่างในตัวเอง',
  'ดาวเคราะห์': 'กลุ่มนี้โคจรรอบดาวฤกษ์และไม่มีแสงในตัวเอง',
  'ดาวบริวาร': 'กลุ่มนี้โคจรรอบดาวเคราะห์ ไม่ได้โคจรรอบดาวฤกษ์โดยตรง',
};

function generateP4ScienceExtra(coreStage: string, index: number, rng: () => number): P4RawQuestion {
  const group = P4_SCIENCE_GROUPS[coreStage] ?? P4_SCIENCE_GROUPS.stage_1!;
  const templates = [
    (name: string) => `"${name}" จัดอยู่ในกลุ่มใด?`,
    (name: string) => `"${name}" มีลักษณะตรงกับกลุ่มใดมากที่สุด?`,
    (name: string) => `ถ้าต้องจัด "${name}" เข้ากลุ่ม ควรจัดไว้ในกลุ่มใด?`,
  ] as const;
  const itemIdx = Math.floor(index / templates.length) % group.items.length;
  const [name, category] = group.items[itemIdx]!;
  const wrongs = group.categories.filter((c) => c !== category);
  const { choices, correctIndex } = buildUniqueChoices(rng, category, shuffleWithRng(rng, wrongs).slice(0, 3));
  return {
    promptTh: templates[index % templates.length]!(name),
    visualCueTh: '🌱 วิทยาศาสตร์ ป.4',
    choices,
    correctIndex,
    hints: [`สังเกตลักษณะเด่นที่สุดของ${name}ก่อน`, P4_SCIENCE_CATEGORY_TRAITS[category] ?? 'เทียบลักษณะของสิ่งนี้กับลักษณะประจำกลุ่มแต่ละกลุ่ม', 'เลือกกลุ่มที่ลักษณะประจำกลุ่มตรงกับสิ่งนี้ทุกข้อ'],
    explanationTh: `${name} จัดอยู่ในกลุ่ม${category}`,
  };
}

export function buildP4ScienceStageQuestions(
  stageId: ScienceQuestStageId,
  count: FunLabQuestionCount,
  seed = 1
): ScienceQuestQuestion[] {
  const core = coreStageId(stageId);
  const raw = buildP4RawQuestions({
    subject: 'science',
    stageId,
    count,
    seed,
    seeds: P4_SCIENCE_SEEDS[core] ?? P4_SCIENCE_SEEDS.stage_1!,
    generateExtra: (idx, rng) => generateP4ScienceExtra(core, idx, rng),
  });
  return raw.map((q, i) => ({ ...q, id: `sf_${stageId}_p4_${i + 1}` }));
}


export function buildMathStageQuestions(
  stageId: MathQuestStageId,
  count: FunLabQuestionCount,
  seed = 1,
  gradeLevel?: FunLabGradeLevel | string | null
): MathQuestQuestion[] {
  if (normalizeFunLabGradeLevel(gradeLevel) === 'P4') {
    return buildP4MathStageQuestions(stageId, count, seed);
  }
  const stageMeta = MATH_QUEST_STAGES.find((s) => s.id === stageId);
  if (!stageMeta) return [];
  const base = stageMeta.questions.map((q) => ({ ...q }));
  if (count <= base.length) return base.slice(0, count);

  const rng = createRng(`math:${stageId}:${seed}`);
  const result: MathQuestQuestion[] = [...base];
  const seenPrompts = new Set(result.map((q) => q.promptTh));

  let seq = 1;
  let safety = 0;
  while (result.length < count && safety < 300) {
    safety += 1;
    const generated = generateMathExtraQuestion(coreStageId(stageId), seq, rng);
    const candidate = { ...generated, id: `mf_${stageId}_g_${seq}`, stageId };
    if (!seenPrompts.has(candidate.promptTh)) {
      seenPrompts.add(candidate.promptTh);
      result.push(candidate);
      seq += 1;
    }
  }
  return result;
}

/* ==================== 2. SCIENCE FUN LAB EXPANDED BANK & PARAMETRIC GENERATOR ==================== */

interface ScienceFactSeed {
  promptTh: string;
  visualCueTh: string;
  correct: string;
  wrongs: [string, string, string];
  hints: [string, string, string];
  explanationTh: string;
}

const SCIENCE_EXTRA_CURATED: Partial<Record<ScienceQuestStageId, readonly ScienceFactSeed[]>> = {
  stage_1: [
    {
      promptTh: 'ส่วนใดของพืชที่ทำหน้าที่หลักในการดูดซึมน้ำและแร่ธาตุจากดิน?',
      visualCueTh: 'อยู่ใต้ดินและมีขนเล็กๆ ช่วยเพิ่มพื้นที่ผิวในการดูดซึม',
      correct: 'รากและขนราก',
      wrongs: ['กลีบดอก', 'เมล็ด', 'เปลือกผล'],
      hints: ['อยู่ใต้พื้นดินทำหน้าที่ยึดลำต้นและดูดน้ำ', 'มีขนเส้นเล็กๆ จำนวนมากเพื่อรับน้ำ', 'คำตอบคือ รากและขนราก'],
      explanationTh: 'รากและขนรากทำหน้าที่ยึดลำต้นและดูดซึมน้ำกับแร่ธาตุจากดินส่งขึ้นสู่ลำต้น',
    },
    {
      promptTh: 'โครงสร้างใดบนผิวใบทำหน้าที่แลกเปลี่ยนแก๊สและคายน้ำของพืช?',
      visualCueTh: 'มีเซลล์คุม (Guard cell) เปิด-ปิดได้เหมือนประตูเล็กๆ ใต้ใบ',
      correct: 'ปากใบ (Stomata)',
      wrongs: ['คลอโรพลาสต์', 'ผนังเซลล์', 'รากแก้ว'],
      hints: ['พบมากบริเวณท้องใบ ทำหน้าที่เปิด-ปิดให้ไอน้ำออก', 'มีเซลล์คุมรูปร่างคล้ายเมล็ดถั่ว 2 เซลล์ประกบกัน', 'เรียกว่า ปากใบ (Stomata)'],
      explanationTh: 'ปากใบ (Stomata) ควบคุมการคายน้ำและการแลกเปลี่ยนแก๊ส CO2 และ O2 ของพืช',
    },
    {
      promptTh: 'ท่อลำเลียงอาหาร (น้ำตาล) จากใบไปเลี้ยงส่วนต่างๆ ของพืชเรียกว่าอะไร?',
      visualCueTh: 'Phloem = Food ลำเลียงอาหารทั้งขึ้นและลงทั่วลำต้น',
      correct: 'ท่อโฟลเอ็ม (Phloem)',
      wrongs: ['ท่อไซเล็ม (Xylem)', 'เนื้อไม้', 'เกสรเพศผู้'],
      hints: ['จำคู่ตรงข้ามกับไซเล็มที่ลำเลียงน้ำ', 'ขึ้นต้นด้วยตัว P ออกเสียงคล้าย Food', 'คำตอบคือ ท่อโฟลเอ็ม (Phloem)'],
      explanationTh: 'ท่อโฟลเอ็ม (Phloem) ลำเลียงอาหารที่ใบสร้างได้ไปเลี้ยงราก ลำต้น ดอก และผล',
    },
    {
      promptTh: 'พืชใบเลี้ยงเดี่ยว เช่น ข้าว ข้าวโพด อ้อย มีลักษณะเส้นใบและระบบรากแบบใด?',
      visualCueTh: 'สังเกตใบหญ้าหรือใบข้าว: เส้นใบเรียงตรงขนานกันและรากเป็นฝอย',
      correct: 'เส้นใบขนาน และระบบรากฝอย',
      wrongs: ['เส้นใบร่างแห และระบบรากแก้ว', 'เส้นใบขนาน และระบบรากแก้ว', 'เส้นใบร่างแห และระบบรากฝอย'],
      hints: ['ลองนึกถึงใบกล้วยหรือใบอ้อย เส้นใบเรียงตัวขนานกัน', 'พืชใบเลี้ยงเดี่ยวไม่มีรากแก้วใหญ่ แต่เป็นรากฝอยแตกกระจาย', 'คำตอบคือ เส้นใบขนาน และระบบรากฝอย'],
      explanationTh: 'พืชใบเลี้ยงเดี่ยวมีเส้นใบขนาน ระบบรากฝอย และลำต้นมักมีข้อปล้องชัดเจน',
    },
    {
      promptTh: 'พืชใบเลี้ยงคู่ เช่น มะม่วง ถั่วเขียว กุหลาบ มีลักษณะเส้นใบและรากอย่างไร?',
      visualCueTh: 'ใบมีเส้นแตกแขนงคล้ายร่างแห และมีรากแก้วหยั่งลึกลงดิน',
      correct: 'เส้นใบร่างแห และระบบรากแก้ว',
      wrongs: ['เส้นใบขนาน และระบบรากฝอย', 'ไม่มีรากและไม่มีเส้นใบ', 'เส้นใบขนาน และมีสปอร์'],
      hints: ['สังเกตใบมะม่วง เส้นใบแตกแขนงเชื่อมกันเป็นตาข่าย', 'มีรากหลักขนาดใหญ่ตรงกลางเรียกว่ารากแก้ว', 'คำตอบคือ เส้นใบร่างแห และระบบรากแก้ว'],
      explanationTh: 'พืชใบเลี้ยงคู่มีใบเลี้ยง 2 ใบ เส้นใบร่างแห และระบบรากแก้ว',
    },
    {
      promptTh: 'พืชไร้ดอกกลุ่มใดขยายพันธุ์ด้วย "สปอร์" (Spore) แทนเมล็ด?',
      visualCueTh: 'มักพบจุดสีน้ำตาลใต้ใบในที่ชื้น เช่น เฟิร์นและมอสส์',
      correct: 'เฟิร์น และ มอสส์',
      wrongs: ['มะม่วง และ เงาะ', 'ข้าวโพด และ ทานตะวัน', 'กุหลาบ และ มะลิ'],
      hints: ['เป็นพืชที่ไม่มีดอกและไม่มีผล', 'ชอบขึ้นในที่ร่มชื้น มีอับสปอร์อยู่ใต้ใบ', 'คำตอบคือ เฟิร์น และ มอสส์'],
      explanationTh: 'เฟิร์นและมอสส์เป็นพืชไม่มีดอก จึงสร้างสปอร์เพื่อใช้ในการสืบพันธุ์',
    },
    {
      promptTh: 'ส่วนใดของดอกไม้ที่ทำหน้าที่สร้างละอองเรณู (เซลล์สืบพันธุ์เพศผู้)?',
      visualCueTh: 'อยู่บนก้านชูอับเรณู มีผงสีเหลืองติดตัวแมลงได้ง่าย',
      correct: 'เกสรเพศผู้ (อับเรณู)',
      wrongs: ['กลีบเลี้ยง', 'รังไข่', 'ก้านดอก'],
      hints: ['เป็นส่วนที่มีผงสีเหลืองสำหรับถ่ายเรณู', 'ไม่ใช่กลีบเลี้ยง (สีเขียว) และไม่ใช่รังไข่ (เพศเมีย)', 'คำตอบคือ เกสรเพศผู้ (อับเรณู)'],
      explanationTh: 'เกสรเพศผู้ประกอบด้วยก้านชูอับเรณูและอับเรณูซึ่งทำหน้าที่สร้างละอองเรณู',
    },
    {
      promptTh: 'หลังการปฏิสนธิของพืชดอก "รังไข่" และ "ออวุล" จะเจริญไปเป็นส่วนใดตามลำดับ?',
      visualCueTh: 'รังไข่อยู่ด้านนอกหุ้มออวุลไว้ด้านใน',
      correct: 'รังไข่เป็นผล · ออวุลเป็นเมล็ด',
      wrongs: ['รังไข่เป็นเมล็ด · ออวุลเป็นผล', 'รังไข่เป็นใบ · ออวุลเป็นราก', 'รังไข่เป็นกลีบดอก · ออวุลเป็นกิ่ง'],
      hints: ['ส่วนที่อยู่ด้านนอกจะกลายเป็นเนื้อผล ส่วนด้านในกลายเป็นเมล็ด', 'รังไข่หุ้มออวุลเหมือนผลหุ้มเมล็ด', 'รังไข่ → ผล และ ออวุล → เมล็ด'],
      explanationTh: 'หลังปฏิสนธิ ผนังรังไข่จะเจริญเป็นผล ส่วนออวุลภายในจะเจริญเป็นเมล็ด',
    },
    {
      promptTh: 'สัตว์กลุ่มใดเป็น "สัตว์สะเทินน้ำสะเทินบก" ที่หายใจด้วยเหงือกตอนเป็นลูกอ๊อด และปอด/ผิวหนังตอนโต?',
      visualCueTh: 'ผิวหนังเปียกชื้น ไม่มีเกล็ด วางไข่ในน้ำ',
      correct: 'กบ คางคก และซาลาแมนเดอร์',
      wrongs: ['จระเข้ เต่า และงู', 'โลมา วาฬ และพะยูน', 'ปลาฉลาม ปลากระเบน และม้าน้ำ'],
      hints: ['ตอนเด็กอยู่ในน้ำมีหางเรียกว่าลูกอ๊อด', 'จระเข้กับเต่ามีเกล็ดแห้งเป็นสัตว์เลื้อยคลาน ไม่ใช่สะเทินน้ำสะเทินบก', 'คำตอบคือ กบ คางคก และซาลาแมนเดอร์'],
      explanationTh: 'กบ คางคก และซาลาแมนเดอร์เป็นสัตว์สะเทินน้ำสะเทินบก ผิวหนังชุ่มชื้นไม่มีเกล็ด',
    },
    {
      promptTh: 'โลมาและวาฬอาศัยอยู่ในทะเล แต่จัดเป็นสัตว์มีกระดูกสันหลังกลุ่มใด?',
      visualCueTh: 'หายใจด้วยปอด มีต่อมน้ำนม และออกลูกเป็นตัว',
      correct: 'สัตว์เลี้ยงลูกด้วยนม',
      wrongs: ['ปลากระดูกแข็ง', 'สัตว์สะเทินน้ำสะเทินบก', 'สัตว์เลื้อยคลาน'],
      hints: ['โลมาและวาฬต้องโผล่ขึ้นมาหายใจเอาอากาศบนผิวน้ำเพราะมีปอด', 'เป็นสัตว์เลือดอุ่นที่ออกลูกเป็นตัวและเลี้ยงลูกด้วยน้ำนม', 'คำตอบคือ สัตว์เลี้ยงลูกด้วยนม'],
      explanationTh: 'โลมาและวาฬหายใจด้วยปอด เป็นสัตว์เลือดอุ่น ออกลูกเป็นตัวและเลี้ยงลูกด้วยน้ำนม จึงเป็นสัตว์เลี้ยงลูกด้วยนม',
    },
    {
      promptTh: 'สัตว์ในข้อใดเป็น "สัตว์ไม่มีกระดูกสันหลัง" ทั้งหมด?',
      visualCueTh: 'ไม่มีโครงกระดูกสันหลังภายใน เช่น แมลง หมึก หอย แมงกะพรุน ไส้เดือน',
      correct: 'ผีเสื้อ ปูม้า และหมึกกล้วย',
      wrongs: ['ม้าน้ำ ปลาไหล และงู', 'ค้างคาว นกกระจอก และกบ', 'เต่าทะเล ปลาดุก และกุ้ง'],
      hints: ['ระวัง! งู ปลาไหล และม้าน้ำ มีกระดูกสันหลังทั้งหมด', 'ผีเสื้อ (แมลง) ปูม้า (สัตว์ขาปล้อง) และหมึก (มอลลัสก์) ไม่มีกระดูกสันหลัง', 'คำตอบคือ ผีเสื้อ ปูม้า และหมึกกล้วย'],
      explanationTh: 'ผีเสื้อ ปูม้า และหมึกกล้วยเป็นสัตว์ไม่มีกระดูกสันหลัง ส่วนงู ปลาไหล ม้าน้ำ และเต่ามีกระดูกสันหลัง',
    },
    {
      promptTh: 'สิ่งมีชีวิตกลุ่มใดที่ "ไม่ใช่ทั้งพืชและสัตว์" แต่ทำหน้าที่ย่อยสลายซากสิ่งมีชีวิต?',
      visualCueTh: 'ไม่มีคลอโรฟิลล์ สร้างอาหารเองไม่ได้ เช่น เห็ด รา ยีสต์',
      correct: 'เห็ด รา และแบคทีเรียบางชนิด',
      wrongs: ['เฟิร์นและสาหร่ายสีเขียว', 'มอสส์และตะไคร่น้ำ', 'แหนแดงและจอก'],
      hints: ['เห็ดและราสร้างอาหารเองไม่ได้เหมือนพืช จึงไม่ใช่พืช', 'ทำหน้าที่ย่อยสลายซากพืชซากสัตว์ให้เป็นแร่ธาตุกลับคืนดิน', 'คำตอบคือ เห็ด รา และแบคทีเรียบางชนิด'],
      explanationTh: 'เห็ดและราจัดอยู่ในกลุ่มสิ่งมีชีวิตที่ไม่ใช่พืชและสัตว์ (Fungi) เป็นผู้ย่อยสลายในระบบนิเวศ',
    },
    {
      promptTh: 'ส่วนใดของเซลล์ที่เปรียบเสมือน "ศูนย์บัญชาการ" ควบคุมการทำงานและถ่ายทอดลักษณะทางพันธุกรรม?',
      visualCueTh: 'อยู่กลางเซลล์และบรรจุสารพันธุกรรม DNA',
      correct: 'นิวเคลียส (Nucleus)',
      wrongs: ['แวคิวโอล', 'ผนังเซลล์', 'คลอโรพลาสต์'],
      hints: ['พบได้ทั้งในเซลล์พืชและเซลล์สัตว์', 'ทำหน้าที่สั่งการทุกกิจกรรมของเซลล์คล้ายสมอง', 'คำตอบคือ นิวเคลียส (Nucleus)'],
      explanationTh: 'นิวเคลียสควบคุมการทำงานของเซลล์และเก็บรักษาสารพันธุกรรม',
    },
    {
      promptTh: 'ส่วนใดของเซลล์ที่ทำหน้าที่ "คัดกรองสารเข้า-ออก" จากเซลล์ (เยื่อเลือกผ่าน)?',
      visualCueTh: 'ห่อหุ้มไซโทพลาซึมไว้ พบได้ทั้งในเซลล์พืชและเซลล์สัตว์',
      correct: 'เยื่อหุ้มเซลล์ (Cell membrane)',
      wrongs: ['ผนังเซลล์', 'คลอโรพลาสต์', 'นิวเคลียส'],
      hints: ['ทำหน้าที่เหมือนยามเฝ้าประตู ควบคุมสารที่ผ่านเข้าออกเซลล์', 'มีอยู่ในเซลล์ทุกชนิดทั้งพืชและสัตว์', 'คำตอบคือ เยื่อหุ้มเซลล์ (Cell membrane)'],
      explanationTh: 'เยื่อหุ้มเซลล์มีสมบัติเป็นเยื่อเลือกผ่าน ทำหน้าที่ควบคุมชนิดและปริมาณสารที่เข้าออกจากเซลล์',
    },
    {
      promptTh: 'ปัจจัยใดต่อไปนี้ "ไม่จำเป็น" ต่อกระบวนการสังเคราะห์ด้วยแสงของพืช?',
      visualCueTh: 'สูตรสังเคราะห์ด้วยแสง: น้ำ + CO2 + แสง + คลอโรฟิลล์ → กลูโคส + น้ำ + O2',
      correct: 'แก๊สออกซิเจนจากอากาศ',
      wrongs: ['แสงสว่าง', 'น้ำ', 'แก๊สคาร์บอนไดออกไซด์'],
      hints: ['ดูฝั่งวัตถุดิบก่อนลูกศร: น้ำ, CO2, แสง และคลอโรฟิลล์', 'ออกซิเจนเป็นผลผลิตที่พืชปล่อยออกมา ไม่ใช่วัตถุดิบตั้งต้น', 'คำตอบคือ แก๊สออกซิเจนจากอากาศ'],
      explanationTh: 'แก๊สออกซิเจนเป็นผลผลิตที่ได้จากการสังเคราะห์ด้วยแสง ไม่ใช่วัตถุดิบตั้งต้น',
    },
    {
      promptTh: 'การตอบสนองของใบไมยราบที่หุบทันทีเมื่อถูกสัมผัสจัดเป็นการตอบสนองต่อสิ่งเร้าชนิดใด?',
      visualCueTh: 'เมื่อมีมือไปแตะใบ แรงดันน้ำในโคนใบจะลดลงทำให้ใบหุบ',
      correct: 'การสัมผัส (สิ่งเร้าภายนอก)',
      wrongs: ['แรงโน้มถ่วงของโลก', 'เสียงดัง', 'สนามแม่เหล็ก'],
      hints: ['เกิดทันทีเมื่อมีวัตถุหรือมือไปแตะที่ใบ', 'เป็นการตอบสนองต่อการสัมผัสเพื่อป้องกันตัว', 'คำตอบคือ การสัมผัส (สิ่งเร้าภายนอก)'],
      explanationTh: 'ใบไมยราบตอบสนองต่อสิ่งเร้าคือการสัมผัสโดยการเปลี่ยนแปลงแรงดันเต่งของน้ำในเซลล์โคนก้านใบ',
    },
    {
      promptTh: 'เหตุใดใบพืชที่ปลูกในบ้านจึงมักเอนยอดเข้าหาหน้าต่างที่มีแสงแดดส่องเข้ามา?',
      visualCueTh: 'การเอนของยอดพืชเข้าหาแสงเรียกว่า Phototropism',
      correct: 'พืชตอบสนองต่อแสงเพื่อรับแสงในการสังเคราะห์ด้วยแสง',
      wrongs: ['พืชต้องการหลบความชื้น', 'แรงลมดูดยอดพืช', 'รากพืชผลักลำต้นไปด้านข้าง'],
      hints: ['ยอดพืชต้องการพลังงานใดมากที่สุดในการสร้างอาหาร?', 'ยอดพืชจะเจริญเอนเข้าหาแหล่งกำเนิดแสงเสมอ', 'คำตอบคือ พืชตอบสนองต่อแสงเพื่อรับแสงในการสังเคราะห์ด้วยแสง'],
      explanationTh: 'ยอดพืชตอบสนองต่อแสง (Phototropism) โดยเอนเข้าหาแสงเพื่อให้ใบได้รับแสงมากที่สุดในการสังเคราะห์ด้วยแสง',
    },
    {
      promptTh: 'สัตว์เลื้อยคลาน เช่น จระเข้ เต่า จิ้งจก มีลักษณะเด่นร่วมกันอย่างไร?',
      visualCueTh: 'ผิวหนังแห้งมีเกล็ดหรือกระดอง หายใจด้วยปอด เลือดเย็น',
      correct: 'ผิวหนังแห้งมีเกล็ด เป็นสัตว์เลือดเย็น หายใจด้วยปอด',
      wrongs: ['มีขนเป็นแผงและเป็นสัตว์เลือดอุ่น', 'หายใจด้วยเหงือกตลอดชีวิต', 'ผิวหนังเปียกชื้นและไม่มีเกล็ด'],
      hints: ['ลองสังเกตผิวหนังของจระเข้หรืองู จะแห้งและมีเกล็ดแข็ง', 'สัตว์เลื้อยคลานวางไข่บนบกและหายใจด้วยปอด', 'คำตอบคือ ผิวหนังแห้งมีเกล็ด เป็นสัตว์เลือดเย็น หายใจด้วยปอด'],
      explanationTh: 'สัตว์เลื้อยคลานมีเกล็ดแห้งปกคลุมลำตัว หายใจด้วยปอด และเป็นสัตว์เลือดเย็น',
    },
    {
      promptTh: 'เหตุใดต้นกระบองเพชรในทะเลทรายจึงเปลี่ยนใบให้มีลักษณะเป็นหนามแหลม?',
      visualCueTh: 'ทะเลทรายอากาศร้อนและขาดน้ำ พืชต้องรักษาความชื้นในลำต้นไว้',
      correct: 'เพื่อลดการคายน้ำและป้องกันสัตว์มากิน',
      wrongs: ['เพื่อเพิ่มการคายน้ำให้มากขึ้น', 'เพื่อให้ลอยน้ำได้ง่าย', 'เพื่อให้ดูดซึมออกซิเจนจากดิน'],
      hints: ['ใบกว้างมีปากใบเยอะจึงเสียน้ำมากในที่ร้อน', 'การลดรูปใบเป็นหนามช่วยลดพื้นที่ผิวในการคายน้ำ', 'คำตอบคือ เพื่อลดการคายน้ำและป้องกันสัตว์มากิน'],
      explanationTh: 'กระบองเพชรเปลี่ยนใบเป็นหนามเพื่อลดการคายน้ำ และใช้ลำต้นสีเขียวอวบน้ำทำหน้าที่สังเคราะห์ด้วยแสงและเก็บน้ำแทน',
    },
    {
      promptTh: 'ผลไม้ที่มีโครงสร้างเป็นขนปุยเบา เช่น เมล็ดยางนาหรือเมล็ดดอกหญ้า มักกระจายพันธุ์ด้วยวิธีใด?',
      visualCueTh: 'มีปีกหรือขนเบาๆ ลอยไปในอากาศได้ไกล',
      correct: 'อาศัยลมช่วยพัดพา',
      wrongs: ['อาศัยกระแสน้ำทะเล', 'อาศัยการขุดดิน', 'อาศัยแรงแม่เหล็ก'],
      hints: ['เมล็ดน้ำหนักเบามากและมีปีกหรือขนปุย', 'เมื่อลมพัดจะปลิวไปตกงอกในที่ห่างไกลต้นแม่', 'คำตอบคือ อาศัยลมช่วยพัดพา'],
      explanationTh: 'เมล็ดที่มีปีกหรือขนปุยน้ำหนักเบาจะอาศัยกระแสลมช่วยพัดพาไปกระจายพันธุ์ในพื้นที่ไกลขึ้น',
    },
  ],
  stage_2: [
    {
      promptTh: 'อวัยวะใดในระบบย่อยอาหารที่ทำการย่อยและดูดซึมสารอาหารทุกประเภทมากที่สุด?',
      visualCueTh: 'ผนังด้านในมีปุ่มเล็กๆ เรียกว่า วิลลัส (Villus) ช่วยดูดซึมสารอาหารเข้าสู่เลือด',
      correct: 'ลำไส้เล็ก',
      wrongs: ['หลอดอาหาร', 'กระเพาะอาหาร', 'ลำไส้ใหญ่'],
      hints: ['เป็นส่วนที่ยาวที่สุดของทางเดินอาหาร', 'ย่อยครบทั้งคาร์โบไฮเดรต โปรตีน ไขมัน และดูดซึมเข้าเลือด', 'คำตอบคือ ลำไส้เล็ก'],
      explanationTh: 'ลำไส้เล็กเป็นศูนย์กลางการย่อยสารอาหารทุกชนิดและมีวิลลัสช่วยดูดซึมสารอาหารเข้าสู่กระแสเลือดมากที่สุด',
    },
    {
      promptTh: 'ลำไส้ใหญ่ทำหน้าที่สำคัญข้อใดในระบบย่อยอาหาร?',
      visualCueTh: 'กากอาหารที่เหลือจากลำไส้เล็กจะถูกส่งมาที่ลำไส้ใหญ่ก่อนขับถ่าย',
      correct: 'ดูดซึมน้ำและเกลือแร่กลับจากกากอาหาร',
      wrongs: ['สร้างน้ำดีมาย่อยไขมัน', 'เริ่มย่อยโปรตีนด้วยกรดเกลือ', 'แลกเปลี่ยนแก๊สออกซิเจน'],
      hints: ['ลำไส้ใหญ่ไม่มีการย่อยอาหารแล้ว แต่ช่วยไม่ให้ร่างกายเสียน้ำมากเกินไป', 'ดูดน้ำกลับทำให้กากอาหารแข็งตัวเป็นอุจจาระ', 'คำตอบคือ ดูดซึมน้ำและเกลือแร่กลับจากกากอาหาร'],
      explanationTh: 'ลำไส้ใหญ่ไม่ย่อยอาหาร แต่ทำหน้าที่ดูดซึมน้ำ เกลือแร่ และวิตามินบางชนิดกลับเข้าสู่ร่างกาย',
    },
    {
      promptTh: 'อวัยวะใดทำหน้าที่สร้าง "น้ำดี" เพื่อช่วยให้ไขมันแตกตัวเป็นหยดเล็กๆ?',
      visualCueTh: 'เป็นอวัยวะขนาดใหญ่สีน้ำตาลแดงอยู่ใต้ชายโครงขวา ส่งน้ำดีไปเก็บที่ถุงน้ำดี',
      correct: 'ตับ',
      wrongs: ['กระเพาะอาหาร', 'ไต', 'ม้าม'],
      hints: ['ระวังอย่าสับสน: ถุงน้ำดีแค่เก็บ แต่องค์กรที่ "สร้าง" น้ำดีคืออวัยวะที่อยู่ติดกัน', 'ตับสร้างน้ำดีแล้วส่งไปเก็บไว้ที่ถุงน้ำดี', 'คำตอบคือ ตับ'],
      explanationTh: 'ตับทำหน้าที่สร้างน้ำดี (Bile) แล้วส่งไปเก็บที่ถุงน้ำดี เพื่อส่งไปยังลำไส้เล็กช่วยทำให้ไขมันแตกตัว',
    },
    {
      promptTh: 'สารอาหารกลุ่มใดที่ให้พลังงานสูงที่สุดเมื่อเทียบในปริมาณ 1 กรัมเท่ากัน?',
      visualCueTh: 'คาร์โบไฮเดรต = 4 kcal/g · โปรตีน = 4 kcal/g · ไขมัน = 9 kcal/g',
      correct: 'ไขมัน (9 กิโลแคลอรีต่อกรัม)',
      wrongs: ['คาร์โบไฮเดรต', 'โปรตีน', 'วิตามินและเกลือแร่'],
      hints: ['วิตามิน เกลือแร่ และน้ำ ไม่ให้พลังงาน', 'ระหว่างแป้ง เนื้อสัตว์ และน้ำมัน ชนิดใดให้พลังงานต่อกรัมมากกว่า 2 เท่า?', 'คำตอบคือ ไขมัน (9 กิโลแคลอรีต่อกรัม)'],
      explanationTh: 'ไขมัน 1 กรัมให้พลังงาน 9 กิโลแคลอรี ขณะที่คาร์โบไฮเดรตและโปรตีนให้ 4 กิโลแคลอรีต่อกรัม',
    },
    {
      promptTh: 'เมื่อเราหายใจเข้า กะบังลมและกระดูกซี่โครงมีการเปลี่ยนแปลงอย่างไร?',
      visualCueTh: 'หายใจเข้า → ช่องอกต้องขยายกว้างขึ้นเพื่อให้อากาศไหลเข้าปอด',
      correct: 'กะบังลมเลื่อนต่ำลง และกระดูกซี่โครงยกตัวสูงขึ้น',
      wrongs: ['กะบังลมเลื่อนสูงขึ้น และกระดูกซี่โครงลดต่ำลง', 'กะบังลมและซี่โครงไม่ขยับ', 'กะบังลมเลื่อนสูงขึ้น และช่องอกแคบลง'],
      hints: ['ลองสูดหายใจเข้าลึกๆ ดูหน้าอกตัวเอง: อกจะพองยกสูงขึ้น', 'พื้นที่ในช่องอกต้องใหญ่ขึ้น ดังนั้นกะบังลมต้องเลื่อนต่ำลง', 'คำตอบคือ กะบังลมเลื่อนต่ำลง และกระดูกซี่โครงยกตัวสูงขึ้น'],
      explanationTh: 'ขณะหายใจเข้า กะบังลมหดตัวเลื่อนต่ำลงและซี่โครงยกขึ้น ทำให้ปริมาตรช่องอกเพิ่ม ความดันลดลง อากาศจึงไหลเข้าปอด',
    },
    {
      promptTh: 'การแลกเปลี่ยนแก๊สออกซิเจนและคาร์บอนไดออกไซด์ในปอดเกิดขึ้นที่โครงสร้างใด?',
      visualCueTh: 'มีลักษณะคล้ายพวงองุ่นเล็กๆ ผนังบางมากและมีเส้นเลือดฝอยล้อมรอบ',
      correct: 'ถุงลมปอด (Alveoli)',
      wrongs: ['หลอดลมใหญ่', 'โพรงจมูก', 'กล่องเสียง'],
      hints: ['อยู่ปลายสุดของแขนงหลอดลมภายในปอด', 'มีจำนวนหลายร้อยล้านถุงเพื่อเพิ่มพื้นที่ผิวแลกเปลี่ยนแก๊ส', 'คำตอบคือ ถุงลมปอด (Alveoli)'],
      explanationTh: 'ถุงลมปอดมีผนังบางมากและมีหลอดเลือดฝอยหุ้มโดยรอบ จึงเกิดการแพร่แลกเปลี่ยน O2 และ CO2 ได้รวดเร็ว',
    },
    {
      promptTh: 'หัวใจห้องใดทำหน้าที่สูบฉีดเลือดที่มีออกซิเจนสูงไปเลี้ยงทั่วร่างกาย จึงมีผนังหนาที่สุด?',
      visualCueTh: 'ฝั่งซ้ายของหัวใจรับเลือดดี (O2 สูง) จากปอด และห้องล่างซ้ายส่งไปทั่วร่างกาย',
      correct: 'หัวใจห้องล่างซ้าย',
      wrongs: ['หัวใจห้องบนขวา', 'หัวใจห้องล่างขวา', 'หัวใจห้องบนซ้าย'],
      hints: ['เลือดที่มีออกซิเจนสูงอยู่ฝั่งซ้ายของหัวใจ', 'ห้องล่างต้องออกแรงบีบส่งเลือดไปไกลถึงปลายเท้า จึงหนาที่สุด', 'คำตอบคือ หัวใจห้องล่างซ้าย'],
      explanationTh: 'หัวใจห้องล่างซ้ายมีกล้ามเนื้อผนังหนาที่สุดเพราะต้องสูบฉีดเลือดแดงไปเลี้ยงอวัยวะทั่วร่างกาย',
    },
    {
      promptTh: 'ในระบบนิเวศ "ผู้ผลิต" (Producer) หมายถึงสิ่งมีชีวิตกลุ่มใด?',
      visualCueTh: 'อยู่จุดเริ่มต้นของทุกห่วงโซ่อาหาร สามารถสร้างอาหารเองได้จากแสงอาทิตย์',
      correct: 'พืชสีเขียวและสาหร่ายที่สังเคราะห์ด้วยแสงได้',
      wrongs: ['สัตว์กินพืช เช่น วัว กระต่าย', 'สัตว์กินเนื้อ เช่น เสือ เหยี่ยว', 'เห็ดและราบนขอนไม้'],
      hints: ['ผู้ผลิตสร้างอาหารเองได้ ไม่ต้องกินสิ่งมีชีวิตอื่น', 'ใช้พลังงานแสงแดดเปลี่ยนน้ำและ CO2 เป็นอาหาร', 'คำตอบคือ พืชสีเขียวและสาหร่ายที่สังเคราะห์ด้วยแสงได้'],
      explanationTh: 'พืชสีเขียวและแพลงก์ตอนพืชเป็นผู้ผลิตเพราะสามารถสังเคราะห์ด้วยแสงสร้างอาหารเองได้',
    },
    {
      promptTh: 'ความสัมพันธ์ระหว่าง "ผึ้งกับดอกไม้" ที่ผึ้งได้น้ำหวานและดอกไม้ได้รับการผสมเกสร เรียกว่าภาวะใด?',
      visualCueTh: 'ทั้งสองฝ่ายต่างได้ประโยชน์ร่วมกัน (+ , +) และแยกกันอยู่ได้',
      correct: 'ภาวะได้ประโยชน์ร่วมกัน (Protocooperation)',
      wrongs: ['ภาวะปรสิต', 'ภาวะล่าเหยื่อ', 'ภาวะอิงอาศัย'],
      hints: ['ผึ้งก็ได้ประโยชน์ (+) ดอกไม้ก็ได้ประโยชน์ (+)', 'แต่ทั้งสองชนิดไม่จำเป็นต้องติดกันตลอดชีวิต จึงต่างจากภาวะพึ่งพากัน', 'คำตอบคือ ภาวะได้ประโยชน์ร่วมกัน'],
      explanationTh: 'ผึ้งกับดอกไม้ได้ประโยชน์ทั้งสองฝ่าย (+,+) และแยกกันอยู่ได้ เรียกว่าภาวะได้ประโยชน์ร่วมกัน',
    },
    {
      promptTh: 'ความสัมพันธ์ระหว่าง "กล้วยไม้ที่เกาะบนต้นไม้ใหญ่" โดยต้นไม้ใหญ่ไม่ได้และไม่เสียประโยชน์ เรียกว่าภาวะใด?',
      visualCueTh: 'ฝ่ายหนึ่งได้ประโยชน์ (+) อีกฝ่ายเฉยๆ (0)',
      correct: 'ภาวะอิงอาศัย (Commensalism)',
      wrongs: ['ภาวะปรสิต', 'ภาวะแก่งแย่งแข่งขัน', 'ภาวะล่าเหยื่อ'],
      hints: ['กล้วยไม้ได้ประโยชน์คือมีที่เกาะรับแสง (+)', 'ต้นไม้ใหญ่ไม่ได้รับอันตรายและไม่ได้ประโยชน์ (0)', 'ภาวะ (+, 0) เรียกว่า ภาวะอิงอาศัย'],
      explanationTh: 'กล้วยไม้เกาะบนต้นไม้ใหญ่เป็นภาวะอิงอาศัย (+, 0) เพราะกล้วยไม้สังเคราะห์แสงเอง ไม่ได้ดูดอาหารจากต้นไม้',
    },
    {
      promptTh: 'ความสัมพันธ์ระหว่าง "เห็บกับสุนัข" หรือ "กาฝากกับต้นมะม่วง" จัดเป็นภาวะใด?',
      visualCueTh: 'ฝ่ายหนึ่งได้ประโยชน์ (+) แต่อีกฝ่ายเสียประโยชน์ (−)',
      correct: 'ภาวะปรสิต (Parasitism)',
      wrongs: ['ภาวะอิงอาศัย', 'ภาวะได้ประโยชน์ร่วมกัน', 'ภาวะพึ่งพากัน'],
      hints: ['เห็บดูดเลือดสุนัข และกาฝากแย่งน้ำอาหารจากต้นมะม่วง', 'ฝ่ายหนึ่งได้ (+) อีกฝ่ายเสีย (−) โดยอาศัยอยู่กับเจ้าบ้าน', 'คำตอบคือ ภาวะปรสิต (Parasitism)'],
      explanationTh: 'เห็บกับสุนัขและกาฝากกับต้นไม้เป็นภาวะปรสิต (+, −) เพราะปรสิตดูดสารอาหารทำให้ผู้ถูกอาศัยเสียประโยชน์',
    },
    {
      promptTh: 'ความสัมพันธ์ระหว่าง "ไลเคน" (รากับสาหร่ายสีเขียว) ที่อยู่ร่วมกันตลอดชีวิต หากแยกกันจะตาย เรียกว่าภาวะใด?',
      visualCueTh: 'ได้ประโยชน์ทั้งคู่ (+ , +) และแยกจากกันไม่ได้!',
      correct: 'ภาวะพึ่งพากัน (Mutualism)',
      wrongs: ['ภาวะอิงอาศัย', 'ภาวะปรสิต', 'ภาวะล่าเหยื่อ'],
      hints: ['สาหร่ายสร้างอาหารให้รา ส่วนราให้ความชื้นแก่สาหร่าย', 'ทั้งคู่ได้ประโยชน์และขาดกันไม่ได้', 'คำตอบคือ ภาวะพึ่งพากัน (Mutualism)'],
      explanationTh: 'ไลเคนเป็นภาวะพึ่งพากัน (+, + แบบแยกกันไม่ได้) เพราะราและสาหร่ายต้องพึ่งพาอาศัยกันตลอดชีวิต',
    },
    {
      promptTh: 'ในห่วงโซ่อาหาร: หญ้า → ตั๊กแตน → กบ → งู → เหยี่ยว หาก "กบ" ถูกจับไปจนหมด จะเกิดผลระยะแรกอย่างไร?',
      visualCueTh: 'ดูก่อนหน้ากบ (ตั๊กแตนไม่มีคนกิน) และหลังกบ (งูขาดอาหาร)',
      correct: 'ตั๊กแตนจะเพิ่มขึ้น และงูจะลดลง',
      wrongs: ['ตั๊กแตนจะลดลง และหญ้าจะเพิ่มขึ้น', 'งูจะเพิ่มขึ้น และเหยี่ยวจะเพิ่มขึ้น', 'ไม่มีสิ่งมีชีวิตใดเปลี่ยนแปลง'],
      hints: ['กบกินตั๊กแตน → เมื่อกบหายไป ตั๊กแตนจะรอดมากขึ้น', 'งูกินกบ → เมื่องูขาดอาหาร งูจะลดจำนวนลง', 'คำตอบคือ ตั๊กแตนจะเพิ่มขึ้น และงูจะลดลง'],
      explanationTh: 'เมื่อผู้ล่า (กบ) ลดลง เหยื่อ (ตั๊กแตน) จะเพิ่มขึ้น ส่วนผู้ล่าลำดับถัดไป (งู) จะขาดอาหารและลดลง',
    },
    {
      promptTh: 'อวัยวะใดทำหน้าที่กรองของเสียจำพวกยูเรียออกจากเลือดและสร้างน้ำปัสสาวะ?',
      visualCueTh: 'มี 2 ข้างรูปร่างคล้ายเมล็ดถั่วแดงอยู่บริเวณบั้นเอวด้านหลัง',
      correct: 'ไต (Kidney)',
      wrongs: ['ตับ', 'ปอด', 'กระเพาะอาหาร'],
      hints: ['เป็นอวัยวะหลักของระบบขับถ่ายปัสสาวะ', 'มีรูปร่างคล้ายเมล็ดถั่ว 2 ข้าง', 'คำตอบคือ ไต (Kidney)'],
      explanationTh: 'ไตทำหน้าที่กรองของเสีย น้ำส่วนเกิน และเกลือแร่ส่วนเกินออกจากเลือดขับออกในรูปปัสสาวะ',
    },
    {
      promptTh: 'วิตามินชนิดใดที่ร่างกายได้รับจากผักใบเขียว แครอท ฟักทอง ช่วยบำรุงสายตาป้องกันโรคตาบอดกลางคืน?',
      visualCueTh: 'จำง่าย: A = Eyes (บำรุงสายตา)',
      correct: 'วิตามินเอ (Vitamin A)',
      wrongs: ['วิตามินซี', 'วิตามินเค', 'วิตามินดี'],
      hints: ['พบมากในผักผลไม้สีเหลืองส้ม เช่น แครอท ฟักทอง มะละกอสุก', 'ช่วยบำรุงจอประสาทตาและการมองเห็นในที่มืด', 'คำตอบคือ วิตามินเอ (Vitamin A)'],
      explanationTh: 'วิตามินเอช่วยบำรุงสายตาและผิวหนัง หากขาดจะทำให้เกิดโรคตาบอดกลางคืน',
    },
    {
      promptTh: 'วิตามินชนิดใดช่วยป้องกันโรคเลือดออกตามไรฟัน (ลักปิดลักเปิด) พบมากในฝรั่ง ส้ม มะขามป้อม?',
      visualCueTh: 'ผลไม้รสเปรี้ยวอุดมไปด้วยวิตามิน C',
      correct: 'วิตามินซี (Vitamin C)',
      wrongs: ['วิตามินเอ', 'วิตามินดี', 'วิตามินอี'],
      hints: ['พบมากในผลไม้สดรสเปรี้ยวและฝรั่ง', 'ช่วยเสริมภูมิคุ้มกันและทำให้หลอดเลือดฝอยแข็งแรง', 'คำตอบคือ วิตามินซี (Vitamin C)'],
      explanationTh: 'วิตามินซีป้องกันโรคเลือดออกตามไรฟันและช่วยเสริมสร้างภูมิคุ้มกันของร่างกาย',
    },
    {
      promptTh: 'แร่ธาตุใดจำเป็นต่อการสร้างเม็ดเลือดแดง หากขาดจะเกิดภาวะโลหิตจาง?',
      visualCueTh: 'เป็นส่วนประกอบของฮีโมโกลบินในเม็ดเลือดแดง พบมากในตับ เลือด ผักใบเขียวเข้ม',
      correct: 'ธาตุเหล็ก (Iron)',
      wrongs: ['แคลเซียม', 'ไอโอดีน', 'ฟลูออไรด์'],
      hints: ['แคลเซียมสร้างกระดูก ไอโอดีนป้องกันคอพอก', 'ธาตุที่ช่วยให้เม็ดเลือดแดงขนส่งออกซิเจนได้คือธาตุโลหะชนิดหนึ่ง', 'คำตอบคือ ธาตุเหล็ก (Iron)'],
      explanationTh: 'ธาตุเหล็กเป็นองค์ประกอบสำคัญของฮีโมโกลบินในเม็ดเลือดแดง ช่วยลำเลียงออกซิเจนและป้องกันโลหิตจาง',
    },
    {
      promptTh: 'แร่ธาตุไอโอดีนในอาหารทะเลและเกลือเสริมไอโอดีนช่วยป้องกันโรคใด?',
      visualCueTh: 'เกี่ยวข้องกับการทำงานของต่อมไทรอยด์บริเวณลำคอ',
      correct: 'โรคคอพอก',
      wrongs: ['โรคเหน็บชา', 'โรคกระดูกอ่อน', 'โรคเลือดออกตามไรฟัน'],
      hints: ['พบมากในอาหารทะเล สาหร่าย และเกลือสมุทร', 'ต่อมไทรอยด์ที่คอจะโตขึ้นหากขาดแร่ธาตุนี้', 'คำตอบคือ โรคคอพอก'],
      explanationTh: 'ไอโอดีนจำเป็นต่อการสร้างฮอร์โมนไทรอยด์ การขาดไอโอดีนทำให้เกิดโรคคอพอก',
    },
    {
      promptTh: 'ในห่วงโซ่อาหาร พลังงานที่ถ่ายทอดจากผู้ผลิตไปยังผู้บริโภคลำดับถัดไปมักถ่ายทอดไปประมาณกี่เปอร์เซ็นต์?',
      visualCueTh: 'กฎ 10% ของพลังงานในระบบนิเวศ (อีก 90% สูญเสียเป็นความร้อนและใช้ชีวิต)',
      correct: 'ประมาณ 10%',
      wrongs: ['ประมาณ 100%', 'ประมาณ 50%', 'ประมาณ 80%'],
      hints: ['พลังงานจะลดลงเรื่อยๆ ในแต่ละลำดับขั้นการกิน', 'เป็นตัวเลขกลมๆ ที่ออกสอบบ่อยคือ กฎสิบเปอร์เซ็นต์', 'คำตอบคือ ประมาณ 10%'],
      explanationTh: 'ตามกฎ 10% พลังงานจะถูกถ่ายทอดไปยังผู้บริโภคลำดับถัดไปเพียงประมาณ 10% เท่านั้น',
    },
    {
      promptTh: 'วิธีใดช่วยตรวจสอบสารอาหารประเภท "โปรตีน" ในไข่ขาวหรือนมได้ถูกต้อง?',
      visualCueTh: 'สารละลายไบยูเร็ต (สีฟ้า) + โปรตีน → เปลี่ยนเป็นสีม่วง',
      correct: 'หยดสารละลายไบยูเร็ต แล้วเปลี่ยนจากสีฟ้าเป็นสีม่วง',
      wrongs: ['หยดไอโอดีนแล้วเปลี่ยนเป็นสีน้ำเงิน', 'ถูบนกระดาษแล้วโปร่งแสง', 'หยดน้ำมะนาวแล้วเกิดฟอง'],
      hints: ['ไอโอดีนใช้ตรวจแป้ง กระดาษโปร่งแสงใช้ตรวจไขมัน', 'การตรวจโปรตีนใช้สารละลายไบยูเร็ต (CuSO4 + NaOH)', 'คำตอบคือ หยดสารละลายไบยูเร็ต แล้วเปลี่ยนจากสีฟ้าเป็นสีม่วง'],
      explanationTh: 'สารละลายไบยูเร็ตใช้ทดสอบโปรตีน โดยจะเปลี่ยนสีจากสีฟ้าเป็นสีม่วงเมื่อมีโปรตีน',
    },
  ],
  stage_3: [
    {
      promptTh: 'สสารในสถานะใดที่มี "ปริมาตรคงที่" แต่ "รูปร่างเปลี่ยนแปลงตามภาชนะที่บรรจุ"?',
      visualCueTh: 'ของแข็ง = รูปและปริมาตรคงที่ · ของเหลว = ปริมาตรคงที่ รูปเปลี่ยน · แก๊ส = เปลี่ยนทั้งคู่',
      correct: 'ของเหลว (เช่น น้ำ นม น้ำมัน)',
      wrongs: ['ของแข็ง', 'แก๊ส', 'พลาสมา'],
      hints: ['ลองเทน้ำ 100 มล. จากแก้วลงขวด ปริมาตรยังเท่าเดิมแต่รูปร่างเปลี่ยน', 'อนุภาคอยู่ใกล้กันแต่เคลื่อนที่ไหลผ่านกันได้', 'คำตอบคือ ของเหลว'],
      explanationTh: 'ของเหลวมีแรงยึดเหนี่ยวปานกลาง ทำให้ปริมาตรคงที่แต่รูปร่างเปลี่ยนไปตามภาชนะ',
    },
    {
      promptTh: 'การที่ลูกเหม็นหรือน้ำแข็งแห้งเปลี่ยนจาก "ของแข็งกลายเป็นแก๊ส" โดยไม่ผ่านสถานะของเหลว เรียกว่าอะไร?',
      visualCueTh: 'ของแข็ง ──(รับความร้อน)──▶ แก๊ส (ข้ามของเหลวไปเลย!)',
      correct: 'การระเหิด (Sublimation)',
      wrongs: ['การหลอมเหลว', 'การควบแน่น', 'การแข็งตัว'],
      hints: ['สังเกตลูกเหม็นในตู้เสื้อผ้า จะค่อยๆ เล็กลงโดยไม่เปียกน้ำ', 'ชื่อกระบวนการคือ การระเหิด', 'คำตอบคือ การระเหิด (Sublimation)'],
      explanationTh: 'การระเหิดคือการเปลี่ยนสถานะจากของแข็งเป็นแก๊สโดยตรง เช่น ลูกเหม็น การบูร และน้ำแข็งแห้ง',
    },
    {
      promptTh: 'หยดน้ำที่เกาะอยู่ด้านนอกแก้วน้ำเย็นจัดเกิดจากกระบวนการเปลี่ยนสถานะใด?',
      visualCueTh: 'ไอน้ำในอากาศรอบแก้วสัมผัสความเย็น → กลายเป็นหยดน้ำของเหลว',
      correct: 'การควบแน่น (Condensation)',
      wrongs: ['การระเหย', 'การระเหิด', 'การหลอมเหลว'],
      hints: ['หยดน้ำไม่ได้ซึมทะลุแก้วออกมา แต่มาจากไอน้ำในอากาศ', 'แก๊ส (ไอน้ำ) คายความร้อนกลายเป็นของเหลว (หยดน้ำ)', 'คำตอบคือ การควบแน่น (Condensation)'],
      explanationTh: 'ไอน้ำในอากาศเมื่อกระทบผิวแก้วเย็นจะคายความร้อนและควบแน่นกลายเป็นหยดน้ำเกาะรอบแก้ว',
    },
    {
      promptTh: 'ต้องการแยก "ผงตะไบเหล็ก" ที่ปนอยู่กับ "ทรายละเอียด" ควรใช้วิธีใดสะดวกและรวดเร็วที่สุด?',
      visualCueTh: 'เหล็กมีสมบัติพิเศษที่สารแม่เหล็กดึงดูดได้ แต่ทรายไม่ถูกดูด',
      correct: 'ใช้แม่เหล็กดูด',
      wrongs: ['การกรองด้วยกระดาษกรอง', 'การระเหยแห้ง', 'การรินออก'],
      hints: ['ทั้งผงเหล็กและทรายเป็นของแข็งขนาดเล็กใกล้เคียงกัน', 'ใช้สมบัติทางแม่เหล็กแยกเหล็กออกจากทรายได้ทันที', 'คำตอบคือ ใช้แม่เหล็กดูด'],
      explanationTh: 'แม่เหล็กสามารถดึงดูดผงตะไบเหล็กซึ่งเป็นสารแม่เหล็กออกจากทรายได้อย่างสมบูรณ์',
    },
    {
      promptTh: 'ต้องการแยก "เกลือแกง" ออกจาก "น้ำเกลือ" เพื่อนำเกลือกลับมาใช้ ควรใช้วิธีใด?',
      visualCueTh: 'เกลือละลายในน้ำเป็นเนื้อเดียวกัน จึงใช้กระดาษกรองไม่ได้',
      correct: 'การระเหยแห้ง (Evaporation)',
      wrongs: ['การกรอง', 'การใช้แม่เหล็กดูด', 'การร่อนด้วยตะแกรง'],
      hints: ['เกลือละลายเป็นสารละลายใส ผ่านรูกรองไปกับน้ำหมด', 'ต้องให้ความร้อนให้น้ำระเหยเป็นไอ เหลือเกลือแข็งอยู่ก้นภาชนะ', 'คำตอบคือ การระเหยแห้ง'],
      explanationTh: 'การระเหยแห้งใช้แยกของแข็งที่ละลายในของเหลว เช่น การทำนาเกลือให้น้ำทะเลระเหยเหลือผลึกเกลือ',
    },
    {
      promptTh: 'การแยก "กากชา" ออกจาก "น้ำชา" หรือ "ทราย" ออกจาก "น้ำ" ใช้วิธีการแยกสารใด?',
      visualCueTh: 'ของแข็งไม่ละลายน้ำ จะถูกดักไว้บนกระดาษกรองหรือผ้าขาวบาง',
      correct: 'การกรอง (Filtration)',
      wrongs: ['การกลั่นลำดับส่วน', 'โครมาโทกราฟี', 'การระเหิด'],
      hints: ['กากชาไม่ละลายในน้ำ มีขนาดใหญ่กว่ารูผ้าขาวบาง', 'เทผ่านตะแกรงหรือกระดาษกรอง น้ำจะไหลผ่านไปได้', 'คำตอบคือ การกรอง (Filtration)'],
      explanationTh: 'การกรองเหมาะสำหรับแยกของแข็งที่ไม่ละลายน้ำออกจากของเหลว',
    },
    {
      promptTh: 'ข้อใดเป็นการ "เปลี่ยนแปลงทางเคมี" (เกิดสารใหม่และผันกลับไม่ได้ง่าย)?',
      visualCueTh: 'เช็กสัญญาณเคมี: เกิดสนิม การเผาไหม้ การสุกของอาหาร เกิดฟองแก๊สหรือกลิ่นใหม่',
      correct: 'ตะปูเหล็กเกิดสนิมเมื่อโดนน้ำและอากาศ',
      wrongs: ['น้ำแข็งละลายกลายเป็นน้ำ', 'การละลายน้ำตาลในน้ำ', 'การฉีกกระดาษเป็นชิ้นเล็กๆ'],
      hints: ['น้ำแข็งละลาย ละลายน้ำตาล และฉีกกระดาษ ยังเป็นสารเดิม (การเปลี่ยนแปลงทางกายภาพ)', 'สนิมเหล็กเป็นสารใหม่ที่มีสีและสมบัติเปลี่ยนไปจากเหล็กเดิม', 'คำตอบคือ ตะปูเหล็กเกิดสนิม'],
      explanationTh: 'การเกิดสนิมเหล็กเป็นปฏิกิริยาเคมีระหว่างเหล็ก น้ำ และออกซิเจน ทำให้เกิดสารใหม่คือสนิมเหล็ก',
    },
    {
      promptTh: 'เมื่อจุ่ม "กระดาษลิตมัสสีน้ำเงิน" ลงในน้ำมะนาว กระดาษจะเปลี่ยนเป็นสีใด?',
      visualCueTh: 'จำง่าย: กรด (Acid) → เปลี่ยนน้ำเงินเป็นแดง · เบส (Base) → เปลี่ยนแดงเป็นน้ำเงิน',
      correct: 'เปลี่ยนจากสีน้ำเงินเป็นสีแดง (เพราะน้ำมะนาวเป็นกรด)',
      wrongs: ['ไม่เปลี่ยนสี', 'เปลี่ยนเป็นสีเขียวเข้ม', 'เปลี่ยนเป็นสีดำ'],
      hints: ['น้ำมะนาวมีรสเปรี้ยว จึงมีสมบัติเป็นกรด', 'กรดเปลี่ยนกระดาษลิตมัสน้ำเงินเป็นสีแดง', 'คำตอบคือ เปลี่ยนจากสีน้ำเงินเป็นสีแดง'],
      explanationTh: 'น้ำมะนาวมีกรดซิตริกจึงเปลี่ยนสีกระดาษลิตมัสจากสีน้ำเงินเป็นสีแดง',
    },
    {
      promptTh: 'สารใดในชีวิตประจำวันที่มีสมบัติเป็น "เบส" (เปลี่ยนลิตมัสแดงเป็นน้ำเงิน และลื่นมือ)?',
      visualCueTh: 'สารทำความสะอาดส่วนใหญ่ เช่น น้ำสบู่ น้ำผงซักฟอก น้ำปูนใส มีสมบัติเป็นเบส',
      correct: 'น้ำสบู่ และ น้ำผงซักฟอก',
      wrongs: ['น้ำส้มสายชู', 'น้ำมะนาว', 'น้ำอัดลม'],
      hints: ['น้ำส้มสายชู น้ำมะนาว และน้ำอัดลม ล้วนมีสมบัติเป็นกรด', 'สารที่เป็นเบสมักมีรสฝาดและลื่นมือเวลาสัมผัส', 'คำตอบคือ น้ำสบู่ และ น้ำผงซักฟอก'],
      explanationTh: 'น้ำสบู่และน้ำผงซักฟอกมีสมบัติเป็นเบส เปลี่ยนกระดาษลิตมัสสีแดงเป็นสีน้ำเงิน',
    },
    {
      promptTh: 'ความร้อนจากดวงอาทิตย์เดินทางผ่านอวกาศที่ว่างเปล่ามายังโลกด้วยวิธีใด?',
      visualCueTh: 'การถ่ายโอนความร้อน 3 แบบ: นำ (ของแข็ง) · พา (ของไหล) · แผ่รังสี (ไม่ต้องใช้ตัวกลาง)',
      correct: 'การแผ่รังสีความร้อน (Radiation)',
      wrongs: ['การนำความร้อน', 'การพาความร้อน', 'การควบแน่น'],
      hints: ['ในอวกาศเป็นสุญญากาศ ไม่มีอากาศหรือตัวกลางเลย', 'วิธีเดียวที่ส่งความร้อนผ่านสุญญากาศได้คือการแผ่รังสี', 'คำตอบคือ การแผ่รังสีความร้อน'],
      explanationTh: 'การแผ่รังสีความร้อนไม่ต้องอาศัยตัวกลาง จึงส่งพลังงานความร้อนจากดวงอาทิตย์ผ่านอวกาศมายังโลกได้',
    },
    {
      promptTh: 'เหตุใดด้ามจับของกระทะหรือหม้อจึงมักทำจากพลาสติกหรือไม้ แทนที่จะเป็นโลหะทั้งหมด?',
      visualCueTh: 'ตัวนำความร้อน (โลหะ) ยอมให้ความร้อนผ่านดี · ฉนวนความร้อน (ไม้ พลาสติก) กันความร้อน',
      correct: 'ไม้และพลาสติกเป็นฉนวนความร้อน ป้องกันไม่ให้ร้อนมือ',
      wrongs: ['ไม้และพลาสติกนำความร้อนได้ดีที่สุด', 'เพื่อให้กระทะหนักขึ้น', 'เพื่อให้เกิดไฟฟ้าสถิต'],
      hints: ['ตัวกระทะใช้โลหะเพื่อนำความร้อนไปทำให้อาหารสุกเร็ว', 'ส่วนด้ามจับต้องกันความร้อนไม่ให้ไหลมาสู่มือเรา', 'คำตอบคือ ไม้และพลาสติกเป็นฉนวนความร้อน'],
      explanationTh: 'ไม้และพลาสติกเป็นฉนวนความร้อนที่นำความร้อนได้ไม่ดี ช่วยป้องกันอันตรายจากความร้อนขณะจับภาชนะ',
    },
    {
      promptTh: 'การต้มน้ำในหม้อทำให้น้ำร้อนหมุนเวียนจากก้นหม้อขึ้นสู่ด้านบนด้วยวิธีถ่ายโอนความร้อนแบบใด?',
      visualCueTh: 'น้ำร้อนเบากว่าลอยขึ้น น้ำเย็นหนักกว่าจมลงแทนที่ (อาศัยการเคลื่อนที่ของตัวกลาง)',
      correct: 'การพาความร้อน (Convection)',
      wrongs: ['การนำความร้อน', 'การแผ่รังสีความร้อน', 'การระเหิด'],
      hints: ['เกิดขึ้นในของเหลวและแก๊สที่มีการไหลหมุนเวียน', 'อนุภาคของน้ำพาความร้อนเคลื่อนที่ขึ้นไปด้านบน', 'คำตอบคือ การพาความร้อน (Convection)'],
      explanationTh: 'การพาความร้อนเป็นการถ่ายโอนความร้อนในของเหลวหรือแก๊สโดยอนุภาคของตัวกลางเคลื่อนที่พาความร้อนไปด้วย',
    },
    {
      promptTh: 'เมื่อต้มน้ำบริสุทธิ์ที่ระดับน้ำทะเล น้ำจะเดือดที่อุณหภูมิเท่าไร?',
      visualCueTh: 'จุดหลอมเหลวของน้ำแข็ง = 0°C · จุดเดือดของน้ำบริสุทธิ์ = 100°C',
      correct: '100 องศาเซลเซียส (100°C)',
      wrongs: ['0 องศาเซลเซียส', '50 องศาเซลเซียส', '80 องศาเซลเซียส'],
      hints: ['0°C คือจุดเยือกแข็งของน้ำ', 'จุดเดือดมาตรฐานของน้ำบริสุทธิ์คือหนึ่งร้อยองศาเซลเซียส', 'คำตอบคือ 100 องศาเซลเซียส'],
      explanationTh: 'ที่ความดันบรรยากาศปกติ น้ำบริสุทธิ์มีจุดเดือดเท่ากับ 100°C และจุดเยือกแข็งเท่ากับ 0°C',
    },
    {
      promptTh: 'วิธี "โครมาโทกราฟี" (Chromatography) เหมาะสำหรับแยกสารผสมในข้อใดมากที่สุด?',
      visualCueTh: 'แยกสารสีที่มีปริมาณน้อยตามความสามารถในการละลายและการดูดซับบนกระดาษ',
      correct: 'แยกสีต่างๆ ที่ผสมอยู่ในหมึกปากกาเมจิกสีดำ',
      wrongs: ['แยกก้อนกรวดออกจากทราย', 'แยกข้าวเปลือกออกจากแกลบ', 'แยกผงเหล็กออกจากผงกำมะถัน'],
      hints: ['คำว่า Chroma แปลว่า "สี"', 'ใช้แยกองค์ประกอบสีในน้ำหมึกหรือสารสีในใบพืช', 'คำตอบคือ แยกสีต่างๆ ที่ผสมอยู่ในหมึกปากกาเมจิก'],
      explanationTh: 'โครมาโทกราฟีใช้แยกสารสีปริมาณน้อยๆ ที่ละลายในตัวทำละลายได้ต่างกัน เช่น สีผสมในน้ำหมึก',
    },
    {
      promptTh: 'ข้อใดเป็น "การเปลี่ยนแปลงที่ผันกลับได้" (Reversible change)?',
      visualCueTh: 'เปลี่ยนแล้วสามารถทำให้กลับคืนสู่สภาพเดิมได้ เช่น การเปลี่ยนสถานะ',
      correct: 'การหลอมเหลวของเทียนไขเมื่อได้รับความร้อน',
      wrongs: ['การเผากระดาษเป็นขี้เถ้า', 'การทอดไข่ดาวจนสุก', 'การบูดเสียของนมสด'],
      hints: ['น้ำตาเทียนที่ละลายเมื่อเย็นตัวลงจะแข็งกลับมาเป็นเทียนไขได้อีก', 'กระดาษเผา ไข่สุก และนมบูดไม่สามารถย้อนกลับเป็นสภาพเดิมได้', 'คำตอบคือ การหลอมเหลวของเทียนไข'],
      explanationTh: 'เทียนไขหลอมเหลวเป็นการเปลี่ยนสถานะทางกายภาพ เมื่อลดอุณหภูมิจะแข็งตัวกลับเป็นเทียนไขได้อีก',
    },
  ],
  stage_4: [
    {
      promptTh: 'อุปกรณ์ใดต่อไปนี้เป็น "ตัวนำไฟฟ้า" ที่ยอมให้กระแสไฟฟ้าไหลผ่านได้ดี?',
      visualCueTh: 'โลหะ (ทองแดง อะลูมิเนียม เงิน เหล็ก) นำไฟฟ้าได้ดี · ยาง พลาสติก ไม้ เป็นฉนวน',
      correct: 'ลวดทองแดง และ ลวดอะลูมิเนียม',
      wrongs: ['ยางลบและไม้บรรทัดพลาสติก', 'แท่งแก้วและกระดาษแห้ง', 'เชือกฝ้ายและยางรัดของ'],
      hints: ['ลองนึกดูว่าข้างในสายไฟบ้านทำจากวัสดุอะไร', 'โลหะนำไฟฟ้าได้ดีมาก โดยเฉพาะทองแดง', 'คำตอบคือ ลวดทองแดง และ ลวดอะลูมิเนียม'],
      explanationTh: 'ทองแดงและอะลูมิเนียมเป็นโลหะที่มีอิเล็กตรอนอิสระ จึงเป็นตัวนำไฟฟ้าที่ดีมาก',
    },
    {
      promptTh: 'หากต่อหลอดไฟ 2 ดวงแบบ "ขนาน" เข้ากับถ่านไฟฉาย แล้วถอดหลอดไฟดวงที่ 1 ออก หลอดที่ 2 จะเป็นอย่างไร?',
      visualCueTh: 'วงจรขนานมีทางเดินไฟฟ้าแยกคนละสาย หลอดแต่ละดวงเป็นอิสระต่อกัน',
      correct: 'หลอดไฟดวงที่ 2 ยังคงสว่างตามปกติ',
      wrongs: ['หลอดไฟดวงที่ 2 จะดับตามทันที', 'ถ่านไฟฉายจะดับลงทันที', 'หลอดที่ 2 จะกะพริบแล้วดับ'],
      hints: ['นึกถึงไฟในบ้านเรา: ปิดไฟห้องนอน ไฟห้องนั่งเล่นยังติดอยู่ใช่ไหม?', 'เพราะวงจรขนานยังมีทางเดินกระแสไฟฟ้าครบวงจรผ่านหลอดที่ 2', 'คำตอบคือ หลอดไฟดวงที่ 2 ยังคงสว่างตามปกติ'],
      explanationTh: 'วงจรขนานมีทางเดินไฟฟ้าแยกกัน หากหลอดหนึ่งขาดหรือถูกถอด อีกหลอดยังคงครบวงจรและสว่างเท่าเดิม',
    },
    {
      promptTh: 'เหตุใดพื้นรองเท้ากีฬาและดอกยางรถยนต์จึงต้องมีลวดลายร่องลึก?',
      visualCueTh: 'แรงเสียดทานช่วยต้านการลื่นไถลทำให้ยึดเกาะพื้นได้ดีขึ้น',
      correct: 'เพื่อเพิ่มแรงเสียดทาน ช่วยยึดเกาะพื้นไม่ให้ลื่นไถล',
      wrongs: ['เพื่อลดแรงเสียดทานให้ลื่นที่สุด', 'เพื่อลดแรงโน้มถ่วงของโลก', 'เพื่อสร้างสนามแม่เหล็ก'],
      hints: ['เวลาเดินบนพื้นเปียก เราต้องการแรงต้านการลื่นมากขึ้นหรือน้อยลง?', 'ร่องดอกยางช่วยรีดน้ำและเพิ่มแรงเสียดทานกับพื้นถนน', 'คำตอบคือ เพื่อเพิ่มแรงเสียดทาน'],
      explanationTh: 'ลวดลายและดอกยางช่วยเพิ่มแรงเสียดทานระหว่างรองเท้าหรือล้อกับพื้นถนน ป้องกันการลื่นไถล',
    },
    {
      promptTh: 'การหยอดน้ำมันหล่อลื่นลงบนโซ่จักรยานมีจุดประสงค์เพื่ออะไร?',
      visualCueTh: 'โซ่ที่ฝืดเสียดสีกันมากทำให้ปั่นหนักและสึกหรอเร็ว',
      correct: 'เพื่อลดแรงเสียดทานระหว่างชิ้นส่วนโลหะ ให้ปั่นลื่นขึ้น',
      wrongs: ['เพื่อเพิ่มแรงเสียดทานให้โซ่ฝืดขึ้น', 'เพื่อเพิ่มน้ำหนักจักรยาน', 'เพื่อให้โซ่เป็นสนิมเร็วขึ้น'],
      hints: ['น้ำมันหล่อลื่นทำให้ผิวสัมผัสลื่นขึ้น', 'ช่วยลดแรงเสียดทานและการสึกหรอของโซ่', 'คำตอบคือ เพื่อลดแรงเสียดทาน'],
      explanationTh: 'น้ำมันหล่อลื่นแทรกระหว่างผิวโลหะช่วยลดแรงเสียดทาน ทำให้หมุนคล่องและลดการสึกหรอ',
    },
    {
      promptTh: 'เมื่อวางหลอดดูดลงในแก้วน้ำใสแล้วมองจากด้านข้าง จะเห็นหลอดดูเหมือนหักงอ เกิดจากสมบัติใดของแสง?',
      visualCueTh: 'แสงเดินทางผ่านตัวกลาง 2 ชนิดที่มีความหนาแน่นต่างกัน (อากาศ ↔ น้ำ)',
      correct: 'การหักเหของแสง (Refraction)',
      wrongs: ['การสะท้อนของแสง', 'การดูดกลืนแสง', 'การเกิดเงามืด'],
      hints: ['แสงเปลี่ยนความเร็วเมื่อเดินทางจากน้ำออกสู่อากาศ', 'ทำให้แนวลำแสงเบี่ยงเบนไปจากเดิม', 'คำตอบคือ การหักเหของแสง (Refraction)'],
      explanationTh: 'การหักเหของแสงเกิดเมื่อแสงเคลื่อนที่ผ่านตัวกลางต่างชนิดกัน ทำให้อัตราเร็วเปลี่ยนและมองเห็นวัตถุหักงอหรือตื้นกว่าจริง',
    },
    {
      promptTh: 'รุ้งกินน้ำหลังฝนตกเกิดจากแสงอาทิตย์ผ่านละอองน้ำในอากาศแล้วเกิดปรากฏการณ์ใด?',
      visualCueTh: 'แสงขาวกระจายออกเป็น 7 สี (ม่วง คราม น้ำเงิน เขียว เหลือง แสด แดง)',
      correct: 'การหักเห การสะท้อน และการกระจายแสงขาวเป็น 7 สี',
      wrongs: ['การนำความร้อนของหยดน้ำ', 'แรงดึงดูดแม่เหล็กโลก', 'การสั่นสะเทือนของคลื่นเสียง'],
      hints: ['ละอองน้ำทำหน้าที่คล้ายปริซึมธรรมชาติ', 'แยกแสงขาวออกเป็นแถบสีรุ้ง 7 สี', 'คำตอบคือ การหักเห การสะท้อน และการกระจายแสง'],
      explanationTh: 'แสงอาทิตย์หักเหและสะท้อนกลับภายในหยดน้ำแล้วกระจายออกเป็นสเปกตรัม 7 สี เกิดเป็นรุ้งกินน้ำ',
    },
    {
      promptTh: 'เสียง "สูง (แหลม)" หรือ "ต่ำ (ทุ้ม)" ขึ้นอยู่กับสมบัติใดของการสั่นสะเทือนของแหล่งกำเนิดเสียง?',
      visualCueTh: 'สั่นเร็ว (ความถี่สูง) = เสียงแหลม · สั่นช้า (ความถี่ต่ำ) = เสียงทุ้ม',
      correct: 'ความถี่ในการสั่นสะเทือน (Frequency)',
      wrongs: ['สีของวัตถุ', 'ระยะทางจากผู้ฟัง', 'ทิศทางของลม'],
      hints: ['ดีดสายกีตาร์เส้นเล็กจะสั่นเร็วมากและให้เสียงแหลม', 'จำนวนรอบการสั่นใน 1 วินาทีเรียกว่า ความถี่', 'คำตอบคือ ความถี่ในการสั่นสะเทือน'],
      explanationTh: 'ระดับเสียงสูง-ต่ำขึ้นอยู่กับความถี่ในการสั่นสะเทือน (หน่วยเป็นเฮิรตซ์ Hz) ส่วนความดัง-ค่อยขึ้นอยู่กับแอมพลิจูด',
    },
    {
      promptTh: 'เพราะเหตุใดนักบินอวกาศที่เดินอยู่นอกยานจึงไม่สามารถพูดคุยกันได้โดยตรงโดยไม่ใช้วิทยุสื่อสาร?',
      visualCueTh: 'เสียงเป็นคลื่นกลที่ต้องอาศัยตัวกลาง (ของแข็ง ของเหลว หรือแก๊ส) ในการเคลื่อนที่',
      correct: 'อวกาศเป็นสุญญากาศ ไม่มีตัวกลางให้คลื่นเสียงเดินทาง',
      wrongs: ['อวกาศหนาวเกินไปจนเสียงแข็งตัว', 'แสงอาทิตย์กลบเสียงทั้งหมด', 'หมวกอวกาศดูดเสียงออก'],
      hints: ['เสียงต่างจากแสงตรงที่เสียงเดินทางผ่านที่ว่างเปล่าไม่ได้', 'ในอวกาศไม่มีอากาศเป็นตัวกลางส่งต่อการสั่นสะเทือน', 'คำตอบคือ อวกาศเป็นสุญญากาศ ไม่มีตัวกลางให้เสียงเดินทาง'],
      explanationTh: 'เสียงต้องอาศัยตัวกลางในการเคลื่อนที่ เมื่ออยู่ในสุญญากาศจึงไม่มีอนุภาคส่งต่อคลื่นเสียง',
    },
    {
      promptTh: 'เมื่อนำขั้วแม่เหล็ก "ขั้วเหนือ (N)" เข้าใกล้ "ขั้วเหนือ (N)" ของแม่เหล็กอีกแท่งหนึ่ง จะเกิดแรงอย่างไร?',
      visualCueTh: 'ขั้วเหมือนกันผลักกัน (N-N, S-S) · ขั้วต่างกันดูดกัน (N-S)',
      correct: 'เกิดแรงผลักกัน',
      wrongs: ['เกิดแรงดูดเข้าหากัน', 'ไม่เกิดแรงใดๆ', 'แม่เหล็กจะละลาย'],
      hints: ['กฎแม่เหล็ก: ขั้วเหมือนกันจะผลักกัน ขั้วต่างกันจะดูดกัน', 'N กับ N เป็นขั้วชนิดเดียวกัน', 'คำตอบคือ เกิดแรงผลักกัน'],
      explanationTh: 'แม่เหล็กขั้วเหมือนกัน (N–N หรือ S–S) จะออกแรงผลักกัน ส่วนขั้วต่างกัน (N–S) จะดึงดูดกัน',
    },
    {
      promptTh: 'วัตถุชนิดใดจัดเป็น "วัตถุโปร่งแสง" (Translucent) ที่ยอมให้แสงผ่านได้บางส่วน มองเห็นภาพไม่ชัดเจน?',
      visualCueTh: 'โปร่งใส = กระจกใส · โปร่งแสง = กระจกฝ้า กระดาษไข · ทึบแสง = ไม้ เหล็ก',
      correct: 'กระจกฝ้า และ กระดาษไข',
      wrongs: ['กระจกใสและอากาศ', 'แผ่นไม้และแผ่นเหล็ก', 'อิฐมอญและกระเบื้อง'],
      hints: ['กระจกใสเห็นชัดแจ๋ว (โปร่งใส) แผ่นไม้แสงผ่านไม่ได้เลย (ทึบแสง)', 'วัสดุที่แสงผ่านได้บ้างแต่มองเห็นภาพมัวๆ คือวัตถุโปร่งแสง', 'คำตอบคือ กระจกฝ้า และ กระดาษไข'],
      explanationTh: 'กระจกฝ้าและกระดาษไขเป็นวัตถุโปร่งแสงที่ยอมให้แสงผ่านได้เพียงบางส่วน จึงมองเห็นด้านหลังไม่ชัดเจน',
    },
    {
      promptTh: 'แรงที่โลกดึงดูดวัตถุทุกชนิดให้ตกลงสู่พื้นดินเรียกว่าแรงใด และมีทิศทางอย่างไร?',
      visualCueTh: 'ทำให้วัตถุมีน้ำหนักและตกจากที่สูงลงสู่จุดศูนย์กลางโลกเสมอ',
      correct: 'แรงโน้มถ่วงของโลก มีทิศเข้าสู่จุดศูนย์กลางโลก',
      wrongs: ['แรงเสียดทาน มีทิศขนานกับพื้น', 'แรงพยุง มีทิศพุ่งขึ้นฟ้า', 'แรงไฟฟ้า มีทิศไปทางทิศเหนือ'],
      hints: ['เป็นแรงที่เซอร์ไอแซก นิวตันสังเกตจากลูกแอปเปิลตกจากต้น', 'ดึงดูดวัตถุลงสู่พื้นดินเสมอ', 'คำตอบคือ แรงโน้มถ่วงของโลก มีทิศเข้าสู่จุดศูนย์กลางโลก'],
      explanationTh: 'แรงโน้มถ่วงของโลกดึงดูดวัตถุทุกชนิดเข้าสู่จุดศูนย์กลางของโลก ทำให้วัตถุมีน้ำหนัก',
    },
    {
      promptTh: 'การต่อถ่านไฟฉาย 2 ก้อนแบบ "อนุกรม" (ขั้วบวกต่อขั้วลบเรียงกัน) มีผลต่อหลอดไฟอย่างไร?',
      visualCueTh: 'ต่ออนุกรม = แรงดันไฟฟ้าบวกเพิ่มขึ้น (1.5V + 1.5V = 3.0V)',
      correct: 'แรงดันไฟฟ้ารวมเพิ่มขึ้น ทำให้หลอดไฟสว่างมากขึ้น',
      wrongs: ['แรงดันไฟฟ้าลดลงครึ่งหนึ่ง', 'หลอดไฟจะไม่ติดเลย', 'ความสว่างลดลงจากเดิม'],
      hints: ['ถ่าน 1 ก้อน = 1.5 โวลต์ เมื่อต่ออนุกรม 2 ก้อนจะได้ 3.0 โวลต์', 'พลังงานไฟฟ้าที่จ่ายให้หลอดไฟมากขึ้น หลอดจึงสว่างขึ้น', 'คำตอบคือ แรงดันไฟฟ้ารวมเพิ่มขึ้น ทำให้หลอดไฟสว่างมากขึ้น'],
      explanationTh: 'การต่อเซลล์ไฟฟ้าแบบอนุกรมทำให้แรงดันไฟฟ้ารวมเท่ากับผลบวกของแต่ละก้อน หลอดไฟจึงสว่างมากขึ้น',
    },
    {
      promptTh: 'วัสดุชนิดใดต่อไปนี้เป็น "ฉนวนไฟฟ้า" ที่ใช้หุ้มสายไฟเพื่อความปลอดภัย?',
      visualCueTh: 'ไม่ยอมให้กระแสไฟฟ้าไหลผ่าน ป้องกันไฟดูด',
      correct: 'พลาสติก PVC และ ยาง',
      wrongs: ['ทองแดง', 'เหล็กกล้า', 'เงินบริสุทธิ์'],
      hints: ['ทองแดง เหล็ก และเงิน เป็นโลหะที่นำไฟฟ้า', 'เปลือกหุ้มสายไฟทำจากพลาสติกหรือยางที่ไม่นำไฟฟ้า', 'คำตอบคือ พลาสติก PVC และ ยาง'],
      explanationTh: 'พลาสติก PVC และยางเป็นฉนวนไฟฟ้า ไม่ยอมให้กระแสไฟฟ้าไหลผ่าน จึงใช้หุ้มสายไฟป้องกันไฟฟ้าดูด',
    },
    {
      promptTh: 'พลังงานไฟฟ้าในพัดลมตั้งโต๊ะถูกเปลี่ยนเป็นพลังงานรูปใดเป็นหลัก?',
      visualCueTh: 'มอเตอร์หมุนใบพัดให้เกิดการเคลื่อนที่ของอากาศ',
      correct: 'พลังงานกล (การหมุนของใบพัด)',
      wrongs: ['พลังงานแสงเป็นหลัก', 'พลังงานเคมีเป็นหลัก', 'พลังงานนิวเคลียร์'],
      hints: ['พัดลมไม่ได้ให้แสงสว่าง แต่ใบพัดหมุนเคลื่อนที่', 'พลังงานของการเคลื่อนที่และการหมุนเรียกว่า พลังงานกล', 'คำตอบคือ พลังงานกล'],
      explanationTh: 'มอเตอร์ในพัดลมเปลี่ยนพลังงานไฟฟ้าเป็นพลังงานกลทำให้ใบพัดหมุนพัดพาอากาศ',
    },
    {
      promptTh: 'หากต้องการให้เกิด "เงามืด" ชัดเจน ควรนำวัตถุชนิดใดมากั้นทางเดินของแสง?',
      visualCueTh: 'แสงเดินทางเป็นเส้นตรง เมื่อชนวัตถุทึบแสงจะผ่านไม่ได้เกิดเงาด้านหลัง',
      correct: 'วัตถุทึบแสง เช่น แผ่นไม้หรือกระดาษแข็ง',
      wrongs: ['แผ่นกระจกใส', 'น้ำบริสุทธิ์', 'อากาศบริสุทธิ์'],
      hints: ['เงามืดเกิดในบริเวณที่แสงส่องไปไม่ถึงเลย', 'ต้องใช้วัตถุที่แสงผ่านไม่ได้เด็ดขาด (วัตถุทึบแสง)', 'คำตอบคือ วัตถุทึบแสง เช่น แผ่นไม้หรือกระดาษแข็ง'],
      explanationTh: 'วัตถุทึบแสงกั้นทางเดินของแสงได้ทั้งหมด จึงเกิดเงามืดชัดเจนบนฉากด้านหลัง',
    },
  ],
  stage_5: [
    {
      promptTh: 'ปรากฏการณ์กลางวันและกลางคืนเกิดจากการเคลื่อนที่แบบใดของโลก?',
      visualCueTh: 'โลกหมุนรอบตัวเองครบ 1 รอบใช้เวลา 24 ชั่วโมง (ทิศตะวันตกไปตะวันออก)',
      correct: 'โลกหมุนรอบตัวเองครบ 1 รอบในเวลา 24 ชั่วโมง',
      wrongs: ['ดวงจันทร์โคจรรอบโลก', 'โลกโคจรรอบดวงอาทิตย์', 'ดวงอาทิตย์หมุนรอบโลก'],
      hints: ['เกิดขึ้นทุกวัน วันละ 1 รอบ (24 ชั่วโมง)', 'ด้านที่หันเข้าหาดวงอาทิตย์เป็นกลางวัน ด้านตรงข้ามเป็นกลางคืน', 'คำตอบคือ โลกหมุนรอบตัวเอง'],
      explanationTh: 'โลกหมุนรอบแกนตัวเองจากทิศตะวันตกไปตะวันออก 1 รอบใช้เวลาประมาณ 24 ชั่วโมง ทำให้เกิดกลางวันและกลางคืน',
    },
    {
      promptTh: 'เหตุใดเราจึงมองเห็นดวงอาทิตย์ขึ้นทางทิศตะวันออกและตกทางทิศตะวันตกทุกวัน?',
      visualCueTh: 'โลกหมุนทวนเข็มนาฬิกา (จากทิศตะวันตกไปทิศตะวันออก)',
      correct: 'เพราะโลกหมุนรอบตัวเองจากทิศตะวันตกไปยังทิศตะวันออก',
      wrongs: ['เพราะดวงอาทิตย์โคจรรอบโลก', 'เพราะโลกหมุนจากทิศเหนือไปทิศใต้', 'เพราะดวงจันทร์ดึงดวงอาทิตย์'],
      hints: ['เหมือนเรานั่งรถไฟวิ่งไปข้างหน้า แล้วเห็นต้นไม้ข้างทางเคลื่อนถอยหลัง', 'โลกหมุนจากตะวันตก → ตะวันออก จึงเห็นดวงอาทิตย์เคลื่อนสวนทางจากตะวันออก → ตะวันตก', 'คำตอบคือ โลกหมุนรอบตัวเองจากทิศตะวันตกไปยังทิศตะวันออก'],
      explanationTh: 'การที่โลกหมุนรอบตัวเองจากทิศตะวันตกไปตะวันออกทำให้ผู้สังเกตบนโลกเห็นดวงอาทิตย์และดาวขึ้นทางตะวันออกและตกทางตะวันตก',
    },
    {
      promptTh: 'ปรากฏการณ์ "สุริยุปราคา" (Solar Eclipse) เกิดขึ้นเมื่อดาวทั้ง 3 ดวงเรียงตัวในแนวเส้นตรงแบบใด?',
      visualCueTh: 'ดวงจันทร์มาบังแสงดวงอาทิตย์ ทำให้เงาดวงจันทร์ตกบนผิวโลก (วันแรม 15 ค่ำ)',
      correct: 'ดวงอาทิตย์ — ดวงจันทร์ — โลก',
      wrongs: ['ดวงอาทิตย์ — โลก — ดวงจันทร์', 'โลก — ดวงอาทิตย์ — ดวงจันทร์', 'ดวงจันทร์ — ดวงอาทิตย์ — โลก'],
      hints: ['สุริยุปราคา = ดวงอาทิตย์ถูกบังในเวลากลางวัน', 'ดาวที่มาอยู่ตรงกลางบังแสงอาทิตย์คือ "ดวงจันทร์"', 'เรียงเป็น: ดวงอาทิตย์ — ดวงจันทร์ — โลก'],
      explanationTh: 'สุริยุปราคาเกิดในวันเดือนดับ (แรม 15 ค่ำ) เมื่อดวงจันทร์โคจรมาอยู่ระหว่างดวงอาทิตย์กับโลก',
    },
    {
      promptTh: 'ปรากฏการณ์ "จันทรุปราคา" (Lunar Eclipse) เกิดขึ้นในคืนใด และดาวเรียงตัวกันอย่างไร?',
      visualCueTh: 'โลกมาอยู่ตรงกลาง ทำให้เงาของโลกไปบังดวงจันทร์เต็มดวง',
      correct: 'คืนวันเพ็ญ (ขึ้น 15 ค่ำ) · ดวงอาทิตย์ — โลก — ดวงจันทร์',
      wrongs: ['วันแรม 15 ค่ำ · ดวงอาทิตย์ — ดวงจันทร์ — โลก', 'คืนขึ้น 8 ค่ำ · โลก — ดวงอาทิตย์ — ดวงจันทร์', 'วันขึ้น 1 ค่ำ · ดวงจันทร์ — โลก — ดวงอาทิตย์'],
      hints: ['จันทรุปราคาเกิดในเวลากลางคืนที่ดวงจันทร์เต็มดวง', 'โลกมาบังแสงอาทิตย์ที่จะส่องไปโดนดวงจันทร์', 'คืนวันเพ็ญ ขึ้น 15 ค่ำ: ดวงอาทิตย์ — โลก — ดวงจันทร์'],
      explanationTh: 'จันทรุปราคาเกิดในคืนวันเพ็ญ (ขึ้น 15 ค่ำ) เมื่อโลกอยู่ระหว่างดวงอาทิตย์กับดวงจันทร์ ทำให้ดวงจันทร์เคลื่อนเข้าสู่เงาโลก',
    },
    {
      promptTh: 'หินชนิดใดเกิดจากการเย็นตัวและตกผลึกของหินหนืด (แมกมา/ลาวา) เช่น หินแกรนิต และหินบะซอลต์?',
      visualCueTh: 'หิน 3 ประเภท: อัคนี (แมกมาเย็นตัว) · ตะกอน (ทับถม) · แปร (ความร้อน+ความดัน)',
      correct: 'หินอัคนี (Igneous Rock)',
      wrongs: ['หินตะกอน', 'หินแปร', 'หินปูน'],
      hints: ['คำว่า "อัคนี" แปลว่า ไฟ เกี่ยวข้องกับภูเขาไฟและลาวา', 'หินแกรนิต หินบะซอลต์ หินพัมมิซ เกิดจากแมกมาเย็นตัว', 'คำตอบคือ หินอัคนี'],
      explanationTh: 'หินอัคนีเกิดจากการเย็นตัวและแข็งตัวของแมกมาใต้เปลือกโลกหรือลาวาบนผิวโลก',
    },
    {
      promptTh: 'หินประเภทใดที่มักพบ "ซากดึกดำบรรพ์" (ฟอสซิล) แทรกอยู่ในชั้นหินมากที่สุด?',
      visualCueTh: 'เกิดจากการทับถมของตะกอนดิน ทราย และซากสิ่งมีชีวิตเป็นชั้นๆ ยาวนาน',
      correct: 'หินตะกอน / หินชั้น (Sedimentary Rock)',
      wrongs: ['หินอัคนีแทรกซอน', 'หินอัคนีพุ', 'หินแปรจากลาวา'],
      hints: ['แมกมาร้อนจัดจะเผาซากสิ่งมีชีวิตหายหมด จึงไม่พบฟอสซิลในหินอัคนี', 'ตะกอนที่พัดพามาทับถมเป็นชั้นๆ จะเก็บรักษาโครงกระดูกหรือรอยพิมพ์ไว้ได้ดี', 'คำตอบคือ หินตะกอน / หินชั้น'],
      explanationTh: 'หินตะกอนเกิดจากการทับถมและอัดแน่นของตะกอนเป็นชั้นๆ จึงมักพบซากดึกดำบรรพ์อยู่ในหินตะกอน เช่น หินทราย หินปูน หินดินดาน',
    },
    {
      promptTh: 'หินอ่อน (แปรจากหินปูน) และหินชนวน (แปรจากหินดินดาน) จัดเป็นหินประเภทใด?',
      visualCueTh: 'เกิดจากหินเดิมได้รับความร้อนและความดันสูงใต้เปลือกโลกจนเปลี่ยนสภาพ',
      correct: 'หินแปร (Metamorphic Rock)',
      wrongs: ['หินอัคนี', 'หินตะกอน', 'หินภูเขาไฟ'],
      hints: ['ชื่อบอกตรงตัวว่าเกิดจากการ "แปรสภาพ" ของหินเดิม', 'ความร้อนและความดันสูงทำให้ผลึกหินเรียงตัวใหม่แข็งแรงขึ้น', 'คำตอบคือ หินแปร'],
      explanationTh: 'หินแปรเกิดจากหินเดิมได้รับความร้อนและความดันสูง เช่น หินปูนแปรเป็นหินอ่อน และหินทรายแปรเป็นหินควอร์ตไซต์',
    },
    {
      promptTh: 'ในเวลากลางวันบริเวณชายทะเล "ลมทะเล" จะพัดในทิศทางใด และเพราะเหตุใด?',
      visualCueTh: 'กลางวันพื้นดินร้อนเร็วกว่าน้ำทะเล → อากาศเหนือบกอุ่นลอยขึ้น อากาศเย็นจากทะเลพัดเข้าฝั่ง',
      correct: 'พัดจากทะเลเข้าสู่ฝั่ง เพราะพื้นดินร้อนเร็วกว่าพื้นน้ำ',
      wrongs: ['พัดจากฝั่งออกสู่ทะเล เพราะทะเลร้อนกว่าดิน', 'พัดขึ้นสู่ฟ้าเท่านั้น', 'ไม่เกิดลมในเวลากลางวัน'],
      hints: ['จำชื่อลมตามทิศที่ลมพัดมา: "ลมทะเล" พัดมาจากทะเลเข้าหาฝั่ง', 'กลางวันทรายบนฝั่งร้อนกว่าน้ำทะเล อากาศบนฝั่งจึงลอยตัวสูงขึ้น', 'คำตอบคือ พัดจากทะเลเข้าสู่ฝั่ง'],
      explanationTh: 'เวลากลางวันพื้นดินร้อนเร็วกว่าน้ำทะเล อากาศเหนือพื้นดินขยายตัวลอยสูงขึ้น อากาศเย็นจากทะเลจึงพัดเข้ามาแทนที่เรียกว่าลมทะเล',
    },
    {
      promptTh: 'ในเวลากลางคืนชาวประมงนิยมแล่นเรือออกทะเลโดยอาศัย "ลมบก" ซึ่งพัดในทิศทางใด?',
      visualCueTh: 'กลางคืนพื้นดินคายความร้อนเย็นเร็วกว่าน้ำทะเล → อากาศเย็นจากบกพัดออกสู่ทะเล',
      correct: 'พัดจากฝั่ง (บก) ออกสู่ทะเล',
      wrongs: ['พัดจากทะเลเข้าสู่ฝั่ง', 'พัดขนานกับชายหาด', 'พัดจากเมฆลงสู่พื้นดิน'],
      hints: ['ลมบก = ลมที่พัดมาจากบนบกในเวลากลางคืน', 'กลางคืนน้ำทะเลยังอุ่นกว่าพื้นดิน อากาศเหนือทะเลจึงลอยขึ้น', 'คำตอบคือ พัดจากฝั่ง (บก) ออกสู่ทะเล'],
      explanationTh: 'กลางคืนพื้นดินเย็นเร็วกว่าน้ำทะเล อากาศเย็นความกดอากาศสูงบนบกจึงพัดออกสู่ทะเลเรียกว่าลมบก',
    },
    {
      promptTh: 'ในประเทศไทย "ลมมรสุมตะวันตกเฉียงใต้" ที่พัดผ่านมหาสมุทรอินเดียในเดือน พ.ค.–ต.ค. ทำให้เกิดฤดูใด?',
      visualCueTh: 'พัดจากทะเลนำพาความชื้นและไอน้ำจำนวนมากเข้าสู่ประเทศไทย',
      correct: 'ฤดูฝน',
      wrongs: ['ฤดูหนาว', 'ฤดูร้อนจัดและแห้งแล้ง', 'ฤดูหิมะตก'],
      hints: ['ลมพัดผ่านมหาสมุทรจึงหอบความชื้นและเมฆฝนเข้ามาเต็มที่', 'ตรงกับช่วงกลางปีเดือนพฤษภาคมถึงตุลาคมของไทย', 'คำตอบคือ ฤดูฝน'],
      explanationTh: 'ลมมรสุมตะวันตกเฉียงใต้พัดพาความชื้นจากมหาสมุทรอินเดียเข้าสู่ไทย ทำให้เกิดฝนตกชุกเป็นฤดูฝน',
    },
    {
      promptTh: 'ดาวเคราะห์ดวงใดในระบบสุริยะที่มีขนาดใหญ่ที่สุด และจัดเป็นดาวเคราะห์แก๊สยักษ์?',
      visualCueTh: 'เรียงจากดวงอาทิตย์: พุธ ศุกร์ โลก อังคาร | พฤหัสบดี เสาร์ ยูเรนัส เนปจูน',
      correct: 'ดาวพฤหัสบดี (Jupiter)',
      wrongs: ['ดาวอังคาร', 'ดาวศุกร์', 'ดาวพุธ'],
      hints: ['อยู่ลำดับที่ 5 ถัดจากแถบดาวเคราะห์น้อย มีจุดแดงใหญ่', 'เป็นพี่ใหญ่สุดในระบบสุริยะของเรา', 'คำตอบคือ ดาวพฤหัสบดี'],
      explanationTh: 'ดาวพฤหัสบดีเป็นดาวเคราะห์ที่มีขนาดและมวลมากที่สุดในระบบสุริยะ',
    },
    {
      promptTh: 'ดาวเคราะห์ดวงใดได้รับฉายาว่า "ดาวเคราะห์สีแดง" เพราะพื้นผิวอุดมด้วยสนิมเหล็ก?',
      visualCueTh: 'อยู่ถัดจากโลกออกไปเป็นลำดับที่ 4 จากดวงอาทิตย์',
      correct: 'ดาวอังคาร (Mars)',
      wrongs: ['ดาวพุธ', 'ดาวเสาร์', 'ดาวเนปจูน'],
      hints: ['นักวิทยาศาสตร์ส่งหุ่นยนต์สำรวจไปวิ่งบนผิวดาวดวงนี้มากที่สุด', 'มีฝุ่นออกไซด์ของเหล็ก (สนิม) ปกคลุมทำให้เห็นเป็นสีแดงส้ม', 'คำตอบคือ ดาวอังคาร (Mars)'],
      explanationTh: 'ดาวอังคารมีแร่เหล็กออกไซด์จำนวนมากบนพื้นผิว ทำให้มองเห็นเป็นสีแดงจึงได้ชื่อว่าดาวเคราะห์สีแดง',
    },
    {
      promptTh: 'ในวัฏจักรน้ำ (Water Cycle) การเกิด "เมฆ" บนท้องฟ้าเกิดจากกระบวนการใด?',
      visualCueTh: 'ไอน้ำลอยขึ้นที่สูงอากาศเย็น → กลายเป็นละอองน้ำเล็กๆ เกาะกลุ่มกัน',
      correct: 'ไอน้ำควบแน่นเป็นละอองน้ำเล็กๆ จำนวนมากลอยรวมกัน',
      wrongs: ['น้ำทะเลแข็งตัวเป็นก้อนหิน', 'ดินระเหิดขึ้นไปบนฟ้า', 'ออกซิเจนรวมตัวกับฝุ่นทราย'],
      hints: ['น้ำระเหยเป็นไอน้ำก่อน แล้วลอยขึ้นสู่ชั้นบรรยากาศที่เย็นกว่า', 'เมื่อเย็นลง ไอน้ำจะเปลี่ยนกลับเป็นละอองน้ำเล็กๆ เรียกว่าการควบแน่น', 'คำตอบคือ ไอน้ำควบแน่นเป็นละอองน้ำเล็กๆ'],
      explanationTh: 'เมฆเกิดจากไอน้ำที่ลอยขึ้นไปกระทบความเย็นในระดับสูงแล้วควบแน่นเป็นละอองน้ำขนาดเล็กจำนวนมากเกาะกลุ่มกัน',
    },
    {
      promptTh: 'ฤดูกาลบนโลกเกิดขึ้นจากสาเหตุสำคัญข้อใด?',
      visualCueTh: 'แกนหมุนของโลกเอียง 23.5 องศา ขณะที่โลกโคจรรอบดวงอาทิตย์ใช้เวลา 1 ปี',
      correct: 'แกนโลกเอียง 23.5° ขณะโคจรรอบดวงอาทิตย์',
      wrongs: ['ดวงจันทร์บังแสงดวงอาทิตย์ทุกเดือน', 'โลกหมุนรอบตัวเองเร็วขึ้นในฤดูร้อน', 'ลมทะเลพัดเปลี่ยนทิศทุกวัน'],
      hints: ['หากแกนโลกตั้งตรง 90° ทุกพื้นที่จะได้แสงเท่าเดิมตลอดปี', 'ความเอียง 23.5° ทำให้ซีกโลกเหนือและใต้รับแสงอาทิตย์เข้มข้นสลับกันตลอดปี', 'คำตอบคือ แกนโลกเอียง 23.5° ขณะโคจรรอบดวงอาทิตย์'],
      explanationTh: 'ฤดูกาลเกิดจากแกนของโลกเอียง 23.5 องศาและโคจรรอบดวงอาทิตย์ ทำให้แต่ละซีกโลกได้รับพลังงานแสงอาทิตย์ต่างกันในแต่ละช่วงปี',
    },
    {
      promptTh: 'หากนักเรียนยืนกลางสนามเวลา 08:00 น. (ตอนเช้า) เงาของนักเรียนจะทอดยาวไปทางทิศใด?',
      visualCueTh: 'เงาจะอยู่ฝั่งตรงข้ามกับแหล่งกำเนิดแสงเสมอ! เช้า: ดวงอาทิตย์อยู่ทิศตะวันออก',
      correct: 'ทิศตะวันตก',
      wrongs: ['ทิศตะวันออก', 'ทิศเหนือพอดี', 'ไม่มีเงาเลย'],
      hints: ['ตอนเช้า 08:00 น. ดวงอาทิตย์เพิ่งขึ้นทางทิศตะวันออก', 'เงาจะทอดไปด้านตรงข้ามกับดวงอาทิตย์', 'ตรงข้ามทิศตะวันออกคือ ทิศตะวันตก'],
      explanationTh: 'เวลาเช้าดวงอาทิตย์อยู่ทางทิศตะวันออก เงาของวัตถุจึงทอดยาวไปทางทิศตะวันตก',
    },
  ],
};

function generateScienceParametricQuestion(
  stageId: ScienceQuestStageId,
  index: number,
  rng: () => number
): ScienceQuestQuestion {
  const id = `sf_${stageId}_p_${index}`;

  if (stageId === 'stage_1') {
    const animals = [
      { name: 'ปลานิล', group: 'กลุ่มปลา (หายใจด้วยเหงือก เลือดเย็น)', wrong1: 'กลุ่มสัตว์ปีก', wrong2: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม', wrong3: 'กลุ่มสัตว์ไม่มีกระดูกสันหลัง' },
      { name: 'ค้างคาว', group: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม (ออกลูกเป็นตัว มีขนเป็นเส้น)', wrong1: 'กลุ่มสัตว์ปีก', wrong2: 'กลุ่มสัตว์เลื้อยคลาน', wrong3: 'กลุ่มแมลง' },
      { name: 'นกกระจอกเทศ', group: 'กลุ่มสัตว์ปีก (มีขนเป็นแผง เลือดอุ่น ออกลูกเป็นไข่)', wrong1: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม', wrong2: 'กลุ่มสัตว์เลื้อยคลาน', wrong3: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก' },
      { name: 'เต่าตนุ', group: 'กลุ่มสัตว์เลื้อยคลาน (หายใจด้วยปอด ผิวมีเกล็ด/กระดอง)', wrong1: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก', wrong2: 'กลุ่มปลา', wrong3: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม' },
      { name: 'อึ่งอ่าง', group: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก (ผิวหนังชุ่มชื้นไม่มีเกล็ด)', wrong1: 'กลุ่มสัตว์เลื้อยคลาน', wrong2: 'กลุ่มปลา', wrong3: 'กลุ่มสัตว์ปีก' },
      { name: 'พะยูน', group: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม (หายใจด้วยปอด เลี้ยงลูกด้วยนม)', wrong1: 'กลุ่มปลากระดูกแข็ง', wrong2: 'กลุ่มสัตว์เลื้อยคลาน', wrong3: 'กลุ่มสัตว์ไม่มีกระดูกสันหลัง' },
      { name: 'ปลาดาว', group: 'สัตว์ไม่มีกระดูกสันหลัง (ผิวหนังมีหนาม)', wrong1: 'กลุ่มปลา', wrong2: 'กลุ่มสัตว์เลื้อยคลาน', wrong3: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก' },
      { name: 'แมงมุม', group: 'สัตว์ไม่มีกระดูกสันหลัง (สัตว์ขาปล้อง 8 ขา)', wrong1: 'กลุ่มสัตว์เลื้อยคลาน', wrong2: 'กลุ่มสัตว์ปีก', wrong3: 'กลุ่มแมลง 6 ขา' },
      { name: 'ไส้เดือนดิน', group: 'สัตว์ไม่มีกระดูกสันหลัง (ลำตัวเป็นปล้อง)', wrong1: 'กลุ่มสัตว์เลื้อยคลาน', wrong2: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก', wrong3: 'กลุ่มปลากระดูกอ่อน' },
      { name: 'จระเข้น้ำจืด', group: 'กลุ่มสัตว์เลื้อยคลาน (ผิวมีเกล็ดแข็ง เลือดเย็น)', wrong1: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก', wrong2: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม', wrong3: 'กลุ่มปลา' },
      { name: 'เป็ดเทศ', group: 'กลุ่มสัตว์ปีก (เลือดอุ่น มีขนเป็นแผง)', wrong1: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก', wrong2: 'กลุ่มสัตว์เลื้อยคลาน', wrong3: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม' },
      { name: 'ปลากระเบน', group: 'กลุ่มปลา (ปลากระดูกอ่อน หายใจด้วยเหงือก)', wrong1: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม', wrong2: 'กลุ่มสัตว์ไม่มีกระดูกสันหลัง', wrong3: 'กลุ่มสัตว์เลื้อยคลาน' },
      { name: 'กุ้งก้ามกราม', group: 'สัตว์ไม่มีกระดูกสันหลัง (สัตว์ขาปล้องมีเปลือกแข็ง)', wrong1: 'กลุ่มปลา', wrong2: 'กลุ่มสัตว์เลื้อยคลาน', wrong3: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก' },
      { name: 'แมงกะพรุน', group: 'สัตว์ไม่มีกระดูกสันหลัง (ลำตัวกลวงมีเข็มพิษ)', wrong1: 'กลุ่มปลากระดูกอ่อน', wrong2: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก', wrong3: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม' },
      { name: 'งูเห่า', group: 'กลุ่มสัตว์เลื้อยคลาน (มีกระดูกสันหลัง ผิวมีเกล็ด)', wrong1: 'สัตว์ไม่มีกระดูกสันหลัง', wrong2: 'กลุ่มสัตว์สะเทินน้ำสะเทินบก', wrong3: 'กลุ่มปลา' },
      { name: 'ม้าน้ำ', group: 'กลุ่มปลา (มีกระดูกสันหลัง หายใจด้วยเหงือก)', wrong1: 'สัตว์ไม่มีกระดูกสันหลัง', wrong2: 'กลุ่มสัตว์เลี้ยงลูกด้วยนม', wrong3: 'กลุ่มสัตว์เลื้อยคลาน' },
    ];
    const item = animals[index % animals.length]!;
    const { choices, correctIndex } = buildUniqueChoices(rng, item.group, [
      item.wrong1,
      item.wrong2,
      item.wrong3,
    ]);
    return {
      id,
      promptTh: `ในการจำแนกสัตว์ตามเกณฑ์วิทยาศาสตร์ "${item.name}" จัดอยู่ในกลุ่มใด?`,
      visualCueTh: 'สังเกต 3 เกณฑ์หลัก: มีกระดูกสันหลังหรือไม่ · วิธีหายใจ · ลักษณะผิวหนัง/การออกลูก',
      choices,
      correctIndex,
      hints: [
        `ลองนึกถึงลักษณะร่างกายและการหายใจของ ${item.name}`,
        `ระวังชื่อที่ทำให้เข้าใจผิด เช่น ปลาดาวไม่ใช่ปลา ค้างคาวไม่ใช่นก ม้าน้ำคือปลา`,
        `${item.name} จัดอยู่ใน${item.group}`,
      ],
      explanationTh: `${item.name} จัดอยู่ใน${item.group}`,
    };
  }

  if (stageId === 'stage_2') {
    const chains = [
      { producer: 'ต้นข้าว', c1: 'หนูนา', c2: 'งูสิง', c3: 'เหยี่ยวแดง' },
      { producer: 'สาหร่ายหางกระรอก', c1: 'ลูกปลาเล็ก', c2: 'ปลาช่อน', c3: 'นกกระยาง' },
      { producer: 'ใบคะน้า', c1: 'หนอนผีเสื้อ', c2: 'นกกางเขน', c3: 'แมวป่า' },
      { producer: 'หญ้าอ่อน', c1: 'กระต่ายป่า', c2: 'สุนัขจิ้งจอก', c3: 'เสือโคร่ง' },
      { producer: 'แพลงก์ตอนพืช', c1: 'กุ้งฝอย', c2: 'ปลากะพง', c3: 'ฉลาม' },
      { producer: 'ต้นข้าวโพด', c1: 'ตั๊กแตน', c2: 'กิ้งก่า', c3: 'นกฮูก' },
      { producer: 'ใบมะม่วง', c1: 'เพลี้ยอ่อน', c2: 'เต่าทอง', c3: 'จิ้งจก' },
      { producer: 'ผักบุ้ง', c1: 'หอยเชอรี่', c2: 'เป็ดไล่ทุ่ง', c3: 'งูเหลือม' },
      { producer: 'หญ้าทะเล', c1: 'เต่าทะเล', c2: 'ปลาฉลามเสือ', c3: 'วาฬเพชฌฆาต' },
      { producer: 'ต้นอ้อย', c1: 'ด้วงกวาง', c2: 'กบนา', c3: 'งูเห่า' },
      { producer: 'สาหร่ายทะเล', c1: 'เม่นทะเล', c2: 'นากทะเล', c3: 'ฉลามขาว' },
      { producer: 'เมล็ดทานตะวัน', c1: 'กระรอก', c2: 'งูเขียว', c3: 'นกอินทรี' },
      { producer: 'ใบไผ่', c1: 'หนอนไม้ไผ่', c2: 'นกหัวขวาน', c3: 'เหยี่ยว' },
      { producer: 'ดอกชบา', c1: 'ผีเสื้อ', c2: 'แมงปอ', c3: 'คางคก' },
      { producer: 'หญ้าคา', c1: 'กวางป่า', c2: 'หมาใน', c3: 'เสือดาว' },
      { producer: 'บัวสาย', c1: 'แมลงปอตัวอ่อน', c2: 'ปลาดุก', c3: 'นกกระสา' },
    ];
    const ch = chains[index % chains.length]!;
    const askRole = index % 3;
    if (askRole === 0) {
      const { choices, correctIndex } = buildUniqueChoices(rng, ch.c1, [ch.producer, ch.c2, ch.c3]);
      return {
        id,
        promptTh: `จากห่วงโซ่อาหาร: ${ch.producer} → ${ch.c1} → ${ch.c2} → ${ch.c3} สิ่งมีชีวิตใดเป็น "ผู้บริโภคลำดับที่ 1 (สัตว์กินพืช)"?`,
        visualCueTh: 'หัวลูกศรชี้ไปทาง "ผู้กิน" เสมอ! ผู้ผลิต → ผู้บริโภคลำดับที่ 1 → ลำดับที่ 2',
        choices,
        correctIndex,
        hints: [
          `ผู้ผลิตคือ ${ch.producer} (สร้างอาหารเองได้)`,
          'ผู้บริโภคลำดับที่ 1 คือสิ่งมีชีวิตตัวแรกที่กินผู้ผลิตโดยตรง',
          `ผู้ที่กิน ${ch.producer} คือ ${ch.c1}`,
        ],
        explanationTh: `${ch.c1} กินผู้ผลิต (${ch.producer}) โดยตรง จึงเป็นผู้บริโภคลำดับที่ 1`,
      };
    }
    if (askRole === 1) {
      const { choices, correctIndex } = buildUniqueChoices(rng, ch.c3, [ch.producer, ch.c1, ch.c2]);
      return {
        id,
        promptTh: `จากห่วงโซ่อาหาร: ${ch.producer} → ${ch.c1} → ${ch.c2} → ${ch.c3} สิ่งมีชีวิตใดได้รับ "พลังงานถ่ายทอดน้อยที่สุด"?`,
        visualCueTh: 'พลังงานลดลงทีละ 90% ในทุกขั้น → ผู้บริโภคลำดับสุดท้ายได้พลังงานน้อยที่สุด',
        choices,
        correctIndex,
        hints: [
          'ผู้ผลิตเริ่มต้นมีพลังงานมากที่สุด',
          'ยิ่งอยู่ปลายห่วงโซ่อาหาร พลังงานที่เหลือถ่ายทอดมาจะยิ่งน้อยลง',
          `ปลายสุดของห่วงโซ่นี้คือ ${ch.c3}`,
        ],
        explanationTh: `${ch.c3} เป็นผู้บริโภคลำดับสุดท้าย จึงได้รับพลังงานที่ถ่ายทอดมาเหลือน้อยที่สุด`,
      };
    }
    const { choices, correctIndex } = buildUniqueChoices(rng, `${ch.c1} เพิ่มขึ้น และ ${ch.c3} ลดลง`, [
      `${ch.c1} ลดลง และ ${ch.c3} เพิ่มขึ้น`,
      `${ch.producer} เพิ่มขึ้นทันที`,
      'ทุกชนิดไม่เปลี่ยนแปลง',
    ]);
    return {
      id,
      promptTh: `จากห่วงโซ่อาหาร: ${ch.producer} → ${ch.c1} → ${ch.c2} → ${ch.c3} หาก "${ch.c2}" ลดจำนวนลงอย่างมาก จะเกิดผลระยะแรกอย่างไร?`,
      visualCueTh: `ดูตัวก่อนหน้า (${ch.c1}) ที่ไม่มีผู้ล่า และตัวถัดไป (${ch.c3}) ที่ขาดอาหาร`,
      choices,
      correctIndex,
      hints: [
        `${ch.c2} เป็นผู้ล่าของ ${ch.c1} → เมื่อผู้ล่าลดลง เหยื่อจะเพิ่มขึ้น`,
        `${ch.c3} กิน ${ch.c2} เป็นอาหาร → เมื่ออาหารลดลง ${ch.c3} จะลดลง`,
        `คำตอบคือ ${ch.c1} เพิ่มขึ้น และ ${ch.c3} ลดลง`,
      ],
      explanationTh: `เมื่อ ${ch.c2} ลดลง ${ch.c1} จะมีโอกาสรอดมากขึ้นจึงเพิ่มขึ้น ส่วน ${ch.c3} ขาดอาหารจึงลดลง`,
    };
  }

  if (stageId === 'stage_3') {
    // Parametric Density D = m / V & sink/float experiments!
    const vol = pickOne(rng, [10, 20, 25, 40, 50, 100]);
    const densityChoices = [0.4, 0.5, 0.6, 0.8, 1.2, 1.5, 2.0, 2.5, 3.0];
    const d = densityChoices[index % densityChoices.length]!;
    const mass = Math.round(d * vol);
    const floats = d < 1.0;
    const askBehavior = index % 2 === 1;
    if (askBehavior) {
      const correct = floats
        ? `ลอยน้ำ (ความหนาแน่น ${d} g/cm³ น้อยกว่าน้ำ 1.0 g/cm³)`
        : `จมน้ำ (ความหนาแน่น ${d} g/cm³ มากกว่าน้ำ 1.0 g/cm³)`;
      const { choices, correctIndex } = buildUniqueChoices(rng, correct, [
        floats
          ? `จมน้ำ (ความหนาแน่น ${d} g/cm³ มากกว่าน้ำ)`
          : `ลอยน้ำ (ความหนาแน่น ${d} g/cm³ น้อยกว่าน้ำ)`,
        `ละลายหายไปในน้ำทันที`,
        `ไม่สามารถหาความหนาแน่นได้`,
      ]);
      return {
        id,
        promptTh: `ก้อนวัตถุมวล ${mass} กรัม มีปริมาตร ${vol} ลูกบาศก์เซนติเมตร เมื่อหย่อนลงในน้ำบริสุทธิ์ (ความหนาแน่น 1.0 g/cm³) วัตถุนี้จะลอยหรือจม?`,
        visualCueTh: `สูตรความหนาแน่น: D = มวล (m) ÷ ปริมาตร (V) · ถ้าน้อยกว่า 1.0 จะลอย ถ้ามากกว่า 1.0 จะจม`,
        choices,
        correctIndex,
        hints: [
          `คำนวณความหนาแน่นของวัตถุก่อนด้วยสูตร D = m ÷ V`,
          `D = ${mass} ÷ ${vol} = ${d} g/cm³`,
          `เทียบกับน้ำ (1.0 g/cm³): ${d} ${floats ? '< 1.0 จึงลอยน้ำ' : '> 1.0 จึงจมน้ำ'}`,
        ],
        explanationTh: `D = ${mass}/${vol} = ${d} g/cm³ ซึ่ง${floats ? 'น้อยกว่าน้ำจึงลอยน้ำ' : 'มากกว่าน้ำจึงจมน้ำ'}`,
      };
    }
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      d,
      [Number((d + 0.5).toFixed(2)), Number((d * 2).toFixed(2)), Number(Math.max(0.1, d - 0.3).toFixed(2))],
      ' g/cm³'
    );
    return {
      id,
      promptTh: `วัตถุชนิดหนึ่งมีมวล ${mass} กรัม และปริมาตร ${vol} ลูกบาศก์เซนติเมตร วัตถุนี้มีความหนาแน่นกี่ g/cm³?`,
      visualCueTh: `D = m ÷ V (มวลหารด้วยปริมาตร)`,
      choices,
      correctIndex,
      hints: [
        'ใช้สูตรความหนาแน่น D = มวล ÷ ปริมาตร',
        `แทนค่า: D = ${mass} ÷ ${vol}`,
        `${mass} ÷ ${vol} = ${d} g/cm³`,
      ],
      explanationTh: `ความหนาแน่น D = m ÷ V = ${mass} ÷ ${vol} = ${d} g/cm³`,
    };
  }

  if (stageId === 'stage_4') {
    // Parametric Net Force (same direction vs opposite direction) & Series Voltage!
    const mode = index % 3;
    if (mode === 0) {
      const f1 = randInt(rng, 5, 35);
      const f2 = randInt(rng, 4, 28);
      const ans = f1 + f2;
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        ans,
        [Math.abs(f1 - f2), ans + 5, Math.max(1, ans - 4)],
        ' นิวตัน'
      );
      return {
        id,
        promptTh: `นักเรียน 2 คนช่วยกันผลักกล่องไปทางขวาพร้อมกัน คนแรกออกแรง ${f1} นิวตัน คนที่สองออกแรง ${f2} นิวตัน แรงลัพธ์ที่กระทำต่อกล่องมีขนาดกี่นิวตัน?`,
        visualCueTh: 'แรงมีทิศทางเดียวกัน → นำขนาดแรงมา "บวกกัน" (Fลัพธ์ = F1 + F2)',
        choices,
        correctIndex,
        hints: [
          'สังเกตทิศทาง: ทั้งสองคนผลักไปทางขวาเหมือนกัน',
          `แรงทิศเดียวกันนำมาบวกกัน: ${f1} + ${f2}`,
          `${f1} + ${f2} = ${ans} นิวตัน ไปทางขวา`,
        ],
        explanationTh: `แรงทั้งสองมีทิศทางเดียวกันจึงนำมาบวกกัน: ${f1} + ${f2} = ${ans} นิวตัน`,
      };
    }
    if (mode === 1) {
      const f1 = randInt(rng, 22, 60);
      const f2 = randInt(rng, 6, f1 - 4);
      const ans = f1 - f2;
      const { choices, correctIndex } = buildUniqueNumericChoices(
        rng,
        ans,
        [f1 + f2, ans + 6, Math.max(1, ans - 3)],
        ' นิวตัน'
      );
      return {
        id,
        promptTh: `ชักเย่อทีม A ดึงไปทางซ้ายด้วยแรง ${f1} นิวตัน ทีม B ดึงไปทางขวาด้วยแรง ${f2} นิวตัน แรงลัพธ์มีขนาดกี่นิวตัน?`,
        visualCueTh: 'แรงมีทิศตรงข้ามกัน → นำแรงมากลบแรงน้อย (Fลัพธ์ = Fมาก − Fน้อย)',
        choices,
        correctIndex,
        hints: [
          'ทีม A ดึงซ้าย ทีม B ดึงขวา (ทิศตรงข้ามกัน → หักล้างกัน)',
          `นำแรงมากลบแรงน้อย: ${f1} − ${f2}`,
          `${f1} − ${f2} = ${ans} นิวตัน (เคลื่อนที่ไปทางทีม A)`,
        ],
        explanationTh: `แรงทิศตรงข้ามกันนำมาลบกัน: ${f1} − ${f2} = ${ans} นิวตัน ไปทางซ้าย`,
      };
    }
    const cells = randInt(rng, 2, 6);
    const totalV = Number((cells * 1.5).toFixed(1));
    const { choices, correctIndex } = buildUniqueNumericChoices(
      rng,
      totalV,
      [1.5, Number((totalV + 1.5).toFixed(1)), Number((totalV - 1.5).toFixed(1))],
      ' โวลต์'
    );
    return {
      id,
      promptTh: `หากนำถ่านไฟฉายขนาดก้อนละ 1.5 โวลต์ จำนวน ${cells} ก้อน มาต่อเรียงแบบ "อนุกรม" จะได้แรงดันไฟฟ้ารวมกี่โวลต์?`,
      visualCueTh: 'ต่ออนุกรม = แรงดันไฟฟ้าบวกกันทุกก้อน (จำนวนก้อน × 1.5 โวลต์)',
      choices,
      correctIndex,
      hints: [
        'การต่อเซลล์ไฟฟ้าแบบอนุกรมทำให้แรงดันไฟฟ้ารวมเพิ่มขึ้น',
        `นำจำนวนก้อนคูณ 1.5 โวลต์: ${cells} × 1.5`,
        `${cells} × 1.5 = ${totalV} โวลต์`,
      ],
      explanationTh: `ต่ออนุกรม ${cells} ก้อน ได้แรงดันรวม ${cells} × 1.5 = ${totalV} โวลต์`,
    };
  }

  // stage_5: Moon phases, shadows, planets parametric scenarios
  const astroItems = [
    {
      promptTh: 'คืนวันขึ้น 15 ค่ำ (วันเพ็ญ) เรามองเห็นดวงจันทร์บนท้องฟ้ามีลักษณะอย่างไร?',
      cue: 'ขึ้น 15 ค่ำ = ดวงจันทร์หันด้านสว่างเต็มดวงเข้าหาโลกพอดี',
      correct: 'สว่างเต็มดวงกลมโต',
      wrongs: ['มืดสนิททั้งดวง', 'สว่างเพียงครึ่งดวงซ้าย', 'เห็นเป็นเสี้ยวบางมาก'],
      hints: ['นึกถึงคืนวันลอยกระทง (ขึ้น 15 ค่ำ เดือน 12)', 'ดวงจันทร์จะกลมโตสว่างเต็มดวง', 'คำตอบคือ สว่างเต็มดวงกลมโต'],
      exp: 'คืนขึ้น 15 ค่ำ (วันเพ็ญ) เราเห็นด้านสว่างของดวงจันทร์เต็ม 100%',
    },
    {
      promptTh: 'คืนวันแรม 15 ค่ำ (วันเดือนดับ) เรามองเห็นดวงจันทร์มีลักษณะอย่างไร?',
      cue: 'แรม 15 ค่ำ = ดวงจันทร์หันด้านมืดทั้งหมดเข้าหาโลก',
      correct: 'มืดสนิท มองไม่เห็นด้านสว่างของดวงจันทร์',
      wrongs: ['สว่างเต็มดวง', 'สว่างครึ่งดวงขวา', 'สว่างค่อนดวง'],
      hints: ['เป็นคืนที่มืดที่สุดในรอบเดือนทางจันทรคติ', 'ดวงจันทร์อยู่ระหว่างโลกกับดวงอาทิตย์จึงหันด้านมืดมาทางโลก', 'คำตอบคือ มืดสนิท'],
      exp: 'คืนแรม 15 ค่ำ ดวงจันทร์หันด้านมืดเข้าหาโลกทั้งหมดจึงมองไม่เห็นด้านสว่าง',
    },
    {
      promptTh: 'คืนวันขึ้น 8 ค่ำ เรามองเห็นด้านสว่างของดวงจันทร์เป็นสัดส่วนเท่าไร?',
      cue: 'ขึ้น 1 ค่ำ → ขึ้น 8 ค่ำ (ครึ่งดวง) → ขึ้น 15 ค่ำ (เต็มดวง)',
      correct: 'สว่างครึ่งดวง',
      wrongs: ['สว่างเต็มดวง', 'มืดสนิททั้งดวง', 'เห็นเป็นวงแหวน'],
      hints: ['8 ค่ำอยู่กึ่งกลางระหว่างเดือนดับกับวันเพ็ญ', 'จึงเห็นด้านสว่างพอดีครึ่งหนึ่งของดวงจันทร์', 'คำตอบคือ สว่างครึ่งดวง'],
      exp: 'คืนขึ้น 8 ค่ำและแรม 8 ค่ำ จะมองเห็นดวงจันทร์สว่างพอดีครึ่งดวง',
    },
    {
      promptTh: 'หากเวลา 16:00 น. (ตอนบ่ายแก่ๆ) ดวงอาทิตย์คล้อยไปทางทิศตะวันตก เงาของเสาธงจะทอดไปทางทิศใด?',
      cue: 'เงาอยู่ฝั่งตรงข้ามกับดวงอาทิตย์เสมอ',
      correct: 'ทิศตะวันออก',
      wrongs: ['ทิศตะวันตก', 'ทิศใต้', 'เงาหดหายหมด'],
      hints: ['ตอนบ่ายดวงอาทิตย์อยู่ทางทิศตะวันตก', 'เงาจะทอดไปทิศตรงข้ามคือทิศตะวันออก', 'คำตอบคือ ทิศตะวันออก'],
      exp: 'เวลาบ่ายดวงอาทิตย์อยู่ทางทิศตะวันตก เงาจึงทอดยาวไปทางทิศตะวันออก',
    },
    {
      promptTh: 'ดินชนิดใดที่เนื้อดินหยาบ เม็ดดินใหญ่ ระบายน้ำได้ดีมาก แต่ไม่อุ้มน้ำ เหมาะปลูกมันสำปะหลังหรือกระบองเพชร?',
      cue: 'ดิน 3 ชนิด: ดินเหนียว (อุ้มน้ำดี) · ดินร่วน (เหมาะปลูกพืชทั่วไป) · ดินทราย (ระบายน้ำเร็ว)',
      correct: 'ดินทราย',
      wrongs: ['ดินเหนียว', 'ดินร่วนซุย', 'ดินเลน'],
      hints: ['เม็ดดินมีขนาดใหญ่และมีช่องว่างระหว่างเม็ดดินมาก', 'เมื่อรดน้ำ น้ำจะซึมผ่านลงไปอย่างรวดเร็ว', 'คำตอบคือ ดินทราย'],
      exp: 'ดินทรายมีเม็ดดินหยาบ ช่องว่างอากาศมาก ระบายน้ำเร็วแต่กักเก็บน้ำและธาตุอาหารได้น้อย',
    },
    {
      promptTh: 'ดินชนิดใดที่เม็ดดินละเอียดมาก จับตัวเป็นก้อนเหนียวเมื่อเปียกน้ำ และอุ้มน้ำได้ดีที่สุด เหมาะทำนาข้าวและปั้นเครื่องปั้นดินเผา?',
      cue: 'เม็ดดินเล็กมาก ช่องว่างระหว่างเม็ดดินน้อย ทำให้น้ำขังได้ดี',
      correct: 'ดินเหนียว',
      wrongs: ['ดินทราย', 'ดินกรวด', 'ดินหินผุ'],
      hints: ['ใช้ปั้นโอ่ง หม้อ หรือทำนาข้าวที่ต้องขังน้ำ', 'เนื้อดินละเอียดและเหนียวติดมือเมื่อเปียก', 'คำตอบคือ ดินเหนียว'],
      exp: 'ดินเหนียวมีอนุภาคละเอียดมาก อุ้มน้ำได้ดีเยี่ยมจึงเหมาะกับการทำนาข้าวและงานปั้น',
    },
    {
      promptTh: 'ดาวเคราะห์ดวงใดที่มี "วงแหวนน้ำแข็งและฝุ่น" ขนาดใหญ่สวยงามโดดเด่นที่สุดในระบบสุริยะ?',
      cue: 'เป็นดาวเคราะห์ลำดับที่ 6 จากดวงอาทิตย์',
      correct: 'ดาวเสาร์ (Saturn)',
      wrongs: ['ดาวพุธ', 'ดาวศุกร์', 'ดาวอังคาร'],
      hints: ['อยู่ถัดจากดาวพฤหัสบดีออกไป', 'มีวงแหวนกว้างชัดเจนที่มองเห็นได้ผ่านกล้องโทรทรรศน์', 'คำตอบคือ ดาวเสาร์ (Saturn)'],
      exp: 'ดาวเสาร์มีระบบวงแหวนที่ใหญ่ สว่าง และเด่นชัดที่สุดในระบบสุริยะ',
    },
    {
      promptTh: 'ดาวเคราะห์ดวงใดที่อยู่ใกล้ดวงอาทิตย์ที่สุด และโคจรรอบดวงอาทิตย์เร็วที่สุด?',
      cue: 'เรียงจากดวงอาทิตย์: 1.พุธ 2.ศุกร์ 3.โลก 4.อังคาร',
      correct: 'ดาวพุธ (Mercury)',
      wrongs: ['ดาวศุกร์', 'ดาวอังคาร', 'ดาวเนปจูน'],
      hints: ['อยู่ลำดับที่ 1 ใกล้ดวงอาทิตย์มากที่สุด', 'ใช้เวลาโคจรรอบดวงอาทิตย์เพียงประมาณ 88 วันโลก', 'คำตอบคือ ดาวพุธ (Mercury)'],
      exp: 'ดาวพุธอยู่ใกล้ดวงอาทิตย์มากที่สุดและโคจรรอบดวงอาทิตย์เร็วที่สุดในระบบสุริยะ',
    },
    {
      promptTh: 'ดาวเคราะห์ดวงใดที่สว่างที่สุดบนท้องฟ้า (รองจากดวงจันทร์) และร้อนจัดที่สุดเนื่องจากปรากฏการณ์เรือนกระจก?',
      cue: 'คนไทยเรียกว่า ดาวประจำเมือง (หัวค่ำ) หรือ ดาวประกายพรึก (เช้ามืด)',
      correct: 'ดาวศุกร์ (Venus)',
      wrongs: ['ดาวพุธ', 'ดาวอังคาร', 'ดาวยูเรนัส'],
      hints: ['อยู่ลำดับที่ 2 ถัดจากดาวพุธและมีขนาดใกล้เคียงโลก', 'ชั้นบรรยากาศเต็มไปด้วยแก๊ส CO2 หนาแน่นกักเก็บความร้อนสูงมาก', 'คำตอบคือ ดาวศุกร์ (Venus)'],
      exp: 'ดาวศุกร์มีชั้นบรรยากาศคาร์บอนไดออกไซด์หนาแน่นทำให้เกิดภาวะเรือนกระจกรุนแรงและสะท้อนแสงอาทิตย์ได้สว่างมาก',
    },
    {
      promptTh: 'หินชนิดใดที่มีรูพรุนจำนวนมาก น้ำหนักเบาจนสามารถ "ลอยน้ำได้" และเกิดจากลาวาที่เย็นตัวเร็วพร้อมฟองแก๊ส?',
      cue: 'ใช้ทำหินขัดตัวหรือผสมดินปลูกต้นไม้ (หินภูเขาไฟ)',
      correct: 'หินพัมมิซ (Pumice)',
      wrongs: ['หินแกรนิต', 'หินอ่อน', 'หินบะซอลต์'],
      hints: ['เป็นหินอัคนีพุที่มีฟองอากาศเล็กๆ แทรกอยู่ทั่วก้อน', 'ความหนาแน่นน้อยกว่าน้ำจึงลอยน้ำได้', 'คำตอบคือ หินพัมมิซ (Pumice)'],
      exp: 'หินพัมมิซเกิดจากลาวาที่มีแก๊สมากเย็นตัวอย่างรวดเร็ว ทำให้เกิดรูพรุนจำนวนมากจนลอยน้ำได้',
    },
    {
      promptTh: 'ข้อใดคือความแตกต่างที่ถูกต้องระหว่าง "ดาวฤกษ์" กับ "ดาวเคราะห์"?',
      cue: 'ดวงอาทิตย์ = ดาวฤกษ์ · โลก/อังคาร/เสาร์ = ดาวเคราะห์',
      correct: 'ดาวฤกษ์มีแสงสว่างในตัวเอง ส่วนดาวเคราะห์ไม่มีแสงในตัวเอง',
      wrongs: ['ดาวเคราะห์มีแสงในตัวเอง ส่วนดาวฤกษ์ไม่มี', 'ดาวฤกษ์โคจรรอบดาวเคราะห์', 'ทั้งสองชนิดไม่มีแสงในตัวเอง'],
      hints: ['ดวงอาทิตย์ผลิตแสงและพลังงานเองได้ ส่วนโลกต้องรับแสงจากดวงอาทิตย์', 'ดาวเคราะห์สว่างบนท้องฟ้าเพราะสะท้อนแสงจากดาวฤกษ์', 'คำตอบคือ ดาวฤกษ์มีแสงสว่างในตัวเอง ส่วนดาวเคราะห์ไม่มี'],
      exp: 'ดาวฤกษ์เป็นแหล่งกำเนิดแสงในตัวเอง ส่วนดาวเคราะห์ไม่มีแสงในตัวเองแต่มองเห็นได้จากการสะท้อนแสงจากดาวฤกษ์',
    },
    {
      promptTh: 'น้ำจืดที่มนุษย์สามารถนำมาใช้ดื่มกินและเกษตรกรรมได้ง่ายที่สุดมีสัดส่วนประมาณกี่เปอร์เซ็นต์ของน้ำทั้งหมดบนโลก?',
      cue: 'น้ำบนโลกกว่า 97.5% เป็นน้ำเค็มในมหาสมุทร และน้ำจืดส่วนใหญ่เป็นน้ำแข็งขั้วโลก',
      correct: 'น้อยกว่า 1% (ประมาณ 0.5%–1%)',
      wrongs: ['ประมาณ 75%', 'ประมาณ 50%', 'ประมาณ 25%'],
      hints: ['น้ำเค็มในทะเลกินพื้นที่เกือบทั้งหมด (97.5%)', 'น้ำจืดที่มีแค่ 2.5% ส่วนใหญ่ยังแข็งตัวเป็นธารน้ำแข็ง', 'น้ำจืดผิวดินและใต้ดินที่ใช้ได้จริงมีน้อยกว่า 1% จึงต้องช่วยกันประหยัดน้ำ!'],
      exp: 'น้ำจืดที่มนุษย์เข้าถึงและนำมาใช้ได้จริงมีน้อยกว่า 1% ของปริมาณน้ำทั้งหมดบนโลก',
    },
    {
      promptTh: 'เมฆชนิดใดที่มีลักษณะหนาทึบสีเทาดำ ก่อตัวสูงในแนวตั้งคล้ายทั่งตีเหล็ก และทำให้เกิดฝนฟ้าคะนองลมกระโชกแรง?',
      cue: 'เมฆฝนฟ้าคะนองยักษ์ (Cumulonimbus)',
      correct: 'เมฆคิวมูโลนิมบัส (Cumulonimbus)',
      wrongs: ['เมฆเซอร์รัส (เส้นใยบางสูง)', 'เมฆคิวมูลัส (ปุยขาวอากาศดี)', 'หมอกยามเช้า'],
      hints: ['เมฆเซอร์รัสเป็นริ้วบางๆ อากาศดี ส่วนเมฆฝนยักษ์มีคำว่า "นิมบัส"', 'ชื่อเต็มคือ เมฆคิวมูโลนิมบัส', 'คำตอบคือ เมฆคิวมูโลนิมบัส'],
      exp: 'เมฆคิวมูโลนิมบัสเป็นเมฆก่อตัวแนวตั้งขนาดใหญ่ที่ทำให้เกิดพายุฝนฟ้าคะนอง ฟ้าแลบ ฟ้าร้อง และลูกเห็บ',
    },
    {
      promptTh: 'ปรากฏการณ์ "น้ำขึ้น-น้ำลง" ในมหาสมุทรเกิดจากแรงดึงดูดของดาวดวงใดที่มีอิทธิพลมากที่สุด?',
      cue: 'ดาวบริวารที่อยู่ใกล้โลกมากที่สุดจึงดึงดูดมวลน้ำทะเลได้แรงที่สุด',
      correct: 'ดวงจันทร์ (และมีดวงอาทิตย์เสริมแรง)',
      wrongs: ['ดาวอังคาร', 'ดาวเสาร์', 'ดาวพุธ'],
      hints: ['แม้ดวงอาทิตย์จะใหญ่กว่ามาก แต่ดาวดวงนี้อยู่ใกล้โลกมากกว่าหลายร้อยเท่า', 'เป็นบริวารของโลกที่เราเห็นทุกคืน', 'คำตอบคือ ดวงจันทร์'],
      exp: 'แรงโน้มถ่วงของดวงจันทร์มีอิทธิพลต่อการเกิดน้ำขึ้น-น้ำลงมากที่สุดเพราะอยู่ใกล้โลกมากที่สุด',
    },
    {
      promptTh: 'ช่วงใดที่เกิด "น้ำเกิด" (น้ำขึ้นสูงสุดและน้ำลงต่ำสุดต่างกันมากที่สุดในรอบเดือน)?',
      cue: 'เมื่อดวงอาทิตย์ โลก และดวงจันทร์เรียงแนวเส้นตรงเดียวกัน แรงดึงดูดจะเสริมกันเต็มที่',
      correct: 'วันขึ้น 15 ค่ำ และ วันแรม 15 ค่ำ',
      wrongs: ['วันขึ้น 8 ค่ำ และ แรม 8 ค่ำ', 'วันขึ้น 4 ค่ำ เท่านั้น', 'เฉพาะฤดูหนาวเท่านั้น'],
      hints: ['วันขึ้น 8 ค่ำ / แรม 8 ค่ำ ดวงจันทร์ตั้งฉากกับดวงอาทิตย์จึงเกิด "น้ำตาย"', 'วันที่ดาว 3 ดวงเรียงแนวตรงกันคือวันเพ็ญ (ขึ้น 15 ค่ำ) และวันเดือนดับ (แรม 15 ค่ำ)', 'คำตอบคือ วันขึ้น 15 ค่ำ และ วันแรม 15 ค่ำ'],
      exp: 'วันขึ้น 15 ค่ำและแรม 15 ค่ำ ดวงอาทิตย์ โลก และดวงจันทร์อยู่ในแนวตรงกัน แรงดึงดูดเสริมกันจึงเกิดน้ำเกิด',
    },
    {
      promptTh: 'เครื่องมือวัดทางอุตุนิยมวิทยาใดใช้สำหรับวัด "ความเร็วลม"?',
      cue: 'บารอมิเตอร์ = ความกดอากาศ · ไฮโกรมิเตอร์ = ความชื้น · แอนิโมมิเตอร์ = ความเร็วลม',
      correct: 'แอนิโมมิเตอร์ (Anemometer)',
      wrongs: ['เทอร์มอมิเตอร์', 'บารอมิเตอร์', 'ไฮโกรมิเตอร์'],
      hints: ['เทอร์มอมิเตอร์วัดอุณหภูมิ บารอมิเตอร์วัดความกดอากาศ', 'เครื่องวัดความเร็วลมมักมีถ้วยหมุน 3–4 ใบ เรียกว่า แอนิโมมิเตอร์', 'คำตอบคือ แอนิโมมิเตอร์'],
      exp: 'แอนิโมมิเตอร์ใช้วัดความเร็วลม ส่วนศรลมใช้วัดทิศทางลม',
    },
    {
      promptTh: 'ชั้นบรรยากาศของโลกชั้นใดที่อยู่ติดผิวโลกและเกิดปรากฏการณ์ลมฟ้าอากาศ เช่น เมฆ ฝน และพายุ?',
      cue: 'ชั้นล่างสุดของบรรยากาศโลก (สูงประมาณ 0–12 กม.)',
      correct: 'โทรโพสเฟียร์ (Troposphere)',
      wrongs: ['สตราโทสเฟียร์', 'มีโซสเฟียร์', 'เอกโซสเฟียร์'],
      hints: ['เป็นชั้นที่เราหายใจและเครื่องบินโดยสารบินไต่ผ่าน', 'มีไอน้ำและเมฆเกือบทั้งหมดอยู่ชั้นนี้', 'คำตอบคือ โทรโพสเฟียร์ (Troposphere)'],
      exp: 'ชั้นโทรโพสเฟียร์เป็นชั้นบรรยากาศล่างสุดที่มีไอน้ำหนาแน่นและเกิดปรากฏการณ์ลมฟ้าอากาศทั้งหมด',
    },
    {
      promptTh: 'ก๊าซชนิดใดมีปริมาณมากที่สุดในอากาศแห้งที่เราหายใจอยู่ทุกวัน (ประมาณ 78%)?',
      cue: 'ไนโตรเจน ~78% · ออกซิเจน ~21% · ก๊าซอื่นๆ ~1%',
      correct: 'แก๊สไนโตรเจน (N2)',
      wrongs: ['แก๊สออกซิเจน (O2)', 'แก๊สคาร์บอนไดออกไซด์ (CO2)', 'แก๊สไฮโดรเจน (H2)'],
      hints: ['หลายคนมักเดาว่าออกซิเจน แต่ความจริงออกซิเจนมีแค่ประมาณ 21%', 'แก๊สที่มีมากเกือบสี่ในห้าของอากาศคือ ไนโตรเจน', 'คำตอบคือ แก๊สไนโตรเจน (N2)'],
      exp: 'อากาศแห้งประกอบด้วยแก๊สไนโตรเจนประมาณ 78% ออกซิเจนประมาณ 21% และแก๊สอื่นๆ ประมาณ 1%',
    },
    {
      promptTh: 'การปลูกหญ้าแฝกตามแนวลาดชันของภูเขาช่วยแก้ปัญหาสิ่งแวดล้อมด้านใดได้ดีที่สุด?',
      cue: 'รากหญ้าแฝกหยั่งลึกและสานกันแน่นเหมือนกำแพงใต้ดิน',
      correct: 'ป้องกันการพังทลายและการชะล้างหน้าดิน',
      wrongs: ['ทำให้ดินแห้งแล้งเร็วขึ้น', 'เพิ่มปริมาณฝุ่นละออง', 'ป้องกันแผ่นดินไหว'],
      hints: ['รากหญ้าแฝกยาวลึกหลายเมตรช่วยยึดเกาะเม็ดดินไว้แน่น', 'เมื่อฝนตกหนักน้ำจะไม่พัดหน้าดินพังลงมา', 'คำตอบคือ ป้องกันการพังทลายและการชะล้างหน้าดิน'],
      exp: 'ระบบรากฝอยที่ยาวและหนาแน่นของหญ้าแฝกช่วยยึดดินและชะลอน้ำไหลบ่า ป้องกันการพังทลายของหน้าดินได้ดีเยี่ยม',
    },
    {
      promptTh: 'ปรากฏการณ์เรือนกระจกที่รุนแรงเกินไปจนทำให้โลกร้อนขึ้นเกิดจากการเพิ่มขึ้นของแก๊สใดเป็นหลัก?',
      cue: 'เกิดจากการเผาไหม้เชื้อเพลิงฟอสซิล (ถ่านหิน น้ำมัน) และโรงงานอุตสาหกรรม',
      correct: 'แก๊สคาร์บอนไดออกไซด์ (CO2) และมีเทน (CH4)',
      wrongs: ['แก๊สออกซิเจน (O2)', 'แก๊สไนโตรเจน (N2)', 'แก๊สฮีเลียม (He)'],
      hints: ['เป็นแก๊สที่ปล่อยจากท่อไอเสียรถยนต์และโรงไฟฟ้าถ่านหิน', 'แก๊สนี้กักเก็บความร้อนไว้ในชั้นบรรยากาศคล้ายกระจกเรือนเพาะชำ', 'คำตอบคือ แก๊สคาร์บอนไดออกไซด์และมีเทน'],
      exp: 'แก๊สคาร์บอนไดออกไซด์และมีเทนเป็นแก๊สเรือนกระจกหลักที่กักเก็บความร้อนไว้บนโลก ทำให้อุณหภูมิเฉลี่ยโลกสูงขึ้น',
    },
  ];
  const item = astroItems[index % astroItems.length]!;
  const { choices, correctIndex } = buildUniqueChoices(rng, item.correct, item.wrongs);
  return {
    id,
    promptTh: item.promptTh,
    visualCueTh: item.cue,
    choices,
    correctIndex,
    hints: item.hints as [string, string, string],
    explanationTh: item.exp,
  };
}

export function buildScienceStageQuestions(
  stageId: ScienceQuestStageId,
  count: FunLabQuestionCount,
  seed = 1,
  gradeLevel?: FunLabGradeLevel | string | null
): ScienceQuestQuestion[] {
  if (normalizeFunLabGradeLevel(gradeLevel) === 'P4') {
    return buildP4ScienceStageQuestions(stageId, count, seed);
  }
  const stageMeta = SCIENCE_QUEST_STAGES.find((s) => s.id === stageId);
  if (!stageMeta) return [];
  const base = stageMeta.questions.map((q) => ({ ...q }));
  if (count <= base.length) return base.slice(0, count);

  const rng = createRng(`science:${stageId}:${seed}`);
  const result: ScienceQuestQuestion[] = [...base];
  const seenPrompts = new Set(result.map((q) => q.promptTh));

  // Add curated extra pool shuffled deterministically
  const curatedPool = shuffleWithRng(rng, SCIENCE_EXTRA_CURATED[coreStageId(stageId)] ?? []);
  for (let i = 0; i < curatedPool.length && result.length < count; i += 1) {
    const item = curatedPool[i]!;
    if (seenPrompts.has(item.promptTh)) continue;
    seenPrompts.add(item.promptTh);
    const { choices, correctIndex } = buildUniqueChoices(rng, item.correct, [...item.wrongs]);
    result.push({
      id: `sf_${stageId}_c_${i + 1}`,
      promptTh: item.promptTh,
      visualCueTh: item.visualCueTh,
      choices,
      correctIndex,
      hints: item.hints,
      explanationTh: item.explanationTh,
    });
  }

  // Fill remaining slots up to 40 with parametric / scenario questions
  let pIdx = 0;
  let safety = 0;
  while (result.length < count && safety < 200) {
    safety += 1;
    const generated = generateScienceParametricQuestion(coreStageId(stageId), pIdx, rng);
    const candidate = { ...generated, id: `sf_${stageId}_p_${pIdx}` };
    pIdx += 1;
    if (!seenPrompts.has(candidate.promptTh)) {
      seenPrompts.add(candidate.promptTh);
      result.push(candidate);
    }
  }
  return result;
}

/* ==================== 3. ENGLISH FUN LAB EXPANDED BANK & PARAMETRIC GENERATOR ==================== */

interface EnglishSeedItem {
  levelTag: EnglishQuestQuestion['levelTag'];
  promptTh: string;
  visualCueTh: string;
  correct: string;
  wrongs: [string, string, string];
  hints: [string, string, string];
  explanationTh: string;
}

const ENGLISH_EXTRA_BANK: Partial<Record<EnglishQuestStageId, readonly EnglishSeedItem[]>> = {
  stage_1: [
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำนำหน้านาม: "She has ___ umbrella in her school bag."',
      visualCueTh: 'umbrella ขึ้นต้นด้วยเสียงสระ "อัม" → ใช้ an',
      correct: 'an',
      wrongs: ['a', 'many', 'two'],
      hints: ['ดูเสียงพยางค์แรกของคำว่า umbrella', 'umbrella ออกเสียงสระ "อัม-เบรล-ละ"', 'ใช้ an umbrella'],
      explanationTh: 'umbrella เป็นนามนับได้เอกพจน์และขึ้นต้นด้วยเสียงสระ จึงใช้ "an umbrella"',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนำหน้านาม: "My cousin studies at ___ university in Bangkok."',
      visualCueTh: 'กับดักยอดฮิต! university ออกเสียงขึ้นต้นด้วย "ยู" (เสียงพยัญชนะ /j/)',
      correct: 'a',
      wrongs: ['an', 'some', 'these'],
      hints: ['อย่าดูแค่ตัวอักษร u ให้ฟังเสียงอ่านของ university', 'university อ่านว่า "ยู-นิ-เวอ-ซิ-ตี้" ขึ้นต้นเสียงพยัญชนะ ย', 'เสียงพยัญชนะใช้ "a" → a university'],
      explanationTh: 'university ออกเสียงขึ้นต้นด้วยเสียงพยัญชนะ /j/ (ยู) จึงต้องใช้ "a university"',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เปลี่ยนเป็นรูปพหูพจน์: "Brush your ___ twice a day." (tooth)',
      visualCueTh: 'tooth เป็นคำนามเปลี่ยนรูป (Irregular Plural): oo → ee',
      correct: 'teeth',
      wrongs: ['tooths', 'toothes', 'tooth'],
      hints: ['ฟันหลายซี่ไม่ได้เติม s ต่อท้าย', 'เปลี่ยนสระ oo เป็น ee เหมือน foot → feet', 'คำตอบคือ teeth'],
      explanationTh: 'รูปพหูพจน์ของ tooth (ฟัน 1 ซี่) คือ teeth (ฟันหลายซี่)',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เปลี่ยนเป็นรูปพหูพจน์: "The cat caught three ___ in the barn." (mouse)',
      visualCueTh: 'mouse เปลี่ยนรูปพหูพจน์พิเศษ ไม่เติม s!',
      correct: 'mice',
      wrongs: ['mouses', 'mices', 'mouse'],
      hints: ['มีคำว่า three (3 ตัว) จึงต้องใช้รูปพหูพจน์', 'mouse เป็นคำนามพหูพจน์เปลี่ยนรูป', 'รูปพหูพจน์ของ mouse คือ mice'],
      explanationTh: 'mouse (หนู 1 ตัว) เปลี่ยนเป็นรูปพหูพจน์คือ mice',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนามพหูพจน์ที่ถูกต้อง: "There are six ___ on the shelf." (box)',
      visualCueTh: 'คำนามลงท้ายด้วย s, ss, sh, ch, x, z ให้เติม -es',
      correct: 'boxes',
      wrongs: ['boxs', 'boxies', 'box'],
      hints: ['คำว่า box ลงท้ายด้วยตัว x', 'กฎพหูพจน์: ลงท้ายด้วย x ต้องเติม -es', 'คำตอบคือ boxes'],
      explanationTh: 'คำนามที่ลงท้ายด้วย x เช่น box ต้องเติม -es เป็น boxes',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนามพหูพจน์: "Autumn brings yellow ___ falling from the trees." (leaf)',
      visualCueTh: 'คำนามลงท้ายด้วย f / fe มักเปลี่ยน f เป็น v แล้วเติม -es',
      correct: 'leaves',
      wrongs: ['leafs', 'leafes', 'leavs'],
      hints: ['leaf ลงท้ายด้วยตัว f', 'เปลี่ยน f → v แล้วเติม -es', 'leaf → leaves'],
      explanationTh: 'leaf เปลี่ยน f เป็น v แล้วเติม -es ได้รูปพหูพจน์คือ leaves',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนามพหูพจน์: "Two cute ___ are sleeping in the room." (baby)',
      visualCueTh: 'หน้า y เป็นพยัญชนะ (b) → เปลี่ยน y เป็น i แล้วเติม -es',
      correct: 'babies',
      wrongs: ['babys', 'babyes', 'baby'],
      hints: ['ดูตัวอักษรหน้า y ในคำว่า baby คือตัว b (พยัญชนะ)', 'เปลี่ยน y → i แล้วเติม -es', 'คำตอบคือ babies'],
      explanationTh: 'baby ลงท้ายด้วย y หน้า y เป็นพยัญชนะ จึงเปลี่ยน y เป็น i แล้วเติม -es เป็น babies',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกคำนามพหูพจน์: "We saw ten white ___ on the green hill." (sheep)',
      visualCueTh: 'sheep, fish, deer เป็นคำนามที่รูปเอกพจน์และพหูพจน์เขียนเหมือนกัน!',
      correct: 'sheep',
      wrongs: ['sheeps', 'sheepes', 'shoop'],
      hints: ['แกะ (sheep) เป็นคำนามพิเศษคงรูปเดิม', 'ห้ามเติม s ต่อท้าย sheep', 'คำตอบคือ ten white sheep'],
      explanationTh: 'sheep มีรูปพหูพจน์เหมือนรูปเอกพจน์คือ sheep (ไม่เติม s)',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำนำหน้านาม: "Look at ___ moon tonight. It is so bright!"',
      visualCueTh: 'สิ่งที่มีหนึ่งเดียว (the sun, the moon, the sky) ใช้ the',
      correct: 'the',
      wrongs: ['a', 'an', 'many'],
      hints: ['ดวงจันทร์บนฟ้ามีเพียงดวงเดียวที่ผู้พูดและผู้ฟังรู้ตรงกัน', 'ใช้คำนำหน้านามชี้เฉพาะคือ the', 'คำตอบคือ Look at the moon'],
      explanationTh: 'moon เป็นสิ่งที่มีเพียงหนึ่งเดียว จึงใช้ "the moon"',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำบอกปริมาณ: "How ___ sugar do you want in your tea?"',
      visualCueTh: 'sugar (น้ำตาล) เป็นนามนับไม่ได้ → ใช้ How much หรือ How many?',
      correct: 'much',
      wrongs: ['many', 'a', 'few'],
      hints: ['น้ำตาลเป็นผงละเอียด นับเป็นชิ้นไม่ได้ (Uncountable)', 'นามนับไม่ได้ใช้ How much · นามนับได้พหูพจน์ใช้ How many', 'คำตอบคือ How much sugar'],
      explanationTh: 'sugar เป็นคำนามนับไม่ได้ จึงใช้ How much (How much sugar)',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำบอกปริมาณ: "How ___ books are there on your desk?"',
      visualCueTh: 'books (หนังสือหลายเล่ม) เป็นนามนับได้พหูพจน์ → ใช้ How many',
      correct: 'many',
      wrongs: ['much', 'an', 'little'],
      hints: ['สังเกตคำว่า books เติม s แปลว่านับได้เป็นเล่มๆ', 'นามนับได้พหูพจน์ใช้ How many', 'คำตอบคือ How many books'],
      explanationTh: 'books เป็นคำนามนับได้พหูพจน์ จึงใช้ How many',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกคำบอกปริมาณ: "There isn\'t ___ milk left in the fridge."',
      visualCueTh: 'ประโยคปฏิเสธ (isn\'t / aren\'t / don\'t) และประโยคคำถามทั่วไป ใช้ any',
      correct: 'any',
      wrongs: ['some', 'a', 'many'],
      hints: ['สังเกตคำว่า isn\'t เป็นประโยคปฏิเสธ', 'ในประโยคปฏิเสธมักใช้ any แทน some', 'คำตอบคือ There isn\'t any milk'],
      explanationTh: 'ในประโยคปฏิเสธและคำถามทั่วไป นิยมใช้ any กับคำนามนับไม่ได้และพหูพจน์',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำนำหน้านาม: "My brother wants to be ___ engineer."',
      visualCueTh: 'อาชีพเอกพจน์ที่ขึ้นต้นด้วยเสียงสระ (engineer = เอ็น-จิ-เนียร์) ใช้ an',
      correct: 'an',
      wrongs: ['a', 'some', 'many'],
      hints: ['engineer แปลว่า วิศวกร (1 คน)', 'ขึ้นต้นด้วยตัว e เสียงสระ "เอ็น"', 'คำตอบคือ an engineer'],
      explanationTh: 'หน้าอาชีพเอกพจน์ต้องใช้ a/an และ engineer ขึ้นต้นด้วยเสียงสระ จึงใช้ an',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนำหน้านาม: "He is ___ honest boy. Everyone trusts him."',
      visualCueTh: 'honest ตัว h ไม่ออกเสียง (อ่านว่า ออน-เนิสต์) ขึ้นต้นด้วยเสียงสระ!',
      correct: 'an',
      wrongs: ['a', 'the', 'many'],
      hints: ['ตัว h ในคำว่า honest ไม่ออกเสียงเหมือนคำว่า hour', 'ออกเสียงขึ้นต้นว่า "ออน" เป็นเสียงสระ', 'คำตอบคือ an honest boy'],
      explanationTh: 'honest ออกเสียงขึ้นต้นด้วยเสียงสระ (Silent h) จึงต้องใช้ an honest boy',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนามพหูพจน์: "Two ___ are fixing the wooden bridge." (man)',
      visualCueTh: 'man → men และ woman → women (เปลี่ยน a เป็น e)',
      correct: 'men',
      wrongs: ['mans', 'manes', 'man'],
      hints: ['Two แปลว่า 2 คน จึงต้องใช้รูปพหูพจน์', 'man เป็นนามเปลี่ยนรูปพิเศษ ไม่เติม s', 'man → men'],
      explanationTh: 'รูปพหูพจน์ของ man คือ men',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำนามพหูพจน์: "Wash your ___ before eating dinner." (foot)',
      visualCueTh: 'foot (เท้า 1 ข้าง) → feet (เท้า 2 ข้าง)',
      correct: 'feet',
      wrongs: ['foots', 'feets', 'footes'],
      hints: ['คนเรามีเท้า 2 ข้าง ต้องใช้รูปพหูพจน์', 'เปลี่ยน oo เป็น ee เหมือน tooth → teeth', 'คำตอบคือ feet'],
      explanationTh: 'รูปพหูพจน์ของ foot คือ feet',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำนามพหูพจน์: "There are four red ___ on the table." (tomato)',
      visualCueTh: 'tomato และ potato ลงท้ายด้วย o หน้า o เป็นพยัญชนะ ให้เติม -es',
      correct: 'tomatoes',
      wrongs: ['tomatos', 'tomatoies', 'tomato'],
      hints: ['tomato เป็นคำนามลงท้ายด้วย o ที่ต้องเติม -es', 'เหมือน potato → potatoes', 'คำตอบคือ tomatoes'],
      explanationTh: 'tomato เปลี่ยนเป็นพหูพจน์โดยเติม -es เป็น tomatoes',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำนำหน้านาม: "I bought a new book yesterday. ___ book is very exciting."',
      visualCueTh: 'กล่าวถึงสิ่งเดิมเป็นครั้งที่ 2 (ชี้เฉพาะแล้ว) → ใช้ The',
      correct: 'The',
      wrongs: ['A', 'An', 'Many'],
      hints: ['ประโยคแรกพูดว่า a new book (กล่าวครั้งแรก)', 'ประโยคที่สองพูดถึงหนังสือเล่มนั้นซ้ำอีกครั้ง', 'กล่าวซ้ำชี้เฉพาะต้องใช้ The'],
      explanationTh: 'เมื่อกล่าวถึงคำนามเดิมซ้ำเป็นครั้งที่สองให้ใช้ "The" เพื่อชี้เฉพาะ',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'ข้อใดเป็นคำนามนับไม่ได้ (Uncountable Noun) ทั้งหมด?',
      visualCueTh: 'ของเหลว ผง อาหารเป็นก้อนไม่ระบุชิ้น และนามธรรม เช่น water, rice, bread, homework',
      correct: 'rice, bread, homework',
      wrongs: ['apple, pen, desk', 'student, chair, dog', 'banana, egg, cup'],
      hints: ['apple, pen, egg, cup นับเป็น 1, 2, 3 ชิ้นได้', 'ข้าว ขนมปัง และการบ้าน ในภาษาอังกฤษจัดเป็นนามนับไม่ได้', 'คำตอบคือ rice, bread, homework'],
      explanationTh: 'rice, bread และ homework เป็นคำนามนับไม่ได้ในภาษาอังกฤษ จึงไม่เติม s และไม่ใช้ a/an นำหน้า',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำนำหน้านาม: "Can you play ___ piano?"',
      visualCueTh: 'หน้าชื่อเครื่องดนตรีหลังคำว่า play ใช้ "the" เสมอ (play the guitar/piano)',
      correct: 'the',
      wrongs: ['a', 'an', 'some'],
      hints: ['piano เป็นเครื่องดนตรี', 'โครงสร้างมาตรฐานคือ play + the + เครื่องดนตรี', 'คำตอบคือ play the piano'],
      explanationTh: 'เมื่อใช้กริยา play กับเครื่องดนตรี ต้องมี "the" นำหน้า เช่น play the piano, play the guitar',
    },
  ],
  stage_2: [
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกกริยาให้ตรงประธาน: "I ___ ten years old and I love science."',
      visualCueTh: 'ประธาน I คู่กับ Verb to be ตัวเดียวเท่านั้นคือ am',
      correct: 'am',
      wrongs: ['is', 'are', 'be'],
      hints: ['ดูประธานของประโยคคือ I', 'I คู่กับ am เสมอในปัจจุบัน', 'คำตอบคือ I am ten years old'],
      explanationTh: 'ประธาน I ใช้กับ Verb to be รูปปัจจุบันคือ am',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกกริยาให้ตรงประธาน: "The students ___ reading in the library."',
      visualCueTh: 'The students เติม s = หลายคน (พหูพจน์) → ใช้ are',
      correct: 'are',
      wrongs: ['is', 'am', 'was'],
      hints: ['สังเกต s ท้ายคำว่า students แปลว่านักเรียนหลายคน', 'ประธานพหูพจน์ใช้ are', 'คำตอบคือ The students are reading'],
      explanationTh: 'The students เป็นประธานพหูพจน์ จึงใช้ are',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกกริยา Present Simple: "She ___ her homework every evening."',
      visualCueTh: 'ประธานเอกพจน์ (He/She/It) → กริยาเติม s หรือ es (do → does)',
      correct: 'does',
      wrongs: ['do', 'doing', 'done'],
      hints: ['every evening เป็นกิจวัตรประจำวัน (Present Simple)', 'ประธานคือ She (เอกพจน์) กริยา do ต้องเติม es', 'คำตอบคือ She does her homework'],
      explanationTh: 'ประธานเอกพจน์ She ใน Present Simple ต้องเปลี่ยน do เป็น does',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกกริยาให้ถูกต้อง: "My little cat ___ a long white tail."',
      visualCueTh: 'have (พหูพจน์/I/You) vs has (เอกพจน์ He/She/It)',
      correct: 'has',
      wrongs: ['have', 'having', 'are'],
      hints: ['My little cat มีแมวแค่ 1 ตัว (เอกพจน์ = It)', 'It ใช้คู่กับ has', 'คำตอบคือ My little cat has'],
      explanationTh: 'My little cat เป็นประธานเอกพจน์ จึงใช้ has',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำที่ถูกต้อง: "There ___ three apples in the basket."',
      visualCueTh: 'ดูคำนามหลังช่องว่าง: three apples (พหูพจน์) → There are',
      correct: 'are',
      wrongs: ['is', 'am', 'has'],
      hints: ['นับจำนวนหลังช่องว่าง: three apples มี 3 ลูก', 'มากกว่า 1 ชิ้นใช้ There are', 'คำตอบคือ There are three apples'],
      explanationTh: 'three apples เป็นนามพหูพจน์ จึงต้องใช้ There are',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำที่ถูกต้อง: "There ___ a big clock on the classroom wall."',
      visualCueTh: 'หลังช่องว่างคือ a big clock (1 เรือน = เอกพจน์) → There is',
      correct: 'is',
      wrongs: ['are', 'am', 'were'],
      hints: ['สังเกต a big clock เป็นเอกพจน์ 1 ชิ้น', 'เอกพจน์ใช้ There is', 'คำตอบคือ There is a big clock'],
      explanationTh: 'a big clock เป็นนามเอกพจน์ จึงต้องใช้ There is',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกกริยาช่วยคำถาม: "___ your brother like playing football?"',
      visualCueTh: 'ประธาน your brother (1 คน = He) → คำถาม Present Simple ใช้ Does',
      correct: 'Does',
      wrongs: ['Do', 'Are', 'Is'],
      hints: ['มีกริยาแท้คือ like จึงต้องใช้ Do หรือ Does มาช่วยตั้งคำถาม', 'your brother เป็นเอกพจน์ (1 คน)', 'คำตอบคือ Does your brother like...'],
      explanationTh: 'ตั้งคำถาม Present Simple กับประธานเอกพจน์ (your brother) ต้องใช้ Does และกริยาแท้คงรูป (like)',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกสรรพนามกรรม: "Nida is my best friend. I like ___ very much."',
      visualCueTh: 'หลังคำกริยา (like) ต้องใช้สรรพนามรูปกรรม (me, him, her, us, them)',
      correct: 'her',
      wrongs: ['she', 'hers', 'herself'],
      hints: ['Nida เป็นผู้หญิง และช่องว่างอยู่หลังคำกริยา like', 'สรรพนามกรรมแทนผู้หญิง 1 คนคือ her', 'คำตอบคือ I like her'],
      explanationTh: 'หลังกริยา like ต้องใช้สรรพนามรูปกรรมแทน Nida คือ her',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกสรรพนามแสดงความเป็นเจ้าของ: "This is not my pencil. It is ___."',
      visualCueTh: 'ไม่มีคำนามตามหลังช่องว่าง → ใช้ Possessive Pronoun (mine, yours, his, hers)',
      correct: 'yours',
      wrongs: ['your', 'you', 'me'],
      hints: ['สังเกตหลังช่องว่างไม่มีคำว่า pencil ตามหลังแล้ว', 'your ต้องมีนามตาม (your pencil) แต่ถ้าจบประโยคเลยใช้ yours', 'คำตอบคือ It is yours.'],
      explanationTh: 'yours เป็นคำสรรพนามแสดงความเป็นเจ้าของที่ใช้ยืนเดี่ยวๆ แทน your pencil ได้เลย',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำแสดงความเป็นเจ้าของ: "Tom and I love ___ school very much."',
      visualCueTh: 'Tom and I = พวกเรา (We) → ของพวกเรา = our',
      correct: 'our',
      wrongs: ['we', 'us', 'ours'],
      hints: ['Tom and I เทียบเท่าสรรพนาม We', 'หน้าคำนาม school ต้องใช้คำคุณศัพท์แสดงความเป็นเจ้าของของ We', 'คำตอบคือ our school'],
      explanationTh: 'Tom and I = We ดังนั้นคำแสดงความเป็นเจ้าของหน้าคำนาม school คือ our',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกกริยาที่ถูกต้อง: "He ___ not eat spicy food."',
      visualCueTh: 'ประโยคปฏิเสธ Present Simple กับประธาน He → does not (doesn\'t)',
      correct: 'does',
      wrongs: ['do', 'is', 'are'],
      hints: ['มีกริยาแท้ eat ตามหลัง จึงต้องใช้ do/does', 'ประธานคือ He (เอกพจน์) จึงใช้ does', 'คำตอบคือ He does not eat'],
      explanationTh: 'ประโยคปฏิเสธ Present Simple ที่มีกริยาแท้และประธาน He ใช้ does not (doesn\'t)',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกกริยาที่ถูกต้อง: "Everyone in my class ___ friendly."',
      visualCueTh: 'Everyone / Everybody / Someone ถือเป็นประธาน "เอกพจน์" เสมอ!',
      correct: 'is',
      wrongs: ['are', 'am', 'were'],
      hints: ['คำว่า Everyone แม้แปลว่าทุกคน แต่ในไวยากรณ์อังกฤษนับเป็นเอกพจน์', 'ประธานเอกพจน์ใช้คู่กับ is', 'คำตอบคือ Everyone ... is friendly'],
      explanationTh: 'Indefinite pronouns เช่น Everyone, Everybody ใช้กริยาเอกพจน์เสมอคือ is',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกกริยา Present Simple: "A bird ___ in the sky every morning."',
      visualCueTh: 'fly ลงท้ายด้วย y หน้า y เป็นพยัญชนะ (l) → เปลี่ยน y เป็น i แล้วเติม -es',
      correct: 'flies',
      wrongs: ['fly', 'flys', 'flying'],
      hints: ['A bird เป็นเอกพจน์ (1 ตัว)', 'fly เมื่อเติม s กับประธานเอกพจน์ต้องเปลี่ยน y → ies', 'คำตอบคือ flies'],
      explanationTh: 'A bird เป็นเอกพจน์ กริยา fly ลงท้ายด้วยพยัญชนะ + y จึงเปลี่ยนเป็น flies',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกกริยาที่ถูกต้อง: "We ___ English on Monday and Thursday."',
      visualCueTh: 'ประธาน We (พหูพจน์) → กริยาช่อง 1 รูปเดิม ไม่เติม s',
      correct: 'study',
      wrongs: ['studies', 'studying', 'is study'],
      hints: ['ประธานคือ We (พวกเราหลายคน)', 'I / You / We / They ใช้กริยาช่อง 1 ไม่เติม s', 'คำตอบคือ We study English'],
      explanationTh: 'ประธาน We ใช้กริยาช่อง 1 รูปเดิมไม่ต้องเติม s คือ study',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกกริยาให้ถูกต้อง: "My mother ___ delicious soup every Sunday."',
      visualCueTh: 'My mother (1 คน = She) → กริยาเติม s',
      correct: 'cooks',
      wrongs: ['cook', 'cooking', 'are cook'],
      hints: ['every Sunday เป็นกิจวัตรประจำวัน', 'My mother เป็นประธานเอกพจน์ กริยา cook ต้องเติม s', 'คำตอบคือ cooks'],
      explanationTh: 'My mother เป็นเอกพจน์ใน Present Simple จึงต้องเติม s ที่กริยาเป็น cooks',
    },
  ],
  stage_3: [
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Listen! The baby ___ in the bedroom right now."',
      visualCueTh: 'Listen! / Look! / right now = กำลังเกิดตอนนี้ → is/am/are + V-ing',
      correct: 'is crying',
      wrongs: ['cries', 'cried', 'will cry'],
      hints: ['เห็นคำว่า Listen! และ right now (ตอนนี้เลย)', 'เหตุการณ์กำลังเกิดขณะพูดใช้ Present Continuous (is/am/are + V-ing)', 'The baby (1 คน) → is crying'],
      explanationTh: 'Listen! และ right now บอกเหตุการณ์ที่กำลังเกิดขึ้นขณะพูด จึงใช้ Present Continuous: is crying',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'จับคีย์เวิร์ดเวลา: "We ___ to Chiang Mai last weekend."',
      visualCueTh: 'last weekend (สุดสัปดาห์ที่แล้ว) = อดีต → กริยาช่อง 2 (go → went)',
      correct: 'went',
      wrongs: ['go', 'goes', 'will go'],
      hints: ['คีย์เวิร์ดคือ last weekend (ผ่านไปแล้วในอดีต)', 'ต้องใช้ Past Simple (กริยาช่อง 2)', 'ช่อง 2 ของ go คือ went'],
      explanationTh: 'last weekend เป็นอดีต จึงใช้กริยาช่อง 2 ของ go คือ went',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'จับคีย์เวิร์ดเวลา: "My dad ___ a new bicycle for me tomorrow."',
      visualCueTh: 'tomorrow (พรุ่งนี้) = อนาคต → will + V.1',
      correct: 'will buy',
      wrongs: ['bought', 'buys', 'buying'],
      hints: ['คีย์เวิร์ดคือ tomorrow (พรุ่งนี้)', 'เหตุการณ์ในอนาคตใช้ will + กริยาช่อง 1', 'คำตอบคือ will buy'],
      explanationTh: 'tomorrow บอกอนาคต จึงใช้ Future Simple: will buy',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Did you ___ your hands before lunch?"',
      visualCueTh: 'หลัง Did ในคำถามหรือปฏิเสธ กริยาแท้ต้องกลับเป็นช่อง 1 รูปเดิมเสมอ!',
      correct: 'wash',
      wrongs: ['washed', 'washing', 'washes'],
      hints: ['สังเกตต้นประโยคมีคำว่า Did แล้ว', 'เมื่อมี Did ช่วยแสดงอดีตแล้ว กริยาแท้ห้ามเติม -ed ซ้ำ', 'คำตอบคือ Did you wash'],
      explanationTh: 'ในประโยคคำถาม Past Simple ที่ขึ้นต้นด้วย Did กริยาแท้ต้องเป็นรูปเดิม (V.1) คือ wash',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "They ___ football at the park yesterday afternoon."',
      visualCueTh: 'yesterday (เมื่อวานนี้) = อดีต → กริยาเติม -ed (played)',
      correct: 'played',
      wrongs: ['play', 'plays', 'are playing'],
      hints: ['คีย์เวิร์ดคือ yesterday afternoon', 'ต้องใช้ Past Simple (กริยาช่อง 2)', 'play เติม -ed เป็น played'],
      explanationTh: 'yesterday afternoon บอกอดีต จึงใช้ Past Simple: played',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "She didn\'t ___ to school yesterday because she was sick."',
      visualCueTh: 'didn\'t + กริยาช่อง 1 รูปเดิม (ห้ามใช้ went ซ้ำ!)',
      correct: 'go',
      wrongs: ['went', 'goes', 'going'],
      hints: ['สังเกตคำว่า didn\'t ด้านหน้าช่องว่าง', 'หลัง did / didn\'t กริยาต้องเป็นช่อง 1 รูปเดิมเสมอ', 'คำตอบคือ didn\'t go'],
      explanationTh: 'หลัง didn\'t ต้องตามด้วยกริยาช่อง 1 ไม่ผัน คือ go',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Look! Those boys ___ kites on the field."',
      visualCueTh: 'Look! = กำลังเกิดต่อหน้าตอนนี้ → Those boys (หลายคน) + are + V-ing',
      correct: 'are flying',
      wrongs: ['fly', 'flew', 'is flying'],
      hints: ['คำว่า Look! บอกให้ใช้ Present Continuous', 'Those boys เป็นพหูพจน์จึงใช้ are', 'คำตอบคือ are flying'],
      explanationTh: 'Look! บอกเหตุการณ์กำลังเกิดขณะพูด และ Those boys เป็นพหูพจน์ จึงใช้ are flying',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "My family ___ dinner together every night."',
      visualCueTh: 'every night (ทุกคืน) = กิจวัตรประจำวัน → Present Simple',
      correct: 'has',
      wrongs: ['had', 'is having', 'will have'],
      hints: ['every night เป็นเรื่องที่ทำเป็นประจำทุกคืน', 'My family ในที่นี้นับเป็น 1 ครอบครัว (เอกพจน์)', 'คำตอบคือ has'],
      explanationTh: 'every night ใช้ Present Simple และ My family เป็นเอกพจน์จึงใช้ has',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Two days ago, Pim ___ a cute puppy near her house."',
      visualCueTh: 'Two days ago (2 วันที่แล้ว) = อดีต → see → saw',
      correct: 'saw',
      wrongs: ['see', 'sees', 'will see'],
      hints: ['คำว่า ago แปลว่า ที่ผ่านมาแล้ว → อดีต (Past Simple)', 'กริยาช่อง 2 ของ see คืออะไร?', 'see → saw → seen คำตอบคือ saw'],
      explanationTh: 'Two days ago บอกอดีต จึงใช้กริยาช่อง 2 ของ see คือ saw',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Next Friday, our class ___ the Science Museum."',
      visualCueTh: 'Next Friday (ศุกร์หน้า) = อนาคต → will visit / is going to visit',
      correct: 'will visit',
      wrongs: ['visited', 'visits', 'visiting'],
      hints: ['Next Friday ยังมาไม่ถึง เป็นเหตุการณ์ในอนาคต', 'ใช้ Future Simple (will + V.1)', 'คำตอบคือ will visit'],
      explanationTh: 'Next Friday บอกเวลาในอนาคต จึงใช้ will visit',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "I ___ a funny cartoon on TV last night."',
      visualCueTh: 'last night (เมื่อคืนนี้) = อดีต → watch → watched',
      correct: 'watched',
      wrongs: ['watch', 'watches', 'am watching'],
      hints: ['last night เป็นเวลาในอดีต', 'watch เป็นกริยาปกติ เติม -ed เป็นช่อง 2', 'คำตอบคือ watched'],
      explanationTh: 'last night บอกอดีต จึงใช้กริยาช่อง 2 คือ watched',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'จับคีย์เวิร์ดเวลา: "My mother ___ a delicious cake an hour ago." (make)',
      visualCueTh: 'an hour ago = 1 ชั่วโมงที่แล้ว (อดีต) → ช่อง 2 ของ make คือ made',
      correct: 'made',
      wrongs: ['make', 'makes', 'maked'],
      hints: ['an hour ago เป็นเหตุการณ์ที่จบไปแล้ว', 'make เป็นกริยาเปลี่ยนรูป (ไม่เติม -ed เป็น maked)', 'make → made'],
      explanationTh: 'an hour ago บอกอดีต กริยาช่อง 2 ของ make คือ made',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Water ___ at 100 degrees Celsius."',
      visualCueTh: 'ความจริงทางวิทยาศาสตร์ที่เป็นจริงเสมอ → Present Simple (Water = เอกพจน์)',
      correct: 'boils',
      wrongs: ['boiled', 'is boiling', 'will boil'],
      hints: ['น้ำเดือดที่ 100°C เป็นความจริงตามธรรมชาติตลอดกาล', 'ใช้ Present Simple และ Water เป็นนามนับไม่ได้ (เอกพจน์)', 'คำตอบคือ boils'],
      explanationTh: 'ความจริงทางวิทยาศาสตร์ใช้ Present Simple เสมอ และ Water เป็นเอกพจน์จึงใช้ boils',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'จับคีย์เวิร์ดเวลา: "Where ___ you yesterday evening?"',
      visualCueTh: 'yesterday (อดีต) ไม่มีกริยาแท้ + ประธาน you → ใช้ were',
      correct: 'were',
      wrongs: ['was', 'are', 'did'],
      hints: ['ประโยคนี้ไม่มีกริยาแท้ จึงต้องใช้ Verb to be ในรูปอดีต (was / were)', 'ประธาน you ใช้คู่กับ were เสมอ', 'คำตอบคือ Where were you'],
      explanationTh: 'Verb to be รูปอดีตของประธาน you คือ were',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'จับคีย์เวิร์ดเวลา: "It is cloudy. Look at the dark sky! It ___ rain soon."',
      visualCueTh: 'คาดการณ์อนาคตที่มีหลักฐานเห็นชัดต่อหน้า (ฟ้ามืด) → is going to + V.1',
      correct: 'is going to',
      wrongs: ['was going to', 'goes to', 'went to'],
      hints: ['มีหลักฐานชัดเจน (dark sky) ว่าฝนกำลังจะตกเร็วๆ นี้', 'โครงสร้าง be going to + V.1 ใช้กับ It → is going to', 'คำตอบคือ It is going to rain soon.'],
      explanationTh: 'การคาดการณ์ที่มีหลักฐานชัดเจนใช้ be going to + V.1 (It is going to rain)',
    },
  ],
  stage_4: [
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำบุพบทบอกเวลา: "Our English class starts ___ 9:00 a.m."',
      visualCueTh: 'กฎเวลา: at + นาฬิกา · on + วัน · in + เดือน/ปี/ฤดู',
      correct: 'at',
      wrongs: ['on', 'in', 'under'],
      hints: ['9:00 a.m. เป็นเวลาเจาะจงตามนาฬิกา', 'หน้าเวลาตามนาฬิกาใช้ at เสมอ', 'คำตอบคือ at 9:00 a.m.'],
      explanationTh: 'ใช้ "at" นำหน้าเวลาที่เจาะจงเป็นนาฬิกา เช่น at 9:00 a.m.',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำบุพบทบอกเวลา: "We have a math quiz ___ Monday."',
      visualCueTh: 'หน้าชื่อวัน (Monday–Sunday) และวันที่ → ใช้ on',
      correct: 'on',
      wrongs: ['at', 'in', 'by'],
      hints: ['Monday เป็นชื่อวันในสัปดาห์', 'หน้าชื่อวันใช้ on เสมอ', 'คำตอบคือ on Monday'],
      explanationTh: 'ใช้ "on" นำหน้าชื่อวันในสัปดาห์และวันที่ เช่น on Monday, on May 5th',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำบุพบทบอกเวลา: "My birthday is ___ April."',
      visualCueTh: 'หน้าชื่อเดือน ปี และฤดูกาล → ใช้ in',
      correct: 'in',
      wrongs: ['on', 'at', 'to'],
      hints: ['April เป็นชื่อเดือน (ไม่มีวันที่ระบุ)', 'หน้าชื่อเดือนใช้ in เสมอ', 'คำตอบคือ in April'],
      explanationTh: 'ใช้ "in" นำหน้าชื่อเดือน เช่น in April, in December',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกการเปรียบเทียบขั้นกว่า: "An elephant is ___ than a horse." (big)',
      visualCueTh: 'เห็นคำว่า "than" = ขั้นกว่า (Comparative) · big (สระเสียงสั้น 1 ตัว) เบิ้ล g + er',
      correct: 'bigger',
      wrongs: ['big', 'biggest', 'more big'],
      hints: ['มีคำว่า than แสดงการเปรียบเทียบ 2 สิ่ง (ขั้นกว่า)', 'big เป็นคำสั้น 1 พยางค์ ต้องเติม -er (เบิ้ล g เป็น bigger)', 'คำตอบคือ bigger'],
      explanationTh: 'เมื่อมี than ให้ใช้ขั้นกว่า คำว่า big เปลี่ยนเป็น bigger',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกการเปรียบเทียบขั้นสูงสุด: "Mount Everest is the ___ mountain in the world." (high)',
      visualCueTh: 'เห็นคำว่า "the ___ in the world" = ขั้นสูงสุด (Superlative) → เติม -est',
      correct: 'highest',
      wrongs: ['higher', 'high', 'most high'],
      hints: ['มี the นำหน้าและเปรียบเทียบกับภูเขาทั้งโลก (in the world)', 'high เป็นคำสั้น 1 พยางค์ ขั้นสูงสุดเติม -est', 'คำตอบคือ the highest'],
      explanationTh: 'การเปรียบเทียบขั้นสูงสุดใช้ the + adj-est → the highest',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกการเปรียบเทียบ: "This science book is ___ than that comic book." (interesting)',
      visualCueTh: 'interesting มี 3 พยางค์ (คำยาว) → ขั้นกว่าใช้ more + adjective (ห้ามเติม -er!)',
      correct: 'more interesting',
      wrongs: ['interestinger', 'most interesting', 'very interesting'],
      hints: ['มีคำว่า than แปลว่าต้องใช้ขั้นกว่า', 'interesting เป็นคำยาวหลายพยางค์ จึงเติม more ข้างหน้า', 'คำตอบคือ more interesting'],
      explanationTh: 'คำคุณศัพท์ยาว 3 พยางค์ขึ้นไปในขั้นกว่าใช้ more + adjective → more interesting',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกการเปรียบเทียบพิเศษ: "Mint\'s drawing is ___ than mine." (good)',
      visualCueTh: 'good เปลี่ยนรูปพิเศษ: good → better (ขั้นกว่า) → best (ขั้นสูงสุด)',
      correct: 'better',
      wrongs: ['gooder', 'more good', 'best'],
      hints: ['มีคำว่า than = ขั้นกว่า', 'ห้ามใช้ gooder เด็ดขาด! good เปลี่ยนรูปพิเศษ', 'good → better → best คำตอบคือ better'],
      explanationTh: 'รูปขั้นกว่าของ good คือ better (ไม่เติม -er)',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำสันธานเชื่อมประโยค: "I wanted to play outside, ___ it was raining heavily."',
      visualCueTh: 'อยากออกไปเล่น ↔ ฝนตกหนัก (ความหมายขัดแย้งกัน) → ใช้ but',
      correct: 'but',
      wrongs: ['and', 'so', 'or'],
      hints: ['ประโยคหน้ากับประโยคหลังมีใจความขัดแย้งกัน', 'คำเชื่อมที่แปลว่า "แต่" คือ but', 'คำตอบคือ but'],
      explanationTh: 'but (แต่) ใช้เชื่อมประโยคที่มีความหมายขัดแย้งกัน',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกคำสันธานเชื่อมเหตุผล: "He stayed home ___ he had a bad fever."',
      visualCueTh: 'อยู่บ้าน ← เพราะว่ามีไข้สูง (บอกเหตุผล) → ใช้ because',
      correct: 'because',
      wrongs: ['but', 'or', 'so'],
      hints: ['ประโยคหลังอธิบาย "สาเหตุ" ว่าทำไมเขาถึงอยู่บ้าน', 'คำเชื่อมที่แปลว่า "เพราะว่า" คือ because', 'คำตอบคือ because'],
      explanationTh: 'because (เพราะว่า) ใช้เชื่อมเพื่อบอกเหตุผลของประโยคหลัก',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำบุพบทบอกตำแหน่ง: "The bank is ___ the post office and the hospital."',
      visualCueTh: 'มีสถานที่ 2 แห่งเชื่อมด้วย and (A and B) → อยู่ตรงกลางระหว่าง = between',
      correct: 'between',
      wrongs: ['under', 'in', 'on'],
      hints: ['สังเกตโครงสร้าง ___ A and B', 'คำที่แปลว่า "ระหว่าง...และ..." คือ between', 'คำตอบคือ between'],
      explanationTh: 'between ... and ... แปลว่า อยู่ระหว่างสถานที่ 2 แห่ง',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกกริยาช่วย (Modal): "You ___ wear a helmet when you ride a motorbike."',
      visualCueTh: 'เป็นกฎความปลอดภัยที่จำเป็นต้องปฏิบัติ → must / should',
      correct: 'must',
      wrongs: ['can\'t', 'mustn\'t', 'aren\'t'],
      hints: ['การสวมหมวกกันน็อกเป็นสิ่งสำคัญเพื่อความปลอดภัย', 'must แปลว่า ต้อง (ทำตามกฎ)', 'คำตอบคือ must'],
      explanationTh: 'must แปลว่า ต้อง ใช้แสดงความจำเป็นหรือกฎความปลอดภัยที่ต้องปฏิบัติ',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'เลือกกริยาช่วย: "A dolphin ___ swim very fast, but it cannot fly."',
      visualCueTh: 'แสดงความสามารถ (ว่ายน้ำเก่ง) → can',
      correct: 'can',
      wrongs: ['mustn\'t', 'is', 'does'],
      hints: ['ประโยคหลังใบ้ว่า but it cannot fly (แต่บินไม่ได้)', 'ประโยคหน้าจึงต้องแปลว่า "สามารถว่ายน้ำได้เร็วมาก"', 'คำตอบคือ can'],
      explanationTh: 'can แปลว่า สามารถ ใช้บอกความสามารถของคนหรือสัตว์',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำบุพบท: "The cat is hiding ___ the table, so I can only see its tail."',
      visualCueTh: 'ซ่อนอยู่ใต้โต๊ะ → under',
      correct: 'under',
      wrongs: ['between', 'above', 'in'],
      hints: ['แมวชอบมุดไปซ่อนข้างล่างโต๊ะ', 'คำว่า "ใต้" ในภาษาอังกฤษคือ under', 'คำตอบคือ under the table'],
      explanationTh: 'under แปลว่า ใต้ หรือข้างล่าง (under the table = ใต้โต๊ะ)',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'เลือกคำกริยาวิเศษณ์: "Please speak ___ in the library."',
      visualCueTh: 'ขยายกริยา speak (พูดอย่างไร?) → ใช้ Adverb ลงท้ายด้วย -ly',
      correct: 'quietly',
      wrongs: ['quiet', 'loud', 'quick'],
      hints: ['ในห้องสมุดเราควรพูดอย่างเงียบๆ เบาๆ', 'คำขยายกริยา speak ต้องใช้รูป Adverb เติม -ly', 'คำตอบคือ quietly'],
      explanationTh: 'quietly (อย่างเงียบๆ) เป็น Adverb ทำหน้าที่ขยายกริยา speak',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'เลือกคำบุพบท: "We usually go to the beach ___ summer."',
      visualCueTh: 'หน้าชื่อฤดูกาล (summer, winter, spring, autumn) → ใช้ in',
      correct: 'in',
      wrongs: ['on', 'at', 'under'],
      hints: ['summer เป็นชื่อฤดูกาล (ฤดูร้อน)', 'ใช้หลักเดียวกับเดือนและปี คือ in', 'คำตอบคือ in summer'],
      explanationTh: 'ใช้ "in" นำหน้าชื่อฤดูกาล เช่น in summer, in winter',
    },
  ],
  stage_5: [
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'บทสนทนา: A: "Thank you for helping me carry these books."  B: "___"',
      visualCueTh: 'เมื่อมีคนขอบคุณ (Thank you) → ตอบกลับอย่างสุภาพว่า "ด้วยความยินดี"',
      correct: 'You\'re welcome.',
      wrongs: ['I\'m sorry.', 'Goodbye.', 'Yes, I do.'],
      hints: ['A กำลังกล่าวขอบคุณ B', 'คำตอบรับคำขอบคุณมาตรฐานคือ You\'re welcome. / My pleasure.', 'คำตอบคือ You\'re welcome.'],
      explanationTh: 'You\'re welcome. (ด้วยความยินดี / ไม่เป็นไร) เป็นคำตอบรับที่สุภาพเมื่อมีคนกล่าว Thank you',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'บทสนทนา: A: "Excuse me, ___ is the nearest bus stop?"  B: "It\'s next to the bank."',
      visualCueTh: 'คำตอบคือสถานที่ (next to the bank) → คำถามต้องถามว่า "ที่ไหน" (Where)',
      correct: 'where',
      wrongs: ['who', 'when', 'why'],
      hints: ['ดูคำตอบของ B: It\'s next to the bank (อยู่ข้างธนาคาร)', 'ถามสถานที่ต้องใช้ Wh-word ตัวใด?', 'คำตอบคือ where'],
      explanationTh: 'Where ใช้ถามหาสถานที่ สอดคล้องกับคำตอบ next to the bank',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'บทสนทนา: A: "___ is this pencil case?"  B: "It is 85 baht."',
      visualCueTh: 'คำตอบบอกราคา (85 baht) → ถามราคาใช้ How much',
      correct: 'How much',
      wrongs: ['How many', 'How old', 'How tall'],
      hints: ['B ตอบเป็นราคาเงิน 85 บาท', 'การถามราคาสินค้าในภาษาอังกฤษใช้ How much', 'คำตอบคือ How much'],
      explanationTh: 'How much is this...? ใช้ถามราคาสินค้า',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'บทสนทนา: A: "I\'m sorry I broke your ruler."  B: "___ I have another one."',
      visualCueTh: 'เมื่อเพื่อนขอโทษ (I\'m sorry) และเราให้อภัย → ตอบว่า "ไม่เป็นไร"',
      correct: 'Never mind. / That\'s okay.',
      wrongs: ['You\'re welcome.', 'Congratulations!', 'Happy birthday!'],
      hints: ['A กำลังขอโทษและ B บอกว่ามีไม้บรรทัดอีกอัน', 'คำตอบให้อภัยคือ Never mind. / That\'s okay.', 'คำตอบคือ Never mind. / That\'s okay.'],
      explanationTh: 'Never mind. หรือ That\'s okay. ใช้ตอบเมื่อให้อภัยคนที่กล่าวขอโทษ',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'ป้ายประกาศ: หากเห็นป้าย "KEEP OFF THE GRASS" ในสวนสาธารณะ หมายความว่าอย่างไร?',
      visualCueTh: 'keep off = หลีกเลี่ยง / อย่าเหยียบ · grass = สนามหญ้า',
      correct: 'ห้ามเดินลัดหรือเหยียบสนามหญ้า',
      wrongs: ['กรุณารดน้ำสนามหญ้า', 'อนุญาตให้ปิกนิกบนหญ้าได้', 'ห้ามนำสัตว์เลี้ยงเข้าสวน'],
      hints: ['คำว่า grass แปลว่า หญ้า', 'keep off แปลว่า ให้อยู่ห่างจาก / อย่าเข้าไปเหยียบ', 'คำตอบคือ ห้ามเดินลัดหรือเหยียบสนามหญ้า'],
      explanationTh: 'KEEP OFF THE GRASS เป็นป้ายเตือนที่หมายถึง ห้ามเดินเหยียบสนามหญ้า',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'Wh-Question: "___ do you usually go to school?" — "By school bus."',
      visualCueTh: 'คำตอบบอกวิธีการเดินทาง (By school bus) → ถามว่า "อย่างไร" (How)',
      correct: 'How',
      wrongs: ['Who', 'What', 'When'],
      hints: ['By school bus แปลว่า โดยรถโรงเรียน (บอกวิธีเดินทาง)', 'ถามวิธีการใช้ How', 'คำตอบคือ How'],
      explanationTh: 'How ใช้ถามวิธีการหรือการเดินทาง (How do you go to school? — By bus.)',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'บทสนทนา: Waiter: "___?"  Customer: "I\'d like fried rice and orange juice, please."',
      visualCueTh: 'บริกรถามลูกค้าในร้านอาหารว่าต้องการสั่งอะไร',
      correct: 'May I take your order?',
      wrongs: ['How old are you?', 'Where do you live?', 'What time is it?'],
      hints: ['ลูกค้าตอบสั่งข้าวผัดและน้ำส้ม (I\'d like...)', 'บริกรจึงต้องถามรับออเดอร์อาหาร', 'คำตอบคือ May I take your order?'],
      explanationTh: 'May I take your order? (รับอะไรดีครับ/คะ) เป็นประโยคมาตรฐานที่พนักงานร้านอาหารใช้ถามลูกค้า',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'Wh-Question: "___ do you exercise?" — "Three times a week."',
      visualCueTh: 'คำตอบบอกความถี่ (3 ครั้งต่อสัปดาห์) → ถามความถี่ใช้ How often',
      correct: 'How often',
      wrongs: ['How long', 'How far', 'How much'],
      hints: ['Three times a week แปลว่า สัปดาห์ละ 3 ครั้ง (บอกความบ่อย)', 'ถามว่าบ่อยแค่ไหนใช้ How often', 'คำตอบคือ How often'],
      explanationTh: 'How often ใช้ถามความถี่ของกิจกรรม เช่น once a day, three times a week',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'บทสนทนา: A: "What\'s the weather like today?"  B: "___"',
      visualCueTh: 'weather = สภาพอากาศ → คำตอบต้องเกี่ยวกับแดด ฝน ลม ร้อน หนาว',
      correct: 'It\'s sunny and warm.',
      wrongs: ['It\'s half past ten.', 'It\'s a red umbrella.', 'I\'m fine, thank you.'],
      hints: ['คำว่า weather แปลว่า สภาพอากาศ', 'หาตัวเลือกที่บรรยายสภาพอากาศ', 'คำตอบคือ It\'s sunny and warm.'],
      explanationTh: 'What\'s the weather like? ถามสภาพอากาศ จึงตอบว่า It\'s sunny and warm.',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'อ่านข้อความสั้น: "Library Hours: Mon–Fri 8:00–16:30, Sat 9:00–13:00, Closed on Sunday." ข้อใดถูกต้อง?',
      visualCueTh: 'เช็กวันและเวลาให้ตรงข้อความ: Closed on Sunday = ปิดวันอาทิตย์',
      correct: 'Students can visit the library on Saturday morning.',
      wrongs: ['The library is open on Sunday.', 'The library closes at 18:00 on Friday.', 'The library is closed on Monday.'],
      hints: ['วันเสาร์ (Sat) เปิด 9:00–13:00 น. ซึ่งรวมช่วงเช้าด้วย', 'วันอาทิตย์ปิด (Closed on Sunday) และวันศุกร์ปิด 16:30', 'คำตอบคือ Students can visit the library on Saturday morning.'],
      explanationTh: 'ป้ายระบุว่าวันเสาร์เปิด 9:00–13:00 น. ดังนั้นนักเรียนสามารถไปใช้ห้องสมุดในเช้าวันเสาร์ได้',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'บทสนทนา: A: "I won first prize in the math contest!"  B: "___"',
      visualCueTh: 'เพื่อนได้รับรางวัลชนะเลิศ → แสดงความยินดีด้วย (Congratulations!)',
      correct: 'Congratulations! That\'s awesome!',
      wrongs: ['I\'m sorry to hear that.', 'See you yesterday.', 'No, thank you.'],
      hints: ['won first prize แปลว่า ชนะรางวัลที่ 1', 'เมื่อมีข่าวดีควรกล่าวแสดงความยินดี', 'คำตอบคือ Congratulations!'],
      explanationTh: 'Congratulations! ใช้กล่าวแสดงความยินดีเมื่อมีคนประสบความสำเร็จ',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'บทสนทนาในห้องเรียน: หากนักเรียนไม่เข้าใจบทเรียนและอยากให้ครูอธิบายซ้ำ ควรพูดอย่างไรอย่างสุภาพ?',
      visualCueTh: 'ใช้ Could you ... please? เพื่อขอร้องอย่างสุภาพ',
      correct: 'Could you explain that again, please?',
      wrongs: ['Explain it now!', 'I don\'t care.', 'Give me your pen.'],
      hints: ['การขอร้องคุณครูควรใช้คำสุภาพขึ้นต้นด้วย Could you... และลงท้ายด้วย please', 'explain again แปลว่า อธิบายอีกครั้ง', 'คำตอบคือ Could you explain that again, please?'],
      explanationTh: 'Could you explain that again, please? เป็นประโยคขอให้ครูช่วยอธิบายซ้ำอย่างสุภาพ',
    },
    {
      levelTag: 'ฝึกคล่อง',
      promptTh: 'Wh-Question: "___ is your favorite subject?" — "Science, because I love experiments."',
      visualCueTh: 'ถามชื่อวิชาที่ชอบ (สิ่งของ/วิชา) → ใช้ What',
      correct: 'What',
      wrongs: ['Who', 'Where', 'When'],
      hints: ['คำตอบคือชื่อวิชา Science', 'ถามถึงสิ่งของ วิชา หรืออาหารที่ชอบใช้ What', 'คำตอบคือ What is your favorite subject?'],
      explanationTh: 'What ใช้ถามสิ่งของ วิชา หรือข้อมูลทั่วไป (What is your favorite subject?)',
    },
    {
      levelTag: 'ท้าทาย ม.1',
      promptTh: 'อ่านข้อความสั้น: "Ploy gets up at 6:15 a.m. She takes 20 minutes to shower and 15 minutes to eat breakfast." พลอยกินข้าวเช้าเสร็จกี่โมง?',
      visualCueTh: 'บวกเวลาต่อเนื่อง: 6:15 + 20 นาที = 6:35 · 6:35 + 15 นาที = 6:50',
      correct: '6:50 a.m.',
      wrongs: ['6:35 a.m.', '7:00 a.m.', '6:40 a.m.'],
      hints: ['เริ่มตื่นเวลา 6:15 น.', 'อาบน้ำ 20 นาที → 6:35 น.', 'กินข้าวอีก 15 นาที → 6:50 น.'],
      explanationTh: '6:15 + 20 นาที + 15 นาที = 6:50 a.m.',
    },
    {
      levelTag: 'พื้นฐานง่าย',
      promptTh: 'ป้ายสัญลักษณ์: ป้าย "NO LITTERING" ในโรงเรียนเตือนนักเรียนไม่ให้ทำสิ่งใด?',
      visualCueTh: 'litter = ทิ้งขยะเรี่ยราด · No + V-ing = ห้ามทำสิ่งนั้น',
      correct: 'ห้ามทิ้งขยะเรี่ยราด',
      wrongs: ['ห้ามส่งเสียงดัง', 'ห้ามนำอาหารเข้าห้อง', 'ห้ามวิ่งบนบันได'],
      hints: ['คำว่า litter แปลว่า ทิ้งขยะไม่เป็นที่', 'NO LITTERING จึงแปลว่า ห้ามทิ้งขยะเรี่ยราด', 'คำตอบคือ ห้ามทิ้งขยะเรี่ยราด'],
      explanationTh: 'NO LITTERING หมายถึง ห้ามทิ้งขยะเรี่ยราด (ควรทิ้งลงถังขยะ)',
    },
  ],
};

function generateEnglishParametricQuestion(
  stageId: EnglishQuestStageId,
  index: number,
  rng: () => number
): EnglishQuestQuestion {
  const id = `ef_${stageId}_p_${index}`;
  const levelTag: EnglishQuestQuestion['levelTag'] =
    index % 3 === 0 ? 'พื้นฐานง่าย' : index % 3 === 1 ? 'ฝึกคล่อง' : 'ท้าทาย ม.1';

  if (stageId === 'stage_1') {
    const nounCases = [
      { word: 'orange', article: 'an', sound: 'ออ-เรนจ์ (เสียงสระ)', sentence: 'Pim ate ___ orange after lunch.' },
      { word: 'elephant', article: 'an', sound: 'เอล-ลิ-เฟินท์ (เสียงสระ)', sentence: 'We saw ___ elephant at the zoo.' },
      { word: 'igloo', article: 'an', sound: 'อิก-ลู (เสียงสระ)', sentence: 'He drew ___ igloo in art class.' },
      { word: 'ant', article: 'an', sound: 'แอนท์ (เสียงสระ)', sentence: 'There is ___ ant on the sugar jar.' },
      { word: 'egg', article: 'an', sound: 'เอก (เสียงสระ)', sentence: 'My dad boiled ___ egg for breakfast.' },
      { word: 'island', article: 'an', sound: 'ไอ-แลนด์ (เสียงสระ)', sentence: 'They visited ___ island in southern Thailand.' },
      { word: 'uniform', article: 'a', sound: 'ยู-นิ-ฟอร์ม (เสียงพยัญชนะ /j/)', sentence: 'Every student wears ___ uniform to school.' },
      { word: 'European city', article: 'a', sound: 'ยู-โร-เปียน (เสียงพยัญชนะ /j/)', sentence: 'Paris is ___ European city.' },
      { word: 'bicycle', article: 'a', sound: 'ไบ-ซิ-เคิล (เสียงพยัญชนะ)', sentence: 'Ton rides ___ bicycle to the park.' },
      { word: 'hospital', article: 'a', sound: 'ฮอส-พิ-ทัล (เสียงพยัญชนะ /h/)', sentence: 'My aunt works at ___ hospital nearby.' },
      { word: 'octopus', article: 'an', sound: 'ออค-โท-พัส (เสียงสระ)', sentence: 'We watched ___ octopus at the aquarium.' },
      { word: 'artist', article: 'an', sound: 'อาร์-ทิสต์ (เสียงสระ)', sentence: 'Her dream is to become ___ artist.' },
      { word: 'astronaut', article: 'an', sound: 'แอส-โทร-นอท (เสียงสระ)', sentence: 'Beam wants to be ___ astronaut one day.' },
      { word: 'notebook', article: 'a', sound: 'โน้ต-บุ๊ก (เสียงพยัญชนะ)', sentence: 'Please open ___ notebook and write.' },
      { word: 'owl', article: 'an', sound: 'อาวล์ (เสียงสระ)', sentence: 'I heard ___ owl in the tree last night.' },
      { word: 'pencil', article: 'a', sound: 'เพน-ซิล (เสียงพยัญชนะ)', sentence: 'May I borrow ___ pencil, please?' },
    ];
    const item = nounCases[index % nounCases.length]!;
    const { choices, correctIndex } = buildUniqueChoices(rng, item.article, [
      item.article === 'a' ? 'an' : 'a',
      'many',
      'these',
    ]);
    return {
      id,
      stageId,
      levelTag,
      promptTh: `เลือกคำนำหน้านามที่ถูกต้อง: "${item.sentence}"`,
      visualCueTh: `ดูเสียงพยางค์แรกของ "${item.word}" → ออกเสียง ${item.sound}`,
      choices,
      correctIndex,
      hints: [
        `คำหลังช่องว่างคือ "${item.word}" (นามนับได้เอกพจน์ 1 สิ่ง)`,
        `ฟังเสียงขึ้นต้นของคำ: ${item.sound}`,
        `ดังนั้นต้องใช้ "${item.article}" → ${item.article} ${item.word}`,
      ],
      explanationTh: `${item.word} ออกเสียงขึ้นต้นว่า ${item.sound} จึงต้องใช้ "${item.article} ${item.word}"`,
    };
  }

  if (stageId === 'stage_2') {
    const svCases = [
      { subj: 'My teacher', singular: true, v1: 'teach', vs: 'teaches', rest: 'math every morning.' },
      { subj: 'The two puppies', singular: false, v1: 'bark', vs: 'barks', rest: 'at the mailman.' },
      { subj: 'Ploy', singular: true, v1: 'wash', vs: 'washes', rest: 'the dishes after dinner.' },
      { subj: 'My friends', singular: false, v1: 'play', vs: 'plays', rest: 'badminton on Saturday.' },
      { subj: 'Our dog', singular: true, v1: 'sleep', vs: 'sleeps', rest: 'under the sofa every afternoon.' },
      { subj: 'Nok and Bow', singular: false, v1: 'walk', vs: 'walks', rest: 'to the library together.' },
      { subj: 'This train', singular: true, v1: 'leave', vs: 'leaves', rest: 'the station at 7:00 a.m.' },
      { subj: 'Those birds', singular: false, v1: 'sing', vs: 'sings', rest: 'sweetly in the morning.' },
      { subj: 'My grandfather', singular: true, v1: 'water', vs: 'waters', rest: 'his orchid garden daily.' },
      { subj: 'Cats', singular: false, v1: 'climb', vs: 'climbs', rest: 'trees very quickly.' },
      { subj: 'He', singular: true, v1: 'watch', vs: 'watches', rest: 'science videos on weekends.' },
      { subj: 'They', singular: false, v1: 'drink', vs: 'drinks', rest: 'fresh milk every breakfast.' },
      { subj: 'The chef', singular: true, v1: 'mix', vs: 'mixes', rest: 'flour and eggs in a bowl.' },
      { subj: 'You and I', singular: false, v1: 'like', vs: 'likes', rest: 'reading adventure stories.' },
      { subj: 'My sister', singular: true, v1: 'carry', vs: 'carries', rest: 'a heavy backpack to school.' },
      { subj: 'The farmers', singular: false, v1: 'grow', vs: 'grows', rest: 'rice in the rainy season.' },
      { subj: 'Ken', singular: true, v1: 'brush', vs: 'brushes', rest: 'his teeth before bed.' },
      { subj: 'We', singular: false, v1: 'clean', vs: 'cleans', rest: 'our classroom every Friday.' },
      { subj: 'The bus', singular: true, v1: 'stop', vs: 'stops', rest: 'in front of the school gate.' },
      { subj: 'Elephants', singular: false, v1: 'eat', vs: 'eats', rest: 'grass, leaves, and fruit.' },
    ];
    const item = svCases[index % svCases.length]!;
    const correct = item.singular ? item.vs : item.v1;
    const wrongForm = item.singular ? item.v1 : item.vs;
    const { choices, correctIndex } = buildUniqueChoices(rng, correct, [
      wrongForm,
      `${item.v1}ing`,
      `is ${item.v1}`,
    ]);
    return {
      id,
      stageId,
      levelTag,
      promptTh: `เลือกกริยาให้ตรงประธาน (Present Simple): "${item.subj} ___ ${item.rest}"`,
      visualCueTh: item.singular
        ? `ประธาน "${item.subj}" เป็นเอกพจน์ → กริยาต้องเติม s/es/ies`
        : `ประธาน "${item.subj}" เป็นพหูพจน์ → กริยาช่อง 1 ไม่ต้องเติม s`,
      choices,
      correctIndex,
      hints: [
        `เช็กจำนวนประธาน: "${item.subj}" เป็นเอกพจน์หรือพหูพจน์?`,
        item.singular
          ? 'ประธานเอกพจน์บุรุษที่ 3 ใน Present Simple ต้องเติม s/es ที่กริยา'
          : 'ประธานพหูพจน์ใช้กริยาช่อง 1 รูปเดิม ไม่เติม s',
        `คำตอบคือ "${correct}"`,
      ],
      explanationTh: `"${item.subj}" เป็นประธาน${item.singular ? 'เอกพจน์' : 'พหูพจน์'} จึงใช้กริยา "${correct}"`,
    };
  }

  if (stageId === 'stage_3') {
    const tenseCases = [
      { prompt: 'Look! The chef ___ fried noodles right now.', correct: 'is cooking', wrongs: ['cooked', 'cooks', 'will cook'], clue: 'Look! + right now → Present Continuous (is + V-ing)' },
      { prompt: 'My family ___ to Hua Hin last month.', correct: 'traveled', wrongs: ['travel', 'travels', 'will travel'], clue: 'last month → อดีต (Past Simple V.2)' },
      { prompt: 'Tomorrow morning, we ___ a science quiz.', correct: 'will have', wrongs: ['had', 'has', 'having'], clue: 'Tomorrow morning → อนาคต (will + V.1)' },
      { prompt: 'Every Sunday, Ton ___ his grandparents.', correct: 'visits', wrongs: ['visited', 'is visiting', 'will visit'], clue: 'Every Sunday → กิจวัตร (Present Simple)' },
      { prompt: 'Yesterday, she ___ a letter to her pen pal.', correct: 'wrote', wrongs: ['write', 'writes', 'is writing'], clue: 'Yesterday → อดีต ช่อง 2 ของ write คือ wrote' },
      { prompt: 'Listen! The students ___ the national anthem now.', correct: 'are singing', wrongs: ['sang', 'sing', 'will sing'], clue: 'Listen! + now → Present Continuous (are + V-ing)' },
      { prompt: 'Next week, Pim ___ her tenth birthday party.', correct: 'will celebrate', wrongs: ['celebrated', 'celebrates', 'celebrating'], clue: 'Next week → อนาคต (will + V.1)' },
      { prompt: 'Two hours ago, he ___ two glasses of milk.', correct: 'drank', wrongs: ['drink', 'drinks', 'will drink'], clue: 'Two hours ago → อดีต ช่อง 2 ของ drink คือ drank' },
      { prompt: 'My father always ___ coffee before work.', correct: 'drinks', wrongs: ['drank', 'drinking', 'will drink'], clue: 'always → นิสัยประจำวัน (Present Simple)' },
      { prompt: 'Last Friday, our team ___ the football match.', correct: 'won', wrongs: ['win', 'wins', 'is winning'], clue: 'Last Friday → อดีต ช่อง 2 ของ win คือ won' },
      { prompt: 'Be quiet! Grandma ___ in the living room.', correct: 'is sleeping', wrongs: ['slept', 'sleeps', 'will sleep'], clue: 'Be quiet! → กำลังเกิดตอนนี้ (is + V-ing)' },
      { prompt: 'Next year, my brother ___ to Mattayom 1.', correct: 'will move', wrongs: ['moved', 'moves', 'moving'], clue: 'Next year → อนาคต (will + V.1)' },
      { prompt: 'Last night, I ___ all my math homework.', correct: 'finished', wrongs: ['finish', 'finishes', 'will finish'], clue: 'Last night → อดีต (Past Simple V.2)' },
      { prompt: 'The school library ___ at 8:00 a.m. every weekday.', correct: 'opens', wrongs: ['opened', 'is opening', 'will open'], clue: 'every weekday → ตารางประจำ (Present Simple)' },
      { prompt: 'Yesterday evening, Mom ___ some fresh mangoes.', correct: 'bought', wrongs: ['buy', 'buys', 'is buying'], clue: 'Yesterday evening → อดีต ช่อง 2 ของ buy คือ bought' },
      { prompt: 'Right now, the kittens ___ with a ball of yarn.', correct: 'are playing', wrongs: ['played', 'play', 'will play'], clue: 'Right now + kittens (พหูพจน์) → are playing' },
      { prompt: 'In 2020, my uncle ___ a small coffee shop.', correct: 'opened', wrongs: ['opens', 'will open', 'is opening'], clue: 'In 2020 (ปีในอดีต) → Past Simple' },
      { prompt: 'Soon, robots ___ people do more housework.', correct: 'will help', wrongs: ['helped', 'helps', 'helping'], clue: 'Soon (เร็วๆ นี้ในอนาคต) → will + V.1' },
      { prompt: 'Last Sunday, we ___ at a noodle shop near the temple.', correct: 'ate', wrongs: ['eat', 'eats', 'are eating'], clue: 'Last Sunday → อดีต ช่อง 2 ของ eat คือ ate' },
      { prompt: 'Look at the clock! The movie ___ in five minutes.', correct: 'will start', wrongs: ['started', 'starting', 'was starting'], clue: 'in five minutes (อีก 5 นาทีข้างหน้า) → will + V.1' },
    ];
    const item = tenseCases[index % tenseCases.length]!;
    const { choices, correctIndex } = buildUniqueChoices(rng, item.correct, item.wrongs);
    return {
      id,
      stageId,
      levelTag,
      promptTh: `เลือกกริยาให้ตรงกาลเวลา: "${item.prompt}"`,
      visualCueTh: item.clue,
      choices,
      correctIndex,
      hints: [
        'หาคำบอกเวลา (Time Marker) ในประโยคก่อนเป็นอันดับแรก',
        item.clue,
        `คำตอบที่ถูกต้องคือ "${item.correct}"`,
      ],
      explanationTh: `${item.clue} ดังนั้นคำตอบคือ "${item.correct}"`,
    };
  }

  if (stageId === 'stage_4') {
    const prepCompCases = [
      { prompt: 'School begins ___ 7:45 a.m. every day.', correct: 'at', wrongs: ['on', 'in', 'under'], cue: 'เวลาตามนาฬิกา → ใช้ at' },
      { prompt: 'Children\'s Day in Thailand is ___ January.', correct: 'in', wrongs: ['on', 'at', 'under'], cue: 'ชื่อเดือน (ไม่มีวันที่) → ใช้ in' },
      { prompt: 'We will have a picnic ___ Sunday.', correct: 'on', wrongs: ['in', 'at', 'by'], cue: 'ชื่อวันในสัปดาห์ → ใช้ on' },
      { prompt: 'A giraffe is ___ than a zebra.', correct: 'taller', wrongs: ['tall', 'tallest', 'more tall'], cue: 'มี than + คำสั้น 1 พยางค์ → เติม -er' },
      { prompt: 'A cheetah is the ___ land animal in the world.', correct: 'fastest', wrongs: ['faster', 'fast', 'more fast'], cue: 'the ___ in the world → ขั้นสูงสุดเติม -est' },
      { prompt: 'This puzzle is ___ than the first one.', correct: 'easier', wrongs: ['easy', 'easiest', 'more easy'], cue: 'easy ลงท้าย y → เปลี่ยน y เป็น ier (easier)' },
      { prompt: 'Gold is ___ than silver.', correct: 'more expensive', wrongs: ['expensiver', 'most expensive', 'expensive'], cue: 'expensive คำยาวหลายพยางค์ + than → more expensive' },
      { prompt: 'Today is the ___ day of the year!', correct: 'hottest', wrongs: ['hotter', 'hot', 'most hot'], cue: 'the ___ of the year → ขั้นสูงสุด (hottest)' },
      { prompt: 'I like apples ___ bananas.', correct: 'and', wrongs: ['but', 'because', 'or'], cue: 'คล้อยตามกันทั้งสองอย่าง → ใช้ and' },
      { prompt: 'Do you want tea ___ orange juice?', correct: 'or', wrongs: ['because', 'but', 'so'], cue: 'ให้เลือกอย่างใดอย่างหนึ่ง → ใช้ or' },
      { prompt: 'It was cold, ___ I put on my jacket.', correct: 'so', wrongs: ['because', 'but', 'or'], cue: 'เหตุ → ผลลัพธ์ (ดังนั้น) → ใช้ so' },
      { prompt: 'The picture hangs ___ the wall.', correct: 'on', wrongs: ['in', 'under', 'between'], cue: 'ติดอยู่บนพื้นผิวผนัง → on the wall' },
      { prompt: 'My keys are ___ my school bag.', correct: 'in', wrongs: ['on', 'between', 'above'], cue: 'อยู่ข้างในพื้นที่ปิด → in my school bag' },
      { prompt: 'You ___ run near the swimming pool. It is slippery!', correct: 'mustn\'t', wrongs: ['must', 'can', 'should'], cue: 'ข้อห้ามเพื่อความปลอดภัย (ห้ามวิ่ง) → mustn\'t' },
      { prompt: 'She runs very ___. She won the 100-meter race.', correct: 'fast', wrongs: ['fastly', 'slow', 'slowly'], cue: 'fast เป็นทั้ง Adj และ Adv รูปเดิม (ห้ามเติม -ly!)' },
      { prompt: 'Thailand celebrates Songkran ___ April 13th.', correct: 'on', wrongs: ['in', 'at', 'under'], cue: 'มีวันที่เจาะจง (April 13th) → ใช้ on' },
      { prompt: 'My house is ___ from school than yours.', correct: 'farther', wrongs: ['far', 'farthest', 'more far'], cue: 'far ขั้นกว่าเปลี่ยนรูปเป็น farther / further' },
      { prompt: 'You look tired. You ___ go to bed early tonight.', correct: 'should', wrongs: ['mustn\'t', 'can\'t', 'aren\'t'], cue: 'คำแนะนำอย่างสุภาพ (ควรจะ) → should' },
      { prompt: 'The dog jumped ___ the low fence.', correct: 'over', wrongs: ['in', 'between', 'under'], cue: 'กระโดดข้ามรั้ว → over the fence' },
      { prompt: 'He finished the test ___ because he studied hard.', correct: 'easily', wrongs: ['easy', 'easier', 'easiest'], cue: 'ขยายกริยา finished → Adverb: easily' },
    ];
    const item = prepCompCases[index % prepCompCases.length]!;
    const { choices, correctIndex } = buildUniqueChoices(rng, item.correct, item.wrongs);
    return {
      id,
      stageId,
      levelTag,
      promptTh: `เติมคำให้ประโยคสมบูรณ์: "${item.prompt}"`,
      visualCueTh: item.cue,
      choices,
      correctIndex,
      hints: [
        'สังเกตคำรอบช่องว่าง (เวลา สถานที่ than หรือความหมายเชื่อมประโยค)',
        item.cue,
        `คำตอบที่ถูกต้องคือ "${item.correct}"`,
      ],
      explanationTh: `${item.cue} จึงเลือก "${item.correct}"`,
    };
  }

  // stage_5: Wh-Questions, Vocabulary in Context, Polite Conversation
  const convCases = [
    { prompt: 'A: "___ is that tall man?"  B: "He is my math teacher."', correct: 'Who', wrongs: ['Where', 'When', 'What'], cue: 'คำตอบเป็นบุคคล (my math teacher) → ใช้ Who' },
    { prompt: 'A: "___ does the train arrive?"  B: "At 10:30 a.m."', correct: 'When', wrongs: ['Who', 'Where', 'Why'], cue: 'คำตอบเป็นเวลา (At 10:30 a.m.) → ใช้ When' },
    { prompt: 'A: "___ are you smiling?"  B: "Because I got a full score!"', correct: 'Why', wrongs: ['Where', 'Who', 'Which'], cue: 'คำตอบขึ้นต้นด้วย Because → คำถามต้องใช้ Why' },
    { prompt: 'A: "___ is your sister?"  B: "She is twelve years old."', correct: 'How old', wrongs: ['How much', 'How far', 'How many'], cue: 'คำตอบบอกอายุ (twelve years old) → ใช้ How old' },
    { prompt: 'A: "___ colour do you prefer, blue or green?"  B: "Green, please."', correct: 'Which', wrongs: ['Who', 'When', 'Where'], cue: 'มีตัวเลือกจำกัดให้เลือก (blue or green) → ใช้ Which' },
    { prompt: 'A: "Nice to meet you, Suda."  B: "___"', correct: 'Nice to meet you, too.', wrongs: ['Goodbye.', 'I am ten.', 'Here you are.'], cue: 'ทักทายเมื่อรู้จักกันครั้งแรก → ตอบ Nice to meet you, too.' },
    { prompt: 'A: "Could you pass me the salt, please?"  B: "___"', correct: 'Sure, here you are.', wrongs: ['Yes, I am.', 'No, it isn\'t.', 'You\'re welcome.'], cue: 'เวลายื่นของให้ตามคำขอ → พูดว่า Sure, here you are.' },
    { prompt: 'A: "What does your father do?"  B: "___"', correct: 'He is a firefighter.', wrongs: ['He is reading.', 'He is at home.', 'He is forty.'], cue: 'What does ... do? ใช้ถาม "อาชีพ"' },
    { prompt: 'A: "I have a terrible toothache."  B: "You should see a ___."', correct: 'dentist', wrongs: ['pilot', 'baker', 'postman'], cue: 'toothache = ปวดฟัน → ต้องไปหาทันตแพทย์ (dentist)' },
    { prompt: 'We borrow storybooks and study quietly in the ___.', correct: 'library', wrongs: ['stadium', 'airport', 'bakery'], cue: 'สถานที่ยืมหนังสือและอ่านหนังสือเงียบๆ → library' },
    { prompt: 'A person who flies an airplane is called a ___.', correct: 'pilot', wrongs: ['nurse', 'farmer', 'chef'], cue: 'นักบิน → pilot' },
    { prompt: 'Sign: "SILENCE PLEASE" is most likely found in a ___.', correct: 'hospital or library', wrongs: ['football stadium', 'playground', 'night market'], cue: 'SILENCE PLEASE = กรุณางดใช้เสียง' },
    { prompt: 'A: "Would you like some iced water?"  B: "___ I\'m very thirsty."', correct: 'Yes, please.', wrongs: ['No, I don\'t.', 'Never mind.', 'See you soon.'], cue: 'ตอบรับข้อเสนออย่างสุภาพ → Yes, please.' },
    { prompt: 'A: "What time is it?"  B: "It is a quarter past eight." ตรงกับเวลาใด?', correct: '8:15', wrongs: ['8:45', '8:30', '7:45'], cue: 'a quarter = 15 นาที · past eight = ผ่าน 8 โมงมา 15 นาที → 8:15' },
    { prompt: 'A: "How do you feel before a big exam?"  B: "A little ___, so I practice every day."', correct: 'nervous', wrongs: ['delicious', 'heavy', 'square'], cue: 'ความรู้สึกตื่นเต้นประหม่าก่อนสอบ → nervous' },
    { prompt: 'Sign: "DO NOT FEED THE ANIMALS" is usually seen at the ___.', correct: 'zoo', wrongs: ['post office', 'cinema', 'pharmacy'], cue: 'ห้ามให้อาหารสัตว์ → มักพบในสวนสัตว์ (zoo)' },
    { prompt: 'We buy medicine when we are sick at the ___.', correct: 'pharmacy / drugstore', wrongs: ['bookshop', 'bakery', 'museum'], cue: 'ร้านขายยา → pharmacy / drugstore' },
    { prompt: 'A: "Let\'s go cycling this afternoon!"  B: "___"', correct: 'That\'s a great idea!', wrongs: ['You\'re welcome.', 'I\'m ten years old.', 'It\'s on Monday.'], cue: 'ตอบรับคำชวนอย่างกระตือรือร้น → That\'s a great idea!' },
    { prompt: 'A: "See you tomorrow!"  B: "___"', correct: 'See you! Take care.', wrongs: ['Nice to meet you.', 'Here you are.', 'Yes, please.'], cue: 'กล่าวลาเพื่อน → ตอบกลับว่า See you! Take care.' },
    { prompt: 'Reading: "Beam likes math and science, but he dislikes waking up early." ข้อใดถูกต้อง?', correct: 'Beam enjoys studying science.', wrongs: ['Beam loves waking up at 5 a.m.', 'Beam hates math.', 'Beam never goes to school.'], cue: 'likes = ชอบ (enjoys) · dislikes = ไม่ชอบ' },
  ];
  const item = convCases[index % convCases.length]!;
  const { choices, correctIndex } = buildUniqueChoices(rng, item.correct, item.wrongs);
  return {
    id,
    stageId,
    levelTag,
    promptTh: item.prompt,
    visualCueTh: item.cue,
    choices,
    correctIndex,
    hints: [
      'อ่านคีย์เวิร์ดบริบทในประโยคคำถามหรือคำตอบให้ครบก่อนเลือก',
      item.cue,
      `คำตอบที่เหมาะสมที่สุดคือ "${item.correct}"`,
    ],
    explanationTh: `${item.cue} ดังนั้นคำตอบคือ "${item.correct}"`,
  };
}

export function buildEnglishStageQuestions(
  stageId: EnglishQuestStageId,
  count: FunLabQuestionCount,
  seed = 1,
  gradeLevel?: FunLabGradeLevel | string | null
): EnglishQuestQuestion[] {
  if (normalizeFunLabGradeLevel(gradeLevel) === 'P4') {
    return buildP4EnglishStageQuestions(stageId, count, seed);
  }
  const stageMeta = ENGLISH_QUEST_STAGES.find((s) => s.id === stageId);
  if (!stageMeta) return [];
  const base = stageMeta.questions.map((q) => ({ ...q }));
  if (count <= base.length) return base.slice(0, count);

  const rng = createRng(`english:${stageId}:${seed}`);
  const result: EnglishQuestQuestion[] = [...base];
  const seenPrompts = new Set(result.map((q) => q.promptTh));

  const curatedPool = shuffleWithRng(rng, ENGLISH_EXTRA_BANK[coreStageId(stageId)] ?? []);
  for (let i = 0; i < curatedPool.length && result.length < count; i += 1) {
    const item = curatedPool[i]!;
    if (seenPrompts.has(item.promptTh)) continue;
    seenPrompts.add(item.promptTh);
    const { choices, correctIndex } = buildUniqueChoices(rng, item.correct, [...item.wrongs]);
    result.push({
      id: `ef_${stageId}_c_${i + 1}`,
      stageId,
      levelTag: item.levelTag,
      promptTh: item.promptTh,
      visualCueTh: item.visualCueTh,
      choices,
      correctIndex,
      hints: item.hints,
      explanationTh: item.explanationTh,
    });
  }

  let pIdx = 0;
  let safety = 0;
  while (result.length < count && safety < 200) {
    safety += 1;
    const generated = generateEnglishParametricQuestion(coreStageId(stageId), pIdx, rng);
    const candidate = { ...generated, id: `ef_${stageId}_p_${pIdx}`, stageId };
    pIdx += 1;
    if (!seenPrompts.has(candidate.promptTh)) {
      seenPrompts.add(candidate.promptTh);
      result.push(candidate);
    }
  }
  return result;
}
