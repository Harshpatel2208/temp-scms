import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyWorkload, balancedBatches, validateHours, replacementTeachers, workloadWarnings } from '../src/lib/timetableHours.js';
test('weekly load counts theory and distinct practical sessions', () => {
  const slots = [{professorId:'p',weekday:1,period:1},{professorId:'p',weekday:1,period:2,sessionType:'lab',sessionId:1},{professorId:'p',weekday:1,period:3,sessionType:'lab',sessionId:1}];
  assert.deepEqual(weeklyWorkload(slots,'p',2), {assigned:3,limit:2,remaining:0,overloaded:true,daily:{1:3}});
  assert.equal(weeklyWorkload(slots,'p',20).remaining,17);
});
test('custom 18-hour and 20-hour limits use one hour per lecture and two per lab',()=>{
  const slots=[{professorId:'p',weekday:1,period:1,sessionType:'theory'},
    {professorId:'p',weekday:2,period:1,sessionType:'lab',sessionId:'lab-a'},
    {professorId:'p',weekday:2,period:2,sessionType:'lab',sessionId:'lab-a'}];
  assert.deepEqual(weeklyWorkload(slots,'p',18),{assigned:3,limit:18,remaining:15,overloaded:false,daily:{1:1,2:2}});
  assert.deepEqual(weeklyWorkload(slots,'p',20),{assigned:3,limit:20,remaining:17,overloaded:false,daily:{1:1,2:2}});
});
test('balanced partitions preserve all students', () => {
  for (const n of [65,74,75,80]) {
    const students=Array.from({length:n},(_,i)=>i);
    const b=balancedBatches(students,3,'7C');
    assert.deepEqual(b.flatMap(x=>x.students),students);
    assert.ok(Math.max(...b.map(x=>x.students.length))-Math.min(...b.map(x=>x.students.length))<=1);
    assert.equal(b[2].name,'7C3');
  }
  assert.equal(balancedBatches([1,2],1).length,1);
  assert.throws(()=>balancedBatches([],4));
});
test('batch membership is rebalanced when class strength changes',()=>{
  const before=balancedBatches(Array.from({length:75},(_,i)=>i),3,'7C');
  const after=balancedBatches(Array.from({length:74},(_,i)=>i),3,'7C');
  assert.deepEqual(before.map(b=>b.students.length),[25,25,25]);
  assert.deepEqual(after.map(b=>b.students.length),[25,25,24]);
  assert.deepEqual(after.flatMap(b=>b.students),Array.from({length:74},(_,i)=>i));
});
test('subject hours and replacement ranking', () => {
  for (const n of [0,2,4]) assert.ok(validateHours(1,n));
  assert.ok(!validateHours(0,2)); assert.ok(!validateHours(1,3));
  const out=replacementTeachers({candidates:[{id:'a',subjectIds:[1]},{id:'b',subjectIds:[1]},{id:'c',subjectIds:[1]}],slots:[{professorId:'a',weekday:1,period:1}],subjectId:1,weekday:1,periods:[1,2],excludeId:'c'});
  assert.deepEqual(out.map(x=>x.id),['b']);
});

test('three practical batches count as six hours and limits remain editable', () => {
  const slots = [{professorId:'p',weekday:1,period:1,sessionType:'theory'},
    ...[1,2,3].flatMap((id)=>[1,2].map(period=>({professorId:'p',weekday:id,period,
      sessionType:'lab',sessionId:'batch'+id})))];
  assert.deepEqual(weeklyWorkload(slots,'p',18),{assigned:7,limit:18,remaining:11,overloaded:false,daily:{1:3,2:2,3:2}});
  assert.equal(weeklyWorkload(slots,'p',20).remaining,13);
  assert.equal(weeklyWorkload(slots,'p',6).overloaded,true);
});

test('practical replacements must be free for both periods and ranked by weekly load', () => {
  const proposed=[1,2].map(period=>({professorId:'p',weekday:1,period,subjectId:1,sessionType:'lab',sessionId:'s'}));
  const slots=[...proposed,{professorId:'busy',weekday:1,period:2,subjectId:2},
    {professorId:'loaded',weekday:2,period:1,subjectId:2}];
  const teachers=[{id:'p',limit:1,subjectIds:[1]},{id:'busy',limit:18,subjectIds:[1]},
    {id:'loaded',limit:18,subjectIds:[1]},{id:'free',limit:20,subjectIds:[1]},
    {id:'inactive',active:false,limit:18,subjectIds:[1]}];
  const warnings=workloadWarnings({slots,affected:proposed,teachers});
  assert.equal(warnings[0].assigned,2);
  assert.equal(warnings[0].sessions.length,1);
  assert.deepEqual(warnings[0].sessions[0].replacements.map(t=>t.id),['free','loaded']);
});
