import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction, audit } from '../db.js';
import { asyncHandler, badRequest, notFound, today } from '../utils.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole, assertSubjectAccess, assertExamAccess, requireDivision, classRoster } from '../middleware/rbac.js';
import { userLimiter } from '../middleware/limits.js';
import { idempotent } from '../middleware/idempotency.js';
import { validate, idParam, strictObj, dateStr, timeStr } from '../middleware/validate.js';
import { requireModule } from '../services/themeService.js';

const r = Router();
r.use(authenticate(), requireRole('professor', 'admin'), userLimiter);

const ymd = (d) => new Date(d).toISOString().slice(0, 10);

async function practicalBatch(c, subjectId, divisionId, batchId) {
  const batch = (await c.query(`SELECT b.id,b.batch_number AS number,
      CASE WHEN s.kind='elective' THEN 'E'||s.id||'-'||b.batch_number ELSE s.semester::text||dv.name||b.batch_number END AS "batchKey"
    FROM practical_batches b JOIN subjects s ON s.id=$1 LEFT JOIN divisions dv ON dv.id=$3
    WHERE b.id=$2 AND ((b.subject_id IS NULL AND b.division_id=$3 AND s.kind='core')
      OR (b.subject_id=s.id AND b.division_id IS NULL AND s.kind='elective'))`, [subjectId,batchId,divisionId])).rows[0];
  if (!batch) throw notFound('Practical batch not found');
  return batch;
}
async function practicalRoster(c, batchId) {
  return (await c.query(`SELECT u.id,u.full_name,sp.enrollment_no,sp.division_id,dv.name AS division_name
    FROM practical_batch_students m JOIN student_profiles sp ON sp.user_id=m.student_id
    JOIN users u ON u.id=sp.user_id LEFT JOIN divisions dv ON dv.id=sp.division_id
    WHERE m.batch_id=$1 AND u.status='active' ORDER BY sp.enrollment_no`, [batchId])).rows;
}

r.get('/subjects/:id/batches', validate({ params:idParam, query:z.object({divisionId:z.coerce.number().int().positive().optional()}) }), asyncHandler(async (req,res) => {
  const subject = await assertSubjectAccess(req.user,req.params.id,req.query.divisionId);
  const divisionId = requireDivision(subject);
  const { rows } = await query(`SELECT b.id,b.batch_number AS "number",dv.name AS division,
      CASE WHEN s.kind='elective' THEN 'E'||s.id||'-'||b.batch_number ELSE s.semester::text||dv.name||b.batch_number END AS "batchKey",
      count(m.student_id)::int AS students
    FROM practical_batches b LEFT JOIN divisions dv ON dv.id=b.division_id
    LEFT JOIN practical_batch_students m ON m.batch_id=b.id JOIN subjects s ON s.id=$1
    WHERE s.lab_hours>0 AND ((s.kind='core' AND b.subject_id IS NULL AND b.division_id=$2)
      OR (s.kind='elective' AND b.subject_id=s.id AND b.division_id IS NULL))
    GROUP BY b.id,dv.name ORDER BY b.batch_number`, [req.params.id,divisionId]);
  res.json(rows);
}));

/** One entry per (subject, division) the professor teaches — divisionId is null for subjects whose class has no divisions yet. */
r.get('/subjects', asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT s.id, s.code, s.name, s.semester, s.credits, d.code AS dept_code, t.division_id AS "divisionId", dv.name AS "divisionName",
            (SELECT count(*) FROM student_profiles sp JOIN users u ON u.id=sp.user_id WHERE sp.division_id=t.division_id AND u.status='active')::int AS students
       FROM subject_teachers t JOIN subjects s ON s.id=t.subject_id JOIN departments d ON d.id=s.dept_id JOIN divisions dv ON dv.id=t.division_id
      WHERE t.professor_id=$1
     UNION ALL
     SELECT s.id, s.code, s.name, s.semester, s.credits, d.code, NULL, NULL,
            (SELECT count(*) FROM student_profiles sp JOIN users u ON u.id=sp.user_id WHERE sp.dept_id=s.dept_id AND sp.semester=s.semester AND u.status='active')::int
       FROM subjects s JOIN departments d ON d.id=s.dept_id
      WHERE s.professor_id=$1 AND NOT EXISTS (SELECT 1 FROM divisions dv WHERE dv.dept_id=s.dept_id AND dv.semester=s.semester)
      ORDER BY 4, 2, 7`, [req.user.id]);
  res.json(rows);
}));

r.get('/subjects/:id/students', validate({ params: idParam, query: z.object({ divisionId: z.coerce.number().int().positive().optional(), batchId:z.coerce.number().int().positive().optional() }) }), asyncHandler(async (req, res) => {
  const subject = await assertSubjectAccess(req.user, req.params.id, req.query.divisionId);
  if (req.query.batchId) {
    const batch = await practicalBatch({query},req.params.id,requireDivision(subject),req.query.batchId);
    return res.json(await practicalRoster({query},batch.id));
  }
  res.json(await classRoster({ query }, subject));
}));

/* ----------------------------- Attendance -------------------------------- */
r.get(
  '/subjects/:id/attendance',
  requireModule('professor', 'attendance'),
  validate({ params: idParam, query: z.object({ date: dateStr, slot: z.coerce.number().int().min(1).max(12).default(1), divisionId: z.coerce.number().int().positive().optional(), batchId:z.coerce.number().int().positive().optional() }) }),
  asyncHandler(async (req, res) => {
    const subject = await assertSubjectAccess(req.user, req.params.id, req.query.divisionId);
    const divisionId = requireDivision(subject);
    const batch = req.query.batchId ? await practicalBatch({query},req.params.id,divisionId,req.query.batchId) : null;
    const { rows } = await query(
      `SELECT r.student_id, r.status FROM attendance_sessions s JOIN attendance_records r ON r.session_id=s.id
        WHERE s.subject_id=$1 AND s.session_date=$2 AND s.slot=$3 AND s.division_id IS NOT DISTINCT FROM $4 AND s.batch_key IS NOT DISTINCT FROM $5`, [req.params.id, req.query.date, req.query.slot, divisionId, batch?.batchKey ?? null]);
    res.json({ submitted: rows.length > 0, records: rows });
  }),
);

r.post(
  '/attendance',
  requireModule('professor', 'attendance'),
  idempotent('professor.attendance'),
  validate({
    body: strictObj({
      subjectId: z.number().int().positive(),
      divisionId: z.number().int().positive().optional(),
      batchId: z.number().int().positive().optional(),
      date: dateStr,
      slot: z.number().int().min(1).max(12).default(1),
      records: z.array(z.object({ studentId: z.string().uuid(), status: z.enum(['P', 'A', 'L']) }).strict()).min(1).max(500),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { subjectId, date, slot, records } = req.body;
    const subject = await assertSubjectAccess(req.user, subjectId, req.body.divisionId);
    const divisionId = requireDivision(subject);

    const t = today();
    if (date > t) throw badRequest('Attendance cannot be marked for a future date');
    if (req.user.role !== 'admin') {
      const oldest = new Date(); oldest.setDate(oldest.getDate() - config.attendanceBackdateDays);
      if (date < ymd(oldest)) throw badRequest(`Attendance can only be back-dated ${config.attendanceBackdateDays} days`);
    }

    const result = await withTransaction(async (c) => {
      // The class roster is derived server-side; client ids are only accepted if they belong to it.
      const batch = req.body.batchId ? await practicalBatch(c,subjectId,divisionId,req.body.batchId) : null;
      const scheduled = (await c.query(`SELECT session_type,batch_id FROM timetable_slots
        WHERE subject_id=$1 AND division_id=$2 AND weekday=EXTRACT(DOW FROM $3::date)::int AND period=$4`,
        [subjectId,divisionId,date,slot])).rows;
      if (scheduled.some(s=>s.session_type==='lab') && !batch)
        throw badRequest('Select the scheduled practical batch before marking attendance.');
      if (batch && scheduled.length && !scheduled.some(s=>s.session_type==='lab' && s.batch_id===batch.id))
        throw badRequest('This batch is not scheduled for the selected period.');
      const roster = req.body.batchId ? await practicalRoster(c,batch.id)
        : await classRoster(c, { ...subject, scopeIds: divisionId ? [divisionId] : null });
      const allowed = new Set(roster.map((x) => x.id));
      const ids = records.map((x) => x.studentId);
      if (new Set(ids).size !== ids.length) throw badRequest('Duplicate student in submission');
      if (ids.some((id) => !allowed.has(id))) throw badRequest('Submission contains students who are not in this class');
      if (ids.length !== allowed.size) throw badRequest(`Mark every student in the class (${allowed.size} expected, ${ids.length} received)`);

      const { rows: sess } = await c.query(
        `INSERT INTO attendance_sessions (subject_id, professor_id, session_date, slot, division_id,batch_key) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (subject_id, (COALESCE(division_id, 0)), session_date, slot, (COALESCE(batch_key,''))) DO UPDATE SET professor_id = EXCLUDED.professor_id
         RETURNING id`, [subjectId, req.user.id, date, slot, divisionId, batch?.batchKey ?? null]);
      await c.query(
        `INSERT INTO attendance_records (session_id, student_id, status)
         SELECT $1, s, st FROM unnest($2::uuid[], $3::text[]) AS t(s, st)
         ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status`,
        [sess[0].id, ids, records.map((x) => x.status)]);
      return { sessionId: sess[0].id, present: records.filter((x) => x.status === 'P').length, total: records.length };
    });
    await audit(req.user.id, 'attendance.submit', 'subject', subjectId, { date, slot, divisionId, ...result });
    res.status(201).json(result);
  }),
);

/* -------------------------------- Marks ---------------------------------- */
r.get('/exams', requireModule('professor', 'marks'), asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT e.id, e.name, e.kind, e.exam_date, e.max_marks, e.published, s.id AS subject_id, s.code, s.name AS subject_name,
            (SELECT count(*) FROM marks m WHERE m.exam_id=e.id) AS marks_entered
       FROM exams e JOIN subjects s ON s.id=e.subject_id
      WHERE ($2::boolean OR s.professor_id=$1 OR EXISTS (SELECT 1 FROM subject_teachers st WHERE st.subject_id=s.id AND st.professor_id=$1)) ORDER BY e.exam_date DESC LIMIT 300`, [req.user.id, req.user.role === 'admin']);
  res.json(rows);
}));

r.get('/exams/:id/marks', requireModule('professor', 'marks'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const exam = await assertExamAccess(req.user, req.params.id);
  const { rows } = await query(
    `SELECT u.id AS student_id, u.full_name, sp.enrollment_no, m.marks, dv.name AS division_name
       FROM result_class_roster rc JOIN student_profiles sp ON sp.user_id=rc.user_id JOIN users u ON u.id=sp.user_id LEFT JOIN marks m ON m.student_id=u.id AND m.exam_id=$3 LEFT JOIN divisions dv ON dv.id=rc.division_id
      WHERE rc.dept_id=$1 AND rc.semester=$2 AND u.status='active' AND ($4::int[] IS NULL OR rc.division_id = ANY($4::int[])) ORDER BY sp.enrollment_no`, [exam.dept_id, exam.semester, exam.id, exam.scopeIds]);
  res.json({ exam: { id: exam.id, name: exam.name, max_marks: exam.max_marks, published: exam.published, subject_name: exam.subject_name }, rows });
}));

r.put(
  '/exams/:id/marks',
  requireModule('professor', 'marks'),
  validate({
    params: idParam,
    body: strictObj({ entries: z.array(z.object({ studentId: z.string().uuid(), marks: z.number().min(0).max(1000).nullable() }).strict()).min(1).max(500) }),
  }),
  asyncHandler(async (req, res) => {
    const exam = await assertExamAccess(req.user, req.params.id);
    const entries = req.body.entries;
    if (new Set(entries.map((e) => e.studentId)).size !== entries.length) throw badRequest('Duplicate student in submission');
    if (entries.some((e) => e.marks !== null && e.marks > exam.max_marks)) throw badRequest(`Marks cannot exceed ${exam.max_marks}`);

    const saved = await withTransaction(async (c) => {
      const { rows: roster } = await c.query(
        `SELECT sp.user_id FROM result_class_roster rc JOIN student_profiles sp ON sp.user_id=rc.user_id JOIN users u ON u.id=sp.user_id WHERE rc.dept_id=$1 AND rc.semester=$2 AND u.status='active' AND ($3::int[] IS NULL OR rc.division_id = ANY($3::int[]))`, [exam.dept_id, exam.semester, exam.scopeIds]);
      const allowed = new Set(roster.map((x) => x.user_id));
      if (entries.some((e) => !allowed.has(e.studentId))) throw badRequest('Submission contains students who are not in your divisions of this subject');
      const set = entries.filter((e) => e.marks !== null);
      const clear = entries.filter((e) => e.marks === null).map((e) => e.studentId);
      if (set.length) {
        await c.query(
          `INSERT INTO marks (exam_id, student_id, marks, entered_by)
           SELECT $1, s, m, $4 FROM unnest($2::uuid[], $3::numeric[]) AS t(s, m)
           ON CONFLICT (exam_id, student_id) DO UPDATE SET marks=EXCLUDED.marks, entered_by=EXCLUDED.entered_by, updated_at=now()`,
          [exam.id, set.map((e) => e.studentId), set.map((e) => e.marks), req.user.id]);
      }
      if (clear.length) await c.query('DELETE FROM marks WHERE exam_id=$1 AND student_id=ANY($2::uuid[])', [exam.id, clear]);
      return set.length;
    });
    await audit(req.user.id, 'marks.save', 'exam', exam.id, { saved });
    res.json({ saved });
  }),
);

/* ---------------------------- Cabin hours -------------------------------- */
r.get('/cabin', requireModule('professor', 'cabin'), asyncHandler(async (req, res) => {
  const [cabin, hours] = await Promise.all([
    query('SELECT c.id, c.name, c.building, c.floor FROM professor_profiles pp LEFT JOIN cabins c ON c.id=pp.cabin_id WHERE pp.user_id=$1', [req.user.id]),
    query(`SELECT weekday, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM cabin_hours WHERE professor_id=$1 ORDER BY weekday, start_time`, [req.user.id]),
  ]);
  res.json({ cabin: cabin.rows[0]?.id ? cabin.rows[0] : null, hours: hours.rows });
}));

r.put(
  '/cabin/hours',
  requireModule('professor', 'cabin'),
  validate({
    body: strictObj({
      hours: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: timeStr, end: timeStr }).strict().refine((h) => h.end > h.start, 'End must be after start')).max(40),
    }),
  }),
  asyncHandler(async (req, res) => {
    const hrs = req.body.hours;
    // reject overlaps on the same weekday
    for (const a of hrs) for (const b of hrs) if (a !== b && a.weekday === b.weekday && a.start < b.end && b.start < a.end) throw badRequest('Cabin hours overlap on the same day');
    await withTransaction(async (c) => {
      await c.query('DELETE FROM cabin_hours WHERE professor_id=$1', [req.user.id]);
      if (hrs.length) {
        await c.query(
          `INSERT INTO cabin_hours (professor_id, weekday, start_time, end_time)
           SELECT $1, w, s::time, e::time FROM unnest($2::int[], $3::text[], $4::text[]) AS t(w,s,e)`,
          [req.user.id, hrs.map((h) => h.weekday), hrs.map((h) => h.start), hrs.map((h) => h.end)]);
      }
    });
    res.json({ ok: true });
  }),
);

/* ------------------------- Exam duty & seat maps ------------------------- */
r.get('/duties', requireModule('professor', 'duties'), asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT e.id AS exam_id, e.name AS exam_name, e.exam_date, to_char(e.start_time,'HH24:MI') AS start_time, s.name AS subject_name, s.code,
            h.id AS hall_id, h.name AS hall_name, h.rows_count AS rows, h.cols_count AS cols,
            COALESCE((SELECT json_agg(json_build_object('row',a.seat_row,'col',a.seat_col,'name',u.full_name,'enrollmentNo',sp.enrollment_no))
                        FROM seat_allocations a JOIN users u ON u.id=a.student_id JOIN student_profiles sp ON sp.user_id=a.student_id
                       WHERE a.exam_id=e.id AND a.hall_id=h.id),'[]') AS seats
       FROM exam_duties x JOIN exams e ON e.id=x.exam_id JOIN subjects s ON s.id=e.subject_id JOIN exam_halls h ON h.id=x.hall_id
      WHERE x.professor_id=$1 AND e.exam_date >= current_date - 1 ORDER BY e.exam_date, e.start_time`, [req.user.id]);
  res.json(rows);
}));

export default r;
