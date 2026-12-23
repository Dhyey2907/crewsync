// The dependency guard: what each laptop reports, and when two reports clash.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {packageClashes, shareableVersion} from '@crewsync/shared';
import {DepGuard} from '../electron/quality/deps';

const pkg = (dependencies: Record<string, string>) => JSON.stringify({name: 'x', dependencies});
const folder = (deps: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-deps-'));
  writeFileSync(join(dir, 'package.json'), pkg(deps));
  return dir;
};

test('only what changed is reported, and two different versions clash', () => {
  const a = folder({react: '^19.0.0'});
  const b = folder({react: '^19.0.0'});
  const A = new DepGuard(a, () => null);
  const B = new DepGuard(b, () => null);
  assert.deepEqual(A.check(), [], 'the first look is the starting point');
  B.check();
  writeFileSync(join(a, 'package.json'), pkg({react: '^19.0.0', zod: '^3.23.0', dayjs: '1.0.0'}));
  writeFileSync(join(b, 'package.json'), pkg({react: '^19.0.0', zod: '^4.0.0', dayjs: '1.0.0', axios: '1.7.0'}));
  assert.deepEqual(A.check(), [{name: 'dayjs', from: null, to: '1.0.0'}, {name: 'zod', from: null, to: '^3.23.0'}]);
  assert.deepEqual(packageClashes(A.changes(), [{who: 'ben', deps: B.check()}]), [
    {name: 'zod', who: 'ben', mine: '^3.23.0', theirs: '^4.0.0', same: false},
    {name: 'dayjs', who: 'ben', mine: '1.0.0', theirs: '1.0.0', same: true},
  ]);
  A.settle('zod');
  assert.deepEqual(A.changes().map(d => d.name), ['dayjs']);
  assert.deepEqual(new DepGuard(a, () => null).check().map(d => d.name), ['dayjs'], 'remembered after a restart');
});

test('a version of package.json both laptops have becomes the new starting point', () => {
  const dir = folder({});
  let common: string | null = null;
  const g = new DepGuard(dir, () => common);
  g.check();
  const now = pkg({zod: '4.0.0'});
  writeFileSync(join(dir, 'package.json'), now);
  assert.equal(g.check().length, 1);
  common = createHash('sha256').update(now).digest('hex');
  assert.deepEqual(g.check(), []);
});

test('workspaces are covered, a half-written file is ignored, removed packages are named', () => {
  const dir = folder({old: '1.0.0'});
  mkdirSync(join(dir, 'apps', 'web'), {recursive: true});
  writeFileSync(join(dir, 'apps', 'web', 'package.json'), pkg({}));
  const g = new DepGuard(dir, () => null);
  g.check();
  writeFileSync(join(dir, 'apps', 'web', 'package.json'), pkg({vite: '7.0.0'}));
  writeFileSync(join(dir, 'package.json'), pkg({}));
  const expected = [{name: 'old', from: '1.0.0', to: null}, {name: 'vite', from: null, to: '7.0.0'}];
  assert.deepEqual(g.check().sort((a, b) => a.name.localeCompare(b.name)), expected);
  writeFileSync(join(dir, 'package.json'), '{"name": "x", "depen');
  assert.equal(g.check().length, 2);
});

test('addresses, folders and tokens are never shared as a version', () => {
  for (const v of ['^1.2.3', '>=1 <2', 'latest', '1.x || 2.x']) assert.equal(shareableVersion(v), v);
  for (const v of ['git+https://user:token@example.com/x.git', 'file:../my-private-folder', 'npm:other@1.0.0', 'x'.repeat(80)]) assert.equal(shareableVersion(v), 'a custom source');
});
