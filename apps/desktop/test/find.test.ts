import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {searchFiles, unusedFiles} from '../electron/find';
import {addError} from '../electron/left-notes';
import {readLimits, readWatches} from '../electron/left-notes';
import {searchRoom} from '../src/search';
import type {RoomState} from '@crewsync/shared';

const project = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'crewsync-find-'));
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), {recursive: true});
    writeFileSync(join(root, p), t);
  }
  return {root, files: Object.keys(files)};
};

test('search finds file names and lines, accents and all, and stops when it is old', async () => {
  const p = project({'src/café.ts': 'x', 'src/a.ts': 'const one = 1;\n// The Café opens at nine\n', 'pic.png': 'cafe', 'package-lock.json': 'cafe'});
  assert.deepEqual(await searchFiles(p.root, p.files, 'cafe opens', () => false), [{path: 'src/a.ts', line: 2, text: '// The Café opens at nine'}]);
  assert.deepEqual((await searchFiles(p.root, p.files, 'CAFE', () => false)).map(h => `${h.path}:${h.line}`), ['src/café.ts:0', 'src/a.ts:2']);
  assert.deepEqual(await searchFiles(p.root, p.files, 'c', () => false), []);
  assert.deepEqual(await searchFiles(p.root, p.files, 'nine', () => true), []);
});

test('unused files: only what nothing mentions, never what a tool finds by itself', async () => {
  const p = project({
    'index.html': '<img src="logo.png"><script src="main.js"></script>',
    'main.js': "import {a} from './used.js';\nconst w = load('by-name');",
    'used.js': 'export const a = 1;',
    'by-name.js': 'x',
    'OldThing.js': '// OldThing is only named in itself',
    'logo.png': 'x',
    'old-logo.png': 'xxxx',
    'src/pages/hidden.tsx': 'x',
    'src/x.test.ts': 'x',
    'vite.config.js': 'x',
    'README.md': 'x',
    'with space.png': 'x',
  });
  assert.deepEqual((await unusedFiles(p.root, p.files)).map(f => f.path).sort(), ['OldThing.js', 'old-logo.png']);
});

test('errors from the app: counted once, without the query of an address', () => {
  const raw = {message: "Uncaught TypeError: x is null at https://localhost:1/a.js?token=abc", source: 'http://localhost:1/a.js?v=1', line: 4, page: 'http://localhost:1/shop?key=1'};
  let l = addError([], raw, 1);
  l = addError(l, raw, 2);
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].text, l[0].at, l[0].page, l[0].count], ['TypeError: x is null at https://localhost:1/a.js', '/a.js:4', '/shop', 2]);
  for (let i = 0; i < 50; i++) l = addError(l, {...raw, message: `e${i}`}, 3);
  assert.equal(l.length, 30);
});

test('limits and things to wait for are only taken when they make sense', () => {
  assert.deepEqual(readLimits('{"five":{"used":91,"resets":5},"week":{"used":900},"at":1}'), {five: {used: 91, resets: 5}, week: null, at: 1});
  assert.equal(readLimits('nope'), null);
  const w = {kind: 'task', id: 'a', label: 'b', then: 'c', at: 10};
  assert.deepEqual(readWatches([w, {...w, kind: 'x'}, {...w, at: 1}, {...w, then: 'c'.repeat(900)}].map(x => JSON.stringify(x)).join('\n') + '\nhalf', 5), [w]);
});

test('the search box also finds changes, plans, skills and my own list', () => {
  const state = {roomId: 'r', members: [{id: 'a', name: 'Ana'}], notes: [], log: [], handoffs: [], claims: [], extras: {told: [{id: '1', by: 'a', text: 'The header is green', files: [], at: 1}], plans: [{id: '2', by: 'a', title: 'Header', text: 'make it green', at: 2, state: 'ok'}], skills: [{id: '3', title: 'Colours', text: 'green is #0a0', by: 'a', at: 3}]}} as unknown as RoomState;
  assert.deepEqual(searchRoom(state, 'a', 'green', [{id: '4', text: 'buy green tea', at: 4}]).map(h => h.kind), ['todo', 'skill', 'plan', 'told']);
});
