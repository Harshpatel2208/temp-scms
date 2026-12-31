import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';

export function TheoryAllocationDialog({ cls, subject, teacher, division, professors, onClose, onSaved }) {
  const qc = useQueryClient(); const toast = useToast();
  const [rows, setRows] = useState(() => teacher.allocations?.length ? teacher.allocations : [{ professorId: teacher.professorId || '', periods: subject.lectureHours || 1 }]);
  const total = rows.reduce((n, r) => n + Number(r.periods || 0), 0);
  const save = useMutation({ mutationFn: () => api.put('/timetable/theory-allocations', { deptId: cls.deptId, semester: cls.semester, subjectId: subject.id, divisionId: teacher.divisionId, allocations: rows.map(r => ({ ...r, periods: Number(r.periods) })) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tt'] }); toast.success('Theory allocation saved'); onSaved?.(); onClose(); }, onError: e => toast.error(e.message) });
  const update = (i, patch) => setRows(old => old.map((r, j) => i === j ? { ...r, ...patch } : r));
  const valid = total === subject.lectureHours && rows.every(r => r.professorId && Number.isInteger(Number(r.periods)) && Number(r.periods) > 0) && new Set(rows.map(r => r.professorId)).size === rows.length;
  return <Dialog open onClose={onClose} title="Split theory faculty" description={`${subject.name} · Division ${division?.name}`}
    footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!valid && rows.length > 0} loading={save.isPending} onClick={() => save.mutate()}>Save allocation</Button></>}>
    <div className="space-y-3"><p className="text-sm">Allocate {subject.lectureHours} weekly theory periods across faculty. Labs use the main division teacher.</p>
      {rows.map((r, i) => <div key={i} className="flex items-center gap-2"><Select className="min-w-0 flex-1" value={r.professorId} onChange={e => update(i, { professorId: e.target.value })}>
        <option value="">Select faculty</option>{professors.map(p => <option key={p.id} value={p.id}>{p.name} ({p.deptCode})</option>)}</Select>
        <Input className="w-16" type="number" min={1} max={12} value={r.periods} onChange={e => update(i, { periods: e.target.value })} />
        <Button size="sm" variant="outline" onClick={() => setRows(old => old.filter((_, j) => j !== i))}>Remove</Button></div>)}
      <Button size="sm" variant="outline" onClick={() => setRows(old => [...old, { professorId: '', periods: 1 }])}>Add faculty</Button>
      <p className="text-xs text-muted-foreground">Allocated {total} / {subject.lectureHours} periods. Remove all rows to use the main teacher for theory.</p>
    </div>
  </Dialog>;
}
