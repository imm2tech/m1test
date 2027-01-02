/**
 * Single definitions for every admin panel counter.
 *
 * Panels used to each invent their own truth: the today panel counted
 * online from a Turso auth session seen within 5 minutes, the homework
 * tab only from the ephemeral local presence table (empty after every
 * deploy, so online showed 0), the cohort overview read foundation
 * units from local tables only and never sent English/science units at
 * all (the client defaulted them to 0/8), and homework overdue parsed
 * a Bangkok due time as UTC in one panel and +07:00 in another.
 * Every panel now calls these helpers over Turso rows.
 */
import {
  normalizeMathFoundationProgress,
  evaluateMathFoundationGate,
} from '../src/lib/mathFunLabTypes.ts';
import {
  normalizeEnglishFoundationProgress,
  evaluateEnglishFoundationGate,
} from '../src/lib/englishFunLabTypes.ts';
import {
  normalizeScienceFoundationProgress,
  evaluateScienceFoundationGate,
} from '../src/lib/scienceFunLabTypes.ts';

/** Online = fresh presence heartbeat OR Turso session seen within 5 min. */
export function isAdminOnline(params: {
  nowMs: number;
  presenceSeenAt?: string | null;
  presenceState?: string | null;
  sessionSeenAt?: string | null;
}): boolean {
  const presenceMs = params.presenceSeenAt ? Date.parse(params.presenceSeenAt) : NaN;
  const presenceFresh =
    Number.isFinite(presenceMs) &&
    params.nowMs - presenceMs <= (params.presenceState === 'PAUSED' ? 150_000 : 65_000);
  const sessionMs = params.sessionSeenAt ? Date.parse(params.sessionSeenAt) : NaN;
  const sessionFresh = Number.isFinite(sessionMs) && params.nowMs - sessionMs <= 5 * 60_000;
  return presenceFresh || sessionFresh;
}

/** dueAt is a datetime-local string entered in Asia/Bangkok; parse as +07:00. */
export function parseAssignmentDueMs(dueAt: string): number | null {
  if (!dueAt) return null;
  const raw = dueAt.trim();
  const withTz = /(Z|[+-]\d{2}:?\d{2})$/.test(raw)
    ? raw
    : `${raw.length === 10 ? `${raw}T23:59:59` : raw}+07:00`;
  const ms = Date.parse(withTz);
  return Number.isFinite(ms) ? ms : null;
}

export interface HomeworkAssignmentLike {
  id: string;
  active: boolean;
  dueAt: string;
  targetStudentIds: string[];
  targetGradeLevels: string[];
  targetGradeLevel: string;
}

export function assignmentTargetsStudent(
  a: HomeworkAssignmentLike,
  studentId: string,
  gradeLevel: string
): boolean {
  if (a.targetStudentIds.length > 0) return a.targetStudentIds.includes(studentId);
  if (a.targetGradeLevels.length > 0) return a.targetGradeLevels.includes(gradeLevel);
  return a.targetGradeLevel === 'ALL' || a.targetGradeLevel === gradeLevel;
}

export interface HomeworkCounts {
  open: number;
  pending: number;
  overdue: number;
  submitted: number;
}

/**
 * One homework truth for the homework tab and per-student analysis:
 * only active assignments targeted at the student count; pending is
 * targeted-but-not-submitted, overdue is pending past its Bangkok due
 * time, submitted is targeted-and-submitted.
 */
export function homeworkCountsForStudent(
  assignments: HomeworkAssignmentLike[],
  submittedAssignmentIds: ReadonlySet<string>,
  studentId: string,
  gradeLevel: string,
  nowMs: number
): HomeworkCounts {
  let open = 0;
  let pending = 0;
  let overdue = 0;
  let submitted = 0;
  for (const a of assignments) {
    if (!a.active) continue;
    if (!assignmentTargetsStudent(a, studentId, gradeLevel)) continue;
    open++;
    if (submittedAssignmentIds.has(a.id)) {
      submitted++;
    } else {
      pending++;
      const dueMs = parseAssignmentDueMs(a.dueAt);
      if (dueMs !== null && dueMs < nowMs) overdue++;
    }
  }
  return { open, pending, overdue, submitted };
}

export interface HomeworkStudentLike {
  id: string;
  gradeLevel: string;
}

/**
 * Panel totals over the visible students only. Hidden/test/admin
 * accounts never enter the sum, overdue stays a subset of pending
 * (never added on top), and submitted is never pending. The homework
 * tab headline and the per-student analysis rows both come from this
 * one aggregation over Turso assignments/submissions, so the panels
 * cannot disagree while local SQLite is empty after a deploy.
 */
export function homeworkTotalsForStudents(
  assignments: HomeworkAssignmentLike[],
  submittedByStudent: ReadonlyMap<string, ReadonlySet<string>>,
  students: HomeworkStudentLike[],
  nowMs: number
): { totals: HomeworkCounts; perStudent: Map<string, HomeworkCounts> } {
  const totals: HomeworkCounts = { open: 0, pending: 0, overdue: 0, submitted: 0 };
  const perStudent = new Map<string, HomeworkCounts>();
  for (const st of students) {
    const counts = homeworkCountsForStudent(
      assignments,
      submittedByStudent.get(st.id) ?? new Set<string>(),
      st.id,
      st.gradeLevel,
      nowMs
    );
    perStudent.set(st.id, counts);
    totals.open += counts.open;
    totals.pending += counts.pending;
    totals.overdue += counts.overdue;
    totals.submitted += counts.submitted;
  }
  return { totals, perStudent };
}

export type FoundationSubjectKey = 'math' | 'english' | 'science';

export interface FoundationSubjectCounts {
  permanentUnits: number;
  todayUnits: number;
  totalUnits: number;
  completed: boolean;
  bypassed: boolean;
}

const FOUNDATION_EVALUATORS = {
  math: { normalize: normalizeMathFoundationProgress, evaluate: evaluateMathFoundationGate },
  english: {
    normalize: normalizeEnglishFoundationProgress,
    evaluate: evaluateEnglishFoundationGate,
  },
  science: {
    normalize: normalizeScienceFoundationProgress,
    evaluate: evaluateScienceFoundationGate,
  },
} as const;

/**
 * Foundation permanent/today units from Turso funlab_progress data,
 * keyed `${subject}:${uid}` — the same rows the today panel and the
 * student top bar read. Local mirror data is only a fallback for a
 * subject/uid Turso has no row for (local dev), never an override.
 */
export function foundationCountsForStudent(
  tursoDataBySubjectUid: ReadonlyMap<string, unknown>,
  localDataBySubjectUid: ReadonlyMap<string, unknown>,
  uid: string,
  todayKey: string
): Record<FoundationSubjectKey, FoundationSubjectCounts> {
  const out = {} as Record<FoundationSubjectKey, FoundationSubjectCounts>;
  for (const subject of ['math', 'english', 'science'] as const) {
    const { normalize, evaluate } = FOUNDATION_EVALUATORS[subject];
    const tursoRaw = tursoDataBySubjectUid.get(`${subject}:${uid}`);
    const localRaw = localDataBySubjectUid.get(`${subject}:${uid}`);
    const raw =
      tursoRaw && typeof tursoRaw === 'object'
        ? tursoRaw
        : localRaw && typeof localRaw === 'object'
          ? localRaw
          : null;
    const progress = normalize(uid, raw) as { adminBypassed?: boolean };
    const gate = (
      evaluate as (p: { role: string; progress: unknown; todayKey: string }) => {
        totalTodayUnits: number;
        totalPassedUnits: number;
        totalRequiredUnits: number;
        isPassed: boolean;
      }
    )({ role: 'STUDENT', progress, todayKey });
    out[subject] = {
      permanentUnits: gate.totalPassedUnits,
      todayUnits: gate.totalTodayUnits,
      totalUnits: gate.totalRequiredUnits,
      completed: gate.isPassed,
      bypassed: Boolean(progress.adminBypassed),
    };
  }
  return out;
}
