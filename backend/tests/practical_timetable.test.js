import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePracticalTimetable, quotaReport } from '../src/lib/practicalTimetable.js';
test('practicals use paired periods on distinct days per batch', () => {
  const lessons=[{divisionId:1,divisionName:'C',semester:7,subjectId:1,professorId:'p',count:2,labHours:4,size:75}];
  const rooms=[{id:1,room_type:'CLASSROOM',capacity:80},...Array.from({length:3},(_,i)=>({id:i+2,room_type:'COMPUTER_LAB',capacity:25}))];
  const r=generatePracticalTimetable({divisions:[{id:1,size:75}],lessons,rooms});
  assert.equal(r.unplaced.length,0);
  const q=quotaReport(lessons,r.slots)[0];
  assert.equal(q.theory.scheduled,2);
  assert.deepEqual(q.labs.map(b=>b.scheduled),[4,4,4]);
  for(const key of ['7C1','7C2','7C3']) {
    const labs=r.slots.filter(s=>s.batchKey===key);
    assert.equal(new Set(labs.map(s=>s.weekday)).size,2);
  }
});

test('three separate practical batches can run in parallel in distinct labs with distinct professors',()=>{
  const lessons=[1,2,3].map(subjectId=>({divisionId:1,divisionName:'C',semester:7,subjectId,
    professorId:`p${subjectId}`,count:0,labHours:2,kind:'elective',batchCount:1,size:25}));
  const rooms=[1,2,3].map(id=>({id,room_type:'COMPUTER_LAB',capacity:30}));
  const r=generatePracticalTimetable({divisions:[{id:1,size:75}],lessons,rooms});
  assert.equal(r.unplaced.length,0);
  const sessions=lessons.map(l=>r.slots.filter(s=>s.subjectId===l.subjectId));
  assert.ok(sessions.every(x=>x.length===2));
  assert.equal(new Set(sessions.map(x=>`${x[0].weekday}:${x[0].period}`)).size,1);
  assert.equal(new Set(sessions.map(x=>x[0].roomId)).size,3);
  assert.equal(new Set(sessions.map(x=>x[0].professorId)).size,3);
});
