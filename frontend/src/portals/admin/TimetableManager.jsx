import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Info, Lightbulb, Lock, LockOpen, Plus, ShieldCheck, Shuffle, Sparkles, Trash2, Users, Wand2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Tabs } from '@/components/ui/tabs';
import { TimetableGrid } from '@/components/TimetableGrid';
import { BlockEditor } from '@/components/BlockEditor';
import { FixedClassroomPicker } from '@/components/FixedClassroomPicker';
import { ValidationReport } from '@/components/ValidationReport';
import { TeachingAssignments } from './TeachingAssignments';
import { MissingFaculty } from './MissingFaculty';
import { cn, WEEKDAYS } from '@/lib/utils';
import { PageState } from '@/components/PageState';

function DelegatedPermissions({ deptId, deptCode }) {
  const toast = useToast(); const qc = useQueryClient();
  const [professorId, setProfessorId] = useState('');
  const list = useQuery({ queryKey: ['tt', 'permissions', deptId], queryFn: () => api.get('/timetable/permissions') });
  const candidates = useQuery({ queryKey: ['tt', 'permission-candidates', deptId], queryFn: () => api.get('/timetable/permissions/candidates') });
  const grant = useMutation({
    mutationFn: () => api.post('/timetable/permissions', { professorId, deptId }),
    onSuccess: () => { setProfessorId(''); qc.invalidateQueries({ queryKey: ['tt', 'permissions'] }); qc.invalidateQueries({ queryKey: ['tt', 'perm-me'] }); toast.success('Timetable permission granted'); },
    onError: (e) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: (id) => api.del(`/timetable/permissions/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tt', 'permissions'] }); qc.invalidateQueries({ queryKey: ['tt', 'perm-me'] }); toast.success('Timetable permission revoked'); },
    onError: (e) => toast.error(e.message),
  });
  const scoped = (list.data || []).filter((p) => p.dept_id === deptId);
  const allowed = new Set(scoped.map((p) => p.professor_id));
  const available = (candidates.data || []).filter((p) => p.deptId === deptId && !allowed.has(p.id));
  return <Card><CardHeader><div><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Department timetable permissions</CardTitle><CardDescription>Grant or revoke timetable editing access for professors in {deptCode}. Your authority is limited to this department.</CardDescription></div></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap items-end gap-2"><Field label="Professor"><Select className="w-72" value={professorId} onChange={(e) => setProfessorId(e.target.value)}><option value="">Select professor…</option>{available.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.loginId})</option>)}</Select></Field><Button onClick={() => grant.mutate()} disabled={!professorId} loading={grant.isPending}>Grant access</Button></div>
      {list.isLoading ? <Skeleton className="h-16" /> : !scoped.length ? <p className="text-sm text-muted-foreground">No additional professors have timetable access in this department.</p> : <ul className="divide-y rounded-lg border">{scoped.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2"><div><p className="text-sm font-medium">{p.full_name}</p><p className="font-mono text-[11px] text-muted-foreground">{p.login_id}</p></div><Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === p.id} onClick={() => confirm(`Revoke ${p.full_name}'s ${deptCode} permission?`) && revoke.mutate(p.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" />Revoke</Button></li>)}</ul>}
    </CardContent></Card>;
}

const ICON = { high: AlertTriangle, medium: Lightbulb, info: Info };
const TONE = { high: 'text-destructive', medium: 'text-warning', info: 'text-primary' };

/** Used by the admin and by professors the admin has given permission. The server enforces the scope. */
export default function TimetableManager() {
  const toast = useToast(); const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const classes = useQuery({ queryKey: ['tt', 'classes'], queryFn: () => api.get('/timetable/classes'), retry: false });
  const access = useQuery({ queryKey: ['tt', 'perm-me'], queryFn: () => api.get('/timetable/permissions/me'), retry: false });
  const [deptId, setDeptId] = useState(() => searchParams.get('deptId') || '');
  const [semester, setSemester] = useState(() => searchParams.get('semester') || '');
  const [tab, setTab] = useState(() => searchParams.get('tab') === 'teachers' ? 'teachers' : 'schedule');
  const [divId, setDivId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [sel, setSel] = useState(null);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(null);
  const [addForm, setAddForm] = useState({ subjectId: '', roomId: '' });

  const departments = [...new Map((classes.data || []).map((c) => [c.deptId, c])).values()];
  const semesters = (classes.data || []).filter((c) => String(c.deptId) === deptId);
  const cls = semesters.find((c) => String(c.semester) === semester);
  const clsKey = cls ? `${cls.deptId}-${cls.semester}` : '';
  const hodDeptCode = classes.data?.find((c) => c.deptId === access.data?.hodDeptId)?.deptCode || 'your department';
  useEffect(() => { if (!deptId && departments[0]) setDeptId(String(departments[0].deptId)); }, [classes.data, deptId]);
  useEffect(() => { if (!semester && semesters[0]) setSemester(String(semesters[0].semester)); }, [classes.data, deptId, semester]);
  useEffect(() => {
    if (!classes.data?.length) return;
    if (!classes.data.some((c) => String(c.deptId) === deptId)) {
      setDeptId(String(classes.data[0].deptId));
      setSemester('');
    } else if (!classes.data.some((c) => String(c.deptId) === deptId && String(c.semester) === semester)) {
      const firstSemester = classes.data.find((c) => String(c.deptId) === deptId)?.semester;
      setSemester(firstSemester ? String(firstSemester) : '');
    }
  }, [classes.data, deptId, semester]);
  useEffect(() => { setPreview(null); setSel(null); setDivId(cls?.divisions[0]?.id ?? null); }, [clsKey]); // eslint-disable-line

  const saved = useQuery({ queryKey: ['tt', 'slots', divId], queryFn: () => api.get('/timetable/slots', { divisionId: divId }), enabled: !!divId });
  const subjects = useQuery({ queryKey: ['tt', 'subjects', clsKey], queryFn: () => api.get('/timetable/subjects', { deptId: cls.deptId, semester: cls.semester }), enabled: !!cls });
  const rooms = useQuery({ queryKey: ['tt', 'rooms'], queryFn: () => api.get('/timetable/rooms') });
  const sugg = useQuery({ queryKey: ['tt', 'sugg', clsKey, saved.dataUpdatedAt], queryFn: () => api.get('/timetable/suggestions', { deptId: cls.deptId, semester: cls.semester }), enabled: !!cls && !preview });
  const alts = useQuery({ queryKey: ['tt', 'alts', sel?.id], queryFn: () => api.get(`/timetable/slots/${sel.id}/alternatives`), enabled: !!sel?.id });

  const refresh = () => { qc.invalidateQueries({ queryKey: ['tt'] }); };
  const err = (e) => toast.error(e.message, e.code === 'VALIDATION' ? e.details?.map((d) => d.message).join(' · ') : undefined);

  /** Soft conflicts (professor outside their window) can be overridden after confirmation. */
  const withForce = async (fn) => {
    try { return await fn(false); } catch (e) {
      if (e.code === 'PROFESSOR_UNAVAILABLE' && confirm(`${e.message}. Place it anyway?`)) return fn(true);
      if (e.code === 'WORKLOAD_WARNING') {
        const warning = e.details?.[0];
        const alternatives = warning?.sessions?.[0]?.replacements?.map(t=>t.name+' ('+t.assigned+'h)').join(', ');
        if (confirm(`${warning?.name || 'Professor'}: ${warning?.assigned} / ${warning?.limit} hours. ${alternatives ? 'Free replacements: '+alternatives+'. ' : ''}Override and continue?`))
          return fn(true);
      }
      throw e;
    }
  };

  const gen = useMutation({
    mutationFn: ({ commit, seed, acknowledge }) => api.post('/timetable/generate', { deptId: cls.deptId, semester: cls.semester, commit, ...(seed && { seed }), ...(acknowledge && { acknowledge }) }),
    onSuccess: (r) => {
      if (r.committed) { setPreview(null); toast.success(`Timetable saved — ${r.placed} lectures placed${r.kept ? `, ${r.kept} locked kept` : ''}`); refresh(); }
      else setPreview(r);
    },
    onError: err,
  });
  const place = useMutation({ mutationFn: (b) => withForce((force) => api.put('/timetable/slots', { ...b, ...(force && { force: true }) })), onSuccess: () => { setAdding(null); refresh(); }, onError: err });
  const move = useMutation({ mutationFn: ({ id, weekday, period, roomId }) => withForce((force) => api.post(`/timetable/slots/${id}/move`, { weekday, period, ...(roomId !== undefined && { roomId }), ...(force && { force: true }) })), onSuccess: () => { setSel(null); refresh(); }, onError: err });
  const lock = useMutation({ mutationFn: ({ id, locked }) => api.post(`/timetable/slots/${id}/lock`, { locked }), onSuccess: (_r, v) => { setSel((s) => s && { ...s, locked: v.locked }); setEditing(null); refresh(); }, onError: err });
  const del = useMutation({ mutationFn: (id) => api.del(`/timetable/slots/${id}`), onSuccess: () => { setSel(null); setEditing(null); refresh(); toast.success('Timetable slot cleared'); }, onError: err });

  const slots = useMemo(() => (preview ? preview.slots.filter((s) => s.divisionId === divId).map((s) => ({ ...s, preview: true })) : saved.data?.slots || []), [preview, saved.data, divId]);
  const grid = saved.data;

  const onCell = (weekday, period, slot) => {
    if (preview) return;
    if (slot) { setSel(slot); setEditing(slot); return; }
    if (!sel) {
      if (slot) setSel(slot);
      else {
        const fixedRoomId = cls?.divisions?.find((d) => d.id === divId)?.fixedRoomId;
        setAddForm({ subjectId: '', roomId: fixedRoomId ? String(fixedRoomId) : '' });
        setAdding({ weekday, period });
      }
      return;
    }
    if (slot && slot.id === sel.id) return setSel(null);
    if (slot) return setSel(slot);
    move.mutate({ id: sel.id, weekday, period });
  };

  if (classes.isLoading) return <PageState title="Timetable manager" query={classes} />;
  if (classes.error) return <EmptyState icon={AlertTriangle} title="You can’t manage timetables" hint="Ask the administrator to give you timetable permission." />;
  if (!classes.data.length) return access.data?.isHod ? <><PageHeader title="Timetable manager" description="Manage timetable editing access within your department." /><DelegatedPermissions deptId={access.data.hodDeptId} deptCode="your department" /></> : <EmptyState title="No classes found" hint="Create departments and subjects first." />;
  const divisions = cls?.divisions || [];
  const currentDivision = divisions.find((d) => d.id === divId);
  const needed = subjects.data?.reduce((a, s) => a + (s.teachers?.some((t) => t.divisionId === divId) ? s.weekly : 0), 0) || 0;

  return (
    <>
      <PageHeader title="Timetable manager" description="Generate a conflict-free timetable per division, then fine-tune it. Every division gets its own."
        actions={<Button onClick={() => { setTab('schedule'); gen.mutate({ commit: false }); }} loading={gen.isPending && !gen.variables?.commit} disabled={!divisions.length}><Wand2 className="h-4 w-4" />Generate preview</Button>} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={deptId} onChange={(e) => { const nextDept = e.target.value; setDeptId(nextDept); const firstSemester = classes.data.find((c) => String(c.deptId) === nextDept)?.semester; setSemester(firstSemester ? String(firstSemester) : ''); }} className="w-32" aria-label="Department">
          {departments.map((d) => <option key={d.deptId} value={d.deptId}>{d.deptCode}</option>)}
        </Select>
        <Select value={semester} onChange={(e) => setSemester(e.target.value)} className="w-36" aria-label="Semester" disabled={!semesters.length}>
          {semesters.map((c) => <option key={`${c.deptId}-${c.semester}`} value={c.semester}>Semester {c.semester}</option>)}
        </Select>
        <Tabs value={tab} onChange={setTab} items={[{ value: 'teachers', label: '1. Who teaches what', icon: Users }, { value: 'schedule', label: '2. Build timetable', icon: Wand2 }, { value: 'review', label: '3. Review', icon: Sparkles, count: sugg.data?.suggestions.length || undefined }, ...(access.data?.isHod ? [{ value: 'permissions', label: '4. Permissions', icon: ShieldCheck }] : [])]} />
      </div>
      {tab === 'permissions' && access.data?.isHod ? <DelegatedPermissions deptId={access.data.hodDeptId} deptCode={hodDeptCode} /> : tab === 'teachers' ? (cls ? <TeachingAssignments cls={cls} /> : <Skeleton className="h-72" />) : !divisions.length ? <EmptyState title="No divisions in this class yet" hint="The administrator creates divisions (A, B…) and assigns students in Timetable setup." /> : (<>
        {tab === 'schedule' && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Tabs value={String(divId)} onChange={(v) => { setDivId(Number(v)); setSel(null); }} items={divisions.map((d) => ({ value: String(d.id), label: `Division ${d.name}`, count: d.students }))} />
          <p className="text-xs text-muted-foreground">{subjects.data?.length || 0} subjects · {needed} lectures/week per division</p>
        </div>}
        {tab === 'schedule' && currentDivision && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 text-sm">
          <Badge tone="primary">Fixed classroom · {rooms.data?.find(r=>r.id===currentDivision.fixedRoomId)?.name || 'Not assigned'}</Badge>
          <FixedClassroomPicker division={currentDivision} />
        </div>}

        {preview && (
          <Card className="mb-4 border-accent/60 bg-accent/10"><CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="flex items-center gap-2 font-medium"><Shuffle className="h-4 w-4" />Preview — not saved yet</p>
              <p className="text-xs text-muted-foreground">{preview.placed} timetable periods placed for all divisions{preview.unplaced.length ? ` · ${preview.unplaced.length} requirement(s) could not be placed` : ' · all required sessions fit'} · locked slots are kept</p></div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setPreview(null)}><X className="h-4 w-4" />Discard</Button>
              <Button variant="outline" onClick={() => gen.mutate({ commit: false })} loading={gen.isPending && !gen.variables?.commit}>Try another layout</Button>
              <Button disabled={preview.unplaced.length > 0 || preview.report?.canApply === false} onClick={() => {
                const hasWarnings = !!preview.workloadWarnings?.length || preview.report?.laboratoryCapacity.valid === false;
                if (!hasWarnings || confirm('Acknowledge workload and capacity warnings and publish?'))
                  gen.mutate({ commit: true, seed: preview.seed, acknowledge: hasWarnings });
              }} loading={gen.isPending && gen.variables?.commit}><Check className="h-4 w-4" />Apply & publish</Button>
            </div>
            {cls && <MissingFaculty key={`${clsKey}-${preview.seed}`} cls={cls} unplaced={preview.unplaced} onSaved={() => gen.mutate({ commit: false })} />}
            <ValidationReport report={preview.report} subjects={subjects.data || []} divisions={divisions} />
            {preview.quotas && <div className="w-full space-y-1 text-xs"><p className="font-semibold">Subject quota summary</p>{preview.quotas.map((q,i) => <p key={i}>{subjects.data?.find(s=>s.id===q.subjectId)?.name || q.subjectId} · Theory: {q.theory.scheduled}/{q.theory.required}{q.labs.length ? ` · Lab: ${q.labs.map(b=>`${b.scheduled}/${b.required} periods per batch ${b.batchNumber}`).join(" · ")}` : ''}</p>)}</div>}
            {preview.workloadWarnings?.map(w => <div key={w.professorId} className="w-full rounded-md border border-red-400 bg-red-50 p-3 text-sm text-red-800">
              <p className="font-semibold">{w.name} · {w.assigned} / {w.limit} hrs — Overload warning</p>
              {w.sessions.map((s,i)=><p key={i} className="mt-1 text-xs">Subject {subjects.data?.find(x=>x.id===s.subjectId)?.name || s.subjectId} · {WEEKDAYS[s.weekday]} P{s.period} · {s.replacements.slice(0,3).map(t=>t.name+' ('+t.assigned+'/'+t.limit+'h)').join(', ') || 'No free replacement'}</p>)}
            </div>)}
            {preview.unplaced.length > 0 && <ul className="w-full space-y-1 text-xs text-destructive">{preview.unplaced.map((u, i) => <li key={i}>• Division {u.divisionName || cls.divisions.find((d) => d.id === u.divisionId)?.name || u.divisionId}: {subjects.data?.find((s) => s.id === u.subjectId)?.name || u.subjectCode || u.subjectId} · {u.type === 'lab' ? `Practical ${u.batchKey || ''}` : 'Theory'} — {u.missing} period(s) missing{u.professorName ? ` · ${u.professorName}` : ''}. {u.reason}</li>)}</ul>}
          </CardContent></Card>
        )}

        {tab === 'schedule' && <div className={cn('grid gap-4', sel && !preview && 'xl:grid-cols-[1fr_340px]')}>
          <div className="space-y-2">
            {!grid ? <Skeleton className="h-96" /> : (
              <TimetableGrid compact periods={grid.periods} config={grid.config} slots={slots} onCellClick={onCell} selected={sel}
                empty={(d, p) => (sel && !preview ? <span className="flex h-full items-center justify-center text-[10px] text-muted-foreground">move here</span> : !preview ? <Plus className="m-auto mt-5 h-3.5 w-3.5 text-muted-foreground/30" /> : null)}
                cell={(s) => (<><div className="flex items-start justify-between gap-1"><p className="truncate font-semibold leading-tight">{s.subjectName}</p>{s.locked && <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />}</div><p className="truncate text-[11px] text-muted-foreground">{s.professorName}</p>{s.roomName && <p className="text-[11px] text-muted-foreground">{s.roomName}</p>}</>)} />
            )}
            <p className="text-xs text-muted-foreground">{preview ? 'Dashed cells are a preview.' : sel ? 'Click an empty cell to move the selected lecture there, or another lecture to select it.' : 'Click a lecture to select / move / lock it, or an empty cell to add one.'}</p>
          </div>

          <div className="space-y-4">
            {sel && !preview ? (
              <Card><CardHeader><div><CardTitle>{sel.subjectName}</CardTitle><CardDescription>{sel.professorName} · {WEEKDAYS[sel.weekday]} P{sel.period}</CardDescription></div><button onClick={() => setSel(null)} aria-label="Close" className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button></CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setEditing(sel)}>Edit block</Button>
                    <Button size="sm" variant="outline" onClick={() => lock.mutate({ id: sel.id, locked: !sel.locked })}>{sel.locked ? <><LockOpen className="h-3.5 w-3.5" />Unlock</> : <><Lock className="h-3.5 w-3.5" />Lock</>}</Button>
                    <Button size="sm" variant="outline" onClick={() => confirm('Remove this lecture from the timetable?') && del.mutate(sel.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" />Remove</Button>
                  </div>
                  <p className="flex items-center gap-1.5 text-xs font-medium"><Sparkles className="h-3.5 w-3.5 text-accent" />Best alternative slots</p>
                  {alts.isLoading ? <Skeleton className="h-16" /> : !alts.data?.length ? <p className="text-xs text-muted-foreground">No free slot works for the division, professor and a room.</p> : (
                    <ul className="space-y-1.5">{alts.data.map((a) => (
                      <li key={`${a.weekday}-${a.period}`} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
                        <div><p className="font-medium">{WEEKDAYS[a.weekday]} {a.start}–{a.end}</p><p className="text-muted-foreground">{a.reasons.join(' · ') || 'valid slot'}</p></div>
                        <Button size="sm" variant="soft" onClick={() => move.mutate({ id: sel.id, weekday: a.weekday, period: a.period, roomId: a.roomId })}>Move</Button>
                      </li>))}</ul>)}
                </CardContent></Card>
            ) : null}
          </div>
        </div>}

        {tab === 'review' && (
            <Card>
              <CardHeader><div><CardTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-accent" />Smart assistant</CardTitle><CardDescription>Rule-based review of this class</CardDescription></div></CardHeader>
              <CardContent className="space-y-2">
                {preview ? <p className="text-xs text-muted-foreground">Apply the preview to get suggestions.</p> : sugg.isLoading ? <Skeleton className="h-24" /> : sugg.data?.suggestions.length === 0 ? <p className="flex items-center gap-2 text-sm text-success"><Check className="h-4 w-4" />Looks good — no issues found.</p> : (
                  <ul className="max-h-[420px] space-y-2 overflow-y-auto scroll-thin">
                    {sugg.data?.suggestions.slice(0, 40).map((s) => { const I = ICON[s.severity]; return (
                      <li key={s.id} className="rounded-lg border p-2.5 text-xs">
                        <div className="flex gap-2"><I className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', TONE[s.severity])} /><p>{s.message}</p></div>
                        {s.fix && <Button size="sm" variant="soft" className="mt-2" onClick={() => move.mutate({ id: s.fix.slotId, weekday: s.fix.weekday, period: s.fix.period, roomId: s.fix.roomId })}>{s.fix.label}</Button>}
                      </li>); })}
                  </ul>)}
              </CardContent>
            </Card>
        )}
      </>)}

      {editing && <BlockEditor key={editing.id} slot={editing} slots={slots} subjects={subjects.data || []}
        rooms={rooms.data || []} config={grid.config} division={divisions.find(d=>d.id===divId)?.name}
        semester={cls.semester} onClose={()=>setEditing(null)}
        onClear={()=>confirm('Clear this timetable block?') && del.mutate(editing.id)}
        onToggleLock={()=>lock.mutate({id:editing.id,locked:!editing.locked})}
        onSelectSlot={next=>setEditing(next)}
        onSaved={()=>{setEditing(null);setSel(null);refresh();toast.success('Block updated');}} />}
      <Dialog open={!!adding} onClose={() => setAdding(null)} title="Add a lecture" description={adding && `${WEEKDAYS[adding.weekday]} · period ${adding.period}`}
        footer={<><Button variant="outline" onClick={() => setAdding(null)}>Cancel</Button><Button disabled={!addForm.subjectId} loading={place.isPending} onClick={() => place.mutate({ divisionId: divId, weekday: adding.weekday, period: adding.period, subjectId: +addForm.subjectId, roomId: addForm.roomId ? +addForm.roomId : null })}>Add</Button></>}>
        <div className="space-y-4">
          <Field label="Subject"><Select value={addForm.subjectId} onChange={(e) => setAddForm({ ...addForm, subjectId: e.target.value })}><option value="">Select…</option>{(subjects.data || []).map((s) => { const have = slots.filter((x) => x.subjectId === s.id).length; const t = s.teachers?.find((x) => x.divisionId === divId); return <option key={s.id} value={s.id} disabled={!t}>{s.code} · {s.name} — L{s.lectureHours ?? s.weekly}h / Lab{s.labHours ?? 0}h · {t?.professorName || 'no professor for this division'} ({have}/{s.weekly})</option>; })}</Select></Field>
          <Field label="Classroom"><Select value={addForm.roomId} onChange={(e) => setAddForm({ ...addForm, roomId: e.target.value })}><option value="">{divisions.find(d=>d.id===divId)?.fixedRoomId ? 'Use fixed classroom' : 'No room'}</option>{(rooms.data || []).filter(r=>r.is_available && r.room_type==='CLASSROOM').map((r) => <option key={r.id} value={r.id}>{r.name} · {r.capacity} seats</option>)}</Select></Field>
          <p className="text-xs text-muted-foreground">The server rejects clashes (professor, division, room) and warns if the professor is outside their availability.</p>
        </div>
      </Dialog>
    </>
  );
}
