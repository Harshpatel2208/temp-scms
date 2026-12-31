import { randomUUID } from 'node:crypto';
import { buildPeriods, generateTimetable, isAvailable, DEFAULT_CONFIG, rng, validDayPeriod } from './timetable.js';
import { balancedBatches } from './timetableHours.js';
import { alternative, divisionConflict, lessonLookup } from './electiveScheduling.js';
import { scheduleCoreRotations } from './coreLabRotation.js';

// Schedule mutually exclusive options together where faculty and rooms permit.
function scheduleOptions({ lessons, occupied, classrooms, divisions, config, availability, periods, lookup, facultyOnly }) {
  const groups = new Map();
  for (const l of lessons) {
    const key = `${l.divisionId}|${l.groupId}`;
    if (!groups.has(key)) groups.set(key, new Map());
    const subjects = groups.get(key);
    if (!subjects.has(l.subjectId)) subjects.set(l.subjectId, []);
    for (let n = 0; n < l.count; n++) subjects.get(l.subjectId).push(l);
  }
  const slots = [], unplaced = [];
  for (const subjects of groups.values()) {
    while ([...subjects.values()].some(q => q.length)) {
      const pending = [...subjects.values()].filter(q => q.length).map(q => q[0]);
      let best = null;
      for (const day of config.workingDays) for (const p of periods) {
        if (!validDayPeriod(config,day,p.period)) continue;
        const busy = occupied.filter(s => s.weekday === day && s.period === p.period);
        const usedProf = new Set(busy.map(s => s.professorId));
        const usedRoom = new Set(busy.map(s => s.roomId));
        const chosen = [];
        for (const l of pending) {
          if (usedProf.has(l.professorId) || !isAvailable(availability,l.professorId,day,p)) continue;
          if (busy.some(s => s.divisionId === l.divisionId && !alternative(l,s,lookup))) continue;
          const home = divisions.find(d => d.id === l.divisionId)?.fixedClassroomId;
          const rooms = classrooms.filter(r => !usedRoom.has(r.id) && r.capacity >= l.size);
          rooms.sort((a,b) => Number(b.id === home)-Number(a.id === home) || a.capacity-b.capacity);
          if (!facultyOnly && !rooms.length) continue;
          const roomId = facultyOnly ? null : rooms[0].id;
          chosen.push({divisionId:l.divisionId, subjectId:l.subjectId, professorId:l.professorId,
            weekday:day, period:p.period, roomId, sessionType:'theory'});
          usedProf.add(l.professorId); usedRoom.add(roomId);
        }
        // A single-choice elective block must keep all remaining options together.
        if (chosen.length !== pending.length) continue;
        const sameDay = occupied.filter(s => s.divisionId === pending[0].divisionId && s.weekday === day).length;
        const repeated = occupied.filter(s => s.divisionId === pending[0].divisionId && s.weekday === day &&
          pending.some(l => l.subjectId === s.subjectId)).length;
        const existingOptions = new Set(busy.filter(s=>s.divisionId===pending[0].divisionId &&
          lookup(s.divisionId,s.subjectId)?.groupId===pending[0].groupId).map(s=>s.subjectId)).size;
        const score = -existingOptions * 100000 - chosen.length * 10000 + repeated * 100 + sameDay * 2 + p.period * 0.01;
        if (!best || score < best.score) best = { chosen, score };
      }
      if (!best) break;
      for (const slot of best.chosen) {
        subjects.get(slot.subjectId).shift();
        slots.push(slot); occupied.push(slot);
      }
    }
    for (const queue of subjects.values()) {
      const remaining = new Map();
      for (const l of queue) {
        const key = `${l.subjectId}|${l.professorId}`;
        if (!remaining.has(key)) remaining.set(key, {...l, missing:0});
        remaining.get(key).missing++;
      }
      for (const l of remaining.values()) unplaced.push({divisionId:l.divisionId, subjectId:l.subjectId,
        professorId:l.professorId, missing:l.missing, reason:'Elective options need a shared free slot with a different available faculty member for each option'});
    }
  }
  return {slots, unplaced};
}

/** Schedule practicals in consecutive period pairs, then fill remaining periods with theory. */
export function generatePracticalTimetable(options) {
  let best = generatePracticalAttempt(options);
  const missing = r => r.unplaced.reduce((n,x)=>n+(x.missing || 0),0);
  // A bounded search gives difficult practical rotations another ordering.
  // Keep the best valid result and never relax a hard constraint.
  for (let attempt=1; attempt<3 && missing(best)>0; attempt++) {
    const candidate=generatePracticalAttempt({...options,attempt,seed:(options.seed || 1)+attempt});
    if (missing(candidate)<missing(best) || (missing(candidate)===missing(best) && candidate.cost<best.cost)) best=candidate;
  }
  return best;
}

function generatePracticalAttempt({ divisions, lessons, theoryLessons = lessons, config = DEFAULT_CONFIG, availability = new Map(), fixed = [], rooms = [], seed = 1, facultyOnly = false, attempt = 0 }) {
  const periods = buildPeriods(config);
  const slots = [];
  const occupied = [...fixed];
  const missing = [];
  const tasks = [];
  const invalidLocked = [];
  const lookup = lessonLookup(lessons);
  const rotation=scheduleCoreRotations({lessons,occupied,rooms,config,availability,periods,lookup,facultyOnly});
  slots.push(...rotation.slots);
  missing.push(...rotation.unplaced);
  for (const l of lessons) {
    if (rotation.handled.has(`${l.divisionId}|${l.subjectId}`)) continue;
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
        tasks.push({ ...l, batchKey, batchIndex:b, batchSize: sizes[b].students.length, round:n });
    }
  }
  missing.push(...invalidLocked);
  // Interleave batches so that distinct subjects can run in parallel.
  tasks.sort((a,b) => a.batchKey.localeCompare(b.batchKey) || a.subjectId-b.subjectId);
  if (attempt) {
    const random=rng(seed);
    for (let i=tasks.length-1;i>0;i--) {
      const j=Math.floor(random()*(i+1));
      [tasks[i],tasks[j]]=[tasks[j],tasks[i]];
    }
  }
  const pairedStarts=periods.filter((p,i)=>p.period%2===1 && periods[i+1] &&
    p.endMin===periods[i+1].startMin).map(p=>p.period);
  function placeTask(t, allowedDay, rotation) {
    let chosen = null;
    const grouped = t.kind==='elective' && t.groupId != null && t.pickCount===1;
    // Count distinct two-period lab windows, so parallel batches count as one window.
    const byTime = new Map(), sessions = new Map(), batchSessions = new Map(), subjectDays = new Set();
    for (const s of occupied) {
      const time = `${s.weekday}|${s.period}`;
      if (!byTime.has(time)) byTime.set(time, []);
      byTime.get(time).push(s);
      if (s.divisionId !== t.divisionId || s.sessionType !== 'lab') continue;
      if (s.subjectId === t.subjectId && s.batchKey === t.batchKey) subjectDays.add(s.weekday);
      const key = s.sessionId || `${s.weekday}|${s.period}`;
      const previous = sessions.get(key);
      if (!previous || s.period < previous.period) sessions.set(key, {day:s.weekday, period:s.period});
      if (s.batchKey === t.batchKey) {
        const prior = batchSessions.get(key);
        if (!prior || s.period < prior.period) batchSessions.set(key, {day:s.weekday, period:s.period});
      }
    }
    const windows = new Map();
    for (const s of sessions.values()) {
      if (!windows.has(s.day)) windows.set(s.day, new Set());
      windows.get(s.day).add(s.period);
    }
    const batchWindows = new Map();
    for (const s of batchSessions.values()) {
      if (!batchWindows.has(s.day)) batchWindows.set(s.day, new Set());
      batchWindows.get(s.day).add(s.period);
    }
    const reasons = { noAdjacentPeriods:false, professorUnavailable:false, professorBusy:false, batchBusy:false, noCompatibleLab:false };
    const blockedAt = [];
    for (const day of [allowedDay]) {
      if (subjectDays.has(day)) continue;
      for (let i=0; i<periods.length-1; i++) {
        const pair = [periods[i],periods[i+1]];
        if (!validDayPeriod(config,day,pair[1].period)) continue;
        // Practicals occupy the timetable's paired blocks: P1–P2,
        // P3–P4, P5–P6. Never create a P2–P3 block.
        if (pair[0].period % 2 === 0) continue;
        if (pair[0].endMin !== pair[1].startMin) { reasons.noAdjacentPeriods=true; continue; }
        if (!pair.every(p => isAvailable(availability,t.professorId,day,p))) { reasons.professorUnavailable=true; blockedAt.push({day,period:pair[0].period,why:'professor unavailable'}); continue; }
        const inTime = pair.flatMap(p => byTime.get(`${day}|${p.period}`) || []);
        if (inTime.some(s => s.professorId === t.professorId)) { reasons.professorBusy=true; blockedAt.push({day,period:pair[0].period,why:'professor already allocated'}); continue; }
        if (inTime.some(s => divisionConflict({...t,sessionType:'lab'},s,lookup))) { reasons.batchBusy=true; blockedAt.push({day,period:pair[0].period,why:'division or batch already allocated'}); continue; }
        const labs = rooms.filter(r => r.room_type && r.room_type !== 'CLASSROOM' && (!t.labType || r.room_type === t.labType)
          && (!r.subjectIds?.length || r.subjectIds.includes(t.subjectId)) && !inTime.some(s => s.roomId === r.id));
        labs.sort((a,b) => Number(a.capacity < t.batchSize)-Number(b.capacity < t.batchSize) || Math.abs(a.capacity-t.batchSize)-Math.abs(b.capacity-t.batchSize));
        if (!facultyOnly && !labs.length) { reasons.noCompatibleLab=true; blockedAt.push({day,period:pair[0].period,why:'no compatible lab available'}); continue; }
        const overlap = grouped ? inTime.filter(s=>alternative(t,s,lookup)).length : 0;
        const dayWindows = windows.get(day) || new Set();
        const windowCount = dayWindows.size + Number(!dayWindows.has(pair[0].period));
        const ownWindows = batchWindows.get(day) || new Set();
        const batchCount = ownWindows.size + Number(!ownWindows.has(pair[0].period));
        // Prefer one lab per student batch per day, then fewer windows for the division.
        // Both are preferences, so a second lab remains possible when needed.
        const preferred=t.kind==='elective' ? null : pairedStarts[(t.batchIndex+rotation)%pairedStarts.length];
        const rotationCost=preferred == null ? 0 : Number(pair[0].period!==preferred)*10000000;
        const score = rotationCost + batchCount * 1000000 + windowCount * 1000 - overlap * 10 + config.workingDays.indexOf(day) * 0.01 + pair[0].period * 0.001;
        if (!chosen || score < chosen.score) chosen = { day, period: pair[0].period, room: facultyOnly ? null : labs[0], score };
      }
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
      return {divisionId:t.divisionId,subjectId:t.subjectId,batchKey:t.batchKey,professorId:t.professorId,missing:2,
        reason:`Batch ${t.batchKey} cannot be placed for professor ${t.professorId}: ${why.join('; ') || 'no valid configured period pair'}${at ? `. Blocked examples: ${at}` : ''}`};
    }
    const sessionId = randomUUID();
    for (const period of [chosen.period,chosen.period+1]) {
      const s = {divisionId:t.divisionId,subjectId:t.subjectId,professorId:t.professorId,weekday:chosen.day,period,roomId:chosen.room?.id ?? null,sessionType:'lab',batchKey:t.batchKey,sessionId,capacityWarning:!!chosen.room && chosen.room.capacity<t.batchSize};
      slots.push(s); occupied.push(s);
    }
    return null;
  }
  // Reserve an entire practical round on one day. Never leave a division's
  // batches on different days when a complete round cannot be placed.
  const rounds = new Map();
  for (const t of tasks) {
    const key=[t.divisionId,t.subjectId,t.round].join('|');
    if (!rounds.has(key)) rounds.set(key,[]);
    rounds.get(key).push(t);
  }
  const rotationByDivision=new Map();
  for (const batchTasks of rounds.values()) {
    const divisionId=batchTasks[0].divisionId;
    const rotation=rotationByDivision.get(divisionId) || 0;
    rotationByDivision.set(divisionId,rotation+1);
    const subjectId=batchTasks[0].subjectId;
    const lockedDays=config.workingDays.filter(day=>fixed.some(s=>s.divisionId===divisionId &&
      s.subjectId===subjectId && s.sessionType==='lab' && s.weekday===day));
    const load=day=>occupied.filter(s=>s.divisionId===divisionId && s.weekday===day && s.sessionType==='lab').length;
    const first=batchTasks[0];
    const preferParallel=occupied.some(s=>s.divisionId===divisionId &&
      s.sessionType==='lab' && s.subjectId!==subjectId && s.professorId!==first.professorId);
    const days=lockedDays.length
      ? (lockedDays[batchTasks[0].round] == null ? [] : [lockedDays[batchTasks[0].round]])
      : [...config.workingDays].sort((a,b)=>preferParallel ? load(b)-load(a) : load(a)-load(b));
    let placed=false, failure=null;
    for (const day of days) {
      const slotStart=slots.length, occupiedStart=occupied.length;
      failure=null;
      for (const t of batchTasks) {
        failure=placeTask(t,day,rotation);
        if (failure) break;
      }
      if (!failure) { placed=true; break; }
      slots.length=slotStart; occupied.length=occupiedStart;
    }
    if (!placed) for (const t of batchTasks) {
      missing.push({divisionId:t.divisionId,subjectId:t.subjectId,batchKey:t.batchKey,
        professorId:t.professorId,missing:2,
        reason:'All batches need a practical on the same day. No day has enough compatible lab and faculty time for the complete round.'});
    }
  }
  const classrooms = rooms.filter(r=>!r.room_type || r.room_type==='CLASSROOM');
  const options = theoryLessons.filter(l=>l.kind==='elective' && l.groupId != null && l.pickCount===1);
  const regular = theoryLessons.filter(l=>!(l.kind==='elective' && l.groupId != null && l.pickCount===1));
  const parallel = scheduleOptions({lessons:options, occupied, classrooms, divisions, config, availability, periods, lookup, facultyOnly});
  const theory = facultyOnly || classrooms.length
    ? generateTimetable({divisions:facultyOnly ? divisions.map(d=>({...d,fixedClassroomId:null})) : divisions,lessons:regular.map(l=>({...l,count:l.count || 0})),config,availability,fixed:occupied,rooms:facultyOnly ? [] : classrooms,seed})
    : {slots:[],cost:0,unplaced:regular.filter(l=>l.count>0).map(l=>({divisionId:l.divisionId,subjectId:l.subjectId,missing:l.count,reason:'No available classroom'}))};
  return {slots:[...slots,...parallel.slots,...theory.slots.map(s=>({...s,sessionType:'theory'}))],unplaced:[...missing,...parallel.unplaced,...theory.unplaced],cost:theory.cost};
}

export function quotaReport(lessons, slots) {
  return lessons.map(l => {
    const matching = slots.filter(s=>s.divisionId===l.divisionId && s.subjectId===l.subjectId);
    const theory = matching.filter(s=>s.sessionType === 'theory').length;
    const batches = l.labHours ? Array.from({length:l.kind==='elective' ? (l.batchCount||1) : 3},(_,i)=>i) : [];
    return {divisionId:l.divisionId,subjectId:l.subjectId,kind:l.kind,theory:{required:l.requiredTheory ?? l.count,scheduled:theory},
      labs:batches.map(i=>{
        const batch=matching.filter(s=>s.sessionType==='lab' &&
          s.batchKey===(l.kind==='elective' ? `E${l.subjectId}-${i+1}` : `${l.semester || ''}${l.divisionName || ''}${i+1}`));
        return {batchNumber:i+1,required:l.labHours,scheduled:batch.length,
          days:[...new Set(batch.map(s=>s.weekday))].sort((a,b)=>a-b)};
      })};
  });
}
