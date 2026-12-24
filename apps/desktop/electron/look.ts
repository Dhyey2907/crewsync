// How CrewSync looks on this laptop: dark, light, or the same as Windows. The window's CSS follows
// nativeTheme, so setting it here is all it takes; the accent colour is the window's own business.
import {ipcMain, nativeTheme, type BrowserWindow} from 'electron';
import type {LaptopSettings, LaptopSettingsFile} from './laptop-settings';

/** The page colour of each look, so a new window doesn't flash the wrong one before it draws. */
let warm = true;
export const windowColor = () => (nativeTheme.shouldUseDarkColors ? (warm ? '#262523' : '#1b1b1b') : warm ? '#FBFAF7' : '#f1f1f1');

export function setUpSettings(settings: LaptopSettingsFile, windows: () => Array<BrowserWindow | null>) {
  warm = settings.get().layout === 'new';
  const apply = (s: LaptopSettings) => {
    if (nativeTheme.themeSource !== s.mode) nativeTheme.themeSource = s.mode;
    for (const w of windows()) {
      if (!w || w.isDestroyed()) continue;
      w.setBackgroundColor(windowColor());
      w.webContents.send('crewsync:laptop-settings', s);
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
