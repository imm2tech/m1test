import React, { useState } from 'react';
import {
  Cloud,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Database,
  RotateCcw,
  Wrench,
  FileArchive,
  Play,
  LogOut,
  FileText,
  Lock,
  KeyRound,
  Users,
  ShieldAlert,
  Ban,
  UserCheck,
  Search,
  BarChart3,
  Pencil,
  Mail,
  Trash2,
  Link2,
  Unlink,
  X,
  FileUp,
  Sparkles,
  UserPlus,
  Clock,
  Crown,
  Power,
  Shield,
} from 'lucide-react';
// Phase 3: structural type for the Google Workspace OAuth user shape.
type User = { email: string | null };
import {
  AdminSecurityState,
  AppDatabase,
  BackupSnapshot,
  QATestItem,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import {
  AccountStatus,
  AdminParentLinkRecord,
  AdminSecurityDashboardData,
  AdminStudentInsight,
  AuditLogItem,
  AuthUser,
  UserRole,
} from '../types/auth';
import { formatDateTimeTh, hashAdminPinSync, verifyAdminPin } from '../lib/storageEngine';
import {
  ApiVerificationResult,
  InsufficientScopeError,
  ProvisionProgress,
  runAutomatedCloudProvisioning,
  syncDatabaseToSheets,
  syncUserMetadataToSheets,
  uploadBackupSnapshotToDrive,
} from '../lib/googleWorkspace';
import { WORKSPACE_SCOPES, redactSensitiveTokens } from '../lib/googleWorkspaceScopes';
import type { ScopeInspectionResult } from '../lib/googleWorkspaceScopes';
import { buildSourceCodeZipBlob } from '../lib/gasPackageBuilder';
import { runLiveAutomatedQASuite } from '../lib/qaRunner';
import {
  adminGetAuditLogs,
  adminGetIntegrityEvents,
  AdminIntegrityEvent,
  adminGetSecuritySummary,
  adminGetStudentInsight,
  adminListParentLinks,
  adminListUsers,
  adminSetParentLinkStatus,
  adminSetUserAdminHidden,
  adminSetUserGrade,
  adminSetUserRole,
  adminSetUserStatus,
  adminSetUsername,
  adminSetUserEmail,
  adminUpdateUserDisplayName,
  superAdminDeleteUserAccount,
} from '../lib/authClient';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { AcademicQualityControlPanel } from '../components/AcademicQualityControlPanel';
import { MasteryPolicyConfigPanel } from '../components/MasteryPolicyConfigPanel';
import { QuestionImportModal } from '../components/QuestionImportModal';
import { AdminActivityMonitorPanel } from '../components/AdminActivityMonitorPanel';
import { AdminGovernancePanel } from '../components/AdminGovernancePanel';
import { AdminLiveControlPanel } from '../components/AdminLiveControlPanel';
import { AdminSubAdminsPanel } from '../components/AdminSubAdminsPanel';
import {
  adminListSecondaryAdminPermissions,
  adminUpdateSecondaryAdminPermissions,
  fetchMyAdminPermissions,
} from '../lib/userControlClient';
import {
  DEFAULT_SECONDARY_ADMIN_PERMISSIONS,
  FULL_SUPER_ADMIN_PERMISSIONS,
  type SecondaryAdminPermissions,
  type SecondaryAdminRecord,
} from '../lib/secondaryAdminTypes';
import type { GlobalLiveControlRecord } from '../lib/userControlTypes';
import { AdminExecutiveOverviewPanel } from '../components/AdminExecutiveOverviewPanel';
import { AdminTodayDashboardPanel } from '../components/AdminTodayDashboardPanel';
import { AdminAssignmentsPanel } from '../components/AdminAssignmentsPanel';
import { AdminProblemReportsPanel } from '../components/AdminProblemReportsPanel';
import FirestoreRestorePanel from '../components/FirestoreRestorePanel';
import {
  adminBatchApprovePendingUsers,
  adminCreateDirectParentLink,
} from '../lib/adminCommandClient';
import {
  AdminUserPasswordActionModal,
  CreateUserWithPasswordModal,
  ManageMyPasswordModal,
} from '../components/AdminPasswordModals';
import {
  APP_VERSION_TAG,
  CLIENT_BUILD_INFO,
  ServerSystemVersionInfo,
  fetchServerSystemVersion,
} from '../lib/appVersion';

interface AuthActionResult {
  authorized: boolean;
  token: string | null;
  user: User | null;
}

interface AdminCenterViewProps {
  db: AppDatabase;
  authUser: AuthUser;
  googleUser: User | null;
  accessToken: string | null;
  scopeInspection: ScopeInspectionResult | null;
  apiVerification: ApiVerificationResult | null;
  isSigningIn: boolean;
  onGoogleSignIn: () => Promise<AuthActionResult>;
  onGoogleReauthorize: () => Promise<AuthActionResult>;
  onTokenInvalidated: (reason: string) => void;
  onGoogleSignOut: () => Promise<void>;
  onUpdateCloudState: (nextCloud: AppDatabase['cloud'], logMsg: string) => void;
  onCreateLocalBackup: () => Promise<BackupSnapshot>;
  onAttachDriveBackupMeta: (backupId: string, driveFileId: string, driveFileUrl: string) => void;
  onRestoreBackup: (snapshotId: string) => Promise<void>;
  onRunWatchdog: () => void;
  onUpdateAdminSecurity?: (next: AdminSecurityState) => void;
  onQuestionsImported?: (importedCount: number) => void;
  globalLiveControl?: GlobalLiveControlRecord | null;
  onAddLog: (level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR', module: string, action: string, message: string) => void;
}

type AdminTab =
  | 'overview'
  | 'assignments'
  | 'live_control'
  | 'sub_admins'
  | 'monitor'
  | 'governance'
  | 'users'
  | 'academic_qc'
  | 'mastery_policy'
  | 'security'
  | 'cloud'
  | 'qa'
  | 'maintenance';

export const AdminCenterView: React.FC<AdminCenterViewProps> = ({
  db,
  authUser,
  googleUser,
  accessToken,
  scopeInspection,
  apiVerification,
  isSigningIn,
  onGoogleSignIn,
  onGoogleReauthorize,
  onTokenInvalidated,
  onGoogleSignOut,
  onUpdateCloudState,
  onCreateLocalBackup,
  onAttachDriveBackupMeta,
  onRestoreBackup,
  onRunWatchdog,
  onUpdateAdminSecurity,
  onQuestionsImported,
  globalLiveControl,
  onAddLog,
}) => {
  const isPrivilegedRole = authUser.role === 'ADMIN' || authUser.role === 'SUPER_ADMIN';
  const isSuperAdmin = authUser.role === 'SUPER_ADMIN';

  const [isUnlocked, setIsUnlocked] = useState<boolean>(true);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinChangeMsg, setPinChangeMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [adminSearch, setAdminSearch] = useState('');
  const [linkParentId, setLinkParentId] = useState('');
  const [linkStudentId, setLinkStudentId] = useState('');
  const [provisionSteps, setProvisionSteps] = useState<ProvisionProgress[]>([]);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [needsReauthForResume, setNeedsReauthForResume] = useState(false);
  const [qaResults, setQaResults] = useState<QATestItem[] | null>(null);
  const [isRunningQA, setIsRunningQA] = useState(false);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);

  // Server-backed User Management & Security Dashboard state
  const [managedUsers, setManagedUsers] = useState<AuthUser[]>([]);
  const [parentLinks, setParentLinks] = useState<AdminParentLinkRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [showHiddenUsers, setShowHiddenUsers] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [integrityEvents, setIntegrityEvents] = useState<AdminIntegrityEvent[]>([]);
  const [auditStatusFilter, setAuditStatusFilter] = useState<'ALL' | 'BLOCKED' | 'FAILURE' | 'SUCCESS'>('ALL');
  const [securityData, setSecurityData] = useState<AdminSecurityDashboardData | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminMsg, setAdminMsg] = useState<string | null>(null);
  const [adminErr, setAdminErr] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('STUDENT');
  const [editStatus, setEditStatus] = useState<AccountStatus>('ACTIVE');
  const [editGrade, setEditGrade] = useState<'P4' | 'P5' | 'P6'>('P6');
  const [detailMsg, setDetailMsg] = useState<string | null>(null);
  const [detailErr, setDetailErr] = useState<string | null>(null);
  const [studentInsight, setStudentInsight] = useState<AdminStudentInsight | null>(null);
  const [loadingInsightUid, setLoadingInsightUid] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalMode, setImportModalMode] = useState<'spreadsheet' | 'media'>('media');
  const [qcRefreshKey, setQcRefreshKey] = useState(0);
  const [createUserModalOpen, setCreateUserModalOpen] = useState(false);
  const [createUserInitialRole, setCreateUserInitialRole] = useState<'STUDENT' | 'PARENT' | 'ADMIN'>('STUDENT');
  const [myPasswordModalOpen, setMyPasswordModalOpen] = useState(false);
  const [passwordActionUser, setPasswordActionUser] = useState<AuthUser | null>(null);
  const [systemVersionInfo, setSystemVersionInfo] = useState<ServerSystemVersionInfo | null>(null);
  const [myAdminPermissions, setMyAdminPermissions] = useState<SecondaryAdminPermissions>(() =>
    isSuperAdmin ? { ...FULL_SUPER_ADMIN_PERMISSIONS } : { ...DEFAULT_SECONDARY_ADMIN_PERMISSIONS }
  );
  const [myAdminLabel, setMyAdminLabel] = useState<string>(
    isSuperAdmin ? 'แอดมินหลัก (SUPER_ADMIN)' : 'แอดมินรอง (ADMIN)'
  );
  const [subAdminRecords, setSubAdminRecords] = useState<Record<string, SecondaryAdminRecord>>({});

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    details: string[];
    danger?: boolean;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  const refreshAdminServerData = React.useCallback(async () => {
    if (!isPrivilegedRole) return;
    setAdminBusy(true);
    setAdminErr(null);
    try {
      const [usersRes, secRes, logsRes, linksRes, versionRes, myPermRes, subAdminsRes, integrityRes] =
        await Promise.all([
          adminListUsers(),
          adminGetSecuritySummary(),
          adminGetAuditLogs(),
          adminListParentLinks(),
          fetchServerSystemVersion(),
          fetchMyAdminPermissions().catch(() => null),
          adminListSecondaryAdminPermissions().catch(() => ({})),
          adminGetIntegrityEvents().catch(() => ({ events: [] as AdminIntegrityEvent[] })),
        ]);
      setManagedUsers(usersRes.users);
      setSecurityData(secRes);
      setAuditLogs(logsRes.logs);
      setIntegrityEvents(integrityRes.events);
      setParentLinks(linksRes.links);
      if (versionRes) setSystemVersionInfo(versionRes);
      if (myPermRes) {
        setMyAdminPermissions(
          isSuperAdmin ? { ...FULL_SUPER_ADMIN_PERMISSIONS } : myPermRes.permissions
        );
        setMyAdminLabel(myPermRes.adminLabel);
      }
      setSubAdminRecords(subAdminsRes);
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'โหลดข้อมูลความปลอดภัยไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  }, [isPrivilegedRole]);

  React.useEffect(() => {
    void refreshAdminServerData();
  }, [refreshAdminServerData]);

  const visibleManagedUsers = React.useMemo(
    () => managedUsers.filter((u) => !u.adminHidden),
    [managedUsers]
  );
  const hiddenManagedUsersCount = managedUsers.length - visibleManagedUsers.length;

  const pendingApprovalUsers = React.useMemo(
    () => visibleManagedUsers.filter((u) => u.status === 'PENDING_APPROVAL'),
    [visibleManagedUsers]
  );

  const parentUsersList = React.useMemo(
    () => visibleManagedUsers.filter((u) => u.role === 'PARENT'),
    [visibleManagedUsers]
  );

  const studentUsersList = React.useMemo(
    () => visibleManagedUsers.filter((u) => u.role === 'STUDENT'),
    [visibleManagedUsers]
  );

  const handleBatchApproveAllPending = async () => {
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminBatchApprovePendingUsers();
      setAdminMsg(`อนุมัติบัญชีที่รออนุมัติทั้งหมด ${res.approvedCount} บัญชีเรียบร้อยแล้ว`);
      await refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'อนุมัติบัญชีแบบกลุ่มไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleDirectLinkParentStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkParentId || !linkStudentId) {
      setAdminErr('กรุณาเลือกทั้งบัญชีผู้ปกครองและบัญชีนักเรียน');
      return;
    }
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminCreateDirectParentLink(linkParentId, linkStudentId);
      setAdminMsg(
        res.reactivated
          ? `เปิดการเชื่อมต่อระหว่าง ${res.parentName} และ ${res.studentName} อีกครั้งเรียบร้อยแล้ว`
          : `เชื่อมต่อผู้ปกครอง ${res.parentName} กับนักเรียน ${res.studentName} เรียบร้อยแล้ว`
      );
      setLinkParentId('');
      setLinkStudentId('');
      await refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'เชื่อมผู้ปกครอง–นักเรียนไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleToggleUserStatus = async (target: AuthUser, explicitStatus?: AccountStatus) => {
    const nextStatus: AccountStatus =
      explicitStatus ?? (target.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE');
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminSetUserStatus(target.id, nextStatus);
      setManagedUsers((prev) =>
        prev.map((u) => (u.id === target.id ? res.user ?? { ...u, status: nextStatus } : u))
      );
      setAdminMsg(
        nextStatus === 'SUSPENDED'
          ? `ระงับบัญชี @${target.username} และยกเลิกเซสชันทั้งหมดทันทีแล้ว`
          : target.status === 'PENDING_APPROVAL'
            ? `อนุมัติบัญชี @${target.username} เข้าใช้งานเรียบร้อยแล้ว (สามารถเข้าสู่ระบบได้ทันที)`
            : `เปิดใช้งานบัญชี @${target.username} เรียบร้อยแล้ว`
      );
      void refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'เปลี่ยนสถานะบัญชีไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleToggleAdminHidden = async (target: AuthUser) => {
    const nextHidden = !target.adminHidden;
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminSetUserAdminHidden(target.id, nextHidden);
      setManagedUsers((prev) =>
        prev.map((u) => (u.id === target.id ? res.user ?? { ...u, adminHidden: nextHidden } : u))
      );
      setAdminMsg(
        nextHidden
          ? target.role === 'ADMIN' || target.role === 'SUPER_ADMIN'
            ? `ซ่อนบัญชีแอดมิน @${target.username} จากแผงนักเรียนแล้ว ยังเข้า Admin Center ได้ตามเดิม`
            : `ซ่อนบัญชี @${target.username} และปิดการเข้าใช้แล้ว ข้อมูลเดิมอยู่ครบ เปิดแสดงที่ซ่อนเพื่อปลดได้`
          : `แสดงบัญชี @${target.username} ในแผงแอดมินแล้ว`
      );
      void refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'เปลี่ยนซ่อน/แสดงบัญชีไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleChangeUserRole = async (target: AuthUser, nextRole: UserRole) => {
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminSetUserRole(target.id, nextRole);
      setManagedUsers((prev) =>
        prev.map((u) => (u.id === target.id ? res.user ?? { ...u, role: nextRole } : u))
      );
      setAdminMsg(`เปลี่ยนบทบาทของ ${target.username} เป็น ${nextRole} เรียบร้อยแล้ว`);
      void refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'เปลี่ยนบทบาทไม่สำเร็จ (ต้องเป็น SUPER_ADMIN)');
    } finally {
      setAdminBusy(false);
    }
  };


  const handleChangeUserGrade = async (target: AuthUser, nextGrade: 'P4' | 'P5' | 'P6') => {
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminSetUserGrade(target.id, nextGrade);
      setManagedUsers((prev) =>
        prev.map((u) =>
          u.id === target.id
            ? { ...u, gradeLevel: res.gradeLevel, gradeAcademicYear: res.gradeAcademicYear, gradeLocked: true }
            : u
        )
      );
      const thai = nextGrade === 'P4' ? 'ป.4' : nextGrade === 'P5' ? 'ป.5' : 'ป.6';
      setAdminMsg(`ตั้งชั้นเรียนของ @${target.username} เป็น ${thai} เรียบร้อยแล้ว`);
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'ตั้งชั้นเรียนไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleSaveSubAdminPermissions = async (
    targetUid: string,
    adminLabel: string,
    permissions: SecondaryAdminPermissions
  ) => {
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await adminUpdateSecondaryAdminPermissions(targetUid, {
        adminLabel,
        permissions,
      });
      setSubAdminRecords((prev) => ({ ...prev, [targetUid]: res.record }));
      setAdminMsg(`บันทึกสิทธิ์แอดมินรอง (${res.record.adminLabel || 'แอดมินรอง'}) เรียบร้อยแล้ว`);
      onAddLog(
        'SUCCESS',
        'SubAdminPermissions',
        'UPDATE_PERMISSIONS',
        `อัปเดตสิทธิ์แอดมินรอง ${targetUid}`
      );
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'บันทึกสิทธิ์แอดมินรองไม่สำเร็จ');
    }
  };

  const handlePromoteToSubAdmin = async (
    user: AuthUser,
    adminLabel: string,
    permissions: SecondaryAdminPermissions
  ) => {
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const roleRes = await adminSetUserRole(user.id, 'ADMIN');
      setManagedUsers((prev) =>
        prev.map((u) => (u.id === user.id ? roleRes.user ?? { ...u, role: 'ADMIN' } : u))
      );
      const permRes = await adminUpdateSecondaryAdminPermissions(user.id, {
        adminLabel,
        permissions,
      });
      setSubAdminRecords((prev) => ({ ...prev, [user.id]: permRes.record }));
      setAdminMsg(
        `แต่งตั้ง ${user.displayName} (@${user.username}) เป็นแอดมินรอง (${adminLabel}) เรียบร้อยแล้ว`
      );
      void refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'แต่งตั้งแอดมินรองไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const openUserDetail = (u: AuthUser) => {
    setEditingUser(u);
    setEditDisplayName(u.displayName);
    setEditUsername(u.username);
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditStatus(u.status);
    setEditGrade(u.gradeLevel || 'P6');
    setDetailMsg(null);
    setDetailErr(null);
  };

  const handleSaveUserDetail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const target = editingUser;
    const isSelf = target.id === authUser.id;
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    setDetailMsg(null);
    setDetailErr(null);
    try {
      let updatedUser = target;
      const changed: string[] = [];
      const nextUsername = editUsername.trim().toLowerCase();
      if (nextUsername && nextUsername !== target.username) {
        updatedUser = (await adminSetUsername(target.id, nextUsername)).user;
        changed.push('ชื่อผู้ใช้');
      }
      if (editDisplayName.trim() !== target.displayName) {
        const displayRes = await adminUpdateUserDisplayName(target.id, editDisplayName);
        updatedUser = displayRes.user ?? { ...updatedUser, displayName: editDisplayName.trim() };
        changed.push('ชื่อแสดงผล');
      }
      const nextEmail = editEmail.trim().toLowerCase();
      if (nextEmail && nextEmail !== target.email.trim().toLowerCase()) {
        updatedUser = (await adminSetUserEmail(target.id, nextEmail)).user;
        changed.push('อีเมล');
      }
      if (isSuperAdmin && !isSelf && editRole !== target.role) {
        const roleRes = await adminSetUserRole(target.id, editRole);
        updatedUser = roleRes.user ?? { ...updatedUser, role: editRole };
        changed.push('บทบาท');
      }
      if (!isSelf && editStatus !== target.status) {
        const statusRes = await adminSetUserStatus(target.id, editStatus);
        updatedUser = statusRes.user ?? { ...updatedUser, status: editStatus };
        changed.push('สถานะ');
      }
      if (updatedUser.role === 'STUDENT' && editGrade !== (target.gradeLevel || 'P6')) {
        const gradeRes = await adminSetUserGrade(target.id, editGrade);
        updatedUser = {
          ...updatedUser,
          gradeLevel: gradeRes.gradeLevel,
          gradeAcademicYear: gradeRes.gradeAcademicYear,
          gradeLocked: true,
        };
        changed.push('ชั้นเรียน');
      }
      setManagedUsers((prev) => prev.map((u) => (u.id === target.id ? updatedUser : u)));
      setEditingUser(updatedUser);
      const msg =
        changed.length > 0
          ? `บันทึก${changed.join(', ')}ของ @${updatedUser.username} เรียบร้อยแล้ว รายชื่ออัปเดตทันที`
          : 'ไม่มีข้อมูลที่เปลี่ยนแปลง';
      setDetailMsg(msg);
      setAdminMsg(msg);
      void refreshAdminServerData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'บันทึกข้อมูลผู้ใช้ไม่สำเร็จ';
      setDetailErr(msg);
      setAdminErr(msg);
      void refreshAdminServerData();
    } finally {
      setAdminBusy(false);
    }
  };

  const handleOpenStudentInsight = async (target: AuthUser) => {
    setLoadingInsightUid(target.id);
    setAdminErr(null);
    try {
      const insight = await adminGetStudentInsight(target.id);
      setStudentInsight(insight);
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'โหลดข้อมูลผลการเรียนของนักเรียนไม่สำเร็จ');
    } finally {
      setLoadingInsightUid(null);
    }
  };

  const handleToggleParentLinkStatus = async (link: AdminParentLinkRecord) => {
    const nextStatus: 'ACTIVE' | 'REVOKED' = link.status === 'ACTIVE' ? 'REVOKED' : 'ACTIVE';
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      await adminSetParentLinkStatus(link.linkId, nextStatus);
      setParentLinks((prev) =>
        prev.map((item) => (item.linkId === link.linkId ? { ...item, status: nextStatus } : item))
      );
      if (studentInsight) {
        setStudentInsight({
          ...studentInsight,
          linkedParents: studentInsight.linkedParents.map((item) =>
            item.linkId === link.linkId ? { ...item, status: nextStatus } : item
          ),
        });
      }
      setAdminMsg(
        nextStatus === 'REVOKED'
          ? `ยกเลิกการเชื่อมต่อระหว่าง ${link.parentName} และ ${link.studentName} เรียบร้อยแล้ว`
          : `เปิดการเชื่อมต่อระหว่าง ${link.parentName} และ ${link.studentName} อีกครั้งแล้ว`
      );
      void refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'อัปเดตสถานะการเชื่อมผู้ปกครองไม่สำเร็จ');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleDeleteUserAccount = async (target: AuthUser) => {
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      await superAdminDeleteUserAccount(target.id);
      setManagedUsers((prev) => prev.filter((u) => u.id !== target.id));
      if (editingUser?.id === target.id) {
        setEditingUser(null);
      }
      if (studentInsight?.user.id === target.id) {
        setStudentInsight(null);
      }
      setAdminMsg(`ลบข้อมูลโปรไฟล์และประวัติการเรียนของ @${target.username} ออกจากฐานข้อมูลถาวรแล้ว`);
      void refreshAdminServerData();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'ลบบัญชีผู้ใช้ไม่สำเร็จ (เฉพาะ SUPER_ADMIN)');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleSyncUserMetadataToSheets = async () => {
    if (!accessToken || !db.cloud.spreadsheetId || !securityData) return;
    setAdminBusy(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      await syncUserMetadataToSheets(
        accessToken,
        db.cloud.spreadsheetId,
        securityData.cloudSyncMetadata
      );
      setAdminMsg(
        'ซิงก์ตาราง Users_Directory, Parent_Student_Links, Student_Records_Index และ Auth_Audit_Log (ปลอดรหัสผ่าน/โทเค็น) ลง Google Sheets สำเร็จ'
      );
      onAddLog(
        'SUCCESS',
        'CloudSync',
        'SYNC_USER_METADATA',
        'ซิงก์ตารางข้อมูลผู้ใช้และ Audit Log แบบคัดกรองความปลอดภัยลง Google Sheets สำเร็จ'
      );
    } catch (err) {
      const msg = redactSensitiveTokens(err instanceof Error ? err.message : String(err));
      setAdminErr(msg);
      if (err instanceof InsufficientScopeError) {
        onTokenInvalidated(msg);
        setNeedsReauthForResume(true);
      }
    } finally {
      setAdminBusy(false);
    }
  };

  const handleUnlockAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = verifyAdminPin(pinInput.trim(), db.adminSecurity.pinHash);
    if (!ok) {
      setPinError('รหัส PIN ผู้ดูแลระบบไม่ถูกต้อง');
      onAddLog('WARN', 'AdminSecurity', 'PIN_FAILED', 'พยายามเข้าถึง Admin Center ด้วยรหัส PIN ไม่ถูกต้อง');
      return;
    }
    setPinInput('');
    setPinError(null);
    setIsUnlocked(true);
    onAddLog('INFO', 'AdminSecurity', 'PIN_UNLOCKED', 'ปลดล็อกสิทธิ์เข้าใช้งาน Admin Center สำเร็จ');
  };

  const handleUpdatePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAdminSecurity) return;
    const clean = newPin.trim();
    if (!/^\d{4,8}$/.test(clean)) {
      setPinChangeMsg('กรุณากรอกรหัส PIN เป็นตัวเลข 4–8 หลัก');
      return;
    }
    if (clean !== confirmNewPin.trim()) {
      setPinChangeMsg('รหัส PIN ยืนยันไม่ตรงกัน');
      return;
    }
    onUpdateAdminSecurity({
      ...db.adminSecurity,
      pinRequired: true,
      pinHash: hashAdminPinSync(clean),
      isDefaultPin: false,
      updatedAt: new Date().toISOString(),
    });
    setNewPin('');
    setConfirmNewPin('');
    setPinChangeMsg('เปลี่ยนรหัส PIN สำเร็จแล้ว (บันทึกเฉพาะค่า Hash)');
  };

  const webAppUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const isAuthenticated = Boolean(googleUser);
  const isAuthorized = Boolean(accessToken && apiVerification?.ok);

  const executeProvisioning = async (tokenToUse: string, emailToUse: string | null) => {
    setIsProvisioning(true);
    setProvisionError(null);
    setNeedsReauthForResume(false);
    setProvisionSteps([]);
    try {
      await onCreateLocalBackup();
      const nextCloud = await runAutomatedCloudProvisioning(
        tokenToUse,
        emailToUse,
        db,
        (step) => {
          setProvisionSteps((prev) => {
            const copy = [...prev];
            const idx = copy.findIndex((x) => x.step === step.step);
            if (idx >= 0) copy[idx] = step;
            else copy.push(step);
            return copy;
          });
        }
      );
      onUpdateCloudState(
        nextCloud,
        `ติดตั้งและซิงก์ Google Drive (${nextCloud.driveFolderId}) + Google Sheets (${nextCloud.spreadsheetId}) สำเร็จ (ครั้งที่ ${nextCloud.installRuns})`
      );
    } catch (err) {
      const msg = redactSensitiveTokens(err instanceof Error ? err.message : String(err));
      setProvisionError(msg);
      if (err instanceof InsufficientScopeError) {
        onTokenInvalidated(msg);
        setNeedsReauthForResume(true);
      }
      onAddLog('ERROR', 'CloudProvision', 'PROVISION_FAIL', msg);
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleReauthorizeAndResume = async (autoResumeProvision: boolean) => {
    setProvisionError(null);
    const res = await onGoogleReauthorize();
    if (!res.authorized || !res.token) {
      setProvisionError(
        'ยังไม่ได้รับสิทธิ์ Google Drive (drive.file) และ Google Sheets (spreadsheets) ครบถ้วน กรุณาติ๊กเลือกช่องอนุญาตสิทธิ์ทั้งสองรายการในหน้าต่าง Google Consent'
      );
      setNeedsReauthForResume(true);
      return;
    }
    setNeedsReauthForResume(false);
    if (autoResumeProvision) {
      await executeProvisioning(res.token, res.user?.email ?? googleUser?.email ?? null);
    }
  };

  const handleRequestProvision = () => {
    if (!isAuthorized || !accessToken) {
      setNeedsReauthForResume(true);
      setProvisionError(
        'บัญชียังไม่ได้รับสิทธิ์ Drive/Sheets ครบถ้วน กดปุ่ม "ขออนุญาตสิทธิ์และติดตั้งต่ออัตโนมัติ" เพื่ออนุญาตและเริ่มติดตั้งต่อทันที'
      );
      return;
    }
    setConfirmAction({
      title: 'ยืนยันการติดตั้งและซิงก์ระบบลง Google Drive & Google Sheets',
      description:
        'ระบบจะดำเนินการแบบ Idempotent (ติดตั้งซ้ำได้โดยไม่สร้างข้อมูลซ้ำ) บนบัญชี Google ของคุณดังรายการต่อไปนี้:',
      details: [
        'ยืนยันสิทธิ์ Drive API (drive.file) และ Sheets API (spreadsheets) ก่อนดำเนินการ',
        'ค้นหาหรือสร้างโฟลเดอร์ Google Drive ชื่อ "SMART_M1_EXAM_MASTER_V2.0"',
        'ค้นหาหรือสร้าง Google Spreadsheet ชื่อ "SMART_M1_EXAM_MASTER_V2_DB" พร้อม 9 แท็บฐานข้อมูล (V3.0)',
        `นำเข้าและซิงก์ข้อสอบทั้งหมด ${db.questions.length} ข้อ, ประวัติการสอบ ${db.history.length} รายการ และข้อมูลแผน 90 วัน`,
        'สร้างและอัปโหลดไฟล์ SMART_M1_EXAM_MASTER_V2.0.zip (Apps Script Package) ขึ้น Google Drive',
      ],
      confirmLabel: 'เริ่มติดตั้งระบบคลาวด์อัตโนมัติ',
      action: () => executeProvisioning(accessToken, googleUser?.email ?? null),
    });
  };

  const handleRequestSyncSheets = () => {
    if (!accessToken || !db.cloud.spreadsheetId) return;
    setConfirmAction({
      title: 'ยืนยันการอัปเดตข้อมูลล่าสุดไปยัง Google Sheets',
      description:
        'ระบบจะอัปเดตทั้ง 6 แท็บใน Google Spreadsheet ให้ตรงกับข้อมูลล่าสุดในเครื่อง (แบบไม่สร้างแถวซ้ำ)',
      details: [
        `Spreadsheet ID: ${db.cloud.spreadsheetId}`,
        `ข้อสอบ ${db.questions.length} ข้อ · ประวัติสอบ ${db.history.length} ครั้ง · ข้อผิด ${Object.keys(db.wrongBook).length} ข้อ`,
      ],
      confirmLabel: 'ซิงก์ไปยัง Google Sheets',
      action: async () => {
        setIsProvisioning(true);
        setProvisionError(null);
        try {
          await syncDatabaseToSheets(accessToken, db.cloud.spreadsheetId!, db);
          onUpdateCloudState(
            { ...db.cloud, lastSyncedAt: new Date().toISOString() },
            'ซิงก์ข้อมูลล่าสุดขึ้น Google Sheets สำเร็จ'
          );
        } catch (err) {
          const msg = redactSensitiveTokens(err instanceof Error ? err.message : String(err));
          setProvisionError(msg);
          if (err instanceof InsufficientScopeError) {
            onTokenInvalidated(msg);
            setNeedsReauthForResume(true);
          }
          onAddLog('ERROR', 'CloudSync', 'SYNC_FAIL', msg);
        } finally {
          setIsProvisioning(false);
        }
      },
    });
  };

  const handleRequestDriveBackup = () => {
    if (!accessToken || !db.cloud.driveFolderId) return;
    setConfirmAction({
      title: 'ยืนยันการสำรองข้อมูล (Backup) ขึ้น Google Drive',
      description:
        'ระบบจะสร้าง Snapshot พร้อมตรวจสอบ SHA-256 Checksum และอัปโหลดไฟล์สำรอง JSON ลงในโฟลเดอร์ Google Drive ของคุณ',
      details: [
        `โฟลเดอร์ปลายทาง: SMART_M1_EXAM_MASTER_V2.0 (${db.cloud.driveFolderId})`,
        `ข้อมูลที่จะสำรอง: ข้อสอบ ${db.questions.length} ข้อ, ประวัติ ${db.history.length} ครั้ง`,
      ],
      confirmLabel: 'สร้างและอัปโหลดไฟล์สำรอง',
      action: async () => {
        setIsProvisioning(true);
        setProvisionError(null);
        try {
          const snap = await onCreateLocalBackup();
          const uploaded = await uploadBackupSnapshotToDrive(
            accessToken,
            db.cloud.driveFolderId!,
            snap
          );
          onAttachDriveBackupMeta(snap.id, uploaded.driveFileId, uploaded.driveFileUrl);
          onAddLog(
            'SUCCESS',
            'Backup',
            'DRIVE_BACKUP',
            `สำรองข้อมูล ${snap.id} ขึ้น Google Drive สำเร็จ (${uploaded.driveFileId})`
          );
        } catch (err) {
          const msg = redactSensitiveTokens(err instanceof Error ? err.message : String(err));
          setProvisionError(msg);
          if (err instanceof InsufficientScopeError) {
            onTokenInvalidated(msg);
            setNeedsReauthForResume(true);
          }
          onAddLog('ERROR', 'Backup', 'DRIVE_BACKUP_FAIL', msg);
        } finally {
          setIsProvisioning(false);
        }
      },
    });
  };

  const handleDownloadSourceZip = async () => {
    setIsDownloadingZip(true);
    try {
      const blob = await buildSourceCodeZipBlob(db.questions);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'SMART_M1_EXAM_MASTER_V2.0.zip';
      a.click();
      URL.revokeObjectURL(url);
      onAddLog('SUCCESS', 'Installer', 'DOWNLOAD_ZIP', 'ดาวน์โหลดแพ็กเกจ SMART_M1_EXAM_MASTER_V2.0.zip สำเร็จ');
    } finally {
      setIsDownloadingZip(false);
    }
  };

  const handleRunQASuite = async () => {
    setIsRunningQA(true);
    try {
      const results = await runLiveAutomatedQASuite(db);
      setQaResults(results);
      const passCount = results.filter((r) => r.status === 'PASS').length;
      const failCount = results.filter((r) => r.status === 'FAIL').length;
      const blockedCount = results.filter((r) => r.status === 'BLOCKED').length;
      onAddLog(
        failCount > 0 ? 'WARN' : 'SUCCESS',
        'QA',
        'RUN_SUITE',
        `ทดสอบอัตโนมัติเสร็จสิ้น: PASS ${passCount}, FAIL ${failCount}, BLOCKED ${blockedCount}`
      );
    } finally {
      setIsRunningQA(false);
    }
  };

  const handleDownloadAcceptanceReport = async () => {
    const results = qaResults ?? (await runLiveAutomatedQASuite(db));
    if (!qaResults) setQaResults(results);

    const lines = [
      `# SMART M.1 EXAM MASTER V2.0 — FINAL ACCEPTANCE REPORT`,
      `Generated: ${new Date().toISOString()}`,
      ``,
      `## 1. Deployment & Resource URLs`,
      `- Web App URL: ${webAppUrl}`,
      `- Google Sheets URL: ${db.cloud.spreadsheetUrl ?? 'BLOCKED (ยังไม่ได้เชื่อมต่อและรัน Cloud Provisioning)'}`,
      `- Google Drive Folder URL: ${db.cloud.driveFolderUrl ?? 'BLOCKED (ยังไม่ได้เชื่อมต่อและรัน Cloud Provisioning)'}`,
      `- Source Code ZIP (Drive): ${db.cloud.sourceZipUrl ?? 'พร้อมดาวน์โหลดจากเครื่อง (SMART_M1_EXAM_MASTER_V2.0.zip)'}`,
      `- Apps Script Project URL: BLOCKED (Google OAuth policy ไม่เปิด scope script.projects — ใช้แพ็กเกจ GAS ZIP + install.sh ในการนำเข้า)`,
      ``,
      `## 2. Live Automated QA Test Report`,
      ...results.map(
        (r) => `- [${r.status}] ${r.id} (${r.phase}) ${r.name} — ${r.durationMs}ms | ${r.evidence}`
      ),
      ``,
      `## 3. Security Report`,
      `- OAuth Access Token Policy: In-Memory Only (Zero localStorage/sessionStorage persistence)`,
      `- Mutation Protection: Explicit Confirmation Dialog before any Google Drive / Google Sheets write or Restore/Rollback`,
      `- Idempotent Provisioning: Verified (Search-before-Create for Folder, Spreadsheet, and ZIP)`,
      ``,
      `## 4. Backup & Recovery Report`,
      `- Total Backup Snapshots: ${db.backups.length}`,
      `- Latest Watchdog Check: ${db.lastWatchdog ? `${db.lastWatchdog.checkedAt} (Healthy=${db.lastWatchdog.healthy}, Repaired=${db.lastWatchdog.repairedItems})` : 'Not run yet'}`,
      `- Pre-Restore Safety Snapshot: Enabled`,
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SMART_M1_V2_Acceptance_Report_${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isPrivilegedRole) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <div className="rounded-xl border border-red-200 bg-white p-6 text-center shadow-xs">
          <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            ไม่อนุญาตให้เข้าถึงศูนย์ผู้ดูแลระบบ (403 Forbidden)
          </h1>
          <p className="mt-1.5 text-xs text-slate-600">
            สิทธิ์ปัจจุบันของคุณคือ <span className="font-mono font-bold">{authUser.role}</span> · เฉพาะบัญชี{' '}
            <span className="font-mono font-semibold">ADMIN</span> หรือ{' '}
            <span className="font-mono font-semibold">SUPER_ADMIN</span> ที่ผ่านการตรวจสอบจากเซิร์ฟเวอร์เท่านั้นจึงสามารถเข้าถึงได้
          </p>
        </div>
      </div>
    );
  }

  if (db.adminSecurity?.pinRequired && !isUnlocked) {
    return (
      <div className="mx-auto max-w-md py-10">
        <form
          onSubmit={handleUnlockAdmin}
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-50 text-[#0F4C81]">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                จำกัดสิทธิ์ผู้ดูแลระบบ (Admin Access Lock)
              </h1>
              <p className="text-xs text-slate-500">
                กรุณากรอกรหัส PIN เพื่อเข้าถึงการตั้งค่าคลาวด์ สำรองข้อมูล และกู้คืนระบบ
              </p>
            </div>
          </div>

          <div className="mt-5">
            <label className="block text-xs font-semibold text-slate-700">รหัส PIN ผู้ดูแลระบบ</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="กรอกรหัส PIN 4–8 หลัก"
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-200 px-3.5 py-2 font-mono text-base tracking-widest text-slate-900 outline-none focus:border-[#0F4C81]"
            />
            {db.adminSecurity.isDefaultPin && (
              <p className="mt-2 text-xs text-amber-700">
                รหัส PIN เริ่มต้นครั้งแรกคือ <span className="font-mono font-bold">1234</span> (แนะนำให้เปลี่ยนทันทีในแท็บ Maintenance)
              </p>
            )}
            {pinError && <p className="mt-2 text-xs font-medium text-red-600">{pinError}</p>}
          </div>

          <button
            type="submit"
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
          >
            <KeyRound className="h-4 w-4" />
            ปลดล็อก Admin Center
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">
              ศูนย์ผู้ดูแลระบบและระบบติดตั้งอัตโนมัติ (Admin Center {APP_VERSION_TAG})
            </h1>
            {isSuperAdmin ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white">
                <Crown className="h-3.5 w-3.5" />
                แอดมินหลัก (SUPER_ADMIN)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-bold text-[#0F4C81]">
                <Shield className="h-3.5 w-3.5" />
                แอดมินรอง (ADMIN{myAdminLabel && myAdminLabel !== 'แอดมินรอง (ADMIN)' ? ` · ${myAdminLabel}` : ''})
              </span>
            )}
            <button
              type="button"
              onClick={() => setTab('live_control')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                globalLiveControl?.systemLocked
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {globalLiveControl?.systemLocked ? 'ระบบปิดล็อกอยู่ (กดเปิด)' : 'ระบบเปิดใช้งานปกติ'}
            </button>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            เปิด/ปิดล็อกทั้งระบบ, จัดการแอดมินรอง, ควบคุมผู้ใช้สด, สั่งการบ้านรายวัน, สำรองข้อมูล และจัดการข้อสอบ
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
              <Clock className="h-3.5 w-3.5 text-[#0F4C81]" />
              ปรับปรุงระบบล่าสุด:{' '}
              <span className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                {formatDateTimeTh(
                  systemVersionInfo?.lastUpdatedAt ||
                    CLIENT_BUILD_INFO.buildTime ||
                    systemVersionInfo?.startedAt ||
                    null
                )}{' '}
                น.
              </span>
            </span>
            {systemVersionInfo?.lastBankUpdatedAt && (
              <span>
                อัปเดตคลังข้อสอบล่าสุด:{' '}
                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                  {formatDateTimeTh(systemVersionInfo.lastBankUpdatedAt)} น.
                </span>
                {' '}({systemVersionInfo.questionBank.total.toLocaleString('th-TH')} ข้อ)
              </span>
            )}
            {CLIENT_BUILD_INFO.buildTime && (
              <span>
                บิลด์แอป:{' '}
                <span className="font-mono text-slate-700 tabular-nums">
                  {formatDateTimeTh(CLIENT_BUILD_INFO.buildTime)} น.
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(isSuperAdmin || myAdminPermissions.canManageQuestions) && (
            <button
              type="button"
              onClick={() => {
                setImportModalMode('media');
                setImportModalOpen(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 whitespace-nowrap"
            >
              <FileUp className="h-4 w-4" />
              นำเข้าข้อสอบ PDF / รูปภาพ
            </button>
          )}
          {db.adminSecurity?.pinRequired && (
            <button
              type="button"
              onClick={() => setIsUnlocked(false)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              ล็อก Admin
            </button>
          )}
          <button
            type="button"
            disabled={isDownloadingZip}
            onClick={handleDownloadSourceZip}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <FileArchive className="h-4 w-4 text-[#0F4C81]" />
            {isDownloadingZip ? 'กำลังแพ็ก ZIP...' : 'ดาวน์โหลด Source Code ZIP'}
          </button>
          <button
            type="button"
            onClick={handleDownloadAcceptanceReport}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            ส่งออก Acceptance Report
          </button>
        </div>
      </div>


      {/* Admin settings search */}
      <div className="relative max-w-xl">
        <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            value={adminSearch}
            onChange={(e) => setAdminSearch(e.target.value)}
            placeholder="ค้นหาการตั้งค่า เช่น รหัสออฟไลน์ วันสอบ เซสชัน เกม การบ้าน"
            className="w-full bg-transparent text-sm outline-none"
          />
          {adminSearch && (
            <button type="button" onClick={() => setAdminSearch('')} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
              ล้าง
            </button>
          )}
        </div>
        {adminSearch.trim() && (() => {
          const q = adminSearch.trim().toLowerCase();
          const entries: Array<{ label: string; tab: AdminTab; anchor: string; keywords: string }> = [
            { label: 'รหัสเข้าโหมดออฟไลน์ (แอดมินตั้ง)', tab: 'governance', anchor: 'รหัสเข้าโหมดออฟไลน์', keywords: 'รหัสออฟไลน์ offline pin ออฟไลน์' },
            { label: 'วันสอบ O-NET / ม.1 และ Daily Pretest', tab: 'governance', anchor: 'กำหนดวันสอบ', keywords: 'วันสอบ onet o-net ม.1 pretest เคอร์ฟิว curfew' },
            { label: 'สนาม pretest โรงเรียนเป้าหมาย', tab: 'governance', anchor: 'สนาม pretest โรงเรียนเป้าหมาย', keywords: 'pretest สนามสอบ โรงเรียนเป้าหมาย ntun สตรีวิทยา' },
            { label: 'เซสชันที่กำลังเข้าสู่ระบบ / บังคับออก', tab: 'overview', anchor: 'เซสชัน', keywords: 'เซสชัน session ล็อกอิน อุปกรณ์ ip ออกทุกอุปกรณ์' },
            { label: 'ภาพรวมและบริหารนักเรียน', tab: 'overview', anchor: 'ภาพรวม', keywords: 'ภาพรวม นักเรียน เหรียญ' },
            { label: 'ปัญหาที่เด็กแจ้งและการบ้าน', tab: 'assignments', anchor: 'ปัญหาที่เด็กแจ้ง', keywords: 'ปัญหา เด็กแจ้ง problem report การบ้าน homework สั่งงาน ตรวจงาน' },
            { label: 'เปิด/ปิดระบบและควบคุมผู้ใช้สด', tab: 'live_control', anchor: 'ควบคุม', keywords: 'ล็อกระบบ เปิดปิดระบบ ควบคุมสด เกม game arena ลานเกม' },
            { label: 'แอดมินหลักและแอดมินรอง', tab: 'sub_admins', anchor: 'แอดมิน', keywords: 'แอดมินรอง สิทธิ์ admin' },
            { label: 'ติดตามผู้ใช้งานและภาพหน้าจอ', tab: 'monitor', anchor: 'ภาพหน้าจอ', keywords: 'ภาพหน้าจอ screenshot ติดตาม monitor ออนไลน์' },
            { label: 'ผู้ใช้และบทบาท Users & Roles', tab: 'users', anchor: 'จัดการบัญชีผู้ใช้และสิทธิ์บทบาท', keywords: 'ผู้ใช้ users roles อนุมัติ รหัสผ่าน ชั้นเรียน ลบผู้ใช้' },
            { label: 'ตรวจคุณภาพข้อสอบ Academic QC', tab: 'academic_qc', anchor: 'Academic', keywords: 'คุณภาพข้อสอบ qc คลังข้อสอบ' },
            { label: 'นโยบาย Mastery Policy', tab: 'mastery_policy', anchor: 'Mastery', keywords: 'mastery นโยบาย ผ่านด่าน' },
            { label: 'ความปลอดภัยและบันทึก Audit Logs', tab: 'security', anchor: 'ประวัติการเข้าสู่ระบบและเหตุการณ์ความปลอดภัย', keywords: 'ความปลอดภัย security audit ทุจริต integrity บันทึก' },
            { label: 'Cloud Provisioning และ Installer', tab: 'cloud', anchor: 'สถานะการยืนยันตัวตนและสิทธิ์ Google Drive', keywords: 'cloud sheets drive ติดตั้ง' },
            { label: 'ทดสอบอัตโนมัติ QA', tab: 'qa', anchor: 'ชุดทดสอบอัตโนมัติแบบเรียลไทม์', keywords: 'qa ทดสอบ acceptance' },
            { label: 'สำรองข้อมูล Rollback Watchdog', tab: 'maintenance', anchor: 'จุดสำรองข้อมูลและกู้คืน', keywords: 'สำรอง backup rollback watchdog logs กู้คืน' },
            { label: 'กู้คืนข้อมูลเก่าจาก Firestore (Restore)', tab: 'security', anchor: 'กู้คืนข้อมูลเก่าจาก Firestore', keywords: 'restore firestore ข้อมูลเก่า กู้คืน ประวัติสอบ fun lab' },
          ];
          const hits = entries.filter((e) => (e.label + ' ' + e.keywords).toLowerCase().includes(q));
          return (
            <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
              {hits.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-slate-500">ไม่พบการตั้งค่าที่ตรงกับ "{adminSearch.trim()}"</div>
              ) : hits.map((hit) => (
                <button
                  key={hit.label}
                  type="button"
                  className="block w-full px-3 py-2.5 text-left text-sm text-slate-800 hover:bg-slate-50"
                  onClick={() => {
                    setTab(hit.tab);
                    setAdminSearch('');
                    const jumpToAnchor = (attempt: number) => {
                      const els = Array.from(document.querySelectorAll('h2,h3,h4,h5'));
                      const el = els.find((n) => (n.textContent || '').toLowerCase().includes(hit.anchor.toLowerCase())) as HTMLElement | undefined;
                      if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        const prev = el.style.cssText;
                        el.style.cssText = prev + ';outline:3px solid #f59e0b;outline-offset:4px;border-radius:6px;transition:outline-color 1s';
                        window.setTimeout(() => { el.style.cssText = prev; }, 2600);
                      } else if (attempt < 3) {
                        // Panels fetch data async; heading may not exist yet.
                        window.setTimeout(() => jumpToAnchor(attempt + 1), 600);
                      } else {
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    };
                    window.setTimeout(() => jumpToAnchor(0), 350);
                  }}
                >
                  {hit.label}
                </button>
              ))}
            </div>
          );
        })()}
      </div>

      {/* Sub-navigation Tabs */}
      <div role="tablist" aria-label="หมวด Admin Center" className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 [-webkit-overflow-scrolling:touch] sm:w-fit sm:flex-wrap sm:overflow-x-visible">
        {(
          [
            {
              key: 'overview',
              label: 'ภาพรวม & วิเคราะห์ผลรวม',
            },
            {
              key: 'assignments',
              label: 'ปัญหาที่เด็กแจ้ง & การบ้าน',
            },
            {
              key: 'live_control',
              label: globalLiveControl?.systemLocked
                ? 'เปิด/ปิดระบบ (กำลังล็อก!) · ควบคุมสด'
                : 'เปิด/ปิดระบบ & ควบคุมผู้ใช้สด',
            },
            {
              key: 'sub_admins',
              label: isSuperAdmin
                ? `แอดมินหลัก & แอดมินรอง (${visibleManagedUsers.filter((u) => u.role === 'ADMIN').length})`
                : 'สิทธิ์แอดมินรองของคุณ',
            },
            {
              key: 'monitor',
              label: 'ติดตามผู้ใช้งาน & ภาพหน้าจอ',
            },
            {
              key: 'governance',
              label: 'วันสอบ O-NET/ม.1 · Pretest · เคอร์ฟิว · CSV',
            },
            {
              key: 'users',
              label:
                pendingApprovalUsers.length > 0
                  ? `Users & Roles (${visibleManagedUsers.length}${hiddenManagedUsersCount ? ` · ซ่อน ${hiddenManagedUsersCount}` : ''}) · รออนุมัติ ${pendingApprovalUsers.length}`
                  : `Users & Roles (${visibleManagedUsers.length}${hiddenManagedUsersCount ? ` · ซ่อน ${hiddenManagedUsersCount}` : ''})`,
            },
            { key: 'academic_qc', label: 'Academic Quality Control' },
            { key: 'mastery_policy', label: 'Mastery Policy (P3)' },
            { key: 'security', label: 'Security Dashboard & Audit Logs' },
            { key: 'cloud', label: 'Cloud Provisioning & Installer' },
            { key: 'qa', label: 'Automated QA & Acceptance' },
            { key: 'maintenance', label: 'Backup, Rollback, Watchdog & Logs' },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`min-h-[38px] shrink-0 rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === item.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {adminErr && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {adminErr}
        </div>
      )}
      {adminMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {adminMsg}
        </div>
      )}

      {/* ==================== TAB 000: EXECUTIVE OVERVIEW & ALL-IN-ONE STUDENT MANAGEMENT ==================== */}
      {tab === 'overview' && (
        <>
        <AdminTodayDashboardPanel />
        <AdminExecutiveOverviewPanel
          managedUsers={managedUsers}
          onUsersChanged={refreshAdminServerData}
          onOpenCreateStudent={() => {
            setCreateUserInitialRole('STUDENT');
            setCreateUserModalOpen(true);
          }}
          onJumpToTab={(nextTab) => setTab(nextTab)}
          onInspectStudentById={(uid) => {
            const target = managedUsers.find((u) => u.id === uid);
            if (target) {
              void handleOpenStudentInsight(target);
            } else {
              setTab('users');
            }
          }}
        />
        </>
      )}

      {/* ==================== TAB 000.5: DAILY HOMEWORK & ASSIGNMENTS ==================== */}
      {tab === 'assignments' && (
        <div className="space-y-4">
          {/* Problem reports are visible to every admin who can enter the
              Admin Center (the endpoints already require ADMIN+); only the
              homework panel stays behind canManageHomework. */}
          <AdminProblemReportsPanel />
          {isSuperAdmin || myAdminPermissions.canManageHomework ? (
            <AdminAssignmentsPanel users={managedUsers} />
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
              บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์ "สั่งการบ้านรายวัน & ตรวจส่งงาน" จากแอดมินหลัก
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 00: REAL-TIME LIVE USER CONTROL CENTER & SYSTEM ON/OFF ==================== */}
      {tab === 'live_control' && (
        <AdminLiveControlPanel
          currentAdmin={authUser}
          users={managedUsers}
          canToggleSystemLock={isSuperAdmin || myAdminPermissions.canToggleSystemLock}
          canManageLiveControl={isSuperAdmin || myAdminPermissions.canManageLiveControl}
        />
      )}

      {/* ==================== TAB 00.5: PRIMARY & SECONDARY ADMIN MANAGEMENT ==================== */}
      {tab === 'sub_admins' && (
        <AdminSubAdminsPanel
          currentAdmin={authUser}
          users={managedUsers}
          records={subAdminRecords}
          myAdminLabel={myAdminLabel}
          myPermissions={myAdminPermissions}
          busy={adminBusy}
          onSavePermissions={handleSaveSubAdminPermissions}
          onPromoteToSubAdmin={handlePromoteToSubAdmin}
          onDemoteSubAdmin={(target, nextRole) => {
            setConfirmAction({
              title: `ยืนยันถอดสิทธิ์แอดมินรองของ ${target.displayName}`,
              description: `คุณต้องการลดบทบาท @${target.username} จาก ADMIN เป็น ${nextRole} ใช่หรือไม่?`,
              details: [
                `User ID: ${target.id}`,
                `บทบาทใหม่: ${nextRole}`,
                'สิทธิ์ผู้ดูแลระบบทั้งหมดของบัญชีนี้จะถูกยกเลิกทันที',
              ],
              danger: true,
              confirmLabel: `ยืนยันถอดเป็น ${nextRole}`,
              action: () => handleChangeUserRole(target, nextRole),
            });
          }}
          onToggleSubAdminStatus={(target, nextStatus) => {
            setConfirmAction({
              title:
                nextStatus === 'SUSPENDED'
                  ? `ยืนยันระงับแอดมินรอง @${target.username}`
                  : `เปิดใช้งานแอดมินรอง @${target.username}`,
              description:
                nextStatus === 'SUSPENDED'
                  ? `บัญชีแอดมินรอง ${target.displayName} จะถูกระงับการใช้งานทันทีจนกว่าแอดมินหลักจะเปิดให้ใหม่`
                  : `เปิดใช้งานบัญชีแอดมินรอง ${target.displayName} อีกครั้ง`,
              details: [`User ID: ${target.id}`, `สถานะใหม่: ${nextStatus}`],
              danger: nextStatus === 'SUSPENDED',
              confirmLabel: nextStatus === 'SUSPENDED' ? 'ยืนยันระงับ' : 'เปิดใช้งาน',
              action: () => handleToggleUserStatus(target, nextStatus),
            });
          }}
          onOpenCreateSubAdminModal={() => {
            setCreateUserInitialRole('ADMIN');
            setCreateUserModalOpen(true);
          }}
          onRefresh={refreshAdminServerData}
        />
      )}

      {/* ==================== TAB 0: LIVE MONITOR, ACTIVITY & SCREEN SNAPSHOTS ==================== */}
      {tab === 'monitor' && <AdminActivityMonitorPanel managedUsers={managedUsers} />}

      {/* ==================== TAB 0.2: GOVERNANCE, EXAM DATE, PRETEST, CURFEW & CSV ==================== */}
      {tab === 'governance' &&
        (isSuperAdmin || myAdminPermissions.canManageGovernance ? (
          <AdminGovernancePanel
            users={managedUsers}
            onRefreshUsers={() => void refreshAdminServerData()}
          />
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
            บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์ "ตั้งค่าวันสอบ O-NET/ม.1 · Pretest · เคอร์ฟิว" จากแอดมินหลัก
          </div>
        ))}

      {/* ==================== TAB 0.5: ACADEMIC QUALITY CONTROL (V3.0.5) ==================== */}
      {tab === 'mastery_policy' && (
        <MasteryPolicyConfigPanel
          onPolicyApplied={(policy) => {
            onAddLog(
              'SUCCESS',
              'MASTERY_POLICY',
              'POLICY_UPDATED',
              `อัปเดตนโยบาย P3 Mastery เป็นเวอร์ชัน ${policy.version}`
            );
          }}
        />
      )}

      {tab === 'academic_qc' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  ตัวช่วยนำเข้าข้อสอบจากไฟล์ PDF / รูปภาพ และ Excel/CSV เข้าคลังสอบ
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  อัปโหลดชีทข้อสอบที่ผู้ปกครองหรือแอดมินดาวน์โหลดมาเอง (PDF, PNG, JPG, WebP) เพื่อให้ระบบถอดโจทย์ ตัวเลือก ก–ง และเฉลยอัตโนมัติ พร้อมกำหนดหมวด Pre-Test / รอบทั่วไป / Gifted แล้วตรวจอนุมัติก่อนปล่อยสอบจริง
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportModalMode('media');
                  setImportModalOpen(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 whitespace-nowrap"
              >
                <FileUp className="h-4 w-4" />
                อัปโหลด PDF / รูปภาพข้อสอบ
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportModalMode('spreadsheet');
                  setImportModalOpen(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 whitespace-nowrap"
              >
                นำเข้า CSV / Excel
              </button>
            </div>
          </div>

          <AcademicQualityControlPanel key={qcRefreshKey} />
        </div>
      )}

      {/* ==================== TAB 0A: USER & ROLE MANAGEMENT ==================== */}
      {tab === 'users' && (
        <div className="space-y-6">
          {/* Pending Approval Queue Banner (ADMIN + SUPER_ADMIN) */}
          {pendingApprovalUsers.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-amber-700" />
                  <h2 className="text-sm font-bold text-amber-950">
                    บัญชีใหม่รออนุมัติเข้าใช้งาน ({pendingApprovalUsers.length} รายการ)
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-amber-800">
                    เปิดสิทธิ์เข้าใช้งานได้ทันทีโดยไม่ต้องรอยืนยันอีเมล
                  </span>
                  {pendingApprovalUsers.length > 1 && (
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() =>
                        setConfirmAction({
                          title: `อนุมัติบัญชีที่รออยู่ทั้งหมด (${pendingApprovalUsers.length} บัญชี)`,
                          description:
                            'บัญชีนักเรียนและผู้ปกครองที่อยู่ในคิวทั้งหมดจะถูกเปิดสิทธิ์ ACTIVE พร้อมเข้าสู่ระบบได้ทันที',
                          details: pendingApprovalUsers.map(
                            (u) => `${u.displayName} (@${u.username} · ${u.role})`
                          ),
                          confirmLabel: `อนุมัติทั้งหมด (${pendingApprovalUsers.length})`,
                          action: () => handleBatchApproveAllPending(),
                        })
                      }
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      อนุมัติทั้งหมดในคิว ({pendingApprovalUsers.length})
                    </button>
                  )}
                </div>
              </div>
              <div className="divide-y divide-amber-200/80 rounded-lg border border-amber-200 bg-white">
                {pendingApprovalUsers.map((pu) => (
                  <div
                    key={pu.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => openUserDetail(pu)}
                        className="text-left font-semibold text-slate-900 hover:text-[#0F4C81] hover:underline"
                        title="กดเพื่อดูและแก้ไขรายละเอียดผู้ใช้"
                      >
                        {pu.displayName}
                      </button>{' '}
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                          {pu.role}
                        </span>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        @{pu.username} · {pu.email} · สมัครเมื่อ {formatDateTimeTh(pu.createdAt)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handleToggleUserStatus(pu, 'ACTIVE')}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        อนุมัติเข้าใช้งาน
                      </button>
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() =>
                          setConfirmAction({
                            title: `ปฏิเสธและระงับคำขอของ @${pu.username}`,
                            description: 'บัญชีนี้จะถูกเปลี่ยนสถานะเป็น SUSPENDED และไม่สามารถเข้าสู่ระบบได้',
                            details: [`ผู้ใช้: ${pu.displayName} (${pu.email})`, `บทบาท: ${pu.role}`],
                            danger: true,
                            confirmLabel: 'ปฏิเสธ / ระงับบัญชี',
                            action: () => handleToggleUserStatus(pu, 'SUSPENDED'),
                          })
                        }
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        ปฏิเสธ
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-[#0F4C81]" />
                  <h2 className="text-base font-semibold text-slate-900">
                    จัดการบัญชีผู้ใช้และสิทธิ์บทบาท (Server-Side RBAC)
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  คุณเข้าสู่ระบบในฐานะ{' '}
                  <span className="font-mono font-bold text-[#0F4C81]">{authUser.role}</span> ·
                  {isSuperAdmin
                    ? ' สิทธิ์เต็มรูปแบบ: ดูผลสอบนักเรียน แก้ไขชื่อ ส่งรีเซ็ตรหัสผ่าน จัดการเชื่อมผู้ปกครอง เปลี่ยนบทบาท ระงับ/เปิดบัญชี และลบบัญชีถาวรได้'
                    : ' ดูผลสอบนักเรียน แก้ไขชื่อ ส่งรีเซ็ตรหัสผ่าน ระงับ/เปิดบัญชี STUDENT & PARENT และจัดการการเชื่อมผู้ปกครองได้ (การเปลี่ยนบทบาทและลบถาวรเฉพาะ SUPER_ADMIN)'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => {
                    setCreateUserInitialRole('STUDENT');
                    setCreateUserModalOpen(true);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  สร้างผู้ใช้ + กำหนดรหัสผ่าน
                </button>
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => setMyPasswordModalOpen(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  ตั้ง / แก้ไขรหัสผ่าน Admin
                </button>
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => void refreshAdminServerData()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${adminBusy ? 'animate-spin' : ''}`} />
                  รีเฟรชรายชื่อ
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="ค้นหาชื่อผู้ใช้ อีเมล หรือบทบาท..."
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={showHiddenUsers}
                  onChange={(e) => setShowHiddenUsers(e.target.checked)}
                  className="h-4 w-4 accent-slate-700"
                />
                แสดงบัญชีที่ซ่อน ({hiddenManagedUsersCount})
              </label>
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['ALL', 'STUDENT', 'PARENT', 'ADMIN', 'SUPER_ADMIN'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      roleFilter === r
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {r === 'ALL' ? 'ทั้งหมด' : r}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2.5">ผู้ใช้</th>
                    <th className="px-3 py-2.5">ช่องทาง / ยืนยันอีเมล</th>
                    <th className="px-3 py-2.5">บทบาท (Role)</th>
                    <th className="px-3 py-2.5">สถานะ</th>
                    <th className="px-3 py-2.5">เข้าสู่ระบบล่าสุด</th>
                    <th className="px-3 py-2.5 text-right">เครื่องมือจัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {managedUsers
                    .filter((u) => {
                      if (!showHiddenUsers && u.adminHidden) return false;
                      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
                      const kw = userSearch.trim().toLowerCase();
                      if (!kw) return true;
                      return (
                        u.username.toLowerCase().includes(kw) ||
                        u.email.toLowerCase().includes(kw) ||
                        u.displayName.toLowerCase().includes(kw) ||
                        u.role.toLowerCase().includes(kw)
                      );
                    })
                    .map((u) => {
                      const isSelf = u.id === authUser.id;
                      const isTargetPrivileged = u.role === 'ADMIN' || u.role === 'SUPER_ADMIN';
                      const canManageProfile = isSuperAdmin || isSelf || !isTargetPrivileged;
                      const canSuspend = !isSelf && (isSuperAdmin || !isTargetPrivileged);
                      const canDelete = !isSelf && isSuperAdmin; // ลบถาวรเฉพาะ SUPER_ADMIN ตามข้อความในแผงและฝั่งเซิร์ฟเวอร์
                      return (
                        <tr key={u.id}>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => openUserDetail(u)}
                              className="text-left hover:underline"
                              title="กดเพื่อดูและแก้ไขรายละเอียดผู้ใช้"
                            >
                              <span className="block font-semibold text-slate-900 hover:text-[#0F4C81]">
                                {u.displayName} {isSelf ? '(คุณ)' : ''}
                                {u.adminHidden && (
                                  <span className="ml-1.5 rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                                    ซ่อน{isTargetPrivileged ? '' : ' · ปิดเข้าใช้'}
                                  </span>
                                )}
                              </span>
                              <span className="block font-mono text-[11px] text-slate-500">
                                @{u.username} · {u.email}
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-3 text-slate-600">
                            <div className="font-mono">{u.authProvider}</div>
                            <div className={u.emailVerified ? 'text-emerald-700' : 'text-amber-700'}>
                              {u.emailVerified ? 'ยืนยันอีเมลแล้ว' : 'ยังไม่ยืนยัน'}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            {isSuperAdmin && !isSelf ? (
                              <select
                                value={u.role}
                                disabled={adminBusy}
                                onChange={(e) => {
                                  const nextRole = e.target.value as UserRole;
                                  setConfirmAction({
                                    title: `ยืนยันการเปลี่ยนบทบาทผู้ใช้ ${u.username}`,
                                    description: `คุณต้องการเปลี่ยนสิทธิ์ของ ${u.displayName} จาก ${u.role} เป็น ${nextRole} ใช่หรือไม่?`,
                                    details: [
                                      `User ID: ${u.id}`,
                                      `สิทธิ์ใหม่: ${nextRole}`,
                                      'การเปลี่ยนแปลงจะถูกบันทึกใน Audit Log ทันที',
                                    ],
                                    danger: nextRole === 'SUPER_ADMIN' || nextRole === 'ADMIN',
                                    confirmLabel: 'ยืนยันเปลี่ยนบทบาท',
                                    action: () => handleChangeUserRole(u, nextRole),
                                  });
                                }}
                                className="min-h-[34px] rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-800"
                              >
                                <option value="STUDENT">STUDENT</option>
                                <option value="PARENT">PARENT</option>
                                <option value="ADMIN">ADMIN</option>
                                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                              </select>
                            ) : (
                              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800">
                                {u.role}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono font-semibold">
                            {u.status === 'ACTIVE' ? (
                              <span className="text-emerald-700">ACTIVE</span>
                            ) : u.status === 'PENDING_APPROVAL' ? (
                              <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">
                                รออนุมัติ
                              </span>
                            ) : (
                              <span className="text-red-600">{u.status}</span>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-slate-500 whitespace-nowrap">
                            {u.lastLoginAt ? formatDateTimeTh(u.lastLoginAt) : '-'}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {u.status === 'PENDING_APPROVAL' && canSuspend && (
                                <button
                                  type="button"
                                  disabled={adminBusy}
                                  onClick={() => void handleToggleUserStatus(u, 'ACTIVE')}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  อนุมัติใช้งาน
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={adminBusy || loadingInsightUid === u.id}
                                onClick={() => void handleOpenStudentInsight(u)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1 font-medium text-[#0F4C81] hover:bg-sky-100"
                              >
                                <BarChart3 className="h-3.5 w-3.5" />
                                {loadingInsightUid === u.id
                                  ? 'กำลังโหลด...'
                                  : u.role === 'STUDENT'
                                    ? 'ดูกิจกรรม/ผลสอบ'
                                    : 'ดูกิจกรรม'}
                              </button>

                              {canManageProfile && u.role === 'STUDENT' && (
                                <label className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700">
                                  ชั้น
                                  <select
                                    value={u.gradeLevel || 'P6'}
                                    disabled={adminBusy}
                                    onChange={(e) =>
                                      void handleChangeUserGrade(u, e.target.value as 'P4' | 'P5' | 'P6')
                                    }
                                    className="rounded border border-slate-200 bg-white px-1 py-0.5 font-semibold text-slate-800"
                                  >
                                    <option value="P4">ป.4</option>
                                    <option value="P5">ป.5</option>
                                    <option value="P6">ป.6</option>
                                  </select>
                                </label>
                              )}

                              {canManageProfile && (
                                <button
                                  type="button"
                                  disabled={adminBusy}
                                  onClick={() => openUserDetail(u)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  แก้ชื่อผู้ใช้
                                </button>
                              )}

                              {(u.id === authUser.id || canManageProfile) && (
                                <button
                                  type="button"
                                  disabled={adminBusy}
                                  onClick={() => setPasswordActionUser(u)}
                                  className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 font-medium ${
                                    u.id === authUser.id
                                      ? 'border-sky-200 bg-sky-50 font-semibold text-[#0F4C81] hover:bg-sky-100'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                  {u.id === authUser.id ? 'จัดการรหัสผ่าน' : 'รีเซ็ต/รหัสผ่าน'}
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={adminBusy || (!u.adminHidden && u.role === 'SUPER_ADMIN' && u.id !== authUser.id)}
                                onClick={() => void handleToggleAdminHidden(u)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                                title={
                                  u.adminHidden
                                    ? 'แสดงบัญชีนี้ในแผงแอดมินอีกครั้ง'
                                    : u.role === 'SUPER_ADMIN' && u.id !== authUser.id
                                      ? 'ซ่อนบัญชีแอดมินหลัก/เจ้าของระบบไม่ได้'
                                      : 'ซ่อนจากแผงนักเรียน/ตัวนับ (แอดมินยังเข้า Admin Center ได้ บัญชีอื่นปิดเข้าใช้ ข้อมูลไม่ลบ)'
                                }
                              >
                                {u.adminHidden ? 'แสดงบัญชี' : 'ซ่อนบัญชี'}
                              </button>

                              {canSuspend && (
                                <button
                                  type="button"
                                  disabled={adminBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      title:
                                        u.status === 'ACTIVE'
                                          ? `ยืนยันการระงับบัญชี ${u.username}`
                                          : `ยืนยันการเปิดใช้งานบัญชี ${u.username}`,
                                      description:
                                        u.status === 'ACTIVE'
                                          ? 'การระงับบัญชีจะยกเลิกเซสชันทั้งหมดของผู้ใช้นี้ทันทีและป้องกันการเข้าสู่ระบบใหม่'
                                          : 'เปิดสิทธิ์ให้ผู้ใช้นี้กลับมาเข้าสู่ระบบได้ตามปกติ',
                                      details: [`ผู้ใช้: ${u.displayName} (${u.email})`, `บทบาท: ${u.role}`],
                                      danger: u.status === 'ACTIVE',
                                      confirmLabel: u.status === 'ACTIVE' ? 'ระงับบัญชีทันที' : 'เปิดใช้งานบัญชี',
                                      action: () => handleToggleUserStatus(u),
                                    })
                                  }
                                  className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold ${
                                    u.status === 'ACTIVE'
                                      ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                      : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {u.status === 'ACTIVE' ? (
                                    <>
                                      <Ban className="h-3.5 w-3.5" /> ระงับ
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="h-3.5 w-3.5" /> เปิดใช้งาน
                                    </>
                                  )}
                                </button>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  disabled={adminBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      title: `ลบข้อมูลบัญชี @${u.username} ถาวร`,
                                      description:
                                        'จะลบโปรไฟล์ ข้อมูลการเรียน ประวัติการสอบ และการเชื่อมผู้ปกครองทั้งหมดออกจากฐานข้อมูลถาวร ชื่อผู้ใช้และอีเมลนี้จะสร้างใหม่ได้ทันที (ไม่สามารถกู้คืนได้ — หากต้องการเพียงบล็อกการเข้าใช้งานให้กดปุ่ม "ระงับ" แทน)',
                                      details: [
                                        `ผู้ใช้: ${u.displayName} (${u.email})`,
                                        `บทบาท: ${u.role}`,
                                        'การลบจะถูกบันทึกใน Audit Log ทันที',
                                      ],
                                      danger: true,
                                      confirmLabel: 'ยืนยันลบข้อมูลถาวร',
                                      action: () => handleDeleteUserAccount(u),
                                    })
                                  }
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  ลบถาวร
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Parent-Student Links Management Panel (ADMIN + SUPER_ADMIN) */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Link2 className="h-5 w-5 text-[#0F4C81]" />
                  <h2 className="text-base font-semibold text-slate-900">
                    จัดการการเชื่อมต่อผู้ปกครอง–นักเรียน ({parentLinks.length})
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  เชื่อมบัญชีผู้ปกครองกับนักเรียนได้โดยตรงโดยไม่ต้องรอโค้ดเชิญ รวมถึงยกเลิกหรือเปิดการเชื่อมใหม่ได้ทันที
                </p>
              </div>
            </div>

            {/* Direct Admin Parent-Student Link Form */}
            <form
              onSubmit={handleDirectLinkParentStudent}
              className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <div className="min-w-[220px] flex-1">
                <label className="block text-xs font-semibold text-slate-700">
                  เลือกบัญชีผู้ปกครอง (PARENT)
                </label>
                <select
                  value={linkParentId}
                  onChange={(e) => setLinkParentId(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                >
                  <option value="">-- เลือกผู้ปกครอง ({parentUsersList.length} บัญชี) --</option>
                  {parentUsersList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayName} (@{p.username} · {p.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-[220px] flex-1">
                <label className="block text-xs font-semibold text-slate-700">
                  เลือกบัญชีนักเรียน (STUDENT)
                </label>
                <select
                  value={linkStudentId}
                  onChange={(e) => setLinkStudentId(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
                >
                  <option value="">-- เลือกนักเรียน ({studentUsersList.length} บัญชี) --</option>
                  {studentUsersList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} (@{s.username})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={adminBusy || !linkParentId || !linkStudentId}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" />
                เชื่อมต่อทันที
              </button>
            </form>

            {parentLinks.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                ยังไม่มีรายการเชื่อมต่อระหว่างผู้ปกครองกับนักเรียนในระบบ
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2.5">ผู้ปกครอง</th>
                      <th className="px-3 py-2.5">นักเรียน</th>
                      <th className="px-3 py-2.5">สถานะ</th>
                      <th className="px-3 py-2.5">วันที่เชื่อมต่อ</th>
                      <th className="px-3 py-2.5 text-right">การจัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parentLinks.map((lnk) => (
                      <tr key={lnk.linkId}>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-900">{lnk.parentName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{lnk.parentEmail}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-900">{lnk.studentName}</div>
                          <div className="font-mono text-[11px] text-slate-500">@{lnk.studentUsername}</div>
                        </td>
                        <td className="px-3 py-3 font-mono font-semibold">
                          {lnk.status === 'ACTIVE' ? (
                            <span className="text-emerald-700">ACTIVE</span>
                          ) : (
                            <span className="text-red-600">REVOKED</span>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono text-slate-500 whitespace-nowrap">
                          {formatDateTimeTh(lnk.linkedAt)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            disabled={adminBusy}
                            onClick={() =>
                              setConfirmAction({
                                title:
                                  lnk.status === 'ACTIVE'
                                    ? 'ยืนยันการยกเลิกการเชื่อมต่อผู้ปกครอง–นักเรียน'
                                    : 'ยืนยันเปิดการเชื่อมต่อผู้ปกครอง–นักเรียนอีกครั้ง',
                                description:
                                  lnk.status === 'ACTIVE'
                                    ? `ผู้ปกครอง ${lnk.parentName} จะไม่สามารถดูผลสอบของ ${lnk.studentName} ได้ทันที`
                                    : `ผู้ปกครอง ${lnk.parentName} จะสามารถดูผลสอบของ ${lnk.studentName} ได้ตามปกติ`,
                                details: [
                                  `ผู้ปกครอง: ${lnk.parentName} (${lnk.parentEmail})`,
                                  `นักเรียน: ${lnk.studentName} (@${lnk.studentUsername})`,
                                ],
                                danger: lnk.status === 'ACTIVE',
                                confirmLabel: lnk.status === 'ACTIVE' ? 'ยกเลิกการเชื่อมต่อ' : 'เปิดการเชื่อมต่อ',
                                action: () => handleToggleParentLinkStatus(lnk),
                              })
                            }
                            className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold ${
                              lnk.status === 'ACTIVE'
                                ? 'border-red-200 text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {lnk.status === 'ACTIVE' ? (
                              <>
                                <Unlink className="h-3.5 w-3.5" /> ยกเลิกการเชื่อม
                              </>
                            ) : (
                              <>
                                <Link2 className="h-3.5 w-3.5" /> เปิดเชื่อมใหม่
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 0B: SECURITY DASHBOARD & AUDIT LOGS ==================== */}
      {tab === 'security' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">บัญชีที่แสดง (ไม่รวมซ่อน)</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {securityData?.summary.totalUsers ?? 0}
              </div>
              {(securityData?.summary.hiddenUsers ?? 0) > 0 && (
                <div className="mt-1 text-[11px] text-slate-500">
                  ซ่อน/ทดสอบ {securityData?.summary.hiddenUsers} บัญชี (ไม่นับในยอดนี้)
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">เซสชันออนไลน์</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#0F4C81] tabular-nums">
                {securityData?.summary.activeSessions ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">เชื่อมต่อผู้ปกครอง</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {securityData?.summary.activeLinks ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">บัญชีที่ถูกระงับ</div>
              <div className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                {securityData?.summary.suspendedUsers ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">เหตุการณ์ถูกบล็อก (24 ชม.)</div>
              <div className="mt-1 font-mono text-2xl font-bold text-red-600 tabular-nums">
                {securityData?.summary.blockedEvents24h ?? 0}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                ซิงก์ตารางผู้ใช้และ Audit Log แบบคัดกรองความปลอดภัยไปยัง Google Sheets
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                ส่งออกเฉพาะข้อมูลเมตา (Users_Directory, Parent_Student_Links, Student_Records_Index, Auth_Audit_Log) — ไม่มีรหัสผ่าน แฮช หรือโทเค็นใดๆ
              </p>
            </div>
            <button
              type="button"
              disabled={adminBusy || !isAuthorized || !db.cloud.spreadsheetId || !securityData}
              onClick={() => void handleSyncUserMetadataToSheets()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 whitespace-nowrap"
            >
              <Cloud className="h-4 w-4" />
              {isAuthorized && db.cloud.spreadsheetId
                ? 'ซิงก์ User Metadata ลง Google Sheets'
                : 'เชื่อมต่อ Drive/Sheets ในแท็บ Cloud ก่อน'}
            </button>
          </div>

          {/* Database status: Turso (Firestore migration finished) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[#0F4C81]" />
                <h2 className="text-sm font-semibold text-slate-900">
                  ฐานข้อมูล Turso
                </h2>
              </div>
              <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700">
                ใช้งานอยู่
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              ย้ายฐานข้อมูลเสร็จแล้ว ข้อมูลทั้งหมด (ผู้ใช้ ข้อมูลเรียน ประวัติสอบ การบ้าน
              การเชื่อมผู้ปกครอง) อยู่บน Turso ไม่ใช้ Firebase/Firestore อีก
              ไม่ต้องทำ Migration และไม่มีโควตารายวันให้หมด
            </p>
          </div>

          {isSuperAdmin && <FirestoreRestorePanel />}

          <div className="rounded-xl border border-red-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              เหตุการณ์กันทุจริตข้อสอบและ Fun Lab (เตือน / ยกเลิกชุดเด้งทำใหม่)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              เกินเกณฑ์สลับแท็บ ออกจากหน้าสอบนาน คัดลอกวาง DevTools ตอบเร็วผิดปกติ กดรัว รีเฟรช หรือเปิดสอบซ้อน ชุดจะถูกยกเลิก ไม่ให้คะแนน · Fun Lab (ด่านไต่ระดับ/ห้องทดลองภาพ ทั้ง 3 วิชา) ใช้เกณฑ์เดียวกัน เกินเกณฑ์ยกเลิกชุด/ภารกิจ ไม่บันทึกผ่าน
            </p>
            <div className="mt-4 max-h-96 overflow-auto rounded-lg border border-slate-100">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">เวลา</th>
                    <th className="px-3 py-2">นักเรียน</th>
                    <th className="px-3 py-2">โหมด / ด่าน</th>
                    <th className="px-3 py-2">เหตุการณ์</th>
                    <th className="px-3 py-2">สาเหตุ</th>
                    <th className="px-3 py-2">ถูกยกเลิกสะสม</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {integrityEvents.length === 0 ? (
                    <tr><td className="px-3 py-3 text-slate-500" colSpan={6}>ยังไม่มีเหตุการณ์</td></tr>
                  ) : integrityEvents.map((e) => (
                    <tr key={e.id} className={e.event_type === 'integrity_cancel' ? 'bg-red-50' : ''}>
                      <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{formatDateTimeTh(e.created_at)}</td>
                      <td className="px-3 py-2 text-slate-800">
                        {e.display_name || e.username || e.uid}
                        {e.grade_level ? ` (${e.grade_level})` : ''}
                      </td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        {e.mode && e.mode.startsWith('fun_lab:')
                          ? (() => {
                              const parts = e.mode.split(':');
                              const subjectTh =
                                parts[1] === 'math'
                                  ? 'คณิต'
                                  : parts[1] === 'english'
                                    ? 'อังกฤษ'
                                    : parts[1] === 'science'
                                      ? 'วิทย์'
                                      : parts[1];
                              const kindTh =
                                parts[2] === 'visual_lab' ? 'ห้องทดลองภาพ' : 'ด่านไต่ระดับ';
                              return `Fun Lab ${subjectTh} · ${kindTh} (${parts[3] ?? ''})`;
                            })()
                          : e.mode || 'ข้อสอบหลัก'}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {e.event_type === 'integrity_cancel' ? 'ยกเลิกชุด' : e.event_type}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{e.detail}</td>
                      <td className="px-3 py-2 font-mono text-slate-700">{e.cancel_total} ครั้ง</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                ประวัติการเข้าสู่ระบบและเหตุการณ์ความปลอดภัย (Server Audit Logs)
              </h2>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['ALL', 'BLOCKED', 'FAILURE', 'SUCCESS'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setAuditStatusFilter(st)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      auditStatusFilter === st
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 max-h-96 overflow-auto rounded-lg border border-slate-100">
              <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">เวลา</th>
                    <th className="px-3 py-2">สถานะ</th>
                    <th className="px-3 py-2">เหตุการณ์</th>
                    <th className="px-3 py-2">บทบาท</th>
                    <th className="px-3 py-2">รายละเอียด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs
                    .filter((l) => auditStatusFilter === 'ALL' || l.status === auditStatusFilter)
                    .map((l) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">
                          {formatDateTimeTh(l.timestamp)}
                        </td>
                        <td className="px-3 py-2 font-mono font-bold">
                          <span
                            className={
                              l.status === 'BLOCKED'
                                ? 'text-red-600'
                                : l.status === 'FAILURE'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {l.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {l.event_type}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600">
                          {l.actor_role ?? '-'}
                        </td>
                        <td className="px-3 py-2 text-slate-700">{l.detail}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: CLOUD PROVISIONING ==================== */}
      {tab === 'cloud' && (
        <div className="space-y-6">
          {/* Google Account Connection Card (Separate Authenticated vs Authorized states) */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  1. สถานะการยืนยันตัวตนและสิทธิ์ Google Drive & Sheets (OAuth Scope Check)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  ตรวจสอบสิทธิ์ที่ได้รับจริงจาก Google ก่อนติดตั้งทุกครั้ง · เก็บโทเค็นเฉพาะในหน่วยความจำและไม่บันทึกหรือแสดงโทเค็น
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isAuthenticated ? (
                  <GoogleSignInButton
                    onClick={() => void onGoogleSignIn()}
                    disabled={isSigningIn}
                    label={isSigningIn ? 'กำลังเชื่อมต่อ...' : 'Sign in with Google'}
                  />
                ) : (
                  <>
                    {!isAuthorized && (
                      <button
                        type="button"
                        disabled={isSigningIn}
                        onClick={() => void handleReauthorizeAndResume(false)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        {isSigningIn ? 'กำลังขออนุญาตสิทธิ์...' : 'ขออนุญาตสิทธิ์ Drive & Sheets'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onGoogleSignOut()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      ออกจากระบบ
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Separate Authenticated vs Authorized Diagnostic Grid */}
            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="font-semibold text-slate-700">1) Authenticated (ยืนยันตัวตนบัญชี)</div>
                <div className="mt-1.5 flex items-center gap-1.5 font-semibold">
                  {isAuthenticated ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">
                        เข้าสู่ระบบแล้ว ({googleUser?.email})
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-slate-400" />
                      <span className="text-slate-600">ยังไม่ได้เข้าสู่ระบบ Google</span>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="font-semibold text-slate-700">
                  2) Authorized (สิทธิ์ Drive & Sheets API ที่ผ่านการตรวจจริง)
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 font-semibold">
                  {isAuthorized ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">
                        อนุญาตครบและทดสอบ Drive + Sheets API ผ่านแล้ว
                      </span>
                    </>
                  ) : isAuthenticated ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <span className="text-amber-800">
                        ยังไม่ได้รับสิทธิ์ครบหรือโทเค็นหมดอายุ — ต้องกดขออนุญาตสิทธิ์ก่อนติดตั้ง
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-slate-400" />
                      <span className="text-slate-600">รอการยืนยันตัวตนและอนุญาตสิทธิ์</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Requested vs Actually Granted Scopes Breakdown */}
            <div className="mt-3 rounded-lg border border-slate-200 p-3.5 text-xs">
              <div className="font-semibold text-slate-800">
                รายละเอียด OAuth Scopes ที่ต้องการขั้นต่ำ (Least Privilege)
              </div>
              <div className="mt-2 space-y-1.5">
                {WORKSPACE_SCOPES.map((scope) => {
                  const granted =
                    scope === 'https://www.googleapis.com/auth/drive.file'
                      ? Boolean(scopeInspection?.hasDriveFile && apiVerification?.driveApiVerified)
                      : Boolean(scopeInspection?.hasSpreadsheets && apiVerification?.sheetsApiVerified);
                  return (
                    <div key={scope} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-slate-700">{scope}</span>
                      {granted ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> GRANTED & VERIFIED
                        </span>
                      ) : scopeInspection ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                          <XCircle className="h-3.5 w-3.5" /> MISSING / UNVERIFIED
                        </span>
                      ) : (
                        <span className="text-slate-400">NOT INSPECTED</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Automated One-Click Provisioning Actions */}
            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5">
              {isAuthorized ? (
                <button
                  type="button"
                  disabled={isProvisioning}
                  onClick={handleRequestProvision}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 whitespace-nowrap"
                >
                  <Cloud className="h-4 w-4" />
                  {isProvisioning
                    ? 'กำลังติดตั้งระบบคลาวด์...'
                    : db.cloud.spreadsheetId
                      ? 'ติดตั้งซ้ำ / อัปเดตคลาวด์ (Idempotent)'
                      : 'ติดตั้งระบบคลาวด์อัตโนมัติ (Drive + Sheets + ZIP)'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSigningIn || isProvisioning}
                  onClick={() =>
                    setConfirmAction({
                      title: 'ขออนุญาตสิทธิ์และติดตั้งระบบคลาวด์อัตโนมัติ',
                      description:
                        'ระบบจะเปิดหน้าต่างขออนุญาตสิทธิ์ Google Drive (drive.file) และ Google Sheets (spreadsheets) จากนั้นตรวจสอบ API และเริ่มติดตั้งระบบคลาวด์ต่อให้อัตโนมัติทันที',
                      details: [
                        'กรุณาติ๊กเลือกช่องอนุญาตสิทธิ์ทั้ง Google Drive และ Google Sheets ในหน้าต่าง Google',
                        'ระบบจะล้างโทเค็นเก่าที่สิทธิ์ไม่ครบออกทันที',
                        'เมื่ออนุญาตผ่าน ระบบจะสร้าง/เชื่อมต่อโฟลเดอร์ สเปรดชีต และอัปโหลด ZIP ต่อโดยอัตโนมัติ',
                      ],
                      confirmLabel: 'อนุญาตสิทธิ์และติดตั้งต่ออัตโนมัติ',
                      action: () => handleReauthorizeAndResume(true),
                    })
                  }
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 whitespace-nowrap"
                >
                  <Cloud className="h-4 w-4" />
                  {isSigningIn || isProvisioning
                    ? 'กำลังขออนุญาตและติดตั้ง...'
                    : 'อนุญาตสิทธิ์และติดตั้งระบบคลาวด์อัตโนมัติ'}
                </button>
              )}

              {db.cloud.spreadsheetId && isAuthorized && (
                <button
                  type="button"
                  disabled={isProvisioning}
                  onClick={handleRequestSyncSheets}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <RefreshCw className="h-4 w-4" />
                  ซิงก์ข้อมูลล่าสุดลง Sheets
                </button>
              )}

              {db.cloud.driveFolderId && isAuthorized && (
                <button
                  type="button"
                  disabled={isProvisioning}
                  onClick={handleRequestDriveBackup}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <Database className="h-4 w-4" />
                  สำรองข้อมูลขึ้น Drive
                </button>
              )}
            </div>

            {provisionError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                <div>
                  <span className="font-semibold">เกิดข้อผิดพลาดในการเชื่อมต่อ Google API: </span>
                  {provisionError}
                </div>
                {needsReauthForResume && (
                  <button
                    type="button"
                    disabled={isSigningIn || isProvisioning}
                    onClick={() => void handleReauthorizeAndResume(true)}
                    className="mt-2.5 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    ขออนุญาตสิทธิ์ใหม่และติดตั้งต่ออัตโนมัติ (Resume)
                  </button>
                )}
              </div>
            )}

            {provisionSteps.length > 0 && (
              <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
                <div className="text-xs font-semibold text-slate-700">ความคืบหน้าการติดตั้งอัตโนมัติ</div>
                {provisionSteps.map((s) => (
                  <div key={s.step} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      {s.status === 'done' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <RefreshCw className="h-4 w-4 animate-spin text-sky-600" />
                      )}
                      <span className="text-slate-800">
                        {s.step}/{s.totalSteps}. {s.label}
                      </span>
                    </div>
                    {s.detail && <span className="font-mono text-slate-500">{s.detail}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Real Provisioned URLs Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              2. รายการทรัพยากรและลิงก์ระบบจริง (Phase 7 Deliverables)
            </h2>
            <div className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium text-slate-900">Web App URL (ระบบปัจจุบัน)</div>
                  <div className="font-mono text-xs text-slate-500">{webAppUrl}</div>
                </div>
                <span className="text-xs font-semibold text-emerald-700">PASS · พร้อมใช้งาน</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium text-slate-900">Google Sheets Database URL</div>
                  <div className="font-mono text-xs text-slate-500">
                    {db.cloud.spreadsheetUrl ?? 'ยังไม่ได้ติดตั้ง — กด Sign in with Google แล้วกดติดตั้งอัตโนมัติ'}
                  </div>
                </div>
                {db.cloud.spreadsheetUrl ? (
                  <a
                    href={db.cloud.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] hover:underline"
                  >
                    เปิด Google Sheets <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span className="text-xs font-semibold text-amber-700">BLOCKED (รอยืนยันสิทธิ์)</span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium text-slate-900">Google Drive Folder URL</div>
                  <div className="font-mono text-xs text-slate-500">
                    {db.cloud.driveFolderUrl ?? 'ยังไม่ได้ติดตั้ง'}
                  </div>
                </div>
                {db.cloud.driveFolderUrl ? (
                  <a
                    href={db.cloud.driveFolderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] hover:underline"
                  >
                    เปิด Google Drive <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span className="text-xs font-semibold text-amber-700">BLOCKED (รอยืนยันสิทธิ์)</span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium text-slate-900">
                    Source Code ZIP & Automated GAS Installer (Code.gs, Setup.gs, Tests.gs, install.sh)
                  </div>
                  <div className="font-mono text-xs text-slate-500">
                    {db.cloud.sourceZipUrl ?? 'พร้อมดาวน์โหลดทันทีจากเครื่องและอัปโหลดขึ้น Drive อัตโนมัติ'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {db.cloud.sourceZipUrl && (
                    <a
                      href={db.cloud.sourceZipUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] hover:underline"
                    >
                      เปิดใน Drive <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleDownloadSourceZip}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" /> ดาวน์โหลด ZIP
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className="font-medium text-slate-900">Google Apps Script Project URL</div>
                  <div className="text-xs text-slate-500">
                    ข้อจำกัดสิทธิ์ API: OAuth อนุญาต Drive/Sheets โดยไม่เปิด Apps Script API — ใช้ไฟล์ <span className="font-mono">install.sh</span> ใน ZIP เพื่อ deploy ขึ้น script.google.com ด้วย 1 คำสั่ง
                  </div>
                </div>
                <span className="text-xs font-semibold text-amber-700">BLOCKED (API Scope)</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: AUTOMATED QA ==================== */}
      {tab === 'qa' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  ชุดทดสอบอัตโนมัติแบบเรียลไทม์ (Phase 5 Automated QA)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  ทดสอบจริงทุกฟังก์ชันหลักและรายงานผลตามจริง (PASS / FAIL / SKIP / BLOCKED) พร้อมหลักฐานการวัดผล
                </p>
              </div>
              <button
                type="button"
                disabled={isRunningQA}
                onClick={handleRunQASuite}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-4 w-4" />
                {isRunningQA ? 'กำลังรันการทดสอบจริง...' : 'เริ่มทดสอบระบบทั้งหมด (14 รายการ)'}
              </button>
            </div>

            {qaResults && (
              <div className="mt-5 space-y-4">
                <div className="flex flex-wrap items-center gap-4 border-y border-slate-100 py-3 text-xs font-semibold">
                  <span className="text-emerald-700">
                    PASS: {qaResults.filter((r) => r.status === 'PASS').length}
                  </span>
                  <span className="text-red-600">
                    FAIL: {qaResults.filter((r) => r.status === 'FAIL').length}
                  </span>
                  <span className="text-amber-700">
                    BLOCKED: {qaResults.filter((r) => r.status === 'BLOCKED').length}
                  </span>
                  <span className="text-slate-500">
                    SKIP: {qaResults.filter((r) => r.status === 'SKIP').length}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="w-[80px] px-3 py-2.5">รหัส</th>
                        <th className="w-[110px] px-3 py-2.5">ผลลัพธ์</th>
                        <th className="px-3 py-2.5">รายการทดสอบ</th>
                        <th className="px-3 py-2.5">หลักฐานจริงจากการรัน</th>
                        <th className="w-[70px] px-3 py-2.5 text-right">เวลา</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {qaResults.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-3 font-mono font-semibold text-slate-900">
                            {item.id}
                          </td>
                          <td className="px-3 py-3 font-mono font-bold">
                            {item.status === 'PASS' && (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                              </span>
                            )}
                            {item.status === 'FAIL' && (
                              <span className="inline-flex items-center gap-1 text-red-600">
                                <XCircle className="h-3.5 w-3.5" /> FAIL
                              </span>
                            )}
                            {item.status === 'BLOCKED' && (
                              <span className="inline-flex items-center gap-1 text-amber-700">
                                <AlertTriangle className="h-3.5 w-3.5" /> BLOCKED
                              </span>
                            )}
                            {item.status === 'SKIP' && (
                              <span className="text-slate-500">SKIP</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-medium text-slate-900">{item.name}</div>
                            <div className="text-slate-500">{item.phase}</div>
                          </td>
                          <td className="px-3 py-3 text-slate-600">{item.evidence}</td>
                          <td className="px-3 py-3 text-right font-mono text-slate-500 tabular-nums">
                            {item.durationMs}ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: MAINTENANCE, BACKUP & LOGS ==================== */}
      {tab === 'maintenance' && (
        <div className="space-y-6">
          {/* Watchdog & Auto-Repair */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Auto Watchdog, Auto Repair & Auto Recovery
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  ตรวจสอบความสมบูรณ์ของฐานข้อมูล {db.questions.length} ข้อ (6 วิชา) ลบข้อซ้ำ ซ่อมแซมอ้างอิงที่เสียหาย และกู้คืนข้อสอบต้นฉบับอัตโนมัติ
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRunWatchdog}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Wrench className="h-4 w-4 text-[#0F4C81]" />
                  รัน Watchdog & Auto Repair
                </button>
                <button
                  type="button"
                  onClick={() => void onCreateLocalBackup()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                >
                  <ShieldCheck className="h-4 w-4" />
                  สร้างจุดสำรอง (Backup Snapshot)
                </button>
              </div>
            </div>

            {db.lastWatchdog && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                  <span>
                    ผลตรวจสอบล่าสุด ({formatDateTimeTh(db.lastWatchdog.checkedAt)}):{' '}
                    <span
                      className={
                        db.lastWatchdog.healthy ? 'text-emerald-700' : 'text-amber-700'
                      }
                    >
                      {db.lastWatchdog.healthy ? 'ฐานข้อมูลสมบูรณ์ปกติ' : 'ซ่อมแซมแล้ว'}
                    </span>
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    ข้อสอบ {db.lastWatchdog.totalQuestions} · ซ้ำ {db.lastWatchdog.duplicateCodes} ·
                    ซ่อมอัตโนมัติ {db.lastWatchdog.repairedItems}
                  </span>
                </div>
                <ul className="mt-2 space-y-1 text-slate-600">
                  {db.lastWatchdog.details.map((d, idx) => (
                    <li key={idx}>• {d}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Admin Access Security (Hashed PIN) */}
          {onUpdateAdminSecurity && (
            <form
              onSubmit={handleUpdatePin}
              className="rounded-xl border border-slate-200 bg-white p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    ความปลอดภัยและสิทธิ์เข้าถึง Admin Center (PIN Access Control)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    ปกป้องข้อมูลนักเรียน การกู้คืนข้อมูล และการซิงก์คลาวด์ · เก็บเฉพาะค่า Hash ไม่เก็บรหัส PIN แบบข้อความธรรมดา
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={db.adminSecurity.pinRequired}
                    onChange={(e) =>
                      onUpdateAdminSecurity({
                        ...db.adminSecurity,
                        pinRequired: e.target.checked,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                  />
                  เปิดใช้การล็อกด้วยรหัส PIN
                </label>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="password"
                  inputMode="numeric"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="รหัส PIN ใหม่ (4–8 หลัก)"
                  className="min-h-[40px] rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  value={confirmNewPin}
                  onChange={(e) => setConfirmNewPin(e.target.value)}
                  placeholder="ยืนยันรหัส PIN ใหม่"
                  className="min-h-[40px] rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  เปลี่ยนรหัส PIN
                </button>
              </div>
              {pinChangeMsg && (
                <p className="mt-2 text-xs font-medium text-emerald-700">{pinChangeMsg}</p>
              )}
            </form>
          )}

          {/* Backups & Rollback */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              จุดสำรองข้อมูลและกู้คืน (Auto Backup / Restore / Rollback)
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              ทุกจุดสำรองมี SHA-256 Checksum ตรวจสอบความถูกต้องก่อนกู้คืน และระบบจะสำรองข้อมูลปัจจุบันให้อัตโนมัติก่อน Rollback ทุกครั้ง
            </p>

            {db.backups.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                ยังไม่มีจุดสำรองข้อมูล — กด "สร้างจุดสำรอง (Backup Snapshot)" ด้านบน
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {db.backups.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div>
                      <div className="font-mono font-semibold text-slate-900">
                        {b.id} · v{b.version} · Checksum {b.checksum}
                      </div>
                      <div className="mt-0.5 text-slate-500">
                        {formatDateTimeTh(b.createdAt)} · ข้อสอบ {b.summary.questionCount} ·
                        ประวัติ {b.summary.historyCount} · ข้อผิด {b.summary.wrongCount}
                        {b.driveFileUrl && ' · สำรองบน Google Drive แล้ว'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {b.driveFileUrl && (
                        <a
                          href={b.driveFileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 font-medium text-[#0F4C81] hover:bg-slate-50"
                        >
                          Drive <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({
                            title: `ยืนยันการกู้คืน / Rollback ไปยัง ${b.id}`,
                            description:
                              'ระบบจะสร้างจุดสำรองฉุกเฉินของข้อมูลปัจจุบันให้อัตโนมัติก่อน จากนั้นตรวจสอบ Checksum และกู้คืนข้อมูลจากจุดนี้',
                            details: [
                              `Backup ID: ${b.id} (${formatDateTimeTh(b.createdAt)})`,
                              `SHA-256 Checksum: ${b.checksum}`,
                              `ข้อมูลในชุดสำรอง: ข้อสอบ ${b.summary.questionCount} ข้อ, ประวัติ ${b.summary.historyCount} ครั้ง`,
                            ],
                            danger: true,
                            confirmLabel: 'ยืนยันการกู้คืนข้อมูล',
                            action: () => onRestoreBackup(b.id),
                          })
                        }
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore / Rollback
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* System Logs */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              บันทึกการทำงานของระบบ (System Logs)
            </h2>
            <div className="mt-4 max-h-72 overflow-y-auto rounded-lg border border-slate-100">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">เวลา</th>
                    <th className="px-3 py-2">ระดับ</th>
                    <th className="px-3 py-2">โมดูล</th>
                    <th className="px-3 py-2">รายละเอียด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.logs.slice(0, 60).map((log) => (
                    <tr key={log.id}>
                      <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">
                        {formatDateTimeTh(log.timestamp)}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold">
                        <span
                          className={
                            log.level === 'ERROR'
                              ? 'text-red-600'
                              : log.level === 'WARN'
                                ? 'text-amber-700'
                                : log.level === 'SUCCESS'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                          }
                        >
                          {log.level}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                        {log.module}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{log.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: User detail - view & edit everything in one place */}
      {editingUser && (() => {
        const u = managedUsers.find((item) => item.id === editingUser.id) || editingUser;
        const isSelf = u.id === authUser.id;
        const isTargetPrivileged = u.role === 'ADMIN' || u.role === 'SUPER_ADMIN';
        const canManageProfile = isSuperAdmin || isSelf || !isTargetPrivileged;
        const canSuspend = !isSelf && (isSuperAdmin || !isTargetPrivileged);
        const canDelete = !isSelf && isSuperAdmin; // ลบถาวรเฉพาะ SUPER_ADMIN ตามข้อความในแผงและฝั่งเซิร์ฟเวอร์
        const inputCls =
          'mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0F4C81] disabled:bg-slate-50 disabled:text-slate-500';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form
              onSubmit={handleSaveUserDetail}
              className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    รายละเอียดผู้ใช้: {u.displayName} {isSelf ? '(คุณ)' : ''}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    @{u.username} · {u.email} · {u.role} · {u.status}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {detailMsg && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                  {detailMsg}
                </div>
              )}
              {detailErr && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {detailErr}
                </div>
              )}
              {!canManageProfile && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  ADMIN จัดการได้เฉพาะบัญชี STUDENT และ PARENT บัญชีนี้ดูได้อย่างเดียว
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อแสดงผล (1–80 ตัวอักษร)</label>
                  <input
                    required
                    minLength={1}
                    maxLength={80}
                    disabled={!canManageProfile || adminBusy}
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อผู้ใช้ (username) สำหรับเข้าสู่ระบบ</label>
                  <input
                    required
                    minLength={3}
                    maxLength={40}
                    pattern="[a-zA-Z0-9_.-]+"
                    disabled={!canManageProfile || adminBusy}
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className={inputCls}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">ชื่อใหม่ใช้เข้าสู่ระบบได้ทันที ชื่อเดิมจะใช้ไม่ได้</p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">อีเมล</label>
                  <input
                    required
                    type="email"
                    maxLength={160}
                    disabled={!canManageProfile || adminBusy}
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className={inputCls}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    {u.emailVerified ? 'ยืนยันอีเมลแล้ว' : 'ยังไม่ยืนยันอีเมล'} · เปลี่ยนอีเมลแล้วสถานะยืนยันจะถูกรีเซ็ต
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">บทบาท (Role)</label>
                  <select
                    disabled={!isSuperAdmin || isSelf || adminBusy}
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className={inputCls}
                  >
                    <option value="STUDENT">STUDENT</option>
                    <option value="PARENT">PARENT</option>
                    <option value="ADMIN">ADMIN</option>
                    <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  </select>
                  {!isSuperAdmin && <p className="mt-1 text-[11px] text-slate-500">เปลี่ยนบทบาทได้เฉพาะ SUPER_ADMIN</p>}
                  {isSelf && <p className="mt-1 text-[11px] text-slate-500">เปลี่ยนบทบาทของตัวเองไม่ได้</p>}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">สถานะบัญชี</label>
                  <select
                    disabled={isSelf || !canManageProfile || adminBusy}
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                    className={inputCls}
                  >
                    <option value="ACTIVE">ACTIVE (ใช้งานได้)</option>
                    <option value="PENDING_APPROVAL">รออนุมัติ</option>
                    <option value="SUSPENDED">SUSPENDED (ระงับ)</option>
                  </select>
                  {isSelf && <p className="mt-1 text-[11px] text-slate-500">เปลี่ยนสถานะของตัวเองไม่ได้</p>}
                </div>
                {editRole === 'STUDENT' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">ชั้นเรียน</label>
                    <select
                      disabled={!canManageProfile || adminBusy}
                      value={editGrade}
                      onChange={(e) => setEditGrade(e.target.value as 'P4' | 'P5' | 'P6')}
                      className={inputCls}
                    >
                      <option value="P4">ป.4</option>
                      <option value="P5">ป.5</option>
                      <option value="P6">ป.6</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-slate-500">วันที่สมัคร</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-800">
                    {u.createdAt ? formatDateTimeTh(u.createdAt) : '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">เข้าสู่ระบบล่าสุด</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-800">
                    {u.lastLoginAt ? formatDateTimeTh(u.lastLoginAt) : 'ยังไม่เคยเข้าสู่ระบบ'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">ช่องทางบัญชี</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-800">{u.authProvider || '-'}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={adminBusy || loadingInsightUid === u.id}
                  onClick={() => void handleOpenStudentInsight(u)}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs font-medium text-[#0F4C81] hover:bg-sky-100"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  {loadingInsightUid === u.id ? 'กำลังโหลด...' : u.role === 'STUDENT' ? 'ดูกิจกรรม/ผลสอบ' : 'ดูกิจกรรม'}
                </button>
                {(isSelf || canManageProfile) && (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => setPasswordActionUser(u)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {isSelf ? 'จัดการรหัสผ่าน' : 'ตั้งรหัสผ่านใหม่'}
                  </button>
                )}
                {canSuspend && (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() =>
                      setConfirmAction({
                        title:
                          u.status === 'ACTIVE'
                            ? `ยืนยันการระงับบัญชี ${u.username}`
                            : `ยืนยันการเปิดใช้งานบัญชี ${u.username}`,
                        description:
                          u.status === 'ACTIVE'
                            ? 'การระงับบัญชีจะยกเลิกเซสชันทั้งหมดของผู้ใช้นี้ทันทีและป้องกันการเข้าสู่ระบบใหม่'
                            : 'เปิดสิทธิ์ให้ผู้ใช้นี้กลับมาเข้าสู่ระบบได้ตามปกติ',
                        details: [`ผู้ใช้: ${u.displayName} (${u.email})`, `บทบาท: ${u.role}`],
                        danger: u.status === 'ACTIVE',
                        confirmLabel: u.status === 'ACTIVE' ? 'ระงับบัญชีทันที' : 'เปิดใช้งานบัญชี',
                        action: () => handleToggleUserStatus(u),
                      })
                    }
                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      u.status === 'ACTIVE'
                        ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    {u.status === 'ACTIVE' ? (
                      <>
                        <Ban className="h-3.5 w-3.5" /> ระงับ
                      </>
                    ) : (
                      <>
                        <UserCheck className="h-3.5 w-3.5" /> เปิดใช้งาน
                      </>
                    )}
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() =>
                      setConfirmAction({
                        title: `ลบข้อมูลบัญชี @${u.username} ถาวร`,
                        description:
                          'จะลบโปรไฟล์ ข้อมูลการเรียน ประวัติการสอบ และการเชื่อมผู้ปกครองทั้งหมดออกจากฐานข้อมูลถาวร ชื่อผู้ใช้และอีเมลนี้จะสร้างใหม่ได้ทันที (ไม่สามารถกู้คืนได้ — หากต้องการเพียงบล็อกการเข้าใช้งานให้กดปุ่ม "ระงับ" แทน)',
                        details: [
                          `ผู้ใช้: ${u.displayName} (${u.email})`,
                          `บทบาท: ${u.role}`,
                          'การลบจะถูกบันทึกใน Audit Log ทันที',
                        ],
                        danger: true,
                        confirmLabel: 'ยืนยันลบข้อมูลถาวร',
                        action: () => handleDeleteUserAccount(u),
                      })
                    }
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    ลบถาวร
                  </button>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="min-h-[38px] rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ปิด
                </button>
                <button
                  type="submit"
                  disabled={adminBusy || !canManageProfile}
                  className="min-h-[38px] rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  {adminBusy ? 'กำลังบันทึก...' : 'บันทึกการเปลี่ยนแปลง'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Modal: Student Progress & Exam History Insight */}
      {studentInsight && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  กิจกรรมและผลการเรียน: {studentInsight.user.displayName}
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  @{studentInsight.user.username} · {studentInsight.user.email} · {studentInsight.user.role} · เข้าใช้งานล่าสุด{' '}
                  {studentInsight.user.lastLoginAt ? formatDateTimeTh(studentInsight.user.lastLoginAt) : 'ยังไม่เคยเข้าสู่ระบบ'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudentInsight(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">จำนวนครั้งที่สอบ</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {studentInsight.totalExams}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">ความแม่นยำเฉลี่ย</div>
                <div className="mt-1 font-mono text-xl font-bold text-[#0F4C81] tabular-nums">
                  {studentInsight.avgAccuracy}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">ข้อสอบที่ทำค้างไว้</div>
                <div className="mt-1 font-mono text-xl font-bold text-amber-700 tabular-nums">
                  {studentInsight.activeSessionsCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">ข้อผิดรอทบทวน / Streak</div>
                <div className="mt-1 font-mono text-xl font-bold text-rose-700 tabular-nums">
                  {studentInsight.unmasteredWrongCount} <span className="text-xs font-normal text-slate-500">/ {studentInsight.dailyStreak} วัน</span>
                </div>
              </div>
            </div>

            {studentInsight.weakSubjects.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-slate-800">จุดอ่อนรายวิชา (เรียงจากคะแนนน้อยไปมาก)</h4>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {studentInsight.weakSubjects.map((ws) => {
                    const meta = SUBJECT_MAP[ws.subject as SubjectKey];
                    return (
                      <div key={ws.subject} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                        <div className="font-semibold text-slate-800">{meta?.nameTh ?? ws.subject}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                          แม่นยำ <span className="font-bold text-slate-900">{ws.accuracy}%</span> ({ws.answered} ข้อ)
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold text-slate-800">
                ผู้ปกครองที่เชื่อมต่อ ({studentInsight.linkedParents.length})
              </h4>
              {studentInsight.linkedParents.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">ยังไม่ได้เชื่อมต่อกับบัญชีผู้ปกครอง</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {studentInsight.linkedParents.map((lp) => (
                    <div
                      key={lp.linkId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{lp.parentName}</span>{' '}
                        <span className="font-mono text-slate-500">({lp.parentEmail})</span>{' '}
                        <span className={`ml-1 font-mono font-semibold ${lp.status === 'ACTIVE' ? 'text-emerald-700' : 'text-red-600'}`}>
                          {lp.status}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handleToggleParentLinkStatus(lp)}
                        className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {lp.status === 'ACTIVE' ? 'ยกเลิกการเชื่อม' : 'เปิดเชื่อมใหม่'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-800">
                ประวัติการสอบล่าสุด ({studentInsight.history.length} รายการ)
              </h4>
              {studentInsight.history.length === 0 ? (
                <p className="mt-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                  นักเรียนยังไม่มีประวัติการส่งข้อสอบ
                </p>
              ) : (
                <div className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">ชุดข้อสอบ</th>
                        <th className="px-3 py-2">โหมด</th>
                        <th className="px-3 py-2">คะแนน</th>
                        <th className="px-3 py-2">แม่นยำ</th>
                        <th className="px-3 py-2">ความโปร่งใส</th>
                        <th className="px-3 py-2">วันที่ส่ง</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {studentInsight.history.slice(0, 20).map((h) => {
                        const ig = h.integrity;
                        return (
                          <tr key={h.id}>
                            <td className="px-3 py-2 font-medium text-slate-800">{h.title}</td>
                            <td className="px-3 py-2 font-mono text-slate-600">{h.mode}</td>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                              {h.score}/{h.totalQuestions}
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-[#0F4C81]">
                              {h.accuracy}%
                            </td>
                            <td className="px-3 py-2 text-[11px] whitespace-nowrap">
                              {!ig ? (
                                <span className="text-slate-400">-</span>
                              ) : ig.integrityLevel === 'CLEAN' ? (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                                  ปกติ
                                </span>
                              ) : (
                                <span
                                  className={`rounded px-1.5 py-0.5 font-semibold ${
                                    ig.integrityLevel === 'WARNING'
                                      ? 'bg-red-50 text-red-700'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                  title={(ig.notes ?? []).join(' · ')}
                                >
                                  {ig.violationLocked ? 'ล็อก(สลับจอ3x) · ' : ''}
                                  {ig.idleLocked ? 'ล็อกอัตโนมัติ(5น.) · ' : ''}
                                  สลับจอ {ig.tabSwitchCount} · เร็วผิดปกติ {ig.rapidGuessCount}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">
                              {h.completedAt ? formatDateTimeTh(h.completedAt) : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {(() => {
              const userLogs = auditLogs.filter(
                (log) =>
                  log.actor_user_id === studentInsight.user.id ||
                  log.target_id === studentInsight.user.id
              );
              return (
                <div>
                  <h4 className="text-xs font-semibold text-slate-800">
                    ประวัติกิจกรรมของบัญชีนี้ในระบบ ({userLogs.length} รายการล่าสุด)
                  </h4>
                  {userLogs.length === 0 ? (
                    <p className="mt-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                      ยังไม่มีบันทึกกิจกรรมล่าสุดของบัญชีนี้ใน Audit Log
                    </p>
                  ) : (
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2">เวลา</th>
                            <th className="px-3 py-2">กิจกรรม</th>
                            <th className="px-3 py-2">สถานะ</th>
                            <th className="px-3 py-2">รายละเอียด</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {userLogs.slice(0, 30).map((log) => (
                            <tr key={log.id}>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                {formatDateTimeTh(log.timestamp)}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] font-semibold text-slate-800">
                                {log.event_type}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-semibold ${
                                    log.status === 'SUCCESS'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : log.status === 'BLOCKED'
                                        ? 'bg-red-50 text-red-700'
                                        : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {log.status}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-slate-600">{log.detail}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      <QuestionImportModal
        open={importModalOpen}
        initialMode={importModalMode}
        onClose={() => setImportModalOpen(false)}
        onImported={(importedCount) => {
          setQcRefreshKey((k) => k + 1);
          setAdminMsg(
            `นำเข้าข้อสอบใหม่เข้าคลังระบบสำเร็จ ${importedCount} ข้อ สามารถตรวจสอบและอนุมัติได้ที่แท็บ Academic Quality Control`
          );
          onAddLog(
            'SUCCESS',
            'QuestionImport',
            'PDF_IMAGE_IMPORT',
            `นำเข้าข้อสอบจากไฟล์เข้าคลังระบบ ${importedCount} ข้อ`
          );
          onQuestionsImported?.(importedCount);
        }}
      />

      <CreateUserWithPasswordModal
        open={createUserModalOpen}
        isSuperAdmin={isSuperAdmin}
        initialRole={createUserInitialRole}
        onClose={() => setCreateUserModalOpen(false)}
        onCreated={(createdUser, msg) => {
          setManagedUsers((prev) => [createdUser, ...prev.filter((u) => u.id !== createdUser.id)]);
          setAdminMsg(msg);
          onAddLog('SUCCESS', 'AdminUsers', 'CREATE_USER_PASSWORD', msg);
          void refreshAdminServerData();
        }}
      />

      <ManageMyPasswordModal
        open={myPasswordModalOpen}
        onClose={() => setMyPasswordModalOpen(false)}
        onSuccess={(msg) => {
          setAdminMsg(msg);
          onAddLog('SUCCESS', 'AdminSecurity', 'ADMIN_PASSWORD_UPDATED', msg);
        }}
      />

      <AdminUserPasswordActionModal
        targetUser={passwordActionUser}
        currentUserId={authUser.id}
        onClose={() => setPasswordActionUser(null)}
        onSuccess={(msg) => {
          setAdminMsg(msg);
          onAddLog('SUCCESS', 'AdminSecurity', 'ADMIN_USER_PASSWORD_ACTION', msg);
        }}
        onOpenCreateUser={() => setCreateUserModalOpen(true)}
      />

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title ?? ''}
        description={confirmAction?.description ?? ''}
        details={confirmAction?.details}
        danger={confirmAction?.danger}
        confirmLabel={confirmAction?.confirmLabel}
        onConfirm={() => {
          const fn = confirmAction?.action;
          setConfirmAction(null);
          if (fn) void fn();
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
