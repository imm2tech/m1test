import type { AppDatabase, SubjectKey } from '../types/exam';
import { SUBJECT_MAP } from '../types/exam';
import { getBangkokDateKey } from './dateUtils';

export interface HighRoiTopicTarget {
  subject: SubjectKey;
  subjectNameTh: string;
  topic: string;
  attempted: number;
  accuracyPct: number;
  questionIds: string[];
}

export interface ReadinessCoachSummary {
  todayDateKey: string;
  examDate: string | null;
  daysUntilExam: number | null;
  dailyGoalQuestions: number;
  weeklyGoalQuestions: number;
  questionsLast7Days: number;
  activeDaysLast7: number;
  weeklyPacePct: number;
  paceStatus: 'on_track' | 'building' | 'needs_boost';
  paceHeadline: string;
  highRoiTopics: HighRoiTopicTarget[];
}

function daysBetweenDateKeys(fromKey: string, toKey: string): number | null {
  const fromMs = Date.parse(`${fromKey}T00:00:00+07:00`);
  const toMs = Date.parse(`${toKey}T00:00:00+07:00`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

export function buildReadinessCoachSummary(
  db: AppDatabase,
  now: Date = new Date()
): ReadinessCoachSummary {
  const todayDateKey = getBangkokDateKey(now);
  const examDate = db.studyPlan?.examDate?.trim() || null;
  const daysUntilExam = examDate ? daysBetweenDateKeys(todayDateKey, examDate) : null;

  const dailyGoalQuestions = Math.max(6, Math.min(100, Math.round(db.profile?.dailyGoalQuestions || 10)));
  const weeklyGoalQuestions = dailyGoalQuestions * 7;

  const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  let questionsLast7Days = 0;
  const activeDateSet = new Set<string>();

  const questionMap = new Map(db.questions.map((q) => [q.id, q]));
  const topicAgg = new Map<
    string,
    { subject: SubjectKey; topic: string; attempted: number; correct: number }
  >();

  for (const sess of db.history) {
    const tsRaw = sess.completedAt || sess.updatedAt || sess.startedAt;
    const tsMs = tsRaw ? Date.parse(tsRaw) : NaN;
    const isRecent7 = Number.isFinite(tsMs) && tsMs >= sevenDaysAgoMs && tsMs <= now.getTime() + 60_000;
    const dateKey = Number.isFinite(tsMs) ? getBangkokDateKey(new Date(tsMs)) : null;

    let sessionAnswered = 0;
    for (const att of Object.values(sess.attempts || {})) {
      if (att.selectedIndex === null && !att.skipped && !att.isUnknown) continue;
      sessionAnswered += 1;
      const q = questionMap.get(att.questionId);
      if (!q) continue;
      const key = `${q.subject}::${q.topic}`;
      const cur = topicAgg.get(key) ?? {
        subject: q.subject,
        topic: q.topic,
        attempted: 0,
        correct: 0,
      };
      cur.attempted += 1;
      if (att.isCorrect) cur.correct += 1;
      topicAgg.set(key, cur);
    }

    if (isRecent7 && sessionAnswered > 0) {
      questionsLast7Days += sessionAnswered;
      if (dateKey) activeDateSet.add(dateKey);
    }
  }

  const activeDaysLast7 = activeDateSet.size;
  const weeklyPacePct = Math.min(
    100,
    Math.round((questionsLast7Days / Math.max(1, weeklyGoalQuestions)) * 100)
  );

  const paceStatus: ReadinessCoachSummary['paceStatus'] =
    weeklyPacePct >= 80 && activeDaysLast7 >= 4
      ? 'on_track'
      : weeklyPacePct >= 35 || activeDaysLast7 >= 2
        ? 'building'
        : 'needs_boost';

  const countdownPart =
    daysUntilExam === null
      ? 'ยังไม่กำหนดวันสอบ'
      : daysUntilExam > 0
        ? `เหลืออีก ${daysUntilExam} วันถึงวันสอบ`
        : daysUntilExam === 0
          ? 'วันนี้คือวันสอบเป้าหมาย!'
          : 'เลยวันสอบเป้าหมายเดิมแล้ว (ปรับวันสอบใหม่ได้)';

  const paceHeadline =
    paceStatus === 'on_track'
      ? `${countdownPart} · สปีดการฝึกสัปดาห์นี้ยอดเยี่ยม (${questionsLast7Days}/${weeklyGoalQuestions} ข้อ)`
      : paceStatus === 'building'
        ? `${countdownPart} · สัปดาห์นี้ฝึกแล้ว ${questionsLast7Days}/${weeklyGoalQuestions} ข้อ เดินหน้าต่ออีกนิดจะครบเป้า`
        : `${countdownPart} · สัปดาห์นี้เริ่มฝึกแล้ว ${questionsLast7Days}/${weeklyGoalQuestions} ข้อ กดทำวันละ 1 ชุดเพื่อสร้างวินัย`;

  const weakCandidates = Array.from(topicAgg.values())
    .filter((item) => item.attempted >= 2)
    .map((item) => ({
      ...item,
      accuracyPct: Math.round((item.correct / item.attempted) * 100),
    }))
    .filter((item) => item.accuracyPct < 75)
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.attempted - a.attempted)
    .slice(0, 2);

  const highRoiTopics: HighRoiTopicTarget[] = weakCandidates
    .map((item) => {
      const matchingIds = db.questions
        .filter((q) => q.active && q.subject === item.subject && q.topic === item.topic)
        .slice(0, 10)
        .map((q) => q.id);
      return {
        subject: item.subject,
        subjectNameTh: SUBJECT_MAP[item.subject]?.nameTh ?? item.subject,
        topic: item.topic,
        attempted: item.attempted,
        accuracyPct: item.accuracyPct,
        questionIds: matchingIds,
      };
    })
    .filter((item) => item.questionIds.length > 0);

  return {
    todayDateKey,
    examDate,
    daysUntilExam,
    dailyGoalQuestions,
    weeklyGoalQuestions,
    questionsLast7Days,
    activeDaysLast7,
    weeklyPacePct,
    paceStatus,
    paceHeadline,
    highRoiTopics,
  };
}
