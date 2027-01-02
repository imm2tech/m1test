/**
 * Activity-session security tests (Visual Labs / science supplement /
 * formula cards / mental-math sprint). Run: bun test scripts/activitySessionSecurityTests.ts
 */
import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  checkMentalMathAnswer,
  checkVisualLabMission,
  claimMentalMathFinish,
  claimVisualLabCompletion,
  ensureActivitySessionsTable,
  getFormulaFlippedCardIds,
  recordFormulaCardFlip,
  startOrResumeFormulaSession,
  startOrResumeMentalMathSession,
  startOrResumeVisualLabSession,
} from '../server/activitySessionService.ts';

/** Minimal DatabaseSync-shaped adapter over bun:sqlite. */
function makeDb() {
  const raw = new Database(':memory:');
  let inTx = false;
  const db = {
    get isTransaction() {
      return inTx;
    },
    exec(sql: string) {
      const upper = sql.trim().toUpperCase();
      if (upper.startsWith('BEGIN')) inTx = true;
      if (upper.startsWith('COMMIT') || upper.startsWith('ROLLBACK')) inTx = false;
      raw.exec(sql);
    },
    prepare(sql: string) {
      const stmt = raw.prepare(sql);
      return {
        get: (...args: unknown[]) => stmt.get(...(args as never[])) ?? undefined,
        run: (...args: unknown[]) => stmt.run(...(args as never[])),
        all: (...args: unknown[]) => stmt.all(...(args as never[])),
      };
    },
  };
  ensureActivitySessionsTable(db as never);
  return { db: db as never, raw };
}

/** Test-only peek at server items to play like a knowledgeable student. */
function serverItems(raw: Database, sessionId: string): Array<Record<string, unknown>> {
  const row = raw
    .prepare('SELECT items_json FROM activity_sessions WHERE id = ?')
    .get(sessionId) as { items_json: string };
  return JSON.parse(row.items_json);
}

describe('visual lab sessions', () => {
  test('no sessionId = 400 for check and complete; fake totals cannot complete', () => {
    const { db } = makeDb();
    const check = checkVisualLabMission(db, {
      userId: 'u1', subject: 'math', labId: 'pizza_fraction',
      sessionId: undefined, missionId: 1, answer: { selectedCount: 4 },
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.status).toBe(400);

    const start = startOrResumeVisualLabSession(db, {
      userId: 'u1', subject: 'math', labId: 'pizza_fraction', missionCount: 10,
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    // Claiming with nothing cleared (as if client sent challengesCleared=50) fails.
    const claim = claimVisualLabCompletion(
      db,
      { userId: 'u1', subject: 'math', labId: 'pizza_fraction', sessionId: start.sessionId },
      () => 999
    );
    expect(claim.ok).toBe(false);
    if (!claim.ok) expect(claim.status).toBe(400);
    const noSession = claimVisualLabCompletion(
      db,
      { userId: 'u1', subject: 'math', labId: 'pizza_fraction', sessionId: '' },
      () => 999
    );
    expect(noSession.ok).toBe(false);
    if (!noSession.ok) expect(noSession.status).toBe(400);
  });

  test('first answer locks score; retry clears for learning; refresh resumes same session', () => {
    const { db, raw } = makeDb();
    const start = startOrResumeVisualLabSession(db, {
      userId: 'u1', subject: 'math', labId: 'pizza_fraction', missionCount: 10,
    });
    if (!start.ok) throw new Error('start failed');
    expect(start.missions).toHaveLength(10);
    // Answer key stripped from public payload.
    for (const m of start.missions) expect('targetSlices' in m).toBe(false);

    const items = serverItems(raw, start.sessionId);
    const first = items[0]!;
    const wrong = checkVisualLabMission(db, {
      userId: 'u1', subject: 'math', labId: 'pizza_fraction',
      sessionId: start.sessionId, missionId: 1, answer: { selectedCount: 0 },
    });
    if (!wrong.ok) throw new Error('check failed');
    expect(wrong.isCorrect).toBe(false);
    expect(wrong.firstCorrect).toBe(false);
    expect(wrong.cleared).toBe(false);

    const retry = checkVisualLabMission(db, {
      userId: 'u1', subject: 'math', labId: 'pizza_fraction',
      sessionId: start.sessionId, missionId: 1,
      answer: { selectedCount: first.targetSlices },
    });
    if (!retry.ok) throw new Error('retry failed');
    expect(retry.cleared).toBe(true);
    expect(retry.firstCorrect).toBe(false); // locked
    expect(retry.correctCount).toBe(0);

    // Refresh: same session, same missions, locked answer restored.
    const resumed = startOrResumeVisualLabSession(db, {
      userId: 'u1', subject: 'math', labId: 'pizza_fraction', missionCount: 10,
    });
    if (!resumed.ok) throw new Error('resume failed');
    expect(resumed.sessionId).toBe(start.sessionId);
    expect(resumed.resumed).toBe(true);
    expect(resumed.missions.map((m) => m.id)).toEqual(start.missions.map((m) => m.id));
    expect(resumed.answers['1']?.cleared).toBe(true);
    expect(resumed.answers['1']?.firstCorrect).toBe(false);

    // Another user cannot use the session.
    const foreign = checkVisualLabMission(db, {
      userId: 'u2', subject: 'math', labId: 'pizza_fraction',
      sessionId: start.sessionId, missionId: 2, answer: { selectedCount: 1 },
    });
    expect(foreign.ok).toBe(false);
  });

  test('pass + coins from first answers; concurrent/repeat claim awards once', () => {
    const { db, raw } = makeDb();
    const start = startOrResumeVisualLabSession(db, {
      userId: 'u1', subject: 'english', labId: 'sentence_builder', missionCount: 10,
    });
    if (!start.ok) throw new Error('start failed');
    for (const m of start.missions) {
      expect('correctTokens' in m).toBe(false);
      expect('explanationTh' in m).toBe(false);
    }
    const items = serverItems(raw, start.sessionId);
    for (const item of items) {
      const res = checkVisualLabMission(db, {
        userId: 'u1', subject: 'english', labId: 'sentence_builder',
        sessionId: start.sessionId, missionId: item.id as number,
        answer: { tokens: item.correctTokens },
      });
      if (!res.ok) throw new Error('check failed');
      expect(res.firstCorrect).toBe(true);
      expect(res.explanationTh).toBeTruthy();
    }
    let awards = 0;
    const award = () => {
      awards += 1;
      return 40;
    };
    const claim1 = claimVisualLabCompletion(
      db,
      { userId: 'u1', subject: 'english', labId: 'sentence_builder', sessionId: start.sessionId },
      award
    );
    const claim2 = claimVisualLabCompletion(
      db,
      { userId: 'u1', subject: 'english', labId: 'sentence_builder', sessionId: start.sessionId },
      award
    );
    if (!claim1.ok || !claim2.ok) throw new Error('claim failed');
    expect(claim1.claimed).toBe(true);
    expect(claim1.score.passed).toBe(true);
    expect(claim1.score.correctCount).toBe(10);
    expect(claim1.score.coinsAwarded).toBe(40);
    expect(claim2.claimed).toBe(false);
    expect(awards).toBe(1);
  });

  test('all cleared but first-answer score below pass mark = not passed, 0 coins', () => {
    const { db, raw } = makeDb();
    const start = startOrResumeVisualLabSession(db, {
      userId: 'u1', subject: 'science', labId: 'circuit_lab', missionCount: 3,
      kind: 'science_supplement_lab',
    });
    if (!start.ok) throw new Error('start failed');
    expect(start.missions).toHaveLength(3);
    expect(start.passMinCorrect).toBe(2);
    const items = serverItems(raw, start.sessionId);
    // Mission 1-2: wrong first, then correct. Mission 3: correct first.
    items.forEach((item, idx) => {
      const correctAnswer = {
        mode: item.mode, voltage: item.voltage, switchClosed: true,
        bulb1Present: item.bulb1Present, bulb2Present: item.bulb2Present,
      };
      if (idx < 2) {
        checkVisualLabMission(db, {
          userId: 'u1', subject: 'science', labId: 'circuit_lab',
          sessionId: start.sessionId, missionId: item.id as number,
          answer: { ...correctAnswer, switchClosed: false },
          kind: 'science_supplement_lab',
        });
      }
      const res = checkVisualLabMission(db, {
        userId: 'u1', subject: 'science', labId: 'circuit_lab',
        sessionId: start.sessionId, missionId: item.id as number,
        answer: correctAnswer, kind: 'science_supplement_lab',
      });
      if (!res.ok) throw new Error('check failed');
      expect(res.cleared).toBe(true);
    });
    let awards = 0;
    const claim = claimVisualLabCompletion(
      db,
      {
        userId: 'u1', subject: 'science', labId: 'circuit_lab',
        sessionId: start.sessionId, kind: 'science_supplement_lab',
      },
      () => {
        awards += 1;
        return 35;
      }
    );
    if (!claim.ok) throw new Error('claim failed');
    expect(claim.score.correctCount).toBe(1);
    expect(claim.score.passed).toBe(false);
    expect(claim.score.coinsAwarded).toBe(0);
    expect(awards).toBe(0);
  });

  test('balance lab: first action locks, server state solves the equation', () => {
    const { db, raw } = makeDb();
    const start = startOrResumeVisualLabSession(db, {
      userId: 'u1', subject: 'math', labId: 'balance_scale', missionCount: 10,
    });
    if (!start.ok) throw new Error('start failed');
    for (const m of start.missions) expect('targetX' in m).toBe(false);
    const item = serverItems(raw, start.sessionId)[0]!;
    // Wrong first action: divide before removing the constant (invalid).
    const wrong = checkVisualLabMission(db, {
      userId: 'u1', subject: 'math', labId: 'balance_scale',
      sessionId: start.sessionId, missionId: 1, answer: { action: 'divide', amount: 2 },
    });
    if (!wrong.ok) throw new Error('check failed');
    expect(wrong.firstCorrect).toBe(false);
    // Solve properly.
    const sub = checkVisualLabMission(db, {
      userId: 'u1', subject: 'math', labId: 'balance_scale',
      sessionId: start.sessionId, missionId: 1,
      answer: { action: 'subtract', amount: item.initialLeftConst },
    });
    if (!sub.ok) throw new Error('subtract failed');
    let last = sub;
    if (Number(item.initialXCount) > 1) {
      const div = checkVisualLabMission(db, {
        userId: 'u1', subject: 'math', labId: 'balance_scale',
        sessionId: start.sessionId, missionId: 1,
        answer: { action: 'divide', amount: item.initialXCount },
      });
      if (!div.ok) throw new Error('divide failed');
      last = div;
    }
    expect(last.cleared).toBe(true);
    expect(last.firstCorrect).toBe(false);
    expect(last.state?.rightConst).toBe(item.targetX);
  });

  test('every lab kind judges a correct first answer as cleared', () => {
    const { db, raw } = makeDb();
    const cases: Array<{
      subject: 'math' | 'science' | 'english';
      labId: string;
      answer: (item: Record<string, unknown>) => unknown;
    }> = [
      {
        subject: 'math', labId: 'geometry_grid',
        answer: (item) => {
          for (let w = 1; w <= 8; w += 1) {
            for (let h = 1; h <= 6; h += 1) {
              const area = w * h;
              const perimeter = 2 * (w + h);
              if (item.requireSquare && w !== h) continue;
              if (item.targetArea && area !== item.targetArea) continue;
              if (item.targetPerimeter && perimeter !== item.targetPerimeter) continue;
              const cells: string[] = [];
              for (let r = 0; r < h; r += 1)
                for (let c = 0; c < w; c += 1) cells.push(`${r},${c}`);
              return { cells };
            }
          }
          throw new Error('no rectangle');
        },
      },
      {
        subject: 'science', labId: 'density_lab',
        answer: (item) => {
          const mid = (Number(item.minDensity) + Number(item.maxDensity)) / 2;
          return { liquidId: item.liquidId, massG: Math.round(mid * 100), volumeCm3: 100 };
        },
      },
      {
        subject: 'science', labId: 'astronomy_lab',
        answer: (item) => ({ angleDeg: item.targetAngle }),
      },
      {
        subject: 'english', labId: 'tense_timeline',
        answer: (item) => ({ zone: item.correctZone, verbIndex: item.correctVerbIndex }),
      },
      {
        subject: 'english', labId: 'vocab_context',
        answer: (item) => ({ selectedIdx: item.correctIdx }),
      },
    ];
    for (const c of cases) {
      const start = startOrResumeVisualLabSession(db, {
        userId: 'u1', subject: c.subject, labId: c.labId, missionCount: 10,
      });
      if (!start.ok) throw new Error(`start ${c.labId} failed`);
      if (c.labId === 'astronomy_lab') {
        for (const m of start.missions) expect('targetAngle' in m).toBe(false);
      }
      const item = serverItems(raw, start.sessionId)[0]!;
      const res = checkVisualLabMission(db, {
        userId: 'u1', subject: c.subject, labId: c.labId,
        sessionId: start.sessionId, missionId: 1, answer: c.answer(item),
      });
      if (!res.ok) throw new Error(`check ${c.labId} failed`);
      expect(res.cleared).toBe(true);
      expect(res.firstCorrect).toBe(true);
    }
  });
});

describe('formula flashcards', () => {
  test('flip evidence required; no sessionId = 400', () => {
    const { db } = makeDb();
    const valid = new Set(['fc_a', 'fc_b']);
    const noSession = getFormulaFlippedCardIds(db, { userId: 'u1', sessionId: undefined });
    expect(noSession.ok).toBe(false);
    if (!noSession.ok) expect(noSession.status).toBe(400);

    const session = startOrResumeFormulaSession(db, { userId: 'u1' });
    expect(session.flippedCardIds).toEqual([]);
    const before = getFormulaFlippedCardIds(db, { userId: 'u1', sessionId: session.sessionId });
    if (!before.ok) throw new Error('evidence failed');
    // A card never flipped has no evidence -> route rejects mastering it.
    expect(before.flippedCardIds.has('fc_a')).toBe(false);

    const flip = recordFormulaCardFlip(db, {
      userId: 'u1', sessionId: session.sessionId, cardId: 'fc_a', validCardIds: valid,
    });
    if (!flip.ok) throw new Error('flip failed');
    expect(flip.flippedCardIds).toEqual(['fc_a']);

    // Refresh resumes the same session with flip evidence intact.
    const resumed = startOrResumeFormulaSession(db, { userId: 'u1' });
    expect(resumed.sessionId).toBe(session.sessionId);
    expect(resumed.flippedCardIds).toEqual(['fc_a']);
  });
});

describe('mental-math sprint', () => {
  const generate = (level: number, seq: number) => ({
    id: `q${seq}`,
    level,
    prompt: `${seq} + ${seq} = ?`,
    answerText: String(seq * 2),
    choices: [String(seq * 2), String(seq * 2 + 1), String(seq * 2 + 2), String(seq * 2 + 3)],
    correctIndex: 0,
    trickTh: `double ${seq}`,
  });

  test('no answer/trick before answering; first answer locks; duplicate does not recount', () => {
    const { db } = makeDb();
    const start = startOrResumeMentalMathSession(db, {
      userId: 'u1', level: 1, generateQuestion: generate,
    });
    expect(start.currentQuestion).toBeTruthy();
    const pub = start.currentQuestion as unknown as Record<string, unknown>;
    expect('correctIndex' in pub).toBe(false);
    expect('answerText' in pub).toBe(false);
    expect('trickTh' in pub).toBe(false);
    expect(start.timeLeftSec).toBeGreaterThan(0);

    const q1 = start.currentQuestion!;
    const wrong = checkMentalMathAnswer(db, {
      userId: 'u1', sessionId: start.sessionId, questionId: q1.id, selectedIndex: 1,
    });
    if (!wrong.ok) throw new Error('check failed');
    expect(wrong.isCorrect).toBe(false);
    expect(wrong.answerText).toBeTruthy(); // revealed only after answering
    expect(wrong.attemptedCount).toBe(1);
    expect(wrong.correctCount).toBe(0);

    // Duplicate submit of the same question with the correct index: locked.
    const dup = checkMentalMathAnswer(db, {
      userId: 'u1', sessionId: start.sessionId, questionId: q1.id, selectedIndex: 0,
    });
    if (!dup.ok) throw new Error('dup failed');
    expect(dup.duplicate).toBe(true);
    expect(dup.isCorrect).toBe(false);
    expect(dup.attemptedCount).toBe(1);
    expect(dup.correctCount).toBe(0);

    // Refresh resumes same session at the next question with counts intact.
    const resumed = startOrResumeMentalMathSession(db, {
      userId: 'u1', level: 1, generateQuestion: generate,
    });
    expect(resumed.sessionId).toBe(start.sessionId);
    expect(resumed.attemptedCount).toBe(1);
    expect(resumed.currentQuestion?.id).toBe(wrong.nextQuestion?.id);

    // Answer 5 correctly, then finish twice: coins awarded once.
    let next = resumed.currentQuestion;
    for (let i = 0; i < 5 && next; i += 1) {
      const res = checkMentalMathAnswer(db, {
        userId: 'u1', sessionId: start.sessionId, questionId: next.id, selectedIndex: 0,
      });
      if (!res.ok) throw new Error('check failed');
      next = res.nextQuestion;
    }
    let awards = 0;
    const award = () => {
      awards += 1;
      return 20;
    };
    const finish1 = claimMentalMathFinish(db, { userId: 'u1', sessionId: start.sessionId }, award);
    const finish2 = claimMentalMathFinish(db, { userId: 'u1', sessionId: start.sessionId }, award);
    if (!finish1.ok || !finish2.ok) throw new Error('finish failed');
    expect(finish1.claimed).toBe(true);
    expect(finish1.score.correctCount).toBe(5);
    expect(finish1.score.attemptedCount).toBe(6);
    expect(finish1.score.maxStreak).toBe(5);
    expect(finish2.claimed).toBe(false);
    expect(awards).toBe(1);

    const noSession = claimMentalMathFinish(db, { userId: 'u1', sessionId: '' }, award);
    expect(noSession.ok).toBe(false);
    if (!noSession.ok) expect(noSession.status).toBe(400);
  });
});
