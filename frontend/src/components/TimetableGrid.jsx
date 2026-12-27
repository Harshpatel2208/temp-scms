import { Fragment } from 'react';
import { Coffee } from 'lucide-react';
import { cn, WEEKDAYS } from '@/lib/utils';

const hue = (id) => (Number(id) * 47 + 13) % 360;
export const subjectStyle = (id, dashed) => ({
  background: `hsl(${hue(id)} 70% 50% / 0.14)`,
  borderColor: `hsl(${hue(id)} 65% 50% / ${dashed ? 0.9 : 0.45})`,
  borderStyle: dashed ? 'dashed' : 'solid',
});

/**
 * Weekly grid. `slots` need { weekday, period }. `cell(slot, weekday, period)` renders a filled cell;
 * `empty(weekday, period)` renders an empty one (return null for a plain blank).
 */
export function TimetableGrid({ periods, config, slots, cell, empty, onCellClick, selected, today = new Date().getDay(), className }) {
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
                    const entries = at.get(`${d}|${p.period}`) || [];
                    const isSel = selected && selected.weekday === d && selected.period === p.period;
                    return (
                      <td key={d} className={cn('h-[68px] p-1 align-top', d === today && 'bg-primary/[0.03]')}>
                        <div className={cn('flex h-full flex-col gap-1', isSel && 'ring-2 ring-accent ring-offset-1 ring-offset-card')}>
                          {entries.length ? entries.map((s, index) => (
                            <div key={s.id ?? s.draftIndex ?? `${s.subjectId}-${s.sessionId || ''}-${index}`}
                              onClick={onCellClick ? () => onCellClick(d, p.period, s) : undefined} role={onCellClick ? 'button' : undefined}
                              className={cn('w-full overflow-hidden rounded-md border p-1.5 text-xs', onCellClick && 'cursor-pointer')}
                              style={subjectStyle(s.subjectId, s.preview)}>
                              {cell(s, d, p.period)}
                            </div>
                          )) : <div onClick={onCellClick ? () => onCellClick(d, p.period, undefined) : undefined}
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
