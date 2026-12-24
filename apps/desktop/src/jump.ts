// "Take me there": a search result, a pin or a notice names an item; the panel that shows it scrolls to
// it and marks it for a few seconds.
import {useEffect, useState, useSyncExternalStore} from 'react';

export type JumpKind = 'chat' | 'poll' | 'note' | 'task' | 'log' | 'told' | 'plan' | 'skill' | 'todo';
export type Jump = {kind: JumpKind; id: string};

const MARKED_FOR = 4000;
let current: Jump | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

export function goTo(j: Jump) {
  current = {...j};
  clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    tell();
  }, MARKED_FOR);
  tell();
}

export const useJump = (): Jump | null =>
  useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );

/** The id of the item to mark, if it is one of this kind. Also scrolls to it once it is on screen. */
export function useMarked(kind: JumpKind, ready: unknown = true): string | null {
  const j = useJump();
  const id = j?.kind === kind ? j.id : null;
  useEffect(() => {
    if (id) document.getElementById(`${kind}-${id}`)?.scrollIntoView({block: 'center'});
  }, [j, id, kind, ready]);
  return id;
}

/**
 * For a list that shows only its newest few (`ids` oldest first): shows enough of them to include the
 * item someone asked for. `ready` is anything else that decides whether the item is on screen.
 */
export function useShown(kind: JumpKind, ids: string[], start: number, ready: unknown = '') {
  const j = useJump();
  const [count, setCount] = useState(start);
  useEffect(() => {
    const at = j?.kind === kind ? ids.indexOf(j.id) : -1;
    if (at >= 0) setCount(c => Math.max(c, ids.length - at));
  }, [j]);
  const marked = useMarked(kind, `${count} ${String(ready)}`);
  return {count, marked, showMore: () => setCount(c => c + 40)};
}
