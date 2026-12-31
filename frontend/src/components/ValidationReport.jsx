import { Badge } from '@/components/ui/badge';
import { WEEKDAYS } from '@/lib/utils';

const CONFLICT_LABELS = {
  professor: 'Professor conflicts',
  classroom: 'Classroom conflicts',
  laboratory: 'Laboratory conflicts',
  batch: 'Batch conflicts',
};

export function ValidationReport({ report, subjects, divisions }) {
  if (!report) return null;
  const describe = x => {
    if (!x) return 'Details unavailable';
    const subject = x.subjectName || subjects.find(s=>s.id===x.subjectId)?.name || (x.subjectId ? `Subject ${x.subjectId}` : '');
    const divisionName = x.divisionName || divisions.find(d=>d.id===x.divisionId)?.name;
    return [
      subject,
      divisionName ? `Division ${divisionName}` : (x.divisionId ? `Division ${x.divisionId}` : ''),
      x.batchNumber ? `Batch ${x.batchNumber}` : x.batchKey || '',
      x.weekday != null ? `${WEEKDAYS[x.weekday]} P${x.period}` : '',
      x.professorName || (x.professorId ? `Professor ${x.professorId}` : ''),
      x.roomName || '',
    ].filter(Boolean).join(' · ');
  };
  const rows = [
    ['Theory requirements',report.theory.complete?'Complete':'Incomplete',report.theory.missing],
    ['Practical requirements',report.practical.complete?'Complete':'Incomplete',report.practical.missing],
    ['Professor workload',report.workload.valid?'Valid':'Warning',[]],
    ['Fixed classrooms',report.fixedClassrooms.valid?'Valid':'Violation',report.fixedClassrooms.violations],
    ['Laboratory capacity',report.laboratoryCapacity.valid?'Valid':'Warning',report.laboratoryCapacity.warnings],
  ];
  return <div className="w-full space-y-3 rounded-lg border bg-card p-4">
    <div className="flex items-center justify-between gap-2"><p className="font-semibold">Timetable validation report</p>
      <Badge tone={report.canApply?'success':'danger'}>{report.canApply?'Requirements met':'Apply blocked'}</Badge></div>
    {report.quotaMismatch && <p className="text-xs text-destructive">Scheduled periods differ from the required totals. Correct the draft before publishing.</p>}
    {!!report.theory.warnings?.length && <div className="rounded border border-amber-400/50 bg-amber-100 p-2 text-xs text-amber-950">
      <p className="font-medium">Elective theory warnings · publishing allowed</p>
      {report.theory.warnings.map((w,i)=><p key={i}>{describe(w)} · {w.missing} period(s) missing</p>)}
    </div>}
    {rows.map(([name,status,details])=><div key={name} className="border-t pt-2 text-sm">
      <div className="flex justify-between gap-2"><span>{name}</span><span className={status==='Warning'?'text-yellow-700':status==='Incomplete'||status==='Violation'?'text-destructive':'text-success'}>{status}</span></div>
      {details.map((d,i)=><p key={i} className="mt-1 text-xs text-muted-foreground">{describe(d)} {d.reason ? `· ${d.reason}` : ''} {d.missing ? `· ${d.missing} period(s) missing` : ''} {d.excess ? `· ${d.excess} extra period(s)` : ''} {d.batchSize ? `· ${d.batchSize} / ${d.capacity} seats` : ''}</p>)}
      {name==='Professor workload' && report.workload.warnings.map(w=><div key={w.professorId} className="mt-1 text-xs text-destructive">
        <p>{w.name}: {w.assigned} / {w.limit} hours</p>
        {w.sessions?.map((s,i)=><p key={i}>{subjects.find(x=>x.id===s.subjectId)?.name || `Subject ${s.subjectId}`} · {WEEKDAYS[s.weekday]} P{s.period}
          {s.replacements?.length ? ` · Suggested: ${s.replacements.slice(0,3).map(t=>`${t.name} (${t.assigned}/${t.limit}h)`).join(', ')}` : ' · No free replacement'}</p>)}
      </div>)}
    </div>)}
    <div className="border-t pt-2 text-sm"><p className="font-medium">Hard conflicts</p>
      {Object.entries(report.conflicts).map(([kind,items])=><div key={kind}>
        <p className={items.length?'text-destructive':'text-muted-foreground'}>{CONFLICT_LABELS[kind] || kind}: {items.length}</p>
        {items.map((p,i)=><p key={i} className="text-xs text-destructive">{p.first ? `${describe(p.first)} ↔ ${describe(p.second)}` : describe(p)}</p>)}
      </div>)}
    </div>
    {report.hardCount===0 && report.canApply && !report.workload.warnings.length && report.laboratoryCapacity.valid &&
      <p className="border-t pt-2 text-xs text-success">All mandatory requirements are met and all hard-conflict counts are zero.</p>}
  </div>;
}
