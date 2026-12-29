// The window's way to Git and GitHub. One place for the switches, so a feature that is off does nothing here either.
import {ipcMain} from 'electron';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {askForMessage, plainMessage} from './commit-message';
import {Changelog, cleanItems} from './changelog';
import {registerGitHub} from './github-ipc';
import {Git, type GitView, type PushPlan} from './git';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

export type GitSettings = {
  commit: boolean; // commit and push from CrewSync
  aiMessages: boolean; // your AI writes the message when you ask (uses your AI plan)
  shareStatus: boolean; // your branch and counts on your card
  changelog: boolean; // the changelog writer
  github: boolean; // issues and pull requests, through your own gh login
  repo: string; // which one, when the project has more than one on GitHub
};
const DEFAULTS: GitSettings = {commit: true, aiMessages: false, shareStatus: false, changelog: true, github: false, repo: ''};

export function registerGit(o: {projectDir: () => string; aiEnv: () => Record<string, string>}) {
  const file = () => join(privateDir(o.projectDir()), 'git.json');
  const settings = (): GitSettings => {
    try {
      return existsSync(file()) ? {...DEFAULTS, ...(JSON.parse(readFileSync(file(), 'utf8')) as Partial<GitSettings>)} : DEFAULTS;
    } catch {
      return DEFAULTS;
    }
  };
  let git: Git | null = null;
  const repo = () => (git ??= new Git(o.projectDir()));
  // One commit or push at a time, and never two looks on top of each other.
  let writing = false;
  const write = async <T extends {ok: boolean; error?: string}>(f: () => Promise<T>) => {
    if (writing) return {ok: false, error: 'Still busy with the last one.'};
    writing = true;
    try {
      return await f();
    } catch (e) {
      return {ok: false, error: `That didn't work: ${(e as Error).message}`};
    } finally {
      writing = false;
    }
  };
  let looking: Promise<GitView> | null = null;
  const off = {ok: false, error: 'This is switched off in App settings.'};

  ipcMain.handle('crewsync:git-settings', () => settings());
  ipcMain.handle('crewsync:git-settings-set', (_e, change: Partial<GitSettings>) => {
    const next = settings();
    const copy = {...next};
    for (const k of Object.keys(DEFAULTS) as Array<keyof GitSettings>) if (typeof change?.[k] === typeof DEFAULTS[k]) Object.assign(copy, {[k]: change[k]});
    mkdirSync(privateDir(o.projectDir()), {recursive: true});
    writeFileSync(file(), JSON.stringify(copy, null, 2));
    return copy;
  });

  ipcMain.handle('crewsync:git-view', () => (looking ??= repo().view().finally(() => (looking = null))));
  ipcMain.handle('crewsync:git-init', () => (settings().commit ? write(() => repo().init()) : off));
  ipcMain.handle('crewsync:git-counts', async () => {
    const v = await repo().view(true);
    return v.state === 'ok' ? {branch: v.branch, changed: v.files.filter(f => !f.refuse || f.kind === 'conflict').length + v.more, unpushed: v.unpushed} : null;
  });
  ipcMain.handle('crewsync:git-diff', (_e, path: string) => repo().diff(String(path)));
  ipcMain.handle('crewsync:git-message', async (_e, paths: string[], useAi: boolean) => {
    const m = await repo().forMessage(Array.isArray(paths) ? paths.map(String) : []);
    const plain = plainMessage(m.files);
    if (!m.files.length) return {text: '', error: 'Tick at least one file first.'};
    if (!useAi || !settings().aiMessages) return {text: plain};
    const parts = (process.env.CREWSYNC_AI_ARGS ?? '').split(' ').filter(Boolean);
    const extra = parts.filter((a, i) => a !== '--permission-mode' && parts[i - 1] !== '--permission-mode');
    const r = await askForMessage({cwd: o.projectDir(), env: o.aiEnv(), diff: m.diff, recent: m.recent, extra});
    return r.ok ? {text: r.text!, byAi: true} : {text: plain, error: r.error};
  });
  ipcMain.handle('crewsync:git-commit', (_e, files: Array<{path: string; stamp: string}>, message: string, sure: string[]) =>
    settings().commit ? write(() => repo().commit(files, String(message), sure)) : off,
  );
  const log = () => new Changelog(o.projectDir());
  ipcMain.handle('crewsync:changelog-draft', async (_e, tasks: Array<{title: string; kind: 'task' | 'bug'}>) => log().draft(tasks, await repo().commitsSince(log().name())));
  ipcMain.handle('crewsync:changelog-preview', (_e, heading: string, items: unknown) => log().preview(String(heading), cleanItems(items)));
  ipcMain.handle('crewsync:changelog-write', (_e, heading: string, items: unknown, basedOn: string) =>
    settings().changelog ? write(async () => log().write(String(heading), cleanItems(items), basedOn)) : off,
  );
  ipcMain.handle('crewsync:git-push', (_e, shown: PushPlan) => (settings().commit ? write(() => repo().push(shown)) : off));
  registerGitHub({git: repo, isOn: () => settings().github, repo: () => settings().repo, write});
}
