// Small things for looking after the app and the laptop: links, staying awake, problem reports, settings copies.
import {app, dialog, ipcMain, powerSaveBlocker, shell, type BrowserWindow} from 'electron';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {LinkPreviews} from './link-preview';
import type {LaptopSettingsFile} from './laptop-settings';
import type {Activity} from './awake';
import {settingsCopy, settingsFromCopy, type SettingsFound} from './settings-copy';
import {Problems} from './problems';

const ISSUES = 'https://github.com/Dhyey2907/crewsync/issues/new';

/** After an update, but not for someone new: they get the tour. */
export const showNews = (s: {whatsNew: boolean; tour: boolean}, isFresh: boolean) => s.whatsNew && !isFresh && !s.tour;

export function setUpCare(o: {win: () => BrowserWindow | null; settings: LaptopSettingsFile; projectDir: () => string; isLowPower: () => boolean; activity: Activity; settingsPath: string}) {
  // ---- links in chat ----
  const openPage = (url: string) => {
    if (!process.env.CREWSYNC_NO_OPEN) void shell.openExternal(url);
  };
  const links = new LinkPreviews();
  ipcMain.handle('crewsync:link-preview', (_e, url: unknown) => (o.settings.get().linkPreviews ? links.of(url) : null));
  ipcMain.handle('crewsync:link-open', (_e, url: unknown) => {
    try {
      const u = new URL(String(url));
      if (u.protocol === 'https:' || u.protocol === 'http:') openPage(u.href);
    } catch {
      // not an address
    }
  });

  // ---- staying awake while the AI works ----
  let blocker: number | null = null;
  const awake = () => {
    const should = o.activity.isBusy(Date.now()) && o.settings.get().keepAwake && !o.isLowPower();
    if (should === (blocker !== null)) return;
    if (should) blocker = powerSaveBlocker.start('prevent-app-suspension');
    else {
      powerSaveBlocker.stop(blocker!);
      blocker = null;
    }
    o.win()?.webContents.send('crewsync:awake', blocker !== null);
  };
  ipcMain.handle('crewsync:is-awake', () => blocker !== null);
  o.settings.onChange(awake);
  setInterval(awake, 5000).unref();

  // ---- what is new ----
  const isFresh = !existsSync(o.settingsPath);
  ipcMain.handle('crewsync:whats-new', () => {
    const s = o.settings.get();
    const version = app.getVersion();
    if (s.seenVersion === version || process.env.CREWSYNC_NO_TOUR) return null;
    o.settings.set({seenVersion: version});
    return showNews(s, isFresh) ? version : null;
  });

  // ---- problem reports ----
  const problems = new Problems({home: homedir(), project: o.projectDir});
  process.on('uncaughtExceptionMonitor', e => problems.add('app', e.stack ?? String(e)));
  process.on('unhandledRejection', e => {
    problems.add('app', e instanceof Error ? (e.stack ?? e.message) : String(e));
    console.error('unhandled:', e);
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.on('render-process-gone', (_x, d) => problems.add('window', `The window stopped: ${d.reason}`));
  });
  ipcMain.on('crewsync:problem', (_e, text: unknown) => typeof text === 'string' && problems.add('window', text.slice(0, 4000)));
  ipcMain.handle('crewsync:problem-report', () => problems.report({version: app.getVersion(), layout: o.settings.get().layout}));
  ipcMain.handle('crewsync:problem-page', () => openPage(ISSUES)); // nothing about the problem is in the address

  // ---- a copy of the settings ----
  ipcMain.handle('crewsync:settings-save', async (_e, prefs: unknown): Promise<{ok: boolean; error?: string; file?: string}> => {
    const r = await dialog.showSaveDialog(o.win()!, {title: 'Save your settings', defaultPath: join(app.getPath('documents'), 'CrewSync settings.json'), filters: [{name: 'Settings', extensions: ['json']}]});
    if (r.canceled || !r.filePath) return {ok: false};
    try {
      writeFileSync(r.filePath, settingsCopy(o.settings.get(), prefs, app.getVersion()));
      return {ok: true, file: r.filePath};
    } catch (e) {
      return {ok: false, error: `Could not save them: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:settings-open', async (): Promise<SettingsFound | {ok: false; error?: string}> => {
    const r = await dialog.showOpenDialog(o.win()!, {title: 'Bring back your settings', filters: [{name: 'Settings', extensions: ['json']}], properties: ['openFile']});
    if (r.canceled || !r.filePaths[0]) return {ok: false as const};
    try {
      if (statSync(r.filePaths[0]).size > 200_000) return {ok: false as const, error: 'That is not a CrewSync settings file'};
      return settingsFromCopy(readFileSync(r.filePaths[0], 'utf8'), o.settings.get());
    } catch (e) {
      return {ok: false as const, error: `Could not read it: ${(e as Error).message}`};
    }
  });
}
