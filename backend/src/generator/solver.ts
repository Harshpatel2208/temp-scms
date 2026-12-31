import type { Assignment, Input, Offering, Issue, Failure, Result } from './contracts.ts';

const fixes: Record<Failure, string> = {
  NO_ROOM_AVAILABLE: 'Free a compatible room of sufficient capacity or change the room restriction.',
  FACULTY_WEEKLY_LOAD_EXHAUSTED: 'Add eligible faculty, extend availability or free weekly hours.',
  STUDENT_CALENDAR_FULL: 'Review locked periods, batch rotations and required student hours.',
  DEPENDENT_CONFLICT: 'Resolve the conflicting sessions in this run and generate again.',
  SEARCH_LIMIT: 'Retry with a larger search budget or review fixed sessions.',
};
export function publishGuard(issues: Issue[], divisionIds: number[]) {
  return !issues.some(
    (i) =>
      i.divisionIds.some((d) => divisionIds.includes(d)) &&
      (i.reason === 'NO_ROOM_AVAILABLE' || i.reason === 'FACULTY_WEEKLY_LOAD_EXHAUSTED'),
  );
}
const duration = (o: Offering) => (o.kind === 'lab' ? 2 : 1);
const activity = (o: Offering) => o.kind !== 'lab' && o.kind !== 'theory';
const intersects = (a: Offering, b: Offering) => a.divisionIds.some((id) => b.divisionIds.includes(id));
function studentClash(a: Offering, b: Offering) {
  if (a.batchId != null && a.batchId === b.batchId) return true;
  if (!intersects(a, b)) return false;
  if (a.electiveGroupId != null && a.electiveGroupId === b.electiveGroupId && a.subjectId !== b.subjectId)
    return false;
  if (
    a.batchKey &&
    b.batchKey &&
    a.batchKey !== b.batchKey &&
    (a.subjectId === b.subjectId || (a.electiveGroupId == null && b.electiveGroupId == null))
  )
    return false;
  return true;
}
export function solve(input: Input, seed = 1): Result {
  const { calendar, offerings, rooms, fixed } = input;
  const teachers = new Map(input.faculty.map((p) => [p.id, p]));
  const busy: Assignment[][] = Array.from({ length: 70 }, () => []);
  const load = new Map<string, number>();
  const byDivision = new Map<number, Assignment[][]>();
  const add = (a: Assignment, delta: number) => {
    for (const f of a.facultyIds) load.set(f, (load.get(f) || 0) + delta * duration(a));
    for (let i = 0; i < duration(a); i++) {
      const cell = (busy[a.weekday * 10 + a.period + i] ??= []);
      for (const d of a.divisionIds) {
        if (!byDivision.has(d))
          byDivision.set(
            d,
            Array.from({ length: 70 }, () => []),
          );
        const local = (byDivision.get(d)![a.weekday * 10 + a.period + i] ??= []);
        if (delta === 1) local.push(a);
        else local.pop();
      }
      if (delta === 1) cell.push(a);
      else cell.pop();
    }
  };
  for (const a of fixed) add(a, 1);
  const times = calendar.workingDays
    .filter((d) => d >= 1 && d <= 6)
    .flatMap((d) =>
      Array.from(
        { length: Math.min(d === 6 ? 4 : 6, calendar.dailyPeriods?.[d] ?? calendar.periodsPerDay) },
        (_, i) => 10 * d + i + 1,
      ),
    );
  const roomOptions = new Map(
    offerings.map((o) => [
      o,
      activity(o)
        ? [null]
        : rooms
            .filter(
              (r) =>
                r.capacity >= o.strength &&
                (!o.roomId || r.id === o.roomId) &&
                (o.kind === 'lab'
                  ? !!r.room_type &&
                    /(^|_)LAB$/.test(r.room_type) &&
                    (!o.labType || r.room_type === o.labType) &&
                    (!r.subjectIds?.length || r.subjectIds.includes(o.subjectId))
                  : !r.room_type || r.room_type === 'CLASSROOM'),
            )
            .map((r) => r.id),
    ]),
  );
  const blocks = new Map<string, Offering[]>();
  for (const o of offerings) {
    const id = o.block ?? o.id;
    if (!blocks.has(id)) blocks.set(id, []);
    blocks.get(id)!.push(o);
  }
  const domains = [...blocks.values()].map((items) => ({
    items,
    times: times.filter((t) =>
      items.every(
        (o) =>
          (!o.allowed || o.allowed.includes(t)) &&
          (duration(o) === 1 ||
            (t % 2 === 1 &&
              times.includes(t + 1) &&
              !calendar.breaks.some((b) => b.afterPeriod === t % 10 && b.minutes > 0))),
      ),
    ),
  }));
  type Block = (typeof domains)[number];
  const active = new Set(domains);

  const path: Assignment[] = [];
  let nodes = 0,
    cut = false,
    best: Assignment[] = [],
    bestMissing: Issue[] = [];
  const budget = input.maxNodes ?? 12000;
  const limit = () => {
    if (++nodes > budget) cut = true;
    return cut;
  };
  // Augmenting paths prune blocks that cannot get distinct instructors or rooms.
  function distinct<T>(lists: T[][], used: Set<T>) {
    const match = new Map<T, number>();
    function visit(i: number, seen: Set<T>): boolean {
      for (const x of lists[i]) {
        if (used.has(x) || seen.has(x)) continue;
        seen.add(x);
        if (!match.has(x) || visit(match.get(x)!, seen)) {
          match.set(x, i);
          return true;
        }
      }
      return false;
    }
    return lists.every((_, i) => visit(i, new Set()));
  }
  function resources(o: Offering, t: number, probe = false, check = false) {
    const cells = o.kind === 'lab' ? [...busy[t], ...busy[t + 1]] : busy[t];
    const free = (id: string) => {
      const p = teachers.get(id);
      return (
        p &&
        (load.get(id) || 0) + duration(o) <= p.limit &&
        (!p.available || (p.available.includes(t) && (duration(o) === 1 || p.available.includes(t + 1)))) &&
        !cells.some((a) => a.facultyIds.includes(id))
      );
    };
    const co = o.coTeachers ?? [];
    if (probe && !activity(o)) {
      const f = co.every(free) && o.qualifiedFacultyIds.find((id) => !co.includes(id) && free(id));
      const r = roomOptions.get(o)!.find((r) => !cells.some((a) => a.assignedRoom === r));
      return { ids: f ? [[f]] : [], space: r === undefined ? [] : [r] };
    }
    const preferred = check
      ? undefined
      : (o.preferred ?? path.find((a) => a.subjectId === o.subjectId && intersects(a, o))?.facultyIds[0]);
    const ids = activity(o)
      ? [[]]
      : !co.every(free)
        ? []
        : o.qualifiedFacultyIds
            .filter((id) => !co.includes(id) && free(id))
            .sort((a, b) =>
              check
                ? 0
                : Number(b === preferred) - Number(a === preferred) ||
                  (load.get(a) || 0) - (load.get(b) || 0) ||
                  a.localeCompare(b),
            )
            .map((id) => [id, ...co]);
    return {
      ids,
      space: roomOptions.get(o)!.filter((r) => r === null || !cells.some((a) => a.assignedRoom === r)),
    };
  }
  function domain(b: Block, cap = Infinity, studentsOnly = false) {
    let student = false,
      teacher = false,
      space = false;
    let found = 0;
    const values = b.times.filter((t) => {
      if (found > cap) return false;
      for (const o of b.items) {
        for (let i = 0; i < duration(o); i++)
          if (
            (o.batchId != null && busy[t + i].some((a) => a.batchId === o.batchId)) ||
            o.divisionIds.some((d) => byDivision.get(d)?.[t + i].some((a) => studentClash(o, a)))
          )
            return false;
      }
      student = true;
      if (studentsOnly) {
        found++;
        return true;
      }
      const reserved = new Set<string>();
      const teams: string[][] = [],
        spaces: (number | null)[][] = [];
      for (const o of b.items) {
        const { ids, space: options } = resources(o, t, b.items.length === 1, true);
        if (!ids.length) return false;
        for (const f of o.coTeachers ?? []) {
          if (reserved.has(f)) return false;
          reserved.add(f);
        }
        if (!activity(o)) {
          teams.push(ids.map((x) => x[0]));
          spaces.push(options);
        }
      }
      if (!distinct(teams, reserved)) return false;
      teacher = true;
      if (!distinct(spaces, new Set())) return false;
      found++;
      space = true;
      return true;
    });
    const reason: Failure = !student
      ? 'STUDENT_CALENDAR_FULL'
      : !teacher
        ? 'FACULTY_WEEKLY_LOAD_EXHAUSTED'
        : !space
          ? 'NO_ROOM_AVAILABLE'
          : 'STUDENT_CALENDAR_FULL';
    return { values, reason };
  }
  const issues = (items: Offering[], reason: Failure) =>
    items.map(({ id, semester, divisionIds, batchKey, batchId, subjectId, qualifiedFacultyIds }) => ({
      batchId,
      id,
      semester,
      divisionIds,
      batchKey,
      subjectId,
      reason,
      suggestedFix:
        reason === 'FACULTY_WEEKLY_LOAD_EXHAUSTED' && !qualifiedFacultyIds.length
          ? 'No eligible instructor is configured. Assign a qualified faculty member in this department.'
          : fixes[reason],
    }));
  // Dynamic MRV over time domains, then branch on every feasible team and room.
  // A failed downstream domain backtracks through earlier semesters too.
  const missing: Issue[] = [];
  function search(): boolean {
    if (path.length > best.length) {
      best = path.slice();
      bestMissing = missing.slice();
    }
    if (!active.size) return true;
    if (limit()) return false;
    let chosen!: Block, options: number[] | undefined;
    for (const b of active) {
      const { values } = domain(b, options?.length, true);
      if (!values.length) return false;
      if (
        !options ||
        values.length < options.length ||
        (values.length === options.length && b.items.length > chosen.items.length)
      ) {
        chosen = b;
        options = values;
      }
    }
    options = domain(chosen).values;
    if (!options.length) return false;
    active.delete(chosen);
    const rank = (t: number) => {
      let score = seed === 1 ? t % 10 :
        (Math.floor(t / 10) + seed - 2) % 6 + ((t % 10 + Math.floor(seed / 6)) % 6) / 6;
      for (const o of chosen.items) {
        if (o.electiveGroupId && busy[t].some((a) => a.electiveGroupId === o.electiveGroupId && intersects(o, a)))
          score -= 100;
        if (o.preferred && resources(o, t).ids[0]?.[0] !== o.preferred) score += 50;
        if (
          o.kind === 'lab' &&
          path.some((a) => a.kind === 'lab' && intersects(o, a) && a.weekday === Math.floor(t / 10))
        )
          score += 30;
        if (path.some((a) => a.subjectId === o.subjectId && intersects(o, a) && a.weekday === Math.floor(t / 10)))
          score += 20;
      }
      return score;
    };
    function assign(i: number, t: number): boolean {
      if (i === chosen.items.length) return search();
      const o = chosen.items[i],
        { ids, space } = resources(o, t);
      if (busy[t].some((a) => studentClash(o, a))) return false;
      for (const facultyIds of ids)
        for (const assignedRoom of space) {
          if (limit()) return false;
          const a = { ...o, weekday: Math.floor(t / 10), period: t % 10, facultyIds, assignedRoom };
          add(a, 1);
          path.push(a);
          if (assign(i + 1, t)) return true;
          path.pop();
          add(a, -1);
          if (cut) return false;
        }
      return false;
    }
    for (const t of options!
      .map((t) => ({ t, s: rank(t) }))
      .sort((a, b) => a.s - b.s)
      .map((x) => x.t)) {
      if (assign(0, t)) return true;
      if (cut) break;
    }
    active.add(chosen);
    return false;
  }
  for (const b of active) {
    const { values, reason } = domain(b);
    if (values.length) b.times = values;
    else {
      missing.push(...issues(b.items, reason));
      active.delete(b);
    }
  }
  const complete = search();
  const assignments = complete ? path : best;
  const unassigned = complete || !best.length ? missing : bestMissing;
  if (!complete) {
    for (const a of assignments) add(a, 1);
    for (const b of domains)
      if (!assignments.some((a) => a.id === b.items[0].id) && !unassigned.some((u) => u.id === b.items[0].id)) {
        const d = domain(b);
        unassigned.push(
          ...issues(b.items, cut ? 'SEARCH_LIMIT' : d.values.length ? 'DEPENDENT_CONFLICT' : d.reason),
        );
      }
  }
  const relaxedElectives = assignments
    .filter(
      (a) =>
        a.electiveGroupId &&
        assignments.some(
          (b) =>
            intersects(a, b) &&
            b.electiveGroupId === a.electiveGroupId &&
            b.subjectId !== a.subjectId &&
            b.kind === a.kind &&
            !assignments.some(
              (x) =>
                x.subjectId === b.subjectId &&
                intersects(x, a) &&
                x.weekday === a.weekday &&
                x.period === a.period &&
                x.kind === a.kind,
            ),
        ),
    )
    .map((a) => a.id);
  return {
    status: unassigned.length ? 'BLOCKED' : 'READY',
    canPublish: publishGuard(
      unassigned,
      offerings.flatMap((o) => o.divisionIds),
    ),
    assignments,
    substitutions: assignments
      .filter((a) => a.preferred && a.facultyIds.length && a.preferred !== a.facultyIds[0])
      .map((a) => ({ id: a.id, from: a.preferred!, to: a.facultyIds[0] })),
    unassigned,
    diagnostics: { nodes, relaxedElectives, exhausted: cut },
  };
}
