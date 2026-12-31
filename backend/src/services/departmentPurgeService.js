import { badRequest, notFound, conflict } from '../utils.js';

// Only users whose primary profile belongs to this department are removed.
export async function departmentPurgePreview(c, id) {
  const department=(await c.query('SELECT id,code,name FROM departments WHERE id=$1',[id])).rows[0];
  if (!department) throw notFound();
  const counts=(await c.query(`SELECT
    (SELECT count(*)::int FROM student_profiles WHERE dept_id=$1) AS students,
    (SELECT count(*)::int FROM professor_profiles WHERE dept_id=$1) AS faculty,
    (SELECT count(*)::int FROM lab_assistant_profiles WHERE dept_id=$1) AS assistants,
    (SELECT count(*)::int FROM subjects WHERE dept_id=$1) AS subjects,
    (SELECT count(*)::int FROM divisions WHERE dept_id=$1) AS divisions`,[id])).rows[0];
  return {department,counts};
}

export async function purgeDepartment(c, id, confirmation) {
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  await c.query('SELECT id FROM departments WHERE id=$1 FOR UPDATE',[id]);
  const preview=await departmentPurgePreview(c,id);
  if (confirmation !== preview.department.code) throw badRequest('Type the department code to confirm deletion.');
  const users=(await c.query(`SELECT user_id FROM student_profiles WHERE dept_id=$1
    UNION SELECT user_id FROM professor_profiles WHERE dept_id=$1
    UNION SELECT user_id FROM lab_assistant_profiles WHERE dept_id=$1`,[id])).rows.map(x=>x.user_id);
  // Preserve attendance belonging to other departments. Such a session needs
  // reassignment before its faculty account can be removed.
  const external=await c.query(`SELECT 1 FROM attendance_sessions a JOIN subjects s ON s.id=a.subject_id
    WHERE a.professor_id=ANY($1::uuid[]) AND s.dept_id<>$2 LIMIT 1`,[users,id]);
  if (external.rowCount) throw conflict('Faculty have attendance sessions in another department. Reassign those sessions first.');
  const externalFees=await c.query(`SELECT 1 FROM fee_invoices i JOIN fee_structures f ON f.id=i.structure_id
    WHERE f.dept_id=$1 AND NOT (i.student_id=ANY($2::uuid[])) LIMIT 1`,[id,users]);
  if (externalFees.rowCount) throw conflict('Department fee structures are used by students outside this department.');
  await c.query('DELETE FROM timetable_slots WHERE professor_id=ANY($1::uuid[]) OR subject_id IN (SELECT id FROM subjects WHERE dept_id=$2)',[users,id]);
  await c.query('DELETE FROM substitutions WHERE original_professor_id=ANY($1::uuid[]) OR substitute_professor_id=ANY($1::uuid[])',[users]);
  await c.query('DELETE FROM attendance_sessions WHERE subject_id IN (SELECT id FROM subjects WHERE dept_id=$1)',[id]);
  await c.query('DELETE FROM payslips WHERE professor_id=ANY($1::uuid[])',[users]);
  await c.query('DELETE FROM subjects WHERE dept_id=$1',[id]);
  await c.query('DELETE FROM fee_structures WHERE dept_id=$1',[id]);
  await c.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users]);
  await c.query('DELETE FROM departments WHERE id=$1',[id]);
  return {...preview,deletedUserIds:users};
}
