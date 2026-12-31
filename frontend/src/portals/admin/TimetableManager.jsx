import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Info, Lightbulb, Lock, LockOpen, Plus, Shuffle, Sparkles, Trash2, Users, Wand2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Tabs } from '@/components/ui/tabs';
import { TimetableGrid, SessionTag } from '@/components/TimetableGrid';
import { DivisionClassrooms } from '@/components/DivisionClassrooms';
import { ScheduleDetail } from '@/components/ScheduleDetail';
import { PreviewAssistant } from '@/components/PreviewAssistant';
import { ValidationReport } from '@/components/ValidationReport';
import { TeachingAssignments } from './TeachingAssignments';
import { FacultyDirectory } from './FacultyDirectory';
import { useAuth } from '@/context/AuthContext';
import { useSearchParams } from 'react-router-dom';
import { cn, WEEKDAYS } from '@/lib/utils';
import { moveDraftSession } from '@/lib/timetableDraft';
import { publishSemesterPreview } from '@/lib/sharedPublish';
import { readPreview, writePreview } from '@/lib/previewStorage';
import { withFreeActivities } from '@/lib/freeActivities';
import { PublishedBlockEditor } from '@/components/PublishedBlockEditor';
import { PreviewQuotas } from '@/components/PreviewQuotas';

const ICON = { high: AlertTriangle, medium: Lightbulb, info: Info };
const TONE = { high: 'text-destructive', medium: 'text-warning', info: 'text-primary' };

/** Used by the admin and by professors the admin has given permission. The server enforces the scope. */
export default function TimetableManager() {
  const toast = useToast(); const qc = useQueryClient();
  const { user } = useAuth(); const [params] = useSearchParams();
  const classes = useQuery({ queryKey: ['tt', 'classes'], queryFn: () => api.get('/timetable/classes'), retry: false });
  const [clsKey, setClsKey] = useState('');
  const [semesterMode, setSemesterMode] = useState('separate');
  const [tab, setTab] = useState(() => params.get('tab') === 'teachers' ? 'teachers' : 'schedule');
  const [assignmentView, setAssignmentView] = useState(false);
  const [divId, setDivId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [sharedPreview, setSharedPreview] = useState(null);
  const [draftMode, setDraftMode] = useState(false);
  const [draftRevision, setDraftRevision] = useState(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [hydratedKey,setHydratedKey]=useState(null);
  const [checkedReport, setCheckedReport] = useState(null);
  const [needsReview,setNeedsReview]=useState(false);
  const [detail,setDetail]=useState(null);
  const [issueFocus,setIssueFocus]=useState(null);
  const gridRef=useRef(null);
  const [block,setBlock]=useState(null);
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(null);
  const [addForm, setAddForm] = useState({ subjectId: '', roomId: '' });

  const cls = classes.data?.find((c) => `${c.deptId}-${c.semester}` === clsKey);
  const semesterNumbers = semesterMode === 'odd' ? [1, 3, 5, 7] : semesterMode === 'even' ? [2, 4, 6, 8] : [1, 2, 3, 4, 5, 6, 7, 8];
  const availableClasses = (classes.data || []).filter(c => semesterNumbers.includes(c.semester));
  const departments = [...new Map((classes.data || []).map(c => [c.deptId, c])).values()];
  const changeClass = (department, semester, mode = semesterMode) => {
    if (sharedPreview && mode === semesterMode && department === cls?.deptId) {
      if (clsKey !== `${department}-${semester}`) setDraftMode(false);
      setClsKey(`${department}-${semester}`);
      return;
    }
    setSharedPreview(null);
    setPreview(null);
    setDraftMode(false);
    setDraftDirty(false);
    setNeedsReview(false);
    const allowed = mode === 'odd' ? [1, 3, 5, 7] : mode === 'even' ? [2, 4, 6, 8] : [1, 2, 3, 4, 5, 6, 7, 8];
    const options = (classes.data || []).filter(c => allowed.includes(c.semester));
    const next = options.find(c => c.deptId === department && c.semester === semester)
      || options.find(c => c.deptId === department) || options[0];
    setClsKey(next ? `${next.deptId}-${next.semester}` : '');
  };
  useEffect(() => { if (!clsKey && classes.data?.[0]) setClsKey(`${classes.data[0].deptId}-${classes.data[0].semester}`); }, [classes.data, clsKey]);
  useEffect(() => { setSel(null); setCheckedReport(null); setDivId(cls?.divisions[0]?.id ?? null); }, [clsKey]); // eslint-disable-line
  useEffect(() => {
    if (!sharedPreview || !cls) return;
    setPreview(sharedPreview.previews.find(p => !p.published && p.deptId === cls.deptId && p.semester === cls.semester) || null);
  }, [sharedPreview, clsKey]); // eslint-disable-line

  const previewKey=user?.id ? 'timetable:'+user.id : null;
  useEffect(()=>{
    if (!previewKey || !classes.data || hydratedKey===previewKey) return;
    let active=true;
    readPreview(previewKey).then(snapshot=>{
      if (!active) return;
      if (snapshot?.clsKey && classes.data.some(c=>c.deptId+'-'+c.semester===snapshot.clsKey) &&
          (snapshot.preview || snapshot.sharedPreview)) {
        setSemesterMode(snapshot.semesterMode || 'separate');
        setClsKey(snapshot.clsKey);
        setSharedPreview(snapshot.sharedPreview || null);
        setPreview(snapshot.preview || null);
        setDraftMode(!!snapshot.draftMode);
        setDraftRevision(snapshot.draftRevision ?? null);
        setDraftDirty(!!snapshot.draftDirty);
        setNeedsReview(!!snapshot.needsReview);
        setTab('schedule');
      }
    }).catch(()=>{}).finally(()=>{if(active) setHydratedKey(previewKey);});
    return ()=>{active=false;};
  },[previewKey,classes.data,hydratedKey]);
  useEffect(()=>{
    if (!previewKey || hydratedKey!==previewKey) return;
    const snapshot=preview || sharedPreview ? {clsKey,semesterMode,preview,sharedPreview,draftMode,draftRevision,draftDirty,needsReview} : null;
    writePreview(previewKey,snapshot).catch(()=>toast.error('Browser could not save the preview for refresh.'));
  },[previewKey,hydratedKey,clsKey,semesterMode,preview,sharedPreview,draftMode,draftRevision,draftDirty,needsReview]); // eslint-disable-line

  const saved = useQuery({ queryKey: ['tt', 'slots', divId], queryFn: () => api.get('/timetable/slots', { divisionId: divId }), enabled: !!divId });
  const subjects = useQuery({ queryKey: ['tt', 'subjects', clsKey], queryFn: () => api.get('/timetable/subjects', { deptId: cls.deptId, semester: cls.semester }), enabled: !!cls });
  const rooms = useQuery({ queryKey: ['tt', 'rooms'], queryFn: () => api.get('/timetable/rooms') });
  const storedDraft = useQuery({ queryKey: ['tt', 'draft', clsKey],
    queryFn: () => api.get('/timetable/draft', { deptId:cls.deptId, semester:cls.semester }), enabled: !!cls });
  const restoredDraftClass = useRef(null);
  useEffect(() => { restoredDraftClass.current = null; }, [clsKey]);
  useEffect(() => {
    if (restoredDraftClass.current === clsKey || hydratedKey !== previewKey || !storedDraft.isSuccess || storedDraft.isFetching) return;
    restoredDraftClass.current = clsKey;
    if (!storedDraft.data || (draftMode && draftDirty)) return;
    setDraftMode(true);
    setDraftDirty(false);
    setDraftRevision(storedDraft.data.revision);
    setPreview(storedDraft.data.payload);
    setNeedsReview(false);
  }, [clsKey, hydratedKey, previewKey, storedDraft.isSuccess, storedDraft.isFetching, storedDraft.data, draftMode, draftDirty]);
  const sugg = useQuery({ queryKey: ['tt', 'sugg', clsKey, saved.dataUpdatedAt], queryFn: () => api.get('/timetable/suggestions', { deptId: cls.deptId, semester: cls.semester }), enabled: !!cls && !preview });
  const alts = useQuery({ queryKey: ['tt', 'alts', sel?.id], queryFn: () => api.get(`/timetable/slots/${sel.id}/alternatives`), enabled: !!sel?.id && !preview });

  const refresh = () => { qc.invalidateQueries({ queryKey: ['tt'] }); };
  const publishShared = useMutation({
    mutationFn: ({ item, revision }) => publishSemesterPreview(api, item, revision),
    onSuccess: (_, { item, group }) => {
      setSharedPreview(current => current !== group ? current : {
        ...current, previews: current.previews.map(p => p === item ? { ...p, published: true } : p),
      });
      setSel(null);
      setCheckedReport(null);
      toast.success(`${item.deptCode} Semester ${item.semester} published.`);
    },
    onError: e => toast.error(e.message),
    onSettled: refresh,
  });
  const err = (e) => toast.error(e.message, e.code === 'VALIDATION' ? e.details?.map((d) => d.message).join(' · ') : undefined);
  const saveDraft = useMutation({
    mutationFn: async () => {
      const {seed,slots,unplaced,autoAssignments,placed,kept,report,workloadWarnings}=preview;
      if (sharedPreview) {
        const drafts = await Promise.all(sharedPreview.previews.filter(p => !p.published).map(async p => {
          const selected = p.deptId === cls.deptId && p.semester === cls.semester;
          const item = selected ? preview : p;
          const saved = await api.get('/timetable/draft', {deptId:p.deptId,semester:p.semester});
          const {seed,slots,unplaced,autoAssignments,placed,kept,report,workloadWarnings} = item;
          return {semester:p.semester, revision:selected && draftMode ? draftRevision : saved?.revision ?? null,
            payload:{seed,slots,unplaced,autoAssignments,placed,kept,report:report ?? p.report,workloadWarnings}};
        }));
        const result = await api.post('/timetable/draft/batch', {deptId:cls.deptId,drafts});
        return {...result,revision:result.saved.find(d=>d.semester===cls.semester)?.revision};
      }
      return api.post('/timetable/draft', {deptId:cls.deptId,semester:cls.semester,
        revision:draftMode ? draftRevision : storedDraft.data?.revision ?? null, payload:{seed,slots,unplaced,autoAssignments,placed,kept,report,workloadWarnings}});
    },
    onSuccess: (result) => {
      setCheckedReport(null);
      if (result.revision != null) {
        setDraftMode(true);
        setDraftRevision(result.revision);
      }
      setDraftDirty(false);
      setSel(null);
      toast.success(result.saved ? `${result.saved.length} semester drafts saved.` : 'Draft saved.');
      qc.invalidateQueries({queryKey:['tt','draft']});
    }, onError:err,
  });
  const validateDraft = useMutation({
    mutationFn: () => api.post('/timetable/draft/validate', {deptId:cls.deptId,semester:cls.semester,revision:storedDraft.data.revision}),
    onSuccess: r => setCheckedReport(r.report),
    onError: err,
  });
  const publishDraft = useMutation({
    mutationFn: (acknowledge) => api.post('/timetable/draft/publish', {deptId:cls.deptId,semester:cls.semester,
      revision:storedDraft.data.revision,acknowledge}),
    onSuccess: () => { setPreview(null); setSharedPreview(null); setDraftMode(false); setDraftDirty(false); setSel(null);
      toast.success('This semester has been published.'); refresh(); },
    onError: (e) => { if (e.details?.theory) setCheckedReport(e.details);
      if (e.code === 'TIMETABLE_WARNINGS') {
      if (confirm('Workload or capacity warnings remain. Publish this saved draft anyway?')) publishDraft.mutate(true);
    } else err(e); },
  });
  const deleteDraft = useMutation({ mutationFn: () => api.del(`/timetable/draft?deptId=${cls.deptId}&semester=${cls.semester}&revision=${storedDraft.data.revision}`),
    onSuccess: () => { toast.success('Saved draft discarded.'); qc.invalidateQueries({queryKey:['tt','draft',clsKey]});
      if (draftMode) { setPreview(null); setDraftMode(false); setSel(null); } }, onError:err });
  const loadDraft = () => {
    if (!storedDraft.data || (preview && !confirm('Replace the current preview with the saved draft?'))) return;
    setSharedPreview(null); setDraftMode(true); setDraftDirty(false); setDraftRevision(storedDraft.data.revision); setPreview(storedDraft.data.payload); setSel(null); setTab('schedule');
  };
  const generateSet = useMutation({
    mutationFn: async (seed = 1) => {
      const started=await api.post('/timetable/generate-semester-set', { mode: semesterMode, deptId: cls.deptId, seed });
      if (started.previews) return started;
      if (!started.jobId) throw new Error('The preview service returned an invalid response.');
      for (let i=0;i<100;i++) {
        await new Promise(resolve=>setTimeout(resolve,2000));
        const job=await api.get('/timetable/generate-semester-set/jobs/'+started.jobId);
        if (job.status==='complete') return job.result;
        if (job.status==='failed') throw new Error(job.error || 'Preview failed. Please retry.');
      }
      throw new Error('Preview timed out. Please retry.');
    },
    onSuccess: (r) => {
      if (!r.previews.length) { toast.error('No divisions found for these semesters.'); return; }
      const selected = r.previews.find(p => p.deptId === cls?.deptId && p.semester === cls?.semester) || r.previews[0];
      setDraftMode(false); setDraftDirty(false); setNeedsReview(false);
      setSharedPreview(r); setClsKey(`${selected.deptId}-${selected.semester}`); setSel(null); setTab('schedule');
    }, onError: err,
  });

  const sharedItem = !draftMode && sharedPreview?.previews.find(p => p.deptId === cls?.deptId && p.semester === cls?.semester);
  const publishSelected = sharedItem && !sharedItem.published && (
    <Button size="sm" loading={publishShared.isPending}
      disabled={needsReview || generateSet.isPending || !storedDraft.isSuccess || saveDraft.isPending || publishDraft.isPending || deleteDraft.isPending ||
        !sharedItem.report?.canApply || !sharedItem.slots.length || sharedItem.unplaced.some(u => !u.advisory)}
      onClick={() => {
        const replace = storedDraft.data ? 'Replace the saved draft and publish' : 'Save as draft and publish';
        if (confirm(`${replace} ${sharedItem.deptCode} Semester ${sharedItem.semester} for all its divisions? Other semesters will stay unchanged.`)) {
          publishShared.mutate({ item: sharedItem, group: sharedPreview, revision: storedDraft.data?.revision ?? null });
        }
      }}>
      <Check className="h-4 w-4" />Publish Semester {sharedItem.semester}
    </Button>
  );
  /** Soft conflicts (professor outside their window) can be overridden after confirmation. */
  const withForce = async (fn) => {
    try { return await fn(false); } catch (e) {
      if (e.code === 'PROFESSOR_UNAVAILABLE' && confirm(`${e.message}. Place it anyway?`)) return fn(true);
      throw e;
    }
  };

  const gen = useMutation({
    mutationFn: ({ commit, seed, moves = [], roomChoices = [], positions = [], acknowledge = false }) => api.post('/timetable/generate', { deptId: cls.deptId, semester: cls.semester, commit, acknowledge, draftMoves: moves, draftRooms:roomChoices, draftPositions:positions,
      ...(commit && {expectedAutoAssignments:(preview?.autoAssignments || []).map(({subjectId,divisionId,professorId})=>({subjectId,divisionId,professorId}))}), ...(seed && { seed }) }),
    onSuccess: (r, variables) => {
      setNeedsReview(false);
      setDraftMode(false);
      setSel(null);
      if (r.committed) { setPreview(null); toast.success(`Timetable saved — ${r.placed} lectures placed${r.kept ? `, ${r.kept} locked kept` : ''}`); refresh(); }
      else { setPreview(r); }
    },
    onError: err,
  });
  const positions = () => (preview?.slots || []).filter(s=>s.draftIndex!=null).map(s=>({
    divisionId:s.divisionId,subjectId:s.subjectId,sessionType:s.sessionType,batchKey:s.batchKey ?? null,
    weekday:s.weekday,period:s.period,roomId:s.sessionType==='lab' ? s.roomId ?? null : null
  }));
  const revalidatePreview = () => {
    if (sharedPreview || draftMode) { setNeedsReview(true); setSel(null); return; }
    if (preview) { setNeedsReview(true); gen.mutate({commit:false,seed:preview.seed,positions:positions()}); }
    setSel(null);
  };
  const place = useMutation({ mutationFn: (b) => withForce((force) => api.put('/timetable/slots', { ...b, ...(force && { force: true }) })), onSuccess: () => { setAdding(null); refresh(); }, onError: err });
  const move = useMutation({ mutationFn: ({ id, weekday, period, roomId }) => withForce((force) => api.post(`/timetable/slots/${id}/move`, { weekday, period, ...(roomId !== undefined && { roomId }), ...(force && { force: true }) })), onSuccess: () => { setSel(null); refresh(); }, onError: err });
  const lock = useMutation({ mutationFn: ({ id, locked }) => api.post(`/timetable/slots/${id}/lock`, { locked }), onSuccess: (_r, v) => { setSel((s) => s && { ...s, locked: v.locked }); refresh(); }, onError: err });
  const del = useMutation({ mutationFn: (id) => api.del(`/timetable/slots/${id}`), onSuccess: () => { setSel(null); refresh(); }, onError: err });

  const grid = saved.data;
  const slots = useMemo(() => {
    if (!preview) return saved.data?.slots || [];
    const result = preview.slots.filter(s => s.divisionId === divId).map(s => ({ ...s, preview: true }));
    if (!grid) return result;
    const days = [...grid.config.workingDays].sort((a,b) => ((a+6)%7)-((b+6)%7));
    const busy = new Set(result.map(s => `${s.weekday}|${s.period}`));
    const subjectDays = new Map(result.map(s => [`${s.subjectId}|${s.weekday}`, true]));
    for (const missing of preview.unplaced.filter(u => u.divisionId === divId)) {
      // An unplaced practical has no valid day for the complete batch round.
      // Keep the grid empty rather than suggesting isolated batch periods.
      if (missing.type==='lab' || missing.batchKey) continue;
      const subject = subjects.data?.find(s => s.id === missing.subjectId);
      if (!subject) continue;
      for (let n = 0; n < (missing.missing || 0); n++) {
        const candidates = days.flatMap(weekday => grid.periods.filter(p => !busy.has(`${weekday}|${p.period}`)).map(p => ({ weekday, period: p.period })));
        const cell = candidates.find(c => !subjectDays.has(`${subject.id}|${c.weekday}`)) || candidates[0];
        if (!cell) break;
        busy.add(`${cell.weekday}|${cell.period}`); subjectDays.set(`${subject.id}|${cell.weekday}`, true);
        result.push({ ...cell, divisionId: divId, subjectId: subject.id, subjectName: subject.name, subjectKind:subject.kind, groupId:subject.groupId, groupName:subject.groupName, pickCount:subject.pickCount, preview: true, tentative: true,
          sessionType: missing.type, batchKey: missing.batchKey, professorName: 'Draft · faculty or room pending' });
      }
    }
    return result;
  }, [preview, saved.data, divId, grid, subjects.data]);
  const displaySlots = useMemo(()=>{
    const complete=preview ? !!preview.report?.canApply && !preview.unplaced?.length : !!slots.length;
    if (!complete || !grid) return slots;
    return withFreeActivities(slots,grid.config,grid.periods,(subjects.data || []).filter(s=>s.timetable_exempt));
  },[slots,preview,grid,subjects.data]);

  // Keep the issue visible briefly after switching divisions. Draft cells
  // represent suggested positions and take precedence for unplaced lessons.
  const isIssueHighlighted = slot => !!issueFocus && issueFocus.divisionId===divId &&
    issueFocus.subjectIds.includes(slot.subjectId) &&
    (issueFocus.position
      ? slot.weekday===issueFocus.position.weekday && slot.period===issueFocus.position.period
      : (!slots.some(s=>s.tentative && s.subjectId===slot.subjectId) || !!slot.tentative));
  useEffect(()=>{
    if (!issueFocus || issueFocus.divisionId!==divId) return;
    const frame=requestAnimationFrame(()=>{
      gridRef.current?.querySelector('[data-issue-highlight="true"]')?.scrollIntoView({behavior:'smooth',block:'nearest',inline:'nearest'});
    });
    const timeout=setTimeout(()=>setIssueFocus(null),5000);
    return ()=>{ cancelAnimationFrame(frame); clearTimeout(timeout); };
  },[issueFocus,divId]);
  const focusIssue = (id,subjectIds) => {
    setDivId(id); setSel(null); setDetail(null);
    setIssueFocus({divisionId:id,subjectIds:[...new Set(subjectIds)]});
  };
  const focusSlot = slot => {
    if (!divisions.some(d=>d.id===slot.divisionId)) return;
    setDivId(slot.divisionId); setSel(null); setDetail(null);
    setIssueFocus({divisionId:slot.divisionId,subjectIds:[slot.subjectId],
      position:{weekday:slot.weekday,period:slot.period}});
  };

  const onCell = (weekday, period, slot) => {
    if (slot?.activity) slot=undefined;
    if (sharedPreview && !draftMode) { if (slot) setDetail({divisionId:divId,subjectId:slot.subjectId,slot}); return; }
    if (draftMode) {
      if (slot) { if (!slot.locked && slot.draftIndex != null) setSel(slot); return; }
      if (sel?.draftIndex != null && grid) {
        try {
          const moved=moveDraftSession(preview.slots,sel.draftIndex,weekday,period,grid.config,grid.periods);
          setPreview({...preview,slots:moved,report:null,workloadWarnings:[]}); setDraftDirty(true); setSel(null);
        } catch (e) { toast.error(e.message); }
      }
      return;
    }
    if (preview) {
      if (slot) { if (sel?.draftIndex != null && !slot) return; setDetail({divisionId:divId,subjectId:slot.subjectId,slot}); return; }
      if (sel?.draftIndex != null) gen.mutate({ commit: false, seed: preview.seed, moves: [{ index: sel.draftIndex, weekday, period }], positions:positions() });
      return;
    }
    if (!sel) { if (slot?.id) setBlock(slot); else if (slot) setDetail({divisionId:divId,subjectId:slot.subjectId,slot}); else setAdding({ weekday, period }); return; }
    if (slot && slot.id === sel.id) return setSel(null);
    if (slot?.id) return setBlock(slot);
    if (slot) return setDetail({divisionId:divId,subjectId:slot.subjectId,slot});
    move.mutate({ id: sel.id, weekday, period });
  };

  if (classes.isLoading) return <Skeleton className="h-96" />;
  if (classes.error) return <EmptyState icon={AlertTriangle} title="You can’t manage timetables" hint="Ask the administrator to give you timetable permission." />;
  if (!classes.data.length) return <EmptyState title="No classes found" hint="Create departments and subjects first." />;
  const divisions = cls?.divisions || [];
  const needed = subjects.data?.reduce((a, s) => a + (s.teachers?.some((t) => t.divisionId === divId) ? s.weekly : 0), 0) || 0;

  return (
    <>
      <PageHeader title="Timetable manager" description="Schedule subjects and faculty and set classrooms per division."
        actions={<>
          <Select value={semesterMode} className="w-44" aria-label="Semester mode" onChange={e => {
            const mode = e.target.value;
            setSemesterMode(mode);
            setSharedPreview(null);
            setPreview(null);
            setSel(null);
            changeClass(cls?.deptId, cls?.semester, mode);
          }}>
            <option value="separate">Separate Semester</option>
            <option value="even">Even Semester</option>
            <option value="odd">Odd Semester</option>
          </Select>
          <Select className="w-28" aria-label="Department" value={cls?.deptId ?? ''} onChange={e => changeClass(Number(e.target.value), cls?.semester)}>
            {departments.map(c => <option key={c.deptId} value={c.deptId}>{c.deptCode}</option>)}
          </Select>
          <Select className="w-36" aria-label="Semester" value={cls?.semester ?? ''} onChange={e => changeClass(cls?.deptId, Number(e.target.value))}>
            {semesterNumbers.map(n => <option key={n} value={n} disabled={!availableClasses.some(c => c.deptId === cls?.deptId && c.semester === n)}>Semester {n}</option>)}
          </Select>
          <Button variant="outline" onClick={() => semesterMode === 'separate' ? gen.mutate({ commit: false }) : generateSet.mutate()} loading={generateSet.isPending || (gen.isPending && !gen.variables?.commit)} disabled={(!divisions.length && (semesterMode === 'separate' || !availableClasses.some(c=>c.deptId===cls?.deptId && c.divisions.length))) || (semesterMode !== 'separate' && user?.role !== 'admin')}><Wand2 className="h-4 w-4" />Generate preview</Button>
        </>} />

      {semesterMode !== 'separate' && <p className="mb-3 text-sm text-muted-foreground">
        {cls?.deptCode} · {semesterMode === 'odd' ? 'Odd' : 'Even'} semesters · {semesterNumbers.join(', ')} · selected department only
      </p>}
      {sharedPreview && <Card className="mb-4"><CardContent className="space-y-3 pt-4">
        <div className="flex items-center justify-between gap-2"><p className="font-medium">Shared preview · {sharedPreview.mode} semesters</p>
          <Button variant="outline" size="sm" onClick={() => { setSharedPreview(null); setPreview(null); setDraftMode(false); setDraftDirty(false); }}>Discard all</Button></div>
        <p className="text-xs text-muted-foreground">Select a semester to publish all its divisions. Other semesters stay unchanged.</p>
        <div className="flex flex-wrap gap-2">{sharedPreview.previews.map(p => <Button key={`${p.deptId}-${p.semester}`} size="sm"
          variant={clsKey === `${p.deptId}-${p.semester}` ? 'default' : 'outline'}
          onClick={() => { if (clsKey !== `${p.deptId}-${p.semester}`) setDraftMode(false); setClsKey(`${p.deptId}-${p.semester}`); setTab('schedule'); }}>
          {p.deptCode} S{p.semester} · {p.published ? 'published' : p.unplaced.length ? `${p.unplaced.length} unplaced` : 'ready'}</Button>)}
          {publishSelected}</div>
        {needsReview && <p className="text-xs text-warning">Settings changed. Generate a fresh preview before publishing.</p>}
        {storedDraft.isError && <Button variant="outline" size="sm" onClick={() => storedDraft.refetch()}>Retry loading draft</Button>}
      </CardContent></Card>}
      <Tabs className="mb-4" value={tab} onChange={setTab} items={[{ value: 'schedule', label: 'Timetable', icon: Wand2 }, { value: 'teachers', label: 'Who teaches what', icon: Users }]} />
      {tab === 'teachers' ? (user?.role === 'admin' ? <div className="space-y-3">
        <Button variant="outline" onClick={() => setAssignmentView(v => !v)}>{assignmentView ? 'Show faculty directory' : 'Edit division assignments'}</Button>
        {assignmentView ? <TeachingAssignments cls={cls} onSaved={revalidatePreview} /> : <FacultyDirectory />}
      </div> : <TeachingAssignments cls={cls} />) : !divisions.length ? <EmptyState title="No divisions in this class yet" hint="The administrator creates divisions (A, B…) and assigns students in Timetable setup." /> : (<>
        <DivisionClassrooms key={clsKey} cls={cls} onSaved={revalidatePreview} />
        <Card className="mb-4"><CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4">
          <div><p className="font-medium">Semester draft</p><p className="text-xs text-muted-foreground">
            {storedDraft.data ? `Saved ${new Date(storedDraft.data.updatedAt).toLocaleString()} · revision ${storedDraft.data.revision}` : 'No saved draft for this department and semester.'}
          </p></div>
          <div className="flex flex-wrap gap-2">
            {storedDraft.data && <><Button variant="outline" size="sm" disabled={publishShared.isPending} onClick={loadDraft}>Load draft</Button>
              <Button variant="outline" size="sm" loading={validateDraft.isPending} disabled={draftMode && draftDirty} onClick={()=>validateDraft.mutate()}>Validate saved draft</Button>
              {(!sharedPreview || draftMode) && <Button size="sm" disabled={publishDraft.isPending || (draftMode && draftDirty)} onClick={() => {
                if (confirm('Validate and publish the saved draft for this department and semester?')) publishDraft.mutate(false);
              }}><Check className="h-3.5 w-3.5" />Publish saved draft</Button>}
              <Button variant="outline" size="sm" disabled={publishShared.isPending} onClick={() => confirm('Discard the saved draft? Published timetables will be kept.') && deleteDraft.mutate()}>Discard saved draft</Button></>}
          </div>
        </CardContent></Card>
        {checkedReport && <div className="mb-4"><ValidationReport report={checkedReport} subjects={subjects.data || []} divisions={divisions} /></div>}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Tabs value={String(divId)} onChange={(v) => { setDivId(Number(v)); setSel(null); }} items={divisions.map((d) => ({ value: String(d.id), label: `Division ${d.name}`, count: d.students }))} />
          <p className="text-xs text-muted-foreground">{subjects.data?.length || 0} subjects · {needed} lectures/week per division</p>
        </div>

        {preview && (
          <Card className="mb-4 border-accent/60 bg-accent/10"><CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="flex items-center gap-2 font-medium"><Shuffle className="h-4 w-4" />Preview — not published</p>
              <p className="text-xs text-muted-foreground">Kept in this browser across refreshes. Save draft to keep it on the server.</p>
              <p className="text-xs text-muted-foreground">{preview.placed} scheduled across all divisions{preview.unplaced.length ? ' · review unplaced periods in Smart assistant' : ' · everything fits'} · locked slots are kept</p></div>
            <div className="flex gap-2">
              <Button variant="outline" disabled={publishShared.isPending || saveDraft.isPending || storedDraft.isLoading || (sharedPreview && !draftMode && sharedItem !== preview)} onClick={() => {
                if (sharedPreview ? confirm('Save every unpublished semester in this preview and replace any existing drafts for those semesters?') :
                  !storedDraft.data || draftMode || confirm('Replace the saved draft for this semester?')) saveDraft.mutate();
              }}>{sharedPreview ? 'Save all semester drafts' : 'Save draft'}</Button>
              <Button variant="outline" onClick={() => {setPreview(null); setSharedPreview(null); setDraftMode(false); setDraftDirty(false);}}><X className="h-4 w-4" />Discard</Button>
              <Button variant="outline" onClick={() => {
                const seed = (sharedPreview?.seed ?? preview.seed ?? 1) % 999998 + 2;
                if (sharedPreview) generateSet.mutate(seed);
                else gen.mutate({ commit:false, seed });
              }} loading={generateSet.isPending || (gen.isPending && !gen.variables?.commit)}>Try another layout</Button>
              {sharedPreview ? publishSelected : <Button disabled={draftMode || needsReview || gen.isPending || !preview.report?.canApply || preview.unplaced.some(u=>!u.advisory)} onClick={() => {
                const warn = !!preview.workloadWarnings?.length || preview.report?.laboratoryCapacity?.valid === false;
                if (!warn || confirm('Publish with workload or capacity warnings?')) gen.mutate({ commit: true, seed: preview.seed, positions:positions(), acknowledge: warn });
              }} loading={gen.isPending && gen.variables?.commit}><Check className="h-4 w-4" />Apply & publish</Button>}
            </div>
              {!!preview.autoAssignments?.length && <details className="w-full text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium">{preview.autoAssignments.length} automatic faculty assignments · saved on publish</summary>
              <ul className="mt-2 space-y-1">{preview.autoAssignments.map(a=><li key={a.subjectId+'|'+a.divisionId}>
                {subjects.data?.find(s=>s.id===a.subjectId)?.name || a.subjectId} · Division {divisions.find(d=>d.id===a.divisionId)?.name} · {a.professorName}
              </li>)}</ul>
            </details>}
            {needsReview && !sharedPreview && !draftMode && <div className="w-full text-xs text-warning">Settings changed. Your layout is kept while it is checked.
              <Button size="sm" variant="outline" className="ml-2" onClick={revalidatePreview} loading={gen.isPending}>Recheck preview</Button></div>}
            {draftMode && <p className="w-full text-xs text-muted-foreground">Draft editing · select a session, then an empty cell to move it. Save draft to keep changes. Cross-semester validation is required before publishing.</p>}
          </CardContent></Card>
        )}
        {preview && <Card className="mb-3"><CardContent className="pt-3">
          <PreviewQuotas subjects={subjects.data || []} slots={preview.slots} divisionId={divId} />
        </CardContent></Card>}
        {preview?.report && <details className="mb-4"><summary className="cursor-pointer text-sm font-medium">Validation report</summary>
          <ValidationReport report={preview.report} subjects={subjects.data || []} divisions={divisions} />
        </details>}

        <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
          <div className="space-y-2" ref={gridRef}>
            {issueFocus && issueFocus.divisionId===divId && <p role="status" className="rounded-md border border-amber-500/50 bg-amber-100 px-3 py-2 text-xs text-amber-950">
              {slots.some(isIssueHighlighted)
                ? 'Highlighted lectures show this issue. Draft positions are suggestions only.'
                : 'No lecture position is available for this issue yet. Check the subject or faculty settings.'}
            </p>}
            {!grid ? <Skeleton className="h-96" /> : (
              <TimetableGrid groupElectives periods={grid.periods} config={grid.config} slots={displaySlots} onCellClick={onCell} selected={sel} isHighlighted={isIssueHighlighted}
                empty={(d, p) => (sel && (!preview || draftMode) ? <span className="flex h-full items-center justify-center text-[10px] text-muted-foreground">move here</span> : !preview ? <Plus className="m-auto mt-5 h-3.5 w-3.5 text-muted-foreground/30" /> : null)}
                cell={(s) => (<><SessionTag slot={s} /><div className="flex items-start justify-between gap-1"><p className="truncate font-semibold leading-tight">{s.subjectName}</p>{s.locked && <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />}</div><p className="truncate text-[11px] text-muted-foreground">{s.professorName}</p></>)} />
            )}
            <p className="text-xs text-muted-foreground">{sharedPreview ? 'Shared preview · select a lecture to inspect it.' : preview ? 'Select a preview lecture, then an empty cell to move it. Practical pairs move together. Apply & publish saves the edited preview.' : sel ? 'Click an empty cell to move the selected lecture there, or another lecture to select it.' : 'Click a lecture to select / move / lock it, or an empty cell to add one.'}</p>
          </div>

          <div className="space-y-4">
            {sel && !preview ? (
              <Card><CardHeader><div><CardTitle>{sel.subjectName}</CardTitle><CardDescription>{sel.professorName} · {WEEKDAYS[sel.weekday]} P{sel.period}</CardDescription></div><button onClick={() => setSel(null)} aria-label="Close" className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button></CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => lock.mutate({ id: sel.id, locked: !sel.locked })}>{sel.locked ? <><LockOpen className="h-3.5 w-3.5" />Unlock</> : <><Lock className="h-3.5 w-3.5" />Lock</>}</Button>
                    <Button size="sm" variant="outline" onClick={() => confirm('Remove this lecture from the timetable?') && del.mutate(sel.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" />Remove</Button>
                  </div>
                  <p className="flex items-center gap-1.5 text-xs font-medium"><Sparkles className="h-3.5 w-3.5 text-accent" />Best alternative slots</p>
                  {alts.isLoading ? <Skeleton className="h-16" /> : !alts.data?.length ? <p className="text-xs text-muted-foreground">No free slot works for the division and professor.</p> : (
                    <ul className="space-y-1.5">{alts.data.map((a) => (
                      <li key={`${a.weekday}-${a.period}`} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
                        <div><p className="font-medium">{WEEKDAYS[a.weekday]} {a.start}–{a.end}</p><p className="text-muted-foreground">{a.reasons.join(' · ') || 'valid slot'}</p></div>
                        <Button size="sm" variant="soft" onClick={() => move.mutate({ id: sel.id, weekday: a.weekday, period: a.period, roomId: a.roomId })}>Move</Button>
                      </li>))}</ul>)}
                </CardContent></Card>
            ) : null}

            <Card>
              <CardHeader><div><CardTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-accent" />Smart assistant</CardTitle><CardDescription>Rule-based review of this class</CardDescription></div></CardHeader>
              <CardContent className="space-y-2">
                {preview ? <PreviewAssistant preview={preview} divisions={divisions} subjects={subjects.data || []} onDivision={focusIssue} onSubject={(id,subjectId)=>focusIssue(id,[subjectId])} onSlot={focusSlot} /> : sugg.isLoading ? <Skeleton className="h-24" /> : sugg.data?.suggestions.length === 0 ? <p className="flex items-center gap-2 text-sm text-success"><Check className="h-4 w-4" />Looks good — no issues found.</p> : (
                  <ul className="max-h-[420px] space-y-2 overflow-y-auto scroll-thin">
                    {sugg.data?.suggestions.slice(0, 40).map((s) => { const I = ICON[s.severity]; return (
                      <li key={s.id} className="rounded-lg border p-2.5 text-xs">
                        <div className="flex gap-2"><I className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', TONE[s.severity])} /><p>{s.message}</p></div>
                        {s.fix && <Button size="sm" variant="soft" className="mt-2" onClick={() => move.mutate({ id: s.fix.slotId, weekday: s.fix.weekday, period: s.fix.period, roomId: s.fix.roomId })}>{s.fix.label}</Button>}
                      </li>); })}
                  </ul>)}
              </CardContent>
            </Card>
          </div>
        </div>
      </>)}

      {block && cls && grid && divisions.find(d=>d.id===block.divisionId) && <PublishedBlockEditor key={block.id}
        cls={cls} division={divisions.find(d=>d.id===block.divisionId)} slot={block} subjects={subjects.data || []}
        rooms={rooms.data || []} periods={grid.periods} config={grid.config} slots={grid.slots}
        onClose={()=>setBlock(null)} onSaved={()=>{setSel(null);refresh();}} />}
      {detail && cls && divisions.find(d=>d.id===detail.divisionId) && <ScheduleDetail
        key={detail.divisionId+'|'+detail.subjectId+'|'+(detail.slot?.draftIndex ?? detail.slot?.id ?? '')}
        cls={cls} division={divisions.find(d=>d.id===detail.divisionId)} subjectId={detail.subjectId} slot={detail.slot} preview={!!preview} readOnly={!!sharedPreview || draftMode}
        onClose={()=>setDetail(null)} onChanged={revalidatePreview}
        onMove={()=>{if (!sharedPreview) setSel(detail.slot);setDetail(null);}}
        onDraftRoom={sharedPreview ? undefined : (index,roomId)=>gen.mutateAsync({commit:false,seed:preview.seed,
          positions:positions(),roomChoices:[{index,roomId}]})} />}
      <Dialog open={!!adding} onClose={() => setAdding(null)} title="Add a lecture" description={adding && `${WEEKDAYS[adding.weekday]} · period ${adding.period}`}
        footer={<><Button variant="outline" onClick={() => setAdding(null)}>Cancel</Button><Button disabled={!addForm.subjectId} loading={place.isPending} onClick={() => place.mutate({ divisionId: divId, weekday: adding.weekday, period: adding.period, subjectId: +addForm.subjectId })}>Add</Button></>}>
        <div className="space-y-4">
          <Field label="Subject"><Select value={addForm.subjectId} onChange={(e) => setAddForm({ ...addForm, subjectId: e.target.value })}><option value="">Select…</option>{(subjects.data || []).map((s) => { const have = slots.filter((x) => x.subjectId === s.id).length; const t = s.teachers?.find((x) => x.divisionId === divId); return <option key={s.id} value={s.id} disabled={!t}>{s.code} · {s.name} — {t?.professorName || 'no professor for this division'} ({have}/{s.weekly})</option>; })}</Select></Field>
          <Field label="Room (optional)"><Select value={addForm.roomId} onChange={(e) => setAddForm({ ...addForm, roomId: e.target.value })}><option value="">No room</option>{(rooms.data || []).map((r) => <option key={r.id} value={r.id}>{r.name} · {r.capacity} seats</option>)}</Select></Field>
          <p className="text-xs text-muted-foreground">The server checks professor and division clashes. Rooms are not assigned in this timetable.</p>
        </div>
      </Dialog>
    </>
  );
}
