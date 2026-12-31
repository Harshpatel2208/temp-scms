import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewSemesterSet } from '../src/services/timetableService.js';

test('parity previews query only the selected department', async () => {
  for (const [mode,semesters] of [['odd',[1,3,5,7]],['even',[2,4,6,8]]]) {
    const db={query:async (sql,params)=>{
      if(sql.includes('FROM divisions d JOIN departments')){
        assert.match(sql,/d\.dept_id=\$1/);
        assert.deepEqual(params,[42,semesters,null]);
      }else if(sql.includes('FROM subjects s LEFT JOIN')){
        assert.deepEqual(params,[42,semesters]);
      }else if(sql.includes('to_regclass'))return {rows:[{present:false}]};
      return {rows:[]};
    }};
    const result=await previewSemesterSet(db,{mode,deptId:42});
    assert.equal(result.deptId,42);
    assert.deepEqual(result.previews,[]);
  }
  await assert.rejects(()=>previewSemesterSet({}, {mode:'even'}));
});
