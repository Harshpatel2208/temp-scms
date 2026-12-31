import test from 'node:test';
import assert from 'node:assert/strict';
import { moveDraftSession } from '../../frontend/src/lib/timetableDraft.js';

const config={workingDays:[1,2]};
const periods=[{period:1,startMin:540,endMin:595},{period:2,startMin:595,endMin:650},{period:3,startMin:660,endMin:715}];
const lab=[1,2].map((period,i)=>({draftIndex:i,divisionId:1,subjectId:1,professorId:'a',roomId:1,
  weekday:1,period,sessionType:'lab',sessionId:'lab'}));
test('draft moves a practical together without changing the original',()=>{
  const moved=moveDraftSession(lab,0,2,1,config,periods);
  assert.deepEqual(moved.map(s=>[s.weekday,s.period]),[[2,1],[2,2]]);
  assert.equal(lab[0].weekday,1);
});
test('draft rejects a break or occupied faculty and room',()=>{
  assert.throws(()=>moveDraftSession(lab,0,2,2,config,periods),/break/);
  const busy={draftIndex:2,divisionId:2,subjectId:2,professorId:'a',weekday:2,period:1,sessionType:'theory'};
  assert.throws(()=>moveDraftSession([...lab,busy],0,2,1,config,periods),/occupied/);
});
