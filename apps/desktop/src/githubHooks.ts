// One copy of the issues and pull requests for the whole window, read again every five minutes while something
// shows them and the switch is on. Nothing is asked of GitHub otherwise.
import {useEffect, useState} from 'react';
import type {Member} from '@crewsync/shared';
import type {GitHubView, Pull} from '../electron/github';
import {useGitSettings} from './gitHooks';

const EVERY = 5 * 60_000;
let view: GitHubView | null = null;
let busy = false;
let timer: ReturnType<typeof setInterval> | undefined;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach(w => w());

export async function refreshGitHub() {
  if (busy) return;
  busy = true;
  tell();
  try {
    view = await window.crewsync.git.github.view();
  } finally {
    busy = false;
    tell();
  }
}

export function useGitHub(isWanted = true): {view: GitHubView | null; busy: boolean} {
  const [settings] = useGitSettings();
  const [, again] = useState(0);
  const on = !!settings?.github && isWanted;
  useEffect(() => {
    if (!on) return;
    const w = () => again(n => n + 1);
    watchers.add(w);
    if (!timer) {
      void refreshGitHub();
      timer = setInterval(() => void refreshGitHub(), EVERY);
    }
    return () => {
      watchers.delete(w);
      // Leave time for a view change, which takes the last watcher away for a moment.
      setTimeout(() => {
        if (watchers.size) return;
        clearInterval(timer);
        timer = undefined;
      }, 1000);
    };
  }, [on]);
  return on ? {view, busy} : {view: null, busy: false};
}

/** The pull request for the branch this person is on, if they share their branch. */
export const pullOf = (m: Member, pulls: Pull[]) => (m.git?.branch ? pulls.find(p => !p.isFork && p.branch === m.git!.branch) : undefined);
