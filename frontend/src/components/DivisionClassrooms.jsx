import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';

export function DivisionClassrooms({ cls, onSaved }) {
  const toast=useToast(), qc=useQueryClient();
  const [open,setOpen]=useState(false), [choices,setChoices]=useState({});
  const rooms=useQuery({queryKey:['tt','rooms'],queryFn:()=>api.get('/timetable/rooms'),enabled:open});
  const changes=cls.divisions.filter(d=>Object.hasOwn(choices,d.id) && (choices[d.id]||null)!==(d.fixedRoomId ? String(d.fixedRoomId) : null))
    .map(d=>({divisionId:d.id,roomId:choices[d.id] ? Number(choices[d.id]) : null}));
  const owners=(room)=>[
    ...(room.fixedDivisions||[]).filter(o=>!Object.hasOwn(choices,o.divisionId)),
    ...cls.divisions.filter(d=>Object.hasOwn(choices,d.id) && choices[d.id]===String(room.id))
      .map(d=>({divisionId:d.id,label:cls.deptCode+' S'+cls.semester+'-'+d.name}))
  ];
  const save=useMutation({
    mutationFn:()=>api.put('/timetable/division-classrooms',{deptId:cls.deptId,semester:cls.semester,assignments:changes}),
    onSuccess:()=>{setChoices({});qc.invalidateQueries({queryKey:['tt']});onSaved?.();toast.success('Division classrooms saved');},
    onError:e=>toast.error(e.message)
  });
  return <Card className="mb-4">
    <CardHeader><div><CardTitle>Division classrooms</CardTitle>
      <CardDescription>Set a different classroom for each division’s regular lectures.</CardDescription></div>
      <Button variant="outline" onClick={()=>setOpen(v=>!v)}>{open?'Hide':'Set classrooms'}</Button>
    </CardHeader>
    {open && <CardContent className="space-y-3">
      {rooms.isLoading && <p className="text-sm text-muted-foreground">Loading classrooms…</p>}
      {rooms.error && <p className="text-sm text-destructive">Could not load classrooms.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cls.divisions.map(d=><label key={d.id} className="space-y-1 rounded-lg border p-3">
          <span className="block text-sm font-medium">Division {d.name}</span>
          <Select aria-label={'Classroom for division '+d.name} value={choices[d.id] ?? (d.fixedRoomId ? String(d.fixedRoomId) : '')}
            onChange={e=>setChoices(v=>({...v,[d.id]:e.target.value}))}>
            <option value="">No fixed classroom</option>
            {(rooms.data||[]).filter(r=>r.is_available && r.room_type==='CLASSROOM').map(r=>
              <option key={r.id} value={r.id} disabled={owners(r).some(o=>o.divisionId!==d.id)}>{r.name} · {r.capacity} seats{owners(r).some(o=>o.divisionId!==d.id) ? " · Occupied: "+owners(r).filter(o=>o.divisionId!==d.id).map(o=>o.label).join(", ") : ""}</option>)}
          </Select>
        </label>)}
      </div>
      <p className="text-xs text-muted-foreground">Saving updates regular lectures in the saved timetable. Practicals and parallel electives keep their own room settings. Classrooms assigned to another division are disabled. Time clashes are checked before saving.</p>
      <div className="flex gap-2"><Button disabled={!changes.length} loading={save.isPending} onClick={()=>save.mutate()}>Save classrooms</Button>
        <Button variant="outline" disabled={!changes.length} onClick={()=>setChoices({})}>Reset</Button></div>
    </CardContent>}
  </Card>;
}
