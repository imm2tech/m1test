import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Flame,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import { ALCHEMY_FORGE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playPotionBrew,
  playPotionFizzle,
  playVialDrop,
  playVictoryFanfare,
} from '../../lib/gameSoundFx';
import {
  cryptoShuffle,
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
} from '../../lib/noRepeatQuestionDeck';

export type AlchemyDeckKey = 'all' | 'math' | 'science' | 'english';

export const ALCHEMY_DECK_META: Array<{
  key: AlchemyDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'ตำราปรุงยารวม 3 วิชาหลัก',
    subtitleTh: 'ผสมสูตรคณิต วิทย์ และประโยคอังกฤษ สะสมหม้อทองคำ ×2',
  },
  {
    key: 'math',
    titleTh: 'ตำราคณิตศาสตร์นักแปรธาตุ',
    subtitleTh: 'เลือก 2 ขวดตัวเลขหรือสูตรที่รวมกันตรงตามเป้าหมาย',
  },
  {
    key: 'science',
    titleTh: 'ตำราห้องแล็บวิทยาศาสตร์ ป.6',
    subtitleTh: 'จับคู่วัตถุดิบและสมบัติของสาร แรง และระบบนิเวศ',
  },
  {
    key: 'english',
    titleTh: 'ตำราปรุงประโยคภาษาอังกฤษ',
    subtitleTh: 'เลือกคำศัพท์และโครงสร้างไวยากรณ์ให้ตรงความหมาย',
  },
];

export interface AlchemyForgeResult {
  deckKey: AlchemyDeckKey;
  deckTitleTh: string;
  victory: boolean;
  potionsBrewed: number;
  goldenBrews: number;
  alchemyScore: number;
  stars: 1 | 2 | 3;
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

interface AlchemyForgeGameProps {
  userId?: string;
  initialDeck: AlchemyDeckKey;
  bestAlchemyScore: number;
  petName: string;
  onComplete: (result: AlchemyForgeResult) => void;
  onExit: () => void;
}

interface AlchemyRecipe {
  id: string;
  deck: 'math' | 'science' | 'english';
  potionNameTh: string;
  instructionTh: string;
  vials: string[]; // 6 vials
  requiredIndices: [number, number]; // 2 vials needed in any order
  explanationTh: string;
}

const ALCHEMY_RECIPES: AlchemyRecipe[] = [
  { id: 'al-1', deck: 'math', potionNameTh: 'น้ำยาผลบวก 100', instructionTh: 'เลือก 2 ขวดที่บวกกันได้เท่ากับ 100', vials: ['36', '64', '42', '55', '28', '71'], requiredIndices: [0, 1], explanationTh: '36 + 64 = 100' },
  { id: 'al-2', deck: 'math', potionNameTh: 'น้ำยาสูตรพื้นที่สามเหลี่ยม', instructionTh: 'เลือก 2 องค์ประกอบหลักในสูตรพื้นที่สามเหลี่ยม (½ × ? × ?)', vials: ['ฐาน', 'ความสูง', 'เส้นรอบวง', 'ปริมาตร', 'รัศมี', 'มุมฉาก'], requiredIndices: [0, 1], explanationTh: 'พื้นที่สามเหลี่ยม = ½ × ฐาน × สูง' },
  { id: 'al-3', deck: 'math', potionNameTh: 'น้ำยาจำนวนเฉพาะคู่แรก', instructionTh: 'เลือก 2 ขวดที่เป็นจำนวนเฉพาะ', vials: ['15', '17', '21', '23', '27', '33'], requiredIndices: [1, 3], explanationTh: '17 และ 23 เป็นจำนวนเฉพาะ' },
  { id: 'al-4', deck: 'math', potionNameTh: 'น้ำยาเศษส่วนเท่ากัน', instructionTh: 'เลือก 2 ขวดที่มีค่าเท่ากับ 0.5', vials: ['1/2', '3/5', '50%', '2/5', '3/4', '1/4'], requiredIndices: [0, 2], explanationTh: '1/2 = 50% = 0.5' },
  { id: 'al-5', deck: 'math', potionNameTh: 'น้ำยาผลคูณ 72', instructionTh: 'เลือก 2 ขวดที่คูณกันได้ 72', vials: ['8', '9', '7', '11', '6', '13'], requiredIndices: [0, 1], explanationTh: '8 × 9 = 72' },
  { id: 'al-6', deck: 'math', potionNameTh: 'น้ำยาตัวประกอบของ 18', instructionTh: 'เลือก 2 ขวดที่หาร 18 ลงตัวทั้งคู่', vials: ['4', '6', '5', '9', '7', '8'], requiredIndices: [1, 3], explanationTh: '18 ÷ 6 = 3 และ 18 ÷ 9 = 2' },
  { id: 'al-7', deck: 'science', potionNameTh: 'น้ำยาสังเคราะห์ด้วยแสง', instructionTh: 'เลือก 2 วัตถุดิบหลักที่พืชใช้สร้างอาหาร', vials: ['น้ำ', 'CO₂', 'น้ำมัน', 'ดินเหนียว', 'เหล็ก', 'เกลือแกง'], requiredIndices: [0, 1], explanationTh: 'พืชใช้น้ำ + คาร์บอนไดออกไซด์ + แสงแดด' },
  { id: 'al-8', deck: 'science', potionNameTh: 'น้ำยาตัวนำไฟฟ้า', instructionTh: 'เลือก 2 วัสดุที่นำไฟฟ้าได้ดี', vials: ['ทองแดง', 'พลาสติก', 'ยางลบ', 'อะลูมิเนียม', 'ไม้แห้ง', 'แก้ว'], requiredIndices: [0, 3], explanationTh: 'โลหะอย่างทองแดงและอะลูมิเนียมนำไฟฟ้าได้ดี' },
  { id: 'al-9', deck: 'science', potionNameTh: 'น้ำยาดาวเคราะห์ชั้นใน', instructionTh: 'เลือก 2 ดาวเคราะห์หินที่อยู่ใกล้ดวงอาทิตย์', vials: ['ดาวพุธ', 'ดาวเสาร์', 'ดาวศุกร์', 'ดาวเนปจูน', 'ดาวยูเรนัส', 'ดาวพฤหัสฯ'], requiredIndices: [0, 2], explanationTh: 'ดาวพุธและดาวศุกร์เป็นดาวเคราะห์หินชั้นใน' },
  { id: 'al-10', deck: 'science', potionNameTh: 'น้ำยาสารอาหารให้พลังงาน', instructionTh: 'เลือก 2 หมู่สารอาหารที่ให้พลังงานแก่ร่างกาย', vials: ['วิตามิน', 'คาร์โบไฮเดรต', 'เกลือแร่', 'ไขมัน', 'น้ำเปล่า', 'ใยอาหาร'], requiredIndices: [1, 3], explanationTh: 'คาร์โบไฮเดรต โปรตีน และไขมันให้พลังงาน' },
  { id: 'al-11', deck: 'science', potionNameTh: 'น้ำยาการเปลี่ยนสถานะของน้ำ', instructionTh: 'เลือก 2 กระบวนการที่น้ำดูดความร้อนเพิ่ม', vials: ['การหลอมเหลว', 'การแข็งตัว', 'การระเหย', 'การควบแน่น', 'การตกผลึก', 'การแช่แข็ง'], requiredIndices: [0, 2], explanationTh: 'น้ำแข็งหลอมเหลวและน้ำระเหยต่างต้องรับความร้อน' },
  { id: 'al-12', deck: 'science', potionNameTh: 'น้ำยาสัตว์เลี้ยงลูกด้วยนม', instructionTh: 'เลือก 2 ชนิดที่เป็นสัตว์เลี้ยงลูกด้วยนม', vials: ['โลมา', 'ฉลาม', 'ค้างคาว', 'นกอินทรี', 'จระเข้', 'กบ'], requiredIndices: [0, 2], explanationTh: 'โลมาและค้างคาวต่างเป็นสัตว์เลี้ยงลูกด้วยนม' },
  { id: 'al-13', deck: 'english', potionNameTh: 'ยาสูตร Present Continuous', instructionTh: 'เลือก 2 คำเติมช่องว่าง: "They ___ ___ soccer now."', vials: ['are', 'is', 'playing', 'played', 'play', 'was'], requiredIndices: [0, 2], explanationTh: 'They are playing soccer now.' },
  { id: 'al-14', deck: 'english', potionNameTh: 'ยาคำตรงข้าม (Antonyms)', instructionTh: 'เลือก 2 คำที่มีความหมายตรงข้ามกัน', vials: ['brave', 'cowardly', 'happy', 'fast', 'sunny', 'clean'], requiredIndices: [0, 1], explanationTh: 'brave (กล้าหาญ) ตรงข้ามกับ cowardly (ขี้ขลาด)' },
  { id: 'al-15', deck: 'english', potionNameTh: 'ยาคำพ้องความหมาย (Synonyms)', instructionTh: 'เลือก 2 คำที่แปลว่า "ใหญ่"', vials: ['enormous', 'tiny', 'huge', 'narrow', 'quiet', 'dry'], requiredIndices: [0, 2], explanationTh: 'enormous และ huge ต่างแปลว่า ใหญ่โต' },
  { id: 'al-16', deck: 'english', potionNameTh: 'ยาสูตร Past Simple', instructionTh: 'เลือก 2 คำที่อยู่ในรูปอดีตกาล (V.2)', vials: ['went', 'go', 'bought', 'buy', 'eat', 'run'], requiredIndices: [0, 2], explanationTh: 'went (go) และ bought (buy) เป็นกริยาช่อง 2' },
  { id: 'al-17', deck: 'english', potionNameTh: 'ยาคำนามนับไม่ได้', instructionTh: 'เลือก 2 คำที่เป็น Uncountable Nouns', vials: ['water', 'apple', 'sugar', 'chair', 'book', 'pencil'], requiredIndices: [0, 2], explanationTh: 'water และ sugar เป็นคำนามนับไม่ได้' },
  { id: 'al-18', deck: 'english', potionNameTh: 'ยาอาชีพและสถานที่', instructionTh: 'เลือก 2 คำที่คู่กัน: ผู้รักษาคนไข้ และ สถานที่ทำงาน', vials: ['doctor', 'hospital', 'pilot', 'bakery', 'farmer', 'library'], requiredIndices: [0, 1], explanationTh: 'A doctor works at a hospital.' },
];

const START_SECONDS = 90;

function shuffleRecipeVials(recipe: AlchemyRecipe): AlchemyRecipe {
  const order = cryptoShuffle(recipe.vials.map((_, idx) => idx));
  const nextVials = order.map((origIdx) => recipe.vials[origIdx]);
  const nextReqA = order.indexOf(recipe.requiredIndices[0]);
  const nextReqB = order.indexOf(recipe.requiredIndices[1]);
  return {
    ...recipe,
    vials: nextVials,
    requiredIndices: [nextReqA, nextReqB],
  };
}

export const AlchemyForgeGame: React.FC<AlchemyForgeGameProps> = ({
  userId,
  initialDeck,
  bestAlchemyScore,
  petName,
  onComplete,
  onExit,
}) => {
  const deckMeta = useMemo(
    () => ALCHEMY_DECK_META.find((d) => d.key === initialDeck) ?? ALCHEMY_DECK_META[0],
    [initialDeck]
  );

  const deckPool = useMemo(
    () =>
      initialDeck === 'all'
        ? ALCHEMY_RECIPES
        : ALCHEMY_RECIPES.filter((r) => r.deck === initialDeck),
    [initialDeck]
  );

  const [runSeed, setRunSeed] = useState(0);
  const recipes = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'alchemy_forge',
      deckKey: initialDeck,
      pool: deckPool,
      getId: (r) => r.id,
    });
    return drawn.items.map(shuffleRecipeVials);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckPool, initialDeck, runSeed, userId]);

  const [timeLeft, setTimeLeft] = useState(START_SECONDS);
  const [rIndex, setRIndex] = useState(0);
  const [selectedVials, setSelectedVials] = useState<number[]>([]);
  const [potionsBrewed, setPotionsBrewed] = useState(0);
  const [goldenBrews, setGoldenBrews] = useState(0);
  const [alchemyScore, setAlchemyScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [bgFailed, setBgFailed] = useState(false);

  const activeSecRef = useRef(0);
  const pausedSecRef = useRef(0);
  const completedRef = useRef(false);
  const statsRef = useRef({
    potionsBrewed: 0,
    goldenBrews: 0,
    alchemyScore: 0,
    correctCount: 0,
    totalAttempted: 0,
    maxCombo: 0,
  });
  statsRef.current = { potionsBrewed, goldenBrews, alchemyScore, correctCount, totalAttempted, maxCombo };

  const currentRecipe = recipes[rIndex % recipes.length];
  const isGoldenFever = combo >= 3;

  const finishForge = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setFinished(true);

    const snap = statsRef.current;
    const victory = snap.potionsBrewed >= 6;
    if (victory) playVictoryFanfare();
    const accuracy =
      snap.totalAttempted > 0
        ? Math.round((snap.correctCount / snap.totalAttempted) * 100)
        : 0;
    const stars: 1 | 2 | 3 = snap.potionsBrewed >= 10 ? 3 : snap.potionsBrewed >= 6 ? 2 : 1;

    const brewCoins = Math.min(55, snap.potionsBrewed * 6);
    const goldenCoins = Math.min(24, snap.goldenBrews * 6);
    const bonusCoins = victory ? 14 : 0;
    const coinsEarned = Math.min(95, brewCoins + goldenCoins + bonusCoins);
    const xpEarned = Math.min(145, snap.potionsBrewed * 10 + snap.goldenBrews * 8 + (victory ? 20 : 0));

    const coinBreakdown: Array<{ label: string; coins: number }> = [];
    if (brewCoins > 0) coinBreakdown.push({ label: `ปรุงสำเร็จ ${snap.potionsBrewed} ขวด`, coins: brewCoins });
    if (goldenCoins > 0) coinBreakdown.push({ label: `หม้อทองคำ ×2 (${snap.goldenBrews} ครั้ง)`, coins: goldenCoins });
    if (bonusCoins > 0) coinBreakdown.push({ label: 'โบนัสนักแปรธาตุ', coins: bonusCoins });

    onComplete({
      deckKey: initialDeck,
      deckTitleTh: deckMeta.titleTh,
      victory,
      potionsBrewed: snap.potionsBrewed,
      goldenBrews: snap.goldenBrews,
      alchemyScore: snap.alchemyScore,
      stars,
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
  }, [deckMeta.titleTh, initialDeck, onComplete]);

  useEffect(() => {
    if (finished) return;
    const timer = window.setInterval(() => {
      if (paused) {
        pausedSecRef.current += 1;
        return;
      }
      activeSecRef.current += 1;
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.setTimeout(() => finishForge(), 20);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [finishForge, finished, paused]);

  const handleVialClick = (idx: number) => {
    if (paused || finished) return;
    if (selectedVials.includes(idx)) {
      setSelectedVials((prev) => prev.filter((i) => i !== idx));
      return;
    }
    playVialDrop();
    const nextSel = [...selectedVials, idx];
    if (nextSel.length < 2) {
      setSelectedVials(nextSel);
      return;
    }

    // Evaluate 2-vial brew immediately
    const [a, b] = nextSel;
    const [reqA, reqB] = currentRecipe.requiredIndices;
    const isMatch = (a === reqA && b === reqB) || (a === reqB && b === reqA);

    markQuestionCompletedInDeck({
      userId,
      modeKey: 'alchemy_forge',
      deckKey: initialDeck,
      questionId: currentRecipe.id,
      poolSize: deckPool.length,
    });

    setTotalAttempted((n) => n + 1);
    setSelectedVials([]);
    setRIndex((i) => i + 1);

    if (isMatch) {
      const nextCombo = combo + 1;
      const feverActive = nextCombo >= 3;
      const pts = feverActive ? 160 : 80;
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));
      setCorrectCount((c) => c + 1);
      setPotionsBrewed((p) => p + 1);
      setAlchemyScore((s) => s + pts);
      if (feverActive) {
        setGoldenBrews((g) => g + 1);
        setTimeLeft((t) => Math.min(120, t + 5));
      }
      playPotionBrew(feverActive);
      setFeedback({
        ok: true,
        text: `ปรุง "${currentRecipe.potionNameTh}" สำเร็จ! +${pts} แต้ม${
          feverActive ? ' · หม้อทองคำ ×2 (+5 วิ!)' : ''
        } (${currentRecipe.explanationTh})`,
      });
    } else {
      setCombo(0);
      playPotionFizzle();
      setFeedback({
        ok: false,
        text: `สูตรยังไม่ตรง — ต้องใช้ "${currentRecipe.vials[reqA]}" + "${currentRecipe.vials[reqB]}" (${currentRecipe.explanationTh})`,
      });
    }
  };

  const handleRestart = () => {
    completedRef.current = false;
    activeSecRef.current = 0;
    pausedSecRef.current = 0;
    setRunSeed((s) => s + 1);
    setTimeLeft(START_SECONDS);
    setRIndex(0);
    setSelectedVials([]);
    setPotionsBrewed(0);
    setGoldenBrews(0);
    setAlchemyScore(0);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setTotalAttempted(0);
    setPaused(false);
    setFinished(false);
    setFeedback(null);
  };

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
            <div className="text-xs font-bold text-slate-900">ห้องปรุงยาแห่งนักปราชญ์ ({petName})</div>
            <div className="text-[11px] text-slate-500">
              {deckMeta.titleTh} · สถิติสูงสุด {bestAlchemyScore} แต้ม
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
          <span className={`flex items-center gap-1 ${timeLeft <= 15 ? 'text-rose-700' : 'text-slate-700'}`}>
            <Clock className="h-4 w-4" />
            เวลาเกมรวมเหลือ {timeLeft} วิ
          </span>
          <span className="flex items-center gap-1 text-teal-700">
            <FlaskConical className="h-4 w-4" />
            {potionsBrewed} ขวด
          </span>
          <span className="text-slate-900">{alchemyScore} แต้ม</span>
          <span className="flex items-center gap-1 text-amber-700">
            <Flame className="h-4 w-4 text-amber-500" />
            x{combo}
          </span>
          {!finished && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'ปรุงต่อ' : 'พัก'}
            </button>
          )}
        </div>
      </div>

      {finished ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">
              ปรุงยาสำเร็จทั้งหมด {potionsBrewed} ขวด ({alchemyScore} แต้ม)
            </h3>
            <div className="mt-2 flex items-center justify-center gap-1">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`h-5 w-5 ${
                    s <= (potionsBrewed >= 10 ? 3 : potionsBrewed >= 6 ? 2 : 1)
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-200'
                  }`}
                />
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              หม้อทองคำ ×2 จำนวน {goldenBrews} ครั้ง · แม่นยำ {accuracy}% · คอมโบสูงสุด x{maxCombo}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-sm font-bold text-white hover:bg-teal-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              ปรุงยารอบใหม่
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
        <div className="space-y-4">
          {/* Brass Cauldron Stage */}
          <div
            className={`relative overflow-hidden rounded-2xl border p-5 text-white transition-colors ${
              isGoldenFever
                ? 'border-amber-400 bg-amber-950'
                : 'border-slate-800 bg-slate-950'
            }`}
          >
            {!bgFailed && (
              <img
                src={ALCHEMY_FORGE_IMAGE_SRC}
                alt="ห้องปรุงยาแห่งนักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setBgFailed(true)}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
              />
            )}
            <div className="relative z-10 flex flex-col items-center text-center space-y-2">
              <div className="text-xs font-semibold text-teal-300">
                {isGoldenFever ? 'สถานะหม้อทองคำ ×2 เปิดใช้งาน! (+5 วิ ทุกขวดที่ปรุงสำเร็จ)' : 'เลือกขวดวัตถุดิบ 2 ขวดลงหม้อทองเหลือง'}
              </div>
              <h3 className="text-xl font-bold">{currentRecipe.potionNameTh}</h3>
              <p className="text-sm text-slate-200">{currentRecipe.instructionTh}</p>

              <div className="mt-2 flex items-center gap-3">
                {[0, 1].map((slot) => {
                  const vialIdx = selectedVials[slot];
                  return (
                    <div
                      key={slot}
                      className={`flex min-h-[44px] min-w-[130px] items-center justify-center rounded-xl border px-3 py-2 text-xs font-bold ${
                        vialIdx !== undefined
                          ? 'border-teal-300 bg-teal-900/90 text-teal-100'
                          : 'border-dashed border-slate-600 bg-slate-900/60 text-slate-400'
                      }`}
                    >
                      {vialIdx !== undefined ? (
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-teal-300" />
                          {currentRecipe.vials[vialIdx]}
                        </span>
                      ) : (
                        `วัตถุดิบที่ ${slot + 1}`
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 6 Ingredient Vials Shelf */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {currentRecipe.vials.map((label, idx) => {
                const picked = selectedVials.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={paused}
                    onClick={() => handleVialClick(idx)}
                    className={`flex min-h-[54px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-colors ${
                      picked
                        ? 'border-teal-500 bg-teal-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-teal-400 hover:bg-teal-50'
                    }`}
                  >
                    <FlaskConical className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <div
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  feedback.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
