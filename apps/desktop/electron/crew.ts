// Sets up the tray, the small crew window and what they show, so main.ts only needs a few lines.
import {projectsIn} from './project-folders';
import {app, dialog, ipcMain, powerMonitor, type BrowserWindow} from 'electron';
import {parseCursorMessage, type CursorMessage} from '@crewsync/shared';
import {existsSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import type {LaptopSettingsFile} from './laptop-settings';
import {setUpSettings} from './look';
import {cleanSummary} from './summary';
import {OpenProjects, projectKey, type ProjectsView} from './projects';
import {startBeside, takeFirstChoices} from './start';
import {CrewTray} from './tray';
import {QuickCapture} from './capture';
import {Editor, type Draft} from './editor';
import {Pair} from './pair';
import {Replays} from './replay';
import {ReplayTalk, type RoomNow} from './replay-talk';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

type Options = {
  win: () => BrowserWindow | null;
  settings: LaptopSettingsFile;
  home: string;
  projectDir: () => string;
  load: (w: BrowserWindow, hash: string) => void;
  preload: string;
  /** The way without several projects: stop here and start again in the other folder. */
  restartIn: (dir: string) => void;
  /** The person's own terminal, for pair mode. */
  terminal: () => {write: (data: string) => void} | undefined;
  /** Would file sharing ever send this file? Only then may its name go to the room. */
  shareable: (path: string) => boolean;
  /** An invite link another CrewSync passed on, and one waiting here that goes along to another folder. */
  gotLink: (link: string) => void;
  giveLink: () => string | null;
  /** This window became (or stopped being) the one that does the shared jobs. */
  first: (isFirst: boolean) => void;
};

export class Crew {
  readonly tray: CrewTray;
  readonly projects: OpenProjects;
  private capture: QuickCapture;
  private wasFirst: boolean | null = null;

  constructor(o: Options) {
    this.projects = new OpenProjects(
      o.home,
      o.projectDir(),
      c => {
        if (c.cmd === 'show') this.tray.show();
        if (c.cmd === 'quit') this.tray.quitThis();
        if (c.cmd === 'capture') o.win()?.webContents.send('crewsync:captured', this.capture.take(c.capture));
        if (c.cmd === 'link') {
          this.tray.show();
          o.gotLink(c.link);
        }
      },
      () => this.changed(o),
    );
    this.tray = new CrewTray({
      ...o,
      projects: () => this.projects.view(),
      owner: () => this.projects.isFirst(),
      open: key => void this.projects.send(key, {cmd: 'show'}),
      quitAll: () => void this.closeOthers().then(() => this.tray.quitThis()),
      visibility: () => this.projects.update({visible: this.tray.isVisible()}),
    });
    this.capture = new QuickCapture({...o, projects: () => this.projects.view(), send: (key, capture) => this.projects.send(key, {cmd: 'capture', capture})});
    ipcMain.on('crewsync:summary', (e, raw: unknown) => {
      const s = cleanSummary(raw);
      if (!s || e.sender !== o.win()?.webContents) return;
      if (s.spent !== this.projects.view()[0].summary.spent) this.projects.saveSpent(s.spent);
      this.projects.update({summary: s});
      this.tray.refresh();
    });
    ipcMain.on('crewsync:first-choices', e => (e.returnValue = takeFirstChoices(o.home, o.projectDir())));
    ipcMain.handle('crewsync:projects', () => this.view());
    this.open = dir => this.openProject(o, dir);
    ipcMain.handle('crewsync:switch-project', (_e, dir: unknown) => this.openProject(o, typeof dir === 'string' ? dir : null));
    this.projects.start();
    app.on('will-quit', () => this.projects.stop());
    this.changed(o);
    setUpSettings(o.settings, () => [o.win(), this.tray.miniWindow(), this.capture.window()]);
    o.settings.watch();
    this.setUpReplay(o);
    this.setUpEditor(o);
    this.setUpPair(o);
  }

  private setUpPair(o: Options) {
    const tell = (channel: string, ...args: unknown[]) => {
      const w = o.win();
      if (w && !w.isDestroyed()) w.webContents.send(channel, ...args);
    };
    const pair: Pair = new Pair({
      takesRequests: () => o.settings.get().pairRequests,
      send: (m, to) => tell('crewsync:files-send', m, to),
      terminal: o.terminal,
      type: data => {
        const t = o.terminal();
        t?.write(data);
        return !!t;
      },
      changed: () => {
        tell('crewsync:pair-view', pair.view());
        const guest = pair.view().guest;
        this.tray.setStop(guest ? {label: `Stop ${guest.name} typing in ${this.projects.view()[0].summary.project}`, click: () => pair.stop()} : null);
      },
      tellRoom: text => tell('crewsync:files-activity', text),
    });
    ipcMain.on('crewsync:crew-now', (_e, room: RoomNow) => pair.setRoom(room));
    ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => pair.onPeer(from, payload));
    ipcMain.handle('crewsync:pair-view-get', () => pair.view());
    ipcMain.handle('crewsync:pair-allow', (_e, number: unknown, minutes: unknown) => pair.allow(number, minutes));
    ipcMain.on('crewsync:pair-refuse', () => pair.refuse());
    ipcMain.on('crewsync:pair-ask', (_e, id: unknown) => pair.ask(id));
    ipcMain.on('crewsync:pair-type', (_e, data: unknown) => pair.typed(data));
    ipcMain.on('crewsync:pair-stop', () => pair.stop());
    ipcMain.on('crewsync:pair-dismiss', () => pair.dismiss());
    // Not at the laptop, not watching: over.
    powerMonitor.on('lock-screen', () => pair.stop());
    powerMonitor.on('suspend', () => pair.stop());
    app.on('before-quit', () => pair.stop());
    // The window draws the sign that someone can type. No window, no typing.
    o.win()?.webContents.on('render-process-gone', () => pair.stop());
    o.settings.onChange(() => pair.settingsChanged());
  }

  private setUpEditor(o: Options) {
    const editor = new Editor(o.projectDir, o.home, o.shareable);
    const off = {ok: false as const, error: 'The code editor is turned off in App settings.'};
    const on = () => o.settings.get().editor;
    ipcMain.handle('crewsync:editor-open', (_e, path: unknown) => (on() ? editor.open(path) : off));
    ipcMain.handle('crewsync:editor-changed', (_e, path: unknown, hash: unknown) => editor.changedSince(path, hash));
    ipcMain.handle('crewsync:editor-save', (_e, path: unknown, text: unknown, hash: unknown, over?: unknown) => (on() ? editor.save(path, text, hash, over) : off));
    ipcMain.on('crewsync:editor-draft', (_e, path: unknown, draft: Draft | null) => editor.keepDraft(path, draft));

    // My cursor goes out only with the switch on, and only for files that are shared anyway.
    let mine: CursorMessage = {kind: 'cursor', path: null};
    let told = '';
    let room: RoomNow = {connected: false, me: null, online: []};
    const send = (again = false) => {
      const w = o.win();
      if (!w || w.isDestroyed() || !room.connected) return;
      const m: CursorMessage = o.settings.get().shareCursor && mine.path !== null && o.shareable(mine.path) ? mine : {kind: 'cursor', path: null};
      const text = JSON.stringify(m);
      if (text === (told || '{"kind":"cursor","path":null}') && !(again && m.path !== null)) return;
      told = text;
      w.webContents.send('crewsync:files-send', m);
    };
    ipcMain.on('crewsync:cursor', (_e, raw: unknown) => {
      mine = parseCursorMessage(raw) ?? {kind: 'cursor', path: null};
      send();
    });
    ipcMain.on('crewsync:crew-now', (_e, now: RoomNow) => {
      const someoneNew = !room.connected || now.online.some(p => !room.online.some(q => q.id === p.id));
      room = now;
      if (!now.connected) told = '';
      send(someoneNew);
    });
    ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => {
      const m = parseCursorMessage(payload);
      if (m && room.online.some(p => p.id === from)) o.win()?.webContents.send('crewsync:cursor-from', from, m);
    });
    o.settings.onChange(() => send());
  }

  private view(): ProjectsView {
    return {open: this.projects.view(), recent: this.projects.recent(), spentElsewhere: this.projects.spentElsewhere()};
  }

  private changed(o: Options) {
    this.tray.refresh();
    const w = o.win();
    if (w && !w.isDestroyed()) w.webContents.send('crewsync:projects-changed', this.view());
    const first = this.projects.isFirst();
    if (first !== this.wasFirst) {
      o.first((this.wasFirst = first));
      this.capture.setFirst(first);
    }
  }

  /** Ask the other projects to quit, and wait until they have (at most ten seconds). True when all are gone. */
  async closeOthers(): Promise<boolean> {
    for (const key of this.projects.othersOpen()) await this.projects.send(key, {cmd: 'quit'});
    for (let i = 0; i < 40 && this.projects.othersOpen().length; i++) await new Promise(r => setTimeout(r, 250));
    return !this.projects.othersOpen().length;
  }

  open: (dir: string) => Promise<{ok: boolean}> = async () => ({ok: false});

  private known(o: Options, dir: string) {
    const key = projectKey(dir);
    return this.projects.recent().some(r => r.dir === dir) || projectsIn(o.settings.get().projectsFolder).some(d => projectKey(d) === key && !this.projects.isOpen(d));
  }

  /** A folder from the list, or one the person picks now. */
  private async openProject(o: Options, wanted: string | null) {
    // The window may only name a folder that was opened here before.
    let dir = wanted && this.known(o, wanted) ? wanted : null;
    if (wanted && !dir) {
      const open = this.projects.view().find(p => p.dir === wanted);
      return {ok: !!open && (await this.projects.send(open.key, {cmd: 'show'}))};
    }
    if (!dir) {
      const r = await dialog.showOpenDialog(o.win()!, {
        title: 'Open a project folder',
        buttonLabel: 'Open project',
        defaultPath: o.projectDir(),
        properties: ['openDirectory', 'createDirectory'],
      });
      dir = r.canceled || !r.filePaths[0] ? null : resolve(r.filePaths[0]);
    }
    const here = dir && this.projects.isOpen(dir);
    if (!dir || here === this.projects.key) return {ok: false};
    if (!o.settings.get().severalProjects && !here) {
      o.restartIn(dir);
      return {ok: true};
    }
    const link = o.giveLink();
    if (here) return {ok: await this.projects.send(here, link ? {cmd: 'link', link} : {cmd: 'show'})};
    startBeside(o.home, dir, link, await this.choices(o));
    return {ok: true};
  }

  /** This window's own small choices, for the first time a project is opened next to it. */
  private async choices(o: Options): Promise<Record<string, string> | null> {
    try {
      return (await o.win()!.webContents.executeJavaScript(
        "Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('crewsync.') && k !== 'crewsync.spend' && !k.startsWith('crewsync.lastlook.')))",
      )) as Record<string, string>;
    } catch {
      return null;
    }
  }

  private setUpReplay(o: Options) {
    const tell = (channel: string, ...args: unknown[]) => {
      const w = o.win();
      if (w && !w.isDestroyed()) w.webContents.send(channel, ...args);
    };
    const roomId = () => {
      try {
        const file = join(privateDir(o.projectDir()), 'room.json');
        return existsSync(file) ? String((JSON.parse(readFileSync(file, 'utf8')) as {roomId: string}).roomId) : null;
      } catch {
        return null;
      }
    };
    const replays = new Replays(o.home, roomId, () => tell('crewsync:replay-changed'));
    const talk: ReplayTalk = new ReplayTalk(replays, () => o.settings.get(), (m, to) => tell('crewsync:files-send', m, to), () => tell('crewsync:replay-view', talk.view()));
    ipcMain.on('crewsync:crew-now', (_e, room: RoomNow) => talk.setRoom(room));
    ipcMain.on('crewsync:files-peer', (_e, from: string, payload: unknown) => talk.onPeer(from, payload));
    ipcMain.on('crewsync:replay-term', (_e, from: string, name: string, data: string | null) => (data === null ? replays.end(from) : replays.push(from, name, data)));
    ipcMain.on('crewsync:replay-decide', (_e, id: string, allow: boolean) => talk.decide(id, allow));
    ipcMain.handle('crewsync:replay-view-get', () => talk.view());
    ipcMain.handle('crewsync:replay-list', () => replays.list());
    ipcMain.handle('crewsync:replay-read', (_e, id: string) => replays.read(String(id)));
    ipcMain.handle('crewsync:replay-remove', (_e, id: string) => replays.remove(String(id)));
    o.settings.onChange(() => talk.sync());
  }
}
