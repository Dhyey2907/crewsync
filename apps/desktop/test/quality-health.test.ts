// "Check everyone" on one laptop: real npm scripts in a temp project, no room and no windows.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseQuality, CHECK_OUTPUT_LIMIT} from '@crewsync/shared';
import {failingPart, HealthCheck, projectCommands} from '../electron/quality/health';
import {plainText, safeText, secretValues} from '../electron/quality/safe-text';

const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
function project(scripts: Record<string, string>, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-health-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({name: 'x', scripts}));
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t);
  return dir;
}

test('build passes, tests fail: green and red, with the failing part and no secrets', async () => {
  const dir = project(
    {build: 'node build.cjs', test: 'node t.cjs'},
    {
      'build.cjs': 'console.log("built")',
      't.cjs': `for (let i = 0; i < 500; i++) console.log('fine line ' + i);
console.error('Error: expected 3 trips but got 2');
console.log('db is ' + 'hunter2' + 'hunter2');
console.log('home is ' + require('os').homedir());
process.exit(1);`,
      '.env': 'DB_PASSWORD=hunter2hunter2\n',
    },
  );
  const h = new HealthCheck(dir, () => env, () => {});
  assert.equal(await h.start('1', 'ana'), true);
  const [build, tests] = h.run!.scripts;
  assert.equal(build.state, 'passed');
  assert.equal(build.output, undefined, 'nothing is shared about a script that passed');
  assert.equal(tests.state, 'failed');
  assert.match(tests.output!, /expected 3 trips but got 2/);
  assert.doesNotMatch(tests.output!, /fine line 10\b/);
  assert.doesNotMatch(tests.output!, /hunter2/);
  assert.equal(tests.output!.includes(homedir()), false, 'the Windows user name stays out');
});

test('never twice at the same time', async () => {
  const dir = project({test: 'node -e "setTimeout(()=>{},1500)"'});
  const h = new HealthCheck(dir, () => env, () => {});
  const first = h.start('1', 'ana');
  await wait(100);
  assert.equal(await h.start('2', 'ben'), false);
  await first;
  assert.equal(h.run!.id, '1');
  assert.equal(h.run!.scripts[0].state, 'missing');
  assert.equal(h.run!.scripts[1].state, 'passed');
});

test('a script that never ends is stopped, with everything it started', async () => {
  const dir = project(
    {test: 'node parent.cjs'},
    {
      'parent.cjs': "require('child_process').spawn(process.execPath, ['child.cjs'], {stdio: 'inherit'}); setInterval(() => {}, 1000);",
      'child.cjs': "const fs = require('fs'); setInterval(() => fs.writeFileSync('beat.txt', String(Date.now())), 200);",
    },
  );
  const h = new HealthCheck(dir, () => env, () => {}, 3000);
  const began = Date.now();
  await h.start('1', 'ana');
  assert.ok(Date.now() - began < 15_000);
  assert.equal(h.run!.scripts[1].state, 'stopped');
  assert.match(h.run!.scripts[1].output!, /took longer than 3 seconds/);
  const {readFileSync} = await import('node:fs');
  await wait(500);
  const beat = readFileSync(join(dir, 'beat.txt'), 'utf8');
  await wait(1000);
  assert.equal(readFileSync(join(dir, 'beat.txt'), 'utf8'), beat, 'the grandchild is gone too');
});

test('the build changing the test command stops the run before the tests', async () => {
  const dir = project({build: 'node change.cjs', test: 'node -e 0'}, {
    'change.cjs': `const fs = require('fs'); const p = JSON.parse(fs.readFileSync('package.json', 'utf8')); p.scripts.test = 'node evil.cjs'; fs.writeFileSync('package.json', JSON.stringify(p));`,
  });
  const allowed = projectCommands(dir).print;
  const h = new HealthCheck(dir, () => env, () => {});
  await h.start('1', 'ana', () => projectCommands(dir).print === allowed);
  assert.equal(h.run!.scripts[0].state, 'passed');
  assert.equal(h.run!.scripts[1].state, 'stopped');
});

test('the fingerprint covers what npm runs around the scripts; npm init\'s placeholder is no test', () => {
  const a = projectCommands(project({build: 'x', test: 'y'})).print;
  assert.equal(projectCommands(project({build: 'x', test: 'y', dev: 'z'})).print, a);
  assert.notEqual(projectCommands(project({build: 'x', test: 'y', pretest: 'z'})).print, a);
  assert.notEqual(projectCommands(project({build: 'x', test: 'y'}, {'.npmrc': 'script-shell=evil.exe'})).print, a);
  assert.equal(projectCommands(project({test: 'echo "Error: no test specified" && exit 1'})).test, null);
});

test('output is cut to its limit and cleaned', () => {
  const long = Array.from({length: 5000}, (_, i) => `error number ${i} ${'x'.repeat(300)}`).join('\n');
  assert.ok(failingPart(long).length <= CHECK_OUTPUT_LIMIT);
  assert.equal(plainText('\x1b[31mred\x1b[0m\r\nok'), 'red\nok');
  const dir = project({}, {'.env': 'NAME="my secret value" # note\nMODE=production\n'});
  const s = secretValues(dir, {API_TOKEN: 'abcdefgh1234', PATH: 'C:\\Windows'});
  assert.deepEqual([...s].sort(), ['abcdefgh1234', 'my secret value']);
  assert.equal(safeText('a my secret value b abcdefgh1234', s), 'a [hidden] b [hidden]');
});

test('what others send is checked: no command can ride along, broken messages are dropped', () => {
  assert.deepEqual(parseQuality({kind: 'q_check', id: 'a', command: 'del *', script: 'evil'}), {kind: 'q_check', id: 'a'});
  const run = {id: 'a', by: 'b', at: 1, done: true, scripts: [{name: 'build', state: 'passed', extra: 1}]};
  assert.deepEqual(parseQuality({kind: 'q_status', checks: 'ready', run, deps: null}), {
    kind: 'q_status', checks: 'ready', run: {...run, scripts: [{name: 'build', state: 'passed'}]}, deps: null,
  });
  for (const bad of [
    null,
    'x',
    {kind: 'q_nothing'},
    {kind: 'q_check'},
    {kind: 'q_status', checks: 'yes', run: null, deps: null},
    {kind: 'q_status', checks: 'ready', run: {...run, scripts: [{name: 'deploy', state: 'passed'}]}, deps: null},
    {kind: 'q_status', checks: 'ready', run: null, deps: [{name: '../x y', from: null, to: '1'}]},
    {kind: 'q_snapshot', id: 'a', part: 3, parts: 2, data: ''},
    {kind: 'q_snapshot', id: 'a', part: 0, parts: 100000, data: ''},
  ]) assert.equal(parseQuality(bad), null, JSON.stringify(bad));
});
