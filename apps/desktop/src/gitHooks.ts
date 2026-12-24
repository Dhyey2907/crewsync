// Git settings and the "is my work committed and pushed" line, shared by everything that shows Git.
import {every} from './lowPower';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {ClientMessage, RoomState} from '@crewsync/shared';
import type {GitSettings} from '../electron/git-ipc';

const listeners = new Set<(s: GitSettings) => void>();

/** The Git switches of this project, the same everywhere in the window. Null until they are read. */
export function useGitSettings(): [GitSettings | null, (change: Partial<GitSettings>) => void] {
  const [s, setS] = useState<GitSettings | null>(null);
  useEffect(() => {
    listeners.add(setS);
    void window.crewsync.git.settings().then(setS);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  const change = useCallback((c: Partial<GitSettings>) => void window.crewsync.git.setSettings(c).then(n => listeners.forEach(l => l(n))), []);
  return [s, change];
}

/** While the switch is on, keeps the branch and counts on your card up to date; off takes them away. */
export function useGitShare(state: RoomState | null, myId: string | undefined, canSend: boolean, send: (m: ClientMessage) => boolean) {
  const [settings] = useGitSettings();
  const shown = state?.members.find(m => m.id === myId)?.git;
  const now = useRef({shown, send});
  now.current = {shown, send};
  const inRoom = !!state && !!myId;
  useEffect(() => {
    if (!settings || !canSend || !inRoom) return;
    let alive = true;
    const tick = async () => {
      const c = settings.shareStatus ? await window.crewsync.git.counts() : null;
      if (!alive) return;
      const {shown, send} = now.current;
      if (!c) {
        if (shown) send({type: 'git_status_off'});
      } else if (!shown || shown.branch !== c.branch || shown.changed !== c.changed || shown.unpushed !== c.unpushed) {
        send({type: 'git_status', ...c});
      }
    };
    void tick();
    if (!settings.shareStatus) return;
    const stop = every(15_000, () => void tick());
    return () => {
      alive = false;
      stop();
    };
  }, [settings, canSend, inRoom]);
}
