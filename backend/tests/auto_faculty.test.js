import { test } from 'node:test';
import assert from 'node:assert/strict';
import { item, run, time, semestersFor, publishGuard, faculty } from './generatorFixtures.js';

for (const mode of ['odd', 'even'])
  test(mode + ' joint solve across all four semesters', () => {
    const sems = semestersFor(mode);
    assert.deepEqual(sems, mode === 'odd' ? [1, 3, 5, 7] : [2, 4, 6, 8]);
    const offerings = sems.map((n) => item(n, { semester: n, divisionIds: [n], qualifiedFacultyIds: ['a'] }));
    const r = run(offerings);
    assert.equal(r.status, 'READY');
    assert.equal(new Set(r.assignments.map(time)).size, 4);
    assert.deepEqual(run(offerings), r);
  });
test('backtracks out of first faculty choice when another semester needs it', () => {
  const r = run([
    item(1, { allowed: [11], qualifiedFacultyIds: ['a', 'b'] }),
    item(2, { allowed: [11], semester: 5, divisionIds: [2], qualifiedFacultyIds: ['a'] }),
  ]);
  assert.equal(r.status, 'READY');
  assert.equal(r.assignments[0].facultyIds[0], 'b');
  assert.equal(r.substitutions.length, 1);
});
test('two DAA instructors both consume load and cannot double book', () => {
  const r = run(
    [
      item(1, { coTeachers: ['b'], allowed: [11] }),
      item(2, { divisionIds: [2], allowed: [11] }),
      item(3, { allowed: [12], preferred: 'b' }),
    ],
    { faculty: faculty.map((p) => ({ ...p, limit: p.id === 'c' ? 2 : 1 })) },
  );
  assert.deepEqual(
    r.assignments.map((a) => a.facultyIds),
    [['a', 'b'], ['c'], ['c']],
  );
});
test('exhaustion gates only affected divisions, search cutoff is distinct', () => {
  const r = run([
    item(1, { qualifiedFacultyIds: [] }),
    item(2, { strength: 71, divisionIds: [2] }),
    item(3, { divisionIds: [3] }),
  ]);
  assert.deepEqual(
    r.unassigned.map((x) => x.reason),
    ['FACULTY_WEEKLY_LOAD_EXHAUSTED', 'NO_ROOM_AVAILABLE'],
  );
  assert.ok(r.unassigned.every((x) => x.suggestedFix && x.semester === 3));
  assert.equal(r.canPublish, false);
  assert.equal(publishGuard(r.unassigned, [3]), true);
  assert.equal(run([item(1)], { maxNodes: 0 }).unassigned[0].reason, 'SEARCH_LIMIT');
});
test('activities occupy students without any instructor or room', () => {
  const r = run(
    ['PROJ', 'SEMINAR', 'LIBRARY'].map((kind, i) => item(i, { kind })),
    { rooms: [], faculty: [] },
  );
  assert.equal(new Set(r.assignments.map(time)).size, 3);
  assert.ok(r.assignments.every((a) => !a.facultyIds.length && a.assignedRoom === null));
});
