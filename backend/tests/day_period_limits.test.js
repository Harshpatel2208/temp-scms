import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, buildPeriods, periodsOnDay, validDayPeriod, availabilityFromRows, validatePlacement } from '../src/lib/timetable.js';

test('weekday limits apply to generation and manual placement',()=>{
  assert.deepEqual([1,2,3,4,5,6].map(d=>periodsOnDay(DEFAULT_CONFIG,d)),[6,6,6,6,6,4]);
  assert.equal(validDayPeriod(DEFAULT_CONFIG,6,5),false);
  const availability=availabilityFromRows([{professorId:'p',weekday:6,start:'13:20',end:'15:10'}]);
  assert.ok(validatePlacement({slots:[],candidate:{divisionId:1,professorId:'p',weekday:6,period:5},
    config:DEFAULT_CONFIG,availability}).some(x=>x.code==='DAY_PERIOD_LIMIT'));
  assert.equal(buildPeriods(DEFAULT_CONFIG).length,6);
});
