/**
 * Arena / duel / secure-exam / problem-report security guards.
 * Covers the AI Studio round on top of a1c3303: direct client rewards
 * closed for students, game-mode policy enforced at session start,
 * economy + game-session + draw-session + secure-exam writes inside
 * BEGIN IMMEDIATE, multiplayer rejoin + questionCount sanitizing,
 * problem-report screenshot magic bytes, and homework headline totals
 * excluding default-hidden test accounts.
 * รัน: npx tsx scripts/arenaDuelExamReportTests.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RECOMMENDED_P4_GAME_MODES,
  RECOMMENDED_P5_GAME_MODES,
  RECOMMENDED_P6_GAME_MODES,
  countEnabledGameModes,
} from '../src/lib/gameModeToggles.ts';
import {
  mapLoggedGameModeToToggleKey,
  resolveEffectiveGameAccess,
} from '../src/lib/userControlTypes.ts';
import { verifyBase64FileSignature } from '../server/problemReportImage.ts';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// --- Recommended presets stay P4 8/16, P5 13/16, P6 6/16 ---
check('recommended presets count 8/13/6', () => {
  assert.equal(countEnabledGameModes(RECOMMENDED_P4_GAME_MODES), 8);
  assert.equal(countEnabledGameModes(RECOMMENDED_P5_GAME_MODES), 13);
  assert.equal(countEnabledGameModes(RECOMMENDED_P6_GAME_MODES), 6);
});

// --- Game mode mapping + effective access (disabled mode / unknown) ---
check('known modes map, unknown mode is null', () => {
  assert.equal(mapLoggedGameModeToToggleKey('boss_battle'), 'bosses');
  assert.equal(mapLoggedGameModeToToggleKey('castle_defense'), 'castle');
  assert.equal(mapLoggedGameModeToToggleKey('not_a_mode'), null);
  assert.equal(mapLoggedGameModeToToggleKey(''), null);
});

check('grade policy disables castle for P6 preset, blitz for P4 preset', () => {
  const policies = {
    P4: { enabled: true, modes: RECOMMENDED_P4_GAME_MODES, lockReasonTh: '' },
    P5: { enabled: true, modes: RECOMMENDED_P5_GAME_MODES, lockReasonTh: '' },
    P6: { enabled: true, modes: RECOMMENDED_P6_GAME_MODES, lockReasonTh: '' },
  };
  const p6 = resolveEffectiveGameAccess({
    role: 'STUDENT',
    globalModes: RECOMMENDED_P4_GAME_MODES,
    userControl: null,
    globalControl: null,
    gradeLevel: 'P6',
    gradeGamePolicies: policies,
  });
  assert.equal(p6.enabledModes.castle, false);
  assert.equal(p6.enabledModes.bosses, true);
  const p4 = resolveEffectiveGameAccess({
    role: 'STUDENT',
    globalModes: RECOMMENDED_P6_GAME_MODES,
    userControl: null,
    globalControl: null,
    gradeLevel: 'P4',
    gradeGamePolicies: policies,
  });
  assert.equal(p4.enabledModes.blitz, false);
  assert.equal(p4.enabledModes.match, true);
});

// --- Screenshot magic bytes ---
const b64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
check('magic bytes accept real jpeg/png/webp only', () => {
  assert.equal(verifyBase64FileSignature(b64([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'jpeg'), true);
  assert.equal(
    verifyBase64FileSignature(b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'png'),
    true
  );
  assert.equal(
    verifyBase64FileSignature(
      Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary').toString('base64'),
      'webp'
    ),
    true
  );
  // Fake / mismatched / garbage payloads are rejected.
  assert.equal(verifyBase64FileSignature(b64([0x3c, 0x73, 0x76, 0x67]), 'png'), false);
  assert.equal(
    verifyBase64FileSignature(b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'jpeg'),
    false
  );
  assert.equal(verifyBase64FileSignature('not-base64!!', 'png'), false);
  assert.equal(verifyBase64FileSignature('', 'png'), false);
});

// --- Source guards: governance economy ---
const gov = src('server/governanceEconomyRoutes.ts');
check('economy/reward closed for non-admin with CLIENT_REWARD_FORBIDDEN', () => {
  assert.match(gov, /CLIENT_REWARD_FORBIDDEN/);
  assert.match(gov, /router\.post\('\/economy\/reward'/);
});
check('game-session/start enforces INVALID_GAME_MODE and MODE_DISABLED', () => {
  assert.match(gov, /INVALID_GAME_MODE/);
  assert.match(gov, /MODE_DISABLED/);
  assert.match(gov, /mapLoggedGameModeToToggleKey/);
  assert.match(gov, /resolveEffectiveGameAccess/);
});
check('economy + game-session writes run in BEGIN IMMEDIATE', () => {
  assert.match(gov, /BEGIN IMMEDIATE/);
  for (const route of [
    '/economy/shop/buy',
    '/economy/cosmetic/equip',
    '/economy/powerup/consume',
    '/economy/chest/open',
    '/economy/quest/claim',
    '/game-session/:id/answer',
    '/game-session/:id/powerup',
    '/game-session/:id/finish',
  ]) {
    assert.ok(gov.includes(route), `missing route ${route}`);
  }
  // Finish retry must not flip completed/abandoned or double-pay.
  assert.match(gov, /alreadyFinished/);
  assert.match(gov, /game_session:\$\{sessionId\}/);
});

// --- Source guards: multiplayer ---
const mp = src('server/multiplayerRoutes.ts');
check('multiplayer questionCount finite-checked, member rejoin allowed', () => {
  assert.match(mp, /Number\.isFinite/);
  assert.match(mp, /alreadyMember|room\.players\.has\(p\.id\)/);
});

// --- Source guards: learning suite draw + problem reports + homework ---
const suite = src('server/learningSuiteRoutes.ts');
check('draw check/lifeline reload inside BEGIN IMMEDIATE', () => {
  assert.match(suite, /withImmediateTransaction/);
  assert.match(suite, /draw-sessions\/:drawSessionId\/check/);
  assert.match(suite, /draw-sessions\/:drawSessionId\/lifeline/);
  assert.match(suite, /alreadyAnswered/);
});
check('problem report separates size/type/magic errors', () => {
  assert.match(suite, /verifyBase64FileSignature/);
  assert.match(suite, /ชนิดไฟล์ภาพไม่รองรับ/);
  assert.match(suite, /ไฟล์ภาพไม่ถูกต้อง/);
  assert.doesNotMatch(suite, /sanitizeText\(user\.username/);
});
check('homework headline excludes default-hidden test accounts', () => {
  assert.match(suite, /resolveAdminHidden/);
  assert.match(suite, /hiddenStudentIds/);
  assert.doesNotMatch(suite, /COALESCE\(admin_hidden, 0\) = 0/);
  // a1c3303 homework counters must survive this round.
  assert.match(suite, /homeworkTotalsForStudents/);
  assert.match(suite, /homeworkSummary/);
});

// --- Source guards: secure exam ---
const exam = src('server/secureExamRoutes.ts');
check('secure exam answer/skip/unknown wrapped in BEGIN IMMEDIATE', () => {
  assert.match(exam, /withImmediateTransaction\(db, \(\) => handleExamAnswer/);
  assert.match(exam, /withImmediateTransaction\(db, \(\) => handleExamSkip/);
  assert.match(exam, /withImmediateTransaction\(db, \(\) => handleExamUnknown/);
  assert.match(exam, /lockedAfterReveal/);
});

// --- Source guards: problem report button ---
const btn = src('src/components/ProblemReportButton.tsx');
check('problem report button restricts type/size, rejects broken images', () => {
  assert.match(btn, /image\/png,image\/jpeg,image\/webp/);
  assert.match(btn, /8 \* 1024 \* 1024|8388608|8MB|8 MB/);
  assert.doesNotMatch(btn, /accept="image\/\*"/);
  assert.match(btn, /input\[type="password"\]|type === 'password'/);
});

console.log(`arenaDuelExamReportTests: PASS ${passed} groups`);
