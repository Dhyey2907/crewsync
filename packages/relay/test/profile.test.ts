import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, PHOTO_LIMIT, PHOTO_MAX, photoProblem, plainJpeg, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

// The parts of a JPEG, enough for the check: size, tables left out, one byte-stuffed scan.
const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const jfif = seg(0xe0, [...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const size = (w: number, h: number) => seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
const scan = [...seg(0xda, [1, 1, 0, 0, 63, 0]), 1, 2, 0xff, 0, 3, 0xff, 0xd0, 4];
const jpeg = (o: {extra?: number[]; after?: number[]; w?: number; h?: number} = {}) =>
  Buffer.from([0xff, 0xd8, ...jfif, ...(o.extra ?? []), ...size(o.w ?? 128, o.h ?? 128), ...scan, 0xff, 0xd9, ...(o.after ?? [])]).toString('base64');

const hello = (id: string) => ({type: 'hello', version: 1, member: {id, name: id, agent: 'claude-code'}}) as const;
function room2() {
  const room = new RoomCore('test-room');
  room.handle(null, hello('ana'), 0);
  room.handle(null, hello('ben'), 0);
  const say = (who: string, m: ClientMessage) => room.handle(who, m, 10).replies;
  return {room, say};
}

test('only a small plain picture passes', () => {
  assert.equal(photoProblem(jpeg()), null);
  assert.match(photoProblem(jpeg({extra: seg(0xe1, [...Buffer.from('Exif\0\0GPS')])}))!, /hidden/);
  assert.match(photoProblem(jpeg({extra: seg(0xfe, [...Buffer.from('a comment')])}))!, /hidden/);
  assert.match(photoProblem(jpeg({extra: seg(0xe2, [...Buffer.from('ICC_PROFILE')])}))!, /hidden/);
  assert.match(photoProblem(jpeg({extra: seg(0xe0, [...Buffer.from('JFXX\0 thumbnail')])}))!, /hidden/);
  assert.match(photoProblem(jpeg({after: [...Buffer.from('PK zip')]}))!, /hidden after/);
  assert.match(photoProblem(jpeg({w: 4000}))!, /too big/);
  assert.match(photoProblem('A'.repeat(PHOTO_MAX + 4))!, /too big/);
  for (const bad of ['', 'abc', 'data:image/jpeg;base64,AAAA', Buffer.from('<svg onload=alert(1)>').toString('base64'), Buffer.from('\x89PNG\r\n\x1a\n').toString('base64')]) assert.match(photoProblem(bad)!, /not a picture/);
  assert.match(photoProblem(jpeg().slice(0, 40))!, /damaged/);
});

test('the extra parts a browser adds are taken out before sharing, the picture stays', () => {
  const extra = [...seg(0xe2, [...Buffer.from('ICC_PROFILE')]), ...seg(0xe1, [...Buffer.from('Exif GPS')]), ...seg(0xfe, [...Buffer.from('a comment')])];
  assert.equal(Buffer.from(plainJpeg(Buffer.from(jpeg({extra}), 'base64'))).toString('base64'), jpeg());
  // Junk never loops or passes.
  assert.notEqual(photoProblem(Buffer.from(plainJpeg(Buffer.from('not a picture'))).toString('base64')), null);
});

test('photos stay out of the room state and go only to the person who asks', () => {
  const {room, say} = room2();
  const data = jpeg();
  say('ana', {type: 'set_photo', data});
  const version = room.state.members[0].photo;
  assert.ok(version);
  assert.ok(!JSON.stringify(room.state).includes(data));
  assert.deepEqual(say('ben', {type: 'get_photo', member: 'ana'}), [{to: 'sender', msg: {type: 'photo', member: 'ana', photo: version, data}}]);
  assert.deepEqual(say('ana', {type: 'get_photo', member: 'ben'}), []);
  assert.equal(room.handle(null, {type: 'get_photo', member: 'ana'}, 0).replies[0].msg.type, 'error');
  say('ana', {type: 'set_photo', data});
  assert.notEqual(room.state.members[0].photo, version, 'a new photo is a new version');
});

test('a bad photo changes nothing', () => {
  const {room, say} = room2();
  assert.equal(say('ana', {type: 'set_photo', data: 'AAAA'})[0].msg.type, 'error');
  assert.equal(room.state.members[0].photo, undefined);
  assert.deepEqual(room.photos.takeChanges(), []);
});

test('removing a photo, leaving, and being removed delete it', () => {
  const {room, say} = room2();
  say('ana', {type: 'set_photo', data: jpeg()});
  assert.deepEqual(room.photos.takeChanges(), [['ana', jpeg()]]);
  say('ana', {type: 'set_photo', data: null});
  assert.equal(room.state.members[0].photo, undefined);
  assert.deepEqual(room.photos.takeChanges(), [['ana', null]]);
  for (const out of [() => say('ben', {type: 'leave'}), () => say('ana', {type: 'remove_member', member: 'ben'})]) {
    room.allow('ben');
    room.handle(null, hello('ben'), 0);
    say('ben', {type: 'set_photo', data: jpeg()});
    say('ben', {type: 'set_status', text: 'back at 6'});
    out();
    assert.equal(room.photos.get('ben'), undefined);
    const ben = room.state.members.find(m => m.id === 'ben')!;
    assert.deepEqual([ben.photo, ben.status], [undefined, undefined]);
  }
});

test('a room keeps a limited number of photos', () => {
  const room = new RoomCore('test-room');
  for (let i = 0; i <= PHOTO_LIMIT; i++) {
    room.handle(null, hello(`p${i}`), 0);
    const r = room.handle(`p${i}`, {type: 'set_photo', data: jpeg()}, 0).replies[0].msg.type;
    assert.equal(r, i < PHOTO_LIMIT ? 'state' : 'error');
  }
  assert.equal(room.handle('p0', {type: 'set_photo', data: jpeg()}, 0).replies[0].msg.type, 'state', 'replacing still works');
});

test('a status is short, trimmed, and never a key', () => {
  const p = (m: unknown) => parseClientMessage(JSON.stringify(m));
  assert.deepEqual(p({type: 'set_status', text: ' back at 6 '}), {type: 'set_status', text: 'back at 6'});
  assert.deepEqual(p({type: 'set_status', text: '  '}), {type: 'set_status', text: null});
  assert.equal(p({type: 'set_status', text: 'x'.repeat(61)}), null);
  assert.equal(p({type: 'set_photo', data: 'A'.repeat(PHOTO_MAX + 1)}), null);
  assert.equal(p({type: 'set_photo', data: 5}), null);
  const {room, say} = room2();
  say('ana', {type: 'set_status', text: 'back at 6'});
  assert.equal(room.state.members[0].status, 'back at 6');
  assert.equal(say('ana', {type: 'set_status', text: 'password: hunter22'})[0].msg.type, 'error');
  say('ana', {type: 'set_status', text: null});
  assert.equal(room.state.members[0].status, undefined);
});
