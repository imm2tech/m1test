import React from 'react';
import { Keyboard } from 'lucide-react';

/**
 * Keyboard shortcuts available inside an exam set, shown OUTSIDE
 * the exam room (Exam Center, before starting a set) so students
 * can learn them without starting a real set first.
 *
 * Keep this list in sync with the keydown handler in
 * src/components/ExamRunner.tsx:
 *   A/1 B/2 C/3 D/4  select a choice (multiple-choice only)
 *   U                mark "ไม่ทราบคำตอบ"
 *   L                mark "ยังไม่เคยเรียนเรื่องนี้"
 *   S                skip this question
 *   F                flag for review
 *   M                open/close the scratchpad
 *   ArrowLeft/Right  previous / next question
 * Shortcuts do not fire while typing in an input/textarea/select,
 * while paused, on the submit-confirmation screen, or while a
 * mini-lesson modal is open.
 */
const SHORTCUTS: Array<{ keys: string[]; labelTh: string }> = [
  { keys: ['A', 'B', 'C', 'D'], labelTh: 'เลือกคำตอบ ก ข ค ง (ข้อปรนัย)' },
  { keys: ['1', '2', '3', '4'], labelTh: 'เลือกคำตอบข้อ 1–4 แทนตัวอักษร (ข้อปรนัย)' },
  { keys: ['←', '→'], labelTh: 'ย้อนไปข้อก่อนหน้า / ไปข้อถัดไป' },
  { keys: ['U'], labelTh: 'ไม่ทราบคำตอบ' },
  { keys: ['L'], labelTh: 'ยังไม่เคยเรียนเรื่องนี้' },
  { keys: ['S'], labelTh: 'ข้ามข้อนี้' },
  { keys: ['F'], labelTh: 'ปักธงไว้ทบทวน / เอาธงออก' },
  { keys: ['M'], labelTh: 'เปิด / ปิดกระดาษทด' },
];

export const KeyboardShortcutsPanel: React.FC = () => (
  <section
    aria-label="ปุ่มลัดคีย์บอร์ดในห้องสอบ"
    className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
  >
    <h2 className="flex flex-wrap items-center gap-2 text-base font-bold break-words text-slate-900">
      <Keyboard className="h-5 w-5 shrink-0 text-[#0F4C81]" />
      ปุ่มลัดคีย์บอร์ดในห้องสอบ (ดูไว้ก่อนเริ่มชุดสอบ)
    </h2>
    <p className="mt-1 text-xs leading-relaxed text-slate-600">
      ใช้ได้เมื่ออยู่ในชุดสอบและไม่ได้กำลังพิมพ์ในช่องกรอกคำตอบ
      ตอนหยุดพัก หน้ายืนยันส่งข้อสอบ หรือบทเรียนย่อยเปิดอยู่ ปุ่มลัดจะไม่ทำงาน
      แตะหรือคลิกเลือกคำตอบตามปกติก็ได้เช่นกัน
    </p>
    <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {SHORTCUTS.map((item) => (
        <li
          key={item.labelTh}
          className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2"
        >
          <span className="flex shrink-0 flex-wrap items-center gap-1">
            {item.keys.map((key) => (
              <kbd
                key={key}
                className="inline-flex min-w-[24px] items-center justify-center rounded-md border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 shadow-[0_1px_0_rgba(15,23,42,0.15)]"
              >
                {key}
              </kbd>
            ))}
          </span>
          <span className="min-w-0 text-xs break-words text-slate-700">{item.labelTh}</span>
        </li>
      ))}
    </ul>
  </section>
);

export default KeyboardShortcutsPanel;
