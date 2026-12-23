/**
 * Synthesized Web Audio API Game Sound Effects for Smart M.1 Exam Master.
 * Zero external audio assets; respects user mute toggle, persisted volume slider (0–100%),
 * and browser autoplay policies.
 */

const SOUND_PREF_KEY = 'smart_m1_game_sound_enabled_v1';
const SOUND_VOLUME_KEY = 'smart_m1_game_sound_volume_v1';

let sharedCtx: AudioContext | null = null;

export function getGameSoundVolume(): number {
  if (typeof window === 'undefined') return 80;
  try {
    const raw = window.localStorage.getItem(SOUND_VOLUME_KEY);
    if (raw === null) return 80;
    const num = Number(raw);
    if (!Number.isFinite(num)) return 80;
    return Math.max(0, Math.min(100, Math.round(num)));
  } catch {
    return 80;
  }
}

export function setGameSoundVolume(volumePct: number): number {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(volumePct) || 0)));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SOUND_VOLUME_KEY, String(clamped));
      if (clamped > 0 && !isGameSoundEnabled()) {
        window.localStorage.setItem(SOUND_PREF_KEY, 'true');
      }
    } catch {
      // ignore storage errors
    }
  }
  return clamped;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!isGameSoundEnabled() || getGameSoundVolume() <= 0) return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function isGameSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setGameSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = 'triangle',
  gainPeak = 0.12
): void {
  const volScale = getGameSoundVolume() / 100;
  const scaledPeak = Math.max(0.0002, gainPeak * volScale);
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(scaledPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Ascending cheerful chime that scales pitch with combo streak. */
export function playCorrectChime(combo = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const idx = Math.min(pentatonic.length - 1, Math.max(0, combo - 1));
  const base = pentatonic[idx];
  playTone(ctx, base, 0, 0.14, 'triangle', 0.13);
  playTone(ctx, base * 1.25, 0.07, 0.2, 'sine', 0.12);
  if (combo >= 3) {
    playTone(ctx, base * 1.5, 0.14, 0.26, 'sine', 0.11);
  }
}

/** Punchy arcade impact when dealing damage to a Boss. */
export function playBossHit(isCritical = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, isCritical ? 220 : 170, 0, 0.11, 'sawtooth', isCritical ? 0.12 : 0.09);
  playTone(ctx, isCritical ? 880 : 660, 0.04, 0.18, 'triangle', 0.12);
  if (isCritical) {
    playTone(ctx, 1174.66, 0.11, 0.28, 'sine', 0.13);
  }
}

/** Gentle marimba-like descending tone when missing a question (encouraging, never harsh). */
export function playWrongBuzz(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 311.13, 0, 0.14, 'sine', 0.1);
  playTone(ctx, 246.94, 0.11, 0.22, 'sine', 0.1);
}

/** Magical arpeggio for activating 50:50, Heart/Time Boost, or Hint Radar. */
export function playPowerUpSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => playTone(ctx, n, i * 0.055, 0.18, 'sine', 0.1));
}

/** Crisp double-ping when claiming coins or chest rewards. */
export function playCoinCollect(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 987.77, 0, 0.09, 'sine', 0.11);
  playTone(ctx, 1318.51, 0.08, 0.24, 'sine', 0.12);
}

/** Bright celebratory 4-note fanfare when defeating a Boss or leveling up. */
export function playVictoryFanfare(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const melody = [
    { f: 523.25, t: 0.0, d: 0.14 },
    { f: 659.25, t: 0.13, d: 0.14 },
    { f: 783.99, t: 0.26, d: 0.14 },
    { f: 1046.5, t: 0.4, d: 0.42 },
  ];
  melody.forEach((m) => playTone(ctx, m.f, m.t, m.d, 'triangle', 0.13));
}

/** Soft clock tick for final 10 seconds in Speed Blitz. */
export function playTickUrgent(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 880, 0, 0.045, 'sine', 0.06);
}

/** Crisp tactile flick when tapping a Match Blitz card. */
export function playCardFlip(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 440, 0, 0.045, 'triangle', 0.065);
  playTone(ctx, 660, 0.025, 0.04, 'sine', 0.05);
}

/** Ascending xylophone combo chime for Speed Match pairs. */
export function playMatchCombo(combo = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const base = 523.25 + Math.min(combo, 8) * 36;
  playTone(ctx, base, 0, 0.09, 'triangle', 0.11);
  playTone(ctx, base * 1.25, 0.065, 0.12, 'triangle', 0.12);
  if (combo >= 3) {
    playTone(ctx, base * 1.5, 0.13, 0.16, 'sine', 0.11);
  }
}

/** Sparkling arpeggio fanfare when opening a Treasure Chest. */
export function playChestOpen(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [440, 554.37, 659.25, 880, 1108.73];
  notes.forEach((f, i) => playTone(ctx, f, i * 0.07, 0.2, 'triangle', 0.11));
  playTone(ctx, 1318.51, 0.36, 0.35, 'sine', 0.12);
}

/** Cheerful double-chirp when feeding or petting the study companion. */
export function playPetHappy(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 698.46, 0, 0.08, 'sine', 0.09);
  playTone(ctx, 932.33, 0.08, 0.11, 'sine', 0.1);
  playTone(ctx, 1046.5, 0.17, 0.14, 'triangle', 0.085);
}

/** Heroic step-up sound when advancing a Tower floor (extra chord on Mini-Boss floors). */
export function playTowerFloorUp(isBossFloor = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (isBossFloor) {
    playTone(ctx, 392, 0, 0.12, 'triangle', 0.12);
    playTone(ctx, 523.25, 0.1, 0.14, 'triangle', 0.13);
    playTone(ctx, 659.25, 0.2, 0.16, 'triangle', 0.13);
    playTone(ctx, 783.99, 0.3, 0.28, 'sine', 0.14);
  } else {
    playTone(ctx, 493.88, 0, 0.08, 'triangle', 0.095);
    playTone(ctx, 659.25, 0.07, 0.14, 'triangle', 0.1);
  }
}

/** Rising airship turbine sweep + bright chime when firing Nitro Overdrive or clearing a storm. */
export function playTurboBoost(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const sweep = [330, 440, 587.33, 783.99, 1046.5];
  sweep.forEach((f, i) => playTone(ctx, f, i * 0.045, 0.14, 'triangle', 0.11));
  playTone(ctx, 1318.51, 0.22, 0.24, 'sine', 0.12);
}

/** Soft low rumble when airship hits storm cloud turbulence. */
export function playStormHit(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 155.56, 0, 0.18, 'sawtooth', 0.08);
  playTone(ctx, 110.0, 0.1, 0.26, 'sine', 0.1);
}

/** Crisp glass vial clink & liquid plop when dropping an ingredient into the cauldron. */
export function playVialDrop(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 783.99, 0, 0.055, 'sine', 0.085);
  playTone(ctx, 1174.66, 0.04, 0.075, 'triangle', 0.07);
}

/** Shimmering magical bubbling chord when a potion brews successfully (extra sparkle on Golden Fever). */
export function playPotionBrew(isGolden = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = isGolden
    ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
    : [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => playTone(ctx, f, i * 0.05, 0.19, 'triangle', 0.11));
}

/** Gentle bubbly fizzle when a recipe mismatch occurs. */
export function playPotionFizzle(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 349.23, 0, 0.11, 'sine', 0.09);
  playTone(ctx, 277.18, 0.08, 0.15, 'triangle', 0.085);
  playTone(ctx, 220.0, 0.16, 0.18, 'sine', 0.08);
}

/** Tactile wooden dice rattle across 4 quick percussive ticks. */
export function playDiceRoll(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const ticks = [320, 460, 380, 560];
  ticks.forEach((f, i) => playTone(ctx, f, i * 0.075, 0.045, 'triangle', 0.085));
}

/** Light playful marimba hop when advancing one board tile. */
export function playTileHop(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 587.33, 0, 0.055, 'sine', 0.075);
  playTone(ctx, 783.99, 0.035, 0.06, 'triangle', 0.065);
}

/** Sparkling crystal chord when collecting a Treasure Island gem. */
export function playTreasureGem(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [659.25, 880.0, 1174.66, 1567.98];
  notes.forEach((f, i) => playTone(ctx, f, i * 0.055, 0.2, 'sine', 0.11));
}

/** Crisp cosmic starlight beam pulse when firing the observatory cannon. */
export function playLaserZap(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 1046.5, 0, 0.06, 'triangle', 0.095);
  playTone(ctx, 659.25, 0.04, 0.08, 'sine', 0.08);
}

/** Sparkling crystalline chord when shattering a target meteor (extra sparkle for Boss Comets). */
export function playStarShatter(isBoss = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = isBoss
    ? [587.33, 783.99, 1046.5, 1318.51, 1567.98]
    : [587.33, 880.0, 1174.66];
  notes.forEach((f, i) => playTone(ctx, f, i * 0.05, 0.18, 'triangle', 0.11));
}

/** Warm low dome shield thud when absorbing a decoy or meteor crash. */
export function playShieldImpact(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 196.0, 0, 0.15, 'sawtooth', 0.075);
  playTone(ctx, 130.81, 0.09, 0.24, 'sine', 0.095);
}

/** Crisp mechanical iron lever click when flipping a railway switch track. */
export function playTrackSwitchClick(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 420, 0, 0.04, 'triangle', 0.09);
  playTone(ctx, 640, 0.025, 0.055, 'sine', 0.08);
}

/** Warm two-tone brass locomotive whistle when clearing an Express Boss Bridge or starting Turbo. */
export function playTrainWhistle(isTurbo = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const chord = isTurbo ? [587.33, 739.99, 880.0] : [523.25, 659.25];
  chord.forEach((f) => {
    playTone(ctx, f, 0, 0.24, 'triangle', 0.085);
    playTone(ctx, f, 0.26, 0.34, 'sine', 0.095);
  });
}

/** Pressurized descending steam brake release tone when slowing the train. */
export function playTrainBrakeHiss(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 740, 0, 0.09, 'sine', 0.07);
  playTone(ctx, 520, 0.06, 0.14, 'triangle', 0.075);
  playTone(ctx, 340, 0.14, 0.22, 'sine', 0.07);
}
