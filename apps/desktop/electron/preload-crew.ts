// The part of the bridge for looks, tray, replay, several projects, the editor and pair mode.
import {ipcRenderer} from 'electron';
import type {CursorMessage} from '@crewsync/shared';
import type {Draft, Opened, Saved} from './editor';
import type {LaptopSettings} from './laptop-settings';
import type {PairView} from './pair';
import type {Version} from './history';
import type {Answer, HistoryView, OldVersion, ProjectsPage} from './project-ipc';
import type {ProjectsView} from './projects';
import type {Recording, Replay} from './replay';
import type {ReplayView, RoomNow} from './replay-talk';
import type {Summary} from './summary';
import type {TrayProject} from './tray';

export const listen = <A extends unknown[]>(channel: string) => (cb: (...args: A) => void) => {
  const h = (_: unknown, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.off(channel, h);
  };
};

// A project opened for the first time next to another starts with the same small choices.
const first = ipcRenderer.sendSync('crewsync:first-choices') as Record<string, string> | null;
for (const [k, v] of Object.entries(first ?? {})) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);

export const crewApi = {
  projects: {
    view: (): Promise<ProjectsView> => ipcRenderer.invoke('crewsync:projects'),
    onChanged: listen<[ProjectsView]>('crewsync:projects-changed'),
    /** Bring an open project forward, or open one next to this one. No folder: the person picks one. */
    open: (dir?: string): Promise<{ok: boolean}> => ipcRenderer.invoke('crewsync:switch-project', dir ?? null),
    page: (): Promise<ProjectsPage> => ipcRenderer.invoke('crewsync:projects-page'),
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke('crewsync:projects-folder-pick'),
    setFolder: (dir: string): Promise<Answer> => ipcRenderer.invoke('crewsync:projects-folder-set', dir),
    /** A new folder with this name, opened. With an invite it is in that room from the start. */
    make: (name: string, invite?: {relay: string; code: string}): Promise<Answer> => ipcRenderer.invoke('crewsync:project-new', name, invite),
  },
  /** Older versions of files, and copies outside the project. */
  saved: {
    history: (): Promise<HistoryView> => ipcRenderer.invoke('crewsync:history'),
    onChanged: listen<[]>('crewsync:history-changed'),
    versions: (path: string): Promise<Version[]> => ipcRenderer.invoke('crewsync:history-versions', path),
    read: (path: string, hash: string): Promise<OldVersion | null> => ipcRenderer.invoke('crewsync:history-read', path, hash),
    restore: (path: string, hash: string): Promise<Answer> => ipcRenderer.invoke('crewsync:history-restore', path, hash),
    clear: (): Promise<void> => ipcRenderer.invoke('crewsync:history-clear'),
    copy: (path: string): Promise<Answer & {file?: string}> => ipcRenderer.invoke('crewsync:save-copy', path),
    zip: (): Promise<Answer & {file?: string; count?: number}> => ipcRenderer.invoke('crewsync:save-zip'),
  },
  onPromptCopied: listen<[string]>('crewsync:prompt-copied'),
  terminalIsIdle: (id: string): Promise<boolean> => ipcRenderer.invoke('crewsync:pty-idle', id),
  laptop: {
    get: (): Promise<LaptopSettings> => ipcRenderer.invoke('crewsync:laptop-settings-get'),
    set: (change: Partial<LaptopSettings>): Promise<LaptopSettings> => ipcRenderer.invoke('crewsync:laptop-settings-set', change),
    onChanged: listen<[LaptopSettings]>('crewsync:laptop-settings'),
  },
  /** Who is in the room now, for the parts that live in the main process. */
  crewNow: (room: RoomNow) => ipcRenderer.send('crewsync:crew-now', room),
  editor: {
    open: (path: string): Promise<Opened> => ipcRenderer.invoke('crewsync:editor-open', path),
    changed: (path: string, hash: string): Promise<{text: string; hash: string} | 'gone' | 'other' | null> => ipcRenderer.invoke('crewsync:editor-changed', path, hash),
    save: (path: string, text: string, hash: string, over?: string): Promise<Saved> => ipcRenderer.invoke('crewsync:editor-save', path, text, hash, over),
    keepDraft: (path: string, draft: Draft | null) => ipcRenderer.send('crewsync:editor-draft', path, draft),
    cursor: (m: CursorMessage) => ipcRenderer.send('crewsync:cursor', m),
    onCursor: listen<[string, CursorMessage]>('crewsync:cursor-from'),
  },
  pair: {
    view: (): Promise<PairView> => ipcRenderer.invoke('crewsync:pair-view-get'),
    onView: listen<[PairView]>('crewsync:pair-view'),
    ask: (id: string) => ipcRenderer.send('crewsync:pair-ask', id),
    allow: (number: string, minutes: number): Promise<boolean> => ipcRenderer.invoke('crewsync:pair-allow', number, minutes),
    refuse: () => ipcRenderer.send('crewsync:pair-refuse'),
    type: (data: string) => ipcRenderer.send('crewsync:pair-type', data),
    stop: () => ipcRenderer.send('crewsync:pair-stop'),
    dismiss: () => ipcRenderer.send('crewsync:pair-dismiss'),
  },
  replay: {
    term: (from: string, name: string, data: string | null) => ipcRenderer.send('crewsync:replay-term', from, name, data),
    view: (): Promise<ReplayView> => ipcRenderer.invoke('crewsync:replay-view-get'),
    onView: listen<[ReplayView]>('crewsync:replay-view'),
    decide: (id: string, allow: boolean) => ipcRenderer.send('crewsync:replay-decide', id, allow),
    list: (): Promise<Recording[]> => ipcRenderer.invoke('crewsync:replay-list'),
    read: (id: string): Promise<Replay | null> => ipcRenderer.invoke('crewsync:replay-read', id),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('crewsync:replay-remove', id),
    onChanged: listen<[]>('crewsync:replay-changed'),
  },
  tray: {
    /** What this project looks like in a few lines, for the tray and the small crew window. */
    summary: (s: Summary) => ipcRenderer.send('crewsync:summary', s),
    view: (): Promise<TrayProject[]> => ipcRenderer.invoke('crewsync:mini-view'),
    onMini: listen<[TrayProject[]]>('crewsync:mini-changed'),
    open: (key: string) => ipcRenderer.send('crewsync:mini-open', key),
    away: () => ipcRenderer.send('crewsync:mini-away'),
    height: (h: number) => ipcRenderer.send('crewsync:mini-height', h),
    lookingNow: (): Promise<boolean> => ipcRenderer.invoke('crewsync:looking-now'),
    onLooking: listen<[boolean]>('crewsync:looking'),
    onCloseAsked: listen<[]>('crewsync:close-asked'),
    close: (choice: 'tray' | 'quit', remember: boolean): Promise<void> => ipcRenderer.invoke('crewsync:close-choice', choice, remember),
  },
};
