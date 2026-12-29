// Files this person saved that CrewSync kept back (they look like they hold a key, or are too big). The desktop
// app writes the list; the AI hears about it when it finishes a task, so "done" doesn't mean "missing for everyone else".
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {privateDir} from '../../claude-plugin/hooks/private-dir.mjs';

type Held = {path: string; why: string; at: number};

export function heldSince(project: string, since: number): Held[] {
  try {
    const room = JSON.parse(readFileSync(join(privateDir(project), 'room.json'), 'utf8')) as {files?: boolean};
    if (room.files !== true) return []; // files aren't shared here at all
    return (JSON.parse(readFileSync(join(privateDir(project), 'held.json'), 'utf8')) as Held[]).filter(h => h.at > since);
  } catch {
    return [];
  }
}

export const heldForAi = (held: Held[]) =>
  held.length
    ? `\n\nNot shared with the crew: ${held.map(h => `${h.path} (${h.why})`).slice(0, 10).join(', ')}. They do not have ${held.length === 1 ? 'this file' : 'these files'}. Move keys to .env and read them from there, save again, and tell your person if a file still stays behind.`
    : '';

/** For the task's result, which the crew reads: how many, not which. */
export const heldForCrew = (held: Held[]) => (held.length ? `${held.length === 1 ? 'One file' : `${held.length} files`} from this could not be shared yet, so your copy may be missing something.` : '');
