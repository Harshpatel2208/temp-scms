import { createHash } from 'node:crypto';
import { z } from 'zod';
import { loadInput } from './adapter.ts';
import type { Assignment, Input, Result } from './contracts.ts';
import { solve, publishGuard } from './solver.ts';
// @ts-ignore Existing JavaScript HTTP helpers.
import { conflict, badRequest } from '../utils.js';

type Client = Parameters<typeof loadInput>[0];
type Data = Awaited<ReturnType<typeof loadInput>>;
const ids = z.array(z.number().int().positive()).min(1);
export const policySchema = z
  .array(
    z
      .object({
        subjectId: z.number().int().positive(),
        divisionIds: ids,
        qualifiedFacultyIds: z.array(z.string().uuid()).min(1).max(500).optional(),
        coTeachingFor: z.enum(['theory', 'lab']).optional(),
        coTeachers: z
          .array(z.string().uuid())
          .max(10)
          .refine((a) => new Set(a).size === a.length)
          .optional(),
        activityPeriods: z.number().int().min(1).max(34).optional(),
      })
      .strict(),
  )
  .max(2000);
const stamp = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 32);
function expand(a: Assignment, data: Data) {
  const s = data.subjects.find((x) => x.id === a.subjectId);
  return a.divisionIds.flatMap((divisionId) =>
    Array.from({ length: a.kind === 'lab' ? 2 : 1 }, (_, i) => ({
      offeringId: a.id,
      divisionId,
      divisionName: data.divisions.find((d) => d.id === divisionId).name,
      subjectId: s.id,
      subjectKind: s.kind,
      subjectCode: s.code,
      subjectName: s.name,
      groupId: s.group_id,
      electiveGroupId: s.group_id,
      pickCount: s.pick_count,
      groupName: s.group_name,
      professorId: a.facultyIds[0] ?? null,
      facultyIds: a.facultyIds,
      professorName: a.facultyIds.map((id) => data.people.find((p) => p.id === id)?.full_name).join(' + '),
      roomId: a.assignedRoom,
      roomName: data.input.rooms.find((r) => r.id === a.assignedRoom)?.name ?? null,
      weekday: a.weekday,
      period: a.period + i,
      batchKey: a.batchKey,
      batchId: a.batchId,
      sessionType: a.kind === 'lab' ? 'lab' : 'theory',
      activity: a.facultyIds.length ? null : a.kind,
      sessionId: a.kind === 'lab' ? stamp(a.id) : null,
      locked: false,
    })),
  );
}
const grid = (cfg: Input['calendar']) => ({
  ...cfg,
  workingDays: [1, 2, 3, 4, 5, 6],
  periodMinutes: 55,
  periodsPerDay: 6,
  dailyPeriods: { 1: 6, 2: 6, 3: 6, 4: 6, 5: 6, 6: 4 },
});
export async function preview(c: Client, settings: Input['calendar'], options: any) {
  const { deptId, mode, semester, divisionIds, policies = [], seed = 1 } = options;
  if (!Number.isInteger(deptId) || (!['odd', 'even'].includes(mode) && !Number.isInteger(semester)))
    throw badRequest('Invalid schedule scope');
  const data = await loadInput(c, deptId, mode ?? semester, grid(settings), policies, divisionIds);
  if ((!mode && !data.divisions.length) || (divisionIds && divisionIds.length !== data.divisions.length))
    throw badRequest('Check division selection');
  const result = solve(data.input, seed);
  const previews = [...new Set<number>(data.divisions.map((d) => d.semester))].map((sem) => {
    const members = data.divisions.filter((d) => d.semester === sem);
    const scope = members.map((d) => d.id);
    const assignments = result.assignments.filter((a) => a.semester === sem);
    const unassigned = result.unassigned.filter((u) => u.semester === sem);
    const unplaced = unassigned.flatMap((u) =>
      u.divisionIds.map((divisionId) => ({
        ...u,
        divisionId,
        type: u.batchKey ? 'lab' : 'theory',
        missing: u.batchKey ? 2 : 1,
        message: u.suggestedFix,
      })),
    );
    const canPublish = publishGuard(unassigned, scope);
    const slots = assignments.flatMap((a) => expand(a, data)).map((s, draftIndex) => ({ ...s, draftIndex }));
    const locked = data.locked
      .filter((t) => scope.includes(t.division_id))
      .map((t) => ({
        id: t.id,
        locked: true,
        draftIndex: null,
        divisionId: t.division_id,
        subjectId: t.subject_id,
        professorId: t.professor_id,
        roomId: t.room_id,
        weekday: t.weekday,
        period: t.period,
        sessionType: t.session_type,
        batchKey: t.batch_key,
        batchId: t.batch_id,
        sessionId: t.session_id,
      }));
    const rules = policies.filter((p: any) => scope.includes(p.divisionIds[0]));
    return {
      deptId,
      deptCode: members[0].code,
      semester: sem,
      seed,
      committed: false,
      status: unassigned.length ? 'BLOCKED' : 'READY',
      canPublish,
      assignments,
      unassigned,
      substitutions: result.substitutions.filter((s) => assignments.some((a) => a.id === s.id)),
      diagnostics: result.diagnostics,
      report: { ...report(unassigned), policies: rules, divisionIds: scope },
      slots: [...locked, ...slots],
      autoAssignments: [],
      workloadWarnings: [],
      unplaced,
      placed: slots.length,
      kept: locked.length,
    };
  });
  return mode ? { ...result, mode, deptId, seed, previews } : previews[0];
}

function report(issues: Result['unassigned']) {
  const missing = issues.flatMap((i) =>
    i.divisionIds.map((divisionId) => ({ ...i, divisionId, missing: i.batchKey ? 2 : 1 })),
  );
  const quota = (lab: boolean) => {
    const part = missing.filter((i) => Boolean(i.batchKey) === lab);
    return { complete: !part.length, missing: part };
  };
  return {
    canApply: publishGuard(
      issues,
      missing.map((i) => i.divisionId),
    ),
    theory: quota(false),
    practical: quota(true),
    workload: { valid: !issues.some((i) => i.reason === 'FACULTY_WEEKLY_LOAD_EXHAUSTED'), warnings: [] },
    fixedClassrooms: { valid: true, violations: [] },
    laboratoryCapacity: {
      valid: !issues.some((i) => i.batchKey && i.reason === 'NO_ROOM_AVAILABLE'),
      warnings: [],
    },
    conflicts: { professor: [], classroom: [], laboratory: [], batch: [] },
    hardCount: issues.length,
    issues,
  };
}

const signature = (a: Assignment) =>
  JSON.stringify([a.id, a.divisionIds, a.weekday, a.period, a.facultyIds, a.assignedRoom, a.batchId]);
// Replay saved decisions in singleton domains against current CRM data. Never trust
// the submitted canApply flag, totals, eligible pools, lock flags or diagnostics.
export async function publish(c: Client, settings: Input['calendar'], options: any) {
  const { deptId, semester, revision, userId, validateOnly } = options;
  await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
  const saved = (
    await c.query('SELECT revision,payload FROM timetable_drafts WHERE dept_id=$1 AND semester=$2 FOR UPDATE', [
      deptId,
      semester,
    ])
  ).rows[0];
  if (!saved || saved.revision !== revision) throw conflict('Reload the latest draft before publishing.');
  const { payload } = saved;
  const { result, scope, pending, submitted, locked, data } = await replay(c, settings, options, payload);
  const checked = report(result.unassigned);
  const savedIds = new Set(submitted.map((s: any) => s.offeringId));
  const invalid =
    (!submitted.length && !locked.length) ||
    result.assignments.some((a) => !savedIds.has(a.id)) ||
    result.unassigned.some((i) => savedIds.has(i.id) || !payload.unplaced.some((u: any) => u.id === i.id));
  if (validateOnly)
    return {
      report: { ...checked, canApply: checked.canApply && !invalid, quotaMismatch: invalid },
      canPublish: result.canPublish,
      unassigned: result.unassigned,
    };
  if (!result.canPublish) throw conflict('Resolve the faculty or room shortage before publishing.');
  // An invalid edit must never silently drop a submitted row or insert a new one.
  if (invalid) throw conflict('Draft differs from the validated schedule. Review the saved sessions.');
  await c.query(`CREATE TABLE IF NOT EXISTS generator_sessions (
    id bigserial PRIMARY KEY, division_id integer NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
    subject_id integer NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, assignment jsonb NOT NULL, slots jsonb NOT NULL)`);
  await c.query('DELETE FROM generator_sessions WHERE division_id=ANY($1)', [scope]);
  await c.query('DELETE FROM timetable_slots WHERE division_id=ANY($1) AND NOT locked', [scope]);
  for (const a of result.assignments) {
    const rows = expand(a, data);
    for (const d of a.divisionIds.filter((id) => scope.includes(id))) {
      const slots = rows.filter((s) => s.divisionId === d);
      if (a.divisionIds.length > 1 || a.facultyIds.length !== 1) {
        await c.query(
          'INSERT INTO generator_sessions(division_id,subject_id,assignment,slots) VALUES($1,$2,$3,$4)',
          [d, a.subjectId, JSON.stringify(a), JSON.stringify(slots)],
        );
      } else
        for (const s of slots)
          await c.query(
            `INSERT INTO timetable_slots
        (division_id,weekday,period,subject_id,professor_id,room_id,updated_by,session_type,batch_key,session_id,batch_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              d,
              s.weekday,
              s.period,
              s.subjectId,
              s.professorId,
              s.roomId,
              userId,
              s.sessionType,
              s.batchKey,
              s.sessionId,
              s.batchId,
            ],
          );
    }
  }
  const remaining = pending.filter((id) => !scope.includes(id));
  if (remaining.length) {
    payload.report = { ...payload.report, divisionIds: remaining };
    payload.slots = payload.slots.filter((s: any) => remaining.includes(s.divisionId));
    payload.placed = payload.slots.filter((s: any) => !s.locked).length;
    payload.kept = payload.slots.length - payload.placed;
    payload.unplaced = payload.unplaced.filter((s: any) => remaining.includes(s.divisionId));
    await c.query(
      'UPDATE timetable_drafts SET payload=$3,revision=revision+1,updated_at=now(),updated_by=$4 WHERE dept_id=$1 AND semester=$2',
      [deptId, semester, payload, userId],
    );
  } else await c.query('DELETE FROM timetable_drafts WHERE dept_id=$1 AND semester=$2', [deptId, semester]);
  return {
    published: true,
    divisionIds: scope,
    placed: submitted.length,
    kept: locked.length,
    revision: remaining.length ? revision + 1 : null,
  };
}

export async function replay(c: Client, settings: Input['calendar'], options: any, payload: any) {
  const { deptId, semester } = options;
  const policies = policySchema.parse(payload.report?.policies ?? []);
  const data = await loadInput(c, deptId, semester, grid(settings), policies);
  const all = data.divisions.map((d) => d.id);
  const pending: number[] = ids.parse(payload.report?.divisionIds ?? all);
  const scope: number[] = options.divisionIds ?? pending;
  if (
    !scope.length ||
    new Set(scope).size !== scope.length ||
    scope.some((id) => !pending.includes(id) || !all.includes(id))
  )
    throw badRequest('Choose pending divisions of this semester.');
  const input: Input = data.input;
  if (scope.length !== all.length) {
    input.fixed = (await loadInput(c, deptId, semester, grid(settings), [], scope)).input.fixed;
  }
  const raw = payload.slots.filter((s: any) => scope.includes(s.divisionId));
  const locked = data.locked.filter((t) => scope.includes(t.division_id));
  if (
    locked.length !== raw.filter((s: any) => s.locked).length ||
    locked.some(
      (t) =>
        !raw.some(
          (s: any) =>
            s.locked &&
            s.id === t.id &&
            s.subjectId === t.subject_id &&
            s.professorId === t.professor_id &&
            s.divisionId === t.division_id &&
            s.weekday === t.weekday &&
            s.period === t.period &&
            s.roomId === t.room_id &&
            s.batchId === t.batch_id,
        ),
    )
  )
    throw conflict('Locked sessions changed. Regenerate the preview.');
  const selected = input.offerings.filter((o) => o.divisionIds.some((d) => scope.includes(d)));
  const submitted = raw.filter((s: any) => !s.locked);
  let consumed = 0;
  for (const o of selected) {
    const rows = submitted.filter((s: any) => s.offeringId === o.id).sort((a: any, b: any) => a.period - b.period);
    const first = rows[0];
    if (!first) continue;
    const expected = o.divisionIds.filter((d) => scope.includes(d));
    const length = o.kind === 'lab' ? 2 : 1;
    const team: string[] = first.facultyIds ?? [];
    if (first.period > 6 || first.weekday < 1 || !Array.isArray(team))
      throw conflict('Invalid draft period or team.');
    const taught = o.kind === 'theory' || o.kind === 'lab';
    if (
      rows.length !== expected.length * length ||
      expected.some((d) =>
        Array.from({ length }, (_, i) => i).some(
          (i) =>
            !rows.some(
              (s: any) =>
                s.divisionId === d &&
                s.weekday === first.weekday &&
                s.period === first.period + i &&
                s.subjectId === o.subjectId &&
                s.roomId === first.roomId &&
                s.professorId === (team[0] ?? null) &&
                JSON.stringify(s.facultyIds) === JSON.stringify(team) &&
                s.sessionType === (length === 2 ? 'lab' : 'theory') &&
                (s.batchId ?? null) === (o.batchId ?? null),
            ),
        ),
      ) ||
      (taught
        ? !first.roomId ||
          (o.roomId && first.roomId !== o.roomId) ||
          !o.qualifiedFacultyIds.includes(team[0]) ||
          JSON.stringify(team.slice(1)) !== JSON.stringify(o.coTeachers ?? [])
        : team.length || first.roomId)
    )
      throw conflict('Draft sessions, faculty or rooms changed. Refresh this draft.');
    consumed += rows.length;
    if (o.allowed && !o.allowed.includes(first.weekday * 10 + first.period))
      throw conflict('A locked parallel batch has a different time.');
    o.allowed = [first.weekday * 10 + first.period];
    if (taught) {
      o.qualifiedFacultyIds = [team[0]];
      o.roomId = first.roomId;
    }
    const prior = input.fixed.find((a) => a.id === o.id);
    if (prior) {
      if (
        signature(prior) !==
        signature({
          ...o,
          weekday: first.weekday,
          period: first.period,
          facultyIds: team,
          assignedRoom: first.roomId,
        })
      )
        throw conflict('A published shared session has different details.');
      input.fixed = input.fixed.filter((a) => a !== prior);
    }
  }
  if (consumed !== submitted.length) throw conflict('Unknown draft sessions. Generate a fresh preview.');
  const result = solve({ ...input, offerings: selected });
  return { result, selected, scope, pending, submitted, locked, data };
}
