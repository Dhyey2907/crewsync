// How CrewSync looks on this laptop: dark, light, or the same as Windows. The window's CSS follows
// nativeTheme, so setting it here is all it takes; the accent colour is the window's own business.
import {ipcMain, nativeTheme, type BrowserWindow} from 'electron';
import {SET_COLOURS} from './colour-sets';
import type {ColourSet, LaptopSettings, LaptopSettingsFile} from './laptop-settings';

/** The page colour of each look, so a new window doesn't flash the wrong one before it draws. */
let warm = true;
let set: ColourSet = 'paper';
export const windowColor = () => (set !== 'paper' ? SET_COLOURS[set].body[nativeTheme.shouldUseDarkColors ? 1 : 0] : nativeTheme.shouldUseDarkColors ? (warm ? '#262523' : '#1b1b1b') : warm ? '#FBFAF7' : '#f1f1f1');

export function setUpSettings(settings: LaptopSettingsFile, windows: () => Array<BrowserWindow | null>) {
  warm = settings.get().layout === 'new';
  const size = (w: BrowserWindow) => w.webContents.setZoomFactor(settings.get().textSize / 100);
  const sized = new WeakSet<BrowserWindow>();
  const apply = (s: LaptopSettings) => {
    set = s.theme;
    if (nativeTheme.themeSource !== s.mode) nativeTheme.themeSource = s.mode;
    for (const w of windows()) {
      if (!w || w.isDestroyed()) continue;
      w.setBackgroundColor(windowColor());
      w.webContents.send('crewsync:laptop-settings', s);
      size(w);
      if (!sized.has(w)) {
        sized.add(w);
        w.webContents.on('did-finish-load', () => size(w)); // a page that loads starts at its old size
      }
    }
  };
  apply(settings.get());
  settings.onChange(apply);
  nativeTheme.on('updated', () => {
    for (const w of windows()) if (w && !w.isDestroyed()) w.setBackgroundColor(windowColor());
  });
  ipcMain.handle('crewsync:laptop-settings-get', () => settings.get());
  ipcMain.handle('crewsync:laptop-settings-set', (_e, change: unknown) => settings.set(change));
}
