import { Question, SUBJECT_MAP } from '../types/exam';
import { OfflinePackMeta } from './offlinePackStore';
import {
  EncryptedAnswerVault,
  buildPortableHtmlDecryptorScript,
  encryptOfflinePayload,
} from './offlineVaultCrypto';

/**
 * Compact portable question. The whole list (stems, choices, topics) is
 * encrypted with the admin offline code before it is embedded, so the
 * .html file contains no readable question text at all. Answer keys,
 * explanations and hints additionally live only inside the encrypted vault.
 */
interface CompactPortableQuestion {
  id: string;
  c: string; // code
  s: string; // subject
  g: string; // grade
  t: string; // topic
  q: string; // question text
  o: [string, string, string, string]; // choices
}

function escapeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Builds a 100% self-contained single-file HTML Pack & Go exam studio.
 * The ENTIRE question pack (stems, choices, topics) plus the answer vault
 * are AES-256 encrypted with the admin offline code: opening the file shows
 * only a code gate, and no question or answer text is readable in the file
 * before the code is entered. The same code is re-asked before grading.
 */
export async function buildPortableOfflineHtml(params: {
  meta: Pick<OfflinePackMeta, 'packId' | 'createdAt' | 'preset' | 'totalQuestions' | 'pinHint' | 'lockedBy'>;
  questions: Question[];
  encryptedAnswerVault: EncryptedAnswerVault;
  /** Admin offline code that encrypts the whole pack. Never embedded. */
  offlineCode: string;
  studentName?: string;
}): Promise<string> {
  if (!params.encryptedAnswerVault || !params.encryptedAnswerVault.ctB64) {
    throw new Error('ไม่สามารถสร้างไฟล์พกพาแบบไม่มีการเข้ารหัสเฉลยได้');
  }
  const offlineCode = String(params.offlineCode || '').trim();
  if (offlineCode.length < 6 || offlineCode.length > 32) {
    throw new Error('กรุณาใส่รหัสออฟไลน์ของแอดมิน 6–32 ตัวอักษรก่อนสร้างไฟล์พกพา เพื่อเข้ารหัสข้อสอบทั้งชุด');
  }
  // Demo practice items must never be mixed into a real encrypted pack.
  const realQuestions = params.questions.filter(
    (q) => q.pool !== 'OFFLINE_PRACTICE' && !String(q.id).startsWith('offline-prac-')
  );
  if (realQuestions.length === 0) {
    throw new Error('ไม่พบข้อสอบจริงสำหรับสร้างไฟล์พกพา ชุดฝึกสาธิตใช้สร้างไฟล์พกพาไม่ได้');
  }

  const compact: CompactPortableQuestion[] = realQuestions.map((q) => ({
    id: q.id,
    c: q.code,
    s: q.subject,
    g: q.gradeLevel ?? 'P6',
    t: q.topic,
    q: q.question,
    o: q.choices,
  }));

  const subjectLabels: Record<string, string> = {};
  for (const [k, v] of Object.entries(SUBJECT_MAP)) {
    subjectLabels[k] = v.nameTh;
  }

  const encryptedQuestions = await encryptOfflinePayload(
    JSON.stringify({ questions: compact, subjectLabels }),
    offlineCode
  );
  const embeddedData = escapeJsonForInlineScript({
    packId: params.meta.packId,
    createdAt: params.meta.createdAt,
    totalQuestions: compact.length,
    studentName: params.studentName || 'นักเรียน Pack & Go',
    pinHint: params.encryptedAnswerVault.pinHint || params.meta.pinHint || '',
    lockedBy: params.encryptedAnswerVault.lockedBy || params.meta.lockedBy || 'ผู้ดูแลระบบ',
    encryptedQuestions,
    vault: params.encryptedAnswerVault,
  });

  const decryptorScript = buildPortableHtmlDecryptorScript();

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>SMART M.1 EXAM MASTER — Encrypted Offline Pack &amp; Go (${compact.length} ข้อ)</title>
<style>
  :root {
    --brand: #0F4C81;
    --brand-dark: #0B3A63;
    --bg: #F8FAFC;
    --card: #FFFFFF;
    --border: #E2E8F0;
    --text: #0F172A;
    --muted: #64748B;
    --ok: #059669;
    --ok-bg: #ECFDF5;
    --err: #DC2626;
    --err-bg: #FEF2F2;
    --amber: #B45309;
    --amber-bg: #FFFBEB;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Sarabun", "Noto Sans Thai", "Tahoma", sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.55;
  }
  .wrap { max-width: 1020px; margin: 0 auto; padding: 16px; }
  .topbar {
    background: var(--brand);
    color: #fff;
    padding: 16px 20px;
    border-radius: 16px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .topbar h1 { margin: 0; font-size: 18px; }
  .topbar p { margin: 2px 0 0; font-size: 12px; opacity: .88; }
  .lock-tag {
    display: inline-block;
    margin-top: 6px;
    padding: 3px 10px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.2);
    border: 1px solid rgba(167, 243, 208, 0.45);
    font-size: 11px;
    font-weight: 700;
    color: #ECFDF5;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 20px;
    margin-top: 16px;
  }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  label { display: block; font-size: 12px; font-weight: 700; color: #334155; margin-bottom: 6px; }
  select, input[type="text"], input[type="password"] {
    width: 100%; padding: 11px 12px; border-radius: 10px; border: 1px solid #CBD5E1;
    font-size: 14px; background: #fff; color: var(--text);
  }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 44px; padding: 10px 18px; border-radius: 10px; border: 1px solid var(--border);
    background: #fff; color: var(--text); font-size: 14px; font-weight: 700; cursor: pointer;
  }
  .btn:hover:not(:disabled) { background: #F1F5F9; }
  .btn:disabled { opacity: .5; cursor: not-allowed; }
  .btn-primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn-primary:hover:not(:disabled) { background: var(--brand-dark); }
  .btn-ok { background: var(--ok); color: #fff; border-color: var(--ok); }
  .btn-warn { background: #D97706; color: #fff; border-color: #D97706; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .between { justify-content: space-between; }
  .muted { color: var(--muted); font-size: 13px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .q-prompt { font-size: 17px; font-weight: 700; margin: 12px 0 16px; white-space: pre-line; }
  .choices { display: grid; gap: 10px; }
  .choice {
    width: 100%; text-align: left; padding: 13px 16px; border-radius: 12px;
    border: 2px solid var(--border); background: #fff; font-size: 15px; cursor: pointer;
    display: flex; align-items: flex-start; gap: 12px;
  }
  .choice:hover:not(:disabled) { border-color: var(--brand); background: #F0F9FF; }
  .choice.selected { border-color: var(--brand); background: #E0F2FE; font-weight: 700; }
  .letter {
    width: 28px; height: 28px; border-radius: 8px; border: 1px solid #CBD5E1;
    display: inline-flex; align-items: center; justify-content: center; font-weight: 700; flex-shrink: 0;
  }
  .frac {
    display: inline-flex; flex-direction: column; align-items: center;
    vertical-align: middle; line-height: 1; margin: 0 0.14em; font-size: 0.85em;
  }
  .frac .num { border-bottom: 1px solid currentColor; padding: 0 0.18em 0.08em; line-height: 1; }
  .frac .den { padding: 0.08em 0.18em 0; line-height: 1; }
  .shield-box {
    background: #EFF6FF; border: 1px solid #BFDBFE; color: #1E3A8A;
    padding: 12px 14px; border-radius: 12px; font-size: 13px; margin-bottom: 16px;
  }
  .pin-panel {
    max-width: 520px; margin: 10px auto; padding: 22px; border-radius: 16px;
    border: 2px solid #0F4C81; background: #F8FAFC;
  }
  .err-box {
    background: var(--err-bg); border: 1px solid #FECACA; color: #991B1B;
    padding: 10px 12px; border-radius: 10px; font-size: 13px; font-weight: 600; margin-top: 12px;
  }
  .stat-box { background: #F8FAFC; border: 1px solid var(--border); border-radius: 12px; padding: 12px; text-align: center; }
  .stat-val { font-size: 22px; font-weight: 800; color: var(--brand); margin-top: 4px; }
  .progress { width: 100%; height: 8px; background: #E2E8F0; border-radius: 999px; overflow: hidden; margin-top: 10px; }
  .progress > div { height: 100%; background: var(--brand); transition: width .2s; }
  .scratch-wrap { margin-top: 16px; border: 1px solid #CBD5E1; border-radius: 12px; overflow: hidden; background: #fff; }
  .scratch-bar { background: #F1F5F9; padding: 8px 12px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; }
  canvas { display: block; width: 100%; height: 240px; touch-action: none; cursor: crosshair; background: radial-gradient(#CBD5E1 1px, transparent 1px) 0 0 / 20px 20px, #FFFFFF; }
  .hide { display: none !important; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
  th, td { border-bottom: 1px solid var(--border); padding: 10px 8px; text-align: left; vertical-align: top; }
  th { background: #F8FAFC; font-weight: 700; }
  .table-scroll { overflow-x: auto; }
  @media screen and (max-width: 640px) {
    .wrap { padding: 10px; }
    .card { padding: 14px; }
    .topbar { padding: 14px; }
    .grid { grid-template-columns: 1fr; }
    .pin-panel { padding: 16px; }
    .btn { width: 100%; }
    .row .btn { flex: 1 1 auto; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="topbar">
    <div>
      <h1>SMART M.1 EXAM MASTER — Encrypted Offline Pack &amp; Go</h1>
      <p id="packSubtitle">พร้อมใช้งาน 100% แบบไม่ต้องใช้อินเทอร์เน็ต</p>
      <div class="lock-tag">🔒 เข้ารหัสข้อสอบทั้งชุด AES-256 · ต้องใส่รหัสออฟไลน์ของแอดมินก่อนเริ่มทำ</div>
    </div>
    <div class="row">
      <button class="btn" id="btnHome" onclick="showHome()">หน้าหลักชุดข้อสอบ</button>
      <button class="btn" id="btnHistory" onclick="showHistory()">ประวัติผลสอบ (<span id="histCount">0</span>)</button>
    </div>
  </div>

  <!-- OFFLINE CODE GATE: whole pack stays encrypted until code is entered -->
  <section id="viewGate" class="card">
    <div class="pin-panel">
      <h2 style="margin:0 0 6px;font-size:20px;color:var(--brand);">🔒 ชุดข้อสอบออฟไลน์แบบเข้ารหัสทั้งชุด</h2>
      <p class="muted" id="gateSummary" style="margin:0 0 14px;"></p>
      <p id="gateHintLine" class="hide" style="margin:0 0 14px;padding:10px 12px;border-radius:10px;background:#FFFBEB;border:1px solid #FDE68A;color:#92400E;font-size:13px;"></p>
      <label for="gateInput">รหัสออฟไลน์ของแอดมิน</label>
      <input type="password" id="gateInput" autocomplete="off" placeholder="กรอกรหัสที่แอดมินตั้งไว้เพื่อเปิดชุดข้อสอบ..." onkeydown="if(event.key==='Enter') unlockPackGate()" />
      <div id="gateError" class="err-box hide"></div>
      <div class="row" style="margin-top:16px;">
        <button class="btn btn-primary" id="btnGateUnlock" onclick="unlockPackGate()">ปลดล็อกและเริ่มใช้งานออฟไลน์</button>
      </div>
      <p class="muted" style="margin:12px 0 0;font-size:12px;">โจทย์และเฉลยทั้งหมดถูกเข้ารหัสไว้ในไฟล์นี้ จะถอดรหัสในหน่วยความจำชั่วคราวหลังใส่รหัสเท่านั้น และไม่บันทึกรหัสลงในเครื่อง</p>
    </div>
  </section>

  <!-- HOME / CONFIG -->
  <section id="viewHome" class="card hide">
    <div class="shield-box">
      <b>ข้อสอบทั้งชุดถูกเข้ารหัสไว้:</b> โจทย์ ตัวเลือก คำใบ้ คำอธิบาย และเฉลยทั้งหมดถูกเข้ารหัสด้วยมาตรฐาน AES-256 เปิดดูจากโค้ดหรือเบราว์เซอร์ไม่ได้ ต้องใส่รหัสออฟไลน์ของแอดมินก่อนเริ่มทำ และเมื่อส่งข้อสอบแล้วให้ <b>ผู้ปกครองหรือครูกรอกรหัสเดียวกัน</b> อีกครั้งเพื่อตรวจคะแนนและดูเฉลยละเอียดโดยไม่ต้องต่อเน็ต
    </div>

    <h2 style="margin:0 0 12px;font-size:18px;">ตั้งค่าชุดข้อสอบออฟไลน์</h2>

    <div class="grid">
      <div>
        <label for="selSubject">เลือกวิชา</label>
        <select id="selSubject"></select>
      </div>
      <div>
        <label for="selGrade">ระดับชั้น</label>
        <select id="selGrade">
          <option value="all">ทุกระดับชั้น (ป.4–ป.6)</option>
          <option value="P4">ประถมศึกษาปีที่ 4 (ป.4)</option>
          <option value="P5">ประถมศึกษาปีที่ 5 (ป.5)</option>
          <option value="P6">ประถมศึกษาปีที่ 6 / สอบเข้า ม.1</option>
        </select>
      </div>
      <div>
        <label for="selCount">จำนวนข้อสอบ</label>
        <select id="selCount">
          <option value="10">10 ข้อ (อุ่นเครื่อง)</option>
          <option value="20" selected>20 ข้อ (มาตรฐาน)</option>
          <option value="30">30 ข้อ (ติวเข้ม)</option>
          <option value="50">50 ข้อ (จำลองสนามสอบ)</option>
          <option value="100">100 ข้อ (มาราธอน)</option>
        </select>
      </div>
    </div>

    <div class="row between" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);">
      <span class="muted" id="availableHint">พบข้อสอบที่ตรงเงื่อนไข ... ข้อ</span>
      <div class="row">
        <button class="btn" onclick="startWrongRetest()" id="btnWrongRetest">ซ่อมข้อที่เคยผิด (<span id="wrongCount">0</span>)</button>
        <button class="btn btn-primary" onclick="startSession()">เริ่มทำข้อสอบออฟไลน์ทันที</button>
      </div>
    </div>
  </section>

  <!-- RUNNER -->
  <section id="viewRunner" class="card hide">
    <div class="row between">
      <div>
        <span class="mono" style="font-weight:700;color:var(--brand);" id="runStep">ข้อ 1 / 20</span>
        <span class="muted" style="margin-left:10px;" id="runMeta"></span>
      </div>
      <div class="row">
        <span class="mono" style="font-weight:700;" id="runTimer">00:00</span>
        <button class="btn" onclick="toggleScratchpad()">กระดาษทด</button>
        <button class="btn btn-warn" onclick="submitForPinUnlock()">ส่งข้อสอบ</button>
      </div>
    </div>
    <div class="progress"><div id="runBar" style="width:0%"></div></div>

    <div class="q-prompt" id="qPrompt"></div>
    <div class="choices" id="qChoices"></div>

    <div class="row between" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);">
      <div class="row">
        <button class="btn" onclick="prevQuestion()" id="btnPrev">← ข้อก่อนหน้า</button>
        <span class="muted" id="runAnsweredHint">ตอบแล้ว 0 ข้อ</span>
      </div>
      <div class="row">
        <button class="btn btn-primary" onclick="nextQuestion()" id="btnNext">ข้อถัดไป →</button>
      </div>
    </div>

    <div id="scratchWrap" class="scratch-wrap hide">
      <div class="scratch-bar">
        <span>กระดาษทดคณิต–วิทย์ (วาดด้วยเมาส์หรือนิ้วได้เลย)</span>
        <div class="row">
          <button class="btn" style="min-height:32px;padding:4px 10px;font-size:12px;" onclick="setPenColor('#0F4C81')">น้ำเงิน</button>
          <button class="btn" style="min-height:32px;padding:4px 10px;font-size:12px;" onclick="setPenColor('#DC2626')">แดง</button>
          <button class="btn" style="min-height:32px;padding:4px 10px;font-size:12px;" onclick="clearScratch()">ล้างกระดาษ</button>
        </div>
      </div>
      <canvas id="scratchCanvas" width="940" height="240"></canvas>
    </div>
  </section>

  <!-- PARENT/TEACHER PIN UNLOCK GATE -->
  <section id="viewPinGate" class="card hide">
    <div class="pin-panel">
      <h2 style="margin:0 0 6px;font-size:20px;color:var(--brand);">🔒 ส่งข้อสอบเรียบร้อยแล้ว — รอปลดล็อกตรวจคะแนน</h2>
      <p class="muted" id="pinGateSummary" style="margin:0 0 14px;"></p>
      <p id="pinHintLine" class="hide" style="margin:0 0 14px;padding:10px 12px;border-radius:10px;background:#FFFBEB;border:1px solid #FDE68A;color:#92400E;font-size:13px;"></p>

      <label for="pinInput">รหัสออฟไลน์ของแอดมิน (รหัสเดียวกันกับหน้าเข้าสู่ระบบ)</label>
      <input type="password" id="pinInput" autocomplete="off" placeholder="กรอกรหัสปลดล็อกที่แอดมินตั้งไว้..." onkeydown="if(event.key==='Enter') unlockAndGradeOffline()" />

      <div id="pinError" class="err-box hide"></div>

      <div class="row" style="margin-top:16px;">
        <button class="btn btn-primary" id="btnUnlock" onclick="unlockAndGradeOffline()">ปลดล็อกตรวจคะแนนและดูเฉลยทันที (ออฟไลน์)</button>
        <button class="btn" onclick="showHome()">ยกเลิก / กลับหน้าหลัก</button>
      </div>
      <p class="muted" style="margin:12px 0 0;font-size:12px;">
        ระบบจะถอดรหัสเฉลยในหน่วยความจำชั่วคราวเพื่อตรวจผลทันทีโดยไม่ใช้อินเทอร์เน็ต และไม่บันทึกรหัสออฟไลน์ลงในเครื่อง
      </p>
    </div>
  </section>

  <!-- RESULT -->
  <section id="viewResult" class="card hide">
    <div class="row between">
      <h2 style="margin:0;font-size:20px;">สรุปผลการทำข้อสอบออฟไลน์ (ปลดล็อกโดยผู้ปกครอง/ครูแล้ว)</h2>
      <button class="btn" onclick="lockAndReturnHome()">🔒 ล็อกเฉลยและกลับหน้าหลัก</button>
    </div>
    <div class="grid" style="margin-top:14px;">
      <div class="stat-box"><div class="muted">คะแนนที่ได้</div><div class="stat-val mono" id="resScore">0/0</div></div>
      <div class="stat-box"><div class="muted">ความแม่นยำ</div><div class="stat-val mono" id="resAcc">0%</div></div>
      <div class="stat-box"><div class="muted">เวลาที่ใช้</div><div class="stat-val mono" id="resTime">00:00</div></div>
    </div>
    <div class="row" style="margin-top:16px;">
      <button class="btn btn-primary" onclick="lockAndReturnHome()">ทำชุดใหม่ (ล็อกเฉลยกลับ)</button>
      <button class="btn btn-ok" onclick="exportOfflineResultsJson()">ส่งออกผลสอบเป็นไฟล์ (.json)</button>
    </div>
    <div id="resReviewList" style="margin-top:16px;"></div>
  </section>

  <!-- HISTORY -->
  <section id="viewHistory" class="card hide">
    <div class="row between">
      <h2 style="margin:0;font-size:18px;">ประวัติผลสอบออฟไลน์ในเครื่องนี้</h2>
      <button class="btn btn-ok" onclick="exportOfflineResultsJson()">ส่งออกผลสอบทั้งหมด (.json)</button>
    </div>
    <div id="histTableWrap"></div>
  </section>
</div>

<script>
const PACK = ${embeddedData};
PACK.questions = [];
PACK.subjectLabels = {};
let packUnlocked = false;
${decryptorScript}
const STORE_HIST_KEY = 'smart_m1_portable_hist_' + PACK.packId;
const STORE_WRONG_KEY = 'smart_m1_portable_wrong_' + PACK.packId;
const LETTERS = ['ก', 'ข', 'ค', 'ง'];

let activeSession = null;
let timerHandle = null;
let penColor = '#0F4C81';
let wrongPinStreak = 0;
let pinCooldownUntil = 0;

function loadJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || '') || fallback; } catch { return fallback; }
}
function saveJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function fmtSec(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function initGate() {
  document.getElementById('packSubtitle').textContent =
    'รหัสชุด ' + PACK.packId + ' · บรรจุ ' + PACK.totalQuestions.toLocaleString() + ' ข้อ (เข้ารหัสทั้งชุด) · เข้ารหัสโดย ' + PACK.lockedBy;
  document.getElementById('gateSummary').textContent =
    'ไฟล์นี้บรรจุข้อสอบ ' + PACK.totalQuestions.toLocaleString() + ' ข้อแบบเข้ารหัสทั้งชุด กรุณาใส่รหัสออฟไลน์ของแอดมินก่อนเริ่มทำข้อสอบ';
  const hintEl = document.getElementById('gateHintLine');
  if (PACK.pinHint) {
    hintEl.textContent = 'คำช่วยจำรหัสจากผู้ดูแลระบบ: ' + PACK.pinHint;
    hintEl.classList.remove('hide');
  }
  initScratchpad();
  setTimeout(() => document.getElementById('gateInput').focus(), 80);
}

async function unlockPackGate() {
  const errEl = document.getElementById('gateError');
  const btn = document.getElementById('btnGateUnlock');
  const now = Date.now();
  if (now < pinCooldownUntil) {
    errEl.textContent = 'กรอกรหัสผิดหลายครั้ง กรุณารอ ' + Math.ceil((pinCooldownUntil - now) / 1000) + ' วินาทีแล้วลองใหม่อีกครั้ง';
    errEl.classList.remove('hide');
    return;
  }
  const code = document.getElementById('gateInput').value;
  errEl.classList.add('hide');
  btn.disabled = true;
  btn.textContent = 'กำลังตรวจสอบรหัสและถอดรหัสชุดข้อสอบ...';
  try {
    const payload = await decryptVaultOffline(PACK.encryptedQuestions, code);
    if (!payload || !Array.isArray(payload.questions) || payload.questions.length === 0) {
      throw new Error('ชุดข้อสอบเข้ารหัสไม่สมบูรณ์ กรุณาสร้างไฟล์ใหม่');
    }
    PACK.questions = payload.questions;
    PACK.subjectLabels = payload.subjectLabels || {};
    packUnlocked = true;
    wrongPinStreak = 0;
    document.getElementById('gateInput').value = '';
    init();
    switchView('viewHome');
  } catch (err) {
    wrongPinStreak += 1;
    if (wrongPinStreak >= 3) pinCooldownUntil = Date.now() + Math.min(15000, wrongPinStreak * 2000);
    errEl.textContent = (err && err.message) ? err.message : 'รหัสออฟไลน์ไม่ถูกต้อง';
    errEl.classList.remove('hide');
  } finally {
    btn.disabled = false;
    btn.textContent = 'ปลดล็อกและเริ่มใช้งานออฟไลน์';
  }
}

function init() {
  document.getElementById('packSubtitle').textContent =
    'รหัสชุด ' + PACK.packId + ' · บรรจุ ' + PACK.questions.length.toLocaleString() + ' ข้อ · เข้ารหัสโดย ' + PACK.lockedBy;

  const sel = document.getElementById('selSubject');
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'รวมทุกวิชา (' + PACK.questions.length + ' ข้อ)';
  sel.appendChild(allOpt);

  const counts = {};
  PACK.questions.forEach(q => { counts[q.s] = (counts[q.s] || 0) + 1; });
  Object.keys(PACK.subjectLabels).forEach(k => {
    if (counts[k]) {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = PACK.subjectLabels[k] + ' (' + counts[k] + ' ข้อ)';
      sel.appendChild(opt);
    }
  });

  sel.addEventListener('change', updateFilterStats);
  document.getElementById('selGrade').addEventListener('change', updateFilterStats);
  updateFilterStats();
  refreshBadges();
  initScratchpad();
}

function getFilteredPool() {
  const s = document.getElementById('selSubject').value;
  const g = document.getElementById('selGrade').value;
  return PACK.questions.filter(q => (s === 'all' || q.s === s) && (g === 'all' || q.g === g));
}

function updateFilterStats() {
  const pool = getFilteredPool();
  document.getElementById('availableHint').textContent = 'พบข้อสอบที่ตรงเงื่อนไข ' + pool.length.toLocaleString() + ' ข้อ';
}

function refreshBadges() {
  const hist = loadJson(STORE_HIST_KEY, []);
  const wrong = loadJson(STORE_WRONG_KEY, []);
  document.getElementById('histCount').textContent = String(hist.length);
  document.getElementById('wrongCount').textContent = String(wrong.length);
  document.getElementById('btnWrongRetest').disabled = wrong.length === 0;
}

function switchView(id) {
  ['viewGate', 'viewHome', 'viewRunner', 'viewPinGate', 'viewResult', 'viewHistory'].forEach(v => {
    document.getElementById(v).classList.toggle('hide', v !== id);
  });
}

function showHome() {
  if (!packUnlocked) { switchView('viewGate'); return; }
  stopTimer();
  document.getElementById('resReviewList').innerHTML = '';
  refreshBadges();
  switchView('viewHome');
}

function lockAndReturnHome() {
  activeSession = null;
  document.getElementById('pinInput').value = '';
  document.getElementById('resReviewList').innerHTML = '';
  showHome();
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function startSession(customPool, customTitle) {
  const pool = customPool || getFilteredPool();
  if (!pool.length) return;
  const count = Math.min(pool.length, parseInt(document.getElementById('selCount').value, 10) || 20);
  const picked = shuffle(pool).slice(0, count).map(q => {
    const perm = shuffle([0, 1, 2, 3]);
    return {
      ...q,
      o: perm.map(idx => q.o[idx]),
      perm,
    };
  });
  activeSession = {
    title: customTitle || ('ชุดออฟไลน์ ' + (PACK.subjectLabels[document.getElementById('selSubject').value] || 'รวมทุกวิชา') + ' (' + picked.length + ' ข้อ)'),
    questions: picked,
    answers: new Array(picked.length).fill(null),
    idx: 0,
    sec: 0,
  };
  startTimer();
  switchView('viewRunner');
  renderQuestion();
}

function startWrongRetest() {
  const wrongIds = new Set(loadJson(STORE_WRONG_KEY, []));
  const pool = PACK.questions.filter(q => wrongIds.has(q.id));
  if (pool.length) startSession(pool, 'ซ่อมข้อที่เคยทำผิด (' + pool.length + ' ข้อ)');
}

function startTimer() {
  stopTimer();
  timerHandle = setInterval(() => {
    if (!activeSession) return;
    activeSession.sec += 1;
    document.getElementById('runTimer').textContent = fmtSec(activeSession.sec);
  }, 1000);
}
function stopTimer() { if (timerHandle) { clearInterval(timerHandle); timerHandle = null; } }

function appendMathText(target, rawText) {
  const UNI = {'½':'1/2','⅓':'1/3','⅔':'2/3','¼':'1/4','¾':'3/4','⅕':'1/5','⅖':'2/5','⅗':'3/5','⅘':'4/5','⅙':'1/6','⅚':'5/6','⅛':'1/8','⅜':'3/8','⅝':'5/8','⅞':'7/8'};
  const text = String(rawText || '').replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (c) => UNI[c] || c);
  const re = /(?<![\\d.A-Za-zก-๛/])(\\d{1,3})\\s+(\\d{1,3})\\/(\\d{1,3})(?![\\d/])|(?<![\\d.A-Za-zก-๛/])(\\d{1,3})\\/(\\d{1,3})(?![\\d/])/g;
  const skipPrefix = /(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|เวอร์ชัน|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่|ป\\.|ม\\.)\\s*$/i;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const full = m[0], whole = m[1], num = m[2] || m[4], den = m[3] || m[5];
    const before = text.slice(Math.max(0, m.index - 18), m.index);
    if (skipPrefix.test(before)) continue;
    if (whole && Number(num) >= Number(den)) continue;
    if (Number(den) === 0) continue;
    if (m.index > last) target.appendChild(document.createTextNode(text.slice(last, m.index)));
    if (whole) target.appendChild(document.createTextNode(whole));
    const frac = document.createElement('span');
    frac.className = 'frac';
    const top = document.createElement('span');
    top.className = 'num';
    top.textContent = num;
    const bot = document.createElement('span');
    bot.className = 'den';
    bot.textContent = den;
    frac.appendChild(top);
    frac.appendChild(bot);
    target.appendChild(frac);
    last = m.index + full.length;
  }
  if (last < text.length) target.appendChild(document.createTextNode(text.slice(last)));
}

function renderQuestion() {
  if (!activeSession) return;
  const q = activeSession.questions[activeSession.idx];
  const ans = activeSession.answers[activeSession.idx];

  document.getElementById('runStep').textContent = 'ข้อ ' + (activeSession.idx + 1) + ' / ' + activeSession.questions.length;
  document.getElementById('runMeta').textContent = (PACK.subjectLabels[q.s] || q.s) + ' · ' + q.g + ' · ' + q.t;
  document.getElementById('runBar').style.width = Math.round(((activeSession.idx + 1) / activeSession.questions.length) * 100) + '%';
  const qPromptEl = document.getElementById('qPrompt');
  qPromptEl.textContent = '';
  appendMathText(qPromptEl, q.q);

  const answeredCount = activeSession.answers.filter(a => a !== null).length;
  document.getElementById('runAnsweredHint').textContent = 'ตอบแล้ว ' + answeredCount + ' / ' + activeSession.questions.length + ' ข้อ';

  const box = document.getElementById('qChoices');
  box.innerHTML = '';
  q.o.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice' + (i === ans ? ' selected' : '');
    const letter = document.createElement('span');
    letter.className = 'letter';
    letter.textContent = LETTERS[i] || String(i + 1);
    const label = document.createElement('span');
    appendMathText(label, opt);
    btn.appendChild(letter);
    btn.appendChild(label);
    btn.onclick = () => {
      activeSession.answers[activeSession.idx] = i;
      renderQuestion();
    };
    box.appendChild(btn);
  });

  document.getElementById('btnPrev').disabled = activeSession.idx === 0;
  document.getElementById('btnNext').textContent =
    activeSession.idx === activeSession.questions.length - 1 ? 'ส่งข้อสอบเพื่อรอตรวจผล' : 'ข้อถัดไป →';
}

function prevQuestion() { if (activeSession && activeSession.idx > 0) { activeSession.idx--; clearScratch(); renderQuestion(); } }
function nextQuestion() {
  if (!activeSession) return;
  if (activeSession.idx < activeSession.questions.length - 1) {
    activeSession.idx++;
    clearScratch();
    renderQuestion();
  } else {
    submitForPinUnlock();
  }
}

function submitForPinUnlock() {
  if (!activeSession) return;
  stopTimer();
  const answered = activeSession.answers.filter(a => a !== null).length;
  document.getElementById('pinGateSummary').textContent =
    activeSession.title + ' · ตอบแล้ว ' + answered + ' / ' + activeSession.questions.length + ' ข้อ · ใช้เวลา ' + fmtSec(activeSession.sec) + ' นาที';
  const hintEl = document.getElementById('pinHintLine');
  if (PACK.pinHint) {
    hintEl.textContent = 'คำช่วยจำรหัสจากผู้ดูแลระบบ: ' + PACK.pinHint;
    hintEl.classList.remove('hide');
  } else {
    hintEl.classList.add('hide');
  }
  document.getElementById('pinInput').value = '';
  document.getElementById('pinError').classList.add('hide');
  switchView('viewPinGate');
  setTimeout(() => document.getElementById('pinInput').focus(), 80);
}

async function unlockAndGradeOffline() {
  if (!activeSession) return;
  const errEl = document.getElementById('pinError');
  const btn = document.getElementById('btnUnlock');
  const now = Date.now();
  if (now < pinCooldownUntil) {
    const waitSec = Math.ceil((pinCooldownUntil - now) / 1000);
    errEl.textContent = 'กรอกรหัสผิดหลายครั้ง กรุณารอ ' + waitSec + ' วินาทีแล้วลองใหม่อีกครั้ง';
    errEl.classList.remove('hide');
    return;
  }

  const pin = document.getElementById('pinInput').value;
  errEl.classList.add('hide');
  btn.disabled = true;
  btn.textContent = 'กำลังตรวจสอบรหัสและถอดรหัสเฉลย...';

  try {
    const answerMap = await decryptVaultOffline(PACK.vault, pin);
    wrongPinStreak = 0;
    document.getElementById('pinInput').value = '';
    gradeAndShowResults(answerMap);
  } catch (err) {
    wrongPinStreak += 1;
    if (wrongPinStreak >= 3) {
      pinCooldownUntil = Date.now() + Math.min(15000, wrongPinStreak * 2000);
    }
    errEl.textContent = (err && err.message) ? err.message : 'รหัสปลดล็อกไม่ถูกต้อง';
    errEl.classList.remove('hide');
  } finally {
    btn.disabled = false;
    btn.textContent = 'ปลดล็อกตรวจคะแนนและดูเฉลยทันที (ออฟไลน์)';
  }
}

function gradeAndShowResults(answerMap) {
  let score = 0;
  const wrongSet = new Set(loadJson(STORE_WRONG_KEY, []));
  const details = activeSession.questions.map((q, i) => {
    const picked = activeSession.answers[i];
    const entry = answerMap[q.id] || { correctIndex: 0, explanation: '' };
    const correctDisplayIdx = Array.isArray(q.perm) ? Math.max(0, q.perm.indexOf(entry.correctIndex)) : entry.correctIndex;
    const ok = picked === correctDisplayIdx;
    if (ok) { score++; wrongSet.delete(q.id); }
    else { wrongSet.add(q.id); }
    return { q, picked, ok, correctDisplayIdx, explanation: entry.explanation || '' };
  });
  saveJson(STORE_WRONG_KEY, Array.from(wrongSet));

  const total = activeSession.questions.length;
  const acc = total ? Math.round((score / total) * 100) : 0;
  const hist = loadJson(STORE_HIST_KEY, []);
  hist.unshift({
    id: 'OFF-' + Date.now(),
    title: activeSession.title,
    score, total, acc,
    sec: activeSession.sec,
    completedAt: new Date().toISOString(),
  });
  saveJson(STORE_HIST_KEY, hist.slice(0, 100));
  refreshBadges();

  document.getElementById('resScore').textContent = score + ' / ' + total;
  document.getElementById('resAcc').textContent = acc + '%';
  document.getElementById('resTime').textContent = fmtSec(activeSession.sec);

  const list = document.getElementById('resReviewList');
  list.innerHTML = '';
  details.forEach((d, idx) => {
    const div = document.createElement('div');
    div.style.cssText = 'border:1px solid #E2E8F0;border-radius:12px;padding:12px 14px;margin-top:10px;background:' + (d.ok ? '#F0FDF4' : '#FEF2F2');
    const h = document.createElement('div');
    h.style.fontWeight = '700';
    appendMathText(h, (idx + 1) + '. ' + (d.ok ? '[ถูก] ' : '[ผิด] ') + d.q.q);
    const p1 = document.createElement('div');
    p1.className = 'muted';
    p1.style.marginTop = '4px';
    appendMathText(p1, 'ตอบ: ' + (d.picked !== null ? LETTERS[d.picked] + '. ' + d.q.o[d.picked] : 'ไม่ได้ตอบ') + ' | เฉลย: ' + LETTERS[d.correctDisplayIdx] + '. ' + d.q.o[d.correctDisplayIdx]);
    const p2 = document.createElement('div');
    p2.style.cssText = 'font-size:13px;margin-top:6px;color:#1E293B;';
    appendMathText(p2, 'คำอธิบาย: ' + (d.explanation || '-'));
    div.appendChild(h); div.appendChild(p1); div.appendChild(p2);
    list.appendChild(div);
  });

  switchView('viewResult');
}

function showHistory() {
  if (!packUnlocked) { switchView('viewGate'); return; }
  stopTimer();
  const hist = loadJson(STORE_HIST_KEY, []);
  const wrap = document.getElementById('histTableWrap');
  wrap.textContent = '';
  if (!hist.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.style.marginTop = '12px';
    p.textContent = 'ยังไม่มีประวัติการทำข้อสอบออฟไลน์ในเครื่องนี้';
    wrap.appendChild(p);
  } else {
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    ['วันเวลา', 'ชุดข้อสอบ', 'คะแนน', 'ความแม่นยำ', 'เวลา'].forEach(label => {
      const th = document.createElement('th');
      th.textContent = label;
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    hist.forEach(h => {
      const tr = document.createElement('tr');
      const cells = [
        { text: new Date(h.completedAt).toLocaleString('th-TH'), mono: false, bold: false },
        { text: String(h.title || ''), mono: false, bold: false },
        { text: h.score + '/' + h.total, mono: true, bold: true },
        { text: h.acc + '%', mono: true, bold: false },
        { text: fmtSec(h.sec), mono: true, bold: false },
      ];
      cells.forEach(c => {
        const td = document.createElement('td');
        if (c.mono) td.className = 'mono';
        if (c.bold) {
          const b = document.createElement('b');
          b.textContent = c.text;
          td.appendChild(b);
        } else {
          td.textContent = c.text;
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';
    scroll.appendChild(table);
    wrap.appendChild(scroll);
  }
  switchView('viewHistory');
}

function exportOfflineResultsJson() {
  const payload = {
    packId: PACK.packId,
    exportedAt: new Date().toISOString(),
    history: loadJson(STORE_HIST_KEY, []),
    wrongQuestionIds: loadJson(STORE_WRONG_KEY, []),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'SmartM1-Offline-Results-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
}

function toggleScratchpad() { document.getElementById('scratchWrap').classList.toggle('hide'); }
function setPenColor(c) { penColor = c; }
function clearScratch() {
  const cv = document.getElementById('scratchCanvas');
  if (cv) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
}
function initScratchpad() {
  const cv = document.getElementById('scratchCanvas');
  const ctx = cv.getContext('2d');
  let drawing = false;
  function getPos(e) {
    const r = cv.getBoundingClientRect();
    const pt = e.touches ? e.touches[0] : e;
    return { x: (pt.clientX - r.left) * (cv.width / r.width), y: (pt.clientY - r.top) * (cv.height / r.height) };
  }
  const start = (e) => { drawing = true; const p = getPos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); e.preventDefault(); };
  const move = (e) => { if (!drawing) return; const p = getPos(e); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.strokeStyle = penColor; ctx.lineTo(p.x, p.y); ctx.stroke(); e.preventDefault(); };
  const end = () => { drawing = false; };
  cv.addEventListener('mousedown', start); cv.addEventListener('mousemove', move); window.addEventListener('mouseup', end);
  cv.addEventListener('touchstart', start, { passive: false }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', end);
}

initGate();
</script>
</body>
</html>`;
}
