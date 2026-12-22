// One heavy job at a time on this laptop. Several sessions work on CrewSync in parallel; builds, app
// windows and real-Claude proofs take turns through this lock.
//   node scripts/test-lock.mjs <label> -- <command> [args...]
// Waits for its turn (up to 3 hours), runs the command, gives the turn back. If a holder died, the next takes over.
import {spawn} from 'node:child_process';
import {readFileSync, unlinkSync, writeFileSync} from 'node:fs';
const LOCK = 'C:/dev/crewsync-test.lock';
const cut = process.argv.indexOf('--');
const label = process.argv[2];
const cmd = process.argv.slice(cut + 1);
if (cut < 3 || !cmd.length) { console.error('usage: node scripts/test-lock.mjs <label> -- <command> [args...]'); process.exit(2); }
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const read = () => { try { return JSON.parse(readFileSync(LOCK, 'utf8')); } catch { return null; } };
const me = JSON.stringify({pid: process.pid, label, since: new Date().toISOString()});
const take = () => { try { writeFileSync(LOCK, me, {flag: 'wx'}); return true; } catch { return false; } };
const until = Date.now() + 3 * 3600_000;
let said = '';
while (!take()) {
  const h = read();
  if (h && !alive(h.pid)) { try { unlinkSync(LOCK); } catch {} continue; }
  if (h && h.label !== said) { console.log(`waiting for ${h.label} (since ${h.since})`); said = h.label; }
  if (Date.now() > until) { console.error('gave up waiting'); process.exit(3); }
  await new Promise(r => setTimeout(r, 2000 + Math.random() * 1500));
}
const release = () => { if (read()?.pid === process.pid) try { unlinkSync(LOCK); } catch {} };
process.on('exit', release);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));
console.log(`running: ${label}`);
const child = spawn(cmd[0], cmd.slice(1), {stdio: 'inherit', shell: false});
child.on('error', e => { console.error(String(e)); process.exit(127); });
child.on('exit', code => process.exit(code ?? 1));
