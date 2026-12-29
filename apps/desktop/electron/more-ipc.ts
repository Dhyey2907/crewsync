// What the AI's hooks and tools leave in .crewsync for the window: how close the plan limit is, and things to wait for.
import {app, ipcMain, type BrowserWindow} from 'electron';
import {existsSync, readFileSync, renameSync, rmSync, unwatchFile, watchFile, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {readLimits, readWatches} from './left-notes';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

/** A settings file that adds the limit meter to Claude Code's status line; the person's own line still shows. */
export function limitSettings(home: string, pluginDir: string): string {
  const file = join(home, 'claude-limit.json');
  const script = join(pluginDir, 'hooks', 'limit.mjs').replace(/\\/g, '/');
  const text = JSON.stringify({statusLine: {type: 'command', command: `node "${script}"`, padding: 0}});
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
  return file;
}

export function setUpMore(win: () => BrowserWindow | null, root: string) {
  const limits = join(privateDir(root), 'limit.json');
  const watches = join(privateDir(root), 'watch.jsonl');
  const started = Date.now();
  const now = () => (existsSync(limits) ? readLimits(readFileSync(limits, 'utf8')) : null);
  ipcMain.handle('crewsync:limits', now);
  const onLimits = () => win()?.webContents.send('crewsync:limits-changed', now());
  const onWatch = () => {
    try {
      // Moved away first, so a line the AI adds right now is not lost.
      renameSync(watches, `${watches}.taken`);
      const all = readWatches(readFileSync(`${watches}.taken`, 'utf8'), started);
      rmSync(`${watches}.taken`, {force: true});
      if (all.length) win()?.webContents.send('crewsync:watch-asked', all);
    } catch {
      // nothing there
    }
  };
  watchFile(limits, {interval: 1500}, onLimits);
  watchFile(watches, {interval: 700}, onWatch);
  app.on('before-quit', () => (unwatchFile(limits, onLimits), unwatchFile(watches, onWatch)));
}
