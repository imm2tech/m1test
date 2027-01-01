export type FoundationGradeLevel = 'P4' | 'P5' | 'P6';

export interface FoundationDailyTarget {
  perSubject: number;
  total: number;
  labelTh: string;
  noteTh: string;
}

/**
 * Recommended (not mandatory) foundation practice for one day.
 * Permanent unlock is 8 required units per subject; repeating all 24
 * every day is not a sensible daily goal. One short unit per subject
 * keeps the habit without crowding out Daily Pretest, weak-point work
 * or timed exam sets — especially for P.6 close to the exams.
 */
export function foundationDailyTarget(
  gradeLevel?: FoundationGradeLevel | string | null
): FoundationDailyTarget {
  if (gradeLevel === 'P6') {
    return {
      perSubject: 1,
      total: 3,
      labelTh: 'เป้าทบทวนสั้นวันนี้',
      noteTh:
        'ป.6 ใกล้สอบ: พื้นฐานเป็นทบทวนสั้นวิชาละ 1 ด่าน ไม่บังคับเก็บครบ 24 ด่าน เน้น Daily จุดอ่อน และชุดสอบจับเวลาเป็นหลัก',
    };
  }
  return {
    perSubject: 1,
    total: 3,
    labelTh: 'เป้าแนะนำวันนี้',
    noteTh: 'รักษาความสม่ำเสมอวิชาละ 1 ด่าน รวม 3 ด่าน ไม่ต้องทำครบ 24 ด่านในวันเดียว',
  };
}

export function foundationTargetText(todayUnits: number, target: number): string {
  return `${Math.max(0, Math.floor(todayUnits) || 0)}/${target}`;
}
