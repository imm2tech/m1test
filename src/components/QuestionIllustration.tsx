import React, { useState } from 'react';
import { ZoomIn, ZoomOut, X, Maximize2 } from 'lucide-react';
import { IllustrationType } from '../types/exam';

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
   grapheme clusters (never before a combining mark) to fit the box. ---- */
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
  const maxChars = Math.max(4, Math.floor(maxWidth / (fontSize * 0.58)));
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  const pushLong = (word: string) => {
    let rest = graphemes(word);
    while (rest.length > maxChars) {
      lines.push(rest.slice(0, maxChars).join(''));
      rest = rest.slice(maxChars);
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
const noteLines = (note: string, width = 404, fontSize = 11.5): number =>
  note ? wrapLabel(note, width, fontSize).length : 0;

/* ---- Pictorial scenes (real pictures, not text boxes) ---- */
function TrainShape({ x, y, flip, color }: { x: number; y: number; flip?: boolean; color: string }): React.ReactNode {
  return (
    <g transform={`translate(${x} ${y}) ${flip ? 'scale(-1 1)' : ''}`}>
      <rect x="-34" y="-26" width="52" height="30" rx="6" fill={color} stroke="#0F172A" strokeWidth="1.8" />
      <polygon points="18,-26 38,-10 38,4 18,4" fill={color} stroke="#0F172A" strokeWidth="1.8" />
      <rect x="-28" y="-20" width="12" height="11" rx="2" fill="#E0F2FE" stroke="#0F172A" />
      <rect x="-11" y="-20" width="12" height="11" rx="2" fill="#E0F2FE" stroke="#0F172A" />
      <rect x="6" y="-20" width="10" height="11" rx="2" fill="#E0F2FE" stroke="#0F172A" />
      <circle cx="-20" cy="10" r="7" fill="#334155" stroke="#0F172A" />
      <circle cx="8" cy="10" r="7" fill="#334155" stroke="#0F172A" />
      <circle cx="28" cy="10" r="6" fill="#334155" stroke="#0F172A" />
    </g>
  );
}
function StationShape({ x, y, label }: { x: number; y: number; label: string }): React.ReactNode {
  return (
    <g>
      <polygon points={`${x - 26},${y - 52} ${x},${y - 72} ${x + 26},${y - 52}`} fill="#B45309" stroke="#92400E" strokeWidth="1.6" />
      <rect x={x - 20} y={y - 52} width="40" height="36" fill="#FEF3C7" stroke="#92400E" strokeWidth="1.6" />
      <rect x={x - 7} y={y - 34} width="14" height="18" fill="#92400E" />
      <text x={x} y={y + 30} textAnchor="middle" fill="#334155" fontSize="11" fontWeight="700">{label}</text>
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
  const H = 215 + noteLines(note) * 16;
  const chase = mode === 'chase';
  const round = mode === 'roundtrip';
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F0F9FF" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="700">{title}</text>
      <circle cx="398" cy="34" r="15" fill="#FDE047" stroke="#EAB308" strokeWidth="2" />
      <StationShape x={52} y={132} label={round ? 'เมือง A' : 'สถานี ก'} />
      <StationShape x={388} y={132} label={round ? 'เมือง B' : 'สถานี ข'} />
      {/* track */}
      <line x1="24" y1="150" x2="416" y2="150" stroke="#475569" strokeWidth="3" />
      <line x1="24" y1="158" x2="416" y2="158" stroke="#94A3B8" strokeWidth="2" />
      {Array.from({ length: 14 }).map((_, i) => (
        <line key={i} x1={36 + i * 28} y1="146" x2={36 + i * 28} y2="162" stroke="#78716C" strokeWidth="3" />
      ))}
      {chase ? (
        <>
          <TrainShape x={118} y={128} color="#38BDF8" />
          <TrainShape x={268} y={128} color="#FCA5A5" />
          <path d="M70 96 L150 96" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrBlue)" />
          <path d="M222 96 L302 96" stroke="#DC2626" strokeWidth="3" markerEnd="url(#arrRed)" />
        </>
      ) : round ? (
        <>
          <TrainShape x={150} y={128} color="#38BDF8" />
          <path d="M104 92 L196 92" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrBlue)" />
          <path d="M336 74 L244 74" stroke="#DC2626" strokeWidth="3" markerEnd="url(#arrRed)" />
          <text x="290" y="64" textAnchor="middle" fill="#DC2626" fontSize="11" fontWeight="700">ขากลับ</text>
        </>
      ) : (
        <>
          <TrainShape x={132} y={128} color="#38BDF8" />
          <TrainShape x={308} y={128} flip color="#FCA5A5" />
          <path d="M92 94 L176 94" stroke="#0284C7" strokeWidth="3" markerEnd="url(#arrBlue)" />
          <path d="M348 94 L264 94" stroke="#DC2626" strokeWidth="3" markerEnd="url(#arrRed)" />
          <circle cx="220" cy="128" r="13" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="4,3" />
          <text x="220" y="134" textAnchor="middle" fill="#B45309" fontSize="14" fontWeight="800">?</text>
          <text x="220" y="172" textAnchor="middle" fill="#B45309" fontSize="11" fontWeight="700">จุดสวนกัน</text>
        </>
      )}
      <defs>
        <marker id="arrBlue" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#0284C7" /></marker>
        <marker id="arrRed" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#DC2626" /></marker>
        <marker id="arrGreen" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#059669" /></marker>
      </defs>
      {speedA && <WrappedText x={chase ? 110 : 134} y={82} maxWidth={120} fontSize={11.5} fill="#0369A1" fontWeight="800" text={speedA} />}
      {speedB && <WrappedText x={chase ? 262 : 306} y={82} maxWidth={120} fontSize={11.5} fill="#B91C1C" fontWeight="800" text={speedB} />}
      {distance && (
        <g>
          <line x1="52" y1="188" x2="388" y2="188" stroke="#0F172A" strokeWidth="1.8" />
          <line x1="52" y1="182" x2="52" y2="194" stroke="#0F172A" strokeWidth="1.8" />
          <line x1="388" y1="182" x2="388" y2="194" stroke="#0F172A" strokeWidth="1.8" />
          <rect x="168" y="178" width="104" height="20" rx="6" fill="#FFFFFF" stroke="#CBD5E1" />
          <text x="220" y="192" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="800">{distance}</text>
        </g>
      )}
      <rect x="150" y={H - 34 - noteLines(note) * 16} width="140" height="24" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
      <WrappedText x={220} y={H - 18 - noteLines(note) * 16} maxWidth={132} fontSize={12} fill="#92400E" fontWeight="800" text={ask} />
      {note && <WrappedText x={220} y={H - 6} maxWidth={404} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}
function renderPercentScene(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ร้อยละจากฐาน 100 ส่วน');
  const pct = data.pct === undefined || data.pct === null ? null : Math.max(0, Math.min(100, Math.round(num(data.pct, 0))));
  const ask = str(data.askLabel, 'สิ่งที่โจทย์ถาม = ?');
  const base = str(data.baseLabel, 'ฐานเดิม = 100%');
  const note = str(data.note, '');
  const H = 205 + noteLines(note) * 16;
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="700">{title}</text>
      {/* price tag */}
      <g transform="translate(28 52)">
        <polygon points="0,14 34,0 104,0 104,64 0,64" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
        <circle cx="16" cy="32" r="6" fill="#FFFFFF" stroke="#D97706" strokeWidth="2" />
        <WrappedText x={62} y={28} maxWidth={76} fontSize={11.5} fill="#92400E" fontWeight="800" text={base} />
        <text x="62" y="52" textAnchor="middle" fill="#B45309" fontSize="13" fontWeight="800">{pct === null ? '? %' : `${pct}%`}</text>
      </g>
      {/* 10x10 hundred grid */}
      <g transform="translate(168 44)">
        {Array.from({ length: 100 }).map((_, i) => {
          const col = i % 10; const row = Math.floor(i / 10);
          const filled = pct !== null && i < pct;
          return <rect key={i} x={col * 13} y={row * 13} width="12" height="12" rx="2"
            fill={filled ? '#F59E0B' : '#FFFFFF'} stroke="#CBD5E1" strokeWidth="0.8" />;
        })}
        <text x="65" y="148" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">ทั้งหมด 100 ช่อง = 100%</text>
      </g>
      <rect x="322" y="76" width="100" height="52" rx="10" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" strokeDasharray="5,3" />
      <WrappedText x={372} y={98} maxWidth={92} fontSize={12} fill="#92400E" fontWeight="800" text={ask} />
      {note && <WrappedText x={220} y={H - 8} maxWidth={404} fontSize={11.5} fill="#475569" text={note} />}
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
function AnimalShape({ x, y, color, flip }: { x: number; y: number; color: string; flip?: boolean }): React.ReactNode {
  return (
    <g transform={`translate(${x} ${y}) ${flip ? 'scale(-1 1)' : ''}`}>
      <ellipse cx="0" cy="-16" rx="26" ry="15" fill={color} stroke="#334155" strokeWidth="1.6" />
      <circle cx="28" cy="-28" r="11" fill={color} stroke="#334155" strokeWidth="1.6" />
      <polygon points="22,-38 28,-50 34,-38" fill={color} stroke="#334155" strokeWidth="1.4" />
      <circle cx="31" cy="-30" r="2" fill="#0F172A" />
      <path d="M-24 -22 C -38 -30 -42 -40 -40 -50" stroke="#334155" strokeWidth="4" fill="none" strokeLinecap="round" />
      <line x1="-14" y1="-4" x2="-14" y2="10" stroke="#334155" strokeWidth="5" strokeLinecap="round" />
      <line x1="14" y1="-4" x2="14" y2="10" stroke="#334155" strokeWidth="5" strokeLinecap="round" />
    </g>
  );
}
function renderNatureScene(data: Record<string, unknown>, variant: string): React.ReactNode {
  const title = str(data.title, 'แผนภาพธรรมชาติ');
  const note = str(data.note, '');
  const H = 215 + noteLines(note) * 16;
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F0FDF4" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="700">{title}</text>
      <defs>
        <marker id="arrGreen" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#059669" /></marker>
        <marker id="arrBlue" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#0284C7" /></marker>
      </defs>
      {variant === 'photosynthesis' && (
        <>
          <SunShape x={70} y={66} />
          <path d="M96 84 L168 116" stroke="#EAB308" strokeWidth="3" markerEnd="url(#arrGreen)" />
          <rect x="0" y="168" width="440" height="34" fill="#D6A05A" />
          <PlantShape x={220} y={168} s={1.15} />
          <path d="M128 128 C 160 112 182 108 202 116" stroke="#0284C7" strokeWidth="3" fill="none" markerEnd="url(#arrBlue)" />
          <rect x="52" y="112" width="86" height="30" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.8" />
          <WrappedText x={95} y={131} maxWidth={80} fontSize={11.5} fill="#075985" fontWeight="800" text="แก๊สเข้าทางใบ = ?" />
          <path d="M246 104 C 282 88 306 84 334 92" stroke="#059669" strokeWidth="3" fill="none" markerEnd="url(#arrGreen)" />
          <rect x="316" y="96" width="104" height="30" rx="8" fill="#DCFCE7" stroke="#059669" strokeWidth="1.8" />
          <WrappedText x={368} y={115} maxWidth={98} fontSize={11.5} fill="#065F46" fontWeight="800" text="แก๊สที่พืชปล่อยออก = ?" />
          <text x="220" y="196" textAnchor="middle" fill="#713F12" fontSize="11.5" fontWeight="700">รากดูดน้ำจากดิน ใบสร้างอาหาร</text>
        </>
      )}
      {variant === 'food_chain' && (
        <>
          <SunShape x={52} y={58} r={14} />
          <rect x="0" y="168" width="440" height="34" fill="#BBF7D0" />
          <PlantShape x={86} y={168} s={0.95} />
          <AnimalShape x={196} y={156} color="#FDE68A" />
          <AnimalShape x={316} y={156} color="#FCA5A5" />
          <path d="M118 128 L158 128" stroke="#059669" strokeWidth="3" markerEnd="url(#arrGreen)" />
          <path d="M238 128 L278 128" stroke="#059669" strokeWidth="3" markerEnd="url(#arrGreen)" />
          <text x="86" y="196" textAnchor="middle" fill="#166534" fontSize="11.5" fontWeight="800">ผู้ผลิต (พืช)</text>
          <text x="196" y="196" textAnchor="middle" fill="#92400E" fontSize="11.5" fontWeight="800">ผู้บริโภคพืช</text>
          <text x="316" y="196" textAnchor="middle" fill="#991B1B" fontSize="11.5" fontWeight="800">ผู้บริโภคสัตว์</text>
          <text x="398" y="196" textAnchor="middle" fill="#475569" fontSize="11" fontWeight="800">ผู้ย่อยสลาย</text>
          <circle cx="398" cy="150" r="7" fill="#A8A29E" /><circle cx="384" cy="160" r="5" fill="#D6D3D1" /><circle cx="410" cy="162" r="5" fill="#E7E5E4" />
        </>
      )}
      {variant === 'water_cycle' && (
        <>
          <SunShape x={58} y={60} r={15} />
          <ellipse cx="238" cy="58" rx="58" ry="24" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.8" />
          <ellipse cx="282" cy="48" rx="40" ry="20" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.8" />
          <text x="252" y="62" textAnchor="middle" fill="#475569" fontSize="11.5" fontWeight="800">เมฆ</text>
          <path d="M120 150 C 140 112 176 88 204 76" stroke="#0284C7" strokeWidth="3" fill="none" markerEnd="url(#arrBlue)" />
          <text x="112" y="104" fill="#0369A1" fontSize="11.5" fontWeight="800">น้ำระเหย</text>
          {[216, 244, 272].map((x) => (
            <g key={x} stroke="#0284C7" strokeWidth="2.6" strokeLinecap="round">
              <line x1={x} y1="92" x2={x - 8} y2="116" /><line x1={x + 4} y1="126" x2={x - 4} y2="148" />
            </g>
          ))}
          <text x="300" y="122" fill="#0369A1" fontSize="11.5" fontWeight="800">ฝนตก</text>
          <polygon points="318,168 378,96 438,168" fill="#A7F3D0" stroke="#059669" strokeWidth="1.8" />
          <path d="M0 168 L440 168 L440 202 L0 202 Z" fill="#BAE6FD" />
          <path d="M20 184 q18 -10 36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0" stroke="#0284C7" strokeWidth="2.4" fill="none" />
          <text x="110" y="196" textAnchor="middle" fill="#075985" fontSize="11.5" fontWeight="800">แหล่งน้ำ</text>
        </>
      )}
      {note && <WrappedText x={220} y={H - 6} maxWidth={404} fontSize={11.5} fill="#475569" text={note} />}
    </svg>
  );
}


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
        <text x="210" y="34" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{top}</text>
        <text x="210" y="176" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{bottom}</text>
        <text x="142" y="106" fill="#DC2626" fontSize="13" fontWeight="600">{height}</text>
      </svg>
    );
  }

  if (shape === 'circle') {
    const label = str(data.radiusLabel, 'r');
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <circle cx="210" cy="100" r="68" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <circle cx="210" cy="100" r="3.5" fill="#0F4C81" />
        <line x1="210" y1="100" x2="278" y2="100" stroke="#DC2626" strokeWidth="2.2" />
        <text x="244" y="92" textAnchor="middle" fill="#DC2626" fontSize="13" fontWeight="600">{label}</text>
        {note && <WrappedText x={210} y={182} maxWidth={396} fontSize={12} fill="#334155" text={note} />}
      </svg>
    );
  }

  if (shape === 'semicircle') {
    const label = str(data.radiusLabel, 'r');
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <path d="M 110 142 A 100 100 0 0 1 310 142 Z" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <circle cx="210" cy="142" r="3.5" fill="#0F4C81" />
        <line x1="210" y1="142" x2="310" y2="142" stroke="#DC2626" strokeWidth="2.4" />
        <text x="260" y="132" textAnchor="middle" fill="#DC2626" fontSize="13" fontWeight="700">{label}</text>
        <text x="210" y="162" textAnchor="middle" fill="#475569" fontSize="11.5">เส้นผ่านศูนย์กลาง = 2r</text>
        {note && <WrappedText x={210} y={180} maxWidth={396} fontSize={12} fill="#334155" text={note} />}
      </svg>
    );
  }

  if (shape === 'annulus') {
    const outerLabel = str(data.outerRadiusLabel, 'R');
    const innerLabel = str(data.innerRadiusLabel, 'r');
    const note = str(data.note, '');
    return (
      <svg viewBox="0 0 420 210" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="210" fill="#F8FAFC" rx="8" />
        <circle cx="210" cy="100" r="74" fill="#BAE6FD" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx="210" cy="100" r="46" fill="#FFFFFF" stroke="#0284C7" strokeWidth="2" />
        <circle cx="210" cy="100" r="3.2" fill="#0F4C81" />
        <line x1="210" y1="100" x2="284" y2="100" stroke="#DC2626" strokeWidth="2.2" />
        <text x="258" y="92" textAnchor="middle" fill="#DC2626" fontSize="12" fontWeight="700">{outerLabel}</text>
        <line x1="210" y1="100" x2="210" y2="54" stroke="#0284C7" strokeWidth="2.2" />
        <text x="196" y="78" textAnchor="end" fill="#0284C7" fontSize="12" fontWeight="700">{innerLabel}</text>
        {note && <WrappedText x={210} y={190} maxWidth={396} fontSize={12} fill="#334155" text={note} />}
      </svg>
    );
  }

  if (shape === 'regular_polygon') {
    const sides = Math.max(3, Math.min(16, Math.round(num(data.sides, 6))));
    const label = str(data.label, `รูป ${sides} เหลี่ยมด้านเท่า`);
    const note = str(data.note, '');
    const cx = 210;
    const cy = 98;
    const r = 64;
    const pts = Array.from({ length: sides })
      .map((_, i) => {
        const theta = -Math.PI / 2 + (2 * Math.PI * i) / sides;
        return `${(cx + r * Math.cos(theta)).toFixed(1)},${(cy + r * Math.sin(theta)).toFixed(1)}`;
      })
      .join(' ');
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{label}</text>
        <polygon points={pts} fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.4" />
        <circle cx={cx} cy={cy} r="2.8" fill="#64748B" />
        <text x={cx} y={cy + 6} textAnchor="middle" fill="#0F4C81" fontSize="12.5" fontWeight="700">n = {sides}</text>
        {note && <WrappedText x={210} y={182} maxWidth={396} fontSize={12.5} fill="#DC2626" fontWeight="700" text={note} />}
      </svg>
    );
  }

  if (shape === 'right_triangle') {
    const base = str(data.base, 'a');
    const height = str(data.height, 'b');
    const hyp = str(data.hyp, 'c');
    return (
      <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="200" fill="#F8FAFC" rx="8" />
        <polygon points="105,158 315,158 105,42" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.5" />
        <rect x="105" y="144" width="14" height="14" fill="none" stroke="#0F4C81" strokeWidth="1.8" />
        <text x="210" y="178" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{base}</text>
        <text x="94" y="106" textAnchor="end" fill="#0F172A" fontSize="14" fontWeight="600">{height}</text>
        <text x="228" y="92" fill="#0F4C81" fontSize="14" fontWeight="600">{hyp}</text>
      </svg>
    );
  }

  if (shape === 'cuboid') {
    const w = str(data.w, 'W');
    const l = str(data.l, 'L');
    const h = str(data.h, 'H');
    const fillRatio = Math.max(0, Math.min(1, num(data.fillRatio, 0)));
    const waterHeight = Math.round(78 * fillRatio);
    return (
      <svg viewBox="0 0 420 210" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="210" fill="#F8FAFC" rx="8" />
        {/* Back face */}
        <polygon points="145,42 305,42 305,120 145,120" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4,4" />
        {/* Optional water volume */}
        {fillRatio > 0 && (
          <polygon
            points={`105,${158 - waterHeight} 265,${158 - waterHeight} 265,158 105,158`}
            fill="#BAE6FD"
            opacity="0.8"
          />
        )}
        {/* Front & top & side */}
        <polygon points="105,80 265,80 265,158 105,158" fill={fillRatio > 0 ? 'none' : '#E0F2FE'} stroke="#0F4C81" strokeWidth="2.2" />
        <polygon points="105,80 145,42 305,42 265,80" fill="#DBEAFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <polygon points="265,80 305,42 305,120 265,158" fill="#BFDBFE" opacity="0.55" stroke="#0F4C81" strokeWidth="2" />
        <text x="185" y="178" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600">{l}</text>
        <text x="298" y="152" fill="#0F172A" fontSize="13" fontWeight="600">{w}</text>
        <text x="95" y="122" textAnchor="end" fill="#0F172A" fontSize="13" fontWeight="600">{h}</text>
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
        <text x="210" y="180" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{base}</text>
        <text x="200" y="104" fill="#DC2626" fontSize="13" fontWeight="600">{height}</text>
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
        <text x="206" y="60" fill="#0F172A" fontSize="14" fontWeight="600">{a1}</text>
        <text x="255" y="130" fill="#DC2626" fontSize="14" fontWeight="600">{a2}</text>
        <text x="345" y="60" fill="#475569" fontSize="11">L₁ // L₂</text>
      </svg>
    );
  }

  // Default: rectangle / shaded composite
  const w = str(data.width, 'กว้าง');
  const h = str(data.height, 'ยาว');
  const shaded = Boolean(data.shadedTriangle);
  return (
    <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="200" fill="#F8FAFC" rx="8" />
      <rect x="95" y="42" width="230" height="114" fill="#FFFFFF" stroke="#0F4C81" strokeWidth="2.5" />
      {shaded && (
        <polygon points="95,156 325,156 210,42" fill="#BAE6FD" stroke="#0284C7" strokeWidth="2" />
      )}
      <text x="210" y="176" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="600">{w}</text>
      <text x="84" y="102" textAnchor="end" fill="#0F172A" fontSize="14" fontWeight="600">{h}</text>
      {shaded && <text x="210" y="128" textAnchor="middle" fill="#0F4C81" fontSize="12" fontWeight="600">พื้นที่แรเงา = ?</text>}
    </svg>
  );
}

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
  const svgHeight = Math.max(162, 62 + bars.length * 52);

  if (proportionalMode) {
    const maxPct = Math.max(100, ...bars.map((b) => num(b.valuePercent ?? b.units, 100)));
    const maxBarPx = 200;
    return (
      <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        {bars.map((b, idx) => {
          const y = 46 + idx * 50;
          const pct = Math.max(10, num(b.valuePercent ?? b.units, 100));
          const barW = Math.round((pct / maxPct) * maxBarPx);
          const isUnknown = Boolean(b.isUnknown);
          const fill = isUnknown ? '#FEF3C7' : idx === 0 ? '#E0F2FE' : '#DCFCE7';
          const stroke = isUnknown ? '#D97706' : idx === 0 ? '#0284C7' : '#059669';
          return (
            <g key={idx}>
              <WrappedText x={18} y={y + 13} maxWidth={68} fontSize={12} fill="#334155" fontWeight="700" anchor="start" text={b.label} />
              <rect
                x={92}
                y={y}
                width={isUnknown ? 120 : barW}
                height="28"
                rx="4"
                fill={fill}
                stroke={stroke}
                strokeWidth="1.8"
                strokeDasharray={isUnknown ? '5,3' : undefined}
              />
              {isUnknown && (
                <text x={152} y={y + 19} textAnchor="middle" fill="#B45309" fontSize="13" fontWeight="700">
                  ?
                </text>
              )}
              {b.note && (
                <WrappedText x={92 + (isUnknown ? 120 : barW) + 8} y={y + 13}
                  maxWidth={Math.max(52, 432 - (92 + (isUnknown ? 120 : barW) + 8))}
                  fontSize={11.5} fill="#0F172A" fontWeight="700" anchor="start" text={b.note} />
              )}
            </g>
          );
        })}
        {totalLabel && (
          <WrappedText x={422} y={svgHeight - 22} maxWidth={396} fontSize={12} fill="#0F4C81" fontWeight="700" anchor="end" text={totalLabel} />
        )}
      </svg>
    );
  }

  const maxUnits = Math.max(1, ...bars.map((b) => num(b.units, 1)));
  const unitWidth = Math.min(44, Math.floor(230 / maxUnits));

  return (
    <svg viewBox={`0 0 440 ${svgHeight}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={svgHeight} fill="#F8FAFC" rx="8" />
      <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {bars.map((b, idx) => {
        const y = 46 + idx * 50;
        const uCount = Math.max(1, Math.min(10, Math.round(num(b.units, 1))));
        const fill = b.color || (idx % 2 === 0 ? '#E0F2FE' : '#DCFCE7');
        const stroke = idx % 2 === 0 ? '#0284C7' : '#059669';
        return (
          <g key={idx}>
            <WrappedText x={18} y={y + 13} maxWidth={84} fontSize={12} fill="#334155" fontWeight="700" anchor="start" text={b.label} />
            {Array.from({ length: uCount }).map((_, u) => (
              <rect
                key={u}
                x={108 + u * unitWidth}
                y={y}
                width={unitWidth}
                height="28"
                fill={fill}
                stroke={stroke}
                strokeWidth="1.6"
              />
            ))}
            {b.note && (
              <WrappedText x={116 + uCount * unitWidth} y={y + 13}
                maxWidth={Math.max(52, 432 - (116 + uCount * unitWidth))}
                fontSize={12} fill="#0F172A" fontWeight="700" anchor="start" text={b.note} />
            )}
          </g>
        );
      })}
      {totalLabel && (
        <WrappedText x={422} y={svgHeight - 22} maxWidth={396} fontSize={12} fill="#0F4C81" fontWeight="700" anchor="end" text={totalLabel} />
      )}
    </svg>
  );
}

function FractionPicture({ num: n, den, x, y, w }: { num: number; den: number; x: number; y: number; w: number }): React.ReactNode {
  const wholes = Math.max(1, Math.ceil(n / den));
  const barW = w / wholes;
  const cellW = barW / den;
  const r = 26;
  const cx = x + w / 2;
  const cy = y + 62;
  const pieParts = Array.from({ length: den }).map((_, i) => {
    const a0 = -Math.PI / 2 + (2 * Math.PI * i) / den;
    const a1 = -Math.PI / 2 + (2 * Math.PI * (i + 1)) / den;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const filled = i < (n % den === 0 && n > 0 ? den : n % den) || wholes > 1 && false;
    return (
      <path key={i}
        d={den === 1 ? '' : `M ${cx} ${cy} L ${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)} Z`}
        fill={filled ? '#38BDF8' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.4" />
    );
  });
  return (
    <g>
      {Array.from({ length: wholes }).map((_, wi) => (
        <g key={wi}>
          {Array.from({ length: den }).map((_, i) => {
            const idx = wi * den + i;
            return <rect key={i} x={x + wi * barW + i * cellW} y={y} width={cellW} height="24"
              fill={idx < n ? '#38BDF8' : '#FFFFFF'} stroke="#0F4C81" strokeWidth="1.3" />;
          })}
        </g>
      ))}
      {den > 1 ? pieParts : <circle cx={cx} cy={cy} r={r} fill="#38BDF8" stroke="#0F4C81" strokeWidth="1.6" />}
      <text x={cx} y={cy + r + 20} textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="800">
        {wholes > 1 || n >= den ? `${n}/${den}` : `${n}/${den}`}
      </text>
      <text x={cx} y={y - 8} textAnchor="middle" fill="#475569" fontSize="11" fontWeight="700">
        แบ่ง {den} ส่วนเท่า ๆ กัน ระบาย {Math.min(n, wholes * den)} ส่วน
      </text>
    </g>
  );
}
function renderFractionNumberLineSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'รูปเศษส่วน');
  const list = Array.isArray(data.fractions) && data.fractions.length > 0
    ? (data.fractions as Array<{ num: number; den: number }>).slice(0, 3)
    : [{ num: Math.round(num(data.highlightStep, 1)), den: Math.max(2, Math.min(24, Math.round(num(data.divisions, 8)))) }];
  const op = str(data.op, '');
  const ask = str(data.askLabel, '');
  const colW = Math.floor(404 / list.length);
  const H = ask ? 218 : 192;
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={26} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {list.map((f, i) => (
        <g key={i}>
          <FractionPicture num={Math.max(0, Math.round(f.num))} den={Math.max(1, Math.min(24, Math.round(f.den)))}
            x={18 + i * colW + 8} y={58} w={colW - 16} />
          {i < list.length - 1 && (
            <text x={18 + (i + 1) * colW} y={104} textAnchor="middle" fill="#B45309" fontSize="20" fontWeight="800">
              {op || 'เทียบกับ'}
            </text>
          )}
        </g>
      ))}
      {ask && (
        <g>
          <rect x="140" y={H - 36} width="160" height="26" rx="8" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
          <WrappedText x={220} y={H - 18} maxWidth={152} fontSize={12} fill="#92400E" fontWeight="800" text={ask} />
        </g>
      )}
    </svg>
  );
}

function renderCircuitSvg(data: Record<string, unknown>): React.ReactNode {
  const mode = str(data.mode, 'parallel');
  const title = str(data.title, 'แผนภาพวงจรไฟฟ้า');
  const voltage = str(data.voltage, '3V');
  const note = str(data.note, '');

  return (
    <svg viewBox="0 0 420 200" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="200" fill="#F8FAFC" rx="8" />
      <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {/* Battery on left */}
      <line x1="65" y1="60" x2="65" y2="95" stroke="#0F172A" strokeWidth="2.2" />
      <line x1="50" y1="95" x2="80" y2="95" stroke="#0F4C81" strokeWidth="3" />
      <line x1="57" y1="106" x2="73" y2="106" stroke="#0F4C81" strokeWidth="2" />
      <line x1="65" y1="106" x2="65" y2="155" stroke="#0F172A" strokeWidth="2.2" />
      <text x="44" y="104" textAnchor="end" fill="#0F4C81" fontSize="12" fontWeight="600">{voltage}</text>

      {mode === 'series_parallel' ? (
        <>
          {/* Top wire with series bulb A */}
          <line x1="65" y1="60" x2="215" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <circle cx="140" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="140" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">A</text>
          {/* Parallel split to B (upper) and C (lower) */}
          <line x1="215" y1="60" x2="215" y2="122" stroke="#0F172A" strokeWidth="2" />
          <line x1="215" y1="60" x2="345" y2="60" stroke="#0F172A" strokeWidth="2" />
          <line x1="215" y1="122" x2="345" y2="122" stroke="#0F172A" strokeWidth="2" />
          <circle cx="280" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="280" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">B</text>
          <circle cx="280" cy="122" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="280" y="126" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">C</text>
          {/* Rejoin & return wire */}
          <line x1="345" y1="60" x2="345" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="345" y2="155" stroke="#0F172A" strokeWidth="2.2" />
        </>
      ) : mode === 'parallel' ? (
        <>
          <line x1="65" y1="60" x2="340" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="340" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          {/* Branch 1 */}
          <line x1="185" y1="60" x2="185" y2="155" stroke="#0F172A" strokeWidth="2" />
          <circle cx="185" cy="108" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="185" y="112" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L1</text>
          {/* Branch 2 */}
          <line x1="305" y1="60" x2="305" y2="155" stroke="#0F172A" strokeWidth="2" />
          <circle cx="305" cy="108" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="305" y="112" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L2</text>
        </>
      ) : (
        <>
          <line x1="65" y1="60" x2="340" y2="60" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="340" y1="60" x2="340" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="65" y1="155" x2="340" y2="155" stroke="#0F172A" strokeWidth="2.2" />
          <circle cx="165" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="165" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L1</text>
          <circle cx="260" cy="60" r="16" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <text x="260" y="64" textAnchor="middle" fill="#854D0E" fontSize="12" fontWeight="700">L2</text>
        </>
      )}
      {note && <text x="210" y="185" textAnchor="middle" fill="#475569" fontSize="12">{note}</text>}
    </svg>
  );
}

function renderScienceExperimentSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ชุดการทดลองวิทยาศาสตร์');
  const leftLabel = str(data.leftLabel, 'ชุดทดลอง A');
  const rightLabel = str(data.rightLabel, 'ชุดทดลอง B');
  const leftDetail = str(data.leftDetail, 'เงื่อนไข 1');
  const rightDetail = str(data.rightDetail, 'เงื่อนไข 2');
  const note = str(data.note, '');

  return (
    <svg viewBox="0 0 420 190" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="190" fill="#F8FAFC" rx="8" />
      <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
      {/* Beaker A */}
      <rect x="65" y="54" width="110" height="82" rx="6" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2" />
      <text x="120" y="88" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="700">{leftLabel}</text>
      <WrappedText x={120} y={104} maxWidth={100} fontSize={11} fill="#334155" text={leftDetail} />
      {/* Arrow */}
      <text x="210" y="100" textAnchor="middle" fill="#64748B" fontSize="16" fontWeight="700">vs</text>
      {/* Beaker B */}
      <rect x="245" y="54" width="110" height="82" rx="6" fill="#DCFCE7" stroke="#059669" strokeWidth="2" />
      <text x="300" y="88" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="700">{rightLabel}</text>
      <WrappedText x={300} y={104} maxWidth={100} fontSize={11} fill="#334155" text={rightDetail} />
      {note && <WrappedText x={210} y={162} maxWidth={396} fontSize={12} fill="#475569" text={note} />}
    </svg>
  );
}

function renderHumanBodySvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'แผนภาพระบบร่างกาย / ชีววิทยา');
  const steps = (Array.isArray(data.steps) ? (data.steps as string[]) : ['อวัยวะที่ 1', 'อวัยวะที่ 2', 'อวัยวะที่ 3', 'อวัยวะที่ 4']).slice(0, 4);
  const highlightIndex = num(data.highlightIndex, -1);
  const note = str(data.note, 'พิจารณาลำดับและหน้าที่ของโครงสร้างที่ระบุในแผนภาพ');
  const stepLines = steps.map((st) => wrapLabel(st, 78, 11.5));
  const boxH = Math.max(52, 22 + Math.max(...stepLines.map((l) => l.length)) * 16);
  const H = 56 + boxH + 14 + noteLines(note) * 16 + 8;
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={26} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {steps.map((step, i) => {
        const x = 18 + i * 104;
        const isHi = i === highlightIndex;
        return (
          <g key={i}>
            <rect x={x} y="44" width="86" height={boxH} rx="8" fill={isHi ? '#FEE2E2' : '#FFFFFF'}
              stroke={isHi ? '#DC2626' : '#0F4C81'} strokeWidth={isHi ? '2.2' : '1.6'} />
            <WrappedText x={x + 43} y={44 + boxH / 2 - ((stepLines[i].length - 1) * 16) / 2 + 4}
              maxWidth={78} fontSize={11.5} fill="#0F172A" fontWeight="700" text={step} />
            {i < steps.length - 1 && <line x1={x + 88} y1={44 + boxH / 2} x2={x + 101} y2={44 + boxH / 2} stroke="#64748B" strokeWidth="2" />}
          </g>
        );
      })}
      <WrappedText x={220} y={56 + boxH + 14} maxWidth={404} fontSize={11.5} fill="#475569" text={note} />
    </svg>
  );
}

function renderChartTableSvg(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'ตารางและแผนภูมิข้อมูล');
  const bars = Array.isArray(data.bars)
    ? (data.bars as Array<{ label: string; value: number }>)
    : null;

  if (bars && bars.length > 0) {
    const maxVal = Math.max(1, ...bars.map((b) => num(b.value, 0)));
    const barW = Math.min(54, Math.floor(300 / bars.length) - 10);
    return (
      <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="205" fill="#F8FAFC" rx="8" />
        <text x="18" y="24" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        <line x1="48" y1="164" x2="390" y2="164" stroke="#334155" strokeWidth="1.8" />
        <line x1="48" y1="42" x2="48" y2="164" stroke="#334155" strokeWidth="1.8" />
        {bars.map((b, i) => {
          const h = Math.round((num(b.value, 0) / maxVal) * 104);
          const x = 66 + i * (barW + 18);
          const y = 164 - h;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barW} height={h} fill="#0284C7" rx="3" />
              <text x={x + barW / 2} y={y - 6} textAnchor="middle" fill="#0F172A" fontSize="11.5" fontWeight="600">
                {b.value}
              </text>
              <text x={x + barW / 2} y="182" textAnchor="middle" fill="#475569" fontSize="11">
                {b.label}
              </text>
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
            <text x={cx} y="62" textAnchor="middle" fill="#0F4C81" fontSize="11" fontWeight="700">
              {ev.year}
            </text>
            <text x={cx} y="108" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">
              {ev.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function renderEnglishSceneCard(data: Record<string, unknown>): React.ReactNode {
  const title = str(data.title, 'NOTICE');
  const lines = Array.isArray(data.lines) ? (data.lines as string[]) : [];
  const footer = str(data.footer, '');
  return (
    <div className="rounded-lg border border-slate-300 bg-white p-4">
      <div className="border-b border-slate-200 pb-2 text-center font-display text-sm font-bold tracking-wide text-[#0F4C81]">
        {title}
      </div>
      <div className="mt-2.5 space-y-1 text-xs leading-relaxed text-slate-800 sm:text-sm">
        {lines.map((line, i) => (
          <div key={i}>{line}</div>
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
  const title = str(data.title, 'บทอ่าน / ผังฉันทลักษณ์');
  const passage = str(data.passage, '');
  const subnote = str(data.note, '');
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
      <div className="text-xs font-semibold text-amber-900">{title}</div>
      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-900">{passage}</p>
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
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {title}
        </text>
        {rows.slice(0, 3).map((row, r) =>
          row.slice(0, 3).map((cell, c) => {
            const x = 105 + c * 70;
            const y = 38 + r * 48;
            const isUnknown = cell === '?';
            return (
              <g key={`${r}-${c}`}>
                <rect
                  x={x}
                  y={y}
                  width="64"
                  height="42"
                  rx="6"
                  fill={isUnknown ? '#EDE9FE' : '#FFFFFF'}
                  stroke={isUnknown ? '#7C3AED' : '#94A3B8'}
                  strokeWidth={isUnknown ? 2.4 : 1.5}
                />
                <text
                  x={x + 32}
                  y={y + 27}
                  textAnchor="middle"
                  fill={isUnknown ? '#6D28D9' : '#0F172A'}
                  fontSize="16"
                  fontWeight="700"
                >
                  {cell}
                </text>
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
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {title}
        </text>
        {[0, 1, 2, 3].map((idx) => {
          const cx = 62 + idx * 98;
          const cy = 96;
          const isQ = idx === 3;
          const deg = angles[idx] ?? 0;
          return (
            <g key={idx}>
              <rect
                x={cx - 38}
                y={cy - 38}
                width="76"
                height="76"
                rx="10"
                fill={isQ ? '#EDE9FE' : '#FFFFFF'}
                stroke={isQ ? '#7C3AED' : '#CBD5E1'}
                strokeWidth={isQ ? 2.2 : 1.5}
              />
              {isQ ? (
                <text x={cx} y={cy + 8} textAnchor="middle" fill="#6D28D9" fontSize="24" fontWeight="700">
                  ?
                </text>
              ) : (
                <g transform={`rotate(${deg} ${cx} ${cy})`}>
                  <circle cx={cx} cy={cy} r="24" fill="#F5F3FF" stroke="#C4B5FD" strokeWidth="1.2" />
                  <line x1={cx} y1={cy + 16} x2={cx} y2={cy - 14} stroke="#5B21B6" strokeWidth="3.2" strokeLinecap="round" />
                  <polygon points={`${cx},${cy - 22} ${cx - 7},${cy - 10} ${cx + 7},${cy - 10}`} fill="#7C3AED" />
                </g>
              )}
              <text x={cx} y={156} textAnchor="middle" fill="#475569" fontSize="11" fontWeight="600">
                ภาพที่ {idx + 1}
              </text>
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
        <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">
          {title}
        </text>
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
              <text x={x + 34} y="146" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="700">
                {cnt}
              </text>
              <text x={x + 34} y="162" textAnchor="middle" fill="#64748B" fontSize="10.5">
                รูปที่ {idx + 1}
              </text>
            </g>
          );
        })}
        <g>
          <rect x="336" y="40" width="68" height="86" rx="8" fill="#EDE9FE" stroke="#7C3AED" strokeWidth="2" />
          <text x="370" y="92" textAnchor="middle" fill="#6D28D9" fontSize="22" fontWeight="700">
            ?
          </text>
          <text x="370" y="146" textAnchor="middle" fill="#6D28D9" fontSize="11.5" fontWeight="700">
            รูปที่ {askStep}
          </text>
        </g>
      </svg>
    );
  }

  if (variant === 'cube_net') {
    const faces = Array.isArray(data.faces)
      ? (data.faces as string[])
      : ['1', '2', '3', '4', '5', '6'];
    const highlight = str(data.highlight, faces[0]);
    // Cross net: [top(1,0), left(0,1), center(1,1), right(2,1), bottom(1,2), farBottom(1,3)]
    const coords: Array<[number, number]> = [
      [1, 0],
      [0, 1],
      [1, 1],
      [2, 1],
      [1, 2],
      [1, 3],
    ];
    return (
      <svg viewBox="0 0 420 225" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="420" height="225" fill="#F8FAFC" rx="8" />
        <text x="210" y="22" textAnchor="middle" fill="#334155" fontSize="13" fontWeight="600">
          {title}
        </text>
        {coords.map(([cx, cy], idx) => {
          const x = 144 + cx * 44;
          const y = 34 + cy * 44;
          const f = faces[idx] ?? '';
          const isHl = f === highlight;
          return (
            <g key={idx}>
              <rect
                x={x}
                y={y}
                width="44"
                height="44"
                fill={isHl ? '#EDE9FE' : '#FFFFFF'}
                stroke={isHl ? '#7C3AED' : '#334155'}
                strokeWidth={isHl ? 2.5 : 1.6}
              />
              <text
                x={x + 22}
                y={y + 28}
                textAnchor="middle"
                fill={isHl ? '#6D28D9' : '#0F172A'}
                fontSize="16"
                fontWeight="700"
              >
                {f}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  // spatial_grid (3x3)
  const markedRow = num(data.markedRow, 0);
  const markedCol = num(data.markedCol, 0);
  const opLabel = str(data.opLabel, '');
  return (
    <svg viewBox="0 0 420 205" className="h-auto w-full" role="img" aria-label={title}>
      <rect width="420" height="205" fill="#F8FAFC" rx="8" />
      <text x="210" y="24" textAnchor="middle" fill="#334155" fontSize="12.5" fontWeight="600">
        {title}
      </text>
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => {
          const x = 144 + c * 44;
          const y = 40 + r * 44;
          const marked = r === markedRow && c === markedCol;
          return (
            <rect
              key={`${r}-${c}`}
              x={x}
              y={y}
              width="44"
              height="44"
              fill={marked ? '#7C3AED' : '#FFFFFF'}
              stroke="#475569"
              strokeWidth="1.5"
            />
          );
        })
      )}
      {opLabel && (
        <text x="210" y="192" textAnchor="middle" fill="#5B21B6" fontSize="11.5" fontWeight="600">
          การแปลง: {opLabel}
        </text>
      )}
    </svg>
  );
}

function renderConceptDiagramSvg(data: Record<string, unknown>): React.ReactNode {
  const variant = str(data.variant, 'flow');
  if (variant === 'motion') return renderMotionScene(data);
  if (variant === 'percent_scene') return renderPercentScene(data);
  if (variant === 'photosynthesis' || variant === 'food_chain' || variant === 'water_cycle') {
    return renderNatureScene(data, variant);
  }
  const title = str(data.title, 'แผนภาพช่วยคิด');
  const note = str(data.note, '');

  if (variant === 'compare') {
    const columns = Array.isArray(data.columns)
      ? (data.columns as Array<{ heading: string; lines: string[] }>)
      : [];
    const cols = columns.slice(0, 3);
    const colW = cols.length > 0 ? Math.floor(404 / cols.length) : 404;
    const innerW = colW - 22;
    const headLines = cols.map((c) => wrapLabel(c.heading, innerW, 12).length);
    const bodyLines = cols.map((c) => (c.lines || []).slice(0, 3).reduce((a, l) => a + wrapLabel(l, innerW, 11).length, 0));
    const boxH = 34 + Math.max(...headLines, 1) * 16 + Math.max(...bodyLines, 1) * 16 + 14;
    const H = 42 + boxH + 12 + noteLines(note) * 16 + 6;
    return (
      <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height={H} fill="#F8FAFC" rx="8" />
        <WrappedText x={18} y={26} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
        {cols.map((col, i) => {
          const x = 18 + i * colW;
          let ly = 42 + 22 + headLines[i] * 16 + 12;
          return (
            <g key={i}>
              <rect x={x} y="42" width={colW - 10} height={boxH} rx="8" fill={i % 2 === 0 ? '#E0F2FE' : '#DCFCE7'} stroke={i % 2 === 0 ? '#0284C7' : '#059669'} strokeWidth="1.8" />
              <WrappedText x={x + (colW - 10) / 2} y={64} maxWidth={innerW} fontSize={12} fill="#0F172A" fontWeight="800" text={col.heading} />
              {(col.lines || []).slice(0, 3).map((line, li) => {
                const y = ly; ly += wrapLabel(line, innerW, 11).length * 16;
                return <WrappedText key={li} x={x + (colW - 10) / 2} y={y} maxWidth={innerW} fontSize={11} fill="#334155" text={line} />;
              })}
            </g>
          );
        })}
        {note && <WrappedText x={220} y={42 + boxH + 20} maxWidth={404} fontSize={11.5} fill="#475569" text={note} />}
      </svg>
    );
  }

  if (variant === 'scale') {
    return (
      <svg viewBox="0 0 440 165" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="165" fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        <defs>
          <linearGradient id="conceptScale" x1="0" x2="1">
            <stop offset="0%" stopColor="#FCA5A5" />
            <stop offset="50%" stopColor="#A7F3D0" />
            <stop offset="100%" stopColor="#93C5FD" />
          </linearGradient>
        </defs>
        <rect x="40" y="66" width="360" height="30" rx="6" fill="url(#conceptScale)" stroke="#475569" strokeWidth="1.6" />
        <line x1="220" y1="58" x2="220" y2="104" stroke="#0F172A" strokeWidth="2" />
        <text x="52" y="122" fill="#991B1B" fontSize="12" fontWeight="700">{str(data.leftLabel, 'ซ้าย')}</text>
        <text x="220" y="122" textAnchor="middle" fill="#065F46" fontSize="12" fontWeight="700">{str(data.midLabel, 'กลาง')}</text>
        <text x="388" y="122" textAnchor="end" fill="#1E40AF" fontSize="12" fontWeight="700">{str(data.rightLabel, 'ขวา')}</text>
        {note && <text x="220" y="148" textAnchor="middle" fill="#475569" fontSize="11.5">{note}</text>}
      </svg>
    );
  }

  if (variant === 'force') {
    return (
      <svg viewBox="0 0 440 190" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="190" fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        <line x1="30" y1="150" x2="410" y2="150" stroke="#64748B" strokeWidth="2.4" />
        <rect x="180" y="92" width="80" height="58" rx="6" fill="#E0F2FE" stroke="#0F4C81" strokeWidth="2.2" />
        <text x="220" y="126" textAnchor="middle" fill="#0F172A" fontSize="12" fontWeight="700">{str(data.objectLabel, 'วัตถุ')}</text>
        <line x1="178" y1="112" x2="84" y2="112" stroke="#DC2626" strokeWidth="3" />
        <polygon points="72,112 88,104 88,120" fill="#DC2626" />
        <text x="125" y="100" textAnchor="middle" fill="#DC2626" fontSize="12" fontWeight="700">{str(data.leftLabel, 'แรงซ้าย')}</text>
        <line x1="262" y1="112" x2="356" y2="112" stroke="#059669" strokeWidth="3" />
        <polygon points="368,112 352,104 352,120" fill="#059669" />
        <text x="315" y="100" textAnchor="middle" fill="#059669" fontSize="12" fontWeight="700">{str(data.rightLabel, 'แรงขวา')}</text>
        {note && <text x="220" y="176" textAnchor="middle" fill="#475569" fontSize="11.5">{note}</text>}
      </svg>
    );
  }

  if (variant === 'particles') {
    const boxes = [
      { label: 'ของแข็ง', count: 12, spread: 8 },
      { label: 'ของเหลว', count: 10, spread: 13 },
      { label: 'แก๊ส', count: 7, spread: 20 },
    ];
    return (
      <svg viewBox="0 0 440 190" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="190" fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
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
        {note && <text x="220" y="180" textAnchor="middle" fill="#475569" fontSize="11">{note}</text>}
      </svg>
    );
  }

  if (variant === 'sequence') {
    const items = Array.isArray(data.items) ? (data.items as string[]).slice(0, 5) : [];
    const cells = [...items, '?'];
    const cellW = Math.floor(404 / Math.max(1, cells.length));
    return (
      <svg viewBox="0 0 440 165" className="h-auto w-full" role="img" aria-label={title}>
        <rect width="440" height="165" fill="#F8FAFC" rx="8" />
        <text x="18" y="26" fill="#0F172A" fontSize="13" fontWeight="600">{title}</text>
        {cells.map((cell, i) => {
          const x = 18 + i * cellW;
          const isQ = cell === '?';
          return (
            <g key={i}>
              <rect x={x} y="52" width={cellW - 12} height="52" rx="8" fill={isQ ? '#FEF3C7' : '#E0F2FE'} stroke={isQ ? '#D97706' : '#0284C7'} strokeWidth="1.8" strokeDasharray={isQ ? '5,3' : undefined} />
              <text x={x + (cellW - 12) / 2} y="84" textAnchor="middle" fill="#0F172A" fontSize="14" fontWeight="700">{cell}</text>
              {i < cells.length - 1 && <text x={x + cellW - 6} y="84" textAnchor="middle" fill="#64748B" fontSize="14" fontWeight="700">›</text>}
            </g>
          );
        })}
        {note && <text x="220" y="136" textAnchor="middle" fill="#475569" fontSize="11.5">{note}</text>}
      </svg>
    );
  }

  // flow (default): step boxes, labels wrap inside the box, box grows
  const steps = Array.isArray(data.steps) ? (data.steps as string[]).slice(0, 4) : [];
  const stepW = steps.length > 0 ? Math.floor(404 / steps.length) : 404;
  const innerW = stepW - 24;
  const linesPer = steps.map((st) => wrapLabel(st, innerW, 11.5).length);
  const boxH = Math.max(64, 36 + Math.max(...linesPer, 1) * 16 + 10);
  const H = 50 + boxH + 16 + noteLines(note) * 16 + 8;
  return (
    <svg viewBox={`0 0 440 ${H}`} className="h-auto w-full" role="img" aria-label={title}>
      <rect width="440" height={H} fill="#F8FAFC" rx="8" />
      <WrappedText x={18} y={26} maxWidth={404} fontSize={13} fill="#0F172A" fontWeight="700" anchor="start" text={title} />
      {steps.map((step, i) => {
        const x = 18 + i * stepW;
        const isLast = i === steps.length - 1;
        return (
          <g key={i}>
            <rect x={x} y="44" width={stepW - 14} height={boxH} rx="8" fill={isLast ? '#FEF3C7' : '#E0F2FE'} stroke={isLast ? '#D97706' : '#0284C7'} strokeWidth="1.8" />
            <text x={x + (stepW - 14) / 2} y="66" textAnchor="middle" fill="#64748B" fontSize="10.5" fontWeight="700">ขั้นที่ {i + 1}</text>
            <WrappedText x={x + (stepW - 14) / 2} y={86} maxWidth={innerW} fontSize={11.5} fill="#0F172A" fontWeight="800" text={step} />
            {!isLast && <text x={x + stepW - 7} y={44 + boxH / 2 + 5} textAnchor="middle" fill="#64748B" fontSize="16" fontWeight="700">›</text>}
          </g>
        );
      })}
      {note && <WrappedText x={220} y={50 + boxH + 22} maxWidth={404} fontSize={11.5} fill="#475569" text={note} />}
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
