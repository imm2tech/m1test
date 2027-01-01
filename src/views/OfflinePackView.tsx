import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudOff,
  Database,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  HardDrive,
  HardDriveDownload,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { UserRole } from '../types/auth';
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
  exportEncryptedOfflinePack,
  clearSyncedOfflineOutbox,
  downloadAndInstallOfflinePack,
  fetchOfflinePackBundleFromServer,
  fetchOfflinePackSummary,
  getLastAuthenticatedUserForOffline,
  getOfflineForceModePref,
  getOfflineSeenQuestionIds,
  getOfflineAccessCodeMemory,
  verifyOfflineAccessCode,
  getStoredOfflinePackMeta,
  importOfflinePackFromJsonFile,
  listOfflinePendingSyncItems,
  loadInstalledOfflinePack,
  recordOfflineSeenQuestionIds,
  selectEncryptedOfflineExamSet,
  setOfflineForceModePref,
  triggerFileDownload,
} from '../lib/offlinePackStore';
import { buildPortableOfflineHtml } from '../lib/portableHtmlPackBuilder';
import { decryptOfflineAnswerVault } from '../lib/offlineVaultCrypto';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface OfflinePackViewProps {
  userRole: UserRole;
  studentName?: string;
  onLaunchOfflineVaultExam: (params: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    gradeLevel: GradeLevel | 'all';
    count: number;
    timeLimitSec: number | null;
    title: string;
    questions: Question[];
    choiceOrders?: Record<string, [number, number, number, number]>;
    offlineEncryptedVault?: boolean;
    offlinePinHint?: string;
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
  userRole,
  studentName,
  onLaunchOfflineVaultExam,
  onSyncPendingSessions,
  onPackUpdated,
}) => {
  const isAuthorizedAdmin = userRole === 'SUPER_ADMIN' || userRole === 'ADMIN';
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

  // Unified admin offline code: same code as login offline unlock and answer reveal.
  // Never persisted anywhere in localStorage/IndexedDB.
  const [offlineCode, setOfflineCode] = useState<string>(() => getOfflineAccessCodeMemory());
  const [showCode, setShowCode] = useState<boolean>(false);

  // Instant Offline Exam Runner config
  const [runSubject, setRunSubject] = useState<SubjectKey | 'all'>('all');
  const [runGrade, setRunGrade] = useState<GradeLevel | 'all'>('all');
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
    let bundle: Awaited<ReturnType<typeof loadInstalledOfflinePack>> = null;
    try {
      bundle = await loadInstalledOfflinePack();
    } catch (err) {
      setNotice({
        kind: 'err',
        text:
          err instanceof Error
            ? `เปิดชุดออฟไลน์ในเครื่องไม่ได้: ${err.message} หากเพิ่งเปลี่ยนรหัสออฟไลน์ กรุณาแพ็กชุดใหม่ด้วยรหัสปัจจุบัน`
            : 'เปิดชุดออฟไลน์ในเครื่องไม่ได้ กรุณาแพ็กชุดใหม่',
      });
    }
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
    if (!isAuthorizedAdmin) return;
    void refreshLocalState();
  }, [isAuthorizedAdmin, refreshLocalState]);

  useEffect(() => {
    if (!isOnline || !isAuthorizedAdmin) return;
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
  }, [isOnline, isAuthorizedAdmin]);

  if (!isAuthorizedAdmin) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center space-y-2">
        <ShieldAlert className="mx-auto h-8 w-8 text-red-600" />
        <h2 className="text-base font-bold text-red-900">
          สงวนสิทธิ์เฉพาะแอดมินหลัก (SUPER_ADMIN) และแอดมินรอง (ADMIN)
        </h2>
        <p className="text-xs text-red-800">
          ระบบสร้างและจัดการชุดข้อสอบออฟไลน์แบบเข้ารหัส (Offline Pack &amp; Go) เปิดให้ใช้งานเฉพาะผู้ดูแลระบบเท่านั้น เพื่อป้องกันการเข้าถึงคลังเฉลย
        </p>
      </div>
    );
  }

  const validateOfflineCode = (): { ok: true; code: string } | { ok: false; error: string } => {
    const code = offlineCode.trim();
    if (code.length < 6 || code.length > 32) {
      return { ok: false, error: 'กรุณาใส่รหัสออฟไลน์ของแอดมิน (รหัสเดียวกันกับหน้าเข้าสู่ระบบ) 6–32 ตัวอักษร หากยังไม่ตั้ง ให้ตั้งใน Admin Center แผงศูนย์ควบคุมระบบก่อน' };
    }
    return { ok: true, code };
  };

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
        text: 'ขณะนี้ออฟไลน์อยู่ หากต้องการโหลดชุดข้อสอบเข้ารหัสใหม่จากเซิร์ฟเวอร์กรุณาต่ออินเทอร์เน็ตชั่วคราว หรือใช้ปุ่มนำเข้าไฟล์ .smartm1pack.json',
      });
      return;
    }
    const codeCheck = validateOfflineCode();
    if (!codeCheck.ok) {
      setNotice({ kind: 'err', text: codeCheck.error });
      return;
    }

    setNotice(null);
    setPacking(true);
    try {
      await verifyOfflineAccessCode(codeCheck.code);
      const bundle = await downloadAndInstallOfflinePack(
        {
          preset,
          grade: gradeFilter,
          subjects: selectedSubjects,
          unlockPin: codeCheck.code,
          pinHint: 'รหัสออฟไลน์ของแอดมิน (รหัสเดียวกันกับหน้าเข้าสู่ระบบ)',
          cacheArtwork,
        },
        (progress) => setPackProgress(progress)
      );
      setInstalledBundle(bundle);
      setInstalledMeta(bundle.meta);
      onPackUpdated?.(bundle.meta);
      setNotice({
        kind: 'ok',
        text: `แพ็กและเข้ารหัส AES-256 สำเร็จ! บันทึกข้อสอบ ${bundle.meta.totalQuestions.toLocaleString()} ข้อ (ไม่มีโจทย์หรือเฉลยธรรมดาในเครื่อง) — ใช้รหัสออฟไลน์ของแอดมินรหัสเดียวกันนี้เปิดเฉลยตรวจคะแนนออฟไลน์`,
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
    let bundle = installedBundle;
    if (!bundle) {
      try {
        bundle = await loadInstalledOfflinePack();
      } catch (err) {
        setNotice({
          kind: 'err',
          text:
            err instanceof Error
              ? `เปิดชุดออฟไลน์ไม่ได้: ${err.message} หากเพิ่งเปลี่ยนรหัสออฟไลน์ กรุณาแพ็กชุดใหม่ด้วยรหัสปัจจุบัน`
              : 'เปิดชุดออฟไลน์ไม่ได้ กรุณาแพ็กชุดใหม่',
        });
        return;
      }
    }
    const pool = bundle?.questions ?? [];
    if (pool.length === 0) {
      setNotice({
        kind: 'err',
        text: 'ยังไม่มีชุดข้อสอบในเครื่อง กรุณาใส่รหัสออฟไลน์ของแอดมินแล้วกดปุ่ม "แพ็กลงเครื่องทันที" ก่อนครับ',
      });
      return;
    }
    const isEncrypted = Boolean(bundle?.encryptedAnswerVault);

    const localUserId = getLastAuthenticatedUserForOffline()?.id ?? null;
    const seenIds = getOfflineSeenQuestionIds(localUserId);
    const { questions: chosen, choiceOrders } = selectEncryptedOfflineExamSet(pool, {
      subject: runSubject,
      gradeLevel: runGrade,
      count: runCount,
      seenQuestionIds: seenIds,
    });
    recordOfflineSeenQuestionIds(localUserId, chosen.map((q) => q.id));
    const subjectLabel =
      runSubject === 'all' ? 'รวมทุกวิชา' : SUBJECT_MAP[runSubject].nameTh;

    onLaunchOfflineVaultExam({
      mode: 'exam',
      subject: runSubject,
      gradeLevel: runGrade,
      count: chosen.length,
      timeLimitSec: chosen.length * 60,
      title: `Offline Pack & Go · ${subjectLabel} (${chosen.length} ข้อ)`,
      questions: chosen,
      choiceOrders,
      offlineEncryptedVault: isEncrypted,
      offlinePinHint: bundle?.encryptedAnswerVault?.pinHint || bundle?.meta.pinHint,
    });
  };

  const handleDownloadPortableHtml = async () => {
    setNotice(null);
    setExportingHtml(true);
    try {
      let bundle = installedBundle ?? (await loadInstalledOfflinePack());
      if (!bundle || !bundle.encryptedAnswerVault) {
        if (!isOnline) {
          throw new Error(
            'ยังไม่มีชุดข้อสอบแบบเข้ารหัสในเครื่อง กรุณาเชื่อมต่ออินเทอร์เน็ต ใส่รหัสออฟไลน์ของแอดมิน และแพ็กชุดใหม่ก่อนสร้างไฟล์ .html'
          );
        }
        const codeCheck = validateOfflineCode();
        if (!codeCheck.ok) {
          throw new Error(
            `กรุณาใส่รหัสออฟไลน์ของแอดมินในแท็บที่ 1 ก่อนสร้างไฟล์พกพาแบบเข้ารหัส (${codeCheck.error})`
          );
        }
        await verifyOfflineAccessCode(codeCheck.code);
        const fetched = await fetchOfflinePackBundleFromServer({
          preset,
          grade: gradeFilter,
          subjects: selectedSubjects,
          unlockPin: codeCheck.code,
          pinHint: 'รหัสออฟไลน์ของแอดมิน (รหัสเดียวกันกับหน้าเข้าสู่ระบบ)',
        });
        bundle = {
          meta: {
            ...fetched.meta,
            isEncrypted: true,
            cachedArtworkCount: 0,
            storedAt: new Date().toISOString(),
            estimatedSizeBytes: 0,
          },
          artworkUrls: fetched.artworkUrls,
          questions: fetched.questions,
          encryptedAnswerVault: fetched.encryptedAnswerVault,
        };
      }

      const vault = bundle.encryptedAnswerVault;
      if (!vault) {
        throw new Error('ไม่พบคลังเฉลยเข้ารหัสในชุดข้อสอบนี้');
      }
      const codeCheck = validateOfflineCode();
      if (!codeCheck.ok) {
        throw new Error(
          `กรุณาใส่รหัสออฟไลน์ของแอดมินในแท็บที่ 1 ก่อนสร้างไฟล์พกพา เพื่อเข้ารหัสข้อสอบทั้งชุด (${codeCheck.error})`
        );
      }
      // Refuse to build a file whose answers do not open with this code
      // (e.g. pack made before a code rotation).
      try {
        await decryptOfflineAnswerVault(vault, codeCheck.code);
      } catch {
        throw new Error('รหัสออฟไลน์นี้เปิดเฉลยของชุดปัจจุบันไม่ได้ อาจแพ็กด้วยรหัสเก่า กรุณาแพ็กชุดใหม่ด้วยรหัสปัจจุบันก่อนสร้างไฟล์พกพา');
      }

      const html = await buildPortableOfflineHtml({
        meta: bundle.meta,
        questions: bundle.questions,
        encryptedAnswerVault: vault,
        offlineCode: codeCheck.code,
        studentName,
      });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        blob,
        `SmartM1-Encrypted-Pack-Go-${bundle.questions.length}Q-${dateStr}.html`
      );
      setNotice({
        kind: 'ok',
        text: `สร้างไฟล์พกพาแบบเข้ารหัสทั้งชุด AES-256 (.html) บรรจุ ${bundle.questions.length.toLocaleString()} ข้อเรียบร้อย! เปิดไฟล์ต้องใส่รหัสออฟไลน์ของแอดมินก่อนจึงเห็นโจทย์ เปิดดูโค้ดไม่เห็นโจทย์หรือเฉลย`,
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
      if (!bundle || !bundle.encryptedAnswerVault) {
        throw new Error(
          'ยังไม่มีชุดข้อสอบแบบเข้ารหัส AES-256 ในเครื่อง กรุณาใส่รหัสออฟไลน์ของแอดมินและแพ็กลงเครื่องก่อนส่งออกไฟล์ .json'
        );
      }
      const blob = new Blob([await exportEncryptedOfflinePack(bundle)], { type: 'application/json;charset=utf-8' });
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        blob,
        `SmartM1-Encrypted-Vault-${bundle.meta.totalQuestions}Q-${dateStr}.smartm1pack.json`
      );
      setNotice({
        kind: 'ok',
        text: 'ส่งออกไฟล์ชุดข้อสอบเข้ารหัส .smartm1pack.json สำเร็จ (ไม่มีโจทย์หรือเฉลยธรรมดาในไฟล์) พร้อมนำไปติดตั้งบนเครื่องนักเรียนได้ทันที',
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
        text: `นำเข้าชุดข้อสอบออฟไลน์แบบเข้ารหัส AES-256 สำเร็จ! พร้อมใช้งาน ${bundle.meta.totalQuestions.toLocaleString()} ข้อบนเครื่องนี้ทันที`,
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
  const isInstalledEncrypted = Boolean(installedBundle?.encryptedAnswerVault || installedMeta?.isEncrypted);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F4C81]">
              <HardDriveDownload className="h-4 w-4" />
              <span>ENCRYPTED OFFLINE PACK &amp; GO STUDIO</span>
              <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                <Lock className="h-3 w-3" />
                เฉพาะแอดมินหลัก + แอดมินรอง
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              ระบบพกพาออฟไลน์แบบเข้ารหัสข้อสอบทั้งชุด (Offline Pack &amp; Go)
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              สร้างชุดข้อสอบออฟไลน์พร้อมเข้ารหัสทั้งชุด AES-256 + ล็อกด้วยรหัสออฟไลน์ของแอดมิน (รหัสเดียวกันกับหน้าเข้าสู่ระบบและเปิดเฉลย) ป้องกันการแอบดูโจทย์และเฉลยจากโค้ดหรือเบราว์เซอร์ แต่ยังตรวจคะแนนและดูเฉลยละเอียดได้ทันทีแม้อยู่ในที่ไม่มีอินเทอร์เน็ต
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
              {isOnline ? 'ออนไลน์ (พร้อมสร้างชุดเข้ารหัส)' : 'ออฟไลน์ (กำลังใช้ข้อมูลในเครื่อง)'}
            </span>
          </div>
        </div>

        {/* Legacy unencrypted pack warning if user had an older pack before upgrade */}
        {installedMeta && !isInstalledEncrypted && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <b>พบชุดออฟไลน์เวอร์ชันเก่าในเครื่องนี้ (ยังไม่ได้เข้ารหัสเฉลย):</b> แนะนำให้ใส่รหัสออฟไลน์ของแอดมินด้านล่างแล้วกด "อัปเดตชุดออฟไลน์ลงเครื่อง" หรือล้างชุดเก่าออกเพื่อให้เฉลยปลอดภัย 100%
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleClearPack()}
              className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-bold text-amber-900 hover:bg-amber-100"
            >
              ล้างชุดเก่าทันที
            </button>
          </div>
        )}

        {/* Readiness Summary Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-4 font-mono tabular-nums">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">ข้อสอบที่แพ็กไว้ในเครื่อง</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {installedMeta ? `${installedMeta.totalQuestions.toLocaleString()} ข้อ` : 'ยังไม่ได้แพ็ก'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">สถานะการเข้ารหัสทั้งชุด</div>
            <div
              className={`mt-1 text-sm font-sans font-bold ${
                isInstalledEncrypted
                  ? 'text-emerald-700'
                  : installedMeta
                    ? 'text-amber-700'
                    : 'text-slate-400'
              }`}
            >
              {isInstalledEncrypted
                ? '🔒 เข้ารหัส AES-256 + รหัสออฟไลน์แอดมิน'
                : installedMeta
                  ? '⚠ ชุดเก่า (ควรแพ็กใหม่)'
                  : 'ยังไม่ได้ตั้งค่า'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-sans text-slate-500">พื้นที่ที่ใช้ / ภาพแคช</div>
            <div className="mt-1 text-lg font-bold text-[#0F4C81]">
              {installedMeta ? formatBytes(installedMeta.estimatedSizeBytes) : '0 KB'}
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
            { key: 'device', label: '1. แพ็กและเข้ารหัสลงเครื่องนี้ (AES-256)', icon: HardDrive },
            { key: 'portable', label: '2. ไฟล์พกพาเข้ารหัสเปิดได้ทุกเครื่อง (.html / .json)', icon: FileCode2 },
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
              className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-center text-xs font-semibold transition-colors ${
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
                1) เลือกชุดข้อสอบและใส่รหัสออฟไลน์ของแอดมิน
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                เซิร์ฟเวอร์จะเข้ารหัสข้อสอบทั้งชุด โจทย์ ตัวเลือก เฉลย คำอธิบาย และคำใบ้ทั้งหมดด้วยรหัสออฟไลน์ของแอดมิน ซึ่งเป็นรหัสเดียวกันกับที่ใช้ปลดล็อกเข้าโหมดออฟไลน์จากหน้าเข้าสู่ระบบ และใช้เปิดเฉลยหลังสอบ เพื่อไม่ให้มีโจทย์หรือเฉลยแบบอ่านออกได้หลงเหลืออยู่ในเครื่องหรือไฟล์พกพา
              </p>
            </div>

            {/* Unified admin offline code box */}
            <div className="rounded-xl border-2 border-[#0F4C81]/30 bg-sky-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F4C81]">
                  <KeyRound className="h-4 w-4" />
                  <span>รหัสออฟไลน์ของแอดมิน (รหัสเดียวกันทุกจุด)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {showCode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showCode ? 'ซ่อนรหัส' : 'แสดงรหัส'}
                </button>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800">
                  รหัสออฟไลน์ที่ตั้งไว้ใน Admin Center *
                </label>
                <input
                  type={showCode ? 'text' : 'password'}
                  value={offlineCode}
                  onChange={(e) => setOfflineCode(e.target.value)}
                  placeholder="รหัสเดียวกันกับหน้าเข้าสู่ระบบโหมดออฟไลน์"
                  autoComplete="off"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                />
              </div>
              <p className="text-[11px] text-slate-600">
                รหัสเดียวใช้ทั้งปลดล็อกเข้าโหมดออฟไลน์ เข้ารหัสชุดข้อสอบ และเปิดเฉลยหลังสอบ ไม่มี PIN แยกอีกต่อไป หากยังไม่ตั้งรหัส ให้ตั้งใน Admin Center แผงศูนย์ควบคุมระบบก่อน ระบบเก็บเฉพาะ hash บนเซิร์ฟเวอร์ ไม่เก็บรหัสจริง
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
                    descTh: 'คัดสมดุลครบ 6 วิชา 300 ข้อ พร้อมเข้ารหัส AES-256',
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
                    descTh: 'โหลดครบทั้งคลัง + แผนภาพ SVG + เข้ารหัสทั้งชุด',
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
                  ? `อัปเดตล่าสุด: ${new Date(installedMeta.storedAt).toLocaleString('th-TH')}${
                      installedMeta.lockedBy ? ` · ล็อกโดย ${installedMeta.lockedBy}` : ''
                    }`
                  : 'ยังไม่มีข้อมูลชุดออฟไลน์ในเครื่องนี้'}
              </div>
              <button
                type="button"
                disabled={packing || !isOnline}
                onClick={() => void handleInstallPackToDevice()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {packing
                  ? 'กำลังเข้ารหัสและแพ็กลงเครื่อง...'
                  : installedMeta
                    ? 'เข้ารหัสและอัปเดตชุดลงเครื่อง'
                    : 'เข้ารหัสและแพ็กลงเครื่องทันที'}
              </button>
            </div>
          </div>

          {/* Right: Instant Offline Exam Launcher */}
          <div className="flex flex-col justify-between space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  ทดสอบ / เปิดสอบออฟไลน์บนเครื่องนี้
                </h2>
                <Database className="h-4 w-4 text-[#0F4C81]" />
              </div>
              <p className="text-xs text-slate-600">
                ดึงโจทย์จากคลังเข้ารหัสในเครื่องโดยตรง ระหว่างทำข้อสอบจะไม่มีเฉลยในหน่วยความจำ เมื่อส่งข้อสอบแล้วให้ผู้ปกครองหรือครูกรอกรหัสออฟไลน์ของแอดมิน (รหัสเดียวกัน) เพื่อตรวจคะแนนและเปิดเฉลยทันทีแบบไม่ต้องต่อเน็ต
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

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
                  <div className="flex items-center gap-1.5 font-bold">
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
                    <span>โหมดสอบออฟไลน์ปลอดภัย (ล็อกเฉลยด้วยรหัสออฟไลน์แอดมิน)</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-emerald-900">
                    จับเวลาอัตโนมัติ + สุ่มลำดับตัวเลือก + ปิดการดูเฉลยระหว่างสอบ และเปิดตรวจคะแนนทันทีหลังส่งข้อสอบเมื่อกรอกรหัสออฟไลน์ของแอดมิน
                  </p>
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
                เริ่มทำข้อสอบออฟไลน์ (ล็อกเฉลยด้วยรหัสออฟไลน์แอดมิน)
              </button>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span>บังคับใช้คลังออฟไลน์ก่อนเสมอ (สำหรับเครื่องสอบออฟไลน์)</span>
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
                ไฟล์เดียวเปิดได้ทุกเครื่อง · เข้ารหัสข้อสอบทั้งชุด AES-256
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                สร้างไฟล์พกพาแบบเข้ารหัส (.html)
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                รวมคลังข้อสอบที่เข้ารหัสแล้ว ({isInstalledEncrypted && installedMeta ? installedMeta.totalQuestions.toLocaleString() : 'หรือโหลดใหม่ด้วยรหัสออฟไลน์แอดมินในแท็บ 1'} ข้อ) พร้อมระบบจับเวลา กระดาษทด เปิดไฟล์ต้องใส่รหัสออฟไลน์ของแอดมินก่อนจึงเห็นโจทย์ และใส่รหัสเดียวกันอีกครั้งเพื่อตรวจคะแนน
              </p>
              <ul className="space-y-1.5 pt-2 text-xs text-slate-700 list-disc pl-5">
                <li>
                  <b>ไม่มีโจทย์หรือเฉลยธรรมดาในไฟล์:</b> โจทย์ ตัวเลือก คำใบ้ คำอธิบาย และเฉลยถูกเข้ารหัสทั้งชุด ต่อให้เปิดดูซอร์สโค้ด HTML หรือ DevTools ก็เห็นเพียงข้อมูลเข้ารหัส AES-256 อ่านไม่ออก
                </li>
                <li>
                  <b>ตรวจคะแนนออฟไลน์ได้ทันที:</b> หลังนักเรียนกดส่งข้อสอบ ผู้ปกครองหรือครูกรอกรหัสออฟไลน์ของแอดมินเพื่อถอดรหัสตรวจคะแนนและดูเฉลยละเอียดได้โดยไม่ต้องมีอินเทอร์เน็ต
                </li>
                <li>รองรับ Windows, Mac, Chromebook, Android และ iPad (Chrome / Safari / Edge)</li>
              </ul>
            </div>

            <button
              type="button"
              disabled={exportingHtml}
              onClick={() => void handleDownloadPortableHtml()}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exportingHtml ? 'กำลังสร้างไฟล์พกพาเข้ารหัส...' : 'ดาวน์โหลดไฟล์พกพาแบบเข้ารหัส (.html)'}
            </button>
          </div>

          {/* Device-to-Device Vault Transfer (.smartm1pack.json) */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700">
                <FileJson className="h-4 w-4" />
                แชร์ชุดข้อสอบเข้ารหัสข้ามเครื่องแบบไม่ใช้เน็ต (USB / AirDrop)
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                ส่งออก / นำเข้าไฟล์ชุดข้อสอบเข้ารหัส (.smartm1pack.json)
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                เหมาะสำหรับแอดมินหลักหรือแอดมินรองที่แพ็กชุดเข้ารหัสไว้ 1 เครื่อง แล้วต้องการคัดลอกไปติดตั้งลงแท็บเล็ตนักเรียนหลายๆ เครื่องในห้องสอบที่ไม่มีอินเทอร์เน็ต (ระบบปฏิเสธการนำเข้าไฟล์ที่ไม่ได้เข้ารหัสโดยอัตโนมัติ)
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={exportingJson || !isInstalledEncrypted}
                onClick={() => void handleExportJsonPack()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-4 w-4 text-[#0F4C81]" />
                {exportingJson ? 'กำลังส่งออก...' : 'ส่งออกชุดเข้ารหัส (.json)'}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Upload className="h-4 w-4" />
                นำเข้าชุดเข้ารหัสลงเครื่องนี้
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
              ตรวจสอบความพร้อมและความปลอดภัยก่อนออกเดินทาง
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
                  ok: Boolean(installedMeta && installedMeta.totalQuestions > 0 && isInstalledEncrypted),
                  title: 'คลังข้อสอบเข้ารหัส AES-256 + ล็อกรหัสผู้ปกครอง/ครู',
                  desc:
                    installedMeta && isInstalledEncrypted
                      ? `เข้ารหัสแล้ว ${installedMeta.totalQuestions.toLocaleString()} ข้อ (${formatBytes(installedMeta.estimatedSizeBytes)}) · ไม่มีโจทย์หรือเฉลยธรรมดาในเครื่อง`
                      : 'ยังไม่ได้แพ็กชุดเข้ารหัส — ไปแท็บ 1 ใส่รหัสออฟไลน์แอดมินแล้วกดแพ็กลงเครื่อง',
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
                <span>แนะนำ: ทดสอบเปิดโหมดเครื่องบิน ทำสอบ แล้วลองกรอกรหัสออฟไลน์แอดมินปลดล็อก 1 รอบก่อนเดินทาง</span>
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
                  ผลสอบที่ทำขณะไม่มีอินเทอร์เน็ตและปลดล็อกตรวจแล้วจะถูกเก็บไว้ที่นี่เพื่อซิงก์ขึ้นระบบเมื่อกลับมาออนไลน์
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
                ยังไม่มีผลสอบออฟไลน์ในคิวซิงก์ — เมื่อตรวจผลสอบออฟไลน์เรียบร้อยแล้ว คะแนนจะแสดงที่นี่ทันที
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
