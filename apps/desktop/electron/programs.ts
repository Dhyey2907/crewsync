// Running other programs (git, gh, claude) without a shell: arguments always go as a list, and the program is
// looked up on the PATH only, so a "git.exe" lying in someone's project folder is never the one that runs.
import {spawn} from 'node:child_process';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {delimiter, dirname, isAbsolute, join, resolve} from 'node:path';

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

const isFile = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** Folders Claude Code's installers use, for when the PATH does not (yet) name them. Only under the person's own home or the system's. */
export function claudeFolders(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  const own = [join(home, '.local', 'bin'), join(home, '.claude', 'local'), join(home, '.claude', 'local', 'node_modules', '.bin'), join(home, '.bun', 'bin'), join(home, '.volta', 'bin')];
  if (platform === 'win32') {
    const roaming = env.APPDATA ?? join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    return [...own, join(roaming, 'npm'), join(local, 'pnpm'), join(local, 'Volta', 'bin'), join(local, 'Microsoft', 'WinGet', 'Links'), join(home, 'scoop', 'shims')];
  }
  return [...own, '/opt/homebrew/bin', '/usr/local/bin', join(home, '.npm-global', 'bin'), platform === 'darwin' ? join(home, 'Library', 'pnpm') : join(home, '.local', 'share', 'pnpm')];
}

/** What a small npm start file (claude.cmd) runs: the program itself, or node with a script. Windows can not start a .cmd without a shell. */
export function fromShim(file: string, node: string | null): string[] | null {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  for (const m of text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:exe|js|cjs|mjs))"/gi)) {
    if (/(^|\\)node\.exe$/i.test(m[1])) continue;
    const full = resolve(dirname(file), m[1]);
    if (!isFile(full)) continue;
    if (/\.exe$/i.test(full)) return [full];
    return node ? [node, full] : null;
  }
  return null;
}

/** Claude Code without a shell, however it was installed, or null. */
export function findClaude(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] | null {
  const path = env.PATH ?? env.Path ?? '';
  const onPath = findProgram('claude', path);
  if (onPath) return [onPath];
  const folders = [...path.split(delimiter).map(d => d.replace(/^"|"$/g, '')).filter(d => d && isAbsolute(d)), ...claudeFolders(process.platform, env, home)];
  for (const dir of folders) {
    const full = join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude');
    if (isFile(full)) return [full];
    if (process.platform !== 'win32') continue;
    const shim = fromShim(join(dir, 'claude.cmd'), findProgram('node', path));
    if (shim) return shim;
  }
  return null;
}

/** The PATH with the folder of Claude Code at its end, when a terminal would not find it otherwise. */
export function pathWithClaude(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const path = env.PATH ?? env.Path ?? '';
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const has = (dir: string) => names.some(n => isFile(join(dir, n)));
  if (path.split(delimiter).some(d => d && has(d.replace(/^"|"$/g, '')))) return path;
  const dir = claudeFolders(process.platform, env, home).find(has);
  return dir ? [path, dir].filter(Boolean).join(delimiter) : path;
}

/** Claude Code for a question in the background. The checks name a script that answers in its place. */
export const claudeProgram = (): string[] => (process.env.CREWSYNC_CLAUDE ? ['node', process.env.CREWSYNC_CLAUDE] : (findClaude() ?? ['claude']));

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
