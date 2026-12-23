import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {FileHistory, KEEP_PER_FILE, ONE_EDIT} from '../electron/history';
import {folderName, placeFor, projectsIn, suggestedFolder} from '../electron/project-folders';
import {writeZip} from '../electron/zip';

const temp = () => realpathSync.native(mkdtempSync(join(tmpdir(), 'crewsync-saving-')));

test('a project name becomes a folder every system accepts', () => {
  assert.equal(folderName('  Trip: planner?  '), 'Trip planner');
  assert.equal(folderName('../../evil'), 'evil');
  assert.equal(folderName('C:\\Windows'), 'C Windows');
  assert.equal(folderName('dots...'), 'dots');
  for (const bad of ['', '..', '   ', 'CON', 'nul.txt', '???']) assert.equal(folderName(bad), null, bad);
});

test('new projects never land in a folder that is already there, and hidden folders are not projects', () => {
  const t = temp();
  mkdirSync(join(t, 'Shop'));
  mkdirSync(join(t, '.cache'));
  assert.equal(placeFor(t, 'Shop').ok, false);
  assert.deepEqual(placeFor(t, 'Blog'), {ok: true, dir: join(t, 'Blog')});
  assert.deepEqual(projectsIn(t), [join(t, 'Shop')]);
  assert.deepEqual(projectsIn(join(t, 'gone')), []);
});

test('the suggested place is not one that is copied to a cloud', () => {
  assert.equal(suggestedFolder(join('x', 'Documents'), 'home'), join('x', 'Documents', 'CrewSync'));
  assert.equal(suggestedFolder(join('x', 'OneDrive', 'Documents'), 'home'), join('home', 'CrewSync'));
});

test('history keeps what a file was, groups quick saves, and skips secrets', () => {
  const [p, store] = [temp(), temp()];
  let now = 1_000_000;
  const h = new FileHistory(p, store, f => f !== '.env', undefined, () => now);
  mkdirSync(join(store, 'versions'));
  const put = (text: string, file = 'a.txt') => (writeFileSync(join(p, file), text), h.keep(file));
  assert.equal(put('one'), true);
  assert.equal(put('one'), false, 'unchanged is no version');
  now += 1000;
  put('two');
  now += 1000;
  put('three');
  assert.equal(h.versions('a.txt').length, 2, 'two and three are one edit; how it was before stays');
  now += ONE_EDIT;
  put('four');
  assert.deepEqual(h.versions('a.txt').map(v => h.read('a.txt', v.hash)!.toString()), ['four', 'three', 'one']);
  assert.equal(put('X=1', '.env'), false);
  assert.equal(put('const k = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"', 'k.ts'), false);
  assert.equal(h.keep('../outside.txt'), false);
  assert.equal(h.read('b.txt', h.versions('a.txt')[0].hash), null, 'only versions of that file');
  rmSync(join(p, 'a.txt'));
  h.keep('a.txt');
  assert.equal(h.files()[0].isGone, true);
  assert.equal(h.versions('a.txt').length, 3, 'a deleted file can still be brought back');
  for (let i = 0; i < 60; i++) {
    now += ONE_EDIT;
    put(`v${i}`);
  }
  assert.equal(h.versions('a.txt').length, KEEP_PER_FILE);
  assert.deepEqual(h.versions('constructor'), []);
});

test('the zip opens elsewhere, with folders, accents and empty files', async () => {
  const [p, out] = [temp(), temp()];
  mkdirSync(join(p, 'src'));
  writeFileSync(join(p, 'src', 'café.txt'), 'hello '.repeat(5000));
  writeFileSync(join(p, 'empty.txt'), '');
  const zip = join(out, 'p.zip');
  assert.equal(await writeZip(zip, p, 'My app', ['src/café.txt', 'empty.txt', 'gone.txt']), 2);
  if (process.platform === 'win32') {
    execFileSync('powershell', ['-NoProfile', '-Command', 'Expand-Archive -LiteralPath $env:ZIP -DestinationPath $env:TO'], {env: {...process.env, ZIP: zip, TO: join(out, 'x')}});
    assert.equal(readFileSync(join(out, 'x', 'My app', 'src', 'café.txt'), 'utf8'), 'hello '.repeat(5000));
    assert.equal(readFileSync(join(out, 'x', 'My app', 'empty.txt'), 'utf8'), '');
  }
});
