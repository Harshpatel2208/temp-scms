import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { DEFAULT_CONFIG } from '../src/lib/timetable.js';
const { preview, publish } = await tsImport('../src/generator/service.ts', import.meta.url);

function fixture() {
  const instructor = '10000000-0000-4000-8000-000000000001';
  const co = '10000000-0000-4000-8000-000000000002';
  const divs = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((semester) =>
    [1, 2].map((n) => ({ id: 10 * semester + n, semester, size: 35, name: String(n), code: 'CE' })),
  );
  const store = { sessions: [], draft: null, rooms: [{ id: 1, room_type: 'CLASSROOM', capacity: 70 }], co };
  const db = {
    async query(sql, args = []) {
      let rows = [];
      if (sql.includes('FROM divisions d JOIN departments'))
        rows = divs.filter((d) => args[1].includes(d.semester) && (!args[2] || args[2].includes(d.id)));
      else if (sql.startsWith('SELECT s.*'))
        rows = args[1].map((semester) => ({
          id: semester,
          semester,
          lecture_hours: 1,
          lab_hours: 0,
          name: 'Elective',
          kind: 'elective',
          group_id: semester,
          pick_count: 1,
        }));
      else if (sql.startsWith('SELECT u.id,u.full_name'))
        rows = [instructor, co].map((id) => ({ id, subjects: [1, 2, 3, 4, 5, 6, 7, 8], cap: 10 }));
      else if (sql.includes('FROM rooms r')) rows = store.rooms;
      else if (sql.includes('to_regclass')) rows = [{ present: true }];
      else if (sql.startsWith('SELECT assignment'))
        rows = store.sessions.filter((s) => !args[0].includes(s.division));
      else if (sql.startsWith('SELECT revision')) rows = [store.draft];
      else if (sql.startsWith('UPDATE timetable_drafts'))
        store.draft = { payload: args[2], revision: store.draft.revision + 1 };
      else if (sql.startsWith('DELETE FROM timetable_drafts')) store.draft = null;
      else if (sql.startsWith('INSERT INTO generator_sessions'))
        store.sessions.push({ division: args[0], assignment: JSON.parse(args[2]) });
      return { rows };
    },
  };
  return { db, store };
}
for (const mode of ['odd', 'even'])
  test(mode + ' DB adapter solves combined pools once and publishes members independently', async () => {
    const { db, store } = fixture();
    const sems = mode === 'odd' ? [1, 3, 5, 7] : [2, 4, 6, 8];
    const policies = sems.map((n) => ({
      subjectId: n,
      divisionIds: [10 * n + 1, 10 * n + 2],
      coTeachers: [store.co],
    }));
    const result = await preview(db, DEFAULT_CONFIG, { deptId: 1, mode, policies });
    assert.deepEqual(
      result.previews.map((p) => p.semester),
      sems,
    );
    assert.equal(result.assignments.length, 4);
    assert.equal(new Set(result.assignments.map((a) => a.weekday * 10 + a.period)).size, 4);
    assert.ok(result.assignments.every((a) => a.strength === 70 && a.facultyIds.length === 2));
    for (const p of result.previews.reverse()) {
      store.draft = { revision: 1, payload: structuredClone(p) };
      const [a, b] = p.report.divisionIds;
      const req = { deptId: 1, semester: p.semester, revision: 1, divisionIds: [a] };
      store.rooms[0].capacity = 69;
      const check = await publish(db, DEFAULT_CONFIG, { ...req, validateOnly: true });
      assert.equal(check.canPublish, false);
      await assert.rejects(publish(db, DEFAULT_CONFIG, req), /shortage/);
      store.rooms[0].capacity = 70;
      const saved = await publish(db, DEFAULT_CONFIG, req);
      assert.deepEqual(store.draft.payload.report.divisionIds, [b]);
      await assert.rejects(publish(db, DEFAULT_CONFIG, req), /Reload/);
      await publish(db, DEFAULT_CONFIG, { ...req, revision: saved.revision, divisionIds: [b] });
      assert.equal(store.draft, null);
    }
    assert.equal(store.sessions.length, 8);
  });
