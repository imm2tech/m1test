import { Question, SUBJECT_MAP } from '../types/exam';
import { OfflinePackMeta } from './offlinePackStore';

interface CompactPortableQuestion {
  id: string;
  c: string; // code
  s: string; // subject
  g: string; // grade
  t: string; // topic
  q: string; // question text
  o: [string, string, string, string]; // choices
  a: number; // correctIndex
  h: string; // hint
  e: string; // explanation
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
 * Works immediately on any laptop, Chromebook, Android phone, or iPad via double-click
 * with ZERO internet connection, ZERO CDN calls, and built-in interactive scratchpad + wrong book.
 */
export function buildPortableOfflineHtml(params: {
  meta: Pick<OfflinePackMeta, 'packId' | 'createdAt' | 'preset' | 'totalQuestions'>;
  questions: Question[];
  studentName?: string;
}): string {
  const compact: CompactPortableQuestion[] = params.questions.map((q) => ({
    id: q.id,
    c: q.code,
    s: q.subject,
    g: q.gradeLevel ?? 'P6',
    t: q.topic,
    q: q.question,
    o: q.choices,
    a: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
    h: q.hint || '',
    e: q.explanation || '',
  }));

  const subjectLabels: Record<string, string> = {};
  for (const [k, v] of Object.entries(SUBJECT_MAP)) {
    subjectLabels[k] = v.nameTh;
  }

  const embeddedData = escapeJsonForInlineScript({
    packId: params.meta.packId,
    createdAt: params.meta.createdAt,
    studentName: params.studentName || 'นักเรียน Pack & Go',
    subjectLabels,
    questions: compact,
  });

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>SMART M.1 EXAM MASTER — Offline Pack &amp; Go (${compact.length} ข้อ)</title>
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
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 20px;
    margin-top: 16px;
  }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
  label { display: block; font-size: 12px; font-weight: 700; color: #334155; margin-bottom: 6px; }
  select, input[type="text"] {
    width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid #CBD5E1;
    font-size: 14px; background: #fff; color: var(--text);
  }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 44px; padding: 10px 18px; border-radius: 10px; border: 1px solid var(--border);
    background: #fff; color: var(--text); font-size: 14px; font-weight: 700; cursor: pointer;
  }
  .btn:hover { background: #F1F5F9; }
  .btn-primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn-primary:hover { background: var(--brand-dark); }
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
  .choice.correct { border-color: var(--ok); background: var(--ok-bg); color: #064E3B; font-weight: 700; }
  .choice.wrong { border-color: var(--err); background: var(--err-bg); color: #7F1D1D; }
  .letter {
    width: 28px; height: 28px; border-radius: 8px; border: 1px solid #CBD5E1;
    display: inline-flex; align-items: center; justify-content: center; font-weight: 700; flex-shrink: 0;
  }
  .box-hint { background: var(--amber-bg); border: 1px solid #FDE68A; color: #78350F; padding: 12px 14px; border-radius: 10px; font-size: 13px; margin-top: 12px; }
  .box-exp { background: var(--ok-bg); border: 1px solid #A7F3D0; color: #064E3B; padding: 14px 16px; border-radius: 12px; font-size: 14px; margin-top: 14px; }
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
</style>
</head>
<body>
<div class="wrap">
  <div class="topbar">
    <div>
      <h1>SMART M.1 EXAM MASTER — Offline Pack &amp; Go</h1>
      <p id="packSubtitle">พร้อมใช้งาน 100% แบบไม่ต้องใช้อินเทอร์เน็ต</p>
    </div>
    <div class="row">
      <button class="btn" id="btnHome" onclick="showHome()">หน้าหลักชุดข้อสอบ</button>
      <button class="btn" id="btnHistory" onclick="showHistory()">ประวัติผลสอบ (<span id="histCount">0</span>)</button>
    </div>
  </div>

  <!-- HOME / CONFIG -->
  <section id="viewHome" class="card">
    <h2 style="margin:0 0 6px;font-size:18px;">ตั้งค่าชุดฝึกสอบออฟไลน์ (ใช้งานได้ทันทีแม้ไม่มีอินเทอร์เน็ต)</h2>
    <p class="muted" style="margin:0 0 16px;">ไฟล์นี้บรรจุคลังข้อสอบ เฉลยละเอียด คำใบ้ และกระดาษทดไว้ในตัวเรียบร้อยแล้ว ข้อมูลคะแนนจะบันทึกอัตโนมัติในเบราว์เซอร์เครื่องนี้</p>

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
        <label for="selMode">รูปแบบการทำข้อสอบ</label>
        <select id="selMode">
          <option value="practice">โหมดฝึกฝน (ตรวจและดูเฉลยทีละข้อ)</option>
          <option value="exam">โหมดจำลองสอบจริง (ตรวจรวมเมื่อส่งข้อสอบ)</option>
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
        <button class="btn btn-warn" onclick="finishSession()">ส่งข้อสอบ</button>
      </div>
    </div>
    <div class="progress"><div id="runBar" style="width:0%"></div></div>

    <div class="q-prompt" id="qPrompt"></div>
    <div class="choices" id="qChoices"></div>

    <div id="hintBox" class="box-hint hide"></div>
    <div id="expBox" class="box-exp hide"></div>

    <div class="row between" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);">
      <div class="row">
        <button class="btn" onclick="showHint()">ดูคำใบ้</button>
        <button class="btn" onclick="prevQuestion()" id="btnPrev">← ข้อก่อนหน้า</button>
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

  <!-- RESULT -->
  <section id="viewResult" class="card hide">
    <h2 style="margin:0 0 12px;font-size:20px;">สรุปผลการทำข้อสอบออฟไลน์</h2>
    <div class="grid">
      <div class="stat-box"><div class="muted">คะแนนที่ได้</div><div class="stat-val mono" id="resScore">0/0</div></div>
      <div class="stat-box"><div class="muted">ความแม่นยำ</div><div class="stat-val mono" id="resAcc">0%</div></div>
      <div class="stat-box"><div class="muted">เวลาที่ใช้</div><div class="stat-val mono" id="resTime">00:00</div></div>
    </div>
    <div class="row" style="margin-top:16px;">
      <button class="btn btn-primary" onclick="showHome()">ทำชุดใหม่</button>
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
const STORE_HIST_KEY = 'smart_m1_portable_hist_' + PACK.packId;
const STORE_WRONG_KEY = 'smart_m1_portable_wrong_' + PACK.packId;
const LETTERS = ['ก', 'ข', 'ค', 'ง'];

let activeSession = null;
let timerHandle = null;
let penColor = '#0F4C81';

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

function init() {
  document.getElementById('packSubtitle').textContent =
    'รหัสชุด ' + PACK.packId + ' · บรรจุ ' + PACK.questions.length.toLocaleString() + ' ข้อ · ใช้งานได้ทันทีแม้อยู่ในที่ไม่มีอินเทอร์เน็ต';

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
  ['viewHome', 'viewRunner', 'viewResult', 'viewHistory'].forEach(v => {
    document.getElementById(v).classList.toggle('hide', v !== id);
  });
}

function showHome() {
  stopTimer();
  refreshBadges();
  switchView('viewHome');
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
  const mode = document.getElementById('selMode').value;
  const picked = shuffle(pool).slice(0, count);
  activeSession = {
    title: customTitle || ('ชุดออฟไลน์ ' + (PACK.subjectLabels[document.getElementById('selSubject').value] || 'รวมทุกวิชา') + ' (' + picked.length + ' ข้อ)'),
    mode,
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

function renderQuestion() {
  if (!activeSession) return;
  const q = activeSession.questions[activeSession.idx];
  const ans = activeSession.answers[activeSession.idx];
  const revealed = activeSession.mode === 'practice' && ans !== null;

  document.getElementById('runStep').textContent = 'ข้อ ' + (activeSession.idx + 1) + ' / ' + activeSession.questions.length;
  document.getElementById('runMeta').textContent = (PACK.subjectLabels[q.s] || q.s) + ' · ' + q.g + ' · ' + q.t;
  document.getElementById('runBar').style.width = Math.round(((activeSession.idx + 1) / activeSession.questions.length) * 100) + '%';
  document.getElementById('qPrompt').textContent = q.q;

  const box = document.getElementById('qChoices');
  box.innerHTML = '';
  q.o.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice';
    if (revealed) {
      if (i === q.a) btn.classList.add('correct');
      else if (i === ans) btn.classList.add('wrong');
      btn.disabled = true;
    } else if (i === ans) {
      btn.classList.add('selected');
    }
    const letter = document.createElement('span');
    letter.className = 'letter';
    letter.textContent = LETTERS[i] || String(i + 1);
    const label = document.createElement('span');
    label.textContent = opt;
    btn.appendChild(letter);
    btn.appendChild(label);
    btn.onclick = () => {
      activeSession.answers[activeSession.idx] = i;
      renderQuestion();
    };
    box.appendChild(btn);
  });

  document.getElementById('hintBox').classList.add('hide');
  const expBox = document.getElementById('expBox');
  if (revealed) {
    expBox.classList.remove('hide');
    expBox.textContent = (ans === q.a ? 'ถูกต้อง! ' : 'ยังไม่ถูก (คำตอบคือ ' + LETTERS[q.a] + ') — ') + (q.e || 'ไม่มีคำอธิบายเพิ่มเติม');
  } else {
    expBox.classList.add('hide');
  }

  document.getElementById('btnPrev').disabled = activeSession.idx === 0;
  document.getElementById('btnNext').textContent =
    activeSession.idx === activeSession.questions.length - 1 ? 'ส่งข้อสอบและดูผล' : 'ข้อถัดไป →';
}

function showHint() {
  if (!activeSession) return;
  const q = activeSession.questions[activeSession.idx];
  const hb = document.getElementById('hintBox');
  hb.textContent = 'คำใบ้: ' + (q.h || 'ลองวิเคราะห์เงื่อนไขสำคัญในโจทย์ทีละขั้น');
  hb.classList.remove('hide');
}
function prevQuestion() { if (activeSession && activeSession.idx > 0) { activeSession.idx--; clearScratch(); renderQuestion(); } }
function nextQuestion() {
  if (!activeSession) return;
  if (activeSession.idx < activeSession.questions.length - 1) {
    activeSession.idx++;
    clearScratch();
    renderQuestion();
  } else {
    finishSession();
  }
}

function finishSession() {
  if (!activeSession) return;
  stopTimer();
  let score = 0;
  const wrongSet = new Set(loadJson(STORE_WRONG_KEY, []));
  const details = activeSession.questions.map((q, i) => {
    const picked = activeSession.answers[i];
    const ok = picked === q.a;
    if (ok) { score++; wrongSet.delete(q.id); }
    else { wrongSet.add(q.id); }
    return { q, picked, ok };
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
    h.textContent = (idx + 1) + '. ' + (d.ok ? '[ถูก] ' : '[ผิด] ') + d.q.q;
    const p1 = document.createElement('div');
    p1.className = 'muted';
    p1.style.marginTop = '4px';
    p1.textContent = 'ตอบ: ' + (d.picked !== null ? LETTERS[d.picked] + '. ' + d.q.o[d.picked] : 'ไม่ได้ตอบ') + ' | เฉลย: ' + LETTERS[d.q.a] + '. ' + d.q.o[d.q.a];
    const p2 = document.createElement('div');
    p2.style.cssText = 'font-size:13px;margin-top:6px;color:#1E293B;';
    p2.textContent = 'คำอธิบาย: ' + (d.q.e || '-');
    div.appendChild(h); div.appendChild(p1); div.appendChild(p2);
    list.appendChild(div);
  });

  switchView('viewResult');
}

function showHistory() {
  stopTimer();
  const hist = loadJson(STORE_HIST_KEY, []);
  const wrap = document.getElementById('histTableWrap');
  if (!hist.length) {
    wrap.innerHTML = '<p class="muted" style="margin-top:12px;">ยังไม่มีประวัติการทำข้อสอบออฟไลน์ในเครื่องนี้</p>';
  } else {
    let html = '<table><thead><tr><th>วันเวลา</th><th>ชุดข้อสอบ</th><th>คะแนน</th><th>ความแม่นยำ</th><th>เวลา</th></tr></thead><tbody>';
    hist.forEach(h => {
      const dt = new Date(h.completedAt).toLocaleString('th-TH');
      html += '<tr><td>' + dt + '</td><td>' + h.title.replace(/</g, '&lt;') + '</td><td class="mono"><b>' + h.score + '/' + h.total + '</b></td><td class="mono">' + h.acc + '%</td><td class="mono">' + fmtSec(h.sec) + '</td></tr>';
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;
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

init();
</script>
</body>
</html>`;
}
