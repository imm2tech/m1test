/**
 * Hint safety: a hint may teach the method, but must stop before the
 * final substitution. If a hint writes an arithmetic expression using
 * the prompt's own numbers (e.g. "14 + 19 - 1"), the child can copy it
 * straight to the answer, so that hint step is replaced with a safe
 * method hint. Pure functions, shared by server and client.
 */

const THAI_DIGITS: Record<string, string> = {
  '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
  '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9',
};

export function normalizeHintDigits(raw: string): string {
  return (raw || '')
    .replace(/[๐-๙]/g, (ch) => THAI_DIGITS[ch] ?? ch)
    .replace(/−/g, '-')
    .replace(/⁄/g, '/');
}

/** Numbers appearing in a text, as canonical strings ("1,200" -> "1200"). */
export function extractHintNumbers(raw: string): string[] {
  const text = normalizeHintDigits(raw).replace(/(\d),(?=\d{3}\b)/g, '$1');
  const out: string[] = [];
  const re = /\d+(?:\.\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const value = Number(m[0]);
    if (Number.isFinite(value)) out.push(String(value));
  }
  return out;
}

const OPERATOR_RE = /[+\-×xX*÷/=]/;

/**
 * True when the hint contains a ready-to-copy arithmetic expression
 * built from the prompt's numbers: an operator chain whose operands
 * include at least two prompt numbers (counting repeats), or every
 * prompt number when the prompt has only one/two, or an explicit
 * "แทนค่า ... = <prompt number>" substitution.
 */
export function hintLeaksFinalFormula(prompt: string, hint: string): boolean {
  const promptNumbers = extractHintNumbers(prompt);
  if (promptNumbers.length === 0 || !hint) return false;
  const text = normalizeHintDigits(hint)
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    // Clock times and numeric ranges are data, not a formula.
    .replace(/\d{1,2}:\d{2}(?:\s*[-–—]\s*\d{1,2}:\d{2})?/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*[–—]\s*\d+(?:\.\d+)?/g, ' ');

  // Explicit substitution of a prompt number, e.g. "แทนค่า n = 15".
  if (/แทนค่า/.test(text)) {
    const sub = /=\s*(\d+(?:\.\d+)?)/.exec(text);
    if (sub && promptNumbers.includes(String(Number(sub[1])))) return true;
  }

  // Arithmetic chains: number (operator number)+, allowing parentheses
  // and implicit multiplication like 2(15) + 1.
  const chainRe =
    /\(?\s*\d+(?:\.\d+)?\s*\)?(?:\s*(?:[+\-×xX*÷/=]|\()\s*\(?\s*\d+(?:\.\d+)?\s*\)?)+/g;
  let m: RegExpExecArray | null;
  while ((m = chainRe.exec(text)) !== null) {
    const expr = m[0];
    if (!OPERATOR_RE.test(expr) && !expr.includes('(')) continue;
    // A bare fraction/ratio restated from the prompt is not a formula.
    if (/^\(?\s*\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*\)?$/.test(expr.trim())) continue;
    // A bare fraction or ratio restated from the prompt is not a formula.
    const operands = extractHintNumbers(expr);
    if (operands.length < 2) continue;
    const remaining = [...promptNumbers];
    let matched = 0;
    for (const operand of operands) {
      const idx = remaining.indexOf(operand);
      if (idx >= 0) {
        remaining.splice(idx, 1);
        matched += 1;
      }
    }
    if (matched >= 2) return true;
    if (matched >= 1 && matched === promptNumbers.length) return true;
  }
  return false;
}

const SAFE_FINAL_HINTS: Record<string, string> = {
  math: 'หยุดก่อนคำนวณขั้นสุดท้าย: ตรวจว่าค่าแต่ละค่าที่จะใช้แทนปริมาณใดในโจทย์ และหน่วยตรงกับที่โจทย์ถามหรือไม่ แล้วจึงคำนวณเอง',
  aptitude: 'หยุดก่อนสรุปขั้นสุดท้าย: ตรวจว่าเงื่อนไขทุกข้อถูกใช้ครบและไม่มีเงื่อนไขใดขัดกัน แล้วจึงสรุปเอง',
  science: 'หยุดก่อนสรุปขั้นสุดท้าย: เทียบหลักการกับเงื่อนไขในโจทย์อีกครั้ง แล้วตัดตัวเลือกที่ขัดกับหลักการนั้น',
  english: 'หยุดก่อนเลือกขั้นสุดท้าย: อ่านบริบททั้งประโยคอีกครั้ง แล้วเลือกคำตอบที่สอดคล้องกับความหมายรวม',
  thai: 'หยุดก่อนสรุปขั้นสุดท้าย: จับใจความสำคัญและจุดประสงค์ของผู้เขียน แล้วเทียบตัวเลือกกับเนื้อเรื่องอีกครั้ง',
  social: 'หยุดก่อนสรุปขั้นสุดท้าย: วิเคราะห์เหตุและผลจากข้อมูลในโจทย์ แล้วเลือกข้อสรุปที่ข้อมูลสนับสนุนจริง',
};

const SAFE_METHOD_HINTS: Record<string, string> = {
  math: 'แยกโจทย์เป็นขั้น ๆ ว่าต้องหาอะไรก่อน แล้วคิดตามความสัมพันธ์ของปริมาณโดยยังไม่แทนตัวเลขขั้นสุดท้าย',
  aptitude: 'หาเงื่อนไขและกฎที่ซ่อนอยู่ในโจทย์ก่อน แล้วทดสอบตัวเลือกกับกฎนั้นทีละข้อ',
  science: 'ใช้หลักการทางวิทยาศาสตร์เทียบกับเงื่อนไขในโจทย์ แล้วตัดตัวเลือกที่ขัดกับหลักการนั้น',
  english: 'อ่านบริบททั้งประโยคก่อน แล้วเลือกคำตอบที่สอดคล้องกับความหมายรวม',
  thai: 'จับใจความสำคัญและจุดประสงค์ของผู้เขียนก่อน แล้วเทียบตัวเลือกกับเนื้อเรื่อง',
  social: 'วิเคราะห์เหตุและผลจากข้อมูลในโจทย์ แล้วเลือกข้อสรุปที่ข้อมูลสนับสนุนจริง',
};

function isQueuePrompt(prompt: string): boolean {
  return /เข้าแถว|หัวแถว|ท้ายแถว/.test(prompt);
}

/**
 * Returns the hint unchanged when safe; replaces a leaking hint step
 * with a method hint that stops before the final calculation.
 * Combined "ขั้นที่ 1: ... | ขั้นที่ 2: ... | ขั้นที่ 3: ..." hints are
 * sanitised segment by segment so safe steps survive.
 */
export function sanitizeHintText(
  prompt: string,
  hint: string,
  subject?: string,
  stepIndex?: number
): string {
  const raw = (hint || '').trim();
  if (!raw) return raw;
  if (raw.includes('|') && /ขั้นที่\s*[123]/.test(raw)) {
    return raw
      .split('|')
      .map((segment, idx) => {
        const labelMatch = /^(\s*ขั้นที่\s*[123]\s*:\s*)([\s\S]*)$/.exec(segment);
        if (!labelMatch) return sanitizeHintText(prompt, segment.trim(), subject, idx);
        return `${labelMatch[1]}${sanitizeHintText(prompt, labelMatch[2].trim(), subject, idx)}`;
      })
      .join(' | ');
  }
  if (!hintLeaksFinalFormula(prompt, raw)) return raw;
  if (isQueuePrompt(prompt)) {
    return 'ลองวาดแถวและทำเครื่องหมายคนที่นับจากทั้งสองด้าน คนนับซ้ำคือใคร และเมื่อรวมสองด้านต้องปรับการนับอย่างไรโดยไม่นับคนเดิมสองครั้ง';
  }
  const key = subject && SAFE_FINAL_HINTS[subject] ? subject : 'aptitude';
  return stepIndex === 2 || /ขั้นสุดท้าย|สุดท้าย/.test(raw)
    ? SAFE_FINAL_HINTS[key]
    : SAFE_METHOD_HINTS[key];
}

export function sanitizeHintSteps(
  prompt: string,
  hints: readonly string[],
  subject?: string
): string[] {
  return hints.map((hint, idx) => sanitizeHintText(prompt, hint, subject, idx));
}
