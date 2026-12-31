import { workerData } from 'node:worker_threads';
import { pool, query } from '../db.js';
import { previewSemesterSet } from '../services/timetableService.js';

try {
  const {id,...options}=workerData;
  const result=await previewSemesterSet(pool,options);
  await query("UPDATE timetable_preview_jobs SET status='complete',result=$2::jsonb,updated_at=now() WHERE id=$1 AND status='running'",
    [id,JSON.stringify(result)]);
} catch (e) {
  console.error('[timetable preview]',e);
  await query("UPDATE timetable_preview_jobs SET status='failed',error='Preview failed. Please retry or generate one semester at a time.',updated_at=now() WHERE id=$1 AND status='running'",
    [workerData.id]).catch(console.error);
} finally {
  await pool.end();
}
