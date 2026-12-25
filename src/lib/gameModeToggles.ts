/**
 * Canonical catalog and allowlist sanitizer for Admin-toggleable Game Arena modes.
 * Imported by both Node 22 ESM server (`server/governanceService.ts`) and React client.
 * Keep pure TypeScript with zero browser/DOM imports.
 */

export type GameModeToggleKey =
  | 'bosses'
  | 'multiplayer'
  | 'tower'
  | 'match'
  | 'bomb'
  | 'blitz'
  | 'castle'
  | 'maze'
  | 'airship'
  | 'alchemy'
  | 'island'
  | 'starlight'
  | 'chrono'
  | 'reef'
  | 'volcano'
  | 'cloud';

export type EnabledGameModesMap = Record<GameModeToggleKey, boolean>;

export interface GameModeToggleMeta {
  key: GameModeToggleKey;
  group: 'core_exam' | 'arcade_2d';
  labelTh: string;
  shortLabelTh: string;
  descTh: string;
}

export const GAME_MODE_TOGGLE_KEYS: readonly GameModeToggleKey[] = [
  'bosses',
  'multiplayer',
  'tower',
  'match',
  'bomb',
  'blitz',
  'castle',
  'maze',
  'airship',
  'alchemy',
  'island',
  'starlight',
  'chrono',
  'reef',
  'volcano',
  'cloud',
] as const;

export const GAME_MODE_TOGGLE_CATALOG: readonly GameModeToggleMeta[] = [
  {
    key: 'bosses',
    group: 'core_exam',
    labelTh: 'ปราบบอส (6 ด่าน O-NET & ม.1)',
    shortLabelTh: 'ปราบบอส (6)',
    descTh: 'สู้บอสประจำวิชาและบอส O-NET ป.6 พร้อมระบบดาวความเชี่ยวชาญและเฉลยทีละขั้น',
  },
  {
    key: 'multiplayer',
    group: 'core_exam',
    labelTh: 'ดวลสด · ห้องแข่ง 30 คน · บอส AI',
    shortLabelTh: 'ดวลสด · 30 คน · บอส AI',
    descTh: 'ห้องแข่งขันเรียลไทม์ 1v1, 2v2, ทัวร์นาเมนต์ห้องเรียน 30 คน และร่วมมือปราบบอส AI',
  },
  {
    key: 'tower',
    group: 'core_exam',
    labelTh: 'หอคอยข้อสอบ (Tower Climb)',
    shortLabelTh: 'หอคอยข้อสอบ',
    descTh: 'ไต่ชั้นหอคอยทำข้อสอบต่อเนื่อง สะสมคอมโบและมินิบอสทุก 5 ชั้น',
  },
  {
    key: 'match',
    group: 'core_exam',
    labelTh: 'จับคู่ศัพท์-สูตร (360 คู่)',
    shortLabelTh: 'จับคู่ศัพท์-สูตร (360 คู่)',
    descTh: 'จับคู่คำศัพท์อังกฤษ สูตรคณิต และความรู้วิทย์ออกสอบแข่งกับเวลา',
  },
  {
    key: 'bomb',
    group: 'core_exam',
    labelTh: 'เช็กข้อลวง ถูก-ผิด (Bomb Defusal)',
    shortLabelTh: 'เช็กข้อลวง ถูก-ผิด',
    descTh: 'ฝึกแยกข้อเท็จจริงกับจุดหลอกข้อสอบ O-NET และสอบเข้า ม.1 อย่างแม่นยำ',
  },
  {
    key: 'blitz',
    group: 'core_exam',
    labelTh: 'Speed Blitz 60 วินาที',
    shortLabelTh: 'Speed Blitz 60 วิ',
    descTh: 'ตะลุยโจทย์ไวภายใน 60 วินาที ฝึกความคล่องตัวและบริหารเวลาสอบ',
  },
  {
    key: 'castle',
    group: 'arcade_2d',
    labelTh: 'ป้องกันป้อมปราการความรู้ (Castle Defense)',
    shortLabelTh: 'ป้องกันป้อมปราการ',
    descTh: 'เกมป้องกันป้อม 3 เลน 5 คลื่น ตอบโจทย์ยิงปืนใหญ่คริสตัลและใช้คาถา Mana',
  },
  {
    key: 'maze',
    group: 'arcade_2d',
    labelTh: 'เขาวงกตมหาปราชญ์ (Scholar Maze)',
    shortLabelTh: 'เขาวงกตมหาปราชญ์',
    descTh: 'เกมผจญภัยเดินเขาวงกต 5 ชั้น ไขประตูรหัสข้อสอบเก็บกุญแจและหีบสมบัติ',
  },
  {
    key: 'airship',
    group: 'arcade_2d',
    labelTh: 'เรือเหาะพิชิตฟ้า (Sky Airship Race)',
    shortLabelTh: 'เรือเหาะพิชิตฟ้า',
    descTh: 'เกมแข่งเรือเหาะ 1,000 เมตรกับคู่แข่ง AI 3 ลำ ตอบไวจุด Turbo ฝ่าพายุ',
  },
  {
    key: 'alchemy',
    group: 'arcade_2d',
    labelTh: 'ห้องปรุงยานักปราชญ์ (Alchemy Forge)',
    shortLabelTh: 'ห้องปรุงยานักปราชญ์',
    descTh: 'เกมปรุงสูตรความรู้ลงหม้อทองเหลือง สะสมคอมโบเปิดหม้อทองคำ ×2',
  },
  {
    key: 'island',
    group: 'arcade_2d',
    labelTh: 'เกาะมหาสมบัติความรู้ (Treasure Island)',
    shortLabelTh: 'เกาะมหาสมบัติ',
    descTh: 'บอร์ดเกมทอยลูกเต๋า 24 ช่อง ล่าอัญมณี โหนซิปไลน์ และพิชิตวิหาร ม.1',
  },
  {
    key: 'starlight',
    group: 'arcade_2d',
    labelTh: 'หอดูดาวพิทักษ์จักรวาล (Starlight Shield)',
    shortLabelTh: 'หอดูดาวจักรวาล',
    descTh: 'เกมอาร์เคด 60fps ยิงเลเซอร์สกัดอุกกาบาต 3 เลน 12 คลื่น พร้อมพลัง Supernova',
  },
  {
    key: 'chrono',
    group: 'arcade_2d',
    labelTh: 'รถไฟด่วนกาลเวลา ม.1 (Chrono Express)',
    shortLabelTh: 'รถไฟด่วนกาลเวลา',
    descTh: 'เกม 2D สับรางรถไฟ 3 ช่อง 12 สถานี ตอบไวเปิด Golden Express ×2 และเบรกไอน้ำชะลอเวลา',
  },
  {
    key: 'reef',
    group: 'arcade_2d',
    labelTh: 'เรือดำน้ำสำรวจมหาสมุทรความรู้ (Abyssal Reef Explorer)',
    shortLabelTh: 'เรือดำน้ำใต้สมุทร',
    descTh: 'เกม 60fps บังคับเรือดำน้ำลึก 1,200 ม. ยิงคลื่นโซนาร์เก็บสมบัติ 12 ชิ้น พร้อมโหมดเรืองแสง ×2',
  },
  {
    key: 'volcano',
    group: 'arcade_2d',
    labelTh: 'ฝ่าภูเขาไฟลาวาความรู้ (Volcano Core Escape)',
    shortLabelTh: 'ฝ่าภูเขาไฟลาวา',
    descTh: 'เกม 2D ไต่สะพานคริสตัล 12 แท่นหนีลาวา ตอบโจทย์ 6 วิชาเปิดเกราะ Overdrive ×1.35 และเก็บผลึก 12 ชิ้น',
  },
  {
    key: 'cloud',
    group: 'arcade_2d',
    labelTh: 'เมืองเมฆาพิทักษ์สายฟ้า (Cloud Kingdom Glider)',
    shortLabelTh: 'เมืองเมฆาสายฟ้า',
    descTh: 'เกม 2D ร่อนปีกพลังงานแสงอาทิตย์ผ่านวงแหวนสายลม 12 ด่าน มีสายลมใบ้คำฟรี 1 ครั้งและโหมดสายลมส่ง ×1.4',
  },
] as const;

export const DEFAULT_ENABLED_GAME_MODES: EnabledGameModesMap = {
  bosses: true,
  multiplayer: true,
  tower: true,
  match: true,
  bomb: true,
  blitz: true,
  castle: true,
  maze: true,
  airship: true,
  alchemy: true,
  island: true,
  starlight: true,
  chrono: true,
  reef: true,
  volcano: true,
  cloud: true,
};

export const CORE_EXAM_ONLY_GAME_MODES: EnabledGameModesMap = {
  bosses: true,
  multiplayer: true,
  tower: true,
  match: true,
  bomb: true,
  blitz: true,
  castle: false,
  maze: false,
  airship: false,
  alchemy: false,
  island: false,
  starlight: false,
  chrono: false,
  reef: false,
  volcano: false,
  cloud: false,
};

/**
 * Strictly sanitizes an untrusted game-mode toggle map against the known key allowlist.
 * Ignores unknown/prototype keys and guarantees every known key resolves to a boolean.
 */
export function normalizeEnabledGameModes(
  raw: unknown,
  fallback: EnabledGameModesMap = DEFAULT_ENABLED_GAME_MODES
): EnabledGameModesMap {
  const result: EnabledGameModesMap = { ...fallback };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const source = raw as Record<string, unknown>;
  for (const key of GAME_MODE_TOGGLE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key) && typeof source[key] === 'boolean') {
      result[key] = source[key] as boolean;
    }
  }
  return result;
}
