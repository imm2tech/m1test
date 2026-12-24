import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Crown,
  Lock,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import type { AuthUser } from '../types/auth';
import {
  DEFAULT_SECONDARY_ADMIN_PERMISSIONS,
  SECONDARY_ADMIN_PERMISSION_META,
  normalizeSecondaryAdminPermissions,
  type SecondaryAdminPermissionKey,
  type SecondaryAdminPermissions,
  type SecondaryAdminRecord,
} from '../lib/secondaryAdminTypes';
import { formatDateTimeTh } from '../lib/storageEngine';

interface AdminSubAdminsPanelProps {
  currentAdmin: AuthUser;
  users: AuthUser[];
  records: Record<string, SecondaryAdminRecord>;
  myAdminLabel: string;
  myPermissions: SecondaryAdminPermissions;
  busy: boolean;
  onSavePermissions: (
    targetUid: string,
    adminLabel: string,
    permissions: SecondaryAdminPermissions
  ) => Promise<void>;
  onPromoteToSubAdmin: (
    user: AuthUser,
    adminLabel: string,
    permissions: SecondaryAdminPermissions
  ) => Promise<void>;
  onDemoteSubAdmin: (user: AuthUser, nextRole: 'STUDENT' | 'PARENT') => void;
  onToggleSubAdminStatus: (user: AuthUser, nextStatus: 'ACTIVE' | 'SUSPENDED') => void;
  onOpenCreateSubAdminModal: () => void;
  onRefresh: () => Promise<void>;
}

const PRESET_LABELS = ['ครูผู้ช่วย', 'ผู้ปกครองผู้ช่วย', 'ผู้ดูแลห้องสอบ', 'ผู้ดูแลระบบรอง'];

export const AdminSubAdminsPanel: React.FC<AdminSubAdminsPanelProps> = ({
  currentAdmin,
  users,
  records,
  myAdminLabel,
  myPermissions,
  busy,
  onSavePermissions,
  onPromoteToSubAdmin,
  onDemoteSubAdmin,
  onToggleSubAdminStatus,
  onOpenCreateSubAdminModal,
  onRefresh,
}) => {
  const isSuperAdmin = currentAdmin.role === 'SUPER_ADMIN';

  // Local draft edits per secondary admin uid
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  const [permDrafts, setPermDrafts] = useState<Record<string, SecondaryAdminPermissions>>({});
  const [savingUid, setSavingUid] = useState<string | null>(null);

  // Promote existing user state
  const [promoteSearch, setPromoteSearch] = useState('');
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [promoteLabel, setPromoteLabel] = useState('ครูผู้ช่วย');
  const [promotePerms, setPromotePerms] = useState<SecondaryAdminPermissions>({
    ...DEFAULT_SECONDARY_ADMIN_PERMISSIONS,
  });
  const [promoting, setPromoting] = useState(false);

  const superAdmins = useMemo(
    () => users.filter((u) => u.role === 'SUPER_ADMIN'),
    [users]
  );

  const secondaryAdmins = useMemo(
    () => users.filter((u) => u.role === 'ADMIN'),
    [users]
  );

  const promotableUsers = useMemo(() => {
    const kw = promoteSearch.trim().toLowerCase();
    return users
      .filter((u) => u.role === 'STUDENT' || u.role === 'PARENT')
      .filter((u) => {
        if (!kw) return true;
        return (
          u.displayName.toLowerCase().includes(kw) ||
          u.username.toLowerCase().includes(kw) ||
          u.email.toLowerCase().includes(kw)
        );
      })
      .sort((a, b) => {
        // Put verified PARENT accounts first (most likely assistant admins)
        const aScore = (a.emailVerified ? 2 : 0) + (a.role === 'PARENT' ? 1 : 0);
        const bScore = (b.emailVerified ? 2 : 0) + (b.role === 'PARENT' ? 1 : 0);
        if (aScore !== bScore) return bScore - aScore;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [promoteSearch, users]);

  const selectedCandidate = useMemo(
    () => promotableUsers.find((u) => u.id === selectedCandidateId) ?? null,
    [promotableUsers, selectedCandidateId]
  );

  const getCurrentLabel = (uid: string): string => {
    if (uid in labelDrafts) return labelDrafts[uid];
    return records[uid]?.adminLabel || 'แอดมินรอง';
  };

  const getCurrentPerms = (uid: string): SecondaryAdminPermissions => {
    if (uid in permDrafts) return permDrafts[uid];
    return normalizeSecondaryAdminPermissions(
      records[uid]?.permissions,
      DEFAULT_SECONDARY_ADMIN_PERMISSIONS
    );
  };

  const hasUnsavedChanges = (uid: string): boolean => {
    const savedLabel = records[uid]?.adminLabel || 'แอดมินรอง';
    const savedPerms = normalizeSecondaryAdminPermissions(
      records[uid]?.permissions,
      DEFAULT_SECONDARY_ADMIN_PERMISSIONS
    );
    const curLabel = getCurrentLabel(uid);
    const curPerms = getCurrentPerms(uid);
    if (curLabel !== savedLabel) return true;
    return SECONDARY_ADMIN_PERMISSION_META.some((m) => curPerms[m.key] !== savedPerms[m.key]);
  };

  const handleTogglePerm = (uid: string, key: SecondaryAdminPermissionKey) => {
    const current = getCurrentPerms(uid);
    setPermDrafts((prev) => ({
      ...prev,
      [uid]: {
        ...current,
        [key]: !current[key],
      },
    }));
  };

  const handleSaveCard = async (uid: string) => {
    setSavingUid(uid);
    try {
      await onSavePermissions(uid, getCurrentLabel(uid), getCurrentPerms(uid));
      setLabelDrafts((prev) => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
      setPermDrafts((prev) => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
    } finally {
      setSavingUid(null);
    }
  };

  const handleConfirmPromote = async () => {
    if (!selectedCandidate) return;
    setPromoting(true);
    try {
      await onPromoteToSubAdmin(selectedCandidate, promoteLabel.trim() || 'แอดมินรอง', promotePerms);
      setSelectedCandidateId('');
      setPromoteSearch('');
      setPromoteLabel('ครูผู้ช่วย');
      setPromotePerms({ ...DEFAULT_SECONDARY_ADMIN_PERMISSIONS });
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Role Architecture Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#0F4C81]" />
              <h2 className="text-base font-bold text-slate-900">
                ระบบแอดมินหลัก & แอดมินรอง (Primary & Secondary Admins)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              แบ่งระดับผู้ดูแลระบบชัดเจนระหว่าง <strong>แอดมินหลัก (SUPER_ADMIN)</strong> และ{' '}
              <strong>แอดมินรอง (ADMIN)</strong> พร้อมกำหนดขอบเขตสิทธิ์รายคนได้อย่างละเอียดและตรวจสอบสิทธิ์ที่ฝั่งเซิร์ฟเวอร์ทุกคำสั่ง
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (
              <button
                type="button"
                disabled={busy}
                onClick={onOpenCreateSubAdminModal}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                สร้างบัญชีแอดมินรองใหม่
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRefresh()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
              <Crown className="h-4 w-4 text-indigo-700" />
              แอดมินหลัก (SUPER_ADMIN)
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-indigo-900">
              มีสิทธิ์ควบคุมสูงสุดทุกส่วน: แต่งตั้ง/ถอดถอนแอดมินรอง, กำหนด 6 สิทธิ์ของแอดมินรองแต่ละคน,
              เปลี่ยนบทบาทผู้ใช้, ลบบัญชีถาวร, สั่งเปิด/ปิดล็อกระบบ และจัดการ Cloud/Backup
            </p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-950">
              <Shield className="h-4 w-4 text-[#0F4C81]" />
              แอดมินรอง (ADMIN · ผู้ช่วยผู้ดูแลระบบ)
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-sky-900">
              ทำงานตามสิทธิ์ที่แอดมินหลักเปิดให้ (เช่น เปิด/ปิดล็อกระบบ, สั่งการบ้าน, ปิดเกม, อนุมัตินักเรียน)
              แต่<strong>ไม่สามารถ</strong>แต่งตั้ง/ลบแอดมิน, แก้ไขบัญชีแอดมินด้วยกัน, ลบผู้ใช้ถาวร หรือแก้สิทธิ์ตัวเองได้
            </p>
          </div>
        </div>
      </div>

      {/* SECONDARY ADMIN SELF-VIEW (When logged in as ADMIN, not SUPER_ADMIN) */}
      {!isSuperAdmin && (
        <div className="rounded-2xl border border-sky-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#0F4C81]">สถานะสิทธิ์ของคุณในระบบ</div>
              <h3 className="text-base font-bold text-slate-900">
                {currentAdmin.displayName} · {myAdminLabel || 'แอดมินรอง (ADMIN)'}
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-100 px-3 py-1 text-xs font-bold text-[#0F4C81]">
              <Shield className="h-3.5 w-3.5" />
              แอดมินรอง (ADMIN)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {SECONDARY_ADMIN_PERMISSION_META.map((item) => {
              const allowed = myPermissions[item.key];
              return (
                <div
                  key={item.key}
                  className={`rounded-xl border p-3.5 ${
                    allowed
                      ? 'border-emerald-200 bg-emerald-50/60'
                      : 'border-slate-200 bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{item.labelTh}</span>
                    {allowed ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <CheckCircle2 className="h-3 w-3" />
                        เปิดสิทธิ์
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        <Lock className="h-3 w-3" />
                        ปิดไว้
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-600">{item.descriptionTh}</p>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            หากต้องการขอเปิดหรือปรับสิทธิ์เพิ่มเติม กรุณาติดต่อแอดมินหลัก (SUPER_ADMIN) ของระบบครับ
          </div>
        </div>
      )}

      {/* SUPER_ADMIN MANAGEMENT CONTROLS */}
      {isSuperAdmin && (
        <>
          {/* 1. PROMOTE EXISTING USER TO SECONDARY ADMIN */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  แต่งตั้งผู้ใช้ที่มีอยู่แล้วเป็นแอดมินรอง (1-Click Promote)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  แนะนำเลือกบัญชีที่เข้าสู่ระบบด้วย Google หรือยืนยันอีเมลแล้ว เพื่อให้สามารถใช้งานสิทธิ์แอดมินรองได้ทันที
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={promoteSearch}
                    onChange={(e) => setPromoteSearch(e.target.value)}
                    placeholder="ค้นหาชื่อ, @username หรืออีเมลผู้ปกครอง/ผู้ใช้..."
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                  />
                </div>
                <select
                  value={selectedCandidateId}
                  onChange={(e) => setSelectedCandidateId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#0F4C81]"
                >
                  <option value="">-- เลือกผู้ใช้ที่ต้องการแต่งตั้งเป็นแอดมินรอง ({promotableUsers.length} คน) --</option>
                  {promotableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} (@{u.username} · {u.role} ·{' '}
                      {u.emailVerified ? 'ยืนยันอีเมลแล้ว' : 'ยังไม่ยืนยันอีเมล'})
                    </option>
                  ))}
                </select>
                {selectedCandidate && !selectedCandidate.emailVerified && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      บัญชีนี้ยังไม่ได้ยืนยันอีเมล — หลังแต่งตั้งเป็นแอดมินรอง ผู้ใช้ต้องกดยืนยันอีเมลหรือเข้าสู่ระบบด้วย Google จึงจะเปิดใช้สิทธิ์แอดมินได้
                    </span>
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  ตำแหน่ง / ป้ายกำกับแอดมินรอง
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={promoteLabel}
                  onChange={(e) => setPromoteLabel(e.target.value)}
                  placeholder="เช่น ครูผู้ช่วย, ผู้ปกครองผู้ช่วย"
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_LABELS.map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setPromoteLabel(lbl)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-[#0F4C81] hover:text-[#0F4C81]"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-3 flex flex-col justify-end">
                <button
                  type="button"
                  disabled={!selectedCandidate || promoting || busy}
                  onClick={() => void handleConfirmPromote()}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {promoting ? 'กำลังแต่งตั้ง...' : 'แต่งตั้งเป็นแอดมินรอง'}
                </button>
              </div>
            </div>

            {selectedCandidate && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  กำหนดสิทธิ์เริ่มต้นสำหรับ {selectedCandidate.displayName}:
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {SECONDARY_ADMIN_PERMISSION_META.map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs hover:border-[#0F4C81]/50"
                    >
                      <input
                        type="checkbox"
                        checked={promotePerms[item.key]}
                        onChange={() =>
                          setPromotePerms((prev) => ({
                            ...prev,
                            [item.key]: !prev[item.key],
                          }))
                        }
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                      />
                      <div>
                        <div className="font-semibold text-slate-900">{item.labelTh}</div>
                        <div className="text-[11px] text-slate-500">{item.descriptionTh}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2. LIST OF SECONDARY ADMINS WITH GRANULAR PERMISSION CONTROLS */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[#0F4C81]" />
                <h3 className="text-sm font-bold text-slate-900">
                  รายชื่อแอดมินรองทั้งหมด ({secondaryAdmins.length} คน)
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                แอดมินหลักในระบบ: {superAdmins.length} คน
              </span>
            </div>

            {secondaryAdmins.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-2">
                <div className="text-sm font-semibold text-slate-700">
                  ยังไม่มีแอดมินรองในระบบ
                </div>
                <p className="text-xs text-slate-500">
                  คุณสามารถแต่งตั้งผู้ใช้ที่มีอยู่ด้านบน หรือกดปุ่ม "สร้างบัญชีแอดมินรองใหม่" เพื่อเพิ่มครูผู้ช่วยหรือผู้ปกครองผู้ช่วยดูแลระบบได้ทันทีครับ
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {secondaryAdmins.map((u) => {
                  const curLabel = getCurrentLabel(u.id);
                  const curPerms = getCurrentPerms(u.id);
                  const dirty = hasUnsavedChanges(u.id);
                  const isSavingThis = savingUid === u.id;
                  const savedMeta = records[u.id];

                  return (
                    <div
                      key={u.id}
                      className={`rounded-xl border p-4 space-y-3.5 ${
                        u.status === 'SUSPENDED'
                          ? 'border-red-200 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{u.displayName}</span>
                            <span className="rounded bg-sky-100 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F4C81]">
                              ADMIN · {curLabel || 'แอดมินรอง'}
                            </span>
                            {u.status === 'ACTIVE' ? (
                              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                ACTIVE
                              </span>
                            ) : (
                              <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                ถูกระงับชั่วคราว
                              </span>
                            )}
                            {u.emailVerified ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                ยืนยันอีเมลแล้ว
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                <AlertTriangle className="h-3 w-3" />
                                รอยืนยันอีเมลก่อนเข้าสิทธิ์แอดมิน
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            @{u.username} · {u.email}
                            {u.lastLoginAt ? ` · เข้าล่าสุด ${formatDateTimeTh(u.lastLoginAt)}` : ''}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy || isSavingThis}
                            onClick={() =>
                              onToggleSubAdminStatus(
                                u,
                                u.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED'
                              )
                            }
                            className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              u.status === 'SUSPENDED'
                                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            }`}
                          >
                            {u.status === 'SUSPENDED' ? (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                เปิดใช้งานอีกครั้ง
                              </>
                            ) : (
                              <>
                                <Ban className="h-3.5 w-3.5" />
                                ระงับชั่วคราว
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={busy || isSavingThis}
                            onClick={() => onDemoteSubAdmin(u, 'PARENT')}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                            ถอดเป็น PARENT
                          </button>

                          <button
                            type="button"
                            disabled={busy || isSavingThis}
                            onClick={() => onDemoteSubAdmin(u, 'STUDENT')}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                            ถอดเป็น STUDENT
                          </button>
                        </div>
                      </div>

                      {/* Editable Label + 6 Permissions Grid */}
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-xs font-semibold text-slate-700">
                          ป้ายตำแหน่ง:
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={curLabel}
                          onChange={(e) =>
                            setLabelDrafts((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          placeholder="เช่น ครูผู้ช่วย"
                          className="min-h-[34px] w-56 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs outline-none focus:border-[#0F4C81]"
                        />
                        {savedMeta?.updatedAt && (
                          <span className="text-[11px] text-slate-500">
                            อัปเดตสิทธิ์ล่าสุด: {formatDateTimeTh(savedMeta.updatedAt)}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {SECONDARY_ADMIN_PERMISSION_META.map((item) => {
                          const checked = curPerms[item.key];
                          return (
                            <label
                              key={item.key}
                              className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs transition ${
                                checked
                                  ? 'border-emerald-200 bg-white'
                                  : 'border-slate-200 bg-slate-100/70 opacity-80'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleTogglePerm(u.id, item.key)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                              />
                              <div>
                                <div className="font-semibold text-slate-900">{item.labelTh}</div>
                                <div className="text-[11px] text-slate-500">{item.descriptionTh}</div>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="text-[11px] text-slate-500">
                          {dirty
                            ? 'มีการเปลี่ยนแปลงสิทธิ์ที่ยังไม่ได้บันทึก'
                            : 'สิทธิ์ปัจจุบันถูกบังคับใช้ทั้งหน้าแอปและฝั่งเซิร์ฟเวอร์แล้ว'}
                        </div>
                        <button
                          type="button"
                          disabled={busy || isSavingThis}
                          onClick={() => void handleSaveCard(u.id)}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white transition disabled:opacity-50 ${
                            dirty
                              ? 'bg-[#0F4C81] hover:bg-[#0B3A63]'
                              : 'bg-slate-700 hover:bg-slate-800'
                          }`}
                        >
                          <Save className="h-3.5 w-3.5" />
                          {isSavingThis ? 'กำลังบันทึก...' : 'บันทึกสิทธิ์แอดมินรอง'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. PRIMARY ADMINS SUMMARY */}
          <div className="rounded-2xl border border-indigo-200/80 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Crown className="h-4 w-4 text-indigo-700" />
              <h3 className="text-sm font-bold text-slate-900">
                แอดมินหลัก (SUPER_ADMIN · {superAdmins.length} คน)
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {superAdmins.map((sa) => (
                <div
                  key={sa.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {sa.displayName} {sa.id === currentAdmin.id ? '(คุณ)' : ''}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      @{sa.username} · {sa.email}
                    </div>
                  </div>
                  <span className="rounded-md bg-indigo-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    SUPER_ADMIN
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
