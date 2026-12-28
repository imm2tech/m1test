import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Flame,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Snowflake,
  Sparkles,
  Swords,
  Trophy,
  Wrench,
  Zap,
} from 'lucide-react';
import { CASTLE_DEFENSE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playBossHit,
  playCoinCollect,
  playCorrectChime,
  playPowerUpSound,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteFourOptions,
} from '../../lib/noRepeatQuestionDeck';
import { MathText } from '../MathText';

export type CastleDeckKey = 'all' | 'stem' | 'lang_social';

export const CASTLE_DECK_META: Array<{
  key: CastleDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'ศึกป้องกันป้อมรวม 5 วิชา ม.1',
    subtitleTh: 'คณิต · วิทย์ · ไทย · อังกฤษ · สังคม ครบทุกแนวออกสอบ 5 คลื่น',
  },
  {
    key: 'stem',
    titleTh: 'ป้อมปราการคณิต–วิทย์เข้มข้น',
    subtitleTh: 'ฝึกคำนวณ ห.ร.ม./ค.ร.น. ร้อยละ เศษส่วน แรง ไฟฟ้า และดาราศาสตร์',
  },
  {
    key: 'lang_social',
    titleTh: 'ป้อมปราการภาษา–สังคม O-NET',
    subtitleTh: 'ฝึกหลักภาษาไทย สำนวน คำศัพท์ Grammar อังกฤษ และสังคมศึกษา',
  },
];

export interface CastleDefenseResult {
  deckKey: CastleDeckKey;
  deckTitleTh: string;
  victory: boolean;
  wavesCleared: number;
  monstersDefeated: number;
  correctCount: number;
  totalAttempted: number;
  accuracy: number;
  maxCombo: number;
  castleHpRemaining: number;
  activeSec: number;
  pausedSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface CastleDefenseGameProps {
  userId?: string;
  initialDeck: CastleDeckKey;
  bestCastleWave: number;
  onComplete: (result: CastleDefenseResult) => void;
  onExit: () => void;
}

interface CastleQuestion {
  id: string;
  group: 'stem' | 'lang_social';
  subjectTh: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: number;
  hint: string;
}

interface LaneMonster {
  id: string;
  lane: 0 | 1 | 2;
  nameTh: string;
  xPct: number; // 95 (right) down to 12 (castle wall)
  hp: number;
  maxHp: number;
  speed: number; // % per second
  isBoss: boolean;
}

const CASTLE_QUESTIONS: CastleQuestion[] = [
  { id: 'cd-1', group: 'stem', subjectTh: 'คณิต', prompt: 'ห.ร.ม. ของ 24 และ 36 เท่ากับข้อใด', choices: ['6', '8', '12', '18'], correctIndex: 2, hint: '24 = 12×2 และ 36 = 12×3' },
  { id: 'cd-2', group: 'stem', subjectTh: 'คณิต', prompt: '25% ของ 320 เท่ากับเท่าไร', choices: ['64', '75', '80', '96'], correctIndex: 2, hint: '25% คือ 1 ใน 4 ของจำนวนทั้งหมด' },
  { id: 'cd-3', group: 'stem', subjectTh: 'คณิต', prompt: 'มุมภายในทั้งสามมุมของรูปสามเหลี่ยมรวมกันกี่องศา', choices: ['90°', '180°', '270°', '360°'], correctIndex: 1, hint: 'เท่ากับมุมตรงพอดี' },
  { id: 'cd-4', group: 'stem', subjectTh: 'คณิต', prompt: 'ค.ร.น. ของ 6, 8 และ 12 คือข้อใด', choices: ['12', '24', '36', '48'], correctIndex: 1, hint: 'หาพหุคูณร่วมที่น้อยที่สุดที่ทั้ง 6, 8, 12 หารลงตัว' },
  { id: 'cd-5', group: 'stem', subjectTh: 'คณิต', prompt: 'ถ้า 3x + 7 = 28 แล้ว x มีค่าเท่าใด', choices: ['5', '6', '7', '9'], correctIndex: 2, hint: '3x = 28 - 7 = 21' },
  { id: 'cd-6', group: 'stem', subjectTh: 'คณิต', prompt: 'พื้นที่รูปสามเหลี่ยมฐาน 14 ซม. สูง 8 ซม. คือข้อใด', choices: ['48 ตร.ซม.', '56 ตร.ซม.', '64 ตร.ซม.', '112 ตร.ซม.'], correctIndex: 1, hint: '½ × ฐาน × สูง' },
  { id: 'cd-7', group: 'stem', subjectTh: 'คณิต', prompt: 'จำนวนเฉพาะที่อยู่ระหว่าง 20 ถึง 30 มีกี่จำนวน', choices: ['1 จำนวน', '2 จำนวน', '3 จำนวน', '4 จำนวน'], correctIndex: 1, hint: 'ได้แก่ 23 และ 29' },
  { id: 'cd-8', group: 'stem', subjectTh: 'คณิต', prompt: '0.75 เขียนเป็นเศษส่วนอย่างต่ำได้อย่างไร', choices: ['3/5', '3/4', '4/5', '7/10'], correctIndex: 1, hint: '75/100 หารด้วย 25 ทั้งเศษและส่วน' },
  { id: 'cd-9', group: 'stem', subjectTh: 'วิทย์', prompt: 'แก๊สใดที่พืชใช้เป็นวัตถุดิบในกระบวนการสังเคราะห์ด้วยแสง', choices: ['ออกซิเจน', 'ไนโตรเจน', 'คาร์บอนไดออกไซด์', 'ไฮโดรเจน'], correctIndex: 2, hint: 'พืชดูดเข้าทางปากใบในเวลากลางวัน' },
  { id: 'cd-10', group: 'stem', subjectTh: 'วิทย์', prompt: 'ดาวเคราะห์ดวงใดในระบบสุริยะมีขนาดใหญ่ที่สุด', choices: ['ดาวเสาร์', 'ดาวพฤหัสบดี', 'ดาวยูเรนัส', 'ดาวอังคาร'], correctIndex: 1, hint: 'เป็นดาวเคราะห์แก๊สยักษ์ลำดับที่ 5' },
  { id: 'cd-11', group: 'stem', subjectTh: 'วิทย์', prompt: 'การแยกผงตะไบเหล็กออกจากทรายควรใช้วิธีใดเหมาะที่สุด', choices: ['การกรอง', 'การระเหยแห้ง', 'ใช้แม่เหล็กดูด', 'การรินออก'], correctIndex: 2, hint: 'เหล็กเป็นสารแม่เหล็กแต่ทรายไม่ใช่' },
  { id: 'cd-12', group: 'stem', subjectTh: 'วิทย์', prompt: 'ต่อหลอดไฟ 2 หลอดแบบขนาน หากหลอดหนึ่งขาด อีกหลอดจะเป็นอย่างไร', choices: ['ดับทันที', 'สว่างเท่าเดิม', 'สว่างลดลงครึ่งหนึ่ง', 'กะพริบแล้วดับ'], correctIndex: 1, hint: 'วงจรขนานมีทางเดินกระแสไฟฟ้าแยกกัน' },
  { id: 'cd-13', group: 'stem', subjectTh: 'วิทย์', prompt: 'น้ำเดือดที่ความดันบรรยากาศปกติที่อุณหภูมิกี่องศาเซลเซียส', choices: ['0 °C', '50 °C', '80 °C', '100 °C'], correctIndex: 3, hint: 'จุดเดือดมาตรฐานของน้ำบริสุทธิ์' },
  { id: 'cd-14', group: 'stem', subjectTh: 'วิทย์', prompt: 'สารอาหารหมู่ใดให้พลังงานหลักและพบมากในข้าว แป้ง น้ำตาล', choices: ['โปรตีน', 'คาร์โบไฮเดรต', 'วิตามิน', 'เกลือแร่'], correctIndex: 1, hint: 'หมู่ที่ 2 ให้พลังงาน 4 กิโลแคลอรีต่อกรัม' },
  { id: 'cd-15', group: 'stem', subjectTh: 'วิทย์', prompt: 'หินชนิดใดเกิดจากการเย็นตัวและแข็งตัวของแมกมาหรือลาวา', choices: ['หินอัคนี', 'หินตะกอน', 'หินแปร', 'หินปูน'], correctIndex: 0, hint: 'คำว่า อัคนี แปลว่า ไฟ' },
  { id: 'cd-16', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'She ___ to school by bus every morning.', choices: ['go', 'goes', 'going', 'went'], correctIndex: 1, hint: 'Present Simple ประธานเอกพจน์เติม -es' },
  { id: 'cd-17', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'Which word is the opposite of "ancient"?', choices: ['old', 'modern', 'historic', 'heavy'], correctIndex: 1, hint: 'ancient แปลว่า โบราณ' },
  { id: 'cd-18', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'There ___ many books on the library table.', choices: ['is', 'am', 'are', 'was'], correctIndex: 2, hint: 'many books เป็นพหูพจน์' },
  { id: 'cd-19', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'My brother is ___ than me.', choices: ['tall', 'taller', 'tallest', 'more tall'], correctIndex: 1, hint: 'ขั้นกว่ามี than เติม -er' },
  { id: 'cd-20', group: 'lang_social', subjectTh: 'อังกฤษ', prompt: 'A: "Thank you for helping me." B: "___"', choices: ['Never mind', 'You are welcome', 'Excuse me', 'Good luck'], correctIndex: 1, hint: 'คำตอบรับคำขอบคุณอย่างสุภาพ' },
  { id: 'cd-21', group: 'lang_social', subjectTh: 'ไทย', prompt: 'คำในข้อใดสะกดถูกต้อง', choices: ['อนุญาติ', 'อนุญาต', 'อนุญาตร', 'อนุญาฎ'], correctIndex: 1, hint: 'ไม่มีสระอิที่ ต' },
  { id: 'cd-22', group: 'lang_social', subjectTh: 'ไทย', prompt: 'สำนวน "น้ำขึ้นให้รีบตัก" มีความหมายตรงกับข้อใด', choices: ['ประหยัดน้ำหน้าแล้ง', 'มีโอกาสดีควรรีบทำ', 'ทำงานให้รอบคอบ', 'ช่วยเหลือผู้เดือดร้อน'], correctIndex: 1, hint: 'เมื่อจังหวะโอกาสมาถึงควรรีบลงมือ' },
  { id: 'cd-23', group: 'lang_social', subjectTh: 'ไทย', prompt: 'คำว่า "พายุ" จัดเป็นคำที่มีเสียงวรรณยุกต์ใดทั้งสองพยางค์', choices: ['สามัญ - เอก', 'สามัญ - ตรี', 'ตรี - โท', 'สามัญ - สามัญ'], correctIndex: 1, hint: 'พา (สามัญ) + ยุ (อักษรต่ำคำตายเสียงสั้น = ตรี)' },
  { id: 'cd-24', group: 'lang_social', subjectTh: 'ไทย', prompt: 'คำใดเป็นคำราชาศัพท์ของ "กิน"', choices: ['บรรทม', 'เสวย', 'ทรงพระดำเนิน', 'ทอดพระเนตร'], correctIndex: 1, hint: 'บรรทม=นอน, ทอดพระเนตร=ดู' },
  { id: 'cd-25', group: 'lang_social', subjectTh: 'ไทย', prompt: 'ข้อใดเป็นคำประสมทั้งหมด', choices: ['แม่น้ำ พ่อค้า', 'กระดาษ ดินสอ', 'นาฬิกา เก้าอี้', 'ช้าง ม้า'], correctIndex: 0, hint: 'แม่+น้ำ, พ่อ+ค้า เกิดความหมายใหม่' },
  { id: 'cd-26', group: 'lang_social', subjectTh: 'สังคม', prompt: 'วันวิสาขบูชาตรงกับวันขึ้น 15 ค่ำ เดือนใด', choices: ['เดือน 3', 'เดือน 6', 'เดือน 8', 'เดือน 11'], correctIndex: 1, hint: 'เดือน 3=มาฆบูชา, เดือน 8=อาสาฬหบูชา' },
  { id: 'cd-27', group: 'lang_social', subjectTh: 'สังคม', prompt: 'แม่น้ำสายหลักที่หล่อเลี้ยงภาคกลางของประเทศไทยคือแม่น้ำใด', choices: ['แม่น้ำโขง', 'แม่น้ำเจ้าพระยา', 'แม่น้ำมูล', 'แม่น้ำตาปี'], correctIndex: 1, hint: 'เกิดจากปิง วัง ยม น่าน บรรจบที่นครสวรรค์' },
  { id: 'cd-28', group: 'lang_social', subjectTh: 'สังคม', prompt: 'กษัตริย์ผู้ทรงประดิษฐ์อักษรไทย (ลายสือไทย) คือพระองค์ใด', choices: ['พ่อขุนศรีอินทราทิตย์', 'พ่อขุนรามคำแหงมหาราช', 'สมเด็จพระนเรศวร', 'สมเด็จพระนารายณ์'], correctIndex: 1, hint: 'ทรงครองราชย์สมัยสุโขทัย พ.ศ. 1826' },
  { id: 'cd-29', group: 'lang_social', subjectTh: 'สังคม', prompt: 'หลักเศรษฐกิจพอเพียงประกอบด้วย 3 ห่วง 2 เงื่อนไข ข้อใดคือ 2 เงื่อนไข', choices: ['ความรู้ และ คุณธรรม', 'พอประมาณ และ มีเหตุผล', 'ออมเงิน และ ลงทุน', 'ขยัน และ ประหยัด'], correctIndex: 0, hint: '3 ห่วง: พอประมาณ มีเหตุผล มีภูมิคุ้มกัน' },
  { id: 'cd-30', group: 'lang_social', subjectTh: 'สังคม', prompt: 'ทิศตะวันออกเฉียงเหนือเรียกว่าทิศใดในภาษาไทย', choices: ['ทิศอุดร', 'ทิศทักษิณ', 'ทิศอีสาน', 'ทิศพายัพ'], correctIndex: 2, hint: 'อุดร=เหนือ, ทักษิณ=ใต้, พายัพ=ตะวันตกเฉียงเหนือ' },
];

const TOTAL_WAVES = 5;
const MAX_CASTLE_HP = 100;

function spawnWaveMonsters(wave: number): LaneMonster[] {
  const monsters: LaneMonster[] = [];
  const count = 2 + wave; // Wave 1: 3, Wave 5: 7
  const names = ['สไลม์เลขคณิต', 'โกเลมหินปูน', 'อัศวินข้อลวง', 'มังกรเงาสูตร'];
  for (let i = 0; i < count; i += 1) {
    const isBoss = i === count - 1 && wave >= 3;
    const lane = (i % 3) as 0 | 1 | 2;
    monsters.push({
      id: `w${wave}-m${i}-${Date.now()}`,
      lane,
      nameTh: isBoss ? `แม่ทัพคลื่น ${wave}` : names[(wave + i) % names.length],
      xPct: 88 + Math.floor(i / 3) * 14 + (i % 2) * 4,
      hp: isBoss ? 2 : 1,
      maxHp: isBoss ? 2 : 1,
      speed: isBoss ? 2.4 + wave * 0.22 : 3.2 + wave * 0.35,
      isBoss,
    });
  }
  return monsters;
}

export const CastleDefenseGame: React.FC<CastleDefenseGameProps> = ({
  userId,
  initialDeck,
  bestCastleWave,
  onComplete,
  onExit,
}) => {
  const deckMeta = useMemo(
    () => CASTLE_DECK_META.find((d) => d.key === initialDeck) ?? CASTLE_DECK_META[0],
    [initialDeck]
  );

  const deckPool = useMemo(
    () =>
      initialDeck === 'all'
        ? CASTLE_QUESTIONS
        : CASTLE_QUESTIONS.filter((q) => q.group === initialDeck),
    [initialDeck]
  );

  const deckQuestions = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'castle_defense',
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

  const [gameState, setGameState] = useState<'PLAYING' | 'PAUSED' | 'SUMMARY'>('PLAYING');
  const [wave, setWave] = useState(1);
  const [castleHp, setCastleHp] = useState(MAX_CASTLE_HP);
  const [mana, setMana] = useState(40);
  const [freezeSec, setFreezeSec] = useState(0);
  const [monsters, setMonsters] = useState<LaneMonster[]>(() => spawnWaveMonsters(1));
  const [qIndex, setQIndex] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [monstersDefeated, setMonstersDefeated] = useState(0);
  const [beamLane, setBeamLane] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [bgFailed, setBgFailed] = useState(false);

  const activeSecRef = useRef(0);
  const pausedSecRef = useRef(0);
  const completedRef = useRef(false);
  const latestRef = useRef({
    wave: 1,
    castleHp: MAX_CASTLE_HP,
    monstersDefeated: 0,
    correctCount: 0,
    totalAttempted: 0,
    maxCombo: 0,
  });
  latestRef.current = { wave, castleHp, monstersDefeated, correctCount, totalAttempted, maxCombo };

  const currentQuestion = deckQuestions[qIndex % deckQuestions.length];

  const finishGame = useCallback(
    (victory: boolean, wavesClearedOverride?: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setGameState('SUMMARY');
      if (victory) playVictoryFanfare();

      const snap = latestRef.current;
      const wavesCleared =
        wavesClearedOverride !== undefined
          ? wavesClearedOverride
          : victory
          ? TOTAL_WAVES
          : Math.max(0, snap.wave - 1);
      const accuracy =
        snap.totalAttempted > 0
          ? Math.round((snap.correctCount / snap.totalAttempted) * 100)
          : 0;

      const baseCoins = Math.min(48, snap.correctCount * 4);
      const waveBonus = Math.min(25, wavesCleared * 5);
      const victoryBonus = victory ? 18 : 0;
      const comboBonus = snap.maxCombo >= 4 ? 4 : 0;
      const coinsEarned = Math.min(95, baseCoins + waveBonus + victoryBonus + comboBonus);
      const xpEarned = Math.min(145, snap.correctCount * 6 + wavesCleared * 12 + (victory ? 25 : 0));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (baseCoins > 0) coinBreakdown.push({ label: `ตอบถูก ${snap.correctCount} ข้อ`, coins: baseCoins });
      if (waveBonus > 0) coinBreakdown.push({ label: `ผ่าน ${wavesCleared} คลื่น`, coins: waveBonus });
      if (victoryBonus > 0) coinBreakdown.push({ label: 'โบนัสพิทักษ์ป้อมสำเร็จ', coins: victoryBonus });
      if (comboBonus > 0) coinBreakdown.push({ label: `โบนัสคอมโบ x${snap.maxCombo}`, coins: comboBonus });

      onComplete({
        deckKey: initialDeck,
        deckTitleTh: deckMeta.titleTh,
        victory,
        wavesCleared,
        monstersDefeated: snap.monstersDefeated,
        correctCount: snap.correctCount,
        totalAttempted: snap.totalAttempted,
        accuracy,
        maxCombo: snap.maxCombo,
        castleHpRemaining: Math.max(0, snap.castleHp),
        activeSec: Math.max(1, Math.round(activeSecRef.current)),
        pausedSec: Math.round(pausedSecRef.current),
        coinsEarned,
        xpEarned,
        coinBreakdown,
      });
    },
    [deckMeta.titleTh, initialDeck, onComplete]
  );

  // Main 100ms tactical loop
  useEffect(() => {
    if (gameState === 'SUMMARY') return;
    const timer = window.setInterval(() => {
      if (gameState === 'PAUSED') {
        pausedSecRef.current += 0.1;
        return;
      }
      activeSecRef.current += 0.1;
      setFreezeSec((prev) => Math.max(0, Number((prev - 0.1).toFixed(1))));

      setMonsters((prev) => {
        if (prev.length === 0) return prev;
        let wallDamage = 0;
        const speedMult = freezeSec > 0 ? 0.25 : 1;
        const next: LaneMonster[] = [];
        for (const m of prev) {
          const nx = m.xPct - m.speed * speedMult * 0.1;
          if (nx <= 10) {
            wallDamage += m.isBoss ? 25 : 15;
          } else {
            next.push({ ...m, xPct: nx });
          }
        }
        if (wallDamage > 0) {
          playWrongBuzz();
          setCastleHp((hp) => {
            const nextHp = Math.max(0, hp - wallDamage);
            if (nextHp <= 0) {
              window.setTimeout(() => finishGame(false), 60);
            }
            return nextHp;
          });
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [finishGame, freezeSec, gameState]);

  // Wave progression check
  useEffect(() => {
    if (gameState !== 'PLAYING' || castleHp <= 0) return;
    if (monsters.length === 0) {
      if (wave >= TOTAL_WAVES) {
        finishGame(true, TOTAL_WAVES);
      } else {
        const nextWave = wave + 1;
        playCoinCollect();
        setWave(nextWave);
        setMana((m) => Math.min(100, m + 20));
        setMonsters(spawnWaveMonsters(nextWave));
        setFeedback({ ok: true, text: `ผ่านคลื่นที่ ${wave}! เตรียมรับคลื่นที่ ${nextWave}/${TOTAL_WAVES}` });
      }
    }
  }, [castleHp, finishGame, gameState, monsters.length, wave]);

  const handleAnswer = useCallback(
    (choiceIdx: number) => {
      if (gameState !== 'PLAYING' || !currentQuestion) return;
      markQuestionCompletedInDeck({
        userId,
        modeKey: 'castle_defense',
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
        setMana((m) => Math.min(100, m + 18));
        playCorrectChime(nextCombo);

        setMonsters((prev) => {
          if (prev.length === 0) return prev;
          const sorted = [...prev].sort((a, b) => a.xPct - b.xPct);
          const target = sorted[0];
          setBeamLane(target.lane);
          window.setTimeout(() => setBeamLane(null), 260);
          playBossHit(nextCombo >= 3);

          const dmg = nextCombo >= 3 ? 2 : 1;
          const nextHp = target.hp - dmg;
          if (nextHp <= 0) {
            setMonstersDefeated((d) => d + 1);
            setFeedback({
              ok: true,
              text: `ยิงสกัด ${target.nameTh} สำเร็จ!${nextCombo >= 3 ? ` (คริติคอลคอมโบ x${nextCombo})` : ''}`,
            });
            return prev.filter((m) => m.id !== target.id);
          }
          setFeedback({ ok: true, text: `โจมตี ${target.nameTh} เหลือพลัง ${nextHp}/${target.maxHp}` });
          return prev.map((m) => (m.id === target.id ? { ...m, hp: nextHp, xPct: Math.min(92, m.xPct + 8) } : m));
        });
      } else {
        setCombo(0);
        playWrongBuzz();
        setFeedback({
          ok: false,
          text: `ยังไม่ตรง — คำตอบคือ "${currentQuestion.choices[currentQuestion.correctIndex]}" (${currentQuestion.hint})`,
        });
        // Monsters surge slightly forward on mistake
        setMonsters((prev) => prev.map((m) => ({ ...m, xPct: Math.max(12, m.xPct - 5) })));
      }
    },
    [combo, currentQuestion, gameState]
  );

  const castFreeze = () => {
    if (gameState !== 'PLAYING' || mana < 35) return;
    setMana((m) => m - 35);
    setFreezeSec(6);
    playPowerUpSound();
    setFeedback({ ok: true, text: 'ร่ายคาถาแช่แข็ง! ชะลอศัตรูทุกเลนลง 75% นาน 6 วินาที' });
  };

  const castRepair = () => {
    if (gameState !== 'PLAYING' || mana < 40 || castleHp >= MAX_CASTLE_HP) return;
    setMana((m) => m - 40);
    setCastleHp((hp) => Math.min(MAX_CASTLE_HP, hp + 25));
    playPowerUpSound();
    setFeedback({ ok: true, text: 'ซ่อมกำแพงป้อมปราการ +25 HP!' });
  };

  const castBarrage = () => {
    if (gameState !== 'PLAYING' || mana < 60 || monsters.length === 0) return;
    setMana((m) => m - 60);
    playBossHit(true);
    let defeated = 0;
    setMonsters((prev) => {
      const next: LaneMonster[] = [];
      for (const m of prev) {
        if (m.hp <= 1) {
          defeated += 1;
        } else {
          next.push({ ...m, hp: m.hp - 1, xPct: Math.min(92, m.xPct + 12) });
        }
      }
      return next;
    });
    if (defeated > 0) setMonstersDefeated((d) => d + defeated);
    setFeedback({ ok: true, text: 'ยิงปืนใหญ่กวาดล้างแนวหน้าทุกเลน!' });
  };

  const handleRestart = () => {
    completedRef.current = false;
    activeSecRef.current = 0;
    pausedSecRef.current = 0;
    setWave(1);
    setCastleHp(MAX_CASTLE_HP);
    setMana(40);
    setFreezeSec(0);
    setMonsters(spawnWaveMonsters(1));
    setQIndex(0);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setTotalAttempted(0);
    setMonstersDefeated(0);
    setFeedback(null);
    setGameState('PLAYING');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'p' || e.key === 'P') {
        setGameState((s) => (s === 'PLAYING' ? 'PAUSED' : s === 'PAUSED' ? 'PLAYING' : s));
        return;
      }
      if (gameState !== 'PLAYING') return;
      const num = Number(e.key);
      if (num >= 1 && num <= 4) {
        handleAnswer(num - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, handleAnswer]);

  const accuracy = totalAttempted > 0 ? Math.round((correctCount / totalAttempted) * 100) : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Top HUD */}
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
            <div className="text-xs font-bold text-slate-900">ป้องกันป้อมปราการความรู้</div>
            <div className="text-[11px] text-slate-500">
              {deckMeta.titleTh} · สถิติสูงสุดคลื่น {Math.max(bestCastleWave, wave - 1)}/{TOTAL_WAVES}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
          <span className="flex items-center gap-1 text-rose-700">
            <Heart className="h-4 w-4 fill-rose-500 text-rose-600" />
            HP {castleHp}/{MAX_CASTLE_HP}
          </span>
          <span className="flex items-center gap-1 text-sky-700">
            <Sparkles className="h-4 w-4 text-sky-600" />
            Mana {mana}/100
          </span>
          <span className="text-slate-700">
            คลื่น {wave}/{TOTAL_WAVES}
          </span>
          <span className="flex items-center gap-1 text-amber-700">
            <Flame className="h-4 w-4 text-amber-500" />
            x{combo}
          </span>
          {gameState !== 'SUMMARY' && (
            <button
              type="button"
              onClick={() => setGameState((s) => (s === 'PLAYING' ? 'PAUSED' : 'PLAYING'))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {gameState === 'PAUSED' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {gameState === 'PAUSED' ? 'เล่นต่อ' : 'พัก'}
            </button>
          )}
        </div>
      </div>

      {/* 3-Lane Battlefield */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
        {!bgFailed && (
          <img
            src={CASTLE_DEFENSE_IMAGE_SRC}
            alt="สมรภูมิป้องกันป้อมปราการความรู้"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}
        <div className="relative z-10 p-4 space-y-2.5">
          {[0, 1, 2].map((laneIdx) => {
            const laneMonsters = monsters.filter((m) => m.lane === laneIdx);
            const firing = beamLane === laneIdx;
            return (
              <div
                key={laneIdx}
                className="relative flex h-16 items-center overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900/75 px-3"
              >
                {/* Castle turret on left */}
                <div className="z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-sky-400/50 bg-sky-900/80">
                  <Shield className="h-5 w-5 text-sky-300" />
                </div>

                {/* Beam flash */}
                {firing && (
                  <div className="pointer-events-none absolute left-14 right-4 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-cyan-300 via-sky-400 to-amber-300 shadow-[0_0_16px_rgba(56,189,248,0.9)]" />
                )}

                {/* Lane monsters */}
                {laneMonsters.map((m) => (
                  <div
                    key={m.id}
                    style={{ left: `${Math.max(10, Math.min(90, m.xPct))}%` }}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-transform duration-100"
                  >
                    <div
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold shadow-md whitespace-nowrap ${
                        m.isBoss
                          ? 'border-amber-400 bg-amber-950/95 text-amber-200'
                          : freezeSec > 0
                          ? 'border-cyan-300 bg-cyan-950/95 text-cyan-100'
                          : 'border-rose-400/70 bg-rose-950/90 text-rose-100'
                      }`}
                    >
                      <Swords className="h-3.5 w-3.5 shrink-0" />
                      <span>{m.nameTh}</span>
                      <span className="font-mono text-[10px] opacity-85">
                        {m.hp}/{m.maxHp}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}

          {/* Spell Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-slate-300">
              {freezeSec > 0 ? `กำลังแช่แข็งศัตรู (${freezeSec.toFixed(1)} วิ)` : 'ตอบโจทย์ให้ถูกเพื่อยิงปืนใหญ่คริสตัลสกัดศัตรูตัวใกล้ที่สุด'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={gameState !== 'PLAYING' || mana < 35}
                onClick={castFreeze}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/80 px-3 py-1 text-xs font-semibold text-cyan-200 hover:bg-cyan-900 disabled:opacity-40 whitespace-nowrap"
              >
                <Snowflake className="h-3.5 w-3.5" />
                แช่แข็ง (35 Mana)
              </button>
              <button
                type="button"
                disabled={gameState !== 'PLAYING' || mana < 40 || castleHp >= MAX_CASTLE_HP}
                onClick={castRepair}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/80 px-3 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-900 disabled:opacity-40 whitespace-nowrap"
              >
                <Wrench className="h-3.5 w-3.5" />
                ซ่อมป้อม +25 (40 Mana)
              </button>
              <button
                type="button"
                disabled={gameState !== 'PLAYING' || mana < 60}
                onClick={castBarrage}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/80 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-900 disabled:opacity-40 whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5" />
                ยิงกวาดทุกเลน (60 Mana)
              </button>
            </div>
          </div>
        </div>

        {/* Pause Overlay */}
        {gameState === 'PAUSED' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/85 p-6 text-center">
            <h3 className="text-xl font-bold text-white">พักการต่อสู้ชั่วคราว</h3>
            <p className="mt-1 text-xs text-slate-300">กดปุ่มเล่นต่อหรือกด P เพื่อลุยป้องกันป้อมต่อ</p>
            <button
              type="button"
              onClick={() => setGameState('PLAYING')}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700"
            >
              <Play className="h-4 w-4" />
              เล่นต่อ
            </button>
          </div>
        )}
      </div>

      {/* Question Command Console OR Summary */}
      {gameState === 'SUMMARY' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">
              {castleHp > 0 ? 'พิทักษ์ป้อมปราการความรู้สำเร็จ!' : 'กำแพงป้อมแตกแล้ว — ลองใหม่อีกครั้ง!'}
            </h3>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              ผ่าน {castleHp > 0 ? TOTAL_WAVES : Math.max(0, wave - 1)}/{TOTAL_WAVES} คลื่น · กำจัด {monstersDefeated} ตัว · แม่นยำ {accuracy}% · คอมโบสูงสุด x{maxCombo}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นใหม่อีกครั้ง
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-semibold text-sky-700">
              วิชา{currentQuestion.subjectTh} · กดปุ่ม 1–4 หรือคลิกตัวเลือกเพื่อยิงปืนใหญ่
            </span>
            <span className="tabular-nums">กำจัดแล้ว {monstersDefeated} ตัว · แม่นยำ {accuracy}%</span>
          </div>

          <h3 className="text-base font-bold text-slate-900 sm:text-lg"><MathText text={currentQuestion.prompt} /></h3>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {currentQuestion.choices.map((choice, idx) => (
              <button
                key={idx}
                type="button"
                disabled={gameState !== 'PLAYING'}
                onClick={() => handleAnswer(idx)}
                className="flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 transition-colors hover:border-sky-400 hover:bg-sky-50"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <span><MathText text={choice} /></span>
              </button>
            ))}
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                feedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <MathText text={feedback.text} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
