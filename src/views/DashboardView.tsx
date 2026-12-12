import React from 'react';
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
import { AppDatabase, ExamSession, ModuleKey, SUBJECTS, SubjectKey } from '../types/exam';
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
  onNavigate: (mod: ModuleKey) => void;
  onStartQuickExam: (mode: 'exam' | 'practice' | 'speed', subject: SubjectKey | 'all', count: number) => void;
  onResumeSession: (session: ExamSession) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  onNavigate,
  onStartQuickExam,
  onResumeSession,
}) => {
  const analytics = computePerformanceAnalytics(db);
  const readiness = computeReadinessAssessment(db);
  const planOverview = buildStudyPlanOverview(db);
  const today = getLocalDateKey();
  const dailyDoneToday = db.dailyPretest.lastCompletedDate === today;
  const dueReviewCount = getDueReviewEntries(db.wrongBook).length;
  const unmasteredWrongCount = Object.values(db.wrongBook).filter((w) => !w.mastered).length;
  const latestActive = db.activeSessions[0] ?? null;
  const weakTopics = analytics.topicStats.filter((t) => t.status === 'weak');

  const chartData = analytics.subjectStats.map((s) => ({
    name: s.nameTh,
    ความแม่นยำ: s.accuracy,
    จำนวนที่ทำ: s.attempted,
  }));

  return (
    <div className="space-y-6">
      {/* Non-blocking Daily Pretest Reminder Banner */}
      {db.dailyPretest.reminderEnabled && !dailyDoneToday && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-4">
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
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              ไปทำ Daily Pretest
            </button>
            <button
              type="button"
              onClick={() => onNavigate('study_planner')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-50 whitespace-nowrap"
            >
              <Calendar className="h-3.5 w-3.5" />
              แผน 90 วัน ({planOverview.activePhase.titleTh})
            </button>
          </div>
        </div>
      )}
      {/* Resume Auto-Saved Exam Banner (if any active session exists) */}
      {latestActive && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50/70 px-5 py-4">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-sky-900">
              พบข้อสอบที่บันทึกอัตโนมัติค้างไว้
            </div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900">
              {latestActive.title}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-mono tabular-nums">
                ถึงข้อ {latestActive.currentIndex + 1}/{latestActive.totalQuestions}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ใช้เวลาแล้ว {formatSeconds(latestActive.elapsedSec)}
              </span>
              <span aria-hidden="true">·</span>
              <span>อัปเดตล่าสุด {formatDateTimeTh(latestActive.updatedAt)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onResumeSession(latestActive)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
          >
            <Play className="h-4 w-4" />
            กลับมาทำต่อทันที
          </button>
        </div>
      )}

      {/* Hero Greeting + Primary Quick Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="text-xs text-slate-500">
              {db.profile.name} · {db.profile.grade} · {db.profile.targetSchool}
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              ศูนย์ควบคุมการเตรียมสอบเข้า ม.1
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              คลังข้อสอบมาตรฐานครบ 6 วิชาหลัก (รวมความถนัดและเหตุผล) จำนวน{' '}
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {db.questions.length}
              </span>{' '}
              ข้อ พร้อมแผนติว 90 วัน (เหลือ{' '}
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {planOverview.daysRemaining}
              </span>{' '}
              วัน) และวิเคราะห์ผลแบบตาราง 5 คอลัมน์
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onStartQuickExam('exam', 'all', 25)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              จำลองสอบ 25 ข้อ
            </button>
            <button
              type="button"
              onClick={() => onStartQuickExam('practice', 'all', 10)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <BookOpen className="h-4 w-4 text-sky-700" />
              ฝึกทำพร้อมเฉลย
            </button>
            <button
              type="button"
              onClick={() => onStartQuickExam('speed', 'all', 10)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Zap className="h-4 w-4 text-amber-600" />
              ฝึกความเร็ว 30 วิ/ข้อ
            </button>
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
              จากทั้งหมด {db.history.length} ครั้งที่สอบ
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
                  className="rounded-lg border border-slate-200 p-2.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
                >
                  <div className="text-xs font-semibold text-slate-900">{subj.nameTh}</div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                    {st?.totalQuestionsInBank ?? 0} ข้อ · {st?.accuracy ?? 0}%
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Recent History & Cloud Status */}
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
                <p className="mt-2 text-sm font-medium text-slate-700">ยังไม่มีประวัติการสอบ</p>
                <p className="mt-1 text-xs text-slate-500">
                  เริ่มทำแบบฝึกหัดหรือจำลองสอบเพื่อบันทึกผลและดูตารางวิเคราะห์ 5 คอลัมน์
                </p>
                <button
                  type="button"
                  onClick={() => onStartQuickExam('practice', 'all', 5)}
                  className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                >
                  ลองทำชุดทดสอบ 5 ข้อ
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

          {/* Cloud & Automation Summary */}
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
        </div>
      </div>
    </div>
  );
};
