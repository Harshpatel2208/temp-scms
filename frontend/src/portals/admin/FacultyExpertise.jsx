import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';

export function FacultyExpertise({ teacher }) {
  const qc = useQueryClient(); const toast = useToast();
  const saved = useQuery({ queryKey: ['faculty-expertise', teacher.id], queryFn: () => api.get(`/admin/teachers/${teacher.id}/expertise`) });
  const subjects = useQuery({ queryKey: ['admin', 'subjects'], queryFn: () => api.get('/admin/subjects') });
  const [selected, setSelected] = useState([]); const [search, setSearch] = useState(''); const [all, setAll] = useState(true);
  const assigned = saved.data?.assignedIds || [];
  useEffect(() => {
    if (saved.data) setSelected([...new Set([...saved.data.expertiseIds, ...saved.data.assignedIds])]);
  }, [saved.data]);
  const save = useMutation({ mutationFn: () => api.put(`/admin/teachers/${teacher.id}/expertise`, {
    subjectIds: selected, removeAssignedIds: assigned.filter(id => !selected.includes(id)),
  }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['faculty-expertise', teacher.id] }); qc.invalidateQueries({ queryKey: ['admin', 'teachers'] }); qc.invalidateQueries({ queryKey: ['tt'] }); toast.success('Subjects saved'); },
    onError: e => toast.error(e.message) });
  const shown = (subjects.data || []).filter(s => !s.timetable_exempt && (all || s.dept_code === teacher.dept_code || selected.includes(s.id) || assigned.includes(s.id)) && `${s.name} ${s.code}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => Number(assigned.includes(b.id)) - Number(assigned.includes(a.id)));
  return <section className="space-y-2 border-t pt-4">
    <h3 className="text-sm font-semibold">Subjects this faculty can teach</h3>
    <p className="text-xs text-muted-foreground">Assigned subjects are checked automatically. Uncheck an assigned subject to remove this faculty member from its divisions when saving.</p>
    {!!assigned.length && <div className="flex flex-wrap gap-1">{(subjects.data || []).filter(s => assigned.includes(s.id)).map(s =>
      <span key={s.id} className="rounded bg-muted px-2 py-1 text-xs">{s.code} · {s.name}</span>)}</div>}
    <Input placeholder="Find subject or code…" value={search} onChange={e => setSearch(e.target.value)} />
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />Show all departments</label>
    {saved.error || subjects.error ? <p className="text-destructive">Could not load subjects.</p> : saved.isLoading || subjects.isLoading ? <p>Loading…</p> :
      <div className="max-h-48 space-y-1 overflow-y-auto rounded border p-2">{shown.map(s => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(s.id)} onChange={e => { const checked = e.target.checked; setSelected(v => checked ? [...v, s.id] : v.filter(id => id !== s.id)); }} />{s.dept_code} · {s.name} · {s.code} · S{s.semester}{assigned.includes(s.id) && <span className="text-xs text-muted-foreground">Assigned</span>}</label>)}{!shown.length && <p className="text-xs">No matching subjects.</p>}</div>}
    <Button size="sm" onClick={() => {
      const removing = assigned.filter(id => !selected.includes(id));
      if (!removing.length || window.confirm(`Remove this faculty member from ${removing.length} assigned subject(s)? Their timetable slots for these subjects will be removed.`)) save.mutate();
    }} loading={save.isPending} disabled={!saved.data || !subjects.data}>Save subjects ({selected.length})</Button>
  </section>;
}
