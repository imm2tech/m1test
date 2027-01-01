import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Download,
  Gamepad2,
  Lock,
  Megaphone,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Unlock,
  UserCog,
} from 'lucide-react';
import { AuthUser } from '../types/auth';
import {
  ALL_OFF_GAME_MODES,
  CORE_EXAM_ONLY_GAME_MODES,
  DEFAULT_ENABLED_GAME_MODES,
  DEFAULT_GRADE_GAME_POLICIES,
  GAME_GRADE_KEYS,
  GAME_MODE_TOGGLE_CATALOG,
  GameGradeKey,
  GameModeToggleKey,
  countEffectiveGameModes,
  countEnabledGameModes,
  gameModesEqual,
  getGradeThaiLabel,
  getRecommendedModesForGrade,
  normalizeEnabledGameModes,
  normalizeGradeGamePolicies,
  resolveGradeGamePacing,
} from '../lib/gameModeToggles';
import {
  AntiGuessingPolicy,
  DEFAULT_ANTI_GUESSING_POLICY,
  OFF_ANTI_GUESSING_POLICY,
  STRICT_ANTI_GUESSING_POLICY,
  detectAntiGuessingPreset,
  normalizeAntiGuessingPolicy,
} from '../lib/antiGuessingGuard';
import {
  GovernanceAnnouncementDto,
  GovernanceSettingsDto,
  StudentCurfewSettingDto,
  StudentCurfewStatusDto,
  DailyPretestScheduleRowDto,
  adminDeleteDailyScheduleApi,
  adminGetCurfewStudentsApi,
  adminGetDailyScheduleApi,
  adminUpsertDailyScheduleApi,
  adminGetCurfewUnlocksApi,
  adminUpdateCurfewStudentApi,
  adminGetSpeedAlertsApi,
  adminResetStudentPretestApi,
  deleteAnnouncementApi,
  downloadAdminCsvExport,
  fetchAllAnnouncementsApi,
  fetchGovernanceStatus,
  lockStudentGradeApi,
  saveAnnouncementApi,
  unlockCurfewApi,
  updateGovernanceSettingsApi,
} from '../lib/governanceClient';
import {
  getSystemSettingsFirestore,
  saveSystemSettingsFirestore,
} from '../lib/firestoreAuthStore';
import { adminSetOfflineAccessCode } from '../lib/offlinePackStore';
import { PretestVenue, formatPretestVenueDetailTh, normalizePretestVenues } from '../lib/gradePolicy';

interface AdminGovernancePanelProps {
  users: AuthUser[];
  onRefreshUsers?: () => void;
}

export const AdminGovernancePanel: React.FC<AdminGovernancePanelProps> = ({
  users,
  onRefreshUsers,
}) => {
  const [settings, setSettings] = useState<GovernanceSettingsDto>({
    m1ExamDateP6: '2027-03-27',
    m1SpecialExamDateP6: '2027-02-27',
    onetExamDateP6: '2027-01-30',
    pretestEnabled: true,
    pretestStartHour: 5,
    pretestPassScore: 14,
    curfewEnabled: true,
    curfewStartHour: 20,
    enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
    gradeGamePolicies: normalizeGradeGamePolicies(DEFAULT_GRADE_GAME_POLICIES),
    antiGuessingPolicy: { ...DEFAULT_ANTI_GUESSING_POLICY },
    updatedAt: '',
  });
  const [gameControlScope, setGameControlScope] = useState<'GLOBAL' | GameGradeKey>('GLOBAL');
  const [announcements, setAnnouncements] = useState<GovernanceAnnouncementDto[]>([]);
  const [speedAlerts, setSpeedAlerts] = useState<
    Array<{
      id: string;
      userId: string;
      sessionId: string;
      mode: string;
      questionId: string;
      elapsedMs: number;
      createdAt: string;
    }>
  >([]);
  const [curfewUnlocks, setCurfewUnlocks] = useState<
    Array<{
      id: string;
      studentUserId: string;
      unlockedByUserId: string;
      unlockedByRole: string;
      bangkokDateKey: string;
      reason: string;
      createdAt: string;
    }>
  >([]);

  const [curfewStudents, setCurfewStudents] = useState<
    Record<string, { setting: StudentCurfewSettingDto; status: StudentCurfewStatusDto }>
  >({});
  const [curfewMasterEnabled, setCurfewMasterEnabled] = useState(true);
  const [curfewDrafts, setCurfewDrafts] = useState<
    Record<string, { startTime: string; endTime: string }>
  >({});

  const [dailySchedule, setDailySchedule] = useState<DailyPretestScheduleRowDto[]>([]);
  const [dailyScheduleDate, setDailyScheduleDate] = useState('');
  const [dailySchedulePreset, setDailySchedulePreset] = useState('all_day');
  const [dailyScheduleHour, setDailyScheduleHour] = useState(5);
  const [dailyScheduleNote, setDailyScheduleNote] = useState('');

  const [pretestVenues, setPretestVenues] = useState<PretestVenue[]>([]);
  const [venueSchool, setVenueSchool] = useState('');
  const [venueExamDate, setVenueExamDate] = useState('');
  const [venueApplyStart, setVenueApplyStart] = useState('');
  const [venueApplyEnd, setVenueApplyEnd] = useState('');

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSeverity, setAnnSeverity] = useState<'info' | 'warning' | 'critical'>('info');

  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [overrideGrade, setOverrideGrade] = useState<'P4' | 'P5' | 'P6'>('P6');

  const [savedGameSettingsJson, setSavedGameSettingsJson] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offlineCode, setOfflineCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const studentUsers = users.filter((u) => u.role === 'STUDENT');

  const loadAll = useCallback(async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const [statusRes, annRes, alertsRes, unlocksRes] = await Promise.all([
        fetchGovernanceStatus('status'),
        fetchAllAnnouncementsApi(),
        adminGetSpeedAlertsApi(),
        adminGetCurfewUnlocksApi(),
      ]);
      const loadedSettings: GovernanceSettingsDto = {
        ...statusRes.gate.settings,
        onetExamDateP6: statusRes.gate.settings.onetExamDateP6 ?? '2027-01-30',
        enabledGameModes: normalizeEnabledGameModes(statusRes.gate.settings.enabledGameModes),
        gradeGamePolicies: normalizeGradeGamePolicies(statusRes.gate.settings.gradeGamePolicies),
        antiGuessingPolicy: normalizeAntiGuessingPolicy(statusRes.gate.settings.antiGuessingPolicy),
      };
      setSettings(loadedSettings);
      setSavedGameSettingsJson(
        JSON.stringify({
          enabledGameModes: loadedSettings.enabledGameModes,
          gradeGamePolicies: loadedSettings.gradeGamePolicies,
        })
      );
      setAnnouncements(annRes.announcements);
      const sysSettings = await getSystemSettingsFirestore().catch(() => null);
      if (sysSettings) setPretestVenues(normalizePretestVenues(sysSettings.pretestVenues ?? []));
      setSpeedAlerts(alertsRes.alerts);
      setCurfewUnlocks(unlocksRes.unlocks);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'โหลดข้อมูลการตั้งค่าระบบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedStudentId && studentUsers.length > 0) {
      setSelectedStudentId(studentUsers[0].id);
    }
  }, [selectedStudentId, studentUsers]);

  const studentIdsKey = studentUsers.map((u) => u.id).join(',');
  const loadCurfewStudents = useCallback(async () => {
    const ids = studentIdsKey ? studentIdsKey.split(',') : [];
    if (ids.length === 0) return;
    try {
      const res = await adminGetCurfewStudentsApi(ids);
      setCurfewMasterEnabled(res.masterEnabled);
      const map: Record<
        string,
        { setting: StudentCurfewSettingDto; status: StudentCurfewStatusDto }
      > = {};
      const drafts: Record<string, { startTime: string; endTime: string }> = {};
      for (const row of res.students) {
        map[row.uid] = { setting: row.setting, status: row.status };
        drafts[row.uid] = { startTime: row.setting.startTime, endTime: row.setting.endTime };
      }
      setCurfewStudents(map);
      setCurfewDrafts(drafts);
    } catch {
      // Panel still usable for other governance settings.
    }
  }, [studentIdsKey]);

  useEffect(() => {
    void loadCurfewStudents();
  }, [loadCurfewStudents]);

  const loadDailySchedule = useCallback(async () => {
    try {
      const res = await adminGetDailyScheduleApi();
      setDailySchedule(res.schedule);
    } catch {
      // Panel still usable for other governance settings.
    }
  }, []);

  useEffect(() => {
    void loadDailySchedule();
  }, [loadDailySchedule]);

  const handleSaveDailySchedule = async () => {
    if (!dailyScheduleDate) {
      setErrorMsg('กรุณาเลือกวันที่ต้องการตั้งเวลา Daily Pretest');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await adminUpsertDailyScheduleApi(dailyScheduleDate, {
        preset: dailySchedulePreset,
        startHour: dailySchedulePreset === 'custom' ? dailyScheduleHour : undefined,
        note: dailyScheduleNote.trim() || undefined,
      });
      await loadDailySchedule();
      setNotice(`ตั้งเวลา Daily Pretest วันที่ ${dailyScheduleDate} เรียบร้อยแล้ว`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ตั้งเวลา Daily Pretest ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDailySchedule = async (date: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await adminDeleteDailyScheduleApi(date);
      await loadDailySchedule();
      setNotice(`ลบตารางวันที่ ${date} แล้ว กลับไปใช้ค่าเริ่มต้นทั้งวันตั้งแต่เช้า`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ลบตาราง Daily Pretest ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCurfewPatch = async (
    uid: string,
    patch: { enabled?: boolean; startTime?: string; endTime?: string; exempt?: boolean }
  ) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await adminUpdateCurfewStudentApi(uid, patch);
      setCurfewStudents((prev) => ({
        ...prev,
        [uid]: { setting: res.setting, status: res.status },
      }));
      setNotice('บันทึกเวลาเคอร์ฟิวรายคนเรียบร้อยแล้ว');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกเวลาเคอร์ฟิวไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCurfewUnlockTonight = async (uid: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await unlockCurfewApi({ studentUserId: uid, reason: 'แอดมินปลดล็อกเคอร์ฟิวคืนนี้' });
      await loadCurfewStudents();
      setNotice('ปลดล็อกเคอร์ฟิวคืนนี้ให้เรียบร้อยแล้ว');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ปลดล็อกเคอร์ฟิวไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const enabledGameModes = normalizeEnabledGameModes(settings.enabledGameModes);
  const gradeGamePolicies = normalizeGradeGamePolicies(settings.gradeGamePolicies);
  const enabledGameModeCount = Object.values(enabledGameModes).filter(Boolean).length;
  const activeGradePolicy =
    gameControlScope === 'GLOBAL' ? null : gradeGamePolicies[gameControlScope];
  const activeScopeModes =
    gameControlScope === 'GLOBAL' ? enabledGameModes : activeGradePolicy!.modes;
  const activeScopeConfiguredCount =
    gameControlScope === 'GLOBAL'
      ? enabledGameModeCount
      : countEnabledGameModes(activeGradePolicy!.modes);
  const activeScopeEffectiveCount =
    gameControlScope === 'GLOBAL'
      ? enabledGameModeCount
      : activeGradePolicy!.enabled
        ? countEffectiveGameModes(enabledGameModes, activeGradePolicy!.modes)
        : 0;
  const activeScopeCeilingBlockedCount =
    gameControlScope !== 'GLOBAL' && activeGradePolicy!.enabled
      ? Math.max(0, activeScopeConfiguredCount - activeScopeEffectiveCount)
      : 0;
  const gameSettingsDirty =
    savedGameSettingsJson !== null &&
    savedGameSettingsJson !==
      JSON.stringify({ enabledGameModes, gradeGamePolicies });
  const antiGuessingPolicy = normalizeAntiGuessingPolicy(settings.antiGuessingPolicy);
  const activeAntiGuessPreset = detectAntiGuessingPreset(antiGuessingPolicy);

  const patchAntiGuessing = (patch: Partial<AntiGuessingPolicy>) => {
    setSettings((prev) => ({
      ...prev,
      antiGuessingPolicy: normalizeAntiGuessingPolicy({
        ...normalizeAntiGuessingPolicy(prev.antiGuessingPolicy),
        ...patch,
      }),
    }));
  };

  const handleToggleGameMode = (key: GameModeToggleKey) => {
    setSettings((prev) => {
      if (gameControlScope === 'GLOBAL') {
        const current = normalizeEnabledGameModes(prev.enabledGameModes);
        return {
          ...prev,
          enabledGameModes: {
            ...current,
            [key]: !current[key],
          },
        };
      }
      const policies = normalizeGradeGamePolicies(prev.gradeGamePolicies);
      const currentGrade = policies[gameControlScope];
      return {
        ...prev,
        gradeGamePolicies: {
          ...policies,
          [gameControlScope]: {
            ...currentGrade,
            modes: {
              ...currentGrade.modes,
              [key]: !currentGrade.modes[key],
            },
          },
        },
      };
    });
  };

  const handleSetScopeGameModes = (nextModes: typeof DEFAULT_ENABLED_GAME_MODES) => {
    setSettings((prev) => {
      if (gameControlScope === 'GLOBAL') {
        return {
          ...prev,
          enabledGameModes: { ...nextModes },
        };
      }
      const policies = normalizeGradeGamePolicies(prev.gradeGamePolicies);
      return {
        ...prev,
        gradeGamePolicies: {
          ...policies,
          [gameControlScope]: {
            ...policies[gameControlScope],
            modes: { ...nextModes },
          },
        },
      };
    });
  };

  const handlePatchActiveGradePolicy = (patch: { enabled?: boolean; lockReasonTh?: string }) => {
    if (gameControlScope === 'GLOBAL') return;
    setSettings((prev) => {
      const policies = normalizeGradeGamePolicies(prev.gradeGamePolicies);
      return {
        ...prev,
        gradeGamePolicies: {
          ...policies,
          [gameControlScope]: {
            ...policies[gameControlScope],
            ...patch,
          },
        },
      };
    });
  };

  const saveSettings = async (
    nextSettings: GovernanceSettingsDto,
    customNotice?: string
  ): Promise<GovernanceSettingsDto | null> => {
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await updateGovernanceSettingsApi({
        ...nextSettings,
        enabledGameModes: normalizeEnabledGameModes(nextSettings.enabledGameModes),
        gradeGamePolicies: normalizeGradeGamePolicies(nextSettings.gradeGamePolicies),
        antiGuessingPolicy: normalizeAntiGuessingPolicy(nextSettings.antiGuessingPolicy),
      });
      const savedSettings: GovernanceSettingsDto = {
        ...res.settings,
        onetExamDateP6: res.settings.onetExamDateP6 ?? nextSettings.onetExamDateP6,
        enabledGameModes: normalizeEnabledGameModes(res.settings.enabledGameModes),
        gradeGamePolicies: normalizeGradeGamePolicies(res.settings.gradeGamePolicies),
        antiGuessingPolicy: normalizeAntiGuessingPolicy(res.settings.antiGuessingPolicy),
      };
      // Always render counts/switches from the server-saved values so the
      // header, grade tabs, switches and student view cannot drift apart.
      setSettings(savedSettings);
      setSavedGameSettingsJson(
        JSON.stringify({
          enabledGameModes: savedSettings.enabledGameModes,
          gradeGamePolicies: savedSettings.gradeGamePolicies,
        })
      );
      setNotice(
        customNotice ??
          'บันทึกวันสอบ O-NET ป.6 วันสอบเข้า ม.1 นโยบาย Daily Pretest / เคอร์ฟิว ระบบป้องกันการเดาสุ่ม และโหมดเกมรายระดับชั้นเรียบร้อยแล้ว'
      );
      return savedSettings;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกตั้งค่าไม่สำเร็จ');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (customNotice?: string) => {
    await saveSettings(settings, customNotice);
  };

  // Recommended preset: apply AND save in one press. Previously it only
  // changed local state, so tab counts looked applied while students still
  // saw the old saved policy until the separate save button was pressed.
  const handleApplyRecommendedForGrade = async (grade: GameGradeKey) => {
    const recommendedModes = getRecommendedModesForGrade(grade);
    const policies = normalizeGradeGamePolicies(settings.gradeGamePolicies);
    const nextSettings: GovernanceSettingsDto = {
      ...settings,
      gradeGamePolicies: {
        ...policies,
        [grade]: { ...policies[grade], enabled: true, modes: recommendedModes },
      },
    };
    setSettings(nextSettings);
    const saved = await saveSettings(nextSettings);
    if (!saved) return;
    const savedGlobal = normalizeEnabledGameModes(saved.enabledGameModes);
    const savedPolicy = normalizeGradeGamePolicies(saved.gradeGamePolicies)[grade];
    const effectiveCount = savedPolicy.enabled
      ? GAME_MODE_TOGGLE_CATALOG.filter((m) => savedGlobal[m.key] && savedPolicy.modes[m.key])
          .length
      : 0;
    const recommendedCount = countEnabledGameModes(recommendedModes);
    setNotice(
      effectiveCount === recommendedCount
        ? `ใช้ชุดแนะนำชั้น ${getGradeThaiLabel(grade)} และบันทึกแล้ว เปิดให้เล่นจริง ${effectiveCount}/${GAME_MODE_TOGGLE_CATALOG.length} โหมด`
        : `ใช้ชุดแนะนำชั้น ${getGradeThaiLabel(grade)} (${recommendedCount} โหมด) และบันทึกแล้ว แต่เปิดให้เล่นจริง ${effectiveCount}/${GAME_MODE_TOGGLE_CATALOG.length} โหมด เพราะบางโหมดถูกปิดไว้ในแท็บทั้งระบบ`
    );
  };

  const handleSavePretestVenues = async (nextVenues: PretestVenue[]): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const current = await getSystemSettingsFirestore();
      const saved = await saveSystemSettingsFirestore({
        ...current,
        m1ExamDateP6: settings.m1ExamDateP6,
        m1SpecialExamDateP6: settings.m1SpecialExamDateP6 ?? '2027-02-27',
        onetExamDateP6: settings.onetExamDateP6,
        pretestVenues: normalizePretestVenues(nextVenues),
      });
      setPretestVenues(normalizePretestVenues(saved.pretestVenues ?? nextVenues));
      setNotice('บันทึกสนาม pretest โรงเรียนเป้าหมายลง Turso แล้ว แสดงในเส้นเวลาสนามสอบทันที');
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกสนาม pretest ไม่สำเร็จ');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleAddPretestVenue = async () => {
    if (!venueSchool.trim() || !venueExamDate) {
      setErrorMsg('กรุณากรอกชื่อโรงเรียนและวันสอบ pretest');
      return;
    }
    const venue: PretestVenue = {
      id: `pretest_${Date.now()}`,
      schoolName: venueSchool.trim(),
      examDate: venueExamDate,
      ...(venueApplyStart ? { applyStartDate: venueApplyStart } : {}),
      ...(venueApplyEnd ? { applyEndDate: venueApplyEnd } : {}),
    };
    const saved = await handleSavePretestVenues([...pretestVenues, venue]);
    if (!saved) return; // keep the form so the admin does not lose typed data
    setVenueSchool('');
    setVenueExamDate('');
    setVenueApplyStart('');
    setVenueApplyEnd('');
  };

  const handleCreateAnnouncement = async () => {
    if (!annTitle.trim() || !annBody.trim()) {
      setErrorMsg('กรุณากรอกหัวข้อและเนื้อหาประกาศ');
      return;
    }
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await saveAnnouncementApi({
        title: annTitle.trim(),
        body: annBody.trim(),
        severity: annSeverity,
        active: true,
      });
      setAnnTitle('');
      setAnnBody('');
      setNotice('สร้างประกาศระบบเรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'สร้างประกาศไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setBusy(true);
    try {
      await deleteAnnouncementApi(id);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ลบประกาศไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleOverrideGrade = async () => {
    if (!selectedStudentId) return;
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await lockStudentGradeApi(overrideGrade, selectedStudentId);
      setNotice(`อัปเดตชั้นเรียนของนักเรียนเป็น ${overrideGrade} เรียบร้อยแล้ว`);
      onRefreshUsers?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปลี่ยนชั้นเรียนไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPretest = async () => {
    if (!selectedStudentId) return;
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await adminResetStudentPretestApi(selectedStudentId);
      setNotice('รีเซ็ตสถานะผ่าน Daily Pretest ของนักเรียนสำหรับวันนี้เรียบร้อยแล้ว');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'รีเซ็ต Pretest ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockCurfewTonight = async () => {
    if (!selectedStudentId) return;
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await unlockCurfewApi({
        studentUserId: selectedStudentId,
        reason: 'แอดมินปลดล็อกเคอร์ฟิวคืนนี้จากแผงควบคุม',
      });
      setNotice('ปลดล็อกเคอร์ฟิวคืนนี้ให้นักเรียนที่เลือกเรียบร้อยแล้ว');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ปลดล็อกเคอร์ฟิวไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCsv = async (type: 'activity' | 'coins' | 'speed_alerts') => {
    setErrorMsg(null);
    try {
      await downloadAdminCsvExport(type);
      setNotice(`ดาวน์โหลดไฟล์ CSV (${type}) เรียบร้อยแล้ว`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งออก CSV ไม่สำเร็จ');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            ศูนย์ควบคุมระบบ: วันสอบ O-NET/ม.1 · Daily Pretest · เคอร์ฟิว · ชั้นเรียน · CSV
          </h3>
          <p className="text-xs text-slate-500">
            การตั้งค่าทั้งหมดมีผลบังคับใช้จริงฝั่งเซิร์ฟเวอร์ตามเวลาไทย (Asia/Bangkok)
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          รีเฟรชข้อมูล
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <h4 className="text-sm font-extrabold text-slate-900">รหัสเข้าโหมดออฟไลน์ (แอดมินตั้ง)</h4>
        <p className="text-xs text-slate-500">รหัสเดียวใช้ทั้งปลดล็อกเข้าโหมดออฟไลน์ เข้ารหัสชุดข้อสอบ และเปิดเฉลยหลังสอบออฟไลน์ ไม่มี PIN แยก ระบบเก็บเฉพาะ hash บน Turso ไม่เก็บรหัสจริง หากเปลี่ยนรหัส ชุดข้อสอบที่แพ็กด้วยรหัสเก่าจะเปิดด้วยรหัสใหม่ไม่ได้ ต้องแพ็กชุดใหม่ทุกเครื่อง</p>
        <div className="flex flex-wrap gap-2">
          <input type="password" value={offlineCode} onChange={(e)=>setOfflineCode(e.target.value)} placeholder="รหัสออฟไลน์ใหม่ 6–32 ตัวอักษร" maxLength={32} className="min-h-[40px] w-full flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-auto" autoComplete="new-password" />
          <button type="button" disabled={busy||offlineCode.trim().length<6||offlineCode.trim().length>32} onClick={async()=>{setBusy(true);setErrorMsg(null);try{await adminSetOfflineAccessCode(offlineCode);setOfflineCode('');setNotice('ตั้งรหัสออฟไลน์แล้ว');}catch(err){setErrorMsg(err instanceof Error?err.message:'ตั้งรหัสไม่สำเร็จ');}finally{setBusy(false);}}} className="min-h-[40px] w-full rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-bold text-white disabled:opacity-50 sm:w-auto">บันทึกรหัสออฟไลน์</button>
        </div>
      </div>
      {/* 1. Exam Date + Pretest + Curfew Policy */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-indigo-600" />
          กำหนดวันสอบ O-NET ป.6 / สอบเข้า ม.1 และนโยบาย Daily Pretest / เคอร์ฟิว
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              วันสอบ O-NET รุ่น ป.6 (ป.5 บวก 1 ปี, ป.4 บวก 2 ปี)
            </label>
            <input
              type="date"
              value={settings.onetExamDateP6}
              onChange={(e) => setSettings((s) => ({ ...s, onetExamDateP6: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              ค่าเริ่มต้น 30 ม.ค. 2570 ตามปฏิทิน สทศ. (4 วิชา คณิต ไทย วิทย์ อังกฤษ)
            </p>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              วันสอบห้องเรียนทั่วไป ม.1 รุ่น ป.6 (ป.5 บวก 1 ปี, ป.4 บวก 2 ปี)
            </label>
            <input
              type="date"
              value={settings.m1ExamDateP6}
              onChange={(e) => setSettings((s) => ({ ...s, m1ExamDateP6: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              ค่าเริ่มต้น 27 มี.ค. 2570 รอบห้องเรียนทั่วไป สพฐ.
            </p>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              วันสอบห้องเรียนพิเศษ ม.1 รุ่น ป.6 (Gifted/SMTE/EP)
            </label>
            <input
              type="date"
              value={settings.m1SpecialExamDateP6 ?? '2027-02-27'}
              onChange={(e) =>
                setSettings((s) => ({ ...s, m1SpecialExamDateP6: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              ค่าเริ่มต้น 27 ก.พ. 2570 วัตถุประสงค์พิเศษสอบ 6 มี.ค. 2570 ในเส้นเวลา
            </p>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Daily Pretest เวลาเริ่มเริ่มต้น (น.) / เกณฑ์ผ่าน (เต็ม 20) — ค่าเริ่มต้น 5 = ทั้งวันตั้งแต่เช้า ตั้งแยกรายวันได้ด้านล่าง
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={23}
                value={settings.pretestStartHour}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, pretestStartHour: Number(e.target.value) }))
                }
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
              />
              <span className="text-xs text-slate-500">น. · ผ่าน</span>
              <input
                type="number"
                min={1}
                max={20}
                value={settings.pretestPassScore}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, pretestPassScore: Number(e.target.value) }))
                }
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
              />
              <span className="text-xs text-slate-500">ข้อ</span>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              เคอร์ฟิวทั้งระบบ เวลาเริ่มเริ่มต้น (น.) สำหรับนักเรียนที่ยังไม่ตั้งรายคน
            </label>
            <input
              type="number"
              min={0}
              max={23}
              value={settings.curfewStartHour}
              onChange={(e) =>
                setSettings((s) => ({ ...s, curfewStartHour: Number(e.target.value) }))
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.pretestEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, pretestEnabled: e.target.checked }))}
              className="rounded border-slate-300"
            />
            <span className="font-semibold text-slate-800">เปิดบังคับ Daily Pretest ตั้งแต่เวลาเริ่มของแต่ละวัน (ค่าเริ่มต้น 05:00 น. ทั้งวัน)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.curfewEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, curfewEnabled: e.target.checked }))}
              className="rounded border-slate-300"
            />
            <span className="font-semibold text-slate-800">เปิดเคอร์ฟิวทั้งระบบทุกวัน (ค่าเริ่มต้น 20:00–05:00 น. ตั้งเวลาแยกแต่ละคนได้ด้านล่าง)</span>
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveSettings()}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold px-4 py-2 whitespace-nowrap"
        >
          <Save className="w-4 h-4" />
          บันทึกการตั้งค่าทั้งหมด
        </button>

        <div className="border-t border-slate-200 pt-4 space-y-3">
          <h5 className="text-sm font-extrabold text-slate-900">
            ตารางเวลา Daily Pretest รายวัน (วันเรียน / โรงเรียนปิด / ปิดเทอม)
          </h5>
          <p className="text-xs text-slate-500">
            ค่าเริ่มต้นทุกวันคือทั้งวันตั้งแต่ {String(settings.pretestStartHour).padStart(2, '0')}:00 น.
            ตั้ง override เฉพาะวันที่ต้องการได้ เช่น วันเรียนปกติเริ่มเย็น วันหยุดเริ่มเช้า
            เคอร์ฟิวยังปิดทั้งระบบเหนือเวลา Daily เสมอ
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">วันที่</label>
              <input
                type="date"
                value={dailyScheduleDate}
                onChange={(e) => setDailyScheduleDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">รูปแบบวัน</label>
              <select
                value={dailySchedulePreset}
                onChange={(e) => setDailySchedulePreset(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="all_day">ทั้งวันตั้งแต่เช้า (05:00 น.)</option>
                <option value="school_day">วันเรียนปกติ (18:00 น.)</option>
                <option value="holiday">วันหยุด / ปิดเทอม (08:00 น.)</option>
                <option value="custom">กำหนดเอง</option>
              </select>
            </div>
            {dailySchedulePreset === 'custom' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">เริ่มเวลา (น.)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={dailyScheduleHour}
                  onChange={(e) => setDailyScheduleHour(Number(e.target.value))}
                  className="w-20 rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
            )}
            <div className="min-w-[180px] flex-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">หมายเหตุ (ถ้ามี)</label>
              <input
                type="text"
                value={dailyScheduleNote}
                onChange={(e) => setDailyScheduleNote(e.target.value)}
                placeholder="เช่น โรงเรียนปิดกีฬาสี / ปิดเทอม"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveDailySchedule()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-bold px-4 py-2 whitespace-nowrap"
            >
              <Save className="w-4 h-4" /> บันทึกวันนี้
            </button>
          </div>
          {dailySchedule.length === 0 ? (
            <p className="text-xs text-slate-500">ยังไม่มีตารางรายวันล่วงหน้า ทุกวันใช้ค่าเริ่มต้นทั้งวันตั้งแต่เช้า</p>
          ) : (
            <ul className="space-y-1.5">
              {dailySchedule.map((row) => (
                <li
                  key={row.date}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-800">
                    {row.date} · {row.presetLabelTh} · เริ่ม {String(row.startHour).padStart(2, '0')}:00 น.
                    {row.note ? <span className="font-normal text-slate-600"> · {row.note}</span> : null}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setDailyScheduleDate(row.date);
                        setDailySchedulePreset(row.preset);
                        setDailyScheduleHour(row.startHour);
                        setDailyScheduleNote(row.note);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-slate-700 hover:bg-slate-100"
                    >
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteDailySchedule(row.date)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> ลบ
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-slate-200 pt-4 space-y-3">
          <h5 className="text-sm font-extrabold text-slate-900">
            สนาม pretest โรงเรียนเป้าหมาย (เพิ่มเองได้ เก็บใน Turso)
          </h5>
          {pretestVenues.length === 0 ? (
            <p className="text-xs text-slate-500">ยังไม่มีสนาม pretest เพิ่มโรงเรียนเป้าหมายด้านล่างได้เลย</p>
          ) : (
            <ul className="space-y-1.5">
              {pretestVenues.map((v) => (
                <li
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-800">
                    Pretest {v.schoolName}
                    {v.program ? ` ${v.program}` : ''} · สอบ {v.examDate}
                    {v.applyStartDate || v.applyEndDate
                      ? ` · รับสมัคร ${v.applyStartDate ?? ''}${v.applyEndDate ? `${v.applyStartDate ? ' – ' : 'ถึง '}${v.applyEndDate}` : ''}`
                      : ''}
                    {v.resultDate ? ` · ประกาศผล ${v.resultDate}` : ''}
                    {formatPretestVenueDetailTh(v) ? (
                      <span className="block font-normal text-slate-600">
                        {formatPretestVenueDetailTh(v)}
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleSavePretestVenues(pretestVenues.filter((x) => x.id !== v.id))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 font-bold text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> ลบ
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">ชื่อโรงเรียนเป้าหมาย</label>
              <input
                type="text"
                value={venueSchool}
                onChange={(e) => setVenueSchool(e.target.value)}
                placeholder="เช่น โรงเรียนสวนกุหลาบวิทยาลัย"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">วันสอบ pretest</label>
              <input
                type="date"
                value={venueExamDate}
                onChange={(e) => setVenueExamDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">รับสมัครเริ่ม (ไม่บังคับ)</label>
              <input
                type="date"
                value={venueApplyStart}
                onChange={(e) => setVenueApplyStart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">รับสมัครถึง (ไม่บังคับ)</label>
              <input
                type="date"
                value={venueApplyEnd}
                onChange={(e) => setVenueApplyEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleAddPretestVenue()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2 whitespace-nowrap"
          >
            <Calendar className="w-4 h-4" />
            เพิ่มสนาม pretest
          </button>
        </div>
      </div>

      {/* 1.5 Game Arena Mode Visibility & Grade-Level Toggle Control (Global / P4 / P5 / P6) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-sky-600" />
              ควบคุมการเปิด-ปิดโหมดเกมใน Game Arena (ทั้งระบบและแยกรายชั้น ป.4 / ป.5 / ป.6)
            </h4>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {gameControlScope === 'GLOBAL'
                ? `เพดานทั้งระบบ ${enabledGameModeCount} / ${GAME_MODE_TOGGLE_CATALOG.length} โหมด · รายชั้นคุมเองภายในเพดานนี้ หากปิดโหมดที่ทั้งระบบจะซ่อนจากทุกชั้นเรียน`
                : `ระดับชั้น ${getGradeThaiLabel(gameControlScope)} ตั้งรายชั้น ${activeScopeConfiguredCount} / ${GAME_MODE_TOGGLE_CATALOG.length} โหมด · เพดานทั้งระบบ ${enabledGameModeCount} / ${GAME_MODE_TOGGLE_CATALOG.length} · เล่นได้จริง ${activeScopeEffectiveCount} / ${GAME_MODE_TOGGLE_CATALOG.length} โหมด · ลำดับสิทธิ์: ปิดทั้งระบบ → กำหนดรายคน → นโยบายรายชั้น → ค่าทั้งระบบ`}
            </p>
            {activeScopeCeilingBlockedCount > 0 && (
              <p className="mt-1 text-xs font-bold text-amber-700">
                ⚠️ เพดานทั้งระบบต่ำกว่าที่ตั้งรายชั้น {activeScopeCeilingBlockedCount} โหมด
                ชั้นนี้จึงเล่นได้จริงเพียง {activeScopeEffectiveCount} /{' '}
                {GAME_MODE_TOGGLE_CATALOG.length} โหมด (ตั้งรายชั้นไว้{' '}
                {activeScopeConfiguredCount} โหมด) ต้องเปิดเพิ่มที่แท็บทั้งระบบก่อน
              </p>
            )}
            {gameSettingsDirty && (
              <p className="mt-1 text-xs font-bold text-amber-700">
                มีการเปลี่ยนแปลงโหมดเกมที่ยังไม่บันทึก ตัวเลขด้านบนเป็นค่าที่กำลังแก้ เด็กยังเห็นค่าที่บันทึกไว้เดิมจนกว่าจะกดบันทึกด้านล่าง (ปุ่มชุดแนะนำบันทึกทันที)
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setGameControlScope('GLOBAL')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                gameControlScope === 'GLOBAL'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              ทั้งระบบ ({enabledGameModeCount}/{GAME_MODE_TOGGLE_CATALOG.length})
            </button>
            {GAME_GRADE_KEYS.map((grade) => {
              const policy = gradeGamePolicies[grade];
              const effectiveCount = policy.enabled
                ? countEffectiveGameModes(enabledGameModes, policy.modes)
                : 0;
              const isSelected = gameControlScope === grade;
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => setGameControlScope(grade)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                    isSelected
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {!policy.enabled && <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                  ชั้น {getGradeThaiLabel(grade)}{' '}
                  <span className={isSelected ? 'text-sky-100' : 'text-slate-500'}>
                    ({policy.enabled ? `${effectiveCount}/16` : 'ปิดทั้งชั้น'})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grade-level master switch & pacing info when P4/P5/P6 tab is selected */}
        {gameControlScope !== 'GLOBAL' && activeGradePolicy && (() => {
          const pacing = resolveGradeGamePacing(gameControlScope);
          return (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900">
                    เปิดใช้งานลานเกม (Game Arena) สำหรับระดับชั้น {pacing.thaiLabel}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {pacing.badgeTh} · {pacing.summaryTh}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeGradePolicy.enabled}
                  onClick={() => handlePatchActiveGradePolicy({ enabled: !activeGradePolicy.enabled })}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                    activeGradePolicy.enabled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  {activeGradePolicy.enabled ? (
                    <ToggleRight className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <ToggleLeft className="h-4 w-4 text-rose-600" aria-hidden="true" />
                  )}
                  {activeGradePolicy.enabled
                    ? `เปิดลานเกมชั้น ${pacing.thaiLabel}`
                    : `ปิดลานเกมทั้งชั้น ${pacing.thaiLabel}`}
                </button>
              </div>
              {!activeGradePolicy.enabled && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    ข้อความแจ้งเตือนนักเรียนชั้น {pacing.thaiLabel} เมื่อเข้าลานเกม (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={activeGradePolicy.lockReasonTh}
                    onChange={(e) => handlePatchActiveGradePolicy({ lockReasonTh: e.target.value })}
                    placeholder={`เช่น ช่วงนี้ครูขอให้ชั้น ${pacing.thaiLabel} เน้นฝึกห้องปูพื้นฐานก่อนนะครับ`}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
                  />
                </div>
              )}
            </div>
          );
        })()}

        {/* Preset action bar */}
        <div className="flex flex-wrap items-center gap-2">
          {gameControlScope !== 'GLOBAL' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplyRecommendedForGrade(gameControlScope)}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
            >
              ใช้ชุดแนะนำสำหรับชั้น {getGradeThaiLabel(gameControlScope)} (
              {countEnabledGameModes(getRecommendedModesForGrade(gameControlScope))} โหมด)
              {activeGradePolicy?.enabled &&
              gameModesEqual(
                activeGradePolicy.modes,
                getRecommendedModesForGrade(gameControlScope)
              )
                ? activeScopeCeilingBlockedCount > 0
                  ? ` · ตั้งชุดแนะนำแล้ว แต่เล่นจริง ${activeScopeEffectiveCount}/${GAME_MODE_TOGGLE_CATALOG.length} เพราะเพดานทั้งระบบ`
                  : ' · ใช้อยู่แล้ว'
                : ''}
              {' · กดแล้วบันทึกทันที'}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (gameControlScope !== 'GLOBAL') handlePatchActiveGradePolicy({ enabled: true });
              handleSetScopeGameModes(CORE_EXAM_ONLY_GAME_MODES);
            }}
            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            เฉพาะโหมดติวสอบหลัก (6 โหมด)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (gameControlScope !== 'GLOBAL') handlePatchActiveGradePolicy({ enabled: true });
              handleSetScopeGameModes(DEFAULT_ENABLED_GAME_MODES);
            }}
            className="inline-flex min-h-[36px] items-center rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 whitespace-nowrap"
          >
            เปิดครบทุกโหมด ({GAME_MODE_TOGGLE_CATALOG.length} โหมด)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSetScopeGameModes(ALL_OFF_GAME_MODES)}
            className="inline-flex min-h-[36px] items-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
          >
            ปิดทุกโหมด
          </button>
        </div>

        <div
          className={`space-y-4 ${
            gameControlScope !== 'GLOBAL' && activeGradePolicy && !activeGradePolicy.enabled
              ? 'opacity-50 pointer-events-none'
              : ''
          }`}
        >
          {(
            [
              {
                group: 'core_exam',
                heading: `โหมดติวสอบหลัก (${GAME_MODE_TOGGLE_CATALOG.filter((m) => m.group === 'core_exam').length} โหมด)`,
                caption: 'เน้นข้อสอบประจำชั้น โจทย์ O-NET และฝึกความแม่นยำ',
              },
              {
                group: 'arcade_2d',
                heading: `โหมดเกมเสริม 2 มิติ (${GAME_MODE_TOGGLE_CATALOG.filter((m) => m.group === 'arcade_2d').length} โหมด)`,
                caption: 'เกมผจญภัยและอาร์เคดทบทวนความรู้ แอดมินเปิด-ปิดรายโหมดได้ตามช่วงวัยและช่วงติวสอบ',
              },
            ] as const
          ).map((section) => {
            const items = GAME_MODE_TOGGLE_CATALOG.filter((m) => m.group === section.group);
            return (
              <div key={section.group} className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-1.5">
                  <div className="text-xs font-bold text-slate-800">{section.heading}</div>
                  <div className="text-[11px] text-slate-500">{section.caption}</div>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => {
                    const isOn = activeScopeModes[item.key];
                    const isGloballyOff = gameControlScope !== 'GLOBAL' && !enabledGameModes[item.key];
                    return (
                      <div
                        key={item.key}
                        className={`flex items-start justify-between gap-3 rounded-xl border p-3 transition-colors ${
                          isOn && !isGloballyOff
                            ? 'border-slate-200 bg-white'
                            : 'border-slate-200 bg-slate-50/90 opacity-80'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900">{item.labelTh}</div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                            {item.descTh}
                          </p>
                          {isGloballyOff && (
                            <p className="mt-1 text-[11px] font-semibold text-amber-700">
                              โหมดนี้ถูกปิดไว้ในแท็บ &ldquo;ทั้งระบบ&rdquo; (ต้องเปิดที่ทั้งระบบก่อนจึงจะแสดง)
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOn}
                          aria-label={`สลับสถานะโหมด ${item.labelTh}`}
                          onClick={() => handleToggleGameMode(item.key)}
                          className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                            isOn
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {isOn ? (
                            <ToggleRight className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                          ) : (
                            <ToggleLeft className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          )}
                          {isGloballyOff
                            ? isOn
                              ? 'เปิดรายชั้น · ปิดทั้งระบบ'
                              : 'ปิดซ่อน'
                            : isOn
                              ? 'เปิดใช้งาน'
                              : 'ปิดซ่อน'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            หมายเหตุ: ประวัติการเล่นและบัญชีเหรียญย้อนหลังของโหมดที่ปิดไว้จะยังคงเก็บรักษาไว้ครบถ้วน · สิทธิ์รายบุคคลในแผงควบคุมผู้ใช้มีลำดับเหนือกว่านโยบายรายชั้น
          </p>
          <button
            type="button"
            onClick={() =>
              void handleSaveSettings(
                gameControlScope === 'GLOBAL'
                  ? `บันทึกการเปิด-ปิดโหมดเกมทั้งระบบเรียบร้อยแล้ว (เปิดใช้งาน ${enabledGameModeCount}/${GAME_MODE_TOGGLE_CATALOG.length} โหมด)`
                  : `บันทึกนโยบายลานเกมชั้น ${getGradeThaiLabel(gameControlScope)} เรียบร้อยแล้ว (${activeGradePolicy?.enabled ? `เปิดใช้ ${activeScopeEffectiveCount}/${GAME_MODE_TOGGLE_CATALOG.length} โหมด` : 'ปิดลานเกมทั้งชั้น'})`
              )
            }
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            บันทึกการตั้งค่าลานเกม (ทั้งระบบ + ป.4/ป.5/ป.6)
          </button>
        </div>
      </div>

      {/* 1.8 Anti-Guessing Protection Suite */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-indigo-600" />
              ระบบป้องกันการเดาสุ่ม (Anti-Guessing Guard)
            </h4>
            <p className="mt-0.5 text-xs text-slate-500">
              บังคับใช้พร้อมกันทั้งในโหมดทำข้อสอบและ Game Arena เพื่อฝึกให้นักเรียนอ่านโจทย์และเฉลยจริง ไม่กดสุ่มเพื่อฟาร์มเหรียญ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                {
                  id: 'standard',
                  label: 'มาตรฐานแนะนำ',
                  policy: DEFAULT_ANTI_GUESSING_POLICY,
                },
                {
                  id: 'strict',
                  label: 'เข้มงวดสอบจริง',
                  policy: STRICT_ANTI_GUESSING_POLICY,
                },
                {
                  id: 'off',
                  label: 'ปิดชั่วคราว',
                  policy: OFF_ANTI_GUESSING_POLICY,
                },
              ] as const
            ).map((preset) => {
              const isSelected = activeAntiGuessPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      antiGuessingPolicy: { ...preset.policy },
                    }))
                  }
                  className={`inline-flex min-h-[36px] items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div>
            <div className="text-xs font-bold text-slate-900">เปิดใช้งานระบบป้องกันการเดาสุ่มทั้งหมด</div>
            <div className="text-[11px] text-slate-500">
              หากปิดสวิตช์หลัก ระบบจะปิดทุกมาตรการย่อยด้านล่างชั่วคราวทันที
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={antiGuessingPolicy.enabled}
            onClick={() => patchAntiGuessing({ enabled: !antiGuessingPolicy.enabled })}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
              antiGuessingPolicy.enabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {antiGuessingPolicy.enabled ? (
              <ToggleRight className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            ) : (
              <ToggleLeft className="h-4 w-4 text-slate-400" aria-hidden="true" />
            )}
            {antiGuessingPolicy.enabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
          </button>
        </div>

        <div
          className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${
            antiGuessingPolicy.enabled ? '' : 'opacity-50 pointer-events-none'
          }`}
        >
          {/* 1. Reading Lock */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  1. หน่วงเวลาอ่านโจทย์ก่อนกดตอบ (Reading Lock)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  ล็อกตัวเลือกชั่วคราวเมื่อขึ้นข้อใหม่ (ยกเว้นโหมดจับเวลาเร็ว Speed Blitz / Speed Drill) และบวกเพิ่ม 1 วิ สำหรับโจทย์ยาว
                </p>
              </div>
              <input
                type="checkbox"
                checked={antiGuessingPolicy.readingLockEnabled}
                onChange={(e) => patchAntiGuessing({ readingLockEnabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
              />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-600">เวลาหน่วงมาตรฐาน</span>
              <input
                type="number"
                min={0}
                max={6}
                step={1}
                disabled={!antiGuessingPolicy.readingLockEnabled}
                value={antiGuessingPolicy.readingLockSec}
                onChange={(e) => patchAntiGuessing({ readingLockSec: Number(e.target.value) })}
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums"
              />
              <span className="text-slate-500">วินาที (แนะนำ 2–3 วิ)</span>
            </div>
          </div>

          {/* 2. Wrong-Answer Reflection Cooldown */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  2. บังคับอ่านเฉลยเมื่อตอบผิด (Reflection Cooldown)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  เมื่อตอบผิดในโหมดฝึกหัด บอส หรือหอคอย จะหน่วงปุ่ม &ldquo;ข้อต่อไป&rdquo; เพื่อให้นักเรียนอ่านวิธีคิดก่อนข้ามข้อ
                </p>
              </div>
              <input
                type="checkbox"
                checked={antiGuessingPolicy.wrongReflectionEnabled}
                onChange={(e) => patchAntiGuessing({ wrongReflectionEnabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
              />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-600">หน่วงปุ่มข้อต่อไป</span>
              <input
                type="number"
                min={0}
                max={10}
                step={1}
                disabled={!antiGuessingPolicy.wrongReflectionEnabled}
                value={antiGuessingPolicy.wrongReflectionSec}
                onChange={(e) => patchAntiGuessing({ wrongReflectionSec: Number(e.target.value) })}
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums"
              />
              <span className="text-slate-500">วินาที (แนะนำ 3–5 วิ)</span>
            </div>
          </div>

          {/* 3. Accuracy Gate for Coins */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  3. เกณฑ์ความแม่นยำขั้นต่ำในการรับเหรียญ (Accuracy Gate)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  หากความแม่นยำในรอบเกมต่ำกว่าเกณฑ์ (ตั้งแต่ 3 ข้อขึ้นไป) จะงดเหรียญโบนัสทันทีเพื่อกันการเดาฟาร์มเหรียญ แต่ยังได้ XP และเฉลย
                </p>
              </div>
              <input
                type="checkbox"
                checked={antiGuessingPolicy.accuracyGateEnabled}
                onChange={(e) => patchAntiGuessing({ accuracyGateEnabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
              />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-600">ความแม่นยำขั้นต่ำ</span>
              <input
                type="number"
                min={0}
                max={90}
                step={5}
                disabled={!antiGuessingPolicy.accuracyGateEnabled}
                value={antiGuessingPolicy.minAccuracyForCoinsPct}
                onChange={(e) =>
                  patchAntiGuessing({ minAccuracyForCoinsPct: Number(e.target.value) })
                }
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums"
              />
              <span className="text-slate-500">% (แนะนำ 50–60%)</span>
            </div>
          </div>

          {/* 4. Spam & Same-Choice Pattern Guard */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  4. ตรวจจับการกดรัว / กดช้อยส์ซ้ำ (Spam &amp; Pattern Guard)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  หากกดตอบเร็วติดกัน 2 ข้อ หรือกดตัวเลือกเดิมซ้ำ 3 ข้อติดกัน ระบบจะพักหน้าจอชั่วคราว งดเหรียญข้อนั้น และบันทึกหลักฐานส่งผู้ปกครอง
                </p>
              </div>
              <input
                type="checkbox"
                checked={antiGuessingPolicy.spamGuardEnabled}
                onChange={(e) => patchAntiGuessing({ spamGuardEnabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-600">เกณฑ์ตอบเร็ว</span>
              <input
                type="number"
                min={1}
                max={5}
                step={0.5}
                disabled={!antiGuessingPolicy.spamGuardEnabled}
                value={antiGuessingPolicy.rapidAnswerThresholdSec}
                onChange={(e) =>
                  patchAntiGuessing({ rapidAnswerThresholdSec: Number(e.target.value) })
                }
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold tabular-nums"
              />
              <span className="text-slate-500">วิ · พักหน้าจอ</span>
              <input
                type="number"
                min={2}
                max={15}
                step={1}
                disabled={!antiGuessingPolicy.spamGuardEnabled}
                value={antiGuessingPolicy.spamCooldownSec}
                onChange={(e) => patchAntiGuessing({ spamCooldownSec: Number(e.target.value) })}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm font-semibold tabular-nums"
              />
              <span className="text-slate-500">วิ</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            สถิติการเดาสุ่มจะถูกรวมเข้ากับรายงานความซื่อสัตย์ (Integrity Report) ในแดชบอร์ดผู้ปกครองและแอดมินโดยอัตโนมัติ
          </p>
          <button
            type="button"
            onClick={() =>
              void handleSaveSettings(
                antiGuessingPolicy.enabled
                  ? `บันทึกนโยบายป้องกันการเดาสุ่มเรียบร้อยแล้ว (หน่วงอ่าน ${antiGuessingPolicy.readingLockSec} วิ · อ่านเฉลย ${antiGuessingPolicy.wrongReflectionSec} วิ · เกณฑ์เหรียญ ${antiGuessingPolicy.minAccuracyForCoinsPct}%)`
                  : 'ปิดระบบป้องกันการเดาสุ่มชั่วคราวเรียบร้อยแล้ว'
              )
            }
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            บันทึกนโยบายป้องกันการเดาสุ่ม
          </button>
        </div>
      </div>

      {/* 2. Per-Student Grade Override, Pretest Reset & Curfew Unlock */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <UserCog className="w-4 h-4 text-emerald-600" />
          จัดการรายนักเรียน: เปลี่ยนชั้นเรียน · รีเซ็ต Pretest · ปลดล็อกเคอร์ฟิวคืนนี้
        </h4>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-bold text-slate-700 mb-1">เลือกนักเรียน</label>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {studentUsers.length === 0 ? (
                <option value="">ยังไม่มีบัญชีนักเรียนในรายการ</option>
              ) : (
                studentUsers.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.displayName} ({st.email}) — ชั้น {st.gradeLevel ?? 'P6'}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">ชั้นเรียนใหม่</label>
            <select
              value={overrideGrade}
              onChange={(e) => setOverrideGrade(e.target.value as 'P4' | 'P5' | 'P6')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="P4">ป.4</option>
              <option value="P5">ป.5</option>
              <option value="P6">ป.6</option>
            </select>
          </div>
          <button
            type="button"
            disabled={busy || !selectedStudentId}
            onClick={handleOverrideGrade}
            className="rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2.5"
          >
            บันทึกชั้นเรียน
          </button>
          <button
            type="button"
            disabled={busy || !selectedStudentId}
            onClick={handleResetPretest}
            className="inline-flex items-center gap-1 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            รีเซ็ต Pretest วันนี้
          </button>
          <button
            type="button"
            disabled={busy || !selectedStudentId}
            onClick={handleUnlockCurfewTonight}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2.5"
          >
            <Unlock className="w-3.5 h-3.5" />
            ปลดล็อกเคอร์ฟิวคืนนี้
          </button>
        </div>
      </div>

      {/* 3. Announcements Manager */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-sky-600" />
          ประกาศแจ้งเตือนทั้งระบบ
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="หัวข้อประกาศ"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={annBody}
            onChange={(e) => setAnnBody(e.target.value)}
            placeholder="รายละเอียดประกาศถึงนักเรียนและผู้ปกครอง"
            className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <select
              value={annSeverity}
              onChange={(e) => setAnnSeverity(e.target.value as 'info' | 'warning' | 'critical')}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs font-semibold"
            >
              <option value="info">ทั่วไป</option>
              <option value="warning">เตือนสำคัญ</option>
              <option value="critical">เร่งด่วน</option>
            </select>
            <button
              type="button"
              onClick={handleCreateAnnouncement}
              disabled={busy}
              className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold px-3 py-2"
            >
              โพสต์
            </button>
          </div>
        </div>
        {announcements.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {announcements.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900">{a.title}: </span>
                  <span className="text-slate-700">{a.body}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteAnnouncement(a.id)}
                  className="text-rose-600 hover:text-rose-800 p-1"
                  title="ลบประกาศ"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. CSV Exports + Speed Alerts + Curfew Unlock Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              แจ้งเตือนตอบเร็วผิดปกติ (&lt;300ms) — {speedAlerts.length} รายการ
            </h4>
            <button
              type="button"
              onClick={() => void handleCsv('speed_alerts')}
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
          {speedAlerts.length === 0 ? (
            <p className="text-xs text-slate-500">ไม่พบการตอบเร็วกว่า 300ms</p>
          ) : (
            <div className="space-y-1.5 max-h-52 overflow-y-auto text-xs">
              {speedAlerts.slice(0, 20).map((al) => (
                <div
                  key={al.id}
                  className="flex items-center justify-between rounded-lg bg-rose-50 border border-rose-200 px-3 py-1.5 text-rose-900"
                >
                  <span className="truncate">
                    <AlertTriangle className="w-3.5 h-3.5 inline mr-1" />
                    {al.userId} · {al.mode} · {al.elapsedMs}ms
                  </span>
                  <span className="text-[11px] opacity-75 shrink-0">{al.createdAt.slice(0, 16)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-indigo-600" />
            เคอร์ฟิวทั้งระบบรายคน (เวลาไทย)
          </h4>
          <p className="text-xs text-slate-500">
            ค่าเริ่มต้นเปิดใช้ 20:00–05:00 น. ทุกวัน ตั้งเวลาแยกแต่ละคน ปิดเฉพาะคน
            ยกเว้นถาวร หรือปลดล็อกเฉพาะคืนนี้ได้
            {!curfewMasterEnabled && (
              <span className="font-bold text-rose-700">
                {' '}ขณะนี้สวิตช์หลักด้านบนปิดอยู่ เคอร์ฟิวจึงไม่บังคับกับใครเลย
              </span>
            )}
          </p>
          {studentUsers.length === 0 ? (
            <p className="text-xs text-slate-500">ยังไม่มีบัญชีนักเรียน</p>
          ) : (
            <div className="space-y-2">
              {studentUsers.map((u) => {
                const row = curfewStudents[u.id];
                const draft = curfewDrafts[u.id] ?? {
                  startTime: row?.setting.startTime ?? '20:00',
                  endTime: row?.setting.endTime ?? '05:00',
                };
                const statusLabel = !row
                  ? 'กำลังโหลด…'
                  : row.status.exempt
                    ? 'ยกเว้นถาวร'
                    : !row.setting.enabled
                      ? 'ปิดเคอร์ฟิวคนนี้'
                      : row.status.activeNow
                        ? 'กำลังโดนเคอร์ฟิว'
                        : row.status.unlockedTonight
                          ? 'ปลดล็อกคืนนี้แล้ว'
                          : 'เปิดใช้งานปกติ';
                return (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-[140px]">
                      <div className="font-bold text-slate-900">{u.displayName || u.username}</div>
                      <div
                        className={
                          row?.status.activeNow
                            ? 'font-bold text-rose-700'
                            : 'text-slate-500'
                        }
                      >
                        {statusLabel}
                        {row?.setting.isDefault ? ' · ค่าเริ่มต้น' : ''}
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-1">
                      เริ่ม
                      <input
                        type="time"
                        value={draft.startTime}
                        onChange={(e) =>
                          setCurfewDrafts((prev) => ({
                            ...prev,
                            [u.id]: { ...draft, startTime: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1">
                      ถึง
                      <input
                        type="time"
                        value={draft.endTime}
                        onChange={(e) =>
                          setCurfewDrafts((prev) => ({
                            ...prev,
                            [u.id]: { ...draft, endTime: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy || !row}
                      onClick={() =>
                        void handleCurfewPatch(u.id, {
                          startTime: draft.startTime,
                          endTime: draft.endTime,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" /> บันทึกเวลา
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={row?.setting.enabled ?? true}
                        disabled={busy || !row}
                        onChange={(e) =>
                          void handleCurfewPatch(u.id, { enabled: e.target.checked })
                        }
                        className="rounded border-slate-300"
                      />
                      เปิดเคอร์ฟิว
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={row?.setting.exempt ?? false}
                        disabled={busy || !row}
                        onChange={(e) =>
                          void handleCurfewPatch(u.id, { exempt: e.target.checked })
                        }
                        className="rounded border-slate-300"
                      />
                      ยกเว้นถาวร
                    </label>
                    <button
                      type="button"
                      disabled={busy || !row}
                      onClick={() => void handleCurfewUnlockTonight(u.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      <Unlock className="h-3.5 w-3.5" /> ปลดล็อกคืนนี้
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-600" />
            ประวัติปลดล็อกเคอร์ฟิว &amp; ส่งออกข้อมูล CSV
          </h4>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCsv('activity')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              ส่งออกประวัติกิจกรรม (CSV)
            </button>
            <button
              type="button"
              onClick={() => void handleCsv('coins')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              ส่งออกบัญชีแยกประเภทเหรียญ (CSV)
            </button>
          </div>
          {curfewUnlocks.length === 0 ? (
            <p className="text-xs text-slate-500">ยังไม่มีประวัติการปลดล็อกเคอร์ฟิว</p>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto text-xs">
              {curfewUnlocks.slice(0, 15).map((u) => (
                <div
                  key={u.id}
                  className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-amber-900"
                >
                  <div className="font-bold">
                    นักเรียน {u.studentUserId} · ปลดโดย {u.unlockedByRole} ({u.bangkokDateKey})
                  </div>
                  <div className="text-[11px] opacity-80">{u.reason}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
