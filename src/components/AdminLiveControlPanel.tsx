import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Gamepad2,
  Lock,
  Megaphone,
  Power,
  Radio,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Sliders,
  ToggleLeft,
  ToggleRight,
  Unlock,
  X,
} from 'lucide-react';
import { AuthUser } from '../types/auth';
import {
  CORE_EXAM_ONLY_GAME_MODES,
  DEFAULT_ENABLED_GAME_MODES,
  EnabledGameModesMap,
  GAME_MODE_TOGGLE_CATALOG,
  GAME_MODE_TOGGLE_KEYS,
  GameModeToggleKey,
  normalizeEnabledGameModes,
} from '../lib/gameModeToggles';
import {
  DEFAULT_GLOBAL_LIVE_CONTROL,
  GlobalLiveControlRecord,
  UserAlertSeverity,
  UserControlRecord,
  UserLockScope,
  createDefaultUserControl,
} from '../lib/userControlTypes';
import {
  adminFetchAllUserControls,
  adminUpdateGlobalLiveControl,
  adminUpdateUserControl,
} from '../lib/userControlClient';
import { formatDateTimeTh } from '../lib/storageEngine';

interface AdminLiveControlPanelProps {
  currentAdmin: AuthUser;
  users: AuthUser[];
}

type UserFilterMode = 'ALL' | 'ONLINE' | 'LOCKED' | 'CUSTOM_GAMES';

const QUICK_ALERT_PRESETS: Array<{
  label: string;
  title: string;
  body: string;
  severity: UserAlertSeverity;
}> = [
  {
    label: 'หมดเวลาเล่นเกม',
    title: 'หมดเวลาเล่นเกมแล้วครับ',
    body: 'กรุณาหยุดเล่นเกมและกลับไปทำแบบฝึกหัดหรือข้อสอบตามแผนที่วางไว้ทันทีครับ',
    severity: 'warning',
  },
  {
    label: 'เตือนไม่กดเดา',
    title: 'กรุณาตั้งใจอ่านโจทย์ทุกข้อ',
    body: 'ผู้ดูแลระบบตรวจพบการตอบเร็วเกินไป กรุณาอ่านโจทย์และคิดคำนวณให้รอบคอบก่อนเลือกคำตอบครับ',
    severity: 'warning',
  },
  {
    label: 'พักสายตา / พักเบรก',
    title: 'ได้เวลาพักสายตาแล้วครับ',
    body: 'พักจากหน้าจอสัก 10 นาที ดื่มน้ำและยืดเส้นยืดสาย แล้วค่อยกลับมาลุยข้อสอบต่อนะครับ',
    severity: 'info',
  },
  {
    label: 'เรียกพบด่วน',
    title: 'แจ้งเตือนด่วนจากผู้ดูแลระบบ',
    body: 'กรุณาหยุดกิจกรรมบนหน้าจอชั่วคราว และมาพบผู้ปกครองหรือผู้ดูแลระบบทันทีครับ',
    severity: 'urgent',
  },
];

export const AdminLiveControlPanel: React.FC<AdminLiveControlPanelProps> = ({
  currentAdmin,
  users,
}) => {
  const [controlsMap, setControlsMap] = useState<Record<string, UserControlRecord>>({});
  const [globalControl, setGlobalControl] = useState<GlobalLiveControlRecord>(
    DEFAULT_GLOBAL_LIVE_CONTROL
  );
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<UserFilterMode>('ALL');

  // Global broadcast modal state
  const [globalAlertModalOpen, setGlobalAlertModalOpen] = useState(false);
  const [globalAlertTitle, setGlobalAlertTitle] = useState('');
  const [globalAlertBody, setGlobalAlertBody] = useState('');
  const [globalAlertSeverity, setGlobalAlertSeverity] = useState<UserAlertSeverity>('warning');
  const [globalKillReason, setGlobalKillReason] = useState(
    'ผู้ดูแลระบบปิดลานเกมทั้งระบบชั่วคราว กรุณากลับไปทำข้อสอบก่อนครับ'
  );

  // Per-user modals: Alert Composer, Lock Modal, Per-User Game Access Modal
  const [alertTargetUser, setAlertTargetUser] = useState<AuthUser | null>(null);
  const [alertTitle, setAlertTitle] = useState('');
  const [alertBody, setAlertBody] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<UserAlertSeverity>('warning');

  const [lockTargetUser, setLockTargetUser] = useState<AuthUser | null>(null);
  const [lockScopeDraft, setLockScopeDraft] = useState<UserLockScope>('FULL_APP');
  const [lockReasonDraft, setLockReasonDraft] = useState('');

  const [gamePermTargetUser, setGamePermTargetUser] = useState<AuthUser | null>(null);
  const [customGameAccessDraft, setCustomGameAccessDraft] = useState(false);
  const [gameArenaEnabledDraft, setGameArenaEnabledDraft] = useState(true);
  const [allowedModesDraft, setAllowedModesDraft] = useState<EnabledGameModesMap>({
    ...DEFAULT_ENABLED_GAME_MODES,
  });

  const isSuperAdmin = currentAdmin.role === 'SUPER_ADMIN';

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      const res = await adminFetchAllUserControls();
      setControlsMap(res.controls);
      setGlobalControl(res.globalControl);
      setOnlineUserIds(res.onlineUserIds);
      if (res.globalControl.globalGameKillReason) {
        setGlobalKillReason(res.globalControl.globalGameKillReason);
      }
    } catch (err) {
      if (!silent) {
        setErrorMsg(err instanceof Error ? err.message : 'โหลดข้อมูลการควบคุมผู้ใช้ไม่สำเร็จ');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
    const interval = window.setInterval(() => {
      void loadOverview(true);
    }, 8000);
    return () => window.clearInterval(interval);
  }, [loadOverview]);

  const onlineSet = useMemo(() => new Set(onlineUserIds), [onlineUserIds]);

  const controllableUsers = useMemo(() => {
    return users.filter((u) => {
      if (u.id === currentAdmin.id) return false;
      if (u.role === 'SUPER_ADMIN' && !isSuperAdmin) return false;
      return true;
    });
  }, [currentAdmin.id, isSuperAdmin, users]);

  const getControlFor = useCallback(
    (uid: string): UserControlRecord => controlsMap[uid] ?? createDefaultUserControl(uid),
    [controlsMap]
  );

  const filteredUsers = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return controllableUsers
      .filter((u) => {
        const ctrl = getControlFor(u.id);
        if (filterMode === 'ONLINE' && !onlineSet.has(u.id)) return false;
        if (filterMode === 'LOCKED' && ctrl.lockScope === 'NONE' && ctrl.gameArenaEnabled) return false;
        if (filterMode === 'CUSTOM_GAMES' && !ctrl.useCustomGameAccess && ctrl.gameArenaEnabled) return false;
        if (!kw) return true;
        return (
          u.displayName.toLowerCase().includes(kw) ||
          u.username.toLowerCase().includes(kw) ||
          u.email.toLowerCase().includes(kw) ||
          u.role.toLowerCase().includes(kw)
        );
      })
      .sort((a, b) => {
        const aOnline = onlineSet.has(a.id) ? 1 : 0;
        const bOnline = onlineSet.has(b.id) ? 1 : 0;
        if (aOnline !== bOnline) return bOnline - aOnline;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [controllableUsers, filterMode, getControlFor, onlineSet, search]);

  const stats = useMemo(() => {
    let lockedCount = 0;
    let customGameCount = 0;
    let onlineCount = 0;
    for (const u of controllableUsers) {
      const ctrl = getControlFor(u.id);
      if (onlineSet.has(u.id)) onlineCount += 1;
      if (ctrl.lockScope !== 'NONE' || !ctrl.gameArenaEnabled) lockedCount += 1;
      if (ctrl.useCustomGameAccess) customGameCount += 1;
    }
    return { total: controllableUsers.length, onlineCount, lockedCount, customGameCount };
  }, [controllableUsers, getControlFor, onlineSet]);

  /* ==================== GLOBAL ACTIONS ==================== */

  const handleGlobalForceCloseAllGames = async () => {
    setBusyKey('global_force_close');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        triggerForceCloseAllGames: true,
        forceCloseAllReason:
          globalKillReason.trim() || 'ผู้ดูแลระบบสั่งปิดเกมทุกคนทันที กรุณากลับไปทำข้อสอบครับ',
      });
      setGlobalControl(res.globalControl);
      setNotice(
        `สั่งปิดเกมที่กำลังเปิดอยู่ของทุกคนทันทีเรียบร้อย (ส่งคำสั่งสดถึงผู้เชื่อมต่อ ${res.connectedUsersCount} บัญชี)`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'สั่งปิดเกมทุกคนไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleGlobalKillSwitch = async () => {
    const nextState = !globalControl.globalGameKillSwitch;
    setBusyKey('global_kill_switch');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        globalGameKillSwitch: nextState,
        globalGameKillReason: nextState
          ? globalKillReason.trim() || 'ผู้ดูแลระบบปิดลานเกมทั้งระบบชั่วคราว'
          : '',
      });
      setGlobalControl(res.globalControl);
      setNotice(
        nextState
          ? 'เปิดสวิตช์ปิดลานเกมทั้งระบบแล้ว — ทุกเกมที่เล่นอยู่ถูกปิดทันทีและนักเรียนทุกคนไม่สามารถเข้าลานเกมได้จนกว่าจะปลดล็อก'
          : 'ปลดสวิตช์ลานเกมทั้งระบบแล้ว — นักเรียนกลับมาใช้งานตามสิทธิ์ปกติได้ทันที'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนสถานะสวิตช์ลานเกมไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendGlobalAlert = async () => {
    if (!globalAlertTitle.trim() && !globalAlertBody.trim()) {
      setErrorMsg('กรุณากรอกข้อความเตือนก่อนส่ง');
      return;
    }
    setBusyKey('global_alert');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        sendGlobalAlert: {
          title: globalAlertTitle.trim() || 'ประกาศด่วนจากผู้ดูแลระบบ',
          body: globalAlertBody.trim() || globalAlertTitle.trim(),
          severity: globalAlertSeverity,
        },
      });
      setGlobalControl(res.globalControl);
      setGlobalAlertModalOpen(false);
      setGlobalAlertTitle('');
      setGlobalAlertBody('');
      setNotice(`ส่งข้อความเตือนด่วนขึ้นหน้าจอทุกคนทันทีแล้ว (${res.connectedUsersCount} บัญชีออนไลน์)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งข้อความเตือนทุกคนไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  /* ==================== PER-USER INSTANT ACTIONS ==================== */

  const handleForceCloseUserGame = async (u: AuthUser) => {
    setBusyKey(`fc_${u.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateUserControl(u.id, {
        triggerForceCloseGame: true,
        forceCloseReason: 'ผู้ดูแลระบบสั่งปิดเกมของคุณทันที กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบครับ',
      });
      setControlsMap((prev) => ({ ...prev, [u.id]: res.userControl }));
      setNotice(
        `สั่งปิดเกมของ ${u.displayName} ทันทีเรียบร้อยแล้ว (${
          res.deliveredLive ? 'ส่งคำสั่งสดเข้าหน้าจอทันที' : 'บันทึกและซิงก์ผ่าน Cloud Firestore แล้ว'
        })`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'สั่งปิดเกมผู้ใช้ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickUnlockUser = async (u: AuthUser) => {
    setBusyKey(`unlock_${u.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateUserControl(u.id, {
        lockScope: 'NONE',
        lockReason: '',
        gameArenaEnabled: true,
      });
      setControlsMap((prev) => ({ ...prev, [u.id]: res.userControl }));
      setNotice(`ปลดล็อกบัญชี ${u.displayName} ทันทีเรียบร้อยแล้ว`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ปลดล็อกไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const openLockModal = (u: AuthUser) => {
    const ctrl = getControlFor(u.id);
    setLockTargetUser(u);
    setLockScopeDraft(ctrl.lockScope === 'NONE' ? 'FULL_APP' : ctrl.lockScope);
    setLockReasonDraft(
      ctrl.lockReason || 'บัญชีของคุณถูกล็อกการใช้งานชั่วคราวโดยผู้ดูแลระบบ กรุณาติดต่อผู้ดูแลระบบ'
    );
  };

  const handleConfirmLockUser = async () => {
    if (!lockTargetUser) return;
    setBusyKey(`lock_${lockTargetUser.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateUserControl(lockTargetUser.id, {
        lockScope: lockScopeDraft,
        lockReason: lockReasonDraft.trim(),
      });
      setControlsMap((prev) => ({ ...prev, [lockTargetUser.id]: res.userControl }));
      setNotice(
        lockScopeDraft === 'FULL_APP'
          ? `ล็อกหน้าจอทั้งระบบของ ${lockTargetUser.displayName} ทันทีแล้ว`
          : lockScopeDraft === 'GAME_ONLY'
            ? `ล็อกลานเกมของ ${lockTargetUser.displayName} ทันทีแล้ว (ยังทำข้อสอบได้ตามปกติ)`
            : `ปลดล็อก ${lockTargetUser.displayName} เรียบร้อยแล้ว`
      );
      setLockTargetUser(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'อัปเดตสถานะล็อกไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const openAlertModal = (u: AuthUser) => {
    setAlertTargetUser(u);
    setAlertTitle('ข้อความด่วนจากผู้ดูแลระบบ');
    setAlertBody('');
    setAlertSeverity('warning');
  };

  const handleSendUserAlert = async () => {
    if (!alertTargetUser) return;
    if (!alertTitle.trim() && !alertBody.trim()) {
      setErrorMsg('กรุณากรอกข้อความเตือนก่อนส่ง');
      return;
    }
    setBusyKey(`alert_${alertTargetUser.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateUserControl(alertTargetUser.id, {
        sendAlert: {
          title: alertTitle.trim() || 'ข้อความด่วนจากผู้ดูแลระบบ',
          body: alertBody.trim() || alertTitle.trim(),
          severity: alertSeverity,
        },
      });
      setControlsMap((prev) => ({ ...prev, [alertTargetUser.id]: res.userControl }));
      setNotice(
        `ส่งข้อความเตือนขึ้นหน้าจอของ ${alertTargetUser.displayName} ทันทีแล้ว (${
          res.deliveredLive ? 'เด้งบนหน้าจอทันที' : 'จะเด้งทันทีเมื่อผู้ใช้เปิดหน้าเว็บ'
        })`
      );
      setAlertTargetUser(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งข้อความเตือนไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const openGamePermModal = (u: AuthUser) => {
    const ctrl = getControlFor(u.id);
    setGamePermTargetUser(u);
    setCustomGameAccessDraft(ctrl.useCustomGameAccess);
    setGameArenaEnabledDraft(ctrl.gameArenaEnabled);
    setAllowedModesDraft(normalizeEnabledGameModes(ctrl.allowedGameModes, DEFAULT_ENABLED_GAME_MODES));
  };

  const handleToggleDraftMode = (key: GameModeToggleKey) => {
    setAllowedModesDraft((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveUserGamePermissions = async () => {
    if (!gamePermTargetUser) return;
    setBusyKey(`perm_${gamePermTargetUser.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateUserControl(gamePermTargetUser.id, {
        useCustomGameAccess: customGameAccessDraft,
        gameArenaEnabled: gameArenaEnabledDraft,
        allowedGameModes: allowedModesDraft,
      });
      setControlsMap((prev) => ({ ...prev, [gamePermTargetUser.id]: res.userControl }));
      const enabledCnt = GAME_MODE_TOGGLE_KEYS.filter((k) => allowedModesDraft[k]).length;
      setNotice(
        !gameArenaEnabledDraft
          ? `ปิดสิทธิ์เข้าลานเกมของ ${gamePermTargetUser.displayName} ทันทีแล้ว`
          : customGameAccessDraft
            ? `บันทึกสิทธิ์เข้าเกมเฉพาะคนของ ${gamePermTargetUser.displayName} แล้ว (เปิด ${enabledCnt}/${GAME_MODE_TOGGLE_KEYS.length} โหมด — มีผลทันที)`
            : `เปลี่ยนให้ ${gamePermTargetUser.displayName} ใช้สิทธิ์โหมดเกมตามค่ามาตรฐานกลางของระบบแล้ว`
      );
      setGamePermTargetUser(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกสิทธิ์เกมเฉพาะผู้ใช้ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {/* ==================== TOP GLOBAL EMERGENCY COMMAND BAR ==================== */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-red-600" />
              <h2 className="text-base font-bold text-slate-900">
                ศูนย์ควบคุมผู้ใช้แบบเรียลไทม์ (Live Control Center)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              บังคับปิดเกมทันที, กำหนดสิทธิ์เข้าเกมแยกเฉพาะรายบุคคล, ส่งข้อความเตือนเด้งขึ้นหน้าจอทันที พร้อมยืนยันการรับทราบ และล็อก/ปลดล็อกบัญชีได้ในคลิกเดียว
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              ออนไลน์สด {stats.onlineCount} / {stats.total} คน
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadOverview(false)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
          </div>
        </div>

        {/* Global Kill Switch + Force Close All + Broadcast Alert */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div
            className={`rounded-xl border p-4 ${
              globalControl.globalGameKillSwitch
                ? 'border-red-300 bg-red-50/70'
                : 'border-slate-200 bg-slate-50/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">
                สวิตช์ปิดลานเกมทั้งระบบ (Kill Switch)
              </div>
              <button
                type="button"
                disabled={busyKey === 'global_kill_switch'}
                onClick={() => void handleToggleGlobalKillSwitch()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  globalControl.globalGameKillSwitch
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <Power className="h-3.5 w-3.5" />
                {globalControl.globalGameKillSwitch ? 'กำลังปิดทั้งระบบ (กดเพื่อเปิด)' : 'ปิดลานเกมทุกคนทันที'}
              </button>
            </div>
            <input
              type="text"
              value={globalKillReason}
              onChange={(e) => setGlobalKillReason(e.target.value)}
              placeholder="ข้อความเหตุผลที่แสดงให้นักเรียนเห็น..."
              className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div>
              <div className="text-xs font-bold text-amber-950">บังคับปิดเกมทุกคนที่กำลังเล่นอยู่ตอนนี้</div>
              <p className="mt-1 text-[11px] text-amber-900/90">
                ดีดผู้เล่นทุกคนออกจากเกมที่กำลังเล่นอยู่ทันทีโดยไม่ต้องปิดลานเกมถาวร
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey === 'global_force_close'}
              onClick={() => void handleGlobalForceCloseAllGames()}
              className="mt-3 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <Gamepad2 className="h-4 w-4" />
              {busyKey === 'global_force_close' ? 'กำลังสั่งปิดเกม...' : 'บังคับปิดเกมทุกคนทันที'}
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-sky-200 bg-sky-50/60 p-4">
            <div>
              <div className="text-xs font-bold text-sky-950">ส่งข้อความเตือนเด้งหน้าจอทุกคนทันที</div>
              <p className="mt-1 text-[11px] text-sky-900/90">
                ข้อความจะเด้งกลางหน้าจอของผู้ใช้ทุกคนที่เปิดระบบอยู่ทันที พร้อมเสียงเตือน
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGlobalAlertModalOpen(true)}
              className="mt-3 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-bold text-white hover:bg-[#0B3A63]"
            >
              <Megaphone className="h-4 w-4" />
              เขียนข้อความเตือนถึงทุกคนทันที
            </button>
          </div>
        </div>
      </div>

      {/* ==================== PER-USER LIVE CONTROL TABLE ==================== */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อนักเรียน ชื่อผู้ใช้ หรืออีเมล..."
              className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { key: 'ALL', label: `ทั้งหมด (${stats.total})` },
                { key: 'ONLINE', label: `ออนไลน์สด (${stats.onlineCount})` },
                { key: 'LOCKED', label: `ถูกล็อก (${stats.lockedCount})` },
                { key: 'CUSTOM_GAMES', label: `สิทธิ์เกมเฉพาะคน (${stats.customGameCount})` },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilterMode(f.key)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${
                  filterMode === f.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2.5">ผู้ใช้ & สถานะสด</th>
                <th className="px-3 py-2.5">สถานะล็อก</th>
                <th className="px-3 py-2.5">สิทธิ์เข้าเกมของบัญชีนี้</th>
                <th className="px-3 py-2.5">ข้อความเตือนล่าสุด</th>
                <th className="px-3 py-2.5 text-right">คำสั่งควบคุมทันที</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    ไม่พบบัญชีผู้ใช้ที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const ctrl = getControlFor(u.id);
                  const isOnline = onlineSet.has(u.id);
                  const isLocked = ctrl.lockScope !== 'NONE';
                  const customEnabledCount = GAME_MODE_TOGGLE_KEYS.filter(
                    (k) => ctrl.allowedGameModes[k]
                  ).length;
                  const alertAcked =
                    Boolean(ctrl.activeAlertId) && ctrl.alertAckId === ctrl.activeAlertId;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span
                            title={isOnline ? 'เชื่อมต่อสดอยู่' : 'ออฟไลน์'}
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                            }`}
                          />
                          <div>
                            <div className="font-semibold text-slate-900">
                              {u.displayName}{' '}
                              <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                {u.role}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              @{u.username} · {isOnline ? 'เชื่อมต่อสด' : 'ออฟไลน์'}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        {ctrl.lockScope === 'FULL_APP' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-bold text-red-700">
                              <Lock className="h-3 w-3" /> ล็อกทั้งระบบ
                            </span>
                            {ctrl.lockReason && (
                              <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-red-600" title={ctrl.lockReason}>
                                {ctrl.lockReason}
                              </div>
                            )}
                          </div>
                        ) : ctrl.lockScope === 'GAME_ONLY' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-bold text-amber-800">
                              <Lock className="h-3 w-3" /> ล็อกเฉพาะลานเกม
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            ปกติ
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {!ctrl.gameArenaEnabled ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                            ปิดลานเกมทั้งหมด
                          </span>
                        ) : ctrl.useCustomGameAccess ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                            <Sliders className="h-3 w-3" />
                            กำหนดเอง {customEnabledCount}/{GAME_MODE_TOGGLE_KEYS.length} โหมด
                          </span>
                        ) : (
                          <span className="text-slate-600">ใช้ค่ามาตรฐานกลางของระบบ</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {ctrl.activeAlertId ? (
                          <div className="max-w-[200px]">
                            <div className="truncate font-semibold text-slate-800" title={ctrl.activeAlertBody}>
                              {ctrl.activeAlertTitle}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 text-[11px]">
                              {alertAcked ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" /> รับทราบแล้ว
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                  <BellRing className="h-3 w-3" /> รอผู้ใช้กดรับทราบ
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">ยังไม่มีข้อความเตือน</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey === `fc_${u.id}`}
                            onClick={() => void handleForceCloseUserGame(u)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                          >
                            <Gamepad2 className="h-3.5 w-3.5" />
                            ปิดเกมทันที
                          </button>

                          <button
                            type="button"
                            onClick={() => openAlertModal(u)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                          >
                            <Send className="h-3.5 w-3.5" />
                            ส่งเตือนทันที
                          </button>

                          <button
                            type="button"
                            onClick={() => openGamePermModal(u)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100"
                          >
                            <Sliders className="h-3.5 w-3.5" />
                            สิทธิ์เกม
                          </button>

                          {isLocked ? (
                            <button
                              type="button"
                              disabled={busyKey === `unlock_${u.id}`}
                              onClick={() => void handleQuickUnlockUser(u)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              ปลดล็อก
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openLockModal(u)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                            >
                              <Lock className="h-3.5 w-3.5" />
                              ล็อกทันที
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ==================== MODAL 1: SEND INSTANT DIRECT ALERT ==================== */}
      {alertTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  ส่งข้อความเตือนขึ้นหน้าจอทันที — {alertTargetUser.displayName}
                </h3>
                <p className="text-[11px] text-slate-500">
                  @{alertTargetUser.username} · ข้อความจะเด้งกลางหน้าจอของผู้ใช้พร้อมเสียงเตือนทันที
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAlertTargetUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600">ข้อความด่วนสำเร็จรูป</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_ALERT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setAlertTitle(preset.title);
                        setAlertBody(preset.body);
                        setAlertSeverity(preset.severity);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'info', label: 'แจ้งทั่วไป', activeCls: 'border-sky-500 bg-sky-50 text-sky-900' },
                    { key: 'warning', label: 'คำเตือน', activeCls: 'border-amber-500 bg-amber-50 text-amber-900' },
                    { key: 'urgent', label: 'ด่วนมาก', activeCls: 'border-red-500 bg-red-50 text-red-900' },
                  ] as const
                ).map((sev) => (
                  <button
                    key={sev.key}
                    type="button"
                    onClick={() => setAlertSeverity(sev.key)}
                    className={`rounded-lg border py-2 text-xs font-bold ${
                      alertSeverity === sev.key ? sev.activeCls : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {sev.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">หัวข้อข้อความ</label>
                <input
                  value={alertTitle}
                  onChange={(e) => setAlertTitle(e.target.value)}
                  maxLength={140}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">รายละเอียดข้อความ</label>
                <textarea
                  value={alertBody}
                  onChange={(e) => setAlertBody(e.target.value)}
                  rows={4}
                  maxLength={600}
                  placeholder="พิมพ์ข้อความเตือนที่ต้องการให้เด้งบนหน้าจอนักเรียนทันที..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAlertTargetUser(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={busyKey === `alert_${alertTargetUser.id}`}
                  onClick={() => void handleSendUserAlert()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  ส่งขึ้นหน้าจอทันที
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 2: INSTANT LOCK / UNLOCK USER ==================== */}
      {lockTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-red-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  ล็อกบัญชีทันที — {lockTargetUser.displayName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLockTargetUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">เลือกระดับการล็อก</label>
                <button
                  type="button"
                  onClick={() => setLockScopeDraft('GAME_ONLY')}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${
                    lockScopeDraft === 'GAME_ONLY'
                      ? 'border-amber-500 bg-amber-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">ล็อกเฉพาะลานเกมทันที</div>
                    <div className="text-[11px] text-slate-600">
                      ปิดเกมที่เล่นอยู่ทันทีและห้ามเข้าลานเกม แต่ยังทำข้อสอบและแบบฝึกหัดได้
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setLockScopeDraft('FULL_APP')}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${
                    lockScopeDraft === 'FULL_APP'
                      ? 'border-red-500 bg-red-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">ล็อกหน้าจอทั้งระบบทันที</div>
                    <div className="text-[11px] text-slate-600">
                      หน้าจอผู้ใช้จะถูกล็อกทันทีไม่สามารถใช้งานใดๆ ได้จนกว่าแอดมินจะกดปลดล็อก
                    </div>
                  </div>
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  เหตุผลที่แสดงบนหน้าจอผู้ใช้
                </label>
                <textarea
                  value={lockReasonDraft}
                  onChange={(e) => setLockReasonDraft(e.target.value)}
                  rows={3}
                  maxLength={300}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-red-500"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLockTargetUser(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={busyKey === `lock_${lockTargetUser.id}`}
                  onClick={() => void handleConfirmLockUser()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Lock className="h-3.5 w-3.5" />
                  ยืนยันล็อกทันที
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 3: PER-USER GAME ACCESS PERMISSIONS ==================== */}
      {gamePermTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  กำหนดสิทธิ์เข้าเกมเฉพาะบุคคล — {gamePermTargetUser.displayName}
                </h3>
                <p className="text-[11px] text-slate-500">
                  @{gamePermTargetUser.username} · หากปิดเกมที่ผู้ใช้กำลังเล่นอยู่ เกมจะถูกปิดทันทีแบบเรียลไทม์
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGamePermTargetUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              {/* Master Switch: Game Arena Enabled */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div>
                  <div className="text-xs font-bold text-slate-900">อนุญาตให้เข้าลานเกม (Game Arena)</div>
                  <div className="text-[11px] text-slate-600">
                    หากปิด บัญชีนี้จะไม่สามารถเข้าหน้าลานเกมได้เลยและจะถูกดีดออกจากเกมทันที
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGameArenaEnabledDraft((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                    gameArenaEnabledDraft
                      ? 'bg-emerald-600 text-white'
                      : 'bg-red-600 text-white'
                  }`}
                >
                  {gameArenaEnabledDraft ? (
                    <>
                      <ToggleRight className="h-4 w-4" /> เปิดสิทธิ์ลานเกม
                    </>
                  ) : (
                    <>
                      <ToggleLeft className="h-4 w-4" /> ปิดลานเกมทั้งหมด
                    </>
                  )}
                </button>
              </div>

              {/* Inherit Global vs Custom Override */}
              {gameArenaEnabledDraft && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                    <div>
                      <div className="text-xs font-bold text-indigo-950">
                        กำหนดโหมดเกมแยกเฉพาะบัญชีนี้ (Custom Per-User Override)
                      </div>
                      <div className="text-[11px] text-indigo-900/80">
                        ปิด = ใช้ค่ามาตรฐานกลางของระบบ · เปิด = เลือกเปิด/ปิดเกมทีละเกมเฉพาะนักเรียนคนนี้
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomGameAccessDraft((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                        customGameAccessDraft
                          ? 'bg-indigo-700 text-white'
                          : 'border border-indigo-300 bg-white text-indigo-900'
                      }`}
                    >
                      {customGameAccessDraft ? (
                        <>
                          <ToggleRight className="h-4 w-4" /> กำหนดเองเฉพาะคนนี้
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="h-4 w-4" /> ใช้ค่ามาตรฐานกลาง
                        </>
                      )}
                    </button>
                  </div>

                  {customGameAccessDraft && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setAllowedModesDraft({ ...DEFAULT_ENABLED_GAME_MODES })}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          เปิดทุกเกม (13 โหมด)
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllowedModesDraft({ ...CORE_EXAM_ONLY_GAME_MODES })}
                          className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
                        >
                          เฉพาะโหมดติวสอบหลัก (6 โหมด)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const allOff = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
                              acc[k] = false;
                              return acc;
                            }, {} as EnabledGameModesMap);
                            setAllowedModesDraft(allOff);
                          }}
                          className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-bold text-red-800 hover:bg-red-100"
                        >
                          ปิดทุกโหมดเกม
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {GAME_MODE_TOGGLE_CATALOG.map((item) => {
                          const isOn = allowedModesDraft[item.key];
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => handleToggleDraftMode(item.key)}
                              className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition ${
                                isOn
                                  ? 'border-emerald-300 bg-emerald-50/50'
                                  : 'border-slate-200 bg-slate-50/70 opacity-75'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold text-slate-900">
                                  {item.shortLabelTh}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {item.group === 'core_exam' ? 'โหมดติวสอบหลัก' : 'เกมเสริม 2D'}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  isOn ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
                                }`}
                              >
                                {isOn ? 'เปิด' : 'ปิด'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setGamePermTargetUser(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={busyKey === `perm_${gamePermTargetUser.id}`}
                onClick={() => void handleSaveUserGamePermissions()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                บันทึกสิทธิ์เกมทันที
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 4: GLOBAL BROADCAST ALERT ==================== */}
      {globalAlertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  ส่งข้อความเตือนด่วนขึ้นหน้าจอทุกคนทันที
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGlobalAlertModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'info', label: 'แจ้งทั่วไป', activeCls: 'border-sky-500 bg-sky-50 text-sky-900' },
                    { key: 'warning', label: 'คำเตือน', activeCls: 'border-amber-500 bg-amber-50 text-amber-900' },
                    { key: 'urgent', label: 'ด่วนมาก', activeCls: 'border-red-500 bg-red-50 text-red-900' },
                  ] as const
                ).map((sev) => (
                  <button
                    key={sev.key}
                    type="button"
                    onClick={() => setGlobalAlertSeverity(sev.key)}
                    className={`rounded-lg border py-2 text-xs font-bold ${
                      globalAlertSeverity === sev.key
                        ? sev.activeCls
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {sev.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">หัวข้อประกาศด่วน</label>
                <input
                  value={globalAlertTitle}
                  onChange={(e) => setGlobalAlertTitle(e.target.value)}
                  maxLength={140}
                  placeholder="เช่น หมดเวลาเล่นเกมแล้ว เตรียมสอบชุดถัดไป"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">เนื้อหาข้อความ</label>
                <textarea
                  value={globalAlertBody}
                  onChange={(e) => setGlobalAlertBody(e.target.value)}
                  rows={4}
                  maxLength={600}
                  placeholder="ข้อความนี้จะเด้งกลางหน้าจอของผู้ใช้ทุกคนที่ออนไลน์อยู่ทันที..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>

              {globalControl.globalAlertSentAt && (
                <div className="text-[11px] text-slate-500">
                  ประกาศด่วนล่าสุดเมื่อ: {formatDateTimeTh(globalControl.globalAlertSentAt)}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setGlobalAlertModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'global_alert'}
                  onClick={() => void handleSendGlobalAlert()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <Megaphone className="h-3.5 w-3.5" />
                  ส่งถึงทุกคนทันที
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
