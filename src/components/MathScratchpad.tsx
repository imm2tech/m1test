import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Grid3X3,
  Keyboard,
  Maximize2,
  Minimize2,
  PenTool,
  Redo2,
  Rows3,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

export type ScratchpadPaperStyle = 'grid' | 'lined' | 'blank';
export type ScratchpadMode = 'draw' | 'type';

export interface ScratchpadPoint {
  x: number;
  y: number;
}

export interface ScratchpadStroke {
  tool: 'pen' | 'eraser';
  color: string;
  width: number;
  points: ScratchpadPoint[];
}

interface ScratchpadPageData {
  strokes: ScratchpadStroke[];
  redoStack: ScratchpadStroke[];
  noteText: string;
  paperStyle: ScratchpadPaperStyle;
}

const MAX_STORED_PAGES = 120;
const pageStore = new Map<string, ScratchpadPageData>();
const storeListeners = new Set<() => void>();

function notifyStoreListeners(): void {
  storeListeners.forEach((fn) => fn());
}

export function isCalculationSubject(subject?: string | null): boolean {
  return subject === 'math' || subject === 'science' || subject === 'aptitude';
}

export function getDefaultPaperStyle(subject?: string | null): ScratchpadPaperStyle {
  return isCalculationSubject(subject) ? 'grid' : 'lined';
}

function getOrCreatePage(questionKey: string, defaultPaper: ScratchpadPaperStyle): ScratchpadPageData {
  const existing = pageStore.get(questionKey);
  if (existing) return existing;
  if (pageStore.size >= MAX_STORED_PAGES) {
    const oldestKey = pageStore.keys().next().value;
    if (oldestKey !== undefined) {
      pageStore.delete(oldestKey);
    }
  }
  const fresh: ScratchpadPageData = {
    strokes: [],
    redoStack: [],
    noteText: '',
    paperStyle: defaultPaper,
  };
  pageStore.set(questionKey, fresh);
  return fresh;
}

export function hasScratchpadContent(questionKey: string): boolean {
  const page = pageStore.get(questionKey);
  if (!page) return false;
  return page.strokes.length > 0 || page.noteText.trim().length > 0;
}

export function useHasScratchpadContent(questionKey: string): boolean {
  const [hasContent, setHasContent] = useState(() => hasScratchpadContent(questionKey));
  useEffect(() => {
    const sync = () => setHasContent(hasScratchpadContent(questionKey));
    sync();
    storeListeners.add(sync);
    return () => {
      storeListeners.delete(sync);
    };
  }, [questionKey]);
  return hasContent;
}

const SUBJECT_HINTS: Record<string, string> = {
  math: 'ตั้งหลักบวก-ลบ-คูณ-หาร ทดเศษส่วน หรือวาดรูปเรขาคณิต (จำรอยทดแยกแต่ละข้ออัตโนมัติ)',
  science: 'ทดสูตรคำนวณ (v=s/t, แรง, ความหนาแน่น, ไฟฟ้า) หรือวาดแผนภาพวงจรและโซ่อาหาร',
  aptitude: 'เขียนลำดับตัวเลข วาดตารางตรรกะ หรือแผนภาพช่วยคิด',
  english: 'จดคำศัพท์ แยกโครงสร้างประโยค หรือตัดตัวเลือกช่วยจำ',
  thai: 'จดใจความสำคัญ แยกชนิดคำ หรือตัดตัวเลือกช่วยคิด',
  social: 'จดลำดับเหตุการณ์ คำสำคัญ หรือสรุปเปรียบเทียบ',
};

const PEN_COLORS: Array<{ id: string; hex: string; label: string; swatchClass: string }> = [
  { id: 'ink', hex: '#0F172A', label: 'ดำ', swatchClass: 'bg-slate-900' },
  { id: 'cobalt', hex: '#0F4C81', label: 'น้ำเงิน', swatchClass: 'bg-[#0F4C81]' },
  { id: 'crimson', hex: '#DC2626', label: 'แดง', swatchClass: 'bg-red-600' },
  { id: 'emerald', hex: '#059669', label: 'เขียว', swatchClass: 'bg-emerald-600' },
];

const STROKE_WIDTHS: Array<{ id: string; size: number; label: string; dotClass: string }> = [
  { id: 'thin', size: 2, label: 'เส้นเล็ก', dotClass: 'h-1.5 w-1.5' },
  { id: 'medium', size: 3.5, label: 'เส้นกลาง', dotClass: 'h-2.5 w-2.5' },
  { id: 'thick', size: 6, label: 'เส้นหนา', dotClass: 'h-3.5 w-3.5' },
];

const QUICK_MATH_SYMBOLS = [
  '+',
  '−',
  '×',
  '÷',
  '=',
  '(',
  ')',
  '²',
  '³',
  '√',
  'π',
  '/',
  '%',
  '°C',
  '→',
] as const;

function drawStrokeOnContext(ctx: CanvasRenderingContext2D, stroke: ScratchpadStroke): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }
  ctx.lineWidth = stroke.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(1, stroke.width / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

export interface ScratchpadToggleButtonProps {
  open: boolean;
  onToggle: () => void;
  questionKey: string;
  subject?: string | null;
  compact?: boolean;
}

export const ScratchpadToggleButton: React.FC<ScratchpadToggleButtonProps> = ({
  open,
  onToggle,
  questionKey,
  subject,
  compact = false,
}) => {
  const hasContent = useHasScratchpadContent(questionKey);
  const isCalc = isCalculationSubject(subject);
  const label = isCalc ? 'กระดาษทด' : 'กระดาษทด / โน้ต';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold transition-colors whitespace-nowrap ${
        compact ? 'min-h-[36px] px-2.5 py-1 text-xs' : 'min-h-[38px] px-3 py-1.5 text-xs'
      } ${
        open
          ? 'border-[#0F4C81] bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
          : isCalc
            ? 'border-sky-300 bg-sky-50 text-[#0F4C81] hover:bg-sky-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      <PenTool className="h-3.5 w-3.5 shrink-0" />
      <span>{open ? 'ซ่อนกระดาษทด' : label}</span>
      {hasContent && !open && (
        <span
          className="h-2 w-2 rounded-full bg-amber-500"
          title="มีรอยทดหรือโน้ตบันทึกไว้ในข้อนี้"
          aria-label="มีรอยทดบันทึกไว้"
        />
      )}
    </button>
  );
};

export interface MathScratchpadProps {
  questionKey: string;
  subject?: string | null;
  onClose?: () => void;
  compact?: boolean;
  className?: string;
}

export const MathScratchpad: React.FC<MathScratchpadProps> = ({
  questionKey,
  subject,
  onClose,
  compact = false,
  className = '',
}) => {
  const defaultPaper = getDefaultPaperStyle(subject);
  const isCalc = isCalculationSubject(subject);
  const hintText =
    (subject && SUBJECT_HINTS[subject]) ||
    'ใช้ทดเลข วาดแผนภาพ หรือจดโน้ตช่วยคิด (บันทึกรอยทดแยกแต่ละข้ออัตโนมัติ)';

  const [mode, setMode] = useState<ScratchpadMode>('draw');
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[1].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(STROKE_WIDTHS[1].size);
  const [expanded, setExpanded] = useState<boolean>(false);

  const [paperStyle, setPaperStyle] = useState<ScratchpadPaperStyle>(
    () => getOrCreatePage(questionKey, defaultPaper).paperStyle
  );
  const [noteText, setNoteText] = useState<string>(
    () => getOrCreatePage(questionKey, defaultPaper).noteText
  );
  const [strokeCount, setStrokeCount] = useState<number>(
    () => getOrCreatePage(questionKey, defaultPaper).strokes.length
  );
  const [redoCount, setRedoCount] = useState<number>(
    () => getOrCreatePage(questionKey, defaultPaper).redoStack.length
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeStrokeRef = useRef<ScratchpadStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const questionKeyRef = useRef<string>(questionKey);
  const defaultPaperRef = useRef<ScratchpadPaperStyle>(defaultPaper);

  questionKeyRef.current = questionKey;
  defaultPaperRef.current = defaultPaper;

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.floor(rect.width));
    const cssHeight = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const targetW = Math.floor(cssWidth * dpr);
    const targetH = Math.floor(cssHeight * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const page = getOrCreatePage(questionKeyRef.current, defaultPaperRef.current);
    for (const s of page.strokes) {
      drawStrokeOnContext(ctx, s);
    }
    if (activeStrokeRef.current) {
      drawStrokeOnContext(ctx, activeStrokeRef.current);
    }
    ctx.restore();
  }, []);

  // Load saved page state whenever questionKey changes
  useEffect(() => {
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    const page = getOrCreatePage(questionKey, defaultPaper);
    setPaperStyle(page.paperStyle);
    setNoteText(page.noteText);
    setStrokeCount(page.strokes.length);
    setRedoCount(page.redoStack.length);
    redrawCanvas();
  }, [questionKey, defaultPaper, redrawCanvas]);

  // Redraw when switching back to draw mode or resizing container / expanding height
  useEffect(() => {
    if (mode !== 'draw') return;
    redrawCanvas();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      redrawCanvas();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [mode, expanded, compact, redrawCanvas]);

  const getLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>): ScratchpadPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;

    const pt = getLocalPoint(e);
    const stroke: ScratchpadStroke = {
      tool,
      color: penColor,
      width: tool === 'eraser' ? 20 : strokeWidth,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getLocalPoint(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
      pts.push(pt);
      redrawCanvas();
    }
  };

  const commitActiveStroke = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e && activePointerIdRef.current !== e.pointerId) return;
    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    if (!stroke || stroke.points.length === 0) return;

    const page = getOrCreatePage(questionKeyRef.current, defaultPaperRef.current);
    page.strokes.push(stroke);
    page.redoStack = [];
    setStrokeCount(page.strokes.length);
    setRedoCount(0);
    redrawCanvas();
    notifyStoreListeners();
  };

  const handleUndo = () => {
    const page = getOrCreatePage(questionKey, defaultPaper);
    const popped = page.strokes.pop();
    if (!popped) return;
    page.redoStack.push(popped);
    setStrokeCount(page.strokes.length);
    setRedoCount(page.redoStack.length);
    redrawCanvas();
    notifyStoreListeners();
  };

  const handleRedo = () => {
    const page = getOrCreatePage(questionKey, defaultPaper);
    const restored = page.redoStack.pop();
    if (!restored) return;
    page.strokes.push(restored);
    setStrokeCount(page.strokes.length);
    setRedoCount(page.redoStack.length);
    redrawCanvas();
    notifyStoreListeners();
  };

  const handleClearCurrent = () => {
    const page = getOrCreatePage(questionKey, defaultPaper);
    if (mode === 'draw') {
      if (page.strokes.length === 0) return;
      page.strokes = [];
      page.redoStack = [];
      setStrokeCount(0);
      setRedoCount(0);
      redrawCanvas();
    } else {
      if (!page.noteText) return;
      page.noteText = '';
      setNoteText('');
    }
    notifyStoreListeners();
  };

  const handlePaperStyleChange = (next: ScratchpadPaperStyle) => {
    const page = getOrCreatePage(questionKey, defaultPaper);
    page.paperStyle = next;
    setPaperStyle(next);
  };

  const handleNoteChange = (nextText: string) => {
    const page = getOrCreatePage(questionKey, defaultPaper);
    page.noteText = nextText;
    setNoteText(nextText);
    notifyStoreListeners();
  };

  const handleInsertSymbol = (sym: string) => {
    const el = textareaRef.current;
    if (!el) {
      handleNoteChange(`${noteText}${sym}`);
      return;
    }
    const start = el.selectionStart ?? noteText.length;
    const end = el.selectionEnd ?? noteText.length;
    const next = `${noteText.slice(0, start)}${sym}${noteText.slice(end)}`;
    handleNoteChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + sym.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const patternId = `scratchpad-pattern-${paperStyle}-${questionKey.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const heightClass = compact
    ? expanded
      ? 'h-[340px]'
      : 'h-[210px]'
    : expanded
      ? 'h-[400px]'
      : 'h-[250px]';

  return (
    <section
      aria-label="กระดาษทดสำหรับคำนวณและจดโน้ต"
      className={`rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden ${className}`}
    >
      {/* Top Header & Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <PenTool className="h-3.5 w-3.5 text-[#0F4C81]" />
            {isCalc ? 'กระดาษทดคำนวณ' : 'กระดาษทด / โน้ตช่วยคิด'}
          </span>

          {/* Mode Segmented Control */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setMode('draw')}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                mode === 'draw'
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              วาดทด
            </button>
            <button
              type="button"
              onClick={() => setMode('type')}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                mode === 'type'
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
              พิมพ์ทดเลข
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Paper Style Switch */}
          {mode === 'draw' && (
            <div
              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
              role="group"
              aria-label="รูปแบบกระดาษ"
            >
              <button
                type="button"
                onClick={() => handlePaperStyleChange('grid')}
                title="กระดาษตาราง (ตั้งหลักเลข)"
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  paperStyle === 'grid'
                    ? 'bg-sky-50 text-[#0F4C81] font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Grid3X3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ตาราง</span>
              </button>
              <button
                type="button"
                onClick={() => handlePaperStyleChange('lined')}
                title="กระดาษเส้นบรรทัด"
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  paperStyle === 'lined'
                    ? 'bg-sky-50 text-[#0F4C81] font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Rows3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">เส้นบรรทัด</span>
              </button>
              <button
                type="button"
                onClick={() => handlePaperStyleChange('blank')}
                title="กระดาษเปล่า"
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  paperStyle === 'blank'
                    ? 'bg-sky-50 text-[#0F4C81] font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Square className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">เปล่า</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'ย่อขนาดกระดาษทด' : 'ขยายขนาดกระดาษทด'}
            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="ซ่อนกระดาษทด"
              className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mode-Specific Toolbar */}
      {mode === 'draw' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Pen Colors */}
            <div className="flex items-center gap-1.5" role="group" aria-label="สีปากกา">
              {PEN_COLORS.map((c) => {
                const active = tool === 'pen' && penColor === c.hex;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setTool('pen');
                      setPenColor(c.hex);
                    }}
                    title={`ปากกาสี${c.label}`}
                    aria-label={`ปากกาสี${c.label}`}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                      active
                        ? 'border-[#0F4C81] bg-sky-50 ring-1 ring-[#0F4C81]'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span className={`h-4 w-4 rounded-full ${c.swatchClass}`} />
                  </button>
                );
              })}
            </div>

            <span className="h-5 w-px bg-slate-200" aria-hidden="true" />

            {/* Stroke Widths */}
            <div className="flex items-center gap-1" role="group" aria-label="ขนาดเส้น">
              {STROKE_WIDTHS.map((w) => {
                const active = tool === 'pen' && strokeWidth === w.size;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setTool('pen');
                      setStrokeWidth(w.size);
                    }}
                    title={w.label}
                    aria-label={w.label}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                      active
                        ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`rounded-full bg-current ${w.dotClass}`} />
                  </button>
                );
              })}
            </div>

            <span className="h-5 w-px bg-slate-200" aria-hidden="true" />

            {/* Eraser */}
            <button
              type="button"
              onClick={() => setTool((t) => (t === 'eraser' ? 'pen' : 'eraser'))}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                tool === 'eraser'
                  ? 'border-amber-400 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Eraser className="h-3.5 w-3.5" />
              ยางลบ
            </button>
          </div>

          {/* Undo / Redo / Clear */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={strokeCount === 0}
              title="ย้อนกลับ 1 เส้น"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">ย้อนกลับ</span>
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoCount === 0}
              title="ทำซ้ำ"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClearCurrent}
              disabled={strokeCount === 0}
              title="ล้างหน้ากระดาษทดข้อนี้"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              ล้างหน้า
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="ปุ่มเครื่องหมายคำนวณ">
            {QUICK_MATH_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => handleInsertSymbol(sym)}
                className="min-h-[32px] min-w-[32px] rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-bold text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50 hover:text-[#0F4C81]"
              >
                {sym}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleClearCurrent}
            disabled={!noteText}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            ล้างโน้ต
          </button>
        </div>
      )}

      {/* Workspace Body */}
      {mode === 'draw' ? (
        <div
          ref={containerRef}
          className={`relative w-full ${heightClass} bg-[#FFFEFA] select-none overflow-hidden`}
        >
          {/* Crisp SVG Paper Layer underneath transparent canvas so erasing never erases grid lines */}
          {paperStyle !== 'blank' && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <defs>
                {paperStyle === 'grid' ? (
                  <pattern
                    id={patternId}
                    width="24"
                    height="24"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 24 0 L 0 0 0 24"
                      fill="none"
                      stroke="#CBD5E1"
                      strokeWidth="0.75"
                      strokeOpacity="0.65"
                    />
                  </pattern>
                ) : (
                  <pattern
                    id={patternId}
                    width="28"
                    height="28"
                    patternUnits="userSpaceOnUse"
                  >
                    <line
                      x1="0"
                      y1="27.5"
                      x2="28"
                      y2="27.5"
                      stroke="#CBD5E1"
                      strokeWidth="0.85"
                      strokeOpacity="0.75"
                    />
                  </pattern>
                )}
              </defs>
              <rect width="100%" height="100%" fill={`url(#${patternId})`} />
              {paperStyle === 'lined' && (
                <line
                  x1="36"
                  y1="0"
                  x2="36"
                  y2="100%"
                  stroke="#FCA5A5"
                  strokeWidth="1"
                  strokeOpacity="0.55"
                />
              )}
            </svg>
          )}

          {strokeCount === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center">
              <p className="max-w-sm text-xs text-slate-400">
                ใช้นิ้ว ปากกา Stylus หรือเมาส์เขียนทดตรงนี้ได้เลย
              </p>
            </div>
          )}

          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={commitActiveStroke}
            onPointerCancel={commitActiveStroke}
            className={`relative z-10 block h-full w-full touch-none ${
              tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair'
            }`}
          />
        </div>
      ) : (
        <div className={`w-full ${heightClass} bg-[#FFFEFA] p-3`}>
          <textarea
            ref={textareaRef}
            value={noteText}
            onChange={(e) => handleNoteChange(e.target.value)}
            onCopy={(e) => e.stopPropagation()}
            onCut={(e) => e.stopPropagation()}
            placeholder={
              isCalc
                ? 'พิมพ์วิธีคิดทีละบรรทัด เช่น\n  125 × 4 = 500\n  v = s / t = 120 / 2 = 60 km/h'
                : 'จดคำศัพท์ แยกส่วนประโยค หรือตัดช้อยส์ช่วยคิด...'
            }
            className="h-full w-full resize-none rounded-lg border border-slate-200 bg-white p-3 font-mono text-sm leading-relaxed text-slate-900 select-text focus:border-[#0F4C81] focus:outline-none"
          />
        </div>
      )}

      {/* Subtle Footer Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
        <span>{hintText}</span>
        {mode === 'draw' && (
          <span className="font-mono tabular-nums text-slate-400">
            {strokeCount > 0 ? `บันทึกแล้ว ${strokeCount} เส้น` : 'หน้ากระดาษว่าง'}
          </span>
        )}
      </div>
    </section>
  );
};
