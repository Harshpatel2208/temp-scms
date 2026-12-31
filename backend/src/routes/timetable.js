import { Router } from 'express';
import { z } from 'zod';
import { pool, query, withTransaction, audit } from '../db.js';
import { asyncHandler, badRequest, notFound, forbidden, conflict } from '../utils.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole, requireTimetableManager } from '../middleware/rbac.js';
import { userLimiter } from '../middleware/limits.js';
import { validate, idParam, uuidParam, strictObj } from '../middleware/validate.js';
import { requireModule } from '../services/themeService.js';
import * as tt from '../services/timetableService.js';
import * as blocks from '../services/timetableBlocks.js';
import { startPreviewJob, getPreviewJob } from '../services/timetablePreviewJobs.js';

const r = Router();
r.use(authenticate(), userLimiter);

// per-role module toggle (admin switches "timetable" off per portal)
r.use((req, res, next) => requireModule(req.user.role, 'timetable')(req, res, next));

const adminOnly = requireRole('admin');
const staff = requireRole('admin', 'professor');
const dept = z.coerce.number().int().positive();
const sem = z.coerce.number().int().min(1).max(12);

/* ------------------------- grid, config, own timetable ------------------------- */
r.get('/config', asyncHandler(async (_req, res) => {
  const config = await tt.getConfig(pool);
  const { buildPeriods } = await import('../lib/timetable.js');
  res.json({ config, periods: buildPeriods(config) });
}));

r.put('/config', adminOnly, validate({ body: tt.configSchema }), asyncHandler(async (req, res) => {
  const out = await withTransaction((c) => tt.saveConfig(c, req.body, req.user.id, req.query.removeInvalid==='1'));
  await audit(req.user.id, 'timetable.config', 'site_settings', 'timetable', out);
  res.json(out);
}));

// Students see their own division; professors see the classes they teach. Nothing else is addressable.
r.get('/me', asyncHandler(async (req, res) => {
  if (req.user.role === 'student') return res.json(await tt.studentTimetable(pool, req.user.id));
  if (req.user.role === 'professor') return res.json(await tt.professorTimetable(pool, req.user.id));
  throw forbidden('Use the manager views', 'ROLE_FORBIDDEN');
}));

/* --------------------------------- permissions --------------------------------- */
r.get('/permissions/me', staff, asyncHandler(async (req, res) => {
  const depts = await tt.managedDepts(pool, req.user);
  const profile = req.user.role === 'professor'
    ? (await query('SELECT dept_id AS "deptId", is_hod AS "isHod" FROM professor_profiles WHERE user_id=$1', [req.user.id])).rows[0]
    : null;
  res.json({ canManage: depts === 'all' || depts.length > 0, depts, isHod: !!profile?.isHod, hodDeptId: profile?.isHod ? profile.deptId : null });
}));
r.get('/permissions', staff, asyncHandler(async (req, res) => {
  const state = await tt.managedDepts(pool, req.user);
  const ownHodDept = req.user.role === 'professor'
    ? (await query('SELECT dept_id FROM professor_profiles WHERE user_id=$1 AND is_hod', [req.user.id])).rows[0]?.dept_id
    : null;
  if (req.user.role === 'professor' && !ownHodDept) throw forbidden('Only an administrator or HOD can manage delegated permissions', 'TIMETABLE_FORBIDDEN');
  const depts = req.user.role === 'admin' ? 'all' : ownHodDept ? [ownHodDept] : state;
  if (depts !== 'all' && !depts.length) throw forbidden('You cannot manage delegated permissions', 'TIMETABLE_FORBIDDEN');
  const { rows } = await query(
    `SELECT p.id, p.professor_id, u.full_name, u.login_id, p.dept_id, d.code AS dept_code, p.created_at
       FROM timetable_permissions p JOIN users u ON u.id=p.professor_id LEFT JOIN departments d ON d.id=p.dept_id
      WHERE ($1::boolean OR p.dept_id = ANY($2::int[])) ORDER BY u.full_name, d.code`, [depts === 'all', depts === 'all' ? [] : depts]);
  res.json(rows);
}));
r.get('/permissions/candidates', staff, asyncHandler(async (req, res) => {
  const state = await tt.managedDepts(pool, req.user);
  const ownHodDept = req.user.role === 'professor'
    ? (await query('SELECT dept_id FROM professor_profiles WHERE user_id=$1 AND is_hod', [req.user.id])).rows[0]?.dept_id
    : null;
  if (req.user.role === 'professor' && !ownHodDept) throw forbidden('Only an administrator or HOD can manage delegated permissions', 'TIMETABLE_FORBIDDEN');
  const depts = req.user.role === 'admin' ? 'all' : ownHodDept ? [ownHodDept] : state;
  if (depts !== 'all' && !depts.length) throw forbidden('You cannot manage delegated permissions', 'TIMETABLE_FORBIDDEN');
  const { rows } = await query(
    `SELECT u.id, u.full_name AS "fullName", u.login_id AS "loginId", d.id AS "deptId", d.code AS "deptCode"
       FROM users u JOIN professor_profiles pp ON pp.user_id=u.id JOIN departments d ON d.id=pp.dept_id
      WHERE u.role='professor' AND u.status='active' AND ($1::boolean OR d.id=ANY($2::int[])) ORDER BY d.code, u.full_name`,
    [depts === 'all', depts === 'all' ? [] : depts]);
  res.json(rows);
}));
r.post('/permissions', staff, validate({ body: strictObj({ professorId: z.string().uuid(), deptId: z.number().int().positive().nullable() }) }), asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') {
    const { rows } = await query('SELECT dept_id FROM professor_profiles WHERE user_id=$1 AND is_hod', [req.user.id]);
    if (!rows[0] || req.body.deptId == null || Number(rows[0].dept_id) !== req.body.deptId) {
      throw forbidden('HODs may grant permission only within their own department', 'TIMETABLE_FORBIDDEN');
    }
  }
  const { rowCount } = await query(
    `SELECT 1 FROM users u JOIN professor_profiles pp ON pp.user_id=u.id
      WHERE u.id=$1 AND u.role='professor' AND u.status='active'
        AND ($3::boolean OR $2::int IS NULL OR pp.dept_id=$2)`,
    [req.body.professorId, req.body.deptId, req.user.role === 'admin']);
  if (!rowCount) throw badRequest('Choose an active professor in the selected department');
  const { rows } = await query(
    `INSERT INTO timetable_permissions (professor_id, dept_id, granted_by) VALUES ($1,$2,$3) ON CONFLICT (professor_id, COALESCE(dept_id, 0)) DO NOTHING RETURNING id`,
    [req.body.professorId, req.body.deptId, req.user.id]);
  await audit(req.user.id, 'timetable.grant', 'user', req.body.professorId, { deptId: req.body.deptId });
  res.status(201).json({ id: rows[0]?.id ?? null });
}));
r.delete('/permissions/:id', staff, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const { rowCount } = req.user.role === 'admin'
    ? await query('DELETE FROM timetable_permissions WHERE id=$1', [req.params.id])
    : await query(
      `DELETE FROM timetable_permissions p USING professor_profiles pp
        WHERE p.id=$1 AND pp.user_id=$2 AND pp.is_hod AND p.dept_id=pp.dept_id`, [req.params.id, req.user.id]);
  if (!rowCount) throw notFound();
  await audit(req.user.id, 'timetable.revoke', 'permission', req.params.id);
  res.json({ ok: true });
}));

/* ----------------------- manager guard (admin or permitted professor) -------------------- */
const manage = (deptOf) => requireTimetableManager(deptOf);
const deptFromQueryOrBody = (req) => Number(req.query?.deptId ?? req.body?.deptId);
const deptFromDivision = async (divisionId) => {
  const { rows } = await query('SELECT dept_id FROM divisions WHERE id=$1', [divisionId]);
  if (!rows[0]) throw notFound('Division not found');
  return rows[0].dept_id;
};
const deptFromSlot = async (slotId) => {
  const { rows } = await query('SELECT dv.dept_id FROM timetable_slots t JOIN divisions dv ON dv.id=t.division_id WHERE t.id=$1', [slotId]);
  if (!rows[0]) throw notFound('Slot not found');
  return rows[0].dept_id;
};

/* ------------------------------- classes, rooms ------------------------------- */
r.get('/classes', staff, validate({ query: z.object({ all: z.enum(['0', '1']).default('0') }) }), asyncHandler(async (req, res) => {
  const depts = await tt.managedDepts(pool, req.user);
  if (depts !== 'all' && !depts.length) throw forbidden('You have not been given permission to manage timetables', 'TIMETABLE_FORBIDDEN');
  const { rows } = await query(
    `SELECT d.id AS "deptId", d.code AS "deptCode", d.name AS "deptName", c.semester, pr.duration_semesters AS "durationSemesters",
            COALESCE((SELECT json_agg(json_build_object('id',dv.id,'name',dv.name,'fixedRoomId',dv.fixed_classroom_id,'mentorId',dv.mentor_id,'mentorName',(SELECT full_name FROM users WHERE id=dv.mentor_id),'students',(SELECT count(*) FROM student_profiles sp WHERE sp.division_id=dv.id),
                       'slots',(SELECT count(*) FROM timetable_slots t WHERE t.division_id=dv.id)) ORDER BY dv.name)
                      FROM divisions dv WHERE dv.dept_id=d.id AND dv.semester=c.semester),'[]') AS divisions,
            (SELECT count(*) FROM subjects s WHERE s.archived_at IS NULL AND s.dept_id=d.id AND s.semester=c.semester)::int AS subjects,
            (SELECT count(*) FROM student_profiles sp WHERE sp.dept_id=d.id AND sp.semester=c.semester)::int AS students
       FROM (SELECT dept_id, semester FROM subjects WHERE archived_at IS NULL AND (lecture_hours > 0 OR lab_hours > 0) UNION   -- finished semesters kept on record (no periods) are not timetabled
             SELECT dept_id, semester FROM student_profiles UNION SELECT dept_id, semester FROM divisions
             UNION SELECT dp.id, g FROM departments dp CROSS JOIN generate_series(1, 12) g WHERE $3::boolean) c      -- all=1: every possible semester, even with no data yet
       JOIN departments d ON d.id=c.dept_id
       CROSS JOIN LATERAL (SELECT COALESCE(MAX(p.duration_semesters), 8)::int AS duration_semesters FROM programs p WHERE p.dept_id=d.id AND p.active) pr
      WHERE c.semester <= pr.duration_semesters AND ($1::boolean OR d.id = ANY($2::int[])) ORDER BY d.code, c.semester`,
    [depts === 'all', depts === 'all' ? [] : depts, req.query.all === '1']);
  res.json(rows);
}));
// Every admission batch of every programme: which years it spans (4-year degree 2025–29, 3-year BCA 2025–28, 2-year MCA 2025–27 …),
// where its students are now and how they are split into divisions.
r.get('/batches', staff, asyncHandler(async (req, res) => {
  const depts = await tt.managedDepts(pool, req.user);
  if (depts !== 'all' && !depts.length) throw forbidden('You have not been given permission to manage timetables', 'TIMETABLE_FORBIDDEN');
  const { rows } = await query(
    `SELECT d.id AS "deptId", d.code AS "deptCode", d.name AS "deptName", p.id AS "programId", COALESCE(p.code, d.code) AS "programCode", COALESCE(p.name, d.name) AS "programName",
            COALESCE(p.duration_semesters, 8)::int AS "durationSemesters", sp.batch_year AS "batchYear",
            min(sp.semester)::int AS "minSemester", max(sp.semester)::int AS "maxSemester", count(*)::int AS students,
            count(*) FILTER (WHERE sp.division_id IS NULL)::int AS unassigned, count(*) FILTER (WHERE sp.detained)::int AS detained,
            COALESCE((SELECT json_agg(json_build_object('name', t.name, 'students', t.n) ORDER BY t.name)
                        FROM (SELECT dv.name, count(*)::int AS n FROM student_profiles x JOIN users xu ON xu.id = x.user_id AND xu.status <> 'suspended' JOIN divisions dv ON dv.id = x.division_id
                               WHERE x.dept_id = sp.dept_id AND x.batch_year = sp.batch_year AND x.program_id IS NOT DISTINCT FROM sp.program_id GROUP BY dv.name) t), '[]') AS divisions
       FROM student_profiles sp JOIN users u ON u.id = sp.user_id AND u.status <> 'suspended' JOIN departments d ON d.id = sp.dept_id LEFT JOIN programs p ON p.id = sp.program_id
      WHERE ($1::boolean OR sp.dept_id = ANY($2::int[]))
      GROUP BY d.id, d.code, d.name, p.id, p.code, p.name, p.duration_semesters, sp.batch_year, sp.dept_id, sp.program_id
      ORDER BY d.code, 5, sp.batch_year DESC`, [depts === 'all', depts === 'all' ? [] : depts]);
  res.json(rows.map((b) => { const years = Math.ceil(b.durationSemesters / 2); return { ...b, years, endYear: b.batchYear + years, label: `${b.batchYear}–${String(b.batchYear + years).slice(2)}` }; }));
}));
// The students of one batch (admission year) with their current semester and division
r.get('/batches/students', staff, validate({ query: z.object({ deptId: dept, batchYear: z.coerce.number().int().min(1990).max(2100), programId: z.coerce.number().int().positive().optional() }) }), manage(deptFromQueryOrBody), asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.full_name, sp.enrollment_no, sp.semester, dv.name AS division_name, sp.detained
       FROM student_profiles sp JOIN users u ON u.id = sp.user_id AND u.status <> 'suspended' LEFT JOIN divisions dv ON dv.id = sp.division_id
      WHERE sp.dept_id = $1 AND sp.batch_year = $2 AND ($3::int IS NULL OR sp.program_id = $3) ORDER BY sp.semester, dv.name NULLS FIRST, sp.enrollment_no`, [req.query.deptId, req.query.batchYear, req.query.programId ?? null]);
  res.json(rows);
}));
r.get('/subjects', staff, validate({ query: z.object({ deptId: dept, semester: sem }) }), manage(deptFromQueryOrBody), asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT s.id, s.code, s.name, s.credits, s.weekly_periods AS weekly, s.lecture_hours AS "lectureHours", s.lab_hours AS "labHours", s.lab_type AS "labType", s.kind, s.group_id AS "groupId", eg.pick_count AS "pickCount", eg.name AS "groupName", s.practical_batch_count, s.timetable_exempt, s.professor_id, u.full_name AS professor_name,
            COALESCE((SELECT json_agg(json_build_object('divisionId', t.division_id, 'professorId', t.professor_id, 'professorName', tu.full_name) ORDER BY t.division_id)
                        FROM subject_teachers t JOIN users tu ON tu.id=t.professor_id WHERE t.subject_id=s.id), '[]') AS teachers
       FROM subjects s LEFT JOIN users u ON u.id=s.professor_id LEFT JOIN elective_groups eg ON eg.id=s.group_id
      WHERE s.archived_at IS NULL AND s.dept_id=$1 AND s.semester=$2 ORDER BY s.code`, [req.query.deptId, req.query.semester]);
  res.json(rows);
}));
r.get('/rooms', staff, asyncHandler(async (_req, res) => res.json((await query(
  `SELECT r.*, ARRAY(SELECT subject_id FROM lab_subjects WHERE room_id=r.id) AS "subjectIds",
    COALESCE((SELECT json_agg(json_build_object('divisionId',d.id,'label',dp.code || ' S' || d.semester || '-' || d.name) ORDER BY dp.code,d.semester,d.name)
      FROM divisions d JOIN departments dp ON dp.id=d.dept_id WHERE d.fixed_classroom_id=r.id),'[]'::json) AS "fixedDivisions"
    FROM rooms r ORDER BY r.name`)).rows)));
const roomBody = strictObj({ name: z.string().trim().min(1).max(40), code: z.string().trim().min(1).max(40).optional(),
  capacity: z.number().int().min(1).max(2000).default(35),
  roomType: z.enum(['CLASSROOM','COMPUTER_LAB','PRACTICAL_LAB','OTHER_LAB']).default('CLASSROOM'),
  available: z.boolean().default(true), subjectIds: z.array(z.number().int().positive()).max(200).default([]) });
async function saveRoom(c, b, id = null) {
  if (b.roomType === 'CLASSROOM' && b.subjectIds.length) throw badRequest('Only labs can have subject mappings');
  const row = id
    ? (await c.query('UPDATE rooms SET name=$2,room_code=$3,capacity=$4,room_type=$5,is_available=$6 WHERE id=$1 RETURNING *',
      [id,b.name,b.code || b.name,b.capacity,b.roomType,b.available])).rows[0]
    : (await c.query('INSERT INTO rooms(name,room_code,capacity,room_type,is_available) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [b.name,b.code || b.name,b.capacity,b.roomType,b.available])).rows[0];
  if (!row) throw notFound('Room not found');
  await c.query('DELETE FROM lab_subjects WHERE room_id=$1', [row.id]);
  if (b.subjectIds.length) await c.query('INSERT INTO lab_subjects(room_id,subject_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [row.id,b.subjectIds]);
  return row;
}
r.post('/rooms', adminOnly, validate({ body: roomBody }), asyncHandler(async (req,res) =>
  res.status(201).json(await withTransaction(c=>saveRoom(c,req.body)))));
r.put('/rooms/:id', adminOnly, validate({ params: idParam, body: roomBody }), asyncHandler(async (req,res) =>
  res.json(await withTransaction(c=>saveRoom(c,req.body,req.params.id)))));
r.delete('/rooms/:id', adminOnly, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const { rowCount } = await query('DELETE FROM rooms WHERE id=$1', [req.params.id]);
  if (!rowCount) throw notFound();
  res.json({ ok: true });
}));

/* ---------------------------------- divisions ---------------------------------- */
async function checkFixedClassrooms(c, divisionIds, roomIds) {
  const selected=roomIds.filter(id=>id!=null);
  if(new Set(selected).size!==selected.length) throw conflict('Choose a different classroom for each division.', 'ROOM_BUSY');
  if(!selected.length) return;
  const occupied=await c.query(`SELECT r.name,dp.code,d.semester,d.name AS division FROM divisions d
    JOIN rooms r ON r.id=d.fixed_classroom_id JOIN departments dp ON dp.id=d.dept_id
    WHERE d.fixed_classroom_id=ANY($1::int[]) AND d.id<>ALL($2::int[]) LIMIT 1`,[selected,divisionIds]);
  if(occupied.rowCount) {
    const x=occupied.rows[0];
    throw conflict(`${x.name} is assigned to ${x.code} S${x.semester}-${x.division}. Choose another classroom.`, 'ROOM_BUSY');
  }
}
r.put('/division-classrooms', staff, validate({ body: strictObj({
  deptId:z.number().int().positive(), semester:z.number().int().min(1).max(12),
  assignments:z.array(z.object({divisionId:z.number().int().positive(),roomId:z.number().int().positive().nullable()}).strict()).min(1).max(100)
}) }), manage(deptFromQueryOrBody), asyncHandler(async(req,res)=>{
  const {deptId,semester,assignments}=req.body;
  if(new Set(assignments.map(a=>a.divisionId)).size!==assignments.length) throw badRequest('Duplicate division');
  await withTransaction(async c=>{
    await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
    const ids=assignments.map(a=>a.divisionId), rooms=assignments.map(a=>a.roomId);
    const valid=await c.query('SELECT id FROM divisions WHERE id=ANY($1::int[]) AND dept_id=$2 AND semester=$3',[ids,deptId,semester]);
    if(valid.rowCount!==ids.length) throw badRequest('Every division must belong to this class');
    const roomIds=[...new Set(rooms.filter(x=>x!=null))];
    const available=await c.query("SELECT id FROM rooms WHERE id=ANY($1::int[]) AND room_type='CLASSROOM' AND is_available",[roomIds]);
    if(available.rowCount!==roomIds.length) throw badRequest('Choose available classrooms');
    await checkFixedClassrooms(c,ids,rooms);
    const clashes=await c.query(`WITH choices AS (SELECT * FROM unnest($1::int[],$2::int[]) AS x(division_id,room_id)),
      planned AS (SELECT t.id,t.weekday,t.period,c.room_id FROM timetable_slots t JOIN choices c ON c.division_id=t.division_id
        WHERE t.session_type='theory' AND NOT EXISTS (SELECT 1 FROM subjects s JOIN elective_groups g ON g.id=s.group_id
          WHERE s.id=t.subject_id AND s.kind='elective' AND g.pick_count=1)),
      bookings AS (SELECT id,weekday,period,room_id FROM planned UNION ALL
        SELECT t.id,t.weekday,t.period,t.room_id FROM timetable_slots t WHERE NOT EXISTS (SELECT 1 FROM planned p WHERE p.id=t.id))
      SELECT 1 FROM planned p JOIN bookings b ON p.id<>b.id AND p.room_id=b.room_id AND p.weekday=b.weekday AND p.period=b.period
      WHERE p.room_id IS NOT NULL LIMIT 1`,[ids,rooms]);
    if(clashes.rowCount) throw conflict('A classroom is already booked during a regular lecture. Choose another room.','ROOM_BUSY');
    await c.query('UPDATE divisions d SET fixed_classroom_id=x.room_id FROM unnest($1::int[],$2::int[]) AS x(id,room_id) WHERE d.id=x.id',[ids,rooms]);
    await c.query(`UPDATE timetable_slots t SET room_id=x.room_id,updated_at=now() FROM unnest($1::int[],$2::int[]) AS x(id,room_id)
      WHERE t.division_id=x.id AND t.session_type='theory' AND NOT EXISTS (SELECT 1 FROM subjects s JOIN elective_groups g ON g.id=s.group_id
        WHERE s.id=t.subject_id AND s.kind='elective' AND g.pick_count=1)`,[ids,rooms]);
  });
  await audit(req.user.id,'division.classrooms','class',deptId+'/'+semester,{divisions:assignments.length});
  res.json({ok:true});
}));
r.put('/divisions/:id/classroom', staff, validate({ params: idParam, body: strictObj({ roomId: z.number().int().positive().nullable() }) }),
  manage(req => deptFromDivision(req.params.id)), asyncHandler(async (req,res) => {
    const { roomId } = req.body;
    if (roomId && !(await query("SELECT 1 FROM rooms WHERE id=$1 AND room_type='CLASSROOM' AND is_available", [roomId])).rowCount)
      throw badRequest('Choose a classroom');
    await withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
      await checkFixedClassrooms(c,[req.params.id],[roomId]);
      if (roomId) {
        const clash = await c.query(`SELECT 1 FROM timetable_slots current
          JOIN timetable_slots other ON other.room_id=$2 AND other.weekday=current.weekday AND other.period=current.period AND other.id<>current.id
          WHERE current.division_id=$1 AND current.session_type='theory' AND NOT EXISTS (SELECT 1 FROM subjects s JOIN elective_groups g ON g.id=s.group_id WHERE s.id=current.subject_id AND s.kind='elective' AND g.pick_count=1) LIMIT 1`, [req.params.id, roomId]);
        if (clash.rowCount) throw conflict('That classroom is already used by another division at one of this division’s timetable periods', 'ROOM_BUSY');
      }
      await c.query('UPDATE divisions SET fixed_classroom_id=$2 WHERE id=$1', [req.params.id, roomId]);
      await c.query(`UPDATE timetable_slots t SET room_id=$2, updated_at=now() WHERE t.division_id=$1 AND t.session_type='theory'
        AND NOT EXISTS (SELECT 1 FROM subjects s JOIN elective_groups g ON g.id=s.group_id WHERE s.id=t.subject_id AND s.kind='elective' AND g.pick_count=1)`, [req.params.id, roomId]);
    });
    res.json({ ok: true });
  }));
r.post('/divisions/auto-split', adminOnly, validate({ body: strictObj({ deptId: z.number().int().positive(), semester: z.number().int().min(1).max(12), count: z.number().int().min(1).max(8), sortBy: z.enum(['name', 'surname', 'enrollment']).default('name') }) }), asyncHandler(async (req, res) => {
  const out = await withTransaction((c) => tt.autoSplitDivisions(c, req.body));
  await audit(req.user.id, 'timetable.divisions', 'class', `${req.body.deptId}/${req.body.semester}`, out);
  res.json(out);
}));
const nameList = z.array(z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, '1-6 letters or digits').transform((v) => v.toUpperCase())).min(1).max(12).refine((a) => new Set(a).size === a.length, 'Duplicate division name');
// Create several divisions (A, B, C …) for a department — for the listed semesters, or every semester it has
r.post('/divisions/bulk', adminOnly, validate({ body: strictObj({ deptId: z.number().int().positive(), semesters: z.array(z.number().int().min(1).max(12)).max(12).optional(), names: nameList, distribute: z.enum(['none', 'unassigned']).default('none'), sortBy: z.enum(['name', 'surname', 'enrollment']).default('name') }) }), asyncHandler(async (req, res) => {
  const out = await withTransaction((c) => tt.bulkDivisions(c, req.body));
  await audit(req.user.id, 'division.bulk', 'department', req.body.deptId, { names: req.body.names, ...out });
  res.status(201).json(out);
}));
const divName = z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, '1-6 letters or digits').transform((v) => v.toUpperCase());
// Add one division by hand (auto-split is for creating several at once)
r.post('/divisions', adminOnly, validate({ body: strictObj({ deptId: z.number().int().positive(), semester: z.number().int().min(1).max(12), name: divName }) }), asyncHandler(async (req, res) => {
  const { deptId, semester, name } = req.body;
  if (!(await query('SELECT 1 FROM departments WHERE id=$1', [deptId])).rowCount) throw badRequest('Unknown department');
  const { rows } = await query('INSERT INTO divisions (dept_id, semester, name) VALUES ($1,$2,$3) RETURNING id, name', [deptId, semester, name]).catch((e) => { throw e.code === '23505' ? conflict(`Division ${name} already exists in this class`, 'DUPLICATE') : e; });
  await audit(req.user.id, 'division.create', 'division', rows[0].id, { deptId, semester, name });
  res.status(201).json(rows[0]);
}));
// Rename — students, timetable and teacher assignments keep pointing at the same division
r.patch('/divisions/:id', adminOnly, validate({ params: idParam, body: strictObj({ name: divName }) }), asyncHandler(async (req, res) => {
  const { rows } = await query('UPDATE divisions SET name=$2 WHERE id=$1 RETURNING id, name', [req.params.id, req.body.name]).catch((e) => { throw e.code === '23505' ? conflict(`Division ${req.body.name} already exists in this class`, 'DUPLICATE') : e; });
  if (!rows[0]) throw notFound('Division not found');
  await audit(req.user.id, 'division.rename', 'division', req.params.id, { name: req.body.name });
  res.json(rows[0]);
}));
// Every student of the division's class with the division they are in now (for the "move students" screen)
r.get('/divisions/:id/students', adminOnly, validate({ params: idParam, query: z.object({ sort: z.enum(['name', 'surname', 'enrollment']).default('name') }) }), asyncHandler(async (req, res) => {
  const dv = (await query('SELECT id, dept_id, semester, name FROM divisions WHERE id=$1', [req.params.id])).rows[0];
  if (!dv) throw notFound('Division not found');
  const { rows } = await query(
    `SELECT u.id, u.full_name, sp.enrollment_no, sp.division_id AS "divisionId", d.name AS "divisionName", sp.detained, sp.detained_note AS "detainedNote"
       FROM student_profiles sp JOIN users u ON u.id=sp.user_id AND u.status <> 'suspended' LEFT JOIN divisions d ON d.id=sp.division_id
      WHERE sp.dept_id=$1 AND sp.semester=$2 ORDER BY ${tt.studentOrder(req.query.sort)}`, [dv.dept_id, dv.semester]);
  res.json({ division: dv, students: rows });
}));
// Put students into a division (divisionId). A division is permanent: only students who have none yet (new admissions) or who are
// marked detained may be placed; placing a detained student ends their detention. divisionId null = take a detained student out (to choose later).
// Correcting a mistake: send a `reason` (and a divisionId) and a student who already has a division may be moved to another division of the same class; the old and new division are audited.
r.put('/students/division', adminOnly, validate({ body: strictObj({ studentIds: z.array(z.string().uuid()).min(1).max(500), divisionId: z.number().int().positive().nullable(), deptId: z.number().int().positive().optional(), semester: z.number().int().min(1).max(12).optional(), reason: z.string().trim().min(3).max(200).optional() }) }), asyncHandler(async (req, res) => {
  const { divisionId, reason } = req.body; const ids = [...new Set(req.body.studentIds)];
  const out = await withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
    let cls = null;
    if (divisionId) {
      cls = (await c.query('SELECT dept_id, semester FROM divisions WHERE id=$1', [divisionId])).rows[0];
      if (!cls) throw notFound('Division not found');
    } else if (req.body.deptId && req.body.semester) cls = { dept_id: req.body.deptId, semester: req.body.semester };
    else throw badRequest('deptId and semester are required when removing students from their division');
    const cur = (await c.query('SELECT user_id, dept_id, semester, division_id, detained FROM student_profiles WHERE user_id = ANY($1::uuid[]) FOR UPDATE', [ids])).rows;
    if (cur.length !== ids.length || cur.some((x) => x.dept_id !== cls.dept_id || x.semester !== cls.semester)) throw badRequest('Every student must belong to this division’s class');
    if (reason && !divisionId) throw badRequest('Choose the division to move the students to');
    const locked = reason ? [] : cur.filter((x) => x.division_id && !x.detained);
    if (locked.length) throw conflict(`${locked.length} of these students already have a permanent division. A division changes only if the student is marked detained first.`, 'DIVISION_LOCKED');
    await c.query('UPDATE student_profiles SET division_id=$2, detained = CASE WHEN $2::int IS NULL THEN detained ELSE false END WHERE user_id = ANY($1::uuid[])', [ids, divisionId]);
    return { moved: ids.length, from: [...new Set(cur.map((x) => x.division_id).filter((d) => d && d !== divisionId))] };
  });
  await audit(req.user.id, reason ? 'division.correct' : 'division.assign', 'division', divisionId, { students: out.moved, ...(reason && { reason, from: out.from, studentIds: ids }) });
  res.json({ moved: out.moved });
}));
// Hold a student back (detained): they are skipped by promotion and their division can be changed once, by the admin.
r.post('/students/:id/detain', adminOnly, validate({ params: uuidParam, body: strictObj({ note: z.string().trim().max(200).optional() }) }), asyncHandler(async (req, res) => {
  const { rows } = await query("UPDATE student_profiles sp SET detained=true, detained_at=now(), detained_note=$2 FROM users u WHERE u.id=sp.user_id AND sp.user_id=$1 AND u.status <> 'suspended' RETURNING sp.user_id", [req.params.id, req.body.note ?? null]);
  if (!rows[0]) throw notFound('Student not found, or admission cancelled');
  await audit(req.user.id, 'student.detain', 'student', req.params.id, { note: req.body.note });
  res.json({ ok: true });
}));
// Undo a detention that was marked by mistake (the division stays as it was).
r.post('/students/:id/undetain', adminOnly, validate({ params: uuidParam }), asyncHandler(async (req, res) => {
  const { rows } = await query('UPDATE student_profiles SET detained=false, detained_at=NULL, detained_note=NULL WHERE user_id=$1 AND detained RETURNING user_id', [req.params.id]);
  if (!rows[0]) throw notFound('This student is not marked detained');
  await audit(req.user.id, 'student.undetain', 'student', req.params.id);
  res.json({ ok: true });
}));
r.delete('/divisions/:id', adminOnly, validate({ params: idParam }), asyncHandler(async (req, res) => {
  const { rowCount } = await query('DELETE FROM divisions WHERE id=$1', [req.params.id]);
  if (!rowCount) throw notFound();
  res.json({ ok: true });
}));

/* ----------------------------------- slots ------------------------------------ */
r.get('/slots', staff, validate({ query: z.object({ divisionId: z.coerce.number().int().positive() }) }),
  manage((req) => deptFromDivision(req.query.divisionId)),
  asyncHandler(async (req, res) => {
    const cfg = await tt.getConfig(pool);
    const { buildPeriods } = await import('../lib/timetable.js');
    res.json({ config: cfg, periods: buildPeriods(cfg), slots: await tt.listSlots(pool, 't.division_id=$1', [req.query.divisionId]) });
  }));

r.get('/draft', staff, validate({ query: z.object({ deptId: dept, semester: sem }) }), manage(deptFromQueryOrBody),
  asyncHandler(async (req,res) => {
    const { rows } = await query(`SELECT payload, revision, updated_at AS "updatedAt" FROM timetable_drafts
      WHERE dept_id=$1 AND semester=$2`, [req.query.deptId,req.query.semester]);
    res.json(rows[0] || null);
  }));

const draftSlot = z.object({ divisionId:z.number().int().positive(), subjectId:z.number().int().positive(),
  professorId:z.string().uuid().nullable().optional(), roomId:z.number().int().positive().nullable().optional(),
  weekday:z.number().int().min(0).max(6), period:z.number().int().min(1).max(20),
  sessionType:z.enum(['theory','lab']), draftIndex:z.number().int().min(0).nullable().optional(),
}).passthrough();
const draftEntry = strictObj({ semester:z.number().int().min(1).max(12),
  revision:z.number().int().positive().nullable(), payload:z.object({ seed:z.number().int().min(1).max(1000000),
    slots:z.array(draftSlot).max(5000), unplaced:z.array(z.unknown()).max(5000),
    autoAssignments:z.array(z.unknown()).max(5000), placed:z.number().int().min(0), kept:z.number().int().min(0),
    report:z.unknown().nullable().optional(), workloadWarnings:z.array(z.unknown()).optional(),
  }).strict() });
async function saveSemesterDraft(c, deptId, {semester,revision,payload}, userId) {
    const valid = await c.query('SELECT 1 FROM divisions WHERE dept_id=$1 AND semester=$2 LIMIT 1',[deptId,semester]);
    if (!valid.rowCount) throw badRequest('No divisions exist for this semester.');
    const invalid = await c.query(`SELECT 1 FROM unnest($3::int[], $4::int[]) x(division_id,subject_id)
      LEFT JOIN divisions d ON d.id=x.division_id AND d.dept_id=$1 AND d.semester=$2
      LEFT JOIN subjects s ON s.id=x.subject_id AND s.dept_id=$1 AND s.semester=$2
      WHERE d.id IS NULL OR s.id IS NULL LIMIT 1`,[deptId,semester,payload.slots.map(s=>s.divisionId),payload.slots.map(s=>s.subjectId)]);
    if (invalid.rowCount) throw badRequest('Draft contains a subject or division outside this semester.');
    const result = revision == null
      ? await c.query(`INSERT INTO timetable_drafts(dept_id,semester,payload,updated_by) VALUES($1,$2,$3,$4)
          ON CONFLICT DO NOTHING RETURNING revision, updated_at AS "updatedAt"`,[deptId,semester,payload,userId])
      : await c.query(`UPDATE timetable_drafts SET payload=$3, updated_by=$4, revision=revision+1, updated_at=now()
          WHERE dept_id=$1 AND semester=$2 AND revision=$5 RETURNING revision, updated_at AS "updatedAt"`,[deptId,semester,payload,userId,revision]);
    if (!result.rowCount) throw conflict('This draft changed. Reload it before saving.');
    return result.rows[0];
}
r.post('/draft', staff, validate({ body: draftEntry.extend({deptId:z.number().int().positive()}) }),
  manage(deptFromQueryOrBody), asyncHandler(async (req,res) => {
    res.json(await saveSemesterDraft(pool, req.body.deptId, req.body, req.user.id));
  }));
r.post('/draft/batch', staff, validate({body:strictObj({
  deptId:z.number().int().positive(), drafts:z.array(draftEntry).min(1).max(8),
})}), manage(deptFromQueryOrBody), asyncHandler(async (req,res) => {
    const {deptId,drafts}=req.body;
    if (new Set(drafts.map(d=>d.semester)).size!==drafts.length) throw badRequest('Duplicate semester in draft batch.');
    res.json(await withTransaction(async c=>{
      const saved=[];
      for (const draft of [...drafts].sort((a,b)=>a.semester-b.semester)) {
        saved.push({semester:draft.semester,...await saveSemesterDraft(c,deptId,draft,req.user.id)});
      }
      return {saved};
    }));
  }));

r.post('/draft/validate', staff, validate({ body:strictObj({deptId:z.number().int().positive(), semester:z.number().int().min(1).max(12),
  divisionIds:z.array(z.number().int().positive()).min(1).optional(),revision:z.number().int().positive()}) }), manage(deptFromQueryOrBody),
  asyncHandler(async (req,res) => {
    res.json(await withTransaction(c=>tt.publishDraft(c,{...req.body,validateOnly:true})));
  }));

r.post('/draft/publish', staff, validate({ body:strictObj({deptId:z.number().int().positive(), semester:z.number().int().min(1).max(12),
  divisionIds:z.array(z.number().int().positive()).min(1).optional(),revision:z.number().int().positive(), acknowledge:z.boolean().default(false)}) }), manage(deptFromQueryOrBody),
  asyncHandler(async (req,res) => {
    const out=await withTransaction(c=>tt.publishDraft(c,{...req.body,userId:req.user.id}));
    await audit(req.user.id,'timetable.draft.publish','class',`${req.body.deptId}/${req.body.semester}`,out);
    res.json(out);
  }));

r.delete('/draft', staff, validate({ query:z.object({deptId:dept, semester:sem, revision:z.coerce.number().int().positive()}) }),
  manage(deptFromQueryOrBody), asyncHandler(async (req,res) => {
    const result=await query('DELETE FROM timetable_drafts WHERE dept_id=$1 AND semester=$2 AND revision=$3',
      [req.query.deptId,req.query.semester,req.query.revision]);
    if (!result.rowCount) throw conflict('This draft changed. Reload it before discarding.');
    res.json({ok:true});
  }));

r.post('/generate-semester-set', adminOnly, validate({ body: strictObj({
  policies:tt.policySchema.optional(), mode: z.enum(['odd', 'even']), deptId:z.number().int().positive(), seed: z.number().int().min(1).max(1000000).optional(),
}) }), asyncHandler(async (req, res) => {
  const seed = req.body.seed ?? 1;
    res.status(202).json(await startPreviewJob(req.user.id,{...req.body,seed}));
}));

r.get('/generate-semester-set/jobs/:id',adminOnly,validate({params:z.object({id:z.string().uuid()})}),
  asyncHandler(async (req,res)=>{
    const job=await getPreviewJob(req.params.id,req.user.id);
    res.set('Cache-Control','no-store').json(job);
  }));

r.post('/generate', staff,
  validate({ body: strictObj({ deptId: z.number().int().positive(), semester: z.number().int().min(1).max(12), policies:tt.policySchema.optional(), divisionIds: z.array(z.number().int().positive()).min(1).max(12).optional(), commit: z.boolean().default(false), seed: z.number().int().min(1).max(1_000_000).optional(), keepLocked: z.boolean().default(true), acknowledge: z.boolean().optional(), expectedAutoAssignments:z.array(z.object({subjectId:z.number().int().positive(),divisionId:z.number().int().positive(),professorId:z.string().uuid()}).strict()).max(5000).optional(), draftPositions: z.array(z.object({
    divisionId:z.number().int().positive(),subjectId:z.number().int().positive(),sessionType:z.enum(['theory','lab']),
    batchKey:z.string().nullable().optional(),weekday:z.number().int().min(0).max(6),period:z.number().int().min(1).max(20),
    roomId:z.number().int().positive().nullable().optional()
  }).strict()).max(5000).optional(), draftRooms: z.array(z.object({ index:z.number().int().min(0), roomId:z.number().int().positive().nullable() }).strict()).max(500).optional(), draftMoves: z.array(z.object({ index: z.number().int().min(0), weekday: z.number().int().min(0).max(6), period: z.number().int().min(1).max(20) }).strict()).max(500).optional() }) }),
  manage(deptFromQueryOrBody),
  asyncHandler(async (req, res) => {
    const b = { ...req.body, seed: req.body.seed ?? 1, userId: req.user.id };
    const out = b.commit ? await withTransaction((c) => tt.generateForClass(c, b)) : await tt.generateForClass(pool, b);
    if (b.commit) await audit(req.user.id, 'timetable.generate', 'class', `${b.deptId}/${b.semester}`, { placed: out.placed, unplaced: out.unplaced.length });
    res.json(out);
  }));

const blockBody = strictObj({
  weekday: z.number().int().min(0).max(6), period: z.number().int().min(1).max(20),
  subjectId: z.number().int().positive(), professorId: z.string().uuid(), roomId: z.number().int().positive(),
  sessionType: z.enum(['theory','lab']), batchKey: z.string().trim().min(1).max(40).nullable().optional(),
  acknowledge: z.boolean().optional()
});
r.get('/blocks/:id/options', staff, validate({ params: idParam, query: z.object({
  weekday: z.coerce.number().int().min(0).max(6), period: z.coerce.number().int().min(1).max(20),
  sessionType: z.enum(['theory','lab']), subjectId: z.coerce.number().int().positive()
}) }), manage(req => deptFromSlot(req.params.id)), asyncHandler(async (req,res) => {
  res.json(await blocks.blockOptions(pool, req.params.id, req.query));
}));
r.put('/blocks/:id', staff, validate({ params: idParam, body: blockBody }),
  manage(req => deptFromSlot(req.params.id)), asyncHandler(async (req,res) => {
    res.json(await withTransaction(c => blocks.editBlock(c, req.params.id, req.body, req.user.id)));
  }));
r.post('/blocks/:id/swap', staff, validate({ params: idParam, body: strictObj({ otherId: z.number().int().positive(), acknowledge: z.boolean().optional() }) }),
  manage(req => deptFromSlot(req.params.id)), asyncHandler(async (req,res) => {
    res.json(await withTransaction(c => blocks.swapBlocks(c, req.params.id, req.body.otherId, req.user.id, req.body.acknowledge)));
  }));

const slotBody = strictObj({ divisionId: z.number().int().positive(), weekday: z.number().int().min(0).max(6), period: z.number().int().min(1).max(20), subjectId: z.number().int().positive(), roomId: z.number().int().positive().nullable().optional(), locked: z.boolean().optional(), force: z.boolean().optional() });
r.put('/slots', staff, validate({ body: slotBody }), manage((req) => deptFromDivision(req.body.divisionId)), asyncHandler(async (req, res) => {
  const b = req.body;
  const out = await withTransaction((c) => tt.placeSlot(c, { ...b, roomId: b.roomId ?? null, userId: req.user.id }));
  res.status(201).json(out);
}));
r.post('/slots/:id/move', staff, validate({ params: idParam, body: strictObj({ weekday: z.number().int().min(0).max(6), period: z.number().int().min(1).max(20), roomId: z.number().int().positive().nullable().optional(), force: z.boolean().optional() }) }),
  manage((req) => deptFromSlot(req.params.id)), asyncHandler(async (req, res) => {
    const out = await withTransaction(async c =>
      await blocks.movePractical(c, req.params.id, req.body, req.user.id)
      ?? await tt.moveSlot(c, { slotId: req.params.id, ...req.body, userId: req.user.id }));
    res.json(out);
  }));
r.put('/slots/:id/lab-room', staff, validate({ params: idParam, body: strictObj({roomId:z.number().int().positive().nullable()}) }),
  manage((req)=>deptFromSlot(req.params.id)), asyncHandler(async(req,res)=>{
    res.json(await withTransaction(c=>blocks.setLabRoom(c,req.params.id,req.body.roomId,req.user.id)));
  }));
r.post('/slots/:id/lock', staff, validate({ params: idParam, body: strictObj({ locked: z.boolean() }) }), manage((req) => deptFromSlot(req.params.id)), asyncHandler(async (req, res) => {
  await withTransaction(c => blocks.updateBlockState(c, req.params.id, req.body.locked));
  res.json({ ok: true });
}));
r.delete('/slots/:id', staff, validate({ params: idParam }), manage((req) => deptFromSlot(req.params.id)), asyncHandler(async (req, res) => {
  await withTransaction(c => blocks.updateBlockState(c, req.params.id, null));
  res.json({ ok: true });
}));
r.get('/slots/:id/alternatives', staff, validate({ params: idParam }), manage((req) => deptFromSlot(req.params.id)), asyncHandler(async (req, res) => res.json(await tt.alternativesFor(pool, req.params.id))));

// Class teacher (mentor) of a division — set in timetable management, like the subject teachers
r.put('/divisions/:id/mentor', staff, validate({ params: idParam, body: strictObj({ professorId: z.string().uuid().nullable() }) }),
  manage((req) => deptFromDivision(req.params.id)),
  asyncHandler(async (req, res) => {
    if (req.body.professorId && !(await query("SELECT 1 FROM users WHERE id=$1 AND role='professor' AND status='active'", [req.body.professorId])).rowCount) throw badRequest('The class teacher must be an active professor');
    await query('UPDATE divisions SET mentor_id=$2 WHERE id=$1', [req.params.id, req.body.professorId]);
    await audit(req.user.id, 'division.mentor', 'division', req.params.id, { professorId: req.body.professorId });
    res.json({ ok: true });
  }));

/* ------------------- teaching assignments (subject × division → professor) -------------------
 * This is the ONE place where subjects are tied to professors: subjects and teachers are separate lists. */
r.get('/assignments', staff, validate({ query: z.object({ deptId: dept, semester: sem }) }), manage(deptFromQueryOrBody), asyncHandler(async (req, res) => {
  res.json({ ...(await tt.getAssignments(pool, req.query.deptId, req.query.semester)), professors: await tt.listProfessors(pool, req.query.deptId) });
}));
r.put('/assignments', staff,
  validate({ body: strictObj({ deptId: z.number().int().positive(), semester: z.number().int().min(1).max(12), assignments: z.array(z.object({ subjectId: z.number().int().positive(), divisionId: z.number().int().positive(), professorId: z.string().uuid().nullable() }).strict()).min(1).max(400) }) }),
  manage(deptFromQueryOrBody),
  asyncHandler(async (req, res) => {
    const out = await withTransaction((c) => tt.saveAssignments(c, { ...req.body, userId: req.user.id }));
    await audit(req.user.id, 'timetable.assignments', 'class', `${req.body.deptId}/${req.body.semester}`, { cells: req.body.assignments.length, ...out });
    res.json(out);
  }));

r.put('/theory-allocations', staff,
  validate({ body: strictObj({ deptId: z.number().int().positive(), semester: z.number().int().min(1).max(12), subjectId: z.number().int().positive(), divisionId: z.number().int().positive(), allocations: z.array(z.object({ professorId: z.string().uuid(), periods: z.number().int().min(1).max(12) }).strict()).max(12) }) }),
  manage(deptFromQueryOrBody), asyncHandler(async (req, res) => {
    await withTransaction(c => tt.saveTheoryAllocations(c, req.body));
    await audit(req.user.id, 'timetable.theory-allocations', 'subject', req.body.subjectId, { divisionId: req.body.divisionId });
    res.json({ ok: true });
  }));

r.put('/professors/:id/workload', staff,
  validate({ params: uuidParam, body: strictObj({ deptId: z.number().int().positive(), hours: z.number().int().min(0).max(168) }) }),
  manage(deptFromQueryOrBody), asyncHandler(async (req,res) => {
    const { rows } = await query(`UPDATE professor_profiles pp SET weekly_workload_hours=$3
      WHERE pp.user_id=$1 AND (
        pp.dept_id=$2 OR EXISTS (
          SELECT 1 FROM subjects s WHERE s.dept_id=$2 AND (
          s.professor_id=$1 OR EXISTS (SELECT 1 FROM subject_division_professors a
            JOIN divisions dv ON dv.id=a.division_id
            WHERE a.subject_id=s.id AND a.professor_id=$1 AND dv.dept_id=$2)
        )
        )
      ) RETURNING pp.weekly_workload_hours AS "weeklyWorkloadHours"`,
      [req.params.id, req.body.deptId, req.body.hours]);
    if (!rows[0]) throw notFound('Professor does not belong to or teach in this department');
    await audit(req.user.id,'timetable.workload','professor',req.params.id,{deptId:req.body.deptId,hours:req.body.hours});
    res.json(rows[0]);
  }));

/* ------------------------------ smart assistant -------------------------------- */
r.get('/suggestions', staff, validate({ query: z.object({ deptId: dept, semester: sem }) }), manage(deptFromQueryOrBody), asyncHandler(async (req, res) => {
  res.json({ engine: 'rule-based', suggestions: await tt.analyzeClass(pool, req.query) });
}));
r.get('/suggestions/me', requireRole('professor'), asyncHandler(async (req, res) => {
  res.json({ engine: 'rule-based', ...(await tt.analyzeProfessor(pool, req.user.id)) });
}));

/* ---------------------- professor availability (own window) ------------------------ */
r.get('/availability/me', requireRole('professor'), asyncHandler(async (req, res) => {
  const windows = await tt.getAvailabilityRows(pool, req.user.id);
  res.json({ restricted: windows.length > 0, windows });
}));
r.post('/availability/preview', requireRole('professor'), validate({ body: tt.windowsSchema }), asyncHandler(async (req, res) => {
  res.json({ conflicts: await tt.previewAvailability(pool, req.user.id, req.body.windows) });
}));
r.put('/availability/me', requireRole('professor'), validate({ body: tt.windowsSchema }), asyncHandler(async (req, res) => {
  await withTransaction((c) => tt.saveAvailability(c, req.user.id, req.body.windows));
  await audit(req.user.id, 'timetable.availability', 'user', req.user.id, { days: req.body.windows.length });
  // existing lectures outside the new window are flagged for the timetable manager; nothing is moved silently
  res.json({ ok: true, conflicts: await tt.previewAvailability(pool, req.user.id, req.body.windows) });
}));
r.get('/availability/:id', staff, validate({ params: uuidParam }), asyncHandler(async (req, res) => {
  if (req.user.role === 'professor' && req.params.id !== req.user.id) {
    const d = await tt.managedDepts(pool, req.user);
    if (d !== 'all' && !d.length) throw forbidden('Not allowed', 'TIMETABLE_FORBIDDEN');
  }
  res.json({ windows: await tt.getAvailabilityRows(pool, req.params.id) });
}));

export default r;
