import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Compass,
  Gift,
  KeyRound,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { MAZE_ESCAPE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playChestOpen,
  playCoinCollect,
  playCorrectChime,
  playTowerFloorUp,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteFourOptions,
} from '../../lib/noRepeatQuestionDeck';
import { MathText } from '../MathText';

export type MazeDeckKey = 'all' | 'stem' | 'lang_social';

export const MAZE_DECK_META: Array<{
  key: MazeDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'เขาวงกตรวม 5 วิชา O-NET & ม.1',
    subtitleTh: 'ผจญภัย 5 ชั้น ไขประตูรหัสคณิต วิทย์ ไทย อังกฤษ สังคม ล่าหีบเหรียญลับ',
  },
  {
    key: 'stem',
    titleTh: 'เขาวงกตตรรกะ คณิต–วิทย์',
    subtitleTh: 'เจาะลึกสมการ เศษส่วน ร้อยละ เรขาคณิต ระบบร่างกาย และพลังงาน',
  },
  {
    key: 'lang_social',
    titleTh: 'เขาวงกตภาษาไทย–อังกฤษ–สังคม',
    subtitleTh: 'สะกดคำ สำนวน Grammar ศัพท์ออกสอบ ประวัติศาสตร์ และภูมิศาสตร์ไทย',
  },
];

export interface ScholarMazeResult {
  deckKey: MazeDeckKey;
  deckTitleTh: string;
  victory: boolean;
  floorsCleared: number;
  gatesUnlocked: number;
  chestsCollected: number;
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

interface ScholarMazeGameProps {
  userId?: string;
  initialDeck: MazeDeckKey;
  bestMazeFloor: number;
  petName: string;
  onComplete: (result: ScholarMazeResult) => void;
  onExit: () => void;
}

interface MazeQuestion {
  id: string;
  group: 'stem' | 'lang_social';
  subjectTh: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

// Legend: '#' wall, '.' path, 'S' start, 'G' knowledge gate, 'C' treasure chest, 'E' exit portal
const MAZE_FLOORS: string[][] = [
  [
    'S..#..C',
    '##.#.##',
    '...G...',
    '.#####.',
    '.C...G.',
    '###.##.',
    '.....GE',
  ],
  [
    'S.G...C',
    '.####.#',
    '....#.#',
    '###.G..',
    'C...###',
    '.##...G',
    '....##E',
  ],
  [
    'S..#C..',
    '##.G.##',
    '.....#.',
    '.#####.',
    '.G...C.',
    '.###.##',
    '...G..E',
  ],
  [
    'S.G..#C',
    '####.#.',
    'C....G.',
    '.#####.',
    '....#..',
    '###.G.#',
    '....#.E',
  ],
  [
    'S..G..C',
    '##.##.#',
    'C..#..G',
    '.#.##.#',
    '.G....#',
    '.####.G',
    '......E',
  ],
];

const MAZE_QUESTIONS: MazeQuestion[] = [
  { id: 'mz-1', group: 'stem', subjectTh: 'คณิต', prompt: 'เศษส่วน 3/5 เท่ากับร้อยละเท่าไร', choices: ['30%', '45%', '60%', '75%'], correctIndex: 2, explanation: '3/5 × 100 = 60%' },
  { id: 'mz-2', group: 'stem', subjectTh: 'คณิต', prompt: 'สี่เหลี่ยมจัตุรัสยาวด้านละ 9 ซม. มีเส้นรอบรูปกี่ ซม.', choices: ['18 ซม.', '27 ซม.', '36 ซม.', '81 ซม.'], correctIndex: 2, explanation: 'เส้นรอบรูป = 4 × 9 = 36 ซม.' },
  { id: 'mz-3', group: 'stem', subjectTh: 'คณิต', prompt: 'ค่าของ 2³ + 3² เท่ากับข้อใด', choices: ['13', '15', '17', '19'], correctIndex: 2, explanation: '8 + 9 = 17' },
  { id: 'mz-4', group: 'stem', subjectTh: 'คณิต', prompt: '1 ชั่วโมง 45 นาที คิดเป็นกี่นาที', choices: ['95 นาที', '100 นาที', '105 นาที', '115 นาที'], correctIndex: 2, explanation: '60 + 45 = 105 นาที' },
  { id: 'mz-5', group: 'stem', subjectTh: 'คณิต', prompt: 'จำนวนใดหารด้วย 9 ลงตัว', choices: ['234', '235', '236', '238'], correctIndex: 0, explanation: 'ผลบวกเลขโดด 2+3+4 = 9 หารด้วย 9 ลงตัว' },
  { id: 'mz-6', group: 'stem', subjectTh: 'คณิต', prompt: 'อัตราส่วน 12 : 18 ทำให้เป็นอัตราส่วนอย่างต่ำคือข้อใด', choices: ['2 : 3', '3 : 4', '4 : 6', '6 : 9'], correctIndex: 0, explanation: 'หารทั้งสองข้างด้วย 6 ได้ 2 : 3' },
  { id: 'mz-7', group: 'stem', subjectTh: 'วิทย์', prompt: 'อวัยวะใดในร่างกายทำหน้าที่สูบฉีดเลือดไปเลี้ยงส่วนต่างๆ', choices: ['ปอด', 'หัวใจ', 'ตับ', 'ไต'], correctIndex: 1, explanation: 'หัวใจมี 4 ห้องทำหน้าที่สูบฉีดเลือด' },
  { id: 'mz-8', group: 'stem', subjectTh: 'วิทย์', prompt: 'เสียงเดินทางได้ดีที่สุดในตัวกลางสถานะใด', choices: ['สุญญากาศ', 'แก๊ส', 'ของเหลว', 'ของแข็ง'], correctIndex: 3, explanation: 'อนุภาคของแข็งเรียงชิดกันมากที่สุด เสียงจึงส่งผ่านได้เร็วที่สุด' },
  { id: 'mz-9', group: 'stem', subjectTh: 'วิทย์', prompt: 'ปรากฏการณ์สุริยุปราคาเกิดขึ้นเมื่อวัตถุใดอยู่ตรงกลาง', choices: ['โลก', 'ดวงจันทร์', 'ดวงอาทิตย์', 'ดาวพุธ'], correctIndex: 1, explanation: 'ดวงจันทร์โคจรมาบังแสงอาทิตย์ระหว่างดวงอาทิตย์กับโลก' },
  { id: 'mz-10', group: 'stem', subjectTh: 'วิทย์', prompt: 'วัสดุใดนำความร้อนได้ดีที่สุด', choices: ['ไม้', 'พลาสติก', 'ทองแดง', 'ยาง'], correctIndex: 2, explanation: 'โลหะเช่นทองแดงนำความร้อนได้ดีมาก' },
  { id: 'mz-11', group: 'stem', subjectTh: 'วิทย์', prompt: 'สัตว์ใดเป็นสัตว์เลี้ยงลูกด้วยนมที่ออกลูกเป็นไข่', choices: ['ค้างคาว', 'โลมา', 'ตุ่นปากเป็ด', 'เพนกวิน'], correctIndex: 2, explanation: 'ตุ่นปากเป็ดและตัวกินมดหนามเป็นสัตว์เลี้ยงลูกด้วยนมที่ออกลูกเป็นไข่' },
  { id: 'mz-12', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'We ___ football in the park yesterday.', choices: ['play', 'plays', 'played', 'playing'], correctIndex: 2, explanation: 'yesterday บอกอดีต ใช้ Past Simple (played)' },
  { id: 'mz-13', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'Choose the correct plural form of "child".', choices: ['childs', 'childes', 'children', 'childrens'], correctIndex: 2, explanation: 'child เปลี่ยนรูปพหูพจน์เป็น children' },
  { id: 'mz-14', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'What time is "half past seven"?', choices: ['07:15', '07:30', '07:45', '06:30'], correctIndex: 1, explanation: 'half past seven คือ 7 นาฬิกา 30 นาที' },
  { id: 'mz-15', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'The cat is hiding ___ the bed.', choices: ['under', 'between', 'into', 'across'], correctIndex: 0, explanation: 'under แปลว่า ใต้' },
  { id: 'mz-16', group: 'lang_social', subjectTh: 'ไทย', prompt: 'ข้อใดคือคำไวพจน์ของ "ดวงอาทิตย์"', choices: ['ศศิธร', 'ทินกร', 'วารี', 'พสุธา'], correctIndex: 1, explanation: 'ทินกร = ดวงอาทิตย์ (ศศิธร=ดวงจันทร์, วารี=น้ำ, พสุธา=แผ่นดิน)' },
  { id: 'mz-17', group: 'lang_social', subjectTh: 'ไทย', prompt: 'คำว่า "สวัสดี" มีกี่พยางค์', choices: ['2 พยางค์', '3 พยางค์', '4 พยางค์', '5 พยางค์'], correctIndex: 1, explanation: 'สะ-หวัด-ดี มี 3 พยางค์' },
  { id: 'mz-18', group: 'lang_social', subjectTh: 'ไทย', prompt: 'สำนวน "ขี่ช้างจับตั๊กแตน" หมายถึงข้อใด', choices: ['ลงทุนมากแต่ได้ผลน้อย', 'มีความกล้าหาญ', 'ช่วยเหลือกันทำงานใหญ่', 'รีบร้อนจนงานเสีย'], correctIndex: 0, explanation: 'ลงทุนหรือออกแรงเกินจำเป็นกับเรื่องเล็กน้อย' },
  { id: 'mz-19', group: 'lang_social', subjectTh: 'สังคม', prompt: 'จังหวัดใดอยู่เหนือสุดของประเทศไทย', choices: ['เชียงใหม่', 'เชียงราย', 'แม่ฮ่องสอน', 'น่าน'], correctIndex: 1, explanation: 'อำเภอแม่สาย จังหวัดเชียงราย เป็นจุดเหนือสุดของไทย' },
  { id: 'mz-20', group: 'lang_social', subjectTh: 'สังคม', prompt: 'เครื่องหมายใดบนแผนที่ช่วยบอกระยะทางจริงบนพื้นโลก', choices: ['ทิศ', 'มาตราส่วน', 'สีความสูง', 'เส้นรุ้ง'], correctIndex: 1, explanation: 'มาตราส่วนแสดงอัตราส่วนระหว่างระยะบนแผนที่กับระยะจริง' },
  { id: 'mz-21', group: 'lang_social', subjectTh: 'สังคม', prompt: 'อาณาจักรใดมีราชธานีแห่งแรกในประวัติศาสตร์ชาติไทย', choices: ['สุโขทัย', 'อยุธยา', 'ธนบุรี', 'รัตนโกสินทร์'], correctIndex: 0, explanation: 'กรุงสุโขทัยสถาปนาขึ้นราว พ.ศ. 1792' },
  { id: 'mz-22', group: 'lang_social', subjectTh: 'สังคม', prompt: 'วันรัฐธรรมนูญของประเทศไทยตรงกับวันที่เท่าไร', choices: ['5 ธันวาคม', '10 ธันวาคม', '23 ตุลาคม', '6 เมษายน'], correctIndex: 1, explanation: '10 ธันวาคม พ.ศ. 2475 เป็นวันพระราชทานรัฐธรรมนูญฉบับถาวรฉบับแรก' },
];

export const ScholarMazeGame: React.FC<ScholarMazeGameProps> = ({
  userId,
  initialDeck,
  bestMazeFloor,
  petName,
  onComplete,
  onExit,
}) => {
  const deckMeta = useMemo(
    () => MAZE_DECK_META.find((d) => d.key === initialDeck) ?? MAZE_DECK_META[0],
    [initialDeck]
  );

  const deckPool = useMemo(
    () =>
      initialDeck === 'all'
        ? MAZE_QUESTIONS
        : MAZE_QUESTIONS.filter((q) => q.group === initialDeck),
    [initialDeck]
  );

  const questions = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'maze_escape',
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

  const [floorIdx, setFloorIdx] = useState(0);
  const [pos, setPos] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [openedGates, setOpenedGates] = useState<Set<string>>(() => new Set());
  const [openedChests, setOpenedChests] = useState<Set<string>>(() => new Set());
  const [pendingGate, setPendingGate] = useState<{ r: number; c: number; key: string } | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [gatesUnlocked, setGatesUnlocked] = useState(0);
  const [chestsCollected, setChestsCollected] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [toast, setToast] = useState<string>('ใช้ปุ่มลูกศร / WASD หรือคลิกช่องข้างๆ เพื่อเดินไปยังประตูมิติ (E)');
  const [bgFailed, setBgFailed] = useState(false);

  const activeSecRef = useRef(0);
  const pausedSecRef = useRef(0);
  const completedRef = useRef(false);

  useEffect(() => {
    if (finished) return;
    const t = window.setInterval(() => {
      if (paused) pausedSecRef.current += 0.5;
      else activeSecRef.current += 0.5;
    }, 500);
    return () => window.clearInterval(t);
  }, [finished, paused]);

  const grid = MAZE_FLOORS[floorIdx];
  const activeQuestion = questions[qIndex % questions.length];

  const completeMaze = useCallback(
    (victory: boolean, floorsDone: number, gUnlocked: number, cCollected: number, corr: number, att: number, mCombo: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setFinished(true);
      if (victory) playVictoryFanfare();

      const accuracy = att > 0 ? Math.round((corr / att) * 100) : 0;
      const gateCoins = Math.min(45, gUnlocked * 5);
      const chestCoins = Math.min(24, cCollected * 4);
      const floorCoins = Math.min(20, floorsDone * 4);
      const victoryBonus = victory ? 10 : 0;
      const coinsEarned = Math.min(95, gateCoins + chestCoins + floorCoins + victoryBonus);
      const xpEarned = Math.min(145, gUnlocked * 8 + cCollected * 5 + floorsDone * 14 + (victory ? 20 : 0));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (gateCoins > 0) coinBreakdown.push({ label: `ไขประตูรหัส ${gUnlocked} บาน`, coins: gateCoins });
      if (chestCoins > 0) coinBreakdown.push({ label: `เก็บหีบสมบัติ ${cCollected} ใบ`, coins: chestCoins });
      if (floorCoins > 0) coinBreakdown.push({ label: `ผ่าน ${floorsDone} ชั้น`, coins: floorCoins });
      if (victoryBonus > 0) coinBreakdown.push({ label: 'โบนัสพิชิตเขาวงกต 5 ชั้น', coins: victoryBonus });

      onComplete({
        deckKey: initialDeck,
        deckTitleTh: deckMeta.titleTh,
        victory,
        floorsCleared: floorsDone,
        gatesUnlocked: gUnlocked,
        chestsCollected: cCollected,
        correctCount: corr,
        totalAttempted: att,
        accuracy,
        maxCombo: mCombo,
        activeSec: Math.max(1, Math.round(activeSecRef.current)),
        pausedSec: Math.round(pausedSecRef.current),
        coinsEarned,
        xpEarned,
        coinBreakdown,
      });
    },
    [deckMeta.titleTh, initialDeck, onComplete]
  );

  const tryMove = useCallback(
    (dr: number, dc: number) => {
      if (paused || finished || pendingGate) return;
      const nr = pos.r + dr;
      const nc = pos.c + dc;
      if (nr < 0 || nr >= grid.length || nc < 0 || nc >= grid[0].length) return;
      const cell = grid[nr][nc];
      if (cell === '#') return;

      const tileKey = `${floorIdx}:${nr}:${nc}`;
      if (cell === 'G' && !openedGates.has(tileKey)) {
        setPendingGate({ r: nr, c: nc, key: tileKey });
        setToast('พบประตูรหัส! ตอบคำถามให้ถูกเพื่อปลดล็อกทางผ่าน');
        return;
      }

      setPos({ r: nr, c: nc });
      if (cell === 'C' && !openedChests.has(tileKey)) {
        const nextSet = new Set(openedChests);
        nextSet.add(tileKey);
        setOpenedChests(nextSet);
        setChestsCollected((n) => n + 1);
        playChestOpen();
        setToast('พบหีบสมบัติลับในซอกเขาวงกต! +โบนัสเหรียญ');
      } else if (cell === 'E') {
        const nextFloor = floorIdx + 1;
        if (nextFloor >= MAZE_FLOORS.length) {
          completeMaze(true, MAZE_FLOORS.length, gatesUnlocked, chestsCollected, correctCount, totalAttempted, maxCombo);
        } else {
          playTowerFloorUp(nextFloor === 4);
          setFloorIdx(nextFloor);
          setPos({ r: 0, c: 0 });
          setToast(`ปลดล็อกประตูมิติ! เข้าสู่เขาวงกตชั้นที่ ${nextFloor + 1}/${MAZE_FLOORS.length}`);
        }
      }
    },
    [
      chestsCollected,
      completeMaze,
      correctCount,
      floorIdx,
      gatesUnlocked,
      grid,
      maxCombo,
      openedChests,
      openedGates,
      paused,
      pendingGate,
      pos.c,
      pos.r,
      totalAttempted,
      finished,
    ]
  );

  const handleGateAnswer = (choiceIdx: number) => {
    if (!pendingGate || !activeQuestion) return;
    markQuestionCompletedInDeck({
      userId,
      modeKey: 'maze_escape',
      deckKey: initialDeck,
      questionId: activeQuestion.id,
      poolSize: deckPool.length,
      displayedCorrectIndex: activeQuestion.correctIndex,
    });
    const isCorrect = choiceIdx === activeQuestion.correctIndex;
    setTotalAttempted((n) => n + 1);
    setQIndex((i) => i + 1);

    if (isCorrect) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));
      setCorrectCount((c) => c + 1);
      setGatesUnlocked((g) => g + 1);
      const nextGates = new Set(openedGates);
      nextGates.add(pendingGate.key);
      setOpenedGates(nextGates);
      setPos({ r: pendingGate.r, c: pendingGate.c });
      setPendingGate(null);
      playCorrectChime(nextCombo);
      playCoinCollect();
      setToast(`ไขประตูรหัสสำเร็จ! (${activeQuestion.explanation})`);
    } else {
      setCombo(0);
      playWrongBuzz();
      setToast(`ยังไม่ถูก — คำตอบคือ "${activeQuestion.choices[activeQuestion.correctIndex]}" ลองไขข้อใหม่เพื่อเปิดประตู!`);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (pendingGate) {
        const num = Number(e.key);
        if (num >= 1 && num <= 4) handleGateAnswer(num - 1);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        tryMove(-1, 0);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        tryMove(1, 0);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        tryMove(0, -1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        tryMove(0, 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleRestart = () => {
    completedRef.current = false;
    activeSecRef.current = 0;
    pausedSecRef.current = 0;
    setFloorIdx(0);
    setPos({ r: 0, c: 0 });
    setOpenedGates(new Set());
    setOpenedChests(new Set());
    setPendingGate(null);
    setQIndex(0);
    setPaused(false);
    setFinished(false);
    setCorrectCount(0);
    setTotalAttempted(0);
    setGatesUnlocked(0);
    setChestsCollected(0);
    setCombo(0);
    setMaxCombo(0);
    setToast('เริ่มสำรวจเขาวงกตชั้นที่ 1 ใหม่!');
  };

  const accuracy = totalAttempted > 0 ? Math.round((correctCount / totalAttempted) * 100) : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Header HUD */}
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
            <div className="text-xs font-bold text-slate-900">เขาวงกตมหาปราชญ์ ({petName})</div>
            <div className="text-[11px] text-slate-500">
              {deckMeta.titleTh} · สถิติสูงสุดชั้น {Math.max(bestMazeFloor, floorIdx)}/5
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
          <span className="flex items-center gap-1 text-emerald-700">
            <Compass className="h-4 w-4" />
            ชั้น {floorIdx + 1}/5
          </span>
          <span className="flex items-center gap-1 text-sky-700">
            <KeyRound className="h-4 w-4" />
            ไขแล้ว {gatesUnlocked} ประตู
          </span>
          <span className="flex items-center gap-1 text-amber-700">
            <Gift className="h-4 w-4" />
            หีบ {chestsCollected} ใบ
          </span>
          {!finished && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'เล่นต่อ' : 'พัก'}
            </button>
          )}
        </div>
      </div>

      {finished ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">พิชิตเขาวงกตมหาปราชญ์ครบทั้ง 5 ชั้น!</h3>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              ไขประตู {gatesUnlocked} บาน · หีบสมบัติ {chestsCollected} ใบ · แม่นยำ {accuracy}% · คอมโบสูงสุด x{maxCombo}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              ลุยเขาวงกตอีกรอบ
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Maze Grid */}
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-4 lg:col-span-7">
            {!bgFailed && (
              <img
                src={MAZE_ESCAPE_IMAGE_SRC}
                alt="แผนที่เขาวงกตมหาปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setBgFailed(true)}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
              />
            )}
            <div className="relative z-10 mx-auto grid max-w-[420px] grid-cols-7 gap-1.5">
              {grid.map((row, r) =>
                row.split('').map((cell, c) => {
                  const isPlayer = pos.r === r && pos.c === c;
                  const tileKey = `${floorIdx}:${r}:${c}`;
                  const isLockedGate = cell === 'G' && !openedGates.has(tileKey);
                  const isChest = cell === 'C' && !openedChests.has(tileKey);
                  const isExit = cell === 'E';
                  const isAdjacent = Math.abs(pos.r - r) + Math.abs(pos.c - c) === 1;

                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      disabled={cell === '#' || !isAdjacent || Boolean(pendingGate) || paused}
                      onClick={() => tryMove(r - pos.r, c - pos.c)}
                      className={`flex aspect-square items-center justify-center rounded-lg border text-xs font-bold transition-transform ${
                        cell === '#'
                          ? 'border-slate-800 bg-slate-800/90 text-slate-700 cursor-default'
                          : isPlayer
                          ? 'border-emerald-300 bg-emerald-500 text-white shadow-md scale-105'
                          : isExit
                          ? 'border-amber-300 bg-amber-500/90 text-slate-950'
                          : isLockedGate
                          ? 'border-sky-400 bg-sky-900/90 text-sky-200'
                          : isChest
                          ? 'border-amber-400/70 bg-amber-950/90 text-amber-300'
                          : isAdjacent
                          ? 'border-emerald-500/50 bg-slate-800/75 text-slate-200 hover:bg-slate-700'
                          : 'border-slate-700/70 bg-slate-900/75 text-slate-500'
                      }`}
                    >
                      {isPlayer ? (
                        <Sparkles className="h-4 w-4" />
                      ) : isLockedGate ? (
                        <Lock className="h-4 w-4" />
                      ) : isChest ? (
                        <Gift className="h-4 w-4" />
                      ) : isExit ? (
                        'E'
                      ) : (
                        ''
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="relative z-10 mt-3 text-center text-xs text-emerald-200"><MathText text={toast} /></div>
          </div>

          {/* Right Panel: Gate Riddle OR D-Pad Controls */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 flex flex-col justify-between gap-4">
            {pendingGate ? (
              <div className="space-y-3">
                <div className="text-xs font-bold text-sky-700">
                  ประตูรหัสวิชา{activeQuestion.subjectTh} · กด 1–4 เพื่อตอบ
                </div>
                <h3 className="text-base font-bold text-slate-900"><MathText text={activeQuestion.prompt} /></h3>
                <div className="space-y-2">
                  {activeQuestion.choices.map((ch, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleGateAnswer(idx)}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-left text-xs font-semibold text-slate-800 hover:border-sky-400 hover:bg-sky-50"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-bold text-white">
                        {idx + 1}
                      </span>
                      <span><MathText text={ch} /></span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">แผงบังคับทิศทางของ {petName}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    เดินไปที่ประตูรหัส (ไอคอนแม่กุญแจ) เพื่อตอบคำถาม เก็บหีบสมบัติ และมุ่งสู่ประตูมิติสีทอง (E)
                  </p>
                </div>

                <div className="mx-auto grid w-44 grid-cols-3 gap-2">
                  <div />
                  <button
                    type="button"
                    onClick={() => tryMove(-1, 0)}
                    aria-label="เดินขึ้น"
                    className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <ArrowUp className="h-5 w-5" />
                  </button>
                  <div />
                  <button
                    type="button"
                    onClick={() => tryMove(0, -1)}
                    aria-label="เดินซ้าย"
                    className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => tryMove(1, 0)}
                    aria-label="เดินลง"
                    className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <ArrowDown className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => tryMove(0, 1)}
                    aria-label="เดินขวา"
                    className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <ArrowRight className="h-5 w-5" />
                  </button>
                </div>

                {floorIdx > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      completeMaze(false, floorIdx, gatesUnlocked, chestsCollected, correctCount, totalAttempted, maxCombo)
                    }
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    สรุปผลและรับรางวัลตอนนี้ (ผ่านแล้ว {floorIdx} ชั้น)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
