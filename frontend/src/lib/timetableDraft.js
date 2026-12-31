// Edit an unpublished snapshot. Full cross-semester validation is required before publishing.
import { periodsOnDay } from './dayGrid.js';
export function moveDraftSession(slots, index, weekday, period, config, periods) {
  const slot = slots.find(s => s.draftIndex === index);
  if (!slot || slot.locked) throw new Error('Select an unlocked draft session.');
  const group = slots.filter(s => s === slot || (slot.sessionType === 'lab' && slot.sessionId && s.sessionId === slot.sessionId) ||
    (slot.subjectKind === 'elective' && slot.groupId != null && slot.pickCount === 1 && s.divisionId === slot.divisionId &&
      s.groupId === slot.groupId && s.weekday === slot.weekday && s.period === slot.period && s.sessionType === 'theory'));
  if (group.some(s => s.locked)) throw new Error('This session includes a locked slot.');
  const offset = period - Math.min(...group.map(s => s.period));
  const moved = group.map(s => ({ ...s, weekday, period: s.period + offset }));
  if (!config.workingDays.includes(weekday) || moved.some(s => s.period>periodsOnDay(config,weekday) || !periods.some(p => p.period === s.period)))
    throw new Error('Choose a working period.');
  if (slot.sessionType === 'lab' && moved.length === 2) {
    const ordered = moved.map(s => periods.find(p => p.period === s.period)).sort((a,b) => a.period-b.period);
    if (ordered[0].endMin !== ordered[1].startMin) throw new Error('A practical cannot cross a break.');
  }
  const rest = slots.filter(s => !group.includes(s));
  if (moved.some(a => rest.some(b => a.weekday === b.weekday && a.period === b.period &&
    (a.divisionId === b.divisionId || (a.professorId && a.professorId === b.professorId) || (a.roomId && a.roomId === b.roomId)))))
    throw new Error('This period is already occupied in this draft.');
  const replacements = new Map(group.map((s,i) => [s,moved[i]]));
  return slots.map(s => replacements.get(s) || s);
}
