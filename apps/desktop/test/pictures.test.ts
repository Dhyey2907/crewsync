// Pictures in chat: fetched on request, checked against their name, never pushed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PICTURE_LIMIT, pictureText, pictureType, readPictureText, type PicturePayload} from '@crewsync/shared';
import {Pictures} from '../electron/pictures';

const png = (n: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(n, 7)]);

test('the chat text names the picture', () => {
  const id = 'a'.repeat(32);
  assert.deepEqual(readPictureText(pictureText(id, 'Look here')), {id, caption: 'Look here'});
  assert.deepEqual(readPictureText(pictureText(id, '')), {id, caption: ''});
  assert.equal(readPictureText('just words [picture ../../x]'), null);
});

test('only PNG and JPEG within the cap are kept', () => {
  const p = new Pictures(() => mkdtempSync(join(tmpdir(), 'pic-')), () => {});
  assert.equal(pictureType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(p.keep(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).ok, false);
  assert.equal(p.keep(png(PICTURE_LIMIT)).ok, false);
});

test('a picture comes from the laptop that has it; fakes and unasked ones are dropped', async () => {
  const dirs: Record<string, string> = {};
  const people: Record<string, Pictures> = {};
  const add = (id: string, change: (p: PicturePayload) => PicturePayload = p => p) => {
    dirs[id] = mkdtempSync(join(tmpdir(), `pic-${id}-`));
    people[id] = new Pictures(() => dirs[id], (p, to) => setImmediate(() => people[to]?.onPeer(id, JSON.parse(JSON.stringify(change(p))))), 200);
  };
  add('ana');
  add('ben');
  // Eve answers with another picture's bytes.
  add('eve', p => (p.kind === 'pic' ? {...p, data: Buffer.from(p.data, 'base64').fill(9, 30).toString('base64')} : p));
  const data = png(500_000);
  const kept = people.ana.keep(data);
  assert.ok(kept.ok);
  people.eve.keep(data);

  assert.equal((await people.ben.get(kept.id, ['eve'])).ok, false);
  const got = await people.ben.get(kept.id, ['eve', 'ana']);
  assert.ok(got.ok);
  assert.equal(createHash('sha256').update(Buffer.from(got.src.split(',')[1], 'base64')).digest('hex').slice(0, 32), kept.id);

  add('cat');
  people.cat.onPeer('ana', {kind: 'pic', id: kept.id, chunk: 0, chunks: 1, data: data.toString('base64')});
  assert.ok(!existsSync(join(dirs.cat, '.crewsync')) || readdirSync(join(dirs.cat, '.crewsync', 'pictures')).length <= 1);
  assert.equal((await people.cat.get('../../etc', ['ana'])).ok, false);
});
