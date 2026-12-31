export function assignUnallocatedFaculty({ demands, candidates, fixedLoads = new Map() }) {
  const loads = new Map(fixedLoads);
  const groupTeachers = new Map();
  const effective = new Map(demands.map(d=>[d.subjectId+'|'+d.divisionId,d.professorId || null]));
  const groupKey = d => d.groupId != null && d.pickCount === 1 ? d.divisionId+'|'+d.groupId : null;
  const add = (id, hours) => loads.set(id, (loads.get(id) || 0) + hours);
  const rankForSubject = subjectId => (a, b) =>
    (loads.get(a.id) || 0) - (loads.get(b.id) || 0) ||
    Number((b.expertiseIds || []).includes(subjectId)) - Number((a.expertiseIds || []).includes(subjectId)) ||
    a.id.localeCompare(b.id);
  for (const d of demands) {
    if (!d.professorId) continue;
    add(d.professorId,d.hours);
    const key=groupKey(d);
    if (key) {
      if (!groupTeachers.has(key)) groupTeachers.set(key,new Set());
      groupTeachers.get(key).add(d.professorId);
    }
  }
  const assignments=[];
  const pending=demands.filter(d=>!d.professorId).sort((a,b)=>a.hours-b.hours || a.subjectId-b.subjectId || a.divisionId-b.divisionId);
  for (const d of pending) {
    const key=groupKey(d), used=groupTeachers.get(key);
    const available=candidates.filter(p=>p.active!==false && p.deptId===d.deptId &&
      !used?.has(p.id) && (loads.get(p.id)||0)+d.hours<=p.limit)
      .sort(rankForSubject(d.subjectId));
    if (!available.length) continue;
    const teacher=available[0];
    assignments.push({subjectId:d.subjectId,divisionId:d.divisionId,professorId:teacher.id,professorName:teacher.name});
    effective.set(d.subjectId+'|'+d.divisionId,teacher.id);
    add(teacher.id,d.hours);
    if (key) {
      if (!groupTeachers.has(key)) groupTeachers.set(key,new Set());
      groupTeachers.get(key).add(teacher.id);
    }
  }
  // Relieve an overloaded teacher using the smallest movable assignment first.
  // Locked sessions and explicit theory splits are marked immovable by the caller.
  for (const d of demands.filter(d=>d.professorId && d.movable).sort((a,b)=>a.hours-b.hours || a.subjectId-b.subjectId || a.divisionId-b.divisionId)) {
    const old=candidates.find(p=>p.id===d.professorId);
    if (!old || (loads.get(old.id)||0)<=old.limit) continue;
    const key=groupKey(d);
    const occupied=key ? new Set(demands.filter(x=>x!==d && groupKey(x)===key)
      .map(x=>effective.get(x.subjectId+'|'+x.divisionId))) : new Set();
    const replacement=candidates.filter(p=>p.active!==false && p.deptId===d.deptId && p.id!==old.id &&
      !occupied.has(p.id) && (loads.get(p.id)||0)+d.hours<=p.limit && (loads.get(p.id)||0)<(loads.get(old.id)||0))
    .sort(rankForSubject(d.subjectId))[0];
    if (!replacement) continue;
    add(old.id,-d.hours); add(replacement.id,d.hours);
    effective.set(d.subjectId+'|'+d.divisionId,replacement.id);
    assignments.push({subjectId:d.subjectId,divisionId:d.divisionId,professorId:replacement.id,professorName:replacement.name});
  }
  return assignments;
}
