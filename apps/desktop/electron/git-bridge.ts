// What the window may ask about Git and GitHub.
import {ipcRenderer} from 'electron';
import type {ChangelogItem} from '@crewsync/shared';
import type {ChangelogDraft, ChangelogPreview} from './changelog';
import type {GitView, PushPlan} from './git';
import type {GitSettings} from './git-ipc';

type Done = {ok: boolean; error?: string};

export const gitApi = {
  settings: (): Promise<GitSettings> => ipcRenderer.invoke('crewsync:git-settings'),
  setSettings: (change: Partial<GitSettings>): Promise<GitSettings> => ipcRenderer.invoke('crewsync:git-settings-set', change),
  view: (): Promise<GitView> => ipcRenderer.invoke('crewsync:git-view'),
  counts: (): Promise<{branch: string; changed: number; unpushed: number | null} | null> => ipcRenderer.invoke('crewsync:git-counts'),
  diff: (path: string): Promise<{patch: string; isText: boolean} | null> => ipcRenderer.invoke('crewsync:git-diff', path),
  message: (paths: string[], useAi: boolean): Promise<{text: string; byAi?: boolean; error?: string}> => ipcRenderer.invoke('crewsync:git-message', paths, useAi),
  commit: (files: Array<{path: string; stamp: string}>, message: string, sure: string[]): Promise<Done & {commit?: string}> => ipcRenderer.invoke('crewsync:git-commit', files, message, sure),
  push: (shown: PushPlan): Promise<Done> => ipcRenderer.invoke('crewsync:git-push', shown),
  changelog: {
    draft: (tasks: Array<{title: string; kind: 'task' | 'bug'}>): Promise<ChangelogDraft> => ipcRenderer.invoke('crewsync:changelog-draft', tasks),
    preview: (heading: string, items: ChangelogItem[]): Promise<ChangelogPreview> => ipcRenderer.invoke('crewsync:changelog-preview', heading, items),
    write: (heading: string, items: ChangelogItem[], basedOn: string): Promise<Done> => ipcRenderer.invoke('crewsync:changelog-write', heading, items, basedOn),
  },
};
