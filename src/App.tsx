import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardCheck,
  Database,
  BookOpen,
  FileSpreadsheet,
  Target,
  Zap,
  BookMarked,
  History,
  Sparkles,
  Users,
  Settings,
  Menu,
  X,
  Play,
  Flame,
  Calendar,
  School,
  Library,
  ShieldCheck,
  LogOut,
  Bell,
  Gamepad2,
  Calculator,
  Lock,
  ClipboardList,
  FlaskConical,
  Languages,
  HardDriveDownload,
  Clock,
  MoonStar,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AdminSecurityState,
  AppDatabase,
  CloudProvisionState,
  DailyPretestState,
  Difficulty,
  ErrorCauseKey,
  ExamModeType,
  ExamSession,
  GRADE_LEVEL_FULL_LABELS,
  GRADE_LEVEL_LABELS,
  GradeLevel,
  LearningResourceItem,
  ModuleKey,
  Question,
  SUBJECTS,
  StudentProfile,
  StudyPlanState,
  SubjectKey,
  TargetSchool,
  UnseenShortfallProposal,
  UnseenShortfallResolution,
  normalizeGradeLevel,
} from './types/exam';
import { AuthUser, UserRole } from './types/auth';
import {
  STORAGE_KEY,
  buildBackupSnapshot,
  computeChecksum,
  createExamSession,
  createInitialDatabase,
  createLogEntry,
  finalizeExamSession,
  preserveSecretsOnRestore,
  runWatchdogAndRepair,
} from './lib/storageEngine';
import { APP_BRAND_NAME, APP_VERSION_TAG } from './lib/appVersion';
import type { ScopeInspectionResult } from './lib/googleWorkspaceScopes';
// Firebase (Drive/Sheets OAuth ของแอดมิน) โหลดแบบ lazy เฉพาะแอดมินใช้
// ไม่ให้ติด bundle หลักที่นักเรียนต้องโหลดครั้งแรก
type GoogleAuthModule = typeof import('./lib/googleAuth');
let googleAuthModulePromise: Promise<GoogleAuthModule> | null = null;
function loadGoogleAuth(): Promise<GoogleAuthModule> {
  if (!googleAuthModulePromise) googleAuthModulePromise = import('./lib/googleAuth');
  return googleAuthModulePromise;
}
function clearCachedAccessToken(): void {
  if (googleAuthModulePromise) {
    void googleAuthModulePromise.then((m) => m.clearCachedAccessToken()).catch(() => undefined);
  }
}
import {
  ApiVerificationResult,
  syncIncrementalQuestionsToSheets,
  verifyWorkspaceApiAccess,
} from './lib/googleWorkspace';
import {
  applySpacedRepetitionResult,
  recordDailyPretestCompletion,
} from './lib/adaptiveEngine';
import { inferSystemErrorCause } from './lib/masteryEngine';
import {
  PersistentAuthResult,
  approveAdminQuestion,
  getSharedQuestions,
  loadStudentState,
  logoutSession,
  queueAdminQuestions,
  rejectAdminQuestion,
  saveStudentState,
  subscribeAuthSession,
} from './lib/authClient';
import {
  createSecureExamSession,
  deleteSecureExamSession,
  fetchActiveMasteryPolicy,
  fetchQuestionMetadata,
  getSecureExamResult,
  getSecureExamSession,
  listSecureExamSessions,
  markSecureExamUnknown,
  restoreSecureExamSession,
  saveSecureExamAnswer,
  skipSecureExamQuestion,
  submitSecureExamSession,
  syncSecureExamProgress,
} from './lib/secureExamClient';
import { storePretestPassToken } from './lib/pretestPassToken';
import { getDailyPretestPolicy } from './lib/pretestGradePolicy';
import {
  ActivityLiveState,
  captureAndUploadScreenSnapshot,
  getSnapshotTiming,
  markSnapshotSkipped,
  logUserActivityEvent,
  sendActivityHeartbeat,
} from './lib/activityMonitorClient';
import { shouldAttemptSnapshot } from './lib/snapshotFreshness';
import { getLevelInfo, loadArenaProfile } from './lib/gameArenaEngine';
import { setActiveMasteryPolicy } from './lib/masteryEngine';
import { normalizeCalendarDateYmd } from './lib/dateUtils';
import { isAttemptCounted } from './lib/reportMetrics';
import { OFFLINE_PRACTICE_POOL } from './data/offlinePracticePool';
import { testFirestoreConnection } from './lib/firebaseClient';
import {
  BrowserNotificationPermissionState,
  dismissReminderToday,
  dispatchScheduledBrowserNotifications,
  evaluateExamReminders,
  getBrowserNotificationPermission,
  isReminderDismissedToday,
  requestBrowserNotificationPermission,
} from './lib/reminderEngine';
import { ExamRunner } from './components/ExamRunner';
import StudentTopBar from './components/StudentTopBar';
import { foundationDailyTarget } from './lib/foundationDailyTarget';
import { isRetryableSyncStatus, syncRetryDelayMs } from './lib/loginRateLimitPolicy';
import {
  BACKGROUND_LEADER_KEY,
  SYNC_COALESCE_MS,
  clearForegroundBusy,
  markBackgroundCooldown,
  markForegroundBusy,
  mergedRateNotice,
  parseLeaderRecord,
  shouldClaimLeadership,
  shouldRunBackground,
  syncPayloadFingerprint,
} from './lib/backgroundTrafficPolicy';
import { formatBankCount, useQuestionBankStats } from './lib/questionBankStats';
import { fetchGovernanceStatus } from './lib/governanceClient';
import type { AccessGateDto } from './lib/governanceClient';
import { UnseenShortfallDialog } from './components/UnseenShortfallDialog';
import { DashboardView } from './views/DashboardView';
import { ExamCenterView } from './views/ExamCenterView';
import { QuestionBankView } from './views/QuestionBankView';
import {
  ExamHistoryView,
  SmartLearningView,
  WeakPointView,
  WrongBookView,
} from './views/LearningModulesView';
const ParentDashboardView = React.lazy(() =>
  import('./views/ParentDashboardView').then((m) => ({ default: m.ParentDashboardView }))
);
const AdminCenterView = React.lazy(() =>
  import('./views/AdminCenterView').then((m) => ({ default: m.AdminCenterView }))
);
import {
  DailyPretestView,
  LearningResourcesView,
  SchoolTargetsView,
  StudyPlanner90View,
} from './views/V30ModulesView';
import { AuthView } from './views/AuthView';
import { AccountSecurityView } from './views/AccountSecurityView';
import { SelfPasswordPanel } from './components/AdminPasswordModals';
const GameArenaView = React.lazy(() =>
  import('./views/GameArenaView').then((m) => ({ default: m.GameArenaView }))
);
import { MathFunLabView } from './views/MathFunLabView';
import { EnglishFunLabView } from './views/EnglishFunLabView';
import { LearningBoosterHubView } from './views/LearningBoosterHubView';
import { ScienceFunLabView } from './views/ScienceFunLabView';
const OfflinePackView = React.lazy(() =>
  import('./views/OfflinePackView').then((m) => ({ default: m.OfflinePackView }))
);
const lazyViewFallback = (
  <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm font-medium text-slate-600">
    กำลังโหลดหน้านี้...
  </div>
);
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { StudentComfortTools } from './components/StudentComfortTools';
import {
  OfflinePackMeta,
  decryptAndHydrateOfflineSessionQuestions,
  enqueueOfflineExamSync,
  getLastAuthenticatedUserForOffline,
  getOfflineForceModePref,
  getOfflineSeenQuestionIds,
  getStoredOfflinePackMeta,
  isOfflineUser,
  listOfflinePendingSyncItems,
  loadInstalledOfflinePack,
  markAllOfflineSyncItemsSynced,
  recordOfflineSeenQuestionIds,
  clearLastAuthenticatedUserForOffline,
  saveLastAuthenticatedUserForOffline,
  selectEncryptedOfflineExamSet,
} from './lib/offlinePackStore';
import { ActiveLiveAlert, LiveControlOverlay } from './components/LiveControlOverlay';
import { AppUpdateOverlay } from './components/AppUpdateOverlay';
import { VisibleToastStack } from './components/VisibleToastStack';
import { ProblemReportButton } from './components/ProblemReportButton';
import { visibleToastAutoDismissMs } from './lib/visibleToastPolicy';
import {
  PendingAppRefreshRequest,
  applyAppUpdate,
  buildUpdateFingerprint,
  checkForServerAppUpdate,
  getHandledForceRefreshSeq,
  hasAttemptedUpdate,
  isRecentForceRefresh,
  subscribeServiceWorkerUpdateReady,
} from './lib/appUpdater';
import { decideUpdateAction } from './lib/updatePolicy';
import { acknowledgeLiveAlert, subscribeLiveUserControl } from './lib/userControlClient';
import {
  getVisibleActiveSessions,
  hasPassedDailyPretestToday,
} from './lib/dailyMission';
import { getBangkokDateKeyFromIso } from './lib/userControlTypes';
import type { GlobalLiveControlRecord, UserControlRecord } from './lib/userControlTypes';
import { fetchMyMathFoundationProgress } from './lib/mathFunLabClient';
import {
  UserMathFoundationProgress,
  createDefaultMathFoundationProgress,
  evaluateMathFoundationGate,
} from './lib/mathFunLabTypes';
import { fetchMyEnglishFoundationProgress } from './lib/englishFunLabClient';
import {
  UserEnglishFoundationProgress,
  createDefaultEnglishFoundationProgress,
  evaluateEnglishFoundationGate,
} from './lib/englishFunLabTypes';
import { fetchMyScienceFoundationProgress } from './lib/scienceFunLabClient';
import {
  UserScienceFoundationProgress,
  createDefaultScienceFoundationProgress,
  evaluateScienceFoundationGate,
} from './lib/scienceFunLabTypes';
import { fetchMyLearningSuite } from './lib/learningSuiteClient';
import {
  getDefaultModuleForRole,
  isModuleAllowedForRole,
  resolveAuthLandingModule,
} from './lib/authLanding';
import {
  createDefaultLearningSuiteProgress,
  type StudentAssignmentView,
  type UserLearningSuiteProgress,
} from './lib/learningSuiteTypes';

const ADMIN_CLOUD_CONFIG_KEY = 'smart_m1_admin_cloud_config_v3';
const OFFLINE_LOCAL_STATE_PREFIX = 'smart_m1_offline_state_v1_';

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function loadLocalOfflineStudentState(userId: string): Partial<AppDatabase> | null {
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_LOCAL_STATE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppDatabase>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalOfflineStudentState(userId: string, dbState: AppDatabase): void {
  try {
    const snapshot = {
      profile: dbState.profile,
      activeSessions: dbState.activeSessions.slice(0, 20),
      history: dbState.history.slice(0, 120),
      wrongBook: dbState.wrongBook,
      dailyPretest: dbState.dailyPretest,
      studyPlan: dbState.studyPlan,
      targetSchools: dbState.targetSchools,
    };
    window.localStorage.setItem(`${OFFLINE_LOCAL_STATE_PREFIX}${userId}`, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

const MATH_FOUNDATION_LOCKED_MODULES = new Set<ModuleKey>([
  'game_arena',
  'exam_center',
  'daily_pretest',
  // study_planner is view-only plan information, not an exam/game mode:
  // it must stay reachable before Fun Lab foundations are passed,
  // otherwise the "เปิดแผน 90 วัน" reminder button silently redirects.
  'weak_point',
  'wrong_book',
  'smart_learning',
  'exam',
  'practice',
  'speed_training',
]);

interface NavItem {
  key: ModuleKey;
  label: string;
  group: 'หลัก' | 'โหมดสอบและฝึกฝน' | 'วิเคราะห์และจัดการ';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'หลัก', icon: LayoutDashboard },
  { key: 'math_fun_lab', label: 'คณิตสนุกปูพื้นฐาน', group: 'หลัก', icon: Calculator },
  { key: 'english_fun_lab', label: 'อังกฤษสนุกปูพื้นฐาน', group: 'หลัก', icon: Languages },
  { key: 'science_fun_lab', label: 'วิทย์สนุกปูพื้นฐาน', group: 'หลัก', icon: FlaskConical },
  { key: 'daily_homework', label: 'การบ้าน & สูตร/คิดเลขเร็ว', group: 'หลัก', icon: ClipboardList },
  { key: 'game_arena', label: 'Game Arena · ลานเกม', group: 'หลัก', icon: Gamepad2 },
  { key: 'daily_pretest', label: 'Daily Pretest', group: 'หลัก', icon: Flame },
  { key: 'study_planner', label: '90-Day Planner', group: 'หลัก', icon: Calendar },
  { key: 'exam_center', label: 'Exam Center', group: 'หลัก', icon: ClipboardCheck },
  { key: 'offline_pack', label: 'Offline Pack & Go', group: 'หลัก', icon: HardDriveDownload },
  { key: 'question_bank', label: 'Question Bank', group: 'หลัก', icon: Database },
  { key: 'practice', label: 'Practice Mode', group: 'โหมดสอบและฝึกฝน', icon: BookOpen },
  { key: 'exam', label: 'Exam Mode', group: 'โหมดสอบและฝึกฝน', icon: FileSpreadsheet },
  { key: 'speed_training', label: 'Speed Training', group: 'โหมดสอบและฝึกฝน', icon: Zap },
  { key: 'weak_point', label: 'Weak Point', group: 'วิเคราะห์และจัดการ', icon: Target },
  { key: 'wrong_book', label: 'Wrong Answer Book', group: 'วิเคราะห์และจัดการ', icon: BookMarked },
  { key: 'history', label: 'Exam History', group: 'วิเคราะห์และจัดการ', icon: History },
  { key: 'smart_learning', label: 'Smart Learning', group: 'วิเคราะห์และจัดการ', icon: Sparkles },
  { key: 'school_targets', label: 'Target Schools', group: 'วิเคราะห์และจัดการ', icon: School },
  { key: 'resources', label: 'Learning Resources', group: 'วิเคราะห์และจัดการ', icon: Library },
  { key: 'parent', label: 'Parent Dashboard', group: 'วิเคราะห์และจัดการ', icon: Users },
  { key: 'admin', label: 'Admin Center', group: 'วิเคราะห์และจัดการ', icon: Settings },
  { key: 'account', label: 'Account & Privacy', group: 'วิเคราะห์และจัดการ', icon: ShieldCheck },
];

function countAnsweredQuestions(session: ExamSession): number {
  return Object.values(session.attempts ?? {}).filter(
    (a) => a.selectedIndex !== null || Boolean(a.textAnswer) || a.isUnknown
  ).length;
}

function loadSavedAdminCloudConfig(): Partial<CloudProvisionState> | null {
  try {
    const dedicated = localStorage.getItem(ADMIN_CLOUD_CONFIG_KEY);
    if (dedicated) return JSON.parse(dedicated) as Partial<CloudProvisionState>;
    // Backward-compatible read of existing Drive Folder ID & Spreadsheet ID from legacy key (never student records)
    const legacyRaw = localStorage.getItem(STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as Partial<AppDatabase>;
      if (parsed.cloud && (parsed.cloud.spreadsheetId || parsed.cloud.driveFolderId)) {
        return parsed.cloud;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return null;
}

function saveAdminCloudConfig(cloud: CloudProvisionState): void {
  try {
    localStorage.setItem(ADMIN_CLOUD_CONFIG_KEY, JSON.stringify(cloud));
  } catch {
    // ignore storage quota errors
  }
}

function inspectLegacyPreAuthRecords(): {
  summary: { historyCount: number; wrongCount: number };
  payload: { history: unknown[]; wrongBook: Record<string, unknown> };
} | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppDatabase>;
    const history = Array.isArray(parsed.history) ? parsed.history : [];
    const wrongBook =
      parsed.wrongBook && typeof parsed.wrongBook === 'object' ? parsed.wrongBook : {};
    const wrongCount = Object.keys(wrongBook).length;
    if (history.length === 0 && wrongCount === 0) return null;
    return {
      summary: { historyCount: history.length, wrongCount },
      payload: { history, wrongBook },
    };
  } catch {
    return null;
  }
}

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [forcedPasswordChanged, setForcedPasswordChanged] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authGateSlow, setAuthGateSlow] = useState(false);
  // User chose the login screen while session restore was still
  // pending: a late restore result must not yank them away mid-login.
  const authGateChoseLoginRef = useRef(false);
  const [pendingAuthState, setPendingAuthState] = useState<PersistentAuthResult | null>(null);
  const [firestoreOfflineMsg, setFirestoreOfflineMsg] = useState<string | null>(null);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [legacyData, setLegacyData] = useState<{
    summary: { historyCount: number; wrongCount: number };
    payload: { history: unknown[]; wrongBook: Record<string, unknown> };
  } | null>(null);

  const [db, setDb] = useState<AppDatabase>(() => createInitialDatabase());
  const [sessionQuestionsMap, setSessionQuestionsMap] = useState<Map<string, Question>>(
    () => new Map(OFFLINE_PRACTICE_POOL.map((q) => [q.id, q]))
  );
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  // ผู้ใช้ที่ลงหน้าแรกของรอบนี้แล้ว: กัน hydrate/auth callback ดึงแอดมินกลับ Admin Center ระหว่างใช้งาน
  const authLandedUserIdRef = useRef<string | null>(null);
  const applyAuthLanding = useCallback((user: { id: string; role: UserRole }) => {
    const alreadyLanded = authLandedUserIdRef.current === user.id;
    setActiveModule((prev) => resolveAuthLandingModule(prev, user.role, alreadyLanded));
    authLandedUserIdRef.current = user.id;
  }, []);
  const [runningSessionId, setRunningSessionId] = useState<string | null>(null);
  const [completedPreviewSession, setCompletedPreviewSession] = useState<ExamSession | null>(null);
  const [isSubmittingExam, setIsSubmittingExam] = useState(false);
  const [examErrorBanner, setExamErrorBanner] = useState<string | null>(null);
  const examLaunchInFlightRef = useRef(false);
  const examLaunchPromiseRef = useRef<Promise<boolean> | null>(null);
  const [examLaunching, setExamLaunching] = useState(false);
  const [examLaunchRetry, setExamLaunchRetry] = useState<(() => void) | null>(null);
  const [pretestFeedback, setPretestFeedback] = useState<{
    passed: boolean;
    score: number;
    totalQuestions: number;
    passScoreRequired: number;
    rewardCoins: number;
    rewardXp: number;
  } | null>(null);
  useEffect(() => {
    if (!pretestFeedback?.passed) return;
    const ms = visibleToastAutoDismissMs('success');
    if (!ms) return;
    const id = window.setTimeout(() => setPretestFeedback(null), ms);
    return () => window.clearTimeout(id);
  }, [pretestFeedback]);

  const [pendingShortfall, setPendingShortfall] = useState<{
    params: {
      mode: ExamModeType;
      title: string;
      subject?: SubjectKey | 'all';
      difficulty?: Difficulty | 'all';
      gradeLevel?: GradeLevel | 'all';
      examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
      count?: number;
      questionIds?: string[];
      timeLimitSec?: number | null;
      perQuestionTargetSec?: number | null;
    };
    proposal: UnseenShortfallProposal;
  } | null>(null);
  const [resolvingShortfall, setResolvingShortfall] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [dismissedCurfewStage, setDismissedCurfewStage] = useState<string | null>(null);
  const [retryingCloudSync, setRetryingCloudSync] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Admin-only Google Workspace Auth state (access token stored strictly in memory)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [scopeInspection, setScopeInspection] = useState<ScopeInspectionResult | null>(null);
  const [apiVerification, setApiVerification] = useState<ApiVerificationResult | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  // Push & In-App Reminder state (Daily Pretest + 90-Day Planner Exam Countdown)
  const [reminderTick, setReminderTick] = useState(0);
  const [reminderMenuOpen, setReminderMenuOpen] = useState(false);
  const [dismissedRemindersVersion, setDismissedRemindersVersion] = useState(0);
  const [browserNotifPerm, setBrowserNotifPerm] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );

  // Real-Time Admin Live Controls (Instant Lock, Force-Close Game, Per-User Game Access, Instant Alerts)
  const [liveUserControl, setLiveUserControl] = useState<UserControlRecord | null>(null);
  const [liveGlobalControl, setLiveGlobalControl] = useState<GlobalLiveControlRecord | null>(null);
  const [forceCloseSignal, setForceCloseSignal] = useState<{ seq: number; reason: string } | null>(null);
  const [forceCloseNotice, setForceCloseNotice] = useState<{ seq: number; reason: string } | null>(null);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Record<string, boolean>>({});
  const [pendingAppRefresh, setPendingAppRefresh] = useState<PendingAppRefreshRequest | null>(null);
  const [updateModalDeferred, setUpdateModalDeferred] = useState(false);
  // Boot update gate (2027-01-02): check for a new version BEFORE the
  // login screen / restored session is usable, apply it first with a
  // short updating screen, and never force it after sign-in or mid-exam.
  const [bootUpdatePhase, setBootUpdatePhase] = useState<'checking' | 'updating' | 'done'>(
    'checking'
  );
  const [updateFailedWarning, setUpdateFailedWarning] = useState<string | null>(null);
  const authUserRef = useRef<AuthUser | null>(null);
  const authCheckedRef = useRef(false);
  const runningSessionIdRef = useRef<string | null>(null);
  const pendingAppRefreshRef = useRef<PendingAppRefreshRequest | null>(null);
  const updateDeferredRef = useRef(false);
  const applyingUpdateRef = useRef(false);
  const bootUpdatePhaseRef = useRef<'checking' | 'updating' | 'done'>('checking');
  authUserRef.current = authUser;
  authCheckedRef.current = authChecked;
  runningSessionIdRef.current = runningSessionId;
  pendingAppRefreshRef.current = pendingAppRefresh;
  updateDeferredRef.current = updateModalDeferred;
  bootUpdatePhaseRef.current = bootUpdatePhase;

  /**
   * Central update decision (lib/updatePolicy.ts):
   * boot/before-login -> update first; signed-in idle -> quiet chip,
   * applied on next navigation; in exam -> corner badge only;
   * already attempted/failed -> stay on this version with a warning.
   */
  const applyDetectedUpdate = useCallback(
    async (req: PendingAppRefreshRequest, showUpdatingScreen: boolean) => {
      if (applyingUpdateRef.current) return;
      applyingUpdateRef.current = true;
      if (showUpdatingScreen) setBootUpdatePhase('updating');
      const ok = await applyAppUpdate({
        fingerprint: buildUpdateFingerprint(req),
        handledForceRefreshSeq: req.seq,
      }).catch(() => false);
      applyingUpdateRef.current = false;
      if (!ok) {
        // Stay on the current version; never loop. The session and any
        // saved answers are untouched.
        setPendingAppRefresh(null);
        setUpdateFailedWarning(
          'อัปเดตเวอร์ชันใหม่ไม่สำเร็จ ใช้เวอร์ชันเดิมต่อได้เลย ระบบจะลองใหม่เมื่อเปิดเว็บครั้งถัดไป'
        );
        setBootUpdatePhase('done');
      }
      // On success the page reloads into the new build; the remember
      // cookie restores the same session, so no sign-in is repeated.
      // If that reload never happens in this tab (two tabs open: the
      // service worker's controllerchange reloads the tab that asked
      // for SKIP_WAITING, not necessarily this one), the watchdog
      // below releases the updating screen instead of trapping the
      // student on it forever.
    },
    []
  );

  // Updating-screen watchdog: release after 5s if no reload arrived.
  // This only ever leaves the updating screen — it never reloads — so
  // it cannot cut an exam; if a set is somehow running behind the
  // screen, releasing returns to it untouched. Staying on the current
  // version is safe: the fingerprint is already marked attempted, so
  // the same update is not applied again in this session.
  useEffect(() => {
    if (bootUpdatePhase !== 'updating') return;
    const timer = window.setTimeout(() => {
      setPendingAppRefresh(null);
      setUpdateFailedWarning(
        'อัปเดตเวอร์ชันใหม่ยังไม่เสร็จในแท็บนี้ ใช้เวอร์ชันเดิมต่อได้เลย ระบบจะลองใหม่เมื่อเปิดเว็บครั้งถัดไป'
      );
      setBootUpdatePhase('done');
    }, 5_000);
    return () => window.clearTimeout(timer);
  }, [bootUpdatePhase]);

  const handleUpdateDetected = useCallback(
    (req: PendingAppRefreshRequest) => {
      const fingerprint = buildUpdateFingerprint(req);
      const phase = runningSessionIdRef.current
        ? 'in_exam'
        : bootUpdatePhaseRef.current !== 'done' ||
            !authCheckedRef.current ||
            !authUserRef.current
          ? 'boot_before_login'
          : 'signed_in_idle';
      const decision = decideUpdateAction({
        phase,
        updateAvailable: true,
        alreadyAttempted: hasAttemptedUpdate(fingerprint),
      });

      if (decision.action === 'stay_current_warn') {
        setPendingAppRefresh(null);
        setUpdateFailedWarning(decision.messageTh);
        setBootUpdatePhase('done');
        return;
      }
      // A fresh pending update (quiet chip / exam badge) or an update
      // starting now replaces any earlier "update failed" warning.
      // The two notices render in the same corner and say opposite
      // things, so they must never be visible together.
      if (decision.clearFailedWarning) setUpdateFailedWarning(null);
      if (decision.action === 'update_now_before_login') {
        void applyDetectedUpdate(req, true);
        return;
      }
      if (
        decision.action === 'quiet_apply_next_navigation' &&
        req.source === 'admin_force' &&
        req.mode === 'immediate_all'
      ) {
        // Urgent admin broadcast while idle: apply quietly right away,
        // still without a blocking modal. In an exam this branch is
        // unreachable (badge_after_exam wins above).
        void applyDetectedUpdate(req, false);
        return;
      }
      // badge_after_exam / quiet_apply_next_navigation: keep the
      // request for the corner badge or quiet chip. A newer admin
      // broadcast replaces an older pending one.
      setPendingAppRefresh((prev) => {
        if (prev?.source === 'admin_force' && req.source !== 'admin_force') return prev;
        if (
          prev?.source === 'admin_force' &&
          req.source === 'admin_force' &&
          (prev.seq ?? 0) >= (req.seq ?? 0)
        ) {
          return prev;
        }
        if (prev && buildUpdateFingerprint(prev) === fingerprint) return prev;
        setUpdateModalDeferred(false);
        return req;
      });
    },
    [applyDetectedUpdate]
  );

  // Boot update gate: run immediately on first open, before the login
  // screen becomes usable. Bounded by a 5s race so a slow network can
  // never trap the student on the checking screen; on timeout/failure
  // the current version is used and later checks stay quiet.
  useEffect(() => {
    let cancelled = false;
    const bootCheck = async () => {
      try {
        const result = await Promise.race([
          checkForServerAppUpdate(),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 5_000)),
        ]);
        if (cancelled) return;
        if (!result) {
          setBootUpdatePhase('done');
          return;
        }
        const srvForce = result.serverForceRefresh;
        if (
          srvForce &&
          srvForce.seq > getHandledForceRefreshSeq() &&
          isRecentForceRefresh(srvForce.triggeredAt)
        ) {
          handleUpdateDetected({
            source: 'admin_force',
            mode: srvForce.mode,
            seq: srvForce.seq,
            reason:
              srvForce.reason ||
              'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ ระบบจะอัปเดตให้ก่อนเข้าใช้งานครับ',
            triggeredBy: srvForce.byName || 'ผู้ดูแลระบบ',
            triggeredAt: srvForce.triggeredAt,
            versionTag: result.serverVersionTag,
            detectedAtMs: Date.now(),
          });
          return;
        }
        if (result.updateAvailable) {
          handleUpdateDetected({
            source: 'auto_version',
            mode: 'safe_after_exam',
            reason: result.reason,
            versionTag: result.serverVersionTag,
            detectedAtMs: Date.now(),
          });
          return;
        }
        setBootUpdatePhase('done');
      } catch {
        if (!cancelled) setBootUpdatePhase('done');
      }
    };
    void bootCheck();
    return () => {
      cancelled = true;
    };
    // Boot only: later detections go through the interval/SW/live paths.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const seenUserForceSeqRef = useRef<number | null>(null);
  const seenGlobalForceSeqRef = useRef<number | null>(null);
  const seenGlobalForceRefreshSeqRef = useRef<number | null>(null);
  const lastVersionCheckMsRef = useRef<number>(0);
  const prevActiveModuleForUpdateRef = useRef<ModuleKey>(activeModule);
  const prevRunningSessionForUpdateRef = useRef<string | null>(runningSessionId);

  const isAdminRole = authUser?.role === 'ADMIN' || authUser?.role === 'SUPER_ADMIN';
  // Per-student whole-system curfew: poll own status (server Bangkok
  // time) so the warning banner and curfew screen appear on time even
  // mid-set. Answers are saved server-side per question, so freezing
  // the UI here loses nothing; the set resumes after curfew.
  const [curfewState, setCurfewState] = useState<AccessGateDto['curfew'] | null>(null);
  useEffect(() => {
    if (!authUser || authUser.role !== 'STUDENT' || isOfflineUser(authUser)) {
      setCurfewState(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      if (!backgroundAllowed()) return;
      void fetchGovernanceStatus('status')
        .then((data) => {
          if (!cancelled) setCurfewState(data.gate.curfew);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [authUser?.id, authUser?.role]);
  const [offlinePackMeta, setOfflinePackMeta] = useState<OfflinePackMeta | null>(() =>
    getStoredOfflinePackMeta()
  );
  const [mathFoundationProgress, setMathFoundationProgress] = useState<UserMathFoundationProgress>(
    () => createDefaultMathFoundationProgress('guest')
  );
  const [mathFoundationLoaded, setMathFoundationLoaded] = useState(false);
  const [englishFoundationProgress, setEnglishFoundationProgress] =
    useState<UserEnglishFoundationProgress>(() => createDefaultEnglishFoundationProgress('guest'));
  const [englishFoundationLoaded, setEnglishFoundationLoaded] = useState(false);
  const [scienceFoundationProgress, setScienceFoundationProgress] =
    useState<UserScienceFoundationProgress>(() => createDefaultScienceFoundationProgress('guest'));
  const [scienceFoundationLoaded, setScienceFoundationLoaded] = useState(false);
  const autoRedirectedMathRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const syncRetryTimerRef = useRef<number | null>(null);
  const syncRetryAttemptRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const lastSyncedFingerprintRef = useRef<string | null>(null);
  // One leader tab per browser runs background polls (heartbeat,
  // snapshot, curfew, version check). Extra windows stay quiet so
  // their combined traffic cannot 429 the foreground Daily/sync.
  const [isBackgroundLeader, setIsBackgroundLeader] = useState(true);
  const isBackgroundLeaderRef = useRef(true);
  useEffect(() => {
    const tabId = Math.random().toString(36).slice(2);
    const claim = () => {
      try {
        const current = parseLeaderRecord(window.localStorage.getItem(BACKGROUND_LEADER_KEY));
        const mine = shouldClaimLeadership(current, tabId, Date.now());
        if (mine) {
          window.localStorage.setItem(
            BACKGROUND_LEADER_KEY,
            JSON.stringify({ tabId, at: Date.now() })
          );
        }
        isBackgroundLeaderRef.current = mine;
        setIsBackgroundLeader(mine);
      } catch {
        isBackgroundLeaderRef.current = true;
        setIsBackgroundLeader(true);
      }
    };
    claim();
    const timer = window.setInterval(claim, 10_000);
    const onStorage = (e: StorageEvent) => {
      if (e.key === BACKGROUND_LEADER_KEY) claim();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const backgroundAllowed = useCallback(
    () =>
      shouldRunBackground({
        visible: typeof document === 'undefined' || document.visibilityState === 'visible',
        isLeader: isBackgroundLeaderRef.current,
      }),
    []
  );
  const questionBankStats = useQuestionBankStats();
  const dbRef = useRef<AppDatabase>(db);
  dbRef.current = db;

  // ซิงก์ token สอบผ่าน Daily Pretest จากข้อมูลคลาวด์ลงเครื่อง
  // ให้ป้ายผ่านแล้ว/การปลดล็อกยังอยู่หลังเซิร์ฟเวอร์ deploy หรือเปลี่ยนเครื่อง
  useEffect(() => {
    if (db.dailyPretest.passToken) {
      storePretestPassToken(db.dailyPretest.passToken);
    }
  }, [db.dailyPretest.passToken]);

  // Load persisted Math, English & Science Foundation progress for current signed-in user
  useEffect(() => {
    if (!authUser) {
      setMathFoundationProgress(createDefaultMathFoundationProgress('guest'));
      setMathFoundationLoaded(false);
      setEnglishFoundationProgress(createDefaultEnglishFoundationProgress('guest'));
      setEnglishFoundationLoaded(false);
      setScienceFoundationProgress(createDefaultScienceFoundationProgress('guest'));
      setScienceFoundationLoaded(false);
      autoRedirectedMathRef.current = null;
      return;
    }
    if (isOfflineUser(authUser) || isBrowserOffline()) {
      setMathFoundationLoaded(true);
      setEnglishFoundationLoaded(true);
      setScienceFoundationLoaded(true);
      return;
    }
    let cancelled = false;
    setMathFoundationLoaded(false);
    setEnglishFoundationLoaded(false);
    setScienceFoundationLoaded(false);
    void fetchMyMathFoundationProgress(authUser.id)
      .then((prog) => {
        if (!cancelled) {
          setMathFoundationProgress(prog);
          setMathFoundationLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMathFoundationProgress(createDefaultMathFoundationProgress(authUser.id));
          setMathFoundationLoaded(true);
        }
      });
    void fetchMyEnglishFoundationProgress(authUser.id)
      .then((prog) => {
        if (!cancelled) {
          setEnglishFoundationProgress(prog);
          setEnglishFoundationLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEnglishFoundationProgress(createDefaultEnglishFoundationProgress(authUser.id));
          setEnglishFoundationLoaded(true);
        }
      });
    void fetchMyScienceFoundationProgress(authUser.id)
      .then((prog) => {
        if (!cancelled) {
          setScienceFoundationProgress(prog);
          setScienceFoundationLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScienceFoundationProgress(createDefaultScienceFoundationProgress(authUser.id));
          setScienceFoundationLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authUser?.id]);

  // Daily Homework, Formula Flashcards, Mental Math Sprint, Smart Mistake Fixer & Science Visual Labs state
  const [learningSuiteProgress, setLearningSuiteProgress] = useState<UserLearningSuiteProgress>(() =>
    createDefaultLearningSuiteProgress('')
  );
  const [studentAssignments, setStudentAssignments] = useState<StudentAssignmentView[]>([]);
  const [learningSuiteLoading, setLearningSuiteLoading] = useState(false);

  const refreshLearningSuite = useCallback(async () => {
    if (!authUser?.id || authUser.role === 'PARENT') return;
    setLearningSuiteLoading(true);
    try {
      const res = await fetchMyLearningSuite();
      setLearningSuiteProgress(res.progress);
      setStudentAssignments(res.assignments);
    } catch {
      // keep current state on transient failure
    } finally {
      setLearningSuiteLoading(false);
    }
  }, [authUser?.id, authUser?.role]);

  useEffect(() => {
    if (!authUser?.id || authUser.role === 'PARENT') {
      setLearningSuiteProgress(createDefaultLearningSuiteProgress(''));
      setStudentAssignments([]);
      return;
    }
    void refreshLearningSuite();
  }, [authUser?.id, authUser?.role, refreshLearningSuite]);

  const pendingHomeworkCount = useMemo(
    () => studentAssignments.filter((a) => !a.submission?.passed).length,
    [studentAssignments]
  );

  const mathFoundationGate = useMemo(
    () =>
      evaluateMathFoundationGate({
        role: authUser?.role,
        progress: mathFoundationProgress,
        mandatoryEnabled: liveGlobalControl?.mathFoundationMandatory ?? true,
        mandatoryMessageTh: liveGlobalControl?.mathFoundationMessageTh,
      }),
    [
      authUser?.role,
      mathFoundationProgress,
      liveGlobalControl?.mathFoundationMandatory,
      liveGlobalControl?.mathFoundationMessageTh,
    ]
  );

  const englishFoundationGate = useMemo(
    () =>
      evaluateEnglishFoundationGate({
        role: authUser?.role,
        progress: englishFoundationProgress,
        mandatoryEnabled: liveGlobalControl?.englishFoundationMandatory ?? true,
        mandatoryMessageTh: liveGlobalControl?.englishFoundationMessageTh,
      }),
    [
      authUser?.role,
      englishFoundationProgress,
      liveGlobalControl?.englishFoundationMandatory,
      liveGlobalControl?.englishFoundationMessageTh,
    ]
  );

  const scienceFoundationGate = useMemo(
    () =>
      evaluateScienceFoundationGate({
        role: authUser?.role,
        progress: scienceFoundationProgress,
        mandatoryEnabled: liveGlobalControl?.scienceFoundationMandatory ?? true,
        mandatoryMessageTh: liveGlobalControl?.scienceFoundationMessageTh,
      }),
    [
      authUser?.role,
      scienceFoundationProgress,
      liveGlobalControl?.scienceFoundationMandatory,
      liveGlobalControl?.scienceFoundationMessageTh,
    ]
  );

  const isOfflineSession = Boolean(isOfflineUser(authUser) || isBrowserOffline());
  const anyFoundationBlocked =
    !isOfflineSession &&
    (mathFoundationGate.isBlocked ||
      englishFoundationGate.isBlocked ||
      scienceFoundationGate.isBlocked);
  const nextBlockedFoundationModule: ModuleKey = mathFoundationGate.isBlocked
    ? 'math_fun_lab'
    : englishFoundationGate.isBlocked
      ? 'english_fun_lab'
      : 'science_fun_lab';

  const getNextOtherBlockedFoundation = (
    current: 'math_fun_lab' | 'english_fun_lab' | 'science_fun_lab'
  ): { module: ModuleKey; label: string } | null => {
    const candidates: Array<{ module: 'math_fun_lab' | 'english_fun_lab' | 'science_fun_lab'; label: string; blocked: boolean }> = [
      { module: 'math_fun_lab', label: 'คณิตสนุกปูพื้นฐาน', blocked: mathFoundationGate.isBlocked },
      { module: 'english_fun_lab', label: 'อังกฤษสนุกปูพื้นฐาน', blocked: englishFoundationGate.isBlocked },
      { module: 'science_fun_lab', label: 'วิทย์สนุกปูพื้นฐาน', blocked: scienceFoundationGate.isBlocked },
    ];
    const hit = candidates.find((c) => c.module !== current && c.blocked);
    return hit ? { module: hit.module, label: hit.label } : null;
  };

  // Enforce mandatory Math, English & Science Foundation gates: redirect students straight into the next blocked lab
  useEffect(() => {
    if (!authUser || !mathFoundationLoaded || !englishFoundationLoaded || !scienceFoundationLoaded) return;
    if (!anyFoundationBlocked) return;

    if (MATH_FOUNDATION_LOCKED_MODULES.has(activeModule)) {
      setRunningSessionId(null);
      setCompletedPreviewSession(null);
      setActiveModule(nextBlockedFoundationModule);
      return;
    }

    if (activeModule === 'dashboard' && autoRedirectedMathRef.current !== authUser.id) {
      autoRedirectedMathRef.current = authUser.id;
      setActiveModule(nextBlockedFoundationModule);
    }
  }, [
    authUser,
    mathFoundationLoaded,
    englishFoundationLoaded,
    scienceFoundationLoaded,
    anyFoundationBlocked,
    nextBlockedFoundationModule,
    activeModule,
  ]);

  // Dual-channel real-time subscription (Firestore onSnapshot + Authenticated Express SSE)
  useEffect(() => {
    if (!authUser || isOfflineUser(authUser) || isBrowserOffline()) {
      setLiveUserControl(null);
      setLiveGlobalControl(null);
      setForceCloseSignal(null);
      setForceCloseNotice(null);
      seenUserForceSeqRef.current = null;
      seenGlobalForceSeqRef.current = null;
      seenGlobalForceRefreshSeqRef.current = null;
      return;
    }

    const uid = authUser.id;
    const isExempt = authUser.role === 'ADMIN' || authUser.role === 'SUPER_ADMIN';
    seenUserForceSeqRef.current = null;
    seenGlobalForceSeqRef.current = null;
    seenGlobalForceRefreshSeqRef.current = null;

    const unsub = subscribeLiveUserControl(uid, ({ userControl, globalControl }) => {
      setLiveUserControl(userControl);
      setLiveGlobalControl(globalControl);

      if (isExempt) return;

      // Detect newly triggered per-user force-close game command
      if (seenUserForceSeqRef.current === null) {
        seenUserForceSeqRef.current = userControl.forceCloseGameSeq;
      } else if (userControl.forceCloseGameSeq > seenUserForceSeqRef.current) {
        seenUserForceSeqRef.current = userControl.forceCloseGameSeq;
        const reason =
          userControl.forceCloseReason ||
          'ผู้ดูแลระบบสั่งปิดเกมทันที กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบครับ';
        const signal = { seq: Date.now(), reason };
        setForceCloseSignal(signal);
        setForceCloseNotice(signal);
        if (userControl.lockScope === 'GAME_ONLY' || !userControl.gameArenaEnabled) {
          setActiveModule((prev) => (prev === 'game_arena' ? 'dashboard' : prev));
        }
      }

      // Detect newly triggered global force-close-all-games command
      if (seenGlobalForceSeqRef.current === null) {
        seenGlobalForceSeqRef.current = globalControl.forceCloseAllGamesSeq;
      } else if (globalControl.forceCloseAllGamesSeq > seenGlobalForceSeqRef.current) {
        seenGlobalForceSeqRef.current = globalControl.forceCloseAllGamesSeq;
        const reason =
          globalControl.forceCloseAllReason ||
          'ผู้ดูแลระบบสั่งปิดเกมทุกคนทันที กรุณากลับไปเตรียมตัวสอบครับ';
        const signal = { seq: Date.now(), reason };
        setForceCloseSignal(signal);
        setForceCloseNotice(signal);
        if (globalControl.globalGameKillSwitch) {
          setActiveModule((prev) => (prev === 'game_arena' ? 'dashboard' : prev));
        }
      }

      // Detect Admin Force-Refresh Broadcast (real-time push OR recent missed broadcast on stale tab)
      const incomingRefreshSeq = globalControl.forceRefreshSeq || 0;
      const handledRefreshSeq = getHandledForceRefreshSeq();
      const prevSeenRefreshSeq = seenGlobalForceRefreshSeqRef.current;
      const attachAdminRefresh = (reasonText: string) => {
        handleUpdateDetected({
          source: 'admin_force',
          mode: globalControl.forceRefreshMode,
          seq: incomingRefreshSeq,
          reason: reasonText,
          triggeredBy: globalControl.forceRefreshByName || 'ผู้ดูแลระบบ',
          triggeredAt: globalControl.forceRefreshTriggeredAt,
          detectedAtMs: Date.now(),
        });
      };

      if (prevSeenRefreshSeq === null) {
        seenGlobalForceRefreshSeqRef.current = incomingRefreshSeq;
        if (
          incomingRefreshSeq > handledRefreshSeq &&
          isRecentForceRefresh(globalControl.forceRefreshTriggeredAt)
        ) {
          attachAdminRefresh(
            globalControl.forceRefreshReason ||
              'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ กรุณารีเฟรชหน้าจอเพื่อรับฟีเจอร์ล่าสุดครับ'
          );
        }
      } else if (incomingRefreshSeq > prevSeenRefreshSeq) {
        seenGlobalForceRefreshSeqRef.current = incomingRefreshSeq;
        if (incomingRefreshSeq > handledRefreshSeq) {
          attachAdminRefresh(
            globalControl.forceRefreshReason ||
              'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ กรุณารีเฟรชหน้าจอเพื่อรับฟีเจอร์ล่าสุดครับ'
          );
        }
      }
    });

    return () => {
      unsub();
    };
  }, [authUser?.id, authUser?.role, handleUpdateDetected]);

  // Service worker found a new shell: route through the same policy.
  // At boot this updates before sign-in; later it is a quiet chip, and
  // mid-exam only a corner badge. The SW never reloads by itself.
  useEffect(() => {
    const unsubSw = subscribeServiceWorkerUpdateReady(() => {
      handleUpdateDetected({
        source: 'sw_update',
        mode: 'safe_after_exam',
        reason: 'พบไฟล์แอปเวอร์ชันใหม่พร้อมใช้งานแล้ว',
        detectedAtMs: Date.now(),
      });
    });
    return unsubSw;
  }, [handleUpdateDetected]);

  // Later version checks (every 3 minutes / focus / back online).
  // The first check already ran in the boot gate before sign-in, so
  // anything found here is handled quietly: chip while idle, badge
  // mid-exam, never a mandatory modal after login.
  useEffect(() => {
    let cancelled = false;

    const runCheck = async (forceCheck = false) => {
      if (cancelled || isBrowserOffline() || !backgroundAllowed()) return;
      const now = Date.now();
      if (!forceCheck && now - lastVersionCheckMsRef.current < 45_000) return;
      lastVersionCheckMsRef.current = now;

      const result = await checkForServerAppUpdate();
      if (cancelled) return;

      const srvForce = result.serverForceRefresh;
      if (
        !isAdminRole &&
        srvForce &&
        srvForce.seq > getHandledForceRefreshSeq() &&
        isRecentForceRefresh(srvForce.triggeredAt)
      ) {
        handleUpdateDetected({
          source: 'admin_force',
          mode: srvForce.mode,
          seq: srvForce.seq,
          reason:
            srvForce.reason ||
            'ผู้ดูแลระบบปล่อยอัปเดตโปรแกรมเวอร์ชันใหม่ ระบบจะอัปเดตให้เมื่อเปิดหน้าถัดไปครับ',
          triggeredBy: srvForce.byName || 'ผู้ดูแลระบบ',
          triggeredAt: srvForce.triggeredAt,
          versionTag: result.serverVersionTag,
          detectedAtMs: Date.now(),
        });
        return;
      }

      if (result.updateAvailable) {
        handleUpdateDetected({
          source: 'auto_version',
          mode: 'safe_after_exam',
          reason: result.reason,
          versionTag: result.serverVersionTag,
          detectedAtMs: Date.now(),
        });
      }
    };

    const intervalTimer = window.setInterval(() => {
      void runCheck(true);
    }, 180_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    };
    const onOnline = () => {
      void runCheck(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      window.clearInterval(intervalTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [isAdminRole, handleUpdateDetected]);

  // Signed in and idle with a pending update: apply it quietly when
  // the user opens the next page. Never while an exam is running and
  // never after the user closed the quiet chip for this session.
  useEffect(() => {
    const moduleChanged = prevActiveModuleForUpdateRef.current !== activeModule;
    prevActiveModuleForUpdateRef.current = activeModule;
    prevRunningSessionForUpdateRef.current = runningSessionId;
    if (!moduleChanged) return;
    const req = pendingAppRefreshRef.current;
    if (!req || runningSessionIdRef.current || !authUserRef.current) return;
    if (updateDeferredRef.current) return;
    void applyDetectedUpdate(req, false);
  }, [activeModule, runningSessionId, applyDetectedUpdate]);

  const handleExecuteAppRefresh = useCallback(() => {
    const req = pendingAppRefreshRef.current;
    if (req) void applyDetectedUpdate(req, false);
  }, [applyDetectedUpdate]);

  const handleDeferAppUpdate = useCallback(() => {
    setUpdateModalDeferred(true);
  }, []);

  const handleReopenUpdateModal = useCallback(() => {
    setUpdateModalDeferred(false);
  }, []);

  // Migrate a legacy localStorage-only global-alert ack to the server once,
  // so it survives domain moves / cache clears / device changes.
  useEffect(() => {
    if (!authUser || isAdminRole) return;
    const gid = liveGlobalControl?.globalAlertId;
    if (!gid || liveUserControl?.globalAlertAckId === gid) return;
    try {
      if (localStorage.getItem(`smart_m1_ack_galert_${authUser.id}`) === gid) {
        void acknowledgeLiveAlert(authUser.id, gid, 'global');
      }
    } catch {
      // ignore storage errors
    }
  }, [authUser, isAdminRole, liveGlobalControl?.globalAlertId, liveUserControl?.globalAlertAckId]);

  const activeLiveAlert = useMemo<ActiveLiveAlert | null>(() => {
    if (!authUser || isAdminRole) return null;
    if (
      liveUserControl?.activeAlertId &&
      liveUserControl.activeAlertId !== liveUserControl.alertAckId &&
      !dismissedAlertIds[liveUserControl.activeAlertId]
    ) {
      return {
        id: liveUserControl.activeAlertId,
        scope: 'user',
        title: liveUserControl.activeAlertTitle || 'ข้อความด่วนจากผู้ดูแลระบบ',
        body: liveUserControl.activeAlertBody,
        severity: liveUserControl.activeAlertSeverity,
        sentAt: liveUserControl.activeAlertSentAt,
        sentByName: liveUserControl.activeAlertSentByName || 'ผู้ดูแลระบบ',
      };
    }
    if (liveGlobalControl?.globalAlertId && !dismissedAlertIds[liveGlobalControl.globalAlertId]) {
      let alreadyAckGlobal =
        liveUserControl?.globalAlertAckId === liveGlobalControl.globalAlertId;
      if (!alreadyAckGlobal) {
        try {
          alreadyAckGlobal =
            localStorage.getItem(`smart_m1_ack_galert_${authUser.id}`) ===
            liveGlobalControl.globalAlertId;
        } catch {
          alreadyAckGlobal = false;
        }
      }
      if (!alreadyAckGlobal) {
        return {
          id: liveGlobalControl.globalAlertId,
          scope: 'global',
          title: liveGlobalControl.globalAlertTitle || 'ประกาศด่วนจากผู้ดูแลระบบ',
          body: liveGlobalControl.globalAlertBody,
          severity: liveGlobalControl.globalAlertSeverity,
          sentAt: liveGlobalControl.globalAlertSentAt,
          sentByName: liveGlobalControl.globalAlertSentByName || 'ผู้ดูแลระบบ',
        };
      }
    }
    return null;
  }, [authUser, dismissedAlertIds, isAdminRole, liveGlobalControl, liveUserControl]);

  const handleAcknowledgeLiveAlert = useCallback(
    (alert: ActiveLiveAlert) => {
      setDismissedAlertIds((prev) => ({ ...prev, [alert.id]: true }));
      if (!authUser) return;
      if (alert.scope === 'global') {
        try {
          localStorage.setItem(`smart_m1_ack_galert_${authUser.id}`, alert.id);
        } catch {
          // ignore storage quota
        }
        void acknowledgeLiveAlert(authUser.id, alert.id, 'global');
      } else {
        void acknowledgeLiveAlert(authUser.id, alert.id);
      }
    },
    [authUser]
  );

  // WP-05: Hydrate server-authoritative versioned MasteryPolicyConfig once on startup
  useEffect(() => {
    let active = true;
    void fetchActiveMasteryPolicy()
      .then((res) => {
        if (active && res?.activePolicy) {
          setActiveMasteryPolicy(res.activePolicy);
        }
      })
      .catch(() => {
        // Fallback gracefully to DEFAULT_MASTERY_POLICY when offline
      });
    return () => {
      active = false;
    };
  }, []);

  // Hydrate strictly isolated per-user state from the authenticated backend (with seamless Offline Vault hydration)
  const hydrateUserWorkspace = useCallback(async (user: AuthUser) => {
    // Temporary-password login: do not load any workspace data until
    // the user has set their own password (server gate enforces too).
    if (user.mustChangePassword && !isOfflineUser(user)) return;
    const freshBase = createInitialDatabase();
    const savedCloud =
      user.role === 'ADMIN' || user.role === 'SUPER_ADMIN' ? loadSavedAdminCloudConfig() : null;

    if (savedCloud) {
      freshBase.cloud = { ...freshBase.cloud, ...savedCloud };
    }

    const offlineMode = isOfflineUser(user) || isBrowserOffline();
    const localBackup = loadLocalOfflineStudentState(user.id);

    if (offlineMode) {
      const vaultBundle = await loadInstalledOfflinePack().catch(() => null);
      const vaultQuestions =
        vaultBundle && vaultBundle.questions.length > 0
          ? vaultBundle.questions
          : OFFLINE_PRACTICE_POOL;
      if (vaultBundle) {
        setOfflinePackMeta(vaultBundle.meta);
      }
      setSessionQuestionsMap((prev) => {
        const next = new Map(prev);
        for (const q of vaultQuestions) next.set(q.id, q);
        return next;
      });
      freshBase.questions = vaultQuestions;
      const syncedLowerGrade =
        user.role === 'STUDENT' && (user.gradeLevel === 'P4' || user.gradeLevel === 'P5')
          ? GRADE_LEVEL_FULL_LABELS[user.gradeLevel]
          : null;
      freshBase.profile = {
        ...freshBase.profile,
        ...(localBackup?.profile ?? {}),
        // Canonical name is the Turso account displayName; stale local
        // profile names (Mali vs Malii) must not override it.
        name: user.displayName || localBackup?.profile?.name || user.username || '',
        ...(syncedLowerGrade ? { grade: syncedLowerGrade } : {}),
      };
      if (Array.isArray(localBackup?.history)) freshBase.history = localBackup.history;
      if (Array.isArray(localBackup?.activeSessions)) {
        freshBase.activeSessions = localBackup.activeSessions;
      }
      if (localBackup?.wrongBook) freshBase.wrongBook = localBackup.wrongBook;
      if (localBackup?.dailyPretest) {
        freshBase.dailyPretest = { ...freshBase.dailyPretest, ...localBackup.dailyPretest };
      }
      if (localBackup?.studyPlan) {
        freshBase.studyPlan = { ...freshBase.studyPlan, ...localBackup.studyPlan };
      }
      if (Array.isArray(localBackup?.targetSchools) && localBackup.targetSchools.length > 0) {
        freshBase.targetSchools = localBackup.targetSchools;
      }

      // Passed Daily today: stale unfinished Daily sets (e.g. resurrected
      // from a backup merge) are closed out of the resume list. Submitted
      // history/scores are never touched.
      freshBase.activeSessions = getVisibleActiveSessions(
        freshBase.activeSessions,
        hasPassedDailyPretestToday(freshBase)
      );
      setCloudSyncError(null);
      setDb(freshBase);
      setHydratedUserId(user.id);
      applyAuthLanding(user);
      return;
    }

    let firestoreLoadError: string | null = null;
    let needsHistoryBackfill = false;

    try {
      const [studentRes, metaRes, serverSessionsRes, sharedQ] = await Promise.all([
        loadStudentState().catch((err) => {
          firestoreLoadError =
            err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลนักเรียนจากคลาวด์ได้';
          return null;
        }),
        fetchQuestionMetadata(5000, 0).catch(() => null),
        listSecureExamSessions().catch(() => ({
          activeSessions: [] as ExamSession[],
          completedSessions: [] as ExamSession[],
        })),
        user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
          ? getSharedQuestions().catch(() => ({ approved: [] as Question[], pending: [] as Question[] }))
          : Promise.resolve({ approved: [] as Question[], pending: [] as Question[] }),
      ]);

      // Hydrate lightweight metadata index ONLY (zero question stems/choices/answers in client state)
      if (metaRes && Array.isArray(metaRes.items)) {
        freshBase.questions = metaRes.items.map((m) => ({
          id: m.id,
          code: m.code,
          subject: m.subject,
          topic: m.topic,
          subtopic: m.subtopic,
          difficulty: m.difficulty,
          gradeLevel: normalizeGradeLevel(m.gradeLevel),
          question: '',
          choices: ['', '', '', ''] as [string, string, string, string],
          hint: '',
          recommendedSeconds: m.recommendedSeconds,
          active: m.active,
          illustration_type: m.illustration_type ?? 'none',
          questionType: m.questionType ?? 'mcq',
          qcStatus: m.qcStatus,
          pool: m.pool ?? 'SECURE_EXAM',
        }));
      }

      if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
        freshBase.expansion.pendingQuestions = sharedQ.pending;
      }

      if (studentRes) {
        freshBase.profile = {
          ...freshBase.profile,
          ...(studentRes.profile ?? {}),
          name: user.displayName || studentRes.profile?.name,
        };

        // 1) Merge completed history FIRST (preserving Firestore + SQLite server sessions)
        const firestoreHistoryIds = new Set<string>(
          Array.isArray(studentRes.history) ? studentRes.history.map((h) => h.id) : []
        );
        const historyMap = new Map<string, ExamSession>();
        for (const s of serverSessionsRes.completedSessions) {
          historyMap.set(s.id, s);
          if (!firestoreHistoryIds.has(s.id)) {
            needsHistoryBackfill = true;
          }
        }
        if (Array.isArray(studentRes.history)) {
          for (const h of studentRes.history) {
            if (!historyMap.has(h.id)) {
              historyMap.set(h.id, h);
            }
          }
        }
        freshBase.history = Array.from(historyMap.values()).sort(
          (a, b) =>
            new Date(b.completedAt ?? b.updatedAt).getTime() -
            new Date(a.completedAt ?? a.updatedAt).getTime()
        );
        if (studentRes.historyScope) {
          freshBase.historyScope = {
            ...studentRes.historyScope,
            loadedCount: freshBase.history.length,
          };
        }

        // 2) Merge ALL in-progress/interrupted sessions from both SQLite and Firestore
        //    so Render restarts or network drops never erase in-progress work
        const activeMap = new Map<string, ExamSession>();
        for (const s of serverSessionsRes.activeSessions) {
          if (!historyMap.has(s.id)) activeMap.set(s.id, s);
        }
        if (Array.isArray(studentRes.activeSessions)) {
          for (const fsSession of studentRes.activeSessions) {
            if (!fsSession || !fsSession.id || fsSession.status === 'completed' || historyMap.has(fsSession.id)) {
              continue;
            }
            const existing = activeMap.get(fsSession.id);
            if (!existing) {
              activeMap.set(fsSession.id, fsSession);
            } else {
              const fsAnswered = countAnsweredQuestions(fsSession);
              const srvAnswered = countAnsweredQuestions(existing);
              const fsUpdated = new Date(fsSession.updatedAt || 0).getTime();
              const srvUpdated = new Date(existing.updatedAt || 0).getTime();
              if (fsAnswered > srvAnswered || (fsAnswered === srvAnswered && fsUpdated > srvUpdated)) {
                activeMap.set(fsSession.id, fsSession);
              }
            }
          }
        }
        freshBase.activeSessions = Array.from(activeMap.values()).sort(
          (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
        );
        freshBase.wrongBook = studentRes.wrongBook ?? {};
        const rawDp = (studentRes.dailyPretest ?? {}) as Record<string, unknown>;
        freshBase.dailyPretest = {
          ...freshBase.dailyPretest,
          ...(studentRes.dailyPretest ?? {}),
          defaultCount:
            typeof rawDp.defaultCount === 'number'
              ? rawDp.defaultCount
              : typeof rawDp.configuredCount === 'number'
                ? rawDp.configuredCount
                : freshBase.dailyPretest.defaultCount,
          records: Array.isArray(studentRes.dailyPretest?.records)
            ? studentRes.dailyPretest.records
            : [],
        };
        const rawPlan = (studentRes.studyPlan ?? {}) as Record<string, unknown>;
        freshBase.studyPlan = {
          ...freshBase.studyPlan,
          ...(studentRes.studyPlan ?? {}),
          startDate: normalizeCalendarDateYmd(
            (rawPlan.startDate as string | undefined) ?? (rawPlan.startedAt as string | undefined),
            freshBase.studyPlan.startDate
          ),
          examDate: normalizeCalendarDateYmd(
            rawPlan.examDate as string | undefined,
            freshBase.studyPlan.examDate
          ),
        };
        if (Array.isArray(studentRes.targetSchools) && studentRes.targetSchools.length > 0) {
          freshBase.targetSchools = studentRes.targetSchools;
        }

        if (user.role === 'STUDENT' && !studentRes.legacyClaimedAt) {
          setLegacyData(inspectLegacyPreAuthRecords());
        } else {
          setLegacyData(null);
        }
      } else {
        freshBase.profile.name = user.displayName;
        freshBase.activeSessions = serverSessionsRes.activeSessions;
        freshBase.history = serverSessionsRes.completedSessions;
        setLegacyData(null);
      }
    } catch (err) {
      freshBase.profile.name = user.displayName;
      firestoreLoadError =
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลบัญชีจากคลาวด์ได้';
    }

    // Grade is set by the admin only; always align the profile with Turso.
    if (user.role === 'STUDENT' && user.gradeLevel) {
      freshBase.profile.grade = GRADE_LEVEL_FULL_LABELS[user.gradeLevel];
    }

    // Merge any unsynced offline outbox sessions for this user so offline exams are preserved & synced
    const pendingOfflineSessions = listOfflinePendingSyncItems().filter(
      (item) => !item.synced && (item.userId === user.id || item.userId === 'offline_pack_student_local')
    );
    if (pendingOfflineSessions.length > 0) {
      const existingIds = new Set(freshBase.history.map((h) => h.id));
      let addedOffline = 0;
      for (const item of pendingOfflineSessions) {
        if (item.session && !existingIds.has(item.session.id)) {
          freshBase.history.push(item.session);
          existingIds.add(item.session.id);
          addedOffline += 1;
        }
      }
      if (addedOffline > 0) {
        freshBase.history.sort(
          (a, b) =>
            new Date(b.completedAt ?? b.updatedAt).getTime() -
            new Date(a.completedAt ?? a.updatedAt).getTime()
        );
        needsHistoryBackfill = true;
      }
    }

    // Same stale-Daily cleanup for the cloud/server merge: a Daily set the
    // server already superseded can reappear via the student-state backup.
    freshBase.activeSessions = getVisibleActiveSessions(
      freshBase.activeSessions,
      hasPassedDailyPretestToday(freshBase)
    );

    saveLocalOfflineStudentState(user.id, freshBase);

    setCloudSyncError(
      firestoreLoadError
        ? `โหลดข้อมูลจากคลาวด์ไม่สำเร็จ: ${firestoreLoadError}`
        : null
    );
    setDb(freshBase);
    setHydratedUserId(user.id);
    applyAuthLanding(user);

    // If SQLite or Offline Outbox holds completed exams not yet synced to Firestore, backfill them immediately so Parent Dashboard matches
    if (needsHistoryBackfill && user.role !== 'PARENT') {
      void saveStudentState({
        profile: freshBase.profile,
        activeSessions: freshBase.activeSessions,
        history: freshBase.history,
        wrongBook: freshBase.wrongBook,
        dailyPretest: freshBase.dailyPretest,
        studyPlan: freshBase.studyPlan,
        targetSchools: freshBase.targetSchools,
      })
        .then(() => {
          if (pendingOfflineSessions.length > 0) {
            markAllOfflineSyncItemsSynced();
          }
        })
        .catch((err) => {
          setCloudSyncError(
            err instanceof Error
              ? `ซิงก์ประวัติการสอบย้อนหลังขึ้นคลาวด์ไม่สำเร็จ: ${err.message}`
              : 'ซิงก์ประวัติการสอบย้อนหลังขึ้นคลาวด์ไม่สำเร็จ'
          );
        });
    }
  }, []);

  // Session restore taking too long: offer retry / login instead of
  // an endless checking screen (restore itself is deadline-bounded
  // in firestoreAuthStore, this is the visible escape hatch).
  useEffect(() => {
    if (authChecked) {
      setAuthGateSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setAuthGateSlow(true), 6000);
    return () => window.clearTimeout(timer);
  }, [authChecked]);

  // Persistent Firebase Auth Readiness Gate + Authenticated Cloud Firestore Connectivity Check
  useEffect(() => {
    let active = true;
    let connectionChecked = false;
    let authSettled = false;
    let optimisticUserId: string | null = null;

    // แสดงหน้าแรกทันทีจากบัญชีที่จำไว้ในเครื่อง แล้วตรวจเซสชันจริงตามหลัง
    const cachedUserNow = getLastAuthenticatedUserForOffline();
    if (cachedUserNow) {
      optimisticUserId = cachedUserNow.id;
      setAuthUser(cachedUserNow);
      applyAuthLanding(cachedUserNow);
      // โหลดเฉพาะข้อมูลในเครื่องก่อน ห้ามเรียกคลาวด์จนกว่า Firebase จะยืนยันตัวตนเสร็จ
      const localBackup = loadLocalOfflineStudentState(cachedUserNow.id);
      if (localBackup) {
        setDb((prev) => ({
          ...prev,
          ...(localBackup.profile ? { profile: { ...prev.profile, ...localBackup.profile } } : {}),
          ...(Array.isArray(localBackup.history) ? { history: localBackup.history } : {}),
          ...(Array.isArray(localBackup.activeSessions)
            ? { activeSessions: localBackup.activeSessions }
            : {}),
          ...(localBackup.wrongBook ? { wrongBook: localBackup.wrongBook } : {}),
          ...(localBackup.dailyPretest
            ? { dailyPretest: { ...prev.dailyPretest, ...localBackup.dailyPretest } }
            : {}),
        }));
      }
      setAuthChecked(true);
    }

    const offlineTimeout = isBrowserOffline()
      ? window.setTimeout(() => {
          if (!active || authSettled) return;
          authSettled = true;
          const cachedUser = getLastAuthenticatedUserForOffline();
          if (cachedUser) {
            setAuthUser(cachedUser);
            applyAuthLanding(cachedUser);
            void hydrateUserWorkspace(cachedUser);
          }
          setAuthChecked(true);
        }, 1800)
      : null;

    // กันหน้าค้างตลอดกาลถ้า Firebase/Firestore ไม่ตอบกลับ (เช่น เปิดหลายแท็บหรือเน็ตสะดุด)
    const authTimeout = window.setTimeout(() => {
      if (!active || authSettled) return;
      authSettled = true;
      if (authGateChoseLoginRef.current) {
        setAuthChecked(true);
        return;
      }
      const cachedUser = getLastAuthenticatedUserForOffline();
      if (cachedUser) {
        setAuthUser(cachedUser);
        applyAuthLanding(cachedUser);
        void hydrateUserWorkspace(cachedUser);
      }
      setAuthChecked(true);
    }, 12000);

    const unsub = subscribeAuthSession((res) => {
      if (!active) return;
      authSettled = true;
      if (authGateChoseLoginRef.current) {
        // Already on the login screen by choice; do not auto-enter.
        setAuthChecked(true);
        return;
      }
      if (offlineTimeout !== null) window.clearTimeout(offlineTimeout);
      if (res.user) {
        if (!isOfflineUser(res.user)) {
          saveLastAuthenticatedUserForOffline(res.user);
        }
        setPendingAuthState(null);
        setAuthUser(res.user);
        applyAuthLanding(res.user);
        if (!connectionChecked && !isBrowserOffline()) {
          connectionChecked = true;
          void testFirestoreConnection().then((status) => {
            if (active && status.offline) {
              setFirestoreOfflineMsg(status.message);
            }
          });
        }
        void hydrateUserWorkspace(res.user);
      } else {
        setAuthUser(null);
        setHydratedUserId(null);
        setPendingAuthState(
          res.requiresEmailVerification || res.needsOwnerBootstrap ? res : null
        );
      }
      setAuthChecked(true);
    });

    return () => {
      active = false;
      if (offlineTimeout !== null) window.clearTimeout(offlineTimeout);
      window.clearTimeout(authTimeout);
      unsub();
    };
  }, [hydrateUserWorkspace]);

  // Only initialize Admin Workspace Drive/Sheets OAuth listener for ADMIN / SUPER_ADMIN
  useEffect(() => {
    if (!isAdminRole) return;
    let unsub: (() => void) | null = null;
    let cancelled = false;
    void loadGoogleAuth().then((m) => {
      if (cancelled) return;
      unsub = m.initGoogleAuth((snapshot) => {
        setGoogleUser(snapshot.user);
        setScopeInspection(snapshot.scopeInspection);
        if (!snapshot.hasToken || !snapshot.authorized) {
          setAccessToken(null);
          setApiVerification(null);
        } else {
          setAccessToken(m.getWorkspaceAccessToken());
        }
      });
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [isAdminRole]);

  const flushStudentStateToCloud = useCallback(
    async (snapshot?: AppDatabase, manual = false): Promise<boolean> => {
      if (!authUser || hydratedUserId !== authUser.id) return false;
      if (authUser.role === 'PARENT') return true;
      if (manual) {
        if (syncRetryTimerRef.current !== null) {
          window.clearTimeout(syncRetryTimerRef.current);
          syncRetryTimerRef.current = null;
        }
        syncRetryAttemptRef.current = 0;
      }
      // One sync at a time; a newer state arriving mid-flight is queued
      // and flushed right after, so nothing is lost or sent twice.
      if (syncInFlightRef.current) {
        syncQueuedRef.current = true;
        return false;
      }
      const target = snapshot ?? dbRef.current;
      const syncPayload = {
        profile: target.profile,
        activeSessions: target.activeSessions,
        history: target.history,
        wrongBook: target.wrongBook,
        dailyPretest: target.dailyPretest,
        studyPlan: target.studyPlan,
        targetSchools: target.targetSchools,
      };
      const fingerprint = syncPayloadFingerprint(syncPayload);
      if (!manual && fingerprint === lastSyncedFingerprintRef.current) {
        return true; // unchanged: never re-send the same payload
      }
      saveLocalOfflineStudentState(authUser.id, target);
      if (isOfflineUser(authUser) || isBrowserOffline()) {
        setCloudSyncError(null);
        return true;
      }
      syncInFlightRef.current = true;
      markForegroundBusy(20_000);
      try {
        await saveStudentState(syncPayload);
        lastSyncedFingerprintRef.current = fingerprint;
        syncRetryAttemptRef.current = 0;
        setCloudSyncError(null);
        markAllOfflineSyncItemsSynced();
        return true;
      } catch (err) {
        const status =
          err && typeof err === 'object' && 'status' in err
            ? Number((err as { status?: unknown }).status) || null
            : null;
        const retryAfterSeconds =
          err && typeof err === 'object' && 'retryAfterSeconds' in err
            ? Number((err as { retryAfterSeconds?: unknown }).retryAfterSeconds) || null
            : null;
        console.error('[Cloud Sync] Failed to save student state/history:', err);
        if (status === 429) markBackgroundCooldown(retryAfterSeconds);
        if (isRetryableSyncStatus(status)) {
          // Keep the data queued locally and retry with backoff. The
          // PUT is version-checked/idempotent, so a retry can never
          // duplicate history; the session is never cut for syncing.
          const delayMs = syncRetryDelayMs(syncRetryAttemptRef.current, retryAfterSeconds);
          syncRetryAttemptRef.current += 1;
          if (syncRetryTimerRef.current !== null) {
            window.clearTimeout(syncRetryTimerRef.current);
          }
          syncRetryTimerRef.current = window.setTimeout(() => {
            syncRetryTimerRef.current = null;
            void flushStudentStateToCloud();
          }, delayMs);
          setCloudSyncError(
            `บันทึกขึ้นคลาวด์ยังไม่สำเร็จชั่วคราว ข้อมูลยังเก็บอยู่ในเครื่องนี้ไม่หาย ระบบจะลองซิงก์ใหม่อัตโนมัติใน ${Math.round(delayMs / 1000)} วินาที`
          );
        } else {
          const detail = err instanceof Error ? err.message : '';
          setCloudSyncError(
            `ไม่สามารถบันทึกข้อมูลและประวัติการสอบขึ้นระบบคลาวด์ได้ชั่วคราว${detail ? ` (${detail})` : ''} กรุณากดปุ่มซิงก์อีกครั้ง`
          );
        }
        return false;
      } finally {
        syncInFlightRef.current = false;
        clearForegroundBusy();
        if (syncQueuedRef.current) {
          syncQueuedRef.current = false;
          // Coalesce queued changes into ONE later sync instead of
          // firing the next PUT immediately after the previous one.
          if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = window.setTimeout(() => {
            saveTimerRef.current = null;
            void flushStudentStateToCloud();
          }, SYNC_COALESCE_MS);
        }
      }
    },
    [authUser, hydratedUserId]
  );

  // Persist isolated student state strictly to authenticated Firestore backend
  useEffect(() => {
    if (!authUser || hydratedUserId !== authUser.id) return;
    if (authUser.role === 'PARENT') return; // Parents edit linked child goals via /api/parent/children/:id/goals

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      flushStudentStateToCloud();
    }, SYNC_COALESCE_MS);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [
    authUser,
    hydratedUserId,
    flushStudentStateToCloud,
    db.profile,
    db.activeSessions,
    db.history,
    db.wrongBook,
    db.dailyPretest,
    db.studyPlan,
    db.targetSchools,
  ]);

  // Flush pending Firestore writes immediately when the tab hides (prevents losing answers on abrupt close/disconnect)
  useEffect(() => {
    if (!authUser || hydratedUserId !== authUser.id || authUser.role === 'PARENT') return;
    const onVisibility = () => {
      if (document.hidden) {
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        flushStudentStateToCloud();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [authUser, hydratedUserId, flushStudentStateToCloud]);

  // Persist Admin cloud IDs separately (zero student data, zero tokens)
  useEffect(() => {
    if (isAdminRole && (db.cloud.spreadsheetId || db.cloud.driveFolderId)) {
      saveAdminCloudConfig(db.cloud);
    }
  }, [isAdminRole, db.cloud]);

  // Evaluate Daily Pretest & 90-Day Planner exam countdown reminders every 30s
  useEffect(() => {
    if (!authUser || authUser.role === 'PARENT') return;
    const timer = window.setInterval(() => {
      setReminderTick((t) => t + 1);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [authUser]);

  const reminderEvaluation = useMemo(() => {
    void reminderTick;
    return evaluateExamReminders(db, new Date());
  }, [db, reminderTick]);

  // Dispatch real Browser Push Notifications once per day/milestone when granted
  useEffect(() => {
    if (!authUser || authUser.role === 'PARENT') return;
    if (reminderEvaluation.reminders.length === 0) return;
    dispatchScheduledBrowserNotifications(reminderEvaluation.reminders, new Date());
  }, [authUser, reminderEvaluation.reminders]);

  const visibleInAppReminders = useMemo(() => {
    void dismissedRemindersVersion;
    return reminderEvaluation.reminders.filter((r) => !isReminderDismissedToday(r.id));
  }, [reminderEvaluation.reminders, dismissedRemindersVersion]);

  const handleRequestPushNotifications = useCallback(async () => {
    const nextPerm = await requestBrowserNotificationPermission();
    setBrowserNotifPerm(nextPerm);
    if (nextPerm === 'granted') {
      dispatchScheduledBrowserNotifications(reminderEvaluation.reminders, new Date());
    }
  }, [reminderEvaluation.reminders]);

  const handleRefreshQuestionMetadata = useCallback(async () => {
    try {
      const metaRes = await fetchQuestionMetadata(5000, 0);
      if (metaRes && Array.isArray(metaRes.items)) {
        setDb((prev) => ({
          ...prev,
          questions: metaRes.items.map((m) => ({
            id: m.id,
            code: m.code,
            subject: m.subject,
            topic: m.topic,
            subtopic: m.subtopic,
            difficulty: m.difficulty,
            gradeLevel: normalizeGradeLevel(m.gradeLevel),
            question: '',
            choices: ['', '', '', ''] as [string, string, string, string],
            hint: '',
            recommendedSeconds: m.recommendedSeconds,
            active: m.active,
            illustration_type: m.illustration_type ?? 'none',
            questionType: m.questionType ?? 'mcq',
            qcStatus: m.qcStatus,
            pool: m.pool ?? 'SECURE_EXAM',
          })),
        }));
      }
    } catch {
      // non-blocking metadata refresh
    }
  }, []);

  const handleAuthenticated = useCallback(
    (user: AuthUser) => {
      if (!isOfflineUser(user)) {
        saveLastAuthenticatedUserForOffline(user);
      }
      setForcedPasswordChanged(false);
      setAuthUser(user);
      setRunningSessionId(null);
      setCompletedPreviewSession(null);
      const nextDefaultModule: ModuleKey = getDefaultModuleForRole(user.role);
      authLandedUserIdRef.current = user.id;
      setActiveModule(nextDefaultModule);
      void hydrateUserWorkspace(user);
      if (!isOfflineUser(user) && !isBrowserOffline()) {
        void logUserActivityEvent({
          category: 'AUTH',
          eventType: 'USER_LOGIN',
          moduleKey: nextDefaultModule,
          screenLabel: 'เข้าสู่ระบบ',
          activityState: 'ACTIVE',
          title: `${user.displayName} เข้าสู่ระบบ (${user.role})`,
          detail: `เริ่มใช้งานระบบด้วยบัญชี ${user.email}`,
        });
      }
    },
    [hydrateUserWorkspace]
  );

  const handleLogout = useCallback(async () => {
    authLandedUserIdRef.current = null;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    const skipNetwork = isOfflineUser(authUser) || isBrowserOffline();
    if (authUser && !skipNetwork) {
      await logUserActivityEvent({
        category: 'AUTH',
        eventType: 'USER_LOGOUT',
        moduleKey: activeModule,
        screenLabel: 'ออกจากระบบ',
        activityState: 'IDLE',
        title: `${authUser.displayName} ออกจากระบบ`,
        detail: 'ผู้ใช้งานกดออกจากระบบเรียบร้อย',
      });
    }
    if (!skipNetwork) {
      await logoutSession().catch(() => {});
    }
    clearCachedAccessToken();
    // Explicit logout must not leave the remembered account behind
    // for the next person on a shared device (optimistic re-entry /
    // offline entry as that user).
    clearLastAuthenticatedUserForOffline();
    setAuthUser(null);
    setHydratedUserId(null);
    setLegacyData(null);
    setRunningSessionId(null);
    setCompletedPreviewSession(null);
    setMobileMenuOpen(false);
    setGoogleUser(null);
    setAccessToken(null);
    setApiVerification(null);
    setDb(createInitialDatabase());
  }, [activeModule, authUser]);

  // A 401 from an authenticated API means the session really ended
  // (expired/revoked/hidden). Go to the login screen cleanly instead
  // of leaving the child "logged in" beside a login-required error.
  useEffect(() => {
    const onSessionExpired = () => {
      if (!authUser) return;
      authLandedUserIdRef.current = null;
      clearCachedAccessToken();
      setAuthUser(null);
      setHydratedUserId(null);
      setLegacyData(null);
      setRunningSessionId(null);
      setCompletedPreviewSession(null);
      setMobileMenuOpen(false);
      setGoogleUser(null);
      setAccessToken(null);
      setApiVerification(null);
    };
    window.addEventListener('smart-m1:session-expired', onSessionExpired);
    return () => window.removeEventListener('smart-m1:session-expired', onSessionExpired);
  }, [authUser]);

  const questionMap = useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of db.questions) {
      map.set(q.id, q);
    }
    for (const [id, q] of sessionQuestionsMap.entries()) {
      map.set(id, q);
    }
    return map;
  }, [db.questions, sessionQuestionsMap]);

  const runningSession: ExamSession | null = useMemo(() => {
    if (completedPreviewSession) return completedPreviewSession;
    if (!runningSessionId) return null;
    return db.activeSessions.find((s) => s.id === runningSessionId) ?? null;
  }, [db.activeSessions, runningSessionId, completedPreviewSession]);

  // Global user activity, pause/play duration, and screen snapshot monitor (Admin Live Inspector)
  const activityCtxRef = useRef<{
    moduleKey: string;
    screenLabel: string;
    activityState: ActivityLiveState;
    userId: string | null;
  }>({
    moduleKey: 'dashboard',
    screenLabel: 'Dashboard',
    activityState: 'ACTIVE',
    userId: null,
  });

  const currentModuleLabel = useMemo(() => {
    if (runningSession) {
      return runningSession.status === 'completed'
        ? `ผลสอบ: ${runningSession.title}`
        : `กำลังสอบ: ${runningSession.title}`;
    }
    return NAV_ITEMS.find((item) => item.key === activeModule)?.label ?? activeModule;
  }, [activeModule, runningSession]);

  const currentActivityState: ActivityLiveState = useMemo(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return 'PAUSED';
    }
    if (runningSession) {
      if (runningSession.status === 'completed') return 'ACTIVE';
      return runningSession.isPaused ? 'PAUSED' : 'IN_EXAM';
    }
    if (activeModule === 'game_arena') return 'IN_GAME';
    return 'ACTIVE';
  }, [activeModule, runningSession]);

  activityCtxRef.current = {
    moduleKey: runningSession ? 'exam_runner' : activeModule,
    screenLabel: currentModuleLabel,
    activityState: currentActivityState,
    userId: authUser?.id ?? null,
  };

  // Log navigation transitions and capture settled screen snapshot
  useEffect(() => {
    if (!authUser || !backgroundAllowed()) return;
    const modKey = runningSession ? 'exam_runner' : activeModule;
    const label = currentModuleLabel;
    const state = currentActivityState;

    void logUserActivityEvent({
      category: runningSession ? 'EXAM' : activeModule === 'game_arena' ? 'GAME' : 'NAV',
      eventType: runningSession ? 'EXAM_SCREEN_VIEW' : 'PAGE_VIEW',
      moduleKey: modKey,
      screenLabel: label,
      activityState: state,
      title: `เปิดหน้า: ${label}`,
      detail: runningSession
        ? `โหมด ${runningSession.mode} · สถานะ ${runningSession.status}`
        : `สลับมายังเมนู ${label}`,
    });

    const snapTimer = window.setTimeout(() => {
      const ctx = activityCtxRef.current;
      if (!ctx.userId) return;
      void captureAndUploadScreenSnapshot({
        moduleKey: ctx.moduleKey,
        screenLabel: ctx.screenLabel,
        activityState: ctx.activityState,
        triggerReason: 'navigation',
      });
    }, 1200);

    return () => window.clearTimeout(snapTimer);
  }, [authUser?.id, activeModule, runningSession?.id, runningSession?.status]);

  // 45s visible-tab heartbeat, visibility pause/resume tracking, and periodic screen snapshot (~120s)
  useEffect(() => {
    if (!authUser) return;
    const userId = authUser.id;
    let hiddenSinceMs: number | null =
      typeof document !== 'undefined' && document.visibilityState !== 'visible' ? Date.now() : null;

    const getCompactGameProfile = () => {
      try {
        const gp = loadArenaProfile(userId);
        const lv = getLevelInfo(gp.xp);
        return {
          xp: gp.xp,
          level: lv.level,
          coins: gp.coins,
          petName: gp.petName,
          petAffection: gp.petAffection,
          bestTowerFloor: gp.bestTowerFloor,
          bestMatchScore: gp.bestMatchScore,
          bestBlitzScore: gp.bestBlitzScore,
          bestCombo: gp.bestCombo,
          totalBossDefeats: Object.values(gp.bossDefeats).reduce((sum, n) => sum + n, 0),
          totalCorrect: gp.totalArenaCorrect,
          totalAnswered: gp.totalArenaAnswered,
        };
      } catch {
        return null;
      }
    };

    // Immediate presence ping on login
    void sendActivityHeartbeat({
      currentModule: activityCtxRef.current.moduleKey,
      currentLabel: activityCtxRef.current.screenLabel,
      activityState: activityCtxRef.current.activityState,
      deltaActiveSec: 0,
      deltaPausedSec: 0,
      gameProfile: getCompactGameProfile(),
    });

    const onVisibilityChange = () => {
      const ctx = activityCtxRef.current;
      if (document.visibilityState !== 'visible') {
        hiddenSinceMs = Date.now();
        markSnapshotSkipped('tab_hidden');
        void sendActivityHeartbeat({
          currentModule: ctx.moduleKey,
          currentLabel: ctx.screenLabel,
          activityState: 'PAUSED',
          deltaActiveSec: 0,
          deltaPausedSec: 0,
          gameProfile: getCompactGameProfile(),
        });
        void logUserActivityEvent({
          category: 'PAUSE',
          eventType: 'TAB_HIDDEN_BREAK',
          moduleKey: ctx.moduleKey,
          screenLabel: ctx.screenLabel,
          activityState: 'PAUSED',
          title: `พักหน้าจอ / สลับแท็บออกจาก ${ctx.screenLabel}`,
          detail: 'ระบบเริ่มนับเวลาพักจากการสลับหน้าต่างหรือพักเบรก',
        });
      } else {
        const pausedSec = hiddenSinceMs ? Math.max(1, Math.round((Date.now() - hiddenSinceMs) / 1000)) : 0;
        hiddenSinceMs = null;
        void sendActivityHeartbeat({
          currentModule: ctx.moduleKey,
          currentLabel: ctx.screenLabel,
          activityState: ctx.activityState === 'PAUSED' ? 'ACTIVE' : ctx.activityState,
          deltaActiveSec: 0,
          deltaPausedSec: 0,
          gameProfile: getCompactGameProfile(),
        });
        void logUserActivityEvent({
          category: 'PAUSE',
          eventType: 'TAB_RETURNED',
          moduleKey: ctx.moduleKey,
          screenLabel: ctx.screenLabel,
          activityState: ctx.activityState === 'PAUSED' ? 'ACTIVE' : ctx.activityState,
          title: `กลับเข้าหน้าจอ ${ctx.screenLabel}`,
          detail: pausedSec > 0 ? `พักหรือสลับออกไปนาน ${pausedSec} วินาที` : 'กลับเข้าใช้งานต่อ',
          pausedSec,
        });
        window.setTimeout(() => {
          const latestCtx = activityCtxRef.current;
          void captureAndUploadScreenSnapshot({
            moduleKey: latestCtx.moduleKey,
            screenLabel: latestCtx.screenLabel,
            activityState: latestCtx.activityState,
            triggerReason: 'tab_return',
            force: true,
          });
        }, 700);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    const intervalId = window.setInterval(() => {
      if (!backgroundAllowed()) return;
      // Hidden tabs already sent one PAUSED heartbeat on visibilitychange.
      // Do not keep polling from the background; the return event sends
      // the resume heartbeat immediately.
      if (document.visibilityState !== 'visible') {
        markSnapshotSkipped('tab_hidden');
        return;
      }
      const ctx = activityCtxRef.current;
      const isPausedNow = ctx.activityState === 'PAUSED';
      const liveState: ActivityLiveState = isPausedNow ? 'PAUSED' : ctx.activityState;

      void sendActivityHeartbeat({
        currentModule: ctx.moduleKey,
        currentLabel: ctx.screenLabel,
        activityState: liveState,
        deltaActiveSec: isPausedNow ? 0 : 45,
        deltaPausedSec: isPausedNow ? 45 : 0,
        gameProfile: getCompactGameProfile(),
      });

      // Periodic snapshot ~60s from last success; if the previous attempt
      // failed, retry on a later tick instead of waiting a full cycle.
      if (!isPausedNow && shouldAttemptSnapshot(getSnapshotTiming(), Date.now())) {
        void captureAndUploadScreenSnapshot({
          moduleKey: ctx.moduleKey,
          screenLabel: ctx.screenLabel,
          activityState: liveState,
          triggerReason: 'periodic',
        });
      }
    }, 45_000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [authUser?.id]);

  const appendLog = useCallback(
    (level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR', module: string, action: string, message: string) => {
      setDb((prev) => ({
        ...prev,
        logs: [createLogEntry(level, module, action, message), ...prev.logs].slice(0, 300),
      }));
    },
    []
  );

  const completeAuthVerification = async (
    user: User,
    token: string,
    inspection: ScopeInspectionResult,
    actionLabel: string
  ): Promise<{ authorized: boolean; token: string | null; user: User }> => {
    setGoogleUser(user);
    setScopeInspection(inspection);

    if (!token || !inspection.allRequiredGranted) {
      clearCachedAccessToken();
      setAccessToken(null);
      setApiVerification({
        ok: false,
        scopeInspection: inspection,
        driveApiVerified: false,
        sheetsApiVerified: false,
        missingScopes: inspection.missingScopes,
        message: `สิทธิ์ไม่ครบถ้วน (ขาด: ${inspection.missingScopes.join(', ')})`,
      });
      appendLog(
        'WARN',
        'Auth',
        'INSUFFICIENT_SCOPES',
        `${actionLabel}: ยืนยันตัวตนแล้ว (${user.email}) แต่ขาดสิทธิ์ ${inspection.missingScopes.join(', ')}`
      );
      return { authorized: false, token: null, user };
    }

    const verification = await verifyWorkspaceApiAccess(token, db.cloud.spreadsheetId);
    setApiVerification(verification);
    if (!verification.ok) {
      clearCachedAccessToken();
      setAccessToken(null);
      appendLog('WARN', 'Auth', 'API_VERIFY_FAIL', `${actionLabel}: ${verification.message}`);
      return { authorized: false, token: null, user };
    }

    setAccessToken(token);
    appendLog(
      'SUCCESS',
      'Auth',
      'GOOGLE_AUTHORIZED',
      `${actionLabel}: ยืนยันตัวตนและสิทธิ์ Drive/Sheets API สำเร็จ (${user.email})`
    );
    return { authorized: true, token, user };
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const { user, accessToken: token, scopeInspection: insp } = await (await loadGoogleAuth()).signInWithGoogleWorkspace();
      return await completeAuthVerification(user, token, insp, 'Sign-In');
    } catch (err) {
      clearCachedAccessToken();
      setAccessToken(null);
      setApiVerification(null);
      appendLog(
        'ERROR',
        'Auth',
        'GOOGLE_SIGNIN_FAIL',
        err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบ Google ได้'
      );
      return { authorized: false, token: null, user: null };
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleReauthorize = async () => {
    setIsSigningIn(true);
    try {
      const {
        user,
        accessToken: token,
        scopeInspection: insp,
      } = await (await loadGoogleAuth()).reauthorizeGoogleWorkspace(googleUser?.email ?? null);
      return await completeAuthVerification(user, token, insp, 'Re-Authorize');
    } catch (err) {
      clearCachedAccessToken();
      setAccessToken(null);
      setApiVerification(null);
      appendLog(
        'ERROR',
        'Auth',
        'GOOGLE_REAUTH_FAIL',
        err instanceof Error ? err.message : 'ไม่สามารถขออนุญาตสิทธิ์เพิ่มเติมได้'
      );
      return { authorized: false, token: null, user: googleUser };
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleTokenInvalidated = useCallback((reason: string) => {
    clearCachedAccessToken();
    setAccessToken(null);
    setApiVerification((prev) =>
      prev
        ? { ...prev, ok: false, driveApiVerified: false, sheetsApiVerified: false, message: reason }
        : null
    );
  }, []);

  const handleGoogleSignOut = async () => {
    await (await loadGoogleAuth()).signOutGoogleWorkspace();
    setGoogleUser(null);
    setAccessToken(null);
    setScopeInspection(null);
    setApiVerification(null);
    appendLog('INFO', 'Auth', 'GOOGLE_SIGNOUT', 'ออกจากระบบบัญชี Google และล้างโทเค็นในหน่วยความจำแล้ว');
  };

  const mergeSessionQuestionsIntoMemory = useCallback((questions: Question[]) => {
    setSessionQuestionsMap((prev) => {
      const next = new Map(prev);
      for (const q of questions) {
        next.set(q.id, q);
      }
      return next;
    });
  }, []);

  const launchFromOfflineVault = useCallback(
    async (params: {
      mode: ExamModeType;
      title: string;
      subject?: SubjectKey | 'all';
      subjects?: SubjectKey[];
      difficulty?: Difficulty | 'all';
      gradeLevel?: GradeLevel | 'all';
      count?: number;
      questionIds?: string[];
      timeLimitSec?: number | null;
      perQuestionTargetSec?: number | null;
      seenQuestionIds?: string[];
    }) => {
      let installedBundle;
      try {
        installedBundle = await loadInstalledOfflinePack();
      } catch (err) {
        setExamErrorBanner(
          err instanceof Error
            ? `เปิดชุดข้อสอบออฟไลน์ไม่ได้: ${err.message} หากเพิ่งเปลี่ยนรหัสออฟไลน์ กรุณาให้แอดมินแพ็กชุดใหม่ด้วยรหัสปัจจุบัน`
            : 'เปิดชุดข้อสอบออฟไลน์ไม่ได้ กรุณาให้แอดมินแพ็กชุดใหม่'
        );
        return;
      }
      const vaultAll = installedBundle?.questions ?? [];
      const isEncryptedVault = Boolean(installedBundle?.encryptedAnswerVault);
      const mergedSeen = Array.from(
        new Set([...(params.seenQuestionIds ?? []), ...getOfflineSeenQuestionIds(authUser?.id)])
      );
      const { questions: picked, choiceOrders } = selectEncryptedOfflineExamSet(vaultAll, {
        subject: params.subject ?? 'all',
        subjects: params.subjects,
        gradeLevel: params.gradeLevel ?? 'all',
        difficulty: params.difficulty ?? 'all',
        count: params.count ?? 20,
        questionIds: params.questionIds,
        seenQuestionIds: mergedSeen,
      });
      if (picked.length === 0) {
        setExamErrorBanner('ไม่พบข้อสอบในคลังออฟไลน์ กรุณาให้แอดมินหลักหรือแอดมินรองติดตั้งชุดข้อสอบเข้ารหัสในเครื่องก่อนใช้งาน');
        return;
      }
      recordOfflineSeenQuestionIds(authUser?.id, picked.map((q) => q.id));
      mergeSessionQuestionsIntoMemory(picked);
      const effectiveMode: ExamModeType =
        isEncryptedVault && params.mode === 'practice' ? 'exam' : params.mode;
      const baseSession = createExamSession({
        mode: effectiveMode,
        title: params.title.includes('ออฟไลน์') ? params.title : `${params.title} [Offline Vault]`,
        subjectFilter: params.subject ?? 'all',
        questions: picked,
        timeLimitSec: params.timeLimitSec ?? null,
        perQuestionTargetSec: params.perQuestionTargetSec ?? null,
      });
      const session: ExamSession = {
        ...baseSession,
        choiceOrders,
        ...(isEncryptedVault
          ? {
              offlineEncryptedVault: true,
              offlinePinLocked: true,
              offlinePinHint:
                installedBundle?.encryptedAnswerVault?.pinHint || installedBundle?.meta.pinHint,
            }
          : {}),
      };
      setPendingShortfall(null);
      setCompletedPreviewSession(null);
      setDb((prev) => ({
        ...prev,
        activeSessions: [session, ...prev.activeSessions],
        logs: [
          createLogEntry(
            'INFO',
            'OfflinePackEngine',
            'START_OFFLINE_SESSION',
            `เริ่มทำข้อสอบออฟไลน์ ${session.title} (${picked.length} ข้อ${isEncryptedVault ? ' · เข้ารหัส AES-256' : ''})`
          ),
          ...prev.logs,
        ].slice(0, 300),
      }));
      setRunningSessionId(session.id);
      setMobileMenuOpen(false);
    },
    [authUser?.id, mergeSessionQuestionsIntoMemory]
  );

  const launchServerExamInner = useCallback(
    async (
      params: {
        mode: ExamModeType;
        title: string;
        subject?: SubjectKey | 'all';
        subjects?: SubjectKey[];
        difficulty?: Difficulty | 'all';
        gradeLevel?: GradeLevel | 'all';
        examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
        sourceTag?: string;
        count?: number;
        questionIds?: string[];
        timeLimitSec?: number | null;
        perQuestionTargetSec?: number | null;
        targetPassPct?: number;
        targetBlueprintLabel?: string;
        subjectQuotas?: Partial<Record<SubjectKey, number>>;
        subjectWeights?: Partial<Record<SubjectKey, number>>;
        excludeQuestionIds?: string[];
        clientRequestId?: string;
      },
      shortfallResolution?: UnseenShortfallResolution
    ): Promise<boolean> => {
      // Pressing retry while a create is still running joins the same
      // launch (same clientRequestId inside) instead of starting a
      // second create or doing nothing.
      if (examLaunchPromiseRef.current) return examLaunchPromiseRef.current;
      if (examLaunchInFlightRef.current) return false;
      examLaunchInFlightRef.current = true;
      setExamLaunching(true);
      setExamErrorBanner(null);
      setExamLaunchRetry(null);
      try {
      const clientSeenIds =
        !params.questionIds || params.questionIds.length === 0
          ? Array.from(
              new Set([
                ...(params.excludeQuestionIds ?? []),
                ...getOfflineSeenQuestionIds(authUser?.id),
                ...[...db.history, ...db.activeSessions].flatMap((s) =>
                  Array.isArray(s.questionIds) ? s.questionIds : []
                ),
              ])
            )
          : undefined;

      const activeStudentGrade =
        authUser?.role === 'STUDENT' ? normalizeGradeLevel(db.profile.grade) : null;
      const effectiveParams =
        (!params.questionIds || params.questionIds.length === 0) &&
        (activeStudentGrade === 'P4' || activeStudentGrade === 'P5')
          ? { ...params, gradeLevel: activeStudentGrade }
          : params;

      if (isOfflineUser(authUser) || isBrowserOffline() || getOfflineForceModePref()) {
        await launchFromOfflineVault({
          ...effectiveParams,
          seenQuestionIds: clientSeenIds,
        });
        return true;
      }

      const launchClientRequestId =
        effectiveParams.clientRequestId ||
        (typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
      try {
        const res = await createSecureExamSession({
          ...effectiveParams,
          clientRequestId: launchClientRequestId,
          ...(clientSeenIds && clientSeenIds.length > 0 ? { seenQuestionIds: clientSeenIds } : {}),
          ...(shortfallResolution ? { shortfallResolution } : {}),
        });
        setPendingShortfall(null);
        recordOfflineSeenQuestionIds(authUser?.id, res.session.questionIds);
        mergeSessionQuestionsIntoMemory(res.questions);
        setCompletedPreviewSession(null);
        setDb((prev) => ({
          ...prev,
          activeSessions: [
            res.session,
            ...prev.activeSessions.filter(
              (s) =>
                s.id !== res.session.id &&
                // A new Daily set supersedes earlier unfinished Daily sets.
                !(res.session.mode === 'daily_pretest' && s.mode === 'daily_pretest')
            ),
          ],
          logs: [
            createLogEntry(
              'INFO',
              'SecureExamEngine',
              'START_SESSION',
              `เริ่ม ${res.session.title} (${res.session.id})`
            ),
            ...prev.logs,
          ].slice(0, 300),
        }));
        setRunningSessionId(res.session.id);
        setMobileMenuOpen(false);
        return true;
      } catch (err) {
        const typedErr = err as Error & {
          status?: number;
          code?: string;
          shortfall?: UnseenShortfallProposal;
        };
        if (
          typedErr?.status === 409 &&
          typedErr?.code === 'UNSEEN_SHORTFALL_CONFIRMATION_REQUIRED' &&
          typedErr.shortfall
        ) {
          setPendingShortfall({
            params: effectiveParams,
            proposal: typedErr.shortfall,
          });
          return false;
        }
        const rawMsg = err instanceof Error ? err.message : '';
        const isNetworkDrop =
          isBrowserOffline() ||
          rawMsg.includes('Failed to fetch') ||
          rawMsg.includes('NetworkError') ||
          rawMsg.includes('Load failed') ||
          rawMsg.includes('network');
        if (isNetworkDrop) {
          await launchFromOfflineVault({
            ...effectiveParams,
            seenQuestionIds: clientSeenIds,
          });
          return true;
        }
        const msg = rawMsg || 'ไม่สามารถสร้างชุดข้อสอบจากเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        setExamLaunchRetry(() => () => {
          // Manual retry reuses the same clientRequestId: if the first
          // attempt actually created the set server-side, the server
          // returns that set instead of minting a duplicate.
          void launchServerExam(
            { ...params, clientRequestId: launchClientRequestId },
            shortfallResolution
          );
        });
        appendLog('ERROR', 'SecureExamEngine', 'START_SESSION_FAIL', msg);
        return false;
      }
      } finally {
        examLaunchInFlightRef.current = false;
        setExamLaunching(false);
      }
    },
    [
      authUser,
      db.profile.grade,
      db.history,
      db.activeSessions,
      launchFromOfflineVault,
      mergeSessionQuestionsIntoMemory,
      appendLog,
    ]
  );

  const launchServerExam = useCallback(
    (
      params: Parameters<typeof launchServerExamInner>[0],
      shortfallResolution?: Parameters<typeof launchServerExamInner>[1]
    ): Promise<boolean> => {
      if (examLaunchPromiseRef.current) return examLaunchPromiseRef.current;
      const promise = launchServerExamInner(params, shortfallResolution).finally(() => {
        if (examLaunchPromiseRef.current === promise) examLaunchPromiseRef.current = null;
      });
      examLaunchPromiseRef.current = promise;
      return promise;
    },
    [launchServerExamInner]
  );

  const handleResolveShortfall = useCallback(
    async (resolution: 'use_unseen_only' | 'include_review_repeats') => {
      if (!pendingShortfall || resolvingShortfall) return;
      setResolvingShortfall(true);
      try {
        await launchServerExam(pendingShortfall.params, resolution);
      } finally {
        setResolvingShortfall(false);
      }
    },
    [pendingShortfall, resolvingShortfall, launchServerExam]
  );

  const handleLaunchOfflineVaultExam = useCallback(
    (params: {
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
    }) => {
      setExamErrorBanner(null);
      const tagged = params.questions.map((q) => ({ ...q, pool: 'OFFLINE_PRACTICE' as const }));
      mergeSessionQuestionsIntoMemory(tagged);
      const baseSession = createExamSession({
        mode: params.offlineEncryptedVault ? 'exam' : params.mode,
        title: params.title,
        subjectFilter: params.subject,
        questions: tagged,
        timeLimitSec: params.timeLimitSec,
        perQuestionTargetSec: params.mode === 'speed' ? 30 : null,
      });
      const session: ExamSession = {
        ...baseSession,
        ...(params.choiceOrders ? { choiceOrders: params.choiceOrders } : {}),
        ...(params.offlineEncryptedVault
          ? {
              offlineEncryptedVault: true,
              offlinePinLocked: true,
              offlinePinHint: params.offlinePinHint,
            }
          : {}),
      };
      setCompletedPreviewSession(null);
      setDb((prev) => ({
        ...prev,
        activeSessions: [session, ...prev.activeSessions],
      }));
      setRunningSessionId(session.id);
      setMobileMenuOpen(false);
    },
    [mergeSessionQuestionsIntoMemory]
  );

  const handleSyncOfflineOutbox = useCallback(async (): Promise<number> => {
    const pendingBefore = listOfflinePendingSyncItems().filter((x) => !x.synced).length;
    const ok = await flushStudentStateToCloud(dbRef.current);
    if (ok) {
      markAllOfflineSyncItemsSynced();
      return pendingBefore;
    }
    return 0;
  }, [flushStudentStateToCloud]);

  const handleStartOfflinePractice = () => {
    setExamErrorBanner(null);
    const activeGrade = normalizeGradeLevel(db.profile.grade);
    const lockedLowerGrade =
      authUser?.role === 'STUDENT' && (activeGrade === 'P4' || activeGrade === 'P5')
        ? activeGrade
        : 'all';
    const seenOffline = Array.from(
      new Set([
        ...getOfflineSeenQuestionIds(authUser?.id),
        ...[...db.history, ...db.activeSessions].flatMap((s) =>
          Array.isArray(s.questionIds) ? s.questionIds : []
        ),
      ])
    );
    void loadInstalledOfflinePack().then((installedBundle) => {
      const vaultQuestions = installedBundle?.questions ?? [];
      const isEncryptedVault = Boolean(installedBundle?.encryptedAnswerVault);
      const { questions: picked, choiceOrders } = selectEncryptedOfflineExamSet(vaultQuestions, {
        subject: 'all',
        gradeLevel: lockedLowerGrade,
        count: Math.min(20, Math.max(1, vaultQuestions.length || 20)),
        seenQuestionIds: seenOffline,
      });
      recordOfflineSeenQuestionIds(authUser?.id, picked.map((q) => q.id));
      mergeSessionQuestionsIntoMemory(picked);
      const baseSession = createExamSession({
        mode: isEncryptedVault ? 'exam' : 'practice',
        title: `ชุดฝึกออฟไลน์ในเครื่อง (${picked.length} ข้อ · คลัง ${(vaultQuestions.length || picked.length).toLocaleString()} ข้อ)`,
        subjectFilter: 'all',
        questions: picked,
        timeLimitSec: null,
        perQuestionTargetSec: null,
      });
      const session: ExamSession = {
        ...baseSession,
        choiceOrders,
        ...(isEncryptedVault
          ? {
              offlineEncryptedVault: true,
              offlinePinLocked: true,
              offlinePinHint:
                installedBundle?.encryptedAnswerVault?.pinHint || installedBundle?.meta.pinHint,
            }
          : {}),
      };
      setCompletedPreviewSession(null);
      setDb((prev) => ({
        ...prev,
        activeSessions: [session, ...prev.activeSessions],
      }));
      setRunningSessionId(session.id);
      setMobileMenuOpen(false);
    }).catch((err) => {
      setExamErrorBanner(
        err instanceof Error
          ? `เปิดชุดฝึกออฟไลน์ไม่ได้: ${err.message} หากเพิ่งเปลี่ยนรหัสออฟไลน์ กรุณาให้แอดมินแพ็กชุดใหม่ด้วยรหัสปัจจุบัน`
          : 'เปิดชุดฝึกออฟไลน์ไม่ได้ กรุณาให้แอดมินแพ็กชุดใหม่'
      );
    });
  };

  const handleStartConfiguredExam = (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
    sourceTag?: string;
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
    targetPassPct?: number;
    targetBlueprintLabel?: string;
    subjectQuotas?: Partial<Record<SubjectKey, number>>;
    subjectWeights?: Partial<Record<SubjectKey, number>>;
  }) => {
    void launchServerExam({
      mode: config.mode,
      title: config.title,
      subject: config.subject,
      ...(config.subjects && config.subjects.length > 0 ? { subjects: config.subjects } : {}),
      difficulty: config.difficulty ?? 'all',
      gradeLevel: config.gradeLevel ?? 'all',
      examTrack: config.examTrack ?? 'all',
      ...(config.sourceTag ? { sourceTag: config.sourceTag } : {}),
      count: config.count,
      timeLimitSec: config.timeLimitSec,
      perQuestionTargetSec: config.perQuestionTargetSec,
      ...(config.targetPassPct !== undefined ? { targetPassPct: config.targetPassPct } : {}),
      ...(config.targetBlueprintLabel ? { targetBlueprintLabel: config.targetBlueprintLabel } : {}),
      ...(config.subjectQuotas ? { subjectQuotas: config.subjectQuotas } : {}),
      ...(config.subjectWeights ? { subjectWeights: config.subjectWeights } : {}),
    });
  };

  const handleStartQuickExam = (
    mode: 'exam' | 'practice' | 'speed',
    subject: SubjectKey | 'all',
    count: number
  ) => {
    const activeGrade = normalizeGradeLevel(db.profile.grade);
    const gradeLabel = GRADE_LEVEL_LABELS[activeGrade];
    const gradeTag = ` [${gradeLabel}]`;
    const title =
      mode === 'exam'
        ? `จำลองสอบด่วน${gradeTag} (${count} ข้อ)`
        : mode === 'practice'
          ? `ฝึกทำพร้อมเฉลย${gradeTag} (${count} ข้อ)`
          : `ฝึกความเร็ว 30 วิ/ข้อ${gradeTag} (${count} ข้อ)`;
    handleStartConfiguredExam({
      mode,
      subject,
      gradeLevel: activeGrade,
      count,
      timeLimitSec: mode === 'exam' ? count * 72 : mode === 'speed' ? count * 30 : null,
      perQuestionTargetSec: mode === 'speed' ? 30 : null,
      title,
    });
  };

  const handleStartTargetedByIds = (
    mode: ExamModeType,
    title: string,
    questionIds: string[]
  ): Promise<boolean> => {
    const validIds = Array.from(
      new Set(questionIds.filter((id) => id && !id.startsWith('q-off-')))
    );
    if (validIds.length === 0) {
      setExamErrorBanner('ยังไม่มีข้อจุดอ่อนที่ใช้ได้ กรุณาทำชุดประเมินก่อน');
      return Promise.resolve(false);
    }
    return launchServerExam({
      mode,
      title,
      subject: 'all',
      gradeLevel: normalizeGradeLevel(db.profile.grade),
      questionIds: validIds,
      count: validIds.length,
      timeLimitSec: null,
      perQuestionTargetSec: null,
    });
  };

  const handleUpdateSession = useCallback((updated: ExamSession) => {
    setDb((prev) => ({
      ...prev,
      activeSessions: prev.activeSessions.map((s) => (s.id === updated.id ? updated : s)),
    }));
  }, []);

  const handleSaveServerAnswer = useCallback(
    async (params: {
      session: ExamSession;
      questionId: string;
      selectedIndex?: number | null;
      textAnswer?: string | null;
      structuredAnswer?: Record<string, unknown> | null;
      confidence?: 'confident' | 'unsure' | 'guess' | null;
      hintsUsedCount?: 0 | 1 | 2 | 3;
      hintEvents?: Array<{ step: 1 | 2 | 3; at: string }>;
      timeSpentSec: number;
      elapsedSec: number;
      currentIndex: number;
      guidedRetryEligible?: boolean;
    }): Promise<{ ok: boolean; guidedRetryPrompt?: boolean }> => {
      if (!params.session.serverManaged) return { ok: true };
      try {
        const res = await saveSecureExamAnswer(params.session.id, {
          questionId: params.questionId,
          selectedIndex: params.selectedIndex,
          textAnswer: params.textAnswer,
          structuredAnswer: params.structuredAnswer,
          confidence: params.confidence,
          hintsUsedCount: params.hintsUsedCount,
          hintEvents: params.hintEvents,
          timeSpentSec: params.timeSpentSec,
          elapsedSec: params.elapsedSec,
          currentIndex: params.currentIndex,
          guidedRetryEligible: params.guidedRetryEligible,
        });
        if (res.nextQuestion) {
          mergeSessionQuestionsIntoMemory([res.nextQuestion]);
        }
        setDb((prev) => ({
          ...prev,
          activeSessions: prev.activeSessions.map((s) => {
            if (s.id !== params.session.id) return s;
            const nextQ = res.nextQuestion;
            const hasNextQ = nextQ && !s.questionIds.includes(nextQ.id);
            const nextQuestionIds = hasNextQ ? [...s.questionIds, nextQ.id] : s.questionIds;
            const nextAttempts: Record<string, typeof res.attempt> = {
              ...s.attempts,
              [params.questionId]: res.attempt,
            };
            if (hasNextQ && !nextAttempts[nextQ.id]) {
              nextAttempts[nextQ.id] = {
                questionId: nextQ.id,
                selectedIndex: null,
                textAnswer: null,
                isUnknown: false,
                skipped: false,
                isCorrect: null,
                timeSpentSec: 0,
                flagged: false,
                answeredAt: null,
              };
            }
            return {
              ...s,
              questionIds: nextQuestionIds,
              updatedAt: res.updatedAt ?? s.updatedAt,
              attempts: nextAttempts,
              revealedAnswers: res.revealed
                ? { ...(s.revealedAnswers ?? {}), [params.questionId]: res.revealed }
                : s.revealedAnswers,
              adaptiveState: res.adaptiveState ?? s.adaptiveState,
            };
          }),
        }));
        return { ok: true, guidedRetryPrompt: Boolean(res.guidedRetryPrompt) };
      } catch (err) {
        const typedErr = err as Error & { status?: number; code?: string };
        const msg =
          typedErr?.code === 'EXAM_DEADLINE_EXCEEDED'
            ? 'หมดเวลาการทำข้อสอบตามเวลาเซิร์ฟเวอร์แล้ว กรุณากดส่งตรวจคำตอบ'
            : typedErr?.status === 409 || typedErr?.code === 'SESSION_ALREADY_COMPLETED'
              ? 'ชุดข้อสอบนี้ถูกส่งตรวจจากแท็บหรืออุปกรณ์อื่นเรียบร้อยแล้ว ระบบจะล็อกการแก้ไขคำตอบ'
              : typedErr instanceof Error
                ? typedErr.message
                : 'ไม่สามารถบันทึกคำตอบบนเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        return { ok: false };
      }
    },
    [mergeSessionQuestionsIntoMemory]
  );

  const handleSkipServerQuestion = useCallback(
    async (params: {
      session: ExamSession;
      questionId: string;
      timeSpentSec: number;
      elapsedSec: number;
    }): Promise<boolean> => {
      if (!params.session.serverManaged) return true;
      try {
        await skipSecureExamQuestion(params.session.id, {
          questionId: params.questionId,
          timeSpentSec: params.timeSpentSec,
          elapsedSec: params.elapsedSec,
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ไม่สามารถบันทึกการข้ามข้อบนเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        return false;
      }
    },
    []
  );

  const handleMarkServerUnknown = useCallback(
    async (params: {
      session: ExamSession;
      questionId: string;
      timeSpentSec: number;
      elapsedSec: number;
      notYetLearned?: boolean;
    }): Promise<boolean> => {
      if (!params.session.serverManaged) return true;
      try {
        await markSecureExamUnknown(params.session.id, {
          questionId: params.questionId,
          timeSpentSec: params.timeSpentSec,
          elapsedSec: params.elapsedSec,
          ...(params.notYetLearned ? { notYetLearned: true } : {}),
        });
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : params.notYetLearned
              ? 'ไม่สามารถบันทึกสถานะ "ยังไม่เคยเรียนเรื่องนี้" บนเซิร์ฟเวอร์ได้'
              : 'ไม่สามารถบันทึกสถานะ "ไม่ทราบคำตอบ" บนเซิร์ฟเวอร์ได้';
        setExamErrorBanner(msg);
        return false;
      }
    },
    []
  );

  const handleSyncServerProgress = useCallback(
    (
      session: ExamSession,
      flagUpdate?: { questionId: string; flagged: boolean },
      integrityEvent?: import('./types/exam').IntegrityEventInput
    ) => {
      if (!session.serverManaged || session.status !== 'in_progress') return;
      const questionTimes: Record<string, number> = {};
      for (const [qId, att] of Object.entries(session.attempts)) {
        if (att.timeSpentSec > 0) questionTimes[qId] = att.timeSpentSec;
      }
      const integrityCounts = session.integrity
        ? {
            tabSwitchCount: session.integrity.tabSwitchCount,
            copyAttemptCount: session.integrity.copyAttemptCount,
            fullscreenExitCount: session.integrity.fullscreenExitCount,
            pasteAttemptCount: session.integrity.pasteAttemptCount ?? 0,
            shortcutAttemptCount: session.integrity.shortcutAttemptCount ?? 0,
            splitScreenCount: session.integrity.splitScreenCount ?? 0,
            switchAfterRevealAttemptCount: session.integrity.switchAfterRevealAttemptCount ?? 0,
            awayTotalSec: session.integrity.awayTotalSec ?? 0,
            awayMaxSec: session.integrity.awayMaxSec ?? 0,
            rapidGuessCount: session.integrity.rapidGuessCount ?? 0,
            rapidStreakMax: session.integrity.rapidStreakMax ?? 0,
            rapidClickCount: session.integrity.rapidClickCount ?? 0,
            refreshCount: session.integrity.refreshCount ?? 0,
            concurrentCount: session.integrity.concurrentCount ?? 0,
            idleLocked: Boolean(session.integrity.idleLocked),
            violationLocked: Boolean(session.integrity.violationLocked),
          }
        : undefined;
      void syncSecureExamProgress(session.id, {
        elapsedSec: session.elapsedSec,
        pausedDurationSec: session.pausedDurationSec ?? 0,
        currentIndex: session.currentIndex,
        isPaused: session.isPaused,
        questionTimes,
        ...(flagUpdate
          ? { flagQuestionId: flagUpdate.questionId, flagged: flagUpdate.flagged }
          : {}),
        ...(integrityEvent ? { integrityEvent } : {}),
        ...(integrityCounts ? { integrityCounts } : {}),
      }).catch(() => {
        // silent retry on next tick
      });
    },
    []
  );

  const handleCompleteSession = useCallback(
    async (finalRaw: ExamSession) => {
      if (isSubmittingExam) return;
      setIsSubmittingExam(true);
      setExamErrorBanner(null);
      try {
        let evaluated: ExamSession;
        let pretestPassToken: string | null = null;

        if (finalRaw.serverManaged) {
          // Send ONLY raw selections & timing — NEVER send client score or isCorrect!
          const finalAnswers: Record<
            string,
            {
              selectedIndex?: number | null;
              textAnswer?: string | null;
              structuredAnswer?: Record<string, unknown> | null;
              confidence?: 'confident' | 'unsure' | 'guess' | null;
              hintsUsedCount?: 0 | 1 | 2 | 3;
              isUnknown?: boolean;
              notYetLearned?: boolean;
              skipped?: boolean;
              flagged?: boolean;
              timeSpentSec?: number;
            }
          > = {};
          for (const qId of finalRaw.questionIds) {
            const att = finalRaw.attempts[qId];
            if (!att) continue;
            finalAnswers[qId] = {
              selectedIndex: att.selectedIndex,
              textAnswer: att.textAnswer ?? null,
              structuredAnswer: att.structuredAnswer ?? null,
              confidence: att.confidence ?? null,
              hintsUsedCount: att.hintsUsedCount ?? 0,
              isUnknown: Boolean(att.isUnknown),
              notYetLearned: Boolean(att.notYetLearned),
              skipped: Boolean(att.skipped),
              flagged: Boolean(att.flagged),
              timeSpentSec: att.timeSpentSec,
            };
          }
          const integrityCounts = finalRaw.integrity
            ? {
                tabSwitchCount: finalRaw.integrity.tabSwitchCount,
                copyAttemptCount: finalRaw.integrity.copyAttemptCount,
                fullscreenExitCount: finalRaw.integrity.fullscreenExitCount,
                pasteAttemptCount: finalRaw.integrity.pasteAttemptCount ?? 0,
                shortcutAttemptCount: finalRaw.integrity.shortcutAttemptCount ?? 0,
                splitScreenCount: finalRaw.integrity.splitScreenCount ?? 0,
                switchAfterRevealAttemptCount: finalRaw.integrity.switchAfterRevealAttemptCount ?? 0,
                awayTotalSec: finalRaw.integrity.awayTotalSec ?? 0,
                awayMaxSec: finalRaw.integrity.awayMaxSec ?? 0,
                rapidGuessCount: finalRaw.integrity.rapidGuessCount ?? 0,
                rapidStreakMax: finalRaw.integrity.rapidStreakMax ?? 0,
                rapidClickCount: finalRaw.integrity.rapidClickCount ?? 0,
                refreshCount: finalRaw.integrity.refreshCount ?? 0,
                concurrentCount: finalRaw.integrity.concurrentCount ?? 0,
                idleLocked: Boolean(finalRaw.integrity.idleLocked),
                violationLocked: Boolean(finalRaw.integrity.violationLocked),
              }
            : undefined;
          const evidenceEvents =
            finalRaw.integrity?.evidenceLog && finalRaw.integrity.evidenceLog.length > 0
              ? finalRaw.integrity.evidenceLog.slice(-80)
              : undefined;
          try {
            const res = await submitSecureExamSession(finalRaw.id, {
              elapsedSec: finalRaw.elapsedSec,
              pausedDurationSec: finalRaw.pausedDurationSec ?? 0,
              ...(integrityCounts ? { integrityCounts } : {}),
              ...(evidenceEvents ? { evidenceEvents } : {}),
              finalAnswers,
            });
            mergeSessionQuestionsIntoMemory(res.questions);
            evaluated = res.session;
            if (res.pretestResult) {
              setPretestFeedback({
                passed: res.pretestResult.passed,
                score: res.pretestResult.score ?? res.session.score,
                totalQuestions: res.pretestResult.totalQuestions ?? res.session.totalQuestions,
                passScoreRequired: res.pretestResult.passScoreRequired,
                rewardCoins: res.pretestResult.rewardCoins,
                rewardXp: res.pretestResult.rewardXp,
              });
              if (res.pretestResult.passed && res.pretestResult.passToken) {
                pretestPassToken = res.pretestResult.passToken;
                storePretestPassToken(pretestPassToken);
              }
              window.dispatchEvent(new CustomEvent('smart-m1:governance-refresh'));
            }
          } catch (submitErr) {
            const typedErr = submitErr as Error & { status?: number; code?: string };
            // Idempotent recovery: if already submitted (retry after dropped response or other tab),
            // fetch the authoritative server-graded result instead of leaving the session stuck.
            if (typedErr?.code === 'INTEGRITY_CANCELLED') {
              handleIntegrityCancel(finalRaw, typedErr.message);
              return;
            } else if (typedErr?.status === 409 || typedErr?.code === 'ALREADY_SUBMITTED') {
              const recovered = await getSecureExamResult(finalRaw.id);
              mergeSessionQuestionsIntoMemory(recovered.questions);
              evaluated = recovered.session;
              if (recovered.session.mode === 'daily_pretest') {
                window.dispatchEvent(new CustomEvent('smart-m1:governance-refresh'));
              }
            } else {
              throw submitErr;
            }
          }
        } else if (finalRaw.offlineEncryptedVault && finalRaw.offlinePinLocked) {
          // Encrypted Offline Pack & Go: hold answers in locked completed state until Parent/Teacher enters PIN
          const nowIso = new Date().toISOString();
          const lockedSubmitted: ExamSession = {
            ...finalRaw,
            status: 'completed',
            completedAt: nowIso,
            updatedAt: nowIso,
            isPaused: false,
            offlineEncryptedVault: true,
            offlinePinLocked: true,
            score: 0,
            accuracy: 0,
          };
          const prev = dbRef.current;
          const nextDb: AppDatabase = {
            ...prev,
            activeSessions: prev.activeSessions.filter((s) => s.id !== lockedSubmitted.id),
            logs: [
              createLogEntry(
                'INFO',
                'OfflinePackEngine',
                'SUBMIT_LOCKED_OFFLINE',
                `ส่งข้อสอบออฟไลน์แบบเข้ารหัส ${lockedSubmitted.title} (รอผู้ปกครอง/ครูกรอก PIN ปลดล็อกตรวจคะแนน)`
              ),
              ...prev.logs,
            ].slice(0, 300),
          };
          dbRef.current = nextDb;
          setDb(nextDb);
          setCompletedPreviewSession(lockedSubmitted);
          setRunningSessionId(null);
          return;
        } else {
          // Isolated offline practice pool only
          evaluated = finalizeExamSession(finalRaw, questionMap);
        }

        // Reasoning-choice picks live client-side only (optional session field);
        // the server-graded session does not carry them, so merge them back
        // for the completed summary/history. No correctness flag is stored.
        if (finalRaw.reasoningChoices && !evaluated.reasoningChoices) {
          evaluated = { ...evaluated, reasoningChoices: finalRaw.reasoningChoices };
        }

        // Compute next database state deterministically outside setDb updater so we can
        // reliably await Firestore persistence after state update.
        const prev = dbRef.current;
        const nextWrongBook = { ...prev.wrongBook };
        const completedIso = evaluated.completedAt ?? new Date().toISOString();
        for (const qId of evaluated.questionIds) {
          const att = evaluated.attempts[qId];
          if (!isAttemptCounted(att)) continue;
          const qObj = questionMap.get(qId);
          const wasIndependent =
            att.isCorrect === true &&
            (att.hintsUsedCount ?? 0) === 0 &&
            !att.isRetryAfterReveal;
          const updatedEntry = applySpacedRepetitionResult(
            nextWrongBook[qId],
            qId,
            att.selectedIndex ?? 0,
            Boolean(att.isCorrect),
            completedIso,
            {
              isUnknown: Boolean(att.isUnknown),
              notYetLearned: Boolean(att.notYetLearned),
              inferredErrorCause: !att.isCorrect ? inferSystemErrorCause(att, qObj) : null,
              wasIndependentCorrect: wasIndependent,
            }
          );
          if (updatedEntry) {
            nextWrongBook[qId] = updatedEntry;
          }
        }

        const nextDailyPretest =
          evaluated.mode === 'daily_pretest'
            ? {
                ...recordDailyPretestCompletion(prev.dailyPretest, evaluated),
                ...(pretestPassToken
                  ? {
                      passToken: pretestPassToken,
                      passTokenDate: getBangkokDateKeyFromIso(evaluated.completedAt ?? new Date().toISOString()),
                    }
                  : {}),
              }
            : prev.dailyPretest;

        const nextHistory = [evaluated, ...prev.history.filter((h) => h.id !== evaluated.id)];
        const nextDb: AppDatabase = {
          ...prev,
          activeSessions: prev.activeSessions.filter(
            (s) =>
              s.id !== evaluated.id &&
              // Submitting Daily closes duplicate unfinished Daily sets too.
              !(evaluated.mode === 'daily_pretest' && s.mode === 'daily_pretest')
          ),
          history: nextHistory,
          historyScope: prev.historyScope
            ? { ...prev.historyScope, loadedCount: nextHistory.length }
            : undefined,
          wrongBook: nextWrongBook,
          dailyPretest: nextDailyPretest,
          logs: [
            createLogEntry(
              'SUCCESS',
              'SecureExamEngine',
              'COMPLETE_SESSION',
              `ส่งข้อสอบ ${evaluated.title}: ได้ ${evaluated.score}/${evaluated.totalQuestions} (${evaluated.accuracy}%)`
            ),
            ...prev.logs,
          ].slice(0, 300),
        };

        dbRef.current = nextDb;
        setDb(nextDb);
        setCompletedPreviewSession(evaluated);
        setRunningSessionId(null);

        if (!evaluated.serverManaged && authUser) {
          enqueueOfflineExamSync(authUser.id, evaluated);
        }

        // Await authoritative cloud persistence so Parent Dashboard & Exam History stay strictly in sync
        await flushStudentStateToCloud(nextDb);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ไม่สามารถส่งข้อสอบเพื่อตรวจคะแนนได้';
        setExamErrorBanner(msg);
        appendLog('ERROR', 'SecureExamEngine', 'SUBMIT_FAIL', msg);
      } finally {
        setIsSubmittingExam(false);
      }
    },
    [
      authUser,
      isSubmittingExam,
      mergeSessionQuestionsIntoMemory,
      questionMap,
      appendLog,
      flushStudentStateToCloud,
    ]
  );

  const handleUnlockOfflineSessionPin = useCallback(
    async (
      lockedSession: ExamSession,
      pin: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        const hydratedQuestions = await decryptAndHydrateOfflineSessionQuestions({
          sessionQuestionIds: lockedSession.questionIds,
          questionMap,
          choiceOrders: lockedSession.choiceOrders,
          pin,
        });
        // Merge decrypted answers into React memory only (never written to IndexedDB)
        mergeSessionQuestionsIntoMemory(hydratedQuestions);
        const hydratedMap = new Map<string, Question>(questionMap);
        for (const q of hydratedQuestions) {
          hydratedMap.set(q.id, q);
        }

        const evaluated: ExamSession = {
          ...finalizeExamSession({ ...lockedSession, offlinePinLocked: false }, hydratedMap),
          offlineEncryptedVault: true,
          offlinePinLocked: false,
        };

        const prev = dbRef.current;
        const nextWrongBook = { ...prev.wrongBook };
        const completedIso = evaluated.completedAt ?? new Date().toISOString();
        for (const qId of evaluated.questionIds) {
          const att = evaluated.attempts[qId];
          if (!isAttemptCounted(att)) continue;
          const qObj = hydratedMap.get(qId);
          const wasIndependent =
            att.isCorrect === true &&
            (att.hintsUsedCount ?? 0) === 0 &&
            !att.isRetryAfterReveal;
          const updatedEntry = applySpacedRepetitionResult(
            nextWrongBook[qId],
            qId,
            att.selectedIndex ?? 0,
            Boolean(att.isCorrect),
            completedIso,
            {
              isUnknown: Boolean(att.isUnknown),
              notYetLearned: Boolean(att.notYetLearned),
              inferredErrorCause: !att.isCorrect ? inferSystemErrorCause(att, qObj) : null,
              wasIndependentCorrect: wasIndependent,
            }
          );
          if (updatedEntry) {
            nextWrongBook[qId] = updatedEntry;
          }
        }

        const nextHistory = [evaluated, ...prev.history.filter((h) => h.id !== evaluated.id)];
        const nextDb: AppDatabase = {
          ...prev,
          activeSessions: prev.activeSessions.filter((s) => s.id !== evaluated.id),
          history: nextHistory,
          historyScope: prev.historyScope
            ? { ...prev.historyScope, loadedCount: nextHistory.length }
            : undefined,
          wrongBook: nextWrongBook,
          logs: [
            createLogEntry(
              'SUCCESS',
              'OfflinePackEngine',
              'PIN_UNLOCK_GRADED',
              `ปลดล็อกตรวจข้อสอบออฟไลน์ ${evaluated.title}: ได้ ${evaluated.score}/${evaluated.totalQuestions} (${evaluated.accuracy}%)`
            ),
            ...prev.logs,
          ].slice(0, 300),
        };

        dbRef.current = nextDb;
        setDb(nextDb);
        setCompletedPreviewSession(evaluated);
        setRunningSessionId(null);

        if (authUser) {
          enqueueOfflineExamSync(authUser.id, evaluated);
        }
        if (!isBrowserOffline()) {
          void flushStudentStateToCloud(nextDb);
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'รหัสปลดล็อก (PIN) ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง',
        };
      }
    },
    [authUser, questionMap, mergeSessionQuestionsIntoMemory, flushStudentStateToCloud]
  );

  const handleIntegrityCancel = useCallback(
    (cancelledSession: ExamSession, reasonTh: string) => {
      setExamErrorBanner(
        `ชุดข้อสอบถูกยกเลิก: ${reasonTh} — ไม่ให้คะแนน ไม่ปลดล็อก เริ่มชุดใหม่ข้อไม่ซ้ำชุดเดิมให้แล้ว`
      );
      setDb((prev) => ({
        ...prev,
        activeSessions: prev.activeSessions.filter((s) => s.id !== cancelledSession.id),
      }));
      setRunningSessionId(null);
      void launchServerExam({
        mode: cancelledSession.mode,
        title: cancelledSession.title,
        subject: cancelledSession.subjectFilter,
        count: cancelledSession.totalQuestions,
        timeLimitSec: cancelledSession.timeLimitSec,
        perQuestionTargetSec: cancelledSession.perQuestionTargetSec,
        excludeQuestionIds: cancelledSession.questionIds,
      });
    },
    [launchServerExam]
  );

  // Daily Pretest size always follows the grade policy (P.4=12, P.5=18,
  // P.6=20) from the Turso account grade; caller counts are ignored so no
  // entry point can send a fixed 20 for a P.4/P.5 student. The server
  // enforces the same policy and returns the existing set on repeat start.
  const handleStartDailyPretest = (_requestedCount?: number) => {
    void _requestedCount;
    setPretestFeedback(null);
    const activeGrade =
      authUser?.role === 'STUDENT' && authUser.gradeLevel
        ? authUser.gradeLevel
        : normalizeGradeLevel(db.profile.grade);
    const policy = getDailyPretestPolicy(activeGrade);
    const count = policy.totalQuestions;
    return launchServerExam({
      mode: 'daily_pretest',
      title: `Daily Pretest ${policy.thaiLabel} (${count} ข้อ · ครบ 6 วิชา)`,
      subject: 'all',
      gradeLevel: activeGrade,
      count,
      timeLimitSec: activeGrade === 'P4' ? null : count * 75,
      perQuestionTargetSec: null,
    });
  };

  const handleUpdateDailyPretest = (next: DailyPretestState) => {
    setDb((prev) => ({ ...prev, dailyPretest: next }));
  };

  const handleUpdateStudyPlan = (next: StudyPlanState) => {
    setDb((prev) => ({
      ...prev,
      studyPlan: next,
      logs: [
        createLogEntry('INFO', 'StudyPlanner', 'UPDATE_PLAN', `อัปเดตแผนติว 90 วัน (วันสอบ ${next.examDate})`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleUpdateTargetSchools = (next: TargetSchool[]) => {
    setDb((prev) => ({
      ...prev,
      targetSchools: next,
      logs: [
        createLogEntry('INFO', 'SchoolTargets', 'UPDATE_TARGETS', `อัปเดตรายชื่อโรงเรียนเป้าหมาย (${next.length} แห่ง)`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleQueueGeneratedBatch = (batch: Question[]) => {
    if (!isAdminRole) return;
    void queueAdminQuestions(batch).catch(() => {});
    setDb((prev) => ({
      ...prev,
      expansion: {
        ...prev.expansion,
        pendingQuestions: [...batch, ...prev.expansion.pendingQuestions],
        totalGeneratedCount: prev.expansion.totalGeneratedCount + batch.length,
        lastGeneratedAt: new Date().toISOString(),
      },
      logs: [
        createLogEntry('INFO', 'ExpansionEngine', 'QUEUE_BATCH', `สร้างและส่งข้อสอบ SVG เข้าคิวตรวจ ${batch.length} ข้อ`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleImportQuestionsToReview = (questions: Question[], resourceRecord: LearningResourceItem) => {
    if (isAdminRole) {
      void queueAdminQuestions(questions).catch(() => {});
    }
    setDb((prev) => ({
      ...prev,
      learningResources: [resourceRecord, ...prev.learningResources],
      expansion: {
        ...prev.expansion,
        pendingQuestions: isAdminRole
          ? [...questions, ...prev.expansion.pendingQuestions]
          : prev.expansion.pendingQuestions,
        totalGeneratedCount: isAdminRole
          ? prev.expansion.totalGeneratedCount + questions.length
          : prev.expansion.totalGeneratedCount,
        lastGeneratedAt: new Date().toISOString(),
      },
      logs: [
        createLogEntry(
          'SUCCESS',
          'ResourceCenter',
          'IMPORT_QUESTIONS',
          `นำเข้าสื่อการเรียน ${resourceRecord.title} (${questions.length} ข้อ)`
        ),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleApprovePendingQuestion = (questionId: string) => {
    if (!isAdminRole) return;
    void approveAdminQuestion(questionId).catch(() => {});
    setDb((prev) => {
      const target = prev.expansion.pendingQuestions.find((q) => q.id === questionId);
      if (!target) return prev;
      const approved: Question = { ...target, active: true, reviewStatus: 'approved' };
      return {
        ...prev,
        questions: [...prev.questions, approved],
        expansion: {
          ...prev.expansion,
          pendingQuestions: prev.expansion.pendingQuestions.filter((q) => q.id !== questionId),
        },
        logs: [
          createLogEntry('SUCCESS', 'ExpansionEngine', 'APPROVE_QUESTION', `อนุมัติข้อสอบ ${approved.code} เข้าคลังหลักแล้ว`),
          ...prev.logs,
        ].slice(0, 300),
      };
    });
  };

  const handleRejectPendingQuestion = (questionId: string) => {
    if (!isAdminRole) return;
    void rejectAdminQuestion(questionId).catch(() => {});
    setDb((prev) => ({
      ...prev,
      expansion: {
        ...prev.expansion,
        pendingQuestions: prev.expansion.pendingQuestions.filter((q) => q.id !== questionId),
      },
    }));
  };

  const handleApproveAllPending = () => {
    if (!isAdminRole) return;
    const toApprove = db.expansion.pendingQuestions;
    for (const q of toApprove) {
      void approveAdminQuestion(q.id).catch(() => {});
    }
    setDb((prev) => {
      if (prev.expansion.pendingQuestions.length === 0) return prev;
      const existingIds = new Set(prev.questions.map((q) => q.id));
      const approvedList = prev.expansion.pendingQuestions
        .filter((q) => !existingIds.has(q.id))
        .map((q) => ({ ...q, active: true, reviewStatus: 'approved' as const }));
      return {
        ...prev,
        questions: [...prev.questions, ...approvedList],
        expansion: {
          ...prev.expansion,
          pendingQuestions: [],
        },
        logs: [
          createLogEntry('SUCCESS', 'ExpansionEngine', 'APPROVE_ALL', `อนุมัติข้อสอบจากคิวตรวจเข้าคลังหลัก ${approvedList.length} ข้อ`),
          ...prev.logs,
        ].slice(0, 300),
      };
    });
  };

  const handleIncrementalSheetsSync = async () => {
    if (!isAdminRole || !accessToken || !db.cloud.spreadsheetId) return;
    const res = await syncIncrementalQuestionsToSheets(accessToken, db.cloud.spreadsheetId, db);
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      cloud: { ...prev.cloud, lastSyncedAt: nowIso },
      expansion: {
        ...prev.expansion,
        syncedQuestionIds: res.syncedIds,
        lastIncrementalSyncAt: nowIso,
      },
      logs: [
        createLogEntry(
          'SUCCESS',
          'CloudSync',
          'INCREMENTAL_SYNC',
          `ซิงก์ข้อสอบเพิ่มเติมลง Google Sheets สำเร็จ (${res.appendedCount} ข้อใหม่)`
        ),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleUpdateAdminSecurity = (next: AdminSecurityState) => {
    if (!isAdminRole) return;
    setDb((prev) => ({
      ...prev,
      adminSecurity: next,
      logs: [
        createLogEntry('INFO', 'AdminSecurity', 'UPDATE_PIN', 'อัปเดตการตั้งค่าความปลอดภัย PIN ของ Admin Center'),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleResumeSession = (session: ExamSession) => {
    setExamErrorBanner(null);
    if (session.serverManaged) {
      const openRestored = (res: { session: ExamSession; questions: Question[] }) => {
        mergeSessionQuestionsIntoMemory(res.questions);
        const resumed = { ...res.session, isPaused: false, updatedAt: new Date().toISOString() };
        handleUpdateSession(resumed);
        handleSyncServerProgress(resumed);
        setCompletedPreviewSession(null);
        setRunningSessionId(resumed.id);
      };

      void getSecureExamSession(session.id)
        .then(openRestored)
        .catch(() =>
          // Fallback: if ephemeral SQLite restarted on Render, reconstruct from Firestore-saved session
          restoreSecureExamSession(session)
            .then(openRestored)
            .catch((err) => {
              setExamErrorBanner(
                err instanceof Error
                  ? err.message
                  : 'ไม่สามารถโหลดชุดข้อสอบค้างไว้จากเซิร์ฟเวอร์ได้'
              );
            })
        );
      return;
    }
    const resumed = { ...session, isPaused: false, updatedAt: new Date().toISOString() };
    handleUpdateSession(resumed);
    setCompletedPreviewSession(null);
    setRunningSessionId(resumed.id);
  };

  const handleSubmitInterruptedSession = useCallback(
    async (session: ExamSession) => {
      if (isSubmittingExam) return;
      setExamErrorBanner(null);
      if (session.serverManaged) {
        try {
          await getSecureExamSession(session.id);
        } catch {
          // Reconstruct on server first if SQLite restarted
          try {
            const restored = await restoreSecureExamSession(session);
            mergeSessionQuestionsIntoMemory(restored.questions);
          } catch (err) {
            setExamErrorBanner(
              err instanceof Error
                ? err.message
                : 'ไม่สามารถกู้คืนชุดข้อสอบค้างไว้เพื่อส่งตรวจได้'
            );
            return;
          }
        }
      }
      await handleCompleteSession(session);
    },
    [isSubmittingExam, mergeSessionQuestionsIntoMemory, handleCompleteSession]
  );

  const handleDeleteActiveSession = (sessionId: string) => {
    const target = db.activeSessions.find((s) => s.id === sessionId);
    if (target?.serverManaged) {
      void deleteSecureExamSession(sessionId).catch(() => {});
    }
    setDb((prev) => ({
      ...prev,
      activeSessions: prev.activeSessions.filter((s) => s.id !== sessionId),
    }));
  };

  const handleSaveQuestion = (question: Question, isNew: boolean) => {
    if (!isAdminRole) return;
    if (isNew) {
      void queueAdminQuestions([question])
        .then(() => approveAdminQuestion(question.id))
        .catch(() => {});
    }
    setDb((prev) => {
      const nextQuestions = isNew
        ? [...prev.questions, question]
        : prev.questions.map((q) => (q.id === question.id ? question : q));
      return {
        ...prev,
        questions: nextQuestions,
        logs: [
          createLogEntry(
            'INFO',
            'QuestionBank',
            isNew ? 'ADD_QUESTION' : 'EDIT_QUESTION',
            `${isNew ? 'เพิ่ม' : 'แก้ไข'}ข้อสอบ ${question.code}`
          ),
          ...prev.logs,
        ].slice(0, 300),
      };
    });
  };

  const handleToggleQuestionActive = (questionId: string) => {
    if (!isAdminRole) return;
    setDb((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId ? { ...q, active: !q.active } : q
      ),
    }));
  };

  const handleToggleMastered = (questionId: string) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: {
            ...entry,
            mastered: !entry.mastered,
            masteredAt: !entry.mastered ? new Date().toISOString() : null,
          },
        },
      };
    });
  };

  const handleUpdateWrongNote = (questionId: string, note: string) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: { ...entry, note },
        },
      };
    });
  };

  const handleSetWrongErrorCause = (questionId: string, cause: ErrorCauseKey | null) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: { ...entry, studentErrorCause: cause },
        },
      };
    });
  };

  const handleMarkSelfUnderstood = (questionId: string) => {
    setDb((prev) => {
      const entry = prev.wrongBook[questionId];
      if (!entry) return prev;
      const toggledAt = entry.selfUnderstoodAt ? null : new Date().toISOString();
      return {
        ...prev,
        wrongBook: {
          ...prev.wrongBook,
          [questionId]: {
            ...entry,
            selfUnderstoodAt: toggledAt,
          },
        },
      };
    });
  };

  const handleUpdateProfile = (profile: StudentProfile) => {
    setDb((prev) => ({
      ...prev,
      profile,
      logs: [
        createLogEntry('INFO', 'ParentDashboard', 'UPDATE_PROFILE', `อัปเดตข้อมูลนักเรียน ${profile.name}`),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleCreateLocalBackup = async () => {
    const snap = await buildBackupSnapshot(db, 'local');
    setDb((prev) => ({
      ...prev,
      backups: [snap, ...prev.backups].slice(0, 20),
      logs: [
        createLogEntry('SUCCESS', 'Backup', 'LOCAL_SNAPSHOT', `สร้าง Backup ${snap.id} (Checksum ${snap.checksum})`),
        ...prev.logs,
      ].slice(0, 300),
    }));
    return snap;
  };

  const handleAttachDriveBackupMeta = (
    backupId: string,
    driveFileId: string,
    driveFileUrl: string
  ) => {
    setDb((prev) => ({
      ...prev,
      backups: prev.backups.map((b) =>
        b.id === backupId
          ? { ...b, source: 'google_drive', driveFileId, driveFileUrl }
          : b
      ),
    }));
  };

  const handleRestoreBackup = async (snapshotId: string) => {
    if (!isAdminRole) return;
    const target = db.backups.find((b) => b.id === snapshotId);
    if (!target) return;
    const verifiedHash = await computeChecksum(target.payloadJson);
    if (verifiedHash !== target.checksum) {
      appendLog('ERROR', 'Recovery', 'CHECKSUM_MISMATCH', `Checksum ของ ${snapshotId} ไม่ตรงกัน ยกเลิกการกู้คืน`);
      return;
    }
    const safetySnap = await buildBackupSnapshot(db, 'local');
    const restored = JSON.parse(target.payloadJson);
    const keptSecrets = preserveSecretsOnRestore(db, restored);
    setDb((prev) => ({
      ...prev,
      profile: keptSecrets.profile,
      adminSecurity: keptSecrets.adminSecurity,
      questions: restored.questions ?? prev.questions,
      activeSessions: restored.activeSessions ?? [],
      history: restored.history ?? [],
      wrongBook: restored.wrongBook ?? {},
      dailyPretest: restored.dailyPretest ?? prev.dailyPretest,
      studyPlan: restored.studyPlan ?? prev.studyPlan,
      targetSchools: restored.targetSchools ?? prev.targetSchools,
      learningResources: restored.learningResources ?? prev.learningResources,
      expansion: restored.expansion ?? prev.expansion,
      backups: [safetySnap, ...prev.backups].slice(0, 20),
      logs: [
        createLogEntry(
          'SUCCESS',
          'Recovery',
          'ROLLBACK_COMPLETE',
          `กู้คืนข้อมูลจาก ${snapshotId} สำเร็จ (สร้างจุดสำรองก่อนกู้คืน ${safetySnap.id}) ${keptSecrets.noteTh}`
        ),
        ...prev.logs,
      ].slice(0, 300),
    }));
  };

  const handleRunWatchdog = () => {
    if (!isAdminRole) return;
    setDb((prev) => runWatchdogAndRepair(prev).nextDb);
  };

  const handleNavigate = (mod: ModuleKey) => {
    if (!authUser || !isModuleAllowedForRole(mod, authUser.role)) return;
    if (anyFoundationBlocked && MATH_FOUNDATION_LOCKED_MODULES.has(mod)) {
      setRunningSessionId(null);
      setCompletedPreviewSession(null);
      setActiveModule(nextBlockedFoundationModule);
      setMobileMenuOpen(false);
      return;
    }
    setRunningSessionId(null);
    setCompletedPreviewSession(null);
    setActiveModule(mod);
    setMobileMenuOpen(false);
  };

  // Floating warning when an update could not be applied: stay on the
  // current version, visible in the current viewport, closable.
  const updateFailedWarningToast = updateFailedWarning ? (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(0.75rem_+_env(safe-area-inset-bottom))] left-3 z-[96] flex max-w-[calc(100vw-1.5rem)] items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/95 px-3.5 py-2.5 text-xs font-semibold text-amber-950 shadow-lg backdrop-blur-md print:hidden"
    >
      <span>{updateFailedWarning}</span>
      <button
        type="button"
        onClick={() => setUpdateFailedWarning(null)}
        aria-label="ปิดแจ้งเตือนอัปเดต"
        className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100"
      >
        ✕
      </button>
    </div>
  ) : null;

  // Boot update gate: a new version is applied BEFORE sign-in / before
  // the restored session becomes usable. Short screen, session cookie
  // untouched, so after the reload nobody signs in again.
  if (bootUpdatePhase !== 'done') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white px-6 py-5 text-center shadow-xs">
          <div className="font-display text-sm font-bold text-slate-900">
            {APP_BRAND_NAME}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {bootUpdatePhase === 'updating'
              ? 'กำลังอัปเดตเป็นเวอร์ชันใหม่ก่อนเข้าใช้งาน เซสชันเดิมยังอยู่ ไม่ต้องเข้าสู่ระบบซ้ำ...'
              : 'กำลังตรวจเวอร์ชันล่าสุดก่อนเข้าใช้งาน...'}
          </p>
        </div>
        {updateFailedWarningToast}
      </div>
    );
  }

  // Loading state while verifying HttpOnly session cookie with server.
  // Bounded: restore has per-attempt deadlines, the 12s gate timeout
  // settles to login/cached user, and after 6s the user can leave
  // this screen manually instead of waiting on a stuck request.
  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white px-6 py-5 text-center shadow-xs">
          <div className="font-display text-sm font-bold text-slate-900">
            {APP_BRAND_NAME}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">กำลังตรวจสอบเซสชันความปลอดภัย...</p>
          {authGateSlow && (
            <div className="mt-4 space-y-3">
              <p className="text-xs leading-relaxed text-slate-500">
                ใช้เวลานานผิดปกติ อาจเป็นเน็ตสะดุดหรือเซิร์ฟเวอร์กำลังเริ่มใหม่
                ลองใหม่อีกครั้ง หรือไปหน้าเข้าสู่ระบบได้เลย
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
                >
                  ลองใหม่
                </button>
                <button
                  type="button"
                  onClick={() => {
                    authGateChoseLoginRef.current = true;
                    setAuthChecked(true);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-[#0F4C81] hover:bg-slate-50"
                >
                  ไปหน้าเข้าสู่ระบบ
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Unauthenticated Gate -> Persistent Firebase AuthView
  if (!authUser) {
    return (
      <>
        {firestoreOfflineMsg && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs text-amber-900">
            {firestoreOfflineMsg}
          </div>
        )}
        <AuthView
          initialPendingState={pendingAuthState}
          onAuthenticated={handleAuthenticated}
        />
        <AppUpdateOverlay
          request={pendingAppRefresh}
          isInActiveExam={false}
          isDeferredByUser={updateModalDeferred}
          onExecuteRefresh={handleExecuteAppRefresh}
          onDeferUpdate={handleDeferAppUpdate}
          onReopenModal={handleReopenUpdateModal}
        />
        <OfflineIndicator packedQuestionCount={offlinePackMeta?.totalQuestions ?? 0} />
        {updateFailedWarningToast}
      </>
    );
  }

  // Forced change after an admin temporary-password reset. The server
  // gate blocks every other API too; this screen is the only way in.
  if (authUser.mustChangePassword && !isOfflineUser(authUser)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <div className="w-full max-w-lg space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <div className="font-bold">ตั้งรหัสผ่านของตนเองก่อนใช้งานต่อ</div>
            <p className="mt-1 text-xs leading-relaxed">
              คุณเข้าสู่ระบบด้วยรหัสผ่านชั่วคราวที่แอดมินรีเซ็ตให้
              กรุณากรอกรหัสชั่วคราวในช่องรหัสผ่านเดิม แล้วตั้งรหัสใหม่ที่จำได้และไม่บอกผู้อื่น
              เมื่อบันทึกสำเร็จ ระบบจะให้เข้าสู่ระบบอีกครั้งด้วยรหัสใหม่
            </p>
          </div>
          {forcedPasswordChanged ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center space-y-3">
              <p className="text-sm font-bold text-emerald-900">ตั้งรหัสผ่านใหม่สำเร็จ</p>
              <p className="text-xs text-emerald-800">กรุณาเข้าสู่ระบบอีกครั้งด้วยรหัสผ่านใหม่ของตนเอง</p>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
              >
                ไปหน้าเข้าสู่ระบบ
              </button>
            </div>
          ) : (
            <SelfPasswordPanel
              title="ตั้งรหัสผ่านของตนเอง"
              onSuccess={() => setForcedPasswordChanged(true)}
            />
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="mx-auto block text-xs font-semibold text-slate-600 underline"
          >
            ออกจากระบบ
          </button>
        </div>
      </div>
    );
  }

  const allowedNavItems = NAV_ITEMS.filter((i) => isModuleAllowedForRole(i.key, authUser.role));
  const activeNavItem =
    allowedNavItems.find((n) => n.key === activeModule) ?? allowedNavItems[0] ?? NAV_ITEMS[0];
  const groups: Array<NavItem['group']> = ['หลัก', 'โหมดสอบและฝึกฝน', 'วิเคราะห์และจัดการ'];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[256px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex print:hidden">
        <div className="flex h-16 items-center border-b border-slate-200 px-5">
          <button
            type="button"
            onClick={() => handleNavigate(getDefaultModuleForRole(authUser.role))}
            className="flex flex-col items-start text-left"
          >
            <span className="font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
              SMART M.1 EXAM MASTER
            </span>
            <span className="font-mono text-[11px] font-semibold text-[#0F4C81] tabular-nums">
              {APP_VERSION_TAG}
            </span>
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {groups.map((group) => {
            const items = allowedNavItems.filter((i) => i.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="px-3 text-xs font-medium text-slate-400">{group}</div>
                <div className="mt-1.5 space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = !runningSession && activeModule === item.key;
                    const lockedByFoundation =
                      anyFoundationBlocked && MATH_FOUNDATION_LOCKED_MODULES.has(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleNavigate(item.key)}
                        className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-sky-50 font-semibold text-[#0F4C81]'
                            : lockedByFoundation
                              ? 'text-slate-400 hover:bg-slate-50'
                              : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="min-w-0 break-words leading-tight">
                            {item.key === 'question_bank'
                              ? `Question Bank (${formatBankCount(questionBankStats?.activeCount)})`
                              : item.key === 'math_fun_lab' && authUser.role === 'STUDENT'
                                ? `${item.label} (ผ่านพื้นฐาน ${mathFoundationGate.totalPassedUnits}/${mathFoundationGate.totalRequiredUnits} · วันนี้ฝึก ${mathFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)`
                                : item.key === 'english_fun_lab' && authUser.role === 'STUDENT'
                                  ? `${item.label} (ผ่านพื้นฐาน ${englishFoundationGate.totalPassedUnits}/${englishFoundationGate.totalRequiredUnits} · วันนี้ฝึก ${englishFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)`
                                  : item.key === 'science_fun_lab' && authUser.role === 'STUDENT'
                                    ? `${item.label} (ผ่านพื้นฐาน ${scienceFoundationGate.totalPassedUnits}/${scienceFoundationGate.totalRequiredUnits} · วันนี้ฝึก ${scienceFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)`
                                    : item.label}
                          </span>
                        </span>
                        {lockedByFoundation && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-4 text-xs text-slate-500 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="truncate font-semibold text-slate-900">{authUser.displayName}</div>
            <span className="font-mono text-[10px] font-bold text-[#0F4C81]">
              {authUser.role}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
            <span className="truncate">
              @{authUser.username}
              {authUser.role !== 'PARENT' ? ` · ${db.history.length} ชุด` : ''}
            </span>
            <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
              {APP_VERSION_TAG}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            ออกจากระบบ
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-[272px] max-w-[82vw] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <span className="flex flex-col">
                <span className="font-display text-sm font-bold text-slate-900">
                  SMART M.1 EXAM MASTER
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#0F4C81] tabular-nums">
                  {APP_VERSION_TAG}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                aria-label="ปิดเมนู"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
              {groups.map((group) => {
                const items = allowedNavItems.filter((i) => i.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <div className="px-3 text-xs font-medium text-slate-400">{group}</div>
                    <div className="mt-1 space-y-1">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active = !runningSession && activeModule === item.key;
                        const lockedByFoundation =
                          anyFoundationBlocked &&
                          MATH_FOUNDATION_LOCKED_MODULES.has(item.key);
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => handleNavigate(item.key)}
                            className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${
                              active
                                ? 'bg-sky-50 font-semibold text-[#0F4C81]'
                                : lockedByFoundation
                                  ? 'text-slate-400 hover:bg-slate-50'
                                  : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-3">
                              <Icon className="h-4 w-4 shrink-0" />
                              <span className="min-w-0 break-words leading-tight">
                                {item.key === 'math_fun_lab' && authUser.role === 'STUDENT'
                                  ? `${item.label} (ผ่านพื้นฐาน ${mathFoundationGate.totalPassedUnits}/${mathFoundationGate.totalRequiredUnits} · วันนี้ฝึก ${mathFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)`
                                  : item.key === 'english_fun_lab' && authUser.role === 'STUDENT'
                                    ? `${item.label} (ผ่านพื้นฐาน ${englishFoundationGate.totalPassedUnits}/${englishFoundationGate.totalRequiredUnits} · วันนี้ฝึก ${englishFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)`
                                    : item.key === 'science_fun_lab' && authUser.role === 'STUDENT'
                                      ? `${item.label} (ผ่านพื้นฐาน ${scienceFoundationGate.totalPassedUnits}/${scienceFoundationGate.totalRequiredUnits} · วันนี้ฝึก ${scienceFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)`
                                      : item.label}
                              </span>
                            </span>
                            {lockedByFoundation && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
            <div className="border-t border-slate-100 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-slate-900">{authUser.displayName}</span>
                <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0F4C81]">
                  {authUser.role}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-2.5 backdrop-blur-xs sm:gap-4 sm:px-6 print:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-label="เปิดเมนูนำทาง"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-baseline gap-2">
              <div
                className="truncate text-sm font-semibold text-slate-900"
                title={runningSession ? runningSession.title : activeNavItem.label}
              >
                {runningSession ? runningSession.title : activeNavItem.label}
              </div>
              {/* Version is intentionally hidden on narrow / zoomed screens
                  (still visible in the menu drawer and sidebar footer)
                  instead of pushing the header off either edge. */}
              <span className="hidden shrink-0 font-mono text-[11px] font-medium whitespace-nowrap text-slate-400 tabular-nums md:inline">
                {APP_VERSION_TAG}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!runningSession && (
              <>
                <PWAInstallButton compact className="hidden sm:inline-flex" />
                {isAdminRole && (
                  <button
                    type="button"
                    onClick={() => handleNavigate('offline_pack')}
                    title="Offline Pack & Go (เฉพาะแอดมินหลัก+รอง) — เข้ารหัสและสร้างชุดข้อสอบออฟไลน์"
                    className={`hidden md:inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeModule === 'offline_pack'
                        ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                        : offlinePackMeta
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <HardDriveDownload className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {offlinePackMeta
                        ? `Pack & Go (${offlinePackMeta.totalQuestions.toLocaleString()})`
                        : 'Pack & Go'}
                    </span>
                  </button>
                )}
              </>
            )}
            {!runningSession && authUser.role !== 'PARENT' && (
              <div className="static sm:relative">
                <button
                  type="button"
                  onClick={() => setReminderMenuOpen((v) => !v)}
                  aria-label="การแจ้งเตือนกำหนดการสอบ"
                  className="relative inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {reminderEvaluation.reminders.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[10px] font-bold text-white">
                      {reminderEvaluation.reminders.length}
                    </span>
                  )}
                </button>

                {reminderMenuOpen && (
                  <div className="absolute top-14 right-2 z-40 w-[min(330px,calc(100vw-1rem))] space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xl sm:top-12 sm:right-0">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <div className="text-xs font-bold text-slate-900">
                        การแจ้งเตือนตารางสอบ (Reminders)
                      </div>
                      <button
                        type="button"
                        onClick={() => setReminderMenuOpen(false)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="ปิดหน้าต่างแจ้งเตือน"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                        <div className="font-semibold text-slate-900">
                          Daily Pretest ({db.dailyPretest.reminderTime} น.)
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          {reminderEvaluation.dailyCompletedToday
                            ? `ทำครบแล้ววันนี้ · Streak ${db.dailyPretest.currentStreak} วัน`
                            : `ยังไม่ได้ทำวันนี้ · ชุดอุ่นเครื่อง ${db.dailyPretest.defaultCount || 6} ข้อ`}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setReminderMenuOpen(false);
                            handleNavigate('daily_pretest');
                          }}
                          className="mt-1.5 text-[11px] font-semibold text-[#0F4C81] hover:underline"
                        >
                          ไปหน้า Daily Pretest →
                        </button>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                        <div className="font-semibold text-slate-900">
                          นับถอยหลังวันสอบจริง (90-Day Planner)
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          เหลืออีก{' '}
                          <span className="font-mono font-bold text-[#0F4C81]">
                            {reminderEvaluation.daysRemaining} วัน
                          </span>{' '}
                          (กำหนดสอบ {db.studyPlan.examDate})
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setReminderMenuOpen(false);
                            handleNavigate('study_planner');
                          }}
                          className="mt-1.5 text-[11px] font-semibold text-[#0F4C81] hover:underline"
                        >
                          เปิดปฏิทิน 90-Day Planner →
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-2.5">
                      {browserNotifPerm === 'granted' ? (
                        <div className="text-[11px] font-medium text-emerald-700">
                          เปิด Push Notification บนอุปกรณ์นี้แล้ว
                        </div>
                      ) : browserNotifPerm === 'unsupported' ? (
                        <div className="text-[11px] text-slate-500">
                          เบราว์เซอร์นี้รองรับเฉพาะการแจ้งเตือนภายในแอป
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleRequestPushNotifications()}
                          className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                        >
                          <Bell className="h-3.5 w-3.5" />
                          เปิดรับ Push Notification บนอุปกรณ์นี้
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            {!runningSession && authUser.role !== 'PARENT' && (
              <button
                type="button"
                onClick={() => handleStartQuickExam('exam', 'all', 25)}
                aria-label="เริ่มสอบทันที"
                title="เริ่มสอบทันที"
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-[#0B3A63] sm:px-3.5"
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">เริ่มสอบทันที</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="ออกจากระบบ"
              className="inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {authUser.role === 'STUDENT' && (
          <StudentTopBar
            displayName={authUser.displayName || db.profile.name}
            gradeLabel={GRADE_LEVEL_LABELS[normalizeGradeLevel(authUser.gradeLevel)]}
            streakDays={db.dailyPretest.currentStreak}
            pretestPassedToday={reminderEvaluation.dailyCompletedToday}
            foundationTargetNoteTh={foundationDailyTarget(normalizeGradeLevel(authUser.gradeLevel)).noteTh}
            onPracticeFoundation={(moduleKey) => handleNavigate(moduleKey as ModuleKey)}
            funLabs={[
              { label: 'คณิตสนุก', moduleKey: 'math_fun_lab', passedUnits: mathFoundationGate.totalPassedUnits, todayUnits: mathFoundationGate.totalTodayUnits, todayTargetUnits: foundationDailyTarget(normalizeGradeLevel(authUser.gradeLevel)).perSubject, totalUnits: mathFoundationGate.totalRequiredUnits, bonusPassed: mathFoundationGate.bonusStagesPassedCount, bonusTotal: mathFoundationGate.bonusStagesTotal },
              { label: 'อังกฤษสนุก', moduleKey: 'english_fun_lab', passedUnits: englishFoundationGate.totalPassedUnits, todayUnits: englishFoundationGate.totalTodayUnits, todayTargetUnits: foundationDailyTarget(normalizeGradeLevel(authUser.gradeLevel)).perSubject, totalUnits: englishFoundationGate.totalRequiredUnits, bonusPassed: englishFoundationGate.bonusStagesPassedCount, bonusTotal: englishFoundationGate.bonusStagesTotal },
              { label: 'วิทย์สนุก', moduleKey: 'science_fun_lab', passedUnits: scienceFoundationGate.totalPassedUnits, todayUnits: scienceFoundationGate.totalTodayUnits, todayTargetUnits: foundationDailyTarget(normalizeGradeLevel(authUser.gradeLevel)).perSubject, totalUnits: scienceFoundationGate.totalRequiredUnits, bonusPassed: scienceFoundationGate.bonusStagesPassedCount, bonusTotal: scienceFoundationGate.bonusStagesTotal },
            ]}
          />
        )}

        {/* Active Viewport */}
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {authUser.role === 'STUDENT' && curfewState?.activeNow ? (
            <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 rounded-3xl border border-indigo-200 bg-indigo-50 px-6 py-12 text-center shadow-sm">
              <MoonStar className="h-12 w-12 text-indigo-600" />
              <h2 className="text-xl font-extrabold text-indigo-950">ถึงเวลาเคอร์ฟิวแล้ว</h2>
              <p className="text-sm leading-relaxed text-indigo-900">
                {curfewState.messageTh ||
                  `ระบบปิดตั้งแต่ ${curfewState.startTime} น. ถึง ${curfewState.endTime} น. (เวลาไทย)`}
              </p>
              <p className="text-xs text-indigo-700">
                ชุดที่ทำค้างไว้ถูกบันทึกและพักไว้ให้แล้ว ไม่เสียคะแนน
                กลับมาทำต่อได้เมื่อระบบเปิดเวลา {curfewState.endTime} น.
              </p>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"
              >
                <LogOut className="h-4 w-4" />
                ออกจากระบบ
              </button>
            </div>
          ) : runningSession ? (
            <ExamRunner
              session={runningSession}
              userRole={authUser.role}
              questionMap={questionMap}
              isSubmitting={isSubmittingExam}
              onUpdateSession={handleUpdateSession}
              onSaveAnswer={handleSaveServerAnswer}
              onSkipQuestion={handleSkipServerQuestion}
              onMarkUnknown={handleMarkServerUnknown}
              onSyncProgress={handleSyncServerProgress}
              onCompleteSession={handleCompleteSession}
              onIntegrityCancel={handleIntegrityCancel}
              onUnlockOfflinePin={handleUnlockOfflineSessionPin}
              onExitToHub={() => {
                setRunningSessionId(null);
                setCompletedPreviewSession(null);
                setActiveModule('exam_center');
              }}
              onNavigateToLearningLab={(mod) => {
                setRunningSessionId(null);
                setCompletedPreviewSession(null);
                setActiveModule(mod);
                setMobileMenuOpen(false);
              }}
            />
          ) : (
            <>
              {activeModule === 'dashboard' && isModuleAllowedForRole('dashboard', authUser.role) && (
                <div className="space-y-4">
                  {mathFoundationGate.isBlocked && (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
                      <div className="space-y-1 max-w-2xl">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                          <Lock className="h-4 w-4 text-amber-700" />
                          ด่านบังคับ: ผ่านคณิตสนุกปูพื้นฐานก่อนปลดล็อกลานเกมและข้อสอบ (ผ่านพื้นฐาน {mathFoundationGate.totalPassedUnits}/{mathFoundationGate.totalRequiredUnits} · วันนี้ฝึก {mathFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)
                        </div>
                        <p className="text-xs text-amber-900/90 leading-relaxed">
                          {mathFoundationGate.blockMessageTh}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveModule('math_fun_lab')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        <Calculator className="h-4 w-4" />
                        ไปเรียนคณิตสนุกเลย
                      </button>
                    </div>
                  )}
                  {englishFoundationGate.isBlocked && (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
                      <div className="space-y-1 max-w-2xl">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                          <Lock className="h-4 w-4 text-amber-700" />
                          ด่านบังคับ: ผ่านอังกฤษสนุกปูพื้นฐานก่อนปลดล็อกลานเกมและข้อสอบ (ผ่านพื้นฐาน {englishFoundationGate.totalPassedUnits}/{englishFoundationGate.totalRequiredUnits} · วันนี้ฝึก {englishFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)
                        </div>
                        <p className="text-xs text-amber-900/90 leading-relaxed">
                          {englishFoundationGate.blockMessageTh}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveModule('english_fun_lab')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        <Languages className="h-4 w-4" />
                        ไปเรียนอังกฤษสนุกเลย
                      </button>
                    </div>
                  )}
                  {scienceFoundationGate.isBlocked && (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
                      <div className="space-y-1 max-w-2xl">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                          <Lock className="h-4 w-4 text-amber-700" />
                          ด่านบังคับ: ผ่านวิทย์สนุกปูพื้นฐานก่อนปลดล็อกลานเกมและข้อสอบ (ผ่านพื้นฐาน {scienceFoundationGate.totalPassedUnits}/{scienceFoundationGate.totalRequiredUnits} · วันนี้ฝึก {scienceFoundationGate.totalTodayUnits}/1 ด่านแนะนำ)
                        </div>
                        <p className="text-xs text-amber-900/90 leading-relaxed">
                          {scienceFoundationGate.blockMessageTh}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveModule('science_fun_lab')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800 whitespace-nowrap"
                      >
                        <FlaskConical className="h-4 w-4" />
                        ไปเรียนวิทย์สนุกเลย
                      </button>
                    </div>
                  )}
                  {pendingHomeworkCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4">
                      <div className="space-y-1 max-w-2xl">
                        <div className="flex items-center gap-2 text-xs font-bold text-sky-950">
                          <ClipboardList className="h-4 w-4 text-[#0F4C81]" />
                          มีการบ้านรายวันรอส่งอยู่ {pendingHomeworkCount} ชิ้น
                        </div>
                        <p className="text-xs text-sky-900/90 leading-relaxed">
                          ทำส่งให้ผ่านเกณฑ์เพื่อรับเหรียญรางวัลโบนัส พร้อมฝึกการ์ดสูตร คิดเลขเร็ว 2 นาที และติวซ่อมข้อผิดได้ในหน้าเดียว
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveModule('daily_homework')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        <ClipboardList className="h-4 w-4" />
                        ไปทำการบ้านเลย
                      </button>
                    </div>
                  )}
                  <DashboardView
                    db={db}
                    userId={authUser.id}
                    isAdminRole={isAdminRole}
                    displayName={authUser.displayName || authUser.username}
                    onNavigate={handleNavigate}
                    foundationTodayBySubject={{ math: mathFoundationGate.totalTodayUnits, english: englishFoundationGate.totalTodayUnits, science: scienceFoundationGate.totalTodayUnits }}
                    onStartOfficialDailyPretest={() => handleStartDailyPretest()}
                    additionalLockMessageTh={
                      anyFoundationBlocked
                        ? `ยังเหลือด่านปูพื้นฐานบังคับ (${[
                            mathFoundationGate.isBlocked ? 'คณิต' : null,
                            englishFoundationGate.isBlocked ? 'อังกฤษ' : null,
                            scienceFoundationGate.isBlocked ? 'วิทย์' : null,
                          ]
                            .filter(Boolean)
                            .join(' / ')}) ที่ต้องผ่านครบก่อนเข้าลานเกมและข้อสอบ`
                        : null
                    }
                    onStartQuickExam={(mode, subject, count) => {
                      if (anyFoundationBlocked) {
                        setActiveModule(nextBlockedFoundationModule);
                        return;
                      }
                      handleStartQuickExam(mode, subject, count);
                    }}
                    onStartFilteredExam={(config) => {
                      if (anyFoundationBlocked) {
                        setActiveModule(nextBlockedFoundationModule);
                        return;
                      }
                      handleStartConfiguredExam(config);
                    }}
                    onStartTargetedDrill={(title, ids) => {
                      if (anyFoundationBlocked) {
                        setActiveModule(nextBlockedFoundationModule);
                        return;
                      }
                      handleStartTargetedByIds('weak_point', title, ids);
                    }}
                    onResumeSession={handleResumeSession}
                    onSubmitInterruptedSession={(sess) => void handleSubmitInterruptedSession(sess)}
                    onUpdateProfile={handleUpdateProfile}
                  />
                </div>
              )}

              {activeModule === 'math_fun_lab' && isModuleAllowedForRole('math_fun_lab', authUser.role) && (() => {
                const nextBlocked = getNextOtherBlockedFoundation('math_fun_lab');
                return (
                  <MathFunLabView
                    userId={authUser.id}
                    userRole={authUser.role}
                    studentName={authUser.displayName || db.profile.name}
                    studentGradeLevel={authUser.role === 'STUDENT' && authUser.gradeLevel ? authUser.gradeLevel : normalizeGradeLevel(db.profile.grade)}
                    progress={mathFoundationProgress}
                    mandatoryEnabled={liveGlobalControl?.mathFoundationMandatory ?? true}
                    mandatoryMessageTh={liveGlobalControl?.mathFoundationMessageTh ?? ''}
                    onProgressChange={(next) => setMathFoundationProgress(next)}
                    nextBlockedLabLabel={nextBlocked?.label}
                    onGoToNextBlockedLab={nextBlocked ? () => setActiveModule(nextBlocked.module) : undefined}
                    onGoToGameArena={() => handleNavigate('game_arena')}
                    onGoToExam={() => handleNavigate('exam_center')}
                  />
                );
              })()}

              {activeModule === 'english_fun_lab' && isModuleAllowedForRole('english_fun_lab', authUser.role) && (() => {
                const nextBlocked = getNextOtherBlockedFoundation('english_fun_lab');
                return (
                  <EnglishFunLabView
                    userId={authUser.id}
                    userRole={authUser.role}
                    studentName={authUser.displayName || db.profile.name}
                    studentGradeLevel={authUser.role === 'STUDENT' && authUser.gradeLevel ? authUser.gradeLevel : normalizeGradeLevel(db.profile.grade)}
                    progress={englishFoundationProgress}
                    mandatoryEnabled={liveGlobalControl?.englishFoundationMandatory ?? true}
                    mandatoryMessageTh={liveGlobalControl?.englishFoundationMessageTh ?? ''}
                    onProgressChange={(next) => setEnglishFoundationProgress(next)}
                    nextBlockedLabLabel={nextBlocked?.label}
                    onGoToNextBlockedLab={nextBlocked ? () => setActiveModule(nextBlocked.module) : undefined}
                    onGoToGameArena={() => handleNavigate('game_arena')}
                    onGoToExam={() => handleNavigate('exam_center')}
                  />
                );
              })()}

              {activeModule === 'daily_homework' && isModuleAllowedForRole('daily_homework', authUser.role) && (
                <LearningBoosterHubView
                  userId={authUser.id}
                  db={db}
                  studentGradeLevel={
                    authUser.role === 'STUDENT' && authUser.gradeLevel
                      ? authUser.gradeLevel
                      : normalizeGradeLevel(db.profile.grade)
                  }
                  progress={learningSuiteProgress}
                  assignments={studentAssignments}
                  loading={learningSuiteLoading}
                  onProgressChange={(next) => setLearningSuiteProgress(next)}
                  onRefreshSuite={refreshLearningSuite}
                />
              )}

              {activeModule === 'science_fun_lab' && isModuleAllowedForRole('science_fun_lab', authUser.role) && (() => {
                const nextBlocked = getNextOtherBlockedFoundation('science_fun_lab');
                return (
                  <ScienceFunLabView
                    userId={authUser.id}
                    userRole={authUser.role}
                    studentName={authUser.displayName || db.profile.name}
                    studentGradeLevel={authUser.role === 'STUDENT' && authUser.gradeLevel ? authUser.gradeLevel : normalizeGradeLevel(db.profile.grade)}
                    progress={scienceFoundationProgress}
                    mandatoryEnabled={liveGlobalControl?.scienceFoundationMandatory ?? true}
                    mandatoryMessageTh={liveGlobalControl?.scienceFoundationMessageTh ?? ''}
                    onProgressChange={(next) => setScienceFoundationProgress(next)}
                    nextBlockedLabLabel={nextBlocked?.label}
                    onGoToNextBlockedLab={nextBlocked ? () => setActiveModule(nextBlocked.module) : undefined}
                    onGoToGameArena={() => handleNavigate('game_arena')}
                    onGoToExam={() => handleNavigate('exam_center')}
                  />
                );
              })()}

              {activeModule === 'game_arena' && isModuleAllowedForRole('game_arena', authUser.role) && (
                <Suspense fallback={lazyViewFallback}>
                  <GameArenaView
                    userId={authUser.id}
                    userRole={authUser.role}
                    studentName={authUser.displayName || db.profile.name}
                    currentGrade={normalizeGradeLevel(db.profile.grade)}
                    liveUserControl={liveUserControl}
                    liveGlobalControl={liveGlobalControl}
                    forceCloseSignal={forceCloseSignal}
                    localExamQuestionsToday={(() => {
                      const todayKey = getBangkokDateKeyFromIso();
                      const seenIds = new Set<string>();
                      let count = 0;
                      for (const sess of [...db.history, ...db.activeSessions]) {
                        if (!sess || seenIds.has(sess.id)) continue;
                        seenIds.add(sess.id);
                        const title = String(sess.title || '').trim();
                        if (
                          title.startsWith('Boss Battle:') ||
                          title.startsWith('Speed Blitz') ||
                          title.startsWith('หอคอยนักปราชญ์') ||
                          title.startsWith('Tower Climb')
                        ) {
                          continue;
                        }
                        const refDate = sess.completedAt || sess.updatedAt || sess.startedAt;
                        if (refDate && getBangkokDateKeyFromIso(refDate) === todayKey) {
                          const attemptList = sess.attempts ? Object.values(sess.attempts) : [];
                          const answeredCount = attemptList.filter(
                            (a) =>
                              (typeof a.selectedIndex === 'number' && a.selectedIndex >= 0) ||
                              (typeof a.textAnswer === 'string' && a.textAnswer.trim().length > 0) ||
                              (a.structuredAnswer !== null &&
                                typeof a.structuredAnswer === 'object' &&
                                Object.keys(a.structuredAnswer).length > 0)
                          ).length;
                          count += answeredCount > 0 ? answeredCount : sess.status === 'completed' ? sess.totalQuestions || 0 : 0;
                        }
                      }
                      return count;
                    })()}
                    onExitToDashboard={() => setActiveModule('dashboard')}
                    onGoToExam={() => setActiveModule('exam_center')}
                    onStartDailyPretest={() => handleStartDailyPretest()}
                  />
                </Suspense>
              )}

              {activeModule === 'daily_pretest' && isModuleAllowedForRole('daily_pretest', authUser.role) && (
                <DailyPretestView
                  db={db}
                  onUpdateDailyPretest={handleUpdateDailyPretest}
                  onStartDailyPretest={handleStartDailyPretest}
                />
              )}

              {activeModule === 'study_planner' && isModuleAllowedForRole('study_planner', authUser.role) && (
                <StudyPlanner90View
                  db={db}
                  onUpdateStudyPlan={handleUpdateStudyPlan}
                  onStartDailyPretest={handleStartDailyPretest}
                  onStartTargetedIds={(mode, title, ids) =>
                    handleStartTargetedByIds(mode, title, ids)
                  }
                />
              )}

              {(activeModule === 'exam_center' ||
                activeModule === 'exam' ||
                activeModule === 'practice' ||
                activeModule === 'speed_training') &&
                isModuleAllowedForRole(activeModule, authUser.role) && (
                  <ExamCenterView
                    key={activeModule}
                    db={db}
                    defaultMode={
                      activeModule === 'practice'
                        ? 'practice'
                        : activeModule === 'speed_training'
                          ? 'speed'
                          : 'exam'
                    }
                    examLaunching={examLaunching}
                    onStartConfiguredExam={handleStartConfiguredExam}
                    onStartOfflinePractice={handleStartOfflinePractice}
                    onStartRemedialExam={(title, ids) =>
                      handleStartTargetedByIds('weak_point', title, ids)
                    }
                    onResumeSession={handleResumeSession}
                    onDeleteActiveSession={handleDeleteActiveSession}
                  />
                )}

              {activeModule === 'offline_pack' && isModuleAllowedForRole('offline_pack', authUser.role) && (
                <Suspense fallback={lazyViewFallback}>
                  <OfflinePackView
                    userRole={authUser.role}
                    studentName={authUser.displayName || db.profile.name}
                    onLaunchOfflineVaultExam={handleLaunchOfflineVaultExam}
                    onSyncPendingSessions={handleSyncOfflineOutbox}
                    onPackUpdated={(meta) => setOfflinePackMeta(meta)}
                  />
                </Suspense>
              )}

              {activeModule === 'question_bank' && isModuleAllowedForRole('question_bank', authUser.role) && (
                <QuestionBankView
                  db={db}
                  canManageQuestions={isAdminRole}
                  canSyncCloud={Boolean(
                    isAdminRole && accessToken && apiVerification?.ok && db.cloud.spreadsheetId
                  )}
                  onSaveQuestion={handleSaveQuestion}
                  onToggleActive={handleToggleQuestionActive}
                  onQueueGeneratedBatch={handleQueueGeneratedBatch}
                  onApprovePending={handleApprovePendingQuestion}
                  onRejectPending={handleRejectPendingQuestion}
                  onApproveAllPending={handleApproveAllPending}
                  onIncrementalSheetsSync={handleIncrementalSheetsSync}
                />
              )}

              {activeModule === 'weak_point' && isModuleAllowedForRole('weak_point', authUser.role) && (
                <WeakPointView
                  db={db}
                  onStartTargetedDrill={(title, ids) =>
                    handleStartTargetedByIds('weak_point', title, ids)
                  }
                />
              )}

              {activeModule === 'wrong_book' && isModuleAllowedForRole('wrong_book', authUser.role) && (
                <WrongBookView
                  db={db}
                  questionMap={questionMap}
                  onToggleMastered={handleToggleMastered}
                  onMarkSelfUnderstood={handleMarkSelfUnderstood}
                  onSetErrorCause={handleSetWrongErrorCause}
                  onUpdateNote={handleUpdateWrongNote}
                  onStartWrongRetest={(ids) =>
                    handleStartTargetedByIds('wrong_book', `สอบซ่อมสมุดข้อที่ผิด (${ids.length} ข้อ)`, ids)
                  }
                  onNavigateToLearningLab={(mod) => {
                    setRunningSessionId(null);
                    setCompletedPreviewSession(null);
                    setActiveModule(mod);
                    setMobileMenuOpen(false);
                  }}
                />
              )}

              {activeModule === 'history' && isModuleAllowedForRole('history', authUser.role) && (
                <ExamHistoryView
                  db={db}
                  questionMap={questionMap}
                  onResumeSession={handleResumeSession}
                  onSubmitInterruptedSession={(sess) => void handleSubmitInterruptedSession(sess)}
                  onDeleteActiveSession={handleDeleteActiveSession}
                  onStartRemedialDrill={(title, ids) =>
                    handleStartTargetedByIds('weak_point', title, ids)
                  }
                />
              )}

              {activeModule === 'smart_learning' && isModuleAllowedForRole('smart_learning', authUser.role) && (
                <SmartLearningView
                  db={db}
                  onStartSmartSession={(title, ids) =>
                    handleStartTargetedByIds('adaptive', title, ids)
                  }
                />
              )}

              {activeModule === 'school_targets' && (
                <SchoolTargetsView
                  db={db}
                  onUpdateTargetSchools={handleUpdateTargetSchools}
                />
              )}

              {activeModule === 'resources' && (
                <LearningResourcesView
                  db={db}
                  onImportQuestionsToReview={handleImportQuestionsToReview}
                />
              )}

              {activeModule === 'parent' && isModuleAllowedForRole('parent', authUser.role) && (
                <Suspense fallback={lazyViewFallback}>
                  <ParentDashboardView
                    db={db}
                    authUser={authUser}
                    onUpdateProfile={handleUpdateProfile}
                  />
                </Suspense>
              )}

              {activeModule === 'admin' && isModuleAllowedForRole('admin', authUser.role) && (
                <Suspense fallback={lazyViewFallback}>
                  <AdminCenterView
                    db={db}
                    authUser={authUser}
                    googleUser={googleUser}
                    accessToken={accessToken}
                    scopeInspection={scopeInspection}
                    apiVerification={apiVerification}
                    isSigningIn={isSigningIn}
                    onGoogleSignIn={handleGoogleSignIn}
                    onGoogleReauthorize={handleGoogleReauthorize}
                    onTokenInvalidated={handleTokenInvalidated}
                    onGoogleSignOut={handleGoogleSignOut}
                    onUpdateCloudState={(nextCloud, logMsg) =>
                      setDb((prev) => ({
                        ...prev,
                        cloud: nextCloud,
                        logs: [
                          createLogEntry('SUCCESS', 'CloudProvision', 'SYNC_COMPLETE', logMsg),
                          ...prev.logs,
                        ].slice(0, 300),
                      }))
                    }
                    onCreateLocalBackup={handleCreateLocalBackup}
                    onAttachDriveBackupMeta={handleAttachDriveBackupMeta}
                    onRestoreBackup={handleRestoreBackup}
                    onRunWatchdog={handleRunWatchdog}
                    onUpdateAdminSecurity={handleUpdateAdminSecurity}
                    onQuestionsImported={() => void handleRefreshQuestionMetadata()}
                    globalLiveControl={liveGlobalControl}
                    onAddLog={appendLog}
                  />
                </Suspense>
              )}

              {activeModule === 'account' && (
                <AccountSecurityView
                  user={authUser}
                  legacyLocalRecordSummary={legacyData?.summary ?? null}
                  legacyPayload={legacyData?.payload ?? null}
                  onUserUpdated={(next) => setAuthUser(next)}
                  onLoggedOut={() => void handleLogout()}
                  onLegacyClaimed={() => {
                    setLegacyData(null);
                    if (authUser) {
                      void hydrateUserWorkspace(authUser);
                    }
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      <UnseenShortfallDialog
        open={Boolean(pendingShortfall)}
        proposal={pendingShortfall?.proposal ?? null}
        examTitle={pendingShortfall?.params.title ?? ''}
        isLoading={resolvingShortfall}
        onChooseUnseenOnly={() => void handleResolveShortfall('use_unseen_only')}
        onChooseIncludeRepeats={() => void handleResolveShortfall('include_review_repeats')}
        onCancel={() => setPendingShortfall(null)}
      />

      <VisibleToastStack>
        {authUser.role === 'STUDENT' &&
          curfewState?.enabled &&
          !curfewState.exempt &&
          !curfewState.unlockedTonight &&
          !curfewState.activeNow &&
          curfewState.minutesUntilStart !== null &&
          curfewState.minutesUntilStart !== undefined &&
          curfewState.minutesUntilStart <= 15 &&
          dismissedCurfewStage !== (curfewState.minutesUntilStart <= 5 ? 'final' : 'warning') && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs shadow-xl backdrop-blur-md sm:text-sm ${
                curfewState.minutesUntilStart <= 5
                  ? 'border-red-300 bg-red-50/95 text-red-950'
                  : 'border-amber-300 bg-amber-50/95 text-amber-950'
              }`}
              role="alert"
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span>
                <strong>
                  อีก {curfewState.minutesUntilStart} นาทีจะถึงเวลาเคอร์ฟิว ({curfewState.startTime} น.)
                </strong>{' '}
                ระบบจะปิดถึง {curfewState.endTime} น. ชุดที่ทำค้างไว้จะถูกบันทึกและพักไว้ให้
                กลับมาทำต่อได้เมื่อระบบเปิดครับ
              </span>
              <button
                type="button"
                aria-label="ปิดแจ้งเตือนเคอร์ฟิว"
                title="ปิด"
                onClick={() =>
                  setDismissedCurfewStage(
                    curfewState.minutesUntilStart !== null &&
                      curfewState.minutesUntilStart !== undefined &&
                      curfewState.minutesUntilStart <= 5
                      ? 'final'
                      : 'warning'
                  )
                }
                className="ml-auto inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg font-bold hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {!runningSession &&
            authUser.role !== 'PARENT' &&
            visibleInAppReminders.length > 0 && (
              <div className="space-y-2">
                {visibleInAppReminders.map((rem) => (
                  <div
                    key={rem.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs shadow-xl backdrop-blur-md ${
                      rem.severity === 'urgent'
                        ? 'border-amber-300 bg-amber-50/95 text-amber-950'
                        : 'border-sky-200 bg-sky-50/95 text-sky-950'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Bell
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          rem.severity === 'urgent' ? 'text-amber-600' : 'text-[#0F4C81]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="font-bold">{rem.title}</div>
                        <div className="mt-0.5 opacity-90">{rem.body}</div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (rem.kind === 'daily_pretest') {
                            if (anyFoundationBlocked) {
                              handleNavigate(nextBlockedFoundationModule);
                            } else {
                              handleStartDailyPretest();
                            }
                          } else {
                            handleNavigate(rem.targetModule);
                          }
                        }}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        {rem.ctaLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          dismissReminderToday(rem.id);
                          setDismissedRemindersVersion((v) => v + 1);
                        }}
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg opacity-80 hover:bg-black/5 hover:opacity-100"
                        aria-label="ซ่อนแจ้งเตือนนี้วันนี้"
                        title="ซ่อนสำหรับวันนี้"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

          {cloudSyncError && !mergedRateNotice(cloudSyncError, examErrorBanner) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/95 px-3.5 py-3 text-xs text-amber-950 shadow-xl backdrop-blur-md" role="alert">
              <span>{cloudSyncError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={retryingCloudSync}
                  onClick={() => {
                    setRetryingCloudSync(true);
                    void flushStudentStateToCloud(undefined, true).finally(() => setRetryingCloudSync(false));
                  }}
                  className="rounded-md bg-amber-700 px-2.5 py-1 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {retryingCloudSync ? 'กำลังซิงก์...' : 'ซิงก์ขึ้นคลาวด์อีกครั้ง'}
                </button>
                <button
                  type="button"
                  onClick={() => setCloudSyncError(null)}
                  className="font-semibold underline"
                >
                  ปิด
                </button>
              </div>
            </div>
          )}

          {pretestFeedback && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs shadow-xl backdrop-blur-md sm:text-sm ${
                pretestFeedback.passed
                  ? 'border-emerald-300 bg-emerald-50/95 text-emerald-950'
                  : 'border-amber-300 bg-amber-50/95 text-amber-950'
              }`}
            >
              <div className="min-w-0 flex-1">
                {pretestFeedback.passed ? (
                  <span>
                    <strong>ผ่าน Daily Pretest วันนี้แล้ว!</strong> ได้ {pretestFeedback.score}/
                    {pretestFeedback.totalQuestions} ข้อ
                    {pretestFeedback.rewardCoins > 0 || pretestFeedback.rewardXp > 0
                      ? ` (+${pretestFeedback.rewardCoins} เหรียญ / +${pretestFeedback.rewardXp} XP)`
                      : ''}
                    {anyFoundationBlocked
                      ? ' — หมายเหตุ: ยังเหลือด่านปูพื้นฐานบังคับ (คณิต/อังกฤษ/วิทย์) ที่ต้องผ่านครบก่อนเข้าลานเกมและข้อสอบ'
                      : ' — ปลดล็อกข้อสอบและลานเกมสำหรับวันนี้เรียบร้อยแล้ว'}
                  </span>
                ) : (
                  <span>
                    <strong>ยังไม่ผ่านเกณฑ์ปลดล็อก Daily Pretest วันนี้</strong> (ได้{' '}
                    {pretestFeedback.score}/{pretestFeedback.totalQuestions} ข้อ · ต้องได้อย่างน้อย{' '}
                    {pretestFeedback.passScoreRequired}/{pretestFeedback.totalQuestions} ข้อ
                    {pretestFeedback.totalQuestions < pretestFeedback.passScoreRequired
                      ? ' — ชุดที่ทำมีจำนวนข้อน้อยกว่าเกณฑ์ผ่าน กรุณาทำชุดมาตรฐานตามชั้น'
                      : ''}
                    )
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!pretestFeedback.passed && (
                  <button
                    type="button"
                    onClick={() => handleStartDailyPretest()}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800 whitespace-nowrap"
                  >
                    ทำชุดมาตรฐานตามชั้นทันที
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPretestFeedback(null)}
                  className="font-semibold underline text-xs"
                >
                  ปิด
                </button>
              </div>
            </div>
          )}

          {isAdminRole && liveGlobalControl?.systemLocked && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-red-400 bg-red-50/95 px-3.5 py-3 text-xs text-red-950 shadow-xl backdrop-blur-md" role="alert">
              <div className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <span className="font-bold text-red-800">
                    ขณะนี้ระบบกำลังถูกปิดล็อกทั้งแอป (LOCKED)
                  </span>{' '}
                  — นักเรียนและผู้ปกครองทุกคนถูกบล็อกการใช้งานชั่วคราว
                  {liveGlobalControl.systemLockReason ? ` · "${liveGlobalControl.systemLockReason}"` : ''}
                </div>
              </div>
              {activeModule !== 'admin' && (
                <button
                  type="button"
                  onClick={() => setActiveModule('admin')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 whitespace-nowrap"
                >
                  ไปที่ Admin Center เพื่อเปิดระบบ
                </button>
              )}
            </div>
          )}

          {examErrorBanner && !mergedRateNotice(cloudSyncError, examErrorBanner) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50/95 px-3.5 py-3 text-xs text-red-900 shadow-xl backdrop-blur-md" role="alert">
              <span>{examErrorBanner}</span>
              <span className="flex shrink-0 items-center gap-3">
                {examLaunchRetry && (
                  <button
                    type="button"
                    onClick={() => {
                      const retry = examLaunchRetry;
                      setExamLaunchRetry(null);
                      retry();
                    }}
                    className="font-bold underline"
                  >
                    ลองใหม่
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setExamErrorBanner(null);
                    setExamLaunchRetry(null);
                  }}
                  className="font-semibold underline"
                >
                  ปิด
                </button>
              </span>
            </div>
          )}

          {mergedRateNotice(cloudSyncError, examErrorBanner) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/95 px-3.5 py-3 text-xs text-amber-950 shadow-xl backdrop-blur-md" role="alert">
              <span>{mergedRateNotice(cloudSyncError, examErrorBanner)}</span>
              <button
                type="button"
                onClick={() => {
                  setCloudSyncError(null);
                  setExamErrorBanner(null);
                  setExamLaunchRetry(null);
                }}
                className="font-semibold underline"
              >
                ปิด
              </button>
            </div>
          )}
      </VisibleToastStack>

      <LiveControlOverlay
        isInActiveExam={Boolean(runningSessionId)}
        isExemptAdmin={Boolean(isAdminRole)}
        userControl={liveUserControl}
        globalControl={liveGlobalControl}
        activeAlert={activeLiveAlert}
        forceCloseNotice={forceCloseNotice}
        onAcknowledgeAlert={handleAcknowledgeLiveAlert}
        onDismissForceCloseNotice={() => setForceCloseNotice(null)}
        onLogout={() => void handleLogout()}
      />

      <AppUpdateOverlay
        request={pendingAppRefresh}
        isInActiveExam={Boolean(runningSessionId)}
        isDeferredByUser={updateModalDeferred}
        onExecuteRefresh={handleExecuteAppRefresh}
        onDeferUpdate={handleDeferAppUpdate}
        onReopenModal={handleReopenUpdateModal}
      />

      <OfflineIndicator
        packedQuestionCount={offlinePackMeta?.totalQuestions ?? 0}
        onOpenOfflineHub={isAdminRole ? () => handleNavigate('offline_pack') : undefined}
      />

      {updateFailedWarningToast}

      {!isAdminRole && <StudentComfortTools username={authUser.username} />}
      <ProblemReportButton
        isInActiveExam={Boolean(runningSessionId)}
        pageLabel={runningSession ? `กำลังทำชุด: ${runningSession.title}` : activeModule}
        sessionId={runningSession?.id}
        questionId={runningSession?.questionIds?.[runningSession.currentIndex]}
      />
    </div>
  );
}
