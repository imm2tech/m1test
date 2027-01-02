import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck2, ChartColumn, RefreshCw, X } from 'lucide-react';
import {
  adminAssignHomeworkFromAnalysis,
  adminFetchStudentAnalysis,
  adminFetchTodayDashboard,
  type AdminTodayDashboard,
  type StudentAnalysis,
  type TodayStudentRow,
} from '../lib/activityMonitorClient';
import {
  isBackgroundCoolingDown,
  isForegroundBusy,
  markBackgroundCooldown,
} from '../lib/backgroundTrafficPolicy';
import {
  PANEL_POLL_INTERVAL_MS,
  isRateLimitError,
  nextPanelPollDelayMs,
  shouldPollPanel,
} from '../lib/panelPolling';

function timeTh(iso: string | null): string {
  if (!iso) return '-';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '-';
  return new Date(t).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  });
}

function studyText(sec: number): string {
  if (sec <= 0) return '0 นาที';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} นาที`;
  return `${Math.floor(min / 60)} ชม. ${min % 60} นาที`;
}

const DAILY_BADGE: Record<TodayStudentRow['daily']['state'], { text: string; cls: string }> = {
  passed: { text: 'ผ่านแล้ว ✓', cls: 'bg-emerald-100 text-emerald-800' },
  in_progress: { text: 'กำลังทำ', cls: 'bg-sky-100 text-sky-800' },
  attempted: { text: 'ทำแล้ว ยังไม่ผ่าน', cls: 'bg-amber-100 text-amber-800' },
  not_started: { text: 'ยังไม่เริ่ม', cls: 'bg-slate-100 text-slate-600' },
};

const PRESENCE_BADGE: Record<TodayStudentRow['presence']['state'], { text: string; cls: string }> = {
  ONLINE: { text: 'ออนไลน์', cls: 'bg-emerald-500' },
  PAUSED: { text: 'แท็บพัก', cls: 'bg-amber-500' },
  OFFLINE: { text: 'ออฟไลน์', cls: 'bg-slate-300' },
};

function StudentCard({ stu, hidden = false, onAnalyze }: { stu: TodayStudentRow; hidden?: boolean; onAnalyze?: (stu: TodayStudentRow) => void }) {
  const daily = DAILY_BADGE[stu.daily.state];
  const presence = PRESENCE_BADGE[stu.presence.state];
  const curfewText = stu.curfew.exempt
    ? 'ยกเว้นเคอร์ฟิว'
    : stu.curfew.unlockedTonight
      ? 'ปลดล็อกคืนนี้'
      : stu.curfew.disabled
        ? 'ปิดเคอร์ฟิว'
        : `เคอร์ฟิว ${stu.curfew.startTime}–${stu.curfew.endTime}${stu.curfew.activeNow ? ' (กำลังปิด)' : ''}`;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${presence.cls}`} />
        <span className="text-sm font-bold text-slate-900">{stu.displayName}</span>
        <span className="font-mono text-[11px] text-slate-500">@{stu.username}</span>
        {stu.gradeLevel && (
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
            {stu.gradeLevel === 'P4' ? 'ป.4' : stu.gradeLevel === 'P5' ? 'ป.5' : 'ป.6'}
          </span>
        )}
        {hidden && (
          <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-semibold text-white">
            ซ่อน · ปิดเข้าใช้
          </span>
        )}
        {!hidden && onAnalyze && (
          <button
            type="button"
            onClick={() => onAnalyze(stu)}
            className="ml-auto inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <ChartColumn className="h-3.5 w-3.5" /> วิเคราะห์
          </button>
        )}
        <span className="text-[11px] text-slate-500">
          {presence.text}
          {stu.presence.state !== 'OFFLINE' && stu.presence.currentLabel
            ? ` · ${stu.presence.currentLabel}`
            : stu.presence.lastSeenAt
              ? ` · เห็นล่าสุด ${timeTh(stu.presence.lastSeenAt)} น.`
              : ''}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-semibold text-slate-700">Daily Pretest:</span>
        <span className={`rounded-full px-2 py-0.5 font-semibold ${daily.cls}`}>{daily.text}</span>
        {stu.daily.score !== null && (
          <span className="text-slate-600">
            {stu.daily.score}/{stu.daily.totalQuestions} ข้อ
            {stu.daily.passedAt ? ` · ผ่านตอน ${timeTh(stu.daily.passedAt)} น.` : ''}
            {stu.daily.attemptsToday > 1 ? ` · ทำ ${stu.daily.attemptsToday} ครั้ง` : ''}
          </span>
        )}
        {stu.daily.streak > 0 && (
          <span className="rounded-full bg-orange-100 px-2 py-0.5 font-semibold text-orange-800">
            Streak {stu.daily.streak} วัน
          </span>
        )}
      </div>

      {stu.p6Plan && (
        <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-xs text-slate-700">
          <div className="font-bold">แผนหลัก ป.6 วันนี้ {stu.p6Plan.completedSteps}/{stu.p6Plan.requiredSteps} ขั้น{stu.p6Plan.complete ? ' · ครบแล้ว' : ''} · วิชาเน้นสัปดาห์นี้ {stu.p6Plan.focusLabelTh}{stu.p6Plan.nearestExamLabelTh ? ` · ${stu.p6Plan.nearestExamLabelTh}` : ''}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">{stu.p6Plan.steps.map((step) => <span key={step.key} className={`rounded-full px-2 py-0.5 font-semibold ${step.done ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-slate-600'}`}>{step.done ? '✓' : '○'} {step.titleTh}{step.optional ? ' (ไม่บังคับ)' : ''}</span>)}</div>
          <div className="mt-1 text-[11px] text-slate-500">โบนัสแยกจากงานหลัก: วันนี้ {stu.p6Plan.bonusSetsToday} ชุด · {stu.p6Plan.bonusNoteTh}</div>
        </div>
      )}
      <div className="mt-2 space-y-1 text-xs text-slate-700">
        <div className="font-semibold">
          พื้นฐานคิดสนุก ปลดล็อกถาวร {stu.foundationPermanentTotal}/{stu.foundationTodayMax} ด่าน
          {' · '}วันนี้ฝึก {stu.foundationTodayTotal}/{stu.foundationTodayTarget} ด่าน{stu.foundationTargetLabelTh}
        </div>
        <div className="text-[11px] font-normal text-slate-500">
          {stu.foundationTargetNoteTh}
          {stu.activity.setsCompletedToday > 0 && stu.foundationTodayTotal === 0
            ? ` วันนี้ทำชุดอื่นเสร็จแล้ว ${stu.activity.setsCompletedToday} ชุด ชุดเหล่านั้นไม่นับเป็นด่านพื้นฐาน`
            : ''}
        </div>
        {stu.foundation.map((f) => (
          <div key={f.subject} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <span className="sm:w-20 sm:shrink-0">{f.labelTh}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <span
                className={`block h-full rounded-full ${f.permanentUnits >= f.totalUnits ? 'bg-emerald-500' : 'bg-sky-500'}`}
                style={{ width: `${f.totalUnits ? (f.permanentUnits / f.totalUnits) * 100 : 0}%` }}
              />
            </span>
            <span className="break-words tabular-nums sm:shrink-0">
              ปลดล็อกถาวร {f.permanentUnits}/{f.totalUnits} · วันนี้ฝึก {f.todayUnits}/{f.todayTargetUnits}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
        <span>ชุดที่ทำเสร็จวันนี้ {stu.activity.setsCompletedToday} ชุด</span>
        {stu.activity.setsInProgress > 0 && <span>กำลังทำค้าง {stu.activity.setsInProgress} ชุด</span>}
        {stu.activity.latestScore !== null && (
          <span>
            คะแนนชุดล่าสุด {stu.activity.latestScore}/{stu.activity.latestTotal}
            {stu.activity.latestTitle ? ` · ${stu.activity.latestTitle}` : ''}
            {stu.activity.latestMode ? ` · โหมด ${stu.activity.latestMode}` : ''}
            {stu.activity.latestAt ? ` · ${timeTh(stu.activity.latestAt)} น.` : ''}
          </span>
        )}
        <span>เวลาเรียนวันนี้ {studyText(stu.activity.studySecToday)}</span>
        <span>{curfewText}</span>
        {stu.presence.lastActivityTitle && (
          <span>
            กิจกรรมล่าสุด: {stu.presence.lastActivityTitle} ({timeTh(stu.presence.lastActivityAt)} น.)
          </span>
        )}
      </div>

      {stu.activity.cancelledToday.some((c) => c.kind === 'integrity') && (
        <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800">
          ชุดถูกยกเลิกกันทุจริตวันนี้{' '}
          {stu.activity.cancelledToday.filter((c) => c.kind === 'integrity').length} ชุด:{' '}
          {stu.activity.cancelledToday
            .filter((c) => c.kind === 'integrity')
            .map((c) => `${c.title} — ${c.reasonTh} (${timeTh(c.at)} น.)`)
            .join(' · ')}
        </div>
      )}
      {stu.activity.cancelledToday.some((c) => c.kind !== 'integrity') && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
          ปิดชุดค้างวันนี้{' '}
          {stu.activity.cancelledToday.filter((c) => c.kind !== 'integrity').length} ชุด
          (ไม่ใช่กันทุจริต):{' '}
          {stu.activity.cancelledToday
            .filter((c) => c.kind !== 'integrity')
            .map((c) => `${c.title} — ${c.reasonTh} (${timeTh(c.at)} น.)`)
            .join(' · ')}
        </div>
      )}
    </div>
  );
}


function AnalysisSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function StudentAnalysisPanel({ stu, onClose }: { stu: TodayStudentRow; onClose: () => void }) {
  const [analysis, setAnalysis] = useState<StudentAnalysis | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [assigning, setAssigning] = useState<number | null>(null);
  const [pendingAssignIdx, setPendingAssignIdx] = useState<number | null>(null);
  const [assigned, setAssigned] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setAnalysis(await adminFetchStudentAnalysis(stu.uid));
    } catch {
      setError('วิเคราะห์รายคนไม่สำเร็จ ลองกดโหลดใหม่อีกครั้ง');
    } finally {
      setLoading(false);
    }
  }, [stu.uid]);

  useEffect(() => { void load(); }, [load]);

  const assign = async (idx: number) => {
    if (!analysis) return;
    const suggestion = analysis.homeworkSuggestions[idx];
    setPendingAssignIdx(null);
    setAssigning(idx);
    try {
      await adminAssignHomeworkFromAnalysis(stu.uid, suggestion);
      setAssigned((prev) => ({ ...prev, [idx]: 'มอบการบ้านแล้ว ✓' }));
    } catch {
      setAssigned((prev) => ({ ...prev, [idx]: 'มอบไม่สำเร็จ ลองอีกครั้ง' }));
    } finally {
      setAssigning(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl">
        <div className="flex flex-wrap items-center gap-2">
          <ChartColumn className="h-5 w-5 text-indigo-600" />
          <h2 className="text-base font-bold text-slate-900">
            วิเคราะห์รายคน · {stu.displayName} @{stu.username}
            {analysis ? ` · ${analysis.student.gradeLabelTh}` : ''}
          </h2>
          <button type="button" onClick={onClose} className="ml-auto inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            <X className="h-3.5 w-3.5" /> ปิด
          </button>
        </div>

        {loading && <p className="mt-4 text-sm text-slate-500">กำลังวิเคราะห์จากข้อมูลจริง…</p>}
        {error && (
          <div className="mt-4 text-sm text-red-700">
            {error}{' '}
            <button type="button" onClick={() => void load()} className="font-bold underline">โหลดใหม่</button>
          </div>
        )}

        {analysis && (
          <>
            <div className="mt-3 rounded-xl bg-indigo-50 p-3">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-2xl font-black text-indigo-800">
                  {analysis.readiness.score === null ? '—' : `${analysis.readiness.score}/100`}
                </span>
                <span className="font-bold text-slate-900">{analysis.readiness.levelTh}</span>
                <span className="text-xs text-slate-600">{analysis.readiness.evidenceTh}</span>
              </div>
              <ul className="mt-1 list-disc pl-5 text-xs text-slate-700">
                {analysis.readiness.reasonsTh.map((r) => <li key={r}>{r}</li>)}
              </ul>
              <p className="mt-1 text-[11px] font-semibold text-amber-800">{analysis.readiness.disclaimerTh}</p>
            </div>

            <AnalysisSection title="ข้อมูลจริง">
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                {[
                  [`ชุดเสร็จ ${analysis.facts.completedSets} ชุด`, `${analysis.facts.countedAttempts} ข้อที่ตรวจนับได้`],
                  [`ความแม่นรวม ${analysis.facts.overallAccuracyPct ?? '—'}%`, `30 วันล่าสุด ${analysis.facts.recent30dAccuracyPct ?? '—'}% (${analysis.facts.recent30dAttempts} ข้อ)`],
                  [`เวลาเฉลี่ย ${analysis.facts.avgTimePerQuestionSec ?? '—'} วิ/ข้อ`, `ใช้คำใบ้รวม ${analysis.facts.hintsUsedTotal} ครั้ง`],
                  [`ผ่าน Daily ${analysis.facts.dailyPassDays14d}/14 วัน`, `Streak ${analysis.facts.dailyStreak} วัน`],
                  [`พื้นฐานถาวร ${analysis.facts.foundationPermanent}`, `วันนี้ฝึกเทียบเป้าแนะนำ ${analysis.facts.foundationToday}`],
                  [`การบ้านค้าง ${analysis.facts.homeworkPending} ชิ้น`, `เกินกำหนด ${analysis.facts.homeworkOverdue} · ส่งแล้ว ${analysis.facts.homeworkSubmitted}`],
                  [`ข้อผิดค้างในสมุด ${analysis.facts.wrongBookOpen} ข้อ`, `ครบกำหนดทบทวน ${analysis.facts.wrongBookDue} ข้อ`],
                  [`ชุดค้าง ${analysis.facts.inProgressSets} ชุด`, `ยกเลิก 30 วัน ${analysis.facts.cancelledSets30d} ชุด`],
                ].map(([a, b]) => (
                  <div key={a} className="rounded-lg bg-slate-50 p-2">
                    <div className="font-bold text-slate-900">{a}</div>
                    <div className="text-slate-600">{b}</div>
                  </div>
                ))}
              </div>
            </AnalysisSection>

            <AnalysisSection title="รายวิชา">
              <div className="space-y-1.5">
                {analysis.subjects.map((s) => (
                  <div key={s.subject} className="flex flex-col gap-1 text-xs sm:flex-row sm:items-center sm:gap-2">
                    <span className="font-semibold text-slate-800 sm:w-28 sm:shrink-0">{s.labelTh}</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <span className={`block h-full rounded-full ${(s.accuracyPct ?? 0) >= 70 ? 'bg-emerald-500' : (s.accuracyPct ?? 0) >= 50 ? 'bg-amber-500' : 'bg-red-400'}`} style={{ width: `${s.accuracyPct ?? 0}%` }} />
                    </span>
                    <span className="break-words tabular-nums text-slate-600 sm:w-44 sm:shrink-0">
                      {s.attempted ? `${s.correct}/${s.attempted} ข้อ · ${s.accuracyPct}%` : 'ยังไม่มีข้อมูล'}
                      {s.evidence === 'thin' ? ' · หลักฐานน้อย' : ''}
                    </span>
                  </div>
                ))}
              </div>
            </AnalysisSection>

            <AnalysisSection title="ควรเพิ่มเสริมเรียงลำดับ">
              {analysis.focusTopics.length === 0 && (
                <p className="text-xs text-slate-600">ยังไม่มีหัวข้ออ่อนที่มีหลักฐานพอ (ต้องทำหัวข้อเดียวกันอย่างน้อย 3 ข้อ)</p>
              )}
              <ol className="space-y-2">
                {analysis.focusTopics.map((t, idx) => (
                  <li key={`${t.subject}-${t.topic}`} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                    <div className="font-bold text-slate-900">{idx + 1}. {t.subjectLabelTh} · {t.topic}</div>
                    <div className="text-slate-600">{t.reasonTh}</div>
                    <div className="text-slate-700">{t.practiceTh}</div>
                    <div className="font-semibold text-indigo-700">วันละ {t.questionsPerDay} ข้อ · ประมาณ {t.minutesPerDay} นาที</div>
                  </li>
                ))}
              </ol>
            </AnalysisSection>

            <AnalysisSection title="แผนรายวัน">
              <ul className="list-disc pl-5 text-xs text-slate-700">
                {analysis.dailyPlanTh.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </AnalysisSection>

            {analysis.venues.length > 0 && (
              <AnalysisSection title="แนวสนามสอบ ป.6">
                <div className="space-y-2">
                  {analysis.venues.map((v) => (
                    <div key={v.venue} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                      <span className="font-bold text-slate-900">{v.venue}</span>{' '}
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-800">{v.fit}</span>
                      <div className="mt-1 text-slate-700">{v.reasonTh}</div>
                      <div className="text-slate-500">{v.keyDatesTh}</div>
                    </div>
                  ))}
                </div>
              </AnalysisSection>
            )}

            <AnalysisSection title="แผนรายสัปดาห์">
              <ul className="list-disc pl-5 text-xs text-slate-700">
                {analysis.weeklyPlanTh.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </AnalysisSection>

            <AnalysisSection title="คำแนะนำแอดมิน / ผู้ปกครอง">
              <ul className="list-disc pl-5 text-xs text-slate-700">
                {analysis.adminAdviceTh.map((r) => <li key={r}>{r}</li>)}
              </ul>
              {analysis.homeworkSuggestions.length > 0 && (
                <div className="mt-2 space-y-2">
                  {analysis.homeworkSuggestions.map((h, idx) => (
                    <div key={h.title} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                      <span className="font-semibold text-slate-800">{h.title} · {h.targetQuestions} ข้อ · ผ่าน {h.targetMinAccuracyPct}% · ส่งใน {h.dueInDays} วัน</span>
                      <button
                        type="button"
                        disabled={assigning === idx || Boolean(assigned[idx]?.includes('แล้ว'))}
                        onClick={() => setPendingAssignIdx(idx)}
                        className="ml-auto min-h-[32px] rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {assigning === idx ? 'กำลังมอบ…' : 'มอบการบ้านนี้'}
                      </button>
                      {assigned[idx] && <span className="w-full font-semibold text-emerald-700">{assigned[idx]}</span>}
                    </div>
                  ))}
                  <p className="text-[11px] text-slate-500">ระบบจะไม่สร้างการบ้านเอง ต้องกดปุ่มและยืนยันก่อนทุกครั้ง</p>
                </div>
              )}
            </AnalysisSection>

            <AnalysisSection title="สิ่งที่ยังไม่รู้ / หลักฐานไม่พอ">
              <ul className="list-disc pl-5 text-xs text-slate-600">
                {analysis.unknownsTh.map((r) => <li key={r}>{r}</li>)}
              </ul>
              <p className="mt-2 text-[11px] text-slate-500">{analysis.methodTh}</p>
            </AnalysisSection>
            {pendingAssignIdx !== null && analysis.homeworkSuggestions[pendingAssignIdx] && (
              <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-3 sm:items-center" role="alertdialog" aria-modal="true" aria-label="ยืนยันมอบการบ้าน">
                <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl">
                  <h3 className="text-sm font-bold text-slate-900">ยืนยันมอบการบ้าน</h3>
                  <p className="mt-2 break-words text-xs leading-relaxed text-slate-700">
                    มอบการบ้าน &quot;{analysis.homeworkSuggestions[pendingAssignIdx].title}&quot; ให้ {analysis.student.displayName} จำนวน {analysis.homeworkSuggestions[pendingAssignIdx].targetQuestions} ข้อ กำหนดส่งใน {analysis.homeworkSuggestions[pendingAssignIdx].dueInDays} วัน ใช่ไหม
                  </p>
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setPendingAssignIdx(null)} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">ยกเลิก</button>
                    <button type="button" onClick={() => void assign(pendingAssignIdx)} className="min-h-[38px] rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700">ยืนยันมอบการบ้าน</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function AdminTodayDashboardPanel() {
  const [data, setData] = useState<AdminTodayDashboard | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [analysisStudent, setAnalysisStudent] = useState<TodayStudentRow | null>(null);
  const failuresRef = useRef(0);
  const loadInFlightRef = useRef(false);

  const load = useCallback(async () => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    setLoading(true);
    try {
      const res = await adminFetchTodayDashboard();
      setData(res);
      setError('');
      failuresRef.current = 0;
    } catch (err) {
      failuresRef.current += 1;
      if (isRateLimitError(err)) markBackgroundCooldown(null);
      setError('โหลดข้อมูลวันนี้ไม่สำเร็จ จะลองใหม่อัตโนมัติ');
    } finally {
      loadInFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // Same 60s cadence as the Admin activity overview, backing off
    // 60s -> 120s -> 240s -> 300s cap on consecutive failures.
    // Automatic cycles pause while the tab is hidden, foreground
    // work is busy, or a 429 cooldown is active; returning to the
    // tab refreshes immediately. Manual refresh bypasses this gate.
    let cancelled = false;
    let timer = 0;
    const gate = () =>
      shouldPollPanel({
        visible: document.visibilityState === 'visible',
        foregroundBusy: isForegroundBusy(),
        coolingDown: isBackgroundCoolingDown(),
        panelBusy: false,
        inFlight: loadInFlightRef.current,
      });
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (gate()) void load();
        schedule();
      }, nextPanelPollDelayMs(PANEL_POLL_INTERVAL_MS.todayDashboard, failuresRef.current));
    };
    const onVisible = () => {
      if (cancelled || document.visibilityState !== 'visible' || !gate()) return;
      window.clearTimeout(timer);
      void load();
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const summary = data?.summary;
  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarCheck2 className="h-5 w-5 text-emerald-600" />
        <h2 className="text-base font-bold text-slate-900">
          วันนี้ใครทำอะไรแล้วบ้าง{data ? ` (${data.dateKey})` : ''}
        </h2>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => setShowHidden(e.target.checked)}
            className="h-4 w-4 accent-slate-700"
          />
          แสดงบัญชีที่ซ่อน ({data?.hiddenStudents?.length ?? data?.hiddenCount ?? 0})
        </label>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          รีเฟรช
        </button>
        <span className="text-[11px] text-slate-500">
          {data?.generatedAt
            ? `อัปเดตล่าสุด ${timeTh(data.generatedAt)} น. · อัตโนมัติทุก 60 วิ (พักเมื่อซ่อนแท็บ)`
            : 'อัตโนมัติทุก 60 วิ (พักเมื่อซ่อนแท็บ)'}
        </span>
      </div>

      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}

      {summary && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
          <div className="rounded-xl bg-white p-2.5 shadow-xs">
            <div className="text-lg font-bold text-slate-900">{summary.studentsTotal}</div>
            <div className="text-[11px] text-slate-500">นักเรียนทั้งหมด</div>
          </div>
          <div className="rounded-xl bg-white p-2.5 shadow-xs">
            <div className="text-lg font-bold text-emerald-700">
              {summary.dailyPassed}/{summary.studentsTotal}
            </div>
            <div className="text-[11px] text-slate-500">ผ่าน Daily วันนี้</div>
          </div>
          <div className="rounded-xl bg-white p-2.5 shadow-xs">
            <div className="text-lg font-bold text-emerald-700">
              {summary.foundationCompletePermanent}
            </div>
            <div className="text-[11px] text-slate-500">พื้นฐานครบถาวร</div>
          </div>
          <div className="rounded-xl bg-white p-2.5 shadow-xs">
            <div className="text-lg font-bold text-sky-700">{summary.foundationCompleteToday}</div>
            <div className="text-[11px] text-slate-500">ฝึกครบเป้าแนะนำวันนี้</div>
          </div>
          <div className="rounded-xl bg-white p-2.5 shadow-xs">
            <div className="text-lg font-bold text-slate-900">{summary.onlineNow}</div>
            <div className="text-[11px] text-slate-500">ออนไลน์/แท็บพักตอนนี้</div>
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-2.5 lg:grid-cols-2">
        {data?.students.map((stu) => <StudentCard key={stu.uid} stu={stu} onAnalyze={setAnalysisStudent} />)}
        {showHidden &&
          data?.hiddenStudents?.map((stu) => <StudentCard key={stu.uid} stu={stu} hidden />)}
        {data && data.students.length === 0 && (
          <p className="text-xs text-slate-500">ยังไม่มีบัญชีนักเรียน</p>
        )}
        {!data && !error && <p className="text-xs text-slate-500">กำลังโหลดข้อมูลวันนี้…</p>}
      </div>
      {analysisStudent && (
        <StudentAnalysisPanel stu={analysisStudent} onClose={() => setAnalysisStudent(null)} />
      )}
    </section>
  );
}
