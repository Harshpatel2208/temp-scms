import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePracticalTimetable, quotaReport } from '../src/lib/practicalTimetable.js';
import { timetableValidation } from '../src/lib/timetableValidation.js';

test('rotate three subjects across three batches in the same paired blocks',()=>{
  const lessons=[1,2,3].map(subjectId=>({divisionId:1,divisionName:'A',semester:7,subjectId,
    professorId:'p'+subjectId,count:0,labHours:2,size:60}));
  const rooms=[1,2,3].map(id=>({id,room_type:'PRACTICAL_LAB',capacity:25}));
  const config={periodsPerDay:6,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2,3]};
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,rooms,config});
  assert.equal(r.unplaced.length,0);
  const first=r.slots.filter(s=>s.period===1 && s.weekday===1);
  assert.equal(first.length,3);
  assert.equal(new Set(first.map(s=>s.batchKey)).size,3);
  assert.equal(new Set(first.map(s=>s.subjectId)).size,3);
});

test('a subject may use different qualified teachers for simultaneous batches',()=>{
  const lessons=[{divisionId:1,divisionName:'A',semester:7,subjectId:1,professorId:'himani',
    labProfessorIds:['ashish','third'],count:0,labHours:2,size:60}];
  const rooms=[1,2,3].map(id=>({id,room_type:'COMPUTER_LAB',capacity:25}));
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,rooms,facultyOnly:true});
  assert.equal(r.unplaced.length,0);
  const first=r.slots.filter(s=>s.period%2===1);
  assert.equal(first.length,3);
  for (const field of ['professorId','roomId','batchKey']) assert.equal(new Set(first.map(s=>s[field])).size,3);
  assert.equal(new Set(first.map(s=>`${s.weekday}|${s.period}`)).size,1);
});

test('insufficient faculty or labs leaves the entire rotation unplaced',()=>{
  const lessons=[{divisionId:1,divisionName:'A',semester:7,subjectId:1,professorId:'p',
    labProfessorIds:['q'],count:0,labHours:2,size:60}];
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,facultyOnly:true});
  assert.equal(r.slots.length,0);
  assert.equal(r.unplaced.length,3);
});

test('all division batches attend a practical on the same day or the entire round stays unplaced',()=>{
  const lessons=[{divisionId:1,divisionName:'A',semester:7,subjectId:1,professorId:'p',
    labProfessorIds:['q','r'],count:0,labHours:2,size:60}];
  const config={periodsPerDay:6,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2,3]};
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,config,facultyOnly:true});
  assert.equal(r.unplaced.length,0);
  assert.equal(r.slots.length,6);
  assert.equal(new Set(r.slots.map(s=>s.weekday)).size,1);
  const impossible=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons:lessons.map(l=>({...l,labProfessorIds:[]})),
    config:{...config,periodsPerDay:4},facultyOnly:true});
  assert.equal(impossible.slots.length,0);
  assert.equal(impossible.unplaced.length,3);
});

test('moving one batch to another day blocks publication',()=>{
  const lessons=[{divisionId:1,divisionName:'A',semester:7,subjectId:1,professorId:'p',
    labProfessorIds:['q','r'],count:0,labHours:2,size:60}];
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,facultyOnly:true});
  const moved=r.slots.map(s=>s.batchKey==='7A3' ? {...s,weekday:2} : s);
  const quotas=quotaReport(lessons,moved);
  const report=timetableValidation({quotas,slots:[],scopeIds:[1],divisions:[{id:1}],rooms:[],lessons});
  assert.equal(report.canApply,false);
  assert.ok(report.practical.missing.some(m=>/same days|three student batches/.test(m.reason || '')));
});

test('three theory periods and two lab periods per batch satisfy the exact weekly quota',()=>{
  const lessons=[{divisionId:1,divisionName:'A',semester:5,subjectId:1,professorId:'p',
    labProfessorIds:['q','r'],count:3,labHours:2,size:60}];
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,facultyOnly:true,
    config:{periodsPerDay:6,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2,3,4,5]}});
  assert.equal(r.unplaced.length,0);
  const quotas=quotaReport(lessons,r.slots);
  assert.deepEqual(quotas[0].theory,{required:3,scheduled:3});
  assert.ok(quotas[0].labs.every(b=>b.required===2 && b.scheduled===2));
  assert.equal(timetableValidation({quotas,slots:r.slots,scopeIds:[1],
    divisions:[{id:1}],rooms:[],lessons,ignoreRooms:true}).canApply,true);
});

test('bounded practical retries retain deterministic placement and report impossible demand',()=>{
  const options={divisions:[{id:1,size:60}],lessons:[{divisionId:1,divisionName:'A',semester:3,
    subjectId:1,professorId:'p',count:1,labHours:2,size:60}],rooms:[],
    config:{periodsPerDay:4,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2]},seed:42};
  const a=generatePracticalTimetable(options), b=generatePracticalTimetable(options);
  const positions=r=>r.slots.map(({weekday,period,subjectId,batchKey})=>({weekday,period,subjectId,batchKey}));
  assert.deepEqual(positions(a),positions(b));
  assert.ok(a.unplaced.length>=3);
});
test('practicals use paired periods on distinct days per batch', () => {
  const lessons=[{divisionId:1,divisionName:'C',semester:7,subjectId:1,professorId:'p',labProfessorIds:['q','r'],count:2,labHours:4,size:75}];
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

test('prefer one lab window per division per day, with a fallback when days are limited',()=>{
  const lessons=[1,2,3].map(subjectId=>({divisionId:1,divisionName:'A',semester:7,subjectId,
    professorId:'p',count:0,labHours:2,kind:'elective',batchCount:1,size:20}));
  const rooms=[{id:1,room_type:'PRACTICAL_LAB',capacity:30}];
  const config={periodsPerDay:6,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2,3]};
  const spread=generatePracticalTimetable({divisions:[{id:1,size:20}],lessons,rooms,config});
  assert.equal(spread.unplaced.length,0);
  assert.equal(new Set(spread.slots.filter(s=>s.period===1).map(s=>s.weekday)).size,3);
  const fallback=generatePracticalTimetable({divisions:[{id:1,size:20}],lessons,rooms,
    config:{...config,workingDays:[1]}});
  assert.equal(fallback.unplaced.length,0);
  assert.equal(fallback.slots.length,6);
});

test('rotate each student batch without overlapping its practicals',()=>{
  const lessons=[1,2,3].map(subjectId=>({divisionId:1,divisionName:'A',semester:7,subjectId,
    professorId:`p${subjectId}`,count:0,labHours:2,size:60}));
  const rooms=[1,2,3].map(id=>({id,room_type:'PRACTICAL_LAB',capacity:30}));
  const config={periodsPerDay:6,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2,3]};
  const r=generatePracticalTimetable({divisions:[{id:1,size:60}],lessons,rooms,config});
  assert.equal(r.unplaced.length,0);
  for (const batch of ['7A1','7A2','7A3']) {
    const sessions=new Map(r.slots.filter(s=>s.batchKey===batch).map(s=>[s.sessionId,s.weekday]));
    assert.equal(sessions.size,3);
    const starts=r.slots.filter(s=>s.batchKey===batch && s.period%2===1)
      .map(s=>`${s.weekday}|${s.period}`);
    assert.equal(new Set(starts).size,3);
  }
});


test('faculty-only scheduling ignores rooms and respects other semesters faculty bookings', () => {
  const config={periodsPerDay:6,startTime:'09:00',periodMinutes:50,breaks:[],workingDays:[1,2,3]};
  const fixed=[{divisionId:99,subjectId:9,professorId:'p',weekday:1,period:1,roomId:77}];
  const lessons=[{divisionId:1,divisionName:'A',semester:3,subjectId:1,professorId:'p',labProfessorIds:['q','r'],count:3,labHours:2,size:60}];
  const r=generatePracticalTimetable({divisions:[{id:1,size:60,fixedClassroomId:77}],
    lessons,config,fixed,rooms:[],facultyOnly:true});
  assert.equal(r.unplaced.length,0);
  assert.ok(r.slots.every(s=>s.roomId===null));
  assert.ok(r.slots.every(s=>!(s.weekday===1 && s.period===1)));
  const times=r.slots.filter(s=>s.sessionType==='lab').map(s=>`${s.weekday}|${s.period}`);
  assert.equal(new Set(times).size,2);
});
