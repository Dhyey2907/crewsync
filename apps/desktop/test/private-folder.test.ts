// CrewSync's own files lie outside the project, move out of an old one, and never end up with a stranger's project.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {outsideDir, privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';
import {crewFolder, privateFolder, privatePath, settleProject} from '../electron/private-folder';

const top = mkdtempSync(join(tmpdir(), 'crewsync-private-'));
const make = (name: string) => {
  const dir = join(top, name);
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, 'app.js'), 'app');
  return dir;
};
const room = (dir: string) => join(privateDir(dir), 'room.json');

test('a project holds only its own files', () => {
  const dir = make('Trip Planner');
  settleProject(dir);
  crewFolder(dir);
  writeFileSync(join(privateFolder(dir, 'pictures'), 'a.png'), 'x');
  assert.deepEqual(readdirSync(dir), ['app.js']);
  assert.ok(privateDir(dir).startsWith(process.env.CREWSYNC_HOME!));
  assert.match(privatePath(dir, 'pictures', 'a.png'), /project-files\/trip-planner-[0-9a-f]{10}\/pictures\/a\.png$/);
  assert.notEqual(privateDir(dir), privateDir(join(top, 'other', 'Trip Planner')));
});

test('the files of an older version move out once, whole', () => {
  const dir = make('old');
  mkdirSync(join(dir, '.crewsync', 'restore', '1'), {recursive: true});
  writeFileSync(join(dir, '.crewsync', 'room.json'), '{"roomId":"r"}');
  writeFileSync(join(dir, '.crewsync', 'restore', '1', 'restore.json'), '{}');
  assert.equal(privateDir(dir), join(dir, '.crewsync'), 'until the app opens it, it is found in the old place');
  settleProject(dir);
  assert.deepEqual(readdirSync(dir), ['app.js']);
  assert.equal(readFileSync(room(dir), 'utf8'), '{"roomId":"r"}');
  assert.ok(existsSync(join(privateDir(dir), 'restore', '1', 'restore.json')));
  settleProject(dir);
  assert.ok(existsSync(room(dir)));
});

test('a renamed project keeps its room; a new one with an old name does not get it', async () => {
  const dir = make('first');
  settleProject(dir);
  writeFileSync(room(dir), 'r1');
  const moved = join(top, 'second');
  renameSync(dir, moved);
  settleProject(moved);
  assert.equal(readFileSync(room(moved), 'utf8'), 'r1');
  assert.equal(existsSync(outsideDir(dir)), false);
  rmSync(moved, {recursive: true});
  await new Promise(r => setTimeout(r, 50));
  make('second');
  settleProject(moved);
  assert.equal(existsSync(room(moved)), false);
});
