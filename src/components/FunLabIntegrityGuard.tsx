import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, ShieldAlert } from 'lucide-react';
import {
  INTEGRITY_LIMITS,
  evaluateIntegrity,
  minReadingSec,
  isIntegrityAdminRole,
  shouldWarnBeforeUnloadOnLastRefresh,
} from '../lib/integrityPolicy';
import {
  createEmptyFunLabIntegrityCounts,
  createFunLabAttemptId,
} from '../lib/funLabIntegrity';
import type {
  FunLabIntegrityContext,
  FunLabIntegrityCounts,
  FunLabIntegrityEventType,
  FunLabSubject,
  FunLabUnitKind,
} from '../lib/funLabIntegrity';
import {
  heartbeatFunLabIntegrity,
  reportFunLabIntegrityEvent,
} from '../lib/funLabIntegrityClient';

/**
 * ตัวเฝ้ากันตุจริต Fun Lab (ด่านไต่ระดับ + ห้องทดลองภาพ ทั้ง 3 วิชา)
 * ใช้เกณฑ์กลาง INTEGRITY_LIMITS / evaluateIntegrity ชุดเดียวกับ ExamRunner:
 * เตือนก่อนเสมอ สลับแท็บครั้งเดียวแค่เตือน เกินเกณฑ์ยกเลิกชุด/ภารกิจทันที
 * ทุกเหตุการณ์ส่งไปบันทึก integrity_events บน Turso ให้แอดมินเห็น
 *
 * กันผลบวกลวงแบบเดียวกับข้อสอบหลัก:
 * - visibilitychange + blur + fullscreenchange จากการสลับครั้งเดียว นับครั้งเดียว (dedup 2.5 วิ)
 * - Ctrl+C กับ copy event จากการกดครั้งเดียว นับครั้งเดียว (dedup 1 วิ)
 * - ห้องทดลองภาพเริ่มนับเมื่อเด็กแตะทำภารกิจครั้งแรก ไม่นับตอนแค่เปิดดู
 * - ไม่นับ "ตอบเร็ว/กดรัว" ในห้องทดลองภาพ เพราะการลาก/กดชิ้นส่วนคือวิธีเล่นปกติ
 *   และมีแค่ 3 ภารกิจต่อห้อง ต่ำกว่าเกณฑ์ตอบเร็วติดกัน 5 ข้ออยู่แล้ว
 *   (สัญญาณอื่นทุกตัวใช้เกณฑ์เดียวกันเป๊ะ)
 */

export interface FunLabIntegrityContextBase {
  subject: FunLabSubject;
  kind: FunLabUnitKind;
  unitId: string;
  unitTitleTh: string;
}

export interface FunLabIntegrityGuard {
  alert: string | null;
  dismissAlert: () => void;
  cancelled: { reasonTh: string; reasonCode: string } | null;
  isCancelled: () => boolean;
  /** เซิร์ฟเวอร์ตอบ 409 INTEGRITY_CANCELLED ตอนส่งผล ให้แสดงแผงยกเลิกชุดเดียวกัน */
  cancelFromServer: (reasonTh: string) => void;
  getCounts: () => FunLabIntegrityCounts;
  /** payload ส่งไปกับ lab-complete / stage-complete ให้เซิร์ฟเวอร์ตรวจซ้ำก่อนบันทึกผ่าน */
  getSubmitPayload: () =>
    | { context: FunLabIntegrityContext; counts: FunLabIntegrityCounts }
    | undefined;
  /** เรียกเมื่อข้อใหม่ปรากฏบนจอ (ด่านไต่ระดับ) */
  noteQuestionShown: () => void;
  /** เรียกเมื่อกดตรวจคำตอบครั้งแรกของข้อนั้น (ด่านไต่ระดับ) */
  noteAnswerChecked: (promptText: string, questionIndex: number) => void;
  /** เรียกทุกครั้งที่กดเลือกตัวเลือก (ด่านไต่ระดับ) */
  recordChoiceClick: () => void;
}

interface UseFunLabIntegrityGuardOptions {
  active: boolean;
  /** เปลี่ยนค่า = ชุด/ภารกิจใหม่ ตัวนับเริ่มใหม่ (seed ใหม่ / เริ่มภารกิจใหม่) */
  attemptKey: string;
  context: FunLabIntegrityContextBase | null;
  /** ห้องทดลองภาพ: เริ่มเฝ้าหลังแตะทำภารกิจครั้งแรก */
  armOnFirstInteraction?: boolean;
  /** role จาก session เซิร์ฟเวอร์ ใช้ยกเว้นการนับรีเฟรชสำหรับแอดมิน */
  userRole?: string;
}

export function useFunLabIntegrityGuard(
  options: UseFunLabIntegrityGuardOptions
): FunLabIntegrityGuard {
  const { active, attemptKey, context, armOnFirstInteraction = false, userRole } = options;
  const userRoleRef = useRef(userRole);
  userRoleRef.current = userRole;
  const integrityAdminExempt = isIntegrityAdminRole(userRole);

  const [alert, setAlert] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState<{ reasonTh: string; reasonCode: string } | null>(
    null
  );
  const [armed, setArmed] = useState(false);

  const countsRef = useRef<FunLabIntegrityCounts>(createEmptyFunLabIntegrityCounts());
  const cancelledRef = useRef(false);
  const contextRef = useRef<FunLabIntegrityContextBase | null>(context);
  contextRef.current = context;
  const activeRef = useRef(active);
  activeRef.current = active;
  const armedRef = useRef(false);
  armedRef.current = armed;

  const awayStartMsRef = useRef<number | null>(null);
  const lastSwitchMsRef = useRef(0);
  const lastCopyMsRef = useRef(0);
  const lastShortcutMsRef = useRef(0);
  const lastSplitMsRef = useRef(0);
  const enteredFullscreenRef = useRef(false);
  const initialViewportWidthRef = useRef(0);
  const rapidStreakRef = useRef(0);
  const choiceClickTimesRef = useRef<number[]>([]);
  const questionEnteredAtMsRef = useRef(Date.now());

  // ชุดใหม่ (attemptKey เปลี่ยน) = attemptId ใหม่ + ตัวนับเริ่มศูนย์ทันที
  const attemptRef = useRef<{ key: string; attemptId: string } | null>(null);
  if (!attemptRef.current || attemptRef.current.key !== attemptKey) {
    attemptRef.current = {
      key: attemptKey,
      attemptId: context
        ? createFunLabAttemptId(context.subject, context.kind, context.unitId)
        : `funlab-inactive-${Date.now().toString(36)}`,
    };
    countsRef.current = createEmptyFunLabIntegrityCounts();
    cancelledRef.current = false;
    rapidStreakRef.current = 0;
    choiceClickTimesRef.current = [];
    awayStartMsRef.current = null;
    lastSwitchMsRef.current = 0;
    questionEnteredAtMsRef.current = Date.now();
  }

  const buildContext = useCallback((): FunLabIntegrityContext | null => {
    const ctx = contextRef.current;
    if (!ctx || !attemptRef.current) return null;
    return { ...ctx, attemptId: attemptRef.current.attemptId };
  }, []);

  const cancelLocal = useCallback((reasonTh: string, reasonCode: string) => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    setCancelled({ reasonTh, reasonCode });
    setAlert(
      `ชุดนี้ถูกยกเลิก: ${reasonTh} — ไม่ให้คะแนน ไม่บันทึกผ่าน ต้องเริ่มทำใหม่`
    );
  }, []);

  const recordEvent = useCallback(
    (
      type: FunLabIntegrityEventType,
      alertText: string | null,
      opts?: { detail?: string; durationAwaySec?: number; questionIndex?: number; showBanner?: boolean }
    ) => {
      if (isIntegrityAdminRole(userRoleRef.current)) return; // แอดมินยกเว้นทุกกฎ
      if (!activeRef.current || !armedRef.current || cancelledRef.current) return;
      const ctx = buildContext();
      if (!ctx) return;
      const counts = countsRef.current;
      const awaySec =
        typeof opts?.durationAwaySec === 'number' && opts.durationAwaySec > 0
          ? Math.min(3600, Math.round(opts.durationAwaySec))
          : undefined;

      switch (type) {
        case 'tab_switch':
          counts.tabSwitchCount += 1;
          break;
        case 'fullscreen_exit':
          counts.fullscreenExitCount += 1;
          break;
        case 'copy_attempt':
          counts.copyAttemptCount += 1;
          break;
        case 'paste_attempt':
          counts.pasteAttemptCount += 1;
          break;
        case 'shortcut_attempt':
          counts.shortcutAttemptCount += 1;
          break;
        case 'split_screen_resize':
          counts.splitScreenCount += 1;
          break;
        case 'rapid_guess':
          counts.rapidGuessCount += 1;
          counts.rapidStreakMax = Math.max(counts.rapidStreakMax, rapidStreakRef.current);
          break;
        case 'rapid_click':
          counts.rapidClickCount += 1;
          break;
        case 'page_refresh':
          counts.refreshCount += 1;
          break;
        case 'concurrent_session':
          counts.concurrentCount += 1;
          break;
        case 'tab_return':
          if (awaySec !== undefined) {
            counts.awayTotalSec += awaySec;
            counts.awayMaxSec = Math.max(counts.awayMaxSec, awaySec);
          }
          break;
        default:
          break;
      }

      const verdict = evaluateIntegrity(counts, {
        latestAwaySec: awaySec,
        rapidStreak: rapidStreakRef.current,
        exemptAll: isIntegrityAdminRole(userRoleRef.current),
      });

      void reportFunLabIntegrityEvent({
        context: ctx,
        eventType: type,
        detail: opts?.detail ?? alertText ?? type,
        counts: { ...counts },
        ...(awaySec !== undefined ? { durationAwaySec: awaySec } : {}),
        ...(opts?.questionIndex !== undefined ? { questionIndex: opts.questionIndex } : {}),
        ...(verdict.cancel ? { reasonCode: verdict.reasonCode } : {}),
      }).then((res) => {
        // เซิร์ฟเวอร์เห็นเกินเกณฑ์ (เช่น เปิดซ้อนอีกเครื่อง) ให้ยกเลิกตามเซิร์ฟเวอร์ด้วย
        if (res.cancelled && res.reasonTh) {
          cancelLocal(res.reasonTh, res.reasonCode ?? 'integrity_cancel');
        }
      });

      if (verdict.cancel && verdict.reasonTh) {
        cancelLocal(verdict.reasonTh, verdict.reasonCode ?? 'integrity_cancel');
        return;
      }
      if (alertText && (opts?.showBanner ?? true)) {
        setAlert(alertText);
      }
    },
    [buildContext, cancelLocal]
  );

  // รีเซ็ตสถานะหน้าจอเมื่อเริ่มชุด/ภารกิจใหม่ + ตรวจรีเฟรชหน้าระหว่างทำ
  useEffect(() => {
    setCancelled(null);
    setAlert(null);
    setArmed(active && !armOnFirstInteraction);
    enteredFullscreenRef.current = Boolean(document.fullscreenElement);
    initialViewportWidthRef.current = window.innerWidth;
    if (!active || !context) return;

    const unitKey = `${context.subject}:${context.kind}:${context.unitId}`;
    try {
      const w = window as unknown as { __smartM1LoadId?: string };
      if (!w.__smartM1LoadId) {
        w.__smartM1LoadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      const loadId = w.__smartM1LoadId;
      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      const activeKey = `funlab-integrity-active:${unitKey}`;
      const refreshKey = `funlab-integrity-refresh:${unitKey}`;
      const prevActiveRaw = sessionStorage.getItem(activeKey);
      const prevActive = prevActiveRaw
        ? (JSON.parse(prevActiveRaw) as { loadId?: string; at?: number })
        : null;
      const wasActiveBeforeReload =
        nav?.type === 'reload' &&
        prevActive?.loadId &&
        prevActive.loadId !== loadId &&
        Date.now() - (prevActive.at ?? 0) < 30 * 60 * 1000;

      if (wasActiveBeforeReload && !isIntegrityAdminRole(userRoleRef.current)) {
        const prevRefreshRaw = sessionStorage.getItem(refreshKey);
        const prevRefresh = prevRefreshRaw
          ? (JSON.parse(prevRefreshRaw) as { count?: number; consumedLoadId?: string })
          : null;
        if (prevRefresh?.consumedLoadId !== loadId) {
          const nextCount = (prevRefresh?.count ?? 0) + 1;
          sessionStorage.setItem(
            refreshKey,
            JSON.stringify({ count: nextCount, consumedLoadId: loadId })
          );
          // นับรีเฟรชครั้งนี้เข้าชุดใหม่ที่กำลังเริ่ม (เตือนก่อน ครบเกณฑ์ยกเลิก)
          countsRef.current.refreshCount = Math.max(0, nextCount - 1);
          armedRef.current = true;
          recordEvent(
            'page_refresh',
            `เตือน: รีเฟรชหน้าระหว่างทำ (ครั้งที่ ${nextCount}/${INTEGRITY_LIMITS.refreshMax}) ครบ ${INTEGRITY_LIMITS.refreshMax} ครั้งชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
            { detail: `รีเฟรชหน้าระหว่างทำ Fun Lab ครั้งที่ ${nextCount}` }
          );
          if (!armOnFirstInteraction) setArmed(true);
          else armedRef.current = false;
        }
      } else if (nav?.type !== 'reload') {
        // เริ่มชุดใหม่ในหน้าเดิม (ชุดก่อนจบ/ถูกทิ้งแล้ว) ล้างตัวนับรีเฟรชเก่า กันผลบวกลวง
        sessionStorage.removeItem(refreshKey);
      }
    } catch {
      // sessionStorage ใช้ไม่ได้ ข้ามการตรวจรีเฟรช
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptKey]);

  // ทำเครื่องหมายว่าชุดนี้กำลังทำอยู่ (ใช้ตรวจรีเฟรช) เมื่อเริ่มเฝ้าจริง
  useEffect(() => {
    if (!active || !armed || !context) return;
    try {
      const w = window as unknown as { __smartM1LoadId?: string };
      if (!w.__smartM1LoadId) {
        w.__smartM1LoadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      sessionStorage.setItem(
        `funlab-integrity-active:${context.subject}:${context.kind}:${context.unitId}`,
        JSON.stringify({ loadId: w.__smartM1LoadId, at: Date.now() })
      );
    } catch {
      // ไม่เป็นไร
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, armed, attemptKey]);

  // ห้องทดลองภาพ: เริ่มเฝ้าเมื่อแตะทำภารกิจครั้งแรก
  useEffect(() => {
    if (!active || !armOnFirstInteraction || armed) return;
    const arm = () => setArmed(true);
    window.addEventListener('pointerdown', arm, { capture: true, once: true });
    return () => window.removeEventListener('pointerdown', arm, { capture: true });
  }, [active, armOnFirstInteraction, armed, attemptKey]);

  // ตัวเฝ้าหลัก: สลับแท็บ/แอป ออกเต็มจอ แบ่งครึ่งจอ วางข้อความ คัดลอก ปุ่มลัด
  useEffect(() => {
    if (!active || !armed || cancelled || integrityAdminExempt) return;

    const triggerAwayStart = (reason: 'tab_hidden' | 'window_blur') => {
      if (cancelledRef.current) return;
      const now = Date.now();
      if (awayStartMsRef.current === null) awayStartMsRef.current = now;
      if (now - lastSwitchMsRef.current < 2500) return;
      lastSwitchMsRef.current = now;
      const nextTotal =
        countsRef.current.tabSwitchCount + countsRef.current.fullscreenExitCount + 1;
      recordEvent(
        'tab_switch',
        `เตือนครั้งที่ ${nextTotal}/${INTEGRITY_LIMITS.tabSwitchMax}: พบการสลับหน้าจอออกจาก Fun Lab ครบ ${INTEGRITY_LIMITS.tabSwitchMax} ครั้งชุดนี้จะถูกยกเลิก ไม่ให้คะแนน และต้องทำใหม่`,
        {
          detail:
            reason === 'tab_hidden'
              ? 'สลับแท็บหรือพับหน้าต่างออกจาก Fun Lab'
              : 'คลิกสลับไปหน้าต่าง/แอปอื่นออกจาก Fun Lab',
        }
      );
    };

    const triggerReturn = () => {
      if (awayStartMsRef.current === null || cancelledRef.current) return;
      const awaySec = Math.round((Date.now() - awayStartMsRef.current) / 1000);
      awayStartMsRef.current = null;
      if (awaySec >= 1) {
        const nextTotal = countsRef.current.awayTotalSec + awaySec;
        recordEvent(
          'tab_return',
          `คุณออกจาก Fun Lab ไป ${awaySec} วินาที (สะสม ${nextTotal}/${INTEGRITY_LIMITS.awayTotalMaxSec} วินาที) ออกครั้งเดียวเกิน ${INTEGRITY_LIMITS.awaySingleMaxSec} วินาที หรือสะสมเกิน ${INTEGRITY_LIMITS.awayTotalMaxSec} วินาที ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
          {
            durationAwaySec: awaySec,
            detail: `กลับเข้า Fun Lab (หายไป ${awaySec} วินาที สะสม ${nextTotal} วินาที)`,
          }
        );
      }
    };

    const onVisChange = () => {
      if (document.hidden) triggerAwayStart('tab_hidden');
      else triggerReturn();
    };
    const onBlur = () => triggerAwayStart('window_blur');
    const onFocus = () => triggerReturn();

    const onFullscreenChange = () => {
      if (document.fullscreenElement) {
        enteredFullscreenRef.current = true;
        return;
      }
      if (!enteredFullscreenRef.current || cancelledRef.current) return;
      const now = Date.now();
      if (now - lastSwitchMsRef.current < 2500) return;
      lastSwitchMsRef.current = now;
      const nextTotal =
        countsRef.current.tabSwitchCount + countsRef.current.fullscreenExitCount + 1;
      recordEvent(
        'fullscreen_exit',
        `เตือนครั้งที่ ${nextTotal}/${INTEGRITY_LIMITS.tabSwitchMax}: ออกจากโหมดเต็มจอระหว่างทำ Fun Lab ครบ ${INTEGRITY_LIMITS.tabSwitchMax} ครั้งชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
        { detail: 'ออกจากโหมดเต็มจอระหว่างทำ Fun Lab' }
      );
    };

    const onResize = () => {
      if (cancelledRef.current) return;
      const availW = window.screen?.availWidth ?? 0;
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      if (availW < 900 || curW <= 0) return;
      const baselineW = Math.max(initialViewportWidthRef.current, availW * 0.8);
      const isSplitNarrow = curW < baselineW * 0.72 && curW < availW * 0.65;
      const now = Date.now();
      if (isSplitNarrow && now - lastSplitMsRef.current > 8000) {
        lastSplitMsRef.current = now;
        const nextSplit = countsRef.current.splitScreenCount + 1;
        recordEvent(
          'split_screen_resize',
          `เตือน: ตรวจพบการย่อหน้าต่างเหลือ ${curW}×${curH}px ลักษณะคล้ายแบ่งครึ่งหน้าจอ (ครั้งที่ ${nextSplit}/${INTEGRITY_LIMITS.splitScreenMax}) เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
          { detail: `ย่อหน้าต่างเหลือ ${curW}×${curH}px จากจอ ${availW}px (ลักษณะแบ่งครึ่งหน้าจอ)` }
        );
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (cancelledRef.current) return;
      e.preventDefault();
      const pastedLen = e.clipboardData?.getData('text')?.length ?? 0;
      const nextPaste = countsRef.current.pasteAttemptCount + 1;
      recordEvent(
        'paste_attempt',
        `ไม่อนุญาตให้วางข้อความจากภายนอกใน Fun Lab (ครั้งที่ ${nextPaste}/${INTEGRITY_LIMITS.pasteMax}) เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
        { detail: `พยายามวางข้อความจากภายนอก (Paste ${pastedLen} ตัวอักษร)` }
      );
    };

    const recordCopy = (detail: string) => {
      const now = Date.now();
      if (now - lastCopyMsRef.current < 1000) return;
      lastCopyMsRef.current = now;
      const nextCopy = countsRef.current.copyAttemptCount + 1;
      recordEvent(
        'copy_attempt',
        `ไม่อนุญาตให้คัดลอกโจทย์ใน Fun Lab (ครั้งที่ ${nextCopy}/${INTEGRITY_LIMITS.copyMax}) เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
        { detail }
      );
    };

    const onCopy = (e: ClipboardEvent) => {
      if (cancelledRef.current) return;
      e.preventDefault();
      recordCopy('พยายามคัดลอกข้อความโจทย์ (Copy)');
    };
    const onCut = (e: ClipboardEvent) => {
      if (cancelledRef.current) return;
      e.preventDefault();
      recordCopy('พยายามตัดข้อความโจทย์ (Cut)');
    };
    const onContextMenu = (e: MouseEvent) => {
      if (cancelledRef.current) return;
      e.preventDefault();
      recordCopy('พยายามคลิกขวาเปิดเมนูคัดลอก/ตรวจสอบหน้าเว็บ');
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (cancelledRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const lower = e.key.toLowerCase();
      const isDevToolsShortcut =
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (lower === 'i' || lower === 'j' || lower === 'c'));
      const isScreenshotShortcut =
        e.key === 'PrintScreen' ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === '3' || e.key === '4' || e.key === '5' || lower === 's'));
      const isInspectOrPrint =
        (e.ctrlKey || e.metaKey) && !e.shiftKey && (lower === 'u' || lower === 'p');

      if (isDevToolsShortcut || isScreenshotShortcut || isInspectOrPrint) {
        e.preventDefault();
        const now = Date.now();
        if (now - lastShortcutMsRef.current > 2000) {
          lastShortcutMsRef.current = now;
          const label = isDevToolsShortcut
            ? 'พยายามเปิดเครื่องมือพัฒนาเว็บ (DevTools / Inspect)'
            : isScreenshotShortcut
              ? 'พยายามจับภาพหน้าจอ (PrintScreen / Screenshot)'
              : 'พยายามดูซอร์สโค้ดหรือสั่งพิมพ์ (Ctrl+U / Ctrl+P)';
          const nextShortcut = countsRef.current.shortcutAttemptCount + 1;
          recordEvent(
            'shortcut_attempt',
            `บันทึกหลักฐาน: ${label} (ครั้งที่ ${nextShortcut}/${INTEGRITY_LIMITS.shortcutMax}) เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
            { detail: label }
          );
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (lower === 'c' || lower === 'x')) {
        e.preventDefault();
        recordCopy(`กดปุ่มคัดลอกโจทย์ (${e.metaKey ? 'Cmd' : 'Ctrl'}+${lower.toUpperCase()})`);
      }
    };

    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('resize', onResize);
    document.addEventListener('paste', onPaste);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active, armed, cancelled, attemptKey, recordEvent]);

  // เหลือสิทธิ์รีเฟรชครั้งสุดท้าย: ดัก beforeunload ให้เบราว์เซอร์ถามยืนยันก่อน
  // (ข้อความในกล่องเป็นของเบราว์เซอร์เอง กำหนดเองไม่ได้) อ่านค่าล่าสุดจาก ref เสมอ
  useEffect(() => {
    if (!active || !armed || cancelled) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!activeRef.current || !armedRef.current || cancelledRef.current) return;
      if (!shouldWarnBeforeUnloadOnLastRefresh(countsRef.current.refreshCount, INTEGRITY_LIMITS.refreshMax, userRoleRef.current)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [active, armed, cancelled, attemptKey]);

  // Heartbeat ตรวจเปิดด่านเดียวกันซ้อนสองเครื่อง/สองหน้าต่าง
  useEffect(() => {
    if (!active || !armed || cancelled || integrityAdminExempt) return;
    let instanceId = '';
    try {
      instanceId = sessionStorage.getItem('funlab-integrity-instance') || '';
      if (!instanceId) {
        instanceId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem('funlab-integrity-instance', instanceId);
      }
    } catch {
      instanceId = `${Date.now()}-nostorage`;
    }
    let stopped = false;
    const beat = async () => {
      const ctx = buildContext();
      if (!ctx || cancelledRef.current) return;
      const res = await heartbeatFunLabIntegrity({
        context: ctx,
        instanceId,
        counts: { ...countsRef.current },
      });
      if (stopped || cancelledRef.current) return;
      if (res.cancelled && res.reasonTh) {
        countsRef.current.concurrentCount = Math.max(
          countsRef.current.concurrentCount,
          res.concurrentCount
        );
        cancelLocal(res.reasonTh, res.reasonCode ?? 'concurrent_limit');
        return;
      }
      if (res.concurrent && res.warningTh) {
        countsRef.current.concurrentCount = Math.max(
          countsRef.current.concurrentCount,
          res.concurrentCount
        );
        setAlert(res.warningTh);
      }
    };
    void beat();
    const timer = window.setInterval(() => void beat(), 15000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [active, armed, cancelled, attemptKey, buildContext, cancelLocal]);

  const noteQuestionShown = useCallback(() => {
    questionEnteredAtMsRef.current = Date.now();
  }, []);

  const noteAnswerChecked = useCallback(
    (promptText: string, questionIndex: number) => {
      if (isIntegrityAdminRole(userRoleRef.current)) return;
      if (!activeRef.current || !armedRef.current || cancelledRef.current) return;
      const elapsedSec = Math.max(0.2, (Date.now() - questionEnteredAtMsRef.current) / 1000);
      const minSec = minReadingSec(promptText || '');
      if (elapsedSec < minSec) {
        rapidStreakRef.current += 1;
        recordEvent(
          'rapid_guess',
          rapidStreakRef.current >= 3
            ? `เตือน: ตอบเร็วกว่าเวลาอ่านโจทย์ติดต่อกัน ${rapidStreakRef.current} ข้อ (เกณฑ์ยกเลิก ${INTEGRITY_LIMITS.rapidStreakMax} ข้อติดต่อกัน) อ่านโจทย์ให้จบก่อนตอบ`
            : null,
          {
            detail: `ตอบข้อ ${questionIndex} ใน ${elapsedSec.toFixed(1)} วินาที เร็วกว่าเวลาอ่านขั้นต่ำ ${minSec} วินาที (ติดต่อกัน ${rapidStreakRef.current} ข้อ)`,
            questionIndex,
            showBanner: rapidStreakRef.current >= 3,
          }
        );
      } else {
        rapidStreakRef.current = 0;
      }
    },
    [recordEvent]
  );

  const recordChoiceClick = useCallback(() => {
    if (isIntegrityAdminRole(userRoleRef.current)) return;
    if (!activeRef.current || !armedRef.current || cancelledRef.current) return;
    const nowMs = Date.now();
    choiceClickTimesRef.current = [
      ...choiceClickTimesRef.current.filter((t) => nowMs - t < 10000),
      nowMs,
    ];
    if (choiceClickTimesRef.current.length >= 6) {
      choiceClickTimesRef.current = [];
      const nextRapidClick = countsRef.current.rapidClickCount + 1;
      recordEvent(
        'rapid_click',
        `เตือน: กดเลือกคำตอบรัวเปลี่ยนไปมา (ครั้งที่ ${nextRapidClick}/${INTEGRITY_LIMITS.rapidClickMax}) เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
        { detail: 'กดเลือกคำตอบรัว 6 ครั้งใน 10 วินาที' }
      );
    }
  }, [recordEvent]);

  return {
    alert,
    dismissAlert: () => setAlert(null),
    cancelled,
    isCancelled: () => cancelledRef.current,
    cancelFromServer: (reasonTh: string) => cancelLocal(reasonTh, 'integrity_cancel'),
    getCounts: () => ({ ...countsRef.current }),
    getSubmitPayload: () => {
      const ctx = buildContext();
      if (!ctx) return undefined;
      return { context: ctx, counts: { ...countsRef.current } };
    },
    noteQuestionShown,
    noteAnswerChecked,
    recordChoiceClick,
  };
}

/** แถบเตือนก่อนเกินเกณฑ์ (หน้าตาเดียวกับ ExamRunner) */
export const FunLabIntegrityAlert: React.FC<{
  alert: string | null;
  onDismiss: () => void;
}> = ({ alert, onDismiss }) => {
  if (!alert) return null;
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
        <div>
          <div className="font-bold">แจ้งเตือนความโปร่งใสในการทำ Fun Lab</div>
          <div className="mt-0.5">{alert}</div>
        </div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
      >
        รับทราบ
      </button>
    </div>
  );
};

/** แผงชุด/ภารกิจถูกยกเลิก เด้งทำใหม่ (หน้าตาเดียวกับ ExamRunner) */
export const FunLabIntegrityCancelledPanel: React.FC<{
  reasonTh: string;
  kind: FunLabUnitKind;
  onRestart: () => void;
}> = ({ reasonTh, kind, onRestart }) => (
  <div className="flex flex-col items-center gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-6 text-center">
    <ShieldAlert className="h-10 w-10 text-red-600" />
    <div className="text-base font-bold text-red-800">
      {kind === 'stage' ? 'ชุดด่านนี้ถูกยกเลิก' : 'ภารกิจห้องทดลองนี้ถูกยกเลิก'}
    </div>
    <div className="max-w-md text-sm text-red-900">
      {reasonTh} — ไม่ให้คะแนน ไม่บันทึกผ่าน ต้อง
      {kind === 'stage' ? 'ทำชุดใหม่ข้อไม่ซ้ำชุดเดิม' : 'เริ่มภารกิจใหม่ตั้งแต่ต้น'}
    </div>
    <button
      type="button"
      onClick={onRestart}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700"
    >
      <RotateCcw className="h-4 w-4" />
      {kind === 'stage' ? 'เริ่มทำชุดใหม่' : 'เริ่มภารกิจใหม่'}
    </button>
  </div>
);
