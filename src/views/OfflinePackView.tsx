import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudOff,
  Database,
  Download,
  FileCode2,
  FileJson,
  HardDrive,
  HardDriveDownload,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  ExamModeType,
  GradeLevel,
  Question,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import {
  OfflinePackBundle,
  OfflinePackMeta,
  OfflinePackPresetKey,
  OfflinePackServerSummary,
  OfflinePendingSyncItem,
  PackProgressState,
  clearInstalledOfflinePack,
  clearSyncedOfflineOutbox,
  downloadAndInstallOfflinePack,
  fetchOfflinePackBundleFromServer,
  fetchOfflinePackSummary,
  getOfflineForceModePref,
  getStoredOfflinePackMeta,
  importOfflinePackFromJsonFile,
  listOfflinePendingSyncItems,
  loadInstalledOfflinePack,
  setOfflineForceModePref,
  triggerFileDownload,
} from '../lib/offlinePackStore';
import { buildPortableOfflineHtml } from '../lib/portableHtmlPackBuilder';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface OfflinePackViewProps {
  studentName?: string;
  onLaunchOfflineVaultExam: (params: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    gradeLevel: GradeLevel | 'all';
    count: number;
    timeLimitSec: number | null;
    title: string;
    questions: Question[];
  }) => void;
  onSyncPendingSessions?: () => Promise<number>;
  onPackUpdated?: (meta: OfflinePackMeta | null) => void;
}

type PackTab = 'device' | 'portable' | 'readiness';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const OfflinePackView: React.FC<OfflinePackViewProps> = ({
  studentName,
  onLaunchOfflineVaultExam,
  onSyncPendingSessions,
  onPackUpdated,
}) => {
  const isOnline = useOnlineStatus();
  const { isInstalled, isInstallable, isIOS } = usePWAInstall();

  const [tab, setTab] = useState<PackTab>('device');
  const [summary, setSummary] = useState<OfflinePackServerSummary | null>(null);
  const [installedMeta, setInstalledMeta] = useState<OfflinePackMeta | null>(() =>
    getStoredOfflinePackMeta()
  );
  const [installedBundle, setInstalledBundle] = useState<OfflinePackBundle | null>(null);
  const [swActive, setSwActive] = useState<boolean>(false);
  const [forceOfflineMode, setForceOfflineMode] = useState<boolean>(() => getOfflineForceModePref());

  // Pack builder config
  const [preset, setPreset] = useState<OfflinePackPresetKey>('full');
  const [gradeFilter, setGradeFilter] = useState<GradeLevel | 'all'>('all');
  const [selectedSubjects, setSelectedSubjects] = useState<SubjectKey[]>(
    SUBJECTS.map((s) => s.key)
  );
  const [cacheArtwork, setCacheArtwork] = useState<boolean>(true);

  // Instant Offline Exam Runner config
  const [runSubject, setRunSubject] = useState<SubjectKey | 'all'>('all');
  const [runGrade, setRunGrade] = useState<GradeLevel | 'all'>('all');
  const [runMode, setRunMode] = useState<'practice' | 'exam'>('practice');
  const [runCount, setRunCount] = useState<number>(20);

  // Action states
  const [packing, setPacking] = useState(false);
  const [packProgress, setPackProgress] = useState<PackProgressState | null>(null);
  const [exportingHtml, setExportingHtml] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingItems, setPendingItems] = useState<OfflinePendingSyncItem[]>(() =>
    listOfflinePendingSyncItems()
  );
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshLocalState = useCallback(async () => {
    const bundle = await loadInstalledOfflinePack();
    setInstalledBundle(bundle);
    setInstalledMeta(bundle?.meta ?? getStoredOfflinePackMeta());
    setPendingItems(listOfflinePendingSyncItems());
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        setSwActive(Boolean(reg && (reg.active || reg.waiting || reg.installing)));
      } catch {
        setSwActive(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshLocalState();
  }, [refreshLocalState]);

  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    fetchOfflinePackSummary()
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch(() => {
        // Offline or unreachable — local vault remains usable
      });
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  const toggleSubject = (key: SubjectKey) => {
    setSelectedSubjects((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const handleInstallPackToDevice = async () => {
    if (!isOnline) {
      setNotice({
        kind: 'err',
        text: 'ขณะนี้ออฟไลน์อยู่ หากต้องการโหลดชุดข้อสอบใหม่จากเซิร์ฟเวอร์กรุณาต่ออินเทอร์เน็ตชั่วคราว หรือใช้ปุ่มนำเข้าไฟล์ .smartm1pack.json',
      });
      return;
    }
    setNotice(null);
    setPacking(true);
    try {
      const bundle = await downloadAndInstallOfflinePack(
        {
          preset,
          grade: gradeFilter,
          subjects: selectedSubjects,
          cacheArtwork,
        },
        (progress) => setPackProgress(progress)
      );
      setInstalledBundle(bundle);
      setInstalledMeta(bundle.meta);
      onPackUpdated?.(bundle.meta);
      setNotice({
        kind: 'ok',
        text: `แพ็กลงเครื่องสำเร็จ! บันทึกข้อสอบ ${bundle.meta.totalQuestions.toLocaleString()} ข้อ และแคชไฟล์ภาพ ${bundle.meta.cachedArtworkCount} ไฟล์เรียบร้อย พร้อมใช้งานแม้ปิดอินเทอร์เน็ต`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'ไม่สามารถแพ็กข้อมูลลงเครื่องได้',
      });
    } finally {
      setPacking(false);
    }
  };

  const handleLaunchFromVault = async () => {
    const bundle = installedBundle ?? (await loadInstalledOfflinePack());
    const pool = bundle?.questions ?? [];
    if (pool.length === 0) {
      setNotice({
        kind: 'err',
        text: 'ยังไม่มีชุดข้อสอบในเครื่อง กรุณากดปุ่ม "แพ็กลงเครื่องทันที" ก่อนออกเดินทางครับ',
      });
      return;
    }

    let filtered = pool.filter((q) => {
      if (runSubject !== 'all' && q.subject !== runSubject) return false;
      if (runGrade !== 'all' && (q.gradeLevel ?? 'P6') !== runGrade) return false;
      return true;
    });
    if (filtered.length === 0) {
      filtered = pool.filter((q) => runSubject === 'all' || q.subject === runSubject);
    }
    if (filtered.length === 0) filtered = [...pool];

    const shuffled = [...filtered].sort(() => Math.random() - 0.5);
    const chosen = shuffled.slice(0, Math.min(runCount, shuffled.length));
    const subjectLabel =
      runSubject === 'all' ? 'รวมทุกวิชา' : SUBJECT_MAP[runSubject].nameTh;

    onLaunchOfflineVaultExam({
      mode: runMode,
      subject: runSubject,
      gradeLevel: runGrade,
      count: chosen.length,
      timeLimitSec: runMode === 'exam' ? chosen.length * 60 : null,
      title: `Offline Pack & Go · ${subjectLabel} (${chosen.length} ข้อ)`,
      questions: chosen,
    });
  };

  const handleDownloadPortableHtml = async () => {
    setNotice(null);
    setExportingHtml(true);
    try {
      let bundle = installedBundle ?? (await loadInstalledOfflinePack());
      if (!bundle) {
        if (!isOnline) {
          throw new Error('กรุณาแพ็กข้อสอบลงเครื่องขณะมีอินเทอร์เน็ตก่อนสร้างไฟล์พกพา .html');
        }
        const fetched = await fetchOfflinePackBundleFromServer({
          preset,
          grade: gradeFilter,
          subjects: selectedSubjects,
        });
        bundle = {
          meta: {
            ...fetched.meta,
            cachedArtworkCount: 0,
            storedAt: new Date().toISOString(),
            estimatedSizeBytes: 0,
          },
          artworkUrls: fetched.artworkUrls,
          questions: fetched.questions,
        };
      }

      const html = buildPortableOfflineHtml({
        meta: bundle.meta,
        questions: bundle.questions,
        studentName,
      });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        blob,
        `SmartM1-Offline-Pack-Go-${bundle.questions.length}Q-${dateStr}.html`
      );
      setNotice({
        kind: 'ok',
        text: `สร้างไฟล์พกพา Pack & Go (.html) บรรจุ ${bundle.questions.length.toLocaleString()} ข้อเรียบร้อย! สามารถคัดลอกใส่แฟลชไดรฟ์ ส่งเข้าแท็บเล็ต หรือเปิดเล่นได้ทันทีโดยไม่ต้องมีอินเทอร์เน็ต`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'ไม่สามารถสร้างไฟล์พกพา .html ได้',
      });
    } finally {
      setExportingHtml(false);
    }
  };

  const handleExportJsonPack = async () => {
    setNotice(null);
    setExportingJson(true);
    try {
      const bundle = installedBundle ?? (await loadInstalledOfflinePack());
      if (!bundle) {
        throw new Error('ยังไม่มีชุดข้อสอบในเครื่อง กรุณากดแพ็กลงเครื่องก่อนส่งออกไฟล์ .json');
      }
      const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json;charset=utf-8' });
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        blob,
        `SmartM1-Vault-${bundle.meta.totalQuestions}Q-${dateStr}.smartm1pack.json`
      );
      setNotice({
        kind: 'ok',
        text: 'ส่งออกไฟล์ชุดข้อสอบ .smartm1pack.json สำเร็จ สามารถนำไปนำเข้าบนเครื่องอื่นแบบไม่ต้องใช้อินเทอร์เน็ตได้ทันที',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'ไม่สามารถส่งออกไฟล์ชุดข้อสอบได้',
      });
    } finally {
      setExportingJson(false);
    }
  };

  const handleImportJsonPack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    try {
      const bundle = await importOfflinePackFromJsonFile(file);
      setInstalledBundle(bundle);
      setInstalledMeta(bundle.meta);
      onPackUpdated?.(bundle.meta);
      setNotice({
        kind: 'ok',
        text: `นำเข้าชุดข้อสอบออฟไลน์สำเร็จ! พร้อมใช้งาน ${bundle.meta.totalQuestions.toLocaleString()} ข้อบนเครื่องนี้ทันที`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'นำเข้าไฟล์ชุดข้อสอบไม่สำเร็จ',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleClearPack = async () => {
    await clearInstalledOfflinePack();
    setInstalledBundle(null);
    setInstalledMeta(null);
    setPackProgress(null);
    onPackUpdated?.(null);
    setNotice({ kind: 'ok', text: 'ล้างข้อมูลชุดออฟไลน์และแคชภาพในเครื่องเรียบร้อยแล้ว' });
  };

  const handleSyncNow = async () => {
    if (!isOnline) {
      setNotice({ kind: 'err', text: 'กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนกดซิงก์ผลสอบขึ้นระบบครับ' });
      return;
    }
    setSyncing(true);
    setNotice(null);
    try {
      const syncedCount = onSyncPendingSessions ? await onSyncPendingSessions() : 0;
      setPendingItems(listOfflinePendingSyncItems());
      setNotice({
        kind: 'ok',
        text:
          syncedCount > 0
            ? `ซิงก์ผลสอบออฟไลน์ ${syncedCount} ชุดขึ้นระบบเรียบร้อยแล้ว`
            : 'ข้อมูลผลสอบทั้งหมดเป็นปัจจุบันแล้ว ไม่มีรายการค้างซิงก์',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'ซิงก์ผลสอบไม่สำเร็จ',
      });
    } finally {
      setSyncing(false);
    }
  };

  const unsyncedCount = pendingItems.filter((p) => !p.synced).length;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F4C81]">
              <HardDriveDownload className="h-4 w-4" />
              <span>OFFLINE PACK &amp; GO STUDIO</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              ระบบพกพาออฟไลน์ (Offline Pack &amp; Go)
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              แพ็กคลังข้อสอบ แผนภาพ SVG กระดาษทด และภาพลานเกมไว้ใช้งานได้ทันทีในที่ที่ไม่มีอินเทอร์เน็ต ทั้งแบบติดตั้งเป็นแอปบนเครื่อง (PWA) และแบบดาวน์โหลดไฟล์เดียว (.html) เปิดได้ทุกเครื่อง
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton />
            <span
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {isOnline ? 'ออนไลน์ (พร้อมแพ็กข้อมูล)' : 'ออฟไลน์ (กำลังใช้ข้อมูลในเครื่อง)'}
            </span>
          </div>
        </div>

        {/* Readiness Summary Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-4 font-mono tabular-nums">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">ข้อสอบที่แพ็กไว้ในเครื่อง</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {installedMeta ? `${installedMeta.totalQuestions.toLocaleString()} ข้อ` : 'ยังไม่ได้แพ็ก'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">พื้นที่ที่ใช้บนอุปกรณ์</div>
            <div className="mt-1 text-lg font-bold text-[#0F4C81]">
              {installedMeta ? formatBytes(installedMeta.estimatedSizeBytes) : '0 KB'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">ภาพเกมและไอคอนที่แคชแล้ว</div>
            <div className="mt-1 text-lg font-bold text-emerald-700">
              {installedMeta ? `${installedMeta.cachedArtworkCount}/${installedMeta.artworkCount}` : '0 ไฟล์'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">ผลสอบออฟไลน์รอซิงก์</div>
            <div className="mt-1 text-lg font-bold text-amber-700">{unsyncedCount} ชุด</div>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1.5">
        {(
          [
            { key: 'device', label: '1. แพ็กลงเครื่องนี้ (PWA + คลังออฟไลน์)', icon: HardDrive },
            { key: 'portable', label: '2. ไฟล์พกพาเปิดได้ทุกเครื่อง (.html / .json)', icon: FileCode2 },
            { key: 'readiness', label: `3. ซิงก์ผลสอบ & ความพร้อม (${unsyncedCount})`, icon: ShieldCheck },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-[#0F4C81] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PACK TO THIS DEVICE + INSTANT OFFLINE LAUNCHER */}
      {tab === 'device' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Pack Configurator */}
          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                เลือกขนาดชุดข้อสอบสำหรับแพ็กลงเครื่องนี้
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                เมื่อแพ็กเสร็จแล้ว แม้เปิดโหมดเครื่องบินหรือไปในพื้นที่ไม่มีสัญญาณอินเทอร์เน็ตก็สามารถเปิดทำข้อสอบ ดูเฉลย และเล่นลานเกมได้ทันที
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                summary?.presets ?? [
                  {
                    key: 'lite' as const,
                    labelTh: 'ชุดพกพา (Lite)',
                    targetCount: 300,
                    estimatedMb: 1.4,
                    descTh: 'คัดสมดุลครบ 6 วิชา 300 ข้อ เหมาะกับมือถือพื้นที่น้อย',
                  },
                  {
                    key: 'standard' as const,
                    labelTh: 'ชุดมาตรฐาน (Standard)',
                    targetCount: 1000,
                    estimatedMb: 3.2,
                    descTh: 'คัดครบทุกหัวข้อ ป.4–ป.6 และ ม.1 จำนวน 1,000 ข้อ',
                  },
                  {
                    key: 'full' as const,
                    labelTh: 'ครบทั้งคลัง (Full)',
                    targetCount: 3440,
                    estimatedMb: 6.8,
                    descTh: 'โหลดครบทั้งคลัง 3,440 ข้อ + แผนภาพ SVG ใช้งานเต็มรูปแบบ',
                  },
                ]
              ).map((p) => {
                const active = preset === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPreset(p.key)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[#0F4C81] bg-sky-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{p.labelTh}</span>
                      <span className="font-mono text-[11px] font-semibold text-[#0F4C81]">
                        ~{p.estimatedMb} MB
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#0F4C81] tabular-nums">
                      {p.targetCount.toLocaleString()} ข้อ
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-600">{p.descTh}</p>
                  </button>
                );
              })}
            </div>

            {/* Grade & Subject Filters */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">ระดับชั้นที่ต้องการแพ็ก</label>
                <select
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value as GradeLevel | 'all')}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="all">ทุกระดับชั้น (ป.4–ป.6 / ม.1)</option>
                  <option value="P4">เฉพาะ ป.4</option>
                  <option value="P5">เฉพาะ ป.5</option>
                  <option value="P6">เฉพาะ ป.6 / เตรียมสอบเข้า ม.1</option>
                </select>
              </div>
              <div className="flex items-end">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 w-full">
                  <input
                    type="checkbox"
                    checked={cacheArtwork}
                    onChange={(e) => setCacheArtwork(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#0F4C81]"
                  />
                  <span>แคชภาพลานเกม 16 โหมดและไอคอนไว้ด้วย (แนะนำ)</span>
                </label>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700">
                วิชาที่รวมในชุดออฟไลน์ ({selectedSubjects.length}/6 วิชา)
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SUBJECTS.map((s) => {
                  const checked = selectedSubjects.includes(s.key);
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => toggleSubject(s.key)}
                      className={`flex min-h-[38px] items-center justify-between rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        checked
                          ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <span>{s.nameTh}</span>
                      <span className="font-mono text-[11px]">
                        {summary?.bySubject?.[s.key] ?? ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Progress Bar */}
            {packProgress && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[#0F4C81]">
                  <span>{packProgress.labelTh}</span>
                  <span className="font-mono tabular-nums">{packProgress.percent}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-sky-200">
                  <div
                    className="h-full bg-[#0F4C81] transition-all duration-200"
                    style={{ width: `${packProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="text-xs text-slate-500">
                {installedMeta
                  ? `อัปเดตล่าสุด: ${new Date(installedMeta.storedAt).toLocaleString('th-TH')}`
                  : 'ยังไม่มีข้อมูลชุดออฟไลน์ในเครื่องนี้'}
              </div>
              <button
                type="button"
                disabled={packing || !isOnline}
                onClick={() => void handleInstallPackToDevice()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {packing
                  ? 'กำลังแพ็กลงเครื่อง...'
                  : installedMeta
                    ? 'อัปเดตชุดออฟไลน์ลงเครื่อง'
                    : 'แพ็กลงเครื่องทันที (Pack & Go)'}
              </button>
            </div>
          </div>

          {/* Right: Instant Offline Exam Launcher */}
          <div className="flex flex-col justify-between space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  เริ่มทำข้อสอบจากชุดออฟไลน์ทันที
                </h2>
                <Database className="h-4 w-4 text-[#0F4C81]" />
              </div>
              <p className="text-xs text-slate-600">
                ดึงโจทย์จากคลังในเครื่องโดยตรง ไม่ต้องเชื่อมต่อเซิร์ฟเวอร์ รองรับแผนภาพ SVG กระดาษทด และตรวจให้คะแนนพร้อมเฉลยละเอียดทันที
              </p>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">เลือกวิชา</label>
                  <select
                    value={runSubject}
                    onChange={(e) => setRunSubject(e.target.value as SubjectKey | 'all')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="all">
                      รวมทุกวิชา ({installedMeta?.totalQuestions ?? 0} ข้อในเครื่อง)
                    </option>
                    {SUBJECTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.nameTh} ({installedMeta?.bySubject?.[s.key] ?? 0} ข้อ)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">ระดับชั้น</label>
                    <select
                      value={runGrade}
                      onChange={(e) => setRunGrade(e.target.value as GradeLevel | 'all')}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="all">ทุกระดับ</option>
                      <option value="P4">ป.4</option>
                      <option value="P5">ป.5</option>
                      <option value="P6">ป.6 / ม.1</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">จำนวนข้อ</label>
                    <select
                      value={runCount}
                      onChange={(e) => setRunCount(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value={10}>10 ข้อ</option>
                      <option value={20}>20 ข้อ</option>
                      <option value={30}>30 ข้อ</option>
                      <option value={50}>50 ข้อ</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRunMode('practice')}
                    className={`min-h-[40px] rounded-lg border px-3 py-2 text-xs font-semibold ${
                      runMode === 'practice'
                        ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    โหมดฝึกฝน (เฉลยทีละข้อ)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRunMode('exam')}
                    className={`min-h-[40px] rounded-lg border px-3 py-2 text-xs font-semibold ${
                      runMode === 'exam'
                        ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    โหมดจำลองสอบ (จับเวลา)
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={!installedMeta || installedMeta.totalQuestions === 0}
                onClick={() => void handleLaunchFromVault()}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                เริ่มทำข้อสอบออฟไลน์เลย
              </button>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span>บังคับใช้คลังออฟไลน์ก่อนเสมอ (ประหยัดเน็ตมือถือ)</span>
                <input
                  type="checkbox"
                  checked={forceOfflineMode}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setForceOfflineMode(next);
                    setOfflineForceModePref(next);
                  }}
                  className="h-4 w-4 accent-[#0F4C81]"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PORTABLE SINGLE-FILE HTML & JSON PACK EXPORT/IMPORT */}
      {tab === 'portable' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Portable Single-File HTML */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#0F4C81]">
                <FileCode2 className="h-4 w-4" />
                ไฟล์เดียวเปิดได้ทันทีบนทุกเครื่อง (Zero-Internet HTML)
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                สร้างไฟล์พกพา Pack &amp; Go (.html)
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                รวมคลังข้อสอบที่แพ็กไว้ ({installedMeta ? installedMeta.totalQuestions.toLocaleString() : 'หรือโหลดใหม่ตามชุดที่เลือก'} ข้อ) พร้อมระบบจับเวลา ตรวจคะแนน เฉลยละเอียด สมุดข้อที่ผิด และกระดาษทดวาดเขียนไว้ในไฟล์ HTML เดียว สามารถก๊อปลง USB, AirDrop, หรือ Google Drive แล้วดับเบิลคลิกเปิดในเบราว์เซอร์ได้ทันทีโดยไม่ต้องมีอินเทอร์เน็ต
              </p>
              <ul className="space-y-1.5 pt-2 text-xs text-slate-700 list-disc pl-5">
                <li>รองรับ Windows, Mac, Chromebook, Android และ iPad (เปิดผ่าน Chrome/Safari)</li>
                <li>ไม่มีการเรียกไฟล์ภายนอก 100% ใช้งานกลางป่า บนเครื่องบิน หรือห้องเรียนไม่มี Wi-Fi ได้</li>
                <li>บันทึกคะแนนและข้อที่ผิดในเครื่องอัตโนมัติ และกดส่งออกผลสอบเป็นไฟล์ .json ส่งครูได้</li>
              </ul>
            </div>

            <button
              type="button"
              disabled={exportingHtml}
              onClick={() => void handleDownloadPortableHtml()}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exportingHtml ? 'กำลังสร้างไฟล์พกพา...' : 'ดาวน์โหลดไฟล์พกพา Pack & Go (.html)'}
            </button>
          </div>

          {/* Device-to-Device Vault Transfer (.smartm1pack.json) */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700">
                <FileJson className="h-4 w-4" />
                แชร์ชุดข้อสอบข้ามเครื่องแบบไม่ใช้เน็ต (USB / AirDrop)
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                ส่งออก / นำเข้าไฟล์ชุดข้อสอบ (.smartm1pack.json)
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                เหมาะสำหรับคุณครูหรือผู้ปกครองที่โหลดชุดข้อสอบไว้ 1 เครื่องแล้วต้องการคัดลอกไปติดตั้งลงแท็บเล็ตของนักเรียนหลายๆ เครื่องในพื้นที่ที่ไม่มีสัญญาณอินเทอร์เน็ต
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={exportingJson || !installedMeta}
                onClick={() => void handleExportJsonPack()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-4 w-4 text-[#0F4C81]" />
                {exportingJson ? 'กำลังส่งออก...' : 'ส่งออกชุดข้อสอบ (.json)'}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Upload className="h-4 w-4" />
                นำเข้าชุดข้อสอบลงเครื่องนี้
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportJsonPack(e)}
                className="hidden"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SYNC OUTBOX & PRE-FLIGHT CHECKLIST */}
      {tab === 'readiness' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Pre-flight Checklist */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              ตรวจสอบความพร้อมก่อนออกเดินทาง (Pre-flight Checklist)
            </h2>
            <div className="space-y-2.5 text-xs">
              {[
                {
                  ok: swActive,
                  title: 'Service Worker แคชตัวแอปและหน้าจอหลัก',
                  desc: swActive
                    ? 'พร้อมเปิดแอปใหม่ได้ทันทีแม้ไม่มีอินเทอร์เน็ต'
                    : 'กำลังลงทะเบียน Service Worker (รีเฟรชหน้า 1 ครั้งหากเพิ่งเปิดครั้งแรก)',
                },
                {
                  ok: Boolean(installedMeta && installedMeta.totalQuestions > 0),
                  title: 'คลังข้อสอบออฟไลน์ในเครื่อง (IndexedDB Vault)',
                  desc: installedMeta
                    ? `บันทึกแล้ว ${installedMeta.totalQuestions.toLocaleString()} ข้อ (${formatBytes(installedMeta.estimatedSizeBytes)})`
                    : 'ยังไม่ได้แพ็กข้อสอบ — กดแท็บ 1 เพื่อแพ็กลงเครื่อง',
                },
                {
                  ok: Boolean(installedMeta && installedMeta.cachedArtworkCount > 0),
                  title: 'ภาพลานเกม 16 โหมดและไอคอนแอป',
                  desc: installedMeta
                    ? `แคชแล้ว ${installedMeta.cachedArtworkCount}/${installedMeta.artworkCount} ไฟล์`
                    : 'ยังไม่ได้แคชภาพออฟไลน์',
                },
                {
                  ok: isInstalled || isInstallable || isIOS,
                  title: 'ติดตั้งเป็นแอปบนหน้าจอโฮม (Standalone PWA)',
                  desc: isInstalled
                    ? 'ติดตั้งและกำลังใช้งานในโหมดแอปแบบเต็มจอแล้ว'
                    : 'กดปุ่ม "ติดตั้งแอปลงเครื่อง" ด้านบนเพื่อให้เปิดง่ายเหมือนแอปมือถือ',
                },
              ].map((check, i) => (
                <div
                  key={i}
                  className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                >
                  {check.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  )}
                  <div>
                    <div className="font-bold text-slate-900">{check.title}</div>
                    <div className="mt-0.5 text-slate-600">{check.desc}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Smartphone className="h-4 w-4 text-[#0F4C81]" />
                <span>แนะนำ: ทดสอบเปิดโหมดเครื่องบินแล้วลองกดเริ่มสอบ 1 รอบก่อนเดินทาง</span>
              </div>
              {installedMeta && (
                <button
                  type="button"
                  onClick={() => void handleClearPack()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  ล้างชุดออฟไลน์ในเครื่อง
                </button>
              )}
            </div>
          </div>

          {/* Pending Offline Sync Outbox */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  รายการผลสอบออฟไลน์รอซิงก์ ({unsyncedCount})
                </h2>
                <p className="text-xs text-slate-500">
                  ผลสอบที่ทำขณะไม่มีอินเทอร์เน็ตจะถูกเก็บไว้ที่นี่และซิงก์ขึ้นระบบเมื่อกลับมาออนไลน์
                </p>
              </div>
              <button
                type="button"
                disabled={syncing || !isOnline}
                onClick={() => void handleSyncNow()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                ซิงก์ขึ้นระบบตอนนี้
              </button>
            </div>

            {pendingItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                ยังไม่มีผลสอบออฟไลน์ในคิวซิงก์ — เมื่อคุณทำข้อสอบในโหมดออฟไลน์เสร็จ คะแนนจะแสดงที่นี่ทันที
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {pendingItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-slate-900">{item.title}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {item.score}/{item.totalQuestions} ข้อ ({item.accuracy}%) ·{' '}
                        {new Date(item.completedAt).toLocaleString('th-TH')}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-[11px] font-bold ${
                        item.synced ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {item.synced ? 'ซิงก์แล้ว' : 'รอซิงก์'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {pendingItems.some((i) => i.synced) && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    clearSyncedOfflineOutbox();
                    setPendingItems(listOfflinePendingSyncItems());
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  ล้างรายการที่ซิงก์แล้ว
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
