// Connects ChatFiles to the window: choosing or dropping a file, getting one, and saving it where the person says.
import {app, dialog, ipcMain, shell, type BrowserWindow} from 'electron';
import {execFile} from 'node:child_process';
import {basename, dirname, isAbsolute, join, relative, sep} from 'node:path';
import {cleanFileName, isChatFileRef, type PeerPayload} from '@crewsync/shared';
import {ChatFiles, type Got, type Offered} from './chat-files';
import {Rules} from './project-ipc';

/** Does Git leave this file out, in whatever project it is in? */
const gitIgnores = (file: string) =>
  new Promise<boolean>(resolve => {
    execFile('git', ['check-ignore', '-q', '--', basename(file)], {cwd: dirname(file), timeout: 5000, windowsHide: true}, e => resolve(!e)); // it answers 0 only for an ignored file
  });

export function setUpChatFiles(win: () => BrowserWindow | null, projectDir: () => string, isOn: () => boolean) {
  const ignores = async (file: string) => {
    // A project without Git can still have a .gitignore.
    const rel = relative(projectDir(), file);
    if (!rel.startsWith('..') && !isAbsolute(rel) && !new Rules(projectDir()).allows(rel.split(sep).join('/'))) return true;
    return gitIgnores(file);
  };
  const files = new ChatFiles(
    projectDir,
    (payload, to) => win()?.webContents.send('crewsync:files-send', payload as unknown as PeerPayload, to),
    ignores,
    (id, part) => win()?.webContents.send('crewsync:chat-file-progress', id, part),
  );
  const off = {ok: false as const, error: 'Sending files is switched off in App settings'};
  ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => {
    try {
      if (isOn()) files.onPeer(from, payload);
    } catch (e) {
      console.error('chat file:', (e as Error).message);
    }
  });
  const offer = async (paths: string[]): Promise<Offered[]> => {
    const out: Offered[] = [];
    for (const p of paths.slice(0, 10)) out.push(await files.offer(p).catch(e => ({ok: false as const, error: `Could not read it: ${(e as Error).message}`})));
    return out;
  };
  ipcMain.handle('crewsync:chat-file-choose', async (): Promise<Offered[]> => {
    if (!isOn()) return [off];
    const r = await dialog.showOpenDialog(win()!, {title: 'Send files to the chat', properties: ['openFile', 'multiSelections']});
    return r.canceled ? [] : offer(r.filePaths);
  });
  // The paths come from the preload, which reads them off files the person dropped; the page can not name one itself.
  ipcMain.handle('crewsync:chat-file-dropped', (_e, paths: unknown) => (isOn() ? offer(Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string' && isAbsolute(p)) : []) : [off]));
  ipcMain.handle('crewsync:chat-file-has', (_e, id: unknown) => files.has(String(id)));
  ipcMain.handle('crewsync:chat-file-get', (_e, ref: unknown, people: unknown): Promise<Got> | Got => (isOn() ? files.get(ref, Array.isArray(people) ? people.map(String) : []) : off));
  ipcMain.handle('crewsync:chat-file-save', async (_e, ref: unknown): Promise<{ok: boolean; error?: string; path?: string}> => {
    if (!isChatFileRef(ref) || !files.has(ref.id)) return {ok: false, error: 'That file is not on this laptop'};
    const r = await dialog.showSaveDialog(win()!, {title: 'Save the file', defaultPath: join(app.getPath('downloads'), cleanFileName(ref.name))});
    if (r.canceled || !r.filePath) return {ok: false};
    try {
      files.saveTo(ref.id, r.filePath);
      saved.add(r.filePath);
      return {ok: true, path: r.filePath};
    } catch (e) {
      return {ok: false, error: `Could not save it: ${(e as Error).message}`};
    }
  });
  const saved = new Set<string>();
  ipcMain.handle('crewsync:chat-file-show', (_e, path: unknown) => {
    if (typeof path === 'string' && saved.has(path)) shell.showItemInFolder(path);
  });
}
