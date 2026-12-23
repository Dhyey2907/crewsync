// Committing and pushing from CrewSync, against throwaway repositories with a local bare one as the remote.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {cleanUrl, Git, refusedName} from '../electron/git';
import {findProgram} from '../electron/programs';

const env = {...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(tmpdir(), 'crewsync-no-such-gitconfig')};
Object.assign(process.env, env); // the code under test must not depend on this laptop's Git settings either
for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete process.env[k];

function repo(o: {remote?: boolean; first?: boolean} = {}) {
  const base = mkdtempSync(join(tmpdir(), 'crewsync-git-'));
  const dir = join(base, 'work');
  mkdirSync(dir);
  const git = (...args: string[]) => execFileSync('git', args, {cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  const write = (path: string, text: string | Buffer) => {
    mkdirSync(dirname(join(dir, path)), {recursive: true});
    writeFileSync(join(dir, path), text);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Ana (test)');
  git('config', 'user.email', 'ana@example.test');
  if (o.first !== false) {
    write('README.md', '# Trips\n');
    git('add', '.');
    git('commit', '-q', '-m', 'First');
  }
  if (o.remote) {
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(base, 'remote.git')]);
    git('remote', 'add', 'origin', join(base, 'remote.git'));
  }
  return {base, dir, git, write, app: new Git(dir)};
}
const pick = async (app: Git, ...paths: string[]) => (await app.view()).files.filter(f => paths.includes(f.path)).map(f => ({path: f.path, stamp: f.stamp}));

test('commits exactly the ticked files and leaves the rest, staged or not, as it was', async () => {
  const r = repo();
  r.write('README.md', '# Trips with friends\n');
  r.write('src/new file é.ts', 'export {};\n');
  r.write('-odd [name].txt', 'x\n');
  r.write('staged.txt', 'mine\n');
  r.git('add', 'staged.txt');
  r.write('left.txt', 'later\n');
  const done = await r.app.commit(await pick(r.app, 'README.md', 'src/new file é.ts', '-odd [name].txt'), 'Name the trip\n\n# not a comment', []);
  assert.equal(done.ok, true, done.error);
  assert.equal(r.git('-c', 'core.quotepath=false', 'show', '--name-only', '--format=%s', 'HEAD'), 'Name the trip\n\n-odd [name].txt\nREADME.md\nsrc/new file é.ts');
  assert.match(r.git('log', '-1', '--format=%b'), /# not a comment/);
  assert.equal(r.git('status', '--porcelain'), 'A  staged.txt\n?? left.txt');
});

test('removed files and the very first commit work', async () => {
  const r = repo({first: false});
  r.write('a.txt', 'a\n');
  r.write('b.txt', 'b\n');
  let v = await r.app.view();
  assert.equal(v.branch, 'main');
  assert.equal((await r.app.commit(await pick(r.app, 'a.txt', 'b.txt'), 'Start', [])).ok, true);
  rmSync(join(r.dir, 'a.txt'));
  r.git('rm', '-q', 'b.txt'); // one removed by hand, one through git
  v = await r.app.view();
  assert.deepEqual(v.files.map(f => [f.path, f.kind]), [['a.txt', 'removed'], ['b.txt', 'removed']]);
  const done = await r.app.commit(await pick(r.app, 'a.txt', 'b.txt'), 'Clean up', []);
  assert.equal(done.ok, true, done.error);
  assert.equal(r.git('ls-tree', '--name-only', 'HEAD'), '');
});

test('secrets, .env, .crewsync and big files are refused or need a yes', async () => {
  const r = repo();
  r.write('.env', 'A=1\n');
  r.write('.env.example', 'A=\n');
  r.write('sub/.env.local', 'A=1\n');
  r.write('.crewsync/room.json', '{}');
  r.write('key.ts', `const k = 'sk-ant-${'a'.repeat(30)}';\n`);
  r.write('login.ts', 'const password = "hunter22";\n');
  r.write('film.bin', Buffer.alloc(6_000_000));
  r.write('ok.ts', 'export {};\n');
  const v = await r.app.view();
  const by = Object.fromEntries(v.files.map(f => [f.path, f]));
  assert.match(by['.env'].refuse!, /secret file/);
  assert.match(by['sub/.env.local'].refuse!, /secret file/);
  assert.equal(by['.env.example'].refuse, undefined);
  assert.match(by['.crewsync/room.json'].refuse!, /CrewSync/);
  assert.match(by['key.ts'].refuse!, /API key/);
  assert.match(by['login.ts'].warn!, /password/);
  assert.match(by['film.bin'].warn!, /Very big \(6 MB\)/);
  assert.equal(by['ok.ts'].warn ?? by['ok.ts'].refuse, undefined);
  for (const p of ['.env', '.crewsync/room.json', 'key.ts']) assert.match((await r.app.commit(await pick(r.app, p, 'ok.ts'), 'x', [p])).error!, /can't go in/);
  assert.match((await r.app.commit(await pick(r.app, 'login.ts'), 'x', [])).error!, /needs your OK/);
  assert.equal((await r.app.commit(await pick(r.app, 'login.ts'), 'Login', ['login.ts'])).ok, true);
  assert.match((await r.app.commit(await pick(r.app, 'ok.ts'), `use ghp_${'a'.repeat(36)}`, [])).error!, /GitHub token/);
  // The AI is told a doubtful file's name, not what is in it, and never hears of a refused one.
  const m = await r.app.forMessage(v.files.map(f => f.path));
  assert.ok(m.diff.includes('ok.ts') && !m.diff.includes('hunter22') && !m.diff.includes('sk-ant') && !m.diff.includes('.env ('));
  // An old password line that this commit doesn't touch is no reason to ask.
  r.write('login.ts', 'const password = "hunter22";\nexport {};\n');
  assert.equal((await r.app.view()).files.find(f => f.path === 'login.ts')!.warn, undefined);
});

test('a file that changed after it was looked at is not committed', async () => {
  const r = repo();
  r.write('README.md', '# One\n');
  const seen = await pick(r.app, 'README.md');
  r.write('README.md', '# Two, by an AI meanwhile\n');
  assert.match((await r.app.commit(seen, 'x', [])).error!, /changed since you looked/);
  assert.equal(r.git('rev-list', '--count', 'HEAD'), '1');
});

test("the project's hooks run; when one says no, its reason is shown and nothing is left staged", async () => {
  const r = repo();
  const hook = join(r.dir, '.git', 'hooks', 'pre-commit');
  mkdirSync(dirname(hook), {recursive: true});
  writeFileSync(hook, '#!/bin/sh\necho "Lint: missing semicolon" >&2\nexit 1\n');
  chmodSync(hook, 0o755);
  r.write('new.ts', 'x\n');
  const no = await r.app.commit(await pick(r.app, 'new.ts'), 'x', []);
  assert.match(no.error!, /Lint: missing semicolon/);
  assert.equal(r.git('status', '--porcelain'), '?? new.ts');
  writeFileSync(hook, '#!/bin/sh\ntouch hook-ran\nexit 0\n');
  assert.equal((await r.app.commit(await pick(r.app, 'new.ts'), 'x', [])).ok, true);
  assert.ok(existsSync(join(r.dir, 'hook-ran')));
});

test('no repository, an ignored folder in a bigger one, no name, detached head and a merge conflict say what to do', async () => {
  const plain = mkdtempSync(join(tmpdir(), 'crewsync-plain-'));
  assert.equal((await new Git(plain).view()).state, 'no-repo');

  const r = repo();
  r.write('.gitignore', 'ignored/\n');
  r.write('ignored/x.txt', 'x');
  r.write('app/x.txt', 'x');
  assert.equal((await new Git(join(r.dir, 'ignored')).view()).state, 'no-repo');
  const inside = await new Git(join(r.dir, 'app')).view();
  assert.equal(inside.isInside, true);
  assert.deepEqual(inside.files.map(f => f.path), ['app/x.txt'], 'only files in the project folder');
  assert.equal((await new Git(join(r.dir, 'app')).commit(inside.files, 'From a subfolder', [])).ok, true);

  r.git('checkout', '-q', '--detach');
  let v = await r.app.view();
  assert.equal(v.branch, '');
  assert.match(v.cantCommit!, /not on a branch/);
  assert.match((await r.app.commit(await pick(r.app, '.gitignore'), 'x', [])).error!, /not on a branch/);

  r.git('checkout', '-q', 'main');
  r.git('checkout', '-q', '-b', 'other');
  r.write('README.md', '# Other\n');
  r.git('commit', '-qam', 'Other');
  r.git('checkout', '-q', 'main');
  r.write('README.md', '# Main\n');
  r.git('commit', '-qam', 'Main');
  assert.throws(() => r.git('merge', 'other'));
  v = await r.app.view();
  assert.match(v.cantCommit!, /merge is in progress/);
  assert.equal(v.files.find(f => f.path === 'README.md')!.kind, 'conflict');
  r.git('merge', '--abort');

  r.git('config', '--unset', 'user.name');
  r.git('config', '--unset', 'user.email');
  r.git('config', 'user.useConfigOnly', 'true');
  assert.match((await r.app.commit(await pick(r.app, '.gitignore'), 'x', [])).error!, /doesn't know your name/);
});

test('push says where it goes, pushes only that, and never overwrites', async () => {
  const none = repo();
  assert.match((await none.app.view()).cantPush!, /no remote/);

  const r = repo({remote: true});
  let v = await r.app.view();
  assert.equal(v.push!.remote, 'origin');
  assert.equal(v.push!.isNew, true);
  assert.equal(v.unpushed, 1);
  assert.deepEqual(v.push!.commits, ['First']);
  const first = v.push!;
  r.write('README.md', '# More\n');
  r.git('commit', '-qam', 'More');
  assert.match((await r.app.push(first)).error!, /Something changed/);
  const ok = await r.app.push((await r.app.view()).push!);
  assert.equal(ok.ok, true, ok.error);
  v = await r.app.view();
  assert.equal(v.unpushed, 0);
  assert.equal(v.push!.isNew, false);
  assert.equal(r.git('rev-parse', '--abbrev-ref', 'main@{upstream}'), 'origin/main');

  // Someone else pushes first.
  const other = join(r.base, 'other');
  execFileSync('git', ['clone', '-q', join(r.base, 'remote.git'), other]);
  writeFileSync(join(other, 'theirs.txt'), 'x');
  const theirs = (...a: string[]) => execFileSync('git', ['-c', 'user.name=Ben', '-c', 'user.email=b@example.test', ...a], {cwd: other, encoding: 'utf8', stdio: 'pipe'}).trim();
  theirs('add', '.');
  theirs('commit', '-qm', 'Theirs');
  theirs('push', '-q');
  r.write('.env', 'A=1');
  r.git('add', '-f', '.env');
  r.git('commit', '-qm', 'Oops');
  v = await r.app.view();
  assert.deepEqual(v.push!.secretFiles, ['.env'], 'a secret file committed elsewhere is pointed out before pushing');
  assert.match((await r.app.push(v.push!)).error!, /pushed to this branch before you/);
  assert.equal(theirs('ls-remote', 'origin', 'refs/heads/main').split('\t')[0], theirs('rev-parse', 'HEAD'));

  // A branch made from origin/main goes to its own name, not onto main.
  r.git('fetch', '-q');
  r.git('checkout', '-q', '-b', 'filters', '--track', 'origin/main');
  r.write('f.ts', 'x');
  assert.equal((await r.app.commit(await pick(r.app, 'f.ts'), 'Filters', [])).ok, true);
  v = await r.app.view();
  assert.equal(v.push!.branch, 'filters');
  assert.equal(v.unpushed, 1);
  assert.equal((await r.app.push(v.push!)).ok, true);
  assert.equal(theirs('ls-remote', 'origin', 'refs/heads/main').split('\t')[0], theirs('rev-parse', 'HEAD'));
});

test('looking changes nothing, addresses lose their password, and programs come from the PATH only', async () => {
  const r = repo();
  r.write('new.ts', 'one\n');
  const before = readFileSync(join(r.dir, '.git', 'index'));
  await r.app.view();
  const d = await r.app.diff('new.ts');
  assert.match(d!.patch, /\+one/);
  assert.equal(await r.app.diff('../outside'), null);
  assert.deepEqual(readFileSync(join(r.dir, '.git', 'index')), before);
  assert.equal(cleanUrl('https://ana:token@github.com/a/b.git'), 'https://github.com/a/b.git');
  assert.equal(cleanUrl('git@github.com:a/b.git'), 'git@github.com:a/b.git');
  assert.equal(refusedName('src/environment.ts'), null);
  assert.equal(findProgram('git', '.'), null);
  assert.ok(findProgram('git'));
});
