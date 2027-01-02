import { useState } from 'react';
import { getSessionToken } from '../lib/sessionToken';
import {
  BACKUP_SECRETS_EXCLUDED_NOTE_TH,
  stripSecretsFromBackupValue,
} from '../lib/storageEngine';
import firebaseAppletConfig from '../../firebase-applet-config.json';

/**
 * One-time Firestore -> Turso restore (SUPER_ADMIN only, rendered by parent).
 * Signs in with the ORIGINAL Firebase project (config below is the public
 * web config from firebase-applet-config.json in repo root), reads the old
 * collections, downloads a backup JSON for the admin to keep, then posts the
 * payload to /api/admin/import-firestore which merges without overwriting
 * newer Turso data. Safe to run repeatedly. Never stores the Google token.
 */
const FIREBASE_CONFIG = {
  projectId: firebaseAppletConfig.projectId,
  appId: firebaseAppletConfig.appId,
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
};
const FIRESTORE_DATABASE_ID = firebaseAppletConfig.firestoreDatabaseId;

type RestoreConfig = typeof FIREBASE_CONFIG & { firestoreDatabaseId?: string };

/** Parse an admin-pasted apiKey or full Firebase web config (JSON or JS object text).
 *  Kept only in component memory; never sent to the server or stored. */
export function parsePastedConfig(text: string): RestoreConfig {
  const t = text.trim();
  if (!t) return { ...FIREBASE_CONFIG, firestoreDatabaseId: FIRESTORE_DATABASE_ID };
  if (/^AIza[0-9A-Za-z_-]{20,}$/.test(t)) {
    return { ...FIREBASE_CONFIG, apiKey: t, firestoreDatabaseId: FIRESTORE_DATABASE_ID };
  }
  const grab = (key: string) => {
    const m = t.match(new RegExp(key + "[\"']?\\s*[:=]\\s*[\"']([^\"']+)[\"']"));
    return m ? m[1] : '';
  };
  const cfg: RestoreConfig = {
    projectId: grab('projectId') || FIREBASE_CONFIG.projectId,
    appId: grab('appId') || FIREBASE_CONFIG.appId,
    apiKey: grab('apiKey'),
    authDomain: grab('authDomain') || FIREBASE_CONFIG.authDomain,
    storageBucket: grab('storageBucket') || FIREBASE_CONFIG.storageBucket,
    messagingSenderId: grab('messagingSenderId') || FIREBASE_CONFIG.messagingSenderId,
    firestoreDatabaseId: grab('firestoreDatabaseId') || FIRESTORE_DATABASE_ID,
  };
  if (!/^AIza[0-9A-Za-z_-]{20,}$/.test(cfg.apiKey)) {
    throw new Error('config ที่วางไม่มี apiKey รูปแบบถูกต้อง (ต้องขึ้นต้น AIza) คัดลอกทั้งก้อนจาก Firebase console > Project settings > Your apps > Web app แล้ววางใหม่');
  }
  return cfg;
}

export function friendlyRestoreError(message: string): string {
  if (/api-key-not-valid|api key not valid/i.test(message)) {
    return 'Firebase apiKey ใช้ไม่ได้ คีย์ในระบบอาจถูกยกเลิกหรือจำกัดสิทธิ์ ไปที่ Firebase console > Project settings > Your apps > Web app คัดลอก config ทั้งก้อน (หรือเฉพาะ apiKey) มาวางในช่องด้านล่าง แล้วกดกู้คืนอีกครั้ง ค่าที่วางเก็บเฉพาะในหน่วยความจำเบราว์เซอร์ ไม่ส่งขึ้นเซิร์ฟเวอร์';
  }
  if (/unauthorized-domain/i.test(message)) {
    return 'โดเมนเว็บยังไม่ได้รับอนุญาตใน Firebase ไปที่ Firebase console > Authentication > Settings > Authorized domains เพิ่ม m1test.onrender.com แล้วกดกู้คืนอีกครั้ง';
  }
  if (/popup-closed|cancelled-popup/i.test(message)) {
    return 'หน้าล็อกอิน Google ถูกปิดก่อนเสร็จ กดกู้คืนอีกครั้งและล็อกอินให้จบ';
  }
  return message;
}


type Phase = 'idle' | 'signin' | 'reading' | 'backup' | 'merging' | 'done' | 'error';

const PHASE_TH: Record<Phase, string> = {
  idle: '',
  signin: 'กำลังเปิดหน้าล็อกอิน Google…',
  reading: 'กำลังอ่านข้อมูลเก่าจาก Firestore…',
  backup: 'กำลังสร้างไฟล์สำรองให้ดาวน์โหลด…',
  merging: 'กำลังรวมเข้า Turso แบบไม่ทับข้อมูลใหม่…',
  done: 'เสร็จแล้ว',
  error: 'ผิดพลาด',
};

function plain(v: unknown): unknown {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.toDate === 'function') return (o.toDate as () => Date)().toISOString();
    if (Array.isArray(v)) return v.map(plain);
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) out[k] = plain(val);
    return out;
  }
  return v;
}

export default function FirestoreRestorePanel() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [detail, setDetail] = useState('');
  const [result, setResult] = useState<Record<string, number> | null>(null);
  const [pastedConfig, setPastedConfig] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  // Two-step in-page confirmation: the first click only explains what
  // will happen; nothing signs in, downloads, or merges until the
  // admin explicitly confirms. No window.confirm.
  const [confirming, setConfirming] = useState(false);
  const busy = phase !== 'idle' && phase !== 'done' && phase !== 'error';

  async function runRestore() {
    setConfirming(false);
    setResult(null);
    setDetail('');
    try {
      setPhase('signin');
      const [{ initializeApp, getApps }, authMod, fsMod] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/firestore'),
      ]);
      const cfg = parsePastedConfig(pastedConfig);
      const appName = `firestore-restore-${cfg.apiKey.slice(-6)}`;
      const app =
        getApps().find((a) => a.name === appName) ||
        initializeApp(cfg, appName);
      const auth = authMod.getAuth(app);
      const provider = new authMod.GoogleAuthProvider();
      const cred = await authMod.signInWithPopup(auth, provider);
      if (!cred.user.emailVerified) {
        throw new Error('บัญชี Google นี้ยังไม่ยืนยันอีเมล ใช้บัญชีแอดมินเดิมที่ยืนยันแล้วเท่านั้น');
      }
      setPhase('reading');
      const db = fsMod.getFirestore(app, cfg.firestoreDatabaseId || FIRESTORE_DATABASE_ID);
      const readCol = async (name: string) => {
        try {
          const snap = await fsMod.getDocs(fsMod.collection(db, name));
          return snap.docs.map((d) => ({ ...(plain(d.data()) as object), id: d.id }));
        } catch {
          return [] as Array<Record<string, unknown>>;
        }
      };
      const [users, admins, studentStates, mathFoundation, englishFoundation,
        scienceFoundation, parentLinks, sharedQuestions, announcements,
        dailyAssignments, assignmentSubmissions] = await Promise.all([
        readCol('users'), readCol('admins'), readCol('student_states'),
        readCol('math_foundation'), readCol('english_foundation'),
        readCol('science_foundation'), readCol('parent_links'),
        readCol('shared_questions'), readCol('announcements'),
        readCol('daily_assignments'), readCol('assignment_submissions'),
      ]);
      const examHistory: Array<Record<string, unknown>> = [];
      for (const s of studentStates) {
        const uid = String((s as Record<string, unknown>).id || '');
        if (!uid) continue;
        try {
          const snap = await fsMod.getDocs(
            fsMod.collection(db, 'student_states', uid, 'exam_history')
          );
          for (const d of snap.docs) {
            examHistory.push({ ...(plain(d.data()) as object), id: d.id, ownerUid: uid });
          }
        } catch { /* subcollection may not exist */ }
      }
      await authMod.signOut(auth).catch(() => undefined);

      // Strip passwords/PINs/tokens before BOTH the downloaded backup
      // file and the merge request: old Firestore docs may still carry
      // parentPin or password fields, and neither may travel.
      const payload = stripSecretsFromBackupValue({
        users, admins, studentStates, examHistory, mathFoundation,
        englishFoundation, scienceFoundation, parentLinks, sharedQuestions,
        announcements, dailyAssignments, assignmentSubmissions,
      });
      const readCounts = Object.fromEntries(
        Object.entries(payload).map(([k, v]) => [k, (v as unknown[]).length])
      );
      setDetail(`อ่านได้: ${Object.entries(readCounts).map(([k, v]) => `${k} ${v}`).join(' · ')}`);

      setPhase('backup');
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `firestore-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);

      setPhase('merging');
      const token = getSessionToken();
      const res = await fetch('/api/admin/import-firestore', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `เซิร์ฟเวอร์ตอบ ${res.status}`);
      setResult(data.counts || {});
      setPhase('done');
    } catch (e) {
      const raw = e instanceof Error ? e.message : 'เกิดข้อผิดพลาดไม่ทราบสาเหตุ';
      if (/api-key-not-valid|api key not valid/i.test(raw)) setShowPaste(true);
      setPhase('error');
      setDetail(friendlyRestoreError(raw));
    }
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-white p-5 space-y-3">
      <h2 className="text-sm font-semibold text-slate-900">
        กู้คืนข้อมูลเก่าจาก Firestore (Restore)
      </h2>
      <p className="text-xs leading-relaxed text-slate-600">
        ใช้ครั้งเดียวเพื่อดึงประวัติสอบ ความคืบหน้า Fun Lab การเชื่อมผู้ปกครอง
        คำถามที่แชร์ ประกาศ และการบ้าน จากฐานข้อมูลเดิมก่อนย้ายมา Turso
        กดแล้วระบบจะให้ยืนยันก่อน จากนั้นล็อกอิน Google ด้วยบัญชีแอดมินเดิมที่ยืนยันอีเมลแล้ว
        ระบบจะดาวน์โหลดไฟล์สำรองให้เก็บก่อน แล้วรวมเข้า Turso
        แบบไม่ทับข้อมูลเดิมของเด็ก (บัญชีและข้อมูลเรียนที่มีอยู่แล้วจะถูกข้าม ไม่เขียนทับ)
        กดซ้ำได้ปลอดภัย ไม่ลบข้อมูลต้นฉบับ {BACKUP_SECRETS_EXCLUDED_NOTE_TH}
      </p>
      {showPaste ? (
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-700">
            วาง Firebase config หรือ apiKey จาก Firebase console (Project settings &gt; Your apps &gt; Web app)
          </label>
          <textarea
            value={pastedConfig}
            onChange={(e) => setPastedConfig(e.target.value)}
            rows={4}
            autoComplete="off"
            spellCheck={false}
            placeholder="วาง config ทั้งก้อน หรือเฉพาะ apiKey ที่ขึ้นต้น AIza"
            className="w-full rounded-lg border border-slate-300 p-2 text-xs"
          />
          <p className="text-[11px] text-slate-500">
            เก็บเฉพาะในหน่วยความจำหน้านี้ ไม่ส่งขึ้นเซิร์ฟเวอร์ ไม่บันทึกฐานข้อมูล ปิดหน้าแล้วหาย
          </p>
        </div>
      ) : (
        <button type="button" onClick={() => setShowPaste(true)} className="block text-xs text-amber-700 underline">
          ถ้าขึ้น api-key-not-valid กดวาง Firebase config เองตรงนี้
        </button>
      )}
      {!confirming ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirming(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
        >
          {busy ? PHASE_TH[phase] : 'ล็อกอิน Google และกู้คืนข้อมูลเก่า'}
        </button>
      ) : (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <p className="text-xs font-semibold text-amber-900">
            ยืนยันการกู้คืนแบบไม่ทับข้อมูลเดิม?
          </p>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-amber-900">
            <li>บัญชีนักเรียนและข้อมูลเรียนที่มีอยู่ใน Turso แล้วจะไม่ถูกเขียนทับ ระบบเติมเฉพาะส่วนที่ยังไม่มี</li>
            <li>ก่อนรวมข้อมูล ระบบดาวน์โหลดไฟล์สำรอง JSON ให้เก็บไว้ก่อน</li>
            <li>{BACKUP_SECRETS_EXCLUDED_NOTE_TH}</li>
            <li>ยังไม่เริ่มอะไรจนกว่าจะกดปุ่มยืนยันด้านล่าง กดยกเลิกได้โดยไม่มีข้อมูลเปลี่ยน</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runRestore()}
              className="inline-flex min-h-[40px] items-center rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
            >
              ยืนยัน กู้คืนแบบไม่ทับข้อมูลเดิม
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ยกเลิก ยังไม่กู้คืน
            </button>
          </div>
        </div>
      )}
      {phase !== 'idle' && (
        <p className={`text-xs ${phase === 'error' ? 'text-red-600' : 'text-slate-600'}`}>
          {PHASE_TH[phase]}{detail ? ` — ${detail}` : ''}
        </p>
      )}
      {result && (
        <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
          รวมเข้า Turso แล้ว:{' '}
          {Object.entries(result).map(([k, v]) => `${k} ${v}`).join(' · ')}
          {' '}— ข้อมูลเดิมของเด็กไม่ถูกเขียนทับ และรหัสผ่าน/PIN ไม่ได้ตามมากับการกู้คืน ใช้ของเดิมต่อไป
        </div>
      )}
    </div>
  );
}
