// Status line command (Claude Code): keeps how much of the plan's limits is used, on this laptop only, for
// "pass it on when my limit is close". Then shows the person's own status line, exactly as they set it up.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {findProject} from './room.mjs';
import {privateDir} from './private-dir.mjs';

let raw = '';
for await (const c of process.stdin) raw += c;
let input = {};
try {
  input = JSON.parse(raw || '{}');
} catch {
  // nothing to keep
}
const project = findProject(input.workspace?.project_dir ?? input.cwd);
const one = l => (typeof l?.used_percentage === 'number' ? {used: Math.round(l.used_percentage), resets: Number(l.resets_at) * 1000 || null} : null);
const five = one(input.rate_limits?.five_hour);
const week = one(input.rate_limits?.seven_day);
if (project && (five || week)) {
  try {
    const dir = privateDir(project);
    mkdirSync(dir, {recursive: true});
    const tmp = join(dir, `limit.json.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify({five, week, at: Date.now()}));
    renameSync(tmp, join(dir, 'limit.json'));
  } catch {
    // another terminal is writing it right now
  }
}

/** The status line the person has set themselves: the project's comes before their own. */
function theirs() {
  const home = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  for (const f of [...(project ? [join(project, '.claude', 'settings.local.json'), join(project, '.claude', 'settings.json')] : []), join(home, 'settings.json')]) {
    try {
      const s = JSON.parse(readFileSync(f, 'utf8')).statusLine;
      if (s?.type === 'command' && typeof s.command === 'string' && !s.command.includes('limit.mjs')) return s.command;
    } catch {
      // not there
    }
  }
  return null;
}
const own = theirs();
if (own) {
  // The same shell Claude Code uses for status lines: Git Bash on Windows when it is there.
  const bash = [process.env.CLAUDE_CODE_GIT_BASH_PATH, join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git', 'bin', 'bash.exe'), join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git', 'bin', 'bash.exe')].find(f => f && existsSync(f));
  const shell = process.platform === 'win32' ? (bash ?? true) : true;
  const r = spawnSync(own, {input: raw, shell, encoding: 'utf8', timeout: 4000, windowsHide: true, cwd: input.cwd || process.cwd()});
  process.stdout.write(r.stdout ?? '');
}
