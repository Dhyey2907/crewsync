// The tray icon, what the close button does, and the small always-on-top crew window.
//
// Closing the window used to quit, which stops a working AI. Now the person picks (once, or every time):
// keep running in the tray, or quit. "Quit CrewSync" is always in the tray menu.
import {app, BrowserWindow, ipcMain, Menu, screen, Tray} from 'electron';
import type {LaptopSettingsFile} from './laptop-settings';
import {windowColor} from './look';
import {trayIcon} from './tray-icon';
import type {Summary} from './summary';

/** One open project as the tray and the small window show it. `here` is this window's own project. */
export type TrayProject = {key: string; here: boolean; visible: boolean; summary: Summary};

type Options = {
  win: () => BrowserWindow | null;
  settings: LaptopSettingsFile;
  load: (w: BrowserWindow, hash: string) => void;
  preload: string;
  /** Every open project, this one first. */
  projects: () => TrayProject[];
  /** Is it this window's job to show the one tray icon? */
  owner: () => boolean;
  open: (key: string) => void;
  quitAll: () => void;
  /** This window was shown, hidden or minimised. */
  visibility: () => void;
};

const MINI_WIDTH = 320;

export class CrewTray {
  private tray: Tray | null = null;
  private mini: BrowserWindow | null = null;
  private quitting = false;
  /** Put away by hand: stays away until CrewSync is opened again. */
  private putAway = false;
  private miniHeight = 200;
  private lastIcon: boolean | null = null;
  private stop: {label: string; click: () => void} | null = null;

  constructor(private o: Options) {
    app.on('before-quit', () => (this.quitting = true));
    ipcMain.handle('crewsync:close-choice', (_e, choice: string, remember: boolean) => {
      if (choice !== 'tray' && choice !== 'quit') return;
      if (remember) o.settings.set({onClose: choice});
      if (choice === 'tray') o.win()?.hide();
      else this.quitThis();
    });
    ipcMain.handle('crewsync:looking-now', () => this.isVisible() && !!o.win()?.isFocused());
    ipcMain.handle('crewsync:mini-view', () => o.projects());
    ipcMain.on('crewsync:mini-open', (_e, key: unknown) => o.open(String(key)));
    ipcMain.on('crewsync:mini-away', () => {
      this.putAway = true;
      this.refresh();
    });
    ipcMain.on('crewsync:mini-height', (e, h: unknown) => {
      if (!this.mini || e.sender !== this.mini.webContents || typeof h !== 'number' || !Number.isFinite(h)) return;
      this.miniHeight = Math.max(80, Math.min(520, Math.ceil(h)));
      this.place();
    });
    o.settings.onChange(() => this.refresh());
  }

  /** Watch the project window: its close button, and when it goes out of sight. */
  attach(win: BrowserWindow) {
    win.on('close', e => {
      if (this.quitting) return;
      const choice = this.o.settings.get().onClose;
      // A window that can't draw can't ask either: closing it then really closes it.
      if (choice === 'quit' || win.webContents.isCrashed()) return;
      e.preventDefault();
      if (choice === 'tray') win.hide();
      else {
        if (win.isMinimized()) win.restore();
        win.show();
        win.webContents.send('crewsync:close-asked');
      }
    });
    win.on('query-session-end', () => (this.quitting = true));
    const seen = () => {
      if (this.isVisible()) this.putAway = false;
      this.o.visibility();
      this.refresh();
    };
    for (const ev of ['show', 'hide', 'minimize', 'restore'] as const) win.on(ev as 'show', seen);
    // Is the person looking at this window? The page itself can't tell for sure once it is hidden.
    const looking = () => !win.isDestroyed() && win.webContents.send('crewsync:looking', this.isVisible() && win.isFocused());
    for (const ev of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore'] as const) win.on(ev as 'show', looking);
    win.on('closed', () => {
      this.mini?.destroy();
      this.tray?.destroy();
      this.tray = null;
    });
    this.refresh();
  }

  /** Something that must be easy to stop from the tray as well (a teammate typing in the terminal). */
  setStop(stop: {label: string; click: () => void} | null) {
    if (stop?.label === this.stop?.label) return;
    this.stop = stop;
    this.refresh();
  }

  isVisible() {
    const w = this.o.win();
    return !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
  }

  show() {
    const w = this.o.win();
    if (!w || w.isDestroyed()) return;
    if (w.isMinimized()) w.restore();
    w.show();
    // Windows only lets the program in front bring another to the front; going on top for a moment gets round that.
    w.setAlwaysOnTop(true);
    w.focus();
    w.setAlwaysOnTop(false);
  }

  /** Close this project for real, whatever the close button is set to. */
  quitThis() {
    this.quitting = true;
    app.quit();
  }

  /** Something changed: redraw the tray and the small window. */
  refresh() {
    if (this.quitting) return;
    const w = this.o.win();
    if (!w || w.isDestroyed()) return;
    if (!this.o.owner()) {
      this.tray?.destroy();
      this.tray = null;
      this.mini?.destroy();
      this.mini = null;
      return;
    }
    const projects = this.o.projects();
    const needs = projects.some(p => p.summary.needsYou.length);
    const unread = projects.reduce((n, p) => n + p.summary.unread, 0);
    if (!this.tray) {
      this.tray = new Tray(trayIcon(needs));
      this.lastIcon = needs;
      this.tray.on('click', () => this.show());
    }
    if (this.lastIcon !== needs) this.tray.setImage(trayIcon(needs));
    this.lastIcon = needs;
    this.tray.setToolTip(['CrewSync', needs ? 'something needs you' : null, unread ? `${unread} new in chat` : null].filter(Boolean).join(', '));
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(this.stop ? [this.stop, {type: 'separator' as const}] : []),
        ...projects.map(p => ({label: `Open ${p.summary.project}${p.summary.unread ? ` (${p.summary.unread} new)` : ''}`, click: () => this.o.open(p.key)})),
        {type: 'separator' as const},
        {
          label: 'Small crew window when minimised',
          type: 'checkbox' as const,
          checked: this.o.settings.get().mini,
          click: item => {
            this.putAway = false;
            this.o.settings.set({mini: item.checked});
          },
        },
        {type: 'separator' as const},
        {label: projects.length > 1 ? 'Quit CrewSync (all projects)' : 'Quit CrewSync', click: () => this.o.quitAll()},
      ]),
    );
    const want = this.o.settings.get().mini && !this.putAway && !this.isVisible() && projects.every(p => !p.visible);
    if (want) this.showMini();
    else this.mini?.hide();
    this.mini?.webContents.send('crewsync:mini-changed', projects);
  }

  /** The text size also counts for the small window. */
  private get zoom() {
    return this.o.settings.get().textSize / 100;
  }

  private showMini() {
    if (!this.mini) {
      this.mini = new BrowserWindow({
        width: Math.round(MINI_WIDTH * this.zoom),
        height: this.miniHeight,
        show: false,
        frame: false,
        resizable: false,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        title: 'CrewSync crew',
        backgroundColor: windowColor(),
        webPreferences: {preload: this.o.preload, contextIsolation: true, nodeIntegration: false, sandbox: false},
      });
      this.mini.setAlwaysOnTop(true, 'screen-saver'); // on Windows the lower levels don't stay on top
      const m = this.mini;
      m.on('closed', () => {
        if (this.mini === m) this.mini = null;
      });
      this.o.load(m, 'mini');
      this.place(true);
    }
    // Shown without taking the keyboard: the person is doing something else.
    if (!this.mini.isVisible()) this.mini.showInactive();
  }

  /** Bottom right of the main screen; after someone drags it, it stays where they put it. */
  private place(first = false) {
    if (!this.mini) return;
    const area = screen.getPrimaryDisplay().workArea;
    const b = this.mini.getBounds();
    const [width, height] = [Math.round(MINI_WIDTH * this.zoom), Math.min(area.height - 32, Math.round(this.miniHeight * this.zoom))];
    if (first) this.mini.setBounds({x: area.x + area.width - width - 16, y: area.y + area.height - height - 16, width, height});
    else this.mini.setBounds({x: Math.min(b.x, area.x + area.width - width), y: b.y + b.height - height, width, height});
  }

  miniWindow() {
    return this.mini;
  }
}
