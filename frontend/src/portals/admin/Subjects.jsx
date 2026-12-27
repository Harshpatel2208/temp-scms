import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { DataTable } from '@/components/ui/data-table';
import { Badge } from '@/components/ui/badge';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { SyllabusLink, ltp } from '@/components/SyllabusLink';

export default function Subjects() {
  const toast = useToast(); const qc = useQueryClient();
  const [deptId, setDeptId] = useState(''); const [semester, setSemester] = useState('');
  const list = useQuery({ queryKey: ['admin', 'subjects', deptId, semester], queryFn: () => api.get('/admin/subjects', { deptId, semester }) });
  const depts = useQuery({ queryKey: ['admin', 'departments'], queryFn: () => api.get('/admin/departments') });
  const classOptions = useQuery({ queryKey: ['tt', 'classes', true], queryFn: () => api.get('/timetable/classes', { all: 1 }) });
  const semesters = [...new Set((classOptions.data || []).filter((c) => (!deptId || String(c.deptId) === deptId) && c.subjects > 0).map((c) => c.semester))].sort((a, b) => a - b);
  const blank = { deptId: '', code: '', name: '', semester: 1, credits: 3, weeklyPeriods: 3, lectureHours: 3, labHours: 0, labType: '', kind:'core', practicalBatchCount:3 };
  const [open, setOpen] = useState(false); const [f, setF] = useState(blank);
  const [editing, setEditing] = useState(null);
  const inv = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const s = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const create = useMutation({ mutationFn: () => {
    const body = { deptId: +f.deptId, code: f.code, name: f.name, semester: +f.semester, credits: +f.credits, weeklyPeriods: +f.lectureHours, lectureHours: +f.lectureHours, labHours: +f.labHours, labType: f.labType || null, kind:f.kind, practicalBatchCount:f.kind==='elective' ? +f.practicalBatchCount : 3,
      ...(editing && { professorId: f.professorId ?? null, syllabusUrl: f.syllabusUrl || null }) };
    return editing ? api.put('/admin/subjects/' + editing, body) : api.post('/admin/subjects', body);
  }, onSuccess: () => { toast.success(editing ? 'Subject updated' : 'Subject created'); setOpen(false); setEditing(null); setF(blank); inv(); }, onError: (e) => toast.error(e.message, e.details?.map((d) => `${d.path}: ${d.message}`).join(' · ')) });
  const remove = useMutation({ mutationFn: (id) => api.del(`/admin/subjects/${id}`), onSuccess: () => { toast.success('Deleted'); inv(); }, onError: toast.error });

  const cols = useMemo(() => [
    { header: 'Subject', accessorKey: 'name', cell: ({ row: { original: r } }) => <div><p className="font-medium">{r.name}</p><p className="font-mono text-[11px] text-muted-foreground">{r.code}</p>{r.timetable_exempt && <Badge>No timetable</Badge>}</div> },
    { header: 'Class', id: 'cls', accessorFn: (r) => `${r.dept_code} S${r.semester}`, cell: ({ getValue }) => <Badge tone="primary">{getValue()}</Badge> },
    { header: 'Credits', accessorKey: 'credits' }, { header: 'L-T-P hrs', id: 'ltp', accessorFn: (r) => ltp(r) || '', cell: ({ getValue }) => getValue() || '—' }, { header: 'Lecture hrs/wk', accessorFn: (r) => r.lecture_hours ?? r.weekly_periods }, { header: 'Lab hrs/wk', accessorKey: 'lab_hours' },
    { header: 'Type', accessorKey: 'kind', cell: ({ getValue }) => (getValue() === 'elective' ? <Badge tone="accent">choice</Badge> : <span className="text-xs text-muted-foreground">compulsory</span>) },
    { header: 'Syllabus', id: 'syl', enableSorting: false, cell: ({ row: { original: r } }) => <SyllabusLink url={r.syllabus_url} /> },
    { id: 'a', header: '', meta: { className: 'text-right' }, enableSorting: false, cell: ({ row: { original: r } }) => (
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" aria-label="Edit subject" onClick={() => {
          setEditing(r.id); setF({ deptId:r.dept_id, code:r.code, name:r.name, semester:r.semester, credits:r.credits,
            lectureHours:r.lecture_hours ?? Math.max(1,r.weekly_periods), labHours:r.lab_hours ?? 0, labType:r.lab_type || '',
            professorId:r.professor_id, syllabusUrl:r.syllabus_url, kind:r.kind || 'core', practicalBatchCount:r.practical_batch_count || 1, timetableExempt:r.timetable_exempt }); setOpen(true);
        }}><Pencil className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="ghost" aria-label="Delete" onClick={() => confirm(`Delete ${r.code}? Attendance, exams and timetable slots for it are removed too.`) && remove.mutate(r.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button></div>) },
  ], [remove]);

  return (
    <>
      <PageHeader title="Subjects" description="Manage subjects and weekly lecture and lab hours." actions={<Button onClick={() => { setEditing(null); setF(blank); setOpen(true); }}><Plus className="h-4 w-4" />New subject</Button>} />
      <DataTable columns={cols} data={list.data} loading={list.isLoading} pageSize={12} searchPlaceholder="Find subject…"
        toolbar={<div className="flex gap-2"><Select className="w-40" value={deptId} onChange={(e) => { setDeptId(e.target.value); setSemester(''); }} aria-label="Department"><option value="">All departments</option>{(depts.data || []).map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</Select><Select className="w-36" value={semester} onChange={(e) => setSemester(e.target.value)} aria-label="Semester" disabled={classOptions.isLoading}><option value="">All semesters</option>{semesters.map((n) => <option key={n} value={n}>Semester {n}</option>)}</Select></div>} />
      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? 'Edit subject' : 'New subject'} footer={<Button loading={create.isPending} disabled={!f.deptId || !f.code || !f.name || !Number.isInteger(+f.lectureHours) || +f.lectureHours < 0 || +f.lectureHours > 12 || !Number.isInteger(+f.labHours) || +f.labHours < 0 || +f.labHours > 24 || +f.labHours % 2 !== 0} onClick={() => create.mutate()}>{editing ? 'Save' : 'Create'}</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department"><Select value={f.deptId} onChange={s('deptId')}><option value="">Select…</option>{(depts.data || []).map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}</Select></Field>
          <Field label="Code"><Input value={f.code} onChange={s('code')} placeholder="CS301" /></Field>
          <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={s('name')} /></Field>
          <Field label="Semester"><Input type="number" min={1} max={12} value={f.semester} onChange={s('semester')} /></Field>
          <Field label="Credits"><Input type="number" min={0.5} max={12} step={0.5} value={f.credits} onChange={s('credits')} /></Field>
          {f.timetableExempt && <p className="text-sm text-muted-foreground sm:col-span-2">This subject has no scheduled lectures, labs or faculty assignments.</p>}
          <Field label="Weekly lecture hours"><Input disabled={!!f.timetableExempt} type="number" min={0} max={12} value={f.lectureHours} onChange={s('lectureHours')} /></Field>
          <Field label="Weekly lab hours" hint="Use an even number"><Input disabled={!!f.timetableExempt} type="number" min={0} max={24} step={2} value={f.labHours} onChange={s('labHours')} /></Field>
          <Field label="Compatible lab type"><Select value={f.labType} onChange={s('labType')}><option value="">Any compatible lab</option><option value="COMPUTER_LAB">Computer laboratory</option><option value="PRACTICAL_LAB">Practical laboratory</option><option value="OTHER_LAB">Other laboratory</option></Select></Field>
          <Field label="Subject type"><Select value={f.kind} onChange={s('kind')}><option value="core">Core</option><option value="elective">Elective</option></Select></Field>
          {f.kind==='elective' && <Field label="Practical batches"><Select value={f.practicalBatchCount} onChange={s('practicalBatchCount')}>
            {[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</Select></Field>}
        </div>
      </Dialog>
    </>
  );
}
