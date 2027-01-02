import assert from 'node:assert';
import { mergeFunLabProgressData } from '../server/tursoFunLabStore.ts';
import {
  RECOMMENDED_GRADE_GAME_POLICIES,
  countEnabledGameModes,
  countEffectiveGameModes,
  getRecommendedModesForGrade,
  normalizeGradeGamePolicies,
} from '../src/lib/gameModeToggles.ts';

/**
 * Guards for Fun Lab progress merging + Game Arena recommended modes.
 * Run: tsx scripts/funLabArenaGuardTests.ts
 * Uses only in-memory fixtures; never touches Turso or real student data.
 */

type Rec = Record<string, any>;

function fullSubject(today: string): Rec {
  const labs: Rec = {};
  for (const id of ['lab_a', 'lab_b', 'lab_c']) {
    labs[id] = {
      passed: true,
      challengesCleared: 3,
      passedAt: '2026-12-20T03:00:00.000Z',
      lastDailyPassedDate: today,
    };
  }
  const stages: Rec = {};
  for (let i = 1; i <= 10; i += 1) {
    stages[`stage_${i}`] = {
      passed: true,
      bestScore: i <= 5 ? 5 : 9,
      totalQuestions: i <= 5 ? 5 : 10,
      attempts: 2,
      hintsUsedTotal: 1,
      passedAt: '2026-12-20T03:00:00.000Z',
      lastDailyPassedDate: today,
    };
  }
  return {
    uid: 'fixture-student',
    labs,
    stages,
    completed: true,
    completedAt: '2026-12-20T03:00:00.000Z',
    completionBonusClaimed: true,
    adminBypassed: false,
    updatedAt: '2027-01-02T03:00:00.000Z',
  };
}

function countPassedUnits(rec: Rec): number {
  const labs = Object.values(rec.labs as Rec).filter((l: any) => l.passed).length;
  const required = ['stage_1', 'stage_2', 'stage_3', 'stage_4', 'stage_5'].filter(
    (id) => rec.stages[id]?.passed
  ).length;
  return labs + required;
}

// 24/24 across the three subjects stays 24/24 after merging with empty data.
{
  const subjects = ['math', 'english', 'science'].map(() => fullSubject('2027-01-02'));
  let total = 0;
  for (const rec of subjects) {
    const merged = mergeFunLabProgressData('fixture-student', rec, {}) as Rec;
    total += countPassedUnits(merged);
    assert.equal(merged.completed, true, 'completed must survive empty merge');
    assert.equal(merged.stages.stage_6.bestScore, 9, 'best score must survive empty merge');
    assert.equal(merged.stages.stage_6.totalQuestions, 10);
    assert.equal(
      merged.stages.stage_1.lastDailyPassedDate,
      '2027-01-02',
      'daily-pass marker must survive merge (not reset to the original pass date)'
    );
    assert.equal(merged.labs.lab_a.lastDailyPassedDate, '2027-01-02');
  }
  assert.equal(total, 24, `expected 24/24 permanent unlocks, got ${total}`);
  console.log('funLab merge: 24/24 + best score + daily marker survive empty merge PASS');
}

// Lower scores / unpassed newer data never erase a pass or the best score,
// in either argument order; the newer daily-pass date wins.
{
  const old = fullSubject('2027-01-01');
  const weak: Rec = {
    uid: 'fixture-student',
    labs: { lab_a: { passed: false, challengesCleared: 0, passedAt: '', lastDailyPassedDate: '' } },
    stages: {
      stage_1: {
        passed: false, bestScore: 2, totalQuestions: 5, attempts: 5,
        hintsUsedTotal: 4, passedAt: '', lastDailyPassedDate: '2027-01-02',
      },
      stage_6: {
        passed: false, bestScore: 4, totalQuestions: 10, attempts: 3,
        hintsUsedTotal: 2, passedAt: '', lastDailyPassedDate: '',
      },
    },
    completed: false,
    updatedAt: '2027-01-02T04:00:00.000Z',
  };
  for (const merged of [
    mergeFunLabProgressData('fixture-student', old, weak) as Rec,
    mergeFunLabProgressData('fixture-student', weak, old) as Rec,
  ]) {
    assert.equal(countPassedUnits(merged), 8, 'passes are union, never lost');
    assert.equal(merged.stages.stage_1.bestScore, 5, 'lower score must not replace best');
    assert.equal(merged.stages.stage_6.bestScore, 9);
    assert.equal(merged.stages.stage_1.attempts, 5, 'attempts keep the max');
    assert.equal(merged.stages.stage_1.lastDailyPassedDate, '2027-01-02', 'latest daily date wins');
    assert.equal(merged.completed, true);
    assert.equal(merged.completionBonusClaimed, true);
  }
  console.log('funLab merge: union/max in both orders PASS');
}

// Empty or partial labs must not inflate `completed` (every() on [] is true).
{
  const stagesOnly = fullSubject('2027-01-02');
  stagesOnly.labs = {};
  const mergedEmpty = mergeFunLabProgressData('fixture-student', stagesOnly, {}) as Rec;
  assert.equal(mergedEmpty.completed, false, 'no labs passed must not complete the subject');

  const oneLab = fullSubject('2027-01-02');
  oneLab.labs = { lab_a: oneLab.labs.lab_a };
  const mergedOne = mergeFunLabProgressData('fixture-student', oneLab, {}) as Rec;
  assert.equal(mergedOne.completed, false, '1/3 labs must not complete the subject');
  console.log('funLab merge: completed is not inflated by empty/partial labs PASS');
}

// Recommended grade sets: P.4 8/16, P.5 13/16, P.6 6/16, and the client
// starting policies match them exactly.
{
  assert.equal(countEnabledGameModes(getRecommendedModesForGrade('P4')), 8);
  assert.equal(countEnabledGameModes(getRecommendedModesForGrade('P5')), 13);
  assert.equal(countEnabledGameModes(getRecommendedModesForGrade('P6')), 6);
  for (const grade of ['P4', 'P5', 'P6'] as const) {
    assert.deepEqual(
      RECOMMENDED_GRADE_GAME_POLICIES[grade].modes,
      getRecommendedModesForGrade(grade),
      `${grade} starting policy must equal the recommended set`
    );
  }
  // Closed modes in each recommended set stay closed.
  assert.equal(RECOMMENDED_GRADE_GAME_POLICIES.P4.modes.multiplayer, false);
  assert.equal(RECOMMENDED_GRADE_GAME_POLICIES.P4.modes.blitz, false);
  assert.equal(RECOMMENDED_GRADE_GAME_POLICIES.P5.modes.multiplayer, false);
  assert.equal(RECOMMENDED_GRADE_GAME_POLICIES.P6.modes.castle, false);
  assert.equal(RECOMMENDED_GRADE_GAME_POLICIES.P6.modes.cloud, false);
  // A server payload missing a grade falls back to recommended, not all 16.
  const partial = normalizeGradeGamePolicies(
    { P6: { enabled: true, modes: getRecommendedModesForGrade('P6'), lockReasonTh: '' } },
    RECOMMENDED_GRADE_GAME_POLICIES
  );
  assert.equal(countEnabledGameModes(partial.P4.modes), 8);
  assert.equal(countEnabledGameModes(partial.P5.modes), 13);
  // System ceiling still intersects: closing a mode globally removes it.
  const ceiling = { ...getRecommendedModesForGrade('P4'), bosses: false };
  assert.equal(
    countEffectiveGameModes(ceiling, RECOMMENDED_GRADE_GAME_POLICIES.P4.modes),
    7
  );
  console.log('game arena recommended modes: P4 8/16, P5 13/16, P6 6/16 PASS');
}

console.log('funLabArenaGuardTests: PASS');
