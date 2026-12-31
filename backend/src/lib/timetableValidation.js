import { divisionConflict, lessonLookup } from './electiveScheduling.js';
/** Build a preview report from the same slots that will be published. */
export function timetableValidation({ quotas, slots, scopeIds, divisions, rooms, lessons, workloadWarnings = [], ignoreRooms = false }) {
  const scope = new Set(scopeIds);
  const lookup = lessonLookup(lessons);
  const roomById = new Map(rooms.map(r=>[r.id,r]));
  const divisionById = new Map(divisions.map(d=>[d.id,d]));
  const conflicts = { professor:[], classroom:[], laboratory:[], batch:[] };
  const fixedViolations = [];
  const capacityWarnings = [];
  const seenSessions = new Set();
  const byTime = new Map();
  const missingTheory = [], electiveTheoryWarnings = [], missingLabs = [];
  const coreLabWindows = new Map();
  const lessonFor = (divisionId,subjectId) => lessons.find(x=>x.divisionId===divisionId && x.subjectId===subjectId);
  const teacherName = (divisionId,subjectId) => lessonFor(divisionId,subjectId)?.professorName || null;
  for (const q of quotas) {
    if (q.theory.scheduled !== q.theory.required) (q.kind==='elective' && q.theory.scheduled<q.theory.required
      ? electiveTheoryWarnings : missingTheory).push({divisionId:q.divisionId,subjectId:q.subjectId,
      professorId:lessonFor(q.divisionId,q.subjectId)?.professorId,professorName:teacherName(q.divisionId,q.subjectId),
      missing:Math.max(0,q.theory.required-q.theory.scheduled), excess:Math.max(0,q.theory.scheduled-q.theory.required)});
    for (const b of q.labs) if (b.scheduled !== b.required)
      missingLabs.push({divisionId:q.divisionId,subjectId:q.subjectId,batchNumber:b.batchNumber,
        professorId:lessonFor(q.divisionId,q.subjectId)?.professorId,professorName:teacherName(q.divisionId,q.subjectId),
        missing:Math.max(0,b.required-b.scheduled), excess:Math.max(0,b.scheduled-b.required)});
    if (q.labs.length>1 && q.labs.every(b=>b.scheduled===b.required && Array.isArray(b.days)) &&
      q.labs.some(b=>b.days.join(',')!==q.labs[0].days.join(',')))
      missingLabs.push({divisionId:q.divisionId,subjectId:q.subjectId,
        reason:'All practical batches for this subject must attend on the same days.'});
  }
  const detail = s => ({divisionId:s.divisionId,subjectId:s.subjectId,professorId:s.professorId,
    professorName:s.professorName,subjectCode:s.subjectCode,subjectName:s.subjectName,divisionName:s.divisionName,
    roomId:s.roomId,roomName:s.roomName,batchKey:s.batchKey,sessionType:s.sessionType,weekday:s.weekday,period:s.period});
  for (let i=0;i<slots.length;i++) {
    const a=slots[i];
    if (scope.has(a.divisionId)) {
      if (a.sessionType==='lab' && lookup(a.divisionId,a.subjectId)?.kind!=='elective') {
        const key=`${a.divisionId}|${a.weekday}|${a.period}`;
        if (!coreLabWindows.has(key)) coreLabWindows.set(key,{divisionId:a.divisionId,weekday:a.weekday,period:a.period,batches:new Set()});
        coreLabWindows.get(key).batches.add(a.batchKey);
      }
      const home=divisionById.get(a.divisionId)?.fixedClassroomId;
      const l = lookup(a.divisionId,a.subjectId);
      if (!ignoreRooms && a.sessionType!=='lab' && home && a.roomId!==home && !(l?.kind==='elective' && l.groupId != null && l.pickCount===1)) fixedViolations.push(detail(a));
      if (!ignoreRooms && a.sessionType==='lab' && !seenSessions.has(a.sessionId || i)) {
        seenSessions.add(a.sessionId || i);
        const l=lessons.find(x=>x.divisionId===a.divisionId && x.subjectId===a.subjectId);
        const room=roomById.get(a.roomId);
        const size=l ? Math.ceil(l.size/(l.kind==='elective' ? l.batchCount || 1 : 3)) : 0;
        if (room && size>room.capacity) capacityWarnings.push({...detail(a),batchSize:size,capacity:room.capacity});
      }
    }
    const timeKey = `${a.weekday}|${a.period}`;
    const peers = byTime.get(timeKey) || [];
    for (const b of peers) {
      if ((!scope.has(a.divisionId) && !scope.has(b.divisionId)) || a.weekday!==b.weekday || a.period!==b.period) continue;
      const pair={first:detail(a),second:detail(b)};
      if (a.professorId && a.professorId===b.professorId) conflicts.professor.push(pair);
      if (!ignoreRooms && a.roomId && a.roomId===b.roomId) {
        const category=roomById.get(a.roomId)?.room_type;
        conflicts[category && category!=='CLASSROOM' ? 'laboratory' : 'classroom'].push(pair);
      }
      if (divisionConflict(a,b,lookup))
        conflicts.batch.push(pair);
    }
    peers.push(a);
    byTime.set(timeKey,peers);
  }
  for (const w of coreLabWindows.values()) if (w.batches.size!==3)
    missingLabs.push({divisionId:w.divisionId,weekday:w.weekday,period:w.period,
      reason:'All three student batches must attend practicals in the same paired periods.'});
  const hardCount=Object.values(conflicts).reduce((n,x)=>n+x.length,0);
  return { theory:{complete:!missingTheory.length,missing:missingTheory,warnings:electiveTheoryWarnings}, practical:{complete:!missingLabs.length,missing:missingLabs},
    workload:{valid:!workloadWarnings.length,warnings:workloadWarnings},
    fixedClassrooms:{valid:!fixedViolations.length,violations:fixedViolations},
    laboratoryCapacity:{valid:!capacityWarnings.length,warnings:capacityWarnings},
    conflicts, hardCount, canApply:!hardCount && !fixedViolations.length && !missingTheory.length && !missingLabs.length };
}
