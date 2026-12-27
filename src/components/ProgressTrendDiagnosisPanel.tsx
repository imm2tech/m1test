import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertCircle, Play, TrendingDown, TrendingUp } from 'lucide-react';
import {
  AppDatabase,
  ExamSession,
  Question,
  SUBJECTS,
  SubjectKey,
} from '../types/exam';
import {
  computeWeeklyProgressTrend,
  diagnoseExamSession,
} from '../lib/progressDiagnosisEngine';
import { ChartBox } from './ChartBox';

interface ProgressTrendDiagnosisPanelProps {
  db: AppDatabase;
  questionMap?: Map<string, Question>;
  selectedSession?: ExamSession | null;
  onStartRemedialDrill?: (title: string, questionIds: string[]) => void;
}

export const ProgressTrendDiagnosisPanel: React.FC<ProgressTrendDiagnosisPanelProps> = ({
  db,
  questionMap,
  selectedSession,
  onStartRemedialDrill,
}) => {
  const [subjectTab, setSubjectTab] = useState<SubjectKey | 'all'>('all');

  const resolvedMap = useMemo(() => {
    if (questionMap && questionMap.size > 0) return questionMap;
    return new Map(db.questions.map((q) => [q.id, q]));
  }, [questionMap, db.questions]);

  const weekly = useMemo(() => computeWeeklyProgressTrend(db, 8), [db]);

  const targetSession: ExamSession | null = useMemo(() => {
    if (selectedSession && selectedSession.status === 'completed') return selectedSession;
    return db.history.find((h) => h.status === 'completed') ?? null;
  }, [selectedSession, db.history]);

  const diagnosis = useMemo(() => {
    if (!targetSession) return null;
    return diagnoseExamSession(targetSession, resolvedMap, db.wrongBook);
  }, [targetSession, resolvedMap, db.wrongBook]);

  const chartRows = useMemo(() => {
    return weekly.points.map((pt) => {
      const acc =
        subjectTab === 'all'
          ? pt.overallAccuracy
          : pt.subjectAccuracy[subjectTab] ?? null;
      return {
        สัปดาห์: pt.weekLabelTh,
        ความแม่นยำ: acc,
        เวลาเฉลี่ย: pt.avgTimeSec,
        จำนวนข้อ: pt.questionsCount,
      };
    });
  }, [weekly.points, subjectTab]);

  const causeItems = diagnosis
    ? [
        {
          label: 'แนวคิด / คำนวณพลาด',
          count: diagnosis.causes.conceptOrCalculation,
          barColor: 'bg-[#0F4C81]',
        },
        {
          label: 'ทำช้า / เวลาไม่พอ',
          count: diagnosis.causes.timePressure,
          barColor: 'bg-amber-500',
        },
        {
          label: 'รีบตอบ / อ่านไม่ครบ',
          count: diagnosis.causes.rapidCareless,
          barColor: 'bg-rose-500',
        },
        {
          label: 'ข้าม / ยังไม่เคยเรียน',
          count: diagnosis.causes.notLearnedOrSkipped,
          barColor: 'bg-slate-400',
        },
      ]
    : [];

  return (
    <section className="space-y-5">
      {/* 1. Weekly Progress Trend */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F4C81]">
              <Activity className="h-4 w-4" />
              <span>พัฒนาการรายสัปดาห์ (Weekly Progress Trend)</span>
            </div>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">
              กราฟแนวโน้มความแม่นยำและจังหวะเวลาต่อข้อ (ย้อนหลังสูงสุด 8 สัปดาห์)
            </h2>
          </div>

          {weekly.latestAccuracy !== null && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
              <span>
                สัปดาห์ล่าสุด{' '}
                <strong className="font-mono text-sm text-slate-900">
                  {weekly.latestAccuracy}%
                </strong>
                {weekly.accuracyDeltaVsPrev !== null && (
                  <span
                    className={`ml-1 font-mono font-semibold ${
                      weekly.accuracyDeltaVsPrev >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    ({weekly.accuracyDeltaVsPrev >= 0 ? '+' : ''}
                    {weekly.accuracyDeltaVsPrev}%)
                  </span>
                )}
              </span>
              <span className="text-slate-300">·</span>
              <span>
                เวลาเฉลี่ย{' '}
                <strong className="font-mono text-sm text-slate-900">
                  {weekly.latestAvgTimeSec}s
                </strong>
                /ข้อ
              </span>
            </div>
          )}
        </div>

        {/* Subject Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => setSubjectTab('all')}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
              subjectTab === 'all'
                ? 'bg-[#0F4C81] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            รวมทุกวิชา
          </button>
          {SUBJECTS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSubjectTab(s.key)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                subjectTab === s.key
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {s.nameTh}
            </button>
          ))}
        </div>

        {chartRows.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            ยังไม่มีประวัติการส่งตรวจข้อสอบ — เมื่อส่งข้อสอบอย่างน้อย 1 ชุด กราฟพัฒนาการรายสัปดาห์จะอัปเดตอัตโนมัติ
          </div>
        ) : (
          <>
            <ChartBox className="h-56 w-full">
              <LineChart data={chartRows} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="สัปดาห์" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} unit="%" />
                <Tooltip
                  formatter={(v: unknown, name: unknown) => [
                    name === 'ความแม่นยำ' ? `${v ?? '-'}%` : `${v ?? '-'} วินาที`,
                    String(name ?? ''),
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="ความแม่นยำ"
                  stroke="#0F4C81"
                  strokeWidth={2.5}
                  connectNulls
                  dot={{ r: 4, fill: '#0F4C81' }}
                />
              </LineChart>
            </ChartBox>

            {(weekly.risingSubjects.length > 0 || weekly.decliningSubjects.length > 0) && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-xs">
                {weekly.risingSubjects.length > 0 && (
                  <div className="inline-flex items-center gap-1.5 text-emerald-700">
                    <TrendingUp className="h-4 w-4 shrink-0" />
                    <span>
                      กำลังพัฒนาขึ้น:{' '}
                      {weekly.risingSubjects
                        .map((s) => `${s.nameTh} (+${s.delta}%)`)
                        .join(' · ')}
                    </span>
                  </div>
                )}
                {weekly.decliningSubjects.length > 0 && (
                  <div className="inline-flex items-center gap-1.5 text-rose-700">
                    <TrendingDown className="h-4 w-4 shrink-0" />
                    <span>
                      เริ่มลดลง ควรทบทวน:{' '}
                      {weekly.decliningSubjects
                        .map((s) => `${s.nameTh} (${s.delta}%)`)
                        .join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* 2. Post-Exam Root-Cause Diagnosis */}
      {diagnosis && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F4C81]">
                <AlertCircle className="h-4 w-4" />
                <span>วิเคราะห์สาเหตุความผิดพลาดหลังสอบ (Post-Exam Diagnosis)</span>
              </div>
              <h3 className="text-sm font-bold text-slate-900">{diagnosis.sessionTitle}</h3>
              <div className="text-xs text-slate-600 tabular-nums">
                ถูก {diagnosis.correctCount}/{diagnosis.totalQuestions} ข้อ ({diagnosis.accuracy}%) · พลาด/ข้าม{' '}
                {diagnosis.wrongOrMissedCount} ข้อ · เวลาเฉลี่ย {diagnosis.avgTimeSec}s/ข้อ
              </div>
            </div>

            {onStartRemedialDrill && diagnosis.remedialQuestionIds.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onStartRemedialDrill(
                    `ซ่อมเฉพาะข้อที่พลาด — ${diagnosis.sessionTitle}`,
                    diagnosis.remedialQuestionIds
                  )
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                ซ่อมข้อที่พลาดจากรอบนี้ ({diagnosis.remedialQuestionIds.length} ข้อ)
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Mistake Cause Breakdown */}
            <div className="space-y-3 lg:col-span-5">
              <div className="text-xs font-semibold text-slate-800">
                สาเหตุหลัก: <span className="text-[#0F4C81]">{diagnosis.primaryCauseTh}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {diagnosis.recommendationTh}
              </p>

              {diagnosis.wrongOrMissedCount > 0 && (
                <div className="space-y-2 pt-1">
                  {causeItems.map((item) => {
                    const pct = Math.round((item.count / diagnosis.wrongOrMissedCount) * 100);
                    return (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="text-slate-700">{item.label}</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {item.count} ข้อ ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${item.barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Per-Subject Score & Pace Table */}
            <div className="overflow-x-auto lg:col-span-7">
              {diagnosis.subjectBreakdowns.length > 0 ? (
                <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold">รายวิชา</th>
                      <th className="px-3 py-2 text-right font-semibold">คะแนน</th>
                      <th className="px-3 py-2 text-right font-semibold">ความแม่นยำ</th>
                      <th className="py-2 pl-3 text-right font-semibold">เวลาเฉลี่ย / เกณฑ์</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {diagnosis.subjectBreakdowns.map((row) => (
                      <tr key={row.subject}>
                        <td className="py-2 pr-3 font-semibold text-slate-900">{row.nameTh}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {row.correct}/{row.total}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${
                            row.accuracy >= 75
                              ? 'text-emerald-700'
                              : row.accuracy >= 55
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {row.accuracy}%
                        </td>
                        <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-600">
                          {row.avgTimeSec}s / {row.recommendedSec}s{' '}
                          <span
                            className={
                              row.paceStatus === 'slow'
                                ? 'text-amber-700 font-sans font-semibold'
                                : 'text-slate-400 font-sans'
                            }
                          >
                            {row.paceStatus === 'slow'
                              ? '(ช้า)'
                              : row.paceStatus === 'fast'
                                ? '(เร็ว)'
                                : '(พอดี)'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="py-6 text-center text-xs text-slate-500">
                  รอบสอบนี้ไม่มีข้อมูลแยกรายวิชา
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
