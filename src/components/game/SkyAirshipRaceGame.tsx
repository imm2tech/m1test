import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CloudLightning,
  Flame,
  Gauge,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Star,
  Trophy,
  Zap,
} from 'lucide-react';
import { AIRSHIP_RACE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playCorrectChime,
  playStormHit,
  playTurboBoost,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteFourOptions,
} from '../../lib/noRepeatQuestionDeck';

export type AirshipDeckKey = 'all' | 'stem' | 'lang_social';

export const AIRSHIP_DECK_META: Array<{
  key: AirshipDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'น่านฟ้าท้าประลองรวมทุกวิชา ม.1',
    subtitleTh: 'ซิ่งเรือเหาะ 1,000 เมตร แข่ง AI 3 ลำ ด้วยโจทย์คณิต วิทย์ ไทย อังกฤษ สังคม',
  },
  {
    key: 'stem',
    titleTh: 'เส้นทางพายุคณิต–วิทย์ความเร็วสูง',
    subtitleTh: 'ตอบไวจุด Turbo ฝ่าเมฆฟ้าแลบด้วยโจทย์คำนวณและวิทยาศาสตร์ ป.4–ป.6',
  },
  {
    key: 'lang_social',
    titleTh: 'เส้นทางลมกรดภาษา–สังคม O-NET',
    subtitleTh: 'เร่งความเร็วเรือเหาะด้วยคำศัพท์ Grammar ภาษาไทย และความรู้สังคมศึกษา',
  },
];

export interface SkyAirshipRaceResult {
  deckKey: AirshipDeckKey;
  deckTitleTh: string;
  victory: boolean;
  rank: 1 | 2 | 3 | 4;
  stars: 1 | 2 | 3;
  league: string;
  raceScore: number;
  topSpeedKnots: number;
  nitroUsedCount: number;
  stormsCleared: number;
  correctCount: number;
  totalAttempted: number;
  accuracy: number;
  maxCombo: number;
  activeSec: number;
  pausedSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface SkyAirshipRaceGameProps {
  userId?: string;
  initialDeck: AirshipDeckKey;
  bestAirshipScore: number;
  petName: string;
  studentName: string;
  onComplete: (result: SkyAirshipRaceResult) => void;
  onExit: () => void;
}

interface AirshipQuestion {
  id: string;
  group: 'stem' | 'lang_social';
  subjectTh: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: number;
}

const AIRSHIP_QUESTIONS: AirshipQuestion[] = [
  { id: 'ar-1', group: 'stem', subjectTh: 'คณิต', prompt: '15 × 12 เท่ากับเท่าไร', choices: ['160', '170', '180', '190'], correctIndex: 2 },
  { id: 'ar-2', group: 'stem', subjectTh: 'คณิต', prompt: '2/3 + 1/6 เท่ากับข้อใด', choices: ['3/9', '5/6', '4/6', '1'], correctIndex: 1 },
  { id: 'ar-3', group: 'stem', subjectTh: 'คณิต', prompt: '40% ของ 250 เท่ากับข้อใด', choices: ['80', '90', '100', '120'], correctIndex: 2 },
  { id: 'ar-4', group: 'stem', subjectTh: 'คณิต', prompt: 'มุมฉากมีขนาดกี่องศา', choices: ['45°', '60°', '90°', '180°'], correctIndex: 2 },
  { id: 'ar-5', group: 'stem', subjectTh: 'คณิต', prompt: '1.25 × 8 เท่ากับเท่าไร', choices: ['8', '9', '10', '12'], correctIndex: 2 },
  { id: 'ar-6', group: 'stem', subjectTh: 'คณิต', prompt: 'ปริมาตรลูกบาศก์ยาวด้านละ 5 ซม. คือข้อใด', choices: ['25 ลบ.ซม.', '75 ลบ.ซม.', '100 ลบ.ซม.', '125 ลบ.ซม.'], correctIndex: 3 },
  { id: 'ar-7', group: 'stem', subjectTh: 'วิทย์', prompt: 'แรงที่โลกดึงดูดวัตถุลงสู่พื้นเรียกว่าแรงอะไร', choices: ['แรงเสียดทาน', 'แรงโน้มถ่วง', 'แรงแม่เหล็ก', 'แรงพยุง'], correctIndex: 1 },
  { id: 'ar-8', group: 'stem', subjectTh: 'วิทย์', prompt: 'ดาวเคราะห์ดวงใดได้ฉายาว่า "ดาวเคราะห์สีแดง"', choices: ['ดาวศุกร์', 'ดาวอังคาร', 'ดาวพุธ', 'ดาวเสาร์'], correctIndex: 1 },
  { id: 'ar-9', group: 'stem', subjectTh: 'วิทย์', prompt: 'หน่วยวัดแรงในระบบเอสไอ (SI) คือข้อใด', choices: ['จูล', 'วัตต์', 'นิวตัน', 'โวลต์'], correctIndex: 2 },
  { id: 'ar-10', group: 'stem', subjectTh: 'วิทย์', prompt: 'การเปลี่ยนสถานะจากของเหลวเป็นแก๊สเรียกว่าอะไร', choices: ['การควบแน่น', 'การหลอมเหลว', 'การกลายเป็นไอ', 'การแข็งตัว'], correctIndex: 2 },
  { id: 'ar-11', group: 'stem', subjectTh: 'วิทย์', prompt: 'ส่วนใดของดอกไม้ที่เจริญไปเป็นผลหลังการปฏิสนธิ', choices: ['กลีบเลี้ยง', 'รังไข่', 'เกสรเพศผู้', 'ก้านชูอับเรณู'], correctIndex: 1 },
  { id: 'ar-12', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'Which animal can fly?', choices: ['Penguin', 'Ostrich', 'Eagle', 'Whale'], correctIndex: 2 },
  { id: 'ar-13', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'I ___ a student in Prathom 6.', choices: ['is', 'am', 'are', 'be'], correctIndex: 1 },
  { id: 'ar-14', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: '"Library" is a place where you can ___.', choices: ['buy medicine', 'borrow books', 'catch a train', 'cook dinner'], correctIndex: 1 },
  { id: 'ar-15', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'How ___ apples are in the basket?', choices: ['much', 'many', 'long', 'far'], correctIndex: 1 },
  { id: 'ar-16', group: 'lang_social', subjectTh: 'ไทย', prompt: 'ข้อใดเป็นคำควบกล้ำแท้', choices: ['จริง', 'ทราย', 'ปลา', 'สร้าง'], correctIndex: 2 },
  { id: 'ar-17', group: 'lang_social', subjectTh: 'ไทย', prompt: 'อักษรกลางมีทั้งหมดกี่ตัว', choices: ['7 ตัว', '9 ตัว', '11 ตัว', '24 ตัว'], correctIndex: 1 },
  { id: 'ar-18', group: 'lang_social', subjectTh: 'ไทย', prompt: 'ข้อใดสะกดถูกต้อง', choices: ['สังเกตุ', 'สังเกต', 'สังเกตร์', 'สังเกฏ'], correctIndex: 1 },
  { id: 'ar-19', group: 'lang_social', subjectTh: 'สังคม', prompt: 'ทวีปที่มีพื้นที่ใหญ่ที่สุดในโลกคือทวีปใด', choices: ['แอฟริกา', 'ยุโรป', 'เอเชีย', 'อเมริกาเหนือ'], correctIndex: 2 },
  { id: 'ar-20', group: 'lang_social', subjectTh: 'สังคม', prompt: 'สีแดงบนธงชาติไทยหมายถึงสิ่งใด', choices: ['ศาสนา', 'ชาติ', 'พระมหากษัตริย์', 'สันติภาพ'], correctIndex: 1 },
  { id: 'ar-21', group: 'lang_social', subjectTh: 'สังคม', prompt: 'ประเทศใดไม่ได้มีพรมแดนทางบกติดกับประเทศไทย', choices: ['เมียนมา', 'ลาว', 'มาเลเซีย', 'เวียดนาม'], correctIndex: 3 },
  { id: 'ar-22', group: 'lang_social', subjectTh: 'สังคม', prompt: 'องค์กรใดมีหน้าที่ออกธนบัตรของประเทศไทย', choices: ['กระทรวงพาณิชย์', 'ธนาคารแห่งประเทศไทย', 'กรมสรรพากร', 'ตลาดหลักทรัพย์'], correctIndex: 1 },
];

const RACE_DISTANCE = 1000;
const STORM_GATES = [300, 600, 850];

export const SkyAirshipRaceGame: React.FC<SkyAirshipRaceGameProps> = ({
  userId,
  initialDeck,
  bestAirshipScore,
  petName,
  studentName,
  onComplete,
  onExit,
}) => {
  const deckMeta = useMemo(
    () => AIRSHIP_DECK_META.find((d) => d.key === initialDeck) ?? AIRSHIP_DECK_META[0],
    [initialDeck]
  );

  const deckPool = useMemo(
    () =>
      initialDeck === 'all'
        ? AIRSHIP_QUESTIONS
        : AIRSHIP_QUESTIONS.filter((q) => q.group === initialDeck),
    [initialDeck]
  );

  const questions = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'airship_race',
      deckKey: initialDeck,
      pool: deckPool,
      getId: (q) => q.id,
    });
    return drawn.items.map((q) => {
      const permuted = permuteFourOptions(
        q.choices,
        q.correctIndex as 0 | 1 | 2 | 3,
        drawn.getLastChoiceSlot(q.id)
      );
      return {
        ...q,
        choices: permuted.options,
        correctIndex: permuted.correctIndex,
      };
    });
  }, [deckPool, initialDeck, userId]);

  const [playerDist, setPlayerDist] = useState(0);
  const [aiDists, setAiDists] = useState<[number, number, number]>([0, 0, 0]);
  const [speedKnots, setSpeedKnots] = useState(52);
  const [topSpeedKnots, setTopSpeedKnots] = useState(52);
  const [nitro, setNitro] = useState(30);
  const [nitroUsedCount, setNitroUsedCount] = useState(0);
  const [stormsCleared, setStormsCleared] = useState(0);
  const [stormShieldSec, setStormShieldSec] = useState(0);
  const [qIndex, setQIndex] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [finalRank, setFinalRank] = useState<1 | 2 | 3 | 4>(1);
  const [statusMsg, setStatusMsg] = useState('ตอบโจทย์ให้ไวเพื่อเร่งความเร็วเรือเหาะและสะสมไนโตร!');
  const [bgFailed, setBgFailed] = useState(false);

  const activeSecRef = useRef(0);
  const pausedSecRef = useRef(0);
  const crossedStormsRef = useRef<Set<number>>(new Set());
  const completedRef = useRef(false);
  const statsRef = useRef({
    topSpeedKnots: 52,
    nitroUsedCount: 0,
    stormsCleared: 0,
    correctCount: 0,
    totalAttempted: 0,
    maxCombo: 0,
  });
  statsRef.current = { topSpeedKnots, nitroUsedCount, stormsCleared, correctCount, totalAttempted, maxCombo };

  const currentQuestion = questions[qIndex % questions.length];

  const finishRace = useCallback(
    (playerFinishedDist: number, rivals: [number, number, number]) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setFinished(true);

      const aheadCount = rivals.filter((d) => d > playerFinishedDist).length;
      const rank = Math.min(4, aheadCount + 1) as 1 | 2 | 3 | 4;
      setFinalRank(rank);
      const victory = rank <= 2;
      if (victory) playVictoryFanfare();

      const snap = statsRef.current;
      const accuracy =
        snap.totalAttempted > 0
          ? Math.round((snap.correctCount / snap.totalAttempted) * 100)
          : 0;
      const stars: 1 | 2 | 3 = rank === 1 ? 3 : rank === 2 ? 2 : 1;
      const league = rank === 1 ? 'แชมป์น่านฟ้าทองคำ' : rank === 2 ? 'รองแชมป์ลมกรด' : 'นักบินฝึกหัด';
      const raceScore =
        snap.correctCount * 45 +
        snap.stormsCleared * 60 +
        snap.nitroUsedCount * 40 +
        (rank === 1 ? 220 : rank === 2 ? 120 : 40);

      const baseCoins = Math.min(45, snap.correctCount * 4);
      const rankCoins = rank === 1 ? 30 : rank === 2 ? 20 : 10;
      const stormCoins = Math.min(18, snap.stormsCleared * 6);
      const coinsEarned = Math.min(95, baseCoins + rankCoins + stormCoins);
      const xpEarned = Math.min(145, snap.correctCount * 7 + (rank === 1 ? 45 : rank === 2 ? 25 : 15));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (baseCoins > 0) coinBreakdown.push({ label: `ตอบถูก ${snap.correctCount} ข้อ`, coins: baseCoins });
      coinBreakdown.push({ label: `อันดับที่ ${rank}/4`, coins: rankCoins });
      if (stormCoins > 0) coinBreakdown.push({ label: `ฝ่าเมฆพายุ ${snap.stormsCleared} ด่าน`, coins: stormCoins });

      onComplete({
        deckKey: initialDeck,
        deckTitleTh: deckMeta.titleTh,
        victory,
        rank,
        stars,
        league,
        raceScore,
        topSpeedKnots: snap.topSpeedKnots,
        nitroUsedCount: snap.nitroUsedCount,
        stormsCleared: snap.stormsCleared,
        correctCount: snap.correctCount,
        totalAttempted: snap.totalAttempted,
        accuracy,
        maxCombo: snap.maxCombo,
        activeSec: Math.max(1, Math.round(activeSecRef.current)),
        pausedSec: Math.round(pausedSecRef.current),
        coinsEarned,
        xpEarned,
        coinBreakdown,
      });
    },
    [deckMeta.titleTh, initialDeck, onComplete]
  );

  // Live 200ms race tick
  useEffect(() => {
    if (finished) return;
    const timer = window.setInterval(() => {
      if (paused) {
        pausedSecRef.current += 0.2;
        return;
      }
      activeSecRef.current += 0.2;
      setStormShieldSec((s) => Math.max(0, Number((s - 0.2).toFixed(1))));
      setSpeedKnots((sp) => Math.max(46, Number((sp - 0.8).toFixed(1))));

      setAiDists((prevAi) => {
        const nextAi: [number, number, number] = [
          Math.min(RACE_DISTANCE, prevAi[0] + 4.3 + Math.random() * 1.4),
          Math.min(RACE_DISTANCE, prevAi[1] + 3.9 + Math.random() * 1.5),
          Math.min(RACE_DISTANCE, prevAi[2] + 3.5 + Math.random() * 1.3),
        ];

        setPlayerDist((prevP) => {
          const nextP = Math.min(RACE_DISTANCE, prevP + speedKnots * 0.065);
          for (const gate of STORM_GATES) {
            if (prevP < gate && nextP >= gate && !crossedStormsRef.current.has(gate)) {
              crossedStormsRef.current.add(gate);
              if (stormShieldSec > 0 || speedKnots >= 82) {
                setStormsCleared((c) => c + 1);
                playTurboBoost();
                setStatusMsg(`ทะลุเมฆพายุ ${gate}m สำเร็จ! เร่งความเร็วต่อเนื่อง!`);
              } else {
                playStormHit();
                setSpeedKnots((s) => Math.max(42, s - 16));
                setStatusMsg(`เจอแรงลมเมฆพายุที่ ${gate}m! ตอบถูกหรือกดไนโตรเพื่อเร่งคืน!`);
              }
            }
          }
          if (nextP >= RACE_DISTANCE) {
            window.setTimeout(() => finishRace(nextP, nextAi), 40);
          }
          return nextP;
        });

        return nextAi;
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, [finishRace, finished, paused, speedKnots, stormShieldSec]);

  const triggerNitro = useCallback(() => {
    if (paused || finished || nitro < 100) return;
    setNitro(0);
    setNitroUsedCount((n) => n + 1);
    setStormShieldSec(5);
    setSpeedKnots((s) => {
      const boosted = Math.min(135, s + 42);
      setTopSpeedKnots((top) => Math.max(top, Math.round(boosted)));
      return boosted;
    });
    setPlayerDist((d) => Math.min(RACE_DISTANCE - 5, d + 75));
    playTurboBoost();
    setStatusMsg('เปิดระบบ NITRO OVERDRIVE! พุ่งทะยาน +75m พร้อมโล่ฝ่าพายุ 5 วิ!');
  }, [finished, nitro, paused]);

  const handleAnswer = useCallback(
    (choiceIdx: number) => {
      if (paused || finished || !currentQuestion) return;
      markQuestionCompletedInDeck({
        userId,
        modeKey: 'airship_race',
        deckKey: initialDeck,
        questionId: currentQuestion.id,
        poolSize: deckPool.length,
        displayedCorrectIndex: currentQuestion.correctIndex,
      });
      const isCorrect = choiceIdx === currentQuestion.correctIndex;
      setTotalAttempted((n) => n + 1);
      setQIndex((i) => i + 1);

      if (isCorrect) {
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setMaxCombo((m) => Math.max(m, nextCombo));
        setCorrectCount((c) => c + 1);
        const surge = 55 + Math.min(30, nextCombo * 6);
        setPlayerDist((d) => Math.min(RACE_DISTANCE, d + surge));
        setSpeedKnots((s) => {
          const next = Math.min(125, s + 18 + nextCombo * 2);
          setTopSpeedKnots((top) => Math.max(top, Math.round(next)));
          return next;
        });
        setNitro((n) => Math.min(100, n + 35));
        playCorrectChime(nextCombo);
        setStatusMsg(`Super Turbo! พุ่งนำ +${surge}m (คอมโบ x${nextCombo})`);
      } else {
        setCombo(0);
        setSpeedKnots((s) => Math.max(42, s - 12));
        playWrongBuzz();
        setStatusMsg(`ลมต้านเล็กน้อย — คำตอบที่ถูกคือ "${currentQuestion.choices[currentQuestion.correctIndex]}"`);
      }
    },
    [combo, currentQuestion, finished, paused]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        triggerNitro();
        return;
      }
      const num = Number(e.key);
      if (num >= 1 && num <= 4) handleAnswer(num - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAnswer, triggerNitro]);

  const handleRestart = () => {
    completedRef.current = false;
    activeSecRef.current = 0;
    pausedSecRef.current = 0;
    crossedStormsRef.current = new Set();
    setPlayerDist(0);
    setAiDists([0, 0, 0]);
    setSpeedKnots(52);
    setTopSpeedKnots(52);
    setNitro(30);
    setNitroUsedCount(0);
    setStormsCleared(0);
    setStormShieldSec(0);
    setQIndex(0);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setTotalAttempted(0);
    setPaused(false);
    setFinished(false);
    setStatusMsg('เริ่มรอบแข่งใหม่! ซิ่งสู่เส้นชัย 1,000 เมตร!');
  };

  const racers = [
    { name: `${studentName || 'คุณ'} & ${petName}`, dist: playerDist, isPlayer: true, color: 'bg-sky-500' },
    { name: 'กัปตันฮูกสายฟ้า (AI)', dist: aiDists[0], isPlayer: false, color: 'bg-amber-500' },
    { name: 'เรือเหาะมังกรลม (AI)', dist: aiDists[1], isPlayer: false, color: 'bg-emerald-500' },
    { name: 'จอมเวทเมฆา (AI)', dist: aiDists[2], isPlayer: false, color: 'bg-indigo-400' },
  ];

  const liveRank = 1 + aiDists.filter((d) => d > playerDist).length;
  const accuracy = totalAttempted > 0 ? Math.round((correctCount / totalAttempted) * 100) : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            กลับลานเกม
          </button>
          <div>
            <div className="text-xs font-bold text-slate-900">เรือเหาะพิชิตฟ้า (1,000m)</div>
            <div className="text-[11px] text-slate-500">
              {deckMeta.titleTh} · สถิติสูงสุด {bestAirshipScore} คะแนน
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
          <span className="text-sky-700">อันดับ #{liveRank}/4</span>
          <span className="flex items-center gap-1 text-slate-700">
            <Gauge className="h-4 w-4 text-sky-600" />
            {Math.round(speedKnots)} นอต
          </span>
          <span className="flex items-center gap-1 text-amber-700">
            <Flame className="h-4 w-4 text-amber-500" />
            ไนโตร {nitro}%
          </span>
          {!finished && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'แข่งต่อ' : 'พัก'}
            </button>
          )}
        </div>
      </div>

      {/* Sky Track */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-4 text-white">
        {!bgFailed && (
          <img
            src={AIRSHIP_RACE_IMAGE_SRC}
            alt="สนามแข่งเรือเหาะพิชิตฟ้า"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}

        <div className="relative z-10 space-y-2.5">
          {racers.map((racer) => {
            const pct = Math.min(100, Math.round((racer.dist / RACE_DISTANCE) * 100));
            return (
              <div key={racer.name} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className={racer.isPlayer ? 'text-sky-300' : 'text-slate-300'}>
                    {racer.name}
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {Math.round(racer.dist)} / {RACE_DISTANCE} ม.
                  </span>
                </div>
                <div className="relative h-6 w-full overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900/80">
                  {STORM_GATES.map((g) => (
                    <div
                      key={g}
                      style={{ left: `${(g / RACE_DISTANCE) * 100}%` }}
                      className="pointer-events-none absolute inset-y-0 flex items-center text-amber-300/60"
                      title={`เมฆพายุ ${g}m`}
                    >
                      <CloudLightning className="h-3.5 w-3.5" />
                    </div>
                  ))}
                  <div
                    style={{ width: `${Math.max(4, pct)}%` }}
                    className={`flex h-full items-center justify-end pr-1.5 transition-all duration-150 ${racer.color}`}
                  >
                    <Rocket className="h-3.5 w-3.5 text-white" />
                  </div>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-sky-200">{statusMsg}</span>
            <button
              type="button"
              disabled={paused || finished || nitro < 100}
              onClick={triggerNitro}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              จุด NITRO OVERDRIVE (Space)
            </button>
          </div>
        </div>
      </div>

      {finished ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">เข้าเส้นชัยอันดับที่ {finalRank} จาก 4 ลำ!</h3>
            <div className="mt-2 flex items-center justify-center gap-1">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`h-5 w-5 ${
                    s <= (finalRank === 1 ? 3 : finalRank === 2 ? 2 : 1)
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-200'
                  }`}
                />
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              ความเร็วสูงสุด {topSpeedKnots} นอต · ฝ่าพายุ {stormsCleared}/3 ด่าน · ไนโตร {nitroUsedCount} ครั้ง · แม่นยำ {accuracy}%
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              แข่งรอบใหม่
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              กลับหน้า Game Arena
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-sky-700">
              โจทย์เร่งเครื่องยนต์วิชา{currentQuestion.subjectTh} · กด 1–4 หรือคลิกคำตอบ
            </span>
            <span className="tabular-nums">คอมโบ x{combo} · แม่นยำ {accuracy}%</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 sm:text-lg">{currentQuestion.prompt}</h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {currentQuestion.choices.map((ch, idx) => (
              <button
                key={idx}
                type="button"
                disabled={paused}
                onClick={() => handleAnswer(idx)}
                className="flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 transition-colors hover:border-sky-400 hover:bg-sky-50"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <span>{ch}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
