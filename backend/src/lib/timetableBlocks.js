import { buildPeriods, validDayPeriod } from './timetable.js';
import { weeklyWorkload } from './timetableHours.js';

/** Validate all periods occupied by a block against the rest of the timetable. */
export function checkBlock({ block, slots, config, room, batchSize = 0, limit = 18, divisionOverlap = null, ignoreRooms = false }) {
  const periods = buildPeriods(config);
  const duration = block.sessionType === 'lab' ? 2 : 1;
  const occupied = Array.from({ length: duration }, (_, i) => block.period + i);
  const hard = [];
  if (!config.workingDays.includes(block.weekday) || occupied.some(p => !validDayPeriod(config,block.weekday,p) || !periods.some(x => x.period === p)))
    hard.push('The requested periods are outside the timetable');
  if (duration === 2 && periods[block.period - 1]?.endMin !== periods[block.period]?.startMin)
    hard.push('A practical requires two consecutive periods without a break');
  if (!ignoreRooms && (!room || (block.sessionType === 'lab') !== (room.room_type !== 'CLASSROOM')))
    hard.push('Choose a room of the appropriate type');
  if (block.sessionType === 'lab' && !block.batchKey) hard.push('Choose a practical batch');
  const others = slots.filter(s => s.weekday === block.weekday && occupied.includes(s.period));
  for (const s of others) {
    if (s.professorId === block.professorId) hard.push('Professor is already teaching in this period');
    if (!ignoreRooms && block.roomId != null && s.roomId === block.roomId) hard.push('Room is already in use in this period');
    if (divisionOverlap ? divisionOverlap(block,s) : s.divisionId === block.divisionId && (block.sessionType !== 'lab' || s.sessionType !== 'lab' || s.batchKey === block.batchKey))
      hard.push('Division or batch already has a class in this period');
  }
  if (block.sessionType === 'lab' && slots.some(s => s.divisionId === block.divisionId && s.subjectId === block.subjectId && s.batchKey === block.batchKey && s.weekday === block.weekday))
    hard.push('This batch already has this subject practical on this day');
  const next = [...slots, ...occupied.map(period => ({ ...block, sessionId: block.sessionId || 'edited-session', period }))];
  const load = weeklyWorkload(next, block.professorId, limit);
  const warnings = [];
  if (load.overloaded) warnings.push({ code: 'WORKLOAD', message: `${load.assigned} / ${limit} hours — overload warning` });
  if (!ignoreRooms && block.sessionType === 'lab' && room && batchSize > room.capacity)
    warnings.push({ code: 'CAPACITY', message: `Batch size (${batchSize}) exceeds lab capacity (${room.capacity})` });
  return { hard: [...new Set(hard)], warnings, occupied, load };
}
