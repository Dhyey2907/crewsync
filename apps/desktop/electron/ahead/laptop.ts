// What this laptop has: which package versions are really installed, and which settings its environment files name.
// Only names and versions are read out here. A setting's value is never kept, shown or sent.
import {appendFileSync, existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {isExactVersion, isPackageName, isSettingName, type Installed, type SettingName} from '@crewsync/shared';
import {packageFiles, readDeps} from '../quality/deps';

export const packageDirs = (project: string) => packageFiles(project).map(f => (f === 'package.json' ? '' : dirname(f)));
const depsIn = (project: string, dir: string) => {
  try {
    return readDeps(readFileSync(join(project, dir, 'package.json'), 'utf8')) ?? {};
  } catch {
    return {};
  }
};

/** The installed version of each package the project names itself, as Node would find it from that folder. */
export function installed(project: string): Installed[] {
  const out: Installed[] = [];
  for (const dir of packageDirs(project)) {
    for (const [name, wanted] of Object.entries(depsIn(project, dir))) {
      if (/^(workspace|file|link|portal):/.test(wanted)) continue; // the project's own
      const parts = dir ? dir.split('/') : [];
      for (let up = parts.length; up >= 0; up--) {
        try {
          const v = (JSON.parse(readFileSync(join(project, ...parts.slice(0, up), 'node_modules', name, 'package.json'), 'utf8')) as {version?: unknown}).version;
          if (isExactVersion(v)) out.push({dir, name, version: v});
          break;
        } catch {
          // not here: one folder up
        }
      }
    }
  }
  return out.slice(0, 600);
}

const LOCKS: Array<[string, Tool]> = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm']];
type Tool = 'npm' | 'pnpm' | 'yarn' | 'bun';
export const packageTool = (project: string): Tool => LOCKS.find(([f]) => existsSync(join(project, f)))?.[1] ?? 'npm';

/**
 * The command that makes this laptop's packages match, or why there is none. With `want` it takes one version, which
 * came from a teammate's laptop: only for a package this project names itself, and only an exact version.
 */
export function installCommand(project: string, o: {dir: string; want?: {name: string; version: string}}, exe: (t: string) => string, quote: (s: string) => string): {command: string} | {error: string} {
  if (!packageDirs(project).includes(o.dir)) return {error: 'That folder has no package.json here'};
  const tool = packageTool(project);
  const where = o.dir ? ` ${{npm: '--prefix', pnpm: '-C', yarn: '--cwd', bun: '--cwd'}[tool]} ${quote(o.dir)}` : '';
  if (!o.want) return {command: `${exe(tool)}${where} install`};
  const {name, version} = o.want;
  if (!isPackageName(name) || !isExactVersion(version) || !Object.prototype.hasOwnProperty.call(depsIn(project, o.dir), name)) return {error: "This project doesn't name that package here"};
  let isDev = false;
  try {
    isDev = name in ((JSON.parse(readFileSync(join(project, o.dir, 'package.json'), 'utf8')) as {devDependencies?: object}).devDependencies ?? {});
  } catch {
    // then it goes with the others
  }
  return {command: `${exe(tool)}${where} ${tool === 'npm' ? 'install' : 'add'}${isDev ? ' -D' : ''} ${quote(`${name}@${version}`)}`};
}

// ---- settings ----

const EXAMPLE = /\.(example|sample|template|dist|defaults?)$/i;
export const isEnvFile = (f: string) => /^\.env(\.[\w-]+)*$/.test(f) && !EXAMPLE.test(f);
export function namesIn(text: string): string[] {
  return [...new Set([...text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=/gm)].map(m => m[1]))].filter(isSettingName);
}

/** The names of the settings in this laptop's own environment files, next to each package.json. */
export function settingNames(project: string): SettingName[] {
  const out = new Map<string, SettingName>();
  for (const dir of new Set(['', ...packageDirs(project)])) {
    let files: string[] = [];
    try {
      files = readdirSync(join(project, dir)).filter(isEnvFile).sort();
    } catch {
      // folder can't be read
    }
    for (const f of files) {
      try {
        for (const name of namesIn(readFileSync(join(project, dir, f), 'utf8'))) if (!out.has(name)) out.set(name, {name, file: dir ? `${dir}/${f}` : f});
      } catch {
        // file can't be read
      }
    }
  }
  return [...out.values()].slice(0, 300);
}

/** Adds "NAME=" with nothing after it, for the person to fill in. */
export function addEmpty(project: string, name: string, file: string): {ok: boolean; error?: string; file?: string} {
  if (!isSettingName(name)) return {ok: false, error: 'That is not a name for a setting'};
  const dir = file.includes('/') ? dirname(file) : '';
  const base = file.slice(file.lastIndexOf('/') + 1);
  const to = isEnvFile(base) && ['', ...packageDirs(project)].includes(dir) ? file : '.env';
  const path = join(project, to);
  try {
    const now = existsSync(path) ? readFileSync(path, 'utf8') : '';
    if (!namesIn(now).includes(name)) appendFileSync(path, `${now && !now.endsWith('\n') ? '\n' : ''}${name}=\n`);
    return {ok: true, file: to};
  } catch (e) {
    return {ok: false, error: `Could not write ${to}: ${(e as Error).message}`};
  }
}
