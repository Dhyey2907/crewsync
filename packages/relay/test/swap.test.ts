import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bestAt, deadEndsFor, deadEndText, editClashes, missingSettings, parseAhead, parseClientMessage, scorecard, versionGaps, workKind, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

let clock = 1000;
function crew() {
  const room = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cy']]) room.handle(null, {type: 'hello', version: 1, member: {id, name, agent: id === 'b' ? 'gemini-cli' : 'claude-code'}}, clock++);
  const say = (who: string, msg: ClientMessage) => {
    const r = room.handle(who, msg, clock++).replies[0].msg;
    return r.type === 'error' ? r.message : null;
  };
  const m = (id: string) => room.state.members.find(x => x.id === id)!;
  return {room, say, m, swaps: () => room.state.extras!.swaps!};
}
const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));

test('a swap changes task, files, claims and board card at once, only on a yes', () => {
  const {room, say, m, swaps} = crew();
  say('a', {type: 'board_add', kind: 'task', title: 'Login page'});
  say('a', {type: 'board_take'});
  say('a', {type: 'set_task', task: 'Login page', files: ['src/login.ts']});
  assert.match(say('a', {type: 'swap_ask', to: 'b', note: 'Form done'})!, /Ben has no task/);
  say('b', {type: 'set_task', task: 'Search', files: ['src/search.ts']});
  say('a', {type: 'claim', paths: ['src/login.ts'], reason: 'form', minutes: 10});
  say('b', {type: 'claim', paths: ['src/search.ts'], reason: 'index', minutes: 10});
  say('c', {type: 'claim', paths: ['x.ts'], reason: 'mine', minutes: 10});
  assert.equal(say('a', {type: 'swap_ask', to: 'b', note: 'Form done, checks left'}), null);
  const id = swaps()[0].id;
  assert.equal(m('a').task, 'Login page', 'nothing changes before the yes');
  assert.match(say('a', {type: 'swap_answer', id, ok: true})!, /Only the person/);
  assert.match(say('c', {type: 'swap_answer', id, ok: true})!, /Only the person/);
  assert.match(say('c', {type: 'swap_ask', to: 'b', note: 'x'})!, /no task/);
  assert.equal(say('b', {type: 'swap_answer', id, ok: true, note: 'Index built'}), null);
  assert.deepEqual([m('a').task, m('b').task, m('a').files, m('b').files], ['Search', 'Login page', ['src/search.ts'], ['src/login.ts']]);
  assert.deepEqual(Object.fromEntries(room.state.claims.map(c => [c.path, c.owner])), {'src/login.ts': 'b', 'src/search.ts': 'a', 'x.ts': 'c'});
  assert.equal(room.state.board![0].owner, 'b');
  assert.deepEqual([swaps()[0].state, swaps()[0].answer], ['yes', 'Index built']);
  assert.match(say('b', {type: 'swap_answer', id, ok: true})!, /not waiting/);
});

test('a swap is off when a task changed, someone takes it back, or leaves', () => {
  const {say, m, swaps} = crew();
  const both = () => (say('a', {type: 'set_task', task: 'One', files: []}), say('b', {type: 'set_task', task: 'Two', files: []}));
  both();
  say('a', {type: 'swap_ask', to: 'b', note: 'x'});
  assert.match(say('a', {type: 'swap_ask', to: 'b', note: 'x'})!, /already has a swap/);
  say('b', {type: 'set_task', task: 'Three', files: []});
  assert.match(say('b', {type: 'swap_answer', id: swaps()[0].id, ok: true})!, /changed since/);
  assert.deepEqual([m('a').task, m('b').task], ['One', 'Three']);
  say('a', {type: 'swap_ask', to: 'b', note: 'x'});
  assert.equal(say('a', {type: 'swap_answer', id: swaps()[1].id, ok: false}), null);
  assert.match(say('a', {type: 'swap_ask', to: 'b', note: 'token: ghp_0123456789abcdefghijklmnopqrstuvwxyz'})!, /Not sent/);
  say('a', {type: 'swap_ask', to: 'b', note: 'x'});
  say('b', {type: 'leave'});
  assert.deepEqual(swaps().map(s => s.state), ['no', 'no', 'no']);
  assert.equal(parse({type: 'swap_ask', to: 'b', note: ' '}), null);
});

test('the scorecard counts finished work and what needed a fix, per person and AI', () => {
  const {room, say} = crew();
  const done = (who: string, title: string) => {
    say(who, {type: 'board_add', kind: 'task', title});
    const id = room.state.board!.at(-1)!.id;
    say(who, {type: 'board_take', id});
    say(who, {type: 'board_done', id});
    return id;
  };
  const ids = ['Login page', 'Menu button', 'Search form'].map(t => done('a', t));
  ['Cart page', 'Help page', 'Shop page'].forEach(t => done('b', t));
  assert.deepEqual(parse({type: 'board_add', kind: 'bug', title: 'Broken login', fixes: ids[0]}), {type: 'board_add', kind: 'bug', title: 'Broken login', fixes: ids[0]});
  say('b', {type: 'board_add', kind: 'bug', title: 'Broken login', fixes: ids[0]});
  say('b', {type: 'board_add', kind: 'bug', title: 'Nothing', fixes: 'made-up'});
  assert.equal(room.state.board!.at(-1)!.fixes, undefined);
  const s = scorecard(room.state.board!, room.state.members);
  assert.deepEqual(s.map(x => [x.who, x.agent, x.kind, x.done, x.fixes]), [['b', 'gemini-cli', 'Frontend', 3, 0], ['a', 'claude-code', 'Frontend', 3, 1]]);
  assert.deepEqual(bestAt(s).map(x => x.who), ['b']);
  assert.equal(workKind({kind: 'task', title: 'Write tests for login page'}), 'Tests');
});

test('dead ends are found again by their words or files', () => {
  const notes = [
    {kind: 'dont-redo', text: deadEndText('Resizing pictures in the browser with canvas.', 'Safari runs out of memory.', ['src/resize.ts'])},
    {kind: 'dont-redo', text: 'Resizing pictures is done'},
  ];
  assert.equal(deadEndsFor(notes, 'Resize big pictures, maybe with canvas').length, 1);
  assert.equal(deadEndsFor(notes, 'Something else', ['src/resize.ts']).length, 1);
  assert.equal(deadEndsFor(notes, 'Write the login page').length, 0);
});

test('clashes: the same lines in the same saved version, but not the same change', () => {
  const f = (from: number, count: number, print: string, base = 'a'.repeat(40)) => [{path: 'a.ts', base, edits: [{from, count, print: print.repeat(16)}]}];
  const hit = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) => editClashes(x, [{who: 'b', edits: y}]).length;
  assert.equal(hit(f(5, 2, 'a'), f(6, 1, 'b')), 1, 'overlap');
  assert.equal(hit(f(5, 2, 'a'), f(7, 1, 'b')), 1, 'right next to each other');
  assert.equal(hit(f(5, 2, 'a'), f(20, 1, 'b')), 0);
  assert.equal(hit(f(5, 2, 'a'), f(5, 2, 'a')), 0, 'the same change');
  assert.equal(hit(f(5, 0, 'a'), f(5, 0, 'b')), 1, 'both add lines at one place');
  assert.equal(hit(f(5, 2, 'a'), f(5, 2, 'b', 'b'.repeat(40))), 0, 'another saved version: line numbers mean nothing');
  assert.equal(editClashes(null, [{who: 'b', edits: f(1, 1, 'a')}]).length, 0);
});

test('version gaps and missing settings', () => {
  assert.deepEqual(versionGaps([{dir: '', name: 'react', version: '18.2.0'}, {dir: '', name: 'vite', version: '6.0.0'}], [{who: 'b', installed: [{dir: '', name: 'react', version: '19.0.0'}, {dir: '', name: 'vite', version: '6.0.0'}, {dir: 'web', name: 'x', version: '1.0.0'}]}]), [{dir: '', name: 'react', who: 'b', mine: '18.2.0', theirs: '19.0.0'}]);
  assert.deepEqual(missingSettings([{name: 'A', file: '.env'}], [{who: 'b', names: [{name: 'A', file: '.env'}, {name: 'KEY', file: '.env.local'}]}, {who: 'c', names: [{name: 'KEY', file: '.env'}]}]), [{name: 'KEY', file: '.env.local', who: ['b', 'c']}]);
  assert.deepEqual(missingSettings(null, [{who: 'b', names: [{name: 'A', file: '.env'}]}]), []);
});

test('early warnings from others are checked before use', () => {
  const ok = {kind: 'a_status', edits: null, shapes: null, installed: null, names: null};
  assert.ok(parseAhead(ok));
  assert.ok(parseAhead({...ok, names: [{name: 'API_KEY', file: 'web/.env.local'}]}));
  assert.ok(parseAhead({kind: 't_ask', id: '12345678', commands: [{name: 'test', run: 'x'}], files: [{path: 'src/x.ts', hash: 'a'.repeat(64)}]}));
  assert.equal(parseAhead({...ok, names: [{name: 'A=secret', file: '.env'}]}), null);
  assert.equal(parseAhead({...ok, installed: [{dir: '../x', name: 'react', version: '1.0.0'}]}), null);
  assert.equal(parseAhead({...ok, installed: [{dir: '', name: 'react', version: '1.0.0 && calc'}]}), null);
  assert.equal(parseAhead({...ok, edits: [{path: '../../x', base: 'new', edits: []}]}), null);
  assert.equal(parseAhead({kind: 't_ask', id: '12345678', commands: [{name: 'test', run: 'x'}], files: [{path: 'C:/x', hash: 'a'.repeat(64)}]}), null);
  assert.equal(parseAhead({kind: 'b_part', id: '12345678', what: 'try', part: 2, parts: 2, data: ''}), null);
  assert.equal(parseAhead({kind: 'b_part', id: '../../etc', what: 'try', part: 0, parts: 1, data: ''}), null);
});
