import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {OpenProjects, projectKey, readOpen, sendTo, type Command} from '../electron/projects';
import {cleanSummary, emptySummary} from '../electron/summary';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const folder = () => {
  const home = mkdtempSync(join(tmpdir(), 'crewsync-projects-'));
  const dir = (n: string) => {
    mkdirSync(join(home, n), {recursive: true});
    return join(home, n);
  };
  return {home, dir};
};

test('open projects find each other, talk, and one of them does the shared jobs', async () => {
  const {home, dir} = folder();
  const got: Command[] = [];
  const a = new OpenProjects(home, dir('a'), () => undefined, () => undefined);
  await wait(5);
  const b = new OpenProjects(home, dir('b'), c => got.push(c), () => undefined);
  a.start();
  b.start();
  await wait(400);
  assert.deepEqual(a.view().map(p => p.summary.project), ['a', 'b']);
  assert.equal(a.isFirst(), true);
  assert.equal(b.isFirst(), false);
  b.update({summary: {...emptySummary('b'), unread: 3}});
  await wait(500);
  assert.equal(a.view()[1].summary.unread, 3);
  assert.equal(await a.send(b.key, {cmd: 'show'}), true);
  assert.equal(await a.send(b.key, {cmd: 'link', link: 'crewsync://join?x'}), true);
  assert.deepEqual(got, [{cmd: 'show'}, {cmd: 'link', link: 'crewsync://join?x'}]);
  // Without the token from the person's own folder, nothing happens.
  const entry = readOpen(home).find(e => projectKey(e.dir) === b.key)!;
  assert.equal(await sendTo({...entry, token: 'guess'}, {cmd: 'quit'}), false);
  assert.equal(got.length, 2);
  a.stop();
  await wait(400);
  assert.equal(b.isFirst(), true);
  assert.deepEqual(b.recent().map(r => r.name), ['a']);
  b.stop();
});

test('a project left behind by a crash goes from the list, even if its process number is in use again', async () => {
  const {home, dir} = folder();
  mkdirSync(join(home, 'open-projects'), {recursive: true});
  const ghost = (name: string, pid: number) =>
    writeFileSync(
      join(home, 'open-projects', `${projectKey(dir(name))}.json`),
      JSON.stringify({pid, dir: dir(name), pipe: '\\\\.\\pipe\\crewsync-nobody', token: 'x', startedAt: 1, visible: true, summary: emptySummary(name)}),
    );
  ghost('dead', 999_999);
  ghost('reused', process.pid);
  const a = new OpenProjects(home, dir('a'), () => undefined, () => undefined);
  a.start();
  assert.deepEqual(a.view().map(p => p.summary.project), ['a', 'reused']);
  assert.equal(existsSync(join(home, 'open-projects', `${projectKey(dir('dead'))}.json`)), false);
  await wait(6000);
  assert.deepEqual(a.view().map(p => p.summary.project), ['a']);
  assert.equal(a.isFirst(), true);
  a.stop();
});

test('money spent today is added up over projects, for today only', () => {
  const {home, dir} = folder();
  const a = new OpenProjects(home, dir('a'), () => undefined, () => undefined);
  const b = new OpenProjects(home, dir('b'), () => undefined, () => undefined);
  const c = new OpenProjects(home, dir('c'), () => undefined, () => undefined);
  a.saveSpent(1);
  b.saveSpent(2.5);
  c.saveSpent(9, 'Mon Jan 01 2024');
  assert.equal(a.spentElsewhere(), 2.5);
  assert.equal(b.spentElsewhere(), 1);
  assert.ok(readFileSync(join(home, 'spent-today', `${a.key}.json`), 'utf8').includes('"total":1'));
});

test('a summary from another window is cut to size', () => {
  assert.equal(cleanSummary(null), null);
  assert.equal(cleanSummary({project: 5}), null);
  const s = cleanSummary({project: 'x', unread: 1e9, crew: [{name: 'n'.repeat(500), tone: 'evil'}], needsYou: 'no', spent: -4})!;
  assert.equal(s.unread, 999);
  assert.equal(s.crew[0].name.length, 60);
  assert.equal(s.crew[0].tone, 'neutral');
  assert.deepEqual(s.needsYou, []);
  assert.equal(s.spent, 0);
});
