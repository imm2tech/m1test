/**
 * เทสต์สุ่มชุดภารกิจห้องทดลองภาพรายวัน: 200 seed × 9 ห้อง
 * ตรวจว่าทุกชุดแก้ได้จริง ตัวเลือกไม่ซ้ำ ค่าอยู่ในขอบเขต และ seed เดิมได้ชุดเดิม
 * รัน: npx tsx scripts/visualLabDailySeedTests.ts
 */
import { buildBalanceLevels, buildBalanceActionChoices, buildPizzaOrders, buildGeometryMissions } from '../src/components/math/VisualMathLabs.tsx';
import { buildSentenceChallenges, buildTenseChallenges, buildContextChallenges } from '../src/components/english/VisualEnglishLabs.tsx';
import { buildCircuitMissions, buildDensityMissions, buildAstroMissions } from '../src/components/science/VisualScienceLabs.tsx';
import { visualLabDailySeed, visualLabStatusLabel } from '../src/lib/visualLabDaily.ts';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) { failures += 1; console.error('FAIL:', msg); }
}

const COUNTS = [10, 20, 30, 40, 50];
const seeds = Array.from({ length: 200 }, (_, i) =>
  visualLabDailySeed(`student-${i % 40}`, 'lab', `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`) + `|${i}`);

for (const seed of seeds) {
  for (const count of COUNTS) {
    // Math: balance — สมการต้องแก้ได้: a*x + b = right
    const bal = buildBalanceLevels(count, seed);
    check(bal.length === count, `balance len ${seed} ${count}`);
    check(new Set(bal.map((l) => `${l.initialXCount}|${l.initialLeftConst}|${l.targetX}`)).size === count, `balance dup ${seed} ${count}`);
    for (const l of bal) {
      check(l.initialXCount * l.targetX + l.initialLeftConst === l.initialRightConst && l.targetX >= 2, `balance solvable ${seed}`);
      const sub = buildBalanceActionChoices(l.initialLeftConst, `${seed}|sub|${l.id}`, [l.initialXCount, l.targetX]);
      const div = buildBalanceActionChoices(l.initialXCount, `${seed}|div|${l.id}`, [l.initialLeftConst, l.targetX]);
      check(sub.length === 3 && sub.includes(l.initialLeftConst) && new Set(sub).size === 3, `balance subtract choices include ${l.initialLeftConst} ${seed}`);
      check(div.length === 3 && div.includes(l.initialXCount) && new Set(div).size === 3, `balance divide choices include ${l.initialXCount} ${seed}`);
    }
    // Math: pizza
    const piz = buildPizzaOrders(count, seed);
    check(piz.length === count, `pizza len ${seed} ${count}`);
    check(new Set(piz.map((o) => `${o.totalSlices}|${o.targetSlices}`)).size === count, `pizza dup ${seed} ${count}`);
    for (const o of piz) check(o.targetSlices >= 1 && o.targetSlices < o.totalSlices, `pizza range ${seed}`);
    // Math: geometry — เป้าต้องวางบนกระดาน 6x8 ได้
    const geo = buildGeometryMissions(count, seed);
    check(geo.length === count, `geometry len ${seed} ${count}`);
    check(new Set(geo.map((m) => `${m.targetArea}|${m.targetPerimeter}`)).size === count, `geometry dup ${seed} ${count}`);
    for (const m of geo) {
      let feasible = false;
      for (let w = 1; w <= 8 && !feasible; w += 1) for (let h = 1; h <= 6; h += 1) {
        if ((m.targetArea === 0 || w * h === m.targetArea) && (m.targetPerimeter === 0 || 2 * (w + h) === m.targetPerimeter) && (!m.requireSquare || w === h)) feasible = true;
      }
      check(feasible && (m.targetArea > 0 || m.targetPerimeter > 0), `geometry feasible ${seed} ${m.targetArea}/${m.targetPerimeter}`);
    }
    // English: sentence — bank ต้องเป็นชุดเดียวกับคำตอบและไม่เรียงตรงคำตอบ
    const sen = buildSentenceChallenges(count, seed);
    check(sen.length === count, `sentence len ${seed} ${count}`);
    check(new Set(sen.map((c) => c.correctTokens.join(' '))).size === count, `sentence dup ${seed} ${count}`);
    for (const c of sen) {
      check([...c.bankTokens].sort().join('|') === [...c.correctTokens].sort().join('|'), `sentence bank ${seed}`);
      check(c.bankTokens.join(' ') !== c.correctTokens.join(' '), `sentence bank not presolved ${seed}`);
    }
    // English: tense — ตัวเลือก 3 แบบไม่ซ้ำ เฉลยชี้ถูก
    const ten = buildTenseChallenges(count, seed);
    check(ten.length === count, `tense len ${seed} ${count}`);
    for (const c of ten) {
      check(new Set(c.verbOptions).size === 3, `tense options dup ${seed}`);
      check(c.correctVerbIndex >= 0 && c.correctVerbIndex < 3, `tense idx ${seed}`);
    }
    // English: context — ตัวเลือก 4 คำไม่ซ้ำ เฉลยอยู่ในขอบเขต
    const ctx = buildContextChallenges(count, seed);
    check(ctx.length === count, `context len ${seed} ${count}`);
    check(new Set(ctx.map((c) => c.dialogueLines.join('|'))).size === count, `context dup ${seed} ${count}`);
    for (const c of ctx) {
      check(c.options.length === 4 && new Set(c.options.map((o) => o.word)).size === 4, `context options ${seed}`);
      check(c.correctIdx >= 0 && c.correctIdx < 4, `context idx ${seed}`);
    }
    // Science: circuit
    const cir = buildCircuitMissions(count, seed);
    check(cir.length === count, `circuit len ${seed} ${count}`);
    check(new Set(cir.map((m) => m.goalTh)).size === count, `circuit dup goal ${seed} ${count}`);
    for (const m of cir) check([3, 6, 9].includes(m.voltage) && (m.bulb1Present || m.bulb2Present), `circuit range ${seed}`);
    // Science: density — ช่วงความหนาแน่นต้องทำได้จริง (m/V จากสไลเดอร์) และสอดคล้องลอย/จม
    const den = buildDensityMissions(count, seed);
    check(den.length === count, `density len ${seed} ${count}`);
    check(new Set(den.map((m) => `${m.liquidId}|${m.minDensity}|${m.maxDensity}`)).size === count, `density dup ${seed} ${count}`);
    const liquidDensity = { oil: 0.8, water: 1.0, saltwater: 1.25 } as const;
    for (const m of den) {
      check(m.minDensity < m.maxDensity && m.minDensity >= 0, `density range ${seed}`);
      if (m.floats === true) check(m.maxDensity < liquidDensity[m.liquidId], `density floats ${seed}`);
      if (m.floats === false) check(m.minDensity > liquidDensity[m.liquidId], `density sinks ${seed}`);
    }
    // Science: astro
    const ast = buildAstroMissions(count, seed);
    check(ast.length === count, `astro len ${seed} ${count}`);
    check(new Set(ast.map((m) => m.goalTh)).size === count, `astro dup goal ${seed} ${count}`);
    for (const m of ast) check(m.targetAngle >= 0 && m.targetAngle < 360 && m.tolerance > 0, `astro range ${seed}`);
  }
}

// seed เดิม = ชุดเดิมเป๊ะ (เข้าใหม่วันเดียวกันไม่เปลี่ยน), วันใหม่/คนใหม่ = ชุดต่าง
const today = visualLabDailySeed('student-A', 'balance_scale', '2026-12-30');
const todayAgain = visualLabDailySeed('student-A', 'balance_scale', '2026-12-30');
const tomorrow = visualLabDailySeed('student-A', 'balance_scale', '2026-12-31');
const otherKid = visualLabDailySeed('student-B', 'balance_scale', '2026-12-30');
const sig = (seed: string) => JSON.stringify(buildBalanceLevels(10, seed).map((l) => [l.initialXCount, l.initialLeftConst, l.targetX]));
check(sig(today) === sig(todayAgain), 'same seed same set');
check(sig(today) !== sig(tomorrow), 'tomorrow different set');
check(sig(today) !== sig(otherKid), 'other student different set');
// ชุดยาวไม่ใช่ชุดสั้นต่อท้ายเป๊ะ
const sig10 = sig(today);
const sig20First10 = JSON.stringify(buildBalanceLevels(20, today).slice(0, 10).map((l) => [l.initialXCount, l.initialLeftConst, l.targetX]));
check(sig10 !== sig20First10, 'long set is not short set + tail');
// ป้ายสถานะ
check(visualLabStatusLabel(true, '2026-12-30', '2026-12-30') === 'ปลดล็อกถาวรแล้ว · วันนี้ฝึกผ่านแล้ว ✓', 'label today passed');
check(visualLabStatusLabel(true, '2026-12-29', '2026-12-30') === 'ปลดล็อกถาวรแล้ว · วันนี้ยังไม่ได้ฝึก', 'label not today');
check(visualLabStatusLabel(false, null, '2026-12-30') === null, 'label not passed');

check(buildBalanceActionChoices(4, 'screenshot-5x-plus-4-subtract', [5, 4]).includes(4), 'screenshot 5x+4 subtract choices include 4');
check(buildBalanceActionChoices(5, 'screenshot-5x-plus-4-divide', [4, 4]).includes(5), 'screenshot 5x+4 divide choices include 5');
console.log(failures === 0
  ? `visualLabDailySeedTests: PASS (200 seeds × 9 labs × counts ${COUNTS.join('/')})`
  : `visualLabDailySeedTests: ${failures} FAILURES`);
console.log('ตัวอย่างตาชั่งสมการ 10 ข้อ วันนี้:', sig(today));
console.log('ตัวอย่างตาชั่งสมการ 10 ข้อ พรุ่งนี้:', sig(tomorrow));
process.exit(failures === 0 ? 0 : 1);
