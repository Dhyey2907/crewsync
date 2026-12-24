// When Claude Code asks its person for permission, shows the same question on that person's own phones, if they
// switched that on. Says nothing until the phone answers, so the question in the terminal works as always.
import {randomUUID} from 'node:crypto';
import {hideSecrets} from './hide.mjs';
import {ask, findProject, laptopChoice, loadIdentity, loadRoom, readStdin, toProjectPath} from './room.mjs';

const MINUTES = 9;
const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
const me = loadIdentity();
if (!room || !room.sharing || !me || !laptopChoice('phoneApprove')) process.exit(0);

const t = input.tool_input ?? {};
const file = t.file_path ?? t.notebook_path;
const tool = String(input.tool_name ?? 'a tool');
// A question with choices, or a plan, needs more than yes or no: that stays on the laptop.
if (['AskUserQuestion', 'ExitPlanMode'].includes(tool)) process.exit(0);
const title = t.command ? 'run a command' : file ? 'change a file' : `use ${tool.replace(/^mcp__/, '').replace(/__/g, ': ')}`;
const whole = t.command ? String(t.command) : file ? (toProjectPath(project, file) ?? `${file} (outside the project)`) : JSON.stringify(t);
// What can't be shown in full must not be approved blind.
if (whole.length > 900) process.exit(0);
const question = {id: randomUUID(), title: title.slice(0, 120), detail: hideSecrets(whole)};

const until = Date.now() + MINUTES * 60_000;
let misses = 0;
while (Date.now() < until && misses < 3) {
  const r = await ask(room, me, question).catch(() => null);
  if (!r) {
    misses++;
    await new Promise(done => setTimeout(done, 3000));
    continue;
  }
  misses = 0;
  if (r.none || r.error) break;
  if (typeof r.allow === 'boolean') {
    const decision = r.allow ? {behavior: 'allow'} : {behavior: 'deny', message: 'The person said no from their phone.'};
    process.stdout.write(JSON.stringify({hookSpecificOutput: {hookEventName: 'PermissionRequest', decision}}));
    break;
  }
}
process.exit(0);
