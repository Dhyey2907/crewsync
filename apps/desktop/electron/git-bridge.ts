// What the window may ask about Git and GitHub.
import {ipcRenderer} from 'electron';
import type {ChangelogItem} from '@crewsync/shared';
import type {ChangelogDraft, ChangelogPreview} from './changelog';
import type {GitView, PushPlan} from './git';
import type {GitSettings} from './git-ipc';
import type {ClosePost, GitHubView, PullDraft, PullPost} from './github';

type Done = {ok: boolean; error?: string};

export const gitApi = {
  settings: (): Promise<GitSettings> => ipcRenderer.invoke('crewsync:git-settings'),
  setSettings: (change: Partial<GitSettings>): Promise<GitSettings> => ipcRenderer.invoke('crewsync:git-settings-set', change),
  view: (): Promise<GitView> => ipcRenderer.invoke('crewsync:git-view'),
  init: (): Promise<Done> => ipcRenderer.invoke('crewsync:git-init'),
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
  github: {
    view: (): Promise<GitHubView | null> => ipcRenderer.invoke('crewsync:github-view'),
    stillOpen: (repo: string, numbers: number[]): Promise<number[]> => ipcRenderer.invoke('crewsync:github-still-open', repo, numbers),
    draftPull: (repo: string): Promise<Done & {draft?: PullDraft}> => ipcRenderer.invoke('crewsync:github-draft-pull', repo),
    closeIssue: (p: ClosePost): Promise<Done & {number?: number}> => ipcRenderer.invoke('crewsync:github-close-issue', p),
    openPull: (p: PullPost): Promise<Done & {number?: number}> => ipcRenderer.invoke('crewsync:github-open-pull', p),
    show: (repo: string, kind: 'issue' | 'pull', number: number): Promise<void> => ipcRenderer.invoke('crewsync:github-show', repo, kind, number),
  },
};
