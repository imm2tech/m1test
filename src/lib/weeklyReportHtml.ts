import { SUBJECT_MAP, SubjectKey } from '../types/exam';
import type { ParentWeeklySummaryData } from './parentWeeklySummary';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface WeeklySubjectBar {
  subject: SubjectKey;
  accuracy: number;
  attempted: number;
}

/**
 * Generates a self-contained, XSS-safe, print-ready One-Page A4 Weekly Summary Card HTML
 * designed for parents to save as PDF or share screenshots via LINE.
 */
export function buildWeeklyReportCardHtml(params: {
  studentName: string;
  targetSchool?: string;
  weeklySummary: ParentWeeklySummaryData;
  subjectBars: WeeklySubjectBar[];
}): string {
  const { studentName, targetSchool, weeklySummary, subjectBars } = params;
  const maxDailyQ = Math.max(
    1,
    ...weeklySummary.dailyActivity.map((d) => d.questionsAttempted)
  );

  const subjectRowsHtml = subjectBars
    .map((row) => {
      const name = SUBJECT_MAP[row.subject]?.nameTh || row.subject;
      const pct = Math.max(0, Math.min(100, Math.round(row.accuracy)));
      const barColor =
        row.attempted === 0
          ? '#CBD5E1'
          : pct >= 75
            ? '#059669'
            : pct >= 50
              ? '#D97706'
              : '#DC2626';
      return `
        <div class="subj-row">
          <div class="subj-label">${escapeHtml(name)}</div>
          <div class="bar-track"><div class="bar-fill" style="width:${row.attempted === 0 ? 0 : pct}%;background:${barColor};"></div></div>
          <div class="subj-val">${row.attempted === 0 ? 'ยังไม่ทำ' : `${pct}% (${row.attempted} ข้อ)`}</div>
        </div>`;
    })
    .join('');

  const dailyColsHtml = weeklySummary.dailyActivity
    .map((d) => {
      const h = Math.round((d.questionsAttempted / maxDailyQ) * 56);
      return `
        <div class="day-col">
          <div class="day-num">${d.questionsAttempted}</div>
          <div class="day-bar-wrap"><div class="day-bar" style="height:${Math.max(4, h)}px;background:${d.questionsAttempted > 0 ? '#0F4C81' : '#E2E8F0'};"></div></div>
          <div class="day-lbl">${escapeHtml(d.dayNameTh)}</div>
        </div>`;
    })
    .join('');

  const gradeCardsHtml = weeklySummary.gradeBreakdown
    .map(
      (g) => `
      <div class="grade-card">
        <div class="grade-name">${escapeHtml(g.label)}</div>
        <div class="grade-acc">${g.attemptedQuestions === 0 ? '—' : `${g.accuracy}%`}</div>
        <div class="grade-sub">ฝึกแล้ว ${g.attemptedQuestions} / ${g.bankTotal} ข้อ</div>
      </div>`
    )
    .join('');

  const actionItemsHtml = weeklySummary.actionPlan
    .slice(0, 4)
    .map(
      (a) => `
      <div class="action-item">
        <span class="action-tag ${a.priority === 'เร่งด่วน' ? 'tag-high' : a.priority === 'เสริมความแม่น' ? 'tag-mid' : 'tag-ok'}">${escapeHtml(a.priority)}</span>
        <div>
          <div class="action-title">${escapeHtml(a.title)}</div>
          <div class="action-detail">${escapeHtml(a.detail)}</div>
        </div>
      </div>`
    )
    .join('');

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>รายงานสรุปผลรายสัปดาห์ — ${escapeHtml(studentName)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Sarabun", "Noto Sans Thai", sans-serif; background: #F1F5F9; color: #0F172A; padding: 20px; }
  .sheet { max-width: 794px; margin: 0 auto; background: #fff; border-radius: 16px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 8px 30px rgba(15,23,42,.06); }
  .hdr { background: #0F4C81; color: #fff; padding: 22px 26px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  .hdr h1 { margin: 0; font-size: 20px; }
  .hdr p { margin: 4px 0 0; font-size: 13px; opacity: .9; }
  .print-btn { background: #fff; color: #0F4C81; border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 700; font-size: 12px; cursor: pointer; }
  .body { padding: 22px 26px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
  .kpi { border: 1px solid #E2E8F0; border-radius: 12px; padding: 12px; background: #F8FAFC; }
  .kpi-lbl { font-size: 11px; color: #64748B; font-weight: 600; }
  .kpi-val { font-size: 20px; font-weight: 800; color: #0F4C81; margin-top: 2px; font-variant-numeric: tabular-nums; }
  h2 { font-size: 14px; margin: 18px 0 10px; color: #0F172A; border-bottom: 1px solid #E2E8F0; padding-bottom: 6px; }
  .grid-2 { display: grid; grid-template-columns: 1.3fr 1fr; gap: 18px; }
  .subj-row { display: grid; grid-template-columns: 100px 1fr 100px; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 12px; }
  .subj-label { font-weight: 600; color: #334155; }
  .bar-track { height: 10px; background: #E2E8F0; border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; }
  .subj-val { text-align: right; font-variant-numeric: tabular-nums; color: #475569; font-size: 11.5px; font-weight: 600; }
  .days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; align-items: end; padding: 10px; border: 1px solid #E2E8F0; border-radius: 12px; background: #F8FAFC; }
  .day-col { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .day-num { font-size: 10.5px; font-weight: 700; color: #334155; }
  .day-bar-wrap { height: 58px; display: flex; align-items: flex-end; }
  .day-bar { width: 18px; border-radius: 5px 5px 2px 2px; }
  .day-lbl { font-size: 10.5px; color: #64748B; }
  .grades { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
  .grade-card { border: 1px solid #E2E8F0; border-radius: 10px; padding: 10px; text-align: center; background: #fff; }
  .grade-name { font-size: 12px; font-weight: 700; color: #334155; }
  .grade-acc { font-size: 18px; font-weight: 800; color: #0F4C81; margin: 2px 0; }
  .grade-sub { font-size: 10.5px; color: #64748B; }
  .action-item { display: flex; gap: 10px; align-items: flex-start; border: 1px solid #E2E8F0; border-radius: 10px; padding: 9px 12px; margin-bottom: 8px; background: #F8FAFC; }
  .action-tag { font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
  .tag-high { background: #FEE2E2; color: #991B1B; }
  .tag-mid { background: #FEF3C7; color: #92400E; }
  .tag-ok { background: #DCFCE7; color: #166534; }
  .action-title { font-size: 12.5px; font-weight: 700; color: #0F172A; }
  .action-detail { font-size: 11.5px; color: #475569; margin-top: 2px; }
  .footer { text-align: center; font-size: 11px; color: #94A3B8; padding: 12px 26px 18px; border-top: 1px solid #F1F5F9; }
  @media print {
    body { background: #fff; padding: 0; }
    .sheet { border: 0; box-shadow: none; border-radius: 0; }
    .print-btn { display: none; }
  }
  @media (max-width: 640px) {
    .kpis { grid-template-columns: repeat(2, 1fr); }
    .grid-2 { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="sheet">
  <div class="hdr">
    <div>
      <h1>สรุปพัฒนาการรายสัปดาห์ (1 หน้า)</h1>
      <p>นักเรียน: <strong>${escapeHtml(studentName)}</strong>${targetSchool ? ` · เป้าหมาย: ${escapeHtml(targetSchool)}` : ''} · ช่วงวันที่ ${escapeHtml(weeklySummary.rangeLabel)}</p>
    </div>
    <button class="print-btn" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
  </div>
  <div class="body">
    <div class="kpis">
      <div class="kpi"><div class="kpi-lbl">ความสม่ำเสมอ</div><div class="kpi-val">${weeklySummary.activeDaysCount}/7 วัน</div></div>
      <div class="kpi"><div class="kpi-lbl">ทำข้อสอบสัปดาห์นี้</div><div class="kpi-val">${weeklySummary.totalQuestionsLast7Days} ข้อ</div></div>
      <div class="kpi"><div class="kpi-lbl">ความแม่นยำ</div><div class="kpi-val">${weeklySummary.accuracyLast7Days}%</div></div>
      <div class="kpi"><div class="kpi-lbl">เวลาทบทวน</div><div class="kpi-val">${weeklySummary.studyMinutesLast7Days} นาที</div></div>
    </div>

    <div class="grid-2">
      <div>
        <h2>ความแม่นยำรายวิชา (6 วิชาสอบเข้า ม.1)</h2>
        ${subjectRowsHtml}
      </div>
      <div>
        <h2>จำนวนข้อที่ฝึกใน 7 วันล่าสุด</h2>
        <div class="days">${dailyColsHtml}</div>
        <div class="grades">${gradeCardsHtml}</div>
      </div>
    </div>

    <h2>แผนการทบทวนสัปดาห์ถัดไป</h2>
    ${actionItemsHtml || '<p style="font-size:12px;color:#64748B;">ทำแบบทดสอบเพิ่มอีกสักชุดเพื่อให้ระบบแนะนำจุดที่ควรเน้นได้อย่างแม่นยำครับ</p>'}
  </div>
  <div class="footer">SMART M.1 EXAM MASTER · รายงานสรุปสำหรับผู้ปกครอง (เปิดได้ทั้งมือถือและคอมพิวเตอร์)</div>
</div>
</body>
</html>`;
}

export function downloadWeeklyReportCardHtml(params: {
  studentName: string;
  targetSchool?: string;
  weeklySummary: ParentWeeklySummaryData;
  subjectBars: WeeklySubjectBar[];
}): void {
  const html = buildWeeklyReportCardHtml(params);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeDate = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `SmartM1-Weekly-Report-${safeDate}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const chars = Array.from(raw);
  const lines: string[] = [];
  let current = '';
  for (const ch of chars) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current.trim());
      current = ch === ' ' ? '' : ch;
      if (lines.length === maxLines - 1) break;
    } else {
      current = candidate;
    }
  }
  const consumed = lines.join('').length;
  const remainder = raw.slice(consumed).trim();
  if (remainder) {
    let tail = remainder;
    while (tail.length > 1 && ctx.measureText(`${tail}…`).width > maxWidth) {
      tail = tail.slice(0, -1);
    }
    lines.push(tail.length < remainder.length ? `${tail}…` : tail);
  }
  return lines.slice(0, maxLines);
}

export interface WeeklyReportCardParams {
  studentName: string;
  targetSchool?: string;
  weeklySummary: ParentWeeklySummaryData;
  subjectBars: WeeklySubjectBar[];
}

/**
 * Renders a crisp 1080×1350 PNG Weekly Report Card via pure Canvas 2D
 * (zero external deps, ideal for one-tap mobile sharing to LINE).
 */
export async function renderWeeklyReportCardPngBlob(
  params: WeeklyReportCardParams
): Promise<Blob> {
  const { studentName, targetSchool, weeklySummary, subjectBars } = params;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const fontFamily = '"Sarabun", "Noto Sans Thai", -apple-system, BlinkMacSystemFont, sans-serif';

  // Background
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, W, H);

  // Sheet Card
  drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header Banner
  ctx.save();
  drawRoundedRect(ctx, 36, 36, W - 72, 168, 28);
  ctx.clip();
  ctx.fillStyle = '#0F4C81';
  ctx.fillRect(36, 36, W - 72, 168);
  ctx.fillStyle = '#1B66A8';
  ctx.beginPath();
  ctx.arc(W - 90, 90, 140, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 34px ${fontFamily}`;
  ctx.fillText('สรุปพัฒนาการรายสัปดาห์ (1 หน้า)', 76, 102);

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `500 22px ${fontFamily}`;
  const subLine = [
    `นักเรียน: ${studentName || 'นักเรียน'}`,
    targetSchool ? `เป้าหมาย: ${targetSchool}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  ctx.fillText(wrapTextLines(ctx, subLine, W - 160, 1)[0] || subLine, 76, 142);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = `500 19px ${fontFamily}`;
  ctx.fillText(`ช่วงวันที่ ${weeklySummary.rangeLabel}`, 76, 176);

  // 4 KPI Cards
  const kpis = [
    { lbl: 'ความสม่ำเสมอ', val: `${weeklySummary.activeDaysCount}/7 วัน` },
    { lbl: 'ทำข้อสอบสัปดาห์นี้', val: `${weeklySummary.totalQuestionsLast7Days} ข้อ` },
    { lbl: 'ความแม่นยำ', val: `${weeklySummary.accuracyLast7Days}%` },
    { lbl: 'เวลาทบทวน', val: `${weeklySummary.studyMinutesLast7Days} นาที` },
  ];
  const kpiGap = 18;
  const kpiW = (W - 152 - kpiGap * 3) / 4;
  kpis.forEach((k, i) => {
    const x = 76 + i * (kpiW + kpiGap);
    const y = 232;
    drawRoundedRect(ctx, x, y, kpiW, 112, 18);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = `600 18px ${fontFamily}`;
    ctx.fillText(k.lbl, x + 20, y + 40);

    ctx.fillStyle = '#0F4C81';
    ctx.font = `800 32px ${fontFamily}`;
    ctx.fillText(k.val, x + 20, y + 86);
  });

  // Section 1: 6-Subject Progress Bars
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 24px ${fontFamily}`;
  ctx.fillText('ความแม่นยำรายวิชา (6 วิชาสอบเข้า ม.1)', 76, 398);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(76, 412, W - 152, 2);

  subjectBars.slice(0, 6).forEach((row, i) => {
    const y = 450 + i * 52;
    const label = SUBJECT_MAP[row.subject]?.nameTh || row.subject;
    const pct = Math.max(0, Math.min(100, Math.round(row.accuracy)));
    const color =
      row.attempted === 0
        ? '#CBD5E1'
        : pct >= 75
          ? '#059669'
          : pct >= 50
            ? '#D97706'
            : '#DC2626';

    ctx.fillStyle = '#334155';
    ctx.font = `600 21px ${fontFamily}`;
    ctx.fillText(label, 76, y + 8);

    const trackX = 270;
    const trackW = 470;
    drawRoundedRect(ctx, trackX, y - 10, trackW, 20, 10);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();

    if (row.attempted > 0 && pct > 0) {
      drawRoundedRect(ctx, trackX, y - 10, Math.max(18, (trackW * pct) / 100), 20, 10);
      ctx.fillStyle = color;
      ctx.fill();
    }

    ctx.fillStyle = row.attempted === 0 ? '#94A3B8' : '#0F172A';
    ctx.font = `700 20px ${fontFamily}`;
    const valStr = row.attempted === 0 ? 'ยังไม่ทำ' : `${pct}% (${row.attempted} ข้อ)`;
    ctx.textAlign = 'right';
    ctx.fillText(valStr, W - 76, y + 8);
    ctx.textAlign = 'left';
  });

  // Section 2: 7-Day Activity & P.4–P.6 Breakdown
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 24px ${fontFamily}`;
  ctx.fillText('จำนวนข้อที่ฝึก 7 วันล่าสุด', 76, 796);
  ctx.fillText('ความพร้อมแยกระดับชั้น', 606, 796);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(76, 810, 496, 2);
  ctx.fillRect(606, 810, 398, 2);

  // 7-day box
  drawRoundedRect(ctx, 76, 828, 496, 170, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  const maxDaily = Math.max(1, ...weeklySummary.dailyActivity.map((d) => d.questionsAttempted));
  const colW = 468 / 7;
  weeklySummary.dailyActivity.slice(0, 7).forEach((d, i) => {
    const cx = 90 + i * colW + colW / 2;
    const barH = d.questionsAttempted > 0 ? Math.max(12, Math.round((d.questionsAttempted / maxDaily) * 84)) : 6;
    ctx.fillStyle = '#334155';
    ctx.font = `700 16px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(d.questionsAttempted), cx, 944 - barH);

    drawRoundedRect(ctx, cx - 15, 954 - barH, 30, barH, 7);
    ctx.fillStyle = d.questionsAttempted > 0 ? '#0F4C81' : '#CBD5E1';
    ctx.fill();

    ctx.fillStyle = '#64748B';
    ctx.font = `600 16px ${fontFamily}`;
    ctx.fillText(d.dayNameTh, cx, 982);
  });
  ctx.textAlign = 'left';

  // P.4–P.6 cards
  const gGap = 12;
  const gW = (398 - gGap * 2) / 3;
  weeklySummary.gradeBreakdown.slice(0, 3).forEach((g, i) => {
    const gx = 606 + i * (gW + gGap);
    drawRoundedRect(ctx, gx, 828, gW, 170, 16);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#334155';
    ctx.font = `700 22px ${fontFamily}`;
    ctx.fillText(g.label, gx + gW / 2, 872);

    ctx.fillStyle = '#0F4C81';
    ctx.font = `800 32px ${fontFamily}`;
    ctx.fillText(g.attemptedQuestions === 0 ? '—' : `${g.accuracy}%`, gx + gW / 2, 922);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 15px ${fontFamily}`;
    ctx.fillText(`${g.attemptedQuestions}/${g.bankTotal} ข้อ`, gx + gW / 2, 962);
  });
  ctx.textAlign = 'left';

  // Section 3: Action Plan
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 24px ${fontFamily}`;
  ctx.fillText('แผนการทบทวนสัปดาห์ถัดไป', 76, 1052);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(76, 1066, W - 152, 2);

  const items = weeklySummary.actionPlan.slice(0, 2);
  if (items.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = `500 20px ${fontFamily}`;
    ctx.fillText('ทำแบบทดสอบเพิ่มอีกสักชุดเพื่อให้ระบบแนะนำจุดที่ควรเน้นได้อย่างแม่นยำครับ', 76, 1118);
  } else {
    items.forEach((a, i) => {
      const ay = 1084 + i * 86;
      drawRoundedRect(ctx, 76, ay, W - 152, 74, 14);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();

      const tagBg =
        a.priority === 'เร่งด่วน' ? '#FEE2E2' : a.priority === 'เสริมความแม่น' ? '#FEF3C7' : '#DCFCE7';
      const tagFg =
        a.priority === 'เร่งด่วน' ? '#991B1B' : a.priority === 'เสริมความแม่น' ? '#92400E' : '#166534';
      drawRoundedRect(ctx, 94, ay + 20, 128, 34, 17);
      ctx.fillStyle = tagBg;
      ctx.fill();
      ctx.fillStyle = tagFg;
      ctx.font = `700 16px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillText(a.priority, 158, ay + 43);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#0F172A';
      ctx.font = `700 19px ${fontFamily}`;
      const titleLine = wrapTextLines(ctx, a.title, W - 360, 1)[0] || a.title;
      ctx.fillText(titleLine, 240, ay + 34);

      ctx.fillStyle = '#475569';
      ctx.font = `500 17px ${fontFamily}`;
      const detailLine = wrapTextLines(ctx, a.detail, W - 360, 1)[0] || a.detail;
      ctx.fillText(detailLine, 240, ay + 59);
    });
  }

  // Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 18px ${fontFamily}`;
  ctx.textAlign = 'center';
  ctx.fillText('SMART M.1 EXAM MASTER · รายงานสรุปรายสัปดาห์สำหรับผู้ปกครอง', W / 2, H - 56);
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to export PNG'))),
      'image/png'
    );
  });
}

export async function shareOrDownloadWeeklyReportCardPng(
  params: WeeklyReportCardParams
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderWeeklyReportCardPngBlob(params);
  const safeDate = new Date().toISOString().slice(0, 10);
  const fileName = `SmartM1-Weekly-Report-${safeDate}.png`;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      const file = new File([blob], fileName, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: `สรุปผลรายสัปดาห์ — ${params.studentName}`,
          text: params.weeklySummary.shareableLineSummary,
        });
        return 'shared';
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    // fall through to PNG download
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
