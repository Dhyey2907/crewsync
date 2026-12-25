import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {editClashes, parseAhead} from '@crewsync/shared';
import {readDiff, unfinished, atStart} from '../electron/ahead/unfinished';
import {breaks, brokenShapes, offers, say, stillBroken, usesOf} from '../electron/ahead/shapes';
import {addEmpty, installCommand, installed, namesIn, settingNames} from '../electron/ahead/laptop';
import {bundleParts, readBundle, Slices} from '../electron/ahead/bundle';

const put = (root: string, files: Record<string, string>) => {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), {recursive: true});
    writeFileSync(join(root, p), t);
  }
};
const folder = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'ahead-'));
  put(root, files);
  return root;
};
const git = (root: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], {cwd: root, stdio: 'pipe'}).toString();
const ten = Array.from({length: 10}, (_, i) => `line ${i + 1}`).join('\n') + '\n';

test('unfinished changes: two laptops with the same start, and only real clashes', async () => {
  const a = folder({'a.txt': ten, 'b.txt': ten, 'gone.txt': 'x\n', 'pic.bin': 'a\0b'});
  git(a, 'init', '-q');
  git(a, 'add', '.');
  git(a, 'commit', '-qm', 'one');
  const b = mkdtempSync(join(tmpdir(), 'ahead-'));
  execFileSync('git', ['-c', 'core.autocrlf=false', 'clone', '-q', a, b], {stdio: 'pipe'});
  put(a, {'a.txt': ten.replace('line 3\n', 'mine\n'), 'b.txt': ten.replace('line 9\n', 'same\n'), 'new file.txt': 'one', 'secret.env': 'x', 'pic.bin': 'a\0c'});
  rmSync(join(a, 'gone.txt'));
  // Ben has saved part of it in Git, but not sent it: still unfinished for the others.
  put(b, {'a.txt': ten.replace('line 3\n', 'theirs\n')});
  git(b, 'commit', '-qam', 'two');
  put(b, {'b.txt': ten.replace('line 9\n', 'same\n').replace('line 1\n', 'top\n'), 'new file.txt': 'two', 'pic.bin': 'a\0d'});
  const ok = (p: string) => p !== 'secret.env';
  const [ua, ub] = [(await unfinished(a, 'room', ok))!, (await unfinished(b, 'room', ok))!];
  assert.deepEqual(ua.files.map(f => f.path).sort(), ['a.txt', 'b.txt', 'gone.txt', 'new file.txt', 'pic.bin']);
  assert.deepEqual(editClashes(ua.files, [{who: 'b', edits: ub.files}]).map(c => [c.path, c.mine[0]]).sort(), [['a.txt', 3], ['new file.txt', 0], ['pic.bin', 1]]);
  assert.ok(parseAhead({kind: 'a_status', edits: ua.files, shapes: null, installed: null, names: null}), 'what is sent is what is accepted');
  assert.equal(JSON.stringify(ua).includes('mine'), false, 'no code in it');
  assert.equal((await atStart(a, ua.base, 'gone.txt'))!.toString(), 'x\n');
  assert.equal(await atStart(a, ua.base, 'new file.txt'), null);
  assert.equal(await unfinished(folder({}), 'room', ok), null, 'no Git');
  for (const d of [a, b]) rmSync(d, {recursive: true, force: true});
});

test('a changed line that looks like a header is not one', () => {
  const m = readDiff('diff --git a/x.md b/x.md\n--- a/x.md\n+++ b/x.md\n@@ -1 +1 @@\n--- a/y.md\n+++ b/y.md\n@@ -5,0 +6,2 @@\n+a\n+b\n', 'r');
  assert.deepEqual([...m.keys()], ['x.md']);
  assert.deepEqual(m.get('x.md')!.map(e => [e.from, e.count]), [[1, 1], [5, 0]]);
});

test('what a file offers is read from its text', () => {
  const o = offers(
    'x.ts',
    `// export function not(a) {}
export async function load<T extends {a: string}>(id: string, opts: {deep?: boolean} = {}, ...rest: string[]): Promise<T> { return ")" as any }
export const add = (a: number, b = 2) => a + b;
export const pick = ({id, size = 3}: Props) => id;
export const cb = (done: (e: Error, x: number) => void) => {};
export const LIMIT = (1 + 2);
export interface User {
  id: string;
  name?: string;
  nested: {a: string; b: number};
  run(): void;
}
export type Pair = {a: string, b?: number};
export type Kind = 'a' | 'b';
export class Shop { private x = 1; constructor(private api: Api, name?: string) {} }
function hidden(a) {}
export {hidden as shown};
export default function App(props: P) {}
`,
  );
  assert.deepEqual(
    [...o].map(([n, s]) => say(n, s)),
    ['load(id, opts?, ...rest)', 'add(a, b?)', 'pick({id, size?})', 'cb(done)', 'LIMIT', 'User {id, name?, nested, run}', 'Pair {a, b?}', 'Kind', 'Shop(api, name?)', 'default(props)', 'shown(a)'],
  );
  assert.deepEqual([...offers('x.py', 'def go(a, b=1, *args, c, **kw):\n  pass\nclass Car(Base):\n  def inner(self): pass\n')].map(([n, s]) => say(n, s)), ['go(a, b?, ...args, c?)', 'Car']);
});

test('only changes that break a user are reported', () => {
  const f = (was: string, now: string, path = 'x.ts') => brokenShapes(path, was, now).length;
  assert.equal(f('export function a(x) {}', 'export function a(x, y) {}'), 1, 'a new thing is needed');
  assert.equal(f('export function a(x) {}', 'export function a(x, y = 1) {}'), 0);
  assert.equal(f('export function a(x, y) {}', 'export function a(x) {}'), 1);
  assert.equal(f('export function a(x, y) {}', 'export function a(y, x) {}'), 1, 'other order');
  assert.equal(f('export function a(user) {}', 'export function a(person) {}'), 0, 'a name inside');
  assert.equal(f('def a(user): pass', 'def a(person): pass', 'x.py'), 1, 'Python calls it by name');
  assert.equal(f('export function a({x, y}) {}', 'export function a({x}) {}'), 1);
  assert.equal(f('export type A = {x: 1}', 'export type A = {x: 1; y?: 2}'), 0);
  assert.equal(f('export type A = {x: 1}', 'export type A = {x: 1; y: 2}'), 1);
  assert.equal(f('export const a = 1', ''), 1);
  assert.equal(f('export const a = 1', "export * from './b'"), 0);
  assert.equal(f('export const a = (x) => x', 'export const a = memo((x, y) => x)'), 0, 'not sure: quiet');
  assert.equal(brokenShapes('x.ts', 'export const a = 1', null)[0].after, null);
  assert.equal(breaks({kind: 'function', parts: ['a']}, {kind: 'value', parts: null}), false);
});

test('the place that uses it is found, by its own name there', () => {
  const files = new Set(['src/api.ts', 'src/app.ts', 'm/api.py', 'm/app.py']);
  const at = (text: string, name = 'load', path = 'src/app.ts', target = 'src/api.ts') => usesOf(path, text, target, name, files)?.line ?? null;
  assert.equal(at("import {load} from './api';\n// load it\n\nload(1);\n"), 4);
  assert.equal(at("import {\n  load as get,\n} from './api';\nconst load = 1;\nget(1);\n"), 5);
  assert.equal(at("import {save} from './api';\nload(1);\n"), null, 'another load');
  assert.equal(at("import * as api from './api';\napi.load(1);\n"), 2);
  assert.equal(at("import * as api from './api';\napi.save(1);\n"), null);
  assert.equal(at("import App from './api';\nrender(App);\n", 'default'), 2);
  assert.equal(at("const {load} = require('./api');\nload();\n"), 2);
  assert.equal(at("export {load} from './api';\n"), 1);
  assert.equal(at("import {load} from 'api';\nload(1);\n"), null, 'a package');
  assert.equal(at('from .api import load, save\n\nload(1)\n', 'load', 'm/app.py', 'm/api.py'), 3);
});

test('a change that arrived is only reported where it is still used the old way', () => {
  const files = new Set(['a.ts', 'b.ts']);
  const now = offers('a.ts', 'export function load(id, options, x = 1) {}').get('load');
  const at = (code: string, touched: boolean) => stillBroken(now, usesOf('b.ts', `import {load} from './a';\n${code}`, 'a.ts', 'load', files)!, touched);
  assert.equal(at('load(1)', true), true, 'too few');
  assert.equal(at('load(1, {a: 1, b: 2})', true), false, 'put right');
  assert.equal(at('load(1, 2, 3, 4)', true), true, 'too many');
  assert.equal(at('load(...all)', true), false);
  assert.equal(at('load(1, 2)', false), true, 'nobody has looked at this file yet');
  assert.equal(stillBroken(undefined, usesOf('b.ts', "import {load} from './a';\nload()", 'a.ts', 'load', files)!, true), true, 'it is gone');
});

test('installed versions, and the command that changes one', () => {
  const root = folder({
    'package.json': JSON.stringify({dependencies: {react: '^18.0.0', '@x/y': '*', own: 'workspace:*', none: '1'}}),
    'apps/web/package.json': JSON.stringify({devDependencies: {vite: '5', react: '18'}}),
    'node_modules/react/package.json': '{"version":"18.2.0"}',
    'node_modules/@x/y/package.json': '{"version":"1.0.0-beta.1"}',
    'apps/web/node_modules/react/package.json': '{"version":"19.0.0"}',
  });
  assert.deepEqual(installed(root).map(p => `${p.dir}|${p.name}@${p.version}`).sort(), ['apps/web|react@19.0.0', '|@x/y@1.0.0-beta.1', '|react@18.2.0']);
  const cmd = (o: Parameters<typeof installCommand>[1]) => installCommand(root, o, t => t, s => `'${s}'`);
  assert.deepEqual(cmd({dir: '', want: {name: 'react', version: '19.0.0'}}), {command: "npm install 'react@19.0.0'"});
  assert.deepEqual(cmd({dir: 'apps/web', want: {name: 'vite', version: '6.0.0'}}), {command: "npm --prefix 'apps/web' install -D 'vite@6.0.0'"});
  assert.deepEqual(cmd({dir: ''}), {command: 'npm install'});
  for (const want of [{name: 'evil', version: '1.0.0'}, {name: 'react', version: 'file:../x'}, {name: 'react', version: '1.0.0; calc'}, {name: 'constructor', version: '1.0.0'}]) assert.ok('error' in cmd({dir: '', want}), want.name);
  assert.ok('error' in cmd({dir: '../..'}));
  rmSync(root, {recursive: true});
});

test('settings: names only, and an empty line to fill in', () => {
  assert.deepEqual(namesIn('# X=1\nA=1\nexport B_2 = "x=y"\nnot a line\nghp_0123456789abcdefghijklmnopqrstuvwxyz=1\nA=2'), ['A', 'B_2']);
  const root = folder({'package.json': '{}', '.env': 'A=secret', '.env.example': 'EXAMPLE=1', 'web/package.json': '{}', 'web/.env.local': 'WEB=1'});
  assert.deepEqual(settingNames(root), [{name: 'A', file: '.env'}, {name: 'WEB', file: 'web/.env.local'}]);
  assert.deepEqual(addEmpty(root, 'NEW_ONE', 'web/.env.local'), {ok: true, file: 'web/.env.local'});
  assert.equal(readFileSync(join(root, 'web/.env.local'), 'utf8'), 'WEB=1\nNEW_ONE=\n');
  assert.equal(addEmpty(root, 'OTHER', '../../.env').file, '.env');
  assert.equal(addEmpty(root, 'OTHER', 'web/.bashrc').file, '.env');
  assert.equal(readFileSync(join(root, '.env'), 'utf8'), 'A=secret\nOTHER=\n');
  assert.equal(addEmpty(root, 'A\nEVIL', '.env').ok, false);
  rmSync(root, {recursive: true});
});

test('a bundle arrives whole, in any order, or not at all', () => {
  const files = [{path: 'a/b.bin', data: Buffer.alloc(400_000, 7), was: null}, {path: 'gone.txt', data: null, was: 'a'.repeat(64)}];
  const parts = bundleParts('12345678', 'try', files);
  assert.ok(parts.length > 1 && parts.every(p => parseAhead(p)));
  const s = new Slices();
  const last = parts.pop()!;
  for (const p of [...parts].reverse()) assert.equal(s.take('b', p), null);
  assert.equal(s.take('someone else', last), null);
  assert.deepEqual(s.take('b', last), files);
  assert.equal(readBundle('[{"path":"../x","data":"","was":null}]'), null);
  assert.equal(readBundle('[{"path":"a","data":"","was":null},{"path":"A","data":"","was":null}]'), null);
  assert.equal(readBundle('nonsense'), null);
});
