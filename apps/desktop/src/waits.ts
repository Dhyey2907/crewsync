// When something an AI waits for no longer matters.
import {normalizePath, type RoomState} from '@crewsync/shared';
import type {Watch} from '../electron/left-notes';

/** How long an AI is still told. After that only the person is: the AI has long moved on. */
export const WATCH_FRESH = 3 * 3_600_000;
/** Is the work this was for over? The task they were on then is finished or gone, or they got the file after all. */
export function isOver(w: Pick<Watch, 'kind' | 'id' | 'at' | 'during'>, state: RoomState, myId: string): boolean {
  if (w.kind === 'file' && state.claims.some(c => normalizePath(c.path) === normalizePath(w.id) && c.owner === myId)) return true;
  if (!w.during) return false;
  const t = (state.board ?? []).find(b => b.id === w.during);
  return !t || t.status === 'done' || (t.status === 'doing' && t.owner !== myId);
}
