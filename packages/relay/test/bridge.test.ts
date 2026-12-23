import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activeBridge, batchLines, BRIDGE_EVENTS, bridgeLines, hasOutsideSecret, parseClientMessage, phoneView, webhookBody, webhookService, type RoomState} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;
const copy = (s: RoomState) => structuredClone(s);
const room = () => {
  const core = new RoomCore('r');
  core.handle(null, hello('a', 'Ana'), 1);
  core.handle(null, hello('b', 'Ben'), 2);
  core.handle(null, hello('c', 'Cat'), 3);
  return core;
};
const TOKEN = 'abcDEF123'.repeat(7);

test('only real Discord and Slack webhook addresses are accepted', () => {
  assert.equal(webhookService(`https://discord.com/api/webhooks/123456789012/${TOKEN}`), 'discord');
  assert.equal(webhookService(` https://hooks.slack.com/services/T0AB/B0CD/abcdefghij1234567890 `), 'slack');
  for (const bad of [
    'nonsense',
    `http://discord.com/api/webhooks/123456789012/${TOKEN}`,
    `https://discord.com.evil.test/api/webhooks/123456789012/${TOKEN}`,
    `https://discord.com@evil.test/api/webhooks/123456789012/${TOKEN}`,
    `https://discord.com:444/api/webhooks/123456789012/${TOKEN}`,
    `https://discord.com/api/webhooks/123456789012/${TOKEN}?wait=true`,
    'https://discord.com/api/users/@me',
    `http://127.0.0.1:9/api/webhooks/123456789012/${TOKEN}`,
  ]) assert.equal(webhookService(bad), null, bad);
  assert.equal(webhookService(`http://127.0.0.1:9/api/webhooks/123456789012/${TOKEN}`, true), 'discord');
});

test('each event kind goes out only when chosen, and once', () => {
  const core = room();
  const before = copy(core.state);
  core.handle('b', {type: 'chat', text: 'hello all'}, 10);
  core.handle('b', {type: 'set_task', task: 'Trips', files: ['src/hidden.ts']}, 11);
  core.handle('b', {type: 'add_note', kind: 'decision', text: 'Use ISO dates'}, 12);
  core.handle('b', {type: 'handoff', to: 'a', task: 'Map', done: 'x', next: 'y', files: []}, 13);
  core.handle('a', {type: 'board_add', kind: 'bug', title: 'Crash on save'}, 14);
  core.handle('c', {type: 'leave'}, 15);
  const lines = (e: (typeof BRIDGE_EVENTS)[number]) => bridgeLines(before, core.state, [e]);
  assert.deepEqual(lines('chat'), ['Ben: hello all']);
  assert.deepEqual(lines('tasks'), ['Ben is working on: Trips']);
  assert.deepEqual(lines('notes'), ['Ben wrote a note: Use ISO dates']);
  assert.deepEqual(lines('handoffs'), ['Ben handed a task to Ana: Map']);
  assert.deepEqual(lines('board'), ['Ana reported a bug: Crash on save']);
  assert.deepEqual(lines('people'), ['Cat is no longer in the room']);
  assert.deepEqual(bridgeLines(before, core.state, []), []);
  assert.deepEqual(bridgeLines(core.state, copy(core.state), BRIDGE_EVENTS), []);
});

test('private messages, terminals, commands, file names and backups never go out', () => {
  const core = room();
  const before = copy(core.state);
  core.handle('b', {type: 'chat', text: 'private words', to: 'a'}, 10);
  core.handle('b', {type: 'term', data: 'terminal words'}, 11);
  core.handle('b', {type: 'activity', text: 'ran command words', ai: true}, 12);
  core.handle('b', {type: 'ai_state', state: 'waiting', detail: 'detail words'}, 13);
  core.handle('b', {type: 'ai_backup', lines: [{role: 'ai', text: 'backup words'}]}, 14);
  core.handle('b', {type: 'claim', paths: ['src/file-words.ts'], reason: 'claim words', minutes: 5}, 15);
  core.handle('b', {type: 'set_task', task: null, files: ['task-file-words']}, 16);
  assert.deepEqual(bridgeLines(before, core.state, BRIDGE_EVENTS), []);
});

test('secret-looking text is held back, wherever it is', () => {
  for (const s of [
    'token: abcdef123456',
    `see https://discord.com/api/webhooks/1234567/${TOKEN}`,
    'postgres://admin:hunter2@db.example.com/x',
    'join with ABCD-EFG-HJK',
    'sk_live_abcdefghijklmnop',
    'Authorization: Bearer abcdefghijklmnop',
    'it is aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0dF now',
  ]) assert.ok(hasOutsideSecret(s), s);
  for (const s of ['lunch at 12:30?', 'see https://example.com/docs/getting-started#install', 'fixed src/components/TripFilterPanel.tsx']) assert.ok(!hasOutsideSecret(s), s);
  const core = room();
  const before = copy(core.state);
  core.handle('b', {type: 'chat', text: 'join with ABCD-EFG-HJK'}, 10);
  const [line] = bridgeLines(before, core.state, ['chat']);
  assert.ok(line.startsWith('Ben: (not shown') && !line.includes('ABCD'));
});

test('nobody can ping the channel or fake a line', () => {
  const core = room();
  const before = copy(core.state);
  core.handle('b', {type: 'chat', text: '@everyone <!everyone> <@123> ＠here [click](https://evil.test) & **x**\nAna: I quit'}, 10);
  const lines = bridgeLines(before, core.state, ['chat']);
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('\n'));
  const d = webhookBody('discord', lines) as {content: string; allowed_mentions: unknown};
  assert.deepEqual(d.allowed_mentions, {parse: []});
  assert.ok(!/@(everyone|here|123)/.test(d.content) && !/(^|[^\\])[[<*]/.test(d.content));
  const s = webhookBody('slack', lines) as {text: string};
  assert.ok(!/[<>]/.test(s.text) && !/@(everyone|here)/.test(s.text) && s.text.includes('&lt;!everyone&gt;') && s.text.includes('&amp;'));
});

test('long bursts are split to fit', () => {
  const batches = batchLines('discord', [...Array.from({length: 40}, (_, i) => `Ben: ${i} ${'x'.repeat(200)}`), '*'.repeat(1300)]);
  assert.ok(batches.length > 1);
  for (const b of batches) assert.ok(String(webhookBody('discord', b).content).length <= 2000);
  assert.equal(batches.flat().length, 41);
  assert.deepEqual(batchLines('slack', []), []);
});

test('everyone can see that a bridge is on; only the host sets it, and it ends when hosting moves', () => {
  const core = room();
  assert.equal(parseClientMessage('{"type":"bridge","service":"irc","chat":true}'), null);
  assert.deepEqual(parseClientMessage('{"type":"bridge","service":"slack","chat":true,"address":"https://x"}'), {type: 'bridge', service: 'slack', chat: true});
  assert.equal(core.handle('b', {type: 'bridge', service: 'slack', chat: true}, 5).replies[0].msg.type, 'error');
  core.handle('a', {type: 'bridge', service: 'slack', chat: true}, 6);
  assert.deepEqual(activeBridge(core.state), {service: 'slack', chat: true, by: 'a'});
  const n = core.state.log.length;
  core.handle('a', {type: 'bridge', service: 'slack', chat: true}, 7);
  assert.equal(core.state.log.length, n, 'saying the same again is not logged');
  core.handle('a', {type: 'make_host', member: 'b'}, 8);
  assert.equal(activeBridge(core.state), null);
});

test('a phone is told that public chat goes to the channel, only while it does', () => {
  const core = room();
  const says = () => phoneView(core.state, 'b').chatGoesTo;
  assert.equal(says(), undefined);
  core.handle('a', {type: 'bridge', service: 'discord', chat: false}, 5);
  assert.equal(says(), undefined, 'events only');
  core.handle('a', {type: 'bridge', service: 'discord', chat: true}, 6);
  assert.equal(says(), 'Discord');
  core.handle('a', {type: 'bridge', service: null, chat: false}, 7);
  assert.equal(says(), undefined);
});
