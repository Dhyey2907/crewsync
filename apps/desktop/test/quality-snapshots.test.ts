// Bug snapshots: what gets in, how it travels, and where the receiver's copy lands.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isSafeFileName, parseQuality, parseSnapshot, type BugSnapshot, type QualityPayload} from '@crewsync/shared';
import {FileSync} from '../electron/files';
import {secretValues} from '../electron/quality/safe-text';
import {prepareSnapshot, SnapshotBox, snapshotParts} from '../electron/quality/snapshots';

const root = mkdtempSync(join(tmpdir(), 'crewsync-snap-'));
const project = join(root, 'project');
const outside = join(root, 'outside');
mkdirSync(join(project, 'src'), {recursive: true});
mkdirSync(join(project, 'dist'));
mkdirSync(outside);
writeFileSync(join(project, '.gitignore'), 'dist/\n');
writeFileSync(join(project, '.env'), 'DB_PASSWORD=hunter2hunter2\n');
writeFileSync(join(project, 'src', 'a.ts'), 'export const a = 1;\n');
writeFileSync(join(project, 'src', 'leak.ts'), 'connect("hunter2hunter2");\n');
writeFileSync(join(project, 'src', 'key.ts'), 'const k = "sk-ant-abcdefghijklmnopqrstuvwxyz123";\n');
writeFileSync(join(project, 'src', 'pic.bin'), Buffer.from([1, 0, 2, 0]));
writeFileSync(join(project, 'dist', 'x.js'), 'built\n');
writeFileSync(join(outside, 'private.txt'), 'private\n');
symlinkSync(outside, join(project, 'link'), 'junction');

const rules = new FileSync(project, () => {}, () => {}, () => {});
const prepare = (files: string[], terminal = '') =>
  prepareSnapshot(project, {error: 'It breaks: hunter2hunter2', steps: '1. open', terminal, files}, p => rules.readShareable(p), secretValues(project, {}));
const P = (p: QualityPayload) => parseQuality(JSON.parse(JSON.stringify(p))) as Extract<QualityPayload, {kind: 'q_snapshot'}>;
const box = () => new SnapshotBox(mkdtempSync(join(root, 'box-')), p => rules.refuses(p));

test('only safe files get in, and the person is told what was left out', () => {
  const d = prepare(['src/a.ts', 'src/leak.ts', 'src/key.ts', 'src/pic.bin', 'dist/x.js', '.env', 'link/private.txt', '../outside/private.txt', 'gone.ts'], '\x1b[31mpassword hunter2hunter2\x1b[0m');
  assert.deepEqual(d.snapshot.files, [{path: 'src/a.ts', text: 'export const a = 1;\n'}]);
  assert.deepEqual(d.leftOut.map(f => f.path).sort(), ['../outside/private.txt', '.env', 'dist/x.js', 'gone.ts', 'link/private.txt', 'src/key.ts', 'src/leak.ts', 'src/pic.bin']);
  const all = JSON.stringify(d.snapshot);
  assert.equal(/hunter2|sk-ant|private\\n|x1b/.test(all), false);
  assert.match(d.snapshot.terminal, /^password /);
});

test('a big one travels in parts, in any order, and lands in a folder of its own', () => {
  writeFileSync(join(project, 'src', 'big.ts'), `// ${'é'.repeat(300_000)}\n`);
  const d = prepare(['src/a.ts', 'src/big.ts']);
  const parts = snapshotParts('s1', d.snapshot);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(JSON.stringify(p).length < 400_000, 'fits what the relay passes on');
  const b = box();
  const answers = [...parts].reverse().map(p => b.take('ben', 'Ben', 'room', P(p)));
  assert.deepEqual(answers.at(-1), {ok: true});
  assert.ok(answers.slice(0, -1).every(a => a === null));
  const [s] = b.list('room');
  assert.equal(s.fromName, 'Ben');
  assert.equal(s.seen, false);
  assert.deepEqual(b.list('another room'), []);
  const o = b.open(s.id)!;
  assert.deepEqual(o.snapshot, d.snapshot, 'exactly what the sender looked at');
  assert.equal(readFileSync(join(o.folder, 'files', 'src', 'a.ts'), 'utf8'), 'export const a = 1;\n');
  assert.equal(b.list('room')[0].seen, true);
  b.remove(s.id);
  assert.equal(existsSync(o.folder), false);
  b.remove('..');
  assert.ok(existsSync(project));
});

test('a snapshot that tries to write elsewhere, or holds a secret, is refused whole', () => {
  const raw = (files: BugSnapshot['files']): BugSnapshot => ({error: 'x', steps: '', terminal: '', files});
  for (const path of ['../x.ts', '/x.ts', 'C:/x.ts', 'a/../../x', 'a\\x.ts', 'con.txt', 'x.ts.', 'x.ts:stream', '.git/hooks/post-checkout']) {
    const b = box();
    const r = b.take('eve', 'Eve', 'room', P(snapshotParts('s', raw([{path, text: 'x'}]))[0]));
    assert.equal(r?.ok, false, path);
    assert.deepEqual(b.list('room'), [], path);
  }
  const b = box();
  assert.equal(b.take('eve', 'Eve', 'room', P(snapshotParts('s', raw([{path: 'k.ts', text: 'sk-ant-abcdefghijklmnopqrstuvwxyz123'}]))[0]))?.ok, false);
  assert.equal(parseSnapshot(JSON.stringify(raw([{path: 'A.ts', text: ''}, {path: 'a.ts', text: ''}]))), null, 'two names that are one file on Windows');
  assert.equal(isSafeFileName('src/app/[id]/page.tsx'), true);
});

test('unfinished snapshots do not pile up', () => {
  const b = box();
  const part = (id: string) => P({kind: 'q_snapshot', id, part: 0, parts: 5, data: 'eA=='});
  for (let i = 0; i < 4; i++) assert.equal(b.take('eve', 'Eve', 'room', part(`s${i}`)), null);
  assert.equal(b.take('eve', 'Eve', 'room', part('s9'))?.ok, false);
  assert.equal(readdirSync(root).filter(n => n.startsWith('box-')).length > 0, true);
});
