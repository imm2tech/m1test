/**
 * Shared types and pure sanitizers for Admin Live User Controls:
 * - Instant Force-Close Game (per-user & global)
 * - Per-User Game Access Permissions (override global defaults per student)
 * - Instant Real-Time Alert Messages with Acknowledgement receipts
 * - Instant Account / Game Lock & Unlock
 *
 * Pure TypeScript with zero browser/DOM/Node imports so both server and client import it safely.
 */

import {
  DEFAULT_ENABLED_GAME_MODES,
  DEFAULT_GRADE_GAME_POLICIES,
  GAME_MODE_TOGGLE_KEYS,
  getGradeThaiLabel,
  normalizeEnabledGameModes,
  normalizeGradeGamePolicies,
} from './gameModeToggles.ts';
import type {
  EnabledGameModesMap,
  GameGradeKey,
  GameModeToggleKey,
  GradeGamePolicyMap,
} from './gameModeToggles.ts';

const ALL_OFF_FALLBACK: EnabledGameModesMap = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
  acc[k] = false;
  return acc;
}, {} as EnabledGameModesMap);

export type UserLockScope = 'NONE' | 'GAME_ONLY' | 'FULL_APP';
export type UserAlertSeverity = 'info' | 'warning' | 'urgent';
export type ForceRefreshMode = 'safe_after_exam' | 'immediate_all';

export interface UserGameGoalConfig {
  enabled: boolean;
  requireExamQuestionsBeforeGame: number;
  dailyMaxRounds: number;
  dailyMaxMinutes: number;
  targetRounds: number;
  targetMinAccuracyPct: number;
  focusModes: GameModeToggleKey[];
  bonusCoins: number;
  noteTh: string;
}

export interface UserDailyGameGoalProgress {
  dateKey: string;
  examQuestionsToday: number;
  gameRoundsToday: number;
  gameActiveSecToday: number;
  qualifyingGoalRoundsToday: number;
  bestAccuracyToday: number;
  goalRewardClaimedToday: boolean;
}

export interface UserGameGoalEvaluation {
  studyGateActive: boolean;
  studyGateBlocked: boolean;
  studyRemainingQuestions: number;
  quotaRoundsBlocked: boolean;
  quotaMinutesBlocked: boolean;
  quotaBlocked: boolean;
  arenaBlockedByGoalOrQuota: boolean;
  blockKind: 'NONE' | 'STUDY_GATE' | 'QUOTA_ROUNDS' | 'QUOTA_MINUTES';
  blockReasonTh: string | null;
  missionActive: boolean;
  missionCompleted: boolean;
  missionCanClaimReward: boolean;
  gameMinutesToday: number;
}

export const DEFAULT_USER_GAME_GOAL: UserGameGoalConfig = {
  enabled: false,
  requireExamQuestionsBeforeGame: 0,
  dailyMaxRounds: 0,
  dailyMaxMinutes: 0,
  targetRounds: 0,
  targetMinAccuracyPct: 70,
  focusModes: [],
  bonusCoins: 80,
  noteTh: '',
};

export interface UserControlRecord {
  uid: string;
  lockScope: UserLockScope;
  lockReason: string;
  lockedByUid: string;
  lockedAt: string;
  useCustomGameAccess: boolean;
  gameArenaEnabled: boolean;
  allowedGameModes: EnabledGameModesMap;
  gameGoal: UserGameGoalConfig;
  forceCloseGameSeq: number;
  forceCloseReason: string;
  activeAlertId: string;
  activeAlertTitle: string;
  activeAlertBody: string;
  activeAlertSeverity: UserAlertSeverity;
  activeAlertSentAt: string;
  activeAlertSentByName: string;
  alertAckId: string;
  alertAckAt: string;
  globalAlertAckId: string;
  globalAlertAckAt: string;
  updatedByUid: string;
  updatedAt: string;
}

export interface GlobalLiveControlRecord {
  systemLocked: boolean;
  systemLockReason: string;
  systemLockedAt: string;
  systemLockedByName: string;
  forceCloseAllGamesSeq: number;
  forceCloseAllReason: string;
  globalGameKillSwitch: boolean;
  globalGameKillReason: string;
  mathFoundationMandatory: boolean;
  mathFoundationMessageTh: string;
  englishFoundationMandatory: boolean;
  englishFoundationMessageTh: string;
  scienceFoundationMandatory: boolean;
  scienceFoundationMessageTh: string;
  globalAlertId: string;
  globalAlertTitle: string;
  globalAlertBody: string;
  globalAlertSeverity: UserAlertSeverity;
  globalAlertSentAt: string;
  globalAlertSentByName: string;
  forceRefreshSeq: number;
  forceRefreshMode: ForceRefreshMode;
  forceRefreshReason: string;
  forceRefreshTriggeredAt: string;
  forceRefreshByName: string;
  updatedByUid: string;
  updatedAt: string;
}

export const DEFAULT_GLOBAL_LIVE_CONTROL: GlobalLiveControlRecord = {
  systemLocked: false,
  systemLockReason: '',
  systemLockedAt: '',
  systemLockedByName: '',
  forceCloseAllGamesSeq: 0,
  forceCloseAllReason: '',
  globalGameKillSwitch: false,
  globalGameKillReason: '',
  mathFoundationMandatory: true,
  mathFoundationMessageTh:
    'ทุกคนต้องผ่านด่าน "คณิตสนุกปูพื้นฐาน" ครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับก่อน จึงจะปลดล็อกลานเกมและห้องสอบเต็มรูปแบบครับ',
  englishFoundationMandatory: true,
  englishFoundationMessageTh:
    'ทุกคนต้องผ่านด่าน "อังกฤษสนุกปูพื้นฐาน" ครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับก่อน จึงจะปลดล็อกลานเกมและห้องสอบเต็มรูปแบบครับ',
  scienceFoundationMandatory: true,
  scienceFoundationMessageTh:
    'ทุกคนต้องผ่านด่าน "วิทย์สนุกปูพื้นฐาน" ครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับก่อน จึงจะปลดล็อกลานเกมและห้องสอบเต็มรูปแบบครับ',
  globalAlertId: '',
  globalAlertTitle: '',
  globalAlertBody: '',
  globalAlertSeverity: 'info',
  globalAlertSentAt: '',
  globalAlertSentByName: '',
  forceRefreshSeq: 0,
  forceRefreshMode: 'safe_after_exam',
  forceRefreshReason: '',
  forceRefreshTriggeredAt: '',
  forceRefreshByName: '',
  updatedByUid: '',
  updatedAt: '',
};

export function createDefaultUserControl(uid: string): UserControlRecord {
  return {
    uid,
    lockScope: 'NONE',
    lockReason: '',
    lockedByUid: '',
    lockedAt: '',
    useCustomGameAccess: false,
    gameArenaEnabled: true,
    allowedGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
    gameGoal: { ...DEFAULT_USER_GAME_GOAL, focusModes: [] },
    forceCloseGameSeq: 0,
    forceCloseReason: '',
    activeAlertId: '',
    activeAlertTitle: '',
    activeAlertBody: '',
    activeAlertSeverity: 'info',
    activeAlertSentAt: '',
    activeAlertSentByName: '',
    alertAckId: '',
    alertAckAt: '',
    globalAlertAckId: '',
    globalAlertAckAt: '',
    updatedByUid: '',
    updatedAt: '',
  };
}

export function sanitizeControlText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeUserGameGoalConfig(raw: unknown): UserGameGoalConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_USER_GAME_GOAL, focusModes: [] };
  }
  const d = raw as Record<string, unknown>;
  const validModeSet = new Set<string>(GAME_MODE_TOGGLE_KEYS);
  const rawModes = Array.isArray(d.focusModes) ? d.focusModes : [];
  const focusModes: GameModeToggleKey[] = Array.from(
    new Set(
      rawModes.filter((m): m is GameModeToggleKey => typeof m === 'string' && validModeSet.has(m))
    )
  ).slice(0, GAME_MODE_TOGGLE_KEYS.length);

  return {
    enabled: Boolean(d.enabled),
    requireExamQuestionsBeforeGame: clampInt(d.requireExamQuestionsBeforeGame, 0, 100, 0),
    dailyMaxRounds: clampInt(d.dailyMaxRounds, 0, 50, 0),
    dailyMaxMinutes: clampInt(d.dailyMaxMinutes, 0, 240, 0),
    targetRounds: clampInt(d.targetRounds, 0, 20, 0),
    targetMinAccuracyPct: clampInt(d.targetMinAccuracyPct, 0, 100, 70),
    focusModes,
    bonusCoins: clampInt(d.bonusCoins, 0, 300, 80),
    noteTh: sanitizeControlText(d.noteTh, 200),
  };
}

export function normalizeLockScope(raw: unknown): UserLockScope {
  if (raw === 'GAME_ONLY' || raw === 'FULL_APP') return raw;
  return 'NONE';
}

export function normalizeAlertSeverity(raw: unknown): UserAlertSeverity {
  if (raw === 'warning' || raw === 'urgent') return raw;
  return 'info';
}

export function normalizeForceRefreshMode(raw: unknown): ForceRefreshMode {
  if (raw === 'immediate_all') return 'immediate_all';
  return 'safe_after_exam';
}

export function normalizeUserControlRecord(uid: string, raw: unknown): UserControlRecord {
  const base = createDefaultUserControl(uid);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const d = raw as Record<string, unknown>;
  const seqNum = Number(d.forceCloseGameSeq);
  return {
    uid,
    lockScope: normalizeLockScope(d.lockScope),
    lockReason: sanitizeControlText(d.lockReason, 300),
    lockedByUid: sanitizeControlText(d.lockedByUid, 128),
    lockedAt: sanitizeControlText(d.lockedAt, 64),
    useCustomGameAccess: Boolean(d.useCustomGameAccess),
    gameArenaEnabled: typeof d.gameArenaEnabled === 'boolean' ? d.gameArenaEnabled : true,
    allowedGameModes: normalizeEnabledGameModes(d.allowedGameModes, DEFAULT_ENABLED_GAME_MODES),
    gameGoal: normalizeUserGameGoalConfig(d.gameGoal),
    forceCloseGameSeq: Number.isFinite(seqNum) && seqNum >= 0 ? Math.min(9_999_999_999, Math.floor(seqNum)) : 0,
    forceCloseReason: sanitizeControlText(d.forceCloseReason, 300),
    activeAlertId: sanitizeControlText(d.activeAlertId, 80),
    activeAlertTitle: sanitizeControlText(d.activeAlertTitle, 140),
    activeAlertBody: sanitizeControlText(d.activeAlertBody, 600),
    activeAlertSeverity: normalizeAlertSeverity(d.activeAlertSeverity),
    activeAlertSentAt: sanitizeControlText(d.activeAlertSentAt, 64),
    activeAlertSentByName: sanitizeControlText(d.activeAlertSentByName, 80),
    alertAckId: sanitizeControlText(d.alertAckId, 80),
    alertAckAt: sanitizeControlText(d.alertAckAt, 64),
    globalAlertAckId: sanitizeControlText(d.globalAlertAckId, 80),
    globalAlertAckAt: sanitizeControlText(d.globalAlertAckAt, 64),
    updatedByUid: sanitizeControlText(d.updatedByUid, 128),
    updatedAt: sanitizeControlText(d.updatedAt, 64),
  };
}

export function normalizeGlobalLiveControl(raw: unknown): GlobalLiveControlRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_GLOBAL_LIVE_CONTROL };
  }
  const d = raw as Record<string, unknown>;
  const seqNum = Number(d.forceCloseAllGamesSeq);
  const refreshSeqNum = Number(d.forceRefreshSeq);
  return {
    systemLocked: Boolean(d.systemLocked),
    systemLockReason: sanitizeControlText(d.systemLockReason, 300),
    systemLockedAt: sanitizeControlText(d.systemLockedAt, 64),
    systemLockedByName: sanitizeControlText(d.systemLockedByName, 80),
    forceCloseAllGamesSeq:
      Number.isFinite(seqNum) && seqNum >= 0 ? Math.min(9_999_999_999, Math.floor(seqNum)) : 0,
    forceCloseAllReason: sanitizeControlText(d.forceCloseAllReason, 300),
    globalGameKillSwitch: Boolean(d.globalGameKillSwitch),
    globalGameKillReason: sanitizeControlText(d.globalGameKillReason, 300),
    mathFoundationMandatory:
      typeof d.mathFoundationMandatory === 'boolean' ? d.mathFoundationMandatory : true,
    mathFoundationMessageTh:
      sanitizeControlText(d.mathFoundationMessageTh, 300) ||
      DEFAULT_GLOBAL_LIVE_CONTROL.mathFoundationMessageTh,
    englishFoundationMandatory:
      typeof d.englishFoundationMandatory === 'boolean' ? d.englishFoundationMandatory : true,
    englishFoundationMessageTh:
      sanitizeControlText(d.englishFoundationMessageTh, 300) ||
      DEFAULT_GLOBAL_LIVE_CONTROL.englishFoundationMessageTh,
    scienceFoundationMandatory:
      typeof d.scienceFoundationMandatory === 'boolean' ? d.scienceFoundationMandatory : true,
    scienceFoundationMessageTh:
      sanitizeControlText(d.scienceFoundationMessageTh, 300) ||
      DEFAULT_GLOBAL_LIVE_CONTROL.scienceFoundationMessageTh,
    globalAlertId: sanitizeControlText(d.globalAlertId, 80),
    globalAlertTitle: sanitizeControlText(d.globalAlertTitle, 140),
    globalAlertBody: sanitizeControlText(d.globalAlertBody, 600),
    globalAlertSeverity: normalizeAlertSeverity(d.globalAlertSeverity),
    globalAlertSentAt: sanitizeControlText(d.globalAlertSentAt, 64),
    globalAlertSentByName: sanitizeControlText(d.globalAlertSentByName, 80),
    forceRefreshSeq:
      Number.isFinite(refreshSeqNum) && refreshSeqNum >= 0
        ? Math.min(9_999_999_999, Math.floor(refreshSeqNum))
        : 0,
    forceRefreshMode: normalizeForceRefreshMode(d.forceRefreshMode),
    forceRefreshReason: sanitizeControlText(d.forceRefreshReason, 300),
    forceRefreshTriggeredAt: sanitizeControlText(d.forceRefreshTriggeredAt, 64),
    forceRefreshByName: sanitizeControlText(d.forceRefreshByName, 80),
    updatedByUid: sanitizeControlText(d.updatedByUid, 128),
    updatedAt: sanitizeControlText(d.updatedAt, 64),
  };
}

export interface EffectiveGameAccessResult {
  gameArenaAllowed: boolean;
  blockReasonTh: string | null;
  enabledModes: EnabledGameModesMap;
  enabledCount: number;
  isCustomOverride: boolean;
  appliedGradePolicy?: {
    gradeLevel: GameGradeKey;
    arenaEnabled: boolean;
    activeModeCount: number;
  } | null;
}

/**
 * Computes the effective Game Arena access and per-mode visibility for a user
 * by merging global governance settings, global kill-switch, per-user overrides,
 * and per-grade (P4/P5/P6) policies.
 * Priority: Exempt Admin -> System Lock -> Global Game Kill Switch ->
 * Per-User Lock -> Per-User Custom Override -> Grade-Level Policy -> Global Modes.
 */
export function resolveEffectiveGameAccess(params: {
  role: string;
  globalModes: EnabledGameModesMap;
  userControl: UserControlRecord | null;
  globalControl: GlobalLiveControlRecord | null;
  gradeLevel?: GameGradeKey | null;
  gradeGamePolicies?: GradeGamePolicyMap | null;
}): EffectiveGameAccessResult {
  const { role, globalModes, userControl, globalControl, gradeLevel, gradeGamePolicies } = params;
  const isExemptAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';

  if (isExemptAdmin) {
    const normalizedGlobal = normalizeEnabledGameModes(globalModes, DEFAULT_ENABLED_GAME_MODES);
    return {
      gameArenaAllowed: true,
      blockReasonTh: null,
      enabledModes: normalizedGlobal,
      enabledCount: GAME_MODE_TOGGLE_KEYS.filter((k) => normalizedGlobal[k]).length,
      isCustomOverride: false,
      appliedGradePolicy: null,
    };
  }

  if (globalControl?.systemLocked) {
    const allOff = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
      acc[k] = false;
      return acc;
    }, {} as EnabledGameModesMap);
    return {
      gameArenaAllowed: false,
      blockReasonTh:
        globalControl.systemLockReason ||
        'ระบบถูกปิดล็อกชั่วคราวโดยผู้ดูแลระบบ กรุณารอผู้ดูแลระบบเปิดใช้งานอีกครั้งครับ',
      enabledModes: allOff,
      enabledCount: 0,
      isCustomOverride: false,
      appliedGradePolicy: null,
    };
  }

  if (globalControl?.globalGameKillSwitch) {
    const allOff = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
      acc[k] = false;
      return acc;
    }, {} as EnabledGameModesMap);
    return {
      gameArenaAllowed: false,
      blockReasonTh:
        globalControl.globalGameKillReason ||
        'ผู้ดูแลระบบปิดลานเกมทั้งระบบชั่วคราว กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบก่อนครับ',
      enabledModes: allOff,
      enabledCount: 0,
      isCustomOverride: false,
      appliedGradePolicy: null,
    };
  }

  if (userControl?.lockScope === 'FULL_APP') {
    const allOff = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
      acc[k] = false;
      return acc;
    }, {} as EnabledGameModesMap);
    return {
      gameArenaAllowed: false,
      blockReasonTh:
        userControl.lockReason || 'บัญชีของคุณถูกล็อกการใช้งานชั่วคราวโดยผู้ดูแลระบบ',
      enabledModes: allOff,
      enabledCount: 0,
      isCustomOverride: true,
      appliedGradePolicy: null,
    };
  }

  if (userControl?.lockScope === 'GAME_ONLY' || (userControl && !userControl.gameArenaEnabled)) {
    const allOff = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
      acc[k] = false;
      return acc;
    }, {} as EnabledGameModesMap);
    return {
      gameArenaAllowed: false,
      blockReasonTh:
        userControl.lockReason ||
        'ผู้ดูแลระบบปิดสิทธิ์เข้าลานเกมสำหรับบัญชีนี้ชั่วคราว กรุณาทำข้อสอบหรือติดต่อผู้ดูแลระบบ',
      enabledModes: allOff,
      enabledCount: 0,
      isCustomOverride: true,
      appliedGradePolicy: null,
    };
  }

  if (userControl?.useCustomGameAccess) {
    // Priority: a mode switched off globally stays off for everyone,
    // including per-user custom overrides.
    const normalizedGlobalForCustom = normalizeEnabledGameModes(
      globalModes,
      DEFAULT_ENABLED_GAME_MODES
    );
    const customRaw = normalizeEnabledGameModes(userControl.allowedGameModes, ALL_OFF_FALLBACK);
    const customModes = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
      acc[k] = Boolean(normalizedGlobalForCustom[k] && customRaw[k]);
      return acc;
    }, {} as EnabledGameModesMap);
    const enabledCount = GAME_MODE_TOGGLE_KEYS.filter((k) => customModes[k]).length;
    return {
      gameArenaAllowed: enabledCount > 0,
      blockReasonTh:
        enabledCount === 0
          ? userControl.lockReason || 'ผู้ดูแลระบบยังไม่ได้เปิดสิทธิ์โหมดเกมใดๆ ให้บัญชีนี้'
          : null,
      enabledModes: customModes,
      enabledCount,
      isCustomOverride: true,
      appliedGradePolicy: null,
    };
  }

  const normalizedGlobal = normalizeEnabledGameModes(globalModes, DEFAULT_ENABLED_GAME_MODES);

  if (gradeLevel && gradeGamePolicies) {
    const normalizedPolicies = normalizeGradeGamePolicies(
      gradeGamePolicies,
      DEFAULT_GRADE_GAME_POLICIES
    );
    const gradePolicy = normalizedPolicies[gradeLevel];
    if (gradePolicy) {
      if (!gradePolicy.enabled) {
        const allOff = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
          acc[k] = false;
          return acc;
        }, {} as EnabledGameModesMap);
        return {
          gameArenaAllowed: false,
          blockReasonTh:
            gradePolicy.lockReasonTh ||
            `ผู้ดูแลระบบปิดใช้งานลานเกมสำหรับระดับชั้น ${getGradeThaiLabel(gradeLevel)} ชั่วคราว กรุณาทบทวนบทเรียนหรือทำแบบฝึกหัดก่อนครับ`,
          enabledModes: allOff,
          enabledCount: 0,
          isCustomOverride: false,
          appliedGradePolicy: {
            gradeLevel,
            arenaEnabled: false,
            activeModeCount: 0,
          },
        };
      }

      const intersectedModes = GAME_MODE_TOGGLE_KEYS.reduce((acc, k) => {
        acc[k] = Boolean(normalizedGlobal[k] && gradePolicy.modes[k]);
        return acc;
      }, {} as EnabledGameModesMap);
      const enabledCount = GAME_MODE_TOGGLE_KEYS.filter((k) => intersectedModes[k]).length;
      return {
        gameArenaAllowed: enabledCount > 0,
        blockReasonTh:
          enabledCount === 0
            ? gradePolicy.lockReasonTh ||
              `ขณะนี้ผู้ดูแลระบบปิดโหมดเกมทั้งหมดสำหรับระดับชั้น ${getGradeThaiLabel(gradeLevel)} ชั่วคราว`
            : null,
        enabledModes: intersectedModes,
        enabledCount,
        isCustomOverride: false,
        appliedGradePolicy: {
          gradeLevel,
          arenaEnabled: true,
          activeModeCount: enabledCount,
        },
      };
    }
  }

  const enabledCount = GAME_MODE_TOGGLE_KEYS.filter((k) => normalizedGlobal[k]).length;
  return {
    gameArenaAllowed: enabledCount > 0,
    blockReasonTh:
      enabledCount === 0 ? 'ขณะนี้ผู้ดูแลระบบปิดโหมดเกมทั้งหมดชั่วคราว' : null,
    enabledModes: normalizedGlobal,
    enabledCount,
    isCustomOverride: false,
    appliedGradePolicy: null,
  };
}

/**
 * Maps an active GameArenaView phase string to its GameModeToggleKey (or null when in HUB/summary).
 */
export function mapArenaPhaseToGameModeKey(phase: string): GameModeToggleKey | null {
  switch (phase) {
    case 'BOSS_BATTLE':
    case 'BATTLE':
    case 'RESULT':
      return 'bosses';
    case 'TOWER_CLIMB':
      return 'tower';
    case 'MATCH_BLITZ':
      return 'match';
    case 'BOMB_DEFUSAL':
      return 'bomb';
    case 'SPEED_BLITZ':
      return 'blitz';
    case 'CASTLE_DEFENSE':
      return 'castle';
    case 'MAZE_ESCAPE':
    case 'SCHOLAR_MAZE':
      return 'maze';
    case 'AIRSHIP_RACE':
    case 'SKY_AIRSHIP':
      return 'airship';
    case 'ALCHEMY_FORGE':
      return 'alchemy';
    case 'TREASURE_ISLAND':
      return 'island';
    case 'STARLIGHT_SHIELD':
      return 'starlight';
    case 'CHRONO_EXPRESS':
      return 'chrono';
    case 'DEEP_SEA_REEF':
      return 'reef';
    case 'VOLCANO_ESCAPE':
      return 'volcano';
    case 'CLOUD_GLIDER':
      return 'cloud';
    default:
      return null;
  }
}

/**
 * Maps logged user_game_runs.game_mode keys to canonical GameModeToggleKey values.
 */
export function mapLoggedGameModeToToggleKey(gameMode: string): GameModeToggleKey | null {
  switch (String(gameMode || '').trim().toLowerCase()) {
    case 'boss_battle':
    case 'bosses':
      return 'bosses';
    case 'tower_climb':
    case 'tower':
      return 'tower';
    case 'match_blitz':
    case 'match':
      return 'match';
    case 'bomb_defusal':
    case 'bomb':
      return 'bomb';
    case 'speed_blitz':
    case 'blitz':
      return 'blitz';
    case 'castle_defense':
    case 'castle':
      return 'castle';
    case 'scholar_maze':
    case 'maze_escape':
    case 'maze':
      return 'maze';
    case 'sky_airship':
    case 'airship_race':
    case 'airship':
      return 'airship';
    case 'alchemy_forge':
    case 'alchemy':
      return 'alchemy';
    case 'treasure_island':
    case 'island':
      return 'island';
    case 'starlight_shield':
    case 'starlight':
      return 'starlight';
    case 'chrono_train':
    case 'chrono_express':
    case 'chrono':
      return 'chrono';
    case 'deep_sea_reef':
    case 'reef':
      return 'reef';
    case 'volcano_escape':
    case 'volcano':
      return 'volcano';
    case 'cloud_glider':
    case 'cloud':
      return 'cloud';
    default:
      return null;
  }
}

/**
 * Returns YYYY-MM-DD in Asia/Bangkok (UTC+7) without Intl timezone dependency bugs.
 */
export function getBangkokDateKeyFromIso(isoOrDate: string | Date = new Date()): string {
  const baseMs =
    isoOrDate instanceof Date ? isoOrDate.getTime() : Date.parse(isoOrDate);
  const safeMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  const shifted = new Date(safeMs + 7 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Pure evaluator for Study-before-Play gate, Daily Quotas, and Personal Game Goal completion.
 * ADMIN / SUPER_ADMIN accounts are never blocked so they can always inspect and test games.
 */
export function evaluateUserGameGoalStatus(params: {
  role?: string;
  goal: UserGameGoalConfig | null | undefined;
  progress: UserDailyGameGoalProgress;
}): UserGameGoalEvaluation {
  const goal = normalizeUserGameGoalConfig(params.goal);
  const { progress, role } = params;
  const isExemptAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const gameMinutesToday = Math.max(0, Math.round((progress.gameActiveSecToday / 60) * 10) / 10);

  if (!goal.enabled) {
    return {
      studyGateActive: false,
      studyGateBlocked: false,
      studyRemainingQuestions: 0,
      quotaRoundsBlocked: false,
      quotaMinutesBlocked: false,
      quotaBlocked: false,
      arenaBlockedByGoalOrQuota: false,
      blockKind: 'NONE',
      blockReasonTh: null,
      missionActive: false,
      missionCompleted: false,
      missionCanClaimReward: false,
      gameMinutesToday,
    };
  }

  const studyGateActive = goal.requireExamQuestionsBeforeGame > 0;
  const studyRemainingQuestions = Math.max(
    0,
    goal.requireExamQuestionsBeforeGame - Math.max(0, Math.floor(progress.examQuestionsToday))
  );
  const studyGateBlocked = !isExemptAdmin && studyGateActive && studyRemainingQuestions > 0;

  const quotaRoundsBlocked =
    !isExemptAdmin &&
    goal.dailyMaxRounds > 0 &&
    progress.gameRoundsToday >= goal.dailyMaxRounds;

  const quotaMinutesBlocked =
    !isExemptAdmin &&
    goal.dailyMaxMinutes > 0 &&
    progress.gameActiveSecToday >= goal.dailyMaxMinutes * 60;

  const quotaBlocked = quotaRoundsBlocked || quotaMinutesBlocked;

  let blockKind: UserGameGoalEvaluation['blockKind'] = 'NONE';
  let blockReasonTh: string | null = null;
  if (studyGateBlocked) {
    blockKind = 'STUDY_GATE';
    blockReasonTh = `ต้องทำข้อสอบวันนี้ให้ครบ ${goal.requireExamQuestionsBeforeGame} ข้อก่อนเข้าลานเกม (ทำไปแล้ว ${progress.examQuestionsToday} ข้อ · เหลืออีก ${studyRemainingQuestions} ข้อ)`;
  } else if (quotaRoundsBlocked) {
    blockKind = 'QUOTA_ROUNDS';
    blockReasonTh = `เล่นเกมครบโควตาวันนี้แล้ว (${progress.gameRoundsToday}/${goal.dailyMaxRounds} รอบ) พักสายตาหรือกลับไปทบทวนข้อสอบก่อน แล้วกลับมาเล่นใหม่พรุ่งนี้นะครับ`;
  } else if (quotaMinutesBlocked) {
    blockKind = 'QUOTA_MINUTES';
    blockReasonTh = `เล่นเกมครบเวลาโควตาวันนี้แล้ว (${Math.floor(gameMinutesToday)}/${goal.dailyMaxMinutes} นาที) พักสายตาหรือทบทวนข้อสอบก่อน แล้วกลับมาลุยต่อพรุ่งนี้นะครับ`;
  }

  const missionActive = goal.targetRounds > 0;
  const missionCompleted =
    missionActive && progress.qualifyingGoalRoundsToday >= goal.targetRounds;
  const missionCanClaimReward =
    missionCompleted && goal.bonusCoins > 0 && !progress.goalRewardClaimedToday;

  return {
    studyGateActive,
    studyGateBlocked,
    studyRemainingQuestions,
    quotaRoundsBlocked,
    quotaMinutesBlocked,
    quotaBlocked,
    arenaBlockedByGoalOrQuota: studyGateBlocked || quotaBlocked,
    blockKind,
    blockReasonTh,
    missionActive,
    missionCompleted,
    missionCanClaimReward,
    gameMinutesToday,
  };
}

