// The window's way to GitHub. With the switch off, nothing here talks to GitHub.
import {ipcMain, shell} from 'electron';
import {isIssueNumber, isRepoName} from '@crewsync/shared';
import type {Git} from './git';
import {GitHub, type ClosePost, type GitHubView, type PullPost} from './github';

type Done = {ok: boolean; error?: string; number?: number};

export function registerGitHub(o: {
  git: () => Git;
  isOn: () => boolean;
  repo: () => string;
  write: (f: () => Promise<Done>) => Promise<Done>;
}) {
  const hub = () => new GitHub(o.git());
  const off = {ok: false, error: 'GitHub is switched off in Sharing and settings.'};
  let looking: {repo: string; view: Promise<GitHubView>} | null = null;
  ipcMain.handle('crewsync:github-view', () => {
    if (!o.isOn()) return null;
    const repo = o.repo();
    if (looking?.repo !== repo) {
      const mine = {repo, view: hub().view(repo).finally(() => looking === mine && (looking = null))};
      looking = mine;
    }
    return looking!.view;
  });
  ipcMain.handle('crewsync:github-still-open', (_e, repo: string, numbers: number[]) => (o.isOn() && Array.isArray(numbers) ? hub().stillOpen(String(repo), numbers) : []));
  ipcMain.handle('crewsync:github-draft-pull', (_e, repo: string) => (o.isOn() ? hub().draftPull(String(repo)) : off));
  ipcMain.handle('crewsync:github-close-issue', (_e, p: ClosePost) => (o.isOn() ? o.write(() => hub().closeIssue(p)) : off));
  ipcMain.handle('crewsync:github-open-pull', (_e, p: PullPost) => (o.isOn() ? o.write(() => hub().openPull(p)) : off));
  // Only ever an address made here from a checked name and number, never one that came from an issue.
  ipcMain.handle('crewsync:github-show', (_e, repo: unknown, kind: unknown, number: unknown) => {
    if (isRepoName(repo) && isIssueNumber(number)) void shell.openExternal(`https://github.com/${repo}/${kind === 'pull' ? 'pull' : 'issues'}/${number}`);
  });
}
