import crypto from 'node:crypto';
import type http from 'node:http';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, WebSocket } from 'ws';
import type { DbUserRow } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import { evaluateAccessGate, getBangkokClockInfo, getStudentGradeRecord, getSystemSettings, recordAntiSpeedAlert } from './governanceService.ts';
import { getCurfewStatus } from './curfewService.ts';
import { getGlobalLiveControlFromDb, getUserControlFromDb } from './userControlRoutes.ts';
import { resolveEffectiveGameAccess } from '../src/lib/userControlTypes.ts';
import {
  canUseCrossGradeInvite,
  crossGradeHandicapFor,
  crossGradePairRewardFactor,
  normalizeDuelGrade,
  resolveCrossGradeOutcome,
  scoreCrossGradeAnswer,
} from '../src/lib/crossGradeDuel.ts';
import type { DuelGradeLevel } from '../src/lib/crossGradeDuel.ts';
import { grantServerReward } from './economyService.ts';
import {
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  recordStudentSeenQuestions,
  selectQuestionsWithShortfallAnalysis,
  shuffleChoicesForDelivery,
  toSanitizedPublicQuestion,
} from './secureQuestionStore.ts';
import type { ProtectedQuestion, Question, SubjectKey } from '../src/types/exam.ts';

export type MultiplayerMode = 'pvp_1v1' | 'cross_grade_duel' | 'classroom_tournament' | 'team_2v2' | 'ai_boss_coop';
export type AiBossTier = 'trainee' | 'fighter' | 'mage' | 'legend';

export const AI_BOSS_TIERS: Record<
  AiBossTier,
  { labelTh: string; maxHp: number; accuracyPct: number; minMs: number; maxMs: number; rewardCoins: number; rewardXp: number }
> = {
  trainee: { labelTh: 'ระดับ 1: ฝึกหัด', maxHp: 600, accuracyPct: 55, minMs: 4500, maxMs: 11000, rewardCoins: 45, rewardXp: 70 },
  fighter: { labelTh: 'ระดับ 2: นักสู้', maxHp: 900, accuracyPct: 72, minMs: 3200, maxMs: 8500, rewardCoins: 70, rewardXp: 105 },
  mage: { labelTh: 'ระดับ 3: จอมเวท', maxHp: 1200, accuracyPct: 84, minMs: 2400, maxMs: 6500, rewardCoins: 95, rewardXp: 140 },
  legend: { labelTh: 'ระดับ 4: ตำนาน', maxHp: 1600, accuracyPct: 92, minMs: 1800, maxMs: 5000, rewardCoins: 120, rewardXp: 175 },
};

const QUESTION_DURATION_MS = 20_000;

interface RoomPlayer {
  userId: string;
  displayName: string;
  role: string;
  gradeLevel: DuelGradeLevel;
  ready: boolean;
  hearts: number;
  maxHearts: number;
  basePoints: number;
  durationMs: number;
  integrityWarnings: number;
  tabSwitchWarnings: number;
  rapidClickWarnings: number;
  integrityCancelled: boolean;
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

interface ActiveMultiplayerRoom {
  code: string;
  mode: MultiplayerMode;
  hostUserId: string;
  subject: SubjectKey | 'all';
  gradeLevel: 'P4' | 'P5' | 'P6';
  aiTier?: AiBossTier;
  bossHp: number;
  bossMaxHp: number;
  maxPlayers: number;
  status: 'lobby' | 'playing' | 'finished';
  questionIds: string[];
  questionIdsByPlayer: Map<string, string[]>;
  choiceOrdersByPlayer: Map<string, Map<string, [number, number, number, number]>>;
  requestedQuestionCount: number;
  winnerUserId: string | null;
  isDraw: boolean;
  finishReason: string | null;
  currentIndex: number;
  questionStartedAtMs: number;
  questionDurationMs: number;
  players: Map<string, RoomPlayer>;
  answersByQuestion: Map<number, Map<string, { selectedIndex: number; isCorrect: boolean; points: number; elapsedMs: number; speedFlagged: boolean }>>;
  createdAt: string;
  updatedAt: string;
  rewardsDistributed: boolean;
}

interface MpRequest extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface MultiplayerRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existingRooms: Map<string, ActiveMultiplayerRoom>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
    }
    if (!existingRooms.has(code)) return code;
  }
  return `R${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export interface MultiplayerHub {
  router: Router;
  attachWebSocketServer: (server: http.Server) => void;
  getRoomCount: () => number;
}

export function createMultiplayerHub(
  db: DatabaseSync,
  options: MultiplayerRouterOptions
): MultiplayerHub {
  const router = express.Router();
  const rooms = new Map<string, ActiveMultiplayerRoom>();
  const wsSubscribersByRoom = new Map<string, Set<WebSocket>>();
  const wsViewerBySocket = new Map<WebSocket, string>();

  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ??
    ((token: string, opts?: { bypassCache?: boolean }) =>
      resolveFirebaseBearerPrincipal(token, {
        ...opts,
        tokenVerifier: options.googleTokenVerifier,
      }));

  /**
   * Resolve a session token (own 3-part Turso token or legacy SQLite
   * session) to an ACTIVE principal, or null. Shared by REST and the
   * WebSocket upgrade so both enforce identical authentication.
   */
  const resolvePrincipalFromToken = async (
    rawToken: string
  ): Promise<VerifiedExamPrincipal | null> => {
    if (!rawToken) return null;
    if (rawToken.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(rawToken);
        return principal.status === 'ACTIVE' ? principal : null;
      } catch {
        return null;
      }
    }
    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;
    if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      return null;
    }
    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as unknown as DbUserRow | undefined;
    if (!userRow || userRow.status !== 'ACTIVE') return null;
    return {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role,
      status: userRow.status,
      authSource: 'sqlite_session',
    };
  };

  const requireVerifiedUser = async (req: MpRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    let rawToken = '';
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      rawToken = cookies[options.sessionCookieName] || '';
    }
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const principal = await resolvePrincipalFromToken(rawToken);
    if (!principal) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    req.verifiedPrincipal = principal;
    return next();
  };

  const isRoomMemberOrAdmin = (
    room: ActiveMultiplayerRoom,
    principal: { id: string; role: string }
  ): boolean =>
    room.players.has(principal.id) ||
    principal.role === 'ADMIN' ||
    principal.role === 'SUPER_ADMIN';

  // Room lifetime: lobby rooms idle for 2h, finished rooms after 30min and
  // playing rooms with no activity for 2h are reaped (with their sockets)
  // so the in-memory map cannot grow forever.
  const ROOM_LOBBY_TTL_MS = 2 * 60 * 60 * 1000;
  const ROOM_FINISHED_TTL_MS = 30 * 60 * 1000;
  const ROOM_PLAYING_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
  const pruneExpiredRooms = () => {
    const nowMs = Date.now();
    for (const room of Array.from(rooms.values())) {
      const createdMs = Date.parse(room.createdAt) || nowMs;
      const updatedMs = Date.parse(room.updatedAt) || createdMs;
      const expired =
        (room.status === 'lobby' && nowMs - updatedMs > ROOM_LOBBY_TTL_MS) ||
        (room.status === 'finished' && nowMs - updatedMs > ROOM_FINISHED_TTL_MS) ||
        (room.status === 'playing' && nowMs - updatedMs > ROOM_PLAYING_IDLE_TTL_MS);
      if (!expired) continue;
      rooms.delete(room.code);
      const subs = wsSubscribersByRoom.get(room.code);
      if (subs) {
        for (const ws of subs) {
          wsViewerBySocket.delete(ws);
          try {
            ws.close(1001, 'Room expired');
          } catch {
            // ignore broken socket
          }
        }
        wsSubscribersByRoom.delete(room.code);
      }
    }
  };
  const roomPruneTimer = setInterval(pruneExpiredRooms, 5 * 60 * 1000);
  roomPruneTimer.unref?.();

  const gradeOfUser = (userId: string): DuelGradeLevel =>
    normalizeDuelGrade(getStudentGradeRecord(db, userId).effectiveGrade);

  const makeRoomPlayer = (params: {
    userId: string;
    displayName: string;
    role?: string;
    team: RoomPlayer['team'];
    gradeLevel: DuelGradeLevel;
    ready?: boolean;
    isBot?: boolean;
  }): RoomPlayer => ({
    userId: params.userId,
    displayName: params.displayName,
    role: params.role ?? 'STUDENT',
    gradeLevel: params.gradeLevel,
    ready: Boolean(params.ready),
    hearts: 3,
    maxHearts: 3,
    basePoints: 100,
    durationMs: QUESTION_DURATION_MS,
    integrityWarnings: 0,
    tabSwitchWarnings: 0,
    rapidClickWarnings: 0,
    integrityCancelled: false,
    team: params.team,
    score: 0,
    correctCount: 0,
    answeredCount: 0,
    speedAlerts: 0,
    isBot: params.isBot,
    joinedAt: new Date().toISOString(),
    answeredCurrentQuestion: false,
  });

  const refreshCrossGradeProfiles = (room: ActiveMultiplayerRoom) => {
    if (room.mode !== 'cross_grade_duel') return;
    const humans = Array.from(room.players.values()).filter((pl) => !pl.isBot);
    for (const player of humans) {
      const opponent = humans.find((pl) => pl.userId !== player.userId);
      const profile = crossGradeHandicapFor(
        player.gradeLevel,
        opponent?.gradeLevel ?? player.gradeLevel
      );
      player.maxHearts = profile.hearts;
      if (room.status === 'lobby') player.hearts = profile.hearts;
      player.basePoints = profile.basePoints;
      player.durationMs = profile.durationMs;
    }
    room.questionDurationMs = Math.max(
      QUESTION_DURATION_MS,
      ...humans.map((pl) => pl.durationMs)
    );
  };

  const checkMultiplayerAccess = (
    principal: VerifiedExamPrincipal,
    mode: MultiplayerMode
  ): { allowed: boolean; status: number; error: string; gradeLevel: DuelGradeLevel } => {
    const gate = evaluateAccessGate(db, {
      userId: principal.id,
      role: principal.role,
      targetAction: 'multiplayer',
    });
    const gradeLevel = normalizeDuelGrade(gate.grade.effectiveGrade);
    if (!gate.allowed) {
      return {
        allowed: false,
        status: 403,
        error: gate.messageTh || 'ไม่สามารถเข้าห้องแข่งขันได้ในขณะนี้',
        gradeLevel,
      };
    }
    const userControl = getUserControlFromDb(db, principal.id);
    const globalControl = getGlobalLiveControlFromDb(db);
    const settings = gate.settings;
    if (mode === 'cross_grade_duel') {
      const allowed = canUseCrossGradeInvite({
        role: principal.role,
        globalMultiplayerEnabled: Boolean(settings.enabledGameModes.multiplayer),
        systemLocked: globalControl.systemLocked,
        globalGameKillSwitch: globalControl.globalGameKillSwitch,
        userLockScope: userControl.lockScope,
        userGameArenaEnabled: userControl.gameArenaEnabled,
        userCustomAccess: userControl.useCustomGameAccess,
        userCustomMultiplayerEnabled: userControl.allowedGameModes.multiplayer,
        gradeArenaEnabled: settings.gradeGamePolicies[gradeLevel]?.enabled !== false,
      });
      return {
        allowed,
        status: 403,
        error: allowed
          ? ''
          : 'ผู้ดูแลระบบปิดดวลสดทั้งระบบ ปิดลานเกม หรือปิดสิทธิ์บัญชีนี้ จึงเข้าห้องดวลข้ามชั้นไม่ได้',
        gradeLevel,
      };
    }
    const effective = resolveEffectiveGameAccess({
      role: principal.role,
      globalModes: settings.enabledGameModes,
      userControl,
      globalControl,
      gradeLevel,
      gradeGamePolicies: settings.gradeGamePolicies,
    });
    const allowed = Boolean(effective.gameArenaAllowed && effective.enabledModes.multiplayer);
    return {
      allowed,
      status: 403,
      error: allowed
        ? ''
        : effective.blockReasonTh || 'ผู้ดูแลระบบปิดโหมดดวลสดสำหรับชั้นหรือบัญชีนี้',
      gradeLevel,
    };
  };

  const getQuestionForRoom = (
    room: ActiveMultiplayerRoom,
    index: number,
    viewerUserId?: string
  ): ProtectedQuestion | undefined => {
    const perPlayerIds = viewerUserId ? room.questionIdsByPlayer.get(viewerUserId) : undefined;
    const qId = perPlayerIds?.[index] ?? (room.mode === 'cross_grade_duel' ? undefined : room.questionIds[index]);
    if (!qId) return undefined;
    return getProtectedQuestionsByIds(db, [qId]).get(qId);
  };

  const choiceOrderFor = (
    room: ActiveMultiplayerRoom,
    viewerUserId: string | undefined,
    q: ProtectedQuestion
  ): [number, number, number, number] => {
    const key = viewerUserId || room.hostUserId;
    let byQuestion = room.choiceOrdersByPlayer.get(key);
    if (!byQuestion) {
      byQuestion = new Map();
      room.choiceOrdersByPlayer.set(key, byQuestion);
    }
    let order = byQuestion.get(q.id);
    if (!order) {
      order = shuffleChoicesForDelivery(q.choices, q.correctIndex).choiceOrder;
      byQuestion.set(q.id, order);
    }
    return order;
  };

  const serializeRoomForViewer = (room: ActiveMultiplayerRoom, viewerUserId?: string) => {
    const nowMs = Date.now();
    const playersArr = Array.from(room.players.values()).sort((a, b) => b.score - a.score);
    const teamScores = {
      red: playersArr.filter((p) => p.team === 'red').reduce((s, p) => s + p.score, 0),
      blue: playersArr.filter((p) => p.team === 'blue').reduce((s, p) => s + p.score, 0),
    };

    const viewer = viewerUserId ? room.players.get(viewerUserId) : undefined;
    let currentQuestion: Question | null = null;
    let timeRemainingMs = 0;
    if (room.status === 'playing' && room.currentIndex < room.questionIds.length) {
      const q = getQuestionForRoom(room, room.currentIndex, viewerUserId);
      if (q) {
        // Strictly sanitized: ZERO correctIndex, ZERO explanation, ZERO hints before answer.
        // Cross-grade rooms resolve the question for the authenticated viewer only,
        // so each child receives own-grade questions and never the opponent's set.
        const sanitized = toSanitizedPublicQuestion(q);
        const order = choiceOrderFor(room, viewerUserId, q);
        currentQuestion = {
          ...sanitized,
          choices: order.map((i) => sanitized.choices[i] ?? ''),
        };
      }
      const viewerDurationMs = viewer?.durationMs ?? room.questionDurationMs;
      timeRemainingMs = Math.max(0, viewerDurationMs - (nowMs - room.questionStartedAtMs));
    }

    return {
      code: room.code,
      mode: room.mode,
      hostUserId: room.hostUserId,
      subject: room.subject,
      gradeLevel: room.gradeLevel,
      aiTier: room.aiTier ?? null,
      aiTierInfo: room.aiTier ? AI_BOSS_TIERS[room.aiTier] : null,
      bossHp: room.bossHp,
      bossMaxHp: room.bossMaxHp,
      maxPlayers: room.maxPlayers,
      status: room.status,
      currentIndex: room.currentIndex,
      totalQuestions: room.mode === 'cross_grade_duel' && room.status === 'lobby'
        ? room.requestedQuestionCount
        : room.questionIds.length,
      timeRemainingMs,
      questionDurationMs: viewer?.durationMs ?? room.questionDurationMs,
      viewerGradeLevel: viewer?.gradeLevel ?? null,
      isCrossGradeDuel: room.mode === 'cross_grade_duel',
      winnerUserId: room.winnerUserId,
      isDraw: room.isDraw,
      finishReason: room.finishReason,
      handicapSummaryTh: room.mode === 'cross_grade_duel'
        ? Array.from(room.players.values())
            .filter((pl) => !pl.isBot)
            .map((pl) => {
              const opponent = Array.from(room.players.values()).find(
                (other) => !other.isBot && other.userId !== pl.userId
              );
              return `${pl.displayName}: ${crossGradeHandicapFor(pl.gradeLevel, opponent?.gradeLevel ?? pl.gradeLevel).summaryTh}`;
            })
        : [],
      currentQuestion,
      players: playersArr,
      podiumTop3: room.status === 'finished' ? playersArr.slice(0, 3) : [],
      teamScores,
      viewerAnsweredCurrent: Boolean(viewer?.answeredCurrentQuestion),
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  };

  const broadcastRoomState = (room: ActiveMultiplayerRoom) => {
    const subs = wsSubscribersByRoom.get(room.code);
    if (!subs || subs.size === 0) return;
    for (const ws of subs) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          // Personalized per authenticated viewer: cross-grade questions differ by child.
          ws.send(JSON.stringify({
            type: 'room:state',
            room: serializeRoomForViewer(room, wsViewerBySocket.get(ws)),
          }));
        } catch {
          // ignore broken socket
        }
      }
    }
  };

  const finalizeRoomAndDistributeRewards = (room: ActiveMultiplayerRoom) => {
    if (room.rewardsDistributed) return;
    room.status = 'finished';
    room.rewardsDistributed = true;
    room.updatedAt = new Date().toISOString();

    const humans = Array.from(room.players.values()).filter((p) => !p.isBot);
    if (room.mode === 'cross_grade_duel') {
      const outcome = resolveCrossGradeOutcome(humans);
      room.winnerUserId = outcome.winnerUserId;
      room.isDraw = outcome.isDraw;
      room.finishReason = outcome.finishReason;
    }
    const ranked = [...humans].sort((a, b) => b.score - a.score);

    const redScore = Array.from(room.players.values())
      .filter((p) => p.team === 'red')
      .reduce((s, p) => s + p.score, 0);
    const blueScore = Array.from(room.players.values())
      .filter((p) => p.team === 'blue')
      .reduce((s, p) => s + p.score, 0);

    const nowIso = new Date().toISOString();
    const totalRoomActiveSec = Math.max(
      15,
      Math.round((Date.now() - Date.parse(room.createdAt)) / 1000)
    );

    ranked.forEach((player, rankIdx) => {
      const isWinner =
        room.mode === 'cross_grade_duel'
          ? room.winnerUserId === player.userId
          : room.mode === 'team_2v2'
          ? (player.team === 'red' && redScore >= blueScore) ||
            (player.team === 'blue' && blueScore > redScore)
          : room.mode === 'ai_boss_coop'
            ? room.bossHp <= 0 || player.correctCount >= Math.ceil(room.questionIds.length * 0.6)
            : rankIdx === 0;

      const opponent = humans.find((pl) => pl.userId !== player.userId);
      let pairRewardFactor = 1;
      if (room.mode === 'cross_grade_duel' && opponent) {
        const clock = getBangkokClockInfo();
        const startIso = new Date(`${clock.bangkokDate}T00:00:00.000+07:00`).toISOString();
        const endIso = new Date(Date.parse(startIso) + 24 * 60 * 60 * 1000).toISOString();
        const pairMarker = `cross_pair:${[player.userId, opponent.userId].sort().join(':')}`;
        const prior = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM user_coin_ledger
             WHERE user_id = ? AND source_type = 'cross_grade_duel'
               AND instr(detail, ?) > 0 AND created_at >= ? AND created_at < ?`
          )
          .get(player.userId, pairMarker, startIso, endIso) as { cnt: number } | undefined;
        pairRewardFactor = crossGradePairRewardFactor(Number(prior?.cnt ?? 0));
      }
      player.rewardFactor = pairRewardFactor;

      const rawBaseCoins =
        room.mode === 'cross_grade_duel'
          ? player.integrityCancelled
            ? 0
            : Math.min(
                70,
                (isWinner ? 45 : room.isDraw ? 30 : 20) + player.correctCount * (isWinner ? 4 : 3)
              )
          : room.mode === 'ai_boss_coop' && room.aiTier
            ? Math.round(AI_BOSS_TIERS[room.aiTier].rewardCoins * (isWinner ? 1 : 0.45))
            : Math.min(110, 20 + player.correctCount * 7 + (isWinner ? 25 : 5));
      const baseCoins = Math.floor(rawBaseCoins * pairRewardFactor);
      // Cross-grade duel per-run cap is 70 coins / 100 XP (economyService
      // MODE_REWARD_CAPS). Cap here so the requested XP never shows 102
      // and then silently grants 100.
      const baseXp =
        room.mode === 'cross_grade_duel'
          ? Math.min(100, Math.floor(Math.round(rawBaseCoins * 1.45) * pairRewardFactor))
          : Math.floor(Math.round(rawBaseCoins * 1.45) * pairRewardFactor);

      const grant = grantServerReward(db, {
        userId: player.userId,
        displayName: player.displayName,
        idempotencyKey: `mp_finish:${room.code}:${player.userId}`,
        sourceType: room.mode,
        sourceLabel: room.mode === 'cross_grade_duel'
          ? `ดวลข้ามชั้นแต้มต่อ (ห้อง ${room.code})`
          : `จบการแข่งขัน ${room.mode} (ห้อง ${room.code})`,
        requestedCoins: baseCoins,
        requestedXp: baseXp,
        detail: room.mode === 'cross_grade_duel' && opponent
          ? `cross_pair:${[player.userId, opponent.userId].sort().join(':')} | ${room.isDraw ? 'เสมอ' : isWinner ? 'ชนะ' : 'แพ้'} | ${player.gradeLevel} พบ ${opponent.gradeLevel} | คะแนน ${player.score} | ตอบถูก ${player.correctCount}/${room.questionIds.length} | รางวัลคู่เดิมวันนี้ x${pairRewardFactor}`
          : `อันดับ #${rankIdx + 1} | คะแนน ${player.score} | ตอบถูก ${player.correctCount}/${room.questionIds.length}`,
        relatedRunId: room.code,
        answeredCount: player.answeredCount,
        activeSec: totalRoomActiveSec,
        speedAlerts: player.speedAlerts,
      });
      player.rewardCoinsGranted = grant.grantedCoins;
      player.rewardXpGranted = grant.grantedXp;
      // Surface every reduction with a reason: repeat-pair factor first,
      // then any cap the economy service applied (per-run / mode daily /
      // 600 coins / 900 XP). Granted amounts above are the real amounts.
      const pairNoticeTh =
        room.mode === 'cross_grade_duel' && pairRewardFactor < 1
          ? pairRewardFactor === 0
            ? 'ดวลคู่เดิมวันนี้ นัดที่ 4 เป็นต้นไป: เล่นเพื่อสนุก ไม่มีเหรียญและ XP'
            : `ดวลคู่เดิมวันนี้: รางวัลลดเหลือ ${Math.round(pairRewardFactor * 100)}% (นัดที่ 2 เหลือ 50% · นัดที่ 3 เหลือ 25%)`
          : null;
      player.rewardCappedReason =
        pairRewardFactor < 1 && room.mode === 'cross_grade_duel'
          ? `CROSS_PAIR_REPEAT_${Math.round(pairRewardFactor * 100)}PCT`
          : grant.cappedReason;
      player.rewardCapNoticeTh = [pairNoticeTh, grant.capNoticeTh]
        .filter(Boolean)
        .join(' · ') || null;

      // Update multiplayer leaderboard
      db.prepare(`
        INSERT INTO multiplayer_leaderboard (
          user_id, display_name, pvp_wins, pvp_losses, pvp_points, tournament_wins, boss_clears, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          display_name = excluded.display_name,
          pvp_wins = multiplayer_leaderboard.pvp_wins + excluded.pvp_wins,
          pvp_losses = multiplayer_leaderboard.pvp_losses + excluded.pvp_losses,
          pvp_points = multiplayer_leaderboard.pvp_points + excluded.pvp_points,
          tournament_wins = multiplayer_leaderboard.tournament_wins + excluded.tournament_wins,
          boss_clears = multiplayer_leaderboard.boss_clears + excluded.boss_clears,
          updated_at = excluded.updated_at
      `).run(
        player.userId,
        player.displayName,
        (room.mode === 'pvp_1v1' || room.mode === 'cross_grade_duel') && isWinner ? 1 : 0,
        (room.mode === 'pvp_1v1' || (room.mode === 'cross_grade_duel' && !room.isDraw)) && !isWinner ? 1 : 0,
        player.score,
        room.mode === 'classroom_tournament' && rankIdx === 0 ? 1 : 0,
        room.mode === 'ai_boss_coop' && isWinner ? 1 : 0,
        nowIso
      );
    });

    broadcastRoomState(room);
  };

  const advanceRoomQuestion = (room: ActiveMultiplayerRoom) => {
    if (room.status !== 'playing') return;
    // Cross-grade timeout: an unanswered child loses one heart when the
    // question closes. Hosts cannot force this early (see /next guard).
    if (room.mode === 'cross_grade_duel') {
      let qAnswers = room.answersByQuestion.get(room.currentIndex);
      if (!qAnswers) {
        qAnswers = new Map();
        room.answersByQuestion.set(room.currentIndex, qAnswers);
      }
      for (const player of room.players.values()) {
        if (!player.isBot && !player.answeredCurrentQuestion && !player.integrityCancelled) {
          player.hearts = Math.max(0, player.hearts - 1);
          player.answeredCurrentQuestion = true;
          player.answeredCount += 1;
          player.lastAnswerCorrect = false;
          player.lastPointsDelta = 0;
          qAnswers.set(player.userId, {
            selectedIndex: -1,
            isCorrect: false,
            points: 0,
            elapsedMs: player.durationMs,
            speedFlagged: false,
          });
        }
      }
      const humans = Array.from(room.players.values()).filter((pl) => !pl.isBot);
      if (humans.some((pl) => pl.hearts <= 0 || pl.integrityCancelled)) {
        finalizeRoomAndDistributeRewards(room);
        return;
      }
    }
    // Simulate bot/AI Boss score progression on current question before advancing
    for (const player of room.players.values()) {
      if (player.isBot && !player.answeredCurrentQuestion && room.aiTier) {
        const tier = AI_BOSS_TIERS[room.aiTier];
        const botCorrect = crypto.randomInt(1, 101) <= tier.accuracyPct;
        const botElapsed = crypto.randomInt(tier.minMs, tier.maxMs);
        const speedBonus = botCorrect
          ? Math.max(0, Math.round(((room.questionDurationMs - botElapsed) / room.questionDurationMs) * 50))
          : 0;
        const pts = botCorrect ? 100 + speedBonus : 0;
        player.answeredCurrentQuestion = true;
        player.answeredCount += 1;
        if (botCorrect) player.correctCount += 1;
        player.score += pts;
      }
    }

    const nextIdx = room.currentIndex + 1;
    if (nextIdx >= room.questionIds.length || (room.mode === 'ai_boss_coop' && room.bossHp <= 0)) {
      finalizeRoomAndDistributeRewards(room);
      return;
    }

    room.currentIndex = nextIdx;
    room.questionStartedAtMs = Date.now();
    room.updatedAt = new Date().toISOString();
    for (const player of room.players.values()) {
      player.answeredCurrentQuestion = false;
      player.lastAnswerCorrect = null;
      player.lastPointsDelta = 0;
    }
    broadcastRoomState(room);
  };

  /* ==================== MULTIPLAYER REST ENDPOINTS ==================== */

  router.get('/multiplayer/leaderboard', requireVerifiedUser, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM multiplayer_leaderboard ORDER BY pvp_points DESC, pvp_wins DESC LIMIT 20')
      .all() as Array<Record<string, unknown>>;
    res.json({
      leaderboard: rows.map((r, idx) => ({
        rank: idx + 1,
        userId: String(r.user_id),
        displayName: String(r.display_name),
        pvpWins: Number(r.pvp_wins),
        pvpLosses: Number(r.pvp_losses),
        pvpPoints: Number(r.pvp_points),
        tournamentWins: Number(r.tournament_wins),
        bossClears: Number(r.boss_clears),
      })),
    });
  });

  router.get('/multiplayer/rooms', requireVerifiedUser, (req: MpRequest, res) => {
    pruneExpiredRooms();
    // Only rooms the caller already belongs to: listing other people's
    // room codes turned the 6-char code into a public directory.
    const mine = Array.from(rooms.values())
      .filter((r) => r.status !== 'finished' && r.players.has(req.verifiedPrincipal!.id))
      .slice(0, 20)
      .map((r) => ({
        code: r.code,
        mode: r.mode,
        subject: r.subject,
        gradeLevel: r.gradeLevel,
        status: r.status,
        playerCount: r.players.size,
        maxPlayers: r.maxPlayers,
        aiTier: r.aiTier ?? null,
        createdAt: r.createdAt,
      }));
    res.json({ rooms: mine });
  });

  router.post('/multiplayer/rooms', requireVerifiedUser, (req: MpRequest, res) => {
    pruneExpiredRooms();
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      mode?: MultiplayerMode;
      subject?: SubjectKey | 'all';
      questionCount?: number;
      aiTier?: AiBossTier;
    };
    const mode: MultiplayerMode =
      body.mode === 'cross_grade_duel' ||
      body.mode === 'classroom_tournament' ||
      body.mode === 'team_2v2' ||
      body.mode === 'ai_boss_coop'
        ? body.mode
        : 'pvp_1v1';
    const access = checkMultiplayerAccess(p, mode);
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    const subject = (body.subject || 'all') as SubjectKey | 'all';
    // Math.min/max propagate NaN, so a non-numeric questionCount used to
    // poison requestedQuestionCount and question selection. Fall back to
    // the default 10 for NaN/Infinity/non-numeric input before clamping.
    const rawQuestionCount = Number(body.questionCount ?? 10);
    const count = Math.min(
      20,
      Math.max(5, Number.isFinite(rawQuestionCount) ? rawQuestionCount : 10)
    );
    const grade = { effectiveGrade: access.gradeLevel };
    const aiTier: AiBossTier | undefined =
      mode === 'ai_boss_coop'
        ? body.aiTier && body.aiTier in AI_BOSS_TIERS
          ? body.aiTier
          : 'trainee'
        : undefined;

    // Cross-grade questions are selected at start, once both grades are known,
    // so each child gets an own-grade set. Other modes keep the shared set.
    const selected: Array<{ id: string }> = mode === 'cross_grade_duel'
      ? []
      : selectQuestionsWithShortfallAnalysis(db, {
          mode: 'practice',
          subject,
          gradeLevel: grade.effectiveGrade,
          count,
          seenQuestionIds: new Set(getStudentQuestionExposureMap(db, p.id).keys()),
          exposureMap: getStudentQuestionExposureMap(db, p.id),
          shortfallResolution: 'include_review_repeats',
          usageTier: 'practice',
        }).selected;
    if (mode !== 'cross_grade_duel' && selected.length === 0) {
      return res.status(404).json({ error: 'ไม่พบข้อสอบสำหรับสร้างห้องแข่งขัน' });
    }

    const code = generateRoomCode(rooms);
    const maxPlayers =
      mode === 'classroom_tournament' ? 30 : mode === 'team_2v2' ? 4 : mode === 'ai_boss_coop' ? 4 : 2;
    const bossMaxHp = aiTier ? AI_BOSS_TIERS[aiTier].maxHp : 0;
    const nowIso = new Date().toISOString();

    const players = new Map<string, RoomPlayer>();
    players.set(p.id, makeRoomPlayer({
      userId: p.id,
      displayName: p.displayName,
      role: p.role,
      team: mode === 'team_2v2' ? 'red' : 'solo',
      gradeLevel: grade.effectiveGrade,
      ready: true,
    }));

    if (mode === 'ai_boss_coop' && aiTier) {
      players.set(`bot_${aiTier}`, makeRoomPlayer({
        userId: `bot_${aiTier}`,
        displayName: `บอส AI (${AI_BOSS_TIERS[aiTier].labelTh})`,
        team: 'blue',
        gradeLevel: grade.effectiveGrade,
        ready: true,
        isBot: true,
      }));
    }

    const room: ActiveMultiplayerRoom = {
      code,
      mode,
      hostUserId: p.id,
      subject,
      gradeLevel: grade.effectiveGrade,
      aiTier,
      bossHp: bossMaxHp,
      bossMaxHp,
      maxPlayers,
      status: 'lobby',
      questionIds: selected.map((q) => q.id),
      questionIdsByPlayer: new Map(),
      choiceOrdersByPlayer: new Map(),
      requestedQuestionCount: count,
      winnerUserId: null,
      isDraw: false,
      finishReason: null,
      currentIndex: 0,
      questionStartedAtMs: 0,
      questionDurationMs: QUESTION_DURATION_MS,
      players,
      answersByQuestion: new Map(),
      createdAt: nowIso,
      updatedAt: nowIso,
      rewardsDistributed: false,
    };

    refreshCrossGradeProfiles(room);
    rooms.set(code, room);
    if (mode !== 'cross_grade_duel') {
      recordStudentSeenQuestions(db, p.id, room.questionIds);
    }
    return res.status(201).json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.post('/multiplayer/rooms/:code/join', requireVerifiedUser, (req: MpRequest, res) => {
    pruneExpiredRooms();
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      return res.status(404).json({ error: 'ไม่พบรหัสห้องแข่งขันนี้' });
    }
    // Entering the invite code is the explicit acceptance path for cross-grade
    // rooms. Regular modes still require the effective multiplayer toggle.
    const access = checkMultiplayerAccess(p, room.mode);
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    if (room.status === 'finished') {
      return res.status(409).json({ error: 'การแข่งขันในห้องนี้จบลงแล้ว' });
    }
    // A player already in the room (e.g. reconnecting after a refresh or
    // dropped socket) may re-enter a playing room and just gets the
    // current room state below — no duplicate player row, no seen-question
    // re-record. Outsiders still cannot join mid-game.
    const alreadyMember = room.players.has(p.id);
    if (room.status === 'playing' && room.mode !== 'classroom_tournament' && !alreadyMember) {
      return res.status(409).json({ error: 'ห้องนี้เริ่มแข่งขันไปแล้ว (เฉพาะ Classroom Tournament เท่านั้นที่เข้ากลางคันได้)' });
    }

    if (!room.players.has(p.id)) {
      const humanPlayers = Array.from(room.players.values()).filter((pl) => !pl.isBot);
      if (humanPlayers.length >= room.maxPlayers) {
        return res.status(409).json({ error: `ห้องเต็มแล้ว (สูงสุด ${room.maxPlayers} คน)` });
      }
      let team: RoomPlayer['team'] = 'solo';
      if (room.mode === 'team_2v2') {
        const redCount = humanPlayers.filter((pl) => pl.team === 'red').length;
        const blueCount = humanPlayers.filter((pl) => pl.team === 'blue').length;
        team = redCount <= blueCount ? 'red' : 'blue';
      }
      room.players.set(p.id, makeRoomPlayer({
        userId: p.id,
        displayName: p.displayName,
        role: p.role,
        team,
        gradeLevel: access.gradeLevel,
        ready: room.mode !== 'cross_grade_duel',
      }));
      refreshCrossGradeProfiles(room);
      room.updatedAt = new Date().toISOString();
      if (room.mode !== 'cross_grade_duel') {
        recordStudentSeenQuestions(db, p.id, room.questionIds);
      }
      broadcastRoomState(room);
    }

    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.post('/multiplayer/rooms/:code/start', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });
    if (room.hostUserId !== p.id && p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'เฉพาะหัวหน้าห้องเท่านั้นที่เริ่มเกมได้' });
    }
    if (room.status !== 'lobby') {
      return res.status(409).json({ error: 'ห้องนี้เริ่มแข่งขันไปแล้ว' });
    }
    const hostAccess = checkMultiplayerAccess(p, room.mode);
    if (!hostAccess.allowed) {
      return res.status(hostAccess.status).json({ error: hostAccess.error });
    }
    if (room.mode === 'cross_grade_duel') {
      const humans = Array.from(room.players.values()).filter((pl) => !pl.isBot);
      if (humans.length !== 2) {
        return res.status(409).json({ error: 'ดวลข้ามชั้นต้องมีผู้เล่น 2 คนก่อนเริ่ม' });
      }
      for (const player of humans) {
        const playerAccess = checkMultiplayerAccess(
          { id: player.userId, role: player.role } as VerifiedExamPrincipal,
          room.mode
        );
        if (!playerAccess.allowed) {
          return res.status(playerAccess.status).json({ error: playerAccess.error });
        }
      }
      const guest = humans.find((pl) => pl.userId !== room.hostUserId);
      if (!guest?.ready) {
        return res.status(409).json({
          error: 'รอผู้ถูกเชิญกดยอมรับแต้มต่อและพร้อมก่อนเริ่มดวล',
          room: serializeRoomForViewer(room, p.id),
        });
      }
      // Re-resolve grades from the server at start; client grade claims are ignored.
      for (const player of humans) player.gradeLevel = gradeOfUser(player.userId);
      refreshCrossGradeProfiles(room);
      const sets = new Map<string, string[]>();
      for (const player of humans) {
        const exposure = getStudentQuestionExposureMap(db, player.userId);
        const selection = selectQuestionsWithShortfallAnalysis(db, {
          mode: 'practice',
          subject: room.subject,
          gradeLevel: player.gradeLevel,
          count: room.requestedQuestionCount,
          seenQuestionIds: new Set(exposure.keys()),
          exposureMap: exposure,
          shortfallResolution: 'include_review_repeats',
          usageTier: 'practice',
        });
        sets.set(player.userId, selection.selected.map((q) => q.id));
      }
      const playableCount = Math.min(...Array.from(sets.values()).map((ids) => ids.length));
      if (playableCount < 3) {
        return res.status(404).json({ error: 'โจทย์ตรงชั้นของฝ่ายใดฝ่ายหนึ่งไม่พอสำหรับเริ่มดวล' });
      }
      for (const [userId, ids] of sets) {
        const trimmed = ids.slice(0, playableCount);
        sets.set(userId, trimmed);
        recordStudentSeenQuestions(db, userId, trimmed);
      }
      room.questionIdsByPlayer = sets;
      room.questionIds = sets.get(room.hostUserId) ?? [];
      room.requestedQuestionCount = playableCount;
    }

    room.status = 'playing';
    room.currentIndex = 0;
    room.questionStartedAtMs = Date.now();
    room.updatedAt = new Date().toISOString();
    broadcastRoomState(room);
    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.post('/multiplayer/rooms/:code/ready', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });
    const player = room.players.get(p.id);
    if (!player) return res.status(403).json({ error: 'คุณยังไม่ได้เข้าร่วมห้องแข่งขันนี้' });
    if (room.status !== 'lobby') return res.status(409).json({ error: 'การแข่งขันเริ่มไปแล้ว' });
    const access = checkMultiplayerAccess(p, room.mode);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    player.gradeLevel = access.gradeLevel;
    player.ready = (req.body as { ready?: unknown } | undefined)?.ready !== false;
    refreshCrossGradeProfiles(room);
    room.updatedAt = new Date().toISOString();
    broadcastRoomState(room);
    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.post('/multiplayer/rooms/:code/integrity', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });
    const player = room.players.get(p.id);
    if (!player) return res.status(403).json({ error: 'คุณยังไม่ได้เข้าร่วมห้องแข่งขันนี้' });
    if (room.mode !== 'cross_grade_duel' || room.status !== 'playing') {
      return res.json({ warningTh: null, room: serializeRoomForViewer(room, p.id) });
    }
    const type = (req.body as { type?: unknown } | undefined)?.type;
    if (type === 'tab_switch') player.tabSwitchWarnings += 1;
    else if (type === 'rapid_click') player.rapidClickWarnings += 1;
    else return res.status(400).json({ error: 'ประเภทเหตุการณ์ไม่ถูกต้อง' });
    player.integrityWarnings = player.tabSwitchWarnings + player.rapidClickWarnings;
    const overLimit =
      player.tabSwitchWarnings >= 3 ||
      player.rapidClickWarnings >= 3 ||
      player.integrityWarnings >= 4;
    if (overLimit) {
      player.integrityCancelled = true;
      player.hearts = 0;
      finalizeRoomAndDistributeRewards(room);
      return res.json({
        warningTh: 'สลับแท็บหรือกดรัวเกินเกณฑ์ ดวลนี้ถูกยกเลิกสำหรับคุณ ไม่ได้รับรางวัล',
        cancelled: true,
        room: serializeRoomForViewer(room, p.id),
      });
    }
    broadcastRoomState(room);
    return res.json({
      warningTh: type === 'tab_switch'
        ? `เตือนสลับแท็บครั้งที่ ${player.tabSwitchWarnings}/3 ครบเกณฑ์ดวลจะถูกยกเลิก`
        : `เตือนกดรัวครั้งที่ ${player.rapidClickWarnings}/3 ครบเกณฑ์ดวลจะถูกยกเลิก`,
      cancelled: false,
      room: serializeRoomForViewer(room, p.id),
    });
  });

  router.get('/multiplayer/rooms/:code', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });
    if (!isRoomMemberOrAdmin(room, p)) {
      return res.status(403).json({ error: 'คุณยังไม่ได้เข้าร่วมห้องแข่งขันนี้' });
    }

    // Server-side auto-advance when the longest allowance expires, or when
    // every cross-grade player has answered / passed their own deadline.
    if (room.status === 'playing') {
      const elapsedMs = Date.now() - room.questionStartedAtMs;
      const crossAllSettled =
        room.mode === 'cross_grade_duel' &&
        Array.from(room.players.values())
          .filter((pl) => !pl.isBot)
          .every((pl) => pl.answeredCurrentQuestion || elapsedMs > pl.durationMs + 1500);
      if (elapsedMs >= room.questionDurationMs || crossAllSettled) {
        advanceRoomQuestion(room);
      }
    }
    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.post('/multiplayer/rooms/:code/answer', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });
    if (room.status !== 'playing') {
      return res.status(409).json({ error: 'ห้องนี้ไม่ได้อยู่ในสถานะกำลังแข่งขัน' });
    }
    const player = room.players.get(p.id);
    if (!player) {
      return res.status(403).json({ error: 'คุณยังไม่ได้เข้าร่วมห้องแข่งขันนี้' });
    }

    const body = (req.body ?? {}) as { questionIndex?: number; selectedIndex?: number };
    if (typeof body.questionIndex === 'number' && body.questionIndex !== room.currentIndex) {
      return res.status(409).json({ error: 'ลำดับข้อไม่ตรงกับคำถามปัจจุบันของเซิร์ฟเวอร์' });
    }

    let qAnswers = room.answersByQuestion.get(room.currentIndex);
    if (!qAnswers) {
      qAnswers = new Map();
      room.answersByQuestion.set(room.currentIndex, qAnswers);
    }
    if (qAnswers.has(p.id)) {
      return res.status(409).json({ error: 'ตอบข้อนี้ไปแล้ว ไม่สามารถส่งคำตอบซ้ำได้' });
    }

    const nowMs = Date.now();
    const elapsedMs = Math.max(0, nowMs - room.questionStartedAtMs);
    const ownDurationMs = room.mode === 'cross_grade_duel' ? player.durationMs : room.questionDurationMs;
    if (elapsedMs > ownDurationMs + 1500) {
      if (elapsedMs > room.questionDurationMs + 1500) advanceRoomQuestion(room);
      return res.status(409).json({ error: 'หมดเวลาสำหรับข้อนี้แล้ว', room: serializeRoomForViewer(room, p.id) });
    }

    const question = getQuestionForRoom(room, room.currentIndex, p.id);
    if (!question) {
      return res.status(404).json({ error: 'ไม่พบข้อมูลคำถามปัจจุบัน' });
    }

    const speedFlagged = elapsedMs < 300;
    const selectedIndex =
      typeof body.selectedIndex === 'number' && Number.isInteger(body.selectedIndex)
        ? body.selectedIndex
        : -1;
    const displayedCorrect = choiceOrderFor(room, p.id, question).indexOf(question.correctIndex);
    const isCorrect = !speedFlagged && selectedIndex === displayedCorrect;
    const opponent = Array.from(room.players.values()).find(
      (pl) => !pl.isBot && pl.userId !== p.id
    );
    const crossScore = room.mode === 'cross_grade_duel'
      ? scoreCrossGradeAnswer({
          gradeLevel: player.gradeLevel,
          opponentGradeLevel: opponent?.gradeLevel ?? player.gradeLevel,
          isCorrect,
          elapsedMs,
          speedFlagged,
        })
      : null;
    const speedBonus = crossScore
      ? crossScore.speedBonus
      : isCorrect
        ? Math.max(0, Math.round(((room.questionDurationMs - elapsedMs) / room.questionDurationMs) * 50))
        : 0;
    const points = crossScore ? crossScore.points : isCorrect ? 100 + speedBonus : 0;

    if (speedFlagged) {
      player.speedAlerts += 1;
      recordAntiSpeedAlert(db, {
        userId: p.id,
        displayName: p.displayName,
        sessionId: room.code,
        mode: room.mode,
        questionId: question.id,
        elapsedMs,
      });
    }

    qAnswers.set(p.id, { selectedIndex, isCorrect, points, elapsedMs, speedFlagged });
    player.answeredCurrentQuestion = true;
    player.answeredCount += 1;
    player.lastAnswerCorrect = isCorrect;
    player.lastPointsDelta = points;
    if (isCorrect) {
      player.correctCount += 1;
      player.score += points;
      if (room.mode === 'ai_boss_coop') {
        room.bossHp = Math.max(0, room.bossHp - (120 + speedBonus * 2));
      }
    } else if (room.mode === 'cross_grade_duel') {
      player.hearts = Math.max(0, player.hearts - 1);
    }

    // Check if all human players have answered this question
    const humanPlayers = Array.from(room.players.values()).filter((pl) => !pl.isBot);
    const allHumansAnswered = humanPlayers.every((pl) => pl.answeredCurrentQuestion);
    const duelEnded =
      room.mode === 'cross_grade_duel' && (player.hearts <= 0 || player.integrityCancelled);
    if (duelEnded) {
      finalizeRoomAndDistributeRewards(room);
    } else if (allHumansAnswered) {
      advanceRoomQuestion(room);
    } else {
      broadcastRoomState(room);
    }

    // Cross-grade: never reveal the answer/explanation while the opponent is
    // still answering, even though the two question sets are different.
    const revealed = room.mode !== 'cross_grade_duel' || allHumansAnswered || duelEnded;
    return res.json({
      isCorrect,
      speedFlagged,
      elapsedMs,
      pointsAwarded: points,
      pointsDelta: points,
      revealed,
      correctIndex: revealed ? displayedCorrect : null,
      explanation: revealed ? question.explanation : '',
      room: serializeRoomForViewer(room, p.id),
    });
  });

  router.post('/multiplayer/rooms/:code/next', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });
    if (room.hostUserId !== p.id && p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'เฉพาะหัวหน้าห้องเท่านั้นที่กดข้ามข้อได้' });
    }
    if (
      room.mode === 'cross_grade_duel' &&
      room.status === 'playing' &&
      Date.now() - room.questionStartedAtMs < room.questionDurationMs &&
      !Array.from(room.players.values()).filter((pl) => !pl.isBot).every((pl) => pl.answeredCurrentQuestion)
    ) {
      return res.status(409).json({
        error: 'ดวลข้ามชั้นข้ามข้อก่อนหมดเวลาของฝ่ายที่ได้เวลามากกว่าไม่ได้',
        room: serializeRoomForViewer(room, p.id),
      });
    }
    advanceRoomQuestion(room);
    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  /* ==================== REAL WEBSOCKET ATTACH ON SAME PORT 3000 ==================== */

  const attachWebSocketServer = (server: http.Server) => {
    // Client messages are never expected (server-push only); cap payloads
    // far below the ws default of 100MB.
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
    const MAX_WS_PER_USER = 3;
    const MAX_WS_PER_ROOM = 64;

    const rejectUpgrade = (
      socket: import('node:stream').Duplex,
      status: number,
      message: string
    ) => {
      try {
        socket.write(
          `HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
        );
      } catch {
        // ignore broken socket
      }
      socket.destroy();
    };

    server.on('upgrade', (request, socket, head) => {
      void (async () => {
        const url = new URL(request.url || '/', 'http://localhost');
        if (url.pathname !== '/ws/multiplayer') {
          return;
        }
        // Origin must match the host when a browser sends it (CSWSH guard).
        const origin = request.headers.origin;
        if (typeof origin === 'string' && origin) {
          const host = String(request.headers['x-forwarded-host'] || request.headers.host || '');
          let originHost = '';
          try {
            originHost = new URL(origin).host;
          } catch {
            originHost = '';
          }
          if (!originHost || originHost !== host) {
            return rejectUpgrade(socket, 403, 'Forbidden');
          }
        }
        pruneExpiredRooms();
        const code = sanitizeText(url.searchParams.get('code') || '', 12).toUpperCase();
        const room = code ? rooms.get(code) : undefined;
        if (!room) {
          return rejectUpgrade(socket, 404, 'Room not found');
        }
        // Browsers cannot set Authorization on WebSocket: the session
        // cookie is the credential. Non-browser clients may use Bearer.
        const authHeader = request.headers.authorization;
        let rawToken =
          typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
            ? authHeader.slice(7).trim()
            : '';
        if (!rawToken) {
          const cookies = parseCookies(request.headers.cookie);
          rawToken = cookies[options.sessionCookieName] || '';
        }
        const principal = await resolvePrincipalFromToken(rawToken);
        if (!principal) {
          return rejectUpgrade(socket, 401, 'Unauthorized');
        }
        if (!isRoomMemberOrAdmin(room, principal)) {
          return rejectUpgrade(socket, 403, 'Forbidden');
        }
        // Whole-system curfew also covers the game WebSocket.
        if (principal.role === 'STUDENT') {
          const settings = getSystemSettings(db);
          const curfew = getCurfewStatus(db, {
            uid: principal.id,
            role: principal.role,
            masterEnabled: settings.curfewEnabled,
            defaultStartTime: `${String(settings.curfewStartHour).padStart(2, '0')}:00`,
          });
          if (curfew.activeNow) {
            return rejectUpgrade(socket, 403, 'Curfew active');
          }
        }
        const subs = wsSubscribersByRoom.get(code);
        if (subs && subs.size >= MAX_WS_PER_ROOM) {
          return rejectUpgrade(socket, 429, 'Too Many Connections');
        }
        let userConnections = 0;
        for (const viewerId of wsViewerBySocket.values()) {
          if (viewerId === principal.id) userConnections += 1;
        }
        if (userConnections >= MAX_WS_PER_USER) {
          return rejectUpgrade(socket, 429, 'Too Many Connections');
        }
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request, principal, room);
        });
      })().catch(() => {
        try {
          socket.destroy();
        } catch {
          // ignore broken socket
        }
      });
    });

    wss.on(
      'connection',
      (
        ws: WebSocket,
        _request: http.IncomingMessage,
        principal: VerifiedExamPrincipal,
        room: ActiveMultiplayerRoom
      ) => {
        const code = room.code;
        let subs = wsSubscribersByRoom.get(code);
        if (!subs) {
          subs = new Set();
          wsSubscribersByRoom.set(code, subs);
        }
        subs.add(ws);
        // Viewer identity comes from the authenticated principal, so
        // cross-grade broadcasts carry only that child's own-grade set.
        wsViewerBySocket.set(ws, principal.id);
        ws.send(
          JSON.stringify({
            type: 'room:state',
            room: serializeRoomForViewer(room, principal.id),
          })
        );
        ws.on('close', () => {
          wsViewerBySocket.delete(ws);
          subs?.delete(ws);
          if (subs && subs.size === 0) {
            wsSubscribersByRoom.delete(code);
          }
        });
        ws.on('error', () => {
          wsViewerBySocket.delete(ws);
          subs?.delete(ws);
        });
      }
    );
  };

  return {
    router,
    attachWebSocketServer,
    getRoomCount: () => rooms.size,
  };
}
