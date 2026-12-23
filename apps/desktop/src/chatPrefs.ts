// On/off switches for the chat features, kept on this laptop. Every part of the window that uses one
// changes at once when it is switched.
import {useSyncExternalStore} from 'react';

export type ChatPref = 'reactions' | 'polls' | 'mentions' | 'profiles' | 'search';
const key = (p: ChatPref) => `crewsync.chat.${p}`;
const listeners = new Set<() => void>();

export const prefOn = (p: ChatPref) => localStorage.getItem(key(p)) !== 'off';
export function setPref(p: ChatPref, on: boolean) {
  localStorage.setItem(key(p), on ? 'on' : 'off');
  for (const l of listeners) l();
}
export function usePref(p: ChatPref): boolean {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => prefOn(p),
  );
}
