/**
 * เก็บ token ยืนยันสอบผ่าน Daily Pretest ที่เซิร์ฟเวอร์เซ็นให้
 * ใช้ยืนยันสถานะผ่านข้าม deploy/รีสตาร์ทของเซิร์ฟเวอร์ (SQLite ชั่วคราวถูกล้าง)
 * token ผูกกับผู้ใช้และวันที่ฝั่งเซิร์ฟเวอร์ ปลอมเองไม่ได้
 */
const STORAGE_KEY = 'smart-m1:pretest-pass-token';

export function getStoredPretestPassToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storePretestPassToken(token: string | null | undefined): void {
  if (!token) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // โหมดไม่เก็บข้อมูล (เช่น private) ข้ามไป สถานะจะอาศัยฐานข้อมูลเซิร์ฟเวอร์แทน
  }
}
