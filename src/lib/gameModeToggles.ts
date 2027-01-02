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

export const ALL_OFF_GAME_MODES: EnabledGameModesMap = {
  bosses: false,
  multiplayer: false,
  tower: false,
  match: false,
  bomb: false,
  blitz: false,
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
 * Recommended P.4 preset: visual, exploratory, low-pressure games focused on
 * foundation building (disables high-pressure speed blitz, bomb O-NET, and 30-player PvP by default).
 */
export const RECOMMENDED_P4_GAME_MODES: EnabledGameModesMap = {
  bosses: true,
  multiplayer: false,
  tower: false,
  match: true,
  bomb: false,
  blitz: false,
  castle: true,
  maze: true,
  airship: false,
  alchemy: true,
  island: true,
  starlight: false,
  chrono: false,
  reef: true,
  volcano: false,
  cloud: true,
};

/**
 * Recommended P.5 preset: bridges fun visual adventures with core exam modes
 * (adds Tower Climb, Bomb Defusal, Airship, Chrono, Volcano while keeping Blitz/30-player PvP optional).
 */
export const RECOMMENDED_P5_GAME_MODES: EnabledGameModesMap = {
  bosses: true,
  multiplayer: false,
  tower: true,
  match: true,
  bomb: true,
  blitz: false,
  castle: true,
  maze: true,
  airship: true,
  alchemy: true,
  island: true,
  starlight: false,
  chrono: true,
  reef: true,
  volcano: true,
  cloud: true,
};

/**
 * Recommended P.6 preset near the entrance exam: core exam modes only (6),
 * not all 16 arcade modes. Applied only when an admin presses the preset
 * button; existing admin-chosen P.6 policies are never rewritten silently.
 */
export const RECOMMENDED_P6_GAME_MODES: EnabledGameModesMap = {
  ...CORE_EXAM_ONLY_GAME_MODES,
};

export function countEnabledGameModes(modes: EnabledGameModesMap): number {
  return GAME_MODE_TOGGLE_KEYS.filter((key) => modes[key]).length;
}

/** Modes a grade can actually play: grade policy intersected with the system ceiling. */
export function countEffectiveGameModes(
  systemCeilingModes: EnabledGameModesMap,
  gradeModes: EnabledGameModesMap
): number {
  return GAME_MODE_TOGGLE_KEYS.filter((key) => systemCeilingModes[key] && gradeModes[key]).length;
}

/**
 * One-time migration marker (28 Dec 2026, owner-approved): raise the
 * system-wide Game Arena ceiling to all 16 modes so per-grade policies
 * (P.4 8 / P.5 13 / P.6 6 recommended) decide what each grade plays.
 * Runs exactly once; afterwards an admin may lower the ceiling again and
 * it will never be reopened automatically.
 */
export const GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION = 1;

export function migrateGameArenaSystemCeilingOnce<T extends {
  enabledGameModes: EnabledGameModesMap;
  gradeGamePolicies: GradeGamePolicyMap;
  gameArenaSystemCeilingMigrationVersion?: number | null;
}>(settings: T): T & { gameArenaSystemCeilingMigrationVersion: number; migrated: boolean } {
  const marker = Number(settings.gameArenaSystemCeilingMigrationVersion) || 0;
  if (marker >= GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION) {
    return { ...settings, gameArenaSystemCeilingMigrationVersion: marker, migrated: false };
  }
  return {
    ...settings,
    // Only the system ceiling changes; grade policies (and per-user
    // overrides, stored elsewhere) are returned untouched.
    enabledGameModes: { ...DEFAULT_ENABLED_GAME_MODES },
    gradeGamePolicies: settings.gradeGamePolicies,
    gameArenaSystemCeilingMigrationVersion: GAME_ARENA_SYSTEM_CEILING_MIGRATION_VERSION,
    migrated: true,
  };
}

export function gameModesEqual(a: EnabledGameModesMap, b: EnabledGameModesMap): boolean {
  return GAME_MODE_TOGGLE_KEYS.every((key) => Boolean(a[key]) === Boolean(b[key]));
}

export type GameGradeKey = 'P4' | 'P5' | 'P6';

export const GAME_GRADE_KEYS: readonly GameGradeKey[] = ['P4', 'P5', 'P6'] as const;

export interface GradeGamePolicy {
  enabled: boolean;
  modes: EnabledGameModesMap;
  lockReasonTh: string;
}

export type GradeGamePolicyMap = Record<GameGradeKey, GradeGamePolicy>;

export const DEFAULT_GRADE_GAME_POLICIES: GradeGamePolicyMap = {
  P4: {
    enabled: true,
    modes: { ...DEFAULT_ENABLED_GAME_MODES },
    lockReasonTh: '',
  },
  P5: {
    enabled: true,
    modes: { ...DEFAULT_ENABLED_GAME_MODES },
    lockReasonTh: '',
  },
  P6: {
    enabled: true,
    modes: { ...DEFAULT_ENABLED_GAME_MODES },
    lockReasonTh: '',
  },
};

/** Recommended per-grade policies (P.4 8/16, P.5 13/16, P.6 6/16) used as the
 * client-side starting point until server governance settings arrive, so the
 * hub never invites a grade into modes outside its recommended set. */
export const RECOMMENDED_GRADE_GAME_POLICIES: GradeGamePolicyMap = {
  P4: { enabled: true, modes: { ...RECOMMENDED_P4_GAME_MODES }, lockReasonTh: '' },
  P5: { enabled: true, modes: { ...RECOMMENDED_P5_GAME_MODES }, lockReasonTh: '' },
  P6: { enabled: true, modes: { ...RECOMMENDED_P6_GAME_MODES }, lockReasonTh: '' },
};

export function getRecommendedModesForGrade(grade: GameGradeKey): EnabledGameModesMap {
  if (grade === 'P4') return { ...RECOMMENDED_P4_GAME_MODES };
  if (grade === 'P5') return { ...RECOMMENDED_P5_GAME_MODES };
  return { ...RECOMMENDED_P6_GAME_MODES };
}

export function getGradeThaiLabel(grade: GameGradeKey): 'ป.4' | 'ป.5' | 'ป.6' {
  if (grade === 'P4') return 'ป.4';
  if (grade === 'P5') return 'ป.5';
  return 'ป.6';
}

export interface GradeGamePacingProfile {
  gradeLevel: GameGradeKey;
  thaiLabel: 'ป.4' | 'ป.5' | 'ป.6';
  timeMultiplier: number;
  extraHearts: number;
  showConceptCue: boolean;
  strictGradePool: boolean;
  badgeTh: string;
  summaryTh: string;
}

/**
 * Resolves grade-adapted Game Arena mechanics so P.4 enjoys gentler pacing and
 * P.4-only questions, P.5 gets moderate pacing and P.5-only questions, while P.6
 * keeps full M.1/O-NET exam speed and difficulty.
 */
export function resolveGradeGamePacing(gradeLevel?: string | null): GradeGamePacingProfile {
  if (gradeLevel === 'P4') {
    return {
      gradeLevel: 'P4',
      thaiLabel: 'ป.4',
      timeMultiplier: 1.5,
      extraHearts: 2,
      showConceptCue: true,
      strictGradePool: true,
      badgeTh: 'โหมด ป.4 ปูพื้นฐานสนุก',
      summaryTh: 'โจทย์ตรงชั้น ป.4 · เพิ่มเวลาคิด +50% · หัวใจเสริม +2 · มีคำใบ้และสรุปแนวคิดสั้น',
    };
  }
  if (gradeLevel === 'P5') {
    return {
      gradeLevel: 'P5',
      thaiLabel: 'ป.5',
      timeMultiplier: 1.2,
      extraHearts: 1,
      showConceptCue: true,
      strictGradePool: true,
      badgeTh: 'โหมด ป.5 เตรียมความพร้อม',
      summaryTh: 'โจทย์ตรงชั้น ป.5 · เพิ่มเวลาคิด +20% · หัวใจเสริม +1 · เสริมวิธีคิดทุกข้อ',
    };
  }
  return {
    gradeLevel: 'P6',
    thaiLabel: 'ป.6',
    timeMultiplier: 1.0,
    extraHearts: 0,
    showConceptCue: false,
    strictGradePool: false,
    badgeTh: 'โหมด ป.6 สนามสอบเข้า ม.1',
    summaryTh: 'ความเร็วและระดับความยากมาตรฐานสนามสอบเข้า ม.1 และ O-NET ป.6',
  };
}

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

/**
 * Strictly sanitizes per-grade (P4/P5/P6) Game Arena policies.
 */
export function normalizeGradeGamePolicies(
  raw: unknown,
  fallback: GradeGamePolicyMap = DEFAULT_GRADE_GAME_POLICIES
): GradeGamePolicyMap {
  const result: GradeGamePolicyMap = {
    P4: {
      enabled: fallback.P4.enabled,
      modes: { ...fallback.P4.modes },
      lockReasonTh: fallback.P4.lockReasonTh,
    },
    P5: {
      enabled: fallback.P5.enabled,
      modes: { ...fallback.P5.modes },
      lockReasonTh: fallback.P5.lockReasonTh,
    },
    P6: {
      enabled: fallback.P6.enabled,
      modes: { ...fallback.P6.modes },
      lockReasonTh: fallback.P6.lockReasonTh,
    },
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const source = raw as Record<string, unknown>;
  for (const grade of GAME_GRADE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, grade)) continue;
    const entry = source[grade];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    result[grade] = {
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : fallback[grade].enabled,
      modes: normalizeEnabledGameModes(rec.modes, fallback[grade].modes),
      lockReasonTh:
        typeof rec.lockReasonTh === 'string'
          ? rec.lockReasonTh.trim().slice(0, 200)
          : fallback[grade].lockReasonTh,
    };
  }
  return result;
}

