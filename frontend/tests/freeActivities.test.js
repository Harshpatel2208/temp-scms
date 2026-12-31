import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFreeActivities } from '../src/lib/freeActivities.js';

test('free study fills only unoccupied periods without adding faculty or subject hours',()=>{
  const slots=[{weekday:1,period:1,subjectId:9,sessionType:'theory'}];
  const result=withFreeActivities(slots,{workingDays:[1]},[{period:1},{period:2},{period:3}],
    [{name:'Major Project'},{name:'Library'}]);
  assert.equal(result.length,3);
  assert.deepEqual(result[0],slots[0]);
  assert.ok(result.slice(1).every(s=>s.activity && !s.professorId && !s.roomId));
  assert.deepEqual(new Set(result.slice(1).map(s=>s.subjectName)),new Set(['Major Project','Library']));
});

test('without a project subject, free periods remain self-study',()=>{
  const result=withFreeActivities([],{workingDays:[1]},[{period:1}]);
  assert.equal(result[0].subjectName,'Library / self-study');
});
