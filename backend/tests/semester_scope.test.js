import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewSemesterSet } from '../src/services/timetableService.js';

test('parity previews query only the selected department', async () => {
  for (const [mode,semesters] of [['odd',[1,3,5,7]],['even',[2,4,6,8]]]) {
    const db={query:async (sql,params)=>{
      assert.match(sql,/dv\.dept_id=\$2/);
      assert.deepEqual(params,[semesters,42]);
      return {rows:[]};
    }};
    const result=await previewSemesterSet(db,{mode,deptId:42});
    assert.equal(result.deptId,42);
    assert.deepEqual(result.previews,[]);
  }
  await assert.rejects(()=>previewSemesterSet({}, {mode:'even'}));
});
