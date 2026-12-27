// A group with one choice represents mutually exclusive alternatives.
export function alternative(a, b, lessonFor) {
  if (a.divisionId !== b.divisionId || a.subjectId === b.subjectId) return false;
  const x = lessonFor(a.divisionId, a.subjectId);
  const y = lessonFor(b.divisionId, b.subjectId);
  return !!(x?.kind === 'elective' && y?.kind === 'elective' &&
    x.groupId != null && x.groupId === y.groupId && x.pickCount === 1 && y.pickCount === 1);
}

export function lessonLookup(lessons) {
  const map = new Map(lessons.map(l => [`${l.divisionId}|${l.subjectId}`, l]));
  return (d, s) => map.get(`${d}|${s}`);
}

export function divisionConflict(a, b, lookup) {
  if (a.divisionId !== b.divisionId || alternative(a,b,lookup)) return false;
  if (a.sessionType !== 'lab' || b.sessionType !== 'lab' || a.batchKey === b.batchKey) return true;
  return a.subjectId !== b.subjectId &&
    (lookup(a.divisionId,a.subjectId)?.groupId != null || lookup(b.divisionId,b.subjectId)?.groupId != null);
}
