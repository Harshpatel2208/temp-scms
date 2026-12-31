import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/lib/timetable.js';
import { faculty, item, rooms, solve, time } from './generatorFixtures.js';

test('another layout changes placement while remaining deterministic', () => {
  const input = { calendar: DEFAULT_CONFIG, faculty, rooms, fixed: [], offerings: [item(1)] };
  const first = solve(input);
  const alternative = solve(input, 3);
  assert.equal(first.status, 'READY');
  assert.equal(alternative.status, 'READY');
  assert.notEqual(time(first.assignments[0]), time(alternative.assignments[0]));
  assert.deepEqual(alternative, solve(input, 3));
});
