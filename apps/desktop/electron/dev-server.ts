// Which scripts of a project can be started as its dev server. Only names that are safe to type into any shell.
import {existsSync, readFileSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {connect, createServer} from 'node:net';
import {basename, join, resolve} from 'node:path';
import {npmTool, quote, type Shell} from './platform';

type Package = {scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object};

export function devScripts(dir: string): {scripts: string[]; usual: string | null; isInstalled: boolean} {
  let pkg: Package = {};
  try {
    pkg = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Package | null) ?? {};
  } catch {
    // none, or not readable: nothing to start
  }
  const scripts = Object.entries(pkg.scripts ?? {}).filter(([name, cmd]) => typeof cmd === 'string' && /^[A-Za-z0-9][\w:.-]*$/.test(name)).map(([name]) => name);
  const needs = Object.keys({...pkg.dependencies, ...pkg.devDependencies}).length > 0;
  return {scripts, usual: ['dev', 'start'].find(s => scripts.includes(s)) ?? null, isInstalled: !needs || existsSync(join(dir, 'node_modules'))};
}

/** What to run: the script this person picked while the project still has it, else the usual one. */
export function scriptToRun(dir: string, picked: unknown): string | null {
  const {scripts, usual} = devScripts(dir);
  return typeof picked === 'string' && scripts.includes(picked) ? picked : usual;
}

// ---- the list of dev servers, over all the projects CrewSync knows ----

/** What the window gets to see. It starts one by its id, never by a command. */
export type ServerCard = {
  id: string;
  name: string;
  project: string;
  /** The usual script of the project that is open: it runs in the Preview terminal. */
  isHere: boolean;
  /** What pressing play runs, to read before you press. Null: only an address to open. */
  command: string | null;
  port: number | null;
  isInstalled: boolean;
  /** Something answers on its port already. */
  isUp: boolean;
};
export type Server = Omit<ServerCard, 'isUp'> & {cwd: string; env: Record<string, string>; isSurePort: boolean; /** What the npm script runs. */ script?: string};

const json = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};
const port = (v: unknown): number | null => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 65536 ? Number(v) : null);
const plain = (v: unknown): v is string => typeof v === 'string' && v.length < 1000 && ![...v].some(c => c < ' ' || c === '\x7f');
const NPM = /^(npm|npx|pnpm|yarn)(\.cmd)?$/i;

/** The port a script will most likely use: said in the script or the settings of Vite, else what the tool usually takes. */
function guessPort(dir: string, script: string): number | null {
  const said = script.match(/(?:--port[ =]|\s-p[ =]?|\bPORT=)(\d{2,5})\b/);
  if (said) return port(said[1]);
  if (/\bvite\b(?! build)/.test(script)) {
    for (const f of ['vite.config.ts', 'vite.config.js', 'vite.config.mts', 'vite.config.mjs']) {
      const file = join(dir, f);
      if (!existsSync(file)) continue;
      const m = readFileSync(file, 'utf8').match(/\bport:\s*(\d{2,5})\b/);
      if (m) return port(m[1]);
    }
    return 5173;
  }
  if (/\bnext dev\b|\breact-scripts start\b/.test(script)) return 3000;
  if (/\bastro dev\b/.test(script)) return 4321;
  if (/\bwrangler dev\b/.test(script)) return 8787;
  return null;
}

/** The servers of one project: those in .claude/launch.json, and its own dev or start script. */
export function serversOf(dir: string, isHere: boolean, shell: Pick<Shell, 'kind'>, platform: NodeJS.Platform): Server[] {
  const project = basename(dir);
  const out: Server[] = [];
  const own = devScripts(dir);
  let ownName: string | null = null;
  let ownPort: number | null = null;
  const launch = json(join(dir, '.claude', 'launch.json')) as {configurations?: unknown} | null;
  for (const raw of (Array.isArray(launch?.configurations) ? launch.configurations : []).slice(0, 60)) {
    const c = (raw ?? {}) as Record<string, unknown>;
    if (!plain(c.name) || !c.name.trim() || out.some(s => s.name === c.name)) continue;
    const base = {id: `${dir}|${c.name}`, name: c.name.trim().slice(0, 60), project, isHere: false, env: {}, isSurePort: true};
    if (!c.runtimeExecutable) {
      const at = plain(c.url) ? c.url.match(/^https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)/) : null;
      if (at) out.push({...base, cwd: dir, command: null, port: port(at[1]), isInstalled: true});
      continue;
    }
    const args = Array.isArray(c.runtimeArgs) ? c.runtimeArgs.map(String) : [];
    if (!plain(c.runtimeExecutable) || !args.every(plain) || (c.cwd !== undefined && !plain(c.cwd))) continue;
    const npm = c.runtimeExecutable.match(NPM);
    // The same script as below: one row, with the name and the port written here.
    if (npm && !c.cwd && own.usual && args.filter(a => a !== 'run').join(' ') === own.usual) {
      ownName ??= base.name;
      ownPort ??= port(c.port);
      continue;
    }
    const exe = npm ? npmTool(platform, npm[1].toLowerCase()) : c.runtimeExecutable;
    const words = [exe, ...args].map(a => (/^[\w./:=-]+$/.test(a) ? a : quote(shell.kind, a)));
    const env = Object.fromEntries(Object.entries((c.env ?? {}) as object).filter(([k, v]) => /^\w+$/.test(k) && plain(v))) as Record<string, string>;
    out.push({...base, env, cwd: resolve(dir, c.cwd ?? '.'), command: `${shell.kind === 'powershell' && words[0] !== exe ? '& ' : ''}${words.join(' ')}`, port: port(c.port), isInstalled: true});
  }
  if (own.usual) {
    const script = String((json(join(dir, 'package.json')) as Package).scripts![own.usual]);
    out.unshift({
      id: isHere ? 'here' : `${dir}|`,
      name: ownName ?? project,
      project,
      isHere,
      cwd: dir,
      env: {},
      command: `${npmTool(platform, 'npm')} run ${own.usual}`,
      port: ownPort ?? guessPort(dir, script),
      isSurePort: ownPort !== null,
      script,
      isInstalled: own.isInstalled,
    });
  }
  return out;
}

/** Does something on this laptop answer on that port? */
export const answers = (p: number): Promise<boolean> =>
  new Promise(done => {
    const s = connect({port: p, host: 'localhost'});
    const end = (ok: boolean) => (s.destroy(), done(ok));
    s.setTimeout(700, () => end(false));
    s.once('connect', () => end(true)).once('error', () => end(false));
  });

// ---- two servers that want the same port ----

/** What a program says when its port is taken. Tools that then take another port by themselves have no problem. */
export const saysTaken = (output: string): boolean =>
  /EADDRINUSE|address already in use|port \d+ is (?:already )?(?:in use|being used|taken)|only one usage of each socket address/i.test(output) &&
  !/trying another|using (?:available )?port \d+ instead/i.test(output);

/** The same server on another port: in its command where the port is written, and as PORT for the rest. */
export function withPort(s: Server, to: number): Server {
  let command = s.command;
  const from = s.port === null ? null : new RegExp(`(?<![\\d.])${s.port}(?!\\d)`, 'g');
  if (command && from?.test(command)) command = command.replace(from, String(to));
  else if (command && /\b(vite|next|astro|wrangler)\b/.test(s.script ?? command)) command += s.script ? ` -- --port ${to}` : ` --port ${to}`;
  return {...s, command, port: to, env: {...s.env, PORT: String(to)}};
}

/** Is the program with this command line that same server, started somewhere else? */
export function isSameServer(line: string, s: Server): boolean {
  const flat = (x: string) => x.replace(/["'`]/g, '').replace(/\\/g, '/').toLowerCase();
  const l = flat(line);
  if (l.includes(`${flat(s.cwd)}/`)) return true;
  const words = s.script ? [] : flat(s.command ?? '').split(' ').slice(1).filter(w => w && w !== '&');
  return words.length > 1 && words.every(w => l.includes(w));
}

const run = (exe: string, args: string[]): Promise<string> => new Promise(done => execFile(exe, args, {windowsHide: true, timeout: 8000, maxBuffer: 4e6}, (_e, out) => done(String(out ?? ''))));

/** Which program listens on that port. */
export async function portUser(p: number, platform: NodeJS.Platform): Promise<{name: string; line: string} | null> {
  if (platform === 'win32') {
    const pid = (await run('netstat.exe', ['-ano'])).split('\n').map(l => l.trim().split(/\s+/)).find(w => w[0] === 'TCP' && w[1]?.endsWith(`:${p}`) && /:0$/.test(w[2] ?? ''))?.[4];
    if (!pid || !/^\d+$/.test(pid)) return null;
    const out = await run('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | Select-Object Name,CommandLine | ConvertTo-Json -Compress`]);
    try {
      const r = JSON.parse(out) as {Name?: string; CommandLine?: string};
      return {name: (r.Name ?? 'another program').replace(/\.exe$/i, ''), line: r.CommandLine ?? ''};
    } catch {
      return {name: 'another program', line: ''};
    }
  }
  const pid = (await run('lsof', ['-nP', `-iTCP:${p}`, '-sTCP:LISTEN', '-t'])).trim().split('\n')[0];
  if (!/^\d+$/.test(pid)) return null;
  const line = (await run('ps', ['-p', pid, '-o', 'command='])).trim();
  return {name: basename(line.split(' ')[0] || 'another program'), line};
}

/** The next port after this one that nothing uses. */
export async function freePort(after: number): Promise<number | null> {
  const canListen = (p: number) => new Promise<boolean>(done => {
    const s = createServer();
    s.once('error', () => done(false)).listen(p, '127.0.0.1', () => s.close(() => done(true)));
  });
  // Windows keeps whole blocks of ports for itself, so look further than the next few; below, when there is no room above.
  for (let i = 1; i <= 2000; i++) {
    const p = after + i <= 65535 ? after + i : after - (after + i - 65535);
    if (p > 1023 && (await canListen(p)) && !(await answers(p))) return p;
  }
  return null;
}
