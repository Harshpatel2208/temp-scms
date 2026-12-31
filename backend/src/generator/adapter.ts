// @ts-ignore Existing JavaScript HTTP helpers.
import { badRequest } from '../utils.js';
import type { Assignment, Calendar, Offering, Input, Room, Faculty } from './contracts.ts';
import { semestersFor } from './contracts.ts';

export interface Policy {
  subjectId: number;
  divisionIds: number[];
  coTeachers?: string[];
  coTeachingFor?: 'theory' | 'lab';
  qualifiedFacultyIds?: string[];
  activityPeriods?: number;
}
type DB = { query: (sql: string, args?: unknown[]) => Promise<{ rows: any[] }> };
export async function loadInput(
  c: DB,
  deptId: number,
  mode: 'odd' | 'even' | number,
  calendar: Calendar,
  policies: Policy[] = [],
  only?: number[],
) {
  const semesters = semestersFor(mode);
  const rows = async (sql: string, args: unknown[] = []) => (await c.query(sql, args)).rows;
  const divisions = await rows(
    `SELECT d.id,d.name,d.semester,d.fixed_classroom_id home,dp.code,
    (SELECT count(*)::int FROM student_profiles p JOIN users u ON p.user_id=u.id WHERE p.division_id=d.id AND u.status='active') size
    FROM divisions d JOIN departments dp ON dp.id=d.dept_id WHERE d.dept_id=$1 AND d.semester=ANY($2)
    AND ($3::int[] IS NULL OR d.id=ANY($3)) ORDER BY d.semester,d.id`,
    [deptId, semesters, only ?? null],
  );
  const ids = divisions.map((d) => d.id);
  const subjects = await rows(
    `SELECT s.*,g.pick_count,g.name group_name FROM subjects s LEFT JOIN elective_groups g ON g.id=s.group_id
    WHERE s.dept_id=$1 AND s.semester=ANY($2) AND s.archived_at IS NULL ORDER BY s.id`,
    [deptId, semesters],
  );
  const people = await rows(
    `SELECT u.id,u.full_name,coalesce(p.weekly_workload_hours,18) AS cap,
    ARRAY(SELECT subject_id FROM professor_subject_expertise WHERE professor_id=u.id) subjects
    FROM users u JOIN professor_profiles p ON u.id=p.user_id WHERE p.dept_id=$1 AND u.role='professor' AND u.status='active' ORDER BY u.id`,
    [deptId],
  );
  const windows = await rows(
    `SELECT professor_id,weekday,extract(epoch from start_time)/60 AS lo,extract(epoch from end_time)/60 AS hi
    FROM professor_availability WHERE professor_id=ANY($1::uuid[])`,
    [people.map((p) => p.id)],
  );
  const cfg = { startTime: '09:00', ...calendar, periodMinutes: 55 };
  const [h, m] = cfg.startTime.split(':').map(Number);
  const faculty: Faculty[] = people.map((p) => {
    const ws = windows.filter((w) => w.professor_id === p.id);
    const available: number[] = [];
    for (const w of ws)
      for (let i = 1; i <= 6; i++) {
        const start =
          h * 60 +
          m +
          (i - 1) * cfg.periodMinutes +
          cfg.breaks.reduce((n, b) => n + (b.afterPeriod < i ? b.minutes : 0), 0);
        if (start >= +w.lo && start + cfg.periodMinutes <= +w.hi) available.push(w.weekday * 10 + i);
      }
    return { id: p.id, limit: p.cap, available: ws.length ? available : undefined };
  });
  const rooms: Room[] =
    await rows(`SELECT id,name,room_type,capacity,ARRAY(SELECT subject_id FROM lab_subjects WHERE room_id=r.id) AS "subjectIds"
    FROM rooms r WHERE is_available ORDER BY capacity,id`);
  const teachers = await rows(
    'SELECT * FROM subject_division_professors WHERE division_id=ANY($1) ORDER BY division_id',
    [ids],
  );
  const splits = await rows(
    'SELECT * FROM subject_theory_allocations WHERE division_id=ANY($1) ORDER BY professor_id',
    [ids],
  );
  const batches = await rows(
    `SELECT b.*, (SELECT count(*)::int FROM practical_batch_students bs
        JOIN student_profiles sp ON sp.user_id=bs.student_id
        JOIN users u ON u.id=sp.user_id AND u.status='active'
        WHERE bs.batch_id=b.id AND sp.division_id=b.division_id) AS strength
      FROM practical_batches b WHERE division_id=ANY($1) OR (division_id IS NULL AND subject_id=ANY($2)) ORDER BY batch_number`,
    [ids, subjects.map((s) => s.id)],
  );
  const reg = await rows(
    `SELECT p.division_id,r.subject_id,count(*)::int n FROM registrations r JOIN student_profiles p ON p.user_id=r.student_id
    JOIN users u ON u.id=p.user_id WHERE r.status='registered' AND u.status='active' AND p.division_id=ANY($1)
    GROUP BY p.division_id,r.subject_id`,
    [ids],
  );
  const stored = await rows(
    `SELECT t.*,s.group_id,g.pick_count FROM timetable_slots t JOIN subjects s ON t.subject_id=s.id
    LEFT JOIN elective_groups g ON g.id=s.group_id WHERE t.locked OR t.division_id<>ALL($1::int[]) ORDER BY t.weekday,t.period,t.id`,
    [ids],
  );
  const locked = stored.filter((s) => ids.includes(s.division_id));
  const fixed: Assignment[] = stored.map((s) => ({
    id: 'stored' + s.id,
    semester: 0,
    divisionIds: [s.division_id],
    subjectId: s.subject_id,
    kind: 'theory',
    strength: 0,
    qualifiedFacultyIds: [],
    facultyIds: [s.professor_id],
    assignedRoom: s.room_id,
    weekday: s.weekday,
    period: s.period,
    batchKey: s.batch_key,
    batchId: s.batch_id,
    electiveGroupId: s.pick_count === 1 ? s.group_id : undefined,
  }));
  const extra = (await rows("SELECT to_regclass('generator_sessions') present"))[0].present
    ? await rows(
        'SELECT assignment FROM generator_sessions WHERE division_id<>ALL($1::int[]) ORDER BY division_id',
        [ids],
      )
    : [];
  const shared = new Map<string, Assignment>();
  for (const { assignment: a } of extra) shared.set(a.id, a);
  fixed.push(...shared.values());
  const offerings: Offering[] = [];
  // A lock on one batch fixes the time of its parallel partners too.
  const pinned = new Map<string, number>();
  function keepPair(block: string, rows: any[], index: number) {
    const pair = rows.slice(index * 2, index * 2 + 2);
    if (!pair.length) return false;
    const [a, b] = pair;
    const start = a.weekday * 10 + a.period;
    if (
      !b ||
      a.weekday !== b.weekday ||
      a.period % 2 !== 1 ||
      b.period !== a.period + 1 ||
      a.session_id !== b.session_id ||
      a.period > (a.weekday === 6 ? 3 : 5) ||
      calendar.breaks.some((x) => x.afterPeriod === a.period && x.minutes > 0) ||
      (pinned.has(block) && pinned.get(block) !== start)
    )
      throw badRequest('Locked practicals must form one synchronized period pair. Review the locked batches.');
    pinned.set(block, start);
    return true;
  }
  const activity = (s: any) =>
    /^(?:(?:major|minor|final year) )?proj(?:ect)?(?: \d+)?$/i.test(s.name.trim())
      ? 'PROJ'
      : (/^(library|seminar)(?: \d+)?$/i.exec(s.name.trim())?.[1].toUpperCase() as
          | 'LIBRARY'
          | 'SEMINAR'
          | undefined);
  for (const p of policies) {
    const s = subjects.find((x) => x.id === p.subjectId);
    if (
      !s ||
      !p.divisionIds.every((id) => divisions.some((d) => d.id === id && d.semester === s.semester)) ||
      (p.divisionIds.length > 1 && s.kind !== 'elective') ||
      [...(p.coTeachers ?? []), ...(p.qualifiedFacultyIds ?? [])].some((id) => !people.some((x) => x.id === id)) ||
      new Set(p.divisionIds).size !== p.divisionIds.length ||
      policies.some(
        (q) => q !== p && q.subjectId === p.subjectId && q.divisionIds.some((id) => p.divisionIds.includes(id)),
      )
    )
      throw badRequest('Invalid or overlapping department offering policy');
  }
  for (const d of divisions) {
    const rounds: Offering[][] = [];
    for (const s of subjects.filter((s) => s.semester === d.semester)) {
      const policy = policies.find((p) => p.subjectId === s.id && p.divisionIds.includes(d.id));
      const elective = s.kind === 'elective';
      const enrolled = (id: number) => reg.find((r) => r.division_id === id && r.subject_id === s.id)?.n;
      const members = (policy?.divisionIds ?? [d.id]).filter(
        (id) =>
          !elective ||
          !s.group_id ||
          enrolled(id) ||
          !reg.some(
            (r) =>
              r.division_id === id && subjects.some((x) => x.id === r.subject_id && x.group_id === s.group_id),
          ),
      );
      if (members[0] !== d.id) continue;
      const strength = members.reduce(
        (n, id) => n + (elective ? (enrolled(id) ?? divisions.find((x) => x.id === id).size) : d.size),
        0,
      );
      const assigned = teachers
        .filter((a) => a.subject_id === s.id && members.includes(a.division_id))
        .map((a) => a.professor_id);
      const split = splits
        .filter((a) => a.subject_id === s.id && members.includes(a.division_id))
        .flatMap((a) => Array(a.periods).fill(a.professor_id));
      const pool =
        policy?.qualifiedFacultyIds ??
        people
          .filter(
            (p) =>
              p.subjects.includes(s.id) ||
              assigned.includes(p.id) ||
              split.includes(p.id) ||
              s.professor_id === p.id,
          )
          .map((p) => p.id);
      const primary = [...assigned, s.professor_id, ...split].find((id) => pool.includes(id));
      const base = {
        semester: d.semester,
        divisionIds: members,
        subjectId: s.id,
        strength,
        preferred: primary,
        qualifiedFacultyIds: pool,
        electiveGroupId: elective && s.pick_count === 1 ? (s.group_id ?? undefined) : undefined,
      };
      const existing = locked.filter((t) => members.includes(t.division_id) && t.subject_id === s.id);
      const key = members.join('+') + '/' + s.id;
      const act = activity(s);
      for (
        let i = existing.filter((t) => t.session_type === 'theory').length;
        i < (act ? (policy?.activityPeriods ?? s.lecture_hours) : s.lecture_hours);
        i++
      )
        offerings.push({
          ...base,
          id: key + '/T' + i,
          kind: act || 'theory',
          coTeachers: policy?.coTeachingFor === 'lab' || act ? undefined : policy?.coTeachers,
          preferred: pool.includes(split[i]) ? split[i] : primary,
          roomId: elective ? undefined : (d.home ?? undefined),
        });
      if (act) continue;
      if (!s.lab_hours) continue;
      const count = elective ? s.practical_batch_count : 3;
      for (let i = 0; i < s.lab_hours / 2; i++) {
        const lab = {
          ...base,
          id: key + '/L' + i,
          kind: 'lab' as const,
          coTeachers: policy?.coTeachingFor === 'theory' ? undefined : policy?.coTeachers,
          labType: s.lab_type,
          strength: Math.ceil(strength / count),
        };
        if (!elective) {
          (rounds[i] ??= []).push(lab);
          continue;
        }
        for (let j = 1; j <= count; j++) {
          const b = batches.find((x) => x.subject_id === s.id && x.division_id == null && x.batch_number === j);
          if (!b) throw badRequest('Missing elective practical batch');
          if (
            keepPair(
              lab.id,
              existing.filter((t) => t.batch_id === b.id),
              i,
            )
          )
            continue;
          offerings.push({
            ...lab,
            id: lab.id + '/' + j,
            batchKey: 'E' + s.id + '-' + j,
            batchId: b.id,
            block: lab.id,
          });
        }
      }
    }
    for (const round of rounds)
      if (round)
        for (let start = 0; start < round.length; start += 3) {
          const group = round.slice(start, start + 3);
          for (let k = 0; k < group.length; k++)
            for (let j = 0; j < 3; j++) {
              const lab = group[(k + j) % group.length];
              const b = batches.find(
                (x) => x.division_id === d.id && x.subject_id == null && x.batch_number === j + 1,
              );
              if (!b) throw badRequest('Missing division practical batch');
              const kept = locked.filter((t) => t.subject_id === lab.subjectId && t.batch_id === b.id);
              if (keepPair(group[0].id + '-' + k, kept, Number(lab.id.split('/L')[1]))) continue;
              offerings.push({
                ...lab,
                strength: b.strength || lab.strength,
                id: lab.id + '/' + j,
                batchKey: '' + d.semester + d.name + (j + 1),
                batchId: b.id,
                block: group[0].id + '-' + k,
              });
            }
        }
  }
  for (const o of offerings) if (o.block && pinned.has(o.block)) o.allowed = [pinned.get(o.block)!];
  return {
    input: { calendar, rooms, faculty, offerings, fixed } satisfies Input,
    divisions,
    subjects,
    people,
    locked,
  };
}
