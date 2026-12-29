// After a command works or fails: when the same one fails three times without working in between, tells the room
// this AI is stuck, so its person and teammates can step in. Only the start of the command is sent, never its output.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hideSecrets} from './hide.mjs';
import {findProject, laptopSwitch, loadIdentity, loadRoom, readStdin, send} from './room.mjs';
import {privateDir} from './private-dir.mjs';

const TIMES = 3;
const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
const me = loadIdentity();
if (!room || !room.sharing || !me || laptopSwitch('stuckAlarm') === false) process.exit(0);
const command = String(input.tool_input?.command ?? '').split('\n')[0].trim();
if (!command || input.is_interrupt) process.exit(0);

const file = join(privateDir(project), 'stuck.json');
let s = {fails: {}, told: null};
try {
  s = {...s, ...JSON.parse(readFileSync(file, 'utf8'))};
} catch {
  // the first command, or a broken file: start over
}
const key = command.slice(0, 80);
const failed = input.hook_event_name === 'PostToolUseFailure';
let message = null;
if (failed) {
  // A different session starts counting from zero.
  if (s.session !== input.session_id) s = {fails: {}, told: s.told, session: input.session_id};
  s.fails[key] = (s.fails[key] ?? 0) + 1;
  if (s.fails[key] >= TIMES && s.told !== key) {
    s.told = key;
    // The room turns down anything like "KEY=...", even with the value covered, so the name goes too.
    const shown = hideSecrets(key).replace(/[\w-]*\s*[:=]\s*\[hidden\]/g, '[hidden]');
    message = {type: 'ai_stuck', text: `"${shown.slice(0, 80)}" failed ${s.fails[key]} times`};
  }
} else {
  delete s.fails[key];
  if (s.told === key) {
    s.told = null;
    message = {type: 'ai_unstuck'};
  }
}
s.fails = Object.fromEntries(Object.entries(s.fails).slice(-30));
try {
  mkdirSync(privateDir(project), {recursive: true});
  writeFileSync(file, JSON.stringify(s));
  if (message) await send(room, me, message);
} catch {
  // never get in the way of work
}
process.exit(0);
