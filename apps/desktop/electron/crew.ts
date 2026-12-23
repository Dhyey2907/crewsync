// Sets up the tray, the small crew window and what they show, so main.ts only needs a few lines.
import {ipcMain, type BrowserWindow} from 'electron';
import {basename} from 'node:path';
import type {LaptopSettingsFile} from './laptop-settings';
import {setUpSettings} from './look';
import {cleanSummary, emptySummary} from './summary';
import {CrewTray} from './tray';

type Options = {
  win: () => BrowserWindow | null;
  settings: LaptopSettingsFile;
  projectDir: () => string;
  load: (w: BrowserWindow, hash: string) => void;
  preload: string;
};

export class Crew {
  readonly tray: CrewTray;
  private summary;

  constructor(o: Options) {
    this.summary = emptySummary(basename(o.projectDir()));
    this.tray = new CrewTray({
      ...o,
      projects: () => [{key: 'this', here: true, visible: this.tray.isVisible(), summary: this.summary}],
      owner: () => true,
      open: () => this.tray.show(),
      quitAll: () => this.tray.quitThis(),
      visibility: () => undefined,
    });
    ipcMain.on('crewsync:summary', (e, raw: unknown) => {
      const s = cleanSummary(raw);
      if (!s || e.sender !== o.win()?.webContents) return;
      this.summary = s;
      this.tray.refresh();
    });
    setUpSettings(o.settings, () => [o.win(), this.tray.miniWindow()]);
    o.settings.watch();
  }
}
