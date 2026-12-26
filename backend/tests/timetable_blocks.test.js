import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBlock } from '../src/lib/timetableBlocks.js';
import { DEFAULT_CONFIG } from '../src/lib/timetable.js';

const block={divisionId:1,subjectId:2,professorId:'p',roomId:3,weekday:1,period:1,sessionType:'lab',batchKey:'7C1'};
const room={id:3,room_type:'COMPUTER_LAB',capacity:33};
test('paired practical checks both periods and permits capacity and workload warnings',()=>{
 const result=checkBlock({block,room,config:DEFAULT_CONFIG,batchSize:37,limit:1,
   slots:[{divisionId:2,subjectId:4,professorId:'p',roomId:5,weekday:1,period:2}]});
 assert.ok(result.hard.some(x=>x.includes('Professor')));
 assert.ok(result.warnings.some(x=>x.code==='CAPACITY'));
 assert.ok(result.warnings.some(x=>x.code==='WORKLOAD'));
 assert.deepEqual(result.occupied,[1,2]);
});
test('different batches can run in parallel with distinct rooms and professors',()=>{
 const result=checkBlock({block,room,config:DEFAULT_CONFIG,slots:[
   {...block,batchKey:'7C2',professorId:'q',roomId:4,sessionId:'other'}]});
 assert.deepEqual(result.hard,[]);
});
test('a lab cannot cross a break or repeat on the same day',()=>{
 const result=checkBlock({block:{...block,period:4},room,config:DEFAULT_CONFIG,slots:[{...block,period:1}]});
 assert.ok(result.hard.some(x=>x.includes('consecutive')));
 assert.ok(result.hard.some(x=>x.includes('already has')));
});
