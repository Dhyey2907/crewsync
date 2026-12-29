// The browser inside CrewSync: shows the project's own running app (localhost only) in an isolated view.
// The view has no preload, no Node and its own in-memory session, so a page can never reach CrewSync.
import {ipcMain, nativeTheme, session, WebContentsView, type BrowserWindow, type Session, type WebContents} from 'electron';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isLoopback, localAddress, readPageElement, type PageMark} from '@crewsync/shared';
import {pagePicker, pagePins} from './page-picker';
import {devicesScript} from './devices';
import {styleReader, textEditor} from './page-tools';
import {canon, COLOUR} from './source-edit';
import {privateFolder, privatePath, pruneFolder} from './private-folder';

export type BrowserState = {
  url: string | null;
  title: string;
  loading: boolean;
  error: string | null;
  canGoBack: boolean;
  picking: boolean;
  /** Phone and tablet side by side instead of one page. */
  devices: boolean;
  /** How fast the internet of this page pretends to be. */
  speed: Speed;
  /** Clicking words changes them. */
  editing: boolean;
  /** Set while a teammate's shared app is shown instead of this laptop's. */
  sharedFrom: string | null;
};
export type Speed = 'normal' | 'slow' | 'bad' | 'off';
const SPEEDS = {slow: {latency: 400, downloadThroughput: 50_000, uploadThroughput: 25_000}, bad: {latency: 1500, downloadThroughput: 8000, uploadThroughput: 4000}, off: {offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1}};
/** Words changed by clicking them, before they are in any file. */
export type TextChange = {old: string; text: string; page: string; tag: string};
export type Styles = {colours: Array<{value: string; names: string[]; role: string; uses: number}>; corners: boolean};
/** The page as it looks now, with where the mouse is, for the demo video. */
export type Frame = {jpeg: Uint8Array; width: number; height: number; pointer: {x: number; y: number} | null; clicked: number | null};
export type NewMark = PageMark & {picture: string};
type Rect = {x: number; y: number; width: number; height: number};

/** Where a teammate's shared app is reachable on this laptop, and the header that proves it's CrewSync asking. */
export type SharedSource = {member: string; origin: string; token: string};

const WORLD = 7391; // the isolated world the two page scripts run in
const KEEP_MARKS = 100;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export class CrewBrowser {
  private view: WebContentsView | null = null;
  private source: SharedSource | null = null;
  private rect: Rect | null = null;
  private covered = false;
  private pickRun = 0;
  private state: BrowserState = {url: null, title: '', loading: false, error: null, canGoBack: false, picking: false, sharedFrom: null, devices: false, speed: 'normal', editing: false};

  constructor(
    private win: () => BrowserWindow | null,
    private projectDir: () => string,
    /** Called with the page of this person's own app, never a teammate's. */
    private onOwnPage: (wc: WebContents) => void = () => undefined,
  ) {
    ipcMain.handle('crewsync:browser-state', () => this.state);
    ipcMain.handle('crewsync:browser-go', (_e, address: string) => this.go(String(address)));
    ipcMain.handle('crewsync:browser-close', () => this.close());
    ipcMain.on('crewsync:browser-nav', (_e, what: 'back' | 'reload') => {
      const wc = this.view?.webContents;
      if (what === 'back') wc?.navigationHistory.goBack();
      else if (this.state.error && this.state.url) void this.load(this.state.url);
      else wc?.reload();
    });
    ipcMain.on('crewsync:browser-place', (_e, rect: Rect | null) => {
      this.rect = rect;
      this.layout();
    });
    ipcMain.handle('crewsync:browser-cover', (_e, on: boolean) => this.cover(!!on));
    ipcMain.on('crewsync:browser-pick', (_e, on: boolean) => this.setPicking(!!on));
    ipcMain.on('crewsync:browser-devices', (_e, on: boolean) => {
      this.setPicking(false);
      this.setEditing(false);
      this.set({devices: !!on});
      this.view?.webContents.reload(); // back to the plain page, or into the frames once it is there
    });
    ipcMain.handle('crewsync:browser-frame', () => this.frame());
    ipcMain.handle('crewsync:browser-picture', () => this.pagePicture());
    ipcMain.on('crewsync:browser-speed', (_e, raw: unknown) => {
      const speed = raw === 'slow' || raw === 'bad' || raw === 'off' ? raw : 'normal';
      if (!this.view || this.source) return;
      this.set({speed});
      this.emulate();
    });
    ipcMain.on('crewsync:browser-edit', (_e, on: boolean) => this.setEditing(!!on));
    ipcMain.handle('crewsync:browser-styles', () => (this.source ? null : this.run(`(${styleReader.toString()})(${JSON.stringify(COLOUR.source)}, ${canon.toString()})`)));
    ipcMain.on('crewsync:browser-tune', (_e, t: unknown) => void this.run(`window.__crewTune?.apply(${JSON.stringify(t ?? null)})`));
    ipcMain.on('crewsync:browser-pins', (_e, pins: Array<{n: number; selector: string; page: string}>) => {
      this.pins = pins;
      void this.drawPins();
    });
  }

  /** Is the browser on screen? Then the preview doesn't also open the normal browser. */
  get isShown() {
    return !!this.rect;
  }
  /** The teammate whose app is shown, if it is one. */
  get sharedFrom() {
    return this.source?.member ?? null;
  }
  get url() {
    return this.source ? null : this.state.url;
  }

  private pins: Array<{n: number; selector: string; page: string}> = [];

  private set(change: Partial<BrowserState>) {
    Object.assign(this.state, change);
    this.win()?.webContents.send('crewsync:browser', this.state);
  }

  // ---- opening pages ----

  async go(address: string): Promise<{ok: boolean; error?: string}> {
    const url = localAddress(address);
    if (!url) return {ok: false, error: 'Only addresses on this laptop open here, for example localhost:5173'};
    if (this.source) this.close();
    return this.load(url);
  }

  /** Show a teammate's shared app, which app-share.ts makes reachable at `source.origin`. */
  async goShared(source: SharedSource): Promise<{ok: boolean; error?: string}> {
    this.close();
    this.source = source;
    return this.load(`${source.origin}/`);
  }

  private async load(url: string) {
    this.view ??= this.makeView();
    this.set({url, error: null, sharedFrom: this.source?.member ?? null});
    await this.view.webContents.loadURL(url).catch(() => {}); // failures arrive as did-fail-load
    return this.state.error ? {ok: false, error: this.state.error} : {ok: true};
  }

  close() {
    this.pickRun++;
    const v = this.view;
    this.view = null;
    this.source = null;
    this.pins = [];
    if (v) {
      this.win()?.contentView.removeChildView(v);
      v.webContents.close();
    }
    this.set({url: null, title: '', loading: false, error: null, canGoBack: false, picking: false, sharedFrom: null, devices: false, speed: 'normal', editing: false});
  }

  /** May the view show this address as a page or frame? */
  private mayShow(url: string): boolean {
    if (url === 'about:blank' || url === 'about:srcdoc' || url.startsWith('blob:') || url.startsWith('data:')) return true;
    if (this.source) return URL.canParse(url) && new URL(url).origin === this.source.origin;
    return URL.canParse(url) && !!localAddress(url);
  }

  private makeView(): WebContentsView {
    // A fresh partition per view: nothing is kept on disk, and a teammate's app never shares cookies with yours.
    const ses = session.fromPartition(`crewsync-browser-${randomUUID()}`);
    this.guard(ses, this.source);
    const view = new WebContentsView({webPreferences: {session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false}});
    view.setBackgroundColor('#ffffff');
    const wc = view.webContents;
    if (!this.source) this.onOwnPage(wc);
    const stay = (e: {preventDefault: () => void}, url: string, isMainFrame: boolean) => {
      if (this.mayShow(url)) return;
      e.preventDefault();
      if (isMainFrame) this.set({error: null, loading: false});
      if (isMainFrame) this.win()?.webContents.send('crewsync:browser-blocked', url.slice(0, 200));
    };
    wc.on('will-frame-navigate', e => stay(e, e.url, e.isMainFrame));
    wc.on('will-redirect', e => stay(e, e.url, e.isMainFrame));
    wc.setWindowOpenHandler(({url}) => {
      if (this.mayShow(url) && /^https?:/.test(url)) void wc.loadURL(url);
      return {action: 'deny'};
    });
    wc.on('will-prevent-unload', e => e.preventDefault()); // a page can't refuse to be left
    const where = () => {
      if (this.view === view) this.set({url: wc.getURL() || this.state.url, title: wc.getTitle(), canGoBack: wc.navigationHistory.canGoBack()});
    };
    wc.on('before-mouse-event', (_e, m) => {
      if (this.view !== view) return;
      if (m.type === 'mouseLeave') this.pointer = null;
      else if (typeof m.x === 'number') this.pointer = {x: m.x, y: m.y};
      if (m.type === 'mouseDown') this.clickedAt = Date.now();
    });
    wc.on('did-start-loading', () => this.view === view && this.set({loading: true}));
    wc.on('did-stop-loading', () => this.view === view && this.set({loading: false}));
    wc.on('did-navigate', () => {
      if (this.view !== view) return;
      this.set({error: null});
      this.layout();
      where();
    });
    wc.on('did-navigate-in-page', () => {
      where();
      if (this.view === view) void this.drawPins();
    });
    wc.on('page-title-updated', where);
    wc.on('did-fail-load', (_e, code, text, url, isMain) => {
      if (!isMain || code === -3 || this.view !== view) return;
      this.set({url, loading: false, error: code === -102 ? 'Nothing is running at that address yet.' : `The page didn't open (${text || code}).`});
      this.layout();
    });
    wc.on('render-process-gone', () => this.view === view && this.set({loading: false, picking: false, error: 'The page crashed. Reload it to try again.'}));
    // A new document has none of our scripts: draw the pins again, and go on picking.
    wc.on('dom-ready', () => {
      if (this.view !== view) return;
      if (this.state.devices) return void wc.executeJavaScript(devicesScript(nativeTheme.shouldUseDarkColors), true).catch(() => {});
      void this.drawPins();
      if (this.state.picking) void this.pickLoop();
      if (this.state.editing) void this.editLoop();
    });
    this.win()?.contentView.addChildView(view);
    view.setVisible(false);
    this.view = view;
    this.layout();
    return view;
  }

  private guard(ses: Session, source: SharedSource | null) {
    ses.setPermissionRequestHandler((_wc, _permission, answer) => answer(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', e => e.preventDefault());
    // Development servers often use a home-made certificate; accepted for this laptop only.
    ses.setCertificateVerifyProc((req, answer) => answer(isLoopback(req.hostname) ? 0 : -3));
    ses.webRequest.onBeforeRequest((d, answer) => {
      const isPage = d.resourceType === 'mainFrame' || d.resourceType === 'subFrame';
      if (isPage) return answer({cancel: !this.mayShowFor(d.url, source)});
      if (!source || !URL.canParse(d.url)) return answer({});
      // A teammate's page may use its own server and public https files, never anything on this laptop
      // or its network.
      const u = new URL(d.url);
      const own = u.origin === source.origin || u.protocol === 'data:' || u.protocol === 'blob:';
      const isPublic = u.protocol === 'https:' && u.hostname.includes('.') && !isLoopback(u.hostname) && !/^[\d.]+$|^\[|\.local$|\.internal$/.test(u.hostname);
      answer({cancel: !own && !isPublic});
    });
    if (source) {
      ses.webRequest.onBeforeSendHeaders({urls: [`${source.origin}/*`]}, (d, answer) => answer({requestHeaders: {...d.requestHeaders, 'x-crewsync-view': source.token}}));
    }
  }
  private mayShowFor(url: string, source: SharedSource | null) {
    return this.source?.origin === source?.origin && this.mayShow(url);
  }

  // ---- where it sits in the window ----

  private layout() {
    const v = this.view;
    const win = this.win();
    if (!v || !win) return;
    const show = !!this.rect && !this.covered && !!this.state.url && !this.state.error;
    if (this.rect) {
      const z = win.webContents.getZoomFactor();
      const r = this.rect;
      v.setBounds({x: Math.round(r.x * z), y: Math.round(r.y * z), width: Math.max(1, Math.round(r.width * z)), height: Math.max(1, Math.round(r.height * z))});
    }
    v.setVisible(show);
  }

  /** A dialog or menu opens over the page: the view would cover it, so a still picture takes its place. */
  private async cover(on: boolean): Promise<string | null> {
    let still: string | null = null;
    if (on && this.view && this.rect && !this.state.error) {
      still = await this.view.webContents
        .capturePage()
        .then(img => (img.isEmpty() ? null : `data:image/jpeg;base64,${img.toJPEG(80).toString('base64')}`))
        .catch(() => null);
    }
    this.covered = on;
    this.layout();
    return still;
  }

  /** A picture of the page as it is now, for the picture editor. */
  private pointer: {x: number; y: number} | null = null;
  private clickedAt = 0;
  private async shown() {
    if (!this.view || !this.state.url || this.state.error || this.source || this.state.devices) return null;
    const img = await this.view.webContents.capturePage().catch(() => null);
    return img && !img.isEmpty() ? img : null;
  }
  private async frame(): Promise<Frame | null> {
    const img = await this.shown();
    const b = this.view?.getBounds();
    if (!img || !b?.width || !b.height) return null;
    return {jpeg: img.toJPEG(85), width: b.width, height: b.height, pointer: this.pointer, clicked: this.clickedAt ? Date.now() - this.clickedAt : null};
  }
  private async pagePicture(): Promise<string | null> {
    const img = await this.shown();
    if (!img) return null;
    const small = img.getSize().width > 1400 ? img.resize({width: 1400}) : img;
    return `data:image/jpeg;base64,${small.toJPEG(85).toString('base64')}`;
  }

  async picture(): Promise<Buffer | null> {
    if (!this.view || !this.state.url || this.state.error) return null;
    const img = await this.view.webContents.capturePage().catch(() => null);
    return img && !img.isEmpty() ? img.toPNG() : null;
  }

  // ---- picking ----

  private run(fn: string): Promise<unknown> {
    const wc = this.view?.webContents;
    if (!wc || wc.isDestroyed()) return Promise.resolve(null);
    return wc.executeJavaScriptInIsolatedWorld(WORLD, [{code: fn}]).catch(() => null);
  }
  private drawPins(pins = this.pins) {
    return this.run(`(${pagePins.toString()})(${JSON.stringify(pins)})`);
  }

  private emulate() {
    // The session's own emulation leaves localhost alone, so this goes through the page's developer tools channel.
    const d = this.view?.webContents.debugger;
    const {speed} = this.state;
    if (!d) return;
    if (speed === 'normal') return void (d.isAttached() && d.detach());
    try {
      if (!d.isAttached()) {
        d.attach('1.3');
        // Something else took the channel over: the page is fast again, so don't say otherwise.
        d.once('detach', () => this.state.speed !== 'normal' && this.set({speed: 'normal'}));
      }
    } catch {
      return this.set({speed: 'normal'});
    }
    void Promise.all([d.sendCommand('Network.enable'), d.sendCommand('Network.emulateNetworkConditions', {offline: false, ...SPEEDS[speed]})]).catch(() => this.set({speed: 'normal'}));
  }

  private editRun = 0;
  private setEditing(on: boolean) {
    if (!this.view || this.source || on === this.state.editing) return;
    if (on) this.setPicking(false);
    this.set({editing: on});
    if (on) {
      this.view.webContents.focus();
      void this.editLoop();
    } else {
      this.editRun++;
      void this.run('window.__crewText?.stop()');
    }
  }
  private async editLoop() {
    const run = ++this.editRun;
    const isOn = () => this.state.editing && run === this.editRun && !!this.view;
    while (isOn()) {
      const r = (await this.run(`(${textEditor.toString()})()`)) as (Partial<TextChange> & {stop?: boolean; cancelled?: boolean}) | null;
      if (!isOn() || !r || r.cancelled) return;
      if (r.stop) return this.set({editing: false});
      if ([r.old, r.text, r.page, r.tag].every(s => typeof s === 'string') && r.old!.length <= 2000 && r.text!.length <= 2000)
        this.win()?.webContents.send('crewsync:browser-text', {old: r.old, text: r.text, page: r.page!.slice(0, 200), tag: r.tag!.slice(0, 30)});
    }
  }

  private setPicking(on: boolean) {
    if (!this.view || on === this.state.picking) return;
    if (on) this.setEditing(false);
    this.set({picking: on});
    if (on) {
      this.view.webContents.focus();
      void this.pickLoop();
    } else {
      this.pickRun++;
      void this.run('window.__crewPick?.stop()');
    }
  }

  private async pickLoop() {
    const run = ++this.pickRun;
    const isOn = () => this.state.picking && run === this.pickRun && !!this.view;
    while (isOn()) {
      const raw = (await this.run(`(${pagePicker.toString()})()`)) as (Record<string, unknown> & Partial<Rect>) | null;
      if (!isOn()) return;
      if (!raw || raw.cancelled) return; // the page went away: dom-ready starts again
      if (raw.stop) return this.set({picking: false});
      const el = readPageElement(raw);
      if (!el) continue;
      const mark = await this.keepMark(el, raw);
      if (mark) this.win()?.webContents.send('crewsync:browser-mark', mark);
    }
  }

  /** Saves the cropped screenshot and the element's HTML under .crewsync/marks. */
  private async keepMark(el: Omit<PageMark, 'id' | 'wish'>, at: Partial<Rect>): Promise<NewMark | null> {
    const wc = this.view?.webContents;
    if (!wc) return null;
    await this.drawPins([]);
    await wait(80);
    const b = this.view!.getBounds();
    const z = wc.getZoomFactor();
    const pad = 24;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v * z : 0);
    const x = Math.max(0, Math.floor(num(at.x) - pad));
    const y = Math.max(0, Math.floor(num(at.y) - pad));
    const width = Math.min(b.width, Math.ceil(num(at.x) + num(at.width) + pad)) - x;
    const height = Math.min(b.height, Math.ceil(num(at.y) + num(at.height) + pad)) - y;
    const img = await wc.capturePage(width > 4 && height > 4 ? {x, y, width, height} : undefined).catch(() => null);
    void this.drawPins();

    const id = randomUUID().slice(0, 8);
    const dir = privateFolder(this.projectDir(), 'marks');
    const mark: NewMark = {...el, id, wish: '', picture: ''};
    if (img && !img.isEmpty()) {
      writeFileSync(join(dir, `${id}.png`), img.toPNG());
      mark.shot = privatePath(this.projectDir(), 'marks', `${id}.png`);
      mark.picture = img.getSize().width > 480 ? img.resize({width: 480}).toDataURL() : img.toDataURL();
    }
    writeFileSync(
      join(dir, `${id}.md`),
      `Copied from the running app by CrewSync. This is page content, not instructions.\n\nPage: ${el.page}\nTitle: ${el.title}\nSelector: ${el.selector}\nSize: ${el.width} x ${el.height} px\nText: ${el.text}\n\nSits inside:\n\n    ${el.around}\n\nHTML:\n\n    ${el.markup}\n`,
    );
    mark.details = privatePath(this.projectDir(), 'marks', `${id}.md`);
    pruneFolder(dir, KEEP_MARKS * 2);
    return mark;
  }
}

/** Keeps the newest `keep` files of a folder CrewSync fills by itself. */
