import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Castle,
  CheckCircle2,
  Clock,
  Coins,
  Crown,
  Flame,
  Heart,
  HelpCircle,
  Loader2,
  RotateCcw,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';
import { ExplanationModeBox } from '../ExplanationModeBox';
import { QuestionIllustration } from '../QuestionIllustration';
import { MathText } from '../MathText';
import {
  createSecureExamSession,
  requestPracticeLifeline5050,
  saveSecureExamAnswer,
  submitSecureExamSession,
} from '../../lib/secureExamClient';
import { OFFLINE_PRACTICE_POOL } from '../../data/offlinePracticePool';
import { CHOICE_LABELS, GradeLevel, Question, SubjectKey } from '../../types/exam';
import {
  PowerUpKey,
  TOWER_FORTRESS_IMAGE_SRC,
  clearArenaRun,
  loadArenaRun,
  saveArenaRun,
} from '../../lib/gameArenaEngine';
import {
  playBossHit,
  playCoinCollect,
  playCorrectChime,
  playPowerUpSound,
  playTowerFloorUp,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  AntiGuessingPolicy,
  DEFAULT_ANTI_GUESSING_POLICY,
  computeReadingLockMs,
  computeWrongReflectionMs,
  detectGuessPattern,
  evaluateCoinAccuracyGate,
} from '../../lib/antiGuessingGuard';
import { logUserActivityEvent } from '../../lib/activityMonitorClient';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteFourOptions,
} from '../../lib/noRepeatQuestionDeck';
import { resolveGradeGamePacing } from '../../lib/gameModeToggles';

export type TowerSubjectFilter = 'onet' | 'all' | 'math' | 'science' | 'english' | 'thai';

export interface TowerRunSummary {
  subjectFilter: TowerSubjectFilter;
  floorsCleared: number;
  correctCount: number;
  totalAnswered: number;
  maxCombo: number;
  cashedOut: boolean;
  coinsEarned: number;
  xpEarned: number;
  spamFlags?: number;
  antiGuessingNote?: string | null;
}

interface TowerClimbModeProps {
  userId?: string;
  currentGrade: GradeLevel;
  subjectFilter: TowerSubjectFilter;
  bestTowerFloor: number;
  powerUps: Record<PowerUpKey, number>;
  antiGuessingPolicy?: AntiGuessingPolicy;
  onConsumePowerUp: (key: PowerUpKey) => boolean;
  onAnswerProgress: (params: { isCorrect: boolean; currentCombo: number; speedCrit: boolean }) => void;
  onFinish: (summary: TowerRunSummary) => void;
  onExit: () => void;
}

interface RevealedTowerAnswer {
  chosenIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation?: string;
  speedCrit: boolean;
  elapsedSec: number;
}

const MAX_HEARTS = 3;
const SPEED_CRIT_THRESHOLD_SEC = 10;
const MAX_TOWER_MULTIPLIER = 2.0;
const MAX_TOWER_COINS_PER_RUN = 100; // = server tower_climb cap, pet bonus inside
const MAX_TOWER_XP_PER_RUN = 150;

function getFloorZoneInfo(floor: number): { zoneTh: string; tierLabel: string; isMiniBoss: boolean } {
  const isMiniBoss = floor > 0 && floor % 5 === 0;
  if (floor <= 3) {
    return { zoneTh: 'ชั้นฐานหอคอยนักปราชญ์', tierLabel: 'ระดับพื้นฐาน', isMiniBoss };
  }
  if (floor <= 6) {
    return { zoneTh: 'หอสมุดลอยฟ้า', tierLabel: 'ระดับกลาง', isMiniBoss };
  }
  if (floor <= 9) {
    return { zoneTh: 'หอดูดาวมหาปราชญ์', tierLabel: 'ระดับเข้มข้น', isMiniBoss };
  }
  return { zoneTh: 'ยอดปราสาทสอบเข้า ม.1', tierLabel: 'ระดับเซียน', isMiniBoss };
}

function getFallbackTowerQuestions(
  filter: TowerSubjectFilter,
  currentGrade: GradeLevel,
  userId?: string
): Question[] {
  const strictGrade = currentGrade === 'P4' || currentGrade === 'P5';
  const gradePool = strictGrade
    ? OFFLINE_PRACTICE_POOL.filter((q) => q.gradeLevel === currentGrade)
    : OFFLINE_PRACTICE_POOL;
  const sourcePool = gradePool.length >= 6 ? gradePool : OFFLINE_PRACTICE_POOL;
  const pool = sourcePool.filter((q) => {
    if (filter === 'onet') return ['math', 'thai', 'science', 'english'].includes(q.subject);
    if (filter !== 'all' && q.subject !== filter) return false;
    return true;
  });
  const base = pool.length >= 6 ? pool : sourcePool;
  const drawn = drawNonRepeatingItems({
    userId,
    modeKey: 'tower_climb_offline',
    deckKey: `${currentGrade}_${filter}`,
    pool: base,
    getId: (q) => q.id,
    count: Math.min(24, base.length),
  });
  return drawn.items.map((q) => {
    if (!Array.isArray(q.choices) || q.choices.length !== 4 || q.correctIndex === undefined) return q;
    const permuted = permuteFourOptions(
      q.choices,
      q.correctIndex as 0 | 1 | 2 | 3,
      drawn.getLastChoiceSlot(q.id)
    );
    markQuestionCompletedInDeck({
      userId,
      modeKey: 'tower_climb_offline',
      deckKey: `${currentGrade}_${filter}`,
      questionId: q.id,
      poolSize: base.length,
      displayedCorrectIndex: permuted.correctIndex,
    });
    return {
      ...q,
      choices: permuted.options,
      correctIndex: permuted.correctIndex,
    };
  });
}

export const TowerClimbMode: React.FC<TowerClimbModeProps> = ({
  userId,
  currentGrade,
  subjectFilter,
  bestTowerFloor,
  powerUps,
  antiGuessingPolicy = DEFAULT_ANTI_GUESSING_POLICY,
  onConsumePowerUp,
  onAnswerProgress,
  onFinish,
  onExit,
}) => {
  const gradePacing = useMemo(() => resolveGradeGamePacing(currentGrade), [currentGrade]);
  const effectiveMaxHearts = MAX_HEARTS + gradePacing.extraHearts;
  const effectiveSpeedCritSec = Math.round(SPEED_CRIT_THRESHOLD_SEC * gradePacing.timeMultiplier);
  const [phase, setPhase] = useState<'LOADING' | 'PLAYING' | 'MILESTONE_CHOICE' | 'SUMMARY'>('LOADING');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOfflineRun, setIsOfflineRun] = useState<boolean>(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [floor, setFloor] = useState<number>(1);
  const [floorsCleared, setFloorsCleared] = useState<number>(0);
  const [hearts, setHearts] = useState<number>(effectiveMaxHearts);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [correctCount, setCorrectCount] = useState<number>(0);
  const [totalAnswered, setTotalAnswered] = useState<number>(0);
  const [vaultCoins, setVaultCoins] = useState<number>(0);
  const [vaultXp, setVaultXp] = useState<number>(0);
  const [multiplier, setMultiplier] = useState<number>(1);
  const [revealed, setRevealed] = useState<RevealedTowerAnswer | null>(null);
  const [eliminatedChoices, setEliminatedChoices] = useState<number[]>([]);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [bannerText, setBannerText] = useState<string>('ปีนหอคอยทีละชั้น ทุกชั้นที่ 5 คือหอสมบัติด่านมินิบอสรับเหรียญ 2 เท่า!');
  const [questionElapsedSec, setQuestionElapsedSec] = useState<number>(0);
  const [submittingAnswer, setSubmittingAnswer] = useState<boolean>(false);
  const [bannerImgFailed, setBannerImgFailed] = useState<boolean>(false);
  const [summary, setSummary] = useState<TowerRunSummary | null>(null);
  const [readingLockLeftSec, setReadingLockLeftSec] = useState<number>(0);
  const [wrongCooldownLeftSec, setWrongCooldownLeftSec] = useState<number>(0);
  const [spamCooldownLeftSec, setSpamCooldownLeftSec] = useState<number>(0);
  const [spamNotice, setSpamNotice] = useState<string | null>(null);

  const runStartMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const finishedRef = useRef<boolean>(false);
  const readingLockUntilMsRef = useRef<number>(0);
  const wrongCooldownUntilMsRef = useRef<number>(0);
  const spamCooldownUntilMsRef = useRef<number>(0);
  const recentChoiceIndicesRef = useRef<number[]>([]);
  const recentElapsedSecRef = useRef<number[]>([]);
  const spamFlagsRef = useRef<number>(0);

  const currentQuestion = questions[currentIdx] ?? null;
  const zoneInfo = useMemo(() => getFloorZoneInfo(floor), [floor]);

  const fetchTowerWave = useCallback(async (): Promise<{
    nextSessionId: string | null;
    offline: boolean;
    nextQuestions: Question[];
  }> => {
    try {
      const isOnet = subjectFilter === 'onet';
      const subjectParam: SubjectKey | 'all' = isOnet ? 'all' : subjectFilter;
      const res = await createSecureExamSession({
        mode: 'practice',
        title:
          isOnet && !gradePacing.strictGradePool
            ? 'หอคอยนักปราชญ์: O-NET ป.6'
            : `หอคอยนักปราชญ์ (${gradePacing.thaiLabel}): ${subjectFilter}`,
        subject: subjectParam,
        subjects: isOnet ? ['math', 'thai', 'science', 'english'] : undefined,
        gradeLevel: gradePacing.strictGradePool ? currentGrade : 'P6',
        sourceTag: !gradePacing.strictGradePool && isOnet ? 'ONET_P6_BLUEPRINT_80' : undefined,
        count: 25,
        shortfallResolution: 'include_review_repeats',
      });
      const mcqOnly = res.questions.filter(
        (q) => Array.isArray(q.choices) && q.choices.length === 4
      );
      if (mcqOnly.length === 0) {
        throw new Error('ไม่พบข้อสอบปรนัยในชุดนี้');
      }
      return {
        nextSessionId: res.session.id,
        offline: false,
        nextQuestions: mcqOnly,
      };
    } catch {
      return {
        nextSessionId: null,
        offline: true,
        nextQuestions: getFallbackTowerQuestions(subjectFilter, currentGrade, userId),
      };
    }
  }, [currentGrade, gradePacing.strictGradePool, gradePacing.thaiLabel, subjectFilter, userId]);

  const loadTowerSession = useCallback(async () => {
    setPhase('LOADING');
    finishedRef.current = false;
    setFloor(1);
    setFloorsCleared(0);
    setHearts(effectiveMaxHearts);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setTotalAnswered(0);
    setVaultCoins(0);
    setVaultXp(0);
    setMultiplier(1);
    setCurrentIdx(0);
    setRevealed(null);
    setEliminatedChoices([]);
    setShowHint(false);
    setSummary(null);
    setBannerText('ปีนหอคอยทีละชั้น ทุกชั้นที่ 5 คือหอสมบัติด่านมินิบอสรับเหรียญ 2 เท่า!');
    runStartMsRef.current = Date.now();
    questionStartMsRef.current = Date.now();
    setQuestionElapsedSec(0);
    readingLockUntilMsRef.current = 0;
    wrongCooldownUntilMsRef.current = 0;
    spamCooldownUntilMsRef.current = 0;
    recentChoiceIndicesRef.current = [];
    recentElapsedSecRef.current = [];
    spamFlagsRef.current = 0;
    setReadingLockLeftSec(0);
    setWrongCooldownLeftSec(0);
    setSpamCooldownLeftSec(0);
    setSpamNotice(null);

    // Resume the saved tower run from Turso if one is in progress, so an
    // app update or a new device does not wipe the climb.
    const saved = await loadArenaRun<{
      subjectFilter: string;
      sessionId: string | null;
      isOfflineRun: boolean;
      questions: Question[];
      currentIdx: number;
      floor: number;
      floorsCleared: number;
      hearts: number;
      combo: number;
      maxCombo: number;
      correctCount: number;
      totalAnswered: number;
      vaultCoins: number;
      vaultXp: number;
      multiplier: number;
    }>('tower');
    if (
      saved &&
      saved.subjectFilter === subjectFilter &&
      Array.isArray(saved.questions) &&
      saved.questions.length > 0 &&
      saved.currentIdx < saved.questions.length &&
      saved.hearts > 0
    ) {
      const clampSaved = (v: number, max: number) =>
        Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
      setSessionId(saved.sessionId);
      setIsOfflineRun(saved.isOfflineRun);
      setQuestions(saved.questions);
      setCurrentIdx(Math.min(clampSaved(saved.currentIdx, 10000), saved.questions.length - 1));
      setFloor(Math.max(1, clampSaved(saved.floor, 10000)));
      setFloorsCleared(clampSaved(saved.floorsCleared, 10000));
      setHearts(Math.min(effectiveMaxHearts, clampSaved(saved.hearts, 10)));
      setCombo(clampSaved(saved.combo, 10000));
      setMaxCombo(clampSaved(saved.maxCombo, 10000));
      setCorrectCount(clampSaved(saved.correctCount, 10000));
      setTotalAnswered(
        Math.max(clampSaved(saved.correctCount, 10000), clampSaved(saved.totalAnswered, 10000))
      );
      setVaultCoins(clampSaved(saved.vaultCoins, MAX_TOWER_COINS_PER_RUN));
      setVaultXp(clampSaved(saved.vaultXp, MAX_TOWER_XP_PER_RUN));
      setMultiplier(
        Number.isFinite(saved.multiplier)
          ? Math.max(1, Math.min(MAX_TOWER_MULTIPLIER, saved.multiplier))
          : 1
      );
      setBannerText(`กลับมาไต่ต่อจากชั้นที่ ${Math.max(1, Math.min(10000, Math.floor(saved.floor) || 1))} เลย! ความคืบหน้าถูกบันทึกไว้ให้แล้ว`);
      playPowerUpSound();
      setPhase('PLAYING');
      return;
    }

    const wave = await fetchTowerWave();
    setSessionId(wave.nextSessionId);
    setIsOfflineRun(wave.offline);
    setQuestions(wave.nextQuestions);
    playPowerUpSound();
    setPhase('PLAYING');
  }, [fetchTowerWave, subjectFilter]);

  useEffect(() => {
    void loadTowerSession();
  }, [loadTowerSession]);

  // Persist the in-progress climb to Turso on every move.
  useEffect(() => {
    if (phase !== 'PLAYING' && phase !== 'MILESTONE_CHOICE') return;
    if (questions.length === 0) return;
    void saveArenaRun('tower', {
      subjectFilter,
      sessionId,
      isOfflineRun,
      questions,
      currentIdx,
      floor,
      floorsCleared,
      hearts,
      combo,
      maxCombo,
      correctCount,
      totalAnswered,
      vaultCoins,
      vaultXp,
      multiplier,
    });
  }, [
    phase, subjectFilter, sessionId, isOfflineRun, questions, currentIdx, floor,
    floorsCleared, hearts, combo, maxCombo, correctCount, totalAnswered,
    vaultCoins, vaultXp, multiplier,
  ]);

  // Live per-question timer + Reading Lock
  useEffect(() => {
    if (phase !== 'PLAYING' || revealed || !currentQuestion) return;
    questionStartMsRef.current = Date.now();
    setQuestionElapsedSec(0);
    const lockMs = computeReadingLockMs(currentQuestion.question, antiGuessingPolicy);
    if (lockMs > 0) {
      readingLockUntilMsRef.current = Date.now() + lockMs;
      setReadingLockLeftSec(Math.ceil(lockMs / 1000));
    } else {
      readingLockUntilMsRef.current = 0;
      setReadingLockLeftSec(0);
    }
    const timer = window.setInterval(() => {
      setQuestionElapsedSec(Math.floor((Date.now() - questionStartMsRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [phase, currentIdx, revealed, currentQuestion, antiGuessingPolicy]);

  // Unified 250ms ticker for anti-guessing countdowns
  useEffect(() => {
    if (readingLockLeftSec <= 0 && wrongCooldownLeftSec <= 0 && spamCooldownLeftSec <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      const rLeft = Math.max(0, Math.ceil((readingLockUntilMsRef.current - now) / 1000));
      const wLeft = Math.max(0, Math.ceil((wrongCooldownUntilMsRef.current - now) / 1000));
      const sLeft = Math.max(0, Math.ceil((spamCooldownUntilMsRef.current - now) / 1000));
      setReadingLockLeftSec((p) => (p === rLeft ? p : rLeft));
      setWrongCooldownLeftSec((p) => (p === wLeft ? p : wLeft));
      setSpamCooldownLeftSec((p) => (p === sLeft ? p : sLeft));
      if (sLeft === 0) setSpamNotice((p) => (p ? null : p));
    }, 250);
    return () => window.clearInterval(timer);
  }, [readingLockLeftSec, wrongCooldownLeftSec, spamCooldownLeftSec]);

  const completeTowerRun = useCallback(
    async (opts: {
      cashedOut: boolean;
      finalFloorsCleared: number;
      finalCorrect: number;
      finalTotal: number;
      finalMaxCombo: number;
      finalVaultCoins: number;
      finalVaultXp: number;
      finalMultiplier: number;
    }) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      void clearArenaRun('tower');

      if (sessionId && !isOfflineRun) {
        const elapsedSec = Math.max(5, Math.round((Date.now() - runStartMsRef.current) / 1000));
        try {
          await submitSecureExamSession(sessionId, { elapsedSec });
        } catch {
          // ignore network submit errors in arcade run
        }
      }

      const uncappedCoins =
        opts.finalCorrect <= 0
          ? 0
          : opts.cashedOut
            ? Math.round(opts.finalVaultCoins * Math.min(MAX_TOWER_MULTIPLIER, opts.finalMultiplier))
            : Math.round(opts.finalVaultCoins * 0.65);
      const rawCoinsEarned = Math.min(MAX_TOWER_COINS_PER_RUN, Math.max(0, uncappedCoins));
      const gate = evaluateCoinAccuracyGate({
        coins: rawCoinsEarned,
        correctCount: opts.finalCorrect,
        answeredCount: opts.finalTotal,
        policy: antiGuessingPolicy,
        spamFlags: spamFlagsRef.current,
      });
      const coinsEarned = gate.finalCoins;
      const xpEarned =
        opts.finalCorrect <= 0
          ? 5
          : Math.min(MAX_TOWER_XP_PER_RUN, Math.max(15, opts.finalVaultXp + opts.finalFloorsCleared * 5));

      if (opts.cashedOut || opts.finalFloorsCleared >= 5) {
        playVictoryFanfare();
      }

      const result: TowerRunSummary = {
        subjectFilter,
        floorsCleared: opts.finalFloorsCleared,
        correctCount: opts.finalCorrect,
        totalAnswered: opts.finalTotal,
        maxCombo: opts.finalMaxCombo,
        cashedOut: opts.cashedOut,
        coinsEarned,
        xpEarned,
        spamFlags: spamFlagsRef.current,
        antiGuessingNote: gate.reasonTh,
      };
      setSummary(result);
      setPhase('SUMMARY');
      onFinish(result);
    },
    [antiGuessingPolicy, isOfflineRun, onFinish, sessionId, subjectFilter]
  );

  const handleSelectChoice = async (choiceIdx: number) => {
    if (!currentQuestion || revealed || submittingAnswer) return;
    if (eliminatedChoices.includes(choiceIdx)) return;
    const nowMs = Date.now();
    if (readingLockUntilMsRef.current > nowMs || spamCooldownUntilMsRef.current > nowMs) return;
    setSubmittingAnswer(true);

    const elapsedSec = Math.max(1, Math.round((Date.now() - questionStartMsRef.current) / 1000));
    const totalElapsedSec = Math.max(1, Math.round((Date.now() - runStartMsRef.current) / 1000));
    let isCorrect = false;
    let correctIndex = 0;
    let explanation = currentQuestion.explanation ?? '';

    if (sessionId && !isOfflineRun) {
      try {
        const res = await saveSecureExamAnswer(sessionId, {
          questionId: currentQuestion.id,
          selectedIndex: choiceIdx,
          timeSpentSec: elapsedSec,
          elapsedSec: totalElapsedSec,
          currentIndex: currentIdx,
          reveal: true,
        });
        isCorrect = Boolean(res.revealed?.isCorrect);
        correctIndex = res.revealed?.correctIndex ?? choiceIdx;
        explanation = res.revealed?.explanation ?? explanation;
      } catch {
        correctIndex = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
        isCorrect = choiceIdx === correctIndex;
      }
    } else {
      correctIndex = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
      isCorrect = choiceIdx === correctIndex;
    }

    const speedCrit = isCorrect && elapsedSec <= effectiveSpeedCritSec;
    const nextTotal = totalAnswered + 1;
    const nextCorrect = isCorrect ? correctCount + 1 : correctCount;
    const nextCombo = isCorrect ? combo + 1 : 0;
    const nextMaxCombo = Math.max(maxCombo, nextCombo);

    setTotalAnswered(nextTotal);
    setCorrectCount(nextCorrect);
    setCombo(nextCombo);
    setMaxCombo(nextMaxCombo);
    setRevealed({
      chosenIndex: choiceIdx,
      correctIndex,
      isCorrect,
      explanation,
      speedCrit,
      elapsedSec,
    });
    setSubmittingAnswer(false);

    const exactElapsedSec = Math.max(0.2, (Date.now() - questionStartMsRef.current) / 1000);
    recentChoiceIndicesRef.current = [...recentChoiceIndicesRef.current.slice(-4), choiceIdx];
    recentElapsedSecRef.current = [...recentElapsedSecRef.current.slice(-4), exactElapsedSec];
    const guessPattern = detectGuessPattern({
      recentChoiceIndices: recentChoiceIndicesRef.current,
      recentElapsedSec: recentElapsedSecRef.current,
      policy: antiGuessingPolicy,
    });
    const penalizedForSpam = guessPattern.triggered && guessPattern.cooldownSec > 0;
    if (penalizedForSpam) {
      spamFlagsRef.current += 1;
      spamCooldownUntilMsRef.current = Date.now() + guessPattern.cooldownSec * 1000;
      setSpamCooldownLeftSec(guessPattern.cooldownSec);
      setSpamNotice(guessPattern.messageTh);
      recentChoiceIndicesRef.current = [];
      recentElapsedSecRef.current = [];
      void logUserActivityEvent({
        category: 'INTEGRITY',
        eventType: 'ANTI_GUESSING_GUARD',
        moduleKey: 'game_arena',
        screenLabel: `หอคอยนักปราชญ์ ชั้นที่ ${floor}`,
        activityState: 'IN_GAME',
        title: 'ตรวจพบการเดาสุ่มในโหมดหอคอยนักปราชญ์',
        detail: guessPattern.messageTh ?? 'กดตอบเร็วหรือกดตัวเลือกซ้ำติดต่อกัน',
      });
    }

    onAnswerProgress({ isCorrect, currentCombo: nextCombo, speedCrit });

    if (isCorrect) {
      const baseCoins = zoneInfo.isMiniBoss ? 16 : 8;
      const critCoins = speedCrit ? 2 : 0;
      const floorCoins = penalizedForSpam ? 0 : baseCoins + critCoins + (nextCombo >= 3 ? 2 : 0);
      const floorXp = zoneInfo.isMiniBoss ? 22 : 12;

      setVaultCoins((prev) => Math.min(MAX_TOWER_COINS_PER_RUN, prev + floorCoins));
      setVaultXp((prev) => Math.min(MAX_TOWER_XP_PER_RUN, prev + floorXp));
      setFloorsCleared((prev) => prev + 1);

      if (penalizedForSpam) {
        playCorrectChime(1);
        setBannerText(
          `ผ่านชั้นที่ ${floor} แล้ว แต่งดเหรียญข้อนี้ชั่วคราวเพราะตรวจพบการกดเร็ว/ซ้ำติดกัน — ค่อยๆ อ่านโจทย์นะครับ`
        );
      } else if (nextCombo > 0 && nextCombo % 3 === 0) {
        playBossHit(true);
        setBannerText(
          `คอมโบ x${nextCombo}! พิชิตชั้นที่ ${floor} สำเร็จ (+${floorCoins} เหรียญในหีบสมบัติ)`
        );
      } else if (zoneInfo.isMiniBoss) {
        playTowerFloorUp(true);
        setBannerText(
          `พิชิตด่านมินิบอสชั้นที่ ${floor}! รับสมบัติคูณสอง +${floorCoins} เหรียญ!`
        );
      } else {
        playCorrectChime(nextCombo);
        setBannerText(
          speedCrit
            ? `ตอบไวสายฟ้า (${elapsedSec} วิ)! พิชิตชั้นที่ ${floor} (+${floorCoins} เหรียญ)`
            : `ผ่านชั้นที่ ${floor} สำเร็จ! เก็บสะสม +${floorCoins} เหรียญในหีบ`
        );
      }
    } else {
      playWrongBuzz();
      const coolMs = computeWrongReflectionMs(antiGuessingPolicy);
      if (coolMs > 0) {
        wrongCooldownUntilMsRef.current = Date.now() + coolMs;
        setWrongCooldownLeftSec(Math.ceil(coolMs / 1000));
      }
      const nextHearts = Math.max(0, hearts - 1);
      setHearts(nextHearts);
      setBannerText(
        nextHearts === 0
          ? 'หัวใจหมดแล้ว! อ่านเฉลยข้อนี้แล้วกดดูสรุปรางวัลหอคอยได้เลย'
          : `พลาดไปนิดเดียว! เสียหัวใจ 1 ดวง (เหลือ ${nextHearts}/${effectiveMaxHearts} ดวง)`
      );
    }
  };

  const handleAdvanceFloor = async () => {
    if (!revealed) return;
    if (wrongCooldownUntilMsRef.current > Date.now()) return;

    if (hearts <= 0) {
      await completeTowerRun({
        cashedOut: false,
        finalFloorsCleared: floorsCleared,
        finalCorrect: correctCount,
        finalTotal: totalAnswered,
        finalMaxCombo: maxCombo,
        finalVaultCoins: vaultCoins,
        finalVaultXp: vaultXp,
        finalMultiplier: multiplier,
      });
      return;
    }

    if (revealed.isCorrect && floor % 5 === 0) {
      playCoinCollect();
      setPhase('MILESTONE_CHOICE');
      return;
    }

    const nextFloor = revealed.isCorrect ? floor + 1 : floor;
    const nextIdx = currentIdx + 1;

    setRevealed(null);
    setEliminatedChoices([]);
    setShowHint(false);

    if (nextIdx >= questions.length) {
      const wave = await fetchTowerWave();
      setSessionId(wave.nextSessionId);
      setIsOfflineRun(wave.offline);
      setQuestions(wave.nextQuestions);
      setCurrentIdx(0);
    } else {
      setCurrentIdx(nextIdx);
    }

    if (revealed.isCorrect) {
      setFloor(nextFloor);
      playTowerFloorUp(nextFloor % 5 === 0);
    }
  };

  const handlePushLuckNextTier = async () => {
    const nextMultiplier = Math.min(
      MAX_TOWER_MULTIPLIER,
      Number((multiplier + 0.25).toFixed(2))
    );
    setMultiplier(nextMultiplier);
    setHearts((prev) => Math.min(effectiveMaxHearts, prev + 1));
    setFloor((prev) => prev + 1);
    setRevealed(null);
    setEliminatedChoices([]);
    setShowHint(false);

    if (currentIdx + 1 >= questions.length) {
      const wave = await fetchTowerWave();
      setSessionId(wave.nextSessionId);
      setIsOfflineRun(wave.offline);
      setQuestions(wave.nextQuestions);
      setCurrentIdx(0);
    } else {
      setCurrentIdx((prev) => prev + 1);
    }

    setBannerText(
      nextMultiplier >= MAX_TOWER_MULTIPLIER
        ? `เสี่ยงลุยต่อ! ตัวคูณสูงสุด x${nextMultiplier} (เพดานรอบละ ${MAX_TOWER_COINS_PER_RUN} เหรียญ) + ฟื้นหัวใจ +1 ดวง`
        : `เสี่ยงลุยต่อ! ตัวคูณสมบัติเพิ่มเป็น x${nextMultiplier} และฟื้นหัวใจ +1 ดวง!`
    );
    playTowerFloorUp(true);
    setPhase('PLAYING');
  };

  const handleUseFiftyFifty = async () => {
    if (!currentQuestion || revealed || eliminatedChoices.length > 0) return;
    if (!onConsumePowerUp('fiftyFifty')) return;
    playPowerUpSound();

    if (sessionId && !isOfflineRun) {
      try {
        const res = await requestPracticeLifeline5050(sessionId, currentQuestion.id);
        setEliminatedChoices(res.eliminatedIndices);
        return;
      } catch {
        // fallback below
      }
    }
    const correctIdx = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
    const wrongs = currentQuestion.choices
      .map((_, i) => i)
      .filter((i) => i !== correctIdx)
      .sort(() => Math.random() - 0.5)
      .slice(0, 2);
    setEliminatedChoices(wrongs);
  };

  const handleUseHeartBoost = () => {
    if (hearts >= effectiveMaxHearts) return;
    if (!onConsumePowerUp('heartTimeBoost')) return;
    playPowerUpSound();
    setHearts((prev) => Math.min(effectiveMaxHearts, prev + 1));
    setBannerText('ฟื้นพลังหัวใจ +1 ดวง พร้อมลุยต่อ!');
  };

  const handleUseHintRadar = () => {
    if (showHint || !currentQuestion) return;
    if (!onConsumePowerUp('hintRadar')) return;
    playPowerUpSound();
    setShowHint(true);
  };

  if (phase === 'LOADING') {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-amber-600" />
        <p className="mt-3 text-sm font-semibold text-slate-800">
          กำลังเปิดประตูหอคอยนักปราชญ์และเตรียมคลังข้อสอบ...
        </p>
      </div>
    );
  }

  if (phase === 'MILESTONE_CHOICE') {
    const cashOutCoins = Math.min(
      MAX_TOWER_COINS_PER_RUN,
      Math.round(vaultCoins * Math.min(MAX_TOWER_MULTIPLIER, multiplier))
    );
    const nextMult = Math.min(MAX_TOWER_MULTIPLIER, Number((multiplier + 0.25).toFixed(2)));
    const atCoinCap = cashOutCoins >= MAX_TOWER_COINS_PER_RUN;
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-sm">
          <div className="relative h-44 w-full bg-slate-900">
            {!bannerImgFailed && (
              <img
                src={TOWER_FORTRESS_IMAGE_SRC}
                alt="หอคอยนักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/40 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <div className="text-xs font-semibold text-amber-300">
                ผ่านด่านมินิบอสชั้นที่ {floor} สำเร็จ!
              </div>
              <h2 className="mt-0.5 text-xl font-bold sm:text-2xl">
                เลือกรับสมบัติลงหอ หรือเสี่ยงลุยชั้นที่ {floor + 1} ต่อ?
              </h2>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-amber-50/70 p-4 text-center tabular-nums">
              <div>
                <div className="text-xs text-slate-500">สมบัติในหีบตอนนี้</div>
                <div className="mt-1 font-mono text-lg font-bold text-amber-700">
                  {cashOutCoins}/{MAX_TOWER_COINS_PER_RUN} เหรียญ
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">ตัวคูณปัจจุบัน</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                  x{multiplier}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">หัวใจคงเหลือ</div>
                <div className="mt-1 font-mono text-lg font-bold text-rose-600">
                  {hearts}/{effectiveMaxHearts}
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  void completeTowerRun({
                    cashedOut: true,
                    finalFloorsCleared: floorsCleared,
                    finalCorrect: correctCount,
                    finalTotal: totalAnswered,
                    finalMaxCombo: maxCombo,
                    finalVaultCoins: vaultCoins,
                    finalVaultXp: vaultXp,
                    finalMultiplier: multiplier,
                  })
                }
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-center transition-colors hover:bg-emerald-100"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                  <ShieldCheck className="h-4 w-4" />
                  รับสมบัติลงหอปลอดภัย
                </span>
                <span className="mt-0.5 text-xs text-emerald-700">
                  การันตีรับเต็ม +{cashOutCoins} เหรียญทันที
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handlePushLuckNextTier()}
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl bg-slate-900 px-4 py-3 text-center text-white transition-colors hover:bg-slate-800"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-300">
                  <Crown className="h-4 w-4" />
                  เสี่ยงลุยชั้นที่ {floor + 1} ต่อ!
                </span>
                <span className="mt-0.5 text-xs text-slate-200">
                  {atCoinCap
                    ? 'ครบเพดานเหรียญรอบนี้แล้ว — ลุยต่อทำลายสถิติชั้นสูงสุด!'
                    : `ตัวคูณเพิ่มเป็น x${nextMult} + ฟื้นหัวใจ +1 ดวง`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'SUMMARY' && summary) {
    const isRecord = summary.floorsCleared > bestTowerFloor && summary.floorsCleared > 0;
    const accuracy =
      summary.totalAnswered > 0
        ? Math.round((summary.correctCount / summary.totalAnswered) * 100)
        : 0;

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <Castle className="h-8 w-8" />
          </div>
          <p className="mt-4 text-xs font-semibold text-amber-700">
            สรุปการผจญภัย · หอคอยนักปราชญ์
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {summary.cashedOut
              ? `ลงหออย่างผู้ชนะ! พิชิตครบ ${summary.floorsCleared} ชั้น`
              : `สู้ได้ยอดเยี่ยม! ไปถึงชั้นที่ ${summary.floorsCleared}`}
          </h2>
          {isRecord && (
            <p className="mt-1 text-sm font-semibold text-emerald-700">
              ทำลายสถิติหอคอยสูงสุดเดิม ({bestTowerFloor} ชั้น) สำเร็จ!
            </p>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">พิชิตได้</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {summary.floorsCleared} ชั้น
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {accuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-1 font-mono text-xl font-bold text-orange-600 tabular-nums">
                x{summary.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลสุทธิ</div>
              <div className="mt-1 font-mono text-sm font-bold text-amber-700 tabular-nums">
                +{summary.coinsEarned} เหรียญ · +{summary.xpEarned} XP
              </div>
            </div>
          </div>

          {summary.antiGuessingNote && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-left text-xs font-medium text-amber-950">
              <span className="font-bold">หมายเหตุระบบป้องกันการเดาสุ่ม: </span>
              {summary.antiGuessingNote}
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadTowerSession()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              ปีนหอคอยอีกครั้ง
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Tower Fortress HUD */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 text-white">
        <div className="relative px-4 py-4 sm:px-6">
          {!bannerImgFailed && (
            <img
              src={TOWER_FORTRESS_IMAGE_SRC}
              alt="หอคอยนักปราชญ์"
              referrerPolicy="no-referrer"
              onError={() => setBannerImgFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
            />
          )}
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onExit}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/20 bg-slate-950/60 px-3 text-xs font-semibold text-white hover:bg-slate-900 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
                ออก
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300">
                  <span className="font-bold">
                    {zoneInfo.isMiniBoss ? 'ด่านมินิบอสสมบัติ x2' : zoneInfo.zoneTh}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{zoneInfo.tierLabel}</span>
                </div>
                <h2 className="text-lg font-bold tabular-nums sm:text-xl">
                  หอคอยชั้นที่ {floor}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm tabular-nums">
              <div className="flex items-center gap-1" aria-label={`หัวใจ ${hearts} จาก ${effectiveMaxHearts}`}>
                {Array.from({ length: effectiveMaxHearts }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`h-4 w-4 ${
                      i < hearts ? 'fill-rose-500 text-rose-500' : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1 font-mono font-bold text-amber-300">
                <Coins className="h-4 w-4" />
                หีบ {Math.min(MAX_TOWER_COINS_PER_RUN, Math.round(vaultCoins * Math.min(MAX_TOWER_MULTIPLIER, multiplier)))}/{MAX_TOWER_COINS_PER_RUN}
              </div>
              <div className="flex items-center gap-1 font-mono font-bold text-orange-300">
                <Flame className="h-4 w-4" />
                x{combo}
              </div>
              <div className="flex items-center gap-1 font-mono text-sky-200">
                <Timer className="h-4 w-4" />
                {revealed ? `เวลาข้อนี้หยุดแล้ว ${revealed.elapsedSec} วิ` : `ใช้ไปข้อนี้ ${questionElapsedSec} วิ`}
              </div>
            </div>
          </div>

          <p className="relative mt-2.5 text-xs text-slate-200">{bannerText}</p>
        </div>
      </div>

      {/* Power-up Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(revealed) || eliminatedChoices.length > 0 || (powerUps.fiftyFifty ?? 0) <= 0}
            onClick={() => void handleUseFiftyFifty()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <Scissors className="h-3.5 w-3.5 text-sky-600" />
            ตัดช้อยส์ 50:50 ({powerUps.fiftyFifty ?? 0})
          </button>
          <button
            type="button"
            disabled={hearts >= effectiveMaxHearts || (powerUps.heartTimeBoost ?? 0) <= 0}
            onClick={handleUseHeartBoost}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <Heart className="h-3.5 w-3.5 text-rose-600" />
            ฟื้นหัวใจ +1 ({powerUps.heartTimeBoost ?? 0})
          </button>
          <button
            type="button"
            disabled={showHint || (powerUps.hintRadar ?? 0) <= 0}
            onClick={handleUseHintRadar}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap"
          >
            <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
            เปิดคำใบ้ ({powerUps.hintRadar ?? 0})
          </button>
        </div>

        <div className="text-xs font-medium text-slate-500 tabular-nums">
          ตอบไว ≤ {effectiveSpeedCritSec} วิ รับโบนัส +2 เหรียญ · เพดานสูงสุด {MAX_TOWER_COINS_PER_RUN} เหรียญ/รอบ
        </div>
      </div>

      {/* Active Question Card */}
      {currentQuestion && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-700">
              {currentQuestion.topic}
              {currentQuestion.subtopic ? ` · ${currentQuestion.subtopic}` : ''}
            </span>
            <span className="font-mono tabular-nums">
              ชั้นที่ {floor} · ตัวคูณ x{multiplier}
            </span>
          </div>

          <h3 className="mt-3 text-base font-bold leading-relaxed text-slate-900 sm:text-lg">
            <MathText text={currentQuestion.question} />
          </h3>

          {currentQuestion.illustration_type && currentQuestion.illustration_type !== 'none' && (
            <div className="mt-3">
              <QuestionIllustration
                type={currentQuestion.illustration_type}
                data={currentQuestion.illustration_data}
                compact
              />
            </div>
          )}

          {showHint && currentQuestion.hint && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
              <span className="font-bold">คำใบ้เรดาร์:</span> <MathText text={currentQuestion.hint} />
            </div>
          )}

          {!revealed && readingLockLeftSec > 0 && (
            <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Clock className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                อ่านโจทย์ให้ครบก่อนเลือกคำตอบ
              </span>
              <span className="font-mono font-bold tabular-nums text-sky-800">
                ปลดล็อกใน {readingLockLeftSec} วิ
              </span>
            </div>
          )}
          {spamCooldownLeftSec > 0 && (
            <div className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  {spamNotice ??
                    'ตรวจพบการกดตอบเร็วหรือเลือกข้อซ้ำติดต่อกัน — พักอ่านโจทย์สักครู่นะครับ'}
                </span>
              </div>
              <span className="shrink-0 font-mono font-bold tabular-nums text-amber-800">
                {spamCooldownLeftSec} วิ
              </span>
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {currentQuestion.choices.map((choice, idx) => {
              const isEliminated = eliminatedChoices.includes(idx);
              const isChosen = revealed?.chosenIndex === idx;
              const isCorrectChoice = revealed?.correctIndex === idx;
              const labelChar = CHOICE_LABELS[idx] ?? String(idx + 1);
              const isGuardLocked = !revealed && (readingLockLeftSec > 0 || spamCooldownLeftSec > 0);

              let btnStyle =
                'border-slate-200 bg-white text-slate-900 hover:border-sky-400 hover:bg-sky-50/40';
              if (revealed) {
                if (isCorrectChoice) {
                  btnStyle = 'border-emerald-500 bg-emerald-50 text-emerald-950';
                } else if (isChosen && !revealed.isCorrect) {
                  btnStyle = 'border-rose-400 bg-rose-50 text-rose-950';
                } else {
                  btnStyle = 'border-slate-200 bg-slate-50 text-slate-400 opacity-70';
                }
              } else if (isEliminated) {
                btnStyle = 'border-slate-200 bg-slate-100 text-slate-400 line-through opacity-50';
              } else if (isGuardLocked) {
                btnStyle = 'border-slate-200 bg-slate-50/75 text-slate-500';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={Boolean(revealed) || isEliminated || submittingAnswer || isGuardLocked}
                  onClick={() => void handleSelectChoice(idx)}
                  className={`flex min-h-[54px] items-start gap-3 rounded-xl border-2 p-3.5 text-left text-sm font-medium transition-colors ${btnStyle}`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-bold text-slate-700">
                    {labelChar}
                  </span>
                  <span className="flex-1 leading-snug"><MathText text={choice} /></span>
                  {revealed && isCorrectChoice && (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                  )}
                  {revealed && isChosen && !revealed.isCorrect && (
                    <XCircle className="h-5 w-5 shrink-0 text-rose-600" />
                  )}
                </button>
              );
            })}
          </div>

          {revealed && (
            <div className="mt-5 space-y-4 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  {revealed.isCorrect ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <Sparkles className="h-4 w-4" />
                      ถูกต้อง! ({revealed.elapsedSec} วิ)
                      {revealed.speedCrit ? ' · โบนัสตอบไว!' : ''}
                    </span>
                  ) : (
                    <span className="text-rose-700">
                      ยังไม่ถูกนะ ({revealed.elapsedSec} วิ) — ลองดูวิธีคิดด้านล่างแล้วลุยต่อ!
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={wrongCooldownLeftSec > 0}
                  onClick={() => void handleAdvanceFloor()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400 whitespace-nowrap shrink-0 tabular-nums"
                >
                  {wrongCooldownLeftSec > 0 ? (
                    <>
                      <Clock className="h-4 w-4" />
                      อ่านเฉลยก่อน ({wrongCooldownLeftSec} วิ)
                    </>
                  ) : (
                    <>
                      {hearts <= 0
                        ? 'ดูสรุปรางวัลหอคอย'
                        : revealed.isCorrect && floor % 5 === 0
                        ? 'เปิดหีบสมบัติมินิบอส!'
                        : revealed.isCorrect
                        ? `ขึ้นชั้นที่ ${floor + 1}`
                        : 'แก้ตัวข้อถัดไป'}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>

              {revealed.explanation && (
                <ExplanationModeBox
                  explanation={revealed.explanation}
                  question={currentQuestion.question}
                  subject={currentQuestion.subject}
                  topic={currentQuestion.topic}
                  subtopic={currentQuestion.subtopic}
                  hint={currentQuestion.hint}
                  choices={currentQuestion.choices}
                  correctIndex={revealed.correctIndex}
                  questionKey={`tower-${currentQuestion.id}`}
                  compact
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
