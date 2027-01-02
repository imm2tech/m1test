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
  Activity,
  TrendingUp,
  TrendingDown,
  Target,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import {
  AttemptConfidence,
  CHOICE_LABELS,
  DIFFICULTY_6_LABELS,
  DIFFICULTY_LABELS,
  DIFFICULTY_ORDER,
  ExamIntegritySummary,
  ExamSession,
  IntegrityEventInput,
  IntegrityEvidenceEvent,
  IntegrityEvidenceType,
  ModuleKey,
  Question,
  SUBJECT_MAP,
  SubjectKey,
  isSecureExamMode,
  isStructuredQuestionType,
  mapDifficultyToLevel6,
} from '../types/exam';
import { TopicMiniLessonModal } from './TopicMiniLessonModal';
import {
  buildMiniLessonFromQuestion,
  buildTopicMiniLesson,
  type TopicMiniLesson,
} from '../lib/topicMiniLessonEngine';
import {
  buildGuidedVisualCue,
  getGuidedFunBannerCopy,
} from '../lib/guidedFunModeEngine';
import { IntegrityEvidencePanel } from './IntegrityEvidencePanel';
import {
  deriveThreeStepHints,
  gradeRuleBasedAnswer,
  hasStructuredAnswerValue,
} from '../lib/ruleAnswerGrader';
import {
  formatCompactQuestionTime,
  formatMinutesSecondsTh,
  formatSeconds,
} from '../lib/storageEngine';
import { FiveColumnResultTable } from './FiveColumnResultTable';
import { ConfirmDialog } from './ConfirmDialog';
import { QuestionIllustration } from './QuestionIllustration';
import {
  captureAndUploadScreenSnapshot,
  logUserActivityEvent,
} from '../lib/activityMonitorClient';
import { StructuredQuestionWidget } from './StructuredQuestionWidget';
import { EnglishAudioBar } from './EnglishAudioBar';
import {
  isPracticeTimerFrozen,
  questionTimerLabelTh,
  setTimerLabelTh,
  averageAnsweredSeconds,
} from '../lib/questionTimer';
import { ThaiAudioBar } from './ThaiAudioBar';
import { ExplanationModeBox } from './ExplanationModeBox';
import { MathText } from './MathText';
import { MathScratchpad, ScratchpadToggleButton } from './MathScratchpad';
import { playCorrectChime, playWrongBuzz } from '../lib/gameSoundFx';
import {
  AntiGuessingPolicy,
  DEFAULT_ANTI_GUESSING_POLICY,
  computeReadingLockMs,
  computeWrongReflectionMs,
  detectGuessPattern,
  normalizeAntiGuessingPolicy,
} from '../lib/antiGuessingGuard';
import { fetchGovernanceSettingsApi } from '../lib/governanceClient';
import {
  INTEGRITY_LIMITS,
  evaluateIntegrity,
  minReadingSec,
  isIntegrityAdminRole,
  shouldWarnBeforeUnloadOnLastRefresh,
} from '../lib/integrityPolicy';
import { heartbeatSecureExamSession } from '../lib/secureExamClient';
import { diagnoseExamSession } from '../lib/progressDiagnosisEngine';
import {
  REASONING_OUTCOME_LABELS,
  buildReasoningOptions,
  classifyReasoningOutcome,
  isReasoningChoiceEligible,
  resolveReasoningCorrect,
  summarizeReasoningOutcomes,
} from '../lib/reasoningChoice';

interface ExamRunnerProps {
  session: ExamSession;
  /** role จาก session เซิร์ฟเวอร์ (authUser) ใช้ยกเว้นการนับรีเฟรชสำหรับแอดมิน */
  userRole?: string;
  questionMap: Map<string, Question>;
  isSubmitting?: boolean;
  onUpdateSession: (updated: ExamSession) => void;
  onSaveAnswer?: (params: {
    session: ExamSession;
    questionId: string;
    selectedIndex?: number | null;
    textAnswer?: string | null;
    structuredAnswer?: Record<string, unknown> | null;
    confidence?: AttemptConfidence | null;
    hintsUsedCount?: 0 | 1 | 2 | 3;
    hintEvents?: Array<{ step: 1 | 2 | 3; at: string }>;
    timeSpentSec: number;
    elapsedSec: number;
    currentIndex: number;
    guidedRetryEligible?: boolean;
  }) => Promise<boolean | { ok: boolean; guidedRetryPrompt?: boolean }> | boolean | void;
  onSkipQuestion?: (params: {
    session: ExamSession;
    questionId: string;
    timeSpentSec: number;
    elapsedSec: number;
  }) => Promise<boolean> | boolean | void;
  onMarkUnknown?: (params: {
    session: ExamSession;
    questionId: string;
    timeSpentSec: number;
    elapsedSec: number;
    notYetLearned?: boolean;
  }) => Promise<boolean> | boolean | void;
  onSyncProgress?: (
    session: ExamSession,
    flagUpdate?: { questionId: string; flagged: boolean },
    integrityEvent?: IntegrityEventInput
  ) => void;
  onCompleteSession: (finalSession: ExamSession) => Promise<void> | void;
  onUnlockOfflinePin?: (
    lockedSession: ExamSession,
    pin: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onExitToHub: () => void;
  onIntegrityCancel?: (cancelledSession: ExamSession, reasonTh: string) => void;
  onNavigateToLearningLab?: (
    module: ModuleKey,
    topicContext?: { subject: SubjectKey; topic: string }
  ) => void;
}

const IDLE_LOCK_SECONDS = 5 * 60; // 5 minutes (300 seconds) inactivity auto-lock
const MAX_STRICT_VIOLATIONS = 3; // Auto-lock & auto-submit after 3 tab-switch / fullscreen-exit violations

export const ExamRunner: React.FC<ExamRunnerProps> = ({
  session,
  userRole,
  questionMap,
  isSubmitting = false,
  onUpdateSession,
  onSaveAnswer,
  onSkipQuestion,
  onMarkUnknown,
  onSyncProgress,
  onCompleteSession,
  onUnlockOfflinePin,
  onExitToHub,
  onIntegrityCancel,
  onNavigateToLearningLab,
}) => {
  const secureMode =
    typeof session.isSecureMode === 'boolean'
      ? session.isSecureMode || Boolean(session.offlineEncryptedVault)
      : (!session.guidedFunMode && isSecureExamMode(session.mode)) ||
        Boolean(session.offlineEncryptedVault);
  const isGuidedFunMode = Boolean(session.guidedFunMode && !secureMode);
  const guidedBannerCopy = useMemo(
    () => (isGuidedFunMode && session.guidedFunMode ? getGuidedFunBannerCopy(session.guidedFunMode, session.mode) : null),
    [isGuidedFunMode, session.guidedFunMode, session.mode]
  );
  const [offlinePinInput, setOfflinePinInput] = useState('');
  const [offlinePinError, setOfflinePinError] = useState<string | null>(null);
  const [offlineUnlocking, setOfflineUnlocking] = useState(false);
  const [offlineWrongStreak, setOfflineWrongStreak] = useState(0);
  const [offlineCooldownUntil, setOfflineCooldownUntil] = useState(0);
  const [revealedHintStep, setRevealedHintStep] = useState<0 | 1 | 2 | 3>(0);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [miniLessonModal, setMiniLessonModal] = useState<{
    lessons: TopicMiniLesson[];
    reason: 'not_learned_yet' | 'unknown' | 'review';
    secureConceptOnly?: boolean;
  } | null>(null);
  const [saveStatus, setSaveStatus] = useState<{
    tone: 'idle' | 'saving' | 'saved' | 'error';
    label: string;
  }>({ tone: 'idle', label: '' });
  const saveFlashTimerRef = useRef<number | null>(null);
  const saveSeqRef = useRef<number>(0);
  const [textDraft, setTextDraft] = useState<string>('');
  const [integrityAlert, setIntegrityAlert] = useState<string | null>(null);
  const [integrityCancelledReason, setIntegrityCancelledReason] = useState<string | null>(
    session.integrity?.cancelled ? session.integrity.cancelReasonTh ?? 'เกินเกณฑ์กันทุจริต' : null
  );
  const choiceClickTimesRef = useRef<number[]>([]);
  const rapidStreakRef = useRef<number>(0);
  const integrityAdminExempt = isIntegrityAdminRole(userRole);
  const integrityEnforced = (secureMode || session.mode === 'daily_pretest') && !integrityAdminExempt;
  const [rapidGuessStreak, setRapidGuessStreak] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  // Daily Pretest เป็นกิจวัตรทุกวัน ข้ามหน้ากติกาให้กดครั้งเดียวเริ่มเลย (โหมดมาตรฐาน log_only)
  // ส่วนข้อสอบจริงยังต้องอ่านกติกาและเลือกโหมดคุมสอบก่อนทุกครั้ง
  // ถ้าเคยเลือกโหมดไว้แล้ว (กลับมาทำชุดเดิมต่อ) ไม่ต้องกดยอมรับซ้ำ
  const skipRulesGate =
    !secureMode ||
    session.status === 'completed' ||
    session.mode === 'daily_pretest' ||
    Boolean(session.strictPolicy);
  const [strictGateCleared, setStrictGateCleared] = useState<boolean>(() => skipRulesGate);
  const [fullscreenUnsupportedNote, setFullscreenUnsupportedNote] = useState<boolean>(false);
  const [idleRemainingSec, setIdleRemainingSec] = useState<number>(IDLE_LOCK_SECONDS);
  const [isIdleLocked, setIsIdleLocked] = useState<boolean>(false);
  const [isViolationLocked, setIsViolationLocked] = useState<boolean>(false);
  const lastTabSwitchMsRef = useRef<number>(0);
  const awayStartMsRef = useRef<number | null>(null);
  const lastSplitResizeMsRef = useRef<number>(0);
  const lastShortcutMsRef = useRef<number>(0);
  const initialViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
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
  const [antiGuessingPolicy, setAntiGuessingPolicy] = useState<AntiGuessingPolicy>(
    DEFAULT_ANTI_GUESSING_POLICY
  );
  const [readingLockLeftSec, setReadingLockLeftSec] = useState<number>(0);
  const [wrongCooldownLeftSec, setWrongCooldownLeftSec] = useState<number>(0);
  const [spamCooldownLeftSec, setSpamCooldownLeftSec] = useState<number>(0);
  const [spamNoticeMsg, setSpamNoticeMsg] = useState<string | null>(null);
  const [scratchpadOpen, setScratchpadOpen] = useState<boolean>(false);
  const readingLockUntilMsRef = useRef<number>(0);
  const wrongCooldownUntilMsRef = useRef<number>(0);
  const spamCooldownUntilMsRef = useRef<number>(0);
  const questionEnteredAtMsRef = useRef<number>(Date.now());
  const recentChoiceIndicesRef = useRef<number[]>([]);
  const recentAnswerTimesSecRef = useRef<number[]>([]);
  const lastWrongCooldownKeyRef = useRef<string>('');
  const lastAudioPlayedKeyRef = useRef<string>('');

  useEffect(() => {
    let cancelled = false;
    void fetchGovernanceSettingsApi()
      .then((res) => {
        if (!cancelled && res?.settings?.antiGuessingPolicy) {
          setAntiGuessingPolicy(normalizeAntiGuessingPolicy(res.settings.antiGuessingPolicy));
        }
      })
      .catch(() => {
        // Offline / guest fallback keeps default policy
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isSpeedMode = session.mode === 'speed';

  // Reading Lock: brief lock on unanswered questions (skipped in Speed Drill)
  const hasAnsweredCurrent = Boolean(
    currentAttempt &&
      (currentAttempt.selectedIndex !== null ||
        Boolean(currentAttempt.textAnswer && currentAttempt.textAnswer.trim()) ||
        hasStructuredAnswerValue(currentAttempt.structuredAnswer) ||
        Boolean(session.revealedAnswers?.[currentQId]))
  );

  // Practice instant-reveal: after answering, the result/explanation is on
  // screen and the answer is locked, so freeze BOTH clocks while the child
  // reads. Secure exams (Daily/mock/speed) show no result mid-set and their
  // whole-exam clock keeps running, labelled as such below.
  const practiceTimerFrozen = isPracticeTimerFrozen({
    secureMode,
    guidedRetryPending: Boolean(
      isGuidedFunMode && currentAttempt?.guidedRetryPending && !session.revealedAnswers?.[currentQId]
    ),
    hasRevealedAnswer: Boolean(
      session.revealedAnswers?.[currentQId] &&
        currentAttempt &&
        (currentAttempt.selectedIndex !== null ||
          Boolean(currentAttempt.textAnswer?.trim()) ||
          hasStructuredAnswerValue(currentAttempt.structuredAnswer)) &&
        !currentAttempt.isUnknown &&
        !currentAttempt.skipped &&
        !currentAttempt.notYetLearned
    ),
    hasFirstAttempt: Boolean(currentAttempt?.firstAttempt),
    revealEventCount: currentAttempt?.revealEvents?.length ?? 0,
  });

  useEffect(() => {
    questionEnteredAtMsRef.current = Date.now();
    if (
      session.status !== 'in_progress' ||
      session.isPaused ||
      !strictGateCleared ||
      !currentQId ||
      hasAnsweredCurrent
    ) {
      readingLockUntilMsRef.current = 0;
      setReadingLockLeftSec(0);
      return;
    }
    const lockMs = computeReadingLockMs(currentQuestion?.question, antiGuessingPolicy, {
      isSpeedDrill: isSpeedMode,
    });
    if (lockMs <= 0) {
      readingLockUntilMsRef.current = 0;
      setReadingLockLeftSec(0);
      return;
    }
    readingLockUntilMsRef.current = Date.now() + lockMs;
    setReadingLockLeftSec(Math.ceil(lockMs / 1000));
  }, [
    session.id,
    session.status,
    session.isPaused,
    strictGateCleared,
    currentQId,
    currentQuestion?.question,
    hasAnsweredCurrent,
    antiGuessingPolicy,
    isSpeedMode,
  ]);

  // Reasoning-choice step (practice / daily_pretest only): the reveal —
  // including correct/wrong audio and the reflection cooldown — stays
  // hidden until the student picks a method, so nothing hints the answer.
  const reasoningEligibleCurrent = currentQuestion
    ? isReasoningChoiceEligible(session.mode, currentQuestion)
    : false;
  const reasoningRecordCurrent = currentQId
    ? session.reasoningChoices?.[currentQId]
    : undefined;
  const reasoningBlocksReveal = reasoningEligibleCurrent && !reasoningRecordCurrent;
  const reasoningOptionsCurrent = useMemo(
    () =>
      reasoningEligibleCurrent && currentQuestion && currentQId
        ? buildReasoningOptions(currentQuestion, `${session.id}:${currentQId}`)
        : [],
    [reasoningEligibleCurrent, currentQuestion, currentQId, session.id]
  );

  // Wrong-Answer Reflection Cooldown + Instant Audio feedback in practice modes
  useEffect(() => {
    if (!isPracticeInstant || !currentQId) return;
    if (reasoningBlocksReveal) return;
    const rev = session.revealedAnswers?.[currentQId];
    if (!rev) return;
    const key = `${session.id}:${currentQId}`;
    if (lastAudioPlayedKeyRef.current !== key) {
      lastAudioPlayedKeyRef.current = key;
      if (rev.isCorrect) {
        playCorrectChime(1);
      } else {
        playWrongBuzz();
      }
    }
    if (!rev.isCorrect && lastWrongCooldownKeyRef.current !== key) {
      lastWrongCooldownKeyRef.current = key;
      const coolMs = computeWrongReflectionMs(antiGuessingPolicy);
      if (coolMs > 0) {
        wrongCooldownUntilMsRef.current = Date.now() + coolMs;
        setWrongCooldownLeftSec(Math.ceil(coolMs / 1000));
      }
    }
  }, [
    isPracticeInstant,
    currentQId,
    session.id,
    session.revealedAnswers,
    antiGuessingPolicy,
    reasoningBlocksReveal,
  ]);

  // Unified 250ms ticker for Reading Lock, Wrong Reflection Cooldown, and Spam Cooldown
  useEffect(() => {
    if (readingLockLeftSec <= 0 && wrongCooldownLeftSec <= 0 && spamCooldownLeftSec <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      const rLeft = Math.max(0, Math.ceil((readingLockUntilMsRef.current - now) / 1000));
      const wLeft = Math.max(0, Math.ceil((wrongCooldownUntilMsRef.current - now) / 1000));
      const sLeft = Math.max(0, Math.ceil((spamCooldownUntilMsRef.current - now) / 1000));
      setReadingLockLeftSec((prev) => (prev === rLeft ? prev : rLeft));
      setWrongCooldownLeftSec((prev) => (prev === wLeft ? prev : wLeft));
      setSpamCooldownLeftSec((prev) => (prev === sLeft ? prev : sLeft));
      if (sLeft === 0) {
        setSpamNoticeMsg((prev) => (prev ? null : prev));
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [readingLockLeftSec, wrongCooldownLeftSec, spamCooldownLeftSec]);

  const [selectedStrictPolicy, setSelectedStrictPolicy] = useState<'log_only' | 'supervised_strict'>(
    session.strictPolicy ?? 'log_only'
  );
  const effectiveStrictPolicy: 'log_only' | 'supervised_strict' =
    session.strictPolicy ?? selectedStrictPolicy;
  const isSupervisedStrict = effectiveStrictPolicy === 'supervised_strict';
  const isLocked = isIdleLocked || isViolationLocked;
  const pauseStartedAtMsRef = useRef<number | null>(session.isPaused ? Date.now() : null);
  const strictViolationsCount =
    (session.integrity?.tabSwitchCount ?? 0) + (session.integrity?.fullscreenExitCount ?? 0);

  const recordIntegrityEvent = useCallback(
    (
      type: IntegrityEvidenceType,
      alertText: string | null,
      opts?: { detail?: string; durationAwaySec?: number; showBanner?: boolean }
    ) => {
      if (integrityAdminExempt) return; // แอดมินไม่โดนเตือน/นับเหตุการณ์กันทุจริต
      const latest = sessionRef.current;
      if (latest.status !== 'in_progress' || latest.isPaused || idleLockedTriggeredRef.current) return;
      const nowIso = new Date().toISOString();
      const qIndex = latest.currentIndex + 1;
      const activeQId = latest.questionIds[latest.currentIndex];
      const qCode = activeQId ? questionMap.get(activeQId)?.code : undefined;

      const prev: ExamIntegritySummary = latest.integrity ?? {
        choicesShuffled: isSecureExamMode(latest.mode),
        tabSwitchCount: 0,
        copyAttemptCount: 0,
        fullscreenExitCount: 0,
        pasteAttemptCount: 0,
        shortcutAttemptCount: 0,
        splitScreenCount: 0,
        switchAfterRevealAttemptCount: 0,
        awayTotalSec: 0,
        awayMaxSec: 0,
        rapidGuessCount: 0,
        rapidStreakMax: 0,
        rapidClickCount: 0,
        refreshCount: 0,
        concurrentCount: 0,
        sameChoiceStreakMax: 0,
        guessingFlag: false,
        idleLocked: false,
        violationLocked: false,
        integrityLevel: 'CLEAN',
        notes: [],
        evidenceLog: [],
      };

      const prevLog: IntegrityEvidenceEvent[] = Array.isArray(prev.evidenceLog)
        ? [...prev.evidenceLog]
        : [];
      const awaySec =
        typeof opts?.durationAwaySec === 'number' && opts.durationAwaySec > 0
          ? Math.min(3600, Math.round(opts.durationAwaySec))
          : undefined;

      let nextTab = prev.tabSwitchCount;
      let nextFs = prev.fullscreenExitCount;
      let nextCopy = prev.copyAttemptCount;
      let nextPaste = prev.pasteAttemptCount ?? 0;
      let nextShortcut = prev.shortcutAttemptCount ?? 0;
      let nextSplit = prev.splitScreenCount ?? 0;
      let nextSwitchAfterReveal = prev.switchAfterRevealAttemptCount ?? 0;
      let nextRapidGuess = prev.rapidGuessCount ?? 0;
      let nextRapidClick = prev.rapidClickCount ?? 0;
      let nextRefresh = prev.refreshCount ?? 0;
      let nextConcurrent = prev.concurrentCount ?? 0;
      let nextAwayTotal = prev.awayTotalSec ?? 0;
      let nextAwayMax = prev.awayMaxSec ?? 0;

      if (type === 'tab_return') {
        const dur = awaySec ?? 1;
        nextAwayTotal += dur;
        nextAwayMax = Math.max(nextAwayMax, dur);
        let enriched = false;
        for (let i = prevLog.length - 1; i >= 0; i -= 1) {
          if (prevLog[i].type === 'tab_switch' && prevLog[i].durationAwaySec === undefined) {
            prevLog[i] = {
              ...prevLog[i],
              durationAwaySec: dur,
              detail: `${prevLog[i].detail} (หายไปจากหน้าสอบ ${dur} วินาที)`,
            };
            enriched = true;
            break;
          }
        }
        if (!enriched) {
          prevLog.push({
            id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'tab_return',
            at: nowIso,
            questionIndex: qIndex,
            questionCode: qCode,
            durationAwaySec: dur,
            detail: opts?.detail ?? `กลับเข้าหน้าทำข้อสอบหลังหายไป ${dur} วินาที`,
            severity: dur >= 10 ? 'high' : 'warning',
          });
        }
      } else {
        if (type === 'tab_switch') nextTab += 1;
        else if (type === 'fullscreen_exit') nextFs += 1;
        else if (type === 'copy_attempt') nextCopy += 1;
        else if (type === 'paste_attempt') nextPaste += 1;
        else if (type === 'shortcut_attempt') nextShortcut += 1;
        else if (type === 'split_screen_resize') nextSplit += 1;
        else if (type === 'switch_after_reveal_attempt') nextSwitchAfterReveal += 1;
        else if (type === 'rapid_guess') nextRapidGuess += 1;
        else if (type === 'rapid_click') nextRapidClick += 1;
        else if (type === 'page_refresh') nextRefresh += 1;
        else if (type === 'concurrent_session') nextConcurrent += 1;
        if (awaySec !== undefined) {
          nextAwayTotal += awaySec;
          nextAwayMax = Math.max(nextAwayMax, awaySec);
        }

        const severity: IntegrityEvidenceEvent['severity'] =
          type === 'copy_attempt' || type === 'fullscreen_exit' || type === 'rapid_guess' || type === 'rapid_click'
            ? 'warning'
            : 'high';
        prevLog.push({
          id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type,
          at: nowIso,
          questionIndex: qIndex,
          questionCode: qCode,
          ...(awaySec !== undefined ? { durationAwaySec: awaySec } : {}),
          detail: opts?.detail ?? alertText ?? type,
          severity,
        });
      }

      const combinedViolations = nextTab + nextFs;
      const enforced =
        isSecureExamMode(latest.mode) &&
        (latest.isSecureMode !== false || latest.mode === 'daily_pretest');
      const verdict = enforced
        ? evaluateIntegrity(
            {
              ...prev,
              tabSwitchCount: nextTab,
              fullscreenExitCount: nextFs,
              copyAttemptCount: nextCopy,
              pasteAttemptCount: nextPaste,
              shortcutAttemptCount: nextShortcut,
              splitScreenCount: nextSplit,
              rapidGuessCount: nextRapidGuess,
              rapidStreakMax: Math.max(prev.rapidStreakMax ?? 0, rapidStreakRef.current),
              rapidClickCount: nextRapidClick,
              refreshCount: nextRefresh,
              concurrentCount: nextConcurrent,
              awayTotalSec: nextAwayTotal,
              awayMaxSec: nextAwayMax,
            },
            { latestAwaySec: awaySec, rapidStreak: rapidStreakRef.current, exemptAll: integrityAdminExempt }
          )
        : { cancel: false, reasonCode: null, reasonTh: null };
      const reachedViolationLimit = verdict.cancel;

      const nextLevel: ExamIntegritySummary['integrityLevel'] =
        reachedViolationLimit ||
        nextTab >= 2 ||
        nextAwayTotal >= 20 ||
        nextPaste >= 1 ||
        nextShortcut >= 1 ||
        nextSplit >= 1 ||
        nextSwitchAfterReveal >= 1 ||
        nextRapidGuess >= 2 ||
        prev.integrityLevel === 'WARNING'
          ? 'WARNING'
          : nextTab >= 1 || nextCopy >= 1 || nextFs >= 1 || nextRapidGuess >= 1 || prev.integrityLevel === 'NOTICE'
            ? 'NOTICE'
            : 'CLEAN';

      const nextIntegrity: ExamIntegritySummary = {
        ...prev,
        tabSwitchCount: nextTab,
        copyAttemptCount: nextCopy,
        fullscreenExitCount: nextFs,
        pasteAttemptCount: nextPaste,
        shortcutAttemptCount: nextShortcut,
        splitScreenCount: nextSplit,
        switchAfterRevealAttemptCount: nextSwitchAfterReveal,
        rapidGuessCount: nextRapidGuess,
        rapidStreakMax: Math.max(prev.rapidStreakMax ?? 0, rapidStreakRef.current),
        rapidClickCount: nextRapidClick,
        refreshCount: nextRefresh,
        concurrentCount: nextConcurrent,
        cancelled: Boolean(prev.cancelled || reachedViolationLimit),
        ...(reachedViolationLimit
          ? {
              cancelReasonCode: verdict.reasonCode ?? undefined,
              cancelReasonTh: verdict.reasonTh ?? undefined,
              cancelledAt: nowIso,
            }
          : {}),
        guessingFlag: Boolean(prev.guessingFlag || nextRapidGuess >= 2),
        awayTotalSec: nextAwayTotal,
        awayMaxSec: nextAwayMax,
        idleLocked: prev.idleLocked || type === 'idle_lock',
        violationLocked: prev.violationLocked || type === 'violation_lock' || reachedViolationLimit,
        integrityLevel: nextLevel,
        evidenceLog: prevLog.slice(-100),
      };
      const updated: ExamSession = {
        ...latest,
        ...(reachedViolationLimit
          ? { status: 'cancelled' as const, score: 0, accuracy: 0, completedAt: nowIso }
          : {}),
        updatedAt: nowIso,
        integrity: nextIntegrity,
      };

      const eventPayload: IntegrityEventInput = {
        type: reachedViolationLimit ? 'integrity_cancel' : type,
        questionIndex: qIndex,
        questionCode: qCode,
        ...(awaySec !== undefined ? { durationAwaySec: awaySec } : {}),
        detail:
          reachedViolationLimit
            ? `ยกเลิกชุดข้อสอบ: ${verdict.reasonTh} ไม่ให้คะแนน เด้งไปทำชุดใหม่`
            : (opts?.detail ?? alertText ?? undefined),
        at: nowIso,
      };

      void logUserActivityEvent({
        category: 'INTEGRITY',
        eventType: `EXAM_INTEGRITY_${(reachedViolationLimit ? 'INTEGRITY_CANCEL' : type).toUpperCase()}`,
        moduleKey: 'exam_runner',
        screenLabel: latest.title,
        activityState: 'IN_EXAM',
        title: `หลักฐานความซื่อสัตย์ (${latest.title}) · ข้อ ${qIndex}`,
        detail: eventPayload.detail ?? alertText ?? type,
        pausedSec: awaySec ?? 0,
        meta: {
          sessionId: latest.id,
          questionIndex: qIndex,
          questionCode: qCode ?? null,
          integrityLevel: nextLevel,
        },
      });
      if (document.visibilityState === 'visible') {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'exam_runner',
          screenLabel: latest.title,
          activityState: 'IN_EXAM',
          triggerReason: 'integrity_alert',
          force: true,
        });
      }

      if (reachedViolationLimit) {
        idleLockedTriggeredRef.current = true;
        setIsViolationLocked(true);
        onUpdateSession(updated);
        setIntegrityCancelledReason(verdict.reasonTh);
        setIntegrityAlert(
          `ชุดข้อสอบถูกยกเลิก: ${verdict.reasonTh} — ไม่ให้คะแนน ไม่ปลดล็อก ต้องทำชุดใหม่ข้อไม่ซ้ำชุดเดิม`
        );
        if (updated.serverManaged && onSyncProgress) {
          onSyncProgress({ ...updated, status: 'in_progress' }, undefined, eventPayload);
        }
        return;
      }

      onUpdateSession(updated);
      const shouldShowBanner = opts?.showBanner ?? secureMode;
      if (alertText && shouldShowBanner) {
        setIntegrityAlert(alertText);
      }
      if (updated.serverManaged && onSyncProgress) {
        onSyncProgress(updated, undefined, eventPayload);
      }
    },
    [onUpdateSession, onSyncProgress, onCompleteSession, questionMap]
  );

  // Forensic integrity listener: collect timestamped evidence across BOTH Secure Exam AND Practice modes
  // (in Practice mode, silently logs evidence without blocking/locking; in Secure mode, warns & enforces policy)
  useEffect(() => {
    if (
      integrityAdminExempt ||
      (secureMode && !strictGateCleared) ||
      session.status !== 'in_progress' ||
      session.isPaused ||
      isLocked
    ) {
      return;
    }

    if (typeof window !== 'undefined' && initialViewportWidthRef.current < 320) {
      initialViewportWidthRef.current = window.innerWidth;
    }

    // Deduplicate visibilitychange + blur + fullscreenchange fired by a single switch
    const triggerTabSwitch = (reason: 'tab_hidden' | 'window_blur') => {
      if (idleLockedTriggeredRef.current) return;
      const now = Date.now();
      if (awayStartMsRef.current === null) {
        awayStartMsRef.current = now;
      }
      if (now - lastTabSwitchMsRef.current < 2500) return;
      lastTabSwitchMsRef.current = now;
      const latest = sessionRef.current;
      const qNum = latest.currentIndex + 1;
      const prevTotal =
        (latest.integrity?.tabSwitchCount ?? 0) +
        (latest.integrity?.fullscreenExitCount ?? 0);
      const nextTotal = prevTotal + 1;
      const strictLock = (latest.strictPolicy ?? 'log_only') === 'supervised_strict';
      const detailText =
        reason === 'tab_hidden'
          ? `สลับแท็บหรือพับหน้าต่างออกจากหน้าสอบ ขณะอยู่ข้อ ${qNum}`
          : `คลิกสลับไปหน้าต่าง/แอปอื่นออกจากหน้าสอบ ขณะอยู่ข้อ ${qNum}`;
      recordIntegrityEvent(
        'tab_switch',
        secureMode
          ? strictLock
            ? `เตือนครั้งที่ ${nextTotal}/${MAX_STRICT_VIOLATIONS}: พบการสลับหน้าจอที่ข้อ ${qNum} ครบ ${MAX_STRICT_VIOLATIONS} ครั้งชุดนี้จะถูกยกเลิกและต้องทำใหม่`
            : `เตือนครั้งที่ ${nextTotal}/${MAX_STRICT_VIOLATIONS}: พบการสลับหน้าจอ/ออกจากหน้าสอบที่ข้อ ${qNum} ครบ ${MAX_STRICT_VIOLATIONS} ครั้งชุดนี้จะถูกยกเลิกและต้องทำใหม่`
          : null,
        { detail: detailText }
      );
    };

    const triggerTabReturn = () => {
      if (awayStartMsRef.current === null || idleLockedTriggeredRef.current) return;
      const awaySec = Math.round((Date.now() - awayStartMsRef.current) / 1000);
      awayStartMsRef.current = null;
      if (awaySec >= 1) {
        const qNum = sessionRef.current.currentIndex + 1;
        const prevAwayTotal = sessionRef.current.integrity?.awayTotalSec ?? 0;
        const nextAwayTotal = prevAwayTotal + awaySec;
        recordIntegrityEvent(
          'tab_return',
          secureMode || sessionRef.current.mode === 'daily_pretest'
            ? `คุณออกจากหน้าสอบไป ${awaySec} วินาที (สะสม ${nextAwayTotal}/${INTEGRITY_LIMITS.awayTotalMaxSec} วินาที) ออกครั้งเดียวเกิน ${INTEGRITY_LIMITS.awaySingleMaxSec} วินาที หรือสะสมเกิน ${INTEGRITY_LIMITS.awayTotalMaxSec} วินาที ชุดนี้จะถูกยกเลิกและต้องทำใหม่`
            : null,
          {
            durationAwaySec: awaySec,
            detail: `กลับเข้าหน้าทำข้อสอบที่ข้อ ${qNum} (หายไปจากหน้าสอบ ${awaySec} วินาที สะสม ${nextAwayTotal} วินาที)`,
          }
        );
      }
    };

    const onVisChange = () => {
      if (document.hidden) {
        triggerTabSwitch('tab_hidden');
      } else {
        triggerTabReturn();
      }
    };
    const onWindowBlur = () => {
      triggerTabSwitch('window_blur');
    };
    const onWindowFocus = () => {
      triggerTabReturn();
    };
    const onWindowResize = () => {
      if (idleLockedTriggeredRef.current) return;
      const availW = window.screen?.availWidth ?? 0;
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      if (availW >= 900 && curW > 0) {
        const baselineW = Math.max(initialViewportWidthRef.current, availW * 0.8);
        const isSplitNarrow = curW < baselineW * 0.72 && curW < availW * 0.65;
        const now = Date.now();
        if (isSplitNarrow && now - lastSplitResizeMsRef.current > 8000) {
          lastSplitResizeMsRef.current = now;
          const qNum = sessionRef.current.currentIndex + 1;
          recordIntegrityEvent(
            'split_screen_resize',
            secureMode
              ? `บันทึกหลักฐาน: ตรวจพบการย่อขนาดหน้าต่างเหลือ ${curW}×${curH}px ที่ข้อ ${qNum} (ลักษณะคล้ายแบ่งครึ่งหน้าจอ Split-Screen)`
              : null,
            {
              detail: `ย่อหน้าต่างเหลือ ${curW}×${curH}px จากจอ ${availW}px ขณะอยู่ข้อ ${qNum} (ลักษณะแบ่งครึ่งหน้าจอ Split-Screen)`,
            }
          );
        }
      }
    };
    const onPasteCapture = (e: ClipboardEvent) => {
      if (idleLockedTriggeredRef.current) return;
      const pastedLen = e.clipboardData?.getData('text')?.length ?? 0;
      const qNum = sessionRef.current.currentIndex + 1;
      if (secureMode) {
        e.preventDefault();
      }
      recordIntegrityEvent(
        'paste_attempt',
        secureMode
          ? `ไม่อนุญาตให้วางข้อความจากคลิปบอร์ด (Paste) ในโหมดสอบจริง (บันทึกหลักฐานที่ข้อ ${qNum})`
          : null,
        {
          detail: `พยายามวางข้อความจากภายนอก (Paste ${pastedLen} ตัวอักษร) ขณะอยู่ข้อ ${qNum}`,
        }
      );
    };
    const onFullscreenChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (activeFs) {
        enteredFullscreenRef.current = true;
      } else if (enteredFullscreenRef.current && !idleLockedTriggeredRef.current) {
        const now = Date.now();
        // Share dedup window with tabSwitch so exiting fullscreen via Alt+Tab never double-counts
        if (now - lastTabSwitchMsRef.current < 2500) return;
        lastTabSwitchMsRef.current = now;
        const latest = sessionRef.current;
        const qNum = latest.currentIndex + 1;
        const prevTotal =
          (latest.integrity?.tabSwitchCount ?? 0) +
          (latest.integrity?.fullscreenExitCount ?? 0);
        const nextTotal = prevTotal + 1;
        const strictLock = (latest.strictPolicy ?? 'log_only') === 'supervised_strict';
        recordIntegrityEvent(
          'fullscreen_exit',
          secureMode
            ? strictLock
              ? `เตือนครั้งที่ ${nextTotal}/${MAX_STRICT_VIOLATIONS}: ออกจากโหมดเต็มจอที่ข้อ ${qNum} ครบ ${MAX_STRICT_VIOLATIONS} ครั้งชุดนี้จะถูกยกเลิกและต้องทำใหม่`
              : `บันทึกหลักฐานครั้งที่ ${nextTotal}: ออกจากโหมดเต็มจอที่ข้อ ${qNum}`
            : null,
          { detail: `ออกจากโหมดเต็มจอระหว่างทำข้อสอบ ขณะอยู่ข้อ ${qNum}` }
        );
      }
    };

    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('resize', onWindowResize);
    document.addEventListener('paste', onPasteCapture);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('resize', onWindowResize);
      document.removeEventListener('paste', onPasteCapture);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [secureMode, strictGateCleared, session.status, session.isPaused, isLocked, recordIntegrityEvent]);

  // รีเฟรชหน้าระหว่างสอบเพื่อเปลี่ยนชุดข้อ: เตือนก่อน เกินเกณฑ์ยกเลิกชุด
  useEffect(() => {
    if (!integrityEnforced || session.status !== 'in_progress' || !strictGateCleared) return;
    if (isIntegrityAdminRole(userRole)) return; // แอดมินรีเฟรชตรวจระบบ ไม่นับเป็นทุจริต
    try {
      const w = window as unknown as { __smartM1LoadId?: string };
      if (!w.__smartM1LoadId) w.__smartM1LoadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const key = `smart-m1:exam-page-load:${session.id}`;
      const prevLoad = sessionStorage.getItem(key);
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (prevLoad && prevLoad !== w.__smartM1LoadId && nav?.type === 'reload') {
        const nextRefresh = (sessionRef.current.integrity?.refreshCount ?? 0) + 1;
        recordIntegrityEvent(
          'page_refresh',
          `เตือน: รีเฟรชหน้าระหว่างสอบ (ครั้งที่ ${nextRefresh}/${INTEGRITY_LIMITS.refreshMax}) ครบ ${INTEGRITY_LIMITS.refreshMax} ครั้งชุดนี้จะถูกยกเลิกและต้องทำชุดใหม่`,
          { detail: `รีเฟรชหน้าระหว่างสอบครั้งที่ ${nextRefresh} ที่ข้อ ${sessionRef.current.currentIndex + 1}` }
        );
      }
      sessionStorage.setItem(key, w.__smartM1LoadId);
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, strictGateCleared]);

  // เหลือสิทธิ์รีเฟรชครั้งสุดท้าย: ดัก beforeunload ให้เบราว์เซอร์ถามยืนยันก่อน
  // (ข้อความในกล่องเป็นของเบราว์เซอร์เอง กำหนดเองไม่ได้) อ่านค่าล่าสุดจาก ref เสมอ
  useEffect(() => {
    if (!integrityEnforced || session.status !== 'in_progress' || !strictGateCleared) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const latest = sessionRef.current;
      if (latest.status !== 'in_progress' || latest.isPaused) return;
      if (!shouldWarnBeforeUnloadOnLastRefresh(latest.integrity?.refreshCount, INTEGRITY_LIMITS.refreshMax, userRole)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [integrityEnforced, session.status, strictGateCleared, userRole]);

  // Heartbeat ตรวจล็อกอินสองเครื่อง/สองหน้าต่างเปิดชุดเดียวกันพร้อมกัน
  useEffect(() => {
    if (!integrityEnforced || !session.serverManaged || session.status !== 'in_progress' || !strictGateCleared) return;
    let instanceId = '';
    try {
      instanceId = sessionStorage.getItem('smart-m1:exam-instance') || '';
      if (!instanceId) {
        instanceId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem('smart-m1:exam-instance', instanceId);
      }
    } catch {
      instanceId = `${Date.now()}-nostorage`;
    }
    let stopped = false;
    const beat = async () => {
      try {
        const res = await heartbeatSecureExamSession(session.id, instanceId);
        if (!stopped && res.concurrent && res.warningTh) setIntegrityAlert(res.warningTh);
      } catch (err) {
        const typed = err as Error & { code?: string; data?: Record<string, unknown> };
        if (!stopped && typed.code === 'INTEGRITY_CANCELLED') {
          const reason = typeof typed.data?.reasonTh === 'string' ? typed.data.reasonTh : typed.message;
          idleLockedTriggeredRef.current = true;
          setIntegrityCancelledReason(reason);
          setIntegrityAlert(`ชุดข้อสอบถูกยกเลิก: ${reason} — ไม่ให้คะแนน ไม่ปลดล็อก ต้องทำชุดใหม่`);
        }
      }
    };
    void beat();
    const timer = window.setInterval(() => void beat(), 15000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [session.id, session.serverManaged, session.status, strictGateCleared, integrityEnforced]);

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

  const handleEnterStrictExam = async (policy: 'log_only' | 'supervised_strict') => {
    setSelectedStrictPolicy(policy);
    const updatedPolicySession: ExamSession = {
      ...sessionRef.current,
      strictPolicy: policy,
      updatedAt: new Date().toISOString(),
    };
    onUpdateSession(updatedPolicySession);
    if (policy === 'supervised_strict') {
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          enteredFullscreenRef.current = true;
          setIsFullscreen(true);
        }
      } catch {
        setFullscreenUnsupportedNote(true);
      }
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
    setSelectedStrictPolicy(session.strictPolicy ?? 'log_only');
    setStrictGateCleared(skipRulesGate);
    lastActivityMsRef.current = Date.now();
    setIdleRemainingSec(IDLE_LOCK_SECONDS);
  }, [session.id, session.mode, session.status, session.strictPolicy, secureMode, skipRulesGate]);

  // 5-minute inactivity auto-lock strictly applies ONLY in opted-in supervised_strict mode (P2-TIME)
  useEffect(() => {
    if (
      integrityAdminExempt ||
      !isSupervisedStrict ||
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

  // Sync numeric/short-answer input draft & progressive hint stage when navigating between questions
  useEffect(() => {
    const baseHints = (currentAttempt?.hintsUsedCount ?? 0) as 0 | 1 | 2 | 3;
    setRevealedHintStep(
      currentAttempt?.guidedRetryPending && baseHints < 1 ? 1 : baseHints
    );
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
      isLocked ||
      Boolean(miniLessonModal) ||
      practiceTimerFrozen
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
    miniLessonModal,
    practiceTimerFrozen,
    onUpdateSession,
    onCompleteSession,
  ]);

  // Server-deadline watcher: the wall-clock tick above freezes while the
  // screen is idle/violation locked (or the rules gate is still open), but
  // the server deadline (started_at + timeLimitSec) keeps running and the
  // server rejects answers after it. Without this watcher a locked screen
  // past the deadline never auto-submits: on unlock the tick anchor resets,
  // elapsedSec is still below the limit, and every answer is rejected with
  // EXAM_DEADLINE_EXCEEDED until the student finds the submit button.
  // Fire exactly once when the server deadline passes, locked or not.
  const deadlineAutoSubmitRef = useRef<boolean>(false);
  useEffect(() => {
    if (
      !secureMode ||
      session.status !== 'in_progress' ||
      !session.deadlineAt ||
      isSubmitting ||
      deadlineAutoSubmitRef.current
    ) {
      return;
    }
    const deadlineMs = Date.parse(session.deadlineAt);
    if (!Number.isFinite(deadlineMs)) return;
    const checkDeadline = () => {
      if (deadlineAutoSubmitRef.current) return;
      const latest = sessionRef.current;
      if (latest.status !== 'in_progress') return;
      if (Date.now() < deadlineMs) return;
      deadlineAutoSubmitRef.current = true;
      void onCompleteSession({
        ...latest,
        elapsedSec:
          latest.timeLimitSec !== null
            ? Math.max(latest.elapsedSec, latest.timeLimitSec)
            : latest.elapsedSec,
        isPaused: false,
        updatedAt: new Date().toISOString(),
      });
    };
    checkDeadline();
    const timer = window.setInterval(checkDeadline, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkDeadline();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [secureMode, session.status, session.deadlineAt, isSubmitting, onCompleteSession]);

  // Live wall-clock accurate Break/Pause timer (counts minutes/seconds spent resting while paused)
  const lastPauseTickMsRef = useRef<number>(Date.now());
  const pauseSyncCounterRef = useRef<number>(0);

  useEffect(() => {
    if (
      session.status !== 'in_progress' ||
      !session.isPaused ||
      secureMode ||
      isSubmitting ||
      isLocked
    ) {
      return;
    }

    lastPauseTickMsRef.current = Date.now();
    pauseSyncCounterRef.current = 0;

    const applyPauseTick = () => {
      const nowMs = Date.now();
      const deltaSec = Math.floor((nowMs - lastPauseTickMsRef.current) / 1000);
      if (deltaSec <= 0) return;
      lastPauseTickMsRef.current += deltaSec * 1000;

      const latest = sessionRef.current;
      if (latest.status !== 'in_progress' || !latest.isPaused) return;

      const nextPaused = Math.min(86400, (latest.pausedDurationSec ?? 0) + deltaSec);
      const updated: ExamSession = {
        ...latest,
        pausedDurationSec: nextPaused,
        updatedAt: new Date(nowMs).toISOString(),
      };
      onUpdateSession(updated);

      pauseSyncCounterRef.current += deltaSec;
      if (pauseSyncCounterRef.current >= 15 && updated.serverManaged && onSyncProgress) {
        pauseSyncCounterRef.current = 0;
        onSyncProgress(updated);
      }
    };

    const timer = window.setInterval(applyPauseTick, 1000);
    const onVisReturn = () => {
      if (document.visibilityState === 'visible') {
        applyPauseTick();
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
    secureMode,
    isSubmitting,
    isLocked,
    onUpdateSession,
    onSyncProgress,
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
      return Boolean(
        a &&
          (a.selectedIndex !== null ||
            Boolean(a.textAnswer && a.textAnswer.trim()) ||
            hasStructuredAnswerValue(a.structuredAnswer))
      );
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

  const setSaveIndicator = useCallback(
    (tone: 'idle' | 'saving' | 'saved' | 'error', label: string, autoClearMs = 0) => {
      if (saveFlashTimerRef.current !== null) {
        window.clearTimeout(saveFlashTimerRef.current);
        saveFlashTimerRef.current = null;
      }
      setSaveStatus({ tone, label });
      if (autoClearMs > 0) {
        saveFlashTimerRef.current = window.setTimeout(() => {
          setSaveStatus((prev) => (prev.label === label ? { tone: 'idle', label: '' } : prev));
        }, autoClearMs);
      }
    },
    []
  );

  const triggerAutoSave = useCallback(
    (updated: ExamSession, label = 'บันทึกในเครื่องแล้ว') => {
      onUpdateSession({ ...updated, updatedAt: new Date().toISOString() });
      if (!updated.serverManaged) {
        setSaveIndicator('saved', label, 1800);
      } else if (label) {
        setSaveIndicator('saving', label);
      }
    },
    [onUpdateSession, setSaveIndicator]
  );

  const handleGoTo = useCallback(
    (idx: number) => {
      if (idleLockedTriggeredRef.current) return;
      const latest = sessionRef.current;
      if (idx < 0 || idx >= latest.questionIds.length) return;
      // Block moving forward while wrong-answer reflection cooldown is active
      if (idx > latest.currentIndex && wrongCooldownUntilMsRef.current > Date.now()) {
        return;
      }
      wrongCooldownUntilMsRef.current = 0;
      setWrongCooldownLeftSec(0);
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

  const isQuestionLockedAfterReveal = useCallback(
    (sess: ExamSession, qId: string): boolean => {
      const sessSecure =
        typeof sess.isSecureMode === 'boolean'
          ? sess.isSecureMode || Boolean(sess.offlineEncryptedVault)
          : (!sess.guidedFunMode && isSecureExamMode(sess.mode)) ||
            Boolean(sess.offlineEncryptedVault);
      if (sessSecure) return false;
      const att = sess.attempts[qId];
      if (att?.guidedRetryPending && !sess.revealedAnswers?.[qId]) {
        return false;
      }
      return Boolean(
        sess.revealedAnswers?.[qId] ||
          att?.firstAttempt ||
          (att?.revealEvents?.length ?? 0) > 0
      );
    },
    []
  );

  // Reasoning-choice answer lock: once an eligible practice/daily question
  // is answered, the method panel is visible, so the answer must not change
  // afterwards (reading the method options must not become a hint to switch
  // answers). Daily stays locked after choosing too; practice is then also
  // covered by the reveal lock. Guided-retry questions are exempt until the
  // final answer, and navigation to other questions is never blocked.
  const isReasoningAnswerLocked = useCallback(
    (sess: ExamSession, qId: string): boolean => {
      if (sess.mode !== 'practice' && sess.mode !== 'daily_pretest') return false;
      const q = questionMap.get(qId);
      if (!q || !isReasoningChoiceEligible(sess.mode, q)) return false;
      const att = sess.attempts[qId];
      if (!att || att.guidedRetryPending) return false;
      const answered =
        att.selectedIndex !== null ||
        Boolean(att.textAnswer?.trim()) ||
        hasStructuredAnswerValue(att.structuredAnswer);
      if (!answered || att.isUnknown || att.skipped || att.notYetLearned) return false;
      if (sess.mode === 'daily_pretest') return true;
      return !sess.reasoningChoices?.[qId];
    },
    [questionMap]
  );

  const handleSelectChoice = useCallback(
    (choiceIdx: number) => {
      if (idleLockedTriggeredRef.current) return;
      const nowMs = Date.now();
      if (readingLockUntilMsRef.current > nowMs || spamCooldownUntilMsRef.current > nowMs) {
        return;
      }
      const latest = sessionRef.current;
      if (latest.isPaused || latest.status !== 'in_progress' || !currentQId || !currentQuestion) return;
      const curAtt = latest.attempts[currentQId];
      if (!curAtt) return;
      // In guided retry state, prevent clicking the exact same first wrong option again
      if (curAtt.guidedRetryPending && curAtt.guidedFirstWrongIndex === choiceIdx) {
        return;
      }
      // Anti-switch lock: in instant-reveal practice modes, lock answer once revealed so kids cannot toggle to the green answer
      if (isQuestionLockedAfterReveal(latest, currentQId)) {
        const qNum = latest.currentIndex + 1;
        recordIntegrityEvent('switch_after_reveal_attempt', null, {
          detail: `พยายามกดเปลี่ยนคำตอบที่ข้อ ${qNum} หลังจากระบบเฉลยแล้ว (ระบบล็อกคะแนนไว้ตามคำตอบครั้งแรก)`,
          showBanner: false,
        });
        return;
      }
      // Reasoning-choice lock: method options are visible, answer is final
      if (isReasoningAnswerLocked(latest, currentQId)) return;
      resetIdleTimer();

      // กดรัว ๆ เปลี่ยนคำตอบไปมา: 6 ครั้งใน 10 วินาที = เหตุการณ์รัว 1 ครั้ง
      if (integrityEnforced && !isSpeedMode) {
        choiceClickTimesRef.current = [
          ...choiceClickTimesRef.current.filter((t) => nowMs - t < 10000),
          nowMs,
        ];
        if (choiceClickTimesRef.current.length >= 6) {
          choiceClickTimesRef.current = [];
          const nextRapidClick = (latest.integrity?.rapidClickCount ?? 0) + 1;
          recordIntegrityEvent(
            'rapid_click',
            `เตือน: กดเลือกคำตอบรัวเปลี่ยนไปมา (ครั้งที่ ${nextRapidClick}/${INTEGRITY_LIMITS.rapidClickMax}) เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
            { detail: `กดเลือกคำตอบรัว 6 ครั้งใน 10 วินาทีที่ข้อ ${latest.currentIndex + 1}` }
          );
          if (nextRapidClick >= INTEGRITY_LIMITS.rapidClickMax) return;
        }
      }

      const nowIso = new Date().toISOString();
      const canTriggerGuidedRetry = Boolean(
        isGuidedFunMode && !curAtt.firstAttempt && !curAtt.guidedRetryPending
      );
      // Offline practice pool evaluates locally; protected server questions NEVER trust client correctness
      const isOfflinePractice =
        !latest.serverManaged &&
        currentQuestion.pool === 'OFFLINE_PRACTICE' &&
        typeof currentQuestion.correctIndex === 'number';
      const localCorrect = isOfflinePractice ? choiceIdx === currentQuestion.correctIndex : null;
      const offlineGuidedRetry = Boolean(
        isOfflinePractice && canTriggerGuidedRetry && localCorrect === false
      );

      const nextRevealed =
        isOfflinePractice && !offlineGuidedRetry && typeof currentQuestion.correctIndex === 'number'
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

      const baseHintsUsed = secureMode ? 0 : ((curAtt.hintsUsedCount ?? revealedHintStep) as 0 | 1 | 2 | 3);
      const hintsUsed = (offlineGuidedRetry ? Math.max(1, baseHintsUsed) : baseHintsUsed) as 0 | 1 | 2 | 3;

      const updated: ExamSession = {
        ...latest,
        revealedAnswers: nextRevealed,
        attempts: {
          ...latest.attempts,
          [currentQId]: {
            ...curAtt,
            selectedIndex: choiceIdx,
            textAnswer: null,
            structuredAnswer: null,
            assistanceTracked: true,
            hintsUsedCount: hintsUsed,
            isUnknown: false,
            notYetLearned: false,
            skipped: false,
            isCorrect: localCorrect,
            answeredAt: nowIso,
            ...(offlineGuidedRetry
              ? {
                  guidedRetryPending: true,
                  guidedFirstWrongIndex: choiceIdx,
                }
              : curAtt.guidedRetryPending && isOfflinePractice
                ? {
                    guidedRetryPending: false,
                    retryCount: (curAtt.retryCount ?? 0) + 1,
                    isRetryAfterReveal: false,
                  }
                : {}),
            ...(isOfflinePractice && !curAtt.firstAttempt
              ? {
                  firstAttempt: {
                    selectedIndex: choiceIdx,
                    textAnswer: null,
                    structuredAnswer: null,
                    isCorrect: localCorrect,
                    confidence: curAtt.confidence ?? null,
                    hintsUsedCount: hintsUsed,
                    recordedAt: nowIso,
                  },
                }
              : {}),
          },
        },
      };
      if (offlineGuidedRetry) {
        setRevealedHintStep((prev) => (prev < 1 ? 1 : prev));
        playWrongBuzz();
      }
      triggerAutoSave(
        updated,
        latest.serverManaged ? 'กำลังบันทึกคำตอบ...' : 'บันทึกคำตอบในเครื่องแล้ว'
      );

      // ตอบเร็วกว่าเวลาอ่านโจทย์ที่เป็นไปได้ต่อเนื่องหลายข้อ
      if (integrityEnforced && !isSpeedMode && curAtt.selectedIndex === null) {
        const elapsedEnterSec = Math.max(0.2, (Date.now() - questionEnteredAtMsRef.current) / 1000);
        const minSec = minReadingSec(currentQuestion.question || '');
        if (elapsedEnterSec < minSec) {
          rapidStreakRef.current += 1;
          setRapidGuessStreak(rapidStreakRef.current);
          recordIntegrityEvent(
            'rapid_guess',
            rapidStreakRef.current >= 3
              ? `เตือน: ตอบเร็วกว่าเวลาอ่านโจทย์ติดต่อกัน ${rapidStreakRef.current} ข้อ (เกณฑ์ยกเลิก ${INTEGRITY_LIMITS.rapidStreakMax} ข้อติดต่อกัน) อ่านโจทย์ให้จบก่อนตอบ`
              : null,
            {
              detail: `ตอบข้อ ${latest.currentIndex + 1} ใน ${elapsedEnterSec.toFixed(1)} วินาที เร็วกว่าเวลาอ่านขั้นต่ำ ${minSec} วินาที (ติดต่อกัน ${rapidStreakRef.current} ข้อ)`,
              showBanner: rapidStreakRef.current >= 3,
            }
          );
          if (rapidStreakRef.current >= INTEGRITY_LIMITS.rapidStreakMax) return;
        } else {
          rapidStreakRef.current = 0;
          setRapidGuessStreak(0);
        }
      }

      // Real-time Anti-Guessing Pattern & Spam Guard (skipped in Speed Drill)
      if (!isSpeedMode && !integrityAdminExempt) {
        const elapsedSinceEnterSec = Math.max(
          0.2,
          (Date.now() - questionEnteredAtMsRef.current) / 1000
        );
        recentChoiceIndicesRef.current = [...recentChoiceIndicesRef.current.slice(-4), choiceIdx];
        recentAnswerTimesSecRef.current = [
          ...recentAnswerTimesSecRef.current.slice(-4),
          elapsedSinceEnterSec,
        ];
        const pattern = detectGuessPattern({
          recentChoiceIndices: recentChoiceIndicesRef.current,
          recentElapsedSec: recentAnswerTimesSecRef.current,
          policy: antiGuessingPolicy,
        });
        if (pattern.triggered && pattern.cooldownSec > 0) {
          spamCooldownUntilMsRef.current = Date.now() + pattern.cooldownSec * 1000;
          setSpamCooldownLeftSec(pattern.cooldownSec);
          setSpamNoticeMsg(pattern.messageTh);
          recentChoiceIndicesRef.current = [];
          recentAnswerTimesSecRef.current = [];
          recordIntegrityEvent('rapid_guess', null, {
            detail:
              pattern.messageTh ??
              `ตรวจพบพฤติกรรมเดาสุ่มที่ข้อ ${latest.currentIndex + 1} (${elapsedSinceEnterSec.toFixed(1)} วิ)`,
            showBanner: false,
          });
          void logUserActivityEvent({
            category: 'INTEGRITY',
            eventType: 'ANTI_GUESSING_GUARD',
            moduleKey: 'exam_runner',
            screenLabel: latest.title,
            activityState: 'IN_EXAM',
            title: `ป้องกันการเดาสุ่ม: ${latest.title}`,
            detail: pattern.messageTh ?? 'ตรวจพบการกดตอบเร็วหรือกดตัวเลือกซ้ำผิดปกติ',
            meta: {
              sessionId: latest.id,
              reason: pattern.reason,
              questionIndex: latest.currentIndex + 1,
              elapsedSec: Number(elapsedSinceEnterSec.toFixed(1)),
            },
          });
        }
      }

      // Gentle real-time check in secure exam modes (neutral verification notice, never an accusation)
      if (secureMode && !isSpeedMode && !integrityAdminExempt) {
        if (curAtt.timeSpentSec <= 4) {
          setRapidGuessStreak((prev) => prev + 1);
        } else {
          setRapidGuessStreak(0);
        }
      }

      if (latest.serverManaged && onSaveAnswer) {
        const seq = ++saveSeqRef.current;
        void Promise.resolve(
          onSaveAnswer({
            session: updated,
            questionId: currentQId,
            selectedIndex: choiceIdx,
            confidence: curAtt.confidence ?? null,
            hintsUsedCount: secureMode ? 0 : ((curAtt.hintsUsedCount ?? revealedHintStep) as 0 | 1 | 2 | 3),
            hintEvents: secureMode ? undefined : curAtt.hintEvents,
            timeSpentSec: curAtt.timeSpentSec,
            elapsedSec: updated.elapsedSec,
            currentIndex: updated.currentIndex,
            guidedRetryEligible: canTriggerGuidedRetry,
          })
        )
          .then((result) => {
            if (seq !== saveSeqRef.current) return;
            const ok = typeof result === 'object' && result !== null ? result.ok : result !== false;
            const promptedRetry =
              typeof result === 'object' && result !== null && Boolean(result.guidedRetryPrompt);
            if (!ok) {
              setSaveIndicator('error', 'บันทึกคำตอบไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
            } else if (promptedRetry) {
              setRevealedHintStep((prev) => (prev < 1 ? 1 : prev));
              playWrongBuzz();
              setSaveIndicator('saved', 'เปิดคำใบ้ขั้นที่ 1 ให้แล้ว — ลองตอบใหม่อีก 1 รอบนะ!', 3000);
            } else {
              setSaveIndicator('saved', 'บันทึกบนเซิร์ฟเวอร์แล้ว', 2000);
            }
          })
          .catch(() => {
            if (seq !== saveSeqRef.current) return;
            setSaveIndicator('error', 'บันทึกคำตอบไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
          });
      }

      if (isSpeedMode && latest.currentIndex < latest.questionIds.length - 1) {
        window.setTimeout(() => {
          handleGoTo(Math.min(latest.questionIds.length - 1, latest.currentIndex + 1));
        }, 280);
      }
    },
    [
      currentQId,
      currentQuestion,
      isSpeedMode,
      secureMode,
      isGuidedFunMode,
      revealedHintStep,
      onSaveAnswer,
      triggerAutoSave,
      setSaveIndicator,
      handleGoTo,
      resetIdleTimer,
      recordIntegrityEvent,
      antiGuessingPolicy,
      isQuestionLockedAfterReveal,
      isReasoningAnswerLocked,
    ]
  );

  const handleSubmitTextAnswer = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    if (isQuestionLockedAfterReveal(latest, currentQId)) return;
    if (isReasoningAnswerLocked(latest, currentQId)) return;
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
          structuredAnswer: null,
          assistanceTracked: true,
          hintsUsedCount: secureMode ? 0 : (curAtt.hintsUsedCount ?? revealedHintStep),
          isUnknown: false,
          notYetLearned: false,
          skipped: false,
          isCorrect: null,
          answeredAt: new Date().toISOString(),
        },
      },
    };
    triggerAutoSave(
      updated,
      latest.serverManaged ? 'กำลังบันทึกคำตอบ...' : 'บันทึกคำตอบในเครื่องแล้ว'
    );
    if (latest.serverManaged && onSaveAnswer) {
      const canTriggerGuidedRetry = Boolean(
        isGuidedFunMode && !curAtt.firstAttempt && !curAtt.guidedRetryPending
      );
      const seq = ++saveSeqRef.current;
      void Promise.resolve(
        onSaveAnswer({
          session: updated,
          questionId: currentQId,
          selectedIndex: null,
          textAnswer: cleaned,
          structuredAnswer: null,
          confidence: curAtt.confidence ?? null,
          hintsUsedCount: secureMode ? 0 : ((curAtt.hintsUsedCount ?? revealedHintStep) as 0 | 1 | 2 | 3),
          hintEvents: secureMode ? undefined : curAtt.hintEvents,
          timeSpentSec: curAtt.timeSpentSec,
          elapsedSec: updated.elapsedSec,
          currentIndex: updated.currentIndex,
          guidedRetryEligible: canTriggerGuidedRetry,
        })
      )
        .then((result) => {
          if (seq !== saveSeqRef.current) return;
          const ok = typeof result === 'object' && result !== null ? result.ok : result !== false;
          const promptedRetry =
            typeof result === 'object' && result !== null && Boolean(result.guidedRetryPrompt);
          if (!ok) {
            setSaveIndicator('error', 'บันทึกคำตอบไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
          } else if (promptedRetry) {
            setRevealedHintStep((prev) => (prev < 1 ? 1 : prev));
            playWrongBuzz();
            setSaveIndicator('saved', 'เปิดคำใบ้ขั้นที่ 1 ให้แล้ว — ลองแก้ไขคำตอบอีก 1 รอบนะ!', 3000);
          } else {
            setSaveIndicator('saved', 'บันทึกบนเซิร์ฟเวอร์แล้ว', 2000);
          }
        })
        .catch(() => {
          if (seq !== saveSeqRef.current) return;
          setSaveIndicator('error', 'บันทึกคำตอบไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
        });
    }
  }, [
    currentQId,
    textDraft,
    secureMode,
    isGuidedFunMode,
    revealedHintStep,
    onSaveAnswer,
    triggerAutoSave,
    setSaveIndicator,
    resetIdleTimer,
    isQuestionLockedAfterReveal,
    isReasoningAnswerLocked,
  ]);

  const handleSubmitStructuredAnswer = useCallback(
    (structuredPayload: Record<string, unknown>) => {
      if (idleLockedTriggeredRef.current) return;
      const latest = sessionRef.current;
      if (latest.isPaused || latest.status !== 'in_progress' || !currentQId || !currentQuestion) return;
      const curAtt = latest.attempts[currentQId];
      if (!curAtt || !hasStructuredAnswerValue(structuredPayload)) return;
      if (isQuestionLockedAfterReveal(latest, currentQId)) return;
      if (isReasoningAnswerLocked(latest, currentQId)) return;
      resetIdleTimer();

      const nowIso = new Date().toISOString();
      const hintsUsed = secureMode ? 0 : ((curAtt.hintsUsedCount ?? revealedHintStep) as 0 | 1 | 2 | 3);

      // Offline practice pool evaluates deterministically via ruleAnswerGrader; protected server sessions NEVER trust client grading
      const isOfflinePractice =
        !latest.serverManaged &&
        currentQuestion.pool === 'OFFLINE_PRACTICE' &&
        Boolean(currentQuestion.answerCheckRule);
      const localEval = isOfflinePractice && currentQuestion.answerCheckRule
        ? gradeRuleBasedAnswer(currentQuestion.answerCheckRule, { structuredAnswer: structuredPayload })
        : null;
      const localCorrect = localEval ? localEval.isCorrect : null;
      const nextRevealed =
        isOfflinePractice && localEval
          ? {
              ...(latest.revealedAnswers ?? {}),
              [currentQId]: {
                questionId: currentQId,
                isCorrect: localEval.isCorrect,
                correctIndex: currentQuestion.correctIndex ?? 0,
                acceptedAnswers: currentQuestion.acceptedAnswers,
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
            selectedIndex: null,
            textAnswer: null,
            structuredAnswer: structuredPayload,
            assistanceTracked: true,
            hintsUsedCount: hintsUsed,
            isUnknown: false,
            notYetLearned: false,
            skipped: false,
            isCorrect: localCorrect,
            answeredAt: nowIso,
            ...(isOfflinePractice && !curAtt.firstAttempt
              ? {
                  firstAttempt: {
                    selectedIndex: null,
                    textAnswer: null,
                    structuredAnswer: structuredPayload,
                    isCorrect: localCorrect,
                    confidence: curAtt.confidence ?? null,
                    hintsUsedCount: hintsUsed,
                    recordedAt: nowIso,
                  },
                }
              : {}),
          },
        },
      };

      triggerAutoSave(
        updated,
        latest.serverManaged ? 'กำลังบันทึกคำตอบ...' : 'บันทึกคำตอบในเครื่องแล้ว'
      );

      if (latest.serverManaged && onSaveAnswer) {
        const canTriggerGuidedRetry = Boolean(
          isGuidedFunMode && !curAtt.firstAttempt && !curAtt.guidedRetryPending
        );
        const seq = ++saveSeqRef.current;
        void Promise.resolve(
          onSaveAnswer({
            session: updated,
            questionId: currentQId,
            selectedIndex: null,
            textAnswer: null,
            structuredAnswer: structuredPayload,
            confidence: curAtt.confidence ?? null,
            hintsUsedCount: hintsUsed,
            hintEvents: secureMode ? undefined : curAtt.hintEvents,
            timeSpentSec: curAtt.timeSpentSec,
            elapsedSec: updated.elapsedSec,
            currentIndex: updated.currentIndex,
            guidedRetryEligible: canTriggerGuidedRetry,
          })
        )
          .then((result) => {
            if (seq !== saveSeqRef.current) return;
            const ok = typeof result === 'object' && result !== null ? result.ok : result !== false;
            const promptedRetry =
              typeof result === 'object' && result !== null && Boolean(result.guidedRetryPrompt);
            if (!ok) {
              setSaveIndicator('error', 'บันทึกคำตอบไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
            } else if (promptedRetry) {
              setRevealedHintStep((prev) => (prev < 1 ? 1 : prev));
              playWrongBuzz();
              setSaveIndicator('saved', 'เปิดคำใบ้ขั้นที่ 1 ให้แล้ว — ลองแก้ไขคำตอบอีก 1 รอบนะ!', 3000);
            } else {
              setSaveIndicator('saved', 'บันทึกบนเซิร์ฟเวอร์แล้ว', 2000);
            }
          })
          .catch(() => {
            if (seq !== saveSeqRef.current) return;
            setSaveIndicator('error', 'บันทึกคำตอบไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
          });
      }
    },
    [
      currentQId,
      currentQuestion,
      secureMode,
      isGuidedFunMode,
      revealedHintStep,
      onSaveAnswer,
      triggerAutoSave,
      setSaveIndicator,
      resetIdleTimer,
      isQuestionLockedAfterReveal,
      isReasoningAnswerLocked,
    ]
  );

  const handleMarkUnknownAction = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    if (isQuestionLockedAfterReveal(latest, currentQId)) return;
    if (isReasoningAnswerLocked(latest, currentQId)) return;
    resetIdleTimer();

    const updated: ExamSession = {
      ...latest,
      attempts: {
        ...latest.attempts,
        [currentQId]: {
          ...curAtt,
          selectedIndex: null,
          textAnswer: null,
          structuredAnswer: null,
          isUnknown: true,
          notYetLearned: false,
          skipped: false,
          isCorrect: null,
          answeredAt: new Date().toISOString(),
        },
      },
    };
    triggerAutoSave(
      updated,
      latest.serverManaged ? 'กำลังบันทึกสถานะ "ไม่ทราบคำตอบ"...' : 'ทำเครื่องหมาย "ไม่ทราบคำตอบ" แล้ว'
    );
    // Secure exam modes only record the unknown mark; opening a lesson
    // mid-exam would be outside help. Lessons unlock after submission.
    if (currentQuestion && !secureMode) {
      setMiniLessonModal({
        lessons: [buildMiniLessonFromQuestion(currentQuestion, !secureMode)],
        reason: 'unknown',
        secureConceptOnly: secureMode,
      });
    }
    if (latest.serverManaged && onMarkUnknown) {
      const seq = ++saveSeqRef.current;
      void Promise.resolve(
        onMarkUnknown({
          session: updated,
          questionId: currentQId,
          timeSpentSec: curAtt.timeSpentSec,
          elapsedSec: updated.elapsedSec,
          notYetLearned: false,
        })
      )
        .then((ok) => {
          if (seq !== saveSeqRef.current) return;
          if (ok === false) {
            setSaveIndicator('error', 'บันทึกสถานะไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
          } else {
            setSaveIndicator('saved', 'บันทึก "ไม่ทราบคำตอบ" บนเซิร์ฟเวอร์แล้ว', 2000);
          }
        })
        .catch(() => {
          if (seq !== saveSeqRef.current) return;
          setSaveIndicator('error', 'บันทึกสถานะไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
        });
    }
  }, [currentQId, currentQuestion, secureMode, isQuestionLockedAfterReveal, isReasoningAnswerLocked, onMarkUnknown, triggerAutoSave, setSaveIndicator, resetIdleTimer]);

  const handleMarkNotYetLearnedAction = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    if (isQuestionLockedAfterReveal(latest, currentQId)) return;
    if (isReasoningAnswerLocked(latest, currentQId)) return;
    resetIdleTimer();

    const updated: ExamSession = {
      ...latest,
      attempts: {
        ...latest.attempts,
        [currentQId]: {
          ...curAtt,
          selectedIndex: null,
          textAnswer: null,
          structuredAnswer: null,
          isUnknown: true,
          notYetLearned: true,
          skipped: false,
          isCorrect: null,
          answeredAt: new Date().toISOString(),
        },
      },
    };
    triggerAutoSave(
      updated,
      latest.serverManaged
        ? 'กำลังบันทึก "ยังไม่เคยเรียนเรื่องนี้"...'
        : 'บันทึก "ยังไม่เคยเรียนเรื่องนี้" แล้ว (เก็บเข้าคิวทบทวน)'
    );
    if (currentQuestion && !secureMode) {
      setMiniLessonModal({
        lessons: [buildMiniLessonFromQuestion(currentQuestion, !secureMode)],
        reason: 'not_learned_yet',
        secureConceptOnly: secureMode,
      });
    }
    if (latest.serverManaged && onMarkUnknown) {
      const seq = ++saveSeqRef.current;
      void Promise.resolve(
        onMarkUnknown({
          session: updated,
          questionId: currentQId,
          timeSpentSec: curAtt.timeSpentSec,
          elapsedSec: updated.elapsedSec,
          notYetLearned: true,
        })
      )
        .then((ok) => {
          if (seq !== saveSeqRef.current) return;
          if (ok === false) {
            setSaveIndicator('error', 'บันทึกสถานะไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
          } else {
            setSaveIndicator('saved', 'บันทึก "ยังไม่เคยเรียนเรื่องนี้" แล้ว (เก็บสถิติเพื่อจัดชุดทบทวน)', 2200);
          }
        })
        .catch(() => {
          if (seq !== saveSeqRef.current) return;
          setSaveIndicator('error', 'บันทึกสถานะไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
        });
    }
  }, [currentQId, currentQuestion, secureMode, isQuestionLockedAfterReveal, isReasoningAnswerLocked, onMarkUnknown, triggerAutoSave, setSaveIndicator, resetIdleTimer]);

  const handleSkipAction = useCallback(() => {
    if (idleLockedTriggeredRef.current) return;
    const latest = sessionRef.current;
    if (latest.isPaused || latest.status !== 'in_progress' || !currentQId) return;
    const curAtt = latest.attempts[currentQId];
    if (!curAtt) return;
    if (isQuestionLockedAfterReveal(latest, currentQId)) return;
    if (isReasoningAnswerLocked(latest, currentQId)) return;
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
          structuredAnswer: null,
          isUnknown: false,
          notYetLearned: false,
          skipped: true,
          isCorrect: null,
          answeredAt: null,
        },
      },
    };
    triggerAutoSave(updated, latest.serverManaged ? 'กำลังบันทึกการข้ามข้อ...' : 'ข้ามข้อนี้แล้ว');
    if (latest.serverManaged && onSkipQuestion) {
      const seq = ++saveSeqRef.current;
      void Promise.resolve(
        onSkipQuestion({
          session: updated,
          questionId: currentQId,
          timeSpentSec: curAtt.timeSpentSec,
          elapsedSec: updated.elapsedSec,
        })
      )
        .then((ok) => {
          if (seq !== saveSeqRef.current) return;
          if (ok === false) {
            setSaveIndicator('error', 'บันทึกการข้ามข้อไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
          } else {
            setSaveIndicator('saved', 'บันทึกการข้ามข้อแล้ว', 1800);
          }
        })
        .catch(() => {
          if (seq !== saveSeqRef.current) return;
          setSaveIndicator('error', 'บันทึกการข้ามข้อไม่สำเร็จ (จะส่งซ้ำเมื่อกดส่งข้อสอบ)');
        });
    }
  }, [currentQId, onSkipQuestion, triggerAutoSave, setSaveIndicator, resetIdleTimer, isQuestionLockedAfterReveal, isReasoningAnswerLocked]);

  // Phase 4: Keyboard shortcuts (A/B/C/D or 1/2/3/4, U=unknown, S=skip, ArrowLeft/ArrowRight)
  useEffect(() => {
    if (session.status !== 'in_progress' || session.isPaused || confirmSubmit || Boolean(miniLessonModal)) return;
    const onKeyDown = (e: KeyboardEvent) => {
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
      const qNum = sessionRef.current.currentIndex + 1;

      // Detect suspicious DevTools / Screenshot / View-Source / Print shortcuts across ALL modes
      const isDevToolsShortcut =
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (lower === 'i' || lower === 'j' || lower === 'c'));
      const isScreenshotShortcut =
        e.key === 'PrintScreen' ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === '3' || e.key === '4' || e.key === '5' || lower === 's'));
      const isInspectOrPrint =
        (e.ctrlKey || e.metaKey) && !e.shiftKey && (lower === 'u' || lower === 'p');

      if (isDevToolsShortcut || isScreenshotShortcut || isInspectOrPrint) {
        if (secureMode) {
          e.preventDefault();
        }
        const now = Date.now();
        if (now - lastShortcutMsRef.current > 2000) {
          lastShortcutMsRef.current = now;
          const label = isDevToolsShortcut
            ? 'พยายามเปิดเครื่องมือพัฒนาเว็บ (DevTools / Inspect)'
            : isScreenshotShortcut
              ? 'พยายามจับภาพหน้าจอ (PrintScreen / Screenshot)'
              : 'พยายามดูซอร์สโค้ดหรือสั่งพิมพ์ข้อสอบ (Ctrl+U / Ctrl+P)';
          recordIntegrityEvent(
            'shortcut_attempt',
            secureMode ? `บันทึกหลักฐานที่ข้อ ${qNum}: ${label}` : null,
            { detail: `${label} ขณะอยู่ข้อ ${qNum}` }
          );
        }
        if (secureMode) return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (lower === 'c' || lower === 'x')) {
        if (secureMode) {
          e.preventDefault();
        }
        const nextCopy = (sessionRef.current.integrity?.copyAttemptCount ?? 0) + 1;
        recordIntegrityEvent(
          'copy_attempt',
          secureMode
            ? `ไม่อนุญาตให้คัดลอกโจทย์ในโหมดสอบจริง (บันทึกหลักฐานครั้งที่ ${nextCopy})`
            : null,
          { detail: `กดปุ่มคัดลอกโจทย์ (${e.metaKey ? 'Cmd' : 'Ctrl'}+${lower.toUpperCase()}) ขณะอยู่ข้อ ${qNum}` }
        );
        if (secureMode) return;
      }

      const activeQ = questionMap.get(sessionRef.current.questionIds[sessionRef.current.currentIndex]);
      const allowMcqHotkeys = !activeQ || !activeQ.questionType || activeQ.questionType === 'mcq';
      const key = e.key.toLowerCase();
      if (allowMcqHotkeys && (key === 'a' || key === '1')) {
        e.preventDefault();
        handleSelectChoice(0);
      } else if (allowMcqHotkeys && (key === 'b' || key === '2')) {
        e.preventDefault();
        handleSelectChoice(1);
      } else if (allowMcqHotkeys && (key === 'c' || key === '3')) {
        e.preventDefault();
        handleSelectChoice(2);
      } else if (allowMcqHotkeys && (key === 'd' || key === '4')) {
        e.preventDefault();
        handleSelectChoice(3);
      } else if (key === 'u') {
        e.preventDefault();
        handleMarkUnknownAction();
      } else if (key === 'l') {
        e.preventDefault();
        handleMarkNotYetLearnedAction();
      } else if (key === 's') {
        e.preventDefault();
        handleSkipAction();
      } else if (key === 'f') {
        e.preventDefault();
        if (!idleLockedTriggeredRef.current) {
          resetIdleTimer();
          const cur = sessionRef.current;
          const qId = cur.questionIds[cur.currentIndex];
          if (qId) {
            const prevAtt = cur.attempts[qId] ?? {
              questionId: qId,
              selectedIndex: null,
              isCorrect: false,
              timeSpentSec: 0,
              flagged: false,
              answeredAt: null,
            };
            const nextFlagged = !prevAtt.flagged;
            const updated: ExamSession = {
              ...cur,
              attempts: {
                ...cur.attempts,
                [qId]: { ...prevAtt, flagged: nextFlagged },
              },
            };
            triggerAutoSave(updated);
            if (updated.serverManaged && onSyncProgress) {
              onSyncProgress(updated, { questionId: qId, flagged: nextFlagged });
            }
          }
        }
      } else if (key === 'm') {
        e.preventDefault();
        setScratchpadOpen((prev) => !prev);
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
    miniLessonModal,
    secureMode,
    questionMap,
    recordIntegrityEvent,
    resetIdleTimer,
    triggerAutoSave,
    onSyncProgress,
    handleSelectChoice,
    handleMarkUnknownAction,
    handleMarkNotYetLearnedAction,
    handleSkipAction,
    handleGoTo,
  ]);

  if (session.status === 'completed') {
    if (session.offlinePinLocked) {
      const answeredTotal = session.questionIds.filter((id) => {
        const a = session.attempts[id];
        return Boolean(
          a &&
            (a.selectedIndex !== null ||
              Boolean(a.textAnswer?.trim()) ||
              hasStructuredAnswerValue(a.structuredAnswer))
        );
      }).length;

      const handlePinUnlockSubmit = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!onUnlockOfflinePin || offlineUnlocking) return;
        const now = Date.now();
        if (now < offlineCooldownUntil) {
          const waitSec = Math.ceil((offlineCooldownUntil - now) / 1000);
          setOfflinePinError(`กรอกรหัสผิดหลายครั้ง กรุณารอ ${waitSec} วินาทีแล้วลองใหม่อีกครั้ง`);
          return;
        }
        setOfflinePinError(null);
        setOfflineUnlocking(true);
        try {
          const res = await onUnlockOfflinePin(session, offlinePinInput);
          if (res.ok) {
            setOfflinePinInput('');
            setOfflineWrongStreak(0);
          } else {
            const nextStreak = offlineWrongStreak + 1;
            setOfflineWrongStreak(nextStreak);
            if (nextStreak >= 3) {
              setOfflineCooldownUntil(Date.now() + Math.min(15000, nextStreak * 2000));
            }
            setOfflinePinError(res.error);
          }
        } catch (err) {
          setOfflinePinError(
            err instanceof Error ? err.message : 'ไม่สามารถปลดล็อกคลังเฉลยได้'
          );
        } finally {
          setOfflineUnlocking(false);
        }
      };

      return (
        <div className="mx-auto max-w-xl space-y-5">
          <div className="rounded-2xl border-2 border-[#0F4C81]/30 bg-white p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#0F4C81]">
                <Lock className="h-6 w-6" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#0F4C81]">
                  Encrypted Offline Pack &amp; Go · AES-256
                </div>
                <h2 className="mt-0.5 text-xl font-bold text-slate-900">
                  ส่งข้อสอบออฟไลน์เรียบร้อยแล้ว — รอผู้ปกครอง/ครูปลดล็อกตรวจคะแนน
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  เฉลยชุดนี้ถูกเข้ารหัสไว้เพื่อป้องกันการแอบดูระหว่างสอบ กรุณาให้ผู้ปกครองหรือครูกรอกรหัสออฟไลน์ของแอดมิน (รหัสเดียวกันกับหน้าเข้าสู่ระบบ) เพื่อถอดรหัสตรวจคะแนนและดูเฉลยละเอียดได้ทันทีแม้ไม่มีอินเทอร์เน็ต
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono tabular-nums">
              <div>
                <div className="font-sans text-[11px] text-slate-500">จำนวนข้อที่ตอบ</div>
                <div className="mt-0.5 text-base font-bold text-slate-900">
                  {answeredTotal} / {session.totalQuestions} ข้อ
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">เวลาที่ใช้</div>
                <div className="mt-0.5 text-base font-bold text-[#0F4C81]">
                  {formatSeconds(session.elapsedSec)}
                </div>
              </div>
            </div>

            {session.offlinePinHint && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <b>คำช่วยจำรหัสจากผู้ดูแลระบบ:</b> {session.offlinePinHint}
              </div>
            )}

            <form onSubmit={(e) => void handlePinUnlockSubmit(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-800">
                  รหัสออฟไลน์ของแอดมิน (รหัสเดียวกัน)
                </label>
                <input
                  type="password"
                  value={offlinePinInput}
                  onChange={(e) => setOfflinePinInput(e.target.value)}
                  autoComplete="off"
                  placeholder="กรอกรหัสปลดล็อกเพื่อตรวจคะแนนทันที..."
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
              </div>

              {offlinePinError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                  {offlinePinError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={offlineUnlocking || !offlinePinInput.trim()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {offlineUnlocking
                    ? 'กำลังตรวจสอบรหัสและตรวจคะแนน...'
                    : 'ปลดล็อกตรวจคะแนนและดูเฉลยทันที (ออฟไลน์)'}
                </button>
                <button
                  type="button"
                  onClick={onExitToHub}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  กลับศูนย์สอบ
                </button>
              </div>
            </form>
          </div>
        </div>
      );
    }

    const targetThreshold = session.targetPassPct ?? 70;
    const passThreshold = session.accuracy >= targetThreshold;
    const targetGapPct = Math.max(0, Math.round((targetThreshold - session.accuracy) * 10) / 10);
    const adaptivePeakDifficulty = session.adaptiveState?.history?.length
      ? session.adaptiveState.history.reduce((best, entry) => {
          const bestIdx = DIFFICULTY_ORDER.indexOf(best);
          const curIdx = DIFFICULTY_ORDER.indexOf(entry.difficulty);
          return curIdx > bestIdx ? entry.difficulty : best;
        }, session.adaptiveState.startingDifficulty)
      : session.adaptiveState?.currentDifficulty;
    const notYetLearnedIds = session.questionIds.filter((id) =>
      Boolean(session.attempts[id]?.notYetLearned)
    );
    const needStudyIds = session.questionIds.filter((id) =>
      Boolean(session.attempts[id]?.notYetLearned || session.attempts[id]?.isUnknown)
    );
    const needStudyTopicMap = new Map<
      string,
      { subject: SubjectKey; subjectName: string; topic: string; subtopic?: string; hint?: string; count: number }
    >();
    for (const qId of needStudyIds) {
      const qObj = questionMap.get(qId);
      const subject: SubjectKey = qObj?.subject ?? 'math';
      const subjectName = qObj ? SUBJECT_MAP[qObj.subject].nameTh : 'ทั่วไป';
      const topic = qObj?.topic || 'หัวข้อทั่วไป';
      const key = `${subject}::${topic}`;
      const prev = needStudyTopicMap.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        needStudyTopicMap.set(key, {
          subject,
          subjectName,
          topic,
          subtopic: qObj?.subtopic,
          hint: qObj?.hint,
          count: 1,
        });
      }
    }
    const notYetLearnedTopics = Array.from(needStudyTopicMap.values()).sort(
      (a, b) => b.count - a.count
    );
    // สรุปภาษาเด็ก: วิชาที่ตอบผิดมากสุดในชุดนี้คือเรื่องที่ควรฝึกต่อก่อน
    const wrongBySubject = new Map<string, number>();
    for (const qId of session.questionIds) {
      const att = session.attempts[qId];
      const qObj = questionMap.get(qId);
      if (att && att.isCorrect === false && qObj) {
        const name = SUBJECT_MAP[qObj.subject].nameTh;
        wrongBySubject.set(name, (wrongBySubject.get(name) ?? 0) + 1);
      }
    }
    const weakestSubject = Array.from(wrongBySubject.entries()).sort((a, b) => b[1] - a[1])[0];
    const kidSummaryTh =
      session.accuracy >= 90
        ? 'เก่งมาก ชุดนี้ทำได้ยอดเยี่ยม รักษาจังหวะนี้ไว้แล้วลองชุดที่ยากขึ้นได้เลย'
        : weakestSubject
          ? `ทำได้ดีแล้ว เรื่องที่ควรฝึกต่อก่อนคือวิชา${weakestSubject[0]} (พลาด ${weakestSubject[1]} ข้อในชุดนี้) ลองทบทวนข้อที่ผิดในสมุดข้อผิดก่อน แล้วทำชุดสั้น ๆ วิชานี้อีกครั้งจะเห็นพัฒนาการชัดเลย`
          : 'ทำครบชุดแล้ว ลองดูเฉลยข้อที่ยังไม่แน่ใจ แล้วฝึกชุดต่อไปได้เลย';
    const grayCount = session.questionIds.filter((id) => {
      const a = session.attempts[id];
      return (
        !a ||
        a.isUnknown ||
        a.skipped ||
        (a.selectedIndex === null && !a.textAnswer && !hasStructuredAnswerValue(a.structuredAnswer))
      );
    }).length;
    const wrongCount = Math.max(0, session.totalQuestions - session.score - grayCount);

    // Reasoning-choice summary (practice / Daily only). Correctness is
    // derived here, after submission — never stored or shown mid-Daily.
    const reasoningSummaryItems =
      session.mode === 'practice' || session.mode === 'daily_pretest'
        ? session.questionIds.flatMap((qId) => {
            const record = session.reasoningChoices?.[qId];
            const qObj = questionMap.get(qId);
            const att = session.attempts[qId];
            if (!record || !qObj || !att) return [];
            const reasoningCorrect = resolveReasoningCorrect(
              qObj,
              `${session.id}:${qId}`,
              record
            );
            if (reasoningCorrect === null) return [];
            return [
              {
                answerCorrect: att.firstAttempt?.isCorrect ?? (att.isCorrect === true),
                reasoningCorrect,
              },
            ];
          })
        : [];
    const reasoningSummary =
      reasoningSummaryItems.length > 0
        ? summarizeReasoningOutcomes(reasoningSummaryItems)
        : null;

    return (
      <div className="space-y-4 pb-28 sm:space-y-6 sm:pb-24">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>สรุปผลการสอบ · {session.title}</span>
                {session.serverManaged && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    ตรวจคะแนนโดยเซิร์ฟเวอร์
                  </span>
                )}
              </div>
              <h2 className="mt-1 break-words text-2xl font-bold text-slate-900">
                ได้คะแนน{' '}
                <span className="font-mono tabular-nums text-[#0F4C81]">
                  {session.score} / {session.totalQuestions}
                </span>{' '}
                ({session.accuracy}%)
              </h2>
              <p className="mt-2 break-words rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-950">
                {kidSummaryTh}
              </p>
              <p className="mt-1 break-words text-sm text-slate-600">
                {passThreshold
                  ? `ผ่านเกณฑ์เป้าหมาย ${targetThreshold}% — ผลการทำข้อสอบถูกบันทึกลงประวัติและระบบวิเคราะห์จุดอ่อนแล้ว`
                  : `ยังไม่ถึงเกณฑ์เป้าหมาย ${targetThreshold}% (ขาดอีก ${targetGapPct}%) — ข้อที่ตอบผิดถูกเพิ่มเข้าสมุดข้อผิดอัตโนมัติเพื่อทบทวน`}
              </p>
            </div>
            <button
              type="button"
              onClick={onExitToHub}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] whitespace-nowrap sm:w-auto"
            >
              <ArrowLeft className="h-4 w-4" />
              กลับไปศูนย์สอบ
            </button>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5 sm:gap-4">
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
              <div className="text-xs text-slate-500">เวลาทำจริง / เวลาพัก</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                {formatMinutesSecondsTh(session.elapsedSec)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({session.avgTimePerQuestionSec}วิ/ข้อ)
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-amber-800 tabular-nums">
                พักรวม: {formatMinutesSecondsTh(session.pausedDurationSec ?? 0)}
              </div>
            </div>
          </div>

          {/* Completed Answer-Sheet Time Map */}
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900">
                แผนผังกระดาษคำตอบและเวลาที่ใช้แต่ละข้อ ({session.questionIds.length} ข้อ)
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600 tabular-nums">
                <span>ทำจริง {formatMinutesSecondsTh(session.elapsedSec)}</span>
                <span>·</span>
                <span>พักรวม {formatMinutesSecondsTh(session.pausedDurationSec ?? 0)}</span>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-5 gap-1.5 sm:grid-cols-10">
              {session.questionIds.map((qId, idx) => {
                const att = session.attempts[qId];
                const qObj = questionMap.get(qId);
                const qTarget = session.perQuestionTargetSec ?? qObj?.recommendedSeconds ?? 60;
                const spent = att?.timeSpentSec ?? 0;
                const isSlow = spent > qTarget;
                const isGrayTile =
                  !att ||
                  att.isUnknown ||
                  att.skipped ||
                  (att.selectedIndex === null &&
                    !att.textAnswer &&
                    !hasStructuredAnswerValue(att.structuredAnswer));
                const tileClass = att?.notYetLearned
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : isGrayTile
                    ? 'border-slate-200 bg-white text-slate-500'
                    : att.isCorrect
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-900';
                const ansTag =
                  att?.selectedIndex !== null && att?.selectedIndex !== undefined
                    ? CHOICE_LABELS[att.selectedIndex]
                    : att?.notYetLearned
                      ? 'รอเรียน'
                      : att?.isUnknown
                        ? '?'
                        : att?.skipped
                          ? 'ข้าม'
                          : att?.textAnswer || hasStructuredAnswerValue(att?.structuredAnswer)
                            ? '✓'
                            : '';
                return (
                  <div
                    key={qId}
                    title={`ข้อ ${idx + 1} · ใช้เวลา ${formatMinutesSecondsTh(spent)} (แนะนำ ${formatMinutesSecondsTh(qTarget)})`}
                    className={`flex flex-col items-center justify-center rounded-lg border px-1 py-1.5 font-mono tabular-nums ${tileClass}`}
                  >
                    <div className="flex items-center gap-0.5 text-[11px] font-bold leading-none">
                      <span>{idx + 1}</span>
                      {ansTag && <span className="text-[9px] font-medium opacity-75">{ansTag}</span>}
                    </div>
                    <div
                      className={`mt-1 text-[10px] leading-none ${
                        isSlow ? 'font-semibold text-amber-800' : 'opacity-75'
                      }`}
                    >
                      {formatCompactQuestionTime(spent)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {needStudyIds.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                  <BookOpen className="h-4 w-4 text-amber-700" />
                  หัวข้อที่แจ้งว่า “ไม่รู้ / ยังไม่เคยเรียนเรื่องนี้” ({needStudyIds.length} ข้อ ·{' '}
                  {notYetLearnedTopics.length} บทเรียน)
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setMiniLessonModal({
                      lessons: notYetLearnedTopics.map((t) =>
                        buildTopicMiniLesson({
                          subject: t.subject,
                          topic: t.topic,
                          subtopic: t.subtopic,
                          hint: t.hint,
                        })
                      ),
                      reason: notYetLearnedIds.length > 0 ? 'not_learned_yet' : 'unknown',
                      secureConceptOnly: false,
                    })
                  }
                  className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-left text-xs font-semibold leading-snug text-white hover:bg-amber-800"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  เริ่มเรียนและอธิบายบทเหล่านี้ก่อน ({notYetLearnedTopics.length} บท)
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {notYetLearnedTopics.map((item) => (
                  <button
                    key={`${item.subjectName}-${item.topic}`}
                    type="button"
                    onClick={() =>
                      setMiniLessonModal({
                        lessons: [
                          buildTopicMiniLesson({
                            subject: item.subject,
                            topic: item.topic,
                            subtopic: item.subtopic,
                            hint: item.hint,
                          }),
                        ],
                        reason: 'not_learned_yet',
                        secureConceptOnly: false,
                      })
                    }
                    className="inline-flex min-h-[40px] max-w-full items-center gap-1.5 break-words rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-left text-xs text-amber-950 hover:bg-amber-100/70 transition-colors"
                  >
                    <span className="font-semibold">{item.subjectName}:</span>
                    <span>{item.topic}</span>
                    <span className="font-mono font-bold text-amber-700">({item.count} ข้อ · กดเรียน)</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {(session.targetBlueprintLabel || session.targetPassPct !== undefined) && (
            <div
              className={`mt-5 rounded-xl border p-4 ${
                passThreshold
                  ? 'border-emerald-200 bg-emerald-50/70'
                  : 'border-amber-200 bg-amber-50/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Target className="h-4 w-4 text-[#0F4C81]" />
                  ผลประเมินเทียบเกณฑ์สายโรงเรียนเป้าหมาย:{' '}
                  {session.targetBlueprintLabel || 'ชุดจำลองสอบแข่งขัน'}
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    passThreshold
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {passThreshold
                    ? `ผ่านเกณฑ์ ${targetThreshold}% (+${Math.round((session.accuracy - targetThreshold) * 10) / 10}%)`
                    : `ต่ำกว่าเกณฑ์ ${targetThreshold}% (-${targetGapPct}%)`}
                </span>
              </div>
              {session.weightedScorePct !== undefined && (
                <p className="mt-2 text-xs font-semibold text-slate-800">
                  คะแนนถ่วงน้ำหนักรายวิชาตามประกาศสนามสอบ: {session.weightedScorePct}%
                  {session.subjectWeights
                    ? ` (${Object.entries(session.subjectWeights)
                        .map(([subject, weight]) => `${subject} ${weight}%`)
                        .join(' · ')})`
                    : ''}
                </p>
              )}
            </div>
          )}

          {session.adaptiveState && (
            <div className="mt-5 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
                  <Activity className="h-4 w-4 text-indigo-700" />
                  สรุประดับความยาก Adaptive Mode
                </div>
                <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-900">
                  เริ่มต้น: {DIFFICULTY_LABELS[session.adaptiveState.startingDifficulty]} → จบที่:{' '}
                  {DIFFICULTY_LABELS[session.adaptiveState.currentDifficulty]}
                  {adaptivePeakDifficulty
                    ? ` · สูงสุด: ${DIFFICULTY_LABELS[adaptivePeakDifficulty]}`
                    : ''}
                </span>
              </div>
            </div>
          )}

          {session.integrity && (
            <div className="mt-5">
              <IntegrityEvidencePanel
                integrity={session.integrity}
                defaultExpanded={session.integrity.integrityLevel !== 'CLEAN'}
              />
            </div>
          )}
        </div>

        {(() => {
          const postDiag = diagnoseExamSession(session, questionMap, {});
          if (postDiag.wrongOrMissedCount <= 0) return null;
          const weakSubjects = postDiag.subjectBreakdowns
            .filter((sb) => sb.accuracy < 80)
            .sort((a, b) => a.accuracy - b.accuracy)
            .slice(0, 2);
          return (
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-words text-sm font-bold text-slate-900">
                    วิเคราะห์สาเหตุข้อที่พลาดในชุดนี้ ({postDiag.wrongOrMissedCount} ข้อ) · {postDiag.primaryCauseTh}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">{postDiag.recommendationTh}</p>
                </div>
                {weakSubjects.length > 0 && (
                  <div className="text-xs text-slate-500">
                    วิชาที่ควรเร่งเสริม:{' '}
                    <span className="font-semibold text-[#0F4C81]">
                      {weakSubjects
                        .map((w) => `${w.nameTh} (${w.accuracy}%)`)
                        .join(' · ')}
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                  <div className="text-[11px] text-slate-500">แนวคิด / คำนวณพลาด</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {postDiag.causes.conceptOrCalculation} ข้อ
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                  <div className="text-[11px] text-amber-800">กดเร็วประมาท (≤8 วิ)</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-amber-900 tabular-nums">
                    {postDiag.causes.rapidCareless} ข้อ
                  </div>
                </div>
                <div className="rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2">
                  <div className="text-[11px] text-sky-900">ใช้เวลานานเกินเป้า</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-[#0F4C81] tabular-nums">
                    {postDiag.causes.timePressure} ข้อ
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                  <div className="text-[11px] text-slate-500">ข้าม / ไม่ได้ตอบ</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {postDiag.causes.notLearnedOrSkipped} ข้อ
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {reasoningSummary && (
          <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-violet-950">
                <Lightbulb className="h-4 w-4 text-violet-700" />
                สรุปวิธีคิดก่อนเฉลย (เฉพาะโหมดฝึก/Daily) · เลือกวิธีคิด{' '}
                {reasoningSummary.total} ข้อ
              </h2>
              <span className="text-[11px] text-violet-900/70">
                วิธีคิดถูก {reasoningSummary.methodCorrect}/{reasoningSummary.total} ข้อ
              </span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2.5 text-center">
              <div className="min-w-0 rounded-lg border border-emerald-200 bg-white px-2 py-2.5 sm:px-3">
                <div className="text-[11px] font-semibold text-emerald-700">รู้จริง</div>
                <div className="mt-0.5 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {reasoningSummary.known} ข้อ
                </div>
                <div className="text-[11px] text-slate-500">ตอบถูก + วิธีถูก</div>
              </div>
              <div className="min-w-0 rounded-lg border border-amber-200 bg-white px-2 py-2.5 sm:px-3">
                <div className="text-[11px] font-semibold text-amber-700">เดาถูก</div>
                <div className="mt-0.5 font-mono text-xl font-bold text-amber-700 tabular-nums">
                  {reasoningSummary.guessed} ข้อ
                </div>
                <div className="text-[11px] text-slate-500">ตอบถูก แต่วิธียังไม่ตรง</div>
              </div>
              <div className="min-w-0 rounded-lg border border-red-200 bg-white px-2 py-2.5 sm:px-3">
                <div className="text-[11px] font-semibold text-red-700">ผิด</div>
                <div className="mt-0.5 font-mono text-xl font-bold text-red-700 tabular-nums">
                  {reasoningSummary.wrong} ข้อ
                </div>
                <div className="text-[11px] text-slate-500">คำตอบยังไม่ถูก</div>
              </div>
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-violet-900/70">
              ป้ายนี้ใช้แยก “รู้จริง” ออกจาก “เดาถูก” เพื่อทบทวนให้ตรงจุด
              ไม่ได้บวก XP/เหรียญเพิ่มจากระบบรางวัลเดิมของชุดนี้
            </p>
          </div>
        )}

        <FiveColumnResultTable session={session} questionMap={questionMap} />

        {miniLessonModal && (
          <TopicMiniLessonModal
            lessons={miniLessonModal.lessons}
            reason={miniLessonModal.reason}
            secureMode={false}
            primaryActionLabel="เข้าใจครบแล้ว! ปิดหน้าต่างบทเรียน"
            onPrimaryAction={() => setMiniLessonModal(null)}
            onClose={() => setMiniLessonModal(null)}
            onNavigateToLearningLab={
              onNavigateToLearningLab
                ? (mod, ctx) => {
                    setMiniLessonModal(null);
                    onNavigateToLearningLab(mod, ctx);
                  }
                : undefined
            }
          />
        )}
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
  const level6Info = mapDifficultyToLevel6(currentQuestion.difficulty, currentQuestion.level6);
  const threeStepHints = deriveThreeStepHints(currentQuestion);
  const deadlineRemainingSec =
    secureMode && session.deadlineAt && Number.isFinite(Date.parse(session.deadlineAt))
      ? Math.max(0, Math.ceil((Date.parse(session.deadlineAt) - Date.now()) / 1000))
      : null;
  const elapsedRemainingSec =
    session.timeLimitSec !== null ? Math.max(0, session.timeLimitSec - session.elapsedSec) : null;
  const remainingSec =
    deadlineRemainingSec !== null && elapsedRemainingSec !== null
      ? Math.min(deadlineRemainingSec, elapsedRemainingSec)
      : elapsedRemainingSec;
  const targetPerQ = session.perQuestionTargetSec ?? currentQuestion.recommendedSeconds;
  const speedRatio = Math.min(100, Math.round((currentAttempt.timeSpentSec / targetPerQ) * 100));
  const overTargetTime = currentAttempt.timeSpentSec > targetPerQ;
  const isTextInputQuestion =
    currentQuestion.questionType === 'numeric' ||
    currentQuestion.questionType === 'fraction' ||
    currentQuestion.questionType === 'numeric_unit' ||
    currentQuestion.questionType === 'short_answer';
  const isStructuredQuestion = isStructuredQuestionType(currentQuestion.questionType);

  const handleRevealNextHint = () => {
    if (secureMode || isLocked) return;
    const nextStep = Math.min(3, revealedHintStep + 1) as 1 | 2 | 3;
    if (nextStep === revealedHintStep) return;
    resetIdleTimer();
    setRevealedHintStep(nextStep);
    const nowIso = new Date().toISOString();
    const prevEvents = Array.isArray(currentAttempt.hintEvents) ? currentAttempt.hintEvents : [];
    const nextEvents = [...prevEvents, { step: nextStep, at: nowIso }];
    const nextHintsCount = Math.max(currentAttempt.hintsUsedCount ?? 0, nextStep) as 0 | 1 | 2 | 3;
    const updated: ExamSession = {
      ...session,
      attempts: {
        ...session.attempts,
        [currentQId]: {
          ...currentAttempt,
          assistanceTracked: true,
          hintsUsedCount: nextHintsCount,
          hintEvents: nextEvents,
        },
      },
    };
    triggerAutoSave(updated, `เปิดคำใบ้ขั้นที่ ${nextStep}/3 แล้ว`);
  };

  const handleSelectConfidence = (nextConf: AttemptConfidence) => {
    if (isLocked) return;
    resetIdleTimer();
    const toggled: AttemptConfidence | null = currentAttempt.confidence === nextConf ? null : nextConf;
    const updated: ExamSession = {
      ...session,
      attempts: {
        ...session.attempts,
        [currentQId]: {
          ...currentAttempt,
          confidence: toggled,
          assistanceTracked: true,
        },
      },
    };
    triggerAutoSave(updated);
    const hasAnswer =
      currentAttempt.selectedIndex !== null ||
      Boolean(currentAttempt.textAnswer?.trim()) ||
      hasStructuredAnswerValue(currentAttempt.structuredAnswer);
    if (updated.serverManaged && hasAnswer && onSaveAnswer) {
      void onSaveAnswer({
        session: updated,
        questionId: currentQId,
        selectedIndex: currentAttempt.selectedIndex,
        textAnswer: currentAttempt.textAnswer ?? null,
        structuredAnswer: currentAttempt.structuredAnswer ?? null,
        confidence: toggled,
        hintsUsedCount: secureMode ? 0 : ((currentAttempt.hintsUsedCount ?? 0) as 0 | 1 | 2 | 3),
        hintEvents: secureMode ? undefined : currentAttempt.hintEvents,
        timeSpentSec: currentAttempt.timeSpentSec,
        elapsedSec: updated.elapsedSec,
        currentIndex: updated.currentIndex,
      });
    }
  };

  // Server-authorized revealed answer detail (ONLY populated in non-secure modes AFTER answering)
  const revealedForCurrent = !secureMode ? session.revealedAnswers?.[currentQId] : undefined;
  const isGuidedRetryPending = Boolean(
    isGuidedFunMode && currentAttempt.guidedRetryPending && !revealedForCurrent
  );
  const guidedCue = isGuidedFunMode ? buildGuidedVisualCue(currentQuestion) : null;
  const hasRealAnswerCurrent = Boolean(
    (currentAttempt.selectedIndex !== null ||
      Boolean(currentAttempt.textAnswer?.trim()) ||
      hasStructuredAnswerValue(currentAttempt.structuredAnswer)) &&
      !currentAttempt.isUnknown &&
      !currentAttempt.skipped &&
      !currentAttempt.notYetLearned
  );
  // Reveal exists server-side but stays visually hidden until a method is
  // picked (practice). The answer itself is locked from that moment on.
  const hasRevealedForCurrent = Boolean(
    isPracticeInstant && revealedForCurrent && hasRealAnswerCurrent
  );
  const showInstantFeedback = hasRevealedForCurrent && !reasoningBlocksReveal;
  const isAnswerLockedAfterReveal = Boolean(
    isPracticeInstant &&
      !isGuidedRetryPending &&
      (hasRevealedForCurrent ||
        Boolean(currentAttempt.firstAttempt) ||
        (currentAttempt.revealEvents?.length ?? 0) > 0)
  );

  // Reasoning-choice panel state (practice / daily_pretest only)
  const reasoningAnswerLockedCurrent = isReasoningAnswerLocked(session, currentQId);
  const showReasoningPanel = Boolean(
    reasoningEligibleCurrent &&
      hasRealAnswerCurrent &&
      !isGuidedRetryPending &&
      session.status === 'in_progress' &&
      // Practice: panel until method chosen (then badge in feedback box),
      // or while waiting for the server reveal. Daily: panel stays so the
      // pick is visible/changeable, without ever revealing correctness.
      (!reasoningRecordCurrent ||
        session.mode === 'daily_pretest' ||
        !revealedForCurrent)
  );
  const reasoningCorrectCurrent =
    reasoningRecordCurrent && currentQuestion
      ? resolveReasoningCorrect(
          currentQuestion,
          `${session.id}:${currentQId}`,
          reasoningRecordCurrent
        )
      : null;
  const reasoningOutcomeCurrent =
    reasoningCorrectCurrent !== null && revealedForCurrent
      ? classifyReasoningOutcome(
          currentAttempt.firstAttempt?.isCorrect ?? revealedForCurrent.isCorrect,
          reasoningCorrectCurrent
        )
      : null;

  const handleSelectReasoning = (optionId: string, templateId: string) => {
    if (idleLockedTriggeredRef.current || isLocked || session.isPaused) return;
    // Practice: once the reveal is visible the method pick is final.
    if (session.mode === 'practice' && reasoningRecordCurrent && revealedForCurrent) return;
    resetIdleTimer();
    const updated: ExamSession = {
      ...session,
      reasoningChoices: {
        ...(session.reasoningChoices ?? {}),
        [currentQId]: { optionId, templateId, chosenAt: new Date().toISOString() },
      },
    };
    triggerAutoSave(updated, 'บันทึกวิธีคิดแล้ว');
  };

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
    const willPause = !session.isPaused;
    const updated: ExamSession = { ...session, isPaused: willPause };
    triggerAutoSave(
      updated,
      willPause ? 'หยุดเวลาและบันทึกแล้ว' : 'กลับมาจับเวลาต่อ'
    );
    if (updated.serverManaged && onSyncProgress) {
      onSyncProgress(updated);
    }
    if (willPause) {
      pauseStartedAtMsRef.current = Date.now();
      void logUserActivityEvent({
        category: 'PAUSE',
        eventType: 'EXAM_PAUSED',
        moduleKey: 'exam_runner',
        screenLabel: session.title,
        activityState: 'PAUSED',
        title: `กดหยุดพักการทำข้อสอบ: ${session.title}`,
        detail: `พักที่ข้อ ${session.currentIndex + 1}/${session.totalQuestions} (ทำไปแล้ว ${formatSeconds(session.elapsedSec)})`,
        meta: { sessionId: session.id, currentIndex: session.currentIndex + 1 },
      });
      void captureAndUploadScreenSnapshot({
        moduleKey: 'exam_runner',
        screenLabel: session.title,
        activityState: 'PAUSED',
        triggerReason: 'exam_pause',
        force: true,
      });
    } else {
      const breakSec = pauseStartedAtMsRef.current
        ? Math.max(1, Math.round((Date.now() - pauseStartedAtMsRef.current) / 1000))
        : 0;
      pauseStartedAtMsRef.current = null;
      void logUserActivityEvent({
        category: 'PAUSE',
        eventType: 'EXAM_RESUMED',
        moduleKey: 'exam_runner',
        screenLabel: session.title,
        activityState: 'IN_EXAM',
        title: `กลับมาทำข้อสอบต่อ: ${session.title}`,
        detail: breakSec > 0 ? `พักไปนาน ${formatMinutesSecondsTh(breakSec)}` : 'เริ่มจับเวลาต่อ',
        pausedSec: breakSec,
        meta: { sessionId: session.id, currentIndex: session.currentIndex + 1 },
      });
      void captureAndUploadScreenSnapshot({
        moduleKey: 'exam_runner',
        screenLabel: session.title,
        activityState: 'IN_EXAM',
        triggerReason: 'exam_resume',
      });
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
    void logUserActivityEvent({
      category: 'PAUSE',
      eventType: 'EXAM_SAVE_EXIT',
      moduleKey: 'exam_runner',
      screenLabel: session.title,
      activityState: 'PAUSED',
      title: `บันทึกและพักออกกลางคัน: ${session.title}`,
      detail: `บันทึกไว้ที่ข้อ ${session.currentIndex + 1}/${session.totalQuestions} · เวลาทำ ${formatSeconds(session.elapsedSec)}`,
      meta: { sessionId: session.id, elapsedSec: session.elapsedSec },
    });
    void captureAndUploadScreenSnapshot({
      moduleKey: 'exam_runner',
      screenLabel: session.title,
      activityState: 'PAUSED',
      triggerReason: 'exam_save_exit',
    });
    onExitToHub();
  };

  const unansweredCount = session.totalQuestions - answeredCount;

  // Pre-exam rules & P2-TIME policy gate (standard log_only default vs opt-in supervised_strict)
  if (secureMode && !strictGateCleared && session.status === 'in_progress') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0F4C81]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <div className="text-xs font-semibold text-[#0F4C81]">
              กติกาการทำข้อสอบก่อนเริ่มต้น
            </div>
            <h2 className="mt-0.5 text-xl font-bold text-slate-900">{session.title}</h2>
          </div>
        </div>

        {/* P3-METRICS scoring disclosure before starting */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-700 sm:text-sm">
          <div className="font-semibold text-slate-900">กติกาการคิดคะแนนและเวลาสอบ</div>
          <ul className="mt-2 space-y-1.5">
            <li>· ตอบถูกได้ 1 คะแนน · ตอบผิด / กด “ไม่ทราบคำตอบ” / ข้าม ไม่หักคะแนนติดลบ</li>
            <li>· คะแนนทั้งชุดคิดจากทุกข้อในชุด และแสดงแยกกับความแม่นยำเฉพาะข้อที่ตอบ (รวมจำนวนข้อที่ข้าม)</li>
            <li>· เวลาสอบอ้างอิงตามเซิร์ฟเวอร์ (รีเฟรชหน้าไม่ต่อเวลา) และหลังกดส่งจะไม่สามารถแก้ไขคำตอบได้</li>
          </ul>
        </div>

        {/* P2-TIME explicit policy selector */}
        <div className="mt-4 space-y-2.5">
          <div className="text-xs font-semibold text-slate-700">เลือกรูปแบบการกำกับดูแลระหว่างสอบ</div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setSelectedStrictPolicy('log_only')}
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                selectedStrictPolicy === 'log_only'
                  ? 'border-[#0F4C81] bg-sky-50/70 ring-1 ring-[#0F4C81]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900">
                โหมดมาตรฐาน — บันทึกเหตุการณ์ (แนะนำ)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                บันทึกการสลับหน้าจออย่างโปร่งใสโดยไม่ล็อกข้อสอบอัตโนมัติ เหมาะกับมือถือ/แท็บเล็ตและฝึกสอบด้วยตนเอง
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedStrictPolicy('supervised_strict')}
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                selectedStrictPolicy === 'supervised_strict'
                  ? 'border-amber-600 bg-amber-50/70 ring-1 ring-amber-600'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900">
                โหมดคุมสอบเข้มงวด (Supervised Strict)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                เข้าเต็มจอและล็อกส่งอัตโนมัติหากสลับหน้าจอ/ออกเต็มจอครบ 3 ครั้ง หรือไม่มีกิจกรรมเกิน 5 นาที
              </p>
            </button>
          </div>
        </div>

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
            onClick={() => void handleEnterStrictExam(selectedStrictPolicy)}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63]"
          >
            {selectedStrictPolicy === 'supervised_strict' ? (
              <Maximize2 className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            {selectedStrictPolicy === 'supervised_strict'
              ? `เริ่มโหมดคุมสอบเข้มงวด (${session.totalQuestions} ข้อ)`
              : `ยอมรับกติกาและเริ่มทำข้อสอบ (${session.totalQuestions} ข้อ)`}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-full space-y-3 overflow-x-clip pb-28 sm:space-y-5 sm:pb-24 lg:pb-0">
      {/* Compact Sticky Exam Toolbar */}
      <div className="sticky top-14 z-20 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:px-4 sm:py-3 lg:static lg:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="max-w-[38vw] truncate font-semibold text-slate-900 sm:max-w-none">{session.title}</span>
              {secureMode && (
                <span className="hidden items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F4C81] sm:inline-flex">
                  <ShieldCheck className="h-3 w-3" />
                  โหมดสอบปลอดภัย
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ข้อ {session.currentIndex + 1}/{session.totalQuestions}
              </span>
              <span aria-hidden="true">·</span>
              <span className="hidden font-mono tabular-nums sm:inline">
                ตอบแล้ว {answeredCount}/{session.totalQuestions}
              </span>
              {saveStatus.label && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      saveStatus.tone === 'error'
                        ? 'font-semibold text-red-700'
                        : saveStatus.tone === 'saving'
                          ? 'text-sky-700'
                          : 'text-emerald-700'
                    }
                  >
                    {saveStatus.label}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {/* Phase 6 Clear Timer Group: Actual Elapsed Time vs Recommended Target Time vs Total Remaining Time */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                overTargetTime
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-slate-50 text-slate-800'
              }`}
              title={practiceTimerFrozen ? 'ตอบแล้ว เวลาข้อนี้หยุดแล้วระหว่างอ่านเฉลย' : 'เวลาจริงที่ใช้ในข้อนี้ (Actual Elapsed Time)'}
            >
              {isSpeedMode ? <Zap className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              <span>{questionTimerLabelTh(practiceTimerFrozen)} {formatSeconds(currentAttempt.timeSpentSec)}</span>
              {overTargetTime && (
                <span className="font-sans text-[10px] font-semibold text-amber-800">
                  (เกินเวลาแนะนำ)
                </span>
              )}
            </div>

            <div
              className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-slate-600 tabular-nums sm:inline-flex"
              title="เวลาแนะนำสำหรับข้อนี้ (Recommended Target Time — ไม่ใช่เวลาตัดข้อ)"
            >
              <span>เวลาแนะนำ {formatSeconds(targetPerQ)}</span>
            </div>

            <div
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 font-mono text-xs font-semibold text-[#0F4C81] tabular-nums"
              title={secureMode ? 'เวลาสอบรวมยังเดินตลอดชุดสอบ' : practiceTimerFrozen ? 'เวลารวมหยุดระหว่างอ่านเฉลย ไปข้อถัดไปจึงเดินต่อ' : 'เวลาทำข้อสอบจริงสะสมทั้งหมด (Active Working Time)'}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{setTimerLabelTh(secureMode, practiceTimerFrozen)} {formatMinutesSecondsTh(session.elapsedSec)}</span>
            </div>

            {(!secureMode || (session.pausedDurationSec ?? 0) > 0) && (
              <div
                className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums sm:inline-flex ${
                  session.isPaused
                    ? 'border-amber-400 bg-amber-100 text-amber-950'
                    : (session.pausedDurationSec ?? 0) > 0
                      ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600'
                }`}
                title="เวลาพัก/หยุดเวลาสะสมทั้งหมด (Total Break / Paused Time)"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>
                  {session.isPaused ? 'กำลังพัก ' : 'พักไป '}
                  {formatMinutesSecondsTh(session.pausedDurationSec ?? 0)}
                </span>
              </div>
            )}

            {remainingSec !== null && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                  remainingSec < 120
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
                title="เวลาสอบคงเหลือทั้งหมด (Total Remaining Exam Time)"
              >
                <span>เหลือ {formatSeconds(remainingSec)}</span>
              </div>
            )}

            {/* 5-Minute Inactivity Countdown Badge */}
            <div
              className={`${isLocked || idleRemainingSec <= 60 ? 'inline-flex' : 'hidden sm:inline-flex'} items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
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
                  className={`${strictViolationsCount >= 1 ? 'inline-flex' : 'hidden sm:inline-flex'} items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums ${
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
                    className="hidden min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 disabled:opacity-50 whitespace-nowrap sm:inline-flex"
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
                  className="hidden min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap sm:inline-flex"
                >
                  {session.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {session.isPaused ? 'ทำต่อ' : 'หยุดเวลา'}
                </button>

                <button
                  type="button"
                  disabled={isLocked}
                  onClick={handleSaveAndExit}
                  className="hidden min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap sm:inline-flex"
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
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              {isSubmitting || isLocked ? 'กำลังตรวจ...' : 'ส่งข้อสอบ'}
            </button>
          </div>
        </div>

        {guidedBannerCopy && (
          <div className="mt-3 hidden flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-gradient-to-r sm:flex from-sky-50 via-indigo-50/60 to-emerald-50/50 px-3.5 py-2.5 text-xs text-slate-800">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#0F4C81]" />
              <div>
                <div className="font-bold text-[#0F4C81]">{guidedBannerCopy.titleTh}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  {guidedBannerCopy.subtitleTh}
                </div>
              </div>
            </div>
            <span className="shrink-0 rounded-md border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81]">
              {guidedBannerCopy.badgeTh}
            </span>
          </div>
        )}

        {session.unseenShortfall && (
          <div className="mt-3 hidden rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-950 sm:block">
            <span className="font-semibold">แจ้งสถานะความใหม่ของชุดข้อสอบ: </span>
            {session.unseenShortfall.repeatedCount > 0 ? (
              <span>
                ขอทั้งหมด {session.unseenShortfall.requested} ข้อ · ใช้ข้อสอบใหม่{' '}
                {session.unseenShortfall.unseenAvailable} ข้อ + ข้อทบทวนเดิม{' '}
                {session.unseenShortfall.repeatedCount} ข้อ (ยืนยันโดยผู้เรียนแล้ว — ไม่ปลอมเป็นข้อใหม่)
              </span>
            ) : (
              <span>
                ขอทั้งหมด {session.unseenShortfall.requested} ข้อ · เลือกทำเฉพาะข้อสอบใหม่ที่มีอยู่จริง{' '}
                {session.unseenShortfall.unseenAvailable} ข้อ (ไม่ใช้ข้อซ้ำ)
              </span>
            )}
          </div>
        )}

        {session.mode === 'adaptive' && session.adaptiveState && (
          <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-semibold text-indigo-950">
                <Activity className="h-4 w-4 text-indigo-700" />
                <span>Adaptive Mode · ระดับปัจจุบัน: {DIFFICULTY_LABELS[session.adaptiveState.currentDifficulty]}</span>
                {session.adaptiveState.lastDirection === 'up' && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    <TrendingUp className="h-3 w-3" />
                    เลื่อนระดับความยากขึ้น!
                  </span>
                )}
                {session.adaptiveState.lastDirection === 'down' && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    <TrendingDown className="h-3 w-3" />
                    ปรับระดับลงเพื่อเสริมพื้นฐาน
                  </span>
                )}
              </div>
              <span className="font-mono text-[11px] text-indigo-800 tabular-nums">
                {session.adaptiveState.correctStreak > 0
                  ? `ตอบถูกติดกัน ${session.adaptiveState.correctStreak}/2 (ถูกอีก 1 ข้ออัปเลเวล)`
                  : session.adaptiveState.wrongStreak > 0
                    ? `ตอบผิดติดกัน ${session.adaptiveState.wrongStreak}/2`
                    : 'ตอบถูกติดกัน 2 ข้อเพื่อเลื่อนระดับความยากอัตโนมัติ'}
              </span>
            </div>
            <div className="mt-2 hidden grid-cols-5 gap-1.5 sm:grid">
              {DIFFICULTY_ORDER.map((tier) => {
                const tierIdx = DIFFICULTY_ORDER.indexOf(tier);
                const curIdx = DIFFICULTY_ORDER.indexOf(session.adaptiveState!.currentDifficulty);
                const isCurrentTier = tier === session.adaptiveState!.currentDifficulty;
                const isPassedTier = tierIdx < curIdx;
                return (
                  <div
                    key={tier}
                    className={`rounded px-2 py-1 text-center text-[10px] font-semibold transition-colors ${
                      isCurrentTier
                        ? 'bg-indigo-700 text-white'
                        : isPassedTier
                          ? 'bg-indigo-200/80 text-indigo-900'
                          : 'bg-white/80 text-slate-500 border border-indigo-100'
                    }`}
                  >
                    {DIFFICULTY_LABELS[tier]}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {session.targetBlueprintLabel && (
          <div className="mt-2.5 hidden flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2 text-xs text-[#0F4C81] sm:flex">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Target className="h-3.5 w-3.5" />
              {session.targetBlueprintLabel}
            </span>
            <span className="font-mono font-semibold">
              เกณฑ์ผ่านเป้าหมาย {session.targetPassPct ?? 70}%+
            </span>
          </div>
        )}

        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 sm:mt-3">
          <div
            className={`h-full transition-all duration-300 ${
              isSpeedMode
                ? overTargetTime
                  ? 'bg-red-500'
                  : 'bg-sky-600'
                : session.mode === 'adaptive'
                  ? 'bg-indigo-600'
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
      {integrityEnforced && integrityAlert && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-snug text-red-900 sm:gap-3 sm:px-4 sm:py-3 sm:text-xs">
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
            className="inline-flex min-h-[40px] shrink-0 items-center rounded px-3 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
          >
            รับทราบ
          </button>
        </div>
      )}

      {secureMode && rapidGuessStreak >= 3 && (
        <div className="flex items-start justify-between gap-3 break-words rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <span className="font-bold">ตอบเร็วติดต่อกัน {rapidGuessStreak} ข้อ (ต้องยืนยันความเข้าใจเพิ่มเติม): </span>
              แนะนำอ่านโจทย์และตรวจสอบคำตอบให้ครบถ้วนก่อนเลือก หากไม่มั่นใจสามารถกด "ไม่ทราบคำตอบ" หรือเลือกความมั่นใจ "เดา" ได้โดยไม่หักคะแนนเพิ่ม
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRapidGuessStreak(0)}
            className="inline-flex min-h-[40px] shrink-0 items-center rounded px-3 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
          >
            ปิด
          </button>
        </div>
      )}

      {integrityCancelledReason && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-6 text-center">
          <ShieldAlert className="h-10 w-10 text-red-600" />
          <div className="text-base font-bold text-red-800">ชุดข้อสอบนี้ถูกยกเลิก</div>
          <div className="max-w-md text-sm text-red-900">
            {integrityCancelledReason} — ไม่ให้คะแนน ไม่ปลดล็อก ต้องทำชุดใหม่ข้อไม่ซ้ำชุดเดิม
          </div>
          <button
            type="button"
            onClick={() => {
              if (onIntegrityCancel) onIntegrityCancel(sessionRef.current, integrityCancelledReason);
              else onExitToHub();
            }}
            className="min-h-[44px] rounded-lg bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700"
          >
            เริ่มทำชุดใหม่
          </button>
        </div>
      )}

      {/* 5-Minute Inactivity / 3-Violation Auto-Lock Warning & Lock Banner */}
      {isLocked && !integrityCancelledReason && (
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
            className="min-h-[44px] max-w-full shrink-0 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
          >
            ยังทำข้อสอบอยู่ (รีเซ็ต 5:00)
          </button>
        </div>
      )}

      {/* Main Split Stage: Question Card + Navigator */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {isLocked ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-red-200 bg-white p-5 text-center sm:p-8">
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
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-5 text-center sm:p-8">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <Pause className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-slate-900">
                หยุดเวลาการทำข้อสอบชั่วคราว (กำลังจับเวลาพัก)
              </h3>
              <p className="mt-1 max-w-md text-sm text-slate-600">
                ระบบหยุดเวลาทำข้อสอบและบันทึกคำตอบรายข้อไว้เรียบร้อยแล้ว ขณะนี้กำลังนับเวลาพักสะสมให้อัตโนมัติ
              </p>
              <div className="mt-5 grid w-full max-w-md grid-cols-2 gap-3 text-left">
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-600">เวลาทำข้อสอบไปแล้ว</div>
                  <div className="mt-1 font-mono text-lg font-bold text-[#0F4C81] tabular-nums">
                    {formatMinutesSecondsTh(session.elapsedSec)}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5">
                  <div className="text-[11px] font-medium text-amber-900">เวลาพักรวม (กำลังนับ)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-amber-950 tabular-nums">
                    {formatMinutesSecondsTh(session.pausedDurationSec ?? 0)}
                  </div>
                </div>
              </div>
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
                const qNum = sessionRef.current.currentIndex + 1;
                const nextCopy = (sessionRef.current.integrity?.copyAttemptCount ?? 0) + 1;
                if (secureMode) {
                  e.preventDefault();
                }
                recordIntegrityEvent(
                  'copy_attempt',
                  secureMode
                    ? `ระบบป้องกันการคัดลอกโจทย์ในโหมดสอบจริง (บันทึกหลักฐานครั้งที่ ${nextCopy})`
                    : null,
                  { detail: `พยายามคัดลอกข้อความโจทย์ (Copy) ขณะอยู่ข้อ ${qNum}` }
                );
              }}
              onCut={(e) => {
                if (!secureMode) return;
                e.preventDefault();
              }}
              onContextMenu={(e) => {
                if (!secureMode) return;
                e.preventDefault();
                const qNum = sessionRef.current.currentIndex + 1;
                const nextCopy = (sessionRef.current.integrity?.copyAttemptCount ?? 0) + 1;
                recordIntegrityEvent(
                  'copy_attempt',
                  `ปิดเมนูคลิกขวาขณะทำข้อสอบในโหมดสอบจริง (บันทึกหลักฐานครั้งที่ ${nextCopy})`,
                  { detail: `พยายามคลิกขวาเปิดเมนูคัดลอก/ตรวจสอบหน้าเว็บ ขณะอยู่ข้อ ${qNum}` }
                );
              }}
              className={`rounded-xl border border-slate-200 bg-white p-3.5 sm:p-6 ${
                secureMode ? 'select-none' : ''
              }`}
            >
              {/* Metadata Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex min-w-0 flex-wrap items-center gap-2 break-words text-xs text-slate-500">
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
                  <span>
                    ระดับ {DIFFICULTY_6_LABELS[level6Info.level6]} ({DIFFICULTY_LABELS[currentQuestion.difficulty]})
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ScratchpadToggleButton
                    open={scratchpadOpen}
                    onToggle={() => {
                      resetIdleTimer();
                      setScratchpadOpen((prev) => !prev);
                    }}
                    questionKey={`exam:${session.id}:${currentQId}`}
                    subject={currentQuestion.subject}
                  />
                  {isPracticeInstant && (
                    <button
                      type="button"
                      disabled={revealedHintStep >= 3}
                      onClick={handleRevealNextHint}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-55 whitespace-nowrap"
                    >
                      <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                      {revealedHintStep === 0
                        ? 'คำใบ้ขั้นที่ 1 (แนวคิด)'
                        : revealedHintStep === 1
                          ? 'คำใบ้ขั้นที่ 2 (วิธีเริ่ม)'
                          : revealedHintStep === 2
                            ? 'คำใบ้ขั้นที่ 3 (ขั้นตอนเพิ่ม)'
                            : 'เปิดคำใบ้ครบ 3 ขั้นแล้ว'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleFlag}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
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
                <p className="whitespace-pre-line break-words text-base leading-relaxed font-medium text-slate-900 sm:text-lg">
                  <span className="mr-2 font-mono text-[#0F4C81] tabular-nums">
                    {session.currentIndex + 1}.
                  </span>
                  <MathText text={currentQuestion.question} />
                </p>

                {currentQuestion.subject === 'english' ? (
                  <div className="mt-3">
                    <EnglishAudioBar
                      questionId={currentQuestion.id}
                      promptText={currentQuestion.question}
                      choices={currentQuestion.choices}
                      allowChoiceAudio={isPracticeInstant}
                    />
                  </div>
                ) : (
                  <div className="mt-2.5">
                    <ThaiAudioBar
                      text={currentQuestion.question}
                      label="ฟังเสียงโจทย์"
                    />
                  </div>
                )}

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

                {guidedCue && (
                  <div
                    className={`mt-4 rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                      guidedCue.accentTone === 'emerald'
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                        : guidedCue.accentTone === 'indigo'
                          ? 'border-indigo-200 bg-indigo-50/70 text-indigo-950'
                          : guidedCue.accentTone === 'amber'
                            ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                            : guidedCue.accentTone === 'teal'
                              ? 'border-teal-200 bg-teal-50/70 text-teal-950'
                              : guidedCue.accentTone === 'violet'
                                ? 'border-violet-200 bg-violet-50/70 text-violet-950'
                                : 'border-sky-200 bg-sky-50/70 text-sky-950'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        {guidedCue.badgeTh}
                      </span>
                      <span className="text-[11px] opacity-80">แนวทางคิดเบื้องต้น (ไม่สปอยล์เฉลย)</span>
                    </div>
                    <p className="mt-1.5 text-sm font-medium leading-snug">{guidedCue.cueTh}</p>
                    <p className="mt-1 text-[11px] opacity-85">ทริกช่วยจำ: {guidedCue.tipTh}</p>
                  </div>
                )}

                {isGuidedRetryPending && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                    <div className="flex items-start gap-2.5">
                      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <div className="font-bold text-amber-900">
                          เกือบถูกแล้ว! ได้สิทธิ์ลองแก้ตัวอีก 1 รอบก่อนเฉลย
                        </div>
                        <p className="mt-0.5 leading-relaxed text-amber-900/90">
                          ระบบเปิดคำใบ้ขั้นที่ 1 ให้ด้านล่างแล้ว ลองอ่านคำใบ้แล้วเลือกคำตอบใหม่อีกครั้งนะ
                          (ข้อที่ลองไปแล้วถูกพักไว้ให้สังเกตง่ายขึ้น)
                        </p>
                      </div>
                    </div>
                    {revealedHintStep < 2 && (
                      <button
                        type="button"
                        onClick={handleRevealNextHint}
                        className="inline-flex min-h-[44px] max-w-full shrink-0 items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                      >
                        <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                        ขอคำใบ้ขั้นที่ 2 เพิ่ม
                      </button>
                    )}
                  </div>
                )}

                {isPracticeInstant && revealedHintStep > 0 && (
                  <div className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-950">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-amber-900">
                      <span>คำใบ้แบบ 3 ขั้นตอน (เปิดแล้ว {revealedHintStep}/3 ขั้น)</span>
                      <span className="font-normal text-[11px] text-amber-800">
                        บันทึกการใช้คำใบ้แยกจากข้อที่ทำเองทั้งหมด
                      </span>
                    </div>
                    {threeStepHints.slice(0, revealedHintStep).map((hintText, idx) => (
                      <div key={idx} className="break-words border-t border-amber-200/70 pt-2">
                        <span className="font-semibold">ขั้นที่ {idx + 1}: </span>
                        <MathText text={hintText} />
                      </div>
                    ))}
                  </div>
                )}

                {scratchpadOpen && (
                  <div className="mt-4" onPointerDown={resetIdleTimer} onKeyDown={resetIdleTimer}>
                    <MathScratchpad
                      questionKey={`exam:${session.id}:${currentQId}`}
                      subject={currentQuestion.subject}
                      onClose={() => setScratchpadOpen(false)}
                    />
                  </div>
                )}
              </div>

              {/* Structured (step_fill / matching / ordering / answer_reason) OR Text/Numeric OR 4-Choice MCQ */}
              {isStructuredQuestion ? (
                <StructuredQuestionWidget
                  question={currentQuestion}
                  savedStructuredAnswer={currentAttempt.structuredAnswer}
                  disabled={isLocked || session.isPaused || isSubmitting || isAnswerLockedAfterReveal || reasoningAnswerLockedCurrent}
                  showInstantFeedback={showInstantFeedback}
                  revealedIsCorrect={revealedForCurrent?.isCorrect ?? null}
                  onActivity={resetIdleTimer}
                  onSubmitStructured={handleSubmitStructuredAnswer}
                />
              ) : isTextInputQuestion ? (
                <div className="mt-6 space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    {currentQuestion.questionType === 'fraction'
                      ? 'พิมพ์คำตอบเป็นเศษส่วน จำนวนคละ หรือทศนิยม (เช่น 3/4 หรือ 1 1/2)'
                      : currentQuestion.questionType === 'numeric_unit'
                        ? 'พิมพ์คำตอบเป็นตัวเลขพร้อมหน่วย (เช่น 150 ซม. หรือ 1.5 ม.)'
                        : currentQuestion.questionType === 'numeric'
                          ? 'พิมพ์คำตอบเป็นตัวเลข (รองรับเลขไทย ๐-๙)'
                          : 'พิมพ์คำตอบสั้น'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type={currentQuestion.questionType === 'numeric' ? 'text' : 'text'}
                      inputMode={currentQuestion.questionType === 'numeric' ? 'decimal' : 'text'}
                      disabled={isLocked || session.isPaused || isSubmitting || isAnswerLockedAfterReveal || reasoningAnswerLockedCurrent}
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
                      className="min-h-[48px] min-w-0 flex-1 basis-40 rounded-xl border border-slate-300 bg-white px-4 py-2 text-base text-slate-900 outline-none focus:border-[#0F4C81] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    <button
                      type="button"
                      disabled={isLocked || session.isPaused || isSubmitting || isAnswerLockedAfterReveal || reasoningAnswerLockedCurrent}
                      onClick={handleSubmitTextAnswer}
                      className="min-h-[48px] rounded-xl bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isAnswerLockedAfterReveal ? 'ล็อกคำตอบแล้ว' : 'บันทึกคำตอบ'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  {readingLockLeftSec > 0 && !isAnswerLockedAfterReveal && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                        อ่านโจทย์ให้ครบก่อนเลือกคำตอบ
                      </span>
                      <span className="shrink-0 font-mono font-bold tabular-nums text-sky-800">
                        ปลดล็อกใน {readingLockLeftSec} วิ
                      </span>
                    </div>
                  )}
                  {spamCooldownLeftSec > 0 && (
                    <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <span>
                          {spamNoticeMsg ??
                            'ตรวจพบการกดตอบเร็วหรือเลือกข้อซ้ำติดต่อกัน — ลองอ่านโจทย์อย่างใจเย็นก่อนกดตอบนะครับ'}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono font-bold tabular-nums text-amber-800">
                        {spamCooldownLeftSec} วิ
                      </span>
                    </div>
                  )}
                  {currentQuestion.choices.map((choice, idx) => {
                    const isSelected = currentAttempt.selectedIndex === idx;
                    const isFirstWrongGuidedChoice =
                      isGuidedRetryPending && currentAttempt.guidedFirstWrongIndex === idx;
                    const isCorrectChoice =
                      showInstantFeedback && revealedForCurrent?.correctIndex === idx;
                    const isChoiceTemporarilyLocked =
                      !isAnswerLockedAfterReveal &&
                      (readingLockLeftSec > 0 || spamCooldownLeftSec > 0);

                    let buttonClasses =
                      'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50';
                    if (showInstantFeedback) {
                      if (isCorrectChoice) {
                        buttonClasses = 'border-emerald-400 bg-emerald-50 text-emerald-950 font-medium';
                      } else if (isSelected && !isCorrectChoice) {
                        buttonClasses = 'border-red-400 bg-red-50 text-red-950';
                      } else {
                        buttonClasses = 'border-slate-200 bg-slate-50/60 text-slate-500';
                      }
                    } else if (isFirstWrongGuidedChoice) {
                      buttonClasses = 'border-amber-300 bg-amber-50/70 text-amber-900/75 line-through';
                    } else if (isSelected) {
                      buttonClasses = 'border-[#0F4C81] bg-sky-50/80 text-slate-950 font-medium';
                    } else if (isChoiceTemporarilyLocked) {
                      buttonClasses = 'border-slate-200 bg-slate-50/70 text-slate-500';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={
                          isLocked ||
                          session.isPaused ||
                          isSubmitting ||
                          isAnswerLockedAfterReveal ||
                          reasoningAnswerLockedCurrent ||
                          isChoiceTemporarilyLocked ||
                          isFirstWrongGuidedChoice
                        }
                        onClick={() => handleSelectChoice(idx)}
                        className={`flex min-h-[56px] w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3.5 py-3.5 text-left text-sm transition-colors sm:px-4 sm:text-base disabled:cursor-default ${buttonClasses}`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold ${
                              isFirstWrongGuidedChoice
                                ? 'border-amber-400 bg-amber-200 text-amber-900'
                                : isSelected
                                  ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                                  : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {CHOICE_LABELS[idx]}
                          </span>
                          <span className="min-w-0 break-words leading-snug"><MathText text={choice} /></span>
                        </div>
                        {isFirstWrongGuidedChoice && (
                          <span className="shrink-0 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 no-underline">
                            ลองไปแล้ว
                          </span>
                        )}
                        {showInstantFeedback && isCorrectChoice && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        )}
                        {showInstantFeedback && isSelected && !isCorrectChoice && (
                          <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                        )}
                      </button>
                    );
                  })}
                  {isAnswerLockedAfterReveal && (
                    <div className="flex items-center gap-1.5 pt-1 text-xs font-medium text-slate-500">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>ล็อกคำตอบครั้งแรกแล้ว (เปลี่ยนคำตอบหลังเห็นเฉลยไม่ได้ เพื่อวัดคะแนนจริง)</span>
                    </div>
                  )}
                </div>
              )}

              {/* Reasoning-choice step: practice / Daily Pretest only.
                  Options describe methods only — no final answer, no result
                  numbers — and Daily never reveals correctness here. */}
              {showReasoningPanel && (
                <div className="mt-5 rounded-xl border border-violet-200 bg-violet-50/60 p-3.5 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-violet-950">
                      <Lightbulb className="h-4 w-4 text-violet-700" />
                      เลือกวิธีคิดก่อนดูเฉลย (เฉพาะโหมดฝึก/Daily)
                    </div>
                    {reasoningRecordCurrent && (
                      <span className="rounded bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                        บันทึกวิธีคิดแล้ว
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-violet-900/80">
                    {session.mode === 'daily_pretest'
                      ? 'ข้อนี้ใช้วิธีคิดแบบไหน? เลือกวิธีที่ตรงกับที่คิดจริง ระบบจะสรุปให้ตอนจบชุด โดยไม่เฉลยระหว่างทำ และคำตอบข้อนี้ล็อกแล้วเพื่อไม่ให้ตัวเลือกวิธีคิดกลายเป็นคำใบ้ (ยังไปทำข้อถัดไปได้ตามปกติ)'
                      : reasoningRecordCurrent
                        ? 'บันทึกวิธีคิดแล้ว กำลังรอเฉลยจากระบบ…'
                        : 'ข้อนี้ใช้วิธีคิดแบบไหน? เลือกวิธีที่ตรงกับที่คิดจริงก่อน แล้วเฉลยจะแสดงพร้อมป้าย รู้จริง / เดาถูก / ผิด คำตอบข้อนี้ล็อกแล้ว'}
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {reasoningOptionsCurrent.map((opt, idx) => {
                      const selected = reasoningRecordCurrent?.optionId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isLocked || session.isPaused || isSubmitting}
                          onClick={() => handleSelectReasoning(opt.id, opt.templateId)}
                          className={`flex min-h-[52px] min-w-0 items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left text-sm leading-snug transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            selected
                              ? 'border-violet-600 bg-violet-100 font-medium text-violet-950 ring-1 ring-violet-600'
                              : 'border-violet-200 bg-white text-slate-800 hover:border-violet-400 hover:bg-violet-50'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold ${
                              selected
                                ? 'border-violet-700 bg-violet-700 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {CHOICE_LABELS[idx]}
                          </span>
                          <span className="min-w-0 break-words">{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* P2-EVIDENCE: Confidence Selector (never penalized for honesty) */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-600">ระดับความมั่นใจ:</span>
                  <div
                    className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                    role="group"
                    aria-label="ระดับความมั่นใจในการตอบ"
                  >
                    {(
                      [
                        { key: 'confident', label: 'มั่นใจ' },
                        { key: 'unsure', label: 'ไม่แน่ใจ' },
                        { key: 'guess', label: 'เดา' },
                      ] as const
                    ).map((opt) => {
                      const active = currentAttempt.confidence === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => handleSelectConfidence(opt.key)}
                          className={`min-h-[40px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap sm:px-3 ${
                            active
                              ? 'bg-white text-[#0F4C81] shadow-xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <span className="text-[11px] text-slate-500">
                  ไม่หักคะแนนเมื่อตอบตามจริง · ใช้ช่วยแยกเรื่องที่ต้องทบทวน
                </span>
              </div>

              {/* Phase 4: Unknown Answer ("ไม่ทราบคำตอบ"), Not Yet Learned ("ยังไม่เคยเรียนเรื่องนี้") & Skip controls */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isLocked || session.isPaused || isSubmitting || isAnswerLockedAfterReveal || reasoningAnswerLockedCurrent}
                    onClick={handleMarkUnknownAction}
                    className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                      currentAttempt.isUnknown && !currentAttempt.notYetLearned
                        ? 'border-slate-500 bg-slate-200 text-slate-900 font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    ไม่ทราบคำตอบ (U)
                  </button>

                  <button
                    type="button"
                    disabled={isLocked || session.isPaused || isSubmitting || isAnswerLockedAfterReveal || reasoningAnswerLockedCurrent}
                    onClick={handleMarkNotYetLearnedAction}
                    className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                      currentAttempt.notYetLearned
                        ? 'border-amber-500 bg-amber-100 text-amber-950 font-semibold'
                        : 'border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    ยังไม่เคยเรียนเรื่องนี้ (L)
                  </button>

                  <button
                    type="button"
                    disabled={isLocked || session.isPaused || isSubmitting || isAnswerLockedAfterReveal || reasoningAnswerLockedCurrent}
                    onClick={handleSkipAction}
                    className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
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
                  {isTextInputQuestion || isStructuredQuestion
                    ? 'คีย์ลัด: U ไม่ทราบ · L ยังไม่เรียน · S ข้าม · ←/→ เปลี่ยนข้อ'
                    : 'คีย์ลัด: A/B/C/D ตอบ · U ไม่ทราบ · L ยังไม่เรียน · S ข้าม · ←/→ เปลี่ยนข้อ'}
                </span>
              </div>

              {!secureMode && (currentAttempt.notYetLearned || currentAttempt.isUnknown) && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <div className="flex items-start gap-2">
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>
                      {currentAttempt.notYetLearned ? (
                        <>
                          บันทึกแล้วว่ายังไม่เคยเรียนเรื่อง{' '}
                          <strong className="font-semibold">“{currentQuestion.topic}”</strong> — มาทำความเข้าใจหลักการก่อนได้นะ ระบบเก็บสถิติไว้ทบทวนทีหลังให้แล้ว
                        </>
                      ) : (
                        <>
                          บันทึก “ไม่ทราบคำตอบ” ในเรื่อง{' '}
                          <strong className="font-semibold">“{currentQuestion.topic}”</strong> — สามารถกดเปิดสรุปหลักการเพื่อทำความเข้าใจก่อนทำต่อได้
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setMiniLessonModal({
                        lessons: [buildMiniLessonFromQuestion(currentQuestion, !secureMode)],
                        reason: currentAttempt.notYetLearned ? 'not_learned_yet' : 'unknown',
                        secureConceptOnly: secureMode,
                      })
                    }
                    className="inline-flex min-h-[44px] max-w-full shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    เปิดคำอธิบายบทเรียนเรื่องนี้
                  </button>
                </div>
              )}

              {/* Instant Explanation in Practice / Learning / Weak / Wrong / Adaptive Mode (Server-Revealed ONLY) */}
              {showInstantFeedback && revealedForCurrent && (
                <div
                  className={`mt-5 break-words rounded-xl border p-3.5 text-sm leading-relaxed sm:p-4 ${
                    revealedForCurrent.isCorrect
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                      : 'border-red-200 bg-red-50/60 text-red-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2 font-semibold">
                      {revealedForCurrent.isCorrect ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          <span>
                            {currentAttempt.isRetryAfterReveal
                              ? 'ตอบถูกต้อง (หลังฝึกซ้ำ)'
                              : (currentAttempt.retryCount ?? 0) > 0 && isGuidedFunMode
                                ? 'เก่งมาก! ตอบถูกต้องในรอบแก้ตัวพร้อมคำใบ้'
                                : (currentAttempt.hintsUsedCount ?? 0) > 0
                                  ? `ตอบถูกต้อง (ใช้คำใบ้ ${currentAttempt.hintsUsedCount} ขั้น)`
                                  : 'ตอบถูกต้องด้วยตนเอง!'}
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-red-700" />
                          <span>
                            {isTextInputQuestion || isStructuredQuestion
                              ? revealedForCurrent.acceptedAnswers &&
                                revealedForCurrent.acceptedAnswers.length > 0
                                ? `ตอบไม่ถูกต้อง — คำตอบที่ถูกต้อง: ${revealedForCurrent.acceptedAnswers[0]}`
                                : 'ตอบไม่ถูกต้อง — ตรวจสอบคำอธิบายเฉลยด้านล่าง'
                              : `ตอบผิด — เฉลยที่ถูกต้องคือข้อ ${CHOICE_LABELS[revealedForCurrent.correctIndex]}`}
                          </span>
                        </>
                      )}
                    </div>
                    {currentAttempt.firstAttempt && currentAttempt.isRetryAfterReveal && (
                      <span className="text-[11px] text-slate-600">
                        เก็บคำตอบครั้งแรกไว้แยกแล้ว (ครั้งแรกรายงานผลเป็น{' '}
                        {currentAttempt.firstAttempt.isCorrect ? 'ถูก' : 'ผิด'})
                      </span>
                    )}
                    {reasoningOutcomeCurrent && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          reasoningOutcomeCurrent === 'known'
                            ? 'bg-emerald-600 text-white'
                            : reasoningOutcomeCurrent === 'guessed'
                              ? 'bg-amber-500 text-white'
                              : 'bg-red-600 text-white'
                        }`}
                        title={
                          reasoningOutcomeCurrent === 'known'
                            ? 'ตอบถูกและวิธีคิดถูก'
                            : reasoningOutcomeCurrent === 'guessed'
                              ? 'ตอบถูกแต่วิธีคิดยังไม่ตรง ลองอ่านเฉลยเพื่อเก็บวิธีที่ถูกไว้'
                              : 'คำตอบยังไม่ถูก ลองเทียบวิธีคิดกับเฉลยด้านล่าง'
                        }
                      >
                        {REASONING_OUTCOME_LABELS[reasoningOutcomeCurrent]}
                        {reasoningOutcomeCurrent === 'wrong' && reasoningCorrectCurrent
                          ? ' (วิธีคิดถูก แต่คำตอบพลาด)'
                          : ''}
                      </span>
                    )}
                  </div>
                  <div className="mt-2.5">
                    <ExplanationModeBox
                      questionKey={`runner-${currentQuestion.id}`}
                      question={currentQuestion.question}
                      explanation={revealedForCurrent.explanation}
                      subject={currentQuestion.subject}
                      topic={currentQuestion.topic}
                      subtopic={currentQuestion.subtopic}
                      hint={currentQuestion.hint}
                      choices={currentQuestion.choices}
                      correctIndex={
                        isTextInputQuestion || isStructuredQuestion
                          ? null
                          : revealedForCurrent.correctIndex
                      }
                      acceptedAnswers={revealedForCurrent.acceptedAnswers}
                    />
                  </div>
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
              <div className="sticky bottom-0 z-20 -mx-3.5 mt-6 flex items-center justify-between gap-2 border-t border-slate-200 bg-white/95 px-3.5 pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] backdrop-blur sm:-mx-6 sm:gap-3 sm:px-6 lg:static lg:mx-0 lg:border-slate-100 lg:bg-transparent lg:px-0 lg:pt-4 lg:pb-0 lg:backdrop-blur-none">
                <button
                  type="button"
                  disabled={session.currentIndex === 0}
                  onClick={() => handleGoTo(session.currentIndex - 1)}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap sm:px-4"
                >
                  <ChevronLeft className="h-4 w-4" />
                  ข้อก่อนหน้า
                </button>

                {session.currentIndex < session.questionIds.length - 1 ? (
                  <button
                    type="button"
                    disabled={wrongCooldownLeftSec > 0}
                    onClick={() => handleGoTo(session.currentIndex + 1)}
                    className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:cursor-not-allowed disabled:bg-slate-400 whitespace-nowrap tabular-nums sm:flex-none sm:px-5"
                  >
                    {wrongCooldownLeftSec > 0 ? (
                      <>
                        <Clock className="h-4 w-4" />
                        อ่านเฉลยก่อน ({wrongCooldownLeftSec} วิ)
                      </>
                    ) : (
                      <>
                        ข้อถัดไป
                        <ChevronRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                ) : session.mode === 'adaptive' &&
                  session.questionIds.length < session.totalQuestions ? (
                  <span className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-center text-xs font-semibold leading-snug text-indigo-800 sm:px-4">
                    <Activity className="h-4 w-4" />
                    เลือกคำตอบข้อนี้เพื่อสุ่มข้อถัดไปอัตโนมัติ ({session.questionIds.length}/{session.totalQuestions})
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setConfirmSubmit(true)}
                    className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap sm:flex-none sm:px-5"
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
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">แผนผังข้อสอบ (กระดาษคำตอบ)</h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                ปักธง {flaggedCount} ข้อ
              </span>
            </div>

            {/* Work Time vs Break Time Live Readout */}
            <div className="mt-3 hidden grid-cols-2 gap-2 sm:grid">
              <div className="rounded-lg border border-sky-200/80 bg-sky-50/60 px-2.5 py-2">
                <div className="text-[10px] font-medium text-slate-600">{secureMode ? 'เวลาทำทั้งชุด · ยังเดิน' : practiceTimerFrozen ? 'เวลาทำทั้งชุด · หยุดอ่านเฉลย' : 'เวลาทำทั้งชุด'}</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-[#0F4C81] tabular-nums">
                  {formatMinutesSecondsTh(session.elapsedSec)}
                </div>
              </div>
              <div
                className={`rounded-lg border px-2.5 py-2 ${
                  session.isPaused
                    ? 'border-amber-400 bg-amber-100/80'
                    : (session.pausedDurationSec ?? 0) > 0
                      ? 'border-amber-200 bg-amber-50/60'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="text-[10px] font-medium text-slate-600">
                  {session.isPaused ? 'กำลังพักอยู่' : 'เวลาพักรวม (ไม่นับทำข้อสอบ)'}
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                  {secureMode && (session.pausedDurationSec ?? 0) === 0
                    ? '0 น. 00 วิ'
                    : formatMinutesSecondsTh(session.pausedDurationSec ?? 0)}
                </div>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
              {session.questionIds.map((qId, idx) => {
                const att = session.attempts[qId];
                const qObj = questionMap.get(qId);
                const qTarget = session.perQuestionTargetSec ?? qObj?.recommendedSeconds ?? 60;
                const spent = att?.timeSpentSec ?? 0;
                const isOverTarget = spent > qTarget;
                const isCurrent = idx === session.currentIndex;
                const answered = Boolean(
                  att &&
                    (att.selectedIndex !== null ||
                      Boolean(att.textAnswer && att.textAnswer.trim()) ||
                      hasStructuredAnswerValue(att.structuredAnswer))
                );
                const isGray = Boolean(att && (att.isUnknown || att.skipped));
                const flagged = att?.flagged;
                const rev = !secureMode ? session.revealedAnswers?.[qId] : undefined;

                const ansBadge =
                  att?.selectedIndex !== null && att?.selectedIndex !== undefined
                    ? CHOICE_LABELS[att.selectedIndex]
                    : att?.notYetLearned
                      ? 'รอ'
                      : att?.isUnknown
                        ? '?'
                        : att?.skipped
                          ? '—'
                          : answered
                            ? '✓'
                            : '';

                let cellClass = 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
                if (isCurrent) {
                  cellClass = 'border-[#0F4C81] bg-[#0F4C81] text-white font-semibold';
                } else if (flagged) {
                  cellClass = 'border-amber-300 bg-amber-50 text-amber-900 font-medium';
                } else if (att?.notYetLearned) {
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
                    title={`ข้อ ${idx + 1} · ใช้เวลา ${formatMinutesSecondsTh(spent)} (แนะนำ ${formatMinutesSecondsTh(qTarget)})`}
                    className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-1 py-1 font-mono tabular-nums transition-colors sm:min-h-[48px] ${cellClass}`}
                  >
                    <span className="flex items-center gap-0.5 text-xs leading-none">
                      <span>{idx + 1}</span>
                      {ansBadge && (
                        <span
                          className={`text-[9px] font-semibold ${
                            isCurrent ? 'text-sky-100' : 'opacity-75'
                          }`}
                        >
                          {ansBadge}
                        </span>
                      )}
                    </span>
                    <span
                      className={`mt-1 text-[10px] leading-none ${
                        isCurrent
                          ? 'text-sky-100'
                          : isOverTarget
                            ? 'font-semibold text-amber-700'
                            : spent > 0
                              ? 'text-slate-500'
                              : 'text-slate-400'
                      }`}
                    >
                      {formatCompactQuestionTime(spent)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 text-[11px] text-slate-500">
              ตัวเลขบรรทัดล่างในแต่ละข้อแสดงเวลาที่ใช้จริง (สีส้ม = เกินเวลาแนะนำ)
            </div>
            <div className="mt-1.5 hidden text-[11px] text-slate-400 md:block">
              คีย์ลัด: 1–4 หรือ A–D เลือกคำตอบ · ←/→ เปลี่ยนข้อ · F ปักธง · M กระดาษทด · S ข้าม
            </div>

            <div className="mt-4 hidden space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600 sm:block">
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
                <span>เวลาเฉลี่ยข้อที่ตอบแล้ว</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {averageAnsweredSeconds(
                    session.questionIds.map((id) => {
                      const a = session.attempts[id];
                      return {
                        answered: Boolean(
                          a &&
                            (a.selectedIndex !== null ||
                              Boolean(a.textAnswer && a.textAnswer.trim()) ||
                              hasStructuredAnswerValue(a.structuredAnswer))
                        ),
                        timeSpentSec: a?.timeSpentSec ?? 0,
                      };
                    })
                  )}{' '}
                  วินาที/ข้อ
                </span>
              </div>
            </div>

            {(currentAttempt.selectedIndex !== null ||
              Boolean(currentAttempt.textAnswer?.trim()) ||
              hasStructuredAnswerValue(currentAttempt.structuredAnswer) ||
              currentAttempt.isUnknown ||
              currentAttempt.skipped) &&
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
                          structuredAnswer: null,
                          isUnknown: false,
                          notYetLearned: false,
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
                        structuredAnswer: null,
                        timeSpentSec: currentAttempt.timeSpentSec,
                        elapsedSec: updated.elapsedSec,
                        currentIndex: updated.currentIndex,
                      });
                    }
                  }}
                  className="mt-4 inline-flex w-full min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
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

      {miniLessonModal && (
        <TopicMiniLessonModal
          lessons={miniLessonModal.lessons}
          reason={miniLessonModal.reason}
          secureMode={miniLessonModal.secureConceptOnly}
          primaryActionLabel="เข้าใจแล้ว! กลับไปลองทำต่อ"
          onPrimaryAction={() => setMiniLessonModal(null)}
          onClose={() => setMiniLessonModal(null)}
          onNavigateToLearningLab={
            onNavigateToLearningLab
              ? (mod, ctx) => {
                  setMiniLessonModal(null);
                  onNavigateToLearningLab(mod, ctx);
                }
              : undefined
          }
        />
      )}
    </div>
  );
};
