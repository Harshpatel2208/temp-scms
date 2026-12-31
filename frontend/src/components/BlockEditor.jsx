import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Select, Input } from '@/components/ui/form';
import { WEEKDAYS } from '@/lib/utils';
import { periodsOnDay } from '@/lib/dayGrid';
import { Badge } from '@/components/ui/badge';

export function BlockEditor({ slot, slots, subjects, rooms, config, division, semester, onClose, onSaved, onClear, onToggleLock, onSelectSlot }) {
  const first = slot.sessionId ? slots.filter(s => s.sessionId === slot.sessionId).sort((a,b)=>a.period-b.period)[0] || slot : slot;
  const [form, setForm] = useState({ weekday: first.weekday, period: first.period, subjectId: first.subjectId,
    professorId: first.professorId, roomId: first.roomId || '', sessionType: first.sessionType || 'theory', batchKey: first.batchKey || '' });
  const [warnings, setWarnings] = useState([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState('');
  const [swapId, setSwapId] = useState('');
  const change = (patch) => { setForm(f=>({...f,...patch})); setWarnings([]); setAcknowledged(false); setError(''); };
  const subject = subjects.find(s=>s.id===form.subjectId);
  const options = useQuery({ queryKey: ['tt','block-options',first.id,form.weekday,form.period,form.sessionType,form.subjectId],
    queryFn: () => api.get('/timetable/blocks/' + first.id + '/options', {weekday:form.weekday,period:form.period,sessionType:form.sessionType,subjectId:form.subjectId}) });
  const teachers = [...(options.data?.teachers || [])].sort((a,b)=>a.assigned-b.assigned);
  const teacher = teachers.find(t=>t.id===form.professorId);
  const limit = teacher?.limit ?? 18;
  const projected = (teacher?.assigned ?? 0) + (form.sessionType==='lab' ? 2 : 1);
  const room = rooms.find(r=>r.id===Number(form.roomId));
  const capacityWarning = form.sessionType==='lab' && room && options.data?.batchSize > room.capacity;
  const overload = teacher && projected > limit;
  const busyRoom = id => options.data?.busyRooms.find(x=>x.roomId===id);
  const eligibleRooms = rooms.filter(r => r.is_available && (form.sessionType === 'theory'
    ? r.room_type === 'CLASSROOM'
    : r.room_type !== 'CLASSROOM' && (!subject?.labType || r.room_type === subject.labType)
      && (!r.subjectIds?.length || r.subjectIds.includes(subject?.id))));
  const save = useMutation({ mutationFn: ({acknowledge=false}={}) => api.put('/timetable/blocks/' + first.id,
      {...form, roomId:Number(form.roomId), batchKey:form.sessionType==='lab' ? form.batchKey : null, acknowledge}),
    onSuccess: onSaved, onError: e => { if(e.code==='BLOCK_WARNINGS') setWarnings(e.details || []); else setError(e.message); } });
  const swap = useMutation({ mutationFn: ({acknowledge=false}={}) => api.post('/timetable/blocks/' + first.id + '/swap', {otherId:Number(swapId),acknowledge}),
    onSuccess: onSaved, onError: e => { if(e.code==='BLOCK_WARNINGS') setWarnings(e.details || []); else setError(e.message); } });
  const [swapping, setSwapping] = useState(false);
  const batchCount = subject?.kind === 'elective' ? (subject.practical_batch_count || 1) : 3;
  const batchKeys = Array.from({length:batchCount},(_,i)=>subject?.kind==='elective' ? 'E'+form.subjectId+'-'+(i+1) : ''+semester+division+(i+1));
  const uniqueSlots = [...new Map(slots.filter(s=>s.id!==first.id && (!first.sessionId || s.sessionId!==first.sessionId))
    .sort((a,b)=>a.period-b.period).map(s=>[s.sessionId || s.id,s])).values()];
  return <Dialog open onClose={onClose} title="Edit timetable block" description={'Division '+division}
    footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={save.isPending || swap.isPending || (swapping ? !swapId : !form.roomId || !form.professorId || (form.sessionType==='lab' && !form.batchKey))}
        onClick={()=> (swapping ? swap : save).mutate({acknowledge:acknowledged || warnings.length>0})}>{warnings.length ? 'Confirm warnings and save' : swapping ? 'Swap blocks' : 'Save block'}</Button></>}>
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={()=>{setSwapping(!swapping);setWarnings([]);setError('');}}>{swapping ? 'Edit fields' : 'Swap with another block'}</Button>
        <Button size="sm" variant="outline" onClick={onToggleLock}>{first.locked ? 'Unlock block' : 'Lock block'}</Button>
        <Button size="sm" variant="outline" onClick={onClear}>Clear slot</Button>
      </div>
      {swapping ? <Field label="Block to swap"><Select value={swapId} onChange={e=>{setSwapId(e.target.value);setWarnings([]);}}>
        <option value="">Choose block</option>{uniqueSlots.map(s=><option key={s.id} value={s.id}>{WEEKDAYS[s.weekday]} P{s.period} · {s.subjectName} {s.batchKey}</option>)}
      </Select></Field> : <>
        <Field label="Session type"><Select value={form.sessionType} onChange={e=>change({sessionType:e.target.value,roomId:e.target.value==='theory' ? options.data?.fixedRoomId || '' : '',batchKey:''})}>
          <option value="theory">Theory lecture</option><option value="lab" disabled={!subject?.lab_hours}>Practical / lab</option></Select></Field>
        <Field label="Subject"><Select value={form.subjectId} onChange={e=>change({subjectId:+e.target.value,professorId:'',batchKey:'',sessionType:'theory'})}>
          {subjects.map(s=><option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</Select></Field>
        <Field label="Professor"><Select value={form.professorId} onChange={e=>change({professorId:e.target.value})}>
          <option value="">Choose professor</option>{teachers.map(t=><option key={t.id} value={t.id} disabled={t.busy}>{t.name} · {t.assigned}h {t.busy ? `· Busy: ${t.busyLabel}` : ''}</option>)}</Select></Field>
        {teachers.some(t=>t.busy) && <div className="flex flex-wrap gap-1.5" aria-label="Professors unavailable at this time">{teachers.filter(t=>t.busy).map(t=><Badge key={t.id} tone="warning">{t.name} · Locked: {t.busyLabel}</Badge>)}</div>}
        {teacher && projected>limit && <div className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-800">
          {projected} / {limit} hrs — Overload warning
          <div className="mt-2 flex flex-wrap gap-2">{teachers.filter(t=>!t.busy && t.id!==teacher.id).sort((a,b)=>a.assigned-b.assigned).map(t=><button key={t.id} className="rounded-full border border-red-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-red-100" onClick={()=>change({professorId:t.id})}>Assign {t.name} · {t.assigned}/{t.limit}h</button>)}</div>
        </div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Day"><Select value={form.weekday} onChange={e=>change({weekday:+e.target.value})}>{config.workingDays.map(d=><option key={d} value={d}>{WEEKDAYS[d]}</option>)}</Select></Field>
          <Field label="Period"><Input type="number" min={1} max={periodsOnDay(config,form.weekday)-(form.sessionType==='lab'?1:0)} value={form.period} onChange={e=>change({period:+e.target.value})}/></Field>
        </div>
        {form.sessionType==='lab' && <>
          <Field label="Batch"><Select value={form.batchKey} onChange={e=>change({batchKey:e.target.value})}><option value="">Choose batch</option>{batchKeys.map(k=><option key={k}>{k}</option>)}</Select></Field>
          <div className="space-y-1 rounded-md border p-2"><p className="text-xs font-medium">Practical batch sessions</p>{batchKeys.map(k=>{
            const existing=slots.find(s=>s.sessionType==='lab' && s.subjectId===form.subjectId && s.batchKey===k);
            return <div key={k} className="flex items-center justify-between gap-2 border-t py-1.5 text-xs">
              <span>{k} · {existing ? `${WEEKDAYS[existing.weekday]} P${existing.period} · ${existing.roomName || 'Lab'}` : 'Not scheduled'}</span>
              {existing && <Button size="sm" variant="outline" disabled={existing.id===first.id} onClick={()=>onSelectSlot(existing)}>{existing.id===first.id?'Editing':'Edit batch'}</Button>}
            </div>;
          })}</div>
        </>}
        <Field label={form.sessionType==='lab'?'Compatible laboratory':'Classroom'}><Select value={form.roomId} onChange={e=>change({roomId:+e.target.value})}>
          <option value="">Choose room</option>{eligibleRooms.map(r=>{const busy=busyRoom(r.id);return <option key={r.id} value={r.id} disabled={!!busy}>{r.name} · {r.room_type.replaceAll('_',' ')} · {r.capacity} seats {busy?`· Busy: ${busy.label}`:''}</option>;})}</Select></Field>
        {form.sessionType==='lab' && options.data?.busyRooms.length>0 && <div className="flex flex-wrap gap-1.5" aria-label="Laboratories unavailable at this time">{options.data.busyRooms.map(r=><Badge key={r.roomId} tone="warning">Lab locked · {r.label}</Badge>)}</div>}
        {capacityWarning && <p className="rounded border border-yellow-500 bg-yellow-50 p-3 text-sm text-yellow-900">Batch size ({options.data.batchSize}) exceeds lab capacity ({room.capacity}).</p>}
        {(capacityWarning || overload) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={acknowledged} onChange={e=>setAcknowledged(e.target.checked)} /> Acknowledge warnings and override</label>}
      </>}
      {warnings.length>0 && <div className="rounded border border-yellow-500 p-3 text-sm">{warnings.map(w=><p key={w.code}>{w.message}</p>)}</div>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  </Dialog>;
}
