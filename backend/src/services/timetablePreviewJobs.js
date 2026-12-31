import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { query } from '../db.js';
import { conflict, notFound } from '../utils.js';

const TIMEOUT_MS=180000;
export async function startPreviewJob(ownerId, options) {
  await query("UPDATE timetable_preview_jobs SET status='failed',error='Preview worker stopped. Please retry.',updated_at=now() WHERE status='running' AND created_at < now()-interval '5 minutes'");
  await query("DELETE FROM timetable_preview_jobs WHERE created_at < now()-interval '1 hour' AND status<>'running'");
  const id=randomUUID();
  try {
    await query("INSERT INTO timetable_preview_jobs(id,owner_id,status) VALUES($1,$2,'running')",[id,ownerId]);
  } catch (e) {
    if (e.code==='23505') throw conflict('A timetable preview is already running. Wait for it to finish.');
    throw e;
  }
  const fail=()=>query("UPDATE timetable_preview_jobs SET status='failed',error='Preview could not finish. Please retry or generate one semester at a time.',updated_at=now() WHERE id=$1 AND status='running'",[id])
    .catch(e=>console.error('[preview job]',e.message));
  try {
    const worker=new Worker(new URL('../workers/timetablePreview.js',import.meta.url),{workerData:{id,...options}});
    const timeout=setTimeout(()=>{ worker.terminate().catch(()=>{}); void fail(); },TIMEOUT_MS);
    timeout.unref();
    worker.on('error',e=>console.error('[preview worker]',e));
    worker.on('exit',code=>{clearTimeout(timeout); if (code!==0) void fail();});
  } catch (e) { await fail(); throw e; }
  return {jobId:id,status:'running'};
}

export async function getPreviewJob(id,ownerId) {
  const {rows}=await query('SELECT status,result,error FROM timetable_preview_jobs WHERE id=$1 AND owner_id=$2',[id,ownerId]);
  if (!rows.length) throw notFound('Preview job not found.');
  return rows[0];
}
