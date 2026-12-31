import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publishSemesterPreview} from '../../frontend/src/lib/sharedPublish.js';

const preview = {deptId:4, semester:7, slots:[{divisionId:13},{divisionId:14}], report:{canApply:true}, unplaced:[]};

test('publish only the displayed semester using its newly saved revision',async()=>{
  const calls=[];
  const api={post: async (path,body)=>{calls.push({path,body});return {revision:5};}};
  await publishSemesterPreview(api,preview,4);
  assert.equal(calls.length,2);
  assert.equal(calls[0].path,'/timetable/draft');
  assert.equal(calls[0].body.revision,4);
  assert.deepEqual(calls[0].body.payload.slots,preview.slots);
  assert.deepEqual(calls[1],{path:'/timetable/draft/publish',body:{deptId:4,semester:7,revision:5}});
});
test('blocked previews and stale drafts cannot publish',async()=>{
  const calls=[];
  const api={post:async path=>{calls.push(path);throw Error('stale revision');}};
  await assert.rejects(publishSemesterPreview(api,{...preview,unplaced:[{}]},null),/Resolve/);
  await assert.rejects(publishSemesterPreview(api,preview,2),/stale revision/);
  assert.deepEqual(calls,['/timetable/draft']);
});
