import assert from 'node:assert/strict';
import {buildP6DailyPlan} from '../src/lib/p6DailyPlan.ts';
const stats=[{subject:'math',attempted:40,accuracy:55},{subject:'english',attempted:40,accuracy:80},{subject:'science',attempted:40,accuracy:70}];
const weekday=buildP6DailyPlan({dateKey:'2027-01-04',dailyDone:false,weakQuestionsDone:0,foundationTodayBySubject:{},timedDoneThisWeekend:false,subjectStats:stats});
assert.equal(weekday.totalMinutes,25);assert.equal(weekday.steps.length,3);assert.equal(weekday.focusSubject,'math');assert.equal(weekday.nearestExam?.dateKey,'2027-01-24');
const tired=buildP6DailyPlan({dateKey:'2027-01-04',tired:true,dailyDone:true,weakQuestionsDone:0,foundationTodayBySubject:{},timedDoneThisWeekend:false,subjectStats:stats});
assert.equal(tired.complete,true);assert.equal(tired.requiredSteps,1);
const weekend=buildP6DailyPlan({dateKey:'2027-01-02',dailyDone:true,weakQuestionsDone:10,foundationTodayBySubject:{},timedDoneThisWeekend:true,subjectStats:stats,bonusSetsToday:2});
assert.equal(weekend.weekend,true);assert.equal(weekend.complete,true);assert.match(weekend.bonusNoteTh,/เป้าหลักพรุ่งนี้ยังเท่าเดิม/);
for(const plan of [weekday,tired,weekend]){assert.doesNotMatch(plan.noteTh,/หยุด/);assert.doesNotMatch(plan.bonusNoteTh,/หยุด/);}
assert.match(tired.noteTh,/เก่งแล้ว/);assert.match(weekday.noteTh,/เก่งมาก/);assert.match(weekend.noteTh,/เก่งมาก/);
console.log('p6DailyPlanTests: PASS');
