// What dragging a task to another column means, by the same rules as the buttons on it.
import type {BoardTask, ClientMessage} from '@crewsync/shared';

type Column = BoardTask['status'];

/** The messages that move a task, or null when this person may not. */
export function moveTask(t: BoardTask, to: Column, myId: string, isHost: boolean): ClientMessage[] | null {
  if (t.status === to) return null;
  const mayChange = t.owner === myId || isHost;
  const take: ClientMessage = {type: 'board_take', id: t.id};
  const done: ClientMessage = {type: 'board_done', id: t.id};
  const drop: ClientMessage = {type: 'board_drop', id: t.id};
  if (t.status === 'todo') return to === 'doing' ? [take] : [take, done];
  if (!mayChange) return null;
  if (t.status === 'doing') return [to === 'done' ? done : drop];
  if (t.pipe) return null; // a finished pipeline step was already handed on
  return to === 'todo' ? [drop] : [drop, take];
}
