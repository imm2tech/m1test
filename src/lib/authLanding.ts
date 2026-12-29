import type { UserRole } from '../types/auth';
import type { ModuleKey } from '../types/exam';

/** หน้าแรกตาม role: แอดมินลง Admin Center ผู้ปกครองลง Parent นักเรียนลง Dashboard */
export function getDefaultModuleForRole(role: UserRole): ModuleKey {
  if (role === 'PARENT') return 'parent';
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return 'admin';
  return 'dashboard';
}

export function isModuleAllowedForRole(mod: ModuleKey, role: UserRole): boolean {
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
  if (mod === 'offline_pack') return false;
  if (role === 'PARENT') {
    return (
      mod === 'parent' || mod === 'school_targets' || mod === 'resources' || mod === 'account'
    );
  }
  return (
    mod !== 'admin' &&
    mod !== 'parent' &&
    mod !== 'question_bank' &&
    mod !== 'practice' &&
    mod !== 'exam' &&
    mod !== 'speed_training'
  );
}

/**
 * ตัดสินหน้าเมื่อ auth ตั้งค่า activeModule
 * - จังหวะลงหน้าแรก (ล็อกอินสำเร็จ/โหลดหน้าใหม่/คืน session, alreadyLanded=false):
 *   แอดมินบังคับลง Admin Center เสมอ แม้หน้าเดิมจะเป็นหน้าที่แอดมินเข้าได้
 * - หลังจากลงหน้าแรกแล้ว (alreadyLanded=true): ไม่ดึงกลับ คงหน้าที่ผู้ใช้เลือกเอง
 *   ถ้าหน้านั้น role เข้าไม่ได้จึงค่อยไปหน้าเริ่มต้นของ role
 * - นักเรียน/ผู้ปกครอง: คงตรรกะเดิมทุกจังหวะ
 */
export function resolveAuthLandingModule(
  prev: ModuleKey,
  role: UserRole,
  alreadyLanded: boolean
): ModuleKey {
  if (!alreadyLanded && (role === 'ADMIN' || role === 'SUPER_ADMIN')) return 'admin';
  return isModuleAllowedForRole(prev, role) ? prev : getDefaultModuleForRole(role);
}
