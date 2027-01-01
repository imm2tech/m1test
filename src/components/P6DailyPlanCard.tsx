import React,{useState} from 'react';
import {CheckCircle2,Circle,Play,Sparkles} from 'lucide-react';
import {P6_BONUS_OPTIONS,type P6DailyPlan,type P6PlanStepKey} from '../lib/p6DailyPlan';
export function P6DailyPlanCard({plan,tired,onTiredChange,onStartStep,onBonus}:{plan:P6DailyPlan;tired:boolean;onTiredChange:(v:boolean)=>void;onStartStep:(k:P6PlanStepKey)=>void;onBonus:(k:string)=>void}){
 const [showBonus,setShowBonus]=useState(false);
 const next=plan.steps.find(s=>!s.done&&!s.optional);
 return <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div><h2 className="text-lg font-bold text-slate-900">ภารกิจวันนี้ ป.6 · {plan.completedSteps}/{plan.requiredSteps} ขั้น</h2>
   <p className="text-sm text-slate-600">แผนหลักประมาณ {plan.totalMinutes} นาที · วิชาเน้นสัปดาห์นี้ {plan.focusLabelTh}{plan.nearestExam?` · สนามใกล้สุด ${plan.nearestExam.labelTh} อีก ${plan.nearestExam.daysLeft} วัน`:''}</p>
   <p className="mt-1 text-xs text-slate-500">{plan.noteTh}</p></div>
   <label className="flex min-h-[40px] items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold"><input type="checkbox" checked={tired} onChange={e=>onTiredChange(e.target.checked)}/> วันนี้เหนื่อย</label>
  </div>
  <ol className="mt-4 space-y-2">{plan.steps.map((s,i)=><li key={s.key} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3">
   {s.done?<CheckCircle2 className="h-5 w-5 text-emerald-600"/>:<Circle className="h-5 w-5 text-slate-300"/>}
   <div className="min-w-0 flex-1"><div className="font-semibold text-slate-900">{i+1}. {s.titleTh} <span className="text-xs font-normal text-slate-500">~{s.minutes} นาที{s.optional?' · ไม่บังคับวันนี้':''}</span></div><div className="text-xs text-slate-500">{s.detailTh}</div></div>
   {!s.done&&<button type="button" onClick={()=>onStartStep(s.key)} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-indigo-600 px-3 text-sm font-bold text-white"><Play className="h-4 w-4"/>{next?.key===s.key?'เริ่มขั้นถัดไป':'เริ่ม'}</button>}
  </li>)}</ol>
  {plan.complete&&<div className="mt-4 rounded-xl bg-white p-3"><div className="font-bold text-emerald-700">ครบแผนหลักวันนี้แล้ว เก่งมาก วันนี้ทำได้ดีแล้ว</div><p className="mt-1 text-xs text-slate-500">{plan.bonusNoteTh}</p>
   {!showBonus?<button type="button" onClick={()=>setShowBonus(true)} className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-indigo-300 px-3 text-sm font-bold text-indigo-700"><Sparkles className="h-4 w-4"/>อยากทำเพิ่ม</button>
   :<div className="mt-2 flex flex-wrap gap-2">{P6_BONUS_OPTIONS.map(o=><button key={o.key} type="button" onClick={()=>onBonus(o.key)} className="min-h-[40px] rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white">{o.labelTh} ~{o.minutes} นาที</button>)}</div>}
  </div>}
 </section>;
}
