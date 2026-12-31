// DB orchestration for the timetable module. Every function takes a pg client/pool (`c`) so it can run
// inside a transaction (generation under an advisory lock) or from scripts (db-init seeding).
import { z } from 'zod';
import { generatePracticalTimetable, quotaReport } from '../lib/practicalTimetable.js';
import { timetableValidation } from '../lib/timetableValidation.js';
import { weeklyWorkload } from '../lib/timetableHours.js';
import { assignUnallocatedFaculty } from '../lib/autoFaculty.js';
import { evaluateWorkload } from './workloadService.js';
import { HttpError, badRequest, forbidden, notFound, conflict } from '../utils.js';
import {
  DEFAULT_CONFIG, buildPeriods, periodsOnDay, validDayPeriod, availabilityFromRows, generateTimetable, validatePlacement, analyzeTimetable, suggestMoves,
  previewAvailabilityImpact, toMin, isAvailable,
} from '../lib/timetable.js';

/* -------------------------------- config ---------------------------------- */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const configSchema = z.object({
  periodsPerDay: z.number().int().min(1).max(12),
  dailyPeriods: z.record(z.string().regex(/^[0-6]$/),z.number().int().min(1).max(12)).optional(),
  startTime: time,
  periodMinutes: z.number().int().min(20).max(180),
  breaks: z.array(z.object({ afterPeriod: z.number().int().min(1).max(11), minutes: z.number().int().min(5).max(120) }).strict()).max(6),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
}).strict().superRefine((v, ctx) => {
  if (new Set(v.workingDays).size !== v.workingDays.length) ctx.addIssue({ code: 'custom', message: 'Duplicate working day' });
  if (v.dailyPeriods && v.workingDays.some(d=>!v.dailyPeriods[d] || v.dailyPeriods[d]>v.periodsPerDay))
    ctx.addIssue({code:'custom',message:'Set a valid period count for each working day'});
  if (new Set(v.breaks.map((b) => b.afterPeriod)).size !== v.breaks.length) ctx.addIssue({ code: 'custom', message: 'Duplicate break' });
  if (v.breaks.some((b) => b.afterPeriod >= v.periodsPerDay)) ctx.addIssue({ code: 'custom', message: 'A break must come between two periods' });
  if (toMin(v.startTime) + v.periodsPerDay * v.periodMinutes + v.breaks.reduce((a, b) => a + b.minutes, 0) > 24 * 60) ctx.addIssue({ code: 'custom', message: 'The day runs past midnight' });
});

export async function getConfig(c) {
  const { rows } = await c.query("SELECT value FROM site_settings WHERE key='timetable'");
  const parsed = configSchema.safeParse(rows[0]?.value);
  const cfg=parsed.success ? parsed.data : DEFAULT_CONFIG;
  return {...cfg,dailyPeriods:Object.fromEntries(cfg.workingDays.map(d=>[d,periodsOnDay(cfg,d)]))};
}
export async function saveConfig(c, cfg, userId, removeInvalid=false) {
  cfg={...cfg,dailyPeriods:Object.fromEntries(cfg.workingDays.map(d=>[d,periodsOnDay(cfg,d)]))};
  const invalid=await c.query(`SELECT count(*)::int AS count FROM timetable_slots
    WHERE period > COALESCE(($1::jsonb ->> weekday::text)::int,0)`,[JSON.stringify(cfg.dailyPeriods)]);
  if (invalid.rows[0].count && !removeInvalid)
    throw conflict(`${invalid.rows[0].count} saved periods fall outside the new day limits. Confirm removal to save.`,'DAY_LIMIT_REMOVAL');
  await c.query(
    `INSERT INTO site_settings (key, value, updated_by, updated_at) VALUES ('timetable',$1,$2,now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify(cfg), userId]);
  // slots that no longer fit the new grid are dropped (they would be invisible/invalid)
  const del = removeInvalid ? await c.query(`DELETE FROM timetable_slots
    WHERE period > COALESCE(($1::jsonb ->> weekday::text)::int,0)`,[JSON.stringify(cfg.dailyPeriods)]) : {rowCount:0};
  return { removedSlots: del.rowCount };
}

/* ----------------------------- permissions -------------------------------- */
/** Admin: always. HOD: own department. Other professors: explicitly granted scope. */
export async function canManage(c, user, deptId) {
  if (user.role === 'admin') return true;
  if (user.role !== 'professor') return false;
  const profile = await c.query('SELECT dept_id, is_hod FROM professor_profiles WHERE user_id=$1', [user.id]);
  const faculty = profile.rows[0];
  if (!faculty) return false;
  if (faculty.is_hod && Number(faculty.dept_id) === Number(deptId)) return true;
  const { rowCount } = await c.query(
    'SELECT 1 FROM timetable_permissions WHERE professor_id=$1 AND (dept_id IS NULL OR dept_id=$2)', [user.id, deptId ?? -1]);
  return rowCount > 0;
}
export async function assertCanManage(c, user, deptId) {
  if (!(await canManage(c, user, deptId))) throw forbidden('You have not been given permission to manage this timetable', 'TIMETABLE_FORBIDDEN');
}
/** Returns 'all' | number[] (department ids) | [] */
export async function managedDepts(c, user) {
  if (user.role === 'admin') return 'all';
  if (user.role !== 'professor') return [];
  const profile = await c.query('SELECT dept_id, is_hod FROM professor_profiles WHERE user_id=$1', [user.id]);
  const { rows } = await c.query('SELECT dept_id FROM timetable_permissions WHERE professor_id=$1', [user.id]);
  if (rows.some((r) => r.dept_id === null)) return 'all';
  const depts = new Set(rows.map((r) => Number(r.dept_id)));
  if (profile.rows[0]?.is_hod) depts.add(Number(profile.rows[0].dept_id));
  return [...depts];
}

/* ------------------------------- loaders ---------------------------------- */
const SLOT_SELECT = `
  SELECT t.id, t.division_id AS "divisionId", t.weekday, t.period, t.subject_id AS "subjectId", t.professor_id AS "professorId",
         t.room_id AS "roomId", t.session_type AS "sessionType", t.batch_key AS "batchKey", t.batch_id AS "batchId", t.session_id AS "sessionId", t.locked, s.kind AS "subjectKind", s.group_id AS "groupId", eg.pick_count AS "pickCount", eg.name AS "groupName", s.code AS "subjectCode", s.name AS "subjectName", s.credits,
         u.full_name AS "professorName", r.name AS "roomName", fr.name AS "fixedClassroomName", dv.name AS "divisionName", dv.semester, dp.code AS "deptCode", dv.dept_id AS "deptId"
    FROM timetable_slots t
    JOIN subjects s ON s.id=t.subject_id JOIN users u ON u.id=t.professor_id
    JOIN divisions dv ON dv.id=t.division_id JOIN departments dp ON dp.id=dv.dept_id
    LEFT JOIN elective_groups eg ON eg.id=s.group_id LEFT JOIN rooms r ON r.id=t.room_id LEFT JOIN rooms fr ON fr.id=dv.fixed_classroom_id`;

export async function listSlots(c, where = 'TRUE', params = []) {
  const { rows } = await c.query(`${SLOT_SELECT} WHERE ${where} ORDER BY t.weekday, t.period`, params);
  return rows;
}
const loadRooms = async (c) => (await c.query('SELECT r.id, r.name, r.capacity, r.room_type, ARRAY(SELECT subject_id FROM lab_subjects ls WHERE ls.room_id=r.id) AS "subjectIds" FROM rooms r WHERE r.is_available ORDER BY r.name')).rows;
async function loadAvailability(c, professorIds = null) {
  const { rows } = await c.query(
    `SELECT professor_id AS "professorId", weekday, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end"
       FROM professor_availability WHERE ($1::uuid[] IS NULL OR professor_id = ANY($1::uuid[]))`, [professorIds]);
  return availabilityFromRows(rows);
}
export async function getAvailabilityRows(c, professorId) {
  const { rows } = await c.query(
    `SELECT weekday, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM professor_availability WHERE professor_id=$1 ORDER BY weekday`, [professorId]);
  return rows;
}

async function loadClass(c, deptId, semester) {
  const divs = await
    c.query(`SELECT dv.id, dv.name, dv.fixed_classroom_id AS "fixedClassroomId", dv.dept_id AS "deptId", dv.semester, dp.code AS "deptCode", dv.mentor_id AS "mentorId", (SELECT full_name FROM users WHERE id=dv.mentor_id) AS "mentorName",
                    (SELECT count(*) FROM student_profiles sp JOIN users u ON u.id=sp.user_id WHERE sp.division_id=dv.id AND u.status='active')::int AS size
               FROM divisions dv JOIN departments dp ON dp.id=dv.dept_id WHERE dv.dept_id=$1 AND dv.semester=$2 ORDER BY dv.name`, [deptId, semester]);
  const subs = await
    c.query(`SELECT s.id, s.code, s.name, s.credits, s.weekly_periods AS weekly, s.lecture_hours AS "lectureHours", s.lab_hours AS "labHours", s.lab_type AS "labType", s.kind, s.group_id AS "groupId", g.pick_count AS "pickCount", g.name AS "groupName", s.practical_batch_count AS "batchCount", s.professor_id AS "professorId", u.full_name AS "professorName"
               FROM subjects s LEFT JOIN users u ON u.id=s.professor_id LEFT JOIN elective_groups g ON g.id=s.group_id WHERE s.archived_at IS NULL AND NOT s.timetable_exempt AND s.dept_id=$1 AND s.semester=$2 ORDER BY s.code`, [deptId, semester]);
  const asg = await c.query('SELECT a.subject_id, a.division_id, a.professor_id, u.full_name FROM subject_division_professors a JOIN users u ON u.id=a.professor_id JOIN subjects s ON s.id=a.subject_id WHERE s.dept_id=$1 AND s.semester=$2', [deptId, semester]);
  const over = new Map(asg.rows.map((x) => [`${x.subject_id}|${x.division_id}`, { professorId: x.professor_id, professorName: x.full_name }]));
  /** Effective teacher of a subject in one division (division override, else the subject's default professor). */
  const teacherOf = (subject, divisionId) => over.get(`${subject.id}|${divisionId}`) || (subject.professorId ? { professorId: subject.professorId, professorName: subject.professorName } : null);
  return { divisions: divs.rows, subjects: subs.rows, teacherOf, over };
}

function makeMaps(divisions, subjects, professorsRows = []) {
  return {
    subjects: new Map(subjects.map((s) => [s.id, s])),
    professors: new Map([...subjects.filter((s) => s.professorId).map((s) => [s.professorId, s.professorName]), ...professorsRows.map((p) => [p.id, p.name])]),
    divisions: new Map(divisions.map((d) => [d.id, { ...d, label: `${d.deptCode} S${d.semester}-${d.name}` }])),
  };
}

/* ------------------------------ generation -------------------------------- */
/**
 * Generates (and optionally saves) timetables for every division of one class.
 * commit=false → preview only. commit=true must run inside a transaction (we take a global advisory lock so two
 * managers cannot generate against stale data at the same time).
 */
export async function generateForClass(c, { deptId, semester, divisionIds = null, commit = false, seed = 1, keepLocked = true, userId = null, acknowledge = false, draftMoves = [], draftRooms = [], draftPositions = [], expectedAutoAssignments, sharedReservations = null }) {
  if (commit && sharedReservations) throw badRequest('Shared previews must be revalidated before publishing.');
  if (commit) await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const cfg = await getConfig(c);
  const { divisions: all, subjects, teacherOf: originalTeacherOf } = await loadClass(c, deptId, semester);
  const divisions = divisionIds ? all.filter((d) => divisionIds.includes(d.id)) : all;
  if (!divisions.length) throw badRequest('No divisions for this class yet — create them first (Divisions tab).');
  if (divisionIds && divisions.length !== new Set(divisionIds).size) throw badRequest('Unknown division');
  const scopeIds = divisions.map((d) => d.id);

  const allocations = (await c.query(`SELECT a.*, u.full_name FROM subject_theory_allocations a
    JOIN subjects s ON s.id=a.subject_id JOIN users u ON u.id=a.professor_id
    WHERE s.dept_id=$1 AND s.semester=$2`, [deptId, semester])).rows;
  const rooms = await loadRooms(c);
  const fixedRes = await
    c.query(
      `SELECT id, division_id AS "divisionId", weekday, period, subject_id AS "subjectId", professor_id AS "professorId", room_id AS "roomId", session_type AS "sessionType", batch_key AS "batchKey", batch_id AS "batchId", session_id AS "sessionId", locked
         FROM timetable_slots WHERE division_id <> ALL($1::int[]) OR ($2::boolean AND locked)`, [scopeIds, keepLocked]);
  const fixed = sharedReservations
    ? [...fixedRes.rows.filter(s => s.locked || !sharedReservations.scopeIds.has(s.divisionId)), ...sharedReservations.slots.filter(s => s.divisionId !== null)]
    : fixedRes.rows;
  const lockedHere = fixed.filter((x) => scopeIds.includes(x.divisionId));
  // Once students have registered for a group in a division, only options
  // with enrolled students need teaching time. Until then show all options.
  const electiveGroups = subjects.filter(s=>s.kind==='elective');
  const registrations = electiveGroups.length ? (await c.query(
    `SELECT sp.division_id AS "divisionId", r.subject_id AS "subjectId", count(*)::int AS n
       FROM registrations r JOIN student_profiles sp ON sp.user_id=r.student_id
       JOIN users u ON u.id=r.student_id AND u.status='active'
       WHERE r.status='registered' AND sp.division_id=ANY($1::int[]) AND r.subject_id=ANY($2::int[])
       GROUP BY sp.division_id,r.subject_id`, [scopeIds,electiveGroups.map(s=>s.id)])).rows : [];
  const enrolled = new Map(registrations.map(r=>[`${r.divisionId}|${r.subjectId}`,r.n]));
  const selectedGroups = new Set(registrations.filter(r=>electiveGroups.find(s=>s.id===r.subjectId)?.groupId != null).map(r=>
    `${r.divisionId}|${electiveGroups.find(s=>s.id===r.subjectId).groupId}`));
  const needsSubject = (s,d) => s.kind!=='elective' || s.groupId == null ||
    !selectedGroups.has(`${d.id}|${s.groupId}`) || enrolled.has(`${d.id}|${s.id}`) ||
    lockedHere.some(x=>x.divisionId===d.id && x.subjectId===s.id);
  const candidates = (await c.query(`SELECT u.id,u.full_name AS name,pp.dept_id AS "deptId",
    ARRAY(SELECT e.subject_id FROM professor_subject_expertise e WHERE e.professor_id=u.id) AS "expertiseIds",
    COALESCE(pp.weekly_workload_hours,18) AS "limit" FROM users u JOIN professor_profiles pp ON pp.user_id=u.id
    WHERE u.role='professor' AND u.status='active' AND pp.dept_id=$1 ORDER BY u.id`, [deptId])).rows;
  const eligibleIds = new Set(candidates.map(p=>p.id));
  const fixedLoads = new Map(candidates.map(p => [p.id, weeklyWorkload(fixed.filter(s => !scopeIds.includes(s.divisionId)), p.id, p.limit).assigned]));
  const demands = [];
  for (const d of divisions) for (const sub of subjects) {
    if (!needsSubject(sub,d)) continue;
    if (sub.lectureHours <= 0 && sub.labHours <= 0) continue;
    const original = originalTeacherOf(sub,d.id);
    const teacher = original && eligibleIds.has(original.professorId) ? original : null;
    const split = allocations.filter(a => a.subject_id === sub.id && a.division_id === d.id);
    if (split.some(a=>!eligibleIds.has(a.professor_id)))
      throw conflict(`Theory allocation for ${sub.code} must use active faculty from the subject department.`);
    if (!teacher && original && lockedHere.some(s=>s.subjectId===sub.id && s.divisionId===d.id))
      throw conflict(`Unlock ${sub.code} in division ${d.name} before replacing its cross-department faculty.`);
    for (const a of split) fixedLoads.set(a.professor_id,(fixedLoads.get(a.professor_id)||0)+a.periods);
    demands.push({subjectId:sub.id,divisionId:d.id,deptId,professorId:teacher?.professorId,
      groupId:sub.groupId,pickCount:sub.pickCount,
      movable:!split.length && !lockedHere.some(s=>s.subjectId===sub.id && s.divisionId===d.id),
      hours:(split.length ? 0 : sub.lectureHours)+sub.labHours*(sub.kind==='elective' ? sub.batchCount : 3)});
  }
  const autoAssignments = assignUnallocatedFaculty({demands,candidates,fixedLoads});
  if (commit && expectedAutoAssignments) {
    const keys = rows => rows.map(a=>[a.subjectId,a.divisionId,a.professorId].join('|')).sort().join(',');
    if (keys(autoAssignments)!==keys(expectedAutoAssignments)) throw conflict('Faculty workloads changed. Recheck the preview before publishing.');
  }
  const autoByCell = new Map(autoAssignments.map(a => [a.subjectId+'|'+a.divisionId,a]));
  const teacherOf = (sub,divisionId) => {
    const original=originalTeacherOf(sub,divisionId);
    return autoByCell.get(sub.id+'|'+divisionId) || (original && eligibleIds.has(original.professorId) ? original : null);
  };
  const professorIds = [...new Set([...candidates.map(p=>p.id),
    ...allocations.map(a=>a.professor_id)].filter(Boolean))];
  const availability = await loadAvailability(c,professorIds.length ? professorIds : null);

  const lessons = [];
  const unplannable = [];
  for (const d of divisions) {
    for (const s of subjects) {
      if (!needsSubject(s,d)) continue;
      // Subjects retained for historical transcripts/elective catalogues can
      // have no current weekly load. They must not create a phantom lecture.
      if (s.lectureHours <= 0 && s.labHours <= 0) continue;
      const teacher = teacherOf(s, d.id);
      if (!teacher) { unplannable.push({ divisionId: d.id, subjectId: s.id, missing: s.lectureHours, labHours:s.labHours, batchCount:s.kind==='elective' ? s.batchCount : 3, reason: `Subject ${s.code} in division ${d.name} has no available same-department faculty within the weekly limit` }); continue; }
      const have = lockedHere.filter((x) => x.divisionId === d.id && x.subjectId === s.id).length;
      const size = s.kind === 'elective' ? (enrolled.get(`${d.id}|${s.id}`) ?? 0) : d.size;
      const theoryHave = lockedHere.filter(x => x.divisionId === d.id && x.subjectId === s.id && x.sessionType !== 'lab').length;
      lessons.push({ divisionId: d.id, divisionName: d.name, semester, subjectId: s.id, professorId: teacher.professorId, count: Math.max(0, s.lectureHours - theoryHave), labHours: s.labHours, labType: s.labType, kind: s.kind, groupId: s.groupId, pickCount: s.pickCount, batchCount: s.batchCount, size: s.kind === 'elective' && s.pickCount === 1 && !size ? d.size : size, credits: Number(s.credits) });
    }
  }
  for (const l of lessons) l.labProfessorIds=candidates.filter(p=>p.expertiseIds.includes(l.subjectId)).map(p=>p.id);
  const theoryLessons = lessons.flatMap(l => {
    const split = allocations.filter(a => a.subject_id === l.subjectId && a.division_id === l.divisionId);
    if (!split.length) return [l];
    if (split.reduce((n,a) => n+a.periods, 0) !== subjects.find(s => s.id === l.subjectId).lectureHours)
      throw conflict('Theory allocation no longer matches subject hours. Update the faculty split.');
    const locked = lockedHere.filter(x => x.divisionId === l.divisionId && x.subjectId === l.subjectId && x.sessionType !== 'lab');
    const remaining = split.map(a => ({ ...l, professorId: a.professor_id, count: a.periods - locked.filter(x => x.professorId === a.professor_id).length }));
    if (remaining.some(x => x.count < 0) || remaining.reduce((n,x) => n+x.count, 0) !== l.count)
      throw conflict('Locked lectures do not match the theory faculty allocation. Review the locked slots.');
    return remaining;
  });
  const result = generatePracticalTimetable({ divisions, lessons, theoryLessons, config: cfg, availability, fixed, rooms, seed, facultyOnly:!sharedReservations });
  const electiveIds=subjects.filter(s=>s.kind==='elective' && s.labHours>0).map(s=>s.id);
  const practicalRows=(await c.query(`SELECT b.id,b.division_id AS "divisionId",b.subject_id AS "subjectId",b.batch_number AS "batchNumber",d.semester,d.name AS "divisionName"
      FROM practical_batches b LEFT JOIN divisions d ON d.id=b.division_id
      WHERE b.division_id=ANY($1::int[]) OR (b.division_id IS NULL AND b.subject_id=ANY($2::int[]))`,[scopeIds,electiveIds])).rows;
  const batchIds=new Map();
  for(const b of practicalRows){
    const key=b.divisionId!=null ? `${b.divisionId}|${b.semester}${b.divisionName}${b.batchNumber}` : `E${b.subjectId}|E${b.subjectId}-${b.batchNumber}`;
    batchIds.set(key,b.id);
  }
  result.slots=result.slots.map(x=>{
    if(x.sessionType!=='lab') return {...x,batchId:null};
    const key=x.batchKey.startsWith('E') ? `E${x.subjectId}|${x.batchKey}` : `${x.divisionId}|${x.batchKey}`;
    const batchId=batchIds.get(key);
    if(!batchId) throw conflict(`Configured practical batch ${x.batchKey} is missing for subject ${x.subjectId}; refresh practical batches before generating`, 'BATCH_NOT_CONFIGURED');
    return {...x,batchId};
  });
  const periods = buildPeriods(cfg);
  // Reapply the visible draft to the newly generated assignments after settings change.
  // Match occurrences by lesson identity because generator array indices can change.
  const positionKey = x => [x.divisionId,x.subjectId,x.sessionType,x.batchKey || ''].join('|');
  const positionsByLesson = new Map();
  for (const pos of draftPositions) {
    if (!positionsByLesson.has(positionKey(pos))) positionsByLesson.set(positionKey(pos),[]);
    positionsByLesson.get(positionKey(pos)).push(pos);
  }
  const restoredRooms = [];
  for (const [index,slot] of result.slots.entries()) {
    const pos = positionsByLesson.get(positionKey(slot))?.shift();
    if (!pos) continue;
    if (!validDayPeriod(cfg,pos.weekday,pos.period) || !periods.some(p=>p.period===pos.period))
      throw badRequest('A draft position is outside the timetable.');
    slot.weekday=pos.weekday; slot.period=pos.period;
    if (slot.sessionType==='lab' && pos.roomId != null) restoredRooms.push({index,roomId:pos.roomId});
  }
  const labSessions = new Map();
  for (const slot of result.slots.filter(s=>s.sessionType==='lab')) {
    if (!labSessions.has(slot.sessionId)) labSessions.set(slot.sessionId,[]);
    labSessions.get(slot.sessionId).push(slot);
  }
  for (const pair of labSessions.values()) {
    const ordered=[...pair].sort((a,b)=>a.period-b.period);
    if (ordered.length!==2 || ordered[0].weekday!==ordered[1].weekday || ordered[1].period!==ordered[0].period+1 ||
      periods[ordered[0].period-1]?.endMin!==periods[ordered[1].period-1]?.startMin)
      throw badRequest('A practical must remain two consecutive periods.');
  }
  for (const move of draftMoves) {
    const slot = result.slots[move.index];
    if (!slot) throw badRequest('Unknown preview slot. Generate a new preview.');
    const lesson = lessons.find(l=>l.divisionId===slot.divisionId && l.subjectId===slot.subjectId);
    const group = slot.sessionType === 'lab' && slot.sessionId ? result.slots.filter(x => x.sessionId === slot.sessionId)
      : lesson?.kind==='elective' && lesson.groupId != null && lesson.pickCount===1
        ? result.slots.filter(x=>x.sessionType==='theory' && x.divisionId===slot.divisionId &&
          x.weekday===slot.weekday && x.period===slot.period && lessons.some(l=>l.divisionId===x.divisionId &&
            l.subjectId===x.subjectId && l.groupId===lesson.groupId)) : [slot];
    const offset = move.period - Math.min(...group.map(x => x.period));
    if (!cfg.workingDays.includes(move.weekday) || group.some(x => !validDayPeriod(cfg,move.weekday,x.period+offset) || !periods.some(p => p.period === x.period + offset && isAvailable(availability, x.professorId, move.weekday, p))))
      throw badRequest('The selected period is outside working hours or faculty availability.');
    for (const x of group) { x.weekday = move.weekday; x.period += offset; }
  }
  // Preserve configured division classrooms for theory; labs are selected per session.
  for (const slot of result.slots) {
    if (!sharedReservations && slot.sessionType !== 'lab' && !lessons.some(l=>l.subjectId===slot.subjectId && l.kind==='elective' && l.groupId!=null && l.pickCount===1))
      slot.roomId = divisions.find(d=>d.id===slot.divisionId)?.fixedClassroomId ?? null;
  }
  for (const choice of [...restoredRooms,...draftRooms]) {
    const slot = result.slots[choice.index];
    if (!slot || slot.sessionType !== 'lab') throw badRequest('Select a practical in this preview.');
    const room = rooms.find(r=>r.id===choice.roomId);
    const subject = subjects.find(s=>s.id===slot.subjectId);
    if (choice.roomId != null && (!room || room.room_type==='CLASSROOM' ||
      (subject?.labType && room.room_type!==subject.labType) ||
      (room.subjectIds?.length && !room.subjectIds.includes(slot.subjectId))))
      throw badRequest('Choose a compatible available lab.');
    for (const s of result.slots.filter(s=>s.sessionId===slot.sessionId)) s.roomId=choice.roomId;
  }
  const roomConflicts = [];
  const roomBookings = new Map();
  for (const s of [...fixed,...result.slots]) {
    if (s.roomId == null) continue;
    const key = `${s.roomId}|${s.weekday}|${s.period}`;
    const prior=roomBookings.get(key);
    if (prior && (scopeIds.includes(s.divisionId) || scopeIds.includes(prior.divisionId)) &&
      !(s.sessionId && s.sessionId===prior.sessionId))
      roomConflicts.push({ first:prior, second:s });
    roomBookings.set(key,s);
  }
  const quotas = quotaReport(lessons.map(l => ({...l,
    requiredTheory: subjects.find(s=>s.id===l.subjectId).lectureHours
  })), [...lockedHere, ...result.slots]);
  for (const u of unplannable) quotas.push({divisionId:u.divisionId,subjectId:u.subjectId,kind:subjects.find(s=>s.id===u.subjectId)?.kind,theory:{required:u.missing,scheduled:0},
    labs:Array.from({length:u.labHours ? u.batchCount : 0},(_,i)=>({batchNumber:i+1,required:u.labHours,scheduled:0}))});
  const warnings = await evaluateWorkload(c, { slots: [...fixed, ...result.slots],
    affected: [...lockedHere, ...result.slots], config: cfg });
  const subjectById = new Map(subjects.map(s=>[s.id,s]));
  const divisionById = new Map(divisions.map(d=>[d.id,d]));
  const professorById = new Map(candidates.map(p=>[p.id,p.name]));
  const reportSlots = [...fixed,...result.slots].map(x=>({
    ...x, subjectCode:subjectById.get(x.subjectId)?.code, subjectName:subjectById.get(x.subjectId)?.name,
    divisionName:divisionById.get(x.divisionId)?.name, professorName:professorById.get(x.professorId),
    roomName:rooms.find(r=>r.id===x.roomId)?.name ?? null,
  }));
  const report = timetableValidation({quotas, slots:reportSlots, scopeIds, divisions, rooms, lessons, workloadWarnings:warnings, ignoreRooms:!sharedReservations});
  const unavailable = result.slots.filter(s=>!isAvailable(availability,s.professorId,s.weekday,periods.find(p=>p.period===s.period)));
  if (unavailable.length) {
    report.conflicts.availability = unavailable.map(s=>({divisionId:s.divisionId,subjectId:s.subjectId,weekday:s.weekday,period:s.period}));
    report.hardCount += unavailable.length;
    report.canApply = false;
  }
  if (roomConflicts.length) {
    report.conflicts.classroom.push(...roomConflicts);
    report.hardCount += roomConflicts.length;
    report.canApply = false;
  }
  const electiveTheory = u => !u.batchKey && subjectById.get(u.subjectId)?.kind==='elective';
  const blockingUnplaced=result.unplaced.some(u=>!electiveTheory(u)) ||
    unplannable.some(u=>!electiveTheory(u) || u.labHours>0);
  if (commit && (!report.canApply || blockingUnplaced))
    throw new HttpError(409, 'Resolve mandatory requirements and hard conflicts before applying', {code:'TIMETABLE_INVALID',details:report});
  if (commit && (warnings.length || !report.laboratoryCapacity.valid) && !acknowledge)
    throw new HttpError(409, 'Confirm timetable warnings before applying', { code: 'TIMETABLE_WARNINGS', details:report });
  const unplaced = [
    ...unplannable.flatMap(u=>[
      ...(u.missing>0?[{...u,type:'theory',missing:u.missing,advisory:electiveTheory(u)}]:[]),
      ...(u.labHours>0?Array.from({length:u.batchCount},(_,i)=>({divisionId:u.divisionId,subjectId:u.subjectId,batchKey:`Batch ${i+1}`,type:'lab',missing:u.labHours,reason:u.reason})):[]),
    ]),
    ...result.unplaced.map((u) => ({ ...u, type:u.batchKey?'lab':'theory', advisory:electiveTheory(u), professorName:professorById.get(u.professorId),
      divisionName:divisionById.get(u.divisionId)?.name, subjectCode:subjectById.get(u.subjectId)?.code }))
  ];

  if (commit) {
    for (const a of autoAssignments) await c.query(
      `INSERT INTO subject_division_professors(subject_id,division_id,professor_id,assigned_by) VALUES($1,$2,$3,$4)
       ON CONFLICT(subject_id,division_id) DO UPDATE SET professor_id=EXCLUDED.professor_id,assigned_by=EXCLUDED.assigned_by`,
      [a.subjectId,a.divisionId,a.professorId,userId]);
    await c.query(`DELETE FROM timetable_slots WHERE division_id = ANY($1::int[]) AND ${keepLocked ? 'NOT locked' : 'TRUE'}`, [scopeIds]);
    if (result.slots.length) {
      try {
        await c.query(
          `INSERT INTO timetable_slots (division_id, weekday, period, subject_id, professor_id, room_id, updated_by, session_type, batch_key, session_id, batch_id)
           SELECT d, w, p, s, pr, rm, $7, typ, bk, sid, bid FROM unnest($1::int[], $2::int[], $3::int[], $4::int[], $5::uuid[], $6::int[], $8::text[], $9::text[], $10::uuid[], $11::int[]) AS t(d, w, p, s, pr, rm, typ, bk, sid, bid)`,
          [result.slots.map((x) => x.divisionId), result.slots.map((x) => x.weekday), result.slots.map((x) => x.period), result.slots.map((x) => x.subjectId), result.slots.map((x) => x.professorId), result.slots.map((x) => x.roomId), userId, result.slots.map(x=>x.sessionType), result.slots.map(x=>x.batchKey ?? null), result.slots.map(x=>x.sessionId ?? null),result.slots.map(x=>x.batchId ?? null)]);
      } catch (e) { throw mapSlotError(e); }
    }
  }
  const maps = makeMaps(divisions, subjects);
  const teacherName = new Map([...candidates.map(p=>[p.id,p.name]), ...allocations.map(a => [a.professor_id, a.full_name])]);
  const preview = [...lockedHere, ...result.slots].map((x, i) => ({
    draftIndex: i < lockedHere.length ? null : i - lockedHere.length,
    ...x, subjectKind:maps.subjects.get(x.subjectId).kind, groupId:maps.subjects.get(x.subjectId).groupId, pickCount:maps.subjects.get(x.subjectId).pickCount, groupName:maps.subjects.get(x.subjectId).groupName, divisionName: maps.divisions.get(x.divisionId).name, subjectCode: maps.subjects.get(x.subjectId).code, subjectName: maps.subjects.get(x.subjectId).name,
    professorName: teacherName.get(x.professorId), roomName: rooms.find((r) => r.id === x.roomId)?.name ?? null, locked: !!x.locked,
  }));
  return { quotas, report, autoAssignments, workloadWarnings: warnings, committed: commit, seed, cost: result.cost, placed: result.slots.length, kept: lockedHere.length, unplaced, slots: preview };
}

/** Preview a semester parity for one department against shared reservations.
 * Existing unlocked slots in the selected scope are replaced in the simulation only.
 * Locked slots and saved slots outside the scope remain reserved. No database writes.
 */
export async function previewSemesterSet(c, { mode, deptId, seed = 1 }) {
  if (!['odd', 'even'].includes(mode)) throw badRequest('Choose odd or even semesters.');
  if (!Number.isInteger(deptId) || deptId<1) throw badRequest('Choose a department.');
  const semesters = mode === 'odd' ? [1, 3, 5, 7] : [2, 4, 6, 8];
  const { rows } = await c.query(`SELECT dv.id, dv.dept_id AS "deptId", dv.semester, d.code AS "deptCode"
    FROM divisions dv JOIN departments d ON d.id=dv.dept_id
    WHERE dv.semester=ANY($1::int[]) AND dv.dept_id=$2 ORDER BY dv.semester, d.code, dv.id`, [semesters,deptId]);
  const scopeIds = new Set(rows.map(d => d.id));
  const classes = [...new Map(rows.map(d => [`${d.deptId}|${d.semester}`, d])).values()];
  const reservations = [];
  const previews = [];
  for (const cls of classes) {
    const preview = await generateForClass(c, { deptId: cls.deptId, semester: cls.semester,
      seed, sharedReservations: { scopeIds, slots: reservations } });
    // Locked slots are already included by generateForClass in every iteration.
    reservations.push(...preview.slots.filter(s => s.draftIndex != null));
    previews.push({ deptId: cls.deptId, deptCode: cls.deptCode, semester: cls.semester, ...preview });
  }
  return { mode, deptId, seed, previews };
}

/** Publish exactly one saved draft after checking it against current data. Call in a transaction. */
export async function publishDraft(c, { deptId, semester, revision, userId, acknowledge = false, validateOnly = false }) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const saved = (await c.query(`SELECT payload,revision FROM timetable_drafts
    WHERE dept_id=$1 AND semester=$2 FOR UPDATE`,[deptId,semester])).rows[0];
  if (!saved || saved.revision !== revision) throw conflict('The draft changed or was removed. Reload it before publishing.');
  const cfg=await getConfig(c), periods=buildPeriods(cfg);
  const {divisions,subjects,teacherOf}=await loadClass(c,deptId,semester);
  const scopeIds=divisions.map(d=>d.id), scope=new Set(scopeIds), subMap=new Map(subjects.map(s=>[s.id,s]));
  if (!scopeIds.length) throw badRequest('No divisions exist for this semester.');
  const existing=await loadAllSlotsForValidation(c);
  const locked=existing.filter(s=>scope.has(s.divisionId) && s.locked);
  const outside=existing.filter(s=>!scope.has(s.divisionId));
  const payload=saved.payload;
  const signature=s=>[s.divisionId,s.subjectId,s.professorId,s.roomId??null,s.weekday,s.period,s.sessionType,s.batchKey??null,s.sessionId??null,s.batchId??null].join('|');
  // Locked rows must still exist unchanged. A draft cannot create or modify a lock.
  const lockIds=new Set(locked.map(s=>s.id));
  const draftLocked=payload.slots.filter(s=>s.locked);
  if (draftLocked.length!==locked.length || locked.some(s=>!draftLocked.some(x=>x.id===s.id && signature(x)===signature(s))))
    throw conflict('Locked sessions changed. Generate and save a new draft.');
  const slots=payload.slots.filter(s=>!s.locked);
  const assignments=payload.autoAssignments || [];
  const auto=new Map();
  const faculty=(await c.query(`SELECT u.id FROM users u JOIN professor_profiles p ON p.user_id=u.id
    WHERE p.dept_id=$1 AND u.role='professor' AND u.status='active'`,[deptId])).rows;
  const eligible=new Set(faculty.map(p=>p.id));
  for (const a of assignments) {
    const sub=subMap.get(a.subjectId), key=`${a.subjectId}|${a.divisionId}`;
    if (!sub || !scope.has(a.divisionId) || !eligible.has(a.professorId) || auto.has(key)) throw conflict('Faculty assignments changed. Generate a new draft.');
    const current=teacherOf(sub,a.divisionId)?.professorId;
    if (current && current!==a.professorId) throw conflict('A faculty assignment changed. Update the assignment and generate a new draft.');
    auto.set(key,a.professorId);
  }
  const splits=(await c.query(`SELECT a.subject_id,a.division_id,a.professor_id,a.periods FROM subject_theory_allocations a
    JOIN divisions d ON d.id=a.division_id WHERE d.dept_id=$1 AND d.semester=$2`,[deptId,semester])).rows;
  const all=[...locked,...slots];
  for (const s of all) {
    const sub=subMap.get(s.subjectId), key=`${s.subjectId}|${s.divisionId}`;
    if (!scope.has(s.divisionId) || !sub || !eligible.has(s.professorId) || !validDayPeriod(cfg,s.weekday,s.period) || !periods.some(p=>p.period===s.period))
      throw conflict('A draft session has an invalid subject, faculty or period.');
    const split=s.sessionType==='theory' ? splits.filter(a=>a.subject_id===s.subjectId && a.division_id===s.divisionId) : [];
    const expected=auto.get(key) || teacherOf(sub,s.divisionId)?.professorId;
    if (split.length ? !split.some(a=>a.professor_id===s.professorId) : expected!==s.professorId)
      throw conflict('Faculty assignments changed. Generate a new draft.');
    if (!['theory','lab'].includes(s.sessionType)) throw conflict('Invalid session type.');
  }
  const rooms=await loadRooms(c), roomMap=new Map(rooms.map(r=>[r.id,r]));
  for (const s of all) {
    const sub=subMap.get(s.subjectId), room=roomMap.get(s.roomId);
    if (s.roomId != null && (!room || (s.sessionType==='lab' && (room.room_type==='CLASSROOM' ||
      (sub.labType && room.room_type!==sub.labType) || (room.subjectIds?.length && !room.subjectIds.includes(sub.id)))) ||
      (s.sessionType==='theory' && room.room_type!=='CLASSROOM'))) throw conflict('A draft room is no longer compatible.');
  }
  const lessons=divisions.flatMap(d=>subjects.filter(s=>s.lectureHours>0 || s.labHours>0).map(s=>({
    divisionId:d.id,subjectId:s.id,kind:s.kind,groupId:s.groupId,pickCount:s.pickCount,batchCount:s.batchCount,
    semester,divisionName:d.name,size:d.size,count:s.lectureHours,labHours:s.labHours,
    professorId:auto.get(`${s.id}|${d.id}`) || teacherOf(s,d.id)?.professorId,
  })));
  const quotas=quotaReport(lessons,all);
  const quotaMismatch=quotas.some(q=>{
    const electiveShortage=q.kind==='elective' ? Math.max(0,q.theory.required-q.theory.scheduled) : 0;
    return q.theory.scheduled+electiveShortage!==q.theory.required || q.labs.some(b=>b.scheduled!==b.required) ||
      all.filter(s=>s.divisionId===q.divisionId && s.subjectId===q.subjectId).length !==
        q.theory.required-electiveShortage+q.labs.reduce((n,b)=>n+b.required,0);
  });
  if (quotaMismatch && !validateOnly)
    throw conflict('The draft does not contain exactly the required periods for every subject and batch.');
  for (const a of splits) {
    const count=all.filter(s=>s.subjectId===a.subject_id && s.divisionId===a.division_id && s.sessionType==='theory' && s.professorId===a.professor_id).length;
    if (count!==a.periods && !(subMap.get(a.subject_id)?.kind==='elective' && count<a.periods))
      throw conflict('Theory faculty allocations changed. Generate a new draft.');
  }
  const batches=(await c.query(`SELECT id,division_id,subject_id,batch_number FROM practical_batches
    WHERE division_id=ANY($1::int[]) OR (division_id IS NULL AND subject_id=ANY($2::int[]))`,[scopeIds,subjects.map(s=>s.id)])).rows;
  const sessions=new Map();
  for (const s of all.filter(s=>s.sessionType==='lab')) {
    const batch=batches.find(b=>b.id===s.batchId && b.subject_id===s.subjectId && (b.division_id===s.divisionId || b.division_id==null));
    if (!batch || !s.sessionId) throw conflict('A practical batch changed. Generate a new draft.');
    if (!sessions.has(s.sessionId)) sessions.set(s.sessionId,[]);
    sessions.get(s.sessionId).push(s);
  }
  for (const pair of sessions.values()) {
    pair.sort((a,b)=>a.period-b.period);
    if (pair.length!==2 || pair[0].weekday!==pair[1].weekday || pair[1].period!==pair[0].period+1 ||
      signature({...pair[0],period:pair[1].period})!==signature(pair[1]) || periods[pair[0].period-1]?.endMin!==periods[pair[1].period-1]?.startMin)
      throw conflict('A practical must remain a complete consecutive two-period session.');
  }
  const availability=await loadAvailability(c,[...new Set(all.map(s=>s.professorId))]);
  if (all.some(s=>!isAvailable(availability,s.professorId,s.weekday,periods[s.period-1]))) throw conflict('Faculty availability changed. Move the affected sessions.');
  const warnings=await evaluateWorkload(c,{slots:[...outside,...all],affected:all,config:cfg});
  const report=timetableValidation({quotas,slots:[...outside,...all],scopeIds,divisions,rooms,lessons,workloadWarnings:warnings});
  if (quotaMismatch) { report.canApply=false; report.quotaMismatch=true; }
  if (validateOnly) return { report };
  if (!report.canApply) throw new HttpError(409,'The draft conflicts with current timetables.',{code:'TIMETABLE_INVALID',details:report});
  if ((warnings.length || !report.laboratoryCapacity.valid) && !acknowledge)
    throw new HttpError(409,'Confirm workload or capacity warnings before publishing.',{code:'TIMETABLE_WARNINGS',details:report});
  for (const a of assignments) await c.query(`INSERT INTO subject_division_professors(subject_id,division_id,professor_id,assigned_by)
    VALUES($1,$2,$3,$4) ON CONFLICT(subject_id,division_id) DO UPDATE SET professor_id=EXCLUDED.professor_id,assigned_by=EXCLUDED.assigned_by`,
    [a.subjectId,a.divisionId,a.professorId,userId]);
  await c.query('DELETE FROM timetable_slots WHERE division_id=ANY($1::int[]) AND NOT locked',[scopeIds]);
  if (slots.length) try {
    await c.query(`INSERT INTO timetable_slots (division_id,weekday,period,subject_id,professor_id,room_id,updated_by,session_type,batch_key,session_id,batch_id)
      SELECT d,w,p,s,pr,rm,$7,typ,bk,sid,bid FROM unnest($1::int[],$2::int[],$3::int[],$4::int[],$5::uuid[],$6::int[],$8::text[],$9::text[],$10::uuid[],$11::int[])
      AS t(d,w,p,s,pr,rm,typ,bk,sid,bid)`,[slots.map(s=>s.divisionId),slots.map(s=>s.weekday),slots.map(s=>s.period),slots.map(s=>s.subjectId),slots.map(s=>s.professorId),slots.map(s=>s.roomId??null),userId,slots.map(s=>s.sessionType),slots.map(s=>s.batchKey??null),slots.map(s=>s.sessionId??null),slots.map(s=>s.batchId??null)]);
  } catch(e) { throw mapSlotError(e); }
  await c.query('DELETE FROM timetable_drafts WHERE dept_id=$1 AND semester=$2',[deptId,semester]);
  return {published:true,placed:slots.length,kept:lockIds.size};
}

export function mapSlotError(e) {
  if (e.constraint === 'slots_batch_identity' || e.constraint === 'slots_batch_id_shape') return conflict('That practical batch does not match the selected division or subject', 'BATCH_NOT_CONFIGURED');
  if (e.code === '23505' && e.constraint === 'slots_batch_overlap') return conflict('That practical batch is already scheduled at this time', 'BATCH_BUSY');
  if (e.code === '23505') {
    if (e.constraint === 'slots_professor_uq') return conflict('That professor is already teaching another class in that period', 'PROFESSOR_BUSY');
    if (e.constraint === 'slots_room_uq') return conflict('That room is already in use in that period', 'ROOM_BUSY');
    if (e.constraint === 'slots_division_uq') return conflict('This division already has a class in that period', 'DIVISION_BUSY');
  }
  return e;
}

/* ------------------------------ manual edits ------------------------------ */
export async function loadAllSlotsForValidation(c) {
  const { rows } = await c.query('SELECT id, division_id AS "divisionId", weekday, period, subject_id AS "subjectId", professor_id AS "professorId", room_id AS "roomId", session_type AS "sessionType", session_id AS "sessionId", batch_key AS "batchKey", batch_id AS "batchId", locked FROM timetable_slots');
  return rows;
}

export async function placeSlot(c, { divisionId, weekday, period, subjectId, roomId = null, locked = false, force = false, userId, slotId = null }) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { rows: dv } = await c.query('SELECT id, dept_id, semester, fixed_classroom_id FROM divisions WHERE id=$1', [divisionId]);
  if (!dv[0]) throw notFound('Division not found');
  const assignedRoomId = dv[0].fixed_classroom_id ?? null;
  const { rows: sj } = await c.query(
    `SELECT s.id, s.dept_id, s.semester, s.timetable_exempt, COALESCE(a.professor_id, s.professor_id) AS professor_id FROM subjects s
       LEFT JOIN subject_division_professors a ON a.subject_id=s.id AND a.division_id=$2 WHERE s.id=$1`, [subjectId, divisionId]);
  if (!sj[0] || sj[0].dept_id !== dv[0].dept_id || sj[0].semester !== dv[0].semester) throw badRequest('That subject does not belong to this division’s class');
  if (sj[0].timetable_exempt) throw badRequest('Project and library subjects do not have timetable sessions');
  if (!sj[0].professor_id) throw badRequest('Assign a professor to this subject for this division first (Subjects & Teachers)');
  const cfg = await getConfig(c);
  const candidate = { divisionId, weekday, period, subjectId, professorId: sj[0].professor_id, roomId: assignedRoomId, sessionType:'theory' };
  const allSlots = await loadAllSlotsForValidation(c);
  const problems = validatePlacement({
    slots: allSlots, candidate, config: cfg, availability: await loadAvailability(c, [sj[0].professor_id]), ignoreSlotId: slotId,
  });
  const hard = problems.filter((p) => !p.soft);
  if (hard.length) throw new HttpError(409, hard[0].message, { code: hard[0].code, details: hard });
  const soft = problems.filter((p) => p.soft);
  const proposed = [...allSlots.filter(s=>s.id!==slotId), candidate];
  const warnings = await evaluateWorkload(c, {slots:proposed, affected:[candidate], config:cfg});
  if (warnings.length && !force) throw new HttpError(409, 'Weekly workload exceeds the professor limit' +
    (soft.length ? ' and the professor is outside their availability' : ''), {code:'WORKLOAD_WARNING',details:warnings});
  if (soft.length && !force) throw new HttpError(409, soft[0].message + ' — confirm to override', { code: soft[0].code, details: soft });
  try {
    if (slotId) {
      const { rowCount } = await c.query(
        `UPDATE timetable_slots SET division_id=$2, weekday=$3, period=$4, subject_id=$5, professor_id=$6, room_id=$7, locked=$8, updated_by=$9, updated_at=now() WHERE id=$1`,
        [slotId, divisionId, weekday, period, subjectId, sj[0].professor_id, assignedRoomId, locked, userId]);
      if (!rowCount) throw notFound('Slot not found');
      return { id: slotId };
    }
    const { rows: ins } = await c.query(
      `INSERT INTO timetable_slots (division_id, weekday, period, subject_id, professor_id, room_id, locked, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [divisionId, weekday, period, subjectId, sj[0].professor_id, assignedRoomId, locked, userId]);
    return { id: ins[0].id };
  } catch (e) { throw mapSlotError(e); }
}

export async function moveSlot(c, { slotId, weekday, period, roomId, force, userId }) {
  const { rows } = await c.query('SELECT division_id, subject_id, room_id, locked FROM timetable_slots WHERE id=$1', [slotId]);
  if (!rows[0]) throw notFound('Slot not found');
  return placeSlot(c, { divisionId: rows[0].division_id, weekday, period, subjectId: rows[0].subject_id, roomId: null, locked: rows[0].locked, force, userId, slotId });
}

/* ------------------------------ analysis ---------------------------------- */
async function analysisContext(c, { deptId, semester, professorId = null }) {
  const cfg = await getConfig(c);
  const rooms = await loadRooms(c);
  if (professorId) {
    const slots = await listSlots(c, 't.professor_id=$1', [professorId]);
    const all = await loadAllSlotsForValidation(c);
    const { rows: pr } = await c.query('SELECT id, full_name AS name FROM users WHERE id=$1', [professorId]);
    const divIds = [...new Set(slots.map((s) => s.divisionId))];
    const { rows: dvs } = divIds.length ? await c.query(`SELECT dv.id, dv.name, dv.semester, dp.code AS "deptCode", 0 AS size FROM divisions dv JOIN departments dp ON dp.id=dv.dept_id WHERE dv.id = ANY($1::int[])`, [divIds]) : { rows: [] };
    const { rows: sbs } = await c.query('SELECT id, code, name, credits FROM subjects WHERE id = ANY($1::int[])', [[...new Set(slots.map((x) => x.subjectId))]]);
    const maps = makeMaps(dvs, sbs.map((s) => ({ ...s, credits: Number(s.credits) })), pr);
    return { cfg, rooms, slots: all, scopeSlots: slots, availability: await loadAvailability(c, [professorId]), ...maps, requirements: [] };
  }
  const { divisions, subjects, teacherOf } = await loadClass(c, deptId, semester);
  const slots = await listSlots(c, 't.division_id = ANY($1::int[])', [divisions.map((d) => d.id)]);
  const all = await loadAllSlotsForValidation(c);
  const teachers = divisions.flatMap((d) => subjects.map((s) => teacherOf(s, d.id))).filter(Boolean);
  const profIds = [...new Set(teachers.map((t) => t.professorId))];
  const maps = makeMaps(divisions, subjects.map((s) => ({ ...s, credits: Number(s.credits) })), teachers.map((t) => ({ id: t.professorId, name: t.professorName })));
  const requirements = divisions.flatMap((d) => subjects.filter((s) => teacherOf(s, d.id) && s.weekly > 0).map((s) => ({ divisionId: d.id, subjectId: s.id, weekly: s.weekly })));
  return { cfg, rooms, slots: all, scopeSlots: slots, availability: await loadAvailability(c, profIds.length ? profIds : null), ...maps, requirements };
}

export async function analyzeClass(c, { deptId, semester }) {
  const x = await analysisContext(c, { deptId, semester });
  const scopeIds = new Set(x.scopeSlots.map((s) => s.id));
  // analyse only this class's slots, but let suggested moves see the whole campus (professor/room conflicts)
  const inScope = x.slots.filter((s) => scopeIds.has(s.id));
  const sugg = analyzeTimetable({ slots: inScope, config: x.cfg, availability: x.availability, subjects: x.subjects, professors: x.professors, divisions: x.divisions, requirements: x.requirements, rooms: x.rooms });
  return reFix(sugg, x);
}
export async function analyzeProfessor(c, professorId) {
  const x = await analysisContext(c, { professorId });
  const mine = x.slots.filter((s) => s.professorId === professorId);
  const sugg = analyzeTimetable({ slots: mine, config: x.cfg, availability: x.availability, subjects: x.subjects, professors: x.professors, divisions: x.divisions, rooms: x.rooms, professorId });
  const days = {};
  for (const s of mine) days[s.weekday] = (days[s.weekday] || 0) + 1;
  return { suggestions: sugg.map((x) => ({ ...x, fix: null })), loadByDay: days, totalPeriods: mine.length };
}
// moves proposed while looking at only part of the campus must still respect the full campus
function reFix(sugg, x) {
  return sugg.map((s) => {
    if (!s.fix) return s;
    const slot = x.slots.find((y) => y.id === s.slotId);
    if (!slot) return s;
    const alt = suggestMoves({ slot, slots: x.slots, config: x.cfg, availability: x.availability, rooms: x.rooms, sizeOf: (id) => x.divisions.get(id)?.size || 0, credits: x.subjects.get(slot.subjectId)?.credits, limit: 1 })[0];
    return { ...s, fix: alt ? { slotId: slot.id, weekday: alt.weekday, period: alt.period, roomId: alt.roomId, label: s.fix.label.replace(/Move to .*/, `Move to ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][alt.weekday]} ${alt.start}–${alt.end}`) } : null };
  });
}

export async function alternativesFor(c, slotId) {
  const { rows } = await c.query('SELECT division_id AS "divisionId", subject_id AS "subjectId" FROM timetable_slots WHERE id=$1', [slotId]);
  if (!rows[0]) throw notFound('Slot not found');
  const cfg = await getConfig(c);
  const all = await loadAllSlotsForValidation(c);
  const slot = all.find((s) => s.id === slotId);
  const { rows: sj } = await c.query('SELECT credits FROM subjects WHERE id=$1', [slot.subjectId]);
  return suggestMoves({ slot, slots: all, config: cfg, availability: await loadAvailability(c, [slot.professorId]), rooms: await loadRooms(c), credits: Number(sj[0].credits), limit: 5 });
}

/* ---------------------------- availability -------------------------------- */
export const windowsSchema = z.object({
  windows: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: time, end: time }).strict().refine((w) => w.end > w.start, 'End must be after start')).max(7),
}).strict().superRefine((v, ctx) => { if (new Set(v.windows.map((w) => w.weekday)).size !== v.windows.length) ctx.addIssue({ code: 'custom', message: 'One window per weekday' }); });

const toMap = (windows) => new Map(windows.map((w) => [w.weekday, { startMin: toMin(w.start), endMin: toMin(w.end) }]));

export async function previewAvailability(c, professorId, windows) {
  const cfg = await getConfig(c);
  const all = await loadAllSlotsForValidation(c);
  const current = await loadAvailability(c, [professorId]);
  const { rows: sbs } = await c.query('SELECT id, credits FROM subjects WHERE professor_id=$1', [professorId]);
  const subjects = new Map(sbs.map((s) => [s.id, { credits: Number(s.credits) }]));
  const conflicts = previewAvailabilityImpact({ professorId, proposed: toMap(windows), slots: all, config: cfg, availability: current, rooms: await loadRooms(c), subjects });
  const names = (await c.query(`SELECT dv.id, dp.code || ' S' || dv.semester || '-' || dv.name AS label FROM divisions dv JOIN departments dp ON dp.id=dv.dept_id`)).rows;
  const subjNames = (await c.query('SELECT id, name FROM subjects WHERE professor_id=$1', [professorId])).rows;
  return conflicts.map((x) => ({ ...x, divisionLabel: names.find((n) => n.id === x.divisionId)?.label, subjectName: subjNames.find((n) => n.id === x.subjectId)?.name }));
}

export async function saveAvailability(c, professorId, windows) {
  await c.query('DELETE FROM professor_availability WHERE professor_id=$1', [professorId]);
  if (windows.length) {
    await c.query(
      `INSERT INTO professor_availability (professor_id, weekday, start_time, end_time)
       SELECT $1, w, s::time, e::time FROM unnest($2::int[], $3::text[], $4::text[]) AS t(w, s, e)`,
      [professorId, windows.map((w) => w.weekday), windows.map((w) => w.start), windows.map((w) => w.end)]);
  }
}

/* --------------------------- divisions & students -------------------------- */
export async function autoSplitDivisions(c, { deptId, semester, count, sortBy = 'name' }) {
  // A student's division is permanent: only students who have none yet (new admissions) are placed; nobody is moved.
  const names = Array.from({ length: count }, (_, i) => String.fromCharCode(65 + i));
  const out = await bulkDivisions(c, { deptId, semesters: [semester], names, distribute: 'unassigned', sortBy });
  return { divisions: (await c.query('SELECT count(*)::int n FROM divisions WHERE dept_id=$1 AND semester=$2 AND name = ANY($3::text[])', [deptId, semester, names])).rows[0].n, students: out.assigned };
}

/* ---------------------- who teaches what (set in timetable management) ---------------------- */
/** Matrix for one class: every subject × every division with the effective teacher. */
export async function getAssignments(c, deptId, semester) {
  const { divisions, subjects, teacherOf, over } = await loadClass(c, deptId, semester);
  const allocations = (await c.query(`SELECT a.subject_id, a.division_id, a.professor_id, a.periods
    FROM subject_theory_allocations a JOIN subjects s ON s.id=a.subject_id
    WHERE s.dept_id=$1 AND s.semester=$2 ORDER BY a.professor_id`, [deptId, semester])).rows;
  return {
    divisions: divisions.map((d) => ({ id: d.id, name: d.name, students: d.size, mentorId: d.mentorId ?? null, mentorName: d.mentorName ?? null })),
    subjects: subjects.map((s) => ({
      id: s.id, code: s.code, name: s.name, credits: Number(s.credits), weekly: s.weekly,
      kind: s.kind, groupId: s.groupId, groupName: s.groupName, pickCount: s.pickCount,
      lectureHours: s.lectureHours, labHours: s.labHours, labType: s.labType, batchCount: s.batchCount,
      teachers: divisions.map((d) => { const t = teacherOf(s, d.id); return { divisionId: d.id, professorId: t?.professorId ?? null, professorName: t?.professorName ?? null, overridden: over.has(`${s.id}|${d.id}`), allocations: allocations.filter(a => a.subject_id === s.id && a.division_id === d.id).map(a => ({ professorId: a.professor_id, periods: a.periods })) }; }),
    })),
  };
}

export async function saveTheoryAllocations(c, { deptId, semester, subjectId, divisionId, allocations }) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { subjects, divisions } = await loadClass(c, deptId, semester);
  const subject = subjects.find(s => s.id === subjectId);
  if (!subject || !divisions.some(d => d.id === divisionId)) throw badRequest('Subject and division must belong to this class');
  if (new Set(allocations.map(a => a.professorId)).size !== allocations.length) throw badRequest('Duplicate faculty');
  if (allocations.length && allocations.reduce((n, a) => n + a.periods, 0) !== subject.lectureHours) throw badRequest(`Allocate exactly ${subject.lectureHours} theory periods`);
  const ids = allocations.map(a => a.professorId);
  if (ids.length && (await c.query("SELECT 1 FROM users WHERE id=ANY($1::uuid[]) AND role='professor' AND status='active'", [ids])).rowCount !== ids.length) throw badRequest('Select active faculty');
  await c.query('DELETE FROM subject_theory_allocations WHERE subject_id=$1 AND division_id=$2', [subjectId, divisionId]);
  for (const a of allocations) await c.query('INSERT INTO subject_theory_allocations (subject_id,division_id,professor_id,periods) VALUES ($1,$2,$3,$4)', [subjectId, divisionId, a.professorId, a.periods]);
  await c.query('DELETE FROM timetable_slots WHERE subject_id=$1 AND division_id=$2 AND session_type <> $3', [subjectId, divisionId, 'lab']);
}
export async function listProfessors(c, deptId) {
  const { rows } = await c.query(
    `SELECT u.id, u.full_name AS name, d.code AS "deptCode", pp.weekly_workload_hours AS "weeklyWorkloadHours", (pp.dept_id = $1) AS "sameDept",
       ARRAY(SELECT e.subject_id FROM professor_subject_expertise e WHERE e.professor_id=u.id) AS "expertiseIds",
       ARRAY(SELECT DISTINCT lower(trim(s.name)) FROM subjects s WHERE s.professor_id=u.id OR EXISTS
         (SELECT 1 FROM subject_division_professors a WHERE a.subject_id=s.id AND a.professor_id=u.id)) AS "subjectNames",
       COALESCE((SELECT sum(COALESCE(s.lecture_hours,s.weekly_periods) + COALESCE(s.lab_hours,0) * COALESCE(s.practical_batch_count,1))
         FROM subjects s JOIN divisions dv ON dv.dept_id=s.dept_id AND dv.semester=s.semester
         LEFT JOIN subject_division_professors a ON a.subject_id=s.id AND a.division_id=dv.id
         WHERE COALESCE(a.professor_id,s.professor_id)=u.id),0)::int AS "plannedHours"
      FROM users u JOIN professor_profiles pp ON pp.user_id=u.id JOIN departments d ON d.id=pp.dept_id
      WHERE u.status='active' ORDER BY (pp.dept_id = $1) DESC, d.code, u.full_name`, [deptId]);
  return rows;
}
/** Sets the teacher of (subject, division) cells. professorId null = no explicit teacher (falls back to the subject's legacy default, if any). */
export async function saveAssignments(c, { deptId, semester, assignments, userId }) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { divisions, subjects, teacherOf } = await loadClass(c, deptId, semester);
  const divIds = new Set(divisions.map((d) => d.id)); const subj = new Map(subjects.map((x) => [x.id, x]));
  const keys = assignments.map((a) => `${a.subjectId}|${a.divisionId}`);
  if (new Set(keys).size !== keys.length) throw badRequest('Duplicate subject/division in the request');
  if (assignments.some((a) => !divIds.has(a.divisionId) || !subj.has(a.subjectId))) throw badRequest('Every subject and division must belong to this class');
  const profs = [...new Set(assignments.map((a) => a.professorId).filter(Boolean))];
  if (profs.length && (await c.query("SELECT 1 FROM users WHERE id = ANY($1::uuid[]) AND role='professor' AND status='active'", [profs])).rowCount !== profs.length) throw badRequest('Every teacher must be an active professor');
  let changed = 0;
  for (const a of assignments) {
    const s = subj.get(a.subjectId);
    const before = teacherOf(s, a.divisionId)?.professorId ?? null;
    if (a.professorId) await c.query('INSERT INTO subject_division_professors (subject_id, division_id, professor_id, assigned_by) VALUES ($1,$2,$3,$4) ON CONFLICT (subject_id, division_id) DO UPDATE SET professor_id=EXCLUDED.professor_id, assigned_by=EXCLUDED.assigned_by', [a.subjectId, a.divisionId, a.professorId, userId]);
    else await c.query('DELETE FROM subject_division_professors WHERE subject_id=$1 AND division_id=$2', [a.subjectId, a.divisionId]);
    const after = a.professorId ?? s.professorId ?? null;
    if (before !== after) { changed++; await c.query('DELETE FROM timetable_slots WHERE subject_id=$1 AND division_id=$2', [a.subjectId, a.divisionId]); } // booked against the old teacher
  }
  return { changed };
}

/** SQL ORDER BY for students (u = users, sp = student_profiles). Names are "First [Middle] Surname" — surname is the last word. */
export const SORTS = { name: 'first name, then surname', surname: 'surname, then first name', enrollment: 'enrollment number' };
export function studentOrder(sortBy = 'name') {
  const first = "lower(split_part(btrim(u.full_name), ' ', 1))";
  const last = "lower(regexp_replace(btrim(u.full_name), '^.*\\s', ''))";
  const tie = 'sp.enrollment_no';
  return { name: `${first}, ${last}, ${tie}`, surname: `${last}, ${first}, ${tie}`, enrollment: tie }[sortBy] || `${first}, ${last}, ${tie}`;
}

/**
 * Create several divisions (A, B, C …) for a department — for chosen semesters or all of them.
 * distribute: 'none' (just create) | 'unassigned' (spread students who have no division evenly over the divisions).
 * Divisions are permanent, so students who already have one are never moved.
 */
export async function bulkDivisions(c, { deptId, semesters, names, distribute = 'none', sortBy = 'name' }) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  if (!(await c.query('SELECT 1 FROM departments WHERE id=$1', [deptId])).rowCount) throw badRequest('Unknown department');
  let sems = semesters;
  if (!sems?.length) {
    sems = (await c.query('SELECT DISTINCT semester FROM (SELECT semester FROM subjects WHERE dept_id=$1 AND archived_at IS NULL AND (lecture_hours > 0 OR lab_hours > 0) UNION SELECT semester FROM student_profiles WHERE dept_id=$1) x ORDER BY 1', [deptId])).rows.map((x) => x.semester);
    if (!sems.length) throw badRequest('This department has no subjects or students yet');
  }
  const summary = [];
  for (const semester of sems) {
    const ins = await c.query('INSERT INTO divisions (dept_id, semester, name) SELECT $1, $2, n FROM unnest($3::text[]) n ON CONFLICT DO NOTHING RETURNING id', [deptId, semester, names]);
    let assigned = 0;
    if (distribute !== 'none') {
      const divs = (await c.query('SELECT id, name FROM divisions WHERE dept_id=$1 AND semester=$2 ORDER BY name', [deptId, semester])).rows;
      const studs = (await c.query(`SELECT sp.user_id, sp.division_id FROM student_profiles sp JOIN users u ON u.id=sp.user_id WHERE sp.dept_id=$1 AND sp.semester=$2 AND u.status <> 'suspended' ORDER BY ${studentOrder(sortBy)}`, [deptId, semester])).rows;
      const ids = []; const target = [];
      {
        // 1) decide how many of the unassigned go to each division so the sizes come out as even as possible,
        // 2) hand the sorted students out in contiguous blocks in division order (A gets the first block, B the next …)
        const count = new Map(divs.map((d) => [d.id, 0])); studs.forEach((x) => { if (x.division_id && count.has(x.division_id)) count.set(x.division_id, count.get(x.division_id) + 1); });
        const free = studs.filter((y) => !y.division_id || !count.has(y.division_id));
        const quota = new Map(divs.map((d) => [d.id, 0]));
        for (let i = 0; i < free.length; i++) {
          const [id] = divs.map((d) => [d.id, count.get(d.id) + quota.get(d.id)]).sort((x, y) => x[1] - y[1] || x[0] - y[0])[0];
          quota.set(id, quota.get(id) + 1);
        }
        let next = 0;
        for (const d of divs) for (let k = 0; k < quota.get(d.id); k++) { ids.push(free[next++].user_id); target.push(d.id); }
      }
      if (ids.length) await c.query('UPDATE student_profiles sp SET division_id = t.d FROM unnest($1::uuid[], $2::int[]) AS t(u, d) WHERE sp.user_id = t.u', [ids, target]);
      assigned = ids.length;
    }
    summary.push({ semester, created: ins.rowCount, assigned });
  }
  return { classes: summary, created: summary.reduce((a, x) => a + x.created, 0), assigned: summary.reduce((a, x) => a + x.assigned, 0) };
}

/* --------------------------- personal timetables --------------------------- */
export async function studentTimetable(c, studentId) {
  const { rows } = await c.query(
    `SELECT sp.division_id, dv.name, dp.code AS dept, sp.semester, fr.name AS fixed_classroom FROM student_profiles sp
       LEFT JOIN divisions dv ON dv.id=sp.division_id LEFT JOIN rooms fr ON fr.id=dv.fixed_classroom_id LEFT JOIN departments dp ON dp.id=sp.dept_id WHERE sp.user_id=$1`, [studentId]);
  const me = rows[0];
  const cfg = await getConfig(c);
  const base = { config: cfg, periods: buildPeriods(cfg) };
  if (!me?.division_id) return { ...base, division: null, slots: [] };
  const slots = await listSlots(c, 't.division_id=$1', [me.division_id]);
  const activities=(await c.query(`SELECT id,name FROM subjects WHERE dept_id=(SELECT dept_id FROM divisions WHERE id=$1)
    AND semester=$2 AND archived_at IS NULL AND timetable_exempt ORDER BY code`,[me.division_id,me.semester])).rows;
  const memberships = (await c.query(`SELECT b.id FROM practical_batch_students m
    JOIN practical_batches b ON b.id=m.batch_id WHERE m.student_id=$1 AND (b.division_id=$2 OR b.division_id IS NULL)`, [studentId,me.division_id])).rows;
  const registered = new Set((await c.query("SELECT subject_id FROM registrations WHERE student_id=$1 AND status='registered'", [studentId])).rows.map(r=>r.subject_id));
  const myBatches = new Set(memberships.map(b=>b.id));
  const visible = slots.filter(s=>(s.subjectKind !== 'elective' || registered.has(s.subjectId)) &&
    (s.sessionType !== 'lab' || (s.batchId != null && myBatches.has(s.batchId)))).map(s=>({
    ...s, isMyBatch: s.sessionType === 'lab' && myBatches.has(s.batchId)
  }));
  return { ...base, activities, hasPublishedTimetable:slots.length>0, division: { id: me.division_id, name: me.name, fixedClassroomName: me.fixed_classroom, label: `${me.dept} S${me.semester}-${me.name}` }, slots: visible };
}
export async function professorTimetable(c, professorId) {
  const cfg = await getConfig(c);
  const slots = await listSlots(c, 't.professor_id=$1', [professorId]);
  const { rows } = await c.query('SELECT weekly_workload_hours FROM professor_profiles WHERE user_id=$1', [professorId]);
  const fixedClassrooms = (await c.query(`SELECT DISTINCT dv.id, dv.name, dv.semester, dp.code AS "deptCode", fr.name AS "roomName"
    FROM divisions dv JOIN departments dp ON dp.id=dv.dept_id LEFT JOIN rooms fr ON fr.id=dv.fixed_classroom_id
    WHERE dv.mentor_id=$1 OR EXISTS (
      SELECT 1 FROM subjects s WHERE s.dept_id=dv.dept_id AND s.semester=dv.semester AND (
      EXISTS (SELECT 1 FROM subject_division_professors a WHERE a.subject_id=s.id AND a.division_id=dv.id AND a.professor_id=$1)
      OR (s.professor_id=$1 AND NOT EXISTS (SELECT 1 FROM subject_division_professors a WHERE a.subject_id=s.id AND a.division_id=dv.id))
      )
    ) ORDER BY dp.code,dv.semester,dv.name`, [professorId])).rows;
  return { config: cfg, periods: buildPeriods(cfg), slots, fixedClassrooms,
    workload: weeklyWorkload(slots, professorId, rows[0]?.weekly_workload_hours ?? 18) };
}
