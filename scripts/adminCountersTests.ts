/**
 * Admin counter agreement: local SQLite empty after deploy, Turso has
 * the truth. Every panel must derive online / foundation / homework
 * from the same definitions in server/adminCounters.ts.
 * รัน: npx tsx scripts/adminCountersTests.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  foundationCountsForStudent,
  homeworkCountsForStudent,
  isAdminOnline,
  parseAssignmentDueMs,
} from '../server/adminCounters.ts';
import {
  MATH_REQUIRED_STAGE_IDS,
  MATH_VISUAL_LAB_IDS,
} from '../src/lib/mathFunLabTypes.ts';
import {
  ENGLISH_REQUIRED_STAGE_IDS,
  ENGLISH_VISUAL_LAB_IDS,
} from '../src/lib/englishFunLabTypes.ts';
import {
  SCIENCE_REQUIRED_STAGE_IDS,
  SCIENCE_VISUAL_LAB_IDS,
} from '../src/lib/scienceFunLabTypes.ts';

const nowMs = Date.parse('2027-01-02T01:00:00.000Z'); // 08:00 Bangkok
const iso = (ms: number) => new Date(ms).toISOString();

// Online: no local presence (empty after deploy), Turso session fresh.
assert.equal(
  isAdminOnline({ nowMs, presenceSeenAt: null, sessionSeenAt: iso(nowMs - 60_000) }),
  true,
  'session seen 1m ago is online even with empty local presence'
);
assert.equal(
  isAdminOnline({ nowMs, presenceSeenAt: null, sessionSeenAt: iso(nowMs - 6 * 60_000) }),
  false,
  'session seen 6m ago is offline'
);
assert.equal(
  isAdminOnline({ nowMs, presenceSeenAt: iso(nowMs - 30_000), sessionSeenAt: null }),
  true,
  'fresh heartbeat is online'
);
assert.equal(
  isAdminOnline({
    nowMs,
    presenceSeenAt: iso(nowMs - 120_000),
    presenceState: 'PAUSED',
    sessionSeenAt: null,
  }),
  true,
  'paused tab within 150s is online'
);

// Foundation: Turso rows complete (24/24), local mirror empty.
function completeRaw(labIds: readonly string[], stageIds: readonly string[]) {
  return {
    labs: Object.fromEntries(
      labIds.map((id) => [id, { passed: true, lastDailyPassedDate: '2027-01-02' }])
    ),
    stages: Object.fromEntries(
      stageIds.map((id) => [
        id,
        { passed: true, bestScore: 10, totalQuestions: 10, lastDailyPassedDate: '2027-01-02' },
      ])
    ),
  };
}
const tursoFoundation = new Map<string, unknown>([
  ['math:u1', completeRaw(MATH_VISUAL_LAB_IDS, MATH_REQUIRED_STAGE_IDS)],
  ['english:u1', completeRaw(ENGLISH_VISUAL_LAB_IDS, ENGLISH_REQUIRED_STAGE_IDS)],
  ['science:u1', completeRaw(SCIENCE_VISUAL_LAB_IDS, SCIENCE_REQUIRED_STAGE_IDS)],
]);
const counts = foundationCountsForStudent(tursoFoundation, new Map(), 'u1', '2027-01-02');
for (const subject of ['math', 'english', 'science'] as const) {
  assert.equal(counts[subject].permanentUnits, 8, `${subject} permanent 8/8 from Turso`);
  assert.equal(counts[subject].completed, true, `${subject} completed`);
}
assert.equal(
  counts.math.permanentUnits + counts.english.permanentUnits + counts.science.permanentUnits,
  24,
  'permanent total 24/24 agrees with today panel'
);
// Stale local mirror must never override Turso.
const staleLocal = new Map<string, unknown>([['math:u1', { labs: {}, stages: {} }]]);
assert.equal(
  foundationCountsForStudent(tursoFoundation, staleLocal, 'u1', '2027-01-02').math
    .permanentUnits,
  8,
  'empty local mirror does not drag Turso foundation to 0'
);

// Homework: มังกร P4 ค้าง 4 ส่ง 5; มะลิ P6 ค้าง 8 เกินกำหนด 4 ส่ง 1.
const assignments = [
  ...Array.from({ length: 9 }, (_, i) => ({
    id: `p4-${i}`,
    active: true,
    dueAt: '2027-01-03T21:00',
    targetStudentIds: [] as string[],
    targetGradeLevels: [] as string[],
    targetGradeLevel: 'P4',
  })),
  ...Array.from({ length: 9 }, (_, i) => ({
    id: `p6-${i}`,
    active: true,
    // First 4 already past due in Bangkok time.
    dueAt: i < 4 ? '2027-01-01T21:00' : '2027-01-03T21:00',
    targetStudentIds: [] as string[],
    targetGradeLevels: [] as string[],
    targetGradeLevel: 'P6',
  })),
  {
    id: 'archived',
    active: false,
    dueAt: '2027-01-01T21:00',
    targetStudentIds: [] as string[],
    targetGradeLevels: [] as string[],
    targetGradeLevel: 'ALL',
  },
];
const mung = homeworkCountsForStudent(
  assignments,
  new Set(['p4-0', 'p4-1', 'p4-2', 'p4-3', 'p4-4']),
  'mung',
  'P4',
  nowMs
);
assert.deepEqual(mung, { open: 9, pending: 4, overdue: 0, submitted: 5 });
const mali = homeworkCountsForStudent(assignments, new Set(['p6-8']), 'mali', 'P6', nowMs);
assert.deepEqual(mali, { open: 9, pending: 8, overdue: 4, submitted: 1 });

// Due parsing is Bangkok wall-clock in every panel.
assert.equal(parseAssignmentDueMs('2027-01-02T08:00'), nowMs);

// Source guards: panels share the definitions, no local-only counters.
const overview = readFileSync(new URL('../server/adminCommandRoutes.ts', import.meta.url), 'utf8');
assert.ok(overview.includes('foundationCountsForStudent'), 'overview uses shared foundation');
assert.ok(overview.includes('englishFoundationPassedUnits'), 'overview sends english units');
assert.ok(overview.includes('scienceFoundationPassedUnits'), 'overview sends science units');
assert.ok(!overview.includes("FROM user_math_foundation')"), 'no math-only local read');
const suite = readFileSync(new URL('../server/learningSuiteRoutes.ts', import.meta.url), 'utf8');
assert.ok(suite.includes('homeworkTotalsForStudents'), 'homework tab uses shared counts');
assert.ok(suite.includes('isAdminOnline'), 'homework tab uses shared online');
assert.ok(!suite.includes('ONLINE_WINDOW_MS'), 'no 90s local-only online window');
const analysis = readFileSync(new URL('../server/studentAnalysis.ts', import.meta.url), 'utf8');
assert.ok(analysis.includes('parseAssignmentDueMs'), 'analysis parses due as Bangkok');

console.log('adminCountersTests: PASS');
