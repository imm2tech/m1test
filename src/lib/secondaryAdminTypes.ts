/**
 * Secondary Admin (แอดมินรอง / ผู้ช่วยแอดมิน) granular permission types & normalizers.
 *
 * Security model:
 * - SUPER_ADMIN (แอดมินหลัก) always holds full permissions plus exclusive non-delegable powers:
 *   managing Secondary Admins, changing user roles, permanently deleting users, and cloud migration/reset.
 * - ADMIN (แอดมินรอง) holds only the operational permissions granted by SUPER_ADMIN.
 *   Enforced server-side on Express routes, in Firestore Security Rules (/admins/{uid}), and in the UI.
 */

export interface SecondaryAdminPermissions {
  /** เปิด / ปิดล็อกระบบทั้งแอป (System ON/OFF Switch) */
  canToggleSystemLock: boolean;
  /** ควบคุมผู้ใช้สด: ปิดเกมทันที ล็อกรายบุคคล ตั้งเป้าหมายเกม ส่งประกาศด่วน */
  canManageLiveControl: boolean;
  /** สั่งการบ้านรายวัน & ตรวจส่งงาน */
  canManageHomework: boolean;
  /** ตั้งค่าวันสอบ ม.1 · Daily Pretest · เคอร์ฟิว · ประกาศระบบ */
  canManageGovernance: boolean;
  /** อนุมัติ / ระงับ / แก้ไขชื่อบัญชี STUDENT & PARENT และเชื่อมผู้ปกครอง */
  canManageUsers: boolean;
  /** จัดการคลังข้อสอบ QC & นำเข้าข้อสอบ PDF / รูปภาพ */
  canManageQuestions: boolean;
}

export type SecondaryAdminPermissionKey = keyof SecondaryAdminPermissions;

export const SECONDARY_ADMIN_PERMISSION_KEYS: readonly SecondaryAdminPermissionKey[] = [
  'canToggleSystemLock',
  'canManageLiveControl',
  'canManageHomework',
  'canManageGovernance',
  'canManageUsers',
  'canManageQuestions',
] as const;

export interface SecondaryAdminPermissionMeta {
  key: SecondaryAdminPermissionKey;
  labelTh: string;
  descriptionTh: string;
}

export const SECONDARY_ADMIN_PERMISSION_META: readonly SecondaryAdminPermissionMeta[] = [
  {
    key: 'canToggleSystemLock',
    labelTh: 'เปิด / ปิดล็อกทั้งระบบ',
    descriptionTh: 'สามารถสั่งปิดล็อกหรือเปิดใช้งานทั้งแอปสำหรับนักเรียนและผู้ปกครองได้ทันที',
  },
  {
    key: 'canManageLiveControl',
    labelTh: 'ควบคุมผู้ใช้สด & ปิดเกม',
    descriptionTh: 'ปิดเกมทันที ล็อกบัญชีรายบุคคล ตั้งเป้าเกม ปรับด่านบังคับ และส่งประกาศเด้งหน้าจอ',
  },
  {
    key: 'canManageHomework',
    labelTh: 'สั่งการบ้านรายวัน & ตรวจงาน',
    descriptionTh: 'สร้างการบ้านรายวัน กำหนดนักเรียนเป้าหมาย และปิด/สรุปการบ้านได้',
  },
  {
    key: 'canManageGovernance',
    labelTh: 'วันสอบ ม.1 · Pretest · เคอร์ฟิว',
    descriptionTh: 'ปรับตั้งค่า Daily Pretest เวลาเคอร์ฟิว ประกาศหน้าแอป และรีเซ็ตสิทธิ์รายวัน',
  },
  {
    key: 'canManageUsers',
    labelTh: 'ดูแลบัญชีนักเรียนและผู้ปกครอง',
    descriptionTh: 'อนุมัติผู้สมัครใหม่ แก้ไขชื่อ ระงับ/เปิดบัญชี STUDENT & PARENT และเชื่อมผู้ปกครอง',
  },
  {
    key: 'canManageQuestions',
    labelTh: 'คลังข้อสอบ & นำเข้าข้อสอบ',
    descriptionTh: 'ตรวจสอบคุณภาพข้อสอบ (QC) และนำเข้าข้อสอบจากไฟล์ PDF / รูปภาพ / สเปรดชีต',
  },
] as const;

export const DEFAULT_SECONDARY_ADMIN_PERMISSIONS: SecondaryAdminPermissions = {
  canToggleSystemLock: true,
  canManageLiveControl: true,
  canManageHomework: true,
  canManageGovernance: true,
  canManageUsers: true,
  canManageQuestions: true,
};

export const FULL_SUPER_ADMIN_PERMISSIONS: SecondaryAdminPermissions = {
  canToggleSystemLock: true,
  canManageLiveControl: true,
  canManageHomework: true,
  canManageGovernance: true,
  canManageUsers: true,
  canManageQuestions: true,
};

export interface SecondaryAdminRecord {
  uid: string;
  adminLabel: string;
  permissions: SecondaryAdminPermissions;
  updatedByUid: string;
  updatedAt: string;
}

export function sanitizeAdminLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 80);
}

export function normalizeSecondaryAdminPermissions(
  raw: unknown,
  fallback: SecondaryAdminPermissions = DEFAULT_SECONDARY_ADMIN_PERMISSIONS
): SecondaryAdminPermissions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const d = raw as Record<string, unknown>;
  return {
    canToggleSystemLock:
      typeof d.canToggleSystemLock === 'boolean'
        ? d.canToggleSystemLock
        : fallback.canToggleSystemLock,
    canManageLiveControl:
      typeof d.canManageLiveControl === 'boolean'
        ? d.canManageLiveControl
        : fallback.canManageLiveControl,
    canManageHomework:
      typeof d.canManageHomework === 'boolean'
        ? d.canManageHomework
        : fallback.canManageHomework,
    canManageGovernance:
      typeof d.canManageGovernance === 'boolean'
        ? d.canManageGovernance
        : fallback.canManageGovernance,
    canManageUsers:
      typeof d.canManageUsers === 'boolean' ? d.canManageUsers : fallback.canManageUsers,
    canManageQuestions:
      typeof d.canManageQuestions === 'boolean'
        ? d.canManageQuestions
        : fallback.canManageQuestions,
  };
}

export function resolveEffectiveAdminPermissions(
  role: string,
  stored?: Partial<SecondaryAdminPermissions> | null
): SecondaryAdminPermissions {
  if (role === 'SUPER_ADMIN') {
    return { ...FULL_SUPER_ADMIN_PERMISSIONS };
  }
  if (role === 'ADMIN') {
    return normalizeSecondaryAdminPermissions(stored, DEFAULT_SECONDARY_ADMIN_PERMISSIONS);
  }
  return {
    canToggleSystemLock: false,
    canManageLiveControl: false,
    canManageHomework: false,
    canManageGovernance: false,
    canManageUsers: false,
    canManageQuestions: false,
  };
}
