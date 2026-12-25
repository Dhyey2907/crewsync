// A teammate's terminal shown here has to be as wide and high as theirs, or lines break in the wrong places.
// Their size comes with what they send. The letters follow the width of the view but stay readable: what doesn't
// fit then scrolls, and the view keeps the line they are on in sight.
import {useSyncExternalStore} from 'react';
import type {Terminal} from '@xterm/xterm';
import type {FitAddon} from '@xterm/addon-fit';

export const SMALLEST = 8;
export const LARGEST = 28;
/** By itself the text never gets smaller or larger than this. */
const AUTO = [10, 16] as const;

const KEY = 'crewsync:watch-letters';
const listeners = new Set<() => void>();
/** The size this person picked for teammates' terminals, or null to follow the width. */
export function letterSize(): number | null {
  const n = Number(localStorage.getItem(KEY));
  return n >= SMALLEST && n <= LARGEST ? n : null;
}
export function setLetterSize(n: number | null) {
  if (n === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, String(Math.min(LARGEST, Math.max(SMALLEST, Math.round(n)))));
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useLetterSize = () => useSyncExternalStore(subscribe, letterSize);

/** The size to draw in: the picked one, or the largest that fits the width within the readable range. */
export const autoSize = (room: number, needed: number, now: number) => Math.max(AUTO[0], Math.min(AUTO[1], Math.floor((now * room) / needed)));

export function followSize(term: Terminal, fit: FitAddon, host: HTMLElement): () => void {
  const full = term.options.fontSize ?? 13;
  let theirs = false;
  let frame = 0;
  let tries = 0;
  const screen = () => host.querySelector<HTMLElement>('.xterm-screen');
  const apply = () => {
    if (!host.clientWidth) return;
    const picked = letterSize();
    if (!theirs) {
      term.options.fontSize = picked ?? full;
      return fit.fit(); // an older CrewSync doesn't say its size
    }
    const needed = screen()?.clientWidth;
    if (!needed) return;
    const now = term.options.fontSize ?? full;
    const size = picked ?? autoSize(host.clientWidth - 20, needed, now);
    if (size === now) return follow();
    term.options.fontSize = size;
    // Letters are whole pixels wide, so the first guess can be one off.
    if (tries++ < 4) frame = requestAnimationFrame(apply);
  };
  const soon = () => {
    tries = 0;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(apply);
  };

  // Keep the line they are on in view, until the person scrolls somewhere else.
  let isFollowing = true;
  const goal = () => {
    const h = (screen()?.clientHeight ?? 0) / term.rows;
    return Math.max(0, Math.min(host.scrollHeight - host.clientHeight, (term.buffer.active.cursorY + 4) * h - host.clientHeight));
  };
  const follow = () => {
    if (isFollowing) host.scrollTop = goal();
  };
  const byHand = () => {
    requestAnimationFrame(() => (isFollowing = Math.abs(host.scrollTop - goal()) < 30));
  };
  host.addEventListener('wheel', byHand, {passive: true});
  host.addEventListener('pointerup', byHand);
  const offRender = term.onRender(follow);

  term.options.windowOptions = {setWinSizeChars: true}; // otherwise xterm drops the size before we see it
  const handler = term.parser.registerCsiHandler({final: 't'}, p => {
    const [what, rows, cols] = p as number[];
    if (what !== 8) return false;
    const isFirst = !theirs;
    theirs = true;
    if (rows >= 2 && rows <= 300 && cols >= 10 && cols <= 600 && (isFirst || rows !== term.rows || cols !== term.cols)) {
      term.resize(cols, rows);
      soon();
    }
    return true;
  });
  const ro = new ResizeObserver(soon);
  ro.observe(host);
  const offPicked = subscribe(soon);
  return () => {
    cancelAnimationFrame(frame);
    ro.disconnect();
    handler.dispose();
    offRender.dispose();
    offPicked();
    host.removeEventListener('wheel', byHand);
    host.removeEventListener('pointerup', byHand);
  };
}

/** The box a teammate's terminal is drawn in. The space for the scroll bar is always there, so nothing jumps. */
export const THEIR_BOX = {minHeight: 0, minWidth: 0, overflow: 'auto', scrollbarGutter: 'stable', paddingInline: 'var(--spacing-2)'} as const;
