import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { WEEKDAYS } from '@/lib/utils';
import { periodsOnDay } from '@/lib/dayGrid';

export function PublishedBlockEditor({ cls, division, slot, subjects, rooms, periods, config, slots, onClose, onSaved }) {
  const toast=useToast();
  const [subjectId,setSubject]=useState(slot.subjectId), [type,setType]=useState(slot.sessionType);
  const [day,setDay]=useState(slot.weekday), [period,setPeriod]=useState(slot.period);
  const [faculty,setFaculty]=useState(slot.professorId), [room,setRoom]=useState(slot.roomId || '');
  const [batch,setBatch]=useState(slot.batchKey || ''), [swap,setSwap]=useState('');
  const subject=subjects.find(s=>s.id===subjectId);
  const options=useQuery({queryKey:['tt','block-options',slot.id,day,period,type,subjectId],
    queryFn:()=>api.get('/timetable/blocks/'+slot.id+'/options',{weekday:day,period,sessionType:type,subjectId})});
  const teacher=options.data?.teachers.find(t=>t.id===faculty && !t.busy);
  const busyRooms=new Map((options.data?.busyRooms || []).map(r=>[r.roomId,r.label]));
  const compatible=rooms.filter(r=>r.is_available && (type==='lab'
    ? r.room_type!=='CLASSROOM' && (!subject?.labType || r.room_type===subject.labType) && (!r.subjectIds?.length || r.subjectIds.includes(subjectId))
    : r.room_type==='CLASSROOM'));
  const batchKeys=Array.from({length:subject?.kind==='elective' ? subject.practical_batch_count || 1 : 3},(_,i)=>
    subject?.kind==='elective' ? 'E'+subjectId+'-'+(i+1) : String(cls.semester)+division.name+(i+1));
  const action=useMutation({mutationFn:async ({kind,acknowledge=false})=>{
    if (kind==='save') return api.put('/timetable/blocks/'+slot.id,{weekday:day,period,subjectId,professorId:faculty,
      roomId:Number(room),sessionType:type,batchKey:type==='lab' ? batch : null,acknowledge});
    if (kind==='swap') return api.post('/timetable/blocks/'+slot.id+'/swap',{otherId:Number(swap),acknowledge});
    if (kind==='lock') return api.post('/timetable/slots/'+slot.id+'/lock',{locked:!slot.locked});
    return api.del('/timetable/slots/'+slot.id);
  },onSuccess:()=>{toast.success('Timetable updated');onSaved();onClose();},
    onError:(e,v)=>{if (e.code==='BLOCK_WARNINGS' && !v.acknowledge && confirm(e.message+' — continue?')) action.mutate({...v,acknowledge:true}); else toast.error(e.message);}});
  const locked=!!slot.locked;
  const swapOptions=slots.filter(s=>s.id && s.id!==slot.id && !s.locked && (!slot.sessionId || s.sessionId!==slot.sessionId));
  return <Dialog open onClose={onClose} title="Edit timetable block" description={cls.deptCode+' · S'+cls.semester+' · Division '+division.name}
    footer={<><Button variant="outline" onClick={onClose}>Close</Button>
      <Button disabled={locked || !teacher || !compatible.some(r=>r.id===Number(room)) || busyRooms.has(Number(room)) ||
        (type==='lab' && !batchKeys.includes(batch))} loading={action.isPending} onClick={()=>action.mutate({kind:'save'})}>Save block</Button></>}>
    <div className="space-y-3">
      <fieldset disabled={locked} className="grid grid-cols-2 gap-3">
        <Field label="Subject"><Select value={subjectId} onChange={e=>{setSubject(Number(e.target.value));setFaculty('');setBatch('');setRoom('');}}>
          {subjects.filter(s=>s.lectureHours || s.labHours).map(s=><option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</Select></Field>
        <Field label="Session type"><Select value={type} onChange={e=>{setType(e.target.value);setRoom('');setBatch('');}}>
          <option value="theory" disabled={!subject?.lectureHours}>Theory</option><option value="lab" disabled={!subject?.labHours}>Practical</option></Select></Field>
        <Field label="Day"><Select value={day} onChange={e=>setDay(Number(e.target.value))}>{config.workingDays.map(d=><option key={d} value={d}>{WEEKDAYS[d]}</option>)}</Select></Field>
        <Field label="Period"><Select value={period} onChange={e=>setPeriod(Number(e.target.value))}>{periods.filter(p=>p.period<=periodsOnDay(config,day)-(type==='lab'?1:0)).map(p=><option key={p.period} value={p.period}>P{p.period} · {p.start}</option>)}</Select></Field>
        <Field label="Faculty"><Select value={faculty || ''} onChange={e=>setFaculty(e.target.value)}>
          <option value="">Choose faculty</option>{options.data?.teachers.map(t=><option key={t.id} value={t.id} disabled={t.busy}>
            {t.name} · {t.assigned}/{t.limit} h{t.busyLabel ? ' · '+t.busyLabel : ''}</option>)}</Select></Field>
        <Field label={type==='lab' ? 'Laboratory' : 'Classroom'}><Select value={room} onChange={e=>setRoom(e.target.value)}>
          <option value="">Choose room</option>{compatible.map(r=><option key={r.id} value={r.id} disabled={busyRooms.has(r.id)}>
            {r.name}{busyRooms.has(r.id) ? ' · '+busyRooms.get(r.id) : ''}</option>)}</Select></Field>
        {type==='lab' && <Field label="Practical batch"><Select value={batch} onChange={e=>setBatch(e.target.value)}>
          <option value="">Choose batch</option>{batchKeys.map(k=><option key={k} value={k}>{k}</option>)}</Select></Field>}
      </fieldset>
      {options.error && <p className="text-xs text-destructive">Could not check availability.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={()=>action.mutate({kind:'lock'})}>{locked ? 'Unlock' : 'Lock'}</Button>
        <Button variant="outline" disabled={locked} onClick={()=>confirm('Remove this block?') && action.mutate({kind:'delete'})}>Clear block</Button>
      </div>
      <div className="flex gap-2"><Select value={swap} disabled={locked} onChange={e=>setSwap(e.target.value)}>
        <option value="">Choose block to swap</option>{swapOptions.map(s=><option key={s.id} value={s.id}>{WEEKDAYS[s.weekday]} P{s.period} · {s.subjectName}</option>)}</Select>
        <Button variant="outline" disabled={locked || !swap} onClick={()=>action.mutate({kind:'swap'})}>Swap</Button></div>
    </div>
  </Dialog>;
}
