import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, DoorOpen, Layers, Pencil, Plus, Save, ShieldCheck, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Switch } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Tabs } from '@/components/ui/tabs';
import { cn, WEEKDAYS } from '@/lib/utils';

const SORT_OPTIONS = [['name', 'Name, then surname (A–Z)'], ['surname', 'Surname, then name (A–Z)'], ['enrollment', 'Enrollment number']];
const parseNames = (txt) => [...new Set(txt.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))];
const range = (n) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i)).join(', ');

/** Create several divisions (A, B, C …) for a department — for chosen semesters or all of them. */
function BulkDialog({ classes, initialDept, onClose, firstOnly = false }) {
  const toast = useToast(); const qc = useQueryClient();
  const depts = [...new Map(classes.map((c) => [c.deptId, c.deptCode])).entries()];
  const [deptId, setDeptId] = useState(initialDept || depts[0]?.[0] || '');
  const [sems, setSems] = useState(firstOnly ? [1] : null); // null = every semester of the department
  const [names, setNames] = useState('A, B, C');
  const [dist, setDist] = useState('unassigned');
  const [sort, setSort] = useState('name');
  const dc = classes.filter((c) => c.deptId === +deptId);
  const list = parseNames(names);
  const bad = list.filter((n) => !/^[A-Z0-9]{1,6}$/.test(n));
  const chosen = sems ?? dc.filter((c) => c.students > 0 || c.subjects > 0 || c.divisions.length > 0).map((c) => c.semester);
  const run = useMutation({
    mutationFn: () => api.post('/timetable/divisions/bulk', { deptId: +deptId, ...(sems && { semesters: sems }), names: list, distribute: dist, sortBy: sort }),
    onSuccess: (r) => { toast.success(`${r.created} division(s) created`, r.assigned ? `${r.assigned} students assigned` : undefined); qc.invalidateQueries({ queryKey: ['tt'] }); onClose(); },
    onError: (e) => toast.error(e.message, e.details?.map((d) => d.message).join(' · ')),
  });
  return (
    <Dialog open onClose={onClose} title="Add divisions" className="max-w-xl" description="Create several divisions at once for a department. Divisions that already exist are left alone."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={run.isPending} disabled={!deptId || !list.length || bad.length || !chosen.length} onClick={() => run.mutate()}>Create {list.length} division{list.length === 1 ? '' : 's'} × {chosen.length} semester{chosen.length === 1 ? '' : 's'}</Button></>}>
      <div className="space-y-4">
        <Field label="Department"><Select value={deptId} onChange={(e) => { setDeptId(e.target.value); setSems(firstOnly ? [1] : null); }}>{depts.map(([id, code]) => <option key={id} value={id}>{code}</option>)}</Select></Field>
        <Field label="Semesters">
          {firstOnly ? <p className="rounded-lg border bg-muted/40 px-3 py-1.5 text-sm">Semester 1 — the new intake</p> : (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setSems(null)} className={cn('rounded-lg border px-3 py-1.5 text-sm', sems === null ? 'border-primary bg-primary/10 font-medium text-primary' : 'text-muted-foreground')}>Semesters that have students/subjects</button>
            <button type="button" onClick={() => setSems(dc.map((c) => c.semester))} className={cn('rounded-lg border px-3 py-1.5 text-sm', sems && sems.length === dc.length ? 'border-primary bg-primary/10 font-medium text-primary' : 'text-muted-foreground')}>All semesters (1–{dc.length || 8})</button>
            {dc.map((c) => { const on = sems?.includes(c.semester); return <button type="button" key={c.semester} onClick={() => setSems(on ? sems.filter((x) => x !== c.semester) : [...(sems || []), c.semester].sort((a, b) => a - b))} className={cn('rounded-lg border px-3 py-1.5 text-sm', on ? 'border-primary bg-primary/10 font-medium text-primary' : 'text-muted-foreground')}>Semester {c.semester}</button>; })}
          </div>
          )}
        </Field>
        <Field label="Division names" error={bad.length ? `Use 1-6 letters/digits: ${bad.join(', ')}` : undefined} hint="Separate with commas, e.g. A, B, C, D">
          {(id) => (<div className="space-y-2"><Input id={id} value={names} onChange={(e) => setNames(e.target.value)} />
            <div className="flex flex-wrap gap-1.5">{[2, 3, 4, 5, 6].map((n) => <button type="button" key={n} onClick={() => setNames(range(n))} className="rounded-md border px-2 py-0.5 text-xs hover:bg-muted">{n} divisions ({range(n).replace(/, /g, '')})</button>)}</div></div>)}
        </Field>
        <Field label="Students" hint={{ none: 'Only create the divisions — move students afterwards.', unassigned: 'Students without a division (new admissions) are spread over the emptiest divisions. Divisions are permanent: nobody who already has one is moved.' }[dist]}>
          <Select value={dist} onChange={(e) => setDist(e.target.value)}><option value="unassigned">Fill with students who have no division</option><option value="none">Don't assign students</option></Select>
        </Field>
        {dist !== 'none' && (
          <Field label="Order students by" hint="Division A gets the first block in this order, B the next… e.g. A = Aarav…Karan, B = Kavya…Zoya">
            <Select value={sort} onChange={(e) => setSort(e.target.value)}>{SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          </Field>
        )}
      </div>
    </Dialog>
  );
}

function RenameDialog({ division, onClose }) {
  const toast = useToast(); const qc = useQueryClient(); const [name, setName] = useState(division.name);
  const save = useMutation({ mutationFn: () => api.patch(`/timetable/divisions/${division.id}`, { name }), onSuccess: () => { toast.success('Division renamed'); qc.invalidateQueries({ queryKey: ['tt'] }); onClose(); }, onError: (e) => toast.error(e.message, e.code === 'DUPLICATE' ? undefined : e.details?.map((d) => d.message).join(' · ')) });
  return (
    <Dialog open onClose={onClose} title={`Rename division ${division.name}`} description="Students, teachers and the timetable stay attached." footer={<Button loading={save.isPending} disabled={!name.trim() || name.trim().toUpperCase() === division.name} onClick={() => save.mutate()}>Save</Button>}>
      <Field label="New name" hint="1-6 letters or digits"><Input value={name} maxLength={6} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
    </Dialog>
  );
}

/** Move individual students into this division (or out of any division). */
function StudentsDialog({ division, cls, onClose }) {
  const toast = useToast(); const qc = useQueryClient();
  const [sort, setSort] = useState('name');
  const q = useQuery({ queryKey: ['tt', 'div-students', division.id, sort], queryFn: () => api.get(`/timetable/divisions/${division.id}/students`, { sort }), placeholderData: (p) => p });
  const [sel, setSel] = useState(new Set()); const [filter, setFilter] = useState(''); const [reason, setReason] = useState('');
  // anyone who already has a (different) division can be moved too, to fix a mistake — that needs a reason
  const fixedPicked = (q.data?.students || []).some((s) => sel.has(s.id) && s.divisionId && !s.detained);
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const move = useMutation({
    mutationFn: (divisionId) => api.put('/timetable/students/division', { studentIds: [...sel], divisionId, ...(divisionId === null && { deptId: cls.deptId, semester: cls.semester }), ...(fixedPicked && { reason: reason.trim() }) }),
    onSuccess: (r) => { toast.success(`${r.moved} student(s) updated`); setSel(new Set()); setReason(''); qc.invalidateQueries({ queryKey: ['tt'] }); },
    onError: (e) => toast.error(e.message),
  });
  const students = (q.data?.students || []).filter((s) => !filter || `${s.full_name} ${s.enrollment_no}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Dialog open onClose={onClose} title={`Students — ${cls.deptCode} S${cls.semester}`} className="max-w-2xl" description={`Tick the students to put into Division ${division.name}. Students who already have another division can be moved too — use this to correct a mistake and give a short reason.`}
      footer={<><Button disabled={!sel.size || (fixedPicked && reason.trim().length < 3)} loading={move.isPending} onClick={() => move.mutate(division.id)}>Move {sel.size || ''} to Division {division.name}</Button></>}>
      {!q.data ? <Skeleton className="h-48" /> : (<div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2"><Input className="max-w-xs" placeholder="Find student…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <Select className="w-52" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort students">{SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>Sort: {l}</option>)}</Select>
          <Button size="sm" variant="outline" onClick={() => setSel(new Set(q.data.students.filter((s) => !s.divisionId || s.detained).map((s) => s.id)))}>Select unassigned / detained</Button><Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button></div>
        <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border scroll-thin">
          {students.map((s) => (
            <li key={s.id}><label className={cn('flex items-center gap-3 px-3 py-2', s.divisionId === division.id ? 'opacity-60' : 'cursor-pointer hover:bg-muted/50')}><input type="checkbox" disabled={s.divisionId === division.id} checked={sel.has(s.id)} onChange={() => toggle(s.id)} />
              <span className="flex-1 text-sm">{s.full_name}</span><span className="font-mono text-[11px] text-muted-foreground">{s.enrollment_no}</span>
              {s.detained && <Badge tone="warning">detained</Badge>}{s.divisionId ? <Badge tone={s.divisionId === division.id ? 'primary' : 'neutral'}>Div {s.divisionName}</Badge> : <Badge tone="warning">none</Badge>}</label></li>))}
        </ul>
        {fixedPicked && <Field label="Reason for moving students who already have a division" hint="Saved in the audit log"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Put in the wrong division at admission" /></Field>}</div>)}
    </Dialog>
  );
}

function Divisions() {
  const toast = useToast(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tt', 'classes', true], queryFn: () => api.get('/timetable/classes', { all: 1 }) });
  const [dept, setDept] = useState('');
  const [target, setTarget] = useState(null); const [count, setCount] = useState(2);
  const [bulk, setBulk] = useState(null); const [one, setOne] = useState(null); const [oneName, setOneName] = useState(''); const [splitSort, setSplitSort] = useState('name');
  const [ren, setRen] = useState(null); const [stu, setStu] = useState(null);
  const inv = () => qc.invalidateQueries({ queryKey: ['tt'] });
  const split = useMutation({ mutationFn: () => api.post('/timetable/divisions/auto-split', { deptId: target.deptId, semester: target.semester, count: +count, sortBy: splitSort }), onSuccess: (r) => { toast.success(`${r.divisions} divisions, ${r.students} students assigned`); setTarget(null); inv(); }, onError: toast.error });
  const add = useMutation({ mutationFn: () => api.post('/timetable/divisions', { deptId: one.deptId, semester: one.semester, name: oneName }), onSuccess: (r) => { toast.success(`Division ${r.name} added`); setOne(null); setOneName(''); inv(); }, onError: (e) => toast.error(e.message) });
  const rm = useMutation({ mutationFn: (id) => api.del(`/timetable/divisions/${id}`), onSuccess: inv, onError: toast.error });
  if (q.isLoading) return <Skeleton className="h-64" />;
  const depts = [...new Map(q.data.map((c) => [c.deptId, c.deptCode])).entries()];
  const shown = q.data.filter((c) => c.semester === 1 && (!dept || c.deptId === +dept)); // only the new intake: divisions are permanent, so later semesters are never re-split
  return (<>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <Select className="w-52" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department"><option value="">All departments</option>{depts.map(([id, code]) => <option key={id} value={id}>{code}</option>)}</Select>
      <p className="max-w-md text-xs text-muted-foreground">New intake only (semester 1). Divide the new students into divisions once — they keep their division for the whole degree. Older batches are under “Batches &amp; classes”.</p>
      <Button onClick={() => setBulk(dept ? +dept : '')}><Plus className="h-4 w-4" />Add divisions</Button>
    </div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {shown.map((c) => (
        <Card key={`${c.deptId}-${c.semester}`}><CardContent className="space-y-3">
          <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{c.deptCode} · Semester {c.semester}</p><p className="text-xs text-muted-foreground">{c.students} students · {c.subjects} subjects{c.students === 0 && c.subjects === 0 ? ' · nothing here yet' : ''}</p></div>
            <div className="flex gap-1"><Button size="sm" variant="soft" onClick={() => { setOne(c); setOneName(''); }}><Plus className="h-3.5 w-3.5" />Add</Button><Button size="sm" variant="ghost" title="Split all students evenly into N divisions" onClick={() => { setTarget(c); setCount(Math.max(2, c.divisions.length)); }}><Layers className="h-3.5 w-3.5" />Split</Button></div></div>
          {c.divisions.length === 0 ? <p className="text-xs text-warning">{c.students === 0 && c.subjects === 0 ? 'No students or subjects yet — you can still add divisions in advance.' : 'No divisions yet — no timetable can be generated.'}</p> : (
            <div className="flex flex-wrap gap-2">{c.divisions.map((d) => (
              <span key={d.id} className="flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs"><b className="text-sm">{d.name}</b><span className="text-muted-foreground">{d.students} students · {d.slots} lectures{d.mentorName ? ` · class teacher ${d.mentorName}` : ' · no class teacher'}</span>
                <FixedClassroomPicker division={d} />
                <button aria-label={`Students of division ${d.name}`} title="Move students" className="text-muted-foreground hover:text-primary" onClick={() => setStu({ division: d, cls: c })}><Users className="h-3.5 w-3.5" /></button>
                <button aria-label={`Rename division ${d.name}`} title="Rename" className="text-muted-foreground hover:text-primary" onClick={() => setRen(d)}><Pencil className="h-3 w-3" /></button>
                <button aria-label={`Delete division ${d.name}`} title="Delete" className="text-muted-foreground hover:text-destructive" onClick={() => confirm(`Delete division ${d.name}? Its timetable and teacher assignments are removed and its students become unassigned.`) && rm.mutate(d.id)}><Trash2 className="h-3 w-3" /></button></span>))}</div>)}
        </CardContent></Card>
      ))}
    </div>
    {bulk !== null && <BulkDialog classes={q.data} initialDept={bulk} firstOnly onClose={() => setBulk(null)} />}
    {ren && <RenameDialog division={ren} onClose={() => setRen(null)} />}
    {stu && <StudentsDialog division={stu.division} cls={stu.cls} onClose={() => setStu(null)} />}
    <Dialog open={!!one} onClose={() => setOne(null)} title={`Add a division to ${one?.deptCode} semester ${one?.semester}`} footer={<Button loading={add.isPending} disabled={!oneName.trim()} onClick={() => add.mutate()}>Add division</Button>}>
      <Field label="Division name" hint="1-6 letters or digits, e.g. C"><Input value={oneName} maxLength={6} onChange={(e) => setOneName(e.target.value)} autoFocus /></Field>
    </Dialog>
    <Dialog open={!!target} onClose={() => setTarget(null)} title={`Split ${target?.deptCode} semester ${target?.semester} evenly`} description="Creates divisions A, B, C… if missing and places the students who have no division yet into equal blocks in the order you choose. Students who already have a division are never moved."
      footer={<><Button variant="outline" onClick={() => setTarget(null)}>Cancel</Button><Button loading={split.isPending} onClick={() => split.mutate()}>Split & assign</Button></>}>
      <div className="space-y-4">
        <Field label="Number of divisions" hint={`${target?.students} students → about ${Math.ceil((target?.students || 0) / (+count || 1))} per division`}><Input type="number" min={1} max={8} value={count} onChange={(e) => setCount(e.target.value)} /></Field>
        <Field label="Order students by" hint="A gets the first block in this order, B the next…"><Select value={splitSort} onChange={(e) => setSplitSort(e.target.value)}>{SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      </div>
    </Dialog></>);
}

/** Every admission batch (e.g. 2025–29 for a 4-year degree, 2025–28 for a 3-year BCA, 2025–27 for a 2-year MCA) with its divisions; click one for its students. */
/** Fix a wrong division for one student: pick another division of the same class and say why. */
function ChangeDivisionDialog({ student, deptId, onClose }) {
  const toast = useToast(); const qc = useQueryClient(); const [to, setTo] = useState(''); const [reason, setReason] = useState('');
  const classes = useQuery({ queryKey: ['tt', 'classes', true], queryFn: () => api.get('/timetable/classes', { all: 1 }) });
  const options = (classes.data?.find((c) => c.deptId === deptId && c.semester === student.semester)?.divisions || []).filter((d) => d.name !== student.division_name);
  const save = useMutation({
    mutationFn: () => api.put('/timetable/students/division', { studentIds: [student.id], divisionId: +to, reason: reason.trim() }),
    onSuccess: () => { toast.success(`${student.full_name} moved`); qc.invalidateQueries({ queryKey: ['tt'] }); onClose(); }, onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onClose={onClose} title={`Change division — ${student.full_name}`} description={`${student.enrollment_no} · semester ${student.semester} · now ${student.division_name ? `Division ${student.division_name}` : 'no division'}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!to || reason.trim().length < 3} onClick={() => save.mutate()}>Move student</Button></>}>
      <div className="space-y-4">
        <Field label="Move to"><Select value={to} onChange={(e) => setTo(e.target.value)}><option value="">{classes.isLoading ? 'Loading…' : options.length ? 'Choose a division…' : 'No other division in this class'}</option>{options.map((d) => <option key={d.id} value={d.id}>Division {d.name} ({d.students} students)</option>)}</Select></Field>
        <Field label="Reason" hint="Saved in the audit log"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Put in the wrong division at admission" /></Field>
      </div>
    </Dialog>
  );
}

function BatchStudents({ batch, onClose }) {
  const [move, setMove] = useState(null);
  const q = useQuery({ queryKey: ['tt', 'batch-students', batch.deptId, batch.programId, batch.batchYear], queryFn: () => api.get('/timetable/batches/students', { deptId: batch.deptId, batchYear: batch.batchYear, ...(batch.programId && { programId: batch.programId }) }) });
  const [filter, setFilter] = useState('');
  const list = (q.data || []).filter((s) => !filter || `${s.full_name} ${s.enrollment_no}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Dialog open onClose={onClose} className="max-w-2xl" title={`${batch.programName} · batch ${batch.label}`} description={`${batch.students} students · ${batch.minSemester === batch.maxSemester ? `semester ${batch.minSemester}` : `semesters ${batch.minSemester}–${batch.maxSemester}`} of ${batch.durationSemesters}`}>
      {!q.data ? <Skeleton className="h-48" /> : (<div className="space-y-3">
        <Input className="max-w-xs" placeholder="Find student…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border scroll-thin">
          {list.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm"><span className="flex-1">{s.full_name}</span><span className="font-mono text-[11px] text-muted-foreground">{s.enrollment_no}</span>
              <Badge tone="neutral">Sem {s.semester}</Badge>{s.detained && <Badge tone="warning">detained</Badge>}{s.division_name ? <Badge tone="primary">Div {s.division_name}</Badge> : <Badge tone="warning">no division</Badge>}<Button size="sm" variant="ghost" onClick={() => setMove(s)}>Change</Button></li>))}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No students match.</li>}
        </ul></div>)}
      {move && <ChangeDivisionDialog student={move} deptId={batch.deptId} onClose={() => setMove(null)} />}
    </Dialog>
  );
}

function Batches() {
  const q = useQuery({ queryKey: ['tt', 'batches'], queryFn: () => api.get('/timetable/batches') });
  const [open, setOpen] = useState(null);
  if (q.isLoading) return <Skeleton className="h-64" />;
    const programs = [...q.data.reduce((m, b) => { const k = `${b.deptId}-${b.programId ?? 'x'}`; (m.get(k) || m.set(k, { ...b, batches: [] }).get(k)).batches.push(b); return m; }, new Map()).values()];
  if (!q.data.length) return <EmptyState icon={Users} title="No students yet" hint="Batches appear here once students are onboarded." />;
  return (<>
    <div className="grid gap-3 lg:grid-cols-2">
      {programs.map((p) => (
        <Card key={`${p.deptId}-${p.programId}`}>
          <CardHeader><div><CardTitle>{p.programName}</CardTitle><CardDescription>{p.programCode} · {p.years}-year programme ({p.durationSemesters} semesters)</CardDescription></div></CardHeader>
          <CardContent className="space-y-2">
            {p.batches.map((b) => (
              <button type="button" key={b.batchYear} onClick={() => setOpen(b)} className="w-full rounded-xl border p-3 text-left transition hover:border-primary hover:bg-primary/5">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-base font-semibold">{b.label}</p>
                  <p className="text-xs text-muted-foreground">{b.minSemester === b.maxSemester ? `Semester ${b.minSemester}` : `Semesters ${b.minSemester}–${b.maxSemester}`} of {b.durationSemesters} · {b.students} students</p></div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {b.divisions.map((d) => <Badge key={d.name} tone="primary">Div {d.name} · {d.students}</Badge>)}
                  {b.unassigned > 0 && <Badge tone="warning">{b.unassigned} without division</Badge>}
                  {b.detained > 0 && <Badge tone="warning">{b.detained} detained</Badge>}
                </div>
              </button>))}
          </CardContent>
        </Card>))}
    </div>
    {open && <BatchStudents batch={open} onClose={() => setOpen(null)} />}
  </>);
}

function GridSettings() {
  const toast = useToast(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tt', 'config'], queryFn: () => api.get('/timetable/config') });
  const [f, setF] = useState(null);
  useEffect(() => { if (q.data) setF(structuredClone(q.data.config)); }, [q.data]);
  const save = useMutation({ mutationFn: (removeInvalid=false) => {
    const dailyPeriods=Object.fromEntries(f.workingDays.map(d=>[d,+(f.dailyPeriods?.[d] ?? (d===6 ? 4 : f.periodsPerDay))]));
    return api.put('/timetable/config'+(removeInvalid ? '?removeInvalid=1' : ''), { ...f, dailyPeriods,
      periodsPerDay:Math.max(...Object.values(dailyPeriods)), periodMinutes:+f.periodMinutes,
      breaks:f.breaks.map(b=>({afterPeriod:+b.afterPeriod,minutes:+b.minutes})) });
  }, onSuccess: (r) => { toast.success('Timetable grid saved', r.removedSlots ? `${r.removedSlots} out-of-range periods removed. Regenerate affected timetables.` : undefined); qc.invalidateQueries({ queryKey: ['tt'] }); },
  onError: (e) => {
    if (e.code==='DAY_LIMIT_REMOVAL') {
      if (confirm(e.message+' This permanently removes those saved periods. Continue?')) save.mutate(true);
    } else toast.error(e.message, Array.isArray(e.details) ? e.details.map(d=>d.message).join(' · ') : undefined);
  } });
  if (!f) return <Skeleton className="h-64" />;
  const toggleDay = (d) => setF((s) => ({ ...s, dailyPeriods:{...s.dailyPeriods,[d]:s.dailyPeriods?.[d] ?? (d===6 ? 4 : 6)},
    workingDays: s.workingDays.includes(d) ? s.workingDays.filter((x) => x !== d) : [...s.workingDays, d].sort() }));
  return (
    <Card><CardHeader><div><CardTitle>Day layout</CardTitle><CardDescription>Applies to every division, professor and student. Removing saved periods requires confirmation.</CardDescription></div><Button onClick={() => save.mutate(false)} loading={save.isPending}><Save className="h-4 w-4" />Save</Button></CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="First period starts"><Input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} /></Field>
          <Field label="Period length (minutes)"><Input type="number" min={20} max={180} step={5} value={f.periodMinutes} onChange={(e) => setF({ ...f, periodMinutes: e.target.value })} /></Field>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between"><p className="text-sm font-medium">Breaks</p><Button size="sm" variant="outline" onClick={() => setF({ ...f, breaks: [...f.breaks, { afterPeriod: 1, minutes: 15 }] })}><Plus className="h-3.5 w-3.5" />Add break</Button></div>
          {f.breaks.map((b, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">After period <Input className="w-20" type="number" min={1} value={b.afterPeriod} onChange={(e) => setF({ ...f, breaks: f.breaks.map((x, j) => (j === i ? { ...x, afterPeriod: e.target.value } : x)) })} /> for <Input className="w-20" type="number" min={5} step={5} value={b.minutes} onChange={(e) => setF({ ...f, breaks: f.breaks.map((x, j) => (j === i ? { ...x, minutes: e.target.value } : x)) })} /> min
              <Button size="icon" variant="ghost" onClick={() => setF({ ...f, breaks: f.breaks.filter((_, j) => j !== i) })} aria-label="Remove break"><Trash2 className="h-4 w-4 text-destructive" /></Button></div>))}
        </div>
        <div className="space-y-2"><p className="text-sm font-medium">Working days</p>
          <div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} onClick={() => toggleDay(d)} className={cn('rounded-lg border px-3 py-1.5 text-sm', f.workingDays.includes(d) ? 'border-primary bg-primary/10 font-medium text-primary' : 'text-muted-foreground')}>{WEEKDAYS[d]}</button>)}</div></div>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[...f.workingDays].sort((a,b)=>(a+6)%7-(b+6)%7).map(d=><Field key={d} label={WEEKDAYS[d]+' periods'}>
            <Input type="number" min={1} max={12} value={f.dailyPeriods?.[d] ?? (d===6 ? 4 : f.periodsPerDay)}
              onChange={e=>setF({...f,dailyPeriods:{...f.dailyPeriods,[d]:e.target.value}})} />
          </Field>)}
        </div>
        {q.data && <div className="rounded-lg bg-muted/50 p-3 text-xs"><p className="mb-1 font-medium">Current periods</p><p className="tabular text-muted-foreground">{q.data.periods.map((p) => `P${p.period} ${p.start}–${p.end}`).join('  ·  ')}</p></div>}
      </CardContent></Card>
  );
}

function Rooms() {
  const toast = useToast(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tt', 'rooms'], queryFn: () => api.get('/timetable/rooms') });
  const subjects = useQuery({ queryKey: ['admin','subjects','',''], queryFn:()=>api.get('/admin/subjects') });
  const blank = { name: '', code:'', capacity: 35, roomType:'CLASSROOM', available:true, subjectIds:[] };
  const [f, setF] = useState(blank);
  const [editing,setEditing] = useState(null);
  const add = useMutation({ mutationFn: () => {
    const body = {...f, code:f.code || f.name, capacity:+f.capacity};
    return editing ? api.put('/timetable/rooms/'+editing,body) : api.post('/timetable/rooms',body);
  }, onSuccess: () => { setF(blank); setEditing(null); qc.invalidateQueries({ queryKey: ['tt'] }); }, onError: toast.error });
  const rm = useMutation({ mutationFn: (id) => api.del(`/timetable/rooms/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['tt', 'rooms'] }), onError: toast.error });
  return (
    <Card><CardHeader><div><CardTitle>Classrooms and laboratories</CardTitle><CardDescription>Configure room types, capacities and compatible subjects.</CardDescription></div></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={e=>setF({...f,name:e.target.value})} /></Field>
          <Field label="Room code"><Input value={f.code} onChange={e=>setF({...f,code:e.target.value})} /></Field>
          <Field label="Room type"><Select value={f.roomType} onChange={e=>setF({...f,roomType:e.target.value,subjectIds:[]})}>
            {['CLASSROOM','COMPUTER_LAB','PRACTICAL_LAB','OTHER_LAB'].map(t=><option key={t} value={t}>{t.replaceAll('_',' ')}</option>)}
          </Select></Field>
          <Field label="Capacity"><Input type="number" min={1} max={2000} value={f.capacity} onChange={e=>setF({...f,capacity:e.target.value})} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.available} onChange={e=>setF({...f,available:e.target.checked})}/> Available</label>
          {f.roomType!=='CLASSROOM' && <Field label="Compatible subjects" hint="Select none to allow any subject of this lab type.">
            <select multiple className="w-full rounded border bg-card p-2 text-sm" value={f.subjectIds.map(String)}
              onChange={e=>setF({...f,subjectIds:[...e.target.selectedOptions].map(o=>+o.value)})}>
              {(subjects.data || []).map(s=><option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </select></Field>}
          <div className="flex gap-2"><Button onClick={()=>add.mutate()} disabled={!f.name || !Number.isInteger(+f.capacity) || +f.capacity<1} loading={add.isPending}>{editing?'Save':'Add room'}</Button>
            {editing && <Button variant="outline" onClick={()=>{setEditing(null);setF(blank);}}>Cancel</Button>}</div>
        </div>
        <div className="flex flex-wrap gap-2">{(q.data || []).map((r) => <span key={r.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs"><DoorOpen className="h-3 w-3 text-muted-foreground" />{r.name}<span className="text-muted-foreground">{r.room_type} · {r.capacity}{!r.is_available?' · Unavailable':''}</span>
          <button aria-label={'Edit '+r.name} onClick={()=>{setEditing(r.id);setF({name:r.name,code:r.room_code || '',capacity:r.capacity,roomType:r.room_type,available:r.is_available,subjectIds:r.subjectIds || []});}}><Pencil className="h-3 w-3" /></button>
          <button aria-label={`Delete ${r.name}`} onClick={() => rm.mutate(r.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3 w-3" /></button></span>)}</div>
      </CardContent></Card>
  );
}

function Permissions() {
  const toast = useToast(); const qc = useQueryClient();
  const list = useQuery({ queryKey: ['tt', 'perms'], queryFn: () => api.get('/timetable/permissions') });
  const profs = useQuery({ queryKey: ['admin', 'professors'], queryFn: () => api.get('/admin/professors') });
  const depts = useQuery({ queryKey: ['admin', 'departments'], queryFn: () => api.get('/admin/departments') });
  const [f, setF] = useState({ professorId: '', deptId: '' });
  const grant = useMutation({ mutationFn: () => api.post('/timetable/permissions', { professorId: f.professorId, deptId: f.deptId ? +f.deptId : null }), onSuccess: () => { toast.success('Permission granted'); setF({ professorId: '', deptId: '' }); qc.invalidateQueries({ queryKey: ['tt', 'perms'] }); }, onError: toast.error });
  const revoke = useMutation({ mutationFn: (id) => api.del(`/timetable/permissions/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['tt', 'perms'] }), onError: toast.error });
  return (
    <Card><CardHeader><div><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Who may generate timetables</CardTitle><CardDescription>Admins always can. Give a professor permission for one department (or all) and they get a “Manage timetable” page in their portal.</CardDescription></div></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Professor"><Select className="w-64" value={f.professorId} onChange={(e) => setF({ ...f, professorId: e.target.value })}><option value="">Select…</option>{(profs.data || []).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.dept_code})</option>)}</Select></Field>
          <Field label="Scope"><Select className="w-56" value={f.deptId} onChange={(e) => setF({ ...f, deptId: e.target.value })}><option value="">All departments</option>{(depts.data || []).map((d) => <option key={d.id} value={d.id}>{d.code} only</option>)}</Select></Field>
          <Button onClick={() => grant.mutate()} disabled={!f.professorId} loading={grant.isPending}>Grant permission</Button>
        </div>
        {!list.data?.length ? <EmptyState title="No professor has timetable permission" /> : (
          <ul className="divide-y rounded-lg border">{list.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between px-3 py-2"><div><p className="text-sm font-medium">{p.full_name}</p><p className="font-mono text-[11px] text-muted-foreground">{p.login_id}</p></div>
              <div className="flex items-center gap-3"><Badge tone="primary">{p.dept_code || 'All departments'}</Badge><Button size="sm" variant="ghost" onClick={() => confirm(`Revoke ${p.full_name}'s permission?`) && revoke.mutate(p.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" />Revoke</Button></div></li>))}</ul>)}
      </CardContent></Card>
  );
}

export default function TimetableSetup() {
  const [tab, setTab] = useState('divisions');
  const View = { divisions: Divisions, batches: Batches, grid: GridSettings, rooms: Rooms, perms: Permissions }[tab];
  return (<>
    <PageHeader title="Timetable setup" description="Divide the new intake into divisions, see every batch and its classes, and set the day layout, classrooms and who may generate timetables." />
    <Tabs className="mb-4" value={tab} onChange={setTab} items={[{ value: 'grid', label: '1. Day layout', icon: Clock }, { value: 'rooms', label: '2. Classrooms', icon: DoorOpen }, { value: 'divisions', label: '3. New admissions', icon: Users }, { value: 'perms', label: '4. Permissions', icon: ShieldCheck }, { value: 'batches', label: 'Batches & classes', icon: Layers }]} />
    <View />
  </>);
}
import { FixedClassroomPicker } from '@/components/FixedClassroomPicker';
