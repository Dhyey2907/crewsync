// "Check everyone": runs this project's own `build` and `test` scripts from package.json on this laptop.
//
// - Only when this person allowed it, for this room. A request from someone else carries no command.
// - The commands are remembered when the person allows them. If they change later (for example because a
//   teammate's package.json was brought in), nothing runs until the person has seen the new ones.
// - One run at a time, a time limit per script, only the last part of the output kept, secrets blanked out.
import {createHash} from 'node:crypto';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {delimiter, isAbsolute, join, relative} from 'node:path';
import {CHECK_OUTPUT_LIMIT, type CheckName, type CheckRun, type CheckScript} from '@crewsync/shared';
import {plainText, safeText, secretValues} from './safe-text';

const KEEP_CHARS = 400_000;
export const CHECK_MINUTES = 5;

export type ProjectCommands = {build: string | null; test: string | null; print: string};

/** The project's build and test commands, with a fingerprint of everything npm would run for them. */
export function projectCommands(project: string): ProjectCommands {
  let scripts: Record<string, unknown> = {};
  try {
    scripts = (JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')) as {scripts?: Record<string, unknown>}).scripts ?? {};
  } catch {
    // no package.json, or being written right now: no commands
  }
  const get = (n: string) => (typeof scripts[n] === 'string' && (scripts[n] as string).trim() ? (scripts[n] as string) : null);
  const test = get('test');
  let npmrc = '';
  try {
    npmrc = readFileSync(join(project, '.npmrc'), 'utf8'); // can choose the shell npm runs scripts with
  } catch {
    // none
  }
  const all = ['prebuild', 'build', 'postbuild', 'pretest', 'test', 'posttest'].map(get);
  return {
    build: get('build'),
    test: test && /no test specified/.test(test) ? null : test, // npm init's placeholder
    print: createHash('sha256').update(JSON.stringify([all, npmrc])).digest('hex'),
  };
}

/** The lines that say what went wrong, with a little around them, and how the output ended. */
export function failingPart(output: string, max = CHECK_OUTPUT_LIMIT): string {
  const lines = output.split('\n').map(l => l.trimEnd()).filter((l, i, a) => l || a[i - 1]);
  const bad = /\berror\b|\bfail(ed|ure|ing)?\b|not ok\b|✖|✗|×|exception|cannot find|expected|assert/i;
  const fine = /\b0 (errors?|fail(ed|ures?)?)\b|\bfail(ed)?:? 0\b/i;
  const keep = new Set<number>();
  let hits = 0;
  lines.forEach((l, i) => {
    if (hits >= 12 || !bad.test(l) || fine.test(l)) return;
    if (!keep.has(i)) hits++;
    for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 6); j++) keep.add(j);
  });
  for (let j = Math.max(0, lines.length - 12); j < lines.length; j++) keep.add(j);
  const out: string[] = [];
  let last = -1;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (last >= 0 && i > last + 1) out.push('…');
    out.push(lines[i].length > 400 ? lines[i].slice(0, 400) + '…' : lines[i]);
    last = i;
  }
  const text = out.join('\n').trim();
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7);
  return `${text.slice(0, head)}\n…\n${text.slice(-(max - head - 3))}`;
}

/** npm from PATH, by its full address, never one lying in the project folder. */
function findNpm(project: string, env: Record<string, string>): string | null {
  const path = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  for (const dir of path.split(delimiter).map(d => d.replace(/^"|"$/g, ''))) {
    if (!isAbsolute(dir)) continue;
    const rel = relative(project, dir);
    if (!rel.startsWith('..') && !isAbsolute(rel)) continue;
    const file = join(dir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    if (existsSync(file)) return file;
  }
  return null;
}

export class HealthCheck {
  run: CheckRun | null = null;
  private child: ChildProcess | null = null;
  private stopWhy: string | null = null;

  constructor(
    private project: string,
    private env: () => Record<string, string>,
    private changed: () => void,
    private limitMs = Number(process.env.CREWSYNC_CHECK_LIMIT_MS) || CHECK_MINUTES * 60_000,
  ) {}

  get busy() {
    return !!this.run && !this.run.done;
  }

  /** Runs build, then test. Returns false when a run is already going. */
  async start(id: string, by: string, stillAllowed: () => boolean = () => true): Promise<boolean> {
    if (this.busy) return false;
    const cmds = projectCommands(this.project);
    const scripts: CheckScript[] = (['build', 'test'] as const).map(name => ({name, state: cmds[name] ? 'waiting' : 'missing'}));
    const run: CheckRun = {id, by, at: Date.now(), done: false, scripts};
    this.run = run;
    this.stopWhy = null;
    this.changed();
    for (const s of scripts) {
      if (s.state !== 'waiting') continue;
      // The build itself may have changed package.json: look again before every script.
      if (!this.stopWhy && !stillAllowed()) this.stopWhy = 'Not run: the commands changed.';
      if (this.stopWhy) {
        Object.assign(s, {state: 'stopped', output: this.stopWhy});
        continue;
      }
      s.state = 'running';
      this.changed();
      const began = Date.now();
      const r = await this.runScript(s.name);
      Object.assign(s, {ms: Date.now() - began, state: r.state, ...(r.output ? {output: r.output} : {})});
      this.changed();
    }
    run.done = true;
    this.changed();
    return true;
  }

  private runScript(name: CheckName): Promise<{state: 'passed' | 'failed' | 'stopped'; output?: string}> {
    return new Promise(resolve => {
      const env = {...this.env(), CI: '1', NO_COLOR: '1', FORCE_COLOR: '0'};
      const npm = findNpm(this.project, env);
      if (!npm) return resolve({state: 'failed', output: "npm isn't installed on this laptop, so the project's scripts can't run."});
      const child =
        process.platform === 'win32'
          ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${npm}" run ${name}"`], {cwd: this.project, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe']})
          : spawn(npm, ['run', name], {cwd: this.project, env, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
      this.child = child;
      let out = '';
      const add = (d: Buffer) => (out = (out + d.toString('utf8')).slice(-KEEP_CHARS));
      child.stdout!.on('data', add);
      child.stderr!.on('data', add);
      const timer = setTimeout(() => {
        this.stop(`Stopped: it took longer than ${this.limitMs >= 60_000 ? `${Math.round(this.limitMs / 60_000)} minutes` : `${Math.round(this.limitMs / 1000)} seconds`}.`, false);
      }, this.limitMs);
      let ended = false;
      const finish = (code: number | null, err?: string) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        this.child = null;
        const clean = () => failingPart(safeText(plainText(out), secretValues(this.project, env)));
        const timedOut = this.timedOut;
        this.timedOut = null;
        if (timedOut || this.stopWhy) return resolve({state: 'stopped', output: `${timedOut ?? this.stopWhy}\n${clean()}`.slice(0, CHECK_OUTPUT_LIMIT)});
        if (err) return resolve({state: 'failed', output: safeText(err, [])});
        resolve(code === 0 ? {state: 'passed'} : {state: 'failed', output: clean() || `It ended with code ${code} and printed nothing.`});
      };
      child.on('error', e => finish(null, `Could not start: ${e.message}`));
      child.on('close', code => finish(code));
      // Something the script left running can hold the output open; don't wait for that for ever.
      child.on('exit', code => setTimeout(() => finish(code), 3000));
    });
  }

  private timedOut: string | null = null;

  /** Stop the script that is running, and everything it started. `all`: also skip what is still waiting. */
  stop(why: string, all = true) {
    const pid = this.child?.pid;
    if (!this.busy) return;
    if (all) this.stopWhy = why;
    else this.timedOut = why;
    if (!pid) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {windowsHide: true});
    else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
  }
}
