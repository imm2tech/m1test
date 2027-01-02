import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  CheckCircle2,
  RotateCcw,
  Download,
  AlertTriangle,
  BookMarked,
  BookOpen,
  GraduationCap,
  Sparkles,
  ChevronRight,
  Eye,
  Clock,
  Send,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  AppDatabase,
  CHOICE_LABELS,
  DIFFICULTY_LABELS,
  ERROR_CAUSE_LABELS,
  ErrorCauseKey,
  ExamSession,
  ModuleKey,
  Question,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
  TOPIC_MASTERY_LABELS,
} from '../types/exam';
import { TopicMiniLessonModal } from '../components/TopicMiniLessonModal';
import { MathText } from '../components/MathText';
import { QuestionIllustration } from '../components/QuestionIllustration';
import { buildTopicMiniLesson, type TopicMiniLesson } from '../lib/topicMiniLessonEngine';
import {
  computePerformanceAnalytics,
  formatDateTimeTh,
  formatMinutesSecondsTh,
  formatSeconds,
} from '../lib/storageEngine';
import {
  computeDetailedAdaptiveProfile,
  generateAdaptivePracticeSet,
  getDueReviewEntries,
  getStageIntervalLabel,
  normalizeWrongEntry,
} from '../lib/adaptiveEngine';
import { computeP3MasteryReport } from '../lib/masteryEngine';
import { FiveColumnResultTable } from '../components/FiveColumnResultTable';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import {
  fetchAuthorizedQuestionReview,
  getSecureExamResult,
} from '../lib/secureExamClient';
import { getBangkokDateKey } from '../lib/dateUtils';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ChartBox } from '../components/ChartBox';
import { EnglishAudioBar } from '../components/EnglishAudioBar';
import { ExplanationModeBox } from '../components/ExplanationModeBox';
import {
  IntegrityEvidencePanel,
  countIntegrityEvidenceItems,
} from '../components/IntegrityEvidencePanel';
import { SmartRevisionCard } from '../components/SmartRevisionCard';
import { useExamReconnecting } from '../lib/useExamReconnecting';
import { ExamCreateProgressBanner } from '../components/ExamCreateProgressBanner';
import { ProgressTrendDiagnosisPanel } from '../components/ProgressTrendDiagnosisPanel';

/* ==================== 1. WEAK POINT MODULE ==================== */
interface WeakPointViewProps {
  db: AppDatabase;
  onStartTargetedDrill: (
    title: string,
    questionIds: string[]
  ) => Promise<boolean> | boolean | void;
}

export const WeakPointView: React.FC<WeakPointViewProps> = ({ db, onStartTargetedDrill }) => {
  const examReconnecting = useExamReconnecting();
  const analytics = useMemo(() => computePerformanceAnalytics(db), [db]);
  const p3Report = useMemo(() => computeP3MasteryReport(db), [db]);

  const masteryByTopicKey = useMemo(() => {
    const map = new Map<string, (typeof p3Report.topicMasteries)[number]>();
    for (const tm of p3Report.topicMasteries) {
      map.set(`${tm.subject}::${tm.topic}`, tm);
    }
    return map;
  }, [p3Report.topicMasteries]);

  const sortedTopics = useMemo(() => {
    return [...analytics.topicStats].sort((a, b) => {
      const rank = { weak: 0, moderate: 1, untested: 2, strong: 3 };
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      return a.accuracy - b.accuracy;
    });
  }, [analytics.topicStats]);

  const weakTopics = sortedTopics.filter((t) => t.status === 'weak');
  const weakQuestionIds = Array.from(new Set(weakTopics.flatMap((t) => t.questionIds)));
  const [launchingKey, setLaunchingKey] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [lastLaunch, setLastLaunch] = useState<{ key: string; title: string; ids: string[] } | null>(null);

  const launchDrill = async (key: string, title: string, ids: string[]) => {
    if (launchingKey !== null) return;
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) {
      setLaunchError('ยังไม่มีข้อจุดอ่อนที่ใช้ได้ กรุณาทำชุดประเมินก่อน');
      return;
    }
    setLastLaunch({ key, title, ids: uniqueIds });
    setLaunchingKey(key);
    setLaunchError(null);
    try {
      const started = await onStartTargetedDrill(title, uniqueIds);
      if (started === false) {
        setLaunchError('สร้างชุดจุดอ่อนไม่สำเร็จ เซิร์ฟเวอร์อาจช้าหรือขัดข้องชั่วคราว');
      }
    } catch {
      setLaunchError('สร้างชุดจุดอ่อนไม่สำเร็จ เซิร์ฟเวอร์อาจช้าหรือขัดข้องชั่วคราว');
    } finally {
      setLaunchingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            วิเคราะห์จุดอ่อนรายบทเรียน (Weak Point)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            ตรวจจับบทเรียนจากหลักฐานจริง (แยกทำเอง ถูกหลังคำใบ้ และกดไม่รู้) เพื่อจัดชุดฝึกซ่อมและยืนยันความเข้าใจด้วยข้อใหม่
          </p>
        </div>

        <button
          type="button"
          disabled={launchingKey !== null}
          onClick={() => {
            const ids =
              weakQuestionIds.length > 0
                ? weakQuestionIds.slice(0, 15)
                : db.questions
                    .filter((q) => q.difficulty === 'HARD' || q.difficulty === 'EXPERT')
                    .map((q) => q.id)
                    .slice(0, 10);
            void launchDrill(
              'main',
              weakQuestionIds.length > 0
                ? `ฝึกเจาะลึกจุดอ่อน (${ids.length} ข้อ)`
                : `ชุดประเมินจุดอ่อนเบื้องต้น (${ids.length} ข้อ)`,
              ids
            );
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap disabled:cursor-wait disabled:opacity-70"
        >
          {launchingKey === 'main' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {launchingKey === 'main'
            ? (examReconnecting ? 'กำลังเชื่อมต่อใหม่…' : 'กำลังสร้างชุด…')
            : weakQuestionIds.length > 0
              ? `เริ่มฝึกเฉพาะจุดอ่อน (${Math.min(15, weakQuestionIds.length)} ข้อ)`
              : 'เริ่มทำชุดประเมินหาจุดอ่อน (10 ข้อ)'}
        </button>
      </div>

      <ExamCreateProgressBanner active={launchingKey !== null} />

      {launchError && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800" role="alert">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" /> {launchError}
          </span>
          {lastLaunch && (
            <button
              type="button"
              disabled={launchingKey !== null}
              onClick={() => void launchDrill(lastLaunch.key, lastLaunch.title, lastLaunch.ids)}
              className="font-bold underline disabled:opacity-60"
            >
              ลองใหม่
            </button>
          )}
        </div>
      )}

      <SmartRevisionCard db={db} onStartTargetedDrill={onStartTargetedDrill} compact />

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">วิชา / บทเรียน</th>
              <th className="px-4 py-3 text-right">ทำแล้ว</th>
              <th className="px-4 py-3 text-right">ความแม่นยำ / หลักฐาน</th>
              <th className="px-4 py-3 text-right">เวลาเฉลี่ย / เกณฑ์</th>
              <th className="px-4 py-3">ระดับความเข้าใจ</th>
              <th className="px-4 py-3 text-right">ฝึกซ่อม / ยืนยัน</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedTopics.map((t) => {
              const tm = masteryByTopicKey.get(`${t.subject}::${t.topic}`);
              const unseenIds = tm?.unseenQuestionIds ?? [];
              return (
                <tr key={`${t.subject}-${t.topic}`} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{t.topic}</div>
                    <div className="text-xs text-slate-500">{SUBJECT_MAP[t.subject].nameTh}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {t.attempted} ครั้ง
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {t.attempted > 0 ? `${t.accuracy}%` : '-'}
                    </div>
                    {tm && tm.totalAttempts > 0 && (
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        ทำเอง {tm.independentCorrect} · คำใบ้ {tm.assistedCorrect} · ไม่รู้ {tm.unknownCount}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {t.attempted > 0 ? `${t.avgTimeSec}s` : '-'} / {t.recommendedSec}s
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-semibold">
                      {t.status === 'weak' && (
                        <span className="inline-flex items-center gap-1 text-red-600">
                          <AlertTriangle className="h-3.5 w-3.5" /> ต้องเร่งทบทวน
                        </span>
                      )}
                      {t.status === 'moderate' && <span className="text-amber-700">ปานกลาง</span>}
                      {t.status === 'strong' && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> แม่นยำดี
                        </span>
                      )}
                      {t.status === 'untested' && (
                        <span className="text-slate-400">ยังไม่ได้ทดสอบ</span>
                      )}
                    </div>
                    {tm && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {TOPIC_MASTERY_LABELS[tm.tier]}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={launchingKey !== null}
                        onClick={() =>
                          void launchDrill(`topic-${t.subject}-${t.topic}`, `ฝึกบท ${t.topic}`, t.questionIds)
                        }
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap disabled:cursor-wait disabled:opacity-70"
                      >
                        {launchingKey === `topic-${t.subject}-${t.topic}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        {launchingKey === `topic-${t.subject}-${t.topic}`
                          ? (examReconnecting ? 'กำลังเชื่อมต่อใหม่…' : 'กำลังสร้างชุด…')
                          : `ฝึก (${t.questionIds.length})`}
                      </button>
                      {unseenIds.length > 0 && t.attempted > 0 && (
                        <button
                          type="button"
                          disabled={launchingKey !== null}
                          onClick={() =>
                            void launchDrill(
                              `unseen-${t.subject}-${t.topic}`,
                              `ยืนยันความเข้าใจบท ${t.topic} (ข้อใหม่)`,
                              unseenIds.slice(0, 8)
                            )
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap disabled:cursor-wait disabled:opacity-70"
                        >
                          {launchingKey === `unseen-${t.subject}-${t.topic}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          {launchingKey === `unseen-${t.subject}-${t.topic}`
                            ? (examReconnecting ? 'กำลังเชื่อมต่อใหม่…' : 'กำลังสร้างชุด…')
                            : `ข้อใหม่ (${Math.min(8, unseenIds.length)})`}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ==================== 2. WRONG ANSWER BOOK MODULE ==================== */
interface WrongBookViewProps {
  db: AppDatabase;
  questionMap: Map<string, Question>;
  onToggleMastered: (questionId: string) => void;
  onMarkSelfUnderstood?: (questionId: string) => void;
  onSetErrorCause?: (questionId: string, cause: ErrorCauseKey | null) => void;
  onUpdateNote: (questionId: string, note: string) => void;
  onStartWrongRetest: (questionIds: string[]) => void;
  onNavigateToLearningLab?: (
    module: ModuleKey,
    topicContext?: { subject: SubjectKey; topic: string }
  ) => void;
}

export const WrongBookView: React.FC<WrongBookViewProps> = ({
  db,
  questionMap,
  onToggleMastered,
  onMarkSelfUnderstood,
  onSetErrorCause,
  onUpdateNote,
  onStartWrongRetest,
  onNavigateToLearningLab,
}) => {
  const [filter, setFilter] = useState<
    'due' | 'pending' | 'wrong_only' | 'unknown_only' | 'not_learned_yet' | 'mastered' | 'all'
  >('due');
  const [subjectFilter, setSubjectFilter] = useState<'all' | SubjectKey>('all');
  const [lessonModal, setLessonModal] = useState<{
    lessons: TopicMiniLesson[];
    reason: 'not_learned_yet' | 'unknown' | 'review';
    retestIds: string[];
  } | null>(null);
  const [confirmMasteredTarget, setConfirmMasteredTarget] = useState<{
    kind: 'mastered' | 'self_understood';
    questionId: string;
    code: string;
    topic: string;
    currentlyActive: boolean;
  } | null>(null);
  const [loadedReviews, setLoadedReviews] = useState<
    Record<
      string,
      {
        question: string;
        choices: [string, string, string, string];
        correctIndex: 0 | 1 | 2 | 3;
        explanation: string;
      }
    >
  >({});

  const dueIds = useMemo(
    () => getDueReviewEntries(db.wrongBook).map((e) => e.questionId),
    [db.wrongBook]
  );
  const dueIdSet = useMemo(() => new Set(dueIds), [dueIds]);

  const entries = useMemo(() => {
    return Object.values(db.wrongBook)
      .map((raw) => ({
        entry: normalizeWrongEntry(raw),
        question: questionMap.get(raw.questionId),
      }))
      .filter((x): x is { entry: ReturnType<typeof normalizeWrongEntry>; question: Question } =>
        Boolean(x.question)
      )
      .sort((a, b) => {
        const aDue = dueIdSet.has(a.question.id) ? 0 : 1;
        const bDue = dueIdSet.has(b.question.id) ? 0 : 1;
        if (aDue !== bDue) return aDue - bDue;
        return b.entry.wrongCount - a.entry.wrongCount;
      });
  }, [db.wrongBook, questionMap, dueIdSet]);

  const isNotLearnedEntry = (entry: ReturnType<typeof normalizeWrongEntry>) =>
    entry.entryReason === 'not_learned_yet' || entry.studentErrorCause === 'not_learned_yet';

  const pendingIds = entries.filter((e) => !e.entry.mastered).map((e) => e.question.id);
  const notLearnedEntries = entries.filter((e) => isNotLearnedEntry(e.entry));
  const notLearnedPendingIds = notLearnedEntries
    .filter((e) => !e.entry.mastered)
    .map((e) => e.question.id);
  const notLearnedAllIds = notLearnedEntries.map((e) => e.question.id);
  const notLearnedTopicGroups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; subject: SubjectKey; topic: string; questionIds: string[]; pendingIds: string[] }
    >();
    for (const item of notLearnedEntries) {
      const key = `${item.question.subject}::${item.question.topic}`;
      const existing = map.get(key);
      if (existing) {
        existing.questionIds.push(item.question.id);
        if (!item.entry.mastered) existing.pendingIds.push(item.question.id);
      } else {
        map.set(key, {
          key,
          subject: item.question.subject,
          topic: item.question.topic,
          questionIds: [item.question.id],
          pendingIds: item.entry.mastered ? [] : [item.question.id],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.questionIds.length - a.questionIds.length);
  }, [notLearnedEntries]);

  const wrongOnlyCount = entries.filter(
    (e) => !isNotLearnedEntry(e.entry) && e.entry.entryReason !== 'unknown'
  ).length;
  const unknownOnlyCount = entries.filter(
    (e) => !isNotLearnedEntry(e.entry) && e.entry.entryReason === 'unknown'
  ).length;
  const notLearnedCount = notLearnedEntries.length;

  const statusFiltered = entries.filter((e) => {
    if (filter === 'due') return dueIdSet.has(e.question.id);
    if (filter === 'pending') return !e.entry.mastered;
    if (filter === 'wrong_only') return !isNotLearnedEntry(e.entry) && e.entry.entryReason !== 'unknown';
    if (filter === 'unknown_only') return !isNotLearnedEntry(e.entry) && e.entry.entryReason === 'unknown';
    if (filter === 'not_learned_yet') return isNotLearnedEntry(e.entry);
    if (filter === 'mastered') return e.entry.mastered;
    return true;
  });

  const subjectCounts = useMemo(() => {
    const counts: Partial<Record<SubjectKey, number>> = {};
    for (const item of statusFiltered) {
      counts[item.question.subject] = (counts[item.question.subject] ?? 0) + 1;
    }
    return counts;
  }, [statusFiltered]);

  const visible = useMemo(
    () =>
      subjectFilter === 'all'
        ? statusFiltered
        : statusFiltered.filter((e) => e.question.subject === subjectFilter),
    [statusFiltered, subjectFilter]
  );

  const visibleRetestIds = useMemo(() => visible.map((v) => v.question.id), [visible]);

  // Load authorized post-submission review details from server on demand for visible wrong items
  useEffect(() => {
    const toFetch = visible
      .slice(0, 12)
      .map((v) => v.question)
      .filter(
        (q) =>
          q.pool !== 'OFFLINE_PRACTICE' &&
          !loadedReviews[q.id] &&
          typeof q.correctIndex !== 'number'
      );
    if (toFetch.length === 0) return;

    let cancelled = false;
    void Promise.all(
      toFetch.map(async (q) => {
        try {
          const rev = await fetchAuthorizedQuestionReview(q.id);
          return { id: q.id, rev };
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const updates: typeof loadedReviews = {};
      for (const r of results) {
        if (r) {
          updates[r.id] = {
            question: r.rev.question,
            choices: r.rev.choices,
            correctIndex: r.rev.correctIndex,
            explanation: r.rev.explanation,
          };
        }
      }
      if (Object.keys(updates).length > 0) {
        setLoadedReviews((prev) => ({ ...prev, ...updates }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [visible, loadedReviews]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            สมุดบันทึกข้อที่เคยผิด & ทบทวนเว้นระยะ (Spaced Repetition)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            จัดตารางทบทวนอัตโนมัติที่ 1, 3, 7, 14 และ 30 วัน หากตอบผิดซ้ำระบบจะรีเซ็ตและนัดทบทวนใหม่ในวันถัดไปทันที
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={dueIds.length === 0}
            onClick={() => onStartWrongRetest(dueIds)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" />
            ทบทวนที่ครบกำหนดวันนี้ ({dueIds.length} ข้อ)
          </button>
          <button
            type="button"
            disabled={pendingIds.length === 0}
            onClick={() => onStartWrongRetest(pendingIds)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            สอบซ่อมทั้งหมด ({pendingIds.length} ข้อ)
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {(
          [
            { key: 'due', label: `ครบกำหนดวันนี้ (${dueIds.length})` },
            { key: 'pending', label: `รอทบทวน (${pendingIds.length})` },
            { key: 'not_learned_yet', label: `ยังไม่เคยเรียน (${notLearnedCount})` },
            { key: 'wrong_only', label: `ตอบผิด (${wrongOnlyCount})` },
            { key: 'unknown_only', label: `กดไม่รู้ (${unknownOnlyCount})` },
            { key: 'mastered', label: `ผ่านยืนยัน/ปิดคิว (${entries.length - pendingIds.length})` },
            { key: 'all', label: `ทั้งหมด (${entries.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              filter === tab.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Subject Filter + 1-Click Filtered Remediation */}
      {entries.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-500 mr-1">กรองรายวิชา:</span>
            <button
              type="button"
              onClick={() => setSubjectFilter('all')}
              className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs font-medium ${
                subjectFilter === 'all'
                  ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              ทุกวิชา ({statusFiltered.length})
            </button>
            {SUBJECTS.map((s) => {
              const cnt = subjectCounts[s.key] ?? 0;
              if (cnt === 0 && subjectFilter !== s.key) return null;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSubjectFilter(s.key)}
                  className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs font-medium ${
                    subjectFilter === s.key
                      ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s.nameTh} ({cnt})
                </button>
              );
            })}
          </div>

          {subjectFilter !== 'all' && visibleRetestIds.length > 0 && (
            <button
              type="button"
              onClick={() => onStartWrongRetest(visibleRetestIds)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ซ่อมเฉพาะ{SUBJECT_MAP[subjectFilter].nameTh} ({visibleRetestIds.length} ข้อ)
            </button>
          )}
        </div>
      )}

      {notLearnedCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                <BookOpen className="h-4 w-4 text-amber-700" />
                สถิติบทเรียนที่แจ้งว่า “ยังไม่เคยเรียนเรื่องนี้” ({notLearnedCount} ข้อ · {notLearnedTopicGroups.length} บทเรียน)
              </div>
              <p className="mt-0.5 text-xs text-amber-900/80">
                เมื่อเรียนบทนั้นที่โรงเรียนแล้ว สามารถกดจัดชุดทบทวนเฉพาะบท หรือทบทวนรวมทุกบทที่บันทึกไว้ได้ทันที
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setLessonModal({
                    lessons: notLearnedTopicGroups.map((g) =>
                      buildTopicMiniLesson({
                        subject: g.subject,
                        topic: g.topic,
                      })
                    ),
                    reason: 'not_learned_yet',
                    retestIds:
                      notLearnedPendingIds.length > 0 ? notLearnedPendingIds : notLearnedAllIds,
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
              >
                <GraduationCap className="h-4 w-4 text-amber-700" />
                เรียนและอธิบายทุกบทก่อน ({notLearnedTopicGroups.length} บท)
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartWrongRetest(
                    notLearnedPendingIds.length > 0 ? notLearnedPendingIds : notLearnedAllIds
                  )
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                จัดชุดทบทวนบทที่ยังไม่เคยเรียน (
                {notLearnedPendingIds.length > 0 ? notLearnedPendingIds.length : notLearnedAllIds.length} ข้อ)
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {notLearnedTopicGroups.map((group) => {
              const targetIds = group.pendingIds.length > 0 ? group.pendingIds : group.questionIds;
              return (
                <div
                  key={group.key}
                  className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-amber-800">
                      {SUBJECT_MAP[group.subject].nameTh}
                    </div>
                    <div className="truncate text-xs font-medium text-slate-900">{group.topic}</div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      บันทึกไว้ {group.questionIds.length} ข้อ
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setLessonModal({
                          lessons: [
                            buildTopicMiniLesson({
                              subject: group.subject,
                              topic: group.topic,
                            }),
                          ],
                          reason: 'not_learned_yet',
                          retestIds: targetIds,
                        })
                      }
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#0F4C81] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                    >
                      <GraduationCap className="h-3 w-3" />
                      เรียนก่อน
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartWrongRetest(targetIds)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      ทบทวน ({targetIds.length})
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-10 text-center">
          <BookMarked className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-semibold text-slate-800">
            {entries.length === 0
              ? 'ยังไม่มีข้อผิดพลาดในสมุดบันทึก'
              : filter === 'due'
                ? 'ไม่มีข้อสอบที่ครบกำหนดทบทวนวันนี้'
                : 'ไม่มีรายการในหมวดนี้'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            เมื่อทำข้อสอบผิดหรือกด “ไม่ทราบคำตอบ” ระบบจะเก็บแยกประเภทและวางตาราง Spaced Repetition (1/3/7/14/30 วัน) อัตโนมัติ
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map(({ entry, question }) => {
            const isDue = dueIdSet.has(question.id);
            const rev = loadedReviews[question.id];
            const stemText = rev?.question ?? question.question;
            const choices = rev?.choices ?? question.choices;
            const correctIdx =
              typeof rev?.correctIndex === 'number' ? rev.correctIndex : question.correctIndex;
            const explanation = rev?.explanation ?? question.explanation ?? '';
            const isNotLearned = isNotLearnedEntry(entry);
            const isUnknownEntry = entry.entryReason === 'unknown' && !isNotLearned;
            const verifiedPasses = entry.verifiedPassCount ?? 0;

            return (
              <div key={question.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-slate-900">{question.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{SUBJECT_MAP[question.subject].nameTh}</span>
                    <span aria-hidden="true">·</span>
                    <span>{question.topic}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        isNotLearned
                          ? 'font-semibold text-amber-700'
                          : isUnknownEntry
                            ? 'font-semibold text-sky-700'
                            : 'font-semibold text-red-600'
                      }
                    >
                      {isNotLearned
                        ? `ยังไม่เคยเรียนเรื่องนี้ (${entry.wrongCount} ครั้ง)`
                        : isUnknownEntry
                          ? `กด “ไม่รู้” (${entry.wrongCount} ครั้ง)`
                          : `ตอบผิด ${entry.wrongCount} ครั้ง${entry.repeatMistakeCount > 0 ? ` (ซ้ำ ${entry.repeatMistakeCount})` : ''}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#0F4C81]">
                      {getStageIntervalLabel(entry.reviewStage, entry.mastered)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        verifiedPasses > 0
                          ? 'font-semibold text-emerald-700'
                          : entry.selfUnderstoodAt
                            ? 'font-semibold text-amber-700'
                            : 'text-slate-500'
                      }
                    >
                      {verifiedPasses > 0
                        ? `ผ่านยืนยันแล้ว ${verifiedPasses} ครั้ง`
                        : entry.selfUnderstoodAt
                          ? 'นักเรียนแจ้งว่าเข้าใจแล้ว (รอสอบยืนยัน)'
                          : 'ยังไม่ผ่านการยืนยัน'}
                    </span>
                    {!entry.mastered && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={isDue ? 'font-semibold text-amber-700' : 'text-slate-500'}>
                          {isDue
                            ? 'ครบกำหนดทบทวนวันนี้'
                            : `ทบทวนถัดไป ${formatDateTimeTh(entry.nextReviewAt)}`}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onMarkSelfUnderstood && !entry.mastered && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmMasteredTarget({
                            kind: 'self_understood',
                            questionId: question.id,
                            code: question.code,
                            topic: question.topic,
                            currentlyActive: Boolean(entry.selfUnderstoodAt),
                          })
                        }
                        className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                          entry.selfUnderstoodAt
                            ? 'border-amber-300 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {entry.selfUnderstoodAt ? 'ฉันเข้าใจแล้ว (รอยืนยัน)' : 'ฉันเข้าใจแล้ว'}
                      </button>
                    )}
                    {(isNotLearned || isUnknownEntry) && (
                      <button
                        type="button"
                        onClick={() =>
                          setLessonModal({
                            lessons: [
                              buildTopicMiniLesson({
                                subject: question.subject,
                                topic: question.topic,
                                subtopic: question.subtopic,
                                hint: question.hint,
                              }),
                            ],
                            reason: isNotLearned ? 'not_learned_yet' : 'unknown',
                            retestIds: [question.id],
                          })
                        }
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        เรียนบทนี้ก่อน
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartWrongRetest([question.id])}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      สอบยืนยัน
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmMasteredTarget({
                          kind: 'mastered',
                          questionId: question.id,
                          code: question.code,
                          topic: question.topic,
                          currentlyActive: entry.mastered,
                        })
                      }
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        entry.mastered
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {entry.mastered ? 'ปิดคิวแล้ว (นำกลับ)' : 'ปิดคิวทบทวน'}
                    </button>
                  </div>
                </div>

                <p className="mt-3 text-sm font-medium text-slate-900">
                  {stemText || `ข้อสอบรหัส ${question.code} (${question.topic})`}
                </p>

                {question.subject === 'english' && stemText && (
                  <div className="mt-2.5">
                    <EnglishAudioBar
                      questionId={`mistake-${question.id}`}
                      promptText={stemText}
                      choices={choices}
                      allowChoiceAudio
                      compact
                    />
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  <div
                    className={`rounded-lg border px-3 py-2 ${
                      isNotLearned
                        ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                        : 'border-red-200 bg-red-50/60 text-red-900'
                    }`}
                  >
                    <span className="font-semibold">
                      {isNotLearned || isUnknownEntry ? 'บันทึกตอนทำ: ' : 'คำตอบที่เคยเลือกผิด: '}
                    </span>
                    {isNotLearned
                      ? 'กด “ยังไม่เคยเรียนเรื่องนี้” (เก็บเข้าคิวทบทวนบทเรียน)'
                      : isUnknownEntry
                        ? 'กด “ไม่ทราบคำตอบ”'
                        : `${CHOICE_LABELS[entry.lastSelectedIndex]}. ${choices[entry.lastSelectedIndex] ?? '-'}`}
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-emerald-900">
                    <span className="font-semibold">เฉลยที่ถูกต้อง: </span>
                    {typeof correctIdx === 'number'
                      ? `${CHOICE_LABELS[correctIdx]}. ${choices[correctIdx] ?? ''}`
                      : 'กำลังโหลดเฉลยที่ได้รับอนุญาต...'}
                  </div>
                </div>

                {explanation && (
                  <div className="mt-3">
                    <ExplanationModeBox
                      questionKey={`mistake-exp-${question.id}`}
                      question={question.question}
                      explanation={explanation}
                      subject={question.subject}
                      topic={question.topic}
                      subtopic={question.subtopic}
                      hint={question.hint}
                      choices={choices}
                      correctIndex={typeof correctIdx === 'number' ? correctIdx : null}
                      compact
                    />
                  </div>
                )}

                {/* P3-LEARNING: Student-selected error cause strictly separated from system-inferred hint */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700">สาเหตุที่ฉันระบุ:</span>
                    {onSetErrorCause ? (
                      <select
                        value={entry.studentErrorCause ?? ''}
                        onChange={(e) =>
                          onSetErrorCause(
                            question.id,
                            (e.target.value || null) as ErrorCauseKey | null
                          )
                        }
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 outline-none focus:border-[#0F4C81]"
                      >
                        <option value="">-- เลือกสาเหตุ --</option>
                        {(Object.keys(ERROR_CAUSE_LABELS) as ErrorCauseKey[]).map((k) => (
                          <option key={k} value={k}>
                            {ERROR_CAUSE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-slate-600">
                        {entry.studentErrorCause ? ERROR_CAUSE_LABELS[entry.studentErrorCause] : 'ยังไม่ระบุ'}
                      </span>
                    )}
                  </div>
                  {entry.inferredErrorCause && (
                    <span className="text-[11px] text-slate-500">
                      ระบบคาดการณ์เบื้องต้น: {ERROR_CAUSE_LABELS[entry.inferredErrorCause]}
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <input
                    type="text"
                    value={entry.note}
                    onChange={(e) => onUpdateNote(question.id, e.target.value)}
                    placeholder="จดโน้ตช่วยจำสำหรับข้อนี้ (บันทึกอัตโนมัติ)..."
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0F4C81] focus:bg-white"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmMasteredTarget)}
        title={
          confirmMasteredTarget?.kind === 'self_understood'
            ? confirmMasteredTarget.currentlyActive
              ? 'ยืนยันยกเลิกเครื่องหมาย "ฉันเข้าใจแล้ว"'
              : 'ยืนยันบันทึกว่า "ฉันเข้าใจแล้ว (รอสอบยืนยัน)"'
            : confirmMasteredTarget?.currentlyActive
              ? 'ยืนยันนำข้อสอบกลับเข้าคิวรอทบทวน'
              : 'ยืนยันปิดคิวทบทวนข้อสอบนี้'
        }
        description={
          confirmMasteredTarget?.kind === 'self_understood'
            ? 'เครื่องหมาย "ฉันเข้าใจแล้ว" เป็นการบันทึกตนเองและจะยังคงอยู่ในคิวรอสอบยืนยันจนกว่าจะทำข้อสอบผ่านด้วยตนเอง'
            : confirmMasteredTarget?.currentlyActive
              ? 'ข้อสอบนี้จะถูกนำกลับมาอยู่ในรายการรอทบทวนอีกครั้ง'
              : 'ข้อสอบนี้จะถูกย้ายไปยังหมวดปิดคิวทบทวนและไม่แสดงในคิวทบทวนรายวัน'
        }
        details={
          confirmMasteredTarget
            ? [`รหัสข้อสอบ: ${confirmMasteredTarget.code}`, `หัวข้อ: ${confirmMasteredTarget.topic}`]
            : undefined
        }
        confirmLabel={
          confirmMasteredTarget?.kind === 'self_understood'
            ? 'ยืนยันการบันทึก'
            : confirmMasteredTarget?.currentlyActive
              ? 'ยืนยันนำกลับเข้าคิวทบทวน'
              : 'ยืนยันปิดคิวทบทวน'
        }
        onConfirm={() => {
          if (confirmMasteredTarget) {
            if (confirmMasteredTarget.kind === 'self_understood') {
              onMarkSelfUnderstood?.(confirmMasteredTarget.questionId);
            } else {
              onToggleMastered(confirmMasteredTarget.questionId);
            }
          }
          setConfirmMasteredTarget(null);
        }}
        onCancel={() => setConfirmMasteredTarget(null)}
      />

      {lessonModal && (
        <TopicMiniLessonModal
          lessons={lessonModal.lessons}
          reason={lessonModal.reason}
          primaryActionLabel="เข้าใจแล้ว! เริ่มทำโจทย์ทบทวนเรื่องนี้เลย"
          onPrimaryAction={() => {
            const ids = lessonModal.retestIds;
            setLessonModal(null);
            if (ids.length > 0) {
              onStartWrongRetest(ids);
            }
          }}
          onClose={() => setLessonModal(null)}
          onNavigateToLearningLab={
            onNavigateToLearningLab
              ? (mod, ctx) => {
                  setLessonModal(null);
                  onNavigateToLearningLab(mod, ctx);
                }
              : undefined
          }
        />
      )}
    </div>
  );
};

/* ==================== 3. EXAM HISTORY MODULE ==================== */
interface ExamHistoryViewProps {
  db: AppDatabase;
  questionMap: Map<string, Question>;
  onResumeSession?: (session: ExamSession) => void;
  onSubmitInterruptedSession?: (session: ExamSession) => void;
  onDeleteActiveSession?: (sessionId: string) => void;
  onStartRemedialDrill?: (title: string, questionIds: string[]) => void;
}

export const ExamHistoryView: React.FC<ExamHistoryViewProps> = ({
  db,
  questionMap,
  onResumeSession,
  onSubmitInterruptedSession,
  onDeleteActiveSession,
  onStartRemedialDrill,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(db.history[0]?.id ?? null);
  const [modeFilter, setModeFilter] = useState<string>('all');
  const [pendingHistoryConfirm, setPendingHistoryConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);
  const [loadedResult, setLoadedResult] = useState<{
    sessionId: string;
    session: ExamSession;
    questions: Question[];
  } | null>(null);

  const filtered = useMemo(() => {
    return db.history.filter((h) => modeFilter === 'all' || h.mode === modeFilter);
  }, [db.history, modeFilter]);

  const baseSelectedSession: ExamSession | null =
    db.history.find((h) => h.id === selectedId) ?? filtered[0] ?? null;

  // Fetch authoritative post-submission result & full question stems from server when viewing a history record
  useEffect(() => {
    if (!baseSelectedSession) return;
    if (loadedResult?.sessionId === baseSelectedSession.id) return;
    if (!baseSelectedSession.serverManaged && baseSelectedSession.revealedAnswers) return;

    let cancelled = false;
    void getSecureExamResult(baseSelectedSession.id)
      .then((res) => {
        if (!cancelled) {
          setLoadedResult({
            sessionId: baseSelectedSession.id,
            session: res.session,
            questions: res.questions,
          });
        }
      })
      .catch(() => {
        // Legacy pre-V3.0.4 history entries remain viewable with local summary
      });
    return () => {
      cancelled = true;
    };
  }, [baseSelectedSession, loadedResult?.sessionId]);

  const mergedQuestionMap = useMemo(() => {
    const map = new Map(questionMap);
    if (loadedResult && loadedResult.sessionId === baseSelectedSession?.id) {
      for (const q of loadedResult.questions) {
        map.set(q.id, q);
      }
    }
    return map;
  }, [questionMap, loadedResult, baseSelectedSession?.id]);

  const effectiveSelectedSession =
    loadedResult && loadedResult.sessionId === baseSelectedSession?.id
      ? loadedResult.session
      : baseSelectedSession;

  const trendData = [...db.history]
    .reverse()
    .slice(-12)
    .map((h, idx) => ({
      ครั้งที่: `#${idx + 1}`,
      คะแนนร้อยละ: h.accuracy,
    }));

  const handleExportCsv = () => {
    const header = 'ID,Mode,Title,Score,Total,Accuracy(%),ElapsedSec,CompletedAt\n';
    const body = db.history
      .map(
        (h) =>
          `"${h.id}","${h.mode}","${h.title.replace(/"/g, '""')}",${h.score},${h.totalQuestions},${h.accuracy},${h.elapsedSec},"${h.completedAt ?? ''}"`
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SMART_M1_Exam_History_${getBangkokDateKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ประวัติการสอบ (Exam History)</h1>
          <p className="mt-1 text-sm text-slate-600">
            ตรวจสอบพัฒนาการคะแนนย้อนหลังและเปิดดูตารางผลสอบ 5 คอลัมน์ของทุกชุดที่ทำเสร็จแล้ว
          </p>
        </div>

        <button
          type="button"
          disabled={db.history.length === 0}
          onClick={handleExportCsv}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
        >
          <Download className="h-4 w-4" />
          ส่งออก CSV
        </button>
      </div>

      {/* Interrupted / In-Progress Exams saved on Cloud so students never lose partial work */}
      {db.activeSessions.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-amber-950">
                ข้อสอบที่ทำค้างไว้ / หลุดกลางคัน ({db.activeSessions.length} ชุด)
              </h2>
              <p className="mt-0.5 text-xs text-amber-900/80">
                ระบบบันทึกคำตอบทุกข้อลงคลาวด์อัตโนมัติ คุณสามารถกดทำต่อจากข้อเดิมหรือส่งตรวจเท่าที่ทำไปแล้วได้ทันที
              </p>
            </div>
          </div>

          <div className="mt-4 divide-y divide-amber-200/70 rounded-lg border border-amber-200/80 bg-white">
            {db.activeSessions.map((sess) => {
              const answeredCount = Object.values(sess.attempts ?? {}).filter(
                (a) => a.selectedIndex !== null || Boolean(a.textAnswer) || a.isUnknown
              ).length;
              const pct =
                sess.totalQuestions > 0
                  ? Math.round((answeredCount / sess.totalQuestions) * 100)
                  : 0;
              return (
                <div
                  key={sess.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {sess.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-600">
                      <span className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                        ตอบแล้ว {answeredCount}/{sess.totalQuestions} ข้อ ({pct}%)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        ถึงข้อ {Math.min(sess.currentIndex + 1, Math.max(1, sess.totalQuestions))}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {formatSeconds(sess.elapsedSec)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>อัปเดตล่าสุด {formatDateTimeTh(sess.updatedAt)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onResumeSession && (
                      <button
                        type="button"
                        onClick={() => onResumeSession(sess)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5" />
                        ทำต่อจากเดิม
                      </button>
                    )}
                    {onSubmitInterruptedSession && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingHistoryConfirm({
                            title: 'ยืนยันการส่งตรวจข้อสอบที่ทำค้างไว้',
                            description:
                              'ข้อที่ยังไม่ได้ตอบจะไม่ถูกคิดคะแนน และระบบจะบันทึกผลสอบนี้เข้าประวัติทันที',
                            details: [
                              `ชุดข้อสอบ: ${sess.title}`,
                              `ตอบไปแล้ว: ${answeredCount}/${sess.totalQuestions} ข้อ (${pct}%)`,
                            ],
                            confirmLabel: 'ยืนยันส่งตรวจเท่าที่ทำ',
                            danger: answeredCount < sess.totalQuestions,
                            action: () => onSubmitInterruptedSession(sess),
                          })
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        ส่งตรวจเท่าที่ทำ
                      </button>
                    )}
                    {onDeleteActiveSession && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingHistoryConfirm({
                            title: 'ยืนยันการลบชุดข้อสอบที่ทำค้างไว้',
                            description:
                              'ชุดข้อสอบที่ทำค้างไว้และคำตอบที่บันทึกไว้ในชุดนี้จะถูกลบออกถาวร',
                            details: [
                              `ชุดข้อสอบ: ${sess.title}`,
                              `ตอบไปแล้ว: ${answeredCount}/${sess.totalQuestions} ข้อ (${pct}%)`,
                            ],
                            confirmLabel: 'ยืนยันลบชุดค้างไว้',
                            danger: true,
                            action: () => onDeleteActiveSession(sess.id),
                          })
                        }
                        title="ลบชุดที่ทำค้างไว้"
                        className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Weekly Progress Trend & Post-Exam Mistake Diagnosis */}
      <ProgressTrendDiagnosisPanel
        db={db}
        questionMap={mergedQuestionMap}
        selectedSession={effectiveSelectedSession}
        onStartRemedialDrill={onStartRemedialDrill}
      />

      {trendData.length >= 2 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">กราฟแนวโน้มคะแนนความแม่นยำ (%)</h2>
          <ChartBox className="mt-4 h-52 w-full">
              <LineChart data={trendData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="ครั้งที่" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} unit="%" />
                <Tooltip formatter={(v: unknown) => [`${v}%`, 'ความแม่นยำ']} />
                <Line
                  type="monotone"
                  dataKey="คะแนนร้อยละ"
                  stroke="#0F4C81"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#0F4C81' }}
                />
              </LineChart>
            </ChartBox>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <span className="text-sm font-semibold text-slate-900">
            รายการสอบทั้งหมด ({filtered.length} ครั้ง)
          </span>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            aria-label="กรองตามโหมด"
            className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs text-slate-700"
          >
            <option value="all">ทุกโหมด</option>
            <option value="full_mock">Full Mock Exam</option>
            <option value="exam">Secure Exam Mode</option>
            <option value="daily_pretest">Daily Pretest</option>
            <option value="speed">Speed Test</option>
            <option value="practice">Practice Mode</option>
            <option value="learning">Learning Mode</option>
            <option value="adaptive">Adaptive Learning</option>
            <option value="weak_point">Weak Point Drill</option>
            <option value="wrong_book">Wrong Book Retest</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            ยังไม่มีประวัติการสอบที่เสร็จสมบูรณ์
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">ชุดข้อสอบ</th>
                  <th className="px-4 py-3 text-right">คะแนน</th>
                  <th className="px-4 py-3 text-right">ความแม่นยำ</th>
                  <th className="px-4 py-3 text-right">เวลาที่ใช้</th>
                  <th className="px-4 py-3">วันเวลา</th>
                  <th className="px-4 py-3 text-right">รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((h) => {
                  const active = baseSelectedSession?.id === h.id;
                  return (
                    <tr
                      key={h.id}
                      onClick={() => setSelectedId(h.id)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-900">{h.title}</span>
                          {h.integrity && h.integrity.integrityLevel !== 'CLEAN' && (
                            <span
                              className={`font-mono text-[11px] font-semibold ${
                                h.integrity.integrityLevel === 'WARNING'
                                  ? 'text-red-700'
                                  : 'text-amber-800'
                              }`}
                            >
                              ·{' '}
                              {h.integrity.integrityLevel === 'WARNING'
                                ? 'พบหลักฐานต้องตรวจสอบ'
                                : 'มีบันทึกเหตุการณ์'}
                              {countIntegrityEvidenceItems(h.integrity) > 0
                                ? ` (${countIntegrityEvidenceItems(h.integrity)})`
                                : ''}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-slate-500">{h.id}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {h.score}/{h.totalQuestions}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          h.accuracy >= 70 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {h.accuracy}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <div>{formatMinutesSecondsTh(h.elapsedSec)}</div>
                        {(h.pausedDurationSec ?? 0) > 0 && (
                          <div className="text-[10px] font-medium text-amber-800">
                            พัก {formatMinutesSecondsTh(h.pausedDurationSec ?? 0)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTimeTh(h.completedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81]">
                          <Eye className="h-3.5 w-3.5" /> ดู 5 คอลัมน์
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {effectiveSelectedSession && (
        <div className="space-y-4">
          {effectiveSelectedSession.integrity && (
            <IntegrityEvidencePanel
              integrity={effectiveSelectedSession.integrity}
              sessionTitle={effectiveSelectedSession.title}
              defaultExpanded={effectiveSelectedSession.integrity.integrityLevel !== 'CLEAN'}
            />
          )}
          <FiveColumnResultTable
            session={effectiveSelectedSession}
            questionMap={mergedQuestionMap}
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingHistoryConfirm)}
        title={pendingHistoryConfirm?.title ?? ''}
        description={pendingHistoryConfirm?.description ?? ''}
        details={pendingHistoryConfirm?.details}
        confirmLabel={pendingHistoryConfirm?.confirmLabel}
        danger={pendingHistoryConfirm?.danger}
        onConfirm={() => {
          const fn = pendingHistoryConfirm?.action;
          setPendingHistoryConfirm(null);
          if (fn) fn();
        }}
        onCancel={() => setPendingHistoryConfirm(null)}
      />
    </div>
  );
};

/* ==================== 4. SMART LEARNING MODULE ==================== */
interface SmartLearningViewProps {
  db: AppDatabase;
  onStartSmartSession: (title: string, questionIds: string[]) => void;
}

export const SmartLearningView: React.FC<SmartLearningViewProps> = ({
  db,
  onStartSmartSession,
}) => {
  const analytics = useMemo(() => computePerformanceAnalytics(db), [db]);
  const adaptive = useMemo(() => computeDetailedAdaptiveProfile(db), [db]);
  const [selectedSubject, setSelectedSubject] = useState<SubjectKey>('math');
  const [cardIndex, setCardIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);

  // STRICT POOL ISOLATION: Active Recall Flashcards use the dedicated OFFLINE_PRACTICE_POOL
  // so protected server examination answers are NEVER exposed prior to exam submission.
  const subjectCards = useMemo(
    () => OFFLINE_PRACTICE_POOL.filter((q) => q.subject === selectedSubject),
    [selectedSubject]
  );

  const currentCard = subjectCards[cardIndex % Math.max(1, subjectCards.length)];

  const adaptivePack = useMemo(
    () => generateAdaptivePracticeSet(db, { count: 12, subject: 'all', includeDueReview: true }),
    [db]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            แผนการเรียนรู้อัจฉริยะ (Adaptive Smart Learning)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            วิเคราะห์แบบกำหนดแน่นอนจากวิชา หัวข้อ ระดับความยาก ความแม่นยำ และเวลาต่อข้อ เพื่อจัดชุดฝึกเฉพาะบุคคลครบ 6 วิชา
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onStartSmartSession(
              `Adaptive Practice ประจำวัน (${adaptivePack.questionIds.length} ข้อ)`,
              adaptivePack.questionIds
            )
          }
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
        >
          <Sparkles className="h-4 w-4" />
          เริ่มชุด Adaptive แนะนำวันนี้ ({adaptivePack.questionIds.length} ข้อ)
        </button>
      </div>

      {/* 6-Subject Adaptive Study Plan */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {SUBJECTS.map((subj) => {
          const stat = analytics.subjectStats.find((s) => s.subject === subj.key);
          const nextDiff = adaptive.recommendedNextDifficulty[subj.key];
          const priority =
            !stat || stat.attempted === 0
              ? 'เริ่มประเมินพื้นฐาน'
              : stat.accuracy < 65
                ? 'เร่งเสริมความเข้าใจ'
                : stat.accuracy < 85
                  ? 'ฝึกความเร็วและแม่นยำ'
                  : 'ยกระดับข้อสอบยาก';

          return (
            <div key={subj.key} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-sm font-semibold text-slate-900">{subj.nameTh}</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#0F4C81] tabular-nums">
                {stat && stat.attempted > 0 ? `${stat.accuracy}%` : '-'}
              </div>
              <div className="mt-1 text-xs text-slate-600">{priority}</div>
              <div className="mt-1 text-[11px] font-medium text-slate-500">
                ระดับแนะนำ: {DIFFICULTY_LABELS[nextDiff]}
              </div>
              <button
                type="button"
                onClick={() => {
                  const pack = generateAdaptivePracticeSet(db, {
                    count: 10,
                    subject: subj.key,
                    includeDueReview: true,
                  });
                  onStartSmartSession(`Adaptive Drill: ${subj.nameTh}`, pack.questionIds);
                }}
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline"
              >
                ฝึก Adaptive <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Adaptive Difficulty & Priority Topics Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-slate-900">
            สถิติแยกตามระดับความยาก (5 ระดับ)
          </h2>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {adaptive.byDifficulty.map((d) => (
              <div key={d.difficulty} className="flex items-center justify-between py-2.5">
                <span className="font-medium text-slate-800">
                  {DIFFICULTY_LABELS[d.difficulty]}
                </span>
                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span className="text-slate-500">{d.attempted} ข้อ</span>
                  <span className="w-10 text-right font-semibold text-slate-900">
                    {d.attempted > 0 ? `${d.accuracy}%` : '-'}
                  </span>
                  <span className="w-10 text-right text-slate-500">
                    {d.attempted > 0 ? `${d.avgTimeSec}s` : '-'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-slate-900">
            บทเรียนลำดับความสำคัญสูงสุดสำหรับชุด Adaptive ถัดไป
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">{adaptivePack.summary}</p>
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {adaptive.topicPriorities.slice(0, 5).map((tp) => (
              <div
                key={`${tp.subject}-${tp.topic}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">
                    [{SUBJECT_MAP[tp.subject].nameTh}] {tp.topic}
                  </div>
                  <div className="text-slate-500">
                    {tp.reason} · แนะนำระดับ {DIFFICULTY_LABELS[tp.recommendedDifficulty]}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onStartSmartSession(`Adaptive: ${tp.topic}`, tp.questionIds.slice(0, 8))
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
                >
                  ฝึกบทนี้
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Isolated Offline Practice Flashcard Trainer */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              แฟลชการ์ดทบทวนแนวคิด & สูตรสำคัญ (ชุดฝึกแยกคลัง — ไม่ซ้ำคลังสอบจริง)
            </h2>
            <p className="text-xs text-slate-500">
              อ่านโจทย์ คิดคำตอบในใจ แล้วกดเปิดเฉลยเพื่อเสริมความจำระยะยาว (แยกออกจากคลังข้อสอบหลัก 100%)
            </p>
          </div>
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
            {SUBJECTS.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  setSelectedSubject(s.key);
                  setCardIndex(0);
                  setRevealed(false);
                }}
                className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                  selectedSubject === s.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.nameTh}
              </button>
            ))}
          </div>
        </div>

        {currentCard && (
          <div className="mt-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                การ์ด {(cardIndex % subjectCards.length) + 1} / {subjectCards.length} ·{' '}
                {currentCard.code} · {currentCard.topic}
              </span>
              <span className="font-mono tabular-nums">
                เวลาแนะนำ {currentCard.recommendedSeconds}s
              </span>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-6">
              <p className="text-base leading-relaxed font-medium text-slate-900">
                <MathText text={currentCard.question} />
              </p>
              {currentCard.illustration_type &&
                currentCard.illustration_type !== 'none' &&
                currentCard.illustration_data && (
                  <div className="mt-3">
                    <QuestionIllustration
                      type={currentCard.illustration_type}
                      data={currentCard.illustration_data}
                      compact
                    />
                  </div>
                )}
              <p className="mt-3 text-xs text-slate-600">
                <span className="font-semibold">คำใบ้:</span> <MathText text={currentCard.hint || ''} />
              </p>

              {revealed && typeof currentCard.correctIndex === 'number' && (
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <div className="text-sm font-semibold text-emerald-800">
                    คำตอบที่ถูกต้อง: {CHOICE_LABELS[currentCard.correctIndex]}.{' '}
                    <MathText text={currentCard.choices[currentCard.correctIndex] || ''} />
                  </div>
                  <div className="mt-2.5">
                    <ExplanationModeBox
                      questionKey={`flashcard-${currentCard.id}`}
                      question={currentCard.question}
                      explanation={currentCard.explanation ?? ''}
                      subject={currentCard.subject}
                      topic={currentCard.topic}
                      subtopic={currentCard.subtopic}
                      hint={currentCard.hint}
                      choices={currentCard.choices}
                      correctIndex={currentCard.correctIndex}
                      compact
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setRevealed((r) => !r)}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                {revealed ? 'ซ่อนเฉลย' : 'เปิดดูเฉลยและหลักการ'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => (i - 1 + subjectCards.length) % subjectCards.length);
                    setRevealed(false);
                  }}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  การ์ดก่อนหน้า
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => (i + 1) % subjectCards.length);
                    setRevealed(false);
                  }}
                  className="min-h-[42px] rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
                >
                  การ์ดถัดไป
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
