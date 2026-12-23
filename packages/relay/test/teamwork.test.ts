import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catchUp, emptyCostLog, findExperts, followModel, guessCost, guessText, parseClientMessage, trackCost, type ClientMessage, type RoomState} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;
let clock = 1000;
/** A room with Ana (host), Ben and Cat, and a shortcut to send as someone. Returns the error text, if any. */
function crew() {
  const room = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, hello(id, name), clock++);
  const say = (who: string, msg: ClientMessage) => {
    const r = room.handle(who, msg, clock++).replies[0].msg;
    return r.type === 'error' ? r.message : null;
  };
  const open = (who: string) => room.state.handoffs.find(h => h.to === who && h.status === 'open');
  return {room, say, open, pipe: () => room.state.teamwork!.pipelines![0]};
}
const trio: ClientMessage = {type: 'pipeline_start', title: 'Packing list', steps: [{to: 'a', task: 'Plan it'}, {to: 'b', task: 'Build it', model: 'haiku'}, {to: 'c', task: 'Test it'}]};

test('a pipeline goes from person to person, each step getting the result before it', () => {
  const {room, say, open, pipe} = crew();
  assert.equal(say('a', trio), null);
  const first = open('a')!; // the person who started it can have a step too
  assert.equal(first.next, 'Plan it');
  assert.equal(open('b'), undefined, 'the second step waits');
  say('a', {type: 'handoff_answer', id: first.id, accept: true});
  assert.equal(pipe().steps[0].status, 'doing');
  assert.equal(room.state.members[0].task, 'Packing list, step 1 of 3');
  assert.equal(room.state.board!.find(t => t.id === first.id)?.owner, 'a');
  say('a', {type: 'board_done', id: first.id, result: 'Use a checklist per trip'});
  const second = open('b')!;
  assert.match(second.done, /Ana's step gave: Use a checklist per trip/);
  assert.equal(second.model, 'haiku');
  say('b', {type: 'handoff_answer', id: second.id, accept: true});
  say('b', {type: 'board_done', id: second.id, result: 'Built packing.ts'});
  const third = open('c')!;
  say('c', {type: 'handoff_answer', id: third.id, accept: true});
  say('c', {type: 'board_done', id: third.id});
  assert.equal(pipe().status, 'done');
  assert.deepEqual(pipe().steps.map(s => s.status), ['done', 'done', 'done']);
});

test('a step that is turned down or given back waits for the starter, and never goes to someone else by itself', () => {
  const {room, say, open, pipe} = crew();
  say('a', trio);
  say('a', {type: 'handoff_answer', id: open('a')!.id, accept: false});
  assert.equal(pipe().steps[0].status, 'stuck');
  assert.match(say('b', {type: 'pipeline_retry', id: pipe().id, to: 'b'})!, /Only whoever started/);
  say('a', {type: 'pipeline_retry', id: pipe().id, to: 'b'});
  const h = open('b')!;
  say('b', {type: 'handoff_answer', id: h.id, accept: true});
  say('b', {type: 'board_drop', id: h.id});
  assert.equal(pipe().steps[0].status, 'stuck');
  assert.equal(room.state.board!.length, 0, 'not left on the board for anyone to take');
});

test('a stopped pipeline starts nothing more, and stops by itself when its starter leaves', () => {
  const {say, open, pipe} = crew();
  say('b', {...trio, steps: [{to: 'a', task: 'Plan it'}, {to: 'c', task: 'Build it'}]} as ClientMessage);
  const h = open('a')!;
  say('a', {type: 'handoff_answer', id: h.id, accept: true});
  assert.match(say('c', {type: 'pipeline_stop', id: pipe().id})!, /Only whoever started/);
  say('b', {type: 'pipeline_stop', id: pipe().id});
  say('a', {type: 'board_done', id: h.id, result: 'done anyway'});
  assert.equal(open('c'), undefined);
  assert.equal(pipe().status, 'stopped');

  const two = crew();
  two.say('b', trio);
  two.say('b', {type: 'leave'});
  two.say('a', {type: 'add_note', kind: 'decision', text: 'go on'});
  assert.equal(two.pipe().status, 'stopped');
  assert.equal(two.open('a'), undefined);
});

test('only people who allow it can be asked, and only they can answer', () => {
  const {room, say} = crew();
  const ask: ClientMessage = {type: 'expert_ask', to: 'b', question: 'How do trips sort?', why: 'changed sort.ts'};
  assert.match(say('a', ask)!, /does not let/);
  say('b', {type: 'expert_open', on: true});
  assert.equal(say('a', ask), null);
  const q = room.state.teamwork!.questions![0];
  assert.match(say('c', {type: 'expert_answer', id: q.id, answer: 'forged'})!, /No open question/);
  say('b', {type: 'expert_answer', id: q.id, answer: 'use password=hunter2222'});
  assert.equal(q.status, 'refused', 'an answer with a secret in it is not shown');
  assert.ok(!q.answer!.includes('hunter'));
  for (let i = 0; i < 3; i++) assert.equal(say('a', ask), null);
  assert.match(say('a', ask)!, /three questions/);
  say('b', {type: 'leave'});
  assert.deepEqual(room.state.teamwork!.answering, []);
});

test('the relay checks teamwork messages like all others', () => {
  const p = (m: unknown) => parseClientMessage(JSON.stringify(m));
  assert.equal(p({type: 'pipeline_start', title: 'x', steps: [{to: 'a', task: 'only one'}]}), null);
  assert.equal(p({type: 'pipeline_start', title: 'x', steps: [null, null]}), null);
  assert.equal(p({type: 'pipeline_start', title: 'x', steps: [{to: 'a', task: 'one', model: 'gpt; rm'}, {to: 'b', task: 'two'}]}), null);
  assert.equal(p({type: 'expert_ask', to: 'b', question: 'x'.repeat(1001), why: 'y'}), null);
  assert.equal(p({type: 'expert_answer', id: 'q'}), null);
  assert.equal(p({type: 'prompt_save', title: 'x', text: 'y'.repeat(4001)}), null);
  assert.equal(p({type: 'board_done', id: 't', result: 'z'.repeat(2001)}), null);
  const h = p({type: 'handoff', to: 'b', task: 't', done: 'd', next: 'n', files: [], model: '--dangerous'});
  assert.ok(h && !('model' in h), 'an unknown model name is dropped');
});

test('someone who goes offline or leaves mid-task leaves what is done and what is left', () => {
  const {room, say, open} = crew();
  say('a', {type: 'handoff', to: 'b', task: 'Trip filters', done: 'UI drawn', next: 'Wire up the date filter', files: ['src/filters.ts']});
  say('b', {type: 'handoff_answer', id: open('b')!.id, accept: true});
  say('b', {type: 'claim', paths: ['src/filters.ts'], reason: 'filters', minutes: 60});
  say('b', {type: 'activity', text: 'edited src/filters.ts'});
  assert.match(say('c', {type: 'take_over', member: 'b'})!, /Nothing of theirs/);
  room.disconnect('b', false, clock++);
  const left = room.state.teamwork!.leavings!.b;
  assert.equal(left.next, 'Wire up the date filter');
  assert.ok(left.did.includes('edited src/filters.ts'));
  assert.ok(!left.did.some(d => d.includes('offline')));
  assert.equal(say('c', {type: 'take_over', member: 'b'}), null);
  assert.equal(room.state.members[2].task, 'Trip filters');
  assert.equal(room.state.claims[0].owner, 'c');
  assert.match(say('a', {type: 'take_over', member: 'b'})!, /already took it over/);
  room.handle(null, hello('b', 'Ben'), clock++);
  assert.equal(room.state.teamwork!.leavings!.b, undefined, 'back: nothing to take over');
  // Leaving for good drops their task, but the summary stays.
  say('a', {type: 'set_task', task: 'Header', files: ['h.ts']});
  say('a', {type: 'leave'});
  assert.equal(room.state.teamwork!.leavings!.a.task, 'Header');
  assert.equal(room.state.teamwork!.leavings!.a.how, 'left');
});

test('someone taking over an unfinished pipeline step gets it, and the pipeline goes on', () => {
  const {room, say, open, pipe} = crew();
  say('a', trio);
  say('a', {type: 'handoff_answer', id: open('a')!.id, accept: true});
  say('a', {type: 'board_done', id: pipe().steps[0].handoff!, result: 'the plan'});
  say('b', {type: 'handoff_answer', id: open('b')!.id, accept: true});
  say('b', {type: 'leave'});
  assert.equal(pipe().steps[1].status, 'stuck');
  say('c', {type: 'take_over', member: 'b'});
  assert.match(open('c')!.done, /the plan/);
  assert.equal(pipe().steps[1].to, 'c');
  assert.equal(room.state.board!.filter(t => t.status !== 'done').length, 0);
});

test('shared prompts are kept, checked for secrets, and removed by their owner or the host', () => {
  const {room, say} = crew();
  assert.match(say('b', {type: 'prompt_save', title: 'x', text: 'token: abcdef123456'})!, /Not saved/);
  say('b', {type: 'prompt_save', title: 'Review', text: 'Review the last change'});
  const id = room.state.teamwork!.prompts![0].id;
  assert.match(say('c', {type: 'prompt_remove', id})!, /Only whoever/);
  assert.equal(say('a', {type: 'prompt_remove', id}), null);
  assert.equal(room.state.teamwork!.prompts!.length, 0);
});

test('the expert is whoever did most on that part, with the reason', () => {
  const {room, say} = crew();
  for (let i = 0; i < 3; i++) say('b', {type: 'activity', text: 'edited src/trips/filters.ts'});
  say('c', {type: 'activity', text: 'edited src/trips/filters.ts'});
  say('c', {type: 'set_task', task: 'Login page', files: ['src/login.ts']});
  const byFile = findExperts(room.state, 'Why does src/trips/filters.ts skip empty dates?', 'a');
  assert.deepEqual(byFile.map(e => e.id), ['b', 'c']);
  assert.match(byFile[0].why, /changed src\/trips\/filters.ts 3 times/);
  assert.equal(findExperts(room.state, 'who handles the login?', 'a')[0].id, 'c');
  assert.deepEqual(findExperts(room.state, 'What colour is the moon?', 'a'), []);
  assert.ok(!findExperts(room.state, 'filters.ts', 'b').some(e => e.id === 'b'), 'never the asker');
});

test('catching up lists what others did since then, not your own work', () => {
  const {room, say} = crew();
  say('b', {type: 'add_note', kind: 'decision', text: 'old news'});
  const since = clock++;
  assert.equal(catchUp(room.state, 'a', since), null);
  say('a', {type: 'activity', text: 'edited mine.ts'});
  say('b', {type: 'activity', text: 'edited theirs.ts'});
  say('b', {type: 'add_note', kind: 'decision', text: 'Use SQLite'});
  say('c', {type: 'chat', text: 'hi'});
  say('c', {type: 'handoff', to: 'a', task: 'Header', done: 'x', next: 'y', files: []});
  const text = JSON.stringify(catchUp(room.state, 'a', since));
  for (const has of ['Cat handed you', 'theirs.ts', 'Use SQLite', '1 new message']) assert.ok(text.includes(has), has);
  for (const no of ['mine.ts', 'old news', 'a note:']) assert.ok(!text.includes(no), no);
});

test('a suggested model is followed only if its owner allows it', () => {
  assert.equal(followModel('opus', undefined), null);
  assert.equal(followModel('opus', ['haiku']), null);
  assert.equal(followModel('haiku', ['haiku']), 'haiku');
});

test('usage is counted per task, dollars one turn late, and guesses say what they rest on', () => {
  const me = (task: string | null, tokens?: number, at = 0, costUSD?: number) => ({task, ...(tokens !== undefined ? {usage: {tokens, at, ...(costUSD !== undefined ? {costUSD} : {})}} : {})});
  // Usage from before CrewSync was watching isn't counted.
  assert.equal(trackCost(emptyCostLog, me('Old', 5000, 1), null).tasks.length, 0);
  let log = trackCost(emptyCostLog, me(null), null);
  log = trackCost(log, me('Add trip filters'), null);
  log = trackCost(log, me(null), null); // finished during the turn: the report comes after
  log = trackCost(log, me(null, 1000, 10), null);
  assert.equal(log.tasks[0].tokens, 1000);
  log = trackCost(log, me('Fix header', 1000, 10, undefined), null);
  log = trackCost(log, me('Fix header', 3000, 20, 0.5), null);
  assert.equal(log.tasks[0].costUSD, 0.5, 'the late dollars go to the earlier task');
  assert.equal(log.tasks[1].tokens, 2000);
  assert.equal(trackCost(log, me('Fix header', 3000, 20, 0.5), null), log, 'nothing new');
  log = trackCost(log, me('Fix header', 400, 30), null); // a new Claude session counts from zero
  assert.equal(log.tasks[1].tokens, 2400);

  assert.match(guessText(guessCost([], 'Anything', null)), /^No guess/);
  assert.match(guessText(guessCost(log.tasks, 'Add filters to the trip list', null)), /^Rough guess: .*1 similar task/);
  assert.match(guessText(guessCost(log.tasks, 'Rewrite billing', null)), /^No guess/);
  assert.match(guessText(guessCost([...log.tasks, {titles: ['Docs'], tokens: 9000, at: 1}], 'Rewrite billing', null)), /^Nothing similar/);
});

test('rooms saved before this keep working', () => {
  const room = new RoomCore('old', {roomId: 'old', members: [{id: 'a', name: 'Ana', agent: 'claude-code', task: 'x', files: [], online: true, lastSeen: 0}], claims: [], notes: [], handoffs: [], log: []} as RoomState);
  room.handle('a', {type: 'set_task', task: null, files: []}, 1);
  assert.equal(room.state.teamwork, undefined);
  assert.equal(catchUp(room.state, 'a', 0), null);
});
