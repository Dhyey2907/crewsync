import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  dayIn,
  endOfDay,
  goalView,
  parseClientMessage,
  parsePlan,
  planMessages,
  streak,
  TEMPLATES,
  usageReport,
  weekStart,
  type ClientMessage,
} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const H = 3_600_000;
const D = 24 * H;
const T0 = Date.parse('2026-12-21T09:00:00Z'); // a Monday
const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;

function room(track = true) {
  const r = new RoomCore('test-room');
  r.handle(null, hello('a', 'Ana'), T0);
  r.handle(null, hello('b', 'Ben'), T0);
  if (track) r.handle('a', {type: 'track', on: true, tz: 'UTC'}, T0);
  return r;
}
const error = (r: RoomCore, who: string, m: ClientMessage, at = T0) => {
  const x = r.handle(who, m, at).replies[0].msg;
  return x.type === 'error' ? x.message : null;
};
const addTask = (r: RoomCore, title: string, at: number, kind: 'task' | 'bug' = 'task') => {
  r.handle('a', {type: 'board_add', title, kind}, at);
  return r.state.board!.at(-1)!.id;
};
const finish = (r: RoomCore, id: string, at: number, who = 'a') => {
  r.handle(who, {type: 'board_take', id}, at);
  r.handle(who, {type: 'board_done', id}, at);
};

// ---- messages ----

test('goal and totals messages are checked before they reach the room', () => {
  const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));
  assert.deepEqual(parse({type: 'goal_set', text: ' Ship it ', date: '2027-01-09', tz: 'Asia/Kolkata', x: 1}), {type: 'goal_set', text: 'Ship it', date: '2027-01-09', tz: 'Asia/Kolkata'});
  assert.equal(parse({type: 'goal_set', text: 'x', date: '2027-02-30', tz: 'UTC'}), null);
  assert.equal(parse({type: 'goal_set', text: 'x', date: 'soon', tz: 'UTC'}), null);
  assert.equal(parse({type: 'goal_set', text: 'x', tz: 'Mars/Olympus'}), null);
  assert.equal(parse({type: 'goal_set', text: '   ', tz: 'UTC'}), null);
  assert.equal(parse({type: 'track', on: 'yes', tz: 'UTC'}), null);
  assert.equal(parse({type: 'usage_share'}), null);
  assert.deepEqual(parse({type: 'usage', tokens: 5, session: 'bad id!', since: 'x'}), {type: 'usage', tokens: 5});
  assert.deepEqual(parse({type: 'usage', tokens: 5, session: 'abcd-1', since: 7}), {type: 'usage', tokens: 5, session: 'abcd-1', since: 7});
});

// ---- dates ----

test('days follow the time zone, and a date ends at midnight there, also when clocks change', () => {
  const t = Date.parse('2026-12-22T20:00:00Z');
  assert.equal(dayIn('UTC', t), '2026-12-22');
  assert.equal(dayIn('Asia/Kolkata', t), '2026-12-23');
  assert.equal(dayIn('America/Los_Angeles', t), '2026-12-22');
  assert.equal(endOfDay('2026-12-22', 'Asia/Kolkata'), Date.parse('2026-12-22T18:30:00Z'));
  assert.equal(endOfDay('2026-12-22', 'Pacific/Kiritimati'), Date.parse('2026-12-22T10:00:00Z'));
  assert.equal(endOfDay('2026-12-22', 'Pacific/Pago_Pago'), Date.parse('2026-12-23T11:00:00Z'));
  // Clocks go forward in Berlin on 28 March 2027: the 27th ends in winter time, the 28th in summer time.
  assert.equal(endOfDay('2027-03-27', 'Europe/Berlin'), Date.parse('2027-03-27T23:00:00Z'));
  assert.equal(endOfDay('2027-03-28', 'Europe/Berlin'), Date.parse('2027-03-28T22:00:00Z'));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(weekStart('2026-12-27'), '2026-12-21'); // Sunday belongs to the week that began Monday
  assert.equal(weekStart('2026-12-21'), '2026-12-21');
});

// ---- goal ----

test('only the host sets, changes and reaches the goal', () => {
  const r = room();
  assert.match(error(r, 'b', {type: 'goal_set', text: 'Mine', tz: 'UTC'})!, /Only the host/);
  assert.match(error(r, 'a', {type: 'goal_set', text: 'password: hunter2hunter2', tz: 'UTC'})!, /looks like/);
  assert.equal(error(r, 'a', {type: 'goal_set', text: 'Ship', date: '2026-12-31', tz: 'UTC'}), null);
  r.handle('a', {type: 'goal_set', text: 'Ship it', date: '2027-01-02', tz: 'UTC'}, T0 + D);
  assert.equal(r.state.goal!.at, T0, 'a new date keeps the progress so far');
  r.handle('a', {type: 'goal_reached'}, T0 + 2 * D);
  assert.equal(r.state.milestones!.at(-1)!.kind, 'goal');
  assert.match(error(r, 'a', {type: 'goal_reached'})!, /no open goal/);
  r.handle('a', {type: 'goal_set', text: 'Next', tz: 'UTC'}, T0 + 3 * D);
  assert.equal(r.state.goal!.at, T0 + 3 * D, 'a goal after a reached one starts fresh');
});

test('progress counts board tasks from the goal on, and the nudge comes only when it slips', () => {
  const r = room();
  finish(r, addTask(r, 'Old', T0), T0);
  r.handle('a', {type: 'goal_set', text: 'Ship', date: '2026-12-30', tz: 'UTC'}, T0 + H);
  const ids = ['1', '2', '3', '4'].map(t => addTask(r, t, T0 + H));
  let v = goalView(r.state, T0 + 2 * H)!;
  assert.deepEqual([v.done, v.total, v.daysLeft, v.nudge], [0, 4, 9, undefined]);
  v = goalView(r.state, T0 + 5 * D)!;
  assert.match(v.nudge!, /of the time has gone and 0% of the tasks/);
  finish(r, ids[0], T0 + 5 * D);
  finish(r, ids[1], T0 + 5 * D);
  v = goalView(r.state, T0 + 5 * D)!;
  assert.deepEqual([v.done, v.total, v.nudge], [2, 4, undefined]);
  assert.match(goalView(r.state, Date.parse('2026-12-30T12:00:00Z'))!.nudge!, /Today is the day and 2 tasks are/);
  assert.match(goalView(r.state, Date.parse('2026-12-31T00:00:00Z'))!.nudge!, /date has passed/);
  r.handle('a', {type: 'goal_reached'}, Date.parse('2026-12-30T12:00:00Z'));
  assert.equal(goalView(r.state, Date.parse('2027-01-05T00:00:00Z'))!.nudge, undefined);
});

// ---- totals and milestones ----

test('nothing is counted until the host turns totals on, and turning them off erases them', () => {
  const r = room(false);
  r.handle('a', {type: 'activity', text: 'edited src/a.ts'}, T0);
  assert.equal(r.state.track, undefined);
  assert.match(error(r, 'b', {type: 'track', on: true, tz: 'UTC'})!, /Only the host/);
  assert.match(error(r, 'b', {type: 'usage_share', on: true})!, /daily totals first/);
  r.handle('a', {type: 'track', on: true, tz: 'UTC'}, T0);
  r.handle('a', {type: 'activity', text: 'edited src/a.ts'}, T0);
  assert.equal(Object.keys(r.state.track!.days).length, 1);
  r.handle('a', {type: 'track', on: false, tz: 'UTC'}, T0);
  assert.equal(r.state.track, undefined);
});

test('daily totals: finished once, reports back not counted as handoffs, unsafe paths ignored', () => {
  const r = room();
  const id = addTask(r, 'One', T0);
  finish(r, id, T0);
  r.handle('a', {type: 'board_done', id}, T0);
  finish(r, addTask(r, 'Bug', T0, 'bug'), T0);
  const h = {type: 'handoff', to: 'b', done: '', next: '', files: []} as const;
  r.handle('a', {...h, task: 'Filters'}, T0);
  r.handle('a', {...h, task: 'Report: Filters'}, T0);
  for (const p of ['src\\a.ts', 'src/a.ts', '../x', 'C:/x', '__proto__', 'a file outside the project']) r.handle('b', {type: 'activity', text: `edited ${p}`}, T0);
  assert.deepEqual(r.state.track!.days['2026-12-21'], {tasks: 1, bugs: 1, handoffs: 1, files: {'src/a.ts': 2}});
});

test('three days in a row is a milestone once; joining and chatting is not work', () => {
  const r = room();
  for (const n of [0, 1, 2]) {
    r.handle('b', {type: 'activity', text: 'ran: npm test'}, T0 + n * D);
    r.handle('a', {type: 'activity', text: 'edited x.ts'}, T0 + n * D + H);
  }
  assert.deepEqual(r.state.milestones!.map(m => m.text), ['3 days in a row with work on this project']);
  r.handle('a', {type: 'chat', text: 'hi'}, T0 + 3 * D);
  assert.equal(r.state.track!.days['2026-12-24'], undefined);
  assert.equal(streak(r.state.track!.days, '2026-12-24'), 3, 'a quiet day so far does not end it');
  assert.equal(streak(r.state.track!.days, '2026-12-25'), 0);
});

test('a cleared bug list is a milestone after three fixes, not after every small one', () => {
  const r = room(false);
  finish(r, addTask(r, 'b1', T0, 'bug'), T0);
  assert.equal(r.state.milestones, undefined);
  const b2 = addTask(r, 'b2', T0 + 1, 'bug');
  const b3 = addTask(r, 'b3', T0 + 1, 'bug');
  finish(r, b2, T0 + 2);
  finish(r, b3, T0 + 3);
  assert.deepEqual(r.state.milestones!.map(m => m.text), ['The bug list is clear: 3 fixed, none open']);
  finish(r, addTask(r, 'b4', T0 + 4, 'bug'), T0 + 5);
  assert.equal(r.state.milestones!.length, 1);
});

test('totals stay small: eight weeks, few files, under the size limit', () => {
  const r = room();
  const files = (n: number) => Array.from({length: n}, (_, i) => `src/${'long-folder-name/'.repeat(5)}file-${i}.ts`);
  for (let d = 0; d < 80; d++) for (const f of files(45)) r.handle('a', {type: 'activity', text: `edited ${f}`}, T0 + d * D);
  const days = r.state.track!.days;
  assert.ok(Object.keys(days).length <= 56);
  assert.equal(Object.keys(days[addDays('2026-12-21', 78)].files!).length, 5);
  assert.equal(Object.keys(days[addDays('2026-12-21', 79)].files!).length, 40);
  assert.ok(JSON.stringify(days).length <= 40_000);
});

// ---- usage ----

const use = (r: RoomCore, at: number, tokens: number, costUSD: number | undefined, session: string, since: number, who = 'b') =>
  r.handle(who, {type: 'usage', tokens, ...(costUSD !== undefined ? {costUSD} : {}), session, since}, at);
const report = (r: RoomCore) => usageReport(r.state, '2026-12-21', '2026-12-27');

test('usage adds up across sessions, side by side and one after the other, with cost a turn late', () => {
  const r = room();
  r.handle('b', {type: 'usage_share', on: true}, T0);
  use(r, T0 + 1 * H, 1000, undefined, 'sess-1', T0 + 30 * 60_000);
  use(r, T0 + 2 * H, 3000, 0.5, 'sess-1', T0 + 30 * 60_000);
  use(r, T0 + 3 * H, 500, undefined, 'sess-2', T0 + 2.5 * H); // a second one alongside
  use(r, T0 + 4 * H, 4000, 0.8, 'sess-1', T0 + 30 * 60_000);
  use(r, T0 + 5 * H, 900, 0.1, 'sess-2', T0 + 2.5 * H);
  use(r, T0 + D, 5000, 1.0, 'sess-1', T0 + 30 * 60_000); // carried on the next day
  const x = report(r);
  assert.equal(x.rows[0].tokens, 5900);
  assert.ok(Math.abs(x.rows[0].costUSD! - 1.1) < 1e-9);
  assert.equal(r.state.track!.days['2026-12-22'].usage!.b.tokens, 1000);
  assert.equal(x.notIn, 1);
});

test('what was used before someone chose to share is never counted, and changing their mind erases the rest', () => {
  const r = room();
  use(r, T0 + H, 10_000, 5, 'sess-1', T0);
  r.handle('b', {type: 'usage_share', on: true}, T0 + 2 * H);
  use(r, T0 + 3 * H, 12_000, 6, 'sess-1', T0); // only sets the starting point
  use(r, T0 + 4 * H, 12_500, 6.25, 'sess-1', T0);
  assert.deepEqual([report(r).rows[0].tokens, report(r).rows[0].costUSD], [500, 0.25]);
  assert.equal(JSON.stringify(r.state.track!.days).includes('"a"'), false);
  r.handle('b', {type: 'usage_share', on: false}, T0 + 5 * H);
  assert.equal(JSON.stringify(r.state.track).includes('"b"'), false);
  assert.equal(report(r).rows.length, 0);
});

test('usage goes to the task the AI just finished, and leaving takes it out of the room', () => {
  const r = room();
  r.handle('b', {type: 'usage_share', on: true}, T0);
  const id = addTask(r, 'Trip filters', T0);
  use(r, T0 + 1000, 100, undefined, 'sess-1', T0 + 500);
  finish(r, id, T0 + H, 'b'); // clears the task before the turn's report comes in
  use(r, T0 + H + 1000, 900, undefined, 'sess-1', T0 + 500);
  use(r, T0 + H + 2000, 1000, undefined, 'sess-1', T0 + 500);
  assert.deepEqual(report(r).rows[0].on, [{task: 'Trip filters', tokens: 800}, {task: 'No task set', tokens: 200}]);
  r.handle('b', {type: 'leave'}, T0 + 2 * H);
  assert.equal(JSON.stringify(r.state.track).includes('"b"'), false);
});

test('an older plugin without session ids: a drop means a new session', () => {
  const r = room();
  r.handle('b', {type: 'usage_share', on: true}, T0);
  for (const tokens of [1000, 1500, 200]) r.handle('b', {type: 'usage', tokens}, T0 + H);
  assert.equal(report(r).rows[0].tokens, 700);
});

// ---- kick-off ----

test("a plan is read from the AI's answer; what doesn't fit is left out", () => {
  const p = parsePlan(
    'Sure! {"tasks":[{"title":" Set up ","detail":"One\\ncommand","role":"backend"},{"title":""},{"title":"X","role":"Wizard"},7],"notes":[{"kind":"odd","text":"Keep it small"}],"roles":[{"person":"Ana","role":"Design"},{"person":"Ben","role":"Boss"}]} Done.',
  )!;
  assert.deepEqual(p.tasks, [{title: 'Set up', kind: 'task', detail: 'One command', role: 'Backend'}, {title: 'X', kind: 'task'}]);
  assert.deepEqual(p.notes, [{kind: 'decision', text: 'Keep it small'}]);
  assert.deepEqual(p.roles, [{person: 'Ana', role: 'Design'}]);
  assert.equal(parsePlan('no idea'), null);
  assert.equal(parsePlan('{"tasks":"none"}'), null);
  assert.equal(parsePlan('null'), null);
});

test('every template can go to a room as it is, and nothing that looks like a key is sent', () => {
  for (const t of TEMPLATES) {
    const r = room(false);
    for (const m of planMessages({...t, roles: [{member: 'a', role: 'Design'}, {member: 'b', role: 'Docs'}]}, 'a')) {
      assert.ok(parseClientMessage(JSON.stringify(m)), JSON.stringify(m));
      assert.equal(error(r, 'a', m), null);
    }
    assert.equal(r.state.board!.length, t.tasks.length);
    assert.equal(r.state.notes.length, t.notes.length);
    assert.deepEqual(r.state.members.map(m => m.role), ['Design', 'Docs']);
  }
  assert.deepEqual(planMessages({tasks: [{title: 'x', detail: 'password: hunter2hunter2', kind: 'task'}], notes: [], roles: []}, 'a'), []);
});
