// Runs a command with this worktree's own relay beside it, and stops that relay (by process id) after.
//   node scripts/with-relay.mjs <port> -- <command> [args...]
import {execFileSync, spawn} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.argv[2];
const [cmd, ...args] = process.argv.slice(process.argv.indexOf('--') + 1);
const relay = spawn(process.execPath, [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--port', port, '--ip', '127.0.0.1'], {cwd: join(root, 'packages/relay'), stdio: 'ignore'});
const stop = () => { try { execFileSync('taskkill', ['/PID', String(relay.pid), '/T', '/F'], {stdio: 'ignore'}); } catch {} };
let up = false;
for (let i = 0; i < 90 && !up; i++) {
  up = await fetch(`http://127.0.0.1:${port}/health`).then(r => r.ok, () => false);
  if (!up) await new Promise(r => setTimeout(r, 1000));
}
if (!up) { console.error('the relay did not start'); stop(); process.exit(4); }
const child = spawn(cmd, args, {stdio: 'inherit', shell: cmd === 'npm', // npm is a .cmd file on Windows
  env: {...process.env, CREWSYNC_RELAY: `http://127.0.0.1:${port}`}});
child.on('error', e => { console.error(e.message); stop(); process.exit(1); });
child.on('exit', code => { stop(); process.exit(code ?? 1); });
