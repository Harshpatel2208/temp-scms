import cluster from 'node:cluster';
import os from 'node:os';
import http from 'node:http';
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
  const { pool } = await import('./db.js');
  const { purgeIdempotencyKeys } = await import('./middleware/idempotency.js');

  // Idempotent schema upgrade for deployments without an interactive SQL shell.
  await pool.query('ALTER TABLE professor_profiles ADD COLUMN IF NOT EXISTS designation_before_hod varchar(60)');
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
