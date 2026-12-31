// Run from the repository root with node --env-file=.env scripts/reset-timetable.mjs
// Default is inspection only. --apply resets the local database after archiving it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { devNull } from 'node:os';
import path from 'node:path';
import pg from 'pg';

const args = process.argv.slice(2);
if (args.some(arg => arg !== '--apply')) throw Error('Supported option: --apply');
const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('Expected a local database');
const client = new pg.Client({ connectionString: url.href });
const tables = ['substitutions', 'timetable_slots', 'subject_theory_allocations', 'subject_division_professors'];

async function counts() {
  const result = {};
  for (const table of tables) result[table] = (await client.query('SELECT count(*)::int AS n FROM public.' + table)).rows[0].n;
  result.default_teachers = (await client.query('SELECT count(*)::int AS n FROM public.subjects WHERE professor_id IS NOT NULL')).rows[0].n;
  return result;
}

function runPostgresTool(tool, args, env) {
  const result = spawnSync(tool, args, { env, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(tool + ' failed: ' + result.stderr);
}

await client.connect();
try {
  await client.query('BEGIN');
  const target = (await client.query('SELECT current_database() AS name')).rows[0].name;
  console.log('Database', target);
  if (args.includes('--apply')) {
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('timetable'))");
    await client.query('LOCK TABLE public.subjects, ' + tables.map(t => 'public.' + t).join(', ') + ' IN SHARE ROW EXCLUSIVE MODE');
  }
  const before = await counts();
  console.table(before);
  if (args.includes('--apply') && Object.values(before).some(Boolean)) {
    const snapshot = (await client.query('SELECT pg_export_snapshot() AS id')).rows[0].id;
    const root = path.resolve('.timetable-backups');
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const dir = mkdtempSync(path.join(root, 'reset-'));
    const file = path.join(dir, 'before-reset.dump');
    const env = { ...process.env, PGHOST: url.hostname.replace(/^\[|\]$/g, ''), PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: target };
    runPostgresTool('pg_dump', ['--no-password', '--format=custom', '--snapshot', snapshot, '--file', file], env);
    // Read the entire archive, including its data blocks, before removing any rows.
    runPostgresTool('pg_restore', ['--file', devNull, file], env);
    console.log('Verified archive', file);
    for (const table of tables) await client.query('DELETE FROM public.' + table);
    await client.query('UPDATE public.subjects SET professor_id=NULL WHERE professor_id IS NOT NULL');
    const after = await counts();
    if (Object.values(after).some(Boolean)) throw Error('Reset verification failed');
    console.table(after);
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
