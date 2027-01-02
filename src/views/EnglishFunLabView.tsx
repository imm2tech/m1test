import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Coins,
  Gamepad2,
  HelpCircle,
  Languages,
  Lightbulb,
  Lock,
  Play,
  Puzzle,
  RotateCcw,
  Search,
  Unlock,
} from 'lucide-react';
import {
  SentenceBuilderLab,
  TenseTimelineLab,
  VocabContextLab,
} from '../components/english/VisualEnglishLabs';
import {
  ENGLISH_FOUNDATION_COMPLETION_BONUS_COINS,
  ENGLISH_QUEST_STAGES,
  ENGLISH_VISUAL_LABS,
  evaluateEnglishFoundationGate,
} from '../lib/englishFunLabTypes';
import type {
  EnglishQuestStageId,
  EnglishQuestStageMeta,
  EnglishVisualLabId,
  UserEnglishFoundationProgress,
} from '../lib/englishFunLabTypes';
import {
  checkEnglishVisualLabMission,
  startEnglishVisualLabSession,
  submitEnglishQuestStageAnswers,
  submitEnglishVisualLabCompletion,
} from '../lib/englishFunLabClient';
import type { EnglishVisualLabSessionResponse } from '../lib/englishFunLabClient';
import {
  playCorrectChime as playCorrectAnswer,
  playVictoryFanfare,
  playWrongBuzz as playWrongAnswer,
} from '../lib/gameSoundFx';
import { loadArenaProfile, saveArenaProfile } from '../lib/gameArenaEngine';
import { MathScratchpad, ScratchpadToggleButton } from '../components/MathScratchpad';
import { MathText } from '../components/MathText';
import {
  DEFAULT_FUN_LAB_QUESTION_COUNT,
  FUN_LAB_QUESTION_COUNT_OPTIONS,
  computeFunLabPassMinCorrect,
  getFunLabP4StageTitle,
  normalizeFunLabGradeLevel,
} from '../lib/funLabQuestionExpander';
import type { FunLabQuestionCount } from '../lib/funLabQuestionExpander';
import {
  checkFunLabStageAnswer,
  drawFunLabStage,
} from '../lib/funLabStageClient';
import type { PublicFunLabStageQuestion } from '../lib/funLabStageClient';
import { getBangkokDateKey } from '../lib/dateUtils';
import { visualLabDailySeed, visualLabStatusLabel } from '../lib/visualLabDaily';
import {
  FunLabIntegrityAlert,
  FunLabIntegrityCancelledPanel,
  useFunLabIntegrityGuard,
} from '../components/FunLabIntegrityGuard';

interface EnglishFunLabViewProps {
  userId: string;
  userRole: string;
  studentName: string;
  /** ชั้นของนักเรียน ('P4' | 'P5' | 'P6') — ป.4 ใช้ชุดข้อระดับ ป.4 */
  studentGradeLevel?: string;
  progress: UserEnglishFoundationProgress;
  mandatoryEnabled: boolean;
  mandatoryMessageTh: string;
  nextBlockedLabLabel?: string;
  onGoToNextBlockedLab?: () => void;
  onProgressChange: (next: UserEnglishFoundationProgress) => void;
  onGoToGameArena?: () => void;
  onGoToExam?: () => void;
}

type SectionTab = 'visual_labs' | 'quest_stages';

const CHOICE_LETTERS = ['ก', 'ข', 'ค', 'ง'] as const;

export const EnglishFunLabView: React.FC<EnglishFunLabViewProps> = ({
  userId,
  userRole,
  studentName,
  studentGradeLevel,
  progress,
  mandatoryEnabled,
  mandatoryMessageTh,
  nextBlockedLabLabel,
  onGoToNextBlockedLab,
  onProgressChange,
  onGoToGameArena,
  onGoToExam,
}) => {
  const [sectionTab, setSectionTab] = useState<SectionTab>('visual_labs');
  const [activeLabId, setActiveLabId] = useState<EnglishVisualLabId>('sentence_builder');
  const [savingLab, setSavingLab] = useState(false);
  const [labSession, setLabSession] = useState<EnglishVisualLabSessionResponse | null>(null);
  const [labSessionLoading, setLabSessionLoading] = useState(false);
  const [labSessionError, setLabSessionError] = useState<string | null>(null);
  const [labSessionRetryNonce, setLabSessionRetryNonce] = useState(0);
  const consumedLabResetNonceRef = useRef(0);

  // Active 5-Stage English Quest runner state
  const countStorageKey = (kind: string) => `funlab-count:english:${userId}:${kind}`;
  const loadSavedCount = (kind: string): FunLabQuestionCount => {
    try {
      const v = Number(window.localStorage.getItem(countStorageKey(kind)));
      return (FUN_LAB_QUESTION_COUNT_OPTIONS as readonly number[]).includes(v)
        ? (v as FunLabQuestionCount)
        : DEFAULT_FUN_LAB_QUESTION_COUNT;
    } catch { return DEFAULT_FUN_LAB_QUESTION_COUNT; }
  };
  const [labQuestionCount, setLabQuestionCount] = useState<FunLabQuestionCount>(() => loadSavedCount('lab'));
  const [questQuestionCount, setQuestQuestionCount] = useState<FunLabQuestionCount>(() => loadSavedCount('quest'));
  const saveCount = (kind: string, cnt: FunLabQuestionCount) => {
    try { window.localStorage.setItem(countStorageKey(kind), String(cnt)); } catch {}
  };
  const [activeStageId, setActiveStageId] = useState<EnglishQuestStageId | null>(null);
  const [activeQuestionCount, setActiveQuestionCount] = useState<FunLabQuestionCount>(
    DEFAULT_FUN_LAB_QUESTION_COUNT
  );
  const [drawSessionId, setDrawSessionId] = useState<string>('');
  const [activeQuestions, setActiveQuestions] = useState<PublicFunLabStageQuestion[]>([]);
  const [revealedAnswers, setRevealedAnswers] = useState<
    Record<string, { correctIndex: number; explanationTh: string }>
  >({});
  const [loadingStage, setLoadingStage] = useState(false);
  const [checkingAnswer, setCheckingAnswer] = useState(false);
  const [qIndex, setQIndex] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [hintStep, setHintStep] = useState<number>(0); // 0 = hidden, 1..3 revealed
  const [hintsUsedCount, setHintsUsedCount] = useState<number>(0);
  const [checkedState, setCheckedState] = useState<'IDLE' | 'RETRY_HINT' | 'CONFIRMED'>('IDLE');
  const [stageAnswers, setStageAnswers] = useState<Record<string, number>>({});
  const [submittingStage, setSubmittingStage] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [stageResult, setStageResult] = useState<{
    stage: EnglishQuestStageMeta;
    correctCount: number;
    totalQuestions: number;
    passMinCorrect: number;
    passed: boolean;
    coinsAwarded: number;
    completionBonusAwarded: number;
  } | null>(null);

  const [bannerMsg, setBannerMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const gate = useMemo(
    () =>
      evaluateEnglishFoundationGate({
        role: userRole,
        progress,
        mandatoryEnabled,
        mandatoryMessageTh,
      }),
    [userRole, progress, mandatoryEnabled, mandatoryMessageTh]
  );

  const isP4Student = normalizeFunLabGradeLevel(studentGradeLevel) === 'P4';

  const activeStage = useMemo(
    () => ENGLISH_QUEST_STAGES.find((s) => s.id === activeStageId) ?? null,
    [activeStageId]
  );


  const selectedPassMinCorrect = useMemo(
    () => computeFunLabPassMinCorrect(questQuestionCount),
    [questQuestionCount]
  );

  // กันทุจริต Fun Lab: เกณฑ์เดียวกับข้อสอบหลัก (เตือนก่อน เกินเกณฑ์ยกเลิกชุด/ภารกิจ
  // ไม่ให้คะแนน ไม่บันทึกผ่าน เด้งทำใหม่) บันทึกเหตุการณ์ลง Turso ให้แอดมินเห็น
  const [labResetNonce, setLabResetNonce] = useState(0);
  const [pendingLabCount, setPendingLabCount] = useState<FunLabQuestionCount | null>(null);
  // เปลี่ยนจำนวนข้อห้องทดลองภาพ: ยืนยันในหน้า (ไม่ใช้ window.confirm ที่ถูกบล็อกใน iframe)
  const handleLabQuestionCountChange = (cnt: FunLabQuestionCount) => {
    if (cnt === labQuestionCount) {
      setPendingLabCount(null);
      return;
    }
    setPendingLabCount(cnt);
  };
  const confirmLabQuestionCountChange = () => {
    if (pendingLabCount === null) return;
    const cnt = pendingLabCount;
    setPendingLabCount(null);
    setLabQuestionCount(cnt);
    saveCount('lab', cnt);
    setLabResetNonce((prev) => prev + 1);
    setBannerMsg({
      kind: 'success',
      text: `เปลี่ยนเป็นชุดภารกิจภาพ ${cnt} ข้อต่อห้องแล้ว เริ่มภารกิจที่ 1/${cnt} ในห้องปัจจุบัน`,
    });
  };
  const [stageAttemptNonce, setStageAttemptNonce] = useState(0);
  const integrityContext =
    sectionTab === 'visual_labs'
      ? {
          subject: 'english' as const,
          kind: 'visual_lab' as const,
          unitId: activeLabId,
          unitTitleTh:
            ENGLISH_VISUAL_LABS.find((l) => l.id === activeLabId)?.titleTh ?? activeLabId,
        }
      : activeStage && !stageResult
        ? {
            subject: 'english' as const,
            kind: 'stage' as const,
            unitId: activeStage.id,
            unitTitleTh: activeStage.titleTh,
          }
        : null;
  const integrityGuard = useFunLabIntegrityGuard({
    active: integrityContext !== null,
    attemptKey: integrityContext
      ? integrityContext.kind === 'stage'
        ? `stage:${integrityContext.unitId}:${drawSessionId || 'pending'}:${stageAttemptNonce}`
        : `lab:${integrityContext.unitId}:${labResetNonce}`
      : 'none',
    context: integrityContext,
    armOnFirstInteraction: integrityContext?.kind === 'visual_lab',
    userRole,
  });

  useEffect(() => {
    if (activeStageId) integrityGuard.noteQuestionShown();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStageId, qIndex, stageAttemptNonce]);

  const creditLocalArenaCoins = (coins: number) => {
    if (coins <= 0) return;
    try {
      const cur = loadArenaProfile(userId);
      saveArenaProfile(userId, {
        ...cur,
        coins: cur.coins + coins,
        xp: cur.xp + Math.round(coins * 1.5),
      });
    } catch {
      // Non-fatal
    }
  };

  // ชุดภารกิจห้องทดลองจากเซิร์ฟเวอร์: รีเฟรชแล้วคืน session/คำตอบแรกเดิม
  // labResetNonce > 0 คือเริ่มชุดใหม่จริง (ยกเลิกเพราะกันทุจริต/ไม่ผ่านเกณฑ์)
  useEffect(() => {
    let cancelled = false;
    setLabSessionLoading(true);
    setLabSessionError(null);
    const forceNew =
      labResetNonce > 0 && consumedLabResetNonceRef.current !== labResetNonce;
    if (forceNew) consumedLabResetNonceRef.current = labResetNonce;
    startEnglishVisualLabSession(activeLabId, labQuestionCount, { forceNew })
      .then((session) => {
        if (!cancelled) setLabSession(session);
      })
      .catch((err) => {
        if (!cancelled) {
          setLabSession(null);
          setLabSessionError(
            err instanceof Error ? err.message : 'โหลดชุดภารกิจจากเซิร์ฟเวอร์ไม่สำเร็จ'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLabSessionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLabId, labQuestionCount, labResetNonce, labSessionRetryNonce]);

  const handleCheckLabMission = async (missionId: number, answer: unknown) => {
    if (!labSession || labSession.labId !== activeLabId) {
      throw new Error('ยังไม่มีชุดภารกิจจากเซิร์ฟเวอร์ กรุณารอโหลดหรือกดลองใหม่');
    }
    return checkEnglishVisualLabMission({
      labId: activeLabId,
      sessionId: labSession.sessionId,
      missionId,
      answer,
    });
  };

  const handleCompleteVisualLab = async (labId: EnglishVisualLabId, _challengesCleared: number) => {
    if (integrityGuard.isCancelled()) return;
    setSavingLab(true);
    setBannerMsg(null);
    try {
      if (!labSession || labSession.labId !== labId) {
        throw new Error('ยังไม่มีชุดภารกิจจากเซิร์ฟเวอร์ กรุณารีเฟรชหน้าเว็บแล้วเริ่มใหม่');
      }
      const res = await submitEnglishVisualLabCompletion(
        labId,
        labSession.sessionId,
        integrityGuard.getSubmitPayload()
      );
      onProgressChange(res.progress);
      const labMeta = ENGLISH_VISUAL_LABS.find((l) => l.id === labId);
      if (res.coinsAwarded > 0) {
        creditLocalArenaCoins(res.coinsAwarded);
      }
      if (!res.passed) {
        setBannerMsg({
          kind: 'error',
          text: `ผ่านครบทุกภารกิจแล้ว แต่ตอบถูกครั้งแรก ${res.correctCount}/${res.totalQuestions} ยังไม่ถึงเกณฑ์ผ่าน ${res.passMinCorrect}/${res.totalQuestions} จึงยังไม่บันทึกผ่านและไม่ได้เหรียญ ลองชุดใหม่ได้เลย`,
        });
        setLabResetNonce((prev) => prev + 1);
      } else {
        setBannerMsg({
          kind: 'success',
          text:
          res.completionBonusAwarded > 0
            ? nextBlockedLabLabel
              ? `ยินดีด้วย ${studentName}! ผ่านพื้นฐานอังกฤษครบ 8/8 ด่านแล้ว (+${res.coinsAwarded} เหรียญ) เหลือไปผ่าน "${nextBlockedLabLabel}" ต่อเพื่อปลดล็อกลานเกมและห้องสอบครับ`
              : `ยินดีด้วย ${studentName}! ผ่านอังกฤษสนุกปูพื้นฐานครบทั้ง 8 ด่าน ปลดล็อกลานเกมและห้องสอบแล้ว (+${res.coinsAwarded} เหรียญ)`
            : res.coinsAwarded > 0
              ? `ยอดเยี่ยม! ผ่านห้องทดลอง "${labMeta?.shortTitleTh}" เรียบร้อยแล้ว รับ +${res.coinsAwarded} เหรียญ`
              : `บันทึกผลการฝึก "${labMeta?.shortTitleTh}" เรียบร้อยแล้ว`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'บันทึกผลการทดลองไม่สำเร็จ กรุณาลองใหม่';
      if (message.includes('ถูกยกเลิก')) integrityGuard.cancelFromServer(message);
      setBannerMsg({ kind: 'error', text: message });
    } finally {
      setSavingLab(false);
    }
  };

  const startStage = async (stageId: EnglishQuestStageId, countOverride?: FunLabQuestionCount) => {
    const countToUse = countOverride ?? questQuestionCount;
    setLoadingStage(true);
    setBannerMsg(null);
    try {
      // ชุดข้อจากเซิร์ฟเวอร์: ข้อประจำด่าน + ข้อจริงจากคลังหลัก ไม่มีเฉลยติดมา
      const draw = await drawFunLabStage({
        subject: 'english',
        stageId,
        questionCount: countToUse,
        gradeLevel: studentGradeLevel,
      });
      setActiveStageId(stageId);
      setActiveQuestionCount(countToUse);
      setDrawSessionId(draw.sessionId);
      setActiveQuestions(draw.questions);
      setRevealedAnswers({});
      setStageAttemptNonce((prev) => prev + 1);
      setQIndex(0);
      setSelectedChoice(null);
      setHintStep(0);
      setHintsUsedCount(0);
      setCheckedState('IDLE');
      setStageAnswers({});
      setStageResult(null);
    } catch (err) {
      setBannerMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'สร้างชุดข้อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
      });
    } finally {
      setLoadingStage(false);
    }
  };

  const handleRevealNextHint = () => {
    if (hintStep >= 3) return;
    setHintStep((prev) => prev + 1);
    setHintsUsedCount((prev) => prev + 1);
  };

  const handleCheckCurrentQuestion = async () => {
    if (!activeStage || selectedChoice === null || checkingAnswer) return;
    const q = activeQuestions[qIndex];
    if (!q || !drawSessionId) return;
    if (checkedState === 'IDLE') {
      integrityGuard.noteAnswerChecked(q.promptTh, qIndex + 1);
      if (integrityGuard.isCancelled()) return;
    }
    setCheckingAnswer(true);
    try {
      const result = await checkFunLabStageAnswer({
        subject: 'english',
        stageId: activeStage.id,
        sessionId: drawSessionId,
        questionId: q.id,
        selectedIndex: selectedChoice,
      });
      if (result.isCorrect) {
        playCorrectAnswer();
        setStageAnswers((prev) => ({ ...prev, [q.id]: selectedChoice }));
        if (result.correctIndex !== undefined) {
          setRevealedAnswers((prev) => ({
            ...prev,
            [q.id]: { correctIndex: result.correctIndex!, explanationTh: result.explanationTh ?? '' },
          }));
        }
        setCheckedState('CONFIRMED');
        return;
      }
      playWrongAnswer();
      if (result.canRetry) {
        // ผิดครั้งแรก: เซิร์ฟเวอร์ยังไม่เฉลย ให้ลองใหม่ 1 ครั้ง + เปิดคำใบ้เพิ่ม
        setCheckedState('RETRY_HINT');
        setHintStep((prev) => {
          const next = Math.min(3, prev + 1);
          if (next > prev) setHintsUsedCount((c) => c + 1);
          return next;
        });
        return;
      }
      setStageAnswers((prev) => ({ ...prev, [q.id]: selectedChoice }));
      if (result.correctIndex !== undefined) {
        setRevealedAnswers((prev) => ({
          ...prev,
          [q.id]: { correctIndex: result.correctIndex!, explanationTh: result.explanationTh ?? '' },
        }));
      }
      setCheckedState('CONFIRMED');
    } catch (err) {
      setBannerMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'ตรวจคำตอบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
      });
    } finally {
      setCheckingAnswer(false);
    }
  };

  const handleNextQuestionOrFinish = async () => {
    if (!activeStage) return;
    const q = activeQuestions[qIndex];
    const finalAnswers: Record<string, number> = {
      ...stageAnswers,
      ...(q && selectedChoice !== null ? { [q.id]: selectedChoice } : {}),
    };

    if (qIndex < activeQuestions.length - 1) {
      setStageAnswers(finalAnswers);
      setQIndex((prev) => prev + 1);
      setSelectedChoice(null);
      setHintStep(0);
      setCheckedState('IDLE');
      return;
    }

    if (integrityGuard.isCancelled()) return;
    // Submit entire stage for server-authoritative grading
    setSubmittingStage(true);
    setBannerMsg(null);
    try {
      const res = await submitEnglishQuestStageAnswers(
        activeStage.id,
        finalAnswers,
        hintsUsedCount,
        {
          questionCount: activeQuestionCount,
          drawSessionId,
          gradeLevel: studentGradeLevel,
          integrity: integrityGuard.getSubmitPayload(),
        }
      );
      onProgressChange(res.progress);
      if (res.passed) {
        playVictoryFanfare();
      }
      if (res.coinsAwarded > 0) {
        creditLocalArenaCoins(res.coinsAwarded);
      }
      setStageResult({
        stage: activeStage,
        correctCount: res.correctCount,
        totalQuestions: res.totalQuestions,
        passMinCorrect: res.passMinCorrect ?? computeFunLabPassMinCorrect(res.totalQuestions),
        passed: res.passed,
        coinsAwarded: res.coinsAwarded,
        completionBonusAwarded: res.completionBonusAwarded,
      });
      if (res.completionBonusAwarded > 0) {
        setBannerMsg({
          kind: 'success',
          text: nextBlockedLabLabel
            ? `สุดยอดเลย ${studentName}! ผ่านพื้นฐานอังกฤษครบ 8/8 ด่านแล้ว (+${res.coinsAwarded} เหรียญ) กดไปต่อที่ "${nextBlockedLabLabel}" เพื่อปลดล็อกต่อได้เลยครับ`
            : `สุดยอดเลย ${studentName}! ผ่านพื้นฐานอังกฤษครบ 8/8 ด่านแล้ว ปลดล็อกลานเกมและห้องสอบเต็มรูปแบบทันที (+${res.coinsAwarded} เหรียญ)`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ส่งคำตอบตรวจไม่สำเร็จ กรุณาลองอีกครั้ง';
      if (message.includes('ถูกยกเลิก')) integrityGuard.cancelFromServer(message);
      setBannerMsg({ kind: 'error', text: message });
    } finally {
      setSubmittingStage(false);
    }
  };

  const renderLabIcon = (labId: EnglishVisualLabId) => {
    if (labId === 'sentence_builder') return <Puzzle className="h-4 w-4" />;
    if (labId === 'tense_timeline') return <Clock className="h-4 w-4" />;
    return <Search className="h-4 w-4" />;
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header Progress Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
                <Languages className="h-3.5 w-3.5" />
                อังกฤษสนุกปูพื้นฐาน (English Fun Lab)
              </span>
              <span aria-hidden="true">·</span>
              <span>3 ห้องทดลองภาพ</span>
              <span aria-hidden="true">·</span>
              <span>10 ด่าน (5 ด่านหลัก + 5 ด่านพิเศษ) พร้อมคำใบ้ทีละขั้น (เลือกได้ 10/20/30/40/50 ข้อ)</span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              {gate.isUnlocked
                ? gate.isPassed
                  ? `เก่งมาก ${studentName}! ผ่านพื้นฐานภาษาอังกฤษครบแล้ว`
                  : 'อังกฤษสนุกปูพื้นฐาน — เลือกฝึกห้องทดลองหรือด่านที่สนใจได้เลย'
                : 'ด่านบังคับ: ปูพื้นฐานภาษาอังกฤษให้สนุกก่อนปลดล็อกลานเกมและห้องสอบ'}
            </h1>

            <p className="text-sm leading-relaxed text-slate-600">
              {gate.isBlocked
                ? gate.blockMessageTh
                : 'ฝึกประกอบประโยค จับคีย์เวิร์ด Tense และเดาคำศัพท์จากบริบทจริงแบบไม่จับเวลา มีคำใบ้ทีละขั้นเมื่อติดขัด เล่นทบทวนได้ตลอดเวลาครับ'}
            </p>
          </div>

          <div className="w-full lg:w-80 shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                {gate.isUnlocked ? (
                  <Unlock className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Lock className="h-4 w-4 text-amber-600" />
                )}
                ผ่านพื้นฐานอังกฤษแล้ว
              </span>
              <span className="font-mono text-sm font-bold text-indigo-700">
                {gate.totalPassedUnits} / {gate.totalRequiredUnits} ด่าน ({gate.overallPercent}%)
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  gate.isPassed ? 'bg-emerald-600' : 'bg-indigo-600'
                }`}
                style={{ width: `${gate.overallPercent}%` }}
              />
            </div>

            <div className="space-y-1 text-[11px] text-slate-600 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <span>ห้องทดลองภาพ · ผ่านแล้ว {gate.labsPassedCount}/{gate.labsTotal}</span>
                <span>วันนี้ {gate.labsTodayCount}/{gate.labsTotal}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <span>ด่านไต่ระดับ · ผ่านแล้ว {gate.stagesPassedCount}/{gate.stagesTotal}</span>
                <span>วันนี้ {gate.stagesTodayCount}/{gate.stagesTotal}</span>
              </div>
              <div className={`font-semibold ${gate.totalTodayUnits >= gate.totalRequiredUnits ? 'text-emerald-700' : 'text-amber-800'}`}>
                {gate.totalTodayUnits >= gate.totalRequiredUnits
                  ? `วันนี้ทำครบแล้ว ${gate.totalTodayUnits}/${gate.totalRequiredUnits} ด่าน ✓`
                  : gate.totalTodayUnits > 0
                    ? `วันนี้ทำแล้ว ${gate.totalTodayUnits}/${gate.totalRequiredUnits} ด่าน · เหลืออีก ${gate.totalRequiredUnits - gate.totalTodayUnits} ด่านของวันนี้`
                    : `วันนี้ยังไม่ได้ทำ 0/${gate.totalRequiredUnits} ด่าน · มาทำชุดของวันนี้กัน`}
              </div>
            </div>

            {gate.isUnlocked && nextBlockedLabLabel && onGoToNextBlockedLab ? (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold text-amber-800">
                  ผ่านพื้นฐานอังกฤษครบแล้ว! เหลือผ่าน "{nextBlockedLabLabel}" ต่อ
                </div>
                <button
                  type="button"
                  onClick={onGoToNextBlockedLab}
                  className="w-full inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  ไปปลดล็อก{nextBlockedLabLabel}
                </button>
              </div>
            ) : gate.isUnlocked && (onGoToGameArena || onGoToExam) ? (
              <div className="flex items-center gap-2 pt-1">
                {onGoToGameArena && (
                  <button
                    type="button"
                    onClick={onGoToGameArena}
                    className="flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <Gamepad2 className="h-3.5 w-3.5" />
                    เข้าลานเกม
                  </button>
                )}
                {onGoToExam && (
                  <button
                    type="button"
                    onClick={onGoToExam}
                    className="flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    ไปห้องสอบ
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
                <Coins className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>
                  ผ่านครบ 8 ด่าน รับโบนัสพิเศษ +{ENGLISH_FOUNDATION_COMPLETION_BONUS_COINS} เหรียญทันที
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Main Section Switcher */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSectionTab('visual_labs')}
              className={`min-h-[40px] rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors text-left leading-snug ${
                sectionTab === 'visual_labs'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              1. ห้องทดลองอังกฤษภาพ (วันนี้ฝึก {gate.labsTodayCount}/{gate.labsTotal})
            </button>
            <button
              type="button"
              onClick={() => setSectionTab('quest_stages')}
              className={`min-h-[40px] rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors text-left leading-snug ${
                sectionTab === 'quest_stages'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              2. บันไดไต่ระดับอังกฤษ 5 ขั้น + ด่านพิเศษ 5 ด่าน (วันนี้ฝึก {gate.stagesTodayCount}/{gate.stagesTotal} · พิเศษ {gate.bonusStagesPassedCount}/{gate.bonusStagesTotal})
            </button>
          </div>

          {progress.adminBypassed && !gate.isPassed && (
            <span className="text-xs font-semibold text-emerald-700">
              ผู้ดูแลระบบอนุมัติปลดล็อกสิทธิ์พิเศษให้บัญชีนี้แล้ว (ยังเข้ามาฝึกเพิ่มได้ตลอด)
            </span>
          )}
        </div>
      </section>

      {bannerMsg && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
            bannerMsg.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {bannerMsg.kind === 'success' ? (
            <Award className="h-5 w-5 shrink-0 text-emerald-600" />
          ) : (
            <HelpCircle className="h-5 w-5 shrink-0 text-red-600" />
          )}
          <span>{bannerMsg.text}</span>
        </div>
      )}

      <FunLabIntegrityAlert alert={integrityGuard.alert} onDismiss={integrityGuard.dismissAlert} />

      {/* ==================== SECTION 1: 3 VISUAL ENGLISH LABS ==================== */}
      {sectionTab === 'visual_labs' && (
        <div className="space-y-5">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">จำนวนข้อห้องทดลองภาพ</div>
                <p className="text-xs text-slate-600">เลือกชุดภารกิจภาพ {labQuestionCount} ข้อต่อห้อง ผ่านครบทุกข้อในชุดและตอบถูกครั้งแรกอย่างน้อย 60% จึงบันทึกผ่านห้อง (ห้องที่ผ่านแล้วไม่ต้องผ่านซ้ำ โจทย์ชุดใหม่จากเซิร์ฟเวอร์ทุกวัน รีเฟรชแล้วทำต่อชุดเดิมได้)</p> เหรียญได้ครั้งเดียวต่อห้อง เลือก 50 ข้อได้เหรียญเท่าเลือก 10 ข้อ
              </div>
              <div className="flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
                {FUN_LAB_QUESTION_COUNT_OPTIONS.map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    aria-pressed={labQuestionCount === cnt}
                    onClick={() => handleLabQuestionCountChange(cnt)}
                    className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold tabular-nums transition-colors whitespace-nowrap ${
                      labQuestionCount === cnt
                        ? 'bg-[#0F4C81] text-white shadow-sm'
                        : pendingLabCount === cnt
                          ? 'bg-amber-200 text-amber-950'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cnt} ข้อ
                  </button>
                ))}
              </div>
            </div>
            {pendingLabCount !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <span>เปลี่ยนเป็น <strong>{pendingLabCount} ข้อต่อห้อง</strong>? ชุดปัจจุบันจะเริ่มใหม่ที่ข้อ 1/{pendingLabCount} (สถานะผ่านพื้นฐานยังอยู่ครบ)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingLabCount(null)}
                    className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={confirmLabQuestionCountChange}
                    className="min-h-[32px] rounded-lg bg-[#0F4C81] px-3 py-1 font-semibold text-white hover:bg-[#0c3d68]"
                  >
                    ยืนยันเปลี่ยน
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {ENGLISH_VISUAL_LABS.map((lab) => {
              const passed = Boolean(progress.labs[lab.id]?.passed);
              const selected = activeLabId === lab.id;
              return (
                <button
                  key={lab.id}
                  type="button"
                  onClick={() => setActiveLabId(lab.id)}
                  className={`text-left rounded-2xl border p-4 transition-all ${
                    selected
                      ? 'border-indigo-600 bg-indigo-50/40 ring-1 ring-indigo-600/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                      {renderLabIcon(lab.id)}
                      ห้องที่ {lab.order}
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        passed ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {passed ? visualLabStatusLabel(true, progress.labs[lab.id]?.lastDailyPassedDate) : `+${lab.rewardCoins} เหรียญ`}
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-slate-900">{lab.titleTh}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{lab.subtitleTh}</p>
                  <p className="mt-1 text-xs font-bold text-[#0F4C81] tabular-nums">ชุดนี้ {labQuestionCount} ภารกิจ · ผ่านครบทุกภารกิจ + ตอบถูกครั้งแรกอย่างน้อย {Math.ceil(labQuestionCount * 0.6)}/{labQuestionCount} จึงบันทึกผ่าน</p>
                </button>
              );
            })}
          </div>

          {integrityGuard.cancelled && (
            <FunLabIntegrityCancelledPanel
              reasonTh={integrityGuard.cancelled.reasonTh}
              kind="visual_lab"
              onRestart={() => setLabResetNonce((prev) => prev + 1)}
            />
          )}

          {/* Active Visual Lab Sandbox */}
          {labSessionLoading && (
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-sm font-semibold text-slate-600">
              กำลังโหลดชุดภารกิจจากเซิร์ฟเวอร์...
            </div>
          )}
          {!labSessionLoading && labSessionError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-center">
              <p className="text-sm font-semibold text-red-800">{labSessionError}</p>
              <button
                type="button"
                onClick={() => setLabSessionRetryNonce((prev) => prev + 1)}
                className="mt-3 min-h-[40px] rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63]"
              >
                ลองโหลดชุดภารกิจอีกครั้ง
              </button>
            </div>
          )}
          <div className={integrityGuard.cancelled ? 'pointer-events-none select-none opacity-60' : 'select-none'}>
          {activeLabId === 'sentence_builder' && labSession && labSession.labId === activeLabId && !labSessionLoading && (
            <SentenceBuilderLab key={`lab-${activeLabId}-${labQuestionCount}-${labResetNonce}-${labSession.sessionId}`}
              alreadyPassed={Boolean(progress.labs.sentence_builder?.passed)}
              todayPassed={progress.labs.sentence_builder?.lastDailyPassedDate === getBangkokDateKey()}
              dailySeed={visualLabDailySeed(userId, 'sentence_builder')}
              saving={savingLab}
              missionCount={labQuestionCount}
              serverMissions={labSession.missions}
              initialAnswers={labSession.answers}
              onCheckMission={handleCheckLabMission}
              onCompleteLab={handleCompleteVisualLab}
            />
          )}
          {activeLabId === 'tense_timeline' && labSession && labSession.labId === activeLabId && !labSessionLoading && (
            <TenseTimelineLab key={`lab-${activeLabId}-${labQuestionCount}-${labResetNonce}-${labSession.sessionId}`}
              alreadyPassed={Boolean(progress.labs.tense_timeline?.passed)}
              todayPassed={progress.labs.tense_timeline?.lastDailyPassedDate === getBangkokDateKey()}
              dailySeed={visualLabDailySeed(userId, 'tense_timeline')}
              saving={savingLab}
              missionCount={labQuestionCount}
              serverMissions={labSession.missions}
              initialAnswers={labSession.answers}
              onCheckMission={handleCheckLabMission}
              onCompleteLab={handleCompleteVisualLab}
            />
          )}
          {activeLabId === 'vocab_context' && labSession && labSession.labId === activeLabId && !labSessionLoading && (
            <VocabContextLab key={`lab-${activeLabId}-${labQuestionCount}-${labResetNonce}-${labSession.sessionId}`}
              alreadyPassed={Boolean(progress.labs.vocab_context?.passed)}
              todayPassed={progress.labs.vocab_context?.lastDailyPassedDate === getBangkokDateKey()}
              dailySeed={visualLabDailySeed(userId, 'vocab_context')}
              saving={savingLab}
              missionCount={labQuestionCount}
              serverMissions={labSession.missions}
              initialAnswers={labSession.answers}
              onCheckMission={handleCheckLabMission}
              onCompleteLab={handleCompleteVisualLab}
            />
          )}
          </div>
        </div>
      )}

      {/* ==================== SECTION 2: 5-STAGE SCAFFOLDED ENGLISH QUEST ==================== */}
      {sectionTab === 'quest_stages' && !activeStage && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                เลือกด่านไต่ระดับอังกฤษ 5 ขั้น + ด่านพิเศษ 6–10 (ไม่บังคับ เก็บเหรียญเพิ่ม) (ไม่จับเวลา · มีคำใบ้ 3 ขั้นทุกข้อ)
              </h2>
              <p className="text-xs text-slate-600 tabular-nums">
                เกณฑ์ผ่านชุด {questQuestionCount} ข้อ: ตอบถูกอย่างน้อย {selectedPassMinCorrect} จาก {questQuestionCount} ข้อ ({Math.round((selectedPassMinCorrect / questQuestionCount) * 100)}%) · สุ่มโจทย์ใหม่ทุกครั้งที่กดเริ่ม · เหรียญรางวัลได้ครั้งเดียวต่อด่าน เลือก 50 ข้อได้เหรียญเท่าเลือก 10 ข้อ ไม่เพิ่มตามจำนวนข้อ ผ่านชุดเล็กแล้วสถานะผ่านยังอยู่แม้เลือกชุดใหญ่{isP4Student ? ' · ชุดข้อระดับ ป.4' : ''}
              </p>
            </div>

            <div className="flex max-w-full flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                จำนวนข้อต่อด่าน:
              </span>
              <div className="flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
                {FUN_LAB_QUESTION_COUNT_OPTIONS.map((cnt) => {
                  const isActive = questQuestionCount === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => {
                        if (cnt === questQuestionCount) return;
                        setQuestQuestionCount(cnt);
                        saveCount('quest', cnt);
                        setBannerMsg({ kind: 'success', text: `เปลี่ยนเป็นชุดด่าน ${cnt} ข้อแล้ว เกณฑ์ผ่าน ${computeFunLabPassMinCorrect(cnt)}/${cnt} ข้อ จำนวนข้อห้องทดลองภาพไม่เปลี่ยนตาม` });
                      }}
                      className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold tabular-nums transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-indigo-700 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cnt} ข้อ
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ENGLISH_QUEST_STAGES.map((st) => {
              const rec = progress.stages[st.id];
              const passed = Boolean(rec?.passed);
              return (
                <div
                  key={st.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span>{isP4Student ? 'ระดับ ป.4' : st.topicTagTh}</span>
                      <span
                        className={`font-bold ${passed ? 'text-emerald-700' : 'text-amber-700'}`}
                      >
                        {passed ? (rec?.lastDailyPassedDate === getBangkokDateKey() ? 'วันนี้ผ่านแล้ว ✓' : 'ปลดล็อกแล้ว · ทำชุดใหม่วันนี้') : `รางวัล +${st.rewardCoins} เหรียญ`}
                      </span>
                    </div>

                    <h3 className="mt-2 text-base font-bold text-slate-900">{isP4Student ? getFunLabP4StageTitle('english', st.id).titleTh : st.titleTh}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{isP4Student ? getFunLabP4StageTitle('english', st.id).subtitleTh : st.subtitleTh}</p>

                    <div className="mt-4 flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                      <span>
                        คะแนนสูงสุด:{' '}
                        <strong className="text-slate-900">
                          {rec?.bestScore ?? 0}/{rec?.totalQuestions ?? questQuestionCount}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>ฝึกแล้ว {rec?.attempts ?? 0} ครั้ง</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={loadingStage}
                    onClick={() => void startStage(st.id)}
                    className={`mt-5 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      passed
                        ? 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                        : 'bg-indigo-700 text-white hover:bg-indigo-800'
                    }`}
                  >
                    <Play className="h-3.5 w-3.5" />
                    {passed
                      ? (rec?.lastDailyPassedDate === getBangkokDateKey() ? `ฝึกทบทวนอีกชุด (${questQuestionCount} ข้อ)` : `ทำชุดใหม่ของวันนี้ (${questQuestionCount} ข้อ)`)
                      : `เริ่มทำด่านนี้ (${questQuestionCount} ข้อ)`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== ACTIVE STAGE QUESTION RUNNER ==================== */}
      {sectionTab === 'quest_stages' && activeStage && !stageResult && integrityGuard.cancelled && (
        <div className="mx-auto max-w-3xl">
          <FunLabIntegrityCancelledPanel
            reasonTh={integrityGuard.cancelled.reasonTh}
            kind="stage"
            onRestart={() => startStage(activeStage.id, activeQuestionCount)}
          />
        </div>
      )}

      {sectionTab === 'quest_stages' && activeStage && !stageResult && !integrityGuard.cancelled && (
        <div className="mx-auto max-w-3xl select-none rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          {(() => {
            const q = activeQuestions[qIndex];
            if (!q) return null;
            const revealed = revealedAnswers[q.id];
            const isCorrectChoice = revealed !== undefined && selectedChoice === revealed.correctIndex;
            const passMinNeeded = computeFunLabPassMinCorrect(activeQuestions.length);
            const progressPct = Math.round(((qIndex + 1) / Math.max(1, activeQuestions.length)) * 100);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={() => setActiveStageId(null)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    กลับหน้ารวมด่านทั้งหมด
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-xs font-semibold text-slate-600 tabular-nums">
                      {isP4Student ? getFunLabP4StageTitle('english', activeStage.id).shortTitleTh : activeStage.shortTitleTh} · ข้อที่ {qIndex + 1} / {activeQuestions.length} · ระดับ{q.levelTag}
                    </div>
                    <ScratchpadToggleButton
                      open={scratchpadOpen}
                      onToggle={() => setScratchpadOpen((prev) => !prev)}
                      questionKey={`english_lab:${activeStage.id}:${q.id}`}
                      subject="english"
                      compact
                    />
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 tabular-nums">
                    <span>ความคืบหน้าด่าน ({progressPct}%)</span>
                    <span>เกณฑ์ผ่าน: อย่างน้อย {passMinNeeded}/{activeQuestions.length} ข้อ</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                {/* Question Prompt & Visual Cue */}
                <div className="space-y-3">
                  <h2 className="text-lg sm:text-xl font-bold leading-snug text-slate-900">
                    <MathText text={q.promptTh} />
                  </h2>
                  <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 text-xs font-medium text-indigo-950">
                    <Lightbulb className="h-4 w-4 shrink-0 text-indigo-700 mt-0.5" />
                    <span>{q.visualCueTh}</span>
                  </div>
                </div>

                {scratchpadOpen && (
                  <MathScratchpad
                    questionKey={`english_lab:${activeStage.id}:${q.id}`}
                    subject="english"
                    onClose={() => setScratchpadOpen(false)}
                  />
                )}

                {/* Progressive 3-Step Hint Box */}
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-950">
                      ตัวช่วยคิดทีละขั้น (เปิดได้สูงสุด 3 ขั้น ไม่หักคะแนน!)
                    </span>
                    <button
                      type="button"
                      disabled={hintStep >= 3}
                      onClick={handleRevealNextHint}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      {hintStep === 0
                        ? 'ขอคำใบ้ขั้นที่ 1 (จับคีย์เวิร์ด)'
                        : hintStep === 1
                          ? 'ขอคำใบ้ขั้นที่ 2 (หลักไวยากรณ์)'
                          : hintStep === 2
                            ? 'ขอคำใบ้ขั้นที่ 3 (เฉลยแนวคิดทีละขั้น)'
                            : 'เปิดคำใบ้ครบ 3 ขั้นแล้ว'}
                    </button>
                  </div>

                  {hintStep > 0 && (
                    <ol className="space-y-2 pt-1 text-xs text-amber-950">
                      {q.hints.slice(0, hintStep).map((hintText, idx) => (
                        <li
                          key={idx}
                          className="rounded-lg border border-amber-200 bg-white px-3 py-2 leading-relaxed"
                        >
                          <strong className="text-amber-800">ขั้นที่ {idx + 1}:</strong> {hintText}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                {/* Choices */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {q.choices.map((choiceText, idx) => {
                    const isSelected = selectedChoice === idx;
                    const showCorrect = checkedState === 'CONFIRMED' && revealed !== undefined && idx === revealed.correctIndex;
                    const showWrong =
                      checkedState === 'CONFIRMED' && isSelected && revealed !== undefined && idx !== revealed.correctIndex;
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={checkedState === 'CONFIRMED'}
                        onClick={() => { integrityGuard.recordChoiceClick(); setSelectedChoice(idx); }}
                        className={`flex min-h-[52px] items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-all ${
                          showCorrect
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : showWrong
                              ? 'border-red-400 bg-red-50 text-red-900'
                              : isSelected
                                ? 'border-indigo-600 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-600/30'
                                : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                            showCorrect
                              ? 'bg-emerald-600 text-white'
                              : showWrong
                                ? 'bg-red-600 text-white'
                                : isSelected
                                  ? 'bg-indigo-700 text-white'
                                  : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {CHOICE_LETTERS[idx]}
                        </span>
                        <span className="font-mono"><MathText text={choiceText} /></span>
                      </button>
                    );
                  })}
                </div>

                {/* Feedback Area */}
                {checkedState === 'RETRY_HINT' && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950">
                    ยังไม่ตรงนิดเดียวครับ! ระบบเปิดคำใบ้เพิ่มให้ด้านบนแล้ว ลองอ่านคำใบ้แล้วเลือกคำตอบใหม่อีก 1 ครั้งได้เลย
                  </div>
                )}

                {checkedState === 'CONFIRMED' && (
                  <div
                    className={`rounded-xl border px-4 py-3.5 text-xs leading-relaxed ${
                      isCorrectChoice
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="font-bold mb-1">
                      {isCorrectChoice
                        ? 'ถูกต้อง เก่งมากครับ!'
                        : (
                          <>
                            {`คำตอบที่ถูกต้องคือข้อ ${CHOICE_LETTERS[revealed?.correctIndex ?? 0]}. `}
                            <MathText text={q.choices[revealed?.correctIndex ?? 0]} />
                          </>
                        )}
                    </div>
                    <p><MathText text={revealed?.explanationTh ?? ''} /></p>
                  </div>
                )}

                {/* Action Footer */}
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                  {checkedState !== 'CONFIRMED' ? (
                    <button
                      type="button"
                      disabled={selectedChoice === null || checkingAnswer}
                      onClick={() => void handleCheckCurrentQuestion()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-700 px-6 py-2.5 text-sm font-bold text-white hover:bg-indigo-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      ตรวจคำตอบ
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submittingStage}
                      onClick={() => void handleNextQuestionOrFinish()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {submittingStage
                        ? 'กำลังตรวจและบันทึกผล...'
                        : qIndex < activeQuestions.length - 1
                          ? 'ไปข้อถัดไป'
                          : 'ส่งผลและสรุปคะแนนด่านนี้'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* ==================== STAGE RESULT SUMMARY ==================== */}
      {sectionTab === 'quest_stages' && stageResult && (
        <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-5">
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
              stageResult.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
            }`}
          >
            {stageResult.passed ? <CheckCircle2 className="h-8 w-8" /> : <RotateCcw className="h-7 w-7" />}
          </div>

          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-500">{isP4Student ? getFunLabP4StageTitle('english', stageResult.stage.id).titleTh : stageResult.stage.titleTh}</div>
            <h2 className="text-2xl font-bold text-slate-900">
              {stageResult.passed ? 'ผ่านด่านเรียบร้อยแล้ว!' : 'อีกนิดเดียว ลองใหม่อีกรอบนะ!'}
            </h2>
            <p className="text-sm text-slate-600 tabular-nums">
              ทำถูก <strong>{stageResult.correctCount} / {stageResult.totalQuestions} ข้อ</strong>{' '}
              (เกณฑ์ผ่าน {stageResult.passMinCorrect}/{stageResult.totalQuestions} ข้อ)
            </p>
          </div>

          {stageResult.coinsAwarded > 0 && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-900 tabular-nums">
              <Coins className="h-4 w-4 text-amber-600" />
              รับรางวัล +{stageResult.coinsAwarded} เหรียญเข้าบัญชีแล้ว!
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setStageResult(null);
                setActiveStageId(null);
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              กลับหน้ารวมด่านทั้งหมด
            </button>

            {!stageResult.passed ? (
              <button
                type="button"
                onClick={() => startStage(stageResult.stage.id)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-800 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                ลองทำชุดใหม่ ({questQuestionCount} ข้อ)
              </button>
            ) : (
              (() => {
                const nextStage = ENGLISH_QUEST_STAGES.find(
                  (s) => s.order === stageResult.stage.order + 1
                );
                if (nextStage) {
                  return (
                    <button
                      type="button"
                      onClick={() => startStage(nextStage.id)}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-800 whitespace-nowrap"
                    >
                      ลุยด่านถัดไป: {isP4Student ? getFunLabP4StageTitle('english', nextStage.id).shortTitleTh : nextStage.shortTitleTh} ({questQuestionCount} ข้อ)
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  );
                }
                return null;
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
};
