import { Fragment } from 'react';
import { Coffee } from 'lucide-react';
import { cn, WEEKDAYS } from '@/lib/utils';
import { periodsOnDay } from '@/lib/dayGrid';

const hue = (id) => (Number(id) * 47 + 13) % 360;
export const subjectStyle = (id, dashed) => ({
  background: `hsl(${hue(id)} 70% 50% / 0.14)`,
  borderColor: `hsl(${hue(id)} 65% 50% / ${dashed ? 0.9 : 0.45})`,
  borderStyle: dashed ? 'dashed' : 'solid',
});

export function SessionTag({ slot }) {
  if (slot.activity) return <span className="mb-1 inline-block rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground">Free study</span>;
  const lab = slot.sessionType === 'lab';
  return <span className={cn('mb-1 inline-block rounded px-1 text-[10px] font-medium',
    lab ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200')}>
    {lab ? `Practical${slot.batchKey ? ' · '+slot.batchKey : ''}` : 'Theory'}
  </span>;
}

/**
 * Weekly grid. `slots` need { weekday, period }. `cell(slot, weekday, period)` renders a filled cell;
 * `empty(weekday, period)` renders an empty one (return null for a plain blank).
 */
export function TimetableGrid({ periods, config, slots, cell, empty, onCellClick, selected, isHighlighted, groupElectives = false, today = new Date().getDay(), className }) {
  const days = [...config.workingDays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // Monday first
  const at = new Map();
  for (const s of slots) {
    const key = `${s.weekday}|${s.period}`;
    if (!at.has(key)) at.set(key, []);
    at.get(key).push(s);
  }
  return (
    <div className={cn('scroll-thin overflow-x-auto rounded-lg border bg-card', className)}>
      <table className="w-full min-w-[760px] table-fixed border-collapse text-left">
        <thead>
          <tr className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <th className="w-24 px-3 py-2 font-medium">Period</th>
            {days.map((d) => (
              <th key={d} className={cn('px-2 py-2 font-medium', d === today && 'text-primary')}>
                {WEEKDAYS[d]}{d === today && <span className="ml-1.5 rounded bg-primary/10 px-1 text-[9px] normal-case">today</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p, i) => {
            const prev = periods[i - 1];
            return (
              <Fragment key={p.period}>
                {prev && p.startMin > prev.endMin && (
                  <tr className="bg-muted/30"><td colSpan={days.length + 1} className="px-3 py-1 text-center text-[11px] text-muted-foreground"><Coffee className="mr-1.5 inline h-3 w-3" />Break {prev.end} – {p.start}</td></tr>
                )}
                <tr className="border-t">
                  <th scope="row" className="px-3 py-2 align-top"><p className="text-sm font-semibold">P{p.period}</p><p className="tabular text-[10px] font-normal text-muted-foreground">{p.start}–{p.end}</p></th>
                  {days.map((d) => {
                    if (p.period>periodsOnDay(config,d)) return <td key={d} className="bg-muted/40 p-2 text-center text-xs text-muted-foreground">—</td>;
                    const entries = at.get(`${d}|${p.period}`) || [];
                    const isSel = selected && selected.weekday === d && selected.period === p.period;
                    return (
                      <td key={d} className={cn('h-[68px] p-1 align-top', d === today && 'bg-primary/[0.03]')}>
                        <div className={cn('flex h-full flex-col gap-1', isSel && 'ring-2 ring-accent ring-offset-1 ring-offset-card')}>
                          {entries.length ? (()=>{
                            const groups = [];
                            for (const entry of entries) {
                              const group = groupElectives && entry.subjectKind === 'elective' && entry.pickCount === 1 &&
                                entry.groupId != null && entry.sessionType !== 'lab' ? entry.groupId : null;
                              const existing = group == null ? null : groups.find(g=>g.group===group);
                              if (existing) existing.items.push(entry);
                              else groups.push({group,items:[entry]});
                            }
                            return groups.map(({group,items},index)=>group==null ? (
                              <div key={items[0].id ?? items[0].draftIndex ?? index}
                                onClick={onCellClick ? ()=>onCellClick(d,p.period,items[0]) : undefined} role={onCellClick ? 'button' : undefined}
                                data-issue-highlight={isHighlighted?.(items[0]) || undefined}
                                className={cn('w-full overflow-hidden rounded-md border p-1.5 text-xs',onCellClick && 'cursor-pointer',isHighlighted?.(items[0]) && 'ring-2 ring-amber-500 ring-offset-1 bg-amber-100')}
                                style={subjectStyle(items[0].subjectId,items[0].preview)}>{cell(items[0],d,p.period)}</div>
                            ) : <div key={'group-'+group} className="rounded-md border border-primary/40 bg-primary/5 p-1.5 text-xs">
                              <p className="mb-1 text-[10px] font-semibold text-primary">{items[0].groupName || 'Elective'} · Choose 1</p>
                              {items.map((entry,i)=><div key={entry.subjectId+'|'+i}>
                                {i>0 && <p className="my-0.5 text-[10px] font-medium text-muted-foreground">OR</p>}
                                <div role={onCellClick ? 'button' : undefined} onClick={onCellClick ? ()=>onCellClick(d,p.period,entry) : undefined}
                                  data-issue-highlight={isHighlighted?.(entry) || undefined}
                                  className={cn('rounded px-1 py-0.5',onCellClick && 'cursor-pointer hover:bg-primary/10',isHighlighted?.(entry) && 'ring-2 ring-amber-500 bg-amber-100')}>{cell(entry,d,p.period)}</div>
                              </div>)}
                            </div>);
                          })() : <div onClick={onCellClick ? () => onCellClick(d, p.period, undefined) : undefined}
                            role={onCellClick ? 'button' : undefined}
                            className={cn('h-full w-full rounded-md', onCellClick && 'cursor-pointer border border-dashed border-transparent hover:border-border hover:bg-muted/40')}>
                            {empty?.(d, p.period)}
                          </div>}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
