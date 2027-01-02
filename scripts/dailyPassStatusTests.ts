/**
 * Daily ขึ้นผ่านทั้งที่ยังไม่ผ่าน — ทุกจุดแสดงสถานะต้องใช้คะแนนจริง
 * เทียบเกณฑ์รายชั้น (ป.4 7/12 ป.5 11/18 ป.6 14/20) ของวันนี้เท่านั้น
 * รัน: bun scripts/dailyPassStatusTests.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasPassedDailyPretestToday } from '../src/lib/dailyMission.ts';

const TODAY = '2027-01-02';
const mk = (grade: string, records: unknown[], history: unknown[] = [], extra: Record<string, unknown> = {}) =>
  ({
    profile: { grade },
    dailyPretest: { records, ...extra },
    history,
  }) as never;

// คะแนนต่ำกว่าเกณฑ์ทุกชั้น = ยังไม่ผ่าน แม้ส่งแล้ว
assert.equal(hasPassedDailyPretestToday(mk('P6', [{ date: TODAY, score: 13, questionCount: 20 }]), TODAY), false);
assert.equal(hasPassedDailyPretestToday(mk('P5', [{ date: TODAY, score: 10, questionCount: 18 }]), TODAY), false);
assert.equal(hasPassedDailyPretestToday(mk('P4', [{ date: TODAY, score: 6, questionCount: 12 }]), TODAY), false);
// ถึงเกณฑ์พอดี = ผ่านจริง (ไม่ลบผลผ่านเดิม)
assert.equal(hasPassedDailyPretestToday(mk('P6', [{ date: TODAY, score: 14, questionCount: 20 }]), TODAY), true);
assert.equal(hasPassedDailyPretestToday(mk('P5', [{ date: TODAY, score: 11, questionCount: 18 }]), TODAY), true);
assert.equal(hasPassedDailyPretestToday(mk('P4', [{ date: TODAY, score: 7, questionCount: 12 }]), TODAY), true);
// ชุดอุ่นเครื่องสั้นกว่ามาตรฐานผ่านไม่ได้ แม้ได้เต็ม
assert.equal(hasPassedDailyPretestToday(mk('P6', [{ date: TODAY, score: 6, questionCount: 6 }]), TODAY), false);
// ชุดเมื่อวานผ่าน ไม่นับวันนี้
assert.equal(hasPassedDailyPretestToday(mk('P6', [{ date: '2027-01-01', score: 20, questionCount: 20 }]), TODAY), false);
// token อย่างเดียว (ไม่มีคะแนน) ไม่ใช่หลักฐานผ่าน
assert.equal(
  hasPassedDailyPretestToday(mk('P6', [], [], { passToken: 'x', passTokenDate: TODAY }), TODAY),
  false
);
// ชุดยกเลิก/superseded ใน history ไม่นับ ชุดส่งจริงถึงเกณฑ์นับ
assert.equal(
  hasPassedDailyPretestToday(
    mk('P6', [], [
      { mode: 'daily_pretest', status: 'cancelled', completedAt: '2027-01-02T03:00:00Z', score: 20, totalQuestions: 20 },
    ]),
    TODAY
  ),
  false
);
assert.equal(
  hasPassedDailyPretestToday(
    mk('P6', [], [
      { mode: 'daily_pretest', status: 'completed', completedAt: '2027-01-02T03:00:00Z', score: 9, totalQuestions: 20 },
      { mode: 'daily_pretest', status: 'completed', completedAt: '2027-01-02T04:00:00Z', score: 15, totalQuestions: 20 },
    ]),
    TODAY
  ),
  true
);

// Source guards: จุดแสดงผลอื่นต้องไม่เชื่อสถานะโดยไม่ตรวจคะแนน
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const autopilot = src('src/lib/dailyAutopilotEngine.ts');
assert.match(autopilot, /hasPassedDailyPretestToday\(db, dateKey\)/);
assert.doesNotMatch(autopilot, /lastCompletedDate === dateKey/);

const dashboard = src('src/views/DashboardView.tsx');
assert.match(dashboard, /const dailyDoneToday = dailyPassedToday;/);
assert.doesNotMatch(dashboard, /dailyDoneToday =\s*\n\s*db\.dailyPretest\.lastCompletedDate/);

const today = src('server/todayDashboard.ts');
assert.doesNotMatch(today, /if \(Number\(storedPassed\) === 1\) return true;/);
assert.doesNotMatch(today, /pass-token:/);
assert.match(today, /dailyDone: dailyState === 'passed'/);
assert.doesNotMatch(today, /dailyState === 'attempted', weakQuestionsDone/);

const analysis = src('server/studentAnalysis.ts');
assert.match(analysis, /requiredDailyPretestPassScore\(getDailyPretestPolicy\(grade\), total\)/);

const app = src('src/App.tsx');
assert.match(app, /passTokenDate: getBangkokDateKeyFromIso\(/);
assert.doesNotMatch(app, /passTokenDate: \(evaluated\.completedAt[^)]*\)\.slice\(0, 10\)/);

console.log('dailyPassStatusTests: PASS');
