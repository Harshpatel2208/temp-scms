// Display-only study periods. These never count towards subject quotas or
import { periodsOnDay } from './dayGrid.js';
// reserve faculty/rooms. Only call for a complete preview or published grid.
export function withFreeActivities(slots, config, periods, subjects = []) {
  if (!config || !periods?.length) return slots;
  const project=subjects.find(s=>/^(?:(?:major|minor|final year) )?project(?: \d+)?$/i.test(s.name?.trim() || ''));
  const library=subjects.find(s=>/^library(?: \d+)?$/i.test(s.name?.trim() || ''));
  const occupied=new Set(slots.map(s=>`${s.weekday}|${s.period}`));
  const free=[];
  for (const day of config.workingDays) for (const p of periods) {
    if (p.period>periodsOnDay(config,day)) continue;
    if (occupied.has(`${day}|${p.period}`)) continue;
    const useProject=!!project && (!library || (day+p.period)%2===0);
    const name=useProject ? project.name : library?.name || 'Library / self-study';
    free.push({weekday:day,period:p.period,subjectId:useProject ? -1 : -2,
      subjectName:name,sessionType:'activity',activity:true,professorName:'',roomName:null});
  }
  return [...slots,...free];
}
