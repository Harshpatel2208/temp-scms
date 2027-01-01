// Applies the SQL schema to DATABASE_URL.
//   node scripts/db-init.mjs            -> schema only
//   node scripts/db-init.mjs --demo     -> schema + demo dataset
//   node scripts/db-init.mjs --reset    -> DROP SCHEMA public first (destructive!)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
const url = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/college_portal';
const demo = process.argv.includes('--demo');
const reset = process.argv.includes('--reset');
const migrate = process.argv.includes('--migrate');
const file = migrate ? null : path.join(root, 'database', demo ? 'college_portal.sql' : 'college_portal_no_demo.sql');
// The base SQL contains migrations through 017. Apply later upgrades in order.
const upgrades = [
  '018_timetable_hours.sql','019_practical_scheduling.sql','020_room_metadata.sql',
  '021_practical_membership.sql','022_elective_batches.sql','023_batch_attendance.sql',
  '024_timetable_integrity.sql','025_timetable_hod.sql','026_parallel_practical_subjects.sql',
  '027_parallel_practical_batches.sql','028_timetable_batch_fk.sql','029_hod_designation.sql',
  '030_faculty_expertise.sql','031_theory_allocations.sql','032_subject_archive.sql',
  '033_parallel_electives.sql','034_exempt_project_library.sql','035_timetable_drafts.sql'
];
async function applyUpgrades() {
  // Later migrations replace earlier overlap indexes/triggers. Replaying the
  // earlier versions against a modern timetable could reject valid parallel slots.
  const installed = (await client.query(`SELECT
    EXISTS(SELECT 1 FROM pg_constraint WHERE conname='slots_batch_id_fk' AND conrelid=to_regclass('public.timetable_slots')) AS batch_fk,
    to_regclass('public.slots_theory_subject_uq') IS NOT NULL AS parallel,
    EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='subjects' AND column_name='timetable_exempt') AS exempt`)).rows[0];
  for (const name of upgrades) {
    const number = Number(name.slice(0,3));
    if ((installed.batch_fk && number <= 28) || (installed.parallel && number === 33) ||
        (installed.exempt && number === 34)) continue;
    await client.query(fs.readFileSync(path.join(root, 'database', 'migrations', name), 'utf8'));
    console.log(`Applied ${name}`);
  }
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  if (reset) {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    console.log('Schema reset.');
  }
  if (!migrate) await client.query(fs.readFileSync(file, 'utf8'));
  await applyUpgrades();
  await client.query(fs.readFileSync(path.join(root, 'backend', 'src', 'sql', 'provisionalPromotion.sql'), 'utf8'));
  if (demo) { const { applyFullDemo } = await import('./seed-full-demo.mjs'); await applyFullDemo(client); console.log('Added demo data for semesters 1-8.'); }
  if (demo || process.argv.includes('--generate-timetables')) {
    // generate a starter timetable for every class that has divisions + subjects
    const { generateForClass } = await import('../backend/src/services/timetableService.js');
    const { rows: classes } = await client.query('SELECT DISTINCT dv.dept_id, dv.semester FROM divisions dv JOIN subjects s ON s.dept_id=dv.dept_id AND s.semester=dv.semester ORDER BY 1,2');
    let placed = 0; let missing = 0;
    for (const k of classes) {
      await client.query('BEGIN');
      try { const r = await generateForClass(client, { deptId: k.dept_id, semester: k.semester, commit: true, seed: 7 }); placed += r.placed; missing += r.unplaced.reduce((a, u) => a + u.missing, 0); await client.query('COMMIT'); }
      catch (e) { await client.query('ROLLBACK'); throw e; }
    }
    if (classes.length) console.log(`Timetable: ${placed} lectures placed across ${classes.length} classes${missing ? `, ${missing} could not be placed` : ''}`);
  }
  console.log(`Done: ${migrate ? 'migrations' : path.basename(file)} on ${url.replace(/:[^:@/]+@/, ':***@')}`);
} catch (e) {
  console.error('Failed:', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
