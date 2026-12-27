import { useState } from 'react';
import { getSessionToken } from '../lib/sessionToken';

/**
 * One-time Firestore -> Turso restore (SUPER_ADMIN only, rendered by parent).
 * Signs in with the ORIGINAL Firebase project (config below is the public
 * web config from firebase-applet-config.json in repo root), reads the old
 * collections, downloads a backup JSON for the admin to keep, then posts the
 * payload to /api/admin/import-firestore which merges without overwriting
 * newer Turso data. Safe to run repeatedly. Never stores the Google token.
 */
const FIREBASE_CONFIG = {
  projectId: 'gen-lang-client-0866328386',
  appId: '1:574123700467:web:91585a2c647729d481c786',
  apiKey: '<redacted>',
  authDomain: 'gen-lang-client-0866328386.firebaseapp.com',
  storageBucket: 'gen-lang-client-0866328386.firebasestorage.app',
  messagingSenderId: '574123700467',
};
const FIRESTORE_DATABASE_ID =
  'ai-studio-smartm1exammaste-d6b1ae6e-abcb-4ffe-aeae-b74f7de561b8';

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
  const busy = phase !== 'idle' && phase !== 'done' && phase !== 'error';

  async function runRestore() {
    setResult(null);
    setDetail('');
    try {
      setPhase('signin');
      const [{ initializeApp, getApps }, authMod, fsMod] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/firestore'),
      ]);
      const app =
        getApps().find((a) => a.name === 'firestore-restore') ||
        initializeApp(FIREBASE_CONFIG, 'firestore-restore');
      const auth = authMod.getAuth(app);
      const provider = new authMod.GoogleAuthProvider();
      const cred = await authMod.signInWithPopup(auth, provider);
      if (!cred.user.emailVerified) {
        throw new Error('บัญชี Google นี้ยังไม่ยืนยันอีเมล ใช้บัญชีแอดมินเดิมที่ยืนยันแล้วเท่านั้น');
      }
      setPhase('reading');
      const db = fsMod.getFirestore(app, FIRESTORE_DATABASE_ID);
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

      const payload = {
        users, admins, studentStates, examHistory, mathFoundation,
        englishFoundation, scienceFoundation, parentLinks, sharedQuestions,
        announcements, dailyAssignments, assignmentSubmissions,
      };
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
      setPhase('error');
      setDetail(e instanceof Error ? e.message : 'เกิดข้อผิดพลาดไม่ทราบสาเหตุ');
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
        กดแล้วล็อกอิน Google ด้วยบัญชีแอดมินเดิมที่ยืนยันอีเมลแล้ว
        ระบบจะดาวน์โหลดไฟล์สำรองให้เก็บก่อน แล้วรวมเข้า Turso
        แบบไม่ทับข้อมูลใหม่ของเด็ก กดซ้ำได้ปลอดภัย ไม่ลบข้อมูลต้นฉบับ
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void runRestore()}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
      >
        {busy ? PHASE_TH[phase] : 'ล็อกอิน Google และกู้คืนข้อมูลเก่า'}
      </button>
      {phase !== 'idle' && (
        <p className={`text-xs ${phase === 'error' ? 'text-red-600' : 'text-slate-600'}`}>
          {PHASE_TH[phase]}{detail ? ` — ${detail}` : ''}
        </p>
      )}
      {result && (
        <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
          รวมเข้า Turso แล้ว:{' '}
          {Object.entries(result).map(([k, v]) => `${k} ${v}`).join(' · ')}
        </div>
      )}
    </div>
  );
}
