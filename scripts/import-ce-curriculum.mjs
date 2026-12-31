import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
const target=process.argv[2];
if(!['local','render'].includes(target))throw Error('Usage: node --env-file=.env scripts/import-ce-curriculum.mjs local|render [--apply]');
const url=process.env[target==='local'?'DATABASE_URL':'RENDER_DATABASE_URL'];
if(!url)throw Error('Missing target database URL');
const u=new URL(url);
if(target==='local'&&!['localhost','127.0.0.1','::1','[::1]'].includes(u.hostname))throw Error('Local target must be localhost');
if(target==='render'&&!u.hostname.endsWith('.render.com'))throw Error('Unexpected Render host');
u.searchParams.delete('sslmode');
const c=new pg.Client({connectionString:u.toString(),ssl:target==='render'?{rejectUnauthorized:false}:false,connectionTimeoutMillis:15000});
const data=JSON.parse(fs.readFileSync(new URL('./ce-curriculum.json',import.meta.url)));
for(const s of data) if(s.kind==='elective' && (!Number.isInteger(s.electiveGroup) || s.electiveGroup<1))
  throw Error('Missing elective group for '+s.code);
await c.connect();
try{
 const dept=(await c.query("SELECT id FROM departments WHERE code='CE'")).rows[0];
 if(!dept)throw Error('CE department missing');
 const existing=(await c.query('SELECT id,code FROM subjects WHERE dept_id=$1',[dept.id])).rows;
 const conflict=(await c.query('SELECT code FROM subjects WHERE code=ANY($1::text[]) AND dept_id<>$2',[data.map(x=>x.code),dept.id])).rows;
 if(conflict.length)throw Error('Codes belong to another department: '+conflict.map(x=>x.code).join(', '));
 const codes=new Set(data.map(x=>x.code));
 console.log(target, 'existing',existing.length,'incoming',data.length,'retiring',existing.filter(x=>!codes.has(x.code)).length);
 if(!process.argv.includes('--apply')){console.log('Dry run only');}
 else {
  const dir=path.resolve('tmp/ce-backups');fs.mkdirSync(dir,{recursive:true});
  const backup=path.join(dir,target+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.dump');
  const env={...process.env,PGSSLMODE:target==='render'?'require':'disable'};
  const dump=spawnSync('pg_dump',['--format=custom','--no-owner','--no-acl','--file',backup,'--dbname',u.toString()],{env,encoding:'utf8'});
  if(dump.status!==0)throw Error('Backup failed; no changes made');
  const check=spawnSync('pg_restore',['--list',backup],{encoding:'utf8'});
  if(check.status!==0||fs.statSync(backup).size<100)throw Error('Backup validation failed');
  console.log('Verified backup',backup);
  await c.query('BEGIN');
  try{
   await c.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
   await c.query('ALTER TABLE subjects ADD COLUMN IF NOT EXISTS archived_at timestamptz');
   await c.query('ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_lecture_hours_check');
   await c.query('ALTER TABLE subjects ADD CONSTRAINT subjects_lecture_hours_check CHECK (lecture_hours >= 0)');
   await c.query('UPDATE subjects SET archived_at=COALESCE(archived_at,now()) WHERE dept_id=$1 AND NOT (code=ANY($2::text[]))',[dept.id,[...codes]]);
   const removed=await c.query('DELETE FROM timetable_slots t USING subjects s WHERE t.subject_id=s.id AND s.dept_id=$1 AND s.archived_at IS NOT NULL',[dept.id]);
   const groups=new Map();
   for(const x of data.filter(s=>s.kind==='elective')) {
    const key=x.semester+'|'+x.electiveGroup;
    if(groups.has(key))continue;
    const group=(await c.query(`INSERT INTO elective_groups(dept_id,semester,name,pick_count) VALUES($1,$2,$3,1)
      ON CONFLICT(dept_id,semester,name) DO UPDATE SET name=EXCLUDED.name RETURNING id`,[dept.id,x.semester,'Elective '+x.electiveGroup])).rows[0];
    groups.set(key,group.id);
   }
   for(const x of data){
    const theory=x.l+x.t;
    await c.query(`INSERT INTO subjects (dept_id,code,name,semester,credits,weekly_periods,lecture_hours,lab_hours,l_hours,t_hours,p_hours,kind,practical_batch_count)
      VALUES ($1,$2,$3,$4,$5,$6::int,$6::int,$7::int,$8::smallint,$9::smallint,($7::int)::smallint,$10,$11)
      ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name,semester=EXCLUDED.semester,credits=EXCLUDED.credits,
       weekly_periods=EXCLUDED.weekly_periods,lecture_hours=EXCLUDED.lecture_hours,lab_hours=EXCLUDED.lab_hours,
       l_hours=EXCLUDED.l_hours,t_hours=EXCLUDED.t_hours,p_hours=EXCLUDED.p_hours,kind=EXCLUDED.kind,archived_at=NULL`,
     [dept.id,x.code,x.name,x.semester,x.credits,theory,x.p,x.l,x.t,x.kind,x.kind==='elective'?1:3]);
    if(x.kind==='elective') await c.query('UPDATE subjects SET group_id=$2 WHERE dept_id=$1 AND code=$3',
      [dept.id,groups.get(x.semester+'|'+x.electiveGroup),x.code]);
   }
   const count=(await c.query('SELECT count(*)::int n FROM subjects WHERE dept_id=$1 AND archived_at IS NULL',[dept.id])).rows[0].n;
   if(count!==data.length)throw Error('Unexpected active subject count');
   await c.query('COMMIT');console.log('Committed',count,'active subjects; retired timetable slots',removed.rowCount);
  }catch(e){await c.query('ROLLBACK');throw e;}
 }
}finally{await c.end();}

