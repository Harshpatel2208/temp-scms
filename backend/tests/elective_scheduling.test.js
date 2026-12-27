import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePracticalTimetable } from '../src/lib/practicalTimetable.js';
import { timetableValidation } from '../src/lib/timetableValidation.js';

const lessons = [
  {subjectId:1,professorId:'a',groupId:4},
  {subjectId:2,professorId:'b',groupId:4},
  {subjectId:3,professorId:'c',groupId:5},
  {subjectId:4,professorId:'d',groupId:5},
].map(l=>({...l,divisionId:1,kind:'elective',pickCount:1,count:3,labHours:0,size:20}));
const divisions=[{id:1,size:40,fixedClassroomId:1}];
const rooms=[1,2,3].map(id=>({id,room_type:'CLASSROOM',capacity:40}));
test('one-choice alternatives run together in separate rooms; groups never overlap',()=>{
  const r=generatePracticalTimetable({lessons,divisions,rooms});
  assert.equal(r.unplaced.length,0);
  const slots=r.slots;
  for (const s of slots.filter(s=>s.subjectId===1)) {
    const partner=slots.find(t=>t.subjectId===2 && t.weekday===s.weekday && t.period===s.period);
    assert.ok(partner);
    assert.notEqual(partner.roomId,s.roomId);
  }
  const quotas=lessons.map(l=>({divisionId:1,subjectId:l.subjectId,theory:{required:3,scheduled:3},labs:[]}));
  const report=timetableValidation({slots,scopeIds:[1],divisions,rooms,lessons,quotas});
  assert.equal(report.canApply,true);
  const invalid=[...slots,{...slots[0],subjectId:3,professorId:'c',roomId:3}];
  assert.ok(timetableValidation({slots:invalid,scopeIds:[1],divisions,rooms,lessons,quotas}).conflicts.batch.length);
});
test('same professor cannot teach two options simultaneously',()=>{
  const same=lessons.slice(0,2).map(l=>({...l,professorId:'a'}));
  const r=generatePracticalTimetable({lessons:same,divisions,rooms});
  assert.equal(r.slots.length,0);
  assert.equal(r.unplaced.reduce((n,x)=>n+x.missing,0),6);
  assert.ok(r.unplaced.every(x=>x.reason.includes('shared free slot')));
});
test('multiple-choice groups are not treated as mutually exclusive',()=>{
  const multiple=lessons.slice(0,2).map(l=>({...l,pickCount:2}));
  const r=generatePracticalTimetable({lessons:multiple,divisions,rooms});
  assert.equal(new Set(r.slots.map(s=>s.weekday+'|'+s.period)).size,6);
});
