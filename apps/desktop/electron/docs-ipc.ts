// The .env.example maker, the README writer and the options for tidying code.
import {ipcMain} from 'electron';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {basename, join} from 'node:path';
import {looksSecret} from '@crewsync/shared';
import type {LaptopSettingsFile} from './laptop-settings';
import {CODE, envExample, namesInCode, namesInEnv} from './env-example';
import {askNoTools} from './quality/ai';
import {cleanReadme, readmePieces, readmePrompt} from './readme';
import {tidyOptions} from './tidy-options';

type Rules = {files: (most: number) => string[]; allows: (path: string) => boolean};
type Answer = {ok: boolean; error?: string};

export function setUpDocs(o: {root: string; rules: Rules; settings: LaptopSettingsFile; env: () => Record<string, string>; replace: (label: string, path: string, data: Buffer) => void}) {
  const {root, rules} = o;
  const read = (path: string, most = 1_000_000): string | null => {
    try {
      const f = join(root, path);
      return statSync(f).isFile() && statSync(f).size <= most ? readFileSync(f, 'utf8') : null;
    } catch {
      return null;
    }
  };
  const names = () => {
    const found = new Set<string>();
    for (const f of readdirSync(root)) if (/^\.env(\..+)?$/.test(f) && !/\.(example|sample|template)$/i.test(f)) for (const n of namesInEnv(read(f) ?? '')) found.add(n);
    for (const f of rules.files(8000)) if (CODE.test(f)) for (const n of namesInCode(read(f) ?? '')) found.add(n);
    return found;
  };
  const example = () => envExample(names(), read('.env.example'));

  ipcMain.handle('crewsync:env-example', () => (o.settings.get().envExample ? example() : null));
  ipcMain.handle('crewsync:env-example-save', (): Answer => {
    try {
      const e = example();
      if (!e.added.length) return {ok: false, error: 'There is nothing to add'};
      o.replace('Before changing .env.example', '.env.example', Buffer.from(e.text));
      return {ok: true};
    } catch (e) {
      return {ok: false, error: `Could not save it: ${(e as Error).message}`};
    }
  });

  const readmeFile = () => readdirSync(root).find(f => /^readme\.md$/i.test(f)) ?? 'README.md';
  ipcMain.handle('crewsync:readme-draft', async (): Promise<Answer & {text?: string; file?: string; isNew?: boolean}> => {
    if (!o.settings.get().readmeWriter) return {ok: false, error: 'This is switched off in App settings'};
    const files = rules.files(3000);
    const pieces = readmePieces(files, p => read(p, 300_000));
    if (!pieces.length) return {ok: false, error: 'There is too little in this project to describe yet'};
    const r = await askNoTools(readmePrompt(basename(root), files, pieces, [...names()].sort()), o.env(), 240_000);
    if (!r.ok || !r.text?.trim()) return {ok: false, error: r.error ?? 'Your AI gave no answer'};
    return {ok: true, text: cleanReadme(r.text), file: readmeFile(), isNew: !existsSync(join(root, readmeFile()))};
  });
  ipcMain.handle('crewsync:readme-save', (_e, text: unknown): Answer => {
    if (typeof text !== 'string' || !text.trim() || text.length > 200_000) return {ok: false, error: 'There is nothing to save'};
    const secret = looksSecret(text);
    if (secret) return {ok: false, error: `This looks like it has ${secret} in it. Take it out first.`};
    try {
      o.replace('Before writing the README', readmeFile(), Buffer.from(text));
      return {ok: true};
    } catch (e) {
      return {ok: false, error: `Could not save it: ${(e as Error).message}`};
    }
  });

  ipcMain.handle('crewsync:tidy-options', (_e, path: unknown) => (typeof path === 'string' && rules.allows(path) ? tidyOptions(path, f => read(f, 100_000)) : {}));
}
