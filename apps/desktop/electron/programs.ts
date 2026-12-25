// Running other programs (git, gh, claude) without a shell: arguments always go as a list, and the program is
// looked up on the PATH only, so a "git.exe" lying in someone's project folder is never the one that runs.
import {spawn} from 'node:child_process';
import {existsSync, statSync} from 'node:fs';
import {delimiter, isAbsolute, join} from 'node:path';

/** The full path of a program on the PATH, or null. On Windows only real programs (.exe) can run without a shell. */
export function findProgram(name: string, path = process.env.PATH ?? process.env.Path ?? ''): string | null {
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  for (const dir of path.split(delimiter)) {
    const clean = dir.replace(/^"|"$/g, '');
    if (!clean || !isAbsolute(clean)) continue;
    const full = join(clean, file);
    try {
      if (existsSync(full) && statSync(full).isFile()) return full;
    } catch {
      // unreadable folder on the PATH: skip it
    }
  }
  return null;
}

/** Claude Code for a question in the background. The checks name a script that answers in its place. */
export const claudeProgram = (): string[] => (process.env.CREWSYNC_CLAUDE ? ['node', process.env.CREWSYNC_CLAUDE] : ['claude']);

export type RunResult = {code: number; out: string; err: string; timedOut: boolean};
export type RunOptions = {cwd: string; env?: Record<string, string | undefined>; input?: string; timeoutMs?: number};

export function run(program: string[], args: string[], o: RunOptions): Promise<RunResult> {
  return new Promise(done => {
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    let finished = false;
    const finish = (code: number, extra = '') => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      done({code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') + extra, timedOut});
    };
    const child = spawn(program[0], [...program.slice(1), ...args], {cwd: o.cwd, env: (o.env ?? process.env) as NodeJS.ProcessEnv, windowsHide: true, shell: false});
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
      // A program it started may hold the output open; don't wait for that.
      setTimeout(() => finish(-1), 2000);
    }, o.timeoutMs ?? 60_000);
    child.stdout.on('data', d => out.push(d));
    child.stderr.on('data', d => err.push(d));
    child.stdin.on('error', () => {}); // it may exit without reading its input
    child.stdin.end(o.input ?? '');
    child.on('error', e => finish(-1, e.message));
    child.on('close', code => finish(code ?? -1));
  });
}

/** Program output as plain text for the window: no colour codes or control characters, the last part only. */
export function plainOutput(text: string, max = 2000): string {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();
  return clean.length > max ? `…${clean.slice(-max)}` : clean;
}
