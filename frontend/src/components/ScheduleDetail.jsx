import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { WEEKDAYS } from '@/lib/utils';

export function ScheduleDetail({ cls, division, subjectId, slot, preview, readOnly = false, onClose, onDraftRoom, onChanged, onMove }) {
  const toast=useToast(), qc=useQueryClient();
  const assignments=useQuery({queryKey:['tt','assignments',cls.deptId,cls.semester],
    queryFn:()=>api.get('/timetable/assignments',{deptId:cls.deptId,semester:cls.semester})});
  const rooms=useQuery({queryKey:['tt','rooms'],queryFn:()=>api.get('/timetable/rooms')});
  const subject=assignments.data?.subjects.find(s=>s.id===subjectId);
  const teacher=subject?.teachers.find(t=>t.divisionId===division.id);
  const [faculty,setFaculty]=useState(undefined),[room,setRoom]=useState(undefined),[home,setHome]=useState(undefined);
  const refresh=()=>{qc.invalidateQueries({queryKey:['tt']});onChanged?.();onClose();};
  const failure=e=>toast.error(e.message);
  const save=useMutation({mutationFn:async()=>{
    if (faculty!==undefined && faculty!==(teacher?.professorId||'')) {
      await api.put('/timetable/assignments',{deptId:cls.deptId,semester:cls.semester,
        assignments:[{subjectId,divisionId:division.id,professorId:faculty||null}]});
    }
    if (home!==undefined && home!==(division.fixedRoomId ? String(division.fixedRoomId) : ''))
      await api.put('/timetable/divisions/'+division.id+'/classroom',{roomId:home ? Number(home) : null});
    if (room!==undefined && slot?.sessionType==='lab') {
      const id=room ? Number(room) : null;
      if (preview && slot.draftIndex!=null) { await onDraftRoom(slot.draftIndex,id); return 'draft'; }
      if (slot.id && !preview) await api.put('/timetable/slots/'+slot.id+'/lab-room',{roomId:id});
    }
    return 'saved';
  },onSuccess:r=>{if(r==='draft'){qc.invalidateQueries({queryKey:['tt']});toast.success('Lab selected for preview');onClose();}else{toast.success('Assignment updated');refresh();}},onError:failure});
  const available=(rooms.data||[]).filter(r=>r.is_available);
  const labs=available.filter(r=>r.room_type!=='CLASSROOM' && (!subject?.labType || r.room_type===subject.labType) &&
    (!r.subjectIds?.length || r.subjectIds.includes(subjectId)));
  if (readOnly) return <Dialog open onClose={onClose} title={slot?.subjectName || 'Subject details'}
    description={cls.deptCode+' · Semester '+cls.semester+' · Division '+division.name}
    footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
    <p className="text-sm">{slot ? `${WEEKDAYS[slot.weekday]} · P${slot.period} · ${slot.professorName || 'Faculty pending'}` : 'No scheduled slot for this subject yet.'}</p>
    <p className="text-sm text-muted-foreground">{slot?.roomName || 'Room not assigned'}</p>
  </Dialog>;
  return <Dialog open onClose={onClose} title={subject?.name || slot?.subjectName || 'Subject details'}
    description={cls.deptCode+' · Semester '+cls.semester+' · Division '+division.name}
    className="max-w-sm"
    footer={<><Button variant="outline" onClick={onClose}>Close</Button>
      <Button loading={save.isPending} disabled={faculty===undefined && room===undefined && home===undefined} onClick={()=>save.mutate()}>Save changes</Button></>}>
    <div className="space-y-3">
      {slot && <p className="text-xs text-muted-foreground">{WEEKDAYS[slot.weekday]} · P{slot.period}{slot.batchKey ? ' · Batch '+slot.batchKey : ''}</p>}
      {assignments.isLoading && <p className="text-xs">Loading faculty…</p>}
      {assignments.error && <p className="text-xs text-destructive">Could not load faculty.</p>}
      <Field label="Faculty for this division"><Select value={faculty ?? teacher?.professorId ?? ''} onChange={e=>setFaculty(e.target.value)}>
        <option value="">Not assigned</option>
        {(assignments.data?.professors||[]).map(p=><option key={p.id} value={p.id}>{p.name} ({p.deptCode})</option>)}
      </Select></Field>
      <Field label="Division classroom"><Select value={home ?? (division.fixedRoomId ? String(division.fixedRoomId) : '')} onChange={e=>setHome(e.target.value)}>
        <option value="">No fixed classroom</option>
        {available.filter(r=>r.room_type==='CLASSROOM').map(r=>{
          const others=(r.fixedDivisions||[]).filter(o=>o.divisionId!==division.id);
          return <option key={r.id} value={r.id} disabled={!!others.length}>{r.name}{others.length ? ' · Occupied: '+others.map(o=>o.label).join(', ') : ''}</option>;
        })}
      </Select></Field>
      {slot?.sessionType==='lab' && !slot.locked && <Field label="Lab for this practical"><Select value={room ?? (slot.roomId ? String(slot.roomId) : '')} onChange={e=>setRoom(e.target.value)}>
        <option value="">No lab selected</option>{labs.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
      </Select></Field>}
      {slot?.tentative && <p className="text-xs text-muted-foreground">Draft placement. Assign faculty, then generate a new preview.</p>}
      {onMove && slot && (preview ? slot.draftIndex!=null : !!slot.id) && !slot.locked && <Button variant="outline" size="sm" onClick={onMove}>Move this session</Button>}
      {(faculty!==undefined || home!==undefined) && <p className="text-xs text-muted-foreground">Faculty and classroom changes update saved settings. The preview will be checked again.</p>}
    </div>
  </Dialog>;
}
