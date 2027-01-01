import { getSessionToken } from './sessionToken';
import { getStoredPretestPassToken } from './pretestPassToken';
import type { GradeLevel, Question, SubjectKey } from '../types/exam';
import type { EnabledGameModesMap, GradeGamePolicyMap } from './gameModeToggles';
import type { AntiGuessingPolicy } from './antiGuessingGuard';

export interface GovernanceSettingsDto {
  m1ExamDateP6: string;
  m1SpecialExamDateP6?: string;
  onetExamDateP6: string;
  pretestEnabled: boolean;
  pretestStartHour: number;
  pretestPassScore: number;
  curfewEnabled: boolean;
  curfewStartHour: number;
  enabledGameModes?: EnabledGameModesMap;
  gradeGamePolicies?: GradeGamePolicyMap;
  gameArenaSystemCeilingMigrationVersion?: number;
  antiGuessingPolicy?: AntiGuessingPolicy;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface GovernanceAnnouncementDto {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical' | string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccessGateDto {
  allowed: boolean;
  blockReason:
    | 'SYSTEM_LOCKED'
    | 'DAILY_PRETEST_REQUIRED'
    | 'WEEKDAY_CURFEW_ACTIVE'
    | 'GRADE_GAME_ARENA_LOCKED'
    | null;
  messageTh: string | null;
  bangkokDate: string;
  bangkokHour: number;
  bangkokMinute: number;
  isWeekday: boolean;
  isExemptRole: boolean;
  grade: {
    effectiveGrade: 'P4' | 'P5' | 'P6';
    storedGrade: 'P4' | 'P5' | 'P6';
    storedAcademicYear: number;
    currentAcademicYear: number;
    wasAutoPromoted: boolean;
    thaiLabel: 'ป.4' | 'ป.5' | 'ป.6';
    locked: boolean;
  };
  countdown: {
    targetExamDate: string;
    daysRemaining: number;
    weeksRemaining: number;
    phaseLabelTh: string;
    dailyPlanSummaryTh: string;
    recommendedDailyQuestions: number;
  };
  /** สนาม O-NET ป.6 — optional เพื่อรองรับเซิร์ฟเวอร์รุ่นก่อนหน้าระหว่างทยอย deploy */
  onetCountdown?: {
    targetExamDate: string;
    daysRemaining: number;
    weeksRemaining: number;
    examStatus: 'UPCOMING' | 'EXAM_DAY' | 'PASSED';
    phaseLabelTh: string;
    dailyPlanSummaryTh: string;
    subjectsTh: string[];
  };
  /** แผนรายวันสองสนาม เพดานข้อรวมเท่าเดิม แค่แบ่ง O-NET / สอบเข้า ม.1 */
  dualTrackPlan?: {
    focus: string;
    focusLabelTh: string;
    onetTargetExamDate: string;
    m1TargetExamDate: string;
    onetDaysRemaining: number;
    m1DaysRemaining: number;
    totalDailyQuestions: number;
    onetDailyQuestions: number;
    m1DailyQuestions: number;
    dailyPretestQuestions: number;
    dailyPretestPassScore: number;
    totalWeeklyMocks: number;
    onetWeeklyMocks: number;
    m1WeeklyMocks: number;
    summaryTh: string;
  };
  /** เส้นเวลาสนามสอบหลักจากเซิร์ฟเวอร์ (สนาม pretest รวมฝั่ง client จาก Turso settings) */
  examTimeline?: {
    todayYmd: string;
    venues: Array<{
      venueKey: string;
      labelTh: string;
      examDate: string;
      daysRemaining: number;
      examStatus: 'UPCOMING' | 'EXAM_DAY' | 'PASSED';
    }>;
    milestones: Array<{
      id: string;
      venueKey: string;
      venueLabelTh: string;
      kind: string;
      labelTh: string;
      date: string;
      endDate?: string;
      daysRemaining: number;
      status: 'PASSED' | 'TODAY' | 'UPCOMING';
      isExamDay: boolean;
    }>;
    nextMilestone: { labelTh: string; date: string; daysRemaining: number } | null;
    nextExamVenue: { labelTh: string; examDate: string; daysRemaining: number } | null;
  };
  pretest: {
    enabled: boolean;
    requiredNow: boolean;
    passedToday: boolean;
    passScore: number;
    totalQuestions: number;
    startHour: number;
    defaultStartHour?: number;
    scheduleOverride?: {
      date: string;
      preset: string;
      presetLabelTh: string;
      note: string;
    } | null;
    attemptsToday: number;
    bestScoreToday: number | null;
    gradeLevel?: 'P4' | 'P5' | 'P6';
    rewardCoins?: number;
    rewardXp?: number;
  };
  curfew: {
    enabled: boolean;
    activeNow: boolean;
    unlockedTonight: boolean;
    startHour: number;
    unlockInfo: { unlockedByRole: string; reason: string; createdAt: string } | null;
    /** Per-student whole-system curfew (optional for older servers). */
    perStudentEnabled?: boolean;
    startTime?: string;
    endTime?: string;
    exempt?: boolean;
    inWindowNow?: boolean;
    closesAtIso?: string | null;
    opensAtIso?: string | null;
    minutesUntilStart?: number | null;
    messageTh?: string | null;
  };
  settings: GovernanceSettingsDto;
}

export interface ServerWalletDto {
  userId: string;
  coins: number;
  xp: number;
  level: number;
  updatedAt?: string;
  dailyDateKey: string;
  dailyCoinsEarned: number;
  dailyCoinsRemaining: number;
  dailyCoinsCap?: number;
  dailyXpEarned: number;
  dailyXpRemaining: number;
  dailyXpCap?: number;
  dailyChestsOpened?: number;
  dailyChestsCap?: number;
  dailyCaps?: {
    maxCoins: number;
    maxXp: number;
    maxChests: number;
  };
  inventory: {
    skins: string[];
    frames: string[];
    accessories: string[];
    powerUps: Record<string, number>;
  };
  equipped: {
    skin: string | null;
    frame: string | null;
    accessory: string | null;
  };
}

export interface GovernanceStatusResponse {
  gate: AccessGateDto;
  announcements: GovernanceAnnouncementDto[];
  wallet: ServerWalletDto;
  parentHasPin: boolean;
}

export type MultiplayerMode = 'pvp_1v1' | 'cross_grade_duel' | 'classroom_tournament' | 'team_2v2' | 'ai_boss_coop';
export type AiBossTier = 'trainee' | 'fighter' | 'mage' | 'legend';

export interface MultiplayerPlayerDto {
  userId: string;
  displayName: string;
  gradeLevel?: 'P4' | 'P5' | 'P6';
  ready?: boolean;
  hearts?: number;
  maxHearts?: number;
  basePoints?: number;
  durationMs?: number;
  integrityWarnings?: number;
  integrityCancelled?: boolean;
  rewardCoinsGranted?: number;
  rewardXpGranted?: number;
  rewardFactor?: number;
  rewardCappedReason?: string | null;
  rewardCapNoticeTh?: string | null;
  team: 'red' | 'blue' | 'solo';
  score: number;
  correctCount: number;
  answeredCount: number;
  speedAlerts: number;
  isBot?: boolean;
  joinedAt: string;
  answeredCurrentQuestion: boolean;
  lastAnswerCorrect?: boolean | null;
  lastPointsDelta?: number;
}

export interface MultiplayerRoomDto {
  code: string;
  mode: MultiplayerMode;
  hostUserId: string;
  subject: SubjectKey | 'all';
  gradeLevel: 'P4' | 'P5' | 'P6';
  aiTier: AiBossTier | null;
  aiTierInfo: {
    labelTh: string;
    maxHp: number;
    accuracyPct: number;
    rewardCoins: number;
    rewardXp: number;
  } | null;
  bossHp: number;
  bossMaxHp: number;
  maxPlayers: number;
  status: 'lobby' | 'playing' | 'finished';
  currentIndex: number;
  totalQuestions: number;
  timeRemainingMs: number;
  questionDurationMs: number;
  viewerGradeLevel?: 'P4' | 'P5' | 'P6' | null;
  isCrossGradeDuel?: boolean;
  winnerUserId?: string | null;
  isDraw?: boolean;
  finishReason?: string | null;
  handicapSummaryTh?: string[];
  currentQuestion: Question | null;
  players: MultiplayerPlayerDto[];
  podiumTop3: MultiplayerPlayerDto[];
  teamScores: { red: number; blue: number };
  viewerAnsweredCurrent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  displayName: string;
  wins: number;
  matchesPlayed: number;
  totalScore: number;
  bestScore: number;
  updatedAt: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  const passToken = getStoredPretestPassToken();
  if (passToken) {
    headers['X-Pretest-Pass-Token'] = passToken;
  }
  try {
    const token = getSessionToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Fallback to session cookie
  }
  return headers;
}

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const rawErr =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error ?? '')
        : '';
    const errMsg = rawErr.trim() || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

/* ==================== GOVERNANCE ==================== */

export function fetchGovernanceStatus(
  action: 'exam' | 'game' | 'multiplayer' | 'daily_pretest' | 'status' = 'status'
): Promise<GovernanceStatusResponse> {
  return apiJson<GovernanceStatusResponse>(`/api/governance/status?action=${encodeURIComponent(action)}`);
}

export function lockStudentGradeApi(gradeLevel: 'P4' | 'P5' | 'P6', userId?: string) {
  return apiJson<{ ok: boolean; grade: unknown }>('/api/governance/grade/lock', {
    method: 'POST',
    body: JSON.stringify({ gradeLevel, ...(userId ? { userId } : {}) }),
  });
}

export function setParentCurfewPinApi(pin: string) {
  return apiJson<{ ok: boolean; message: string }>('/api/governance/parent-pin/set', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}

export function unlockCurfewApi(params: {
  studentUserId: string;
  pin?: string;
  reason?: string;
  parentLinkVerified?: boolean;
}) {
  return apiJson<{ ok: boolean; unlockedUntilDateKey?: string; message?: string }>(
    '/api/governance/curfew/unlock',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export interface StudentCurfewSettingDto {
  uid: string;
  enabled: boolean;
  startTime: string;
  endTime: string;
  exempt: boolean;
  isDefault: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface StudentCurfewStatusDto {
  enabled: boolean;
  perStudentEnabled: boolean;
  startTime: string;
  endTime: string;
  exempt: boolean;
  unlockedTonight: boolean;
  inWindowNow: boolean;
  activeNow: boolean;
  closesAtIso: string | null;
  opensAtIso: string | null;
  minutesUntilStart: number | null;
  messageTh: string | null;
}

export function adminGetCurfewStudentsApi(ids: string[]) {
  return apiJson<{
    masterEnabled: boolean;
    defaultStartTime: string;
    students: Array<{
      uid: string;
      setting: StudentCurfewSettingDto;
      status: StudentCurfewStatusDto;
    }>;
  }>(`/api/governance/admin/curfew-students?ids=${encodeURIComponent(ids.join(','))}`);
}

export function adminUpdateCurfewStudentApi(
  uid: string,
  patch: { enabled?: boolean; startTime?: string; endTime?: string; exempt?: boolean }
) {
  return apiJson<{
    ok: boolean;
    setting: StudentCurfewSettingDto;
    status: StudentCurfewStatusDto;
  }>(`/api/governance/admin/curfew-students/${encodeURIComponent(uid)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export interface DailyPretestScheduleRowDto {
  date: string;
  startHour: number;
  preset: 'all_day' | 'school_day' | 'holiday' | 'custom';
  presetLabelTh: string;
  note: string;
  updatedBy: string | null;
  updatedAt: string;
}

export function adminGetDailyScheduleApi() {
  return apiJson<{
    defaultStartHour: number;
    presets: Array<{ key: string; labelTh: string; startHour: number }>;
    schedule: DailyPretestScheduleRowDto[];
  }>('/api/governance/admin/daily-schedule');
}

export function adminUpsertDailyScheduleApi(
  date: string,
  patch: { preset: string; startHour?: number; note?: string }
) {
  return apiJson<{ ok: boolean; row: DailyPretestScheduleRowDto }>(
    `/api/governance/admin/daily-schedule/${encodeURIComponent(date)}`,
    { method: 'PUT', body: JSON.stringify(patch) }
  );
}

export function adminDeleteDailyScheduleApi(date: string) {
  return apiJson<{ ok: boolean; deleted: boolean }>(
    `/api/governance/admin/daily-schedule/${encodeURIComponent(date)}`,
    { method: 'DELETE' }
  );
}

export function fetchGovernanceSettingsApi() {
  return apiJson<{ settings: GovernanceSettingsDto }>('/api/governance/settings');
}

export function updateGovernanceSettingsApi(patch: Partial<GovernanceSettingsDto>) {
  return apiJson<{ ok: boolean; settings: GovernanceSettingsDto }>('/api/governance/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function fetchAllAnnouncementsApi() {
  return apiJson<{ announcements: GovernanceAnnouncementDto[] }>('/api/governance/announcements?all=1');
}

export function saveAnnouncementApi(params: {
  id?: string;
  title: string;
  body: string;
  severity?: 'info' | 'warning' | 'critical';
  active?: boolean;
}) {
  return apiJson<{ ok: boolean; id: string }>('/api/governance/announcements', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function deleteAnnouncementApi(id: string) {
  return apiJson<{ ok: boolean }>(`/api/governance/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function adminResetStudentPretestApi(studentUserId: string) {
  return apiJson<{ ok: boolean; removed: number }>('/api/governance/admin/reset-pretest', {
    method: 'POST',
    body: JSON.stringify({ studentUserId }),
  });
}

export function adminGetSpeedAlertsApi() {
  return apiJson<{
    alerts: Array<{
      id: string;
      userId: string;
      sessionId: string;
      mode: string;
      questionId: string;
      elapsedMs: number;
      createdAt: string;
    }>;
  }>('/api/governance/admin/speed-alerts');
}

export function adminGetCurfewUnlocksApi() {
  return apiJson<{
    unlocks: Array<{
      id: string;
      studentUserId: string;
      unlockedByUserId: string;
      unlockedByRole: string;
      bangkokDateKey: string;
      reason: string;
      createdAt: string;
    }>;
  }>('/api/governance/admin/curfew-unlocks');
}

export async function downloadAdminCsvExport(type: 'activity' | 'coins' | 'speed_alerts'): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/governance/admin/export-csv?type=${encodeURIComponent(type)}`, {
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    throw new Error(`ส่งออกไฟล์ CSV ไม่สำเร็จ (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smart-m1-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ==================== SERVER ECONOMY ==================== */

export function reconcileLegacyWalletApi(legacyCoins: number, legacyXp: number) {
  return apiJson<{
    ok: boolean;
    migratedCoins: number;
    migratedXp: number;
    wallet: ServerWalletDto;
  }>('/api/economy/wallet/reconcile-legacy', {
    method: 'POST',
    body: JSON.stringify({ legacyCoins, legacyXp }),
  });
}

export function fetchServerWalletApi() {
  return apiJson<{ wallet: ServerWalletDto; shopCatalog: unknown[]; dailyQuests: unknown[] }>(
    '/api/economy/wallet'
  );
}

export function openServerChestApi(idempotencyKey?: string) {
  return apiJson<{ ok: boolean; reward: unknown; wallet: ServerWalletDto }>('/api/economy/chest/open', {
    method: 'POST',
    body: JSON.stringify({ idempotencyKey: idempotencyKey || `chest-${Date.now()}` }),
  });
}

/* ==================== MULTIPLAYER ARENA ==================== */

export function fetchMultiplayerLeaderboardApi() {
  return apiJson<{ leaderboard: LeaderboardEntryDto[] }>('/api/multiplayer/leaderboard');
}

export function listMultiplayerRoomsApi() {
  return apiJson<{
    rooms: Array<{
      code: string;
      mode: MultiplayerMode;
      subject: string;
      gradeLevel: string;
      status: string;
      playerCount: number;
      maxPlayers: number;
      aiTier: AiBossTier | null;
    }>;
  }>('/api/multiplayer/rooms');
}

export function createMultiplayerRoomApi(params: {
  mode: MultiplayerMode;
  subject?: SubjectKey | 'all';
  gradeLevel?: GradeLevel;
  questionCount?: number;
  aiTier?: AiBossTier;
}) {
  return apiJson<{ ok: boolean; room: MultiplayerRoomDto }>('/api/multiplayer/rooms', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function joinMultiplayerRoomApi(code: string, team?: 'red' | 'blue') {
  return apiJson<{ ok: boolean; room: MultiplayerRoomDto }>(
    `/api/multiplayer/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`,
    {
      method: 'POST',
      body: JSON.stringify(team ? { team } : {}),
    }
  );
}

export function startMultiplayerRoomApi(code: string) {
  return apiJson<{ ok: boolean; room: MultiplayerRoomDto }>(
    `/api/multiplayer/rooms/${encodeURIComponent(code)}/start`,
    { method: 'POST', body: '{}' }
  );
}

export function getMultiplayerRoomApi(code: string) {
  return apiJson<{ room: MultiplayerRoomDto }>(`/api/multiplayer/rooms/${encodeURIComponent(code)}`);
}

export function readyMultiplayerRoomApi(code: string, ready = true) {
  return apiJson<{ ok: boolean; room: MultiplayerRoomDto }>(
    `/api/multiplayer/rooms/${encodeURIComponent(code)}/ready`,
    { method: 'POST', body: JSON.stringify({ ready }) }
  );
}

export function reportMultiplayerIntegrityApi(
  code: string,
  type: 'tab_switch' | 'rapid_click'
) {
  return apiJson<{
    ok: boolean;
    warningTh: string | null;
    cancelled?: boolean;
    room: MultiplayerRoomDto;
  }>(`/api/multiplayer/rooms/${encodeURIComponent(code)}/integrity`, {
    method: 'POST',
    body: JSON.stringify({ type }),
  });
}

export function answerMultiplayerQuestionApi(code: string, selectedIndex: number) {
  return apiJson<{
    ok: boolean;
    isCorrect: boolean;
    revealed?: boolean;
    correctIndex: number | null;
    explanation: string;
    pointsDelta: number;
    speedFlagged: boolean;
    room: MultiplayerRoomDto;
  }>(`/api/multiplayer/rooms/${encodeURIComponent(code)}/answer`, {
    method: 'POST',
    body: JSON.stringify({ selectedIndex }),
  });
}

export function advanceMultiplayerQuestionApi(code: string) {
  return apiJson<{ ok: boolean; room: MultiplayerRoomDto }>(
    `/api/multiplayer/rooms/${encodeURIComponent(code)}/next`,
    { method: 'POST', body: '{}' }
  );
}
