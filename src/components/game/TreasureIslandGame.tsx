import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  Crown,
  Dices,
  Flame,
  Gem,
  RotateCcw,
  Shield,
  Star,
  Trophy,
  Wind,
  Zap,
} from 'lucide-react';
import { TREASURE_ISLAND_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playCorrectChime,
  playDiceRoll,
  playTileHop,
  playTreasureGem,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteFourOptions,
} from '../../lib/noRepeatQuestionDeck';

export type IslandDeckKey = 'all' | 'math_aptitude' | 'lang_social';

export const ISLAND_DECK_META: Record<
  IslandDeckKey,
  { titleTh: string; subtitleTh: string; badgeText: string }
> = {
  all: {
    titleTh: 'แผนที่เกาะรวม 6 วิชา ม.1',
    subtitleTh: 'ทอยเต๋าฝ่า 24 ช่อง รวมคณิต วิทย์ ไทย อังกฤษ สังคม และความถนัด',
    badgeText: '24 ช่อง · ครบทุกวิชา',
  },
  math_aptitude: {
    titleTh: 'เส้นทางขุมทรัพย์คณิต–ตรรกะ',
    subtitleTh: 'เจาะลึกคำนวณ เศษส่วน ร้อยละ เรขาคณิต และอนุกรมความถนัด',
    badgeText: '24 ช่อง · สายคำนวณ-ตรรกะ',
  },
  lang_social: {
    titleTh: 'เส้นทางวิหารภาษา–วิทย์–สังคม',
    subtitleTh: 'พิชิตคำศัพท์อังกฤษ Grammar ภาษาไทย วิทย์ และสังคมศึกษา',
    badgeText: '24 ช่อง · สายภาษา-สังคม',
  },
};

export interface TreasureIslandResult {
  deckKey: IslandDeckKey;
  victory: boolean;
  score: number;
  tilesReached: number;
  gemsCollected: number;
  turnsUsed: number;
  correctCount: number;
  answeredCount: number;
  maxCombo: number;
  starsEarned: 1 | 2 | 3;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface TreasureIslandGameProps {
  userId?: string;
  deckKey: IslandDeckKey;
  onComplete: (result: TreasureIslandResult) => void;
  onExit: () => void;
}

type TileType = 'start' | 'quiz' | 'gem' | 'zipline' | 'storm' | 'shield' | 'boss';

interface BoardTile {
  num: number;
  type: TileType;
  labelTh: string;
}

const BOARD_TILES: BoardTile[] = Array.from({ length: 24 }, (_, i) => {
  const num = i + 1;
  if (num === 1) return { num, type: 'start', labelTh: 'ท่าเรือ' };
  if (num === 24) return { num, type: 'boss', labelTh: 'วิหาร ม.1' };
  if ([5, 11, 17, 21].includes(num)) return { num, type: 'gem', labelTh: 'หีบอัญมณี' };
  if ([4, 13].includes(num)) return { num, type: 'zipline', labelTh: 'ซิปไลน์ +3' };
  if ([8, 16, 20].includes(num)) return { num, type: 'storm', labelTh: 'พายุทราย' };
  if ([7, 15].includes(num)) return { num, type: 'shield', labelTh: 'โล่เกาะ' };
  return { num, type: 'quiz', labelTh: `ด่าน ${num}` };
});

interface IslandQuestion {
  id: string;
  group: 'math_aptitude' | 'lang_social';
  subjectTh: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: number;
}

const ISLAND_QUESTIONS: IslandQuestion[] = [
  { id: 'ti-1', group: 'math_aptitude', subjectTh: 'คณิต', prompt: 'อนุกรม 3, 6, 12, 24, ___ ตัวถัดไปคือข้อใด', choices: ['36', '42', '48', '54'], correctIndex: 2 },
  { id: 'ti-2', group: 'math_aptitude', subjectTh: 'คณิต', prompt: 'สินค้าราคา 400 บาท ลดราคา 15% ต้องจ่ายกี่บาท', choices: ['320 บาท', '340 บาท', '350 บาท', '360 บาท'], correctIndex: 1 },
  { id: 'ti-3', group: 'math_aptitude', subjectTh: 'คณิต', prompt: 'ค่าเฉลี่ยของ 12, 16, 20 และ 24 เท่ากับเท่าไร', choices: ['16', '17', '18', '19'], correctIndex: 2 },
  { id: 'ti-4', group: 'math_aptitude', subjectTh: 'ตรรกะ', prompt: 'เอสูงกว่าบี ซีเตี้ยกว่าบี ใครสูงที่สุด', choices: ['เอ', 'บี', 'ซี', 'สูงเท่ากัน'], correctIndex: 0 },
  { id: 'ti-5', group: 'math_aptitude', subjectTh: 'คณิต', prompt: 'สี่เหลี่ยมผืนผ้ากว้าง 7 ซม. ยาว 12 ซม. มีพื้นที่กี่ ตร.ซม.', choices: ['38', '74', '84', '96'], correctIndex: 2 },
  { id: 'ti-6', group: 'math_aptitude', subjectTh: 'คณิต', prompt: '3/4 + 5/8 เท่ากับข้อใด', choices: ['8/12', '11/8', '9/8', '7/8'], correctIndex: 1 },
  { id: 'ti-7', group: 'math_aptitude', subjectTh: 'ตรรกะ', prompt: 'แบบรูป 2, 5, 10, 17, 26, ___ ตัวถัดไปคือข้อใด', choices: ['35', '36', '37', '38'], correctIndex: 2 },
  { id: 'ti-8', group: 'math_aptitude', subjectTh: 'คณิต', prompt: 'ถ้า 5x = 65 แล้ว x + 7 มีค่าเท่าไร', choices: ['18', '20', '22', '24'], correctIndex: 1 },
  { id: 'ti-9', group: 'lang_social', subjectTh: 'วิทย์', prompt: 'ส่วนใดของเซลล์พืชที่มีคลอโรฟิลล์ช่วยสังเคราะห์ด้วยแสง', choices: ['นิวเคลียส', 'คลอโรพลาสต์', 'ผนังเซลล์', 'แวคิวโอล'], correctIndex: 1 },
  { id: 'ti-10', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'He ___ his homework before dinner yesterday.', choices: ['finish', 'finishes', 'finished', 'finishing'], correctIndex: 2 },
  { id: 'ti-11', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'Which month comes right after August?', choices: ['July', 'September', 'October', 'November'], correctIndex: 1 },
  { id: 'ti-12', group: 'lang_social', subjectTh: 'ไทย', prompt: 'คำว่า "บรรเทา" ออกเสียงพยางค์แรกอย่างไร', choices: ['บัน', 'บรร', 'บอน', 'บะ'], correctIndex: 0 },
  { id: 'ti-13', group: 'lang_social', subjectTh: 'ไทย', prompt: 'ข้อใดคือความหมายของสำนวน "กิ่งทองใบหยก"', choices: ['ความร่ำรวยมั่งคั่ง', 'คู่บ่าวสาวที่เหมาะสมกัน', 'เพื่อนที่รักกันมาก', 'ของหายากมีราคาแพง'], correctIndex: 1 },
  { id: 'ti-14', group: 'lang_social', subjectTh: 'สังคม', prompt: 'ทะเลอันดามันอยู่ทางทิศใดของภาคใต้ประเทศไทย', choices: ['ทิศตะวันออก', 'ทิศตะวันตก', 'ทิศเหนือ', 'ทิศใต้'], correctIndex: 1 },
  { id: 'ti-15', group: 'lang_social', subjectTh: 'สังคม', prompt: 'ประชาคมอาเซียน (ASEAN) มีประเทศสมาชิกหลักกี่ประเทศในเอเชียตะวันออกเฉียงใต้', choices: ['8 ประเทศ', '10 ประเทศ', '12 ประเทศ', '15 ประเทศ'], correctIndex: 1 },
  { id: 'ti-16', group: 'lang_social', subjectTh: 'วิทย์', prompt: 'กระดาษลิตมัสสีน้ำเงินเปลี่ยนเป็นสีแดงเมื่อทดสอบกับสารชนิดใด', choices: ['สารละลายกรด', 'สารละลายเบส', 'น้ำกลั่นบริสุทธิ์', 'น้ำเกลือ'], correctIndex: 0 },
];

const MAX_TURNS = 20;

export const TreasureIslandGame: React.FC<TreasureIslandGameProps> = ({
  userId,
  deckKey,
  onComplete,
  onExit,
}) => {
  const deckMeta = ISLAND_DECK_META[deckKey];
  const deckPool = useMemo(
    () =>
      deckKey === 'all'
        ? ISLAND_QUESTIONS
        : ISLAND_QUESTIONS.filter((q) => q.group === deckKey),
    [deckKey]
  );
  const questions = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'treasure_island',
      deckKey,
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
  }, [deckKey, deckPool, userId]);

  const [tilePos, setTilePos] = useState(1);
  const [turnsUsed, setTurnsUsed] = useState(0);
  const [diceVal, setDiceVal] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [shields, setShields] = useState(1);
  const [gemsCollected, setGemsCollected] = useState(0);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [qIndex, setQIndex] = useState(0);
  const [activeTileChallenge, setActiveTileChallenge] = useState<BoardTile | null>(null);
  const [collectedGemsSet, setCollectedGemsSet] = useState<Set<number>>(() => new Set());
  const [finished, setFinished] = useState(false);
  const [won, setWon] = useState(false);
  const [logMsg, setLogMsg] = useState('กดทอยลูกเต๋าเพื่อออกสำรวจเกาะมหาสมบัติสู่ช่องที่ 24!');
  const [bgFailed, setBgFailed] = useState(false);

  const startMsRef = useRef(Date.now());
  const completedRef = useRef(false);

  const currentQuestion = questions[qIndex % questions.length];

  const finishExpedition = useCallback(
    (
      victory: boolean,
      finalTile: number,
      finalScore: number,
      gems: number,
      turns: number,
      corr: number,
      ans: number,
      mCombo: number
    ) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setFinished(true);
      setWon(victory);
      if (victory) playVictoryFanfare();

      const starsEarned: 1 | 2 | 3 = victory && gems >= 2 ? 3 : victory || finalTile >= 16 ? 2 : 1;
      const baseCoins = Math.min(44, corr * 4);
      const gemCoins = Math.min(24, gems * 6);
      const victoryCoins = victory ? 24 : Math.min(14, Math.floor(finalTile / 2));
      const coinsEarned = Math.min(95, baseCoins + gemCoins + victoryCoins);
      const xpEarned = Math.min(145, corr * 7 + gems * 12 + (victory ? 35 : finalTile));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (baseCoins > 0) coinBreakdown.push({ label: `ตอบถูก ${corr} ข้อ`, coins: baseCoins });
      if (gemCoins > 0) coinBreakdown.push({ label: `อัญมณี ${gems} เม็ด`, coins: gemCoins });
      coinBreakdown.push({
        label: victory ? 'โบนัสพิชิตวิหารทองคำ ม.1' : `สำรวจถึงช่อง ${finalTile}/24`,
        coins: victoryCoins,
      });

      onComplete({
        deckKey,
        victory,
        score: finalScore,
        tilesReached: finalTile,
        gemsCollected: gems,
        turnsUsed: turns,
        correctCount: corr,
        answeredCount: ans,
        maxCombo: mCombo,
        starsEarned,
        activeSec: Math.max(1, Math.round((Date.now() - startMsRef.current) / 1000)),
        coinsEarned,
        xpEarned,
        coinBreakdown,
      });
    },
    [deckKey, onComplete]
  );

  const handleRollDice = () => {
    if (rolling || activeTileChallenge || finished) return;
    if (turnsUsed >= MAX_TURNS) {
      finishExpedition(false, tilePos, score, gemsCollected, turnsUsed, correctCount, answeredCount, maxCombo);
      return;
    }

    setRolling(true);
    playDiceRoll();
    const rolled = Math.floor(Math.random() * 6) + 1;
    const nextTurns = turnsUsed + 1;
    setTurnsUsed(nextTurns);

    window.setTimeout(() => {
      setDiceVal(rolled);
      const target = Math.min(24, tilePos + rolled);
      setTilePos(target);
      playTileHop();
      setRolling(false);

      const tile = BOARD_TILES[target - 1];
      if (tile.type === 'shield') {
        setShields((s) => Math.min(3, s + 1));
        setScore((sc) => sc + 60);
        setLogMsg(`ทอยได้ ${rolled} · เก็บโล่ป้องกันพายุทราย +1 ชิ้น!`);
        if (nextTurns >= MAX_TURNS) {
          finishExpedition(false, target, score + 60, gemsCollected, nextTurns, correctCount, answeredCount, maxCombo);
        }
      } else if (tile.type === 'zipline') {
        const zipped = Math.min(24, target + 3);
        setTilePos(zipped);
        setScore((sc) => sc + 80);
        playTreasureGem();
        setLogMsg(`ทอยได้ ${rolled} · โหนซิปไลน์ทางลัด +3 ช่อง พุ่งสู่ช่องที่ ${zipped}!`);
        setActiveTileChallenge(BOARD_TILES[zipped - 1]);
      } else if (tile.type === 'storm' && shields > 0) {
        setShields((s) => s - 1);
        setLogMsg(`ทอยได้ ${rolled} · ใช้โล่เกาะป้องกันพายุทรายสำเร็จ! ทอยต่อได้เลย`);
        if (nextTurns >= MAX_TURNS) {
          finishExpedition(false, target, score, gemsCollected, nextTurns, correctCount, answeredCount, maxCombo);
        }
      } else {
        setLogMsg(`ทอยได้ ${rolled} · เดินมาถึงช่องที่ ${target} (${tile.labelTh}) — ตอบโจทย์เพื่อรับรางวัล!`);
        setActiveTileChallenge(tile);
      }
    }, 340);
  };

  const handleAnswerTile = (choiceIdx: number) => {
    if (!activeTileChallenge || !currentQuestion) return;
    markQuestionCompletedInDeck({
      userId,
      modeKey: 'treasure_island',
      deckKey,
      questionId: currentQuestion.id,
      poolSize: deckPool.length,
      displayedCorrectIndex: currentQuestion.correctIndex,
    });
    const isCorrect = choiceIdx === currentQuestion.correctIndex;
    const nextAns = answeredCount + 1;
    setAnsweredCount(nextAns);
    setQIndex((i) => i + 1);

    let nextCorr = correctCount;
    let nextCombo = combo;
    let nextMaxCombo = maxCombo;
    let nextScore = score;
    let nextGems = gemsCollected;
    let nextTile = tilePos;

    if (isCorrect) {
      nextCorr += 1;
      nextCombo += 1;
      nextMaxCombo = Math.max(nextMaxCombo, nextCombo);
      setCorrectCount(nextCorr);
      setCombo(nextCombo);
      setMaxCombo(nextMaxCombo);
      playCorrectChime(nextCombo);

      if (activeTileChallenge.type === 'boss') {
        nextScore += 300;
        nextGems += 1;
        setScore(nextScore);
        setGemsCollected(nextGems);
        setActiveTileChallenge(null);
        finishExpedition(true, 24, nextScore, nextGems, turnsUsed, nextCorr, nextAns, nextMaxCombo);
        return;
      }

      if (activeTileChallenge.type === 'gem' && !collectedGemsSet.has(activeTileChallenge.num)) {
        const ns = new Set(collectedGemsSet);
        ns.add(activeTileChallenge.num);
        setCollectedGemsSet(ns);
        nextGems += 1;
        nextScore += 180;
        setGemsCollected(nextGems);
        setScore(nextScore);
        playTreasureGem();
        setLogMsg(`เปิดหีบอัญมณีสำเร็จ! +1 อัญมณี +180 แต้ม`);
      } else {
        nextScore += 90 + nextCombo * 15;
        setScore(nextScore);
        setLogMsg(`ยอดเยี่ยม! ตอบถูกคอมโบ x${nextCombo} (+${90 + nextCombo * 15} แต้ม)`);
      }
    } else {
      nextCombo = 0;
      setCombo(0);
      playWrongBuzz();
      if (activeTileChallenge.type === 'storm') {
        nextTile = Math.max(1, tilePos - 2);
        setTilePos(nextTile);
        setLogMsg(`พายุทรายพัดถอย 2 ช่อง! คำตอบคือ "${currentQuestion.choices[currentQuestion.correctIndex]}"`);
      } else if (activeTileChallenge.type === 'boss') {
        nextTile = 21;
        setTilePos(21);
        setLogMsg(`บอสวิหารผลักถอยไปช่อง 21! คำตอบคือ "${currentQuestion.choices[currentQuestion.correctIndex]}"`);
      } else {
        setLogMsg(`ยังไม่ตรง — คำตอบคือ "${currentQuestion.choices[currentQuestion.correctIndex]}" ทอยเต๋าต่อได้เลย!`);
      }
    }

    setActiveTileChallenge(null);
    if (turnsUsed >= MAX_TURNS && nextTile < 24) {
      finishExpedition(false, nextTile, nextScore, nextGems, turnsUsed, nextCorr, nextAns, nextMaxCombo);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTileChallenge) {
        const n = Number(e.key);
        if (n >= 1 && n <= 4) handleAnswerTile(n - 1);
      } else if (e.code === 'Space' && !finished) {
        e.preventDefault();
        handleRollDice();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleRestart = () => {
    completedRef.current = false;
    startMsRef.current = Date.now();
    setTilePos(1);
    setTurnsUsed(0);
    setDiceVal(null);
    setRolling(false);
    setShields(1);
    setGemsCollected(0);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setQIndex(0);
    setActiveTileChallenge(null);
    setCollectedGemsSet(new Set());
    setFinished(false);
    setWon(false);
    setLogMsg('เริ่มออกเรือสำรวจเกาะรอบใหม่!');
  };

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
            <div className="text-xs font-bold text-slate-900">เกาะมหาสมบัติความรู้</div>
            <div className="text-[11px] text-slate-500">{deckMeta.titleTh}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
          <span className="flex items-center gap-1 text-amber-700">
            <Compass className="h-4 w-4" />
            ช่อง {tilePos}/24
          </span>
          <span className="flex items-center gap-1 text-emerald-700">
            <Gem className="h-4 w-4" />
            อัญมณี {gemsCollected}
          </span>
          <span className="flex items-center gap-1 text-sky-700">
            <Shield className="h-4 w-4" />
            โล่ {shields}
          </span>
          <span className="text-slate-700">
            เทิร์น {turnsUsed}/{MAX_TURNS}
          </span>
          <span className="flex items-center gap-1 text-slate-900">
            <Flame className="h-4 w-4 text-amber-500" />
            {score} แต้ม
          </span>
        </div>
      </div>

      {/* 24-Tile Board */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-4 text-white">
        {!bgFailed && (
          <img
            src={TREASURE_ISLAND_IMAGE_SRC}
            alt="แผนที่เกาะมหาสมบัติความรู้"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
          />
        )}

        <div className="relative z-10 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {BOARD_TILES.map((tile) => {
            const isHere = tilePos === tile.num;
            const passed = tile.num < tilePos;
            return (
              <div
                key={tile.num}
                className={`relative flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-transform ${
                  isHere
                    ? 'border-amber-300 bg-amber-500 text-slate-950 scale-105 shadow-lg'
                    : tile.type === 'boss'
                    ? 'border-amber-400/70 bg-amber-950/90 text-amber-200'
                    : tile.type === 'gem'
                    ? 'border-emerald-400/60 bg-emerald-950/85 text-emerald-200'
                    : tile.type === 'zipline'
                    ? 'border-sky-400/60 bg-sky-950/85 text-sky-200'
                    : tile.type === 'storm'
                    ? 'border-rose-400/60 bg-rose-950/85 text-rose-200'
                    : passed
                    ? 'border-slate-700 bg-slate-900/60 text-slate-400'
                    : 'border-slate-700/80 bg-slate-900/85 text-slate-200'
                }`}
              >
                <div className="font-mono text-[10px] font-bold opacity-80">#{tile.num}</div>
                <div className="mt-0.5 flex items-center gap-1 text-[11px] font-bold whitespace-nowrap">
                  {tile.type === 'boss' && <Crown className="h-3 w-3" />}
                  {tile.type === 'gem' && <Gem className="h-3 w-3" />}
                  {tile.type === 'zipline' && <Zap className="h-3 w-3" />}
                  {tile.type === 'storm' && <Wind className="h-3 w-3" />}
                  {tile.type === 'shield' && <Shield className="h-3 w-3" />}
                  <span>{tile.labelTh}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-amber-200">{logMsg}</span>
          {!finished && !activeTileChallenge && (
            <button
              type="button"
              disabled={rolling}
              onClick={handleRollDice}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Dices className="h-4 w-4" />
              {rolling ? 'กำลังทอยลูกเต๋า...' : diceVal ? `ทอยลูกเต๋าต่อ (ล่าสุด ${diceVal})` : 'ทอยลูกเต๋า (Space)'}
            </button>
          )}
        </div>
      </div>

      {finished ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">
              {won ? 'พิชิตยอดวิหารทองคำ ม.1 สำเร็จ!' : `จบการสำรวจที่ช่อง ${tilePos}/24`}
            </h3>
            <div className="mt-2 flex items-center justify-center gap-1">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`h-5 w-5 ${
                    s <= (won && gemsCollected >= 2 ? 3 : won || tilePos >= 16 ? 2 : 1)
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-200'
                  }`}
                />
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              คะแนน {score} · อัญมณี {gemsCollected} เม็ด · ตอบถูก {correctCount}/{answeredCount} ข้อ
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 text-sm font-bold text-white hover:bg-amber-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              สำรวจเกาะอีกรอบ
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
      ) : activeTileChallenge ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="text-xs font-bold text-amber-700">
            ภารกิจช่อง #{activeTileChallenge.num} ({activeTileChallenge.labelTh}) · วิชา{currentQuestion.subjectTh}
          </div>
          <h3 className="text-base font-bold text-slate-900 sm:text-lg">{currentQuestion.prompt}</h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {currentQuestion.choices.map((ch, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleAnswerTile(idx)}
                className="flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 hover:border-amber-400 hover:bg-amber-50"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <span>{ch}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};
