// Switches that only matter on this laptop: which of the kick-off, goal and milestone extras to show.
import {useEffect, useState} from 'react';

export type TrackingPref = 'kickoff' | 'nudges' | 'milestones';
const key = (p: TrackingPref) => `crewsync.tracking.${p}`;
const CHANGED = 'crewsync-tracking-prefs';

/** On unless switched off; every place that shows it follows at once. */
export function usePref(p: TrackingPref): [boolean, (on: boolean) => void] {
  const read = () => localStorage.getItem(key(p)) !== 'off';
  const [on, setOn] = useState(read);
  useEffect(() => {
    const again = () => setOn(read());
    window.addEventListener(CHANGED, again);
    return () => window.removeEventListener(CHANGED, again);
  }, [p]);
  return [
    on,
    v => {
      localStorage.setItem(key(p), v ? 'on' : 'off');
      window.dispatchEvent(new Event(CHANGED));
    },
  ];
}

/** The time, refreshed every half minute, so days and deadlines roll over in an open window. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export const myTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** A calendar day (YYYY-MM-DD) as people write it: "Fri 9 Jan". */
export const dayLabel = (day: string, long = true) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString([], {timeZone: 'UTC', day: 'numeric', month: 'short', ...(long ? {weekday: 'short'} : {})});

export const tokensText = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
export const costText = (n: number) => `$${n.toFixed(2)}`;
