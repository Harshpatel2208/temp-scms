import { randomUUID } from 'node:crypto';
import { isAvailable, validDayPeriod } from './timetable.js';
import { divisionConflict } from './electiveScheduling.js';

// Schedule three batches together. Each subject has one session per batch in
// a rotation, and moves to a different batch in each paired period.
export function scheduleCoreRotations({ lessons, occupied, rooms, config, availability, periods, lookup, facultyOnly }) {
  const slots=[], unplaced=[];
  const starts=periods.filter((p,i)=>p.period%2===1 && periods[i+1] && p.endMin===periods[i+1].startMin);
  const byDivision=new Map();
  for (const l of lessons.filter(l=>l.kind!=='elective' && l.labHours>0 &&
    !occupied.some(s=>s.divisionId===l.divisionId && s.subjectId===l.subjectId && s.sessionType==='lab'))) {
    if (!byDivision.has(l.divisionId)) byDivision.set(l.divisionId,[]);
    byDivision.get(l.divisionId).push(l);
  }
  const handled=new Set();
  for (const group of byDivision.values()) {
    for (const l of group) handled.add(`${l.divisionId}|${l.subjectId}`);
    // A round contains one two-period session for every batch of each subject.
    const rounds=[];
    for (const l of group) for (let n=0;n<l.labHours/2;n++) (rounds[n]??=[]).push(l);
    for (const subjects of rounds) for (let offset=0;offset<subjects.length;offset+=3) {
      const trio=subjects.slice(offset,offset+3);
      const tasks=trio.flatMap((l,si)=>Array.from({length:3},(_,bi)=>({l,bi,window:(si+bi)%trio.length,
        batchKey:`${l.semester || ''}${l.divisionName || ''}${bi+1}`})));
      let solution=null;
      if (starts.length>=trio.length) {
        // Try different orders of the three windows, keeping all nine sessions atomic.
        const permutations=[];
        function permutationsOf(prefix) {
          if (prefix.length===trio.length) { permutations.push(prefix); return; }
          for (const p of starts) if (!prefix.includes(p)) permutationsOf([...prefix,p]);
        }
        permutationsOf([]);
        outer: for (const day of config.workingDays) for (const windows of permutations) {
          if (windows.some(p=>!validDayPeriod(config,day,p.period+1))) continue;
          const added=[];
          let nodes=0;
          function place(i) {
            if (i===tasks.length) return true;
            if (++nodes>1500) return false;
            const {l,bi,window,batchKey}=tasks[i], start=windows[window];
            const pair=[start,periods.find(p=>p.period===start.period+1)];
            if ([...occupied,...added].some(s=>s.divisionId===l.divisionId && s.subjectId===l.subjectId &&
              s.batchKey===batchKey && s.sessionType==='lab' && s.weekday===day)) return false;
            const busy=[...occupied,...added].filter(s=>s.weekday===day && pair.some(p=>p.period===s.period));
            const size=Math.ceil((l.size || 0)/3);
            const teachers=[...new Set([l.professorId,...(l.labProfessorIds || [])].filter(Boolean))];
            const loads=id=>[...occupied,...added].filter(s=>s.professorId===id).length;
            teachers.sort((a,b)=>loads(a)-loads(b) || Number(b===l.professorId)-Number(a===l.professorId));
            const candidate={divisionId:l.divisionId,subjectId:l.subjectId,sessionType:'lab',batchKey};
            if (busy.some(s=>divisionConflict(candidate,s,lookup))) return false;
            for (const professorId of teachers) {
              if (busy.some(s=>s.professorId===professorId) || !pair.every(p=>isAvailable(availability,professorId,day,p))) continue;
              const labs=facultyOnly && !rooms.length ? [null] : rooms.filter(r=>r.room_type && r.room_type!=='CLASSROOM' &&
                (!l.labType || r.room_type===l.labType) && r.capacity>=size &&
                (!r.subjectIds?.length || r.subjectIds.includes(l.subjectId)) && !busy.some(s=>s.roomId===r.id))
                .sort((a,b)=>a.capacity-b.capacity);
              for (const room of labs) {
                const sessionId=randomUUID();
                for (const p of pair) added.push({...candidate,professorId,weekday:day,period:p.period,
                  roomId:room?.id ?? null,sessionId});
                if (place(i+1)) return true;
                added.splice(-2);
              }
            }
            return false;
          }
          if (place(0)) { solution=added; break outer; }
        }
      }
      if (solution) { slots.push(...solution); occupied.push(...solution); }
      else for (const {l,batchKey} of tasks) unplaced.push({divisionId:l.divisionId,subjectId:l.subjectId,
        professorId:l.professorId,batchKey,missing:2,
        reason:'Three simultaneous batch labs require free qualified faculty and compatible labs in paired periods.'});
    }
  }
  return {slots,unplaced,handled};
}
