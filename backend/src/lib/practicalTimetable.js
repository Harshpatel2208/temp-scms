import { randomUUID } from 'node:crypto';
import { buildPeriods, generateTimetable, isAvailable, DEFAULT_CONFIG } from './timetable.js';
import { balancedBatches } from './timetableHours.js';

/** Schedule practicals in consecutive period pairs, then fill remaining periods with theory. */
export function generatePracticalTimetable({ divisions, lessons, theoryLessons = lessons, config = DEFAULT_CONFIG, availability = new Map(), fixed = [], rooms = [], seed = 1 }) {
  const periods = buildPeriods(config);
  const slots = [];
  const occupied = [...fixed];
  const missing = [];
  const tasks = [];
  const invalidLocked = [];
  for (const l of lessons) {
    const count = l.kind === 'elective' ? (l.batchCount || 1) : 3;
    const sizes = balancedBatches(Array.from({ length: l.size || 0 }, (_, i) => i), count);
    for (let b = 0; b < count; b++) {
      const batchKey = l.kind === 'elective' ? `E${l.subjectId}-${b + 1}` : `${l.semester || ''}${l.divisionName || ''}${b + 1}`;
      const kept = fixed.filter(s=>s.divisionId===l.divisionId && s.subjectId===l.subjectId && s.batchKey===batchKey && s.sessionType==='lab').length;
      const required = l.labHours || 0;
      // A locked lab is immutable and must remain a complete two-period session.
      if (kept > 0 && kept !== required) {
        invalidLocked.push({ divisionId:l.divisionId, subjectId:l.subjectId, professorId:l.professorId, batchKey, missing:Math.max(0,required-kept),
          reason:`Locked practical for batch ${batchKey} occupies ${kept} period(s); the required block is ${required} consecutive periods and cannot be completed without changing the locked block` });
        continue;
      }
      for (let n = 0; n < Math.max(0, required - kept) / 2; n++)
        tasks.push({ ...l, batchKey, batchSize: sizes[b].students.length });
    }
  }
  missing.push(...invalidLocked);
  // Interleave batches so that distinct subjects can run in parallel.
  tasks.sort((a,b) => a.batchKey.localeCompare(b.batchKey) || a.subjectId-b.subjectId);
  for (const t of tasks) {
    let chosen = null;
    const reasons = { noAdjacentPeriods:false, professorUnavailable:false, professorBusy:false, batchBusy:false, noCompatibleLab:false };
    const blockedAt = [];
    for (const day of config.workingDays) {
      if (occupied.some(s => s.divisionId === t.divisionId && s.subjectId === t.subjectId && s.batchKey === t.batchKey && s.weekday === day && s.sessionType === 'lab')) continue;
      for (let i=0; i<periods.length-1; i++) {
        const pair = [periods[i],periods[i+1]];
        if (pair[0].endMin !== pair[1].startMin) { reasons.noAdjacentPeriods=true; continue; }
        if (!pair.every(p => isAvailable(availability,t.professorId,day,p))) { reasons.professorUnavailable=true; blockedAt.push({day,period:pair[0].period,why:'professor unavailable'}); continue; }
        const inTime = occupied.filter(s => s.weekday === day && pair.some(p => p.period === s.period));
        if (inTime.some(s => s.professorId === t.professorId)) { reasons.professorBusy=true; blockedAt.push({day,period:pair[0].period,why:'professor already allocated'}); continue; }
        if (inTime.some(s => s.divisionId === t.divisionId &&
          (s.sessionType !== 'lab' || s.batchKey === t.batchKey))) { reasons.batchBusy=true; blockedAt.push({day,period:pair[0].period,why:'division or batch already allocated'}); continue; }
        const labs = rooms.filter(r => r.room_type && r.room_type !== 'CLASSROOM' && (!t.labType || r.room_type === t.labType)
          && (!r.subjectIds?.length || r.subjectIds.includes(t.subjectId)) && !inTime.some(s => s.roomId === r.id));
        labs.sort((a,b) => Number(a.capacity < t.batchSize)-Number(b.capacity < t.batchSize) || Math.abs(a.capacity-t.batchSize)-Math.abs(b.capacity-t.batchSize));
        if (!labs.length) { reasons.noCompatibleLab=true; blockedAt.push({day,period:pair[0].period,why:'no compatible lab available'}); continue; }
        chosen = { day, period: pair[0].period, room: labs[0] }; break;
      }
      if (chosen) break;
    }
    if (!chosen) {
      const why = [];
      if (reasons.noAdjacentPeriods) why.push('no adjacent periods without a break');
      if (reasons.professorUnavailable) why.push('professor availability excludes both consecutive periods');
      if (reasons.professorBusy) why.push('professor is already teaching another class or batch');
      if (reasons.batchBusy) why.push('the division or student batch is already scheduled');
      if (reasons.noCompatibleLab) why.push('no compatible lab is free (room type, subject eligibility, or capacity)');
      const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      const at=blockedAt.slice(0,4).map(x=>`${dayNames[x.day] || `Day ${x.day}`} P${x.period}-${x.period+1}: ${x.why}`).join('; ');
      missing.push({divisionId:t.divisionId,subjectId:t.subjectId,batchKey:t.batchKey,professorId:t.professorId,missing:2,
        reason:`Batch ${t.batchKey} cannot be placed for professor ${t.professorId}: ${why.join('; ') || 'no valid configured period pair'}${at ? `. Blocked examples: ${at}` : ''}`});
      continue;
    }
    const sessionId = randomUUID();
    for (const period of [chosen.period,chosen.period+1]) {
      const s = {divisionId:t.divisionId,subjectId:t.subjectId,professorId:t.professorId,weekday:chosen.day,period,roomId:chosen.room.id,sessionType:'lab',batchKey:t.batchKey,sessionId,capacityWarning:chosen.room.capacity<t.batchSize};
      slots.push(s); occupied.push(s);
    }
  }
  const classrooms = rooms.filter(r=>!r.room_type || r.room_type==='CLASSROOM');
  const theory = classrooms.length
    ? generateTimetable({divisions,lessons:theoryLessons.map(l=>({...l,count:l.count || 0})),config,availability,fixed:occupied,rooms:classrooms,seed})
    : {slots:[],cost:0,unplaced:theoryLessons.filter(l=>l.count>0).map(l=>({divisionId:l.divisionId,subjectId:l.subjectId,missing:l.count,reason:'No available classroom'}))};
  return {slots:[...slots,...theory.slots.map(s=>({...s,sessionType:'theory'}))],unplaced:[...missing,...theory.unplaced],cost:theory.cost};
}

export function quotaReport(lessons, slots) {
  return lessons.map(l => {
    const matching = slots.filter(s=>s.divisionId===l.divisionId && s.subjectId===l.subjectId);
    const theory = matching.filter(s=>s.sessionType !== 'lab').length;
    const batches = l.labHours ? Array.from({length:l.kind==='elective' ? (l.batchCount||1) : 3},(_,i)=>i) : [];
    return {divisionId:l.divisionId,subjectId:l.subjectId,theory:{required:l.count,scheduled:theory},
      labs:batches.map(i=>({batchNumber:i+1,required:l.labHours,scheduled:matching.filter(s=>s.sessionType==='lab' &&
        s.batchKey===(l.kind==='elective' ? `E${l.subjectId}-${i+1}` : `${l.semester || ''}${l.divisionName || ''}${i+1}`)).length}))};
  });
}
