import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { AuthUser } from '../types/auth';
import {
  adminCreateUserWithPassword,
  adminResetUserPassword,
  type AdminPasswordResetReceipt,
  generateSecurePassword,
  getMyPasswordStatus,
  setOrChangeMyPassword,
} from '../lib/authClient';

interface CreateUserWithPasswordModalProps {
  open: boolean;
  isSuperAdmin: boolean;
  initialRole?: 'STUDENT' | 'PARENT' | 'ADMIN';
  onClose: () => void;
  onCreated: (user: AuthUser, message: string) => void;
}

export const CreateUserWithPasswordModal: React.FC<CreateUserWithPasswordModalProps> = ({
  open,
  isSuperAdmin,
  initialRole = 'STUDENT',
  onClose,
  onCreated,
}) => {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'PARENT' | 'ADMIN'>(initialRole);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdReceipt, setCreatedReceipt] = useState<{
    email: string;
    username: string;
    role: string;
    initialPassword: string;
    copied: boolean;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setRole(isSuperAdmin ? initialRole : initialRole === 'ADMIN' ? 'STUDENT' : initialRole);
    } else {
      setDisplayName('');
      setUsername('');
      setEmail('');
      setRole('STUDENT');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setBusy(false);
      setError(null);
      setCreatedReceipt(null);
    }
  }, [initialRole, isSuperAdmin, open]);

  if (!open) return null;

  const handleGenerate = () => {
    const generated = generateSecurePassword(12);
    setPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = displayName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = (username.trim() || cleanEmail.split('@')[0] || '').toLowerCase();

    if (!cleanName) {
      setError('กรุณากรอกชื่อแสดงผลของผู้ใช้');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('กรุณากรอกอีเมลให้ถูกต้อง');
      return;
    }
    const minPasswordLength = role === 'ADMIN' ? 10 : 6;
    if (password.length < minPasswordLength) {
      setError(
        role === 'ADMIN'
          ? 'รหัสผ่านผู้ดูแลระบบต้องมีความยาวอย่างน้อย 10 ตัวอักษรและไม่ใช้รหัสยอดนิยม'
          : 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    setBusy(true);
    try {
      const res = await adminCreateUserWithPassword({
        displayName: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        password,
        role: isSuperAdmin ? role : role === 'ADMIN' ? 'STUDENT' : role,
      });
      setCreatedReceipt({
        email: res.user.email,
        username: res.user.username,
        role: res.user.role,
        initialPassword: password,
        copied: false,
      });
      setPassword('');
      setConfirmPassword('');
      onCreated(res.user, res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างบัญชีผู้ใช้ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdReceipt) return;
    try {
      await navigator.clipboard.writeText(
        `อีเมล: ${createdReceipt.email}\nรหัสผ่านเริ่มต้น: ${createdReceipt.initialPassword}`
      );
      setCreatedReceipt({ ...createdReceipt, copied: true });
    } catch {
      // clipboard fallback ignored safely
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-user-password-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-[#0F4C81]" />
            <div>
              <h3 id="create-user-password-title" className="text-base font-bold text-slate-900">
                สร้างบัญชีผู้ใช้พร้อมกำหนดรหัสผ่าน
              </h3>
              <p className="text-xs text-slate-500">
                สร้างบัญชีใหม่และตั้งรหัสผ่านเริ่มต้นโดยไม่กระทบเซสชันของ Admin ปัจจุบัน
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างสร้างบัญชีผู้ใช้"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {createdReceipt ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                สร้างบัญชีพร้อมรหัสผ่านเรียบร้อยแล้ว
              </div>
              <p className="text-emerald-800">
                กรุณาคัดลอกและส่งมอบรหัสผ่านเริ่มต้นนี้ให้ผู้ใช้ทันที — ระบบจะไม่แสดงรหัสผ่านนี้อีกหลังปิดหน้าต่างนี้
              </p>
              <div className="rounded-lg border border-emerald-200 bg-white p-3 font-mono text-xs space-y-1">
                <div>อีเมล: <strong>{createdReceipt.email}</strong></div>
                <div>ชื่อผู้ใช้: <strong>@{createdReceipt.username}</strong> ({createdReceipt.role})</div>
                <div>รหัสผ่านเริ่มต้น: <strong className="text-[#0F4C81]">{createdReceipt.initialPassword}</strong></div>
              </div>
              {createdReceipt.role === 'ADMIN' && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  <strong>สำคัญสำหรับแอดมินรอง:</strong> บัญชีแอดมินรองสร้างสำเร็จและใช้งานได้ทันทีด้วยชื่อผู้ใช้และรหัสผ่านเริ่มต้น และคุณสามารถกำหนดสิทธิ์ย่อย 6 รายการได้ทันทีในแท็บ "แอดมินหลัก & แอดมินรอง"
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ปิดหน้าต่าง
              </button>
              <button
                type="button"
                onClick={() => void handleCopyCredentials()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                <Copy className="h-4 w-4" />
                {createdReceipt.copied ? 'คัดลอกเรียบร้อยแล้ว' : 'คัดลอกอีเมล + รหัสผ่าน'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">ชื่อแสดงผล *</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="เช่น ด.ช. ต้นกล้า ป.6"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">บทบาท (Role) *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'STUDENT' | 'PARENT' | 'ADMIN')}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                >
                  <option value="STUDENT">STUDENT (นักเรียน)</option>
                  <option value="PARENT">PARENT (ผู้ปกครอง)</option>
                  {isSuperAdmin && <option value="ADMIN">ADMIN (ผู้ดูแลระบบ)</option>}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">อีเมลสำหรับเข้าสู่ระบบ *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">ชื่อผู้ใช้ (Username)</label>
                <input
                  type="text"
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ปล่อยว่างได้ (สร้างจากอีเมล)"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-semibold text-slate-800">กำหนดรหัสผ่านเริ่มต้น *</label>
                <button
                  type="button"
                  onClick={handleGenerate}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-sky-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  สุ่มรหัสผ่านปลอดภัย
                </button>
              </div>

              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="นักเรียน/ผู้ปกครองอย่างน้อย 6 ตัว · แอดมินอย่างน้อย 10 ตัว"
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white py-2 pr-10 pl-3 font-mono text-xs outline-none focus:border-[#0F4C81]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div>
                <label className="block font-medium text-slate-700">ยืนยันรหัสผ่าน *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่านซ้ำอีกครั้ง"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                {busy ? 'กำลังสร้างบัญชี...' : 'ยืนยันสร้างบัญชี + รหัสผ่าน'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

interface SelfPasswordPanelProps {
  title?: string;
  compactModal?: boolean;
  onClose?: () => void;
  onSuccess?: (message: string) => void;
}

export const SelfPasswordPanel: React.FC<SelfPasswordPanelProps> = ({
  title,
  compactModal = false,
  onClose,
  onSuccess,
}) => {
  const status = getMyPasswordStatus();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleGenerate = () => {
    const gen = generateSecurePassword(12);
    setNewPassword(gen);
    setConfirmPassword(gen);
    setShowPassword(true);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const minLength = status.role === 'ADMIN' || status.role === 'SUPER_ADMIN' ? 10 : 6;
    if (newPassword.length < minLength) {
      setError(
        minLength === 10
          ? 'รหัสผ่านผู้ดูแลระบบต้องมีความยาวอย่างน้อย 10 ตัวอักษรและไม่ใช้รหัสยอดนิยม'
          : 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร'
      );
      return;
    }
    if (currentPassword && newPassword === currentPassword) {
      setError('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิมหรือรหัสชั่วคราว กรุณาตั้งรหัสของตนเอง');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('รหัสผ่านใหม่และการยืนยันไม่ตรงกัน');
      return;
    }
    if (status.hasPasswordProvider && !currentPassword && !status.hasGoogleProvider) {
      setError('กรุณากรอกรหัสผ่านเดิมเพื่อยืนยันตัวตน');
      return;
    }

    setBusy(true);
    try {
      const res = await setOrChangeMyPassword({
        currentPassword: currentPassword || undefined,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(res.message);
      onSuccess?.(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกรหัสผ่านได้');
    } finally {
      setBusy(false);
    }
  };

  const heading =
    title ||
    (status.hasPasswordProvider
      ? 'แก้ไข / เปลี่ยนรหัสผ่านบัญชีของฉัน'
      : 'กำหนด / สร้างรหัสผ่านสำหรับบัญชีของฉัน');

  return (
    <div className={compactModal ? 'space-y-4' : 'rounded-xl border border-slate-200 bg-white p-6 space-y-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-[#0F4C81]" />
          <div>
            <h3 className="text-base font-semibold text-slate-900">{heading}</h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {status.hasPasswordProvider
                ? `บัญชี ${status.email ?? ''} มีรหัสผ่านอยู่แล้ว — กรอกรหัสผ่านเดิมเพื่อเปลี่ยนเป็นรหัสผ่านใหม่`
                : `บัญชี ${status.email ?? ''} ยังไม่มีรหัสผ่าน — กำหนดรหัสผ่านเพื่อเข้าสู่ระบบด้วยชื่อผู้ใช้หรืออีเมล`}
            </p>
          </div>
        </div>
        {compactModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างจัดการรหัสผ่าน"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {status.hasPasswordProvider && (
          <div>
            <label className="block font-medium text-slate-700">
              รหัสผ่านเดิม *
            </label>
            <input
              type={showPassword ? 'text' : 'password'}
              required={!status.hasGoogleProvider}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านปัจจุบัน"
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="font-medium text-slate-700">
            {status.hasPasswordProvider ? 'รหัสผ่านใหม่ *' : 'กำหนดรหัสผ่านใหม่ *'}
          </label>
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] hover:bg-sky-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            สุ่มรหัสผ่านปลอดภัย
          </button>
        </div>

        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            required
            minLength={6}
            maxLength={128}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="นักเรียน/ผู้ปกครองอย่างน้อย 6 ตัว · แอดมินอย่างน้อย 10 ตัว"
            className="min-h-[42px] w-full rounded-lg border border-slate-200 py-2 pr-10 pl-3 font-mono text-xs outline-none focus:border-[#0F4C81]"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        <div>
          <label className="block font-medium text-slate-700">ยืนยันรหัสผ่านใหม่ *</label>
          <input
            type={showPassword ? 'text' : 'password'}
            required
            minLength={6}
            maxLength={128}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
            className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#0F4C81]"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          {compactModal && onClose && (
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              ปิด
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {busy
              ? 'กำลังบันทึก...'
              : status.hasPasswordProvider
                ? 'บันทึกการแก้ไขรหัสผ่าน'
                : 'สร้างและกำหนดรหัสผ่าน'}
          </button>
        </div>
      </form>
    </div>
  );
};

interface ManageMyPasswordModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const ManageMyPasswordModal: React.FC<ManageMyPasswordModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
        <SelfPasswordPanel
          title="กำหนด / สร้าง / แก้ไขรหัสผ่านบัญชี Admin"
          compactModal
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </div>
    </div>
  );
};

interface AdminUserPasswordActionModalProps {
  targetUser: AuthUser | null;
  currentUserId: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onOpenCreateUser: () => void;
}

/**
 * Admin password reset, two steps: choose mode -> confirm target and
 * consequences -> secret shown once in this modal only. The success
 * message handed to onSuccess (which Admin Center logs) never contains
 * the temporary password or recovery code.
 */
export const AdminUserPasswordActionModal: React.FC<AdminUserPasswordActionModalProps> = ({
  targetUser,
  currentUserId,
  onClose,
  onSuccess,
}) => {
  const isSelf = Boolean(targetUser && targetUser.id === currentUserId);
  const [mode, setMode] = useState<'temporary' | 'recovery-code'>('temporary');
  const [customPassword, setCustomPassword] = useState('');
  const [confirmCustom, setConfirmCustom] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<AdminPasswordResetReceipt | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (targetUser) {
      setMode('temporary');
      setCustomPassword('');
      setConfirmCustom('');
      setShowPassword(false);
      setConfirming(false);
      setBusy(false);
      setError(null);
      setReceipt(null);
      setCopied(false);
    }
  }, [targetUser]);

  if (!targetUser) return null;
  const minLength =
    targetUser.role === 'ADMIN' || targetUser.role === 'SUPER_ADMIN' ? 10 : 6;
  const secret = receipt?.temporaryPassword || receipt?.recoveryCode || '';

  const handleConfirmReset = async () => {
    setError(null);
    if (mode === 'temporary' && customPassword) {
      if (customPassword.length < minLength) {
        setError(`รหัสชั่วคราวต้องมีความยาวอย่างน้อย ${minLength} ตัวอักษร`);
        return;
      }
      if (customPassword !== confirmCustom) {
        setError('รหัสชั่วคราวและการยืนยันไม่ตรงกัน');
        return;
      }
    }
    setBusy(true);
    try {
      const res = await adminResetUserPassword(targetUser.id, {
        mode,
        newPassword: mode === 'temporary' && customPassword ? customPassword : undefined,
      });
      setReceipt(res);
      setCustomPassword('');
      setConfirmCustom('');
      setConfirming(false);
      onSuccess(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'รีเซ็ตรหัสผ่านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(
        receipt?.mode === 'recovery-code'
          ? `ชื่อผู้ใช้: ${targetUser.username}\nรหัสกู้คืน (ใช้ครั้งเดียวภายใน 30 นาที): ${secret}`
          : `ชื่อผู้ใช้: ${targetUser.username}\nรหัสผ่านชั่วคราว (ใช้ภายใน 24 ชั่วโมง ต้องเปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก): ${secret}`
      );
      setCopied(true);
    } catch {
      // clipboard fallback ignored safely; admin can read it on screen
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-[#0F4C81]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">รีเซ็ตรหัสผ่านผู้ใช้</h3>
              <p className="text-xs text-slate-600">
                {targetUser.displayName} (@{targetUser.username}) · {targetUser.role}
                {targetUser.adminHidden ? ' · บัญชีถูกซ่อน' : ''}
                {targetUser.status !== 'ACTIVE' ? ` · ${targetUser.status}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างรีเซ็ตรหัสผ่าน"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isSelf ? (
          <SelfPasswordPanel
            title="ตั้ง / เปลี่ยนรหัสผ่านบัญชีของฉัน"
            compactModal
            onSuccess={onSuccess}
          />
        ) : receipt ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                {receipt.message}
              </div>
              <p className="text-emerald-800">
                แสดงครั้งเดียวเท่านั้น ปิดหน้าต่างนี้แล้วระบบจะไม่แสดงอีก
                ส่งให้เจ้าของบัญชีหรือผู้ปกครองโดยตรง ไม่ส่งในแชทกลุ่ม
              </p>
              <div className="rounded-lg border border-emerald-200 bg-white p-3 font-mono text-sm space-y-1">
                <div>ชื่อผู้ใช้: <strong>@{targetUser.username}</strong></div>
                <div>
                  {receipt.mode === 'recovery-code' ? 'รหัสกู้คืน' : 'รหัสผ่านชั่วคราว'}:{' '}
                  <strong className="text-base text-[#0F4C81]">{secret}</strong>
                </div>
                <div className="text-xs text-slate-600">
                  หมดอายุ {new Date(receipt.expiresAt).toLocaleString('th-TH')}
                  {receipt.mode === 'temporary'
                    ? ' · เข้าสู่ระบบครั้งแรกต้องตั้งรหัสของตนเองก่อนใช้งานต่อ'
                    : ' · ใช้ได้ครั้งเดียวที่แท็บลืมรหัสผ่าน'}
                </div>
                {!receipt.canSignIn && (
                  <div className="text-xs font-semibold text-amber-800">
                    บัญชียังถูกซ่อนหรือระงับอยู่ ตั้งรหัสใหม่ได้แต่ยังเข้าสู่ระบบไม่ได้จนกว่าแอดมินจะแสดงหรือเปิดใช้งานบัญชี
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ปิดหน้าต่าง
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                <Copy className="h-4 w-4" />
                {copied ? 'คัดลอกเรียบร้อยแล้ว' : 'คัดลอกให้เจ้าของบัญชี'}
              </button>
            </div>
          </div>
        ) : confirming ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2 text-amber-950">
              <div className="flex items-center gap-2 font-bold">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                ยืนยันก่อนรีเซ็ต ตรวจชื่อบัญชีให้ถูกคน
              </div>
              <p>
                บัญชี: <strong>{targetUser.displayName} (@{targetUser.username})</strong>
              </p>
              <p>
                {mode === 'temporary'
                  ? 'รหัสเดิมจะใช้ไม่ได้ทันที เซสชันเดิมของบัญชีนี้ทุกอุปกรณ์จะถูกตัด รหัสชั่วคราวใช้ได้ 24 ชั่วโมงและบังคับเปลี่ยนรหัสเมื่อเข้าสู่ระบบครั้งแรก'
                  : 'จะออกรหัสกู้คืนใช้ครั้งเดียวภายใน 30 นาที เซสชันเดิมของบัญชีนี้ทุกอุปกรณ์จะถูกตัด รหัสเดิมยังใช้ได้จนกว่าจะใช้รหัสกู้คืนตั้งรหัสใหม่'}
              </p>
              <p>บัญชีอื่นไม่กระทบ ข้อมูลการเรียนไม่หาย</p>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                กลับไปแก้ไข
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmReset()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-red-700 px-5 py-2 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {busy ? 'กำลังรีเซ็ต...' : `ยืนยันรีเซ็ตให้ @${targetUser.username}`}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode('temporary')}
                className={`rounded-xl border p-3 text-left ${mode === 'temporary' ? 'border-[#0F4C81] bg-sky-50' : 'border-slate-200 bg-white'}`}
              >
                <div className="font-bold text-slate-900">รหัสผ่านชั่วคราว</div>
                <p className="mt-1 text-slate-600">
                  ระบบสุ่มให้ ใช้ได้ 24 ชั่วโมง เข้าครั้งแรกต้องตั้งรหัสของตนเอง
                </p>
              </button>
              <button
                type="button"
                onClick={() => setMode('recovery-code')}
                className={`rounded-xl border p-3 text-left ${mode === 'recovery-code' ? 'border-[#0F4C81] bg-sky-50' : 'border-slate-200 bg-white'}`}
              >
                <div className="font-bold text-slate-900">รหัสกู้คืนครั้งเดียว</div>
                <p className="mt-1 text-slate-600">
                  เด็กนำไปกรอกแท็บลืมรหัสผ่านภายใน 30 นาที แล้วตั้งรหัสของตนเอง
                </p>
              </button>
            </div>
            {mode === 'temporary' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                <p className="text-slate-600">
                  ปล่อยว่างไว้ให้ระบบสุ่มรหัสชั่วคราวให้ หรือกำหนดเองอย่างน้อย {minLength} ตัวอักษร
                </p>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="ปล่อยว่าง = สุ่มให้อัตโนมัติ"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {customPassword && (
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmCustom}
                    onChange={(e) => setConfirmCustom(e.target.value)}
                    autoComplete="new-password"
                    placeholder="ยืนยันรหัสชั่วคราวอีกครั้ง"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                )}
              </div>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirming(true);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                <KeyRound className="h-4 w-4" />
                ตรวจและยืนยันรีเซ็ต
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
