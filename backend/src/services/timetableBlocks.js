import { randomUUID } from 'node:crypto';
import { checkBlock } from '../lib/timetableBlocks.js';
import { divisionConflict, lessonLookup } from '../lib/electiveScheduling.js';
import { getConfig } from './timetableService.js';
import { HttpError, badRequest, conflict, notFound } from '../utils.js';
import { weeklyWorkload } from '../lib/timetableHours.js';
import { availabilityFromRows, buildPeriods, isAvailable } from '../lib/timetable.js';
import { evaluateWorkload } from './workloadService.js';

const select = `SELECT id, division_id AS "divisionId", weekday, period, subject_id AS "subjectId",
  professor_id AS "professorId", room_id AS "roomId", session_type AS "sessionType",
  batch_key AS "batchKey", batch_id AS "batchId", session_id AS "sessionId", locked FROM timetable_slots`;

async function snapshot(c, id) {
  const { rows } = await c.query(select);
  const slot = rows.find(s => s.id === id);
  if (!slot) throw notFound('Block not found');
  const group = slot.sessionId ? rows.filter(s => s.sessionId === slot.sessionId) : [slot];
  return { slot, group, rows };
}

async function validate(c, block, rows, config) {
  let batchId=null;
  const { rows: subjects } = await c.query(`SELECT s.*, dv.dept_id AS division_dept, dv.semester AS division_sem, dv.name AS division_name
    FROM subjects s JOIN divisions dv ON dv.id=$2 WHERE s.id=$1`, [block.subjectId, block.divisionId]);
  const subject = subjects[0];
  if (!subject || subject.dept_id !== subject.division_dept || subject.semester !== subject.division_sem)
    throw badRequest('Subject does not belong to this division');
  if (subject.timetable_exempt) throw badRequest('This subject does not have timetable sessions');
  if (block.sessionType === 'lab' && !subject.lab_hours) throw badRequest('This subject has no practical hours');
  if (block.sessionType === 'lab') {
    const batches = (await c.query(subject.kind === 'elective'
      ? 'SELECT id,batch_number FROM practical_batches WHERE subject_id=$1 AND division_id IS NULL'
      : 'SELECT id,batch_number FROM practical_batches WHERE subject_id IS NULL AND division_id=$1',
    [subject.kind === 'elective' ? subject.id : block.divisionId])).rows;
    const validKeys = new Set(batches.map((b) => subject.kind === 'elective'
      ? `E${subject.id}-${b.batch_number}` : `${subject.semester}${subject.division_name}${b.batch_number}`));
    if (!validKeys.has(block.batchKey)) throw badRequest('Choose a configured practical batch for this subject and division');
    batchId=batches.find(b=>(subject.kind==='elective' ? `E${subject.id}-${b.batch_number}` : `${subject.semester}${subject.division_name}${b.batch_number}`)===block.batchKey)?.id ?? null;
  }
  const teacher = await c.query(`SELECT 1 FROM users u JOIN professor_profiles p ON p.user_id=u.id
    WHERE u.id=$1 AND u.role='professor' AND u.status='active' AND p.dept_id=$5 AND
    (u.id=COALESCE((SELECT professor_id FROM subject_division_professors WHERE subject_id=$3 AND division_id=$4),$2::uuid)
      OR ($6='theory' AND EXISTS (SELECT 1 FROM subject_theory_allocations WHERE subject_id=$3 AND division_id=$4 AND professor_id=u.id)))`,
    [block.professorId, subject.professor_id, block.subjectId, block.divisionId,subject.dept_id,block.sessionType]);
  if (!teacher.rowCount) throw badRequest('Choose a professor who teaches this subject');
  const room = (await c.query('SELECT * FROM rooms WHERE id=$1', [block.roomId])).rows[0];
  if (block.roomId && !room) throw badRequest('Room not found');
  if (room && !room.is_available) throw badRequest('This room is unavailable');
  if (room && (block.sessionType==='lab') === (room.room_type==='CLASSROOM'))
    throw badRequest('Choose a room of the appropriate type.');
  if (block.roomId && rows.some(s=>s.roomId===block.roomId && s.weekday===block.weekday && s.period>=block.period && s.period<block.period+(block.sessionType==='lab'?2:1))) throw conflict('This room is already booked', 'ROOM_BUSY');
  if (block.sessionType === 'lab' && room) {
    const mappings = (await c.query('SELECT subject_id FROM lab_subjects WHERE room_id=$1', [room.id])).rows;
    if ((subject.lab_type && room.room_type !== subject.lab_type) || (mappings.length && !mappings.some(x => x.subject_id === block.subjectId)))
      throw badRequest('This lab is incompatible with the subject');
  }
  const limit = (await c.query('SELECT weekly_workload_hours FROM professor_profiles WHERE user_id=$1', [block.professorId])).rows[0]?.weekly_workload_hours ?? 18;
  const count = block.sessionType === 'lab' ? (await c.query(subject.kind === 'elective'
    ? "SELECT count(*)::int n FROM registrations WHERE subject_id=$1 AND status='registered'"
    : 'SELECT count(*)::int n FROM student_profiles WHERE division_id=$1', [subject.kind === 'elective' ? block.subjectId : block.divisionId])).rows[0].n : 0;
  const batches = subject.kind === 'elective' ? subject.practical_batch_count : 3;
  const batchSize = Math.ceil(count / batches);
  const groupSubjects = (await c.query(`SELECT s.id, s.kind, s.group_id AS "groupId", g.pick_count AS "pickCount"
    FROM subjects s LEFT JOIN elective_groups g ON g.id=s.group_id WHERE s.dept_id=$1 AND s.semester=$2`,
    [subject.dept_id,subject.semester])).rows;
  const lookup = lessonLookup(groupSubjects.map(s=>({...s,subjectId:s.id,divisionId:block.divisionId})));
  const result = checkBlock({ block, slots: rows, config, room, batchSize, limit, ignoreRooms: true,
    divisionOverlap:(a,b)=>divisionConflict(a,b,lookup) });
  if (result.warnings.some(w=>w.code==='WORKLOAD')) {
    const sessionId = block.sessionType === 'lab' ? (block.sessionId || 'proposed-block') : null;
    const proposed = result.occupied.map(period=>({...block,sessionId,period}));
    const warnings = await evaluateWorkload(c, {slots:[...rows,...proposed], affected:[proposed[0]], config});
    const warning = warnings.find(w=>w.professorId===block.professorId);
    if (warning) result.warnings = result.warnings.map(w=>w.code==='WORKLOAD'
      ? {...w, assigned:warning.assigned, limit:warning.limit, replacements:warning.sessions[0]?.replacements || []} : w);
  }
  return {...result,batchId};
}

function enforce(result, acknowledge) {
  if (result.hard.length) throw new HttpError(409, result.hard[0], { code: 'BLOCK_CONFLICT', details: result.hard });
  if (result.warnings.length && !acknowledge) throw new HttpError(409, 'Confirm timetable warnings to continue', { code: 'BLOCK_WARNINGS', details: result.warnings });
}

async function insertBlock(c, block, original, userId) {
  const duration = block.sessionType === 'lab' ? 2 : 1;
  const sessionId = duration === 2 ? (original[0]?.sessionId || randomUUID()) : null;
  for (let i = 0; i < duration; i++) {
    try { await c.query(`INSERT INTO timetable_slots
      (id,division_id,weekday,period,subject_id,professor_id,room_id,session_type,batch_key,session_id,locked,updated_by,batch_id)
      VALUES (COALESCE($1::bigint,nextval(pg_get_serial_sequence('timetable_slots','id'))),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [original[i]?.id ?? null, block.divisionId, block.weekday, block.period + i, block.subjectId, block.professorId,
       block.roomId ?? null, block.sessionType, block.sessionType === 'lab' ? block.batchKey : null, sessionId, block.locked, userId,
       block.sessionType==='lab' ? block.batchId : null]);
    } catch (error) {
      if (error.constraint === 'slots_batch_identity' || error.constraint === 'slots_batch_id_shape') throw conflict('That practical batch does not match the selected division or subject', 'BATCH_NOT_CONFIGURED');
      if (error.code === '23505' && error.constraint === 'slots_batch_overlap') throw conflict('That practical batch or subject is already scheduled at this time', 'BATCH_BUSY');
      if (error.code === '23505' && error.constraint === 'slots_professor_uq') throw conflict('That professor is already teaching another class or batch at this time', 'PROFESSOR_BUSY');
      if (error.code === '23505' && error.constraint === 'slots_room_uq') throw conflict('That room is already assigned to another class or lab at this time', 'ROOM_BUSY');
      if (error.code === '23505' && error.constraint === 'slots_division_uq') throw conflict('This division already has a session in that period', 'DIVISION_BUSY');
      throw error;
    }
  }
  return { ...block, sessionId };
}

export async function editBlock(c, id, changes, userId) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { slot, group, rows } = await snapshot(c, id);
  if (group.some(s=>s.locked)) throw conflict('Unlock this session before editing it.');
  const first = [...group].sort((a,b)=>a.period-b.period)[0];
  const block = { ...first, ...changes };
  const rest = rows.filter(s => !group.some(g => g.id === s.id));
  const result = await validate(c, block, rest, await getConfig(c));
  enforce(result, changes.acknowledge);
  block.batchId=result.batchId;
  await c.query('DELETE FROM timetable_slots WHERE id=ANY($1::bigint[])', [group.map(s => s.id)]);
  await insertBlock(c, block, group.sort((a,b) => a.period-b.period), userId);
  return { id, warnings: result.warnings, workload: result.load };
}

export async function movePractical(c, id, changes, userId) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { slot } = await snapshot(c, id);
  if (slot.sessionType !== 'lab') return null;
  return editBlock(c, id, {
    weekday: changes.weekday, period: changes.period,
    ...(changes.roomId != null ? { roomId: changes.roomId } : {}),
    acknowledge: !!changes.force
  }, userId);
}

export async function swapBlocks(c, firstId, secondId, userId, acknowledge = false) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const a = await snapshot(c, firstId), b = await snapshot(c, secondId);
  if ([...a.group,...b.group].some(s=>s.locked)) throw conflict('Unlock both sessions before swapping them.');
  if (a.group.some(s => b.group.some(t => t.id === s.id))) throw badRequest('Choose two different blocks');
  if (a.slot.divisionId !== b.slot.divisionId) throw badRequest('Choose blocks in the same division');
  const ids = [...a.group, ...b.group].map(s => s.id);
  const rest = a.rows.filter(s => !ids.includes(s.id));
  const one = { ...[...a.group].sort((x,y)=>x.period-y.period)[0], weekday: b.slot.weekday, period: Math.min(...b.group.map(s => s.period)) };
  const two = { ...[...b.group].sort((x,y)=>x.period-y.period)[0], weekday: a.slot.weekday, period: Math.min(...a.group.map(s => s.period)) };
  const config = await getConfig(c);
  const r1 = await validate(c, one, rest, config);
  enforce(r1, acknowledge);
  one.batchId=r1.batchId;
  const r2 = await validate(c, two, [...rest, ...r1.occupied.map(period => ({ ...one, period }))], config);
  enforce(r2, acknowledge);
  two.batchId=r2.batchId;
  await c.query('DELETE FROM timetable_slots WHERE id=ANY($1::bigint[])', [ids]);
  await insertBlock(c, one, a.group.sort((x,y) => x.period-y.period), userId);
  await insertBlock(c, two, b.group.sort((x,y) => x.period-y.period), userId);
  return { ok: true };
}

export async function updateBlockState(c, id, locked) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { group } = await snapshot(c, id);
  if (locked===null && group.some(s=>s.locked)) throw conflict('Unlock this session before removing it.');
  const ids = group.map(s => s.id);
  if (locked === null) await c.query('DELETE FROM timetable_slots WHERE id=ANY($1::bigint[])', [ids]);
  else await c.query('UPDATE timetable_slots SET locked=$2, updated_at=now() WHERE id=ANY($1::bigint[])', [ids, locked]);
  return { ok: true };
}

export async function blockOptions(c, id, { weekday, period, sessionType, subjectId }) {
  const { group, rows } = await snapshot(c, id);
  const rest = rows.filter(s => !group.some(g => g.id === s.id));
  const busy = rest.filter(s => s.weekday === weekday && s.period >= period && s.period < period + (sessionType === 'lab' ? 2 : 1));
  const busyDetails = busy.length ? (await c.query(`SELECT t.id, t.professor_id AS "professorId", t.room_id AS "roomId", d.name AS "divisionName",
      d.semester, dp.code AS "deptCode", s.code AS "subjectCode", t.session_type AS "sessionType", t.batch_key AS "batchKey"
    FROM timetable_slots t JOIN divisions d ON d.id=t.division_id JOIN departments dp ON dp.id=d.dept_id JOIN subjects s ON s.id=t.subject_id
    WHERE t.id=ANY($1::bigint[])`, [busy.map(s=>s.id)])).rows : [];
  const teachers = (await c.query(`SELECT u.id, u.full_name AS name, COALESCE(p.weekly_workload_hours,18) AS "limit"
    FROM users u LEFT JOIN professor_profiles p ON p.user_id=u.id
    WHERE u.role='professor' AND u.status='active' AND p.dept_id=(SELECT dept_id FROM subjects WHERE id=$1) AND
      (u.id=COALESCE((SELECT professor_id FROM subject_division_professors WHERE subject_id=$1 AND division_id=$2),
                     (SELECT professor_id FROM subjects WHERE id=$1))
       OR ($3='theory' AND EXISTS (SELECT 1 FROM subject_theory_allocations a
          WHERE a.subject_id=$1 AND a.division_id=$2 AND a.professor_id=u.id)))
    ORDER BY u.full_name`, [subjectId, group[0].divisionId,sessionType])).rows;
  const meta = (await c.query(`SELECT d.fixed_classroom_id AS "fixedRoomId", s.kind, s.practical_batch_count AS "batchCount",
    CASE WHEN s.kind='elective' THEN (SELECT count(*)::int FROM registrations WHERE subject_id=s.id AND status='registered')
      ELSE (SELECT count(*)::int FROM student_profiles WHERE division_id=d.id) END AS size
    FROM divisions d CROSS JOIN subjects s WHERE d.id=$1 AND s.id=$2`, [group[0].divisionId, subjectId])).rows[0];
  const windows = (await c.query(`SELECT professor_id AS "professorId", weekday,
    to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM professor_availability`)).rows;
  const availability = availabilityFromRows(windows);
  const periods = buildPeriods(await getConfig(c));
  const required = Array.from({length: sessionType === 'lab' ? 2 : 1}, (_,i)=>periods[period+i-1]);
  return {
    fixedRoomId: meta?.fixedRoomId ?? null,
    batchSize: Math.ceil((meta?.size || 0) / (meta?.kind === 'elective' ? meta.batchCount : 3)),
    teachers: teachers.map(t => {
      const clash=busyDetails.find(s=>s.professorId===t.id);
      const unavailable=required.some(p=>!p || !isAvailable(availability,t.id,weekday,p));
      return { ...t, busy: !!clash || unavailable,
        busyLabel:clash ? `${clash.deptCode} Sem ${clash.semester} Div ${clash.divisionName} · ${clash.subjectCode}` : unavailable ? 'Unavailable at this time' : null,
        assigned: weeklyWorkload(rest, t.id, t.limit).assigned };
    }),
    busyRooms: [...new Map(busyDetails.filter(s=>s.roomId).map(s=>[s.roomId,{
      roomId:s.roomId,label:`${s.deptCode} Sem ${s.semester} Div ${s.divisionName} · ${s.subjectCode}${s.sessionType==='lab' && s.batchKey ? ` · ${s.batchKey}` : ''}`
    }])).values()]
  };
}
export async function setLabRoom(c, id, roomId, userId) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const { slot, group, rows } = await snapshot(c, id);
  if (slot.sessionType !== 'lab') throw badRequest('Choose a practical session');
  if (group.some(s=>s.locked)) throw conflict('Unlock this session before changing its lab');
  if (roomId != null) {
    const room = (await c.query('SELECT * FROM rooms WHERE id=$1 AND is_available', [roomId])).rows[0];
    const subject = (await c.query('SELECT lab_type FROM subjects WHERE id=$1', [slot.subjectId])).rows[0];
    const mappings = (await c.query('SELECT subject_id FROM lab_subjects WHERE room_id=$1', [roomId])).rows;
    if (!room || room.room_type==='CLASSROOM' || (subject?.lab_type && room.room_type!==subject.lab_type) ||
      (mappings.length && !mappings.some(x=>x.subject_id===slot.subjectId))) throw badRequest('Choose a compatible available lab');
    if (rows.some(s=>!group.some(g=>g.id===s.id) && s.roomId===roomId && group.some(g=>g.weekday===s.weekday && g.period===s.period)))
      throw conflict('This lab is already booked at that time', 'ROOM_BUSY');
  }
  await c.query('UPDATE timetable_slots SET room_id=$2, updated_by=$3, updated_at=now() WHERE id=ANY($1::bigint[])',
    [group.map(s=>s.id),roomId,userId]);
  return {ok:true};
}
