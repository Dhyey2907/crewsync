// Folders CrewSync fills by itself for one project. They lie in the person's own CrewSync folder
// (packages/claude-plugin/hooks/private-dir.mjs), so a project folder holds only the project.
import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {crewsyncHome, insideDir, outsideDir, privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

export function privateFolder(projectDir: string, name: string): string {
  const dir = join(privateDir(projectDir), name);
  mkdirSync(dir, {recursive: true});
  const ignore = join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  return dir;
}

/** The whole folder belongs to this laptop (settings, notes about requests): never in Git by accident. */
export function crewFolder(projectDir: string): string {
  const dir = privateDir(projectDir);
  mkdirSync(dir, {recursive: true});
  const ignore = join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  return dir;
}

/** A file in there, the way an AI can open it from the project. */
export const privatePath = (projectDir: string, ...parts: string[]) => join(privateDir(projectDir), ...parts).replace(/\\/g, '/');

type Made = {dir: string; id: string};
const madeFor = (dir: string): Made | null => {
  try {
    return JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Made;
  } catch {
    return null;
  }
};
/** Stays the same when a folder is moved or renamed; a new folder with an old name has another one. */
const idOf = (dir: string) => {
  const s = statSync(dir);
  return String(process.platform === 'linux' ? s.ino : Math.round(s.birthtimeMs));
};

/**
 * Called when a project opens. Up to 0.8.0 CrewSync's files lay in the project itself: they move out once.
 * A project folder that was moved or renamed takes its room and restore points along. A new folder where
 * a deleted project was does not get that project's room: it would share with those people unasked.
 */
export function settleProject(projectDir: string): void {
  const to = outsideDir(projectDir);
  const old = insideDir(projectDir);
  // Someone who opened their home folder as a project: that .crewsync is CrewSync's own folder.
  const isOld = old !== crewsyncHome() && existsSync(join(old, 'room.json'));
  try {
    const id = idOf(projectDir);
    const was = existsSync(to) ? madeFor(to) : null;
    if (was && was.id !== id) renameSync(to, `${to}-before-${Date.now()}`);
    if (!existsSync(to)) {
      mkdirSync(dirname(to), {recursive: true});
      const left = isOld ? null : leftBehind(id);
      if (isOld) move(old, to);
      else if (left) move(left, to);
    }
    mkdirSync(to, {recursive: true});
    writeFileSync(join(to, 'project.json'), JSON.stringify({dir: resolve(projectDir), id} satisfies Made));
  } catch (e) {
    // Something holds a file open: everything keeps working from the old place, and it moves next time.
    console.error('[crewsync] project files stay where they are for now:', (e as Error).message);
  }
}

/** Copied whole under another name first, so a move that breaks off never leaves half of it. */
function move(from: string, to: string) {
  try {
    renameSync(from, to);
  } catch {
    const part = `${to}.part`;
    rmSync(part, {recursive: true, force: true});
    cpSync(from, part, {recursive: true});
    renameSync(part, to);
    rmSync(from, {recursive: true, force: true, maxRetries: 3});
  }
}

/** The files of this same folder from when it was somewhere else. Only when there is no doubt. */
function leftBehind(id: string): string | null {
  const all = join(crewsyncHome(), 'project-files');
  if (!existsSync(all)) return null;
  const found = readdirSync(all)
    .map(f => join(all, f))
    .filter(f => {
      const was = madeFor(f);
      return !!was && was.id === id && !existsSync(was.dir) && !/-before-\d+$/.test(f);
    });
  return found.length === 1 ? found[0] : null;
}

/** Keeps the newest `keep` files. */
export function pruneFolder(dir: string, keep: number) {
  const files = readdirSync(dir)
    .filter(f => f !== '.gitignore')
    .map(f => ({f: join(dir, f), at: statSync(join(dir, f)).mtimeMs}));
  for (const {f} of files.sort((a, b) => b.at - a.at).slice(keep)) rmSync(f, {force: true});
}
