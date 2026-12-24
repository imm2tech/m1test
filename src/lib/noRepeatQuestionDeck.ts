/**
 * Shared Non-Repeating Question Cycle & Anti-Guessing Shuffler for Game Arena & Practice Pools.
 *
 * Core guarantees:
 * 1. Exhaust-Before-Cycle: Every question in a deck MUST be presented/completed before ANY question
 *    from that deck can return in a new cycle.
 * 2. Anti-Boundary-Repeat: When a deck completes a cycle and starts the next cycle, the most recently
 *    seen tail of the previous cycle is deferred to the back half of the new shuffled order.
 * 3. Anti-Guessing Choice Rotation: Every 3-option or 4-option question shuffles its displayed choice/lane
 *    positions AND strictly avoids placing the correct answer at the same displayed slot as the previous cycle,
 *    preventing rote position memorization or blind-slot guessing.
 */

export interface DeckCycleState {
  cycleNumber: number;
  seenIdsInCycle: string[];
  recentTailIds: string[];
  lastChoicePosById: Record<string, number>;
  totalCompletedCount: number;
  updatedAt: string;
}

export interface DeckCycleStatus {
  cycleNumber: number;
  seenInCycleCount: number;
  remainingUnseenCount: number;
  totalPoolSize: number;
  startedNewCycle: boolean;
}

const STORAGE_PREFIX = 'smartm1_qcycle_v1';

const POSITIONAL_CHOICE_PATTERN =
  /ถูกทุกข้อ|ผิดทุกข้อ|ถูกทั้ง|ข้อ\s*[กขคง]|ทั้ง\s*[กขคง]|all of the above|none of the above|both\s+[ab]/i;

function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

export function cryptoShuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildStorageKey(userId: string | undefined, modeKey: string, deckKey: string): string {
  const safeUser = (userId && userId.trim()) ? userId.trim().slice(0, 64) : 'guest';
  return `${STORAGE_PREFIX}:${safeUser}:${modeKey}:${deckKey}`;
}

function createEmptyState(): DeckCycleState {
  return {
    cycleNumber: 1,
    seenIdsInCycle: [],
    recentTailIds: [],
    lastChoicePosById: {},
    totalCompletedCount: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function loadDeckCycleState(
  userId: string | undefined,
  modeKey: string,
  deckKey: string
): DeckCycleState {
  if (typeof window === 'undefined') return createEmptyState();
  try {
    const raw = window.localStorage.getItem(buildStorageKey(userId, modeKey, deckKey));
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw) as Partial<DeckCycleState>;
    const lastChoicePosById: Record<string, number> = {};
    if (parsed.lastChoicePosById && typeof parsed.lastChoicePosById === 'object') {
      for (const [k, v] of Object.entries(parsed.lastChoicePosById)) {
        if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5) {
          lastChoicePosById[k] = v;
        }
      }
    }
    return {
      cycleNumber:
        typeof parsed.cycleNumber === 'number' && Number.isFinite(parsed.cycleNumber) && parsed.cycleNumber >= 1
          ? Math.floor(parsed.cycleNumber)
          : 1,
      seenIdsInCycle: Array.isArray(parsed.seenIdsInCycle)
        ? Array.from(
            new Set(
              parsed.seenIdsInCycle.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            )
          )
        : [],
      recentTailIds: Array.isArray(parsed.recentTailIds)
        ? parsed.recentTailIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(-12)
        : [],
      lastChoicePosById,
      totalCompletedCount:
        typeof parsed.totalCompletedCount === 'number' && parsed.totalCompletedCount >= 0
          ? Math.floor(parsed.totalCompletedCount)
          : 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createEmptyState();
  }
}

function saveDeckCycleState(
  userId: string | undefined,
  modeKey: string,
  deckKey: string,
  state: DeckCycleState
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      buildStorageKey(userId, modeKey, deckKey),
      JSON.stringify({
        ...state,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function shuffleWithDeferredTail<T>(
  items: readonly T[],
  getId: (item: T) => string,
  recentTailSet: ReadonlySet<string>
): T[] {
  if (items.length <= 2 || recentTailSet.size === 0) {
    return cryptoShuffle(items);
  }
  const freshPart = cryptoShuffle(items.filter((item) => !recentTailSet.has(getId(item))));
  const deferredPart = cryptoShuffle(items.filter((item) => recentTailSet.has(getId(item))));
  // Keep recently seen boundary items strictly after fresh items so the ending of Cycle N
  // never immediately bounces back at the start of Cycle N+1.
  return [...freshPart, ...deferredPart];
}

/**
 * Draws a strictly non-repeating sequence from `pool`.
 * - Serves ALL unseen items in the current cycle before ANY seen item can return.
 * - When all items in the pool have been exhausted, starts a new cycle (cycleNumber + 1)
 *   with deferred boundary tail items so nothing repeats immediately.
 */
export function drawNonRepeatingItems<T>(params: {
  userId?: string;
  modeKey: string;
  deckKey: string;
  pool: readonly T[];
  getId: (item: T) => string;
  count?: number;
}): {
  items: T[];
  status: DeckCycleStatus;
  getLastChoiceSlot: (id: string) => number | undefined;
} {
  const { userId, modeKey, deckKey, pool, getId } = params;
  if (pool.length === 0) {
    return {
      items: [],
      status: {
        cycleNumber: 1,
        seenInCycleCount: 0,
        remainingUnseenCount: 0,
        totalPoolSize: 0,
        startedNewCycle: false,
      },
      getLastChoiceSlot: () => undefined,
    };
  }

  const targetCount =
    params.count !== undefined ? Math.max(1, Math.min(pool.length, Math.floor(params.count))) : pool.length;

  const poolIdSet = new Set(pool.map(getId));
  let state = loadDeckCycleState(userId, modeKey, deckKey);
  // Keep only IDs that still exist in the active pool
  const validSeenIds = state.seenIdsInCycle.filter((id) => poolIdSet.has(id));
  const seenSet = new Set(validSeenIds);
  const unseenItems = pool.filter((item) => !seenSet.has(getId(item)));

  let startedNewCycle = false;
  let result: T[] = [];

  if (unseenItems.length === 0) {
    // 100% of the pool has been exhausted -> start fresh next cycle!
    startedNewCycle = true;
    state = {
      ...state,
      cycleNumber: state.cycleNumber + 1,
      seenIdsInCycle: [],
    };
    saveDeckCycleState(userId, modeKey, deckKey, state);
    const tailSet = new Set(state.recentTailIds);
    result = shuffleWithDeferredTail(pool, getId, tailSet).slice(0, targetCount);
  } else if (unseenItems.length >= targetCount) {
    // Enough unseen items remain in current cycle -> strictly 0 repeats
    result = cryptoShuffle(unseenItems).slice(0, targetCount);
  } else {
    // Finish ALL remaining unseen items in current cycle FIRST, then seamlessly open next cycle
    // excluding items just placed at the front and deferring the previous tail.
    const firstPart = cryptoShuffle(unseenItems);
    const firstPartIds = new Set(firstPart.map(getId));
    const tailSet = new Set([...state.recentTailIds, ...Array.from(firstPartIds)]);
    const secondPool = pool.filter((item) => !firstPartIds.has(getId(item)));
    const secondPart = shuffleWithDeferredTail(secondPool, getId, tailSet).slice(
      0,
      Math.max(0, targetCount - firstPart.length)
    );
    result = [...firstPart, ...secondPart];
  }

  const finalState = state;
  const remainingUnseenCount = startedNewCycle ? pool.length : unseenItems.length;
  const seenInCycleCount = startedNewCycle ? 0 : validSeenIds.length;

  return {
    items: result,
    status: {
      cycleNumber: finalState.cycleNumber,
      seenInCycleCount,
      remainingUnseenCount,
      totalPoolSize: pool.length,
      startedNewCycle,
    },
    getLastChoiceSlot: (id: string) => finalState.lastChoicePosById[id],
  };
}

/**
 * Records a question as completed/seen in the current cycle and stores the displayed slot
 * of its correct answer so future cycles force a different choice position.
 */
export function markQuestionCompletedInDeck(params: {
  userId?: string;
  modeKey: string;
  deckKey: string;
  questionId: string;
  poolSize: number;
  displayedCorrectIndex?: number;
}): DeckCycleStatus {
  const { userId, modeKey, deckKey, questionId, poolSize, displayedCorrectIndex } = params;
  const state = loadDeckCycleState(userId, modeKey, deckKey);
  const safePoolSize = Math.max(1, Math.floor(poolSize));
  const tailLimit = Math.max(3, Math.min(10, Math.floor(safePoolSize / 3)));

  const nextSeenSet = new Set(state.seenIdsInCycle);
  nextSeenSet.add(questionId);
  let nextSeenList = Array.from(nextSeenSet);
  let nextCycleNumber = state.cycleNumber;
  let startedNewCycle = false;

  const nextTail = [...state.recentTailIds.filter((id) => id !== questionId), questionId].slice(
    -tailLimit
  );

  const nextChoicePos = { ...state.lastChoicePosById };
  if (
    typeof displayedCorrectIndex === 'number' &&
    Number.isInteger(displayedCorrectIndex) &&
    displayedCorrectIndex >= 0
  ) {
    nextChoicePos[questionId] = displayedCorrectIndex;
  }

  // If the student just exhausted the final unseen item in this cycle, seal the cycle cleanly
  if (nextSeenList.length >= safePoolSize) {
    nextCycleNumber += 1;
    nextSeenList = [];
    startedNewCycle = true;
  }

  const nextState: DeckCycleState = {
    cycleNumber: nextCycleNumber,
    seenIdsInCycle: nextSeenList,
    recentTailIds: nextTail,
    lastChoicePosById: nextChoicePos,
    totalCompletedCount: state.totalCompletedCount + 1,
    updatedAt: new Date().toISOString(),
  };

  saveDeckCycleState(userId, modeKey, deckKey, nextState);

  return {
    cycleNumber: nextState.cycleNumber,
    seenInCycleCount: nextState.seenIdsInCycle.length,
    remainingUnseenCount: Math.max(0, safePoolSize - nextState.seenIdsInCycle.length),
    totalPoolSize: safePoolSize,
    startedNewCycle,
  };
}

/**
 * Returns the current non-repeating cycle progress for display in HUD or deck cards.
 */
export function getDeckCycleStatus<T>(params: {
  userId?: string;
  modeKey: string;
  deckKey: string;
  pool: readonly T[];
  getId: (item: T) => string;
}): DeckCycleStatus {
  const { userId, modeKey, deckKey, pool, getId } = params;
  const state = loadDeckCycleState(userId, modeKey, deckKey);
  const poolIdSet = new Set(pool.map(getId));
  const validSeen = state.seenIdsInCycle.filter((id) => poolIdSet.has(id));
  return {
    cycleNumber: state.cycleNumber,
    seenInCycleCount: validSeen.length,
    remainingUnseenCount: Math.max(0, pool.length - validSeen.length),
    totalPoolSize: pool.length,
    startedNewCycle: false,
  };
}

/**
 * Shuffles 3 options (lanes/gates/tracks/orbs) while remapping `correctIndex`.
 * If `avoidCorrectIndex` is known from a prior cycle, strictly forces the correct answer
 * into a DIFFERENT lane/slot so position memorization or blind guessing fails.
 */
export function permuteThreeOptions(
  options: readonly [string, string, string],
  correctIndex: 0 | 1 | 2,
  avoidCorrectIndex?: number
): { options: [string, string, string]; correctIndex: 0 | 1 | 2 } {
  if (options.some((c) => POSITIONAL_CHOICE_PATTERN.test(c))) {
    return {
      options: [options[0], options[1], options[2]],
      correctIndex,
    };
  }

  let perm: [number, number, number] = [0, 1, 2];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = cryptoShuffle([0, 1, 2]) as [number, number, number];
    const newCorrect = candidate.indexOf(correctIndex);
    if (avoidCorrectIndex === undefined || newCorrect !== avoidCorrectIndex) {
      perm = candidate;
      break;
    }
    perm = candidate;
  }

  let finalCorrect = perm.indexOf(correctIndex) as 0 | 1 | 2;
  if (avoidCorrectIndex !== undefined && finalCorrect === avoidCorrectIndex) {
    const swapWith = ((finalCorrect + 1 + randomInt(2)) % 3) as 0 | 1 | 2;
    const tmp = perm[finalCorrect];
    perm[finalCorrect] = perm[swapWith];
    perm[swapWith] = tmp;
    finalCorrect = perm.indexOf(correctIndex) as 0 | 1 | 2;
  }

  return {
    options: [options[perm[0]], options[perm[1]], options[perm[2]]],
    correctIndex: finalCorrect,
  };
}

/**
 * Shuffles 4 MCQ options while remapping `correctIndex` and avoiding `avoidCorrectIndex` on re-cycles.
 */
export function permuteFourOptions(
  options: readonly string[],
  correctIndex: 0 | 1 | 2 | 3,
  avoidCorrectIndex?: number
): { options: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } {
  if (options.length !== 4 || options.some((c) => POSITIONAL_CHOICE_PATTERN.test(c))) {
    return {
      options: [
        options[0] ?? '',
        options[1] ?? '',
        options[2] ?? '',
        options[3] ?? '',
      ],
      correctIndex,
    };
  }

  let perm: [number, number, number, number] = [0, 1, 2, 3];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = cryptoShuffle([0, 1, 2, 3]) as [number, number, number, number];
    const newCorrect = candidate.indexOf(correctIndex);
    if (avoidCorrectIndex === undefined || newCorrect !== avoidCorrectIndex) {
      perm = candidate;
      break;
    }
    perm = candidate;
  }

  let finalCorrect = perm.indexOf(correctIndex) as 0 | 1 | 2 | 3;
  if (avoidCorrectIndex !== undefined && finalCorrect === avoidCorrectIndex) {
    const swapWith = ((finalCorrect + 1 + randomInt(3)) % 4) as 0 | 1 | 2 | 3;
    const tmp = perm[finalCorrect];
    perm[finalCorrect] = perm[swapWith];
    perm[swapWith] = tmp;
    finalCorrect = perm.indexOf(correctIndex) as 0 | 1 | 2 | 3;
  }

  return {
    options: [
      options[perm[0]],
      options[perm[1]],
      options[perm[2]],
      options[perm[3]],
    ],
    correctIndex: finalCorrect,
  };
}

/**
 * Prevents predictable streaks of 3+ identical True/False answers while keeping strict non-repeating order.
 */
export function breakBooleanStreaks<T>(
  items: readonly T[],
  getBool: (item: T) => boolean,
  maxStreak = 2
): T[] {
  const arr = [...items];
  for (let i = maxStreak; i < arr.length; i += 1) {
    const cur = getBool(arr[i]);
    let allSame = true;
    for (let k = 1; k <= maxStreak; k += 1) {
      if (getBool(arr[i - k]) !== cur) {
        allSame = false;
        break;
      }
    }
    if (allSame) {
      // Find nearest later item with opposite boolean and swap
      for (let j = i + 1; j < arr.length; j += 1) {
        if (getBool(arr[j]) !== cur) {
          const tmp = arr[i];
          arr[i] = arr[j];
          arr[j] = tmp;
          break;
        }
      }
    }
  }
  return arr;
}
