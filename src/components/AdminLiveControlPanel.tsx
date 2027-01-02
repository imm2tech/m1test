import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Calculator,
  CheckCircle2,
  FlaskConical,
  Gamepad2,
  Languages,
  Lock,
  Megaphone,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Target,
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
  DEFAULT_USER_GAME_GOAL,
  ForceRefreshMode,
  GlobalLiveControlRecord,
  UserAlertSeverity,
  UserControlRecord,
  UserDailyGameGoalProgress,
  UserGameGoalConfig,
  UserLockScope,
  createDefaultUserControl,
  normalizeUserGameGoalConfig,
} from '../lib/userControlTypes';
import {
  adminFetchAllUserControls,
  adminUpdateGlobalLiveControl,
  adminUpdateUserControl,
} from '../lib/userControlClient';
import {
  adminFetchMathFoundationOverview,
  adminMathFoundationAction,
} from '../lib/mathFunLabClient';
import {
  MATH_QUEST_STAGES,
  MATH_VISUAL_LABS,
  UserMathFoundationProgress,
  createDefaultMathFoundationProgress,
  evaluateMathFoundationGate,
} from '../lib/mathFunLabTypes';
import {
  adminEnglishFoundationAction,
  adminFetchEnglishFoundationOverview,
} from '../lib/englishFunLabClient';
import {
  ENGLISH_QUEST_STAGES,
  ENGLISH_VISUAL_LABS,
  UserEnglishFoundationProgress,
  createDefaultEnglishFoundationProgress,
  evaluateEnglishFoundationGate,
} from '../lib/englishFunLabTypes';
import {
  adminFetchScienceFoundationOverview,
  adminScienceFoundationAction,
} from '../lib/scienceFunLabClient';
import {
  SCIENCE_QUEST_STAGES,
  SCIENCE_VISUAL_LABS,
  UserScienceFoundationProgress,
  createDefaultScienceFoundationProgress,
  evaluateScienceFoundationGate,
} from '../lib/scienceFunLabTypes';
import { formatDateTimeTh } from '../lib/storageEngine';
import {
  isBackgroundCoolingDown,
  isForegroundBusy,
  markBackgroundCooldown,
} from '../lib/backgroundTrafficPolicy';
import {
  PANEL_POLL_INTERVAL_MS,
  formatPollClockTh,
  isRateLimitError,
  nextPanelPollDelayMs,
  shouldPollPanel,
} from '../lib/panelPolling';

interface AdminLiveControlPanelProps {
  currentAdmin: AuthUser;
  users: AuthUser[];
  canToggleSystemLock?: boolean;
  canManageLiveControl?: boolean;
}

const SYSTEM_LOCK_PRESETS = [
  'ปิดระบบชั่วคราว (นอกเวลาเรียน / พักผ่อน)',
  'ปิดปรับปรุงระบบชั่วคราว กรุณารอสักครู่ครับ',
  'หยุดพักการสอบชั่วคราว รอคำสั่งเปิดระบบจากครู/ผู้ปกครอง',
];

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
  canToggleSystemLock = true,
  canManageLiveControl = true,
}) => {
  const [controlsMap, setControlsMap] = useState<Record<string, UserControlRecord>>({});
  const [todayProgressMap, setTodayProgressMap] = useState<
    Record<string, UserDailyGameGoalProgress>
  >({});
  const [globalControl, setGlobalControl] = useState<GlobalLiveControlRecord>(
    DEFAULT_GLOBAL_LIVE_CONTROL
  );
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastUpdatedAtMs, setLastUpdatedAtMs] = useState<number | null>(null);
  const loadInFlightRef = useRef(false);
  const pollFailuresRef = useRef(0);
  const busyKeyRef = useRef<string | null>(null);
  useEffect(() => { busyKeyRef.current = busyKey; }, [busyKey]);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<UserFilterMode>('ALL');

  // Global broadcast modal state
  const [globalAlertModalOpen, setGlobalAlertModalOpen] = useState(false);
  const [globalAlertTitle, setGlobalAlertTitle] = useState('');
  const [globalAlertBody, setGlobalAlertBody] = useState('');
  const [globalAlertSeverity, setGlobalAlertSeverity] = useState<UserAlertSeverity>('warning');
  const [systemLockReasonDraft, setSystemLockReasonDraft] = useState(
    'ปิดระบบชั่วคราว (นอกเวลาเรียน / พักผ่อน)'
  );
  const [confirmSystemLockOpen, setConfirmSystemLockOpen] = useState(false);
  const [globalKillReason, setGlobalKillReason] = useState(
    'ผู้ดูแลระบบปิดลานเกมทั้งระบบชั่วคราว กรุณากลับไปทำข้อสอบก่อนครับ'
  );
  const [forceRefreshModeDraft, setForceRefreshModeDraft] =
    useState<ForceRefreshMode>('safe_after_exam');
  const [forceRefreshReasonDraft, setForceRefreshReasonDraft] = useState(
    'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ กรุณารีเฟรชหน้าจอเพื่อรับฟีเจอร์ล่าสุดครับ'
  );
  const [confirmForceRefreshOpen, setConfirmForceRefreshOpen] = useState(false);

  // Per-user modals: Alert Composer, Lock Modal, Per-User Game Access Modal, Game Goals Modal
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

  const [gameGoalTargetUser, setGameGoalTargetUser] = useState<AuthUser | null>(null);
  const [gameGoalDraft, setGameGoalDraft] = useState<UserGameGoalConfig>({
    ...DEFAULT_USER_GAME_GOAL,
    focusModes: [],
  });

  const [mathProgressMap, setMathProgressMap] = useState<
    Record<string, UserMathFoundationProgress>
  >({});
  const [mathInspectUser, setMathInspectUser] = useState<AuthUser | null>(null);
  const [englishProgressMap, setEnglishProgressMap] = useState<
    Record<string, UserEnglishFoundationProgress>
  >({});
  const [englishInspectUser, setEnglishInspectUser] = useState<AuthUser | null>(null);
  const [scienceProgressMap, setScienceProgressMap] = useState<
    Record<string, UserScienceFoundationProgress>
  >({});
  const [scienceInspectUser, setScienceInspectUser] = useState<AuthUser | null>(null);

  const isSuperAdmin = currentAdmin.role === 'SUPER_ADMIN';

  const loadOverview = useCallback(async (silent = false) => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      const [res, mathRes, englishRes, scienceRes] = await Promise.all([
        adminFetchAllUserControls(),
        adminFetchMathFoundationOverview().catch(() => null),
        adminFetchEnglishFoundationOverview().catch(() => null),
        adminFetchScienceFoundationOverview().catch(() => null),
      ]);
      setControlsMap(res.controls);
      setTodayProgressMap(res.todayProgressByUid ?? {});
      setGlobalControl(res.globalControl);
      setOnlineUserIds(res.onlineUserIds);
      if (mathRes?.progressByUid) {
        setMathProgressMap(mathRes.progressByUid);
      }
      if (englishRes?.progressByUid) {
        setEnglishProgressMap(englishRes.progressByUid);
      }
      if (scienceRes?.progressByUid) {
        setScienceProgressMap(scienceRes.progressByUid);
      }
      if (res.globalControl.systemLockReason) {
        setSystemLockReasonDraft(res.globalControl.systemLockReason);
      }
      if (res.globalControl.globalGameKillReason) {
        setGlobalKillReason(res.globalControl.globalGameKillReason);
      }
      pollFailuresRef.current = 0;
      setLastUpdatedAtMs(Date.now());
    } catch (err) {
      pollFailuresRef.current += 1;
      if (isRateLimitError(err)) markBackgroundCooldown(null);
      if (!silent) {
        setErrorMsg(err instanceof Error ? err.message : 'โหลดข้อมูลการควบคุมผู้ใช้ไม่สำเร็จ');
      }
    } finally {
      loadInFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  }, []);

  // 30s cadence (was 8s x 4 requests). Automatic cycles pause while
  // the tab is hidden, foreground work is busy, a 429 cooldown is
  // active, or an admin action is mid-flight; returning to the tab
  // refreshes immediately. The manual refresh button bypasses this.
  useEffect(() => {
    void loadOverview(false);
    let cancelled = false;
    let timer = 0;
    const gate = () =>
      shouldPollPanel({
        visible: document.visibilityState === 'visible',
        foregroundBusy: isForegroundBusy(),
        coolingDown: isBackgroundCoolingDown(),
        panelBusy: busyKeyRef.current !== null,
        inFlight: loadInFlightRef.current,
      });
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (gate()) void loadOverview(true);
        schedule();
      }, nextPanelPollDelayMs(PANEL_POLL_INTERVAL_MS.liveControl, pollFailuresRef.current));
    };
    const onVisible = () => {
      if (cancelled || document.visibilityState !== 'visible' || !gate()) return;
      window.clearTimeout(timer);
      void loadOverview(true);
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadOverview]);

  const onlineSet = useMemo(() => new Set(onlineUserIds), [onlineUserIds]);

  const controllableUsers = useMemo(() => {
    return users.filter((u) => {
      if (u.id === currentAdmin.id) return false;
      if ((u.role === 'SUPER_ADMIN' || u.role === 'ADMIN') && !isSuperAdmin) return false;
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

  const handleSetSystemLocked = async (nextLocked: boolean) => {
    if (!canToggleSystemLock) {
      setErrorMsg('บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์เปิด/ปิดล็อกทั้งระบบจากแอดมินหลัก');
      return;
    }
    setBusyKey('global_system_lock');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        systemLocked: nextLocked,
        systemLockReason: nextLocked
          ? systemLockReasonDraft.trim() ||
            'ระบบถูกปิดล็อกชั่วคราวโดยผู้ดูแลระบบ กรุณารอผู้ดูแลระบบเปิดใช้งานอีกครั้งครับ'
          : '',
      });
      setGlobalControl(res.globalControl);
      setConfirmSystemLockOpen(false);
      setNotice(
        nextLocked
          ? `สั่งปิดล็อกทั้งระบบเรียบร้อยแล้ว — นักเรียนและผู้ปกครองทุกคนถูกแสดงหน้าจอล็อกทันที (ส่งคำสั่งสดถึง ${res.connectedUsersCount} บัญชี; แอดมินยังเข้าใช้งานได้ปกติ)`
          : `สั่งเปิดระบบเรียบร้อยแล้ว — นักเรียนและผู้ปกครองทุกคนกลับมาใช้งานได้ทันที (อัปเดตสดถึง ${res.connectedUsersCount} บัญชี)`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนสถานะเปิด/ปิดล็อกระบบไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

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

  const handleBroadcastForceRefresh = async () => {
    setBusyKey('global_force_refresh');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        triggerForceRefresh: true,
        forceRefreshMode: forceRefreshModeDraft,
        forceRefreshReason:
          forceRefreshReasonDraft.trim() ||
          'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ กรุณารีเฟรชหน้าจอเพื่อรับฟีเจอร์ล่าสุดครับ',
      });
      setGlobalControl(res.globalControl);
      setConfirmForceRefreshOpen(false);
      setNotice(
        forceRefreshModeDraft === 'safe_after_exam'
          ? `ส่งคำสั่งรีเฟรชหน้าจอนักเรียนทุกคนแบบปลอดภัย (รอส่งข้อสอบก่อน) เรียบร้อยแล้ว — ส่งสดถึง ${res.connectedUsersCount} บัญชีออนไลน์ + ซิงก์ผ่าน Cloud`
          : `ส่งคำสั่งรีเฟรชด่วนทุกหน้าจอทันทีเรียบร้อยแล้ว — ส่งสดถึง ${res.connectedUsersCount} บัญชีออนไลน์ + ซิงก์ผ่าน Cloud`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งคำสั่งรีเฟรชหน้าจอนักเรียนไม่สำเร็จ');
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

  const openGameGoalModal = (u: AuthUser) => {
    const ctrl = getControlFor(u.id);
    setGameGoalTargetUser(u);
    setGameGoalDraft(normalizeUserGameGoalConfig(ctrl.gameGoal));
  };

  const toggleGoalFocusMode = (modeKey: GameModeToggleKey) => {
    setGameGoalDraft((prev) => {
      const exists = prev.focusModes.includes(modeKey);
      return {
        ...prev,
        focusModes: exists
          ? prev.focusModes.filter((m) => m !== modeKey)
          : [...prev.focusModes, modeKey],
      };
    });
  };

  const handleSaveUserGameGoal = async () => {
    if (!gameGoalTargetUser) return;
    setBusyKey(`goal_${gameGoalTargetUser.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const normalized = normalizeUserGameGoalConfig(gameGoalDraft);
      const res = await adminUpdateUserControl(gameGoalTargetUser.id, {
        gameGoal: normalized,
      });
      setControlsMap((prev) => ({ ...prev, [gameGoalTargetUser.id]: res.userControl }));
      setNotice(
        normalized.enabled
          ? `บันทึกเป้าหมายและโควตาการเล่นเกมของ ${gameGoalTargetUser.displayName} ทันทีแล้ว (สอบก่อน ${normalized.requireExamQuestionsBeforeGame} ข้อ · โควตา ${normalized.dailyMaxRounds > 0 ? `${normalized.dailyMaxRounds} รอบ` : 'ไม่จำกัดรอบ'} / ${normalized.dailyMaxMinutes > 0 ? `${normalized.dailyMaxMinutes} นาที` : 'ไม่จำกัดเวลา'})`
          : `ปิดข้อจำกัดเป้าหมายการเล่นเกมของ ${gameGoalTargetUser.displayName} แล้ว`
      );
      setGameGoalTargetUser(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกเป้าหมายการเล่นเกมไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleGlobalMathMandatory = async () => {
    const nextMandatory = !(globalControl.mathFoundationMandatory !== false);
    setBusyKey('global_math_mandatory');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        mathFoundationMandatory: nextMandatory,
      });
      setGlobalControl(res.globalControl);
      setNotice(
        nextMandatory
          ? 'เปิดบังคับ "ทุกคนต้องผ่านคณิตสนุกปูพื้นฐานก่อน" ทั่วทั้งระบบแล้ว (มีผลทันที)'
          : 'ปิดการบังคับคณิตสนุกปูพื้นฐานชั่วคราวแล้ว นักเรียนเข้าเกมและข้อสอบได้ปกติ'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนการตั้งค่าบังคับคณิตพื้นฐานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdminMathAction = async (
    u: AuthUser,
    action: 'bypass' | 'unbypass' | 'reset'
  ) => {
    setBusyKey(`math_${action}_${u.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const updated = await adminMathFoundationAction(u.id, action);
      setMathProgressMap((prev) => ({ ...prev, [u.id]: updated }));
      setNotice(
        action === 'bypass'
          ? `อนุมัติปลดล็อกข้ามด่านคณิตปูพื้นฐานให้ ${u.displayName} เรียบร้อยแล้ว`
          : action === 'unbypass'
            ? `ยกเลิกการข้ามด่านคณิตปูพื้นฐานของ ${u.displayName} แล้ว`
            : `รีเซ็ตความคืบหน้าคณิตปูพื้นฐานของ ${u.displayName} ให้เริ่มเรียนใหม่ทั้งหมดแล้ว`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'อัปเดตสถานะคณิตพื้นฐานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleGlobalEnglishMandatory = async () => {
    const nextMandatory = !(globalControl.englishFoundationMandatory !== false);
    setBusyKey('global_english_mandatory');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        englishFoundationMandatory: nextMandatory,
      });
      setGlobalControl(res.globalControl);
      setNotice(
        nextMandatory
          ? 'เปิดบังคับ "ทุกคนต้องผ่านอังกฤษสนุกปูพื้นฐานก่อน" ทั่วทั้งระบบแล้ว (มีผลทันที)'
          : 'ปิดการบังคับอังกฤษสนุกปูพื้นฐานชั่วคราวแล้ว นักเรียนเข้าเกมและข้อสอบได้ปกติ'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนการตั้งค่าบังคับอังกฤษพื้นฐานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdminEnglishAction = async (
    u: AuthUser,
    action: 'bypass' | 'unbypass' | 'reset'
  ) => {
    setBusyKey(`english_${action}_${u.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const updated = await adminEnglishFoundationAction(u.id, action);
      setEnglishProgressMap((prev) => ({ ...prev, [u.id]: updated }));
      setNotice(
        action === 'bypass'
          ? `อนุมัติปลดล็อกข้ามด่านอังกฤษปูพื้นฐานให้ ${u.displayName} เรียบร้อยแล้ว`
          : action === 'unbypass'
            ? `ยกเลิกการข้ามด่านอังกฤษปูพื้นฐานของ ${u.displayName} แล้ว`
            : `รีเซ็ตความคืบหน้าอังกฤษปูพื้นฐานของ ${u.displayName} ให้เริ่มเรียนใหม่ทั้งหมดแล้ว`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'อัปเดตสถานะอังกฤษพื้นฐานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleGlobalScienceMandatory = async () => {
    const nextMandatory = !(globalControl.scienceFoundationMandatory !== false);
    setBusyKey('global_science_mandatory');
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await adminUpdateGlobalLiveControl({
        scienceFoundationMandatory: nextMandatory,
      });
      setGlobalControl(res.globalControl);
      setNotice(
        nextMandatory
          ? 'เปิดบังคับ "ทุกคนต้องผ่านวิทย์สนุกปูพื้นฐานก่อน" ทั่วทั้งระบบแล้ว (มีผลทันที)'
          : 'ปิดการบังคับวิทย์สนุกปูพื้นฐานชั่วคราวแล้ว นักเรียนเข้าเกมและข้อสอบได้ปกติ'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนการตั้งค่าบังคับวิทย์พื้นฐานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdminScienceAction = async (
    u: AuthUser,
    action: 'bypass' | 'unbypass' | 'reset'
  ) => {
    setBusyKey(`science_${action}_${u.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      const updated = await adminScienceFoundationAction(u.id, action);
      setScienceProgressMap((prev) => ({ ...prev, [u.id]: updated }));
      setNotice(
        action === 'bypass'
          ? `อนุมัติปลดล็อกข้ามด่านวิทย์ปูพื้นฐานให้ ${u.displayName} เรียบร้อยแล้ว`
          : action === 'unbypass'
            ? `ยกเลิกการข้ามด่านวิทย์ปูพื้นฐานของ ${u.displayName} แล้ว`
            : `รีเซ็ตความคืบหน้าวิทย์ปูพื้นฐานของ ${u.displayName} ให้เริ่มเรียนใหม่ทั้งหมดแล้ว`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'อัปเดตสถานะวิทย์พื้นฐานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const mathMandatoryOn = globalControl.mathFoundationMandatory !== false;
  const englishMandatoryOn = globalControl.englishFoundationMandatory !== false;
  const scienceMandatoryOn = globalControl.scienceFoundationMandatory !== false;
  const studentUsers = useMemo(() => users.filter((u) => u.role === 'STUDENT'), [users]);
  const mathPassedStudentsCount = useMemo(
    () =>
      studentUsers.filter((u) => {
        const rec = mathProgressMap[u.id] ?? createDefaultMathFoundationProgress(u.id);
        return rec.completed || rec.adminBypassed;
      }).length,
    [studentUsers, mathProgressMap]
  );
  const englishPassedStudentsCount = useMemo(
    () =>
      studentUsers.filter((u) => {
        const rec = englishProgressMap[u.id] ?? createDefaultEnglishFoundationProgress(u.id);
        return rec.completed || rec.adminBypassed;
      }).length,
    [studentUsers, englishProgressMap]
  );
  const sciencePassedStudentsCount = useMemo(
    () =>
      studentUsers.filter((u) => {
        const rec = scienceProgressMap[u.id] ?? createDefaultScienceFoundationProgress(u.id);
        return rec.completed || rec.adminBypassed;
      }).length,
    [studentUsers, scienceProgressMap]
  );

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
            <span className="text-[11px] text-slate-500">
              {lastUpdatedAtMs
                ? `อัปเดตล่าสุด ${formatPollClockTh(lastUpdatedAtMs)} น. · อัตโนมัติทุก 30 วิ (พักเมื่อซ่อนแท็บ)`
                : 'อัตโนมัติทุก 30 วิ (พักเมื่อซ่อนแท็บ)'}
            </span>
          </div>
        </div>

        {/* MASTER SYSTEM ON/OFF LOCK CARD */}
        <div
          className={`rounded-2xl border-2 p-4 sm:p-5 transition ${
            globalControl.systemLocked
              ? 'border-red-400 bg-gradient-to-r from-red-50 via-rose-50 to-white'
              : 'border-emerald-300 bg-gradient-to-r from-emerald-50/70 via-white to-white'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                    globalControl.systemLocked
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {globalControl.systemLocked ? 'ระบบถูกล็อกปิดชั่วคราว (LOCKED)' : 'ระบบเปิดใช้งานปกติ (ONLINE)'}
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  สวิตช์หลักเปิด / ปิดล็อกทั้งระบบ (Master System ON/OFF)
                </h3>
              </div>
              <p className="text-xs text-slate-600">
                {globalControl.systemLocked
                  ? 'นักเรียนและผู้ปกครองทุกคนไม่สามารถเข้าใช้งาน ทำข้อสอบ หรือเล่นเกมได้ในขณะนี้ (ยกเว้นแอดมินหลักและแอดมินรองที่ยังเข้าควบคุมและสั่งเปิดระบบได้ตลอดเวลา)'
                  : 'เมื่อสั่งปิดล็อกระบบ หน้าจอนักเรียนและผู้ปกครองทุกคนจะถูกล็อกทันทีแบบเรียลไทม์ พร้อมปิดเกมที่เล่นอยู่โดยอัตโนมัติ และป้องกันการเริ่มข้อสอบ/เกมใหม่ที่ฝั่งเซิร์ฟเวอร์ด้วย'}
              </p>
              {globalControl.systemLocked && (globalControl.systemLockedByName || globalControl.systemLockedAt) && (
                <div className="text-[11px] font-medium text-red-700">
                  สั่งปิดล่าสุดโดย: <strong>{globalControl.systemLockedByName || 'ผู้ดูแลระบบ'}</strong>
                  {globalControl.systemLockedAt ? ` · เมื่อ ${formatDateTimeTh(globalControl.systemLockedAt)}` : ''}
                </div>
              )}
            </div>

            <div className="flex flex-col items-stretch sm:items-end gap-2">
              {globalControl.systemLocked ? (
                <button
                  type="button"
                  disabled={busyKey === 'global_system_lock' || !canToggleSystemLock}
                  onClick={() => void handleSetSystemLocked(false)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Unlock className="h-4 w-4" />
                  {busyKey === 'global_system_lock' ? 'กำลังเปิดระบบ...' : 'เปิดระบบให้ทุกคนใช้งานทันที'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === 'global_system_lock' || !canToggleSystemLock}
                  onClick={() => setConfirmSystemLockOpen(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-red-700 disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" />
                  {busyKey === 'global_system_lock' ? 'กำลังปิดล็อกระบบ...' : 'สั่งปิดล็อกทั้งระบบทันที'}
                </button>
              )}
              {!canToggleSystemLock && (
                <span className="text-[11px] font-medium text-amber-800">
                  สิทธิ์แอดมินรองของคุณไม่ได้เปิดให้สั่งเปิด/ปิดล็อกทั้งระบบ
                </span>
              )}
            </div>
          </div>

          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">ข้อความด่วน:</span>
              {SYSTEM_LOCK_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={!canToggleSystemLock}
                  onClick={() => setSystemLockReasonDraft(preset)}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#0F4C81] hover:text-[#0F4C81] disabled:opacity-50"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                disabled={!canToggleSystemLock}
                value={systemLockReasonDraft}
                onChange={(e) => setSystemLockReasonDraft(e.target.value)}
                maxLength={300}
                placeholder="กรอกข้อความแจ้งนักเรียนและผู้ปกครองขณะปิดล็อกระบบ..."
                className="min-h-[38px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-[#0F4C81] disabled:bg-slate-100"
              />
              {globalControl.systemLocked && canToggleSystemLock && (
                <button
                  type="button"
                  disabled={busyKey === 'global_system_lock'}
                  onClick={() => void handleSetSystemLocked(true)}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  อัปเดตข้อความล็อก
                </button>
              )}
            </div>
          </div>

          {confirmSystemLockOpen && !globalControl.systemLocked && (
            <div className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-bold text-red-900">
                    ยืนยันการสั่งปิดล็อกทั้งระบบทันทีใช่หรือไม่?
                  </div>
                  <div className="text-red-800">
                    นักเรียนและผู้ปกครองที่ออนไลน์อยู่จะเห็นหน้าจอล็อกทันที และเกมที่เปิดอยู่จะถูกปิดอัตโนมัติ (แอดมินยังใช้งานได้ปกติ)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSystemLockOpen(false)}
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'global_system_lock'}
                    onClick={() => void handleSetSystemLocked(true)}
                    className="min-h-[36px] rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    ยืนยันปิดล็อกทั้งระบบ
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {!canManageLiveControl && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            หมายเหตุ: สิทธิ์แอดมินรองของคุณไม่ได้เปิดให้แก้ไขการควบคุมผู้ใช้สดรายบุคคล / ปิดเกม / ส่งประกาศด่วน (ดูสถานะได้เท่านั้น)
          </div>
        )}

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

        {/* Force Refresh Student Screens Broadcast + Auto-Update Status */}
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-2xl space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-950">
                <RefreshCw className="h-4 w-4 text-indigo-700" />
                <span>สั่งรีเฟรชหน้าจอนักเรียนทุกคนรับโปรแกรมอัปเดต (Force Refresh Broadcast)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                สั่งล้างแคช PWA และโหลดหน้าจอใหม่ให้เครื่องนักเรียน/ผู้ปกครองทุกคนแบบเรียลไทม์ (ไม่ส่งผลกับหน้าจอแอดมิน) พร้อมระบบตรวจจับเวอร์ชันใหม่อัตโนมัติเมื่อสลับแท็บหรือทุก 3 นาที
              </p>
              {globalControl.forceRefreshSeq > 0 && globalControl.forceRefreshTriggeredAt && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-indigo-800 tabular-nums">
                  <span>
                    ส่งคำสั่งรีเฟรชล่าสุด: <strong>{formatDateTimeTh(globalControl.forceRefreshTriggeredAt)}</strong>
                  </span>
                  <span>
                    โหมด:{' '}
                    <strong>
                      {globalControl.forceRefreshMode === 'immediate_all'
                        ? 'ด่วนทันทีทุกหน้าจอ'
                        : 'ปลอดภัย (รอส่งข้อสอบก่อน)'}
                    </strong>
                  </span>
                  {globalControl.forceRefreshByName && (
                    <span>โดย: {globalControl.forceRefreshByName}</span>
                  )}
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {canManageLiveControl && !confirmForceRefreshOpen && (
                <button
                  type="button"
                  disabled={busyKey === 'global_force_refresh'}
                  onClick={() => setConfirmForceRefreshOpen(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-800 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  สั่งรีเฟรชหน้าจอนักเรียนทุกคน
                </button>
              )}
            </div>
          </div>

          {canManageLiveControl && (
            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:col-span-7">
                <button
                  type="button"
                  onClick={() => setForceRefreshModeDraft('safe_after_exam')}
                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition ${
                    forceRefreshModeDraft === 'safe_after_exam'
                      ? 'border-indigo-500 bg-white ring-1 ring-indigo-500'
                      : 'border-slate-200 bg-white/70 hover:bg-white'
                  }`}
                >
                  <ShieldCheck
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      forceRefreshModeDraft === 'safe_after_exam'
                        ? 'text-indigo-700'
                        : 'text-slate-400'
                    }`}
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      ปลอดภัย: รอส่งข้อสอบก่อน (แนะนำ)
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      หน้าปกติรีเฟรชทันทีใน 5 วิ · คนกำลังทำข้อสอบจะรีเฟรชให้อัตโนมัติทันทีหลังส่งข้อสอบ
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setForceRefreshModeDraft('immediate_all')}
                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition ${
                    forceRefreshModeDraft === 'immediate_all'
                      ? 'border-rose-500 bg-white ring-1 ring-rose-500'
                      : 'border-slate-200 bg-white/70 hover:bg-white'
                  }`}
                >
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      forceRefreshModeDraft === 'immediate_all'
                        ? 'text-rose-600'
                        : 'text-slate-400'
                    }`}
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      ด่วนพิเศษ: รีเฟรชทันทีทุกหน้าจอ
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      นับถอยหลัง 5 วิแล้วล้างแคชรีเฟรชทุกหน้าจอนักเรียน/ผู้ปกครองทันที (รวมหน้าสอบ)
                    </div>
                  </div>
                </button>
              </div>

              <div className="lg:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-700">
                  ข้อความสั้นแจ้งอัปเดตบนหน้าจอนักเรียน
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={forceRefreshReasonDraft}
                  onChange={(e) => setForceRefreshReasonDraft(e.target.value)}
                  placeholder="เช่น อัปเดตฟีเจอร์และคลังโจทย์ใหม่..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-600"
                />
              </div>
            </div>
          )}

          {canManageLiveControl && confirmForceRefreshOpen && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-300 bg-white px-3.5 py-2.5">
              <div className="text-xs text-slate-800">
                ยืนยันส่งคำสั่งล้างแคชและรีเฟรชหน้าจอนักเรียนทุกคนด้วยโหมด{' '}
                <strong
                  className={
                    forceRefreshModeDraft === 'immediate_all' ? 'text-rose-700' : 'text-indigo-800'
                  }
                >
                  {forceRefreshModeDraft === 'immediate_all'
                    ? 'ด่วนพิเศษ (รีเฟรชทันทีทุกหน้าจอ)'
                    : 'ปลอดภัย (รอส่งข้อสอบก่อน)'}
                </strong>{' '}
                ใช่หรือไม่?
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmForceRefreshOpen(false)}
                  className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'global_force_refresh'}
                  onClick={() => void handleBroadcastForceRefresh()}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50 ${
                    forceRefreshModeDraft === 'immediate_all'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-indigo-700 hover:bg-indigo-800'
                  }`}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      busyKey === 'global_force_refresh' ? 'animate-spin' : ''
                    }`}
                  />
                  {busyKey === 'global_force_refresh'
                    ? 'กำลังส่งคำสั่ง...'
                    : 'ยืนยันส่งคำสั่งรีเฟรชทันที'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Mandatory Math Foundation Global Policy Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
            mathMandatoryOn
              ? 'border-[#0F4C81]/30 bg-sky-50/70'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
              <Calculator className="h-4 w-4 text-[#0F4C81]" />
              <span>ด่านบังคับ: ทุกคนต้องผ่าน "คณิตสนุกปูพื้นฐาน" (3 ห้องทดลอง + 5 ด่าน) ก่อนเข้าเกมและห้องสอบ</span>
            </div>
            <p className="text-[11px] text-slate-600 tabular-nums">
              สถานะนักเรียนทั้งหมด: ผ่านหรือปลดล็อกแล้ว{' '}
              <strong className="text-[#0F4C81]">
                {mathPassedStudentsCount} / {studentUsers.length} คน
              </strong>{' '}
              · นักเรียนที่ยังไม่ผ่านจะถูกพามาเรียนคณิตสนุกปูพื้นฐานก่อนโดยอัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            disabled={busyKey === 'global_math_mandatory'}
            onClick={() => void handleToggleGlobalMathMandatory()}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
              mathMandatoryOn
                ? 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {mathMandatoryOn ? (
              <>
                <ToggleRight className="h-4 w-4" />
                บังคับทุกคน (เปิดอยู่)
              </>
            ) : (
              <>
                <ToggleLeft className="h-4 w-4" />
                ปิดการบังคับอยู่ (กดเพื่อเปิด)
              </>
            )}
          </button>
        </div>

        {/* Mandatory English Foundation Global Policy Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
            englishMandatoryOn
              ? 'border-[#0F4C81]/30 bg-sky-50/70'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
              <Languages className="h-4 w-4 text-[#0F4C81]" />
              <span>ด่านบังคับ: ทุกคนต้องผ่าน "อังกฤษสนุกปูพื้นฐาน" (3 ห้องทดลอง + 5 ด่าน) ก่อนเข้าเกมและห้องสอบ</span>
            </div>
            <p className="text-[11px] text-slate-600 tabular-nums">
              สถานะนักเรียนทั้งหมด: ผ่านหรือปลดล็อกแล้ว{' '}
              <strong className="text-[#0F4C81]">
                {englishPassedStudentsCount} / {studentUsers.length} คน
              </strong>{' '}
              · นักเรียนที่ยังไม่ผ่านจะถูกพามาเรียนอังกฤษสนุกปูพื้นฐานก่อนโดยอัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            disabled={busyKey === 'global_english_mandatory'}
            onClick={() => void handleToggleGlobalEnglishMandatory()}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
              englishMandatoryOn
                ? 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {englishMandatoryOn ? (
              <>
                <ToggleRight className="h-4 w-4" />
                บังคับทุกคน (เปิดอยู่)
              </>
            ) : (
              <>
                <ToggleLeft className="h-4 w-4" />
                ปิดการบังคับอยู่ (กดเพื่อเปิด)
              </>
            )}
          </button>
        </div>

        {/* Mandatory Science Foundation Global Policy Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
            scienceMandatoryOn
              ? 'border-emerald-600/30 bg-emerald-50/70'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
              <FlaskConical className="h-4 w-4 text-emerald-700" />
              <span>ด่านบังคับ: ทุกคนต้องผ่าน "วิทย์สนุกปูพื้นฐาน" (3 ห้องทดลอง + 5 ด่าน) ก่อนเข้าเกมและห้องสอบ</span>
            </div>
            <p className="text-[11px] text-slate-600 tabular-nums">
              สถานะนักเรียนทั้งหมด: ผ่านหรือปลดล็อกแล้ว{' '}
              <strong className="text-emerald-700">
                {sciencePassedStudentsCount} / {studentUsers.length} คน
              </strong>{' '}
              · นักเรียนที่ยังไม่ผ่านจะถูกพามาเรียนวิทย์สนุกปูพื้นฐานก่อนโดยอัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            disabled={busyKey === 'global_science_mandatory'}
            onClick={() => void handleToggleGlobalScienceMandatory()}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition whitespace-nowrap ${
              scienceMandatoryOn
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {scienceMandatoryOn ? (
              <>
                <ToggleRight className="h-4 w-4" />
                บังคับทุกคน (เปิดอยู่)
              </>
            ) : (
              <>
                <ToggleLeft className="h-4 w-4" />
                ปิดการบังคับอยู่ (กดเพื่อเปิด)
              </>
            )}
          </button>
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
                        <div className="space-y-1">
                          <div>
                            {!ctrl.gameArenaEnabled ? (
                              <span className="font-semibold text-red-700">ปิดลานเกมทั้งหมด</span>
                            ) : ctrl.useCustomGameAccess ? (
                              <span className="font-semibold text-sky-800">
                                กำหนดเอง {customEnabledCount}/{GAME_MODE_TOGGLE_KEYS.length} โหมด
                              </span>
                            ) : (
                              <span className="text-slate-600">ใช้ค่ามาตรฐานกลางของระบบ</span>
                            )}
                          </div>
                          {ctrl.gameGoal.enabled ? (
                            <div className="space-y-0.5 text-[11px] text-slate-600 tabular-nums">
                              <div className="font-semibold text-emerald-800">
                                เป้าหมายเปิดอยู่:{' '}
                                {[
                                  ctrl.gameGoal.requireExamQuestionsBeforeGame > 0
                                    ? `สอบก่อน ${ctrl.gameGoal.requireExamQuestionsBeforeGame} ข้อ`
                                    : null,
                                  ctrl.gameGoal.dailyMaxRounds > 0
                                    ? `จำกัด ${ctrl.gameGoal.dailyMaxRounds} รอบ/วัน`
                                    : null,
                                  ctrl.gameGoal.dailyMaxMinutes > 0
                                    ? `จำกัด ${ctrl.gameGoal.dailyMaxMinutes} นาที/วัน`
                                    : null,
                                  ctrl.gameGoal.targetRounds > 0
                                    ? `ภารกิจ ${ctrl.gameGoal.targetRounds} รอบ (≥${ctrl.gameGoal.targetMinAccuracyPct}%)`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'เปิดใช้เป้าหมาย'}
                              </div>
                              {todayProgressMap[u.id] && (
                                <div className="text-slate-500">
                                  วันนี้: สอบ {todayProgressMap[u.id].examQuestionsToday} ข้อ · เล่น{' '}
                                  {todayProgressMap[u.id].gameRoundsToday} รอบ (
                                  {Math.round(todayProgressMap[u.id].gameActiveSecToday / 60)} นาที)
                                  {ctrl.gameGoal.targetRounds > 0
                                    ? ` · ผ่านเป้า ${todayProgressMap[u.id].qualifyingGoalRoundsToday}/${ctrl.gameGoal.targetRounds}`
                                    : ''}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400">ยังไม่ได้ตั้งเป้าหมายเกมรายวัน</div>
                          )}
                          {u.role === 'STUDENT' &&
                            (() => {
                              const mp =
                                mathProgressMap[u.id] ?? createDefaultMathFoundationProgress(u.id);
                              const mg = evaluateMathFoundationGate({
                                role: u.role,
                                progress: mp,
                                mandatoryEnabled: mathMandatoryOn,
                              });
                              return (
                                <div className="text-[11px] tabular-nums">
                                  <span
                                    className={
                                      mg.isPassed || mp.adminBypassed
                                        ? 'font-semibold text-emerald-700'
                                        : 'font-semibold text-[#0F4C81]'
                                    }
                                  >
                                    คณิตปูพื้นฐาน:{' '}
                                    {mg.isPassed
                                      ? `ผ่านครบถาวร ${mg.totalPassedUnits}/${mg.totalRequiredUnits} ✓ (ไม่รีเซ็ตตามวัน)`
                                      : mp.adminBypassed
                                        ? `ปลดล็อกพิเศษ (${mg.totalPassedUnits}/${mg.totalRequiredUnits})`
                                        : `กำลังเรียน ${mg.totalPassedUnits}/${mg.totalRequiredUnits} (แล็บ ${mg.labsPassedCount}/3 · ด่าน ${mg.stagesPassedCount}/5)`}
                                  </span>
                                </div>
                              );
                            })()}
                          {u.role === 'STUDENT' &&
                            (() => {
                              const ep =
                                englishProgressMap[u.id] ??
                                createDefaultEnglishFoundationProgress(u.id);
                              const eg = evaluateEnglishFoundationGate({
                                role: u.role,
                                progress: ep,
                                mandatoryEnabled: englishMandatoryOn,
                              });
                              return (
                                <div className="text-[11px] tabular-nums">
                                  <span
                                    className={
                                      eg.isPassed || ep.adminBypassed
                                        ? 'font-semibold text-emerald-700'
                                        : 'font-semibold text-teal-800'
                                    }
                                  >
                                    อังกฤษปูพื้นฐาน:{' '}
                                    {eg.isPassed
                                      ? `ผ่านครบถาวร ${eg.totalPassedUnits}/${eg.totalRequiredUnits} ✓ (ไม่รีเซ็ตตามวัน)`
                                      : ep.adminBypassed
                                        ? `ปลดล็อกพิเศษ (${eg.totalPassedUnits}/${eg.totalRequiredUnits})`
                                        : `กำลังเรียน ${eg.totalPassedUnits}/${eg.totalRequiredUnits} (แล็บ ${eg.labsPassedCount}/3 · ด่าน ${eg.stagesPassedCount}/5)`}
                                  </span>
                                </div>
                              );
                            })()}
                          {u.role === 'STUDENT' &&
                            (() => {
                              const sp =
                                scienceProgressMap[u.id] ??
                                createDefaultScienceFoundationProgress(u.id);
                              const sg = evaluateScienceFoundationGate({
                                role: u.role,
                                progress: sp,
                                mandatoryEnabled: scienceMandatoryOn,
                              });
                              return (
                                <div className="text-[11px] tabular-nums">
                                  <span
                                    className={
                                      sg.isPassed || sp.adminBypassed
                                        ? 'font-semibold text-emerald-700'
                                        : 'font-semibold text-emerald-800'
                                    }
                                  >
                                    วิทย์ปูพื้นฐาน:{' '}
                                    {sg.isPassed
                                      ? `ผ่านครบถาวร ${sg.totalPassedUnits}/${sg.totalRequiredUnits} ✓ (ไม่รีเซ็ตตามวัน)`
                                      : sp.adminBypassed
                                        ? `ปลดล็อกพิเศษ (${sg.totalPassedUnits}/${sg.totalRequiredUnits})`
                                        : `กำลังเรียน ${sg.totalPassedUnits}/${sg.totalRequiredUnits} (แล็บ ${sg.labsPassedCount}/3 · ด่าน ${sg.stagesPassedCount}/5)`}
                                  </span>
                                </div>
                              );
                            })()}
                        </div>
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
                            onClick={() => openGameGoalModal(u)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                          >
                            <Target className="h-3.5 w-3.5" />
                            เป้าหมายเกม
                          </button>

                          {u.role === 'STUDENT' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setMathInspectUser(u)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100 whitespace-nowrap"
                              >
                                <Calculator className="h-3.5 w-3.5" />
                                คณิตพื้นฐาน
                              </button>
                              <button
                                type="button"
                                onClick={() => setEnglishInspectUser(u)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
                              >
                                <Languages className="h-3.5 w-3.5" />
                                อังกฤษพื้นฐาน
                              </button>
                              <button
                                type="button"
                                onClick={() => setScienceInspectUser(u)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                              >
                                <FlaskConical className="h-3.5 w-3.5" />
                                วิทย์พื้นฐาน
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => openGamePermModal(u)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100 whitespace-nowrap"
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

      {/* ==================== MODAL 5: PER-USER GAME GOALS & DAILY QUOTA ==================== */}
      {gameGoalTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Target className="h-5 w-5 text-emerald-700" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    ตั้งเป้าหมายและโควตาการเล่นเกม — {gameGoalTargetUser.displayName}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    @{gameGoalTargetUser.username} · มีผลกับหน้าลานเกมของนักเรียนทันที (รีเซ็ตรายวันเวลา 00:00 น.)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGameGoalTargetUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Master Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    เปิดใช้ระบบเป้าหมายและโควตาเกมรายวัน
                  </div>
                  <div className="text-[11px] text-slate-600">
                    ควบคุมเงื่อนไขทำข้อสอบก่อนเล่น โควตาต่อวัน และภารกิจโบนัสเฉพาะบัญชีนี้
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setGameGoalDraft((prev) => ({ ...prev, enabled: !prev.enabled }))
                  }
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap ${
                    gameGoalDraft.enabled
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-slate-300 text-slate-800 hover:bg-slate-400'
                  }`}
                >
                  {gameGoalDraft.enabled ? (
                    <>
                      <ToggleRight className="h-4 w-4" /> เปิดใช้งานอยู่
                    </>
                  ) : (
                    <>
                      <ToggleLeft className="h-4 w-4" /> ปิดอยู่
                    </>
                  )}
                </button>
              </div>

              {/* Quick Presets */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">เลือกแผนเป้าหมายสำเร็จรูป</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      setGameGoalDraft({
                        enabled: true,
                        requireExamQuestionsBeforeGame: 8,
                        dailyMaxRounds: 3,
                        dailyMaxMinutes: 20,
                        targetRounds: 2,
                        targetMinAccuracyPct: 65,
                        focusModes: ['match', 'bomb', 'bosses'],
                        bonusCoins: 80,
                        noteTh:
                          'เน้นปูพื้นฐานคณิตศาสตร์ก่อนครับ! ทำข้อสอบวันละ 8 ข้อ แล้วฝึกเกมจับคู่สูตร เช็กข้อลวง หรือปราบบอส ให้แม่นเกิน 65% รับโบนัส +80 เหรียญ',
                      })
                    }
                    className="rounded-xl border border-indigo-300 bg-indigo-50/70 p-3 text-left transition hover:border-indigo-500 hover:bg-indigo-50"
                  >
                    <div className="text-xs font-bold text-indigo-950">
                      โหมดปูพื้นฐานคณิต (Math First · แนะนำสำหรับเด็กอ่อนคณิต)
                    </div>
                    <div className="mt-1 text-[11px] text-indigo-800 tabular-nums">
                      สอบก่อน 8 ข้อ · โควตา 3 รอบ/20 นาที · เน้นเกมไม่เร่งเวลา (≥65%) · +80 เหรียญ
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGameGoalDraft({
                        enabled: true,
                        requireExamQuestionsBeforeGame: 10,
                        dailyMaxRounds: 5,
                        dailyMaxMinutes: 30,
                        targetRounds: 2,
                        targetMinAccuracyPct: 70,
                        focusModes: [],
                        bonusCoins: 80,
                        noteTh: 'ทำข้อสอบครบ 10 ข้อแล้วค่อยพักเล่นเกม และตั้งใจทำให้แม่นเกิน 70% นะครับ',
                      })
                    }
                    className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-left transition hover:border-emerald-400 hover:bg-emerald-50"
                  >
                    <div className="text-xs font-bold text-emerald-950">สมดุลเรียน-เล่น</div>
                    <div className="mt-1 text-[11px] text-emerald-800 tabular-nums">
                      สอบก่อน 10 ข้อ · โควตา 5 รอบ/30 นาที · เป้า 2 รอบ (≥70%)
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGameGoalDraft({
                        enabled: true,
                        requireExamQuestionsBeforeGame: 20,
                        dailyMaxRounds: 3,
                        dailyMaxMinutes: 20,
                        targetRounds: 2,
                        targetMinAccuracyPct: 80,
                        focusModes: ['bosses', 'tower', 'match', 'bomb', 'blitz'],
                        bonusCoins: 120,
                        noteTh: 'ช่วงโค้งสุดท้ายก่อนสอบ ทำข้อสอบวันละ 20 ข้อก่อน แล้วค่อยทบทวนในเกมโหมดติวสอบครับ',
                      })
                    }
                    className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-left transition hover:border-sky-400 hover:bg-sky-50"
                  >
                    <div className="text-xs font-bold text-sky-950">โหมดติวเข้มก่อนสอบ</div>
                    <div className="mt-1 text-[11px] text-sky-800 tabular-nums">
                      สอบก่อน 20 ข้อ · โควตา 3 รอบ/20 นาที · เป้า 2 รอบ (≥80%)
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGameGoalDraft({
                        ...DEFAULT_USER_GAME_GOAL,
                        enabled: false,
                        focusModes: [],
                      })
                    }
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-slate-300 hover:bg-slate-100"
                  >
                    <div className="text-xs font-bold text-slate-900">ไม่จำกัด (ปิดเป้าหมาย)</div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      เข้าลานเกมได้อิสระตามสิทธิ์โหมดเกมปกติ ไม่จำกัดรอบและเวลา
                    </div>
                  </button>
                </div>
              </div>

              {gameGoalDraft.enabled && (
                <div className="space-y-5">
                  {/* Section 1: Study-before-Play Gate */}
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">
                        1. เงื่อนไขทำข้อสอบก่อนเข้าลานเกม (Study-before-Play)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        นักเรียนต้องตอบข้อสอบ/แบบฝึกหัดจริงในวันนี้ให้ครบตามจำนวน จึงจะปลดล็อกเข้าเล่นเกมได้ (ตั้ง 0 = ไม่บังคับ)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                        ต้องทำข้อสอบวันนี้ครบ
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={gameGoalDraft.requireExamQuestionsBeforeGame}
                          onChange={(e) =>
                            setGameGoalDraft((prev) => ({
                              ...prev,
                              requireExamQuestionsBeforeGame: Math.max(
                                0,
                                Math.min(100, Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                        />
                        ข้อ
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[0, 5, 10, 15, 20].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              setGameGoalDraft((prev) => ({
                                ...prev,
                                requireExamQuestionsBeforeGame: val,
                              }))
                            }
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                              gameGoalDraft.requireExamQuestionsBeforeGame === val
                                ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {val === 0 ? 'ไม่บังคับ' : `${val} ข้อ`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Daily Game Quota */}
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">
                        2. โควตาการเล่นเกมสูงสุดต่อวัน (Daily Quota)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        เมื่อเล่นครบจำนวนรอบหรือครบเวลาที่กำหนด ลานเกมจะล็อกอัตโนมัติจนถึงวันถัดไป (ตั้ง 0 = ไม่จำกัด)
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <label className="block text-[11px] font-bold text-slate-700">
                          จำกัดจำนวนรอบต่อวัน (0–50 รอบ)
                        </label>
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={gameGoalDraft.dailyMaxRounds}
                            onChange={(e) =>
                              setGameGoalDraft((prev) => ({
                                ...prev,
                                dailyMaxRounds: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                          />
                          <span className="text-xs text-slate-600">
                            {gameGoalDraft.dailyMaxRounds === 0 ? 'ไม่จำกัดรอบ' : 'รอบ / วัน'}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <label className="block text-[11px] font-bold text-slate-700">
                          จำกัดเวลาเล่นรวมต่อวัน (0–240 นาที)
                        </label>
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={240}
                            value={gameGoalDraft.dailyMaxMinutes}
                            onChange={(e) =>
                              setGameGoalDraft((prev) => ({
                                ...prev,
                                dailyMaxMinutes: Math.max(0, Math.min(240, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                          />
                          <span className="text-xs text-slate-600">
                            {gameGoalDraft.dailyMaxMinutes === 0 ? 'ไม่จำกัดเวลา' : 'นาที / วัน'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Personal Daily Game Mission & Bonus */}
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">
                        3. เป้าหมายภารกิจเกมรายวันและรางวัลโบนัส
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        กำหนดจำนวนรอบที่ต้องเล่นให้ผ่านเกณฑ์ความแม่นยำในแต่ละวัน เมื่อทำสำเร็จจะกดรับเหรียญโบนัสได้ 1 ครั้ง/วัน (ตั้ง 0 รอบ = ไม่มีภารกิจ)
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <label className="block text-[11px] font-bold text-slate-700">
                          เป้าหมายผ่านกี่รอบ/วัน
                        </label>
                        <div className="mt-1.5 flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={gameGoalDraft.targetRounds}
                            onChange={(e) =>
                              setGameGoalDraft((prev) => ({
                                ...prev,
                                targetRounds: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                          />
                          <span className="text-xs text-slate-600">รอบ</span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <label className="block text-[11px] font-bold text-slate-700">
                          ความแม่นยำขั้นต่ำต่อรอบ
                        </label>
                        <div className="mt-1.5 flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={5}
                            value={gameGoalDraft.targetMinAccuracyPct}
                            onChange={(e) =>
                              setGameGoalDraft((prev) => ({
                                ...prev,
                                targetMinAccuracyPct: Math.max(
                                  0,
                                  Math.min(100, Number(e.target.value) || 0)
                                ),
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                          />
                          <span className="text-xs text-slate-600">%</span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <label className="block text-[11px] font-bold text-slate-700">
                          เหรียญโบนัสเมื่อทำสำเร็จ
                        </label>
                        <div className="mt-1.5 flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            max={300}
                            step={10}
                            value={gameGoalDraft.bonusCoins}
                            onChange={(e) =>
                              setGameGoalDraft((prev) => ({
                                ...prev,
                                bonusCoins: Math.max(0, Math.min(300, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
                          />
                          <span className="text-xs text-slate-600">เหรียญ</span>
                        </div>
                      </div>
                    </div>

                    {gameGoalDraft.targetRounds > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-700">
                            โหมดเกมที่นับเข้าภารกิจ ({gameGoalDraft.focusModes.length === 0 ? 'ทุกโหมดเกม' : `เลือกไว้ ${gameGoalDraft.focusModes.length} โหมด`})
                          </span>
                          {gameGoalDraft.focusModes.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setGameGoalDraft((prev) => ({ ...prev, focusModes: [] }))
                              }
                              className="text-[11px] font-semibold text-sky-700 hover:underline"
                            >
                              ล้างเป็นทุกโหมด
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {GAME_MODE_TOGGLE_CATALOG.map((item) => {
                            const selected = gameGoalDraft.focusModes.includes(item.key);
                            return (
                              <button
                                key={item.key}
                                type="button"
                                onClick={() => toggleGoalFocusMode(item.key)}
                                className={`rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold transition ${
                                  selected
                                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                <div className="truncate">{item.shortLabelTh}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-700">
                        ข้อความให้กำลังใจ / คำแนะนำจากผู้ปกครองหรือครู (ไม่บังคับ)
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={gameGoalDraft.noteTh}
                        onChange={(e) =>
                          setGameGoalDraft((prev) => ({ ...prev, noteTh: e.target.value }))
                        }
                        placeholder="เช่น ทำข้อสอบเสร็จ 10 ข้อแล้วเล่นเกมให้แม่นเกิน 70% รับโบนัสไปเลยครับ!"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setGameGoalTargetUser(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={busyKey === `goal_${gameGoalTargetUser.id}`}
                onClick={() => void handleSaveUserGameGoal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                บันทึกเป้าหมายเกมทันที
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 6: MATH FOUNDATION 5-TOPIC PROGRESS & OVERRIDE ==================== */}
      {mathInspectUser &&
        (() => {
          const mp =
            mathProgressMap[mathInspectUser.id] ??
            createDefaultMathFoundationProgress(mathInspectUser.id);
          const mg = evaluateMathFoundationGate({
            role: mathInspectUser.role,
            progress: mp,
            mandatoryEnabled: mathMandatoryOn,
          });
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
              <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      พัฒนาการคณิตสนุกปูพื้นฐาน — {mathInspectUser.displayName}
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      @{mathInspectUser.username} · ปลดล็อกถาวร {mg.totalPassedUnits}/{mg.totalRequiredUnits} ด่าน ({mg.overallPercent}%) · วันนี้ {mg.totalTodayUnits}/{mg.totalRequiredUnits}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMathInspectUser(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                  {/* 3 Visual Labs */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900">
                      ส่วนที่ 1: ห้องทดลองคณิตภาพ (ปลดล็อกถาวร {mg.labsPassedCount}/3 · วันนี้ {mg.labsTodayCount}/3)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {MATH_VISUAL_LABS.map((lab) => {
                        const rec = mp.labs[lab.id];
                        return (
                          <div
                            key={lab.id}
                            className={`rounded-xl border p-3 ${
                              rec?.passed
                                ? 'border-emerald-200 bg-emerald-50/70'
                                : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div className="font-bold text-slate-900">{lab.shortTitleTh}</div>
                            <div
                              className={`mt-1 text-[11px] font-semibold ${
                                rec?.passed ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {rec?.passed ? 'ผ่านครบ 3 ภารกิจ ✓' : 'ยังไม่ผ่าน'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 5 Quest Stages Breakdown */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900">
                      ส่วนที่ 2: บันไดไต่ระดับ 5 บทหลัก (ปลดล็อกถาวร {mg.stagesPassedCount}/5 · วันนี้ {mg.stagesTodayCount}/5)
                    </div>
                    <div className="space-y-2">
                      {MATH_QUEST_STAGES.map((st) => {
                        const rec = mp.stages[st.id];
                        return (
                          <div
                            key={st.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                          >
                            <div>
                              <div className="font-bold text-slate-900">{st.titleTh}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                คะแนนสูงสุด {rec?.bestScore ?? 0}/5 · ฝึก {rec?.attempts ?? 0} ครั้ง · ขอคำใบ้รวม {rec?.hintsUsedTotal ?? 0} ครั้ง
                              </div>
                            </div>
                            <span
                              className={`font-bold ${
                                rec?.passed ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {rec?.passed ? 'ผ่านแล้ว ✓' : 'ต้องฝึกเพิ่ม'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Admin Override Controls */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                    <div className="font-bold text-slate-900">เครื่องมือจัดการของผู้ดูแลระบบ</div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!mp.adminBypassed ? (
                        <button
                          type="button"
                          disabled={busyKey === `math_bypass_${mathInspectUser.id}`}
                          onClick={() => void handleAdminMathAction(mathInspectUser, 'bypass')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          อนุมัติปลดล็อกข้ามด่าน (Bypass)
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === `math_unbypass_${mathInspectUser.id}`}
                          onClick={() => void handleAdminMathAction(mathInspectUser, 'unbypass')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          ยกเลิกการข้ามด่าน (กลับไปบังคับ)
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyKey === `math_reset_${mathInspectUser.id}`}
                        onClick={() => void handleAdminMathAction(mathInspectUser, 'reset')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        รีเซ็ตให้เรียนใหม่ทั้งหมด
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end border-t border-slate-100 px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setMathInspectUser(null)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ปิดหน้าต่าง
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* ==================== MODAL 7: ENGLISH FOUNDATION 5-TOPIC PROGRESS & OVERRIDE ==================== */}
      {englishInspectUser &&
        (() => {
          const ep =
            englishProgressMap[englishInspectUser.id] ??
            createDefaultEnglishFoundationProgress(englishInspectUser.id);
          const eg = evaluateEnglishFoundationGate({
            role: englishInspectUser.role,
            progress: ep,
            mandatoryEnabled: englishMandatoryOn,
          });
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
              <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      พัฒนาการอังกฤษสนุกปูพื้นฐาน — {englishInspectUser.displayName}
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      @{englishInspectUser.username} · ปลดล็อกถาวร {eg.totalPassedUnits}/{eg.totalRequiredUnits} ด่าน ({eg.overallPercent}%) · วันนี้ {eg.totalTodayUnits}/{eg.totalRequiredUnits}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEnglishInspectUser(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                  {/* 3 Visual Labs */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900">
                      ส่วนที่ 1: ห้องทดลองอังกฤษภาพ (ปลดล็อกถาวร {eg.labsPassedCount}/3 · วันนี้ {eg.labsTodayCount}/3)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {ENGLISH_VISUAL_LABS.map((lab) => {
                        const rec = ep.labs[lab.id];
                        return (
                          <div
                            key={lab.id}
                            className={`rounded-xl border p-3 ${
                              rec?.passed
                                ? 'border-emerald-200 bg-emerald-50/70'
                                : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div className="font-bold text-slate-900">{lab.shortTitleTh}</div>
                            <div
                              className={`mt-1 text-[11px] font-semibold ${
                                rec?.passed ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {rec?.passed ? 'ผ่านครบ 3 ภารกิจ ✓' : 'ยังไม่ผ่าน'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 5 Quest Stages Breakdown */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900">
                      ส่วนที่ 2: บันไดไต่ระดับอังกฤษ 5 บทหลัก (ปลดล็อกถาวร {eg.stagesPassedCount}/5 · วันนี้ {eg.stagesTodayCount}/5)
                    </div>
                    <div className="space-y-2">
                      {ENGLISH_QUEST_STAGES.map((st) => {
                        const rec = ep.stages[st.id];
                        return (
                          <div
                            key={st.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                          >
                            <div>
                              <div className="font-bold text-slate-900">{st.titleTh}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                คะแนนสูงสุด {rec?.bestScore ?? 0}/5 · ฝึก {rec?.attempts ?? 0} ครั้ง · ขอคำใบ้รวม {rec?.hintsUsedTotal ?? 0} ครั้ง
                              </div>
                            </div>
                            <span
                              className={`font-bold ${
                                rec?.passed ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {rec?.passed ? 'ผ่านแล้ว ✓' : 'ต้องฝึกเพิ่ม'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Admin Override Controls */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                    <div className="font-bold text-slate-900">เครื่องมือจัดการของผู้ดูแลระบบ</div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!ep.adminBypassed ? (
                        <button
                          type="button"
                          disabled={busyKey === `english_bypass_${englishInspectUser.id}`}
                          onClick={() => void handleAdminEnglishAction(englishInspectUser, 'bypass')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          อนุมัติปลดล็อกข้ามด่าน (Bypass)
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === `english_unbypass_${englishInspectUser.id}`}
                          onClick={() => void handleAdminEnglishAction(englishInspectUser, 'unbypass')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          ยกเลิกการข้ามด่าน (กลับไปบังคับ)
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyKey === `english_reset_${englishInspectUser.id}`}
                        onClick={() => void handleAdminEnglishAction(englishInspectUser, 'reset')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        รีเซ็ตให้เรียนใหม่ทั้งหมด
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end border-t border-slate-100 px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setEnglishInspectUser(null)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ปิดหน้าต่าง
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* ==================== MODAL 8: SCIENCE FOUNDATION 5-TOPIC PROGRESS & OVERRIDE ==================== */}
      {scienceInspectUser &&
        (() => {
          const sp =
            scienceProgressMap[scienceInspectUser.id] ??
            createDefaultScienceFoundationProgress(scienceInspectUser.id);
          const sg = evaluateScienceFoundationGate({
            role: scienceInspectUser.role,
            progress: sp,
            mandatoryEnabled: scienceMandatoryOn,
          });
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
              <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      พัฒนาการวิทย์สนุกปูพื้นฐาน — {scienceInspectUser.displayName}
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      @{scienceInspectUser.username} · ปลดล็อกถาวร {sg.totalPassedUnits}/{sg.totalRequiredUnits} ด่าน ({sg.overallPercent}%) · วันนี้ {sg.totalTodayUnits}/{sg.totalRequiredUnits}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScienceInspectUser(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                  {/* 3 Visual Labs */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900">
                      ส่วนที่ 1: ห้องทดลองวิทย์ภาพ (ปลดล็อกถาวร {sg.labsPassedCount}/3 · วันนี้ {sg.labsTodayCount}/3)
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {SCIENCE_VISUAL_LABS.map((lab) => {
                        const rec = sp.labs[lab.id];
                        return (
                          <div
                            key={lab.id}
                            className={`rounded-xl border p-3 ${
                              rec?.passed
                                ? 'border-emerald-200 bg-emerald-50/70'
                                : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div className="font-bold text-slate-900">{lab.shortTitleTh}</div>
                            <div
                              className={`mt-1 text-[11px] font-semibold ${
                                rec?.passed ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {rec?.passed ? 'ผ่านครบ 3 ภารกิจ ✓' : 'ยังไม่ผ่าน'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 5 Quest Stages Breakdown */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900">
                      ส่วนที่ 2: บันไดไต่ระดับวิทย์ 5 บทหลัก (ปลดล็อกถาวร {sg.stagesPassedCount}/5 · วันนี้ {sg.stagesTodayCount}/5)
                    </div>
                    <div className="space-y-2">
                      {SCIENCE_QUEST_STAGES.map((st) => {
                        const rec = sp.stages[st.id];
                        return (
                          <div
                            key={st.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                          >
                            <div>
                              <div className="font-bold text-slate-900">{st.titleTh}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                คะแนนสูงสุด {rec?.bestScore ?? 0}/5 · ฝึก {rec?.attempts ?? 0} ครั้ง · ขอคำใบ้รวม {rec?.hintsUsedTotal ?? 0} ครั้ง
                              </div>
                            </div>
                            <span
                              className={`font-bold ${
                                rec?.passed ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {rec?.passed ? 'ผ่านแล้ว ✓' : 'ต้องฝึกเพิ่ม'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Admin Override Controls */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                    <div className="font-bold text-slate-900">เครื่องมือจัดการของผู้ดูแลระบบ</div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!sp.adminBypassed ? (
                        <button
                          type="button"
                          disabled={busyKey === `science_bypass_${scienceInspectUser.id}`}
                          onClick={() => void handleAdminScienceAction(scienceInspectUser, 'bypass')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          อนุมัติปลดล็อกข้ามด่าน (Bypass)
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === `science_unbypass_${scienceInspectUser.id}`}
                          onClick={() => void handleAdminScienceAction(scienceInspectUser, 'unbypass')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          ยกเลิกการข้ามด่าน (กลับไปบังคับ)
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyKey === `science_reset_${scienceInspectUser.id}`}
                        onClick={() => void handleAdminScienceAction(scienceInspectUser, 'reset')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        รีเซ็ตให้เรียนใหม่ทั้งหมด
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end border-t border-slate-100 px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setScienceInspectUser(null)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ปิดหน้าต่าง
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
};
