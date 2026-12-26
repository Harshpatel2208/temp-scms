/** Each stored theory period counts as one hour, each practical session as two. */
export function weeklyWorkload(slots, professorId, limit = 18) {
  const daily = {};
  const seen = new Set();
  for (const slot of slots) {
    if (slot.professorId !== professorId) continue;
    // A lab may occupy two period rows with a shared session ID.
    const key = slot.sessionType === 'lab' && slot.sessionId != null ? `lab:${slot.sessionId}` : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    daily[slot.weekday] = (daily[slot.weekday] || 0) + (slot.sessionType === 'lab' ? 2 : 1);
  }
  const assigned = Object.values(daily).reduce((a, b) => a + b, 0);
  return { assigned, limit, remaining: Math.max(0, limit - assigned), overloaded: assigned > limit, daily };
}

/** Stable balanced partition, retaining every input student exactly once. */
export function balancedBatches(students, count = 3, prefix = '') {
  if (!Number.isInteger(count) || count < 1 || count > 3) throw new RangeError('Batch count must be 1–3');
  const size = Math.floor(students.length / count);
  const remainder = students.length % count;
  let offset = 0;
  return Array.from({ length: count }, (_, i) => {
    const n = size + (i < remainder ? 1 : 0);
    const members = students.slice(offset, offset + n);
    offset += n;
    return { name: `${prefix}${i + 1}`, students: members };
  });
}

export function validateHours(lecture, lab) {
  return Number.isInteger(lecture) && lecture >= 1 && Number.isInteger(lab) && lab >= 0 && lab % 2 === 0;
}

/** Rank only teachers of the subject who are free for every requested period. */
export function replacementTeachers({ candidates, slots, subjectId, weekday, periods, excludeId }) {
  return candidates.filter((c) => c.active !== false && c.id !== excludeId && c.subjectIds.includes(subjectId)
    && !slots.some((s) => s.professorId === c.id && s.weekday === weekday && periods.includes(s.period)))
    .map((c) => {
      const load = weeklyWorkload(slots, c.id, c.limit);
      return { ...c, assigned: load.assigned, remaining: load.remaining, overloaded: load.overloaded };
    })
    .sort((a, b) => a.assigned - b.assigned || String(a.id).localeCompare(String(b.id)));
}

/** Summarize overloads in the affected timetable and rank free replacements per session. */
export function workloadWarnings({ slots, affected, teachers, availabilityAllows = () => true }) {
  const ids = new Set(affected.map(s => s.professorId));
  const warnings = [];
  for (const id of ids) {
    const teacher = teachers.find(t => t.id === id);
    if (!teacher) continue;
    const load = weeklyWorkload(slots, id, teacher.limit);
    if (!load.overloaded) continue;
    const seen = new Set();
    const sessions = affected.filter(s => s.professorId === id).filter(s => {
      const key = s.sessionId || `${s.weekday}|${s.period}|${s.subjectId}`;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).map(s => {
      const start = s.sessionType === 'lab' && s.sessionId
        ? Math.min(...slots.filter(x=>x.sessionId===s.sessionId).map(x=>x.period)) : s.period;
      const periods = s.sessionType === 'lab' ? [start, start + 1] : [start];
      const candidates = teachers.filter(t => periods.every(p => availabilityAllows(t.id, s.weekday, p)));
      return { subjectId: s.subjectId, weekday: s.weekday, period: start,
        replacements: replacementTeachers({ candidates, slots, subjectId: s.subjectId, weekday: s.weekday, periods, excludeId: id }) };
    });
    warnings.push({ professorId: id, name: teacher.name, assigned: load.assigned, limit: load.limit, sessions });
  }
  return warnings;
}
