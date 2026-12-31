/**
 * เทสต์ป้ายสรุป Fun Lab: แยกปลดล็อกถาวร (x/8) ออกจากวันนี้ทำแล้ว (y/8)
 * ทั้ง 3 วิชา คณิต/อังกฤษ/วิทยาศาสตร์
 * รัน: npx tsx scripts/funLabSummaryLabelTests.ts
 */
import {
  createDefaultMathFoundationProgress,
  evaluateMathFoundationGate,
  MATH_VISUAL_LAB_IDS,
  MATH_REQUIRED_STAGE_IDS,
} from '../src/lib/mathFunLabTypes.ts';
import {
  createDefaultEnglishFoundationProgress,
  evaluateEnglishFoundationGate,
  ENGLISH_VISUAL_LAB_IDS,
  ENGLISH_REQUIRED_STAGE_IDS,
} from '../src/lib/englishFunLabTypes.ts';
import {
  createDefaultScienceFoundationProgress,
  evaluateScienceFoundationGate,
  SCIENCE_VISUAL_LAB_IDS,
  SCIENCE_REQUIRED_STAGE_IDS,
} from '../src/lib/scienceFunLabTypes.ts';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) { failures += 1; console.error('FAIL:', msg); }
}

const TODAY = '2026-12-31';
const YESTERDAY = '2026-12-30';

type Entry = { passed: boolean; lastDailyPassedDate: string };
function setAll(
  labs: Record<string, Entry>,
  stages: Record<string, Entry>,
  labIds: readonly string[],
  stageIds: readonly string[],
  passedDate: string,
  todayLabIds: readonly string[] = [],
  todayStageIds: readonly string[] = [],
) {
  for (const id of labIds) {
    labs[id].passed = true;
    labs[id].lastDailyPassedDate = todayLabIds.includes(id) ? TODAY : passedDate;
  }
  for (const id of stageIds) {
    stages[id].passed = true;
    stages[id].lastDailyPassedDate = todayStageIds.includes(id) ? TODAY : passedDate;
  }
}

const subjects = [
  {
    name: 'math',
    make: () => createDefaultMathFoundationProgress('u1'),
    labIds: MATH_VISUAL_LAB_IDS as readonly string[],
    stageIds: MATH_REQUIRED_STAGE_IDS as readonly string[],
    evaluate: (progress: never) =>
      evaluateMathFoundationGate({ role: 'STUDENT', progress, todayKey: TODAY }),
  },
  {
    name: 'english',
    make: () => createDefaultEnglishFoundationProgress('u1'),
    labIds: ENGLISH_VISUAL_LAB_IDS as readonly string[],
    stageIds: ENGLISH_REQUIRED_STAGE_IDS as readonly string[],
    evaluate: (progress: never) =>
      evaluateEnglishFoundationGate({ role: 'STUDENT', progress, todayKey: TODAY }),
  },
  {
    name: 'science',
    make: () => createDefaultScienceFoundationProgress('u1'),
    labIds: SCIENCE_VISUAL_LAB_IDS as readonly string[],
    stageIds: SCIENCE_REQUIRED_STAGE_IDS as readonly string[],
    evaluate: (progress: never) =>
      evaluateScienceFoundationGate({ role: 'STUDENT', progress, mandatoryEnabled: true, todayKey: TODAY }),
  },
];

for (const s of subjects) {
  // 1) ผ่านถาวร 8/8 แต่วันนี้ยังไม่ทำเลย -> วันนี้ 0/8 ปลดล็อกยังอยู่
  {
    const p = s.make();
    setAll(p.labs, p.stages, s.labIds, s.stageIds, YESTERDAY);
    const g = s.evaluate(p as never);
    check(g.totalPassedUnits === 8 && g.totalRequiredUnits === 8, `${s.name} permanent 8/8`);
    check(g.totalTodayUnits === 0 && g.labsTodayCount === 0 && g.stagesTodayCount === 0, `${s.name} today 0/8`);
    check(g.isPassed && g.isUnlocked && !g.isBlocked, `${s.name} still unlocked`);
  }
  // 2) วันนี้ทำบางด่าน (ห้องภาพ 2 + ด่าน 1) -> วันนี้ 3/8
  {
    const p = s.make();
    setAll(p.labs, p.stages, s.labIds, s.stageIds, YESTERDAY, s.labIds.slice(0, 2), s.stageIds.slice(0, 1));
    const g = s.evaluate(p as never);
    check(g.labsTodayCount === 2 && g.stagesTodayCount === 1 && g.totalTodayUnits === 3, `${s.name} today 3/8`);
    check(g.totalPassedUnits === 8, `${s.name} permanent still 8/8`);
  }
  // 3) วันนี้ครบ 8/8
  {
    const p = s.make();
    setAll(p.labs, p.stages, s.labIds, s.stageIds, TODAY);
    const g = s.evaluate(p as never);
    check(g.totalTodayUnits === 8 && g.labsTodayCount === 3 && g.stagesTodayCount === 5, `${s.name} today 8/8`);
  }
  // 4) ยังไม่ปลดล็อก: ผ่านถาวรบางส่วน วันนี้ทำ 1 ด่านที่ยังไม่เคยผ่านถาวร
  {
    const p = s.make();
    (p.labs as Record<string, Entry>)[s.labIds[0]].passed = true;
    (p.labs as Record<string, Entry>)[s.labIds[0]].lastDailyPassedDate = YESTERDAY;
    (p.stages as Record<string, Entry>)[s.stageIds[0]].lastDailyPassedDate = TODAY;
    const g = s.evaluate(p as never);
    check(g.totalPassedUnits === 1, `${s.name} permanent 1/8`);
    check(g.totalTodayUnits === 1 && g.stagesTodayCount === 1, `${s.name} today counts daily date`);
    check(!g.isPassed && g.isBlocked, `${s.name} still blocked`);
  }
  // 5) ไม่ส่ง todayKey ก็ไม่พัง (ใช้วันไทยปัจจุบัน)
  {
    const p = s.make();
    const g = s.name === 'science'
      ? evaluateScienceFoundationGate({ role: 'STUDENT', progress: p as never, mandatoryEnabled: true })
      : s.name === 'math'
        ? evaluateMathFoundationGate({ role: 'STUDENT', progress: p as never })
        : evaluateEnglishFoundationGate({ role: 'STUDENT', progress: p as never });
    check(g.totalTodayUnits === 0 && g.totalPassedUnits === 0, `${s.name} default todayKey`);
  }
}

if (failures > 0) {
  console.error(`funLabSummaryLabelTests: ${failures} failure(s)`);
  process.exit(1);
}
console.log('funLabSummaryLabelTests: all checks passed (3 subjects x 5 cases)');
