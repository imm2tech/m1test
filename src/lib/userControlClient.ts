import {
  OperationType,
  firebaseAuth,
  firestoreDb,
} from './firebaseClient';
import { recordFirestoreRead, recordFirestoreWrite } from './firestoreUsage';
import { getSessionToken } from './sessionToken';
import { markBackgroundCooldown, sseReconnectDelayMs } from './backgroundTrafficPolicy';
import {
  DEFAULT_GLOBAL_LIVE_CONTROL,
  ForceRefreshMode,
  GlobalLiveControlRecord,
  UserAlertSeverity,
  UserControlRecord,
  UserDailyGameGoalProgress,
  UserGameGoalConfig,
  UserGameGoalEvaluation,
  UserLockScope,
  createDefaultUserControl,
  normalizeGlobalLiveControl,
  normalizeUserControlRecord,
} from './userControlTypes';
import type { EnabledGameModesMap } from './gameModeToggles';
import {
  DEFAULT_SECONDARY_ADMIN_PERMISSIONS,
  normalizeSecondaryAdminPermissions,
  sanitizeAdminLabel,
  type SecondaryAdminPermissions,
  type SecondaryAdminRecord,
} from './secondaryAdminTypes';

// Phase 3: Firestore mirror removed. These stubs keep the old guarded
// mirror blocks compiling; they are never reached because
// firebaseAuth.currentUser is always null in the stub firebaseClient.
const _fsStub = (..._args: unknown[]): never => {
  throw new Error('Firestore removed in phase 3');
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const doc = _fsStub as (...args: unknown[]) => any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const collection = _fsStub as (...args: unknown[]) => any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getDoc = _fsStub as (...args: unknown[]) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getDocs = _fsStub as (...args: unknown[]) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const setDoc = _fsStub as (...args: unknown[]) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const updateDoc = _fsStub as (...args: unknown[]) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const onSnapshot = _fsStub as (ref: any, onNext: (snap: any) => void, onError?: (err: any) => void) => () => void;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const serverTimestamp = _fsStub as (...args: unknown[]) => any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const query = _fsStub as (...args: unknown[]) => any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const limit = _fsStub as (...args: unknown[]) => any;

function toIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function parseTimestampMs(iso: string | undefined | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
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
    throw new Error(rawErr.trim() || `HTTP ${res.status}`);
  }
  return data as T;
}

function normalizeFirestoreUserControl(uid: string, raw: Record<string, unknown>): UserControlRecord {
  return normalizeUserControlRecord(uid, {
    ...raw,
    updatedAt: toIsoString(raw.updatedAt),
  });
}

function normalizeFirestoreGlobalControl(raw: Record<string, unknown>): GlobalLiveControlRecord {
  return normalizeGlobalLiveControl({
    ...raw,
    updatedAt: toIsoString(raw.updatedAt),
  });
}

function pickFresherUserControl(
  current: UserControlRecord | null,
  incoming: UserControlRecord
): UserControlRecord {
  if (!current) return incoming;
  const curMs = parseTimestampMs(current.updatedAt);
  const incMs = parseTimestampMs(incoming.updatedAt);
  if (incMs === 0 && curMs > 0) return current;
  if (incMs >= curMs) return incoming;
  // Still propagate monotonic forceCloseGameSeq if incoming is strictly higher
  if (incoming.forceCloseGameSeq > current.forceCloseGameSeq) {
    return {
      ...current,
      forceCloseGameSeq: incoming.forceCloseGameSeq,
      forceCloseReason: incoming.forceCloseReason || current.forceCloseReason,
    };
  }
  return current;
}

export function pickFresherGlobalControl(
  current: GlobalLiveControlRecord | null,
  incoming: GlobalLiveControlRecord
): GlobalLiveControlRecord {
  if (!current) return incoming;
  const curMs = parseTimestampMs(current.updatedAt);
  const incMs = parseTimestampMs(incoming.updatedAt);
  if (incMs === 0 && curMs > 0) return current;
  let winner = incMs >= curMs ? incoming : current;
  const other = winner === incoming ? current : incoming;
  if (other.forceCloseAllGamesSeq > winner.forceCloseAllGamesSeq) {
    winner = {
      ...winner,
      forceCloseAllGamesSeq: other.forceCloseAllGamesSeq,
      forceCloseAllReason: other.forceCloseAllReason || winner.forceCloseAllReason,
    };
  }
  if (other.forceRefreshSeq > winner.forceRefreshSeq) {
    winner = {
      ...winner,
      forceRefreshSeq: other.forceRefreshSeq,
      forceRefreshMode: other.forceRefreshMode,
      forceRefreshReason: other.forceRefreshReason || winner.forceRefreshReason,
      forceRefreshTriggeredAt: other.forceRefreshTriggeredAt || winner.forceRefreshTriggeredAt,
      forceRefreshByName: other.forceRefreshByName || winner.forceRefreshByName,
    };
  }
  return winner;
}

export interface LiveControlSnapshot {
  userControl: UserControlRecord;
  globalControl: GlobalLiveControlRecord;
}

/**
 * Dual-channel real-time subscriber for a signed-in user:
 * 1) Firestore `onSnapshot` on `/user_controls/{uid}` and `/system_config/live_control`
 * 2) Express SSE `/api/live-control/stream` (authenticated via Bearer token / HttpOnly cookie)
 * Whichever channel delivers first triggers immediate state update with automatic deduplication.
 */
export function subscribeLiveUserControl(
  uid: string,
  onUpdate: (snapshot: LiveControlSnapshot) => void
): () => void {
  let closed = false;
  let latestUser: UserControlRecord = createDefaultUserControl(uid);
  let latestGlobal: GlobalLiveControlRecord = { ...DEFAULT_GLOBAL_LIVE_CONTROL };
  let reconnectTimer: number | null = null;
  let activeAbort: AbortController | null = null;

  const emit = () => {
    if (closed) return;
    onUpdate({
      userControl: latestUser,
      globalControl: latestGlobal,
    });
  };

  // Channel 1: Firestore real-time onSnapshot (cross-device & cross-instance)
  let unsubUserFs: (() => void) | null = null;
  let unsubGlobalFs: (() => void) | null = null;

  if (firebaseAuth.currentUser) {
    try {
      unsubUserFs = onSnapshot(
        doc(firestoreDb, 'user_controls', uid),
        (snap) => {
          recordFirestoreRead(1);
          if (snap.exists()) {
            const parsed = normalizeFirestoreUserControl(uid, snap.data() as Record<string, unknown>);
            latestUser = pickFresherUserControl(latestUser, parsed);
            emit();
          }
        },
        (err) => {
          console.warn(`[live-control] Firestore ${OperationType.GET} user_controls/${uid}:`, err.message);
        }
      );

      unsubGlobalFs = onSnapshot(
        doc(firestoreDb, 'system_config', 'live_control'),
        (snap) => {
          recordFirestoreRead(1);
          if (snap.exists()) {
            const parsed = normalizeFirestoreGlobalControl(snap.data() as Record<string, unknown>);
            latestGlobal = pickFresherGlobalControl(latestGlobal, parsed);
            emit();
          }
        },
        (err) => {
          console.warn(`[live-control] Firestore ${OperationType.GET} system_config/live_control:`, err.message);
        }
      );
    } catch {
      // Fall back to SSE channel
    }
  }

  // Channel 2: Authenticated Express SSE Stream (sub-50ms live push + SQLite session support)
  let retryAttempt = 0;
  let retryAfterSeconds: number | null = null;

  const connectSse = async () => {
    if (closed) return;
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;

    try {
      const headers = await getAuthHeaders();
      delete headers['Content-Type'];
      headers.Accept = 'text/event-stream';

      const res = await fetch('/api/live-control/stream', {
        method: 'GET',
        headers,
        credentials: 'include',
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        if (res.status === 429) {
          retryAfterSeconds = Number(res.headers.get('Retry-After')) || null;
          markBackgroundCooldown(retryAfterSeconds);
        }
        throw new Error(`SSE HTTP ${res.status}`);
      }

      retryAttempt = 0;
      retryAfterSeconds = null;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let splitIdx = buffer.indexOf('\n\n');
        while (splitIdx !== -1) {
          const rawBlock = buffer.slice(0, splitIdx);
          buffer = buffer.slice(splitIdx + 2);
          splitIdx = buffer.indexOf('\n\n');

          let eventType = 'message';
          const dataLines: string[] = [];
          for (const line of rawBlock.split('\n')) {
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (eventType === 'sync' && dataLines.length > 0) {
            try {
              const payload = JSON.parse(dataLines.join('\n')) as {
                userControl?: unknown;
                globalControl?: unknown;
              };
              if (payload.userControl) {
                latestUser = pickFresherUserControl(
                  latestUser,
                  normalizeUserControlRecord(uid, payload.userControl)
                );
              }
              if (payload.globalControl) {
                latestGlobal = pickFresherGlobalControl(
                  latestGlobal,
                  normalizeGlobalLiveControl(payload.globalControl)
                );
              }
              emit();
            } catch {
              // ignore malformed SSE JSON
            }
          }
        }
      }
    } catch {
      // Auto-reconnect below if not closed
    }

    if (!closed) {
      // Slow backoff (5s -> 60s, honoring Retry-After) and no
      // reconnect storm from hidden tabs: wait until visible again.
      const delay = sseReconnectDelayMs(retryAttempt, retryAfterSeconds);
      retryAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
          const onVisible = () => {
            document.removeEventListener('visibilitychange', onVisible);
            void connectSse();
          };
          document.addEventListener('visibilitychange', onVisible);
          return;
        }
        void connectSse();
      }, delay);
    }
  };

  void connectSse();

  return () => {
    closed = true;
    unsubUserFs?.();
    unsubGlobalFs?.();
    activeAbort?.abort();
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
  };
}

export async function acknowledgeLiveAlert(uid: string, alertId: string, scope: 'user' | 'global' = 'user'): Promise<void> {
  if (!alertId) return;
  const nowIso = new Date().toISOString();
  const tasks: Promise<unknown>[] = [
    apiJson('/api/live-control/ack-alert', {
      method: 'POST',
      body: JSON.stringify({ alertId }),
    }).catch(() => undefined),
  ];

  if (firebaseAuth.currentUser && firebaseAuth.currentUser.uid === uid) {
    tasks.push(
      updateDoc(doc(firestoreDb, 'user_controls', uid), {
        ...(scope === 'global'
          ? { globalAlertAckId: alertId, globalAlertAckAt: nowIso }
          : { alertAckId: alertId, alertAckAt: nowIso }),
        updatedAt: serverTimestamp(),
      })
        .then(() => {
          recordFirestoreWrite(1);
        })
        .catch(() => undefined)
    );
  }
  await Promise.all(tasks);
}

export interface MyGameGoalProgressResponse {
  ok: boolean;
  dateKey: string;
  goal: UserGameGoalConfig;
  progress: UserDailyGameGoalProgress;
  evaluation: UserGameGoalEvaluation;
}

export async function fetchMyGameGoalProgress(): Promise<MyGameGoalProgressResponse> {
  return apiJson<MyGameGoalProgressResponse>('/api/live-control/game-goal-progress');
}

export interface ClaimGameGoalRewardResponse {
  ok: boolean;
  alreadyClaimed: boolean;
  coinsAwarded: number;
  balanceAfter: number;
  wallet?: { coins: number; xp: number; updatedAt?: string };
  capNoticeTh?: string | null;
  progress: UserDailyGameGoalProgress;
  evaluation: UserGameGoalEvaluation;
}

export async function claimMyGameGoalReward(): Promise<ClaimGameGoalRewardResponse> {
  const res = await apiJson<ClaimGameGoalRewardResponse>('/api/live-control/claim-game-goal-reward', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (typeof window !== 'undefined' && res.wallet) {
    window.dispatchEvent(
      new CustomEvent('smart-m1:wallet-updated', {
        detail: { wallet: res.wallet, grantedCoins: res.coinsAwarded, kind: 'goal-reward' },
      })
    );
  }
  return res;
}

/* ==================== ADMIN API + FIRESTORE DUAL-SYNC ==================== */

export interface AdminUserControlsOverview {
  controls: Record<string, UserControlRecord>;
  globalControl: GlobalLiveControlRecord;
  todayProgressByUid: Record<string, UserDailyGameGoalProgress>;
  onlineUserIds: string[];
}

export async function adminFetchAllUserControls(): Promise<AdminUserControlsOverview> {
  const controls: Record<string, UserControlRecord> = {};
  let globalControl: GlobalLiveControlRecord = { ...DEFAULT_GLOBAL_LIVE_CONTROL };
  let todayProgressByUid: Record<string, UserDailyGameGoalProgress> = {};
  let onlineUserIds: string[] = [];

  try {
    const apiRes = await apiJson<{
      controls: Record<string, UserControlRecord>;
      globalControl: GlobalLiveControlRecord;
      todayProgressByUid?: Record<string, UserDailyGameGoalProgress>;
      onlineUserIds: string[];
    }>('/api/admin/user-controls');
    if (apiRes.controls) {
      for (const [uid, rec] of Object.entries(apiRes.controls)) {
        controls[uid] = normalizeUserControlRecord(uid, rec);
      }
    }
    if (apiRes.globalControl) {
      globalControl = normalizeGlobalLiveControl(apiRes.globalControl);
    }
    if (apiRes.todayProgressByUid && typeof apiRes.todayProgressByUid === 'object') {
      todayProgressByUid = apiRes.todayProgressByUid;
    }
    onlineUserIds = Array.isArray(apiRes.onlineUserIds) ? apiRes.onlineUserIds : [];
  } catch {
    // Fallback to Firestore below
  }

  if (firebaseAuth.currentUser) {
    try {
      const [colSnap, globalSnap] = await Promise.all([
        getDocs(query(collection(firestoreDb, 'user_controls'), limit(200))),
        getDoc(doc(firestoreDb, 'system_config', 'live_control')),
      ]);
      recordFirestoreRead(colSnap.size + 1);
      colSnap.forEach((docSnap: { id: string; data: () => unknown }) => {
        const fsRec = normalizeFirestoreUserControl(docSnap.id, docSnap.data() as Record<string, unknown>);
        controls[docSnap.id] = pickFresherUserControl(controls[docSnap.id] ?? null, fsRec);
      });
      if (globalSnap.exists()) {
        const fsGlobal = normalizeFirestoreGlobalControl(globalSnap.data() as Record<string, unknown>);
        globalControl = pickFresherGlobalControl(globalControl, fsGlobal);
      }
    } catch {
      // Keep API results
    }
  }

  return { controls, globalControl, todayProgressByUid, onlineUserIds };
}

export interface AdminUpdateUserControlPatch {
  lockScope?: UserLockScope;
  lockReason?: string;
  useCustomGameAccess?: boolean;
  gameArenaEnabled?: boolean;
  allowedGameModes?: EnabledGameModesMap;
  gameGoal?: UserGameGoalConfig;
  triggerForceCloseGame?: boolean;
  forceCloseReason?: string;
  sendAlert?: {
    title: string;
    body: string;
    severity: UserAlertSeverity;
  };
  clearAlert?: boolean;
}

export async function adminUpdateUserControl(
  targetUid: string,
  patch: AdminUpdateUserControlPatch
): Promise<{ userControl: UserControlRecord; deliveredLive: boolean }> {
  const apiRes = await apiJson<{
    ok: boolean;
    userControl: UserControlRecord;
    deliveredLive: boolean;
  }>(`/api/admin/user-controls/${encodeURIComponent(targetUid)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

  const saved = normalizeUserControlRecord(targetUid, apiRes.userControl);

  // Dual-write to Firestore so cross-device / multi-instance clients receive instant onSnapshot push
  if (firebaseAuth.currentUser) {
    try {
      const fbUid = firebaseAuth.currentUser.uid;
      await setDoc(doc(firestoreDb, 'user_controls', targetUid), {
        uid: saved.uid,
        lockScope: saved.lockScope,
        lockReason: saved.lockReason,
        lockedByUid: saved.lockedByUid,
        lockedAt: saved.lockedAt,
        useCustomGameAccess: saved.useCustomGameAccess,
        gameArenaEnabled: saved.gameArenaEnabled,
        allowedGameModes: saved.allowedGameModes,
        gameGoal: saved.gameGoal,
        forceCloseGameSeq: saved.forceCloseGameSeq,
        forceCloseReason: saved.forceCloseReason,
        activeAlertId: saved.activeAlertId,
        activeAlertTitle: saved.activeAlertTitle,
        activeAlertBody: saved.activeAlertBody,
        activeAlertSeverity: saved.activeAlertSeverity,
        activeAlertSentAt: saved.activeAlertSentAt,
        activeAlertSentByName: saved.activeAlertSentByName,
        alertAckId: saved.alertAckId,
        alertAckAt: saved.alertAckAt,
        updatedByUid: fbUid,
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite(1);
    } catch (err) {
      console.warn('[live-control] Firestore user_controls mirror failed:', err);
    }
  }

  return {
    userControl: saved,
    deliveredLive: Boolean(apiRes.deliveredLive),
  };
}

export interface AdminUpdateGlobalControlPatch {
  systemLocked?: boolean;
  systemLockReason?: string;
  triggerForceCloseAllGames?: boolean;
  forceCloseAllReason?: string;
  globalGameKillSwitch?: boolean;
  globalGameKillReason?: string;
  mathFoundationMandatory?: boolean;
  mathFoundationMessageTh?: string;
  englishFoundationMandatory?: boolean;
  englishFoundationMessageTh?: string;
  scienceFoundationMandatory?: boolean;
  scienceFoundationMessageTh?: string;
  sendGlobalAlert?: {
    title: string;
    body: string;
    severity: UserAlertSeverity;
  };
  clearGlobalAlert?: boolean;
  triggerForceRefresh?: boolean;
  forceRefreshMode?: ForceRefreshMode;
  forceRefreshReason?: string;
}

export async function adminUpdateGlobalLiveControl(
  patch: AdminUpdateGlobalControlPatch
): Promise<{ globalControl: GlobalLiveControlRecord; connectedUsersCount: number }> {
  const apiRes = await apiJson<{
    ok: boolean;
    globalControl: GlobalLiveControlRecord;
    connectedUsersCount: number;
  }>('/api/admin/user-controls/global', {
    method: 'POST',
    body: JSON.stringify(patch),
  });

  const saved = normalizeGlobalLiveControl(apiRes.globalControl);

  if (firebaseAuth.currentUser) {
    try {
      const fbUid = firebaseAuth.currentUser.uid;
      await setDoc(doc(firestoreDb, 'system_config', 'live_control'), {
        systemLocked: saved.systemLocked,
        systemLockReason: saved.systemLockReason,
        systemLockedAt: saved.systemLockedAt,
        systemLockedByName: saved.systemLockedByName,
        forceCloseAllGamesSeq: saved.forceCloseAllGamesSeq,
        forceCloseAllReason: saved.forceCloseAllReason,
        globalGameKillSwitch: saved.globalGameKillSwitch,
        globalGameKillReason: saved.globalGameKillReason,
        mathFoundationMandatory: saved.mathFoundationMandatory,
        mathFoundationMessageTh: saved.mathFoundationMessageTh,
        englishFoundationMandatory: saved.englishFoundationMandatory,
        englishFoundationMessageTh: saved.englishFoundationMessageTh,
        scienceFoundationMandatory: saved.scienceFoundationMandatory,
        scienceFoundationMessageTh: saved.scienceFoundationMessageTh,
        globalAlertId: saved.globalAlertId,
        globalAlertTitle: saved.globalAlertTitle,
        globalAlertBody: saved.globalAlertBody,
        globalAlertSeverity: saved.globalAlertSeverity,
        globalAlertSentAt: saved.globalAlertSentAt,
        globalAlertSentByName: saved.globalAlertSentByName,
        forceRefreshSeq: saved.forceRefreshSeq,
        forceRefreshMode: saved.forceRefreshMode,
        forceRefreshReason: saved.forceRefreshReason,
        forceRefreshTriggeredAt: saved.forceRefreshTriggeredAt,
        forceRefreshByName: saved.forceRefreshByName,
        updatedByUid: fbUid,
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite(1);
    } catch (err) {
      console.warn('[live-control] Firestore live_control mirror failed:', err);
    }
  }

  return {
    globalControl: saved,
    connectedUsersCount: Number(apiRes.connectedUsersCount || 0),
  };
}

/* ==================== SECONDARY ADMIN PERMISSIONS API ==================== */

export interface MyAdminPermissionsResponse {
  ok: boolean;
  uid: string;
  role: string;
  adminLabel: string;
  permissions: SecondaryAdminPermissions;
}

export async function fetchMyAdminPermissions(): Promise<MyAdminPermissionsResponse> {
  const res = await apiJson<MyAdminPermissionsResponse>('/api/admin/secondary-admins/me');
  return {
    ...res,
    adminLabel: sanitizeAdminLabel(res.adminLabel),
    permissions: normalizeSecondaryAdminPermissions(
      res.permissions,
      DEFAULT_SECONDARY_ADMIN_PERMISSIONS
    ),
  };
}

export async function adminListSecondaryAdminPermissions(): Promise<
  Record<string, SecondaryAdminRecord>
> {
  const records: Record<string, SecondaryAdminRecord> = {};
  try {
    const res = await apiJson<{ ok: boolean; records: Record<string, SecondaryAdminRecord> }>(
      '/api/admin/secondary-admins'
    );
    if (res.records && typeof res.records === 'object') {
      for (const [uid, rec] of Object.entries(res.records)) {
        records[uid] = {
          uid,
          adminLabel: sanitizeAdminLabel(rec.adminLabel),
          permissions: normalizeSecondaryAdminPermissions(
            rec.permissions,
            DEFAULT_SECONDARY_ADMIN_PERMISSIONS
          ),
          updatedByUid: String(rec.updatedByUid || ''),
          updatedAt: String(rec.updatedAt || ''),
        };
      }
    }
  } catch {
    // Fallback to Firestore /admins below
  }

  if (firebaseAuth.currentUser) {
    try {
      const snap = await getDocs(query(collection(firestoreDb, 'admins'), limit(100)));
      recordFirestoreRead(Math.max(1, snap.size));
      snap.forEach((docSnap: { id: string; data: () => unknown }) => {
        const d = docSnap.data() as Record<string, unknown>;
        if (!records[docSnap.id] && (d.adminLabel || d.permissions)) {
          records[docSnap.id] = {
            uid: docSnap.id,
            adminLabel: sanitizeAdminLabel(d.adminLabel),
            permissions: normalizeSecondaryAdminPermissions(
              d.permissions,
              DEFAULT_SECONDARY_ADMIN_PERMISSIONS
            ),
            updatedByUid: typeof d.grantedBy === 'string' ? d.grantedBy : '',
            updatedAt: '',
          };
        }
      });
    } catch {
      // Non-fatal (e.g. non-SUPER_ADMIN cannot list /admins)
    }
  }

  return records;
}

export async function adminUpdateSecondaryAdminPermissions(
  targetUid: string,
  payload: {
    adminLabel?: string;
    permissions: Partial<SecondaryAdminPermissions>;
  }
): Promise<{ ok: boolean; record: SecondaryAdminRecord }> {
  const apiRes = await apiJson<{ ok: boolean; record: SecondaryAdminRecord }>(
    `/api/admin/secondary-admins/${encodeURIComponent(targetUid)}/permissions`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );

  // Mirror label & permissions onto Firestore /admins/{targetUid} for cross-deploy persistence
  if (firebaseAuth.currentUser && firebaseAuth.currentUser.uid !== targetUid) {
    try {
      await updateDoc(doc(firestoreDb, 'admins', targetUid), {
        adminLabel: apiRes.record.adminLabel,
        permissions: apiRes.record.permissions,
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite(1);
    } catch (err) {
      console.warn('[secondary-admin] Firestore /admins mirror failed:', err);
    }
  }

  return apiRes;
}
