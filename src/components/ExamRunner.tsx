import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  Flag,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Lightbulb,
  Save,
  Clock,
  Send,
  RotateCcw,
  ArrowLeft,
  Zap,
  HelpCircle,
  SkipForward,
  ShieldCheck,
  ShieldAlert,
  Maximize2,
  Minimize2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import {
  CHOICE_LABELS,
  DIFFICULTY_LABELS,
  ExamIntegritySummary,
  ExamSession,
  Question,
  SUBJECT_MAP,
  isSecureExamMode,
} from '../types/exam';
import { formatSeconds } from '../lib/storageEngine';
import { FiveColumnResultTable } from './FiveColumnResultTable';
import { ConfirmDialog } from './ConfirmDialog';
import { QuestionIllustration } from './QuestionIllustration';

interface ExamRunnerProps {
  session: ExamSession;
  questionMap: Map<string, Question>;
  isSubmitting?: boolean;
  onUpdateSession: (updated: ExamSession) => void;
  onSaveAnswer?: (params: {
    session: ExamSession;
    questionId: string;
    selectedIndex?: number | null;
    textAnswer?: string | null;
    timeSpentSec: number;
    elapsedSec: number;
    currentIndex: number;
  }) => Promise<void> | void;
  onSkipQuestion?: (params: {
    session: ExamSession;
    questionId: string;
    timeSpentSec: number;
    elapsedSec: number;
  }) => Promise<void> | void;
  onMarkUnknown?: (params: {
    session: ExamSession;
    questionId: string;
    timeSpentSec: number;
    elapsedSec: number;
  }) => Promise<void> | void;
  onSyncProgress?: (
    session: ExamSession,
    flagUpdate?: { questionId: string; flagged: boolean },
    integrityEvent?: {
      type: 'tab_switch' | 'copy_attempt' | 'fullscreen_exit' | 'idle_lock' | 'violation_lock';
    }
  ) => void;
  onCompleteSession: (finalSession: ExamSession) => Promise<void> | void;
  onExitToHub: () => void;
}

const IDLE_LOCK_SECONDS = 5 * 60; // 5 minutes (300 seconds) inactivity auto-lock
const MAX_STRICT_VIOLATIONS = 3; // Auto-lock & auto-submit after 3 tab-switch / fullscreen-exit violations

export const ExamRunner: React.FC<ExamRunnerProps> = ({
  session,
  questionMap,
  isSubmitting = false,
  onUpdateSession,
  onSaveAnswer,
  onSkipQuestion,
  onMarkUnknown,
  onSyncProgress,
  onCompleteSession,
  onExitToHub,
}) => {
  const secureMode = isSecureExamMode(session.mode);
  const [showHint, setShowHint] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [lastSavedFlash, setLastSavedFlash] = useState<string>('');
  const [textDraft, setTextDraft] = useState<string>('');
  const [integrityAlert, setIntegrityAlert] = useState<string | null>(null);
  const [rapidGuessStreak, setRapidGuessStreak] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [strictGateCleared, setStrictGateCleared] = useState<boolean>(
    () => !isSecureExamMode(session.mode) || session.status === 'completed'
  );
  const [fullscreenUnsupportedNote, setFullscreenUnsupportedNote] = useState<boolean>(false);
  const [idleRemainingSec, setIdleRemainingSec] = useState<number>(IDLE_LOCK_SECONDS);
  const [isIdleLocked, setIsIdleLocked] = useState<boolean>(false);
  const [isViolationLocked, setIsViolationLocked] = useState<boolean>(false);
  const lastTabSwitchMsRef = useRef<number>(0);
  const enteredFullscreenRef = useRef<boolean>(false);
  const lastActivityMsRef = useRef<number>(Date.now());
  const idleLockedTriggeredRef = useRef<boolean>(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const resetIdleTimer = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    lastActivityMsRef.current = Date.now();
    setIdleRemainingSec(IDLE_LOCK_SECONDS);
  }, []);

  const currentQId = session.questionIds[session.currentIndex];
  const currentQuestion = questionMap.get(currentQId);
  const currentAttempt = session.attempts[currentQId];

  const isPracticeInstant = !secureMode;
  const isSpeedMode = session.mode === 'speed';
  const isLocked = isIdleLocked || isViolationLocked;
  const strictViolationsCount =
    (session.integrity?.tabSwitchCount ?? 0) + (session.integrity?.fullscreenExitCount ?? 0);

  const recordIntegrityEvent = useCallback(
    (
      type: 'tab_switch' | 'copy_attempt' | 'fullscreen_exit' | 'idle_lock' | 'violation_lock',
      alertText: string
    ) => {
      const latest = sessionRef.current;
      if (latest.status !== 'in_progress' || latest.isPaused || idleLockedTriggeredRef.current) return;
      const prev: ExamIntegritySummary = latest.integrity ?? {
        choicesShuffled: isSecureExamMode(latest.mode),
        tabSwitchCount: 0,
        copyAttemptCount: 0,
        fullscreenExitCount: 0,
        rapidGuessCount: 0,
        sameChoiceStreakMax: 0,
        guessingFlag: false,
        idleLocked: false,
        violationLocked: false,
        integrityLevel: 'CLEAN',
        notes: [],
      };
      const nextTab = prev.tabSwitchCount + (type === 'tab_switch' ? 1 : 0);
      const nextFs = prev.fullscreenExitCount + (type === 'fullscreen_exit' ? 1 : 0);
      const nextCopy = prev.copyAttemptCount + (type === 'copy_attempt' ? 1 : 0);
      const combinedViolations = nextTab + nextFs;
      const reachedViolationLimit =
        isSecureExamMode(latest.mode) &&
        (type === 'tab_switch' || type === 'fullscreen_exit') &&
        combinedViolations >= MAX_STRICT_VIOLATIONS;

      const nextIntegrity: ExamIntegritySummary = {
        ...prev,
        tabSwitchCount: nextTab,
        copyAttemptCount: nextCopy,
        fullscreenExitCount: nextFs,
        idleLocked: prev.idleLocked || type === 'idle_lock',
        violationLocked: prev.violationLocked || type === 'violation_lock' || reachedViolationLimit,
        integrityLevel: reachedViolationLimit ? 'WARNING' : prev.integrityLevel,
      };
      const updated: ExamSession = {
        ...latest,
        updatedAt: new Date().toISOString(),
        integrity: nextIntegrity,
      };

      if (reachedViolationLimit) {
        idleLockedTriggeredRef.current = true;
        setIsViolationLocked(true);
        onUpdateSession(updated);
        setIntegrityAlert(
          `ล็อกข้อสอบทันที: ตรวจพบการสลับหน้าจอหรือออกจากเต็มจอครบ ${MAX_STRICT_VIOLATIONS} ครั้ง — ระบบกำลังส่งคำตอบที่ทำไว้เข้าตรวจอัตโนมัติ`
        );
        if (updated.serverManaged && onSyncProgress) {
          onSyncProgress(updated, undefined, { type: 'violation_lock' });
        }
        void onCompleteSession(updated);
        return;
      }

      onUpdateSession(updated);
      setIntegrityAlert(alertText);
      if (updated.serverManaged && onSyncProgress) {
        onSyncProgress(updated, undefined, { type });
      }
    },
    [onUpdateSession, onSyncProgress, onCompleteSession]
  );

  // Anti-cheat listener: detect tab switch / window blur & fullscreen exit in secure exam modes
  useEffect(() => {
    if (
      !secureMode ||
      !strictGateCleared ||
      session.status !== 'in_progress' ||
      session.isPaused ||
      isLocked
    ) {
      return;
    }

    const triggerTabSwitch = () => {
      if (idleLockedTriggeredRef.current) return;
      const now = Date.now();
      if (now - lastTabSwitchMsRef.current < 2500) return;
      lastTabSwitchMsRef.current = now;
      const prevTotal =
        (sessionRef.current.integrity?.tabSwitchCount ?? 0) +
        (sessionRef.current.integrity?.fullscreenExitCount ?? 0);
      const nextTotal = prevTotal + 1;
      recordIntegrityEvent(
        'tab_switch',
        `เตือนครั้งที่ ${nextTotal}/${MAX_STRICT_VIOLATIONS}: ตรวจพบการสลับหน้าจอหรือออกจากหน้าสอบ — หากครบ ${MAX_STRICT_VIOLATIONS} ครั้งระบบจะล็อกและส่งข้อสอบทันที`
      );
    };

    const onVisChange = () => {
      if (document.hidden) {
        triggerTabSwitch();
      }
    };
    const onWindowBlur = () => {
      triggerTabSwitch();
    };
    const onFullscreenChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (activeFs) {
        enteredFullscreenRef.current = true;
      } else if (enteredFullscreenRef.current && !idleLockedTriggeredRef.current) {
        const prevTotal =
          (sessionRef.current.integrity?.tabSwitchCount ?? 0) +
          (sessionRef.current.integrity?.fullscreenExitCount ?? 0);
        const nextTotal = prevTotal + 1;
        recordIntegrityEvent(
          'fullscreen_exit',
          `เตือนครั้งที่ ${nextTotal}/${MAX_STRICT_VIOLATIONS}: ออกจากโหมดเต็มจอระหว่างทำข้อสอบ — หากครบ ${MAX_STRICT_VIOLATIONS} ครั้งระบบจะล็อกและส่งข้อสอบทันที`
        );
      }
    };

    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [secureMode, strictGateCleared, session.status, session.isPaused, isLocked, recordIntegrityEvent]);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen may be restricted in embedded iframe
    }
  };

  const handleEnterStrictExam = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
        setIsFullscreen(true);
      }
    } catch {
      setFullscreenUnsupportedNote(true);
    }
    lastActivityMsRef.current = Date.now();
    setIdleRemainingSec(IDLE_LOCK_SECONDS);
    setStrictGateCleared(true);
  };

  // Reset lock & strict gate state whenever a different session is opened
  useEffect(() => {
    idleLockedTriggeredRef.current = false;
    setIsIdleLocked(false);
    setIsViolationLocked(false);
    setFullscreenUnsupportedNote(false);
    setStrictGateCleared(!isSecureExamMode(session.mode) || session.status === 'completed');
    lastActivityMsRef.current = Date.now();
    setIdleRemainingSec(IDLE_LOCK_SECONDS);
  }, [session.id, session.mode, session.status]);

  // 5-minute inactivity countdown & immediate auto-lock (wall-clock accurate even across background tabs)
  useEffect(() => {
    if (
      session.status !== 'in_progress' ||
      session.isPaused ||
      !strictGateCleared ||
      isSubmitting ||
      isLocked
    ) {
      return;
    }

    lastActivityMsRef.current = Date.now();
    setIdleRemainingSec(IDLE_LOCK_SECONDS);

    const checkIdleLock = () => {
      if (idleLockedTriggeredRef.current) return;
      const latest = sessionRef.current;
      if (latest.status !== 'in_progress' || latest.isPaused) return;

      const idleElapsed = Math.floor((Date.now() - lastActivityMsRef.current) / 1000);
      const remaining = Math.max(0, IDLE_LOCK_SECONDS - idleElapsed);
      setIdleRemainingSec(remaining);

      if (remaining <= 0) {
        idleLockedTriggeredRef.current = true;
        setIsIdleLocked(true);

        const prevIntegrity: ExamIntegritySummary = latest.integrity ?? {
          choicesShuffled: isSecureExamMode(latest.mode),
          tabSwitchCount: 0,
          copyAttemptCount: 0,
          fullscreenExitCount: 0,
          rapidGuessCount: 0,
          sameChoiceStreakMax: 0,
          guessingFlag: false,
          idleLocked: true,
          integrityLevel: 'WARNING',
          notes: [],
        };
        const lockedSession: ExamSession = {
          ...latest,
          updatedAt: new Date().toISOString(),
          integrity: {
            ...prevIntegrity,
            idleLocked: true,
            integrityLevel: 'WARNING',
          },
        };
        setIntegrityAlert(
          'ข้อสอบถูกล็อกทันทีเนื่องจากไม่มีการทำข้อสอบภายใน 5 นาที — ระบบกำลังส่งคำตอบที่ทำไว้เข้าตรวจอัตโนมัติ'
        );
        onUpdateSession(lockedSession);
        if (lockedSession.serverManaged && onSyncProgress) {
          onSyncProgress(lockedSession, undefined, { type: 'idle_lock' });
        }
        void onCompleteSession(lockedSession);
      }
    };

    const timer = window.setInterval(checkIdleLock, 1000);
    const onVisReturn = () => {
      if (document.visibilityState === 'visible') {
        checkIdleLock();
      }
    };
    document.addEventListener('visibilitychange', onVisReturn);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisReturn);
    };
  }, [
    session.status,
    session.isPaused,
    strictGateCleared,
    isSubmitting,
    isLocked,
    onUpdateSession,
    onSyncProgress,
    onCompleteSession,
  ]);

  // Sync numeric/short-answer input draft when navigating between questions
  useEffect(() => {
    setShowHint(false);
    setTextDraft(currentAttempt?.textAnswer ?? '');
  }, [session.currentIndex, currentQId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 6: Wall-clock accurate timer (Date.now() delta + visibilitychange recovery for mobile sleep/background tabs).
  // Strictly freezes delta while paused or on Strict Exam Entry Gate.
  const lastTickMsRef = useRef<number>(Date.now());

  useEffect(() => {
    if (
      session.status !== 'in_progress' ||
      session.isPaused ||
      !strictGateCleared ||
      !currentQId ||
      isSubmitting ||
      isLocked
    ) {
      return;
    }

    lastTickMsRef.current = Date.now();

    const applyWallClockTick = () => {
      const nowMs = Date.now();
      const deltaSec = Math.floor((nowMs - lastTickMsRef.current) / 1000);
      if (deltaSec <= 0) return;
      // Advance anchor by exact whole seconds consumed so sub-second drift never accumulates
      lastTickMsRef.current += deltaSec * 1000;

      const latest = sessionRef.current;
      if (latest.status !== 'in_progress' || latest.isPaused) return;
      const existingAtt = latest.attempts[currentQId];
      if (!existingAtt) return;

      const rawNextElapsed = latest.elapsedSec + deltaSec;
      const nextElapsed =
        latest.timeLimitSec !== null ? Math.min(latest.timeLimitSec, rawNextElapsed) : rawNextElapsed;
      const appliedDelta = Math.max(0, nextElapsed - latest.elapsedSec);

      const updated: ExamSession = {
        ...latest,
        elapsedSec: nextElapsed,
        updatedAt: new Date(nowMs).toISOString(),
        attempts: {
          ...latest.attempts,
          [currentQId]: {
            ...existingAtt,
            timeSpentSec: existingAtt.timeSpentSec + appliedDelta,
          },
        },
      };

      if (latest.timeLimitSec !== null && nextElapsed >= latest.timeLimitSec) {
        void onCompleteSession(updated);
      } else {
        onUpdateSession(updated);
      }
    };

    const timer = window.setInterval(applyWallClockTick, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        applyWallClockTick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    session.status,
    session.isPaused,
    strictGateCleared,
    currentQId,
    isSubmitting,
    isLocked,
    onUpdateSession,
    onCompleteSession,
  ]);

  // Periodic server progress heartbeat every 15 seconds while in progress
  useEffect(() => {
    if (session.status !== 'in_progress' || session.isPaused || !session.serverManaged || !onSyncProgress) {
      return;
    }
    const heartbeat = window.setInterval(() => {
      onSyncProgress(sessionRef.current);
    }, 15000);
    return () => window.clearInterval(heartbeat);
  }, [session.status, session.isPaused, session.serverManaged, onSyncProgress]);

  const answeredCount = useMemo(() => {
    return session.questionIds.filter((id) => {
      const a = session.attempts[id];
      return a && (a.selectedIndex !== null || Boolean(a.textAnswer && a.textAnswer.trim()));
    }).length;
  }, [session]);

  const unknownOrSkippedCount = useMemo(() => {
    return session.questionIds.filter((id) => {
      const a = session.attempts[id];
      return Boolean(a && (a.isUnknown || a.skipped));
    }).length;
  }, [session]);

  const flaggedCount = useMemo(() => {
    return session.questionIds.filter((id) => session.attempts[id]?.flagged).length;
  }, [session]);

  const triggerAutoSave = useCallback(
    (updated: ExamSession, label = 'บันทึกอัตโนมัติแล้ว') => {
      onUpdateSession({ ...updated, updatedAt: new Date().toISOString() });
      setLastSavedFlash(label);
      window.setTimeout(() => setLastSavedFlash(''), 1800);
    },
    [onUpdateSession]
  );

  const handleGoTo = useCallback(
    (idx: number) => {
      if (idleLockedTriggeredRef.current) return;
      const latest = sessionRef.current;
      if (idx < 0 || idx >= latest.questionIds.length) return;
      resetIdleTimer();
      const nextSession: ExamSession = {
        ...latest,
        currentIndex: idx,
        updatedAt: new Date().toISOString(),
      };
      onUpdateSession(nextSession);
      if (nextSession.serverManaged && onSyncProgress) {
        onSyncProgress(nextSession);
      }
    },
    [onUpdateSession, onSyncProgress, resetIdleTimer]
  );

  const handleSelectChoice = useCallback(
    (choiceIdx: number) => {
      if (idleLockedTriggeredRef.current) return;
      const latest = sessionRef.current;
      if (latest.isPaused || latest.status !== 'in_progress' || !currentQId || !currentQuestion) return;
      const curAtt = latest.attempts[currentQId];
      if (!curAtt) return;
      resetIdleTimer();

      // Offline practice pool evaluates locally; protected server questions NEVER trust client correctness
      const isOfflinePractice =
        !latest.serverManaged &&
        currentQuestion.pool === 'OFFLINE_PRACTICE' &&
        typeof currentQuestion.correctIndex === 'number';
      const localCorrect = isOfflinePractice ? choiceIdx === currentQuestion.correctIndex : null;

      const nextRevealed =
        isOfflinePractice && typeof currentQuestion.correctIndex === 'number'
          ? {
              ...(latest.revealedAnswers ?? {}),
              [currentQId]: {
                questionId: currentQId,
                isCorrect: Boolean(localCorrect),
                correctIndex: currentQuestion.correctIndex,
                explanation: currentQuestion.explanation ?? '',
                explanation_illustration_data: currentQuestion.explanation_illustration_data,
              },
            }
          : latest.revealedAnswers;

      const updated: ExamSession = {
        ...latest,
        revealedAnswers: nextRevealed,
        attempts: {
          ...latest.attempts,
          [currentQId]: {
            ...curAtt,
            selectedIndex: choiceIdx,
            textAnswer: null,
            isUnknown: false,
            skipped: false,
            isCorrect: localCorrect,
            answeredAt: new Date().toISOString(),
          },
        },
      };
      triggerAutoSave(updated, 'บันทึกคำตอบอัตโนมัติแล้ว');

      // Gentle real-time anti-guessing check in secure exam modes
      if (secureMode && !isSpeedMode) {
        if (curAtt.timeSpentSec <= 3) {
          setRapidGuessStreak((prev) => prev + 1);
        } else {
          setRapidGuessStreak(0);
        }
      }

      if (latest.serverManaged && onSaveAnswer) {
        void onSaveAnswer({
          session: updated,
          questionId: currentQId,
          selectedIndex: choiceIdx,
          timeSpentSec: curAtt.timeSpentSec,
          elapsedSec: updated.elapsedSec,
          currentIndex: updated.currentIndex,
        });
      }

      if (isSpeedMode && latest.currentIndex < latest.questionIds.length - 1) {
        window.setTimeout(() => {
          handleGoTo(Math.min(latest.questionIds.length - 1, latest.currentIndex + 1));
        }, 280);
      }
    },
    [currentQId, currentQuestion, isSpeedMode, secureMode, onSaveAnswer, triggerAutoSave, handleGoTo, resetIdleTimer]
  );

  const handleSubmitTextAnswer = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    const cleaned = textDraft.trim();
    if (!cleaned) return;
    resetIdleTimer();

    const updated: ExamSession = {
      ...latest,
      attempts: {
        ...latest.attempts,
        [currentQId]: {
          ...curAtt,
          selectedIndex: null,
          textAnswer: cleaned,
          isUnknown: false,
          skipped: false,
          isCorrect: null,
          answeredAt: new Date().toISOString(),
        },
      },
    };
    triggerAutoSave(updated, 'บันทึกคำตอบแล้ว');
    if (latest.serverManaged && onSaveAnswer) {
      void onSaveAnswer({
        session: updated,
        questionId: currentQId,
        selectedIndex: null,
        textAnswer: cleaned,
        timeSpentSec: curAtt.timeSpentSec,
        elapsedSec: updated.elapsedSec,
        currentIndex: updated.currentIndex,
      });
    }
  }, [currentQId, textDraft, onSaveAnswer, triggerAutoSave, resetIdleTimer]);

  const handleMarkUnknownAction = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    resetIdleTimer();

    const updated: ExamSession = {
      ...latest,
      attempts: {
        ...latest.attempts,
        [currentQId]: {
          ...curAtt,
          selectedIndex: null,
          textAnswer: null,
          isUnknown: true,
          skipped: false,
          isCorrect: null,
          answeredAt: new Date().toISOString(),
        },
      },
    };
    triggerAutoSave(updated, 'ทำเครื่องหมาย "ไม่ทราบคำตอบ" แล้ว');
    if (latest.serverManaged && onMarkUnknown) {
      void onMarkUnknown({
        session: updated,
        questionId: currentQId,
        timeSpentSec: curAtt.timeSpentSec,
        elapsedSec: updated.elapsedSec,
      });
    }
  }, [currentQId, onMarkUnknown, triggerAutoSave, resetIdleTimer]);

  const handleSkipAction = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    resetIdleTimer();

    const nextIdx = Math.min(latest.questionIds.length - 1, latest.currentIndex + 1);
    const updated: ExamSession = {
      ...latest,
      currentIndex: nextIdx,
      attempts: {
        ...latest.attempts,
        [currentQId]: {
          ...curAtt,
          selectedIndex: null,
          textAnswer: null,
          isUnknown: false,
          skipped: true,
          isCorrect: null,
          answeredAt: null,
        },
      },
    };
    triggerAutoSave(updated, 'ข้ามข้อนี้แล้ว');
    if (latest.serverManaged && onSkipQuestion) {
      void onSkipQuestion({
        session: updated,
        questionId: currentQId,
        timeSpentSec: curAtt.timeSpentSec,
        elapsedSec: updated.elapsedSec,
      });
    }
  }, [currentQId, onSkipQuestion, triggerAutoSave, resetIdleTimer]);

  // Phase 4: Keyboard shortcuts (A/B/C/D or 1/2/3/4, U=unknown, S=skip, ArrowLeft/ArrowRight)
  useEffect(() => {
    if (session.status !== 'in_progress' || session.isPaused || confirmSubmit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (secureMode && (e.ctrlKey || e.metaKey)) {
        const lower = e.key.toLowerCase();
        if (lower === 'c' || lower === 'x' || lower === 'u' || lower === 'p') {
          e.preventDefault();
          const nextCopy = (sessionRef.current.integrity?.copyAttemptCount ?? 0) + 1;
          recordIntegrityEvent(
            'copy_attempt',
            `ไม่อนุญาตให้คัดลอกหรือพิมพ์โจทย์ในโหมดสอบจริง (บันทึกครั้งที่ ${nextCopy})`
          );
          return;
        }
      }

      const key = e.key.toLowerCase();
      if (key === 'a' || key === '1') {
        e.preventDefault();
        handleSelectChoice(0);
      } else if (key === 'b' || key === '2') {
        e.preventDefault();
        handleSelectChoice(1);
      } else if (key === 'c' || key === '3') {
        e.preventDefault();
        handleSelectChoice(2);
      } else if (key === 'd' || key === '4') {
        e.preventDefault();
        handleSelectChoice(3);
      } else if (key === 'u') {
        e.preventDefault();
        handleMarkUnknownAction();
      } else if (key === 's') {
        e.preventDefault();
        handleSkipAction();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoTo(sessionRef.current.currentIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleGoTo(sessionRef.current.currentIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    session.status,
    session.isPaused,
    confirmSubmit,
    secureMode,
    recordIntegrityEvent,
    handleSelectChoice,
    handleMarkUnknownAction,
    handleSkipAction,
    handleGoTo,
  ]);

  if (session.status === 'completed') {
    const passThreshold = session.accuracy >= 70;
    const grayCount = session.questionIds.filter((id) => {
      const a = session.attempts[id];
      return !a || a.isUnknown || a.skipped || (a.selectedIndex === null && !a.textAnswer);
    }).length;
    const wrongCount = Math.max(0, session.totalQuestions - session.score - grayCount);

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>สรุปผลการสอบ · {session.title}</span>
                {session.serverManaged && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    ตรวจคะแนนโดยเซิร์ฟเวอร์
                  </span>
                )}
              </div>
              <h2 className="mt-1 text-2xl font-bold text-slate-900">
                ได้คะแนน{' '}
                <span className="font-mono tabular-nums text-[#0F4C81]">
                  {session.score} / {session.totalQuestions}
                </span>{' '}
                ({session.accuracy}%)
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {passThreshold
                  ? 'ผ่านเกณฑ์เป้าหมาย 70% — ผลการทำข้อสอบถูกบันทึกลงประวัติและระบบวิเคราะห์จุดอ่อนแล้ว'
                  : 'ยังไม่ถึงเกณฑ์เป้าหมาย 70% — ข้อที่ตอบผิดถูกเพิ่มเข้าสมุดข้อผิดอัตโนมัติเพื่อทบทวน'}
              </p>
            </div>
            <button
              type="button"
              onClick={onExitToHub}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              กลับไปศูนย์สอบ
            </button>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-5">
            <div className="border-r border-slate-100 pr-4">
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {session.accuracy}%
              </div>
            </div>
            <div className="border-r border-slate-100 pr-4">
              <div className="text-xs text-slate-500">ถูกต้อง (เขียว)</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 tabular-nums">
                {session.score} ข้อ
              </div>
            </div>
            <div className="border-r border-slate-100 pr-4">
              <div className="text-xs text-slate-500">ตอบผิด (แดง)</div>
              <div className="mt-1 font-mono text-2xl font-bold text-red-600 tabular-nums">
                {wrongCount} ข้อ
              </div>
            </div>
            <div className="border-r border-slate-100 pr-4">
              <div className="text-xs text-slate-500">ไม่ทราบ/ข้าม (เทา)</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-500 tabular-nums">
                {grayCount} ข้อ
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">เวลารวม / เฉลี่ย</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatSeconds(session.elapsedSec)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({session.avgTimePerQuestionSec}s/ข้อ)
                </span>
              </div>
            </div>
          </div>

          {session.integrity && (
            <div
              className={`mt-5 rounded-xl border p-4 ${
                session.integrity.integrityLevel === 'WARNING'
                  ? 'border-red-200 bg-red-50/70'
                  : session.integrity.integrityLevel === 'NOTICE'
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-emerald-200 bg-emerald-50/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  {session.integrity.integrityLevel === 'CLEAN' ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  ) : (
                    <ShieldAlert
                      className={`h-4 w-4 ${
                        session.integrity.integrityLevel === 'WARNING'
                          ? 'text-red-600'
                          : 'text-amber-700'
                      }`}
                    />
                  )}
                  รายงานความโปร่งใสในการสอบ (Exam Integrity)
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    session.integrity.integrityLevel === 'WARNING'
                      ? 'bg-red-100 text-red-700'
                      : session.integrity.integrityLevel === 'NOTICE'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {session.integrity.integrityLevel === 'CLEAN'
                    ? 'ปกติ (CLEAN)'
                    : session.integrity.integrityLevel === 'NOTICE'
                      ? 'ควรตรวจสอบ (NOTICE)'
                      : 'พบความเสี่ยง (WARNING)'}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-700">
                <span>
                  สลับตัวเลือก ก–ง:{' '}
                  <strong className="font-mono">
                    {session.integrity.choicesShuffled ? 'เปิดใช้งาน' : 'ปกติ'}
                  </strong>
                </span>
                <span>
                  สลับหน้าจอ:{' '}
                  <strong className="font-mono">{session.integrity.tabSwitchCount} ครั้ง</strong>
                </span>
                <span>
                  คัดลอกโจทย์:{' '}
                  <strong className="font-mono">{session.integrity.copyAttemptCount} ครั้ง</strong>
                </span>
                <span>
                  ตอบเร็วผิดปกติ (≤4 วิ):{' '}
                  <strong className="font-mono">{session.integrity.rapidGuessCount} ข้อ</strong>
                </span>
                {session.integrity.idleLocked && (
                  <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 font-semibold text-red-700">
                    <Lock className="h-3 w-3" />
                    ล็อกอัตโนมัติ (ไม่ทำข้อสอบภายใน 5 นาที)
                  </span>
                )}
                {session.integrity.violationLocked && (
                  <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 font-semibold text-red-700">
                    <ShieldAlert className="h-3 w-3" />
                    ล็อกอัตโนมัติ (สลับจอ/ออกเต็มจอครบ 3 ครั้ง)
                  </span>
                )}
              </div>
              {session.integrity.notes && session.integrity.notes.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-slate-700 space-y-0.5">
                  {session.integrity.notes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <FiveColumnResultTable session={session} questionMap={questionMap} />
      </div>
    );
  }

  if (!currentQuestion || !currentAttempt) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm text-slate-600">กำลังโหลดข้อสอบจากเซิร์ฟเวอร์...</p>
        <button
          type="button"
          onClick={onExitToHub}
          className="mt-4 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white"
        >
          กลับไปศูนย์สอบ
        </button>
      </div>
    );
  }

  const subjectMeta = SUBJECT_MAP[currentQuestion.subject];
  const remainingSec =
    session.timeLimitSec !== null ? Math.max(0, session.timeLimitSec - session.elapsedSec) : null;
  const targetPerQ = session.perQuestionTargetSec ?? currentQuestion.recommendedSeconds;
  const speedRatio = Math.min(100, Math.round((currentAttempt.timeSpentSec / targetPerQ) * 100));
  const overTargetTime = currentAttempt.timeSpentSec > targetPerQ;
  const isTextInputQuestion =
    currentQuestion.questionType === 'numeric' || currentQuestion.questionType === 'short_answer';

  // Server-authorized revealed answer detail (ONLY populated in non-secure modes AFTER answering)
  const revealedForCurrent = !secureMode ? session.revealedAnswers?.[currentQId] : undefined;
  const showInstantFeedback = Boolean(
    isPracticeInstant &&
      revealedForCurrent &&
      (currentAttempt.selectedIndex !== null || Boolean(currentAttempt.textAnswer))
  );

  const handleToggleFlag = () => {
    if (idleLockedTriggeredRef.current) return;
    resetIdleTimer();
    const nextFlagged = !currentAttempt.flagged;
    const updated: ExamSession = {
      ...session,
      attempts: {
        ...session.attempts,
        [currentQId]: {
          ...currentAttempt,
          flagged: nextFlagged,
        },
      },
    };
    triggerAutoSave(updated);
    if (updated.serverManaged && onSyncProgress) {
      onSyncProgress(updated, { questionId: currentQId, flagged: nextFlagged });
    }
  };

  const handleTogglePause = () => {
    if (secureMode || isLocked) return;
    const updated: ExamSession = { ...session, isPaused: !session.isPaused };
    triggerAutoSave(
      updated,
      !session.isPaused ? 'หยุดเวลาและบันทึกแล้ว' : 'กลับมาจับเวลาต่อ'
    );
    if (updated.serverManaged && onSyncProgress) {
      onSyncProgress(updated);
    }
  };

  const handleSaveAndExit = () => {
    if (secureMode || isLocked) return;
    const paused: ExamSession = {
      ...session,
      isPaused: true,
      updatedAt: new Date().toISOString(),
    };
    onUpdateSession(paused);
    if (paused.serverManaged && onSyncProgress) {
      onSyncProgress(paused);
    }
    onExitToHub();
  };

  const unansweredCount = session.totalQuestions - answeredCount;

  // Strict Exam Mode Mandatory Fullscreen Entry Gate
  if (secureMode && !strictGateCleared && session.status === 'in_progress') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0F4C81]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <div className="text-xs font-semibold text-[#0F4C81]">
              โหมดสอบเข้มงวด (Strict Exam Mode)
            </div>
            <h2 className="mt-0.5 text-xl font-bold text-slate-900">{session.title}</h2>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          เพื่อความยุติธรรมและฝึกบรรยากาศห้องสอบจริง ระบบได้เปิดใช้งานมาตรการคุมสอบเข้มงวดสำหรับชุดข้อสอบนี้:
        </p>

        <ul className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-700 sm:text-sm">
          <li className="flex items-start gap-2.5">
            <Maximize2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F4C81]" />
            <span>
              <strong>บังคับเข้าโหมดเต็มจอ:</strong> กรุณาทำข้อสอบแบบเต็มหน้าจอและไม่เปิดแท็บหรือโปรแกรมอื่นระหว่างสอบ
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>
              <strong>สลับหน้าจอหรือออกจากเต็มจอครบ 3 ครั้ง = ล็อกทันที:</strong> ระบบจะปิดการทำข้อสอบและส่งคำตอบตรวจอัตโนมัติพร้อมแจ้งผู้ปกครองและแอดมิน
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>ไม่มีปุ่มหยุดเวลา/พักไว้ก่อน + ล็อกหากนิ่ง 5 นาที:</strong> เวลาสอบเดินต่อเนื่องและห้ามคัดลอกหรือคลิกขวาโจทย์
            </span>
          </li>
        </ul>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onExitToHub}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            กลับไปหน้าศูนย์สอบ
          </button>
          <button
            type="button"
            onClick={() => void handleEnterStrictExam()}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63]"
          >
            <Maximize2 className="h-4 w-4" />
            เข้าสู่โหมดเต็มจอและเริ่มทำข้อสอบ ({session.totalQuestions} ข้อ)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Compact Sticky Exam Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-900">{session.title}</span>
              {secureMode && (
                <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F4C81]">
                  <ShieldCheck className="h-3 w-3" />
                  โหมดสอบปลอดภัย
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ข้อ {session.currentIndex + 1}/{session.totalQuestions}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ตอบแล้ว {answeredCount}/{session.totalQuestions}
              </span>
              {lastSavedFlash && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700">{lastSavedFlash}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Phase 6 Clear Timer Group: Actual Elapsed Time vs Recommended Target Time vs Total Remaining Time */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                overTargetTime
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-slate-50 text-slate-800'
              }`}
              title="เวลาจริงที่ใช้ในข้อนี้ (Actual Elapsed Time)"
            >
              {isSpeedMode ? <Zap className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              <span>ใช้ไปข้อนี้ {formatSeconds(currentAttempt.timeSpentSec)}</span>
              {overTargetTime && (
                <span className="font-sans text-[10px] font-semibold text-amber-800">
                  (เกินเวลาแนะนำ)
                </span>
              )}
            </div>

            <div
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-slate-600 tabular-nums"
              title="เวลาแนะนำสำหรับข้อนี้ (Recommended Target Time — ไม่ใช่เวลาตัดข้อ)"
            >
              <span>เวลาแนะนำ {formatSeconds(targetPerQ)}</span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                remainingSec !== null && remainingSec < 120
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-sky-200 bg-sky-50/70 text-[#0F4C81]'
              }`}
              title={
                remainingSec !== null
                  ? 'เวลาสอบคงเหลือทั้งหมด (Total Remaining Exam Time)'
                  : 'เวลาสอบรวมทั้งหมด (Total Elapsed Exam Time)'
              }
            >
              <span>
                {remainingSec !== null
                  ? `เวลาสอบคงเหลือ ${formatSeconds(remainingSec)}`
                  : `เวลาสอบรวม ${formatSeconds(session.elapsedSec)}`}
              </span>
            </div>

            {/* 5-Minute Inactivity Countdown Badge */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                isLocked || idleRemainingSec <= 60
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
              title="หากไม่มีการทำข้อสอบครบ 5 นาที ระบบจะล็อกและส่งข้อสอบอัตโนมัติทันที"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>
                {isLocked
                  ? 'ล็อกข้อสอบแล้ว'
                  : idleRemainingSec <= 60
                    ? `จะล็อกใน ${formatSeconds(idleRemainingSec)}`
                    : `ล็อกหากนิ่ง ${formatSeconds(idleRemainingSec)}`}
              </span>
            </div>

            {secureMode && (
              <>
                <div
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                    strictViolationsCount >= 2
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : strictViolationsCount >= 1
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                  title="จำนวนครั้งที่สลับหน้าจอหรือออกจากเต็มจอ (ครบ 3 ครั้งล็อกทันที)"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>
                    สลับจอ {strictViolationsCount}/{MAX_STRICT_VIOLATIONS}
                  </span>
                </div>

                {!isFullscreen && !fullscreenUnsupportedNote && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => void handleToggleFullscreen()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 disabled:opacity-50 whitespace-nowrap"
                    title="กลับเข้าสู่โหมดเต็มจอ"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    กลับเต็มจอ
                  </button>
                )}
              </>
            )}

            {/* Pause & Save-Exit are disabled/hidden in Strict Exam Mode */}
            {!secureMode && (
              <>
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={handleTogglePause}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  {session.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {session.isPaused ? 'ทำต่อ' : 'หยุดเวลา'}
                </button>

                <button
                  type="button"
                  disabled={isLocked}
                  onClick={handleSaveAndExit}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  พักไว้ก่อน
                </button>
              </>
            )}

            <button
              type="button"
              disabled={isSubmitting || isLocked}
              onClick={() => setConfirmSubmit(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              {isSubmitting || isLocked ? 'กำลังตรวจ...' : 'ส่งข้อสอบ'}
            </button>
          </div>
        </div>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full transition-all duration-300 ${
              isSpeedMode
                ? overTargetTime
                  ? 'bg-red-500'
                  : 'bg-sky-600'
                : 'bg-[#0F4C81]'
            }`}
            style={{
              width: `${
                isSpeedMode
                  ? speedRatio
                  : Math.round(((session.currentIndex + 1) / session.totalQuestions) * 100)
              }%`,
            }}
          />
        </div>
      </div>

      {/* Anti-Cheat & Anti-Guessing Banners in Secure Exam Mode */}
      {secureMode && integrityAlert && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <div className="font-bold">แจ้งเตือนความโปร่งใสในการสอบ</div>
              <div className="mt-0.5">{integrityAlert}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIntegrityAlert(null)}
            className="shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
          >
            รับทราบ
          </button>
        </div>
      )}

      {secureMode && rapidGuessStreak >= 3 && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <span className="font-bold">ตรวจพบการตอบเร็วผิดปกติติดกัน {rapidGuessStreak} ข้อ: </span>
              กรุณาอ่านโจทย์และตรวจสอบคำตอบให้รอบคอบก่อนเลือก (หากไม่แน่ใจสามารถกดปุ่ม "ไม่ทราบคำตอบ" หรือ "ข้ามไปก่อน" แทนการเดาสุ่ม)
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRapidGuessStreak(0)}
            className="shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
          >
            ปิด
          </button>
        </div>
      )}

      {/* 5-Minute Inactivity / 3-Violation Auto-Lock Warning & Lock Banner */}
      {isLocked && (
        <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3.5 text-xs text-red-900">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <div className="text-sm font-bold text-red-800">
              {isViolationLocked
                ? `ข้อสอบถูกล็อกทันทีเนื่องจากสลับหน้าจอหรือออกจากเต็มจอครบ ${MAX_STRICT_VIOLATIONS} ครั้ง`
                : 'ข้อสอบถูกล็อกทันทีเนื่องจากไม่มีการทำข้อสอบภายใน 5 นาที'}
            </div>
            <div className="mt-0.5">
              ระบบปิดการแก้ไขคำตอบและกำลังส่งคำตอบที่ทำไว้ทั้งหมดเข้าตรวจคะแนนอัตโนมัติ
            </div>
          </div>
        </div>
      )}

      {!isLocked && idleRemainingSec <= 60 && !session.isPaused && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
          <div className="flex items-start gap-2">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <span className="font-bold">
                ใกล้ครบกำหนดไม่เคลื่อนไหว 5 นาที — ระบบจะล็อกข้อสอบอัตโนมัติใน{' '}
                <span className="font-mono text-sm text-red-700">
                  {formatSeconds(idleRemainingSec)}
                </span>
              </span>
              <div className="mt-0.5 text-[11px] text-red-800">
                เลือกคำตอบ เปลี่ยนข้อ หรือกดปุ่มด้านขวาเพื่อยืนยันว่ากำลังทำข้อสอบอยู่
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={resetIdleTimer}
            className="min-h-[36px] shrink-0 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
          >
            ยังทำข้อสอบอยู่ (รีเซ็ต 5:00)
          </button>
        </div>
      )}

      {/* Main Split Stage: Question Card + Navigator */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {isLocked ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-red-200 bg-white p-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-700">
                <Lock className="h-7 w-7" />
              </div>
              <h3 className="mt-4 text-lg font-bold text-red-800">
                {isViolationLocked
                  ? `ล็อกข้อสอบอัตโนมัติแล้ว (สลับหน้าจอ/ออกเต็มจอครบ ${MAX_STRICT_VIOLATIONS} ครั้ง)`
                  : 'ล็อกข้อสอบอัตโนมัติแล้ว (ไม่มีการทำข้อสอบเกิน 5 นาที)'}
              </h3>
              <p className="mt-1 max-w-md text-sm text-slate-600">
                ระบบไม่สามารถให้แก้ไขคำตอบต่อได้ และกำลังส่งคำตอบที่ทำไว้ทั้งหมดเพื่อสรุปผลสอบ...
              </p>
            </div>
          ) : session.isPaused ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <Pause className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-slate-900">
                หยุดเวลาการทำข้อสอบชั่วคราว
              </h3>
              <p className="mt-1 max-w-md text-sm text-slate-600">
                ระบบบันทึกคำตอบและเวลารายข้อไว้ให้เรียบร้อยแล้ว คุณสามารถปิดหน้าจอแล้วกลับมาทำต่อจากศูนย์สอบได้ทุกเมื่อ
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0B3A63]"
                >
                  <Play className="h-4 w-4" />
                  กลับมาทำข้อสอบต่อ
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndExit}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  กลับหน้าหลัก (เก็บความคืบหน้าไว้)
                </button>
              </div>
            </div>
          ) : (
            <div
              onCopy={(e) => {
                if (!secureMode) return;
                e.preventDefault();
                const nextCopy = (sessionRef.current.integrity?.copyAttemptCount ?? 0) + 1;
                recordIntegrityEvent(
                  'copy_attempt',
                  `ระบบป้องกันการคัดลอกโจทย์ในโหมดสอบจริง (บันทึกครั้งที่ ${nextCopy})`
                );
              }}
              onCut={(e) => {
                if (!secureMode) return;
                e.preventDefault();
              }}
              onContextMenu={(e) => {
                if (!secureMode) return;
                e.preventDefault();
                const nextCopy = (sessionRef.current.integrity?.copyAttemptCount ?? 0) + 1;
                recordIntegrityEvent(
                  'copy_attempt',
                  `ปิดเมนูคลิกขวาขณะทำข้อสอบในโหมดสอบจริง (บันทึกครั้งที่ ${nextCopy})`
                );
              }}
              className={`rounded-xl border border-slate-200 bg-white p-5 sm:p-6 ${
                secureMode ? 'select-none' : ''
              }`}
            >
              {/* Metadata Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-900">
                    {currentQuestion.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-slate-700">{subjectMeta.nameTh}</span>
                  <span aria-hidden="true">·</span>
                  <span>{currentQuestion.topic}</span>
                  {currentQuestion.subtopic && currentQuestion.subtopic !== currentQuestion.topic && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{currentQuestion.subtopic}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{DIFFICULTY_LABELS[currentQuestion.difficulty]}</span>
                </div>

                <div className="flex items-center gap-2">
                  {isPracticeInstant && currentQuestion.hint && (
                    <button
                      type="button"
                      onClick={() => setShowHint((h) => !h)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                      {showHint ? 'ซ่อนคำใบ้' : 'ดูคำใบ้'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleFlag}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                      currentAttempt.flagged
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {currentAttempt.flagged ? 'ปักธงทบทวนแล้ว' : 'ปักธงไว้ทบทวน'}
                  </button>
                </div>
              </div>

              {/* Question Prompt */}
              <div className="mt-5">
                <p className="whitespace-pre-line text-base leading-relaxed font-medium text-slate-900 sm:text-lg">
                  <span className="mr-2 font-mono text-[#0F4C81] tabular-nums">
                    {session.currentIndex + 1}.
                  </span>
                  {currentQuestion.question}
                </p>

                {currentQuestion.illustration_type &&
                  currentQuestion.illustration_type !== 'none' &&
                  currentQuestion.illustration_data && (
                    <div className="mt-4">
                      <QuestionIllustration
                        type={currentQuestion.illustration_type}
                        data={currentQuestion.illustration_data}
                      />
                    </div>
                  )}

                {showHint && currentQuestion.hint && (
                  <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-900">
                    <span className="font-semibold">คำใบ้: </span>
                    {currentQuestion.hint}
                  </div>
                )}
              </div>

              {/* Numeric / Short-Answer OR 4-Choice MCQ */}
              {isTextInputQuestion ? (
                <div className="mt-6 space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    {currentQuestion.questionType === 'numeric'
                      ? 'พิมพ์คำตอบเป็นตัวเลข'
                      : 'พิมพ์คำตอบสั้น'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type={currentQuestion.questionType === 'numeric' ? 'text' : 'text'}
                      inputMode={currentQuestion.questionType === 'numeric' ? 'decimal' : 'text'}
                      value={textDraft}
                      onChange={(e) => {
                        resetIdleTimer();
                        setTextDraft(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSubmitTextAnswer();
                        }
                      }}
                      placeholder={
                        currentQuestion.questionType === 'numeric'
                          ? 'เช่น 42 หรือ 3.5'
                          : 'พิมพ์คำตอบของคุณ...'
                      }
                      className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-base text-slate-900 outline-none focus:border-[#0F4C81]"
                    />
                    <button
                      type="button"
                      onClick={handleSubmitTextAnswer}
                      className="min-h-[48px] rounded-xl bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
                    >
                      บันทึกคำตอบ
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  {currentQuestion.choices.map((choice, idx) => {
                    const isSelected = currentAttempt.selectedIndex === idx;
                    const isCorrectChoice =
                      showInstantFeedback && revealedForCurrent?.correctIndex === idx;

                    let buttonClasses =
                      'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50';
                    if (showInstantFeedback) {
                      if (isCorrectChoice) {
                        buttonClasses = 'border-emerald-400 bg-emerald-50 text-emerald-950 font-medium';
                      } else if (isSelected && !isCorrectChoice) {
                        buttonClasses = 'border-red-400 bg-red-50 text-red-950';
                      }
                    } else if (isSelected) {
                      buttonClasses = 'border-[#0F4C81] bg-sky-50/80 text-slate-950 font-medium';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectChoice(idx)}
                        className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors sm:text-base ${buttonClasses}`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold ${
                              isSelected
                                ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {CHOICE_LABELS[idx]}
                          </span>
                          <span className="leading-snug">{choice}</span>
                        </div>
                        {showInstantFeedback && isCorrectChoice && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        )}
                        {showInstantFeedback && isSelected && !isCorrectChoice && (
                          <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Phase 4: Unknown Answer ("ไม่ทราบคำตอบ") & Skip Question controls */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMarkUnknownAction}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentAttempt.isUnknown
                        ? 'border-slate-500 bg-slate-200 text-slate-900 font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    ไม่ทราบคำตอบ (U)
                  </button>

                  <button
                    type="button"
                    onClick={handleSkipAction}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentAttempt.skipped
                        ? 'border-slate-400 bg-slate-100 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    ข้ามข้อนี้ (S)
                  </button>
                </div>

                <span className="hidden text-[11px] text-slate-400 sm:inline">
                  คีย์ลัด: A/B/C/D ตอบ · U ไม่ทราบ · S ข้าม · ←/→ เปลี่ยนข้อ
                </span>
              </div>

              {/* Instant Explanation in Practice / Learning / Weak / Wrong / Adaptive Mode (Server-Revealed ONLY) */}
              {showInstantFeedback && revealedForCurrent && (
                <div
                  className={`mt-5 rounded-xl border p-4 text-sm leading-relaxed ${
                    revealedForCurrent.isCorrect
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                      : 'border-red-200 bg-red-50/60 text-red-950'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {revealedForCurrent.isCorrect ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                        <span>ตอบถูกต้อง!</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4 text-red-700" />
                        <span>
                          ตอบผิด — เฉลยที่ถูกต้องคือข้อ{' '}
                          {CHOICE_LABELS[revealedForCurrent.correctIndex]}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-800 sm:text-sm">
                    {revealedForCurrent.explanation}
                  </p>
                  {revealedForCurrent.explanation_illustration_data &&
                    currentQuestion.illustration_type &&
                    currentQuestion.illustration_type !== 'none' && (
                      <div className="mt-3">
                        <QuestionIllustration
                          type={currentQuestion.illustration_type}
                          data={revealedForCurrent.explanation_illustration_data}
                          caption="แผนภาพประกอบคำอธิบายเฉลย"
                          compact
                        />
                      </div>
                    )}
                </div>
              )}

              {/* Bottom Navigation */}
              <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={session.currentIndex === 0}
                  onClick={() => handleGoTo(session.currentIndex - 1)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <ChevronLeft className="h-4 w-4" />
                  ข้อก่อนหน้า
                </button>

                {session.currentIndex < session.questionIds.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => handleGoTo(session.currentIndex + 1)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                  >
                    ข้อถัดไป
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setConfirmSubmit(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="h-4 w-4" />
                    {isSubmitting ? 'กำลังส่งและตรวจคะแนน...' : 'ตรวจคำตอบและส่งข้อสอบ'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Question Navigator Panel */}
        <div className="lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">แผนผังข้อสอบ</h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                ปักธง {flaggedCount} ข้อ
              </span>
            </div>

            <div className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-8 lg:grid-cols-5">
              {session.questionIds.map((qId, idx) => {
                const att = session.attempts[qId];
                const isCurrent = idx === session.currentIndex;
                const answered = Boolean(
                  att && (att.selectedIndex !== null || Boolean(att.textAnswer && att.textAnswer.trim()))
                );
                const isGray = Boolean(att && (att.isUnknown || att.skipped));
                const flagged = att?.flagged;
                const rev = !secureMode ? session.revealedAnswers?.[qId] : undefined;

                let cellClass = 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
                if (isCurrent) {
                  cellClass = 'border-[#0F4C81] bg-[#0F4C81] text-white font-semibold';
                } else if (flagged) {
                  cellClass = 'border-amber-300 bg-amber-50 text-amber-900 font-medium';
                } else if (isGray) {
                  cellClass = 'border-slate-300 bg-slate-200 text-slate-700 font-medium';
                } else if (answered) {
                  cellClass =
                    isPracticeInstant && rev
                      ? rev.isCorrect
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 font-medium'
                        : 'border-red-300 bg-red-50 text-red-800 font-medium'
                      : 'border-sky-300 bg-sky-50 text-sky-900 font-medium';
                }

                return (
                  <button
                    key={qId}
                    type="button"
                    onClick={() => handleGoTo(idx)}
                    className={`flex h-10 items-center justify-center rounded-lg border font-mono text-xs tabular-nums transition-colors ${cellClass}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <div className="flex items-center justify-between">
                <span>ตอบแล้ว</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {answeredCount} / {session.totalQuestions} ข้อ
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>ไม่ทราบคำตอบ / ข้ามข้อ</span>
                <span className="font-mono font-semibold text-slate-600 tabular-nums">
                  {unknownOrSkippedCount} ข้อ
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>ยังไม่ตอบ</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {unansweredCount} ข้อ
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>เวลาเฉลี่ยขณะนี้</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {Math.round(session.elapsedSec / Math.max(1, answeredCount || 1))} วินาที/ข้อ
                </span>
              </div>
            </div>

            {(currentAttempt.selectedIndex !== null || currentAttempt.isUnknown || currentAttempt.skipped) &&
              !isPracticeInstant && (
                <button
                  type="button"
                  onClick={() => {
                    const updated: ExamSession = {
                      ...session,
                      attempts: {
                        ...session.attempts,
                        [currentQId]: {
                          ...currentAttempt,
                          selectedIndex: null,
                          textAnswer: null,
                          isUnknown: false,
                          skipped: false,
                          isCorrect: null,
                          answeredAt: null,
                        },
                      },
                    };
                    triggerAutoSave(updated, 'ล้างคำตอบข้อนี้แล้ว');
                    if (updated.serverManaged && onSaveAnswer) {
                      void onSaveAnswer({
                        session: updated,
                        questionId: currentQId,
                        selectedIndex: null,
                        textAnswer: null,
                        timeSpentSec: currentAttempt.timeSpentSec,
                        elapsedSec: updated.elapsedSec,
                        currentIndex: updated.currentIndex,
                      });
                    }
                  }}
                  className="mt-4 inline-flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  ล้างคำตอบข้อนี้
                </button>
              )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmSubmit}
        title="ยืนยันการส่งข้อสอบเพื่อตรวจผล"
        description={
          unansweredCount > 0
            ? `คุณยังมีข้อสอบที่ไม่ได้ตอบอีก ${unansweredCount} ข้อ ต้องการส่งข้อสอบให้เซิร์ฟเวอร์ตรวจคะแนนตอนนี้เลยหรือไม่?`
            : `คุณตอบครบทั้ง ${session.totalQuestions} ข้อแล้ว พร้อมส่งให้เซิร์ฟเวอร์ตรวจคะแนนและดูตารางวิเคราะห์ 5 คอลัมน์`
        }
        confirmLabel="ส่งข้อสอบและตรวจคะแนน"
        cancelLabel="กลับไปตรวจสอบ"
        onConfirm={() => {
          setConfirmSubmit(false);
          void onCompleteSession(session);
        }}
        onCancel={() => setConfirmSubmit(false)}
      />
    </div>
  );
};
