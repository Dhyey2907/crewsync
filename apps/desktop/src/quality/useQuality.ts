// The window's side of group 4: the current view, and AI reviews of what teammates finish.
import {useCallback, useEffect, useRef, useState} from 'react';
import {packageClashes, type ClientMessage, type PackageClash, type RoomState} from '@crewsync/shared';
import type {QualitySettings, QualityView} from '../../electron/quality';
import {noticesOn} from '../Together';
import {finishedTask} from './finished';
import {addSpend, spentSoFar} from './spend';

export type Review = {id: string; who: string; task: string; at: number; state: 'running' | 'done' | 'skipped' | 'failed'; text: string};
export type Quality = {
  view: QualityView | null;
  set: (c: Partial<QualitySettings>) => void;
  clashes: PackageClash[];
  reviews: Review[];
  waiting: number; // things worth a look: version clashes and unread snapshots
};
type Room = {roomId: string; autoWorkLimit?: number} | null | undefined;

const REVIEWS_AN_HOUR = 5;
const notice = (title: string, body: string) => {
  if (!noticesOn()) return;
  try {
    new Notification(title, {body});
  } catch {
    // notices not available
  }
};

export function clashText(c: PackageClash, who: string): string {
  if (c.same) return c.mine === null ? `You and ${who} both removed it.` : `You and ${who} both have ${c.mine} now, so this should be fine.`;
  const has = (v: string | null) => (v === null ? 'removed it' : `picked ${v}`);
  return `You ${has(c.mine)}, ${who} ${has(c.theirs)}. Agree on one before the build breaks.`;
}

export function useQuality(state: RoomState | null, myId: string | undefined, room: Room, canSend: boolean, send: (m: ClientMessage) => boolean): Quality {
  const [view, setView] = useState<QualityView | null>(null);
  const refresh = useCallback(() => void window.crewsync.quality.view().then(setView), []);
  const name = (id: string) => state?.members.find(m => m.id === id)?.name ?? 'A teammate';
  const nameRef = useRef(name);
  nameRef.current = name;

  useEffect(() => {
    refresh();
    const off = window.crewsync.quality.onChanged(refresh);
    const offSnap = window.crewsync.quality.onSnapshot(from => notice('Bug snapshot', `${nameRef.current(from)} sent you a bug to look at.`));
    return () => {
      off();
      offSnap();
    };
  }, [refresh, room?.roomId]);

  const names = JSON.stringify((state?.members ?? []).map(m => [m.id, m.name]));
  useEffect(() => window.crewsync.quality.names(JSON.parse(names) as Array<[string, string]>), [names]);

  const others = (state?.members ?? []).filter(m => m.id !== myId && !m.hasLeft);
  const clashes = view ? packageClashes(view.me.deps, others.map(m => ({who: m.id, deps: view.people[m.id]?.deps ?? null}))) : [];
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const c of clashes) {
      const key = `${c.who} ${c.name} ${c.mine} ${c.theirs}`;
      if (c.same || told.current.has(key)) continue;
      told.current.add(key);
      notice(`Package clash: ${c.name}`, clashText(c, nameRef.current(c.who)));
    }
  });

  const reviews = useAiReviews(state, myId, room, !!view?.settings.reviews && !!room, canSend, send);
  const unread = view?.snapshots.filter(s => !s.seen).length ?? 0;
  return {
    view,
    set: c => void window.crewsync.quality.set(c).then(refresh),
    clashes,
    reviews,
    waiting: clashes.filter(c => !c.same).length + unread,
  };
}

/**
 * When a teammate finishes something and you switched reviews on, your AI reads what changed (from file
 * sharing) and posts its comments in the room. One at a time, at most five an hour, within your daily limit.
 */
function useAiReviews(state: RoomState | null, myId: string | undefined, room: Room, on: boolean, canSend: boolean, send: (m: ClientMessage) => boolean): Review[] {
  const [reviews, setReviews] = useState<Review[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const tasks = useRef(new Map<string, string>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const now = useRef({room, canSend, send});
  now.current = {room, canSend, send};

  useEffect(() => {
    seen.current = null;
    setReviews([]);
  }, [on, room?.roomId]);

  useEffect(() => {
    if (!state || !myId) return;
    const first = seen.current === null;
    seen.current ??= new Set();
    for (const l of state.log) {
      if (seen.current.has(l.id)) continue;
      seen.current.add(l.id);
      if (first || !on || l.by === myId) continue; // only what finishes from now on
      const task = finishedTask(l.text, tasks.current.get(l.by));
      if (task) review(l.id, l.by, state.members.find(m => m.id === l.by)?.name ?? 'A teammate', task);
    }
    for (const m of state.members) if (m.task) tasks.current.set(m.id, m.task);
  }, [state, myId, on, room?.roomId]);

  function review(id: string, from: string, who: string, task: string) {
    const put = (r: Partial<Review>) =>
      setReviews(list => {
        const old = list.find(x => x.id === id) ?? {id, who, task, at: Date.now(), state: 'running' as const, text: ''};
        return [{...old, ...r}, ...list.filter(x => x.id !== id)].slice(0, 10);
      });
    queue.current = queue.current.then(async () => {
      await new Promise(r => setTimeout(r, 5000)); // their last saved files may still be on the way
      const forRoom = now.current.room;
      if (!forRoom || forRoom.roomId !== room?.roomId) return;
      const key = `crewsync.reviews.${forRoom.roomId}`;
      const times = (JSON.parse(localStorage.getItem(key) ?? '[]') as number[]).filter(t => t > Date.now() - 3600_000);
      const limit = forRoom.autoWorkLimit;
      if (limit && spentSoFar() >= limit) return put({state: 'skipped', text: `Not reviewed: your AI has used $${spentSoFar().toFixed(2)} today and your daily limit is $${limit}.`});
      if (times.length >= REVIEWS_AN_HOUR) return put({state: 'skipped', text: `Not reviewed: your AI already did ${REVIEWS_AN_HOUR} reviews this hour.`});
      put({state: 'running', text: 'Your AI is reading the change…'});
      const r = await window.crewsync.quality.review(from, who, task);
      addSpend(r.costUSD);
      if (r.nothing) return put({state: 'skipped', text: 'Nothing to review: no newly changed files from them reached this laptop. File sharing has to be on for both of you.'});
      localStorage.setItem(key, JSON.stringify([...times, Date.now()]));
      if (!r.ok || !r.text) return put({state: 'failed', text: r.error ?? 'Your AI could not review it'});
      put({state: 'done', text: r.text});
      const files = (r.files ?? []).slice(0, 5).join(', ') + ((r.files?.length ?? 0) > 5 ? ' and more' : '');
      const message = `Review of ${who}'s "${task}" (${files}${r.cut ? '; only the first part, it was long' : ''}):\n${r.text}`.slice(0, 3900);
      if (now.current.room?.roomId !== forRoom.roomId || !now.current.canSend || !now.current.send({type: 'chat', ai: true, text: message})) {
        put({state: 'failed', text: `Not posted, the room is out of reach. ${r.text}`});
      }
    }).catch(e => put({state: 'failed', text: String(e)}));
  }
  return reviews;
}
