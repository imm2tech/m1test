import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Server-authoritative activity sessions for Visual Labs (math/science/
 * english), the supplementary science labs, formula flashcards and the
 * 2-minute mental-math sprint.
 *
 * Rules enforced here (never trust client totals):
 * - The server issues the session and the missions/questions. A missing
 *   sessionId is a 400; a session belonging to another user/kind/context
 *   is rejected.
 * - The FIRST check/action per mission/question is locked in
 *   answers_json. Retries are allowed for learning (a mission can still
 *   be cleared) but never change the first-answer score.
 * - Score / pass / coins / XP derive only from locked first answers.
 *   Client-supplied challengesCleared / missionCount / correctCount /
 *   attemptedCount / maxStreak are ignored by callers of this service.
 * - Completion is claimed exactly once inside BEGIN IMMEDIATE; the award
 *   callback (coin ledger / wallet writes, synchronous SQLite only) runs
 *   in the same transaction, so concurrent submits award coins once.
 * - Start is resume-or-create for the same Bangkok date/context, so a
 *   page refresh returns the same session, missions and locked answers.
 * - Formula cards: a card can only be newly marked mastered after a flip
 *   event for that card was recorded in the session (see
 *   recordFormulaCardFlip + getFormulaFlippedCardIds).
 * - Mental math: the public payload carries one question at a time with
 *   no correctIndex / answerText / trickTh. Those are revealed only in
 *   the check response, after the first (only) answer is locked.
 */

export type ActivityKind =
  | 'visual_lab'
  | 'science_supplement_lab'
  | 'formula_cards'
  | 'mental_math';

export interface ActivityError {
  ok: false;
  status: number;
  error: string;
  code?: string;
}

export interface ActivityAnswerRecord {
  firstAnswer: unknown;
  firstCorrect: boolean;
  attempts: number;
  cleared: boolean;
  lastAnswer: unknown;
  answeredAt: string;
  /** Lab-specific server state (e.g. balance-scale equation state). */
  state?: Record<string, unknown>;
}

export interface ActivityScore {
  correctCount: number;
  totalQuestions: number;
  clearedCount: number;
  passMinCorrect: number;
  passed: boolean;
  coinsAwarded: number;
}

interface SessionRow {
  id: string;
  user_id: string;
  kind: string;
  context_key: string;
  date_key: string;
  items_json: string;
  answers_json: string;
  state_json: string;
  status: string;
  score_json: string | null;
  created_at: string;
  expires_at: string;
  completed_at: string | null;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const LAB_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MENTAL_MATH_DURATION_SEC = 120;
const MENTAL_MATH_GRACE_MS = 5_000;
const MENTAL_MATH_POOL_SIZE = 80;

export function activityPassMinCorrect(total: number): number {
  return Math.max(1, Math.ceil(total * 0.6));
}

export function bangkokDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function ensureActivitySessionsTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('visual_lab', 'science_supplement_lab', 'formula_cards', 'mental_math')),
      context_key TEXT NOT NULL,
      date_key TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      answers_json TEXT NOT NULL DEFAULT '{}',
      state_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled', 'expired')),
      score_json TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_activity_sessions_user
      ON activity_sessions(user_id, kind, context_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_sessions_expires
      ON activity_sessions(expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_sessions_one_active
      ON activity_sessions(user_id, kind, context_key, date_key)
      WHERE status = 'active';
  `);
}

/**
 * BEGIN IMMEDIATE with re-entrancy: route handlers that already opened a
 * transaction (learning-suite wallet writes) can call service functions
 * inside it; otherwise the service owns the transaction. The callback
 * must be synchronous — no awaits while the write lock is held.
 */
export function withImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const inTx = Boolean((db as unknown as { isTransaction?: boolean }).isTransaction);
  if (inTx) return fn();
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
  } catch {
    // busy_timeout is best-effort (e.g. in-memory test doubles)
  }
  db.exec('BEGIN IMMEDIATE;');
  try {
    const out = fn();
    db.exec('COMMIT;');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadSessionRow(db: DatabaseSync, id: string): SessionRow | undefined {
  return db.prepare('SELECT * FROM activity_sessions WHERE id = ?').get(id) as
    | SessionRow
    | undefined;
}

type SessionLookup =
  | { ok: true; row: SessionRow }
  | ActivityError;

function requireSession(
  db: DatabaseSync,
  params: {
    sessionId: unknown;
    userId: string;
    kind: ActivityKind;
    contextKey?: string;
    allowCompleted?: boolean;
  }
): SessionLookup {
  const id = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
  if (!id || !VALID_ID_REGEX.test(id)) {
    return {
      ok: false,
      status: 400,
      error: 'ต้องเริ่มกิจกรรมจากชุดที่เซิร์ฟเวอร์ออกให้ก่อน กรุณารีเฟรชหน้าเว็บแล้วเริ่มใหม่',
      code: 'ACTIVITY_SESSION_REQUIRED',
    };
  }
  const row = loadSessionRow(db, id);
  if (!row || row.user_id !== params.userId || row.kind !== params.kind) {
    return { ok: false, status: 404, error: 'ไม่พบชุดกิจกรรมนี้ กรุณาเริ่มชุดใหม่' };
  }
  if (params.contextKey && row.context_key !== params.contextKey) {
    return { ok: false, status: 400, error: 'ชุดกิจกรรมนี้ไม่ตรงกับกิจกรรมที่กำลังทำ' };
  }
  if (row.status === 'cancelled') {
    return { ok: false, status: 409, error: 'ชุดกิจกรรมนี้ถูกยกเลิกแล้ว กรุณาเริ่มชุดใหม่' };
  }
  if (row.status === 'completed' && !params.allowCompleted) {
    return { ok: false, status: 409, error: 'ชุดกิจกรรมนี้ส่งผลไปแล้ว' };
  }
  if (row.status === 'active' && row.expires_at <= new Date().toISOString()) {
    return { ok: false, status: 410, error: 'ชุดกิจกรรมนี้หมดอายุแล้ว กรุณาเริ่มชุดใหม่' };
  }
  return { ok: true, row };
}

function insertSession(
  db: DatabaseSync,
  params: {
    userId: string;
    kind: ActivityKind;
    contextKey: string;
    dateKey: string;
    items: unknown;
    state: Record<string, unknown>;
    expiresAt: string;
  }
): SessionRow {
  const nowIso = new Date().toISOString();
  const id = `act_${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO activity_sessions
       (id, user_id, kind, context_key, date_key, items_json, answers_json, state_json, status, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, '{}', ?, 'active', ?, ?)`
  ).run(
    id,
    params.userId,
    params.kind,
    params.contextKey,
    params.dateKey,
    JSON.stringify(params.items),
    JSON.stringify(params.state),
    nowIso,
    params.expiresAt
  );
  return loadSessionRow(db, id)!;
}

/**
 * Resume the active session for (user, kind, context, today) or create a
 * new one. Expired actives are retired first so the one-active partial
 * unique index never blocks a fresh start.
 */
function resumeOrCreate(
  db: DatabaseSync,
  params: {
    userId: string;
    kind: ActivityKind;
    contextKey: string;
    forceNew?: boolean;
    create: () => { items: unknown; state: Record<string, unknown>; expiresAt: string };
  }
): { row: SessionRow; resumed: boolean } {
  ensureActivitySessionsTable(db);
  return withImmediateTransaction(db, () => {
    const today = bangkokDateKey();
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE activity_sessions SET status = 'expired'
       WHERE user_id = ? AND kind = ? AND context_key = ? AND status = 'active'
         AND (expires_at <= ? OR date_key <> ?)`
    ).run(params.userId, params.kind, params.contextKey, nowIso, today);
    if (params.forceNew) {
      db.prepare(
        `UPDATE activity_sessions SET status = 'cancelled'
         WHERE user_id = ? AND kind = ? AND context_key = ? AND status = 'active'`
      ).run(params.userId, params.kind, params.contextKey);
    }
    const existing = db
      .prepare(
        `SELECT * FROM activity_sessions
         WHERE user_id = ? AND kind = ? AND context_key = ? AND date_key = ? AND status = 'active'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(params.userId, params.kind, params.contextKey, today) as SessionRow | undefined;
    if (existing) return { row: existing, resumed: true };
    const created = params.create();
    const row = insertSession(db, {
      userId: params.userId,
      kind: params.kind,
      contextKey: params.contextKey,
      dateKey: today,
      ...created,
    });
    return { row, resumed: false };
  });
}

export function cancelActivitySession(
  db: DatabaseSync,
  params: { sessionId: unknown; userId: string; kind: ActivityKind }
): void {
  ensureActivitySessionsTable(db);
  const id = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
  if (!id || !VALID_ID_REGEX.test(id)) return;
  db.prepare(
    `UPDATE activity_sessions SET status = 'cancelled'
     WHERE id = ? AND user_id = ? AND kind = ? AND status = 'active'`
  ).run(id, params.userId, params.kind);
}

/* ======================================================================
 * Visual-lab mission generation (server-side mirror of the client
 * builders in VisualMathLabs / VisualScienceLabs / VisualEnglishLabs).
 * The server generates and stores the full mission (incl. answer keys
 * for English); the public payload strips pure answer-key fields.
 * Manipulation targets that are part of the task statement itself
 * (geometry area/perimeter, circuit conditions, density range, pizza
 * fraction in the prompt) stay visible, exactly as in the prompt text.
 * ====================================================================== */

export type VisualLabSubject = 'math' | 'science' | 'english';

export const VISUAL_LAB_IDS: Record<VisualLabSubject, readonly string[]> = {
  math: ['balance_scale', 'pizza_fraction', 'geometry_grid'],
  science: ['circuit_lab', 'density_lab', 'astronomy_lab'],
  english: ['sentence_builder', 'tense_timeline', 'vocab_context'],
};

type Mission = Record<string, unknown> & { id: number };

function makeRng(): () => number {
  let a = crypto.randomInt(1, 0xffffffff);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rngInt = (rng: () => number, min: number, max: number) =>
  Math.floor(rng() * (max - min + 1)) + min;
const rngPick = <T,>(rng: () => number, arr: readonly T[]): T =>
  arr[Math.floor(rng() * arr.length)]!;
function shuffle<T>(rng: () => number, arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
const gcd = (a: number, b: number): number => (b === 0 ? a || 1 : gcd(b, a % b));

export function normalizeActivityMissionCount(raw: unknown): number {
  return [10, 20, 30, 40, 50].includes(Number(raw)) ? Number(raw) : 10;
}

function buildBalanceMissions(rng: () => number, count: number): Mission[] {
  const base = [
    { initialXCount: 1, initialLeftConst: 3, targetX: 6 },
    { initialXCount: 2, initialLeftConst: 4, targetX: 4 },
    { initialXCount: 3, initialLeftConst: 6, targetX: 5 },
  ];
  const out: Mission[] = base.map((b, i) => ({
    id: i + 1,
    titleTh: '',
    ...b,
    initialRightConst: b.initialXCount * b.targetX + b.initialLeftConst,
    tipTh:
      b.initialXCount === 1
        ? 'ฝั่งซ้ายมีตุ้มน้ำหนักเพิ่มอยู่ อยากให้เหลือ x เดียว ให้เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่ง!'
        : 'ขั้นที่ 1 เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่งก่อน จากนั้นแบ่งทั้งสองฝั่งเป็นกลุ่มเท่า ๆ กันตามจำนวนกล่อง x',
  }));
  const seen = new Set(out.map((m) => `${m.initialXCount}|${m.initialLeftConst}|${m.targetX}`));
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const a = rngInt(rng, 1, 5);
    const x = rngInt(rng, 2, 14);
    const b = rngInt(rng, 1, 18);
    const key = `${a}|${b}|${x}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1,
      titleTh: '',
      initialXCount: a,
      initialLeftConst: b,
      initialRightConst: a * x + b,
      targetX: x,
      tipTh:
        a === 1
          ? 'เอาตุ้มน้ำหนักฝั่งซ้ายออกทั้งสองฝั่ง ให้เหลือ x เดียว'
          : 'เอาเลขบวกฝั่งซ้ายออกทั้งสองฝั่งก่อน แล้วแบ่งทั้งสองฝั่งเป็นกลุ่มเท่า ๆ กันตามจำนวนกล่อง x',
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({
      ...m,
      id: idx + 1,
      titleTh: `ภารกิจที่ ${idx + 1}/${count} · ${m.initialXCount === 1 ? 'ลบน้ำหนักออกทั้งสองฝั่ง' : 'ลบก่อน แล้วแบ่งกลุ่มเท่า ๆ กัน'}`,
    }));
}

function buildPizzaMissions(rng: () => number, count: number): Mission[] {
  const base = [
    {
      orderPromptTh: 'ลูกค้าสั่งพิซซ่าหน้าเปปเปอโรนี "1/2 ถาด" (หรือ 50%) จากถาด 8 ชิ้น',
      totalSlices: 8,
      targetSlices: 4,
      tipTh: 'ครึ่งหนึ่งของถาดคือการแบ่งชิ้นทั้งหมดออกเป็นสองส่วนเท่า ๆ กัน ลองคิดว่าต้องแบ่งจำนวนชิ้นทั้งหมดด้วยเท่าไร แล้วจึงกดเลือกชิ้นพิซซ่า',
    },
    {
      orderPromptTh: 'ลูกค้าสั่งพิซซ่า "3/4 ถาด" (หรือ 75%) จากถาด 8 ชิ้น',
      totalSlices: 8,
      targetSlices: 6,
      tipTh: 'สามในสี่ของถาดคิดเป็นขั้น ๆ ได้: หาว่าหนึ่งในสี่ของถาดคือกี่ชิ้นก่อน แล้วจึงรวมสามส่วนแบบนั้นเข้าด้วยกัน',
    },
    {
      orderPromptTh: 'ลูกค้าสั่งพิซซ่า "30% ของถาด" จากถาดขนาด 10 ชิ้น',
      totalSlices: 10,
      targetSlices: 3,
      tipTh: 'ถาดนี้มีสิบชิ้น แต่ละชิ้นคิดเป็นร้อยละเท่า ๆ กัน ลองคิดว่าแต่ละชิ้นเป็นกี่เปอร์เซ็นต์ แล้วต้องใช้กี่ชิ้นจึงครบตามออเดอร์',
    },
  ];
  const out: Mission[] = base.map((b, i) => ({ id: i + 1, customerTitleTh: '', ...b }));
  const seen = new Set(out.map((m) => `${m.totalSlices}|${m.targetSlices}`));
  const totals = [4, 6, 8, 10, 12, 16, 20];
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const total = rngPick(rng, totals);
    const target = rngInt(rng, 1, total - 1);
    const key = `${total}|${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const g = gcd(target, total);
    const pct = Math.round((target / total) * 100);
    const asPercent = rng() < 0.34 && (target * 100) % total === 0;
    out.push({
      id: out.length + 1,
      customerTitleTh: '',
      orderPromptTh: asPercent
        ? `ลูกค้าสั่งพิซซ่า "${pct}% ของถาด" จากถาดขนาด ${total} ชิ้น`
        : `ลูกค้าสั่งพิซซ่า "${target / g}/${total / g} ถาด" จากถาด ${total} ชิ้น`,
      totalSlices: total,
      targetSlices: target,
      tipTh: 'คิดหนึ่งส่วนของถาดก่อนว่าเป็นกี่ชิ้น แล้วรวมจำนวนส่วนที่ลูกค้าสั่งเข้าด้วยกัน',
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({
      ...m,
      id: idx + 1,
      customerTitleTh: `ออเดอร์ที่ ${idx + 1}/${count}`,
    }));
}

function buildGeometryMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', targetArea: 12, targetPerimeter: 14,
      promptTh: 'ระบายช่องสร้างรูปสี่เหลี่ยมผืนผ้าให้ได้ พื้นที่ 12 ตร.ซม. และ เส้นรอบรูป 14 ซม.',
      tipTh: 'พื้นที่บอกผลคูณของกว้างกับยาว ส่วนเส้นรอบรูปบอกผลบวกของด้านทั้งสี่ ลองไล่คู่ตัวประกอบของพื้นที่เป้าหมาย แล้วตรวจว่าเส้นรอบรูปของคู่ไหนตรงเป้า',
    },
    {
      id: 2, titleTh: '', targetArea: 16, targetPerimeter: 16, requireSquare: true,
      promptTh: 'ระบายช่องสร้างรูปสี่เหลี่ยมจัตุรัสที่มี พื้นที่ 16 ตร.ซม. และ เส้นรอบรูป 16 ซม.',
      tipTh: 'สี่เหลี่ยมจัตุรัสทุกด้านเท่ากัน พื้นที่จึงเป็นด้านคูณตัวเอง และเส้นรอบรูปเป็นด้านบวกกันสี่ครั้ง ลองหาความยาวด้านที่ทำให้ทั้งสองค่าเข้าเป้าพร้อมกัน',
    },
    {
      id: 3, titleTh: '', targetArea: 18, targetPerimeter: 18,
      promptTh: 'ระบายช่องสร้างรูปสี่เหลี่ยมผืนผ้าให้ได้ พื้นที่ 18 ตร.ซม. และ เส้นรอบรูป 18 ซม.',
      tipTh: 'ลองไล่คู่ตัวประกอบของพื้นที่เป้าหมายทีละคู่ แล้วคำนวณเส้นรอบรูปของแต่ละคู่ คู่ที่เส้นรอบรูปตรงเป้าคือขนาดที่ต้องสร้าง',
    },
  ];
  const seen = new Set(out.map((m) => `${m.targetArea}|${m.targetPerimeter}`));
  for (let w = 2; w <= 8; w += 1) {
    for (let h = 2; h <= 6; h += 1) {
      const area = w * h;
      const perimeter = 2 * (w + h);
      const key = `${area}|${perimeter}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: out.length + 1, titleTh: '', targetArea: area, targetPerimeter: perimeter,
        requireSquare: w === h,
        promptTh: `ระบายช่องสร้างรูปสี่เหลี่ยม${w === h ? 'จัตุรัส' : 'ผืนผ้า'}ให้ได้ พื้นที่ ${area} ตร.ซม. และ เส้นรอบรูป ${perimeter} ซม.`,
        tipTh: 'ไล่คู่ตัวประกอบของพื้นที่เป้าหมาย แล้วตรวจเส้นรอบรูปของแต่ละคู่ว่าคู่ไหนตรงเป้า',
      });
    }
  }
  for (let area = 4; area <= 48; area += 1) {
    const key = `${area}|0`;
    if (seen.has(key)) continue;
    let feasible = false;
    for (let w = 1; w <= 8 && !feasible; w += 1) {
      if (area % w === 0 && area / w >= 1 && area / w <= 6) feasible = true;
    }
    if (!feasible) continue;
    seen.add(key);
    out.push({
      id: out.length + 1, titleTh: '', targetArea: area, targetPerimeter: 0,
      promptTh: `ระบายช่องสร้างรูปสี่เหลี่ยมให้ได้ พื้นที่ ${area} ตร.ซม. (เส้นรอบรูปเท่าใดก็ได้)`,
      tipTh: 'พื้นที่คือกว้างคูณยาว ลองไล่คู่ตัวประกอบของพื้นที่เป้าหมายที่วางบนกระดานได้',
    });
  }
  for (let perimeter = 8; perimeter <= 28; perimeter += 2) {
    const key = `0|${perimeter}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1, titleTh: '', targetArea: 0, targetPerimeter: perimeter,
      promptTh: `ระบายช่องสร้างรูปสี่เหลี่ยมให้ได้ เส้นรอบรูป ${perimeter} ซม. (พื้นที่เท่าใดก็ได้)`,
      tipTh: 'เส้นรอบรูปคือด้านกว้างบวกด้านยาวแล้วคูณสอง ลองหาคู่ด้านที่รวมกันได้ครึ่งหนึ่งของเส้นรอบรูปเป้าหมาย',
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({
      ...m,
      id: idx + 1,
      titleTh: `แบบแปลนที่ ${idx + 1}/${count} · ${m.targetArea ? `พื้นที่ ${m.targetArea} ตร.ซม.` : `เส้นรอบรูป ${m.targetPerimeter} ซม.`}`,
    }));
}

function buildCircuitMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', mode: 'series', voltage: 6, bulb1Present: true, bulb2Present: true,
      goalTh: 'จัดหลอดไฟ 2 ดวงให้กระแสไหลผ่านหลอดทั้งสองในเส้นทางเดียวกัน ใช้ถ่าน 6V เป็นเงื่อนไขควบคุม แล้วเปิดสวิตช์เพื่อสังเกตความสว่าง',
      tipTh: 'สังเกตแรงดันที่หลอดแต่ละดวงได้รับ เทียบกับแรงดันรวมของถ่าน แล้วดูว่าความสว่างเป็นอย่างไร',
    },
    {
      id: 2, titleTh: '', mode: 'parallel', voltage: 6, bulb1Present: true, bulb2Present: true,
      goalTh: 'จัดหลอดไฟ 2 ดวงให้แต่ละดวงมีเส้นทางกระแสของตัวเอง ใช้ถ่าน 6V เท่าเดิมและเปิดสวิตช์ แล้วเทียบความสว่างกับภารกิจก่อน',
      tipTh: 'เทียบแรงดันที่แต่ละหลอดได้รับในวงจรนี้กับวงจรเส้นทางเดียว โดยใช้ถ่านก้อนเดิมเป็นตัวควบคุม',
    },
    {
      id: 3, titleTh: '', mode: 'parallel', voltage: 6, bulb1Present: false, bulb2Present: true,
      goalTh: 'คงวงจรที่หลอดแยกเส้นทางกันและเปิดสวิตช์ไว้ แล้วถอดหลอดที่ 1 ออก สังเกตว่าหลอดที่ 2 เกิดอะไรขึ้น',
      tipTh: 'ก่อนถอด ลองคาดการณ์จากเส้นทางกระแส: ถ้าหลอดหนึ่งหายไป เส้นทางของหลอดที่เหลือยังครบวงจรอยู่หรือไม่?',
    },
  ];
  const seen = new Set(out.map((m) => `${m.mode}|${m.voltage}|${m.bulb1Present}|${m.bulb2Present}`));
  for (const mode of ['series', 'parallel'] as const) {
    for (const voltage of [3, 6, 9] as const) {
      for (const bulb1Present of [true, false]) {
        for (const bulb2Present of [true, false]) {
          if (!bulb1Present && !bulb2Present) continue;
          const key = `${mode}|${voltage}|${bulb1Present}|${bulb2Present}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const removed = !bulb1Present ? 'ถอดหลอดที่ 1 ออก ' : !bulb2Present ? 'ถอดหลอดที่ 2 ออก ' : '';
          out.push({
            id: out.length + 1, titleTh: '', mode, voltage, bulb1Present, bulb2Present,
            goalTh: `จัดวงจรแบบ${mode === 'series' ? 'อนุกรม (เส้นทางเดียวกัน)' : 'ขนาน (แยกเส้นทางกัน)'} ใช้ถ่าน ${voltage}V ${removed}แล้วเปิดสวิตช์ สังเกตหลอดที่เหลือ`,
            tipTh:
              mode === 'series'
                ? 'วงจรอนุกรมมีเส้นทางเดียว ถ้าหลอดหนึ่งขาด กระแสจะไหลต่อไม่ได้ทั้งวงจร'
                : 'วงจรขนานแต่ละหลอดมีเส้นทางของตัวเอง หลอดหนึ่งขาดอีกหลอดยังครบวงจร',
          });
        }
      }
    }
  }
  for (let i = 0; out.length < Math.max(count, 80) && i < 400; i += 1) {
    const mode = rngPick(rng, ['series', 'parallel'] as const);
    const voltage = rngPick(rng, [3, 6, 9] as const);
    const focus = rngPick(rng, [
      'อ่านค่าแรงดันที่หลอดที่ 1 ได้รับ',
      'อ่านค่าแรงดันที่หลอดที่ 2 ได้รับ',
      'สังเกตความสว่างของหลอดทั้งสองเทียบกัน',
      'อ่านค่ากระแสรวมในวงจร',
      'เทียบแรงดันรวมของถ่านกับแรงดันที่หลอดแต่ละดวงได้รับ',
    ]);
    const bulbCombo = rngPick(rng, [[true, true], [false, true], [true, false]] as const);
    const goalKey = `focus|${mode}|${voltage}|${focus}|${bulbCombo[0]}|${bulbCombo[1]}`;
    if (seen.has(goalKey)) continue;
    seen.add(goalKey);
    const removedTh = !bulbCombo[0] ? 'ถอดหลอดที่ 1 ออก ' : !bulbCombo[1] ? 'ถอดหลอดที่ 2 ออก ' : 'หลอดครบทั้งสองดวง ';
    out.push({
      id: out.length + 1, titleTh: '', mode, voltage,
      bulb1Present: bulbCombo[0], bulb2Present: bulbCombo[1],
      goalTh: `สำรวจแบบนักวิทยาศาสตร์: จัดวงจร${mode === 'series' ? 'อนุกรม' : 'ขนาน'} ถ่าน ${voltage}V ${removedTh}เปิดสวิตช์ แล้ว${focus}`,
      tipTh: 'เทียบแรงดันที่หลอดแต่ละดวงได้รับกับแรงดันรวมของถ่าน ว่าแบ่งกันหรือได้เต็ม',
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({
      ...m,
      id: idx + 1,
      titleTh: `ภารกิจที่ ${idx + 1}/${count} · วงจร${m.mode === 'series' ? 'อนุกรม' : 'ขนาน'} ${m.voltage}V`,
    }));
}

const LIQUID_DENSITY: Record<string, number> = { oil: 0.8, water: 1.0, saltwater: 1.25 };

function buildDensityMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', liquidId: 'water', minDensity: 0, maxDensity: 0.99, floats: true,
      goalTh: 'ใช้ของเหลวชนิดแรกเป็นเงื่อนไขควบคุม แล้วปรับมวลและปริมาตรจนวัตถุลอยบนผิวของเหลวนั้น',
      tipTh: 'ลองเปลี่ยนมวล (m) หรือปริมาตร (V) ทีละอย่าง แล้วสังเกตว่าค่า D = m ÷ V และการลอย–จมเปลี่ยนไปอย่างไร',
    },
    {
      id: 2, titleTh: '', liquidId: 'saltwater', minDensity: 1.05, maxDensity: 1.2, floats: true,
      goalTh: 'ตั้งความหนาแน่นวัตถุให้อยู่ระหว่าง 1.05 – 1.20 g/cm³ แล้วเลือกของเหลวที่ทำให้วัตถุชิ้นเดิมลอยขึ้นมาได้',
      tipTh: 'เทียบความหนาแน่นของวัตถุกับความหนาแน่นของของเหลวแต่ละชนิดก่อนเลือก ว่าชนิดใดมากกว่ากัน',
    },
    {
      id: 3, titleTh: '', liquidId: 'water', minDensity: 1.99, maxDensity: 2.01, floats: null,
      goalTh: 'ปรับมวล (m) และปริมาตร (V) ให้ได้ค่า D = 2.00 g/cm³ พอดี',
      tipTh: 'คำนวณ D = m ÷ V ทุกครั้งที่ปรับค่า แล้วสังเกตว่ามวลกับปริมาตรสัมพันธ์กันอย่างไรเมื่อค่าเข้าใกล้เป้าหมาย',
    },
  ];
  const seen = new Set(out.map((m) => `${m.liquidId}|${m.minDensity}|${m.maxDensity}`));
  const liquids = [
    { id: 'oil', labelTh: 'น้ำมันพืช', density: 0.8 },
    { id: 'water', labelTh: 'น้ำจืด', density: 1.0 },
    { id: 'saltwater', labelTh: 'น้ำเกลือเข้มข้น', density: 1.25 },
  ];
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const liquid = rngPick(rng, liquids);
    const kind = rngInt(rng, 0, 2);
    let minDensity: number;
    let maxDensity: number;
    let floats: boolean | null;
    let goalTh: string;
    if (kind === 0) {
      const targets = [0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1.0, 1.1, 1.2, 1.25, 1.33, 1.4, 1.5, 1.6, 1.75, 1.8, 2.0, 2.2, 2.4, 2.5, 2.67, 3.0, 3.33, 4.0];
      const target = rngPick(rng, targets);
      minDensity = Math.round((target - 0.01) * 100) / 100;
      maxDensity = Math.round((target + 0.01) * 100) / 100;
      floats = null;
      goalTh = `ปรับมวล (m) และปริมาตร (V) ให้ได้ความหนาแน่น D = ${target.toFixed(2)} g/cm³ พอดี ใน${liquid.labelTh}`;
    } else if (kind === 1) {
      const lo = Math.round((liquid.density - 0.6 + rngInt(rng, 0, 9) * 0.05) * 100) / 100;
      minDensity = Math.max(0.1, lo);
      maxDensity = Math.round((liquid.density - 0.05) * 100) / 100;
      floats = true;
      goalTh = `ทำให้วัตถุลอยใน${liquid.labelTh} โดยตั้งความหนาแน่นวัตถุระหว่าง ${minDensity.toFixed(2)} – ${maxDensity.toFixed(2)} g/cm³`;
    } else {
      minDensity = Math.round((liquid.density + 0.05 + rngInt(rng, 0, 11) * 0.05) * 100) / 100;
      maxDensity = Math.round((minDensity + 0.4) * 100) / 100;
      floats = false;
      goalTh = `ทำให้วัตถุจมใน${liquid.labelTh} โดยตั้งความหนาแน่นวัตถุระหว่าง ${minDensity.toFixed(2)} – ${maxDensity.toFixed(2)} g/cm³`;
    }
    const key = `${liquid.id}|${minDensity}|${maxDensity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1, titleTh: '', goalTh,
      tipTh: 'คำนวณ D = m ÷ V ทุกครั้งที่ปรับค่า แล้วเทียบกับความหนาแน่นของของเหลวว่าวัตถุจะลอยหรือจม',
      liquidId: liquid.id, minDensity, maxDensity, floats,
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({
      ...m,
      id: idx + 1,
      titleTh: `ภารกิจที่ ${idx + 1}/${count} · ความหนาแน่นและการลอย–จม`,
    }));
}

function buildAstroMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', targetAngle: 180, tolerance: 10,
      goalTh: 'เลื่อนดวงจันทร์ไปรอบโลกจนเห็นด้านสว่างของดวงจันทร์มากที่สุด สังเกตตำแหน่งของโลกเทียบกับดวงอาทิตย์และดวงจันทร์',
      tipTh: 'สังเกตว่าเมื่อเห็นด้านสว่างมากที่สุด ดวงจันทร์อยู่ฝั่งใดของโลกเมื่อเทียบกับดวงอาทิตย์',
    },
    {
      id: 2, titleTh: '', targetAngle: 0, tolerance: 10,
      goalTh: 'เลื่อนดวงจันทร์ไปรอบโลกจนด้านสว่างหันออกจากโลกมากที่สุด สังเกตว่าดวงจันทร์อยู่ตรงไหนเทียบกับดวงอาทิตย์และโลก',
      tipTh: 'สังเกตตำแหน่งที่ดวงจันทร์อยู่แนวเดียวกับดวงอาทิตย์และโลก ว่าวัตถุใดอยู่ตรงกลาง',
    },
    {
      id: 3, titleTh: '', targetAngle: 90, tolerance: 10,
      goalTh: 'เลื่อนดวงจันทร์ไปรอบโลกจนเห็นด้านสว่างเพียงครึ่งหนึ่ง โดยเป็นช่วงที่ดวงจันทร์กำลังสว่างเพิ่มขึ้น',
      tipTh: 'สังเกตว่าด้านสว่างอยู่ฝั่งใด และตำแหน่งนี้อยู่ระหว่างตำแหน่งเดือนดับกับตำแหน่งเต็มดวงอย่างไร',
    },
  ];
  const seen = new Set<string | number>(out.map((m) => m.targetAngle as number));
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const angle = rngInt(rng, 0, 23) * 15;
    if (seen.has(angle)) continue;
    seen.add(angle);
    const litPct = Math.round(((1 - Math.cos((angle * Math.PI) / 180)) / 2) * 100);
    out.push({
      id: out.length + 1, titleTh: '', targetAngle: angle, tolerance: 10,
      goalTh: `เลื่อนดวงจันทร์ไปรอบโลกจนด้านสว่างที่มองเห็นประมาณ ${litPct}% ของดวง ในช่วง${angle === 0 || angle === 180 ? 'เรียงตัวกับโลกและดวงอาทิตย์' : angle < 180 ? 'ข้างขึ้น (ก่อนวันเพ็ญ)' : 'ข้างแรม (หลังวันเพ็ญ)'} สังเกตตำแหน่งเทียบกับดวงอาทิตย์และโลก`,
      tipTh: 'ด้านสว่างเพิ่มขึ้นเมื่อดวงจันทร์เคลื่อนจากตำแหน่งเดือนดับไปสู่ตำแหน่งเต็มดวง ลองเลื่อนช้า ๆ และสังเกตร้อยละความสว่าง',
    });
  }
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const angle = (rngInt(rng, 0, 11) * 30 + 10) % 360;
    const litPct = Math.round(((1 - Math.cos((angle * Math.PI) / 180)) / 2) * 100);
    const focus = rngPick(rng, [
      'บอกตัวเองว่าเป็นข้างขึ้นหรือข้างแรม',
      'สังเกตว่าด้านสว่างอยู่ฝั่งซ้ายหรือฝั่งขวา',
      'เทียบตำแหน่งนี้กับตำแหน่งเดือนดับ',
      'เทียบตำแหน่งนี้กับตำแหน่งวันเพ็ญ',
      'สังเกตแนวเรียงตัวของดวงอาทิตย์ โลก และดวงจันทร์',
    ]);
    const goalKey = `astro|${angle}|${focus}`;
    if (seen.has(goalKey)) continue;
    seen.add(goalKey);
    out.push({
      id: out.length + 1, titleTh: '', targetAngle: angle, tolerance: 10,
      goalTh: `ทบทวนตำแหน่งดวงจันทร์ช่วง${angle < 180 ? 'ข้างขึ้น' : 'ข้างแรม'}: เลื่อนจนด้านสว่างที่มองเห็นประมาณ ${litPct}% แล้ว${focus}`,
      tipTh: 'ข้างขึ้นด้านสว่างเพิ่มขึ้นทุกคืน ส่วนข้างแรมด้านสว่างลดลง สังเกตว่าตำแหน่งอยู่ก่อนหรือหลังวันเพ็ญ',
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({
      ...m,
      id: idx + 1,
      titleTh: `ภารกิจที่ ${idx + 1}/${count} · ข้างขึ้น–ข้างแรม`,
    }));
}

const SENTENCE_SUBJECTS = [
  { en: 'She', th: 'เธอ', third: true, be: 'is' },
  { en: 'He', th: 'เขา', third: true, be: 'is' },
  { en: 'They', th: 'พวกเขา', third: false, be: 'are' },
  { en: 'We', th: 'พวกเรา', third: false, be: 'are' },
  { en: 'My sister', th: 'พี่สาวของฉัน', third: true, be: 'is' },
  { en: 'The boys', th: 'เด็กผู้ชายเหล่านั้น', third: false, be: 'are' },
  { en: 'My brother', th: 'น้องชายของฉัน', third: true, be: 'is' },
  { en: 'The girls', th: 'เด็กผู้หญิงเหล่านั้น', third: false, be: 'are' },
  { en: 'Namo', th: 'นะโม', third: true, be: 'is' },
  { en: 'My friends', th: 'เพื่อน ๆ ของฉัน', third: false, be: 'are' },
];
const SENTENCE_VERBS = [
  { base: 'play', third: 'plays', ing: 'playing', th: 'เล่น', object: 'football', objectTh: 'ฟุตบอล' },
  { base: 'read', third: 'reads', ing: 'reading', th: 'อ่าน', object: 'a story book', objectTh: 'หนังสือเรื่องเล่า' },
  { base: 'study', third: 'studies', ing: 'studying', th: 'เรียน', object: 'English', objectTh: 'ภาษาอังกฤษ' },
  { base: 'watch', third: 'watches', ing: 'watching', th: 'ดู', object: 'a cartoon', objectTh: 'การ์ตูน' },
  { base: 'draw', third: 'draws', ing: 'drawing', th: 'วาด', object: 'a picture', objectTh: 'รูปภาพ' },
  { base: 'visit', third: 'visits', ing: 'visiting', th: 'ไปเที่ยว', object: 'the zoo', objectTh: 'สวนสัตว์' },
  { base: 'cook', third: 'cooks', ing: 'cooking', th: 'ทำอาหาร', object: 'fried rice', objectTh: 'ข้าวผัด' },
  { base: 'practice', third: 'practices', ing: 'practicing', th: 'ฝึก', object: 'the piano', objectTh: 'เปียโน' },
  { base: 'clean', third: 'cleans', ing: 'cleaning', th: 'ทำความสะอาด', object: 'the classroom', objectTh: 'ห้องเรียน' },
  { base: 'help', third: 'helps', ing: 'helping', th: 'ช่วย', object: 'the teacher', objectTh: 'คุณครู' },
  { base: 'water', third: 'waters', ing: 'watering', th: 'รดน้ำ', object: 'the flowers', objectTh: 'ดอกไม้' },
  { base: 'build', third: 'builds', ing: 'building', th: 'สร้าง', object: 'a sand castle', objectTh: 'ปราสาททราย' },
];
const SENTENCE_TIMES = [
  { en: 'every day', th: 'ทุกวัน' },
  { en: 'every Sunday', th: 'ทุกวันอาทิตย์' },
  { en: 'after school', th: 'หลังเลิกเรียน' },
  { en: 'every morning', th: 'ทุกเช้า' },
];

function buildSentenceMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', thaiMeaning: 'เธอเล่นเทนนิสทุกวันอาทิตย์',
      patternHint: 'โครงสร้างกิจวัตร: ประธาน + กริยา (ประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้าย) + กรรม + คำบอกเวลา — ลองจับคู่บล็อกแต่ละใบกับหน้าที่ของมันก่อนวาง',
      slotLabels: ['ประธาน (S)', 'กริยา (V)', 'กรรม (O)', 'คำบอกเวลา (Time)'],
      correctTokens: ['She', 'plays', 'tennis', 'every Sunday'],
      bankTokens: ['tennis', 'every Sunday', 'She', 'plays'],
      explanationTh: 'ประธาน She (เอกพจน์) + กริยา plays (เติม s) + กรรม tennis + คำบอกเวลา every Sunday วางท้ายประโยคเสมอ',
    },
    {
      id: 2, titleTh: '', thaiMeaning: 'พวกเขากำลังเรียนภาษาอังกฤษอยู่ในตอนนี้',
      patternHint: 'โครงสร้างเหตุการณ์กำลังเกิด: ประธาน + กริยา be ให้ตรงจำนวนประธาน + กริยาเติม ing + กรรม + คำบอกเวลา — บล็อกใบไหนทำหน้าที่อะไร?',
      slotLabels: ['ประธาน (S)', 'Verb to be', 'กริยา V-ing', 'กรรม (O)', 'เวลา (Time)'],
      correctTokens: ['They', 'are', 'studying', 'English', 'now'],
      bankTokens: ['studying', 'now', 'They', 'English', 'are'],
      explanationTh: 'Present Continuous เรียงเป็น They + are + studying + English + now',
    },
    {
      id: 3, titleTh: '', thaiMeaning: 'คุณได้ไปเที่ยวสวนสัตว์เมื่อวานนี้ไหม?',
      patternHint: 'โครงสร้างคำถามอดีต: กริยาช่วยอดีต + ประธาน + กริยาช่อง 1 รูปเดิม + สถานที่ + คำบอกเวลา — เมื่อกริยาช่วยบอกอดีตไปแล้ว กริยาแท้ต้องผันซ้ำหรือไม่?',
      slotLabels: ['กริยาช่วยอดีต', 'ประธาน (S)', 'กริยาช่อง 1 (V1)', 'สถานที่', 'เวลา (Time)'],
      correctTokens: ['Did', 'you', 'visit', 'the zoo', 'yesterday?'],
      bankTokens: ['the zoo', 'visit', 'Did', 'yesterday?', 'you'],
      explanationTh: 'ประโยคคำถามอดีตขึ้นต้นด้วย Did + ประธาน + กริยาช่อง 1 (visit ไม่เติม ed) + ส่วนขยาย',
    },
  ];
  const seen = new Set(out.map((c) => (c.correctTokens as string[]).join(' ')));
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const subj = rngPick(rng, SENTENCE_SUBJECTS);
    const verb = rngPick(rng, SENTENCE_VERBS);
    const time = rngPick(rng, SENTENCE_TIMES);
    const pattern = rngInt(rng, 0, 3);
    let tokens: string[];
    let thaiMeaning: string;
    let patternHint: string;
    let slotLabels: string[];
    let explanationTh: string;
    if (pattern === 0) {
      tokens = [subj.en, subj.third ? verb.third : verb.base, verb.object, time.en];
      thaiMeaning = `${subj.th}${verb.th}${verb.objectTh}${time.th}`;
      patternHint = 'โครงสร้างกิจวัตร: ประธาน + กริยา (ประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้าย) + กรรม + คำบอกเวลา';
      slotLabels = ['ประธาน (S)', 'กริยา (V)', 'กรรม (O)', 'คำบอกเวลา (Time)'];
      explanationTh = `กิจวัตรใช้ Present Simple ประธาน${subj.third ? 'เอกพจน์บุรุษที่สาม กริยาต้องเติม s/es' : 'พหูพจน์ กริยาใช้รูปเดิม'}`;
    } else if (pattern === 1) {
      tokens = [subj.en, subj.be, verb.ing, verb.object, 'now'];
      thaiMeaning = `${subj.th}กำลัง${verb.th}${verb.objectTh}อยู่ในตอนนี้`;
      patternHint = 'โครงสร้างเหตุการณ์กำลังเกิด: ประธาน + กริยา be ให้ตรงจำนวนประธาน + กริยาเติม ing + กรรม + คำบอกเวลา';
      slotLabels = ['ประธาน (S)', 'Verb to be', 'กริยา V-ing', 'กรรม (O)', 'เวลา (Time)'];
      explanationTh = 'เหตุการณ์กำลังเกิดใช้ Present Continuous คือ be + กริยาเติม ing';
    } else if (pattern === 2) {
      tokens = ['Did', subj.en === 'They' || subj.en === 'We' ? subj.en.toLowerCase() : 'you', verb.base, verb.object, 'yesterday?'];
      thaiMeaning = `${tokens[1] === 'you' ? 'คุณ' : subj.th}ได้${verb.th}${verb.objectTh}เมื่อวานนี้ไหม?`;
      patternHint = 'โครงสร้างคำถามอดีต: กริยาช่วยอดีต + ประธาน + กริยาช่อง 1 รูปเดิม + กรรม + คำบอกเวลา';
      slotLabels = ['กริยาช่วยอดีต', 'ประธาน (S)', 'กริยาช่อง 1 (V1)', 'กรรม (O)', 'เวลา (Time)'];
      explanationTh = 'คำถามอดีตขึ้นต้นด้วย Did แล้วกริยาแท้ใช้ช่อง 1 รูปเดิม ไม่ผันซ้ำ';
    } else {
      tokens = [subj.en, 'will', verb.base, verb.object, 'tomorrow'];
      thaiMeaning = `${subj.th}จะ${verb.th}${verb.objectTh}พรุ่งนี้`;
      patternHint = 'โครงสร้างอนาคต: ประธาน + กริยาช่วยบอกอนาคต + กริยารูปเดิม + กรรม + คำบอกเวลา';
      slotLabels = ['ประธาน (S)', 'กริยาช่วยอนาคต', 'กริยารูปเดิม (V1)', 'กรรม (O)', 'เวลา (Time)'];
      explanationTh = 'อนาคตใช้ will + กริยารูปเดิมเสมอ ไม่ว่าประธานจะเป็นใคร';
    }
    const key = tokens.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    const bank = shuffle(rng, tokens);
    out.push({
      id: out.length + 1, titleTh: '', thaiMeaning, patternHint, slotLabels,
      correctTokens: tokens,
      bankTokens: bank.every((t, idx) => t === tokens[idx]) ? [...bank.slice(1), bank[0]!] : bank,
      explanationTh,
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({ ...m, id: idx + 1, titleTh: `ภารกิจ ${idx + 1}/${count} · ประกอบประโยคให้ตรงความหมาย` }));
}

const TENSE_VERBS = [
  { base: 'drink', past: 'drank', ing: 'drinking', object: 'milk' },
  { base: 'buy', past: 'bought', ing: 'buying', object: 'a cake' },
  { base: 'start', past: 'started', ing: 'starting', object: 'a project' },
  { base: 'read', past: 'read', ing: 'reading', object: 'a book' },
  { base: 'play', past: 'played', ing: 'playing', object: 'football' },
  { base: 'write', past: 'wrote', ing: 'writing', object: 'a letter' },
  { base: 'visit', past: 'visited', ing: 'visiting', object: 'grandma' },
  { base: 'draw', past: 'drew', ing: 'drawing', object: 'a picture' },
  { base: 'cook', past: 'cooked', ing: 'cooking', object: 'dinner' },
  { base: 'study', past: 'studied', ing: 'studying', object: 'science' },
];
const TENSE_SUBJECTS = [
  { en: 'Ben', be: 'is' }, { en: 'Mali', be: 'is' }, { en: 'They', be: 'are' },
  { en: 'We', be: 'are' }, { en: 'The cat', be: 'is' }, { en: 'My friends', be: 'are' },
];

function buildTenseMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', sentenceBefore: 'Look! The cat', sentenceAfter: 'milk right now.',
      keyword: 'Look! / right now', correctZone: 'now',
      verbOptions: ['drank', 'is drinking', 'will drink'], correctVerbIndex: 1,
      hintTh: 'สังเกตคำเรียกให้ดูและคำบอกเวลาท้ายประโยค: เหตุการณ์กำลังเกิดต่อหน้า จบไปแล้ว หรือยังไม่เกิด? เลื่อนเข็มเวลาไปฝั่งที่ตรงกับช่วงเวลานั้น แล้วเลือกรูปกริยาที่เข้าคู่กับช่วงเวลาและจำนวนประธาน',
      explanationTh: 'right now คือปัจจุบันที่กำลังเกิดขึ้น (Present Continuous) และ The cat = 1 ตัว จึงใช้ "is drinking"',
    },
    {
      id: 2, titleTh: '', sentenceBefore: 'Yesterday, Ben', sentenceAfter: 'a huge cake for his mom.',
      keyword: 'Yesterday', correctZone: 'past',
      verbOptions: ['buys', 'bought', 'will buy'], correctVerbIndex: 1,
      hintTh: 'สังเกตคำบอกเวลาต้นประโยค: เหตุการณ์จบไปแล้วหรือยัง? กริยาแปลว่าซื้อเป็นกริยาผิดปกติ รูปอดีตของมันเปลี่ยนรูปพิเศษ ไม่เติมตัวลงท้ายตามกฎ — เลื่อนเข็มเวลาและเลือกรูปกริยาให้เข้าคู่กัน',
      explanationTh: 'Yesterday คืออดีต (Past Simple) กริยาช่อง 2 ของ buy คือ "bought"',
    },
    {
      id: 3, titleTh: '', sentenceBefore: 'Next week, we', sentenceAfter: 'a science project together.',
      keyword: 'Next week', correctZone: 'future',
      verbOptions: ['started', 'are starting', 'will start'], correctVerbIndex: 2,
      hintTh: 'สังเกตคำบอกเวลาต้นประโยค: เหตุการณ์ยังไม่เกิดขึ้นใช่หรือไม่? โครงสร้างบอกอนาคตใช้กริยาช่วยตามด้วยกริยารูปเดิม — เลื่อนเข็มเวลาไปฝั่งที่ตรง แล้วเลือกรูปกริยาสองส่วนที่เข้าคู่กัน',
      explanationTh: 'Next week คืออนาคต (Future Simple) ใช้ will + V1 = "will start"',
    },
  ];
  const seen = new Set(out.map((c) => `${c.sentenceBefore}|${c.sentenceAfter}|${c.keyword}`));
  const markers = [
    { zone: 'past', word: 'Yesterday', place: 'before' },
    { zone: 'past', word: 'last night', place: 'after' },
    { zone: 'now', word: 'right now', place: 'after' },
    { zone: 'now', word: 'Look!', place: 'before' },
    { zone: 'future', word: 'Tomorrow', place: 'before' },
    { zone: 'future', word: 'next week', place: 'after' },
  ] as const;
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const subj = rngPick(rng, TENSE_SUBJECTS);
    const verb = rngPick(rng, TENSE_VERBS);
    const marker = rngPick(rng, markers);
    const correctForm =
      marker.zone === 'past' ? verb.past : marker.zone === 'now' ? `${subj.be} ${verb.ing}` : `will ${verb.base}`;
    const order = shuffle(rng, [verb.past, `${subj.be} ${verb.ing}`, `will ${verb.base}`]);
    const sentenceBefore = marker.place === 'before' ? `${marker.word}, ${subj.en}` : subj.en;
    const sentenceAfter = marker.place === 'after' ? `${verb.object} ${marker.word}.` : `${verb.object}.`;
    const key = `${sentenceBefore}|${sentenceAfter}|${marker.word}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: out.length + 1, titleTh: '', sentenceBefore, sentenceAfter, keyword: marker.word,
      correctZone: marker.zone, verbOptions: order, correctVerbIndex: order.indexOf(correctForm),
      hintTh: 'สังเกตคำบอกเวลาในประโยคก่อนว่าเหตุการณ์จบแล้ว กำลังเกิด หรือยังไม่เกิด แล้วเลื่อนเข็มเวลาและเลือกรูปกริยาให้เข้าคู่กัน',
      explanationTh: `คำบอกเวลา "${marker.word}" บอกช่วงเวลา${marker.zone === 'past' ? 'อดีต' : marker.zone === 'now' ? 'ปัจจุบันที่กำลังเกิด' : 'อนาคต'} จึงใช้รูปกริยา "${correctForm}"`,
    });
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({ ...m, id: idx + 1, titleTh: `ภารกิจ ${idx + 1}/${count} · เลื่อนเข็มเวลาให้ตรงคำบอกเวลา` }));
}

function buildContextMissions(rng: () => number, count: number): Mission[] {
  const out: Mission[] = [
    {
      id: 1, titleTh: '', sceneLabelTh: 'สถานที่: หน้าห้องสมุดโรงเรียน (School Library)',
      dialogueLines: ['NOTICE: The library closes ___ 4:30 p.m. on weekdays.', 'Please return all books before leaving.'],
      cluePhrase: '4:30 p.m. (เวลาบอกนาฬิกาที่แน่นอน)',
      clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่าง: เป็นเวลาแบบนาฬิกาเป๊ะ ๆ ชื่อวัน หรือชื่อเดือน? บุพบทแต่ละคำใช้กับกลุ่มเวลาต่างกัน ลองเทียบคำอธิบายใต้ตัวเลือกกับกลุ่มเวลาที่เห็น',
      options: [
        { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' }, { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
        { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'under', glossTh: 'ข้างใต้' },
      ],
      correctIdx: 0, explanationTh: '4:30 p.m. เป็นเวลาบอกนาฬิกาที่เจาะจง จึงใช้ "at 4:30 p.m."',
    },
    {
      id: 2, titleTh: '', sceneLabelTh: 'สถานที่: หน้าประตูโรงเรียนตอนเย็น',
      dialogueLines: ['A: Why did you bring an umbrella today?', 'B: I brought it ___ the sky looked dark and cloudy.'],
      cluePhrase: 'Why ...? (ถามหาเหตุผล)',
      clueMeaningTh: 'ดูคำถามของฝ่ายแรก: เขาถามหาสาเหตุใช่หรือไม่? และประโยคหลังช่องว่างเล่าอะไร — เป็นสาเหตุ ผลลัพธ์ หรือเรื่องขัดแย้ง? เลือกคำเชื่อมที่บอกความสัมพันธ์นั้น',
      options: [
        { word: 'but', glossTh: 'แต่ (ขัดแย้ง)' }, { word: 'because', glossTh: 'เพราะว่า (บอกเหตุผล)' },
        { word: 'or', glossTh: 'หรือ (ให้เลือก)' }, { word: 'and', glossTh: 'และ (คล้อยตาม)' },
      ],
      correctIdx: 1, explanationTh: 'เมื่อตอบคำถาม Why และประโยคหลังคือสาเหตุ (ท้องฟ้ามืดครึ้ม) ต้องใช้ "because"',
    },
    {
      id: 3, titleTh: '', sceneLabelTh: 'สถานที่: ห้องประกาศผลสอบเข้า ม.1',
      dialogueLines: ['Namo studied hard every evening and won first place!', 'His parents were very ___ of his success.'],
      cluePhrase: 'won first place / success (สอบได้ที่ 1 / ความสำเร็จ)',
      clueMeaningTh: 'ดูอารมณ์ของเรื่อง: เป็นข่าวดีหรือข่าวร้าย? และสังเกตคำเล็ก ๆ ที่ตามหลังช่องว่าง — คำแสดงความรู้สึกคำไหนใช้คู่กับคำนั้นได้ ลองเทียบความหมายใต้ตัวเลือก',
      options: [
        { word: 'angry', glossTh: 'โกรธ' }, { word: 'bored', glossTh: 'เบื่อ' },
        { word: 'proud', glossTh: 'ภูมิใจ (proud of)' }, { word: 'sleepy', glossTh: 'ง่วงนอน' },
      ],
      correctIdx: 2, explanationTh: 'สอบได้ที่ 1 เป็นความสำเร็จ และคู่คำที่ออกสอบบ่อยคือ "proud of" (ภูมิใจใน...)',
    },
  ];
  const seen = new Set(out.map((c) => (c.dialogueLines as string[]).join('|')));
  const times = ['7:00 a.m.', '8:30 a.m.', '12:00 p.m.', '3:45 p.m.', '6:15 p.m.', '9:00 a.m.', '10:20 a.m.', '1:30 p.m.', '4:00 p.m.', '5:50 p.m.'];
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const months = ['January', 'March', 'May', 'August', 'October', 'December', 'February', 'April', 'June', 'September'];
  const nouns = [
    { word: 'umbrella', vowel: true }, { word: 'apple', vowel: true }, { word: 'egg', vowel: true },
    { word: 'book', vowel: false }, { word: 'pencil', vowel: false }, { word: 'dog', vowel: false },
    { word: 'orange', vowel: true }, { word: 'elephant', vowel: true }, { word: 'cat', vowel: false },
    { word: 'ruler', vowel: false },
  ];
  const push = (c: Omit<Mission, 'id' | 'titleTh'>) => {
    const key = (c.dialogueLines as string[]).join('|');
    if (seen.has(key) || out.length >= count) return;
    seen.add(key);
    const opts = c.options as Array<{ word: string; glossTh: string }>;
    const shuffled = shuffle(rng, opts.map((o, idx) => ({ ...o, wasCorrect: idx === c.correctIdx })));
    out.push({
      ...c,
      options: shuffled.map(({ wasCorrect: _w, ...o }) => o),
      correctIdx: shuffled.findIndex((o) => o.wasCorrect),
      id: out.length + 1,
      titleTh: '',
    });
  };
  for (let i = 0; out.length < count && i < 3000; i += 1) {
    const kind = rngInt(rng, 0, 5);
    const round = rngInt(rng, 0, 59);
    if (kind === 0) {
      const t = times[round % times.length]!;
      push({
        sceneLabelTh: 'สถานที่: ป้ายประกาศโรงเรียน',
        dialogueLines: [`NOTICE: The school gate opens ___ ${t} every day.`, 'Please arrive on time.'],
        cluePhrase: `${t} (เวลาบอกนาฬิกาที่แน่นอน)`,
        clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่าง: เป็นเวลาแบบนาฬิกาเป๊ะ ๆ ชื่อวัน หรือชื่อเดือน? บุพบทแต่ละคำใช้กับกลุ่มเวลาต่างกัน',
        options: [
          { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' }, { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
          { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'under', glossTh: 'ข้างใต้' },
        ],
        correctIdx: 0, explanationTh: `${t} เป็นเวลาบอกนาฬิกาที่เจาะจง จึงใช้ "at ${t}"`,
      });
    } else if (kind === 1) {
      const d = days[round % days.length]!;
      push({
        sceneLabelTh: 'สถานที่: ตารางเรียนหน้าห้อง',
        dialogueLines: [`We have science class ___ ${d}.`, 'Bring your science book.'],
        cluePhrase: `${d} (ชื่อวัน)`,
        clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่างว่าเป็นชื่อวัน เวลานาฬิกา หรือชื่อเดือน แล้วเลือกบุพบทของกลุ่มนั้น',
        options: [
          { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
          { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' }, { word: 'behind', glossTh: 'ข้างหลัง' },
        ],
        correctIdx: 1, explanationTh: `ชื่อวันใช้บุพบท "on ${d}"`,
      });
    } else if (kind === 2) {
      const m = months[round % months.length]!;
      push({
        sceneLabelTh: 'สถานที่: ปฏิทินโรงเรียน',
        dialogueLines: [`The school fair is ___ ${m}.`, 'Everyone is excited.'],
        cluePhrase: `${m} (ชื่อเดือน)`,
        clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่างว่าเป็นชื่อเดือน ชื่อวัน หรือเวลานาฬิกา แล้วเลือกบุพบทของกลุ่มนั้น',
        options: [
          { word: 'on', glossTh: 'ใช้กับวัน / วันที่' }, { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' },
          { word: 'in', glossTh: 'ใช้กับเดือน / ปี' }, { word: 'above', glossTh: 'เหนือ' },
        ],
        correctIdx: 2, explanationTh: `ชื่อเดือนใช้บุพบท "in ${m}"`,
      });
    } else if (kind === 3) {
      const n = nouns[round % nouns.length]!;
      push({
        sceneLabelTh: 'สถานที่: ร้านค้าใกล้โรงเรียน',
        dialogueLines: [`I bought ___ ${n.word} at the shop.`, 'It was not expensive.'],
        cluePhrase: `${n.word} (คำนามเอกพจน์นับได้)`,
        clueMeaningTh: 'ฟังเสียงแรกของคำนามหลังช่องว่างว่าเป็นเสียงสระหรือพยัญชนะ แล้วเลือกคำนำหน้านามให้เข้ากับเสียงนั้น',
        options: [
          { word: 'a', glossTh: 'ใช้นำหน้าคำนามเอกพจน์เสียงพยัญชนะ' },
          { word: 'an', glossTh: 'ใช้นำหน้าคำนามเอกพจน์เสียงสระ' },
          { word: 'many', glossTh: 'หลาย (ใช้กับพหูพจน์)' },
          { word: 'some', glossTh: 'บ้าง (ใช้กับพหูพจน์/นับไม่ได้)' },
        ],
        correctIdx: n.vowel ? 1 : 0,
        explanationTh: `${n.word} ขึ้นต้นด้วยเสียง${n.vowel ? 'สระ จึงใช้ "an"' : 'พยัญชนะ จึงใช้ "a"'}`
      });
    } else if (kind === 4) {
      const places = ['the library', 'the classroom', 'the hospital', 'the museum', 'the exam room', 'the temple', 'the cinema', 'the train', 'the meeting room', 'the nursery'];
      const p = places[round % places.length]!;
      push({
        sceneLabelTh: `สถานที่: ${p}`,
        dialogueLines: [`Please be quiet. You ___ make noise in ${p}.`, 'Other people are working.'],
        cluePhrase: 'Please be quiet (กรุณาเงียบ)',
        clueMeaningTh: 'ดูน้ำเสียงของประโยคแรกว่าเป็นคำขอร้องให้ทำ หรือห้ามทำ แล้วเลือกกริยาช่วยที่บอกข้อห้าม',
        options: [
          { word: 'must', glossTh: 'ต้อง (บังคับให้ทำ)' }, { word: 'can', glossTh: 'สามารถ' },
          { word: "mustn't", glossTh: 'ห้าม (บังคับไม่ให้ทำ)' }, { word: 'will', glossTh: 'จะ (อนาคต)' },
        ],
        correctIdx: 2, explanationTh: 'ขอให้เงียบแปลว่าห้ามส่งเสียง จึงใช้ "mustn\'t"',
      });
    } else {
      const pairs = [
        ['an elephant', 'a mouse', 'big'], ['a giraffe', 'a dog', 'tall'],
        ['a plane', 'a bicycle', 'fast'], ['a whale', 'a fish', 'big'],
        ['a mountain', 'a hill', 'high'], ['a truck', 'a car', 'heavy'],
        ['a cheetah', 'a turtle', 'fast'], ['a bear', 'a rabbit', 'strong'],
        ['a river', 'a stream', 'long'], ['a building', 'a house', 'tall'],
      ] as const;
      const [a, b, adj] = pairs[round % pairs.length]!;
      const comparative = adj === 'big' ? 'bigger' : adj === 'heavy' ? 'heavier' : `${adj}er`;
      const superlative = adj === 'big' ? 'biggest' : adj === 'heavy' ? 'heaviest' : `${adj}est`;
      push({
        sceneLabelTh: 'สถานที่: ห้องเรียนวิทยาศาสตร์',
        dialogueLines: [`${a[0]!.toUpperCase()}${a.slice(1)} is ___ than ${b}.`, 'Look at the picture.'],
        cluePhrase: 'than (คำบอกการเปรียบเทียบ)',
        clueMeaningTh: 'เห็นคำว่า than หลังช่องว่าง แปลว่าเป็นการเปรียบเทียบสองสิ่ง รูปคำคุณศัพท์ต้องเปลี่ยนอย่างไร?',
        options: [
          { word: adj, glossTh: 'รูปปกติ ไม่เปรียบเทียบ' },
          { word: comparative, glossTh: 'รูปเปรียบเทียบขั้นกว่า' },
          { word: superlative, glossTh: 'รูปเปรียบเทียบขั้นสุด' },
          { word: `most ${adj}`, glossTh: 'รูปขั้นสุดของคำยาว' },
        ],
        correctIdx: 1, explanationTh: `เปรียบเทียบสองสิ่งและมี than ตามหลัง ใช้ขั้นกว่า "${comparative} than"`,
      });
    }
  }
  return shuffle(rng, out)
    .slice(0, count)
    .map((m, idx) => ({ ...m, id: idx + 1, titleTh: `ภารกิจ ${idx + 1}/${count} · เดาความหมายจากบริบท` }));
}

function buildVisualLabMissions(subject: VisualLabSubject, labId: string, count: number): Mission[] {
  const rng = makeRng();
  switch (`${subject}:${labId}`) {
    case 'math:balance_scale': return buildBalanceMissions(rng, count);
    case 'math:pizza_fraction': return buildPizzaMissions(rng, count);
    case 'math:geometry_grid': return buildGeometryMissions(rng, count);
    case 'science:circuit_lab': return buildCircuitMissions(rng, count);
    case 'science:density_lab': return buildDensityMissions(rng, count);
    case 'science:astronomy_lab': return buildAstroMissions(rng, count);
    case 'english:sentence_builder': return buildSentenceMissions(rng, count);
    case 'english:tense_timeline': return buildTenseMissions(rng, count);
    case 'english:vocab_context': return buildContextMissions(rng, count);
    default: return [];
  }
}

/** Strip pure answer-key fields before sending missions to the client. */
function publicMission(labId: string, mission: Mission): Mission {
  const pub: Mission = { ...mission };
  delete pub.correctTokens;
  delete pub.correctZone;
  delete pub.correctVerbIndex;
  delete pub.correctIdx;
  delete pub.explanationTh;
  if (labId === 'balance_scale') delete pub.targetX;
  if (labId === 'pizza_fraction') delete pub.targetSlices;
  if (labId === 'astronomy_lab') {
    pub.startAngleDeg = ((Number(mission.targetAngle) + 120) % 360 + 360) % 360;
    delete pub.targetAngle;
    delete pub.tolerance;
  }
  return pub;
}

function publicAnswers(
  answers: Record<string, ActivityAnswerRecord>
): Record<string, { firstCorrect: boolean; attempts: number; cleared: boolean; state?: Record<string, unknown> }> {
  const out: Record<string, { firstCorrect: boolean; attempts: number; cleared: boolean; state?: Record<string, unknown> }> = {};
  for (const [key, rec] of Object.entries(answers)) {
    out[key] = {
      firstCorrect: rec.firstCorrect,
      attempts: rec.attempts,
      cleared: rec.cleared,
      ...(rec.state ? { state: rec.state } : {}),
    };
  }
  return out;
}

interface JudgeResult {
  /** This check/action itself was correct (intended step for balance). */
  isCorrect: boolean;
  cleared: boolean;
  /** Extra public detail for feedback (never the answer key on a miss). */
  detail?: Record<string, unknown>;
  state?: Record<string, unknown>;
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const asInt = (v: unknown): number | null =>
  Number.isInteger(Number(v)) && v !== null && v !== '' ? Number(v) : null;

function judgeMission(
  labId: string,
  mission: Mission,
  answer: unknown,
  prevState: Record<string, unknown> | undefined
): JudgeResult | null {
  const a = asRecord(answer);
  switch (labId) {
    case 'balance_scale': {
      const initial = {
        xCount: Number(mission.initialXCount),
        leftConst: Number(mission.initialLeftConst),
        rightConst: Number(mission.initialRightConst),
      };
      const state = {
        xCount: asInt(prevState?.xCount) ?? initial.xCount,
        leftConst: asInt(prevState?.leftConst) ?? initial.leftConst,
        rightConst: asInt(prevState?.rightConst) ?? initial.rightConst,
      };
      const action = String(a.action || '');
      if (action === 'reset') {
        return { isCorrect: false, cleared: false, detail: { reset: true }, state: { ...initial } };
      }
      const amount = asInt(a.amount);
      if ((action !== 'subtract' && action !== 'divide') || amount === null || amount <= 0) return null;
      // Intended step: remove exactly the left constant, or divide by
      // exactly the x coefficient once the constant is gone.
      const intended =
        action === 'subtract'
          ? state.leftConst > 0 && amount === state.leftConst
          : state.leftConst === 0 && amount === state.xCount && state.xCount > 1;
      let valid = false;
      if (action === 'subtract' && state.leftConst >= amount && state.rightConst >= amount) {
        state.leftConst -= amount;
        state.rightConst -= amount;
        valid = true;
      } else if (
        action === 'divide' &&
        state.leftConst === 0 &&
        state.xCount % amount === 0 &&
        state.rightConst % amount === 0
      ) {
        state.xCount /= amount;
        state.rightConst /= amount;
        valid = true;
      }
      const cleared =
        state.xCount === 1 && state.leftConst === 0 && state.rightConst === Number(mission.targetX);
      return {
        isCorrect: intended && valid,
        cleared,
        detail: { valid, action, amount },
        state: { ...state },
      };
    }
    case 'pizza_fraction': {
      let count: number | null = null;
      if (Array.isArray(a.selectedSlices)) {
        const slices = new Set(
          a.selectedSlices.filter(
            (s): s is number =>
              Number.isInteger(s) && (s as number) >= 0 && (s as number) < Number(mission.totalSlices)
          )
        );
        count = slices.size;
      } else {
        count = asInt(a.selectedCount);
      }
      if (count === null || count < 0 || count > Number(mission.totalSlices)) return null;
      const target = Number(mission.targetSlices);
      const isCorrect = count === target;
      return {
        isCorrect,
        cleared: isCorrect,
        detail: { selectedCount: count, direction: count < target ? 'low' : count > target ? 'high' : 'exact' },
      };
    }
    case 'geometry_grid': {
      if (!Array.isArray(a.cells) || a.cells.length === 0 || a.cells.length > 48) return null;
      const cells = new Set<string>();
      for (const raw of a.cells) {
        if (typeof raw !== 'string' || !/^[0-5],[0-7]$/.test(raw)) return null;
        cells.add(raw);
      }
      let minR = 6, maxR = -1, minC = 8, maxC = -1, perimeter = 0;
      for (const key of cells) {
        const [r, c] = key.split(',').map(Number) as [number, number];
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minC = Math.min(minC, c); maxC = Math.max(maxC, c);
        for (const n of [`${r - 1},${c}`, `${r + 1},${c}`, `${r},${c - 1}`, `${r},${c + 1}`]) {
          if (!cells.has(n)) perimeter += 1;
        }
      }
      const area = cells.size;
      const width = maxC - minC + 1;
      const height = maxR - minR + 1;
      const isSolidRectangle = width * height === area;
      const targetArea = Number(mission.targetArea);
      const targetPerimeter = Number(mission.targetPerimeter);
      const isCorrect =
        isSolidRectangle &&
        (!mission.requireSquare || width === height) &&
        (targetArea === 0 || area === targetArea) &&
        (targetPerimeter === 0 || perimeter === targetPerimeter);
      return {
        isCorrect,
        cleared: isCorrect,
        detail: { area, perimeter, width, height, isSolidRectangle },
      };
    }
    case 'circuit_lab': {
      if (typeof a.mode !== 'string' || typeof a.switchClosed !== 'boolean') return null;
      const isCorrect =
        a.mode === mission.mode &&
        Number(a.voltage) === Number(mission.voltage) &&
        a.switchClosed === true &&
        Boolean(a.bulb1Present) === Boolean(mission.bulb1Present) &&
        Boolean(a.bulb2Present) === Boolean(mission.bulb2Present);
      return { isCorrect, cleared: isCorrect };
    }
    case 'density_lab': {
      const liquidId = String(a.liquidId || '');
      const massG = Number(a.massG);
      const volumeCm3 = Number(a.volumeCm3);
      if (!LIQUID_DENSITY[liquidId] || !Number.isFinite(massG) || !Number.isFinite(volumeCm3) || volumeCm3 <= 0 || massG < 0) {
        return null;
      }
      const density = Math.round((massG / volumeCm3) * 100) / 100;
      const floats = density < LIQUID_DENSITY[liquidId]!;
      const isCorrect =
        liquidId === mission.liquidId &&
        density >= Number(mission.minDensity) &&
        density <= Number(mission.maxDensity) &&
        (mission.floats === null || floats === mission.floats);
      return { isCorrect, cleared: isCorrect, detail: { density, floats } };
    }
    case 'astronomy_lab': {
      const angle = Number(a.angleDeg);
      if (!Number.isFinite(angle)) return null;
      const norm = ((angle % 360) + 360) % 360;
      const target = Number(mission.targetAngle);
      const diff = Math.min(Math.abs(norm - target), 360 - Math.abs(norm - target));
      const isCorrect = diff <= Number(mission.tolerance ?? 10);
      return { isCorrect, cleared: isCorrect, detail: { angleDeg: norm } };
    }
    case 'sentence_builder': {
      if (!Array.isArray(a.tokens) || a.tokens.some((t) => typeof t !== 'string')) return null;
      const correct = mission.correctTokens as string[];
      const tokens = a.tokens as string[];
      const isCorrect = tokens.length === correct.length && correct.every((t, i) => tokens[i] === t);
      return { isCorrect, cleared: isCorrect };
    }
    case 'tense_timeline': {
      const verbIndex = asInt(a.verbIndex);
      if (typeof a.zone !== 'string' || verbIndex === null) return null;
      const zoneCorrect = a.zone === mission.correctZone;
      const isCorrect = zoneCorrect && verbIndex === Number(mission.correctVerbIndex);
      return { isCorrect, cleared: isCorrect, detail: { zoneCorrect } };
    }
    case 'vocab_context': {
      const selectedIdx = asInt(a.selectedIdx);
      if (selectedIdx === null) return null;
      const isCorrect = selectedIdx === Number(mission.correctIdx);
      return { isCorrect, cleared: isCorrect };
    }
    default:
      return null;
  }
}

export interface VisualLabSessionPublic {
  ok: true;
  sessionId: string;
  labId: string;
  missionCount: number;
  passMinCorrect: number;
  expiresAt: string;
  resumed: boolean;
  missions: Mission[];
  answers: ReturnType<typeof publicAnswers>;
}

export function startOrResumeVisualLabSession(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: VisualLabSubject;
    labId: string;
    missionCount: unknown;
    kind?: 'visual_lab' | 'science_supplement_lab';
    forceNew?: boolean;
  }
): VisualLabSessionPublic | ActivityError {
  const kind = params.kind ?? 'visual_lab';
  if (!VISUAL_LAB_IDS[params.subject].includes(params.labId)) {
    return { ok: false, status: 400, error: 'รหัสห้องทดลองไม่ถูกต้อง' };
  }
  // Supplementary science labs are the fixed 3-challenge set; the main
  // visual labs use the student-selected 10/20/30/40/50 mission count.
  const missionCount =
    kind === 'science_supplement_lab' ? 3 : normalizeActivityMissionCount(params.missionCount);
  const contextKey = `${params.subject}:${params.labId}:${missionCount}`;
  const { row, resumed } = resumeOrCreate(db, {
    userId: params.userId,
    kind,
    contextKey,
    forceNew: params.forceNew === true,
    create: () => ({
      items: buildVisualLabMissions(params.subject, params.labId, missionCount),
      state: { subject: params.subject, labId: params.labId, missionCount },
      expiresAt: new Date(Date.now() + LAB_SESSION_TTL_MS).toISOString(),
    }),
  });
  const missions = parseJson<Mission[]>(row.items_json, []);
  const answers = parseJson<Record<string, ActivityAnswerRecord>>(row.answers_json, {});
  return {
    ok: true,
    sessionId: row.id,
    labId: params.labId,
    missionCount: missions.length,
    passMinCorrect: activityPassMinCorrect(missions.length),
    expiresAt: row.expires_at,
    resumed,
    missions: missions.map((m) => publicMission(params.labId, m)),
    answers: publicAnswers(answers),
  };
}

export interface VisualLabCheckPublic {
  ok: true;
  missionId: number;
  isCorrect: boolean;
  firstCorrect: boolean;
  firstAttempt: boolean;
  cleared: boolean;
  attempts: number;
  clearedCount: number;
  correctCount: number;
  totalQuestions: number;
  detail?: Record<string, unknown>;
  state?: Record<string, unknown>;
  explanationTh?: string;
}

export function checkVisualLabMission(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: VisualLabSubject;
    labId: string;
    sessionId: unknown;
    missionId: unknown;
    answer: unknown;
    kind?: 'visual_lab' | 'science_supplement_lab';
  }
): VisualLabCheckPublic | ActivityError {
  ensureActivitySessionsTable(db);
  const kind = params.kind ?? 'visual_lab';
  const missionId = asInt(params.missionId);
  if (missionId === null) return { ok: false, status: 400, error: 'รหัสภารกิจไม่ถูกต้อง' };
  return withImmediateTransaction(db, () => {
    const found = requireSession(db, {
      sessionId: params.sessionId,
      userId: params.userId,
      kind,
    });
    if (!found.ok) return found;
    const row = found.row;
    const state = parseJson<Record<string, unknown>>(row.state_json, {});
    if (state.labId !== params.labId || state.subject !== params.subject) {
      return { ok: false, status: 400, error: 'ชุดกิจกรรมนี้ไม่ตรงกับห้องทดลองที่กำลังทำ' } as ActivityError;
    }
    const missions = parseJson<Mission[]>(row.items_json, []);
    const mission = missions.find((m) => m.id === missionId);
    if (!mission) {
      return { ok: false, status: 400, error: 'ภารกิจนี้ไม่ได้อยู่ในชุดที่เซิร์ฟเวอร์ออกให้' } as ActivityError;
    }
    const answers = parseJson<Record<string, ActivityAnswerRecord>>(row.answers_json, {});
    const key = String(missionId);
    const prev = answers[key];
    const judged = judgeMission(params.labId, mission, params.answer, prev?.state);
    if (!judged) {
      return { ok: false, status: 400, error: 'รูปแบบคำตอบไม่ถูกต้อง' } as ActivityError;
    }
    const isReset = judged.detail?.reset === true;
    const firstAttempt = !prev;
    // A balance reset before any real action does not lock a first answer.
    if (!(isReset && firstAttempt)) {
      answers[key] = {
        firstAnswer: prev ? prev.firstAnswer : params.answer,
        firstCorrect: prev ? prev.firstCorrect : judged.isCorrect,
        attempts: (prev?.attempts ?? 0) + 1,
        cleared: Boolean(prev?.cleared || judged.cleared),
        lastAnswer: params.answer,
        answeredAt: new Date().toISOString(),
        ...(judged.state ? { state: judged.state } : prev?.state ? { state: prev.state } : {}),
      };
      db.prepare('UPDATE activity_sessions SET answers_json = ? WHERE id = ?').run(
        JSON.stringify(answers),
        row.id
      );
    }
    const rec = answers[key];
    const clearedCount = missions.filter((m) => answers[String(m.id)]?.cleared).length;
    const correctCount = missions.filter((m) => answers[String(m.id)]?.firstCorrect).length;
    return {
      ok: true,
      missionId,
      isCorrect: judged.isCorrect,
      firstCorrect: rec ? rec.firstCorrect : judged.isCorrect,
      firstAttempt,
      cleared: Boolean(rec?.cleared),
      attempts: rec?.attempts ?? 0,
      clearedCount,
      correctCount,
      totalQuestions: missions.length,
      ...(judged.detail ? { detail: judged.detail } : {}),
      ...(judged.state ? { state: judged.state } : {}),
      // Explanation (which states the answer) only after the mission is
      // cleared — never on a miss.
      ...(judged.cleared && typeof mission.explanationTh === 'string'
        ? { explanationTh: mission.explanationTh }
        : {}),
    } as VisualLabCheckPublic;
  });
}

export interface VisualLabClaim {
  ok: true;
  claimed: boolean;
  score: ActivityScore;
  missionCount: number;
}

/**
 * Claim completion exactly once. All missions must be cleared (learning
 * retries allowed); pass + coins come from locked first answers only.
 * `award` runs inside the same BEGIN IMMEDIATE transaction on the first
 * claim only and returns coins awarded (0 when not passed / already
 * claimed in the ledger). Concurrent or repeated completes return the
 * stored score with claimed=false and award nothing again.
 */
export function claimVisualLabCompletion(
  db: DatabaseSync,
  params: {
    userId: string;
    subject: VisualLabSubject;
    labId: string;
    sessionId: unknown;
    kind?: 'visual_lab' | 'science_supplement_lab';
  },
  award: (score: ActivityScore) => number
): VisualLabClaim | ActivityError {
  ensureActivitySessionsTable(db);
  const kind = params.kind ?? 'visual_lab';
  return withImmediateTransaction(db, () => {
    const found = requireSession(db, {
      sessionId: params.sessionId,
      userId: params.userId,
      kind,
      allowCompleted: true,
    });
    if (!found.ok) return found;
    const row = found.row;
    const state = parseJson<Record<string, unknown>>(row.state_json, {});
    if (state.labId !== params.labId || state.subject !== params.subject) {
      return { ok: false, status: 400, error: 'ชุดกิจกรรมนี้ไม่ตรงกับห้องทดลองที่กำลังทำ' } as ActivityError;
    }
    const missions = parseJson<Mission[]>(row.items_json, []);
    if (row.status === 'completed') {
      const stored = parseJson<ActivityScore | null>(row.score_json, null);
      if (stored) return { ok: true, claimed: false, score: stored, missionCount: missions.length } as VisualLabClaim;
    }
    const answers = parseJson<Record<string, ActivityAnswerRecord>>(row.answers_json, {});
    const clearedCount = missions.filter((m) => answers[String(m.id)]?.cleared).length;
    if (clearedCount < missions.length) {
      return {
        ok: false,
        status: 400,
        error: `ต้องผ่านครบทั้ง ${missions.length} ภารกิจในชุดที่เซิร์ฟเวอร์ออกให้ก่อนจึงจะบันทึกผ่านห้องได้ (ผ่านแล้ว ${clearedCount}/${missions.length})`,
      } as ActivityError;
    }
    const correctCount = missions.filter((m) => answers[String(m.id)]?.firstCorrect).length;
    const passMinCorrect = activityPassMinCorrect(missions.length);
    const score: ActivityScore = {
      correctCount,
      totalQuestions: missions.length,
      clearedCount,
      passMinCorrect,
      passed: correctCount >= passMinCorrect,
      coinsAwarded: 0,
    };
    if (score.passed) {
      score.coinsAwarded = Math.max(0, Math.round(award(score) || 0));
    }
    const nowIso = new Date().toISOString();
    const updated = db
      .prepare(
        `UPDATE activity_sessions
         SET status = 'completed', score_json = ?, completed_at = ?
         WHERE id = ? AND status = 'active'`
      )
      .run(JSON.stringify(score), nowIso, row.id) as { changes?: number };
    if (!updated.changes) {
      // Another writer claimed first (cross-process): return stored score.
      const fresh = loadSessionRow(db, row.id);
      const stored = parseJson<ActivityScore | null>(fresh?.score_json, null);
      if (stored) return { ok: true, claimed: false, score: stored, missionCount: missions.length } as VisualLabClaim;
    }
    return { ok: true, claimed: true, score, missionCount: missions.length } as VisualLabClaim;
  });
}

/* ======================================================================
 * Formula flashcards: flip evidence per card in the day's session.
 * ====================================================================== */

export interface FormulaSessionPublic {
  ok: true;
  sessionId: string;
  expiresAt: string;
  resumed: boolean;
  flippedCardIds: string[];
}

export function startOrResumeFormulaSession(
  db: DatabaseSync,
  params: { userId: string }
): FormulaSessionPublic {
  const { row, resumed } = resumeOrCreate(db, {
    userId: params.userId,
    kind: 'formula_cards',
    contextKey: 'formula_cards',
    create: () => ({
      items: [],
      state: { flipped: {} },
      expiresAt: new Date(Date.now() + LAB_SESSION_TTL_MS).toISOString(),
    }),
  });
  const state = parseJson<{ flipped?: Record<string, string> }>(row.state_json, {});
  return {
    ok: true,
    sessionId: row.id,
    expiresAt: row.expires_at,
    resumed,
    flippedCardIds: Object.keys(state.flipped ?? {}),
  };
}

export function recordFormulaCardFlip(
  db: DatabaseSync,
  params: { userId: string; sessionId: unknown; cardId: unknown; validCardIds: ReadonlySet<string> }
): { ok: true; flippedCardIds: string[] } | ActivityError {
  ensureActivitySessionsTable(db);
  const cardId = typeof params.cardId === 'string' ? params.cardId.trim() : '';
  if (!cardId || !params.validCardIds.has(cardId)) {
    return { ok: false, status: 400, error: 'รหัสการ์ดสูตรไม่ถูกต้อง' };
  }
  return withImmediateTransaction(db, () => {
    const found = requireSession(db, {
      sessionId: params.sessionId,
      userId: params.userId,
      kind: 'formula_cards',
      contextKey: 'formula_cards',
    });
    if (!found.ok) return found;
    if (found.row.date_key !== bangkokDateKey()) {
      return { ok: false, status: 410, error: 'ชุดการ์ดสูตรของวันก่อนหมดอายุแล้ว กรุณาเริ่มชุดของวันนี้' } as ActivityError;
    }
    const state = parseJson<{ flipped?: Record<string, string> }>(found.row.state_json, {});
    state.flipped = { ...(state.flipped ?? {}), [cardId]: new Date().toISOString() };
    db.prepare('UPDATE activity_sessions SET state_json = ? WHERE id = ?').run(
      JSON.stringify(state),
      found.row.id
    );
    return { ok: true, flippedCardIds: Object.keys(state.flipped) } as const;
  });
}

/** Flipped-card evidence for a save; missing/invalid sessionId = 400. */
export function getFormulaFlippedCardIds(
  db: DatabaseSync,
  params: { userId: string; sessionId: unknown }
): { ok: true; flippedCardIds: Set<string> } | ActivityError {
  ensureActivitySessionsTable(db);
  const found = requireSession(db, {
    sessionId: params.sessionId,
    userId: params.userId,
    kind: 'formula_cards',
    contextKey: 'formula_cards',
  });
  if (!found.ok) return found;
  if (found.row.date_key !== bangkokDateKey()) {
    return { ok: false, status: 410, error: 'ชุดการ์ดสูตรของวันก่อนหมดอายุแล้ว กรุณาเปิดการ์ดในชุดของวันนี้ก่อนบันทึก' };
  }
  const state = parseJson<{ flipped?: Record<string, string> }>(found.row.state_json, {});
  return { ok: true, flippedCardIds: new Set(Object.keys(state.flipped ?? {})) };
}

/* ======================================================================
 * Mental-math sprint: server-issued questions, one at a time, no
 * answer/trick in the public payload before the answer is locked.
 * ====================================================================== */

export interface MentalMathQuestionFull {
  id: string;
  level: number;
  prompt: string;
  answerText: string;
  choices: string[];
  correctIndex: number;
  trickTh: string;
}

export interface MentalMathQuestionPublic {
  id: string;
  level: number;
  prompt: string;
  choices: string[];
}

interface MentalMathState {
  level: number;
  startedAt: string;
  endsAt: string;
  currentIndex: number;
  streak: number;
  maxStreak: number;
}

const publicMentalQuestion = (q: MentalMathQuestionFull): MentalMathQuestionPublic => ({
  id: q.id,
  level: q.level,
  prompt: q.prompt,
  choices: [...q.choices],
});

function mentalCounts(
  questions: MentalMathQuestionFull[],
  answers: Record<string, ActivityAnswerRecord>
): { correctCount: number; attemptedCount: number } {
  let correctCount = 0;
  let attemptedCount = 0;
  for (const q of questions) {
    const rec = answers[q.id];
    if (!rec) continue;
    attemptedCount += 1;
    if (rec.firstCorrect) correctCount += 1;
  }
  return { correctCount, attemptedCount };
}

export interface MentalMathSessionPublic {
  ok: true;
  sessionId: string;
  level: number;
  resumed: boolean;
  expired: boolean;
  endsAt: string;
  timeLeftSec: number;
  currentQuestion: MentalMathQuestionPublic | null;
  correctCount: number;
  attemptedCount: number;
  streak: number;
  maxStreak: number;
}

export function startOrResumeMentalMathSession(
  db: DatabaseSync,
  params: {
    userId: string;
    level: unknown;
    generateQuestion: (level: number, seq: number) => MentalMathQuestionFull;
    forceNew?: boolean;
  }
): MentalMathSessionPublic {
  const level = Math.max(1, Math.min(4, Math.round(Number(params.level) || 1)));
  const contextKey = `mental_math:${level}`;
  const { row, resumed } = resumeOrCreate(db, {
    userId: params.userId,
    kind: 'mental_math',
    contextKey,
    forceNew: params.forceNew === true,
    create: () => {
      const now = Date.now();
      const questions: MentalMathQuestionFull[] = [];
      const seenPrompts = new Set<string>();
      for (let seq = 1; questions.length < MENTAL_MATH_POOL_SIZE && seq <= MENTAL_MATH_POOL_SIZE * 4; seq += 1) {
        const q = params.generateQuestion(level, seq);
        if (seenPrompts.has(q.prompt)) continue;
        seenPrompts.add(q.prompt);
        questions.push({ ...q, id: `mmq_${questions.length + 1}_${crypto.randomBytes(4).toString('hex')}` });
      }
      const state: MentalMathState = {
        level,
        startedAt: new Date(now).toISOString(),
        endsAt: new Date(now + MENTAL_MATH_DURATION_SEC * 1000).toISOString(),
        currentIndex: 0,
        streak: 0,
        maxStreak: 0,
      };
      return {
        items: questions,
        state: state as unknown as Record<string, unknown>,
        // Keep the row resumable past the sprint end so a refresh after
        // time-up can still finish/claim the locked score.
        expiresAt: new Date(now + LAB_SESSION_TTL_MS).toISOString(),
      };
    },
  });
  const questions = parseJson<MentalMathQuestionFull[]>(row.items_json, []);
  const answers = parseJson<Record<string, ActivityAnswerRecord>>(row.answers_json, {});
  const state = parseJson<MentalMathState>(row.state_json, {} as MentalMathState);
  const endsMs = Date.parse(state.endsAt);
  const timeLeftSec = Math.max(0, Math.ceil((endsMs - Date.now()) / 1000));
  const current = questions[state.currentIndex] ?? null;
  const counts = mentalCounts(questions, answers);
  return {
    ok: true,
    sessionId: row.id,
    level,
    resumed,
    expired: timeLeftSec <= 0,
    endsAt: state.endsAt,
    timeLeftSec,
    currentQuestion: timeLeftSec > 0 && current ? publicMentalQuestion(current) : null,
    ...counts,
    streak: state.streak ?? 0,
    maxStreak: state.maxStreak ?? 0,
  };
}

export interface MentalMathCheckPublic {
  ok: true;
  questionId: string;
  isCorrect: boolean;
  answerText: string;
  trickTh: string;
  prompt: string;
  nextQuestion: MentalMathQuestionPublic | null;
  correctCount: number;
  attemptedCount: number;
  streak: number;
  maxStreak: number;
  timeLeftSec: number;
  duplicate?: boolean;
}

export function checkMentalMathAnswer(
  db: DatabaseSync,
  params: { userId: string; sessionId: unknown; questionId: unknown; selectedIndex: unknown }
): MentalMathCheckPublic | ActivityError {
  ensureActivitySessionsTable(db);
  const questionId = typeof params.questionId === 'string' ? params.questionId.trim() : '';
  const selectedIndex = asInt(params.selectedIndex);
  if (!questionId || selectedIndex === null || selectedIndex < 0 || selectedIndex > 3) {
    return { ok: false, status: 400, error: 'คำตอบไม่ถูกต้อง' };
  }
  return withImmediateTransaction(db, () => {
    const found = requireSession(db, {
      sessionId: params.sessionId,
      userId: params.userId,
      kind: 'mental_math',
    });
    if (!found.ok) return found;
    const row = found.row;
    const questions = parseJson<MentalMathQuestionFull[]>(row.items_json, []);
    const answers = parseJson<Record<string, ActivityAnswerRecord>>(row.answers_json, {});
    const state = parseJson<MentalMathState>(row.state_json, {} as MentalMathState);
    const endsMs = Date.parse(state.endsAt);
    const timeLeftSec = Math.max(0, Math.ceil((endsMs - Date.now()) / 1000));
    const idx = questions.findIndex((q) => q.id === questionId);
    if (idx < 0) {
      return { ok: false, status: 400, error: 'ข้อนี้ไม่ได้อยู่ในชุดที่เซิร์ฟเวอร์ออกให้' } as ActivityError;
    }
    const question = questions[idx]!;
    const prev = answers[questionId];
    if (prev) {
      // Duplicate/concurrent submit of the same question: first answer
      // stands, counts do not move.
      const counts = mentalCounts(questions, answers);
      const next = questions[state.currentIndex] ?? null;
      return {
        ok: true,
        questionId,
        isCorrect: prev.firstCorrect,
        answerText: question.answerText,
        trickTh: question.trickTh,
        prompt: question.prompt,
        nextQuestion: timeLeftSec > 0 && next ? publicMentalQuestion(next) : null,
        ...counts,
        streak: state.streak ?? 0,
        maxStreak: state.maxStreak ?? 0,
        timeLeftSec,
        duplicate: true,
      } as MentalMathCheckPublic;
    }
    if (idx !== state.currentIndex) {
      return { ok: false, status: 409, error: 'ข้อนี้ไม่ใช่ข้อปัจจุบันของรอบคิดเลขเร็ว' } as ActivityError;
    }
    if (Date.now() > endsMs + MENTAL_MATH_GRACE_MS) {
      return { ok: false, status: 409, error: 'หมดเวลารอบคิดเลขเร็วแล้ว', code: 'SPRINT_EXPIRED' } as ActivityError;
    }
    const isCorrect = selectedIndex === question.correctIndex;
    answers[questionId] = {
      firstAnswer: selectedIndex,
      firstCorrect: isCorrect,
      attempts: 1,
      cleared: isCorrect,
      lastAnswer: selectedIndex,
      answeredAt: new Date().toISOString(),
    };
    state.streak = isCorrect ? (state.streak ?? 0) + 1 : 0;
    state.maxStreak = Math.max(state.maxStreak ?? 0, state.streak);
    state.currentIndex = idx + 1;
    db.prepare('UPDATE activity_sessions SET answers_json = ?, state_json = ? WHERE id = ?').run(
      JSON.stringify(answers),
      JSON.stringify(state),
      row.id
    );
    const counts = mentalCounts(questions, answers);
    const next = questions[state.currentIndex] ?? null;
    return {
      ok: true,
      questionId,
      isCorrect,
      answerText: question.answerText,
      trickTh: question.trickTh,
      prompt: question.prompt,
      nextQuestion: timeLeftSec > 0 && next ? publicMentalQuestion(next) : null,
      ...counts,
      streak: state.streak,
      maxStreak: state.maxStreak,
      timeLeftSec,
    } as MentalMathCheckPublic;
  });
}

export interface MentalMathScore {
  correctCount: number;
  attemptedCount: number;
  maxStreak: number;
  level: number;
  coinsAwarded: number;
}

export function claimMentalMathFinish(
  db: DatabaseSync,
  params: { userId: string; sessionId: unknown },
  award: (score: MentalMathScore) => number
): { ok: true; claimed: boolean; score: MentalMathScore } | ActivityError {
  ensureActivitySessionsTable(db);
  return withImmediateTransaction(db, () => {
    const found = requireSession(db, {
      sessionId: params.sessionId,
      userId: params.userId,
      kind: 'mental_math',
      allowCompleted: true,
    });
    if (!found.ok) return found;
    const row = found.row;
    if (row.status === 'completed') {
      const stored = parseJson<MentalMathScore | null>(row.score_json, null);
      if (stored) return { ok: true, claimed: false, score: stored } as const;
    }
    const questions = parseJson<MentalMathQuestionFull[]>(row.items_json, []);
    const answers = parseJson<Record<string, ActivityAnswerRecord>>(row.answers_json, {});
    const state = parseJson<MentalMathState>(row.state_json, {} as MentalMathState);
    const counts = mentalCounts(questions, answers);
    const score: MentalMathScore = {
      ...counts,
      maxStreak: state.maxStreak ?? 0,
      level: state.level ?? 1,
      coinsAwarded: 0,
    };
    score.coinsAwarded = Math.max(0, Math.round(award(score) || 0));
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE activity_sessions SET status = 'completed', score_json = ?, completed_at = ?
       WHERE id = ? AND status = 'active'`
    ).run(JSON.stringify(score), nowIso, row.id);
    return { ok: true, claimed: true, score } as const;
  });
}
