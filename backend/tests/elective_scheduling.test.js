import { test } from 'node:test';
import assert from 'node:assert/strict';
import { item, run, time, rooms } from './generatorFixtures.js';
test('combined 70 student offering blocks both divisions, synchronizes OR options', () => {
  const r = run(
    [
      item(1, { divisionIds: [1, 2], strength: 70, electiveGroupId: 4 }),
      item(2, { electiveGroupId: 4, preferred: 'b' }),
      item(3, { divisionIds: [2] }),
    ],
    { rooms: [{ id: 9, capacity: 40 }, ...rooms] },
  );
  const get = (id) => r.assignments.find((x) => x.subjectId === id);
  assert.equal(r.status, 'READY');
  assert.notEqual(get(1).assignedRoom, 9);
  assert.equal(time(get(1)), time(get(2)));
  assert.notEqual(time(get(1)), time(get(3)));
  assert.notEqual(get(1).assignedRoom, get(2).assignedRoom);
});
test('one room or shared teacher relaxes sync without double booking', () => {
  for (const opts of [{ rooms: [rooms[0]] }, { faculty: [{ id: 'a', limit: 2 }] }]) {
    const r = run(
      [1, 2].map((i) => item(i, { electiveGroupId: 4 })),
      opts,
    );
    assert.equal(r.status, 'READY');
    assert.equal(new Set(r.assignments.map(time)).size, 2);
    assert.equal(r.diagnostics.relaxedElectives.length, 2);
  }
});
