import {
  AppDatabase,
  GradeLevel,
  Question,
  SUBJECT_MAP,
  SubjectKey,
  normalizeGradeLevel,
} from '../types/exam';
import { getDueReviewEntries } from './adaptiveEngine';
import { computePerformanceAnalytics } from './storageEngine';

export interface SmartRevisionPriorityTopic {
  subject: SubjectKey;
  subjectNameTh: string;
  topic: string;
  accuracy: number;
  attempted: number;
  reasonTh: string;
}

export interface SmartRevisionPlan {
  questionIds: string[];
  counts: {
    dueWrong: number;
    slowResponse: number;
    weakTopic: number;
    diagnostic: number;
  };
  totalDueWrong: number;
  totalSlowDetected: number;
  priorityTopics: SmartRevisionPriorityTopic[];
  estimatedMinutes: number;
  isPersonalized: boolean;
  summaryTh: string;
}

export interface TargetSchoolReadinessItem {
  id: string;
  titleTh: string;
  subtitleTh: string;
  targetPassPct: number;
  subjectWeights: Partial<Record<SubjectKey, number>>;
  weightedScorePct: number | null;
  gapPct: number | null;
  coveredSubjects: number;
  totalSubjects: number;
  totalAttempts: number;
  status: 'untested' | 'ready' | 'close' | 'needs_focus';
  statusLabelTh: string;
  focusHintTh: string;
}

export interface FullMockBlueprint {
  id: 'general_5subj' | 'gifted_smte' | 'ep_program';
  titleTh: string;
  subtitleTh: string;
  schoolExamplesTh: string;
  examTrack: 'general' | 'gifted';
  targetPassPct: number;
  fullCount: number;
  fullMinutes: number;
  sprintCount: number;
  sprintMinutes: number;
  subjects: SubjectKey[];
  subjectWeights: Partial<Record<SubjectKey, number>>;
  fullQuotas: Partial<Record<SubjectKey, number>>;
  sprintQuotas: Partial<Record<SubjectKey, number>>;
}

export const FULL_MOCK_BLUEPRINTS: FullMockBlueprint[] = [
  {
    id: 'general_5subj',
    titleTh: 'จำลองสนามสอบรอบทั่วไป 5 วิชาเต็ม',
    subtitleTh: 'สัดส่วนคะแนนมาตรฐานสนามสอบเข้า ม.1 รอบทั่วไป',
    schoolExamplesTh: 'สวนกุหลาบฯ · สาธิตฯ · บดินทรเดชา · สามเสนฯ',
    examTrack: 'general',
    targetPassPct: 70,
    fullCount: 100,
    fullMinutes: 120,
    sprintCount: 50,
    sprintMinutes: 60,
    subjects: ['math', 'science', 'english', 'thai', 'social'],
    subjectWeights: { math: 25, science: 25, english: 20, thai: 15, social: 15 },
    fullQuotas: { math: 25, science: 25, english: 20, thai: 15, social: 15 },
    sprintQuotas: { math: 13, science: 12, english: 10, thai: 8, social: 7 },
  },
  {
    id: 'gifted_smte',
    titleTh: 'จำลองสนามสอบห้องพิเศษ Gifted / SMTE',
    subtitleTh: 'เน้นโจทย์วิเคราะห์ 2–3 ขั้นตอน คณิต–วิทย์–เชาวน์เข้มข้น',
    schoolExamplesTh: 'ห้อง Gifted / SMTE · จุฬาภรณฯ · สสวท.',
    examTrack: 'gifted',
    targetPassPct: 75,
    fullCount: 80,
    fullMinutes: 100,
    sprintCount: 40,
    sprintMinutes: 50,
    subjects: ['math', 'science', 'english', 'aptitude'],
    subjectWeights: { math: 40, science: 35, english: 15, aptitude: 10 },
    fullQuotas: { math: 30, science: 26, english: 14, aptitude: 10 },
    sprintQuotas: { math: 15, science: 13, english: 7, aptitude: 5 },
  },
  {
    id: 'ep_program',
    titleTh: 'จำลองสนามสอบห้องพิเศษ EP (English Program)',
    subtitleTh: 'เน้น Reading, Grammar, Conversation คู่คณิต–วิทย์เชิงวิเคราะห์',
    schoolExamplesTh: 'EP / MEP โรงเรียนมัธยมชั้นนำทั่วประเทศ',
    examTrack: 'general',
    targetPassPct: 75,
    fullCount: 80,
    fullMinutes: 100,
    sprintCount: 40,
    sprintMinutes: 50,
    subjects: ['english', 'math', 'science'],
    subjectWeights: { english: 45, math: 30, science: 25 },
    fullQuotas: { english: 36, math: 24, science: 20 },
    sprintQuotas: { english: 18, math: 12, science: 10 },
  },
];

function questionMatchesGrade(q: Question, studentGrade: GradeLevel): boolean {
  const qGrade: GradeLevel = q.gradeLevel ?? 'P6';
  return qGrade === studentGrade;
}

/**
 * Builds a personalized Smart Revision daily drill (default 10 questions) combining:
 * 1. Spaced-repetition due wrong answers (getDueReviewEntries)
 * 2. Slow-response questions (timeSpentSec > 1.35x recommendedSeconds)
 * 3. Weakest-topic unseen questions matching the student's grade level
 * 4. Balanced diagnostic fallback when the student has little or no history yet
 */
export function buildSmartRevisionPlan(db: AppDatabase, maxCount = 10): SmartRevisionPlan {
  const targetCount = Math.max(5, Math.min(20, Math.round(maxCount)));
  const activeQuestions = db.questions.filter((q) => q.active !== false);
  const qMap = new Map<string, Question>(activeQuestions.map((q) => [q.id, q]));
  const studentGrade = normalizeGradeLevel(db.profile.grade);

  const selectedIds: string[] = [];
  const selectedSet = new Set<string>();
  const addId = (id: string): boolean => {
    if (selectedIds.length >= targetCount) return false;
    if (selectedSet.has(id) || !qMap.has(id)) return false;
    selectedSet.add(id);
    selectedIds.push(id);
    return true;
  };

  // Collect answered question IDs & slow-response candidates from completed history
  const answeredSet = new Set<string>();
  const slowRatioByQuestion = new Map<string, { ratio: number; timeSpentSec: number; recSec: number }>();

  const completedSessions = [...db.history]
    .filter((s) => s.status === 'completed')
    .sort((a, b) => (b.completedAt ?? b.startedAt).localeCompare(a.completedAt ?? a.startedAt));

  for (const session of completedSessions) {
    for (const qId of session.questionIds) {
      const att = session.attempts[qId];
      if (!att || att.skipped || att.withdrawn) continue;
      if (att.selectedIndex !== null || att.textAnswer || att.structuredAnswer || att.isUnknown) {
        answeredSet.add(qId);
      }
      const q = qMap.get(qId);
      if (!q) continue;
      const recSec = Math.max(30, q.recommendedSeconds || 60);
      const thresholdSec = Math.max(45, Math.round(recSec * 1.35));
      if (att.timeSpentSec > thresholdSec && !att.isUnknown) {
        const ratio = att.timeSpentSec / recSec;
        const prev = slowRatioByQuestion.get(qId);
        if (!prev || ratio > prev.ratio) {
          slowRatioByQuestion.set(qId, { ratio, timeSpentSec: att.timeSpentSec, recSec });
        }
      }
    }
  }

  // 1. Spaced-repetition due wrong answers
  const dueEntries = getDueReviewEntries(db.wrongBook).filter((e) => qMap.has(e.questionId));
  dueEntries.sort((a, b) => {
    const aTime = a.nextReviewAt ? new Date(a.nextReviewAt).getTime() : 0;
    const bTime = b.nextReviewAt ? new Date(b.nextReviewAt).getTime() : 0;
    if (aTime !== bTime) return aTime - bTime;
    return b.wrongCount - a.wrongCount;
  });

  const dueCap = Math.min(5, Math.ceil(targetCount * 0.5));
  let dueWrongAdded = 0;
  for (const entry of dueEntries) {
    if (dueWrongAdded >= dueCap) break;
    if (addId(entry.questionId)) {
      dueWrongAdded += 1;
    }
  }

  // 2. Slow-response questions (> 1.35x recommendedSeconds)
  const slowCandidates = Array.from(slowRatioByQuestion.entries())
    .sort((a, b) => b[1].ratio - a[1].ratio)
    .map(([id]) => id);

  const slowCap = Math.min(3, Math.ceil(targetCount * 0.3));
  let slowAdded = 0;
  for (const qId of slowCandidates) {
    if (slowAdded >= slowCap) break;
    if (addId(qId)) {
      slowAdded += 1;
    }
  }

  // 3. Weakest-topic priority questions (prefer unseen in student's grade)
  const analytics = computePerformanceAnalytics(db);
  const weakOrDevelopingTopics = [...analytics.topicStats]
    .filter((t) => t.attempted > 0 && (t.status === 'weak' || t.accuracy < 75))
    .sort((a, b) => {
      if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
      return b.attempted - a.attempted;
    });

  let weakTopicAdded = 0;
  for (const t of weakOrDevelopingTopics) {
    if (selectedIds.length >= targetCount) break;
    const topicQuestions = t.questionIds
      .map((id) => qMap.get(id))
      .filter((q): q is Question => q !== undefined && !selectedSet.has(q.id));

    // Sort: student grade first, then unseen first, then NORMAL/ADVANCED first
    topicQuestions.sort((a, b) => {
      const aGrade = questionMatchesGrade(a, studentGrade) ? 0 : 1;
      const bGrade = questionMatchesGrade(b, studentGrade) ? 0 : 1;
      if (aGrade !== bGrade) return aGrade - bGrade;
      const aUnseen = answeredSet.has(a.id) ? 1 : 0;
      const bUnseen = answeredSet.has(b.id) ? 1 : 0;
      if (aUnseen !== bUnseen) return aUnseen - bUnseen;
      return a.code.localeCompare(b.code);
    });

    const perTopicLimit = weakOrDevelopingTopics.length <= 2 ? 3 : 2;
    let addedForTopic = 0;
    for (const q of topicQuestions) {
      if (addedForTopic >= perTopicLimit || selectedIds.length >= targetCount) break;
      if (addId(q.id)) {
        weakTopicAdded += 1;
        addedForTopic += 1;
      }
    }
  }

  // Top up from remaining due wrong or slow questions if still below targetCount
  for (const entry of dueEntries) {
    if (selectedIds.length >= targetCount) break;
    if (addId(entry.questionId)) dueWrongAdded += 1;
  }
  for (const qId of slowCandidates) {
    if (selectedIds.length >= targetCount) break;
    if (addId(qId)) slowAdded += 1;
  }

  // 4. Balanced diagnostic fallback across subjects (student grade & unseen first)
  let diagnosticAdded = 0;
  if (selectedIds.length < targetCount) {
    const subjectOrder: SubjectKey[] = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
    const buckets = new Map<SubjectKey, Question[]>();
    for (const subj of subjectOrder) {
      const list = activeQuestions
        .filter((q) => q.subject === subj && !selectedSet.has(q.id))
        .sort((a, b) => {
          const aGrade = questionMatchesGrade(a, studentGrade) ? 0 : 1;
          const bGrade = questionMatchesGrade(b, studentGrade) ? 0 : 1;
          if (aGrade !== bGrade) return aGrade - bGrade;
          const aUnseen = answeredSet.has(a.id) ? 1 : 0;
          const bUnseen = answeredSet.has(b.id) ? 1 : 0;
          if (aUnseen !== bUnseen) return aUnseen - bUnseen;
          return a.code.localeCompare(b.code);
        });
      buckets.set(subj, list);
    }

    let cursor = 0;
    let safety = 0;
    while (selectedIds.length < targetCount && safety < 200) {
      safety += 1;
      const subj = subjectOrder[cursor % subjectOrder.length];
      cursor += 1;
      const list = buckets.get(subj);
      if (list && list.length > 0) {
        const nextQ = list.shift()!;
        if (addId(nextQ.id)) {
          diagnosticAdded += 1;
        }
      } else {
        const anyRemaining = subjectOrder.some((s) => (buckets.get(s)?.length ?? 0) > 0);
        if (!anyRemaining) break;
      }
    }
  }

  // Build top 3 priority topics summary
  const priorityTopics: SmartRevisionPriorityTopic[] = weakOrDevelopingTopics.slice(0, 3).map((t) => ({
    subject: t.subject,
    subjectNameTh: SUBJECT_MAP[t.subject].nameTh,
    topic: t.topic,
    accuracy: t.accuracy,
    attempted: t.attempted,
    reasonTh:
      t.accuracy < 60
        ? `แม่นยำ ${t.accuracy}% (ต้องเสริมด่วน)`
        : `แม่นยำ ${t.accuracy}% (ใกล้ผ่านเกณฑ์)`,
  }));

  if (priorityTopics.length < 3 && selectedIds.length > 0) {
    const seenTopicKeys = new Set(priorityTopics.map((p) => `${p.subject}::${p.topic}`));
    for (const id of selectedIds) {
      if (priorityTopics.length >= 3) break;
      const q = qMap.get(id);
      if (!q) continue;
      const key = `${q.subject}::${q.topic}`;
      if (seenTopicKeys.has(key)) continue;
      seenTopicKeys.add(key);
      const isDue = dueEntries.some((e) => e.questionId === id);
      const isSlow = slowRatioByQuestion.has(id);
      priorityTopics.push({
        subject: q.subject,
        subjectNameTh: SUBJECT_MAP[q.subject].nameTh,
        topic: q.topic,
        accuracy: 0,
        attempted: 0,
        reasonTh: isDue
          ? 'ถึงรอบทบทวนซ้ำ'
          : isSlow
            ? 'ใช้เวลาทำนานเกินเกณฑ์'
            : 'ประเมินพื้นฐานครบวิชา',
      });
    }
  }

  const totalSec = selectedIds.reduce((sum, id) => {
    const q = qMap.get(id);
    return sum + (q?.recommendedSeconds ?? 60);
  }, 0);
  const estimatedMinutes = Math.max(5, Math.round(totalSec / 60));

  const isPersonalized = dueWrongAdded > 0 || slowAdded > 0 || weakTopicAdded > 0;
  const summaryParts: string[] = [];
  if (dueWrongAdded > 0) summaryParts.push(`ข้อค้างทบทวน ${dueWrongAdded} ข้อ`);
  if (slowAdded > 0) summaryParts.push(`ข้อที่ทำช้าเกินเกณฑ์ ${slowAdded} ข้อ`);
  if (weakTopicAdded > 0) summaryParts.push(`ข้อใหม่จากบทอ่อน ${weakTopicAdded} ข้อ`);
  if (diagnosticAdded > 0) summaryParts.push(`ประเมินพื้นฐาน ${diagnosticAdded} ข้อ`);

  const summaryTh =
    summaryParts.length > 0
      ? `จัดชุดอัตโนมัติ ${selectedIds.length} ข้อ: ${summaryParts.join(' · ')}`
      : 'ยังไม่มีข้อสอบที่พร้อมจัดชุดในคลัง';

  return {
    questionIds: selectedIds,
    counts: {
      dueWrong: dueWrongAdded,
      slowResponse: slowAdded,
      weakTopic: weakTopicAdded,
      diagnostic: diagnosticAdded,
    },
    totalDueWrong: dueEntries.length,
    totalSlowDetected: slowCandidates.length,
    priorityTopics,
    estimatedMinutes,
    isPersonalized,
    summaryTh,
  };
}

/**
 * Computes weighted readiness scores against 4 standard M.1 entrance tracks
 * strictly from the student's actual completed exam history (never fabricated).
 */
export function computeTargetSchoolReadiness(db: AppDatabase): TargetSchoolReadinessItem[] {
  const analytics = computePerformanceAnalytics(db);
  const statBySubject = new Map(analytics.subjectStats.map((s) => [s.subject, s]));

  const tracks: Array<{
    id: string;
    titleTh: string;
    subtitleTh: string;
    targetPassPct: number;
    subjectWeights: Partial<Record<SubjectKey, number>>;
  }> = [
    {
      id: 'general_5subj',
      titleTh: 'ห้องเรียนปกติ รร.แข่งขันสูง (5 วิชา)',
      subtitleTh: 'สวนกุหลาบฯ · สาธิตฯ · บดินทรฯ · สามเสนฯ',
      targetPassPct: 70,
      subjectWeights: { math: 25, science: 25, english: 20, thai: 15, social: 15 },
    },
    {
      id: 'gifted_smte',
      titleTh: 'ห้องเรียนพิเศษ Gifted / SMTE',
      subtitleTh: 'คณิต 40% · วิทย์ 35% · อังกฤษ 15% · เชาวน์ 10%',
      targetPassPct: 75,
      subjectWeights: { math: 40, science: 35, english: 15, aptitude: 10 },
    },
    {
      id: 'ep_program',
      titleTh: 'ห้องเรียนพิเศษ EP (English Program)',
      subtitleTh: 'อังกฤษ 45% · คณิต 30% · วิทย์ 25%',
      targetPassPct: 75,
      subjectWeights: { english: 45, math: 30, science: 25 },
    },
    {
      id: 'chulabhorn_sci',
      titleTh: 'รร.วิทยาศาสตร์จุฬาภรณฯ / สสวท.',
      subtitleTh: 'คณิต 45% · วิทย์ 45% · เชาวน์ 10%',
      targetPassPct: 78,
      subjectWeights: { math: 45, science: 45, aptitude: 10 },
    },
  ];

  return tracks.map((track) => {
    const entries = Object.entries(track.subjectWeights) as Array<[SubjectKey, number]>;
    let coveredWeight = 0;
    let weightedSum = 0;
    let coveredSubjects = 0;
    let totalAttempts = 0;
    let weakestAttempted: { subject: SubjectKey; accuracy: number } | null = null;
    const missingSubjects: SubjectKey[] = [];

    for (const [subj, weight] of entries) {
      const st = statBySubject.get(subj);
      if (st && st.attempted > 0) {
        coveredSubjects += 1;
        coveredWeight += weight;
        weightedSum += st.accuracy * weight;
        totalAttempts += st.attempted;
        if (!weakestAttempted || st.accuracy < weakestAttempted.accuracy) {
          weakestAttempted = { subject: subj, accuracy: st.accuracy };
        }
      } else {
        missingSubjects.push(subj);
      }
    }

    if (coveredWeight === 0 || totalAttempts === 0) {
      return {
        ...track,
        weightedScorePct: null,
        gapPct: null,
        coveredSubjects: 0,
        totalSubjects: entries.length,
        totalAttempts: 0,
        status: 'untested',
        statusLabelTh: 'รอผลสอบรอบแรก',
        focusHintTh: 'ลองทำสนามจำลองอย่างน้อย 1 ชุด เพื่อคำนวณคะแนนถ่วงน้ำหนักจริง',
      };
    }

    const weightedScorePct = Math.round((weightedSum / coveredWeight) * 10) / 10;
    const gapPct = Math.round((weightedScorePct - track.targetPassPct) * 10) / 10;
    const isFullCoverage = coveredSubjects === entries.length;

    let status: TargetSchoolReadinessItem['status'] = 'needs_focus';
    let statusLabelTh = 'ต้องเร่งเสริมคะแนน';
    if (isFullCoverage && weightedScorePct >= track.targetPassPct) {
      status = 'ready';
      statusLabelTh = 'ผ่านเกณฑ์เป้าหมาย';
    } else if (weightedScorePct >= track.targetPassPct - 8) {
      status = 'close';
      statusLabelTh = isFullCoverage ? 'ใกล้ถึงเกณฑ์' : 'รอสอบให้ครบวิชา';
    }

    let focusHintTh = '';
    if (missingSubjects.length > 0) {
      const names = missingSubjects.slice(0, 2).map((s) => SUBJECT_MAP[s].nameTh).join(', ');
      focusHintTh = `ยังไม่มีคะแนนวิชา ${names}`;
    } else if (weakestAttempted && weakestAttempted.accuracy < track.targetPassPct) {
      focusHintTh = `เร่งวิชา${SUBJECT_MAP[weakestAttempted.subject].nameTh} (${weakestAttempted.accuracy}%)`;
    } else {
      focusHintTh = 'รักษามาตรฐานและฝึกจับเวลาสนามจริง';
    }

    return {
      ...track,
      weightedScorePct,
      gapPct,
      coveredSubjects,
      totalSubjects: entries.length,
      totalAttempts,
      status,
      statusLabelTh,
      focusHintTh,
    };
  });
}
