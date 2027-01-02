import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Swords,
  Zap,
  Heart,
  Coins,
  Trophy,
  Volume2,
  VolumeX,
  Sparkles,
  Lightbulb,
  Clock,
  Shield,
  ArrowLeft,
  ChevronRight,
  RotateCcw,
  Gift,
  Award,
  ShoppingBag,
  Check,
  Edit3,
  Flame,
  Divide,
  Castle,
  Layers,
  Star,
  Smile,
  Fish,
  PackageOpen,
  ShieldAlert,
  History,
  Users,
  Compass,
  Rocket,
  FlaskConical,
  Map,
  Telescope,
  TrainFront,
  Waves,
  Target,
  BookOpen,
  Wind,
} from 'lucide-react';
import {
  CHOICE_LABELS,
  GRADE_LEVEL_LABELS,
  GradeLevel,
  Question,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import { MathText } from '../components/MathText';
import {
  createSecureExamSession,
  requestPracticeLifeline5050,
  saveSecureExamAnswer,
  submitSecureExamSession,
} from '../lib/secureExamClient';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import {
  AIRSHIP_RACE_IMAGE_SRC,
  ALCHEMY_FORGE_IMAGE_SRC,
  ARENA_BADGES,
  ARENA_BOSSES,
  ArenaBossConfig,
  BOMB_DEFUSAL_IMAGE_SRC,
  CASTLE_DEFENSE_IMAGE_SRC,
  CHRONO_EXPRESS_IMAGE_SRC,
  DEEP_SEA_REEF_IMAGE_SRC,
  VOLCANO_ESCAPE_IMAGE_SRC,
  CLOUD_GLIDER_IMAGE_SRC,
  CHEST_SPIN_COST,
  ChestRewardResult,
  GameArenaProfile,
  MATCH_DECKS,
  MAX_DAILY_CHEST_OPENS,
  MAZE_ESCAPE_IMAGE_SRC,
  MatchDeckId,
  PET_ACCESSORIES,
  PET_IMAGE_SRC,
  POWER_UP_SHOP,
  PetAccessoryId,
  PowerUpKey,
  STARLIGHT_SHIELD_IMAGE_SRC,
  TOWER_FORTRESS_IMAGE_SRC,
  TREASURE_CHEST_IMAGE_SRC,
  TREASURE_ISLAND_IMAGE_SRC,
  appendLocalCoinLedger,
  applyArenaAnswerProgress,
  applyArenaRunCompletion,
  feedOrPlayWithPet,
  getDailyChestQuota,
  getLevelInfo,
  getPetEvolution,
  loadArenaProfile,
  syncArenaProfileFromServer,
  openArenaTreasureChest,
  saveArenaProfile,
} from '../lib/gameArenaEngine';
import {
  getGameSoundVolume,
  isGameSoundEnabled,
  playBossHit,
  playChestOpen,
  playCoinCollect,
  playCorrectChime,
  playPetHappy,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
  setGameSoundEnabled,
  setGameSoundVolume,
} from '../lib/gameSoundFx';
import {
  DEFAULT_ENABLED_GAME_MODES,
  RECOMMENDED_GRADE_GAME_POLICIES,
  EnabledGameModesMap,
  GAME_MODE_TOGGLE_CATALOG,
  GameModeToggleKey,
  GAME_MODE_TOGGLE_KEYS,
  GradeGamePolicyMap,
  normalizeEnabledGameModes,
  normalizeGradeGamePolicies,
  resolveGradeGamePacing,
} from '../lib/gameModeToggles';
import { fetchGovernanceSettingsApi } from '../lib/governanceClient';
import { GovernanceBanner } from '../components/GovernanceBanner';
import { MultiplayerArenaPanel } from '../components/game/MultiplayerArenaPanel';
import { Sprint30CampaignPanel } from '../components/learning/Sprint30CampaignPanel';
import { canUseCrossGradeInvite } from '../lib/crossGradeDuel';
import { clampGameReward, reconcileBreakdownToGranted } from '../lib/gameRewardBalance';
import { ConfettiBurst } from '../components/ConfettiBurst';
import { ExplanationModeBox } from '../components/ExplanationModeBox';
import { QuestionIllustration } from '../components/QuestionIllustration';
import { MatchBlitzGame, MatchBlitzResult } from '../components/game/MatchBlitzGame';
import { TowerClimbMode, TowerRunSummary, TowerSubjectFilter } from '../components/game/TowerClimbMode';
import {
  BOMB_DECK_META,
  BombDeckKey,
  BombDefusalGame,
  BombDefusalResult,
} from '../components/game/BombDefusalGame';
import {
  CASTLE_DECK_META,
  CastleDeckKey,
  CastleDefenseGame,
  CastleDefenseResult,
} from '../components/game/CastleDefenseGame';
import {
  MAZE_DECK_META,
  MazeDeckKey,
  ScholarMazeGame,
  ScholarMazeResult,
} from '../components/game/ScholarMazeGame';
import {
  AIRSHIP_DECK_META,
  AirshipDeckKey,
  SkyAirshipRaceGame,
  SkyAirshipRaceResult,
} from '../components/game/SkyAirshipRaceGame';
import {
  ALCHEMY_DECK_META,
  AlchemyDeckKey,
  AlchemyForgeGame,
  AlchemyForgeResult,
} from '../components/game/AlchemyForgeGame';
import {
  ISLAND_DECK_META,
  IslandDeckKey,
  TreasureIslandGame,
  TreasureIslandResult,
} from '../components/game/TreasureIslandGame';
import {
  STARLIGHT_DECK_META,
  StarlightDeckKey,
  StarlightShieldGame,
  StarlightShieldResult,
} from '../components/game/StarlightShieldGame';
import {
  CHRONO_DECK_META,
  ChronoDeckKey,
  ChronoTrainGame,
  ChronoTrainResult,
} from '../components/game/ChronoTrainGame';
import { MathScratchpad, ScratchpadToggleButton } from '../components/MathScratchpad';
import {
  REEF_DECK_META,
  ReefDeckKey,
  DeepSeaSubGame,
  DeepSeaSubResult,
} from '../components/game/DeepSeaSubGame';
import {
  VOLCANO_DECK_META,
  VolcanoDeckKey,
  VolcanoEscapeGame,
  VolcanoEscapeResult,
} from '../components/game/VolcanoEscapeGame';
import {
  CLOUD_DECK_META,
  CloudDeckKey,
  CloudGliderGame,
  CloudGliderResult,
} from '../components/game/CloudGliderGame';
import { GameHistoryLedgerPanel } from '../components/game/GameHistoryLedgerPanel';
import {
  CoinAdjustmentRecord,
  CoinBreakdownItem,
  CoinLedgerSourceType,
  ackPendingCoinAdjustment,
  captureAndUploadScreenSnapshot,
  fetchMyGameLedger,
  logUserActivityEvent,
  logUserCoinLedger,
  logUserGameRun,
} from '../lib/activityMonitorClient';
import {
  AntiGuessingPolicy,
  DEFAULT_ANTI_GUESSING_POLICY,
  computeReadingLockMs,
  computeWrongReflectionMs,
  detectGuessPattern,
  evaluateCoinAccuracyGate,
  normalizeAntiGuessingPolicy,
} from '../lib/antiGuessingGuard';
import {
  DEFAULT_USER_GAME_GOAL,
  GlobalLiveControlRecord,
  UserControlRecord,
  UserDailyGameGoalProgress,
  evaluateUserGameGoalStatus,
  getBangkokDateKeyFromIso,
  mapArenaPhaseToGameModeKey,
  normalizeUserGameGoalConfig,
  resolveEffectiveGameAccess,
} from '../lib/userControlTypes';
import {
  claimMyGameGoalReward,
  fetchMyGameGoalProgress,
} from '../lib/userControlClient';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteFourOptions,
} from '../lib/noRepeatQuestionDeck';
import { getBangkokDateKey } from '../lib/dateUtils';

type ArenaPhase =
  | 'HUB'
  | 'BOSS_BATTLE'
  | 'SPEED_BLITZ'
  | 'TOWER_CLIMB'
  | 'MATCH_BLITZ'
  | 'BOMB_DEFUSAL'
  | 'CASTLE_DEFENSE'
  | 'MAZE_ESCAPE'
  | 'AIRSHIP_RACE'
  | 'ALCHEMY_FORGE'
  | 'TREASURE_ISLAND'
  | 'STARLIGHT_SHIELD'
  | 'CHRONO_EXPRESS'
  | 'DEEP_SEA_REEF'
  | 'VOLCANO_ESCAPE'
  | 'CLOUD_GLIDER'
  | 'SUMMARY';
type HubTab =
  | GameModeToggleKey
  | 'sprint30'
  | 'quests'
  | 'pet_shop'
  | 'history';

interface GameArenaViewProps {
  userId: string;
  userRole?: string;
  studentName: string;
  currentGrade: GradeLevel;
  liveUserControl?: UserControlRecord | null;
  liveGlobalControl?: GlobalLiveControlRecord | null;
  forceCloseSignal?: { seq: number; reason: string } | null;
  localExamQuestionsToday?: number;
  onExitToDashboard?: () => void;
  onGoToExam?: () => void;
  onStartDailyPretest?: () => void;
  onProfileChange?: (profile: GameArenaProfile) => void;
}

interface RevealedStepState {
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  damageDealt?: number;
  isCrit?: boolean;
}

interface RunSummaryData {
  mode: 'boss' | 'blitz';
  titleTh: string;
  victory: boolean;
  correctCount: number;
  totalAnswered: number;
  maxCombo: number;
  earnedCoins: number;
  earnedXp: number;
  coinBreakdown?: CoinBreakdownItem[];
  antiGuessingNote?: string | null;
  bossConfig?: ArenaBossConfig;
  blitzSubject?: SubjectKey | 'all' | 'onet';
}

const MAX_HEARTS = 3;
const BLITZ_START_SECONDS = 60;

const BossArtwork: React.FC<{
  boss: ArenaBossConfig;
  shaking?: boolean;
  size?: 'sm' | 'md' | 'lg';
}> = ({ boss, shaking = false, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const dimClass =
    size === 'lg'
      ? 'h-32 w-32 sm:h-40 sm:w-40'
      : size === 'sm'
      ? 'h-16 w-16'
      : 'h-24 w-24';

  const animClass = shaking ? 'scale-95 -translate-x-1 brightness-125' : 'scale-100';

  if (boss.imageSrc && !imgFailed) {
    return (
      <div
        className={`relative overflow-hidden rounded-xl border border-slate-700/60 bg-slate-800 transition-transform duration-150 ${dimClass} ${animClass}`}
      >
        <img
          src={boss.imageSrc}
          alt={boss.nameTh}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  // Hand-crafted inline SVG character emblems for bosses beyond the generated art batch
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-slate-700/60 bg-slate-800 transition-transform duration-150 ${dimClass} ${animClass}`}
    >
      <svg viewBox="0 0 120 120" className="h-full w-full" aria-label={boss.nameTh}>
        <defs>
          <radialGradient id={`bg-${boss.id}`} cx="50%" cy="40%" r="65%">
            <stop offset="0%" stopColor={boss.accentHex} stopOpacity="0.45" />
            <stop offset="100%" stopColor="#0F172A" stopOpacity="1" />
          </radialGradient>
        </defs>
        <rect width="120" height="120" fill={`url(#bg-${boss.id})`} />
        {boss.emblemType === 'thai' && (
          <g>
            {/* อัศวินอักษรศิลป์: หมวกเกราะทอง โล่ตัว ก ดาบปากกา และม้วนคัมภีร์ */}
            <circle cx="60" cy="58" r="44" fill="#451A03" opacity="0.35" />
            <path d="M60 10 L66 24 L54 24 Z" fill="#F59E0B" />
            <path d="M38 44 Q38 22 60 20 Q82 22 82 44 L78 58 L42 58 Z" fill="#D97706" stroke="#92400E" strokeWidth="3" />
            <rect x="44" y="40" width="32" height="7" rx="3.5" fill="#451A03" />
            <circle cx="53" cy="43.5" r="2.4" fill="#FDE68A" />
            <circle cx="67" cy="43.5" r="2.4" fill="#FDE68A" />
            <path d="M60 56 L86 66 L81 94 Q70 106 60 110 Q50 106 39 94 L34 66 Z" fill="#FEF3C7" stroke="#B45309" strokeWidth="4" />
            <path d="M60 63 L78 70 L75 90 Q68 99 60 102 Q52 99 45 90 L42 70 Z" fill="#F59E0B" />
            <text x="60" y="94" textAnchor="middle" fontSize="30" fontWeight="800" fill="#78350F">ก</text>
            <path d="M88 30 L98 16 L101 19 L93 36 Z" fill="#E7E5E4" stroke="#78716C" strokeWidth="2" />
            <rect x="84" y="34" width="12" height="5" rx="2" transform="rotate(38 90 36)" fill="#92400E" />
            <path d="M14 88 Q26 80 34 88 L34 104 Q26 97 14 104 Z" fill="#FFFBEB" stroke="#B45309" strokeWidth="2.5" />
            <path d="M18 92 Q25 87 31 91 M18 98 Q25 93 31 97" stroke="#D97706" strokeWidth="2" fill="none" />
          </g>
        )}
        {boss.emblemType === 'english' && (
          <g>
            <circle cx="60" cy="60" r="36" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="4" />
            <ellipse cx="60" cy="60" rx="18" ry="34" fill="none" stroke="#4338CA" strokeWidth="2.5" />
            <line x1="25" y1="52" x2="95" y2="52" stroke="#4338CA" strokeWidth="2.5" />
            <line x1="25" y1="68" x2="95" y2="68" stroke="#4338CA" strokeWidth="2.5" />
            <path d="M36 30 L60 16 L84 30" fill="#F59E0B" stroke="#78350F" strokeWidth="3" />
          </g>
        )}
        {boss.emblemType === 'grand' && (
          <g>
            {/* จอมเวทหอคอย ม.1: หมวกแหลม เครา คทาดาว และหอคอยด้านหลัง */}
            <rect x="14" y="52" width="18" height="56" fill="#312E81" />
            <polygon points="10,54 23,38 36,54" fill="#7C3AED" />
            <rect x="88" y="52" width="18" height="56" fill="#312E81" />
            <polygon points="84,54 97,38 110,54" fill="#7C3AED" />
            <rect x="20" y="64" width="6" height="9" fill="#FDE68A" />
            <rect x="94" y="64" width="6" height="9" fill="#FDE68A" />
            <path d="M60 6 L78 44 L42 44 Z" fill="#6D28D9" stroke="#4C1D95" strokeWidth="3" />
            <polygon points="60,14 63,22 71,22 65,27 67,35 60,30 53,35 55,27 49,22 57,22" fill="#FDE68A" />
            <ellipse cx="60" cy="46" rx="26" ry="7" fill="#4C1D95" />
            <circle cx="60" cy="58" r="15" fill="#FDE68A" />
            <circle cx="54" cy="56" r="2.4" fill="#312E81" />
            <circle cx="66" cy="56" r="2.4" fill="#312E81" />
            <path d="M45 64 Q60 78 75 64 L70 104 Q60 112 50 104 Z" fill="#EDE9FE" stroke="#C4B5FD" strokeWidth="2" />
            <path d="M40 108 Q60 96 80 108 L84 118 L36 118 Z" fill="#5B21B6" />
            <line x1="90" y1="108" x2="98" y2="52" stroke="#92400E" strokeWidth="4" strokeLinecap="round" />
            <polygon points="99,34 103,45 114,45 105,52 108,63 99,56 90,63 93,52 84,45 95,45" fill="#F59E0B" stroke="#B45309" strokeWidth="2" />
            <text x="60" y="116" textAnchor="middle" fontSize="11" fontWeight="800" fill="#FFFFFF">ม.1</text>
          </g>
        )}
        {(boss.emblemType === 'owl' || boss.emblemType === 'dragon' || boss.emblemType === 'octopus') && (
          <g>
            <circle cx="60" cy="60" r="36" fill="#1E293B" stroke={boss.accentHex} strokeWidth="4" />
            <circle cx="48" cy="54" r="7" fill="#FDE68A" />
            <circle cx="72" cy="54" r="7" fill="#FDE68A" />
            <path d="M46 74 Q60 84 74 74" fill="none" stroke="#FDE68A" strokeWidth="4" strokeLinecap="round" />
          </g>
        )}
      </svg>
    </div>
  );
};

const PetPortrait: React.FC<{
  petName: string;
  accessory: PetAccessoryId | null;
  imageSrc?: string;
  stage?: 1 | 2 | 3;
  size?: 'sm' | 'md' | 'lg';
}> = ({ petName, accessory, imageSrc, stage = 1, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const srcToUse = imageSrc || PET_IMAGE_SRC;

  useEffect(() => {
    setImgFailed(false);
  }, [srcToUse]);

  const dimClass =
    size === 'lg' ? 'h-28 w-28 sm:h-32 sm:w-32' : size === 'sm' ? 'h-14 w-14' : 'h-20 w-20';
  const equippedMeta = PET_ACCESSORIES.find((a) => a.id === accessory);
  const borderClass =
    stage === 3
      ? 'border-indigo-400 ring-2 ring-amber-300/60'
      : stage === 2
      ? 'border-sky-400'
      : 'border-amber-300';

  return (
    <div className="relative inline-flex shrink-0 flex-col items-center">
      <div
        className={`relative overflow-hidden rounded-2xl border-2 bg-amber-50 ${borderClass} ${dimClass}`}
      >
        {!imgFailed ? (
          <img
            src={srcToUse}
            alt={petName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-amber-100 text-2xl font-bold text-amber-800">
            CAT
          </div>
        )}
        {equippedMeta && (
          <div className="absolute inset-x-0 bottom-0 bg-slate-900/80 px-1.5 py-0.5 text-center text-[10px] font-semibold text-amber-200 truncate">
            {equippedMeta.visualTag}
          </div>
        )}
      </div>
    </div>
  );
};

export const GameArenaView: React.FC<GameArenaViewProps> = ({
  userId,
  userRole = 'STUDENT',
  studentName,
  currentGrade,
  liveUserControl = null,
  liveGlobalControl = null,
  forceCloseSignal = null,
  localExamQuestionsToday = 0,
  onExitToDashboard,
  onGoToExam,
  onStartDailyPretest,
  onProfileChange,
}) => {
  const [profile, setProfile] = useState<GameArenaProfile>(() => loadArenaProfile(userId));
  const [soundOn, setSoundOn] = useState<boolean>(() => isGameSoundEnabled());
  const [soundVolume, setSoundVolume] = useState<number>(() => getGameSoundVolume());
  const [phase, setPhase] = useState<ArenaPhase>('HUB');
  const isP4 = currentGrade === 'P4';
  const [hubTab, setHubTab] = useState<HubTab>(currentGrade === 'P4' ? 'bosses' : 'sprint30');
  const [confettiKey, setConfettiKey] = useState<number>(0);
  useEffect(() => {
    if (isP4 && hubTab === 'sprint30') setHubTab('bosses');
  }, [isP4, hubTab]);

  // Pet rename UI
  const [editingPetName, setEditingPetName] = useState(false);
  const [petNameDraft, setPetNameDraft] = useState(profile.petName);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Active battle / blitz state
  const [loadingRun, setLoadingRun] = useState(false);
  const [loadingBossId, setLoadingBossId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeBoss, setActiveBoss] = useState<ArenaBossConfig | null>(null);
  const [blitzSubject, setBlitzSubject] = useState<SubjectKey | 'all' | 'onet'>('onet');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOfflineRun, setIsOfflineRun] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [bossHp, setBossHp] = useState(100);
  const [hearts, setHearts] = useState(MAX_HEARTS);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [runCoins, setRunCoins] = useState(0);
  const [runXp, setRunXp] = useState(0);
  const [blitzTimeLeft, setBlitzTimeLeft] = useState(BLITZ_START_SECONDS);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [revealed, setRevealed] = useState<RevealedStepState | null>(null);
  const [eliminatedIndices, setEliminatedIndices] = useState<number[]>([]);
  const [hintRevealed, setHintRevealed] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [bossShaking, setBossShaking] = useState(false);
  const [floatingCallout, setFloatingCallout] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<RunSummaryData | null>(null);

  // New game modes, Admin visibility toggles (global + per-grade), Anti-Guessing Policy & chest state
  const [globalEnabledGameModes, setGlobalEnabledGameModes] = useState<EnabledGameModesMap>(
    DEFAULT_ENABLED_GAME_MODES
  );
  // Start from the recommended per-grade set (P.4 8 / P.5 13 / P.6 6), not
  // all 16, so closed modes are never shown before server settings arrive
  // (or while offline). Server governance settings replace this on load.
  const [gradeGamePolicies, setGradeGamePolicies] = useState<GradeGamePolicyMap>(
    RECOMMENDED_GRADE_GAME_POLICIES
  );
  const gradePacing = useMemo(() => resolveGradeGamePacing(currentGrade), [currentGrade]);
  const effectiveMaxHearts = MAX_HEARTS + gradePacing.extraHearts;
  const effectiveBlitzSeconds = Math.round(BLITZ_START_SECONDS * gradePacing.timeMultiplier);
  const effectiveGameAccess = useMemo(
    () =>
      resolveEffectiveGameAccess({
        role: userRole,
        globalModes: globalEnabledGameModes,
        userControl: liveUserControl,
        globalControl: liveGlobalControl,
        gradeLevel: currentGrade,
        gradeGamePolicies,
      }),
    [
      currentGrade,
      globalEnabledGameModes,
      gradeGamePolicies,
      liveGlobalControl,
      liveUserControl,
      userRole,
    ]
  );
  const enabledGameModes = effectiveGameAccess.enabledModes;
  const crossGradeInviteAllowed = canUseCrossGradeInvite({
    role: userRole,
    globalMultiplayerEnabled: Boolean(globalEnabledGameModes.multiplayer),
    systemLocked: liveGlobalControl?.systemLocked,
    globalGameKillSwitch: liveGlobalControl?.globalGameKillSwitch,
    userLockScope: liveUserControl?.lockScope,
    userGameArenaEnabled: liveUserControl?.gameArenaEnabled,
    userCustomAccess: liveUserControl?.useCustomGameAccess,
    userCustomMultiplayerEnabled: liveUserControl?.allowedGameModes.multiplayer,
    gradeArenaEnabled: gradeGamePolicies[currentGrade]?.enabled !== false,
  });
  const multiplayerTabVisible = enabledGameModes.multiplayer || crossGradeInviteAllowed;
  const activeGameGoal = useMemo(
    () => normalizeUserGameGoalConfig(liveUserControl?.gameGoal ?? DEFAULT_USER_GAME_GOAL),
    [liveUserControl?.gameGoal]
  );
  const [serverGoalProgress, setServerGoalProgress] = useState<UserDailyGameGoalProgress>(() => ({
    dateKey: getBangkokDateKeyFromIso(),
    examQuestionsToday: 0,
    gameRoundsToday: 0,
    gameActiveSecToday: 0,
    qualifyingGoalRoundsToday: 0,
    bestAccuracyToday: 0,
    goalRewardClaimedToday: false,
  }));
  const [claimingGoalReward, setClaimingGoalReward] = useState(false);

  const mergedGoalProgress = useMemo<UserDailyGameGoalProgress>(
    () => ({
      ...serverGoalProgress,
      examQuestionsToday: Math.max(
        serverGoalProgress.examQuestionsToday,
        Math.max(0, Math.floor(localExamQuestionsToday || 0))
      ),
    }),
    [localExamQuestionsToday, serverGoalProgress]
  );

  const goalEvaluation = useMemo(
    () =>
      evaluateUserGameGoalStatus({
        role: userRole,
        goal: activeGameGoal,
        progress: mergedGoalProgress,
      }),
    [activeGameGoal, mergedGoalProgress, userRole]
  );

  const lastForceCloseSeqRef = useRef<number>(forceCloseSignal?.seq ?? 0);
  const [antiGuessingPolicy, setAntiGuessingPolicy] = useState<AntiGuessingPolicy>(
    DEFAULT_ANTI_GUESSING_POLICY
  );
  const [bossReadingLockSec, setBossReadingLockSec] = useState(0);
  const [bossWrongCooldownSec, setBossWrongCooldownSec] = useState(0);
  const [bossSpamCooldownSec, setBossSpamCooldownSec] = useState(0);
  const [bossSpamNotice, setBossSpamNotice] = useState<string | null>(null);
  const [towerSubject, setTowerSubject] = useState<TowerSubjectFilter>('onet');
  const [matchDeckId, setMatchDeckId] = useState<MatchDeckId>('english_onet');
  const [bombDeckKey, setBombDeckKey] = useState<BombDeckKey>('all');
  const [castleDeckKey, setCastleDeckKey] = useState<CastleDeckKey>('all');
  const [mazeDeckKey, setMazeDeckKey] = useState<MazeDeckKey>('all');
  const [airshipDeckKey, setAirshipDeckKey] = useState<AirshipDeckKey>('all');
  const [alchemyDeckKey, setAlchemyDeckKey] = useState<AlchemyDeckKey>('all');
  const [islandDeckKey, setIslandDeckKey] = useState<IslandDeckKey>('all');
  const [starlightDeckKey, setStarlightDeckKey] = useState<StarlightDeckKey>('all');
  const [chronoDeckKey, setChronoDeckKey] = useState<ChronoDeckKey>('all');
  const [reefDeckKey, setReefDeckKey] = useState<ReefDeckKey>('all');
  const [volcanoDeckKey, setVolcanoDeckKey] = useState<VolcanoDeckKey>('all');
  const [cloudDeckKey, setCloudDeckKey] = useState<CloudDeckKey>('all');
  const [lastChestReward, setLastChestReward] = useState<ChestRewardResult | null>(null);
  const [chestImgFailed, setChestImgFailed] = useState(false);
  const [towerBannerFailed, setTowerBannerFailed] = useState(false);
  const [bombBannerFailed, setBombBannerFailed] = useState(false);
  const [castleBannerFailed, setCastleBannerFailed] = useState(false);
  const [mazeBannerFailed, setMazeBannerFailed] = useState(false);
  const [airshipBannerFailed, setAirshipBannerFailed] = useState(false);
  const [alchemyBannerFailed, setAlchemyBannerFailed] = useState(false);
  const [islandBannerFailed, setIslandBannerFailed] = useState(false);
  const [starlightBannerFailed, setStarlightBannerFailed] = useState(false);
  const [chronoBannerFailed, setChronoBannerFailed] = useState(false);
  const [reefBannerFailed, setReefBannerFailed] = useState(false);
  const [volcanoBannerFailed, setVolcanoBannerFailed] = useState(false);
  const [cloudBannerFailed, setCloudBannerFailed] = useState(false);
  const [ledgerRefreshKey, setLedgerRefreshKey] = useState(0);
  const [appliedResetNotice, setAppliedResetNotice] = useState<CoinAdjustmentRecord | null>(null);

  const blitzTimerRef = useRef<number | null>(null);
  const blitzFinishedRef = useRef(false);
  const bossFinishedRef = useRef(false);
  const runStartMsRef = useRef<number>(Date.now());
  const sideGameStartMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const runCoinsRef = useRef(0);
  const runXpRef = useRef(0);
  const correctRef = useRef(0);
  const answeredRef = useRef(0);
  const maxComboRef = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const antiGuessingPolicyRef = useRef<AntiGuessingPolicy>(antiGuessingPolicy);
  antiGuessingPolicyRef.current = antiGuessingPolicy;
  const bossReadingLockUntilMsRef = useRef<number>(0);
  const bossWrongCooldownUntilMsRef = useRef<number>(0);
  const bossSpamCooldownUntilMsRef = useRef<number>(0);
  const bossRecentChoicesRef = useRef<number[]>([]);
  const bossRecentTimesRef = useRef<number[]>([]);
  const bossSpamFlagsRef = useRef<number>(0);

  const buildCompactProfileSnapshot = useCallback((p: GameArenaProfile) => ({
    xp: p.xp,
    level: getLevelInfo(p.xp).level,
    coins: p.coins,
    petName: p.petName,
    petAffection: p.petAffection,
    bestTowerFloor: p.bestTowerFloor,
    bestMatchScore: p.bestMatchScore,
    bestBombScore: p.bestBombScore,
    bestCastleWave: p.bestCastleWave,
    bestMazeFloor: p.bestMazeFloor,
    bestAirshipScore: p.bestAirshipScore,
    bestAlchemyScore: p.bestAlchemyScore,
    bestIslandScore: p.bestIslandScore,
    bestStarlightScore: p.bestStarlightScore,
    bestChronoScore: p.bestChronoScore,
    bestReefScore: p.bestReefScore,
    bestVolcanoScore: p.bestVolcanoScore,
    bestCloudScore: p.bestCloudScore,
    bestBlitzScore: p.bestBlitzScore,
    bestCombo: p.bestCombo,
    totalBossDefeats: Object.values(p.bossDefeats).reduce((sum, n) => sum + n, 0),
    totalCorrect: p.totalArenaCorrect,
    totalAnswered: p.totalArenaAnswered,
  }), []);

  const recordCoinTransaction = useCallback(
    (entry: {
      direction: 'EARN' | 'SPEND';
      sourceType: CoinLedgerSourceType;
      sourceLabel: string;
      deltaCoins: number;
      deltaXp?: number;
      balanceAfter: number;
      detail?: string;
      breakdown?: CoinBreakdownItem[];
    }) => {
      appendLocalCoinLedger(userId, {
        sourceType: entry.sourceType,
        sourceLabel: entry.sourceLabel,
        deltaCoins: entry.deltaCoins,
        deltaXp: entry.deltaXp ?? 0,
        balanceAfter: entry.balanceAfter,
        detail: entry.detail ?? '',
        breakdown: entry.breakdown ?? null,
      });
      void logUserCoinLedger(entry);
      setLedgerRefreshKey((k) => k + 1);
    },
    [userId]
  );

  runCoinsRef.current = runCoins;
  runXpRef.current = runXp;
  correctRef.current = correctCount;
  answeredRef.current = answeredCount;
  maxComboRef.current = maxCombo;

  useEffect(() => {
    const loaded = loadArenaProfile(userId);
    setProfile(loaded);
    setPetNameDraft(loaded.petName);
    // Turso copy survives app updates/devices; merge best of both.
    let cancelled = false;
    void syncArenaProfileFromServer(userId).then((merged) => {
      if (!cancelled && merged) {
        setProfile(merged);
        setPetNameDraft(merged.petName);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Sync Admin-controlled game mode ON/OFF visibility & Anti-Guessing Policy from central governance settings
  useEffect(() => {
    let cancelled = false;
    const syncGovernancePolicies = async () => {
      try {
        const res = await fetchGovernanceSettingsApi();
        if (!cancelled && res?.settings) {
          if (res.settings.enabledGameModes) {
            setGlobalEnabledGameModes(normalizeEnabledGameModes(res.settings.enabledGameModes));
          }
          if (res.settings.gradeGamePolicies) {
            setGradeGamePolicies(
              normalizeGradeGamePolicies(
                res.settings.gradeGamePolicies,
                RECOMMENDED_GRADE_GAME_POLICIES
              )
            );
          }
          if (res.settings.antiGuessingPolicy) {
            setAntiGuessingPolicy(normalizeAntiGuessingPolicy(res.settings.antiGuessingPolicy));
          }
        }
      } catch {
        // Keep current defaults cleanly when offline
      }
    };
    void syncGovernancePolicies();
    const handleFocus = () => {
      void syncGovernancePolicies();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleFocus);
    };
  }, [userId]);

  const refreshGameGoalProgress = useCallback(async () => {
    try {
      const res = await fetchMyGameGoalProgress();
      if (res?.progress) {
        setServerGoalProgress(res.progress);
      }
    } catch {
      // Non-fatal in offline mode
    }
  }, []);

  useEffect(() => {
    void refreshGameGoalProgress();
  }, [
    refreshGameGoalProgress,
    phase,
    ledgerRefreshKey,
    liveUserControl?.updatedAt,
    localExamQuestionsToday,
  ]);

  useEffect(() => {
    const onFocus = () => void refreshGameGoalProgress();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshGameGoalProgress]);

  // Immediately force-abort any running game when Admin triggers Force-Close, locks Game Arena, or disables the active game mode
  useEffect(() => {
    const incomingSeq = forceCloseSignal?.seq ?? 0;
    const forceCloseTriggered = incomingSeq > 0 && incomingSeq !== lastForceCloseSeqRef.current;
    if (forceCloseTriggered) {
      lastForceCloseSeqRef.current = incomingSeq;
    }

    const activeModeKey = mapArenaPhaseToGameModeKey(phase);
    const activeModeBlocked =
      phase !== 'HUB' &&
      (!effectiveGameAccess.gameArenaAllowed ||
        (activeModeKey !== null && !enabledGameModes[activeModeKey]));

    if (forceCloseTriggered || activeModeBlocked) {
      if (blitzTimerRef.current !== null) {
        window.clearInterval(blitzTimerRef.current);
        blitzTimerRef.current = null;
      }
      if (phase !== 'HUB') {
        setPhase('HUB');
        setSummaryData(null);
        setRevealed(null);
        setToastMessage(
          forceCloseSignal?.reason ||
            effectiveGameAccess.blockReasonTh ||
            'ผู้ดูแลระบบปิดโหมดเกมนี้ทันที'
        );
      }
    }
  }, [
    effectiveGameAccess.blockReasonTh,
    effectiveGameAccess.gameArenaAllowed,
    enabledGameModes,
    forceCloseSignal?.reason,
    forceCloseSignal?.seq,
    phase,
  ]);

  // If Admin disables the currently viewed game mode tab, seamlessly switch to the first enabled mode (or quests)
  useEffect(() => {
    const isPlayableTab = (GAME_MODE_TOGGLE_KEYS as readonly string[]).includes(hubTab);
    if (!isPlayableTab) return;
    if (enabledGameModes[hubTab as GameModeToggleKey]) return;
    const firstEnabled = GAME_MODE_TOGGLE_KEYS.find((k) => enabledGameModes[k]);
    setHubTab(firstEnabled ?? 'quests');
  }, [enabledGameModes, hubTab]);

  const commitProfile = useCallback(
    (updater: (prev: GameArenaProfile) => GameArenaProfile) => {
      setProfile((prev) => {
        const next = saveArenaProfile(userId, updater(prev));
        onProfileChange?.(next);
        return next;
      });
    },
    [userId, onProfileChange]
  );

  // Server wallet is the single coin source: after any grant/spend/sync,
  // overwrite the local profile copy so Arena, Dashboard and TopBar agree.
  useEffect(() => {
    const onWallet = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        | {
            wallet?: { coins: number; xp: number };
            grantedCoins?: number;
            grantedXp?: number;
            capNoticeTh?: string | null;
            breakdown?: CoinBreakdownItem[];
            kind?: string;
          }
        | undefined;
      if (!detail?.wallet) return;
      const walletCoins = Math.max(0, Math.round(detail.wallet.coins));
      if (profileRef.current.coins !== walletCoins) {
        commitProfile((prev) => ({ ...prev, coins: walletCoins }));
      }
      // Summary must show what actually entered the wallet (daily caps and
      // diminishing returns can grant less than the client-side estimate).
      if (detail.kind === 'game-run' && typeof detail.grantedCoins === 'number') {
        setSummaryData((prev) =>
          prev
            ? {
                ...prev,
                earnedCoins: detail.grantedCoins as number,
                earnedXp:
                  typeof detail.grantedXp === 'number' ? detail.grantedXp : prev.earnedXp,
                coinBreakdown: detail.breakdown
                  ? reconcileBreakdownToGranted(detail.breakdown, detail.grantedCoins as number)
                  : prev.coinBreakdown,
                antiGuessingNote: detail.capNoticeTh ?? prev.antiGuessingNote,
              }
            : prev
        );
        setLedgerRefreshKey((k) => k + 1);
      }
    };
    window.addEventListener('smart-m1:wallet-updated', onWallet);
    return () => window.removeEventListener('smart-m1:wallet-updated', onWallet);
  }, [commitProfile]);

  // Sync any server-issued Admin coin reset/reconciliation so abnormal coins are removed on the student device
  useEffect(() => {
    let cancelled = false;
    const syncPendingCoinReset = async () => {
      try {
        const res = await fetchMyGameLedger();
        const adj = res?.pendingCoinAdjustment;
        if (cancelled || !adj || adj.status !== 'PENDING') return;

        const bangkokToday = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Bangkok',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());

        commitProfile((prev) => ({
          ...prev,
          coins: Math.max(0, Math.round(adj.targetCoins)),
          lastDailyChestDate: adj.lockChestsToday ? bangkokToday : prev.lastDailyChestDate,
          dailyChestOpensToday: adj.lockChestsToday
            ? MAX_DAILY_CHEST_OPENS
            : prev.dailyChestOpensToday,
        }));

        appendLocalCoinLedger(userId, {
          sourceType: 'admin_reset',
          sourceLabel: 'ผู้ดูแลระบบปรับปรุงยอดเหรียญ',
          deltaCoins: adj.deltaCoins,
          deltaXp: 0,
          balanceAfter: Math.max(0, Math.round(adj.targetCoins)),
          detail: adj.reason || 'ปรับสมดุลเหรียญตามสถิติการเล่นจริง',
          breakdown: [
            { label: 'ยอดเหรียญเดิม', coins: adj.previousCoins },
            { label: 'ส่วนต่างที่ปรับปรุง', coins: adj.deltaCoins },
          ],
        });

        setAppliedResetNotice(adj);
        setLedgerRefreshKey((k) => k + 1);
        await ackPendingCoinAdjustment(adj.id);
      } catch {
        // Offline or unauthenticated — skip silently
      }
    };
    void syncPendingCoinReset();
    return () => {
      cancelled = true;
    };
  }, [commitProfile, userId]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const triggerConfetti = useCallback(() => {
    setConfettiKey((k) => k + 1);
  }, []);

  const handleClaimPersonalGoalReward = useCallback(async () => {
    if (claimingGoalReward || !goalEvaluation.missionCanClaimReward) return;
    setClaimingGoalReward(true);
    try {
      const res = await claimMyGameGoalReward();
      if (res.progress) {
        setServerGoalProgress(res.progress);
      }
      if (!res.alreadyClaimed && res.coinsAwarded > 0) {
        let nextBalance = profileRef.current.coins + res.coinsAwarded;
        commitProfile((prev) => {
          nextBalance = prev.coins + res.coinsAwarded;
          return {
            ...prev,
            coins: nextBalance,
          };
        });
        appendLocalCoinLedger(userId, {
          sourceType: 'game_goal_bonus',
          sourceLabel: 'โบนัสเป้าหมายเกมรายวัน',
          deltaCoins: res.coinsAwarded,
          deltaXp: 0,
          balanceAfter: nextBalance,
          detail: `พิชิตเป้าหมายเกมรายวัน ${mergedGoalProgress.qualifyingGoalRoundsToday}/${activeGameGoal.targetRounds} รอบ (แม่น ≥ ${activeGameGoal.targetMinAccuracyPct}%)`,
          breakdown: [{ label: 'โบนัสพิชิตเป้าหมายเกมรายวัน', coins: res.coinsAwarded }],
        });
        setLedgerRefreshKey((k) => k + 1);
        playVictoryFanfare();
        triggerConfetti();
        setToastMessage(
          `ยอดเยี่ยม! รับโบนัสพิชิตเป้าหมายเกมรายวัน +${res.coinsAwarded} เหรียญเรียบร้อยแล้ว`
        );
      } else {
        setToastMessage('คุณได้รับเหรียญโบนัสเป้าหมายวันนี้ไปแล้วครับ');
      }
    } catch (err) {
      setToastMessage(err instanceof Error ? err.message : 'รับเหรียญโบนัสเป้าหมายไม่สำเร็จ');
    } finally {
      setClaimingGoalReward(false);
    }
  }, [
    activeGameGoal.targetMinAccuracyPct,
    activeGameGoal.targetRounds,
    claimingGoalReward,
    commitProfile,
    goalEvaluation.missionCanClaimReward,
    mergedGoalProgress.qualifyingGoalRoundsToday,
    triggerConfetti,
    userId,
  ]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
    if (next) playCoinCollect();
  };

  const levelInfo = useMemo(() => getLevelInfo(profile.xp), [profile.xp]);
  const petEvo = useMemo(() => getPetEvolution(profile.xp), [profile.xp]);
  const chestQuota = useMemo(() => getDailyChestQuota(profile), [profile]);
  const freeDailyChestReady = chestQuota.freeAvailable;
  const unclaimedQuestCount = useMemo(
    () =>
      profile.dailyQuestDate === getBangkokDateKey()
        ? profile.dailyQuests.filter((q) => !q.claimed && q.progress >= q.target).length
        : 0,
    [profile.dailyQuests, profile.dailyQuestDate]
  );

  const currentQuestion = questions[qIndex] ?? null;

  // Boss Battle Reading Lock (skipped in Speed Blitz 60s)
  useEffect(() => {
    if (phase !== 'BOSS_BATTLE' || revealed || !currentQuestion) {
      bossReadingLockUntilMsRef.current = 0;
      setBossReadingLockSec(0);
      return;
    }
    questionStartMsRef.current = Date.now();
    const lockMs = computeReadingLockMs(currentQuestion.question, antiGuessingPolicy);
    if (lockMs > 0) {
      bossReadingLockUntilMsRef.current = Date.now() + lockMs;
      setBossReadingLockSec(Math.ceil(lockMs / 1000));
    } else {
      bossReadingLockUntilMsRef.current = 0;
      setBossReadingLockSec(0);
    }
  }, [phase, qIndex, revealed, currentQuestion, antiGuessingPolicy]);

  // Unified 250ms ticker for Boss Battle anti-guessing countdowns
  useEffect(() => {
    if (bossReadingLockSec <= 0 && bossWrongCooldownSec <= 0 && bossSpamCooldownSec <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      const rLeft = Math.max(0, Math.ceil((bossReadingLockUntilMsRef.current - now) / 1000));
      const wLeft = Math.max(0, Math.ceil((bossWrongCooldownUntilMsRef.current - now) / 1000));
      const sLeft = Math.max(0, Math.ceil((bossSpamCooldownUntilMsRef.current - now) / 1000));
      setBossReadingLockSec((p) => (p === rLeft ? p : rLeft));
      setBossWrongCooldownSec((p) => (p === wLeft ? p : wLeft));
      setBossSpamCooldownSec((p) => (p === sLeft ? p : sLeft));
      if (sLeft === 0) setBossSpamNotice((p) => (p ? null : p));
    }, 250);
    return () => window.clearInterval(timer);
  }, [bossReadingLockSec, bossWrongCooldownSec, bossSpamCooldownSec]);

  const applyRunCoinAccuracyGate = useCallback(
    (params: {
      rawBonusCoins: number;
      rawEvoBonus: number;
      correctCount: number;
      answeredCount: number;
      spamFlags?: number;
      extraRunCoins?: number;
      sourceType?: string;
    }) => {
      const totalRawBonus = params.rawBonusCoins + params.rawEvoBonus;
      const gate = evaluateCoinAccuracyGate({
        coins: totalRawBonus,
        correctCount: params.correctCount,
        answeredCount: params.answeredCount,
        policy: antiGuessingPolicyRef.current,
        spamFlags: params.spamFlags ?? 0,
      });
      let gatedBonusCoins = gate.blocked ? gate.finalCoins : params.rawBonusCoins;
      let gatedEvoBonus = gate.blocked ? 0 : params.rawEvoBonus;
      let gatedExtraCoins = params.extraRunCoins ?? 0;
      let totalCoins = gatedExtraCoins + gatedBonusCoins + gatedEvoBonus;
      // Per-run cap (incl. pet bonus) identical to server: shown == granted.
      let cappedNote: string | null = null;
      if (params.sourceType) {
        const clamped = clampGameReward(params.sourceType, totalCoins, 0);
        if (clamped.capped) {
          let overflow = totalCoins - clamped.coins;
          const cutBonus = Math.min(gatedBonusCoins, overflow);
          gatedBonusCoins -= cutBonus; overflow -= cutBonus;
          const cutEvo = Math.min(gatedEvoBonus, overflow);
          gatedEvoBonus -= cutEvo; overflow -= cutEvo;
          // Overflow beyond bonus+pet must also cut the in-run coins in the
          // breakdown, otherwise sub-items sum to more than the total
          // (244 run coins + 45 + 12 shown against a capped total).
          const cutExtra = Math.min(gatedExtraCoins, overflow);
          gatedExtraCoins -= cutExtra; overflow -= cutExtra;
          totalCoins = clamped.coins;
          cappedNote = clamped.noticeTh;
        }
      }
      return {
        gatedBonusCoins,
        gatedEvoBonus,
        gatedExtraCoins,
        totalCoins,
        blocked: gate.blocked,
        reasonTh: gate.blocked ? gate.reasonTh : cappedNote,
        cappedNote,
      };
    },
    []
  );

  const stopBlitzTimer = useCallback(() => {
    if (blitzTimerRef.current !== null) {
      window.clearInterval(blitzTimerRef.current);
      blitzTimerRef.current = null;
    }
  }, []);

  const finishSpeedBlitz = useCallback(() => {
    if (blitzFinishedRef.current) return;
    blitzFinishedRef.current = true;
    stopBlitzTimer();
    const finalCorrect = correctRef.current;
    const finalAnswered = answeredRef.current;
    const finalCombo = maxComboRef.current;
    const rawBonusCoins = finalCorrect >= 5 ? 45 : 20;
    const bonusXp = finalCorrect >= 5 ? 60 : 25;

    if (finalCorrect >= 5) {
      playVictoryFanfare();
      triggerConfetti();
    } else {
      playCoinCollect();
    }

    const activeSec = Math.max(5, Math.round((Date.now() - runStartMsRef.current) / 1000));
    const prevEvo = getPetEvolution(profileRef.current.xp);
    const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
    const gate = applyRunCoinAccuracyGate({
        sourceType: 'speed_blitz',
      rawBonusCoins,
      rawEvoBonus: rawEvoCoinBonus,
      correctCount: finalCorrect,
      answeredCount: finalAnswered,
      extraRunCoins: runCoinsRef.current,
    });
    const bonusCoins = gate.gatedBonusCoins;
    const evoCoinBonus = gate.gatedEvoBonus;
    const totalCoins = gate.totalCoins;
    const totalXp = clampGameReward('speed_blitz', 0, runXpRef.current + bonusXp).xp;
    const accuracy = finalAnswered > 0 ? Math.round((finalCorrect / finalAnswered) * 100) : 0;

    const coinBreakdown: CoinBreakdownItem[] = [];
    if (runCoinsRef.current > 0) {
      coinBreakdown.push({ label: `ตอบถูกระหว่าง 60 วิ (${finalCorrect} ข้อ)`, coins: runCoinsRef.current });
    }
    // Show raw sub-items; reconcile below adds the labelled cap cut so the
    // list sums to the granted total (244+45+12 capped -> adjustment line).
    const shownBonusCoins = gate.blocked ? bonusCoins : rawBonusCoins;
    const shownEvoCoins = gate.blocked ? evoCoinBonus : rawEvoCoinBonus;
    if (shownBonusCoins > 0) {
      coinBreakdown.push({
        label: finalCorrect >= 5 ? 'โบนัสผ่านเกณฑ์ Speed Blitz' : 'โบนัสจบรอบ Speed Blitz',
        coins: shownBonusCoins,
      });
    }
    if (shownEvoCoins > 0) {
      coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: shownEvoCoins });
    }
    if (gate.reasonTh && !gate.cappedNote) {
      coinBreakdown.push({ label: gate.reasonTh, coins: 0 });
    }
    // Raw sub-items (e.g. 244+45+12) must sum to the capped total that
    // enters the wallet; the cap cut is its own labelled line.
    const reconciled = reconcileBreakdownToGranted(
      coinBreakdown,
      totalCoins,
      gate.cappedNote ? `ตัดตาม${gate.cappedNote}` : null
    );
    coinBreakdown.length = 0;
    coinBreakdown.push(...reconciled);

    let updatedProfileSnap: GameArenaProfile | null = null;
    commitProfile((prev) => {
      const next = applyArenaRunCompletion(prev, {
        kind: 'blitz_finish',
        bonusCoins: totalCoins,
        bonusXp: totalXp,
        blitzScore: finalCorrect,
      });
      updatedProfileSnap = next;
      return next;
    });

    const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + bonusCoins + evoCoinBonus;
    appendLocalCoinLedger(userId, {
      sourceType: 'speed_blitz',
      sourceLabel: 'Speed Blitz 60 วินาที',
      deltaCoins: totalCoins,
      deltaXp: totalXp,
      balanceAfter: finalBalance,
      detail: `ตอบถูก ${finalCorrect}/${finalAnswered} ข้อ · คอมโบสูงสุด x${finalCombo}`,
      breakdown: coinBreakdown,
    });
    setLedgerRefreshKey((k) => k + 1);

    if (sessionId && !isOfflineRun) {
      submitSecureExamSession(sessionId, { elapsedSec: activeSec }).catch(() => {});
    }

    void logUserGameRun({
      gameMode: 'speed_blitz',
      title: 'Speed Blitz 60 วินาที',
      subjectFilter: blitzSubject,
      victory: finalCorrect >= 5,
      score: finalCorrect,
      totalItems: Math.max(finalAnswered, finalCorrect),
      accuracy,
      maxCombo: finalCombo,
      activeSec,
      coinsEarned: totalCoins,
      xpEarned: totalXp,
      coinBreakdown,
      balanceAfter: finalBalance,
      meta: gate.blocked ? { antiGuessingCoinGate: true } : undefined,
      gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
    });
    window.setTimeout(() => {
      void captureAndUploadScreenSnapshot({
        moduleKey: 'game_arena',
        screenLabel: 'สรุปผล Speed Blitz 60 วินาที',
        activityState: 'IN_GAME',
        triggerReason: 'game_complete',
      });
    }, 600);

    setSummaryData({
      mode: 'blitz',
      titleTh: 'Speed Blitz 60 วินาที',
      victory: finalCorrect >= 5,
      correctCount: finalCorrect,
      totalAnswered: finalAnswered,
      maxCombo: finalCombo,
      earnedCoins: totalCoins,
      earnedXp: totalXp,
      coinBreakdown,
      antiGuessingNote: gate.reasonTh,
      blitzSubject,
    });
    setPhase('SUMMARY');
  }, [applyRunCoinAccuracyGate, blitzSubject, buildCompactProfileSnapshot, commitProfile, isOfflineRun, sessionId, stopBlitzTimer, triggerConfetti, userId]);

  // Speed Blitz countdown loop
  useEffect(() => {
    if (phase !== 'SPEED_BLITZ') {
      stopBlitzTimer();
      return;
    }
    blitzTimerRef.current = window.setInterval(() => {
      setBlitzTimeLeft((prev) => {
        if (prev <= 1) {
          window.setTimeout(() => finishSpeedBlitz(), 0);
          return 0;
        }
        if (prev <= 11) {
          playTickUrgent();
        }
        return prev - 1;
      });
    }, 1000);

    return () => stopBlitzTimer();
  }, [phase, stopBlitzTimer, finishSpeedBlitz]);

  const buildOfflineFallbackQuestions = useCallback(
    (subject: SubjectKey | 'all', count: number): Question[] => {
      const gradeFiltered = gradePacing.strictGradePool
        ? OFFLINE_PRACTICE_POOL.filter((q) => q.gradeLevel === currentGrade)
        : OFFLINE_PRACTICE_POOL;
      const baseGradePool = gradeFiltered.length >= 4 ? gradeFiltered : OFFLINE_PRACTICE_POOL;
      const filtered =
        subject === 'all'
          ? baseGradePool
          : baseGradePool.filter((q) => q.subject === subject);
      const pool = filtered.length >= 4 ? filtered : baseGradePool;
      const drawn = drawNonRepeatingItems({
        userId,
        modeKey: 'arena_offline_mcq',
        deckKey: `${currentGrade}_${subject}`,
        pool,
        getId: (q) => q.id,
        count: Math.min(count, pool.length),
      });
      return drawn.items.map((q) => {
        if (!Array.isArray(q.choices) || q.choices.length !== 4 || q.correctIndex === undefined) {
          return q;
        }
        const permuted = permuteFourOptions(
          q.choices,
          q.correctIndex as 0 | 1 | 2 | 3,
          drawn.getLastChoiceSlot(q.id)
        );
        markQuestionCompletedInDeck({
          userId,
          modeKey: 'arena_offline_mcq',
          deckKey: `${currentGrade}_${subject}`,
          questionId: q.id,
          poolSize: pool.length,
          displayedCorrectIndex: permuted.correctIndex,
        });
        return {
          ...q,
          choices: permuted.options,
          correctIndex: permuted.correctIndex,
        };
      });
    },
    [currentGrade, gradePacing.strictGradePool, userId]
  );

  const startBossBattle = useCallback(
    async (boss: ArenaBossConfig) => {
      setLoadingRun(true);
      setLoadingBossId(boss.id);
      setLoadError(null);
      setRevealed(null);
      setEliminatedIndices([]);
      setHintRevealed(false);
      setFloatingCallout(null);
      setActiveBoss(boss);
      setBossHp(boss.maxHp);
      setHearts(effectiveMaxHearts);
      setCombo(0);
      setMaxCombo(0);
      setCorrectCount(0);
      setAnsweredCount(0);
      setRunCoins(0);
      setRunXp(0);
      setQIndex(0);
      bossReadingLockUntilMsRef.current = 0;
      bossWrongCooldownUntilMsRef.current = 0;
      bossSpamCooldownUntilMsRef.current = 0;
      bossRecentChoicesRef.current = [];
      bossRecentTimesRef.current = [];
      bossSpamFlagsRef.current = 0;
      bossFinishedRef.current = false;
      setBossReadingLockSec(0);
      setBossWrongCooldownSec(0);
      setBossSpamCooldownSec(0);
      setBossSpamNotice(null);
      runStartMsRef.current = Date.now();
      questionStartMsRef.current = Date.now();

      try {
        const res = await createSecureExamSession({
          mode: 'practice',
          title: `Boss Battle: ${boss.nameTh}`,
          subject: boss.subject,
          subjects: boss.subjects,
          gradeLevel: gradePacing.strictGradePool ? currentGrade : (boss.gradeLevel ?? currentGrade),
          sourceTag: gradePacing.strictGradePool ? undefined : boss.sourceTag,
          count: boss.questionCount,
          shortfallResolution: 'include_review_repeats',
        });
        const mcqOnly = res.questions.filter(
          (q) => Array.isArray(q.choices) && q.choices.length === 4
        );
        if (mcqOnly.length === 0) {
          throw new Error('ไม่พบข้อสอบปรนัยในชุดนี้');
        }
        setSessionId(res.session.id);
        setIsOfflineRun(false);
        setQuestions(mcqOnly);
        playPowerUpSound();
        setPhase('BOSS_BATTLE');
      } catch {
        const fallback = buildOfflineFallbackQuestions(boss.subject, boss.questionCount);
        setSessionId(null);
        setIsOfflineRun(true);
        setQuestions(fallback);
        playPowerUpSound();
        setPhase('BOSS_BATTLE');
      } finally {
        setLoadingRun(false);
        setLoadingBossId(null);
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'GAME_STARTED',
          moduleKey: 'game_arena',
          screenLabel: `Boss Battle: ${boss.nameTh}`,
          activityState: 'IN_GAME',
          title: `เริ่มเล่นดวลบอส: ${boss.nameTh}`,
          detail: `วิชา ${boss.subject} · ระดับ ${GRADE_LEVEL_LABELS[currentGrade]} · เป้าหมาย ${boss.questionCount} ข้อ`,
        });
        window.setTimeout(() => {
          void captureAndUploadScreenSnapshot({
            moduleKey: 'game_arena',
            screenLabel: `Boss Battle: ${boss.nameTh}`,
            activityState: 'IN_GAME',
            triggerReason: 'game_start',
          });
        }, 900);
      }
    },
    [buildOfflineFallbackQuestions, currentGrade, effectiveMaxHearts, gradePacing.strictGradePool]
  );

  const startSpeedBlitz = useCallback(
    async (target: SubjectKey | 'all' | 'onet') => {
      setLoadingRun(true);
      setLoadError(null);
      setRevealed(null);
      setEliminatedIndices([]);
      setHintRevealed(false);
      setFloatingCallout(null);
      setBlitzSubject(target);
      blitzFinishedRef.current = false;
      setBlitzTimeLeft(effectiveBlitzSeconds);
      setCombo(0);
      setMaxCombo(0);
      setCorrectCount(0);
      setAnsweredCount(0);
      setRunCoins(0);
      setRunXp(0);
      setQIndex(0);
      runStartMsRef.current = Date.now();
      questionStartMsRef.current = Date.now();

      try {
        const isOnet = target === 'onet';
        const res = await createSecureExamSession({
          mode: 'practice',
          title:
            isOnet && !gradePacing.strictGradePool
              ? 'Speed Blitz: O-NET ป.6'
              : `Speed Blitz (${GRADE_LEVEL_LABELS[currentGrade]}): ${target}`,
          subject: isOnet ? 'all' : target,
          subjects: isOnet ? ['math', 'thai', 'science', 'english'] : undefined,
          gradeLevel: gradePacing.strictGradePool ? currentGrade : isOnet ? 'P6' : currentGrade,
          sourceTag: !gradePacing.strictGradePool && isOnet ? 'ONET_P6_BLUEPRINT_80' : undefined,
          count: 25,
          shortfallResolution: 'include_review_repeats',
        });
        const mcqOnly = res.questions.filter(
          (q) => Array.isArray(q.choices) && q.choices.length === 4
        );
        if (mcqOnly.length === 0) {
          throw new Error('ไม่พบข้อสอบสำหรับโหมดสายฟ้า');
        }
        setSessionId(res.session.id);
        setIsOfflineRun(false);
        setQuestions(mcqOnly);
        playPowerUpSound();
        setPhase('SPEED_BLITZ');
      } catch {
        const fallback = buildOfflineFallbackQuestions(target === 'onet' ? 'all' : target, 20);
        setSessionId(null);
        setIsOfflineRun(true);
        setQuestions(fallback);
        playPowerUpSound();
        setPhase('SPEED_BLITZ');
      } finally {
        setLoadingRun(false);
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'GAME_STARTED',
          moduleKey: 'game_arena',
          screenLabel: `Speed Blitz (${target})`,
          activityState: 'IN_GAME',
          title: `เริ่มเล่น Speed Blitz ${effectiveBlitzSeconds} วิ (${target})`,
          detail: `เริ่มโหมดตอบไวจับเวลา ${effectiveBlitzSeconds} วินาที · ระดับ ${GRADE_LEVEL_LABELS[currentGrade]}`,
        });
        window.setTimeout(() => {
          void captureAndUploadScreenSnapshot({
            moduleKey: 'game_arena',
            screenLabel: `Speed Blitz (${target})`,
            activityState: 'IN_GAME',
            triggerReason: 'game_start',
          });
        }, 900);
      }
    },
    [buildOfflineFallbackQuestions, currentGrade, effectiveBlitzSeconds, gradePacing.strictGradePool]
  );

  const concludeBossRun = useCallback(
    (victory: boolean, boss: ArenaBossConfig) => {
      if (bossFinishedRef.current) return;
      bossFinishedRef.current = true;
      const rawBonusCoins = victory ? boss.rewardCoins : Math.round(boss.rewardCoins * 0.25);
      const bonusXp = victory ? boss.rewardXp : Math.round(boss.rewardXp * 0.35);
      const starsEarned: 1 | 2 | 3 = hearts >= 3 ? 3 : hearts === 2 ? 2 : 1;

      if (victory) {
        playVictoryFanfare();
        triggerConfetti();
      } else {
        playWrongBuzz();
      }

      const realElapsedSec = Math.max(5, Math.round((Date.now() - runStartMsRef.current) / 1000));
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = victory ? (prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0) : 0;
      const finalCorrect = correctRef.current;
      const finalAnswered = answeredRef.current;
      const gate = applyRunCoinAccuracyGate({
        sourceType: 'boss_battle',
        rawBonusCoins,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: finalCorrect,
        answeredCount: finalAnswered,
        spamFlags: bossSpamFlagsRef.current,
        extraRunCoins: runCoinsRef.current,
      });
      const bonusCoins = gate.gatedBonusCoins;
      const evoCoinBonus = gate.gatedEvoBonus;
      const totalCoins = gate.totalCoins;
      const totalXp = clampGameReward('boss_battle', 0, runXpRef.current + bonusXp).xp;
      const accuracy = finalAnswered > 0 ? Math.round((finalCorrect / finalAnswered) * 100) : 0;

      const coinBreakdown: CoinBreakdownItem[] = [];
      if (runCoinsRef.current > 0) {
        coinBreakdown.push({ label: `โจมตีตอบถูก (${finalCorrect} ข้อ)`, coins: runCoinsRef.current });
      }
      const shownBonusCoins = gate.blocked ? bonusCoins : rawBonusCoins;
      const shownEvoCoins = gate.blocked ? evoCoinBonus : rawEvoCoinBonus;
      if (shownBonusCoins > 0) {
        coinBreakdown.push({
          label: victory ? `โบนัสพิชิตบอส ${boss.nameTh}` : 'โบนัสปลอบใจนักสู้',
          coins: shownBonusCoins,
        });
      }
      if (shownEvoCoins > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: shownEvoCoins });
      }
      if (gate.reasonTh && !gate.cappedNote) {
        coinBreakdown.push({ label: gate.reasonTh, coins: 0 });
      }
      // Raw sub-items (e.g. 244+45+12) must sum to the capped total that
      // enters the wallet; the cap cut is its own labelled line.
      const reconciled = reconcileBreakdownToGranted(
        coinBreakdown,
        totalCoins,
        gate.cappedNote ? `ตัดตาม${gate.cappedNote}` : null
      );
      coinBreakdown.length = 0;
      coinBreakdown.push(...reconciled);

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: victory ? 'boss_victory' : 'boss_defeat',
          bossId: boss.id,
          bossStarsEarned: victory ? starsEarned : undefined,
          bonusCoins: totalCoins,
          bonusXp: totalXp,
        });
        updatedProfileSnap = next;
        return next;
      });

      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + bonusCoins + evoCoinBonus;
      appendLocalCoinLedger(userId, {
        sourceType: 'boss_battle',
        sourceLabel: `ดวลบอส: ${boss.nameTh}`,
        deltaCoins: totalCoins,
        deltaXp: totalXp,
        balanceAfter: finalBalance,
        detail: `${victory ? `ชนะ ${starsEarned} ดาว` : 'จบรอบ'} · ถูก ${finalCorrect}/${finalAnswered} ข้อ`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      if (sessionId && !isOfflineRun) {
        submitSecureExamSession(sessionId, { elapsedSec: realElapsedSec }).catch(() => {});
      }

      void logUserGameRun({
        gameMode: 'boss_battle',
        title: boss.nameTh,
        subjectFilter: boss.subject,
        victory,
        score: finalCorrect,
        totalItems: Math.max(finalAnswered, finalCorrect),
        accuracy,
        maxCombo: maxComboRef.current,
        starsEarned: victory ? starsEarned : 0,
        activeSec: realElapsedSec,
        coinsEarned: totalCoins,
        xpEarned: totalXp,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          bossId: boss.id,
          heartsRemaining: hearts,
          ...(gate.blocked ? { antiGuessingCoinGate: true } : {}),
          ...(bossSpamFlagsRef.current > 0 ? { antiGuessingSpamFlags: bossSpamFlagsRef.current } : {}),
        },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลดวลบอส: ${boss.nameTh}`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);

      setSummaryData({
        mode: 'boss',
        titleTh: boss.nameTh,
        victory,
        correctCount: finalCorrect,
        totalAnswered: finalAnswered,
        maxCombo: maxComboRef.current,
        earnedCoins: totalCoins,
        earnedXp: totalXp,
        coinBreakdown,
        antiGuessingNote: gate.reasonTh,
        bossConfig: boss,
      });
      setPhase('SUMMARY');
    },
    [applyRunCoinAccuracyGate, buildCompactProfileSnapshot, commitProfile, hearts, isOfflineRun, sessionId, triggerConfetti, userId]
  );

  const handleSelectChoice = useCallback(
    async (choiceIdx: number) => {
      if (!currentQuestion || submittingAnswer || revealed) return;
      if (eliminatedIndices.includes(choiceIdx)) return;
      if (phase === 'BOSS_BATTLE') {
        const nowMs = Date.now();
        if (bossReadingLockUntilMsRef.current > nowMs || bossSpamCooldownUntilMsRef.current > nowMs) {
          return;
        }
      }

      setSubmittingAnswer(true);
      try {
        let isCorrect = false;
        let correctIndex = 0;
        let explanation = currentQuestion.explanation ?? '';

        const qElapsedSec = Math.max(1, Math.round((Date.now() - questionStartMsRef.current) / 1000));
        const totalElapsedSec = Math.max(1, Math.round((Date.now() - runStartMsRef.current) / 1000));

        if (sessionId && !isOfflineRun) {
          const resp = await saveSecureExamAnswer(sessionId, {
            questionId: currentQuestion.id,
            selectedIndex: choiceIdx,
            timeSpentSec: qElapsedSec,
            elapsedSec: totalElapsedSec,
            currentIndex: qIndex,
            reveal: true,
          });
          isCorrect = Boolean(resp.revealed?.isCorrect);
          correctIndex = resp.revealed?.correctIndex ?? choiceIdx;
          explanation = resp.revealed?.explanation ?? explanation;
        } else {
          correctIndex = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
          isCorrect = choiceIdx === correctIndex;
        }

        let penalizedForSpam = false;
        if (phase === 'BOSS_BATTLE' && activeBoss) {
          const exactElapsedSec = Math.max(0.2, (Date.now() - questionStartMsRef.current) / 1000);
          bossRecentChoicesRef.current = [...bossRecentChoicesRef.current.slice(-4), choiceIdx];
          bossRecentTimesRef.current = [...bossRecentTimesRef.current.slice(-4), exactElapsedSec];
          const guessPattern = detectGuessPattern({
            recentChoiceIndices: bossRecentChoicesRef.current,
            recentElapsedSec: bossRecentTimesRef.current,
            policy: antiGuessingPolicyRef.current,
          });
          if (guessPattern.triggered && guessPattern.cooldownSec > 0) {
            penalizedForSpam = true;
            bossSpamFlagsRef.current += 1;
            bossSpamCooldownUntilMsRef.current = Date.now() + guessPattern.cooldownSec * 1000;
            setBossSpamCooldownSec(guessPattern.cooldownSec);
            setBossSpamNotice(guessPattern.messageTh);
            bossRecentChoicesRef.current = [];
            bossRecentTimesRef.current = [];
            void logUserActivityEvent({
              category: 'INTEGRITY',
              eventType: 'ANTI_GUESSING_GUARD',
              moduleKey: 'game_arena',
              screenLabel: `ดวลบอส: ${activeBoss.nameTh}`,
              activityState: 'IN_GAME',
              title: `ตรวจพบการเดาสุ่มในดวลบอส: ${activeBoss.nameTh}`,
              detail: guessPattern.messageTh ?? 'กดตอบเร็วหรือกดตัวเลือกซ้ำติดต่อกัน',
            });
          }
        }

        const nextCombo = isCorrect ? combo + 1 : 0;
        const nextMaxCombo = Math.max(maxCombo, nextCombo);
        const speedCrit = isCorrect && qElapsedSec <= 10;
        const isCrit = isCorrect && (nextCombo >= 3 || speedCrit);
        const gainCoins =
          isCorrect && !penalizedForSpam ? (nextCombo >= 3 ? 12 : 8) + (speedCrit ? 4 : 0) : 0;
        const gainXp = isCorrect ? (nextCombo >= 3 ? 18 : 12) + (speedCrit ? 4 : 0) : 2;

        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        setAnsweredCount((c) => c + 1);
        if (isCorrect) setCorrectCount((c) => c + 1);
        setRunCoins((c) => c + gainCoins);
        setRunXp((x) => x + gainXp);

        commitProfile((prev) =>
          applyArenaAnswerProgress(prev, { isCorrect, currentCombo: nextCombo, speedCrit })
        );

        if (phase === 'BOSS_BATTLE' && activeBoss) {
          const dmg = isCorrect
            ? (nextCombo >= 3 ? 28 : 16) + (speedCrit ? 6 : 0)
            : 0;
          if (isCorrect) {
            playBossHit(isCrit);
            setBossShaking(true);
            window.setTimeout(() => setBossShaking(false), 260);
            setFloatingCallout(
              penalizedForSpam
                ? `โจมตีสำเร็จ -${dmg} HP (งดเหรียญข้อนี้ชั่วคราวเพราะกดเร็ว/ซ้ำติดกัน)`
                : nextCombo >= 3
                ? `ท่าไม้ตาย COMBO x${nextCombo}! -${dmg} HP`
                : speedCrit
                ? `ตอบไวสายฟ้า (${qElapsedSec} วิ)! คริติคอล -${dmg} HP`
                : `โจมตีสำเร็จ! -${dmg} HP`
            );
            setBossHp((hp) => Math.max(0, hp - dmg));
          } else {
            playWrongBuzz();
            const coolMs = computeWrongReflectionMs(antiGuessingPolicyRef.current);
            if (coolMs > 0) {
              bossWrongCooldownUntilMsRef.current = Date.now() + coolMs;
              setBossWrongCooldownSec(Math.ceil(coolMs / 1000));
            }
            setFloatingCallout('บอสสวนกลับ! เสียหัวใจ 1 ดวง — อ่านเฉลยด้านล่างได้เลย');
            setHearts((h) => Math.max(0, h - 1));
          }

          setRevealed({
            selectedIndex: choiceIdx,
            correctIndex,
            isCorrect,
            explanation,
            damageDealt: dmg,
            isCrit,
          });
        } else if (phase === 'SPEED_BLITZ') {
          if (isCorrect) {
            playCorrectChime(nextCombo);
            if (nextCombo > 0 && nextCombo % 3 === 0) {
              setBlitzTimeLeft((t) => t + 5);
              setFloatingCallout(`COMBO x${nextCombo}! โบนัสเวลา +5 วินาที`);
            } else {
              setFloatingCallout(`ถูก! +${gainCoins} เหรียญ`);
            }
          } else {
            playWrongBuzz();
            setFloatingCallout('ยังไม่ถูก ลุยข้อต่อไปเลย!');
          }

          setRevealed({
            selectedIndex: choiceIdx,
            correctIndex,
            isCorrect,
            explanation,
          });

          // In Speed Blitz, auto-advance smoothly after a brief flash so pace stays thrilling
          window.setTimeout(() => {
            setRevealed(null);
            setEliminatedIndices([]);
            setHintRevealed(false);
            setQIndex((idx) => {
              if (idx + 1 >= questions.length) {
                finishSpeedBlitz();
                return idx;
              }
              return idx + 1;
            });
          }, isCorrect ? 420 : 950);
        }
      } catch {
        setLoadError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองอีกครั้ง');
      } finally {
        setSubmittingAnswer(false);
      }
    },
    [
      activeBoss,
      answeredCount,
      combo,
      commitProfile,
      currentQuestion,
      eliminatedIndices,
      finishSpeedBlitz,
      isOfflineRun,
      maxCombo,
      phase,
      qIndex,
      questions.length,
      revealed,
      sessionId,
      submittingAnswer,
    ]
  );

  const handleNextBossQuestion = useCallback(() => {
    if (!activeBoss) return;
    if (bossWrongCooldownUntilMsRef.current > Date.now()) return;
    bossWrongCooldownUntilMsRef.current = 0;
    setBossWrongCooldownSec(0);
    if (bossHp <= 0) {
      concludeBossRun(true, activeBoss);
      return;
    }
    if (hearts <= 0) {
      concludeBossRun(false, activeBoss);
      return;
    }
    if (qIndex + 1 >= questions.length) {
      // Ran out of questions — victory if dealt >= 65% HP damage
      concludeBossRun(bossHp <= activeBoss.maxHp * 0.35, activeBoss);
      return;
    }
    setRevealed(null);
    setEliminatedIndices([]);
    setHintRevealed(false);
    setFloatingCallout(null);
    questionStartMsRef.current = Date.now();
    setQIndex((i) => i + 1);
  }, [activeBoss, bossHp, concludeBossRun, hearts, qIndex, questions.length]);

  // Keyboard shortcuts (1-4 to pick choice, Enter for next in Boss Battle)
  useEffect(() => {
    if (phase !== 'BOSS_BATTLE' && phase !== 'SPEED_BLITZ') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleSelectChoice(Number(e.key) - 1);
      } else if (phase === 'BOSS_BATTLE' && revealed && e.key === 'Enter') {
        e.preventDefault();
        handleNextBossQuestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, revealed, handleSelectChoice, handleNextBossQuestion]);

  const handleUsePowerUp = async (key: PowerUpKey) => {
    if (!currentQuestion || revealed) return;
    if ((profile.powerUps[key] ?? 0) <= 0) {
      showToast('ไอเท็มหมดแล้ว ซื้อเติมได้ในร้านค้าคู่หูด้วยเหรียญครับ');
      return;
    }

    if (key === 'fiftyFifty') {
      if (eliminatedIndices.length > 0) return;
      try {
        let eliminated: number[] = [];
        if (sessionId && !isOfflineRun) {
          const res = await requestPracticeLifeline5050(sessionId, currentQuestion.id);
          eliminated = res.eliminatedIndices;
        } else {
          const correctIdx =
            typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
          const wrongs = [0, 1, 2, 3].filter((i) => i !== correctIdx);
          eliminated = wrongs.slice(0, 2);
        }
        setEliminatedIndices(eliminated);
        commitProfile((prev) => ({
          ...prev,
          powerUps: { ...prev.powerUps, fiftyFifty: Math.max(0, prev.powerUps.fiftyFifty - 1) },
        }));
        playPowerUpSound();
        setFloatingCallout('ใช้ 50:50 สำเร็จ! ตัดตัวเลือกที่ผิดออก 2 ข้อแล้ว');
      } catch {
        showToast('ไม่สามารถใช้ 50:50 กับข้อนี้ได้');
      }
      return;
    }

    if (key === 'heartTimeBoost') {
      if (phase === 'BOSS_BATTLE') {
        if (hearts >= effectiveMaxHearts) {
          showToast('หัวใจเต็มอยู่แล้ว เก็บไว้ใช้ตอนหัวใจลดดีกว่าครับ');
          return;
        }
        setHearts((h) => Math.min(effectiveMaxHearts, h + 1));
        setFloatingCallout('ฟื้นพลังหัวใจ +1 ดวง!');
      } else if (phase === 'SPEED_BLITZ') {
        setBlitzTimeLeft((t) => t + 15);
        setFloatingCallout('เพิ่มเวลา +15 วินาที!');
      }
      commitProfile((prev) => ({
        ...prev,
        powerUps: {
          ...prev.powerUps,
          heartTimeBoost: Math.max(0, prev.powerUps.heartTimeBoost - 1),
        },
      }));
      playPowerUpSound();
      return;
    }

    if (key === 'hintRadar') {
      if (hintRevealed) return;
      setHintRevealed(true);
      commitProfile((prev) => ({
        ...prev,
        powerUps: { ...prev.powerUps, hintRadar: Math.max(0, prev.powerUps.hintRadar - 1) },
      }));
      playPowerUpSound();
      setFloatingCallout('เปิดเรดาร์คำใบ้เรียบร้อย!');
    }
  };

  const handleClaimQuest = (questId: string) => {
    if (profile.dailyQuestDate !== getBangkokDateKey()) return;
    const target = profile.dailyQuests.find((q) => q.id === questId);
    if (!target || target.claimed || target.progress < target.target) return;
    playVictoryFanfare();
    triggerConfetti();
    const nextCoins = profile.coins + target.rewardCoins;
    commitProfile((prev) => {
      const cur = prev.dailyQuests.find((q) => q.id === questId);
      if (prev.dailyQuestDate !== getBangkokDateKey() || !cur || cur.claimed || cur.progress < cur.target) {
        return prev;
      }
      return {
        ...prev,
        coins: prev.coins + cur.rewardCoins,
        xp: prev.xp + cur.rewardXp,
        dailyQuests: prev.dailyQuests.map((q) => (q.id === questId ? { ...q, claimed: true } : q)),
      };
    });
    recordCoinTransaction({
      direction: 'EARN',
      sourceType: 'quest_claim',
      sourceLabel: `รางวัลภารกิจ: ${target.titleTh}`,
      deltaCoins: target.rewardCoins,
      deltaXp: target.rewardXp,
      balanceAfter: nextCoins,
      detail: `ทำครบ ${target.target}/${target.target}`,
      breakdown: [{ label: `สำเร็จภารกิจ ${target.titleTh}`, coins: target.rewardCoins }],
    });
    showToast(`รับกล่องรางวัล +${target.rewardCoins} เหรียญ และ +${target.rewardXp} XP แล้ว!`);
  };

  const handleBuyOrEquipAccessory = (accId: PetAccessoryId, costCoins: number) => {
    const owned = profile.ownedAccessories.includes(accId);
    if (owned) {
      playCoinCollect();
      commitProfile((prev) => ({
        ...prev,
        equippedAccessory: prev.equippedAccessory === accId ? null : accId,
      }));
      return;
    }
    if (profile.coins < costCoins) {
      showToast(`เหรียญยังไม่พอ (ขาดอีก ${costCoins - profile.coins} เหรียญ) ลุยปราบบอสสะสมเพิ่มเลย!`);
      return;
    }
    playVictoryFanfare();
    triggerConfetti();
    const accMeta = PET_ACCESSORIES.find((a) => a.id === accId);
    const nextCoins = profile.coins - costCoins;
    commitProfile((prev) => {
      if (prev.ownedAccessories.includes(accId) || prev.coins < costCoins) return prev;
      return {
        ...prev,
        coins: prev.coins - costCoins,
        ownedAccessories: [...prev.ownedAccessories, accId],
        equippedAccessory: accId,
        petMood: 'proud' as const,
      };
    });
    recordCoinTransaction({
      direction: 'SPEND',
      sourceType: 'shop_accessory',
      sourceLabel: `ซื้อเครื่องแต่งกาย: ${accMeta?.nameTh ?? accId}`,
      deltaCoins: -costCoins,
      deltaXp: 0,
      balanceAfter: nextCoins,
      detail: 'ปลดล็อกและสวมใส่ให้คู่หู',
      breakdown: [{ label: `ราคา ${accMeta?.nameTh ?? accId}`, coins: -costCoins }],
    });
    showToast('ซื้อและสวมใส่ไอเท็มให้คู่หูเรียบร้อยแล้ว!');
  };

  const handleBuyPowerUp = (key: PowerUpKey, costCoins: number, label: string) => {
    if (profile.coins < costCoins) {
      showToast(`เหรียญยังไม่พอสำหรับ ${label}`);
      return;
    }
    playCoinCollect();
    const nextCoins = profile.coins - costCoins;
    commitProfile((prev) => {
      if (prev.coins < costCoins) return prev;
      return {
        ...prev,
        coins: prev.coins - costCoins,
        powerUps: { ...prev.powerUps, [key]: (prev.powerUps[key] ?? 0) + 1 },
      };
    });
    recordCoinTransaction({
      direction: 'SPEND',
      sourceType: 'shop_powerup',
      sourceLabel: `ซื้อตัวช่วย: ${label}`,
      deltaCoins: -costCoins,
      deltaXp: 0,
      balanceAfter: nextCoins,
      detail: 'เพิ่มตัวช่วยในกระเป๋า +1 ชิ้น',
      breakdown: [{ label: `${label} ×1`, coins: -costCoins }],
    });
    showToast(`ซื้อ ${label} +1 ชิ้นเรียบร้อย!`);
  };

  const handleSavePetName = () => {
    const trimmed = petNameDraft.trim().slice(0, 24);
    if (!trimmed) return;
    commitProfile((prev) => ({ ...prev, petName: trimmed }));
    setEditingPetName(false);
    playCoinCollect();
  };

  const handlePetAction = (action: 'pet' | 'feed') => {
    const res = feedOrPlayWithPet(profile, action);
    if (!res.ok) {
      showToast(res.reason || 'เหรียญยังไม่พอครับ');
      return;
    }
    playPetHappy();
    commitProfile(() => res.nextProfile);
    if (action === 'feed') {
      recordCoinTransaction({
        direction: 'SPEND',
        sourceType: 'pet_feed',
        sourceLabel: `ให้ขนมปลาคู่หู (${profile.petName})`,
        deltaCoins: -25,
        deltaXp: 15,
        balanceAfter: res.nextProfile.coins,
        detail: 'รับบัฟ +25% XP รอบถัดไป + ความผูกพัน +30',
        breakdown: [{ label: 'ค่าขนมปลาคู่หู', coins: -25 }],
      });
    }
    void logUserActivityEvent({
      category: 'GAME',
      eventType: action === 'feed' ? 'PET_FEED' : 'PET_PLAY',
      moduleKey: 'game_arena',
      screenLabel: 'ดูแลคู่หูสัตว์เลี้ยง',
      activityState: 'IN_GAME',
      title: action === 'feed' ? `ให้ขนมปลา ${profile.petName}` : `ลูบหัวเล่นกับ ${profile.petName}`,
      detail: `ความผูกพัน ${res.nextProfile.petAffection}/100 · คงเหลือ ${res.nextProfile.coins} เหรียญ`,
    });
    if (action === 'feed') {
      showToast(`ให้ขนมปลา ${profile.petName} แล้ว! รับบัฟ +25% XP รอบถัดไป +15 XP`);
    } else {
      showToast(`${profile.petName} ดีใจมาก! ความผูกพันเพิ่มเป็น ${res.nextProfile.petAffection}/100`);
    }
  };

  const handleOpenTreasureChest = () => {
    const res = openArenaTreasureChest(profile);
    if (!res.ok || !res.reward) {
      showToast(res.reason || 'ไม่สามารถเปิดหีบสมบัติได้ในขณะนี้');
      return;
    }
    playChestOpen();
    if (res.reward.rarity !== 'common') {
      triggerConfetti();
    }
    commitProfile(() => res.nextProfile);
    setLastChestReward(res.reward);
    showToast(res.reward.titleTh);

    const paidCost = res.costPaid ?? 0;
    if (!res.usedFreeDaily && paidCost > 0) {
      recordCoinTransaction({
        direction: 'SPEND',
        sourceType: 'treasure_chest',
        sourceLabel: `เปิดหีบสมบัติเพิ่ม (ครั้งที่ ${res.nextProfile.dailyChestOpensToday}/${MAX_DAILY_CHEST_OPENS} วันนี้)`,
        deltaCoins: -paidCost,
        deltaXp: 0,
        balanceAfter: profile.coins - paidCost,
        detail: 'ใช้เหรียญเปิดหีบเพิ่มเติมในโควตาประจำวัน',
        breakdown: [{ label: 'ค่าเปิดหีบสมบัติเพิ่ม', coins: -paidCost }],
      });
    }
    if (res.reward.coinsAwarded > 0 || res.reward.xpAwarded > 0) {
      recordCoinTransaction({
        direction: 'EARN',
        sourceType: 'treasure_chest',
        sourceLabel: `รางวัลหีบสมบัติ: ${res.reward.titleTh}`,
        deltaCoins: res.reward.coinsAwarded,
        deltaXp: res.reward.xpAwarded,
        balanceAfter: res.nextProfile.coins,
        detail: `${res.usedFreeDaily ? 'หีบฟรีประจำวัน' : 'หีบเปิดเพิ่ม'} · ${res.reward.detailTh}`,
        breakdown:
          res.reward.coinsAwarded > 0
            ? [{ label: res.reward.titleTh, coins: res.reward.coinsAwarded }]
            : [],
      });
    }

    void logUserActivityEvent({
      category: 'GAME',
      eventType: 'TREASURE_CHEST_OPEN',
      moduleKey: 'game_arena',
      screenLabel: 'เปิดหีบสมบัติประจำวัน',
      activityState: 'IN_GAME',
      title: `เปิดหีบสมบัติได้: ${res.reward.titleTh}`,
      detail: `${res.usedFreeDaily ? 'ฟรีประจำวัน' : `จ่าย ${paidCost} เหรียญ`} · ครั้งที่ ${res.nextProfile.dailyChestOpensToday}/${MAX_DAILY_CHEST_OPENS} · คงเหลือ ${res.nextProfile.coins} เหรียญ`,
    });
  };

  const handleConsumePowerUpForTower = useCallback(
    (key: PowerUpKey): boolean => {
      if ((profile.powerUps[key] ?? 0) <= 0) {
        showToast('ไอเท็มหมดแล้ว ซื้อเติมได้ในร้านค้าคู่หูครับ');
        return false;
      }
      commitProfile((prev) => ({
        ...prev,
        powerUps: { ...prev.powerUps, [key]: Math.max(0, (prev.powerUps[key] ?? 0) - 1) },
      }));
      return true;
    },
    [commitProfile, profile.powerUps, showToast]
  );

  const handleTowerAnswerProgress = useCallback(
    (params: { isCorrect: boolean; currentCombo: number; speedCrit: boolean }) => {
      // Tower Climb pays all coins cleanly through the capped Tower Vault at run end (prevent double-counting!)
      commitProfile((prev) => applyArenaAnswerProgress(prev, { ...params, skipCoinGrant: true }));
    },
    [commitProfile]
  );

  const handleTowerFinish = useCallback(
    (summary: TowerRunSummary) => {
      if (summary.cashedOut || summary.floorsCleared >= 5) {
        triggerConfetti();
      }
      const cappedSummaryCoins = Math.min(100, Math.max(0, Math.round(summary.coinsEarned)));
      const cappedSummaryXp = Math.min(150, Math.max(0, Math.round(summary.xpEarned)));
      const towerEvo = getPetEvolution(profileRef.current.xp);
      const towerGate = applyRunCoinAccuracyGate({
        sourceType: 'tower_climb',
        rawBonusCoins: cappedSummaryCoins,
        rawEvoBonus:
          summary.floorsCleared > 0 ? (towerEvo.stage === 3 ? 12 : towerEvo.stage === 2 ? 5 : 0) : 0,
        correctCount: summary.correctCount,
        answeredCount: summary.totalAnswered,
        spamFlags: summary.spamFlags ?? 0,
      });
      const finalBonusCoins = towerGate.gatedBonusCoins + towerGate.gatedEvoBonus;
      const totalCoins = towerGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = [
        {
          label: `รางวัลหอคอย (ถึงชั้น ${summary.floorsCleared}${summary.cashedOut ? ' · ถอนปลอดภัย' : ''})`,
          coins: finalBonusCoins,
        },
      ];
      if (towerGate.reasonTh) {
        coinBreakdown.push({ label: towerGate.reasonTh, coins: 0 });
        showToast(towerGate.reasonTh);
      }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'tower_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: cappedSummaryXp,
          towerFloor: summary.floorsCleared,
          maxComboInRun: summary.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'tower_climb',
        sourceLabel: `หอคอยนักปราชญ์ (${summary.subjectFilter})`,
        deltaCoins: totalCoins,
        deltaXp: cappedSummaryXp,
        balanceAfter: finalBalance,
        detail: `พิชิตชั้นที่ ${summary.floorsCleared} · คอมโบสูงสุด x${summary.maxCombo}`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      const activeSec = Math.max(5, Math.round((Date.now() - sideGameStartMsRef.current) / 1000));
      const accuracy =
        summary.totalAnswered > 0 ? Math.round((summary.floorsCleared / summary.totalAnswered) * 100) : 0;
      void logUserGameRun({
        gameMode: 'tower_climb',
        title: `หอคอยเอาตัวรอด (${summary.subjectFilter})`,
        subjectFilter: summary.subjectFilter,
        victory: summary.cashedOut || summary.floorsCleared >= 5,
        score: summary.floorsCleared,
        totalItems: Math.max(summary.totalAnswered, summary.floorsCleared),
        accuracy,
        maxCombo: summary.maxCombo,
        floorsCleared: summary.floorsCleared,
        activeSec,
        coinsEarned: totalCoins,
        xpEarned: cappedSummaryXp,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { cashedOut: summary.cashedOut },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลหอคอยเอาตัวรอด ชั้น ${summary.floorsCleared}`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleMatchBlitzComplete = useCallback(
    (res: MatchBlitzResult) => {
      if (res.pairsMatched >= 6) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvo = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const matchClamp = clampGameReward('match_blitz', res.coinsEarned + rawEvo, res.xpEarned);
      const evoCoinBonus = Math.min(rawEvo, Math.max(0, matchClamp.coins - res.coinsEarned));
      const totalCoins = matchClamp.coins;
      const coinBreakdown: CoinBreakdownItem[] = [
        { label: `จับคู่สำเร็จ ${res.pairsMatched} คู่ (${res.wavesCleared} เวฟ)`, coins: res.coinsEarned },
      ];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'match_finish',
          bonusCoins: totalCoins,
          bonusXp: matchClamp.xp,
          matchScore: res.score,
          correctDelta: res.pairsMatched,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'match_blitz',
        sourceLabel: `จับคู่สายฟ้า: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: matchClamp.xp,
        balanceAfter: finalBalance,
        detail: `${res.score} แต้ม · ${res.pairsMatched} คู่ · คอมโบสูงสุด x${res.maxCombo}`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      const activeSec = Math.max(5, Math.round((Date.now() - sideGameStartMsRef.current) / 1000));
      void logUserGameRun({
        gameMode: 'match_blitz',
        title: `จับคู่สายฟ้า: ${res.deckTitleTh}`,
        subjectFilter: res.deckId,
        victory: res.pairsMatched >= 6,
        score: res.score,
        totalItems: res.pairsMatched,
        accuracy: res.pairsMatched > 0 ? 100 : 0,
        maxCombo: res.maxCombo,
        activeSec,
        coinsEarned: totalCoins,
        xpEarned: matchClamp.xp,
        coinBreakdown: matchClamp.noticeTh ? [...coinBreakdown, { label: matchClamp.noticeTh, coins: 0 }] : coinBreakdown,
        balanceAfter: finalBalance,
        meta: { wavesCleared: res.wavesCleared },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลจับคู่สายฟ้า (${res.score} คะแนน)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleBombDefusalComplete = useCallback(
    (res: BombDefusalResult) => {
      if (res.defusedCount >= 8) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const bombGate = applyRunCoinAccuracyGate({
        sourceType: 'bomb_defusal',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.defusedCount,
        answeredCount: res.totalAttempted,
      });
      // Pet bonus counts inside the 70-coin per-run cap, same as server.
      const evoCoinBonus = Math.min(
        bombGate.gatedEvoBonus,
        Math.max(0, 70 - bombGate.gatedBonusCoins)
      );
      const finalBonusCoins = bombGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = finalBonusCoins;
      const coinBreakdown: CoinBreakdownItem[] = bombGate.blocked
        ? [{ label: bombGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (res.rewardNoticeTh) {
        coinBreakdown.push({ label: res.rewardNoticeTh, coins: 0 });
      }
      if (bombGate.reasonTh) { showToast(bombGate.reasonTh); coinBreakdown.push({ label: bombGate.reasonTh, coins: 0 }); }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'bomb_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          bombScore: res.defusedCount,
          correctDelta: res.defusedCount,
          answeredDelta: res.totalAttempted,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      const bombAccuracy =
        res.totalAttempted > 0 ? Math.round((res.defusedCount / res.totalAttempted) * 100) : 0;
      appendLocalCoinLedger(userId, {
        sourceType: 'bomb_defusal',
        sourceLabel: `กู้ระเบิดถูก-ผิด: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `กู้สำเร็จ ${res.defusedCount}/${res.totalAttempted} ลูก · แม่นยำ ${bombAccuracy}% · ผ่าน ${res.wavesCleared} เวฟ`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'bomb_defusal',
        title: `กู้ระเบิดถูก-ผิด: ${res.deckTitleTh}`,
        subjectFilter: res.deckKey,
        victory: res.defusedCount >= 8,
        score: res.defusedCount,
        totalItems: res.totalAttempted,
        accuracy: bombAccuracy,
        maxCombo: res.maxCombo,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown: res.rewardNoticeTh
          ? [...coinBreakdown, { label: res.rewardNoticeTh, coins: 0 }]
          : coinBreakdown,
        balanceAfter: finalBalance,
        meta: { wavesCleared: res.wavesCleared },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลกู้ระเบิดความรู้ (${res.defusedCount} ลูก)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleCastleDefenseComplete = useCallback(
    (res: CastleDefenseResult) => {
      if (res.victory || res.wavesCleared >= 3) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const castleGate = applyRunCoinAccuracyGate({
        sourceType: 'castle_defense',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.totalAttempted,
      });
      const evoCoinBonus = castleGate.gatedEvoBonus;
      const finalBonusCoins = castleGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = castleGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = castleGate.blocked
        ? [{ label: castleGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (castleGate.reasonTh) { showToast(castleGate.reasonTh); coinBreakdown.push({ label: castleGate.reasonTh, coins: 0 }); }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'castle_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          castleWave: res.wavesCleared,
          correctDelta: res.correctCount,
          answeredDelta: res.totalAttempted,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'castle_defense',
        sourceLabel: `ป้องกันป้อมปราการความรู้: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ผ่าน ${res.wavesCleared} คลื่น · กำจัดมอนสเตอร์ ${res.monstersDefeated} ตัว · แม่นยำ ${res.accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'castle_defense',
        title: `ป้องกันป้อมปราการความรู้: ${res.deckTitleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.wavesCleared,
        totalItems: Math.max(res.totalAttempted, res.correctCount),
        accuracy: res.accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.wavesCleared,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { monstersDefeated: res.monstersDefeated, castleHpRemaining: res.castleHpRemaining },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลป้องกันป้อมความรู้ (${res.wavesCleared} คลื่น)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleScholarMazeComplete = useCallback(
    (res: ScholarMazeResult) => {
      if (res.victory || res.floorsCleared >= 3) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const mazeGate = applyRunCoinAccuracyGate({
        sourceType: 'maze_escape',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.totalAttempted,
      });
      const evoCoinBonus = mazeGate.gatedEvoBonus;
      const finalBonusCoins = mazeGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = mazeGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = mazeGate.blocked
        ? [{ label: mazeGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (mazeGate.reasonTh) { showToast(mazeGate.reasonTh); coinBreakdown.push({ label: mazeGate.reasonTh, coins: 0 }); }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'maze_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          mazeFloor: res.floorsCleared,
          correctDelta: res.correctCount,
          answeredDelta: res.totalAttempted,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'maze_escape',
        sourceLabel: `เขาวงกตมหาปราชญ์: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ผ่าน ${res.floorsCleared} ชั้น · ไขประตู ${res.gatesUnlocked} บาน · หีบ ${res.chestsCollected} ใบ`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'maze_escape',
        title: `เขาวงกตมหาปราชญ์: ${res.deckTitleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.floorsCleared,
        totalItems: Math.max(res.totalAttempted, res.correctCount),
        accuracy: res.accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.floorsCleared,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { gatesUnlocked: res.gatesUnlocked, chestsCollected: res.chestsCollected },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลเขาวงกตมหาปราชญ์ (ชั้น ${res.floorsCleared})`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleSkyAirshipComplete = useCallback(
    (res: SkyAirshipRaceResult) => {
      if (res.victory || res.rank <= 2) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const airshipGate = applyRunCoinAccuracyGate({
        sourceType: 'airship_race',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.totalAttempted,
      });
      const evoCoinBonus = airshipGate.gatedEvoBonus;
      const finalBonusCoins = airshipGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = airshipGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = airshipGate.blocked
        ? [{ label: airshipGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (airshipGate.reasonTh) { showToast(airshipGate.reasonTh); coinBreakdown.push({ label: airshipGate.reasonTh, coins: 0 }); }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'airship_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          airshipScore: res.raceScore,
          correctDelta: res.correctCount,
          answeredDelta: res.totalAttempted,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'airship_race',
        sourceLabel: `เรือเหาะพิชิตฟ้า: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `อันดับ #${res.rank} · ${res.raceScore} แต้ม · ${res.stars} ดาว · แม่นยำ ${res.accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'airship_race',
        title: `เรือเหาะพิชิตฟ้า: ${res.deckTitleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.raceScore,
        totalItems: Math.max(res.totalAttempted, res.correctCount),
        accuracy: res.accuracy,
        maxCombo: res.maxCombo,
        starsEarned: res.stars,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { rank: res.rank, league: res.league, topSpeedKnots: res.topSpeedKnots },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลเรือเหาะพิชิตฟ้า (อันดับ #${res.rank})`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleAlchemyForgeComplete = useCallback(
    (res: AlchemyForgeResult) => {
      if (res.victory || res.potionsBrewed >= 5) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const alchemyGate = applyRunCoinAccuracyGate({
        sourceType: 'alchemy_forge',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.totalAttempted,
      });
      const evoCoinBonus = alchemyGate.gatedEvoBonus;
      const finalBonusCoins = alchemyGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = alchemyGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = alchemyGate.blocked
        ? [{ label: alchemyGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (alchemyGate.reasonTh) { showToast(alchemyGate.reasonTh); coinBreakdown.push({ label: alchemyGate.reasonTh, coins: 0 }); }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'alchemy_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          alchemyScore: res.alchemyScore,
          correctDelta: res.correctCount,
          answeredDelta: res.totalAttempted,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'alchemy_forge',
        sourceLabel: `ห้องปรุงยานักปราชญ์: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ปรุงสำเร็จ ${res.potionsBrewed} ขวด · ${res.alchemyScore} แต้ม · แม่นยำ ${res.accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'alchemy_forge',
        title: `ห้องปรุงยานักปราชญ์: ${res.deckTitleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.alchemyScore,
        totalItems: Math.max(res.totalAttempted, res.correctCount),
        accuracy: res.accuracy,
        maxCombo: res.maxCombo,
        starsEarned: res.stars,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { potionsBrewed: res.potionsBrewed, goldenBrews: res.goldenBrews },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลห้องปรุงยานักปราชญ์ (${res.alchemyScore} แต้ม)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleTreasureIslandComplete = useCallback(
    (res: TreasureIslandResult) => {
      if (res.victory || res.tilesReached >= 16) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const islandGate = applyRunCoinAccuracyGate({
        sourceType: 'treasure_island',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.answeredCount,
      });
      const evoCoinBonus = islandGate.gatedEvoBonus;
      const finalBonusCoins = islandGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = islandGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = islandGate.blocked
        ? [{ label: islandGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (islandGate.reasonTh) { showToast(islandGate.reasonTh); coinBreakdown.push({ label: islandGate.reasonTh, coins: 0 }); }
      const deckMeta = ISLAND_DECK_META[res.deckKey];
      const accuracy =
        res.answeredCount > 0 ? Math.round((res.correctCount / res.answeredCount) * 100) : 0;

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'island_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          islandScore: res.score,
          correctDelta: res.correctCount,
          answeredDelta: res.answeredCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'treasure_island',
        sourceLabel: `เกาะมหาสมบัติความรู้: ${deckMeta.titleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ถึงช่อง ${res.tilesReached}/24 · อัญมณี ${res.gemsCollected} เม็ด · ${res.score} แต้ม`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'treasure_island',
        title: `เกาะมหาสมบัติความรู้: ${deckMeta.titleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.score,
        totalItems: Math.max(res.answeredCount, res.correctCount),
        accuracy,
        maxCombo: res.maxCombo,
        starsEarned: res.starsEarned,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { tilesReached: res.tilesReached, gemsCollected: res.gemsCollected, turnsUsed: res.turnsUsed },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลเกาะมหาสมบัติความรู้ (${res.score} แต้ม)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleStarlightShieldComplete = useCallback(
    (res: StarlightShieldResult) => {
      if (res.victory || res.wavesCleared >= 12) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const starlightGate = applyRunCoinAccuracyGate({
        sourceType: 'starlight_shield',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.answeredCount,
      });
      const evoCoinBonus = starlightGate.gatedEvoBonus;
      const finalBonusCoins = starlightGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = starlightGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = starlightGate.blocked
        ? [{ label: starlightGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (starlightGate.reasonTh) { showToast(starlightGate.reasonTh); coinBreakdown.push({ label: starlightGate.reasonTh, coins: 0 }); }
      const deckMeta = STARLIGHT_DECK_META[res.deckKey];
      const accuracy =
        res.answeredCount > 0 ? Math.round((res.correctCount / res.answeredCount) * 100) : 0;

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'starlight_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          starlightScore: res.score,
          correctDelta: res.correctCount,
          answeredDelta: res.answeredCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'starlight_shield',
        sourceLabel: `หอดูดาวพิทักษ์จักรวาล: ${deckMeta.titleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ผ่าน ${res.wavesCleared} คลื่น · ${res.score} แต้ม · แม่นยำ ${accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'starlight_shield',
        title: `หอดูดาวพิทักษ์จักรวาล: ${deckMeta.titleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.score,
        totalItems: Math.max(res.answeredCount, res.correctCount),
        accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.wavesCleared,
        starsEarned: res.starsEarned,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { bossCometsCleared: res.bossCometsCleared, supernovaCount: res.supernovaCount },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลหอดูดาวพิทักษ์จักรวาล (${res.score} แต้ม)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleChronoTrainComplete = useCallback(
    (res: ChronoTrainResult) => {
      if (res.victory || res.score >= 500) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const chronoGate = applyRunCoinAccuracyGate({
        sourceType: 'chrono_express',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.answeredCount,
      });
      const evoCoinBonus = chronoGate.gatedEvoBonus;
      const finalBonusCoins = chronoGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = chronoGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = chronoGate.blocked
        ? [{ label: chronoGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (chronoGate.reasonTh) { showToast(chronoGate.reasonTh); coinBreakdown.push({ label: chronoGate.reasonTh, coins: 0 }); }
      const deckMeta = CHRONO_DECK_META[res.deckKey];
      const accuracy =
        res.answeredCount > 0 ? Math.round((res.correctCount / res.answeredCount) * 100) : 0;

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'chrono_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          chronoScore: res.score,
          correctDelta: res.correctCount,
          answeredDelta: res.answeredCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'chrono_express',
        sourceLabel: `รถไฟด่วนกาลเวลา ม.1: ${deckMeta.titleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ผ่าน ${res.stationsCleared} สถานี · ${res.score} แต้ม · แม่นยำ ${accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'chrono_express',
        title: `รถไฟด่วนกาลเวลา ม.1: ${deckMeta.titleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.score,
        totalItems: Math.max(res.answeredCount, res.correctCount),
        accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.stationsCleared,
        starsEarned: res.starsEarned,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          expressBridgesCleared: res.expressBridgesCleared,
          turboCount: res.turboCount,
        },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลรถไฟด่วนกาลเวลา ม.1 (${res.score} แต้ม)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleDeepSeaReefComplete = useCallback(
    (res: DeepSeaSubResult) => {
      if (res.victory || res.score >= 600) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const reefGate = applyRunCoinAccuracyGate({
        sourceType: 'deep_sea_reef',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.answeredCount,
      });
      const evoCoinBonus = reefGate.gatedEvoBonus;
      const finalBonusCoins = reefGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = reefGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = reefGate.blocked
        ? [{ label: reefGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (reefGate.reasonTh) { showToast(reefGate.reasonTh); coinBreakdown.push({ label: reefGate.reasonTh, coins: 0 }); }
      const deckMeta = REEF_DECK_META[res.deckKey];
      const accuracy =
        res.answeredCount > 0 ? Math.round((res.correctCount / res.answeredCount) * 100) : 0;

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'reef_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          reefScore: res.score,
          correctDelta: res.correctCount,
          answeredDelta: res.answeredCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'deep_sea_reef',
        sourceLabel: `เรือดำน้ำใต้สมุทรความรู้: ${deckMeta.titleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ดำลึก ${res.maxDepthMeters} ม. · ${res.zonesCleared} โซน · ${res.score} แต้ม · แม่นยำ ${accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'deep_sea_reef',
        title: `เรือดำน้ำใต้สมุทรความรู้: ${deckMeta.titleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.score,
        totalItems: Math.max(res.answeredCount, res.correctCount),
        accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.zonesCleared,
        starsEarned: res.starsEarned,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          maxDepthMeters: res.maxDepthMeters,
          relicsFound: res.relicsFound.length,
          overdriveCount: res.overdriveCount,
          spamFlags: res.spamFlags,
        },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลเรือดำน้ำใต้สมุทรความรู้ (${res.score} แต้ม · ${res.maxDepthMeters} ม.)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [applyRunCoinAccuracyGate, buildCompactProfileSnapshot, commitProfile, showToast, triggerConfetti, userId]
  );

  const handleVolcanoEscapeComplete = useCallback(
    (res: VolcanoEscapeResult) => {
      if (res.victory || res.score >= 700) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const volcanoGate = applyRunCoinAccuracyGate({
        sourceType: 'volcano_escape',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.answeredCount,
      });
      const evoCoinBonus = volcanoGate.gatedEvoBonus;
      const finalBonusCoins = volcanoGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = volcanoGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = volcanoGate.blocked
        ? [{ label: volcanoGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (volcanoGate.reasonTh) { showToast(volcanoGate.reasonTh); coinBreakdown.push({ label: volcanoGate.reasonTh, coins: 0 }); }
      const deckMeta = VOLCANO_DECK_META[res.deckKey];
      const accuracy =
        res.answeredCount > 0 ? Math.round((res.correctCount / res.answeredCount) * 100) : 0;

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'volcano_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          volcanoScore: res.score,
          correctDelta: res.correctCount,
          answeredDelta: res.answeredCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'volcano_escape',
        sourceLabel: `ฝ่าภูเขาไฟลาวาความรู้: ${deckMeta.titleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `ไต่สูง ${res.maxAltitudeMeters} ม. · ${res.platformsCleared} แท่น · ${res.score} แต้ม · แม่นยำ ${accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'volcano_escape',
        title: `ฝ่าภูเขาไฟลาวาความรู้: ${deckMeta.titleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.score,
        totalItems: Math.max(res.answeredCount, res.correctCount),
        accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.platformsCleared,
        starsEarned: res.starsEarned,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          maxAltitudeMeters: res.maxAltitudeMeters,
          crystalsFound: res.crystalsFound.length,
          overdriveCount: res.overdriveCount,
          spamFlags: res.spamFlags,
        },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลฝ่าภูเขาไฟลาวาความรู้ (${res.score} แต้ม · ${res.maxAltitudeMeters} ม.)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [applyRunCoinAccuracyGate, buildCompactProfileSnapshot, commitProfile, showToast, triggerConfetti, userId]
  );

  const handleCloudGliderComplete = useCallback(
    (res: CloudGliderResult) => {
      if (res.victory || res.score >= 700) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const rawEvoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const cloudGate = applyRunCoinAccuracyGate({
        sourceType: 'cloud_glider',
        rawBonusCoins: res.coinsEarned,
        rawEvoBonus: rawEvoCoinBonus,
        correctCount: res.correctCount,
        answeredCount: res.answeredCount,
      });
      const evoCoinBonus = cloudGate.gatedEvoBonus;
      const finalBonusCoins = cloudGate.gatedBonusCoins + evoCoinBonus;
      const totalCoins = cloudGate.totalCoins;
      const coinBreakdown: CoinBreakdownItem[] = cloudGate.blocked
        ? [{ label: cloudGate.reasonTh ?? 'งดเหรียญโบนัส (ความแม่นยำต่ำกว่าเกณฑ์)', coins: 0 }]
        : [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }
      if (cloudGate.reasonTh) { showToast(cloudGate.reasonTh); coinBreakdown.push({ label: cloudGate.reasonTh, coins: 0 }); }
      const deckMeta = CLOUD_DECK_META[res.deckKey];
      const accuracy =
        res.answeredCount > 0 ? Math.round((res.correctCount / res.answeredCount) * 100) : 0;

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'cloud_finish',
          bonusCoins: finalBonusCoins,
          bonusXp: res.xpEarned,
          cloudScore: res.score,
          correctDelta: res.correctCount,
          answeredDelta: res.answeredCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'cloud_glider',
        sourceLabel: `เมืองเมฆาพิทักษ์สายฟ้า: ${deckMeta.titleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `บินไกล ${res.maxDistanceMeters} ม. · ${res.ringsCleared} วงแหวน · ${res.score} แต้ม · แม่นยำ ${accuracy}%`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'cloud_glider',
        title: `เมืองเมฆาพิทักษ์สายฟ้า: ${deckMeta.titleTh}`,
        subjectFilter: res.deckKey,
        victory: res.victory,
        score: res.score,
        totalItems: Math.max(res.answeredCount, res.correctCount),
        accuracy,
        maxCombo: res.maxCombo,
        floorsCleared: res.ringsCleared,
        starsEarned: res.starsEarned,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          maxDistanceMeters: res.maxDistanceMeters,
          feathersFound: res.feathersFound.length,
          overdriveCount: res.overdriveCount,
          hintUsed: res.hintUsed,
          spamFlags: res.spamFlags,
        },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลเมืองเมฆาพิทักษ์สายฟ้า (${res.score} แต้ม · ${res.maxDistanceMeters} ม.)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [applyRunCoinAccuracyGate, buildCompactProfileSnapshot, commitProfile, showToast, triggerConfetti, userId]
  );

  const petReactionLine = useMemo(() => {
    if (phase === 'BOSS_BATTLE' || phase === 'SPEED_BLITZ') {
      if (combo >= 5) return `${profile.petName}: สุดยอดไปเลย! คอมโบ x${combo} บอสสั่นแล้ว!`;
      if (combo >= 3) return `${profile.petName}: ไฟลุกแล้ว! ตอบถูกอีกข้อตีคริติคอลแรงขึ้นอีก!`;
      if (revealed && !revealed.isCorrect)
        return `${profile.petName}: ไม่เป็นไรนะ! อ่านเฉลยทีละสเต็ปแล้วลุยข้อต่อไปกัน`;
      return `${profile.petName}: สู้ๆ นะ ${studentName || 'ผู้กล้า'} เราเชียร์อยู่ข้างๆ!`;
    }
    return `${profile.petName}: วันนี้พร้อมลุยปราบบอส ปีนหอคอยข้อสอบ จับคู่ศัพท์-สูตร หรือเกมผจญภัย 2D กันไหม?`;
  }, [combo, phase, profile.petName, revealed, studentName]);

  /* ==================== INSTANT ADMIN GAME LOCK GATE ==================== */
  if (!effectiveGameAccess.gameArenaAllowed) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <div className="overflow-hidden rounded-2xl border-2 border-red-200 bg-white shadow-lg">
          <div className="flex items-center gap-3 bg-gradient-to-r from-red-600 to-rose-700 px-6 py-5 text-white">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-red-100">
                Game Arena Locked
              </div>
              <h2 className="text-lg font-bold">ลานเกมถูกปิดสิทธิ์ชั่วคราวโดยผู้ดูแลระบบ</h2>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-950">
              {effectiveGameAccess.blockReasonTh ||
                'ผู้ดูแลระบบปิดสิทธิ์การเข้าเล่นเกมสำหรับบัญชีนี้ชั่วคราว กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบก่อนครับ'}
            </div>
            <p className="text-xs text-slate-600">
              ระบบเชื่อมต่อแบบเรียลไทม์ — เมื่อผู้ดูแลระบบเปิดสิทธิ์ให้ หน้านี้จะปลดล็อกให้อัตโนมัติทันทีครับ
            </p>
            {onExitToDashboard && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onExitToDashboard}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
                >
                  กลับไปหน้า Dashboard / ทำข้อสอบ
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ==================== STUDY-BEFORE-PLAY / DAILY QUOTA GATE ==================== */
  if (phase === 'HUB' && goalEvaluation.arenaBlockedByGoalOrQuota) {
    const isStudyGate = goalEvaluation.blockKind === 'STUDY_GATE';
    const examTarget = Math.max(1, activeGameGoal.requireExamQuestionsBeforeGame);
    const examPct = Math.min(
      100,
      Math.round((mergedGoalProgress.examQuestionsToday / examTarget) * 100)
    );
    const focusModeLabels = activeGameGoal.focusModes
      .map((k) => GAME_MODE_TOGGLE_CATALOG.find((c) => c.key === k)?.shortLabelTh)
      .filter(Boolean);

    return (
      <div className="mx-auto max-w-2xl py-8">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div
            className={`flex items-center gap-3 px-6 py-5 text-white ${
              isStudyGate ? 'bg-[#0F4C81]' : 'bg-emerald-800'
            }`}
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              {isStudyGate ? <BookOpen className="h-6 w-6" /> : <Target className="h-6 w-6" />}
            </div>
            <div>
              <div className="text-xs font-medium text-white/80">
                {isStudyGate ? 'เงื่อนไขทำข้อสอบก่อนเข้าลานเกม' : 'โควตาการเล่นเกมประจำวัน'}
              </div>
              <h2 className="text-lg font-bold">
                {isStudyGate
                  ? `ทำข้อสอบอีก ${goalEvaluation.studyRemainingQuestions} ข้อ เพื่อปลดล็อกลานเกม`
                  : 'เก่งมาก! เล่นเกมครบโควตาประจำวันนี้แล้ว'}
              </h2>
            </div>
          </div>

          <div className="space-y-5 p-6">
            {isStudyGate ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-sm font-semibold text-slate-800 tabular-nums">
                  <span>ความคืบหน้าข้อสอบวันนี้</span>
                  <span>
                    {mergedGoalProgress.examQuestionsToday} / {activeGameGoal.requireExamQuestionsBeforeGame} ข้อ ({examPct}%)
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#0F4C81] transition-all duration-300"
                    style={{ width: `${examPct}%` }}
                  />
                </div>
                <p className="text-xs text-slate-600">
                  เมื่อทำข้อสอบหรือแบบฝึกหัดวันนี้ครบตามเป้าหมาย ลานเกมจะปลดล็อกให้เข้าเล่นได้ทันทีโดยอัตโนมัติครับ
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  {goalEvaluation.blockReasonTh}
                </p>
                <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">รอบที่เล่นวันนี้</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {mergedGoalProgress.gameRoundsToday}
                      {activeGameGoal.dailyMaxRounds > 0 ? ` / ${activeGameGoal.dailyMaxRounds}` : ''} รอบ
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">เวลาเล่นวันนี้</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {Math.round(goalEvaluation.gameMinutesToday)}
                      {activeGameGoal.dailyMaxMinutes > 0 ? ` / ${activeGameGoal.dailyMaxMinutes}` : ''} นาที
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 col-span-2 sm:col-span-1">
                    <div className="text-[11px] text-slate-500">ความแม่นยำสูงสุด</div>
                    <div className="mt-1 font-mono text-base font-bold text-emerald-700 tabular-nums">
                      {mergedGoalProgress.bestAccuracyToday}%
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeGameGoal.noteTh && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                <div className="font-bold text-slate-900">ข้อความจากผู้ดูแล / ผู้ปกครอง</div>
                <p className="mt-1 leading-relaxed">{activeGameGoal.noteTh}</p>
              </div>
            )}

            {goalEvaluation.missionActive && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <div className="text-xs text-emerald-950">
                  <div className="font-bold tabular-nums">
                    ภารกิจเป้าหมายวันนี้: ผ่านเกณฑ์ {mergedGoalProgress.qualifyingGoalRoundsToday} / {activeGameGoal.targetRounds} รอบ (แม่น ≥ {activeGameGoal.targetMinAccuracyPct}%)
                  </div>
                  {focusModeLabels.length > 0 && (
                    <div className="mt-0.5 text-[11px] text-emerald-800">
                      โหมดที่นับ: {focusModeLabels.join(' · ')}
                    </div>
                  )}
                </div>
                {goalEvaluation.missionCanClaimReward ? (
                  <button
                    type="button"
                    disabled={claimingGoalReward}
                    onClick={() => void handleClaimPersonalGoalReward()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Coins className="h-4 w-4" />
                    รับโบนัส +{activeGameGoal.bonusCoins} เหรียญ
                  </button>
                ) : mergedGoalProgress.goalRewardClaimedToday ? (
                  <span className="text-xs font-bold text-emerald-800">รับโบนัสวันนี้แล้ว</span>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {onExitToDashboard && (
                <button
                  type="button"
                  onClick={onExitToDashboard}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  กลับหน้า Dashboard
                </button>
              )}
              {(onGoToExam || onExitToDashboard) && (
                <button
                  type="button"
                  onClick={onGoToExam || onExitToDashboard}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                >
                  <BookOpen className="h-4 w-4" />
                  {isStudyGate ? 'ไปทำข้อสอบเพื่อปลดล็อกเกม' : 'ไปทบทวนข้อสอบต่อ'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const renderMiniGameWithScratchpad = (
    gameNode: React.ReactNode,
    gameKey: string,
    subject: string = 'math'
  ) => (
    <div className="space-y-4">
      <ConfettiBurst triggerKey={confettiKey} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ScratchpadToggleButton
          open={scratchpadOpen}
          onToggle={() => setScratchpadOpen((prev) => !prev)}
          questionKey={`arena_mini:${gameKey}`}
          subject={subject}
          compact
        />
      </div>
      {scratchpadOpen && (
        <MathScratchpad
          questionKey={`arena_mini:${gameKey}`}
          subject={subject}
          compact
          onClose={() => setScratchpadOpen(false)}
        />
      )}
      {gameNode}
    </div>
  );

  /* ==================== NEW MODE: TOWER CLIMB ==================== */
  if (phase === 'TOWER_CLIMB') {
    return renderMiniGameWithScratchpad(
      <TowerClimbMode
        userId={userId}
        currentGrade={currentGrade}
        subjectFilter={towerSubject}
        bestTowerFloor={profile.bestTowerFloor}
        powerUps={profile.powerUps}
        antiGuessingPolicy={antiGuessingPolicy}
        onConsumePowerUp={handleConsumePowerUpForTower}
        onAnswerProgress={handleTowerAnswerProgress}
        onFinish={handleTowerFinish}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `tower:${towerSubject}`,
      towerSubject === 'all' ? 'math' : towerSubject
    );
  }

  /* ==================== NEW MODE: MATCH-PAIR BLITZ ==================== */
  if (phase === 'MATCH_BLITZ') {
    return renderMiniGameWithScratchpad(
      <MatchBlitzGame
        userId={userId}
        initialDeckId={matchDeckId}
        bestMatchScore={profile.bestMatchScore}
        onComplete={handleMatchBlitzComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `match:${matchDeckId}`,
      'math'
    );
  }

  /* ==================== NEW MODE: BOMB DEFUSAL TRUE/FALSE ==================== */
  if (phase === 'BOMB_DEFUSAL') {
    return renderMiniGameWithScratchpad(
      <BombDefusalGame
        userId={userId}
        initialDeck={bombDeckKey}
        bestBombScore={profile.bestBombScore}
        onComplete={handleBombDefusalComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `bomb:${bombDeckKey}`,
      'math'
    );
  }

  /* ==================== 2D ARCADE MODE: CASTLE DEFENSE ==================== */
  if (phase === 'CASTLE_DEFENSE') {
    return renderMiniGameWithScratchpad(
      <CastleDefenseGame
        userId={userId}
        initialDeck={castleDeckKey}
        bestCastleWave={profile.bestCastleWave}
        onComplete={handleCastleDefenseComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `castle:${castleDeckKey}`,
      'math'
    );
  }

  /* ==================== 2D ARCADE MODE: SCHOLAR MAZE ==================== */
  if (phase === 'MAZE_ESCAPE') {
    return renderMiniGameWithScratchpad(
      <ScholarMazeGame
        userId={userId}
        initialDeck={mazeDeckKey}
        bestMazeFloor={profile.bestMazeFloor}
        petName={profile.petName}
        onComplete={handleScholarMazeComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `maze:${mazeDeckKey}`,
      'math'
    );
  }

  /* ==================== 2D ARCADE MODE: SKY AIRSHIP RACE ==================== */
  if (phase === 'AIRSHIP_RACE') {
    return renderMiniGameWithScratchpad(
      <SkyAirshipRaceGame
        userId={userId}
        initialDeck={airshipDeckKey}
        bestAirshipScore={profile.bestAirshipScore}
        petName={profile.petName}
        studentName={studentName}
        onComplete={handleSkyAirshipComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `airship:${airshipDeckKey}`,
      'math'
    );
  }

  /* ==================== 2D ARCADE MODE: ALCHEMY FORGE ==================== */
  if (phase === 'ALCHEMY_FORGE') {
    return renderMiniGameWithScratchpad(
      <AlchemyForgeGame
        userId={userId}
        initialDeck={alchemyDeckKey}
        bestAlchemyScore={profile.bestAlchemyScore}
        petName={profile.petName}
        onComplete={handleAlchemyForgeComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `alchemy:${alchemyDeckKey}`,
      'science'
    );
  }

  /* ==================== 2D ARCADE MODE: TREASURE ISLAND ==================== */
  if (phase === 'TREASURE_ISLAND') {
    return renderMiniGameWithScratchpad(
      <TreasureIslandGame
        userId={userId}
        deckKey={islandDeckKey}
        onComplete={handleTreasureIslandComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `island:${islandDeckKey}`,
      'math'
    );
  }

  /* ==================== 2D ARCADE MODE: STARLIGHT SHIELD ==================== */
  if (phase === 'STARLIGHT_SHIELD') {
    return renderMiniGameWithScratchpad(
      <StarlightShieldGame
        userId={userId}
        deckKey={starlightDeckKey}
        bestScore={profile.bestStarlightScore}
        onComplete={handleStarlightShieldComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `starlight:${starlightDeckKey}`,
      'science'
    );
  }

  /* ==================== 2D ARCADE MODE: CHRONO EXPRESS RAILWAY ==================== */
  if (phase === 'CHRONO_EXPRESS') {
    return renderMiniGameWithScratchpad(
      <ChronoTrainGame
        userId={userId}
        deckKey={chronoDeckKey}
        bestScore={profile.bestChronoScore}
        onComplete={handleChronoTrainComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `chrono:${chronoDeckKey}`,
      'math'
    );
  }

  /* ==================== 2D ARCADE MODE: ABYSSAL REEF EXPLORER ==================== */
  if (phase === 'DEEP_SEA_REEF') {
    return renderMiniGameWithScratchpad(
      <DeepSeaSubGame
        userId={userId}
        deckKey={reefDeckKey}
        bestScore={profile.bestReefScore}
        antiGuessingPolicy={antiGuessingPolicy}
        onComplete={handleDeepSeaReefComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `reef:${reefDeckKey}`,
      'science'
    );
  }

  /* ==================== 2D ARCADE MODE: VOLCANO CORE ESCAPE ==================== */
  if (phase === 'VOLCANO_ESCAPE') {
    return renderMiniGameWithScratchpad(
      <VolcanoEscapeGame
        userId={userId}
        deckKey={volcanoDeckKey}
        bestScore={profile.bestVolcanoScore}
        antiGuessingPolicy={antiGuessingPolicy}
        onComplete={handleVolcanoEscapeComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `volcano:${volcanoDeckKey}`,
      volcanoDeckKey === 'lang_soc' ? 'english' : 'math'
    );
  }

  /* ==================== 2D ARCADE MODE: CLOUD KINGDOM GLIDER ==================== */
  if (phase === 'CLOUD_GLIDER') {
    return renderMiniGameWithScratchpad(
      <CloudGliderGame
        userId={userId}
        deckKey={cloudDeckKey}
        bestScore={profile.bestCloudScore}
        antiGuessingPolicy={antiGuessingPolicy}
        onComplete={handleCloudGliderComplete}
        onExit={() => {
          setScratchpadOpen(false);
          setPhase('HUB');
        }}
      />,
      `cloud:${cloudDeckKey}`,
      cloudDeckKey === 'lang_soc' ? 'english' : 'math'
    );
  }

  /* ==================== ACTIVE GAME STAGE (BOSS BATTLE / SPEED BLITZ) ==================== */
  if (phase === 'BOSS_BATTLE' || phase === 'SPEED_BLITZ') {
    const isBoss = phase === 'BOSS_BATTLE' && activeBoss !== null;
    const hpPct = isBoss ? Math.max(0, Math.round((bossHp / activeBoss.maxHp) * 100)) : 0;
    const subjMeta = currentQuestion ? SUBJECT_MAP[currentQuestion.subject] : null;

    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <ConfettiBurst triggerKey={confettiKey} />

        {/* Unobtrusive Top Arena HUD */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                stopBlitzTimer();
                setPhase('HUB');
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              กลับลานเกม
            </button>

            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-300 tabular-nums">
              <span>
                ข้อ {Math.min(qIndex + 1, questions.length)}/{questions.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                <Coins className="h-3.5 w-3.5" />+{runCoins}
              </span>
              {combo >= 2 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-bold text-orange-300">
                    <Flame className="h-3.5 w-3.5" />
                    Combo x{combo}
                  </span>
                </>
              )}
              <button
                type="button"
                onClick={toggleSound}
                aria-label={soundOn ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Boss vs Player Stage OR Speed Blitz Timer */}
          {isBoss && activeBoss ? (
            <div className="mt-4 grid grid-cols-1 items-center gap-4 border-t border-slate-800 pt-4 sm:grid-cols-[auto_1fr_auto]">
              <div className="flex items-center gap-3">
                <BossArtwork boss={activeBoss} shaking={bossShaking} size="md" />
                <div>
                  <div className="text-xs text-amber-300">{activeBoss.titleTh}</div>
                  <h2 className="text-base font-bold text-white sm:text-lg">{activeBoss.nameTh}</h2>
                  <div className="mt-2 w-48 sm:w-56">
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold tabular-nums">
                      <span className="text-rose-300">HP บอส</span>
                      <span className="text-white">
                        {bossHp} / {activeBoss.maxHp}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-rose-500 transition-all duration-300"
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="hidden text-center sm:block">
                {floatingCallout ? (
                  <p className="text-sm font-bold text-amber-300">{floatingCallout}</p>
                ) : (
                  <p className="text-xs text-slate-400">
                    ตอบถูกต่อเนื่อง x3 ปล่อยท่าไม้ตายตีแรง 28 HP
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="text-right">
                  <div className="text-xs text-slate-400">พลังชีวิตผู้กล้า</div>
                  <div className="mt-1 flex items-center gap-1" aria-label={`หัวใจคงเหลือ ${hearts} จาก ${effectiveMaxHearts}`}>
                    {Array.from({ length: effectiveMaxHearts }).map((_, idx) => (
                      <Heart
                        key={idx}
                        className={`h-5 w-5 transition-transform duration-200 ${
                          idx < hearts
                            ? 'fill-rose-500 text-rose-500 scale-100'
                            : 'fill-slate-800 text-slate-700 scale-90'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                    {hearts}/{effectiveMaxHearts} หัวใจ
                  </div>
                </div>
                <PetPortrait
                  petName={profile.petName}
                  accessory={profile.equippedAccessory}
                  imageSrc={petEvo.imageSrc}
                  stage={petEvo.stage}
                  size="sm"
                />
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
              <div className="flex items-center gap-3">
                <PetPortrait
                  petName={profile.petName}
                  accessory={profile.equippedAccessory}
                  imageSrc={petEvo.imageSrc}
                  stage={petEvo.stage}
                  size="sm"
                />
                <div>
                  <div className="text-xs text-sky-300">Speed Blitz · โหมดสายฟ้า</div>
                  <div className="text-base font-bold text-white tabular-nums">
                    ตอบถูกแล้ว {correctCount} ข้อ · สูงสุดเคยทำ {profile.bestBlitzScore} ข้อ
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div
                  className={`flex items-center gap-2 rounded-xl border px-4 py-2 font-mono text-2xl font-bold tabular-nums ${
                    blitzTimeLeft <= 10
                      ? 'border-rose-500 bg-rose-950/60 text-rose-300'
                      : 'border-slate-700 bg-slate-800 text-amber-300'
                  }`}
                >
                  <Clock className="h-5 w-5" />
                  เวลาเกมรวมเหลือ {blitzTimeLeft} วิ
                </div>
              </div>
            </div>
          )}

          {floatingCallout && (
            <div className="mt-3 border-t border-slate-800 pt-2.5 text-center text-xs font-semibold text-amber-300 sm:hidden">
              {floatingCallout}
            </div>
          )}
        </div>

        {/* Game-Show Power-Up Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-600">{petReactionLine}</div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(revealed) || eliminatedIndices.length > 0 || profile.powerUps.fiftyFifty <= 0}
              onClick={() => handleUsePowerUp('fiftyFifty')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Divide className="h-3.5 w-3.5" />
              50:50 ({profile.powerUps.fiftyFifty})
            </button>
            <button
              type="button"
              disabled={Boolean(revealed) || profile.powerUps.heartTimeBoost <= 0}
              onClick={() => handleUsePowerUp('heartTimeBoost')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {isBoss ? <Heart className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              {isBoss ? 'หัวใจ +1' : 'เวลา +15 วิ'} ({profile.powerUps.heartTimeBoost})
            </button>
            <button
              type="button"
              disabled={Boolean(revealed) || hintRevealed || profile.powerUps.hintRadar <= 0}
              onClick={() => handleUsePowerUp('hintRadar')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              คำใบ้ฟรี ({profile.powerUps.hintRadar})
            </button>
          </div>
        </div>

        {/* Question Card */}
        {currentQuestion && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-800">
                  {subjMeta?.nameTh ?? currentQuestion.subject}
                </span>
                <span aria-hidden="true">·</span>
                <span>{currentQuestion.topic}</span>
                {currentQuestion.gradeLevel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>ระดับ {GRADE_LEVEL_LABELS[currentQuestion.gradeLevel]}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono">{currentQuestion.code}</span>
              </div>

              <ScratchpadToggleButton
                open={scratchpadOpen}
                onToggle={() => setScratchpadOpen((prev) => !prev)}
                questionKey={`arena:${currentQuestion.id}`}
                subject={currentQuestion.subject}
                compact
              />
            </div>

            <div className="mt-3 whitespace-pre-line text-base font-semibold leading-relaxed text-slate-900 sm:text-lg">
              <MathText text={currentQuestion.question} />
            </div>

            {currentQuestion.illustration_type && currentQuestion.illustration_type !== 'none' && (
              <div className="mt-4">
                <QuestionIllustration
                  type={currentQuestion.illustration_type}
                  data={currentQuestion.illustration_data}
                  compact
                />
              </div>
            )}

            {scratchpadOpen && (
              <div className="mt-4">
                <MathScratchpad
                  questionKey={`arena:${currentQuestion.id}`}
                  subject={currentQuestion.subject}
                  compact
                  onClose={() => setScratchpadOpen(false)}
                />
              </div>
            )}

            {hintRevealed && currentQuestion.hint && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950">
                <span className="font-bold">คำใบ้เรดาร์:</span> <MathText text={currentQuestion.hint} />
              </div>
            )}

            {phase === 'BOSS_BATTLE' && !revealed && bossReadingLockSec > 0 && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                  อ่านโจทย์ให้ครบก่อนโจมตีบอส
                </span>
                <span className="font-mono font-bold tabular-nums text-sky-800">
                  ปลดล็อกใน {bossReadingLockSec} วิ
                </span>
              </div>
            )}
            {phase === 'BOSS_BATTLE' && bossSpamCooldownSec > 0 && (
              <div className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    {bossSpamNotice ??
                      'ตรวจพบการกดตอบเร็วหรือเลือกข้อซ้ำติดต่อกัน — พักอ่านโจทย์สักครู่นะครับ'}
                  </span>
                </div>
                <span className="shrink-0 font-mono font-bold tabular-nums text-amber-800">
                  {bossSpamCooldownSec} วิ
                </span>
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {currentQuestion.choices.map((choiceText, idx) => {
                const isEliminated = eliminatedIndices.includes(idx);
                const isSelected = revealed?.selectedIndex === idx;
                const isCorrectChoice = revealed?.correctIndex === idx;
                const isBossGuardLocked =
                  phase === 'BOSS_BATTLE' &&
                  !revealed &&
                  (bossReadingLockSec > 0 || bossSpamCooldownSec > 0);

                let btnStyle =
                  'border-slate-200 bg-white text-slate-800 hover:border-sky-400 hover:bg-sky-50/50';
                if (isEliminated) {
                  btnStyle = 'border-slate-100 bg-slate-50 text-slate-300 line-through opacity-45';
                } else if (revealed) {
                  if (isCorrectChoice) {
                    btnStyle = 'border-emerald-500 bg-emerald-50 text-emerald-950';
                  } else if (isSelected && !revealed.isCorrect) {
                    btnStyle = 'border-rose-400 bg-rose-50 text-rose-950';
                  } else {
                    btnStyle = 'border-slate-200 bg-slate-50/60 text-slate-500';
                  }
                } else if (isBossGuardLocked) {
                  btnStyle = 'border-slate-200 bg-slate-50/75 text-slate-500';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={submittingAnswer || Boolean(revealed) || isEliminated || isBossGuardLocked}
                    onClick={() => handleSelectChoice(idx)}
                    className={`flex min-h-[56px] items-start gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition-all duration-150 ${btnStyle}`}
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/20 bg-white/80 font-mono text-xs font-bold">
                      {CHOICE_LABELS[idx]}
                    </span>
                    <span className="leading-snug"><MathText text={choiceText} /></span>
                  </button>
                );
              })}
            </div>

            {loadError && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {loadError}
              </div>
            )}

            {/* Boss Battle Instant Feedback + 3-Mode Thai Step Explanation */}
            {phase === 'BOSS_BATTLE' && revealed && (
              <div className="mt-5 space-y-4 border-t border-slate-200 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div
                      className={`text-sm font-bold ${
                        revealed.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {revealed.isCorrect
                        ? revealed.isCrit
                          ? `เยี่ยมมาก! ตีคริติคอลลดเลือดบอส -${revealed.damageDealt} HP`
                          : `ตอบถูกต้อง! โจมตีบอส -${revealed.damageDealt} HP`
                        : `ยังไม่ถูก (คำตอบที่ถูกคือข้อ ${CHOICE_LABELS[revealed.correctIndex]})`}
                    </div>
                    <p className="text-xs text-slate-500">
                      ดูเฉลยแบบทีละสเต็ป / ละเอียด / แบบเด็ก ป.1 พร้อมแปลภาษาไทยได้ทันที
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={bossWrongCooldownSec > 0}
                    onClick={handleNextBossQuestion}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400 whitespace-nowrap shrink-0 tabular-nums"
                  >
                    {bossWrongCooldownSec > 0 ? (
                      <>
                        <Clock className="h-4 w-4" />
                        อ่านเฉลยก่อน ({bossWrongCooldownSec} วิ)
                      </>
                    ) : (
                      <>
                        {bossHp <= 0
                          ? 'รับรางวัลพิชิตบอส'
                          : hearts <= 0
                          ? 'สรุปผลการต่อสู้'
                          : qIndex + 1 >= questions.length
                          ? 'ดูผลสรุปรอบนี้'
                          : 'ลุยข้อถัดไป'}
                        <ChevronRight className="h-4 w-4" />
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
                    questionKey={`arena-${currentQuestion.id}`}
                    compact
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ==================== VICTORY / ROUND SUMMARY ==================== */
  if (phase === 'SUMMARY' && summaryData) {
    const accuracy =
      summaryData.totalAnswered > 0
        ? Math.round((summaryData.correctCount / summaryData.totalAnswered) * 100)
        : 0;

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <ConfettiBurst triggerKey={confettiKey} />

        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex justify-center">
            {summaryData.bossConfig ? (
              <BossArtwork boss={summaryData.bossConfig} size="md" />
            ) : (
              <PetPortrait
                petName={profile.petName}
                accessory={profile.equippedAccessory}
                imageSrc={petEvo.imageSrc}
                stage={petEvo.stage}
                size="md"
              />
            )}
          </div>

          <p className="mt-4 text-xs font-semibold text-amber-700">
            {summaryData.mode === 'boss' ? 'สรุปศึกปราบบอส' : 'สรุปรอบ Speed Blitz 60 วินาที'}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {summaryData.victory
              ? `ชนะแล้ว! พิชิต ${summaryData.titleTh} สำเร็จ`
              : `เก่งมากที่สู้เต็มที่กับ ${summaryData.titleTh}`}
          </h2>
          {summaryData.bossConfig && (
            <p className="mt-2 text-sm text-slate-600">
              “{summaryData.victory ? summaryData.bossConfig.tauntVictory : 'ฝึกเพิ่มอีกนิดแล้วกลับมาท้าข้าใหม่ได้เลย!'}”
            </p>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">ตอบถูก</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {summaryData.correctCount}/{summaryData.totalAnswered}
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
                x{summaryData.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลรอบนี้</div>
              <div className="mt-1 font-mono text-sm font-bold text-amber-700 tabular-nums">
                +{summaryData.earnedCoins} เหรียญ · +{summaryData.earnedXp} XP
              </div>
            </div>
          </div>

          {summaryData.antiGuessingNote && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-left text-xs font-medium text-amber-950">
              <span className="font-bold">หมายเหตุระบบป้องกันการเดาสุ่ม: </span>
              {summaryData.antiGuessingNote}
            </div>
          )}

          {summaryData.coinBreakdown && summaryData.coinBreakdown.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-left">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span>ใบเสร็จเหรียญรอบนี้ (บันทึกเข้าบัญชีเหรียญแล้ว)</span>
                <span className="font-mono tabular-nums">รวม +{summaryData.earnedCoins} เหรียญ</span>
              </div>
              <div className="mt-2 space-y-1 text-xs text-slate-700">
                {summaryData.coinBreakdown.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span>{item.label}</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      +{item.coins} เหรียญ
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (summaryData.mode === 'boss' && summaryData.bossConfig) {
                  startBossBattle(summaryData.bossConfig);
                } else {
                  startSpeedBlitz(summaryData.blitzSubject ?? 'onet');
                }
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={() => {
                setHubTab('history');
                setPhase('HUB');
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-5 py-2.5 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              <Coins className="h-4 w-4" />
              ดูบัญชีเหรียญละเอียด
            </button>
            <button
              type="button"
              onClick={() => setPhase('HUB')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== MAIN ARENA HUB ==================== */
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ConfettiBurst triggerKey={confettiKey} />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 text-xs font-semibold text-amber-200 shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      {appliedResetNotice && (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              ผู้ดูแลระบบได้ปรับปรุงยอดเหรียญในบัญชีของคุณแล้ว
            </div>
            <p className="mt-1 text-xs text-amber-900/90 tabular-nums">
              ยอดเหรียญเดิม {appliedResetNotice.previousCoins} เหรียญ → ยอดใหม่{' '}
              <span className="font-mono font-bold">{appliedResetNotice.targetCoins} เหรียญ</span>
              {appliedResetNotice.reason ? ` · เหตุผล: ${appliedResetNotice.reason}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAppliedResetNotice(null)}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
          >
            รับทราบ
          </button>
        </div>
      )}

      {/* Central M.1 Countdown, Daily Pretest Gate & Curfew Status */}
      <GovernanceBanner compact onStartDailyPretest={onStartDailyPretest} />

      {/* Hero Companion & Status Strip (Single focal anchor) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <PetPortrait
              petName={profile.petName}
              accessory={profile.equippedAccessory}
              imageSrc={petEvo.imageSrc}
              stage={petEvo.stage}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-sky-700">ลานเกมติวสอบ · Game Arena</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-700">{petEvo.titleTh}</span>
                <span aria-hidden="true">·</span>
                <span>ระดับ {GRADE_LEVEL_LABELS[currentGrade]}</span>
                {gradePacing.strictGradePool && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-emerald-700">{gradePacing.badgeTh}</span>
                  </>
                )}
              </div>
              {gradePacing.strictGradePool && (
                <p className="mt-1 text-xs font-medium text-emerald-800">
                  {gradePacing.summaryTh}
                </p>
              )}

              <div className="mt-1 flex flex-wrap items-center gap-2">
                {editingPetName ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={petNameDraft}
                      onChange={(e) => setPetNameDraft(e.target.value)}
                      maxLength={24}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-bold text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSavePetName}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> บันทึก
                    </button>
                  </div>
                ) : (
                  <>
                    <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                      {profile.petName}
                    </h1>
                    <button
                      type="button"
                      onClick={() => {
                        setPetNameDraft(profile.petName);
                        setEditingPetName(true);
                      }}
                      aria-label="เปลี่ยนชื่อคู่หู"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>

              <p className="mt-1 text-xs text-slate-600">{petReactionLine}</p>
              <p className="mt-2 max-w-xl rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-900">
                เพดานรางวัลรวมทุกโหมด 600 เหรียญ · 900 XP/วัน · เล่นซ้ำโหมดเดิมวันนี้ รอบที่ 4 เป็นต้นไปเหลือ 60% รอบที่ 7 เป็นต้นไปเหลือ 30% · ดวลข้ามชั้นคู่เดิม นัดที่ 2 เหลือ 50% นัดที่ 3 เหลือ 25% นัดที่ 4 เป็นต้นไปเล่นเพื่อสนุก 0 เหรียญ/XP ตัวเลขรางวัลที่แสดงคือยอดที่ได้รับจริง ถ้าโดนลดหรือติดเพดานจะมีเหตุผลบอกทุกครั้ง
              </p>

              {/* Level XP & Evolution Progress */}
              <div className="mt-3 max-w-md">
                <div className="mb-1 flex items-center justify-between text-xs tabular-nums">
                  <span className="font-semibold text-slate-800">
                    Lv.{levelInfo.level} · {levelInfo.titleTh}
                  </span>
                  <span className="text-slate-500">
                    {levelInfo.currentLevelXp}/{levelInfo.nextLevelXp} XP
                    {petEvo.nextStageLevel ? ` · ร่างถัดไป Lv.${petEvo.nextStageLevel}` : ' · ร่างสูงสุด'}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-sky-600 transition-all duration-300"
                    style={{ width: `${levelInfo.progressPct}%` }}
                  />
                </div>
              </div>

              {/* Interactive Pet Care Controls */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePetAction('pet')}
                  className="inline-flex min-h-[40px] max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <Smile className="h-3.5 w-3.5 text-amber-600" />
                  ลูบหัว (ผูกพัน {profile.petAffection}/100)
                </button>
                <button
                  type="button"
                  onClick={() => handlePetAction('feed')}
                  className="inline-flex min-h-[40px] max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100"
                >
                  <Fish className="h-3.5 w-3.5 text-amber-700" />
                  ให้ขนมปลา (25 เหรียญ · +25% XP)
                </button>
                {profile.petXpBoostRuns > 0 && (
                  <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                    บัฟ XP +25% เหลือ {profile.petXpBoostRuns} รอบ
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Key Stats & Sound Control */}
          <div className="flex w-full flex-wrap items-center gap-x-6 gap-y-3 border-t border-slate-100 pt-4 xl:w-auto xl:border-t-0 xl:pt-0">
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-5 gap-y-2.5 text-left min-[480px]:grid-cols-4 xl:flex-none xl:text-right">
              <div>
                <div className="whitespace-nowrap text-xs text-slate-500">เหรียญสะสม</div>
                <div className="mt-0.5 flex items-center gap-1 break-words font-mono text-base font-bold text-amber-700 tabular-nums xl:justify-end">
                  <Coins className="h-4 w-4" />
                  {profile.coins}
                </div>
              </div>
              <div>
                <div className="whitespace-nowrap text-xs text-slate-500">หอคอยสูงสุด</div>
                <div className="mt-0.5 font-mono text-base font-bold text-indigo-700 tabular-nums">
                  ชั้น {profile.bestTowerFloor}
                </div>
              </div>
              <div>
                <div className="whitespace-nowrap text-xs text-slate-500">จับคู่สูงสุด</div>
                <div className="mt-0.5 font-mono text-base font-bold text-sky-700 tabular-nums">
                  {profile.bestMatchScore} แต้ม
                </div>
              </div>
              <div>
                <div className="whitespace-nowrap text-xs text-slate-500">บอสที่ชนะ</div>
                <div className="mt-0.5 font-mono text-base font-bold text-emerald-700 tabular-nums">
                  {Object.values(profile.bossDefeats).reduce((a, b) => a + b, 0)} ครั้ง
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleSound}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
              >
                {soundOn ? <Volume2 className="h-4 w-4 text-sky-600" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
                {soundOn ? `เสียง ${soundVolume}%` : 'ปิดเสียง'}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={soundVolume}
                aria-label="ปรับระดับเสียงเกม"
                onChange={(e) => {
                  const nextVol = setGameSoundVolume(Number(e.target.value));
                  setSoundVolume(nextVol);
                  if (nextVol > 0 && !soundOn) {
                    setSoundOn(true);
                    setGameSoundEnabled(true);
                  }
                }}
                className="w-20 accent-sky-600 cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Personal Daily Game Goal & Quota Strip (shown whenever Admin enables per-user goals) */}
      {activeGameGoal.enabled && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
                <Target className="h-4 w-4 text-emerald-700" />
                <span className="text-sm font-bold text-slate-900">เป้าหมายการเล่นเกมวันนี้</span>
                {activeGameGoal.requireExamQuestionsBeforeGame > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-emerald-700 tabular-nums">
                      ผ่านเงื่อนไขทำข้อสอบแล้ว ({mergedGoalProgress.examQuestionsToday}/{activeGameGoal.requireExamQuestionsBeforeGame} ข้อ)
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                {activeGameGoal.dailyMaxRounds > 0 && (
                  <span>
                    โควตารอบวันนี้:{' '}
                    <strong className="text-slate-900">
                      {mergedGoalProgress.gameRoundsToday} / {activeGameGoal.dailyMaxRounds} รอบ
                    </strong>
                  </span>
                )}
                {activeGameGoal.dailyMaxMinutes > 0 && (
                  <span>
                    โควตาเวลาวันนี้:{' '}
                    <strong className="text-slate-900">
                      {Math.round(goalEvaluation.gameMinutesToday)} / {activeGameGoal.dailyMaxMinutes} นาที
                    </strong>
                  </span>
                )}
                {goalEvaluation.missionActive && (
                  <span>
                    ภารกิจ:{' '}
                    <strong className="text-emerald-800">
                      ผ่านเกณฑ์ {mergedGoalProgress.qualifyingGoalRoundsToday} / {activeGameGoal.targetRounds} รอบ (แม่น ≥ {activeGameGoal.targetMinAccuracyPct}%)
                    </strong>
                  </span>
                )}
              </div>

              {activeGameGoal.noteTh && (
                <p className="text-xs text-slate-600">{activeGameGoal.noteTh}</p>
              )}
            </div>

            {goalEvaluation.missionActive && (
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="w-36 sm:w-44">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-600 tabular-nums">
                    <span>ความคืบหน้าเป้า</span>
                    <span>
                      {Math.min(
                        100,
                        Math.round(
                          (mergedGoalProgress.qualifyingGoalRoundsToday /
                            Math.max(1, activeGameGoal.targetRounds)) *
                            100
                        )
                      )}
                      %
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (mergedGoalProgress.qualifyingGoalRoundsToday /
                              Math.max(1, activeGameGoal.targetRounds)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                {goalEvaluation.missionCanClaimReward ? (
                  <button
                    type="button"
                    disabled={claimingGoalReward}
                    onClick={() => void handleClaimPersonalGoalReward()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Coins className="h-4 w-4" />
                    รับโบนัส +{activeGameGoal.bonusCoins} เหรียญ
                  </button>
                ) : mergedGoalProgress.goalRewardClaimedToday ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 whitespace-nowrap">
                    <Check className="h-4 w-4" />
                    รับโบนัสวันนี้แล้ว
                  </span>
                ) : activeGameGoal.bonusCoins > 0 ? (
                  <span className="text-xs font-semibold text-amber-800 tabular-nums whitespace-nowrap">
                    รางวัลเมื่อครบเป้า +{activeGameGoal.bonusCoins} เหรียญ
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Organized Interactive Hub Navigation (Dynamically filtered by Admin ON/OFF Toggles) */}
      <div className="space-y-2 rounded-xl bg-slate-100 p-1.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1">
            {!isP4 && (
            <button
              type="button"
              onClick={() => setHubTab('sprint30')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                hubTab === 'sprint30'
                  ? 'bg-[#0F4C81] text-white shadow-sm'
                  : 'border border-sky-200 bg-sky-50 text-[#0F4C81] hover:bg-sky-100'
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              ภารกิจ 30 วัน ม.1 &amp; O-NET
            </button>
            )}
            {(
              [
                { key: 'bosses', label: 'ปราบบอส (6)', icon: Swords },
                {
                  key: 'multiplayer',
                  label: enabledGameModes.multiplayer
                    ? 'ดวลสด · 30 คน · บอส AI'
                    : 'ดวลข้ามชั้น (ห้องเชิญ)',
                  icon: Users,
                },
                { key: 'tower', label: 'หอคอยข้อสอบ', icon: Castle },
                { key: 'match', label: 'จับคู่ศัพท์-สูตร', icon: Layers },
                { key: 'bomb', label: 'เช็กข้อลวง ถูก-ผิด', icon: ShieldAlert },
                { key: 'blitz', label: 'Speed Blitz 60 วิ', icon: Zap },
                { key: 'castle', label: 'ป้องกันป้อมความรู้', icon: Shield },
                { key: 'maze', label: 'เขาวงกตมหาปราชญ์', icon: Compass },
                { key: 'airship', label: 'เรือเหาะพิชิตฟ้า', icon: Rocket },
                { key: 'alchemy', label: 'ห้องปรุงยานักปราชญ์', icon: FlaskConical },
                { key: 'island', label: 'เกาะมหาสมบัติ', icon: Map },
                { key: 'starlight', label: 'หอดูดาวจักรวาล', icon: Telescope },
                { key: 'chrono', label: 'รถไฟด่วนกาลเวลา', icon: TrainFront },
                { key: 'reef', label: 'เรือดำน้ำใต้สมุทร', icon: Waves },
                { key: 'volcano', label: 'ฝ่าภูเขาไฟลาวา', icon: Flame },
                { key: 'cloud', label: 'เมืองเมฆาสายฟ้า', icon: Wind },
              ] as const
            )
              .filter((tab) => tab.key === 'multiplayer' ? multiplayerTabVisible : enabledGameModes[tab.key])
              .map((tab) => {
                const Icon = tab.icon;
                const active = hubTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setHubTab(tab.key)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
          </div>

          <div className="flex flex-wrap items-center gap-1 border-t border-slate-200/80 pt-1.5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-2 shrink-0">
            {(
              [
                {
                  key: 'quests',
                  label:
                    freeDailyChestReady || unclaimedQuestCount > 0
                      ? `หีบ & ภารกิจ (${(freeDailyChestReady ? 1 : 0) + unclaimedQuestCount})`
                      : 'หีบ & ภารกิจ',
                  icon: Gift,
                },
                { key: 'pet_shop', label: 'ร้านค้าคู่หู', icon: ShoppingBag },
                { key: 'history', label: 'ประวัติ · เหรียญ · อันดับ', icon: History },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = hubTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setHubTab(tab.key)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {effectiveGameAccess.isCustomOverride && effectiveGameAccess.enabledCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2.5 text-xs text-sky-900">
          <div className="font-semibold">
            สิทธิ์เข้าลานเกมเฉพาะบัญชีนี้: เปิดให้เล่นได้ {effectiveGameAccess.enabledCount} / {GAME_MODE_TOGGLE_KEYS.length} โหมดตามที่ผู้ดูแลระบบกำหนด
          </div>
        </div>
      )}

      {GAME_MODE_TOGGLE_KEYS.every((k) => !enabledGameModes[k]) && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 text-sm text-amber-950">
          <div className="font-bold">ผู้ดูแลระบบปิดโหมดเกมทั้งหมดไว้ชั่วคราว</div>
          <p className="mt-1 text-xs text-amber-900/90">
            ขณะนี้คุณยังสามารถเปิดหีบสมบัติประจำวัน รับรางวัลภารกิจ ซื้อไอเท็มคู่หู และดูประวัติคะแนนได้ตามปกติ หรือไปฝึกทำข้อสอบในเมนูโหมดฝึกฝนและจำลองสนามสอบครับ
          </p>
        </div>
      )}

      {/* TAB 0: 30-DAY M.1 & O-NET SPRINT CAMPAIGN */}
      {!isP4 && hubTab === 'sprint30' && GAME_MODE_TOGGLE_KEYS.some((k) => enabledGameModes[k]) && (
        <Sprint30CampaignPanel userId={userId} />
      )}

      {/* TAB 1: BOSS BATTLES WITH 1-3 STAR MASTERY */}
      {hubTab === 'bosses' && enabledGameModes.bosses && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {ARENA_BOSSES.map((boss) => {
            const defeats = profile.bossDefeats[boss.id] ?? 0;
            const stars = profile.bossStars[boss.id] ?? 0;
            return (
              <div
                key={boss.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div>
                  <div className="flex items-start gap-3.5">
                    <BossArtwork boss={boss} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-semibold ${boss.badgeColorClass}`}>
                        {boss.titleTh}
                      </div>
                      <h3 className="mt-0.5 text-base font-bold text-slate-900 leading-snug">
                        {boss.nameTh}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">{boss.subtitleTh}</p>
                      <div className="mt-2 flex items-center gap-1" aria-label={`ดาวความเชี่ยวชาญ ${stars} จาก 3`}>
                        {[1, 2, 3].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${
                              s <= stars
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-200'
                            }`}
                          />
                        ))}
                        <span className="ml-1 text-[11px] font-medium text-slate-500 tabular-nums">
                          {stars > 0 ? `${stars}/3 ดาว` : 'ยังไม่พิชิต'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-xs italic text-slate-600">“{boss.tauntIntro}”</p>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
                    <span>HP {boss.maxHp}</span>
                    <span aria-hidden="true">·</span>
                    <span>{boss.questionCount} ข้อ</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-amber-700">+{boss.rewardCoins} เหรียญ</span>
                    {defeats > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700">ชนะแล้ว {defeats} ครั้ง</span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loadingRun}
                  onClick={() => startBossBattle(boss)}
                  className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Swords className="h-4 w-4" />
                  {loadingBossId === boss.id ? 'กำลังจัดเตรียมด่าน...' : 'เริ่มสู้บอส'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: ENDLESS SURVIVAL TOWER */}
      {hubTab === 'tower' && enabledGameModes.tower && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!towerBannerFailed && (
              <img
                src={TOWER_FORTRESS_IMAGE_SRC}
                alt="หอคอยนักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setTowerBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300">
                โหมดผจญภัยไร้ขีดจำกัด · สถิติสูงสุดของคุณคือ ชั้นที่ {profile.bestTowerFloor}
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                หอคอยนักปราชญ์ (Endless Survival Tower)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ไต่ชั้นหอคอยไปเรื่อยๆ ด้วยหัวใจ 3 ดวง ทุกชั้นที่ 5 คือด่านมินิบอสรับเหรียญ 2 เท่า!
                เมื่อผ่านด่านมินิบอส เลือกได้ว่าจะ “รับสมบัติลงหอปลอดภัย” หรือ “เสี่ยงลุยชั้นถัดไป” เพื่อคูณรางวัลเพิ่ม!
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  { key: 'onet', title: 'หอคอย O-NET ป.6 (4 วิชา)', desc: 'คัดจากคลัง O-NET 400 ข้อ ไต่ชั้นล่ารางวัลใหญ่' },
                  { key: 'math', title: 'หอคอยคณิตศาสตร์', desc: 'ลับสมองคิดเลข เรขาคณิต โจทย์ปัญหาไต่ระดับ' },
                  { key: 'science', title: 'หอคอยวิทยาศาสตร์', desc: 'การทดลอง วงจรไฟฟ้า ดาราศาสตร์ ระบบนิเวศ' },
                  { key: 'english', title: 'หอคอยภาษาอังกฤษ', desc: 'Dialogue, Grammar, Vocabulary และ Reading' },
                  { key: 'thai', title: 'หอคอยภาษาไทย', desc: 'หลักภาษา สำนวนสุภาษิต วรรณคดี และจับใจความ' },
                  { key: 'all', title: 'หอคอยรวมทุกวิชา ม.1', desc: 'ท้าทายครบทุกวิชาเหมือนสนามสอบเข้าจริง' },
                ] as const
              ).map((entry) => (
                <div
                  key={entry.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{entry.title}</h3>
                    <p className="mt-1 text-xs text-slate-600">{entry.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      sideGameStartMsRef.current = Date.now();
                      setTowerSubject(entry.key);
                      setPhase('TOWER_CLIMB');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `หอคอยเอาตัวรอด: ${entry.title}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มปีนหอคอยเอาตัวรอด (${entry.title})`,
                        detail: entry.desc,
                      });
                      window.setTimeout(() => {
                        void captureAndUploadScreenSnapshot({
                          moduleKey: 'game_arena',
                          screenLabel: `หอคอยเอาตัวรอด: ${entry.title}`,
                          activityState: 'IN_GAME',
                          triggerReason: 'game_start',
                        });
                      }, 900);
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Castle className="h-3.5 w-3.5 text-amber-300" />
                    เริ่มปีนหอคอย
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SPEED MATCH-PAIR BLITZ */}
      {hubTab === 'match' && enabledGameModes.match && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-indigo-700">
              มินิเกม 2D เล่นเพลิน 45 วินาที · จำศัพท์และสูตรแม่นขึ้นทันที
            </div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              จับคู่สายฟ้า (Vocab & Formula Match Blitz)
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              แตะจับคู่การ์ดโจทย์กับคำตอบให้ไวที่สุด เคลียร์ครบ 6 คู่รับเวลาเพิ่มทันที +8 วินาที
              พร้อมสะสมคอมโบ เหรียญ และ XP! สถิติสูงสุดตอนนี้:{' '}
              <span className="font-mono font-bold text-indigo-700 tabular-nums">
                {profile.bestMatchScore} คะแนน
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {MATCH_DECKS.map((deck) => (
              <div
                key={deck.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-5"
              >
                <div>
                  <div className={`text-xs font-semibold ${deck.badgeColorClass}`}>
                    {deck.pairs.length} คู่ในสำรับ
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">{deck.titleTh}</h3>
                  <p className="mt-1.5 text-xs text-slate-600">{deck.subtitleTh}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sideGameStartMsRef.current = Date.now();
                    setMatchDeckId(deck.id);
                    setPhase('MATCH_BLITZ');
                    void logUserActivityEvent({
                      category: 'GAME',
                      eventType: 'GAME_STARTED',
                      moduleKey: 'game_arena',
                      screenLabel: `จับคู่สายฟ้า: ${deck.titleTh}`,
                      activityState: 'IN_GAME',
                      title: `เริ่มจับคู่สายฟ้า (${deck.titleTh})`,
                      detail: deck.subtitleTh,
                    });
                    window.setTimeout(() => {
                      void captureAndUploadScreenSnapshot({
                        moduleKey: 'game_arena',
                        screenLabel: `จับคู่สายฟ้า: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        triggerReason: 'game_start',
                      });
                    }, 900);
                  }}
                  className="mt-5 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
                >
                  <Layers className="h-4 w-4" />
                  เริ่มจับคู่สายฟ้า
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: SPEED BLITZ 60 SECONDS */}
      {hubTab === 'blitz' && enabledGameModes.blitz && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-sky-700">โหมดเล่นสั้น 1 นาที · ไม่น่าเบื่อ</div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              Speed Blitz 60 วินาที — ตอบไวรับเวลาเพิ่ม
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              แข่งกับเวลา 60 วินาที ตอบถูกติดกันครบทุก 3 ข้อ (Combo x3, x6, x9) รับโบนัสเวลาเพิ่มทันที +5 วินาที
              พร้อมเหรียญและ XP คูณเพิ่ม! สถิติสูงสุดของคุณตอนนี้คือ{' '}
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {profile.bestBlitzScore} ข้อ
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                { key: 'onet', title: 'O-NET ป.6 รวม 4 วิชา', desc: 'สุ่มจากคลัง O-NET 400 ข้อ' },
                { key: 'math', title: 'คณิตศาสตร์สายฟ้า', desc: 'คิดเลขไว เศษส่วน ร้อยละ เรขาคณิต' },
                { key: 'science', title: 'วิทยาศาสตร์สายฟ้า', desc: 'ไฟฟ้า การแยกสาร แสง ดาราศาสตร์' },
                { key: 'english', title: 'ภาษาอังกฤษสายฟ้า', desc: 'Dialogue, Grammar, Vocabulary' },
                { key: 'thai', title: 'ภาษาไทยสายฟ้า', desc: 'หลักภาษา สำนวน คำราชาศัพท์' },
                { key: 'all', title: 'รวมทุกวิชา ม.1 (6 วิชา)', desc: 'สุ่มครบทุกหมวดท้าทายความไว' },
              ] as const
            ).map((card) => (
              <div
                key={card.key}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{card.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">{card.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={loadingRun}
                  onClick={() => startSpeedBlitz(card.key)}
                  className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Zap className="h-3.5 w-3.5" />
                  เริ่ม Speed Blitz 60 วิ
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: TREASURE CHEST, DAILY QUESTS & BADGES */}
      {hubTab === 'quests' && (
        <div className="space-y-6">
          {/* Daily Treasure Chest Gacha */}
          <div className="rounded-2xl border border-amber-300 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 p-5 text-white sm:p-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-amber-400/50 bg-slate-800">
                  {!chestImgFailed ? (
                    <img
                      src={TREASURE_CHEST_IMAGE_SRC}
                      alt="หีบสมบัติลานเกม"
                      referrerPolicy="no-referrer"
                      onError={() => setChestImgFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-amber-300">
                      <PackageOpen className="h-10 w-10" />
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-xs font-semibold text-amber-300 tabular-nums">
                    หีบสมบัติประจำวัน · โควตาวันนี้ {chestQuota.usedToday}/{chestQuota.maxPerDay} ครั้ง (เปิดสะสม {profile.chestsOpened} ครั้ง)
                  </div>
                  <h2 className="mt-0.5 text-lg font-bold sm:text-xl">
                    ลุ้นชุดตัวช่วย บัฟ XP และของแต่งตัวคู่หูหายาก!
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    เปิดฟรีวันละ 1 ครั้ง + ใช้ {CHEST_SPIN_COST} เหรียญเปิดเพิ่มได้สูงสุด 2 ครั้ง/วัน (จำกัดรวม {MAX_DAILY_CHEST_OPENS} ครั้ง/วัน เพื่อความสมดุล)
                  </p>
                  <p className="mt-1 text-xs font-semibold text-amber-200">
                    ใช้เฉพาะเหรียญในเกมที่ได้จากการเรียนเท่านั้น ไม่ใช้เงินจริง และซื้อเหรียญด้วยเงินจริงไม่ได้ รางวัลจากหีบใช้ในเกมเท่านั้น
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={chestQuota.remainingToday <= 0}
                onClick={handleOpenTreasureChest}
                className={`inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300 ${
                  freeDailyChestReady
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                <PackageOpen className="h-4 w-4" />
                {chestQuota.remainingToday <= 0
                  ? `ครบโควตาวันนี้แล้ว (${chestQuota.usedToday}/${chestQuota.maxPerDay})`
                  : freeDailyChestReady
                  ? 'เปิดหีบฟรีประจำวัน!'
                  : `เปิดหีบเพิ่ม (${CHEST_SPIN_COST} เหรียญ · เหลือ ${chestQuota.remainingToday} ครั้ง)`}
              </button>
            </div>

            {lastChestReward && (
              <div className="mt-4 rounded-xl border border-amber-400/40 bg-white/10 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-amber-200">
                    {lastChestReward.titleTh}
                  </div>
                  <span className="font-mono text-xs font-semibold text-amber-300">
                    {lastChestReward.rarity === 'epic'
                      ? 'ระดับตำนาน'
                      : lastChestReward.rarity === 'rare'
                      ? 'ระดับหายาก'
                      : 'รางวัลพิเศษ'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-200">{lastChestReward.detailTh}</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">ภารกิจประจำวัน (Daily Quests)</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    รีเซ็ตใหม่ทุกวัน ทำครบแล้วกดเปิดกล่องสมบัติรับเหรียญและ XP
                  </p>
                </div>
                <Gift className="h-5 w-5 text-amber-600" />
              </div>

              <div className="mt-4 space-y-3">
                {profile.dailyQuests.map((q) => {
                  const done = q.progress >= q.target;
                  const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">{q.titleTh}</div>
                          <div className="mt-1 text-xs text-slate-500 tabular-nums">
                            ความคืบหน้า {q.progress}/{q.target} · รางวัล +{q.rewardCoins} เหรียญ / +
                            {q.rewardXp} XP
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!done || q.claimed}
                          onClick={() => handleClaimQuest(q.id)}
                          className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                            q.claimed
                              ? 'bg-emerald-50 text-emerald-700'
                              : done
                              ? 'bg-amber-500 text-white hover:bg-amber-600'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {q.claimed ? 'รับแล้ว' : done ? 'เปิดกล่องรางวัล' : 'กำลังทำ'}
                        </button>
                      </div>
                      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            done ? 'bg-emerald-500' : 'bg-sky-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">เหรียญตราความสำเร็จ (Badges)</h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    ปลดล็อกแล้ว {profile.unlockedBadges.length}/{ARENA_BADGES.length} เหรียญตรา
                  </p>
                </div>
                <Award className="h-5 w-5 text-indigo-600" />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ARENA_BADGES.map((badge) => {
                  const unlocked = profile.unlockedBadges.includes(badge.id);
                  return (
                    <div
                      key={badge.id}
                      className={`rounded-xl border p-3.5 ${
                        unlocked
                          ? 'border-amber-300 bg-amber-50/50'
                          : 'border-slate-200 bg-slate-50/40 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Trophy
                          className={`h-4 w-4 shrink-0 ${
                            unlocked ? 'text-amber-600' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-bold text-slate-900">{badge.titleTh}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{badge.descTh}</p>
                      <div className="mt-2 text-[11px] font-semibold text-slate-500">
                        {unlocked ? 'ปลดล็อกแล้ว' : 'ยังไม่ปลดล็อก'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PET ACCESSORY & POWER-UP SHOP */}
      {hubTab === 'pet_shop' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  ร้านไอเท็มตัวช่วยในเกม (Power-Ups)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  ใช้เหรียญที่สะสมจากการตอบข้อสอบมาเติมตัวช่วยไว้ใช้ตอนสู้บอสหรือ Speed Blitz
                </p>
              </div>
              <div className="font-mono text-sm font-bold text-amber-700 tabular-nums">
                เหรียญคงเหลือ: {profile.coins} เหรียญ
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {POWER_UP_SHOP.map((item) => {
                const count = profile.powerUps[item.key] ?? 0;
                return (
                  <div
                    key={item.key}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                        <span className="font-semibold text-slate-900">{item.nameTh}</span>
                        <span>มีอยู่ {count} ชิ้น</span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600">{item.shortDescTh}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuyPowerUp(item.key, item.costCoins, item.nameTh)}
                      className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Coins className="h-3.5 w-3.5 text-amber-300" />
                      ซื้อเพิ่ม ({item.costCoins} เหรียญ)
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  ตู้เสื้อผ้าคู่หู “{profile.petName}”
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  สะสมเหรียญปลดล็อกเครื่องแต่งกายและฉายาให้คู่หูติวสอบของคุณ
                </p>
              </div>
              <Sparkles className="h-5 w-5 text-amber-600" />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PET_ACCESSORIES.map((acc) => {
                const owned = profile.ownedAccessories.includes(acc.id);
                const equipped = profile.equippedAccessory === acc.id;
                return (
                  <div
                    key={acc.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 ${
                      equipped
                        ? 'border-amber-400 bg-amber-50/50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{acc.nameTh}</h3>
                        <Shield className="h-4 w-4 shrink-0 text-amber-600" />
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{acc.descriptionTh}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuyOrEquipAccessory(acc.id, acc.costCoins)}
                      className={`mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        equipped
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : owned
                          ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                          : 'bg-amber-500 text-white hover:bg-amber-600'
                      }`}
                    >
                      {equipped
                        ? 'กำลังสวมใส่ (กดเพื่อถอด)'
                        : owned
                        ? 'สวมใส่ให้คู่หู'
                        : `ปลดล็อก (${acc.costCoins} เหรียญ)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB: BOMB DEFUSAL TRUE/FALSE */}
      {hubTab === 'bomb' && enabledGameModes.bomb && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!bombBannerFailed && (
              <img
                src={BOMB_DEFUSAL_IMAGE_SRC}
                alt="โหมดกู้ระเบิดความรู้ ถูก-ผิด"
                referrerPolicy="no-referrer"
                onError={() => setBombBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                โหมดใหม่ล่าสุด · สถิติสูงสุดของคุณคือ กู้สำเร็จ {profile.bestBombScore} ลูก
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                กู้ระเบิดความรู้ ถูก-ผิด (Knowledge Bomb Defusal)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                อ่านข้อความความรู้ O-NET ป.6 และสอบเข้า ม.1 แล้วตัดสินใจตัดสาย “จริง” หรือ “เท็จ” ให้ทันก่อนชนวนหมด!
                ตอบไวรับโบนัสแต้มเกมเพิ่ม ทุกครบ 5 ลูกผ่านเวฟรับแจ็กพอต +30 แต้มและฟื้นโล่ป้องกันทันที เหรียญรางวัลจริงสูงสุด 70 เหรียญต่อรอบ
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {BOMB_DECK_META.map((deck) => (
                <div
                  key={deck.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBombDeckKey(deck.key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('BOMB_DEFUSAL');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `กู้ระเบิดความรู้: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเล่นกู้ระเบิดความรู้: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                    เริ่มภารกิจกู้ระเบิด
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: REAL-TIME MULTIPLAYER ARENA (PvP 1v1, 30p Tournament, 2v2, 4-Tier AI Boss) */}
      {hubTab === 'multiplayer' && multiplayerTabVisible && (
        <MultiplayerArenaPanel
          currentUserId={userId}
          defaultGradeLevel={currentGrade}
          crossGradeInviteOnly={!enabledGameModes.multiplayer}
        />
      )}

      {/* TAB: 2D ARCADE — CASTLE DEFENSE */}
      {hubTab === 'castle' && enabledGameModes.castle && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!castleBannerFailed && (
              <img
                src={CASTLE_DEFENSE_IMAGE_SRC}
                alt="ป้องกันป้อมปราการความรู้"
                referrerPolicy="no-referrer"
                onError={() => setCastleBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                โหมด 2D Tower Defense · สถิติสูงสุดของคุณคือ ผ่านคลื่นที่ {profile.bestCastleWave}
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                ป้องกันป้อมปราการความรู้ (Castle Knowledge Defense)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ยิงปืนใหญ่ความรู้สกัดทัพมอนสเตอร์ 3 เลน 5 คลื่นต่อเนื่อง! ตอบถูกโจมตีแรงพร้อมชาร์จสกิลแช่แข็ง ซ่อมกำแพง และฝนดาวตก
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {CASTLE_DECK_META.map((deck) => (
                <div
                  key={deck.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCastleDeckKey(deck.key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('CASTLE_DEFENSE');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `ป้องกันป้อมความรู้: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเล่นป้องกันป้อมความรู้: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Shield className="h-3.5 w-3.5 text-amber-300" />
                    เริ่มป้องกันป้อม
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — SCHOLAR MAZE */}
      {hubTab === 'maze' && enabledGameModes.maze && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!mazeBannerFailed && (
              <img
                src={MAZE_ESCAPE_IMAGE_SRC}
                alt="เขาวงกตมหาปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setMazeBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-emerald-300 tabular-nums">
                โหมด 2D Dungeon Explorer · สถิติสูงสุดของคุณคือ ผ่านชั้นที่ {profile.bestMazeFloor}
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                เขาวงกตมหาปราชญ์ (Scholar Maze Escape)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                บังคับคู่หูเดินสำรวจแผนที่เขาวงกต 5 ชั้น ไขรหัสประตูความรู้และเก็บหีบสมบัติลับเพื่อหาประตูวาร์ปสู่ชั้นถัดไป
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {MAZE_DECK_META.map((deck) => (
                <div
                  key={deck.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMazeDeckKey(deck.key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('MAZE_ESCAPE');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `เขาวงกตมหาปราชญ์: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเล่นเขาวงกตมหาปราชญ์: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Compass className="h-3.5 w-3.5 text-emerald-300" />
                    เข้าสู่เขาวงกต
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — SKY AIRSHIP RACE */}
      {hubTab === 'airship' && enabledGameModes.airship && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!airshipBannerFailed && (
              <img
                src={AIRSHIP_RACE_IMAGE_SRC}
                alt="เรือเหาะพิชิตฟ้า"
                referrerPolicy="no-referrer"
                onError={() => setAirshipBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-sky-300 tabular-nums">
                โหมด 2D Turbo Racing · สถิติสูงสุดของคุณคือ {profile.bestAirshipScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                เรือเหาะพิชิตฟ้า (Sky Airship Grand Prix)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ซิ่งเรือเหาะความเร็วสูงระยะทาง 1,000 เมตร แข่งกับนักบิน AI 3 ลำ ตอบไวสะสมเกจ Nitro พุ่งทะยานเข้าเส้นชัยอันดับ 1!
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {AIRSHIP_DECK_META.map((deck) => (
                <div
                  key={deck.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAirshipDeckKey(deck.key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('AIRSHIP_RACE');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `เรือเหาะพิชิตฟ้า: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มแข่งเรือเหาะพิชิตฟ้า: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Rocket className="h-3.5 w-3.5 text-sky-300" />
                    ออกบินแข่งขัน
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — ALCHEMY FORGE */}
      {hubTab === 'alchemy' && enabledGameModes.alchemy && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!alchemyBannerFailed && (
              <img
                src={ALCHEMY_FORGE_IMAGE_SRC}
                alt="ห้องปรุงยานักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setAlchemyBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-violet-300 tabular-nums">
                โหมด 2D Formula Crafter · สถิติสูงสุดของคุณคือ {profile.bestAlchemyScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                ห้องปรุงยานักปราชญ์ (Scholar Alchemy Forge)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                เลือกหยดขวดสูตรคณิต วิทย์ และศัพท์อังกฤษ 2 ขวดลงหม้อต้มให้ตรงตามตำรา สะสมคอมโบปลุกโหมดหม้อทองคำ ×2 คะแนน!
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {ALCHEMY_DECK_META.map((deck) => (
                <div
                  key={deck.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAlchemyDeckKey(deck.key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('ALCHEMY_FORGE');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `ห้องปรุงยานักปราชญ์: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเล่นห้องปรุงยานักปราชญ์: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <FlaskConical className="h-3.5 w-3.5 text-violet-300" />
                    เข้าห้องปรุงยา
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — TREASURE ISLAND */}
      {hubTab === 'island' && enabledGameModes.island && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!islandBannerFailed && (
              <img
                src={TREASURE_ISLAND_IMAGE_SRC}
                alt="เกาะมหาสมบัติความรู้"
                referrerPolicy="no-referrer"
                onError={() => setIslandBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                โหมด 2D Board Expedition · สถิติสูงสุดของคุณคือ {profile.bestIslandScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                เกาะมหาสมบัติความรู้ (Treasure Island Expedition)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ทอยลูกเต๋าเดินสำรวจ 24 ช่องบนเกาะสมบัติ เก็บอัญมณี โหนซิปไลน์ ฝ่าพายุทราย และตอบคำถามพิชิตวิหาร ม.1 ให้สำเร็จ
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(Object.entries(ISLAND_DECK_META) as Array<
                [IslandDeckKey, (typeof ISLAND_DECK_META)[IslandDeckKey]]
              >).map(([key, deck]) => (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-amber-700">{deck.badgeText}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIslandDeckKey(key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('TREASURE_ISLAND');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `เกาะมหาสมบัติความรู้: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มผจญภัยเกาะมหาสมบัติ: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Map className="h-3.5 w-3.5 text-amber-300" />
                    ออกเรือล่าสมบัติ
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — STARLIGHT SHIELD */}
      {hubTab === 'starlight' && enabledGameModes.starlight && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!starlightBannerFailed && (
              <img
                src={STARLIGHT_SHIELD_IMAGE_SRC}
                alt="หอดูดาวพิทักษ์จักรวาล"
                referrerPolicy="no-referrer"
                onError={() => setStarlightBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-cyan-300 tabular-nums">
                โหมด 2D Space Shooter · สถิติสูงสุดของคุณคือ {profile.bestStarlightScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                หอดูดาวพิทักษ์จักรวาล (Starlight Shield Observatory)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ยิงลำแสงดาวตกคำตอบที่ถูกต้องข้าม 3 ช่องวงโคจร ปกป้องโดมหอดูดาว และปลดปล่อย Supernova เคลียร์อุกกาบาตบอส!
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(Object.entries(STARLIGHT_DECK_META) as Array<
                [StarlightDeckKey, (typeof STARLIGHT_DECK_META)[StarlightDeckKey]]
              >).map(([key, deck]) => (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-cyan-700">{deck.badgeText}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStarlightDeckKey(key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('STARLIGHT_SHIELD');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `หอดูดาวพิทักษ์จักรวาล: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเล่นหอดูดาวพิทักษ์จักรวาล: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Telescope className="h-3.5 w-3.5 text-cyan-300" />
                    เข้าประจำการหอดูดาว
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — CHRONO EXPRESS RAILWAY */}
      {hubTab === 'chrono' && enabledGameModes.chrono && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!chronoBannerFailed && (
              <img
                src={CHRONO_EXPRESS_IMAGE_SRC}
                alt="รถไฟด่วนกาลเวลา ม.1"
                referrerPolicy="no-referrer"
                onError={() => setChronoBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                โหมด 2D Track-Switch Express · สถิติสูงสุดของคุณคือ {profile.bestChronoScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                รถไฟด่วนกาลเวลา ม.1 (Chrono Express Railway)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                สับรางรถไฟด่วนข้าม 3 ช่องประแจ 12 สถานี ฝ่าสะพานด่วนพิเศษทุก 4 สถานี เปิดโหมด Golden Express ×2 และใช้เบรกไอน้ำชะลอเวลาเมื่อเจอโจทย์ยาก!
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(Object.entries(CHRONO_DECK_META) as Array<
                [ChronoDeckKey, (typeof CHRONO_DECK_META)[ChronoDeckKey]]
              >).map(([key, deck]) => (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-amber-700">{deck.badgeText}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setChronoDeckKey(key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('CHRONO_EXPRESS');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `รถไฟด่วนกาลเวลา ม.1: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเดินรถไฟด่วนกาลเวลา: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <TrainFront className="h-3.5 w-3.5 text-amber-300" />
                    ออกเดินรถไฟด่วน
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — ABYSSAL REEF EXPLORER */}
      {hubTab === 'reef' && enabledGameModes.reef && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-950 sm:h-56">
            {!reefBannerFailed && (
              <img
                src={DEEP_SEA_REEF_IMAGE_SRC}
                alt="เรือดำน้ำใต้สมุทรความรู้"
                referrerPolicy="no-referrer"
                onError={() => setReefBannerFailed(true)}
                className="h-full w-full object-cover opacity-85"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-cyan-950/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-cyan-300 tabular-nums">
                โหมด 2D Deep-Sea Explorer · สถิติสูงสุดของคุณคือ {profile.bestReefScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                เรือดำน้ำใต้สมุทรความรู้ (Abyssal Reef Explorer)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                บังคับเรือดำน้ำสำรวจ 12 โซนความลึก (100–1,200 ม.) ลอดประตูมุกคำตอบที่ถูกต้อง ใช้เรดาร์โซนาร์ตัดตัวลวง เบรกระแสน้ำชะลอเวลา และเก็บสมบัติโบราณใต้บาดาล
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(Object.entries(REEF_DECK_META) as Array<
                [ReefDeckKey, (typeof REEF_DECK_META)[ReefDeckKey]]
              >).map(([key, deck]) => (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-cyan-700">{deck.badgeText}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReefDeckKey(key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('DEEP_SEA_REEF');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `เรือดำน้ำใต้สมุทรความรู้: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มภารกิจเรือดำน้ำใต้สมุทร: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Waves className="h-3.5 w-3.5 text-cyan-300" />
                    เริ่มภารกิจดำน้ำ
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — VOLCANO CORE ESCAPE */}
      {hubTab === 'volcano' && enabledGameModes.volcano && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-950 sm:h-56">
            {!volcanoBannerFailed && (
              <img
                src={VOLCANO_ESCAPE_IMAGE_SRC}
                alt="ฝ่าภูเขาไฟลาวาความรู้"
                referrerPolicy="no-referrer"
                onError={() => setVolcanoBannerFailed(true)}
                className="h-full w-full object-cover opacity-85"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-orange-950/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                โหมด 2D Volcano Core Escape · สถิติสูงสุดของคุณคือ {profile.bestVolcanoScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                ฝ่าภูเขาไฟลาวาความรู้ (Volcano Core Escape)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ไต่สะพานคริสตัลออบซิเดียน 12 แท่นหนีลาวาที่กำลังพุ่งสูง ตอบโจทย์ 6 วิชาเปิดเกราะ Overdrive ×1.35 สะสมผลึกภูเขาไฟ 12 ชิ้น พร้อมกระดาษทดในตัว
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(Object.entries(VOLCANO_DECK_META) as Array<
                [VolcanoDeckKey, (typeof VOLCANO_DECK_META)[VolcanoDeckKey]]
              >).map(([key, deck]) => (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-orange-700">{deck.badgeText}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setVolcanoDeckKey(key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('VOLCANO_ESCAPE');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `ฝ่าภูเขาไฟลาวาความรู้: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มภารกิจฝ่าภูเขาไฟลาวา: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Flame className="h-3.5 w-3.5 text-amber-300" />
                    เริ่มภารกิจฝ่าภูเขาไฟ
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: 2D ARCADE — CLOUD KINGDOM GLIDER */}
      {hubTab === 'cloud' && enabledGameModes.cloud && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-950 sm:h-56">
            {!cloudBannerFailed && (
              <img
                src={CLOUD_GLIDER_IMAGE_SRC}
                alt="เมืองเมฆาพิทักษ์สายฟ้า"
                referrerPolicy="no-referrer"
                onError={() => setCloudBannerFailed(true)}
                className="h-full w-full object-cover opacity-85"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-sky-950/40 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-sky-300 tabular-nums">
                โหมด 2D Cloud Kingdom Glider · สถิติสูงสุดของคุณคือ {profile.bestCloudScore} คะแนน
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                เมืองเมฆาพิทักษ์สายฟ้า (Cloud Kingdom Glider)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                กางปีกพลังงานแสงอาทิตย์พุ่งผ่านวงแหวนสายลม 12 ด่านเหนือเกาะลอยฟ้า ตอบโจทย์ 6 วิชาเปิดสายลมส่ง ×1.4 พร้อมสกิลสายลมใบ้คำฟรี 1 ครั้ง สะสมขนนกสายฟ้า 12 ชิ้น และกระดาษทดในตัว
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(Object.entries(CLOUD_DECK_META) as Array<
                [CloudDeckKey, (typeof CLOUD_DECK_META)[CloudDeckKey]]
              >).map(([key, deck]) => (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-sky-700">{deck.badgeText}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCloudDeckKey(key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('CLOUD_GLIDER');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `เมืองเมฆาพิทักษ์สายฟ้า: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มภารกิจเมืองเมฆาพิทักษ์สายฟ้า: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0B3A63] whitespace-nowrap"
                  >
                    <Wind className="h-3.5 w-3.5 text-sky-200" />
                    ออกบินสู่เมืองเมฆา
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: FULL GAME HISTORY & DETAILED COIN LEDGER */}
      {hubTab === 'history' && (
        <GameHistoryLedgerPanel
          userId={userId}
          profile={profile}
          refreshSignal={ledgerRefreshKey}
        />
      )}
    </div>
  );
};
