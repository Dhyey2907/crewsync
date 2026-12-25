// The window's side of the early warnings, test runs on a friend's laptop and swapped files.
import {useCallback, useEffect, useRef, useState} from 'react';
import type {RoomState, Swap} from '@crewsync/shared';
import type {AheadSettings, AheadView} from '../../electron/ahead';
import type {SwapResult} from '../../electron/ahead/swap-files';
import {noticesOn} from '../Together';
import {brokenText, editClashText, missingText} from './words';

export type Ahead = {view: AheadView | null; set: (c: Partial<AheadSettings>) => void; refresh: () => void; name: (id: string) => string; waiting: number; swapped: SwapResult | null; isTooBig: boolean};

const notice = (title: string, body: string) => {
  if (!noticesOn()) return;
  try {
    new Notification(title, {body});
  } catch {
    // notices not available
  }
};

export function useAhead(state: RoomState | null, myId: string | undefined, roomId: string | undefined): Ahead {
  const [all, setAll] = useState<AheadView | null>(null);
  const [isTooBig, setIsTooBig] = useState(false);
  const refresh = useCallback(() => void window.crewsync.ahead.view().then(setAll), []);
  useEffect(() => {
    refresh();
    setIsTooBig(false);
    const offs = [window.crewsync.ahead.onChanged(refresh), window.crewsync.ahead.onTooBig(() => setIsTooBig(true))];
    return () => offs.forEach(f => f());
  }, [refresh, roomId]);

  // Somebody who left the room has nothing to warn about any more.
  const here = new Set((state?.members ?? []).filter(m => !m.hasLeft && m.id !== myId).map(m => m.id));
  const view = all && {
    ...all,
    clashes: all.clashes.filter(c => here.has(c.who)),
    broken: all.broken.filter(b => here.has(b.who)),
    gaps: all.gaps.filter(g => here.has(g.who)),
    missing: all.missing.map(m => ({...m, who: m.who.filter(w => here.has(w))})).filter(m => m.who.length),
    incoming: all.incoming.filter(a => here.has(a.from)),
  };
  const name = (id: string) => state?.members.find(m => m.id === id)?.name ?? 'A teammate';

  const told = useRef(new Set<string>());
  useEffect(() => {
    if (!view) return;
    const tell = (key: string, title: string, body: string) => {
      if (told.current.has(key)) return;
      told.current.add(key);
      notice(title, body);
    };
    for (const c of view.clashes) tell(`c ${c.who} ${c.path}`, `Clash coming in ${c.path}`, editClashText(c, name(c.who)));
    for (const b of view.broken) tell(`b ${b.who} ${b.shape.path} ${b.shape.name} ${b.shape.after}`, 'Your code uses something that changes', brokenText(b, name(b.who)));
    for (const m of view.missing) tell(`m ${m.name}`, `Missing setting: ${m.name}`, missingText(m, m.who.map(name).join(' and ')));
    for (const a of view.incoming) tell(`t ${a.id}`, `${name(a.from)} asks for a test`, 'They want to run their version on your laptop. Nothing runs until you say yes.');
  });

  // Both said yes to a swap: this laptop's part of the files may go, theirs may come in.
  const swaps = state?.extras?.swaps;
  useEffect(() => {
    for (const s of swaps ?? []) if (myId && isMine(s, myId) && s.state === 'yes' && Date.now() - (s.answeredAt ?? 0) < 7 * 86_400_000) void window.crewsync.ahead.swapGo(s.id, s.from === myId ? s.to : s.from);
  }, [swaps, myId]);

  return {view, set: c => void window.crewsync.ahead.set(c).then(refresh), refresh, name, waiting: view ? view.clashes.length + view.broken.length + view.missing.length + view.incoming.filter(a => a.state === 'waiting').length : 0, swapped: view?.swapped ?? null, isTooBig};
}
export const isMine = (s: Swap, myId: string) => s.from === myId || s.to === myId;
