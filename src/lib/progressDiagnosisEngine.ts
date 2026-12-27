import {
  AppDatabase,
  ExamSession,
  Question,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import { getBangkokDateKey } from './dateUtils';

export interface WeeklyProgressPoint {
  weekKey: string;
  weekLabelTh: string;
  sessionsCount: number;
  questionsCount: number;
  overallAccuracy: number;
  avgTimeSec: number;
  subjectAccuracy: Partial<Record<SubjectKey, number>>;
}

export interface WeeklyProgressSummary {
  points: WeeklyProgressPoint[];
  latestAccuracy: number | null;
  accuracyDeltaVsPrev: number | null;
  latestAvgTimeSec: number | null;
  timeDeltaVsPrev: number | null;
  risingSubjects: Array<{ subject: SubjectKey; nameTh: string; delta: number; latest: number }>;
  decliningSubjects: Array<{ subject: SubjectKey; nameTh: string; delta: number; latest: number }>;
}

export interface SessionSubjectBreakdown {
  subject: SubjectKey;
  nameTh: string;
  total: number;
  correct: number;
  accuracy: number;
  avgTimeSec: number;
  recommendedSec: number;
  paceStatus: 'fast' | 'on_pace' | 'slow';
}

export interface SessionDiagnosisResult {
  sessionId: string;
  sessionTitle: string;
  totalQuestions: number;
  correctCount: number;
  wrongOrMissedCount: number;
  accuracy: number;
  avgTimeSec: number;
  causes: {
    conceptOrCalculation: number;
    timePressure: number;
    rapidCareless: number;
    notLearnedOrSkipped: number;
  };
  primaryCauseTh: string;
  recommendationTh: string;
  subjectBreakdowns: SessionSubjectBreakdown[];
  remedialQuestionIds: string[];
}

function getMondayKeyFromIso(iso: string): string {
  const dateKey = getBangkokDateKey(new Date(iso));
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const day = utc.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMon);
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatWeekLabelTh(mondayKey: string): string {
  const [, m, d] = mondayKey.split('-').map(Number);
  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return `${d} ${thaiMonths[(m || 1) - 1] ?? ''}`;
}

export function computeWeeklyProgressTrend(
  db: AppDatabase,
  maxWeeks = 8
): WeeklyProgressSummary {
  const qMap = new Map<string, Question>(db.questions.map((q) => [q.id, q]));
  const completed = db.history
    .filter((s) => s.status === 'completed' && s.totalQuestions > 0)
    .sort((a, b) => (a.completedAt ?? a.startedAt).localeCompare(b.completedAt ?? b.startedAt));

  interface WeekBucket {
    weekKey: string;
    sessionsCount: number;
    attempted: number;
    correct: number;
    totalSec: number;
    subj: Record<SubjectKey, { attempted: number; correct: number }>;
  }

  const bucketMap = new Map<string, WeekBucket>();

  for (const session of completed) {
    const ts = session.completedAt ?? session.startedAt;
    const weekKey = getMondayKeyFromIso(ts);
    let bucket = bucketMap.get(weekKey);
    if (!bucket) {
      bucket = {
        weekKey,
        sessionsCount: 0,
        attempted: 0,
        correct: 0,
        totalSec: 0,
        subj: {
          math: { attempted: 0, correct: 0 },
          science: { attempted: 0, correct: 0 },
          english: { attempted: 0, correct: 0 },
          thai: { attempted: 0, correct: 0 },
          social: { attempted: 0, correct: 0 },
          aptitude: { attempted: 0, correct: 0 },
        },
      };
      bucketMap.set(weekKey, bucket);
    }

    bucket.sessionsCount += 1;

    let countedInSession = 0;
    for (const qId of session.questionIds) {
      const att = session.attempts[qId];
      if (!att || att.withdrawn) continue;
      const isAnswered =
        att.selectedIndex !== null ||
        Boolean(att.textAnswer) ||
        Boolean(att.structuredAnswer) ||
        Boolean(att.isUnknown);
      if (!isAnswered && att.skipped) continue;

      countedInSession += 1;
      bucket.attempted += 1;
      if (att.isCorrect) bucket.correct += 1;
      bucket.totalSec += Math.max(0, att.timeSpentSec || 0);

      const subj = qMap.get(qId)?.subject ?? (session.subjectFilter !== 'all' ? session.subjectFilter : null);
      if (subj && bucket.subj[subj]) {
        bucket.subj[subj].attempted += 1;
        if (att.isCorrect) bucket.subj[subj].correct += 1;
      }
    }

    // Fallback for legacy summary-only sessions with empty attempts map
    if (countedInSession === 0 && session.totalQuestions > 0) {
      bucket.attempted += session.totalQuestions;
      bucket.correct += session.score;
      bucket.totalSec += session.elapsedSec || session.avgTimePerQuestionSec * session.totalQuestions;
      if (session.subjectFilter !== 'all') {
        bucket.subj[session.subjectFilter].attempted += session.totalQuestions;
        bucket.subj[session.subjectFilter].correct += session.score;
      }
    }
  }

  const allPoints: WeeklyProgressPoint[] = Array.from(bucketMap.values())
    .sort((a, b) => a.weekKey.localeCompare(b.weekKey))
    .slice(-maxWeeks)
    .map((b) => {
      const subjectAccuracy: Partial<Record<SubjectKey, number>> = {};
      for (const s of SUBJECTS) {
        const sub = b.subj[s.key];
        if (sub.attempted > 0) {
          subjectAccuracy[s.key] = Math.round((sub.correct / sub.attempted) * 1000) / 10;
        }
      }
      return {
        weekKey: b.weekKey,
        weekLabelTh: formatWeekLabelTh(b.weekKey),
        sessionsCount: b.sessionsCount,
        questionsCount: b.attempted,
        overallAccuracy: b.attempted > 0 ? Math.round((b.correct / b.attempted) * 1000) / 10 : 0,
        avgTimeSec: b.attempted > 0 ? Math.round((b.totalSec / b.attempted) * 10) / 10 : 0,
        subjectAccuracy,
      };
    });

  const latest = allPoints.length > 0 ? allPoints[allPoints.length - 1] : null;
  const prev = allPoints.length > 1 ? allPoints[allPoints.length - 2] : null;

  const risingSubjects: WeeklyProgressSummary['risingSubjects'] = [];
  const decliningSubjects: WeeklyProgressSummary['decliningSubjects'] = [];

  if (latest && prev) {
    for (const s of SUBJECTS) {
      const curVal = latest.subjectAccuracy[s.key];
      const prevVal = prev.subjectAccuracy[s.key];
      if (typeof curVal === 'number' && typeof prevVal === 'number') {
        const delta = Math.round((curVal - prevVal) * 10) / 10;
        if (delta >= 4) {
          risingSubjects.push({ subject: s.key, nameTh: s.nameTh, delta, latest: curVal });
        } else if (delta <= -4) {
          decliningSubjects.push({ subject: s.key, nameTh: s.nameTh, delta, latest: curVal });
        }
      }
    }
    risingSubjects.sort((a, b) => b.delta - a.delta);
    decliningSubjects.sort((a, b) => a.delta - b.delta);
  }

  return {
    points: allPoints,
    latestAccuracy: latest ? latest.overallAccuracy : null,
    accuracyDeltaVsPrev:
      latest && prev ? Math.round((latest.overallAccuracy - prev.overallAccuracy) * 10) / 10 : null,
    latestAvgTimeSec: latest ? latest.avgTimeSec : null,
    timeDeltaVsPrev:
      latest && prev ? Math.round((latest.avgTimeSec - prev.avgTimeSec) * 10) / 10 : null,
    risingSubjects,
    decliningSubjects,
  };
}

export function diagnoseExamSession(
  session: ExamSession,
  questionMap: Map<string, Question>,
  wrongBook: AppDatabase['wrongBook']
): SessionDiagnosisResult {
  const causes = {
    conceptOrCalculation: 0,
    timePressure: 0,
    rapidCareless: 0,
    notLearnedOrSkipped: 0,
  };

  const subjAccum = new Map<
    SubjectKey,
    { total: number; correct: number; timeSec: number; recSec: number }
  >();
  const remedialIds: string[] = [];

  let correctCount = 0;
  let totalSec = 0;
  let counted = 0;

  for (const qId of session.questionIds) {
    const q = questionMap.get(qId);
    const att = session.attempts[qId];
    if (att?.withdrawn) continue;

    counted += 1;
    const recSec = q?.recommendedSeconds ?? 60;
    const spent = Math.max(0, att?.timeSpentSec ?? 0);
    totalSec += spent;

    const subj: SubjectKey | null =
      q?.subject ?? (session.subjectFilter !== 'all' ? session.subjectFilter : null);
    if (subj) {
      const cur = subjAccum.get(subj) ?? { total: 0, correct: 0, timeSec: 0, recSec: 0 };
      cur.total += 1;
      if (att?.isCorrect) cur.correct += 1;
      cur.timeSec += spent;
      cur.recSec += recSec;
      subjAccum.set(subj, cur);
    }

    if (att?.isCorrect) {
      correctCount += 1;
      continue;
    }

    if (q) {
      remedialIds.push(qId);
    }

    const wb = wrongBook[qId];
    const studentCause = wb?.studentErrorCause;

    if (!att || att.skipped || att.isUnknown || att.notYetLearned || studentCause === 'not_learned_yet') {
      causes.notLearnedOrSkipped += 1;
    } else if (studentCause === 'time_pressure' || spent > Math.max(45, Math.round(recSec * 1.35))) {
      causes.timePressure += 1;
    } else if (studentCause === 'misread' || (spent > 0 && spent <= 8)) {
      causes.rapidCareless += 1;
    } else {
      causes.conceptOrCalculation += 1;
    }
  }

  const totalQuestions = Math.max(counted, session.totalQuestions);
  const effectiveCorrect = counted > 0 ? correctCount : session.score;
  const wrongOrMissedCount = Math.max(0, totalQuestions - effectiveCorrect);
  const accuracy =
    totalQuestions > 0 ? Math.round((effectiveCorrect / totalQuestions) * 1000) / 10 : session.accuracy;
  const avgTimeSec =
    counted > 0 ? Math.round((totalSec / counted) * 10) / 10 : session.avgTimePerQuestionSec;

  const subjectBreakdowns: SessionSubjectBreakdown[] = Array.from(subjAccum.entries())
    .map(([subj, v]) => {
      const acc = v.total > 0 ? Math.round((v.correct / v.total) * 1000) / 10 : 0;
      const avg = v.total > 0 ? Math.round((v.timeSec / v.total) * 10) / 10 : 0;
      const rec = v.total > 0 ? Math.round((v.recSec / v.total) * 10) / 10 : 60;
      const paceStatus: SessionSubjectBreakdown['paceStatus'] =
        avg > rec * 1.25 ? 'slow' : avg > 0 && avg < rec * 0.65 ? 'fast' : 'on_pace';
      return {
        subject: subj,
        nameTh: SUBJECT_MAP[subj].nameTh,
        total: v.total,
        correct: v.correct,
        accuracy: acc,
        avgTimeSec: avg,
        recommendedSec: rec,
        paceStatus,
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy);

  const causeEntries: Array<{ key: keyof typeof causes; labelTh: string; tipTh: string; count: number }> = [
    {
      key: 'conceptOrCalculation',
      labelTh: 'แนวคิดหรือการคำนวณยังไม่แม่น',
      tipTh: 'ควรทบทวนสรุปสูตร/หลักการ และซ่อมข้อที่ผิดแบบเปิดคำใบ้ทีละขั้น',
      count: causes.conceptOrCalculation,
    },
    {
      key: 'timePressure',
      labelTh: 'ใช้เวลาต่อข้อเกินเกณฑ์ (ทำไม่ทันเวลา)',
      tipTh: 'ฝึกจับเวลาสปีดเทรนนิ่งและหัดตัดตัวเลือกเร็วเพื่อลดเวลาต่อข้อ',
      count: causes.timePressure,
    },
    {
      key: 'rapidCareless',
      labelTh: 'รีบตอบเร็วเกินไป / อ่านเงื่อนไขไม่ครบ',
      tipTh: 'ขีดเส้นใต้ตัวเลขและคำถามในโจทย์ก่อนเลือกคำตอบทุกครั้ง',
      count: causes.rapidCareless,
    },
    {
      key: 'notLearnedOrSkipped',
      labelTh: 'ข้าม / ยังไม่เคยเรียนบทนี้',
      tipTh: 'ควรปูพื้นฐานบทที่ข้ามก่อนลงสนามจำลองรอบถัดไป',
      count: causes.notLearnedOrSkipped,
    },
  ];
  causeEntries.sort((a, b) => b.count - a.count);

  const topCause = causeEntries[0];
  const primaryCauseTh =
    wrongOrMissedCount === 0
      ? 'ตอบถูกครบทุกข้อในชุดนี้'
      : topCause.count > 0
        ? `${topCause.labelTh} (${topCause.count}/${wrongOrMissedCount} ข้อที่พลาด)`
        : 'ยังไม่พบสาเหตุเด่นชัด';

  const recommendationTh =
    wrongOrMissedCount === 0
      ? 'ยอดเยี่ยมมาก! พร้อมขยับไปชุดจำลองระดับ Gifted หรือจับเวลาเข้มข้นขึ้น'
      : topCause.tipTh;

  return {
    sessionId: session.id,
    sessionTitle: session.title,
    totalQuestions,
    correctCount: effectiveCorrect,
    wrongOrMissedCount,
    accuracy,
    avgTimeSec,
    causes,
    primaryCauseTh,
    recommendationTh,
    subjectBreakdowns,
    remedialQuestionIds: remedialIds,
  };
}
