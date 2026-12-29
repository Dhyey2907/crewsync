// Connects Pictures to the window: where a picture can come from, and the room's peer messages.
import {clipboard, desktopCapturer, ipcMain, screen, type BrowserWindow} from 'electron';
import {existsSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isPictureId, SHELF_LIMIT, shelfFile, type PeerPayload, type ShelfImage} from '@crewsync/shared';
import {privateFolder, privatePath} from './private-folder';
import {Pictures} from './pictures';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export function setUpPictures(win: () => BrowserWindow | null, projectDir: () => string, browser: {picture: () => Promise<Buffer | null>}) {
  const pictures = new Pictures(projectDir, (payload, to) => win()?.webContents.send('crewsync:files-send', payload as unknown as PeerPayload, to));
  ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => pictures.onPeer(from, payload));
  ipcMain.handle('crewsync:picture-get', (_e, id: string, people: string[]) => pictures.get(String(id), (Array.isArray(people) ? people : []).map(String)));
  ipcMain.handle('crewsync:picture-keep', (_e, data: ArrayBuffer) => pictures.keep(Buffer.from(data)));

  // The room's image shelf: every laptop keeps its own copy, so every AI can use them. What leaves the shelf goes.
  let shelfRun: Promise<unknown> = Promise.resolve();
  const syncShelf = async (items: ShelfImage[], people: string[]): Promise<Record<string, {src: string; path: string}>> => {
    const dir = privateFolder(projectDir(), 'shelf');
    const have: Record<string, {src: string; path: string}> = {};
    const names = new Set(['.gitignore']);
    for (const s of items) {
      const base = shelfFile(s.name, s.id);
      const got = await pictures.get(s.id, [s.by, ...people.filter(p => p !== s.by)]);
      if (!got.ok) {
        for (const e of ['png', 'jpg']) names.add(`${base}.${e}`);
        continue;
      }
      const file = `${base}.${got.path.split('.').pop()}`;
      names.add(file);
      if (!existsSync(join(dir, file))) writeFileSync(join(dir, file), Buffer.from(got.src.slice(got.src.indexOf(',') + 1), 'base64'));
      have[s.id] = {src: got.src, path: privatePath(projectDir(), 'shelf', file)};
    }
    for (const f of readdirSync(dir)) if (!names.has(f) && /-[0-9a-f]{6}\.(png|jpg)$/.test(f)) rmSync(join(dir, f), {force: true});
    return have;
  };
  ipcMain.handle('crewsync:shelf-sync', (_e, items: unknown, people: unknown) => {
    const list = (Array.isArray(items) ? items : []).filter((s): s is ShelfImage => isPictureId(s?.id) && typeof s.name === 'string' && typeof s.by === 'string').slice(0, SHELF_LIMIT);
    const next = shelfRun.then(() => syncShelf(list, (Array.isArray(people) ? people : []).map(String)));
    shelfRun = next.catch(() => {});
    return next;
  });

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
