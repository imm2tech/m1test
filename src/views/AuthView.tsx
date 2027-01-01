import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  LogIn,
  UserPlus,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  Crown,
  MailCheck,
  RefreshCw,
  LogOut,
  WifiOff,
  HardDriveDownload,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AuthUser, BootstrapStatus } from '../types/auth';
import {
  PersistentAuthResult,
  bootstrapFirstSuperAdmin,
  claimOwnerSuperAdminBootstrap,
  getBootstrapStatus,
  getPreviewStatus,
  loginPreviewAccount,
  loginWithEmailPassword,
  logoutSession,
  registerWithEmailPassword,
  recoverPasswordWithCode,
  reloadEmailVerificationStatus,
} from '../lib/authClient';
import {
  DEPLOYMENT_OWNER_EMAIL,
  FirebaseConnectivityDiagnostic,
  diagnoseFirebaseConnectivity,
} from '../lib/firebaseClient';
import { APP_BRAND_NAME } from '../lib/appVersion';
import { shouldShowPasswordTypingTip } from '../lib/loginRateLimitPolicy';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import {
  createOfflineGuestUser,
  getLastAuthenticatedUserForOffline,
  getStoredOfflinePackMeta,
  verifyOfflineAccessCode,
} from '../lib/offlinePackStore';

interface AuthViewProps {
  initialPendingState?: PersistentAuthResult | null;
  onAuthenticated: (user: AuthUser) => void;
}

type AuthTab = 'login' | 'register' | 'recovery';

export const AuthView: React.FC<AuthViewProps> = ({
  initialPendingState,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<AuthTab>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(initialPendingState?.message ?? null);
  const [checkingNetwork, setCheckingNetwork] = useState(false);
  const [networkDiag, setNetworkDiag] = useState<FirebaseConnectivityDiagnostic | null>(null);
  const isOnline = useOnlineStatus();
  const cachedOfflineUser = getLastAuthenticatedUserForOffline();
  const storedPackMeta = getStoredOfflinePackMeta();

  const [offlineCode, setOfflineCode] = useState('');
  const [showOfflineCode, setShowOfflineCode] = useState(false);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const handleEnterOfflinePackMode = async () => {
    setOfflineBusy(true); setError(null);
    try {
      await verifyOfflineAccessCode(offlineCode);
      const targetUser = cachedOfflineUser ?? createOfflineGuestUser();
      onAuthenticated(targetUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'รหัสออฟไลน์ไม่ถูกต้อง');
    } finally { setOfflineBusy(false); }
  };

  // First-run SUPER_ADMIN bootstrap status (for fresh/local DB without any SUPER_ADMIN yet)
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);
  const [showBootstrapForm, setShowBootstrapForm] = useState(false);
  const [bootUsername, setBootUsername] = useState('admin');
  const [bootDisplayName, setBootDisplayName] = useState('ผู้ดูแลระบบ');
  const [bootEmail, setBootEmail] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [bootConfirmPassword, setBootConfirmPassword] = useState('');
  const [bootSecret, setBootSecret] = useState('');
  const [showBootPassword, setShowBootPassword] = useState(false);
  const [showBootSecret, setShowBootSecret] = useState(false);

  useEffect(() => {
    let active = true;
    void getBootstrapStatus()
      .then((status) => {
        if (!active) return;
        setBootstrapStatus(status);
        if (!status.hasSuperAdmin) {
          setShowBootstrapForm(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // AI Studio Preview / local mock accounts. The server reports
  // previewMode=false on the real site, so this panel never renders
  // for real students.
  const [previewAccounts, setPreviewAccounts] = useState<
    Array<{ username: string; labelTh: string; role: string; gradeLevel: string | null }>
  >([]);
  const [previewBusy, setPreviewBusy] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getPreviewStatus()
      .then((status) => {
        if (active && status.previewMode) setPreviewAccounts(status.accounts);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const handlePreviewLogin = async (username: string) => {
    setPreviewBusy(username);
    setError(null);
    setNotice(null);
    try {
      const res = await loginPreviewAccount(username);
      if (res.user) {
        onAuthenticated(res.user);
      } else {
        setError(res.message || 'เข้าสู่ระบบบัญชีจำลองไม่สำเร็จ');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบบัญชีจำลองไม่สำเร็จ');
    } finally {
      setPreviewBusy(null);
    }
  };

  // Pending gate states (Email Verification OR One-Time Owner SUPER_ADMIN Bootstrap)
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(
    initialPendingState?.requiresEmailVerification ? initialPendingState.firebaseEmail ?? '' : null
  );
  const [pendingOwnerBootstrapEmail, setPendingOwnerBootstrapEmail] = useState<string | null>(
    initialPendingState?.needsOwnerBootstrap ? initialPendingState.firebaseEmail ?? DEPLOYMENT_OWNER_EMAIL : null
  );

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Forgot password: admin-issued one-time recovery code only. There is
  // no reset by username/email alone.
  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);

  // Register form (strictly STUDENT or PARENT — ADMIN/SUPER_ADMIN cannot self-register)
  const [regRole, setRegRole] = useState<'STUDENT' | 'PARENT'>('STUDENT');
  const [regGradeLevel, setRegGradeLevel] = useState<'P4' | 'P5' | 'P6'>('P6');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [parentalConsent, setParentalConsent] = useState(false);

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(Boolean(e.getModifierState('CapsLock')));
    }
  };

  const handleAuthResult = (res: PersistentAuthResult) => {
    if (res.user) {
      setPendingVerifyEmail(null);
      setPendingOwnerBootstrapEmail(null);
      onAuthenticated(res.user);
      return;
    }
    if (res.needsOwnerBootstrap) {
      setPendingOwnerBootstrapEmail(res.firebaseEmail ?? DEPLOYMENT_OWNER_EMAIL);
      setPendingVerifyEmail(null);
      if (res.message) setNotice(res.message);
      return;
    }
    if (res.requiresEmailVerification) {
      setPendingVerifyEmail(res.firebaseEmail ?? regEmail ?? loginEmail);
      setPendingOwnerBootstrapEmail(null);
      if (res.message) setNotice(res.message);
      return;
    }
    if (res.requiresAdminApproval) {
      // Registration succeeded and is waiting for admin approval.
      // Without this branch the form silently stayed put and users
      // resubmitted into a duplicate-username error.
      setNotice(
        res.message ||
          'สมัครบัญชีสำเร็จ กรุณารอผู้ดูแลระบบอนุมัติก่อนเข้าสู่ระบบ'
      );
      setLoginEmail(regUsername.trim().toLowerCase());
      setRegPassword('');
      setTab('login');
    }
  };

  const handleRunNetworkCheck = async () => {
    setCheckingNetwork(true);
    try {
      const diag = await diagnoseFirebaseConnectivity();
      setNetworkDiag(diag);
    } finally {
      setCheckingNetwork(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorStatus(null);
    setNotice(null);
    setNetworkDiag(null);
    setBusy(true);
    try {
      const res = await loginWithEmailPassword({
        identifier: loginEmail,
        password: loginPassword,
        rememberMe,
      });
      handleAuthResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
      setErrorStatus(
        err instanceof Error && typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : null
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRecoveryCodeReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (recoveryNewPassword.length < 6) {
      setError('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร (บัญชีแอดมินอย่างน้อย 10 ตัว)');
      return;
    }
    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setError('รหัสผ่านใหม่และการยืนยันไม่ตรงกัน');
      return;
    }
    setBusy(true);
    try {
      const res = await recoverPasswordWithCode({
        identifier: recoveryUsername.trim(),
        recoveryCode: recoveryCode.trim(),
        newPassword: recoveryNewPassword,
      });
      setRecoveryCode('');
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setLoginEmail(recoveryUsername.trim().toLowerCase());
      setNotice(res.message);
      setTab('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตั้งรหัสผ่านใหม่ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await registerWithEmailPassword({
        username: regUsername,
        email: regEmail,
        displayName: regDisplayName || regUsername,
        password: regPassword,
        role: regRole,
        gradeLevel: regRole === 'STUDENT' ? regGradeLevel : undefined,
        parentalConsentAccepted: regRole === 'PARENT' ? true : parentalConsent,
      });
      handleAuthResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สมัครสมาชิกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleFirstSuperAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (bootPassword !== bootConfirmPassword) {
      setError('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน กรุณากดปุ่ม "ดู" เพื่อตรวจสอบ');
      return;
    }
    setBusy(true);
    try {
      const res = await bootstrapFirstSuperAdmin({
        username: bootUsername,
        email: bootEmail,
        displayName: bootDisplayName || bootUsername,
        password: bootPassword,
        bootstrapSecret: bootstrapStatus?.requiresBootstrapSecret ? bootSecret : undefined,
      });
      setBootstrapStatus((prev) => (prev ? { ...prev, hasSuperAdmin: true } : prev));
      setShowBootstrapForm(false);
      handleAuthResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างบัญชี SUPER_ADMIN ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmOwnerBootstrap = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const superUser = await claimOwnerSuperAdminBootstrap();
      setPendingOwnerBootstrapEmail(null);
      onAuthenticated(superUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตั้งค่า SUPER_ADMIN ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await reloadEmailVerificationStatus();
      if (res.user) {
        handleAuthResult(res);
      } else if (res.needsOwnerBootstrap) {
        handleAuthResult(res);
      } else {
        setError(
          'บัญชียังรอผู้ดูแลระบบอนุมัติ กรุณาแจ้งผู้ดูแลระบบ (ADMIN) กดอนุมัติในหน้า Admin Center แล้วกดปุ่มนี้อีกครั้ง'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตรวจสอบสถานะการอนุมัติไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    try {
      await logoutSession();
      setPendingVerifyEmail(null);
      setPendingOwnerBootstrapEmail(null);
      setError(null);
      setNotice(null);
    } finally {
      setBusy(false);
    }
  };

  // GATE 1: Verified Deployment Owner One-Time SUPER_ADMIN Provisioning
  if (pendingOwnerBootstrapEmail) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 text-[#0F4C81]">
            <Crown className="h-6 w-6 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900">
              ตั้งค่า SUPER_ADMIN คนแรกของระบบ (One-Time Provisioning)
            </h1>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            ยืนยันตัวตนเจ้าของระบบสำเร็จแล้วด้วยบัญชี:{' '}
            <span className="font-mono font-semibold text-slate-900">
              {pendingOwnerBootstrapEmail}
            </span>
          </p>

          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900 space-y-1">
            <div className="font-semibold">การป้องกันความปลอดภัยของระบบ:</div>
            <p>
              • บันทึกสิทธิ์ <span className="font-mono font-semibold">SUPER_ADMIN</span> ลงฐานข้อมูล Turso และปิดการตั้งค่าครั้งแรกถาวร
            </p>
            <p>• ปิดเส้นทางการตั้งค่าผู้ดูแลระบบคนแรกโดยสมบูรณ์หลังเสร็จสิ้น ไม่มีรหัสผ่านฝังในโค้ด</p>
            <p>• ข้อมูลบัญชีและผลการเรียนคงอยู่ถาวรแม้เซิร์ฟเวอร์รีสตาร์ทหรือ Deploy ใหม่</p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirmOwnerBootstrap()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <Crown className="h-4 w-4" />
            {busy ? 'กำลังสร้างสิทธิ์ SUPER_ADMIN และล็อกระบบ...' : 'ยืนยันเปิดใช้งาน SUPER_ADMIN ถาวร'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSwitchAccount()}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            เปลี่ยนบัญชีอื่น
          </button>
        </div>
      </div>
    );
  }

  // GATE 2: Email Verification OR Admin Approval Required (Email/Password signups)
  if (pendingVerifyEmail !== null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 text-[#0F4C81]">
            <MailCheck className="h-6 w-6 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900">
              รอผู้ดูแลระบบอนุมัติบัญชี
            </h1>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            บัญชี{' '}
            <span className="font-mono font-semibold text-slate-900">
              {pendingVerifyEmail || 'ของคุณ'}
            </span>{' '}
            ถูกสร้างไว้ในสถานะ <span className="font-semibold text-amber-700">รออนุมัติ</span> แล้ว สามารถเปิดใช้งานได้ 2 วิธี:
          </p>

          <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs text-slate-700 space-y-1.5">
            <div>
              แจ้งผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) ให้กดปุ่ม{' '}
              <span className="font-semibold text-emerald-700">อนุมัติเข้าใช้งาน</span>{' '}
              ในหน้า Admin Center จากนั้นกลับมากดปุ่มตรวจสอบสถานะด้านล่าง ระบบไม่มีลิงก์ยืนยันทางอีเมล
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCheckEmailVerified()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            ตรวจสอบสถานะการอนุมัติ → เข้าสู่ระบบ
          </button>

          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSwitchAccount()}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              เปลี่ยนบัญชี
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F4C81] text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
            {APP_BRAND_NAME}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่าน ข้อมูลนักเรียนแยกเก็บรายบุคคลในฐานข้อมูลถาวร Turso และจัดการสิทธิ์ผู้ปกครอง/ผู้ดูแลระบบ
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          {bootstrapStatus && !bootstrapStatus.hasSuperAdmin && previewAccounts.length === 0 && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <Crown className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-amber-950">
                      ยังไม่ได้ตั้งค่าผู้ดูแลระบบคนแรก (SUPER_ADMIN)
                    </div>
                    <p className="text-[11px] leading-relaxed text-amber-900">
                      ฐานข้อมูลชุดนี้ยังไม่มีบัญชีผู้ดูแลระบบ
                      {bootstrapStatus.totalUsers > 0
                        ? ` (มีบัญชีรออนุมัติอยู่ ${bootstrapStatus.totalUsers} บัญชี)`
                        : ''}{' '}
                      กรุณาตั้งค่าบัญชี SUPER_ADMIN ครั้งแรกด้านล่างเพื่อเข้าใช้งานและอนุมัติบัญชีนักเรียน
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowBootstrapForm((v) => !v);
                    setError(null);
                  }}
                  className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                >
                  {showBootstrapForm ? 'ซ่อนฟอร์ม' : 'ตั้งค่าแอดมิน'}
                </button>
              </div>

              {showBootstrapForm && (
                <form onSubmit={handleFirstSuperAdminBootstrap} className="space-y-2.5 border-t border-amber-200 pt-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ชื่อผู้ใช้แอดมิน
                      </label>
                      <input
                        required
                        type="text"
                        autoComplete="username"
                        value={bootUsername}
                        onChange={(e) => setBootUsername(e.target.value)}
                        placeholder="admin"
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0F4C81]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ชื่อที่แสดง
                      </label>
                      <input
                        required
                        type="text"
                        value={bootDisplayName}
                        onChange={(e) => setBootDisplayName(e.target.value)}
                        placeholder="ผู้ดูแลระบบ"
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0F4C81]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      อีเมลผู้ดูแลระบบ
                    </label>
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      value={bootEmail}
                      onChange={(e) => setBootEmail(e.target.value)}
                      placeholder="admin@example.com"
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0F4C81]"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ตั้งรหัสผ่าน (อย่างน้อย 6 ตัวอักษร)
                      </label>
                      <div className="relative mt-1">
                        <input
                          required
                          type={showBootPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={bootPassword}
                          onChange={(e) => setBootPassword(e.target.value)}
                          onKeyDown={handlePasswordKeyEvent}
                          onKeyUp={handlePasswordKeyEvent}
                          placeholder="••••••••"
                          className="min-h-[38px] w-full rounded-lg border border-amber-300 bg-white pl-3 pr-16 py-1.5 text-sm outline-none focus:border-[#0F4C81]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBootPassword((v) => !v)}
                          aria-label={showBootPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          {showBootPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          <span>{showBootPassword ? 'ซ่อน' : 'ดู'}</span>
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        ยืนยันรหัสผ่าน
                      </label>
                      <input
                        required
                        type={showBootPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={bootConfirmPassword}
                        onChange={(e) => setBootConfirmPassword(e.target.value)}
                        onKeyDown={handlePasswordKeyEvent}
                        onKeyUp={handlePasswordKeyEvent}
                        placeholder="••••••••"
                        className={`mt-1 min-h-[38px] w-full rounded-lg border bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0F4C81] ${
                          bootConfirmPassword && bootPassword !== bootConfirmPassword
                            ? 'border-red-400'
                            : 'border-amber-300'
                        }`}
                      />
                    </div>
                  </div>

                  {bootstrapStatus.requiresBootstrapSecret && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        รหัสตั้งค่าครั้งแรกจากเซิร์ฟเวอร์ (Bootstrap Secret)
                      </label>
                      <div className="relative mt-1">
                        <input
                          required
                          type={showBootSecret ? 'text' : 'password'}
                          autoComplete="off"
                          value={bootSecret}
                          onChange={(e) => setBootSecret(e.target.value)}
                          placeholder="กรอกรหัสตั้งค่าครั้งแรก"
                          className="min-h-[38px] w-full rounded-lg border border-amber-300 bg-white pl-3 pr-16 py-1.5 text-sm outline-none focus:border-[#0F4C81]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBootSecret((v) => !v)}
                          aria-label={showBootSecret ? 'ซ่อนรหัสตั้งค่า' : 'แสดงรหัสตั้งค่า'}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          {showBootSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          <span>{showBootSecret ? 'ซ่อน' : 'ดู'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {capsLockOn && (
                    <div className="rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                      เปิด Caps Lock อยู่ — ตัวอักษรภาษาอังกฤษจะเป็นตัวพิมพ์ใหญ่
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                  >
                    <Crown className="h-4 w-4" />
                    {busy ? 'กำลังสร้างบัญชี SUPER_ADMIN...' : 'สร้างบัญชี SUPER_ADMIN และเข้าสู่ระบบทันที'}
                  </button>
                </form>
              )}
            </div>
          )}

          {previewAccounts.length > 0 && (
            <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-3">
              <div>
                <div className="text-xs font-bold text-sky-950">
                  โหมด Preview (ข้อมูลจำลองเท่านั้น — ไม่เชื่อม Turso จริง)
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-sky-900">
                  โหมด Preview ใช้ SQLite ในเครื่องและบัญชีจำลองเท่านั้น ไม่เชื่อมฐานข้อมูลจริง
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {previewAccounts.map((account) => (
                  <button
                    key={account.username}
                    type="button"
                    disabled={previewBusy !== null}
                    onClick={() => void handlePreviewLogin(account.username)}
                    className="min-h-[52px] rounded-lg border border-sky-300 bg-white px-3 py-2 text-left disabled:opacity-50 hover:bg-sky-100"
                  >
                    <span className="block text-xs font-bold text-slate-900">
                      {previewBusy === account.username ? 'กำลังเข้าสู่ระบบ...' : account.labelTh}
                    </span>
                    <span className="block text-[11px] text-slate-500">@{account.username}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
                setNotice(null);
              }}
              className={`min-h-[36px] rounded-md px-2 py-1.5 ${
                tab === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
                setNotice(null);
              }}
              className={`min-h-[36px] rounded-md px-2 py-1.5 ${
                tab === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              สมัครสมาชิก
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('recovery');
                setError(null);
                setNotice(null);
              }}
              className={`min-h-[36px] rounded-md px-2 py-1.5 ${
                tab === 'recovery' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              ลืมรหัสผ่าน
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 space-y-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800"
            >
              <div className="flex items-start gap-2 font-medium">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              {shouldShowPasswordTypingTip(tab, errorStatus) && (
                <p className="pl-6 text-[11px] text-red-700">
                  เคล็ดลับ: กดปุ่ม <span className="font-semibold">&quot;ดู&quot;</span> ที่ช่องรหัสผ่านเพื่อตรวจสอบตัวพิมพ์เล็ก-ใหญ่และภาษาแป้นพิมพ์
                </p>
              )}
            </div>
          )}

          {notice && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* TAB 1: LOGIN */}
          {tab === 'login' && (
            <div className="mt-5 space-y-4">
              <form onSubmit={handlePasswordLogin} className="space-y-3.5">
                {typeof window !== 'undefined' && window.location.hostname === 'm1test.onrender.com' && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950">
                    <div className="text-xs font-bold">ย้ายเว็บไปที่อยู่ใหม่แล้ว</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
                      กรุณาใช้ <span className="font-semibold">m1test.pages.dev</span> เป็นที่อยู่หลัก
                      ใช้ชื่อผู้ใช้และรหัสผ่านเดิมได้เลย ประวัติการทำข้อสอบยังอยู่ครบ
                    </p>
                    <a
                      href="https://m1test.pages.dev"
                      className="mt-2.5 inline-flex min-h-[36px] w-full items-center justify-center rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
                    >
                      ไปที่เว็บใหม่
                    </a>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อผู้ใช้</label>
                  <input
                    required
                    type="text"
                    autoComplete="username"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="เช่น student_m1 หรือ admin"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    ใช้ชื่อผู้ใช้ที่ผู้ดูแลระบบตั้งให้ (บัญชีเดิมใช้อีเมลที่ลงทะเบียนไว้แทนได้)
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700">รหัสผ่าน</label>
                    {loginPassword.length > 0 && (
                      <span className="text-[11px] text-slate-500">
                        {loginPassword.length} ตัวอักษร
                      </span>
                    )}
                  </div>
                  <div className="relative mt-1">
                    <input
                      required
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      onKeyDown={handlePasswordKeyEvent}
                      onKeyUp={handlePasswordKeyEvent}
                      placeholder="••••••••"
                      className={`min-h-[42px] w-full rounded-lg border pl-3 pr-20 py-2 text-sm outline-none focus:border-[#0F4C81] ${
                        error ? 'border-red-300 bg-red-50/30' : 'border-slate-200'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((v) => !v)}
                      aria-label={showLoginPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                      title={showLoginPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    >
                      {showLoginPassword ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>ซ่อน</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          <span>ดู</span>
                        </>
                      )}
                    </button>
                  </div>
                  {capsLockOn && (
                    <p className="mt-1 text-[11px] font-medium text-amber-700">
                      เปิด Caps Lock อยู่ — ตัวอักษรภาษาอังกฤษจะเป็นตัวพิมพ์ใหญ่
                    </p>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  จดจำการเข้าสู่ระบบบนอุปกรณ์นี้
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <LogIn className="h-4 w-4" />
                  {busy ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
                </button>
              </form>

            </div>
          )}

          {/* TAB 2: REGISTER */}
          {tab === 'register' && (
            <form onSubmit={handleRegister} className="mt-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">ประเภทบัญชี</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'STUDENT', label: 'นักเรียน (STUDENT)' },
                      { key: 'PARENT', label: 'ผู้ปกครอง (PARENT)' },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setRegRole(r.key)}
                      className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        regRole === r.key
                          ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  บทบาท ADMIN / SUPER_ADMIN ไม่สามารถสมัครเองได้ ผู้ดูแลระบบเป็นผู้กำหนดสิทธิ์ให้
                </p>
              </div>

              {regRole === 'STUDENT' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      ระดับชั้นเรียนปัจจุบัน (เลือกครั้งเดียว — เปลี่ยนเองไม่ได้) *
                    </label>
                    <div className="mt-1.5 grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: 'P4', label: 'ป.4 (สอบปี 2029)' },
                          { key: 'P5', label: 'ป.5 (สอบปี 2028)' },
                          { key: 'P6', label: 'ป.6 (สอบ ม.1 ปี 2570)' },
                        ] as const
                      ).map((g) => (
                        <button
                          key={g.key}
                          type="button"
                          onClick={() => setRegGradeLevel(g.key)}
                          className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                            regGradeLevel === g.key
                              ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] text-amber-700">
                      ระบบจะล็อกชั้นเรียนทันทีหลังสมัคร เลื่อนชั้นอัตโนมัติทุกวันที่ 1 พ.ค. (หากเลือกผิด แจ้งแอดมินแก้ไขได้)
                    </p>
                  </div>

                  <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={parentalConsent}
                      onChange={(e) => setParentalConsent(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      ยืนยันความยินยอมจากผู้ปกครอง (Parental Consent) และนโยบายเก็บข้อมูลเท่าที่จำเป็นเพื่อการเรียนรู้เท่านั้น
                    </span>
                  </label>
                </div>
              )}

              <div className="relative py-0.5 text-center text-xs text-slate-400">
                <span className="bg-white px-2">สมัครด้วยชื่อผู้ใช้ อีเมล และรหัสผ่าน</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อผู้ใช้</label>
                  <input
                    required
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="student_m1"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อที่แสดง</label>
                  <input
                    required
                    value={regDisplayName}
                    onChange={(e) => setRegDisplayName(e.target.value)}
                    placeholder="น้องภูมิ ป.6"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">อีเมล</label>
                <input
                  required
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    รหัสผ่าน (อย่างน้อย 6 ตัวอักษร ตั้งแบบจำง่ายได้)
                  </label>
                  {regPassword.length > 0 && (
                    <span
                      className={`text-[11px] font-medium ${
                        regPassword.length >= 6 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {regPassword.length} ตัวอักษร{regPassword.length >= 6 ? ' ✓' : ''}
                    </span>
                  )}
                </div>
                <div className="relative mt-1">
                  <input
                    required
                    type={showRegPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    onKeyDown={handlePasswordKeyEvent}
                    onKeyUp={handlePasswordKeyEvent}
                    placeholder="••••••••"
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 pl-3 pr-20 py-1.5 text-sm outline-none focus:border-[#0F4C81]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((v) => !v)}
                    aria-label={showRegPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  >
                    {showRegPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showRegPassword ? 'ซ่อน' : 'ดู'}</span>
                  </button>
                </div>
                {capsLockOn && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700">
                    เปิด Caps Lock อยู่ — ตัวอักษรภาษาอังกฤษจะเป็นตัวพิมพ์ใหญ่
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                {busy ? 'กำลังสร้างบัญชี...' : 'สมัครสมาชิก'}
              </button>
            </form>
          )}

          {/* TAB 3: FORGOT PASSWORD — admin-issued one-time recovery code */}
          {tab === 'recovery' && (
            <div className="mt-5 space-y-3.5">
              <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs leading-relaxed text-sky-900">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1.5">
                  <p className="font-semibold">ลืมรหัสผ่าน ต้องให้แอดมินออกรหัสกู้คืนให้ก่อน</p>
                  <p>
                    ระบบไม่รีเซ็ตรหัสผ่านจากชื่อผู้ใช้หรืออีเมลอย่างเดียว
                    กรุณาติดต่อผู้ดูแลระบบหรือผู้ปกครอง แจ้งชื่อผู้ใช้
                    แอดมินจะออกรหัสกู้คืนใช้ครั้งเดียวภายใน 30 นาที
                    หรือรหัสผ่านชั่วคราวให้ แล้วนำมากรอกที่นี่เพื่อตั้งรหัสของตนเอง
                  </p>
                </div>
              </div>
              <form onSubmit={handleRecoveryCodeReset} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อผู้ใช้</label>
                  <input
                    required
                    type="text"
                    autoComplete="username"
                    value={recoveryUsername}
                    onChange={(e) => setRecoveryUsername(e.target.value)}
                    placeholder="เช่น mali หรือ mung"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    รหัสกู้คืนจากแอดมิน (ใช้ครั้งเดียว)
                  </label>
                  <input
                    required
                    type="text"
                    autoComplete="one-time-code"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX-XXXX"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tracking-widest outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    รหัสผ่านใหม่ของตนเอง (อย่างน้อย 6 ตัวอักษร)
                  </label>
                  <div className="relative mt-1">
                    <input
                      required
                      type={showRecoveryPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={recoveryNewPassword}
                      onChange={(e) => setRecoveryNewPassword(e.target.value)}
                      placeholder="ตั้งรหัสที่จำได้ ไม่บอกผู้อื่น"
                      className="min-h-[42px] w-full rounded-lg border border-slate-200 py-2 pl-3 pr-16 text-sm outline-none focus:border-[#0F4C81]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecoveryPassword((v) => !v)}
                      className="absolute right-1.5 top-1/2 inline-flex min-h-[32px] -translate-y-1/2 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {showRecoveryPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {showRecoveryPassword ? 'ซ่อน' : 'ดู'}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ยืนยันรหัสผ่านใหม่</label>
                  <input
                    required
                    type={showRecoveryPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={recoveryConfirmPassword}
                    onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                    placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  {busy ? 'กำลังตั้งรหัสผ่านใหม่...' : 'ใช้รหัสกู้คืนตั้งรหัสผ่านใหม่'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError(null);
                  setNotice(null);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogIn className="h-4 w-4" />
                กลับไปเข้าสู่ระบบ
              </button>
            </div>
          )}
        </div>

        {/* Instant Offline Pack & Go Entry */}
        <div
          className={`rounded-xl border p-4 shadow-xs space-y-3 ${
            !isOnline
              ? 'border-amber-300 bg-amber-50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  !isOnline
                    ? 'bg-amber-600 text-white'
                    : 'bg-sky-50 text-[#0F4C81]'
                }`}
              >
                {!isOnline ? (
                  <WifiOff className="h-4 w-4" />
                ) : (
                  <HardDriveDownload className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900">
                  {!isOnline
                    ? 'ไม่พบอินเทอร์เน็ต — เข้าใช้งานออฟไลน์ได้ทันที'
                    : 'Offline Pack & Go (ใช้งานได้ทันทีแม้ไม่มีอินเทอร์เน็ต)'}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  {storedPackMeta
                    ? `มีคลังข้อสอบในเครื่องแล้ว ${storedPackMeta.totalQuestions.toLocaleString()} ข้อ พร้อมทำข้อสอบและตรวจเฉลยทันที`
                    : 'ชุดข้อสอบในเครื่องเข้ารหัสทั้งชุด ต้องใส่รหัสออฟไลน์ที่ผู้ดูแลระบบตั้งไว้ก่อนเข้าใช้'}
                  {cachedOfflineUser
                    ? ` · บัญชีเดิม: ${cachedOfflineUser.displayName}`
                    : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="relative">
            <input
              type={showOfflineCode ? 'text' : 'password'}
              value={offlineCode}
              onChange={(e) => setOfflineCode(e.target.value)}
              placeholder="รหัสออฟไลน์ที่ผู้ดูแลระบบตั้งไว้"
              className="w-full rounded-lg border border-slate-300 pl-3 pr-20 py-2 text-sm outline-none focus:border-[#0F4C81]"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() => setShowOfflineCode((v) => !v)}
              aria-label={showOfflineCode ? 'ซ่อนรหัสออฟไลน์' : 'แสดงรหัสออฟไลน์'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            >
              {showOfflineCode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showOfflineCode ? 'ซ่อน' : 'ดู'}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={offlineBusy}
              onClick={() => void handleEnterOfflinePackMode()}
              className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                !isOnline
                  ? 'bg-amber-600 text-white hover:bg-amber-700'
                  : 'border border-sky-200 bg-sky-50 text-[#0F4C81] hover:bg-sky-100'
              }`}
            >
              <HardDriveDownload className="h-4 w-4 shrink-0" />
              {cachedOfflineUser
                ? `เข้าใช้งานออฟไลน์ต่อ (${cachedOfflineUser.displayName})`
                : 'เข้าใช้งานออฟไลน์ (ต้องใส่รหัส)'}
            </button>
            <PWAInstallButton compact />
          </div>
        </div>
      </div>
    </div>
  );
};
