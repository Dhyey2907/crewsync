import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readZip, unpack} from '../electron/unzip';
import {writeZip} from '../electron/zip';
import {every} from '../src/lowPower';
import {pageHtml, safeLink} from '../src/pageFile';

const dir = () => mkdtempSync(join(tmpdir(), 'crewsync-share-'));
/** A zip with any names in it, also ones writeZip's callers would never pass. */
async function zipOf(names: string[]) {
  const d = dir();
  mkdirSync(join(d, 'a', 'b'), {recursive: true});
  const plain = names.map((_, i) => `f${String(i).padStart(3, '0')}`);
  for (const [i, p] of plain.entries()) writeFileSync(join(d, p), `file ${i}`);
  const file = join(d, 'x.zip');
  await writeZip(file, d, 'top', plain);
  let b = readFileSync(file);
  // Same-length names swapped in afterwards
  for (const [i, p] of plain.entries()) {
    const was = Buffer.from(`top/${p}`);
    assert.equal(names[i].length, was.length, names[i]);
    for (let at = b.indexOf(was); at >= 0; at = b.indexOf(was, at + 1)) Buffer.from(names[i]).copy(b, at);
  }
  writeFileSync(file, b);
  return file;
}

test('a template comes out as it went in, without its outer folder', async () => {
  const d = dir();
  mkdirSync(join(d, 'src'));
  writeFileSync(join(d, 'src', 'é.txt'), 'x'.repeat(5000));
  writeFileSync(join(d, 'empty.txt'), '');
  await writeZip(join(d, 't.zip'), d, 'my app', ['src/é.txt', 'empty.txt']);
  const to = dir();
  assert.equal(unpack(join(d, 't.zip'), to), 2);
  assert.equal(readFileSync(join(to, 'src', 'é.txt'), 'utf8').length, 5000);
  assert.equal(readFileSync(join(to, 'empty.txt'), 'utf8'), '');
});
test('nothing gets out of the new folder', async () => {
  for (const bad of ['../..//a', '../evil1', '/etc/abc', 'C:/abcde', '..\\evil2', 'a/b/../x', 'top/con.', 'top/a:bc']) {
    const f = await zipOf(['top/okay'.slice(0, 8), bad.padEnd(8, 'x').slice(0, 8)]);
    const to = dir();
    assert.throws(() => unpack(f, to), /unsafe name|damaged/, bad);
    assert.equal(existsSync(join(to, '..', 'evil1')), false);
  }
});
test('settings that start something by themselves are left out', async () => {
  const f = await zipOf(['a/.git/x', '.mcp.jsn', 'a/ab.txt']);
  assert.deepEqual(readZip(f).map(e => e.path), ['.mcp.jsn', 'a/ab.txt']);
  const d = dir();
  mkdirSync(join(d, '.claude'));
  mkdirSync(join(d, '.vscode'));
  for (const p of ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json', '.vscode/tasks.json', 'CLAUDE.md']) writeFileSync(join(d, p), '{}');
  await writeZip(join(d, 't.zip'), d, 'p', ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json', '.vscode/tasks.json', 'CLAUDE.md']);
  assert.deepEqual(readZip(join(d, 't.zip')).map(e => e.path), ['CLAUDE.md']);
});
test('damaged files and files that lie about their size are refused', async () => {
  const f = await zipOf(['top/f000']);
  const b = readFileSync(f);
  const list = b.indexOf(Buffer.from('PK\x01\x02', 'latin1'));
  b.writeUInt32LE(3, list + 24);
  writeFileSync(f, b);
  assert.throws(() => unpack(f, dir()));
  writeFileSync(f, 'not a zip at all, but long enough to look');
  assert.throws(() => readZip(f), /not a zip/);
});
test('the project page: every word stays a word', () => {
  const html = pageHtml({title: '<script>x</script>', about: 'a "b" & c', people: ['<b>Ana</b>'], built: [{text: '<img onerror=x>', by: "O'Ben"}], picture: 'data:image/svg+xml,<svg onload=x>', link: 'javascript:alert(1)', made: 'today'});
  assert.ok(!/<script|<b>|<img|javascript:/.test(html));
  assert.match(html, /&lt;img onerror=x&gt;<small>O&#39;Ben<\/small>/);
  assert.match(html, /default-src 'none'/);
  assert.equal(safeLink('trips.example.com'), 'https://trips.example.com/');
  assert.equal(safeLink('data:text/html,x'), '');
  assert.equal(safeLink('hello'), '');
});
test('background checks come four times less often in low power mode', async () => {
  let fast = 0;
  let slow = 0;
  const stop = [every(10, () => fast++, () => false), every(10, () => slow++, () => true)];
  await new Promise(r => setTimeout(r, 500));
  stop.forEach(s => s());
  assert.ok(slow > 2 && fast > slow * 3 && fast < slow * 5.5, `${fast} and ${slow}`);
});
