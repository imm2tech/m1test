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
  CORE_EXAM_ONLY_GAME_MODES,
  DEFAULT_ENABLED_GAME_MODES,
  GAME_MODE_TOGGLE_CATALOG,
  GameModeToggleKey,
  normalizeEnabledGameModes,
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
  adminGetCurfewUnlocksApi,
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

interface AdminGovernancePanelProps {
  users: AuthUser[];
  onRefreshUsers?: () => void;
}

export const AdminGovernancePanel: React.FC<AdminGovernancePanelProps> = ({
  users,
  onRefreshUsers,
}) => {
  const [settings, setSettings] = useState<GovernanceSettingsDto>({
    m1ExamDateP6: '2027-03-20',
    pretestEnabled: true,
    pretestStartHour: 18,
    pretestPassScore: 14,
    curfewEnabled: true,
    curfewStartHour: 20,
    enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
    antiGuessingPolicy: { ...DEFAULT_ANTI_GUESSING_POLICY },
    updatedAt: '',
  });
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

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSeverity, setAnnSeverity] = useState<'info' | 'warning' | 'critical'>('info');

  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [overrideGrade, setOverrideGrade] = useState<'P4' | 'P5' | 'P6'>('P6');

  const [busy, setBusy] = useState(false);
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
      setSettings({
        ...statusRes.gate.settings,
        enabledGameModes: normalizeEnabledGameModes(statusRes.gate.settings.enabledGameModes),
        antiGuessingPolicy: normalizeAntiGuessingPolicy(statusRes.gate.settings.antiGuessingPolicy),
      });
      setAnnouncements(annRes.announcements);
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

  const enabledGameModes = normalizeEnabledGameModes(settings.enabledGameModes);
  const enabledGameModeCount = Object.values(enabledGameModes).filter(Boolean).length;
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
      const current = normalizeEnabledGameModes(prev.enabledGameModes);
      return {
        ...prev,
        enabledGameModes: {
          ...current,
          [key]: !current[key],
        },
      };
    });
  };

  const handleSaveSettings = async (customNotice?: string) => {
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await updateGovernanceSettingsApi({
        ...settings,
        enabledGameModes: normalizeEnabledGameModes(settings.enabledGameModes),
        antiGuessingPolicy: normalizeAntiGuessingPolicy(settings.antiGuessingPolicy),
      });
      setSettings({
        ...res.settings,
        enabledGameModes: normalizeEnabledGameModes(res.settings.enabledGameModes),
        antiGuessingPolicy: normalizeAntiGuessingPolicy(res.settings.antiGuessingPolicy),
      });
      setNotice(
        customNotice ??
          'บันทึกวันสอบเข้า ม.1 นโยบาย Daily Pretest / เคอร์ฟิว ระบบป้องกันการเดาสุ่ม และโหมดเกมเรียบร้อยแล้ว'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'บันทึกตั้งค่าไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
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
            ศูนย์ควบคุมระบบ: วันสอบ ม.1 · Daily Pretest · เคอร์ฟิว · ชั้นเรียน · CSV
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

      {/* 1. Exam Date + Pretest + Curfew Policy */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-indigo-600" />
          กำหนดวันสอบเข้า ม.1 และนโยบาย Daily Pretest / เคอร์ฟิว
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              วันสอบเข้า ม.1 รุ่น ป.6 (ป.5 บวก 1 ปี, ป.4 บวก 2 ปี)
            </label>
            <input
              type="date"
              value={settings.m1ExamDateP6}
              onChange={(e) => setSettings((s) => ({ ...s, m1ExamDateP6: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Daily Pretest เริ่มเวลา (น.) / เกณฑ์ผ่าน (เต็ม 20)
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
              เคอร์ฟิวจันทร์–ศุกร์ เริ่มเวลา (น.)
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
            <span className="font-semibold text-slate-800">เปิดบังคับ Daily Pretest หลัง 18:00 น.</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.curfewEnabled}
              onChange={(e) => setSettings((s) => ({ ...s, curfewEnabled: e.target.checked }))}
              className="rounded border-slate-300"
            />
            <span className="font-semibold text-slate-800">เปิดเคอร์ฟิวจันทร์–ศุกร์หลัง 20:00 น. (เสาร์–อาทิตย์ยกเว้น)</span>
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
      </div>

      {/* 1.5 Game Arena Mode Visibility & Toggle Control */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-sky-600" />
              ควบคุมการเปิด-ปิดโหมดเกมใน Game Arena
            </h4>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              เปิดใช้งานอยู่ {enabledGameModeCount} / {GAME_MODE_TOGGLE_CATALOG.length} โหมด · โหมดที่ปิดจะถูกซ่อนจากแท็บลานเกมของนักเรียนทันทีหลังบันทึก
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  enabledGameModes: { ...CORE_EXAM_ONLY_GAME_MODES },
                }))
              }
              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              เปิดเฉพาะโหมดติวสอบหลัก (6 โหมด)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
                }))
              }
              className="inline-flex min-h-[36px] items-center rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 whitespace-nowrap"
            >
              เปิดครบทุกโหมด ({GAME_MODE_TOGGLE_CATALOG.length} โหมด)
            </button>
          </div>
        </div>

        {(
          [
            {
              group: 'core_exam',
              heading: `โหมดติวสอบหลัก (${GAME_MODE_TOGGLE_CATALOG.filter((m) => m.group === 'core_exam').length} โหมด)`,
              caption: 'เน้นข้อสอบ O-NET ป.6 และข้อสอบเข้า ม.1 โดยตรง',
            },
            {
              group: 'arcade_2d',
              heading: `โหมดเกมเสริม 2 มิติ (${GAME_MODE_TOGGLE_CATALOG.filter((m) => m.group === 'arcade_2d').length} โหมด)`,
              caption: 'เกมผจญภัยและอาร์เคดทบทวนความรู้ แอดมินสามารถเปิด-ปิดรายโหมดได้ตามช่วงติวสอบ',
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
                  const isOn = enabledGameModes[item.key];
                  return (
                    <div
                      key={item.key}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3 transition-colors ${
                        isOn
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-200 bg-slate-50/90 opacity-80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900">{item.labelTh}</div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                          {item.descTh}
                        </p>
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
                        {isOn ? 'เปิดใช้งาน' : 'ปิดซ่อน'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            หมายเหตุ: ประวัติการเล่นและบัญชีเหรียญย้อนหลังของโหมดที่ปิดไว้จะยังคงเก็บรักษาไว้ครบถ้วน
          </p>
          <button
            type="button"
            onClick={() =>
              void handleSaveSettings(
                `บันทึกการเปิด-ปิดโหมดเกมเรียบร้อยแล้ว (เปิดใช้งาน ${enabledGameModeCount}/${GAME_MODE_TOGGLE_CATALOG.length} โหมด)`
              )
            }
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            บันทึกการเปิด-ปิดโหมดเกม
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
