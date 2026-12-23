import {ipcMain, type BrowserWindow} from 'electron';
import type {PeerPayload} from '@crewsync/shared';
import {AppShare} from './app-share';
import type {SharedSource} from './browser';

/** Connects AppShare to the window. Room messages use the same pipe as file sharing. */
export function setUpAppShare(
  win: () => BrowserWindow | null,
  projectDir: () => string,
  browser: {url: string | null; goShared: (s: SharedSource) => Promise<{ok: boolean; error?: string}>; close: () => void; sharedFrom: string | null},
) {
  const share: AppShare = new AppShare(
    projectDir,
    (payload, to) => win()?.webContents.send('crewsync:files-send', payload as unknown as PeerPayload, to),
    () => {
      const view = share.view();
      win()?.webContents.send('crewsync:app-share', view);
      if (browser.sharedFrom && !view.others.some(o => o.member === browser.sharedFrom)) browser.close();
    },
  );
  ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => share.onPeer(from, payload));
  ipcMain.on('crewsync:files-connected', () => share.connected());
  ipcMain.handle('crewsync:app-share-view', () => share.view());
  ipcMain.handle('crewsync:app-share-start', (_e, title: string) => (browser.url ? share.start(browser.url, String(title)) : {ok: false, error: 'Open your running app first'}));
  ipcMain.handle('crewsync:app-share-stop', () => share.stop());
  ipcMain.handle('crewsync:app-share-leave', () => share.leave());
  ipcMain.handle('crewsync:app-share-open', async (_e, member: string) => {
    const source = await share.watch(String(member)).catch(() => null);
    return source ? browser.goShared(source) : {ok: false, error: 'That app is not shared any more'};
  });
}
