// The bridge for group 4 (see index.ts).
import {ipcRenderer} from 'electron';
import type {BugSnapshot} from '@crewsync/shared';
import type {MergeView, QualitySettings, QualityView, ReviewResult} from './index';
import type {SavedSnapshot, SnapshotDraft} from './snapshots';

const on = <T extends unknown[]>(channel: string) => (cb: (...a: T) => void) => {
  const h = (_: unknown, ...a: unknown[]) => cb(...(a as T));
  ipcRenderer.on(channel, h);
  return () => void ipcRenderer.off(channel, h);
};

export const quality = {
  view: (): Promise<QualityView> => ipcRenderer.invoke('crewsync:quality-view'),
  set: (c: Partial<QualitySettings>): Promise<void> => ipcRenderer.invoke('crewsync:quality-set', c),
  /** Who is who in the room, so a saved snapshot can name its sender. */
  names: (list: Array<[string, string]>) => ipcRenderer.send('crewsync:quality-names', list),
  onChanged: on<[]>('crewsync:quality-changed'),
  onSnapshot: on<[string]>('crewsync:quality-snapshot'),
  checkEveryone: (): Promise<void> => ipcRenderer.invoke('crewsync:quality-check'),
  stopCheck: (): Promise<void> => ipcRenderer.invoke('crewsync:quality-check-stop'),
  settle: (name: string): Promise<void> => ipcRenderer.invoke('crewsync:quality-settle', name),
  merge: (id: string): Promise<MergeView> => ipcRenderer.invoke('crewsync:quality-merge', id),
  mergeAi: (id: string, them: string): Promise<MergeView> => ipcRenderer.invoke('crewsync:quality-merge-ai', id, them),
  mergeSave: (id: string): Promise<{ok: boolean; error?: string}> => ipcRenderer.invoke('crewsync:quality-merge-save', id),
  mergeClose: (id: string) => ipcRenderer.send('crewsync:quality-merge-close', id),
  review: (from: string, name: string, task: string): Promise<ReviewResult> => ipcRenderer.invoke('crewsync:quality-review', from, name, task),
  prepareSnapshot: (i: {error: string; steps: string; terminal: string; files: string[]}): Promise<SnapshotDraft> => ipcRenderer.invoke('crewsync:quality-snapshot-prepare', i),
  sendSnapshot: (id: string, to: string): Promise<{ok: boolean; why?: string}> => ipcRenderer.invoke('crewsync:quality-snapshot-send', id, to),
  openSnapshot: (id: string): Promise<{info: SavedSnapshot; snapshot: BugSnapshot; folder: string} | null> => ipcRenderer.invoke('crewsync:quality-snapshot-open', id),
  removeSnapshot: (id: string): Promise<void> => ipcRenderer.invoke('crewsync:quality-snapshot-remove', id),
  showSnapshotFolder: (id: string): Promise<void> => ipcRenderer.invoke('crewsync:quality-snapshot-folder', id),
};
