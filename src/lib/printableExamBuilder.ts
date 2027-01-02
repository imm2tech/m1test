import { CHOICE_LABELS, GradeLevel, IllustrationType, SUBJECT_MAP, SubjectKey } from '../types/exam';
import { getSessionToken } from './sessionToken';
import { getBangkokDateKey } from './dateUtils';

export type PrintablePreset =
  | 'general_5subj'
  | 'gifted_smte'
  | 'ep_program'
  | 'custom'
  | 'wrong_book';

export interface PrintableQuestionItem {
  number: number;
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: string;
  gradeLevel: GradeLevel;
  question: string;
  choices: [string, string, string, string];
  recommendedSeconds: number;
  illustration_type?: IllustrationType;
  illustration_data?: Record<string, unknown>;
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
}

export interface PrintableExamSheetResponse {
  ok: true;
  sheetId: string;
  generatedAt: string;
  title: string;
  preset: string;
  gradeLevel: GradeLevel | 'all';
  examTrack: string;
  totalQuestions: number;
  estimatedMinutes: number;
  answerKeyIncluded: boolean;
  answerKeyAuthorized: boolean;
  answerKeyNoticeTh: string;
  questions: PrintableQuestionItem[];
}

export interface PrintableExamRequest {
  preset: PrintablePreset;
  title?: string;
  subject?: SubjectKey | 'all';
  gradeLevel?: GradeLevel | 'all';
  examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
  count: number;
  includeAnswerKey: boolean;
  questionIds?: string[];
  /** Parent only: linked student the answer key is for. */
  studentId?: string;
}

export async function generatePrintableExamSheet(
  payload: PrintableExamRequest
): Promise<PrintableExamSheetResponse> {
  const token = getSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 20000);
  let res: Response;
  try {
    res = await fetch('/api/printable-exam/generate', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('เซิร์ฟเวอร์ตอบสนองช้ากว่ากำหนด ชุดพิมพ์ยังไม่ถูกสร้าง กรุณากดลองใหม่อีกครั้ง');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string } & Partial<PrintableExamSheetResponse>;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'ไม่สามารถสร้างชุดข้อสอบพิมพ์กระดาษได้ในขณะนี้');
  }
  return data as PrintableExamSheetResponse;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const FRACTION_HTML_RE =
  /(?<![\d.A-Za-zก-๛/])(\d{1,3})\s+(\d{1,3})\/(\d{1,3})(?![\d/])|(?<![\d.A-Za-zก-๛/])(\d{1,3})\/(\d{1,3})(?![\d/])/g;

const SKIP_FRAC_PREFIX_RE =
  /(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|เวอร์ชัน|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่|วันที่|ป\.|ม\.)\s*$/i;

const UNICODE_FRAC_HTML_MAP: Record<string, string> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

const UNICODE_FRAC_HTML_RE = /[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g;

/**
 * Escapes untrusted HTML FIRST, then converts safe numeric fractions (5/8),
 * Unicode vulgar fractions (½), and mixed numbers (2 3/4) to stacked print-ready `.frac` HTML spans.
 */
function formatMathFractionsHtml(raw: unknown): string {
  const escaped = escapeHtml(raw).replace(UNICODE_FRAC_HTML_RE, (ch) => UNICODE_FRAC_HTML_MAP[ch] ?? ch);
  FRACTION_HTML_RE.lastIndex = 0;
  return escaped.replace(
    FRACTION_HTML_RE,
    (full, whole, mixedNum, mixedDen, num, den, offset: number, source: string) => {
      const numerator = String(mixedNum ?? num);
      const denominator = String(mixedDen ?? den);
      const before = source.slice(Math.max(0, offset - 18), offset);
      if (SKIP_FRAC_PREFIX_RE.test(before)) return full;
      if (whole && Number(numerator) >= Number(denominator)) return full;
      if (Number(denominator) === 0) return full;
      const fracHtml = `<span class="frac"><span class="num">${numerator}</span><span class="den">${denominator}</span></span>`;
      return whole ? `${whole}${fracHtml}` : fracHtml;
    }
  );
}

function sanitizeInlineSvg(raw: string): string {
  const trimmed = raw.trim();
  if (!/^<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed)) return '';
  return trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

export function printableGradeLabel(grade: GradeLevel | 'all'): string {
  if (grade === 'P4') return 'ประถมศึกษาปีที่ 4 (ป.4)';
  if (grade === 'P5') return 'ประถมศึกษาปีที่ 5 (ป.5)';
  if (grade === 'P6') return 'ประถมศึกษาปีที่ 6 (ป.6)';
  return 'ทุกระดับชั้น (ป.4–ป.6)';
}

function buildFallbackCardIllustrationHtml(q: PrintableQuestionItem): string {
  const d = q.illustration_data;
  if (!d || typeof d !== 'object') return '';
  if (q.illustration_type === 'chart_table' && d.kind === 'pie' && Array.isArray(d.slices) && d.slices.length >= 2) {
    const title = typeof d.title === 'string' && d.title.trim() ? d.title : 'แผนภูมิรูปวงกลม';
    const slices = d.slices as Array<{ label?: unknown; pct?: unknown; isUnknown?: unknown }>;
    const colors = ['#0284C7', '#16A34A', '#F59E0B', '#DB2777', '#7C3AED', '#0D9488', '#EA580C', '#64748B'];
    const total = slices.reduce((sum, sl) => sum + Math.max(0, Number(sl.pct) || 0), 0) || 100;
    const cx = 110;
    const cy = 104;
    const r = 84;
    let angle = -90;
    const parts: string[] = [];
    const legend: string[] = [];
    slices.forEach((sl, i) => {
      const pct = Math.max(0, Number(sl.pct) || 0);
      const sweep = (pct / total) * 360;
      const a0 = (angle * Math.PI) / 180;
      const a1 = ((angle + sweep) * Math.PI) / 180;
      angle += sweep;
      const x0 = cx + r * Math.cos(a0);
      const y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1);
      const y1 = cy + r * Math.sin(a1);
      const large = sweep > 180 ? 1 : 0;
      const unknown = Boolean(sl.isUnknown);
      parts.push(
        `<path d="M ${cx} ${cy} L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z" fill="${unknown ? '#FEF3C7' : colors[i % colors.length]}" stroke="#fff" stroke-width="2"${unknown ? ' stroke-dasharray="6 3"' : ''}/>`
      );
      legend.push(
        `<div><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${unknown ? '#FEF3C7' : colors[i % colors.length]};border:1px solid #94a3b8"></span> ${escapeHtml(String(sl.label ?? ''))} ${unknown ? '?%' : `${pct}%`}</div>`
      );
    });
    const totalLabel = typeof d.totalLabel === 'string' ? d.totalLabel : 'ทั้งวงกลม 100%';
    return `<div class="q-card-illus q-chart-table"><div class="q-card-title">${escapeHtml(title)}</div><div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 220 208" width="220" height="208" role="img" aria-label="${escapeHtml(title)}">${parts.join('')}</svg><div>${legend.join('')}<div style="color:#475569">${escapeHtml(totalLabel)}</div></div></div></div>`;
  }
  if (q.illustration_type === 'chart_table') {
    const title = typeof d.title === 'string' && d.title.trim() ? d.title : 'ตารางข้อมูลประกอบโจทย์';
    const headers = Array.isArray(d.headers) ? d.headers.map((h) => String(h)) : [];
    const rowsRaw = Array.isArray(d.rows) ? d.rows : [];
    const rows = rowsRaw.map((r) => (Array.isArray(r) ? r.map((c) => String(c)) : [String(r)]));
    if (headers.length === 0 && rows.length === 0) return '';
    const headHtml = headers.length
      ? `<thead><tr>${headers.map((h) => `<th>${formatMathFractionsHtml(h)}</th>`).join('')}</tr></thead>`
      : '';
    const bodyHtml = rows
      .map((r) => `<tr>${r.map((c) => `<td>${formatMathFractionsHtml(c)}</td>`).join('')}</tr>`)
      .join('');
    return `<div class="q-card-illus q-chart-table"><div class="q-card-title">${escapeHtml(title)}</div><div class="table-scroll"><table class="q-table">${headHtml}<tbody>${bodyHtml}</tbody></table></div></div>`;
  }
  if (q.illustration_type === 'english_scene') {
    const title = escapeHtml(typeof d.title === 'string' ? d.title : 'NOTICE');
    const lines = Array.isArray(d.lines) ? d.lines.map((l) => String(l)) : [];
    if (lines.length === 0) return '';
    const footer = typeof d.footer === 'string' && d.footer.trim() ? `<div class="q-card-foot">${escapeHtml(d.footer)}</div>` : '';
    const linesHtml = lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('');
    return `<div class="q-card-illus q-card-eng"><div class="q-card-title">${title}</div><div class="q-card-body">${linesHtml}</div>${footer}</div>`;
  }
  if (q.illustration_type === 'thai_reading') {
    const title = escapeHtml(typeof d.title === 'string' ? d.title : 'บทอ่าน / ข้อความประกอบโจทย์');
    const passage = typeof d.passage === 'string' ? d.passage.trim() : '';
    if (!passage) return '';
    const note = typeof d.note === 'string' && d.note.trim() ? `<div class="q-card-foot">${escapeHtml(d.note)}</div>` : '';
    return `<div class="q-card-illus q-card-thai"><div class="q-card-title">${title}</div><div class="q-card-body">${formatMathFractionsHtml(passage).replace(/\n/g, '<br/>')}</div>${note}</div>`;
  }
  return '';
}

export interface PrintableHtmlExportOptions {
  studentName?: string;
  targetSchool?: string;
  includeOmrSheet: boolean;
  includeAnswerKey: boolean;
  renderedIllustrations?: Record<string, string>;
}

/**
 * Generates a self-contained, XSS-safe A4 printable HTML booklet
 * containing:
 *  1) Exam Questions (with student header & scratch margins)
 *  2) Separate-page OMR Bubble Answer Sheet (ก ข ค ง)
 *  3) Separate-page Answer Key & Explanations (only when authorized & enabled)
 */
export function buildPrintableExamHtml(
  sheet: PrintableExamSheetResponse,
  options: PrintableHtmlExportOptions
): string {
  const dateTh = getBangkokDateKey();
  const safeTitle = escapeHtml(sheet.title);
  const safeSheetId = escapeHtml(sheet.sheetId);
  const safeStudent = escapeHtml(options.studentName?.trim() || '......................................................');
  const safeSchool = escapeHtml(options.targetSchool?.trim() || '............................................');

  const questionBlocks = sheet.questions
    .map((q) => {
      const subjectLabel = escapeHtml(SUBJECT_MAP[q.subject]?.nameTh ?? q.subject);
      const topicLabel = escapeHtml(q.topic);
      const qText = formatMathFractionsHtml(q.question).replace(/\n/g, '<br/>');
      const choicesHtml = q.choices
        .map(
          (choice, idx) =>
            `<div class="choice"><span class="choice-label">${CHOICE_LABELS[idx]}.</span><span>${formatMathFractionsHtml(choice)}</span></div>`
        )
        .join('');
      const rawSvg = options.renderedIllustrations?.[q.id] ?? '';
      const safeSvg = rawSvg ? sanitizeInlineSvg(rawSvg) : '';
      const illusHtml = safeSvg
        ? `<div class="q-illus">${safeSvg}</div>`
        : buildFallbackCardIllustrationHtml(q);
      return `
      <article class="q-item">
        <div class="q-meta">ข้อที่ ${q.number} · ${subjectLabel} · ${topicLabel} <span class="q-code">[${escapeHtml(q.code)}]</span></div>
        <div class="q-stem">${qText}</div>
        ${illusHtml}
        <div class="choices">${choicesHtml}</div>
      </article>`;
    })
    .join('\n');

  const omrRows = sheet.questions
    .map(
      (q) => `
      <div class="omr-row">
        <span class="omr-num">${q.number}.</span>
        <span class="omr-bubbles">
          <span class="bubble">ก</span>
          <span class="bubble">ข</span>
          <span class="bubble">ค</span>
          <span class="bubble">ง</span>
        </span>
      </div>`
    )
    .join('\n');

  const omrSection = options.includeOmrSheet
    ? `
    <section class="page-break">
      <header class="sheet-header">
        <div>
          <div class="kicker">กระดาษคำตอบแบบฝนวงกลม (OMR ANSWER SHEET)</div>
          <h1>${safeTitle}</h1>
        </div>
        <div class="meta-right">
          <div>รหัสชุด: ${safeSheetId}</div>
          <div>จำนวน ${sheet.totalQuestions} ข้อ · เวลา ${sheet.estimatedMinutes} นาที</div>
        </div>
      </header>
      <div class="student-box">
        <div><strong>ชื่อ-นามสกุล:</strong> ${safeStudent}</div>
        <div><strong>ระดับชั้น:</strong> ${escapeHtml(printableGradeLabel(sheet.gradeLevel))}</div>
        <div><strong>โรงเรียนเป้าหมาย:</strong> ${safeSchool}</div>
        <div><strong>วันที่สอบ:</strong> ${escapeHtml(dateTh)}</div>
        <div><strong>รหัสชุด:</strong> ${safeSheetId}</div>
        <div><strong>คะแนนที่ได้:</strong> _________ / ${sheet.totalQuestions}</div>
      </div>
      <p class="omr-hint">คำชี้แจง: ใช้ดินสอ 2B ฝนวงกลมตัวเลือก ก ข ค หรือ ง ให้เต็มวงเพียงข้อละ 1 คำตอบ · เลขข้อ 1–${sheet.totalQuestions} ตรงกับกระดาษข้อสอบและแผ่นเฉลยชุดเดียวกัน</p>
      <div class="omr-grid">${omrRows}</div>
    </section>`
    : '';

  const showKey = options.includeAnswerKey && sheet.answerKeyIncluded;
  const answerSummaryGrid = showKey
    ? sheet.questions
        .map((q) => {
          const ansLetter =
            typeof q.correctIndex === 'number' && CHOICE_LABELS[q.correctIndex]
              ? CHOICE_LABELS[q.correctIndex]
              : '-';
          return `<div class="key-pill"><strong>${q.number}.</strong> ${ansLetter}</div>`;
        })
        .join('')
    : '';

  const answerExplainList = showKey
    ? sheet.questions
        .map((q) => {
          const ansLetter =
            typeof q.correctIndex === 'number' && CHOICE_LABELS[q.correctIndex]
              ? CHOICE_LABELS[q.correctIndex]
              : '-';
          const exp = formatMathFractionsHtml(q.explanation || 'ไม่มีคำอธิบายเพิ่มเติม').replace(/\n/g, '<br/>');
          return `
          <div class="exp-item">
            <div class="exp-head">ข้อที่ ${q.number} [${escapeHtml(q.code)}] · คำตอบที่ถูก: <strong>${ansLetter}</strong> (${escapeHtml(SUBJECT_MAP[q.subject]?.nameTh ?? q.subject)} — ${escapeHtml(q.topic)})</div>
            <div class="exp-body">${exp}</div>
          </div>`;
        })
        .join('\n')
    : '';

  const answerKeySection = showKey
    ? `
    <section class="page-break">
      <header class="sheet-header">
        <div>
          <div class="kicker">แผ่นเฉลยและคำอธิบายละเอียด (ANSWER KEY & EXPLANATIONS)</div>
          <h1>${safeTitle}</h1>
        </div>
        <div class="meta-right">
          <div>รหัสชุด: ${safeSheetId}</div>
          <div>สำหรับผู้ปกครอง / ครูตรวจคำตอบ</div>
        </div>
      </header>
      <h2 class="sub-heading">ตารางเฉลยด่วน</h2>
      <div class="key-grid">${answerSummaryGrid}</div>
      <h2 class="sub-heading" style="margin-top:16px;">เฉลยละเอียดรายข้อ</h2>
      <div class="exp-list">${answerExplainList}</div>
    </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} (${safeSheetId})</title>
  <style>
    @page { size: A4 portrait; margin: 14mm 14mm 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Sarabun", "Noto Sans Thai", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 20px;
      line-height: 1.55;
      font-size: 13.5px;
    }
    .sheet-wrap { max-width: 820px; margin: 0 auto; }
    .toolbar {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 10px 14px; margin-bottom: 18px; border: 1px solid #cbd5e1; border-radius: 10px; background: #f8fafc;
    }
    .toolbar button {
      background: #0f4c81; color: #fff; border: none; border-radius: 8px; padding: 8px 16px;
      font-weight: 600; font-size: 13px; cursor: pointer;
    }
    .sheet-header {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
      border-bottom: 2px solid #0f4c81; padding-bottom: 10px; margin-bottom: 12px;
    }
    .kicker { font-size: 11px; font-weight: 700; color: #0f4c81; letter-spacing: 0.03em; }
    h1 { margin: 2px 0 0; font-size: 18px; line-height: 1.3; }
    .meta-right { text-align: right; font-size: 12px; color: #334155; white-space: nowrap; }
    .student-box {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px;
      border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; font-size: 12.5px;
    }
    .q-item {
      border-bottom: 1px solid #e2e8f0; padding: 10px 0 12px; break-inside: avoid;
    }
    .q-meta { font-size: 11.5px; font-weight: 700; color: #0f4c81; margin-bottom: 4px; }
    .q-code { color: #64748b; font-weight: 500; font-family: monospace; }
    .q-stem { font-size: 13.5px; color: #0f172a; margin-bottom: 7px; }
    .q-illus {
      margin: 6px 0 9px;
      padding: 6px 8px;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      background: #ffffff;
      break-inside: avoid;
      display: flex;
      justify-content: center;
    }
    .q-illus svg {
      max-width: 100%;
      max-height: 190px;
      width: auto;
      height: auto;
      display: block;
    }
    .q-card-illus {
      margin: 6px 0 9px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      break-inside: avoid;
      font-size: 12.5px;
    }
    .q-card-eng { background: #ffffff; border-color: #94a3b8; }
    .q-card-thai { background: #fffbeb; border-color: #fcd34d; }
    .q-card-title { font-weight: 700; color: #0f4c81; font-size: 12px; margin-bottom: 4px; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; }
    .q-card-thai .q-card-title { color: #92400e; border-bottom-color: #fde68a; }
    .q-card-body { color: #0f172a; line-height: 1.5; }
    .q-card-foot { color: #475569; font-size: 11.5px; margin-top: 5px; border-top: 1px dashed #cbd5e1; padding-top: 4px; }
    .choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; }
    .choice { display: flex; gap: 6px; font-size: 13px; }
    .choice-label { font-weight: 700; color: #1e293b; min-width: 18px; }
    .frac {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      vertical-align: middle;
      line-height: 1;
      margin: 0 0.14em;
      font-size: 0.86em;
    }
    .frac .num {
      border-bottom: 1px solid currentColor;
      padding: 0 0.2em 0.08em;
      line-height: 1;
    }
    .frac .den {
      padding: 0.08em 0.2em 0;
      line-height: 1;
    }
    .page-break { page-break-before: always; break-before: page; padding-top: 4px; }
    .omr-hint { font-size: 12px; color: #475569; margin: 0 0 12px; }
    .omr-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px 14px; }
    .omr-row {
      display: flex; align-items: center; justify-content: space-between;
      border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 8px; break-inside: avoid;
    }
    .omr-num { font-weight: 700; font-size: 12.5px; min-width: 24px; }
    .omr-bubbles { display: flex; gap: 6px; }
    .bubble {
      display: inline-flex; align-items: center; justify-content: center;
      width: 21px; height: 21px; border-radius: 999px; border: 1.5px solid #334155;
      font-size: 11px; font-weight: 600; color: #334155;
    }
    .sub-heading { font-size: 14px; font-weight: 700; color: #0f4c81; margin: 8px 0; }
    .key-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
    .key-pill {
      border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px; font-size: 12.5px;
      display: flex; justify-content: space-between;
    }
    .exp-item { border-bottom: 1px solid #e2e8f0; padding: 8px 0; break-inside: avoid; }
    .exp-head { font-size: 12.5px; color: #0f4c81; margin-bottom: 3px; }
    .exp-body { font-size: 12.5px; color: #334155; }
    .table-scroll { overflow-x: auto; }
    .q-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .q-table th, .q-table td { border: 1px solid #cbd5e1; padding: 5px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    .q-table th { background: #f1f5f9; font-weight: 700; }
    @media screen and (max-width: 640px) {
      body { padding: 10px; font-size: 13px; }
      .sheet-header { flex-direction: column; }
      .meta-right { text-align: left; white-space: normal; }
      .student-box { grid-template-columns: 1fr; }
      .choices { grid-template-columns: 1fr; }
      .omr-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .key-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .toolbar { flex-direction: column; align-items: stretch; }
    }
    @media screen and (max-width: 400px) {
      .omr-grid { grid-template-columns: 1fr; }
      .key-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media print {
      body { padding: 0; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet-wrap">
    <div class="toolbar">
      <span><strong>เอกสารชุดข้อสอบพร้อมพิมพ์ A4</strong> · กด Ctrl+P หรือปุ่มด้านขวาเพื่อพิมพ์ / บันทึกเป็น PDF</span>
      <button type="button" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
    </div>

    <section>
      <header class="sheet-header">
        <div>
          <div class="kicker">SMART M.1 EXAM MASTER · กระดาษข้อสอบฝึกทำ (A4 PRINTABLE)</div>
          <h1>${safeTitle}</h1>
        </div>
        <div class="meta-right">
          <div>รหัสชุด: ${safeSheetId}</div>
          <div>จำนวน ${sheet.totalQuestions} ข้อ · เวลาแนะนำ ${sheet.estimatedMinutes} นาที</div>
        </div>
      </header>

      <div class="student-box">
        <div><strong>ชื่อ-นามสกุล:</strong> ${safeStudent}</div>
        <div><strong>ระดับชั้น:</strong> ${escapeHtml(printableGradeLabel(sheet.gradeLevel))}</div>
        <div><strong>โรงเรียนเป้าหมาย:</strong> ${safeSchool}</div>
        <div><strong>วันที่สอบ:</strong> ${escapeHtml(dateTh)}</div>
        <div><strong>รหัสชุด:</strong> ${safeSheetId}</div>
        <div><strong>คะแนนที่ได้:</strong> _________ / ${sheet.totalQuestions}</div>
      </div>

      ${questionBlocks}
    </section>

    ${omrSection}
    ${answerKeySection}
  </div>
</body>
</html>`;
}

export function downloadPrintableExamHtml(
  sheet: PrintableExamSheetResponse,
  options: PrintableHtmlExportOptions
): void {
  const html = buildPrintableExamHtml(sheet, options);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SMART_M1_Exam_Sheet_${sheet.sheetId}_${getBangkokDateKey()}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
