export function PreviewQuotas({ subjects, slots, divisionId }) {
  const here=slots.filter(s=>s.divisionId===divisionId);
  return <details className="w-full text-xs">
    <summary className="cursor-pointer font-medium">Subject quota summary</summary>
    <div className="mt-2 space-y-1">{subjects.filter(s=>s.lectureHours || s.labHours).map(s=>{
      const matching=here.filter(x=>x.subjectId===s.id);
      const theory=matching.filter(x=>x.sessionType==='theory').length;
      const batches=s.kind==='elective' ? s.practical_batch_count || 1 : 3;
      const labs=Array.from({length:s.labHours ? batches : 0},(_,i)=>{
        const key=s.kind==='elective' ? 'E'+s.id+'-'+(i+1) : null;
        const count=matching.filter(x=>x.sessionType==='lab' && (key ? x.batchKey===key : x.batchKey?.endsWith(String(i+1)))).length;
        return {count,required:s.labHours};
      });
      const complete=theory===s.lectureHours && labs.every(b=>b.count===b.required);
      return <p key={s.id} className={complete ? 'text-success' : 'text-warning'}>
        {s.code} · {s.name} · Theory {theory}/{s.lectureHours}
        {labs.map((b,i)=><span key={i}> · Batch {i+1} {b.count}/{b.required}</span>)}
      </p>;
    })}</div>
  </details>;
}
