import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  BookOpen,
  Zap,
  AlertCircle,
  Clock,
  CheckCircle2,
  ArrowRight,
  Cloud,
  Flame,
  Calendar,
  Send,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  AppDatabase,
  DIFFICULTY_LABELS,
  DIFFICULTY_ORDER,
  Difficulty,
  ExamModeType,
  ExamSession,
  ModuleKey,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import {
  computePerformanceAnalytics,
  formatDateTimeTh,
  formatSeconds,
} from '../lib/storageEngine';
import {
  computeReadinessAssessment,
  getDueReviewEntries,
  getLocalDateKey,
} from '../lib/adaptiveEngine';
import { buildStudyPlanOverview } from '../lib/studyPlanner';

interface DashboardViewProps {
  db: AppDatabase;
  isAdminRole?: boolean;
  onNavigate: (mod: ModuleKey) => void;
  onStartQuickExam: (
    mode: 'exam' | 'practice' | 'speed',
    subject: SubjectKey | 'all',
    count: number
  ) => void;
  onStartFilteredExam?: (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    difficulty: Difficulty | 'all';
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
  }) => void;
  onResumeSession: (session: ExamSession) => void;
  onSubmitInterruptedSession?: (session: ExamSession) => void;
}

function getDateKeyFromIso(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return getLocalDateKey(d);
}

function countAnsweredInSession(session: ExamSession): number {
  return Object.values(session.attempts ?? {}).filter(
    (a) => a.selectedIndex !== null || Boolean(a.textAnswer) || a.isUnknown
  ).length;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  isAdminRole = false,
  onNavigate,
  onStartQuickExam,
  onStartFilteredExam,
  onResumeSession,
  onSubmitInterruptedSession,
}) => {
  const analytics = computePerformanceAnalytics(db);
  const readiness = computeReadinessAssessment(db);
  const planOverview = buildStudyPlanOverview(db);
  const today = getLocalDateKey();
  const dailyDoneToday = db.dailyPretest.lastCompletedDate === today;
  const dueReviewCount = getDueReviewEntries(db.wrongBook).length;
  const unmasteredWrongCount = Object.values(db.wrongBook).filter((w) => !w.mastered).length;
  const weakTopics = analytics.topicStats.filter((t) => t.status === 'weak');

  // Quick Subject & Difficulty Filter state
  const [filterSubject, setFilterSubject] = useState<SubjectKey | 'all'>('all');
  const [filterDifficulty, setFilterDifficulty] = useState<Difficulty | 'all'>('all');
  const [filterMode, setFilterMode] = useState<'practice' | 'exam' | 'speed'>('practice');
  const [filterCount, setFilterCount] = useState<number>(10);

  // Smooth mount animation for the daily goal SVG ring
  const [ringReady, setRingReady] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setRingReady(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  // Compute today's answered questions (completed exams today + partial progress in active sessions today)
  const dailyGoalTarget = Math.max(5, Number(db.profile.dailyGoalQuestions) || 15);
  const todayAnsweredCount = useMemo(() => {
    let total = 0;
    for (const h of db.history) {
      if (getDateKeyFromIso(h.completedAt ?? h.updatedAt) === today) {
        total += countAnsweredInSession(h);
      }
    }
    for (const active of db.activeSessions) {
      if (getDateKeyFromIso(active.updatedAt) === today) {
        total += countAnsweredInSession(active);
      }
    }
    return total;
  }, [db.history, db.activeSessions, today]);

  const dailyGoalPct = Math.min(100, Math.round((todayAnsweredCount / dailyGoalTarget) * 100));
  const dailyGoalReached = todayAnsweredCount >= dailyGoalTarget;
  const remainingForDailyGoal = Math.max(0, dailyGoalTarget - todayAnsweredCount);

  // SVG ring geometry
  const ringSize = 112;
  const ringStroke = 9;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringReady
    ? ringCircumference - (dailyGoalPct / 100) * ringCircumference
    : ringCircumference;

  // Count matching questions in the active bank for the selected subject + difficulty filter
  const matchingQuestionCount = useMemo(() => {
    return db.questions.filter((q) => {
      if (!q.active) return false;
      if (filterSubject !== 'all' && q.subject !== filterSubject) return false;
      if (filterDifficulty !== 'all' && q.difficulty !== filterDifficulty) return false;
      return true;
    }).length;
  }, [db.questions, filterSubject, filterDifficulty]);

  const effectiveLaunchCount = Math.min(filterCount, Math.max(1, matchingQuestionCount));

  const handleLaunchFiltered = () => {
    if (matchingQuestionCount === 0) return;
    const subjLabel =
      filterSubject === 'all' ? 'รวม 6 วิชา' : SUBJECT_MAP[filterSubject].nameTh;
    const diffLabel =
      filterDifficulty === 'all' ? 'ทุกระดับ' : DIFFICULTY_LABELS[filterDifficulty];
    const modeLabel =
      filterMode === 'exam'
        ? 'จำลองสอบ'
        : filterMode === 'speed'
          ? 'ฝึกความเร็ว'
          : 'ฝึกทำพร้อมเฉลย';

    if (onStartFilteredExam) {
      onStartFilteredExam({
        mode: filterMode,
        subject: filterSubject,
        difficulty: filterDifficulty,
        count: effectiveLaunchCount,
        timeLimitSec:
          filterMode === 'exam'
            ? effectiveLaunchCount * 72
            : filterMode === 'speed'
              ? effectiveLaunchCount * 30
              : null,
        perQuestionTargetSec: filterMode === 'speed' ? 30 : null,
        title: `${modeLabel} · ${subjLabel} (${diffLabel} · ${effectiveLaunchCount} ข้อ)`,
      });
      return;
    }
    onStartQuickExam(filterMode, filterSubject, effectiveLaunchCount);
  };

  const chartData = analytics.subjectStats.map((s) => ({
    name: s.nameTh,
    ความแม่นยำ: s.accuracy,
    จำนวนที่ทำ: s.attempted,
  }));

  return (
    <div className="space-y-6">
      {/* Non-blocking Daily Pretest Reminder Banner */}
      {db.dailyPretest.reminderEnabled && !dailyDoneToday && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-4 transition-colors duration-200">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <Flame className="h-4 w-4 text-amber-600" />
              แจ้งเตือน Daily Pretest ประจำวัน ({db.dailyPretest.reminderTime} น.) · Streak{' '}
              {db.dailyPretest.currentStreak} วัน
            </div>
            <div className="mt-0.5 text-sm font-medium text-slate-900">
              ทำข้อสอบอุ่นเครื่องวันนี้ {db.dailyPretest.defaultCount} ข้อ (ครบทั้ง 6 วิชา)
              {dueReviewCount > 0 ? ` · มีข้อผิดครบกำหนดทบทวน ${dueReviewCount} ข้อ` : ''}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('daily_pretest')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              ไปทำ Daily Pretest
            </button>
            <button
              type="button"
              onClick={() => onNavigate('study_planner')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 transition-colors duration-150 hover:bg-amber-50 whitespace-nowrap"
            >
              <Calendar className="h-3.5 w-3.5" />
              แผน 90 วัน ({planOverview.activePhase.titleTh})
            </button>
          </div>
        </div>
      )}

      {/* Interrupted / In-Progress Exams Banner (Shows ALL cloud-saved active sessions) */}
      {db.activeSessions.length > 0 && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-5 transition-all duration-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-sky-900">
                พบข้อสอบที่ทำค้างไว้ / บันทึกอัตโนมัติ ({db.activeSessions.length} ชุด)
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                คำตอบถูกบันทึกบนคลาวด์แล้ว สามารถกดทำต่อจากข้อเดิมหรือส่งตรวจเท่าที่ทำไปแล้วได้ทันที
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap"
            >
              ดูทั้งหมดในประวัติ
            </button>
          </div>

          <div className="mt-3 divide-y divide-sky-200/70 rounded-lg border border-sky-200/80 bg-white">
            {db.activeSessions.slice(0, 3).map((sess) => {
              const answeredCount = countAnsweredInSession(sess);
              const pct =
                sess.totalQuestions > 0
                  ? Math.round((answeredCount / sess.totalQuestions) * 100)
                  : 0;
              return (
                <div
                  key={sess.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors duration-150 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {sess.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                        ตอบแล้ว {answeredCount}/{sess.totalQuestions} ข้อ ({pct}%)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        ใช้เวลาแล้ว {formatSeconds(sess.elapsedSec)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>อัปเดตล่าสุด {formatDateTimeTh(sess.updatedAt)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onResumeSession(sess)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#0B3A63] whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      ทำต่อจากเดิม
                    </button>
                    {onSubmitInterruptedSession && (
                      <button
                        type="button"
                        onClick={() => onSubmitInterruptedSession(sess)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        ส่งตรวจเท่าที่ทำ
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hero Greeting + Daily Goal Animated Progress Ring + Primary Quick Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-8">
            <div className="text-xs text-slate-500">
              {db.profile.name} · {db.profile.grade} · {db.profile.targetSchool}
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              ศูนย์ควบคุมการเตรียมสอบเข้า ม.1
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              ฝึกทำข้อสอบมาตรฐานครบ 6 วิชาหลัก (รวมความถนัดและเหตุผล) พร้อมแผนติว 90 วัน (เหลือ{' '}
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {planOverview.daysRemaining}
              </span>{' '}
              วัน) และวิเคราะห์ผลรายข้อแบบตาราง 5 คอลัมน์
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onStartQuickExam('exam', 'all', 25)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#0B3A63] active:scale-[0.99] whitespace-nowrap"
              >
                <Play className="h-4 w-4" />
                จำลองสอบ 25 ข้อ
              </button>
              <button
                type="button"
                onClick={() => onStartQuickExam('practice', 'all', 10)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-all duration-150 hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99] whitespace-nowrap"
              >
                <BookOpen className="h-4 w-4 text-sky-700" />
                ฝึกทำพร้อมเฉลย
              </button>
              <button
                type="button"
                onClick={() => onStartQuickExam('speed', 'all', 10)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-all duration-150 hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99] whitespace-nowrap"
              >
                <Zap className="h-4 w-4 text-amber-600" />
                ฝึกความเร็ว 30 วิ/ข้อ
              </button>
            </div>
          </div>

          {/* Animated Daily Goal Progress Ring */}
          <div
            className={`flex items-center gap-4 rounded-xl border p-4 transition-colors duration-300 lg:col-span-4 ${
              dailyGoalReached
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <div className="relative h-[112px] w-[112px] shrink-0">
              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                className="-rotate-90"
                role="img"
                aria-label={`ความคืบหน้าเป้าหมายรายวัน ${dailyGoalPct}% (${todayAnsweredCount} จาก ${dailyGoalTarget} ข้อ)`}
              >
                {dailyGoalReached && (
                  <circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius + 3}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    className="animate-goal-ring-halo"
                  />
                )}
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  fill="none"
                  stroke={dailyGoalReached ? '#D1FAE5' : '#E2E8F0'}
                  strokeWidth={ringStroke}
                />
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  fill="none"
                  stroke={dailyGoalReached ? '#059669' : '#0F4C81'}
                  strokeWidth={ringStroke}
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="goal-ring-track"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                {dailyGoalReached ? (
                  <div className="animate-goal-check-pop flex flex-col items-center">
                    <Trophy className="h-5 w-5 text-emerald-700" />
                    <span className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                      100%
                    </span>
                  </div>
                ) : (
                  <>
                    <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                      {dailyGoalPct}%
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {todayAnsweredCount}/{dailyGoalTarget} ข้อ
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-slate-500">เป้าหมายรายวันวันนี้</div>
              <div
                className={`mt-0.5 text-sm font-bold transition-colors duration-200 ${
                  dailyGoalReached ? 'text-emerald-800' : 'text-slate-900'
                }`}
              >
                {dailyGoalReached ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    บรรลุเป้าหมายแล้ว!
                  </span>
                ) : (
                  `อีก ${remainingForDailyGoal} ข้อจะครบเป้า`
                )}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                วันนี้ทำแล้ว{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {todayAnsweredCount}
                </span>{' '}
                / <span className="font-mono tabular-nums">{dailyGoalTarget}</span> ข้อ
                {' · '}Streak{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {db.dailyPretest.currentStreak}
                </span>{' '}
                วัน
              </div>
            </div>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 lg:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500">ความพร้อมสอบเข้า ม.1</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
              {readiness.hasSufficientData && readiness.overallScore !== null
                ? `${readiness.overallScore}/100`
                : 'ข้อมูลยังไม่พอ'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              ทำแล้ว {analytics.totalAttempts} ข้อ (เกณฑ์ ≥{readiness.minimumAttemptsRequired})
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">ความแม่นยำเฉลี่ย</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {analytics.overallAccuracy}%
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              จากทั้งหมด {db.history.length} ครั้งที่ส่งตรวจ
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">เวลาเฉลี่ยต่อข้อ</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {analytics.avgTimeSec}s
            </div>
            <div className="mt-0.5 text-xs text-slate-500">เกณฑ์แนะนำ 50–75 วินาที</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">สมุดข้อที่เคยผิด</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {unmasteredWrongCount} ข้อ
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {weakTopics.length > 0 ? `พบจุดอ่อน ${weakTopics.length} บท` : 'รอข้อมูลเพิ่มเติม'}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Subject & Difficulty Filter Studio */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#0F4C81]" />
              <h2 className="text-base font-semibold text-slate-900">
                เลือกฝึกเฉพาะจุดตามวิชาและระดับความยาก
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              กรองวิชาและระดับความยากที่ต้องการ แล้วเริ่มทำได้ทันทีจากหน้าหลัก
            </p>
          </div>
          <div className="font-mono text-xs text-slate-600 tabular-nums">
            พร้อมใช้งาน{' '}
            <strong className="text-[#0F4C81]">{matchingQuestionCount} ข้อ</strong>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          {/* Subject Filter Row */}
          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-600">เลือกวิชา</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFilterSubject('all')}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                  filterSubject === 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                ทุกวิชา (6 วิชา)
              </button>
              {SUBJECTS.map((subj) => (
                <button
                  key={subj.key}
                  type="button"
                  onClick={() => setFilterSubject(subj.key)}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                    filterSubject === subj.key
                      ? 'bg-[#0F4C81] text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {subj.nameTh}
                </button>
              ))}
            </div>
          </div>

          {/* Difficulty + Mode + Count Row */}
          <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-12 md:items-end">
            <div className="md:col-span-5">
              <div className="mb-1.5 text-xs font-medium text-slate-600">ระดับความยาก</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterDifficulty('all')}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                    filterDifficulty === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  ทุกระดับ
                </button>
                {DIFFICULTY_ORDER.map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setFilterDifficulty(diff)}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                      filterDifficulty === diff
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {DIFFICULTY_LABELS[diff]}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4">
              <div className="mb-1.5 text-xs font-medium text-slate-600">โหมดและจำนวนข้อ</div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                  {(
                    [
                      { key: 'practice', label: 'ฝึกเฉลย' },
                      { key: 'exam', label: 'สอบจริง' },
                      { key: 'speed', label: 'ความเร็ว' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setFilterMode(m.key)}
                      className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                        filterMode === m.key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="เลือกจำนวนข้อ"
                  value={filterCount}
                  onChange={(e) => setFilterCount(Number(e.target.value))}
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800"
                >
                  {[5, 10, 15, 25].map((n) => (
                    <option key={n} value={n}>
                      {n} ข้อ
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="md:col-span-3 md:text-right">
              <button
                type="button"
                disabled={matchingQuestionCount === 0}
                onClick={handleLaunchFiltered}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-[#0B3A63] active:scale-[0.99] disabled:opacity-40 md:w-auto whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                เริ่มทำ {matchingQuestionCount > 0 ? `${effectiveLaunchCount} ข้อ` : '0 ข้อ'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Subject Performance Chart */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                ความแม่นยำแยกรายวิชา (6 วิชาหลัก)
              </h2>
              <p className="text-xs text-slate-500">
                อัปเดตอัตโนมัติทุกครั้งที่ส่งข้อสอบในทุกโหมด
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('weak_point')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap"
            >
              วิเคราะห์จุดอ่อน <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} unit="%" />
                <Tooltip
                  formatter={(value: unknown) => [`${value}%`, 'ความแม่นยำ']}
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="ความแม่นยำ" fill="#0F4C81" radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 lg:grid-cols-6">
            {SUBJECTS.map((subj) => {
              const st = analytics.subjectStats.find((s) => s.subject === subj.key);
              return (
                <button
                  key={subj.key}
                  type="button"
                  onClick={() => onStartQuickExam('practice', subj.key, 10)}
                  className="rounded-lg border border-slate-200 p-2.5 text-left transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50"
                >
                  <div className="text-xs font-semibold text-slate-900">{subj.nameTh}</div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                    {st?.attempted ?? 0} ข้อ · {st?.accuracy ?? 0}%
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Recent History (& Admin-only Cloud Status) */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">ประวัติการสอบล่าสุด</h2>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-[#0F4C81] hover:underline"
              >
                ดูทั้งหมด
              </button>
            </div>

            {db.history.length === 0 ? (
              <div className="mt-5 rounded-lg border border-dashed border-slate-200 p-6 text-center">
                <Clock className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  {db.activeSessions.length > 0
                    ? `มีข้อสอบทำค้างไว้ ${db.activeSessions.length} ชุด (ยังไม่ได้ส่งตรวจ)`
                    : 'ยังไม่มีประวัติการสอบที่ส่งตรวจแล้ว'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {db.activeSessions.length > 0
                    ? 'กดทำต่อหรือส่งตรวจจากแถบด้านบนเพื่อบันทึกคะแนนและดูตารางวิเคราะห์ 5 คอลัมน์'
                    : 'เริ่มทำแบบฝึกหัดหรือจำลองสอบเพื่อบันทึกผลและดูตารางวิเคราะห์ 5 คอลัมน์'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    db.activeSessions[0]
                      ? onResumeSession(db.activeSessions[0])
                      : onStartQuickExam('practice', 'all', 5)
                  }
                  className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#0B3A63]"
                >
                  {db.activeSessions[0] ? 'ทำชุดที่ค้างไว้ต่อ' : 'ลองทำชุดทดสอบ 5 ข้อ'}
                </button>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {db.history.slice(0, 5).map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatDateTimeTh(item.completedAt)} · {formatSeconds(item.elapsedSec)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {item.score}/{item.totalQuestions}
                      </div>
                      <div
                        className={`font-mono text-xs tabular-nums ${
                          item.accuracy >= 70 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {item.accuracy}%
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cloud & Automation Summary (Strictly Admin/Super Admin ONLY) */}
          {isAdminRole && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-[#0F4C81]" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    สถานะฐานข้อมูลคลาวด์ & ระบบอัตโนมัติ
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="text-xs font-medium text-[#0F4C81] hover:underline"
                >
                  ไปที่ Admin Center
                </button>
              </div>

              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Google Drive & Sheets</span>
                  {db.cloud.spreadsheetUrl ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> เชื่อมต่อแล้ว
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                      <AlertCircle className="h-3.5 w-3.5" /> ยังไม่ได้ติดตั้งคลาวด์
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">จำนวนจุดสำรองข้อมูล (Backup)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {db.backups.length} ชุด
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">ซิงก์ล่าสุด</span>
                  <span className="font-mono text-slate-700">
                    {formatDateTimeTh(db.cloud.lastSyncedAt)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
