// Reactions and threads: above all, private messages stay private in both.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, stateFor, threadsOf, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;
function room3() {
  const room = new RoomCore('test-room');
  for (const [id, n] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, hello(id, n), 0);
  const say = (who: string, m: ClientMessage) => room.handle(who, m, 10).replies;
  const chat = (who: string | null) => stateFor(room.state, who).chat!;
  const last = () => room.state.chat!.at(-1)!;
  return {room, say, chat, last};
}
const errorOf = (r: ReturnType<ReturnType<typeof room3>['say']>) => (r[0].msg.type === 'error' ? r[0].msg.message : null);

test('react, react again, take it back', () => {
  const {say, last} = room3();
  say('a', {type: 'chat', text: 'hi'});
  const id = last().id;
  say('b', {type: 'react', id, reaction: 'agree', on: true});
  say('b', {type: 'react', id, reaction: 'agree', on: true});
  say('c', {type: 'react', id, reaction: 'agree', on: true});
  assert.deepEqual(last().reactions, {agree: ['b', 'c']});
  say('b', {type: 'react', id, reaction: 'agree', on: false});
  say('c', {type: 'react', id, reaction: 'agree', on: false});
  assert.equal(last().reactions, undefined);
});

test('nobody else can react to a private message, or see its reactions', () => {
  const {say, last, chat} = room3();
  say('a', {type: 'chat', text: 'secret plan', to: 'b'});
  const id = last().id;
  say('b', {type: 'react', id, reaction: 'love', on: true});
  const refused = say('c', {type: 'react', id, reaction: 'agree', on: true});
  // The same answer as for a message that never existed, and only to the person who asked.
  assert.deepEqual(refused, say('c', {type: 'react', id: 'nope', reaction: 'agree', on: true}));
  assert.equal(refused[0].to, 'sender');
  assert.deepEqual(last().reactions, {love: ['b']});
  assert.equal(chat('c').length, 0);
  assert.equal(chat(null).length, 0);
  assert.deepEqual(chat('a')[0].reactions, {love: ['b']});
});

test('replies to a private message are private to the same two people, whatever the sender says', () => {
  const {say, last, chat} = room3();
  say('a', {type: 'chat', text: 'psst', to: 'b'});
  const root = last().id;
  say('b', {type: 'chat', text: 'yes?', thread: root}); // no "to"
  assert.equal(last().to, 'a');
  say('a', {type: 'chat', text: 'later', thread: last().id}); // a reply to the reply
  assert.equal(last().to, 'b');
  assert.equal(last().thread, root);
  say('a', {type: 'chat', text: 'from my AI', thread: root, ai: true});
  assert.equal(last().to, 'b');
  assert.ok(errorOf(say('b', {type: 'chat', text: 'to Cat too', thread: root, to: 'c'})));
  const refused = say('c', {type: 'chat', text: 'let me in', thread: root});
  assert.deepEqual(refused, say('c', {type: 'chat', text: 'let me in', thread: 'nope'}));
  assert.equal(chat('a').length, 4);
  assert.equal(chat('b').length, 4);
  assert.equal(chat('c').length, 0);
  assert.equal(chat(null).length, 0);
});

test('a private reply cannot land in an open thread', () => {
  const {room, say, last} = room3();
  say('a', {type: 'chat', text: 'hello all'});
  assert.ok(errorOf(say('b', {type: 'chat', text: 'only for you', thread: last().id, to: 'a'})));
  assert.equal(room.state.chat!.length, 1);
});

test('a private thread stops when the other person has left', () => {
  const {say, last} = room3();
  say('a', {type: 'chat', text: 'psst', to: 'b'});
  say('b', {type: 'leave'});
  assert.equal(errorOf(say('a', {type: 'chat', text: 'still there?', thread: last().id})), 'That person is not in the room');
});

test('threads keep replies out of the main chat; a reply without its first message stands alone', () => {
  const {room, say, last} = room3();
  say('a', {type: 'chat', text: 'one'});
  const root = last().id;
  say('b', {type: 'chat', text: 'two', thread: root});
  let t = threadsOf(room.state.chat!);
  assert.deepEqual(t.main.map(c => c.text), ['one']);
  assert.deepEqual(t.replies.get(root)!.map(c => c.text), ['two']);
  t = threadsOf(room.state.chat!.slice(1));
  assert.deepEqual(t.main.map(c => c.text), ['two']);
});

test('the relay refuses made-up reactions and ids', () => {
  const p = (m: unknown) => parseClientMessage(JSON.stringify(m));
  assert.equal(p({type: 'react', id: 'x', reaction: '<img>', on: true}), null);
  assert.equal(p({type: 'react', id: 'x', reaction: 'agree'}), null);
  assert.equal(p({type: 'react', id: 'x'.repeat(65), reaction: 'agree', on: true}), null);
  assert.equal(p({type: 'chat', text: 'hi', thread: 5}), null);
  assert.deepEqual(p({type: 'react', id: 'x', reaction: 'agree', on: true, extra: 1}), {type: 'react', id: 'x', reaction: 'agree', on: true});
});
