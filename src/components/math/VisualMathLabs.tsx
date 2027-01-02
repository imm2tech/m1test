import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Grid3X3,
  Lightbulb,
  PieChart,
  RotateCcw,
  Scale,
  Sparkles,
} from 'lucide-react';
import {
  playCoinCollect,
  playCorrectChime as playCorrectAnswer,
  playVictoryFanfare,
  playWrongBuzz as playWrongAnswer,
} from '../../lib/gameSoundFx';
import type { MathVisualLabId } from '../../lib/mathFunLabTypes';
import { createSeededRng, rngInt, rngPick, shuffleWithRng, visualLabStatusLabel } from '../../lib/visualLabDaily';

export interface VisualLabCheckOutcome {
  isCorrect: boolean;
  firstCorrect: boolean;
  cleared: boolean;
  detail?: Record<string, unknown>;
  state?: Record<string, unknown>;
  explanationTh?: string;
}

export interface VisualLabInitialAnswer {
  firstCorrect: boolean;
  attempts: number;
  cleared: boolean;
  state?: Record<string, unknown>;
}

interface SingleLabProps {
  alreadyPassed: boolean;
  todayPassed?: boolean;
  dailySeed?: string;
  saving: boolean;
  missionCount?: number;
  /** Server-issued missions (answer keys stripped); falls back to local builders. */
  serverMissions?: Array<Record<string, unknown> & { id: number }>;
  /** Locked first answers restored from the server session after refresh. */
  initialAnswers?: Record<string, VisualLabInitialAnswer>;
  /** Server check: first check/action locks the score for that mission. */
  onCheckMission?: (missionId: number, answer: unknown) => Promise<VisualLabCheckOutcome>;
  onCompleteLab: (labId: MathVisualLabId, challengesCleared: number) => Promise<void>;
}

function initialClearedIds(
  missions: Array<{ id: number }>,
  initialAnswers?: Record<string, VisualLabInitialAnswer>
): number[] {
  return missions.filter((m) => initialAnswers?.[String(m.id)]?.cleared).map((m) => m.id);
}

function firstUnclearedIndex(
  missions: Array<{ id: number }>,
  initialAnswers?: Record<string, VisualLabInitialAnswer>
): number {
  const idx = missions.findIndex((m) => !initialAnswers?.[String(m.id)]?.cleared);
  return idx >= 0 ? idx : 0;
}

/* ============================================================================
 * LAB 1: EQUATION BALANCE SCALE (ตาชั่งสมการ)
 * ============================================================================ */

interface BalanceLevel {
  id: number;
  titleTh: string;
  initialXCount: number;
  initialLeftConst: number;
  initialRightConst: number;
  targetX?: number;
  tipTh: string;
}

const BASE_BALANCE_LEVELS: BalanceLevel[] = [
  {
    id: 1,
    titleTh: 'ภารกิจที่ 1/3 · ลบน้ำหนักออกทั้งสองฝั่ง',
    initialXCount: 1,
    initialLeftConst: 3,
    initialRightConst: 9,
    targetX: 6,
    tipTh: 'ฝั่งซ้ายมีตุ้มน้ำหนักเพิ่มอยู่ อยากให้เหลือ x เดียว ให้เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่ง!',
  },
  {
    id: 2,
    titleTh: 'ภารกิจที่ 2/3 · ลบก่อน แล้วแบ่งกลุ่มเท่า ๆ กัน',
    initialXCount: 2,
    initialLeftConst: 4,
    initialRightConst: 12,
    targetX: 4,
    tipTh: 'ขั้นที่ 1 เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่งก่อน จากนั้นแบ่งทั้งสองฝั่งเป็นกลุ่มเท่า ๆ กันตามจำนวนกล่อง x',
  },
  {
    id: 3,
    titleTh: 'ภารกิจที่ 3/3 · ลบก่อน แล้วแบ่งกลุ่มเท่า ๆ กัน',
    initialXCount: 3,
    initialLeftConst: 6,
    initialRightConst: 21,
    targetX: 5,
    tipTh: 'เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่งก่อน แล้วแบ่งทั้งสองฝั่งเป็นกลุ่มเท่า ๆ กันตามจำนวนกล่อง x',
  },
];


/**
 * ตัวเลือกการกระทำของตาชั่งสมการต้องสร้างจากโจทย์จริงเสมอ
 * ขั้นลบ: คำตอบถูกคือตุ้มน้ำหนักที่เหลือฝั่งซ้าย (initialLeftConst หรือค่าหลังลบไปบางส่วน)
 * ขั้นแบ่ง: คำตอบถูกคือจำนวนกล่อง x ปัจจุบัน (สัมประสิทธิ์)
 * ตัวลวงเป็นค่าใกล้เคียง ไม่ซ้ำ และสุ่มตำแหน่งแบบ deterministic ตาม seed+สถานะ
 * จึงไม่เฉลยด้วยตำแหน่งเดิมทุกข้อและไม่เปลี่ยนตำแหน่งเมื่อ render ซ้ำ
 */
export function buildBalanceActionChoices(correct: number, seed: string, extraCandidates: number[] = []): number[] {
  if (!Number.isInteger(correct) || correct <= 0) return [];
  const rng = createSeededRng(seed);
  const pool = [correct - 2, correct - 1, correct + 1, correct + 2, correct + 3, ...extraCandidates]
    .filter((v, i, arr) => Number.isInteger(v) && v > 0 && v !== correct && arr.indexOf(v) === i);
  const distractors = shuffleWithRng(rng, pool).slice(0, 2);
  return shuffleWithRng(rng, [correct, ...distractors]);
}

export const EquationBalanceLab: React.FC<SingleLabProps> = ({
  alreadyPassed,
  todayPassed,
  dailySeed,
  saving,
  missionCount,
  serverMissions,
  initialAnswers,
  onCheckMission,
  onCompleteLab,
}) => {
  const BALANCE_LEVELS = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as BalanceLevel[])
        : buildBalanceLevels(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [levelIdx, setLevelIdx] = useState(() => firstUnclearedIndex(BALANCE_LEVELS, initialAnswers));
  const level = BALANCE_LEVELS[levelIdx];
  const restoredState = initialAnswers?.[String(level.id)]?.state;
  const [xCount, setXCount] = useState(() =>
    typeof restoredState?.xCount === 'number' ? restoredState.xCount : level.initialXCount
  );
  const [leftConst, setLeftConst] = useState(() =>
    typeof restoredState?.leftConst === 'number' ? restoredState.leftConst : level.initialLeftConst
  );
  const [rightConst, setRightConst] = useState(() =>
    typeof restoredState?.rightConst === 'number' ? restoredState.rightConst : level.initialRightConst
  );
  const [stepsLog, setStepsLog] = useState<string[]>([
    `${level.initialXCount === 1 ? 'x' : `${level.initialXCount}x`} + ${level.initialLeftConst} = ${level.initialRightConst}`,
  ]);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'success' | 'warn'; text: string } | null>(null);
  const [clearedLevels, setClearedLevels] = useState<number[]>(() =>
    initialClearedIds(BALANCE_LEVELS, initialAnswers)
  );
  const [checking, setChecking] = useState(false);

  const formatEq = (xc: number, lc: number, rc: number) => {
    const xPart = xc === 1 ? 'x' : `${xc}x`;
    const leftStr = lc > 0 ? `${xPart} + ${lc}` : xPart;
    return `${leftStr} = ${rc}`;
  };

  const resetToLevel = (idx: number) => {
    const lv = BALANCE_LEVELS[idx];
    setLevelIdx(idx);
    const restored = initialAnswers?.[String(lv.id)]?.state;
    setXCount(typeof restored?.xCount === 'number' ? restored.xCount : lv.initialXCount);
    setLeftConst(typeof restored?.leftConst === 'number' ? restored.leftConst : lv.initialLeftConst);
    setRightConst(typeof restored?.rightConst === 'number' ? restored.rightConst : lv.initialRightConst);
    setStepsLog([formatEq(lv.initialXCount, lv.initialLeftConst, lv.initialRightConst)]);
    setFeedback(null);
  };

  const restartLevel = () => {
    resetToLevel(levelIdx);
    if (onCheckMission) {
      void onCheckMission(level.id, { action: 'reset' }).catch(() => undefined);
    }
  };

  const isSolvedNow =
    clearedLevels.includes(level.id) ||
    (xCount === 1 && leftConst === 0 && level.targetX !== undefined && rightConst === level.targetX);

  const markCleared = (nextR: number) => {
    playCorrectAnswer();
    setFeedback({
      kind: 'success',
      text: `เยี่ยมมาก! ตาชั่งสมดุลพอดี ได้คำตอบ x = ${nextR}`,
    });
    setClearedLevels((prev) => {
      const merged = prev.includes(level.id) ? prev : [...prev, level.id];
      if (merged.length >= BALANCE_LEVELS.length) {
        playVictoryFanfare();
        void onCompleteLab('balance_scale', merged.length);
      }
      return merged;
    });
  };

  const checkSolvedTransition = (nextX: number, nextL: number, nextR: number) => {
    if (nextX === 1 && nextL === 0 && nextR === level.targetX) {
      markCleared(nextR);
    }
  };

  // Server mode: every action is judged server-side; the first action
  // locks the mission score, the returned state is authoritative.
  const applyServerAction = async (action: 'subtract' | 'divide', amount: number) => {
    if (!onCheckMission || checking || isSolvedNow) return;
    setChecking(true);
    try {
      const result = await onCheckMission(level.id, { action, amount });
      const st = result.state;
      const nextX = typeof st?.xCount === 'number' ? st.xCount : xCount;
      const nextL = typeof st?.leftConst === 'number' ? st.leftConst : leftConst;
      const nextR = typeof st?.rightConst === 'number' ? st.rightConst : rightConst;
      const valid = result.detail?.valid === true;
      if (valid) {
        playCoinCollect();
        setXCount(nextX);
        setLeftConst(nextL);
        setRightConst(nextR);
        setStepsLog((prev) => [
          ...prev,
          action === 'subtract'
            ? `ถอด ${amount} ทั้งสองฝั่ง → ${formatEq(nextX, nextL, nextR)}`
            : `แบ่ง ${amount} ส่วนทั้งสองฝั่ง → ${formatEq(nextX, nextL, nextR)}`,
        ]);
        setFeedback({
          kind: 'info',
          text:
            action === 'subtract'
              ? `เอา ${amount} ออกทั้งซ้ายและขวา ตาชั่งยังสมดุลเท่ากัน!`
              : `แบ่งทั้งสองฝั่งออกเป็น ${amount} กองเท่าๆ กันเรียบร้อย!`,
        });
      } else {
        playWrongAnswer();
        setFeedback({
          kind: 'warn',
          text:
            action === 'subtract'
              ? `ตุ้มน้ำหนักฝั่งซ้ายเหลือ ${leftConst} หน่วย ไม่พอถอดออก ${amount} หน่วย ลองใช้ตัวเลขที่น้อยกว่าหรือกดแบ่งส่วนดูนะครับ`
              : leftConst > 0
                ? `ยังมีตัวเลข +${leftConst} อยู่ฝั่งซ้าย แนะนำให้ถอดตุ้มน้ำหนักฝั่งซ้ายออกให้หมดก่อน แล้วค่อยแบ่งกลุ่ม x นะครับ`
                : `ไม่สามารถแบ่ง ${xCount}x และ ${rightConst} ออกเป็น ${amount} กองเท่าๆ กันได้ ลองเลือกตัวหารที่ตรงกับจำนวนกล่อง x ดูนะครับ`,
        });
      }
      if (result.cleared) markCleared(nextR);
    } catch (err) {
      setFeedback({
        kind: 'warn',
        text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleSubtractBoth = (amount: number) => {
    if (onCheckMission) {
      void applyServerAction('subtract', amount);
      return;
    }
    if (isSolvedNow) return;
    if (leftConst < amount || rightConst < amount) {
      playWrongAnswer();
      setFeedback({
        kind: 'warn',
        text: `ตุ้มน้ำหนักฝั่งซ้ายเหลือ ${leftConst} หน่วย ไม่พอถอดออก ${amount} หน่วย ลองใช้ตัวเลขที่น้อยกว่าหรือกดแบ่งส่วนดูนะครับ`,
      });
      return;
    }
    const nextL = leftConst - amount;
    const nextR = rightConst - amount;
    playCoinCollect();
    setLeftConst(nextL);
    setRightConst(nextR);
    setStepsLog((prev) => [
      ...prev,
      `ถอด ${amount} ทั้งสองฝั่ง → ${formatEq(xCount, nextL, nextR)}`,
    ]);
    setFeedback({
      kind: 'info',
      text: `เอา ${amount} ออกทั้งซ้ายและขวา ตาชั่งยังสมดุลเท่ากัน!`,
    });
    checkSolvedTransition(xCount, nextL, nextR);
  };

  const handleDivideBoth = (divisor: number) => {
    if (onCheckMission) {
      void applyServerAction('divide', divisor);
      return;
    }
    if (isSolvedNow) return;
    if (leftConst > 0) {
      playWrongAnswer();
      setFeedback({
        kind: 'warn',
        text: `ยังมีตัวเลข +${leftConst} อยู่ฝั่งซ้าย แนะนำให้ถอดตุ้มน้ำหนักฝั่งซ้ายออกให้หมดก่อน แล้วค่อยแบ่งกลุ่ม x นะครับ`,
      });
      return;
    }
    if (xCount % divisor !== 0 || rightConst % divisor !== 0) {
      playWrongAnswer();
      setFeedback({
        kind: 'warn',
        text: `ไม่สามารถแบ่ง ${xCount}x และ ${rightConst} ออกเป็น ${divisor} กองเท่าๆ กันได้ ลองเลือกตัวหารที่ตรงกับจำนวนกล่อง x ดูนะครับ`,
      });
      return;
    }
    const nextX = xCount / divisor;
    const nextR = rightConst / divisor;
    playCoinCollect();
    setXCount(nextX);
    setRightConst(nextR);
    setStepsLog((prev) => [
      ...prev,
      `แบ่ง ${divisor} ส่วนทั้งสองฝั่ง → ${formatEq(nextX, leftConst, nextR)}`,
    ]);
    setFeedback({
      kind: 'info',
      text: `แบ่งทั้งสองฝั่งออกเป็น ${divisor} กองเท่าๆ กันเรียบร้อย!`,
    });
    checkSolvedTransition(nextX, leftConst, nextR);
  };

  const allCleared = clearedLevels.length >= BALANCE_LEVELS.length;
  const subtractChoices = useMemo(
    () => buildBalanceActionChoices(leftConst, `${dailySeed || ''}|balance-subtract|${level.id}|${level.initialXCount}|${level.initialLeftConst}|${leftConst}`, [xCount, level.targetX ?? 0]),
    [dailySeed, level.id, level.initialXCount, level.initialLeftConst, level.targetX, leftConst, xCount],
  );
  const divideChoices = useMemo(
    () => buildBalanceActionChoices(xCount, `${dailySeed || ''}|balance-divide|${level.id}|${level.initialXCount}|${level.initialLeftConst}|${xCount}`, [level.initialLeftConst, level.targetX ?? 0]),
    [dailySeed, level.id, level.initialXCount, level.initialLeftConst, level.targetX, xCount],
  );

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Left: Interactive Visual Stage */}
      <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <div className="text-xs font-medium text-slate-500">
              ห้องทดลองที่ 1 · ตาชั่งสมการ · {level.titleTh}
            </div>
            <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold text-[#0F4C81] tabular-nums">
              {formatEq(xCount, leftConst, rightConst)}
            </div>
          </div>
          <div className="text-xs font-semibold text-slate-600 tabular-nums">
            ข้อที่ {levelIdx + 1}/{BALANCE_LEVELS.length} · ชุดวันนี้ผ่านแล้ว {clearedLevels.length}/{BALANCE_LEVELS.length} ภารกิจ{alreadyPassed ? ` · ${visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}` : ''}
          </div>
        </div>

        {/* SVG Balance Beam */}
        <div className="mt-5 rounded-xl bg-slate-50 border border-slate-200/80 p-4">
          <svg
            viewBox="0 0 560 250"
            className="w-full h-auto max-h-[260px]"
            role="img"
            aria-label={`ตาชั่งสมการแสดง ${formatEq(xCount, leftConst, rightConst)}`}
          >
            {/* Base & Fulcrum */}
            <rect x="210" y="222" width="140" height="16" rx="6" fill="#334155" />
            <polygon points="280,174 248,222 312,222" fill="#475569" />

            {/* Equal sign indicator (well above beam & pans) */}
            <rect x="256" y="42" width="48" height="32" rx="8" fill={isSolvedNow ? '#059669' : '#0F4C81'} />
            <text
              x="280"
              y="64"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="20"
              fontWeight="700"
              fontFamily="monospace"
            >
              =
            </text>

            {/* Balance Beam (sits cleanly BELOW the pan plates — zero box overlap) */}
            <rect x="76" y="168" width="408" height="12" rx="6" fill="#1E293B" />
            <circle cx="280" cy="174" r="10" fill="#0F4C81" stroke="#FFFFFF" strokeWidth="3" />

            {/* Left Pan Support & Pan Plate */}
            <line x1="145" y1="154" x2="145" y2="170" stroke="#64748B" strokeWidth="6" />
            <rect x="44" y="144" width="202" height="12" rx="6" fill="#0F4C81" />

            {/* Right Pan Support & Pan Plate */}
            <line x1="415" y1="154" x2="415" y2="170" stroke="#64748B" strokeWidth="6" />
            <rect x="314" y="144" width="202" height="12" rx="6" fill="#0F4C81" />

            {/* Left Pan Items: dynamically sized x boxes + optional +leftConst (never overlap) */}
            {(() => {
              const hasConst = leftConst > 0;
              const gap = 6;
              const constW = hasConst ? 48 : 0;
              const availW = 190 - (hasConst ? constW + gap : 0);
              const maxBoxW = 40;
              const boxW = Math.max(24, Math.min(maxBoxW, Math.floor((availW - gap * Math.max(0, xCount - 1)) / Math.max(1, xCount))));
              const totalContentW = xCount * boxW + Math.max(0, xCount - 1) * gap + (hasConst ? gap + constW : 0);
              const startX = 145 - totalContentW / 2;
              return (
                <>
                  {Array.from({ length: xCount }).map((_, idx) => {
                    const bx = startX + idx * (boxW + gap);
                    return (
                      <g key={`x-${idx}`}>
                        <rect
                          x={bx}
                          y={96}
                          width={boxW}
                          height="46"
                          rx="8"
                          fill={isSolvedNow ? '#059669' : '#0284C7'}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                        />
                        <text
                          x={bx + boxW / 2}
                          y={125}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize={boxW >= 32 ? 18 : 14}
                          fontWeight="700"
                          fontFamily="monospace"
                        >
                          x
                        </text>
                      </g>
                    );
                  })}
                  {hasConst && (() => {
                    const cx = startX + xCount * (boxW + gap);
                    return (
                      <g>
                        <rect
                          x={cx}
                          y={104}
                          width={constW}
                          height="38"
                          rx="7"
                          fill="#D97706"
                          stroke="#FFFFFF"
                          strokeWidth="2"
                        />
                        <text
                          x={cx + constW / 2}
                          y={129}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize="14"
                          fontWeight="700"
                          fontFamily="monospace"
                        >
                          +{leftConst}
                        </text>
                      </g>
                    );
                  })()}
                </>
              );
            })()}

            {/* Right Pan Items: numeric block resting cleanly on top of right pan */}
            <g>
              <rect
                x="361"
                y={90}
                width="108"
                height="52"
                rx="10"
                fill={isSolvedNow ? '#059669' : '#F59E0B'}
                stroke="#FFFFFF"
                strokeWidth="2.5"
              />
              <text
                x="415"
                y="124"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="24"
                fontWeight="700"
                fontFamily="monospace"
              >
                {rightConst}
              </text>
            </g>

            {/* Labels (cleanly below the beam at y=168..180) */}
            <text x="145" y="206" textAnchor="middle" fill="#475569" fontSize="13" fontWeight="600">
              ฝั่งซ้าย ({leftConst > 0 ? `${xCount === 1 ? 'x' : `${xCount}x`} + ${leftConst}` : xCount === 1 ? 'x' : `${xCount}x`})
            </text>
            <text x="415" y="206" textAnchor="middle" fill="#475569" fontSize="13" fontWeight="600">
              ฝั่งขวา ({rightConst} หน่วย)
            </text>
          </svg>
        </div>

        {/* Step-by-Step Transformation Trace */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="text-xs font-semibold text-slate-700 mb-2">
            ลำดับการแก้สมการที่คุณทำ:
          </div>
          <ol className="space-y-1 text-xs font-mono text-slate-700 tabular-nums">
            {stepsLog.map((line, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="text-slate-400">{i + 1}.</span>
                <span className={i === stepsLog.length - 1 ? 'font-bold text-[#0F4C81]' : ''}>
                  {line}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Right: Control & Concept Deck */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Scale className="h-4 w-4 text-[#0F4C81]" />
            <span>เลือกการกระทำกับตาชั่งทั้งสองฝั่ง</span>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">{level.tipTh}</p>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-700">1. ถอดตุ้มน้ำหนักเท่ากันทั้งสองฝั่ง</div>
            <div className="grid grid-cols-3 gap-2">
              {subtractChoices.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={isSolvedNow || leftConst === 0}
                  onClick={() => handleSubtractBoth(amt)}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50 hover:text-[#0F4C81] disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  ลบ {amt} (−{amt})
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="text-xs font-semibold text-slate-700">2. แบ่งกลุ่มเท่าๆ กันทั้งสองฝั่ง</div>
            <div className="grid grid-cols-3 gap-2">
              {divideChoices.map((divisor) => (
                <button
                  key={divisor}
                  type="button"
                  disabled={isSolvedNow || xCount === 1}
                  onClick={() => handleDivideBoth(divisor)}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50 hover:text-[#0F4C81] disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  {divisor === 2 ? 'แบ่งครึ่ง (÷2)' : `แบ่ง ${divisor} ส่วน (÷${divisor})`}
                </button>
              ))}
            </div>
            {xCount === 1 && <p className="text-xs text-slate-500">เหลือ x เดียวแล้ว ไม่ต้องแบ่งกลุ่มอีก</p>}
            {leftConst === 0 && <p className="text-xs text-slate-500">เอาตุ้มน้ำหนักฝั่งซ้ายออกหมดแล้ว ขั้นต่อไปคือแบ่งกลุ่ม x</p>}
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : feedback.kind === 'warn'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={restartLevel}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              เริ่มโจทย์นี้ใหม่
            </button>

            {isSolvedNow && levelIdx < BALANCE_LEVELS.length - 1 && (
              <button
                type="button"
                onClick={() => resetToLevel(levelIdx + 1)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                ไปภารกิจถัดไป ({levelIdx + 2}/{BALANCE_LEVELS.length})
              </button>
            )}
          </div>

          {(allCleared) && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                {saving
                  ? 'กำลังบันทึกผลผ่านห้องทดลองตาชั่งสมการ...'
                  : 'ผ่านห้องทดลองตาชั่งสมการครบทุกภารกิจเรียบร้อยแล้ว!'}
              </span>
            </div>
          )}
        </div>

        {/* Mission Selector */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1 max-h-32 overflow-y-auto">
          {BALANCE_LEVELS.map((lv, i) => {
            const done = clearedLevels.includes(lv.id);
            return (
              <button
                key={lv.id}
                type="button"
                onClick={() => resetToLevel(i)}
                className={`flex-1 min-h-[38px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  levelIdx === i
                    ? 'bg-white text-[#0F4C81] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                โจทย์ {lv.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * LAB 2: FRACTION & PERCENT PIZZA KITCHEN (ร้านพิซซ่าเศษส่วน & ร้อยละ)
 * ============================================================================ */

interface PizzaOrder {
  id: number;
  customerTitleTh: string;
  orderPromptTh: string;
  totalSlices: number;
  targetSlices?: number;
  tipTh: string;
}

const BASE_PIZZA_ORDERS: PizzaOrder[] = [
  {
    id: 1,
    customerTitleTh: 'ออเดอร์ที่ 1/3 · พิซซ่าครึ่งถาด',
    orderPromptTh: 'ลูกค้าสั่งพิซซ่าหน้าเปปเปอโรนี "1/2 ถาด" (หรือ 50%) จากถาด 8 ชิ้น',
    totalSlices: 8,
    targetSlices: 4,
    tipTh: 'ครึ่งหนึ่งของถาดคือการแบ่งชิ้นทั้งหมดออกเป็นสองส่วนเท่า ๆ กัน ลองคิดว่าต้องแบ่งจำนวนชิ้นทั้งหมดด้วยเท่าไร แล้วจึงกดเลือกชิ้นพิซซ่า',
  },
  {
    id: 2,
    customerTitleTh: 'ออเดอร์ที่ 2/3 · สามในสี่ของถาด',
    orderPromptTh: 'ลูกค้าสั่งพิซซ่า "3/4 ถาด" (หรือ 75%) จากถาด 8 ชิ้น',
    totalSlices: 8,
    targetSlices: 6,
    tipTh: 'สามในสี่ของถาดคิดเป็นขั้น ๆ ได้: หาว่าหนึ่งในสี่ของถาดคือกี่ชิ้นก่อน แล้วจึงรวมสามส่วนแบบนั้นเข้าด้วยกัน',
  },
  {
    id: 3,
    customerTitleTh: 'ออเดอร์ที่ 3/3 · ออเดอร์ร้อยละ 30%',
    orderPromptTh: 'ลูกค้าสั่งพิซซ่า "30% ของถาด" จากถาดขนาด 10 ชิ้น',
    totalSlices: 10,
    targetSlices: 3,
    tipTh: 'ถาดนี้มีสิบชิ้น แต่ละชิ้นคิดเป็นร้อยละเท่า ๆ กัน ลองคิดว่าแต่ละชิ้นเป็นกี่เปอร์เซ็นต์ แล้วต้องใช้กี่ชิ้นจึงครบตามออเดอร์',
  },
];

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export const PizzaFractionLab: React.FC<SingleLabProps> = ({
  alreadyPassed,
  todayPassed,
  dailySeed,
  saving,
  missionCount,
  serverMissions,
  initialAnswers,
  onCheckMission,
  onCompleteLab,
}) => {
  const PIZZA_ORDERS = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as PizzaOrder[])
        : buildPizzaOrders(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [orderIdx, setOrderIdx] = useState(() => firstUnclearedIndex(PIZZA_ORDERS, initialAnswers));
  const order = PIZZA_ORDERS[orderIdx];
  const [selectedSlices, setSelectedSlices] = useState<number[]>([]);
  const [clearedOrders, setClearedOrders] = useState<number[]>(() =>
    initialClearedIds(PIZZA_ORDERS, initialAnswers)
  );
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn'; text: string } | null>(null);

  const count = selectedSlices.length;
  const pct = Math.round((count / order.totalSlices) * 1000) / 10;
  const decimalStr = (count / order.totalSlices).toFixed(2);
  const divisor = gcd(count, order.totalSlices);
  const simplifiedStr =
    count === 0 ? '0' : count === order.totalSlices ? '1 (เต็มถาด)' : `${count / divisor}/${order.totalSlices / divisor}`;

  const switchOrder = (idx: number) => {
    setOrderIdx(idx);
    setSelectedSlices([]);
    setFeedback(null);
  };

  const toggleSlice = (sliceIndex: number) => {
    playCoinCollect();
    setFeedback(null);
    setSelectedSlices((prev) =>
      prev.includes(sliceIndex) ? prev.filter((i) => i !== sliceIndex) : [...prev, sliceIndex]
    );
  };

  const handleServe = async () => {
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(order.id, { selectedSlices });
        if (result.cleared) {
          playCorrectAnswer();
          setFeedback({
            kind: 'success',
            text: `เสิร์ฟตรงเป๊ะ! ${count}/${order.totalSlices} = ${simplifiedStr} = ${pct}% ลูกค้าประทับใจมาก`,
          });
          setClearedOrders((prev) => {
            const merged = prev.includes(order.id) ? prev : [...prev, order.id];
            if (merged.length >= PIZZA_ORDERS.length) {
              playVictoryFanfare();
              void onCompleteLab('pizza_fraction', merged.length);
            }
            return merged;
          });
        } else {
          playWrongAnswer();
          const direction = result.detail?.direction;
          setFeedback({
            kind: 'warn',
            text:
              direction === 'low'
                ? `ตอนนี้เลือก ${count}/${order.totalSlices} (${pct}%) ยังน้อยไป ลองเพิ่มทีละชิ้นแล้วเทียบร้อยละกับออเดอร์ดูนะครับ`
                : `ตอนนี้เลือก ${count}/${order.totalSlices} (${pct}%) เกินออเดอร์ไปแล้ว กดที่ชิ้นสีส้มเพื่อเอาออกทีละชิ้นได้เลย`,
          });
        }
      } catch (err) {
        setFeedback({
          kind: 'warn',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
      } finally {
        setChecking(false);
      }
      return;
    }
    if (count === order.targetSlices) {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `เสิร์ฟตรงเป๊ะ! ${count}/${order.totalSlices} = ${simplifiedStr} = ${pct}% ลูกค้าประทับใจมาก`,
      });
      setClearedOrders((prev) => {
        const merged = prev.includes(order.id) ? prev : [...prev, order.id];
        if (merged.length >= PIZZA_ORDERS.length) {
          playVictoryFanfare();
          void onCompleteLab('pizza_fraction', merged.length);
        }
        return merged;
      });
    } else {
      playWrongAnswer();
      const diff = (order.targetSlices ?? 0) - count;
      setFeedback({
        kind: 'warn',
        text:
          diff > 0
            ? `ตอนนี้เลือก ${count}/${order.totalSlices} (${pct}%) ยังน้อยไป ลองเพิ่มทีละชิ้นแล้วเทียบร้อยละกับออเดอร์ดูนะครับ`
            : `ตอนนี้เลือก ${count}/${order.totalSlices} (${pct}%) เกินออเดอร์ไปแล้ว กดที่ชิ้นสีส้มเพื่อเอาออกทีละชิ้นได้เลย`,
      });
    }
  };

  const slicePaths = useMemo(() => {
    const cx = 140;
    const cy = 140;
    const r = 112;
    const n = order.totalSlices;
    return Array.from({ length: n }).map((_, i) => {
      const startAngle = (i * 2 * Math.PI) / n - Math.PI / 2;
      const endAngle = ((i + 1) * 2 * Math.PI) / n - Math.PI / 2;
      const x1 = cx + r * Math.cos(startAngle);
      const y1 = cy + r * Math.sin(startAngle);
      const x2 = cx + r * Math.cos(endAngle);
      const y2 = cy + r * Math.sin(endAngle);
      const midAngle = (startAngle + endAngle) / 2;
      const lx = cx + r * 0.72 * Math.cos(midAngle);
      const ly = cy + r * 0.72 * Math.sin(midAngle);
      const px = cx + r * 0.42 * Math.cos(midAngle);
      const py = cy + r * 0.42 * Math.sin(midAngle);
      const d = `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
      return { i, d, lx, ly, px, py };
    });
  }, [order.totalSlices]);

  const isCurrentCleared = clearedOrders.includes(order.id);
  const allCleared = clearedOrders.length >= PIZZA_ORDERS.length;

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Left: Interactive SVG Pizza */}
      <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <div className="text-xs font-medium text-slate-500">
              ห้องทดลองที่ 2 · ร้านพิซซ่าเศษส่วน · {order.customerTitleTh}
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-slate-900">
              {order.orderPromptTh}
            </div>
          </div>
          <div className="text-xs font-semibold text-slate-600 tabular-nums">
            ออเดอร์ที่ {orderIdx + 1}/{PIZZA_ORDERS.length} · ชุดวันนี้ส่งแล้ว {clearedOrders.length}/{PIZZA_ORDERS.length} ออเดอร์{alreadyPassed ? ` · ${visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}` : ''}
          </div>
        </div>

        <div className="mt-5 flex flex-col items-center">
          <p className="text-xs text-slate-500 mb-3">
            แตะที่ชิ้นพิซซ่าแต่ละชิ้นเพื่อใส่หรือเอาหน้าพิซซ่าออก (ถาดนี้แบ่ง {order.totalSlices} ชิ้นเท่ากัน)
          </p>
          <svg
            viewBox="0 0 280 280"
            className="w-full max-w-[280px] h-auto select-none"
            role="group"
            aria-label="ถาดพิซซ่าเศษส่วนแบบโต้ตอบ"
          >
            {/* Outer crust */}
            <circle cx="140" cy="140" r="124" fill="#FDE68A" stroke="#D97706" strokeWidth="6" />
            {slicePaths.map((s) => {
              const active = selectedSlices.includes(s.i);
              return (
                <g
                  key={s.i}
                  onClick={() => toggleSlice(s.i)}
                  className="cursor-pointer transition-opacity hover:opacity-90"
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  aria-label={`พิซซ่าชิ้นที่ ${s.i + 1}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleSlice(s.i);
                    }
                  }}
                >
                  <path
                    d={s.d}
                    fill={active ? '#EA580C' : '#FFFBEB'}
                    stroke="#B45309"
                    strokeWidth="2.5"
                  />
                  {active && (
                    <circle cx={s.px} cy={s.py} r={Math.max(4, Math.min(8, Math.round(64 / order.totalSlices)))} fill="#FEF3C7" opacity="0.9" />
                  )}
                  <text
                    x={s.lx}
                    y={s.ly + 4}
                    textAnchor="middle"
                    fill={active ? '#FFFFFF' : '#92400E'}
                    fontSize={order.totalSlices >= 12 ? 11 : 13}
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {s.i + 1}
                  </text>
                </g>
              );
            })}
            <circle cx="140" cy="140" r="6" fill="#92400E" />
          </svg>
        </div>
      </div>

      {/* Right: Live Equivalence Readout & Serve Controls */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <PieChart className="h-4 w-4 text-[#0F4C81]" />
            <span>ค่าที่เห็นจริงแบบเรียลไทม์</span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">เศษส่วนตอนนี้</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#0F4C81] tabular-nums">
                {count}/{order.totalSlices}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">เศษส่วนอย่างต่ำ</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {simplifiedStr}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">ทศนิยม</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {decimalStr}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">ร้อยละ (%)</div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-700 tabular-nums">
                {pct}%
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] font-semibold text-slate-600 tabular-nums">
              <span>แถบร้อยละเทียบเต็ม 100%</span>
              <span>{pct}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-amber-500 transition-all duration-200"
                style={{ width: `${Math.min(100, pct)}%` }}
              />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-600">
            <Lightbulb className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{order.tipTh}</span>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setSelectedSlices([]);
                setFeedback(null);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ล้างถาด
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleServe()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                เสิร์ฟพิซซ่าตรวจคำตอบ
              </button>
              {isCurrentCleared && orderIdx < PIZZA_ORDERS.length - 1 && (
                <button
                  type="button"
                  onClick={() => switchOrder(orderIdx + 1)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  ออเดอร์ถัดไป
                </button>
              )}
            </div>
          </div>

          {(allCleared) && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                {saving
                  ? 'กำลังบันทึกผลผ่านร้านพิซซ่าเศษส่วน...'
                  : 'ผ่านร้านพิซซ่าเศษส่วน & ร้อยละครบทุกออเดอร์ในชุดเรียบร้อยแล้ว!'}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1 max-h-32 overflow-y-auto">
          {PIZZA_ORDERS.map((o, i) => {
            const done = clearedOrders.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => switchOrder(i)}
                className={`flex-1 min-h-[38px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  orderIdx === i
                    ? 'bg-white text-[#0F4C81] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ออเดอร์ {o.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * LAB 3: GEOMETRY AREA & PERIMETER BUILDER (กระดานสร้างพื้นที่ & เส้นรอบรูป)
 * ============================================================================ */

interface GeometryMission {
  id: number;
  titleTh: string;
  promptTh: string;
  targetArea: number;
  targetPerimeter: number;
  requireSquare?: boolean;
  tipTh: string;
}

const BASE_GEOMETRY_MISSIONS: GeometryMission[] = [
  {
    id: 1,
    titleTh: 'แบบแปลนที่ 1/3 · สี่เหลี่ยมผืนผ้า 12 ตร.ซม.',
    promptTh: 'ระบายช่องสร้างรูปสี่เหลี่ยมผืนผ้าให้ได้ พื้นที่ 12 ตร.ซม. และ เส้นรอบรูป 14 ซม.',
    targetArea: 12,
    targetPerimeter: 14,
    tipTh: 'พื้นที่บอกผลคูณของกว้างกับยาว ส่วนเส้นรอบรูปบอกผลบวกของด้านทั้งสี่ ลองไล่คู่ตัวประกอบของพื้นที่เป้าหมาย แล้วตรวจว่าเส้นรอบรูปของคู่ไหนตรงเป้า',
  },
  {
    id: 2,
    titleTh: 'แบบแปลนที่ 2/3 · สี่เหลี่ยมจัตุรัส 16 ตร.ซม.',
    promptTh: 'ระบายช่องสร้างรูปสี่เหลี่ยมจัตุรัสที่มี พื้นที่ 16 ตร.ซม. และ เส้นรอบรูป 16 ซม.',
    targetArea: 16,
    targetPerimeter: 16,
    requireSquare: true,
    tipTh: 'สี่เหลี่ยมจัตุรัสทุกด้านเท่ากัน พื้นที่จึงเป็นด้านคูณตัวเอง และเส้นรอบรูปเป็นด้านบวกกันสี่ครั้ง ลองหาความยาวด้านที่ทำให้ทั้งสองค่าเข้าเป้าพร้อมกัน',
  },
  {
    id: 3,
    titleTh: 'แบบแปลนที่ 3/3 · สี่เหลี่ยมผืนผ้า 18 ตร.ซม.',
    promptTh: 'ระบายช่องสร้างรูปสี่เหลี่ยมผืนผ้าให้ได้ พื้นที่ 18 ตร.ซม. และ เส้นรอบรูป 18 ซม.',
    targetArea: 18,
    targetPerimeter: 18,
    tipTh: 'ลองไล่คู่ตัวประกอบของพื้นที่เป้าหมายทีละคู่ แล้วคำนวณเส้นรอบรูปของแต่ละคู่ คู่ที่เส้นรอบรูปตรงเป้าคือขนาดที่ต้องสร้าง',
  },
];


function normalizeMissionCount(raw?: number): number {
  return [10, 20, 30, 40, 50].includes(Number(raw)) ? Number(raw) : 10;
}
export function buildBalanceLevels(count: number, dailySeed = ''): BalanceLevel[] {
  const rng = createSeededRng(`${dailySeed}|balance|${count}`);
  const out: BalanceLevel[] = BASE_BALANCE_LEVELS.map((lv) => ({ ...lv }));
  const seen = new Set(out.map((lv) => `${lv.initialXCount}|${lv.initialLeftConst}|${lv.targetX}`));
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const a = rngInt(rng, 1, 5);
    const x = rngInt(rng, 2, 14);
    const b = rngInt(rng, 1, 18);
    const key = `${a}|${b}|${x}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      initialXCount: a,
      initialLeftConst: b,
      initialRightConst: a * x + b,
      targetX: x,
      tipTh: a === 1
        ? 'เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่ง ให้เหลือ x เดียว'
        : 'เอาเลขบวกฝั่งซ้ายออกทั้งสองฝั่งก่อน แล้วแบ่งทั้งสองฝั่งเป็นกลุ่มเท่า ๆ กันตามจำนวนกล่อง x',
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((lv, idx) => ({
    ...lv,
    id: idx + 1,
    titleTh: `ภารกิจที่ ${idx + 1}/${count} · ${lv.initialXCount === 1 ? 'ลบน้ำหนักออกทั้งสองฝั่ง' : 'ลบก่อน แล้วแบ่งกลุ่มเท่า ๆ กัน'}`,
  }));
}
export function buildPizzaOrders(count: number, dailySeed = ''): PizzaOrder[] {
  const rng = createSeededRng(`${dailySeed}|pizza|${count}`);
  const out: PizzaOrder[] = BASE_PIZZA_ORDERS.map((o) => ({ ...o }));
  const seen = new Set(out.map((o) => `${o.totalSlices}|${o.targetSlices}`));
  const totals = [4, 6, 8, 10, 12, 16, 20];
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const total = rngPick(rng, totals);
    const target = rngInt(rng, 1, total - 1);
    const key = `${total}|${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const g = gcd(target, total);
    const pct = Math.round((target / total) * 100);
    const asPercent = rng() < 0.34 && (target * 100) % total === 0;
    out.push({
      id: out.length + 1,
      customerTitleTh: '',
      orderPromptTh: asPercent
        ? `ลูกค้าสั่งพิซซ่า "${pct}% ของถาด" จากถาดขนาด ${total} ชิ้น`
        : `ลูกค้าสั่งพิซซ่า "${target / g}/${total / g} ถาด" จากถาด ${total} ชิ้น`,
      totalSlices: total,
      targetSlices: target,
      tipTh: 'คิดหนึ่งส่วนของถาดก่อนว่าเป็นกี่ชิ้น แล้วรวมจำนวนส่วนที่ลูกค้าสั่งเข้าด้วยกัน',
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((o, idx) => ({
    ...o,
    id: idx + 1,
    customerTitleTh: `ออเดอร์ที่ ${idx + 1}/${count} · พิซซ่า ${o.targetSlices}/${o.totalSlices} ถาด`,
  }));
}
export function buildGeometryMissions(count: number, dailySeed = ''): GeometryMission[] {
  const rng = createSeededRng(`${dailySeed}|geometry|${count}`);
  const out: GeometryMission[] = BASE_GEOMETRY_MISSIONS.map((m) => ({ ...m }));
  const seen = new Set(out.map((m) => `${m.targetArea}|${m.targetPerimeter}`));
  for (let w = 2; w <= 8; w += 1) {
    for (let h = 2; h <= 6; h += 1) {
      const area = w * h;
      const perimeter = 2 * (w + h);
      const key = `${area}|${perimeter}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: out.length + 1,
        titleTh: '',
        promptTh: `ระบายช่องสร้างรูปสี่เหลี่ยม${w === h ? 'จัตุรัส' : 'ผืนผ้า'}ให้ได้ พื้นที่ ${area} ตร.ซม. และ เส้นรอบรูป ${perimeter} ซม.`,
        targetArea: area,
        targetPerimeter: perimeter,
        requireSquare: w === h,
        tipTh: 'ไล่คู่ตัวประกอบของพื้นที่เป้าหมาย แล้วตรวจเส้นรอบรูปของแต่ละคู่ว่าคู่ไหนตรงเป้า',
      });
    }
  }
  // กระดาน 6x8 มีคู่พื้นที่-เส้นรอบรูปไม่ซ้ำไม่ถึง 50 แบบ จึงเสริมภารกิจเป้าเดียว
  for (let area = 4; area <= 48; area += 1) {
    const key = `${area}|0`;
    if (seen.has(key)) continue;
    // ต้องมีสี่เหลี่ยมบนกระดานที่พื้นที่เท่านี้จริง
    let feasible = false;
    for (let w = 1; w <= 8 && !feasible; w += 1) {
      if (area % w === 0 && area / w >= 1 && area / w <= 6) feasible = true;
    }
    if (!feasible) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      promptTh: `ระบายช่องสร้างรูปสี่เหลี่ยมให้ได้ พื้นที่ ${area} ตร.ซม. (เส้นรอบรูปเท่าใดก็ได้)`,
      targetArea: area,
      targetPerimeter: 0,
      tipTh: 'พื้นที่คือกว้างคูณยาว ลองไล่คู่ตัวประกอบของพื้นที่เป้าหมายที่วางบนกระดานได้',
    });
  }
  for (let perimeter = 8; perimeter <= 28; perimeter += 2) {
    const key = `0|${perimeter}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      promptTh: `ระบายช่องสร้างรูปสี่เหลี่ยมให้ได้ เส้นรอบรูป ${perimeter} ซม. (พื้นที่เท่าใดก็ได้)`,
      targetArea: 0,
      targetPerimeter: perimeter,
      tipTh: 'เส้นรอบรูปคือด้านกว้างบวกด้านยาวแล้วคูณสอง ลองหาคู่ด้านที่รวมกันได้ครึ่งหนึ่งของเส้นรอบรูปเป้าหมาย',
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((m, idx) => ({
    ...m,
    id: idx + 1,
    titleTh: `แบบแปลนที่ ${idx + 1}/${count} · ${m.targetArea ? `พื้นที่ ${m.targetArea} ตร.ซม.` : `เส้นรอบรูป ${m.targetPerimeter} ซม.`}`,
  }));
}

const GRID_ROWS = 6;
const GRID_COLS = 8;

export const GeometryGridLab: React.FC<SingleLabProps> = ({
  alreadyPassed,
  todayPassed,
  dailySeed,
  saving,
  missionCount,
  serverMissions,
  initialAnswers,
  onCheckMission,
  onCompleteLab,
}) => {
  const GEOMETRY_MISSIONS = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as GeometryMission[])
        : buildGeometryMissions(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [missionIdx, setMissionIdx] = useState(() =>
    firstUnclearedIndex(GEOMETRY_MISSIONS, initialAnswers)
  );
  const mission = GEOMETRY_MISSIONS[missionIdx];
  const [filledSet, setFilledSet] = useState<Set<string>>(() => new Set());
  const [clearedMissions, setClearedMissions] = useState<number[]>(() =>
    initialClearedIds(GEOMETRY_MISSIONS, initialAnswers)
  );
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn'; text: string } | null>(null);

  const metrics = useMemo(() => {
    const area = filledSet.size;
    if (area === 0) {
      return { area: 0, perimeter: 0, width: 0, height: 0, isSolidRectangle: false };
    }
    let minR = GRID_ROWS;
    let maxR = -1;
    let minC = GRID_COLS;
    let maxC = -1;
    let perimeter = 0;

    for (const key of filledSet) {
      const [rStr, cStr] = key.split(',');
      const r = Number(rStr);
      const c = Number(cStr);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
      const neighbors = [
        `${r - 1},${c}`,
        `${r + 1},${c}`,
        `${r},${c - 1}`,
        `${r},${c + 1}`,
      ];
      for (const n of neighbors) {
        if (!filledSet.has(n)) perimeter += 1;
      }
    }

    const height = maxR - minR + 1;
    const width = maxC - minC + 1;
    const isSolidRectangle = width * height === area;
    return { area, perimeter, width, height, isSolidRectangle };
  }, [filledSet]);

  const toggleCell = (r: number, c: number) => {
    playCoinCollect();
    setFeedback(null);
    const key = `${r},${c}`;
    setFilledSet((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const switchMission = (idx: number) => {
    setMissionIdx(idx);
    setFilledSet(new Set());
    setFeedback(null);
  };

  const handleCheckBlueprint = async () => {
    if (metrics.area === 0) {
      playWrongAnswer();
      setFeedback({ kind: 'warn', text: 'ลองแตะระบายช่องบนกระดานก่อนนะครับ' });
      return;
    }
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(mission.id, { cells: Array.from(filledSet) });
        if (result.cleared) {
          playCorrectAnswer();
          setFeedback({
            kind: 'success',
            text: `ถูกต้องเป๊ะ! สี่เหลี่ยมขนาด ${metrics.width} × ${metrics.height} ซม. → พื้นที่ ${metrics.area} ตร.ซม. · เส้นรอบรูป ${metrics.perimeter} ซม.`,
          });
          setClearedMissions((prev) => {
            const merged = prev.includes(mission.id) ? prev : [...prev, mission.id];
            if (merged.length >= GEOMETRY_MISSIONS.length) {
              playVictoryFanfare();
              void onCompleteLab('geometry_grid', merged.length);
            }
            return merged;
          });
        } else {
          playWrongAnswer();
          setFeedback({
            kind: 'warn',
            text: !metrics.isSolidRectangle
              ? 'ช่องที่ระบายยังไม่เป็นรูปสี่เหลี่ยมเต็มรูป (มีช่องแหว่งหรือแยกกัน) ลองจัดให้เรียงติดกันเป็นสี่เหลี่ยมเต็มผืนดูนะครับ'
              : mission.requireSquare && metrics.width !== metrics.height
                ? `ตอนนี้เป็นสี่เหลี่ยมขนาด ${metrics.width}×${metrics.height} ยังไม่ใช่สี่เหลี่ยมจัตุรัส (ต้องกว้างเท่ายาวนะครับ)`
                : `ตอนนี้ได้พื้นที่ ${metrics.area} ตร.ซม.${mission.targetArea ? ` (เป้า ${mission.targetArea})` : ''} และเส้นรอบรูป ${metrics.perimeter} ซม.${mission.targetPerimeter ? ` (เป้า ${mission.targetPerimeter})` : ''} ลองปรับความกว้าง-ความยาวอีกนิดนะครับ`,
          });
        }
      } catch (err) {
        setFeedback({
          kind: 'warn',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
      } finally {
        setChecking(false);
      }
      return;
    }
    if (!metrics.isSolidRectangle) {
      playWrongAnswer();
      setFeedback({
        kind: 'warn',
        text: 'ช่องที่ระบายยังไม่เป็นรูปสี่เหลี่ยมเต็มรูป (มีช่องแหว่งหรือแยกกัน) ลองจัดให้เรียงติดกันเป็นสี่เหลี่ยมเต็มผืนดูนะครับ',
      });
      return;
    }
    if (mission.requireSquare && metrics.width !== metrics.height) {
      playWrongAnswer();
      setFeedback({
        kind: 'warn',
        text: `ตอนนี้เป็นสี่เหลี่ยมขนาด ${metrics.width}×${metrics.height} ยังไม่ใช่สี่เหลี่ยมจัตุรัส (ต้องกว้างเท่ายาวนะครับ)`,
      });
      return;
    }
    if ((mission.targetArea === 0 || metrics.area === mission.targetArea) && (mission.targetPerimeter === 0 || metrics.perimeter === mission.targetPerimeter)) {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `ถูกต้องเป๊ะ! สี่เหลี่ยมขนาด ${metrics.width} × ${metrics.height} ซม. → พื้นที่ ${metrics.area} ตร.ซม. · เส้นรอบรูป ${metrics.perimeter} ซม.`,
      });
      setClearedMissions((prev) => {
        const merged = prev.includes(mission.id) ? prev : [...prev, mission.id];
        if (merged.length >= GEOMETRY_MISSIONS.length) {
          playVictoryFanfare();
          void onCompleteLab('geometry_grid', merged.length);
        }
        return merged;
      });
      return;
    }
    playWrongAnswer();
    setFeedback({
      kind: 'warn',
      text: `ตอนนี้ได้พื้นที่ ${metrics.area} ตร.ซม.${mission.targetArea ? ` (เป้า ${mission.targetArea})` : ''} และเส้นรอบรูป ${metrics.perimeter} ซม.${mission.targetPerimeter ? ` (เป้า ${mission.targetPerimeter})` : ''} ลองปรับความกว้าง-ความยาวอีกนิดนะครับ`,
    });
  };

  const isCurrentCleared = clearedMissions.includes(mission.id);
  const allCleared = clearedMissions.length >= GEOMETRY_MISSIONS.length;

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Left: Tactile 8x6 Grid */}
      <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <div className="text-xs font-medium text-slate-500">
              ห้องทดลองที่ 3 · กระดานสร้างพื้นที่ & เส้นรอบรูป · {mission.titleTh}
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-slate-900">
              {mission.promptTh}
            </div>
          </div>
          <div className="text-xs font-semibold text-slate-600 tabular-nums">
            แบบแปลนที่ {missionIdx + 1}/{GEOMETRY_MISSIONS.length} · ชุดวันนี้ผ่านแล้ว {clearedMissions.length}/{GEOMETRY_MISSIONS.length} แบบแปลน{alreadyPassed ? ` · ${visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}` : ''}
          </div>
        </div>

        <div className="mt-5">
          <p className="text-xs text-slate-500 mb-3">
            แต่ละช่องมีขนาด 1 × 1 ซม. (พื้นที่ 1 ตร.ซม.) แตะที่ช่องเพื่อระบายหรือยกเลิก
          </p>
          <div className="inline-block w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div
              className="grid gap-1.5 mx-auto max-w-[460px]"
              style={{ gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: GRID_ROWS }).map((_, r) =>
                Array.from({ length: GRID_COLS }).map((__, c) => {
                  const key = `${r},${c}`;
                  const active = filledSet.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleCell(r, c)}
                      aria-pressed={active}
                      aria-label={`ช่องแถว ${r + 1} คอลัมน์ ${c + 1}`}
                      className={`aspect-square min-h-[38px] rounded-lg border text-xs font-mono font-bold transition-colors ${
                        active
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-300 hover:border-sky-400 hover:bg-sky-50'
                      }`}
                    >
                      {active ? '1' : ''}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right: Live Area & Perimeter Deck */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Grid3X3 className="h-4 w-4 text-[#0F4C81]" />
            <span>ค่าที่วัดได้จากรูปของคุณ</span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center">
            <div
              className={`rounded-xl border p-3 ${
                metrics.area === mission.targetArea
                  ? 'border-emerald-300 bg-emerald-50'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="text-[11px] text-slate-600">พื้นที่ {mission.targetArea ? `(เป้า ${mission.targetArea} ตร.ซม.)` : '(ไม่กำหนดเป้า)'}</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {metrics.area} ตร.ซม.
              </div>
            </div>
            <div
              className={`rounded-xl border p-3 ${
                metrics.perimeter === mission.targetPerimeter
                  ? 'border-emerald-300 bg-emerald-50'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="text-[11px] text-slate-600">เส้นรอบรูป {mission.targetPerimeter ? `(เป้า ${mission.targetPerimeter} ซม.)` : '(ไม่กำหนดเป้า)'}</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {metrics.perimeter} ซม.
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 tabular-nums">
            ขนาดกรอบรูปตอนนี้: <strong>กว้าง {metrics.width} ซม. × สูง {metrics.height} ซม.</strong>{' '}
            · สถานะรูป:{' '}
            <strong className={metrics.isSolidRectangle ? 'text-emerald-700' : 'text-amber-700'}>
              {metrics.area === 0
                ? 'ยังไม่ได้วาด'
                : metrics.isSolidRectangle
                  ? 'เป็นสี่เหลี่ยมสมบูรณ์'
                  : 'ยังไม่เป็นสี่เหลี่ยมเต็มรูป'}
            </strong>
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-600">
            <Sparkles className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{mission.tipTh}</span>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setFilledSet(new Set());
                setFeedback(null);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ล้างกระดาน
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCheckBlueprint()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                ตรวจแบบแปลน
              </button>
              {isCurrentCleared && missionIdx < GEOMETRY_MISSIONS.length - 1 && (
                <button
                  type="button"
                  onClick={() => switchMission(missionIdx + 1)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  แบบแปลนถัดไป
                </button>
              )}
            </div>
          </div>

          {(allCleared) && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                {saving
                  ? 'กำลังบันทึกผลผ่านกระดานเรขาคณิต...'
                  : 'ผ่านกระดานสร้างพื้นที่ & เส้นรอบรูปครบทุกแบบแปลนในชุดแล้ว!'}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1 max-h-32 overflow-y-auto">
          {GEOMETRY_MISSIONS.map((m, i) => {
            const done = clearedMissions.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => switchMission(i)}
                className={`flex-1 min-h-[38px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  missionIdx === i
                    ? 'bg-white text-[#0F4C81] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                แบบ {m.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
