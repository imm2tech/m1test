import type { IllustrationType, Question } from '../../src/types/exam.ts';

/**
 * Deterministic illustration enricher for Math & Science questions that were
 * seeded without a diagram (illustration_type 'none').
 *
 * Design rules (anti-leak):
 * - Diagrams are built ONLY from the topic/subtopic and the numbers/conditions
 *   already printed in the question text. The correct choice and any computed
 *   result are never read here, so a diagram cannot reveal the answer.
 * - Unknown quantities are always drawn as '?' / dashed unknown bars.
 * - Existing hand-authored illustrations are never replaced.
 */

export interface EnrichedIllustration {
  type: IllustrationType;
  data: Record<string, unknown>;
}

type Q = Pick<Question, 'subject' | 'topic' | 'subtopic' | 'question' | 'illustration_type' | 'illustration_data'>;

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

function fractionIn(text: string): { num: number; den: number } | undefined {
  const m = text.match(/(\d+)\s*\/\s*(\d+)/);
  if (!m) return undefined;
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (den >= 2 && den <= 24) return { num, den };
  return undefined;
}

const fmt = (n: number): string =>
  Number.isInteger(n) ? n.toLocaleString('en-US') : String(n);

/** Shorten a label so SVG text never overflows its box. */
const clip = (s: string, max = 26): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function concept(
  title: string,
  variant: 'flow' | 'compare' | 'scale' | 'force' | 'particles' | 'sequence' | 'motion' | 'percent_scene' | 'photosynthesis' | 'food_chain' | 'water_cycle',
  extra: Record<string, unknown>
): EnrichedIllustration {
  return {
    type: 'concept_diagram',
    data: { title: clip(title, 44), variant, caption: 'แผนภาพช่วยคิดจากเงื่อนไขในโจทย์ (แตะเพื่อขยาย)', ...extra },
  };
}

function flow(title: string, steps: string[], note?: string): EnrichedIllustration {
  return concept(title, 'flow', { steps: steps.slice(0, 4).map((s) => clip(s, 42)), note });
}

function compare(
  title: string,
  columns: Array<{ heading: string; lines: string[] }>,
  note?: string
): EnrichedIllustration {
  return concept(title, 'compare', {
    columns: columns.slice(0, 3).map((c) => ({
      heading: clip(c.heading, 30),
      lines: c.lines.slice(0, 3).map((l) => clip(l, 40)),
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
      bars: bars.map((b) => ({ ...b, label: clip(b.label, 24), units: Math.max(1, Math.min(10, Math.round(b.units))) })),
      totalLabel,
      caption: 'บาร์โมเดลช่วยคิด (แตะเพื่อขยาย)',
    },
  };
}

/** Question-specific scaffold table used only when no semantic diagram matches. */
function givenDataTable(q: Q, title: string): EnrichedIllustration {
  const nums = numbersIn(q.question).slice(0, 6);
  const rows: string[][] = [['หัวข้อ', clip(q.subtopic || q.topic, 64)]];
  if (nums.length > 0) rows.push(['ตัวเลขที่โจทย์ให้', nums.map(fmt).join(' , ')]);
  const ask = q.question.split(/จง|ข้อใด|เท่าใด|กี่|หรือไม่/).pop()?.trim();
  rows.push(['สิ่งที่ต้องหา', ask ? clip(ask.replace(/[?.。]+$/, ''), 64) : '?']);
  return table(title, ['จัดข้อมูลก่อนคิด', 'รายละเอียด'], rows);
}


/** What the question actually asks for, from its closing words. */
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
  const speedRe = /(\d[\d,]*(?:\.\d+)?)\s*(?:กม\.|กิโลเมตร|เมตร)\s*(?:\/|ต่อ)\s*(?:ชม\.|ชั่วโมง|วินาที|นาที)/g;
  let m: RegExpExecArray | null;
  while ((m = speedRe.exec(q.question)) !== null) speeds.push(Number(m[1].replace(/,/g, '')));
  const dist = numberAfter(q.question, 'ห่างกัน', 'ระยะทาง', 'ห่างจากกัน')
    ?? (() => { const mm = q.question.match(/(\d[\d,]*)\s*(?:กม\.|กิโลเมตร)/); return mm ? Number(mm[1].replace(/,/g, '')) : undefined; })();
  const mode = has(t, 'ไล่ทัน', 'ไล่ตาม', 'วิ่งตาม', 'ออกตาม') ? 'chase'
    : has(t, 'วิ่งกลับ', 'ไปและกลับ', 'ไปกลับ', 'ขากลับ', 'เส้นทางเดิม') ? 'roundtrip' : 'toward';
  const ask = askKind(q);
  const askLabel = ask === 'time' ? 'เวลาที่ใช้ = ?'
    : ask === 'speed' ? 'อัตราเร็ว = ?'
    : ask === 'distance' ? 'ระยะทาง = ?' : 'สิ่งที่โจทย์ถาม = ?';
  const unit = has(q.question, 'เมตรต่อวินาที', 'เมตร/วินาที') ? 'ม./วินาที' : 'กม./ชม.';
  return concept('แผนภาพการเดินทาง', 'motion', {
    mode,
    distanceLabel: dist !== undefined && ask !== 'distance' ? `${fmt(dist)} กม.` : '',
    speedALabel: speeds[0] !== undefined ? `${fmt(speeds[0])} ${unit}` : '',
    speedBLabel: speeds[1] !== undefined ? `${fmt(speeds[1])} ${unit}` : '',
    askLabel,
    note: mode === 'toward' ? 'สวนทางกัน: รวมอัตราเร็วของทั้งสองขบวนก่อนคิดเวลา'
      : mode === 'chase' ? 'ไล่ตามกัน: ใช้อัตราเร็วส่วนต่างของทั้งสองคัน'
      : 'แยกคิดขาไปกับขากลับทีละช่วง',
  });
}

function percentAskLabel(q: Q): string {
  const tail = q.question.slice(-100);
  if (/ส่วนลด|ลดราคา|ลดไป|ลดลงกี่บาท|ลดกี่บาท/.test(tail)) return 'ส่วนลด = ? บาท';
  if (/ราคาขาย|ขายราคา|ต้องจ่าย|จ่ายเงิน|ราคาเท่า/.test(tail)) return 'ราคาที่จ่าย = ? บาท';
  if (/ต้นทุน|ทุนเท่า|ซื้อมาเท่า/.test(tail)) return 'ต้นทุน = ? บาท';
  if (/กำไร/.test(tail)) return 'กำไร = ? บาท';
  if (/ขาดทุน/.test(tail)) return 'ขาดทุน = ? บาท';
  if (/ดอกเบี้ย/.test(tail)) return 'ดอกเบี้ย = ? บาท';
  if (/ร้อยละเท่า|กี่เปอร์เซ็นต์|กี่ร้อยละ|คิดเป็นร้อยละ/.test(tail)) return 'ร้อยละ = ? %';
  if (/กี่กรัม|กี่มิลลิลิตร|กี่ลิตร|ปริมาณเท่า/.test(tail)) return 'ปริมาณที่ถาม = ?';
  return 'สิ่งที่โจทย์ถาม = ?';
}

/** All fractions in the question, incl. mixed numbers like 1 3/4. */
function fractionsIn(text: string): Array<{ num: number; den: number }> {
  const out: Array<{ num: number; den: number }> = [];
  const re = /(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const whole = m[1] ? Number(m[1]) : 0;
    const num = whole * Number(m[3]) + Number(m[2]);
    const den = Number(m[3]);
    if (den >= 2 && den <= 24 && num > 0 && num <= den * 4) out.push({ num, den });
    if (out.length >= 3) break;
  }
  return out;
}


function fractionDiagram(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const list = fractionsIn(q.question);
  const fracs = list.length > 0 ? list : [{ num: 1, den: 2 }];
  const op = has(q.question, 'มากกว่า', 'น้อยกว่า', 'เปรียบเทียบ', 'เรียงลำดับ') ? 'เทียบกับ'
    : q.question.includes('+') || has(t, 'บวกเศษส่วน', 'ผลบวก') ? '+'
    : q.question.includes('-') || q.question.includes('−') || has(t, 'ลบเศษส่วน', 'ผลต่าง') ? '−' : '';
  return {
    type: 'fraction_number_line',
    data: {
      title: fracs.length > 1 ? 'รูปเศษส่วนจากโจทย์' : `รูปเศษส่วน ${fracs[0].num}/${fracs[0].den} จากโจทย์`,
      fractions: fracs,
      op,
      askLabel: fracs.length > 1 && op ? 'ผลลัพธ์ = ?' : '',
      caption: 'แถบและวงกลมระบายส่วนตามเศษส่วนในโจทย์ (แตะเพื่อขยาย)',
    },
  };
}

/* ------------------------------------------------------------------ MATH */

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

  // Fraction-topic questions always get a real shaded fraction picture,
  // even when wording contains พหุคูณ / กล่อง / ที่ดิน traps.
  if (has(head2, 'เศษส่วน') && fractionsIn(q.question).length > 0) {
    return fractionDiagram(q);
  }

  // Pie charts are statistics, not circle geometry.
  if (has(t, 'แผนภูมิวงกลม', 'แผนภูมิรูปวงกลม')) {
    return table('อ่านแผนภูมิรูปวงกลม', ['ส่วนของแผนภูมิ', 'คิดอย่างไร'], [
      ['ทั้งวงกลม', 'คิดเป็น 100%'],
      ['ส่วนที่โจทย์ถาม', 'ร้อยละของส่วนนั้น = ?'],
      ['จำนวนจริง', 'ร้อยละ × จำนวนทั้งหมด ÷ 100'],
    ]);
  }
  // Work-rate and motion word problems before generic geometry keywords
  // (ทาสีบ้าน / รถสวนทาง must not become a rectangle diagram).
  if (has(t, 'ทำงานร่วมกัน', 'งานเสร็จ', 'ทาสีบ้าน', 'ท่อน้ำ', 'สูบน้ำ') && has(t, 'วัน', 'ชั่วโมง', 'ช่วยกัน', 'ร่วมกัน')) {
    return barModel('บาร์โมเดลอัตราการทำงาน', [
      { label: 'ผู้ทำคนที่ 1', units: 4, note: 'งานต่อ 1 หน่วยเวลา' },
      { label: 'ผู้ทำคนที่ 2', units: 6, note: 'งานต่อ 1 หน่วยเวลา' },
      { label: 'ทำร่วมกัน', units: 10, note: 'รวมอัตรา แล้วหาเวลา = ?' },
    ]);
  }
  if (has(t, 'อัตราเร็ว', 'สวนทาง', 'ไล่ทัน') && has(t, 'กม.', 'กิโลเมตร', 'เมตร', 'ชั่วโมง', 'ระยะทาง')) {
    return motionDiagram(q);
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
    return { type: 'geometry', data: { shape: 'semicircle', title: 'แผนภาพครึ่งวงกลม', radiusLabel: r ? `r = ${fmt(r)}` : 'r = ?', note: 'คิดเส้นรอบรูปครึ่งวงกลมรวมเส้นผ่านศูนย์กลาง' } };
  }
  if (has(t, 'วงแหวน', 'ระหว่างวงกลมสองวง', 'วงกลมซ้อน')) {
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
    const tw = numberAfter(t, 'ด้านคู่ขนานยาว', 'ฐานบน', 'ด้านบน'); const bw = numberAfter(t, 'ฐานล่าง', 'ด้านล่าง'); const th = numberAfter(t, 'สูง');
    return { type: 'geometry', data: { shape: 'trapezoid', title: 'แผนภาพรูปสี่เหลี่ยมคางหมู', top: tw ? `ด้านขนาน ${fmt(tw)}` : 'ด้านขนาน 1', bottom: bw ? `ด้านขนาน ${fmt(bw)}` : 'ด้านขนาน 2', height: th ? `สูง ${fmt(th)}` : 'สูง = ?' } };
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
    return { type: 'geometry', data: { shape: 'right_triangle', title: 'แผนภาพสามเหลี่ยมมุมฉาก', base: 'ด้านประกอบมุมฉาก', height: 'ด้านประกอบมุมฉาก', hyp: has(q.question, 'ด้านตรงข้ามมุมฉาก') && /เท่าใด|กี่/.test(q.question.slice(-60)) ? 'ด้านตรงข้ามมุมฉาก = ?' : 'ด้านตรงข้ามมุมฉาก' } };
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
  if (((has(head2, 'มุม') && !has(head2, 'สี่เหลี่ยมมุมฉาก')) || has(t, 'มุมแหลม', 'มุมป้าน', 'มุมตรง', 'มุมกลับ', 'มุมประชิด', 'ขนาดของมุม', 'วัดมุม', 'เส้นสมมาตร', 'รังสี')) && !has(t, 'พื้นที่', 'เส้นรอบรูป')) {
    return compare('เทียบขนาดมุมกับมุมฉาก', [
      { heading: 'เล็กกว่ามุมฉาก', lines: ['มุมแหลม < 90°'] },
      { heading: 'เท่ากับมุมฉาก', lines: ['มุมฉาก = 90°'] },
      { heading: 'ใหญ่กว่ามุมฉาก', lines: ['มุมป้าน > 90°', 'มุมตรง = 180°'] },
    ], 'เทียบมุมในโจทย์กับ 90 องศาก่อนเลือกชนิดของมุม');
  }
  if (has(t, 'สี่เหลี่ยม', 'พื้นที่', 'เส้นรอบรูป', 'รั้ว', 'ปูกระเบื้อง', 'แปลงที่ดิน', 'สวนรูป', 'ที่ดินรูป')) {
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
    return table('อ่านข้อมูลจากแผนภูมิ/ตาราง', ['สิ่งที่ต้องดู', 'วิธีคิด'], [
      ['แกนและหน่วย', 'อ่านชื่อแกนและสเกลก่อน'],
      ['ค่าที่โจทย์ถาม', 'เทียบแท่ง/จุด/ช่องให้ตรงแถว'],
      ['สรุป', 'ตอบจากข้อมูลที่อ่านได้ = ?'],
    ]);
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

  // --- Fractions / decimals / percent / ratio ---
  const frac = fractionIn(q.question);
  if (fractionsIn(q.question).length > 0 || frac || has(t, 'เศษส่วน')) {
    return fractionDiagram(q);
  }
  if (has(t, 'ค่าประจำหลัก', 'รูปกระจาย', 'หลักหน่วย', 'หลักสิบ', 'หลักร้อย', 'หลักพัน', 'ปัดเศษ', 'จำนวนนับมากกว่า', 'ค่าของเลขโดด') || (has(t, 'ทศนิยม') && has(t, 'หลัก', 'เปรียบเทียบ', 'เรียงลำดับ', 'อ่าน'))) {
    const big = nums.find((n) => n >= 1000) ?? nums[0];
    return table('ตารางค่าประจำหลัก', ['หลัก', 'ค่าของเลขโดด'], [
      ['จำนวนในโจทย์', big !== undefined ? fmt(big) : '?'],
      ['แยกตามหลัก', 'ล้าน · แสน · หมื่น · พัน · ร้อย · สิบ · หน่วย'],
      ['ระวัง', 'หลักที่ไม่มีเลขต้องเติม 0'],
    ]);
  }
  if (has(t, 'ร้อยละ', 'เปอร์เซ็นต์', '%', 'กำไร', 'ขาดทุน', 'ส่วนลด', 'ดอกเบี้ย', 'ภาษี', 'ความเข้มข้น')) {
    const askLabel = percentAskLabel(q);
    const pctGiven = askLabel.startsWith('ร้อยละ')
      ? undefined
      : numberAfter(t, 'ร้อยละ') ?? nums.find((n) => n > 0 && n <= 100);
    const baseAmt = nums.find((n) => n >= 100);
    return concept('ร้อยละจากฐาน 100 ส่วน', 'percent_scene', {
      pct: pctGiven !== undefined ? Math.round(pctGiven) : null,
      baseLabel: baseAmt !== undefined ? `ฐานเดิม ${fmt(baseAmt)}` : 'ฐานเดิม = 100%',
      askLabel,
      note: 'ระบายช่องตามร้อยละที่โจทย์ให้ เทียบกับฐานเดิม 100 ช่อง',
    });
  }
  const ratio = q.question.match(/(\d+)\s*:\s*(\d+)/);
  if (ratio || has(t, 'อัตราส่วน', 'มาตราส่วน', 'แบ่งตามส่วน', 'สัดส่วน')) {
    const a = ratio ? Number(ratio[1]) : 2;
    const b = ratio ? Number(ratio[2]) : 3;
    return barModel('บาร์โมเดลอัตราส่วน', [
      { label: 'ส่วนที่ 1', units: a, note: `${a} ส่วน` },
      { label: 'ส่วนที่ 2', units: b, note: `${b} ส่วน` },
    ], 'หนึ่งส่วนมีค่าเท่าไร หาจากผลรวม/ผลต่างในโจทย์');
  }

  // --- Number theory / patterns / probability / statistics ---
  if (has(t, 'ห.ร.ม.', 'ค.ร.น.', 'ตัวประกอบ', 'จำนวนเฉพาะ', 'ตัวหาร', 'พหุคูณ', 'หารลงตัว', 'เหลือเศษ')) {
    const givens = nums.filter((n) => Number.isInteger(n) && n > 1 && n < 100000).slice(0, 4);
    return table(has(t, 'ค.ร.น.') ? 'ตารางหาตัวคูณร่วม' : 'ตารางแยกตัวประกอบ', ['จำนวนในโจทย์', 'แยกตัวประกอบ / ตัวคูณ'], [
      ...givens.map((n) => [fmt(n), 'แยกเป็นผลคูณของจำนวนเฉพาะ']),
      ['สิ่งที่ต้องหา', has(t, 'ค.ร.น.') ? 'ตัวคูณร่วมที่น้อยที่สุด = ?' : 'ตัวหารร่วมที่มากที่สุด = ?'],
    ]);
  }
  if (has(t, 'แบบรูป', 'อนุกรม', 'ลำดับ', 'ผลบวกเกาส์', 'เลขยกกำลัง', 'หลักหน่วยของ')) {
    const seq = nums.slice(0, 5);
    return concept('มองแบบรูปทีละขั้น', 'sequence', {
      items: seq.length >= 3 ? seq.map(fmt) : ['ขั้นที่ 1', 'ขั้นที่ 2', 'ขั้นที่ 3'],
      note: 'หาว่าแต่ละขั้นเพิ่มขึ้น/ลดลงเท่าไร หรือคูณด้วยอะไร',
    });
  }
  if (has(t, 'ความน่าจะเป็น', 'จับสลาก', 'ลูกเต๋า', 'เหรียญ', 'สุ่มหยิบ', 'จัดคู่', 'จับมือ', 'การนับ', 'หลักการคูณ', 'เรียงสับเปลี่ยน')) {
    return compare('แยกเหตุการณ์ที่สนใจกับทั้งหมด', [
      { heading: 'ผลทั้งหมด', lines: ['นับทุกแบบที่เป็นไปได้', 'ระวังนับซ้ำ'] },
      { heading: 'เหตุการณ์ที่ถาม', lines: ['นับเฉพาะแบบที่ตรงเงื่อนไข'] },
      { heading: 'ความน่าจะเป็น', lines: ['เหตุการณ์ ÷ ทั้งหมด', '= ?'] },
    ]);
  }
  if (has(t, 'ค่าเฉลี่ย', 'สถิติ', 'แผนภูมิ', 'ตารางข้อมูล', 'มัธยฐาน', 'ฐานนิยม', 'พิสัย')) {
    const data = nums.filter((n) => n > 0 && n < 100000).slice(0, 6);
    if (data.length >= 3) {
      return {
        type: 'chart_table',
        data: {
          title: 'แผนภูมิแท่งจากข้อมูลในโจทย์',
          bars: data.map((v, i) => ({ label: `ข้อมูล ${i + 1}`, value: v })),
          caption: 'แผนภูมิข้อมูลในโจทย์ (แตะเพื่อขยาย)',
        },
      };
    }
    return table('จัดข้อมูลสถิติ', ['รายการ', 'ค่า'], [
      ['ข้อมูลที่โจทย์ให้', data.map(fmt).join(' , ') || '?'],
      ['สิ่งที่ต้องหา', 'ใช้สูตรตามที่โจทย์ถาม = ?'],
    ]);
  }

  // --- Motion / work / age / equation word problems ---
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
  if (has(q.topic, 'เวลา') || has(t, 'นาฬิกา', 'ปฏิทิน', 'วันในสัปดาห์', 'กี่ชั่วโมง', 'กี่นาที', 'กี่วินาที', 'เวลาเริ่มต้น', 'เวลาสิ้นสุด', 'ระยะเวลา', 'ข้ามเที่ยงวัน', 'ใช้เวลานานเท่าใด')) {
    return flow('เส้นเวลา', ['เวลาเริ่มต้นในโจทย์', 'บวก/ลบช่วงเวลา', 'แปลงหน่วยให้ตรงกัน', 'เวลาที่ถาม = ?'], 'ระวัง 1 ชั่วโมง = 60 นาที ไม่ใช่ 100 นาที');
  }
  if (has(t, 'เงินทอน', 'ราคา', 'ทอน', 'ธนบัตร', 'เหรียญบาท', 'แลกเงิน', 'อัตราแลกเปลี่ยน', 'บาท')) {
    return barModel('บาร์โมเดลเงินและราคา', [
      { label: 'ราคาต่อหน่วย', units: 3, note: 'จากโจทย์' },
      { label: 'จำนวนหน่วย', units: 6, note: 'จากโจทย์' },
      { label: has(t, 'เงินทอน', 'ทอน') ? 'เงินทอน' : 'ยอดรวม', units: 9, note: has(t, 'เงินทอน', 'ทอน') ? 'เงินทอน = ?' : 'ยอดรวม = ?' },
    ]);
  }
  if (has(t, 'หน่วย', 'กิโลกรัม', 'กรัม', 'ลิตร', 'มิลลิลิตร', 'เมตร', 'เซนติเมตร', 'กิโลเมตร', 'ตารางวา', 'ไร่', 'แปลงหน่วย')) {
    return flow('บันไดแปลงหน่วย', ['หน่วยที่โจทย์ให้', 'คูณ/หารตามขั้นหน่วย', 'หน่วยที่โจทย์ถาม', 'ตรวจความสมเหตุสมผล'], 'เขียนหน่วยกำกับทุกขั้น อย่าแปลงข้ามขั้นโดยไม่คิด');
  }
  if (has(t, 'บวก', 'ลบ', 'คูณ', 'หาร', 'ระคน', 'วงเล็บ', 'ประมาณ', 'จำนวนเต็ม', 'ติดลบ')) {
    return flow('ลำดับการคำนวณ', ['วงเล็บก่อน', 'คูณและหาร', 'บวกและลบ', 'ตรวจคำตอบ = ?'], 'ทำทีละขั้นจากซ้ายไปขวาในระดับเดียวกัน');
  }

  return givenDataTable(q, 'จัดข้อมูลโจทย์คณิตก่อนคิด');
}

/* --------------------------------------------------------------- SCIENCE */

function enrichScience(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const head = `${q.topic} ${q.subtopic}`; // curriculum label: most reliable signal
  const nums = numbersIn(q.question);

  // Classification order matters: strong topic phrases first, generic words
  // (แสง แก๊ส น้ำ ใบ ดอก ราก) last. Substring traps fixed 27 Dec 2026:
  // ราก in ดาราศาสตร์, ดอก in ดอกไม้ทะเล, ใบ in ใบหู, สะท้อน in เสียงสะท้อน,
  // หลอดไฟ in โจทย์เงา, วงจรไฟฟ้า in หัวข้อไฟฟ้าสถิต, สารละลาย in ทดสอบสารอาหาร.

  // 1) Scientific process / experiment variables (planting experiments are
  //    about variables, not plants/light/soil).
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

  // 2) Photosynthesis / plant gas exchange before light, gas-state, acid
  //    indicator and solution keywords. Gas names are NOT labelled: the
  //    question usually asks which gas goes in or out (anti-leak).
  if (has(t, 'สังเคราะห์ด้วยแสง', 'ปากใบ', 'คลอโรฟิลล์', 'เซลล์คุม', 'แลกเปลี่ยนแก๊สของพืช', 'หายใจของพืช')) {
    return concept('การสังเคราะห์ด้วยแสงของพืช', 'photosynthesis', { note: 'ปัจจัยครบพืชจึงสร้างอาหารได้ แยกแก๊สที่เข้ากับแก๊สที่ออกให้ชัด' });
  }

  // 3) Genetics.
  if (has(t, 'พันธุกรรม', 'เมนเดล', 'ลักษณะเด่น', 'ลักษณะด้อย', 'ถ่ายทอดลักษณะ', 'การถ่ายทอดลักษณะ')) {
    return compare('ลักษณะที่ถ่ายทอดทางพันธุกรรม', [
      { heading: 'จากพ่อแม่สู่ลูก', lines: ['สีตา สีผม ลักยิ้ม', 'หมู่เลือด'] },
      { heading: 'เกิดภายหลัง', lines: ['แผลเป็น ทักษะที่ฝึก', 'ไม่ถ่ายทอดสู่ลูก'] },
      { heading: 'ลักษณะเด่น–ด้อย', lines: ['เด่นแสดงออกก่อน', 'ด้อยอาจซ่อนอยู่'] },
    ], 'แยกให้ออกว่าลักษณะในโจทย์ติดตัวมาแต่เกิดหรือเกิดภายหลัง');
  }

  // 4) Astronomy before plant/light/force substrings. Weight-on-the-Moon
  //    calculation stays with the force diagram.
  const moonWeightCalc = has(head, 'แรงโน้มถ่วง', 'มวลและน้ำหนัก') && has(t, 'นิวตัน', 'กิโลกรัม', 'น้ำหนัก');
  if (!moonWeightCalc && has(head, 'ดวงจันทร์') || has(t, 'สุริยุปราคา', 'จันทรุปราคา', 'ข้างขึ้น', 'ข้างแรม', 'น้ำเกิด', 'น้ำตาย', 'ดิถี', 'วันเพ็ญ', 'ขึ้น 15 ค่ำ', 'แรม 15 ค่ำ')) {
    return flow('ตำแหน่งดวงอาทิตย์–โลก–ดวงจันทร์', ['ดวงอาทิตย์ให้แสง', 'โลกโคจรและหมุนรอบตัวเอง', 'ดวงจันทร์โคจรรอบโลก', 'เห็นรูปร่าง/เงาตามตำแหน่ง']);
  }
  if (has(head, 'ดาราศาสตร์', 'ระบบสุริยะ', 'โลกและอวกาศ', 'อวกาศ', 'หมุนรอบตัวเองของโลก', 'มุมเงย', 'ดวงดาว')
    || has(t, 'ดาวเคราะห์', 'ดาวฤกษ์', 'กลุ่มดาว', 'ปีแสง', 'ฤดูกาล', 'แกนโลกเอียง')) {
    return compare('แยกการเคลื่อนที่ของโลก', [
      { heading: 'หมุนรอบตัวเอง', lines: ['ครบรอบ 1 วัน', 'เกิดกลางวัน–กลางคืน'] },
      { heading: 'โคจรรอบดาวศูนย์กลาง', lines: ['ครบรอบ 1 ปี', 'ร่วมกับแกนเอียงเกิดฤดูกาล'] },
      { heading: 'ดวงจันทร์โคจรรอบโลก', lines: ['ครบรอบประมาณ 1 เดือน', 'เกิดข้างขึ้น–ข้างแรม'] },
    ]);
  }
  if (has(t, 'กลางวัน', 'กลางคืน') && has(t, 'โลก', 'ดวงอาทิตย์', 'หมุนรอบตัวเอง')) {
    return compare('แยกการเคลื่อนที่ของโลก', [
      { heading: 'หมุนรอบตัวเอง', lines: ['ครบรอบ 1 วัน', 'เกิดกลางวัน–กลางคืน'] },
      { heading: 'โคจรรอบดาวศูนย์กลาง', lines: ['ครบรอบ 1 ปี', 'ร่วมกับแกนเอียงเกิดฤดูกาล'] },
      { heading: 'ดวงจันทร์โคจรรอบโลก', lines: ['ครบรอบประมาณ 1 เดือน', 'เกิดข้างขึ้น–ข้างแรม'] },
    ]);
  }

  // 5) Sound before light (เสียงสะท้อน is not light reflection).
  if (has(head, 'เสียง', 'เครื่องดนตรี') || has(t, 'เสียงสะท้อน', 'สายกีตาร์', 'ความถี่ของเสียง', 'เดซิเบล', 'ตัวกลางของเสียง', 'คลื่นเสียง', 'ระดับเสียง', 'ความดังของเสียง', 'การได้ยิน')) {
    return flow('เสียงเดินทางถึงหู', ['วัตถุสั่น', 'ตัวกลางสั่นตาม', 'คลื่นเสียงแพร่ไป', 'แก้วหูรับการสั่น'], 'เสียงต้องอาศัยตัวกลาง ต่างจากแสง');
  }

  // 6) Static electricity and electromagnet before circuit diagrams.
  if (has(t, 'ไฟฟ้าสถิต', 'ประจุไฟฟ้า', 'ลูกโป่งถู', 'เศษกระดาษ', 'ขัดถู')) {
    return flow('เกิดประจุไฟฟ้าสถิต', ['ถูวัตถุสองชนิด', 'ประจุถ่ายโอน', 'วัตถุมีประจุตรงข้าม', 'ดูดวัตถุเบาใกล้ ๆ']);
  }
  if (has(t, 'แม่เหล็กไฟฟ้า', 'แม่เหล็ก', 'ขั้วเหนือ', 'ขั้วใต้', 'เข็มทิศ')) {
    return compare('ขั้วแม่เหล็กและการดูด–ผลัก', [
      { heading: 'ขั้ว N', lines: ['ชี้ไปทิศเหนือ', 'ดูดขั้ว S'] },
      { heading: 'ขั้ว S', lines: ['ชี้ไปทิศใต้', 'ดูดขั้ว N'] },
      { heading: 'ขั้วเหมือนกัน', lines: ['ผลักกัน', 'ขั้วต่างกันดูดกัน'] },
    ]);
  }

  // 7) Light and shadow before circuit (หลอดไฟ in shadow questions).
  if (has(head, 'แสง', 'เงา', 'การมองเห็น')
    || has(t, 'กระจกเงา', 'เลนส์', 'หักเหของแสง', 'สะท้อนของแสง', 'การสะท้อนแสง', 'รุ้งกินน้ำ', 'ปริซึม', 'ตัวกลางของแสง', 'วัตถุทึบแสง', 'เงามืด', 'เงามัว', 'แสงเดินทาง', 'แสงผ่านตัวกลาง')) {
    return flow('เส้นทางของแสง', ['แหล่งกำเนิดแสง', 'เดินทางเป็นเส้นตรง', 'ตกกระทบวัตถุ/ตัวกลาง', 'สะท้อนหรือหักเหเข้าตา'], 'แยกให้ออกว่าโจทย์พูดถึงการสะท้อนหรือการหักเห');
  }

  // 8) Electric circuits (real circuit context only).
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

  // 9) Force / simple machines / pressure (พื้นกระจก friction stays here).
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

  // 10) Nutrition / digestion before separation and plant keywords
  //     (สารละลายไอโอดีนทดสอบอาหาร, น้ำมันพืช).
  if (has(head, 'สารอาหาร', 'ย่อยอาหาร', 'โภชนาการ')
    || has(t, 'ย่อยอาหาร', 'กระเพาะอาหาร', 'ลำไส้เล็ก', 'ทดสอบสารอาหาร', 'อาหารหลัก 5 หมู่')) {
    return {
      type: 'human_body',
      data: {
        title: 'เส้นทางอาหารในระบบย่อยอาหาร',
        steps: ['ปาก', 'หลอดอาหาร', 'กระเพาะอาหาร', 'ลำไส้เล็ก'],
        note: 'อาหารแต่ละประเภทเริ่มย่อยที่อวัยวะต่างกัน',
        caption: 'แผนภาพระบบย่อยอาหาร (แตะเพื่อขยาย)',
      },
    };
  }

  // 11) Ecosystem / food chain before plant parts (แพลงก์ตอนพืช, ผึ้งกับดอกไม้).
  if (has(head, 'ระบบนิเวศ', 'โซ่อาหาร', 'สายใยอาหาร', 'ความสัมพันธ์', 'สิ่งแวดล้อม', 'การปรับตัวของสิ่งมีชีวิต', 'จัดกลุ่มสิ่งมีชีวิต')
    || has(t, 'โซ่อาหาร', 'สายใยอาหาร', 'ผู้ผลิต', 'ผู้บริโภค', 'ผู้ย่อยสลาย', 'ปรสิต', 'ภาวะพึ่งพา', 'ได้ประโยชน์ร่วมกัน', 'ผู้ล่า', 'เหยื่อ', 'พีระมิดพลังงาน')) {
    if (has(t, 'เรือนกระจก', 'โลกร้อน')) {
      return flow('การใช้พลังงานและผลกระทบ', ['แหล่งพลังงาน', 'เปลี่ยนรูปเป็นพลังงานที่ใช้', 'งานที่ได้', 'ของเสีย/ผลกระทบ']);
    }
    return concept('โซ่อาหารและการถ่ายทอดพลังงาน', 'food_chain', { note: 'ลูกศรชี้ไปทางผู้ที่ได้รับพลังงาน' });
  }

  // 12) Animals before body systems, heat and plant substrings
  //     (สัตว์เลือดอุ่น, ดอกไม้ทะเล, ตัวอ่อนหายใจ).
  if (has(head, 'สัตว์')
    || has(t, 'กระดูกสันหลัง', 'เลี้ยงลูกด้วยนม', 'สัตว์เลื้อยคลาน', 'ครึ่งบกครึ่งน้ำ', 'สัตว์สะเทินน้ำสะเทินบก', 'วงจรชีวิต', 'ดักแด้', 'แมงกะพรุน', 'ดอกไม้ทะเล')) {
    if (has(t, 'วงจรชีวิต', 'ดักแด้', 'ตัวอ่อน', 'ลูกอ๊อด')) {
      return flow('วงจรชีวิตสัตว์', ['ไข่', 'ตัวอ่อน', 'ดักแด้ / วัยเด็ก', 'ตัวเต็มวัย']);
    }
    return compare('จัดกลุ่มสัตว์ตามลักษณะ', [
      { heading: 'มีกระดูกสันหลัง', lines: ['ปลา ครึ่งบกครึ่งน้ำ', 'เลื้อยคลาน นก เลี้ยงลูกด้วยนม'] },
      { heading: 'ไม่มีกระดูกสันหลัง', lines: ['แมลง แมง', 'หอย ไส้เดือน'] },
      { heading: 'เกณฑ์ในโจทย์', lines: ['ดูขน เกล็ด วิธีออกลูก', 'และการหายใจ'] },
    ]);
  }

  // 13) Human body systems.
  if (has(head, 'ร่างกาย', 'ระบบหายใจ', 'หมุนเวียนเลือด', 'ระบบประสาท')
    || has(t, 'หัวใจ', 'หลอดเลือด', 'ปอด', 'สมอง', 'กระดูก', 'กล้ามเนื้อ', 'อัตราการหายใจ')) {
    const system = has(t, 'หายใจ', 'ปอด') ? ['จมูก', 'หลอดลม', 'ปอด', 'ถุงลม']
      : has(t, 'หัวใจ', 'เลือด') ? ['หัวใจ', 'หลอดเลือดแดง', 'ร่างกาย', 'หลอดเลือดดำ']
      : ['อวัยวะรับสัมผัส', 'เส้นประสาท', 'สมอง', 'กล้ามเนื้อ'];
    return {
      type: 'human_body',
      data: { title: 'ลำดับการทำงานของระบบร่างกาย', steps: system, note: 'ไล่ลำดับจากต้นทางไปปลายทางตามโจทย์', caption: 'แผนภาพระบบร่างกาย (แตะเพื่อขยาย)' },
    };
  }

  // 14) Plant parts (strong phrases only: ใบ/ดอก/ราก alone are traps).
  if (has(head, 'พืช', 'เมล็ด', 'การงอก', 'ส่วนประกอบของดอก', 'โครงสร้างดอก') || has(t, 'การคายน้ำ', 'กลีบดอก', 'กลีบเลี้ยง', 'ดอกครบส่วน', 'ปฏิสนธิในดอก')
    || has(t, 'รากแก้ว', 'รากฝอย', 'ลำต้น', 'เกสร', 'เมล็ดงอก', 'การงอกของเมล็ด', 'ใบพืช', 'ใบไม้', 'ท่อลำเลียง', 'คายน้ำของพืช')) {
    return flow('ส่วนประกอบของพืชและหน้าที่', ['รากดูดน้ำ', 'ลำต้นลำเลียง', 'ใบสร้างอาหาร', 'ดอกสืบพันธุ์']);
  }

  // 15) Acid–base before separation/state (สารละลายเบกกิ้งโซดา, ฟองแก๊ส).
  if (has(t, 'กรด', 'เบส', 'pH', 'อินดิเคเตอร์', 'กระดาษลิตมัส', 'ฝนกรด')) {
    return concept('สเกลกรด–เบส (pH)', 'scale', {
      leftLabel: 'กรด pH ต่ำ',
      midLabel: 'กลาง pH 7',
      rightLabel: 'เบส pH สูง',
      note: 'เทียบสารในโจทย์ว่าอยู่ฝั่งใดของสเกล',
    });
  }

  // 16) Chemical vs physical change before state/separation.
  if (has(head, 'การเปลี่ยนแปลงทางเคมี', 'ปฏิกิริยาเคมี', 'การเปลี่ยนแปลงของสาร', 'เคมีและปฏิกิริยา', 'กฎทรงมวล') || has(t, 'ผันกลับได้', 'จุดเทียนไข')
    || has(t, 'สนิม', 'เผาไหม้', 'ปฏิกิริยาเคมี', 'การเปลี่ยนแปลงทางเคมี', 'เกิดสารใหม่', 'เปลี่ยนแปลงทางกายภาพ')) {
    return compare('แยกการเปลี่ยนแปลงของสาร', [
      { heading: 'ทางกายภาพ', lines: ['เปลี่ยนรูปร่าง/สถานะ', 'ยังเป็นสารเดิม'] },
      { heading: 'ทางเคมี', lines: ['เกิดสารใหม่', 'สังเกตสี กลิ่น แก๊ส ตะกอน'] },
    ]);
  }

  // 17) States of matter before heat (อุณหภูมิคงที่ตอนหลอมเหลว).
  if (has(head, 'สถานะ', 'สสารและแก๊ส', 'นาเกลือ') || has(t, 'หยดน้ำเกาะ', 'อากาศมีมวล')
    || has(t, 'หลอมเหลว', 'ควบแน่น', 'ระเหิด', 'แข็งตัว', 'จุดเดือด', 'จุดเยือกแข็ง', 'สถานะของสาร', 'สถานะของสสาร', 'เปลี่ยนสถานะ')) {
    return concept('อนุภาคในสถานะของสสาร', 'particles', {
      note: 'รับความร้อนอนุภาคเคลื่อนเร็วขึ้น ปล่อยความร้อนเคลื่อนช้าลง',
    });
  }

  // 18) Heat transfer (ฉนวนความร้อน only; ตัวนำ/ฉนวนไฟฟ้า is materials).
  if (has(head, 'ความร้อน')
    || has(t, 'ถ่ายโอนความร้อน', 'นำความร้อน', 'พาความร้อน', 'แผ่รังสีความร้อน', 'ฉนวนความร้อน', 'ฉนวนกันความร้อน', 'เทอร์มอมิเตอร์', 'กระติกสุญญากาศ', 'ขยายตัวเมื่อได้รับความร้อน')) {
    return compare('การถ่ายโอนความร้อน 3 แบบ', [
      { heading: 'การนำ', lines: ['ผ่านของแข็ง', 'อนุภาคสั่นส่งต่อ'] },
      { heading: 'การพา', lines: ['ของเหลว/แก๊สไหลพาไป'] },
      { heading: 'การแผ่รังสี', lines: ['ไม่ต้องอาศัยตัวกลาง', 'เช่น ความร้อนจากดวงอาทิตย์'] },
    ], 'ความร้อนไหลจากที่ร้อนกว่าไปเย็นกว่าเสมอ');
  }

  // 19) Separation of substances (สารละลาย alone is not separation).
  if (has(head, 'แยกสาร', 'การกลั่น', 'สารละลายและความเข้มข้น', 'การละลาย') || has(t, 'ความเข้มข้น', 'เจือจางสารละลาย', 'ละลายเร็ว', 'ไม่เกิดสารละลาย', 'สภาพละลายได้')
    || has(t, 'แยกสาร', 'การกรอง', 'การร่อน', 'ระเหยแห้ง', 'ตกตะกอน', 'การกลั่น', 'สารเนื้อผสม', 'ตัวทำละลาย', 'สารละลายอิ่มตัว', 'ละลายได้สูงสุด', 'ตกผลึก')) {
    return compare('เลือกวิธีแยกสารตามสมบัติ', [
      { heading: 'ขนาดต่างกัน', lines: ['ร่อน / กรอง'] },
      { heading: 'ละลายในน้ำ', lines: ['ระเหยแห้ง / ตกผลึก'] },
      { heading: 'สมบัติเฉพาะ', lines: ['แม่เหล็กดูดเหล็ก', 'ลอย–จมในน้ำ'] },
    ]);
  }

  // 20) Water cycle / weather / natural hazards.
  if (has(head, 'วัฏจักรน้ำ', 'ลมฟ้าอากาศ', 'มรสุม', 'แหล่งน้ำ', 'ภัยธรรมชาติ', 'ลมบกและลมทะเล', 'ปรากฏการณ์ธรรมชาติ')
    || has(t, 'วัฏจักรน้ำ', 'มรสุม', 'เมฆฝน', 'พายุ', 'น้ำท่วม', 'ชั้นบรรยากาศ', 'น้ำใต้ดิน', 'น้ำบาดาล')) {
    if (has(t, 'มรสุม')) {
      return compare('มรสุมสองฤดูของไทย', [
        { heading: 'ตะวันตกเฉียงใต้', lines: ['พ.ค.–ต.ค.', 'พาความชื้นจากมหาสมุทรอินเดีย', 'ฤดูฝน'] },
        { heading: 'ตะวันออกเฉียงเหนือ', lines: ['พ.ย.–ก.พ.', 'ลมเย็นจากจีน', 'ฤดูหนาว'] },
      ]);
    }
    return concept('วัฏจักรน้ำ', 'water_cycle', { note: 'น้ำระเหย ควบแน่นเป็นเมฆ ตกลงมาเป็นฝน ไหลรวมลงแหล่งน้ำ' });
  }

  // 21) Rocks / soil / Earth structure.
  if (has(head, 'หิน', 'ธรณี', 'ดิน', 'โครงสร้างภายในโลก')
    || has(t, 'หินอัคนี', 'หินตะกอน', 'หินแปร', 'ซากดึกดำบรรพ์', 'ชั้นดิน', 'การกัดเซาะ', 'ภูเขาไฟ', 'แผ่นดินไหว')) {
    if (has(t, 'โครงสร้างภายในโลก', 'แก่นโลก', 'เนื้อโลก', 'เปลือกโลก')) {
      return compare('ชั้นโครงสร้างภายในโลก', [
        { heading: 'เปลือกโลก', lines: ['ชั้นนอกสุด บางที่สุด'] },
        { heading: 'เนื้อโลก', lines: ['ชั้นกลาง หนาที่สุด'] },
        { heading: 'แก่นโลก', lines: ['ชั้นในสุด ร้อนที่สุด'] },
      ]);
    }
    return compare('หินสามประเภท', [
      { heading: 'หินอัคนี', lines: ['แมกมา/ลาวาเย็นตัว'] },
      { heading: 'หินตะกอน', lines: ['ตะกอนทับถม อัดแน่น', 'พบซากดึกดำบรรพ์ได้'] },
      { heading: 'หินแปร', lines: ['หินเดิมถูกความร้อน/แรงกด'] },
    ]);
  }

  // 22) Materials and their properties.
  if (has(head, 'วัสดุ', 'สมบัติของสาร', 'สมบัติของสสาร', 'ตัวนำ', 'ฉนวนไฟฟ้า', 'ความหนาแน่น')
    || has(t, 'สมบัติของวัสดุ', 'นำไฟฟ้า', 'ฉนวนไฟฟ้า', 'ยืดหยุ่น', 'ดูดซับน้ำ', 'ความหนาแน่น', 'ทินดอลล์', 'คอลลอยด์')) {
    return compare('เทียบสมบัติวัสดุในโจทย์', [
      { heading: 'สมบัติที่ทดสอบ', lines: ['แข็ง / ยืดหยุ่น / นำไฟฟ้า', 'ดูดซับน้ำ / ลอย–จม'] },
      { heading: 'ผลที่สังเกต', lines: ['เทียบวัสดุแต่ละชนิด', 'ภายใต้เงื่อนไขเดียวกัน'] },
      { heading: 'เลือกใช้', lines: ['สมบัติต้องตรงงานที่ใช้'] },
    ]);
  }

  // 23) Energy conversion / environment (โซลาร์เซลล์ is not light optics).
  if (has(head, 'พลังงาน', 'สิ่งแวดล้อม', 'ทรัพยากร', 'อนุรักษ์น้ำ', 'คุณภาพน้ำ')
    || has(t, 'เปลี่ยนรูปพลังงาน', 'โซลาร์เซลล์', 'พลังงานแสงอาทิตย์', 'เชื้อเพลิง', 'ประหยัดพลังงาน', 'มลพิษ', 'รีไซเคิล', 'เรือนกระจก', 'หลัก 3R')) {
    return flow('การใช้พลังงานและผลกระทบ', ['แหล่งพลังงาน', 'เปลี่ยนรูปเป็นพลังงานที่ใช้', 'งานที่ได้', 'ของเสีย/ผลกระทบ']);
  }

  return givenDataTable(q, 'จัดข้อมูลโจทย์วิทยาศาสตร์ก่อนคิด');
}

/**
 * Returns a generated illustration for Math/Science questions that have none,
 * or null when the question already has one / is another subject.
 */
export function enrichMathScienceIllustration(q: Q): EnrichedIllustration | null {
  if (q.subject !== 'math' && q.subject !== 'science') return null;
  if (q.illustration_type && q.illustration_type !== 'none' && q.illustration_data) return null;
  return q.subject === 'math' ? enrichMath(q) : enrichScience(q);
}

/** Applies enrichment in place on a cloned question object and returns it. */
export function withMathScienceIllustration<T extends Q>(q: T): T {
  const enriched = enrichMathScienceIllustration(q);
  if (enriched) {
    q.illustration_type = enriched.type;
    q.illustration_data = enriched.data;
  }
  return q;
}
