// Connects Pictures to the window: where a picture can come from, and the room's peer messages.
import {clipboard, desktopCapturer, ipcMain, screen, type BrowserWindow} from 'electron';
import type {PeerPayload} from '@crewsync/shared';
import {Pictures} from './pictures';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export function setUpPictures(win: () => BrowserWindow | null, projectDir: () => string, browser: {picture: () => Promise<Buffer | null>}) {
  const pictures = new Pictures(projectDir, (payload, to) => win()?.webContents.send('crewsync:files-send', payload as unknown as PeerPayload, to));
  ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => pictures.onPeer(from, payload));
  ipcMain.handle('crewsync:picture-get', (_e, id: string, people: string[]) => pictures.get(String(id), (Array.isArray(people) ? people : []).map(String)));
  ipcMain.handle('crewsync:picture-keep', (_e, data: ArrayBuffer) => pictures.keep(Buffer.from(data)));

  // Only ever on a click: the clipboard, the screen or the app shown in the Browser tab.
  ipcMain.handle('crewsync:picture-take', async (_e, from: 'clipboard' | 'app' | 'screen'): Promise<string | null> => {
    const url = (png: Buffer | null) => (png?.length ? `data:image/png;base64,${png.toString('base64')}` : null);
    if (from === 'clipboard') {
      for (const item of await clipboard.read().catch(() => [])) {
        const picture = await item.getType('image/png').catch(() => null);
        if (picture) return url(Buffer.from(await picture.arrayBuffer()));
      }
      return null;
    }
    if (from === 'app') return url(await browser.picture());
    const w = win();
    if (!w) return null;
    const display = screen.getDisplayMatching(w.getBounds());
    const size = {width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor)};
    // CrewSync steps aside, so the picture shows what is behind it.
    w.minimize();
    await wait(600);
    const all = await desktopCapturer.getSources({types: ['screen'], thumbnailSize: size}).catch(() => []);
    w.restore();
    const shot = all.find(s => s.display_id === String(display.id)) ?? all[0];
    return shot ? url(shot.thumbnail.toPNG()) : null;
  });
}
