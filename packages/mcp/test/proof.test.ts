import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeProof} from '../src/proof';
import {privateDir} from '../../claude-plugin/hooks/private-dir.mjs';

test('a task needs proof only when its person wants it, and a screenshot stays inside the project', () => {
  const top = mkdtempSync(join(tmpdir(), 'crew-proof-'));
  const dir = join(top, 'project');
  mkdirSync(dir);
  try {
    assert.deepEqual(makeProof(dir, false), {ok: true});
    assert.match((makeProof(dir, true) as {error: string}).error, /wants proof/);
    assert.deepEqual(makeProof(dir, true, ' npm test: 14 passed '), {ok: true, proof: {text: 'npm test: 14 passed'}});
    assert.equal(makeProof(dir, true, 'key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789').ok, false);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
    writeFileSync(join(top, 'outside.png'), png);
    writeFileSync(join(dir, 'shot.png'), png);
    writeFileSync(join(dir, 'notes.png'), 'just words');
    assert.match((makeProof(dir, true, undefined, '../outside.png') as {error: string}).error, /in the project folder/);
    assert.match((makeProof(dir, true, undefined, 'notes.png') as {error: string}).error, /PNG or JPEG/);
    assert.match((makeProof(dir, true, undefined, 'gone.png') as {error: string}).error, /no file/);
    const r = makeProof(dir, true, undefined, 'shot.png');
    assert.ok(r.ok && r.proof?.picture);
    assert.ok(readdirSync(join(privateDir(dir), 'pictures')).includes(`${r.proof.picture}.png`));
  } finally {
    rmSync(top, {recursive: true, force: true});
  }
});
