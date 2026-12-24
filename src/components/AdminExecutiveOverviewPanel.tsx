import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Coins,
  Download,
  Gift,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  AdminCohortStudentRow,
  AdminCommandOverviewResponse,
  adminDownloadCohortCsv,
  adminFetchCommandOverview,
  adminGrantCoins,
  adminRevokeUserSession,
} from '../lib/adminCommandClient';
import { formatDateTimeTh } from '../lib/storageEngine';

interface AdminExecutiveOverviewPanelProps {
  onJumpToTab: (
    tab: 'live_control' | 'monitor' | 'governance' | 'users' | 'academic_qc' | 'security'
  ) => void;
  onInspectStudentById: (userId: string) => void;
}

type StudentFilterMode = 'all' | 'at_risk' | 'math_pending' | 'math_passed';

function shortenUserAgent(ua: string): string {
  if (!ua || ua === '-') return 'ไม่ระบุอุปกรณ์';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return 'Android';
  if (/Mac OS X/i.test(ua)) return 'macOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return ua.slice(0, 32);
}

export const AdminExecutiveOverviewPanel: React.FC<AdminExecutiveOverviewPanelProps> = ({
  onJumpToTab,
  onInspectStudentById,
}) => {
  const [data, setData] = useState<AdminCommandOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Student table filters
  const [search, setSearch] = useState('');
  const [studentFilter, setStudentFilter] = useState<StudentFilterMode>('all');

  // Grant Coins modal state
  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [rewardTargetMode, setRewardTargetMode] = useState<
    'single' | 'all_students' | 'math_foundation_passed'
  >('single');
  const [rewardTargetUid, setRewardTargetUid] = useState('');
  const [rewardCoins, setRewardCoins] = useState('50');
  const [rewardReason, setRewardReason] = useState('ตั้งใจฝึกคณิตศาสตร์และพัฒนาคะแนนได้ดีมาก');
  const [rewardSubmitting, setRewardSubmitting] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetchCommandOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลภาพรวมได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredStudents = useMemo(() => {
    if (!data) return [];
    const kw = search.trim().toLowerCase();
    return data.students.filter((s) => {
      if (studentFilter === 'at_risk' && s.riskFlags.length === 0) return false;
      if (studentFilter === 'math_pending' && s.mathFoundationCompleted) return false;
      if (studentFilter === 'math_passed' && !s.mathFoundationCompleted) return false;
      if (!kw) return true;
      return (
        s.displayName.toLowerCase().includes(kw) ||
        s.username.toLowerCase().includes(kw) ||
        s.email.toLowerCase().includes(kw)
      );
    });
  }, [data, search, studentFilter]);

  const openSingleRewardModal = (student: AdminCohortStudentRow) => {
    setRewardTargetMode('single');
    setRewardTargetUid(student.id);
    setRewardCoins('50');
    setRewardReason(`รางวัลความตั้งใจเรียนสำหรับ ${student.displayName}`);
    setRewardModalOpen(true);
  };

  const openCohortRewardModal = () => {
    setRewardTargetMode('math_foundation_passed');
    setRewardTargetUid(data?.students[0]?.id ?? '');
    setRewardCoins('50');
    setRewardReason('โบนัสพิเศษสำหรับนักเรียนที่ผ่านคณิตสนุกปูพื้นฐานครบแล้ว');
    setRewardModalOpen(true);
  };

  const handleSubmitReward = async (e: React.FormEvent) => {
    e.preventDefault();
    const numCoins = Math.round(Number(rewardCoins));
    if (!Number.isFinite(numCoins) || numCoins < 1 || numCoins > 2000) {
      setError('จำนวนเหรียญต้องอยู่ระหว่าง 1 ถึง 2,000 เหรียญ');
      return;
    }
    setRewardSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await adminGrantCoins({
        targetMode: rewardTargetMode,
        targetUserId: rewardTargetMode === 'single' ? rewardTargetUid : undefined,
        coins: numCoins,
        reason: rewardReason.trim(),
      });
      setStatusMsg(
        `มอบเหรียญรางวัล +${res.coinsEach.toLocaleString('th-TH')} เหรียญ ให้ผู้รับ ${res.recipientsCount} คน (รวม ${res.totalCoinsGranted.toLocaleString('th-TH')} เหรียญ) สำเร็จแล้ว`
      );
      setRewardModalOpen(false);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'มอบเหรียญรางวัลไม่สำเร็จ');
    } finally {
      setRewardSubmitting(false);
    }
  };

  const handleRevokeSession = async (params: {
    sessionId?: string;
    targetUserId?: string;
    label: string;
  }) => {
    const key = params.sessionId || params.targetUserId || 'revoke';
    setBusyAction(key);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await adminRevokeUserSession({
        sessionId: params.sessionId,
        targetUserId: params.targetUserId,
      });
      setStatusMsg(`ตัดเซสชัน ${params.label} เรียบร้อยแล้ว (${res.revokedCount} เซสชัน)`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตัดเซสชันไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    setError(null);
    try {
      await adminDownloadCohortCsv();
      setStatusMsg('ส่งออกรายงานผลรวมนักเรียน (CSV) เรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งออกรายงาน CSV ไม่สำเร็จ');
    } finally {
      setExportingCsv(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-slate-100"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
      </div>
    );
  }

  const kpis = data?.kpis;
  const atRiskCount = data?.students.filter((s) => s.riskFlags.length > 0).length ?? 0;

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            ภาพรวมห้องเรียน & ศูนย์สั่งการผู้ดูแลระบบ
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            วิเคราะห์คะแนนรวม 5 วิชา คัดกรองนักเรียนที่ต้องดูแลเร่งด่วน มอบเหรียญรางวัล ส่งออกรายงาน CSV และจัดการเซสชันที่ออนไลน์อยู่
            {data?.generatedAt ? ` · อัปเดต ${formatDateTimeTh(data.generatedAt)} น.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCohortRewardModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap shrink-0"
          >
            <Gift className="h-4 w-4" />
            มอบเหรียญรางวัล
          </button>
          <button
            type="button"
            disabled={exportingCsv}
            onClick={() => void handleExportCsv()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4 text-[#0F4C81]" />
            {exportingCsv ? 'กำลังสร้างไฟล์...' : 'ส่งออกรายงาน CSV'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {statusMsg}
        </div>
      )}

      {/* 6-KPI Executive Strip (Flat single-elevation, tabular-nums) */}
      {kpis && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">นักเรียนทั้งหมด</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {kpis.totalStudents}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              ผู้ปกครอง {kpis.totalParents} · ทั้งหมด {kpis.totalUsers}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">ใช้งานใน 24 ชม.</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {kpis.activeLast24h}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              ออนไลน์ตอนนี้ {kpis.onlineNow} · เซสชัน {kpis.activeSessionsCount}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">ผ่านคณิตพื้นฐาน</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#0F4C81] tabular-nums">
              {kpis.mathFoundationPassedCount}/{kpis.mathFoundationTotalStudents}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {kpis.mathFoundationMandatory ? 'กำลังบังคับทุกคน' : 'โหมดเปิดอิสระ'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">คะแนนสอบเฉลี่ยรวม</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {kpis.avgExamAccuracyPct !== null ? `${kpis.avgExamAccuracyPct}%` : '—'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              สอบเสร็จแล้ว {kpis.totalCompletedExams.toLocaleString('th-TH')} ครั้ง
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">คลังข้อสอบพร้อมใช้</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {kpis.questionBankApproved.toLocaleString('th-TH')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              รอตรวจสอบ {kpis.questionBankPending} ข้อ
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">รายการต้องจัดการ</div>
            <div
              className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                kpis.pendingApprovalsCount > 0 || atRiskCount > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {kpis.pendingApprovalsCount + kpis.lockedAccountsCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              รออนุมัติ {kpis.pendingApprovalsCount} · ล็อก {kpis.lockedAccountsCount}
            </div>
          </div>
        </div>
      )}

      {/* 5-Subject Cohort Mastery Breakdown */}
      {data && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ภาพรวมความแม่นยำ 5 วิชาหลัก (รวมนักเรียนทุกคน)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                เปรียบเทียบคะแนนเฉลี่ยและจุดอ่อนของทั้งห้องเพื่อวางแผนติวเสริมได้ตรงจุด
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToTab('live_control')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F4C81]" />
                ตั้งค่าคณิตพื้นฐาน / เป้าหมายเกม
              </button>
              <button
                type="button"
                onClick={() => onJumpToTab('academic_qc')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                ตรวจคลังข้อสอบ ({kpis?.questionBankPending ?? 0})
              </button>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">รายวิชา</th>
                  <th className="py-2.5 px-3 font-semibold text-right">จำนวนข้อที่ทำ</th>
                  <th className="py-2.5 px-3 font-semibold w-56">ความแม่นยำเฉลี่ย</th>
                  <th className="py-2.5 px-3 font-semibold text-right">นักเรียนต่ำกว่า 60%</th>
                  <th className="py-2.5 pl-3 font-semibold">หัวข้อที่ควรเน้นเพิ่มเติม</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.subjectSummary.map((row) => {
                  const pct = row.avgAccuracyPct;
                  const barColor =
                    pct === null
                      ? 'bg-slate-200'
                      : pct >= 75
                        ? 'bg-emerald-600'
                        : pct >= 60
                          ? 'bg-amber-500'
                          : 'bg-red-600';
                  const statusLabel =
                    pct === null
                      ? 'ยังไม่มีข้อมูล'
                      : pct >= 75
                        ? 'ดีมาก'
                        : pct >= 60
                          ? 'พอใช้'
                          : 'ต้องเร่งเสริม';
                  return (
                    <tr key={row.subjectKey} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 font-semibold text-slate-900">{row.labelTh}</td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums">
                        {row.totalAttempts.toLocaleString('th-TH')}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all ${barColor}`}
                              style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }}
                            />
                          </div>
                          <span className="w-24 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                            {pct !== null ? `${pct}%` : '—'} ·{' '}
                            <span
                              className={
                                pct !== null && pct < 60
                                  ? 'text-red-700'
                                  : pct !== null && pct >= 75
                                    ? 'text-emerald-700'
                                    : 'text-slate-500'
                              }
                            >
                              {statusLabel}
                            </span>
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            row.studentsBelow60 > 0
                              ? 'font-semibold text-red-700'
                              : 'text-slate-500'
                          }
                        >
                          {row.studentsBelow60} คน
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-slate-600">
                        {row.weakestTopic ?? 'ยังไม่พบหัวข้ออ่อนชัดเจน'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Student Readiness & At-Risk Triage Table */}
      {data && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ติดตามความพร้อมนักเรียนรายบุคคล ({data.students.length} คน · ต้องดูแลเร่งด่วน{' '}
                {atRiskCount} คน)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                เรียงลำดับนักเรียนที่ควรช่วยเหลือก่อน พร้อมปุ่มดูผลสอบ มอบเหรียญ ควบคุมสด และตัดเซสชันได้ทันที
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ค้นหานักเรียน..."
                  className="min-h-[36px] w-52 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { key: 'all', label: 'ทั้งหมด' },
                    { key: 'at_risk', label: `ต้องดูแล (${atRiskCount})` },
                    { key: 'math_pending', label: 'ยังไม่ผ่านคณิต' },
                    { key: 'math_passed', label: 'ผ่านคณิตแล้ว' },
                  ] as const
                ).map((tabItem) => (
                  <button
                    key={tabItem.key}
                    type="button"
                    onClick={() => setStudentFilter(tabItem.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      studentFilter === tabItem.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tabItem.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
              ไม่พบนักเรียนตามเงื่อนไขที่เลือก
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2.5 font-semibold">นักเรียน</th>
                    <th className="px-3 py-2.5 font-semibold">คณิตพื้นฐาน</th>
                    <th className="px-3 py-2.5 font-semibold text-right">สอบ / เฉลี่ย / คณิต</th>
                    <th className="px-3 py-2.5 font-semibold text-right">เหรียญ / เกม</th>
                    <th className="px-3 py-2.5 font-semibold">ประเด็นที่ต้องดูแล</th>
                    <th className="px-3 py-2.5 font-semibold text-right">จัดการทันที</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((stu) => (
                    <tr key={stu.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-900">
                          {stu.displayName}
                          {stu.isLocked && (
                            <span className="ml-2 font-mono text-[11px] font-semibold text-red-700">
                              [ถูกล็อก]
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          @{stu.username} · ผู้ปกครอง {stu.linkedParentCount} คน ·{' '}
                          {stu.lastSeenAt
                            ? `ล่าสุด ${formatDateTimeTh(stu.lastSeenAt)}`
                            : 'ยังไม่เคยเข้าสู่ระบบ'}
                        </div>
                      </td>

                      <td className="px-3 py-3 font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            stu.mathFoundationCompleted ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {stu.mathFoundationPassedUnits}/8 ด่าน{' '}
                          {stu.mathFoundationCompleted
                            ? stu.mathFoundationBypassed
                              ? '(อนุญาตพิเศษ)'
                              : '(ผ่านครบ)'
                            : '(กำลังเรียน)'}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        <div>
                          {stu.examCount} ครั้ง ·{' '}
                          <span className="font-semibold text-slate-900">
                            {stu.avgAccuracyPct !== null ? `${stu.avgAccuracyPct}%` : '—'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          คณิต:{' '}
                          <span
                            className={
                              stu.mathAccuracyPct !== null && stu.mathAccuracyPct < 60
                                ? 'font-semibold text-red-700'
                                : 'text-slate-700'
                            }
                          >
                            {stu.mathAccuracyPct !== null ? `${stu.mathAccuracyPct}%` : '—'}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        <div className="font-semibold text-slate-900">
                          {stu.coins.toLocaleString('th-TH')} เหรียญ
                        </div>
                        <div className="text-[11px] text-slate-500">
                          เล่น {stu.gameRunsCount} รอบ · Lv.{stu.level}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        {stu.riskFlags.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            ปกติ / พร้อมสอบ
                          </span>
                        ) : (
                          <div className="text-[11px] leading-relaxed">
                            {stu.riskFlags.map((flag, idx) => (
                              <span key={flag.code}>
                                {idx > 0 && <span className="mx-1.5 text-slate-300">·</span>}
                                <span
                                  className={
                                    flag.severity === 'high'
                                      ? 'font-semibold text-red-700'
                                      : 'font-medium text-amber-800'
                                  }
                                >
                                  {flag.labelTh}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectStudentById(stu.id)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-medium text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap"
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                            ผลสอบ
                          </button>
                          <button
                            type="button"
                            onClick={() => openSingleRewardModal(stu)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                          >
                            <Coins className="h-3.5 w-3.5" />
                            ให้เหรียญ
                          </button>
                          <button
                            type="button"
                            onClick={() => onJumpToTab('live_control')}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            ควบคุมสด
                          </button>
                          {stu.activeSessionCount > 0 && (
                            <button
                              type="button"
                              disabled={busyAction === stu.id}
                              onClick={() =>
                                void handleRevokeSession({
                                  targetUserId: stu.id,
                                  label: `@${stu.username}`,
                                })
                              }
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              บังคับออก ({stu.activeSessionCount})
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Active Sessions Inspector */}
      {data && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="h-4 w-4 text-[#0F4C81]" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  เซสชันที่กำลังเข้าสู่ระบบ ({data.activeSessions.length} เซสชัน)
                </h3>
                <p className="text-xs text-slate-500">
                  ตรวจสอบอุปกรณ์ที่ล็อกอินค้างไว้และสั่งบังคับออกจากระบบได้ทันทีโดยไม่ต้องระงับบัญชี
                </p>
              </div>
            </div>
          </div>

          {data.activeSessions.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
              ไม่มีเซสชันคุกกี้ที่ใช้งานอยู่ในขณะนี้
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2.5 font-semibold">ผู้ใช้</th>
                    <th className="px-3 py-2.5 font-semibold">อุปกรณ์ / IP</th>
                    <th className="px-3 py-2.5 font-semibold">ใช้งานล่าสุด</th>
                    <th className="px-3 py-2.5 font-semibold">หมดอายุ</th>
                    <th className="px-3 py-2.5 font-semibold text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.activeSessions.map((sess) => (
                    <tr key={sess.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {sess.displayName}{' '}
                          {sess.isCurrentSession && (
                            <span className="font-normal text-emerald-700">(เซสชันนี้)</span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          @{sess.username} · {sess.role}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <div>{shortenUserAgent(sess.userAgent)}</div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {sess.ipAddress}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTimeTh(sess.lastSeenAt)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTimeTh(sess.expiresAt)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {sess.isCurrentSession ? (
                          <span className="text-[11px] text-slate-400">กำลังใช้งานอยู่</span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction === sess.id}
                            onClick={() =>
                              void handleRevokeSession({
                                sessionId: sess.id,
                                label: `@${sess.username}`,
                              })
                            }
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            ตัดเซสชัน
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Grant Coins Modal */}
      {rewardModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  มอบเหรียญรางวัลกระตุ้นการเรียน
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  บันทึกเข้ากระเป๋าเหรียญและประวัติรับเหรียญของนักเรียนอัตโนมัติ พร้อมบันทึก Audit Log
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRewardModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="ปิดหน้าต่าง"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitReward} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">กลุ่มผู้รับรางวัล</label>
                <select
                  value={rewardTargetMode}
                  onChange={(e) =>
                    setRewardTargetMode(
                      e.target.value as 'single' | 'all_students' | 'math_foundation_passed'
                    )
                  }
                  className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                >
                  <option value="single">นักเรียนรายบุคคล</option>
                  <option value="math_foundation_passed">
                    นักเรียนที่ผ่านคณิตพื้นฐานครบแล้ว ({kpis?.mathFoundationPassedCount ?? 0} คน)
                  </option>
                  <option value="all_students">
                    นักเรียนที่ใช้งานอยู่ทั้งหมด ({kpis?.totalStudents ?? 0} คน)
                  </option>
                </select>
              </div>

              {rewardTargetMode === 'single' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">เลือกนักเรียน</label>
                  <select
                    value={rewardTargetUid}
                    onChange={(e) => setRewardTargetUid(e.target.value)}
                    required
                    className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                  >
                    <option value="">-- กรุณาเลือกนักเรียน --</option>
                    {data?.students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.displayName} (@{s.username}) · ปัจจุบัน {s.coins.toLocaleString('th-TH')} เหรียญ
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  จำนวนเหรียญต่อคน (1 – 2,000)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  {[25, 50, 100, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRewardCoins(String(preset))}
                      className={`min-h-[34px] rounded-lg border px-3 py-1 font-mono text-xs font-semibold tabular-nums ${
                        rewardCoins === String(preset)
                          ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      +{preset}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    required
                    value={rewardCoins}
                    onChange={(e) => setRewardCoins(e.target.value)}
                    className="min-h-[34px] w-24 rounded-lg border border-slate-200 px-2.5 py-1 font-mono text-xs font-semibold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  เหตุผล / ข้อความให้กำลังใจ (แสดงในประวัติเหรียญของเด็ก)
                </label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={rewardReason}
                  onChange={(e) => setRewardReason(e.target.value)}
                  placeholder="เช่น ผ่านคณิตพื้นฐานครบ 8 ด่านด้วยความตั้งใจ"
                  className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRewardModalOpen(false)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={rewardSubmitting}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <Gift className="h-4 w-4" />
                  {rewardSubmitting ? 'กำลังบันทึก...' : 'ยืนยันมอบเหรียญ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
