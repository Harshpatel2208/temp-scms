import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, buildPeriods, periodsOnDay, validDayPeriod, availabilityFromRows, generateTimetable, validatePlacement } from '../src/lib/timetable.js';
import { generatePracticalTimetable } from '../src/lib/practicalTimetable.js';

test('weekday limits apply to generation and manual placement',()=>{
  assert.deepEqual([1,2,3,4,5,6].map(d=>periodsOnDay(DEFAULT_CONFIG,d)),[6,6,6,6,6,4]);
  assert.equal(validDayPeriod(DEFAULT_CONFIG,6,5),false);
  const availability=availabilityFromRows([{professorId:'p',weekday:6,start:'13:20',end:'15:10'}]);
  const r=generateTimetable({divisions:[{id:1}],lessons:[{divisionId:1,subjectId:1,professorId:'p',count:1}],availability});
  assert.equal(r.slots.length,0);
  assert.equal(r.unplaced[0].missing,1);
  assert.ok(validatePlacement({slots:[],candidate:{divisionId:1,professorId:'p',weekday:6,period:5},
    config:DEFAULT_CONFIG,availability}).some(x=>x.code==='DAY_PERIOD_LIMIT'));
  assert.equal(buildPeriods(DEFAULT_CONFIG).length,6);
});

test('editable Saturday limit applies to practicals',()=>{
  const config={...DEFAULT_CONFIG,workingDays:[6],dailyPeriods:{6:4}};
  const availability=availabilityFromRows(['p','q','r'].map(professorId=>({professorId,weekday:6,start:'13:20',end:'15:10'})));
  const lessons=[{divisionId:1,divisionName:'A',semester:7,subjectId:1,professorId:'p',labProfessorIds:['q','r'],labHours:2,count:0,size:60}];
  const options={divisions:[{id:1,size:60}],lessons,availability,facultyOnly:true};
  assert.equal(generatePracticalTimetable({...options,config}).slots.length,0);
  const expanded=generatePracticalTimetable({...options,config:{...config,dailyPeriods:{6:6}}});
  assert.equal(expanded.slots.length,6);
  assert.ok(expanded.slots.every(s=>s.weekday===6 && s.period>=5));
});
