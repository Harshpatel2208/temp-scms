import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';

export function FixedClassroomPicker({ division }) {
  const qc = useQueryClient();
  const toast = useToast();
  const rooms = useQuery({ queryKey:['tt','rooms'], queryFn:()=>api.get('/timetable/rooms') });
  const save = useMutation({ mutationFn: roomId => api.put('/timetable/divisions/'+division.id+'/classroom',{roomId}),
    onSuccess:()=>{qc.invalidateQueries({queryKey:['tt']});toast.success('Fixed classroom updated');},
    onError:e=>toast.error(e.message) });
  // During a class switch, clsKey changes one render before the effect selects
  // the new class's first division. The old division id won't exist in that class.
  if (!division) return null;
  return <Select aria-label={'Fixed classroom for division '+division.name} className="h-8 w-auto max-w-48"
    value={division.fixedRoomId || ''} disabled={save.isPending} onChange={e=>save.mutate(e.target.value ? +e.target.value : null)}>
    <option value="">No fixed classroom</option>
    {(rooms.data || []).filter(r=>r.room_type==='CLASSROOM' && r.is_available).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
  </Select>;
}
