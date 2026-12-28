import React from 'react';

/**
 * Renders fractions (5/8) and mixed numbers (3 1/4) as a real stacked
 * fraction: numerator above a horizontal bar, denominator below.
 * Plain text around the fraction is left untouched. Dates (24/12/2026),
 * classroom labels (ป.6/2) and codes are not converted.
 */
const FRACTION_PATTERN =
  /(?<![\d.A-Za-zก-๛/])(\d{1,3})\s+(\d{1,3})\/(\d{1,3})(?![\d/])|(?<![\d.A-Za-zก-๛/])(\d{1,3})\/(\d{1,3})(?![\d/])/g;

const SKIP_LABEL_PREFIX_RE =
  /(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|เวอร์ชัน|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่)\s*$/i;

const StackedFraction: React.FC<{ numerator: string; denominator: string }> = ({
  numerator,
  denominator,
}) => (
  <span
    className="mx-[0.12em] inline-flex translate-y-[0.18em] flex-col items-center align-baseline leading-none"
    role="img"
    aria-label={`เศษ ${numerator} ส่วน ${denominator}`}
  >
    <span className="border-b border-current px-[0.18em] pb-[0.08em] text-[0.78em] leading-none">
      {numerator}
    </span>
    <span className="px-[0.18em] pt-[0.08em] text-[0.78em] leading-none">{denominator}</span>
  </span>
);

export const MathText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  FRACTION_PATTERN.lastIndex = 0;
  let key = 0;
  while ((match = FRACTION_PATTERN.exec(text)) !== null) {
    const [full, whole, mixedNum, mixedDen, num, den] = match;
    const numerator = mixedNum ?? num;
    const denominator = mixedDen ?? den;
    const before = text.slice(Math.max(0, match.index - 14), match.index);
    // Skip non-math counters such as "ข้อ 1/10", "หน้า 2/5", or "คะแนน 8/10"
    if (SKIP_LABEL_PREFIX_RE.test(before)) continue;
    // A mixed number must have numerator < denominator; otherwise the
    // leading number is a separate quantity (e.g. "5 วัน 24/30" style text).
    if (whole && Number(numerator) >= Number(denominator)) continue;
    if (Number(denominator) === 0) continue;
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    if (whole) parts.push(<span key={key++}>{whole}</span>);
    parts.push(
      <StackedFraction key={key++} numerator={numerator} denominator={denominator} />
    );
    lastIndex = match.index + full.length;
  }
  if (parts.length === 0) return <span className={className}>{text}</span>;
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return <span className={className}>{parts}</span>;
};

export default MathText;
