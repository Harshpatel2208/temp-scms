import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assignUnallocatedFaculty} from '../src/lib/autoFaculty.js';

test('uses subject expertise to break equal workload ties within the department', () => {
  const candidates = [
    { id: 'a', deptId: 1, limit: 30, expertiseIds: [] },
    { id: 'b', deptId: 1, limit: 30, expertiseIds: [7] },
    { id: 'c', deptId: 2, limit: 30, expertiseIds: [7] },
  ];
  const assignments = assignUnallocatedFaculty({
    candidates, demands: [{ subjectId: 7, divisionId: 1, deptId: 1, hours: 3 }],
  });
  assert.equal(assignments[0].professorId, 'b');
});
test('assigns the smaller load in the same department and respects limits',()=>{
 const candidates=[{id:'x',deptId:1,limit:100},{id:'y',deptId:1,limit:100},{id:'z',deptId:2,limit:100}];
 const demands=[{subjectId:1,divisionId:1,deptId:1,hours:3}];
 const result=assignUnallocatedFaculty({demands,candidates,fixedLoads:new Map([['x',50],['y',45],['z',0]])});
 assert.equal(result[0].professorId,'y');
 assert.equal(assignUnallocatedFaculty({demands,candidates,fixedLoads:new Map([['x',99],['y',99]])}).length,0);
});
test('keeps existing assignments and uses distinct teachers for parallel electives',()=>{
 const candidates=[{id:'a',deptId:1,limit:100},{id:'b',deptId:1,limit:100}];
 const base={divisionId:1,deptId:1,groupId:2,pickCount:1,hours:4};
 const r=assignUnallocatedFaculty({candidates,demands:[{...base,subjectId:1,professorId:'a'},{...base,subjectId:2}]});
 assert.equal(r.length,1);assert.equal(r[0].professorId,'b');
});
test('moves the smallest unlocked assignment to relieve overload within the department',()=>{
 const candidates=[{id:'x',deptId:1,limit:100},{id:'y',deptId:1,limit:100},{id:'z',deptId:2,limit:100}];
 const demands=[{subjectId:1,divisionId:1,deptId:1,professorId:'x',hours:3,movable:true},
   {subjectId:2,divisionId:1,deptId:1,professorId:'x',hours:8,movable:true}];
 const r=assignUnallocatedFaculty({candidates,demands,fixedLoads:new Map([['x',92],['y',45]])});
 assert.equal(r.length,1);assert.equal(r[0].subjectId,1);assert.equal(r[0].professorId,'y');
});
