export type P6PlanSubject='math'|'science'|'english'|'thai'|'social'|'aptitude';
export type P6PlanStepKey='daily'|'weak'|'foundation'|'timed';
export interface P6PlanStep{key:P6PlanStepKey;titleTh:string;detailTh:string;minutes:number;done:boolean;optional:boolean;subject?:P6PlanSubject}
export interface P6DailyPlan{dateKey:string;weekend:boolean;steps:P6PlanStep[];completedSteps:number;requiredSteps:number;complete:boolean;totalMinutes:number;focusSubject:P6PlanSubject;focusLabelTh:string;nearestExam:{labelTh:string;dateKey:string;daysLeft:number}|null;noteTh:string;bonusNoteTh:string}
const LABEL:Record<P6PlanSubject,string>={math:'คณิตศาสตร์',science:'วิทยาศาสตร์',english:'ภาษาอังกฤษ',thai:'ภาษาไทย',social:'สังคมศึกษา',aptitude:'เชาวน์ปัญญา'};
// วันสอบจริงทุกสนามของรุ่น ป.6 ปี 2570 (หมุดประกาศเลขที่นั่ง O-NET 8 ม.ค. อยู่ในเส้นเวลาปฏิทิน ไม่ใช่สนามสอบ จึงไม่ใส่ที่นี่)
// เดิมมีแค่ 3 สนามแรก ทำให้หลัง 31 ม.ค. nearestExam เป็น null ทั้งที่ยังเหลือพรีเทสห้องปกติและสนาม ม.1 อีก 3 รอบ
const EXAMS=[{labelTh:'พรีเทสเตรียมน้อมเกล้า (NTUN) ห้องเรียนพิเศษ',dateKey:'2027-01-24'},{labelTh:'O-NET ป.6',dateKey:'2027-01-30'},{labelTh:'พรีเทสสตรีวิทยา ๒',dateKey:'2027-01-31'},{labelTh:'พรีเทสเตรียมน้อมเกล้า (NTUN) ห้องเรียนปกติ',dateKey:'2027-02-14'},{labelTh:'สอบห้องเรียนพิเศษ ม.1',dateKey:'2027-02-27'},{labelTh:'สอบโรงเรียนวัตถุประสงค์พิเศษ ม.1',dateKey:'2027-03-06'},{labelTh:'สอบห้องเรียนทั่วไป ม.1',dateKey:'2027-03-27'}];
export function p6FocusSubject(stats:Array<{subject:string;attempted:number;accuracy:number}>):P6PlanSubject{
 const eligible=stats.filter(s=>s.attempted>=15&&s.subject in LABEL).sort((a,b)=>a.accuracy-b.accuracy);
 if(eligible[0])return eligible[0].subject as P6PlanSubject;
 const any=stats.filter(s=>s.attempted>0&&s.subject in LABEL).sort((a,b)=>a.accuracy-b.accuracy);
 return (any[0]?.subject as P6PlanSubject)||'math';
}
export function buildP6DailyPlan(input:{dateKey:string;dailyDone:boolean;weakQuestionsDone:number;foundationTodayBySubject:Partial<Record<'math'|'science'|'english',number>>;timedDoneThisWeekend:boolean;subjectStats:Array<{subject:string;attempted:number;accuracy:number}>;bonusSetsToday?:number}):P6DailyPlan{
 const day=new Date(`${input.dateKey}T12:00:00+07:00`).getUTCDay();
 const weekend=day===0||day===6;
 const focus=p6FocusSubject(input.subjectStats);
 const foundationSubject=(['math','science','english'].includes(focus)?focus:'math') as 'math'|'science'|'english';
 const steps:P6PlanStep[]=weekend?[
  {key:'daily',titleTh:'Daily Pretest 20 ข้อ',detailTh:'ทำก่อนอย่างอื่น ไม่ต้องเร่ง',minutes:12,done:input.dailyDone,optional:false},
  {key:'timed',titleTh:'ชุดจับเวลา 1 ชุด',detailTh:'สุดสัปดาห์ทำชุดเดียวพอ ผลใช้เลือกวิชาเน้นสัปดาห์หน้า',minutes:25,done:input.timedDoneThisWeekend,optional:false},
  {key:'weak',titleTh:'แก้จุดอ่อน 10 ข้อ',detailTh:`เน้น${LABEL[focus]}จากข้อที่ผิด`,minutes:8,done:input.weakQuestionsDone>=10,optional:false,subject:focus},
 ]:[
  {key:'daily',titleTh:'Daily Pretest 20 ข้อ',detailTh:'ทำก่อนอย่างอื่น ไม่ต้องเร่ง',minutes:12,done:input.dailyDone,optional:false},
  {key:'weak',titleTh:'แก้จุดอ่อน 10 ข้อ',detailTh:`เน้น${LABEL[focus]}จากข้อที่ผิด`,minutes:8,done:input.weakQuestionsDone>=10,optional:false,subject:focus},
  {key:'foundation',titleTh:`พื้นฐานคิดสนุก 1 ด่าน (${LABEL[foundationSubject]})`,detailTh:focus===foundationSubject?'เฉพาะวิชาอ่อนสุด ไม่บังคับครบ 3 วิชา':`วิชาอ่อนสุดคือ${LABEL[focus]} แต่พื้นฐานคิดสนุกมีเฉพาะคณิตศาสตร์/วิทยาศาสตร์/ภาษาอังกฤษ จึงเริ่มที่${LABEL[foundationSubject]}`,minutes:5,done:(input.foundationTodayBySubject[foundationSubject]??0)>=1,optional:false,subject:foundationSubject},
 ];
 const required=steps.filter(s=>!s.optional);
 const completed=required.filter(s=>s.done).length;
 const nearest=EXAMS.map(e=>({...e,daysLeft:Math.round((Date.parse(`${e.dateKey}T00:00:00+07:00`)-Date.parse(`${input.dateKey}T00:00:00+07:00`))/86400000)})).filter(e=>e.daysLeft>=0).sort((a,b)=>a.daysLeft-b.daysLeft)[0]??null;
 return{dateKey:input.dateKey,weekend,steps,completedSteps:completed,requiredSteps:required.length,complete:completed>=required.length,totalMinutes:required.reduce((a,s)=>a+s.minutes,0),focusSubject:focus,focusLabelTh:LABEL[focus],nearestExam:nearest,noteTh:weekend?'สุดสัปดาห์ทำชุดจับเวลา 1 ชุดก็เพียงพอแล้ว เก่งมากที่ทำตามแผน':'แผนหลัก 25 นาที ทำครบแล้วเก่งมาก วันที่ขาดไม่ชดเชยสองเท่า',bonusNoteTh:(input.bonusSetsToday??0)>0?'ทำโบนัสเพิ่มแล้ว เก่งมากที่สม่ำเสมอ เป้าหลักพรุ่งนี้ยังเท่าเดิม ไม่หนักขึ้น':'โบนัสเลือกเองได้ ไม่บังคับ ไม่เพิ่มภาระวันถัดไป และใช้แทน Daily พรุ่งนี้ไม่ได้ รางวัลยังอยู่ใต้เพดาน 600 เหรียญ / 900 XP ต่อวัน'};
}
export const P6_BONUS_OPTIONS=[
 {key:'game_arena',labelTh:'Game Arena สั้น ๆ',minutes:10},
 {key:'fun_lab',labelTh:'Fun Lab 1 ด่าน',minutes:5},
 {key:'weak10',labelTh:'จุดอ่อนอีก 10 ข้อ',minutes:8},
 {key:'timed_short',labelTh:'ชุดจับเวลาสั้น',minutes:15},
] as const;
