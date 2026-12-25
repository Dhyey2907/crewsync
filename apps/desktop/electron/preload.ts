// The only bridge between the window and the main process.
import {contextBridge, ipcRenderer} from 'electron';
import type {PeerPayload, Plan, TeamworkSettings} from '@crewsync/shared';
import type {FeedHow, FeedResult, LocalData} from './teamwork';
import type {ExpertResult} from './expert';
import type {FilesView} from './files';
import type {UpdateState} from './updates';
import type {ServerCard} from './dev-server';
import type {Finding, Reach} from './doctor';
import type {SplitTask} from './split';
import {outsideApi} from './outside-preload';
import {appShareApi, browserApi, chatFilesApi, picturesApi} from './preload-browser';
import {gitApi} from './git-bridge';
import {guard} from './guardrails-bridge';
import {quality} from './quality/preload';
import {ahead} from './ahead/preload';
import {crewApi} from './preload-crew';

export type CrewsyncConfig = {
  projectDir: string;
  room: {relay: string; roomId: string; sharing?: boolean; files?: boolean; aiBackup?: boolean; aiStatus?: boolean; autoWork?: boolean; autoWorkSince?: number; autoWorkLimit?: number; teamwork?: TeamworkSettings} | null;
  identity: {id: string; name: string; agent: string} | null;
  versions: {electron: string; node: string};
  platform: string;
  defaultRelay: string;
  agents: Array<{id: 'claude-code' | 'gemini-cli'; name: string; installed: boolean}>;
};

export type AppSettingsView = {updates: boolean; links: boolean; version: string; installed: boolean};

export type Result<T = Record<string, unknown>> = {ok: boolean; error?: string; data?: T};

const api = {
  ...outsideApi,
  guard,
  quality,
  ahead,
  ...crewApi,
  config: (): Promise<CrewsyncConfig> => ipcRenderer.invoke('crewsync:config'),
  /** Proves to the relay that this laptop speaks for its person. */
  memberKey: (): Promise<string | null> => ipcRenderer.invoke('crewsync:member-key'),
  setName: (name: string): Promise<Result> => ipcRenderer.invoke('crewsync:identity-set', name),
  createRoom: (relay: string, withFiles?: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:room-create', relay, withFiles),
  joinRoom: (relay: string, code: string, withFiles?: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:room-join', relay, code, withFiles),
  makeInvite: (): Promise<Result<{code: string; expiresAt: number; link?: string}>> => ipcRenderer.invoke('crewsync:room-invite'),
  leaveRoom: (): Promise<Result> => ipcRenderer.invoke('crewsync:room-leave'),
  projectFiles: (): Promise<string[]> => ipcRenderer.invoke('crewsync:project-files'),
  switchProject: (): Promise<{ok: boolean}> => ipcRenderer.invoke('crewsync:switch-project'),
  setSharing: (on: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:set-sharing', on),
  files: {
    review: (id: string): Promise<{path: string; from: string; patch: string; binary: boolean; isNew: boolean} | null> =>
      ipcRenderer.invoke('crewsync:files-review', id),
    view: (): Promise<FilesView> => ipcRenderer.invoke('crewsync:files-view'),
    enable: (on: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:files-enable', on),
    setAuto: (on: boolean) => ipcRenderer.invoke('crewsync:files-auto', on),
    bringIn: (ids: string[]): Promise<number> => ipcRenderer.invoke('crewsync:files-bring-in', ids),
    keepMine: (id: string) => ipcRenderer.invoke('crewsync:files-keep-mine', id),
    goBack: (id: string): Promise<boolean> => ipcRenderer.invoke('crewsync:files-go-back', id),
    /** A file message arrived from the room. */
    peer: (from: string, payload: PeerPayload) => ipcRenderer.send('crewsync:files-peer', from, payload),
    connected: () => ipcRenderer.send('crewsync:files-connected'),
    onSend: (cb: (payload: PeerPayload, to?: string) => void) => {
      const h = (_: unknown, payload: PeerPayload, to?: string) => cb(payload, to);
      ipcRenderer.on('crewsync:files-send', h);
      return () => ipcRenderer.off('crewsync:files-send', h);
    },
    onChanged: (cb: () => void) => {
      const h = () => cb();
      ipcRenderer.on('crewsync:files-changed', h);
      return () => ipcRenderer.off('crewsync:files-changed', h);
    },
    onActivity: (cb: (text: string) => void) => {
      const h = (_: unknown, text: string) => cb(text);
      ipcRenderer.on('crewsync:files-activity', h);
      return () => ipcRenderer.off('crewsync:files-activity', h);
    },
  },
  focusWindow: () => ipcRenderer.send('crewsync:focus-window'),
  askAi: (question: string): Promise<{ok: boolean; text?: string; error?: string}> => ipcRenderer.invoke('crewsync:ask-ai', question),
  /** `about`: what each AI finished here before. */
  splitWork: (goal: string, about: string): Promise<{ok: boolean; tasks?: SplitTask[]; error?: string}> => ipcRenderer.invoke('crewsync:split-work', goal, about),
  kickoff: (about: string): Promise<{ok: boolean; plan?: Plan; error?: string}> => ipcRenderer.invoke('crewsync:kickoff', about),
  setAiBackup: (on: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:set-ai-backup', on),
  setAutoWork: (on: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:set-auto-work', on),
  setAutoWorkLimit: (dollars: number): Promise<Result> => ipcRenderer.invoke('crewsync:set-auto-work-limit', dollars),
  setAiStatus: (on: boolean): Promise<Result> => ipcRenderer.invoke('crewsync:set-ai-status', on),
  feedAi: (id: string, text: string, how?: FeedHow): Promise<FeedResult> => ipcRenderer.invoke('crewsync:ai-feed', id, text, how),
  teamwork: {
    set: (change: TeamworkSettings): Promise<Result> => ipcRenderer.invoke('crewsync:teamwork-set', change),
    insertPrompt: (id: string, text: string): Promise<Result> => ipcRenderer.invoke('crewsync:prompt-insert', id, text),
    answer: (q: {question: string; asker: string; me: string; room: string; model?: string; budget: number}): Promise<ExpertResult> =>
      ipcRenderer.invoke('crewsync:expert-answer', q),
    data: (): Promise<LocalData> => ipcRenderer.invoke('crewsync:teamwork-data'),
    save: (change: Partial<LocalData>) => ipcRenderer.send('crewsync:teamwork-save', change),
  },
  startPreview: (id: string, how?: {script?: string; openIn?: 'crew' | 'browser' | 'none'}): Promise<{ok: boolean; command?: string; error?: string}> => ipcRenderer.invoke('crewsync:preview-start', id, how),
  /** Has its script ended, and was that this person's own Ctrl+C? */
  previewState: (id: string): Promise<{isIdle: boolean; byHand: boolean; isClash: boolean; clash: number | null}> => ipcRenderer.invoke('crewsync:preview-state', id),
  servers: (): Promise<ServerCard[]> => ipcRenderer.invoke('crewsync:servers'),
  startServer: (terminal: string): Promise<{ok: boolean; isEarly?: boolean; error?: string}> => ipcRenderer.invoke('crewsync:server-start', terminal),
  portUser: (id: string, port: number): Promise<{name: string} | null> => ipcRenderer.invoke('crewsync:port-user', id, port),
  serverPort: (id: string, taken: number | null): Promise<number | null> => ipcRenderer.invoke('crewsync:server-port', id, taken),
  onServerUrl: (cb: (terminal: string, url: string) => void) => {
    const l = (_e: unknown, terminal: string, url: string) => cb(terminal, url);
    ipcRenderer.on('crewsync:server-url', l);
    return () => void ipcRenderer.removeListener('crewsync:server-url', l);
  },
  devScripts: (): Promise<{scripts: string[]; usual: string | null; isInstalled: boolean}> => ipcRenderer.invoke('crewsync:dev-scripts'),
  appSettings: (): Promise<AppSettingsView> => ipcRenderer.invoke('crewsync:app-settings'),
  setAppSettings: (change: {updates?: boolean; links?: boolean}): Promise<void> => ipcRenderer.invoke('crewsync:app-settings-set', change),
  updates: {
    view: (): Promise<UpdateState> => ipcRenderer.invoke('crewsync:update-view'),
    check: (): Promise<void> => ipcRenderer.invoke('crewsync:update-check'),
    install: (): Promise<boolean> => ipcRenderer.invoke('crewsync:update-install'),
    onChanged: (cb: (v: UpdateState) => void) => {
      const h = (_: unknown, v: UpdateState) => cb(v);
      ipcRenderer.on('crewsync:update', h);
      return () => ipcRenderer.off('crewsync:update', h);
    },
  },
  link: {
    pending: (): Promise<{code: string; relay: string} | null> => ipcRenderer.invoke('crewsync:link-pending'),
    done: () => ipcRenderer.send('crewsync:link-done'),
    onLink: (cb: (l: {code: string; relay: string}) => void) => {
      const h = (_: unknown, l: {code: string; relay: string}) => cb(l);
      ipcRenderer.on('crewsync:link', h);
      return () => ipcRenderer.off('crewsync:link', h);
    },
  },
  browser: browserApi,
  appShare: appShareApi,
  pictures: picturesApi,
  chatFiles: chatFilesApi,
  git: gitApi,
  onPreviewUrl: (cb: (url: string) => void) => {
    const h = (_: unknown, url: string) => cb(url);
    ipcRenderer.on('crewsync:preview-url', h);
    return () => ipcRenderer.off('crewsync:preview-url', h);
  },
  startAi: (id: string, agent: string): Promise<{ok: boolean; command?: string; error?: string}> =>
    ipcRenderer.invoke('crewsync:ai-start', id, agent),
  /** What an AI started from CrewSync is told about it. Null: nothing. */
  keepStarter: (text: string | null): Promise<void> => ipcRenderer.invoke('crewsync:starter', text),
  doctor: (): Promise<Finding[]> => ipcRenderer.invoke('crewsync:doctor'),
  reach: (relay: string | null): Promise<Reach> => ipcRenderer.invoke('crewsync:reach', relay),
  pty: {
    spawn: (id: string, cols: number, rows: number): Promise<{ok: boolean; shell?: string; error?: string}> =>
      ipcRenderer.invoke('crewsync:pty-spawn', id, cols, rows),
    write: (id: string, data: string) => ipcRenderer.send('crewsync:pty-write', id, data),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.send('crewsync:pty-resize', id, cols, rows),
    kill: (id: string) => ipcRenderer.send('crewsync:pty-kill', id),
    onData: (cb: (id: string, data: string) => void) => {
      const h = (_: unknown, id: string, data: string) => cb(id, data);
      ipcRenderer.on('crewsync:pty-data', h);
      return () => ipcRenderer.off('crewsync:pty-data', h);
    },
    onExit: (cb: (id: string, code: number) => void) => {
      const h = (_: unknown, id: string, code: number) => cb(id, code);
      ipcRenderer.on('crewsync:pty-exit', h);
      return () => ipcRenderer.off('crewsync:pty-exit', h);
    },
  },
};

export type CrewsyncApi = typeof api;
contextBridge.exposeInMainWorld('crewsync', api);
