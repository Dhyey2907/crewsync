// Quiet hours, staying awake, settings copies, problem reports and the file of a finished room.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RoomState} from '@crewsync/shared';
import {Activity} from '../electron/awake';
import {DEFAULTS} from '../electron/laptop-settings';
import {Problems} from '../electron/problems';
import {isQuiet} from '../electron/quiet';
import {settingsCopy, settingsFromCopy} from '../electron/settings-copy';
import {roomFileHtml} from '../src/roomFile';
import {NEWS} from '../src/whatsNew';
import {firstLink} from '../src/links';

test('quiet hours also hold past midnight', () => {
  const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);
  const night = {quiet: true, quietFrom: '22:00', quietTo: '08:00'};
  assert.deepEqual([21, 22, 23, 0, 7, 8, 12].map(h => isQuiet(night, at(h))), [false, true, true, true, true, false, false]);
  assert.equal(isQuiet({...night, quiet: false}, at(23)), false);
  assert.equal(isQuiet({quiet: true, quietFrom: '13:00', quietTo: '14:30'}, at(14, 29)), true);
  assert.equal(isQuiet({quiet: true, quietFrom: '09:00', quietTo: '09:00'}, at(9)), false);
});

test('an AI that redraws is at work; a prompt, a dev server or one that waits is not', () => {
  const a = new Activity();
  for (let s = 0; s < 10; s++) for (let i = 0; i < 5; i++) a.saw('server:web', s * 1000 + i);
  assert.equal(a.isBusy(10_000), false);
  for (let i = 0; i < 500; i++) a.saw('mine', 10_000 + i);
  assert.equal(a.isBusy(11_000), false, 'one burst');
  for (let s = 10; s < 18; s++) a.saw('mine', s * 1000);
  assert.equal(a.isBusy(18_000), true);
  assert.equal(a.isBusy(40_000), false);
});

test('a settings copy has only choices, and an odd file changes nothing', () => {
  const mine = {...DEFAULTS, accent: 'green' as const, quiet: true, projectsFolder: 'C:/secret place'};
  const text = settingsCopy(mine, {'crewsync.chat.reactions': 'off', 'crewsync.todo.abc': 'buy milk', 'crewsync.notices': 'x'.repeat(100)}, '0.8.0');
  assert.doesNotMatch(text, /secret place|buy milk|xxxx/);
  const back = settingsFromCopy(text, DEFAULTS);
  assert.ok(back.ok);
  assert.deepEqual([back.settings.accent, back.settings.quiet, back.changes, back.prefs], ['green', true, 2, {'crewsync.chat.reactions': 'off'}]);
  assert.equal('projectsFolder' in back.settings, false);
  assert.equal(settingsFromCopy('{"crewsync":"settings","settings":{"accent":"evil","projectsFolder":"C:/x"}}', DEFAULTS).ok, true);
  for (const bad of ['', 'null', '[]', '{"a":1}']) assert.equal(settingsFromCopy(bad, DEFAULTS).ok, false);
});

test('a problem report leaves out who and where', () => {
  const p = new Problems({home: 'C:\\Users\\Jo Smith', project: () => 'D:\\work\\Secret Shop'});
  p.add('app', 'Error: no\n at C:\\Users\\Jo Smith\\x.ts\n at file:///D:/work/Secret%20Shop/a.js\n key sk-ant-abcdefghijklmnopqrstuvwxyz jo@example.com wss://r/rooms/blue-fox-1/ws');
  p.add('window', String.raw`{"file":"C:\\Users\\Kim Lee\\x.ts"}`);
  p.add('app', 'Error at /home/sam/x');
  p.add('app', 'Error at /home/sam/x');
  const r = p.report({version: '0.8.0', layout: 'new'});
  assert.doesNotMatch(r, /Jo Smith|Kim|Secret|sk-ant-a|jo@|blue-fox|sam/);
  assert.match(r, /\[home\]/);
  assert.match(r, /\[project\]/);
  assert.match(r, /2 times/);
});

test('the file of a room has the chat, notes and board, and no private messages', () => {
  const state = {
    roomId: 'r', members: [{id: 'a', name: 'Ana <b>'}, {id: 'b', name: 'Ben'}], claims: [], handoffs: [], log: [],
    notes: [{id: 'n', kind: 'decision', text: 'Use Postgres', by: 'a', at: 1}, {id: 'm', kind: 'discovery', text: 'Slow query', by: 'b', at: 1}],
    chat: [{id: '1', by: 'a', text: '<script>alert(1)</script>', at: 1}, {id: '2', by: 'a', to: 'b', text: 'only for Ben', at: 2}, {id: '3', by: 'b', text: `Look [file ${'a'.repeat(32)} 5 plan.pdf]`, at: 3}],
    board: [{id: 't', title: 'Login', kind: 'task', status: 'done', by: 'a', owner: 'b', at: 1, doneAt: 2, checks: [{id: 'c', text: 'Form', done: true}]}],
  } as unknown as RoomState;
  const html = roomFileHtml(state, 'Shop', 5, () => 'then');
  assert.ok(html.startsWith('<!doctype html>'));
  assert.doesNotMatch(html, /only for Ben|<script>|<b>/);
  for (const has of ['Use Postgres', 'Slow query', 'Login', '[x] Form', '(file: plan.pdf)', 'Decisions', '&lt;script&gt;']) assert.ok(html.includes(has), has);
});

test('links are found in a message, and the news matches its version', () => {
  assert.equal(firstLink('see https://example.com/a_(b), ok'), 'https://example.com/a_(b)');
  assert.equal(firstLink('(at http://x.org/a).'), 'http://x.org/a');
  assert.equal(firstLink('no link'), null);
  assert.match(NEWS[0].version, /^\d+\.\d+\.\d+$/);
});
