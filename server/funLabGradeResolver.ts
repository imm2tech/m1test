import type { DatabaseSync } from 'node:sqlite';
import { computeEffectiveGradeLevel } from '../src/lib/gradePolicy.ts';
import {
  normalizeFunLabGradeLevel,
  type FunLabGradeLevel,
} from '../src/lib/funLabQuestionExpander.ts';
import { getStudentGradeRecord } from './governanceService.ts';
import { getTursoUser } from './tursoStore.ts';

/**
 * หาชั้นเรียนจริงของนักเรียนสำหรับเลือกชุดข้อ Fun Lab (ป.4 ใช้ชุดระดับ ป.4)
 *
 * ลำดับความเชื่อถือ:
 * 1. ชั้นที่บันทึกบนเซิร์ฟเวอร์ (Turso users.grade_level คำนวณชั้นปัจจุบัน
 *    ตามปีการศึกษา แล้วจึง student_grade_records / users ใน SQLite เดิม)
 *    — นักเรียน ป.5/ป.6 ที่มีบันทึกชั้นแล้วจึงอ้างเป็น ป.4 เพื่อทำข้อชุดง่าย
 *    ผ่านด่านแทนไม่ได้
 * 2. ถ้าไม่มีบันทึกชั้นบนเซิร์ฟเวอร์เลย (บัญชีเก่า) จึงใช้ค่าที่ client ส่งมา
 *    ซึ่ง App ส่งจาก authUser.gradeLevel / โปรไฟล์นักเรียน
 * ผู้ใช้ที่ไม่ใช่นักเรียน (แอดมิน/ผู้ปกครอง) ไม่ถูกบล็อกด้วย gate อยู่แล้ว
 * จึงใช้ค่าจาก client เพื่อให้แอดมินทดลองชุด ป.4 ได้
 */
export function decideFunLabGradeLevel(params: {
  role?: string;
  serverGradeLevel?: string | null;
  clientGradeLevel?: unknown;
}): FunLabGradeLevel {
  if (params.role === 'STUDENT' && params.serverGradeLevel) {
    return normalizeFunLabGradeLevel(params.serverGradeLevel);
  }
  return normalizeFunLabGradeLevel(params.clientGradeLevel);
}

export async function resolveFunLabGradeLevel(
  db: DatabaseSync,
  principal: { id: string; role?: string },
  clientGradeLevel: unknown
): Promise<FunLabGradeLevel> {
  if (principal.role !== 'STUDENT') {
    return decideFunLabGradeLevel({ role: principal.role, clientGradeLevel });
  }

  let serverGradeLevel: string | null = null;

  try {
    const tursoUser = await getTursoUser(principal.id);
    if (tursoUser?.gradeLevel) {
      serverGradeLevel = computeEffectiveGradeLevel(
        tursoUser.gradeLevel,
        tursoUser.gradeAcademicYear ?? null,
        new Date()
      ).effectiveGrade;
    }
  } catch {
    // Turso ใช้ไม่ได้ชั่วคราว: ลองบันทึกชั้นใน SQLite เดิมต่อ
  }

  if (!serverGradeLevel) {
    try {
      const record = getStudentGradeRecord(db, principal.id);
      if (record.isRecorded) {
        serverGradeLevel = record.effectiveGrade;
      }
    } catch {
      // ตารางบันทึกชั้นอาจไม่มีในบางสภาพแวดล้อม: ใช้ค่าจาก client แทน
    }
  }

  return decideFunLabGradeLevel({
    role: principal.role,
    serverGradeLevel,
    clientGradeLevel,
  });
}
