// Connects the drawing board's picture, the public link and the look check to the window.
import {app, ipcMain, type BrowserWindow} from 'electron';
import {existsSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PublicLink} from './public-link';
import {lookCheck} from './look-check';
import {linkCheck} from './link-check';
import {manyVisitors} from './many-visitors';
import {pretendVisitor} from './pretend-visitor';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

export function setUpExtras(win: () => BrowserWindow | null, projectDir: () => string, homeDir: string, env: () => Record<string, string>) {
  ipcMain.handle('crewsync:drawing-keep', (_e, png: unknown) => {
    // Next to room.json, where the AI's tools look for it; the folder is kept out of Git.
    const file = join(privateDir(projectDir()), 'drawing.png');
    if (!existsSync(privateDir(projectDir()))) return;
    if (png instanceof Uint8Array && png.length < 8_000_000) writeFileSync(file, png);
    else rmSync(file, {force: true});
  });

  const link = new PublicLink(projectDir, homeDir, v => win()?.webContents.send('crewsync:public-link', v));
  ipcMain.handle('crewsync:public-link-get', () => link.get());
  ipcMain.handle('crewsync:public-link-start', (_e, url: unknown) => link.start(String(url)));
  ipcMain.handle('crewsync:public-link-stop', () => link.stop());
  app.on('will-quit', () => link.stop());

  let run = 0;
  ipcMain.handle('crewsync:look-check', (_e, url: unknown) => {
    const mine = ++run;
    return lookCheck(String(url), projectDir(), () => mine !== run).catch((e: Error) => ({ok: false as const, error: `The look check stopped: ${e.message.slice(0, 200)}`}));
  });
  ipcMain.handle('crewsync:look-check-stop', () => void run++);
  let links = 0;
  ipcMain.handle('crewsync:link-check', (_e, url: unknown) => {
    const mine = ++links;
    return linkCheck(String(url), () => mine !== links).catch((e: Error) => ({ok: false as const, error: `The link check stopped: ${e.message.slice(0, 200)}`}));
  });
  ipcMain.handle('crewsync:link-check-stop', () => void links++);
  let crowds = 0;
  ipcMain.handle('crewsync:many-visitors', (_e, url: unknown, count: unknown) => {
    const mine = ++crowds;
    return manyVisitors(String(url), Number(count), () => mine !== crowds).catch((e: Error) => ({ok: false as const, error: `The test stopped: ${e.message.slice(0, 200)}`}));
  });
  ipcMain.handle('crewsync:many-visitors-stop', () => void crowds++);
  let visits = 0;
  ipcMain.handle('crewsync:pretend-visitor', (_e, url: unknown, goal: unknown) => {
    const mine = ++visits;
    return pretendVisitor(String(url), String(goal), env(), () => mine !== visits, s => win()?.webContents.send('crewsync:pretend-step', s)).catch((e: Error) => ({ok: false as const, error: `The visit stopped: ${e.message.slice(0, 200)}`}));
  });
  ipcMain.handle('crewsync:pretend-visitor-stop', () => void visits++);
}
