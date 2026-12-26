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
import { evaluateAccessGate, getStudentGradeRecord, recordAntiSpeedAlert } from './governanceService.ts';
import { grantServerReward } from './economyService.ts';
import {
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  recordStudentSeenQuestions,
  selectQuestionsWithShortfallAnalysis,
  toSanitizedPublicQuestion,
} from './secureQuestionStore.ts';
import type { ProtectedQuestion, Question, SubjectKey } from '../src/types/exam.ts';

export type MultiplayerMode = 'pvp_1v1' | 'classroom_tournament' | 'team_2v2' | 'ai_boss_coop';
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

  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ??
    ((token: string, opts?: { bypassCache?: boolean }) =>
      resolveFirebaseBearerPrincipal(token, {
        ...opts,
        tokenVerifier: options.googleTokenVerifier,
      }));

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

    if (rawToken.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(rawToken);
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'Account is not active' });
        }
        req.verifiedPrincipal = principal;
        return next();
      } catch {
        return res.status(401).json({ error: 'Invalid or expired authentication token' });
      }
    }

    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as unknown as DbUserRow | undefined;
    if (!userRow || userRow.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    req.verifiedPrincipal = {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role,
      status: userRow.status,
      authSource: 'sqlite_session',
    };
    return next();
  };

  const getQuestionForRoom = (room: ActiveMultiplayerRoom, index: number): ProtectedQuestion | undefined => {
    const qId = room.questionIds[index];
    if (!qId) return undefined;
    return getProtectedQuestionsByIds(db, [qId]).get(qId);
  };

  const serializeRoomForViewer = (room: ActiveMultiplayerRoom, viewerUserId?: string) => {
    const nowMs = Date.now();
    const playersArr = Array.from(room.players.values()).sort((a, b) => b.score - a.score);
    const teamScores = {
      red: playersArr.filter((p) => p.team === 'red').reduce((s, p) => s + p.score, 0),
      blue: playersArr.filter((p) => p.team === 'blue').reduce((s, p) => s + p.score, 0),
    };

    let currentQuestion: Question | null = null;
    let timeRemainingMs = 0;
    if (room.status === 'playing' && room.currentIndex < room.questionIds.length) {
      const q = getQuestionForRoom(room, room.currentIndex);
      if (q) {
        // Strictly sanitized: ZERO correctIndex, ZERO explanation sent before answer!
        currentQuestion = toSanitizedPublicQuestion(q);
      }
      timeRemainingMs = Math.max(0, room.questionDurationMs - (nowMs - room.questionStartedAtMs));
    }

    const viewer = viewerUserId ? room.players.get(viewerUserId) : undefined;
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
      totalQuestions: room.questionIds.length,
      timeRemainingMs,
      questionDurationMs: room.questionDurationMs,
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
    const payload = JSON.stringify({
      type: 'room:state',
      room: serializeRoomForViewer(room),
    });
    for (const ws of subs) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(payload);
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

    const ranked = Array.from(room.players.values())
      .filter((p) => !p.isBot)
      .sort((a, b) => b.score - a.score);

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
        room.mode === 'team_2v2'
          ? (player.team === 'red' && redScore >= blueScore) ||
            (player.team === 'blue' && blueScore > redScore)
          : room.mode === 'ai_boss_coop'
            ? room.bossHp <= 0 || player.correctCount >= Math.ceil(room.questionIds.length * 0.6)
            : rankIdx === 0;

      const baseCoins =
        room.mode === 'ai_boss_coop' && room.aiTier
          ? Math.round(AI_BOSS_TIERS[room.aiTier].rewardCoins * (isWinner ? 1 : 0.45))
          : Math.min(110, 20 + player.correctCount * 7 + (isWinner ? 25 : 5));
      const baseXp = Math.round(baseCoins * 1.45);

      grantServerReward(db, {
        userId: player.userId,
        displayName: player.displayName,
        idempotencyKey: `mp_finish:${room.code}:${player.userId}`,
        sourceType: room.mode,
        sourceLabel: `จบการแข่งขัน ${room.mode} (ห้อง ${room.code})`,
        requestedCoins: baseCoins,
        requestedXp: baseXp,
        detail: `อันดับ #${rankIdx + 1} | คะแนน ${player.score} | ตอบถูก ${player.correctCount}/${room.questionIds.length}`,
        relatedRunId: room.code,
        answeredCount: player.answeredCount,
        activeSec: totalRoomActiveSec,
        speedAlerts: player.speedAlerts,
      });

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
        room.mode === 'pvp_1v1' && isWinner ? 1 : 0,
        room.mode === 'pvp_1v1' && !isWinner ? 1 : 0,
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

  router.get('/multiplayer/rooms', requireVerifiedUser, (_req, res) => {
    const open = Array.from(rooms.values())
      .filter((r) => r.status !== 'finished')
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
    res.json({ rooms: open });
  });

  router.post('/multiplayer/rooms', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const gate = evaluateAccessGate(db, {
      userId: p.id,
      role: p.role,
      targetAction: 'multiplayer',
    });
    if (!gate.allowed) {
      return res.status(403).json({
        error: gate.messageTh || 'ไม่สามารถสร้างห้องแข่งขันได้ในขณะนี้',
        blockReason: gate.blockReason,
        gate,
      });
    }

    const body = (req.body ?? {}) as {
      mode?: MultiplayerMode;
      subject?: SubjectKey | 'all';
      questionCount?: number;
      aiTier?: AiBossTier;
    };
    const mode: MultiplayerMode =
      body.mode === 'classroom_tournament' ||
      body.mode === 'team_2v2' ||
      body.mode === 'ai_boss_coop'
        ? body.mode
        : 'pvp_1v1';
    const subject = (body.subject || 'all') as SubjectKey | 'all';
    const count = Math.min(20, Math.max(5, Number(body.questionCount ?? 10)));
    const grade = getStudentGradeRecord(db, p.id);
    const aiTier: AiBossTier | undefined =
      mode === 'ai_boss_coop'
        ? body.aiTier && body.aiTier in AI_BOSS_TIERS
          ? body.aiTier
          : 'trainee'
        : undefined;

    const hostExposure = getStudentQuestionExposureMap(db, p.id);
    const hostSeenIds = new Set(hostExposure.keys());
    const selection = selectQuestionsWithShortfallAnalysis(db, {
      mode: 'practice',
      subject,
      gradeLevel: grade.effectiveGrade,
      count,
      seenQuestionIds: hostSeenIds,
      exposureMap: hostExposure,
      shortfallResolution: 'include_review_repeats',
    });
    const selected = selection.selected;
    if (selected.length === 0) {
      return res.status(404).json({ error: 'ไม่พบข้อสอบสำหรับสร้างห้องแข่งขัน' });
    }

    const code = generateRoomCode(rooms);
    const maxPlayers =
      mode === 'classroom_tournament' ? 30 : mode === 'team_2v2' ? 4 : mode === 'ai_boss_coop' ? 4 : 2;
    const bossMaxHp = aiTier ? AI_BOSS_TIERS[aiTier].maxHp : 0;
    const nowIso = new Date().toISOString();

    const players = new Map<string, RoomPlayer>();
    players.set(p.id, {
      userId: p.id,
      displayName: p.displayName,
      team: mode === 'team_2v2' ? 'red' : 'solo',
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      speedAlerts: 0,
      joinedAt: nowIso,
      answeredCurrentQuestion: false,
    });

    if (mode === 'ai_boss_coop' && aiTier) {
      players.set(`bot_${aiTier}`, {
        userId: `bot_${aiTier}`,
        displayName: `บอส AI (${AI_BOSS_TIERS[aiTier].labelTh})`,
        team: 'blue',
        score: 0,
        correctCount: 0,
        answeredCount: 0,
        speedAlerts: 0,
        isBot: true,
        joinedAt: nowIso,
        answeredCurrentQuestion: false,
      });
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
      currentIndex: 0,
      questionStartedAtMs: 0,
      questionDurationMs: QUESTION_DURATION_MS,
      players,
      answersByQuestion: new Map(),
      createdAt: nowIso,
      updatedAt: nowIso,
      rewardsDistributed: false,
    };

    rooms.set(code, room);
    recordStudentSeenQuestions(db, p.id, room.questionIds);
    return res.status(201).json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.post('/multiplayer/rooms/:code/join', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const gate = evaluateAccessGate(db, {
      userId: p.id,
      role: p.role,
      targetAction: 'multiplayer',
    });
    if (!gate.allowed) {
      return res.status(403).json({
        error: gate.messageTh || 'ไม่สามารถเข้าร่วมห้องแข่งขันได้ในขณะนี้',
        blockReason: gate.blockReason,
        gate,
      });
    }

    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      return res.status(404).json({ error: 'ไม่พบรหัสห้องแข่งขันนี้' });
    }
    if (room.status === 'finished') {
      return res.status(409).json({ error: 'การแข่งขันในห้องนี้จบลงแล้ว' });
    }
    if (room.status === 'playing' && room.mode !== 'classroom_tournament') {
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
      room.players.set(p.id, {
        userId: p.id,
        displayName: p.displayName,
        team,
        score: 0,
        correctCount: 0,
        answeredCount: 0,
        speedAlerts: 0,
        joinedAt: new Date().toISOString(),
        answeredCurrentQuestion: false,
      });
      room.updatedAt = new Date().toISOString();
      recordStudentSeenQuestions(db, p.id, room.questionIds);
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

    room.status = 'playing';
    room.currentIndex = 0;
    room.questionStartedAtMs = Date.now();
    room.updatedAt = new Date().toISOString();
    broadcastRoomState(room);
    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  router.get('/multiplayer/rooms/:code', requireVerifiedUser, (req: MpRequest, res) => {
    const p = req.verifiedPrincipal!;
    const code = sanitizeText(req.params.code || '', 12).toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'ไม่พบห้องแข่งขัน' });

    // Server-side auto-advance if 20s question timer expired
    if (room.status === 'playing' && Date.now() - room.questionStartedAtMs >= room.questionDurationMs) {
      advanceRoomQuestion(room);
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
    if (elapsedMs > room.questionDurationMs + 1500) {
      advanceRoomQuestion(room);
      return res.status(409).json({ error: 'หมดเวลาสำหรับข้อนี้แล้ว', room: serializeRoomForViewer(room, p.id) });
    }

    const question = getQuestionForRoom(room, room.currentIndex);
    if (!question) {
      return res.status(404).json({ error: 'ไม่พบข้อมูลคำถามปัจจุบัน' });
    }

    const speedFlagged = elapsedMs < 300;
    const selectedIndex =
      typeof body.selectedIndex === 'number' && Number.isInteger(body.selectedIndex)
        ? body.selectedIndex
        : -1;
    const isCorrect = !speedFlagged && selectedIndex === question.correctIndex;
    const speedBonus = isCorrect
      ? Math.max(0, Math.round(((room.questionDurationMs - elapsedMs) / room.questionDurationMs) * 50))
      : 0;
    const points = isCorrect ? 100 + speedBonus : 0;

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
    }

    // Check if all human players have answered this question
    const humanPlayers = Array.from(room.players.values()).filter((pl) => !pl.isBot);
    const allHumansAnswered = humanPlayers.every((pl) => pl.answeredCurrentQuestion);
    if (allHumansAnswered) {
      advanceRoomQuestion(room);
    } else {
      broadcastRoomState(room);
    }

    return res.json({
      isCorrect,
      speedFlagged,
      elapsedMs,
      pointsAwarded: points,
      correctIndex: question.correctIndex,
      explanation: question.explanation,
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
    advanceRoomQuestion(room);
    return res.json({ room: serializeRoomForViewer(room, p.id) });
  });

  /* ==================== REAL WEBSOCKET ATTACH ON SAME PORT 3000 ==================== */

  const attachWebSocketServer = (server: http.Server) => {
    const wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname !== '/ws/multiplayer') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    });

    wss.on('connection', (ws, request) => {
      const url = new URL(request.url || '/', 'http://localhost');
      const code = sanitizeText(url.searchParams.get('code') || '', 12).toUpperCase();
      if (!code || !rooms.has(code)) {
        ws.close(1008, 'Room not found');
        return;
      }

      let subs = wsSubscribersByRoom.get(code);
      if (!subs) {
        subs = new Set();
        wsSubscribersByRoom.set(code, subs);
      }
      subs.add(ws);

      const room = rooms.get(code);
      if (room) {
        ws.send(JSON.stringify({ type: 'room:state', room: serializeRoomForViewer(room) }));
      }

      ws.on('close', () => {
        subs?.delete(ws);
        if (subs && subs.size === 0) {
          wsSubscribersByRoom.delete(code);
        }
      });
    });
  };

  return {
    router,
    attachWebSocketServer,
    getRoomCount: () => rooms.size,
  };
}
