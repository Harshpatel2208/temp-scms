import { test } from 'node:test';
import assert from 'node:assert/strict';
import { item, run, time, rooms, faculty } from './generatorFixtures.js';
import { DEFAULT_CONFIG } from '../src/lib/timetable.js';
const lab = (i, opts = {}) => item(i, { subjectId: 1, kind: 'lab', batchKey: '6A' + i, batchId: i, ...opts });
test('parallel batches require three distinct rooms and teachers or leave the block empty', () => {
  const labs = [1, 2, 3].map((i) => lab(i, { block: 'A' }));
  const r = run(labs);
  assert.equal(r.assignments.length, 3);
  assert.equal(new Set(r.assignments.map(time)).size, 1);
  assert.equal(new Set(r.assignments.flatMap((a) => a.facultyIds)).size, 3);
  assert.equal(new Set(r.assignments.map((a) => a.assignedRoom)).size, 3);
  for (const opts of [{ rooms: rooms.slice(0, 4) }, { faculty: faculty.slice(0, 2) }]) {
    const x = run(labs, opts);
    assert.equal(x.assignments.length, 0);
    assert.equal(x.unassigned.length, 3);
    assert.equal(x.canPublish, false);
  }
});
test('repeat primary for consecutive batches then fallback on weekly capacity', () => {
  const r = run([lab(1, { allowed: [11] }), lab(2, { allowed: [13] }), lab(3, { allowed: [15] })], {
    faculty: [
      { id: 'a', limit: 4 },
      { id: 'b', limit: 2 },
    ],
  });
  assert.deepEqual(
    r.assignments.flatMap((a) => a.facultyIds),
    ['a', 'a', 'b'],
  );
});
test('Saturday end, break and availability apply to both periods', () => {
  const calendar = {
    ...DEFAULT_CONFIG,
    workingDays: [6],
    breaks: [{ afterPeriod: 1, minutes: 10 }],
    dailyPeriods: { 6: 6 },
  };
  const r = run([lab(1)], { calendar, faculty: [{ id: 'a', limit: 2, available: [63] }, faculty[1]] });
  assert.equal(time(r.assignments[0]), 63);
  assert.deepEqual(r.assignments[0].facultyIds, ['b']);
  assert.equal(run([lab(1, { allowed: [62, 64, 65] })], { calendar }).assignments.length, 0);
});
test('division theory blocks every batch, shared batch IDs cannot overlap across divisions', () => {
  const r = run([
    lab(1, { allowed: [11] }),
    item(2, { allowed: [12, 13] }),
    lab(3, { divisionIds: [2], batchId: 1, allowed: [11, 13] }),
  ]);
  assert.deepEqual(r.assignments.map(time).sort(), [11, 13, 13]);
});
