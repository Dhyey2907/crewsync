// Quick capture: a shortcut that works anywhere in Windows opens a small window to drop a thought, with a picture of
// the screen if wanted, into the chat or on the board of an open project. A picture is only taken on a click.
import {BrowserWindow, desktopCapturer, globalShortcut, ipcMain, nativeImage, screen} from 'electron';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {readCapture, type Capture} from './capture-note';
import type {LaptopSettingsFile} from './laptop-settings';
import {windowColor} from './look';
import type {OpenProject} from './projects';

export type Captured = {to: 'chat' | 'board'; text: string; picture?: Uint8Array<ArrayBuffer>};
export type CaptureState = {isOn: boolean; keys: string; error: string | null};
const WIDTH = 460;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export class QuickCapture {
  private w: BrowserWindow | null = null;
  private height = 280;
  private keys: string | null = null;
  private error: string | null = null;
  private isFirst = false;

  constructor(
    private o: {
      home: string;
      settings: LaptopSettingsFile;
      preload: string;
      load: (w: BrowserWindow, hash: string) => void;
      projects: () => OpenProject[];
      send: (key: string, c: Capture) => Promise<boolean>;
      win: () => BrowserWindow | null;
    },
  ) {
    ipcMain.handle('crewsync:capture-projects', () => this.o.projects().filter(p => p.summary.inRoom).map(p => ({key: p.key, name: p.summary.project})));
    ipcMain.handle('crewsync:capture-state', (): CaptureState => ({isOn: !!this.keys, keys: o.settings.get().captureKeys, error: this.error}));
    ipcMain.on('crewsync:capture-open', () => this.open());
    ipcMain.on('crewsync:capture-close', () => this.w?.close());
    ipcMain.on('crewsync:capture-height', (e, h: unknown) => {
      if (e.sender !== this.w?.webContents || typeof h !== 'number' || !Number.isFinite(h)) return;
      this.height = Math.max(160, Math.min(640, Math.ceil(h)));
      this.place();
    });
    ipcMain.handle('crewsync:capture-screen', () => this.picture());
    ipcMain.handle('crewsync:capture-send', (_e, key: unknown, c: unknown) => this.send(String(key), c as Capture));
    o.settings.onChange(() => this.refresh());
  }

  /** Only one open project listens to the keys, else they would fight over them. */
  setFirst(isFirst: boolean) {
    this.isFirst = isFirst;
    this.refresh();
  }

  private refresh() {
    const s = this.o.settings.get();
    // Test windows leave the keys of the real one alone.
    const isMine = this.isFirst && s.quickCapture && (!process.env.CREWSYNC_HOME || !!process.env.CREWSYNC_CAPTURE_KEYS);
    const want = isMine ? s.captureKeys : null;
    if (!s.quickCapture) this.w?.close();
    if (want === this.keys && !this.error) return;
    if (this.keys) globalShortcut.unregister(this.keys);
    this.keys = null;
    this.error = null;
    if (want) {
      let ok = false;
      try {
        ok = globalShortcut.register(want, () => this.open());
      } catch {
        // not keys this system knows
      }
      if (ok) this.keys = want;
      else this.error = 'Another program uses these keys already. Pick others.';
    }
    const w = this.o.win();
    if (w && !w.isDestroyed()) w.webContents.send('crewsync:capture-state-changed');
  }

  open() {
    if (!this.o.settings.get().quickCapture) return;
    if (this.w) {
      this.w.show();
      return this.w.focus();
    }
    const w = new BrowserWindow({
      width: WIDTH, height: this.height, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
      title: 'CrewSync quick capture', backgroundColor: windowColor(), webPreferences: {preload: this.o.preload, contextIsolation: true, nodeIntegration: false, sandbox: false},
    });
    this.w = w;
    w.setAlwaysOnTop(true, 'screen-saver');
    w.on('closed', () => this.w === w && (this.w = null));
    w.webContents.on('did-finish-load', () => w.webContents.setZoomFactor(this.zoom));
    this.o.load(w, 'capture');
    this.place(true);
    w.once('ready-to-show', () => {
      w.show();
      w.focus();
    });
  }
  /** The open window, so it follows the look. */
  window() {
    return this.w;
  }

  private get zoom() {
    return this.o.settings.get().textSize / 100;
  }
  private display() {
    return process.env.CREWSYNC_HOME ? screen.getPrimaryDisplay() : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  }
  private place(first = false) {
    if (!this.w) return;
    const b = this.w.getBounds();
    const area = (first ? this.display() : screen.getDisplayMatching(b)).workArea;
    const [width, height] = [Math.round(WIDTH * this.zoom), Math.min(area.height - 40, Math.round(this.height * this.zoom))];
    this.w.setBounds({x: first ? Math.round(area.x + (area.width - width) / 2) : b.x, y: first ? Math.round(area.y + area.height * 0.18) : Math.min(b.y, area.y + area.height - height), width, height});
  }

  /** The screen this small window is on, without the window itself. */
  private async picture(): Promise<string | null> {
    const w = this.w;
    if (!w) return null;
    const display = screen.getDisplayMatching(w.getBounds());
    w.hide();
    await wait(300);
    const size = {width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor)};
    const all = await desktopCapturer.getSources({types: ['screen'], thumbnailSize: size}).catch(() => []);
    if (!w.isDestroyed()) {
      w.show();
      w.focus();
    }
    const shot = all.find(s => s.display_id === String(display.id)) ?? all[0];
    return shot && !shot.thumbnail.isEmpty() ? shot.thumbnail.toDataURL() : null;
  }

  private folder() {
    return join(this.o.home, 'captures');
  }
  private async send(key: string, c: Capture): Promise<{ok: boolean; error?: string}> {
    let picture: string | null = null;
    if (typeof c?.picture === 'string') {
      const image = nativeImage.createFromDataURL(c.picture);
      if (image.isEmpty()) return {ok: false, error: 'That is not a picture CrewSync can send'};
      picture = randomUUID();
      const wide = image.getSize().width > 1920 ? image.resize({width: 1920, quality: 'best'}) : image;
      mkdirSync(this.folder(), {recursive: true});
      writeFileSync(join(this.folder(), `${picture}.jpg`), wide.toJPEG(82));
    }
    const clean = readCapture({to: c?.to, text: c?.text, picture});
    const ok = !!clean && (await this.o.send(key, clean));
    if (!ok && picture) rmSync(join(this.folder(), `${picture}.jpg`), {force: true});
    if (ok) setTimeout(() => this.w?.close(), 700);
    return ok ? {ok} : {ok: false, error: clean ? 'That project is not open any more' : 'Nothing to send'};
  }

  /** Arrived in the project it is for. */
  take(c: Capture): Captured {
    const file = c.picture && join(this.folder(), `${c.picture}.jpg`);
    const picture = file && existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined;
    if (file) rmSync(file, {force: true});
    return {to: c.to, text: c.text.trim(), ...(picture ? {picture} : {})};
  }
}
