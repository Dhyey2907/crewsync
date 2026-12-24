import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drawingText, lendOf, parseClientMessage, shelfFile, SKILL_LIMIT, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;
let clock = 1000;
function crew() {
  const room = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, hello(id, name), clock++);
  const say = (who: string, msg: ClientMessage) => {
    const r = room.handle(who, msg, clock++).replies[0].msg;
    return r.type === 'error' ? r.message : null;
  };
  return {room, say, x: () => room.state.extras!};
}
const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));
const pen = (points: number[]) => ({type: 'draw_add', stroke: {tool: 'pen', color: 'ink', points}}) as const;

test('a skill is shared, updated by its owner only, and never with a key in it', () => {
  const {say, x} = crew();
  assert.equal(say('a', {type: 'skill_save', title: 'Release', text: 'Run the tests, then tag.'}), null);
  assert.equal(say('a', {type: 'skill_save', title: 'release', text: 'Run the tests twice, then tag.'}), null);
  assert.equal(x().skills!.length, 1, 'the same name updates it');
  assert.match(x().skills![0].text, /twice/);
  assert.match(say('b', {type: 'skill_save', title: 'Release', text: 'mine'})!, /Ana shared that one/);
  assert.match(say('b', {type: 'skill_save', title: 'Deploy', text: 'token: ghp_0123456789abcdefghijklmnopqrstuvwxyz'})!, /Not shared/);
  assert.match(say('b', {type: 'skill_remove', id: x().skills![0].id})!, /Only whoever/);
  assert.equal(say('a', {type: 'skill_remove', id: x().skills![0].id}), null);
  for (let i = 0; i < SKILL_LIMIT; i++) say('b', {type: 'skill_save', title: `s${i}`, text: 'x'});
  assert.match(say('b', {type: 'skill_save', title: 'one more', text: 'x'})!, /Remove one first/);
});

test('an AI is lent to one person for a while, and either of them can end it', () => {
  const {room, say, x} = crew();
  assert.match(say('a', {type: 'lend_start', to: 'a', minutes: 60})!, /not in the room/);
  assert.equal(say('a', {type: 'lend_start', to: 'b', minutes: 60}), null);
  const {id, until} = x().lends![0];
  assert.ok(lendOf(x(), 'a', 'b', until - 1));
  assert.equal(lendOf(x(), 'a', 'b', until), undefined, 'it ends by itself');
  assert.equal(lendOf(x(), 'b', 'a', until - 1), undefined, 'only one way');
  assert.equal(lendOf(x(), 'a', 'c', until - 1), undefined, 'only for Ben');
  assert.match(say('c', {type: 'lend_stop', id})!, /Only the two/);
  assert.equal(say('b', {type: 'lend_stop', id}), null);
  assert.equal(x().lends!.length, 0);
  say('a', {type: 'lend_start', to: 'b', minutes: 30});
  say('a', {type: 'lend_start', to: 'b', minutes: 120});
  assert.equal(x().lends!.length, 1, 'a new one replaces the old one');
  room.handle('a', {type: 'leave'}, clock++);
  assert.equal(x().lends!.length, 0, 'leaving ends it straight away');
  assert.equal(parse({type: 'lend_start', to: 'b', minutes: 99999}), null);
});

test('the stuck note shows until the AI gets on, and goes when they go offline', () => {
  const {room, say} = crew();
  say('b', {type: 'ai_stuck', text: 'npm test failed 3 times'});
  assert.equal(room.member('b')!.stuck!.text, 'npm test failed 3 times');
  say('b', {type: 'ai_unstuck'});
  assert.equal(room.member('b')!.stuck, undefined);
  say('b', {type: 'ai_stuck', text: 'again'});
  room.disconnect('b', false, clock++);
  assert.equal(room.member('b')!.stuck, undefined);
});

test('the tour is replaced as a whole and removed by its writer or the host', () => {
  const {say, x} = crew();
  assert.equal(say('b', {type: 'tour_save', text: '# Start here'}), null);
  assert.match(say('c', {type: 'tour_clear'})!, /Only whoever/);
  assert.equal(say('a', {type: 'tour_clear'}), null, 'Ana is the host');
  assert.equal(x().tour, undefined);
});

test('drawing: undo takes only your own newest line, sizes are kept in check', () => {
  const {say, x} = crew();
  say('a', pen([0, 0, 10, 10]));
  say('b', pen([5, 5, 20, 20]));
  say('a', {type: 'draw_undo'});
  assert.deepEqual(x().drawing!.map(s => s.by), ['b']);
  say('b', {type: 'draw_add', stroke: {tool: 'text', color: 'red', points: [3, 4], text: 'Login'}});
  assert.deepEqual(drawingText(x().drawing!), ['Login']);
  let refused: string | null = null;
  for (let i = 0; i < 400 && !refused; i++) refused = say('b', pen(Array.from({length: 300}, (_, k) => k)));
  assert.match(refused!, /full/);
  assert.equal(say('c', {type: 'draw_clear'}), null);
  assert.equal(x().drawing!.length, 0);
  assert.equal(parse(pen([1])), null);
  assert.equal(parse(pen([1, 2, 3, 'x' as unknown as number])), null);
  assert.deepEqual((parse(pen([-5, 99999, 3.4, 7])) as {stroke: {points: number[]}}).stroke.points, [0, 1000, 3, 7]);
});

test('the image shelf keeps names only, and only its owner or the host takes one off', () => {
  const {say, x} = crew();
  const id = 'ab'.repeat(16);
  assert.equal(parse({type: 'shelf_add', id: '../x', name: 'Logo'}), null);
  assert.equal(parse({type: 'shelf_add', id, name: ' '}), null);
  assert.deepEqual(parse({type: 'shelf_add', id, name: ' Logo '}), {type: 'shelf_add', id, name: 'Logo'});
  assert.equal(shelfFile('../Trip logo?.png', id), 'trip-logo-png-ababab');
  assert.equal(shelfFile('\u65c5', id), 'image-ababab');
  assert.equal(say('b', {type: 'shelf_add', id, name: 'Logo'}), null);
  assert.match(say('c', {type: 'shelf_add', id, name: 'Mine'})!, /already, as "Logo"/);
  assert.match(say('c', {type: 'shelf_remove', id})!, /Only whoever/);
  assert.deepEqual(x().shelf!.map(s => [s.name, s.by]), [['Logo', 'b']]);
  assert.equal(say('a', {type: 'shelf_remove', id}), null);
  assert.equal(x().shelf!.length, 0);
});
