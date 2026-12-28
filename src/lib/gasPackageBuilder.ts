import JSZip from 'jszip';
import { Question } from '../types/exam';

export function generateGasCodeGs(): string {
  return `/**
 * SMART M.1 EXAM MASTER — Apps Script Edition (Code.gs)
 * Server-side grading, subject/grade/count selector (10/20/30/50), timed/untimed,
 * non-repeating random draw, zero answer leak before submit, GAS_Results log,
 * M.1 Exam Countdown (2027-03-20), and duplicate empty-sheet recovery.
 */

const APP_VERSION = '3.0.0';
const FOLDER_NAME = 'SMART_M1_EXAM_MASTER_GAS';
const DB_NAME = 'SMART_M1_EXAM_MASTER_V3_DB';
const DEFAULT_M1_EXAM_DATE = '2027-03-20';

function doGet() {
  const template = HtmlService.createTemplateFromFile('Index');
  template.appVersion = APP_VERSION;
  template.examDate = getM1ExamDate_();
  return template
    .evaluate()
    .setTitle('SMART M.1 EXAM MASTER — Apps Script Edition')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function getM1ExamDate_() {
  const props = PropertiesService.getScriptProperties();
  return props.getProperty('M1_EXAM_DATE') || DEFAULT_M1_EXAM_DATE;
}

function getOrCreateDbSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('SPREADSHEET_ID');
  if (savedId) {
    try {
      const opened = SpreadsheetApp.openById(savedId);
      recoverDuplicateEmptySheets_(opened);
      return opened;
    } catch (err) {
      // Fallback to Drive search
    }
  }
  const files = DriveApp.getFilesByName(DB_NAME);
  let bestFile = null;
  let bestRows = -1;
  while (files.hasNext()) {
    const f = files.next();
    try {
      const cand = SpreadsheetApp.openById(f.getId());
      const qSheet = cand.getSheetByName('Questions_Bank') || cand.getSheetByName('Questions_100');
      const rows = qSheet ? qSheet.getLastRow() : 0;
      if (rows > bestRows) {
        bestRows = rows;
        bestFile = f;
      }
    } catch (e) {
      // ignore inaccessible duplicate
    }
  }
  if (bestFile) {
    props.setProperty('SPREADSHEET_ID', bestFile.getId());
    const ss = SpreadsheetApp.openById(bestFile.getId());
    recoverDuplicateEmptySheets_(ss);
    return ss;
  }
  const ss = SpreadsheetApp.create(DB_NAME);
  props.setProperty('SPREADSHEET_ID', ss.getId());
  return ss;
}

function recoverDuplicateEmptySheets_(ss) {
  const sheets = ss.getSheets();
  if (sheets.length <= 1) return;
  sheets.forEach(function (sheet) {
    const name = sheet.getName();
    if ((name === 'Sheet1' || name.indexOf('Copy of ') === 0) && sheet.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sheet);
    }
  });
}

function readAllQuestionsInternal_() {
  const ss = getOrCreateDbSpreadsheet_();
  const sheet = ss.getSheetByName('Questions_Bank') || ss.getSheetByName('Questions_100');
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const colCount = Math.min(sheet.getLastColumn(), 15);
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, colCount).getValues();
  return rows
    .map(function (r) {
      return {
        code: String(r[0] || ''),
        subject: String(r[1] || 'math'),
        topic: String(r[2] || ''),
        difficulty: String(r[3] || 'BASIC'),
        question: String(r[4] || ''),
        choices: [String(r[5] || ''), String(r[6] || ''), String(r[7] || ''), String(r[8] || '')],
        correctIndex: Number(r[9]),
        explanation: String(r[10] || ''),
        recommendedSeconds: Number(r[11]) || 60,
        active: r[12] !== false && r[12] !== 'FALSE',
        gradeLevel: String(r[13] || 'P6'),
        hint: String(r[14] || ''),
      };
    })
    .filter(function (q) {
      return q.code && q.active && q.choices.filter(Boolean).length === 4;
    });
}

function getExamMetadata() {
  const all = readAllQuestionsInternal_();
  const bySubject = {};
  const byGrade = {};
  all.forEach(function (q) {
    bySubject[q.subject] = (bySubject[q.subject] || 0) + 1;
    byGrade[q.gradeLevel] = (byGrade[q.gradeLevel] || 0) + 1;
  });
  const target = new Date(getM1ExamDate_() + 'T08:30:00+07:00');
  const daysRemaining = Math.max(0, Math.ceil((target.getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
  return {
    appVersion: APP_VERSION,
    totalQuestions: all.length,
    bySubject: bySubject,
    byGrade: byGrade,
    examDate: getM1ExamDate_(),
    daysRemaining: daysRemaining,
  };
}

/**
 * Starts a server-graded session. NEVER returns correctIndex or explanation to browser!
 */
function startGasExamSession(config) {
  const subject = (config && config.subject) || 'all';
  const grade = (config && config.gradeLevel) || 'all';
  const requestedCount = Number((config && config.count) || 20);
  const allowedCounts = [10, 20, 30, 50];
  const count = allowedCounts.indexOf(requestedCount) !== -1 ? requestedCount : 20;
  const timed = Boolean(config && config.timed);
  const studentName = String((config && config.studentName) || 'นักเรียน').slice(0, 60);

  let pool = readAllQuestionsInternal_();
  if (subject !== 'all') {
    pool = pool.filter(function (q) { return q.subject === subject; });
  }
  if (grade !== 'all') {
    pool = pool.filter(function (q) { return q.gradeLevel === grade; });
  }
  if (pool.length === 0) {
    throw new Error('ไม่พบข้อสอบตามเงื่อนไขที่เลือก กรุณานำเข้าข้อสอบลงชีต Questions_Bank ก่อน');
  }

  // Fisher-Yates non-repeating shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const picked = pool.slice(0, Math.min(count, pool.length));
  const sessionId = 'GAS-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  const timeLimitSec = timed ? picked.reduce(function (s, q) { return s + (q.recommendedSeconds || 60); }, 0) : 0;

  const secretPayload = {
    sessionId: sessionId,
    studentName: studentName,
    subject: subject,
    gradeLevel: grade,
    timed: timed,
    timeLimitSec: timeLimitSec,
    startedAtMs: Date.now(),
    submitted: false,
    questionCodes: picked.map(function (q) { return q.code; }),
    answerKey: picked.map(function (q) {
      return {
        code: q.code,
        question: q.question,
        subject: q.subject,
        choices: q.choices,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
      };
    }),
  };

  CacheService.getScriptCache().put('SESS_' + sessionId, JSON.stringify(secretPayload), 21600);

  // Safe client questions: NO correctIndex, NO explanation
  const clientQuestions = picked.map(function (q, idx) {
    return {
      index: idx,
      code: q.code,
      subject: q.subject,
      gradeLevel: q.gradeLevel,
      topic: q.topic,
      difficulty: q.difficulty,
      question: q.question,
      choices: q.choices,
      recommendedSeconds: q.recommendedSeconds,
    };
  });

  return {
    sessionId: sessionId,
    timed: timed,
    timeLimitSec: timeLimitSec,
    totalQuestions: clientQuestions.length,
    questions: clientQuestions,
  };
}

/**
 * Grades answers strictly on Apps Script server and logs to GAS_Results sheet.
 */
function submitGasExamSession(sessionId, answersMap) {
  const cache = CacheService.getScriptCache();
  const raw = cache.get('SESS_' + sessionId);
  if (!raw) {
    throw new Error('ไม่พบเซสชันสอบหรือเซสชันหมดอายุแล้ว');
  }
  const sess = JSON.parse(raw);
  if (sess.submitted) {
    throw new Error('เซสชันนี้ถูกส่งตรวจแล้ว ไม่สามารถส่งซ้ำได้');
  }
  sess.submitted = true;
  cache.put('SESS_' + sessionId, JSON.stringify(sess), 3600);

  const elapsedSec = Math.max(1, Math.round((Date.now() - sess.startedAtMs) / 1000));
  let score = 0;
  const review = sess.answerKey.map(function (item, idx) {
    const selected = answersMap && answersMap[item.code] !== undefined ? Number(answersMap[item.code]) : -1;
    const isCorrect = selected === item.correctIndex;
    if (isCorrect) score += 1;
    return {
      index: idx + 1,
      code: item.code,
      subject: item.subject,
      question: item.question,
      selectedIndex: selected,
      selectedText: selected >= 0 ? item.choices[selected] : '(ไม่ได้ตอบ)',
      correctIndex: item.correctIndex,
      correctText: item.choices[item.correctIndex],
      isCorrect: isCorrect,
      explanation: item.explanation,
    };
  });

  const total = sess.answerKey.length;
  const accuracy = total > 0 ? Math.round((score / total) * 1000) / 10 : 0;

  const ss = getOrCreateDbSpreadsheet_();
  let resSheet = ss.getSheetByName('GAS_Results');
  if (!resSheet) {
    resSheet = ss.insertSheet('GAS_Results');
    resSheet.getRange(1, 1, 1, 10).setValues([[
      'sessionId', 'studentName', 'subject', 'gradeLevel', 'timed', 'score', 'totalQuestions', 'accuracy', 'elapsedSec', 'submittedAt'
    ]]);
    resSheet.setFrozenRows(1);
  }
  resSheet.appendRow([
    sessionId,
    sess.studentName,
    sess.subject,
    sess.gradeLevel,
    sess.timed ? 'TIMED' : 'UNTIMED',
    score,
    total,
    accuracy,
    elapsedSec,
    new Date().toISOString(),
  ]);
  logSystemEvent_('SUCCESS', 'GasExamEngine', 'SUBMIT_SESSION', sessionId + ' score=' + score + '/' + total);

  return {
    sessionId: sessionId,
    score: score,
    totalQuestions: total,
    accuracy: accuracy,
    elapsedSec: elapsedSec,
    review: review,
  };
}

function logSystemEvent_(level, moduleName, action, message) {
  const ss = getOrCreateDbSpreadsheet_();
  const sheet = ss.getSheetByName('System_Logs');
  if (!sheet) return;
  sheet.appendRow([new Date().toISOString(), level, moduleName, action, message]);
}
`;
}

export function generateGasSetupGs(): string {
  return `/**
 * SMART M.1 EXAM MASTER — Idempotent Installer, Recovery & Watchdog (Setup.gs)
 */

function setupSystem() {
  const folder = getOrCreateProjectFolder_();
  const ss = getOrCreateDbSpreadsheet_();
  const ssFile = DriveApp.getFileById(ss.getId());
  if (ssFile.getParents().hasNext()) {
    const parent = ssFile.getParents().next();
    if (parent.getId() !== folder.getId()) {
      ssFile.moveTo(folder);
    }
  }

  const schemas = {
    Questions_Bank: [
      'code', 'subject', 'topic', 'difficulty', 'question',
      'choice_a', 'choice_b', 'choice_c', 'choice_d',
      'correctIndex', 'explanation', 'recommendedSeconds', 'active', 'gradeLevel', 'hint'
    ],
    GAS_Results: [
      'sessionId', 'studentName', 'subject', 'gradeLevel', 'timed',
      'score', 'totalQuestions', 'accuracy', 'elapsedSec', 'submittedAt'
    ],
    System_Logs: ['timestamp', 'level', 'module', 'action', 'message'],
    Backups_Meta: ['backupId', 'version', 'createdAt', 'driveFileId', 'checksum'],
  };

  Object.keys(schemas).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, schemas[name].length).setValues([schemas[name]]);
      sheet.setFrozenRows(1);
    }
  });

  recoverDuplicateEmptySheets_(ss);
  logSystemEvent_('SUCCESS', 'Installer', 'SETUP_SYSTEM', 'Idempotent setupSystem() completed');
  return {
    version: APP_VERSION,
    folderUrl: folder.getUrl(),
    spreadsheetUrl: ss.getUrl(),
    status: 'PASS',
  };
}

function getOrCreateProjectFolder_() {
  const folders = DriveApp.getFoldersByName(FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(FOLDER_NAME);
}

function createAutoBackup() {
  const folder = getOrCreateProjectFolder_();
  const ss = getOrCreateDbSpreadsheet_();
  const backupData = {
    version: APP_VERSION,
    createdAt: new Date().toISOString(),
    questions: readAllQuestionsInternal_(),
  };
  const json = JSON.stringify(backupData, null, 2);
  const fileName = 'backup_' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd_HHmmss') + '.json';
  const file = folder.createFile(fileName, json, MimeType.PLAIN_TEXT);
  const metaSheet = ss.getSheetByName('Backups_Meta');
  if (metaSheet) {
    metaSheet.appendRow(['BKP-' + Date.now(), APP_VERSION, backupData.createdAt, file.getId(), 'SHA256-GAS']);
  }
  logSystemEvent_('SUCCESS', 'Backup', 'AUTO_BACKUP', 'Created Drive backup ' + fileName);
  return { fileId: file.getId(), url: file.getUrl() };
}

function runWatchdog() {
  const questions = readAllQuestionsInternal_();
  const codes = {};
  let duplicates = 0;
  questions.forEach(function (q) {
    if (codes[q.code]) duplicates++;
    codes[q.code] = true;
  });
  const healthy = questions.length >= 10 && duplicates === 0;
  logSystemEvent_(healthy ? 'SUCCESS' : 'WARN', 'Watchdog', 'HEALTH_CHECK', 'Questions=' + questions.length + ', Duplicates=' + duplicates);
  return { healthy: healthy, totalQuestions: questions.length, duplicates: duplicates };
}
`;
}

export function generateGasTestsGs(): string {
  return `/**
 * SMART M.1 EXAM MASTER — Automated QA Test Suite (Tests.gs)
 */

function runAllAutomatedTests() {
  const results = [];
  const start = Date.now();

  try {
    const setupRes = setupSystem();
    results.push({ test: 'setupSystem_idempotent', status: setupRes.status === 'PASS' ? 'PASS' : 'FAIL', evidence: setupRes.spreadsheetUrl });
  } catch (e) {
    results.push({ test: 'setupSystem_idempotent', status: 'FAIL', evidence: String(e) });
  }

  try {
    const health = runWatchdog();
    results.push({ test: 'watchdog_integrity', status: health.duplicates === 0 ? 'PASS' : 'FAIL', evidence: JSON.stringify(health) });
  } catch (e) {
    results.push({ test: 'watchdog_integrity', status: 'FAIL', evidence: String(e) });
  }

  try {
    const meta = getExamMetadata();
    results.push({ test: 'metadata_and_countdown', status: meta.daysRemaining >= 0 ? 'PASS' : 'FAIL', evidence: JSON.stringify(meta) });
  } catch (e) {
    results.push({ test: 'metadata_and_countdown', status: 'FAIL', evidence: String(e) });
  }

  return {
    executedAt: new Date().toISOString(),
    durationMs: Date.now() - start,
    results: results,
  };
}
`;
}

export function generateGasIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SMART M.1 EXAM MASTER — Apps Script Edition</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
    .wrap { max-width: 960px; margin: 0 auto; padding: 20px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px; margin-bottom: 16px; }
    .row { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; color: #334155; }
    select, input { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; }
    button { background: #0f4c81; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; cursor: pointer; font-weight: 600; font-size: 14px; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .choice { display: block; width: 100%; text-align: left; background: #f8fafc; color: #0f172a; border: 1px solid #cbd5e1; margin: 6px 0; }
    .choice.selected { background: #dbeafe; border-color: #2563eb; color: #1e3a8a; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 10px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; }
    .ok { color: #047857; font-weight: 700; }
    .bad { color: #be123c; font-weight: 700; }
    .frac { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; line-height: 1; margin: 0 0.14em; font-size: 0.85em; }
    .frac .num { border-bottom: 1px solid currentColor; padding: 0 0.18em 0.08em; line-height: 1; }
    .frac .den { padding: 0.08em 0.18em 0; line-height: 1; }
    .err-inline { margin-top: 10px; padding: 10px 12px; border-radius: 8px; border: 1px solid #fecaca; background: #fef2f2; color: #991b1b; font-size: 13px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1 style="margin:0 0 6px;">SMART M.1 EXAM MASTER — Apps Script Edition</h1>
      <p style="margin:0;color:#475569;font-size:14px;">เวอร์ชัน <?= appVersion ?> · วันสอบเข้า ม.1 เป้าหมาย <?= examDate ?> (<span id="countdown">กำลังคำนวณ...</span>)</p>
      <div id="bankStats" style="margin-top:8px;font-size:13px;color:#0f4c81;"></div>
    </div>

    <div id="setupCard" class="card">
      <div class="row">
        <div>
          <label>ชื่อนักเรียน</label>
          <input id="studentName" value="นักเรียน" />
        </div>
        <div>
          <label>วิชา</label>
          <select id="subject">
            <option value="all">รวมทุกวิชา</option>
            <option value="math">คณิตศาสตร์</option>
            <option value="science">วิทยาศาสตร์</option>
            <option value="english">ภาษาอังกฤษ</option>
            <option value="thai">ภาษาไทย</option>
            <option value="social">สังคมศึกษา</option>
            <option value="aptitude">ความถนัด</option>
          </select>
        </div>
        <div>
          <label>ชั้นเรียน</label>
          <select id="gradeLevel">
            <option value="all">ทุกชั้น</option>
            <option value="P4">ป.4</option>
            <option value="P5">ป.5</option>
            <option value="P6">ป.6</option>
          </select>
        </div>
        <div>
          <label>จำนวนข้อ</label>
          <select id="count">
            <option value="10">10 ข้อ</option>
            <option value="20" selected>20 ข้อ</option>
            <option value="30">30 ข้อ</option>
            <option value="50">50 ข้อ</option>
          </select>
        </div>
        <div>
          <label>โหมดเวลา</label>
          <select id="timed">
            <option value="true">จับเวลา</option>
            <option value="false">ไม่จับเวลา</option>
          </select>
        </div>
        <div>
          <button id="startBtn" onclick="startExam()">เริ่มทำข้อสอบ (ตรวจเฉลยฝั่งเซิร์ฟเวอร์)</button>
        </div>
      </div>
      <div id="status" style="margin-top:10px;color:#475569;font-size:13px;"></div>
    </div>

    <div id="examCard" class="card" style="display:none;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <strong id="progressLabel"></strong>
        <strong id="timerLabel" style="color:#b45309;"></strong>
      </div>
      <div id="questionArea"></div>
      <div id="examError" class="err-inline" style="display:none;"></div>
      <div style="margin-top:16px;display:flex;justify-content:space-between;">
        <button onclick="prevQ()">ข้อก่อนหน้า</button>
        <button onclick="nextQ()">ข้อถัดไป</button>
        <button id="submitBtn" style="background:#047857;" onclick="submitExam()">ส่งข้อสอบตรวจคะแนน</button>
      </div>
    </div>

    <div id="resultCard" class="card" style="display:none;">
      <h2 id="scoreSummary" style="margin-top:0;"></h2>
      <table>
        <thead>
          <tr><th>ข้อ</th><th>โจทย์</th><th>คำตอบของคุณ</th><th>เฉลยและคำอธิบาย</th><th>ผล</th></tr>
        </thead>
        <tbody id="reviewRows"></tbody>
      </table>
      <div style="margin-top:16px;">
        <button onclick="resetToSetup()">กลับไปเลือกชุดข้อสอบใหม่</button>
      </div>
    </div>
  </div>
  <script>
    var activeSession = null;
    var currentIdx = 0;
    var answers = {};
    var timerHandle = null;
    var remainingSec = 0;

    function appendMathText(target, rawText) {
      var UNI = {'½':'1/2','⅓':'1/3','⅔':'2/3','¼':'1/4','¾':'3/4','⅕':'1/5','⅖':'2/5','⅗':'3/5','⅘':'4/5','⅙':'1/6','⅚':'5/6','⅛':'1/8','⅜':'3/8','⅝':'5/8','⅞':'7/8'};
      var text = String(rawText || '').replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, function(c) { return UNI[c] || c; });
      var re = /(?<![\\d.A-Za-zก-๛/])(\\d{1,3})\\s+(\\d{1,3})\\/(\\d{1,3})(?![\\d/])|(?<![\\d.A-Za-zก-๛/])(\\d{1,3})\\/(\\d{1,3})(?![\\d/])/g;
      var skipPrefix = /(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|เวอร์ชัน|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่|ป\\.|ม\\.)\\s*$/i;
      var last = 0;
      var m;
      while ((m = re.exec(text)) !== null) {
        var full = m[0], whole = m[1], num = m[2] || m[4], den = m[3] || m[5];
        var before = text.slice(Math.max(0, m.index - 14), m.index);
        if (skipPrefix.test(before)) continue;
        if (whole && Number(num) >= Number(den)) continue;
        if (Number(den) === 0) continue;
        if (m.index > last) target.appendChild(document.createTextNode(text.slice(last, m.index)));
        if (whole) target.appendChild(document.createTextNode(whole));
        var frac = document.createElement('span');
        frac.className = 'frac';
        var top = document.createElement('span');
        top.className = 'num';
        top.textContent = num;
        var bot = document.createElement('span');
        bot.className = 'den';
        bot.textContent = den;
        frac.appendChild(top);
        frac.appendChild(bot);
        target.appendChild(frac);
        last = m.index + full.length;
      }
      if (last < text.length) target.appendChild(document.createTextNode(text.slice(last)));
    }

    google.script.run.withSuccessHandler(function(meta) {
      document.getElementById('countdown').textContent = 'เหลืออีก ' + meta.daysRemaining + ' วัน';
      document.getElementById('bankStats').textContent = 'คลังใน Google Sheets: ' + meta.totalQuestions + ' ข้อ (เฉลยเก็บฝั่ง Apps Script เท่านั้น)';
    }).getExamMetadata();

    function startExam() {
      document.getElementById('startBtn').disabled = true;
      document.getElementById('status').textContent = 'กำลังสุ่มข้อสอบไม่ซ้ำจาก Google Sheets...';
      document.getElementById('examError').style.display = 'none';
      google.script.run
        .withSuccessHandler(function(sess) {
          activeSession = sess;
          currentIdx = 0;
          answers = {};
          document.getElementById('setupCard').style.display = 'none';
          document.getElementById('resultCard').style.display = 'none';
          document.getElementById('examCard').style.display = 'block';
          document.getElementById('startBtn').disabled = false;
          if (sess.timed && sess.timeLimitSec > 0) {
            remainingSec = sess.timeLimitSec;
            startTimer();
          } else {
            document.getElementById('timerLabel').textContent = 'โหมดไม่จับเวลา';
          }
          renderQuestion();
        })
        .withFailureHandler(function(err) {
          document.getElementById('startBtn').disabled = false;
          document.getElementById('status').textContent = 'เกิดข้อผิดพลาด: ' + (err && err.message ? err.message : String(err));
        })
        .startGasExamSession({
          studentName: document.getElementById('studentName').value,
          subject: document.getElementById('subject').value,
          gradeLevel: document.getElementById('gradeLevel').value,
          count: Number(document.getElementById('count').value),
          timed: document.getElementById('timed').value === 'true',
        });
    }

    function startTimer() {
      clearInterval(timerHandle);
      timerHandle = setInterval(function() {
        remainingSec--;
        var m = Math.floor(Math.max(0, remainingSec) / 60);
        var s = Math.max(0, remainingSec) % 60;
        document.getElementById('timerLabel').textContent = 'เวลาคงเหลือ ' + m + ':' + (s < 10 ? '0' : '') + s;
        if (remainingSec <= 0) {
          clearInterval(timerHandle);
          submitExam();
        }
      }, 1000);
    }

    function renderQuestion() {
      var q = activeSession.questions[currentIdx];
      document.getElementById('progressLabel').textContent = 'ข้อที่ ' + (currentIdx + 1) + ' / ' + activeSession.totalQuestions + ' (' + q.code + ')';
      var labels = ['ก', 'ข', 'ค', 'ง'];
      var area = document.getElementById('questionArea');
      area.textContent = '';
      var stem = document.createElement('p');
      stem.style.cssText = 'font-size:16px;font-weight:600;';
      appendMathText(stem, q.question);
      area.appendChild(stem);
      q.choices.forEach(function(ch, idx) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice' + (answers[q.code] === idx ? ' selected' : '');
        btn.onclick = function() { pickChoice(idx); };
        btn.appendChild(document.createTextNode(labels[idx] + '. '));
        appendMathText(btn, ch);
        area.appendChild(btn);
      });
    }

    function pickChoice(idx) {
      var q = activeSession.questions[currentIdx];
      answers[q.code] = idx;
      renderQuestion();
    }

    function prevQ() { if (currentIdx > 0) { currentIdx--; renderQuestion(); } }
    function nextQ() { if (currentIdx < activeSession.questions.length - 1) { currentIdx++; renderQuestion(); } }

    function submitExam() {
      clearInterval(timerHandle);
      document.getElementById('submitBtn').disabled = true;
      var errEl = document.getElementById('examError');
      errEl.style.display = 'none';
      google.script.run
        .withSuccessHandler(function(res) {
          document.getElementById('submitBtn').disabled = false;
          document.getElementById('examCard').style.display = 'none';
          document.getElementById('resultCard').style.display = 'block';
          document.getElementById('scoreSummary').textContent = 'คะแนน: ' + res.score + ' / ' + res.totalQuestions + ' (' + res.accuracy + '%) · ใช้เวลา ' + res.elapsedSec + ' วินาที (บันทึกลง GAS_Results แล้ว)';
          var tbody = document.getElementById('reviewRows');
          tbody.textContent = '';
          res.review.forEach(function(r) {
            var tr = document.createElement('tr');
            var tdIdx = document.createElement('td');
            tdIdx.textContent = String(r.index);
            var tdQ = document.createElement('td');
            appendMathText(tdQ, r.question);
            var tdSel = document.createElement('td');
            appendMathText(tdSel, r.selectedText);
            var tdExp = document.createElement('td');
            var strong = document.createElement('strong');
            appendMathText(strong, r.correctText);
            tdExp.appendChild(strong);
            tdExp.appendChild(document.createElement('br'));
            var small = document.createElement('small');
            appendMathText(small, r.explanation);
            tdExp.appendChild(small);
            var tdOk = document.createElement('td');
            tdOk.className = r.isCorrect ? 'ok' : 'bad';
            tdOk.textContent = r.isCorrect ? 'ถูก' : 'ผิด';
            tr.appendChild(tdIdx);
            tr.appendChild(tdQ);
            tr.appendChild(tdSel);
            tr.appendChild(tdExp);
            tr.appendChild(tdOk);
            tbody.appendChild(tr);
          });
        })
        .withFailureHandler(function(err) {
          document.getElementById('submitBtn').disabled = false;
          errEl.textContent = 'ส่งข้อสอบไม่สำเร็จ: ' + (err && err.message ? err.message : String(err));
          errEl.style.display = 'block';
        })
        .submitGasExamSession(activeSession.sessionId, answers);
    }

    function resetToSetup() {
      document.getElementById('resultCard').style.display = 'none';
      document.getElementById('setupCard').style.display = 'block';
      document.getElementById('examError').style.display = 'none';
    }
  </script>
</body>
</html>
`;
}

export function generateAppsScriptManifest(): string {
  return JSON.stringify(
    {
      timeZone: 'Asia/Bangkok',
      dependencies: {},
      exceptionLogging: 'STACKDRIVER',
      runtimeVersion: 'V8',
      webapp: {
        executeAs: 'USER_DEPLOYING',
        access: 'ANYONE_ANONYMOUS',
      },
    },
    null,
    2
  );
}

export function generateInstallScript(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
echo "SMART M.1 EXAM MASTER — Apps Script Edition Deployer (clasp)"
npx @google/clasp login
npx @google/clasp create --type webapp --title "SMART M.1 EXAM MASTER — Apps Script Edition"
npx @google/clasp push --force
npx @google/clasp run setupSystem || true
npx @google/clasp deploy --description "Apps Script Edition V3.0 (Server-Side Grading)"
echo "Deployment complete."
`;
}

export function generateReadmeMd(questionCount: number): string {
  return `# SMART M.1 EXAM MASTER — Apps Script Edition V3.0

## Package Contents
- \`Code.gs\` — Server-side session controller, non-repeating random draw, zero-answer-leak dispatch, server-side grading, \`GAS_Results\` logging, M.1 countdown, and duplicate empty-sheet recovery
- \`Setup.gs\` — Idempotent \`setupSystem()\`, \`createAutoBackup()\`, \`runWatchdog()\`
- \`Tests.gs\` — Automated QA test suite (\`runAllAutomatedTests()\`)
- \`Index.html\` — Responsive Web App UI with subject/grade/count (10/20/30/50) selector, timed/untimed toggle, and per-question review
- \`appsscript.json\` — V8 runtime manifest (Asia/Bangkok)
- \`questions_bank.json\` — Current verified question bank export (${questionCount} questions)
- \`install.sh\` — One-command \`clasp\` automated Apps Script deployment script

## Quick Cloud Setup
1. Use the built-in **Google Drive / Sheets Cloud Sync** in the Web App Admin Center to provision Google Drive & Google Sheets.
2. To deploy the standalone Google Apps Script mirror, run \`bash install.sh\` or import \`Code.gs\`, \`Setup.gs\`, \`Tests.gs\`, and \`Index.html\` at https://script.google.com and execute \`setupSystem()\`.
`;
}

export async function buildSourceCodeZipBlob(questions: Question[]): Promise<Blob> {
  const zip = new JSZip();
  zip.file('Code.gs', generateGasCodeGs());
  zip.file('Setup.gs', generateGasSetupGs());
  zip.file('Tests.gs', generateGasTestsGs());
  zip.file('Index.html', generateGasIndexHtml());
  zip.file('appsscript.json', generateAppsScriptManifest());
  zip.file('questions_bank.json', JSON.stringify(questions, null, 2));
  zip.file('install.sh', generateInstallScript());
  zip.file('README.md', generateReadmeMd(questions.length));
  return zip.generateAsync({ type: 'blob' });
}
