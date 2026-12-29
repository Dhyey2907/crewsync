// Where CrewSync keeps what it needs for one project (which room, restore points, pictures, settings):
// in the person's own CrewSync folder, so that the project folder holds only the project.
// Used by the app, the AI tools and these hooks alike.
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, join, resolve} from 'node:path';

export function crewsyncHome() {
  return resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));
}

/** Where it belongs. The name is for people, the ending keeps two folders of the same name apart. */
export function outsideDir(project, home = crewsyncHome()) {
  const dir = resolve(project);
  const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
  const name = basename(dir).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
  return join(home, 'project-files', `${name}-${createHash('sha256').update(key).digest('hex').slice(0, 10)}`);
}

/** Where it was up to 0.8.0: a .crewsync folder inside the project. */
export const insideDir = project => join(resolve(project), '.crewsync');

/** Where it is now. A project from before keeps its old folder until the app moves it. */
export function privateDir(project) {
  const outside = outsideDir(project);
  return !existsSync(outside) && existsSync(join(insideDir(project), 'room.json')) ? insideDir(project) : outside;
}
