/**
 * Homework counters agreement: assignments/submissions live only in
 * Turso, local SQLite is empty after a deploy. The homework tab
 * headline, per-student rows and per-student analysis must all read
 * the same definitions (server/adminCounters.ts).
 * รัน: npx tsx scripts/homeworkCountersTests.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assignmentTargetsStudent,
  homeworkCountsForStudent,
  homeworkTotalsForStudents,
} from '../server/adminCounters.ts';

const nowMs = Date.parse('2027-01-02T13:12:00.000Z'); // 20:12 Bangkok

function hw(
  id: string,
  dueAt: string,
  extra: Partial<{
    active: boolean;
    targetStudentIds: string[];
    targetGradeLevels: string[];
    targetGradeLevel: string;
  }> = {}
) {
  return {
    id,
    active: extra.active ?? true,
    dueAt,
    targetStudentIds: extra.targetStudentIds ?? [],
    targetGradeLevels: extra.targetGradeLevels ?? [],
    targetGradeLevel: extra.targetGradeLevel ?? 'P6',
  };
}

// อาการจริงคืน 2 ม.ค.2570: มะลิ ป.6 ค้าง 9 เกินกำหนด 4 ส่งแล้ว 3
// (เปิดอยู่ 12 ชิ้น) ส่วนแผงสั่งการบ้านแสดง 0 ทุกตัวเลข.
const assignments = [
  // 4 overdue pending
  ...Array.from({ length: 4 }, (_, i) => hw(`mali-overdue-${i}`, '2027-01-01T21:00')),
  // 5 pending not yet due
  ...Array.from({ length: 5 }, (_, i) => hw(`mali-pending-${i}`, '2027-01-03T21:00')),
  // 3 submitted (one of them past due: submitted is never pending/overdue)
  hw('mali-done-0', '2027-01-01T21:00'),
  hw('mali-done-1', '2027-01-03T21:00'),
  hw('mali-done-2', '2027-01-03T21:00'),
  // มังกร ป.4: 2 pending, 1 submitted
  hw('mung-pending-0', '2027-01-03T21:00', { targetGradeLevel: 'P4' }),
  hw('mung-pending-1', '2027-01-01T21:00', { targetGradeLevel: 'P4' }),
  hw('mung-done-0', '2027-01-03T21:00', { targetGradeLevel: 'P4' }),
  // Named-student assignment whose grade fields disagree: counting and
  // student access must agree it belongs to มะลิ.
  hw('mali-named', '2027-01-03T21:00', {
    targetStudentIds: ['mali'],
    targetGradeLevels: ['P4'],
    targetGradeLevel: 'P4',
  }),
  // Archived and hidden-account-only work never counts.
  hw('archived', '2027-01-01T21:00', { active: false }),
  hw('hidden-only', '2027-01-01T21:00', { targetStudentIds: ['hidden-test'] }),
];

const submittedByStudent = new Map<string, Set<string>>([
  ['mali', new Set(['mali-done-0', 'mali-done-1', 'mali-done-2'])],
  ['mung', new Set(['mung-done-0'])],
  // Hidden/test submitter must not leak into visible totals.
  ['hidden-test', new Set(['hidden-only', 'mali-done-0'])],
]);

const visibleStudents = [
  { id: 'mali', gradeLevel: 'P6' },
  { id: 'mung', gradeLevel: 'P4' },
];

const { totals, perStudent } = homeworkTotalsForStudents(
  assignments,
  submittedByStudent,
  visibleStudents,
  nowMs
);

// มะลิ: 12 grade-targeted + 1 named = open 13, pending 10 (9 + named),
// overdue 4, submitted 3. Without the named row this is exactly the
// analysis panel's ค้าง 9 เกินกำหนด 4 ส่งแล้ว 3.
assert.deepEqual(perStudent.get('mali'), {
  open: 13,
  pending: 10,
  overdue: 4,
  submitted: 3,
});
const maliGradeOnly = homeworkCountsForStudent(
  assignments.filter((a) => a.id !== 'mali-named'),
  submittedByStudent.get('mali')!,
  'mali',
  'P6',
  nowMs
);
assert.deepEqual(maliGradeOnly, { open: 12, pending: 9, overdue: 4, submitted: 3 });
assert.deepEqual(perStudent.get('mung'), {
  open: 3,
  pending: 2,
  overdue: 1,
  submitted: 1,
});

// Headline totals = sum over visible students only; overdue is a
// subset of pending, never added on top; submitted never pending.
assert.deepEqual(totals, { open: 16, pending: 12, overdue: 5, submitted: 4 });
assert.equal(totals.open, totals.pending + totals.submitted);
assert.ok(totals.overdue <= totals.pending);
assert.equal(perStudent.has('hidden-test'), false, 'hidden account not aggregated');

// Targeting rule shared by counters, analysis and student access.
const named = assignments.find((a) => a.id === 'mali-named')!;
assert.equal(assignmentTargetsStudent(named, 'mali', 'P6'), true);
assert.equal(assignmentTargetsStudent(named, 'mung', 'P4'), false);

// Source guards: every panel reads the shared Turso truth, auxiliary
// local reads cannot zero the homework tab, and a failed load is
// shown as an error instead of fake zeros.
const suite = readFileSync(new URL('../server/learningSuiteRoutes.ts', import.meta.url), 'utf8');
assert.ok(suite.includes('homeworkTotalsForStudents'), 'homework tab uses shared totals');
assert.ok(suite.includes('homeworkTotals,'), 'endpoint returns headline totals');
assert.ok(
  suite.includes('presenceRows = []'),
  'empty local presence after deploy cannot zero the panel'
);
assert.ok(
  suite.includes("ORDER BY created_at DESC LIMIT 500'"),
  'student window matches analysis/admin window'
);
assert.ok(
  !suite.includes("ORDER BY created_at DESC LIMIT 50'"),
  'no narrower student homework window'
);
const analysis = readFileSync(new URL('../server/studentAnalysis.ts', import.meta.url), 'utf8');
assert.ok(
  analysis.includes('assignmentTargetsStudent'),
  'analysis uses the shared targeting rule'
);
const panel = readFileSync(
  new URL('../src/components/AdminAssignmentsPanel.tsx', import.meta.url),
  'utf8'
);
assert.ok(panel.includes('homeworkTotals'), 'panel shows headline totals');
assert.ok(panel.includes('การบ้านทั้งหมด'), 'panel labels total homework');
assert.ok(panel.includes('ยังไม่ใช่ข้อมูลจริง'), 'failed load is not fake zeros');
assert.ok(
  !panel.includes('displayName: id,'),
  'hidden target ids never become phantom pending students'
);

console.log('homeworkCountersTests: PASS');
