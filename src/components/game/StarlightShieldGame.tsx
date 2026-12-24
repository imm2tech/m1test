import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Target,
  Telescope,
  Trophy,
  Zap,
} from 'lucide-react';
import { STARLIGHT_SHIELD_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playCoinCollect,
  playLaserZap,
  playPowerUpSound,
  playShieldImpact,
  playStarShatter,
  playVictoryFanfare,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteThreeOptions,
} from '../../lib/noRepeatQuestionDeck';

export type StarlightDeckKey = 'all' | 'stem_space' | 'lang_logic';

export const STARLIGHT_DECK_META: Record<
  StarlightDeckKey,
  { titleTh: string; subtitleTh: string; badgeText: string }
> = {
  all: {
    titleTh: 'ภารกิจรวมจักรวาล 6 วิชา ม.1',
    subtitleTh: 'คลังดาวตก 36 คลื่น คณิต · วิทย์-ดาราศาสตร์ · อังกฤษ · ไทย · สังคม · ตรรกะ',
    badgeText: '36 คลื่น · ครบทุกวิชา',
  },
  stem_space: {
    titleTh: 'ภารกิจวงโคจรคณิต–วิทย์–ดาราศาสตร์',
    subtitleTh: 'เจาะลึกจำนวนเฉพาะ เศษส่วน ร้อยละ สมการ วงจรไฟฟ้า ดาวเคราะห์ และระบบนิเวศ',
    badgeText: '18 คลื่น · สายวิทย์-คณิต',
  },
  lang_logic: {
    titleTh: 'ภารกิจเนบิวลาภาษา–สังคม–ตรรกะ',
    subtitleTh: 'ฝึกสะกดคำไทย สำนวน Grammar ศัพท์อังกฤษ สังคมศึกษา และอนุกรมความถนัด',
    badgeText: '18 คลื่น · สายภาษา-ตรรกะ',
  },
};

export interface StarlightShieldResult {
  deckKey: StarlightDeckKey;
  victory: boolean;
  score: number;
  wavesCleared: number;
  bossCometsCleared: number;
  correctCount: number;
  answeredCount: number;
  maxCombo: number;
  supernovaCount: number;
  starsEarned: 1 | 2 | 3;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface StarlightShieldGameProps {
  userId?: string;
  deckKey: StarlightDeckKey;
  bestScore?: number;
  onExit: () => void;
  onComplete: (result: StarlightShieldResult) => void;
}

interface MeteorQuestion {
  id: string;
  deckGroup: 'stem_space' | 'lang_logic';
  subjectTh: string;
  prompt: string;
  lanes: [string, string, string];
  correctLane: 0 | 1 | 2;
}

const METEOR_QUESTIONS: MeteorQuestion[] = [
  { id: 'sl-1', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: 'ห.ร.ม. ของ 18 และ 27 คือข้อใด', lanes: ['3', '9', '18'], correctLane: 1 },
  { id: 'sl-2', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: 'จำนวนเฉพาะที่น้อยที่สุดคือข้อใด', lanes: ['1', '2', '3'], correctLane: 1 },
  { id: 'sl-3', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: '20% ของ 450 เท่ากับเท่าไร', lanes: ['80', '90', '100'], correctLane: 1 },
  { id: 'sl-4', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: 'ผลบวกมุมภายในสี่เหลี่ยมคือข้อใด', lanes: ['180°', '270°', '360°'], correctLane: 2 },
  { id: 'sl-5', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: 'ถ้า 4x - 5 = 23 แล้ว x คือเท่าไร', lanes: ['6', '7', '8'], correctLane: 1 },
  { id: 'sl-6', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: '3/8 คิดเป็นทศนิยมเท่ากับข้อใด', lanes: ['0.325', '0.375', '0.425'], correctLane: 1 },
  { id: 'sl-7', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: 'ค.ร.น. ของ 4, 6 และ 10 คือข้อใด', lanes: ['30', '60', '120'], correctLane: 1 },
  { id: 'sl-8', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: '7² + 11 เท่ากับข้อใด', lanes: ['50', '60', '64'], correctLane: 1 },
  { id: 'sl-9', deckGroup: 'stem_space', subjectTh: 'คณิต', prompt: 'พื้นที่วงกลมรัศมี 7 ซม. (π≈22/7)', lanes: ['144 ตร.ซม.', '154 ตร.ซม.', '164 ตร.ซม.'], correctLane: 1 },
  { id: 'sl-10', deckGroup: 'stem_space', subjectTh: 'ดาราศาสตร์', prompt: 'ดาวเคราะห์ที่มีวงแหวนชัดเจนที่สุด', lanes: ['ดาวเสาร์', 'ดาวอังคาร', 'ดาวศุกร์'], correctLane: 0 },
  { id: 'sl-11', deckGroup: 'stem_space', subjectTh: 'ดาราศาสตร์', prompt: 'โลกหมุนรอบตัวเอง 1 รอบใช้เวลาประมาณ', lanes: ['12 ชม.', '24 ชม.', '365 วัน'], correctLane: 1 },
  { id: 'sl-12', deckGroup: 'stem_space', subjectTh: 'ดาราศาสตร์', prompt: 'ดาวเคราะห์ดวงใดร้อนที่สุดในระบบสุริยะ', lanes: ['ดาวพุธ', 'ดาวศุกร์', 'ดาวอังคาร'], correctLane: 1 },
  { id: 'sl-13', deckGroup: 'stem_space', subjectTh: 'วิทย์', prompt: 'แก๊สที่มีปริมาณมากที่สุดในอากาศ (~78%)', lanes: ['ออกซิเจน', 'ไนโตรเจน', 'CO₂'], correctLane: 1 },
  { id: 'sl-14', deckGroup: 'stem_space', subjectTh: 'วิทย์', prompt: 'ส่วนใดของพืชทำหน้าที่ดูดน้ำและแร่ธาตุ', lanes: ['ราก', 'ใบ', 'ดอก'], correctLane: 0 },
  { id: 'sl-15', deckGroup: 'stem_space', subjectTh: 'วิทย์', prompt: 'การต่อเซลล์ไฟฟ้าแบบอนุกรมทำให้แรงดันรวม', lanes: ['เพิ่มขึ้น', 'ลดลง', 'เท่าเดิม'], correctLane: 0 },
  { id: 'sl-16', deckGroup: 'stem_space', subjectTh: 'วิทย์', prompt: 'แรงเสียดทานมีทิศทางอย่างไรกับการเคลื่อนที่', lanes: ['ทิศเดียวกัน', 'ทิศตรงข้าม', 'ตั้งฉาก'], correctLane: 1 },
  { id: 'sl-17', deckGroup: 'stem_space', subjectTh: 'วิทย์', prompt: 'น้ำแข็งเปลี่ยนเป็นน้ำเหลวเรียกว่า', lanes: ['การหลอมเหลว', 'การควบแน่น', 'การระเหิด'], correctLane: 0 },
  { id: 'sl-18', deckGroup: 'stem_space', subjectTh: 'วิทย์', prompt: 'วิตามินใดช่วยบำรุงสายตาและการมองเห็น', lanes: ['วิตามิน A', 'วิตามิน C', 'วิตามิน K'], correctLane: 0 },
  { id: 'sl-19', deckGroup: 'lang_logic', subjectTh: 'อังกฤษ', prompt: 'She ___ English very well.', lanes: ['speak', 'speaks', 'speaking'], correctLane: 1 },
  { id: 'sl-20', deckGroup: 'lang_logic', subjectTh: 'อังกฤษ', prompt: 'Opposite of "expensive"', lanes: ['cheap', 'heavy', 'bright'], correctLane: 0 },
  { id: 'sl-21', deckGroup: 'lang_logic', subjectTh: 'อังกฤษ', prompt: 'We ___ to Chiang Mai last week.', lanes: ['go', 'goes', 'went'], correctLane: 2 },
  { id: 'sl-22', deckGroup: 'lang_logic', subjectTh: 'อังกฤษ', prompt: 'Plural form of "tooth"', lanes: ['tooths', 'teeth', 'teethes'], correctLane: 1 },
  { id: 'sl-23', deckGroup: 'lang_logic', subjectTh: 'อังกฤษ', prompt: 'My bag is ___ than yours.', lanes: ['heavy', 'heavier', 'heaviest'], correctLane: 1 },
  { id: 'sl-24', deckGroup: 'lang_logic', subjectTh: 'อังกฤษ', prompt: 'Look! The birds ___ in the sky.', lanes: ['fly', 'are flying', 'flew'], correctLane: 1 },
  { id: 'sl-25', deckGroup: 'lang_logic', subjectTh: 'ไทย', prompt: 'ข้อใดสะกดถูกต้อง', lanes: ['กระเพรา', 'กะเพรา', 'กะเพา'], correctLane: 1 },
  { id: 'sl-26', deckGroup: 'lang_logic', subjectTh: 'ไทย', prompt: 'คำราชาศัพท์ของ "นอน"', lanes: ['เสวย', 'บรรทม', 'ทรงงาน'], correctLane: 1 },
  { id: 'sl-27', deckGroup: 'lang_logic', subjectTh: 'ไทย', prompt: 'สำนวน "ตีตนไปก่อนไข้" หมายถึง', lanes: ['กังวลล่วงหน้า', 'ทำงานรอบคอบ', 'กล้าหาญมาก'], correctLane: 0 },
  { id: 'sl-28', deckGroup: 'lang_logic', subjectTh: 'ไทย', prompt: 'ข้อใดเป็นคำเป็นทั้งหมด', lanes: ['มา ดี', 'รัก จบ', 'คัด ตก'], correctLane: 0 },
  { id: 'sl-29', deckGroup: 'lang_logic', subjectTh: 'ไทย', prompt: 'คำว่า "ปราสาท" มีตัวสะกดในมาตราใด', lanes: ['แม่กด', 'แม่กน', 'แม่กบ'], correctLane: 0 },
  { id: 'sl-30', deckGroup: 'lang_logic', subjectTh: 'ไทย', prompt: 'คำไวพจน์ของ "ดวงจันทร์"', lanes: ['ศศิธร', 'สุริยา', 'อัคคี'], correctLane: 0 },
  { id: 'sl-31', deckGroup: 'lang_logic', subjectTh: 'สังคม', prompt: 'วันมาฆบูชาตรงกับขึ้น 15 ค่ำ เดือนใด', lanes: ['เดือน 3', 'เดือน 6', 'เดือน 8'], correctLane: 0 },
  { id: 'sl-32', deckGroup: 'lang_logic', subjectTh: 'สังคม', prompt: 'แม่น้ำโขงกั้นพรมแดนไทยกับประเทศใด', lanes: ['มาเลเซีย', 'ลาว', 'สิงคโปร์'], correctLane: 1 },
  { id: 'sl-33', deckGroup: 'lang_logic', subjectTh: 'สังคม', prompt: 'เมืองหลวงของราชอาณาจักรธนบุรีคือ', lanes: ['กรุงสุโขทัย', 'กรุงธนบุรี', 'กรุงศรีอยุธยา'], correctLane: 1 },
  { id: 'sl-34', deckGroup: 'lang_logic', subjectTh: 'ตรรกะ', prompt: 'อนุกรม 5, 10, 20, 40, ___', lanes: ['60', '70', '80'], correctLane: 2 },
  { id: 'sl-35', deckGroup: 'lang_logic', subjectTh: 'ตรรกะ', prompt: 'อนุกรม 1, 4, 9, 16, 25, ___', lanes: ['32', '36', '42'], correctLane: 1 },
  { id: 'sl-36', deckGroup: 'lang_logic', subjectTh: 'ตรรกะ', prompt: 'ถ้า A > B และ B > C ข้อใดเป็นจริงเสมอ', lanes: ['C > A', 'A > C', 'A = C'], correctLane: 1 },
];

const TOTAL_WAVES = 12;
const MAX_SHIELD_HP = 5;

export const StarlightShieldGame: React.FC<StarlightShieldGameProps> = ({
  userId,
  deckKey,
  bestScore = 0,
  onExit,
  onComplete,
}) => {
  const deckMeta = STARLIGHT_DECK_META[deckKey];
  const deckPool = useMemo(
    () =>
      deckKey === 'all'
        ? METEOR_QUESTIONS
        : METEOR_QUESTIONS.filter((q) => q.deckGroup === deckKey),
    [deckKey]
  );
  const waveDeck = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'starlight_shield',
      deckKey,
      pool: deckPool,
      getId: (q) => q.id,
      count: TOTAL_WAVES,
    });
    return drawn.items.map((q) => {
      const permuted = permuteThreeOptions(q.lanes, q.correctLane, drawn.getLastChoiceSlot(q.id));
      return {
        ...q,
        lanes: permuted.options,
        correctLane: permuted.correctIndex,
      };
    });
  }, [deckKey, deckPool, userId]);

  const [wave, setWave] = useState(1);
  const [shieldHp, setShieldHp] = useState(MAX_SHIELD_HP);
  const [meteorY, setMeteorY] = useState(8); // 8% to 84%
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [supernovaCharge, setSupernovaCharge] = useState(0); // 0..3
  const [supernovaSec, setSupernovaSec] = useState(0);
  const [supernovaCount, setSupernovaCount] = useState(0);
  const [bossCometsCleared, setBossCometsCleared] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [laserLane, setLaserLane] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [statusText, setStatusText] = useState('กด 1-2-3, A-S-D หรือคลิกเลนอุกกาบาตที่เป็นคำตอบที่ถูก!');
  const [bgFailed, setBgFailed] = useState(false);

  const activeSecRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const stateRef = useRef({
    wave: 1,
    shieldHp: MAX_SHIELD_HP,
    score: 0,
    bossCometsCleared: 0,
    correctCount: 0,
    answeredCount: 0,
    maxCombo: 0,
    supernovaCount: 0,
  });
  stateRef.current = {
    wave,
    shieldHp,
    score,
    bossCometsCleared,
    correctCount,
    answeredCount,
    maxCombo,
    supernovaCount,
  };

  const currentQuestion = waveDeck[(wave - 1) % waveDeck.length];
  const isBossWave = wave === 4 || wave === 8 || wave === 12;

  const finishMission = useCallback(
    (victory: boolean, wavesClearedOverride?: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setFinished(true);
      if (victory) playVictoryFanfare();

      const snap = stateRef.current;
      const wavesCleared =
        wavesClearedOverride !== undefined
          ? wavesClearedOverride
          : victory
          ? TOTAL_WAVES
          : Math.max(0, snap.wave - 1);
      const starsEarned: 1 | 2 | 3 =
        victory && snap.shieldHp >= 4 ? 3 : victory || wavesCleared >= 8 ? 2 : 1;

      const baseCoins = Math.min(48, snap.correctCount * 4);
      const bossCoins = Math.min(24, snap.bossCometsCleared * 8);
      const victoryBonus = victory ? 18 : 0;
      const supernovaBonus = Math.min(5, snap.supernovaCount * 2);
      const coinsEarned = Math.min(95, baseCoins + bossCoins + victoryBonus + supernovaBonus);
      const xpEarned = Math.min(145, snap.correctCount * 8 + snap.bossCometsCleared * 14 + (victory ? 25 : 0));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (baseCoins > 0) coinBreakdown.push({ label: `ยิงสกัดอุกกาบาต ${snap.correctCount} คลื่น`, coins: baseCoins });
      if (bossCoins > 0) coinBreakdown.push({ label: `ดาวหางบอสทองคำ ${snap.bossCometsCleared} ดวง`, coins: bossCoins });
      if (victoryBonus > 0) coinBreakdown.push({ label: 'โบนัสพิทักษ์หอดูดาวสำเร็จ', coins: victoryBonus });
      if (supernovaBonus > 0) coinBreakdown.push({ label: `โบนัส Supernova (${snap.supernovaCount} ครั้ง)`, coins: supernovaBonus });

      onComplete({
        deckKey,
        victory,
        score: snap.score,
        wavesCleared,
        bossCometsCleared: snap.bossCometsCleared,
        correctCount: snap.correctCount,
        answeredCount: snap.answeredCount,
        maxCombo: snap.maxCombo,
        supernovaCount: snap.supernovaCount,
        starsEarned,
        activeSec: Math.max(1, Math.round(activeSecRef.current)),
        coinsEarned,
        xpEarned,
        coinBreakdown,
      });
    },
    [deckKey, onComplete]
  );

  const advanceWave = useCallback(
    (clearedWave: number) => {
      if (clearedWave >= TOTAL_WAVES) {
        finishMission(true, TOTAL_WAVES);
      } else {
        setWave(clearedWave + 1);
        setMeteorY(8);
      }
    },
    [finishMission]
  );

  // 60fps requestAnimationFrame orbital loop
  useEffect(() => {
    if (paused || finished) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const step = (ts: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = ts;
      }
      const dt = Math.min(0.1, (ts - lastFrameRef.current) / 1000);
      lastFrameRef.current = ts;
      activeSecRef.current += dt;

      setSupernovaSec((prev) => (prev > 0 ? Math.max(0, prev - dt) : 0));

      const baseSpeed = 5.4 + wave * 0.42; // % height per second
      const slowFactor = supernovaSec > 0 ? 0.4 : 1;

      setMeteorY((prevY) => {
        const nextY = prevY + baseSpeed * slowFactor * dt;
        if (nextY >= 84) {
          playShieldImpact();
          setCombo(0);
          setAnsweredCount((a) => a + 1);
          setStatusText(`อุกกาบาตพุ่งชนโดม! คำตอบที่ถูกคือ "${currentQuestion.lanes[currentQuestion.correctLane]}"`);
          setShieldHp((hp) => {
            const nextHp = hp - 1;
            if (nextHp <= 0) {
              window.setTimeout(() => finishMission(false, Math.max(0, wave - 1)), 40);
            } else {
              window.setTimeout(() => advanceWave(wave), 40);
            }
            return Math.max(0, nextHp);
          });
          return 8;
        }
        return nextY;
      });

      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [advanceWave, currentQuestion, finishMission, finished, paused, supernovaSec, wave]);

  const activateSupernova = useCallback(() => {
    if (paused || finished || supernovaCharge < 3 || supernovaSec > 0) return;
    setSupernovaCharge(0);
    setSupernovaSec(8);
    setSupernovaCount((n) => n + 1);
    playPowerUpSound();
    setStatusText('SUPERNOVA TIME-SLOW เปิดทำงาน! อุกกาบาตช้าลง 60% และคะแนน ×2 นาน 8 วิ!');
  }, [finished, paused, supernovaCharge, supernovaSec]);

  const fireLane = useCallback(
    (laneIdx: 0 | 1 | 2) => {
      if (paused || finished || !currentQuestion) return;
      playLaserZap();
      setLaserLane(laneIdx);
      window.setTimeout(() => setLaserLane(null), 220);

      setAnsweredCount((a) => a + 1);
      markQuestionCompletedInDeck({
        userId,
        modeKey: 'starlight_shield',
        deckKey,
        questionId: currentQuestion.id,
        poolSize: deckPool.length,
        displayedCorrectIndex: currentQuestion.correctLane,
      });
      const isCorrect = laneIdx === currentQuestion.correctLane;

      if (isCorrect) {
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setMaxCombo((m) => Math.max(m, nextCombo));
        setCorrectCount((c) => c + 1);
        setSupernovaCharge((ch) => Math.min(3, ch + 1));

        const speedBonus = Math.max(10, Math.round((84 - meteorY) * 1.2));
        const mult = (isBossWave ? 2 : 1) * (supernovaSec > 0 ? 2 : 1);
        const gained = (80 + speedBonus) * mult;
        setScore((s) => s + gained);

        playStarShatter(isBossWave);
        if (isBossWave) {
          playCoinCollect();
          setBossCometsCleared((b) => b + 1);
          setShieldHp((hp) => Math.min(MAX_SHIELD_HP, hp + 1));
          setStatusText(`ทำลายดาวหางบอสทองคำคลื่น ${wave}! +${gained} แต้ม +ซ่อมเกราะโดม 1 ช่อง!`);
        } else {
          setStatusText(`ยิงสกัดอุกกาบาตแม่นยำ! +${gained} แต้ม (คอมโบ x${nextCombo})`);
        }
        advanceWave(wave);
      } else {
        setCombo(0);
        playShieldImpact();
        setStatusText(`ยิงพลาดเป้า! คำตอบที่ถูกคือเลน ${currentQuestion.correctLane + 1}: "${currentQuestion.lanes[currentQuestion.correctLane]}"`);
        setShieldHp((hp) => {
          const nextHp = hp - 1;
          if (nextHp <= 0) {
            window.setTimeout(() => finishMission(false, Math.max(0, wave - 1)), 40);
          } else {
            advanceWave(wave);
          }
          return Math.max(0, nextHp);
        });
      }
    },
    [advanceWave, combo, currentQuestion, finishMission, finished, isBossWave, meteorY, paused, supernovaSec, wave]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'p' || e.key === 'P') {
        if (!finished) setPaused((p) => !p);
        return;
      }
      if (paused || finished) return;
      if (e.code === 'Space') {
        e.preventDefault();
        activateSupernova();
      } else if (e.key === '1' || e.key === 'a' || e.key === 'A') {
        fireLane(0);
      } else if (e.key === '2' || e.key === 's' || e.key === 'S') {
        fireLane(1);
      } else if (e.key === '3' || e.key === 'd' || e.key === 'D') {
        fireLane(2);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateSupernova, finished, fireLane, paused]);

  const handleRestart = () => {
    completedRef.current = false;
    activeSecRef.current = 0;
    lastFrameRef.current = null;
    setWave(1);
    setShieldHp(MAX_SHIELD_HP);
    setMeteorY(8);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setSupernovaCharge(0);
    setSupernovaSec(0);
    setSupernovaCount(0);
    setBossCometsCleared(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setPaused(false);
    setFinished(false);
    setStatusText('เริ่มภารกิจพิทักษ์หอดูดาวรอบใหม่!');
  };

  const sectorName = wave <= 4 ? 'เขตวงโคจรชั้นใน' : wave <= 8 ? 'แถบดาวเคราะห์น้อย' : 'เนบิวลาดาวหางทองคำ';
  const cannonTargetX = laserLane === 0 ? 16.6 : laserLane === 1 ? 50 : 83.3;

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
            <div className="text-xs font-bold text-slate-900">หอดูดาวพิทักษ์จักรวาล</div>
            <div className="text-[11px] text-slate-500">
              {deckMeta.titleTh} · สถิติสูงสุด {Math.max(bestScore, score)} แต้ม
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
          <span className="flex items-center gap-1 text-sky-700">
            <Shield className="h-4 w-4" />
            เกราะโดม {shieldHp}/{MAX_SHIELD_HP}
          </span>
          <span className="text-indigo-700">
            คลื่น {wave}/{TOTAL_WAVES}
          </span>
          <span className="text-slate-900">{score} แต้ม</span>
          <span className="text-amber-700">คอมโบ x{combo}</span>
          {!finished && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'เล่นต่อ' : 'พัก (P)'}
            </button>
          )}
        </div>
      </div>

      {finished ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-500" />
          <div>
            <h3 className="text-xl font-bold text-slate-900">
              {shieldHp > 0 ? 'พิทักษ์หอดูดาวครบทั้ง 12 คลื่นสำเร็จ!' : `โดมหอดูดาวรับแรงกระแทกครบที่คลื่น ${wave}`}
            </h3>
            <div className="mt-2 flex items-center justify-center gap-1">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`h-5 w-5 ${
                    s <= (shieldHp >= 4 ? 3 : shieldHp > 0 || wave >= 8 ? 2 : 1)
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-200'
                  }`}
                />
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              คะแนน {score} · ดาวหางบอส {bossCometsCleared}/3 · ยิงแม่น {correctCount}/{answeredCount} · Supernova {supernovaCount} ครั้ง
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              เริ่มภารกิจรอบใหม่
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
          {/* Active Question Header */}
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-indigo-700">
                {sectorName} · วิชา{currentQuestion.subjectTh}
                {isBossWave && ' · ดาวหางบอสทองคำ (คะแนน ×2 + ซ่อมโดม)'}
              </div>
              <h3 className="mt-0.5 text-base font-bold text-slate-900 sm:text-lg">
                {currentQuestion.prompt}
              </h3>
            </div>
            <button
              type="button"
              disabled={supernovaCharge < 3 || supernovaSec > 0 || paused}
              onClick={activateSupernova}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              {supernovaSec > 0
                ? `Supernova ${supernovaSec.toFixed(1)} วิ`
                : `Supernova (${supernovaCharge}/3 · Space)`}
            </button>
          </div>

          {/* 3-Lane Orbital Arena */}
          <div className="relative h-[340px] overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
            {!bgFailed && (
              <img
                src={STARLIGHT_SHIELD_IMAGE_SRC}
                alt="หอดูดาวพิทักษ์จักรวาล"
                referrerPolicy="no-referrer"
                onError={() => setBgFailed(true)}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
              />
            )}

            {/* SVG Laser Beam */}
            {laserLane !== null && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 z-20 h-full w-full"
              >
                <line
                  x1="50"
                  y1="90"
                  x2={cannonTargetX}
                  y2={Math.min(82, meteorY + 6)}
                  stroke={isBossWave ? '#FBBF24' : '#38BDF8'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            )}

            {/* 3 Clickable Descending Lanes */}
            <div className="relative z-10 grid h-full grid-cols-3 divide-x divide-slate-800/70">
              {([0, 1, 2] as const).map((laneIdx) => {
                const keyLabel = laneIdx === 0 ? '1 / A' : laneIdx === 1 ? '2 / S' : '3 / D';
                return (
                  <button
                    key={laneIdx}
                    type="button"
                    disabled={paused}
                    onClick={() => fireLane(laneIdx)}
                    className="group relative h-full w-full text-left transition-colors hover:bg-indigo-500/10 focus-visible:outline-2 focus-visible:outline-cyan-400"
                  >
                    {/* Descending Meteor Card */}
                    <div
                      style={{ top: `${meteorY}%` }}
                      className="absolute inset-x-2 -translate-y-1/2 sm:inset-x-4"
                    >
                      <div
                        className={`flex flex-col items-center justify-center rounded-xl border px-2.5 py-2.5 text-center shadow-lg transition-transform group-hover:scale-105 ${
                          isBossWave
                            ? 'border-amber-300 bg-amber-950/95 text-amber-100'
                            : supernovaSec > 0
                            ? 'border-cyan-300 bg-cyan-950/95 text-cyan-100'
                            : 'border-indigo-400/70 bg-slate-900/95 text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1 text-[10px] font-bold opacity-80">
                          {isBossWave ? <Crown className="h-3 w-3 text-amber-300" /> : <Target className="h-3 w-3 text-cyan-300" />}
                          <span>เลน {keyLabel}</span>
                        </div>
                        <div className="mt-1 text-xs font-bold sm:text-sm leading-snug">
                          {currentQuestion.lanes[laneIdx]}
                        </div>
                      </div>
                    </div>

                    {/* Lane Footer Shortcut */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[11px] font-semibold text-slate-400">
                      คลิกหรือกด {keyLabel}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bottom Observatory Cannon Emblem */}
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-cyan-300/70 bg-indigo-950/95 shadow-lg">
                {supernovaSec > 0 ? (
                  <Zap className="h-5 w-5 text-amber-300" />
                ) : (
                  <Telescope className="h-5 w-5 text-cyan-300" />
                )}
              </div>
            </div>

            {paused && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/85 p-6 text-center">
                <h3 className="text-lg font-bold text-white">พักภารกิจหอดูดาวชั่วคราว</h3>
                <button
                  type="button"
                  onClick={() => setPaused(false)}
                  className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white hover:bg-indigo-700"
                >
                  <Play className="h-4 w-4" />
                  เล่นต่อ
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-700">
            {statusText}
          </div>
        </div>
      )}
    </div>
  );
};
