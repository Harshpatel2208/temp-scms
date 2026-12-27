import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';

export function MissingFaculty({ cls, unplaced, onSaved }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [picks, setPicks] = useState({});
  const q = useQuery({ queryKey: ['tt', 'assignments', cls.deptId, cls.semester],
    queryFn: () => api.get('/timetable/assignments', { deptId: cls.deptId, semester: cls.semester }) });
  const save = useMutation({
    mutationFn: () => api.put('/timetable/assignments', { deptId: cls.deptId, semester: cls.semester, assignments: Object.values(picks) }),
    onSuccess: () => { setPicks({}); qc.invalidateQueries({ queryKey: ['tt', 'assignments'] }); toast.success('Faculty assigned'); onSaved(); },
    onError: e => toast.error(e.message),
  });
  const missing = [...new Map(unplaced.filter(x => x.reason?.includes('no assigned professor')).map(x => [`${x.subjectId}|${x.divisionId}`, x])).values()];
  if (!missing.length) return null;
  if (q.isLoading) return <p>Loading faculty suggestions…</p>;
  if (q.error) return <p className="text-destructive">Could not load faculty suggestions. {q.error.message}</p>;
  const { subjects = [], divisions = [], professors = [] } = q.data || {};
  return <section className="w-full space-y-3 rounded-lg border bg-card p-4">
    <h3 className="font-semibold">Assign faculty to missing subjects</h3>
    <p className="text-xs text-muted-foreground">Choose a faculty member for each division. Previous subject teachers appear first. Faculty at their workload limit can still be selected.</p>
    {missing.map(m => {
      const key = `${m.subjectId}|${m.divisionId}`;
      const subject = subjects.find(s => s.id === m.subjectId);
      const division = divisions.find(d => d.id === m.divisionId);
      const matches = p => (p.subjectNames || []).includes(subject?.name?.trim().toLowerCase());
      const option = p => <option key={p.id} value={p.id}>{p.name} · {p.deptCode} · {p.plannedHours ?? 0}/{p.weeklyWorkloadHours ?? 18} h</option>;
      return <div key={key} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <div><p className="text-sm font-medium">{subject?.name || m.subjectId}</p><p className="text-xs text-muted-foreground">Division {division?.name || m.divisionId}</p></div>
        <Select className="w-72" aria-label={`Faculty for ${subject?.name}, division ${division?.name}`} value={picks[key]?.professorId || ''} onChange={e => {
          const id = e.target.value;
          setPicks(old => { const next = { ...old }; if (id) next[key] = { subjectId: m.subjectId, divisionId: m.divisionId, professorId: id }; else delete next[key]; return next; });
        }}><option value="">Select faculty…</option>
          <optgroup label="Previously taught this subject">{professors.filter(matches).map(option)}</optgroup>
          <optgroup label="Other faculty">{professors.filter(p => !matches(p)).map(option)}</optgroup>
        </Select>
      </div>;
    })}
    <Button disabled={!Object.keys(picks).length} loading={save.isPending} onClick={() => save.mutate()}>Save assignments and regenerate</Button>
  </section>;
}
