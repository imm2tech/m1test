import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Difficulty, GradeLevel, ProtectedQuestion, SubjectKey } from '../src/types/exam.ts';
import { upgradeCustomExplanation } from './customExplanationUpgrade.ts';
import {
  runAcademicQualityControlAudit,
  validateSemanticTemplateCompatibility,
} from './academicQcValidator.ts';

interface GeneratedDraft {
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  gradeLevel: GradeLevel;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  hint: string;
  recommendedSeconds: number;
}

const THAI_NAMES = [
  'น้องต้นกล้า',
  'น้องใบบัว',
  'น้องภูมิ',
  'น้องน้ำใส',
  'น้องมินต์',
  'น้องข้าวปั้น',
  'น้องปันปัน',
  'น้องแพรวา',
  'น้องตะวัน',
  'น้องพลอย',
  'น้องก้อง',
  'น้องออมสิน',
  'น้องนิวตัน',
  'น้องใบเตย',
  'น้องพีท',
  'น้องฟ้าใส',
];

const ENG_NAMES = [
  'Nadia',
  'Pim',
  'Tonkla',
  'Mina',
  'Leo',
  'Ploy',
  'Korn',
  'Emma',
  'Beam',
  'Sara',
  'Tawan',
  'Maya',
  'Mint',
  'Namo',
  'Noah',
  'Mali',
];

const DAYS_TH = ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์', 'วันอาทิตย์'];

function randInt(min: number, max: number): number {
  if (max <= min) return min;
  return crypto.randomInt(min, max + 1);
}

function pickOne<T>(arr: readonly T[]): T {
  return arr[crypto.randomInt(0, arr.length)];
}

function pickDistinct<T>(arr: readonly T[], count: number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, Math.min(count, copy.length));
}

function shuffleChoicesWithAnswer(
  correct: string,
  distractors: string[]
): { choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } | null {
  const seen = new Set<string>([correct.trim()]);
  const uniqueDistractors: string[] = [];
  for (const d of distractors) {
    const t = d.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    uniqueDistractors.push(t);
    if (uniqueDistractors.length === 3) break;
  }
  if (uniqueDistractors.length < 3) return null;
  const items = [
    { text: correct.trim(), ok: true },
    { text: uniqueDistractors[0], ok: false },
    { text: uniqueDistractors[1], ok: false },
    { text: uniqueDistractors[2], ok: false },
  ];
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  const correctIndex = items.findIndex((x) => x.ok) as 0 | 1 | 2 | 3;
  return {
    choices: [items[0].text, items[1].text, items[2].text, items[3].text],
    correctIndex,
  };
}

function buildNumericChoices(
  answer: number,
  unit: string,
  offsets: number[]
): { choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } | null {
  const fmt = (n: number) => `${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1)}${unit ? ` ${unit}` : ''}`;
  const distractors: string[] = [];
  const used = new Set<number>([answer]);
  for (const off of offsets) {
    const cand = answer + off;
    if (cand <= 0 || used.has(cand)) continue;
    used.add(cand);
    distractors.push(fmt(cand));
  }
  let fallbackStep = 1;
  while (distractors.length < 3) {
    const cand = answer + fallbackStep;
    if (!used.has(cand)) {
      used.add(cand);
      distractors.push(fmt(cand));
    }
    fallbackStep += 1;
  }
  return shuffleChoicesWithAnswer(fmt(answer), distractors);
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function lcm(a: number, b: number): number {
  return Math.abs(a * b) / gcd(a, b);
}

/* ==================== 1. MATH GENERATOR ==================== */
function generateMathDraft(gradeLevel: GradeLevel, difficulty: Difficulty): GeneratedDraft | null {
  const name = pickOne(THAI_NAMES);
  const templates =
    gradeLevel === 'P4'
      ? [0, 1, 2, 4, 7]
      : gradeLevel === 'P5'
        ? [0, 1, 2, 3, 4, 5, 6, 7]
        : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const tpl = pickOne(templates);

  if (tpl === 0) {
    // Shopping & change (2-step arithmetic)
    const items = [
      ['สมุดโน้ต', 'ดินสอสี'],
      ['หนังสือการ์ตูนความรู้', 'ปากกาเน้นข้อความ'],
      ['กล่องดินสอ', 'ไม้บรรทัด'],
      ['ขนมปังโฮลวีต', 'นมจืดกล่อง'],
      ['แฟ้มเอกสาร', 'ยางลบ'],
    ];
    const [itemA, itemB] = pickOne(items);
    const qtyA = randInt(2, 6);
    const priceA = randInt(12, 45);
    const qtyB = randInt(2, 5);
    const priceB = randInt(8, 30);
    const total = qtyA * priceA + qtyB * priceB;
    const paid = Math.ceil((total + randInt(20, 150)) / 50) * 50;
    const change = paid - total;
    const built = buildNumericChoices(change, 'บาท', [10, -10, 20, -20, 15, 25]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'การบวก ลบ คูณ หารระคน',
      subtopic: 'โจทย์ปัญหาการซื้อขายและเงินทอน',
      difficulty,
      gradeLevel,
      question: `${name}ซื้อ${itemA} ${qtyA} ชิ้น ราคาชิ้นละ ${priceA} บาท และซื้อ${itemB} ${qtyB} ชิ้น ราคาชิ้นละ ${priceB} บาท หากจ่ายธนบัตรรวม ${paid} บาท จะได้รับเงินทอนกี่บาท`,
      ...built,
      explanation: `ค่า${itemA} = ${qtyA} × ${priceA} = ${qtyA * priceA} บาท และค่า${itemB} = ${qtyB} × ${priceB} = ${qtyB * priceB} บาท รวมเป็นเงิน ${total} บาท ดังนั้นได้รับเงินทอน ${paid} − ${total} = ${change} บาท`,
      hint: 'หาผลรวมราคาสินค้าทั้ง 2 ชนิดก่อน แล้วนำไปลบออกจากเงินที่จ่ายไป',
      recommendedSeconds: 55,
    };
  }

  if (tpl === 1) {
    // Rectangle area or perimeter
    const askPerimeter = crypto.randomInt(0, 2) === 0;
    const w = randInt(5, 19);
    const h = randInt(w + 2, w + 15);
    const places = ['แปลงผักสวนครัว', 'สนามหญ้ารูปสี่เหลี่ยมผืนผ้า', 'แผ่นป้ายนิทรรศการ', 'โต๊ะเรียน', 'สระว่ายน้ำจำลอง'];
    const place = pickOne(places);
    const ans = askPerimeter ? 2 * (w + h) : w * h;
    const unit = askPerimeter ? 'เมตร' : 'ตารางเมตร';
    const built = buildNumericChoices(
      ans,
      unit,
      askPerimeter ? [w, -w, 2, -2, 4, 6] : [w, -w, h, -h, 10, -10]
    );
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'เรขาคณิตและการวัด',
      subtopic: askPerimeter ? 'ความยาวรอบรูปสี่เหลี่ยมผืนผ้า' : 'พื้นที่รูปสี่เหลี่ยมผืนผ้า',
      difficulty,
      gradeLevel,
      question: askPerimeter
        ? `${place}กว้าง ${w} เมตร และยาว ${h} เมตร หากต้องการทำรั้วล้อมรอบทั้งหมด 1 รอบ ต้องใช้รั้วยาวกี่เมตร`
        : `${place}กว้าง ${w} เมตร และยาว ${h} เมตร จะมีพื้นที่ทั้งหมดกี่ตารางเมตร`,
      ...built,
      explanation: askPerimeter
        ? `ความยาวรอบรูปสี่เหลี่ยมผืนผ้า = 2 × (กว้าง + ยาว) = 2 × (${w} + ${h}) = ${ans} เมตร`
        : `พื้นที่สี่เหลี่ยมผืนผ้า = กว้าง × ยาว = ${w} × ${h} = ${ans} ตารางเมตร`,
      hint: askPerimeter ? 'ใช้สูตรความยาวรอบรูป = 2 × (กว้าง + ยาว)' : 'ใช้สูตรพื้นที่ = กว้าง × ยาว',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 2) {
    // Fraction of a whole & remainder
    const denom = pickOne([4, 5, 6, 8, 9, 10]);
    const numer = randInt(1, denom - 2);
    const unitVal = randInt(4, 18);
    const total = denom * unitVal;
    const used = numer * unitVal;
    const left = total - used;
    const objects = ['ลูกแก้ว', 'สติกเกอร์', 'ดินสอสี', 'ส้มในตะกร้า', 'หนังสือในชั้น'];
    const obj = pickOne(objects);
    const built = buildNumericChoices(left, 'ชิ้น', [unitVal, -unitVal, used - left || 6, 4, -4, 8]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'เศษส่วน',
      subtopic: 'โจทย์ปัญหาเศษส่วนของจำนวนนับ',
      difficulty,
      gradeLevel,
      question: `${name}มี${obj}ทั้งหมด ${total} ชิ้น แบ่งให้เพื่อนไป ${numer}/${denom} ของที่มีอยู่ทั้งหมด ${name}จะเหลือ${obj}กี่ชิ้น`,
      ...built,
      explanation: `แบ่งให้เพื่อนไป (${numer}/${denom}) × ${total} = ${used} ชิ้น ดังนั้นจะเหลือ ${total} − ${used} = ${left} ชิ้น`,
      hint: `หาจำนวนที่แบ่งออกไปโดยนำ ${total} หารด้วย ${denom} แล้วคูณด้วย ${numer} จากนั้นลบออกจากทั้งหมด`,
      recommendedSeconds: 60,
    };
  }

  if (tpl === 3) {
    // Percentage discount
    const pct = pickOne([10, 15, 20, 25, 30, 40]);
    const baseStep = pct % 20 === 0 ? 50 : 20;
    const price = randInt(4, 25) * baseStep;
    const discount = (price * pct) / 100;
    const finalPrice = price - discount;
    const goods = ['กระเป๋านักเรียน', 'รองเท้าผ้าใบ', 'ชุดอุปกรณ์วาดภาพ', 'พจนานุกรมภาษาอังกฤษ', 'นาฬิกาข้อมือ'];
    const item = pickOne(goods);
    const built = buildNumericChoices(finalPrice, 'บาท', [discount, -20, 20, 40, -40, 50]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'ร้อยละและเปอร์เซ็นต์',
      subtopic: 'การลดราคาสินค้า',
      difficulty,
      gradeLevel,
      question: `ร้านค้าติดป้ายราคา${item}ไว้ ${price} บาท ในช่วงโปรโมชันลดราคา ${pct}% จากราคาป้าย ${name}ต้องจ่ายเงินซื้อกี่บาท`,
      ...built,
      explanation: `ส่วนลด = (${pct}/100) × ${price} = ${discount} บาท ดังนั้นต้องจ่ายเงิน ${price} − ${discount} = ${finalPrice} บาท`,
      hint: `คิดส่วนลด ${pct}% ของ ${price} บาทก่อน แล้วนำไปลบออกจากราคาเต็ม`,
      recommendedSeconds: 60,
    };
  }

  if (tpl === 4) {
    // Average (ค่าเฉลี่ย)
    const n = randInt(4, 5);
    const avg = randInt(68, 92);
    const sum = avg * n;
    const scores: number[] = [];
    let partial = 0;
    for (let i = 0; i < n - 1; i += 1) {
      const s = avg + randInt(-9, 9);
      scores.push(s);
      partial += s;
    }
    const missing = sum - partial;
    if (missing < 40 || missing > 100) return null;
    const built = buildNumericChoices(missing, 'คะแนน', [2, -2, 4, -4, 5, -5]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'สถิติและค่าเฉลี่ย',
      subtopic: 'การหาค่าเฉลี่ยเลขคณิต',
      difficulty,
      gradeLevel,
      question: `${name}สอบเก็บคะแนนคณิตศาสตร์ ${n} ครั้ง ได้คะแนนเฉลี่ย ${avg} คะแนน หาก ${n - 1} ครั้งแรกได้คะแนน ${scores.join(', ')} คะแนน ตามลำดับ การสอบครั้งสุดท้ายได้กี่คะแนน`,
      ...built,
      explanation: `ผลรวมคะแนนทั้ง ${n} ครั้ง = ${avg} × ${n} = ${sum} คะแนน ผลรวม ${n - 1} ครั้งแรก = ${partial} คะแนน ดังนั้นครั้งสุดท้ายได้ ${sum} − ${partial} = ${missing} คะแนน`,
      hint: 'นำค่าเฉลี่ยคูณจำนวนครั้งทั้งหมด เพื่อหาผลรวมคะแนนทั้งหมดก่อน',
      recommendedSeconds: 65,
    };
  }

  if (tpl === 5) {
    // Speed, distance, time
    const speed = pickOne([40, 45, 50, 55, 60, 65, 70, 75, 80, 90]);
    const hours = randInt(2, 5);
    const extraHalf = crypto.randomInt(0, 2) === 1 && speed % 2 === 0;
    const dist = extraHalf ? speed * hours + speed / 2 : speed * hours;
    const timeText = extraHalf ? `${hours} ชั่วโมง 30 นาที` : `${hours} ชั่วโมง`;
    const vehicles = ['รถโดยสารปรับอากาศ', 'รถไฟความเร็วปานกลาง', 'รถยนต์ของครอบครัว', 'รถตู้ทัศนศึกษา'];
    const vehicle = pickOne(vehicles);
    const built = buildNumericChoices(dist, 'กิโลเมตร', [20, -20, 30, -30, 15, 25]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'อัตราเร็ว ระยะทาง และเวลา',
      subtopic: 'การคำนวณระยะทาง',
      difficulty,
      gradeLevel,
      question: `${vehicle}แล่นด้วยอัตราเร็วเฉลี่ย ${speed} กิโลเมตรต่อชั่วโมง เป็นเวลา ${timeText} จะแล่นได้ระยะทางทั้งหมดกี่กิโลเมตร`,
      ...built,
      explanation: `ระยะทาง = อัตราเร็ว × เวลา = ${speed} × ${extraHalf ? `${hours}.5` : hours} = ${dist} กิโลเมตร`,
      hint: 'ใช้ความสัมพันธ์ ระยะทาง = อัตราเร็ว × เวลา (30 นาที เท่ากับ 0.5 ชั่วโมง)',
      recommendedSeconds: 60,
    };
  }

  if (tpl === 6) {
    // Ratio sharing
    const a = randInt(2, 5);
    let b = randInt(2, 7);
    if (a === b) b += 1;
    const g = gcd(a, b);
    const ra = a / g;
    const rb = b / g;
    const partVal = randInt(6, 20);
    const total = (ra + rb) * partVal;
    const ans = rb * partVal;
    const [p1, p2] = pickDistinct(THAI_NAMES, 2);
    const built = buildNumericChoices(ans, 'บาท', [partVal, -partVal, ra * partVal - ans || 12, 10, -10]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'อัตราส่วนและมาตราส่วน',
      subtopic: 'การแบ่งจำนวนตามอัตราส่วน',
      difficulty,
      gradeLevel,
      question: `แบ่งเงินรางวัล ${total} บาท ให้${p1}และ${p2}ในอัตราส่วน ${ra} : ${rb} ตามลำดับ ${p2}จะได้รับเงินกี่บาท`,
      ...built,
      explanation: `จำนวนส่วนทั้งหมด = ${ra} + ${rb} = ${ra + rb} ส่วน ค่าของ 1 ส่วน = ${total} ÷ ${ra + rb} = ${partVal} บาท ดังนั้น${p2}ได้ ${rb} × ${partVal} = ${ans} บาท`,
      hint: `รวมจำนวนส่วนทั้งหมด (${ra} + ${rb}) แล้วหารเงินทั้งหมดเพื่อหาค่า 1 ส่วน`,
      recommendedSeconds: 65,
    };
  }

  if (tpl === 7) {
    // Triangle interior angles
    const a1 = randInt(28, 75);
    const a2 = randInt(30, 82);
    const a3 = 180 - a1 - a2;
    if (a3 <= 15) return null;
    const built = buildNumericChoices(a3, 'องศา', [5, -5, 10, -10, 15, 20]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'รูปเรขาคณิตและมุม',
      subtopic: 'ผลรวมมุมภายในรูปสามเหลี่ยม',
      difficulty,
      gradeLevel,
      question: `รูปสามเหลี่ยม ABC มีขนาดของมุม A เท่ากับ ${a1} องศา และมุม B เท่ากับ ${a2} องศา มุม C จะมีขนาดกี่องศา`,
      ...built,
      explanation: `ผลรวมมุมภายในของรูปสามเหลี่ยมเท่ากับ 180 องศา ดังนั้น มุม C = 180 − (${a1} + ${a2}) = ${a3} องศา`,
      hint: 'มุมภายในทั้ง 3 มุมของรูปสามเหลี่ยมรวมกันได้ 180 องศาเสมอ',
      recommendedSeconds: 45,
    };
  }

  if (tpl === 8) {
    // LCM scheduling (P6)
    const pairs: Array<[number, number]> = [
      [4, 6],
      [6, 8],
      [6, 9],
      [8, 12],
      [9, 12],
      [10, 15],
      [12, 15],
      [12, 18],
      [14, 21],
      [15, 20],
    ];
    const [m1, m2] = pickOne(pairs);
    const ans = lcm(m1, m2);
    const events = [
      ['รถเมล์สาย A', 'รถเมล์สาย B', 'ออกจากท่ารถพร้อมกันอีกครั้ง'],
      ['หลอดไฟสีฟ้า', 'หลอดไฟสีเหลือง', 'กะพริบพร้อมกันอีกครั้ง'],
      ['กริ่งอาคาร 1', 'กริ่งอาคาร 2', 'ดังพร้อมกันอีกครั้ง'],
    ];
    const [e1, e2, act] = pickOne(events);
    const built = buildNumericChoices(ans, 'นาที', [m1, -m1, m2, 6, -6, 12]);
    if (!built) return null;
    return {
      subject: 'math',
      topic: 'ห.ร.ม. และ ค.ร.น.',
      subtopic: 'โจทย์ปัญหา ค.ร.น.',
      difficulty,
      gradeLevel,
      question: `${e1}ทำงานทุกๆ ${m1} นาที ส่วน${e2}ทำงานทุกๆ ${m2} นาที หากเริ่มต้นพร้อมกันในเวลา 08.00 น. อีกอย่างน้อยกี่นาทีทั้งสองจึงจะ${act}`,
      ...built,
      explanation: `หาตัวคูณร่วมน้อย (ค.ร.น.) ของ ${m1} และ ${m2} จะได้เท่ากับ ${ans} นาที`,
      hint: 'เหตุการณ์ที่กลับมาเกิดพร้อมกันอีกครั้ง ใช้การหา ค.ร.น. ของช่วงเวลาทั้งสอง',
      recommendedSeconds: 65,
    };
  }

  // Linear equation / number riddle
  const x = randInt(7, 29);
  const mult = randInt(2, 5);
  const add = randInt(4, 25);
  const rhs = mult * x + add;
  const built = buildNumericChoices(x, '', [1, -1, 2, -2, 3, -3]);
  if (!built) return null;
  return {
    subject: 'math',
    topic: 'สมการและการแก้ปัญหา',
    subtopic: 'การแก้สมการเชิงเส้นตัวแปรเดียว',
    difficulty,
    gradeLevel,
    question: `จำนวนหนึ่งเมื่อนำมาคูณด้วย ${mult} แล้วบวกเพิ่มอีก ${add} จะได้ผลลัพธ์เท่ากับ ${rhs} จำนวนนั้นคือข้อใด`,
    ...built,
    explanation: `ตั้งสมการ ${mult}x + ${add} = ${rhs} จะได้ ${mult}x = ${rhs - add} ดังนั้น x = ${rhs - add} ÷ ${mult} = ${x}`,
    hint: `แก้ย้อนกลับโดยนำ ${rhs} ลบด้วย ${add} ก่อน แล้วจึงหารด้วย ${mult}`,
    recommendedSeconds: 60,
  };
}

/* ==================== 2. SCIENCE GENERATOR ==================== */
function generateScienceDraft(gradeLevel: GradeLevel, difficulty: Difficulty): GeneratedDraft | null {
  const tpl = crypto.randomInt(0, 6);
  const name = pickOne(THAI_NAMES);

  if (tpl === 0) {
    // Net force (แรงลัพธ์)
    const fRight = randInt(8, 35);
    const fLeft = randInt(3, fRight - 2);
    const net = fRight - fLeft;
    const sameDir = crypto.randomInt(0, 2) === 0;
    const finalAns = sameDir ? fRight + fLeft : net;
    const objects = ['กล่องไม้', 'รถเข็นของ', 'ลังหนังสือ', 'โต๊ะทดลอง'];
    const obj = pickOne(objects);
    const dirRight = sameDir
      ? `ออกแรงผลัก${obj}ไปทางขวาพร้อมกันด้วยแรง ${fRight} นิวตัน และ ${fLeft} นิวตัน`
      : `ดึง${obj}ไปทางขวาด้วยแรง ${fRight} นิวตัน ขณะที่อีกคนดึงไปทางซ้ายด้วยแรง ${fLeft} นิวตัน`;
    const built = buildNumericChoices(finalAns, 'นิวตัน', [2, -2, sameDir ? -2 * fLeft : 2 * fLeft, 4, -4, 5]);
    if (!built) return null;
    return {
      subject: 'science',
      topic: 'แรงและการเคลื่อนที่',
      subtopic: 'การหาแรงลัพธ์',
      difficulty,
      gradeLevel,
      question: `ในการทดลองเรื่องแรง ${name}และเพื่อน${dirRight} แรงลัพธ์ที่กระทำต่อ${obj}มีขนาดกี่นิวตัน`,
      ...built,
      explanation: sameDir
        ? `แรงทั้งสองมีทิศทางเดียวกัน จึงนำขนาดแรงมาบวกกัน: ${fRight} + ${fLeft} = ${finalAns} นิวตัน (ไปทางขวา)`
        : `แรงทั้งสองมีทิศทางตรงข้ามกัน จึงนำขนาดแรงมาลบกัน: ${fRight} − ${fLeft} = ${finalAns} นิวตัน (ไปทางขวา)`,
      hint: 'แรงทิศทางเดียวกันให้นำมาบวกกัน แรงทิศทางตรงข้ามกันให้นำมาลบกัน',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 1) {
    // State of matter at given temperature
    const substances = [
      { name: 'สาร A', mp: randInt(-10, 5), bp: randInt(75, 110) },
      { name: 'สาร B', mp: randInt(15, 35), bp: randInt(95, 140) },
      { name: 'สาร C', mp: randInt(40, 65), bp: randInt(130, 180) },
    ];
    const sub = pickOne(substances);
    const modeState = crypto.randomInt(0, 3); // 0 solid, 1 liquid, 2 gas
    const testTemp =
      modeState === 0
        ? sub.mp - randInt(5, 15)
        : modeState === 1
          ? Math.floor((sub.mp + sub.bp) / 2)
          : sub.bp + randInt(10, 25);
    const correctState = modeState === 0 ? 'ของแข็ง' : modeState === 1 ? 'ของเหลว' : 'แก๊ส';
    const built = shuffleChoicesWithAnswer(correctState, ['ของแข็ง', 'ของเหลว', 'แก๊ส', 'พลาสมา']);
    if (!built) return null;
    return {
      subject: 'science',
      topic: 'สสารและสมบัติของสาร',
      subtopic: 'การเปลี่ยนสถานะตามอุณหภูมิ',
      difficulty,
      gradeLevel,
      question: `กำหนดให้ ${sub.name} มีจุดหลอมเหลว ${sub.mp} °C และมีจุดเดือด ${sub.bp} °C ที่อุณหภูมิ ${testTemp} °C ${sub.name} จะอยู่ในสถานะใด`,
      ...built,
      explanation: `อุณหภูมิต่ำกว่าจุดหลอมเหลว (${sub.mp} °C) เป็นของแข็ง อยู่ระหว่างจุดหลอมเหลวกับจุดเดือด (${sub.mp}–${sub.bp} °C) เป็นของเหลว และสูงกว่าจุดเดือด (${sub.bp} °C) เป็นแก๊ส ที่ ${testTemp} °C จึงเป็น${correctState}`,
      hint: 'เปรียบเทียบอุณหภูมิที่โจทย์ถามกับช่วงจุดหลอมเหลวและจุดเดือดของสาร',
      recommendedSeconds: 55,
    };
  }

  if (tpl === 2) {
    // Food chain impact
    const chains = [
      ['ต้นข้าว', 'ตั๊กแตน', 'กบ', 'งู'],
      ['สาหร่ายน้ำจืด', 'ลูกน้ำ', 'ปลาหางนกยูง', 'นกกระยาง'],
      ['หญ้า', 'กระต่าย', 'สุนัขจิ้งจอก', 'อินทรี'],
      ['ผักกาด', 'หนอนผีเสื้อ', 'นกกระจอก', 'เหยี่ยว'],
      ['แพลงก์ตอนพืช', 'กุ้งฝอย', 'ปลาช่อน', 'นาก'],
    ];
    const [producer, c1, c2, c3] = pickOne(chains);
    const askType = crypto.randomInt(0, 2);
    const question =
      askType === 0
        ? `ในโซ่อาหาร "${producer} → ${c1} → ${c2} → ${c3}" หาก${c2}ลดจำนวนลงอย่างรวดเร็ว เหตุการณ์ใดมีแนวโน้มเกิดขึ้นมากที่สุด`
        : `ในโซ่อาหาร "${producer} → ${c1} → ${c2} → ${c3}" สิ่งมีชีวิตใดทำหน้าที่เป็นผู้ผลิต (Producer) ที่สร้างอาหารเองได้ด้วยการสังเคราะห์ด้วยแสง`;
    const correct =
      askType === 0
        ? `${c1}เพิ่มจำนวนมากขึ้น และ${c3}ขาดแคลนอาหารจนลดจำนวนลง`
        : producer;
    const distractors =
      askType === 0
        ? [
            `${c1}ลดจำนวนลง และ${c3}เพิ่มจำนวนขึ้นอย่างรวดเร็ว`,
            `${producer}เพิ่มจำนวนขึ้นมาก และ${c1}สูญพันธุ์ทันที`,
            `ไม่มีผลกระทบต่อสิ่งมีชีวิตอื่นในโซ่อาหารเลย`,
          ]
        : [c1, c2, c3];
    const built = shuffleChoicesWithAnswer(correct, distractors);
    if (!built) return null;
    return {
      subject: 'science',
      topic: 'ระบบนิเวศและสิ่งแวดล้อม',
      subtopic: 'โซ่อาหารและความสัมพันธ์ของสิ่งมีชีวิต',
      difficulty,
      gradeLevel,
      question,
      ...built,
      explanation:
        askType === 0
          ? `เมื่อ${c2}ซึ่งกิน${c1}ลดลง ${c1}จะมีผู้ล่าน้อยลงจึงเพิ่มจำนวนขึ้น ส่วน${c3}ซึ่งกิน${c2}เป็นอาหารจะขาดแคลนอาหารและลดจำนวนลง`
          : `${producer}เป็นพืชหรือสิ่งมีชีวิตที่มีคลอโรฟิลล์ สามารถสร้างอาหารเองได้จึงเป็นผู้ผลิตในโซ่อาหาร`,
      hint: 'สังเกตทิศทางลูกศรในโซ่อาหาร: หัวลูกศรชี้ไปยังผู้บริโภค (ผู้กิน)',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 3) {
    // Electrical conductors & insulators
    const conductors = ['ลวดทองแดง', 'ตะปูเหล็ก', 'ช้อนอะลูมิเนียม', 'ไส้ดินสอแกรไฟต์', 'เหรียญโลหะ'];
    const insulators = ['ไม้บรรทัดพลาสติก', 'ยางลบ', 'แท่งไม้แห้ง', 'หลอดแก้ว', 'เชือกฝ้ายแห้ง', 'แผ่นโฟม'];
    const askConduct = crypto.randomInt(0, 2) === 0;
    const target = askConduct ? pickOne(conductors) : pickOne(insulators);
    const others = askConduct ? pickDistinct(insulators, 3) : pickDistinct(conductors, 3);
    const built = shuffleChoicesWithAnswer(target, others);
    if (!built) return null;
    return {
      subject: 'science',
      topic: 'ไฟฟ้าและวงจรไฟฟ้า',
      subtopic: 'ตัวนำไฟฟ้าและฉนวนไฟฟ้า',
      difficulty,
      gradeLevel,
      question: askConduct
        ? `${name}ต่อวงจรไฟฟ้าอย่างง่ายที่มีถ่านไฟฉาย สายไฟ และหลอดไฟ หากนำวัสดุใดมาต่อคั่นในวงจรแล้วหลอดไฟจะสว่าง`
        : `ในการทดสอบสมบัติการนำไฟฟ้าของวัสดุ 4 ชนิด วัสดุใดเป็นฉนวนไฟฟ้าที่ทำให้หลอดไฟในวงจรไม่สว่าง`,
      ...built,
      explanation: askConduct
        ? `${target}เป็นตัวนำไฟฟ้า ยอมให้กระแสไฟฟ้าไหลผ่านได้ครบวงจร หลอดไฟจึงสว่าง ส่วนตัวเลือกอื่นเป็นฉนวนไฟฟ้า`
        : `${target}เป็นฉนวนไฟฟ้า ไม่ยอมให้กระแสไฟฟ้าไหลผ่าน หลอดไฟจึงไม่สว่าง ส่วนตัวเลือกอื่นเป็นตัวนำไฟฟ้า`,
      hint: 'โลหะและแกรไฟต์นำไฟฟ้าได้ ส่วนพลาสติก ยาง แก้ว และไม้แห้งเป็นฉนวนไฟฟ้า',
      recommendedSeconds: 45,
    };
  }

  if (tpl === 4) {
    // Plant growth experiment table (variables & data interpretation)
    const hSun = randInt(16, 24);
    const hShade = randInt(9, 14);
    const hDark = randInt(4, 7);
    const plants = ['ต้นถั่วเขียว', 'ต้นทานตะวันอ่อน', 'ต้นผักบุ้ง', 'ต้นข้าวโพดอ่อน'];
    const plant = pickOne(plants);
    const days = pickOne([7, 10, 14]);
    const built = shuffleChoicesWithAnswer(
      'แสงแดดมีผลต่อการเจริญเติบโตของพืชอย่างชัดเจน',
      [
        'พืชเจริญเติบโตได้ดีที่สุดในที่มืดสนิท',
        'ปริมาณน้ำคือปัจจัยเดียวที่ทำให้ความสูงต่างกันในการทดลองนี้',
        'ความสูงของพืชไม่ขึ้นกับแสงแดดเลย',
      ]
    );
    if (!built) return null;
    return {
      subject: 'science',
      topic: 'พืชและการสังเคราะห์ด้วยแสง',
      subtopic: 'การแปลผลข้อมูลการทดลอง',
      difficulty,
      gradeLevel,
      question: `${name}ปลูก${plant} 3 กระถาง รดน้ำเท่ากันทุกวันเป็นเวลา ${days} วัน พบว่ากระถางกลางแดดสูง ${hSun} ซม. กระถางในที่ร่มรำไรสูง ${hShade} ซม. และกระถางในกล่องมืดสูง ${hDark} ซม. ข้อใดสรุปผลการทดลองได้ถูกต้องที่สุด`,
      ...built,
      explanation: `ตัวแปรต้นที่จัดต่างกันคือปริมาณแสง ส่วนน้ำควบคุมให้เท่ากัน ผลปรากฏว่า${plant}ที่ได้แสงแดดเต็มที่สูงที่สุด (${hSun} ซม.) แสดงว่าแสงแดดจำเป็นต่อการสังเคราะห์ด้วยแสงและการเจริญเติบโต`,
      hint: 'ดูปัจจัยที่จัดให้แตกต่างกันในทั้ง 3 กระถาง แล้วเทียบกับความสูงที่วัดได้',
      recommendedSeconds: 55,
    };
  }

  // Nutrition / body system matching
  const nutrients = [
    {
      food: 'เนื้อปลา ไข่ต้ม และเต้าหู้',
      nutrient: 'โปรตีน',
      role: 'ช่วยเสริมสร้างและซ่อมแซมส่วนที่สึกหรอของร่างกาย',
    },
    {
      food: 'ข้าวกล้อง ขนมปัง และเผือกมัน',
      nutrient: 'คาร์โบไฮเดรต',
      role: 'ให้พลังงานหลักแก่ร่างกายในการทำกิจกรรมต่างๆ',
    },
    {
      food: 'น้ำมันรำข้าว อะโวคาโด และถั่วเปลือกแข็ง',
      nutrient: 'ไขมัน',
      role: 'ให้พลังงานสูงและช่วยสร้างความอบอุ่นแก่ร่างกาย',
    },
    {
      food: 'ผักใบเขียว ส้ม และฝรั่ง',
      nutrient: 'วิตามินและเกลือแร่',
      role: 'ช่วยควบคุมการทำงานของอวัยวะและเสริมสร้างภูมิคุ้มกัน',
    },
  ];
  const chosen = pickOne(nutrients);
  const others = nutrients.filter((n) => n.nutrient !== chosen.nutrient).map((n) => n.nutrient);
  const built = shuffleChoicesWithAnswer(chosen.nutrient, others);
  if (!built) return null;
  return {
    subject: 'science',
    topic: 'ร่างกายมนุษย์และสารอาหาร',
    subtopic: 'ประเภทและประโยชน์ของสารอาหาร',
    difficulty,
    gradeLevel,
    question: `${name}รับประทานอาหารที่มี${chosen.food}เป็นหลัก สารอาหารสำคัญที่ได้รับและ${chosen.role}คือข้อใด`,
    ...built,
    explanation: `${chosen.food}อุดมไปด้วย${chosen.nutrient} ซึ่ง${chosen.role}`,
    hint: `เชื่อมโยงอาหาร "${chosen.food}" กับหน้าที่ของสารอาหารหลักทั้ง 5 หมู่`,
    recommendedSeconds: 45,
  };
}

/* ==================== 3. ENGLISH GENERATOR ==================== */
function generateEnglishDraft(gradeLevel: GradeLevel, difficulty: Difficulty): GeneratedDraft | null {
  const name = pickOne(ENG_NAMES);
  const tpl = crypto.randomInt(0, 6);

  if (tpl === 0) {
    // Present Simple vs Present Continuous
    const isNow = crypto.randomInt(0, 2) === 0;
    const actions = [
      { base: 'read', third: 'reads', ing: 'is reading', past: 'read', obj: 'a science magazine' },
      { base: 'practice', third: 'practices', ing: 'is practicing', past: 'practiced', obj: 'the piano' },
      { base: 'draw', third: 'draws', ing: 'is drawing', past: 'drew', obj: 'a colorful map' },
      { base: 'clean', third: 'cleans', ing: 'is cleaning', past: 'cleaned', obj: 'the classroom desk' },
      { base: 'bake', third: 'bakes', ing: 'is baking', past: 'baked', obj: 'banana muffins' },
      { base: 'water', third: 'waters', ing: 'is watering', past: 'watered', obj: 'the school garden' },
    ];
    const act = pickOne(actions);
    const timePhrase = isNow
      ? pickOne(['right now', 'at the moment'])
      : pickOne(['every Saturday morning', 'every afternoon after school', 'usually on Sundays']);
    const question = isNow
      ? `Look! ${name} ______ ${act.obj} ${timePhrase}.`
      : `${name} ______ ${act.obj} ${timePhrase}.`;
    const correct = isNow ? act.ing : act.third;
    const distractors = isNow
      ? [act.third, act.base, act.past]
      : [act.ing, act.base, act.past];
    const built = shuffleChoicesWithAnswer(correct, distractors);
    if (!built) return null;
    return {
      subject: 'english',
      topic: 'Tenses & Verb Forms',
      subtopic: isNow ? 'Present Continuous Tense' : 'Present Simple Tense',
      difficulty,
      gradeLevel,
      question,
      ...built,
      explanation: isNow
        ? `มีคำบอกเวลา "${timePhrase}" และคำว่า "Look!" แสดงเหตุการณ์ที่กำลังเกิดขึ้นขณะพูด ใช้ Present Continuous (is/am/are + V.ing) กับประธานเอกพจน์ ${name} จึงตอบ "${correct}"`
        : `มีคำบอกความถี่ "${timePhrase}" แสดงกิจวัตรประจำวัน ใช้ Present Simple ประธานเอกพจน์บุรุษที่ 3 (${name}) กริยาต้องเติม -s/-es จึงตอบ "${correct}"`,
      hint: isNow ? 'สังเกตคำว่า Look! และคำบอกเวลาขณะนี้' : 'สังเกตคำบอกกิจวัตร (every / usually) และประธานเอกพจน์',
      recommendedSeconds: 45,
    };
  }

  if (tpl === 1) {
    // Past Simple vs Future
    const isPast = crypto.randomInt(0, 2) === 0;
    const trips = [
      { v1: 'visit', v2: 'visited', place: 'the science museum' },
      { v1: 'buy', v2: 'bought', place: 'two English storybooks' },
      { v1: 'finish', v2: 'finished', place: 'the art project' },
      { v1: 'join', v2: 'joined', place: 'the robotics workshop' },
      { v1: 'write', v2: 'wrote', place: 'a postcard to grandma' },
      { v1: 'ride', v2: 'rode', place: 'a bicycle in the park' },
    ];
    const t = pickOne(trips);
    const marker = isPast
      ? pickOne(['yesterday afternoon', 'last weekend', 'two days ago'])
      : pickOne(['tomorrow morning', 'next Friday', 'next month']);
    const correct = isPast ? t.v2 : `will ${t.v1}`;
    const distractors = isPast
      ? [t.v1, `will ${t.v1}`, `is ${t.v1}ing`.replace('eing', 'ing')]
      : [t.v2, t.v1, `${t.v1}s`];
    const built = shuffleChoicesWithAnswer(correct, distractors);
    if (!built) return null;
    return {
      subject: 'english',
      topic: 'Tenses & Verb Forms',
      subtopic: isPast ? 'Past Simple Tense' : 'Future Simple Tense',
      difficulty,
      gradeLevel,
      question: `${name} ______ ${t.place} ${marker}.`,
      ...built,
      explanation: isPast
        ? `คำบอกเวลา "${marker}" บอกเหตุการณ์ในอดีต ใช้ Past Simple (กริยาช่อง 2) จึงตอบ "${correct}"`
        : `คำบอกเวลา "${marker}" บอกเหตุการณ์ในอนาคต ใช้ Future Simple (will + V.1) จึงตอบ "${correct}"`,
      hint: `ดูคำบอกเวลาท้ายประโยค ("${marker}") ว่าเป็นอดีตหรืออนาคต`,
      recommendedSeconds: 45,
    };
  }

  if (tpl === 2) {
    // Prepositions of time (in / on / at)
    const cases = [
      { phrase: '7:30 a.m.', ans: 'at', rule: 'ใช้ at กับเวลาตามนาฬิกาที่เจาะจง' },
      { phrase: 'Monday morning', ans: 'on', rule: 'ใช้ on กับวันในสัปดาห์และวันที่' },
      { phrase: 'December', ans: 'in', rule: 'ใช้ in กับชื่อเดือน ฤดูกาล และปี' },
      { phrase: 'noon', ans: 'at', rule: 'ใช้ at กับช่วงเวลาเฉพาะ เช่น at noon / at night' },
      { phrase: 'May 15th', ans: 'on', rule: 'ใช้ on กับวันที่เจาะจง' },
      { phrase: 'the rainy season', ans: 'in', rule: 'ใช้ in กับฤดูกาล' },
    ];
    const picked = pickOne(cases);
    const events = ['The English club meets', 'Our school sports day starts', `${name}'s music class begins`, 'The train leaves the station'];
    const built = shuffleChoicesWithAnswer(picked.ans, ['in', 'on', 'at', 'under']);
    if (!built) return null;
    return {
      subject: 'english',
      topic: 'Prepositions',
      subtopic: 'Prepositions of Time (in / on / at)',
      difficulty,
      gradeLevel,
      question: `${pickOne(events)} ______ ${picked.phrase}.`,
      ...built,
      explanation: `${picked.rule} ดังนั้นจึงใช้ "${picked.ans} ${picked.phrase}"`,
      hint: 'จำหลักง่ายๆ: at + เวลา, on + วัน/วันที่, in + เดือน/ปี/ฤดูกาล',
      recommendedSeconds: 40,
    };
  }

  if (tpl === 3) {
    // Comparative & Superlative
    const [n1, n2] = pickDistinct(ENG_NAMES, 2);
    const isSuper = crypto.randomInt(0, 2) === 0;
    const adjs = [
      { base: 'tall', comp: 'taller', sup: 'the tallest', ctx: 'in the class' },
      { base: 'fast', comp: 'faster', sup: 'the fastest', ctx: 'runner on the team' },
      { base: 'careful', comp: 'more careful', sup: 'the most careful', ctx: 'student in the lab' },
      { base: 'heavy', comp: 'heavier', sup: 'the heaviest', ctx: 'backpack in the room' },
      { base: 'interesting', comp: 'more interesting', sup: 'the most interesting', ctx: 'book on the shelf' },
    ];
    const adj = pickOne(adjs);
    const question = isSuper
      ? `Among all the students, ${n1} is ______ ${adj.ctx}.`
      : `${n1}'s score is good, and ${n1} is ______ than ${n2}.`;
    const correct = isSuper ? adj.sup : adj.comp;
    const distractors = isSuper
      ? [adj.base, adj.comp, `${adj.base}er`]
      : [adj.base, adj.sup, `most ${adj.base}`];
    const built = shuffleChoicesWithAnswer(correct, distractors);
    if (!built) return null;
    return {
      subject: 'english',
      topic: 'Adjectives & Comparison',
      subtopic: isSuper ? 'Superlative Degree' : 'Comparative Degree',
      difficulty,
      gradeLevel,
      question,
      ...built,
      explanation: isSuper
        ? `เปรียบเทียบตั้งแต่ 3 สิ่งขึ้นไป ("Among all...") ใช้ขั้นสูงสุด (Superlative) จึงตอบ "${correct}"`
        : `เปรียบเทียบ 2 สิ่งและมีคำว่า "than" ใช้ขั้นกว่า (Comparative) จึงตอบ "${correct}"`,
      hint: isSuper ? 'มองหาคำว่า Among all / in the class เพื่อใช้ขั้นสูงสุด' : 'มองหาคำว่า than เพื่อใช้ขั้นกว่า',
      recommendedSeconds: 45,
    };
  }

  if (tpl === 4) {
    // Quantifiers (much / many / a few / a little)
    const countable = crypto.randomInt(0, 2) === 0;
    const nouns = countable
      ? ['notebooks', 'apples', 'pencils', 'storybooks', 'colored markers']
      : ['water', 'sugar', 'milk', 'orange juice', 'homework'];
    const noun = pickOne(nouns);
    const question = countable
      ? `How ______ ${noun} does ${name} have in the school bag?`
      : `How ______ ${noun} do we need for this recipe?`;
    const correct = countable ? 'many' : 'much';
    const distractors = countable ? ['much', 'a little', 'less'] : ['many', 'a few', 'several'];
    const built = shuffleChoicesWithAnswer(correct, distractors);
    if (!built) return null;
    return {
      subject: 'english',
      topic: 'Nouns & Quantifiers',
      subtopic: 'How much vs How many',
      difficulty,
      gradeLevel,
      question,
      ...built,
      explanation: countable
        ? `"${noun}" เป็นคำนามนับได้พหูพจน์ ใช้ถามจำนวนด้วย "How many"`
        : `"${noun}" เป็นคำนามนับไม่ได้ ใช้ถามปริมาณด้วย "How much"`,
      hint: `พิจารณาว่าคำนาม "${noun}" นับได้เป็นชิ้นๆ หรือเป็นคำนามนับไม่ได้`,
      recommendedSeconds: 40,
    };
  }

  // Everyday dialogue
  const dialogues = [
    {
      prompt: `${name}: "Excuse me, could you tell me where the library is?"\nTeacher: "______"`,
      ans: 'Sure! Go straight and turn left on the second floor.',
      wrong: ['I read three books yesterday.', 'Yes, I am ten years old.', 'It is sunny and warm today.'],
    },
    {
      prompt: `${name}: "Thank you very much for lending me your ruler!"\nFriend: "______"`,
      ans: "You're welcome! Happy to help.",
      wrong: ['See you last Monday.', 'My favorite color is blue.', 'No, it is on the table.'],
    },
    {
      prompt: `Waiter: "What would you like to drink, ${name}?"\n${name}: "______"`,
      ans: "I'd like a glass of fresh orange juice, please.",
      wrong: ['I go to school by bus.', 'Yes, the museum is open.', 'Because it is raining outside.'],
    },
    {
      prompt: `Friend: "I'm sorry I broke your pencil by mistake."\n${name}: "______"`,
      ans: "That's okay. Don't worry about it.",
      wrong: ['Congratulations on your prize!', 'Nice to meet you too.', 'It costs twenty baht.'],
    },
  ];
  const d = pickOne(dialogues);
  const built = shuffleChoicesWithAnswer(d.ans, d.wrong);
  if (!built) return null;
  return {
    subject: 'english',
    topic: 'Everyday Conversation',
    subtopic: 'Polite Responses & Dialogues',
    difficulty,
    gradeLevel,
    question: `Choose the most appropriate response:\n${d.prompt}`,
    ...built,
    explanation: `คำตอบที่เหมาะสมและสุภาพตามสถานการณ์บทสนทนาคือ "${d.ans}"`,
    hint: 'อ่านประโยคคำถามหรือคำพูดแรกให้เข้าใจเจตนาของผู้พูดก่อนเลือกคำตอบ',
    recommendedSeconds: 45,
  };
}

/* ==================== 4. THAI GENERATOR ==================== */
function generateThaiDraft(gradeLevel: GradeLevel, difficulty: Difficulty): GeneratedDraft | null {
  const tpl = crypto.randomInt(0, 5);

  if (tpl === 0) {
    // คำเป็น - คำตาย
    const kamPen = [
      'มาลา', 'เวลา', 'สายลม', 'เดินทาง', 'กางเกง', 'ช้างพลาย', 'ใบไม้', 'หัวใจ',
      'ทุ่งนา', 'โรงเรียน', 'ดวงดาว', 'สายฝน', 'มะนาว', 'ปลาทอง', 'น้ำใส', 'เสียงเพลง',
    ];
    const kamTai = [
      'กะปิ', 'มะลิ', 'พัดลม', 'นกฮูก', 'ดอกบัว', 'มดแดง', 'เป็ด', 'กบ',
      'กับข้าว', 'ผักกาด', 'จดหมาย', 'ลูกโลก', 'สบู่', 'กระดาษ', 'นักรบ', 'เมฆ',
    ];
    // Use strictly pure single-syllable or pure multi-syllable words to guarantee 100% unambiguous classification
    const purePen = ['ช้าง', 'ดาว', 'ลม', 'ฝน', 'ใจ', 'นา', 'ปู', 'ปลา', 'มือ', 'ตา', 'แสง', 'ทอง', 'ฟ้า', 'สวน', 'คลอง', 'เพลง'];
    const pureTai = ['นก', 'กบ', 'มด', 'เป็ด', 'ผัก', 'พัด', 'เมฆ', 'รัก', 'สุก', 'ดึก', 'สด', 'จุด', 'ตัก', 'กับ', 'ปัก', 'จัด'];
    const askPen = crypto.randomInt(0, 2) === 0;
    const target = askPen ? pickOne(purePen) : pickOne(pureTai);
    const others = askPen ? pickDistinct(pureTai, 3) : pickDistinct(purePen, 3);
    const built = shuffleChoicesWithAnswer(target, others);
    if (!built) return null;
    void kamPen;
    void kamTai;
    return {
      subject: 'thai',
      topic: 'หลักภาษาไทย',
      subtopic: 'คำเป็นและคำตาย',
      difficulty,
      gradeLevel,
      question: askPen
        ? `คำในข้อใดต่อไปนี้เป็น “คำเป็น”`
        : `คำในข้อใดต่อไปนี้เป็น “คำตาย”`,
      ...built,
      explanation: askPen
        ? `คำว่า “${target}” เป็นคำเป็น (ประสมสระเสียงยาวในแม่ ก กา หรือสะกดด้วยแม่ นมยวง หรือประสมสระ อำ ใอ ไอ เอา) ส่วนคำอื่นสะกดด้วยแม่ กก กด กบ จึงเป็นคำตาย`
        : `คำว่า “${target}” เป็นคำตาย (สะกดด้วยมาตราแม่ กก กด กบ หรือประสมสระเสียงสั้นในแม่ ก กา) ส่วนคำอื่นเป็นคำเป็น`,
      hint: 'จำหลักง่ายๆ: คำเป็นสะกดด้วย “นมยวง” หรือสระเสียงยาวแม่ ก กา ส่วนคำตายสะกดด้วย “กบด” หรือสระเสียงสั้นแม่ ก กา',
      recommendedSeconds: 45,
    };
  }

  if (tpl === 1) {
    // มาตราตัวสะกด
    const groups: Array<{ name: string; words: string[] }> = [
      { name: 'แม่ กก', words: ['เมฆ', 'ความสุข', 'โชคลาภ', 'สุนัข', 'บริจาค', 'เลข'] },
      { name: 'แม่ กด', words: ['อากาศ', 'รถไฟ', 'พิเศษ', 'ประโยชน์', 'ประมาท', 'อิฐ', 'สัตว์'] },
      { name: 'แม่ กบ', words: ['รูปภาพ', 'ยีราฟ', 'เคารพ', 'ปรารภ', 'สรุป', 'โลภ'] },
      { name: 'แม่ กน', words: ['อาหาร', 'สัญญาณ', 'ผลบุญ', 'วาฬ', 'กังวาน', 'กาลเวลา'] },
      { name: 'แม่ กม', words: ['อารมณ์', 'ความงาม', 'ชื่นชม', 'สะสม', 'คำถาม', 'อุดม'] },
    ];
    const pickedGroup = pickOne(groups);
    const targetWord = pickOne(pickedGroup.words);
    const otherGroups = groups.filter((g) => g.name !== pickedGroup.name);
    const distractors = pickDistinct(otherGroups, 3).map((g) => pickOne(g.words));
    const built = shuffleChoicesWithAnswer(targetWord, distractors);
    if (!built) return null;
    return {
      subject: 'thai',
      topic: 'มาตราตัวสะกด',
      subtopic: `การจำแนกคำใน${pickedGroup.name}`,
      difficulty,
      gradeLevel,
      question: `คำในข้อใดมีตัวสะกดอยู่ในมาตรา “${pickedGroup.name}”`,
      ...built,
      explanation: `คำว่า “${targetWord}” ออกเสียงตัวสะกดท้ายพยางค์ตรงกับมาตรา${pickedGroup.name}`,
      hint: `ลองออกเสียงสะกดคำแต่ละตัวเลือกดูว่าพยัญชนะท้ายออกเสียงเหมือน${pickedGroup.name}หรือไม่`,
      recommendedSeconds: 45,
    };
  }

  if (tpl === 2) {
    // ไตรยางศ์ (อักษรสามหมู่)
    const high = ['ขวด', 'ฉิ่ง', 'ถุง', 'ผึ้ง', 'ฝา', 'ศาลา', 'เสือ', 'หีบ'];
    const mid = ['ไก่', 'จาน', 'เด็ก', 'เต่า', 'ใบไม้', 'ปลา', 'อ่าง', 'ฎีกา'];
    const low = ['ควาย', 'งู', 'ช้าง', 'ทหารถือปืน', 'นก', 'พาย', 'ม้า', 'เรือ', 'ลิง', 'แหวน'];
    const groups = [
      { label: 'อักษรสูง', words: high, hint: 'ผี ฝาก ถุง ข้าว สาร ให้ ฉัน (ข ฃ ฉ ฐ ถ ผ ฝ ศ ษ ส ห)' },
      { label: 'อักษรกลาง', words: mid, hint: 'ไก่ จิก เด็ก ตาย บน ปาก โอ่ง (ก จ ด ต ฎ ฏ บ ป อ)' },
      { label: 'อักษรต่ำ', words: low, hint: 'พยัญชนะที่เหลือนอกจากอักษรสูงและอักษรกลาง' },
    ];
    const targetGroup = pickOne(groups);
    const answer = pickOne(targetGroup.words);
    const otherWords = groups
      .filter((g) => g.label !== targetGroup.label)
      .flatMap((g) => g.words);
    const built = shuffleChoicesWithAnswer(answer, pickDistinct(otherWords, 3));
    if (!built) return null;
    return {
      subject: 'thai',
      topic: 'ไตรยางศ์ (อักษรสามหมู่)',
      subtopic: `การจำแนก${targetGroup.label}`,
      difficulty,
      gradeLevel,
      question: `พยัญชนะต้นของคำในข้อใดจัดอยู่ในหมู่ “${targetGroup.label}”`,
      ...built,
      explanation: `คำว่า “${answer}” มีพยัญชนะต้นจัดอยู่ใน${targetGroup.label} (${targetGroup.hint})`,
      hint: targetGroup.hint,
      recommendedSeconds: 40,
    };
  }

  if (tpl === 3) {
    // สำนวน สุภาษิต และคำพังเพย
    const idioms = [
      {
        idiom: 'น้ำขึ้นให้รีบตัก',
        meaning: 'เมื่อมีโอกาสดีเข้ามาควรรีบลงมือทำให้เกิดประโยชน์',
      },
      {
        idiom: 'ตนเป็นที่พึ่งแห่งตน',
        meaning: 'ควรฝึกช่วยเหลือและพึ่งพาความสามารถของตนเองก่อนขอความช่วยเหลือจากผู้อื่น',
      },
      {
        idiom: 'ช้าๆ ได้พร้าเล่มงาม',
        meaning: 'การทำงานด้วยความรอบคอบ ไม่รีบร้อน จะได้ผลงานที่ดีและเรียบร้อย',
      },
      {
        idiom: 'ขว้างงูไม่พ้นคอ',
        meaning: 'ทำสิ่งใดที่ไม่ดีแล้วผลเสียย้อนกลับมาตกอยู่กับตนเอง',
      },
      {
        idiom: 'เข็นครกขึ้นภูเขา',
        meaning: 'ทำงานที่ยากลำบากมาก ต้องใช้ความพยายามและกำลังอย่างสูง',
      },
      {
        idiom: 'เก็บเบี้ยใต้ถุนร้าน',
        meaning: 'เก็บหอมรอมริบทีละเล็กทีละน้อยจนกลายเป็นจำนวนมาก',
      },
      {
        idiom: 'ไม้อ่อนดัดง่าย ไม้แก่ดัดยาก',
        meaning: 'การอบรมสั่งสอนเด็กตั้งแต่ยังเล็กทำได้ง่ายกว่าตอนโตเป็นผู้ใหญ่แล้ว',
      },
      {
        idiom: 'ฝนทั่งให้เป็นเข็ม',
        meaning: 'มีความเพียรพยายามอย่างสม่ำเสมอจนงานยากสำเร็จลุล่วง',
      },
      {
        idiom: 'กบในกะลาครอบ',
        meaning: 'ผู้ที่มีความรู้และประสบการณ์น้อยแต่เข้าใจว่าตนรู้มาก',
      },
      {
        idiom: 'ปิดทองหลังพระ',
        meaning: 'ทำความดีด้วยความตั้งใจโดยไม่หวังคำยกย่องหรือชื่อเสียง',
      },
    ];
    const picked = pickOne(idioms);
    const others = idioms.filter((i) => i.idiom !== picked.idiom).map((i) => i.idiom);
    const name = pickOne(THAI_NAMES);
    const built = shuffleChoicesWithAnswer(picked.idiom, pickDistinct(others, 3));
    if (!built) return null;
    return {
      subject: 'thai',
      topic: 'สำนวน สุภาษิต และคำพังเพย',
      subtopic: 'ความหมายและการนำสำนวนไปใช้',
      difficulty,
      gradeLevel,
      question: `คุณครูสอน${name}ว่า “${picked.meaning}” ข้อคิดดังกล่าวตรงกับสำนวนสุภาษิตในข้อใด`,
      ...built,
      explanation: `สำนวน “${picked.idiom}” มีความหมายว่า ${picked.meaning}`,
      hint: 'ตีความหมายสำคัญของประโยคคำสอน แล้วเชื่อมโยงกับสำนวนไทยที่ตรงความหมายที่สุด',
      recommendedSeconds: 45,
    };
  }

  // คำราชาศัพท์ / คำสุภาพ
  const pairs = [
    { common: 'รับประทานอาหาร (ของพระมหากษัตริย์)', formal: 'เสวยพระกระยาหาร' },
    { common: 'นอนหลับ (ของพระมหากษัตริย์)', formal: 'บรรทม' },
    { common: 'เดิน (ของพระมหากษัตริย์)', formal: 'เสด็จพระราชดำเนิน' },
    { common: 'ป่วย (ของพระมหากษัตริย์)', formal: 'ทรงพระประชวร' },
    { common: 'หัวเราะ (ของพระมหากษัตริย์)', formal: 'ทรงพระสรวล' },
    { common: 'โกรธ (ของพระมหากษัตริย์)', formal: 'ทรงพระพิโรธ' },
    { common: 'เขียนหนังสือ (ของพระมหากษัตริย์)', formal: 'ทรงพระอักษร' },
    { common: 'ดูหรือมอง (ของพระมหากษัตริย์)', formal: 'ทอดพระเนตร' },
    { common: 'พูด (ของพระมหากษัตริย์)', formal: 'ตรัส / มีพระราชดำรัส' },
  ];
  const picked = pickOne(pairs);
  const others = pairs.filter((p) => p.formal !== picked.formal).map((p) => p.formal);
  const built = shuffleChoicesWithAnswer(picked.formal, pickDistinct(others, 3));
  if (!built) return null;
  return {
    subject: 'thai',
    topic: 'คำราชาศัพท์และระดับภาษา',
    subtopic: 'คำกริยาราชาศัพท์',
    difficulty,
    gradeLevel,
    question: `คำราชาศัพท์ที่ตรงกับความหมายว่า “${picked.common}” คือข้อใด`,
    ...built,
    explanation: `คำว่า “${picked.formal}” เป็นคำราชาศัพท์ที่หมายถึง ${picked.common}`,
    hint: 'พิจารณาความหมายของคำกริยาราชาศัพท์ที่ใช้เฉพาะกับพระมหากษัตริย์',
    recommendedSeconds: 45,
  };
}

/* ==================== 5. SOCIAL STUDIES GENERATOR ==================== */
function generateSocialDraft(gradeLevel: GradeLevel, difficulty: Difficulty): GeneratedDraft | null {
  const tpl = crypto.randomInt(0, 5);
  const name = pickOne(THAI_NAMES);

  if (tpl === 0) {
    // Elementary economics: income, expenses, saving
    const dailyAllowance = pickOne([40, 50, 60, 70, 80, 100]);
    const lunch = randInt(15, Math.floor(dailyAllowance * 0.45));
    const snack = randInt(5, Math.floor(dailyAllowance * 0.25));
    const dailySave = dailyAllowance - lunch - snack;
    const days = pickOne([5, 7, 10, 14, 20]);
    const totalSaved = dailySave * days;
    const built = buildNumericChoices(totalSaved, 'บาท', [days * 5, -days * 5, 20, -20, 30, 50]);
    if (!built) return null;
    return {
      subject: 'social',
      topic: 'เศรษฐศาสตร์เบื้องต้น',
      subtopic: 'การวางแผนรายรับ–รายจ่ายและการออม',
      difficulty,
      gradeLevel,
      question: `${name}ได้รับเงินค่าขนมวันละ ${dailyAllowance} บาท จ่ายค่าอาหารกลางวัน ${lunch} บาท และค่าเครื่องดื่ม ${snack} บาท ส่วนที่เหลือออมใส่กระปุกทุกวัน หากทำต่อเนื่อง ${days} วัน จะมีเงินออมรวมกี่บาท`,
      ...built,
      explanation: `เงินออมต่อวัน = ${dailyAllowance} − (${lunch} + ${snack}) = ${dailySave} บาท ออมต่อเนื่อง ${days} วัน จะได้ ${dailySave} × ${days} = ${totalSaved} บาท`,
      hint: 'หาเงินออมใน 1 วันก่อน แล้วนำไปคูณกับจำนวนวันทั้งหมด',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 1) {
    // Supply & demand scenarios
    const goods = ['มะม่วงน้ำดอกไม้', 'ไข่ไก่สด', 'สมุดวาดเขียน', 'ทุเรียนหมอนทอง', 'ผักคะน้าปลอดสาร', 'ส้มสายน้ำผึ้ง'];
    const good = pickOne(goods);
    const highDemand = crypto.randomInt(0, 2) === 0;
    const question = highDemand
      ? `ในช่วงเทศกาลมีความต้องการซื้อ${good}เพิ่มขึ้นมาก แต่ผลผลิตที่ออกสู่ตลาดมีจำนวนจำกัด ตามกฎอุปสงค์และอุปทาน ราคาของ${good}จะมีแนวโน้มเป็นอย่างไร`
      : `ในฤดูกาลที่${good}ออกผลผลิตพร้อมกันจำนวนมากล้นตลาด ขณะที่ผู้ซื้อมีจำนวนเท่าเดิม ราคาของ${good}จะมีแนวโน้มเป็นอย่างไร`;
    const correct = highDemand ? 'ราคาสินค้ามีแนวโน้มปรับตัวสูงขึ้น' : 'ราคาสินค้ามีแนวโน้มปรับตัวลดลง';
    const distractors = highDemand
      ? ['ราคาสินค้ามีแนวโน้มปรับตัวลดลงทันที', 'สินค้าจะถูกแจกฟรีทั้งหมด', 'ราคาจะไม่เปลี่ยนแปลงไม่ว่าปริมาณสินค้าจะเป็นเท่าใด']
      : ['ราคาสินค้ามีแนวโน้มปรับตัวสูงขึ้นมาก', 'ผู้ผลิตจะขึ้นราคาเป็นสองเท่าทันที', 'ผู้บริโภคจะเลิกซื้อสินค้าทุกชนิด'];
    const built = shuffleChoicesWithAnswer(correct, distractors);
    if (!built) return null;
    return {
      subject: 'social',
      topic: 'เศรษฐศาสตร์เบื้องต้น',
      subtopic: 'กฎอุปสงค์และอุปทาน',
      difficulty,
      gradeLevel,
      question,
      ...built,
      explanation: highDemand
        ? `เมื่ออุปสงค์ (ความต้องการซื้อ) มากกว่าอุปทาน (ปริมาณสินค้าที่มีขาย) สินค้าจะขาดแคลน ทำให้ราคาปรับตัวสูงขึ้น`
        : `เมื่ออุปทาน (ปริมาณสินค้าที่มีขาย) มากกว่าอุปสงค์ (ความต้องการซื้อ) สินค้าล้นตลาด ทำให้ราคาปรับตัวลดลง`,
      hint: 'ของน้อยคนอยากซื้อมาก = ราคาขึ้น; ของล้นตลาดคนซื้อน้อย = ราคาลง',
      recommendedSeconds: 45,
    };
  }

  if (tpl === 2) {
    // Buddhist principles (หลักธรรม)
    const dharmas = [
      {
        name: 'อิทธิบาท 4 (ฉันทะ วิริยะ จิตตะ วิมังสา)',
        scenario: 'ตั้งใจฝึกซ้อมอ่านหนังสืออย่างสม่ำเสมอ มีความรักในการเรียนรู้ และทบทวนข้อผิดพลาดจนสอบผ่าน',
      },
      {
        name: 'พรหมวิหาร 4 (เมตตา กรุณา มุทิตา อุเบกขา)',
        scenario: 'แสดงความยินดีอย่างจริงใจเมื่อเพื่อนได้รับรางวัล และช่วยเหลือเพื่อนที่หกล้มด้วยความเอ็นดู',
      },
      {
        name: 'สังคหวัตถุ 4 (ทาน ปิยวาจา อัตถจริยา สมานัตตตา)',
        scenario: 'แบ่งปันขนมให้เพื่อน พูดจาสุภาพไพเราะ ช่วยจัดเก้าอี้ห้องเรียน และวางตัวเป็นกันเองกับทุกคน',
      },
      {
        name: 'ฆราวาสธรรม 4 (สัจจะ ทมะ ขันติ จาคะ)',
        scenario: 'รักษาคำพูดที่สัญญาไว้กับครู รู้จักข่มใจไม่โกรธเมื่อถูกล้อ และอดทนทำงานกลุ่มจนเสร็จ',
      },
      {
        name: 'หลักปรัชญาของเศรษฐกิจพอเพียง (พอประมาณ มีเหตุผล มีภูมิคุ้มกัน)',
        scenario: 'เลือกซื้ออุปกรณ์การเรียนเท่าที่จำเป็นตามกำลังเงิน และแบ่งเงินส่วนหนึ่งเก็บออมไว้ใช้ยามฉุกเฉิน',
      },
    ];
    const picked = pickOne(dharmas);
    const others = dharmas.filter((d) => d.name !== picked.name).map((d) => d.name);
    const built = shuffleChoicesWithAnswer(picked.name, pickDistinct(others, 3));
    if (!built) return null;
    return {
      subject: 'social',
      topic: 'ศาสนา ศีลธรรม และจริยธรรม',
      subtopic: 'การประยุกต์ใช้หลักธรรมในชีวิตประจำวัน',
      difficulty,
      gradeLevel,
      question: `${name}${picked.scenario} พฤติกรรมของ${name}สอดคล้องกับหลักธรรมหรือแนวคิดใดมากที่สุด`,
      ...built,
      explanation: `การ${picked.scenario} ตรงกับหัวใจของ “${picked.name}”`,
      hint: 'สังเกตคำสำคัญในพฤติกรรม เช่น ความเพียรสำเร็จงาน = อิทธิบาท 4, การอยู่ร่วมกับผู้อื่น = สังคหวัตถุ 4',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 3) {
    // Thai geography
    const geoFacts = [
      { q: 'ภูมิภาคใดของประเทศไทยมีลักษณะภูมิประเทศเป็นภูเขาสูงสลับหุบเขาและเป็นต้นกำเนิดแม่น้ำปิง วัง ยม น่าน', a: 'ภาคเหนือ', wrong: ['ภาคกลาง', 'ภาคตะวันออกเฉียงเหนือ', 'ภาคใต้'] },
      { q: 'ที่ราบลุ่มแม่น้ำเจ้าพระยาซึ่งเป็นแหล่งปลูกข้าวสำคัญของประเทศตั้งอยู่ในภูมิภาคใด', a: 'ภาคกลาง', wrong: ['ภาคเหนือ', 'ภาคใต้', 'ภาคตะวันตก'] },
      { q: 'ภูมิภาคใดของประเทศไทยมีลักษณะภูมิประเทศส่วนใหญ่เป็นที่ราบสูง (ที่ราบสูงโคราช)', a: 'ภาคตะวันออกเฉียงเหนือ', wrong: ['ภาคกลาง', 'ภาคตะวันออก', 'ภาคใต้'] },
      { q: 'ภูมิภาคใดของประเทศไทยมีลักษณะเป็นคาบสมุทร ขนาบด้วยอ่าวไทยและทะเลอันดามัน มีฝนตกชุกเกือบตลอดปี', a: 'ภาคใต้', wrong: ['ภาคเหนือ', 'ภาคตะวันออกเฉียงเหนือ', 'ภาคกลาง'] },
      { q: 'ภูมิภาคใดของประเทศไทยโดดเด่นด้านการปลูกผลไม้เมืองร้อน เช่น ทุเรียน เงาะ มังคุด และมีเขตเศรษฐกิจพิเศษชายฝั่งทะเล', a: 'ภาคตะวันออก', wrong: ['ภาคเหนือ', 'ภาคตะวันออกเฉียงเหนือ', 'ภาคตะวันตก'] },
    ];
    const picked = pickOne(geoFacts);
    const built = shuffleChoicesWithAnswer(picked.a, picked.wrong);
    if (!built) return null;
    return {
      subject: 'social',
      topic: 'ภูมิศาสตร์ประเทศไทย',
      subtopic: 'ลักษณะทางกายภาพของภูมิภาคไทย',
      difficulty,
      gradeLevel,
      question: `${picked.q} (สำหรับการทบทวนแผนที่ประเทศไทย)`,
      ...built,
      explanation: `${picked.a}มีลักษณะภูมิประเทศและทรัพยากรตรงตามคำอธิบายดังกล่าว`,
      hint: 'นึกถึงแผนที่ประเทศไทยและลักษณะเด่นของแต่ละภูมิภาคทั้ง 6 ภาค',
      recommendedSeconds: 45,
    };
  }

  // ASEAN capitals & civics
  const asean = [
    { country: 'ประเทศเวียดนาม', capital: 'กรุงฮานอย' },
    { country: 'ประเทศอินโดนีเซีย', capital: 'กรุงจาการ์ตา' },
    { country: 'ประเทศมาเลเซีย', capital: 'กรุงกัวลาลัมเปอร์' },
    { country: 'ประเทศฟิลิปปินส์', capital: 'กรุงมะนิลา' },
    { country: 'ประเทศลาว', capital: 'นครหลวงเวียงจันทน์' },
    { country: 'ประเทศกัมพูชา', capital: 'กรุงพนมเปญ' },
    { country: 'ประเทศเมียนมา', capital: 'กรุงเนปยีดอ' },
    { country: 'ประเทศบรูไนดารุสซาลาม', capital: 'กรุงบันดาร์เสรีเบกาวัน' },
  ];
  const picked = pickOne(asean);
  const others = asean.filter((c) => c.capital !== picked.capital).map((c) => c.capital);
  const built = shuffleChoicesWithAnswer(picked.capital, pickDistinct(others, 3));
  if (!built) return null;
  return {
    subject: 'social',
    topic: 'อาเซียนและภูมิภาคเอเชียตะวันออกเฉียงใต้',
    subtopic: 'เมืองหลวงของประเทศสมาชิกอาเซียน',
    difficulty,
    gradeLevel,
    question: `ในการทำรายงานกลุ่มเรื่องประชาคมอาเซียน ${name}ต้องระบุเมืองหลวงของ${picked.country} คำตอบที่ถูกต้องคือข้อใด`,
    ...built,
    explanation: `เมืองหลวงของ${picked.country}คือ ${picked.capital}`,
    hint: 'ทบทวนชื่อเมืองหลวงของ 10 ประเทศสมาชิกอาเซียน',
    recommendedSeconds: 40,
  };
}

/* ==================== 6. APTITUDE / LOGIC GENERATOR ==================== */
function generateAptitudeDraft(gradeLevel: GradeLevel, difficulty: Difficulty): GeneratedDraft | null {
  const tpl = crypto.randomInt(0, 5);
  const name = pickOne(THAI_NAMES);

  if (tpl === 0) {
    // Number sequence (increasing step or arithmetic)
    const useSecondOrder = gradeLevel !== 'P4' && crypto.randomInt(0, 2) === 0;
    let seq: number[] = [];
    let ans = 0;
    let ruleDesc = '';
    if (useSecondOrder) {
      const start = randInt(2, 15);
      const baseStep = randInt(2, 5);
      const stepInc = randInt(2, 4);
      seq = [start];
      let step = baseStep;
      for (let i = 0; i < 4; i += 1) {
        seq.push(seq[seq.length - 1] + step);
        step += stepInc;
      }
      ans = seq[seq.length - 1] + step;
      ruleDesc = `ผลต่างระหว่างพจน์เพิ่มขึ้นทีละ ${stepInc} (พจน์ถัดไปบวกอีก ${step})`;
    } else {
      const start = randInt(5, 40);
      const step = randInt(3, 13);
      seq = [start, start + step, start + 2 * step, start + 3 * step, start + 4 * step];
      ans = start + 5 * step;
      ruleDesc = `รูปแบบเพิ่มขึ้นคงที่ทีละ ${step} ทุกพจน์`;
    }
    const built = buildNumericChoices(ans, '', [2, -2, 4, -4, 6, -6]);
    if (!built) return null;
    return {
      subject: 'aptitude',
      topic: 'แบบรูปและความสัมพันธ์ (อนุกรม)',
      subtopic: 'การหาจำนวนถัดไปในแบบรูป',
      difficulty,
      gradeLevel,
      question: `พิจารณาแบบรูปจำนวนต่อไปนี้: ${seq.join(', ')}, ___  จำนวนที่ควรเติมในช่องว่างคือข้อใด`,
      ...built,
      explanation: `${ruleDesc} ดังนั้นจำนวนถัดไปคือ ${ans}`,
      hint: 'ลองหาผลต่างระหว่างตัวเลขสองตัวที่อยู่ติดกันทุกคู่เพื่อดูรูปแบบการเพิ่มขึ้น',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 1) {
    // Calendar day-of-week logic
    const startIdx = crypto.randomInt(0, 7);
    const offset = randInt(10, 48);
    const targetIdx = (startIdx + offset) % 7;
    const targetDay = DAYS_TH[targetIdx];
    const distractors = DAYS_TH.filter((d) => d !== targetDay);
    const built = shuffleChoicesWithAnswer(targetDay, pickDistinct(distractors, 3));
    if (!built) return null;
    return {
      subject: 'aptitude',
      topic: 'การคิดวิเคราะห์เชิงตรรกะ',
      subtopic: 'โจทย์ปฏิทินและรอบวันในสัปดาห์',
      difficulty,
      gradeLevel,
      question: `หากวันนี้เป็น${DAYS_TH[startIdx]} อีก ${offset} วันข้างหน้าจะเป็นวันอะไรในสัปดาห์`,
      ...built,
      explanation: `1 สัปดาห์มี 7 วัน นำ ${offset} ÷ 7 ได้เศษ ${offset % 7} นับต่อจาก${DAYS_TH[startIdx]}ไปอีก ${offset % 7} วัน จึงตรงกับ${targetDay}`,
      hint: `นำ ${offset} หารด้วย 7 แล้วดู “เศษ” เพื่อนับวันต่อจาก${DAYS_TH[startIdx]}`,
      recommendedSeconds: 50,
    };
  }

  if (tpl === 2) {
    // Symbol algebra puzzle
    const star = randInt(4, 15);
    const tri = randInt(3, 14);
    if (star === tri) return null;
    const sum1 = star * 2;
    const sum2 = star + tri;
    const askVal = tri * 2 + star;
    const built = buildNumericChoices(askVal, '', [2, -2, 3, -3, 4, -4]);
    if (!built) return null;
    return {
      subject: 'aptitude',
      topic: 'การให้เหตุผลเชิงสัญลักษณ์',
      subtopic: 'สมการรูปภาพและสัญลักษณ์',
      difficulty,
      gradeLevel,
      question: `กำหนดให้ ★ + ★ = ${sum1} และ ★ + ▲ = ${sum2} แล้วค่าของ ▲ + ▲ + ★ เท่ากับข้อใด`,
      ...built,
      explanation: `จาก ★ + ★ = ${sum1} จะได้ ★ = ${star} แทนลงใน ★ + ▲ = ${sum2} จะได้ ▲ = ${tri} ดังนั้น ▲ + ▲ + ★ = ${tri} + ${tri} + ${star} = ${askVal}`,
      hint: 'หาค่า ★ จากสมการแรกก่อน แล้วนำไปแทนหาค่า ▲ ในสมการที่สอง',
      recommendedSeconds: 50,
    };
  }

  if (tpl === 3) {
    // Ordering / ranking logic
    const [p1, p2, p3, p4] = pickDistinct(THAI_NAMES, 4);
    const askTallest = crypto.randomInt(0, 2) === 0;
    // Order: p1 > p2 > p3 > p4
    const ans = askTallest ? p1 : p4;
    const others = askTallest ? [p2, p3, p4] : [p1, p2, p3];
    const built = shuffleChoicesWithAnswer(ans, others);
    if (!built) return null;
    return {
      subject: 'aptitude',
      topic: 'ตรรกะและการเรียงลำดับ',
      subtopic: 'การเปรียบเทียบเงื่อนไขหลายขั้นตอน',
      difficulty,
      gradeLevel,
      question: `ข้อมูลส่วนสูงของนักเรียน 4 คน มีดังนี้: ${p2}สูงกว่า${p3}, ${p1}สูงกว่า${p2}, และ${p4}เตี้ยกว่า${p3} อยากทราบว่าใคร${askTallest ? 'สูงที่สุด' : 'เตี้ยที่สุด'}`,
      ...built,
      explanation: `เรียงลำดับจากสูงไปเตี้ยได้ดังนี้: ${p1} > ${p2} > ${p3} > ${p4} ดังนั้นคนที่${askTallest ? 'สูงที่สุด' : 'เตี้ยที่สุด'}คือ ${ans}`,
      hint: 'เขียนลำดับชื่อเรียงจากสูงไปเตี้ยทีละเงื่อนไขบนกระดาษทด',
      recommendedSeconds: 50,
    };
  }

  // Clock elapsed time logic
  const startH = randInt(8, 15);
  const startM = pickOne([0, 10, 15, 20, 30, 40, 45]);
  const addMin = pickOne([35, 45, 50, 65, 75, 80, 95, 110]);
  const totalMin = startH * 60 + startM + addMin;
  const endH = Math.floor(totalMin / 60);
  const endM = totalMin % 60;
  const fmtTime = (h: number, m: number) => `${String(h).padStart(2, '0')}.${String(m).padStart(2, '0')} น.`;
  const ans = fmtTime(endH, endM);
  const d1 = fmtTime(Math.floor((totalMin + 15) / 60), (totalMin + 15) % 60);
  const d2 = fmtTime(Math.floor((totalMin - 15) / 60), (totalMin - 15) % 60);
  const d3 = fmtTime(Math.floor((totalMin + 30) / 60), (totalMin + 30) % 60);
  const built = shuffleChoicesWithAnswer(ans, [d1, d2, d3]);
  if (!built) return null;
  return {
    subject: 'aptitude',
    topic: 'การคิดวิเคราะห์เชิงเวลา',
    subtopic: 'การคำนวณช่วงเวลานาฬิกา',
    difficulty,
    gradeLevel,
    question: `${name}เริ่มทำแบบฝึกหัดเวลา ${fmtTime(startH, startM)} และใช้เวลาทำทั้งหมด ${addMin} นาที ${name}จะทำแบบฝึกหัดเสร็จเวลาใด`,
    ...built,
    explanation: `${addMin} นาที เท่ากับ ${Math.floor(addMin / 60)} ชั่วโมง ${addMin % 60} นาที เมื่อบวกจากเวลา ${fmtTime(startH, startM)} จะได้เวลา ${ans}`,
    hint: 'แปลงจำนวนนาทีให้เป็นชั่วโมงกับนาที (60 นาที = 1 ชั่วโมง) แล้วบวกต่อจากเวลาเริ่มต้น',
    recommendedSeconds: 50,
  };
}

function generateDraftForSubject(
  subject: SubjectKey,
  gradeLevel: GradeLevel,
  difficulty: Difficulty
): GeneratedDraft | null {
  switch (subject) {
    case 'math':
      return generateMathDraft(gradeLevel, difficulty);
    case 'science':
      return generateScienceDraft(gradeLevel, difficulty);
    case 'english':
      return generateEnglishDraft(gradeLevel, difficulty);
    case 'thai':
      return generateThaiDraft(gradeLevel, difficulty);
    case 'social':
      return generateSocialDraft(gradeLevel, difficulty);
    case 'aptitude':
      return generateAptitudeDraft(gradeLevel, difficulty);
    default:
      return null;
  }
}

/**
 * Generates brand-new, curriculum-aligned, stem-deduplicated questions across any requested
 * subjects/grades/difficulties and persists them into `protected_questions` so students NEVER
 * run out of unseen questions or face repeated questions across any exam/game mode.
 */
export function generateAndPersistFreshQuestions(
  db: DatabaseSync,
  params: {
    subjects: SubjectKey[];
    gradeLevel: GradeLevel;
    allowedDifficulties: Difficulty[];
    count: number;
    sourceTag?: string;
  }
): ProtectedQuestion[] {
  const safeSubjects = params.subjects.length > 0 ? params.subjects : (['math', 'science', 'english', 'thai', 'social', 'aptitude'] as SubjectKey[]);
  const safeDiffs =
    params.allowedDifficulties.length > 0
      ? params.allowedDifficulties
      : params.gradeLevel === 'P4' || params.gradeLevel === 'P5'
        ? (['BASIC', 'NORMAL'] as Difficulty[])
        : (['BASIC', 'NORMAL', 'HARD'] as Difficulty[]);
  const targetCount = Math.max(1, Math.min(120, Math.floor(params.count)));

  // Load existing normalized stems for requested subjects to guarantee 0% duplicate stems
  const placeholders = safeSubjects.map(() => '?').join(',');
  const existingRows = db
    .prepare(`SELECT question_text FROM protected_questions WHERE subject IN (${placeholders})`)
    .all(...safeSubjects) as Array<{ question_text: string }>;
  const normalizeStem = (text: string) =>
    text.normalize('NFKC').toLowerCase().replace(/[\s\u200b]+/g, '').replace(/[?？!！。.,;；:：'"“”‘’()（）[\]{}]/g, '');
  const existingStems = new Set<string>(existingRows.map((r) => normalizeStem(r.question_text)));

  const insertStmt = db.prepare(`
    INSERT INTO protected_questions (
      id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
      question_text, choices_json, correct_index, accepted_answers_json, explanation, hint,
      recommended_seconds, active, illustration_type, illustration_data_json,
      explanation_illustration_data_json, qc_status, qc_notes_json, source_tag, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SECURE_EXAM', 'mcq', ?, ?, ?, NULL, ?, ?, ?, ?, 'none', NULL, NULL, ?, ?, ?, ?, ?)
  `);

  const created: ProtectedQuestion[] = [];
  const nowIso = new Date().toISOString();
  const tag = params.sourceTag || 'DYNAMIC_FRESH_GEN';
  const maxAttempts = targetCount * 25;
  let attempts = 0;

  while (created.length < targetCount && attempts < maxAttempts) {
    const subj = safeSubjects[attempts % safeSubjects.length];
    const diff = safeDiffs[attempts % safeDiffs.length];
    attempts += 1;

    const draft = generateDraftForSubject(subj, params.gradeLevel, diff);
    if (!draft) continue;

    const normStem = normalizeStem(draft.question);
    if (existingStems.has(normStem)) continue;
    existingStems.add(normStem);

    // New dynamic questions of every subject get the detailed step-by-step
    // explanation format from birth (rev.08-rev.11 standards).
    const detailedExplanation =
      upgradeCustomExplanation({
        id: '',
        subject: draft.subject,
        topic: draft.topic,
        explanation: draft.explanation,
        hint: draft.hint,
        choices_json: JSON.stringify(draft.choices),
        correct_index: draft.correctIndex,
      }) ?? draft.explanation;

    const randHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const subjCode = subj.slice(0, 3).toUpperCase();
    const id = `q-dyn-${subj}-${params.gradeLevel.toLowerCase()}-${Date.now().toString(36)}-${randHex.toLowerCase()}`;
    const code = `DYN-${subjCode}-${params.gradeLevel}-${randHex}`;

    const candidate: ProtectedQuestion = {
      id,
      code,
      subject: draft.subject,
      topic: draft.topic,
      subtopic: draft.subtopic,
      difficulty: draft.difficulty,
      gradeLevel: draft.gradeLevel,
      questionType: 'mcq',
      question: draft.question,
      choices: draft.choices,
      correctIndex: draft.correctIndex,
      explanation: detailedExplanation,
      hint: draft.hint,
      recommendedSeconds: draft.recommendedSeconds,
      active: true,
      illustration_type: 'none',
      qcStatus: 'REVIEW_REQUIRED',
      sourceTag: tag,
    };
    const compat = validateSemanticTemplateCompatibility(candidate);
    const audit = runAcademicQualityControlAudit([candidate]).results[0];
    const quarantined = !compat.compatible || audit?.automaticDecision === 'QUARANTINE';
    const derivedStatus = quarantined ? 'REJECTED' : audit?.status ?? 'REVIEW_REQUIRED';
    const derivedActive = quarantined ? 0 : 1;
    const qcNotes = [
      ...(audit ? [audit.automaticReasonTh, audit.validatorEvidence, ...audit.flags] : []),
      ...compat.flags,
    ];

    try {
      insertStmt.run(
        id,
        code,
        draft.subject,
        draft.topic,
        draft.subtopic,
        draft.difficulty,
        draft.gradeLevel,
        draft.question,
        JSON.stringify(draft.choices),
        draft.correctIndex,
        detailedExplanation,
        draft.hint,
        draft.recommendedSeconds,
        derivedActive,
        derivedStatus,
        JSON.stringify(qcNotes.slice(0, 20)),
        tag,
        nowIso,
        nowIso
      );

      // Fresh generated items are returned only after the automatic gate
      // opens them for important exams. Practice-only/quarantined drafts are
      // stored for the summary report but never handed to Daily/exam callers.
      if (audit?.examEligible && !quarantined) {
        created.push({
          ...candidate,
          active: true,
          qcStatus: derivedStatus,
          qcNotes,
        });
      }
    } catch {
      // Ignore rare unique-code collision and retry
    }
  }

  return created;
}
