import { workloadWarnings } from '../lib/timetableHours.js';
import { availabilityFromRows, buildPeriods, isAvailable } from '../lib/timetable.js';

/** Evaluate workload against the complete proposed timetable, including other divisions. */
export async function evaluateWorkload(c, { slots, affected, config }) {
  const teachers = (await c.query(`SELECT u.id, u.full_name AS name, u.status='active' AS active, COALESCE(p.weekly_workload_hours,18) AS "limit",
    ARRAY(SELECT DISTINCT subject_id FROM (
      SELECT id AS subject_id FROM subjects WHERE professor_id=u.id
      UNION SELECT subject_id FROM subject_division_professors WHERE professor_id=u.id
    ) t) AS "subjectIds" FROM users u LEFT JOIN professor_profiles p ON p.user_id=u.id
    WHERE u.role='professor'`)).rows;
  const windows = (await c.query(`SELECT professor_id AS "professorId", weekday,
    to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM professor_availability`)).rows;
  const availability = availabilityFromRows(windows);
  const periods = buildPeriods(config);
  return workloadWarnings({ slots, affected, teachers,
    availabilityAllows: (id, day, period) => !!periods[period-1] && isAvailable(availability,id,day,periods[period-1]) });
}
