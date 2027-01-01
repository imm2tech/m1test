import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Play,
  RefreshCw,
  Shield,
  Swords,
  Trophy,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { CHOICE_LABELS, GradeLevel, SUBJECTS, SubjectKey } from '../../types/exam';
import { MathText } from '../MathText';
import { QuestionIllustration } from '../QuestionIllustration';
import {
  AiBossTier,
  LeaderboardEntryDto,
  MultiplayerMode,
  MultiplayerRoomDto,
  advanceMultiplayerQuestionApi,
  answerMultiplayerQuestionApi,
  createMultiplayerRoomApi,
  fetchMultiplayerLeaderboardApi,
  getMultiplayerRoomApi,
  joinMultiplayerRoomApi,
  listMultiplayerRoomsApi,
  readyMultiplayerRoomApi,
  reportMultiplayerIntegrityApi,
  startMultiplayerRoomApi,
} from '../../lib/governanceClient';
import { crossGradeHandicapFor } from '../../lib/crossGradeDuel';
import type { DuelGradeLevel } from '../../lib/crossGradeDuel';
import { playCorrectChime, playVictoryFanfare, playWrongBuzz } from '../../lib/gameSoundFx';

interface MultiplayerArenaPanelProps {
  currentUserId: string;
  defaultGradeLevel?: GradeLevel;
  /** True when grade policy hides regular live duel but invite rooms are allowed. */
  crossGradeInviteOnly?: boolean;
}

const MODE_OPTIONS: Array<{
  id: MultiplayerMode;
  titleTh: string;
  descTh: string;
  badgeTh: string;
}> = [
  {
    id: 'pvp_1v1',
    titleTh: 'ดวล 1v1 ด้วยรหัสห้อง 6 ตัว',
    descTh: 'สร้างห้องรับรหัส 6 ตัว ชวนเพื่อนเข้ามาแข่งตอบไว 20 วินาที/ข้อ (100 + โบนัสความเร็ว)',
    badgeTh: '2 คน',
  },
  {
    id: 'cross_grade_duel',
    titleTh: 'ดวลข้ามชั้นแบบปรับแต้มต่อ',
    descTh: 'ห้องเชิญด้วยรหัส 6 ตัว โจทย์ตรงชั้นของแต่ละคน ชั้นเล็กได้เวลามากกว่า หัวใจเสริม และคะแนนต่อข้อสูงกว่า',
    badgeTh: 'เชิญเท่านั้น · 2 คน',
  },
  {
    id: 'classroom_tournament',
    titleTh: 'ห้องแข่งรวม (Classroom Tournament)',
    descTh: 'รองรับสูงสุด 30 คน เข้ากลางเกมได้ มีกระดานคะแนนสดและโพเดียม Top 3',
    badgeTh: 'สูงสุด 30 คน',
  },
  {
    id: 'team_2v2',
    titleTh: 'ศึกทีม 2v2 (ทีมแดง vs ทีมน้ำเงิน)',
    descTh: 'รวมคะแนนทีมสู้กันแบบเรียลไทม์ ทีมคะแนนรวมสูงสุดรับรางวัลชนะ',
    badgeTh: '4 คน · 2v2',
  },
  {
    id: 'ai_boss_coop',
    titleTh: 'ดวลบอส AI 4 ระดับ (เดี่ยว/ร่วมมือ)',
    descTh: 'เลือกบอสฝึกหัด นักสู้ จอมเวท หรือตำนาน ช่วยกันโจมตีเลือดบอสให้หมด',
    badgeTh: '1–4 คน vs AI',
  },
];

const AI_TIERS: Array<{ id: AiBossTier; labelTh: string; hp: string }> = [
  { id: 'trainee', labelTh: 'ระดับ 1: ฝึกหัด', hp: 'HP 600' },
  { id: 'fighter', labelTh: 'ระดับ 2: นักสู้', hp: 'HP 900' },
  { id: 'mage', labelTh: 'ระดับ 3: จอมเวท', hp: 'HP 1,200' },
  { id: 'legend', labelTh: 'ระดับ 4: ตำนาน', hp: 'HP 1,600' },
];


const CROSS_GRADE_PAIRS: Array<[DuelGradeLevel, DuelGradeLevel]> = [
  ['P4', 'P5'],
  ['P5', 'P6'],
  ['P4', 'P6'],
];

/**
 * Handicap table shown BEFORE creating or joining a cross-grade
 * invite room, for every grade (not only inside the lobby after
 * joining). Values come straight from crossGradeHandicapFor, the
 * same function the server scoring uses, so the table can never
 * drift from the real rules. Pairs stack vertically on narrow
 * screens; each mini-table is fixed-layout with short columns so
 * nothing is cut off or needs sideways scrolling at 340px.
 */
const CrossGradeHandicapTable: React.FC<{ ownGrade: DuelGradeLevel }> = ({ ownGrade }) => (
  <section
    aria-label="ตารางแต้มต่อดวลข้ามชั้น ป.4 ป.5 ป.6"
    className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 sm:p-4"
  >
    <h4 className="text-sm font-extrabold text-indigo-950">
      ตารางแต้มต่อก่อนสร้างหรือรับห้องเชิญ
    </h4>
    <p className="mt-1 text-xs leading-relaxed text-slate-700">
      แต่ละคนทำโจทย์ตรงชั้นของตัวเอง ชั้นเล็กได้เวลาต่อข้อมากกว่า หัวใจมากกว่า
      และคะแนนข้อถูกสูงกว่า ทุกฝ่ายได้โบนัสความเร็วสูงสุด 30 คะแนนเท่ากัน
      ตอบผิดหรือหมดเวลา หัวใจลด 1
    </p>
    <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-900">
      รางวัลทุกโหมดรวมกันสูงสุด 600 เหรียญ · 900 XP/วัน · ดวลข้ามชั้นสูงสุด 70 เหรียญ · 100 XP/นัด คู่เดิมวันนี้ นัดที่ 2 เหลือ 50% นัดที่ 3 เหลือ 25% นัดที่ 4 เป็นต้นไปเล่นเพื่อสนุก 0 เหรียญ/XP · เล่นซ้ำโหมดเดิมวันนี้ รอบที่ 4 เป็นต้นไปเหลือ 60% รอบที่ 7 เป็นต้นไปเหลือ 30% ยอดบนการ์ดจบเกมคือยอดที่ได้รับจริงพร้อมเหตุผลถ้าโดนลด
    </p>
    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
      {CROSS_GRADE_PAIRS.map(([gradeA, gradeB]) => {
        const profiles = [
          crossGradeHandicapFor(gradeA, gradeB),
          crossGradeHandicapFor(gradeB, gradeA),
        ];
        const involvesOwnGrade = gradeA === ownGrade || gradeB === ownGrade;
        return (
          <div
            key={`${gradeA}-${gradeB}`}
            className={`min-w-0 rounded-xl border bg-white p-3 ${
              involvesOwnGrade ? 'border-indigo-400 ring-1 ring-indigo-300' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-slate-900">
              <span>
                {profiles[0].thaiLabel} พบ {profiles[1].thaiLabel}
              </span>
              {involvesOwnGrade && (
                <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                  คู่ที่มีชั้นของคุณ
                </span>
              )}
            </div>
            <table className="mt-2 w-full table-fixed border-collapse text-center text-xs">
              <thead>
                <tr className="text-[11px] text-slate-500">
                  <th scope="col" className="px-1 py-1 font-semibold break-words">
                    ชั้น (โจทย์ตรงชั้น)
                  </th>
                  <th scope="col" className="px-1 py-1 font-semibold break-words">
                    เวลา/ข้อ
                  </th>
                  <th scope="col" className="px-1 py-1 font-semibold break-words">
                    หัวใจ
                  </th>
                  <th scope="col" className="px-1 py-1 font-semibold break-words">
                    ตอบถูกได้ (คะแนน)
                  </th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((profile) => (
                  <tr
                    key={profile.gradeLevel}
                    className={`border-t border-slate-100 ${
                      profile.gradeLevel === ownGrade ? 'bg-indigo-50 font-bold text-indigo-950' : 'text-slate-700'
                    }`}
                  >
                    <th scope="row" className="px-1 py-1.5 font-bold break-words">
                      {profile.thaiLabel}
                      {profile.gradeLevel === ownGrade ? ' (คุณ)' : ''}
                    </th>
                    <td className="px-1 py-1.5 whitespace-nowrap tabular-nums">
                      {profile.durationSec} วิ
                    </td>
                    <td className="px-1 py-1.5 whitespace-nowrap tabular-nums">{profile.hearts}</td>
<td className="px-1 py-1.5 whitespace-nowrap tabular-nums">{profile.basePoints}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
    <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
      ถ้าเจอชั้นเดียวกัน: เวลาตามชั้นของตัวเอง (ป.4 30 วิ · ป.5 24 วิ · ป.6 20 วิ/ข้อ)
      หัวใจ 3 และตอบถูกข้อละ 100 คะแนนทั้งสองฝ่าย
    </p>
  </section>
);

export const MultiplayerArenaPanel: React.FC<MultiplayerArenaPanelProps> = ({
  currentUserId,
  defaultGradeLevel = 'P6',
  crossGradeInviteOnly = false,
}) => {
  const [selectedMode, setSelectedMode] = useState<MultiplayerMode>(
    crossGradeInviteOnly ? 'cross_grade_duel' : 'pvp_1v1'
  );
  const [subject, setSubject] = useState<SubjectKey | 'all'>('all');
  const gradeLevel = defaultGradeLevel;
  const [questionCount, setQuestionCount] = useState<number>(8);
  const [aiTier, setAiTier] = useState<AiBossTier>('fighter');
  const [joinCode, setJoinCode] = useState('');
  const [joinTeam, setJoinTeam] = useState<'red' | 'blue'>('red');

  const [room, setRoom] = useState<MultiplayerRoomDto | null>(null);
  const [openRooms, setOpenRooms] = useState<
    Array<{
      code: string;
      mode: MultiplayerMode;
      subject: string;
      gradeLevel: string;
      status: string;
      playerCount: number;
      maxPlayers: number;
      aiTier: AiBossTier | null;
    }>
  >([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryDto[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<{
    isCorrect: boolean;
    revealed: boolean;
    correctIndex: number | null;
    explanation: string;
    pointsDelta: number;
    speedFlagged: boolean;
  } | null>(null);
  const [integrityWarning, setIntegrityWarning] = useState<string | null>(null);
  const [displayRemainingSec, setDisplayRemainingSec] = useState<number>(20);

  const wsRef = useRef<WebSocket | null>(null);
  const lastFinishedCodeRef = useRef<string>('');
  const choiceClickTimesRef = useRef<number[]>([]);
  const lastAwayReportRef = useRef<number>(0);

  const refreshLobbyLists = useCallback(async () => {
    try {
      const [roomsRes, lbRes] = await Promise.all([
        listMultiplayerRoomsApi(),
        fetchMultiplayerLeaderboardApi(),
      ]);
      setOpenRooms(roomsRes.rooms);
      setLeaderboard(lbRes.leaderboard);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void refreshLobbyLists();
  }, [refreshLobbyLists]);

  // WebSocket + fallback polling for active room
  useEffect(() => {
    if (!room?.code) {
      setWsConnected(false);
      return;
    }

    const code = room.code;
    let closed = false;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/multiplayer?code=${encodeURIComponent(code)}`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      ws.onopen = () => {
        if (!closed) setWsConnected(true);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; room?: MultiplayerRoomDto };
          if (msg.type === 'room:state' && msg.room) {
            setRoom((prev) => {
              if (prev && prev.currentIndex !== msg.room!.currentIndex) {
                setLastFeedback(null);
              }
              return msg.room!;
            });
          }
        } catch {
          // ignore malformed ws message
        }
      };
      ws.onclose = () => {
        if (!closed) setWsConnected(false);
      };
      ws.onerror = () => {
        if (!closed) setWsConnected(false);
      };
    } catch {
      setWsConnected(false);
    }

    // Reliable fallback poll every 2.5s (handles reconnection & timer sync)
    const poll = window.setInterval(async () => {
      try {
        const latest = await getMultiplayerRoomApi(code);
        setRoom((prev) => {
          if (prev && prev.currentIndex !== latest.room.currentIndex) {
            setLastFeedback(null);
          }
          return latest.room;
        });
      } catch {
        // ignore poll failure
      }
    }, 2500);

    return () => {
      closed = true;
      window.clearInterval(poll);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [room?.code]);

  // Local smooth 1s countdown synced from server's timeRemainingMs
  useEffect(() => {
    if (!room || room.status !== 'playing') return;
    setDisplayRemainingSec(Math.ceil(room.timeRemainingMs / 1000));
    const t = window.setInterval(() => {
      setDisplayRemainingSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [room?.code, room?.status, room?.currentIndex, room?.timeRemainingMs]);

  // Cross-grade integrity: tab switches and rapid choice clicking are
  // reported to the server, which warns first and cancels over the limit.
  useEffect(() => {
    if (!room || room.mode !== 'cross_grade_duel' || room.status !== 'playing') return;
    const code = room.code;
    const reportAway = () => {
      const now = Date.now();
      if (now - lastAwayReportRef.current < 2500) return;
      lastAwayReportRef.current = now;
      void reportMultiplayerIntegrityApi(code, 'tab_switch')
        .then((res) => {
          setRoom(res.room);
          if (res.warningTh) setIntegrityWarning(res.warningTh);
        })
        .catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.hidden) reportAway();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', reportAway);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', reportAway);
    };
  }, [room?.code, room?.mode, room?.status]);

  const recordChoiceClick = () => {
    if (!room || room.mode !== 'cross_grade_duel' || room.status !== 'playing') return;
    const now = Date.now();
    choiceClickTimesRef.current = [
      ...choiceClickTimesRef.current.filter((t) => now - t < 3000),
      now,
    ];
    if (choiceClickTimesRef.current.length >= 6) {
      choiceClickTimesRef.current = [];
      void reportMultiplayerIntegrityApi(room.code, 'rapid_click')
        .then((res) => {
          setRoom(res.room);
          if (res.warningTh) setIntegrityWarning(res.warningTh);
        })
        .catch(() => undefined);
    }
  };

  useEffect(() => {
    if (room?.status === 'finished' && lastFinishedCodeRef.current !== room.code) {
      lastFinishedCodeRef.current = room.code;
      playVictoryFanfare();
      void refreshLobbyLists();
    }
  }, [room?.status, room?.code, refreshLobbyLists]);

  const handleCreateRoom = async () => {
    setBusy(true);
    setErrorMsg(null);
    setLastFeedback(null);
    try {
      const res = await createMultiplayerRoomApi({
        mode: selectedMode,
        subject,
        gradeLevel,
        questionCount,
        aiTier: selectedMode === 'ai_boss_coop' ? aiTier : undefined,
      });
      setRoom(res.room);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถสร้างห้องแข่งขันได้');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (codeToJoin?: string) => {
    const code = (codeToJoin ?? joinCode).trim().toUpperCase();
    if (!code) {
      setErrorMsg('กรุณากรอกรหัสห้อง 6 ตัว');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setLastFeedback(null);
    try {
      const res = await joinMultiplayerRoomApi(code, joinTeam);
      setRoom(res.room);
      setJoinCode('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เข้าห้องไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleStartRoom = async () => {
    if (!room) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await startMultiplayerRoomApi(room.code);
      setRoom(res.room);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เริ่มการแข่งขันไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleReady = async () => {
    if (!room) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await readyMultiplayerRoomApi(room.code, true);
      setRoom(res.room);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ยืนยันพร้อมไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleAnswer = async (choiceIndex: number) => {
    if (!room || room.viewerAnsweredCurrent || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await answerMultiplayerQuestionApi(room.code, choiceIndex);
      setRoom(res.room);
      setLastFeedback({
        isCorrect: res.isCorrect,
        revealed: res.revealed !== false,
        correctIndex: res.correctIndex,
        explanation: res.explanation,
        pointsDelta: res.pointsDelta,
        speedFlagged: res.speedFlagged,
      });
      if (res.isCorrect) {
        playCorrectChime(2);
      } else {
        playWrongBuzz();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งคำตอบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleForceNext = async () => {
    if (!room) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await advanceMultiplayerQuestionApi(room.code);
      setLastFeedback(null);
      setRoom(res.room);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ข้ามข้อไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const isHost = room?.hostUserId === currentUserId;

  return (
    <div className="space-y-5">
      {integrityWarning && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 flex items-center justify-between gap-2">
          <span>{integrityWarning}</span>
          <button type="button" onClick={() => setIntegrityWarning(null)} className="text-xs font-bold underline">
            รับทราบ
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs font-bold underline"
          >
            ปิด
          </button>
        </div>
      )}

      {/* Active Room View */}
      {room ? (
        <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-extrabold text-indigo-900">
                  รหัสห้อง: <span className="font-mono tracking-widest bg-indigo-50 px-2.5 py-0.5 rounded-lg">{room.code}</span>
                </span>
                <span className="text-xs font-bold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md">
                  {room.mode === 'cross_grade_duel'
                    ? 'ดวลข้ามชั้นแต้มต่อ'
                    : room.mode === 'pvp_1v1'
                    ? 'ดวล 1v1'
                    : room.mode === 'classroom_tournament'
                    ? 'ห้องแข่งรวม 30 คน'
                    : room.mode === 'team_2v2'
                    ? 'ทีม 2v2'
                    : 'ดวลบอส AI'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                    wsConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {wsConnected ? 'เชื่อมต่อเรียลไทม์' : 'กำลังซิงก์อัตโนมัติ'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {room.mode === 'cross_grade_duel'
                  ? `โจทย์ตรงชั้นของแต่ละคน · ผู้เล่น ${room.players.length}/${room.maxPlayers} คน · ทั้งหมด ${room.totalQuestions} ข้อ · ผลดวลแยกจากคะแนนความพร้อมสอบ`
                  : `ชั้น ${room.gradeLevel} · ผู้เล่น ${room.players.length}/${room.maxPlayers} คน · ทั้งหมด ${room.totalQuestions} ข้อ`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {room.status === 'lobby' && isHost && (
                <button
                  type="button"
                  onClick={handleStartRoom}
                  disabled={
                    busy ||
                    (room.mode === 'cross_grade_duel' &&
                      (room.players.filter((pl) => !pl.isBot).length !== 2 ||
                        room.players.some((pl) => !pl.isBot && pl.userId !== room.hostUserId && !pl.ready)))
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2"
                >
                  <Play className="w-4 h-4" />
                  {room.mode === 'cross_grade_duel' &&
                  room.players.some((pl) => !pl.isBot && pl.userId !== room.hostUserId && !pl.ready)
                    ? 'รอผู้ถูกเชิญยอมรับแต้มต่อ'
                    : 'เริ่มการแข่งขันเลย'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRoom(null);
                  setLastFeedback(null);
                  void refreshLobbyLists();
                }}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ออกจากห้อง
              </button>
            </div>
          </div>

          {/* AI Boss HP Bar */}
          {room.mode === 'ai_boss_coop' && room.bossMaxHp > 0 && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
              <div className="flex items-center justify-between text-xs font-bold text-rose-900 mb-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-rose-600" />
                  บอส AI ({room.aiTierInfo?.labelTh ?? room.aiTier})
                </span>
                <span>
                  HP {room.bossHp} / {room.bossMaxHp}
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-rose-200 overflow-hidden">
                <div
                  className="h-full bg-rose-600 transition-all duration-300"
                  style={{ width: `${Math.max(0, Math.min(100, (room.bossHp / room.bossMaxHp) * 100))}%` }}
                />
              </div>
            </div>
          )}

          {/* Team 2v2 Scoreboard */}
          {room.mode === 'team_2v2' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-center">
                <div className="text-xs font-bold text-rose-700">ทีมแดง (RED)</div>
                <div className="text-2xl font-extrabold text-rose-900">{room.teamScores.red}</div>
              </div>
              <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-center">
                <div className="text-xs font-bold text-sky-700">ทีมน้ำเงิน (BLUE)</div>
                <div className="text-2xl font-extrabold text-sky-900">{room.teamScores.blue}</div>
              </div>
            </div>
          )}

          {/* Lobby Waiting State */}
          {room.status === 'lobby' && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700">
              <p className="font-bold text-slate-900 mb-2">
                รอผู้เล่นเข้าร่วม — แชร์รหัส <span className="font-mono text-indigo-700">{room.code}</span> ให้เพื่อน
              </p>
              {room.mode === 'cross_grade_duel' && (
                <div className="mb-3 space-y-2">
                  <p className="font-bold text-indigo-900">แต้มต่อก่อนเริ่ม เห็นตรงกันทั้งสองฝ่าย</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {room.players.filter((pl) => !pl.isBot).map((pl) => {
                      const opponent = room.players.find((other) => !other.isBot && other.userId !== pl.userId);
                      const profile = crossGradeHandicapFor(
                        pl.gradeLevel ?? 'P6',
                        opponent?.gradeLevel ?? pl.gradeLevel ?? 'P6'
                      );
                      return (
                        <div key={pl.userId} className="rounded-xl border border-indigo-200 bg-white p-3">
                          <div className="font-extrabold text-slate-900 break-words">
                            {pl.displayName} · {profile.thaiLabel}
                            {pl.ready ? ' · พร้อมแล้ว' : ' · รอยอมรับ'}
                          </div>
                          <div className="text-xs text-slate-600 mt-1">{profile.summaryTh}</div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-600">
                    ตอบผิดหรือหมดเวลาหัวใจลด 1 · รางวัลคู่เดิมวันนี้ นัดที่ 2 เหลือ 50% นัดที่ 3 เหลือ 25% นัดถัดไปเล่นเพื่อสนุกโดยไม่มีเหรียญและ XP · เพดานรวมทุกโหมด 600 เหรียญ · 900 XP/วัน · ดวลข้ามชั้นสูงสุด 70 เหรียญ · 100 XP/นัด
                  </p>
                  {!isHost && !room.players.find((pl) => pl.userId === currentUserId)?.ready && (
                    <button
                      type="button"
                      onClick={handleReady}
                      disabled={busy}
                      className="w-full sm:w-auto rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold px-4 py-2"
                    >
                      ยอมรับแต้มต่อและพร้อมดวล
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {room.players.map((pl) => (
                  <span
                    key={pl.userId}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs font-semibold"
                  >
                    {pl.userId === room.hostUserId && <Crown className="w-3.5 h-3.5 text-amber-500" />}
                    {pl.displayName}
                    {pl.team !== 'solo' && (
                      <span className={pl.team === 'red' ? 'text-rose-600' : 'text-sky-600'}>
                        ({pl.team === 'red' ? 'แดง' : 'น้ำเงิน'})
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Playing Question Stage */}
          {room.status === 'playing' && room.currentQuestion && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-indigo-700">
                  ข้อที่ {room.currentIndex + 1} / {room.totalQuestions}
                </span>
                <span
                  className={`inline-flex items-center gap-1 ${
                    displayRemainingSec <= 5 ? 'text-rose-600' : 'text-amber-700'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  {room.viewerAnsweredCurrent ? `ตอบแล้ว รออีกฝ่าย · เวลาข้อนี้ยังเดินจนอีกฝ่ายตอบ เหลือ ${displayRemainingSec} วินาที` : `เหลือ ${displayRemainingSec} วินาที`}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    displayRemainingSec <= 5 ? 'bg-rose-500' : 'bg-indigo-600'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, (displayRemainingSec / Math.max(1, room.questionDurationMs / 1000)) * 100))}%` }}
                />
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <p className="text-base font-bold text-slate-900 leading-relaxed">
                  <MathText text={room.currentQuestion.question} />
                </p>
                {room.currentQuestion.illustration_type &&
                  room.currentQuestion.illustration_type !== 'none' &&
                  room.currentQuestion.illustration_data && (
                    <QuestionIllustration
                      type={room.currentQuestion.illustration_type}
                      data={room.currentQuestion.illustration_data}
                      compact
                    />
                  )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" onPointerDownCapture={recordChoiceClick}>
                {room.currentQuestion.choices.map((choice, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={busy || room.viewerAnsweredCurrent}
                    onClick={() => handleAnswer(idx)}
                    className="text-left rounded-xl border border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/50 disabled:opacity-60 px-4 py-3 text-sm font-medium text-slate-800 transition flex items-start gap-2.5"
                  >
                    <span className="w-6 h-6 rounded-md bg-indigo-100 text-indigo-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      {CHOICE_LABELS[idx] ?? idx + 1}
                    </span>
                    <span><MathText text={choice} /></span>
                  </button>
                ))}
              </div>

              {lastFeedback && (
                <div
                  className={`rounded-xl border p-3.5 text-sm ${
                    lastFeedback.isCorrect
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    {lastFeedback.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600" />
                    )}
                    <span>
                      {!lastFeedback.revealed
                        ? lastFeedback.isCorrect
                          ? `ถูกต้อง! +${lastFeedback.pointsDelta} คะแนน · รออีกฝ่ายตอบก่อนเฉลย`
                          : 'ตอบแล้ว · รออีกฝ่ายตอบก่อนเฉลย'
                        : lastFeedback.isCorrect
                        ? `ถูกต้อง! +${lastFeedback.pointsDelta} คะแนน`
                        : lastFeedback.speedFlagged
                        ? 'ตอบเร็วเกินปกติ (<300ms) ระบบนับเป็นผิด'
                        : `ยังไม่ถูก · เฉลยคือข้อ ${CHOICE_LABELS[lastFeedback.correctIndex ?? -1] ?? (lastFeedback.correctIndex ?? 0) + 1}`}
                    </span>
                  </div>
                  {lastFeedback.explanation && (
                    <p className="text-xs mt-1.5 opacity-90">
                      <MathText text={lastFeedback.explanation} />
                    </p>
                  )}
                </div>
              )}

              {(isHost || displayRemainingSec === 0) && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleForceNext}
                    disabled={busy}
                    className="rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold px-3.5 py-2"
                  >
                    ไปข้อถัดไป / จบข้อนี้
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Finished Podium Top 3 */}
          {room.status === 'finished' && (
            <div className="rounded-2xl bg-gradient-to-br from-amber-50 to-indigo-50 border border-amber-200 p-5 space-y-4">
              <div className="flex items-center gap-2 text-lg font-extrabold text-amber-900">
                <Trophy className="w-6 h-6 text-amber-600" />
                {room.mode === 'cross_grade_duel'
                  ? room.isDraw
                    ? 'ผลดวลข้ามชั้น: เสมอ'
                    : `ผลดวลข้ามชั้น: ${room.players.find((pl) => pl.userId === room.winnerUserId)?.displayName ?? 'ผู้ชนะ'} ชนะ`
                  : 'สรุปผลโพเดียม Top 3 (จ่ายรางวัลเข้ากระเป๋าฝั่งเซิร์ฟเวอร์แล้ว)'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {room.podiumTop3.map((pl, idx) => (
                  <div
                    key={pl.userId}
                    className="rounded-xl bg-white border border-amber-200 p-3.5 text-center shadow-sm"
                  >
                    <div className="text-xs font-bold text-amber-700">อันดับ #{idx + 1}</div>
                    <div className="text-base font-extrabold text-slate-900 mt-1 truncate">
                      {pl.displayName}
                    </div>
                    <div className="text-xl font-black text-indigo-700 mt-1">{pl.score} คะแนน</div>
                    <div className="text-xs text-slate-500">
                      ถูก {pl.correctCount}/{pl.answeredCount} ข้อ
                      {room.mode === 'cross_grade_duel' &&
                        ` · หัวใจเหลือ ${pl.hearts ?? 0}/${pl.maxHearts ?? 3}`}
                      {` · รางวัลที่ได้รับจริง ${pl.rewardCoinsGranted ?? 0} เหรียญ ${pl.rewardXpGranted ?? 0} XP`}
                    </div>
                    {pl.rewardCapNoticeTh && (
                      <div className="mt-1 text-[11px] font-semibold text-amber-800">
                        {pl.rewardCapNoticeTh}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Player Scoreboard */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 flex items-center justify-between">
              <span>ตารางคะแนนสดในห้อง ({room.players.length} คน)</span>
              <span>คำนวณคะแนนฝั่งเซิร์ฟเวอร์เท่านั้น</span>
            </div>
            <div className="divide-y divide-slate-100">
              {room.players.map((pl, idx) => (
                <div
                  key={pl.userId}
                  className="px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 text-center font-bold text-slate-500">#{idx + 1}</span>
                    <span className="font-semibold text-slate-900 truncate">
                      {pl.displayName}
                      {room.mode === 'cross_grade_duel' &&
                        ` · ${pl.gradeLevel === 'P4' ? 'ป.4' : pl.gradeLevel === 'P5' ? 'ป.5' : 'ป.6'} · หัวใจ ${pl.hearts ?? 0}/${pl.maxHearts ?? 3}`}
                    </span>
                    {pl.team !== 'solo' && (
                      <span
                        className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                          pl.team === 'red'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-sky-100 text-sky-700'
                        }`}
                      >
                        {pl.team === 'red' ? 'ทีมแดง' : 'ทีมน้ำเงิน'}
                      </span>
                    )}
                    {pl.answeredCurrentQuestion && room.status === 'playing' && (
                      <span className="text-[11px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                        ตอบแล้ว
                      </span>
                    )}
                  </div>
                  <div className="font-extrabold text-indigo-700">
                    {pl.score} แต้ม <span className="text-slate-400 font-normal">({pl.correctCount} ถูก)</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Room Creation + Join + Leaderboard Lobby */
        <div className={`grid grid-cols-1 gap-5 ${crossGradeInviteOnly ? '' : 'lg:grid-cols-3'}`}>
          <div className="lg:col-span-2 space-y-4">
            {/* Mode Selector */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex min-w-0 items-center gap-2 text-base font-extrabold break-words text-slate-900">
                  <Swords className="w-5 h-5 text-indigo-600" />
                  {crossGradeInviteOnly ? 'ดวลข้ามชั้นแบบปรับแต้มต่อ (ห้องเชิญเท่านั้น)' : 'สร้างห้องแข่งมัลติเพลเยอร์เรียลไทม์'}
                </h3>
                <span className="text-xs font-semibold break-words text-slate-500">
                  {crossGradeInviteOnly ? 'โจทย์ตรงชั้นของแต่ละคน · ผลแยกจากความพร้อมสอบ' : 'ตรวจเฉลยฝั่งเซิร์ฟเวอร์'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {MODE_OPTIONS.filter((m) => !crossGradeInviteOnly || m.id === 'cross_grade_duel').map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMode(m.id)}
                    className={`text-left rounded-xl border p-3.5 transition ${
                      selectedMode === m.id
                        ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-300'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-slate-900">{m.titleTh}</span>
                      <span className="text-[11px] font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">
                        {m.badgeTh}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{m.descTh}</p>
                  </button>
                ))}
              </div>

              {selectedMode === 'cross_grade_duel' && (
                <CrossGradeHandicapTable
                  ownGrade={gradeLevel === 'P4' || gradeLevel === 'P5' ? gradeLevel : 'P6'}
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">วิชา</label>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value as SubjectKey | 'all')}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="all">รวมทุกวิชา</option>
                    {SUBJECTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.nameTh}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ระดับข้อสอบ</label>
                  <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                    {selectedMode === 'cross_grade_duel'
                      ? `โจทย์ตรงชั้นของคุณ (${gradeLevel === 'P4' ? 'ป.4' : gradeLevel === 'P5' ? 'ป.5' : 'ป.6'}) และตรงชั้นคู่แข่ง`
                      : 'ตามชั้นเจ้าของห้อง'}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">จำนวนข้อ</label>
                  <select
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value={5}>5 ข้อ (ด่วน)</option>
                    <option value={8}>8 ข้อ (มาตรฐาน)</option>
                    <option value={12}>12 ข้อ (ศึกใหญ่)</option>
                    <option value={15}>15 ข้อ (มาราธอน)</option>
                  </select>
                </div>
              </div>

              {selectedMode === 'ai_boss_coop' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">เลือกระดับความโหดบอส AI</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {AI_TIERS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setAiTier(t.id)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                          aiTier === t.id
                            ? 'border-rose-500 bg-rose-50 text-rose-900'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <div>{t.labelTh}</div>
                        <div className="text-[11px] font-normal opacity-75">{t.hp}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleCreateRoom}
                disabled={busy}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-sm px-5 py-2.5"
              >
                <Flame className="w-4 h-4" />
                {selectedMode === 'cross_grade_duel' ? 'สร้างห้องเชิญและรับรหัส 6 ตัว' : 'สร้างห้องและรับรหัส 6 ตัว'}
              </button>
            </div>

            {/* Join Room by Code + Active Rooms */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex min-w-0 items-center gap-2 text-sm font-extrabold break-words text-slate-900">
                  <Users className="w-4 h-4 text-emerald-600" />
                  {crossGradeInviteOnly ? 'รับคำเชิญด้วยรหัสห้อง 6 ตัว' : 'เข้าร่วมห้องด้วยรหัส 6 ตัว (หรือเข้าห้องแข่งรวมที่กำลังเปิด)'}
                </h3>
                <button
                  type="button"
                  onClick={() => void refreshLobbyLists()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  รีเฟรช
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="กรอกรหัสห้อง 6 ตัว เช่น AB34XY"
                  maxLength={8}
                  className="min-w-[140px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm uppercase"
                />
                {!crossGradeInviteOnly && (
                <select
                  value={joinTeam}
                  onChange={(e) => setJoinTeam(e.target.value as 'red' | 'blue')}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                >
                  <option value="red">ทีมแดง (2v2)</option>
                  <option value="blue">ทีมน้ำเงิน (2v2)</option>
                </select>
                )}
                <button
                  type="button"
                  onClick={() => void handleJoinRoom()}
                  disabled={busy}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-4 py-2"
                >
                  เข้าห้อง
                </button>
              </div>

              {!crossGradeInviteOnly && openRooms.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500">ห้องของคุณที่ยังเปิดอยู่ (เข้าร่วมด้วยรหัสจากเพื่อนได้ด้านบน):</div>
                  {openRooms.map((r) => (
                    <div
                      key={r.code}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-bold text-indigo-800 mr-2">{r.code}</span>
                        <span className="font-semibold text-slate-800">{r.mode}</span>
                        <span className="text-slate-500 ml-2">
                          ({r.playerCount}/{r.maxPlayers} คน · {r.gradeLevel} · {r.status})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleJoinRoom(r.code)}
                        className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3 py-1"
                      >
                        เข้าร่วม
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* PvP Top 20 Leaderboard */}
          {!crossGradeInviteOnly && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2 mb-3">
              <Trophy className="w-4 h-4 text-amber-500" />
              กระดานอันดับ PvP Top 20
            </h3>
            {leaderboard.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                ยังไม่มีประวัติการแข่งขัน PvP — สร้างห้องแล้วเริ่มศึกแรกเลย!
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
                {leaderboard.map((row) => (
                  <div
                    key={row.userId}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-md flex items-center justify-center font-bold shrink-0 ${
                          row.rank <= 3
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {row.rank}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{row.displayName}</div>
                        <div className="text-[11px] text-slate-500">
                          ชนะ {row.wins} · เล่น {row.matchesPlayed} นัด
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-extrabold text-indigo-700">{row.totalScore} แต้ม</div>
                      <div className="text-[11px] text-slate-500">สูงสุด {row.bestScore}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-500">
              <Shield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>กันตอบซ้ำ · ตรวจ &lt;300ms · ไม่ส่งเฉลยก่อนตอบ</span>
            </div>
          </div>
          )}
        </div>
      )}
    </div>
  );
};
