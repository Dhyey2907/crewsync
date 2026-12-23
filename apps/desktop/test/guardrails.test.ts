// Project brain, undo and the time machine on real folders. The undo hook is run as Claude Code runs it.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import type {PeerPayload} from '@crewsync/shared';
import {Brain, BRAIN_FILE} from '../electron/brain';
import {FileSync} from '../electron/files';
import {TimeMachine} from '../electron/time';
import {Undo} from '../electron/undo';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const HOOK = resolve(import.meta.dirname, '../../../packages/claude-plugin/hooks/undo.mjs');

function folder(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-back-'));
  mkdirSync(join(dir, '.crewsync'));
  writeFileSync(join(dir, '.crewsync', 'room.json'), JSON.stringify({relay: 'http://127.0.0.1:9', roomId: 'r', sharing: true}));
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), {recursive: true});
    writeFileSync(join(dir, path), text);
  };
  for (const [p, t] of Object.entries(files)) put(p, t);
  const get = (path: string) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path), 'utf8') : null);
  return {dir, put, get, del: (p: string) => rmSync(join(dir, p))};
}
type Folder = ReturnType<typeof folder>;

// ---------- brain ----------

test('the brain file is ours only, and leaves nothing behind', () => {
  const f = folder({'CLAUDE.md': 'my own rules\n'});
  const b = new Brain(f.dir);
  const notes = [{id: '1', kind: 'decision' as const, text: 'Dates are in UTC', by: 'a', at: 1}];
  const members = [{id: 'a', name: 'Ana'}] as never;
  b.update(notes, members, {brain: true, brainFile: false});
  assert.match(b.text(), /Dates are in UTC \(Ana/);
  assert.equal(existsSync(join(f.dir, '.claude')), false, 'no project file unless asked for');
  b.update(notes, members, {brain: true, brainFile: true});
  assert.match(f.get(BRAIN_FILE)!, /Kept by CrewSync[\s\S]*Dates are in UTC/);
  b.update(notes, members, {brain: true, brainFile: false});
  assert.equal(existsSync(join(f.dir, '.claude')), false, 'the empty folders go too');
  f.put(BRAIN_FILE, 'something of my own');
  b.update(notes, members, {brain: true, brainFile: true});
  b.remove();
  assert.equal(f.get(BRAIN_FILE), 'something of my own', "someone else's file is never touched");
  assert.equal(f.get('CLAUDE.md'), 'my own rules\n');
});

// ---------- undo ----------

let calls = 0;
/** One tool call of the AI, with the hook before and after it. */
function ai(f: Folder, tool: string, input: Record<string, string>, work: () => void, session = 's1') {
  const hook = (event: string, more: object) => {
    const r = spawnSync(process.execPath, [HOOK], {input: JSON.stringify({cwd: f.dir, session_id: session, hook_event_name: event, ...more}), encoding: 'utf8', env: {...process.env, CREWSYNC_PROJECT: ''}});
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout + r.stderr, '');
  };
  if (tool === 'prompt') return hook('UserPromptSubmit', input);
  const id = `toolu_${++calls}`;
  hook('PreToolUse', {tool_name: tool, tool_input: input, tool_use_id: id});
  work();
  hook('PostToolUse', {tool_name: tool, tool_input: input, tool_use_id: id});
}
const edit = (f: Folder, path: string, text: string) => ai(f, 'Edit', {file_path: join(f.dir, path)}, () => f.put(path, text));
function undoOf(f: Folder) {
  const withdrawn: unknown[] = [];
  const sync = new FileSync(f.dir, () => {}, () => {}, () => {});
  return {sync, withdrawn, undo: new Undo(f.dir, () => sync, x => withdrawn.push(...x))};
}

test('one click takes back a whole turn: changed, made and deleted files; and it can be put back', () => {
  const f = folder({'a.ts': 'one\n', 'old.ts': 'old\n'});
  ai(f, 'prompt', {prompt: 'Rename   things'}, () => {});
  edit(f, 'a.ts', 'two\n');
  edit(f, 'a.ts', 'three\n');
  edit(f, 'src/new.ts', 'new\n');
  ai(f, 'Bash', {command: 'rm old.ts'}, () => f.del('old.ts'));
  ai(f, 'Edit', {file_path: join(f.dir, 'a.ts')}, () => {}); // changed nothing: not recorded
  const {undo, withdrawn} = undoOf(f);
  const [t, ...more] = undo.list();
  assert.equal(more.length, 0);
  assert.equal(t.text, 'Rename things');
  assert.deepEqual(t.files, [{path: 'a.ts', kind: 'changed', state: 'ready'}, {path: 'src/new.ts', kind: 'made', state: 'ready'}, {path: 'old.ts', kind: 'deleted', state: 'ready'}]);
  assert.deepEqual(undo.undoTurn(t.id, 'ask'), {ok: true, done: 3, since: []});
  assert.deepEqual([f.get('a.ts'), f.get('src/new.ts'), f.get('old.ts')], ['one\n', null, 'old\n']);
  assert.equal((withdrawn[0] as {path: string}).path, 'src/new.ts');
  assert.equal(undo.list()[0].canPutBack, true);
  assert.equal(undo.putBack(t.id).done, 3);
  assert.deepEqual([f.get('a.ts'), f.get('src/new.ts'), f.get('old.ts')], ['three\n', 'new\n', null]);
  assert.equal(undo.undoTurn(t.id, 'ask').done, 3, 'and undone again');
});

test('a file changed since is not undone without asking', () => {
  const f = folder({'a.ts': 'one\n', 'b.ts': 'one\n'});
  ai(f, 'prompt', {prompt: 'x'}, () => {});
  edit(f, 'a.ts', 'ai\n');
  edit(f, 'b.ts', 'ai\n');
  f.put('a.ts', 'mine, on top\n');
  const {undo, sync} = undoOf(f);
  const id = undo.list()[0].id;
  assert.deepEqual(undo.undoTurn(id, 'ask'), {ok: false, done: 0, since: ['a.ts']});
  assert.deepEqual([f.get('a.ts'), f.get('b.ts')], ['mine, on top\n', 'ai\n'], 'nothing happened yet');
  assert.deepEqual(undo.undoTurn(id, 'rest'), {ok: true, done: 1, since: ['a.ts']});
  assert.deepEqual([f.get('a.ts'), f.get('b.ts')], ['mine, on top\n', 'one\n']);
  assert.equal(undo.undoTurn(id, 'all').ok, true);
  assert.equal(f.get('a.ts'), 'one\n');
  assert.ok(sync.goBack(sync.restorePoints()[0].id));
  assert.equal(f.get('a.ts'), 'mine, on top\n', 'the later change is in the restore point');
});

test('my edit between two AI edits counts as changed since', () => {
  const f = folder({'a.ts': 'one\n'});
  ai(f, 'prompt', {prompt: 'x'}, () => {});
  edit(f, 'a.ts', 'ai 1\n');
  f.put('a.ts', 'ai 1 and mine\n');
  edit(f, 'a.ts', 'ai 2 and mine\n');
  const {undo} = undoOf(f);
  assert.deepEqual(undo.undoTurn(undo.list()[0].id, 'ask').since, ['a.ts']);
});

test('secret files are never copied, secrets in a request are not kept, and the switch works', () => {
  const f = folder({'.env': 'A=1\n', 'a.ts': 'one\n'});
  ai(f, 'prompt', {prompt: 'my password is hunter2'}, () => {});
  edit(f, '.env', 'A=2\n');
  edit(f, 'a.ts', 'two\n');
  const {undo} = undoOf(f);
  assert.deepEqual(undo.list().map(t => [t.text, t.files.map(x => x.path)]), [['', ['a.ts']]]);
  assert.equal(f.get('.crewsync/undo/.gitignore'), '*\n');
  const off = folder({'a.ts': 'one\n'});
  off.put('.crewsync/room.json', JSON.stringify({relay: 'x', roomId: 'r', sharing: true, undo: false}));
  edit(off, 'a.ts', 'two\n');
  assert.equal(existsSync(join(off.dir, '.crewsync', 'undo')), false);
});

test("a teammate's request finds the right change, and nothing when it is too old", () => {
  const f = folder({'a.ts': 'one\n'});
  ai(f, 'prompt', {prompt: 'x'}, () => {});
  edit(f, 'a.ts', 'two\n');
  const {undo} = undoOf(f);
  assert.equal(undo.find('a.ts', Date.now() - 5 * 60_000), null);
  const id = undo.find('a.ts', Date.now())!;
  assert.equal(undo.undoOne(id, 'a.ts', 'ask').ok, true);
  assert.equal(f.get('a.ts'), 'one\n');
});

test('the undo travels: a change goes out as an edit, a made file is offered for removal', async () => {
  const a = folder({'a.ts': 'one\n'});
  const b = folder({'a.ts': 'one\n'});
  let A: FileSync, B: FileSync;
  const undoB = new Undo(b.dir, () => B, () => {});
  A = new FileSync(a.dir, p => setImmediate(() => (B.onPeer('ana', p), p.kind === 'withdrawn' && undoB.withdrawn('ana', p.files))), () => {}, () => {});
  B = new FileSync(b.dir, (p: PeerPayload) => setImmediate(() => A.onPeer('ben', p)), () => {}, () => {});
  A.start();
  B.start();
  const undo = new Undo(a.dir, () => A, x => A.withdraw(x));
  ai(a, 'prompt', {prompt: 'x'}, () => {});
  edit(a, 'a.ts', 'ai\n');
  edit(a, 'new.ts', 'made\n');
  edit(a, 'later.ts', 'never brought in\n');
  await wait(1500);
  B.bringIn(B.view().inbox.filter(e => e.path !== 'later.ts').map(e => e.id));
  assert.deepEqual([b.get('a.ts'), b.get('new.ts')], ['ai\n', 'made\n']);
  assert.equal(undo.undoTurn(undo.list()[0].id, 'ask').done, 3);
  await wait(1500);
  assert.deepEqual(B.view().inbox.map(e => [e.path, e.status]), [['a.ts', 'ready']], 'later.ts no longer waits');
  B.bringIn(B.view().inbox.map(e => e.id));
  assert.equal(b.get('a.ts'), 'one\n');
  assert.deepEqual(undoB.leftovers().map(l => [l.path, l.from]), [['new.ts', 'ana']]);
  undoB.withdrawn('ana', [{path: '../x', was: 'a'.repeat(64)}, {path: '.crewsync/room.json', was: 'b'.repeat(64)}, 7]);
  assert.equal(undoB.leftovers().length, 1, 'odd requests are ignored');
  undoB.answerLeftover('new.ts', true);
  assert.equal(b.get('new.ts'), null);
  A.stop();
  B.stop();
});

// ---------- time machine ----------

function machine(f: Folder, o?: {maxBytes: number; maxFiles: number; settle: number; every: number}) {
  const sync = new FileSync(f.dir, () => {}, () => {}, () => {});
  const awayLog: boolean[] = [];
  const t: TimeMachine = new TimeMachine(f.dir, () => sync, () => awayLog.push(!!t.away()), () => {}, o ?? {maxBytes: 200_000_000, maxFiles: 5000, settle: 150, every: 0});
  after(() => t.stop()); // also when a test fails, or its watcher keeps the run alive
  return {t, sync, awayLog};
}

test('look at an earlier moment and come back: nothing is lost, .git and secrets are untouched', async () => {
  const f = folder({
    'a.ts': 'one\n', 'gone.ts': 'will be deleted\n', '.gitignore': 'dist/\n', 'dist/out.js': 'built 1\n', '.env': 'A=1\n', '.git/HEAD': 'ref\n',
    'pkg/.gitignore': 'local.txt\n', 'pkg/local.txt': 'nested 1\n', 'key.ts': 'const k = "sk-ant-abcdefghijklmnopqrstuvwxyz123";\n',
  });
  const {t, awayLog} = machine(f);
  t.start();
  await wait(600);
  const moment = Date.now();
  await wait(1200);
  f.put('a.ts', 'two\n');
  f.del('gone.ts');
  f.put('src/new.ts', 'new\n');
  for (const [p, x] of [['dist/out.js', 'built 2\n'], ['.env', 'A=2\n'], ['.git/HEAD', 'ref 2\n'], ['pkg/local.txt', 'nested 2\n']]) f.put(p, x);
  await wait(50);
  assert.deepEqual(await t.goTo(moment), {ok: true, changed: 3, left: []});
  assert.deepEqual([f.get('a.ts'), f.get('gone.ts'), f.get('src/new.ts')], ['one\n', 'will be deleted\n', null]);
  assert.deepEqual([f.get('dist/out.js'), f.get('.env'), f.get('.git/HEAD'), f.get('pkg/local.txt')], ['built 2\n', 'A=2\n', 'ref 2\n', 'nested 2\n']);
  const kept = readdirSync(join(f.dir, '.crewsync', 'time', 'snaps')).map(x => readFileSync(join(f.dir, '.crewsync', 'time', 'snaps', x), 'utf8'));
  for (const s of kept) for (const p of ['.env', 'dist/out.js', 'key.ts', 'pkg/local.txt', '.git/HEAD']) assert.equal(p in JSON.parse(s).files, false, p);
  assert.equal((await t.goTo(moment)).ok, false, 'already away');
  const again = machine(f); // the app was closed and opened again meanwhile
  assert.equal(again.t.view().away?.changed, 3);
  assert.equal((await again.t.comeBack()).ok, true);
  assert.deepEqual([f.get('a.ts'), f.get('gone.ts'), f.get('src/new.ts')], ['two\n', null, 'new\n']);
  assert.equal(t.view().away, null);
  assert.deepEqual(awayLog, [true]);
  t.stop();
});

test('what you change while looking back is kept, and "keep this version" makes the old one current', async () => {
  const f = folder({'a.ts': 'one\n', 'b.ts': 'one\n'});
  const {t, sync} = machine(f);
  t.start();
  await wait(500);
  const moment = Date.now();
  await wait(1200);
  f.put('a.ts', 'two\n');
  f.put('b.ts', 'two\n');
  await t.goTo(moment);
  f.put('a.ts', 'typed while away\n');
  f.put('fresh.ts', 'made while away\n');
  const r = await t.comeBack(true);
  assert.deepEqual([r.ok, r.saved], [true, 1]);
  assert.deepEqual([f.get('a.ts'), f.get('b.ts'), f.get('fresh.ts')], ['one\n', 'one\n', 'made while away\n']);
  const points = sync.restorePoints();
  const has = (label: RegExp, text: string) => points.some(p => label.test(p.label) && sync.savedIn(p.id, 'a.ts')?.toString() === text);
  assert.ok(has(/while looking back/, 'typed while away\n'));
  assert.ok(has(/Before keeping/, 'two\n'));
  t.stop();
});

test('a file the present snapshot could not keep is left alone', async () => {
  const f = folder({'a.ts': 'one\n', 'c.ts': 'one\n'});
  const {t} = machine(f);
  t.start();
  await wait(500);
  const moment = Date.now();
  await wait(1200);
  f.put('a.ts', 'two\n');
  f.put('c.ts', 'const k = "sk-ant-abcdefghijklmnopqrstuvwxyz123";\n'); // now holds a key: never saved
  const r = await t.goTo(moment);
  assert.deepEqual(r.left, ['c.ts']);
  assert.match(f.get('c.ts')!, /sk-ant/);
  assert.equal((await t.comeBack()).ok, true);
  assert.match(f.get('c.ts')!, /sk-ant/);
  t.stop();
});

test('snapshots also happen while something keeps changing', async () => {
  const f = folder({'log.txt': '0'});
  const {t} = machine(f);
  t.start();
  await wait(400);
  const before = t.view().snapshots;
  for (let i = 1; i < 30; i++) {
    f.put('log.txt', String(i));
    await wait(50); // never quiet for the 150 ms it takes to settle
  }
  assert.ok(t.view().snapshots > before);
  t.stop();
});

test('the size limit drops the oldest snapshots, and too many files is said plainly', async () => {
  const f = folder({'a.txt': 'x'});
  const {t} = machine(f, {maxBytes: 60_000, maxFiles: 5, settle: 50, every: 0});
  for (let i = 0; i < 8; i++) {
    f.put('a.txt', Array.from({length: 20_000}, () => String.fromCharCode(33 + Math.random() * 90)).join(''));
    await t.snapshotNow();
  }
  const v = t.view();
  assert.ok(v.bytes <= 60_000 && v.snapshots < 8 && v.snapshots >= 1, `${v.bytes} bytes, ${v.snapshots} snapshots`);
  for (let i = 0; i < 6; i++) f.put(`n${i}.txt`, 'x');
  await t.snapshotNow();
  assert.match(t.view().problem!, /too many/);
  assert.equal((await t.goTo(Date.now())).ok, false);
});
