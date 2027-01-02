import type { AppDatabase, ExamSession } from '../types/exam';
import { getBangkokDateKey } from './dateUtils';
import {
  getDailyPretestPolicy,
  requiredDailyPretestPassScore,
} from './pretestGradePolicy';

/**
 * Whether today's Daily Pretest has actually been PASSED (not merely
 * submitted). A submitted-but-failed set must keep inviting a retry, so
 * lastCompletedDate / a bare record for today is not enough on its own:
 * the server pass token for today, or a record/history entry whose score
 * reaches the grade policy pass mark for its set size, is required.
 */
export function hasPassedDailyPretestToday(
  db: Pick<AppDatabase, 'dailyPretest' | 'history' | 'profile'>,
  today: string = getBangkokDateKey()
): boolean {
  const dp = db.dailyPretest;
  // passTokenDate alone is NOT proof of passing today: the token can be
  // left over from an extra/warm-up sitting or a lower grade, and its
  // date was once UTC-sliced. Require a score-bearing record/history
  // entry for today that reaches the grade pass mark (below).

  const policy = getDailyPretestPolicy(db.profile?.grade);
  const reachesPassMark = (score: number, totalQuestions: number): boolean =>
    Number.isFinite(score) &&
    score >= requiredDailyPretestPassScore(policy, totalQuestions);

  if (
    (dp?.records ?? []).some(
      (r) => r.date === today && reachesPassMark(r.score, r.questionCount)
    )
  ) {
    return true;
  }

  return (db.history ?? []).some(
    (h) =>
      h.mode === 'daily_pretest' &&
      h.status === 'completed' &&
      typeof h.completedAt === 'string' &&
      getBangkokDateKey(new Date(h.completedAt)) === today &&
      reachesPassMark(h.score, h.totalQuestions)
  );
}

/**
 * Active sessions that should still be offered for resume. Once today's
 * Daily Pretest is passed, any unfinished Daily set is stale (superseded
 * by the passed sitting, or resurrected from a cloud/local backup merge)
 * and must not keep inviting the student to redo it. It is only hidden
 * from resume lists here; submitted history and scores are untouched.
 * Non-Daily unfinished sets always stay resumable.
 */
export function getVisibleActiveSessions(
  activeSessions: ExamSession[],
  dailyPassedToday: boolean
): ExamSession[] {
  return (activeSessions ?? []).filter((s) => {
    if (!s || s.status === 'completed' || s.status === 'cancelled') return false;
    if (dailyPassedToday && s.mode === 'daily_pretest') return false;
    return true;
  });
}

export type TodayMission =
  | { kind: 'resume'; session: ExamSession }
  | { kind: 'daily' }
  | { kind: 'daily_done' };

/**
 * The single "ภารกิจวันนี้" call to action: resume the first genuinely
 * unfinished set, otherwise start today's Daily Pretest, or — when it is
 * already passed — move on to the next mission instead of inviting a
 * Daily redo.
 */
export function selectTodayMission(
  activeSessions: ExamSession[],
  dailyPassedToday: boolean
): TodayMission {
  const visible = getVisibleActiveSessions(activeSessions, dailyPassedToday);
  if (visible.length > 0) return { kind: 'resume', session: visible[0] };
  return dailyPassedToday ? { kind: 'daily_done' } : { kind: 'daily' };
}
