// Folders under .crewsync that CrewSync fills by itself: kept out of git, and never growing without end.
import {existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function privateFolder(projectDir: string, name: string): string {
  const dir = join(projectDir, '.crewsync', name);
  mkdirSync(dir, {recursive: true});
  const ignore = join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  return dir;
}

/** Keeps the newest `keep` files. */
export function pruneFolder(dir: string, keep: number) {
  const files = readdirSync(dir)
    .filter(f => f !== '.gitignore')
    .map(f => ({f: join(dir, f), at: statSync(join(dir, f)).mtimeMs}));
  for (const {f} of files.sort((a, b) => b.at - a.at).slice(keep)) rmSync(f, {force: true});
}
