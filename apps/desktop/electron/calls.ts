// Calls: which window or screen may be shown. Nothing can be captured except what was picked a moment ago.
import {desktopCapturer, ipcMain, type BrowserWindow} from 'electron';

export type ScreenSource = {id: string; name: string; picture: string};

export function setUpCalls(win: () => BrowserWindow | null) {
  let picked: {id: string; at: number} | null = null;
  ipcMain.handle('crewsync:call-sources', async (): Promise<ScreenSource[]> => {
    const all = await desktopCapturer.getSources({types: ['window', 'screen'], thumbnailSize: {width: 320, height: 200}}).catch(() => []);
    return all.filter(s => !s.thumbnail.isEmpty()).slice(0, 40).map(s => ({id: s.id, name: s.name, picture: s.thumbnail.toDataURL()}));
  });
  ipcMain.handle('crewsync:call-choose', (_e, id: unknown) => {
    const ses = win()?.webContents.session;
    if (typeof id !== 'string' || !ses) return false;
    picked = {id, at: Date.now()};
    ses.setDisplayMediaRequestHandler((_req, answer) => {
      const p = picked;
      picked = null;
      if (!p || Date.now() - p.at > 10_000) return answer({});
      void desktopCapturer.getSources({types: ['window', 'screen'], thumbnailSize: {width: 0, height: 0}}).then(
        all => {
          const source = all.find(s => s.id === p.id);
          answer(source ? {video: source} : {});
        },
        () => answer({}),
      );
    });
    return true;
  });
}
