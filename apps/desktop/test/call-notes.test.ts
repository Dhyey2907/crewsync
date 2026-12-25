import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSummary, Speech} from '../electron/speech';
import {CallNotes, cleanSpeech, notesText, localId, parseNotes, Pieces, type NotesMessage} from '../src/callNotes';

const has = (got: object, want: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(want)) assert.deepEqual((got as Record<string, unknown>)[k], v, k);
};
/** Laptops in one call; what one sends reaches the others. */
function room(...ids: string[]) {
  let time = Date.UTC(2026, 11, 25, 10);
  const all: Record<string, CallNotes> = {};
  const sent: NotesMessage[] = [];
  for (const id of ids)
    all[id] = new CallNotes(
      (m, to) => {
        sent.push(m);
        for (const o of ids) if (o !== id && (!to || to === o)) all[o].got(id, JSON.stringify(m));
      },
      () => {},
      () => time,
    );
  const call = (...now: string[]) => now.forEach(id => all[id].people(now.filter(o => o !== id)));
  call(...ids);
  return {all, sent, call, pass: (ms: number) => (time += ms)};
}

test('nothing is written down until everyone agreed', () => {
  const {all, sent} = room('ana', 'ben', 'cy');
  all.ana.heard('before anyone was asked');
  all.ana.want();
  all.ana.heard('only ana wants it');
  all.ben.want();
  all.ben.heard('cy has not answered');
  has(all.ana.view, {isRunning: false, waitingFor: ['cy'], lines: []});
  assert.deepEqual(all.cy.view.askedBy, ['ana', 'ben']);
  assert.equal(sent.some(m => m.t === 'line'), false);
  all.cy.want();
  all.cy.heard('now it runs');
  for (const n of Object.values(all)) assert.equal(n.view.isRunning, true);
  assert.equal(notesText(all.ana.view.lines, id => id ?? 'me'), 'cy: now it runs');
  assert.equal(notesText(all.cy.view.lines, id => id ?? 'me'), 'me: now it runs');
});

test('one no stops it for all, and it needs everyone again', () => {
  const {all} = room('ana', 'ben');
  all.ana.want();
  all.ben.want();
  all.ana.heard('first');
  all.ben.stop();
  has(all.ana.view, {isRunning: false, wants: false, stoppedBy: 'ben'});
  all.ana.heard('too late');
  assert.equal(all.ana.view.lines.length, 1);
  assert.equal(all.ben.view.lines.length, 1);
  all.ana.want();
  assert.equal(all.ana.view.isRunning, false);
});

test('leaving the call keeps my own last sentence, for a minute, on my laptop only', () => {
  const {all, pass, sent} = room('ana', 'ben');
  all.ana.want();
  all.ben.want();
  all.ana.heard('first');
  all.ana.left();
  all.ana.heard('the end of my sentence');
  assert.equal(all.ana.view.lines.length, 2);
  pass(61_000);
  all.ana.heard('much later');
  assert.equal(all.ana.view.lines.length, 2);
  assert.ok(sent.length > 0);
});

test('someone who joins later has not agreed, so the notes wait', () => {
  const {all, call} = room('ana', 'ben', 'cy');
  call('ana', 'ben');
  all.ana.want();
  all.ben.want();
  assert.equal(all.ana.view.isRunning, true);
  call('ana', 'ben', 'cy');
  has(all.ana.view, {isRunning: false, waitingFor: ['cy']});
  all.ana.heard('cy is here');
  assert.equal(all.ana.view.lines.length, 0);
  assert.equal(all.cy.view.lines.length, 0);
});

test('what comes in is checked, and only from people in the call', () => {
  assert.equal(parseNotes('nonsense'), null);
  assert.equal(parseNotes('{"t":"line","text":7}'), null);
  assert.deepEqual(parseNotes(JSON.stringify({t: 'line', text: 'a\nb'})), {t: 'line', text: 'a b'});
  const {all} = room('ana', 'ben');
  all.ana.want();
  all.ana.got('stranger', '{"t":"notes","wants":true}');
  assert.equal(all.ana.view.isRunning, false);
});

test('speech is cut at the pauses, and silence is left out', () => {
  const p = new Pieces(16000);
  const part = (level: number) => Float32Array.from({length: 1600}, (_, i) => Math.sin(i / 5) * level);
  const got: number[] = [];
  const say = (level: number, times: number) => {
    for (let i = 0; i < times; i++) {
      const r = p.push(part(level));
      if (r) got.push(r.length);
    }
  };
  say(0.0005, 50);
  say(0.2, 20); // two seconds
  say(0.0005, 20);
  say(0.2, 1); // a click
  say(0.0005, 20);
  assert.equal(got.length, 1);
  assert.ok(Math.abs(got[0] / 16000 - 2.9) < 0.5);
  say(0.2, 600); // a minute without a pause
  assert.ok(got.length >= 3);
  assert.equal(cleanSpeech(' [BLANK_AUDIO] '), '');
  assert.equal(cleanSpeech('(wind) Hello there.'), 'Hello there.');
  assert.equal(cleanSpeech('you '.repeat(40)), '');
});

test('the answer of the AI is read, and only the parts it should have', () => {
  assert.deepEqual(parseSummary('Sure: {"decisions":["Use Postgres", 5],"tasks":[{"title":"Login page","who":"Ben"},{"who":"x"}]}'), {decisions: ['Use Postgres'], tasks: [{title: 'Login page', who: 'Ben'}]});
  assert.equal(parseSummary('I cannot do that'), null);
});

test('the speech engine is only kept if it is the right file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'speech-'));
  const good = Buffer.from('the right bytes');
  let body = Buffer.from('the wrong bytes');
  const server = createServer((_q, r) => r.end(body)).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const sha = createHash('sha256').update(good).digest('hex');
  const s = new Speech(join(dir, 'm'), `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, [['onnx/a.onnx', good.length, sha]]);
  try {
    assert.equal((await s.download(() => {})).ok, false);
    assert.equal(s.isReady(), false);
    assert.deepEqual(readdirSync(dir), []);
    body = good;
    const seen: number[] = [];
    assert.deepEqual(await s.download(p => seen.push(p)), {ok: true});
    assert.equal(seen.at(-1), 100);
    assert.equal(Buffer.from(s.read()!['onnx/a.onnx']).toString(), 'the right bytes');
  } finally {
    server.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test('the notes are named after the time on this laptop', () => {
  assert.equal(localId(new Date(2026, 11, 5, 3, 4, 5).getTime()), '2026-12-05-03-04-05');
});
