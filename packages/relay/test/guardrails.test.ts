// Room rules, protected folders and undo requests, as the relay decides them.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, type AccessResult, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

function room() {
  const r = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) r.handle(null, {type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}, 0);
  const say = (who: string, msg: ClientMessage, now = 1000) => r.handle(who, msg, now).replies.map(x => x.msg);
  const err = (who: string, msg: ClientMessage, now?: number) => {
    const m = say(who, msg, now)[0];
    return m.type === 'error' ? m.message : null;
  };
  const ask = (who: string, paths: string[], now = 1000) => say(who, {type: 'access_ask', paths, what: 'edit'}, now).find((m): m is AccessResult => m.type === 'access_result')!;
  return {r, say, err, ask};
}

test('only the host writes rules; everyone gets them; secrets are refused; empty takes them away', () => {
  const {r, say, err} = room();
  assert.match(err('b', {type: 'set_rules', text: 'Always use tabs'})!, /Only the host/);
  say('a', {type: 'set_rules', text: 'Never touch the database'}, 5000);
  assert.deepEqual(r.state.rules, {text: 'Never touch the database', by: 'a', at: 5000});
  assert.match(err('a', {type: 'set_rules', text: 'password: hunter2hunter2'})!, /a password/);
  say('a', {type: 'set_rules', text: 'Never touch the database'}, 9000);
  assert.equal(r.state.rules?.at, 5000, 'saving the same text is not a change');
  say('a', {type: 'set_rules', text: ''});
  assert.equal(r.state.rules, undefined);
});

test('a protected folder needs the host: ask, allow once, spent after one change', () => {
  const {r, say, err, ask} = room();
  assert.match(err('b', {type: 'protect', path: 'db', on: true})!, /Only the host/);
  say('a', {type: 'protect', path: 'db', on: true});
  assert.equal(ask('b', ['src/App.tsx']).allowed, true);
  assert.equal(ask('b', ['dbx/file.ts']).allowed, true, 'a name that only starts the same is not inside');
  const first = ask('b', ['DB/schema.sql']);
  assert.deepEqual([first.allowed, first.why, first.host], [false, 'asked', 'Ana']);
  ask('b', ['db/schema.sql']);
  assert.equal(r.state.access!.length, 1, 'asking again does not pile up requests');
  const id = r.state.access![0].id;
  assert.match(err('b', {type: 'access_answer', id, answer: 'hour'})!, /Only the host/);
  say('a', {type: 'access_answer', id, answer: 'once'});
  assert.equal(ask('c', ['db/schema.sql']).allowed, false, "Ben's OK is not Cat's");
  assert.equal(ask('b', ['db/other.sql']).allowed, false, 'once is for the file that was asked for');
  assert.equal(ask('b', ['db/schema.sql']).allowed, true);
  assert.equal(ask('b', ['db/schema.sql']).allowed, false, 'spent');
});

test('allow for an hour covers the folder and runs out; no stays no for a while', () => {
  const {r, say, ask} = room();
  say('a', {type: 'protect', path: 'db', on: true});
  ask('b', ['db/a.sql'], 1000);
  say('a', {type: 'access_answer', id: r.state.access![0].id, answer: 'hour'}, 2000);
  assert.equal(ask('b', ['db/b.sql'], 3000).allowed, true);
  assert.equal(ask('b', ['db/b.sql'], 2000 + 3_600_001).allowed, false);
  ask('c', ['db/a.sql'], 1000);
  const c = r.state.access!.find(x => x.by === 'c')!;
  say('a', {type: 'access_answer', id: c.id, answer: 'no'}, 2000);
  assert.equal(ask('c', ['db/a.sql'], 3000).why, 'no');
  assert.equal(ask('c', ['db/a.sql'], 2000 + 11 * 60_000).why, 'asked', 'later it may ask again');
});

test("the host's own AI asks too; taking protection away closes open questions; leaving takes yours along", () => {
  const {r, say, ask} = room();
  say('a', {type: 'protect', path: 'db', on: true});
  assert.equal(ask('a', ['db/a.sql']).allowed, false);
  ask('b', ['db/a.sql']);
  say('b', {type: 'leave'});
  assert.deepEqual(r.state.access!.map(x => x.by), ['a']);
  say('a', {type: 'protect', path: 'db', on: false});
  assert.deepEqual(r.state.access, []);
  assert.equal(ask('a', ['db/a.sql']).allowed, true);
});

test('undo requests go to one person, and only they answer', () => {
  const {r, say, err} = room();
  assert.match(err('b', {type: 'undo_ask', to: 'b', path: 'x.ts', changedAt: 5})!, /not in the room/);
  say('b', {type: 'undo_ask', to: 'a', path: 'src/x.ts', changedAt: 5});
  say('b', {type: 'undo_ask', to: 'a', path: 'src/x.ts', changedAt: 5});
  assert.equal(r.state.undos!.length, 1);
  const id = r.state.undos![0].id;
  assert.match(err('c', {type: 'undo_answer', id, done: true})!, /already answered/);
  say('a', {type: 'undo_answer', id, done: true});
  assert.equal(r.state.undos![0].status, 'done');
});

test('a note can be removed by its writer or the host', () => {
  const {r, say, err} = room();
  say('b', {type: 'add_note', kind: 'decision', text: 'Use Postgres'});
  const id = r.state.notes[0].id;
  assert.match(err('c', {type: 'remove_note', id})!, /Only whoever wrote it/);
  say('a', {type: 'remove_note', id});
  assert.equal(r.state.notes.length, 0);
});

test('badly formed messages are refused', () => {
  const bad: unknown[] = [
    {type: 'set_rules', text: 'x'.repeat(2001)},
    {type: 'set_rules', text: 5},
    {type: 'protect', path: '../other', on: true},
    {type: 'protect', path: 'C:/Windows', on: true},
    {type: 'protect', path: '.', on: true},
    {type: 'protect', path: 'db'},
    {type: 'access_ask', paths: [], what: 'edit'},
    {type: 'access_ask', paths: ['../x'], what: 'edit'},
    {type: 'access_answer', id: 'x', answer: 'always'},
    {type: 'undo_ask', to: 'a', path: '/etc/passwd', changedAt: 1},
    {type: 'undo_ask', to: 'a', path: 'x', changedAt: 'now'},
  ];
  for (const m of bad) assert.equal(parseClientMessage(JSON.stringify(m)), null, JSON.stringify(m));
  assert.deepEqual(parseClientMessage('{"type":"protect","path":"db\\\\","on":true}'), {type: 'protect', path: 'db', on: true});
});
