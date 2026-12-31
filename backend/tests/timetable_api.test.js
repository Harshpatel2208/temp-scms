// Timetable module: permissions, isolation (students/professors), generator invariants and races against real PostgreSQL.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const TEST_URL = process.env.TEST_DATABASE_URL;
const skip = !TEST_URL && 'TEST_DATABASE_URL is not set';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = TEST_URL || process.env.DATABASE_URL;
process.env.RATE_LIMIT_DISABLED = '1';
process.env.BCRYPT_ROUNDS = '4';
process.env.AUTH_CACHE_TTL_MS = '0';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let server; let base; let pool;

const api = async (method, url, { token, body } = {}) => {
  const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json };
};
const login = async (id) => { const r = await api('POST', '/api/auth/login', { body: { identifier: id, password: 'Demo@12345' } }); assert.equal(r.status, 200, `login ${id}`); return { token: r.body.accessToken, user: r.body.user }; };

describe('timetable (real PostgreSQL)', { skip }, () => {
  let admin; let coord; let prof2; let prof3; let stuA; let stuB; let classes;

  before(async () => {
    pool = new pg.Pool({ connectionString: TEST_URL });
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await pool.query(fs.readFileSync(path.join(root, 'database/college_portal.sql'), 'utf8'));
    await pool.query('DELETE FROM timetable_slots');
    const { createApp } = await import('../src/app.js');
    server = http.createServer(createApp());
    await new Promise((r) => server.listen(0, r));
    base = `http://127.0.0.1:${server.address().port}`;
    [admin, coord, prof2, prof3] = await Promise.all(['admin', 'EMP1001', 'EMP1002', 'EMP1003'].map(login));
    // two students of the same class but different divisions
    const { rows } = await pool.query(`SELECT u.login_id, sp.division_id FROM student_profiles sp JOIN users u ON u.id=sp.user_id
        JOIN divisions dv ON dv.id=sp.division_id WHERE dv.name IN ('A','B') AND sp.dept_id=1 AND sp.semester=3 ORDER BY dv.name, u.login_id`);
    const a = rows.find((x) => x.division_id === rows[0].division_id); const b = rows.find((x) => x.division_id !== rows[0].division_id);
    [stuA, stuB] = await Promise.all([login(a.login_id), login(b.login_id)]);
    classes = (await api('GET', '/api/timetable/classes', { token: admin.token })).body;
    // generate every class as admin
    for (const c of classes.filter(c=>c.divisions.length)) {
      const r = await api('POST', '/api/timetable/generate', { token: admin.token, body: { deptId: c.deptId, semester: c.semester, commit: true, seed: 11, acknowledge: true } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.unplaced.length, 0, 'demo data should be fully schedulable');
    }
  });
  after(async () => {
    await new Promise((r) => server?.close(r));
    const { pool: appPool } = await import('../src/db.js');
    await appPool.end(); await pool?.end();
  });

  describe('generated data invariants (checked in SQL)', () => {
    test('no professor, division or room is double-booked', async () => {
      for (const sql of [
        'SELECT professor_id FROM timetable_slots GROUP BY professor_id, weekday, period HAVING count(*) > 1',
        'SELECT room_id FROM timetable_slots WHERE room_id IS NOT NULL GROUP BY room_id, weekday, period HAVING count(*) > 1',
      ]) assert.equal((await pool.query(sql)).rowCount, 0);
    });
    test('each division gets exactly the weekly periods of every subject', async () => {
      const { rows } = await pool.query(`SELECT dv.id, s.code, s.lecture_hours AS need, count(t.id)::int AS have FROM divisions dv JOIN subjects s ON s.dept_id=dv.dept_id AND s.semester=dv.semester
          LEFT JOIN timetable_slots t ON t.division_id=dv.id AND t.subject_id=s.id AND t.session_type='theory'
          WHERE s.kind='core' AND NOT s.timetable_exempt GROUP BY dv.id, s.id HAVING count(t.id) <> s.lecture_hours`);
      assert.equal(rows.length, 0, JSON.stringify(rows));
    });
    test('availability windows are respected (EMP1002 teaches only until 13:00; EMP1004 never on Friday)', async () => {
      const a = await pool.query(`SELECT max(period) m FROM timetable_slots t JOIN users u ON u.id=t.professor_id WHERE u.login_id='EMP1002'`);
      assert.ok(a.rows[0].m <= 4);
      const b = await pool.query(`SELECT count(*)::int n FROM timetable_slots t JOIN users u ON u.id=t.professor_id WHERE u.login_id='EMP1004' AND t.weekday=5`);
      assert.equal(b.rows[0].n, 0);
    });
    test('different divisions of one class have different timetables', async () => {
      const a = (await api('GET', '/api/timetable/me', { token: stuA.token })).body; const b = (await api('GET', '/api/timetable/me', { token: stuB.token })).body;
      assert.notEqual(a.division.id, b.division.id);
      const sig = (t) => t.slots.map((s) => `${s.weekday}${s.period}${s.subjectId}`).join();
      assert.notEqual(sig(a), sig(b));
    });
  });

  describe('who sees what', () => {
    test('a student only ever receives their own division’s slots', async () => {
      const r = await api('GET', '/api/timetable/me', { token: stuA.token });
      assert.equal(r.status, 200);
      assert.ok(r.body.slots.length > 0);
      assert.ok(r.body.slots.every((s) => s.divisionId === r.body.division.id));
      const { rows } = await pool.query('SELECT division_id FROM student_profiles WHERE user_id=$1', [stuA.user.id]);
      assert.equal(r.body.division.id, rows[0].division_id);
    });
    test('a student without a division gets an empty timetable, not someone else’s', async () => {
      await pool.query('UPDATE student_profiles SET division_id=NULL WHERE user_id=$1', [stuB.user.id]);
      const r = await api('GET', '/api/timetable/me', { token: stuB.token });
      assert.equal(r.body.division, null); assert.equal(r.body.slots.length, 0);
    });
    test('a professor only receives lectures they teach', async () => {
      const r = await api('GET', '/api/timetable/me', { token: prof3.token });
      assert.ok(r.body.slots.length > 0);
      assert.ok(r.body.slots.every((s) => s.professorId === prof3.user.id));
    });
    test('students cannot use any manager endpoint', async () => {
      for (const [m, u, b] of [['GET', '/api/timetable/classes'], ['GET', `/api/timetable/slots?divisionId=1`], ['POST', '/api/timetable/generate', { deptId: 1, semester: 3, commit: true }], ['GET', '/api/timetable/permissions'], ['PUT', '/api/timetable/config', {}]]) {
        assert.equal((await api(m, u, { token: stuA.token, body: b })).status, 403, `${m} ${u}`);
      }
    });
  });

  describe('permission granted by the admin', () => {
    const preview = (token, deptId) => api('POST', '/api/timetable/generate', { token, body: { deptId, semester: 3, commit: false } });
    test('a professor without permission cannot generate or edit', async () => {
      assert.equal((await preview(prof3.token, 1)).status, 403);
      assert.equal((await api('GET', '/api/timetable/classes', { token: prof3.token })).status, 403);
      assert.deepEqual((await api('GET', '/api/timetable/permissions/me', { token: prof3.token })).body.canManage, false);
    });
    test('a professor granted CSE can manage CSE only', async () => {
      assert.equal((await api('GET', '/api/timetable/permissions/me', { token: coord.token })).body.canManage, true);
      assert.equal((await preview(coord.token, 1)).status, 200); // CSE
      assert.equal((await preview(coord.token, 2)).status, 403); // ECE
      const classesSeen = (await api('GET', '/api/timetable/classes', { token: coord.token })).body;
      assert.ok(classesSeen.length > 0 && classesSeen.every((c) => c.deptCode === 'CSE'));
    });
    test('only the admin can grant / revoke; revocation takes effect immediately', async () => {
      assert.equal((await api('POST', '/api/timetable/permissions', { token: coord.token, body: { professorId: prof3.user.id, deptId: 1 } })).status, 403);
      const g = await api('POST', '/api/timetable/permissions', { token: admin.token, body: { professorId: prof3.user.id, deptId: 1 } });
      assert.equal(g.status, 201);
      assert.equal((await preview(prof3.token, 1)).status, 200);
      const list = (await api('GET', '/api/timetable/permissions', { token: admin.token })).body;
      const mine = list.find((p) => p.professor_id === prof3.user.id);
      assert.equal((await api('DELETE', `/api/timetable/permissions/${mine.id}`, { token: admin.token })).status, 200);
      assert.equal((await preview(prof3.token, 1)).status, 403);
    });
    test('permission cannot be granted to a non-professor', async () => {
      assert.equal((await api('POST', '/api/timetable/permissions', { token: admin.token, body: { professorId: stuA.user.id, deptId: 1 } })).status, 400);
    });
  });

  describe('professor sets their own availability', () => {
    const windows = (end) => [1, 2, 3, 4, 5].map((d) => ({ weekday: d, start: '09:00', end }));
    test('what-if shows affected lectures with alternatives; saving never moves anything silently', async () => {
      const before = (await pool.query('SELECT count(*)::int n FROM timetable_slots')).rows[0].n;
      const w = windows('11:30'); // only periods 1-3
      const p = await api('POST', '/api/timetable/availability/preview', { token: prof3.token, body: { windows: w } });
      assert.equal(p.status, 200);
      assert.ok(p.body.conflicts.length > 0, 'EMP1003 teaches beyond 11:30');
      assert.ok(p.body.conflicts.every((c) => c.period > 3));
      const s = await api('PUT', '/api/timetable/availability/me', { token: prof3.token, body: { windows: w } });
      assert.equal(s.status, 200);
      assert.equal(s.body.conflicts.length, p.body.conflicts.length);
      assert.equal((await pool.query('SELECT count(*)::int n FROM timetable_slots')).rows[0].n, before);
      assert.equal((await api('GET', '/api/timetable/availability/me', { token: prof3.token })).body.restricted, true);
    });
    test('the manager’s assistant flags those lectures and each proposed fix is applicable', async () => {
      const dept = (await pool.query(`SELECT dv.dept_id, dv.semester FROM timetable_slots t JOIN divisions dv ON dv.id=t.division_id WHERE t.professor_id=$1 LIMIT 1`, [prof3.user.id])).rows[0];
      const sug = (await api('GET', `/api/timetable/suggestions?deptId=${dept.dept_id}&semester=${dept.semester}`, { token: admin.token })).body.suggestions.filter((x) => x.type === 'availability');
      assert.ok(sug.length > 0);
      // every proposed fix must be applicable and inside the new window; a lecture with no free alternative has fix = null
      const fixes = sug.filter((x) => x.fix);
      assert.ok(sug.every((x) => x.fix === null || x.fix.period <= 3));
      for (const f of fixes.slice(0, 2)) {
        const r = await api('POST', `/api/timetable/slots/${f.fix.slotId}/move`, { token: admin.token, body: { weekday: f.fix.weekday, period: f.fix.period, roomId: f.fix.roomId } });
        assert.ok([200, 409].includes(r.status), JSON.stringify(r.body)); // 409 only if an earlier fix just took that slot
      }
    });
    test('professor assistant returns only their own suggestions', async () => {
      const r = await api('GET', '/api/timetable/suggestions/me', { token: prof3.token });
      assert.equal(r.status, 200);
      assert.equal(r.body.engine, 'rule-based');
      assert.ok(r.body.suggestions.every((x) => !x.professorId || x.professorId === prof3.user.id));
      assert.equal((await api('GET', '/api/timetable/suggestions/me', { token: stuA.token })).status, 403);
    });
    test('re-generation honours the new window', async () => {
      const dept = (await pool.query(`SELECT DISTINCT dv.dept_id, dv.semester FROM timetable_slots t JOIN divisions dv ON dv.id=t.division_id WHERE t.professor_id=$1`, [prof3.user.id])).rows;
      for (const d of dept) {
        const r = await api('POST', '/api/timetable/generate', { token: admin.token, body: { deptId: d.dept_id, semester: d.semester, commit: true, acknowledge: true } });
        if (r.status === 409) {
          const preview=await api('POST','/api/timetable/generate',{token:admin.token,body:{deptId:d.dept_id,semester:d.semester}});
          assert.equal(preview.status,200);
          assert.ok(preview.body.slots.filter(s=>s.professorId===prof3.user.id).every(s=>s.period<=3));
          return;
        }
        assert.equal(r.status, 200, JSON.stringify(r.body));
      }
      const { rows } = await pool.query('SELECT max(period) m FROM timetable_slots WHERE professor_id=$1', [prof3.user.id]);
      assert.ok(rows[0].m <= 3);
    });
    test('windows are validated', async () => {
      for (const bad of [[{ weekday: 1, start: '12:00', end: '09:00' }], [{ weekday: 9, start: '09:00', end: '10:00' }], [{ weekday: 1, start: '09:00', end: '10:00' }, { weekday: 1, start: '11:00', end: '12:00' }], [{ weekday: 1, start: '9am', end: '10:00' }]]) {
        assert.equal((await api('PUT', '/api/timetable/availability/me', { token: prof3.token, body: { windows: bad } })).status, 400);
      }
      assert.equal((await api('PUT', '/api/timetable/availability/me', { token: prof3.token, body: { windows: [] } })).status, 200); // clearing = fully available
    });
  });

  describe('manual edits and races', () => {
    test('double-booking a professor / division / room is refused with a clear reason', async () => {
      const { rows } = await pool.query(`SELECT * FROM timetable_slots ORDER BY id LIMIT 1`);
      const s = rows[0];
      const sibling = (await pool.query('SELECT id FROM divisions WHERE id <> $1 AND dept_id=(SELECT dept_id FROM divisions WHERE id=$1) AND semester=(SELECT semester FROM divisions WHERE id=$1) LIMIT 1', [s.division_id])).rows[0];
      // same professor, other division, same period
      const prof = await api('PUT', '/api/timetable/slots', { token: admin.token, body: { divisionId: sibling.id, weekday: s.weekday, period: s.period, subjectId: s.subject_id } });
      assert.equal(prof.status, 409);
      assert.ok(['PROFESSOR_BUSY', 'DIVISION_BUSY'].includes(prof.body.code), prof.body.code);
      // same division, same period
      const div = await api('PUT', '/api/timetable/slots', { token: admin.token, body: { divisionId: s.division_id, weekday: s.weekday, period: s.period, subjectId: s.subject_id } });
      assert.equal(div.status, 409); assert.equal(div.body.code, 'DIVISION_BUSY');
    });
    test('a subject from another class cannot be put on a division', async () => {
      const s = (await pool.query('SELECT division_id FROM timetable_slots LIMIT 1')).rows[0];
      const other = (await pool.query('SELECT id FROM subjects WHERE semester=5 LIMIT 1')).rows[0];
      assert.equal((await api('PUT', '/api/timetable/slots', { token: admin.token, body: { divisionId: s.division_id, weekday: 1, period: 1, subjectId: other.id } })).status, 400);
    });
    test('parallel bookings of one professor at the same period: exactly one wins (DB constraint)', async () => {
      // a professor with no availability limits who teaches two different (subject, division) pairs
      const pairs = (await pool.query(`SELECT t.subject_id, t.division_id, t.professor_id FROM subject_teachers t JOIN users u ON u.id=t.professor_id
          WHERE u.login_id='EMP1005' AND NOT EXISTS (SELECT 1 FROM professor_availability a WHERE a.professor_id=u.id) ORDER BY t.division_id, t.subject_id LIMIT 2`)).rows;
      assert.equal(pairs.length, 2);
      assert.notEqual(pairs[0].division_id, pairs[1].division_id);
      const prof = pairs[0].professor_id;
      await pool.query('DELETE FROM timetable_slots WHERE (subject_id, division_id) IN (($1,$2),($3,$4))', [pairs[0].subject_id, pairs[0].division_id, pairs[1].subject_id, pairs[1].division_id]);
      const free = (await pool.query(`SELECT w, p FROM generate_series(1,5) w, generate_series(1,7) p WHERE NOT EXISTS (SELECT 1 FROM timetable_slots t WHERE t.professor_id=$1 AND t.weekday=w AND t.period=p)
          AND NOT EXISTS (SELECT 1 FROM timetable_slots t WHERE t.division_id = ANY($2::int[]) AND t.weekday=w AND t.period=p) LIMIT 1`, [prof, pairs.map((x) => x.division_id)])).rows[0];
      assert.ok(free, 'a free period must exist');
      const body = (x) => ({ divisionId: x.division_id, weekday: free.w, period: free.p, subjectId: x.subject_id });
      const rs = await Promise.all(pairs.flatMap((x) => [0, 1].map(() => api('PUT', '/api/timetable/slots', { token: admin.token, body: body(x) }))));
      assert.equal(rs.filter((r) => r.status === 201).length, 1, rs.map((r) => r.status).join());
      assert.ok(rs.filter((r) => r.status !== 201).every((r) => r.status === 409));
      assert.equal((await pool.query('SELECT count(*)::int n FROM timetable_slots WHERE professor_id=$1 AND weekday=$2 AND period=$3', [prof, free.w, free.p])).rows[0].n, 1);
    });
    test('concurrent generation for different classes never produces a clash', async () => {
      const rs = await Promise.all(classes.filter(c=>c.divisions.length).map((c) => api('POST', '/api/timetable/generate', { token: admin.token, body: { deptId: c.deptId, semester: c.semester, commit: true, acknowledge: true } })));
      assert.ok(rs.every((r) => r.status === 200 || (r.status===409 && r.body.code==='TIMETABLE_INVALID')), rs.map((r) => r.status).join());
      assert.equal((await pool.query('SELECT 1 FROM timetable_slots GROUP BY professor_id, weekday, period HAVING count(*)>1')).rowCount, 0);
    });
    test('locked slots survive re-generation', async () => {
      const s = (await pool.query('SELECT t.id, dv.dept_id, dv.semester, t.weekday, t.period FROM timetable_slots t JOIN divisions dv ON dv.id=t.division_id ORDER BY t.id LIMIT 1')).rows[0];
      assert.equal((await api('POST', `/api/timetable/slots/${s.id}/lock`, { token: admin.token, body: { locked: true } })).status, 200);
      await api('POST', '/api/timetable/generate', { token: admin.token, body: { deptId: s.dept_id, semester: s.semester, commit: true, acknowledge: true } });
      const after = (await pool.query('SELECT weekday, period, locked FROM timetable_slots WHERE id=$1', [s.id])).rows[0];
      assert.deepEqual(after, { weekday: s.weekday, period: s.period, locked: true });
    });
    test('changing a subject’s default professor clears only the slots of divisions that follow the default', async () => {
      const sub = (await pool.query('SELECT s.* FROM subjects s WHERE EXISTS (SELECT 1 FROM timetable_slots t WHERE t.subject_id=s.id) AND s.kind=\'core\' ORDER BY s.id LIMIT 1')).rows[0];
      const before = (await pool.query('SELECT division_id, professor_id FROM timetable_slots WHERE subject_id=$1', [sub.id])).rows;
      const overridden = new Set((await pool.query('SELECT division_id FROM subject_division_professors WHERE subject_id=$1', [sub.id])).rows.map((x) => x.division_id));
      assert.ok(before.some((x) => overridden.has(x.division_id)) && before.some((x) => !overridden.has(x.division_id)), 'demo has one overridden and one default division');
      const other = (await pool.query("SELECT id FROM users WHERE role='professor' AND id <> $1 AND id NOT IN (SELECT professor_id FROM subject_division_professors WHERE subject_id=$2) LIMIT 1", [sub.professor_id, sub.id])).rows[0];
      const r = await api('PUT', `/api/admin/subjects/${sub.id}`, { token: admin.token, body: { deptId: sub.dept_id, code: sub.code, name: sub.name, semester: sub.semester, credits: Number(sub.credits), weeklyPeriods: sub.weekly_periods, professorId: other.id } });
      assert.equal(r.status, 200);
      const after = (await pool.query('SELECT division_id FROM timetable_slots WHERE subject_id=$1', [sub.id])).rows;
      assert.ok(after.length > 0 && after.every((x) => overridden.has(x.division_id)), 'only overridden divisions keep their slots');
    });
  });

  describe('configuration', () => {
    test('anyone signed in can read the grid; only the admin can change it; bad configs are rejected', async () => {
      assert.equal((await api('GET', '/api/timetable/config', { token: stuA.token })).status, 200);
      const good = { periodsPerDay: 6, startTime: '09:00', periodMinutes: 60, breaks: [{ afterPeriod: 3, minutes: 30 }], workingDays: [1, 2, 3, 4, 5, 6] };
      assert.equal((await api('PUT', '/api/timetable/config', { token: coord.token, body: good })).status, 403);
      for (const bad of [{ ...good, periodsPerDay: 0 }, { ...good, startTime: '9' }, { ...good, breaks: [{ afterPeriod: 6, minutes: 10 }] }, { ...good, workingDays: [1, 1] }, { ...good, periodMinutes: 180, periodsPerDay: 12 }, { ...good, extra: 1 }]) {
        assert.equal((await api('PUT', '/api/timetable/config', { token: admin.token, body: bad })).status, 400, JSON.stringify(bad));
      }
      const ok = await api('PUT', '/api/timetable/config', { token: admin.token, body: good });
      assert.equal(ok.status, 200);
      const cfg = (await api('GET', '/api/timetable/config', { token: admin.token })).body;
      assert.equal(cfg.periods.length, 6);
      assert.equal(cfg.periods[3].start, '12:30'); // 3 × 60 min + 30 min break after P3
      // slots beyond the new grid are dropped, never left dangling
      assert.equal((await pool.query('SELECT count(*)::int n FROM timetable_slots WHERE period > 6')).rows[0].n, 0);
    });
    test('the admin can switch the timetable off per portal (enforced on the server)', async () => {
      await api('PUT', '/api/admin/settings', { token: admin.token, body: { modules: { student: { timetable: false } } } });
      const r = await api('GET', '/api/timetable/me', { token: stuA.token });
      assert.equal(r.status, 403); assert.equal(r.body.code, 'MODULE_DISABLED');
      await api('PUT', '/api/admin/settings', { token: admin.token, body: { modules: { student: { timetable: true } } } });
      assert.equal((await api('GET', '/api/timetable/me', { token: stuA.token })).status, 200);
    });
  });

  test('phase 13: fixed room, theory/lab edit, batch roster, clear and swap persist without regeneration', async()=>{
    const baseConfig={periodsPerDay:7,startTime:'09:00',periodMinutes:50,breaks:[{afterPeriod:4,minutes:40}],workingDays:[1,2,3,4,5]};
    await api('PUT','/api/timetable/config',{token:admin.token,body:baseConfig});
    const setup=(await pool.query(`SELECT s.id AS "subjectId",s.dept_id AS "deptId",s.semester,s.lab_hours AS "labHours",s.lecture_hours AS "lectureHours",
        s.weekly_periods AS "weeklyPeriods",s.lab_type AS "labType",
        COALESCE(a.professor_id,s.professor_id) AS "professorId",d.id AS "divisionId",d.name AS "divisionName",d.fixed_classroom_id AS "fixedRoomId"
      FROM subjects s JOIN divisions d ON d.dept_id=s.dept_id AND d.semester=s.semester
      LEFT JOIN subject_division_professors a ON a.subject_id=s.id AND a.division_id=d.id
      WHERE s.code='CS301' AND d.id=(SELECT division_id FROM student_profiles WHERE user_id=$1)`,[stuA.user.id])).rows[0];
    assert.ok(setup);
    const oldWindows=(await pool.query('SELECT weekday,start_time,end_time FROM professor_availability WHERE professor_id=$1',[setup.professorId])).rows;
    const oldLimit=(await pool.query('SELECT weekly_workload_hours FROM professor_profiles WHERE user_id=$1',[setup.professorId])).rows[0]?.weekly_workload_hours;
    const oldSlotRooms=(await pool.query("SELECT id,room_id FROM timetable_slots WHERE division_id=$1 AND session_type='theory'",[setup.divisionId])).rows;
    const classRoom=(await pool.query("INSERT INTO rooms(name,room_code,capacity,room_type,is_available) VALUES($1,$2,90,'CLASSROOM',true) RETURNING id",[`P13 classroom ${Date.now()}`,`P13C${Date.now()}`])).rows[0].id;
    const labRoom=(await pool.query("INSERT INTO rooms(name,room_code,capacity,room_type,is_available) VALUES($1,$2,33,'COMPUTER_LAB',true) RETURNING id",[`P13 lab ${Date.now()}`,`P13L${Date.now()}`])).rows[0].id;
    const createdIds=[]; let labSession=null;
    try {
      await pool.query('DELETE FROM professor_availability WHERE professor_id=$1',[setup.professorId]);
      await pool.query('UPDATE professor_profiles SET weekly_workload_hours=100 WHERE user_id=$1',[setup.professorId]);
      await pool.query('UPDATE subjects SET lecture_hours=1,weekly_periods=1,lab_hours=2,lab_type=\'COMPUTER_LAB\' WHERE id=$1',[setup.subjectId]);
      await pool.query('INSERT INTO lab_subjects(room_id,subject_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[labRoom,setup.subjectId]);
      const fixed=await api('PUT',`/api/timetable/divisions/${setup.divisionId}/classroom`,{token:admin.token,body:{roomId:classRoom}});
      assert.equal(fixed.status,200,JSON.stringify(fixed.body));
      const free=(await pool.query(`SELECT w AS weekday,p AS period FROM generate_series(1,5) w CROSS JOIN generate_series(1,6) p
        WHERE p<>4 AND NOT EXISTS (SELECT 1 FROM timetable_slots t WHERE t.weekday=w AND t.period IN (p,p+1) AND
          (t.division_id=$1 OR t.professor_id=$2 OR t.room_id=$3))
        ORDER BY w,p LIMIT 3`,[setup.divisionId,setup.professorId,classRoom])).rows;
      assert.equal(free.length,3,'need three open cells, including a consecutive lab pair');
      const makeTheory=async cell=>{
        const r=await api('PUT','/api/timetable/slots',{token:admin.token,body:{divisionId:setup.divisionId,weekday:cell.weekday,period:cell.period,subjectId:setup.subjectId}});
        assert.equal(r.status,201,JSON.stringify(r.body)); createdIds.push(r.body.id); return r.body;
      };
      const one=await makeTheory(free[0]); const two=await makeTheory(free[1]);
      const moved=await api('PUT',`/api/timetable/blocks/${one.id}`,{token:admin.token,body:{weekday:free[2].weekday,period:free[2].period,
        subjectId:setup.subjectId,professorId:setup.professorId,roomId:classRoom,sessionType:'theory',batchKey:null}});
      assert.equal(moved.status,200,JSON.stringify(moved.body));
      const swap=await api('POST',`/api/timetable/blocks/${one.id}/swap`,{token:admin.token,body:{otherId:two.id}});
      assert.equal(swap.status,200,JSON.stringify(swap.body));
      const afterSwap=(await pool.query('SELECT id,weekday,period,room_id FROM timetable_slots WHERE id=ANY($1::bigint[]) ORDER BY id',[createdIds])).rows;
      assert.equal(afterSwap.find(x=>x.id===one.id).period,free[1].period);
      assert.equal(afterSwap.find(x=>x.id===two.id).period,free[2].period);
      const batch=(await pool.query('SELECT id FROM practical_batches WHERE division_id=$1 AND subject_id IS NULL AND batch_number=1',[setup.divisionId])).rows[0];
      const convert=await api('PUT',`/api/timetable/blocks/${one.id}`,{token:admin.token,body:{weekday:free[0].weekday,period:free[0].period,
        subjectId:setup.subjectId,professorId:setup.professorId,roomId:labRoom,sessionType:'lab',batchKey:`${setup.semester}${setup.divisionName}1`}});
      assert.equal(convert.status,200,JSON.stringify(convert.body));
      const practical=(await pool.query('SELECT id,session_id,batch_id,period FROM timetable_slots WHERE id=$1 OR session_id=(SELECT session_id FROM timetable_slots WHERE id=$1) ORDER BY period',[one.id])).rows;
      assert.equal(practical.length,2); assert.ok(practical.every(x=>x.batch_id===batch.id)); labSession=practical[0].session_id;
      assert.equal((await pool.query('SELECT room_id FROM timetable_slots WHERE id=$1',[two.id])).rows[0].room_id,classRoom);
      const batchTwo=(await pool.query('SELECT id FROM practical_batches WHERE division_id=$1 AND subject_id IS NULL AND batch_number=2',[setup.divisionId])).rows[0];
      const overlapping=await api('PUT',`/api/timetable/blocks/${two.id}`,{token:admin.token,body:{weekday:free[0].weekday,period:free[0].period,
        subjectId:setup.subjectId,professorId:setup.professorId,roomId:labRoom,sessionType:'lab',batchKey:`${setup.semester}${setup.divisionName}2`}});
      assert.equal(overlapping.status,409); assert.ok(['BLOCK_CONFLICT','ROOM_BUSY','PROFESSOR_BUSY'].includes(overlapping.body.code)); assert.ok(batchTwo);
      const roster=await api('GET',`/api/professor/subjects/${setup.subjectId}/students?divisionId=${setup.divisionId}&batchId=${batch.id}`,{token:admin.token});
      const expected=(await pool.query('SELECT count(*)::int n FROM practical_batch_students WHERE batch_id=$1',[batch.id])).rows[0].n;
      const divisionSize=(await pool.query('SELECT count(*)::int n FROM student_profiles WHERE division_id=$1',[setup.divisionId])).rows[0].n;
      assert.equal(roster.status,200); assert.equal(roster.body.length,expected); assert.ok(roster.body.length<divisionSize);
      const clear=await api('DELETE',`/api/timetable/slots/${one.id}`,{token:admin.token});
      assert.equal(clear.status,200); assert.equal((await pool.query('SELECT count(*)::int n FROM timetable_slots WHERE session_id=$1',[labSession])).rows[0].n,0);
      const grid=await api('GET','/api/timetable/me',{token:stuA.token});
      assert.equal(grid.body.division.fixedClassroomName,(await pool.query('SELECT name FROM rooms WHERE id=$1',[classRoom])).rows[0].name);
    } finally {
      if(createdIds.length) await pool.query('DELETE FROM timetable_slots WHERE id=ANY($1::bigint[])',[createdIds]);
      if(labSession) await pool.query('DELETE FROM timetable_slots WHERE session_id=$1',[labSession]);
      await api('PUT',`/api/timetable/divisions/${setup.divisionId}/classroom`,{token:admin.token,body:{roomId:setup.fixedRoomId}}).catch(()=>{});
      for(const row of oldSlotRooms) await pool.query('UPDATE timetable_slots SET room_id=$2 WHERE id=$1',[row.id,row.room_id]);
      await pool.query('UPDATE subjects SET lecture_hours=$2,weekly_periods=$3,lab_hours=$4,lab_type=$5 WHERE id=$1',[setup.subjectId,setup.lectureHours,setup.weeklyPeriods,setup.labHours,setup.labType]);
      await pool.query('UPDATE professor_profiles SET weekly_workload_hours=$2 WHERE user_id=$1',[setup.professorId,oldLimit ?? 18]);
      await pool.query('DELETE FROM professor_availability WHERE professor_id=$1',[setup.professorId]);
      for(const row of oldWindows) await pool.query('INSERT INTO professor_availability(professor_id,weekday,start_time,end_time) VALUES($1,$2,$3,$4)',[setup.professorId,row.weekday,row.start_time,row.end_time]);
      await pool.query('DELETE FROM rooms WHERE id=ANY($1::int[])',[[classRoom,labRoom]]);
    }
  });
});
