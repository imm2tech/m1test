import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAFE_HINT_OVERRIDES, sanitizeHint } from '../server/questionBank/hintOverrides.ts';
import { runAcademicQualityControlAudit } from '../server/academicQcValidator.ts';
import { collapseDuplicatedProblemMessage } from '../src/lib/problemReportText.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- 1. Hint overrides added by the 2027-01-02 audit ---------------------
// Audit basis: the 4,020 active seed questions (not the live Turso bank),
// after sanitizeHint. Each id below had a sanitised hint that still stated
// the answer value/name, the full ordering, or the intermediate result
// that completes the final step. The override must teach the method,
// stop before the final step, and contain neither the correct choice
// text nor the leaked value/name tokens listed here.
const NEW_OVERRIDES: Record<string, { correct: string; forbidden: string[] }> = {
  'q-tha-009': { correct: 'วรรคหน้า 5 คำ วรรคหลัง 6 คำ', forbidden: ['5 + 6', '5 คำ', '6 คำ'] },
  'q-tha-082': { correct: '21 เสียง และ 8 เสียง', forbidden: ['21', '8 เสียง'] },
  'q-soc-096': { correct: '5 ประเทศ ได้แก่ เมียนมา ลาว ไทย กัมพูชา เวียดนาม', forbidden: ['5 ประเทศ', 'เมียนมา'] },
  'q-apt-097': { correct: 'P', forbidden: ['T < R', 'P < Q'] },
  'q-p4-sci-x072': { correct: 'น้ำ', forbidden: ['น้ำแข็ง', 'ไอน้ำ'] },
  'q-p5-sci-x066': { correct: '0 องศาเซลเซียส และ 100 องศาเซลเซียส', forbidden: ['0°C', '100'] },
  'q-p5-sci-x085': { correct: 'เริ่มจากทิศเหนือ (0°) วัดตามเข็มนาฬิกา', forbidden: ['0°', '90°', 'ตามเข็มนาฬิกา'] },
  'q-p4-soc-x055': { correct: '10 ปี, 100 ปี และ 1,000 ปี', forbidden: ['= 10', '100', '1,000'] },
  'q-p5-soc-x028': { correct: '7 ปีบริบูรณ์', forbidden: ['7'] },
  'q-p5-soc-x059': { correct: 'เวียง วัง คลัง นา', forbidden: ['เวียง', 'วัง', 'คลัง'] },
  'q-p5-soc-x075': { correct: '6 ภูมิภาค: เหนือ, ตะวันออกเฉียงเหนือ, กลาง, ตะวันออก, ตะวันตก และ ใต้', forbidden: ['6 ภาค', '6 ภูมิภาค'] },
  'q-p4-apt-x054': { correct: '1 ชั่วโมง 45 นาที', forbidden: ['45 นาที', '15:00'] },
  'q-p5-apt-x044': { correct: '3 ข้าง', forbidden: ['หยิบ 3'] },
  'q-p5-apt-x069': { correct: 'B', forbidden: ['C-B-A', 'ช่อง 2-3-4'] },
  'q-dt-sci-066': { correct: 'หันหน้าไปทางทิศตะวันออก และเงยหน้าขึ้นครึ่งทางระหว่างขอบฟ้ากับจุดเหนือศีรษะ', forbidden: ['ตะวันออก = 90', '90°'] },
  'q-dt-tha-008': { correct: 'วรรคหน้า 5 คำ วรรคหลัง 6 คำ และคำที่ 5 วรรคแรกสัมผัสกับคำที่ 3 วรรคที่สอง', forbidden: ['5 + 6', 'คำที่ 3'] },
  'q-dt-soc-088': { correct: '18 ปีบริบูรณ์ขึ้นไปในวันเลือกตั้ง', forbidden: ['18'] },
  'Q-V340-T15': { correct: 'ม้า', forbidden: ['อาชาไนย'] },
  'Q-M1DRV28-148': { correct: 'ก', forbidden: ['จ ไว้บนสุด', 'ง ไว้ล่างสุด'] },
  'q-p5-soc-06': { correct: 'Reduce (ลดการใช้)', forbidden: ['Reduce'] },
  'q-p5-sci-x087': { correct: 'กำปั้น 1 กำปั้นประมาณ 10 องศา', forbidden: ['10 องศา'] },
  'q-dt-eng-061': { correct: 'make / make', forbidden: ['make'] },
  'q-dt-soc-053': { correct: 'โยนิโสมนสิการ (การคิดอย่างแยบคายตามหลักเหตุและผล)', forbidden: ['โยนิโสมนสิการ'] },
  'q-dt-soc-057': { correct: 'ภาษีทางอ้อม เพราะผู้ขายสามารถผลักภาระภาษีมาให้ผู้บริโภคเป็นผู้จ่ายรวมในราคาสินค้าได้', forbidden: ['ภาษีทางอ้อม'] },
  'q-dt-soc-072': { correct: 'สาราณียธรรม 6 (ธรรมที่เป็นที่ตั้งแห่งความระลึกถึง', forbidden: ['สาราณียธรรม'] },
  'q-dt-mat-078': { correct: '30 ตัว', forbidden: ['90 ตัว', '90'] },
  'q-onet-p6-mat-071': { correct: '20 กิโลกรัม', forbidden: ['80'] },
  'Q-V360-M12': { correct: '18', forbidden: ['= 16', '= 27', '= 25', '16', '27', '25'] },
  'Q-GFT45-058': { correct: '442 ตร.ซม.', forbidden: ['13', '442'] },
};
assert.equal(Object.keys(NEW_OVERRIDES).length, 29, 'audit added exactly 29 overrides');
assert.equal(Object.keys(SAFE_HINT_OVERRIDES).length, 72, '43 original + 29 audit overrides');
for (const [id, { correct, forbidden }] of Object.entries(NEW_OVERRIDES)) {
  const override = SAFE_HINT_OVERRIDES[id];
  assert.ok(override && override.length >= 20, `${id} has a specific method override`);
  if (correct.length >= 3) assert.ok(!override.includes(correct), `${id} override must not contain the correct choice text`);
  for (const token of forbidden) {
    assert.ok(!override.includes(token), `${id} override must not leak "${token}"`);
  }
  // The serving boundary returns the override regardless of stored hint.
  assert.equal(sanitizeHint(id, 'stored hint', correct, 'math', 'prompt'), override);
}

// --- 2. Q-V360-M14 equivalent choices are quarantined -------------------
// 85% and 17/20 are the same value, so the existing academic QC validator
// must flag AMBIGUITY (critical) and quarantine the item; no new system.
const v360m14 = {
  id: 'Q-V360-M14',
  code: 'M1-V360-M14',
  subject: 'math',
  topic: 'เศษส่วนและทศนิยม',
  subtopic: 'การแปลงเศษส่วนเป็นทศนิยมและเปรียบเทียบ',
  difficulty: 'NORMAL',
  gradeLevel: 'P5',
  pool: 'SECURE_EXAM',
  questionType: 'mcq',
  question: 'จำนวนในข้อใดมีค่ามากที่สุด',
  choices: ['7/8', '0.865', '85%', '17/20'],
  correctIndex: 0,
  explanation: 'แปลงทุกจำนวนเป็นทศนิยม: 7/8 = 0.875, 0.865, 85% = 0.850, 17/20 = 0.850 ดังนั้น 7/8 มีค่ามากที่สุด',
  hint: 'แปลงเศษส่วนและร้อยละทุกข้อให้เป็นทศนิยม 3 ตำแหน่งแล้วเปรียบเทียบกัน',
  recommendedSeconds: 50,
  active: true,
  illustration_type: 'none',
  qcStatus: 'APPROVED',
} as never;
const qc = runAcademicQualityControlAudit([v360m14]);
assert.equal(qc.results.length, 1);
assert.ok(qc.results[0].issueCategories.includes('AMBIGUITY'), 'Q-V360-M14 flagged AMBIGUITY');
assert.equal(qc.results[0].automaticDecision, 'QUARANTINE', 'Q-V360-M14 quarantined');
assert.equal(qc.results[0].practiceEligible, false, 'Q-V360-M14 not practice eligible');
assert.equal(qc.results[0].examEligible, false, 'Q-V360-M14 not exam eligible');

// --- 3. Duplicated problem-report message collapse ----------------------
assert.equal(collapseDuplicatedProblemMessage('กดปุ่มแล้วไม่ไป กดปุ่มแล้วไม่ไป'), 'กดปุ่มแล้วไม่ไป');
assert.equal(collapseDuplicatedProblemMessage('กดปุ่มแล้วไม่ไป\nกดปุ่มแล้วไม่ไป'), 'กดปุ่มแล้วไม่ไป');
assert.equal(collapseDuplicatedProblemMessage('โหลดช้ามาก\n\nโหลดช้ามาก\nโหลดช้ามาก'), 'โหลดช้ามาก');
assert.equal(
  collapseDuplicatedProblemMessage('ภาพไม่ตรงกับโจทย์เลยครับภาพไม่ตรงกับโจทย์เลยครับ'),
  'ภาพไม่ตรงกับโจทย์เลยครับ'
);
// Normal messages with partial repetition are untouched.
assert.equal(collapseDuplicatedProblemMessage('กดไม่ได้ กดไม่ได้เลยสักครั้ง'), 'กดไม่ได้ กดไม่ได้เลยสักครั้ง');
assert.equal(collapseDuplicatedProblemMessage('ช้า ช้า ช้ามาก'), 'ช้า ช้า ช้ามาก');
assert.equal(collapseDuplicatedProblemMessage('ดีดี'), 'ดีดี');
assert.equal(collapseDuplicatedProblemMessage('เสียงไม่ออกครับ'), 'เสียงไม่ออกครับ');
assert.equal(collapseDuplicatedProblemMessage('  เสียงไม่ออกครับ  '), 'เสียงไม่ออกครับ');
assert.equal(collapseDuplicatedProblemMessage(''), '');

// Display and intake both collapse; the stored value is written once.
const panel = read('src/components/AdminProblemReportsPanel.tsx');
assert.ok(panel.includes('collapseDuplicatedProblemMessage(r.message)'), 'panel collapses on display');
assert.ok(panel.includes("reports.filter((r) => r.status === 'new').length"), 'new-count badge from loaded reports');
assert.ok(panel.includes('ใหม่ {newCount} รายการ'), 'new-count badge rendered');
const routes = read('server/learningSuiteRoutes.ts');
assert.ok(
  routes.includes('const message = collapseDuplicatedProblemMessage(sanitizeText(body.message, 500).trim());'),
  'server collapses on intake before dedupe/insert'
);
assert.ok(routes.includes("from '../src/lib/problemReportText.ts'"), 'server import carries .ts extension');

// --- 4. Secondary admins see problem reports; homework stays gated ------
const adminCenter = read('src/views/AdminCenterView.tsx');
assert.ok(adminCenter.includes("label: 'ปัญหาที่เด็กแจ้ง & การบ้าน'"), 'tab renamed for findability');
const tabBlock = adminCenter.slice(adminCenter.indexOf("{tab === 'assignments'"));
const panelAt = tabBlock.indexOf('<AdminProblemReportsPanel />');
const gateAt = tabBlock.indexOf('isSuperAdmin || myAdminPermissions.canManageHomework');
const homeworkAt = tabBlock.indexOf('<AdminAssignmentsPanel');
assert.ok(panelAt >= 0 && gateAt > panelAt, 'problem panel renders before/outside the homework gate');
assert.ok(homeworkAt > gateAt, 'homework panel remains behind canManageHomework');
assert.ok(
  tabBlock.includes('บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์ "สั่งการบ้านรายวัน & ตรวจส่งงาน"'),
  'no-homework-permission notice kept for the homework section only'
);

// Endpoints already require ADMIN+ (students get 403); unchanged.
for (const route of [
  "router.get('/admin/problem-reports', requireVerifiedUser, requireAdmin,",
  "router.get('/admin/problem-reports/:id/screenshot', requireVerifiedUser, requireAdmin,",
  "router.patch('/admin/problem-reports/:id', requireCsrfHeader, requireVerifiedUser, requireAdmin,",
]) {
  assert.ok(routes.includes(route), `endpoint keeps requireAdmin: ${route}`);
}

console.log('hintReportDupTests: PASS');
