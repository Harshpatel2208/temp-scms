import cluster from 'node:cluster';
import os from 'node:os';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { config } from './config.js';

const workers = config.workers === 'max' ? os.availableParallelism() : config.workers;

if (workers > 1 && cluster.isPrimary) {
  console.log(`[cluster] primary ${process.pid} starting ${workers} workers`);
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on('exit', (w, code, signal) => {
    if (shuttingDown) return;
    console.error(`[cluster] worker ${w.process.pid} died (${signal || code}); restarting`);
    setTimeout(() => cluster.fork(), 500);
  });
  let shuttingDown = false;
  const stop = () => { shuttingDown = true; for (const w of Object.values(cluster.workers)) w?.process.kill('SIGTERM'); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
} else {
  const { createApp } = await import('./app.js');
  const { pool, withTransaction } = await import('./db.js');
  const { purgeIdempotencyKeys } = await import('./middleware/idempotency.js');

  await pool.query(`ALTER TABLE subjects ADD COLUMN IF NOT EXISTS archived_at timestamptz;
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='subjects'::regclass AND conname='subjects_lecture_hours_check' AND pg_get_constraintdef(oid) LIKE '%>= 1%') THEN
        ALTER TABLE subjects DROP CONSTRAINT subjects_lecture_hours_check;
        ALTER TABLE subjects ADD CONSTRAINT subjects_lecture_hours_check CHECK (lecture_hours >= 0);
      END IF;
    END $$;`);
  await pool.query(`CREATE OR REPLACE VIEW subject_roster AS
  SELECT s.id AS subject_id, sp.user_id AS student_id
    FROM subjects s JOIN student_profiles sp ON sp.dept_id=s.dept_id AND sp.semester=s.semester
    JOIN users u ON u.id=sp.user_id AND u.status='active' WHERE s.kind='core' AND s.archived_at IS NULL
  UNION ALL
  SELECT r.subject_id,r.student_id FROM registrations r JOIN users u ON u.id=r.student_id AND u.status='active'
    JOIN subjects s ON s.id=r.subject_id WHERE r.status='registered' AND s.archived_at IS NULL;
CREATE OR REPLACE VIEW subject_teachers AS
  SELECT s.id AS subject_id,dv.id AS division_id,COALESCE(a.professor_id,s.professor_id) AS professor_id
    FROM subjects s JOIN divisions dv ON dv.dept_id=s.dept_id AND dv.semester=s.semester
    LEFT JOIN subject_division_professors a ON a.subject_id=s.id AND a.division_id=dv.id
    WHERE s.archived_at IS NULL AND COALESCE(a.professor_id,s.professor_id) IS NOT NULL;`);
  // Idempotent schema upgrade for deployments without an interactive SQL shell.
  await pool.query('ALTER TABLE professor_profiles ADD COLUMN IF NOT EXISTS designation_before_hod varchar(60)');
  await pool.query(`CREATE TABLE IF NOT EXISTS timetable_drafts (
    dept_id integer NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
    semester integer NOT NULL CHECK (semester BETWEEN 1 AND 12), payload jsonb NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (dept_id, semester))`);
  await pool.query(`CREATE TABLE IF NOT EXISTS timetable_preview_jobs (
    id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('running','complete','failed')),
    result jsonb, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
    CREATE UNIQUE INDEX IF NOT EXISTS timetable_preview_one_running ON timetable_preview_jobs(owner_id) WHERE status='running';
    CREATE TABLE IF NOT EXISTS branding_assets (
      name text PRIMARY KEY, mime text NOT NULL, content bytea NOT NULL
    )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS professor_subject_expertise (
    professor_id uuid NOT NULL REFERENCES professor_profiles(user_id) ON DELETE CASCADE,
    subject_id integer NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    PRIMARY KEY (professor_id, subject_id))`);
  await pool.query(`CREATE TABLE IF NOT EXISTS subject_theory_allocations (
    subject_id integer NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    division_id integer NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
    professor_id uuid NOT NULL REFERENCES professor_profiles(user_id) ON DELETE CASCADE,
    periods integer NOT NULL CHECK (periods > 0),
    PRIMARY KEY (subject_id, division_id, professor_id))`);

  // Install the elective overlap rule on existing deployments as well.
  const electiveRule = await pool.query("SELECT to_regclass('public.slots_theory_subject_uq') AS installed");
  if (!electiveRule.rows[0].installed) {
    await pool.query(await readFile(new URL('./sql/parallelElectives.sql', import.meta.url), 'utf8'));
  }
  const exemptRule = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='subjects' AND column_name='timetable_exempt'");
  if (!exemptRule.rowCount) {
    await pool.query(await readFile(new URL('./sql/exemptProjectLibrary.sql', import.meta.url), 'utf8'));
  }
  await pool.query(await readFile(new URL('./sql/addM101M107.sql', import.meta.url), 'utf8'));
  const provisionalPromotionSql = await readFile(new URL('./sql/provisionalPromotion.sql', import.meta.url), 'utf8');
  await withTransaction(async c => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('provisional-promotion-schema'))");
    await c.query(provisionalPromotionSql);
  });

  const server = http.createServer(createApp());
  // Tuned for many keep-alive browser connections behind a proxy
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 60_000;
  server.maxRequestsPerSocket = 0;

  server.listen(config.port, () => console.log(`[api] pid ${process.pid} listening on :${config.port} (${config.env})`));

  const janitor = setInterval(purgeIdempotencyKeys, 6 * 3600 * 1000);
  janitor.unref();

  // Auto-start semesters: checks on boot, then hourly. Locks make it safe with many workers / processes.
  const { runDueTerms } = await import('./services/feeService.js');
  const { runDueIncrements } = await import('./services/incrementService.js');
  const tick = () => {
    runDueTerms(pool).then((s) => s.length && console.log('[terms] started', JSON.stringify(s))).catch((e) => console.error('[terms]', e.message));
    runDueIncrements(pool).then((s) => s.length && console.log('[increments] applied', JSON.stringify(s))).catch((e) => console.error('[increments]', e.message));
  };
  setTimeout(tick, 5000).unref();
  setInterval(tick, 3600 * 1000).unref();

  let closing = false;
  async function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`[api] ${signal} received — draining`);
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
    server.closeIdleConnections?.();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
}
