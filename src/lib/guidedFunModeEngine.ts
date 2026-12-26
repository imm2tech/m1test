import type {
  ExamModeType,
  GradeLevel,
  GuidedFunModeTier,
  Question,
  SubjectKey,
} from '../types/exam.ts';
import { buildTopicMiniLesson } from './topicMiniLessonEngine.ts';

const PRACTICE_LIKE_MODES: ReadonlySet<ExamModeType> = new Set<ExamModeType>([
  'practice',
  'learning',
  'weak_point',
  'wrong_book',
  'adaptive',
]);

/**
 * Progressive scaffolded fun-learning policy across primary grades:
 * - P.4 (`P4_FULL`): MathFunLab-style concept cues + 3-step hints + 1 retry-with-hint + relaxed timer
 *   across Practice, Wrong Book, Weak Point, Adaptive, AND Daily Pretest across all 6 subjects.
 * - P.5 (`P5_PRACTICE`): MathFunLab-style scaffolding in Practice, Wrong Book, Weak Point, and Adaptive;
 *   Daily Pretest & formal exams stay exam-ready to prepare for P.6.
 * - P.6: Unchanged (full M.1 exam readiness).
 */
export function resolveGuidedFunMode(params: {
  gradeLevel?: GradeLevel | 'all' | null;
  mode: ExamModeType;
}): GuidedFunModeTier | undefined {
  const { gradeLevel, mode } = params;
  if (gradeLevel === 'P4') {
    if (mode === 'daily_pretest' || PRACTICE_LIKE_MODES.has(mode)) {
      return 'P4_FULL';
    }
    return undefined;
  }
  if (gradeLevel === 'P5') {
    if (PRACTICE_LIKE_MODES.has(mode)) {
      return 'P5_PRACTICE';
    }
    return undefined;
  }
  return undefined;
}

export interface GuidedVisualCue {
  badgeTh: string;
  cueTh: string;
  tipTh: string;
  accentTone: 'sky' | 'emerald' | 'indigo' | 'amber' | 'teal' | 'violet';
}

const SUBJECT_FALLBACK_CUES: Record<
  SubjectKey,
  { badgeTh: string; cueTh: string; tipTh: string; accentTone: GuidedVisualCue['accentTone'] }
> = {
  math: {
    badgeTh: 'คณิตคิดสนุก · หลักคิดเร็ว',
    cueTh: 'ขีดเส้นใต้ตัวเลขสำคัญกับสิ่งที่โจทย์ถาม แล้วลองวาดภาพหรือตั้งสมการทีละขั้น',
    tipTh: 'เช็กหน่วยและตรวจคำตอบย้อนกลับทุกครั้งก่อนกดเลือก',
    accentTone: 'sky',
  },
  science: {
    badgeTh: 'วิทย์คิดสนุก · หลักสังเกต',
    cueTh: 'สังเกต "เหตุ → ผล" ของปรากฏการณ์หรือการทดลอง และแยกตัวแปรที่เปลี่ยนกับสิ่งที่คงที่',
    tipTh: 'เชื่อมโยงกับของจริงรอบตัว จะช่วยให้ตัดตัวเลือกที่ไม่สมเหตุสมผลได้ง่ายขึ้น',
    accentTone: 'emerald',
  },
  english: {
    badgeTh: 'อังกฤษคิดสนุก · จุดสังเกตประโยค',
    cueTh: 'หาประธาน (เอกพจน์/พหูพจน์) และคำบอกเวลาในประโยคก่อนเลือกคำตอบ',
    tipTh: 'ลองอ่านออกเสียงประโยคเต็มพร้อมตัวเลือกที่คิดไว้ เพื่อเช็กความหมาย',
    accentTone: 'indigo',
  },
  thai: {
    badgeTh: 'ภาษาไทยคิดสนุก · หลักอ่านจับใจความ',
    cueTh: 'อ่านโจทย์ให้ครบทุกคำ สังเกตคำสำคัญ ใจความหลัก หรือรูปเสียงของพยางค์',
    tipTh: 'ระวังคำว่า "ไม่ใช่ / ยกเว้น / ข้อใดต่างจากพวก"',
    accentTone: 'amber',
  },
  social: {
    badgeTh: 'สังคมคิดสนุก · หลักเชื่อมโยง',
    cueTh: 'แยกให้ออกว่าโจทย์ถามเรื่องหน้าที่พลเมือง เศรษฐศาสตร์ ภูมิศาสตร์ หรือประวัติศาสตร์',
    tipTh: 'นึกถึงเหตุการณ์และประโยชน์ส่วนรวมที่เป็นหลักสากล',
    accentTone: 'teal',
  },
  aptitude: {
    badgeTh: 'คิดวิเคราะห์สนุก · จับรูปแบบ',
    cueTh: 'มองหาความสัมพันธ์หรือกฎการเปลี่ยนแปลงทีละขั้น (เพิ่มขึ้น ลดลง หมุน หรือสลับคู่)',
    tipTh: 'ทดลงในกระดาษทดสั้นๆ จะมองเห็นรูปแบบชัดเจนกว่าคิดในใจ',
    accentTone: 'violet',
  },
};

/**
 * Generates a concise, non-spoiler 1-line visual concept cue (just like MathFunLab's `visualCueTh`)
 * for ANY question across all 6 subjects, leveraging the curated topic mini-lesson library.
 */
export function buildGuidedVisualCue(
  question: Pick<Question, 'subject' | 'topic' | 'subtopic' | 'hint'>
): GuidedVisualCue {
  const base = SUBJECT_FALLBACK_CUES[question.subject] ?? SUBJECT_FALLBACK_CUES.math;
  try {
    const lesson = buildTopicMiniLesson({
      subject: question.subject,
      topic: question.topic,
      subtopic: question.subtopic,
      hint: question.hint,
    });
    const firstKeyPoint = lesson.keyPoints?.[0]?.trim();
    const cueTh = firstKeyPoint || lesson.summaryTh || base.cueTh;
    const tipTh = lesson.memoryTipTh || base.tipTh;
    return {
      badgeTh: `${base.badgeTh} · ${question.topic}`,
      cueTh,
      tipTh,
      accentTone: base.accentTone,
    };
  } catch {
    return {
      badgeTh: `${base.badgeTh} · ${question.topic}`,
      cueTh: base.cueTh,
      tipTh: base.tipTh,
      accentTone: base.accentTone,
    };
  }
}

export function getGuidedFunBannerCopy(
  tier: GuidedFunModeTier,
  mode: ExamModeType
): {
  titleTh: string;
  subtitleTh: string;
  badgeTh: string;
} {
  if (tier === 'P4_FULL' && mode === 'daily_pretest') {
    return {
      titleTh: 'โหมด ป.4 ปูพื้นฐานสนุก (Daily Pretest ไม่บีบเวลา)',
      subtitleTh:
        'มีกรอบช่วยนึกหลักการ + คำใบ้ 3 ขั้น และตอบผิดครั้งแรกได้โอกาสลองคิดใหม่อีก 1 รอบก่อนเฉลยละเอียดครับ',
      badgeTh: 'ป.4 · ปูพื้นฐานครบ 6 วิชา',
    };
  }
  if (tier === 'P4_FULL') {
    return {
      titleTh: 'โหมด ป.4 ปูพื้นฐานสนุก (ครบทุกวิชา)',
      subtitleTh:
        'ค่อยๆ คิดทีละขั้น มีกรอบหลักการ คำใบ้ 3 ระดับ และโอกาสลองแก้ตัว 1 รอบหากตอบผิดครั้งแรก',
      badgeTh: 'ป.4 · Guided Fun',
    };
  }
  return {
    titleTh: 'โหมด ป.5 ฝึกคิดทีละขั้น (เตรียมพร้อมขึ้น ป.6)',
    subtitleTh:
      'ในโหมดฝึกฝนมีกรอบหลักการ คำใบ้ 3 ขั้น และลองคิดใหม่ 1 รอบเมื่อตอบผิด (ส่วน Daily Pretest จะฝึกทำเองเหมือนสนามสอบ)',
    badgeTh: 'ป.5 · Guided Practice',
  };
}
