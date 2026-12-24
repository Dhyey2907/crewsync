import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseReplayMessage} from '@crewsync/shared';
import {Replays} from '../electron/replay';

const make = (limits?: {part: number; total: number}) => {
  const home = mkdtempSync(join(tmpdir(), 'crewsync-replay-'));
  const r = new Replays(home, () => 'room-one', () => undefined, limits);
  const files = () => (existsSync(join(home, 'replays', 'room-one')) ? readdirSync(join(home, 'replays', 'room-one')) : []);
  return {home, r, files};
};

test('nothing is written without both the switch and that person’s yes', () => {
  const {r, files} = make();
  r.push('ben', 'Ben', 'one');
  r.answer('ben', true);
  r.push('ben', 'Ben', 'two');
  assert.deepEqual(files(), []);
  r.setOn(true);
  r.push('cai', 'Cai', 'three');
  assert.deepEqual(files(), []);
  r.push('ben', 'Ben', 'four');
  assert.equal(files().length, 1);
  const [rec] = r.list();
  assert.equal(rec.name, 'Ben');
  assert.equal(rec.live, true);
  assert.equal(r.read(rec.id)!.steps.map(s => s.data).join(''), 'four');
});

test('what was on the screen before the yes stays out, even when the window changes size and draws it all again', () => {
  const {r} = make();
  const T = 1_800_000_000_000;
  const all = () => r.list().flatMap(x => r.read(x.id)!.steps.map(s => s.data)).join('');
  const draw = (rows: number, ...lines: string[]) => `\x1b[8;${rows};80t\x1b[?1049l` + lines.map((l, i) => `\x1b[${i + 1};1H\x1b[0m\x1b[K${l}`).join('') + `\x1b[${lines.length};3H`;
  r.setOn(true);
  r.push('ben', 'Ben', draw(30, '\x1b[31mmy private plan', 'PS>'), T);
  r.answer('ben', true);
  r.push('ben', 'Ben', draw(33, '\x1b[31mmy private plan', 'PS>'), T + 1000);
  r.push('ben', 'Ben', '\x1b[8;33;80t\x1b[2;1H\x1b[0m\x1b[KPS> build ok\x1b[3;1H', T + 1100);
  assert.ok(!all().includes('private plan'));
  assert.ok(all().includes('build ok'));
  // Later, without a change of size, the same words are new output.
  r.push('ben', 'Ben', '\x1b[8;33;80t\x1b[3;1H\x1b[0m\x1b[Kmy private plan\x1b[4;1H', T + 9000);
  assert.ok(all().includes('private plan'));
});

test('a no, a lost connection and the switch each stop it, and the yes has to be given again', () => {
  const {r} = make();
  const text = () => r.list().map(x => r.read(x.id)!.steps.map(s => s.data).join('')).join('|');
  r.setOn(true);
  r.answer('ben', true);
  r.push('ben', 'Ben', 'A');
  r.answer('ben', false);
  r.push('ben', 'Ben', 'B');
  r.answer('ben', true);
  r.endAll(); // connection lost
  r.push('ben', 'Ben', 'C');
  r.answer('ben', true);
  r.setOn(false);
  r.setOn(true);
  r.push('ben', 'Ben', 'D');
  assert.equal(text(), 'A');
});

test('keys are taken out again before writing', () => {
  const {r, home, files} = make();
  r.setOn(true);
  r.answer('ben', true);
  r.push('ben', 'Ben', 'password: hunter2hunter2');
  assert.ok(!readFileSync(join(home, 'replays', 'room-one', files()[0]), 'utf8').includes('hunter2'));
});

test('recordings are cut in parts and the oldest go when they take too much room', () => {
  const {r, files} = make({part: 1000, total: 5000});
  r.setOn(true);
  r.answer('ben', true);
  let at = 1_700_000_000_000;
  for (let i = 0; i < 100; i++) r.push('ben', 'Ben', 'x'.repeat(200), (at += 10));
  const list = r.list();
  assert.ok(files().length >= 3);
  assert.ok(list.reduce((n, x) => n + x.bytes, 0) <= 6000, String(list.reduce((n, x) => n + x.bytes, 0)));
  assert.equal(list[0].live, true);
  assert.ok(list.every(x => x.bytes < 1500));
});

test('only recordings of this room can be read or deleted', () => {
  const {r, home} = make();
  writeFileSync(join(home, 'identity.json'), '{}');
  assert.equal(r.read('../../identity'), null);
  r.remove('../../identity');
  assert.ok(existsSync(join(home, 'identity.json')));
  r.setOn(true);
  r.answer('ben', true);
  r.push('ben', 'Ben', 'hello');
  r.remove(r.list()[0].id);
  assert.equal(r.list().length, 0);
  r.push('ben', 'Ben', 'after');
  assert.equal(r.list().length, 1);
});

test('messages from others are checked', () => {
  assert.deepEqual(parseReplayMessage({kind: 'replay', state: 'ask', extra: 1}), {kind: 'replay', state: 'ask'});
  assert.equal(parseReplayMessage({kind: 'replay', state: 'force'}), null);
  assert.equal(parseReplayMessage({kind: 'replay_answer', allow: 'yes'}), null);
  assert.equal(parseReplayMessage(null), null);
});

test('two laptops agree: ask, yes, stop', async () => {
  const {ReplayTalk} = await import('../electron/replay-talk');
  const {DEFAULTS} = await import('../electron/laptop-settings');
  const side = (settings: object) => {
    const m = make();
    const sent: Array<{m: unknown; to: string}> = [];
    const s = {...DEFAULTS, ...settings};
    const t = new ReplayTalk(m.r, () => s, (msg, to) => sent.push({m: msg, to}), () => undefined);
    return {...m, t, s, sent};
  };
  const ana = side({record: true});
  const ben = side({});
  const pass = () => {
    for (let i = 0; i < 5; i++) {
      for (const x of ana.sent.splice(0)) ben.t.onPeer('ana', x.m);
      for (const x of ben.sent.splice(0)) ana.t.onPeer('ben', x.m);
    }
  };
  ana.t.onPeer('ben', {kind: 'replay_answer', allow: true});
  assert.equal(ana.r.isRecording('ben'), false);
  ben.t.setRoom({connected: true, me: 'ben', online: [{id: 'ana', name: 'Ana'}]});
  ana.t.setRoom({connected: true, me: 'ana', online: [{id: 'ben', name: 'Ben'}]});
  pass();
  assert.deepEqual(ben.t.view().asks, [{id: 'ana', name: 'Ana'}]);
  assert.equal(ana.r.isRecording('ben'), false);
  ben.t.decide('ana', true);
  pass();
  assert.equal(ana.r.isRecording('ben'), true);
  assert.deepEqual(ben.t.view().keepers, [{id: 'ana', name: 'Ana'}]);
  // Ana drops out and comes back: asked again, answered without bothering Ben.
  ana.t.setRoom({connected: false, me: 'ana', online: []});
  assert.equal(ana.r.isRecording('ben'), false);
  ana.t.setRoom({connected: true, me: 'ana', online: [{id: 'ben', name: 'Ben'}]});
  pass();
  assert.equal(ana.r.isRecording('ben'), true);
  // Ben turns it off for everyone.
  ben.s.letReplay = 'no';
  ben.t.sync();
  pass();
  assert.equal(ana.r.isRecording('ben'), false);
  assert.deepEqual(ben.t.view().keepers, []);
});
