import React, { useState } from 'react';
import { ZoomIn, ZoomOut, X, Maximize2 } from 'lucide-react';
import type { IllustrationType } from '../types/exam';

interface QuestionIllustrationProps {
  type: IllustrationType;
  data?: Record<string, unknown>;
  caption?: string;
  compact?: boolean;
}

const str = (v: unknown, fallback = ''): string => (v === undefined || v === null ? fallback : String(v));
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/* ---- Label wrapping: Thai text has no spaces, so break long words by
   grapheme clusters (never before a combining mark) with Thai-safe width. ---- */
const COMBINING = /[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/;
function graphemes(s: string): string[] {
  const out: string[] = [];
  for (const ch of s) {
    if (COMBINING.test(ch) && out.length > 0) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}
export function wrapLabel(text: string, maxWidth: number, fontSize: number): string[] {
  const maxChars = Math.max(4, Math.floor(maxWidth / (fontSize * 0.65)));
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  const pushLong = (word: string) => {
    let rest = graphemes(word);
    while (rest.length > maxChars) {
      // Avoid 1-2 character orphan wrap by splitting evenly when close to a 2-line boundary
      const cut = rest.length <= maxChars + 2 ? Math.ceil(rest.length / 2) : maxChars;
      lines.push(rest.slice(0, cut).join(''));
      rest = rest.slice(cut);
    }
    return rest.join('');
  };
  for (const word of words) {
    const cand = cur ? `${cur} ${word}` : word;
    if (graphemes(cand).length <= maxChars) { cur = cand; continue; }
    if (cur) lines.push(cur);
    cur = graphemes(word).length > maxChars ? pushLong(word) : word;
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [''];
}
function WrappedText(props: {
  x: number; y: number; maxWidth: number; fontSize: number; fill: string;
  fontWeight?: string; anchor?: 'start' | 'middle' | 'end'; lineHeight?: number; text: string;
}): React.ReactNode {
  const lines = wrapLabel(props.text, props.maxWidth, props.fontSize);
  const lh = props.lineHeight ?? props.fontSize * 1.35;
  return (
    <text x={props.x} y={props.y} textAnchor={props.anchor ?? 'middle'} fill={props.fill}
      fontSize={props.fontSize} fontWeight={props.fontWeight ?? '600'}>
      {lines.map((line, i) => (
        <tspan key={i} x={props.x} dy={i === 0 ? 0 : lh}>{line}</tspan>
      ))}
    </text>
  );
}
const noteLines = (note: string, width = 400, fontSize = 11.5): number =>
  note ? wrapLabel(note, width, fontSize).length : 0;
const noteBlockH = (note: string, width = 400, fontSize = 11.5): number => {
  const n = noteLines(note, width, fontSize);
  return n > 0 ? 14 + n * Math.ceil(fontSize * 1.35) + 6 : 10;
};

/* ---- Pictorial scenes (real pictures, never 4-step text boxes) ---- */
function TrainShape({ x, y, flip, color }: { x: number; y: number; flip?: boolean; color: string }): React.ReactNode {
  return (
    <g transform={`translate(${x} ${y}) ${flip ? 'scale(-1 1)' : ''}`}>
      <rect x="-32" y="-24" width="48" height="28" rx="6" fill={color} stroke="#0F172A" strokeWidth="1.8" />
      <polygon points="16,-24 35,-9 35,4 16,4" fill={color} stroke="#0F172A" strokeWidth="1.8" />
      <rect x="-26" y="-18" width="11" height="10" rx="2" fill="#E0F2FE" stroke="#0F172A" />
      <rect x="-10" y="-18" width="11" height="10" rx="2" fill="#E0F2FE" stroke="#0F172A" />
      <rect x="5" y="-18" width="9" height="10" rx="2" fill="#E0F2FE" stroke="#0F172A" />
      <circle cx="-18" cy="10" r="6.5" fill="#334155" stroke="#0F172A" />
      <circle cx="8" cy="10" r="6.5" fill="#334155" stroke="#0F172A" />
      <circle cx="26" cy="10" r="5.5" fill="#334155" stroke="#0F172A" />
    </g>
  );
}
function StationShape({ x, y, label }: { x: number; y: number; label: string }): React.ReactNode {
  return (
    <g>
      <polygon points={`${x - 24},${y - 48} ${x},${y - 68} ${x + 24},${y - 48}`} fill="#B45309" stroke="#92400E" strokeWidth="1.6" />
      <rect x={x - 18} y={y - 48} width="36" height="34" fill="#FEF3C7" stroke="#92400E" strokeWidth="1.6" />
      <rect x={x - 6} y={y - 31} width="12" height="17" fill="#92400E" />
      <text x={x} y={y - 74} textAnchor="middle" fill="#334155" fontSize="11" fontWeight="800">{label}</text>
    </g>
  );
}
function renderMotionScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพการเดินทาง');
  const mode = str(data.mode, 'toward');
  const distance = str(data.distanceLabel, '');
  const speedA = str(data.speedALabel, '');
  const speedB = str(data.speedBLabel, '');
  const ask = str(data.askLabel, 'สิ่งที่โจทย์ถาม = ?');
  const note = str(data.note, '');
  const chase = mode === 'chase';
  const round = mode === 'roundtrip';

  // Clean non-overlapping vertical bands:
  // Track + stations end around y = 176; distance bar occupies y = 186..210;
  // Ask badge occupies askY..askY+28; Note sits below askY+28.
  const distY = 194;
  const askY = distance ? 218 : 186;
  const contentBottom = askY + 30;
  const H = contentBottom + noteBlockH(note);

  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F0F9FF" rx="8" />
      <WrappedText x={18} y={24} maxWidth={356} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      <circle cx="404" cy="30" r="14" fill="#FDE047" stroke="#EAB308" strokeWidth="2" />
      <StationShape x={52} y={136} label={round ? 'เมือง A' : 'สถานี ก'} />
      <StationShape x={388} y={136} label={round ? 'เมือง B' : 'สถานี ข'} />
      {/* track */}
      <line x1="24" y1="152" x2="416" y2="152" stroke="#475569" strokeWidth="3" />
      <line x1="24" y1="160" x2="416" y2="160" stroke="#94A3B8" strokeWidth="2" />
      {Array.from({ length: 14 }).map((_, i) => (
        <line key={i} x1={36 + i * 28} y1="148" x2={36 + i * 28} y2="164" stroke="#78716C" strokeWidth="3" />
      ))}
      {chase ? (
        <>
          <TrainShape x={122} y={132} color="#38BDF8" />
          <TrainShape x={274} y={132} color="#FCA5A5" />
          <path d="M78 96 L156 96" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrBlue)" />
          <path d="M230 96 L308 96" stroke="#DC2626" strokeWidth="3" markerEnd="url(#arrRed)" />
        </>
      ) : round ? (
        <>
          <TrainShape x={152} y={132} color="#38BDF8" />
          <path d="M104 94 L196 94" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrBlue)" />
          <path d="M336 74 L244 74" stroke="#DC2626" strokeWidth="3" markerEnd="url(#arrRed)" />
          <text x="290" y="64" textAnchor="middle" fill="#DC2626" fontSize="11" fontWeight="700">ขากลับ</text>
        </>
      ) : (
        <>
          <TrainShape x={132} y={132} color="#38BDF8" />
          <TrainShape x={308} y={132} flip color="#FCA5A5" />
          <path d="M92 94 L174 94" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrBlue)" />
          <path d="M348 94 L266 94" stroke="#DC2626" strokeWidth="3" markerEnd="url(#arrRed)" />
          <circle cx="220" cy="130" r="13" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="4,3" />
          <text x="220" y="135" textAnchor="middle" fill="#B45309" fontSize="14" fontWeight="800">?</text>
          <text x="220" y="176" textAnchor="middle" fill="#B45309" fontSize="11" fontWeight="700">จุดสวนกัน</text>
        </>
      )}
      <defs>
        <marker id="arrBlue" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#0284C7" /></marker>
        <marker id="arrRed" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#DC2626" /></marker>
        <marker id="arrGreen" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#059669" /></marker>
      </defs>
      {speedA && <WrappedText x={chase ? 118 : 134} y={82} maxWidth={124} fontSize={11.5} fill="#0369A1" fontWeight="800" text={speedA} />}
      {speedB && <WrappedText x={chase ? 270 : 306} y={82} maxWidth={124} fontSize={11.5} fill="#B91C1C" fontWeight="800" text={speedB} />}
      {distance && (
        <g>
          <line x1="52" y1={distY} x2="388" y2={distY} stroke="#0F172A" strokeWidth="1.8" />
          <line x1="52" y1={distY - 6} x2="52" y2={distY + 6} stroke="#0F172A" strokeWidth="1.8" />
          <line x1="388" y1={distY - 6} x2="388" y2={distY + 6} stroke="#0F172A" strokeWidth="1.8" />
          <rect x="164" y={distY - 11} width="112" height="22" rx="6" fill="#FFFFFF" stroke="#CBD5E1" />
          <text x="220" y={distY + 4} textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="800">{distance}</text>
        </g>
      )}
      <rect x="132" y={askY} width="176" height="26" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
      <text x="220" y={askY + 17} textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="800">{ask}</text>
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderPercentScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ร้อยละจากฐาน 100 ส่วน');
  const pct = data.pct === undefined || data.pct === null ? null : Math.max(0, Math.min(100, num(data.pct, 0)));
  const ask = str(data.askLabel, 'สิ่งที่โจทย์ถาม = ?');
  const base = str(data.baseLabel, 'ฐานเดิม 100%');
  const note = str(data.note, '');

  const baseLines = wrapLabel(base, 86, 11);
  const tagH = Math.max(76, 36 + baseLines.length * 15 + 24);
  const askLines = wrapLabel(ask, 98, 11.5);
  const askBoxH = Math.max(54, 24 + askLines.length * 16);
  const contentBottom = 198;
  const H = contentBottom + noteBlockH(note);

  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={26} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {/* Price tag — cleanly separates baseLabel above divider and pct below */}
      <g transform="translate(18 52)">
        <polygon points={`0,14 26,0 128,0 128,${tagH} 0,${tagH}`} fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
        <circle cx="15" cy={tagH / 2} r="5.5" fill="#FFFFFF" stroke="#D97706" strokeWidth="2" />
        <WrappedText x={74} y={22} maxWidth={86} fontSize={11} lineHeight={14.5} fill="#92400E" fontWeight="800" text={base} />
        <line x1="28" y1={tagH - 28} x2="118" y2={tagH - 28} stroke="#F59E0B" strokeWidth="1.2" strokeDasharray="3,2" />
        <text x="74" y={tagH - 10} textAnchor="middle" fill="#B45309" fontSize="13.5" fontWeight="800">
          {pct === null ? '? %' : `${pct}%`}
        </text>
      </g>
      {/* 10x10 hundred grid */}
      <g transform="translate(164 44)">
        {Array.from({ length: 100 }).map((_, i) => {
          const col = i % 10; const row = Math.floor(i / 10);
          const fillFrac = pct === null ? 0 : Math.max(0, Math.min(1, pct - i));
          return (
            <g key={i}>
              <rect x={col * 13} y={row * 13} width="12" height="12" rx="2"
                fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.8" />
              {fillFrac > 0 && (
                <rect x={col * 13} y={row * 13} width={12 * fillFrac} height="12" rx="2"
                  fill="#F59E0B" stroke="none" />
              )}
            </g>
          );
        })}
        <text x="65" y="146" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">ทั้งหมด 100 ช่อง = 100%</text>
      </g>
      {/* Ask badge */}
      <rect x="312" y={66} width="112" height={askBoxH} rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="5,3" />
      <WrappedText
        x={368}
        y={66 + askBoxH / 2 - ((askLines.length - 1) * 15.5) / 2 + 4}
        maxWidth={98}
        fontSize={11.5}
        lineHeight={15.5}
        fill="#92400E"
        fontWeight="800"
        text={ask}
      />
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function SunShape({ x, y, r = 18 }: { x: number; y: number; r?: number }): React.ReactNode {
  return (
    <g>
      {Array.from({ length: 8 }).map((_, i) => {
        const a = (Math.PI / 4) * i;
        return <line key={i} x1={x + Math.cos(a) * (r + 3)} y1={y + Math.sin(a) * (r + 3)}
          x2={x + Math.cos(a) * (r + 10)} y2={y + Math.sin(a) * (r + 10)} stroke="#EAB308" strokeWidth="3" strokeLinecap="round" />;
      })}
      <circle cx={x} cy={y} r={r} fill="#FDE047" stroke="#EAB308" strokeWidth="2" />
    </g>
  );
}
function PlantShape({ x, y, s = 1 }: { x: number; y: number; s?: number }): React.ReactNode {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0 0 C -2 -26 -2 -44 0 -62" stroke="#15803D" strokeWidth="5" fill="none" strokeLinecap="round" />
      <ellipse cx="-20" cy="-44" rx="20" ry="10" fill="#22C55E" stroke="#15803D" transform="rotate(-28 -20 -44)" />
      <ellipse cx="20" cy="-56" rx="20" ry="10" fill="#4ADE80" stroke="#15803D" transform="rotate(24 20 -56)" />
      <ellipse cx="0" cy="-72" rx="12" ry="18" fill="#16A34A" stroke="#15803D" />
      <path d="M0 0 C -12 10 -20 16 -28 26 M0 0 C 0 12 -2 20 -6 30 M0 0 C 12 10 20 16 28 26" stroke="#92400E" strokeWidth="3" fill="none" strokeLinecap="round" />
    </g>
  );
}
function AnimalShape({ x, y, color, flip, scale = 1 }: { x: number; y: number; color: string; flip?: boolean; scale?: number }): React.ReactNode {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`}>
      <ellipse cx="0" cy="-16" rx="24" ry="14" fill={color} stroke="#334155" strokeWidth="1.6" />
      <circle cx="24" cy="-26" r="10" fill={color} stroke="#334155" strokeWidth="1.6" />
      <polygon points="19,-35 24,-46 29,-35" fill={color} stroke="#334155" strokeWidth="1.4" />
      <circle cx="27" cy="-28" r="2" fill="#0F172A" />
      <path d="M-22 -20 C -34 -28 -36 -36 -34 -44" stroke="#334155" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <line x1="-12" y1="-4" x2="-12" y2="9" stroke="#334155" strokeWidth="4.5" strokeLinecap="round" />
      <line x1="12" y1="-4" x2="12" y2="9" stroke="#334155" strokeWidth="4.5" strokeLinecap="round" />
    </g>
  );
}

function renderLengthScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'รูปแบ่งช่วงตามโจทย์');
  const note = str(data.note, '');
  const ask = str(data.askLabel, 'ที่เหลือ = ?');
  const mode = str(data.mode, 'join_cut');

  // Equal division rope/cloth mode (e.g. "เชือกยาว 19.2 เมตร แบ่งตัดเป็น 6 เส้นเท่า ๆ กัน")
  if (mode === 'divide') {
    const totalLabel = str(data.totalLabel, 'ความยาวทั้งหมด');
    const pieceCount = Math.max(2, Math.min(8, Math.round(num(data.pieceCount, 4))));
    const pieceLabel = str(data.pieceLabel, '?');
    const pieceCountLabel = str(data.pieceCountLabel, `${pieceCount} ส่วนเท่ากัน`);
    const ropeX = 36;
    const ropeW = 368;
    const segW = ropeW / pieceCount;
    const contentBottom = 198;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#FFFBEB" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
        {/* Total length bracket above rope */}
        <line x1={ropeX} y1="54" x2={ropeX + ropeW} y2="54" stroke="#0F172A" strokeWidth="1.8" />
        <line x1={ropeX} y1="48" x2={ropeX} y2="60" stroke="#0F172A" strokeWidth="1.8" />
        <line x1={ropeX + ropeW} y1="48" x2={ropeX + ropeW} y2="60" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="148" y="42" width="144" height="22" rx="6" fill="#FFFFFF" stroke="#CBD5E1" />
        <text x="220" y="57" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="800">{totalLabel}</text>
        {/* Divided rope segments */}
        {Array.from({ length: pieceCount }).map((_, i) => {
          const sx = ropeX + i * segW;
          return (
            <g key={i}>
              <rect x={sx} y="82" width={segW} height="34" fill={i % 2 === 0 ? '#A7F3D0' : '#BAE6FD'}
                stroke="#0369A1" strokeWidth="1.8" />
              <path d={`M${sx + 5} 99 q${segW / 4} -7 ${segW / 2 - 4} 0 t${segW / 2 - 6} 0`}
                stroke="#065F46" strokeWidth="1.8" fill="none" />
              {i > 0 && (
                <line x1={sx} y1="74" x2={sx} y2="124" stroke="#DC2626" strokeWidth="1.6" strokeDasharray="4,3" />
              )}
              {i === 0 && (
                <text x={sx + segW / 2} y="138" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="800">
                  {pieceLabel}
                </text>
              )}
            </g>
          );
        })}
        <text x="220" y="138" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="700">
          {pieceCountLabel}
        </text>
        <rect x="130" y="156" width="180" height="28" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
        <text x="220" y="174" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="800">{ask}</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  // Join / cut rope segments mode
  const segments = (Array.isArray(data.segments) ? data.segments : []) as Array<{ label: string; value: number; kind: string }>;
  const segs = segments.length >= 2 ? segments.slice(0, 4)
    : [{ label: 'ช่วงแรก', value: 2, kind: 'add' }, { label: 'ช่วงที่สอง', value: 1, kind: 'add' }, { label: 'ตัดออก', value: 1, kind: 'cut' }];
  const total = segs.reduce((a, sg) => a + Math.max(0.2, num(sg.value, 1)), 0);
  const rawWidths = segs.map((sg) => Math.max(82, (Math.max(0.2, num(sg.value, 1)) / total) * 368));
  const scale = 368 / rawWidths.reduce((a, w) => a + w, 0);
  const widths = rawWidths.map((w) => w * scale);

  const contentBottom = 198;
  const H = contentBottom + noteBlockH(note);
  let x = 36;
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#FFFBEB" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      <defs>
        <pattern id="cutHatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
          <rect width="8" height="8" fill="#FEE2E2" /><line x1="0" y1="0" x2="0" y2="8" stroke="#DC2626" strokeWidth="2" />
        </pattern>
      </defs>
      {segs.map((sg, i) => {
        const w = widths[i];
        const sx = x;
        x += w;
        const cut = sg.kind === 'cut';
        const labelMaxW = Math.max(52, w - 8);
        const labelText = cut ? `ตัด ${sg.label}` : sg.label;
        const lines = wrapLabel(labelText, labelMaxW, 10.5);
        const labelY = lines.length > 1 ? 52 : 64;
        return (
          <g key={i}>
            <rect x={sx} y="88" width={w} height="30" fill={cut ? 'url(#cutHatch)' : i % 2 ? '#BAE6FD' : '#A7F3D0'}
              stroke={cut ? '#DC2626' : '#0369A1'} strokeWidth="2" strokeDasharray={cut ? '6,3' : undefined} />
            <path d={`M${sx + 6} 103 q${w / 4} -8 ${w / 2 - 4} 0 t${w / 2 - 8} 0`} stroke={cut ? '#DC2626' : '#065F46'} strokeWidth="2" fill="none" />
            <line x1={sx} y1="76" x2={sx} y2="128" stroke="#475569" strokeWidth="1.5" strokeDasharray="4,3" />
            <WrappedText x={sx + w / 2} y={labelY} maxWidth={labelMaxW} fontSize={10.5} lineHeight={13.5}
              fill={cut ? '#991B1B' : '#0F172A'} fontWeight="800" text={labelText} />
            {cut && <text x={sx + w / 2} y="142" textAnchor="middle" fill="#DC2626" fontSize="11.5" fontWeight="800">✂ ตัดออก</text>}
          </g>
        );
      })}
      <line x1="404" y1="76" x2="404" y2="128" stroke="#475569" strokeWidth="1.5" strokeDasharray="4,3" />
      <rect x="142" y="156" width="156" height="28" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
      <text x="220" y="174" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="800">{ask}</text>
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderNatureScene(data: Record<string, unknown>, variant: string): React.ReactNode {
  const title = str(data.title, 'แผนภาพธรรมชาติ');
  const note = str(data.note, '');

  if (variant === 'food_chain') {
    const chain = (Array.isArray(data.chain) && data.chain.length >= 3
      ? (data.chain as string[]).slice(0, 5)
      : ['ผู้ผลิต (พืช)', 'ผู้บริโภคพืช', 'ผู้บริโภคสัตว์', 'ผู้ย่อยสลาย']);
    const nodeW = 404 / chain.length;
    const maxLabelLines = Math.max(1, ...chain.map((l) => wrapLabel(l, nodeW - 10, 10.5).length));
    const groundH = 40 + maxLabelLines * 14;
    const contentBottom = 160 + groundH;
    const H = contentBottom + noteBlockH(note);
    const kindOf = (label: string): string =>
      /สาหร่าย|พืช|หญ้า|ข้าว|แพลงก์ตอน|ต้น|ใบ/.test(label) ? 'plant'
      : /ปลา|กุ้ง|ปู|หอย|ลูกน้ำ/.test(label) ? 'fish'
      : /นก|เหยี่ยว|เป็ด|ไก่|อินทรี/.test(label) ? 'bird'
      : /ตั๊กแตน|หนอน|แมลง|ผึ้ง|ผีเสื้อ/.test(label) ? 'insect'
      : /งู/.test(label) ? 'snake'
      : /ผู้ย่อยสลาย|เห็ด|รา|แบคทีเรีย/.test(label) ? 'decomposer'
      : 'animal';
    const colors = ['#22C55E', '#F59E0B', '#EF4444', '#8B5CF6', '#0EA5E9'];
    const s = chain.length >= 5 ? 0.72 : chain.length === 4 ? 0.82 : 0.92;
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F0FDF4" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
        <defs>
          <marker id="arrGreen" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#059669" /></marker>
        </defs>
        <SunShape x={42} y={54} r={12} />
        <rect x="0" y="160" width="440" height={groundH} fill="#BBF7D0" />
        {chain.map((label, i) => {
          const cx = 18 + nodeW * i + nodeW / 2;
          const kind = kindOf(label);
          return (
            <g key={i}>
              {kind === 'plant' && <PlantShape x={cx} y={158} s={s} />}
              {kind === 'fish' && (
                <g transform={`translate(${cx} 130) scale(${s})`}>
                  <ellipse cx="0" cy="0" rx="26" ry="13" fill="#38BDF8" stroke="#0369A1" strokeWidth="1.8" />
                  <polygon points="-24,0 -40,-12 -40,12" fill="#0284C7" stroke="#0369A1" strokeWidth="1.6" />
                  <circle cx="14" cy="-3" r="2.8" fill="#0F172A" />
                </g>
              )}
              {kind === 'bird' && (
                <g transform={`translate(${cx} 122) scale(${s})`}>
                  <ellipse cx="0" cy="0" rx="22" ry="13" fill="#E2E8F0" stroke="#475569" strokeWidth="1.8" />
                  <circle cx="20" cy="-12" r="8" fill="#F1F5F9" stroke="#475569" strokeWidth="1.6" />
                  <polygon points="28,-12 40,-8 28,-4" fill="#F59E0B" stroke="#B45309" strokeWidth="1.4" />
                  <circle cx="22" cy="-14" r="2" fill="#0F172A" />
                  <path d="M-8 -4 q-14 -18 -30 -14 q12 14 26 18" fill="#CBD5E1" stroke="#475569" strokeWidth="1.6" />
                  <line x1="-4" y1="12" x2="-4" y2="38" stroke="#B45309" strokeWidth="2.4" />
                  <line x1="7" y1="12" x2="7" y2="38" stroke="#B45309" strokeWidth="2.4" />
                </g>
              )}
              {kind === 'insect' && (
                <g transform={`translate(${cx} 134) scale(${s})`}>
                  <ellipse cx="0" cy="0" rx="20" ry="9" fill="#84CC16" stroke="#3F6212" strokeWidth="1.8" />
                  <circle cx="19" cy="-4" r="6" fill="#A3E635" stroke="#3F6212" strokeWidth="1.6" />
                  <line x1="22" y1="-9" x2="28" y2="-18" stroke="#3F6212" strokeWidth="1.8" />
                  <line x1="-10" y1="8" x2="-16" y2="20" stroke="#3F6212" strokeWidth="2" />
                  <line x1="0" y1="8" x2="0" y2="20" stroke="#3F6212" strokeWidth="2" />
                  <line x1="10" y1="8" x2="16" y2="20" stroke="#3F6212" strokeWidth="2" />
                </g>
              )}
              {kind === 'snake' && (
                <g transform={`translate(${cx} 140) scale(${s})`}>
                  <path d="M-24 12 C -14 -10, 0 18, 12 -6 C 18 -16, 26 -14, 28 -8" stroke="#15803D" strokeWidth="8" fill="none" strokeLinecap="round" />
                  <circle cx="27" cy="-9" r="2" fill="#FEF08A" />
                </g>
              )}
              {kind === 'decomposer' && (
                <g>
                  <path d={`M${cx - 12} 152 Q${cx} 132 ${cx + 12} 152 Z`} fill="#A8A29E" stroke="#57534E" strokeWidth="1.5" />
                  <rect x={cx - 4} y="152" width="8" height="12" fill="#E7E5E4" stroke="#57534E" strokeWidth="1.2" />
                  <circle cx={cx - 17} cy="158" r="5" fill="#D6D3D1" />
                  <circle cx={cx + 17} cy="158" r="5" fill="#D6D3D1" />
                </g>
              )}
              {kind === 'animal' && <AnimalShape x={cx} y={156} color={i % 2 ? '#FCA5A5' : '#FDE68A'} scale={s} />}
              {i < chain.length - 1 && (
                <path d={`M${cx + nodeW / 2 - 12} 122 L${cx + nodeW / 2 + 10} 122`}
                  stroke="#059669" strokeWidth="2.8" markerEnd="url(#arrGreen)" />
              )}
              <circle cx={cx} cy="52" r="10.5" fill={colors[i % colors.length]} />
              <text x={cx} y="56" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800">{i + 1}</text>
              <WrappedText x={cx} y={194} maxWidth={nodeW - 10} fontSize={10.5} lineHeight={14} fill="#14532D" fontWeight="800" text={label} />
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  const contentBottom = variant === 'photosynthesis' ? 216 : 202;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F0FDF4" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      <defs>
        <marker id="arrGreen" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#059669" /></marker>
        <marker id="arrBlue" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#0284C7" /></marker>
      </defs>
      {variant === 'photosynthesis' && (
        <>
          <SunShape x={66} y={62} r={16} />
          <path d="M90 76 L166 112" stroke="#EAB308" strokeWidth="3" markerEnd="url(#arrGreen)" />
          <rect x="0" y="164" width="440" height="52" fill="#D6A05A" />
          <PlantShape x={220} y={162} s={1.05} />
          <path d="M138 124 C 164 112 182 108 198 116" stroke="#0284C7" strokeWidth="2.8" fill="none" markerEnd="url(#arrBlue)" />
          <rect x="16" y="98" width="122" height="52" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.8" />
          <WrappedText x={77} y={118} maxWidth={108} fontSize={11} lineHeight={15} fill="#075985" fontWeight="800" text="แก๊สเข้าทางใบ = ?" />
          <path d="M244 104 C 266 92 282 92 298 98" stroke="#059669" strokeWidth="2.8" fill="none" markerEnd="url(#arrGreen)" />
          <rect x="302" y="80" width="124" height="54" rx="8" fill="#DCFCE7" stroke="#059669" strokeWidth="1.8" />
          <WrappedText x={364} y={100} maxWidth={110} fontSize={11} lineHeight={15} fill="#065F46" fontWeight="800" text="แก๊สที่พืชปล่อยออก = ?" />
          <text x="220" y="206" textAnchor="middle" fill="#451A03" fontSize="11.5" fontWeight="800">รากดูดน้ำจากดิน · ใบสร้างอาหาร</text>
        </>
      )}
      {variant === 'water_cycle' && (
        <>
          <SunShape x={58} y={60} r={15} />
          <ellipse cx="238" cy="58" rx="58" ry="24" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.8" />
          <ellipse cx="282" cy="48" rx="40" ry="20" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.8" />
          <text x="252" y="62" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="800">เมฆ</text>
          <path d="M120 150 C 140 112 176 88 204 76" stroke="#0284C7" strokeWidth="3" fill="none" markerEnd="url(#arrBlue)" />
          <text x="110" y="106" textAnchor="middle" fill="#0369A1" fontSize="11.5" fontWeight="800">น้ำระเหย</text>
          {[216, 244, 272].map((x) => (
            <g key={x} stroke="#0284C7" strokeWidth="2.6" strokeLinecap="round">
              <line x1={x} y1="92" x2={x - 8} y2="116" /><line x1={x + 4} y1="126" x2={x - 4} y2="148" />
            </g>
          ))}
          <text x="312" y="122" textAnchor="middle" fill="#0369A1" fontSize="11.5" fontWeight="800">ฝนตก</text>
          <polygon points="334,168 386,98 438,168" fill="#A7F3D0" stroke="#059669" strokeWidth="1.8" />
          <path d="M0 168 L440 168 L440 202 L0 202 Z" fill="#BAE6FD" />
          <path d="M20 182 q18 -8 36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0" stroke="#0284C7" strokeWidth="2.2" fill="none" />
          <text x="110" y="196" textAnchor="middle" fill="#075985" fontSize="11.5" fontWeight="800">แหล่งน้ำ</text>
        </>
      )}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

/* ---- NEW PICTORIAL SCENES (replacing all former 4-step flow boxes) ---- */

function renderLightOpticsScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพแสง');
  const mode = str(data.mode, 'reflection');
  const note = str(data.note, '');
  const contentBottom = 186;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      <defs>
        <marker id="arrOpt" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#D97706" /></marker>
      </defs>
      {mode === 'shadow' ? (
        <g>
          {/* Flashlight */}
          <rect x="28" y="96" width="44" height="26" rx="4" fill="#334155" />
          <polygon points="72,96 90,86 90,132 72,122" fill="#FDE047" stroke="#CA8A04" strokeWidth="1.8" />
          <text x="58" y="148" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">แหล่งกำเนิดแสง</text>
          {/* Light cone */}
          <polygon points="90,88 378,52 378,168 90,130" fill="#FEF08A" opacity="0.4" />
          {/* Shadow cone behind ball */}
          <polygon points="212,84 378,66 378,154 212,134" fill="#CBD5E1" opacity="0.7" />
          <polygon points="212,92 378,86 378,134 212,126" fill="#475569" opacity="0.85" />
          {/* Opaque ball */}
          <circle cx="212" cy="109" r="24" fill="#0F4C81" stroke="#0F172A" strokeWidth="2" />
          <text x="212" y="156" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">วัตถุทึบแสง</text>
          {/* Screen */}
          <rect x="378" y="46" width="12" height="128" rx="2" fill="#E2E8F0" stroke="#334155" strokeWidth="1.8" />
          <text x="384" y="184" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">ฉากรับภาพ</text>
          <text x="320" y="113" textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="800">เงา = ?</text>
        </g>
      ) : mode === 'refraction' ? (
        <g>
          {/* Glass beaker of water */}
          <rect x="148" y="54" width="144" height="118" rx="4" fill="#FFFFFF" stroke="#334155" strokeWidth="2" />
          <rect x="150" y="106" width="140" height="64" fill="#BAE6FD" opacity="0.75" />
          <line x1="150" y1="106" x2="290" y2="106" stroke="#0284C7" strokeWidth="2" />
          {/* Normal line */}
          <line x1="220" y1="54" x2="220" y2="172" stroke="#64748B" strokeWidth="1.4" strokeDasharray="4,3" />
          {/* Bent ray / straw */}
          <line x1="172" y1="48" x2="220" y2="106" stroke="#D97706" strokeWidth="3.2" markerEnd="url(#arrOpt)" />
          <line x1="220" y1="106" x2="246" y2="168" stroke="#EA580C" strokeWidth="3.2" />
          <text x="86" y="84" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="700">อากาศ</text>
          <text x="86" y="142" textAnchor="middle" fill="#0369A1" fontSize="11.5" fontWeight="700">น้ำ / ตัวกลาง 2</text>
          <text x="356" y="110" textAnchor="middle" fill="#B45309" fontSize="11.5" fontWeight="800">แนวแสงเปลี่ยน = ?</text>
        </g>
      ) : mode === 'prism' ? (
        <g>
          <line x1="36" y1="112" x2="178" y2="112" stroke="#F59E0B" strokeWidth="4" markerEnd="url(#arrOpt)" />
          <text x="92" y="98" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="700">แสงตกกระทบ</text>
          <polygon points="164,158 220,54 276,158" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2.4" />
          <text x="220" y="144" textAnchor="middle" fill="#0369A1" fontSize="11" fontWeight="700">ปริซึม / ตัวกลาง</text>
          {['#EF4444', '#F59E0B', '#22C55E', '#3B82F6', '#8B5CF6'].map((c, i) => (
            <line key={c} x1="252" y1={102 + i * 4} x2="394" y2={76 + i * 18} stroke={c} strokeWidth="2.8" />
          ))}
          <text x="360" y="64" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="800">แสงที่สังเกต = ?</text>
        </g>
      ) : (
        <g>
          {/* Mirror reflection */}
          <rect x="70" y="150" width="300" height="14" fill="#CBD5E1" stroke="#334155" strokeWidth="2" />
          <text x="220" y="178" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">กระจกเงาราบ</text>
          <line x1="220" y1="50" x2="220" y2="150" stroke="#64748B" strokeWidth="1.6" strokeDasharray="5,4" />
          <text x="220" y="44" textAnchor="middle" fill="#64748B" fontSize="11" fontWeight="700">เส้นปกติ</text>
          <line x1="112" y1="68" x2="216" y2="147" stroke="#D97706" strokeWidth="3" markerEnd="url(#arrOpt)" />
          <line x1="220" y1="150" x2="328" y2="68" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrOpt)" />
          <text x="148" y="122" textAnchor="middle" fill="#B45309" fontSize="11" fontWeight="800">มุมตกกระทบ</text>
          <text x="296" y="122" textAnchor="middle" fill="#0369A1" fontSize="11" fontWeight="800">มุมสะท้อน = ?</text>
        </g>
      )}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderSoundWaveScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพคลื่นเสียง');
  const mode = str(data.mode, 'medium');
  const note = str(data.note, '');
  const contentBottom = 180;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {mode === 'pitch' ? (
        <g>
          {/* Low frequency vs high frequency wave comparison */}
          <rect x="24" y="48" width="184" height="92" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" />
          <path d="M36 94 Q 58 64 80 94 T 124 94 T 168 94 T 196 94" stroke="#0369A1" strokeWidth="2.8" fill="none" />
          <text x="116" y="128" textAnchor="middle" fill="#075985" fontSize="11.5" fontWeight="800">สั่นช้า (ความถี่ต่ำ)</text>
          <rect x="232" y="48" width="184" height="92" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" />
          <path d="M244 94 Q 254 64 264 94 T 284 94 T 304 94 T 324 94 T 344 94 T 364 94 T 384 94 T 404 94" stroke="#B45309" strokeWidth="2.6" fill="none" />
          <text x="324" y="128" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">สั่นเร็ว (ความถี่สูง)</text>
          <text x="220" y="166" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="800">เสียงสูง–ต่ำของโจทย์ = ?</text>
        </g>
      ) : (
        <g>
          {/* Vibrating speaker -> sound wave arcs -> listener ear */}
          <rect x="34" y="84" width="24" height="44" rx="4" fill="#334155" />
          <polygon points="58,84 86,66 86,146 58,128" fill="#64748B" stroke="#0F172A" strokeWidth="1.8" />
          <text x="60" y="166" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">แหล่งกำเนิดสั่น</text>
          {[28, 52, 76, 100].map((r, i) => (
            <path key={r} d={`M ${96 + r} ${106 - 24 - i * 4} A ${r} ${r} 0 0 1 ${96 + r} ${106 + 24 + i * 4}`}
              fill="none" stroke="#0284C7" strokeWidth="2.6" opacity={1 - i * 0.15} />
          ))}
          <text x="218" y="64" textAnchor="middle" fill="#0369A1" fontSize="11.5" fontWeight="800">คลื่นเสียงผ่านตัวกลาง</text>
          {/* Ear / wall receiver */}
          {mode === 'echo' ? (
            <g>
              <rect x="348" y="54" width="20" height="104" rx="3" fill="#CBD5E1" stroke="#334155" strokeWidth="2" />
              <text x="358" y="174" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">ผิวสะท้อน</text>
              <path d="M 340 124 L 266 124" stroke="#DC2626" strokeWidth="2.5" strokeDasharray="5,3" />
              <text x="304" y="142" textAnchor="middle" fill="#DC2626" fontSize="11" fontWeight="800">สะท้อนกลับ</text>
            </g>
          ) : (
            <g>
              <circle cx="356" cy="106" r="24" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
              <path d="M 352 92 C 366 92 368 110 356 116 C 350 119 352 124 358 122" fill="none" stroke="#92400E" strokeWidth="2.5" strokeLinecap="round" />
              <text x="356" y="150" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">ผู้รับเสียง = ?</text>
            </g>
          )}
        </g>
      )}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderPlantPartsScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ส่วนประกอบของพืช');
  const mode = str(data.mode, 'parts');
  const note = str(data.note, '');
  const contentBottom = 198;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F0FDF4" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {mode === 'flower' ? (
        <g>
          {/* Flower cross-section diagram */}
          <ellipse cx="182" cy="96" rx="28" ry="18" fill="#FBCFE8" stroke="#DB2777" strokeWidth="1.8" transform="rotate(-24 182 96)" />
          <ellipse cx="258" cy="96" rx="28" ry="18" fill="#FBCFE8" stroke="#DB2777" strokeWidth="1.8" transform="rotate(24 258 96)" />
          <ellipse cx="220" cy="76" rx="18" ry="26" fill="#FCE7F3" stroke="#DB2777" strokeWidth="1.8" />
          {/* Ovary & ovule center */}
          <ellipse cx="220" cy="126" rx="22" ry="26" fill="#BBF7D0" stroke="#15803D" strokeWidth="2" />
          <circle cx="220" cy="128" r="8" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1.6" />
          {/* Sepals + stem */}
          <path d="M196 146 Q178 158 172 150" stroke="#15803D" strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M244 146 Q262 158 268 150" stroke="#15803D" strokeWidth="4" fill="none" strokeLinecap="round" />
          <line x1="220" y1="152" x2="220" y2="188" stroke="#15803D" strokeWidth="5" />
          {/* Callouts */}
          <line x1="156" y1="88" x2="118" y2="76" stroke="#475569" strokeWidth="1.4" />
          <text x="112" y="79" textAnchor="end" fill="#9D174D" fontSize="11.5" fontWeight="800">กลีบดอก</text>
          <line x1="242" y1="124" x2="298" y2="112" stroke="#475569" strokeWidth="1.4" />
          <text x="304" y="115" textAnchor="start" fill="#166534" fontSize="11.5" fontWeight="800">รังไข่ / ออวุล = ?</text>
          <line x1="176" y1="154" x2="118" y2="156" stroke="#475569" strokeWidth="1.4" />
          <text x="112" y="160" textAnchor="end" fill="#166534" fontSize="11.5" fontWeight="800">กลีบเลี้ยง</text>
        </g>
      ) : (
        <g>
          <rect x="0" y="160" width="440" height="44" fill="#D6A05A" />
          <PlantShape x={220} y={160} s={1.1} />
          <circle cx="220" cy="72" r="10" fill="#F472B6" stroke="#BE185D" strokeWidth="1.8" />
          <line x1="236" y1="72" x2="296" y2="64" stroke="#475569" strokeWidth="1.4" />
          <WrappedText x={302} y={68} maxWidth={124} fontSize={11} lineHeight={14} anchor="start" fill="#9D174D" fontWeight="800" text="ดอก (สืบพันธุ์)" />
          <line x1="196" y1="108" x2="132" y2="96" stroke="#475569" strokeWidth="1.4" />
          <text x="126" y="92" textAnchor="end" fill="#166534" fontSize="11" fontWeight="800">ใบ</text>
          <text x="126" y="106" textAnchor="end" fill="#166534" fontSize="10.5" fontWeight="700">(สร้างอาหาร/คายน้ำ)</text>
          <line x1="226" y1="138" x2="296" y2="134" stroke="#475569" strokeWidth="1.4" />
          <WrappedText x={302} y={138} maxWidth={124} fontSize={11} lineHeight={14} anchor="start" fill="#0369A1" fontWeight="800"
            text={mode === 'transport' ? 'ท่อลำเลียงน้ำ = ?' : 'ลำต้น (ลำเลียง)'} />
          <line x1="194" y1="178" x2="132" y2="178" stroke="#713F12" strokeWidth="1.4" />
          <text x="126" y="177" textAnchor="end" fill="#451A03" fontSize="11" fontWeight="800">ราก</text>
          <text x="126" y="191" textAnchor="end" fill="#451A03" fontSize="10.5" fontWeight="700">(ดูดน้ำและแร่ธาตุ)</text>
        </g>
      )}
      {note && <WrappedText x={220} y={contentBottom + 20} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderLifeCycleScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'วัฏจักรชีวิตสัตว์');
  const mode = str(data.mode, 'amphibian');
  const note = str(data.note, '');
  const stages = mode === 'amphibian'
    ? ['1. ไข่ในน้ำ', '2. ลูกอ๊อด', '3. ลูกกบมีขา', '4. ตัวเต็มวัย']
    : ['1. ไข่', '2. ตัวอ่อน', '3. ดักแด้', '4. ตัวเต็มวัย'];
  const coords: Array<[number, number]> = [[220, 62], [344, 118], [220, 174], [96, 118]];
  const fills = ['#FEF9C3', '#E0F2FE', '#FCE7F3', '#DCFCE7'];
  const strokes = ['#CA8A04', '#0284C7', '#DB2777', '#16A34A'];
  const contentBottom = 204;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      <ellipse cx="220" cy="118" rx="116" ry="54" fill="none" stroke="#94A3B8" strokeWidth="2.2" strokeDasharray="6,4" />
      {coords.map(([cx, cy], i) => (
        <g key={i}>
          <rect x={cx - 56} y={cy - 18} width="112" height="36" rx="18" fill={fills[i]} stroke={strokes[i]} strokeWidth="2" />
          <text x={cx} y={cy + 4} textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="800">{stages[i]}</text>
        </g>
      ))}
      <text x="220" y="122" textAnchor="middle" fill="#64748B" fontSize="11" fontWeight="700">วัฏจักรต่อเนื่อง</text>
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderStaticElectricScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แรงไฟฟ้าสถิต');
  const mode = str(data.mode, 'attract');
  const note = str(data.note, '');
  const contentBottom = 176;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {mode === 'repel' ? (
        <g>
          <rect x="52" y="84" width="120" height="34" rx="17" fill="#FEE2E2" stroke="#DC2626" strokeWidth="2" />
          <text x="112" y="106" textAnchor="middle" fill="#991B1B" fontSize="13" fontWeight="800">วัตถุ 1 (− −)</text>
          <rect x="268" y="84" width="120" height="34" rx="17" fill="#FEE2E2" stroke="#DC2626" strokeWidth="2" />
          <text x="328" y="106" textAnchor="middle" fill="#991B1B" fontSize="13" fontWeight="800">วัตถุ 2 (− −)</text>
          <text x="220" y="106" textAnchor="middle" fill="#B45309" fontSize="12" fontWeight="800">ดูด / ผลัก = ?</text>
          <text x="220" y="148" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="700">ถูกขัดถูด้วยผ้าชนิดเดียวกัน</text>
        </g>
      ) : (
        <g>
          <ellipse cx="144" cy="96" rx="56" ry="38" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2.2" />
          <text x="144" y="92" textAnchor="middle" fill="#075985" fontSize="12" fontWeight="800">ลูกโป่งหลังขัดถู</text>
          <text x="144" y="112" textAnchor="middle" fill="#DC2626" fontSize="13" fontWeight="800">−  −  −</text>
          <path d="M 212 96 L 266 96" stroke="#D97706" strokeWidth="2.6" strokeDasharray="5,3" />
          <text x="239" y="84" textAnchor="middle" fill="#B45309" fontSize="11.5" fontWeight="800">แรง = ?</text>
          {[[296, 86], [322, 100], [344, 82], [312, 122], [346, 118]].map(([px, py], i) => (
            <rect key={i} x={px} y={py} width="16" height="10" rx="2" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.4" transform={`rotate(${i * 18 - 20} ${px} ${py})`} />
          ))}
          <text x="326" y="152" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="700">เศษกระดาษชิ้นเล็ก</text>
        </g>
      )}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderEnergyScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'พลังงานและสิ่งแวดล้อม');
  const mode = str(data.mode, 'power');
  const note = str(data.note, '');
  const contentBottom = 178;
  const H = contentBottom + noteBlockH(note);
  const left = mode === 'solar' ? 'แสงอาทิตย์' : mode === 'greenhouse' ? 'เผาเชื้อเพลิง' : mode === 'recycle' ? 'ของใช้แล้ว' : 'แหล่งพลังงาน';
  const mid = mode === 'solar' ? 'แผงโซลาร์เซลล์' : mode === 'greenhouse' ? 'ชั้นบรรยากาศ' : mode === 'recycle' ? 'เลือกหลัก 3R' : 'อุปกรณ์แปลงรูป';
  const right = mode === 'solar' ? 'พลังงานที่ได้ = ?' : mode === 'greenhouse' ? 'แก๊สที่กักความร้อน = ?' : mode === 'recycle' ? 'Reduce/Reuse/Recycle = ?' : 'งาน / ผลลัพธ์ = ?';
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      <defs>
        <marker id="arrEn" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#0284C7" /></marker>
      </defs>
      {mode === 'solar' && <SunShape x={68} y={66} r={14} />}
      <rect x="20" y="96" width="114" height="58" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
      <WrappedText x={77} y={128} maxWidth={102} fontSize={11.5} fill="#92400E" fontWeight="800" text={left} />
      <line x1="136" y1="125" x2="160" y2="125" stroke="#0284C7" strokeWidth="2.8" markerEnd="url(#arrEn)" />
      <rect x="164" y="96" width="112" height="58" rx="10" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2" />
      <WrappedText x={220} y={128} maxWidth={100} fontSize={11.5} fill="#075985" fontWeight="800" text={mid} />
      <line x1="278" y1="125" x2="302" y2="125" stroke="#0284C7" strokeWidth="2.8" markerEnd="url(#arrEn)" />
      <rect x="306" y="92" width="116" height="66" rx="10" fill="#DCFCE7" stroke="#059669" strokeWidth="2" strokeDasharray="5,3" />
      <WrappedText x={364} y={118} maxWidth={102} fontSize={11} lineHeight={14.5} fill="#065F46" fontWeight="800" text={right} />
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderTimelineClockScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพเวลาและช่วงเวลา');
  const startLabel = str(data.startLabel, 'เวลาเริ่มต้น');
  const midLabel = str(data.midLabel, 'ช่วงเวลา = ?');
  const endLabel = str(data.endLabel, 'เวลาสิ้นสุด = ?');
  const note = str(data.note, '');
  const contentBottom = 174;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {/* Mini analog clock on left */}
      <circle cx="58" cy="108" r="28" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2.4" />
      <circle cx="58" cy="108" r="2.5" fill="#0F4C81" />
      <line x1="58" y1="108" x2="58" y2="88" stroke="#0F4C81" strokeWidth="2.4" strokeLinecap="round" />
      <line x1="58" y1="108" x2="72" y2="114" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" />
      {/* Timeline line & arc */}
      <line x1="118" y1="118" x2="394" y2="118" stroke="#0F4C81" strokeWidth="3" />
      <circle cx="136" cy="118" r="7" fill="#0284C7" />
      <circle cx="376" cy="118" r="7" fill="#D97706" />
      <path d="M 142 106 Q 256 54 370 106" fill="none" stroke="#D97706" strokeWidth="2.4" strokeDasharray="5,3" />
      <rect x="196" y="62" width="120" height="24" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" />
      <text x="256" y="78" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">{midLabel}</text>
      <WrappedText x={136} y={142} maxWidth={100} fontSize={11.5} fill="#075985" fontWeight="800" text={startLabel} />
      <WrappedText x={376} y={142} maxWidth={104} fontSize={11.5} fill="#92400E" fontWeight="800" text={endLabel} />
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderUnitRulerScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'สเกลเทียบหน่วยวัด');
  const fromLabel = str(data.fromLabel, 'หน่วยเดิม');
  const toLabel = str(data.toLabel, 'หน่วยที่ถาม = ?');
  const note = str(data.note, '');
  const fromLines = wrapLabel(fromLabel, 146, 12).length;
  const toLines = wrapLabel(toLabel, 146, 12).length;
  const boxH = Math.max(48, Math.max(fromLines, toLines) * 18 + 20);
  const contentBottom = 102 + boxH + 14;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {/* Graduated ruler */}
      <rect x="34" y="46" width="372" height="32" rx="4" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.8" />
      {Array.from({ length: 19 }).map((_, i) => (
        <line key={i} x1={48 + i * 19} y1="46" x2={48 + i * 19} y2={i % 3 === 0 ? 64 : 56} stroke="#92400E" strokeWidth="1.5" />
      ))}
      <rect x="34" y="102" width="160" height={boxH} rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2" />
      <WrappedText x={114} y={102 + boxH / 2 - ((fromLines - 1) * 16) / 2 + 4} maxWidth={146} fontSize={12} lineHeight={16} fill="#075985" fontWeight="800" text={fromLabel} />
      <text x="220" y={102 + boxH / 2 + 6} textAnchor="middle" fill="#64748B" fontSize="18" fontWeight="800">→</text>
      <rect x="246" y="102" width="160" height={boxH} rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="5,3" />
      <WrappedText x={326} y={102 + boxH / 2 - ((toLines - 1) * 16) / 2 + 4} maxWidth={146} fontSize={12} lineHeight={16} fill="#92400E" fontWeight="800" text={toLabel} />
      {note && <WrappedText x={220} y={contentBottom + 14} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

function renderArithmeticScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพการคำนวณ');
  const mode = str(data.mode, 'operands');
  const note = str(data.note, '');
  const contentBottom = 152;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {mode === 'expression' ? (
        <g>
          <rect x="24" y="54" width="298" height="68" rx="10" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2" />
          <WrappedText x={173} y={92} maxWidth={276} fontSize={13.5} fill="#0F172A" fontWeight="800" text={str(data.expression, 'โจทย์คำนวณ')} />
          <text x="336" y="94" textAnchor="middle" fill="#475569" fontSize="18" fontWeight="800">=</text>
          <rect x="352" y="54" width="64" height="68" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="5,3" />
          <text x="384" y="96" textAnchor="middle" fill="#92400E" fontSize="20" fontWeight="800">?</text>
        </g>
      ) : (
        <g>
          <rect x="24" y="56" width="110" height="64" rx="10" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2" />
          <WrappedText x={79} y={92} maxWidth={96} fontSize={13.5} fill="#075985" fontWeight="800" text={str(data.leftLabel, 'จำนวน 1')} />
          <circle cx="158" cy="88" r="16" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2" />
          <text x="158" y="94" textAnchor="middle" fill="#0F4C81" fontSize="17" fontWeight="800">{str(data.op, '+')}</text>
          <rect x="182" y="56" width="110" height="64" rx="10" fill="#DCFCE7" stroke="#059669" strokeWidth="2" />
          <WrappedText x={237} y={92} maxWidth={96} fontSize={13.5} fill="#065F46" fontWeight="800" text={str(data.rightLabel, 'จำนวน 2')} />
          <text x="312" y="94" textAnchor="middle" fill="#475569" fontSize="18" fontWeight="800">=</text>
          <rect x="330" y="56" width="86" height="64" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="5,3" />
          <WrappedText x={373} y={92} maxWidth={74} fontSize={12.5} fill="#92400E" fontWeight="800" text={str(data.askLabel, '?')} />
        </g>
      )}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

/* ---- GEOMETRY ---- */

function renderGeometrySvg(data: Record<string, unknown>): React.ReactNode {
  const shape = str(data.shape, 'rectangle');
  const title = str(data.title, 'แผนภาพเรขาคณิต');

  if (shape === 'trapezoid') {
    const top = str(data.top, 'a');
    const bottom = str(data.bottom, 'b');
    const height = str(data.height, 'h = ?');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <polygon points="130,46 290,46 345,154 75,154" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="130" y1="46" x2="130" y2="154" stroke="#DC2626" strokeWidth="2" strokeDasharray="5,4" />
        <rect x="130" y="142" width="12" height="12" fill="none" stroke="#DC2626" strokeWidth="1.5" />
        <text x="210" y="34" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="600">{top}</text>
        <text x="210" y="176" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="600">{bottom}</text>
        <WrappedText x={142} y={106} maxWidth={140} fontSize={12.5} fill="#DC2626" fontWeight="600" anchor="start" text={height} />
      </svg>
    );
  }

  if (shape === 'circle') {
    const label = str(data.radiusLabel, 'r');
    const note = str(data.note, '');
    const H = 176 + noteBlockH(note, 384, 11.5);
    return (
      <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height={H} fill="#F8FAFC" rx="8" />
        <circle cx="210" cy="96" r="66" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <circle cx="210" cy="96" r="3.5" fill="#0F4C81" />
        <line x1="210" y1="96" x2="276" y2="96" stroke="#DC2626" strokeWidth="2.2" />
        <text x="243" y="88" textAnchor="middle" fill="#DC2626" fontSize="12.5" fontWeight="700">{label}</text>
        {note && <WrappedText x={210} y={182} maxWidth={384} fontSize={11.5} fill="#334155" text={note} />}
      </svg>
    );
  }

  if (shape === 'semicircle') {
    const label = str(data.radiusLabel, 'r');
    const note = str(data.note, '');
    const H = 176 + noteBlockH(note, 384, 11.5);
    return (
      <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height={H} fill="#F8FAFC" rx="8" />
        <path d="M 110 138 A 100 100 0 0 1 310 138 Z" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <circle cx="210" cy="138" r="3.5" fill="#0F4C81" />
        <line x1="210" y1="138" x2="310" y2="138" stroke="#DC2626" strokeWidth="2.4" />
        <text x="260" y="128" textAnchor="middle" fill="#DC2626" fontSize="12.5" fontWeight="700">{label}</text>
        <text x="210" y="158" textAnchor="middle" fill="#475569" fontSize="11.5">เส้นผ่านศูนย์กลาง = 2r</text>
        {note && <WrappedText x={210} y={182} maxWidth={384} fontSize={11.5} fill="#334155" text={note} />}
      </svg>
    );
  }

  if (shape === 'annulus') {
    const outerLabel = str(data.outerRadiusLabel, 'R');
    const innerLabel = str(data.innerRadiusLabel, 'r');
    const note = str(data.note, '');
    const H = 182 + noteBlockH(note, 384, 11.5);
    return (
      <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height={H} fill="#F8FAFC" rx="8" />
        <circle cx="210" cy="96" r="72" fill="#BAE6FD" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx="210" cy="96" r="44" fill="#FFFFFF" stroke="#0284C7" strokeWidth="2" />
        <circle cx="210" cy="96" r="3.2" fill="#0F4C81" />
        <line x1="210" y1="96" x2="282" y2="96" stroke="#DC2626" strokeWidth="2.2" />
        <text x="256" y="88" textAnchor="middle" fill="#DC2626" fontSize="11.5" fontWeight="700">{outerLabel}</text>
        <line x1="210" y1="96" x2="210" y2="52" stroke="#0284C7" strokeWidth="2.2" />
        <text x="198" y="76" textAnchor="end" fill="#0284C7" fontSize="11.5" fontWeight="700">{innerLabel}</text>
        {note && <WrappedText x={210} y={188} maxWidth={384} fontSize={11.5} fill="#334155" text={note} />}
      </svg>
    );
  }

  if (shape === 'regular_polygon') {
    const sides = Math.max(3, Math.min(16, Math.round(num(data.sides, 6))));
    const label = str(data.label, `รูป ${sides} เหลี่ยมด้านเท่า`);
    const note = str(data.note, '');
    const cx = 210;
    const cy = 98;
    const r = 60;
    const pts = Array.from({ length: sides })
      .map((_, i) => {
        const theta = -Math.PI / 2 + (2 * Math.PI * i) / sides;
        return `${(cx + r * Math.cos(theta)).toFixed(1)},${(cy + r * Math.sin(theta)).toFixed(1)}`;
      })
      .join(' ');
    const H = 172 + noteBlockH(note, 384, 12);
    return (
      <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height={H} fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{label}</text>
        <polygon points={pts} fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx={cx} cy={cy} r="2.8" fill="#64748B" />
        <text x={cx} y={cy + 6} textAnchor="middle" fill="#0F4C81" fontSize="12.5" fontWeight="700">n = {sides}</text>
        {note && <WrappedText x={210} y={180} maxWidth={384} fontSize={12} fill="#DC2626" fontWeight="700" text={note} />}
      </svg>
    );
  }

  if (shape === 'right_triangle') {
    const base = str(data.base, 'a');
    const height = str(data.height, 'b');
    const hyp = str(data.hyp, 'c');
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <polygon points="124,158 326,158 124,42" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <rect x="124" y="144" width="14" height="14" fill="none" stroke="#0F4C81" strokeWidth="1.8" />
        <WrappedText x={225} y={180} maxWidth={220} fontSize={12.5} fill="#0F172A" fontWeight="600" text={base} />
        <WrappedText x={114} y={96} maxWidth={102} fontSize={11.5} fill="#0F172A" fontWeight="600" anchor="end" text={height} />
        <WrappedText x={238} y={84} maxWidth={168} fontSize={12} fill="#0F4C81" fontWeight="700" anchor="start" text={hyp} />
      </svg>
    );
  }

  if (shape === 'cuboid') {
    const w = str(data.w ?? data.width, 'กว้าง');
    const l = str(data.l ?? data.depth, 'ยาว');
    const h = str(data.h ?? data.height, 'สูง');
    const fillRatio = Math.max(0, Math.min(1, num(data.fillRatio, 0)));
    const waterHeight = Math.round(78 * fillRatio);
    return (
      <svg viewBox="0 0 420 215" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="215" fill="#F8FAFC" rx="8" />
        <polygon points="162,42 308,42 308,120 162,120" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4,4" />
        {fillRatio > 0 && (
          <polygon
            points={`124,${158 - waterHeight} 270,${158 - waterHeight} 270,158 124,158`}
            fill="#BAE6FD"
            opacity="0.8"
          />
        )}
        <polygon points="124,80 270,80 270,158 124,158" fill={fillRatio > 0 ? 'none' : '#E0F2FE'} stroke="#0F4C81" strokeWidth="2.2" />
        <polygon points="124,80 162,42 308,42 270,80" fill="#DBEAFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="270,80 308,42 308,120 270,158" fill="#BFDBFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <WrappedText x={197} y={180} maxWidth={180} fontSize={12.5} fill="#0F172A" fontWeight="600" text={l} />
        <WrappedText x={312} y={142} maxWidth={96} fontSize={11.5} fill="#0F172A" fontWeight="600" anchor="start" text={w} />
        <WrappedText x={114} y={114} maxWidth={102} fontSize={11.5} fill="#0F172A" fontWeight="600" anchor="end" text={h} />
      </svg>
    );
  }

  if (shape === 'triangle') {
    const base = str(data.base, 'ฐาน = ?');
    const height = str(data.height, 'สูง = ?');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <polygon points="80,158 340,158 190,42" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="190" y1="42" x2="190" y2="158" stroke="#DC2626" strokeWidth="2" strokeDasharray="5,4" />
        <rect x="190" y="146" width="12" height="12" fill="none" stroke="#DC2626" strokeWidth="1.5" />
        <text x="210" y="180" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="600">{base}</text>
        <WrappedText x={200} y={104} maxWidth={140} fontSize={12.5} fill="#DC2626" fontWeight="600" anchor="start" text={height} />
      </svg>
    );
  }

  if (shape === 'parallel_angles') {
    const a1 = str(data.angle1, 'x°');
    const a2 = str(data.angle2, 'y°');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <line x1="60" y1="68" x2="360" y2="68" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="60" y1="138" x2="360" y2="138" stroke="#0F4C81" strokeWidth="2.5" />
        <line x1="150" y1="24" x2="275" y2="180" stroke="#DC2626" strokeWidth="2.2" />
        <text x="206" y="60" fill="#0F172A" fontSize="13" fontWeight="600">{a1}</text>
        <text x="255" y="130" fill="#DC2626" fontSize="13" fontWeight="600">{a2}</text>
        <text x="345" y="58" fill="#475569" fontSize="11">L₁ // L₂</text>
      </svg>
    );
  }

  // Default: rectangle / shaded composite — shifted right so left label never clips
  const w = str(data.width, 'กว้าง');
  const h = str(data.height, 'ยาว');
  const shaded = Boolean(data.shadedTriangle);
  return (
    <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="200" fill="#F8FAFC" rx="8" />
      <rect x="118" y="42" width="218" height="114" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2.5" />
      {shaded && (
        <polygon points="118,156 336,156 227,42" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2" />
      )}
      <WrappedText x={227} y={176} maxWidth={220} fontSize={13} fill="#0F172A" fontWeight="600" text={w} />
      <WrappedText x={108} y={96} maxWidth={96} fontSize={12} fill="#0F172A" fontWeight="600" anchor="end" text={h} />
      {shaded && <text x="227" y="128" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="600">พื้นที่แรเงา = ?</text>}
    </svg>
  );
}

/* ---- BAR MODEL ---- */

function renderBarModelSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'Singapore Math Bar Model');
  const proportionalMode = Boolean(data.proportionalMode);
  const bars = Array.isArray(data.bars)
    ? (data.bars as Array<{ label: string; units: number; valuePercent?: number; isUnknown?: boolean; note?: string; color?: string }>)
    : [
        { label: 'ส่วนที่ 1', units: 3, note: '?' },
        { label: 'ส่วนที่ 2', units: 5, note: '?' },
      ];
  const totalLabel = str(data.totalLabel, '');

  if (proportionalMode) {
    const maxPct = Math.max(100, ...bars.map((b) => num(b.valuePercent ?? b.units, 100)));
    const maxBarPx = 190;
    const rowTops: number[] = [];
    let cursorY = 46;
    for (const b of bars) {
      rowTops.push(cursorY);
      const pct = Math.max(10, num(b.valuePercent ?? b.units, 100));
      const barW = b.isUnknown ? 116 : Math.round((pct / maxPct) * maxBarPx);
      const lLines = wrapLabel(b.label, 72, 11.5).length;
      const nW = Math.max(60, 428 - (96 + barW + 8));
      const nLines = b.note ? wrapLabel(b.note, nW, 11.5).length : 1;
      cursorY += Math.max(44, Math.max(lLines, nLines) * 16 + 22);
    }
    const totalH = totalLabel ? noteBlockH(totalLabel, 396, 11.5) : 12;
    const svgHeight = cursorY + totalH;
    return (
      <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {bars.map((b, idx) => {
          const y = rowTops[idx];
          const pct = Math.max(10, num(b.valuePercent ?? b.units, 100));
          const barW = Math.round((pct / maxPct) * maxBarPx);
          const isUnknown = Boolean(b.isUnknown);
          const fill = isUnknown ? '#FEF3C7' : idx === 0 ? '#E0F2FE' : '#DCFCE7';
          const stroke = isUnknown ? '#D97706' : idx === 0 ? '#0284C7' : '#059669';
          const actualW = isUnknown ? 116 : barW;
          return (
            <g key={idx}>
              <WrappedText x={16} y={y + 14} maxWidth={72} fontSize={11.5} fill="#334155" fontWeight="700" anchor="start" text={b.label} />
              <rect x={96} y={y} width={actualW} height="28" rx="4" fill={fill} stroke={stroke} strokeWidth="1.8"
                strokeDasharray={isUnknown ? '5,3' : undefined} />
              {isUnknown && (
                <text x={96 + actualW / 2} y={y + 19} textAnchor="middle" fill="#B45309" fontSize="13" fontWeight="700">?</text>
              )}
              {b.note && (
                <WrappedText x={96 + actualW + 8} y={y + 14}
                  maxWidth={Math.max(60, 428 - (96 + actualW + 8))}
                  fontSize={11.5} fill="#0F172A" fontWeight="700" anchor="start" text={b.note} />
              )}
            </g>
          );
        })}
        {totalLabel && (
          <WrappedText x={220} y={cursorY + 14} maxWidth={396} fontSize={11.5} fill="#0F4C81" fontWeight="700" text={totalLabel} />
        )}
      </svg>
    );
  }

  const maxUnits = Math.max(1, ...bars.map((b) => num(b.units, 1)));
  const unitWidth = Math.min(38, Math.floor(204 / maxUnits));
  const rowTops: number[] = [];
  let cursorY = 46;
  for (const b of bars) {
    rowTops.push(cursorY);
    const uCount = Math.max(1, Math.min(10, Math.round(num(b.units, 1))));
    const lLines = wrapLabel(b.label, 86, 11.5).length;
    const nX = 114 + uCount * unitWidth;
    const nW = Math.max(68, 428 - nX);
    const nLines = b.note ? wrapLabel(b.note, nW, 11.5).length : 1;
    cursorY += Math.max(44, Math.max(lLines, nLines) * 16 + 22);
  }
  const totalH = totalLabel ? noteBlockH(totalLabel, 396, 11.5) : 12;
  const svgHeight = cursorY + totalH;

  return (
    <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
      {bars.map((b, idx) => {
        const y = rowTops[idx];
        const uCount = Math.max(1, Math.min(10, Math.round(num(b.units, 1))));
        const fill = b.color || (idx % 2 === 0 ? '#E0F2FE' : '#DCFCE7');
        const stroke = idx % 2 === 0 ? '#0284C7' : '#059669';
        const noteX = 114 + uCount * unitWidth;
        return (
          <g key={idx}>
            <WrappedText x={16} y={y + 14} maxWidth={86} fontSize={11.5} fill="#334155" fontWeight="700" anchor="start" text={b.label} />
            {Array.from({ length: uCount }).map((_, u) => (
              <rect key={u} x={108 + u * unitWidth} y={y} width={unitWidth} height="28" fill={fill} stroke={stroke} strokeWidth="1.6" />
            ))}
            {b.note && (
              <WrappedText x={noteX} y={y + 14}
                maxWidth={Math.max(68, 428 - noteX)}
                fontSize={11.5} fill="#0F172A" fontWeight="700" anchor="start" text={b.note} />
            )}
          </g>
        );
      })}
      {totalLabel && (
        <WrappedText x={220} y={cursorY + 14} maxWidth={396} fontSize={11.5} fill="#0F4C81" fontWeight="700" text={totalLabel} />
      )}
    </svg>
  );
}

/* ---- FRACTIONS & MIXED NUMBERS (with whole-number operands, zero overlap) ---- */

function FractionPicture({
  num: n,
  den,
  label,
  isWhole,
  x,
  y,
  w,
  compact,
}: {
  num: number;
  den: number;
  label?: string;
  isWhole?: boolean;
  x: number;
  y: number;
  w: number;
  compact: boolean;
}): React.ReactNode {
  const cx = x + w / 2;
  const display = label || (den === 1 ? String(n) : `${n}/${den}`);

  // Whole-number operand (e.g., "15" in "15 − 4 3/5 − 3 7/10")
  if (isWhole || den === 1) {
    return (
      <g>
        <WrappedText x={cx} y={y - 10} maxWidth={w} fontSize={10.5} fill="#475569" fontWeight="700" text="จำนวนเต็ม" />
        <rect x={x} y={y} width={w} height="28" rx="4" fill="#0284C7" stroke="#0F4C81" strokeWidth="1.6" />
        <text x={cx} y={y + 18} textAnchor="middle" fill="#FFFFFF" fontSize="11.5" fontWeight="800">
          เต็ม {n}
        </text>
        <circle cx={cx} cy={y + 62} r={compact ? 20 : 24} fill="#38BDF8" stroke="#0F4C81" strokeWidth="1.6" />
        <text x={cx} y={y + 67} textAnchor="middle" fill="#082F49" fontSize="12" fontWeight="800">{n}</text>
        <WrappedText x={cx} y={y + 104} maxWidth={w + 4} fontSize={13} fill="#0F172A" fontWeight="800" text={display} />
      </g>
    );
  }

  const wholes = Math.max(1, Math.ceil(n / den));
  const wholePart = Math.floor(n / den);
  const rem = n % den;
  const r = compact ? 20 : 25;
  const cy = y + 60;

  // Mixed numbers (e.g. 1 1/2, 3 7/10, 5 3/4, 14 2/5): unified clean two-tier bars (whole bar + fractional bar)
  if (wholePart >= 1 && rem > 0) {
    const cellW = w / den;
    return (
      <g>
        <WrappedText x={cx} y={y - 10} maxWidth={w} fontSize={10.5} fill="#475569" fontWeight="700" text={`เต็ม ${wholePart} + ${rem}/${den}`} />
        <rect x={x} y={y} width={w} height="24" rx="3" fill="#38BDF8" stroke="#0F4C81" strokeWidth="1.4" />
        <text x={cx} y={y + 16} textAnchor="middle" fill="#082F49" fontSize="10.5" fontWeight="800">
          {wholePart} เต็ม
        </text>
        {Array.from({ length: den }).map((_, i) => (
          <rect key={i} x={x + i * cellW} y={y + 32} width={cellW} height="24"
            fill={i < rem ? '#38BDF8' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.2" />
        ))}
        <text x={cx} y={y + 74} textAnchor="middle" fill="#475569" fontSize="10" fontWeight="700">
          {rem} ใน {den} ส่วน
        </text>
        <WrappedText x={cx} y={y + 104} maxWidth={w + 4} fontSize={13} fill="#0F172A" fontWeight="800" text={display} />
      </g>
    );
  }

  const barW = w / wholes;
  const cellW = barW / den;
  const showPie = n <= den && den <= 24;
  const pieParts = showPie ? Array.from({ length: den }).map((_, i) => {
    const a0 = -Math.PI / 2 + (2 * Math.PI * i) / den;
    const a1 = -Math.PI / 2 + (2 * Math.PI * (i + 1)) / den;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const filled = i < (n % den === 0 && n > 0 ? den : n % den);
    return (
      <path key={i}
        d={`M ${cx} ${cy} L ${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)} Z`}
        fill={filled ? '#38BDF8' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.3" />
    );
  }) : [];

  const shortTop = wholePart > 0 && rem > 0
    ? `${wholePart} เต็ม + ${rem}/${den}`
    : compact
      ? `${Math.min(n, wholes * den)} ใน ${den}`
      : `แบ่ง ${den} ระบาย ${Math.min(n, wholes * den)}`;

  return (
    <g>
      <WrappedText x={cx} y={y - 10} maxWidth={w} fontSize={10.5} fill="#475569" fontWeight="700" text={shortTop} />
      {Array.from({ length: wholes }).map((_, wi) => (
        <g key={wi}>
          {Array.from({ length: den }).map((_, i) => {
            const idx = wi * den + i;
            return <rect key={i} x={x + wi * barW + i * cellW} y={y} width={cellW} height="22"
              fill={idx < n ? '#38BDF8' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.2" />;
          })}
        </g>
      ))}
      {showPie ? pieParts : (
        <WrappedText
          x={cx}
          y={cy + 2}
          maxWidth={w}
          fontSize={10.5}
          fill="#475569"
          fontWeight="700"
          text={wholePart > 0 && rem > 0 ? `${wholePart} แท่ง + ${rem}/${den}` : `เต็ม ${wholePart} แท่ง`}
        />
      )}
      <WrappedText x={cx} y={y + 104} maxWidth={w + 4} fontSize={13.5} fill="#0F172A" fontWeight="800" text={display} />
    </g>
  );
}

function renderFractionNumberLineSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'รูปเศษส่วน');
  const list = Array.isArray(data.fractions) && data.fractions.length > 0
    ? (data.fractions as Array<{ num: number; den: number; label?: string; isWhole?: boolean }>).slice(0, 4)
    : [{ num: Math.round(num(data.highlightStep, 1)), den: Math.max(2, Math.min(24, Math.round(num(data.divisions, 8)))) }];
  const op = str(data.op, '');
  const ops = Array.isArray(data.ops) ? (data.ops as string[]) : [];
  const ask = str(data.askLabel, '');

  const count = list.length;
  const hasWordOp = ops.some((o) => o.length > 2) || op.length > 2;
  const opSlot = count <= 1 ? 0 : hasWordOp ? (count >= 4 ? 34 : 44) : (count >= 4 ? 22 : 28);
  const availW = 408 - opSlot * Math.max(0, count - 1);
  const itemW = count === 1 ? 184 : Math.floor(availW / count);
  const startX = count === 1 ? (440 - itemW) / 2 : 16;
  const titleLines = wrapLabel(title, 404, 13).length;
  const topY = 44 + titleLines * 18;
  const contentBottom = topY + 114;
  const H = ask ? contentBottom + 40 : contentBottom + 10;

  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {list.map((f, i) => {
        const ix = startX + i * (itemW + opSlot);
        const opText = ops[i] || op || 'เทียบ';
        const opDisplay = opText === 'เทียบกับ' && count >= 3 ? 'เทียบ' : opText;
        return (
          <g key={i}>
            <FractionPicture
              num={Math.max(0, Math.round(f.num))}
              den={Math.max(1, Math.min(100, Math.round(f.den)))}
              label={f.label}
              isWhole={Boolean(f.isWhole)}
              x={ix}
              y={topY}
              w={itemW}
              compact={count >= 3}
            />
            {i < count - 1 && (
              <text
                x={ix + itemW + opSlot / 2}
                y={topY + 62}
                textAnchor="middle"
                fill="#B45309"
                fontSize={opDisplay.length > 2 ? 11 : 18}
                fontWeight="800"
              >
                {opDisplay}
              </text>
            )}
          </g>
        );
      })}
      {ask && (
        <g>
          <rect x="132" y={contentBottom + 6} width="176" height="26" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
          <text x="220" y={contentBottom + 23} textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="800">{ask}</text>
        </g>
      )}
    </svg>
  );
}

/* ---- CIRCUIT ---- */

function renderCircuitSvg(data: Record<string, unknown>): React.ReactNode {
  const mode = str(data.mode, 'parallel');
  const title = str(data.title, 'แผนภาพวงจรไฟฟ้า');
  const voltage = str(data.voltage, '3V');
  const note = str(data.note, '');
  const contentBottom = 166;
  const H = contentBottom + noteBlockH(note, 384, 11.5);

  return (
    <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={384} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
      {/* Battery shifted right to x=90 so left voltage label never clips */}
      <line x1="90" y1="58" x2="90" y2="93" stroke="#0F172A" strokeWidth="2.2" />
      <line x1="75" y1="93" x2="105" y2="93" stroke="#0F4C81" strokeWidth="3" />
      <line x1="82" y1="104" x2="98" y2="104" stroke="#0F4C81" strokeWidth="2" />
      <line x1="90" y1="104" x2="90" y2="152" stroke="#0F172A" strokeWidth="2.2" />
      <WrappedText x={70} y={98} maxWidth={62} fontSize={11} fill="#0F4C81" fontWeight="700" anchor="end" text={voltage} />

      {mode === 'series_parallel' ? (
        <>
          <line x1="90" y1="58" x2="230" y2="58" stroke="#0F172A" strokeWidth="2.2" />
          <circle cx="160" cy="58" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="160" y="62" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">A</text>
          <line x1="230" y1="58" x2="230" y2="120" stroke="#0F172A" strokeWidth="2" />
          <line x1="230" y1="58" x2="364" y2="58" stroke="#0F172A" strokeWidth="2" />
          <line x1="230" y1="120" x2="364" y2="120" stroke="#0F172A" strokeWidth="2" />
          <circle cx="297" cy="58" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="297" y="62" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">B</text>
          <circle cx="297" cy="120" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="297" y="124" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">C</text>
          <line x1="364" y1="58" x2="364" y2="152" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="90" y1="152" x2="364" y2="152" stroke="#0F172A" strokeWidth="2.2" />
        </>
      ) : mode === 'parallel' ? (
        <>
          <line x1="90" y1="58" x2="360" y2="58" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="90" y1="152" x2="360" y2="152" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="205" y1="58" x2="205" y2="152" stroke="#0F172A" strokeWidth="2" />
          <circle cx="205" cy="105" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="205" y="109" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L1</text>
          <line x1="325" y1="58" x2="325" y2="152" stroke="#0F172A" strokeWidth="2" />
          <circle cx="325" cy="105" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="325" y="109" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L2</text>
        </>
      ) : (
        <>
          <line x1="90" y1="58" x2="360" y2="58" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="360" y1="58" x2="360" y2="152" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="90" y1="152" x2="360" y2="152" stroke="#0F172A" strokeWidth="2.2" />
          <circle cx="185" cy="58" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="185" y="62" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L1</text>
          <circle cx="280" cy="58" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="280" y="62" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L2</text>
        </>
      )}
      {note && <WrappedText x={210} y={contentBottom + 16} maxWidth={384} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

/* ---- SCIENCE EXPERIMENT ---- */

function renderScienceExperimentSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ชุดการทดลองวิทยาศาสตร์');
  const leftLabel = str(data.leftLabel, 'ชุดทดลอง A');
  const rightLabel = str(data.rightLabel, 'ชุดทดลอง B');
  const leftDetail = str(data.leftDetail, 'เงื่อนไข 1');
  const rightDetail = str(data.rightDetail, 'เงื่อนไข 2');
  const note = str(data.note, '');

  const lHeadLines = wrapLabel(leftLabel, 138, 12).length;
  const rHeadLines = wrapLabel(rightLabel, 138, 12).length;
  const headLines = Math.max(lHeadLines, rHeadLines, 1);
  const detailY = 72 + headLines * 16 + 8;
  const lLines = wrapLabel(leftDetail, 134, 11).length;
  const rLines = wrapLabel(rightDetail, 134, 11).length;
  const boxH = Math.max(88, (detailY - 48) + Math.max(lLines, rLines, 1) * 15 + 12);
  const contentBottom = 50 + boxH + 6;
  const H = contentBottom + noteBlockH(note, 384, 11.5);

  return (
    <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={384} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
      <rect x="26" y="48" width="154" height={boxH} rx="8" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2" />
      <WrappedText x={103} y={72} maxWidth={138} fontSize={12} lineHeight={16} fill="#0F172A" fontWeight="700" text={leftLabel} />
      <WrappedText x={103} y={detailY} maxWidth={134} fontSize={11} lineHeight={15} fill="#334155" text={leftDetail} />
      <text x="210" y={48 + boxH / 2 + 5} textAnchor="middle" fill="#64748B" fontSize="15" fontWeight="700">vs</text>
      <rect x="240" y="48" width="154" height={boxH} rx="8" fill="#DCFCE7" stroke="#059669" strokeWidth="2" />
      <WrappedText x={317} y={72} maxWidth={138} fontSize={12} lineHeight={16} fill="#0F172A" fontWeight="700" text={rightLabel} />
      <WrappedText x={317} y={detailY} maxWidth={134} fontSize={11} lineHeight={15} fill="#334155" text={rightDetail} />
      {note && <WrappedText x={210} y={contentBottom + 16} maxWidth={384} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

/* ---- HUMAN BODY ---- */

function renderHumanBodySvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพระบบร่างกาย / ชีววิทยา');
  const steps = (Array.isArray(data.steps) ? (data.steps as string[]) : ['อวัยวะที่ 1', 'อวัยวะที่ 2', 'อวัยวะที่ 3', 'อวัยวะที่ 4']).slice(0, 4);
  const system = str(data.system, /ย่อย|อาหาร/.test(title) ? 'digestive' : 'nervous');
  const note = str(data.note, 'พิจารณาลำดับและหน้าที่ของโครงสร้างที่ระบุในแผนภาพ');
  const contentBottom = 196;
  const H = contentBottom + noteBlockH(note);
  const organY = [62, 96, 128, 160];
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {/* Body silhouette */}
      <circle cx="118" cy="58" r="22" fill="#FDE8D7" stroke="#B45309" strokeWidth="1.8" />
      <path d="M118 80 L118 150 M78 96 L118 108 L158 96 M118 150 L92 192 M118 150 L144 192"
        fill="none" stroke="#B45309" strokeWidth="7" strokeLinecap="round" />
      <path d="M92 84 Q118 74 144 84 L150 150 Q118 162 86 150 Z" fill="#FFF7ED" stroke="#B45309" strokeWidth="1.6" />
      {system === 'digestive' && (
        <g>
          <ellipse cx="118" cy="60" rx="9" ry="5" fill="#FCA5A5" stroke="#DC2626" />
          <path d="M118 66 L118 104" stroke="#F97316" strokeWidth="5" strokeLinecap="round" />
          <path d="M104 108 Q118 98 134 110 Q136 128 118 130 Q102 126 104 108" fill="#FDBA74" stroke="#EA580C" strokeWidth="1.6" />
          <path d="M102 140 q8 -8 16 0 q8 8 16 0 M102 152 q8 -8 16 0 q8 8 16 0" fill="none" stroke="#DB2777" strokeWidth="3.4" strokeLinecap="round" />
        </g>
      )}
      {system === 'respiratory' && (
        <g>
          <path d="M118 62 L118 100 M118 100 L100 116 M118 100 L136 116" fill="none" stroke="#0284C7" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="98" cy="128" rx="17" ry="24" fill="#BAE6FD" stroke="#0284C7" strokeWidth="1.6" />
          <ellipse cx="138" cy="128" rx="17" ry="24" fill="#BAE6FD" stroke="#0284C7" strokeWidth="1.6" />
        </g>
      )}
      {system === 'circulatory' && (
        <g>
          <path d="M118 104 q-18 -16 -28 -2 q-8 14 28 34 q36 -20 28 -34 q-10 -14 -28 2" fill="#FCA5A5" stroke="#DC2626" strokeWidth="1.8" />
          <path d="M104 96 Q84 130 96 166 M132 96 Q152 130 140 166" fill="none" stroke="#2563EB" strokeWidth="3" strokeDasharray="5,3" />
        </g>
      )}
      {system === 'nervous' && (
        <g>
          <ellipse cx="118" cy="56" rx="15" ry="12" fill="#FBCFE8" stroke="#DB2777" strokeWidth="1.6" />
          <path d="M118 68 L118 150 M118 96 L88 112 M118 96 L148 112 M118 150 L96 186 M118 150 L140 186"
            fill="none" stroke="#DB2777" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      )}
      {/* Organ order labels — asked organs stay '?' from the enricher */}
      {steps.map((step, i) => {
        const y = organY[i] ?? 160;
        const asked = step.includes('?');
        return (
          <g key={i}>
            <line x1="168" y1={y} x2="196" y2={y} stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="3,3" />
            <circle cx="210" cy={y} r="11" fill={asked ? '#FEF3C7' : '#E0F2FE'} stroke={asked ? '#D97706' : '#0284C7'} strokeWidth="1.6" />
            <text x="210" y={y + 4} textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="800">{i + 1}</text>
            <WrappedText x={232} y={y + 4} maxWidth={188} fontSize={11.5} fill="#0F172A" fontWeight="700" anchor="start" text={step} />
            {i < steps.length - 1 && <line x1="210" y1={y + 13} x2="210" y2={(organY[i + 1] ?? y + 32) - 13} stroke="#64748B" strokeWidth="1.8" />}
          </g>
        );
      })}
      <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />
    </svg>
  );
}

/* ---- CHART / TABLE ---- */

const PIE_COLORS = ['#0284C7', '#16A34A', '#F59E0B', '#DB2777', '#7C3AED', '#0D9488', '#EA580C', '#64748B'];

function renderPieChartSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภูมิรูปวงกลม');
  const slices = (Array.isArray(data.slices) ? data.slices : []) as Array<{
    label: string;
    pct: number | null;
    isUnknown?: boolean;
  }>;
  const total = slices.reduce((sum, sl) => sum + Math.max(0, num(sl.pct, 0)), 0) || 100;
  const cx = 150;
  const cy = 128;
  const r = 92;
  let angle = -90;
  const paths = slices.map((sl, i) => {
    const pct = Math.max(0, num(sl.pct, 0));
    const sweep = (pct / total) * 360;
    const a0 = (angle * Math.PI) / 180;
    const a1 = ((angle + sweep) * Math.PI) / 180;
    angle += sweep;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const large = sweep > 180 ? 1 : 0;
    const mid = (a0 + a1) / 2;
    const lx = cx + r * 0.62 * Math.cos(mid);
    const ly = cy + r * 0.62 * Math.sin(mid);
    return (
      <g key={i}>
        <path
          d={`M ${cx} ${cy} L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`}
          fill={sl.isUnknown ? '#FEF3C7' : PIE_COLORS[i % PIE_COLORS.length]}
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeDasharray={sl.isUnknown ? '6 3' : undefined}
        />
        <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fill={sl.isUnknown ? '#92400E' : '#FFFFFF'} fontSize="13" fontWeight="700">
          {sl.isUnknown ? '?' : `${pct}%`}
        </text>
      </g>
    );
  });
  const legendY = 52;
  const H = Math.max(248, legendY + slices.length * 24 + 34);
  return (
    <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height={H} fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {paths}
      <text x={cx} y={cy + r + 20} textAnchor="middle" fill="#475569" fontSize="11">
        {str(data.totalLabel, 'ทั้งวงกลม 100%')}
      </text>
      {slices.map((sl, i) => (
        <g key={`legend-${i}`}>
          <rect x="268" y={legendY + i * 24 - 10} width="12" height="12" rx="2"
            fill={sl.isUnknown ? '#FEF3C7' : PIE_COLORS[i % PIE_COLORS.length]}
            stroke={sl.isUnknown ? '#D97706' : 'none'} strokeDasharray={sl.isUnknown ? '3 2' : undefined} />
          <text x="286" y={legendY + i * 24} fill="#1E293B" fontSize="11.5">
            {sl.label} {sl.isUnknown ? '?%' : `${num(sl.pct, 0)}%`}
          </text>
        </g>
      ))}
    </svg>
  );
}

function renderChartTableSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ตารางและแผนภูมิข้อมูล');
  if (data.kind === 'pie' && Array.isArray(data.slices) && data.slices.length >= 2) {
    return renderPieChartSvg(data);
  }
  const bars = Array.isArray(data.bars)
    ? (data.bars as Array<{ label: string; value: number; isUnknown?: boolean }>)
    : null;

  if (bars && bars.length > 0) {
    const maxVal = Math.max(1, ...bars.filter((b) => !b.isUnknown).map((b) => num(b.value, 0)));
    const slot = Math.floor(340 / bars.length);
    const barW = Math.max(16, Math.min(54, slot - 10));
    const note = str(data.note, '');
    const nLines = noteLines(note, 384, 11);
    const axisTop = nLines > 0 ? 46 + nLines * 15 : 44;
    const axisBottom = axisTop + 112;
    const maxLabelLines = Math.max(1, ...bars.map((b) => wrapLabel(b.label, Math.max(36, slot - 2), 10.5).length));
    const H = axisBottom + 18 + maxLabelLines * 14 + 8;

    return (
      <svg viewBox={`0 0 420 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={384} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {note ? (
          <WrappedText x={210} y={40} maxWidth={384} fontSize={11} lineHeight={14.5} fill="#475569" text={note} />
        ) : null}
        <line x1="44" y1={axisBottom} x2="396" y2={axisBottom} stroke="#334155" strokeWidth="1.8" />
        <line x1="44" y1={axisTop} x2="44" y2={axisBottom} stroke="#334155" strokeWidth="1.8" />
        {bars.map((b, i) => {
          const h = b.isUnknown ? 42 : Math.max(4, Math.round((num(b.value, 0) / maxVal) * 86));
          const x = 50 + i * slot + Math.floor((slot - barW) / 2);
          const y = axisBottom - h;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barW} height={h}
                fill={b.isUnknown ? '#FEF3C7' : '#0284C7'}
                stroke={b.isUnknown ? '#D97706' : 'none'}
                strokeWidth={b.isUnknown ? 1.6 : 0}
                strokeDasharray={b.isUnknown ? '5 3' : undefined} rx="3" />
              <text x={x + barW / 2} y={y - 6} textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="700">
                {b.isUnknown ? '?' : num(b.value, 0).toLocaleString('en-US')}
              </text>
              <WrappedText x={x + barW / 2} y={axisBottom + 15} maxWidth={Math.max(36, slot - 2)} fontSize={10.5} lineHeight={13.5} fill="#475569" text={b.label} />
            </g>
          );
        })}
      </svg>
    );
  }

  const headers = Array.isArray(data.headers) ? (data.headers as string[]) : ['รายการ', 'ค่าข้อมูล'];
  const rows = Array.isArray(data.rows) ? (data.rows as string[][]) : [];
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
        {title}
      </div>
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
            {headers.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, rIdx) => (
            <tr key={rIdx}>
              {r.map((cell, cIdx) => (
                <td key={cIdx} className="px-3 py-2 font-mono text-slate-800 tabular-nums">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderMapTimelineSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'เส้นเวลา / แผนภาพภูมิศาสตร์');
  const events = Array.isArray(data.events)
    ? (data.events as Array<{ year: string; label: string }>)
    : [
        { year: 'พ.ศ. 1792', label: 'สุโขทัย' },
        { year: 'พ.ศ. 1893', label: 'อยุธยา' },
        { year: 'พ.ศ. 2310', label: 'ธนบุรี' },
        { year: 'พ.ศ. 2325', label: 'รัตนโกสินทร์' },
      ];

  return (
    <svg viewBox="0 0 440 150" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height="150" fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      <line x1="36" y1="82" x2="404" y2="82" stroke="#0F4C81" strokeWidth="2.5" />
      {events.slice(0, 4).map((ev, i) => {
        const cx = 64 + i * 104;
        return (
          <g key={i}>
            <circle cx={cx} cy="82" r="7" fill="#0F4C81" />
            <text x={cx} y="62" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">{ev.year}</text>
            <WrappedText x={cx} y={108} maxWidth={94} fontSize={11} fill="#1E293B" fontWeight="600" text={ev.label} />
          </g>
        );
      })}
    </svg>
  );
}

function renderEnglishSceneCard(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'NOTICE');
  if (data.mode === 'dialogue' && Array.isArray(data.turns)) {
    const turns = (data.turns as Array<{ speaker: string; text: string }>).slice(0, 3);
    const bubbleY = (idx: number) => 42 + idx * 54;
    const H = 48 + turns.length * 54 + 14;
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <text x="18" y="25" fill="#0F4C81" fontSize="12.5" fontWeight="700">{title}</text>
        {turns.map((turn, idx) => {
          const isLeft = idx % 2 === 0;
          const y = bubbleY(idx);
          const hasBlank = /_{2,}|\?/.test(turn.text);
          const bx = isLeft ? 62 : 98;
          const bw = 280;
          const avatarX = isLeft ? 34 : 406;
          return (
            <g key={idx}>
              <circle cx={avatarX} cy={y + 20} r="16" fill={isLeft ? '#DBEAFE' : '#FEF3C7'} stroke={isLeft ? '#0F4C81' : '#D97706'} strokeWidth="1.6" />
              <text x={avatarX} y={y + 24} textAnchor="middle" fill={isLeft ? '#0F4C81' : '#92400E'} fontSize="10" fontWeight="800">
                {turn.speaker.slice(0, 3).toUpperCase()}
              </text>
              <rect
                x={bx}
                y={y}
                width={bw}
                height="42"
                rx="9"
                fill={hasBlank ? '#FEF3C7' : '#FFFFFF'}
                stroke={hasBlank ? '#D97706' : isLeft ? '#0F4C81' : '#64748B'}
                strokeWidth={hasBlank ? 1.8 : 1.3}
              />
              <text x={bx + 10} y={y + 13} fill={isLeft ? '#0F4C81' : '#475569'} fontSize="9.5" fontWeight="700">
                {turn.speaker}
              </text>
              <WrappedText
                x={bx + 10}
                y={y + 27}
                maxWidth={bw - 20}
                fontSize={10.5}
                fill="#0F172A"
                fontWeight={hasBlank ? '700' : '500'}
                anchor="start"
                text={turn.text}
              />
            </g>
          );
        })}
      </svg>
    );
  }
  if (data.mode === 'tense_timeline') {
    const zone = str(data.zone, 'now'); // 'past' | 'routine' | 'now' | 'upto_now' | 'future'
    const cue = str(data.cue, '');
    const noteText = str(data.note, 'สังเกตคำบอกเวลาในโจทย์ก่อนเลือกรูปกริยา');
    const zoneColor =
      zone === 'past' ? '#B45309' : zone === 'future' ? '#0F4C81' : zone === 'upto_now' ? '#0F766E' : zone === 'routine' ? '#4338CA' : '#0284C7';
    const zoneBg =
      zone === 'past' ? '#FEF3C7' : zone === 'future' ? '#DBEAFE' : zone === 'upto_now' ? '#CCFBF1' : zone === 'routine' ? '#E0E7FF' : '#E0F2FE';
    const zoneLabel =
      zone === 'past'
        ? 'PAST (อดีต)'
        : zone === 'future'
          ? 'FUTURE (อนาคต)'
          : zone === 'upto_now'
            ? 'PAST → NOW'
            : zone === 'routine'
              ? 'REPEATED / ROUTINE'
              : 'RIGHT NOW (ขณะนี้)';
    return (
      <svg viewBox="0 0 440 162" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="162" fill="#F8FAFC" rx="8" />
        <text x="18" y="25" fill="#0F4C81" fontSize="12.5" fontWeight="700">{title}</text>
        <line x1="36" y1="86" x2="404" y2="86" stroke="#94A3B8" strokeWidth="3" />
        <polygon points="408,86 396,79 396,93" fill="#94A3B8" />
        {/* Tick marks */}
        <line x1="96" y1="78" x2="96" y2="94" stroke="#64748B" strokeWidth="2" />
        <line x1="220" y1="74" x2="220" y2="98" stroke="#0F172A" strokeWidth="2.5" />
        <line x1="344" y1="78" x2="344" y2="94" stroke="#64748B" strokeWidth="2" />
        <text x="96" y="114" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">PAST</text>
        <text x="220" y="114" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="800">NOW</text>
        <text x="344" y="114" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">FUTURE</text>
        {/* Active zone highlight (zero tense-name / verb leak) */}
        {zone === 'past' && (
          <g>
            <circle cx="96" cy="86" r="10" fill={zoneColor} stroke="#FFFFFF" strokeWidth="2" />
            <rect x="44" y="42" width="104" height="24" rx="12" fill={zoneBg} stroke={zoneColor} strokeWidth="1.5" />
            <text x="96" y="58" textAnchor="middle" fill={zoneColor} fontSize="10.5" fontWeight="800">{zoneLabel}</text>
          </g>
        )}
        {zone === 'now' && (
          <g>
            <circle cx="220" cy="86" r="11" fill={zoneColor} stroke="#FFFFFF" strokeWidth="2" />
            <rect x="150" y="42" width="140" height="24" rx="12" fill={zoneBg} stroke={zoneColor} strokeWidth="1.5" />
            <text x="220" y="58" textAnchor="middle" fill={zoneColor} fontSize="10.5" fontWeight="800">{zoneLabel}</text>
          </g>
        )}
        {zone === 'future' && (
          <g>
            <circle cx="344" cy="86" r="10" fill={zoneColor} stroke="#FFFFFF" strokeWidth="2" />
            <rect x="286" y="42" width="116" height="24" rx="12" fill={zoneBg} stroke={zoneColor} strokeWidth="1.5" />
            <text x="344" y="58" textAnchor="middle" fill={zoneColor} fontSize="10.5" fontWeight="800">{zoneLabel}</text>
          </g>
        )}
        {zone === 'upto_now' && (
          <g>
            <line x1="96" y1="86" x2="220" y2="86" stroke={zoneColor} strokeWidth="6" strokeLinecap="round" />
            <circle cx="96" cy="86" r="7" fill={zoneColor} />
            <circle cx="220" cy="86" r="8" fill={zoneColor} stroke="#FFFFFF" strokeWidth="2" />
            <rect x="106" y="42" width="114" height="24" rx="12" fill={zoneBg} stroke={zoneColor} strokeWidth="1.5" />
            <text x="163" y="58" textAnchor="middle" fill={zoneColor} fontSize="10.5" fontWeight="800">{zoneLabel}</text>
          </g>
        )}
        {zone === 'routine' && (
          <g>
            {[116, 150, 184, 220, 256, 290, 324].map((rx) => (
              <circle key={rx} cx={rx} cy="86" r="5" fill={zoneColor} />
            ))}
            <rect x="148" y="42" width="144" height="24" rx="12" fill={zoneBg} stroke={zoneColor} strokeWidth="1.5" />
            <text x="220" y="58" textAnchor="middle" fill={zoneColor} fontSize="10.5" fontWeight="800">{zoneLabel}</text>
          </g>
        )}
        {cue && (
          <g>
            <rect x="120" y="124" width="200" height="24" rx="6" fill="#FFFFFF" stroke={zoneColor} strokeWidth="1.3" strokeDasharray="4,2" />
            <text x="220" y="140" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="700">
              Time cue: “{cue}”
            </text>
          </g>
        )}
        {!cue && (
          <text x="220" y="142" textAnchor="middle" fill="#475569" fontSize="11">{noteText}</text>
        )}
      </svg>
    );
  }
  if (data.mode === 'error_id_segments' && Array.isArray(data.segments)) {
    const segments = (data.segments as Array<{ label: string; text: string }>).slice(0, 4);
    return (
      <svg viewBox="0 0 440 166" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="166" fill="#F8FAFC" rx="8" />
        <text x="18" y="24" fill="#0F4C81" fontSize="12.5" fontWeight="700">{title}</text>
        {segments.map((seg, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const x = 18 + col * 206;
          const y = 38 + row * 54;
          return (
            <g key={seg.label}>
              <rect x={x} y={y} width="198" height="46" rx="8" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.4" />
              <rect x={x + 8} y={y + 8} width="26" height="20" rx="5" fill="#DBEAFE" />
              <text x={x + 21} y={y + 22} textAnchor="middle" fill="#0F4C81" fontSize="10.5" fontWeight="800">
                {seg.label}
              </text>
              <WrappedText
                x={x + 40}
                y={y + 20}
                maxWidth={150}
                fontSize={10}
                fill="#0F172A"
                fontWeight="500"
                anchor="start"
                text={seg.text}
              />
            </g>
          );
        })}
        <text x="220" y="154" textAnchor="middle" fill="#475569" fontSize="10.5">
          เลือกส่วนที่มีข้อผิดพลาดทางไวยากรณ์ (A / B / C / D)
        </text>
      </svg>
    );
  }
  if (data.mode === 'there_be_frame') {
    const nounPhrase = str(data.nounPhrase, '');
    const countLabel = str(data.countLabel, '');
    const placePhrase = str(data.placePhrase, '');
    const isPlural = data.plural === true;
    const itemCount = isPlural ? 6 : 1;
    return (
      <svg viewBox="0 0 440 176" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="176" fill="#F8FAFC" rx="8" />
        <text x="18" y="25" fill="#0F4C81" fontSize="12.5" fontWeight="700">{title}</text>
        {/* Blank slot */}
        <rect x="18" y="52" width="86" height="52" rx="9" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
        <text x="61" y="83" textAnchor="middle" fill="#92400E" fontSize="16" fontWeight="800">____</text>
        <text x="61" y="120" textAnchor="middle" fill="#475569" fontSize="10">ช่องว่าง</text>
        <polygon points="112,78 126,71 126,85" fill="#64748B" />
        {/* First noun after the blank, with countable items */}
        <rect x="132" y="40" width="188" height="86" rx="9" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.8" />
        <text x="226" y="58" textAnchor="middle" fill="#0F4C81" fontSize="10" fontWeight="700">
          คำนามตัวแรกหลังช่องว่าง
        </text>
        {Array.from({ length: itemCount }).map((_, i) => {
          const ix = isPlural ? 158 + (i % 3) * 52 : 204;
          const iy = isPlural ? 68 + Math.floor(i / 3) * 24 : 68;
          return (
            <g key={i}>
              <rect x={ix} y={iy} width="34" height="7" rx="2" fill="#B45309" />
              <rect x={ix + 3} y={iy + 7} width="4" height="10" fill="#92400E" />
              <rect x={ix + 27} y={iy + 7} width="4" height="10" fill="#92400E" />
            </g>
          );
        })}
        <text x="226" y="140" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="800">
          {nounPhrase}
        </text>
        <rect x="166" y="148" width="120" height="20" rx="10" fill={isPlural ? '#DBEAFE' : '#FEF3C7'} stroke={isPlural ? '#0F4C81' : '#D97706'} strokeWidth="1.3" />
        <text x="226" y="162" textAnchor="middle" fill={isPlural ? '#0F4C81' : '#92400E'} fontSize="10" fontWeight="800">
          {countLabel}
        </text>
        {/* Place phrase */}
        {placePhrase && (
          <g>
            <polygon points="328,78 342,71 342,85" fill="#64748B" />
            <rect x="348" y="52" width="76" height="52" rx="9" fill="#ECFDF5" stroke="#0F766E" strokeWidth="1.5" />
            <text x="386" y="70" textAnchor="middle" fill="#0F766E" fontSize="10" fontWeight="700">สถานที่</text>
            <WrappedText x={386} y={86} maxWidth={68} fontSize={10.5} fill="#0F172A" fontWeight="700" text={placePhrase} />
          </g>
        )}
      </svg>
    );
  }
  if (data.mode === 'comparison_bars') {
    const subjectLabel = str(data.subjectLabel, '');
    const scopeLabel = str(data.scopeLabel, '');
    const scopeKind = str(data.scopeKind, 'check');
    // Generic descending bars: no bar carries a name, so the picture shows
    // the comparison scope without naming which form fits the blank.
    const bars = [
      { x: 52, h: 74, fill: '#0F4C81' },
      { x: 128, h: 58, fill: '#2E86AB' },
      { x: 204, h: 44, fill: '#7FB3D5' },
      { x: 280, h: 32, fill: '#B9D6EA' },
    ];
    return (
      <svg viewBox="0 0 440 188" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="188" fill="#F8FAFC" rx="8" />
        <text x="18" y="25" fill="#0F4C81" fontSize="12.5" fontWeight="700">{title}</text>
        {subjectLabel && (
          <text x="18" y="44" fill="#334155" fontSize="11" fontWeight="600">
            {subjectLabel} · ____
          </text>
        )}
        {/* Rank marker above the tallest generic bar */}
        <circle cx="74" cy="56" r="11" fill="#F59E0B" />
        <text x="74" y="60" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800">1</text>
        {bars.map((b, i) => (
          <g key={i}>
            <rect x={b.x} y={148 - b.h} width="44" height={b.h} rx="5" fill={b.fill} />
            <text x={b.x + 22} y="163" textAnchor="middle" fill="#475569" fontSize="10">
              {scopeKind === 'pair' && i > 1 ? '' : `กลุ่ม ${i + 1}`}
            </text>
          </g>
        ))}
        <line x1="36" y1="148" x2="348" y2="148" stroke="#94A3B8" strokeWidth="1.6" />
        {/* Scope card */}
        <rect x="352" y="58" width="76" height="90" rx="9" fill="#FFFBEB" stroke="#D97706" strokeWidth="1.5" />
        <text x="390" y="78" textAnchor="middle" fill="#92400E" fontSize="10" fontWeight="700">ขอบเขต</text>
        <WrappedText x={390} y={96} maxWidth={68} fontSize={11} fill="#0F172A" fontWeight="800" text={scopeLabel} />
        <text x="220" y="181" textAnchor="middle" fill="#475569" fontSize="10.5">
          เบาะแส than = เทียบสองสิ่ง · เทียบทั้งกลุ่ม = อันดับสุดของกลุ่ม
        </text>
      </svg>
    );
  }
  if (data.mode === 'vocab_context') {
    const word = str(data.word, '');
    const sentence = str(data.sentence, '');
    return (
      <svg viewBox="0 0 440 132" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="132" fill="#F8FAFC" rx="8" />
        <text x="18" y="24" fill="#0F4C81" fontSize="12.5" fontWeight="700">{title}</text>
        <rect x="18" y="34" width="176" height="26" rx="13" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.4" />
        <text x="106" y="51" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">
          Target: “{word}”
        </text>
        <rect x="18" y="68" width="404" height="50" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.3" />
        <WrappedText
          x={28}
          y={88}
          maxWidth={384}
          fontSize={11}
          fill="#0F172A"
          fontWeight="500"
          anchor="start"
          text={sentence}
        />
      </svg>
    );
  }
  const lines = Array.isArray(data.lines) ? (data.lines as string[]) : [];
  const footer = str(data.footer, '');
  return (
    <div className="rounded-lg border border-slate-300 bg-white p-4">
      <div className="border-b border-slate-200 pb-2 text-center font-display text-sm font-bold tracking-wide text-[#0F4C81]">
        {title}
      </div>
      <div className="mt-2.5 space-y-1 break-words text-xs leading-relaxed text-slate-800 [overflow-wrap:anywhere] sm:text-sm">
        {lines.map((line, i) => (
          <div key={i}>
            {line.split(/(_{2,})/g).map((part, j) =>
              /^_{2,}$/.test(part) ? (
                <span key={j} className="mx-1 inline-block min-w-16 rounded-md border-2 border-dashed border-amber-500 bg-amber-50 px-2 text-center font-bold text-amber-700">?</span>
              ) : (
                <span key={j}>{part}</span>
              )
            )}
          </div>
        ))}
      </div>
      {footer && (
        <div className="mt-2.5 border-t border-slate-100 pt-2 text-xs font-medium text-slate-500">
          {footer}
        </div>
      )}
    </div>
  );
}

function renderThaiReadingCard(data: Record<string, unknown>): React.ReactNode {
  if (data.meterKind === 'klon8' || data.meterKind === 'kapyani11') {
    return renderConceptDiagramSvg({ ...data, variant: 'thai_poem_meter' });
  }
  const title = str(data.title, 'บทอ่าน / ผังฉันทลักษณ์');
  const passage = str(data.passage, '');
  const subnote = str(data.note, '');
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
      <div className="text-xs font-semibold text-amber-900">{title}</div>
      <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{passage}</p>
      {subnote && <div className="mt-2 text-xs text-slate-600">{subnote}</div>}
    </div>
  );
}

function renderAptitudePatternSvg(data: Record<string, unknown>): React.ReactNode {
  const variant = str(data.variant, 'number_matrix');
  const title = str(data.title, 'แผนภาพความถนัดและเหตุผล');

  if (variant === 'number_matrix') {
    const rows = Array.isArray(data.rows) ? (data.rows as string[][]) : [];
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">{title}</text>
        {rows.slice(0, 3).map((row, r) =>
          row.slice(0, 3).map((cell, c) => {
            const x = 105 + c * 70;
            const y = 38 + r * 48;
            const isUnknown = cell === '?';
            return (
              <g key={`${r}-${c}`}>
                <rect x={x} y={y} width="64" height="42" rx="6"
                  fill={isUnknown ? '#EDE9FE' : '#FFFFFF'}
                  stroke={isUnknown ? '#7C3AED' : '#94A3B8'}
                  strokeWidth={isUnknown ? 2.4 : 1.5} />
                <text x={x + 32} y={y + 27} textAnchor="middle"
                  fill={isUnknown ? '#6D28D9' : '#0F172A'} fontSize="16" fontWeight="700">{cell}</text>
              </g>
            );
          })
        )}
      </svg>
    );
  }

  if (variant === 'rotation_sequence') {
    const angles = Array.isArray(data.angles) ? (data.angles as number[]) : [0, 90, 180];
    return (
      <svg viewBox="0 0 420 175" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="175" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">{title}</text>
        {[0, 1, 2, 3].map((idx) => {
          const cx = 62 + idx * 98;
          const cy = 96;
          const isQ = idx === 3;
          const deg = angles[idx] ?? 0;
          return (
            <g key={idx}>
              <rect x={cx - 38} y={cy - 38} width="76" height="76" rx="10"
                fill={isQ ? '#EDE9FE' : '#FFFFFF'} stroke={isQ ? '#7C3AED' : '#CBD5E1'} strokeWidth={isQ ? 2.2 : 1.5} />
              {isQ ? (
                <text x={cx} y={cy + 8} textAnchor="middle" fill="#6D28D9" fontSize="24" fontWeight="700">?</text>
              ) : (
                <g transform={`rotate(${deg} ${cx} ${cy})`}>
                  <circle cx={cx} cy={cy} r="24" fill="#F5F3FF" stroke="#C4B5FD" strokeWidth="1.2" />
                  <line x1={cx} y1={cy + 16} x2={cx} y2={cy - 14} stroke="#5B21B6" strokeWidth="3.2" strokeLinecap="round" />
                  <polygon points={`${cx},${cy - 22} ${cx - 7},${cy - 10} ${cx + 7},${cy - 10}`} fill="#7C3AED" />
                </g>
              )}
              <text x={cx} y={156} textAnchor="middle" fill="#475569" fontSize="11" fontWeight="600">ภาพที่ {idx + 1}</text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (variant === 'dot_growth') {
    const counts = Array.isArray(data.counts) ? (data.counts as number[]) : [1, 3, 6, 10];
    const askStep = num(data.askStep, 6);
    return (
      <svg viewBox="0 0 420 180" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="180" fill="#F8FAFC" rx="8" />
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">{title}</text>
        {counts.slice(0, 4).map((cnt, idx) => {
          const x = 22 + idx * 78;
          const drawDots = Math.min(cnt, 16);
          const cols = Math.ceil(Math.sqrt(drawDots));
          return (
            <g key={idx}>
              <rect x={x} y="40" width="68" height="86" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
              {Array.from({ length: drawDots }).map((_, di) => {
                const r = Math.floor(di / cols);
                const c = di % cols;
                const dx = x + 34 + (c - (cols - 1) / 2) * 12;
                const dy = 60 + r * 12;
                return <circle key={di} cx={dx} cy={dy} r="3.6" fill="#7C3AED" />;
              })}
              <text x={x + 34} y="146" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="700">{cnt}</text>
              <text x={x + 34} y="162" textAnchor="middle" fill="#64748B" fontSize="10.5">รูปที่ {idx + 1}</text>
            </g>
          );
        })}
        <g>
          <rect x="336" y="40" width="68" height="86" rx="8" fill="#EDE9FE" stroke="#7C3AED" strokeWidth="2" />
          <text x="370" y="92" textAnchor="middle" fill="#6D28D9" fontSize="22" fontWeight="700">?</text>
          <text x="370" y="146" textAnchor="middle" fill="#6D28D9" fontSize="11.5" fontWeight="700">รูปที่ {askStep}</text>
        </g>
      </svg>
    );
  }

  if (variant === 'cube_net') {
    const faces = Array.isArray(data.faces) ? (data.faces as string[]) : ['1', '2', '3', '4', '5', '6'];
    const highlight = str(data.highlight, faces[0]);
    const coords: Array<[number, number]> = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [1, 3]];
    return (
      <svg viewBox="0 0 420 225" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="225" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">{title}</text>
        {coords.map(([cx, cy], idx) => {
          const x = 144 + cx * 44;
          const y = 34 + cy * 44;
          const f = faces[idx] ?? '';
          const isHl = f === highlight;
          return (
            <g key={idx}>
              <rect x={x} y={y} width="44" height="44"
                fill={isHl ? '#EDE9FE' : '#FFFFFF'} stroke={isHl ? '#7C3AED' : '#334155'} strokeWidth={isHl ? 2.5 : 1.6} />
              <text x={x + 22} y={y + 28} textAnchor="middle"
                fill={isHl ? '#6D28D9' : '#0F172A'} fontSize="16" fontWeight="700">{f}</text>
            </g>
          );
        })}
      </svg>
    );
  }

  const markedRow = num(data.markedRow, 0);
  const markedCol = num(data.markedCol, 0);
  const opLabel = str(data.opLabel, '');
  return (
    <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="205" fill="#F8FAFC" rx="8" />
      <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">{title}</text>
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => {
          const x = 144 + c * 44;
          const y = 40 + r * 44;
          const marked = r === markedRow && c === markedCol;
          return (
            <rect key={`${r}-${c}`} x={x} y={y} width="44" height="44"
              fill={marked ? '#7C3AED' : '#FFFFFF'} stroke="#475569" strokeWidth="1.5" />
          );
        })
      )}
      {opLabel && (
        <text x="210" y="192" textAnchor="middle" fill="#5B21B6" fontSize="11.5" fontWeight="600">การแปลง: {opLabel}</text>
      )}
    </svg>
  );
}

/* ---- Astronomy scene: Sun / Earth / Moon in real positions ---- */
function SunBall({ x, y, r = 28, labelInside = false }: { x: number; y: number; r?: number; labelInside?: boolean }): React.ReactNode {
  return (
    <g>
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (Math.PI / 6) * i;
        return <line key={i} x1={x + Math.cos(a) * (r + 4)} y1={y + Math.sin(a) * (r + 4)}
          x2={x + Math.cos(a) * (r + 12)} y2={y + Math.sin(a) * (r + 12)} stroke="#EAB308" strokeWidth="2.8" strokeLinecap="round" />;
      })}
      <circle cx={x} cy={y} r={r} fill="#FDE047" stroke="#D97706" strokeWidth="2.2" />
      <text x={x} y={labelInside ? y + 4 : y + r + 24} textAnchor="middle" fill="#92400E" fontSize={labelInside ? 9.5 : 11} fontWeight="800">ดวงอาทิตย์</text>
    </g>
  );
}
function EarthBall({ x, y, r = 22, darkSide = false, labelBelow = true }: { x: number; y: number; r?: number; darkSide?: boolean; labelBelow?: boolean }): React.ReactNode {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#38BDF8" stroke="#075985" strokeWidth="2" />
      <ellipse cx={x - r * 0.35} cy={y - r * 0.3} rx={r * 0.42} ry={r * 0.3} fill="#22C55E" />
      <ellipse cx={x + r * 0.3} cy={y + r * 0.35} rx={r * 0.36} ry={r * 0.26} fill="#16A34A" />
      {darkSide && <path d={`M ${x} ${y - r} A ${r} ${r} 0 0 1 ${x} ${y + r} Z`} fill="#1E293B" opacity="0.82" />}
      {labelBelow && <text x={x} y={y + r + 16} textAnchor="middle" fill="#075985" fontSize="11" fontWeight="800">โลก</text>}
    </g>
  );
}
function MoonBall({ x, y, r = 12, litFromLeft = true, showLabel = true }: { x: number; y: number; r?: number; litFromLeft?: boolean; showLabel?: boolean }): React.ReactNode {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#334155" stroke="#475569" strokeWidth="1.6" />
      <path d={litFromLeft
        ? `M ${x} ${y - r} A ${r} ${r} 0 0 0 ${x} ${y + r} Z`
        : `M ${x} ${y - r} A ${r} ${r} 0 0 1 ${x} ${y + r} Z`}
        fill="#E2E8F0" />
      {showLabel && <text x={x} y={y + r + 15} textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="800">ดวงจันทร์</text>}
    </g>
  );
}
function renderAstronomyScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ตำแหน่งดวงอาทิตย์–โลก–ดวงจันทร์');
  const note = str(data.note, '');
  const mode = str(data.mode, 'solar_system');
  const contentBottom = mode === 'seasons' ? 232 : mode === 'moon_phase' ? 222 : mode === 'solar_system' ? 222 : 210;
  const H = contentBottom + noteBlockH(note);
  const body = (() => {
    if (mode === 'eclipse_solar' || mode === 'eclipse_lunar') {
      const solar = mode === 'eclipse_solar';
      return (
        <g>
          <line x1="40" y1="116" x2="404" y2="116" stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="5 4" />
          <polygon points={solar ? '92,88 92,144 352,128 352,104' : '92,88 92,144 384,126 384,106'}
            fill="#FDE68A" opacity="0.45" />
          <SunBall x={66} y={116} r={26} />
          {solar ? <MoonBall x={218} y={116} r={14} /> : <EarthBall x={218} y={116} r={23} darkSide />}
          {solar ? <EarthBall x={356} y={116} r={23} darkSide={false} /> : <MoonBall x={362} y={116} r={13} />}
          <line x1="104" y1="68" x2="202" y2="68" stroke="#64748B" strokeWidth="1.6" />
          <text x="153" y="60" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">ระยะ = ?</text>
          <line x1="240" y1="68" x2="340" y2="68" stroke="#64748B" strokeWidth="1.6" />
          <text x="290" y="60" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">ระยะ = ?</text>
        </g>
      );
    }
    if (mode === 'moon_phase') {
      const cx = 248; const cy = 118; const orbit = 66;
      const spots: Array<[number, number, boolean]> = [
        [cx - orbit, cy, true],
        [cx, cy - orbit, false],
        [cx + orbit, cy, true],
        [cx, cy + orbit, true],
      ];
      return (
        <g>
          <SunBall x={56} y={118} r={22} />
          {[90, 104, 118, 132, 146].map((yy) => (
            <line key={yy} x1="92" y1={yy} x2="140" y2={yy} stroke="#EAB308" strokeWidth="2.4" />
          ))}
          <circle cx={cx} cy={cy} r={orbit} fill="none" stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="5 4" />
          <EarthBall x={cx} y={cy} r={20} darkSide />
          {spots.map(([mx, my, show], i) => <MoonBall key={i} x={mx} y={my} r={10} showLabel={show && i === 3} />)}
          <path d={`M ${cx + 46} ${cy - 46} A ${orbit} ${orbit} 0 0 1 ${cx + 62} ${cy - 22}`} fill="none" stroke="#0284C7" strokeWidth="2.4" />
          <polygon points={`${cx + 56},${cy - 32} ${cx + 70},${cy - 18} ${cx + 52},${cy - 14}`} fill="#0284C7" />
        </g>
      );
    }
    if (mode === 'seasons') {
      const cx = 220; const cy = 122;
      const spots: Array<[number, number]> = [[cx - 148, cy], [cx, cy - 60], [cx + 148, cy], [cx, cy + 60]];
      return (
        <g>
          <ellipse cx={cx} cy={cy} rx="148" ry="60" fill="none" stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="5 4" />
          <SunBall x={cx} y={cy} r={24} labelInside />
          {spots.map(([ex, ey], i) => (
            <g key={i}>
              <line x1={ex + 9} y1={ey - 25} x2={ex - 9} y2={ey + 25} stroke="#DC2626" strokeWidth="2" />
              <EarthBall x={ex} y={ey} r={14} labelBelow={i !== 1} />
            </g>
          ))}
          <text x={cx} y={228} textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">แกนเอียงชี้ทิศเดิมทุกตำแหน่ง</text>
        </g>
      );
    }
    if (mode === 'day_night') {
      return (
        <g>
          <SunBall x={68} y={116} r={26} />
          {[80, 98, 116, 134, 152].map((yy) => (
            <line key={yy} x1="110" y1={yy} x2="174" y2={yy} stroke="#EAB308" strokeWidth="2.6" />
          ))}
          <EarthBall x={264} y={116} r={42} darkSide labelBelow={false} />
          <line x1="264" y1="54" x2="264" y2="176" stroke="#DC2626" strokeWidth="2" strokeDasharray="4 3" />
          <path d="M 218 66 A 54 54 0 0 1 310 66" fill="none" stroke="#0284C7" strokeWidth="2.4" />
          <polygon points="302,56 318,68 300,76" fill="#0284C7" />
          <text x="264" y="46" textAnchor="middle" fill="#0284C7" fontSize="11.5" fontWeight="800">โลกหมุนรอบตัวเอง</text>
          <text x="218" y="196" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="700">ด้านรับแสง</text>
          <text x="318" y="196" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">ด้านไม่รับแสง</text>
        </g>
      );
    }
    if (mode === 'satellite') {
      return (
        <g>
          <circle cx="220" cy="118" r="72" fill="none" stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="5 4" />
          <EarthBall x={220} y={118} r={32} />
          <g transform="translate(292 118)">
            <rect x="-9" y="-7" width="18" height="14" rx="3" fill="#E2E8F0" stroke="#334155" strokeWidth="1.8" />
            <rect x="-30" y="-4" width="18" height="8" fill="#38BDF8" stroke="#075985" />
            <rect x="12" y="-4" width="18" height="8" fill="#38BDF8" stroke="#075985" />
          </g>
          <text x="292" y="148" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="800">ดาวเทียม</text>
          <path d="M 266 62 A 72 72 0 0 1 288 86" fill="none" stroke="#0284C7" strokeWidth="2.4" />
          <polygon points="280,76 294,90 276,94" fill="#0284C7" />
        </g>
      );
    }
    if (mode === 'horizon_angle') {
      return (
        <g>
          <line x1="40" y1="172" x2="404" y2="172" stroke="#334155" strokeWidth="2.4" />
          <text x="392" y="190" textAnchor="end" fill="#475569" fontSize="11" fontWeight="700">เส้นขอบฟ้า</text>
          <circle cx="110" cy="138" r="11" fill="#FDE68A" stroke="#92400E" strokeWidth="1.8" />
          <line x1="110" y1="149" x2="110" y2="172" stroke="#92400E" strokeWidth="3" />
          <text x="110" y="192" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="800">ผู้สังเกต</text>
          <line x1="110" y1="138" x2="338" y2="62" stroke="#0284C7" strokeWidth="2.2" strokeDasharray="6 4" />
          <polygon points="338,46 344,62 338,78 332,62" fill="#FACC15" stroke="#D97706" />
          <polygon points="322,62 338,56 354,62 338,68" fill="#FDE047" stroke="#D97706" />
          <text x="338" y="40" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="800">ดาวที่สังเกต</text>
          <path d="M 176 172 A 66 66 0 0 0 164 144" fill="none" stroke="#DC2626" strokeWidth="2.4" />
          <text x="188" y="160" fill="#DC2626" fontSize="12" fontWeight="800">มุมเงย = ?</text>
        </g>
      );
    }
    return (
      <g>
        {[46, 76, 106, 136].map((rx, i) => (
          <ellipse key={rx} cx="220" cy="118" rx={rx + 32} ry={30 + i * 16} fill="none" stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="5 4" />
        ))}
        <SunBall x={220} y={118} r={22} />
        {[[298, 118], [220, 56], [114, 118], [220, 180]].map(([px, py], i) => (
          <circle key={i} cx={px} cy={py} r="8.5" fill="#7DD3FC" stroke="#075985" strokeWidth="1.8" />
        ))}
        <text x="220" y="212" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">ดาวเคราะห์โคจรรอบดวงอาทิตย์</text>
      </g>
    );
  })();
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#0B1220" rx="8" />
      <rect width="440" height={H} fill="#F8FAFC" rx="8" opacity="0.96" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {body}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

/* ---- CONCEPT DIAGRAM ROUTER ---- */

function renderConceptDiagramSvg(data: Record<string, unknown>): React.ReactNode {
  const variant = str(data.variant, 'compare');
  if (variant === 'motion') return renderMotionScene(data);
  if (variant === 'length_scene') return renderLengthScene(data);
  if (variant === 'percent_scene') return renderPercentScene(data);
  if (variant === 'astronomy') return renderAstronomyScene(data);
  if (variant === 'photosynthesis' || variant === 'food_chain' || variant === 'water_cycle') {
    return renderNatureScene(data, variant);
  }
  if (variant === 'light_optics') return renderLightOpticsScene(data);
  if (variant === 'sound_wave') return renderSoundWaveScene(data);
  if (variant === 'plant_parts') return renderPlantPartsScene(data);
  if (variant === 'life_cycle') return renderLifeCycleScene(data);
  if (variant === 'static_electric') return renderStaticElectricScene(data);
  if (variant === 'energy_scene') return renderEnergyScene(data);
  if (variant === 'timeline_clock') return renderTimelineClockScene(data);
  if (variant === 'unit_ruler') return renderUnitRulerScene(data);
  if (variant === 'arithmetic_scene') return renderArithmeticScene(data);

  const title = str(data.title, 'แผนภาพช่วยคิด');
  const note = str(data.note, '');

  if (variant === 'compare') {
    const columns = Array.isArray(data.columns)
      ? (data.columns as Array<{ heading: string; lines: string[] }>)
      : [];
    const cols = columns.slice(0, 3);
    const colW = cols.length > 0 ? Math.floor(404 / cols.length) : 404;
    const innerW = colW - 26;
    const headLines = cols.map((c) => wrapLabel(c.heading, innerW, 11.5).length);
    const bodyLines = cols.map((c) => (c.lines || []).reduce((a, l) => a + wrapLabel(l, innerW, 10.5).length, 0));
    const maxHead = Math.max(...headLines, 1);
    const boxH = 34 + maxHead * 16 + Math.max(...bodyLines, 1) * 15 + 16;
    const contentBottom = 42 + boxH + 6;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
        {cols.map((col, i) => {
          const x = 18 + i * colW;
          let ly = 42 + 24 + maxHead * 16 + 8;
          return (
            <g key={i}>
              <rect x={x} y="42" width={colW - 10} height={boxH} rx="8" fill={i % 2 === 0 ? '#E0F2FE' : '#DCFCE7'} stroke={i % 2 === 0 ? '#0284C7' : '#059669'} strokeWidth="1.8" />
              <WrappedText x={x + (colW - 10) / 2} y={62} maxWidth={innerW} fontSize={11.5} lineHeight={15.5} fill="#0F172A" fontWeight="800" text={col.heading} />
              {(col.lines || []).map((line, li) => {
                const y = ly; ly += wrapLabel(line, innerW, 10.5).length * 15;
                return <WrappedText key={li} x={x + (colW - 10) / 2} y={y} maxWidth={innerW} fontSize={10.5} lineHeight={14.5} fill="#334155" text={line} />;
              })}
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'scale') {
    const contentBottom = 136;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <defs>
          <linearGradient id="conceptScale" x1="0" x2="1">
            <stop offset="0%" stopColor="#FCA5A5" />
            <stop offset="50%" stopColor="#A7F3D0" />
            <stop offset="100%" stopColor="#93C5FD" />
          </linearGradient>
        </defs>
        <rect x="40" y="60" width="360" height="30" rx="6" fill="url(#conceptScale)" stroke="#475569" strokeWidth="1.6" />
        <line x1="220" y1="52" x2="220" y2="98" stroke="#0F172A" strokeWidth="2" />
        <text x="48" y="118" fill="#991B1B" fontSize="12" fontWeight="700">{str(data.leftLabel, 'ซ้าย')}</text>
        <text x="220" y="118" textAnchor="middle" fill="#065F46" fontSize="12" fontWeight="700">{str(data.midLabel, 'กลาง')}</text>
        <text x="392" y="118" textAnchor="end" fill="#1E40AF" fontSize="12" fontWeight="700">{str(data.rightLabel, 'ขวา')}</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'force') {
    const contentBottom = 160;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <line x1="30" y1="146" x2="410" y2="146" stroke="#64748B" strokeWidth="2.4" />
        <rect x="176" y="88" width="88" height="58" rx="6" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.2" />
        <WrappedText x={220} y={118} maxWidth={78} fontSize={11.5} fill="#0F172A" fontWeight="700" text={str(data.objectLabel, 'วัตถุ')} />
        <line x1="174" y1="110" x2="84" y2="110" stroke="#DC2626" strokeWidth="3" />
        <polygon points="72,110 88,102 88,118" fill="#DC2626" />
        <WrappedText x={120} y={96} maxWidth={100} fontSize={11.5} fill="#DC2626" fontWeight="700" text={str(data.leftLabel, 'แรงซ้าย')} />
        <line x1="266" y1="110" x2="356" y2="110" stroke="#059669" strokeWidth="3" />
        <polygon points="368,110 352,102 352,118" fill="#059669" />
        <WrappedText x={320} y={96} maxWidth={100} fontSize={11.5} fill="#059669" fontWeight="700" text={str(data.rightLabel, 'แรงขวา')} />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'particles') {
    const boxes = [
      { label: 'ของแข็ง', count: 12, spread: 8 },
      { label: 'ของเหลว', count: 10, spread: 13 },
      { label: 'แก๊ส', count: 7, spread: 20 },
    ];
    const contentBottom = 166;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {boxes.map((box, bi) => {
          const x = 24 + bi * 140;
          return (
            <g key={bi}>
              <rect x={x} y="42" width="124" height="96" rx="8" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.8" />
              {Array.from({ length: box.count }).map((_, i) => {
                const col = i % 4;
                const row = Math.floor(i / 4);
                const cx = x + 24 + col * box.spread * 1.35 + (row % 2) * 5;
                const cy = 62 + row * box.spread * 1.25;
                return <circle key={i} cx={Math.min(cx, x + 112)} cy={Math.min(cy, 128)} r="5" fill="#0284C7" />;
              })}
              <text x={x + 62} y="158" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="700">{box.label}</text>
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'sequence') {
    const items = Array.isArray(data.items) ? (data.items as string[]).slice(0, 5) : [];
    const cells = [...items, '?'];
    const cellW = Math.floor(404 / Math.max(1, cells.length));
    const contentBottom = 114;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {cells.map((cell, i) => {
          const x = 18 + i * cellW;
          const isQ = cell === '?';
          const boxW = cellW - 12;
          return (
            <g key={i}>
              <rect x={x} y="48" width={boxW} height="54" rx="8"
                fill={isQ ? '#FEF3C7' : '#E0F2FE'} stroke={isQ ? '#D97706' : '#0284C7'}
                strokeWidth="1.8" strokeDasharray={isQ ? '5,3' : undefined} />
              <WrappedText x={x + boxW / 2} y={80} maxWidth={boxW - 8} fontSize={cell.length > 5 ? 11 : 13.5} fill="#0F172A" fontWeight="700" text={cell} />
              {i < cells.length - 1 && <text x={x + cellW - 6} y="80" textAnchor="middle" fill="#64748B" fontSize="14" fontWeight="700">›</text>}
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'angle_scene') {
    const rawDeg = Number(data.angleDeg ?? 120);
    const deg = Number.isFinite(rawDeg) ? Math.max(15, Math.min(340, rawDeg)) : 120;
    const angleLabel = str(data.angleLabel, `${deg}°`);
    const questionLabel = str(data.questionLabel, 'ชนิดของมุม = ?');
    const clockHour = typeof data.clockHour === 'number' ? data.clockHour : null;
    const contentBottom = 186;
    const H = contentBottom + noteBlockH(note);

    if (clockHour !== null) {
      const cx = 148;
      const cy = 110;
      const r = 62;
      const hrRad = (((clockHour % 12) * 30 - 90) * Math.PI) / 180;
      const hx = cx + Math.cos(hrRad) * 36;
      const hy = cy + Math.sin(hrRad) * 36;
      const minX = cx;
      const minY = cy - 48;
      const arcR = 24;
      const a1x = cx;
      const a1y = cy - arcR;
      const a2x = cx + Math.cos(hrRad) * arcR;
      const a2y = cy + Math.sin(hrRad) * arcR;
      const largeArc = deg > 180 ? 1 : 0;
      return (
        <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
          <rect width="440" height={H} fill="#F8FAFC" rx="8" />
          <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
          <circle cx={cx} cy={cy} r={r} fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2.5" />
          {[12, 3, 6, 9].map((n, idx) => {
            const rad = ((idx * 90 - 90) * Math.PI) / 180;
            return (
              <text key={n} x={cx + Math.cos(rad) * 48} y={cy + Math.sin(rad) * 48 + 4} textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="700">
                {n}
              </text>
            );
          })}
          <path d={`M ${a1x} ${a1y} A ${arcR} ${arcR} 0 ${largeArc} 1 ${a2x} ${a2y}`} fill="none" stroke="#D97706" strokeWidth="2.4" strokeDasharray="4,2" />
          <line x1={cx} y1={cy} x2={minX} y2={minY} stroke="#0284C7" strokeWidth="3" strokeLinecap="round" />
          <line x1={cx} y1={cy} x2={hx} y2={hy} stroke="#0F4C81" strokeWidth="4" strokeLinecap="round" />
          <circle cx={cx} cy={cy} r="4.5" fill="#0F172A" />
          <rect x="242" y="68" width="174" height="82" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
          <text x="329" y="96" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="700">เวลา {clockHour}:00 น.</text>
          <WrappedText x={329} y={124} maxWidth={154} fontSize={14} fill="#0F172A" fontWeight="800" text={questionLabel} />
          {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
        </svg>
      );
    }

    const vx = 180;
    const vy = 152;
    const rayLen = 104;
    const rad = (-deg * Math.PI) / 180;
    const rx = vx + Math.cos(rad) * rayLen;
    const ry = vy + Math.sin(rad) * rayLen;
    const arcR = 40;
    const ax = vx + Math.cos(rad) * arcR;
    const ay = vy + Math.sin(rad) * arcR;
    const largeArc = deg > 180 ? 1 : 0;
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* 90-degree dashed reference line */}
        <line x1={vx} y1={vy} x2={vx} y2={vy - 96} stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="4,4" />
        <rect x={vx} y={vy - 14} width="14" height="14" fill="none" stroke="#94A3B8" strokeWidth="1.2" />
        <text x={vx + 6} y={vy - 99} fill="#64748B" fontSize="10.5" fontWeight="600">เส้นอ้างอิง 90°</text>
        {/* Base horizontal ray + second ray */}
        <line x1={vx} y1={vy} x2={vx + rayLen} y2={vy} stroke="#0F4C81" strokeWidth="3" strokeLinecap="round" />
        <line x1={vx} y1={vy} x2={rx} y2={ry} stroke="#0284C7" strokeWidth="3" strokeLinecap="round" />
        <path d={`M ${vx + arcR} ${vy} A ${arcR} ${arcR} 0 ${largeArc} 0 ${ax} ${ay}`} fill="none" stroke="#D97706" strokeWidth="2.5" />
        <circle cx={vx} cy={vy} r="4.5" fill="#0F172A" />
        <text x={vx + 48} y={vy - 24} fill="#B45309" fontSize="13" fontWeight="800">{angleLabel}</text>
        <rect x="294" y="66" width="126" height="58" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <WrappedText x={357} y={98} maxWidth={112} fontSize={12} fill="#0F172A" fontWeight="700" text={questionLabel} />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'compass_scene') {
    const maskAllExceptN = str(data.maskDirection, 'none') === 'all_except_N';
    const cx = 148;
    const cy = 114;
    const contentBottom = 186;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <circle cx={cx} cy={cy} r="58" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2" />
        <line x1={cx} y1={cy - 44} x2={cx} y2={cy + 44} stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="3,3" />
        <line x1={cx - 44} y1={cy} x2={cx + 44} y2={cy} stroke="#94A3B8" strokeWidth="1.6" strokeDasharray="3,3" />
        {/* North arrow */}
        <polygon points={`${cx},${cy - 44} ${cx - 8},${cy - 22} ${cx + 8},${cy - 22}`} fill="#DC2626" />
        <polygon points={`${cx},${cy + 44} ${cx - 6},${cy + 24} ${cx + 6},${cy + 24}`} fill="#CBD5E1" />
        <text x={cx} y={cy - 64} textAnchor="middle" fill="#DC2626" fontSize="12.5" fontWeight="800">เหนือ (N)</text>
        <text x={cx + 76} y={cy + 4} textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="700">{maskAllExceptN ? '?' : 'ออก (E)'}</text>
        <text x={cx} y={cy + 74} textAnchor="middle" fill="#475569" fontSize="12" fontWeight="700">{maskAllExceptN ? '?' : 'ใต้ (S)'}</text>
        <text x={cx - 76} y={cy + 4} textAnchor="middle" fill="#475569" fontSize="12" fontWeight="700">{maskAllExceptN ? '?' : 'ตก (W)'}</text>
        <rect x="256" y="68" width="164" height="86" rx="10" fill="#EFF6FF" stroke="#0284C7" strokeWidth="1.6" />
        <text x="338" y="96" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="700">จุดอ้างอิงบนแผนที่</text>
        <WrappedText x={338} y={120} maxWidth={146} fontSize={11.5} fill="#334155" text="ทิศเหนือ (N) ชี้ขึ้นด้านบน ทิศที่โจทย์ถาม = ?" />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'map_scale_scene') {
    const scaleRatio = str(data.scaleRatio, '1 : 50,000');
    const mapDistance = str(data.mapDistance, 'ระยะบนแผนที่');
    const askLabel = str(data.askLabel, 'ระยะทางจริง = ?');
    const contentBottom = 166;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <rect x="26" y="46" width="388" height="44" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.5" />
        <text x="220" y="73" textAnchor="middle" fill="#0F4C81" fontSize="14" fontWeight="800">มาตราส่วน {scaleRatio}</text>
        {/* Alternating cartographic scale bar */}
        <rect x="46" y="108" width="60" height="14" fill="#0F172A" stroke="#0F172A" />
        <rect x="106" y="108" width="60" height="14" fill="#FFFFFF" stroke="#0F172A" />
        <rect x="166" y="108" width="60" height="14" fill="#0F172A" stroke="#0F172A" />
        <text x="46" y="138" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">0</text>
        <text x="106" y="138" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">1 ซม.</text>
        <text x="166" y="138" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">2 ซม.</text>
        <text x="226" y="138" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">3 ซม.</text>
        <rect x="256" y="102" width="158" height="48" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <WrappedText x={335} y={120} maxWidth={144} fontSize={11} fill="#92400E" fontWeight="700" text={mapDistance} />
        <text x="335" y="139" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="800">{askLabel}</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'contour_scene') {
    const contentBottom = 178;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Left: tightly spaced contours */}
        <rect x="22" y="42" width="188" height="126" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
        <ellipse cx="116" cy="96" rx="58" ry="38" fill="none" stroke="#B45309" strokeWidth="1.6" />
        <ellipse cx="116" cy="96" rx="48" ry="31" fill="none" stroke="#B45309" strokeWidth="1.6" />
        <ellipse cx="116" cy="96" rx="38" ry="24" fill="none" stroke="#B45309" strokeWidth="1.6" />
        <ellipse cx="116" cy="96" rx="26" ry="16" fill="none" stroke="#B45309" strokeWidth="1.6" />
        <text x="116" y="100" textAnchor="middle" fill="#92400E" fontSize="10.5" fontWeight="700">400 ม.</text>
        <text x="116" y="156" textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="700">เส้นชิดกันมาก → ความชัน = ?</text>
        {/* Right: widely spaced contours */}
        <rect x="230" y="42" width="188" height="126" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
        <ellipse cx="324" cy="96" rx="68" ry="42" fill="none" stroke="#0284C7" strokeWidth="1.6" />
        <ellipse cx="324" cy="96" rx="42" ry="26" fill="none" stroke="#0284C7" strokeWidth="1.6" />
        <ellipse cx="324" cy="96" rx="18" ry="11" fill="none" stroke="#0284C7" strokeWidth="1.6" />
        <text x="324" y="156" textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="700">เส้นห่างกันมาก → ความชัน = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'globe_grid_scene') {
    // Real globe: orange parallels run horizontally around the Earth,
    // purple meridians curve from the north pole to the south pole.
    // Both families are labelled and drawn with equal weight so the learner
    // compares the direction described in the question instead of being
    // handed the answer by a highlighted axis.
    const cx = 142;
    const cy = 122;
    const r = 66;
    const contentBottom = 206;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <defs>
          <clipPath id="globeGridClip">
            <circle cx={cx} cy={cy} r={r} />
          </clipPath>
        </defs>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Axis through both poles */}
        <line x1={cx} y1={cy - r - 12} x2={cx} y2={cy + r + 12} stroke="#64748B" strokeWidth="1.6" strokeDasharray="5,4" />
        {/* Ocean + simple continents */}
        <circle cx={cx} cy={cy} r={r} fill="#BAE6FD" />
        <g clipPath="url(#globeGridClip)">
          <path d="M92 84 q22-18 44-8 q16 8 6 22 q-12 16-34 12 q-24-4-16-26Z" fill="#86EFAC" stroke="#16A34A" strokeWidth="1.4" />
          <path d="M104 126 q20-6 30 10 q8 18-6 34 q-16 14-28-4 q-10-24 4-40Z" fill="#86EFAC" stroke="#16A34A" strokeWidth="1.4" />
          <path d="M158 70 q30-14 48 4 q14 16-4 30 q-24 16-44 2 q-16-18 0-36Z" fill="#BBF7D0" stroke="#16A34A" strokeWidth="1.4" />
          <path d="M168 122 q22-4 30 14 q6 20-12 30 q-20 8-28-12 q-6-22 10-32Z" fill="#BBF7D0" stroke="#16A34A" strokeWidth="1.4" />
          {/* Meridians: pole to pole (purple) */}
          <ellipse cx={cx} cy={cy} rx="22" ry={r} fill="none" stroke="#7C3AED" strokeWidth="1.8" />
          <ellipse cx={cx} cy={cy} rx="44" ry={r} fill="none" stroke="#7C3AED" strokeWidth="1.8" />
          <line x1={cx} y1={cy - r} x2={cx} y2={cy + r} stroke="#7C3AED" strokeWidth="2.4" />
          {/* Parallels: horizontal around the Earth (orange) */}
          <ellipse cx={cx} cy={cy - 44} rx="49" ry="8" fill="none" stroke="#EA580C" strokeWidth="1.8" />
          <ellipse cx={cx} cy={cy - 22} rx="62" ry="10" fill="none" stroke="#EA580C" strokeWidth="1.8" />
          <ellipse cx={cx} cy={cy + 22} rx="62" ry="10" fill="none" stroke="#EA580C" strokeWidth="1.8" />
          <ellipse cx={cx} cy={cy + 44} rx="49" ry="8" fill="none" stroke="#EA580C" strokeWidth="1.8" />
          {/* Equator: thickest parallel through the middle */}
          <ellipse cx={cx} cy={cy} rx={r} ry="11" fill="none" stroke="#C2410C" strokeWidth="3" />
        </g>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx={cx} cy={cy - r} r="4" fill="#0F4C81" />
        <circle cx={cx} cy={cy + r} r="4" fill="#0F4C81" />
        <text x={cx} y={cy - r - 16} textAnchor="middle" fill="#0F4C81" fontSize="11.5" fontWeight="800">ขั้วโลกเหนือ</text>
        <text x={cx} y={cy + r + 24} textAnchor="middle" fill="#0F4C81" fontSize="11.5" fontWeight="800">ขั้วโลกใต้</text>
        {/* Equator label with leader line, clear of the globe */}
        <line x1={cx + r - 4} y1={cy} x2="232" y2={cy} stroke="#C2410C" strokeWidth="1.6" />
        <text x="236" y={cy + 4} fill="#9A3412" fontSize="11.5" fontWeight="800">เส้นศูนย์สูตร</text>
        {/* Legend: both line families, equal weight */}
        <rect x="236" y="44" width="188" height="52" rx="10" fill="#FFF7ED" stroke="#EA580C" strokeWidth="1.6" />
        <line x1="250" y1="62" x2="286" y2="62" stroke="#EA580C" strokeWidth="3" />
        <text x="294" y="66" fill="#9A3412" fontSize="12.5" fontWeight="800">ละติจูด</text>
        <text x="250" y="86" fill="#7C2D12" fontSize="11" fontWeight="600">เส้นแนวนอน วนรอบโลก</text>
        <rect x="236" y="140" width="188" height="52" rx="10" fill="#F5F3FF" stroke="#7C3AED" strokeWidth="1.6" />
        <path d="M268 146 q-14 20 0 40" fill="none" stroke="#7C3AED" strokeWidth="3" />
        <text x="294" y="162" fill="#5B21B6" fontSize="12.5" fontWeight="800">ลองจิจูด</text>
        <text x="250" y="182" fill="#4C1D95" fontSize="11" fontWeight="600">เส้นโค้ง ขั้วเหนือ–ขั้วใต้</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'econ_curve_scene') {
    const priceUp = str(data.priceDirection, 'up') === 'up';
    const isSupply = str(data.mode, 'demand') === 'supply';
    const contentBottom = 180;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Price-Quantity Axes */}
        <line x1="66" y1="48" x2="66" y2="156" stroke="#0F172A" strokeWidth="2.2" />
        <line x1="66" y1="156" x2="226" y2="156" stroke="#0F172A" strokeWidth="2.2" />
        <text x="58" y="54" textAnchor="end" fill="#0F4C81" fontSize="11.5" fontWeight="700">ราคา (P)</text>
        <text x="226" y="172" textAnchor="end" fill="#0F4C81" fontSize="11.5" fontWeight="700">ปริมาณ (Q)</text>
        {/* Neutral dashed indicator */}
        <circle cx="146" cy="102" r="5" fill="#0284C7" />
        <line x1="66" y1="102" x2="146" y2="102" stroke="#94A3B8" strokeDasharray="3,3" />
        <line x1="146" y1="102" x2="146" y2="156" stroke="#94A3B8" strokeDasharray="3,3" />
        {/* Price arrow */}
        <line x1="46" y1={priceUp ? 132 : 76} x2="46" y2={priceUp ? 76 : 132} stroke="#DC2626" strokeWidth="2.8" />
        <polygon points={priceUp ? '46,66 40,80 52,80' : '46,142 40,128 52,128'} fill="#DC2626" />
        <rect x="248" y="58" width="172" height="96" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <text x="334" y="84" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="700">
          {priceUp ? 'ราคาสินค้าสูงขึ้น (P ↑)' : 'ราคาสินค้าลดลง (P ↓)'}
        </text>
        <WrappedText
          x={334}
          y={114}
          maxWidth={154}
          fontSize={12}
          fill="#0F172A"
          fontWeight="800"
          text={isSupply ? 'ปริมาณเสนอขาย = ?' : 'ปริมาณความต้องการซื้อ = ?'}
        />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'matchstick_scene') {
    const shapeKind = str(data.shapeKind, 'square') === 'triangle' ? 'triangle' : 'square';
    const targetStep = str(data.targetStep, 'รูปที่ N');
    const counts = Array.isArray(data.counts) && (data.counts as number[]).length >= 3
      ? (data.counts as number[]).slice(0, 3)
      : shapeKind === 'triangle'
        ? [3, 5, 7]
        : [4, 7, 10];
    const contentBottom = 176;
    const H = contentBottom + noteBlockH(note);
    const drawCluster = (ox: number, oy: number, n: number) => {
      if (shapeKind === 'triangle') {
        const s = 24;
        const h = 21;
        const els: React.ReactNode[] = [];
        for (let i = 0; i < n; i++) {
          const x1 = ox + i * s;
          const x2 = x1 + s;
          const xm = x1 + s / 2;
          els.push(
            <g key={i}>
              <line x1={x1} y1={oy + h} x2={x2} y2={oy + h} stroke="#B45309" strokeWidth="2.8" strokeLinecap="round" />
              <line x1={x1} y1={oy + h} x2={xm} y2={oy} stroke="#B45309" strokeWidth="2.8" strokeLinecap="round" />
              <line x1={xm} y1={oy} x2={x2} y2={oy + h} stroke="#B45309" strokeWidth="2.8" strokeLinecap="round" />
              <circle cx={xm} cy={oy} r="2.6" fill="#DC2626" />
              <circle cx={x1} cy={oy + h} r="2.6" fill="#DC2626" />
              <circle cx={x2} cy={oy + h} r="2.6" fill="#DC2626" />
            </g>
          );
        }
        return els;
      }
      const s = 22;
      const els: React.ReactNode[] = [];
      for (let i = 0; i < n; i++) {
        const x1 = ox + i * s;
        els.push(
          <g key={i}>
            <rect x={x1} y={oy} width={s} height={s} fill="#FEF3C7" fillOpacity="0.45" stroke="#B45309" strokeWidth="2.6" rx="1" />
            <circle cx={x1} cy={oy} r="2.4" fill="#DC2626" />
            <circle cx={x1 + s} cy={oy} r="2.4" fill="#DC2626" />
            <circle cx={x1} cy={oy + s} r="2.4" fill="#DC2626" />
            <circle cx={x1 + s} cy={oy + s} r="2.4" fill="#DC2626" />
          </g>
        );
      }
      return els;
    };
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Step 1 */}
        <rect x="16" y="44" width="84" height="118" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
        <text x="58" y="64" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">รูปที่ 1</text>
        {drawCluster(46, 86, 1)}
        <text x="58" y="146" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="700">{counts[0]} ก้าน</text>
        {/* Step 2 */}
        <rect x="108" y="44" width="96" height="118" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
        <text x="156" y="64" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">รูปที่ 2</text>
        {drawCluster(132, 86, 2)}
        <text x="156" y="146" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="700">{counts[1]} ก้าน</text>
        {/* Step 3 */}
        <rect x="212" y="44" width="112" height="118" rx="8" fill="#FFFFFF" stroke="#CBD5E1" />
        <text x="268" y="64" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">รูปที่ 3</text>
        {drawCluster(232, 86, 3)}
        <text x="268" y="146" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="700">{counts[2]} ก้าน</text>
        {/* Target N */}
        <rect x="334" y="44" width="90" height="118" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
        <WrappedText x={379} y={76} maxWidth={80} fontSize={11.5} fill="#92400E" fontWeight="700" text={targetStep} />
        <text x="379" y="122" textAnchor="middle" fill="#0F172A" fontSize="22" fontWeight="800">?</text>
        <text x="379" y="146" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="700">กี่ก้าน</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'grid_puzzle_scene') {
    const rows = Math.max(2, Math.min(4, Math.round(num(data.rows, 3))));
    const cols = Math.max(2, Math.min(4, Math.round(num(data.cols, 3))));
    const isMagic = Boolean(data.isMagicSquare);
    const cells = Array.isArray(data.cells) ? (data.cells as string[]) : [];
    const targetSum = str(data.targetSum, '');
    const questionBoxText = str(data.questionLabel, isMagic ? 'ค่าในช่อง ? = เท่าไร' : 'นับจำนวนรูปทั้งหมด = ?');
    const cellSize = rows >= 4 ? 30 : 38;
    const gridW = cols * cellSize;
    const gridH = rows * cellSize;
    const gx = 46;
    const gy = 54;
    const contentBottom = Math.max(178, gy + gridH + 22);
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {Array.from({ length: rows }).map((_, r) =>
          Array.from({ length: cols }).map((__, c) => {
            const idx = r * cols + c;
            const label = cells[idx] ?? (isMagic ? '?' : '');
            const isUnknown = label === '?';
            return (
              <g key={`${r}-${c}`}>
                <rect
                  x={gx + c * cellSize}
                  y={gy + r * cellSize}
                  width={cellSize}
                  height={cellSize}
                  fill={isUnknown ? '#FEF3C7' : '#FFFFFF'}
                  stroke="#0F4C81"
                  strokeWidth="1.8"
                />
                {label && (
                  <text
                    x={gx + c * cellSize + cellSize / 2}
                    y={gy + r * cellSize + cellSize / 2 + 5}
                    textAnchor="middle"
                    fill={isUnknown ? '#B45309' : '#0F172A'}
                    fontSize="14"
                    fontWeight="800"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })
        )}
        <text x={gx + gridW / 2} y={gy + gridH + 16} textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">
          ตารางขนาด {rows} × {cols} ช่อง
        </text>
        <rect x="218" y="60" width="202" height="96" rx="10" fill="#EFF6FF" stroke="#0284C7" strokeWidth="1.6" />
        {targetSum && (
          <text x="319" y="88" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="700">
            ผลรวมทุกแถว/หลัก = {targetSum}
          </text>
        )}
        <WrappedText
          x={319}
          y={targetSum ? 116 : 104}
          maxWidth={182}
          fontSize={13}
          fill="#0F172A"
          fontWeight="800"
          text={questionBoxText}
        />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'cube_net_scene') {
    const faces = Array.isArray(data.faces) && (data.faces as string[]).length >= 6
      ? (data.faces as string[]).slice(0, 6)
      : ['1', '2', '3', '4', '5', '6'];
    // Cross net: row of 4 (faces[0..3]), top over index 1 (faces[4]), bottom under index 1 (faces[5])
    const s = 34;
    const ox = 46;
    const oy = 84;
    const coords = [
      { x: ox, y: oy, lbl: faces[0] },
      { x: ox + s, y: oy, lbl: faces[1] },
      { x: ox + s * 2, y: oy, lbl: faces[2] },
      { x: ox + s * 3, y: oy, lbl: faces[3] },
      { x: ox + s, y: oy - s, lbl: faces[4] },
      { x: ox + s, y: oy + s, lbl: faces[5] },
    ];
    const contentBottom = 172;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {coords.map((fc, i) => (
          <g key={i}>
            <rect x={fc.x} y={fc.y} width={s} height={s} fill={i === 1 ? '#E0F2FE' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.8" />
            <text x={fc.x + s / 2} y={fc.y + s / 2 + 5} textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">
              {fc.lbl}
            </text>
          </g>
        ))}
        <rect x="220" y="58" width="200" height="92" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <text x="320" y="88" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="700">พับขึ้นเป็นลูกบาศก์ 6 หน้า</text>
        <text x="320" y="118" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">หน้าตรงข้ามกัน = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'triangle_count_scene') {
    const segments = Math.max(2, Math.min(6, Math.round(num(data.segments, 4))));
    const apexX = 140;
    const apexY = 52;
    const baseY = 152;
    const baseLeft = 44;
    const baseRight = 236;
    const step = (baseRight - baseLeft) / segments;
    const contentBottom = 178;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <polygon points={`${apexX},${apexY} ${baseLeft},${baseY} ${baseRight},${baseY}`} fill="#E0F2FE" fillOpacity="0.6" stroke="#0F4C81" strokeWidth="2.2" />
        {Array.from({ length: segments - 1 }).map((_, idx) => {
          const bx = baseLeft + (idx + 1) * step;
          return <line key={idx} x1={apexX} y1={apexY} x2={bx} y2={baseY} stroke="#0284C7" strokeWidth="1.8" />;
        })}
        {Array.from({ length: segments }).map((_, idx) => {
          const cx = baseLeft + (idx + 0.5) * step;
          return (
            <text key={idx} x={cx} y={baseY + 15} textAnchor="middle" fill="#475569" fontSize="10.5" fontWeight="700">
              {idx + 1}
            </text>
          );
        })}
        <rect x="256" y="64" width="164" height="84" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <text x="338" y="92" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="700">ฐานแบ่งเป็น {segments} ช่องย่อย</text>
        <text x="338" y="122" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">สามเหลี่ยมทั้งหมด = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'dice_scene') {
    const topFace = str(data.topFace, '?');
    const frontFace = str(data.frontFace, '?');
    const rightFace = str(data.rightFace, '?');
    const contentBottom = 178;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Isometric standard die */}
        <polygon points="122,56 174,80 122,104 70,80" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="70,80 122,104 122,158 70,134" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="174,80 122,104 122,158 174,134" fill="#BAE6FD" stroke="#0F4C81" strokeWidth="2" />
        <text x="122" y="85" textAnchor="middle" fill="#0F172A" fontSize="15" fontWeight="800">{topFace}</text>
        <text x="96" y="124" textAnchor="middle" fill="#0F4C81" fontSize="15" fontWeight="800">{frontFace}</text>
        <text x="148" y="124" textAnchor="middle" fill="#0F4C81" fontSize="15" fontWeight="800">{rightFace}</text>
        <text x="122" y="172" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">ด้านล่าง / ด้านที่ซ่อน = ?</text>
        <rect x="206" y="60" width="214" height="94" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <text x="313" y="88" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="700">ลูกเต๋ามาตรฐาน (แต้ม 1–6)</text>
        <text x="313" y="112" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="600">ผลรวม 2 ด้านตรงข้าม = 7</text>
        <text x="313" y="138" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">แต้มด้านที่โจทย์ถาม = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'budget_scene') {
    const totalLabel = str(data.totalLabel, 'รายรับรวมในโจทย์');
    const spentLabel = str(data.spentLabel, 'รายจ่ายที่ระบุ');
    const remainLabel = str(data.remainLabel, 'เงินออม / เหลือ = ?');
    const spentRatio = Math.max(0.25, Math.min(0.75, num(data.spentRatio, 0.6)));
    const barW = 376;
    const spentW = Math.round(barW * spentRatio);
    const remainW = barW - spentW;
    const contentBottom = 166;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Total top bracket */}
        <line x1="32" y1="62" x2="408" y2="62" stroke="#0F4C81" strokeWidth="1.8" />
        <line x1="32" y1="58" x2="32" y2="68" stroke="#0F4C81" strokeWidth="1.8" />
        <line x1="408" y1="58" x2="408" y2="68" stroke="#0F4C81" strokeWidth="1.8" />
        <text x="220" y="54" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="800">{totalLabel}</text>
        {/* Proportional stacked bar */}
        <rect x="32" y="74" width={spentW} height="48" rx="6" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.8" />
        <WrappedText x={32 + spentW / 2} y={102} maxWidth={Math.max(70, spentW - 12)} fontSize={11.5} fill="#0F4C81" fontWeight="700" text={spentLabel} />
        <rect x={32 + spentW} y="74" width={remainW} height="48" rx="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
        <WrappedText x={32 + spentW + remainW / 2} y={102} maxWidth={Math.max(70, remainW - 10)} fontSize={11.5} fill="#92400E" fontWeight="800" text={remainLabel} />
        <text x="220" y="148" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="600">
          รายรับรวม = รายจ่าย + เงินออม/คงเหลือ → คำนวณส่วนที่ถาม = ?
        </text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'venn_scene') {
    const setA = str(data.setA, 'กลุ่ม A');
    const setB = str(data.setB, 'กลุ่ม B');
    const totalLabel = str(data.totalLabel, 'ทั้งหมดในโจทย์');
    const centerLabel = str(data.centerLabel, '?');
    const contentBottom = 186;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <rect x="24" y="42" width="392" height="134" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
        <text x="404" y="60" textAnchor="end" fill="#475569" fontSize="11" fontWeight="700">{totalLabel}</text>
        <circle cx="172" cy="112" r="52" fill="#0284C7" fillOpacity="0.16" stroke="#0284C7" strokeWidth="2.2" />
        <circle cx="262" cy="112" r="52" fill="#D97706" fillOpacity="0.16" stroke="#D97706" strokeWidth="2.2" />
        <WrappedText x={144} y={108} maxWidth={74} fontSize={11.5} fill="#0F4C81" fontWeight="700" text={setA} />
        <WrappedText x={290} y={108} maxWidth={74} fontSize={11.5} fill="#92400E" fontWeight="700" text={setB} />
        <circle cx="217" cy="112" r="18" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="4,2" />
        <text x="217" y="117" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="800">{centerLabel}</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'order_line_scene') {
    const mode = str(data.mode, 'rank'); // 'rank' | 'queue'
    const count = Math.max(3, Math.min(5, Math.round(num(data.slots, 4))));
    const leftCue = str(data.leftCue, mode === 'queue' ? 'หัวแถว (คนที่ 1)' : 'อันดับ 1 (มากสุด)');
    const rightCue = str(data.rightCue, mode === 'queue' ? 'ท้ายแถว = ?' : `อันดับ ${count} (น้อยสุด)`);
    const contentBottom = 166;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <line x1="36" y1="106" x2="404" y2="106" stroke="#0F4C81" strokeWidth="2.4" />
        <polygon points="404,106 392,100 392,112" fill="#0F4C81" />
        {Array.from({ length: count }).map((_, idx) => {
          const cx = 66 + (idx * 308) / Math.max(1, count - 1);
          const isMid = mode === 'queue' && idx === Math.floor(count / 2);
          return (
            <g key={idx}>
              <circle
                cx={cx}
                cy="106"
                r="20"
                fill={isMid ? '#FEF3C7' : '#FFFFFF'}
                stroke={isMid ? '#D97706' : '#0284C7'}
                strokeWidth="2"
                strokeDasharray={isMid ? '4,2' : undefined}
              />
              <text x={cx} y="111" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">
                {mode === 'queue' ? (isMid ? '★' : '?') : `${idx + 1}`}
              </text>
              <text x={cx} y="74" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">
                {mode === 'queue' ? (isMid ? 'ตำแหน่งโจทย์' : '...') : 'ใคร?'}
              </text>
            </g>
          );
        })}
        <text x="36" y="148" textAnchor="start" fill="#0F4C81" fontSize="11.5" fontWeight="700">{leftCue}</text>
        <text x="404" y="148" textAnchor="end" fill="#B45309" fontSize="11.5" fontWeight="700">{rightCue}</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'calendar_cycle_scene') {
    const startDay = str(data.startDay, 'วันเริ่มต้น');
    const offsetLabel = str(data.offsetLabel, '+N วัน');
    const days = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
    const cx = 136;
    const cy = 112;
    const r = 52;
    const contentBottom = 186;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#CBD5E1" strokeWidth="2" strokeDasharray="4,3" />
        {days.map((d, i) => {
          const rad = ((i * (360 / 7) - 90) * Math.PI) / 180;
          const dx = cx + Math.cos(rad) * r;
          const dy = cy + Math.sin(rad) * r;
          return (
            <g key={d}>
              <circle cx={dx} cy={dy} r="14" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.6" />
              <text x={dx} y={dy + 4} textAnchor="middle" fill="#0F172A" fontSize="10.5" fontWeight="700">{d}</text>
            </g>
          );
        })}
        <text x={cx} y={cy + 4} textAnchor="middle" fill="#0F4C81" fontSize="11.5" fontWeight="800">รอบ 7 วัน</text>
        <rect x="228" y="60" width="192" height="102" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <text x="324" y="88" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="700">เริ่มต้น: {startDay}</text>
        <text x="324" y="114" textAnchor="middle" fill="#334155" fontSize="12" fontWeight="700">เลื่อน {offsetLabel} (หาร 7 หาเศษ)</text>
        <text x="324" y="142" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">วันปลายทาง = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'interval_posts_scene') {
    const totalLabel = str(data.totalLabel, 'ความยาวทั้งหมดตามโจทย์');
    const gapLabel = str(data.gapLabel, 'ช่วงละเท่า ๆ กัน');
    const posts = [48, 128, 208, 312, 392];
    const contentBottom = 160;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <line x1="36" y1="114" x2="404" y2="114" stroke="#475569" strokeWidth="3.2" strokeLinecap="round" />
        {posts.map((px, i) => (
          <g key={px}>
            <line x1={px} y1="114" x2={px} y2="70" stroke="#0F4C81" strokeWidth="4" strokeLinecap="round" />
            <circle cx={px} cy="66" r="5.5" fill={i === 0 || i === posts.length - 1 ? '#D97706' : '#0284C7'} />
          </g>
        ))}
        <text x="260" y="92" textAnchor="middle" fill="#64748B" fontSize="14" fontWeight="700">· · ·</text>
        <line x1="48" y1="126" x2="128" y2="126" stroke="#0284C7" strokeWidth="1.6" />
        <text x="88" y="140" textAnchor="middle" fill="#0369A1" fontSize="10.5" fontWeight="700">{gapLabel}</text>
        <line x1="48" y1="44" x2="392" y2="44" stroke="#B45309" strokeWidth="1.6" strokeDasharray="4,2" />
        <rect x="148" y="34" width="144" height="20" rx="5" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.1" />
        <text x="220" y="48" textAnchor="middle" fill="#92400E" fontSize="10.5" fontWeight="700">{totalLabel}</text>
        <text x="280" y="140" textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="800">จำนวนเสาทั้งหมด = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'grid_coord_scene') {
    const cols = ['A', 'B', 'C', 'D'];
    const rows = [1, 2, 3, 4];
    const startCol = str(data.startCol, 'A');
    const startRow = num(data.startRow, 1);
    const cell = 32;
    const gx = 104;
    const gy = 50;
    const contentBottom = 192;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {cols.map((c, ci) => (
          <text key={c} x={gx + ci * cell + cell / 2} y={gy - 6} textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="800">{c}</text>
        ))}
        {rows.map((r, ri) => (
          <g key={r}>
            <text x={gx - 14} y={gy + ri * cell + cell / 2 + 4} textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="800">{r}</text>
            {cols.map((c, ci) => {
              const isStart = c === startCol && r === startRow;
              return (
                <g key={c + r}>
                  <rect
                    x={gx + ci * cell}
                    y={gy + ri * cell}
                    width={cell}
                    height={cell}
                    fill={isStart ? '#DBEAFE' : '#FFFFFF'}
                    stroke="#94A3B8"
                    strokeWidth="1.2"
                  />
                  {isStart && (
                    <g>
                      <circle cx={gx + ci * cell + cell / 2} cy={gy + ri * cell + cell / 2} r="9" fill="#0F4C81" />
                      <text x={gx + ci * cell + cell / 2} y={gy + ri * cell + cell / 2 + 3.5} textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="800">S</text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        ))}
        <rect x="254" y="64" width="166" height="96" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
        <text x="337" y="88" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="700">จุดเริ่มต้น: {startCol}{startRow} (S)</text>
        <text x="337" y="114" textAnchor="middle" fill="#475569" fontSize="11">เดินตามคำสั่งในโจทย์</text>
        <text x="337" y="140" textAnchor="middle" fill="#B45309" fontSize="12.5" fontWeight="800">ตำแหน่งปลายทาง = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'pairing_network_scene') {
    const nLabel = str(data.nLabel, 'N คน');
    const nodes = Math.max(4, Math.min(6, Math.round(num(data.nodes, 5))));
    const cx = 132;
    const cy = 112;
    const r = 48;
    const pts = Array.from({ length: nodes }).map((_, i) => {
      const rad = ((i * (360 / nodes) - 90) * Math.PI) / 180;
      return { x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r };
    });
    const contentBottom = 184;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {pts.map((p1, i) =>
          pts.slice(i + 1).map((p2, j) => (
            <line key={`${i}-${j}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="3,2" />
          ))
        )}
        {pts.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="12" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="1.8" />
            <text x={p.x} y={p.y + 4} textAnchor="middle" fill="#0F4C81" fontSize="10.5" fontWeight="800">{i + 1}</text>
          </g>
        ))}
        <rect x="220" y="60" width="200" height="96" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,3" />
        <text x="320" y="88" textAnchor="middle" fill="#92400E" fontSize="12" fontWeight="700">ทั้งหมด {nLabel}</text>
        <text x="320" y="114" textAnchor="middle" fill="#334155" fontSize="11.5" fontWeight="600">ทุกคนจับคู่พบกันคนละ 1 ครั้ง</text>
        <text x="320" y="140" textAnchor="middle" fill="#0F172A" fontSize="13.5" fontWeight="800">จำนวนคู่ทั้งหมด = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'thai_era_timeline') {
    const maskEras = Boolean(data.maskEras);
    const focusLabel = str(data.focusLabel, 'เหตุการณ์ในโจทย์ = ?');
    const eras = maskEras
      ? ['ยุคที่ 1 (?)', 'ยุคที่ 2 (?)', 'ยุคที่ 3 (?)', 'ยุคที่ 4 (?)']
      : ['สุโขทัย', 'อยุธยา', 'ธนบุรี', 'รัตนโกสินทร์'];
    const contentBottom = 166;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <line x1="34" y1="88" x2="406" y2="88" stroke="#0F4C81" strokeWidth="2.4" />
        <polygon points="406,88 394,82 394,94" fill="#0F4C81" />
        {eras.map((era, i) => {
          const cx = 66 + i * 102;
          return (
            <g key={i}>
              <circle cx={cx} cy="88" r="10" fill={maskEras ? '#FEF3C7' : '#E0F2FE'} stroke={maskEras ? '#D97706' : '#0F4C81'} strokeWidth="2" />
              <text x={cx} y="92" textAnchor="middle" fill="#0F172A" fontSize="10" fontWeight="800">{i + 1}</text>
              <rect x={cx - 44} y="46" width="88" height="28" rx="6" fill="#FFFFFF" stroke="#CBD5E1" />
              <text x={cx} y="64" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">{era}</text>
            </g>
          );
        })}
        <rect x="34" y="114" width="372" height="38" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.5" strokeDasharray="5,3" />
        <WrappedText x={220} y={137} maxWidth={352} fontSize={12} fill="#0F172A" fontWeight="700" text={focusLabel} />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'gov_branches_scene') {
    const maskNames = Boolean(data.maskNames);
    const branches = maskNames
      ? [
          { name: 'ฝ่ายที่ 1 (?)', role: 'ออกกฎหมาย' },
          { name: 'ฝ่ายที่ 2 (?)', role: 'บริหารประเทศ' },
          { name: 'ฝ่ายที่ 3 (?)', role: 'ตัดสินคดีความ' },
        ]
      : [
          { name: 'นิติบัญญัติ', role: 'ออกกฎหมาย' },
          { name: 'บริหาร', role: 'บริหารประเทศ' },
          { name: 'ตุลาการ', role: 'ตัดสินคดีความ' },
        ];
    const contentBottom = 176;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <rect x="130" y="42" width="180" height="34" rx="8" fill="#0F4C81" />
        <text x="220" y="63" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">อำนาจอธิปไตย (3 ฝ่าย)</text>
        <line x1="220" y1="76" x2="78" y2="104" stroke="#94A3B8" strokeWidth="1.8" />
        <line x1="220" y1="76" x2="220" y2="104" stroke="#94A3B8" strokeWidth="1.8" />
        <line x1="220" y1="76" x2="362" y2="104" stroke="#94A3B8" strokeWidth="1.8" />
        {branches.map((b, i) => {
          const x = 18 + i * 140;
          return (
            <g key={i}>
              <rect x={x} y="104" width="124" height="60" rx="8" fill={maskNames ? '#FEF3C7' : '#FFFFFF'} stroke={maskNames ? '#D97706' : '#0284C7'} strokeWidth="1.6" />
              <text x={x + 62} y="128" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="800">{b.name}</text>
              <text x={x + 62} y="148" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="600">{b.role}</text>
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'dharma_pillars_scene') {
    const principle = str(data.principle, 'หลักธรรมสำคัญ');
    const count = Math.max(3, Math.min(8, Math.round(num(data.count, 4))));
    const cols = count <= 4 ? count : count <= 6 ? 3 : 4;
    const rows = Math.ceil(count / cols);
    const boxW = cols === 3 ? 118 : 88;
    const gap = 12;
    const totalW = cols * boxW + (cols - 1) * gap;
    const startX = (440 - totalW) / 2;
    const contentBottom = 74 + rows * 56;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <rect x="120" y="36" width="200" height="26" rx="13" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.4" />
        <text x="220" y="53" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">
          {principle} ({count} ประการ)
        </text>
        {Array.from({ length: count }).map((_, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const x = startX + c * (boxW + gap);
          const y = 74 + r * 54;
          return (
            <g key={i}>
              <rect x={x} y={y} width={boxW} height="44" rx="8" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.5" strokeDasharray="4,2" />
              <text x={x + boxW / 2} y={y + 18} textAnchor="middle" fill="#0F4C81" fontSize="10" fontWeight="700">ข้อที่ {i + 1}</text>
              <text x={x + boxW / 2} y={y + 35} textAnchor="middle" fill="#64748B" fontSize="13" fontWeight="800">?</text>
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'analogy_bridge_scene') {
    const a = str(data.a, '?');
    const b = str(data.b, '?');
    const c = str(data.c, '?');
    const contentBottom = 148;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Pair 1 */}
        <rect x="24" y="42" width="160" height="38" rx="10" fill="#EFF6FF" stroke="#0F4C81" strokeWidth="1.5" />
        <WrappedText x={104} y={66} maxWidth={144} fontSize={12} fill="#0F4C81" fontWeight="700" text={a} />
        <line x1="188" y1="61" x2="246" y2="61" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="246,56 256,61 246,66" fill="#0F4C81" />
        <rect x="256" y="42" width="160" height="38" rx="10" fill="#EFF6FF" stroke="#0F4C81" strokeWidth="1.5" />
        <WrappedText x={336} y={66} maxWidth={144} fontSize={12} fill="#0F4C81" fontWeight="700" text={b} />
        {/* Same Relation badge */}
        <text x="220" y="96" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">มีความสัมพันธ์แบบเดียวกัน</text>
        {/* Pair 2 */}
        <rect x="24" y="106" width="160" height="38" rx="10" fill="#F0FDF4" stroke="#059669" strokeWidth="1.5" />
        <WrappedText x={104} y={130} maxWidth={144} fontSize={12} fill="#065F46" fontWeight="700" text={c} />
        <line x1="188" y1="125" x2="246" y2="125" stroke="#059669" strokeWidth="2" strokeDasharray="4,3" />
        <polygon points="246,120 256,125 246,130" fill="#059669" />
        <rect x="256" y="106" width="160" height="38" rx="10" fill="#FFFBEB" stroke="#D97706" strokeWidth="1.8" strokeDasharray="5,3" />
        <text x="336" y="131" textAnchor="middle" fill="#B45309" fontSize="15" fontWeight="800">?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'structure_slots_scene') {
    const heading = str(data.heading, 'องค์ประกอบสำคัญ');
    const count = Math.max(2, Math.min(6, Math.round(num(data.count, 4))));
    const prefix = str(data.prefix, 'ข้อที่');
    const cols = count <= 4 ? count : 3;
    const rows = Math.ceil(count / cols);
    const boxW = cols === 4 ? 88 : cols === 3 ? 118 : 168;
    const gap = 12;
    const totalW = cols * boxW + (cols - 1) * gap;
    const startX = (440 - totalW) / 2;
    const contentBottom = 74 + rows * 56;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        <rect x="24" y="36" width="392" height="28" rx="14" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.4" />
        <WrappedText x={220} y={53} maxWidth={372} fontSize={11} fill="#0C4A6E" fontWeight="800" text={heading} />
        {Array.from({ length: count }).map((_, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const x = startX + c * (boxW + gap);
          const y = 74 + r * 54;
          return (
            <g key={i}>
              <rect x={x} y={y} width={boxW} height="44" rx="8" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.5" strokeDasharray="4,2" />
              <text x={x + boxW / 2} y={y + 15} textAnchor="middle" fill="#0F4C81" fontSize="10" fontWeight="700">{prefix} {i + 1}</text>
              {(() => {
                const cx = x + boxW / 2; const cy = y + 31;
                const kind = /กล่อง/.test(title + heading) ? 'box'
                  : /หอยทาก|ไต่ขึ้น/.test(title + heading) ? 'well'
                  : /เครือญาติ|ครอบครัว/.test(title + heading) ? 'people'
                  : /เวลา|เดินทาง/.test(title + heading) ? 'clock'
                  : /หัว|ขา/.test(title + heading) ? 'legs'
                  : /เวนน์|กลุ่มซ้อน/.test(title + heading) ? 'venn'
                  : /ตรรกะ|เหตุ/.test(title + heading) ? 'arrow' : 'shape';
                if (kind === 'box') return (<g><rect x={cx - 13} y={cy - 9} width="26" height="18" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.6" /><path d={`M ${cx - 13} ${cy - 9} L ${cx} ${cy - 16} L ${cx + 13} ${cy - 9}`} fill="none" stroke="#B45309" strokeWidth="1.6" /><text x={cx} y={cy + 4} textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="800">?</text></g>);
                if (kind === 'well') return (<g><path d={`M ${cx - 14} ${cy - 12} L ${cx - 10} ${cy + 10} L ${cx + 10} ${cy + 10} L ${cx + 14} ${cy - 12}`} fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" /><circle cx={cx} cy={cy - 2} r="6" fill="#FDE68A" stroke="#B45309" strokeWidth="1.4" /></g>);
                if (kind === 'people') return (<g><circle cx={cx} cy={cy - 8} r="5" fill="#DBEAFE" stroke="#0F4C81" strokeWidth="1.4" /><path d={`M ${cx} ${cy - 3} L ${cx} ${cy + 8} M ${cx - 8} ${cy + 2} L ${cx + 8} ${cy + 2}`} stroke="#0F4C81" strokeWidth="1.8" strokeLinecap="round" /></g>);
                if (kind === 'clock') return (<g><circle cx={cx} cy={cy} r="11" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.6" /><path d={`M ${cx} ${cy} L ${cx} ${cy - 7} M ${cx} ${cy} L ${cx + 6} ${cy + 3}`} stroke="#0F4C81" strokeWidth="1.8" strokeLinecap="round" /></g>);
                if (kind === 'legs') return (<g><ellipse cx={cx} cy={cy - 4} rx="13" ry="7" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.5" /><path d={`M ${cx - 8} ${cy + 2} L ${cx - 8} ${cy + 11} M ${cx + 8} ${cy + 2} L ${cx + 8} ${cy + 11}`} stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" /></g>);
                if (kind === 'venn') return (<g><circle cx={cx - 7} cy={cy} r="10" fill="#DBEAFE" fillOpacity="0.7" stroke="#0F4C81" strokeWidth="1.4" /><circle cx={cx + 7} cy={cy} r="10" fill="#FDE68A" fillOpacity="0.7" stroke="#B45309" strokeWidth="1.4" /></g>);
                if (kind === 'arrow') return (<g><line x1={cx - 14} y1={cy} x2={cx + 10} y2={cy} stroke="#0F4C81" strokeWidth="2" /><polygon points={`${cx + 16},${cy} ${cx + 8},${cy - 5} ${cx + 8},${cy + 5}`} fill="#0F4C81" /></g>);
                return (<g>{i % 3 === 0
                  ? <circle cx={cx} cy={cy} r="9" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.5" />
                  : i % 3 === 1
                    ? <rect x={cx - 9} y={cy - 9} width="18" height="18" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.5" />
                    : <polygon points={`${cx},${cy - 11} ${cx - 11},${cy + 9} ${cx + 11},${cy + 9}`} fill="#DCFCE7" stroke="#15803D" strokeWidth="1.5" />}
                  <text x={cx} y={cy + 4} textAnchor="middle" fill="#334155" fontSize="10" fontWeight="800">?</text></g>);
              })()}
            </g>
          );
        })}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'thai_region_map') {
    const maskRegions = Boolean(data.maskRegions);
    const contentBottom = 188;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Stylized schematic map of Thailand's 4 main geographic regions */}
        <rect x="44" y="42" width="100" height="36" rx="8" fill="#DCFCE7" stroke="#15803D" strokeWidth="1.6" />
        <text x="94" y="64" textAnchor="middle" fill="#14532D" fontSize="11" fontWeight="700">{maskRegions ? 'ภาคบน (?)' : 'ภาคเหนือ'}</text>
        <rect x="148" y="62" width="110" height="44" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" />
        <text x="203" y="88" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="700">{maskRegions ? 'ภาคขวา (?)' : 'ภาคอีสาน'}</text>
        <rect x="64" y="82" width="80" height="44" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" />
        <text x="104" y="108" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">{maskRegions ? 'ภาคกลาง (?)' : 'ภาคกลาง'}</text>
        <rect x="86" y="130" width="52" height="48" rx="8" fill="#CCFBF1" stroke="#0D9488" strokeWidth="1.6" />
        <text x="112" y="158" textAnchor="middle" fill="#115E59" fontSize="11" fontWeight="700">{maskRegions ? 'ล่าง (?)' : 'ภาคใต้'}</text>
        <text x="58" y="162" textAnchor="middle" fill="#0284C7" fontSize="9.5" fontWeight="700">อันดามัน</text>
        <text x="174" y="152" textAnchor="middle" fill="#0284C7" fontSize="9.5" fontWeight="700">อ่าวไทย</text>
        <rect x="274" y="54" width="148" height="106" rx="10" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.6" />
        <text x="348" y="84" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="700">ภูมิศาสตร์ประเทศไทย</text>
        <WrappedText x={348} y={114} maxWidth={132} fontSize={11.5} fill="#334155" text="พิจารณาตำแหน่งภูมิภาค ลุ่มน้ำ หรือชายฝั่งตามโจทย์ = ?" />
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'thai_poem_meter') {
    const isKlon = str(data.meterKind, 'klon8') === 'klon8';
    const maskCounts = Boolean(data.maskCounts);
    const contentBottom = 178;
    const H = contentBottom + noteBlockH(note);
    const drawLineSlots = (x0: number, y0: number, count: number, label: string) => (
      <g>
        <text x={x0} y={y0 - 8} fill="#64748B" fontSize="10" fontWeight="700">{label}</text>
        {Array.from({ length: count }).map((_, i) => (
          <circle
            key={i}
            cx={x0 + 8 + i * 19}
            cy={y0 + 4}
            r="6.5"
            fill={i === count - 1 ? '#FEF3C7' : '#FFFFFF'}
            stroke={i === count - 1 ? '#D97706' : '#0F4C81'}
            strokeWidth="1.6"
          />
        ))}
      </g>
    );
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {isKlon ? (
          <>
            {drawLineSlots(26, 62, 8, maskCounts ? 'วรรคสดับ (? คำ)' : 'วรรคสดับ (8 คำ)')}
            {drawLineSlots(232, 62, 8, maskCounts ? 'วรรครับ (? คำ)' : 'วรรครับ (8 คำ)')}
            {drawLineSlots(26, 126, 8, maskCounts ? 'วรรครอง (? คำ)' : 'วรรครอง (8 คำ)')}
            {drawLineSlots(232, 126, 8, maskCounts ? 'วรรคส่ง (? คำ)' : 'วรรคส่ง (8 คำ)')}
            <path d="M 167 74 Q 214 96 278 74" fill="none" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4,2" />
            <text x="218" y="102" textAnchor="middle" fill="#B45309" fontSize="10.5" fontWeight="800">สัมผัส = ?</text>
          </>
        ) : (
          <>
            {drawLineSlots(44, 62, 5, maskCounts ? 'วรรคหน้า (? คำ)' : 'วรรคหน้า (5 คำ)')}
            {drawLineSlots(206, 62, 6, maskCounts ? 'วรรคหลัง (? คำ)' : 'วรรคหลัง (6 คำ)')}
            {drawLineSlots(44, 126, 5, maskCounts ? 'วรรคหน้า (? คำ)' : 'วรรคหน้า (5 คำ)')}
            {drawLineSlots(206, 126, 6, maskCounts ? 'วรรคหลัง (? คำ)' : 'วรรคหลัง (6 คำ)')}
            <path d="M 128 74 Q 178 96 252 74" fill="none" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4,2" />
            <text x="190" y="102" textAnchor="middle" fill="#B45309" fontSize="10.5" fontWeight="800">สัมผัส = ?</text>
          </>
        )}
        <text x="220" y="162" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="600">
          แผนผังฉันทลักษณ์ (วงกลมแทนคำต่อวรรค · ตำแหน่งสัมผัส/เสียงวรรณยุกต์ = ?)
        </text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'function_machine_scene') {
    const pairs = Array.isArray(data.pairs)
      ? (data.pairs as Array<{ inp: string; out: string }>).slice(0, 3)
      : [
          { inp: 'x₁', out: 'y₁' },
          { inp: 'x₂', out: 'y₂' },
        ];
    const targetInput = str(data.targetInput, '?');
    const contentBottom = 184;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Machine central box */}
        <rect x="164" y="42" width="112" height="128" rx="12" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.2" />
        <text x="220" y="96" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="800">เครื่องแปลง</text>
        <text x="220" y="116" textAnchor="middle" fill="#B45309" fontSize="13" fontWeight="800">กฎ = ?</text>
        {pairs.map((p, idx) => {
          const y = 54 + idx * 30;
          return (
            <g key={idx}>
              <rect x="34" y={y} width="92" height="22" rx="6" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.3" />
              <text x="80" y={y + 15} textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="700">ใส่ {p.inp}</text>
              <line x1="126" y1={y + 11} x2="162" y2={y + 11} stroke="#0F4C81" strokeWidth="1.6" />
              <polygon points={`162,${y + 11} 155,${y + 7} 155,${y + 15}`} fill="#0F4C81" />
              <line x1="276" y1={y + 11} x2="312" y2={y + 11} stroke="#0F4C81" strokeWidth="1.6" />
              <polygon points={`312,${y + 11} 305,${y + 7} 305,${y + 15}`} fill="#0F4C81" />
              <rect x="314" y={y} width="92" height="22" rx="6" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.4" />
              <text x="360" y={y + 15} textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="800">ได้ {p.out}</text>
            </g>
          );
        })}
        {/* Target row */}
        <rect x="34" y="144" width="92" height="24" rx="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
        <text x="80" y="160" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">ใส่ {targetInput}</text>
        <line x1="126" y1="156" x2="162" y2="156" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4,2" />
        <line x1="276" y1="156" x2="312" y2="156" stroke="#D97706" strokeWidth="1.8" strokeDasharray="4,2" />
        <rect x="314" y="144" width="92" height="24" rx="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="4,2" />
        <text x="360" y="160" textAnchor="middle" fill="#B45309" fontSize="12" fontWeight="800">ได้ = ?</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'pigeonhole_bag_scene') {
    const groups = Array.isArray(data.groups)
      ? (data.groups as Array<{ label: string; count: number; color: string }>).slice(0, 4)
      : [
          { label: 'สีที่ 1', count: 5, color: '#EF4444' },
          { label: 'สีที่ 2', count: 4, color: '#2563EB' },
          { label: 'สีที่ 3', count: 3, color: '#10B981' },
        ];
    const contentBottom = 178;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Opaque bag silhouette */}
        <path d="M 86 58 L 154 58 L 146 72 C 176 82 184 128 174 156 C 166 168 74 168 66 156 C 56 128 64 82 94 72 Z" fill="#E2E8F0" stroke="#475569" strokeWidth="2" />
        <line x1="88" y1="72" x2="152" y2="72" stroke="#92400E" strokeWidth="2.5" />
        <text x="120" y="102" textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="700">ถุงทึบแสง</text>
        <text x="120" y="118" textAnchor="middle" fill="#64748B" fontSize="9.5">(หยิบโดยไม่มอง)</text>
        {groups.map((g, gi) => (
          <g key={gi}>
            <circle cx={96 + gi * 22} cy={140} r="7" fill={g.color} stroke="#FFFFFF" strokeWidth="1.2" />
            <rect x="206" y={52 + gi * 29} width="206" height="23" rx="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.2" />
            <circle cx="222" cy={63.5 + gi * 29} r="6" fill={g.color} />
            <text x="236" y={67.5 + gi * 29} fill="#0F172A" fontSize="11" fontWeight="700">{g.label}: {g.count} ลูก</text>
          </g>
        ))}
        <rect x="206" y="144" width="206" height="24" rx="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6" />
        <text x="309" y="160" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">หยิบอย่างน้อยที่สุด = ? ลูก</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'asean_map_scene') {
    const maskNames = Boolean(data.maskNames);
    const contentBottom = 184;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F0F9FF" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {/* Mainland Southeast Asia */}
        <path d="M 60 48 L 192 48 L 208 86 L 178 118 L 154 114 L 136 164 L 112 162 L 106 112 L 62 94 Z" fill="#DCFCE7" stroke="#15803D" strokeWidth="1.8" />
        <text x="128" y="84" textAnchor="middle" fill="#166534" fontSize="11" fontWeight="800">ภาคพื้นทวีป</text>
        <text x="128" y="100" textAnchor="middle" fill="#15803D" fontSize="9.5" fontWeight="600">{maskNames ? '(มีพื้นที่ตอนในไม่ติดทะเล = ?)' : 'ไทย · ลาว · กัมพูชา · เวียดนาม · เมียนมา'}</text>
        {/* Maritime Archipelago */}
        <g fill="#FEF3C7" stroke="#D97706" strokeWidth="1.6">
          <ellipse cx="288" cy="78" rx="22" ry="11" />
          <ellipse cx="332" cy="96" rx="18" ry="9" />
          <ellipse cx="268" cy="136" rx="34" ry="12" />
          <ellipse cx="348" cy="144" rx="44" ry="13" />
          <ellipse cx="394" cy="106" rx="16" ry="9" />
        </g>
        <text x="328" y="60" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="800">ภาคพื้นสมุทร / หมู่เกาะ</text>
        <text x="328" y="172" textAnchor="middle" fill="#B45309" fontSize="9.5" fontWeight="700">{maskNames ? 'ประเทศหมู่เกาะ / เกาะ = ?' : 'อินโดนีเซีย · ฟิลิปปินส์ · สิงคโปร์ · บรูไน'}</text>
        <text x="64" y="152" fill="#0369A1" fontSize="9.5" fontWeight="600">มหาสมุทรอินเดีย</text>
        <text x="236" y="114" fill="#0369A1" fontSize="9.5" fontWeight="600">ทะเลจีนใต้</text>
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'economics_factors_scene') {
    const mode = str(data.mode, 'factors');
    const maskLabels = Boolean(data.maskLabels);
    const contentBottom = 182;
    const H = contentBottom + noteBlockH(note);
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="600" anchor="start" text={title} />
        {mode === 'sufficiency' ? (
          <>
            <circle cx="148" cy="86" r="36" fill="#DBEAFE" fillOpacity="0.65" stroke="#0F4C81" strokeWidth="2" />
            <circle cx="220" cy="86" r="36" fill="#FEF3C7" fillOpacity="0.65" stroke="#D97706" strokeWidth="2" />
            <circle cx="292" cy="86" r="36" fill="#DCFCE7" fillOpacity="0.65" stroke="#15803D" strokeWidth="2" />
            <text x="148" y="90" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="800">{maskLabels ? 'ห่วง 1 = ?' : 'พอประมาณ'}</text>
            <text x="220" y="90" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="800">{maskLabels ? 'ห่วง 2 = ?' : 'มีเหตุผล'}</text>
            <text x="292" y="90" textAnchor="middle" fill="#166534" fontSize="11" fontWeight="800">{maskLabels ? 'ห่วง 3 = ?' : 'มีภูมิคุ้มกัน'}</text>
            <rect x="86" y="136" width="124" height="32" rx="7" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.5" />
            <rect x="230" y="136" width="124" height="32" rx="7" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.5" />
            <text x="148" y="156" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">{maskLabels ? 'เงื่อนไขที่ 1 = ?' : 'เงื่อนไขความรู้'}</text>
            <text x="292" y="156" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">{maskLabels ? 'เงื่อนไขที่ 2 = ?' : 'เงื่อนไขคุณธรรม'}</text>
          </>
        ) : mode === 'goods_services' ? (
          <>
            <rect x="30" y="48" width="176" height="118" rx="10" fill="#EFF6FF" stroke="#0F4C81" strokeWidth="1.8" />
            <text x="118" y="72" textAnchor="middle" fill="#0F4C81" fontSize="12.5" fontWeight="800">สินค้า (Goods)</text>
            <text x="118" y="98" textAnchor="middle" fill="#334155" fontSize="11">มีรูปร่าง จับต้องได้</text>
            <text x="118" y="118" textAnchor="middle" fill="#64748B" fontSize="10.5">เก็บไว้ใช้ภายหลังได้</text>
            <text x="118" y="148" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">จำแนกตามโจทย์ = ?</text>

            <rect x="234" y="48" width="176" height="118" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
            <text x="322" y="72" textAnchor="middle" fill="#92400E" fontSize="12.5" fontWeight="800">บริการ (Services)</text>
            <text x="322" y="98" textAnchor="middle" fill="#334155" fontSize="11">ไม่มีรูปร่าง จับต้องไม่ได้</text>
            <text x="322" y="118" textAnchor="middle" fill="#64748B" fontSize="10.5">อำนวยความสะดวก/ประโยชน์</text>
            <text x="322" y="148" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="700">จำแนกตามโจทย์ = ?</text>
          </>
        ) : (
          <>
            {[
              { x: 26, y: 48, lbl: maskLabels ? 'ปัจจัยที่ 1 = ?' : 'ที่ดิน (ทรัพยากร)' },
              { x: 26, y: 112, lbl: maskLabels ? 'ปัจจัยที่ 2 = ?' : 'แรงงาน' },
              { x: 288, y: 48, lbl: maskLabels ? 'ปัจจัยที่ 3 = ?' : 'ทุน (เครื่องจักร)' },
              { x: 288, y: 112, lbl: maskLabels ? 'ปัจจัยที่ 4 = ?' : 'ผู้ประกอบการ' },
            ].map((b, i) => (
              <g key={i}>
                <rect x={b.x} y={b.y} width="126" height="44" rx="8" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="1.6" />
                <text x={b.x + 63} y={b.y + 26} textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="700">{b.lbl}</text>
              </g>
            ))}
            <rect x="172" y="74" width="96" height="56" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
            <text x="220" y="98" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">การผลิต</text>
            <text x="220" y="116" textAnchor="middle" fill="#B45309" fontSize="10.5" fontWeight="700">4 ปัจจัย = ?</text>
          </>
        )}
        {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  // Fallback for legacy cached flow data (never generated for new Math/Science enrichments)
  const steps = Array.isArray(data.steps) && (data.steps as string[]).length > 0
    ? (data.steps as string[]).slice(0, 4)
    : ['อ่านข้อมูลจากโจทย์', 'จัดความสัมพันธ์', 'คำนวณตามเงื่อนไข', 'คำตอบ = ?'];
  const stepW = Math.floor(404 / steps.length);
  const innerW = stepW - 26;
  const linesPer = steps.map((st) => wrapLabel(st, innerW, 11).length);
  const boxH = Math.max(64, 34 + Math.max(...linesPer, 1) * 16 + 10);
  const contentBottom = 46 + boxH + 8;
  const H = contentBottom + noteBlockH(note);
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={24} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {steps.map((step, i) => {
        const x = 18 + i * stepW;
        const isLast = i === steps.length - 1;
        return (
          <g key={i}>
            <rect x={x} y="44" width={stepW - 14} height={boxH} rx="8" fill={isLast ? '#FEF3C7' : '#E0F2FE'} stroke={isLast ? '#D97706' : '#0284C7'} strokeWidth="1.8" />
            <text x={x + (stepW - 14) / 2} y="64" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">ขั้นที่ {i + 1}</text>
            <WrappedText x={x + (stepW - 14) / 2} y={84} maxWidth={innerW} fontSize={11} fill="#0F172A" fontWeight="800" text={step} />
            {!isLast && <text x={x + stepW - 7} y={44 + boxH / 2 + 5} textAnchor="middle" fill="#64748B" fontSize="16" fontWeight="700">›</text>}
          </g>
        );
      })}
      {note && <WrappedText x={220} y={contentBottom + 16} maxWidth={400} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}

export const QuestionIllustration: React.FC<QuestionIllustrationProps> = ({
  type,
  data,
  caption,
  compact = false,
}) => {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);

  if (type === 'none' || !data) return null;

  const renderBody = () => {
    switch (type) {
      case 'geometry':
        return renderGeometrySvg(data);
      case 'bar_model':
        return renderBarModelSvg(data);
      case 'fraction_number_line':
        return renderFractionNumberLineSvg(data);
      case 'circuit':
        return renderCircuitSvg(data);
      case 'science_experiment':
        return renderScienceExperimentSvg(data);
      case 'human_body':
        return renderHumanBodySvg(data);
      case 'chart_table':
        return renderChartTableSvg(data);
      case 'map_timeline':
        return renderMapTimelineSvg(data);
      case 'english_scene':
        return renderEnglishSceneCard(data);
      case 'thai_reading':
        return renderThaiReadingCard(data);
      case 'aptitude_pattern':
        return renderAptitudePatternSvg(data);
      case 'concept_diagram':
        return renderConceptDiagramSvg(data);
      default:
        return null;
    }
  };

  return (
    <>
      <div className={`rounded-xl border border-slate-200 bg-slate-50/60 ${compact ? 'p-2.5' : 'p-3.5'}`}>
        <div className="mx-auto max-w-[460px]">{renderBody()}</div>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="truncate">{caption || str(data.caption, 'แผนภาพประกอบโจทย์ (แตะเพื่อขยาย)')}</span>
          <button
            type="button"
            onClick={() => {
              setZoomScale(1);
              setZoomOpen(true);
            }}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            ขยายภาพ
          </button>
        </div>
      </div>

      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-900/80 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="ขยายแผนภาพประกอบโจทย์"
        >
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 rounded-t-xl bg-white px-4 py-3">
            <span className="text-sm font-semibold text-slate-900">
              ขยายแผนภาพ ({Math.round(zoomScale * 100)}%)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="ย่อภาพ"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.min(2.25, Math.round((z + 0.25) * 100) / 100))}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="ขยายภาพเพิ่ม"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                aria-label="ปิดหน้าต่างขยายภาพ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mx-auto flex-1 w-full max-w-3xl overflow-auto rounded-b-xl bg-slate-50 p-4">
            <div
              style={{
                transform: `scale(${zoomScale})`,
                transformOrigin: 'top center',
              }}
              className="mx-auto max-w-xl transition-transform"
            >
              {renderBody()}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
