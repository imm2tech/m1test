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
  variant: 'flow' | 'compare' | 'scale' | 'force' | 'particles' | 'sequence',
  extra: Record<string, unknown>
): EnrichedIllustration {
  return {
    type: 'concept_diagram',
    data: { title: clip(title, 44), variant, caption: 'แผนภาพช่วยคิดจากเงื่อนไขในโจทย์ (แตะเพื่อขยาย)', ...extra },
  };
}

function flow(title: string, steps: string[], note?: string): EnrichedIllustration {
  return concept(title, 'flow', { steps: steps.slice(0, 4).map((s) => clip(s, 22)), note });
}

function compare(
  title: string,
  columns: Array<{ heading: string; lines: string[] }>,
  note?: string
): EnrichedIllustration {
  return concept(title, 'compare', {
    columns: columns.slice(0, 3).map((c) => ({
      heading: clip(c.heading, 20),
      lines: c.lines.slice(0, 3).map((l) => clip(l, 24)),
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
      bars: bars.map((b) => ({ ...b, label: clip(b.label, 14), units: Math.max(1, Math.min(10, Math.round(b.units))) })),
      totalLabel,
      caption: 'บาร์โมเดลช่วยคิด (แตะเพื่อขยาย)',
    },
  };
}

/** Question-specific scaffold table used only when no semantic diagram matches. */
function givenDataTable(q: Q, title: string): EnrichedIllustration {
  const nums = numbersIn(q.question).slice(0, 6);
  const rows: string[][] = [['หัวข้อ', clip(q.subtopic || q.topic, 34)]];
  if (nums.length > 0) rows.push(['ตัวเลขที่โจทย์ให้', nums.map(fmt).join(' , ')]);
  const ask = q.question.split(/จง|ข้อใด|เท่าใด|กี่|หรือไม่/).pop()?.trim();
  rows.push(['สิ่งที่ต้องหา', ask ? clip(ask.replace(/[?.。]+$/, ''), 34) : '?']);
  return table(title, ['จัดข้อมูลก่อนคิด', 'รายละเอียด'], rows);
}

/* ------------------------------------------------------------------ MATH */

function enrichMath(q: Q): EnrichedIllustration {
  const t = `${q.topic} ${q.subtopic} ${q.question}`;
  const nums = numbersIn(q.question);

  // "Which shape is it?" questions must not draw/name the answer shape.
  if (has(q.question, 'ชนิดใด', 'รูปใด', 'เรียกว่าอะไร') && has(t, 'สี่เหลี่ยม', 'สามเหลี่ยม', 'รูปเรขาคณิต')) {
    return compare('เทียบสมบัติของรูปสี่เหลี่ยม', [
      { heading: 'ด้านขนาน 1 คู่', lines: ['อีกคู่ไม่ขนานกัน'] },
      { heading: 'ด้านขนาน 2 คู่', lines: ['ด้านตรงข้ามขนานและเท่ากัน'] },
      { heading: 'มุมและด้าน', lines: ['มุมฉากทุกมุมหรือไม่', 'ด้านเท่ากันทุกด้านหรือไม่'] },
    ], 'จับคู่สมบัติในโจทย์กับกลุ่มรูป แล้วจึงเลือกชื่อรูป');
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
    return { type: 'geometry', data: { shape: 'trapezoid', title: 'แผนภาพรูปสี่เหลี่ยมคางหมู', top: 'ด้านคู่ขนานด้านหนึ่ง', bottom: 'ด้านคู่ขนานอีกด้าน', height: 'สูง = ?' } };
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
    return { type: 'geometry', data: { shape: 'right_triangle', title: 'แผนภาพสามเหลี่ยมมุมฉาก', base: 'ด้านประกอบมุมฉาก', height: 'ด้านประกอบมุมฉาก', hyp: 'ด้านตรงข้ามมุมฉาก = ?' } };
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
  if (has(t, 'สี่เหลี่ยม', 'พื้นที่', 'เส้นรอบรูป', 'มุม', 'เรขาคณิต', 'แปลง', 'สวน', 'รั้ว', 'ปูกระเบื้อง', 'ทาสี')) {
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

  // --- Fractions / decimals / percent / ratio ---
  const frac = fractionIn(q.question);
  if (frac || has(t, 'เศษส่วน')) {
    const den = frac?.den ?? 8;
    const num = frac ? Math.min(frac.num, den) : Math.floor(den / 2);
    if (den <= 12) {
      return {
        type: 'fraction_number_line',
        data: {
          title: frac ? `แถบเศษส่วน ${frac.num}/${frac.den} จากโจทย์` : 'แถบเศษส่วนและเส้นจำนวน',
          divisions: den,
          highlightStep: num,
          markerLabel: frac ? `${frac.num}/${frac.den}` : 'P = ?',
          start: '0',
          end: '1',
          caption: 'แถบเศษส่วนช่วยคิด (แตะเพื่อขยาย)',
        },
      };
    }
    return barModel('บาร์โมเดลเศษส่วน', [
      { label: 'ส่วนที่โจทย์ให้', units: Math.min(10, num), note: frac ? `${frac.num} ส่วน` : '' },
      { label: 'ทั้งหมด', units: 10, note: frac ? `${frac.den} ส่วนเท่า ๆ กัน` : '' },
    ]);
  }
  if (has(t, 'ทศนิยม', 'ค่าประจำหลัก', 'รูปกระจาย', 'จำนวนนับ', 'หลักหน่วย', 'ปัดเศษ', 'ประมาณค่า')) {
    const big = nums.find((n) => n >= 1000) ?? nums[0];
    return table('ตารางค่าประจำหลัก', ['หลัก', 'ค่าของเลขโดด'], [
      ['จำนวนในโจทย์', big !== undefined ? fmt(big) : '?'],
      ['แยกตามหลัก', 'ล้าน · แสน · หมื่น · พัน · ร้อย · สิบ · หน่วย'],
      ['ระวัง', 'หลักที่ไม่มีเลขต้องเติม 0'],
    ]);
  }
  if (has(t, 'ร้อยละ', 'เปอร์เซ็นต์', '%', 'กำไร', 'ขาดทุน', 'ส่วนลด', 'ดอกเบี้ย', 'ภาษี', 'ความเข้มข้น')) {
    const pct = numberAfter(t, 'ร้อยละ') ?? nums.find((n) => n > 0 && n <= 100);
    return {
      type: 'bar_model',
      data: {
        title: 'บาร์โมเดลร้อยละ (ฐาน = 100%)',
        proportionalMode: true,
        bars: [
          { label: 'ฐานเดิม', units: 100, valuePercent: 100, note: '100%' },
          { label: 'ส่วนที่เปลี่ยน', units: pct ?? 25, valuePercent: pct ?? 25, note: pct ? `${fmt(pct)}% ของฐาน` : '? %' },
          { label: 'ผลลัพธ์', units: 100, isUnknown: true, note: 'หา = ?' },
        ],
        caption: 'บาร์โมเดลร้อยละ (แตะเพื่อขยาย)',
      },
    };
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
    return flow('แผนภาพการเดินทาง', ['จุดเริ่ม', 'เคลื่อนที่ตามเงื่อนไขโจทย์', 'จุดที่พบกัน / ถึงปลายทาง', 'ระยะทางรวม = ?'], 'ระยะทาง = อัตราเร็ว × เวลา แยกคิดทีละช่วง');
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
  if (has(t, 'เวลา', 'นาฬิกา', 'ชั่วโมง', 'นาที', 'ปฏิทิน', 'วันในสัปดาห์')) {
    return flow('เส้นเวลา', ['เวลาเริ่มต้นในโจทย์', 'บวก/ลบช่วงเวลา', 'แปลงหน่วยให้ตรงกัน', 'เวลาที่ถาม = ?'], 'ระวัง 1 ชั่วโมง = 60 นาที ไม่ใช่ 100 นาที');
  }
  if (has(t, 'เงิน', 'ราคา', 'ซื้อ', 'ขาย', 'ทอน', 'เหรียญ', 'ธนบัตร', 'แลกเงิน', 'อัตราแลกเปลี่ยน')) {
    return barModel('บาร์โมเดลเงินและราคา', [
      { label: 'ราคาต่อหน่วย', units: 3, note: 'จากโจทย์' },
      { label: 'จำนวนหน่วย', units: 6, note: 'จากโจทย์' },
      { label: 'ยอดรวม', units: 9, note: 'หา = ?' },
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
  const nums = numbersIn(q.question);

  if (has(t, 'วงจรไฟฟ้า', 'หลอดไฟ', 'หลอดไฟฟ้า', 'เซลล์ไฟฟ้า', 'ถ่านไฟฉาย', 'ต่อแบบอนุกรม', 'ต่อแบบขนาน', 'สวิตช์')) {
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
  if (has(t, 'แรงลัพธ์', 'แรงดึง', 'แรงผลัก', 'ออกแรง', 'นิวตัน', 'แรงเสียดทาน', 'แรงโน้มถ่วง', 'น้ำหนัก', 'คาน', 'รอก', 'ลิ่ม', 'พื้นเอียง', 'เครื่องกล')) {
    const forces = nums.filter((n) => n > 0 && n <= 10000).slice(0, 2);
    return concept('แผนภาพแรงที่กระทำต่อวัตถุ', 'force', {
      leftLabel: forces[0] !== undefined ? `${fmt(forces[0])} N` : 'แรงทางซ้าย',
      rightLabel: forces[1] !== undefined ? `${fmt(forces[1])} N` : 'แรงทางขวา',
      objectLabel: 'วัตถุในโจทย์',
      note: 'แรงทิศเดียวกันบวกกัน แรงทิศตรงข้ามหักล้างกัน',
    });
  }
  if (has(t, 'แม่เหล็ก', 'ขั้วเหนือ', 'ขั้วใต้', 'เข็มทิศ')) {
    return compare('ขั้วแม่เหล็กและการดูด–ผลัก', [
      { heading: 'ขั้ว N', lines: ['ชี้ไปทิศเหนือ', 'ดูดขั้ว S'] },
      { heading: 'ขั้ว S', lines: ['ชี้ไปทิศใต้', 'ดูดขั้ว N'] },
      { heading: 'ขั้วเหมือนกัน', lines: ['ผลักกัน', 'ขั้วต่างกันดูดกัน'] },
    ]);
  }
  if (has(t, 'ไฟฟ้าสถิต', 'ประจุไฟฟ้า', 'ลูกโป่งถู', 'เศษกระดาษ')) {
    return flow('เกิดประจุไฟฟ้าสถิต', ['ถูวัตถุสองชนิด', 'ประจุถ่ายโอน', 'วัตถุมีประจุตรงข้าม', 'ดูดวัตถุเบาใกล้ ๆ']);
  }
  if (has(t, 'แสง', 'เงา', 'กระจก', 'เลนส์', 'สะท้อน', 'หักเห', 'ตัวกลางโปร่ง', 'รุ้ง', 'ปริซึม')) {
    return flow('เส้นทางของแสง', ['แหล่งกำเนิดแสง', 'เดินทางเป็นเส้นตรง', 'ตกกระทบวัตถุ/ตัวกลาง', 'สะท้อนหรือหักเหเข้าตา'], 'แยกให้ออกว่าโจทย์พูดถึงการสะท้อนหรือการหักเห');
  }
  if (has(t, 'เสียง', 'เดซิเบล', 'ตัวกลางของเสียง', 'การสั่น', 'ระดับเสียง', 'ความดัง')) {
    return flow('เสียงเดินทางถึงหู', ['วัตถุสั่น', 'ตัวกลางสั่นตาม', 'คลื่นเสียงแพร่ไป', 'แก้วหูรับการสั่น'], 'เสียงต้องอาศัยตัวกลาง ต่างจากแสง');
  }
  if (has(t, 'ความร้อน', 'ถ่ายโอนความร้อน', 'นำความร้อน', 'พาความร้อน', 'แผ่รังสี', 'ฉนวน', 'อุณหภูมิ', 'เทอร์มอมิเตอร์', 'ขยายตัว')) {
    return compare('การถ่ายโอนความร้อน 3 แบบ', [
      { heading: 'การนำ', lines: ['ผ่านของแข็ง', 'อนุภาคสั่นส่งต่อ'] },
      { heading: 'การพา', lines: ['ของเหลว/แก๊สไหลพาไป'] },
      { heading: 'การแผ่รังสี', lines: ['ไม่ต้องอาศัยตัวกลาง', 'เช่น ความร้อนจากดวงอาทิตย์'] },
    ], 'ความร้อนไหลจากที่ร้อนกว่าไปเย็นกว่าเสมอ');
  }
  if (has(t, 'สถานะ', 'ของแข็ง', 'ของเหลว', 'แก๊ส', 'หลอมเหลว', 'ระเหย', 'ควบแน่น', 'ระเหิด', 'แข็งตัว', 'เดือด', 'จุดเยือกแข็ง', 'จุดเดือด')) {
    return concept('อนุภาคในสถานะของสสาร', 'particles', {
      note: 'รับความร้อนอนุภาคเคลื่อนเร็วขึ้น ปล่อยความร้อนเคลื่อนช้าลง',
    });
  }
  if (has(t, 'แยกสาร', 'กรอง', 'ร่อน', 'ระเหยแห้ง', 'ตกตะกอน', 'สารเนื้อผสม', 'สารละลาย', 'ละลาย', 'ตัวทำละลาย', 'อิ่มตัว')) {
    return compare('เลือกวิธีแยกสารตามสมบัติ', [
      { heading: 'ขนาดต่างกัน', lines: ['ร่อน / กรอง'] },
      { heading: 'ละลายในน้ำ', lines: ['ระเหยแห้ง / ตกผลึก'] },
      { heading: 'สมบัติเฉพาะ', lines: ['แม่เหล็กดูดเหล็ก', 'ลอย–จมในน้ำ'] },
    ]);
  }
  if (has(t, 'กรด', 'เบส', 'pH', 'อินดิเคเตอร์', 'กระดาษลิตมัส')) {
    return concept('สเกลกรด–เบส (pH)', 'scale', {
      leftLabel: 'กรด pH ต่ำ',
      midLabel: 'กลาง pH 7',
      rightLabel: 'เบส pH สูง',
      note: 'เทียบสารในโจทย์ว่าอยู่ฝั่งใดของสเกล',
    });
  }
  if (has(t, 'การเปลี่ยนแปลงทางเคมี', 'การเปลี่ยนแปลงของสาร', 'ผันกลับ', 'สนิม', 'เผาไหม้', 'ปฏิกิริยา', 'สารใหม่')) {
    return compare('แยกการเปลี่ยนแปลงของสาร', [
      { heading: 'ทางกายภาพ', lines: ['เปลี่ยนรูปร่าง/สถานะ', 'ยังเป็นสารเดิม'] },
      { heading: 'ทางเคมี', lines: ['เกิดสารใหม่', 'สังเกตสี กลิ่น แก๊ส ตะกอน'] },
    ]);
  }
  if (has(t, 'สังเคราะห์ด้วยแสง', 'พืช', 'ราก', 'ลำต้น', 'ใบ', 'ดอก', 'เกสร', 'เมล็ด', 'งอก', 'คลอโรฟิลล์')) {
    if (has(t, 'สังเคราะห์ด้วยแสง')) {
      return flow('การสังเคราะห์ด้วยแสง', ['แสงแดด + น้ำ', 'คาร์บอนไดออกไซด์เข้าทางใบ', 'ใบสร้างอาหาร (แป้ง)', 'ปล่อยออกซิเจน'], 'ปัจจัยครบพืชจึงสร้างอาหารได้');
    }
    return flow('ส่วนประกอบของพืชและหน้าที่', ['รากดูดน้ำ', 'ลำต้นลำเลียง', 'ใบสร้างอาหาร', 'ดอกสืบพันธุ์']);
  }
  if (has(t, 'ย่อยอาหาร', 'กระเพาะ', 'ลำไส้', 'สารอาหาร', 'วิตามิน', 'โปรตีน', 'คาร์โบไฮเดรต', 'ไขมัน', 'อาหารหลัก')) {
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
  if (has(t, 'หัวใจ', 'เลือด', 'หลอดเลือด', 'ปอด', 'หายใจ', 'สมอง', 'กระดูก', 'กล้ามเนื้อ', 'ระบบร่างกาย', 'อวัยวะ')) {
    const system = has(t, 'หายใจ', 'ปอด') ? ['จมูก', 'หลอดลม', 'ปอด', 'ถุงลม']
      : has(t, 'หัวใจ', 'เลือด') ? ['หัวใจ', 'หลอดเลือดแดง', 'ร่างกาย', 'หลอดเลือดดำ']
      : ['อวัยวะรับสัมผัส', 'เส้นประสาท', 'สมอง', 'กล้ามเนื้อ'];
    return {
      type: 'human_body',
      data: { title: 'ลำดับการทำงานของระบบร่างกาย', steps: system, note: 'ไล่ลำดับจากต้นทางไปปลายทางตามโจทย์', caption: 'แผนภาพระบบร่างกาย (แตะเพื่อขยาย)' },
    };
  }
  if (has(t, 'โซ่อาหาร', 'ผู้ผลิต', 'ผู้บริโภค', 'ผู้ย่อยสลาย', 'ระบบนิเวศ', 'สิ่งมีชีวิต', 'ปรับตัว', 'ที่อยู่อาศัย', 'ความสัมพันธ์', 'พึ่งพา', 'ปรสิต', 'เหยื่อ', 'ผู้ล่า')) {
    return flow('โซ่อาหารและการถ่ายทอดพลังงาน', ['ผู้ผลิต (พืช)', 'ผู้บริโภคพืช', 'ผู้บริโภคสัตว์', 'ผู้ย่อยสลาย'], 'ลูกศรชี้ไปทางผู้ที่ได้รับพลังงาน');
  }
  if (has(t, 'สัตว์', 'กระดูกสันหลัง', 'เลี้ยงลูกด้วยนม', 'สัตว์ปีก', 'สัตว์เลื้อยคลาน', 'ครึ่งบกครึ่งน้ำ', 'ปลา', 'แมลง', 'วงจรชีวิต', 'ตัวอ่อน', 'ดักแด้')) {
    if (has(t, 'วงจรชีวิต', 'ดักแด้', 'ตัวอ่อน')) {
      return flow('วงจรชีวิตสัตว์', ['ไข่', 'ตัวอ่อน', 'ดักแด้ / วัยเด็ก', 'ตัวเต็มวัย']);
    }
    return compare('จัดกลุ่มสัตว์ตามลักษณะ', [
      { heading: 'มีกระดูกสันหลัง', lines: ['ปลา ครึ่งบกครึ่งน้ำ', 'เลื้อยคลาน นก เลี้ยงลูกด้วยนม'] },
      { heading: 'ไม่มีกระดูกสันหลัง', lines: ['แมลง แมง', 'หอย ไส้เดือน'] },
      { heading: 'เกณฑ์ในโจทย์', lines: ['ดูขน เกล็ด วิธีออกลูก', 'และการหายใจ'] },
    ]);
  }
  if (has(t, 'วัฏจักรน้ำ', 'ระเหยของน้ำ', 'เมฆ', 'ฝน', 'มรสุม', 'ลมฟ้าอากาศ', 'พายุ', 'น้ำท่วม', 'ภัยธรรมชาติ', 'เรือนกระจก', 'โลกร้อน', 'ชั้นบรรยากาศ', 'อากาศ')) {
    if (has(t, 'มรสุม')) {
      return compare('มรสุมสองฤดูของไทย', [
        { heading: 'ตะวันตกเฉียงใต้', lines: ['พ.ค.–ต.ค.', 'พาความชื้นจากมหาสมุทรอินเดีย', 'ฤดูฝน'] },
        { heading: 'ตะวันออกเฉียงเหนือ', lines: ['พ.ย.–ก.พ.', 'ลมเย็นจากจีน', 'ฤดูหนาว'] },
      ]);
    }
    return flow('วัฏจักรน้ำ', ['น้ำระเหย', 'ไอน้ำควบแน่นเป็นเมฆ', 'ฝนตกลงมา', 'ไหลรวมลงแหล่งน้ำ']);
  }
  if (has(t, 'ดวงจันทร์', 'ข้างขึ้น', 'ข้างแรม', 'จันทรุปราคา', 'สุริยุปราคา', 'เงามืด')) {
    return flow('ตำแหน่งดวงอาทิตย์–โลก–ดวงจันทร์', ['ดวงอาทิตย์ให้แสง', 'โลกโคจรและหมุนรอบตัวเอง', 'ดวงจันทร์โคจรรอบโลก', 'เห็นรูปร่าง/เงาตามตำแหน่ง']);
  }
  if (has(t, 'โลก', 'ดวงอาทิตย์', 'ระบบสุริยะ', 'ดาวเคราะห์', 'ดาวฤกษ์', 'กลุ่มดาว', 'กลางวัน', 'กลางคืน', 'ฤดูกาล', 'โคจร', 'หมุนรอบตัวเอง', 'อวกาศ', 'ดาราศาสตร์')) {
    return compare('แยกการเคลื่อนที่ของโลก', [
      { heading: 'หมุนรอบตัวเอง', lines: ['ครบรอบ 1 วัน', 'เกิดกลางวัน–กลางคืน'] },
      { heading: 'โคจรรอบดาวศูนย์กลาง', lines: ['ครบรอบ 1 ปี', 'ร่วมกับแกนเอียงเกิดฤดูกาล'] },
      { heading: 'ดวงจันทร์โคจรรอบโลก', lines: ['ครบรอบประมาณ 1 เดือน', 'เกิดข้างขึ้น–ข้างแรม'] },
    ]);
  }
  if (has(t, 'หิน', 'แร่', 'ซากดึกดำบรรพ์', 'ดิน', 'ชั้นดิน', 'การกัดเซาะ', 'ภูเขาไฟ', 'แผ่นดินไหว', 'ธรณี')) {
    return compare('หินสามประเภท', [
      { heading: 'หินอัคนี', lines: ['แมกมา/ลาวาเย็นตัว'] },
      { heading: 'หินตะกอน', lines: ['ตะกอนทับถม อัดแน่น', 'พบซากดึกดำบรรพ์ได้'] },
      { heading: 'หินแปร', lines: ['หินเดิมถูกความร้อน/แรงกด'] },
    ]);
  }
  if (has(t, 'วัสดุ', 'สมบัติของวัสดุ', 'นำไฟฟ้า', 'ฉนวนไฟฟ้า', 'ยืดหยุ่น', 'แข็ง', 'เหนียว', 'ดูดซับน้ำ', 'ลอย', 'จม', 'ความหนาแน่น')) {
    return compare('เทียบสมบัติวัสดุในโจทย์', [
      { heading: 'สมบัติที่ทดสอบ', lines: ['แข็ง / ยืดหยุ่น / นำไฟฟ้า', 'ดูดซับน้ำ / ลอย–จม'] },
      { heading: 'ผลที่สังเกต', lines: ['เทียบวัสดุแต่ละชนิด', 'ภายใต้เงื่อนไขเดียวกัน'] },
      { heading: 'เลือกใช้', lines: ['สมบัติต้องตรงงานที่ใช้'] },
    ]);
  }
  if (has(t, 'ตัวแปร', 'การทดลอง', 'สมมติฐาน', 'สังเกต', 'ลงความเห็น', 'กระบวนการทางวิทยาศาสตร์', 'ควบคุม')) {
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
  if (has(t, 'พลังงาน', 'เชื้อเพลิง', 'ไฟฟ้าในบ้าน', 'ประหยัดพลังงาน', 'ทรัพยากร', 'มลพิษ', 'ขยะ', 'รีไซเคิล', 'สิ่งแวดล้อม')) {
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
