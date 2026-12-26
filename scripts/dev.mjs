import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const directory = (name) => fileURLToPath(new URL(name + '/', root));
const children = new Set();
let closing = false;
let webStarted = false;

function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500).unref();
  if (!children.size) process.exit(code);
  process.exitCode = code;
}

function start(name, args, cwd, onLine = () => {}) {
  const child = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  for (const stream of [child.stdout, child.stderr]) {
    let pending = '';
    stream.on('data', chunk => {
      pending += chunk.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) {
        if (!line) continue;
        console.log('[' + name + '] ' + line);
        onLine(line);
      }
    });
    stream.on('end', () => { if (pending) console.log('[' + name + '] ' + pending); });
  }
  child.on('error', error => { console.error('[' + name + '] ' + error.message); shutdown(1); });
  child.on('exit', code => {
    children.delete(child);
    if (!closing) {
      console.error('[' + name + '] stopped. Development startup was cancelled.');
      shutdown(code || 1);
    }
  });
  return child;
}

start('api', ['--watch', '--env-file-if-exists=../.env', 'src/server.js'], directory('backend'), line => {
  if (closing) return;
  if (line.includes('EADDRINUSE')) {
    console.error('The API port is already in use. Close the other development server or choose another port.');
    shutdown(1);
  } else if (!webStarted && /\[api\].*listening on :/.test(line)) {
    webStarted = true;
    start('web', [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--configLoader', 'native'], directory('frontend'));
  } else if (line.includes('Failed running')) {
    console.error('The API failed to start. Fix the preceding error and run npm run dev again.');
    shutdown(1);
  }
});
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
