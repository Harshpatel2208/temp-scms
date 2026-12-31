import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timetableValidation } from '../src/lib/timetableValidation.js';
import { workloadWarnings } from '../src/lib/timetableHours.js';

test('validation reports missing quotas and resource conflicts',()=>{
 const slots=[
  {divisionId:1,subjectId:2,professorId:'p',roomId:3,weekday:1,period:1,sessionType:'theory'},
  {divisionId:2,subjectId:4,professorId:'p',roomId:3,weekday:1,period:1,sessionType:'theory'}
 ];
 const r=timetableValidation({slots,scopeIds:[1],divisions:[{id:1,fixedClassroomId:5}],
  rooms:[{id:3,room_type:'CLASSROOM',capacity:40}],lessons:[],
  quotas:[{divisionId:1,subjectId:2,theory:{required:2,scheduled:1},labs:[{batchNumber:1,required:2,scheduled:0}]}]});
 assert.equal(r.canApply,false);
 assert.equal(r.theory.missing[0].missing,1);
 assert.equal(r.practical.missing[0].missing,2);
 assert.equal(r.conflicts.professor.length,1);
 assert.equal(r.conflicts.classroom.length,1);
 assert.equal(r.fixedClassrooms.valid,false);
});

test('weekly quotas reject extra theory and lab periods as well as shortages',()=>{
 const base={slots:[],scopeIds:[1],divisions:[{id:1}],rooms:[],lessons:[]};
 const report=timetableValidation({...base,quotas:[{
   divisionId:1,subjectId:2,theory:{required:3,scheduled:4},
   labs:[{batchNumber:1,required:2,scheduled:4},{batchNumber:2,required:2,scheduled:2}]
 }]});
 assert.equal(report.canApply,false);
 assert.equal(report.theory.missing[0].excess,1);
 assert.equal(report.practical.missing[0].excess,2);
 assert.equal(report.practical.missing.length,1);
 const exact=timetableValidation({...base,quotas:[{
   divisionId:1,subjectId:2,theory:{required:3,scheduled:3},
   labs:[{batchNumber:1,required:2,scheduled:2}]
 }]});
 assert.equal(exact.canApply,true);
});

test('missing elective theory is advisory while core, excess and lab quotas still block',()=>{
 const base={slots:[],scopeIds:[1],divisions:[{id:1}],rooms:[],lessons:[]};
 const q={divisionId:1,subjectId:2,kind:'elective',theory:{required:3,scheduled:1},labs:[]};
 const report=timetableValidation({...base,quotas:[q]});
 assert.equal(report.canApply,true);
 assert.equal(report.theory.warnings[0].missing,2);
 assert.equal(timetableValidation({...base,quotas:[{...q,kind:'core'}]}).canApply,false);
 assert.equal(timetableValidation({...base,quotas:[{...q,theory:{required:3,scheduled:4}}]}).canApply,false);
 assert.equal(timetableValidation({...base,quotas:[{...q,labs:[{batchNumber:1,required:2,scheduled:0}]}]}).canApply,false);
});

test('overload alternatives exclude busy and unavailable teachers',()=>{
 const slots=[{divisionId:1,subjectId:1,professorId:'p',weekday:1,period:1},
  {divisionId:1,subjectId:1,professorId:'p',weekday:2,period:1},
  {divisionId:2,subjectId:2,professorId:'busy',weekday:1,period:1}];
 const w=workloadWarnings({slots,affected:[slots[0]],teachers:[
  {id:'p',limit:1,subjectIds:[1]},{id:'busy',limit:18,subjectIds:[1]},
  {id:'away',limit:18,subjectIds:[1]},{id:'free',limit:20,subjectIds:[1]}],
  availabilityAllows:id=>id!=='away'});
 assert.equal(w[0].assigned,2);
 assert.deepEqual(w[0].sessions[0].replacements.map(t=>t.id),['free']);
});

test('only soft warnings allow apply acknowledgement; a fixed-room violation blocks',()=>{
 const base={scopeIds:[1],divisions:[{id:1,fixedClassroomId:10}],rooms:[{id:11,room_type:'CLASSROOM',capacity:30}],
  lessons:[],quotas:[{divisionId:1,subjectId:2,theory:{required:1,scheduled:1},labs:[]}],
  slots:[{divisionId:1,subjectId:2,professorId:'p',roomId:11,weekday:1,period:1,sessionType:'theory'}]};
 const warningOnly=timetableValidation({...base,divisions:[{id:1,fixedClassroomId:11}],workloadWarnings:[{professorId:'p'}]});
 assert.equal(warningOnly.canApply,true);
 assert.equal(warningOnly.workload.valid,false);
 const fixedViolation=timetableValidation(base);
 assert.equal(fixedViolation.fixedClassrooms.valid,false);
 assert.equal(fixedViolation.canApply,false);
});

test('lab capacity overflow is a soft warning and names the affected batch and room',()=>{
 const r=timetableValidation({scopeIds:[1],divisions:[{id:1,fixedClassroomId:null}],
  rooms:[{id:9,name:'Lab 9',room_type:'COMPUTER_LAB',capacity:33}],
  lessons:[{divisionId:1,subjectId:2,professorId:'p',size:37,kind:'elective',batchCount:1}],
  quotas:[{divisionId:1,subjectId:2,theory:{required:0,scheduled:0},labs:[{batchNumber:1,required:2,scheduled:2}]}],
  slots:[{divisionId:1,subjectId:2,professorId:'p',roomId:9,roomName:'Lab 9',weekday:1,period:1,sessionType:'lab',batchKey:'E2-1',sessionId:'lab-a'},
    {divisionId:1,subjectId:2,professorId:'p',roomId:9,roomName:'Lab 9',weekday:1,period:2,sessionType:'lab',batchKey:'E2-1',sessionId:'lab-a'}]});
 assert.equal(r.laboratoryCapacity.valid,false);
 assert.equal(r.laboratoryCapacity.warnings[0].capacity,33);
 assert.equal(r.canApply,true);
});
