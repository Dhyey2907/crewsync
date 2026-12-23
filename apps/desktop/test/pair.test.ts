import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {parsePairMessage, type PairMessage} from '@crewsync/shared';
import {Pair} from '../electron/pair';

/** Two laptops and the relay between them, which passes on messages as they are. */
function setup() {
  const clock = {t: 1000, now: () => clock.t};
  const wire: Array<{from: string; to: string; m: PairMessage}> = [];
  const side = (me: string, other: string) => {
    const s = {typed: '', log: [] as string[], takes: true, terminal: 'first' as string | null, pair: null as unknown as Pair};
    s.pair = new Pair({
      takesRequests: () => s.takes,
      send: (m, to) => wire.push({from: me, to, m}),
      type: d => (s.terminal ? ((s.typed += d), true) : false),
      terminal: () => s.terminal,
      changed: () => undefined,
      tellRoom: t => s.log.push(t),
      clock,
    });
    const join = () => s.pair.setRoom({connected: true, me, online: [{id: other, name: other.toUpperCase()}, {id: 'eve', name: 'EVE'}]});
    join();
    return Object.assign(s, {join, drop: () => s.pair.setRoom({connected: false, me, online: []})});
  };
  const ana = side('ana', 'ben'); // the owner
  const ben = side('ben', 'ana'); // the guest
  const seen: typeof wire = [];
  const pass = () => {
    while (wire.length) {
      const x = wire.shift()!;
      seen.push(x);
      (x.to === 'ana' ? ana : ben).pair.onPeer(x.from, JSON.parse(JSON.stringify(x.m)));
    }
  };
  const start = (minutes = 5) => {
    assert.ok(ben.pair.ask('ana'));
    pass();
    const n = ben.pair.view().mine!.number!;
    assert.ok(ana.pair.allow(n, minutes));
    pass();
  };
  const type = (t: string) => {
    ben.pair.typed(t);
    pass();
  };
  const done = () => {
    ana.pair.stop();
    ben.pair.stop();
    ana.pair.tick();
    ben.pair.tick();
  };
  return {clock, wire, seen, ana, ben, pass, start, type, done};
}

test('nobody can type before a yes, and then only until stop', () => {
  const x = setup();
  x.type('early');
  assert.ok(x.ben.pair.ask('ana'));
  x.pass();
  x.type('still early');
  assert.equal(x.ana.typed, '');
  assert.equal(x.ana.pair.view().request!.name, 'BEN');
  assert.match(x.ben.pair.view().mine!.number!, /^\d{6}$/);
  assert.ok(x.ana.pair.allow(x.ben.pair.view().mine!.number, 5));
  x.pass();
  x.type('dir\r');
  assert.equal(x.ana.typed, 'dir\r');
  x.ana.pair.stop();
  x.ben.pair.typed('after'); // sent before the news of the stop arrives
  x.pass();
  assert.equal(x.ana.typed, 'dir\r');
  assert.equal(x.ben.pair.view().mine, null);
  assert.deepEqual(x.ana.log, ['let BEN type in their terminal for 5 min', 'stopped sharing the keyboard with BEN']);
  x.done();
});

test('the switch: off refuses, and turning it off stops one that is going on', () => {
  const x = setup();
  x.ana.takes = false;
  x.ben.pair.ask('ana');
  x.pass();
  assert.equal(x.ana.pair.view().request, null);
  assert.match(x.ben.pair.view().last!, /doesn't take requests/);
  x.ana.takes = true;
  x.start();
  x.ana.takes = false;
  x.type('sneaky'); // even before anything told the pair code about the switch
  assert.equal(x.ana.typed, '');
  assert.equal(x.ana.pair.view().guest, null);
  x.done();
});

test('the time limit holds on the owner’s laptop, whatever the guest’s says', () => {
  const x = setup();
  x.start(5);
  x.clock.t += 5 * 60_000 - 1;
  x.type('a');
  assert.equal(x.ana.typed, 'a');
  (x.ben.pair as unknown as {mine: {until: number}}).mine.until = Infinity;
  x.clock.t += 1;
  x.type('b');
  assert.equal(x.ana.typed, 'a');
  assert.equal(x.ana.pair.view().guest, null);
  assert.equal(x.ana.pair.allow('000000', 600), false);
  x.done();
});

test('lost connections end it, on either side, and coming back does not bring it back', () => {
  for (const who of ['ana', 'ben'] as const) {
    const x = setup();
    x.start();
    x[who].drop();
    if (who === 'ben') x.ana.pair.setRoom({connected: true, me: 'ana', online: [{id: 'eve', name: 'EVE'}]});
    x.pass();
    x.ana.join();
    x.ben.join();
    x.type('back again');
    assert.equal(x.ana.typed, '', who);
    assert.equal(x.ana.pair.view().guest, null, who);
    x.done();
  }
});

test('a guest who goes silent is out after 15 seconds; a quiet one who is there is not', () => {
  const x = setup();
  x.start();
  for (let i = 0; i < 10; i++) {
    x.clock.t += 4000;
    x.ben.pair.tick();
    x.pass();
    x.ana.pair.tick();
  }
  assert.ok(x.ana.pair.view().guest);
  assert.equal(x.ana.typed, '');
  x.clock.t += 15_001;
  x.ana.pair.tick();
  assert.equal(x.ana.pair.view().guest, null);
  x.done();
});

test('someone else in the room cannot use it: not under their own name, not under the guest’s', () => {
  const x = setup();
  x.start();
  const real = x.seen.length;
  x.type('one');
  const msg = x.seen.slice(real).find(s => s.m.kind === 'pair_type')!.m as Extract<PairMessage, {kind: 'pair_type'}>;
  const evil = generateKeyPairSync('ed25519').privateKey;
  const forged = {...msg, seq: 50, data: 'evil', sig: sign(null, Buffer.from(JSON.stringify(['crewsync pair type', msg.ask, 50, 'evil'])), evil).toString('base64')};
  x.ana.pair.onPeer('eve', msg);
  x.ana.pair.onPeer('eve', forged);
  x.ana.pair.onPeer('ben', forged); // Eve posing as Ben
  x.ana.pair.onPeer('ben', msg); // the same message again
  x.ana.pair.onPeer('ben', {...msg, seq: 51}); // an old signature on a new number
  x.ana.pair.onPeer('ben', {...msg, seq: 52, data: 'other'});
  assert.equal(x.ana.typed, 'one');
  x.type('two');
  assert.equal(x.ana.typed, 'onetwo');
  x.done();
});

test('someone in between gets a different number, so the owner’s yes fails', () => {
  // Eve answers Ben as if she were Ana, and asks Ana as if she were Ben.
  const toAna = setup();
  const toBen = setup();
  toBen.ben.pair.ask('ana'); // Ben talks to Eve's fake Ana
  toBen.pass();
  toAna.ben.pair.ask('ana'); // Eve's fake Ben talks to Ana
  toAna.pass();
  const whatBenReads = toBen.ben.pair.view().mine!.number!;
  if (whatBenReads === toAna.ben.pair.view().mine!.number) return; // one in a million
  assert.equal(toAna.ana.pair.allow(whatBenReads, 5), false);
  // And changing the owner's random part after the fact is noticed.
  const x = setup();
  x.ben.pair.ask('ana');
  const ask = (x.wire[0].m as {ask: string}).ask;
  x.ben.pair.onPeer('ana', {kind: 'pair_commit', ask, commit: Buffer.from('x'.repeat(32)).toString('base64')});
  x.ben.pair.onPeer('ana', {kind: 'pair_reveal', ask, nonce: 'AAAA'});
  assert.equal(x.ben.pair.view().mine, null);
  for (const s of [toAna, toBen, x]) s.done();
});

test('three wrong numbers turn it down, and asking again has to wait', () => {
  const x = setup();
  x.ben.pair.ask('ana');
  x.pass();
  const right = x.ben.pair.view().mine!.number!;
  const wrong = right === '111111' ? '222222' : '111111';
  for (let i = 0; i < 3; i++) assert.equal(x.ana.pair.allow(wrong, 5), false);
  assert.equal(x.ana.pair.allow(right, 5), false);
  x.pass();
  assert.equal(x.ana.pair.view().request, null);
  x.ben.pair.ask('ana');
  x.pass();
  assert.equal(x.ana.pair.view().request, null);
  x.clock.t += 31_000;
  x.ben.pair.ask('ana');
  x.pass();
  assert.ok(x.ana.pair.view().request);
  x.done();
});

test('one at a time, and it ends with the terminal', () => {
  const x = setup();
  x.start();
  x.ana.pair.onPeer('eve', {kind: 'pair_ask', ask: 'a'.repeat(32), key: 'AAAA'});
  assert.equal(x.ana.pair.view().request, null);
  x.ana.terminal = 'a new one in its place';
  x.type('x');
  assert.equal(x.ana.typed, '');
  assert.equal(x.ana.pair.view().guest, null);
  x.done();
});

test('messages are checked for shape', () => {
  const ask = 'a'.repeat(32);
  assert.equal(parsePairMessage({kind: 'pair_type', ask, seq: 1, data: 'x'.repeat(4001), sig: 'AA=='}), null);
  assert.equal(parsePairMessage({kind: 'pair_type', ask, seq: 0, data: 'x', sig: 'AA=='}), null);
  assert.equal(parsePairMessage({kind: 'pair_yes', ask, ms: 1e12}), null);
  assert.equal(parsePairMessage({kind: 'pair_end', ask, why: '<b>'}), null);
  assert.equal(parsePairMessage({kind: 'pair_ask', ask: '../x', key: 'AA=='}), null);
  assert.equal(parsePairMessage('pair_ask'), null);
});
