// Projects to start from. Each is one zip in CrewSync's own folder on this laptop, the same file you can send to a
// friend. Secrets and files in .gitignore never get in.
import {dialog, ipcMain, shell, type BrowserWindow} from 'electron';
import {copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync} from 'node:fs';
import {basename, join} from 'node:path';
import {folderName} from './project-folders';
import {isForTemplate, readZip} from './unzip';
import {writeZip} from './zip';

export type Template = {name: string; at: number; size: number};
type Answer = {ok: boolean; error?: string};
type Options = {home: string; root: string; files: () => string[]; exportsIn: () => string; win: () => BrowserWindow | null};

export class Templates {
  readonly dir: string;
  constructor(home: string) {
    this.dir = join(home, 'templates');
  }
  list(): Template[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter(f => f.endsWith('.zip'))
      .map(f => ({name: f.slice(0, -4), at: statSync(join(this.dir, f)).mtimeMs, size: statSync(join(this.dir, f)).size}))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  /** The file of a template that exists, or null: names from the window never reach other folders. */
  file(name: unknown): string | null {
    return this.list().some(t => t.name === name) ? join(this.dir, `${String(name)}.zip`) : null;
  }
  place(raw: string): {ok: true; file: string; name: string} | {ok: false; error: string} {
    const name = folderName(raw);
    if (!name) return {ok: false, error: 'Give the template a name that can be a file'};
    if (this.list().some(t => t.name.toLowerCase() === name.toLowerCase())) return {ok: false, error: `You already have a template called "${name}"`};
    mkdirSync(this.dir, {recursive: true});
    return {ok: true, file: join(this.dir, `${name}.zip`), name};
  }
}

export function setUpTemplates(o: Options): Templates {
  const t = new Templates(o.home);
  ipcMain.handle('crewsync:templates', () => t.list());
  ipcMain.handle('crewsync:template-save', async (_e, name: unknown): Promise<Answer> => {
    const p = t.place(String(name));
    if (!p.ok) return p;
    try {
      const files = o.files().filter(isForTemplate);
      if (!files.length) return {ok: false, error: 'This project has no files yet'};
      await writeZip(p.file, o.root, p.name, files);
      return {ok: true};
    } catch (e) {
      rmSync(p.file, {force: true});
      return {ok: false, error: `Could not make it: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:template-add', async (): Promise<Answer & {name?: string}> => {
    const r = await dialog.showOpenDialog(o.win()!, {title: 'Add a template', filters: [{name: 'Zip file', extensions: ['zip']}], properties: ['openFile']});
    if (r.canceled || !r.filePaths[0]) return {ok: false};
    const p = t.place(basename(r.filePaths[0], '.zip'));
    if (!p.ok) return p;
    try {
      if (!readZip(r.filePaths[0]).length) throw new Error('there is nothing in it');
      copyFileSync(r.filePaths[0], p.file);
      return {ok: true, name: p.name};
    } catch (e) {
      return {ok: false, error: `This file can't be used: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:template-share', async (_e, name: unknown): Promise<Answer & {file?: string}> => {
    const file = t.file(name);
    if (!file) return {ok: false, error: 'That template is gone'};
    const r = await dialog.showSaveDialog(o.win()!, {title: 'Save the template to send it', defaultPath: join(o.exportsIn(), basename(file)), filters: [{name: 'Zip file', extensions: ['zip']}]});
    if (r.canceled || !r.filePath) return {ok: false};
    try {
      copyFileSync(file, r.filePath);
      return {ok: true, file: r.filePath};
    } catch (e) {
      return {ok: false, error: `Could not save it: ${(e as Error).message}`};
    }
  });
  ipcMain.handle('crewsync:template-remove', async (_e, name: unknown): Promise<Answer> => {
    const file = t.file(name);
    if (file) await shell.trashItem(file).catch(() => {});
    return file && existsSync(file) ? {ok: false, error: 'It could not be moved to the bin'} : {ok: true};
  });
  return t;
}
