import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ClipboardPlus,
  Coins,
  Power,
  Radio,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  AdminAssignmentsOverviewResponse,
  AutopilotHomeworkResponse,
  adminArchiveAssignment,
  adminCreateAssignment,
  adminFetchAssignments,
  adminFetchAutopilotHomeworkConfig,
  adminUpdateAutopilotHomeworkConfig,
} from '../lib/learningSuiteClient';
import { adminFetchAllUserControls } from '../lib/userControlClient';
import {
  ASSIGNMENT_GRADE_LABELS,
  ASSIGNMENT_GRADE_SHORT_LABELS,
  type AssignmentGradeTarget,
  type LearningSubjectFilter,
} from '../lib/learningSuiteTypes';
import type { AuthUser } from '../types/auth';
import type { GradeLevel } from '../types/exam';
import { formatDateTimeTh } from '../lib/storageEngine';
import { getBangkokDateKey } from '../lib/dateUtils';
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

const SUBJECT_LABELS: Record<LearningSubjectFilter, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  all: 'รวม 5 วิชา',
};

const GRADE_BADGE_STYLES: Record<AssignmentGradeTarget, string> = {
  ALL: 'border-slate-200 bg-slate-100 text-slate-700',
  P4: 'border-sky-200 bg-sky-50 text-sky-800',
  P5: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  P6: 'border-amber-200 bg-amber-50 text-amber-900',
};

const GRADE_TARGETS: readonly AssignmentGradeTarget[] = ['ALL', 'P4', 'P5', 'P6'] as const;

const QUICK_PRESETS: Array<{
  label: string;
  title: string;
  targetGradeLevel: AssignmentGradeTarget;
  maxAttemptsPerQuestion: number;
  subject: LearningSubjectFilter;
  topic: string;
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  noteTh: string;
}> = [
  {
    label: 'ป.4 คณิตพื้นฐาน (8 ข้อ)',
    title: 'การบ้าน ป.4 คณิต: ฝึกคำนวณและเศษส่วนพื้นฐาน 8 ข้อ',
    targetGradeLevel: 'P4',
    maxAttemptsPerQuestion: 1,
    subject: 'math',
    topic: '',
    targetQuestions: 8,
    targetMinAccuracyPct: 70,
    rewardCoins: 40,
    noteTh: 'ระดับ ป.4 ตอบได้ 2 ครั้งต่อข้อ ลองคิดให้รอบคอบและใช้คำใบ้ช่วยได้นะ',
  },
  {
    label: 'ป.5 ร้อยละ & เศษส่วน (10 ข้อ)',
    title: 'การบ้าน ป.5 คณิต: ร้อยละ บัญญัติไตรยางศ์ และเศษส่วน',
    targetGradeLevel: 'P5',
    maxAttemptsPerQuestion: 1,
    subject: 'math',
    topic: 'ร้อยละ',
    targetQuestions: 10,
    targetMinAccuracyPct: 70,
    rewardCoins: 45,
    noteTh: 'ระดับ ป.5 ตอบได้ 2 ครั้งต่อข้อ เน้นวิเคราะห์โจทย์และตั้งสัดส่วนให้แม่น',
  },
  {
    label: 'ป.6 สอบเข้า ม.1 รวม 5 วิชา (15 ข้อ)',
    title: 'การบ้าน ป.6: ตะลุยโจทย์รวม 5 วิชา เตรียมสอบ ม.1 & O-NET',
    targetGradeLevel: 'P6',
    maxAttemptsPerQuestion: 1,
    subject: 'all',
    topic: '',
    targetQuestions: 15,
    targetMinAccuracyPct: 75,
    rewardCoins: 60,
    noteTh: 'ระดับ ป.6 ฝึกสลับ 5 วิชาเหมือนสนามสอบจริง ตอบได้ 2 ครั้งต่อข้อ',
  },
  {
    label: 'ทุกชั้น: วิทย์ ไฟฟ้า & แรง (10 ข้อ)',
    title: 'การบ้านวิทย์ประจำวัน: วงจรไฟฟ้า แรง และความหนาแน่น',
    targetGradeLevel: 'ALL',
    maxAttemptsPerQuestion: 1,
    subject: 'science',
    topic: 'ไฟฟ้า',
    targetQuestions: 10,
    targetMinAccuracyPct: 70,
    rewardCoins: 45,
    noteTh: 'ดึงข้อสอบตรงตามระดับชั้นของแต่ละคน ตอบได้ 2 ครั้งต่อข้อ',
  },
];

interface AdminAssignmentsPanelProps {
  users?: AuthUser[];
}

interface MergedStudentItem {
  id: string;
  username: string;
  displayName: string;
  gradeLevel: GradeLevel;
  isOnline: boolean;
  currentLabel?: string;
  lastSeenAt?: string;
}

export const AdminAssignmentsPanel: React.FC<AdminAssignmentsPanelProps> = ({ users = [] }) => {
  const [data, setData] = useState<AdminAssignmentsOverviewResponse | null>(null);
  const [sseOnlineIds, setSseOnlineIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState('การบ้านคณิตประจำวัน: ฝึกโจทย์พื้นฐาน 10 ข้อ');
  const [subject, setSubject] = useState<LearningSubjectFilter>('math');
  const [topic, setTopic] = useState('');
  const [targetGradeLevel, setTargetGradeLevel] = useState<AssignmentGradeTarget>('ALL');
  const [maxAttemptsPerQuestion, setMaxAttemptsPerQuestion] = useState<number>(1);
  const [targetQuestions, setTargetQuestions] = useState('10');
  const [targetMinAccuracyPct, setTargetMinAccuracyPct] = useState('70');
  const [rewardCoins, setRewardCoins] = useState('45');
  const [dueAt, setDueAt] = useState(() => `${getBangkokDateKey()}T20:00`);
  const [targetMode, setTargetMode] = useState<'all' | 'selected'>('all');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [noteTh, setNoteTh] = useState('ตั้งใจทำทีละข้อ มีโอกาสตอบได้ 2 ครั้งต่อข้อ ถ้าผ่านเกณฑ์รับเหรียญทันที');
  const [trackerGradeFilter, setTrackerGradeFilter] = useState<'ANY' | AssignmentGradeTarget>('ANY');

  // Autopilot daily homework state
  const [autopilot, setAutopilot] = useState<AutopilotHomeworkResponse | null>(null);
  const [autoEnabled, setAutoEnabled] = useState(false); // ค่าเริ่มต้นปิด ตรงเซิร์ฟเวอร์ โหลด config สำเร็จแล้ว sync ทับ
  const [autoQuestions, setAutoQuestions] = useState('10');
  const [autoMinAcc, setAutoMinAcc] = useState('70');
  const [autoCoins, setAutoCoins] = useState('45');
  const [autoMaxAttempts, setAutoMaxAttempts] = useState<number>(1);
  const [autoSaving, setAutoSaving] = useState(false);
  const [lastUpdatedAtMs, setLastUpdatedAtMs] = useState<number | null>(null);
  const loadInFlightRef = useRef(false);
  const pollFailuresRef = useRef(0);
  const panelBusyRef = useRef(false);
  useEffect(() => { panelBusyRef.current = busy || autoSaving; }, [busy, autoSaving]);

  const loadData = useCallback(async (silent = false) => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [res, liveRes, autoRes] = await Promise.all([
        adminFetchAssignments(),
        adminFetchAllUserControls().catch(() => null),
        adminFetchAutopilotHomeworkConfig().catch(() => null),
      ]);
      setData(res);
      if (liveRes?.onlineUserIds) {
        setSseOnlineIds(liveRes.onlineUserIds);
      }
      if (autoRes) {
        setAutopilot(autoRes);
        if (!silent) {
          setAutoEnabled(autoRes.config.enabled);
          setAutoQuestions(String(autoRes.config.targetQuestions));
          setAutoMinAcc(String(autoRes.config.targetMinAccuracyPct));
          setAutoCoins(String(autoRes.config.rewardCoins));
          setAutoMaxAttempts(1);
        }
      }
      pollFailuresRef.current = 0;
      setLastUpdatedAtMs(Date.now());
    } catch (err) {
      pollFailuresRef.current += 1;
      if (isRateLimitError(err)) markBackgroundCooldown(null);
      // Never let a failed load masquerade as "0 homework": keep the
      // last good data on silent refresh and say the numbers may be
      // stale; a first-load failure shows the error at the top.
      setError(
        err instanceof Error
          ? err.message
          : 'โหลดรายการการบ้านไม่สำเร็จ ตัวเลขที่เห็นอาจไม่ใช่ค่าล่าสุด'
      );
    } finally {
      loadInFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  }, []);

  // 45s cadence (was 15s x 3 requests). Automatic cycles pause while
  // the tab is hidden, foreground work is busy, a 429 cooldown is
  // active, or a create/save action is mid-flight; returning to the
  // tab refreshes immediately. Manual refresh bypasses this gate.
  useEffect(() => {
    void loadData(false);
    let cancelled = false;
    let timer = 0;
    const gate = () =>
      shouldPollPanel({
        visible: document.visibilityState === 'visible',
        foregroundBusy: isForegroundBusy(),
        coolingDown: isBackgroundCoolingDown(),
        panelBusy: panelBusyRef.current,
        inFlight: loadInFlightRef.current,
      });
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (gate()) void loadData(true);
        schedule();
      }, nextPanelPollDelayMs(PANEL_POLL_INTERVAL_MS.assignments, pollFailuresRef.current));
    };
    const onVisible = () => {
      if (cancelled || document.visibilityState !== 'visible' || !gate()) return;
      window.clearTimeout(timer);
      void loadData(true);
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadData]);

  // Merge Firestore active students + SQLite/user_presence students + live SSE onlineUserIds
  const mergedStudents = useMemo<MergedStudentItem[]>(() => {
    const sseSet = new Set(sseOnlineIds);
    const map = new Map<string, MergedStudentItem>();

    // 1. Seed from server response (SQLite users + user_presence)
    for (const s of data?.students ?? []) {
      map.set(s.id, {
        id: s.id,
        username: s.username || s.id.slice(0, 10),
        displayName: s.displayName || s.username || s.id,
        gradeLevel: s.gradeLevel ?? 'P6',
        isOnline: Boolean(s.isOnline || sseSet.has(s.id)),
        currentLabel: s.currentLabel,
        lastSeenAt: s.lastSeenAt,
      });
    }

    // 2. Merge all active Firestore STUDENT accounts from AdminCenterView
    for (const u of users) {
      if (u.role !== 'STUDENT' || u.status !== 'ACTIVE' || u.adminHidden) continue;
      const existing = map.get(u.id);
      const fallbackUsername =
        u.username || (u.email && u.email.includes('@') ? u.email.split('@')[0] : u.id.slice(0, 10));
      map.set(u.id, {
        id: u.id,
        username: existing?.username || fallbackUsername,
        displayName: (u.displayName || '').trim() || existing?.displayName || fallbackUsername,
        gradeLevel: u.gradeLevel ?? existing?.gradeLevel ?? 'P6',
        isOnline: Boolean(existing?.isOnline || sseSet.has(u.id)),
        currentLabel: existing?.currentLabel,
        lastSeenAt: existing?.lastSeenAt,
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return a.displayName.localeCompare(b.displayName, 'th');
    });
  }, [data?.students, sseOnlineIds, users]);

  const gradeScopedStudents = useMemo(
    () =>
      targetGradeLevel === 'ALL'
        ? mergedStudents
        : mergedStudents.filter((s) => s.gradeLevel === targetGradeLevel),
    [mergedStudents, targetGradeLevel]
  );

  const onlineStudents = useMemo(
    () => gradeScopedStudents.filter((s) => s.isOnline),
    [gradeScopedStudents]
  );

  const studentLookup = useMemo(
    () => new Map(mergedStudents.map((s) => [s.id, s])),
    [mergedStudents]
  );

  // Enrich assignment submission/pending tracker using the complete Firestore + Server student pool
  const enrichedAssignments = useMemo(() => {
    if (!data?.assignments) return [];
    return data.assignments.map((hw) => {
      const gradeTag: AssignmentGradeTarget = hw.targetGradeLevel ?? 'ALL';
      // Same targeting as the server counters, visible students only:
      // explicit student list overrides grade; hidden/test accounts in
      // the list never become phantom pending students.
      const targetPool =
        hw.targetStudentIds.length > 0
          ? mergedStudents.filter((st) => hw.targetStudentIds.includes(st.id))
          : hw.targetGradeLevels && hw.targetGradeLevels.length > 0
            ? mergedStudents.filter((st) => hw.targetGradeLevels!.includes(st.gradeLevel))
            : gradeTag === 'ALL'
              ? mergedStudents
              : mergedStudents.filter((st) => st.gradeLevel === gradeTag);

      const visibleSubmissions = hw.submissions.filter((sub) => studentLookup.has(sub.studentId));
      const submittedIdSet = new Set(visibleSubmissions.map((s) => s.studentId));
      const enrichedSubmissions = visibleSubmissions.map((sub) => {
        const known = studentLookup.get(sub.studentId);
        return {
          ...sub,
          studentName: known?.displayName || sub.studentName || sub.studentId,
          studentUsername: known?.username || sub.studentUsername || sub.studentId,
          studentGradeLevel: known?.gradeLevel ?? sub.studentGradeLevel,
        };
      });

      const pendingStudents = targetPool
        .filter((st) => !submittedIdSet.has(st.id))
        .map((st) => ({
          id: st.id,
          displayName: st.displayName,
          username: st.username,
          gradeLevel: st.gradeLevel,
          isOnline: st.isOnline,
        }));

      return {
        ...hw,
        targetGradeLevel: gradeTag,
        maxAttemptsPerQuestion: 1,
        totalAssigned: targetPool.length,
        submittedCount: enrichedSubmissions.length,
        passedCount: enrichedSubmissions.filter((sub) => sub.passed).length,
        submissions: enrichedSubmissions,
        pendingStudents,
      };
    });
  }, [data?.assignments, mergedStudents, studentLookup]);

  const filteredAssignments = useMemo(() => {
    if (trackerGradeFilter === 'ANY') return enrichedAssignments;
    return enrichedAssignments.filter((hw) => hw.targetGradeLevel === trackerGradeFilter);
  }, [enrichedAssignments, trackerGradeFilter]);

  const handleToggleStudent = (uid: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetMode === 'selected' && selectedStudentIds.length === 0) {
      setError('กรุณาเลือกนักเรียนอย่างน้อย 1 คน หรือเปลี่ยนเป็น "นักเรียนทั้งหมด"');
      return;
    }
    const tq = Number(targetQuestions);
    const acc = Number(targetMinAccuracyPct);
    const coins = Number(rewardCoins);
    if (!Number.isInteger(tq) || tq < 3 || tq > 30) {
      setError('จำนวนข้อต้องอยู่ระหว่าง 3–30 ข้อ');
      return;
    }
    if (!Number.isFinite(acc) || acc < 50 || acc > 100) {
      setError('เกณฑ์ผ่านต้องอยู่ระหว่าง 50–100%');
      return;
    }
    if (!Number.isInteger(coins) || coins < 10 || coins > 300) {
      setError('โบนัสเหรียญต้องอยู่ระหว่าง 10–300 เหรียญ');
      return;
    }
    if (dueAt && new Date(`${dueAt}+07:00`).getTime() <= Date.now()) {
      setError('วันกำหนดส่งต้องอยู่ในอนาคต (เวลาไทย)');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const allowedSelectedIds =
        targetMode === 'selected'
          ? selectedStudentIds.filter((id) => gradeScopedStudents.some((s) => s.id === id))
          : [];
      if (targetMode === 'selected' && allowedSelectedIds.length === 0) {
        setError('กรุณาเลือกนักเรียนอย่างน้อย 1 คนในระดับชั้นที่กำหนด');
        setBusy(false);
        return;
      }
      await adminCreateAssignment({
        title: title.trim(),
        subject,
        topic: topic.trim(),
        targetGradeLevel,
        maxAttemptsPerQuestion,
        targetQuestions: tq,
        targetMinAccuracyPct: acc,
        rewardCoins: coins,
        dueAt,
        targetStudentIds: allowedSelectedIds,
        noteTh: noteTh.trim(),
      });
      setMessage(
        `สั่งการบ้าน "${title.trim()}" (${ASSIGNMENT_GRADE_SHORT_LABELS[targetGradeLevel]} · ตอบได้ ${maxAttemptsPerQuestion} ครั้ง/ข้อ) เรียบร้อยแล้ว`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างการบ้านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (id: string, hwTitle: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await adminArchiveAssignment(id);
      setMessage(`ปิดรับการบ้าน "${hwTitle}" เรียบร้อยแล้ว`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ปิดการบ้านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const gradeOverviewStats = useMemo(() => {
    return (['P4', 'P5', 'P6'] as const).map((g) => {
      const studentsInGrade = mergedStudents.filter((s) => s.gradeLevel === g).length;
      const targetsGrade = (hw: (typeof enrichedAssignments)[number]) =>
        hw.targetStudentIds.length > 0
          ? mergedStudents.some(
              (st) => st.gradeLevel === g && hw.targetStudentIds.includes(st.id)
            )
          : hw.targetGradeLevels && hw.targetGradeLevels.length > 0
            ? hw.targetGradeLevels.includes(g)
            : hw.targetGradeLevel === g || hw.targetGradeLevel === 'ALL';
      const activeHwForGrade = enrichedAssignments.filter(
        (hw) => hw.active && targetsGrade(hw)
      ).length;
      const gradeOnlyHw = enrichedAssignments.filter(
        (hw) =>
          hw.active &&
          hw.targetStudentIds.length === 0 &&
          ((hw.targetGradeLevels?.length ?? 0) > 0
            ? hw.targetGradeLevels!.length === 1 && hw.targetGradeLevels![0] === g
            : hw.targetGradeLevel === g)
      ).length;
      return { grade: g, studentsInGrade, activeHwForGrade, gradeOnlyHw };
    });
  }, [enrichedAssignments, mergedStudents]);

  const handleSaveAutopilot = async (nextEnabled = autoEnabled) => {
    const tq = Math.max(5, Math.min(30, Math.round(Number(autoQuestions) || 10)));
    const acc = Math.max(50, Math.min(95, Math.round(Number(autoMinAcc) || 70)));
    const coins = Math.max(10, Math.min(200, Math.round(Number(autoCoins) || 45)));
    const attempts = autoMaxAttempts === 1 ? 1 : 2;
    setAutoSaving(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await adminUpdateAutopilotHomeworkConfig({
        enabled: nextEnabled,
        targetQuestions: tq,
        targetMinAccuracyPct: acc,
        rewardCoins: coins,
        maxAttemptsPerQuestion: attempts,
      });
      setAutopilot(updated);
      setAutoEnabled(updated.config.enabled);
      setAutoQuestions(String(updated.config.targetQuestions));
      setAutoMinAcc(String(updated.config.targetMinAccuracyPct));
      setAutoCoins(String(updated.config.rewardCoins));
      setAutoMaxAttempts(1);
      setMessage(
        updated.config.enabled
          ? `เปิดโหมดสั่งการบ้านอัตโนมัติแล้ว (${tq} ข้อ · ตอบได้ ${attempts} ครั้ง/ข้อ · เกณฑ์ผ่าน ${acc}% · +${coins} เหรียญ)`
          : 'พักโหมดสั่งการบ้านอัตโนมัติชั่วคราวแล้ว (ยังสั่งการบ้านเองด้านล่างได้ตามปกติ)'
      );
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกตั้งค่าโหมดอัตโนมัติไม่สำเร็จ');
    } finally {
      setAutoSaving(false);
    }
  };

  const homeworkTotals = data?.homeworkTotals ?? null;
  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
          {!data &&
            ' ตัวเลขด้านล่างยังไม่ใช่ข้อมูลจริง (แสดง — ไม่ใช่ศูนย์) กดรีเฟรชเพื่อลองอีกครั้ง'}
        </div>
      )}
      {/* Headline totals: same Turso truth and definitions as analysis */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ['การบ้านทั้งหมด', homeworkTotals?.open],
            ['ส่งแล้ว', homeworkTotals?.submitted],
            ['ค้างส่ง', homeworkTotals?.pending],
            ['เกินกำหนด', homeworkTotals?.overdue],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">{label}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {value ?? '—'}
            </div>
          </div>
        ))}
      </div>
      <p className="-mt-3 text-[11px] text-slate-500">
        นับเฉพาะนักเรียนจริงที่แสดงอยู่ เกินกำหนดเป็นส่วนหนึ่งของค้างส่ง ไม่บวกซ้ำ
      </p>
      {/* Per-student homework truth: same counts as student analysis */}
      {(data?.homeworkSummary?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold text-slate-700">
            สรุปการบ้านรายคน · ออนไลน์ตอนนี้ {data?.onlineNow ?? 0} คน
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {data!.homeworkSummary!.map((row) => (
              <span
                key={row.studentId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-700"
              >
                <span
                  className={`h-2 w-2 rounded-full ${row.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}`}
                />
                {row.displayName} · เปิด {row.open} · ค้าง {row.pending}
                {row.overdue > 0 ? ` (เกินกำหนด ${row.overdue})` : ''} · ส่งแล้ว {row.submitted}
              </span>
            ))}
          </div>
        </div>
      )}
      {/* Grade-Level Homework Overview Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {gradeOverviewStats.map((item) => {
          const active = trackerGradeFilter === item.grade;
          return (
            <button
              key={item.grade}
              type="button"
              onClick={() =>
                setTrackerGradeFilter((cur) => (cur === item.grade ? 'ANY' : item.grade))
              }
              className={`rounded-xl border p-4 text-left transition-colors ${
                active
                  ? 'border-[#0F4C81] bg-sky-50/70'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-bold ${GRADE_BADGE_STYLES[item.grade]}`}
                >
                  ระดับชั้น {ASSIGNMENT_GRADE_SHORT_LABELS[item.grade]}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                  {item.studentsInGrade} คน
                </span>
              </div>
              <div className="mt-2 font-mono text-xs text-slate-700 tabular-nums">
                งานที่เปิดรับ: <strong>{item.activeHwForGrade} ชุด</strong>{' '}
                <span className="text-slate-400">(เฉพาะชั้นนี้ {item.gradeOnlyHw} ชุด)</span>
              </div>
            </button>
          );
        })}
      </div>
      {/* Autopilot Daily Homework Mode */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F4C81]">
                <Sparkles className="h-3.5 w-3.5" />
                โหมด Autopilot สั่งการบ้านอัตโนมัติรายวัน
              </span>
              <span className="text-slate-300">·</span>
              <span
                className={`font-semibold ${
                  autoEnabled ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {autoEnabled ? 'เปิดทำงานอัตโนมัติ' : 'พักการทำงานชั่วคราว'}
              </span>
              {autopilot?.todayGenerated && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-600">
                    สร้างชุดวันนี้ ({autopilot.todaySchedule.dayLabel}) เรียบร้อยแล้ว
                  </span>
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              ไม่ต้องเข้ามากดสั่งทุกวัน ระบบจะสร้างการบ้านชุดใหม่ให้นักเรียนทุกคนอัตโนมัติทุกวันหมุนเวียนครบ 5 วิชา โดยดึงข้อสอบตรงตามระดับชั้นของนักเรียนแต่ละคน (ป.4 / ป.5 / ป.6) และให้โอกาสตอบได้ 2 ครั้งต่อข้อ (กำหนดส่ง 21:00 น.)
            </p>
            <div className="mt-2 text-[11px] text-slate-500">
              ตารางหมุนเวียน: จันทร์ คณิต · อังคาร วิทย์ · พุธ อังกฤษ · พฤหัส ไทย · ศุกร์ สังคม · เสาร์–อาทิตย์ รวม 5 วิชา
            </div>
          </div>

          <button
            type="button"
            disabled={autoSaving}
            onClick={() => void handleSaveAutopilot(!autoEnabled)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-4 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
              autoEnabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {autoEnabled ? 'กำลังเปิด (คลิกเพื่อพัก)' : 'ปิดอยู่ (คลิกเพื่อเปิดอัตโนมัติ)'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">จำนวนข้อต่อวัน (5–30)</label>
            <input
              type="number"
              min={5}
              max={30}
              value={autoQuestions}
              onChange={(e) => setAutoQuestions(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">โอกาสตอบต่อข้อ</label>
            <div className="mt-1 flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800">1 ครั้ง/ข้อ + วิธีคิด</div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">เกณฑ์ผ่านขั้นต่ำ (50–95%)</label>
            <input
              type="number"
              min={50}
              max={95}
              value={autoMinAcc}
              onChange={(e) => setAutoMinAcc(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">โบนัสเหรียญ (10–200)</label>
            <input
              type="number"
              min={10}
              max={200}
              value={autoCoins}
              onChange={(e) => setAutoCoins(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={autoSaving}
              onClick={() => void handleSaveAutopilot(autoEnabled)}
              className="inline-flex min-h-[38px] w-full items-center justify-center rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {autoSaving ? 'กำลังบันทึก...' : 'บันทึกค่า Autopilot'}
            </button>
          </div>
        </div>
      </div>

      {/* Create Assignment Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              สั่งการบ้านรายวันให้นักเรียน (แยกระดับชั้น · รายบุคคล หรือ ทั้งห้อง)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              กำหนดระดับชั้น วิชา หัวข้อ โอกาสตอบต่อข้อ และโบนัสเหรียญ เมื่อนักเรียนทำส่งระบบตรวจและส่งข้อผิดเข้าคิวติวซ่อมให้ทันที
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
          <span className="text-[11px] text-slate-500">
            {lastUpdatedAtMs
              ? `อัปเดตล่าสุด ${formatPollClockTh(lastUpdatedAtMs)} น. · อัตโนมัติทุก 45 วิ (พักเมื่อซ่อนแท็บ)`
              : 'อัตโนมัติทุก 45 วิ (พักเมื่อซ่อนแท็บ)'}
          </span>
        </div>

        {/* Quick Presets */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500">ชุดการบ้านด่วน:</span>
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setTitle(p.title);
                setTargetGradeLevel(p.targetGradeLevel);
                setMaxAttemptsPerQuestion(p.maxAttemptsPerQuestion);
                setSubject(p.subject);
                setTopic(p.topic);
                setTargetQuestions(String(p.targetQuestions));
                setTargetMinAccuracyPct(String(p.targetMinAccuracyPct));
                setRewardCoins(String(p.rewardCoins));
                setNoteTh(p.noteTh);
                if (p.targetGradeLevel !== 'ALL') {
                  setSelectedStudentIds((prev) =>
                    prev.filter((id) => studentLookup.get(id)?.gradeLevel === p.targetGradeLevel)
                  );
                }
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-[#0F4C81]"
            >
              {p.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            {message}
          </div>
        )}

        <form onSubmit={handleCreate} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700">ชื่อการบ้าน</label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">ระดับชั้นเป้าหมาย</label>
            <select
              value={targetGradeLevel}
              onChange={(e) => {
                const nextGrade = e.target.value as AssignmentGradeTarget;
                setTargetGradeLevel(nextGrade);
                if (nextGrade !== 'ALL') {
                  setSelectedStudentIds((prev) =>
                    prev.filter((id) => studentLookup.get(id)?.gradeLevel === nextGrade)
                  );
                }
              }}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-[#0F4C81]"
            >
              {GRADE_TARGETS.map((g) => (
                <option key={g} value={g}>
                  {ASSIGNMENT_GRADE_LABELS[g]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">วิชา</label>
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value as LearningSubjectFilter)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            >
              {(Object.keys(SUBJECT_LABELS) as LearningSubjectFilter[]).map((sk) => (
                <option key={sk} value={sk}>
                  {SUBJECT_LABELS[sk]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">คำค้นหัวข้อ (ไม่บังคับ)</label>
            <input
              type="text"
              maxLength={100}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="เช่น เศษส่วน, ร้อยละ, ไฟฟ้า"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">จำนวนข้อ (3–30)</label>
            <input
              type="number"
              min={3}
              max={30}
              value={targetQuestions}
              onChange={(e) => setTargetQuestions(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">โอกาสตอบต่อข้อ</label>
            <div className="mt-1 flex min-h-[40px] items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">1 ครั้ง/ข้อ พร้อมเลือกวิธีคิดก่อนเห็นเฉลย</div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">เกณฑ์ผ่านขั้นต่ำ (%)</label>
            <input
              type="number"
              min={50}
              max={100}
              value={targetMinAccuracyPct}
              onChange={(e) => setTargetMinAccuracyPct(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">โบนัสเหรียญเมื่อผ่าน</label>
            <input
              type="number"
              min={10}
              max={300}
              value={rewardCoins}
              onChange={(e) => setRewardCoins(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">กำหนดส่ง</label>
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-12">
            <label className="block text-xs font-semibold text-slate-700">ข้อความฝากถึงนักเรียน</label>
            <input
              type="text"
              maxLength={300}
              value={noteTh}
              onChange={(e) => setNoteTh(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            />
          </div>

          {/* Target Student Selector */}
          <div className="md:col-span-12 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <Users className="h-4 w-4 text-[#0F4C81]" />
                  กลุ่มเป้าหมาย:
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={targetMode === 'all'}
                    onChange={() => setTargetMode('all')}
                  />
                  <span>
                    {targetGradeLevel === 'ALL'
                      ? `นักเรียนทุกคนที่ใช้งานอยู่ (${gradeScopedStudents.length} คน)`
                      : `นักเรียนระดับ ${ASSIGNMENT_GRADE_SHORT_LABELS[targetGradeLevel]} ทุกคน (${gradeScopedStudents.length} คน)`}
                  </span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={targetMode === 'selected'}
                    onChange={() => setTargetMode('selected')}
                  />
                  <span>เลือกเฉพาะนักเรียนรายบุคคล</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                    onlineStudents.length > 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <Radio
                    className={`h-3 w-3 ${
                      onlineStudents.length > 0 ? 'text-emerald-600 animate-pulse' : 'text-slate-400'
                    }`}
                  />
                  ออนไลน์อยู่ตอนนี้ {onlineStudents.length} คน
                </span>
                {onlineStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetMode('selected');
                      setSelectedStudentIds(onlineStudents.map((s) => s.id));
                    }}
                    className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                  >
                    เลือกเฉพาะที่ออนไลน์ ({onlineStudents.length} คน)
                  </button>
                )}
              </div>
            </div>

            {targetMode === 'selected' && (
              <div className="flex flex-wrap gap-2">
                {gradeScopedStudents.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    ยังไม่พบบัญชีนักเรียนในระดับชั้นที่เลือก
                  </div>
                ) : (
                  gradeScopedStudents.map((st) => {
                    const checked = selectedStudentIds.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleToggleStudent(st.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          checked
                            ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold'
                            : st.isOnline
                              ? 'border-emerald-300 bg-emerald-50/50 text-slate-800 hover:bg-emerald-50'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            st.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                          title={st.isOnline ? 'กำลังออนไลน์' : 'ออฟไลน์'}
                        />
                        {checked ? '✓ ' : ''}
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${GRADE_BADGE_STYLES[st.gradeLevel]}`}
                        >
                          {ASSIGNMENT_GRADE_SHORT_LABELS[st.gradeLevel]}
                        </span>
                        <span>{st.displayName}</span>
                        <span className="text-[11px] text-slate-500">(@{st.username})</span>
                        {st.isOnline && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            ออนไลน์{st.currentLabel ? ` · ${st.currentLabel}` : ''}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-12 flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              <ClipboardPlus className="h-4 w-4" />
              {busy ? 'กำลังบันทึก...' : 'ส่งการบ้านให้นักเรียนทันที'}
            </button>
          </div>
        </form>
      </div>

      {/* Assignment Submission Tracker */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              ติดตามสถานะการส่งการบ้าน ({filteredAssignments.length} รายการ)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              ดูทันทีว่านักเรียนแต่ละระดับชั้นส่งแล้วหรือยัง ได้คะแนนเท่าไร และใครยังไม่ส่ง
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'ANY', label: 'ทั้งหมด' },
                { id: 'ALL', label: 'ทุกระดับชั้น' },
                { id: 'P4', label: 'ป.4' },
                { id: 'P5', label: 'ป.5' },
                { id: 'P6', label: 'ป.6' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTrackerGradeFilter(tab.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  trackerGradeFilter === tab.id
                    ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAssignments.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
            ยังไม่มีการบ้านในกลุ่มระดับชั้นที่เลือก ใช้ฟอร์มด้านบนเพื่อสั่งการบ้านได้เลยครับ
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {filteredAssignments.map((hw) => (
              <div
                key={hw.id}
                className={`rounded-xl border p-4 ${
                  hw.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${GRADE_BADGE_STYLES[hw.targetGradeLevel]}`}
                      >
                        {ASSIGNMENT_GRADE_SHORT_LABELS[hw.targetGradeLevel]}
                      </span>
                      <strong className="text-[#0F4C81]">{SUBJECT_LABELS[hw.subject]}</strong> ·{' '}
                      {hw.targetQuestions} ข้อ · ตอบได้ {hw.maxAttemptsPerQuestion} ครั้ง/ข้อ · ผ่าน{' '}
                      {hw.targetMinAccuracyPct}% ·{' '}
                      <span className="inline-flex items-center gap-1 font-mono text-amber-700 tabular-nums">
                        <Coins className="h-3 w-3" />+{hw.rewardCoins} เหรียญ
                      </span>{' '}
                      {!hw.active && <strong className="text-slate-600">· [ปิดรับแล้ว]</strong>}
                    </div>
                    <h4 className="mt-0.5 text-sm font-bold text-slate-900">{hw.title}</h4>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      ส่งแล้ว {hw.submittedCount}/{hw.totalAssigned} คน (ผ่านเกณฑ์ {hw.passedCount} คน) ·
                      สร้างเมื่อ {formatDateTimeTh(hw.createdAt)}
                    </div>
                  </div>
                  {hw.active && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleArchive(hw.id, hw.title)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      ปิดรับงาน
                    </button>
                  )}
                </div>

                {/* Submitted & Pending Breakdown */}
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2 text-xs">
                  <div>
                    <div className="font-semibold text-emerald-800">
                      ส่งแล้ว ({hw.submissions.length})
                    </div>
                    {hw.submissions.length === 0 ? (
                      <div className="mt-1 text-slate-400">ยังไม่มีผู้ส่งงาน</div>
                    ) : (
                      <ul className="mt-1.5 space-y-1">
                        {hw.submissions.map((sub) => (
                          <li
                            key={sub.id}
                            className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-[11px] text-slate-700"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2
                                className={`h-3.5 w-3.5 ${
                                  sub.passed ? 'text-emerald-600' : 'text-amber-600'
                                }`}
                              />
                              {sub.studentGradeLevel && (
                                <span
                                  className={`rounded border px-1 py-0.2 text-[10px] font-bold ${GRADE_BADGE_STYLES[sub.studentGradeLevel]}`}
                                >
                                  {ASSIGNMENT_GRADE_SHORT_LABELS[sub.studentGradeLevel]}
                                </span>
                              )}
                              {sub.studentName || sub.studentId}
                            </span>
                            <span className="float-right font-mono font-semibold tabular-nums">
                              {sub.score}/{sub.totalQuestions} ({sub.accuracyPct}%)
                            </span>
                            {(sub.firstAnswers?.length ?? 0) > 0 && (
                              <details className="mt-2 clear-both">
                                <summary className="cursor-pointer font-semibold text-[#0F4C81]">
                                  ดูคำตอบแรก วิธีคิด เวลา และครั้งที่กดซ้ำ
                                </summary>
                                <div className="mt-2 space-y-2">
                                  {sub.firstAnswers!.map((a, i) => (
                                    <div key={a.questionId} className="rounded border border-slate-200 bg-white p-2">
                                      <div className="font-semibold text-slate-900">
                                        ข้อ {i + 1}: {a.isCorrect ? 'ถูก' : 'ผิด'} · คำตอบแรก {a.selectedText || a.selectedIndex + 1}
                                      </div>
                                      {a.questionText && <div className="mt-1 text-slate-600">{a.questionText}</div>}
                                      <div className="mt-1">วิธีคิด: {a.reasoningChoiceText || '-'}</div>
                                      {a.reasoningText && <div>วิธีทำที่เขียน: {a.reasoningText}</div>}
                                      <div className="mt-1 text-slate-500">
                                        เวลา {a.answeredAt ? new Date(a.answeredAt).toLocaleString('th-TH') : '-'} ·
                                        พยายามกดซ้ำ {a.repeatAttempts} ครั้ง (ข้อมูลประกอบ ไม่ใช่ข้อสรุปว่าเดา)
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </details>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="font-semibold text-amber-800">
                      ยังไม่ส่ง ({hw.pendingStudents.length})
                    </div>
                    {hw.pendingStudents.length === 0 ? (
                      <div className="mt-1 text-emerald-700">ส่งครบทุกคนแล้ว!</div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-slate-600 leading-relaxed">
                        {hw.pendingStudents.map((st, idx) => (
                          <span key={st.id}>
                            {idx > 0 && ' · '}
                            {st.isOnline && (
                              <span
                                className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle"
                                title="ออนไลน์"
                              />
                            )}
                            [{ASSIGNMENT_GRADE_SHORT_LABELS[st.gradeLevel]}] {st.displayName} (@{st.username})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
