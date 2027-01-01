import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  BarChart3,
  BellRing,
  CheckCircle2,
  Coins,
  Download,
  Gamepad2,
  Gift,
  KeyRound,
  Lock,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Unlock,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AdminCohortStudentRow,
  AdminCommandOverviewResponse,
  adminBatchApprovePendingUsers,
  adminDownloadCohortCsv,
  adminFetchCommandOverview,
  adminGrantCoins,
  adminRevokeUserSession,
} from '../lib/adminCommandClient';
import {
  adminSendUserPasswordReset,
  adminSetUserAdminHidden,
  adminSetUserGrade,
  adminSetUserStatus,
  adminUpdateUserDisplayName,
} from '../lib/authClient';
import { adminUpdateUserControl } from '../lib/userControlClient';
import { adminMathFoundationAction } from '../lib/mathFunLabClient';
import { adminEnglishFoundationAction } from '../lib/englishFunLabClient';
import { adminScienceFoundationAction } from '../lib/scienceFunLabClient';
import type { UserLockScope } from '../lib/userControlTypes';
import type { AuthUser } from '../types/auth';
import { formatDateTimeTh } from '../lib/storageEngine';
import { parseSessionDevice } from '../lib/sessionDevice';

interface AdminExecutiveOverviewPanelProps {
  managedUsers?: AuthUser[];
  onUsersChanged?: () => void | Promise<void>;
  onOpenCreateStudent?: () => void;
  onJumpToTab: (
    tab:
      | 'live_control'
      | 'monitor'
      | 'governance'
      | 'users'
      | 'academic_qc'
      | 'security'
      | 'assignments'
  ) => void;
  onInspectStudentById: (userId: string) => void;
}

type StudentFilterMode =
  | 'all'
  | 'pending'
  | 'online'
  | 'at_risk'
  | 'foundation_pending'
  | 'foundation_passed';
type GradeFilterMode = 'ALL' | 'P4' | 'P5' | 'P6';

function gradeLabelTh(grade: 'P4' | 'P5' | 'P6'): string {
  if (grade === 'P4') return 'ป.4';
  if (grade === 'P5') return 'ป.5';
  return 'ป.6';
}

function accountStatusLabelTh(status: string): string {
  if (status === 'PENDING_APPROVAL') return 'รออนุมัติ';
  if (status === 'SUSPENDED') return 'ระงับบัญชี';
  return 'ใช้งานปกติ';
}

export const AdminExecutiveOverviewPanel: React.FC<AdminExecutiveOverviewPanelProps> = ({
  managedUsers,
  onUsersChanged,
  onOpenCreateStudent,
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
  const [gradeFilter, setGradeFilter] = useState<GradeFilterMode>('ALL');
  const [showHidden, setShowHidden] = useState(false);

  // Grant Coins modal state
  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [rewardTargetMode, setRewardTargetMode] = useState<
    'single' | 'all_students' | 'math_foundation_passed'
  >('single');
  const [rewardTargetUid, setRewardTargetUid] = useState('');
  const [rewardCoins, setRewardCoins] = useState('50');
  const [rewardReason, setRewardReason] = useState('ตั้งใจฝึกคณิตศาสตร์และพัฒนาคะแนนได้ดีมาก');
  const [rewardSubmitting, setRewardSubmitting] = useState(false);

  // All-in-One Student Management Modal state
  const [managingStudentId, setManagingStudentId] = useState<string | null>(null);
  const [editNameDraft, setEditNameDraft] = useState('');
  const [editGradeDraft, setEditGradeDraft] = useState<'P4' | 'P5' | 'P6'>('P6');
  const [lockReasonDraft, setLockReasonDraft] = useState('');
  const [newPasswordDraft, setNewPasswordDraft] = useState('');
  const [quickAlertText, setQuickAlertText] = useState('');
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetchCommandOverview(managedUsers);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลภาพรวมได้');
    } finally {
      setLoading(false);
    }
  }, [managedUsers]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const managingStudent = useMemo(
    () => (managingStudentId ? data?.students.find((s) => s.id === managingStudentId) ?? null : null),
    [data, managingStudentId]
  );

  const openManageStudentModal = (student: AdminCohortStudentRow) => {
    setManagingStudentId(student.id);
    setEditNameDraft(student.displayName);
    setEditGradeDraft(student.gradeLevel);
    setLockReasonDraft(student.lockReason || '');
    setNewPasswordDraft('');
    setQuickAlertText('');
    setModalNotice(null);
    setModalError(null);
  };

  const pendingStudentCount = useMemo(
    () => data?.students.filter((s) => s.status === 'PENDING_APPROVAL').length ?? 0,
    [data]
  );
  const onlineStudentCount = useMemo(
    () => data?.students.filter((s) => s.isOnline).length ?? 0,
    [data]
  );
  const atRiskCount = useMemo(
    () => data?.students.filter((s) => s.riskFlags.length > 0).length ?? 0,
    [data]
  );

  const filteredStudents = useMemo(() => {
    if (!data) return [];
    const kw = search.trim().toLowerCase();
    const source = showHidden ? [...data.students, ...(data.hiddenStudents ?? [])] : data.students;
    return source.filter((s) => {
      if (gradeFilter !== 'ALL' && s.gradeLevel !== gradeFilter) return false;
      if (studentFilter === 'pending' && s.status !== 'PENDING_APPROVAL') return false;
      if (studentFilter === 'online' && !s.isOnline) return false;
      if (studentFilter === 'at_risk' && s.riskFlags.length === 0) return false;
      if (studentFilter === 'foundation_pending' && s.allFoundationsPassed) return false;
      if (studentFilter === 'foundation_passed' && !s.allFoundationsPassed) return false;
      if (!kw) return true;
      return (
        s.displayName.toLowerCase().includes(kw) ||
        s.username.toLowerCase().includes(kw) ||
        s.email.toLowerCase().includes(kw)
      );
    });
  }, [data, search, studentFilter, gradeFilter, showHidden]);

  const openSingleRewardModal = (student: AdminCohortStudentRow) => {
    setRewardTargetMode('single');
    setRewardTargetUid(student.id);
    setRewardCoins('50');
    setRewardReason(`รางวัลความตั้งใจเรียนสำหรับ ${student.displayName}`);
    setRewardModalOpen(true);
  };

  const openCohortRewardModal = () => {
    setRewardTargetMode('all_students');
    setRewardTargetUid(data?.students[0]?.id ?? '');
    setRewardCoins('50');
    setRewardReason('โบนัสกำลังใจสำหรับนักเรียนทุกคนที่ตั้งใจฝึกซ้อม');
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
      const selectedSingle = data?.students.find((s) => s.id === rewardTargetUid);
      const recipients =
        rewardTargetMode === 'single'
          ? selectedSingle
            ? [{ id: selectedSingle.id, displayName: selectedSingle.displayName }]
            : undefined
          : rewardTargetMode === 'all_students'
            ? (data?.students ?? [])
                .filter((s) => s.status === 'ACTIVE')
                .map((s) => ({ id: s.id, displayName: s.displayName }))
            : (data?.students ?? [])
                .filter((s) => s.status === 'ACTIVE' && s.mathFoundationCompleted)
                .map((s) => ({ id: s.id, displayName: s.displayName }));

      const res = await adminGrantCoins({
        targetMode: rewardTargetMode,
        targetUserId: rewardTargetMode === 'single' ? rewardTargetUid : undefined,
        targetDisplayName: selectedSingle?.displayName,
        recipients,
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

  const handleToggleAdminHidden = async (stu: AdminCohortStudentRow) => {
    const nextHidden = !stu.adminHidden;
    setBusyAction(`hidden_${stu.id}`);
    setError(null);
    setStatusMsg(null);
    try {
      await adminSetUserAdminHidden(stu.id, nextHidden);
      setStatusMsg(
        nextHidden
          ? `ซ่อนบัญชี @${stu.username} จากแผงนักเรียนและปิดการเข้าใช้แล้ว ข้อมูลเดิมอยู่ครบ`
          : `แสดงบัญชี @${stu.username} ในแผงนักเรียนและเปิดเข้าใช้ตามเดิมแล้ว`
      );
      await Promise.all([loadOverview(), Promise.resolve(onUsersChanged?.())]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เปลี่ยนซ่อน/แสดงบัญชีไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickApproveUser = async (uid: string, displayName: string) => {
    setBusyAction(`approve_${uid}`);
    setError(null);
    setStatusMsg(null);
    try {
      await adminSetUserStatus(uid, 'ACTIVE');
      setStatusMsg(`อนุมัติบัญชี ${displayName} เข้าใช้งานเรียบร้อยแล้ว`);
      await Promise.all([loadOverview(), Promise.resolve(onUsersChanged?.())]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'อนุมัติบัญชีไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveAllPending = async () => {
    const ids = (data?.pendingUsers ?? []).map((u) => u.id);
    setBusyAction('approve_all_pending');
    setError(null);
    setStatusMsg(null);
    try {
      const res = await adminBatchApprovePendingUsers(ids.length > 0 ? ids : undefined);
      setStatusMsg(`อนุมัติบัญชีที่รออนุมัติทั้งหมด ${res.approvedCount} บัญชีเรียบร้อยแล้ว`);
      await Promise.all([loadOverview(), Promise.resolve(onUsersChanged?.())]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'อนุมัติบัญชีทั้งหมดไม่สำเร็จ');
    } finally {
      setBusyAction(null);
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
      await adminDownloadCohortCsv(data);
      setStatusMsg('ส่งออกรายงานผลรวมนักเรียน (CSV) เรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งออกรายงาน CSV ไม่สำเร็จ');
    } finally {
      setExportingCsv(false);
    }
  };

  /* ==================== ALL-IN-ONE STUDENT MODAL ACTIONS ==================== */

  const handleSaveStudentProfileAndGrade = async () => {
    if (!managingStudent) return;
    setModalBusy('save_profile');
    setModalError(null);
    setModalNotice(null);
    try {
      const trimmedName = editNameDraft.trim();
      const tasks: Promise<unknown>[] = [];
      if (trimmedName && trimmedName !== managingStudent.displayName) {
        tasks.push(adminUpdateUserDisplayName(managingStudent.id, trimmedName));
      }
      if (editGradeDraft !== managingStudent.gradeLevel) {
        tasks.push(adminSetUserGrade(managingStudent.id, editGradeDraft));
      }
      if (tasks.length === 0) {
        setModalNotice('ข้อมูลชื่อและระดับชั้นเป็นค่าล่าสุดอยู่แล้ว');
        return;
      }
      await Promise.all(tasks);
      setModalNotice(
        `บันทึกข้อมูลนักเรียน "${trimmedName || managingStudent.displayName}" (${gradeLabelTh(editGradeDraft)}) เรียบร้อยแล้ว`
      );
      await Promise.all([loadOverview(), Promise.resolve(onUsersChanged?.())]);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'บันทึกข้อมูลนักเรียนไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalChangeAccountStatus = async (nextStatus: 'ACTIVE' | 'SUSPENDED') => {
    if (!managingStudent) return;
    setModalBusy(`status_${nextStatus}`);
    setModalError(null);
    setModalNotice(null);
    try {
      await adminSetUserStatus(managingStudent.id, nextStatus);
      setModalNotice(
        nextStatus === 'ACTIVE'
          ? `เปิดใช้งาน / อนุมัติบัญชี ${managingStudent.displayName} เรียบร้อยแล้ว`
          : `ระงับการใช้งานบัญชี ${managingStudent.displayName} เรียบร้อยแล้ว`
      );
      await Promise.all([loadOverview(), Promise.resolve(onUsersChanged?.())]);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'เปลี่ยนสถานะบัญชีไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalSetPassword = async () => {
    if (!managingStudent) return;
    const pw = newPasswordDraft.trim();
    if (pw.length < 6) {
      setModalError('รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร');
      return;
    }
    setModalBusy('reset_pw');
    setModalError(null);
    setModalNotice(null);
    try {
      await adminSendUserPasswordReset(managingStudent.id, pw);
      setNewPasswordDraft('');
      setModalNotice(`ตั้งรหัสผ่านใหม่ให้ ${managingStudent.displayName} แล้ว แจ้งรหัสใหม่ให้เด็กใช้ล็อกอินด้วยชื่อผู้ใช้ได้เลย`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'ตั้งรหัสผ่านใหม่ไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalSetLockScope = async (scope: UserLockScope) => {
    if (!managingStudent) return;
    setModalBusy(`lock_${scope}`);
    setModalError(null);
    setModalNotice(null);
    try {
      const reason =
        scope === 'NONE'
          ? ''
          : lockReasonDraft.trim() ||
            (scope === 'GAME_ONLY'
              ? 'ผู้ดูแลระบบล็อกลานเกมชั่วคราว กรุณากลับไปทำข้อสอบก่อนครับ'
              : 'ผู้ดูแลระบบล็อกบัญชีชั่วคราว กรุณาติดต่อผู้ดูแลระบบครับ');
      await adminUpdateUserControl(managingStudent.id, {
        lockScope: scope,
        lockReason: reason,
        gameArenaEnabled: scope === 'NONE',
      });
      setModalNotice(
        scope === 'NONE'
          ? `ปลดล็อกบัญชี ${managingStudent.displayName} เรียบร้อยแล้ว`
          : scope === 'GAME_ONLY'
            ? `ล็อกเฉพาะลานเกมของ ${managingStudent.displayName} ทันทีแล้ว`
            : `ล็อกทั้งแอปของ ${managingStudent.displayName} ทันทีแล้ว`
      );
      await loadOverview();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'ปรับสถานะการล็อกไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalForceCloseGame = async () => {
    if (!managingStudent) return;
    setModalBusy('force_close_game');
    setModalError(null);
    setModalNotice(null);
    try {
      await adminUpdateUserControl(managingStudent.id, {
        triggerForceCloseGame: true,
        forceCloseReason: 'ผู้ดูแลระบบสั่งปิดเกมของคุณทันที กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบครับ',
      });
      setModalNotice(`ส่งคำสั่งปิดเกมที่กำลังเล่นอยู่ของ ${managingStudent.displayName} ทันทีแล้ว`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'สั่งปิดเกมไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalSendQuickAlert = async () => {
    if (!managingStudent || !quickAlertText.trim()) return;
    setModalBusy('send_alert');
    setModalError(null);
    setModalNotice(null);
    try {
      await adminUpdateUserControl(managingStudent.id, {
        sendAlert: {
          title: 'ข้อความด่วนจากผู้ดูแลระบบ',
          body: quickAlertText.trim(),
          severity: 'warning',
        },
      });
      setQuickAlertText('');
      setModalNotice(`ส่งข้อความเตือนขึ้นหน้าจอของ ${managingStudent.displayName} ทันทีแล้ว`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'ส่งข้อความเตือนไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalFoundationAction = async (
    subject: 'math' | 'english' | 'science',
    action: 'bypass' | 'unbypass' | 'reset'
  ) => {
    if (!managingStudent) return;
    setModalBusy(`found_${subject}_${action}`);
    setModalError(null);
    setModalNotice(null);
    try {
      if (subject === 'math') {
        await adminMathFoundationAction(managingStudent.id, action);
      } else if (subject === 'english') {
        await adminEnglishFoundationAction(managingStudent.id, action);
      } else {
        await adminScienceFoundationAction(managingStudent.id, action);
      }
      const subjTh =
        subject === 'math' ? 'คณิตสนุกปูพื้นฐาน' : subject === 'english' ? 'อังกฤษสนุกปูพื้นฐาน' : 'วิทย์สนุกปูพื้นฐาน';
      const actTh =
        action === 'bypass'
          ? 'อนุญาตข้าม (ปลดล็อก)'
          : action === 'unbypass'
            ? 'ยกเลิกการข้าม'
            : 'รีเซ็ตเริ่มเรียนใหม่';
      setModalNotice(`${actTh} วิชา${subjTh} ให้ ${managingStudent.displayName} เรียบร้อยแล้ว`);
      await loadOverview();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'อัปเดตสถานะด่านปูพื้นฐานไม่สำเร็จ');
    } finally {
      setModalBusy(null);
    }
  };

  const handleModalQuickGrantCoins = async (coins: number) => {
    if (!managingStudent) return;
    setModalBusy(`coins_${coins}`);
    setModalError(null);
    setModalNotice(null);
    try {
      await adminGrantCoins({
        targetMode: 'single',
        targetUserId: managingStudent.id,
        targetDisplayName: managingStudent.displayName,
        recipients: [{ id: managingStudent.id, displayName: managingStudent.displayName }],
        coins,
        reason: `รางวัลพิเศษจากผู้ดูแลระบบ (+${coins} เหรียญ)`,
      });
      setModalNotice(`มอบรางวัล +${coins} เหรียญ ให้ ${managingStudent.displayName} เรียบร้อยแล้ว`);
      await loadOverview();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'มอบเหรียญรางวัลไม่สำเร็จ');
    } finally {
      setModalBusy(null);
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
  const pendingUsers = data?.pendingUsers ?? [];

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            ศูนย์บริหารจัดการนักเรียนเบ็ดเสร็จ & ภาพรวมห้องเรียน
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            อนุมัติบัญชี เปลี่ยนระดับชั้น ปลดล็อกด่านปูพื้นฐาน 3 วิชา ล็อกเกม ส่งเตือนสด มอบเหรียญ และวิเคราะห์ผลสอบ 5 วิชาครบในหน้าเดียว
            {data?.generatedAt ? ` · อัปเดต ${formatDateTimeTh(data.generatedAt)} น.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenCreateStudent && (
            <button
              type="button"
              onClick={onOpenCreateStudent}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-4 w-4" />
              เพิ่มนักเรียนใหม่
            </button>
          )}
          <button
            type="button"
            onClick={openCohortRewardModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Gift className="h-4 w-4 text-amber-600" />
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

      {/* Pending Approvals Fast-Track Strip */}
      {pendingUsers.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-amber-950">
                มีบัญชีสมัครใหม่รออนุมัติ {pendingUsers.length} บัญชี
              </div>
              <p className="mt-0.5 text-[11px] text-amber-900/90">
                กดอนุมัติได้ทันทีจากหน้านี้เพื่อให้นักเรียนหรือผู้ปกครองเข้าสู่ระบบได้ทันที
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction === 'approve_all_pending'}
              onClick={() => void handleApproveAllPending()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {busyAction === 'approve_all_pending'
                ? 'กำลังอนุมัติ...'
                : `อนุมัติทั้งหมด (${pendingUsers.length} บัญชี)`}
            </button>
          </div>
          <div className="mt-3 divide-y divide-amber-200/70 rounded-lg border border-amber-200 bg-white">
            {pendingUsers.map((pu) => (
              <div
                key={pu.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">{pu.displayName}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="font-mono text-[11px] text-slate-600">@{pu.username}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="text-[11px] text-slate-600">{pu.email}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="text-[11px] font-medium text-amber-800">
                    {pu.role === 'PARENT' ? 'ผู้ปกครอง' : `นักเรียน (${gradeLabelTh((pu.gradeLevel as 'P4' | 'P5' | 'P6') || 'P6')})`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busyAction === `approve_${pu.id}`}
                  onClick={() => void handleQuickApproveUser(pu.id, pu.displayName)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {busyAction === `approve_${pu.id}` ? 'กำลังอนุมัติ...' : 'อนุมัติทันที'}
                </button>
              </div>
            ))}
          </div>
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

      {/* ALL-IN-ONE STUDENT MANAGEMENT ROSTER (Prominent right below KPIs) */}
      {data && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ระบบบริหารจัดการนักเรียนเบ็ดเสร็จ ({data.students.length} คน · ออนไลน์{' '}
                {onlineStudentCount} · ต้องดูแล {atRiskCount})
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                จัดการรายบุคคลครบทุกมิติ: อนุมัติ · เปลี่ยนระดับชั้น ป.4–ป.6 · ปลดล็อกด่านปูพื้นฐาน 3 วิชา · ล็อกเกม/บัญชี · ส่งเตือนสด · ดูผลสอบ · มอบเหรียญ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ค้นหาชื่อ / @username..."
                  className="min-h-[36px] w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={showHidden}
                  onChange={(e) => setShowHidden(e.target.checked)}
                  className="h-4 w-4 accent-slate-700"
                />
                แสดงที่ซ่อน ({data.hiddenStudents?.length ?? 0})
              </label>
              <select
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value as GradeFilterMode)}
                aria-label="กรองระดับชั้น"
                className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-[#0F4C81]"
              >
                <option value="ALL">ทุกระดับชั้น</option>
                <option value="P4">ระดับชั้น ป.4</option>
                <option value="P5">ระดับชั้น ป.5</option>
                <option value="P6">ระดับชั้น ป.6</option>
              </select>
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { key: 'all', label: `ทั้งหมด (${data.students.length})` },
                    ...(pendingStudentCount > 0
                      ? [{ key: 'pending' as const, label: `รออนุมัติ (${pendingStudentCount})` }]
                      : []),
                    { key: 'online', label: `ออนไลน์ (${onlineStudentCount})` },
                    { key: 'at_risk', label: `ต้องดูแล (${atRiskCount})` },
                    { key: 'foundation_pending', label: 'ยังไม่ผ่านปูพื้นฐาน' },
                    { key: 'foundation_passed', label: 'ผ่านครบ 3 วิชา' },
                  ] as Array<{ key: StudentFilterMode; label: string }>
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
              {data.students.length === 0
                ? 'ยังไม่มีบัญชีนักเรียนในระบบ — กดปุ่ม "เพิ่มนักเรียนใหม่" ด้านบนเพื่อสร้างบัญชีนักเรียนคนแรกได้เลยครับ'
                : 'ไม่พบนักเรียนตามเงื่อนไขการค้นหาหรือตัวกรองที่เลือก'}
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2.5 font-semibold">นักเรียน / ชั้น / สถานะ</th>
                    <th className="px-3 py-2.5 font-semibold">ปูพื้นฐาน 3 วิชา</th>
                    <th className="px-3 py-2.5 font-semibold text-right">สอบ / เฉลี่ย / คณิต</th>
                    <th className="px-3 py-2.5 font-semibold text-right">เหรียญ / เกม</th>
                    <th className="px-3 py-2.5 font-semibold">ประเด็นที่ต้องดูแล</th>
                    <th className="px-3 py-2.5 font-semibold text-right">บริหารจัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((stu) => (
                    <tr key={stu.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-semibold text-slate-900">{stu.displayName}</span>
                          {stu.adminHidden && (
                            <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                              ซ่อน · ปิดเข้าใช้
                            </span>
                          )}
                          <span className="font-mono text-[11px] font-semibold text-[#0F4C81]">
                            {gradeLabelTh(stu.gradeLevel)}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`text-[11px] font-semibold ${
                              stu.status === 'PENDING_APPROVAL'
                                ? 'text-amber-700'
                                : stu.isLocked
                                  ? 'text-red-700'
                                  : stu.isOnline
                                    ? 'text-emerald-700'
                                    : 'text-slate-500'
                            }`}
                          >
                            {stu.status === 'PENDING_APPROVAL'
                              ? 'รออนุมัติ'
                              : stu.isLocked
                                ? stu.lockScope === 'GAME_ONLY'
                                  ? 'ล็อกเกม'
                                  : 'ล็อก/ระงับ'
                                : stu.isOnline
                                  ? `ออนไลน์${stu.currentLabel ? ` (${stu.currentLabel})` : ''}`
                                  : accountStatusLabelTh(stu.status)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          @{stu.username} · ผู้ปกครอง {stu.linkedParentCount} คน ·{' '}
                          {stu.lastSeenAt
                            ? `ล่าสุด ${formatDateTimeTh(stu.lastSeenAt)}`
                            : 'ยังไม่เคยเข้าสู่ระบบ'}
                        </div>
                      </td>

                      <td className="px-3 py-3 font-mono text-[11px] tabular-nums">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={
                              stu.mathFoundationCompleted
                                ? 'font-semibold text-emerald-700'
                                : 'text-amber-700'
                            }
                          >
                            คณิต {stu.mathFoundationPassedUnits}/8
                            {stu.mathFoundationBypassed ? '*' : ''}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={
                              stu.englishFoundationCompleted
                                ? 'font-semibold text-emerald-700'
                                : 'text-slate-600'
                            }
                          >
                            อังกฤษ {stu.englishFoundationPassedUnits}/8
                            {stu.englishFoundationBypassed ? '*' : ''}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={
                              stu.scienceFoundationCompleted
                                ? 'font-semibold text-emerald-700'
                                : 'text-slate-600'
                            }
                          >
                            วิทย์ {stu.scienceFoundationPassedUnits}/8
                            {stu.scienceFoundationBypassed ? '*' : ''}
                          </span>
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
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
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
                          {stu.status === 'PENDING_APPROVAL' && (
                            <button
                              type="button"
                              disabled={busyAction === `approve_${stu.id}`}
                              onClick={() => void handleQuickApproveUser(stu.id, stu.displayName)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              อนุมัติ
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyAction === `hidden_${stu.id}`}
                            onClick={() => void handleToggleAdminHidden(stu)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            {stu.adminHidden ? 'แสดงบัญชี' : 'ซ่อนบัญชี'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openManageStudentModal(stu)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#0F4C81] px-2.5 py-1 font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            บริหารครบวงจร
                          </button>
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToTab('assignments')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                สั่งการบ้านรายวัน
              </button>
              <button
                type="button"
                onClick={() => onJumpToTab('live_control')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F4C81]" />
                ควบคุมสด & รีเฟรชหน้าจอ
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

      {/* Active Sessions Inspector */}
      {data && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="h-4 w-4 text-[#0F4C81]" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  เซสชันที่กำลังเข้าสู่ระบบ ({data.activeSessions.length} เซสชัน · ออนไลน์สด{' '}
                  {kpis?.onlineNow ?? 0} คน)
                </h3>
                <p className="text-xs text-slate-500">
                  ตรวจสอบอุปกรณ์ที่ล็อกอินค้างไว้และสั่งบังคับออกจากระบบได้ทันที หรือกดดูหน้าจอสดในแท็บติดตามผู้ใช้งาน
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onJumpToTab('monitor')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              ดูภาพหน้าจอสดทั้งหมด
            </button>
          </div>

          {data.activeSessions.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
              ไม่มีเซสชันที่กำลังเข้าสู่ระบบในขณะนี้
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
                      <td className="px-3 py-2.5 text-slate-600" title={sess.userAgent || undefined}>
                        <div className="font-semibold text-slate-800">
                          {parseSessionDevice(sess.userAgent).label}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {parseSessionDevice(sess.userAgent).deviceType}
                          {parseSessionDevice(sess.userAgent).os
                            ? ` · ${parseSessionDevice(sess.userAgent).os}`
                            : ''}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          IP สาธารณะ: {sess.ipAddress && sess.ipAddress !== '-' ? sess.ipAddress : 'รอการเรียก API ครั้งถัดไป'}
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
                            ตัดเซสชันนี้
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyAction === sess.userId}
                          onClick={() =>
                            void handleRevokeSession({
                              targetUserId: sess.userId,
                              label: `ทุกอุปกรณ์ของ @${sess.username}`,
                            })
                          }
                          className="ml-1.5 inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          ออกทุกอุปกรณ์
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== ALL-IN-ONE STUDENT MANAGEMENT MODAL ==================== */}
      {managingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  บริหารจัดการนักเรียนเบ็ดเสร็จ: {managingStudent.displayName}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  @{managingStudent.username} · {managingStudent.email} · ระดับชั้น{' '}
                  {gradeLabelTh(managingStudent.gradeLevel)} · สถานะ{' '}
                  {accountStatusLabelTh(managingStudent.status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManagingStudentId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="ปิดหน้าต่าง"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-6">
              {modalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  {modalError}
                </div>
              )}
              {modalNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                  {modalNotice}
                </div>
              )}

              {/* Quick Summary Row */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">สอบเสร็จ / เฉลี่ย</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {managingStudent.examCount} ครั้ง ·{' '}
                    {managingStudent.avgAccuracyPct !== null
                      ? `${managingStudent.avgAccuracyPct}%`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">เหรียญ / เกม</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {managingStudent.coins.toLocaleString('th-TH')} · {managingStudent.gameRunsCount}{' '}
                    รอบ
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">สถานะสด</div>
                  <div
                    className={`mt-1 text-sm font-bold ${
                      managingStudent.isOnline ? 'text-emerald-700' : 'text-slate-600'
                    }`}
                  >
                    {managingStudent.isOnline ? 'ออนไลน์ตอนนี้' : 'ออฟไลน์'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">ผู้ปกครองเชื่อม</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {managingStudent.linkedParentCount} คน
                  </div>
                </div>
              </div>

              {/* Section 1: Account Profile, Grade & Approval */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="text-xs font-bold text-slate-900">
                  1. โปรไฟล์ ระดับชั้น และสถานะบัญชี
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <label className="block text-[11px] font-medium text-slate-600">
                      ชื่อแสดงผลนักเรียน
                    </label>
                    <input
                      type="text"
                      value={editNameDraft}
                      onChange={(e) => setEditNameDraft(e.target.value)}
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-600">
                      ระดับชั้น
                    </label>
                    <select
                      value={editGradeDraft}
                      onChange={(e) =>
                        setEditGradeDraft(e.target.value as 'P4' | 'P5' | 'P6')
                      }
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-[#0F4C81]"
                    >
                      <option value="P4">ป.4</option>
                      <option value="P5">ป.5</option>
                      <option value="P6">ป.6</option>
                    </select>
                  </div>
                  <div className="flex items-end sm:col-span-3">
                    <button
                      type="button"
                      disabled={modalBusy === 'save_profile'}
                      onClick={() => void handleSaveStudentProfileAndGrade()}
                      className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {modalBusy === 'save_profile' ? 'กำลังบันทึก...' : 'บันทึก'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {managingStudent.status !== 'ACTIVE' ? (
                    <button
                      type="button"
                      disabled={modalBusy === 'status_ACTIVE'}
                      onClick={() => void handleModalChangeAccountStatus('ACTIVE')}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {managingStudent.status === 'PENDING_APPROVAL'
                        ? 'อนุมัติบัญชีทันที'
                        : 'เปิดใช้งานบัญชี'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={modalBusy === 'status_SUSPENDED'}
                      onClick={() => void handleModalChangeAccountStatus('SUSPENDED')}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      ระงับบัญชี
                    </button>
                  )}

                  <span className="inline-flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newPasswordDraft}
                      onChange={(e) => setNewPasswordDraft(e.target.value)}
                      placeholder="รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)"
                      className="min-h-[34px] w-44 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                    />
                    <button
                      type="button"
                      disabled={modalBusy === 'reset_pw'}
                      onClick={() => void handleModalSetPassword()}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {modalBusy === 'reset_pw' ? 'กำลังตั้งรหัส...' : 'ตั้งรหัสผ่านใหม่'}
                    </button>
                  </span>

                  <button
                    type="button"
                    disabled={modalBusy === 'coins_50'}
                    onClick={() => void handleModalQuickGrantCoins(50)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Coins className="h-3.5 w-3.5" />
                    มอบด่วน +50 เหรียญ
                  </button>
                </div>
              </div>

              {/* Section 2: 3-Subject Foundation Lab Controls */}
              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <div className="text-xs font-bold text-slate-900">
                  2. ด่านปูพื้นฐาน 3 วิชา (อนุญาตข้าม / รีเซ็ต)
                </div>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {(
                    [
                      {
                        key: 'math' as const,
                        label: 'คณิตสนุกปูพื้นฐาน',
                        units: managingStudent.mathFoundationPassedUnits,
                        completed: managingStudent.mathFoundationCompleted,
                        bypassed: managingStudent.mathFoundationBypassed,
                      },
                      {
                        key: 'english' as const,
                        label: 'อังกฤษสนุกปูพื้นฐาน',
                        units: managingStudent.englishFoundationPassedUnits,
                        completed: managingStudent.englishFoundationCompleted,
                        bypassed: managingStudent.englishFoundationBypassed,
                      },
                      {
                        key: 'science' as const,
                        label: 'วิทย์สนุกปูพื้นฐาน',
                        units: managingStudent.scienceFoundationPassedUnits,
                        completed: managingStudent.scienceFoundationCompleted,
                        bypassed: managingStudent.scienceFoundationBypassed,
                      },
                    ]
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="font-medium text-slate-800">
                        {item.label}{' '}
                        <span className="ml-1.5 font-mono text-[11px] tabular-nums text-slate-500">
                          {item.units}/8 ด่าน ·{' '}
                          <span
                            className={
                              item.completed ? 'font-semibold text-emerald-700' : 'text-amber-700'
                            }
                          >
                            {item.bypassed
                              ? 'อนุญาตข้ามแล้ว'
                              : item.completed
                                ? 'ผ่านครบแล้ว'
                                : 'กำลังเรียน'}
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {item.bypassed ? (
                          <button
                            type="button"
                            disabled={modalBusy === `found_${item.key}_unbypass`}
                            onClick={() => void handleModalFoundationAction(item.key, 'unbypass')}
                            className="inline-flex min-h-[30px] items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            ยกเลิกข้าม
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={modalBusy === `found_${item.key}_bypass`}
                            onClick={() => void handleModalFoundationAction(item.key, 'bypass')}
                            className="inline-flex min-h-[30px] items-center rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                          >
                            อนุญาตข้าม (ปลดล็อก)
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={modalBusy === `found_${item.key}_reset`}
                          onClick={() => void handleModalFoundationAction(item.key, 'reset')}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <RotateCcw className="h-3 w-3" />
                          รีเซ็ต
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 3: Real-Time Live Controls */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="text-xs font-bold text-slate-900">
                  3. ควบคุมหน้าจอนักเรียนแบบเรียลไทม์ (ล็อกเกม / ล็อกบัญชี / ส่งเตือนสด)
                </div>

                <input
                  type="text"
                  maxLength={200}
                  value={lockReasonDraft}
                  onChange={(e) => setLockReasonDraft(e.target.value)}
                  placeholder="เหตุผลการล็อก (ถ้ามี) เช่น หมดเวลาเล่นเกม กรุณากลับไปทำข้อสอบ..."
                  className="min-h-[36px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={modalBusy === 'lock_NONE'}
                    onClick={() => void handleModalSetLockScope('NONE')}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      managingStudent.lockScope === 'NONE'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    ปลดล็อกปกติ
                  </button>
                  <button
                    type="button"
                    disabled={modalBusy === 'lock_GAME_ONLY'}
                    onClick={() => void handleModalSetLockScope('GAME_ONLY')}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      managingStudent.lockScope === 'GAME_ONLY'
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Gamepad2 className="h-3.5 w-3.5" />
                    ล็อกเฉพาะลานเกม
                  </button>
                  <button
                    type="button"
                    disabled={modalBusy === 'lock_FULL_APP'}
                    onClick={() => void handleModalSetLockScope('FULL_APP')}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      managingStudent.lockScope === 'FULL_APP'
                        ? 'border-red-500 bg-red-50 text-red-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    ล็อกทั้งแอปทันที
                  </button>
                  <button
                    type="button"
                    disabled={modalBusy === 'force_close_game'}
                    onClick={() => void handleModalForceCloseGame()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Gamepad2 className="h-3.5 w-3.5" />
                    บังคับปิดเกมทันที
                  </button>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <div className="relative flex-1">
                    <BellRing className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      maxLength={300}
                      value={quickAlertText}
                      onChange={(e) => setQuickAlertText(e.target.value)}
                      placeholder="พิมพ์ข้อความเตือนด่วนให้เด้งขึ้นหน้าจอนักเรียนคนนี้ทันที..."
                      className="min-h-[38px] w-full rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!quickAlertText.trim() || modalBusy === 'send_alert'}
                    onClick={() => void handleModalSendQuickAlert()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    ส่งเตือนทันที
                  </button>
                </div>
              </div>

              {/* Footer Shortcuts */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const uid = managingStudent.id;
                      setManagingStudentId(null);
                      onInspectStudentById(uid);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    ดูประวัติสอบและจุดอ่อนละเอียด
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManagingStudentId(null);
                      onJumpToTab('monitor');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    ดูภาพหน้าจอสด
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setManagingStudentId(null)}
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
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
                    นักเรียนที่ใช้งานอยู่ทั้งหมด ({data?.students.filter((s) => s.status === 'ACTIVE').length ?? 0} คน)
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
