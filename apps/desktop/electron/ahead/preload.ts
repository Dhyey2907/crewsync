// The bridge for early warnings, test runs and swapped files (see index.ts).
import {ipcRenderer} from 'electron';
import type {AheadSettings, AheadView} from './index';
import type {SwapResult} from './swap-files';
import type {TryDraft} from './tryout';

const on = <T extends unknown[]>(channel: string) => (cb: (...a: T) => void) => {
  const h = (_: unknown, ...a: unknown[]) => cb(...(a as T));
  ipcRenderer.on(channel, h);
  return () => void ipcRenderer.off(channel, h);
};

export const ahead = {
  view: (): Promise<AheadView> => ipcRenderer.invoke('crewsync:ahead-view'),
  set: (c: Partial<AheadSettings>): Promise<void> => ipcRenderer.invoke('crewsync:ahead-set', c),
  onChanged: on<[]>('crewsync:ahead-changed'),
  install: (i: {dir: string; want?: {name: string; version: string}}): Promise<{ok: boolean; error?: string; command?: string}> => ipcRenderer.invoke('crewsync:ahead-install', i),
  addSetting: (name: string, file: string): Promise<{ok: boolean; error?: string; file?: string; isHidden?: boolean}> => ipcRenderer.invoke('crewsync:ahead-add-setting', name, file),
  ignoreSetting: (name: string): Promise<void> => ipcRenderer.invoke('crewsync:ahead-ignore-setting', name),
  prepareTry: (): Promise<TryDraft> => ipcRenderer.invoke('crewsync:ahead-try-prepare'),
  sendTry: (id: string, to: string): Promise<void> => ipcRenderer.invoke('crewsync:ahead-try-send', id, to),
  answerTry: (id: string, ok: boolean): Promise<void> => ipcRenderer.invoke('crewsync:ahead-try-answer', id, ok),
  stopTry: (id: string): Promise<void> => ipcRenderer.invoke('crewsync:ahead-try-stop', id),
  swapFiles: (): Promise<{hasGit: boolean; files: string[]; left: string[]}> => ipcRenderer.invoke('crewsync:ahead-swap-files'),
  swapPlan: (to: string, paths: string[]): Promise<void> => ipcRenderer.invoke('crewsync:ahead-swap-plan', to, paths),
  swapGo: (id: string, other: string): Promise<void> => ipcRenderer.invoke('crewsync:ahead-swap-go', id, other),
  onTooBig: on<[]>('crewsync:ahead-too-big'),
  onSwapped: on<[SwapResult]>('crewsync:ahead-swapped'),
};
