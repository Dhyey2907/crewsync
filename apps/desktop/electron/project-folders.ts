// One place on this laptop for all projects, with a folder of its own for each. The person says once where.
import {existsSync, mkdirSync, readdirSync, statSync} from 'node:fs';
import {isAbsolute, join, resolve} from 'node:path';

/** Documents/CrewSync, unless Documents is copied to a cloud by itself: projects should not leave the laptop that way. */
export function suggestedFolder(documents: string, home: string): string {
  return join(/onedrive|dropbox|icloud|google ?drive/i.test(documents) ? home : documents, 'CrewSync');
}

/** A name Windows, Mac and Linux all accept as a folder, or null when nothing usable is left. */
export function folderName(raw: string): string | null {
  const name = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 60)
    .trim();
  return !name || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name) ? null : name;
}

/** Where a new project called this would go, or why it can't. */
export function placeFor(folder: string, raw: string): {ok: true; dir: string} | {ok: false; error: string} {
  const name = folderName(raw);
  if (!name) return {ok: false, error: 'Give the project a name that can be a folder'};
  const dir = join(folder, name);
  if (existsSync(dir)) return {ok: false, error: `You already have a project called "${name}". Pick another name`};
  return {ok: true, dir};
}

export function useFolder(raw: string): {ok: true; dir: string} | {ok: false; error: string} {
  if (!isAbsolute(raw)) return {ok: false, error: 'Pick a folder on this laptop'};
  const dir = resolve(raw);
  try {
    mkdirSync(dir, {recursive: true});
    if (!statSync(dir).isDirectory()) throw new Error('it is a file');
    return {ok: true, dir};
  } catch (e) {
    return {ok: false, error: `That folder can't be used: ${(e as Error).message}`};
  }
}

/** The projects in the folder, by name. */
export function projectsIn(folder: string | null): string[] {
  if (!folder) return [];
  try {
    return readdirSync(folder, {withFileTypes: true})
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .map(e => join(folder, e.name))
      .slice(0, 200);
  } catch {
    return [];
  }
}
