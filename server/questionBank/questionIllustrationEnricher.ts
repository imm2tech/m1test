import type { IllustrationType, Question } from '../../src/types/exam.ts';

/**
 * Deterministic illustration enricher for Math & Science questions that were
 * seeded without a diagram (illustration_type 'none').
 *
 * Design rules (anti-leak):
 * - Diagrams are built ONLY from the topic/subtopic and the numbers/organisms/conditions
 *   already printed in the question text. The correct choice and any computed
 *   result are never read here, so a diagram cannot reveal the answer.
 * - Unknown quantities are always drawn as '?' / dashed unknown bars.
 * - Real pictorial scenes and visual models are used instead of 4-step text boxes.
 * - Existing hand-authored illustrations are never replaced.
 */

export interface EnrichedIllustration {
  type: IllustrationType;
  data: Record<string, unknown>;
}

type Q = Pick<Question, 'subject' | 'topic' | 'subtopic' | 'question' | 'illustration_type' | 'illustration_data'> & {
  choices?: string[];
  correctIndex?: number;
};

const has = (text: string, ...words: string[]): boolean => words.some((w) => text.includes(w));

function numbersIn(text: string): number[] {
  const out: number[] = [];
  const re = /-?\d[\d,]*(?:\.\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const n = Number(m[0].replace(/,/g, ''));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function numberAfter(text: string, ...labels: string[]): number | undefined {
  for (const label of labels) {
    const idx = text.indexOf(label);
    if (idx >= 0) {
      const rest = text.slice(idx + label.length, idx + label.length + 24);
      const m = rest.match(/-?\d[\d,]*(?:\.\d+)?/);
      if (m) return Number(m[0].replace(/,/g, ''));
    }
  }
  return undefined;
}

const fmt = (n: number): string =>
  Number.isInteger(n) ? n.toLocaleString('en-US') : String(n);

/** Shorten a label so SVG text never overflows its box. */
const clip = (s: string, max = 26): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

type ConceptVariant =
  | 'compare'
  | 'scale'
  | 'force'
  | 'particles'
  | 'sequence'
  | 'motion'
  | 'percent_scene'
  | 'photosynthesis'
  | 'matchstick_scene'
  | 'grid_puzzle_scene'
  | 'cube_net_scene'
  | 'triangle_count_scene'
  | 'dice_scene'
  | 'budget_scene'
  | 'venn_scene'
  | 'order_line_scene'
  | 'calendar_cycle_scene'
  | 'pairing_network_scene'
  | 'interval_posts_scene'
  | 'grid_coord_scene'
  | 'thai_era_timeline'
  | 'dharma_pillars_scene'
  | 'gov_branches_scene'
  | 'thai_region_map'
  | 'thai_poem_meter'
  | 'food_chain'
  | 'water_cycle'
  | 'length_scene'
  | 'astronomy'
  | 'light_optics'
  | 'sound_wave'
  | 'plant_parts'
  | 'life_cycle'
  | 'static_electric'
  | 'energy_scene'
  | 'timeline_clock'
  | 'unit_ruler'
  | 'arithmetic_scene'
  | 'angle_scene'
  | 'compass_scene'
  | 'map_scale_scene'
  | 'contour_scene'
  | 'globe_grid_scene'
  | 'econ_curve_scene'
  | 'function_machine_scene'
  | 'pigeonhole_bag_scene'
  | 'asean_map_scene'
  | 'economics_factors_scene'
  | 'analogy_bridge_scene'
  | 'structure_slots_scene';

const SCENE_FALLBACK_STEPS: Partial<Record<ConceptVariant, string[]>> = {
  motion: ['สถานีเริ่มต้น', 'เคลื่อนที่เข้าหากัน', 'จุดสวนกัน ?', 'สิ่งที่โจทย์ถาม = ?'],
  percent_scene: ['ฐานเดิม 100%', 'ร้อยละที่โจทย์ให้', 'เทียบกับ 100 ช่อง', 'สิ่งที่โจทย์ถาม = ?'],
  photosynthesis: ['แสงแดดและน้ำ', 'แก๊สเข้าทางใบ = ?', 'ใบสร้างอาหาร', 'แก๊สที่ปล่อยออก = ?'],
  food_chain: ['ผู้ผลิต (พืช)', 'ผู้บริโภคพืช', 'ผู้บริโภคสัตว์', 'ผู้ย่อยสลาย'],
  water_cycle: ['น้ำระเหย', 'ควบแน่นเป็นเมฆ', 'ฝนตก', 'ไหลรวมลงแหล่งน้ำ'],
  length_scene: ['ช่วงแรกในโจทย์', 'ช่วงที่สองในโจทย์', 'ตัดออกตามโจทย์', 'ที่เหลือ = ?'],
  astronomy: ['แหล่งกำเนิดแสง', 'การโคจร/หมุนรอบตัวเอง', 'ตำแหน่งสัมพันธ์', 'ผลที่สังเกต = ?'],
  light_optics: ['แหล่งกำเนิดแสง', 'เดินทางเส้นตรง', 'กระทบวัตถุ/ตัวกลาง', 'ผลที่สังเกต = ?'],
  sound_wave: ['แหล่งกำเนิดสั่น', 'คลื่นผ่านตัวกลาง', 'หูรับเสียง', 'สมบัติเสียง = ?'],
  plant_parts: ['ราก', 'ลำต้น', 'ใบ', 'ดอกและผล'],
  life_cycle: ['ไข่', 'ตัวอ่อน', 'ดักแด้/วัยเด็ก', 'ตัวเต็มวัย'],
  static_electric: ['ขัดถูวัตถุ', 'ถ่ายโอนประจุ', 'แรงระหว่างประจุ', 'ผลที่เกิด = ?'],
  energy_scene: ['แหล่งพลังงาน', 'เปลี่ยนรูปพลังงาน', 'งานที่ได้', 'ผลกระทบ = ?'],
  timeline_clock: ['เวลาเริ่มต้น', 'ช่วงเวลา', 'เวลาสิ้นสุด', 'เวลาที่ถาม = ?'],
  unit_ruler: ['ค่าในหน่วยเดิม', 'เทียบขั้นหน่วย', 'หน่วยที่โจทย์ถาม', 'คำตอบ = ?'],
  arithmetic_scene: ['ตัวตั้งในโจทย์', 'ตัวดำเนินการ', 'จัดลำดับให้ถูก', 'ผลลัพธ์ = ?'],
  angle_scene: ['แขนของมุม', 'เทียบมุมฉาก 90°', 'ขนาดมุมในโจทย์', 'สิ่งที่ถาม = ?'],
  compass_scene: ['ทิศเหนือ (N) ด้านบน', 'สังเกตทิศอ้างอิง', 'หมุนหรือเทียบทิศ', 'ทิศที่ถาม = ?'],
  map_scale_scene: ['มาตราส่วนในโจทย์', 'ระยะบนแผนที่', 'เทียบระยะจริง', 'ระยะทางจริง = ?'],
  contour_scene: ['สังเกตเส้นชั้นความสูง', 'ระยะห่างระหว่างเส้น', 'วิเคราะห์ความชัน', 'ภูมิประเทศ = ?'],
  globe_grid_scene: ['ทรงกลมโลก', 'เส้นอ้างอิงแนวนอน/ตั้ง', 'เทียบตำแหน่ง', 'ชื่อเส้น = ?'],
  econ_curve_scene: ['แกนราคา (P)', 'แกนปริมาณ (Q)', 'ทิศทางราคาในโจทย์', 'ปริมาณที่เปลี่ยน = ?'],
};

function concept(
  title: string,
  variant: ConceptVariant,
  extra: Record<string, unknown>
): EnrichedIllustration {
  const steps = Array.isArray(extra.steps) && extra.steps.length > 0
    ? extra.steps
    : SCENE_FALLBACK_STEPS[variant];
  return {
    type: 'concept_diagram',
    data: {
      title: clip(title, 44),
      variant,
      caption: 'แผนภาพช่วยคิดจากเงื่อนไขในโจทย์ (แตะเพื่อขยาย)',
      ...extra,
      ...(steps ? { steps } : {}),
    },
  };
}

function compare(
  title: string,
  columns: Array<{ heading: string; lines: string[] }>,
  note?: string
): EnrichedIllustration {
  return concept(title, 'compare', {
    columns: columns.slice(0, 3).map((c) => ({
      heading: clip(c.heading, 28),
      lines: c.lines.slice(0, 6).map((l) => clip(l, 36)),
    })),
    note,
  });
}

function table(
  title: string,
  headers: string[],
  rows: string[][]
): EnrichedIllustration {
  return {
    type: 'chart_table',
    data: { title: clip(title, 48), headers, rows, caption: 'ตารางจัดข้อมูลจากโจทย์ (แตะเพื่อขยาย)' },
  };
}

function barModel(
  title: string,
  bars: Array<{ label: string; units: number; note?: string; isUnknown?: boolean }>,
  totalLabel?: string
): EnrichedIllustration {
  return {
    type: 'bar_model',
    data: {
      title: clip(title, 48),
      bars: bars.map((b) => ({ ...b, label: clip(b.label, 22), units: Math.max(1, Math.min(10, Math.round(b.units))) })),
      totalLabel,
      caption: 'บาร์โมเดลช่วยคิด (แตะเพื่อขยาย)',
    },
  };
}

/** Question-specific scaffold table used only when no semantic diagram matches. */
function givenDataTable(q: Q, title: string): EnrichedIllustration {
  const nums = numbersIn(q.question).slice(0, 6);
  const rows: string[][] = [['หัวข้อ', clip(q.subtopic || q.topic, 54)]];
  if (nums.length > 0) rows.push(['ตัวเลขที่โจทย์ให้', nums.map(fmt).join(' , ')]);
  const ask = q.question.split(/จง|ข้อใด|เท่าใด|กี่|หรือไม่/).pop()?.trim();
  rows.push(['สิ่งที่ต้องหา', ask ? clip(ask.replace(/[?.。]+$/, ''), 54) : '?']);
  return table(title, ['จัดข้อมูลก่อนคิด', 'รายละเอียด'], rows);
}


/* ------------------------------------------------------------ PIE CHART */
/**
 * Real pie chart from the label/percent pairs printed in the question
 * ("อ่านหนังสือ 35%, เล่นกีฬา 30%, วาดภาพ 20% และที่เหลือเล่นดนตรี").
 * The remainder slice is drawn at its true angle but labelled '?' so the
 * asked percent/count is never printed. Falls back to the scaffold table
 * when fewer than two labelled percents can be read safely.
 */
export function pieChartDiagram(q: Q): EnrichedIllustration | null {
  const text = q.question.replace(/\s+/g, ' ');
  const slices: Array<{ label: string; pct: number | null; isUnknown?: boolean }> = [];
  const pctRe = /(\d+(?:\.\d+)?)\s*%/g;
  let m: RegExpExecArray | null;
  let prevEnd = 0;
  while ((m = pctRe.exec(text)) !== null) {
    const pct = Number(m[1]);
    if (!(pct > 0 && pct < 100)) continue;
    let label = text.slice(prevEnd, m.index);
    prevEnd = m.index + m[0].length;
    // Keep only the segment naming this slice.
    label = label.split(/พบว่า|แบ่งเป็น|ดังนี้|คือ|ได้แก่|,/).pop() ?? label;
    label = label
      .replace(/^.*?(?:นักเรียน|ครอบครัวหนึ่ง|ทั้งหมด|รวม|จำนวน)\s*[\d,]+\s*(?:คน|บาท)?\s*/u, '')
      .replace(/^(?:และ|กับ|ส่วน|คิดเป็น|เป็น|มี|ชอบ|ที่ชอบ)\s*/u, '')
      .replace(/(?:คิดเป็น|เป็น|มีจำนวน|จำนวน|ร้อยละ)\s*$/u, '')
      .trim();
    if (!label || label.length > 28 || /\d/.test(label)) continue;
    if (slices.some((sl) => sl.label === label)) continue;
    slices.push({ label: clip(label, 22), pct });
  }
  if (slices.length < 2) return null;
  const givenSum = slices.reduce((sum, sl) => sum + (sl.pct ?? 0), 0);
  if (givenSum >= 100) return null;
  const remainder = Math.round((100 - givenSum) * 10) / 10;
  const remMatch = text.match(/ที่เหลือ(?:เป็น)?\s*([^,.;]+?)(?=\s+(?:มี|กี่|เท่า|คิดเป็น|ครอบครัว|นักเรียน)|$)/u);
  const remLabel = remMatch ? clip(remMatch[1].trim(), 22) : 'ส่วนที่เหลือ';
  slices.push({ label: remLabel || 'ส่วนที่เหลือ', pct: remainder, isUnknown: true });
  const totalMatch = text.match(/(\d[\d,]*)\s*(คน|บาท)/u);
  const totalLabel = totalMatch ? `ทั้งหมด ${totalMatch[1]} ${totalMatch[2]}` : 'ทั้งวงกลม 100%';
  return {
    type: 'chart_table',
    data: {
      kind: 'pie',
      title: 'แผนภูมิรูปวงกลมจากโจทย์',
      slices,
      totalLabel,
      headers: ['ส่วนของแผนภูมิ', 'ร้อยละ'],
      rows: slices.map((sl) => [sl.label, sl.isUnknown ? '?%' : `${sl.pct}%`]),
      caption: 'แผนภูมิรูปวงกลมแบ่งส่วนตามร้อยละในโจทย์ ส่วนที่ถามเป็น ? (แตะเพื่อขยาย)',
    },
  };
}

/* ----------------------------------------------------------- MOTION */

function askKind(q: Q): 'time' | 'distance' | 'speed' | 'other' {
  const tail = q.question.slice(-90);
  if (/กี่ชั่วโมง|กี่นาที|กี่วินาที|ใช้เวลา|นานเท่า|เวลาเท่า|เมื่อใด|กี่โมง|พบกันเวลา|สวนกันเวลา|ทันกันเวลา/.test(tail)) return 'time';
  if (/อัตราเร็ว|ความเร็ว/.test(tail) && /เท่าใด|กี่|เป็นเท่า/.test(tail)) return 'speed';
  if (/ระยะทาง|กี่กิโลเมตร|กี่เมตร|ห่างกันเท่า|ไกลเท่า/.test(tail)) return 'distance';
  if (/กี่ชั่วโมง|กี่นาที|ใช้เวลา/.test(q.question)) return 'time';
  return 'other';
}

/** Real pictorial motion diagram: stations, track, trains, arrows,
 *  given distance/speeds, and '?' on exactly what is asked. */
function motionDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const speeds: number[] = [];
  const speedRe = /(\d[\d,]*(?:\.\d+)?)\s*(?:กม\.|กิโลเมตร|เมตร|ม\.)\s*(?:\/|ต่อ)\s*(?:ชม\.|ชั่วโมง|วินาที|นาที)/g;
  let m: RegExpExecArray | null;
  while ((m = speedRe.exec(q.question)) !== null) speeds.push(Number(m[1].replace(/,/g, '')));
  const dist = numberAfter(q.question, 'ห่างกัน', 'ระยะทาง', 'ห่างจากกัน')
    ?? (() => {
      const mm = q.question.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:กม\.|กิโลเมตร)(?!\s*(?:\/|ต่อ))/);
      return mm ? Number(mm[1].replace(/,/g, '')) : undefined;
    })();
  const mode = has(t, 'ไล่ทัน', 'ไล่ตาม', 'วิ่งตาม', 'ออกตาม') ? 'chase'
    : has(t, 'วิ่งกลับ', 'ไปและกลับ', 'ไปกลับ', 'ขากลับ', 'เส้นทางเดิม') ? 'roundtrip' : 'toward';
  const ask = askKind(q);
  const askLabel = ask === 'time' ? 'เวลาที่ใช้ = ?'
    : ask === 'speed' ? 'อัตราเร็ว = ?'
    : ask === 'distance' ? 'ระยะทาง = ?' : 'สิ่งที่โจทย์ถาม = ?';
  const unit = has(q.question, 'เมตรต่อวินาที', 'เมตร/วินาที', 'ม./วินาที') ? 'ม./วินาที' : 'กม./ชม.';
  const times = [...q.question.matchAll(/(\d{1,2}[:.]\d{2})\s*น\./g)].map((tm) => `${tm[1]} น.`);
  const startA = times[0] ? `ออก ${times[0]}` : '';
  const startB = times[1] ? `ถึง ${times[1]}` : '';
  return concept('แผนภาพการเดินทาง', 'motion', {
    mode,
    distanceLabel: dist !== undefined && ask !== 'distance' ? `${fmt(dist)} กม.` : '',
    speedALabel: speeds[0] !== undefined ? `${fmt(speeds[0])} ${unit}` : startA,
    speedBLabel: speeds[1] !== undefined ? `${fmt(speeds[1])} ${unit}` : startB,
    askLabel,
    note: mode === 'toward' ? 'สวนทางกัน: รวมอัตราเร็วของทั้งสองขบวนก่อนคิดเวลา'
      : mode === 'chase' ? 'ไล่ตามกัน: ใช้อัตราเร็วส่วนต่างของทั้งสองคัน'
      : 'แยกคิดขาไปกับขากลับทีละช่วง',
  });
}

/* ---------------------------------------------------------- PERCENT */

function percentAskLabel(q: Q): string {
  const tail = q.question.slice(-110);
  if (/ร้อยละเท่า|กี่เปอร์เซ็นต์|กี่ร้อยละ|คิดเป็นร้อยละ|กำไรกี่เปอร์เซ็นต์|ขาดทุนกี่เปอร์เซ็นต์|เข้มข้น.*กี่เปอร์เซ็นต์|รูปร้อยละ/.test(tail)) return 'ร้อยละ = ? %';
  if (/ต้นทุนกี่|ราคาทุนกี่|ทุนกี่บาท|ซื้อมาราคาทุนกี่|มีต้นทุน|ราคาทุนของ/.test(tail)) return 'ต้นทุน = ? บาท';
  if (/ราคาป้ายไว้เดิมกี่|ติดราคาป้ายไว้เดิม|ราคาป้ายเดิมกี่/.test(tail)) return 'ราคาป้ายเดิม = ? บาท';
  if (/ตั้งราคาขาย|ต้องขาย.*กี่บาท|ขายไปในราคากี่บาท|ขาย.*ราคากี่บาท/.test(tail)) return 'ราคาขาย = ? บาท';
  if (/ต้องจ่าย|จ่ายเงิน|จ่ายจริงกี่|เงินสุทธิกี่/.test(tail)) return 'ราคาที่จ่าย = ? บาท';
  if (/ลดราคาให้กี่บาท|ส่วนลดกี่บาท|ลดลงกี่บาท|ลดกี่บาท/.test(tail)) return 'ส่วนลด = ? บาท';
  if (/เงินรวมดอกเบี้ย|เงินรวมพร|จะมีเงินรวม/.test(tail)) return 'เงินรวมดอกเบี้ย = ? บาท';
  if (/ดอกเบี้ย/.test(tail)) return 'ดอกเบี้ย = ? บาท';
  if (/กำไร.*กี่บาท|กำไรใบละกี่|กำไรหรือขาดทุนกี่บาท/.test(tail)) return 'กำไร/ขาดทุน = ? บาท';
  if (/ขาดทุน.*กี่บาท/.test(tail)) return 'ขาดทุน = ? บาท';
  if (/กี่กรัม|กี่มิลลิลิตร|กี่ลิตร|ปริมาณเท่า/.test(tail)) return 'ปริมาณที่ถาม = ?';
  if (/กี่คน|กี่ตัว|กี่ต้น|กี่หน้า|ทั้งหมดกี่/.test(tail)) return 'จำนวนที่ถาม = ?';
  return 'สิ่งที่โจทย์ถาม = ?';
}

function percentDiagram(q: Q, nums: number[]): EnrichedIllustration {
  const askLabel = percentAskLabel(q);
  const pcts = [
    ...[...q.question.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])),
    ...[...q.question.matchAll(/ร้อยละ\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])),
    ...[...q.question.matchAll(/(\d+(?:\.\d+)?)\s*เปอร์เซ็นต์/g)].map((m) => Number(m[1])),
  ].filter((n) => n > 0 && n <= 100);
  // When the question asks for the percent, do not shade the answer.
  const pctGiven = askLabel.startsWith('ร้อยละ') ? undefined : pcts[0];
  const fracInQ = q.question.match(/(\d+)\s*\/\s*(\d+)/);
  const money = q.question.match(/(\d[\d,]*)\s*บาท/);
  const baseAmt = money ? Number(money[1].replace(/,/g, '')) : nums.find((n) => n >= 100 && n !== pctGiven);
  const beforeAmt = money ? q.question.slice(Math.max(0, (money.index ?? 0) - 42), money.index) : '';
  const baseKind = /ติดราคา|ราคาป้าย|ป้ายราคา|ติดป้าย/.test(beforeAmt) ? 'ราคาป้าย'
    : /ฝากเงิน|เงินต้น|ฝาก/.test(beforeAmt) ? 'เงินต้น'
    : /ซื้อ|ทุน|ต้นทุน|รับมา|ราคาทุน/.test(beforeAmt) ? 'ต้นทุน'
    : /ขาย|ราคา/.test(beforeAmt) ? 'ราคาขาย'
    : 'ฐานเดิม';
  const baseLabel = fracInQ && askLabel.startsWith('ร้อยละ') && baseAmt === undefined
    ? `เศษส่วน ${fracInQ[1]}/${fracInQ[2]}`
    : baseAmt !== undefined
      ? `${baseKind} ${fmt(baseAmt)}${money ? ' บาท' : ''}`
      : 'ฐานเดิม 100%';
  const pctWord = has(q.question, 'กำไร') ? 'กำไร'
    : has(q.question, 'ขาดทุน') ? 'ขาดทุน'
    : has(q.question, 'ส่วนลด', 'ลดราคา') ? 'ส่วนลด'
    : has(q.question, 'ดอกเบี้ย') ? 'ดอกเบี้ย'
    : has(q.question, 'ความเข้มข้น', 'เข้มข้น') ? 'ความเข้มข้น'
    : 'ร้อยละ';
  return concept('ร้อยละจากฐาน 100 ส่วน', 'percent_scene', {
    pct: pctGiven !== undefined ? pctGiven : null,
    baseLabel,
    askLabel,
    steps: [
      `${baseLabel} = 100%`,
      pctGiven !== undefined ? `${pctWord} ${pctGiven}%` : 'ร้อยละที่โจทย์ถาม = ?',
      pcts.length > 1 && pctGiven !== undefined ? `ขั้นต่อไป ${pcts[1]}% จากฐานใหม่` : 'เทียบกับ 100 ช่อง',
      askLabel,
    ],
    note: pctGiven === undefined
      ? 'โจทย์ถามร้อยละ จึงยังไม่ระบายช่อง เทียบส่วนที่ให้กับทั้งหมด 100 ส่วน'
      : pcts.length > 1
        ? 'มีร้อยละสองขั้น ระบายขั้นแรกเทียบฐานเดิม ขั้นต่อไปคิดจากฐานใหม่'
        : 'ระบายช่องตามร้อยละที่โจทย์ให้ เทียบกับฐานเดิม 100 ช่อง',
  });
}

/* --------------------------------------------------------- FRACTIONS */

interface ParsedFraction {
  num: number;
  den: number;
  label: string;
  index: number;
  isWhole?: boolean;
}

/** All fractions in the question, incl. mixed numbers like 1 3/4.
 *  A preceding count is a mixed whole part only when the fraction part is
 *  proper (3 1/4); "นักเรียน 40 คน ... 18/40" must not become 40 18/40,
 *  and large mixed numbers (14 2/5, 18 3/4) are kept, not dropped. */
function fractionsIn(text: string): ParsedFraction[] {
  const out: ParsedFraction[] = [];
  const re = /(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    // Ignore school grade/room notation like "ป.4/1", "ป.6/2", "ม.1/1"
    const before = text.slice(Math.max(0, m.index - 4), m.index);
    if (/(?:ป\.|ม\.)$/.test(before)) continue;
    const wholeRaw = m[1] ? Number(m[1]) : 0;
    const part = Number(m[2]);
    const den = Number(m[3]);
    if (den < 2 || den > 100 || part <= 0) continue;
    const isMixed = wholeRaw > 0 && wholeRaw <= 30 && part < den;
    const num = isMixed ? wholeRaw * den + part : part;
    if (num > den * 30) continue;
    out.push({
      num,
      den,
      label: isMixed ? `${wholeRaw} ${part}/${den}` : `${part}/${den}`,
      index: m.index,
    });
    if (out.length >= 4) break;
  }
  return out;
}

/** Extracts whole-number operands participating in addition/subtraction with
 *  fractions (e.g. "5 - 2 3/4", "เชือกม้วนหนึ่งยาว 15 เมตร พ่อตัดไป 4 3/5 เมตร
 *  และตัดไป 3 7/10 เมตร") so both operands appear visually in the diagram. */
function injectWholeFractionOperands(text: string, list: ParsedFraction[]): ParsedFraction[] {
  if (list.length === 0 || list.length >= 4) return list;
  const out = [...list];

  // Pattern 1: Explicit arithmetic expression "W ± frac" or "frac ± W"
  const exprBefore = text.match(/(?:^|[^\d/])(\d{1,3})\s*([+\-−])\s*(?:\d+\s+)?\d+\s*\/\s*\d+/);
  if (exprBefore) {
    const whole = Number(exprBefore[1]);
    const idx = (exprBefore.index ?? 0);
    if (whole >= 1 && whole <= 200 && idx < out[0].index) {
      out.unshift({ num: whole, den: 1, label: String(whole), index: idx, isWhole: true });
      return out.slice(0, 4);
    }
  }
  const exprAfter = text.match(/(?:\d+\s+)?\d+\s*\/\s*\d+\s*([+\-−])\s*(\d{1,3})(?![\d/])/);
  if (exprAfter) {
    const whole = Number(exprAfter[2]);
    const idx = (exprAfter.index ?? 0) + exprAfter[0].length - exprAfter[2].length;
    if (whole >= 1 && whole <= 200 && idx > out[out.length - 1].index) {
      out.push({ num: whole, den: 1, label: String(whole), index: idx, isWhole: true });
      return out.slice(0, 4);
    }
  }

  // Pattern 2: Word problem starting with whole measurement before subtracting/cutting fractions
  // e.g. "เชือกม้วนหนึ่งยาว 15 เมตร พ่อตัดไป 4 3/5 เมตร และตัดไป 3 7/10 เมตร"
  const prefix = text.slice(0, out[0].index);
  const wholeLead = prefix.match(/(?:ยาว|มีน้ำ|มีเชือก|มีผ้า|มีริบบิ้น|หนัก|มีอยู่|ทั้งหมด|มีแป้ง|มีน้ำตาล)\s*(\d{1,3})\s*(เมตร|เซนติเมตร|กิโลกรัม|ลิตร|กิโลเมตร)/);
  if (wholeLead && /ตัด|ตักออก|ใช้ไป|แบ่งไป|กินไป|เหลือ/.test(text)) {
    const whole = Number(wholeLead[1]);
    if (whole >= 1 && whole <= 200) {
      out.unshift({
        num: whole,
        den: 1,
        label: `${whole} ${wholeLead[2]}`,
        index: wholeLead.index ?? 0,
        isWhole: true,
      });
      return out.slice(0, 4);
    }
  }

  return out;
}

function fractionDiagram(q: Q): EnrichedIllustration | null {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  let list = fractionsIn(q.question);
  const thaiMixed = q.question.match(/(?:จำนวนคละ\s*)?(\d+)\s*เศษ\s*(\d+)\s*ส่วน\s*(\d+)/)
    || q.question.match(/เศษ\s*(\d+)\s*ส่วน\s*(\d+)/);
  if (list.length === 0 && thaiMixed) {
    const hasWhole = thaiMixed.length > 3 && thaiMixed[3] !== undefined && /จำนวนคละ/.test(q.question);
    const whole = hasWhole ? Number(thaiMixed[1]) : 0;
    const part = Number(hasWhole ? thaiMixed[2] : thaiMixed[1]);
    const den = Number(hasWhole ? thaiMixed[3] : thaiMixed[2]);
    if (den >= 2 && part > 0) {
      list.push({ num: whole * den + part, den, label: whole ? `${whole} ${part}/${den}` : `${part}/${den}`, index: thaiMixed.index ?? 0 });
    }
  }
  if (list.length === 0 && has(q.question, 'เศษส่วน', 'จำนวนคละ') && Array.isArray(q.choices) && q.choices.length >= 2) {
    const choiceFracs: ParsedFraction[] = [];
    for (const ch of q.choices) {
      const f = fractionsIn(String(ch))[0];
      if (f) choiceFracs.push(f);
    }
    if (choiceFracs.length >= 2) {
      list = choiceFracs.slice(0, 4);
    }
  }
  if (list.length === 0) return null;

  list = injectWholeFractionOperands(q.question, list);

  const compareMode = has(q.question, 'มากกว่า', 'น้อยกว่า', 'เปรียบเทียบ', 'เรียงลำดับ', 'เศษส่วนใดมีค่า')
    || /ใคร.*(มากที่สุด|น้อยที่สุด|ไกลที่สุด|ใกล้ที่สุด)/.test(q.question);

  // Operators actually printed between the operands, in order.
  const printedOps: string[] = [];
  for (let i = 0; i + 1 < list.length; i++) {
    const between = q.question.slice(list[i].index, list[i + 1].index);
    const opMatch = between.match(/[+×÷]|−|(?<=\s)-(?=\s)/);
    if (opMatch) printedOps.push(opMatch[0] === '-' ? '−' : opMatch[0]);
  }

  let ops: string[] = [];
  if (compareMode) ops = list.slice(1).map(() => 'เทียบกับ');
  else if (printedOps.length === list.length - 1 && list.length > 1) ops = printedOps;
  else if (list.length > 1) {
    // Check explicit division wording BEFORE generic 'คูณ' from topic titles like "การคูณและหารเศษส่วน"
    const isWordDiv = has(q.question, 'แบ่งตัด', 'ตัดแบ่ง', 'แบ่งใส่ขวด', 'แบ่งเป็นขวด', 'แบ่งใส่ถุง', 'ท่อนละ', 'ชิ้นละ', 'ขวดละ', 'ถุงละ', 'ใบละ', 'แก้วละ')
      || (/แบ่ง.*เท่า/.test(q.question) && /กี่ท่อน|กี่เส้น|กี่ชิ้น|กี่ขวด|กี่ถุง|กี่ส่วน/.test(q.question))
      || (has(t, 'ผลหาร', 'หารเศษส่วน') && !has(q.question, 'คูณ'));
    const wordOp = isWordDiv ? '÷'
      : /ชั่วโมงละ|ต่อชั่วโมง/.test(q.question) && /เวลา|ชั่วโมง/.test(q.question) ? '×'
      : has(q.question, 'ของความยาว', 'ของพื้นที่', 'ของทั้งหมด') && has(q.question, 'ตัดใช้ไป', 'ใช้ไป', 'คิดเป็น') ? '×'
      : has(q.question, 'ของที่เหลือ', 'ของส้มที่เหลือ', 'ของเงาะที่เหลือ', 'ช่วงบ่ายขายไปอีก', 'ตอนบ่ายขายไปอีก') ? '→'
      : has(q.question, 'ต่อกัน', 'รวมกัน', 'เทเพิ่ม', 'ยาวรวม', 'กินเค้กรวม') || has(t, 'บวกเศษส่วน', 'บวกจำนวนคละ', 'ผลบวก') ? '+'
      : has(q.question, 'ตักออก', 'ตัดไป', 'ตัดออก', 'ตัดใช้', 'เหลือ', 'สั้นกว่า', 'แบ่งให้น้อง') || has(t, 'ลบเศษส่วน', 'ลบจำนวนคละ', 'ผลต่าง', 'บวกลบ') ? '−'
      : has(t, 'ผลคูณ', 'คูณเศษส่วน') ? '×'
      : has(t, 'ผลหาร', 'หารเศษส่วน') ? '÷'
      : 'เทียบกับ';
    ops = list.slice(1).map(() => wordOp);
  }

  const askLabel = compareMode ? 'เทียบค่าให้ถูก = ?'
    : ops.includes('→') ? 'ที่เหลือ = ?'
    : list.length > 1 ? 'ผลลัพธ์ = ?' : '';
  const expr = compareMode && list.length >= 3
    ? list.map((f) => f.label).join(', ')
    : list.map((f, i) => (i === 0 ? f.label : `${ops[i - 1] || 'เทียบกับ'} ${f.label}`)).join(' ');
  const titlePrefix = compareMode && list.length >= 3 ? 'เปรียบเทียบเศษส่วน' : 'รูปเศษส่วน';
  return {
    type: 'fraction_number_line',
    data: {
      title: clip(`${titlePrefix} ${expr}`, 48),
      fractions: list.map(({ num, den, label, isWhole }) => ({ num, den, label, ...(isWhole ? { isWhole: true } : {}) })),
      op: ops[0] || '',
      ops,
      askLabel,
      caption: 'แถบและวงกลมระบายส่วนตามเศษส่วนในโจทย์ (แตะเพื่อขยาย)',
    },
  };
}

/* ------------------------------------------------------- FOOD CHAIN */

/** Organisms named in the prompt, in energy-flow order. Handles:
 *  - "หญ้า → กระต่าย → สุนัขจิ้งจอก" (with or without quotes)
 *  - Multi-chain food webs "หญ้า → กระต่าย → สุนัขจิ้งจอก → เสือ และ หญ้า → ..."
 *  - "สาหร่ายถูกกินโดยลูกน้ำ ลูกน้ำถูกกินโดยปลาเล็ก ..."
 *  - "กบกินตั๊กแตน ตั๊กแตนกินหญ้า งูกินกบ"
 */
function foodChainLabels(q: Q): string[] {
  const text = q.question.replace(/["“”'‘’()]/g, ' ');
  const clean = (raw: string): string => raw
    .replace(/^.*[:：]/, '')
    .replace(/^(ในแผนภาพโซ่อาหาร|ในโซ่อาหาร|ในสายใยอาหาร|จากโซ่อาหาร|โซ่อาหาร|สายใยอาหาร|ห่วงโซ่อาหาร|ในห่วงโซ่อาหาร|ใน|และ|ส่วน|จากนั้น|ต่อมา|แล้ว)\s*/, '')
    .replace(/(แห่งหนึ่ง|ในบึง|ในแหล่งน้ำ|ในระบบนิเวศนี้|ในโซ่อาหาร|ในสายใยอาหาร).*$/, '')
    .replace(/\s*(หาก|ถ้า|เมื่อ|หัวลูกศร|สิ่งใด|ข้อใด|สิ่งมีชีวิตใด|จะเกิด|อยากทราบ).*$/, '')
    .trim();
  const valid = (label: string): boolean =>
    label.length >= 2 && label.length <= 20
    && !/\d|หาก|ถ้า|สิ่งใด|ข้อใด|เกิดขึ้น|ลดลง|เพิ่มขึ้น|หัวลูกศร|ความหมาย|ไปข้อ|กลุ่ม/.test(label);

  // 1) Direct arrow chains anywhere in the prompt (handles prefixes like "หาก...", "ข้อใด...", "จากโซ่อาหาร:")
  if (text.includes('→') || text.includes('->')) {
    const normalized = text.replace(/->/g, '→');
    const arrowMatch = normalized.match(/([ก-๙a-zA-Z]{2,20}(?:\s*→\s*[ก-๙a-zA-Z]{2,20}){2,5})/);
    if (arrowMatch) {
      const parts = arrowMatch[1].split('→').map((s) => clean(s.trim()));
      const labels = parts.filter(valid);
      if (labels.length >= 3 && !labels.some((l) => /และ|หรือ/.test(l))) {
        return labels.slice(0, 5);
      }
    }
  }

  // Helper to assemble a directed chain from prey -> predator edges
  const buildFromEdges = (edges: Array<[string, string]>): string[] => {
    const next = new Map<string, string[]>();
    const hasPred = new Set<string>();
    const nodes = new Set<string>();
    for (const [prey, pred] of edges) {
      if (!valid(prey) || !valid(pred) || prey === pred) continue;
      nodes.add(prey);
      nodes.add(pred);
      hasPred.add(pred);
      const arr = next.get(prey) || [];
      if (!arr.includes(pred)) arr.push(pred);
      next.set(prey, arr);
    }
    const roots = [...nodes].filter((n) => !hasPred.has(n));
    let best: string[] = [];
    const dfs = (cur: string, path: string[]) => {
      if (path.length > best.length) best = [...path];
      if (path.length >= 5) return;
      for (const nx of next.get(cur) || []) {
        if (!path.includes(nx)) dfs(nx, [...path, nx]);
      }
    };
    for (const r of (roots.length > 0 ? roots : [...nodes])) dfs(r, [r]);
    return best.length >= 3 ? best.slice(0, 5) : [];
  };

  // 2) Passive voice: "XถูกกินโดยY" (handles "หญ้าถูกกินโดยตั๊กแตนและกระต่าย, ตั๊กแตนถูกกินโดยกบ, ...")
  const eaten = [...text.matchAll(/([ก-๙]{2,18}?)ถูกกินโดย([ก-๙]{2,24})/g)];
  if (eaten.length >= 2) {
    const edges: Array<[string, string]> = [];
    for (const m of eaten) {
      const prey = clean(m[1].split(/\s+/).slice(-1)[0]);
      const rawPreds = m[2].split(/\s+/)[0].split('และ');
      for (const rp of rawPreds) {
        const pred = clean(rp.replace(/ส่วน$/, ''));
        if (valid(prey) && valid(pred)) edges.push([prey, pred]);
      }
    }
    const chain = buildFromEdges(edges);
    if (chain.length >= 3) return chain;
  }

  // 3) Active voice: "ตั๊กแตนกินหญ้า นกกินตั๊กแตน และงูกินนก" / "กวางกินหญ้า เสือกินกวาง"
  const active = [...text.matchAll(/(?:^|[\s,และ])([ก-๙]{2,14}?)กิน([ก-๙]{2,14})(?=[\s,.]|$)/g)];
  if (active.length >= 2) {
    const stopObj = /^(พืช|สัตว์|ซาก|อาหาร|ทั้งพืช|เนื้อ|แมลงได้|กัน)$/;
    const edges: Array<[string, string]> = [];
    for (const m of active) {
      const pred = clean(m[1].replace(/^และ/, ''));
      const prey = clean(m[2]);
      if (stopObj.test(prey) || stopObj.test(pred)) continue;
      if (valid(prey) && valid(pred)) edges.push([prey, pred]);
    }
    const chain = buildFromEdges(edges);
    if (chain.length >= 3) return chain;
  }

  return [];
}

function foodChainDiagram(q: Q): EnrichedIllustration {
  const labels = foodChainLabels(q);
  const chain = labels.length >= 3 ? labels : ['ผู้ผลิต (พืช)', 'ผู้บริโภคพืช', 'ผู้บริโภคสัตว์', 'ผู้ย่อยสลาย'];
  return concept('โซ่อาหารและการถ่ายทอดพลังงาน', 'food_chain', {
    chain,
    steps: chain.slice(0, 4),
    note: 'ลูกศรชี้ไปทางผู้ที่ได้รับพลังงาน',
  });
}

/* ------------------------------------------------------ LENGTH SCENE */

/** Rope/ribbon/cloth/wood joined/cut OR divided into equal segments:
 *  draws real segments with the given numbers and '?' for the unknown. */
function lengthSceneDiagram(q: Q): EnrichedIllustration | null {
  const object = ['เชือกฟาง', 'เชือก', 'ริบบิ้น', 'ลวด', 'สายยาง', 'ไม้ท่อน', 'ท่อนไม้', 'ผ้าไหม', 'ผ้า', 'แถบกระดาษ']
    .find((w) => q.question.includes(w)) || 'เชือก';
  // Compound length like "18 เมตร 40 เซนติเมตร" divided into N equal pieces
  const compound = q.question.match(/(\d[\d,]*)\s*เมตร\s*(\d[\d,]*)\s*เซนติเมตร/);
  const dividePieces = q.question.match(/(?:แบ่ง(?:ตัด)?|ตัดแบ่ง)[^0-9]{0,20}(\d+)\s*(เส้น|ท่อน|ชิ้น|ผืน|ส่วน)/);
  const pieceLen = q.question.match(/(?:ท่อนละ|เส้นละ|ชิ้นละ|ผืนละ|ยาวท่อนละ)\s*(\d[\d,]*(?:\.\d+)?)\s*(เซนติเมตร|เมตร|ซม\.|ม\.)/);
  const amounts = [...q.question.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(เซนติเมตร|เมตร|กิโลกรัม|กรัม|ลิตร|มิลลิลิตร|ซม\.|ม\.)/g)]
    .map((m) => ({
      value: Number(m[1].replace(/,/g, '')),
      unit: m[2],
      label: `${m[1]} ${m[2]}`,
      index: m.index ?? 0,
    }));

  // Mode 1: Equal division (e.g., "เชือกยาว 19.2 เมตร แบ่งตัดเป็น 6 เส้นเท่า ๆ กัน",
  // "เชือกยาว 7.5 เมตร ตัดแบ่งเป็นท่อนละ 0.25 เมตร", "18 เมตร 40 ซม. แบ่ง 8 เส้น")
  if (dividePieces || pieceLen) {
    const totalLabel = compound
      ? `${compound[1]} ม. ${compound[2]} ซม.`
      : amounts[0]?.label;
    if (!totalLabel) return null;
    if (dividePieces) {
      const count = Number(dividePieces[1]);
      const unitWord = dividePieces[2];
      const askUnit = /กี่เซนติเมตร/.test(q.question) ? 'ซม.' : /กี่เมตร/.test(q.question) ? 'ม.' : '';
      return concept(`แบ่ง${object}เป็น ${count} ${unitWord}เท่า ๆ กัน`, 'length_scene', {
        mode: 'divide',
        object,
        totalLabel,
        pieceCount: Math.max(2, Math.min(8, count)),
        pieceCountLabel: `${count} ${unitWord}เท่ากัน`,
        pieceLabel: askUnit ? `? ${askUnit}` : '?',
        askLabel: `แต่ละ${unitWord} = ?`,
        note: `แบ่งความยาวทั้งหมด ${totalLabel} ออกเป็น ${count} ส่วนเท่า ๆ กัน`,
      });
    }
    if (pieceLen) {
      const eachLabel = `${pieceLen[1]} ${pieceLen[2]}`;
      return concept(`ตัดแบ่ง${object}ท่อนละเท่า ๆ กัน`, 'length_scene', {
        mode: 'divide',
        object,
        totalLabel,
        pieceCount: 5,
        pieceCountLabel: 'แบ่งได้กี่ส่วน = ?',
        pieceLabel: eachLabel,
        askLabel: /เหลือ/.test(q.question) ? 'จำนวนชิ้นและที่เหลือ = ?' : 'จำนวนท่อน = ?',
        note: `ความยาวทั้งหมด ${totalLabel} ตัดแบ่งส่วนละ ${eachLabel}`,
      });
    }
  }

  // Mode 2: Join / cut segments (same unit throughout)
  if (amounts.length < 2) return null;
  const cutIdx = q.question.search(/ตัดออก|ตัดไป|ตัดทิ้ง|ตัดเย็บ|ใช้ไป|หักออก/);
  const segments = amounts.slice(0, 4).map((a) => ({
    label: a.label,
    value: a.value,
    kind: cutIdx >= 0 && a.index > cutIdx ? 'cut' : 'add',
  }));
  if (!segments.some((sg) => sg.kind === 'cut') && segments.length >= 3) {
    segments[segments.length - 1].kind = 'cut';
  }
  const hasMultipleCutFromOne = segments[0]?.kind === 'add' && segments.slice(1).every((sg) => sg.kind === 'cut');
  return concept(`รูป${object}แบ่งช่วงตามโจทย์`, 'length_scene', {
    mode: hasMultipleCutFromOne ? 'cut_from_total' : 'join_cut',
    object,
    unit: amounts[0].unit,
    segments,
    askLabel: 'ที่เหลือ = ?',
    steps: [...segments.slice(0, 3).map((sg) => (sg.kind === 'cut' ? `ตัดออก ${sg.label}` : sg.label)), 'ที่เหลือ = ?'],
    note: hasMultipleCutFromOne
      ? 'ความยาวเริ่มต้นหักออกทีละช่วงตามที่โจทย์ตัดใช้'
      : 'รวมช่วงที่ต่อกันก่อน แล้วจึงหักช่วงที่ตัดออก',
  });
}

/** True only when the prompt really converts a quantity between two different
 *  units of one dimension (e.g., "3 กม. 450 ม. ยาวกี่เมตร", "3 ม. 45 ซม. คิดเป็นกี่ซม.").
 *  Multi-step word problems with same/mixed units are NOT unit-ladder questions. */
function isUnitConversion(q: Q): boolean {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  if (has(t, 'แปลงหน่วย', 'เปลี่ยนหน่วย')) return true;
  // Multi-step division or pouring problems belong to length/bar models, not unit ladder
  if (/ตักออก|รดต้นไม้|ตัดแบ่ง|แบ่งตัด|แบ่งเป็น/.test(q.question)) return false;
  const dims: string[][] = [
    ['กิโลเมตร', 'เมตร', 'เซนติเมตร', 'มิลลิเมตร'],
    ['กิโลกรัม', 'กรัม', 'มิลลิกรัม', 'ตัน', 'ขีด'],
    ['ลิตร', 'มิลลิลิตร', 'ลูกบาศก์เซนติเมตร'],
    ['ตารางกิโลเมตร', 'ตารางเมตร', 'ตารางวา', 'ไร่', 'งาน'],
    ['ชั่วโมง', 'นาที', 'วินาที'],
  ];
  const unitPresent = (u: string): boolean =>
    new RegExp(`(?<!กิโล|เซนติ|มิลลิ|ตาราง)${u}`).test(q.question);
  return dims.some((units) => units.filter(unitPresent).length >= 2)
    && /เท่ากับ|คิดเป็นกี่|เป็นกี่|ยาวกี่(เซนติเมตร|เมตร)|หนักกี่(กรัม|กิโลกรัม)|กี่(เซนติเมตร|เมตร|กรัม|กิโลกรัม|มิลลิลิตร|ลิตร|นาที|วินาที|ตารางวา|ไร่)/.test(q.question);
}

function unitRulerDiagram(q: Q): EnrichedIllustration {
  const unitRegex = /(\d[\d,]*(?:\.\d+)?)\s*(กิโลเมตร|เซนติเมตร|มิลลิเมตร|เมตร|กิโลกรัม|มิลลิกรัม|กรัม|มิลลิลิตร|ลิตร|ชั่วโมง|นาที|วินาที|ตารางวา|ไร่|งาน)/g;
  const found = [...q.question.matchAll(unitRegex)].map((m) => `${m[1]} ${m[2]}`);
  const targetM = q.question.match(/(?:เป็นกี่|เท่ากับกี่|ยาวกี่|หนักกี่|จุกี่|กี่)\s*(กิโลเมตร|เซนติเมตร|มิลลิเมตร|เมตร|กิโลกรัม|มิลลิกรัม|กรัม|มิลลิลิตร|ลิตร|ชั่วโมง|นาที|วินาที|ตารางวา|ไร่)/);
  const fromLabel = found.length > 0 ? found.slice(0, 2).join(' + ') : 'ค่าที่โจทย์ให้';
  const toUnit = targetM ? targetM[1] : 'หน่วยที่ถาม';
  const hint = /กิโลเมตร|เมตร|เซนติเมตร/.test(q.question)
    ? '1 กม. = 1,000 ม. · 1 ม. = 100 ซม.'
    : /กิโลกรัม|กรัม/.test(q.question)
      ? '1 กก. = 1,000 กรัม'
      : /ลิตร|มิลลิลิตร/.test(q.question)
        ? '1 ลิตร = 1,000 มล.'
        : /ชั่วโมง|นาที|วินาที/.test(q.question)
          ? '1 ชม. = 60 นาที · 1 นาที = 60 วินาที'
          : 'เทียบอัตราส่วนระหว่างหน่วยเดิมกับหน่วยที่ถาม';
  return concept('สเกลเทียบหน่วยวัดจากโจทย์', 'unit_ruler', {
    fromLabel: clip(fromLabel, 28),
    toLabel: `? ${toUnit}`,
    note: hint,
  });
}

/* ----------------------------------------------------- TIMELINE CLOCK */

function timelineClockDiagram(q: Q): EnrichedIllustration {
  const times = [...q.question.matchAll(/(\d{1,2}[:.]\d{2})\s*(?:น\.)?/g)].map((m) => `${m[1].replace('.', ':')} น.`);
  const durMatch = q.question.match(/(\d[\d,]*)\s*(ชั่วโมง|นาที|วินาที|วัน)/);
  const startLabel = times[0] || (durMatch ? `${durMatch[1]} ${durMatch[2]}` : 'เวลาเริ่มต้น');
  const endLabel = times[1] || (/เวลาสิ้นสุด|ถึง.*เวลาใด|กี่โมง/.test(q.question) ? 'เวลาสิ้นสุด = ?' : 'เวลาเป้าหมาย = ?');
  const midLabel = times.length >= 2
    ? 'ช่วงเวลา = ?'
    : durMatch && times.length === 1
      ? `+ ${durMatch[1]} ${durMatch[2]}`
      : 'เปลี่ยนหน่วยเวลา = ?';
  return concept('แผนภาพเวลาและช่วงเวลา', 'timeline_clock', {
    startLabel,
    midLabel,
    endLabel,
    note: 'ระวัง 1 ชั่วโมง = 60 นาที และ 1 นาที = 60 วินาที',
  });
}

/* --------------------------------------------------- ARITHMETIC SCENE */

function arithmeticSceneDiagram(q: Q): EnrichedIllustration {
  // Extract an explicit math expression if present (e.g. "(2,450 - 890) ÷ 13 + 75", "0.36 × 1.5 ÷ 0.09")
  const exprM = q.question.match(/([(\d][\d,.\s()+\-−×÷*☆□△?]+?[+\-−×÷*][\d,.\s()+\-−×÷*☆□△?]*\d)/);
  if (exprM && exprM[1].trim().length >= 5) {
    const cleanExpr = exprM[1].trim().replace(/\s+/g, ' ');
    return concept('แผนภาพนิพจน์คำนวณจากโจทย์', 'arithmetic_scene', {
      mode: 'expression',
      expression: clip(cleanExpr, 38),
      askLabel: '= ?',
      note: 'ทำในวงเล็บก่อน จากนั้นคูณหรือหาร แล้วจึงบวกหรือลบจากซ้ายไปขวา',
    });
  }

  // Word problem with two clear quantities (e.g. 325 โหล × 12 เล่ม, 248 ลัง × 36 ผล, 195 คน ÷ ...)
  const nums = numbersIn(q.question).filter((n) => n !== 4 && n !== 5 && n !== 6 || !/ป\.[456]/.test(q.question));
  const a = nums[0];
  const b = nums[1];
  const op = /แบ่ง|เช่า|กี่คัน|กี่กล่อง|กี่ถุง|กี่ลัง|เฉลี่ย|ท่อนละ|คนละ|หาร/.test(q.question) ? '÷'
    : /โหลละ|ลังละ|กล่องละ|ถุงละ|อันละ|ใบละ|ชิ้นละ|กิโลกรัมละ|คูณ|เท่าของ/.test(q.question) ? '×'
    : /เหลือ|หัก|ต่างกัน|น้อยกว่า|ลดลง|ตัดออก|จ่ายไป/.test(q.question) ? '−'
    : '+';
  return concept('แผนภาพความสัมพันธ์ตัวเลขในโจทย์', 'arithmetic_scene', {
    mode: 'operands',
    leftLabel: a !== undefined ? fmt(a) : 'จำนวนที่ 1',
    rightLabel: b !== undefined ? fmt(b) : 'จำนวนที่ 2',
    op,
    askLabel: 'ผลลัพธ์ = ?',
    note: 'จับคู่ตัวเลขจริงจากโจทย์ให้ตรงกับการดำเนินการก่อนคำนวณ',
  });
}

/* ------------------------------------------------------------ STATISTICS */

type StatBar = { label: string; value: number; isUnknown?: boolean };

function chartBars(title: string, bars: StatBar[], note?: string): EnrichedIllustration {
  if (bars.length > 8) {
    return table(title, ['รายการ', 'ค่า'], bars.map((b) => [b.label, b.isUnknown ? '?' : fmt(b.value)]));
  }
  return {
    type: 'chart_table',
    data: {
      title: clip(title, 48),
      bars,
      note,
      caption: 'แผนภูมิข้อมูลในโจทย์ (แตะเพื่อขยาย)',
    },
  };
}

function labelledStatPairs(q: Q): StatBar[] {
  const text = q.question;
  const pairs: StatBar[] = [];
  const push = (label: string, raw: string) => {
    const value = Number(raw.replace(/,/g, ''));
    if (Number.isFinite(value) && !pairs.some((b) => b.label === label)) pairs.push({ label, value });
  };
  for (const m of text.matchAll(/(?:วัน)?(จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัสฯ|ศุกร์|เสาร์|อาทิตย์)\s*(?:ได้|ขายได้)?\s*(\d[\d,]*)/g)) push(m[1], m[2]);
  if (pairs.length >= 3) return pairs;
  pairs.length = 0;
  for (const m of text.matchAll(/(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.)\s*(\d[\d,]*)/g)) push(m[1], m[2]);
  if (pairs.length >= 3) return pairs;
  pairs.length = 0;
  for (const m of text.matchAll(/เดือน(แรก|สอง|สาม|สี่|ห้า|หก|ที่\s*\d+)\s*(?:ขาย)?\s*(\d[\d,]*)/g)) push(`เดือน${m[1].replace(/\s+/g, '')}`, m[2]);
  if (pairs.length >= 3) {
    const askMonth = text.match(/เดือนที่(สี่|ห้า|หก|เจ็ด|แปด)\s*(?:ขายได้|ได้)?\s*กี่/);
    if (askMonth && !pairs.some((b) => b.label === `เดือนที่${askMonth[1]}`)) {
      pairs.push({ label: `เดือนที่${askMonth[1]}`, value: 0, isUnknown: true });
    }
    return pairs;
  }
  pairs.length = 0;
  if (/ตาราง|แผนภูมิ|บันทึกจำนวน|บันทึกยอด|แสดง/.test(text)) {
    const afterColon = text.includes(':') ? text.slice(text.indexOf(':') + 1) : text;
    for (const seg of afterColon.split(',')) {
      const m = seg.trim().match(/^([ก-๙][ก-๙ ]{0,20}?)\s+(\d[\d,]*)\s*(?:เล่ม|คน|แก้ว|ต้น|บาท|คะแนน|หน้า|กิโลกรัม|กก\.)?(?:\s|$)/);
      if (m && !/นักเรียน|จำนวน|รวม|ทั้งหมด|เฉลี่ย|สัปดาห์|วัน|เดือน|เท่ากับ|บันทึก/.test(m[1])) push(m[1].trim(), m[2]);
    }
    if (pairs.length >= 3) return pairs;
    pairs.length = 0;
    for (const m of afterColon.matchAll(/([ก-๙]{2,14})\s+(\d[\d,]*)\s+(?:คน|เล่ม|แก้ว|ต้น|บาท|คะแนน|หน้า)/g)) {
      if (!/นักเรียน|จำนวน|รวม|ทั้งหมด|เฉลี่ย/.test(m[1])) push(m[1], m[2]);
    }
    if (pairs.length >= 3) return pairs;
  }
  return [];
}

function commaDataList(q: Q): { values: number[]; labelPrefix: string } | null {
  const NUM = String.raw`-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
  const re = new RegExp(`${NUM}(?:\\s*,\\s*${NUM})+(?:\\s*,?\\s*และ\\s*${NUM})?`, 'g');
  let best: { values: number[]; index: number } | null = null;
  for (const m of q.question.matchAll(re)) {
    const values = (m[0].match(new RegExp(NUM, 'g')) || []).map((x) => Number(x.replace(/,/g, '')));
    if (values.length >= 3 && (!best || values.length > best.values.length)) {
      best = { values, index: m.index ?? 0 };
    }
  }
  if (!best) return null;
  const before = q.question.slice(Math.max(0, best.index - 48), best.index);
  const labelPrefix = /วันละ|วัน/.test(before) ? 'วันที่'
    : /ครั้ง/.test(before) ? 'ครั้งที่'
    : /คน/.test(before) ? 'คนที่'
    : /เดือน/.test(before) ? 'เดือนที่'
    : /สัปดาห์/.test(before) ? 'สัปดาห์ที่'
    : /วิชา/.test(before) ? 'วิชาที่'
    : 'ข้อมูล';
  return { values: best.values, labelPrefix };
}

function statsDiagram(q: Q): EnrichedIllustration {
  const text = q.question;
  const pairs = labelledStatPairs(q);
  if (pairs.length >= 3) {
    return chartBars('แผนภูมิแท่งจากข้อมูลในโจทย์', pairs,
      /เฉลี่ย/.test(text) ? 'รวมค่าทุกแท่งแล้วหารด้วยจำนวนแท่ง = ?' : undefined);
  }
  const list = commaDataList(q);
  if (list) {
    const bars: StatBar[] = list.values.map((v, i) => ({ label: `${list.labelPrefix} ${i + 1}`, value: v }));
    const totalMatch = text.match(/ทั้ง\s*(\d+)\s*(ครั้ง|คน|วัน|เดือน)/);
    const askItem = text.match(/(ครั้งที่|คนที่|วันที่|เดือนที่)\s*(\d+)[^0-9]{0,44}(?:กี่|เท่าใด|ต้องสอบ|สอบได้)/);
    if (totalMatch && Number(totalMatch[1]) === bars.length + 1) {
      const unit = totalMatch[2] === 'ครั้ง' ? 'ครั้งที่' : totalMatch[2] === 'คน' ? 'คนที่' : totalMatch[2] === 'วัน' ? 'วันที่' : 'เดือนที่';
      bars.push({ label: `${unit} ${totalMatch[1]}`, value: 0, isUnknown: true });
    } else if (askItem && Number(askItem[2]) === bars.length + 1) {
      bars.push({ label: `${askItem[1]} ${askItem[2]}`, value: 0, isUnknown: true });
    }
    const givenAvg = text.match(/เฉลี่ย(?:เท่ากับ|เป็น)\s*(\d[\d,]*)/);
    const note = /มัธยฐาน/.test(text)
      ? 'เรียงข้อมูลจากน้อยไปมากก่อนหาค่ากลาง = ?'
      : bars.some((b) => b.isUnknown) && givenAvg
        ? `ค่าเฉลี่ยที่โจทย์กำหนด ${givenAvg[1]} ค่าที่ขาด = ?`
        : /เฉลี่ย/.test(text)
          ? 'รวมข้อมูลทุกแท่งแล้วหารด้วยจำนวนแท่ง = ?'
          : undefined;
    return chartBars('แผนภูมิแท่งจากข้อมูลในโจทย์', bars, note);
  }
  const groups = [...text.matchAll(/นักเรียน(ชาย|หญิง)\s*(\d+)\s*คนมี[^0-9]*เฉลี่ย\s*(\d[\d,]*)/g)];
  if (groups.length >= 2) {
    return table('จัดข้อมูลค่าเฉลี่ยรวมสองกลุ่ม', ['กลุ่ม', 'จำนวน', 'ค่าเฉลี่ย'], [
      ...groups.map((g) => [`นักเรียน${g[1]}`, `${g[2]} คน`, g[3]]),
      ['รวมทุกกลุ่ม', 'รวมจำนวนก่อน', 'ค่าเฉลี่ยรวม = ?'],
    ]);
  }
  const correction = text.match(/บันทึกจาก\s*(\d[\d,]*)\s*เป็น\s*(\d[\d,]*)\s*และจาก\s*(\d[\d,]*)\s*เป็น\s*(\d[\d,]*)/);
  const countAvg: Array<[string, string]> = [];
  const addPair = (count: string, unit: string, avg: string) => {
    const key = `${count} ${unit}`;
    if (!countAvg.some(([k]) => k === key)) countAvg.push([key, avg]);
  };
  for (const m of text.matchAll(/เฉลี่ยของ(?:นักเรียน|ทั้ง)?\s*(\d+)\s*(คน|ครั้ง)[^0-9]{0,24}?(?:เท่ากับ|เป็น|เพิ่มขึ้นเป็น|กลายเป็น)\s*(\d[\d,]*)/g)) addPair(m[1], m[2], m[3]);
  for (const m of text.matchAll(/(\d+)\s*(คน|ครั้ง)[^0-9]{0,36}?เฉลี่ย(?:เท่ากับ|เป็น)?\s*(\d[\d,]*)/g)) addPair(m[1], m[2], m[3]);
  for (const m of text.matchAll(/ทั้ง\s*(\d+)\s*(คน|ครั้ง)[^0-9]{0,24}?(?:เพิ่มขึ้นเป็น|กลายเป็น|เท่ากับ|เป็น)\s*(\d[\d,]*)/g)) addPair(m[1], m[2], m[3]);
  if (countAvg.length > 0 || correction) {
    const rows: string[][] = countAvg.map(([k, avg]) => [k, `ค่าเฉลี่ย ${avg}`]);
    if (correction) {
      rows.push(['บันทึกผิดจุดที่ 1', `ที่ถูก ${correction[1]} บันทึกเป็น ${correction[2]}`]);
      rows.push(['บันทึกผิดจุดที่ 2', `ที่ถูก ${correction[3]} บันทึกเป็น ${correction[4]}`]);
    }
    const newPerson = text.match(/คนหนึ่งได้\s*(\d[\d,]*)\s*คะแนน/);
    if (newPerson) rows.push(['สมาชิกใหม่คนหนึ่ง', `${newPerson[1]} คะแนน`]);
    rows.push(['สิ่งที่ต้องหา', 'ใช้ผลรวม = ค่าเฉลี่ย × จำนวน = ?']);
    return table('จัดข้อมูลค่าเฉลี่ยจากโจทย์', ['กลุ่มข้อมูล', 'ค่าที่โจทย์ให้'], rows);
  }
  if (has(`${q.topic} ${q.subtopic}`, 'นำเสนอข้อมูล') || /แผนภูมิ|ตาราง|กราฟ/.test(text)) {
    return table('อ่านข้อมูลจากแผนภูมิ/ตาราง', ['สิ่งที่ต้องดู', 'วิธีคิด'], [
      ['แกนและหน่วย', 'อ่านชื่อแกนและสเกลก่อน'],
      ['ค่าที่โจทย์ถาม', 'เทียบแท่ง/จุด/ช่องให้ตรงแถว'],
      ['สรุป', 'ตอบจากข้อมูลที่อ่านได้ = ?'],
    ]);
  }
  return table('จัดข้อมูลสถิติ', ['รายการ', 'ค่า'], [
    ['ข้อมูลที่โจทย์ให้', 'อ่านรายการข้อมูลจากโจทย์ให้ครบ'],
    ['สิ่งที่ต้องหา', 'ใช้สูตรตามที่โจทย์ถาม = ?'],
  ]);
}

/* ------------------------------------------------------------------ MATH */


/** Map-scale scene shared by math & social: parses 1:250,000, 1 ซม. : 5 กม.,
 *  1 ซม. แทน 5 กม. and asks for whichever distance is not given. Never
 *  invents scale numbers; unknown side is always '?'. */
function mapScaleDiagram(q: Q): EnrichedIllustration | null {
  const text = q.question;
  const colon = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(ซม\.|เซนติเมตร|ม\.|เมตร)?\s*[:：]\s*(\d[\d,]*(?:\.\d+)?)\s*(กม\.|กิโลเมตร|ม\.|เมตร|ซม\.|เซนติเมตร)?/);
  const verbal = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(ซม\.|เซนติเมตร)\s*(?:แทน|เท่ากับ|คือ)\s*(\d[\d,]*(?:\.\d+)?)\s*(กม\.|กิโลเมตร|ม\.|เมตร)/);
  if (!has(text, 'มาตราส่วน') && !verbal) return null;
  if (!colon && !verbal) {
    return concept('มาตราส่วนแผนที่และระยะทางจริง', 'map_scale_scene', {
      scaleRatio: 'มาตราส่วนในโจทย์', mapDistance: 'ระยะบนแผนที่', askLabel: 'ระยะทางจริง = ?',
      note: 'เทียบระยะบนแผนที่กับมาตราส่วนที่โจทย์ให้ก่อนแปลงหน่วย',
    });
  }
  const m = (verbal ?? colon)!;
  const leftUnit = m[2] ?? '';
  const rightUnit = m[4] ?? '';
  const scaleRatio = verbal
    ? `${m[1]} ${leftUnit} : ${m[3]} ${rightUnit}`
    : `${m[1]}${leftUnit ? ` ${leftUnit}` : ''} : ${m[3]}${rightUnit ? ` ${rightUnit}` : ''}`;
  const mapCm = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:เซนติเมตร|ซม\.)/g)].map((x) => x[1]);
  const realKm = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:กิโลเมตร|กม\.)/g)].map((x) => x[1]);
  const asksMap = /ระยะบนแผนที่(?:ยาว|เป็น)?\s*(?:กี่|เท่าใด)|บนแผนที่ยาวกี่|วัดบนแผนที่ได้กี่/.test(text.slice(-80)) && !/ระยะทางจริง\s*(?:กี่|เท่าใด)|ระยะจริง\s*(?:กี่|เท่าใด)/.test(text.slice(-80));
  const givenReal = realKm.find((v) => v !== m[3]);
  const givenMap = mapCm.find((v) => v !== m[1]);
  return concept('มาตราส่วนแผนที่และระยะทางจริง', 'map_scale_scene', {
    scaleRatio,
    mapDistance: asksMap
      ? (givenReal ? `ระยะจริง ${givenReal} กม.` : 'ระยะจริงในโจทย์')
      : (givenMap ? `${givenMap} ซม. บนแผนที่` : 'ระยะบนแผนที่ในโจทย์'),
    askLabel: asksMap ? 'ระยะบนแผนที่ = ?' : 'ระยะทางจริง = ?',
    note: 'เทียบหนึ่งหน่วยบนแผนที่กับระยะจริงตามมาตราส่วน แล้วแปลงหน่วยให้ตรงกัน',
  });
}

function enrichMath(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const head2 = `${q.topic} ${q.subtopic}`;
  const nums = numbersIn(q.question);

  // "Which shape is it?" questions must not draw/name the answer shape.
  if (has(q.question, 'ชนิดใด', 'รูปใด', 'เรียกว่าอะไร') && has(t, 'สี่เหลี่ยม', 'สามเหลี่ยม', 'รูปเรขาคณิต')) {
    return compare('เทียบสมบัติของรูปสี่เหลี่ยม', [
      { heading: 'ด้านขนาน 1 คู่', lines: ['อีกคู่ไม่ขนานกัน'] },
      { heading: 'ด้านขนาน 2 คู่', lines: ['ด้านตรงข้ามขนานและเท่ากัน'] },
      { heading: 'มุมและด้าน', lines: ['มุมฉากทุกมุมหรือไม่', 'ด้านเท่ากันทุกด้านหรือไม่'] },
    ], 'จับคู่สมบัติในโจทย์กับกลุ่มรูป แล้วจึงเลือกชื่อรูป');
  }

  // Telescoping fraction series like 1/(1×2) + 1/(2×3) + ...
  if (/1\/\(1×2\)|1\/\(2×3\)/.test(q.question)) {
    return concept('แบบรูปเศษส่วนตัดทอน', 'sequence', {
      items: ['1/(1×2)', '1/(2×3)', '1/(3×4)', '…'],
      note: 'แยกแต่ละพจน์เป็นผลต่างแล้วสังเกตพจน์ที่ตัดกัน = ?',
    });
  }

  // Fraction-to-percent conversion questions ("เศษส่วน 9/20 คิดเป็นกี่เปอร์เซ็นต์") -> percent 100-grid
  if (/%|ร้อยละ|เปอร์เซ็นต์/.test(q.question) && /คิดเป็นกี่เปอร์เซ็นต์|เขียน.*รูปร้อยละ|กี่ร้อยละ/.test(q.question)) {
    return percentDiagram(q, nums);
  }

  // Fraction-topic questions with actual fractions (in prompt or choices) get a real shaded fraction picture.
  if ((has(head2, 'เศษส่วน') || /เศษส่วนใด/.test(q.question)) && !/ร้อยละ|เปอร์เซ็นต์|%/.test(q.question)) {
    const fd = fractionDiagram(q);
    if (fd) return fd;
  }

  // Pie charts are statistics, not circle geometry: draw the real pie
  // from the labelled percents in the question, remainder as '?'.
  if (has(t, 'แผนภูมิวงกลม', 'แผนภูมิรูปวงกลม')) {
    return (
      pieChartDiagram(q) ??
      table('อ่านแผนภูมิรูปวงกลม', ['ส่วนของแผนภูมิ', 'คิดอย่างไร'], [
        ['ทั้งวงกลม', 'คิดเป็น 100%'],
        ['ส่วนที่โจทย์ถาม', 'ร้อยละของส่วนนั้น = ?'],
        ['จำนวนจริง', 'ร้อยละ × จำนวนทั้งหมด ÷ 100'],
      ])
    );
  }

  // Statistics before sequence/probability/fraction traps.
  if (/ค่าเฉลี่ย|มัธยฐาน|ฐานนิยม|พิสัย/.test(`${q.subtopic} ${q.question}`)
    || has(head2, 'นำเสนอข้อมูล')
    || (/ตาราง|แผนภูมิแท่ง|กราฟเส้น/.test(q.question) && /แสดง|บันทึก|ยอด|จำนวน/.test(q.question))) {
    return statsDiagram(q);
  }

  // Work-rate and motion word problems before generic geometry keywords.
  if (has(t, 'ทำงานร่วมกัน', 'งานเสร็จ', 'ทาสีบ้าน', 'ท่อน้ำ', 'สูบน้ำ') && has(t, 'วัน', 'ชั่วโมง', 'นาที', 'ช่วยกัน', 'ร่วมกัน')) {
    const tNums = numbersIn(q.question).slice(0, 2);
    return barModel('บาร์โมเดลอัตราการทำงาน', [
      { label: 'ท่อ/คนที่ 1', units: 4, note: tNums[0] ? `ใช้เวลา ${fmt(tNums[0])}` : 'งานต่อ 1 หน่วยเวลา' },
      { label: 'ท่อ/คนที่ 2', units: 6, note: tNums[1] ? `ใช้เวลา ${fmt(tNums[1])}` : 'งานต่อ 1 หน่วยเวลา' },
      { label: 'ทำร่วมกัน', units: 10, note: 'รวมอัตรา แล้วหาเวลา = ?' },
    ]);
  }
  if (has(t, 'อัตราเร็ว', 'สวนทาง', 'ไล่ทัน', 'รถไฟ') && has(t, 'กม.', 'กิโลเมตร', 'เมตร', 'ชั่วโมง', 'ระยะทาง', 'สถานี')) {
    return motionDiagram(q);
  }

  // Rope/ribbon/cloth/wood joined, cut, or divided into equal decimal pieces (not geometry shapes or fractions).
  if (has(q.question, 'เชือกฟาง', 'เชือก', 'ริบบิ้น', 'ลวด', 'สายยาง', 'ท่อนไม้', 'ไม้ท่อน', 'ผ้าไหม', 'ผ้า')
    && has(q.question, 'ตัดออก', 'ตัดไป', 'ตัดเย็บ', 'ตัดแบ่ง', 'แบ่งตัด', 'ต่อกัน', 'เหลือ', 'ท่อนละ', 'ผืนละ')
    && !has(q.question, 'สี่เหลี่ยม', 'สามเหลี่ยม', 'วงกลม', 'ห.ร.ม.', 'ยาวที่สุด', 'ราคา', 'บาท')
    && fractionsIn(q.question).length === 0) {
    const scene = lengthSceneDiagram(q);
    if (scene) return scene;
  }

  // Probability / counting boxes ("ในกล่องทึบมีถุงเท้า...") before cuboid geometry!
  if (has(t, 'ความน่าจะเป็น', 'จับสลาก', 'ลูกเต๋า', 'เหรียญ', 'สุ่มหยิบ', 'ปะปน', 'ถุงเท้า', 'ลูกแก้ว', 'จัดคู่', 'จับมือ', 'การนับ', 'หลักการคูณ', 'เรียงสับเปลี่ยน')) {
    return compare('แยกเหตุการณ์ที่สนใจกับทั้งหมด', [
      { heading: 'ผลทั้งหมด', lines: ['นับทุกแบบที่เป็นไปได้', 'ระวังนับซ้ำ'] },
      { heading: 'เหตุการณ์ที่ถาม', lines: ['นับเฉพาะแบบที่ตรงเงื่อนไข'] },
      { heading: 'ความน่าจะเป็น', lines: ['เหตุการณ์ ÷ ทั้งหมด', '= ?'] },
    ]);
  }

  // Number theory before place-value ('จำนวนนับ' in ห.ร.ม. questions).
  if (has(t, 'ห.ร.ม.', 'ค.ร.น.', 'ตัวประกอบ', 'จำนวนเฉพาะ', 'ตัวหารร่วม', 'ตัวคูณร่วม', 'พหุคูณ')) {
    const givens = nums.filter((n) => Number.isInteger(n) && n > 1 && n < 100000).slice(0, 4);
    return table(has(t, 'ค.ร.น.') ? 'ตารางหาตัวคูณร่วม' : 'ตารางแยกตัวประกอบ', ['จำนวนในโจทย์', 'แยกตัวประกอบ / ตัวคูณ'], [
      ...givens.map((n) => [fmt(n), 'แยกเป็นผลคูณของจำนวนเฉพาะ']),
      ['สิ่งที่ต้องหา', has(t, 'ค.ร.น.') ? 'ตัวคูณร่วมที่น้อยที่สุด = ?' : 'ตัวหารร่วมที่มากที่สุด = ?'],
    ]);
  }

  // --- Geometry shapes (most specific first) ---
  if (has(t, 'ครึ่งวงกลม')) {
    const r = numberAfter(t, 'รัศมี');
    const d = numberAfter(t, 'เส้นผ่านศูนย์กลาง');
    return {
      type: 'geometry',
      data: {
        shape: 'semicircle',
        title: 'แผนภาพครึ่งวงกลม',
        radiusLabel: r ? `r = ${fmt(r)}` : d ? `d = ${fmt(d)}` : 'r = ?',
        note: 'คิดเส้นรอบรูปครึ่งวงกลมรวมเส้นผ่านศูนย์กลาง',
      },
    };
  }
  if (has(t, 'วงแหวน', 'ระหว่างวงกลมสองวง', 'วงกลมซ้อน', 'ทางเดินรอบนอก')) {
    return { type: 'geometry', data: { shape: 'annulus', title: 'แผนภาพวงแหวน', outerRadiusLabel: 'R (วงนอก)', innerRadiusLabel: 'r (วงใน)', note: 'พื้นที่แรเงา = พื้นที่วงนอก − พื้นที่วงใน' } };
  }
  if (has(t, 'วงกลม', 'รัศมี', 'เส้นผ่านศูนย์กลาง', 'เส้นรอบวง')) {
    const r = numberAfter(t, 'รัศมี');
    const d = numberAfter(t, 'เส้นผ่านศูนย์กลาง');
    return {
      type: 'geometry',
      data: {
        shape: 'circle',
        title: 'แผนภาพวงกลม',
        radiusLabel: r ? `r = ${fmt(r)}` : 'r = ?',
        note: d ? `เส้นผ่านศูนย์กลางที่โจทย์ให้ = ${fmt(d)}` : 'เส้นสีแดงคือรัศมีจากจุดศูนย์กลาง',
      },
    };
  }
  if (has(t, 'คางหมู')) {
    const pairM = t.match(/ด้านคู่ขนาน[^\d]{0,30}(\d+(?:\.\d+)?)[^\d]{1,35}(?:และ|กับ)[^\d]{0,20}(\d+(?:\.\d+)?)/);
    const tw = pairM ? Number(pairM[1]) : numberAfter(t, 'ฐานบน', 'ด้านบน');
    const bw = pairM ? Number(pairM[2]) : numberAfter(t, 'ฐานล่าง', 'ด้านล่าง');
    const th = numberAfter(t, 'สูง', 'ระยะห่างระหว่างด้านคู่ขนาน');
    return {
      type: 'geometry',
      data: {
        shape: 'trapezoid',
        title: 'แผนภาพรูปสี่เหลี่ยมคางหมู',
        top: tw != null && !Number.isNaN(tw) ? `ด้านขนาน ${fmt(tw)}` : 'ด้านขนานบน (?)',
        bottom: bw != null && !Number.isNaN(bw) ? `ด้านขนาน ${fmt(bw)}` : 'ด้านขนานล่าง (?)',
        height: th != null && !Number.isNaN(th) ? `สูง ${fmt(th)}` : 'สูง = ?',
      },
    };
  }
  if (has(t, 'กล่อง', 'ทรงสี่เหลี่ยมมุมฉาก', 'ปริซึมสี่เหลี่ยม', 'ตู้ปลา', 'ถังน้ำทรงสี่เหลี่ยม', 'ลูกบาศก์')) {
    const w = numberAfter(t, 'กว้าง');
    const l = numberAfter(t, 'ยาว');
    const h = numberAfter(t, 'สูง', 'ลึก');
    const cube = has(t, 'ลูกบาศก์') && !has(t, 'ทรงสี่เหลี่ยม');
    return {
      type: 'geometry',
      data: {
        shape: 'cuboid',
        title: cube ? 'แผนภาพลูกบาศก์' : 'แผนภาพทรงสี่เหลี่ยมมุมฉาก',
        l: l ? `ยาว ${fmt(l)}` : 'ยาว = ?',
        w: w ? `กว้าง ${fmt(w)}` : 'กว้าง = ?',
        h: h ? `สูง ${fmt(h)}` : 'สูง = ?',
        fillRatio: has(t, 'น้ำ', 'เติม', 'บรรจุ') ? 0.55 : 0,
      },
    };
  }
  if (has(t, 'พีทาโกรัส', 'ด้านตรงข้ามมุมฉาก', 'สามเหลี่ยมมุมฉาก', 'บันไดพาด', 'เสาธง', 'ระยะห่างจากโคน')) {
    return {
      type: 'geometry',
      data: {
        shape: 'right_triangle',
        title: 'แผนภาพสามเหลี่ยมมุมฉาก',
        base: 'ด้านประกอบมุมฉาก',
        height: 'ด้านประกอบมุมฉาก',
        hyp: has(q.question, 'ด้านตรงข้ามมุมฉาก') && /เท่าใด|กี่/.test(q.question.slice(-60)) ? 'ด้านตรงข้ามมุมฉาก = ?' : 'ด้านตรงข้ามมุมฉาก',
      },
    };
  }
  const poly = t.match(/รูป\s*(\d+)\s*เหลี่ยม/);
  if (poly || has(t, 'มุมภายในของรูปหลายเหลี่ยม', 'เส้นทแยงมุมของรูป')) {
    const sides = poly ? Math.max(3, Math.min(16, Number(poly[1]))) : 6;
    return { type: 'geometry', data: { shape: 'regular_polygon', title: 'แผนภาพรูปหลายเหลี่ยม', sides, label: `รูป ${sides} เหลี่ยม`, note: 'นับจำนวนด้านก่อนใช้สูตรมุม/เส้นทแยงมุม' } };
  }
  if (has(t, 'เส้นขนาน') && has(t, 'มุม')) {
    return { type: 'geometry', data: { shape: 'parallel_angles', title: 'เส้นขนานและเส้นตัด', angle1: 'มุมที่โจทย์ให้', angle2: 'มุมที่ถาม = ?' } };
  }
  if (has(t, 'พีระมิด', 'ปริซึม', 'ทรงกระบอก', 'กรวย', 'ทรงกลม', 'รูปคลี่', 'หน้าตัด')) {
    const solid = has(t, 'พีระมิด') ? 'พีระมิด' : has(t, 'ทรงกระบอก') ? 'ทรงกระบอก' : has(t, 'กรวย') ? 'กรวย' : has(t, 'ทรงกลม') ? 'ทรงกลม' : 'ปริซึม';
    return compare(`แยกส่วนประกอบของ${solid}`, [
      { heading: 'ฐาน', lines: ['รูปของฐานคืออะไร', 'พื้นที่ฐานใช้สูตรใด'] },
      { heading: 'ผิวข้าง', lines: ['หน้าข้างเป็นรูปอะไร', 'นับจำนวนหน้าให้ครบ'] },
      { heading: 'สิ่งที่ถาม', lines: ['ปริมาตร หรือ พื้นที่ผิว', 'แทนค่าทีละส่วน'] },
    ]);
  }
  if (has(t, 'สามเหลี่ยม')) {
    const base = numberAfter(t, 'ฐาน');
    const h = numberAfter(t, 'สูง');
    return { type: 'geometry', data: { shape: 'triangle', title: 'แผนภาพรูปสามเหลี่ยม', base: base ? `ฐาน ${fmt(base)}` : 'ฐาน = ?', height: h ? `สูง ${fmt(h)}` : 'สูง = ?' } };
  }
  if (has(t, 'เส้นสมมาตร')) {
    return compare('แนวคิดเรื่องเส้นสมมาตร (Symmetry)', [
      { heading: 'พับครึ่งทับสนิท', lines: ['สองฝั่งเท่ากันทุกจุด'] },
      { heading: 'นับทุกแนวพับ', lines: ['แนวตั้ง แนวนอน ทแยงมุม'] },
      { heading: 'ตรวจรูปที่ถาม', lines: ['เทียบจำนวนเส้นของแต่ละตัวเลือก'] },
    ]);
  }
  if (has(t, 'รังสี') && !has(t, 'รังสีอัลตรา', 'รังสีแกมมา', 'รังสียูวี', 'รังสีความร้อน')) {
    return compare('แยกเส้นทางเรขาคณิตพื้นฐาน', [
      { heading: 'ส่วนของเส้นตรง', lines: ['มีจุดปลาย 2 จุด', 'วัดความยาวได้'] },
      { heading: 'รังสี', lines: ['มีจุดปลาย 1 จุด', 'ต่ออีกด้านไม่สิ้นสุด'] },
      { heading: 'เส้นตรง', lines: ['ไม่มีจุดปลาย', 'ต่อได้ทั้งสองด้าน'] },
    ]);
  }
  if (((has(head2, 'มุม') && !has(head2, 'สี่เหลี่ยมมุมฉาก')) || has(t, 'มุมแหลม', 'มุมป้าน', 'มุมตรง', 'มุมกลับ', 'มุมประชิด', 'ขนาดของมุม', 'วัดมุม', 'เข็มสั้นกับเข็มยาว')) && !has(t, 'พื้นที่', 'เส้นรอบรูป')) {
    const clockHourM = q.question.match(/เวลา\s*(\d{1,2})\s*นาฬิกา/);
    const degM = q.question.match(/(\d+(?:\.\d+)?)\s*(?:องศา|°)/);
    if (!clockHourM && !degM) {
      return compare('เกณฑ์จำแนกชนิดของมุม', [
        { heading: 'แหลม / ฉาก', lines: ['< 90° / = 90°'] },
        { heading: 'ป้าน / ตรง', lines: ['90°–180° / = 180°'] },
        { heading: 'มุมกลับ', lines: ['มากกว่า 180° แต่น้อยกว่า 360°'] },
      ]);
    }
    const visualDeg = clockHourM
      ? ((Number(clockHourM[1]) % 12) * 30 || 90)
      : Number(degM![1]);
    const isAskingDeg = has(q.question, 'กี่องศา', 'ขนาดกี่องศา', 'มุมกันกี่องศา');
    return concept(
      clockHourM ? `มุมระหว่างเข็มนาฬิกาเวลา ${clockHourM[1]}:00 น.` : 'แผนภาพแสดงขนาดของมุมจากโจทย์',
      'angle_scene',
      {
        angleDeg: Math.max(15, Math.min(340, visualDeg)),
        angleLabel: isAskingDeg ? '?°' : `${fmt(visualDeg)}°`,
        questionLabel: isAskingDeg ? 'ขนาดมุม = ?°' : 'ชนิดของมุม = ?',
        clockHour: clockHourM ? Number(clockHourM[1]) : undefined,
        note: clockHourM
          ? 'เทียบช่องระหว่างตัวเลขบนหน้าปัดนาฬิกา (ทั้งวงกลม 360° ÷ 12 ช่อง)'
          : 'สังเกตขนาดมุมในภาพเทียบกับเส้นประอ้างอิงมุมฉาก 90°',
      }
    );
  }
  if (
    has(t, 'สี่เหลี่ยม', 'พื้นที่', 'เส้นรอบรูป', 'รั้ว', 'ปูกระเบื้อง', 'แปลงที่ดิน', 'สวนรูป', 'ที่ดินรูป') &&
    !has(t, 'คนงาน', 'ช่างทาสี', 'เสร็จภายใน', 'เสร็จในเวลา', 'ปักเสา')
  ) {
    const w = numberAfter(t, 'กว้าง');
    const l = numberAfter(t, 'ยาว');
    return {
      type: 'geometry',
      data: {
        shape: 'rectangle',
        title: 'แผนภาพรูปสี่เหลี่ยม / พื้นที่',
        width: l ? `ยาว ${fmt(l)}` : 'ด้านยาว = ?',
        height: w ? `กว้าง ${fmt(w)}` : 'ด้านกว้าง = ?',
        shadedTriangle: has(t, 'แรเงา'),
      },
    };
  }

  if (has(head2, 'นำเสนอข้อมูล', 'กราฟเส้น', 'แผนภูมิแท่ง', 'ตารางสองทาง')) {
    return statsDiagram(q);
  }
  if (has(t, 'บัญญัติไตรยางศ์')) {
    return barModel('บาร์โมเดลเทียบบัญญัติไตรยางศ์', [
      { label: 'ปริมาณที่ให้', units: 4, note: 'จากโจทย์' },
      { label: 'ค่าต่อ 1 หน่วย', units: 2, note: 'หารก่อน' },
      { label: 'ปริมาณที่ถาม', units: 8, note: 'คูณกลับ = ?' },
    ]);
  }
  if (has(t, 'แผนภาพเวนน์', 'ชอบกีฬาอย่างน้อย', 'สัตว์สองขา', 'นับขารวม', 'พบกันหมด', 'ทำงานย้อนกลับ', 'บาร์โมเดล')) {
    return barModel('บาร์โมเดลตั้งสมการ', [
      { label: 'ปริมาณที่ 1', units: 3, note: 'ให้เป็น x' },
      { label: 'ปริมาณที่ 2', units: 6, note: 'เขียนในรูปของ x' },
      { label: 'เงื่อนไขโจทย์', units: 9, note: 'ตั้งสมการแล้วแก้หา x = ?' },
    ]);
  }

  // --- Percent BEFORE generic fraction when prompt gives % (e.g. 480 ต้น ... 3/8 ... 25%) ---
  if (/%|ร้อยละ|เปอร์เซ็นต์/.test(q.question)) {
    return percentDiagram(q, nums);
  }

  // --- Fractions (only when question actually contains fractions) ---
  if (fractionsIn(q.question).length > 0 || /เศษ\s*\d+\s*ส่วน\s*\d+/.test(q.question)) {
    const fd = fractionDiagram(q);
    if (fd) return fd;
  }

  if (has(t, 'ค่าประจำหลัก', 'รูปกระจาย', 'หลักหน่วย', 'หลักสิบ', 'หลักร้อย', 'หลักพัน', 'ปัดเศษ', 'จำนวนนับมากกว่า', 'ค่าของเลขโดด') || (has(t, 'ทศนิยม') && has(t, 'หลัก', 'เปรียบเทียบ', 'เรียงลำดับ', 'อ่าน'))) {
    const big = nums.find((n) => n >= 1000) ?? nums[0];
    return table('ตารางค่าประจำหลัก', ['หลัก', 'ค่าของเลขโดด'], [
      ['จำนวนในโจทย์', big !== undefined ? fmt(big) : '?'],
      ['แยกตามหลัก', 'ล้าน · แสน · หมื่น · พัน · ร้อย · สิบ · หน่วย'],
      ['ระวัง', 'หลักที่ไม่มีเลขต้องเติม 0'],
    ]);
  }

  // Map scale belongs to the map scene in math too (not a generic ratio bar).
  const mapScale = mapScaleDiagram(q);
  if (mapScale) return mapScale;

  // Ratio: parse the real pair (3:5, 3 ส่วนต่อ 5 ส่วน, 1/4 เท่าของ) — never
  // invent 2:3 and never truncate 1:250,000 into 1:25 (clock times excluded).
  const isClockTime = /\d{1,2}:\d{2}\s*น\.|นาฬิกา|ออกเดินทางเวลา|ถึงสถานีเวลา/.test(q.question);
  const colonRatio = !isClockTime
    ? q.question.match(/(?<!เวลา\s)(?<!\d)(\d[\d,]*)\s*[:：]\s*(\d[\d,]*)(?!\s*น\.)/)
    : null;
  const partsRatio = q.question.match(/(\d[\d,]*)\s*ส่วน\s*(?:ต่อ|:|：)?\s*(\d[\d,]*)\s*ส่วน/);
  const timesRatio = q.question.match(/(\d[\d,]*)\s*เท่า\s*ของ/);
  const fracTimes = q.question.match(/(\d+)\s*\/\s*(\d+)\s*เท่า\s*ของ/);
  const ratioPair = colonRatio ?? partsRatio;
  if (ratioPair || fracTimes || timesRatio || has(t, 'อัตราส่วน', 'แบ่งตามส่วน', 'สัดส่วน')) {
    if (!ratioPair && !fracTimes && !timesRatio) return givenDataTable(q, 'จัดข้อมูลอัตราส่วนจากโจทย์');
    const a = ratioPair ? Number(ratioPair[1].replace(/,/g, '')) : fracTimes ? Number(fracTimes[1]) : Number(timesRatio![1].replace(/,/g, ''));
    const b = ratioPair ? Number(ratioPair[2].replace(/,/g, '')) : fracTimes ? Number(fracTimes[2]) : 1;
    const scaleUnits = (v: number, other: number) => Math.max(1, Math.min(10, Math.round(10 * Math.sqrt(v / Math.max(v, other)))));
    return barModel('บาร์โมเดลอัตราส่วน', [
      { label: 'ส่วนที่ 1', units: scaleUnits(a, b), note: `${fmt(a)} ส่วน` },
      { label: 'ส่วนที่ 2', units: scaleUnits(b, a), note: `${fmt(b)} ส่วน` },
    ], 'หนึ่งส่วนมีค่าเท่าไร หาจากผลรวม/ผลต่างในโจทย์');
  }

  // --- Number theory / patterns / statistics ---
  if (has(t, 'ห.ร.ม.', 'ค.ร.น.', 'ตัวประกอบ', 'จำนวนเฉพาะ', 'ตัวหาร', 'พหุคูณ', 'หารลงตัว', 'เหลือเศษ')) {
    const givens = nums.filter((n) => Number.isInteger(n) && n > 1 && n < 100000).slice(0, 4);
    return table(has(t, 'ค.ร.น.') ? 'ตารางหาตัวคูณร่วม' : 'ตารางแยกตัวประกอบ', ['จำนวนในโจทย์', 'แยกตัวประกอบ / ตัวคูณ'], [
      ...givens.map((n) => [fmt(n), 'แยกเป็นผลคูณของจำนวนเฉพาะ']),
      ['สิ่งที่ต้องหา', has(t, 'ค.ร.น.') ? 'ตัวคูณร่วมที่น้อยที่สุด = ?' : 'ตัวหารร่วมที่มากที่สุด = ?'],
    ]);
  }
  if (has(t, 'แบบรูป', 'อนุกรม', 'ลำดับ', 'ผลบวกเกาส์', 'เลขยกกำลัง', 'หลักหน่วยของ', 'จัตุรัสกล')) {
    const seq = nums.slice(0, 5);
    return concept('มองแบบรูปทีละขั้น', 'sequence', {
      items: seq.length >= 3 ? seq.map(fmt) : ['ขั้นที่ 1', 'ขั้นที่ 2', 'ขั้นที่ 3'],
      note: 'หาว่าแต่ละขั้นเพิ่มขึ้น/ลดลงเท่าไร หรือคูณด้วยอะไร',
    });
  }
  if (has(t, 'ค่าเฉลี่ย', 'สถิติ', 'แผนภูมิ', 'ตารางข้อมูล', 'มัธยฐาน', 'ฐานนิยม', 'พิสัย')) {
    return statsDiagram(q);
  }

  // --- Motion / work / age / equation / time / money / units ---
  if (has(t, 'อัตราเร็ว', 'ระยะทาง', 'สวนทาง', 'ไล่ทัน', 'รถไฟ', 'เรือ', 'กระแสน้ำ', 'เดินทาง')) {
    return motionDiagram(q);
  }
  if (has(t, 'ท่อน้ำ', 'ทำงานร่วมกัน', 'งานเสร็จ', 'คนงาน', 'สูบน้ำ')) {
    return barModel('บาร์โมเดลอัตราการทำงาน', [
      { label: 'ผู้ทำคนที่ 1', units: 4, note: 'งานต่อ 1 หน่วยเวลา' },
      { label: 'ผู้ทำคนที่ 2', units: 6, note: 'งานต่อ 1 หน่วยเวลา' },
      { label: 'ทำร่วมกัน', units: 10, note: 'รวมอัตรา แล้วหาเวลา = ?' },
    ]);
  }
  if (has(t, 'อายุ', 'ไก่', 'กระต่าย', 'ขาสัตว์', 'สมการ', 'ตัวแปร', 'แทนค่า', 'จำนวนสองจำนวน', 'ผลบวกของจำนวน')) {
    return barModel('บาร์โมเดลตั้งสมการ', [
      { label: 'ปริมาณที่ 1', units: 3, note: 'ให้เป็น x' },
      { label: 'ปริมาณที่ 2', units: 6, note: 'เขียนในรูปของ x' },
      { label: 'เงื่อนไขโจทย์', units: 9, note: 'ตั้งสมการแล้วแก้หา x = ?' },
    ]);
  }
  if (has(q.topic, 'เวลา') || has(t, 'นาฬิกา', 'ปฏิทิน', 'วันในสัปดาห์', 'กี่ชั่วโมง', 'กี่นาที', 'กี่วินาที', 'เวลาเริ่มต้น', 'เวลาสิ้นสุด', 'ระยะเวลา', 'ข้ามเที่ยงวัน', 'ใช้เวลานานเท่าใด', 'ออกเวลา', 'ถึงเวลา')) {
    return timelineClockDiagram(q);
  }
  if (has(t, 'เงินทอน', 'ราคา', 'ทอน', 'ธนบัตร', 'เหรียญบาท', 'แลกเงิน', 'อัตราแลกเปลี่ยน', 'บาท')) {
    const amounts = [...q.question.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*บาท/g)]
      .map((m) => m[1]).slice(0, 3);
    const change = has(t, 'เงินทอน', 'ทอน');
    return barModel('บาร์โมเดลเงินและราคา', [
      { label: 'จำนวนเงินในโจทย์', units: 4, note: amounts[0] ? `${amounts[0]} บาท` : 'จากโจทย์' },
      { label: amounts[1] ? 'จำนวนเงินอีกก้อน' : 'จำนวนหน่วย', units: 6, note: amounts[1] ? `${amounts[1]} บาท` : 'จากโจทย์' },
      { label: change ? 'เงินทอน' : 'ยอดรวม', units: 9, note: change ? 'เงินทอน = ?' : 'ยอดรวม = ?' },
    ]);
  }
  if (has(t, 'หน่วย', 'กิโลกรัม', 'กรัม', 'ลิตร', 'มิลลิลิตร', 'เมตร', 'เซนติเมตร', 'กิโลเมตร', 'ตารางวา', 'ไร่', 'แปลงหน่วย')) {
    if (isUnitConversion(q)) {
      return unitRulerDiagram(q);
    }
    const unitFactor: Record<string, number> = {
      'กิโลกรัม': 1000, 'กรัม': 1, 'กิโลเมตร': 100000, 'เมตร': 100, 'เซนติเมตร': 1,
      'ลิตร': 1000, 'มิลลิลิตร': 1,
    };
    const givens = [...q.question.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(เซนติเมตร|เมตร|กิโลกรัม|กรัม|ลิตร|มิลลิลิตร|กิโลเมตร)/g)]
      .map((m) => ({
        label: `${m[1]} ${m[2]}`,
        base: Number(m[1].replace(/,/g, '')) * (unitFactor[m[2]] ?? 1),
      })).slice(0, 3);
    const maxBase = Math.max(1, ...givens.map((g) => g.base));
    const propUnits = (base: number) => Math.max(2, Math.min(9, Math.round(9 * Math.sqrt(base / maxBase))));
    return barModel('บาร์โมเดลตัวเลขในโจทย์', [
      { label: 'ปริมาณทั้งหมด', units: givens[0] ? propUnits(givens[0].base) : 4, note: givens[0]?.label || 'จากโจทย์' },
      { label: givens[1] ? 'แบ่งส่วนละ' : 'บวก/ลบตามโจทย์', units: givens[1] ? propUnits(givens[1].base) : 6, note: givens[1]?.label || 'หน่วยเดียวกัน' },
      { label: 'จำนวนที่ได้', units: 5, note: givens[2] ? `หัก ${givens[2].label} เหลือ = ?` : 'ผลลัพธ์ = ?' },
    ], 'เทียบปริมาณในหน่วยเดียวกันก่อน แท่งยาวตามปริมาณจริง');
  }
  if (has(t, 'บวก', 'ลบ', 'คูณ', 'หาร', 'ระคน', 'วงเล็บ', 'ประมาณ', 'จำนวนเต็ม', 'ติดลบ', 'ทศนิยม', 'ผลลัพธ์', 'มากที่สุด', 'น้อยที่สุด')) {
    return arithmeticSceneDiagram(q);
  }

  return givenDataTable(q, 'จัดข้อมูลโจทย์คณิตก่อนคิด');
}

/* ------------------------------------------------------------ ASTRONOMY */

function astronomyDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const mode = /มุมเงย|มุมทิศ|ดาวเหนือ/.test(t) && /ละติจูด|ขอบฟ้า|ทิศ/.test(t) ? 'horizon_angle'
    : /ดาวเทียม/.test(t) ? 'satellite'
    : /จันทรุปราคา/.test(t) || /โลกโคจรมาอยู่ระหว่าง|ดวงอาทิตย์\s*[—-]\s*โลก\s*[—-]\s*ดวงจันทร์/.test(q.question) ? 'eclipse_lunar'
    : /สุริยุปราคา|อุปราคา/.test(t) ? 'eclipse_solar'
    : /ฤดูกาล|แกนโลกเอียง|แกนเอียง/.test(t) ? 'seasons'
    : /ข้างขึ้น|ข้างแรม|วันเพ็ญ|ขึ้น 15 ค่ำ|แรม 15 ค่ำ|ขึ้น 8 ค่ำ|แรม 8 ค่ำ|น้ำเกิด|น้ำตาย|ดิถี|รูปร่างของดวงจันทร์|ส่วนสว่างของดวงจันทร์|ขึ้นและตกของดวงจันทร์|ขึ้นตกของดวงจันทร์/.test(t) ? 'moon_phase'
    : /กลางวัน|กลางคืน|หมุนรอบตัวเอง|ขึ้นทางทิศตะวันออก|ตกทางทิศตะวันตก/.test(t) ? 'day_night'
    : 'solar_system';
  const titles: Record<string, string> = {
    eclipse_solar: 'ตำแหน่งสามดวงในแนวเส้นตรง (สุริยุปราคา)',
    eclipse_lunar: 'ตำแหน่งสามดวงในแนวเส้นตรง (จันทรุปราคา)',
    moon_phase: 'รูปร่างส่วนสว่างของดวงจันทร์ (ข้างขึ้น–ข้างแรม)',
    seasons: 'ตำแหน่งโลกกับแกนเอียงในรอบ 1 ปี',
    day_night: 'ด้านรับแสงและด้านมืดของโลก',
    solar_system: 'ระบบสุริยะและวงโคจรของดาวเคราะห์',
    satellite: 'ดาวเทียมในวงโคจรรอบโลก',
    horizon_angle: 'มุมเงยของดาวจากเส้นขอบฟ้า',
  };
  const notes: Record<string, string> = {
    eclipse_solar: 'สังเกตตำแหน่งการเรียงตัวของสามดวง → เหตุการณ์ที่เกิด = ?',
    eclipse_lunar: 'สังเกตเงาที่ทอดผ่านแนวเส้นตรง → ตำแหน่งที่เกิด = ?',
    moon_phase: 'สังเกตส่วนสว่างของดวงจันทร์ที่มองเห็นจากโลก → สาเหตุ = ?',
    seasons: 'สังเกตความเอียงของแกนโลกเทียบแสงสว่าง → สาเหตุ = ?',
    day_night: 'สังเกตด้านสว่างและด้านมืดที่สลับกัน → สาเหตุ = ?',
    solar_system: 'สังเกตศูนย์กลางระบบและวงโคจรของดาวเคราะห์ = ?',
    satellite: 'เทียบคาบการโคจรกับการหมุนของโลก = ?',
    horizon_angle: 'วัดมุมจากเส้นขอบฟ้าขึ้นไปถึงตำแหน่งดาว = ?',
  };
  return concept(titles[mode], 'astronomy', {
    mode,
    note: notes[mode],
    steps: ['แหล่งกำเนิดแสง', 'ตำแหน่งสัมพันธ์ของดาว', 'การเคลื่อนที่ในวงโคจร', 'คำตอบ = ?'],
  });
}

/* ------------------------------------------- SCIENCE PICTORIAL HELPERS */

function lightOpticsDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const mode = /เงามืด|เงามัว|ฉากรับภาพ|ลูกบอลทึบแสง|เกิดเงา|วัตถุทึบแสง|ไฟฉาย.*เงา/.test(t) ? 'shadow'
    : /รุ้งกินน้ำ|ปริซึม|แผ่นกรองแสง|แสงสี/.test(t) ? 'prism'
    : /หักเห|หลอดดูด|ก้นถ้วย|เหรียญ.*ถ้วย|ผิวน้ำ|เลนส์/.test(t) ? 'refraction'
    : 'reflection';
  const titles: Record<string, string> = {
    shadow: 'ทางเดินแสงและเงาบนฉากรับภาพ',
    prism: 'ทางเดินแสงผ่านปริซึมและตัวกลางสี',
    refraction: 'ทางเดินแสงเมื่อผ่านรอยต่อตัวกลางต่างชนิด',
    reflection: 'ทางเดินแสงเมื่อตกกระทบพื้นผิวเรียบ',
  };
  const notes: Record<string, string> = {
    shadow: 'แสงเดินทางเป็นเส้นตรง วัตถุทึบแสงกั้นทางเดินแสง → ลักษณะเงา = ?',
    prism: 'สังเกตการเปลี่ยนสีหรือกระจายแสงหลังผ่านตัวกลาง → ผลที่เกิด = ?',
    refraction: 'สังเกตแนวรังสีแสงเมื่อเปลี่ยนตัวกลางจากอากาศสู่น้ำ → ปรากฏการณ์ = ?',
    reflection: 'สังเกตเส้นปกติ รังสีตกกระทบ และรังสีสะท้อน → ปรากฏการณ์ = ?',
  };
  return concept(titles[mode], 'light_optics', { mode, note: notes[mode] });
}

function soundWaveDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const mode = /สูง-ต่ำ|ความถี่|กีตาร์|ขวดแก้ว|สั้นลง|ตึงขึ้น|Pitch/.test(t) ? 'pitch'
    : /เสียงสะท้อน|ก้อง/.test(t) ? 'echo'
    : /เดซิเบล|ความดัง|ลำโพง|ระยะห่าง/.test(t) ? 'loudness'
    : 'medium';
  const titles: Record<string, string> = {
    pitch: 'การสั่นของแหล่งกำเนิดและระดับเสียง',
    echo: 'คลื่นเสียงเดินทางและสะท้อนกลับ',
    loudness: 'ความดังของเสียงและพลังงานการสั่น',
    medium: 'เสียงเดินทางผ่านตัวกลางถึงหู',
  };
  const notes: Record<string, string> = {
    pitch: 'เปรียบเทียบความเร็วในการสั่น (ความถี่) กับระดับเสียง = ?',
    echo: 'เสียงต้องอาศัยตัวกลางและสะท้อนเมื่อกระทบพื้นผิวแข็ง',
    loudness: 'สังเกตระยะห่างและแรงสั่นสะเทือนกับความดัง = ?',
    medium: 'วัตถุสั่น → ตัวกลางสั่นตาม → คลื่นเสียงเข้าสู่หู',
  };
  return concept(titles[mode], 'sound_wave', { mode, note: notes[mode] });
}

function plantPartsDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const mode = /ดอกไม้|กลีบดอก|กลีบเลี้ยง|เกสร|รังไข่|ออวุล|ปฏิสนธิ|เมล็ด/.test(t) ? 'flower'
    : /ท่อลำเลียง|น้ำผสมสี|ลำต้น.*น้ำ|คายน้ำ|ถุงพลาสติก/.test(t) ? 'transport'
    : 'parts';
  const titles: Record<string, string> = {
    flower: 'โครงสร้างของดอกและการสืบพันธุ์ของพืช',
    transport: 'การลำเลียงน้ำและการคายน้ำของพืช',
    parts: 'ส่วนประกอบหลักของพืชดอก',
  };
  const notes: Record<string, string> = {
    flower: 'ระบุหน้าที่ของแต่ละส่วนในดอกตามเงื่อนไขโจทย์ = ?',
    transport: 'รากดูดน้ำ → ลำเลียงขึ้นลำต้น → ออกทางใบ = ?',
    parts: 'สังเกตหน้าที่ของราก ลำต้น ใบ และดอก',
  };
  return concept(titles[mode], 'plant_parts', { mode, note: notes[mode] });
}

function energySceneDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const mode = /โซลาร์เซลล์|พลังงานแสงอาทิตย์/.test(t) ? 'solar'
    : /เรือนกระจก|โลกร้อน|ฟอสซิล/.test(t) ? 'greenhouse'
    : /3R|รีไซเคิล|ขวดพลาสติก|ขยะ/.test(t) ? 'recycle'
    : 'power';
  const titles: Record<string, string> = {
    solar: 'การเปลี่ยนรูปพลังงานแสงอาทิตย์',
    greenhouse: 'พลังงานและปรากฏการณ์เรือนกระจก',
    recycle: 'การใช้ทรัพยากรอย่างคุ้มค่า (หลัก 3R)',
    power: 'การเปลี่ยนรูปและการใช้พลังงาน',
  };
  const notes: Record<string, string> = {
    solar: 'พลังงานต้นทาง → อุปกรณ์เปลี่ยนรูป → พลังงานที่ได้ = ?',
    greenhouse: 'รังสีจากดวงอาทิตย์ผ่านชั้นบรรยากาศ แก๊สที่กักความร้อน = ?',
    recycle: 'แยกให้ออกว่าเป็นการลดใช้ ใช้ซ้ำ หรือนำกลับมาผลิตใหม่ = ?',
    power: 'พิจารณาพลังงานต้นทาง งานที่ได้ และผลกระทบ = ?',
  };
  return concept(titles[mode], 'energy_scene', { mode, note: notes[mode] });
}

/* --------------------------------------------------------------- SCIENCE */

function enrichScience(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const head = `${q.topic} ${q.subtopic}`;
  const nums = numbersIn(q.question);

  // 1) Scientific process / experiment variables.
  if (has(head, 'กระบวนการทางวิทยาศาสตร์', 'ทักษะกระบวนการ', 'ตัวแปร', 'สมมติฐาน', 'การออกแบบการทดลอง', 'Fair Test')
    || has(t, 'ตัวแปรต้น', 'ตัวแปรตาม', 'ตัวแปรควบคุม')) {
    return {
      type: 'science_experiment',
      data: {
        title: 'แยกตัวแปรในการทดลอง',
        leftLabel: 'ชุดทดลอง',
        leftDetail: 'เปลี่ยนตัวแปรต้น 1 อย่าง',
        rightLabel: 'ชุดควบคุม',
        rightDetail: 'เงื่อนไขอื่นเหมือนกัน',
        note: 'ตัวแปรตามคือผลที่วัด ตัวแปรควบคุมต้องคงที่',
        caption: 'แผนภาพการทดลอง (แตะเพื่อขยาย)',
      },
    };
  }

  // 2) Photosynthesis / plant gas exchange. Gas names are NEVER labelled (anti-leak).
  if (has(t, 'สังเคราะห์ด้วยแสง', 'ปากใบ', 'คลอโรฟิลล์', 'เซลล์คุม', 'แลกเปลี่ยนแก๊สของพืช', 'หายใจของพืช')) {
    return concept('การสังเคราะห์ด้วยแสงของพืช', 'photosynthesis', {
      note: 'ปัจจัยครบพืชจึงสร้างอาหารได้ แยกแก๊สที่เข้ากับแก๊สที่ออกให้ชัด',
    });
  }

  // 3) Genetics.
  if (has(t, 'พันธุกรรม', 'เมนเดล', 'ลักษณะเด่น', 'ลักษณะด้อย', 'ถ่ายทอดลักษณะ', 'การถ่ายทอดลักษณะ')) {
    return compare('ลักษณะที่ถ่ายทอดทางพันธุกรรม', [
      { heading: 'จากพ่อแม่สู่ลูก', lines: ['สีตา สีผม', 'ลักยิ้ม หมู่เลือด'] },
      { heading: 'เกิดภายหลัง', lines: ['แผลเป็น', 'ทักษะที่ฝึก', 'ไม่ถ่ายทอดสู่ลูก'] },
      { heading: 'ลักษณะเด่น–ด้อย', lines: ['เด่นแสดงออกก่อน', 'ด้อยอาจซ่อนอยู่'] },
    ], 'แยกให้ออกว่าลักษณะในโจทย์ติดตัวมาแต่เกิดหรือเกิดภายหลัง');
  }

  // 4) Astronomy (shadow experiments with flashlight+ball stay in light_optics!).
  const moonWeightCalc = has(head, 'แรงโน้มถ่วง', 'มวลและน้ำหนัก') && has(t, 'นิวตัน', 'กิโลกรัม', 'น้ำหนัก');
  const isFlashlightShadowLab = has(q.question, 'ไฟฉาย') && has(q.question, 'ฉากรับภาพ', 'วัตถุทึบแสง', 'ลูกบอล');
  if (!moonWeightCalc && !isFlashlightShadowLab && (has(head, 'ดวงจันทร์', 'ดาราศาสตร์', 'ระบบสุริยะ', 'โลกและอวกาศ', 'อวกาศ', 'หมุนรอบตัวเองของโลก', 'มุมเงย', 'ดวงดาว', 'ปรากฏการณ์ทางดาราศาสตร์')
    || has(t, 'สุริยุปราคา', 'จันทรุปราคา', 'ข้างขึ้น', 'ข้างแรม', 'น้ำเกิด', 'น้ำตาย', 'ดิถี', 'วันเพ็ญ', 'ขึ้น 15 ค่ำ', 'แรม 15 ค่ำ',
      'ดาวเคราะห์', 'ดาวฤกษ์', 'กลุ่มดาว', 'ปีแสง', 'ฤดูกาล', 'แกนโลกเอียง', 'ดาวเทียม'))) {
    return astronomyDiagram(q);
  }
  if (!isFlashlightShadowLab && has(t, 'กลางวัน', 'กลางคืน') && has(t, 'โลก', 'ดวงอาทิตย์', 'หมุนรอบตัวเอง')
    && !has(t, 'ลมบก', 'ลมทะเล', 'ปากใบ', 'สังเคราะห์ด้วยแสง')) {
    return astronomyDiagram(q);
  }

  // 5) Sound before light (เสียงสะท้อน is not light reflection).
  if (has(head, 'เสียง', 'เครื่องดนตรี') || has(t, 'เสียงสะท้อน', 'สายกีตาร์', 'ความถี่ของเสียง', 'เดซิเบล', 'ตัวกลางของเสียง', 'คลื่นเสียง', 'ระดับเสียง', 'ความดังของเสียง', 'การได้ยิน')) {
    return soundWaveDiagram(q);
  }

  // 6) Static electricity and magnetism before circuits.
  if (has(t, 'ไฟฟ้าสถิต', 'ประจุไฟฟ้า', 'ลูกโป่งถู', 'เศษกระดาษ', 'ขัดถู', 'ลูกพิท')) {
    const mode = /2 อัน|2 หลอด|เหมือนกันทั้งคู่|ลูกพิท/.test(q.question) ? 'repel' : 'attract';
    return concept('การขัดถูวัตถุและแรงดึงดูด–ผลัก', 'static_electric', {
      mode,
      note: 'สังเกตผลหลังขัดถูวัตถุสองชนิดเข้าด้วยกัน → แรงที่เกิด = ?',
    });
  }
  if (has(t, 'แม่เหล็กไฟฟ้า', 'แม่เหล็ก', 'ขั้วเหนือ', 'ขั้วใต้', 'เข็มทิศ')) {
    return compare('ขั้วแม่เหล็กและการดูด–ผลัก', [
      { heading: 'ขั้ว N', lines: ['ชี้ไปทิศเหนือ', 'ดูดขั้ว S'] },
      { heading: 'ขั้ว S', lines: ['ชี้ไปทิศใต้', 'ดูดขั้ว N'] },
      { heading: 'ขั้วเหมือนกัน', lines: ['ผลักกัน', 'ขั้วต่างกันดูดกัน'] },
    ]);
  }

  // 7) Light and shadow (real pictorial optics scene!).
  if (isFlashlightShadowLab || has(head, 'แสง', 'เงา', 'การมองเห็น')
    || has(t, 'กระจกเงา', 'เลนส์', 'หักเหของแสง', 'สะท้อนของแสง', 'การสะท้อนแสง', 'รุ้งกินน้ำ', 'ปริซึม', 'ตัวกลางของแสง', 'วัตถุทึบแสง', 'เงามืด', 'เงามัว', 'แสงเดินทาง', 'แสงผ่านตัวกลาง')) {
    return lightOpticsDiagram(q);
  }

  // 8) Electric circuits.
  if (has(t, 'วงจรไฟฟ้า', 'ต่อแบบอนุกรม', 'ต่อแบบขนาน', 'เซลล์ไฟฟ้า', 'ถ่านไฟฉาย', 'สวิตช์ไฟฟ้า')
    || (has(t, 'หลอดไฟ', 'หลอดไฟฟ้า') && has(t, 'ต่อ', 'วงจร', 'กระแส', 'สวิตช์'))) {
    const mode = has(t, 'อนุกรม') && has(t, 'ขนาน') ? 'series_parallel' : has(t, 'อนุกรม') ? 'series' : 'parallel';
    const v = numberAfter(t, 'โวลต์') ?? nums.find((n) => n > 0 && n <= 24);
    return {
      type: 'circuit',
      data: {
        mode,
        title: mode === 'series' ? 'วงจรอนุกรม' : mode === 'parallel' ? 'วงจรขนาน' : 'วงจรผสมอนุกรม–ขนาน',
        voltage: v ? `${fmt(v)}V` : 'แหล่งจ่ายไฟ',
        note: 'ไล่เส้นทางกระแสจากขั้วบวกกลับขั้วลบให้ครบวง',
        caption: 'แผนภาพวงจรไฟฟ้า (แตะเพื่อขยาย)',
      },
    };
  }

  // 9) Force / simple machines / pressure.
  if (has(head, 'แรง', 'เครื่องกล', 'ความดัน')
    || has(t, 'แรงลัพธ์', 'แรงดึง', 'แรงผลัก', 'ออกแรง', 'นิวตัน', 'แรงเสียดทาน', 'แรงโน้มถ่วง', 'แรงพยุง', 'คาน', 'รอก', 'ลิ่ม', 'พื้นเอียง', 'ความดันน้ำ', 'ความดันอากาศ')) {
    const forces = nums.filter((n) => n > 0 && n <= 10000).slice(0, 2);
    return concept('แผนภาพแรงที่กระทำต่อวัตถุ', 'force', {
      leftLabel: forces[0] !== undefined ? `${fmt(forces[0])} N` : 'แรงทางซ้าย',
      rightLabel: forces[1] !== undefined ? `${fmt(forces[1])} N` : 'แรงทางขวา',
      objectLabel: 'วัตถุในโจทย์',
      note: 'แรงทิศเดียวกันบวกกัน แรงทิศตรงข้ามหักล้างกัน',
    });
  }

  // 10) Nutrition / digestion.
  if (has(head, 'สารอาหาร', 'ย่อยอาหาร', 'โภชนาการ')
    || has(t, 'ย่อยอาหาร', 'กระเพาะอาหาร', 'ลำไส้เล็ก', 'ทดสอบสารอาหาร', 'อาหารหลัก 5 หมู่')) {
    const asksOrgan = has(q.question, 'อวัยวะใด', 'บริเวณใด', 'ที่ใด', 'ส่วนใด');
    return {
      type: 'human_body',
      data: {
        system: 'digestive',
        title: 'เส้นทางอาหารในระบบย่อยอาหาร',
        steps: asksOrgan
          ? ['ปาก', 'หลอดอาหาร', 'อวัยวะที่ 3 (?)', 'อวัยวะที่ 4 (?)']
          : ['ปาก', 'หลอดอาหาร', 'กระเพาะอาหาร', 'ลำไส้เล็ก'],
        note: asksOrgan
          ? 'อาหารเคลื่อนที่ตามลำดับทางเดินอาหาร → อวัยวะที่โจทย์ถาม = ?'
          : 'อาหารแต่ละประเภทเริ่มย่อยที่อวัยวะต่างกัน',
        caption: 'แผนภาพระบบย่อยอาหาร (แตะเพื่อขยาย)',
      },
    };
  }

  // 11) Specific biological / environmental checks BEFORE generic food-chain fallback:
  // 11a) 3R / recycling / greenhouse gas
  if (has(t, 'หลักการใดใน 3R', 'หลัก 3R', 'รีไซเคิล', 'เรือนกระจก', 'โลกร้อน')) {
    return energySceneDiagram(q);
  }
  // 11b) Symbiosis / organism-pair relationships (not a trophic food chain!)
  if (has(q.question, 'ความสัมพันธ์ระหว่าง', 'ความสัมพันธ์แบบใด', 'ภาวะพึ่งพา', 'ภาวะอิงอาศัย', 'ได้ประโยชน์ร่วมกัน', 'ปรสิต')
    && !has(q.question, 'โซ่อาหาร', 'สายใยอาหาร', '→')) {
    return compare('เทียบความสัมพันธ์ของสิ่งมีชีวิต', [
      { heading: 'ได้ประโยชน์ร่วม (+/+)', lines: ['ทั้งสองฝ่ายได้ประโยชน์', 'แยกกันได้หรือไม่ได้'] },
      { heading: 'อิงอาศัย (+/0)', lines: ['ฝ่ายหนึ่งได้ประโยชน์', 'อีกฝ่ายไม่ได้ไม่เสีย'] },
      { heading: 'ปรสิต (+/-)', lines: ['ฝ่ายหนึ่งได้ประโยชน์', 'อีกฝ่ายเสียประโยชน์'] },
    ], 'เทียบคู่สิ่งมีชีวิตในโจทย์ว่าแต่ละฝ่ายได้หรือเสียประโยชน์ = ?');
  }
  // 11c) True Food Chain / Food Web (exclude dichotomous animal classification keys with "→ ไปข้อ")
  const isDichotomousKey = has(q.question, 'เกณฑ์จำแนกสัตว์', 'ไปข้อ 2', 'ไปข้อ 3');
  if (!isDichotomousKey && (has(q.question, 'โซ่อาหาร', 'สายใยอาหาร', 'ผู้ผลิต', 'ผู้บริโภค', 'ผู้ย่อยสลาย', 'พีระมิดพลังงาน', 'ถูกกินโดย', '→', '->')
    || foodChainLabels(q).length >= 3
    || has(head, 'โซ่อาหาร', 'สายใยอาหาร'))) {
    return foodChainDiagram(q);
  }

  // 12) Animals (classification, traits/adaptations, vs life cycle) BEFORE generic environment / plant substrings.
  if (isDichotomousKey || has(head, 'สัตว์')
    || has(t, 'กระดูกสันหลัง', 'เลี้ยงลูกด้วยนม', 'สัตว์เลื้อยคลาน', 'ครึ่งบกครึ่งน้ำ', 'สัตว์สะเทินน้ำสะเทินบก', 'สัตว์เลือดอุ่น', 'สัตว์เลือดเย็น', 'วงจรชีวิต', 'ดักแด้', 'แมงกะพรุน', 'ดอกไม้ทะเล', 'ลูกอ๊อด', 'จะงอยปาก')) {
    // Only use life_cycle when asking about developmental stages/metamorphosis, NOT grouping questions!
    const isClassificationAsk = /จัดอยู่ในกลุ่ม|สัตว์คู่ใด|สัตว์กลุ่มใด|สัตว์ในข้อใด/.test(q.question);
    if (!isClassificationAsk && has(t, 'วงจรชีวิต', 'ดักแด้', 'ลูกอ๊อด', 'ตัวอ่อน')) {
      const mode = /กบ|อึ่งอ่าง|ลูกอ๊อด|สะเทินน้ำ/.test(q.question) ? 'amphibian' : 'insect';
      return concept('วัฏจักรชีวิตสัตว์', 'life_cycle', {
        mode,
        note: 'สังเกตการเปลี่ยนแปลงรูปร่างและอวัยวะหายใจในแต่ละระยะ',
      });
    }
    return compare('จัดกลุ่มสัตว์ตามลักษณะ', [
      { heading: 'มีกระดูกสันหลัง', lines: ['ปลา', 'สะเทินน้ำสะเทินบก', 'เลื้อยคลาน', 'นก', 'เลี้ยงลูกด้วยนม'] },
      { heading: 'ไม่มีกระดูกสันหลัง', lines: ['แมลง', 'แมง', 'หอย', 'ไส้เดือน'] },
      { heading: 'เกณฑ์ในโจทย์', lines: ['ขน / เกล็ด / ผิวหนัง', 'วิธีออกลูก', 'อุณหภูมิร่างกาย', 'อวัยวะหายใจ'] },
    ]);
  }

  // 13) Human body systems.
  if (has(head, 'ร่างกาย', 'ระบบหายใจ', 'หมุนเวียนเลือด', 'ระบบประสาท')
    || has(t, 'หัวใจ', 'หลอดเลือด', 'ปอด', 'สมอง', 'กระดูก', 'กล้ามเนื้อ', 'อัตราการหายใจ')) {
    const system = has(t, 'หายใจ', 'ปอด') ? ['จมูก', 'หลอดลม', 'ปอด', 'ถุงลม']
      : has(t, 'หัวใจ', 'เลือด') ? ['หัวใจ', 'หลอดเลือดแดง', 'ร่างกาย', 'หลอดเลือดดำ']
      : ['อวัยวะรับสัมผัส', 'เส้นประสาท', 'สมอง', 'กล้ามเนื้อ'];
    const systemKind = has(t, 'หายใจ', 'ปอด') ? 'respiratory'
      : has(t, 'หัวใจ', 'เลือด') ? 'circulatory' : 'nervous';
    return {
      type: 'human_body',
      data: { system: systemKind, title: 'ลำดับการทำงานของระบบร่างกาย', steps: system, note: 'ไล่ลำดับจากต้นทางไปปลายทางตามโจทย์', caption: 'แผนภาพระบบร่างกาย (แตะเพื่อขยาย)' },
    };
  }

  // 14) Separation of substances (check winnowing/filtering BEFORE plant 'เมล็ด'!)
  if (has(head, 'แยกสาร', 'การกลั่น', 'สารละลายและความเข้มข้น', 'การละลาย')
    || has(t, 'ฝัด', 'กระด้ง', 'แยกสาร', 'การกรอง', 'การร่อน', 'ระเหยแห้ง', 'ตกตะกอน', 'การกลั่น', 'สารเนื้อผสม', 'ตัวทำละลาย', 'สารละลายอิ่มตัว', 'ละลายได้สูงสุด', 'ตกผลึก', 'ความเข้มข้น', 'เจือจางสารละลาย', 'ละลายเร็ว', 'ไม่เกิดสารละลาย', 'สภาพละลายได้')) {
    return compare('เลือกวิธีแยกสารตามสมบัติ', [
      { heading: 'ขนาดและน้ำหนัก', lines: ['ร่อน / กรอง', 'ฝัด / หยิบออก'] },
      { heading: 'ละลายในน้ำ', lines: ['ระเหยแห้ง / ตกผลึก'] },
      { heading: 'สมบัติเฉพาะ', lines: ['แม่เหล็กดูดเหล็ก', 'ลอย–จมในน้ำ'] },
    ]);
  }

  // 15) Plant parts (real pictorial plant/flower diagram!).
  if (has(head, 'พืช', 'เมล็ด', 'การงอก', 'ส่วนประกอบของดอก', 'โครงสร้างดอก')
    || has(t, 'การคายน้ำ', 'กลีบดอก', 'กลีบเลี้ยง', 'ดอกครบส่วน', 'ปฏิสนธิในดอก', 'รังไข่', 'ออวุล',
      'รากแก้ว', 'รากฝอย', 'ลำต้น', 'เกสร', 'เมล็ดงอก', 'การงอกของเมล็ด', 'ใบพืช', 'ใบไม้', 'ท่อลำเลียง', 'คายน้ำของพืช', 'ใบให้กลายเป็นหนาม')) {
    return plantPartsDiagram(q);
  }

  // 16) Remaining Ecosystem / Food chain topic (conservation questions go to energy/environment scene).
  if (has(q.question, 'รักษาสมดุล', 'อนุรักษ์', 'ป้องกันมลพิษ') && has(t, 'ระบบนิเวศ', 'แหล่งน้ำ', 'ป่าไม้', 'สิ่งแวดล้อม')) {
    return energySceneDiagram(q);
  }
  if (has(head, 'ระบบนิเวศ', 'ความสัมพันธ์', 'การปรับตัวของสิ่งมีชีวิต')
    || has(t, 'ผู้ล่า', 'เหยื่อ', 'ปลาหางนกยูง', 'ลูกน้ำ')) {
    return foodChainDiagram(q);
  }

  // 17) Acid–base.
  if (has(t, 'กรด', 'เบส', 'pH', 'อินดิเคเตอร์', 'กระดาษลิตมัส', 'ฝนกรด')) {
    return concept('สเกลกรด–เบส (pH)', 'scale', {
      leftLabel: 'กรด pH ต่ำ',
      midLabel: 'กลาง pH 7',
      rightLabel: 'เบส pH สูง',
      note: 'เทียบสารในโจทย์ว่าอยู่ฝั่งใดของสเกล',
    });
  }

  // 18) Chemical vs physical change.
  if (has(head, 'การเปลี่ยนแปลงทางเคมี', 'ปฏิกิริยาเคมี', 'การเปลี่ยนแปลงของสาร', 'เคมีและปฏิกิริยา', 'กฎทรงมวล')
    || has(t, 'ผันกลับได้', 'จุดเทียนไข', 'สนิม', 'เผาไหม้', 'ปฏิกิริยาเคมี', 'การเปลี่ยนแปลงทางเคมี', 'เกิดสารใหม่', 'เปลี่ยนแปลงทางกายภาพ')) {
    return compare('แยกการเปลี่ยนแปลงของสาร', [
      { heading: 'ทางกายภาพ', lines: ['เปลี่ยนรูปร่าง/สถานะ', 'ยังเป็นสารเดิม'] },
      { heading: 'ทางเคมี', lines: ['เกิดสารใหม่', 'สังเกตสี กลิ่น', 'แก๊ส ตะกอน'] },
    ]);
  }

  // 19) Water cycle / cloud condensation / weather / rainfall erosion BEFORE generic states of matter or rocks!
  if (has(head, 'วัฏจักรน้ำ', 'ลมฟ้าอากาศ', 'มรสุม', 'แหล่งน้ำ', 'ภัยธรรมชาติ', 'ลมบกและลมทะเล', 'ปรากฏการณ์ธรรมชาติ')
    || has(t, 'วัฏจักรน้ำ', 'มรสุม', 'เมฆฝน', 'พายุ', 'น้ำท่วม', 'น้ำป่า', 'ชั้นบรรยากาศ', 'น้ำใต้ดิน', 'น้ำบาดาล')
    || (has(q.question, 'ฝนตกหนัก') && has(q.question, 'ดินถล่ม', 'น้ำป่า', 'ตัดต้นไม้'))
    || (has(q.question, 'ไอน้ำในอากาศ') && has(q.question, 'ละอองน้ำ', 'เมฆ', 'ฝน'))) {
    if (has(t, 'มรสุม')) {
      return compare('มรสุมสองฤดูของไทย', [
        { heading: 'ตะวันตกเฉียงใต้', lines: ['พ.ค.–ต.ค.', 'พาความชื้นจากทะเล', 'ฤดูฝน'] },
        { heading: 'ตะวันออกเฉียงเหนือ', lines: ['พ.ย.–ก.พ.', 'ลมเย็นจากจีน', 'ฤดูหนาว'] },
      ]);
    }
    return concept('วัฏจักรน้ำ', 'water_cycle', {
      note: 'น้ำระเหย ควบแน่นเป็นเมฆ ตกลงมาเป็นฝน ไหลรวมลงแหล่งน้ำ',
    });
  }

  // 20) States of matter.
  if (has(head, 'สถานะ', 'สสารและแก๊ส', 'นาเกลือ') || has(t, 'หยดน้ำเกาะ', 'อากาศมีมวล')
    || has(t, 'หลอมเหลว', 'ควบแน่น', 'ระเหิด', 'แข็งตัว', 'จุดเดือด', 'จุดเยือกแข็ง', 'สถานะของสาร', 'สถานะของสสาร', 'เปลี่ยนสถานะ')) {
    return concept('อนุภาคในสถานะของสสาร', 'particles', {
      note: 'รับความร้อนอนุภาคเคลื่อนเร็วขึ้น ปล่อยความร้อนเคลื่อนช้าลง',
    });
  }

  // 21) Heat transfer.
  if (has(head, 'ความร้อน')
    || has(t, 'ถ่ายโอนความร้อน', 'นำความร้อน', 'พาความร้อน', 'แผ่รังสีความร้อน', 'ฉนวนความร้อน', 'ฉนวนกันความร้อน', 'เทอร์มอมิเตอร์', 'กระติกสุญญากาศ', 'ขยายตัวเมื่อได้รับความร้อน')) {
    return compare('การถ่ายโอนความร้อน 3 แบบ', [
      { heading: 'การนำ', lines: ['ผ่านของแข็ง', 'อนุภาคสั่นส่งต่อ'] },
      { heading: 'การพา', lines: ['ของเหลวไหลพาไป', 'แก๊สไหลพาไป'] },
      { heading: 'การแผ่รังสี', lines: ['ไม่ต้องอาศัยตัวกลาง', 'เช่น แสงอาทิตย์'] },
    ], 'ความร้อนไหลจากที่ร้อนกว่าไปเย็นกว่าเสมอ');
  }

  // 22) Rocks / soil / Earth structure.
  if (has(head, 'หิน', 'ธรณี', 'ดิน', 'โครงสร้างภายในโลก')
    || has(t, 'หินอัคนี', 'หินตะกอน', 'หินแปร', 'ซากดึกดำบรรพ์', 'ชั้นดิน', 'การกัดเซาะ', 'ภูเขาไฟ', 'แผ่นดินไหว', 'ดินถล่ม')) {
    if (has(t, 'โครงสร้างภายในโลก', 'แก่นโลก', 'เนื้อโลก', 'เปลือกโลก')) {
      return compare('ชั้นโครงสร้างภายในโลก', [
        { heading: 'เปลือกโลก', lines: ['ชั้นนอกสุด บางที่สุด'] },
        { heading: 'เนื้อโลก', lines: ['ชั้นกลาง หนาที่สุด'] },
        { heading: 'แก่นโลก', lines: ['ชั้นในสุด ร้อนที่สุด'] },
      ]);
    }
    const asksRockType = has(q.question, 'หินประเภทใด', 'หินชนิดใด', 'จัดเป็นหิน');
    return compare(
      'กระบวนการเกิดหิน 3 กลุ่ม',
      asksRockType
        ? [
            { heading: 'กลุ่มที่ 1 (?)', lines: ['แมกมา/ลาวาเย็นตัว', 'และตกผลึกแข็ง'] },
            { heading: 'กลุ่มที่ 2 (?)', lines: ['ตะกอนทับถมเป็นชั้น', 'อัดแน่นเชื่อมประสาน'] },
            { heading: 'กลุ่มที่ 3 (?)', lines: ['หินเดิมแปรสภาพด้วย', 'ความร้อนและความดัน'] },
          ]
        : [
            { heading: 'หินอัคนี', lines: ['แมกมา/ลาวาเย็นตัว'] },
            { heading: 'หินตะกอน', lines: ['ตะกอนทับถมเป็นชั้น'] },
            { heading: 'หินแปร', lines: ['ถูกความร้อนและแรงดัน'] },
          ],
      'วิเคราะห์ลักษณะการเกิดในโจทย์เพื่อระบุชนิดของหิน = ?'
    );
  }

  // 23) Materials and their properties.
  if (has(head, 'วัสดุ', 'สมบัติของสาร', 'สมบัติของสสาร', 'ตัวนำ', 'ฉนวนไฟฟ้า', 'ความหนาแน่น')
    || has(t, 'สมบัติของวัสดุ', 'นำไฟฟ้า', 'ฉนวนไฟฟ้า', 'ยืดหยุ่น', 'ดูดซับน้ำ', 'ความหนาแน่น', 'ทินดอลล์', 'คอลลอยด์')) {
    return compare('เทียบสมบัติวัสดุในโจทย์', [
      { heading: 'สมบัติที่ทดสอบ', lines: ['แข็ง / ยืดหยุ่น', 'นำไฟฟ้า', 'ดูดซับน้ำ / ลอย–จม'] },
      { heading: 'ผลที่สังเกต', lines: ['เทียบวัสดุแต่ละชนิด', 'ภายใต้เงื่อนไขเดียวกัน'] },
      { heading: 'เลือกใช้', lines: ['สมบัติต้องตรงงานที่ใช้'] },
    ]);
  }

  // 24) Energy conversion / environment.
  if (has(head, 'พลังงาน', 'สิ่งแวดล้อม', 'ทรัพยากร', 'อนุรักษ์น้ำ', 'คุณภาพน้ำ')
    || has(t, 'เปลี่ยนรูปพลังงาน', 'โซลาร์เซลล์', 'พลังงานแสงอาทิตย์', 'เชื้อเพลิง', 'ประหยัดพลังงาน', 'มลพิษ', 'รีไซเคิล', 'เรือนกระจก', 'หลัก 3R', 'ออกซิเจนละลายน้ำ')) {
    return energySceneDiagram(q);
  }

  return givenDataTable(q, 'จัดข้อมูลโจทย์วิทยาศาสตร์ก่อนคิด');
}

/* ------------------------------------------- APTITUDE / SOCIAL / ENG / THAI */

function extractQuotedNoticeLines(text: string): string[] {
  const quoteMatch = text.match(/[“"]([^”"]{16,640})[”"]/);
  if (!quoteMatch) return [];
  const raw = quoteMatch[1].trim();
  const split = raw
    .split(/\n|(?:\s*[—–|]\s*)|(?:\.\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  return split.slice(0, 8).map((s) => (s.length > 160 ? clip(s, 160) : s));
}

function enrichAptitude(q: Q): EnrichedIllustration | null {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;

  // 1) Explicit number, fraction, or letter sequence (e.g. "7, 13, 19, 25, ?", "1/2, 2/3, 3/4, 4/5", "A, C, E, G, ___")
  const seqMatch = q.question.match(/(\d+(?:[./]\d+)?(?:\s*,\s*\d+(?:[./]\d+)?){2,6})/);
  const letterSeqMatch = !seqMatch
    ? q.question.match(/\b([A-Z](?:\s*,\s*[A-Z]){2,6})\b/)
    : null;
  const matchedSeq = seqMatch?.[1] || letterSeqMatch?.[1] || null;
  if (matchedSeq && has(t, 'แบบรูป', 'อนุกรม', 'ลำดับ', '?', 'จำนวนถัดไป', 'ตัวอักษรถัดไป', 'แทนเครื่องหมาย', '___')) {
    const items = matchedSeq
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (items.length >= 3) {
      return concept(
        letterSeqMatch ? 'แบบรูปตัวอักษรจากโจทย์' : 'แบบรูปอนุกรมจำนวนจากโจทย์',
        'sequence',
        {
          items,
          note: letterSeqMatch
            ? 'สังเกตระยะห่างลำดับตัวอักษร A–Z ระหว่างพจน์ที่ติดกัน → ตัวถัดไป = ?'
            : 'หาความสัมพันธ์ระหว่างพจน์ที่ติดกัน (ผลต่าง/ตัวคูณ/เศษส่วน) → ค่า ?',
        }
      );
    }
  }

  // 1b) Number Function Machine ("เครื่องจักรแปลงตัวเลข... ใส่ 3 ได้ 10, ใส่ 5 ได้ 16... ถ้าใส่ 10")
  if (has(q.question, 'เครื่องจักรแปลงตัวเลข', 'เครื่องแปลงตัวเลข') || (has(q.question, 'ใส่') && has(q.question, 'ได้'))) {
    const pairMatches = [...q.question.matchAll(/ใส่\s*(\d+(?:\.\d+)?)\s*ได้\s*(\d+(?:\.\d+)?)/g)];
    if (pairMatches.length >= 2) {
      const targetM = q.question.match(/ถ้าใส่\s*(\d+(?:\.\d+)?)/);
      return concept('เครื่องจักรแปลงตัวเลขตามกฎจากโจทย์', 'function_machine_scene', {
        pairs: pairMatches.slice(0, 3).map((m) => ({ inp: m[1], out: m[2] })),
        targetInput: targetM ? targetM[1] : '?',
        note: 'ค้นหากฎการแปลงจากคู่ตัวอย่างทุกคู่ แล้วนำไปใช้กับตัวเลขเป้าหมาย = ?',
      });
    }
  }

  // 1b2) Custom binary operator ("กำหนดตัวดำเนินการ ★ โดยที่ 3 ★ 4 = 10 และ 5 ★ 2 = 12 ... ค่าของ 6 ★ 5")
  if (has(q.question, 'กำหนดตัวดำเนินการ', 'ตัวดำเนินการ')) {
    const opPairs = [...q.question.matchAll(/(\d+(?:\.\d+)?)\s*([★◆⊕▲◎❖※◇●○△□■▪▫⊗])\s*(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d+)?)/g)];
    const targetOp = q.question.match(/ค่าของ\s*(\d+(?:\.\d+)?)\s*([★◆⊕▲◎❖※◇●○△□■▪▫⊗])\s*(\d+(?:\.\d+)?)/);
    if (opPairs.length >= 2) {
      return concept('เครื่องจักรตัวดำเนินการตามกฎจากโจทย์', 'function_machine_scene', {
        pairs: opPairs.slice(0, 3).map((m) => ({ inp: `${m[1]} ${m[2]} ${m[3]}`, out: m[4] })),
        targetInput: targetOp ? `${targetOp[1]} ${targetOp[2]} ${targetOp[3]}` : '?',
        note: 'แทนค่าตัวแปรตามกฎของตัวดำเนินการที่กำหนด → ผลลัพธ์ = ?',
      });
    }
    const formulaOp = q.question.match(
      /([a-zA-Z])\s*([★◆⊕▲◎❖※◇●○△□■▪▫⊗])\s*([a-zA-Z])\s*=\s*([^\n]+?)(?:\s+(?:จงหา|หาค่า|ค่าของ)|$)/
    );
    if (formulaOp) {
      const ruleText = clip(`${formulaOp[1]} ${formulaOp[2]} ${formulaOp[3]} = ${formulaOp[4].trim()}`, 28);
      return concept('เครื่องจักรตัวดำเนินการตามกฎจากโจทย์', 'function_machine_scene', {
        pairs: [{ inp: 'กฎโจทย์', out: ruleText }],
        targetInput: targetOp ? `${targetOp[1]} ${targetOp[2]} ${targetOp[3]}` : '?',
        note: 'นำตัวเลขที่โจทย์ถามไปแทนค่าตามกฎทีละขั้น → ผลลัพธ์ = ?',
      });
    }
  }

  // 1b3) Analogy Bridge ("A : B มีความสัมพันธ์เหมือนกับ C : ___" or "A : B :: C : ___")
  const analogyM =
    q.question.match(/([^\n:]{1,28}?)\s*:\s*([^\n:]{1,28}?)\s*::\s*([^\n:]{1,28}?)\s*:/) ||
    q.question.match(/([^\n:]{1,28}?)\s*:\s*([^\n:]{1,28}?)\s*มีความสัมพันธ์เหมือนกับ\s*([^\n:]{1,28}?)\s*:/);
  if (analogyM) {
    return concept('แผนภาพความสัมพันธ์อุปมาอุปไมย', 'analogy_bridge_scene', {
      a: clip(analogyM[1].trim(), 22),
      b: clip(analogyM[2].trim(), 22),
      c: clip(analogyM[3].trim(), 22),
      note: 'วิเคราะห์ความสัมพันธ์ของคู่แรก แล้วนำไปเทียบหาคำที่หายไป (?)',
    });
  }

  // 1c) Pigeonhole / Opaque Bag Colored Balls ("ในถุงทึบแสงมีลูกบอลสีแดง 6 ลูก...")
  if (has(q.question, 'ถุงทึบแสง', 'หยิบอย่างน้อยที่สุดกี่ลูก', 'โดยไม่มอง')) {
    const colorPalette: Array<{ name: string; color: string }> = [
      { name: 'แดง', color: '#EF4444' },
      { name: 'ฟ้า', color: '#38BDF8' },
      { name: 'น้ำเงิน', color: '#2563EB' },
      { name: 'เขียว', color: '#10B981' },
      { name: 'เหลือง', color: '#EAB308' },
      { name: 'ขาว', color: '#94A3B8' },
      { name: 'ดำ', color: '#1E293B' },
      { name: 'ส้ม', color: '#F97316' },
      { name: 'ม่วง', color: '#8B5CF6' },
    ];
    const groups: Array<{ label: string; count: number; color: string }> = [];
    for (const c of colorPalette) {
      const cm = q.question.match(new RegExp(`สี${c.name}\\s*(\\d+)\\s*(?:ลูก|ใบ|อัน|เม็ด)`));
      if (cm) {
        groups.push({ label: `สี${c.name}`, count: Number(cm[1]), color: c.color });
      }
    }
    if (groups.length >= 2) {
      return concept('ปัญหาการหยิบในกรณีเลวร้ายที่สุด (หลักรังนกพิราบ)', 'pigeonhole_bag_scene', {
        groups: groups.slice(0, 4),
        note: 'คิดกรณีที่โชคร้ายที่สุดก่อน แล้วบวกเพิ่มอีก 1 ลูกเพื่อให้มั่นใจ 100% = ?',
      });
    }
  }

  // 2a) Matchstick / Toothpick geometric sequences
  if (has(q.question, 'ไม้ขีด', 'ไม้จิ้มฟัน')) {
    const isTri = has(q.question, 'สามเหลี่ยม');
    const targetM = q.question.match(/(\d+)\s*(?:รูป|ขั้น)/g);
    const lastTarget = targetM && targetM.length > 0 ? targetM[targetM.length - 1] : 'รูปที่ N';
    return concept(
      isTri ? 'แบบรูปไม้ขีดสร้างรูปสามเหลี่ยมต่อกัน' : 'แบบรูปไม้จิ้มฟันสร้างรูปสี่เหลี่ยมต่อกัน',
      'matchstick_scene',
      {
        shapeKind: isTri ? 'triangle' : 'square',
        counts: isTri ? [3, 5, 7] : [4, 7, 10],
        targetStep: lastTarget,
        note: 'สังเกตจำนวนก้านที่เพิ่มขึ้นทีละรูป → หาจำนวนก้านทั้งหมด = ?',
      }
    );
  }

  // 2b) Cube Cross Net (+ net folded into cube)
  if (has(q.question, 'แผ่นกระดาษรูปกากบาท', 'พับเป็นลูกบาศก์')) {
    const numsInQ = q.question.match(/\b[1-6]\b/g) ?? [];
    const uniqueFaces = Array.from(new Set(numsInQ)).slice(0, 6);
    const faces = uniqueFaces.length === 6 ? uniqueFaces : ['1', '2', '3', '4', '5', '6'];
    return concept('แผ่นคลี่รูปกากบาท (+) พับเป็นลูกบาศก์', 'cube_net_scene', {
      faces,
      note: 'ไล่พับแต่ละหน้าขึ้นตั้งฉากจากฐานกลางเพื่อหาหน้าตรงข้าม = ?',
    });
  }

  // 2c) Standard Dice opposite faces
  if (has(q.question, 'ลูกเต๋ามาตรฐาน') || (has(q.question, 'ลูกเต๋า') && has(q.question, 'ตรงข้าม', 'แต้ม'))) {
    const topM = q.question.match(/(?:ด้านบน|หงาย|ออกแต้ม)\s*(?:ออกแต้ม\s*)?([1-6])/);
    return concept('ลูกเต๋ามาตรฐาน (หน้าตรงข้ามรวมกันได้ 7)', 'dice_scene', {
      topFace: topM ? topM[1] : '?',
      frontFace: '?',
      rightFace: '?',
      note: 'หน้าตรงข้ามของลูกเต๋ามาตรฐานรวมกันได้ 7 เสมอ → หน้าตรงข้าม = ?',
    });
  }

  // 2d) Subdivided Triangle Counting
  if (has(q.question, 'สามเหลี่ยมใหญ่') && has(q.question, 'แบ่งฐานออกเป็น')) {
    const segM = q.question.match(/แบ่งฐานออกเป็น\s*(\d+)\s*ส่วน/);
    const segments = segM ? Number(segM[1]) : 4;
    return concept('การนับจำนวนรูปสามเหลี่ยมอย่างเป็นระบบ', 'triangle_count_scene', {
      segments,
      note: 'นับสามเหลี่ยมขนาด 1 ช่อง, 2 ช่อง, ... รวมกันทั้งหมด = ?',
    });
  }

  // 2e) Grid Counting & Magic Square
  if (has(q.question, 'จัตุรัสกล', 'ตารางขนาด 3 × 3', 'ตารางขนาด 3x3', 'ตารางขนาด 4 × 4', 'เส้นทางสั้นที่สุดบนตาราง')) {
    const isMagic = has(q.question, 'จัตุรัสกล');
    const dimM = q.question.match(/(\d)\s*[×xX]\s*(\d)/);
    const rows = dimM ? Number(dimM[1]) : 3;
    const cols = dimM ? Number(dimM[2]) : 3;
    return concept(
      isMagic ? 'ตารางจัตุรัสกล (Magic Square)' : `ตารางขนาด ${rows} × ${cols} ช่อง`,
      'grid_puzzle_scene',
      {
        rows,
        cols,
        isMagicSquare: isMagic,
        targetSum: '',
        cells: isMagic ? ['?', '?', '?', '?', '?', '?', '?', '?', '?'] : [],
        questionLabel: isMagic ? 'ค่าในช่องที่โจทย์ถาม = ?' : 'จำนวนรูป/เส้นทางทั้งหมด = ?',
        note: isMagic
          ? 'ผลบวกทุกแถว ทุกหลัก และเส้นทแยงมุมเท่ากันทั้งหมด → ช่องที่ถาม = ?'
          : 'นับแยกทีละขนาด (1×1, 2×2, 3×3) อย่างเป็นระบบไม่ให้ซ้ำหรือตกหล่น',
      }
    );
  }

  // 2) 3D Painted Cube / Cuboid Box (match explicit dimensions only, use w/l/h props matching renderer)
  const hasCubeWord = has(q.question, 'ลูกบาศก์', 'ทรงสี่เหลี่ยมมุมฉาก', 'กล่องสี่เหลี่ยม', 'ลูกเต๋า');
  const cubeM = hasCubeWord ? q.question.match(/(\d+)\s*[×xX*]\s*(\d+)\s*[×xX*]\s*(\d+)/) : null;
  const lwhW = hasCubeWord ? numberAfter(q.question, 'กว้าง') : undefined;
  const lwhL = hasCubeWord ? numberAfter(q.question, 'ยาว') : undefined;
  const lwhH = hasCubeWord ? numberAfter(q.question, 'สูง', 'ลึก') : undefined;
  if (cubeM || (lwhW != null && lwhL != null && lwhH != null)) {
    const w = cubeM ? `${Number(cubeM[1])} หน่วย` : `กว้าง ${fmt(lwhW!)}`;
    const l = cubeM ? `${Number(cubeM[2])} หน่วย` : `ยาว ${fmt(lwhL!)}`;
    const h = cubeM ? `${Number(cubeM[3])} หน่วย` : `สูง ${fmt(lwhH!)}`;
    return {
      type: 'geometry',
      data: {
        shape: 'cuboid',
        title: cubeM
          ? `ลูกบาศก์ขนาด ${Number(cubeM[1])} × ${Number(cubeM[2])} × ${Number(cubeM[3])} หน่วย`
          : 'แผนภาพกล่องทรงสี่เหลี่ยมมุมฉาก',
        w,
        l,
        h,
        note: 'แยกพิจารณาด้าน มุม ขอบ หน้า หรือรูปคลี่ตามเงื่อนไขโจทย์ → จำนวนที่ถาม = ?',
        caption: 'แผนภาพทรง 3 มิติ (แตะเพื่อขยาย)',
      },
    };
  }
  if (has(q.question, 'ลูกบาศก์ขนาด', 'ลูกบาศก์เล็ก', 'ลูกบาศก์ใหญ่')) {
    return {
      type: 'geometry',
      data: {
        shape: 'cuboid',
        title: 'แผนภาพลูกบาศก์ / การต่อลูกบาศก์',
        w: 'ด้าน = ?',
        l: 'ด้าน = ?',
        h: 'ด้าน = ?',
        note: 'นับหน้า ด้าน มุม หรือขอบที่มองเห็นจริงตามเงื่อนไขในโจทย์',
        caption: 'แผนภาพลูกบาศก์ 3 มิติ (แตะเพื่อขยาย)',
      },
    };
  }

  // 3) Compass / Direction reasoning
  if (has(q.question, 'ทิศเหนือ', 'ทิศใต้', 'ทิศตะวันออก', 'ทิศตะวันตก', 'เข็มทิศ', 'ตามเข็มนาฬิกา', 'ทวนเข็มนาฬิกา')) {
    const hideEast = has(q.question, 'ทิศตะวันออกจะอยู่ด้านใด', 'หันไปทางทิศใด', 'อยู่ทางทิศใด', 'มือขวา', 'ด้านขวามือ', 'ทิศใด');
    return concept('เข็มทิศและการหมุนทิศทาง', 'compass_scene', {
      highlightStart: 'N',
      maskDirection: hideEast ? 'all_except_N' : 'none',
      note: 'อ้างอิงทิศเหนือ (N) ด้านบน แล้วหมุนตามเงื่อนไขในโจทย์ → ทิศปลายทาง = ?',
    });
  }

  // 4) Clock / Time angle or schedule
  if (has(q.question, 'เข็มสั้น', 'เข็มยาว', 'นาฬิกา')) {
    const hourM = q.question.match(/(\d{1,2})\s*(?:นาฬิกา|:00)/);
    if (hourM && has(q.question, 'มุม', 'องศา')) {
      const hr = Number(hourM[1]);
      return concept(`มุมระหว่างเข็มนาฬิกาเวลา ${hr}:00 น.`, 'angle_scene', {
        angleDeg: ((hr % 12) * 30) || 90,
        angleLabel: '?°',
        questionLabel: 'มุมระหว่างเข็ม = ?°',
        clockHour: hr,
        note: 'หน้าปัดนาฬิกา 1 รอบ = 360° แบ่ง 12 ช่องเท่ากัน',
      });
    }
    return timelineClockDiagram(q);
  }

  // 5) Balance scale / weight comparison
  if (has(q.question, 'ตาชั่ง', 'สมดุล', 'หนักเท่ากับ', 'ชั่งน้ำหนัก')) {
    return concept('ตาชั่งสมดุลเทียบน้ำหนักจากโจทย์', 'scale', {
      leftLabel: 'ฝั่งซ้ายในโจทย์',
      rightLabel: 'ฝั่งขวาในโจทย์ = ?',
      note: 'ตั้งสมการเทียบค่าสองฝั่งของตาชั่งที่สมดุลกัน',
    });
  }

  // 6) Venn diagram (2 overlapping sets)
  if (has(t, 'เวนน์', 'ชอบทั้ง', 'อย่างน้อยหนึ่ง', 'ไม่ชอบทั้ง')) {
    const totalM = q.question.match(/(\d+)\s*คน/);
    return concept('แผนภาพเวนน์ 2 กลุ่มจากโจทย์', 'venn_scene', {
      setA: 'กลุ่มที่ 1',
      setB: 'กลุ่มที่ 2',
      totalLabel: totalM ? `ทั้งหมด ${totalM[1]} คน` : 'ทั้งหมดในโจทย์',
      centerLabel: '?',
      note: 'แยกส่วนที่ซ้อนทับตรงกลางและส่วนที่ไม่ทับกัน → ค่าที่ถาม = ?',
    });
  }

  // 7) Ordering / Ranking / Queue lineup / Race finishing order / Price comparison
  if (
    has(
      q.question,
      'เรียงลำดับ',
      'สูงกว่า',
      'เตี้ยกว่า',
      'เข้าแถว',
      'อันดับที่',
      'นั่งเรียง',
      'โต๊ะกลม',
      'โต๊ะวงกลม',
      'เข้าก่อน',
      'เข้าหลัง',
      'พรีเซนต์ก่อน',
      'พรีเซนต์หลัง',
      'ก่อนทีม',
      'หลังทีม',
      'เส้นชัย',
      'เร็วกว่า',
      'ช้ากว่า'
    ) ||
    (has(q.question, 'แพงกว่า') && has(q.question, 'ถูกกว่า'))
  ) {
    const isQueue = has(q.question, 'เข้าแถว', 'หัวแถว', 'ท้ายแถว', 'นับจากด้านหน้า', 'นับจากด้านหลัง');
    return concept(
      isQueue ? 'แผนภาพตำแหน่งในแถว' : 'แผนภาพเรียงลำดับเงื่อนไขจากโจทย์',
      'order_line_scene',
      {
        mode: isQueue ? 'queue' : 'rank',
        slots: 4,
        leftCue: isQueue ? 'ด้านหน้า (คนที่ 1)' : 'อันดับ 1 (มากสุด)',
        rightCue: isQueue ? 'ด้านหลัง (ทั้งหมด = ?)' : 'อันดับสุดท้าย (น้อยสุด)',
        note: isQueue
          ? 'ระวังการนับซ้ำตัวคนเดียวกันจากหัวแถวและท้ายแถว'
          : 'วางเงื่อนไขแต่ละประโยคลงบนเส้นลำดับแล้วตรวจซ้ำทุกข้อ',
      }
    );
  }

  // 8) Calendar 7-day cycle
  if (has(q.question, 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัส', 'วันศุกร์', 'วันเสาร์', 'วันอาทิตย์', 'ปฏิทิน')) {
    const dayM = q.question.match(/วัน(?:จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์|อาทิตย์)/);
    const offsetM = q.question.match(/อีก\s*(\d+)\s*วัน/);
    return concept('วงรอบปฏิทิน 7 วันต่อสัปดาห์', 'calendar_cycle_scene', {
      startDay: dayM ? dayM[0] : 'วันเริ่มต้น',
      offsetLabel: offsetM ? `+${offsetM[1]} วัน` : 'ตามจำนวนวันในโจทย์',
      note: 'ทุก 7 วันจะวนกลับมาตรงวันเดิม ให้นำจำนวนวันหารด้วย 7 แล้วนับเศษต่อ',
    });
  }

  // 9) Handshakes / Round-robin pairing
  if (has(t, 'จับมือ', 'พบกันหมด', 'การแข่งขันและหลักการจับคู่')) {
    const nM = q.question.match(/(\d+)\s*(?:คน|ทีม)/);
    return concept('แผนภาพการจับคู่พบกันหมด', 'pairing_network_scene', {
      nLabel: nM ? `${nM[1]} คน/ทีม` : 'N คน/ทีม',
      nodes: Math.max(4, Math.min(6, nM ? Number(nM[1]) : 5)),
      note: 'นับจำนวนคู่ไม่ซ้ำกันจากทุกคนที่จับคู่กันคนละ 1 ครั้ง = ?',
    });
  }

  // 10) Fence / Lamp-post / Tree interval problem
  if (has(q.question, 'ปักเสา', 'เสาไฟ', 'ปลูกต้นไม้', 'รั้ว') && has(q.question, 'ทุกๆ', 'ทุก ๆ', 'ห่างกัน', 'ระยะห่าง')) {
    const totalM = q.question.match(/ยาว\s*(\d+(?:\.\d+)?)\s*(เมตร|ม\.|กิโลเมตร|กม\.)/);
    const gapM = q.question.match(/(?:ทุกๆ|ทุก ๆ|ห่างกัน|ระยะห่าง[^0-9]{0,16})\s*(\d+(?:\.\d+)?)\s*(เมตร|ม\.|เซนติเมตร|ซม\.)/);
    return concept('แผนภาพระยะห่างและการปักเสา/ปลูกต้นไม้', 'interval_posts_scene', {
      totalLabel: totalM ? `ยาว ${totalM[1]} ${totalM[2]}` : 'ความยาวรวมตามโจทย์',
      gapLabel: gapM ? `ทุก ${gapM[1]} ${gapM[2]}` : 'ช่วงละเท่ากัน',
      note: 'ระวังจำนวนช่วงกับจำนวนจุด (เช่น ปักทั้งหัวและท้าย ต้องบวกเพิ่ม 1 จุด)',
    });
  }

  // 11) 4x4 Grid Coordinate path (e.g. robot starts at A1)
  if (/ตาราง\s*4\s*[×xX]\s*4/.test(q.question)) {
    const startM = q.question.match(/([A-D])([1-4])/);
    return concept('แผนผังตารางพิกัด 4×4 จากโจทย์', 'grid_coord_scene', {
      startCol: startM ? startM[1] : 'A',
      startRow: startM ? Number(startM[2]) : 1,
      note: 'ไล่พิกัดคอลัมน์ (A–D) และแถว (1–4) ทีละขั้นตามเงื่อนไขโจทย์',
    });
  }

  // 12) Conditional / Syllogism Logic frame (zero conclusion leak)
  if (has(q.question, 'กำหนดเงื่อนไข', 'หาก "', 'ถ้า "', 'ทุกตัว', 'ถ้าฝนตก', 'ถ้าเรียน', 'ข้อสรุปใด', 'สรุปได้แน่นอน')) {
    return concept('แผนผังตรรกะเงื่อนไข (เหตุ → ผล)', 'structure_slots_scene', {
      heading: 'วิเคราะห์ตรรกะ: เหตุ → ผล',
      count: 2,
      prefix: 'ขั้น',
      note: 'แยก “เงื่อนไขที่โจทย์ให้” ออกจาก “ข้อสรุปที่ตามมาแน่นอน” = ?',
    });
  }

  // 13) Odd-one-out classification card
  if (has(q.question, 'ไม่เข้าพวก', 'ต่างจากพวก', 'จัดกลุ่ม')) {
    return concept('แผนผังจัดหมวดหมู่และหาตัวไม่เข้าพวก', 'structure_slots_scene', {
      heading: 'เปรียบเทียบคุณสมบัติทั้ง 4 กลุ่ม',
      count: 4,
      prefix: 'ข้อที่',
      note: 'หาคุณลักษณะร่วมที่มีเหมือนกัน 3 ข้อ และตัวที่ต่างออกไป = ?',
    });
  }

  // 14) Heads & Legs / Two-variable equation frame
  if (has(q.question, 'นับขารวม', 'ไก่และกระต่าย', 'หมูและไก่', 'วัวและเป็ด', 'นับหัวรวม')) {
    return concept('แผนผังตั้งสมการจำนวนหัวและจำนวนขา', 'structure_slots_scene', {
      heading: 'ความสัมพันธ์จำนวนตัว–หัว–ขา',
      count: 3,
      prefix: 'ขั้น',
      note: 'แยกจำนวนตัวรวม จำนวนขารวม และลองสมมติเป็นสัตว์ชนิดเดียวกันก่อนหาส่วนต่าง',
    });
  }

  // 15) Systematic counting / Digit cards / Permutations
  if (has(q.question, 'บัตรเลขโดด', 'สร้างจำนวนเต็ม', 'ไม่ซ้ำกันได้ทั้งหมดกี่', 'จัดเรียง', 'วิธีเลือก', 'กี่วิธี')) {
    return concept('แผนผังการนับแบบเป็นระบบ (Multiplication Rule)', 'structure_slots_scene', {
      heading: 'จำนวนทางเลือกในแต่ละตำแหน่ง',
      count: 3,
      prefix: 'หลักที่',
      note: 'คูณจำนวนทางเลือกที่เป็นไปได้ทีละตำแหน่งโดยไม่นับซ้ำ',
    });
  }

  // 16) Three mislabeled boxes logic puzzle
  if (has(q.question, 'กล่องปิดสนิท', 'ติดป้ายผิด')) {
    return concept('แผนผังปริศนากล่องติดป้ายผิด 3 ใบ', 'structure_slots_scene', {
      heading: 'กล่องทั้ง 3 ใบ (ป้ายทุกใบผิด)',
      count: 3,
      prefix: 'กล่อง',
      note: 'ใช้ข้อมูลจากป้ายที่ผิดทุกใบ เพื่อตัดความเป็นไปได้ทีละกล่อง = ?',
    });
  }

  // 17) Travel / Clock arrival duration problem
  if (has(q.question, 'ออกจากสถานี', 'ใช้เวลาเดินทาง', 'ถึงปลายทางเวลา', 'ออกเดินทางเวลา')) {
    return concept('แผนผังคำนวณเวลาเดินทาง', 'structure_slots_scene', {
      heading: 'เวลาออก → +ระยะเวลา → เวลาถึง',
      count: 3,
      prefix: 'ช่วง',
      note: 'บวกชั่วโมงและนาทีแยกกัน หากนาทีครบ 60 นาทีให้ทดเป็น 1 ชั่วโมง',
    });
  }

  // 18) Snail climbing well / net gain per day-night cycle
  if (has(q.question, 'หอยทาก', 'ไต่ขึ้น', 'ลื่นลง')) {
    return concept('แผนผังการไต่ขึ้น–ลื่นลง (ระวังวันสุดท้าย)', 'structure_slots_scene', {
      heading: 'แยกช่วงกลางวัน / กลางคืน / วันสุดท้าย',
      count: 3,
      prefix: 'ขั้น',
      note: 'ระวังวันที่ไต่ถึงขอบปากบ่อแล้วจะไม่ลื่นกลับลงมาอีก!',
    });
  }

  // 19) Family / Kinship relation puzzle
  if (has(q.question, 'ลูกสาวของ', 'ลูกชายของ', 'พี่สาว', 'น้องสาว', 'พ่อของ', 'แม่ของ', 'คุณตา', 'คุณยาย')) {
    return concept('แผนผังลำดับเครือญาติ', 'structure_slots_scene', {
      heading: 'แยกสายสัมพันธ์ตามรุ่นในครอบครัว',
      count: 3,
      prefix: 'รุ่นที่',
      note: 'วาดแผนผังความสัมพันธ์จากโจทย์ทีละคนแล้วตรวจสอบเพศและลำดับพี่น้อง',
    });
  }

  // 20) Round-trip average speed
  if (has(q.question, 'อัตราเร็ว', 'กม./ชม.', 'ปั่นกลับ', 'เดินทางไปกลับ')) {
    return concept('แผนผังอัตราเร็วเฉลี่ยไป–กลับ', 'structure_slots_scene', {
      heading: 'ระยะทางรวม ÷ เวลารวม',
      count: 3,
      prefix: 'ขั้น',
      note: 'หาเวลาขาไปและขากลับแยกกันก่อน แล้วค่อยนำระยะทางรวมหารด้วยเวลารวม = ?',
    });
  }

  // 21) Custom binary operator vs repeating symbol pattern vs symbol algebra
  const hasBinaryOp =
    has(q.question, 'ตัวดำเนินการ') ||
    /[a-zA-Z]\s*[✦★◆◎⊗⊕Δ]\s*[a-zA-Z]/.test(q.question) ||
    (has(q.question, 'ตามกฎเดียวกัน') && q.question.includes('='));
  if (hasBinaryOp) {
    return concept('แผนผังตัวดำเนินการเฉพาะจากโจทย์', 'structure_slots_scene', {
      heading: 'แทนค่า a และ b ลงในกฎเดียวกัน',
      count: 3,
      prefix: 'ขั้น',
      note: 'ขั้นที่ 1: หาความสัมพันธ์จากคู่ตัวอย่าง • ขั้นที่ 2: ตรวจยืนยันกับอีกคู่ • ขั้นที่ 3: แทนค่าเพื่อหาคำตอบ = ?',
    });
  }
  if (has(q.question, 'แบบรูปชุดสัญลักษณ์', 'ซ้ำต่อเนื่อง', 'ตำแหน่งที่') && /[▲●■★✦◆]/.test(q.question)) {
    return concept('แผนผังแบบรูปสัญลักษณ์วนซ้ำ', 'structure_slots_scene', {
      heading: 'หาความยาวรอบซ้ำ → หารเอาเศษ',
      count: 4,
      prefix: 'ลำดับ',
      note: 'นับจำนวนสัญลักษณ์ใน 1 ชุดที่ซ้ำ แล้วนำตำแหน่งที่ถามหารด้วยความยาวรอบเพื่อดูเศษ = ?',
    });
  }
  if (/[✦★◆◎●▲■]\s*[=+−×÷]/.test(q.question)) {
    return concept('แผนผังแทนค่าสมการสัญลักษณ์', 'structure_slots_scene', {
      heading: 'หาค่าสัญลักษณ์ทีละตัวแล้วแทนคืน',
      count: 3,
      prefix: 'ขั้น',
      note: 'เริ่มจากสมการที่มีสัญลักษณ์ชนิดเดียวก่อน แล้วนำค่าที่ได้ไปแทนในสมการถัดไป = ?',
    });
  }

  // 22) Letter-shift / Cipher / Coding
  if (has(q.question, 'รหัสลับ', 'เลื่อนตัวอักษร', 'เข้ารหัส', 'ถอดรหัส', 'A→', 'แทนตัวอักษร')) {
    return concept('แผนผังการเลื่อนรหัสตัวอักษร', 'structure_slots_scene', {
      heading: 'A → B → C → ... → Z (ตรวจทีละตัว)',
      count: 4,
      prefix: 'ตำแหน่ง',
      note: 'เขียนลำดับตัวอักษรหรือระยะเลื่อนของแต่ละตัวให้ตรงกัน แล้วถอดทีละตำแหน่ง = ?',
    });
  }

  // 23) Ordered row / seating / house arrangement
  if (has(q.question, 'เรียงจากซ้ายไปขวา', 'อยู่ซ้ายสุด', 'อยู่ขวาสุด', 'ติดกับ', 'ลำดับที่', 'เข้าแถว', 'ยืนเรียง')) {
    return concept('แผนผังจัดลำดับตำแหน่งซ้าย → ขวา', 'structure_slots_scene', {
      heading: 'ซ้ายสุด  [ ? ]  [ ? ]  [ ? ]  ขวาสุด',
      count: 3,
      prefix: 'ช่อง',
      note: 'วางเงื่อนไขที่ตำแหน่งแน่นอนลงช่องก่อน แล้วค่อยเติมเงื่อนไข “ติดกับ / ระหว่าง / ซ้าย–ขวา”',
    });
  }

  // 24) Truth-teller / Liar / Labeled box deduction
  if (has(q.question, 'ป้ายเขียนว่า', 'พูดจริง', 'พูดโกหก', 'พูดเท็จ', 'ความจริงเพียง', 'ทองคำ', 'จริงแค่')) {
    return concept('ตารางสมมติกรณีจริง–เท็จ (Logic Check)', 'structure_slots_scene', {
      heading: 'ทดลองสมมติทีละกรณีแล้วเช็กความขัดแย้ง',
      count: 3,
      prefix: 'กรณี',
      note: 'สมมติให้คำตอบอยู่ที่แต่ละตัวเลือก แล้วนับจำนวนข้อความที่เป็นจริงให้ตรงกับเงื่อนไขโจทย์',
    });
  }

  // 25) Two-group overlap / Venn diagram reasoning
  if (has(q.question, 'ชมรม', 'ไม่เข้าชมรม', 'ทั้งสอง', 'อย่างน้อยหนึ่ง', 'ชอบทั้ง', 'เล่นกีฬา', 'สอบผ่าน')) {
    return concept('แผนผัง 2 กลุ่มซ้อนทับ (Venn Diagram)', 'structure_slots_scene', {
      heading: 'รวม = กลุ่ม A + กลุ่ม B − ซ้อนทับ + นอกวง',
      count: 3,
      prefix: 'ส่วน',
      note: 'แยกจำนวนทั้งหมดเป็น: เฉพาะ A, ทั้ง A และ B, เฉพาะ B และไม่อยู่ในวงใดเลย = ?',
    });
  }

  // 26) General Aptitude reasoning checklist (fallback for ป.4/ป.5 logical puzzles)
  if (has(q.topic, 'เชาวน์ปัญญา', 'ตรรกะ', 'การให้เหตุผล', 'การนับ', 'การแก้ปัญหา')) {
    return concept('กรอบวิเคราะห์โจทย์เชาวน์และตรรกะ', 'structure_slots_scene', {
      heading: 'อ่านเงื่อนไข → จัดรูปข้อมูล → ตรวจคำตอบ',
      count: 3,
      prefix: 'ขั้น',
      note: 'แยกข้อมูลที่โจทย์กำหนดกับสิ่งที่ถาม ขีดเส้นใต้คำสำคัญเช่น “ไม่”, “ทั้งหมด”, “อย่างน้อย”, “เท่านั้น”',
    });
  }

  return null;
}

function enrichSocial(q: Q): EnrichedIllustration | null {
  // 1) Map Scale — shared parser with math (dynamic ask side, no invented numbers)
  const mapScale = mapScaleDiagram(q);
  if (mapScale) return mapScale;

  // 2) Topographic Contour Lines (เส้นชั้นความสูง)
  if (has(q.question, 'เส้นชั้นความสูง', 'ความลาดชัน')) {
    return concept('เส้นชั้นความสูงบนแผนที่ภูมิประเทศ', 'contour_scene', {
      note: 'สังเกตระยะห่างระหว่างเส้นชั้นความสูงฝั่งซ้าย (ชิดกัน) กับฝั่งขวา (ห่างกัน) → ลักษณะพื้นที่ = ?',
    });
  }

  // 3) Compass & Map Directions (including facing North/East questions)
  if (has(q.question, 'สัญลักษณ์ทิศเหนือ', 'เข็มทิศ', 'ทิศเหนือชี้ขึ้น', 'ทิศตะวันออกเฉียง', 'ทิศตะวันตกเฉียง', 'หันหน้าไปทางทิศ', 'หันหน้าเข้าหาดวงอาทิตย์')) {
    const asksDir = has(q.question, 'ด้านใด', 'ทิศใด', 'มือขวา', 'ด้านขวามือ', 'มือซ้าย');
    return concept('สัญลักษณ์ทิศและเข็มทิศมาตรฐาน', 'compass_scene', {
      highlightStart: 'N',
      maskDirection: asksDir ? 'all_except_N' : 'none',
      note: 'เมื่อทิศเหนือ (N) ชี้ขึ้นด้านบน ให้ระบุตำแหน่งทิศที่โจทย์ถาม = ?',
    });
  }

  // 4) Globe Grid (Equator / Latitude / Longitude / Meridian)
  // Match on topic/subtopic too: many items describe the line (pole-to-pole,
  // time zones) without naming latitude/longitude in the question text, and
  // those must still get the real globe instead of a generic text-box frame.
  const geoText = `${q.topic} ${q.subtopic} ${q.question}`;
  if (
    has(
      geoText,
      'เส้นศูนย์สูตร',
      'ละติจูด',
      'ลองจิจูด',
      'เส้นเมริเดียน',
      'เมริเดียน',
      'เมอริเดียน',
      'เส้นสมมติ',
      'ขั้วโลกเหนือ',
      'ขั้วโลกใต้',
      'เขตเวลามาตรฐาน',
      'เขตเวลา',
      'เวลามาตรฐาน',
      'เส้นแบ่งเขตวัน',
      'ทรอปิก',
      'พิกัดภูมิศาสตร์'
    )
  ) {
    return concept('เส้นโครงข่ายพิกัดภูมิศาสตร์บนลูกโลก', 'globe_grid_scene', {
      note: 'เทียบทิศของเส้นในโจทย์กับภาพ: วนรอบโลกในแนวนอน หรือเชื่อมขั้วเหนือกับขั้วใต้ แล้วจึงเลือกชื่อเส้น',
    });
  }

  // 5) Economics Supply & Demand (กฎอุปสงค์ / กฎอุปทาน)
  if (has(q.question, 'กฎอุปสงค์', 'กฎอุปทาน', 'อุปสงค์', 'อุปทาน') && has(q.question, 'ราคา', 'ปริมาณ')) {
    const priceUp = has(q.question, 'ราคาสูงขึ้น', 'ราคาสินค้าชนิดหนึ่งสูงขึ้น', 'ราคาเพิ่มขึ้น', 'แพงขึ้น');
    return concept('ความสัมพันธ์ระหว่างราคาและปริมาณสินค้า', 'econ_curve_scene', {
      priceDirection: priceUp ? 'up' : 'down',
      mode: has(q.question, 'อุปทาน') ? 'supply' : 'demand',
      note: 'สังเกตทิศทางราคา (P) ในโจทย์ แล้ววิเคราะห์การเปลี่ยนแปลงของปริมาณ (Q) = ?',
    });
  }

  // 6) Household Income / Expense / Savings Economics Bar
  if (has(q.question, 'รายได้', 'ค่าขนม') && has(q.question, 'บาท') && has(q.question, 'ใช้จ่าย', 'ซื้อ', 'ออม')) {
    const amounts = [...q.question.matchAll(/(\d[\d,]*)\s*บาท/g)].map((m) => m[1]);
    const incomeStr = amounts[0] ? `รายรับ ${amounts[0]} บาท` : 'รายรับรวมในโจทย์';
    const spentStr = amounts[1] ? `รายจ่าย ${amounts[1]} บาท` : 'รายจ่ายตามโจทย์';
    const incNum = amounts[0] ? Number(amounts[0].replace(/,/g, '')) : 0;
    const spNum = amounts[1] ? Number(amounts[1].replace(/,/g, '')) : 0;
    const ratio = incNum > 0 && spNum > 0 && spNum < incNum ? spNum / incNum : 0.62;
    return concept('แผนภาพวางแผนรายรับ–รายจ่ายและเงินออม', 'budget_scene', {
      totalLabel: incomeStr,
      spentLabel: spentStr,
      remainLabel: 'ส่วนที่โจทย์ถาม = ?',
      spentRatio: ratio,
      note: 'แยกส่วนรายรับ รายจ่ายจำเป็น และเงินออมตามเงื่อนไขโจทย์ก่อนคำนวณ',
    });
  }

  // 7) 3 Branches of Sovereignty (Civic / Government)
  if (has(q.question, 'อำนาจอธิปไตย', 'นิติบัญญัติ', 'ฝ่ายบริหาร', 'ฝ่ายตุลาการ')) {
    const asksBranch = has(q.question, 'ฝ่ายใด', 'องค์กรใด', 'อำนาจใด');
    return concept('โครงสร้างอำนาจอธิปไตย 3 ฝ่าย', 'gov_branches_scene', {
      maskNames: asksBranch,
      note: 'เทียบหน้าที่หลักของทั้ง 3 ฝ่ายให้ตรงกับเงื่อนไขโจทย์ = ?',
    });
  }

  // 8) Thailand 4 Geographic Regions & Seas
  if (has(q.question, 'ภาคเหนือ', 'ภาคตะวันออกเฉียงเหนือ', 'ภาคอีสาน', 'ภาคกลาง', 'ภาคใต้', 'แม่น้ำเจ้าพระยา', 'อ่าวไทย', 'อันดามัน')) {
    const asksRegion = has(q.question, 'ภาคใด', 'ทะเลใด', 'จังหวัดใด');
    return concept('แผนผังภูมิภาคและชายฝั่งของประเทศไทย', 'thai_region_map', {
      maskRegions: asksRegion,
      note: 'เชื่อมโยงภูมิภาค ลักษณะภูมิประเทศ แม่น้ำ และทะเลให้ตรงโจทย์ = ?',
    });
  }

  // 9) Thai Historical Era Timeline (Sukhothai -> Ayutthaya -> Thonburi -> Rattanakosin)
  if (
    has(q.question, 'สุโขทัย', 'อยุธยา', 'ธนบุรี', 'รัตนโกสินทร์', 'ราชธานี') &&
    !has(q.question, 'บุญบั้งไฟ', 'แห่เทียนพรรษา', 'ประเพณี', 'วัฒนธรรมสำคัญของภูมิภาคใด')
  ) {
    const asksEra = has(q.question, 'สมัยใด', 'ยุคใด', 'ราชธานีใด', 'อาณาจักรใด');
    return concept('เส้นเวลาประวัติศาสตร์ไทย 4 สมัย', 'thai_era_timeline', {
      maskEras: asksEra,
      focusLabel: 'วิเคราะห์เหตุการณ์หรือพัฒนาการตามโจทย์ = ?',
      note: 'เรียงลำดับเหตุการณ์สำคัญตามเส้นเวลาประวัติศาสตร์ไทย',
    });
  }
  if (has(q.question, 'บุญบั้งไฟ', 'แห่เทียนพรรษา', 'ลากพระ', 'ชักพระ', 'ยี่เป็ง', 'ผีตาโขน')) {
    return concept('แผนผังภูมิภาคและประเพณีท้องถิ่นไทย', 'thai_region_map', {
      maskRegions: has(q.question, 'ภาคใด', 'ภูมิภาคใด'),
      note: 'เชื่อมโยงประเพณีท้องถิ่นกับภูมิภาคและวิถีชีวิตในโจทย์ = ?',
    });
  }

  // 10) ASEAN Mainland vs Archipelago Map
  if (has(q.question, 'อาเซียน', 'เอเชียตะวันออกเฉียงใต้', 'ไม่มีทางออกสู่ทะเล', 'Landlocked', 'ประเทศหมู่เกาะ', 'Archipelago')) {
    const asksCountry = has(q.question, 'ประเทศใด', 'ประเทศคู่ใด', 'ข้อใด');
    return concept('แผนผังภูมิภาคเอเชียตะวันออกเฉียงใต้ (อาเซียน)', 'asean_map_scene', {
      maskNames: asksCountry,
      note: 'เปรียบเทียบลักษณะภูมิประเทศภาคพื้นทวีปกับภาคพื้นสมุทร/หมู่เกาะ = ?',
    });
  }

  // 11) Economics: Sufficiency Economy 3 Rings, 4 Factors of Production, Goods vs Services
  if (has(q.question, 'เศรษฐกิจพอเพียง', '3 ห่วง', '2 เงื่อนไข')) {
    const asksParts = has(q.question, 'คือข้อใด', 'ได้แก่', 'ประกอบด้วยข้อใด', 'ห่วงใด', 'เงื่อนไขใด');
    return concept('หลักปรัชญาของเศรษฐกิจพอเพียง (3 ห่วง 2 เงื่อนไข)', 'economics_factors_scene', {
      mode: 'sufficiency',
      maskLabels: asksParts,
      note: 'พิจารณาองค์ประกอบ 3 ห่วง และฐาน 2 เงื่อนไขให้ตรงกับโจทย์ = ?',
    });
  }
  if (has(q.question, 'ปัจจัยการผลิต')) {
    const asksFactors = has(q.question, 'ได้แก่', 'คือข้อใด', 'ข้อใด', 'ประการใด');
    return concept('ปัจจัยการผลิตสินค้าและบริการทางเศรษฐศาสตร์', 'economics_factors_scene', {
      mode: 'factors',
      maskLabels: asksFactors,
      note: 'ทบทวนปัจจัยการผลิตหลักทั้ง 4 ประการและผลตอบแทนของแต่ละปัจจัย = ?',
    });
  }
  if (has(q.question, '"บริการ"', '"สินค้า"', 'สินค้าและบริการ') && has(q.question, 'จับต้องไม่ได้', 'จับต้องได้', 'จัดเป็น')) {
    return concept('การจำแนกสินค้า (Goods) และบริการ (Services)', 'economics_factors_scene', {
      mode: 'goods_services',
      maskLabels: false,
      note: 'สังเกตความแตกต่างระหว่างสิ่งของจับต้องได้กับกิจกรรมที่ให้ความสะดวกสบาย = ?',
    });
  }

  // 12) Broader Thailand region/monsoon triggers
  if (has(q.question, 'ที่ราบสูงโคราช', 'ลมมรสุม', 'บุญบั้งไฟ', 'ภูมิภาคใดของประเทศไทย')) {
    return concept('แผนผังภูมิภาคและชายฝั่งของประเทศไทย', 'thai_region_map', {
      maskRegions: true,
      note: 'เชื่อมโยงภูมิประเทศ ภูมิอากาศ และวัฒนธรรมประจำภูมิภาคให้ตรงโจทย์ = ?',
    });
  }

  // 13) Explicit Buddhist / Christian Era year timeline pin
  const yearM = q.question.match(/(พ\.ศ\.|ค\.ศ\.)\s*(\d{3,4})/);
  if (yearM) {
    return concept(`เส้นเวลาประวัติศาสตร์ (${yearM[1]} ${yearM[2]})`, 'thai_era_timeline', {
      maskEras: true,
      focusLabel: `เหตุการณ์สำคัญเมื่อ ${yearM[1]} ${yearM[2]} = ?`,
      note: 'เทียบปีศักราชกับลำดับเหตุการณ์และยุคสมัยทางประวัติศาสตร์',
    });
  }

  // 14) Buddhist Dharma Pillars count diagram (strictly masked '?' boxes — zero answer leak)
  const dharmaDefs: Array<[RegExp, string, number]> = [
    [/อริยสัจ\s*4/, 'อริยสัจ 4', 4],
    [/อิทธิบาท\s*4/, 'อิทธิบาท 4', 4],
    [/พรหมวิหาร\s*4/, 'พรหมวิหาร 4', 4],
    [/สังคหวัตถุ\s*4/, 'สังคหวัตถุ 4', 4],
    [/ไตรสิกขา/, 'ไตรสิกขา', 3],
    [/โอวาท\s*3/, 'โอวาท 3', 3],
    [/ศีล\s*5|เบญจศีล/, 'เบญจศีล (ศีล 5)', 5],
    [/เบญจธรรม/, 'เบญจธรรม', 5],
    [/มรรค(?:\s*มีองค์)?\s*8/, 'มรรคมีองค์ 8', 8],
  ];
  for (const [re, principle, count] of dharmaDefs) {
    if (re.test(q.question)) {
      return concept(`โครงสร้างหลักธรรม: ${principle}`, 'dharma_pillars_scene', {
        principle,
        count,
        note: 'ทบทวนองค์ประกอบของหลักธรรมให้ครบทุกข้อตรงตามโจทย์',
      });
    }
  }

  // 15) Social Structure Slot Cards (strictly masked '?' boxes — zero answer leak)
  if (has(q.question, 'ปัจจัย 4', 'ปัจจัยพื้นฐานที่จำเป็นต่อการดำรงชีวิต')) {
    return concept('โครงสร้างปัจจัยพื้นฐานในการดำรงชีวิต (ปัจจัย 4)', 'structure_slots_scene', {
      heading: 'ปัจจัย 4 (4 ประการ)',
      count: 4,
      prefix: 'ปัจจัย',
      note: 'ทบทวนสิ่งจำเป็นพื้นฐาน 4 อย่างต่อการดำรงชีวิตของมนุษย์',
    });
  }
  if (has(q.question, 'สิทธิพื้นฐาน 4 ประการ', 'สิทธิเด็ก', 'ละเมิดสิทธิเด็ก')) {
    return concept('โครงสร้างสิทธิพื้นฐานของเด็ก', 'structure_slots_scene', {
      heading: 'สิทธิพื้นฐานของเด็ก (4 ด้าน)',
      count: 4,
      prefix: 'ด้านที่',
      note: 'เทียบสถานการณ์ในโจทย์กับสิทธิพื้นฐานของเด็กทั้ง 4 ด้าน',
    });
  }
  if (has(q.question, 'องค์ประกอบใดบนแผนที่', 'องค์ประกอบของแผนที่', 'แผนที่กายภาพ', 'สัญลักษณ์บนแผนที่')) {
    return concept('องค์ประกอบและการอ่านแผนที่เบื้องต้น', 'structure_slots_scene', {
      heading: 'องค์ประกอบสำคัญของแผนที่',
      count: 4,
      prefix: 'ส่วนที่',
      note: 'พิจารณาชื่อแผนที่ ทิศ มาตราส่วน และคำอธิบายสัญลักษณ์/สี',
    });
  }
  if (has(q.question, 'สหกรณ์')) {
    return concept('การจัดประเภทและหลักการของสหกรณ์', 'structure_slots_scene', {
      heading: 'หลักการสำคัญของสหกรณ์',
      count: 3,
      prefix: 'ประเด็น',
      note: 'วิเคราะห์วัตถุประสงค์และกิจกรรมหลักของสหกรณ์ที่โจทย์กล่าวถึง',
    });
  }

  // 10) Comparison frame (e.g. แผนที่ vs รูปถ่ายทางอากาศ)
  if (has(q.question, 'ความแตกต่างระหว่าง', 'เปรียบเทียบ', 'ต่างจาก')) {
    return concept('กรอบเปรียบเทียบประเด็นสำคัญ', 'structure_slots_scene', {
      heading: 'เปรียบเทียบ 2 แนวคิดจากโจทย์',
      count: 2,
      prefix: 'ฝั่งที่',
      note: 'เทียบลักษณะเด่น จุดต่าง และประโยชน์ของทั้งสองฝั่งก่อนตัดสินใจ',
    });
  }

  // 11) Civic / Democracy / Election / Local community frame
  if (has(q.question, 'เลือกตั้ง', 'ประชาธิปไตย', 'พลเมืองดี', 'พัฒนาท้องถิ่น', 'รัฐธรรมนูญ', 'สิทธิเสรีภาพ', 'กฎหมาย', 'ชุมชน')) {
    return concept('กรอบวิเคราะห์หน้าที่พลเมืองและประชาธิปไตย', 'structure_slots_scene', {
      heading: 'หลักปฏิบัติตามวิถีประชาธิปไตย',
      count: 3,
      prefix: 'หลัก',
      note: 'พิจารณาหลักการมีส่วนร่วม สิทธิ หน้าที่ และผลต่อส่วนรวมตามสถานการณ์ในโจทย์',
    });
  }

  // 12) Economics: Consumer / Banking / Tax / Supply-Demand frame
  if (has(q.question, 'ผู้บริโภค', 'ธนาคาร', 'ภาษี', 'ออมเงิน', 'อุปสงค์', 'อุปทาน', 'สินค้าและบริการ', 'เศรษฐกิจ', 'รายได้', 'รายจ่าย')) {
    return concept('กรอบหลักเศรษฐศาสตร์ในชีวิตประจำวัน', 'structure_slots_scene', {
      heading: 'เชื่อมโยงบทบาททางเศรษฐศาสตร์',
      count: 3,
      prefix: 'ประเด็น',
      note: 'พิจารณาความคุ้มค่า ความจำเป็น หน้าที่ และผลกระทบทางเศรษฐกิจตามโจทย์',
    });
  }

  // 13) Thai History / Civilization / Religion / ASEAN concept slots
  if (has(q.question, 'ศาสนา', 'พระพุทธ', 'วัฒนธรรม', 'ประเพณี', 'อาเซียน', 'อารยธรรม', 'ศิลาจารึก', 'กษัตริย์', 'สมัย', 'รัชกาล', 'ประวัติศาสตร์')) {
    return concept('กรอบเชื่อมโยงความรู้สังคมศึกษา', 'structure_slots_scene', {
      heading: 'ลำดับเหตุการณ์และสาระสำคัญ',
      count: 3,
      prefix: 'ประเด็น',
      note: 'เชื่อมโยง “ใคร / สมัยใด / เกิดผลสำคัญอย่างไร” ตามคำถามในโจทย์',
    });
  }

  // 14) Leadership / Group teamwork civic card
  if (has(q.question, 'ผู้นำกลุ่ม', 'ทำงานกลุ่ม', 'โครงงาน', 'จิตอาสา', 'ส่วนรวม')) {
    return concept('กรอบคุณลักษณะการทำงานร่วมกัน', 'structure_slots_scene', {
      heading: 'ทักษะการทำงานเป็นทีมและจิตสาธารณะ',
      count: 3,
      prefix: 'ด้านที่',
      note: 'พิจารณาความยุติธรรม การรับฟัง และความรับผิดชอบต่อกลุ่มในสถานการณ์โจทย์',
    });
  }

  // 15) Thai Regions / Mountains / Settlement geography card
  if (has(q.question, 'ภูมิประเทศ', 'ตั้งถิ่นฐาน', 'ทิวเขา', 'แม่น้ำ', 'ภาคตะวันตก', 'ภาคเหนือ', 'ภาคกลาง', 'ภาคใต้', 'ภาคอีสาน')) {
    return concept('กรอบความเชื่อมโยงภูมิศาสตร์ไทย', 'structure_slots_scene', {
      heading: 'ภูมิประเทศ → อาชีพ / ลักษณะเด่น',
      count: 3,
      prefix: 'ประเด็น',
      note: 'เชื่อมโยงลักษณะภูมิประเทศ พรมแดน และวิถีชีวิตของภูมิภาคที่โจทย์ถาม',
    });
  }

  // 16) Consumer product certification labels (อย., มอก.)
  if (has(q.question, 'อย.', 'มอก.', 'บรรจุภัณฑ์', 'ฉลาก', 'รับรองความปลอดภัย')) {
    return concept('กรอบอ่านเครื่องหมายรับรองมาตรฐานสินค้า', 'structure_slots_scene', {
      heading: 'แยกประเภทสินค้าตามหน่วยงานรับรอง',
      count: 2,
      prefix: 'เครื่องหมาย',
      note: 'สังเกตว่าสินค้าในโจทย์เป็นกลุ่มอาหาร/ยา หรือกลุ่มสินค้าอุตสาหกรรมทั่วไป',
    });
  }

  // 17) Buddhism / Important days / Moral principles
  if (has(q.question, 'จาตุรงคสันนิบาต', 'วันสำคัญ', 'หลักธรรม', 'ศีล', 'สังคหวัตถุ', 'พรหมวิหาร', 'อริยสัจ', 'โอวาทปาติโมกข์')) {
    return concept('กรอบทบทวนหลักธรรมและวันสำคัญทางศาสนา', 'structure_slots_scene', {
      heading: 'เหตุการณ์สำคัญ & หลักคำสอน',
      count: 3,
      prefix: 'ประเด็น',
      note: 'เชื่อมโยงวันขึ้น/แรม เดือนสำคัญ และเหตุการณ์หลักในประวัติพระพุทธศาสนา',
    });
  }

  // 18) Natural resources / Environment / Disasters
  if (has(q.question, 'ทรัพยากร', 'ภัยพิบัติ', 'สิ่งแวดล้อม', 'พลังงาน', 'น้ำท่วม', 'แผ่นดินไหว', 'โลกร้อน', 'มลพิษ')) {
    return concept('กรอบจำแนกทรัพยากรธรรมชาติและสิ่งแวดล้อม', 'structure_slots_scene', {
      heading: 'ใช้แล้วไม่หมด • ทดแทนได้ • ใช้แล้วหมดไป',
      count: 3,
      prefix: 'ประเภท',
      note: 'แยกประเภททรัพยากรหรือสาเหตุ–ผลกระทบของปัญหาสิ่งแวดล้อมก่อนเลือกคำตอบ',
    });
  }

  // 19) Thai governance / Flag / Constitution / Rights & Duties
  if (has(q.question, 'องค์กรปกครองส่วนท้องถิ่น', 'ธงชาติ', 'ธงไตรรงค์', 'รัฐธรรมนูญ', 'ประชาธิปไตย', 'สิทธิ', 'หน้าที่', 'กฎหมาย', 'เลือกตั้ง', 'อบต.', 'เทศบาล', 'กทม.')) {
    return concept('กรอบทบทวนหน้าที่พลเมืองและสถาบันหลัก', 'structure_slots_scene', {
      heading: 'โครงสร้างการปกครอง & บทบาทพลเมือง',
      count: 3,
      prefix: 'องค์ประกอบ',
      note: 'ตรวจสอบหน้าที่ของหน่วยงาน ระดับการปกครอง และความหมายของสัญลักษณ์ตามโจทย์',
    });
  }

  // 20) Climate zones / world time still belong on the real globe, never on
  // a generic text-box frame.
  if (has(q.question, 'เขตภูมิอากาศ', 'เวลาของโลก')) {
    return concept('เส้นโครงข่ายพิกัดภูมิศาสตร์บนลูกโลก', 'globe_grid_scene', {
      note: 'เทียบทิศของเส้นในโจทย์กับภาพ: วนรอบโลกในแนวนอน หรือเชื่อมขั้วเหนือกับขั้วใต้ แล้วจึงเลือกชื่อเส้น',
    });
  }
  if (has(q.question, 'สัญลักษณ์', 'แผนที่ท่องเที่ยว', 'แผนที่นำทาง', 'แอปพลิเคชันแผนที่')) {
    return concept('องค์ประกอบและการอ่านแผนที่เบื้องต้น', 'structure_slots_scene', {
      heading: 'ทิศทาง • คำอธิบายสัญลักษณ์ • มาตราส่วน',
      count: 3,
      prefix: 'องค์ประกอบ',
      note: 'ตรวจสอบความหมายสัญลักษณ์ ทิศทาง และเส้นทางบนแผนที่ให้ตรงกับสิ่งที่โจทย์ถาม',
    });
  }

  // 21) Economics: opportunity cost / supply-demand / sufficiency economy / trade
  if (has(q.topic, 'เศรษฐศาสตร์') || has(q.question, 'ค่าเสียโอกาส', 'ทางเลือก', 'อุปสงค์', 'อุปทาน', 'เงินออม', 'รายรับ', 'รายจ่าย', 'เศรษฐกิจพอเพียง', 'สหกรณ์', 'ธนาคาร', 'ภาษี')) {
    return concept('กรอบวิเคราะห์แนวคิดเศรษฐศาสตร์เบื้องต้น', 'structure_slots_scene', {
      heading: 'ทางเลือก → ประโยชน์ → สิ่งที่ต้องสละ',
      count: 3,
      prefix: 'ขั้น',
      note: 'พิจารณาทรัพยากรที่มีจำกัด เทียบต้นทุน–ผลประโยชน์ และแยกความต้องการกับความจำเป็น',
    });
  }

  // 22) Social Studies topic-level review frame (geography/civics/history/religion)
  if (has(q.topic, 'ภูมิศาสตร์', 'หน้าที่พลเมือง', 'ประวัติศาสตร์', 'ศาสนา')) {
    return concept('กรอบวิเคราะห์บริบทสังคมศึกษา', 'structure_slots_scene', {
      heading: 'ข้อเท็จจริงสำคัญ • สาเหตุ • ผลที่ตามมา',
      count: 3,
      prefix: 'ด้าน',
      note: 'เชื่อมโยงสถานที่ ช่วงเวลา บุคคล หรือหลักสำคัญกับคำถามที่โจทย์กำหนด',
    });
  }

  return null;
}

function enrichEnglish(q: Q): EnrichedIllustration | null {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;

  // 1) Two-speaker English Dialogue Speech-Bubble SVG
  const dialogueMatches = [
    ...q.question.matchAll(/(?:^|\n|\s)([A-Z][a-zA-Z0-9]{0,14})\s*:\s*[“"]([^”"\n]{2,150})[”"]/g),
  ];
  if (dialogueMatches.length >= 2) {
    const turns = dialogueMatches.slice(0, 3).map((m) => ({
      speaker: m[1].trim(),
      text: clip(m[2].trim(), 74),
    }));
    return {
      type: 'english_scene',
      data: {
        mode: 'dialogue',
        title: /dialogue|conversation/i.test(t) ? 'Everyday Dialogue' : 'Short Conversation',
        turns,
        caption: 'บทสนทนาภาษาอังกฤษจากโจทย์ (แตะเพื่อขยาย)',
      },
    };
  }

  // 2) Visual Sign / Notice / Schedule / Poster / Weather Board
  const isVisualNotice =
    /(sign|notice|poster|weather forecast|schedule|timetable|book fair|club notice|trip notice|medicine label|library is open|menu|ticket)/i.test(
      t
    );
  if (isVisualNotice) {
    const lines = extractQuotedNoticeLines(q.question);
    if (lines.length > 0) {
      const title = /weather/i.test(t)
        ? 'Weather Forecast Board'
        : /sign|quiet|danger|warning/i.test(t)
          ? 'Public Sign / Notice'
          : /trip|schedule|timetable|fair|club|library/i.test(t)
            ? 'School Notice & Schedule'
            : 'Information Notice';

      return {
        type: 'english_scene',
        data: {
          title,
          lines,
          footer: 'Read the visual notice carefully before choosing your answer',
          caption: 'ป้ายประกาศ / ตารางข้อมูลจากโจทย์ (แตะเพื่อขยาย)',
        },
      };
    }
  }

  // 2b) English Reading Passage / Email / Letter / Message / Postcard / Excerpt Card
  const isReadingCard =
    /(?:read (?:the )?(?:passage|email|letter|message|note|story|text|article|excerpt|ad|announcement|review|paragraph|postcard)|^\s*(?:email|message|postcard|letter|announcement|notice)\s*:)/i.test(
      q.question
    );
  if (isReadingCard) {
    const lines = extractQuotedNoticeLines(q.question);
    if (lines.length > 0) {
      const title = /email/i.test(q.question)
        ? 'Email Excerpt'
        : /postcard/i.test(q.question)
          ? 'Postcard'
          : /letter/i.test(q.question)
            ? 'Short Letter'
            : /message|note/i.test(q.question)
              ? 'Short Message / Note'
              : /announcement|ad\b/i.test(q.question)
                ? 'Announcement'
                : /review/i.test(q.question)
                  ? 'Book / Product Review'
                  : 'Reading Passage';
      return {
        type: 'english_scene',
        data: {
          title,
          lines: lines.slice(0, 5),
          footer: 'Read carefully and find the key evidence in the text',
          caption: 'กรอบบทอ่านภาษาอังกฤษจากโจทย์ (แตะเพื่อขยาย)',
        },
      };
    }
  }

  // 2b1) English Cafe/Food Menu Price Table ("Cafe Menu: Cheese Sandwich 45 baht, ...")
  if (/menu\s*:/i.test(q.question) && /\d+\s*baht/i.test(q.question)) {
    const afterColon = q.question.slice(q.question.indexOf(':') + 1).split('.')[0] || '';
    const menuItems = [...afterColon.matchAll(/([A-Za-z][A-Za-z\s]{1,28}?)\s+(\d+(?:\.\d+)?)\s*baht/gi)];
    if (menuItems.length >= 2) {
      return {
        type: 'chart_table',
        data: {
          title: 'Menu & Prices',
          headers: ['Item', 'Price (THB)'],
          rows: menuItems.slice(0, 6).map((m) => [m[1].trim().replace(/^,\s*/, ''), `${m[2]} baht`]),
          caption: 'ตารางรายการและราคาจากโจทย์ (ไม่เฉลยคำตอบ)',
        },
      };
    }
  }

  // 2b1b) English Bus/Train/Flight Schedule Card ("School Shuttle Bus Schedule: ...")
  if (/(?:bus|train|flight|shuttle)\s+schedule\s*:/i.test(q.question)) {
    const schedMatch = q.question.match(/schedule\s*:\s*([^?]+?)(?:\.\s*(?:If|When|What|Which|How)\b|$)/i);
    if (schedMatch) {
      const parts = schedMatch[1]
        .split(/\.\s+/)
        .map((s) => clip(s.trim(), 90))
        .filter((s) => s.length >= 8)
        .slice(0, 4);
      if (parts.length > 0) {
        return {
          type: 'english_scene',
          data: {
            title: 'Transit Schedule Board',
            lines: parts,
            footer: 'Compare departure and arrival times carefully',
            caption: 'ตารางเวลาการเดินทางจากโจทย์ (แตะเพื่อขยาย)',
          },
        };
      }
    }
  }

  // 2b2) English Survey / Count Table ("Survey of ... : Robotics = 32 students, Art = 24 students, ...")
  if (/survey/i.test(q.question) && q.question.includes('=')) {
    const pairs = [...q.question.matchAll(/([A-Za-z][A-Za-z\s]{1,22}?)\s*=\s*(\d+(?:\.\d+)?)\s*(students?|people|votes?|books?|items?|%)?/gi)];
    if (pairs.length >= 2) {
      return {
        type: 'chart_table',
        data: {
          title: 'Survey Data Summary',
          headers: ['Category', 'Count'],
          rows: pairs.slice(0, 6).map((m) => [m[1].trim(), `${m[2]}${m[3] ? ` ${m[3]}` : ''}`]),
          caption: 'สรุปข้อมูลจากแบบสำรวจในโจทย์ (ไม่เฉลยคำตอบ)',
        },
      };
    }
  }

  // 2c) English Error Identification 2x2 segmented sentence diagram — "(A) ... / (B) ..." or "[A] ... [B] ..."
  const errMatch = q.question.match(
    /\(A\)\s*([^/\n]+?)\s*\/\s*\(B\)\s*([^/\n]+?)\s*\/\s*\(C\)\s*([^/\n]+?)\s*\/\s*\(D\)\s*([^"\n]+)/
  );
  if (errMatch) {
    return {
      type: 'english_scene',
      data: {
        mode: 'error_id_segments',
        title: 'Error Identification Clauses',
        segments: [
          { label: 'A', text: clip(errMatch[1].trim(), 48) },
          { label: 'B', text: clip(errMatch[2].trim(), 48) },
          { label: 'C', text: clip(errMatch[3].trim(), 48) },
          { label: 'D', text: clip(errMatch[4].trim().replace(/[".]+$/, ''), 48) },
        ],
        caption: 'แยกส่วนประโยค (A)–(D) เพื่อตรวจหาข้อผิดพลาดทางไวยากรณ์',
      },
    };
  }
  const bracketErr = q.question.match(
    /\[A\]\s*([^\[\n]+?)\s*\[B\]\s*([^\[\n]+?)\s*\[C\]\s*([^\[\n]+?)\s*\[D\]\s*([^"”\n]+)/
  );
  if (bracketErr) {
    return {
      type: 'english_scene',
      data: {
        mode: 'error_id_segments',
        title: 'Error Identification Clauses',
        segments: [
          { label: 'A', text: clip(bracketErr[1].trim().replace(/[,.\s]+$/, ''), 48) },
          { label: 'B', text: clip(bracketErr[2].trim().replace(/[,.\s]+$/, ''), 48) },
          { label: 'C', text: clip(bracketErr[3].trim().replace(/[,.\s]+$/, ''), 48) },
          { label: 'D', text: clip(bracketErr[4].trim().replace(/["”.]+$/, ''), 48) },
        ],
        caption: 'แยกส่วนประโยค [A]–[D] เพื่อตรวจหาข้อผิดพลาดทางไวยากรณ์',
      },
    };
  }

  // 2d) English Vocabulary-in-Context target word card (zero synonym/meaning leak)
  if (/closest in meaning|opposite in meaning|opposite meaning|synonym|antonym|meaning of the word/i.test(q.question)) {
    const wordM = q.question.match(/[“"]([A-Za-z][A-Za-z\-]{2,26})[”"]/);
    if (wordM) {
      const sentencePart = q.question.split(/\.\s+(?:The word|Which word)/i)[0] || q.question;
      return {
        type: 'english_scene',
        data: {
          mode: 'vocab_context',
          title: 'Vocabulary in Context',
          word: wordM[1].trim(),
          sentence: clip(sentencePart.trim(), 150),
          caption: 'บริบทประโยคและคำศัพท์เป้าหมายจากโจทย์',
        },
      };
    }
  }

  // 2e) There is/are/was/were frame — first noun after the blank + place.
  // Built only from the printed sentence and the option pattern (never the
  // correct index), so the frame points at what to count without naming
  // the answer form.
  const thereBePattern =
    /there\s+(is|are|was|were)\b/i.test(t) ||
    (Array.isArray(q.choices) &&
      q.choices.some((c) => /^\s*there\s+(is|are|was|were)\b/i.test(c)));
  if (thereBePattern && /_{2,}/.test(q.question)) {
    const afterBlank = q.question.split(/_{2,}/).slice(1).join(' ').trim();
    const placeMatch = afterBlank.match(
      /^(.+?)\s+(in|on|at|under|behind|near|beside|above|below)\s+(.+?)[.?"”]*$/i
    );
    const nounPhraseRaw = (placeMatch ? placeMatch[1] : afterBlank.replace(/[.?"”]+$/, ''))
      .split(/\s+and\s+/i)[0]
      .split(/\s+\w+ing\b/i)[0]
      .trim();
    const placePhrase = placeMatch
        ? `${placeMatch[2]} ${placeMatch[3].trim().replace(/\s+(yesterday|today|tomorrow|now)$/i, '')}`
        : '';
    if (nounPhraseRaw.length >= 2 && nounPhraseRaw.length <= 60) {
      const lowerNoun = nounPhraseRaw.toLowerCase();
      const plural =
        /^(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|many|several)\b/.test(
          lowerNoun
        ) ||
        /^[2-9]\d*\b/.test(lowerNoun) ||
        (/\b[a-z]+s$/.test(lowerNoun) && !/\b(ss|us|is)$/.test(lowerNoun));
      const singular = /^(a|an|one)\b/.test(lowerNoun) && !/^a lot of\b/.test(lowerNoun);
      return {
        type: 'english_scene',
        data: {
          mode: 'there_be_frame',
          title: 'Count the First Noun',
          nounPhrase: clip(nounPhraseRaw, 42),
          countLabel: plural
            ? 'มากกว่าหนึ่ง · plural'
            : singular
              ? 'หนึ่งเดียว · singular'
              : 'นับจำนวนของคำนามตัวนี้',
          plural,
          placePhrase: clip(placePhrase, 42),
          caption: 'กรอบไวยากรณ์ชี้คำนามตัวแรกหลังช่องว่างและสถานที่ (ไม่เฉลยคำตอบ)',
        },
      };
    }
  }

  // 2f) Comparative / superlative bars — scope of comparison, no answer name.
  // Detected from topic, stem scope cues, or the option pattern (never the
  // correct index). Bars are generic so no bar is labelled as the answer.
  const comparisonPattern =
    /(comparative|superlative|ขั้นกว่า|ขั้นสุด)/i.test(t) ||
    (/\bthan\b/i.test(q.question) && /_{2,}/.test(q.question)) ||
    (/\b(in the world|on earth|of all)\b/i.test(q.question) && /_{2,}/.test(q.question)) ||
    (Array.isArray(q.choices) &&
      q.choices.some((c) => /\b(the\s+\w+est|the\s+most\s+\w+|more\s+\w+\s+than|\w+er\s+than)\b/i.test(c)));
  if (comparisonPattern && /_{2,}/.test(q.question)) {
    const wholeGroup = /\b(in the world|on earth|of all|in the class|in our school|in thailand)\b/i.test(
      q.question
    );
    const twoWay = /\bthan\b/i.test(q.question);
    const subjectMatch = q.question.match(/^(.{2,42}?)\s+(?:is|are|was|were)\s+_{2,}/i);
    return {
      type: 'english_scene',
      data: {
        mode: 'comparison_bars',
        title: 'Comparing: Two or the Whole Group?',
        subjectLabel: subjectMatch ? clip(subjectMatch[1].trim(), 42) : '',
        scopeLabel: wholeGroup
          ? 'เทียบกับทั้งหมดในกลุ่ม'
          : twoWay
            ? 'เทียบกันสองสิ่ง'
            : 'ดูขอบเขตกลุ่มที่เทียบ',
        scopeKind: wholeGroup ? 'group' : twoWay ? 'pair' : 'check',
        caption: 'แท่งเปรียบเทียบขอบเขตการเทียบ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 3) English Time-Cue Timeline SVG for blank grammar sentences (zero tense-name / verb leak)
  if (/_{2,}/.test(q.question) && !/(?:^|\n|\s)[A-Z][a-zA-Z0-9]{0,14}\s*:\s*[“"]/.test(q.question)) {
    const cueMatch = q.question.match(
      /\b(right now|at the moment|yesterday|last\s+(?:week|weekend|month|year|night|sunday|monday|summer)|two\s+days\s+ago|\d+\s+(?:days?|weeks?|months?|years?)\s+ago|tomorrow|next\s+(?:week|weekend|month|year|monday|summer)|every\s+(?:day|morning|week|sunday|weekend|year)|usually|always|often|sometimes|by the time|since\s+(?:\d{4}|last|yesterday|monday)|for\s+\d+\s+(?:years?|months?|weeks?|days?|hours?))\b/i
    );
    if (cueMatch) {
      const rawCue = cueMatch[1].trim();
      const lower = rawCue.toLowerCase();
      const zone =
        /^(right now|at the moment)/.test(lower)
          ? 'now'
          : /^(yesterday|last |two days ago|\d+ .+ ago)/.test(lower)
            ? 'past'
            : /^(tomorrow|next )/.test(lower)
              ? 'future'
              : /^(since |for )/.test(lower)
                ? 'upto_now'
                : 'routine';
      return {
        type: 'english_scene',
        data: {
          mode: 'tense_timeline',
          title: 'Time Reference Timeline',
          zone,
          cue: rawCue,
          note: 'สังเกตคำบอกเวลาในโจทย์ก่อนเลือกรูปกริยา',
          caption: 'เส้นเวลาประกอบคำบอกเวลาในประโยค (ไม่เฉลยคำตอบ)',
        },
      };
    }
  }

  // 3b) English Quoted Sentence Blank Card (e.g. Complete the sentence: "The hike ..., ______ ...")
  const quotedBlankM = q.question.match(
    /(?:complete the sentence|choose the (?:right|correct|best) (?:conjunction|word|answer|verb|preposition))\s*:\s*[“"]([^”"\n]{10,180}_{2,}[^”"\n]{0,180})[”"]/i
  );
  if (quotedBlankM) {
    return {
      type: 'english_scene',
      data: {
        title: /conjunction/i.test(q.question) ? 'Sentence Connector Focus' : 'Sentence Completion Frame',
        lines: [clip(quotedBlankM[1].trim(), 160)],
        footer: 'Look at the context before and after the blank (____)',
        caption: 'กรอบประโยคภาษาอังกฤษจากโจทย์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 3c) General English Fill-in-the-Blank Sentence Card (conditionals, vocab defs, grammar cloze)
  if (/_{2,}/.test(q.question) && q.question.trim().length >= 18) {
    const cleanStem = q.question
      .replace(/^complete the sentence\s*:\s*/i, '')
      .replace(/^choose the (?:best|correct) answer\s*:\s*/i, '')
      .trim();
    return {
      type: 'english_scene',
      data: {
        title: /\b(if|unless)\b/i.test(cleanStem)
          ? 'Conditional Sentence Pattern'
          : /\b(called|means|opposite|synonym|antonym)\b/i.test(cleanStem)
            ? 'Vocabulary Clue Card'
            : 'Fill-in-the-Blank Focus',
        lines: [clip(cleanStem, 175)],
        footer: /\b(if|unless)\b/i.test(cleanStem)
          ? 'Match the verb form in the condition clause and the result clause'
          : 'Check grammar clues and meaning around the blank (____)',
        caption: 'กรอบประโยคภาษาอังกฤษจากโจทย์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 3d) Grammar Rule Focus Card (error ID / S-V agreement / sentence check)
  if (/(?:grammatically\s+correct|subject-verb\s+agreement|which sentence is|error|incorrect|plural form|comparative|superlative)/i.test(t)) {
    return {
      type: 'english_scene',
      data: {
        title: 'Grammar Checklist',
        lines: [
          '1. Subject – Verb agreement (singular / plural)',
          '2. Tense & time expression consistency',
          '3. Articles, prepositions & word form',
        ],
        footer: 'Scan each choice carefully against the rule asked in the stem',
        caption: 'เช็กลิสต์หลักไวยากรณ์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 3e) Reading passage / Idiom / Survey / Culture focus card
  const engPassageM = q.question.match(
    /(?:read(?: the passage)?|survey[^:]*|idiom[^?]*\?)\s*:\s*[“"]?([^”"]{25,480})/i
  );
  if (engPassageM) {
    return {
      type: 'english_scene',
      data: {
        title: /survey/i.test(q.question)
          ? 'Survey Data Summary'
          : /idiom/i.test(q.question)
            ? 'Idiom in Context'
            : 'Reading Excerpt',
        lines: [clip(engPassageM[1].trim(), 360)],
        footer: 'Read the key clue carefully before choosing the best answer',
        caption: 'ข้อความประกอบการอ่านจากโจทย์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (/(?:halloween|october 31|songkran|christmas|new year|loy krathong|thanksgiving|festival|tradition|costumes|valentine)/i.test(t)) {
    return {
      type: 'english_scene',
      data: {
        title: 'Culture & Festival Clue Card',
        lines: [clip(q.question.trim(), 320)],
        footer: 'Match the date, activity, or symbol in the clue with the right festival',
        caption: 'บริบทเทศกาลและวัฒนธรรมจากโจทย์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 3f) Idioms / Conversation / Grammar / Vocabulary in Context cards (zero answer leak)
  if (has(t, 'Idiom', 'idiom', 'Proverb', 'meaning of', 'phrase')) {
    return {
      type: 'english_scene',
      data: {
        title: 'Idiom & Context Clue Card',
        lines: [clip(q.question.trim(), 320)],
        footer: 'Look at the situation and surrounding words—not just the literal meaning',
        caption: 'บริบทสำนวนภาษาอังกฤษจากโจทย์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'Conversation', 'Dialogue', 'Greeting', 'Request', 'Apology', 'Response', 'What should you say', 'polite')) {
    return {
      type: 'english_scene',
      data: {
        title: 'Everyday Conversation Frame',
        lines: [clip(q.question.trim(), 320)],
        footer: 'Check the speaker relationship, setting, and polite tone before choosing',
        caption: 'สถานการณ์บทสนทนาภาษาอังกฤษ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'Grammar', 'Sentence', 'Tense', 'Adverb', 'Pronoun', 'Preposition', 'Conjunction', 'Vocabulary', 'Antonym', 'Synonym', 'Reference')) {
    return {
      type: 'english_scene',
      data: {
        title: 'Grammar & Word-Choice Check',
        lines: [clip(q.question.trim(), 320)],
        footer: 'Check subject–verb agreement, tense time clues, word order, and meaning in context',
        caption: 'กรอบตรวจสอบไวยากรณ์และคำศัพท์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  return null;
}

function enrichThai(q: Q): EnrichedIllustration | null {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;

  // 1) Thai Poetry Meter & Rhyme diagram (Klon Suphap / Kap Yani 11)
  if (has(t, 'กาพย์ยานี', 'กลอนสุภาพ', 'กลอนแปด', 'ฉันทลักษณ์')) {
    const isKlon = has(t, 'กลอนสุภาพ', 'กลอนแปด');
    const maskCounts = has(q.question, 'กี่คำ', 'กี่พยางค์', 'กี่วรรค', 'กี่บาท');
    return {
      type: 'thai_reading',
      data: {
        meterKind: isKlon ? 'klon8' : 'kapyani11',
        maskCounts,
        title: isKlon ? 'แผนผังฉันทลักษณ์ กลอนสุภาพ' : 'แผนผังฉันทลักษณ์ กาพย์ยานี 11',
        passage: maskCounts
          ? 'สังเกตแผนผังวงกลมแทนคำและเส้นโยงสัมผัสระหว่างวรรค'
          : isKlon
            ? 'วรรคสดับ — วรรครับ  |  วรรครอง — วรรคส่ง (สังเกตเส้นโยงสัมผัส)'
            : 'วรรคหน้า — วรรคหลัง (1 บท มี 2 บาท · สังเกตเส้นโยงสัมผัส)',
        note: 'สังเกตตำแหน่งส่ง–รับสัมผัสและเสียงวรรณยุกต์ท้ายวรรค = ?',
        caption: 'แผนผังฉันทลักษณ์คำประพันธ์ไทย (แตะเพื่อขยาย)',
      },
    };
  }

  // 2) Focus word in sentence (e.g. tone / word class questions: คำว่า "ค้า" ในประโยค "แม่ค้าขายผลไม้")
  const focusPair = q.question.match(
    /คำว่า\s*[“"']([^”"']{1,30})[”"']\s*ในประโยค\s*[“"']([^”"']{6,160})[”"']/
  );
  if (focusPair) {
    return {
      type: 'thai_reading',
      data: {
        title: `คำที่ต้องการวิเคราะห์: “${focusPair[1].trim()}”`,
        passage: `ประโยคจากโจทย์:\n“${clip(focusPair[2].trim(), 160)}”`,
        note: 'พิจารณาหน้าที่ รูปวรรณยุกต์ หรือความหมายของคำที่เน้นในบริบทประโยค',
        caption: 'กรอบประโยคและคำเน้นจากโจทย์ (แตะเพื่อขยาย)',
      },
    };
  }

  // 2b) Thai Idiom / Proverb / Saying focus card (zero meaning leak)
  if (has(t, 'สำนวน', 'สุภาษิต', 'คำพังเพย')) {
    const idiomM = q.question.match(/[“"']([^”"']{3,60})[”"']/);
    if (idiomM) {
      return {
        type: 'thai_reading',
        data: {
          title: 'สำนวน / สุภาษิตที่ต้องวิเคราะห์',
          passage: `“${idiomM[1].trim()}”`,
          note: 'พิจารณาความหมายเชิงเปรียบเทียบจากสำนวนในโจทย์ให้ตรงบริบท',
          caption: 'กรอบสำนวนภาษาไทยจากโจทย์ (แตะเพื่อขยาย)',
        },
      };
    }
  }

  // 3) Thai Notice / Passage / Poem / Figure-of-speech quote card
  const isThaiQuoteCard = has(
    t,
    'อ่านประกาศ',
    'อ่านป้าย',
    'ป้ายประกาศ',
    'ป้ายโฆษณา',
    'ข้อความต่อไปนี้',
    'บทความ:',
    'ข้อความ:',
    'ข้อความ ',
    'ประโยค ',
    'ในประโยค',
    'จากประโยค',
    'คำประพันธ์',
    'จากโคลง',
    'จากบทกลอน',
    'บทกลอน',
    'โคลงโลกนิติ',
    'บทอ่าน',
    'จับใจความ',
    'ภาพพจน์'
  );
  if (isThaiQuoteCard) {
    const quoteMatch = q.question.match(/[“"']([^”"']{18,520})[”"']/);
    if (quoteMatch) {
      const quoted = quoteMatch[1].trim();
      return {
        type: 'thai_reading',
        data: {
          title: has(t, 'ป้าย', 'ประกาศ', 'โฆษณา')
            ? 'ป้ายประกาศ / ข้อความจากโจทย์'
            : has(t, 'โคลง', 'บทกลอน', 'คำประพันธ์')
              ? 'บทประพันธ์สำหรับอ่านวิเคราะห์'
              : has(t, 'ภาพพจน์')
                ? 'ข้อความสำหรับวิเคราะห์ภาพพจน์'
                : 'ข้อความสำหรับอ่านวิเคราะห์',
          passage: clip(quoted, 420),
          note: 'อ่านใจความสำคัญและบริบทในกรอบข้อความให้ครบก่อนตอบ',
          caption: 'กรอบข้อความจากโจทย์ (แตะเพื่อขยาย)',
        },
      };
    }
  }

  // 4) Thai Focus Word / Spelling Pattern card (e.g. คำว่า "ประวัติศาสตร์", ใช้ "รร", ออกเสียง "ฤ", "ทรง")
  const thaiTargetM = q.question.match(
    /(?:คำว่า|ใช้คำว่า|ออกเสียงตัว|คำบุพบท|คำที่ใช้|สะกด|มาตรา)\s*[“"']([^”"']{1,36})[”"']/
  );
  if (thaiTargetM) {
    const targetWord = thaiTargetM[1].trim();
    return {
      type: 'thai_reading',
      data: {
        title: 'คำ / รูปภาษาที่ต้องวิเคราะห์จากโจทย์',
        passage: `“${clip(targetWord, 48)}”`,
        note: 'วิเคราะห์รูปคำ เสียงอ่าน พยางค์ หรือหน้าที่ของคำตามที่โจทย์ถาม',
        caption: 'กรอบคำเป้าหมายภาษาไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 5) Thai Sound / Triyang / Matra / Word-class / Writing checklist cards (zero answer leak)
  if (has(t, 'อักษรกลาง', 'อักษรสูง', 'อักษรต่ำ', 'ไตรยางศ์', 'ผันวรรณยุกต์', 'วรรณยุกต์')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์ไตรยางศ์และการผันวรรณยุกต์',
        passage: 'ขั้นที่ 1: แยกพยัญชนะต้น (สูง / กลาง / ต่ำ)\nขั้นที่ 2: ดูคำเป็น–คำตาย และสระเสียงสั้น–ยาว\nขั้นที่ 3: เทียบรูปวรรณยุกต์กับเสียงที่ออกจริง',
        note: 'ตรวจสอบทีละพยางค์อย่างเป็นระบบก่อนเลือกคำตอบ',
        caption: 'เช็กลิสต์วิเคราะห์เสียงภาษาไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'มาตรา', 'ตัวสะกด', 'คำเป็น', 'คำตาย', 'ควบกล้ำ', 'อักษรนำ')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์มาตราตัวสะกดและลักษณะพยางค์',
        passage: 'ดูพยัญชนะตัวสะกดท้ายพยางค์ตาม “เสียงอ่านจริง” (ไม่ใช่แค่รูปเขียน)\nตรวจสอบคำควบกล้ำแท้–ไม่แท้ และพยางค์คำเป็น–คำตายให้ครบทุกคำ',
        note: 'คำตอบที่ถูกต้องตรงตามเงื่อนไขครบทุกคำในตัวเลือก',
        caption: 'เช็กลิสต์มาตราตัวสะกด (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'คำประสม', 'คำซ้อน', 'คำซ้ำ', 'คำสมาส', 'คำสนธิ', 'คำสันธาน', 'คำบุพบท', 'คำอุทาน', 'คำสรรพนาม', 'คำวิเศษณ์', 'คำราชาศัพท์', 'ชนิดของคำ')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์การสร้างคำและชนิดของคำ',
        passage: 'แยกส่วนประกอบของคำเป็นคำย่อย แล้วดูว่า “ความหมาย” และ “หน้าที่ในประโยค” เปลี่ยนไปอย่างไร\nหากเป็นคำสมาส–สนธิ ให้เช็กรากคำบาลี–สันสกฤตและการเชื่อมเสียง',
        note: 'เทียบทุกคำในตัวเลือกกับหลักไวยากรณ์ตามที่โจทย์กำหนด',
        caption: 'กรอบวิเคราะห์โครงสร้างคำไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'เรียงความ', 'จดหมาย', 'ย่อความ', 'การเขียน', 'รายงาน', 'การสื่อสาร')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบโครงสร้างงานเขียนและการสื่อสาร',
        passage: 'ส่วนที่ 1: เปิดเรื่อง / วัตถุประสงค์\nส่วนที่ 2: เนื้อหาสำคัญตามลำดับ\nส่วนที่ 3: สรุปปิดท้าย / ข้อคิด',
        note: 'เรียงลำดับส่วนประกอบและเลือกภาษาให้เหมาะกับระดับผู้รับสาร',
        caption: 'กรอบโครงสร้างงานเขียนภาษาไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 6) Thai Vowel / Loanword / Fact-vs-Opinion / Literature analysis frames (zero answer leak)
  if (has(t, 'สระประสม', 'สระเดี่ยว', 'สระเกิน', 'สระเสียงสั้น', 'สระเสียงยาว', 'สระ')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์ระบบเสียงสระภาษาไทย',
        passage: 'ขั้นที่ 1: แยกเสียงพยัญชนะต้น–สระ–ตัวสะกดตามเสียงพูดจริง\nขั้นที่ 2: สังเกตความสั้น–ยาวของเสียง และลักษณะการเลื่อนของรูปปาก\nขั้นที่ 3: ตรวจสอบพยัญชนะแฝงในสระพิเศษทุกพยางค์',
        note: 'ออกเสียงคำในใจอย่างช้า ๆ แล้วเทียบเงื่อนไขที่โจทย์ถามให้ครบ',
        caption: 'เช็กลิสต์วิเคราะห์เสียงสระ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'คำยืม', 'บาลี', 'สันสกฤต', 'เขมร', 'คำไทยแท้', 'รากคำ', 'คำต่างประเทศ')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์ที่มาและลักษณะคำยืม',
        passage: 'ดูจำนวนพยางค์ ตัวสะกด การันต์ รูปสระ และอักษรนำของแต่ละคำ\nเทียบว่าคำใดมีลักษณะเฉพาะของภาษาต้นทาง หรือตรงกับเกณฑ์ที่โจทย์กำหนด',
        note: 'พิจารณาจากโครงสร้างคำและความหมายประกอบกันทุกตัวเลือก',
        caption: 'เช็กลิสต์วิเคราะห์ที่มาของคำ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'ข้อเท็จจริง', 'ข้อคิดเห็น', 'โฆษณา', 'โน้มน้าว', 'เจตนา', 'ผู้เขียน', 'ตีความ', 'อนุมาน', 'ใจความ')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์สารและเจตนาผู้เขียน',
        passage: 'แยกให้ชัดระหว่าง: (1) ข้อมูลที่ตรวจสอบยืนยันได้ (2) มุมมอง/ความรู้สึกของผู้พูด\nสังเกตคำแสดงน้ำเสียง เงื่อนไข และบริบททั้งประโยคก่อนตัดสินใจ',
        note: 'ยึดหลักฐานจากข้อความในโจทย์เป็นสำคัญ ไม่เติมความรู้สึกส่วนตัว',
        caption: 'กรอบการอ่านคิดวิเคราะห์ (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'วรรณคดี', 'พระอภัยมณี', 'สุนทรภู่', 'รามเกียรติ์', 'นิราศ', 'บทละคร', 'กาพย์', 'ฉันท์', 'กลอน', 'ร้อยกรอง', 'ร้อยแก้ว')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์วรรณคดีและฉันทลักษณ์',
        passage: 'ขั้นที่ 1: ดูโครงสร้างคำประพันธ์ (จำนวนคำต่อวรรค / สัมผัส / เสียงวรรณยุกต์)\nขั้นที่ 2: จับอารมณ์ น้ำเสียง และความหมายของบท\nขั้นที่ 3: เชื่อมโยงตัวละคร ฉาก และข้อคิดจากเรื่อง',
        note: 'ตรวจสอบทั้งฉันทลักษณ์และเนื้อความให้ตรงกับคำถาม',
        caption: 'กรอบวิเคราะห์วรรณคดีไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  // 7) Thai Spelling / Idioms / Synonyms / Classifiers / Language conventions (zero answer leak)
  if (has(t, 'สะกดคำ', 'พจนานุกรม', 'เขียนถูกต้อง', 'เขียนผิด', 'การันต์', 'ทัณฑฆาต', 'ไม้ไต่คู้', 'คำพ้องรูป', 'คำพ้องเสียง')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบตรวจสอบการสะกดคำตามพจนานุกรม',
        passage: 'ขั้นที่ 1: ดูพยัญชนะต้น สระ ตัวสะกด และรูปวรรณยุกต์ทีละพยางค์\nขั้นที่ 2: ตรวจตัวการันต์ (ไม้ทัณฑฆาต) และคำพ้องรูป–พ้องเสียง\nขั้นที่ 3: เช็กความถูกต้องให้ครบ “ทุกคำ” ในตัวเลือกเดียวกัน',
        note: 'อย่าข้ามตัวเลือกที่มีหลายคำ—ผิดเพียงคำเดียวก็ตัดทิ้งได้ทันที',
        caption: 'เช็กลิสต์การสะกดคำภาษาไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'สำนวน', 'สุภาษิต', 'คำพังเพย', 'อุปมา')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์สำนวน สุภาษิต และคำพังเพย',
        passage: 'ขั้นที่ 1: แยกความหมายตรงกับ “ความหมายโดยนัย / เปรียบเทียบ”\nขั้นที่ 2: ตรวจว่าสำนวนใช้กับการกระทำหรือสถานการณ์ในประโยคเข้ากันหรือไม่\nขั้นที่ 3: แยกหน้าที่ระหว่างสำนวน (เปรียบเปรย) คำพังเพย (เสียดสี/สะท้อน) และสุภาษิต (สั่งสอน)',
        note: 'ดูบริบททั้งประโยคว่าใช้ถูกความหมายและอารมณ์ของเรื่องหรือไม่',
        caption: 'กรอบวิเคราะห์สำนวนไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'คำไวพจน์', 'ลักษณนาม', 'คำพ้องความหมาย', 'ความหมายตรง', 'ความหมายแฝง', 'ราชาศัพท์')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์ความหมายของคำและลักษณนาม',
        passage: 'ตรวจสอบกลุ่มความหมายเดียวกัน ชนิด/ลักษณะของคำนามที่ใช้คู่กัน\nหากโจทย์ถามคำที่ “ไม่ใช่” หรือ “ตามลำดับ” ให้ขีดเส้นใต้เงื่อนไขก่อนตอบ',
        note: 'ทบทวนคำเป้าหมายทุกคู่ในโจทย์ตามลำดับก่อน–หลังให้แม่นยำ',
        caption: 'กรอบวิเคราะห์คลังคำภาษาไทย (ไม่เฉลยคำตอบ)',
      },
    };
  }

  if (has(t, 'หลักภาษา', 'ภาษาไทย', 'ประโยค', 'วลี', 'พยางค์', 'คำ')) {
    return {
      type: 'thai_reading',
      data: {
        title: 'กรอบวิเคราะห์หลักภาษาไทย',
        passage: 'ขั้นที่ 1: จับคำสำคัญและเงื่อนไขในคำถาม (ถูกต้อง / ไม่ถูกต้อง / ตามลำดับ)\nขั้นที่ 2: แยกโครงสร้างคำ พยางค์ หรือส่วนประกอบของประโยค\nขั้นที่ 3: ตัดตัวเลือกที่ไม่ตรงเกณฑ์ออกทีละข้อ',
        note: 'อ่านทวนทุกตัวเลือกอย่างละเอียดก่อนยืนยันคำตอบ',
        caption: 'เช็กลิสต์วิเคราะห์หลักภาษา (ไม่เฉลยคำตอบ)',
      },
    };
  }

  return null;
}

/**
 * Deterministic server-side anti-leak filter:
 * Never allows a generated illustration's text labels/titles/notes to reveal
 * an exact correct choice string (len >= 4) that wasn't already printed in the question.
 */
function maskAnswerInValue(val: unknown, answer: string): unknown {
  if (typeof val === 'string') {
    if (val.includes(answer)) {
      return val.split(answer).join('?');
    }
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => maskAnswerInValue(item, answer));
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = maskAnswerInValue(v, answer);
    }
    return out;
  }
  return val;
}

function sanitizeGeneratedIllustration(
  enriched: EnrichedIllustration,
  q: Q
): EnrichedIllustration {
  if (!Array.isArray(q.choices) || typeof q.correctIndex !== 'number') return enriched;
  const answer = (q.choices[q.correctIndex] || '').trim();
  if (answer.length < 4 || q.question.includes(answer)) return enriched;
  // Never strip quoted reading/notice text in english_scene or thai_reading
  if (enriched.type === 'english_scene' || enriched.type === 'thai_reading') return enriched;
  return {
    type: enriched.type,
    data: maskAnswerInValue(enriched.data, answer) as Record<string, unknown>,
  };
}

/**
 * Returns a generated illustration for questions that benefit from a clear visual
 * (all Math & Science + visual-context Aptitude, Social, English, Thai),
 * or null when the question already has one or is plain text-only.
 */
export function enrichMathScienceIllustration(q: Q): EnrichedIllustration | null {
  if (q.illustration_type && q.illustration_type !== 'none' && q.illustration_data) return null;
  let generated: EnrichedIllustration | null = null;
  if (q.subject === 'math') generated = enrichMath(q);
  else if (q.subject === 'science') generated = enrichScience(q);
  else if (q.subject === 'aptitude') generated = enrichAptitude(q);
  else if (q.subject === 'social') generated = enrichSocial(q);
  else if (q.subject === 'english') generated = enrichEnglish(q);
  else if (q.subject === 'thai') generated = enrichThai(q);
  if (!generated) {
    // Last-resort scaffold built only from the stem/topic so no question is
    // left blank; it quotes the stem and never invents a scene or answer.
    if (q.subject === 'english') {
      generated = {
        type: 'english_scene',
        data: {
          title: 'Question Focus',
          lines: [clip(q.question.trim(), 320)],
          footer: 'Read the whole stem and check each choice against the clue',
          caption: 'กรอบโจทย์ภาษาอังกฤษจากโจทย์ (ไม่เฉลยคำตอบ)',
        },
      };
    } else if (q.subject === 'thai') {
      generated = {
        type: 'thai_reading',
        data: {
          title: clip(q.subtopic || q.topic || 'วิเคราะห์โจทย์ภาษาไทย', 48),
          passage: clip(q.question.trim(), 420),
          note: 'อ่านโจทย์ให้ครบ แยกสิ่งที่ถามออกจากเงื่อนไขก่อนเลือกคำตอบ',
          caption: 'กรอบโจทย์ภาษาไทยจากโจทย์ (ไม่เฉลยคำตอบ)',
        },
      };
    } else if (q.subject === 'social' || q.subject === 'aptitude' || q.subject === 'science') {
      generated = givenDataTable(q, q.subject === 'social' ? 'จัดข้อมูลโจทย์สังคมก่อนคิด'
        : q.subject === 'aptitude' ? 'จัดข้อมูลโจทย์เชาวน์ก่อนคิด' : 'จัดข้อมูลโจทย์วิทยาศาสตร์ก่อนคิด');
    }
  }
  return generated ? sanitizeGeneratedIllustration(generated, q) : null;
}

export const enrichQuestionIllustration = enrichMathScienceIllustration;

/** Applies enrichment in place on a cloned question object and returns it. */
export function withMathScienceIllustration<T extends Q>(q: T): T {
  const enriched = enrichMathScienceIllustration(q);
  if (enriched) {
    q.illustration_type = enriched.type;
    q.illustration_data = enriched.data;
  }
  return q;
}
