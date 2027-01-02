import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Droplets,
  Lightbulb,
  Moon,
  RotateCcw,
  Zap,
} from 'lucide-react';
import {
  playCoinCollect,
  playCorrectChime,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import type { ScienceVisualLabId } from '../../lib/learningSuiteTypes';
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

interface SingleScienceLabProps {
  alreadyPassed: boolean;
  todayPassed?: boolean;
  dailySeed?: string;
  saving: boolean;
  missionCount?: number;
  serverMissions?: Array<Record<string, unknown> & { id: number }>;
  initialAnswers?: Record<string, VisualLabInitialAnswer>;
  onCheckMission?: (missionId: number, answer: unknown) => Promise<VisualLabCheckOutcome>;
  onCompleteLab: (labId: ScienceVisualLabId, challengesCleared: number) => Promise<void>;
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
 * LAB 1: SERIES VS PARALLEL ELECTRIC CIRCUIT LAB (ห้องทดลองวงจรไฟฟ้า)
 * ============================================================================ */

const BASE_CIRCUIT_MISSIONS = [
  {
    id: 1,
    titleTh: 'ภารกิจที่ 1/3 · สำรวจวงจรที่หลอดใช้เส้นทางเดียวกัน',
    goalTh: 'จัดหลอดไฟ 2 ดวงให้กระแสไหลผ่านหลอดทั้งสองในเส้นทางเดียวกัน ใช้ถ่าน 6V เป็นเงื่อนไขควบคุม แล้วเปิดสวิตช์เพื่อสังเกตความสว่าง',
    tipTh: 'สังเกตแรงดันที่หลอดแต่ละดวงได้รับ เทียบกับแรงดันรวมของถ่าน แล้วดูว่าความสว่างเป็นอย่างไร',
  },
  {
    id: 2,
    titleTh: 'ภารกิจที่ 2/3 · สำรวจวงจรที่หลอดแยกเส้นทางกัน',
    goalTh: 'จัดหลอดไฟ 2 ดวงให้แต่ละดวงมีเส้นทางกระแสของตัวเอง ใช้ถ่าน 6V เท่าเดิมและเปิดสวิตช์ แล้วเทียบความสว่างกับภารกิจก่อน',
    tipTh: 'เทียบแรงดันที่แต่ละหลอดได้รับในวงจรนี้กับวงจรเส้นทางเดียว โดยใช้ถ่านก้อนเดิมเป็นตัวควบคุม',
  },
  {
    id: 3,
    titleTh: 'ภารกิจที่ 3/3 · ทดสอบเมื่อหลอดหนึ่งดวงขาด',
    goalTh: 'คงวงจรที่หลอดแยกเส้นทางกันและเปิดสวิตช์ไว้ แล้วถอดหลอดที่ 1 ออก สังเกตว่าหลอดที่ 2 เกิดอะไรขึ้น',
    tipTh: 'ก่อนถอด ลองคาดการณ์จากเส้นทางกระแส: ถ้าหลอดหนึ่งหายไป เส้นทางของหลอดที่เหลือยังครบวงจรอยู่หรือไม่?',
  },
];


function normalizeMissionCount(raw?: number): number {
  return [10, 20, 30, 40, 50].includes(Number(raw)) ? Number(raw) : 10;
}
interface CircuitMission {
  id: number;
  titleTh: string;
  goalTh: string;
  tipTh: string;
  mode: 'series' | 'parallel';
  voltage: 3 | 6 | 9;
  bulb1Present: boolean;
  bulb2Present: boolean;
}
export function buildCircuitMissions(count: number, dailySeed = ''): CircuitMission[] {
  const rng = createSeededRng(`${dailySeed}|circuit|${count}`);
  const base: CircuitMission[] = [
    { ...BASE_CIRCUIT_MISSIONS[0], mode: 'series', voltage: 6, bulb1Present: true, bulb2Present: true },
    { ...BASE_CIRCUIT_MISSIONS[1], mode: 'parallel', voltage: 6, bulb1Present: true, bulb2Present: true },
    { ...BASE_CIRCUIT_MISSIONS[2], mode: 'parallel', voltage: 6, bulb1Present: false, bulb2Present: true },
  ];
  const out: CircuitMission[] = [...base];
  const seen = new Set(out.map((m) => `${m.mode}|${m.voltage}|${m.bulb1Present}|${m.bulb2Present}`));
  const voltages = [3, 6, 9] as const;
  for (const mode of ['series', 'parallel'] as const) {
    for (const voltage of voltages) {
      for (const bulb1Present of [true, false]) {
        for (const bulb2Present of [true, false]) {
          if (!bulb1Present && !bulb2Present) continue;
          const key = `${mode}|${voltage}|${bulb1Present}|${bulb2Present}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const removed = !bulb1Present ? 'ถอดหลอดที่ 1 ออก ' : !bulb2Present ? 'ถอดหลอดที่ 2 ออก ' : '';
          out.push({
            id: out.length + 1,
            titleTh: '',
            goalTh: `จัดวงจรแบบ${mode === 'series' ? 'อนุกรม (เส้นทางเดียวกัน)' : 'ขนาน (แยกเส้นทางกัน)'} ใช้ถ่าน ${voltage}V ${removed}แล้วเปิดสวิตช์ สังเกตหลอดที่เหลือ`,
            tipTh: mode === 'series'
              ? 'วงจรอนุกรมมีเส้นทางเดียว ถ้าหลอดหนึ่งขาด กระแสจะไหลต่อไม่ได้ทั้งวงจร'
              : 'วงจรขนานแต่ละหลอดมีเส้นทางของตัวเอง หลอดหนึ่งขาดอีกหลอดยังครบวงจร',
            mode,
            voltage,
            bulb1Present,
            bulb2Present,
          });
        }
      }
    }
  }
  // ชุดเงื่อนไขวงจรมีจำกัด จึงเสริมภารกิจเทียบความสว่างด้วยแรงดันเดิมแต่สลับลำดับการสำรวจ
  for (let i = 0; out.length < 80 && i < 400; i += 1) {
    const mode = rngPick(rng, ['series', 'parallel'] as const);
    const voltage = rngPick(rng, voltages);
    const focus = rngPick(rng, [
      'อ่านค่าแรงดันที่หลอดที่ 1 ได้รับ',
      'อ่านค่าแรงดันที่หลอดที่ 2 ได้รับ',
      'สังเกตความสว่างของหลอดทั้งสองเทียบกัน',
      'อ่านค่ากระแสรวมในวงจร',
      'เทียบแรงดันรวมของถ่านกับแรงดันที่หลอดแต่ละดวงได้รับ',
    ]);
    const bulbCombo = rngPick(rng, [[true, true], [false, true], [true, false]] as const);
    const removedTh = !bulbCombo[0] ? 'ถอดหลอดที่ 1 ออก ' : !bulbCombo[1] ? 'ถอดหลอดที่ 2 ออก ' : 'หลอดครบทั้งสองดวง ';
    const goalKey = `focus|${mode}|${voltage}|${focus}|${bulbCombo[0]}|${bulbCombo[1]}`;
    if (seen.has(goalKey)) continue;
    seen.add(goalKey);
    out.push({
      id: out.length + 1,
      titleTh: '',
      goalTh: `สำรวจแบบนักวิทยาศาสตร์: จัดวงจร${mode === 'series' ? 'อนุกรม' : 'ขนาน'} ถ่าน ${voltage}V ${removedTh}เปิดสวิตช์ แล้ว${focus}`,
      tipTh: 'เทียบแรงดันที่หลอดแต่ละดวงได้รับกับแรงดันรวมของถ่าน ว่าแบ่งกันหรือได้เต็ม',
      mode,
      voltage,
      bulb1Present: bulbCombo[0],
      bulb2Present: bulbCombo[1],
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((m, idx) => ({
    ...m,
    id: idx + 1,
    titleTh: `ภารกิจที่ ${idx + 1}/${count} · วงจร${m.mode === 'series' ? 'อนุกรม' : 'ขนาน'} ${m.voltage}V`,
  }));
}
interface DensityMission {
  id: number;
  titleTh: string;
  goalTh: string;
  tipTh: string;
  liquidId: 'oil' | 'water' | 'saltwater';
  minDensity: number;
  maxDensity: number;
  floats: boolean | null;
}
export function buildDensityMissions(count: number, dailySeed = ''): DensityMission[] {
  const rng = createSeededRng(`${dailySeed}|density|${count}`);
  const base: DensityMission[] = [
    { ...BASE_DENSITY_MISSIONS[0], liquidId: 'water', minDensity: 0, maxDensity: 0.99, floats: true },
    { ...BASE_DENSITY_MISSIONS[1], liquidId: 'saltwater', minDensity: 1.05, maxDensity: 1.2, floats: true },
    { ...BASE_DENSITY_MISSIONS[2], liquidId: 'water', minDensity: 1.99, maxDensity: 2.01, floats: null },
  ];
  const out: DensityMission[] = [...base];
  const seen = new Set(out.map((m) => `${m.liquidId}|${m.minDensity}|${m.maxDensity}`));
  const liquids = [
    { id: 'oil' as const, labelTh: 'น้ำมันพืช', density: 0.8 },
    { id: 'water' as const, labelTh: 'น้ำจืด', density: 1.0 },
    { id: 'saltwater' as const, labelTh: 'น้ำเกลือเข้มข้น', density: 1.25 },
  ];
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const liquid = rngPick(rng, liquids);
    const kind = rngInt(rng, 0, 2);
    let minDensity: number;
    let maxDensity: number;
    let floats: boolean | null;
    let goalTh: string;
    if (kind === 0) {
      const achievableTargets = [0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1.0, 1.1, 1.2, 1.25, 1.33, 1.4, 1.5, 1.6, 1.75, 1.8, 2.0, 2.2, 2.4, 2.5, 2.67, 3.0, 3.33, 4.0];
      const target = rngPick(rng, achievableTargets);
      minDensity = Math.round((target - 0.01) * 100) / 100;
      maxDensity = Math.round((target + 0.01) * 100) / 100;
      floats = null;
      goalTh = `ปรับมวล (m) และปริมาตร (V) ให้ได้ความหนาแน่น D = ${target.toFixed(2)} g/cm³ พอดี ใน${liquid.labelTh}`;
    } else if (kind === 1) {
      const lo = Math.round((liquid.density - 0.6 + rngInt(rng, 0, 9) * 0.05) * 100) / 100;
      minDensity = Math.max(0.1, lo);
      maxDensity = Math.round((liquid.density - 0.05) * 100) / 100;
      floats = true;
      goalTh = `ทำให้วัตถุลอยใน${liquid.labelTh} โดยตั้งความหนาแน่นวัตถุระหว่าง ${minDensity.toFixed(2)} – ${maxDensity.toFixed(2)} g/cm³`;
    } else {
      minDensity = Math.round((liquid.density + 0.05 + rngInt(rng, 0, 11) * 0.05) * 100) / 100;
      maxDensity = Math.round((minDensity + 0.4) * 100) / 100;
      floats = false;
      goalTh = `ทำให้วัตถุจมใน${liquid.labelTh} โดยตั้งความหนาแน่นวัตถุระหว่าง ${minDensity.toFixed(2)} – ${maxDensity.toFixed(2)} g/cm³`;
    }
    const key = `${liquid.id}|${minDensity}|${maxDensity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      goalTh,
      tipTh: 'คำนวณ D = m ÷ V ทุกครั้งที่ปรับค่า แล้วเทียบกับความหนาแน่นของของเหลวว่าวัตถุจะลอยหรือจม',
      liquidId: liquid.id,
      minDensity,
      maxDensity,
      floats,
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((m, idx) => ({
    ...m,
    id: idx + 1,
    titleTh: `ภารกิจที่ ${idx + 1}/${count} · ความหนาแน่นและการลอย–จม`,
  }));
}
interface AstroMission {
  id: number;
  titleTh: string;
  goalTh: string;
  tipTh: string;
  targetAngle?: number;
  tolerance?: number;
  startAngleDeg?: number;
}
export function buildAstroMissions(count: number, dailySeed = ''): AstroMission[] {
  const rng = createSeededRng(`${dailySeed}|astro|${count}`);
  const base: AstroMission[] = [
    { ...BASE_ASTRO_MISSIONS[0], targetAngle: 180, tolerance: 10 },
    { ...BASE_ASTRO_MISSIONS[1], targetAngle: 0, tolerance: 10 },
    { ...BASE_ASTRO_MISSIONS[2], targetAngle: 90, tolerance: 10 },
  ];
  const out: AstroMission[] = [...base];
  const seen = new Set<string | number>(out.map((m) => m.targetAngle));
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const angle = rngInt(rng, 0, 23) * 15;
    if (seen.has(angle)) continue;
    seen.add(angle);
    const litPct = Math.round(((1 - Math.cos((angle * Math.PI) / 180)) / 2) * 100);
    out.push({
      id: out.length + 1,
      titleTh: '',
      goalTh: `เลื่อนดวงจันทร์ไปรอบโลกจนด้านสว่างที่มองเห็นประมาณ ${litPct}% ของดวง ในช่วง${angle === 0 || angle === 180 ? 'เรียงตัวกับโลกและดวงอาทิตย์' : angle < 180 ? 'ข้างขึ้น (ก่อนวันเพ็ญ)' : 'ข้างแรม (หลังวันเพ็ญ)'} สังเกตตำแหน่งเทียบกับดวงอาทิตย์และโลก`,
      tipTh: 'ด้านสว่างเพิ่มขึ้นเมื่อดวงจันทร์เคลื่อนจากตำแหน่งเดือนดับไปสู่ตำแหน่งเต็มดวง ลองเลื่อนช้า ๆ และสังเกตร้อยละความสว่าง',
      targetAngle: angle,
      tolerance: 10,
    });
  }
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const angle = (rngInt(rng, 0, 11) * 30 + 10) % 360;
    const litPct = Math.round(((1 - Math.cos((angle * Math.PI) / 180)) / 2) * 100);
    const focus = rngPick(rng, [
      'บอกตัวเองว่าเป็นข้างขึ้นหรือข้างแรม',
      'สังเกตว่าด้านสว่างอยู่ฝั่งซ้ายหรือฝั่งขวา',
      'เทียบตำแหน่งนี้กับตำแหน่งเดือนดับ',
      'เทียบตำแหน่งนี้กับตำแหน่งวันเพ็ญ',
      'สังเกตแนวเรียงตัวของดวงอาทิตย์ โลก และดวงจันทร์',
    ]);
    const goalKey = `astro|${angle}|${focus}`;
    if (seen.has(goalKey)) continue;
    seen.add(goalKey);
    out.push({
      id: out.length + 1,
      titleTh: '',
      goalTh: `ทบทวนตำแหน่งดวงจันทร์ช่วง${angle < 180 ? 'ข้างขึ้น' : 'ข้างแรม'}: เลื่อนจนด้านสว่างที่มองเห็นประมาณ ${litPct}% แล้ว${focus}`,
      tipTh: 'ข้างขึ้นด้านสว่างเพิ่มขึ้นทุกคืน ส่วนข้างแรมด้านสว่างลดลง สังเกตว่าตำแหน่งอยู่ก่อนหรือหลังวันเพ็ญ',
      targetAngle: angle,
      tolerance: 10,
    });
  }
  return shuffleWithRng(rng, out).slice(0, count).map((m, idx) => ({
    ...m,
    id: idx + 1,
    titleTh: `ภารกิจที่ ${idx + 1}/${count} · ข้างขึ้น–ข้างแรม`,
  }));
}

export const CircuitScienceLab: React.FC<SingleScienceLabProps> = ({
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
  const CIRCUIT_MISSIONS = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as CircuitMission[])
        : buildCircuitMissions(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [missionIdx, setMissionIdx] = useState(() => firstUnclearedIndex(CIRCUIT_MISSIONS, initialAnswers));
  const [mode, setMode] = useState<'series' | 'parallel'>('series');
  const [voltage, setVoltage] = useState<3 | 6 | 9>(6);
  const [switchClosed, setSwitchClosed] = useState(false);
  const [bulb1Present, setBulb1Present] = useState(true);
  const [bulb2Present, setBulb2Present] = useState(true);
  const [cleared, setCleared] = useState<number[]>(() => initialClearedIds(CIRCUIT_MISSIONS, initialAnswers));
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn'; text: string } | null>(null);

  const mission = CIRCUIT_MISSIONS[missionIdx];

  // Simple realistic physics (each bulb R = 6 Ohm)
  const physics = useMemo(() => {
    if (!switchClosed) {
      return { bulb1Lit: false, bulb2Lit: false, bulb1V: 0, bulb2V: 0, totalCurrentA: 0, brightnessPct: 0 };
    }
    if (mode === 'series') {
      if (!bulb1Present || !bulb2Present) {
        return { bulb1Lit: false, bulb2Lit: false, bulb1V: 0, bulb2V: 0, totalCurrentA: 0, brightnessPct: 0 };
      }
      const eachV = voltage / 2;
      const current = voltage / 12; // 6 + 6 Ohm
      const bright = Math.min(100, Math.round((eachV / 6) * 100));
      return { bulb1Lit: true, bulb2Lit: true, bulb1V: eachV, bulb2V: eachV, totalCurrentA: current, brightnessPct: bright };
    }
    // Parallel
    const b1Lit = bulb1Present;
    const b2Lit = bulb2Present;
    const activeCount = (b1Lit ? 1 : 0) + (b2Lit ? 1 : 0);
    const current = activeCount * (voltage / 6);
    const bright = activeCount > 0 ? Math.min(100, Math.round((voltage / 6) * 100)) : 0;
    return {
      bulb1Lit: b1Lit,
      bulb2Lit: b2Lit,
      bulb1V: b1Lit ? voltage : 0,
      bulb2V: b2Lit ? voltage : 0,
      totalCurrentA: current,
      brightnessPct: bright,
    };
  }, [mode, voltage, switchClosed, bulb1Present, bulb2Present]);

  const handleCheckMission = async () => {
    let ok: boolean;
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(mission.id, {
          mode,
          voltage,
          switchClosed,
          bulb1Present,
          bulb2Present,
        });
        ok = result.cleared;
      } catch (err) {
        playWrongBuzz();
        setFeedback({
          kind: 'warn',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
        return;
      } finally {
        setChecking(false);
      }
    } else {
      ok =
        mode === mission.mode &&
        voltage === mission.voltage &&
        switchClosed &&
        bulb1Present === mission.bulb1Present &&
        bulb2Present === mission.bulb2Present;
    }

    if (!ok) {
      playWrongBuzz();
      setFeedback({
        kind: 'warn',
        text: `ยังไม่ตรงเงื่อนไขภารกิจที่ ${mission.id} ลองอ่านคำแนะนำแล้วปรับวงจรดูอีกครั้งครับ`,
      });
      return;
    }

    playCorrectChime(mission.id);
    const nextCleared = Array.from(new Set([...cleared, mission.id]));
    setCleared(nextCleared);
    setFeedback({
      kind: 'success',
      text:
        `ผ่านภารกิจที่ ${mission.id}/${CIRCUIT_MISSIONS.length} แล้ว! กดไปภารกิจถัดไปได้เลย`,
    });

    if (nextCleared.length >= CIRCUIT_MISSIONS.length) {
      playVictoryFanfare();
      void onCompleteLab('circuit_lab', nextCleared.length);
    } else if (missionIdx < CIRCUIT_MISSIONS.length - 1) {
      const nextIdx = Math.min(CIRCUIT_MISSIONS.length - 1, missionIdx + 1);
      setTimeout(() => {
        setMissionIdx(nextIdx);
        setSwitchClosed(false);
        setBulb1Present(true);
        setBulb2Present(true);
        setMode(nextIdx % 2 === 0 ? 'series' : 'parallel');
        setVoltage(nextIdx % 3 === 0 ? 3 : nextIdx % 3 === 1 ? 6 : 9);
      }, 900);
    }
  };

  return (
    <div className="space-y-4">
      {/* Mission Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[#0F4C81]">{mission.titleTh}</div>
            <div className="text-xs font-bold text-slate-700 tabular-nums">ข้อที่ {missionIdx + 1}/{CIRCUIT_MISSIONS.length} · ผ่านแล้ว {cleared.length}/{CIRCUIT_MISSIONS.length} ภารกิจ{alreadyPassed ? ` · ${visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}` : ''}</div>
            <h3 className="mt-0.5 text-base font-bold text-slate-900">{mission.goalTh}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 max-w-full max-h-32 overflow-y-auto">
            {CIRCUIT_MISSIONS.map((m, idx) => {
              const done = cleared.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMissionIdx(idx);
                    setSwitchClosed(false);
                    setBulb1Present(true);
                    setBulb2Present(true);
                    setMode(idx % 2 === 0 ? 'series' : 'parallel');
                    setVoltage(idx % 3 === 0 ? 3 : idx % 3 === 1 ? 6 : 9);
                    setFeedback(null);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    missionIdx === idx
                      ? 'bg-white text-slate-900 shadow-xs'
                      : done
                        ? 'text-emerald-700'
                        : 'text-slate-600'
                  }`}
                >
                  ข้อ {m.id} {done ? '✓' : ''}
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{mission.tipTh}</span>
        </p>
      </div>

      {/* Two-Zone Sandbox */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Interactive SVG Stage */}
        <div className="rounded-xl border border-slate-200 bg-slate-950 p-5 text-white lg:col-span-7">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-semibold text-white">
              แผนภาพวงจร: {mode === 'series' ? 'แบบอนุกรม (Series)' : 'แบบขนาน (Parallel)'}
            </span>
            <span className="font-mono tabular-nums">
              กระแสรวม: <strong className="text-sky-300">{physics.totalCurrentA.toFixed(2)} A</strong> ·
              สวิตช์: <strong className={switchClosed ? 'text-emerald-400' : 'text-amber-400'}>{switchClosed ? 'ปิดวงจร (ON)' : 'เปิดวงจร (OFF)'}</strong>
            </span>
          </div>

          <div className="mt-4 flex items-center justify-center">
            <svg viewBox="0 0 460 250" className="w-full max-w-[500px] h-auto" role="img" aria-label="แบบจำลองวงจรไฟฟ้า">
              {/* Outer Wire Loop */}
              <rect
                x="55"
                y="40"
                width="350"
                height="170"
                rx="14"
                fill="none"
                stroke={physics.totalCurrentA > 0 ? '#38BDF8' : '#475569'}
                strokeWidth="4"
              />
              {/* Parallel middle branch connected cleanly to outer right wire (x=405) */}
              {mode === 'parallel' && (
                <line
                  x1="150"
                  y1="125"
                  x2="405"
                  y2="125"
                  stroke={physics.bulb2Lit ? '#38BDF8' : '#475569'}
                  strokeWidth="4"
                />
              )}
              {mode === 'parallel' && (
                <line x1="150" y1="40" x2="150" y2="125" stroke={physics.bulb2Lit ? '#38BDF8' : '#475569'} strokeWidth="4" />
              )}

              {/* Battery on left */}
              <g transform="translate(28, 95)">
                <rect x="0" y="0" width="54" height="60" rx="8" fill="#1E293B" stroke="#94A3B8" strokeWidth="2" />
                <text x="27" y="25" textAnchor="middle" fill="#F8FAFC" fontSize="13" fontWeight="700" fontFamily="monospace">
                  {voltage}V
                </text>
                <text x="27" y="45" textAnchor="middle" fill="#38BDF8" fontSize="10">
                  + ถ่าน −
                </text>
              </g>

              {/* Master Switch on bottom */}
              <g transform="translate(185, 194)" onClick={() => { playCoinCollect(); setSwitchClosed((s) => !s); }} className="cursor-pointer">
                <rect x="0" y="0" width="90" height="32" rx="8" fill={switchClosed ? '#065F46' : '#7C2D12'} stroke="#CBD5E1" strokeWidth="1.5" />
                <text x="45" y="20" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="700">
                  {switchClosed ? 'สวิตช์: ON' : 'สวิตช์: OFF'}
                </text>
              </g>

              {/* Bulb 1 */}
              {(() => {
                const cx = mode === 'series' ? 185 : 272;
                const cy = 40;
                const glowOpacity = physics.bulb1Lit ? Math.max(0.35, physics.brightnessPct / 100) : 0;
                return (
                  <g transform={`translate(${cx}, ${cy})`}>
                    {physics.bulb1Lit && (
                      <circle cx="0" cy="0" r="34" fill="#FACC15" opacity={glowOpacity * 0.45} />
                    )}
                    <circle
                      cx="0"
                      cy="0"
                      r="20"
                      fill={!bulb1Present ? '#0F172A' : physics.bulb1Lit ? '#FDE047' : '#334155'}
                      stroke={!bulb1Present ? '#EF4444' : physics.bulb1Lit ? '#FEF08A' : '#94A3B8'}
                      strokeWidth="2.5"
                      strokeDasharray={!bulb1Present ? '4 3' : undefined}
                    />
                    <text x="0" y="4" textAnchor="middle" fill={!bulb1Present ? '#FCA5A5' : physics.bulb1Lit ? '#0F172A' : '#E2E8F0'} fontSize="10" fontWeight="700">
                      {!bulb1Present ? 'ขาด' : 'หลอด 1'}
                    </text>
                    <text x="0" y="-26" textAnchor="middle" fill="#CBD5E1" fontSize="10" fontFamily="monospace">
                      {physics.bulb1V.toFixed(1)}V
                    </text>
                  </g>
                );
              })()}

              {/* Bulb 2 */}
              {(() => {
                const cx = mode === 'series' ? 315 : 272;
                const cy = mode === 'series' ? 40 : 125;
                const glowOpacity = physics.bulb2Lit ? Math.max(0.35, physics.brightnessPct / 100) : 0;
                return (
                  <g transform={`translate(${cx}, ${cy})`}>
                    {physics.bulb2Lit && (
                      <circle cx="0" cy="0" r="34" fill="#FACC15" opacity={glowOpacity * 0.45} />
                    )}
                    <circle
                      cx="0"
                      cy="0"
                      r="20"
                      fill={!bulb2Present ? '#0F172A' : physics.bulb2Lit ? '#FDE047' : '#334155'}
                      stroke={!bulb2Present ? '#EF4444' : physics.bulb2Lit ? '#FEF08A' : '#94A3B8'}
                      strokeWidth="2.5"
                      strokeDasharray={!bulb2Present ? '4 3' : undefined}
                    />
                    <text x="0" y="4" textAnchor="middle" fill={!bulb2Present ? '#FCA5A5' : physics.bulb2Lit ? '#0F172A' : '#E2E8F0'} fontSize="10" fontWeight="700">
                      {!bulb2Present ? 'ขาด' : 'หลอด 2'}
                    </text>
                    <text x="0" y={mode === 'series' ? -26 : 34} textAnchor="middle" fill="#CBD5E1" fontSize="10" fontFamily="monospace">
                      {physics.bulb2V.toFixed(1)}V
                    </text>
                  </g>
                );
              })()}
            </svg>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-800 pt-3 text-center text-xs font-mono tabular-nums">
            <div>
              <div className="text-slate-400">หลอดที่ 1</div>
              <div className={`mt-0.5 font-bold ${physics.bulb1Lit ? 'text-amber-300' : 'text-slate-400'}`}>
                {!bulb1Present ? 'ถอดออก/ขาด' : physics.bulb1Lit ? `สว่าง (${physics.bulb1V}V)` : 'ดับ'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">หลอดที่ 2</div>
              <div className={`mt-0.5 font-bold ${physics.bulb2Lit ? 'text-amber-300' : 'text-slate-400'}`}>
                {!bulb2Present ? 'ถอดออก/ขาด' : physics.bulb2Lit ? `สว่าง (${physics.bulb2V}V)` : 'ดับ'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">ระดับความสว่าง</div>
              <div className="mt-0.5 font-bold text-sky-300">{physics.brightnessPct}%</div>
            </div>
          </div>
        </div>

        {/* Right: Control Deck */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div>
            <div className="text-xs font-semibold text-slate-700">1. รูปแบบการต่อวงจร</div>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('series')}
                className={`min-h-[40px] rounded-lg border px-3 py-2 text-xs font-semibold ${
                  mode === 'series'
                    ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                วงจรอนุกรม (Series)
              </button>
              <button
                type="button"
                onClick={() => setMode('parallel')}
                className={`min-h-[40px] rounded-lg border px-3 py-2 text-xs font-semibold ${
                  mode === 'parallel'
                    ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                วงจรขนาน (Parallel)
              </button>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700">
              2. แรงดันไฟจากถ่าน: <span className="font-mono text-[#0F4C81]">{voltage} โวลต์ (V)</span>
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {([3, 6, 9] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVoltage(v)}
                  className={`min-h-[38px] rounded-lg border font-mono text-xs font-semibold ${
                    voltage === v
                      ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {v}V
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700">3. ควบคุมสวิตช์และหลอดไฟ</div>
            <div className="mt-1.5 space-y-2">
              <button
                type="button"
                onClick={() => {
                  playCoinCollect();
                  setSwitchClosed((s) => !s);
                }}
                className={`min-h-[40px] w-full rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                  switchClosed ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-slate-800 hover:bg-slate-900'
                }`}
              >
                {switchClosed ? 'สวิตช์กำลังเปิดไฟอยู่ (กดเพื่อปิด)' : 'กดเปิดสวิตช์ไฟ (ปิดวงจร)'}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBulb1Present((b) => !b)}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    bulb1Present
                      ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      : 'border-red-300 bg-red-50 text-red-700'
                  }`}
                >
                  {bulb1Present ? 'ถอดหลอดที่ 1 ออก' : 'ใส่หลอดที่ 1 กลับ'}
                </button>
                <button
                  type="button"
                  onClick={() => setBulb2Present((b) => !b)}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    bulb2Present
                      ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      : 'border-red-300 bg-red-50 text-red-700'
                  }`}
                >
                  {bulb2Present ? 'ถอดหลอดที่ 2 ออก' : 'ใส่หลอดที่ 2 กลับ'}
                </button>
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheckMission()}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              <Zap className="h-4 w-4" />
              ตรวจคำตอบภารกิจที่ {mission.id}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('series');
                setVoltage(6);
                setSwitchClosed(false);
                setBulb1Present(true);
                setBulb2Present(true);
                setFeedback(null);
              }}
              className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-slate-600 hover:bg-slate-50"
              aria-label="รีเซ็ตวงจร"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>

          {alreadyPassed && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              ผ่านห้องทดลองวงจรไฟฟ้าแล้ว
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * LAB 2: DENSITY & BUOYANCY TANK LAB (ห้องทดลองความหนาแน่น ลอย–จม)
 * ============================================================================ */

const LIQUIDS = [
  { id: 'oil', labelTh: 'น้ำมันพืช', density: 0.8, color: '#FEF08A', stroke: '#CA8A04' },
  { id: 'water', labelTh: 'น้ำจืดบริสุทธิ์', density: 1.0, color: '#BAE6FD', stroke: '#0284C7' },
  { id: 'saltwater', labelTh: 'น้ำเกลือเข้มข้น', density: 1.25, color: '#99F6E4', stroke: '#0D9488' },
] as const;

const BASE_DENSITY_MISSIONS = [
  {
    id: 1,
    titleTh: 'ภารกิจที่ 1/3 · ทำให้วัตถุลอยในน้ำจืด',
    goalTh: 'ใช้ของเหลวชนิดแรกเป็นเงื่อนไขควบคุม แล้วปรับมวลและปริมาตรจนวัตถุลอยบนผิวของเหลวนั้น',
    tipTh: 'ลองเปลี่ยนมวล (m) หรือปริมาตร (V) ทีละอย่าง แล้วสังเกตว่าค่า D = m ÷ V และการลอย–จมเปลี่ยนไปอย่างไร',
  },
  {
    id: 2,
    titleTh: 'ภารกิจที่ 2/3 · วัตถุเดิม แต่เปลี่ยนของเหลว',
    goalTh: 'ตั้งความหนาแน่นวัตถุให้อยู่ระหว่าง 1.05 – 1.20 g/cm³ แล้วเลือกของเหลวที่ทำให้วัตถุชิ้นเดิมลอยขึ้นมาได้',
    tipTh: 'เทียบความหนาแน่นของวัตถุกับความหนาแน่นของของเหลวแต่ละชนิดก่อนเลือก ว่าชนิดใดมากกว่ากัน',
  },
  {
    id: 3,
    titleTh: 'ภารกิจที่ 3/3 · สร้างโลหะที่มีความหนาแน่นพอดี 2.00 g/cm³',
    goalTh: 'ปรับมวล (m) และปริมาตร (V) ให้ได้ค่า D = 2.00 g/cm³ พอดี',
    tipTh: 'คำนวณ D = m ÷ V ทุกครั้งที่ปรับค่า แล้วสังเกตว่ามวลกับปริมาตรสัมพันธ์กันอย่างไรเมื่อค่าเข้าใกล้เป้าหมาย',
  },
];

export const DensityScienceLab: React.FC<SingleScienceLabProps> = ({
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
  const DENSITY_MISSIONS = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as DensityMission[])
        : buildDensityMissions(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [missionIdx, setMissionIdx] = useState(() => firstUnclearedIndex(DENSITY_MISSIONS, initialAnswers));
  const [liquidId, setLiquidId] = useState<'oil' | 'water' | 'saltwater'>('water');
  const [massG, setMassG] = useState(80);
  const [volumeCm3, setVolumeCm3] = useState(100);
  const [cleared, setCleared] = useState<number[]>(() => initialClearedIds(DENSITY_MISSIONS, initialAnswers));
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn'; text: string } | null>(null);

  const mission = DENSITY_MISSIONS[missionIdx];
  const liquid = LIQUIDS.find((l) => l.id === liquidId) ?? LIQUIDS[1];
  const density = Math.round((massG / volumeCm3) * 100) / 100;
  const floats = density < liquid.density;
  const neutral = Math.abs(density - liquid.density) < 0.02;

  // Vertical position in tank SVG (water surface at y=72, bottom at y=200)
  const blockY = useMemo(() => {
    if (neutral) return 126;
    if (floats) {
      const submergedFraction = Math.max(0.18, Math.min(0.92, density / liquid.density));
      return Math.round(72 - 52 * (1 - submergedFraction));
    }
    return 154; // resting at bottom
  }, [density, liquid.density, floats, neutral]);

  const handleCheck = async () => {
    let ok: boolean;
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(mission.id, { liquidId, massG, volumeCm3 });
        ok = result.cleared;
      } catch (err) {
        playWrongBuzz();
        setFeedback({
          kind: 'warn',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
        return;
      } finally {
        setChecking(false);
      }
    } else {
      ok =
        liquidId === mission.liquidId &&
        density >= mission.minDensity &&
        density <= mission.maxDensity &&
        (mission.floats === null || floats === mission.floats);
    }

    if (!ok) {
      playWrongBuzz();
      setFeedback({
        kind: 'warn',
        text: `ตอนนี้ D = ${density.toFixed(2)} g/cm³ ใน${liquid.labelTh} (${liquid.density} g/cm³) ยังไม่ตรงเงื่อนไขภารกิจที่ ${mission.id}`,
      });
      return;
    }

    playCorrectChime(mission.id);
    const nextCleared = Array.from(new Set([...cleared, mission.id]));
    setCleared(nextCleared);
    setFeedback({
      kind: 'success',
      text: `ถูกต้อง! D = ${massG} ÷ ${volumeCm3} = ${density.toFixed(2)} g/cm³ (${floats ? 'ลอย' : 'จม'}ใน${liquid.labelTh})`,
    });

    if (nextCleared.length >= DENSITY_MISSIONS.length) {
      playVictoryFanfare();
      void onCompleteLab('density_lab', nextCleared.length);
    } else if (missionIdx < DENSITY_MISSIONS.length - 1) {
      const nextIdx = Math.min(DENSITY_MISSIONS.length - 1, missionIdx + 1);
      setTimeout(() => {
        setMissionIdx(nextIdx);
        setLiquidId(nextIdx % 3 === 0 ? 'water' : nextIdx % 3 === 1 ? 'oil' : 'saltwater');
        setMassG(100);
        setVolumeCm3(nextIdx % 2 === 0 ? 100 : 80);
      }, 900);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[#0F4C81]">{mission.titleTh}</div>
            <div className="text-xs font-bold text-slate-700 tabular-nums">ข้อที่ {missionIdx + 1}/{DENSITY_MISSIONS.length} · ผ่านแล้ว {cleared.length}/{DENSITY_MISSIONS.length} ภารกิจ{alreadyPassed ? ` · ${visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}` : ''}</div>
            <h3 className="mt-0.5 text-base font-bold text-slate-900">{mission.goalTh}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 max-w-full max-h-32 overflow-y-auto">
            {DENSITY_MISSIONS.map((m, idx) => {
              const done = cleared.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMissionIdx(idx);
                    setLiquidId(idx % 3 === 0 ? 'water' : idx % 3 === 1 ? 'oil' : 'saltwater');
                    setMassG(100);
                    setVolumeCm3(idx % 2 === 0 ? 100 : 80);
                    setFeedback(null);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    missionIdx === idx
                      ? 'bg-white text-slate-900 shadow-xs'
                      : done
                        ? 'text-emerald-700'
                        : 'text-slate-600'
                  }`}
                >
                  ข้อ {m.id} {done ? '✓' : ''}
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{mission.tipTh}</span>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Beaker Simulation */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              ถังทดลอง: {liquid.labelTh} ({liquid.density.toFixed(2)} g/cm³)
            </span>
            <span
              className={`font-mono font-bold tabular-nums ${
                floats ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              สถานะ: {neutral ? 'ลอยปริ่มน้ำ (D = ของเหลว)' : floats ? 'ลอยตัว (D < ของเหลว)' : 'จมลงก้นถัง (D > ของเหลว)'}
            </span>
          </div>

          <div className="mt-3 flex items-center justify-center">
            <svg viewBox="0 0 380 240" className="w-full max-w-[420px] h-auto" role="img" aria-label="ถังทดลองความหนาแน่น ลอยและจม">
              {/* Liquid fill */}
              <rect x="75" y="72" width="230" height="140" rx="6" fill={liquid.color} opacity="0.82" />
              {/* Liquid surface line */}
              <line x1="75" y1="72" x2="305" y2="72" stroke={liquid.stroke} strokeWidth="2.5" />

              {/* Test Object Block */}
              <g style={{ transform: `translate(160px, ${blockY}px)`, transition: 'transform 380ms cubic-bezier(0.16, 1, 0.3, 1)' }}>
                <rect
                  x="0"
                  y="0"
                  width="60"
                  height="52"
                  rx="8"
                  fill={floats ? '#0F4C81' : '#334155'}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text x="30" y="24" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="monospace">
                  {density.toFixed(2)}
                </text>
                <text x="30" y="40" textAnchor="middle" fill="#CBD5E1" fontSize="9">
                  g/cm³
                </text>
              </g>

              {/* Beaker Glass Outline */}
              <path
                d="M72 34 L72 214 Q72 220 78 220 L302 220 Q308 220 308 214 L308 34"
                fill="none"
                stroke="#334155"
                strokeWidth="3.5"
              />
              {/* Measurement ticks */}
              {[100, 140, 180].map((y, idx) => (
                <g key={y}>
                  <line x1="74" y1={y} x2="88" y2={y} stroke="#475569" strokeWidth="1.5" />
                  <text x="58" y={y + 3} textAnchor="end" fill="#64748B" fontSize="9" fontFamily="monospace">
                    {(3 - idx) * 100}mL
                  </text>
                </g>
              ))}
            </svg>
          </div>

          <div className="mt-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-center font-mono text-sm font-bold text-slate-900 tabular-nums">
            D = m ÷ V = {massG} g ÷ {volumeCm3} cm³ ={' '}
            <span className="text-[#0F4C81]">{density.toFixed(2)} g/cm³</span>
          </div>
        </div>

        {/* Right: Controls */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div>
            <div className="text-xs font-semibold text-slate-700">1. เลือกของเหลวในถังทดลอง</div>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {LIQUIDS.map((liq) => (
                <button
                  key={liq.id}
                  type="button"
                  onClick={() => setLiquidId(liq.id)}
                  className={`min-h-[42px] rounded-lg border px-2 py-1.5 text-center text-xs font-semibold ${
                    liquidId === liq.id
                      ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div>{liq.labelTh}</div>
                  <div className="font-mono text-[10px] font-normal text-slate-500 tabular-nums">
                    {liq.density} g/cm³
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <label htmlFor="density-mass-slider">2. มวลของวัตถุ (m)</label>
              <span className="font-mono text-[#0F4C81] tabular-nums">{massG} กรัม (g)</span>
            </div>
            <input
              id="density-mass-slider"
              type="range"
              min={20}
              max={240}
              step={10}
              value={massG}
              onChange={(e) => setMassG(Number(e.target.value))}
              className="mt-2 w-full accent-[#0F4C81]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <label htmlFor="density-vol-slider">3. ปริมาตรของวัตถุ (V)</label>
              <span className="font-mono text-[#0F4C81] tabular-nums">{volumeCm3} ลบ.ซม. (cm³)</span>
            </div>
            <input
              id="density-vol-slider"
              type="range"
              min={20}
              max={200}
              step={10}
              value={volumeCm3}
              onChange={(e) => setVolumeCm3(Number(e.target.value))}
              className="mt-2 w-full accent-[#0F4C81]"
            />
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700">ตัวอย่างวัตถุสำเร็จรูป</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {[
                { name: 'ไม้ (0.6)', m: 60, v: 100 },
                { name: 'น้ำแข็ง (0.9)', m: 90, v: 100 },
                { name: 'ไข่ไก่ (1.1)', m: 110, v: 100 },
                { name: 'โลหะ (2.0)', m: 120, v: 60 },
              ].map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    setMassG(p.m);
                    setVolumeCm3(p.v);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleCheck()}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <Droplets className="h-4 w-4" />
            ตรวจคำตอบภารกิจที่ {mission.id}
          </button>

          {alreadyPassed && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              ผ่านห้องทดลองความหนาแน่นแล้ว
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * LAB 3: MOON PHASES & ECLIPSE ORBIT LAB (ห้องทดลองข้างขึ้น–ข้างแรม)
 * ============================================================================ */

const BASE_ASTRO_MISSIONS = [
  {
    id: 1,
    titleTh: 'ภารกิจที่ 1/3 · ค้นหาตำแหน่งที่เห็นดวงจันทร์สว่างเต็มดวง',
    goalTh: 'เลื่อนดวงจันทร์ไปรอบโลกจนเห็นด้านสว่างของดวงจันทร์มากที่สุด สังเกตตำแหน่งของโลกเทียบกับดวงอาทิตย์และดวงจันทร์',
    tipTh: 'สังเกตว่าเมื่อเห็นด้านสว่างมากที่สุด ดวงจันทร์อยู่ฝั่งใดของโลกเมื่อเทียบกับดวงอาทิตย์',
  },
  {
    id: 2,
    titleTh: 'ภารกิจที่ 2/3 · ค้นหาตำแหน่งที่มองไม่เห็นด้านสว่างของดวงจันทร์',
    goalTh: 'เลื่อนดวงจันทร์ไปรอบโลกจนด้านสว่างหันออกจากโลกมากที่สุด สังเกตว่าดวงจันทร์อยู่ตรงไหนเทียบกับดวงอาทิตย์และโลก',
    tipTh: 'สังเกตตำแหน่งที่ดวงจันทร์อยู่แนวเดียวกับดวงอาทิตย์และโลก ว่าวัตถุใดอยู่ตรงกลาง',
  },
  {
    id: 3,
    titleTh: 'ภารกิจที่ 3/3 · หาตำแหน่งที่เห็นดวงจันทร์สว่างครึ่งดวง',
    goalTh: 'เลื่อนดวงจันทร์ไปรอบโลกจนเห็นด้านสว่างเพียงครึ่งหนึ่ง โดยเป็นช่วงที่ดวงจันทร์กำลังสว่างเพิ่มขึ้น',
    tipTh: 'สังเกตว่าด้านสว่างอยู่ฝั่งใด และตำแหน่งนี้อยู่ระหว่างตำแหน่งเดือนดับกับตำแหน่งเต็มดวงอย่างไร',
  },
];

function describeMoonPhase(angleDeg: number): {
  thaiName: string;
  litPct: number;
  eclipseNote: string;
} {
  const a = ((angleDeg % 360) + 360) % 360;
  const litPct = Math.round(((1 - Math.cos((a * Math.PI) / 180)) / 2) * 100);
  if (a <= 15 || a >= 345) {
    return {
      thaiName: 'แรม 15 ค่ำ (วันเดือนดับ · New Moon)',
      litPct,
      eclipseNote: 'เรียงตัวแนวเดียวกับสุริยุปราคา (อาทิตย์ — จันทร์ — โลก)',
    };
  }
  if (a < 75) return { thaiName: 'ข้างขึ้น (เสี้ยวแรก · ขึ้น 3–6 ค่ำ)', litPct, eclipseNote: 'ยังไม่เรียงตัวเกิดอุปราคา' };
  if (a <= 105) return { thaiName: 'ขึ้น 8 ค่ำ (สว่างครึ่งดวง · First Quarter)', litPct, eclipseNote: 'ทำมุมฉาก 90° (น้ำตาย)' };
  if (a < 165) return { thaiName: 'ข้างขึ้น (ค่อนดวง · ขึ้น 11–13 ค่ำ)', litPct, eclipseNote: 'ยังไม่เรียงตัวเกิดอุปราคา' };
  if (a <= 195) {
    return {
      thaiName: 'ขึ้น 15 ค่ำ (วันเพ็ญเต็มดวง · Full Moon)',
      litPct,
      eclipseNote: 'เรียงตัวแนวเดียวกับจันทรุปราคา (อาทิตย์ — โลก — จันทร์)',
    };
  }
  if (a < 255) return { thaiName: 'ข้างแรม (ค่อนดวง · แรม 3–6 ค่ำ)', litPct, eclipseNote: 'ยังไม่เรียงตัวเกิดอุปราคา' };
  if (a <= 285) return { thaiName: 'แรม 8 ค่ำ (สว่างครึ่งดวง · Last Quarter)', litPct, eclipseNote: 'ทำมุมฉาก 270° (น้ำตาย)' };
  return { thaiName: 'ข้างแรม (เสี้ยวท้าย · แรม 11–13 ค่ำ)', litPct, eclipseNote: 'ยังไม่เรียงตัวเกิดอุปราคา' };
}

export const AstronomyScienceLab: React.FC<SingleScienceLabProps> = ({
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
  const ASTRO_MISSIONS = useMemo(
    () =>
      serverMissions && serverMissions.length > 0
        ? (serverMissions as unknown as AstroMission[])
        : buildAstroMissions(normalizeMissionCount(missionCount), dailySeed),
    [serverMissions, missionCount, dailySeed]
  );
  const [missionIdx, setMissionIdx] = useState(() => firstUnclearedIndex(ASTRO_MISSIONS, initialAnswers));
  const [angleDeg, setAngleDeg] = useState(45);
  const [cleared, setCleared] = useState<number[]>(() => initialClearedIds(ASTRO_MISSIONS, initialAnswers));
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn'; text: string } | null>(null);

  const mission = ASTRO_MISSIONS[missionIdx];
  const phase = useMemo(() => describeMoonPhase(angleDeg), [angleDeg]);

  // Earth center at (270, 125), Sun on left at x=45, orbit radius = 78
  // Angle 0 deg -> Moon between Sun and Earth (x = 270 - 78 = 192, y = 125)
  const rad = (angleDeg * Math.PI) / 180;
  const moonX = 270 - Math.cos(rad) * 78;
  const moonY = 125 - Math.sin(rad) * 78;

  const handleCheck = async () => {
    let ok: boolean;
    if (onCheckMission) {
      if (checking) return;
      setChecking(true);
      try {
        const result = await onCheckMission(mission.id, { angleDeg });
        ok = result.cleared;
      } catch (err) {
        playWrongBuzz();
        setFeedback({
          kind: 'warn',
          text: err instanceof Error ? err.message : 'ตรวจคำตอบกับเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่',
        });
        return;
      } finally {
        setChecking(false);
      }
    } else {
      const norm = ((angleDeg % 360) + 360) % 360;
      const target = mission.targetAngle ?? 0;
      const diff = Math.min(Math.abs(norm - target), 360 - Math.abs(norm - target));
      ok = diff <= (mission.tolerance ?? 10);
    }

    if (!ok) {
      playWrongBuzz();
      setFeedback({
        kind: 'warn',
        text: `ตอนนี้มุม ${angleDeg}° (${phase.thaiName}) ยังไม่ตรงเป้าหมายภารกิจที่ ${mission.id} ลองเลื่อนสไลเดอร์อีกครั้งครับ`,
      });
      return;
    }

    playCorrectChime(mission.id);
    const nextCleared = Array.from(new Set([...cleared, mission.id]));
    setCleared(nextCleared);
    setFeedback({
      kind: 'success',
      text: `ถูกต้อง! มุม ${angleDeg}° คือ ${phase.thaiName} — ${phase.eclipseNote}`,
    });

    if (nextCleared.length >= ASTRO_MISSIONS.length) {
      playVictoryFanfare();
      void onCompleteLab('astronomy_lab', nextCleared.length);
    } else if (missionIdx < ASTRO_MISSIONS.length - 1) {
      const nextIdx = Math.min(ASTRO_MISSIONS.length - 1, missionIdx + 1);
      const nextMission = ASTRO_MISSIONS[nextIdx];
      const freshAngle = nextMission.startAngleDeg ?? ((nextMission.targetAngle ?? 0) + 120) % 360;
      setTimeout(() => {
        setMissionIdx(nextIdx);
        setAngleDeg(freshAngle);
      }, 900);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[#0F4C81]">{mission.titleTh}</div>
            <div className="text-xs font-bold text-slate-700 tabular-nums">ข้อที่ {missionIdx + 1}/{ASTRO_MISSIONS.length} · ผ่านแล้ว {cleared.length}/{ASTRO_MISSIONS.length} ภารกิจ{alreadyPassed ? ` · ${visualLabStatusLabel(true, todayPassed ? 'today' : null, 'today')}` : ''}</div>
            <h3 className="mt-0.5 text-base font-bold text-slate-900">{mission.goalTh}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 max-w-full max-h-32 overflow-y-auto">
            {ASTRO_MISSIONS.map((m, idx) => {
              const done = cleared.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMissionIdx(idx);
                    setAngleDeg(m.startAngleDeg ?? ((m.targetAngle ?? 0) + 120) % 360);
                    setFeedback(null);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                    missionIdx === idx
                      ? 'bg-white text-slate-900 shadow-xs'
                      : done
                        ? 'text-emerald-700'
                        : 'text-slate-600'
                  }`}
                >
                  ข้อ {m.id} {done ? '✓' : ''}
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{mission.tipTh}</span>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Space Orbit Diagram */}
        <div className="rounded-xl border border-slate-200 bg-slate-950 p-5 text-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-white">แบบจำลองวงโคจร (มุมมองด้านบน)</span>
            <span className="font-mono text-amber-300 tabular-nums">
              มุมโคจร {angleDeg}° · ความสว่างที่เห็น {phase.litPct}%
            </span>
          </div>

          <div className="mt-3 flex items-center justify-center">
            <svg viewBox="0 0 460 270" className="w-full max-w-[500px] h-auto" role="img" aria-label="แบบจำลองวงโคจรดวงจันทร์รอบโลก">
              {/* Sun Rays */}
              {[58, 96, 135, 174, 212].map((y) => (
                <line key={y} x1="88" y1={y} x2="164" y2={y} stroke="#FDE047" strokeWidth="1" strokeDasharray="4 4" opacity="0.4" />
              ))}
              {/* Sun */}
              <circle cx="46" cy="135" r="38" fill="#F59E0B" />
              <circle cx="46" cy="135" r="32" fill="#FDE047" />
              <text x="46" y="139" textAnchor="middle" fill="#451A03" fontSize="10.5" fontWeight="700">
                ดวงอาทิตย์
              </text>

              {/* Orbit Circle */}
              <circle cx="285" cy="135" r="78" fill="none" stroke="#334155" strokeWidth="1.5" strokeDasharray="5 5" />

              {/* Earth */}
              <circle cx="285" cy="135" r="22" fill="#0284C7" stroke="#38BDF8" strokeWidth="1.5" />
              {/* Earth Night Hemisphere (right half) */}
              <path d="M 285 113 A 22 22 0 0 1 285 157 Z" fill="#0F172A" opacity="0.72" />
              <text x="285" y="172" textAnchor="middle" fill="#CBD5E1" fontSize="10" fontWeight="600">
                โลก
              </text>

              {/* Moon (offset +15, +10 from old center) */}
              {(() => {
                const mx = moonX + 15;
                const my = moonY + 10;
                const rad = Math.atan2(my - 135, mx - 285);
                const lx = Math.cos(rad) * 28;
                const ly = Math.sin(rad) * 24 + 4;
                return (
                  <g transform={`translate(${mx}, ${my})`}>
                    <circle cx="0" cy="0" r="13" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.5" />
                    <path d="M 0 -13 A 13 13 0 0 1 0 13 Z" fill="#1E293B" />
                    <text x={lx} y={ly} textAnchor="middle" fill="#FDE047" fontSize="9.5" fontWeight="700">
                      จันทร์
                    </text>
                  </g>
                );
              })()}

              {/* Key Angle Markers (placed cleanly outside Moon label radius) */}
              <text x="166" y="139" textAnchor="end" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">0°</text>
              <text x="285" y="20" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">90°</text>
              <text x="408" y="139" textAnchor="start" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">180°</text>
              <text x="285" y="256" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">270°</text>
            </svg>
          </div>

          <div className="mt-2 rounded-lg border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs">
            <div className="font-bold text-amber-300">{phase.thaiName}</div>
            <div className="mt-0.5 text-slate-300">{phase.eclipseNote}</div>
          </div>
        </div>

        {/* Right: Controls + Earth View Preview */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          {/* Earth View of Moon */}
          <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-950 p-4 text-white">
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-700 bg-slate-900">
              <div
                className="h-full bg-amber-200 transition-all"
                style={{
                  width: `${phase.litPct}%`,
                  marginLeft: angleDeg <= 180 ? 'auto' : '0',
                  marginRight: angleDeg > 180 ? 'auto' : '0',
                }}
              />
            </div>
            <div className="text-xs">
              <div className="text-slate-400">ภาพดวงจันทร์ที่มองเห็นจากโลก</div>
              <div className="mt-0.5 font-bold text-white">{phase.thaiName}</div>
              <div className="mt-0.5 font-mono text-[11px] text-amber-300 tabular-nums">
                สว่าง {phase.litPct}%
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <label htmlFor="moon-angle-slider">มุมวงโคจรดวงจันทร์ (องศา)</label>
              <span className="font-mono text-[#0F4C81] tabular-nums">{angleDeg}°</span>
            </div>
            <input
              id="moon-angle-slider"
              type="range"
              min={0}
              max={360}
              step={5}
              value={angleDeg}
              onChange={(e) => setAngleDeg(Number(e.target.value))}
              className="mt-2 w-full accent-[#0F4C81]"
            />
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {[
                { label: 'แรม 15 (0°)', deg: 0 },
                { label: 'ขึ้น 8 (90°)', deg: 90 },
                { label: 'ขึ้น 15 (180°)', deg: 180 },
                { label: 'แรม 8 (270°)', deg: 270 },
              ].map((pt) => (
                <button
                  key={pt.deg}
                  type="button"
                  onClick={() => setAngleDeg(pt.deg)}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                    angleDeg === pt.deg
                      ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleCheck()}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <Moon className="h-4 w-4" />
            ตรวจคำตอบภารกิจที่ {mission.id}
          </button>

          {alreadyPassed && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              ผ่านห้องทดลองข้างขึ้น–ข้างแรมแล้ว
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
