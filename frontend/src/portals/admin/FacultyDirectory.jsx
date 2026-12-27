import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { FacultyExpertise } from './FacultyExpertise';

export function FacultyDirectory() {
  const [search, setSearch] = useState(''); const [dept, setDept] = useState(''); const [editing, setEditing] = useState(null);
  const teachers = useQuery({ queryKey: ['admin', 'teachers', '', ''], queryFn: () => api.get('/admin/teachers') });
  const subjects = useQuery({ queryKey: ['admin', 'subjects'], queryFn: () => api.get('/admin/subjects') });
  if (teachers.isLoading || subjects.isLoading) return <p>Loading faculty…</p>;
  if (teachers.error || subjects.error) return <p className="text-destructive">Could not load faculty or subjects.</p>;
  const departments = [...new Set((teachers.data || []).map(t => t.dept_code))].sort();
  const byId = new Map((subjects.data || []).map(s => [s.id, s]));
  const rows = (teachers.data || []).filter(t => (!dept || t.dept_code === dept) && `${t.full_name} ${t.login_id} ${t.dept_code}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="space-y-3 rounded-lg border bg-card p-4">
    <h2 className="font-semibold">Faculty and subjects</h2>
    <p className="text-sm text-muted-foreground">All departments are shown. Add subjects each faculty can teach here. Current timetable assignments are listed separately.</p>
    <div className="flex flex-wrap gap-2"><Input className="w-64" placeholder="Find faculty…" value={search} onChange={e => setSearch(e.target.value)} />
      <Select className="w-44" value={dept} onChange={e => setDept(e.target.value)}><option value="">All departments</option>{departments.map(d => <option key={d}>{d}</option>)}</Select></div>
    <div className="divide-y rounded-lg border">{rows.map(t => <div key={t.id} className="space-y-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{t.full_name} · {t.dept_code}</p><p className="text-xs text-muted-foreground">{t.designation || 'Faculty'} · {t.login_id}</p></div>
        <Button size="sm" variant="outline" onClick={() => setEditing(editing === t.id ? null : t.id)}>{editing === t.id ? 'Close' : 'Edit subjects'}</Button></div>
      <p className="text-sm"><span className="font-medium">Can teach </span>{(t.expertise_ids || []).map(id => { const s = byId.get(id); return s ? `${s.code} ${s.name} (S${s.semester})` : null; }).filter(Boolean).join(' · ') || '— none selected'}</p>
      <p className="text-xs text-muted-foreground"><span className="font-medium">Assigned </span>{(t.teaching || []).map(x => `${x.code} · ${x.class}-${x.division}`).join(' / ') || '— no assignments'}</p>
      {editing === t.id && <FacultyExpertise key={t.id} teacher={t} />}
    </div>)}{!rows.length && <p className="p-3 text-sm">No matching faculty.</p>}</div>
  </section>;
}
