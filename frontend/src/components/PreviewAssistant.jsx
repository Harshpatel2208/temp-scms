import { useState } from 'react';
import { Check, AlertTriangle } from 'lucide-react';
import { WEEKDAYS } from '@/lib/utils';

function issueType(item) {
  if (item.advisory) return 'Elective theory warning';
  const reason = (item.reason || '').toLowerCase();
  if (reason.includes('elective options need a shared free slot')) return 'Elective group needs a shared slot';
  if (reason.includes('no assigned professor') || reason.includes('no assigned faculty')) return 'Faculty not assigned';
  if (reason.includes('no compatible lab') || reason.includes('no available lab')) return 'Lab unavailable';
  if (reason.includes('classroom')) return 'Classroom unavailable';
  if (reason.includes('availability') || reason.includes('unavailable')) return 'Faculty unavailable';
  return item.type === 'lab' ? 'Practical not placed' : 'No free slot';
}

export function PreviewAssistant({ preview, divisions, subjects, onDivision, onSubject, onSlot }) {
  const [expanded,setExpanded]=useState(null);
  const groups = new Map();
  for (const item of preview.unplaced || []) {
    const type = issueType(item);
    if (!groups.has(type)) groups.set(type, { type, divisions: new Map(), subjects: new Set() });
    const group = groups.get(type);
    group.divisions.set(item.divisionId, (group.divisions.get(item.divisionId) || 0) + (item.missing || 0));
    const subject = subjects.find(s => s.id === item.subjectId);
    group.subjects.add(subject?.name || item.subjectCode || `Subject ${item.subjectId}`);
  }
  const report = preview.report;
  const conflicts = Object.entries(report?.conflicts || {}).filter(([, items]) => items.length);
  const labels = { professor: 'Faculty conflicts', classroom: 'Classroom conflicts', laboratory: 'Lab conflicts', batch: 'Division conflicts', availability:'Faculty unavailable' };
  const violations = report?.fixedClassrooms?.violations?.length || 0;
  const warnings = preview.workloadWarnings?.length || 0;
  const capacity = report?.laboratoryCapacity?.warnings?.length || 0;
  return <div className="space-y-2 text-xs">
    {report?.canApply && !preview.unplaced?.some(u=>!u.advisory)
      ? <p className={preview.unplaced?.length ? "flex items-center gap-1 text-warning" : "flex items-center gap-1 text-success"}>
          {preview.unplaced?.length ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {preview.unplaced?.length ? 'Publish allowed · elective theory needs review' : 'Ready to publish'}</p>
      : <p className="flex items-center gap-1 font-medium text-destructive"><AlertTriangle className="h-4 w-4" /> Apply blocked</p>}
    {[...groups.values()].some(g => g.type === 'Lab unavailable') &&
      <p className="text-muted-foreground">Check available lab rooms in Timetable Setup → Rooms.</p>}
    {[...groups.values()].some(g => g.type === 'Elective group needs a shared slot') &&
      <p className="text-muted-foreground">Check that each option has a different faculty member available at the same time.</p>}
    {[...groups.values()].some(g => g.type === 'Elective theory warning') &&
      <p className="text-warning">Elective theory periods remain unplaced. You can publish the scheduled periods now.</p>}
    {[...groups.values()].some(g => g.type === 'Faculty not assigned') &&
      <p className="text-muted-foreground">Assign faculty in Who teaches what.</p>}
    {[...groups.values()].map(g => <div key={g.type} className="rounded-md border p-2">
      <p className="font-medium">{g.type}</p>
      <div className="mt-1 flex flex-wrap gap-1">{[...g.divisions].map(([id, periods]) =>
        <button key={id} className="rounded bg-muted px-1.5 py-0.5 text-primary hover:underline" onClick={()=>{
          setExpanded(expanded===g.type+'|'+id?null:g.type+'|'+id);
          onDivision(id,(preview.unplaced||[]).filter(x=>x.divisionId===id && issueType(x)===g.type).map(x=>x.subjectId));
        }}>
          {divisions.find(d => d.id === id)?.name || id} · {periods}
        </button>)}</div>
      {[...g.divisions.keys()].filter(id=>expanded===g.type+'|'+id).map(id=><div key={id} className="mt-2 space-y-1">
        {(preview.unplaced||[]).filter(x=>x.divisionId===id && issueType(x)===g.type).map((x,i)=>{
          const subject=subjects.find(s=>s.id===x.subjectId);
          return <button key={i} className="block w-full rounded border px-2 py-1 text-left hover:bg-muted" onClick={()=>onSubject(id,x.subjectId)}>
            {subject?.name||x.subjectCode} · {x.missing} missing
          </button>;
        })}
      </div>)}
      <details className="mt-1 text-muted-foreground"><summary className="cursor-pointer">Subjects ({g.subjects.size})</summary>
        <div className="mt-1 space-y-1">{[...g.divisions.keys()].flatMap(id=>
          [...new Set((preview.unplaced||[]).filter(x=>x.divisionId===id && issueType(x)===g.type).map(x=>x.subjectId))].map(subjectId=>
            <button key={id+'|'+subjectId} className="block text-left text-primary hover:underline" onClick={()=>onSubject(id,subjectId)}>
              {divisions.find(d=>d.id===id)?.name} · {subjects.find(s=>s.id===subjectId)?.name || subjectId}
            </button>))}</div>
      </details>
    </div>)}
    {conflicts.map(([kind, items]) => <details key={kind} className="rounded-md border p-2 text-destructive">
      <summary className="cursor-pointer">{labels[kind] || kind}: {items.length}</summary>
      {items.flatMap((item,i)=>(item.first ? [item.first,item.second] : [item]).filter(Boolean).map((s,j)=>
        <button key={i+'|'+j} className="mt-1 block text-left text-primary hover:underline"
          onClick={()=>onSlot?.(s)}>
          {divisions.find(d=>d.id===s.divisionId)?.name || s.divisionName || s.divisionId} · {s.subjectName || subjects.find(x=>x.id===s.subjectId)?.name || s.subjectId} · {WEEKDAYS[s.weekday] || 'Day '+s.weekday} P{s.period}
        </button>))}
    </details>)}
    {!!violations && <p className="text-destructive">Fixed classroom violations: {violations}</p>}
    {!!warnings && <p className="text-warning">Faculty workload warnings: {warnings}</p>}
    {!!capacity && <p className="text-warning">Lab capacity warnings: {capacity}</p>}
  </div>;
}
