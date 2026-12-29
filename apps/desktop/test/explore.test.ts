import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {growth, mentions, projectMap, resolveMention, riskOf, why} from '../electron/explore';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

test('imports are found and point at project files, not packages', () => {
  const files = new Set(['src/a.ts', 'src/b.tsx', 'src/util/index.ts', 'src/x.css', 'app/main.py', 'app/tools.py', 'index.html', 'style.css']);
  assert.deepEqual(mentions('src/a.ts', "import React from 'react';\nimport {b} from './b';\nimport './x.css';\nexport * from './util';\nconst c = await import('./b');"), ['react', './b', './util', './x.css']);
  assert.equal(resolveMention('src/a.ts', 'react', files), null);
  assert.equal(resolveMention('src/a.ts', './b.js', files), 'src/b.tsx');
  assert.equal(resolveMention('src/a.ts', './util', files), 'src/util/index.ts');
  assert.equal(resolveMention('src/a.ts', '@/x.css', files), 'src/x.css');
  assert.equal(resolveMention('app/main.py', '.tools', files), 'app/tools.py');
  assert.equal(resolveMention('index.html', 'style.css', files), 'style.css');
  assert.equal(resolveMention('index.html', 'https://x.test/style.css', files), null);
});

test('a file that needed several fixes stands out', () => {
  assert.equal(riskOf(1, 1), undefined);
  assert.equal(riskOf(2, 30), 'sometimes');
  assert.equal(riskOf(3, 5), 'often');
  assert.equal(riskOf(3, 30), 'sometimes');
});

test('map, growth and why, from a real Git project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'crewsync-explore-'));
  const put = (f: string, t: string) => (mkdirSync(dirname(join(root, f)), {recursive: true}), writeFileSync(join(root, f), t));
  const git = (...a: string[]) => execFileSync('git', a, {cwd: root, stdio: 'pipe', env: {...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'a@x.test', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'a@x.test'}});
  const commit = (m: string) => (git('add', '-A'), git('commit', '-q', '-m', m));
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  put('a.js', "import './b.js';\n");
  put('b.js', 'one\n');
  put('secret.key', 'x');
  commit('Start');
  for (const n of [1, 2, 3]) (put('b.js', `one\nfix ${n}\n`), commit(`Fix the clock ${n}`));
  const allows = (p: string) => !p.endsWith('.key');
  const map = await projectMap(root, ['a.js', 'b.js'], allows);
  assert.deepEqual(map.files.find(f => f.path === 'a.js')!.uses, ['b.js']);
  assert.equal(map.files.find(f => f.path === 'b.js')!.risk, 'often');
  const steps = (await growth(root, allows))!;
  assert.deepEqual([steps.length, steps[0].text, steps[0].add.sort()], [4, 'Start', ['a.js', 'b.js']]);
  mkdirSync(privateDir(root), {recursive: true});
  writeFileSync(join(privateDir(root), 'why.jsonl'), `${JSON.stringify({at: 5, path: 'b.js', ask: 'the clock is wrong', lines: ['fix 3']})}\n`);
  const w = await why(root, 'b.js', 2, 'fix 3');
  assert.deepEqual([w.asked, w.by, w.commit, w.isSaved], ['the clock is wrong', 'Ana', 'Fix the clock 3', true]);
  put('b.js', 'one\nfix 3\nnew line\n');
  assert.equal((await why(root, 'b.js', 3, 'new line')).isSaved, false);
  assert.equal(await growth(mkdtempSync(join(tmpdir(), 'crewsync-nogit-')), allows), null);
});
