// The Projects page, older versions of files, and saving copies: what the window may ask for.
import {isQuiet} from './quiet';
import {setUpDocs} from './docs-ipc';
import {app, dialog, ipcMain, shell, Notification, clipboard, type BrowserWindow} from 'electron';
import {cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unwatchFile, watchFile, writeFileSync, type Dirent} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, extname, join, relative, sep} from 'node:path';
import {createTwoFilesPatch} from 'diff';
import ignore, {type Ignore} from 'ignore';
import {isSafeSharedPath} from '@crewsync/shared';
import {SECRET_FILE} from './files';
import {FileHistory, type HistoryFile, type Version} from './history';
import type {LaptopSettingsFile} from './laptop-settings';
import {placeFor, projectsIn, suggestedFolder, useFolder} from './project-folders';
import {projectKey, type OpenProjects} from './projects';
import {isTestRun} from './start';
import {setUpTemplates} from './templates';
import {unpack} from './unzip';
import {writeZip} from './zip';

export type ProjectCard = {dir: string; name: string; inRoom: boolean; at: number; isOpen: boolean; isHere: boolean; online: number; unread: number; needsYou: boolean};
export type ProjectsPage = {folder: string | null; suggested: string; current: string; projects: ProjectCard[]};
export type Answer = {ok: boolean; error?: string};
export type OldVersion = {text: string | null; patch: string};
export type HistoryView = {isOn: boolean; files: HistoryFile[]};

import {Practice} from './practice';
import {growth, projectMap, why, type Why} from './explore';
import {searchFiles, unusedFiles} from './find';
import {changeColours, changeText, findText, isSource, STYLE_SOURCE, TEXT_SOURCE, type Source, type TextFound} from './source-edit';
import {settleProject} from './private-folder';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

type Options = {
  home: string;
  projectDir: () => string;
  win: () => BrowserWindow | null;
  settings: LaptopSettingsFile;
  projects: () => OpenProjects | undefined;
  open: (dir: string) => Promise<{ok: boolean}>;
  /** Trade an invite code for the room it is for, and have that room written into a folder. */
  join: (relay: string, code: string, dir: string) => Promise<Answer>;
  /** The place for projects was chosen. */
  moved: (folder: string) => void;
  /** Put a file back, after a restore point. With file sharing on it goes to the crew like any edit. */
  replace: (label: string, path: string, data: Buffer) => void;
  env: () => Record<string, string>;
  replaceAll: (label: string, files: Array<{path: string; data: Buffer | null}>) => void;
};

/** What may be kept or packed: no secrets, nothing from .gitignore, none of CrewSync's or Git's own folders. */
export class Rules {
  private seen = -1;
  private ig: Ignore = ignore();
  constructor(private root: string) {}
  private load() {
    const f = join(this.root, '.gitignore');
    const at = existsSync(f) ? statSync(f).mtimeMs : 0;
    if (at === this.seen) return;
    this.seen = at;
    this.ig = ignore();
    if (at) this.ig.add(readFileSync(f, 'utf8'));
  }
  allows(path: string, isFolder = false) {
    if (path.split('/').some(p => ['.git', 'node_modules', '.crewsync', '.gemini'].includes(p)) || SECRET_FILE.test(path)) return false;
    try {
      this.load();
      return !this.ig.ignores(isFolder ? `${path}/` : path);
    } catch {
      return false;
    }
  }
  files(most: number): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
      let ents: Dirent[];
      try {
        ents = readdirSync(dir, {withFileTypes: true});
      } catch {
        return;
      }
      for (const e of ents) {
        if (out.length >= most) return;
        const path = relative(this.root, join(dir, e.name)).split(sep).join('/');
        if (e.isDirectory() ? !this.allows(path, true) : !this.allows(path)) continue;
        if (e.isDirectory()) walk(join(dir, e.name));
        else if (e.isFile()) out.push(path);
      }
    };
    walk(this.root);
    return out;
  }
}

export function setUpProjects(o: Options) {
  const tell = (channel: string, ...args: unknown[]) => {
    const w = o.win();
    if (w && !w.isDestroyed()) w.webContents.send(channel, ...args);
  };

  // ---- the Projects page ----

  const changedAt = (dir: string) => {
    try {
      return statSync(privateDir(dir)).mtimeMs;
    } catch {
      try {
        return statSync(dir).mtimeMs;
      } catch {
        return 0;
      }
    }
  };
  ipcMain.handle('crewsync:projects-page', (): ProjectsPage => {
    const folder = o.settings.get().projectsFolder;
    const p = o.projects();
    const open = p?.view() ?? [];
    const cards = new Map<string, ProjectCard>();
    const add = (dir: string) => {
      const key = projectKey(dir);
      if (cards.has(key)) return;
      const now = open.find(x => x.key === key);
      cards.set(key, {
        dir,
        name: basename(dir),
        inRoom: existsSync(join(privateDir(dir), 'room.json')),
        at: changedAt(dir),
        isOpen: !!now,
        isHere: !!now?.here,
        online: now?.summary.crew.filter(c => c.online && !c.you).length ?? 0,
        unread: now?.here ? 0 : (now?.summary.unread ?? 0),
        needsYou: !now?.here && !!now?.summary.needsYou.length,
      });
    };
    for (const x of open) add(x.dir);
    for (const r of p?.recent() ?? []) add(r.dir);
    for (const d of projectsIn(folder)) add(d);
    return {folder, suggested: isTestRun() ? join(o.home, 'projects') : suggestedFolder(homedir()), current: o.projectDir(), projects: [...cards.values()]};
  });

  // Only these two places, whatever the page asks for.
  ipcMain.handle('crewsync:folder-show', async (_e, which: unknown): Promise<Answer> => {
    const folder = which === 'project' ? o.projectDir() : (o.settings.get().projectsFolder ?? suggestedFolder(homedir()));
    if (which !== 'project') mkdirSync(folder, {recursive: true});
    const error = isTestRun() ? '' : await shell.openPath(folder);
    return error ? {ok: false, error} : {ok: true};
  });
  ipcMain.handle('crewsync:projects-folder-pick', async (): Promise<string | null> => {
    const r = await dialog.showOpenDialog(o.win()!, {
      title: 'Where should CrewSync keep your projects?',
      buttonLabel: 'Use this folder',
      defaultPath: o.settings.get().projectsFolder ?? homedir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  ipcMain.handle('crewsync:projects-folder-set', (_e, raw: unknown): Answer => {
    const r = useFolder(String(raw));
    if (!r.ok) return r;
    o.settings.set({projectsFolder: r.dir});
    setTimeout(() => o.moved(r.dir), 200);
    return {ok: true};
  });

  ipcMain.handle('crewsync:project-new', async (_e, name: unknown, invite?: {relay: string; code: string}, template?: unknown): Promise<Answer> => {
    const folder = o.settings.get().projectsFolder;
    if (!folder) return {ok: false, error: 'First choose where CrewSync keeps your projects'};
    const place = placeFor(folder, String(name));
    if (!place.ok) return place;
    const from = template ? templates.file(template) : null;
    if (template && !from) return {ok: false, error: 'That template is gone'};
    try {
      mkdirSync(place.dir, {recursive: true});
      if (invite) {
        const r = await o.join(String(invite.relay), String(invite.code), place.dir);
        if (!r.ok) {
          rmSync(place.dir, {recursive: true, force: true}); // made a moment ago, still empty
          return r;
        }
      }
      if (from) {
        try {
          unpack(from, place.dir);
        } catch (e) {
          rmSync(place.dir, {recursive: true, force: true}); // made a moment ago, only the template's own files in it
          return {ok: false, error: `This template can't be used: ${(e as Error).message}`};
        }
      }
    } catch (e) {
      return {ok: false, error: `The folder could not be made: ${(e as Error).message}`};
    }
    const r = await o.open(place.dir);
    return r.ok ? r : {ok: false, error: 'The project was made, but could not be opened. Pick it from the list'};
  });

  // ---- older versions ----

  const root = o.projectDir();
  const rules = new Rules(root);
  const templates = setUpTemplates({home: o.home, root, files: () => rules.files(20_000), exportsIn: () => exportsIn(), win: o.win});
  const history = new FileHistory(root, join(o.home, 'history', projectKey(root)), p => rules.allows(p), () => tell('crewsync:history-changed'));
  const follow = () => {
    if (!o.settings.get().history) history.stop();
    else if (!history.isOn) history.start(rules.files(3000));
  };
  setTimeout(follow, 1500); // after the window is up
  o.settings.onChange(follow);
  app.on('before-quit', () => history.stop());

  const textOf = (b: Buffer | null) => (b && !b.includes(0) ? b.toString('utf8') : null);
  ipcMain.handle('crewsync:history', (): HistoryView => ({isOn: o.settings.get().history, files: history.files()}));
  ipcMain.handle('crewsync:history-versions', (_e, path: unknown): Version[] => history.versions(String(path)));
  ipcMain.handle('crewsync:history-read', (_e, path: unknown, hash: unknown): OldVersion | null => {
    const old = history.read(String(path), String(hash));
    if (!old) return null;
    const file = join(root, String(path));
    const now = existsSync(file) ? readFileSync(file) : Buffer.from('');
    const [a, b] = [textOf(now), textOf(old)];
    return {text: b, patch: a === null || b === null || a === b ? '' : createTwoFilesPatch('now', 'this version', a, b, '', '', {context: 3}).split('\n').filter((l, i) => i > 2 && !l.startsWith('\\ No newline')).join('\n')};
  });
  ipcMain.handle('crewsync:history-restore', (_e, path: unknown, hash: unknown): Answer => {
    const p = String(path);
    const old = history.read(p, String(hash));
    if (!old || !isSafeSharedPath(p)) return {ok: false, error: 'That version is no longer kept'};
    try {
      history.keep(p); // what is there now can be brought back too
      o.replace(`Before going back to an older ${p}`, p, old);
      return {ok: true};
    } catch (e) {
      return {ok: false, error: `Could not put it back: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:history-clear', () => history.clear());

  // ---- exploring ----

  setUpDocs({root, rules, settings: o.settings, env: o.env, replace: (label, path, data) => {
    if (path !== '.env.example') history.keep(path);
    o.replace(label, path, data);
  }});
  ipcMain.handle('crewsync:map', () => projectMap(root, rules.files(8000), p => rules.allows(p)));
  let search = 0;
  ipcMain.handle('crewsync:search-files', (_e, query: unknown) => {
    const mine = ++search;
    return o.settings.get().searchFiles ? searchFiles(root, rules.files(8000), String(query).slice(0, 200), () => mine !== search) : [];
  });
  // Words and colours changed in the running app, written into the source with a way back.
  const sources = (kind: RegExp): Source[] =>
    rules.files(8000).flatMap(path => {
      if (!kind.test(path) || !isSource(path)) return [];
      try {
        const file = join(root, path);
        return statSync(file).size < 1_000_000 ? [{path, text: readFileSync(file, 'utf8')}] : [];
      } catch {
        return [];
      }
    });
  ipcMain.handle('crewsync:text-find', (_e, old: unknown): TextFound => findText(sources(TEXT_SOURCE), String(old).slice(0, 2000)));
  ipcMain.handle('crewsync:text-change', (_e, old: unknown, next: unknown): Answer & {path?: string} => {
    const r = changeText(sources(TEXT_SOURCE), String(old).slice(0, 2000), String(next).slice(0, 2000));
    if (!r) return {ok: false, error: 'It is not certain where these words are in the code'};
    history.keep(r.path);
    o.replace('Before changing words in the app', r.path, Buffer.from(r.text));
    return {ok: true, path: r.path};
  });
  ipcMain.handle('crewsync:colours-change', (_e, raw: unknown, really: unknown): {paths: string[]; missing: string[]} => {
    const ok = /^\d{1,3},\d{1,3},\d{1,3},[\d.]{1,5}$/;
    const change = Object.fromEntries(Object.entries((raw ?? {}) as Record<string, unknown>).filter((e): e is [string, string] => ok.test(e[0]) && typeof e[1] === 'string' && ok.test(e[1])));
    const r = changeColours(sources(STYLE_SOURCE), change);
    if (really === true && r.files.length) {
      for (const f of r.files) history.keep(f.path);
      o.replaceAll('Before changing colours', r.files.map(f => ({path: f.path, data: Buffer.from(f.text)})));
    }
    return {paths: r.files.map(f => f.path), missing: r.missing};
  });
  ipcMain.handle('crewsync:unused', () => unusedFiles(root, rules.files(8000)));
  ipcMain.handle('crewsync:growth', () => growth(root, p => rules.allows(p)));
  ipcMain.handle('crewsync:why', (_e, path: unknown, line: unknown, text: unknown): Promise<Why> =>
    isSafeSharedPath(String(path)) && Number.isInteger(line) ? why(root, String(path), Number(line), String(text)) : Promise.resolve({isSaved: false}),
  );
  ipcMain.handle('crewsync:save-video', async (_e, data: unknown, kind: unknown, what: unknown): Promise<Answer & {file?: string}> => {
    if (!(data instanceof Uint8Array) || !data.length) return {ok: false, error: 'The video came out empty'};
    const ext = kind === 'mp4' ? 'mp4' : 'webm';
    const r = await dialog.showSaveDialog({defaultPath: `${basename(root)} ${what === 'demo' ? 'demo' : 'timelapse'}.${ext}`, filters: [{name: 'Video', extensions: [ext]}]});
    if (r.canceled || !r.filePath) return {ok: false};
    try {
      writeFileSync(r.filePath, data);
      return {ok: true, file: r.filePath};
    } catch (e) {
      return {ok: false, error: `Could not save it: ${(e as Error).message}`};
    }
  });

  ipcMain.handle('crewsync:save-page', async (_e, html: unknown, what: unknown): Promise<Answer & {file?: string}> => {
    if (typeof html !== 'string' || html.length > 20_000_000 || !html.startsWith('<!doctype html>')) return {ok: false, error: 'The page could not be made'};
    const r = await dialog.showSaveDialog(o.win()!, {title: what === 'room' ? 'Save the room' : 'Save the project page', defaultPath: join(exportsIn(), `${basename(root)}${what === 'room' ? ' room' : ''}.html`), filters: [{name: 'Web page', extensions: ['html']}]});
    if (r.canceled || !r.filePath) return {ok: false};
    try {
      writeFileSync(r.filePath, html);
      return {ok: true, file: r.filePath};
    } catch (e) {
      return {ok: false, error: `Could not save it: ${(e as Error).message}`};
    }
  });

  // ---- practice mode ----

  const practice = new Practice(root, join(o.home, 'practice', projectKey(root)), (dir, most) => new Rules(dir).files(most), files => {
    for (const f of files) history.keep(f.path);
    o.replaceAll('Before accepting practice work', files);
  });
  ipcMain.handle('crewsync:practice', () => practice.view());
  ipcMain.handle('crewsync:practice-start', () => practice.start());
  ipcMain.handle('crewsync:practice-patch', (_e, path: unknown) => practice.patch(String(path)));
  ipcMain.handle('crewsync:practice-accept', (_e, paths: unknown): Answer & {count?: number} => {
    try {
      return {ok: true, count: practice.accept(Array.isArray(paths) ? paths.map(String) : [])};
    } catch (e) {
      return {ok: false, error: `Could not take it over: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:practice-stop', async (): Promise<Answer> => {
    try {
      await practice.stop();
      return {ok: true};
    } catch {
      return {ok: false, error: 'The copy is still in use. Close the practice terminal first, then try again.'};
    }
  });

  // ---- copies ----

  const exportsIn = () => o.settings.get().projectsFolder ?? app.getPath('documents');
  ipcMain.handle('crewsync:save-copy', async (_e, raw: unknown): Promise<Answer & {file?: string}> => {
    const path = String(raw);
    if (!isSafeSharedPath(path) || !existsSync(join(root, path))) return {ok: false, error: 'That file is not in this project'};
    const ext = extname(path);
    const r = await dialog.showSaveDialog(o.win()!, {
      title: 'Save a copy',
      defaultPath: join(root, dirname(path), `${basename(path, ext)} copy${ext}`),
    });
    if (r.canceled || !r.filePath) return {ok: false};
    try {
      cpSync(join(root, path), r.filePath);
      return {ok: true, file: r.filePath};
    } catch (e) {
      return {ok: false, error: `Could not save the copy: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:save-zip', async (): Promise<Answer & {file?: string; count?: number}> => {
    const day = new Date().toLocaleDateString('sv');
    const r = await dialog.showSaveDialog(o.win()!, {
      title: 'Save the project as a zip',
      defaultPath: join(exportsIn(), `${basename(root)} ${day}.zip`),
      filters: [{name: 'Zip file', extensions: ['zip']}],
    });
    if (r.canceled || !r.filePath) return {ok: false};
    const inside = relative(root, r.filePath).split(sep).join('/');
    try {
      const count = await writeZip(r.filePath, root, basename(root), rules.files(65_000).filter(f => f !== inside));
      return {ok: true, file: r.filePath, count};
    } catch (e) {
      rmSync(r.filePath, {force: true});
      return {ok: false, error: `Could not make the zip: ${(e as Error).message}`};
    }
  });

  // ---- prompts the person's own AI wrote for them ----

  const note = join(privateDir(root), 'copy-prompt.json');
  const started = Date.now();
  const take = () => {
    try {
      const m = JSON.parse(readFileSync(note, 'utf8')) as {title?: unknown; prompt?: unknown; at?: unknown};
      rmSync(note, {force: true});
      if (!o.settings.get().copyPrompts || typeof m.prompt !== 'string' || typeof m.at !== 'number' || m.at < started) return;
      // eslint-disable-next-line no-control-regex
      const prompt = m.prompt.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, 20_000);
      const title = String(m.title ?? 'Prompt').slice(0, 80);
      void Promise.resolve(clipboard.writeText(prompt)).then(() => {
        tell('crewsync:prompt-copied', title);
        if (!o.win()?.isFocused() && !isQuiet(o.settings.get(), new Date())) new Notification({title: 'Prompt copied', body: `${title}. Paste it anywhere.`}).show();
      });
    } catch {
      // no note, or half-written: the next look has it
    }
  };
  watchFile(note, {interval: 500}, take);
  app.on('before-quit', () => unwatchFile(note, take));
}

/** A folder that is in a room from the start, sharing files the way the person just agreed to. */
export function writeRoomInto(dir: string, room: object, withFiles: boolean) {
  settleProject(dir);
  mkdirSync(privateDir(dir), {recursive: true});
  writeFileSync(join(privateDir(dir), 'room.json'), JSON.stringify({...room, sharing: true, ...(withFiles ? {files: true} : {})}, null, 2));
  if (withFiles && !existsSync(join(privateDir(dir), 'sync.json'))) writeFileSync(join(privateDir(dir), 'sync.json'), JSON.stringify({auto: true}));
}
