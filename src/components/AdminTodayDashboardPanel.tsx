import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck2, RefreshCw } from 'lucide-react';
import {
  adminFetchTodayDashboard,
  type AdminTodayDashboard,
  type TodayStudentRow,
} from '../lib/activityMonitorClient';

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

function StudentCard({ stu, hidden = false }: { stu: TodayStudentRow; hidden?: boolean }) {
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
        {hidden && (
          <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-semibold text-white">
            ซ่อน · ปิดเข้าใช้
          </span>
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

      <div className="mt-2 space-y-1 text-xs text-slate-700">
        <div className="font-semibold">
          พื้นฐานคิดสนุก ปลดล็อกถาวร {stu.foundationPermanentTotal}/{stu.foundationTodayMax} ด่าน
          {' · '}วันนี้ฝึก {stu.foundationTodayTotal}/{stu.foundationTodayMax} ด่าน
        </div>
        {stu.foundation.map((f) => (
          <div key={f.subject} className="flex items-center gap-2">
            <span className="w-20 shrink-0">{f.labelTh}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <span
                className={`block h-full rounded-full ${f.permanentUnits >= f.totalUnits ? 'bg-emerald-500' : 'bg-sky-500'}`}
                style={{ width: `${f.totalUnits ? (f.permanentUnits / f.totalUnits) * 100 : 0}%` }}
              />
            </span>
            <span className="shrink-0 tabular-nums">
              ปลดล็อกถาวร {f.permanentUnits}/{f.totalUnits} · วันนี้ฝึก {f.todayUnits}/{f.totalUnits}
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

export function AdminTodayDashboardPanel() {
  const [data, setData] = useState<AdminTodayDashboard | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const failuresRef = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetchTodayDashboard();
      setData(res);
      setError('');
      failuresRef.current = 0;
    } catch {
      failuresRef.current += 1;
      setError('โหลดข้อมูลวันนี้ไม่สำเร็จ จะลองใหม่อัตโนมัติ');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // Same 60s cadence as the Admin activity overview; back off on error.
    let timer: number | undefined;
    const tick = () => {
      const delay = failuresRef.current >= 3 ? 300_000 : 60_000;
      timer = window.setTimeout(() => {
        if (!document.hidden) void load();
        tick();
      }, delay);
    };
    tick();
    return () => window.clearTimeout(timer);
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
            <div className="text-[11px] text-slate-500">ฝึกพื้นฐานครบวันนี้</div>
          </div>
          <div className="rounded-xl bg-white p-2.5 shadow-xs">
            <div className="text-lg font-bold text-slate-900">{summary.onlineNow}</div>
            <div className="text-[11px] text-slate-500">ออนไลน์/แท็บพักตอนนี้</div>
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-2.5 lg:grid-cols-2">
        {data?.students.map((stu) => <StudentCard key={stu.uid} stu={stu} />)}
        {showHidden &&
          data?.hiddenStudents?.map((stu) => <StudentCard key={stu.uid} stu={stu} hidden />)}
        {data && data.students.length === 0 && (
          <p className="text-xs text-slate-500">ยังไม่มีบัญชีนักเรียน</p>
        )}
        {!data && !error && <p className="text-xs text-slate-500">กำลังโหลดข้อมูลวันนี้…</p>}
      </div>
    </section>
  );
}
