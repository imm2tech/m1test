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
  GAME_MODE_TOGGLE_KEYS,
  normalizeEnabledGameModes,
} from './gameModeToggles.ts';
import type {
  EnabledGameModesMap,
  GameModeToggleKey,
} from './gameModeToggles.ts';

export type UserLockScope = 'NONE' | 'GAME_ONLY' | 'FULL_APP';
export type UserAlertSeverity = 'info' | 'warning' | 'urgent';

export interface UserControlRecord {
  uid: string;
  lockScope: UserLockScope;
  lockReason: string;
  lockedByUid: string;
  lockedAt: string;
  useCustomGameAccess: boolean;
  gameArenaEnabled: boolean;
  allowedGameModes: EnabledGameModesMap;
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
  updatedByUid: string;
  updatedAt: string;
}

export interface GlobalLiveControlRecord {
  forceCloseAllGamesSeq: number;
  forceCloseAllReason: string;
  globalGameKillSwitch: boolean;
  globalGameKillReason: string;
  globalAlertId: string;
  globalAlertTitle: string;
  globalAlertBody: string;
  globalAlertSeverity: UserAlertSeverity;
  globalAlertSentAt: string;
  globalAlertSentByName: string;
  updatedByUid: string;
  updatedAt: string;
}

export const DEFAULT_GLOBAL_LIVE_CONTROL: GlobalLiveControlRecord = {
  forceCloseAllGamesSeq: 0,
  forceCloseAllReason: '',
  globalGameKillSwitch: false,
  globalGameKillReason: '',
  globalAlertId: '',
  globalAlertTitle: '',
  globalAlertBody: '',
  globalAlertSeverity: 'info',
  globalAlertSentAt: '',
  globalAlertSentByName: '',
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
    updatedByUid: '',
    updatedAt: '',
  };
}

export function sanitizeControlText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function normalizeLockScope(raw: unknown): UserLockScope {
  if (raw === 'GAME_ONLY' || raw === 'FULL_APP') return raw;
  return 'NONE';
}

export function normalizeAlertSeverity(raw: unknown): UserAlertSeverity {
  if (raw === 'warning' || raw === 'urgent') return raw;
  return 'info';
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
  return {
    forceCloseAllGamesSeq:
      Number.isFinite(seqNum) && seqNum >= 0 ? Math.min(9_999_999_999, Math.floor(seqNum)) : 0,
    forceCloseAllReason: sanitizeControlText(d.forceCloseAllReason, 300),
    globalGameKillSwitch: Boolean(d.globalGameKillSwitch),
    globalGameKillReason: sanitizeControlText(d.globalGameKillReason, 300),
    globalAlertId: sanitizeControlText(d.globalAlertId, 80),
    globalAlertTitle: sanitizeControlText(d.globalAlertTitle, 140),
    globalAlertBody: sanitizeControlText(d.globalAlertBody, 600),
    globalAlertSeverity: normalizeAlertSeverity(d.globalAlertSeverity),
    globalAlertSentAt: sanitizeControlText(d.globalAlertSentAt, 64),
    globalAlertSentByName: sanitizeControlText(d.globalAlertSentByName, 80),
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
}

/**
 * Computes the effective Game Arena access and per-mode visibility for a user
 * by merging global governance settings, global kill-switch, and per-user overrides.
 * ADMIN / SUPER_ADMIN accounts are exempt from game locks so admins can always inspect/test.
 */
export function resolveEffectiveGameAccess(params: {
  role: string;
  globalModes: EnabledGameModesMap;
  userControl: UserControlRecord | null;
  globalControl: GlobalLiveControlRecord | null;
}): EffectiveGameAccessResult {
  const { role, globalModes, userControl, globalControl } = params;
  const isExemptAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';

  if (isExemptAdmin) {
    const normalizedGlobal = normalizeEnabledGameModes(globalModes, DEFAULT_ENABLED_GAME_MODES);
    return {
      gameArenaAllowed: true,
      blockReasonTh: null,
      enabledModes: normalizedGlobal,
      enabledCount: GAME_MODE_TOGGLE_KEYS.filter((k) => normalizedGlobal[k]).length,
      isCustomOverride: false,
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
    };
  }

  if (userControl?.useCustomGameAccess) {
    const customModes = normalizeEnabledGameModes(userControl.allowedGameModes, globalModes);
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
    };
  }

  const normalizedGlobal = normalizeEnabledGameModes(globalModes, DEFAULT_ENABLED_GAME_MODES);
  const enabledCount = GAME_MODE_TOGGLE_KEYS.filter((k) => normalizedGlobal[k]).length;
  return {
    gameArenaAllowed: enabledCount > 0,
    blockReasonTh:
      enabledCount === 0 ? 'ขณะนี้ผู้ดูแลระบบปิดโหมดเกมทั้งหมดชั่วคราว' : null,
    enabledModes: normalizedGlobal,
    enabledCount,
    isCustomOverride: false,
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
    default:
      return null;
  }
}
