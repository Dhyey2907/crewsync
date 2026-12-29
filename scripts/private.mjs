// Where a test person's app keeps its own files for a project: in the CrewSync home nearest to it.
import {existsSync} from 'node:fs';
import {dirname, join} from 'node:path';

// The window checks run from a copy in another folder, so this is found from the repository itself.
const root = process.env.CREWSYNC_ROOT ?? process.cwd().replace(/\\/g, '/');
const {outsideDir} = await import(`file:///${root}/packages/claude-plugin/hooks/private-dir.mjs`);

export function priv(project) {
  for (let d = dirname(project); d !== dirname(d); d = dirname(d)) if (existsSync(join(d, 'home'))) return outsideDir(project, join(d, 'home')).replace(/\\/g, '/');
  throw new Error(`No test home near ${project}`);
}
