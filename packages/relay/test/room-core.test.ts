import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) =>
  ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;

test('members join and see each other', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 1000);
  const {replies} = room.handle(null, hello('b', 'Ben'), 2000);
  const state = replies[0].msg.type === 'state' ? replies[0].msg.state : null;
  assert.deepEqual(state?.members.map(m => m.name), ['Ana', 'Ben']);
});

test('a claim blocks the other person and names the owner', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  const first = room.handle('a', {type: 'claim', paths: ['src\\App.tsx'], reason: 'layout', minutes: 30}, 0);
  assert.deepEqual(first.replies[0].msg, {type: 'claim_result', granted: ['src/App.tsx'], conflicts: []});
  const second = room.handle('b', {type: 'claim', paths: ['./src/App.tsx'], reason: 'fix', minutes: 30}, 1000);
  const r = second.replies[0].msg;
  assert.equal(r.type, 'claim_result');
  if (r.type === 'claim_result') {
    assert.deepEqual(r.granted, []);
    assert.equal(r.conflicts[0].ownerName, 'Ana');
  }
});

test('claims expire and can be released', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle('a', {type: 'claim', paths: ['x.ts', 'y.ts'], reason: 'r', minutes: 1}, 0);
  room.handle('a', {type: 'release', paths: ['x.ts']}, 10);
  assert.deepEqual(room.state.claims.map(c => c.path), ['y.ts']);
  room.expire(61_000);
  assert.equal(room.state.claims.length, 0);
});

test('messages before hello are refused', () => {
  const room = new RoomCore('test-room');
  const {replies} = room.handle(null, {type: 'activity', text: 'hi'}, 0);
  assert.equal(replies[0].msg.type, 'error');
});

test('going offline only when the last connection closes', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  assert.deepEqual(room.disconnect('a', true, 5), []);
  room.disconnect('a', false, 5);
  assert.equal(room.state.members[0].online, false);
});

test('notes are shared with the author and logged', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  const {replies} = room.handle('a', {type: 'add_note', kind: 'decision', text: 'Dates are ISO text'}, 5);
  assert.equal(replies[0].to, 'all');
  assert.deepEqual(room.state.notes.map(n => [n.kind, n.text, n.by]), [['decision', 'Dates are ISO text', 'a']]);
  assert.match(room.state.log.at(-1)!.text, /wrote a note/);
});

test('notes that look like secrets are refused and not stored', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  for (const text of ['use key sk-ant-abc123def456ghi789jkl012', 'password: hunter2hunter2', 'AKIAABCDEFGHIJKLMNOP']) {
    const {replies} = room.handle('a', {type: 'add_note', kind: 'discovery', text}, 1);
    assert.equal(replies[0].msg.type, 'error', text);
  }
  assert.equal(room.state.notes.length, 0);
});

test('claiming again never shortens an existing claim', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle('a', {type: 'claim', paths: ['src/Home.tsx'], reason: 'trip list', minutes: 60}, 0);
  room.handle('a', {type: 'claim', paths: ['src/Home.tsx'], reason: 'editing', minutes: 20}, 1000);
  assert.equal(room.state.claims[0].expiresAt, 60 * 60_000);
  room.handle('a', {type: 'claim', paths: ['src/Home.tsx'], reason: 'editing', minutes: 90}, 2000);
  assert.equal(room.state.claims[0].expiresAt, 2000 + 90 * 60_000);
});

test('terminal output goes to the others, is kept briefly for latecomers, and can be withdrawn', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  const {replies} = room.handle('a', {type: 'term', data: 'npm test\r\n'}, 1);
  assert.deepEqual(replies, [{to: 'others', msg: {type: 'term', from: 'a', data: 'npm test\r\n'}}]);
  const late = room.handle(null, hello('b', 'Ben'), 2).replies;
  assert.deepEqual(late[1], {to: 'sender', msg: {type: 'term', from: 'a', data: 'npm test\r\n'}});
  room.handle('a', {type: 'term_stop'}, 3);
  assert.equal(room.handle(null, hello('c', 'Cy'), 4).replies.length, 1);
  assert.equal(JSON.stringify(room.state).includes('npm test'), false, 'terminal output is not part of saved state');
});

test('the terminal buffer keeps only the most recent output', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  for (let i = 0; i < 5; i++) room.handle('a', {type: 'term', data: String(i).repeat(10_000)}, i);
  const kept = room.terms.get('a')!;
  assert.ok(kept.length <= 32_000);
  assert.ok(kept.endsWith('4'.repeat(10_000)));
});

test('a handoff moves the task, the files and the claims to the person who accepts it', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle('a', {type: 'set_task', task: 'Trips page', files: ['src/Trips.tsx']}, 1);
  room.handle('a', {type: 'claim', paths: ['src/Trips.tsx', 'src/other.ts'], reason: 'trips page', minutes: 30}, 1);
  room.handle('a', {type: 'handoff', to: 'b', task: 'Trips page', done: 'List markup', next: 'Add budget column', files: ['src/Trips.tsx']}, 2);
  const h = room.state.handoffs[0];
  assert.equal(h.status, 'open');
  // Only the person it was handed to can answer it.
  assert.equal(room.handle('a', {type: 'handoff_answer', id: h.id, accept: true}, 3).replies[0].msg.type, 'error');
  room.handle('b', {type: 'handoff_answer', id: h.id, accept: true}, 4);
  const [ana, ben] = room.state.members;
  assert.equal(h.status, 'accepted');
  assert.equal(ben.task, 'Trips page');
  assert.deepEqual(ben.files, ['src/Trips.tsx']);
  assert.equal(ana.task, null);
  assert.equal(room.state.claims.find(c => c.path === 'src/Trips.tsx')!.owner, 'b');
  assert.equal(room.state.claims.find(c => c.path === 'src/other.ts')!.owner, 'a', 'claims outside the handoff stay put');
  assert.equal(room.handle('b', {type: 'handoff_answer', id: h.id, accept: true}, 5).replies[0].msg.type, 'error');
});

test('a declined handoff changes nothing, and handoffs to yourself or with secrets are refused', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle('a', {type: 'set_task', task: 'Trips page', files: []}, 1);
  room.handle('a', {type: 'handoff', to: 'b', task: 'Trips page', done: 'x', next: 'y', files: []}, 2);
  room.handle('b', {type: 'handoff_answer', id: room.state.handoffs[0].id, accept: false}, 3);
  assert.equal(room.state.members[0].task, 'Trips page');
  assert.equal(room.state.members[1].task, null);
  assert.equal(room.handle('a', {type: 'handoff', to: 'a', task: 't', done: '', next: '', files: []}, 4).replies[0].msg.type, 'error');
  assert.equal(room.handle('a', {type: 'handoff', to: 'b', task: 't', done: 'token: sk-ant-abcdefghijklmnopqrstuvwx', next: '', files: []}, 4).replies[0].msg.type, 'error');
  assert.equal(room.state.handoffs.length, 1);
});

test('an invite-only room lets in its creator, members and invited people only', () => {
  const room = new RoomCore('test-room');
  assert.equal(room.makeInviteOnly(), true);
  assert.equal(room.handle(null, hello('a', 'Ana'), 0).memberId, 'a', 'the first person is the creator');
  const stranger = room.handle(null, hello('x', 'Stranger'), 1);
  assert.equal(stranger.memberId, null);
  assert.match(String((stranger.replies[0].msg as {message?: string}).message), /invite only/);
  room.allow('b');
  assert.equal(room.handle(null, hello('b', 'Ben'), 2).memberId, 'b');
  assert.equal(room.handle(null, hello('a', 'Ana'), 3).memberId, 'a', 'members can reconnect');
});

test('leaving releases claims, closes handoffs, stops the terminal and refuses reconnects until a new invite', () => {
  const room = new RoomCore('test-room');
  room.makeInviteOnly();
  room.handle(null, hello('a', 'Ana'), 0);
  room.allow('b');
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle('b', {type: 'claim', paths: ['x.ts'], reason: 'r', minutes: 30}, 1);
  room.handle('b', {type: 'handoff', to: 'a', task: 'Task', done: 'd', next: 'n', files: []}, 1);
  room.handle('b', {type: 'term', data: 'hello'}, 1);
  const {replies, memberId} = room.handle('b', {type: 'leave'}, 2);
  assert.equal(memberId, null);
  assert.deepEqual(replies[0], {to: 'others', msg: {type: 'term_stop', from: 'b'}});
  assert.equal(room.state.claims.length, 0);
  assert.equal(room.state.handoffs[0].status, 'declined');
  assert.equal(room.terms.has('b'), false);
  assert.equal(room.state.members.find(m => m.id === 'b')!.hasLeft, true);
  assert.equal(room.handle('b', {type: 'activity', text: 'still here?'}, 3).replies[0].msg.type, 'error');
  assert.equal(room.handle(null, hello('b', 'Ben'), 4).memberId, null, 'no coming back without an invite');
  room.allow('b');
  assert.equal(room.handle(null, hello('b', 'Ben'), 5).memberId, 'b');
  assert.equal(room.state.members.find(m => m.id === 'b')!.hasLeft, false);
});

test('file messages go to the others or to one person, and are never stored', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  const payload = {kind: 'file', path: 'src/a.ts', hash: 'h', prevHash: null, size: 3, chunk: 0, chunks: 1, data: 'YWJj', reason: 'changed'} as const;
  assert.deepEqual(room.handle('a', {type: 'peer', payload}, 1).replies, [{to: 'others', msg: {type: 'peer', from: 'a', payload}}]);
  assert.deepEqual(room.handle('a', {type: 'peer', to: 'b', payload: {kind: 'manifest_request'}}, 1).replies[0].to, {member: 'b'});
  assert.equal(room.handle('a', {type: 'peer', to: 'zz', payload: {kind: 'manifest_request'}}, 1).replies[0].msg.type, 'error');
  assert.equal(JSON.stringify(room.state).includes('YWJj'), false);
  assert.equal(room.state.log.some(l => l.text.includes('src/a.ts')), false);
});

test('chat is kept for people who are away, refuses secrets, and marks AI answers', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle('a', {type: 'chat', text: 'Packing list next?'}, 1);
  room.handle('a', {type: 'chat', text: 'Kabir is free.', ai: true}, 2);
  assert.equal(room.handle('a', {type: 'chat', text: 'key sk-ant-abcdefghijklmnopqrstuvwx'}, 3).replies[0].msg.type, 'error');
  assert.deepEqual(room.state.chat!.map(c => [c.text, !!c.ai]), [['Packing list next?', false], ['Kabir is free.', true]]);
});

test('an AI chat backup keeps the newest turns, drops secrets, and is removed when the person leaves', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle('b', {type: 'ai_backup', lines: [
    {role: 'person', text: 'old ' + 'x'.repeat(9000)},
    {role: 'ai', text: 'token: sk-ant-abcdefghijklmnopqrstuvwx'},
    {role: 'person', text: 'add the members table'},
    {role: 'ai', text: 'Wrote the migration, not run yet.'},
  ]}, 5);
  room.handle('b', {type: 'usage', costUSD: 0.42, tokens: 120000}, 5);
  const lines = room.state.backups!.b.lines.map(l => l.text);
  assert.deepEqual(lines.slice(-2), ['add the members table', 'Wrote the migration, not run yet.']);
  assert.ok(!lines.some(t => t.includes('sk-ant')));
  assert.equal(room.state.members[1].usage!.tokens, 120000);
  room.handle('b', {type: 'leave'}, 6);
  assert.equal(room.state.backups!.b, undefined);
  assert.equal(room.state.members[1].usage, undefined);
});

test('the creator hosts; only the host can remove people, hand on hosting and limit invites', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle(null, hello('c', 'Cat'), 0);
  assert.equal(room.state.host, 'a');
  // Not the host: refused.
  const notHost = room.handle('b', {type: 'remove_member', member: 'c'}, 1);
  assert.equal(notHost.replies[0].msg.type, 'error');
  assert.ok(room.isMember('c'));
  // Host-only invites.
  assert.equal(room.mayInvite('b'), null);
  room.handle('a', {type: 'host_only_invites', on: true}, 2);
  assert.match(room.mayInvite('b') ?? '', /Only the host/);
  assert.equal(room.mayInvite('a'), null);
  // The host removes Cat: her claim goes, she is told, her connection is to be closed, and she needs a new invite.
  room.handle('c', {type: 'claim', paths: ['x.ts'], reason: 'r', minutes: 10}, 3);
  const removed = room.handle('a', {type: 'remove_member', member: 'c'}, 4);
  assert.equal(removed.close, 'c');
  assert.deepEqual(removed.replies[0], {to: {member: 'c'}, msg: {type: 'removed', by: 'a'}});
  assert.ok(!room.isMember('c'));
  assert.equal(room.state.claims.length, 0);
  assert.equal(room.handle(null, hello('c', 'Cat'), 5).replies[0].msg.type, 'error');
  // Hosting passes on by hand, and to the next person when the host leaves.
  room.handle('a', {type: 'make_host', member: 'b'}, 6);
  assert.equal(room.state.host, 'b');
  assert.equal(room.handle('a', {type: 'remove_member', member: 'b'}, 7).replies[0].msg.type, 'error');
  room.handle('b', {type: 'leave'}, 8);
  assert.equal(room.state.host, 'a');
});

test('private messages are seen only by the two people', async () => {
  const {stateFor} = await import('@crewsync/shared');
  const room = new RoomCore('test-room');
  for (const [id, n] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, hello(id, n), 0);
  room.handle('a', {type: 'chat', text: 'hi all'}, 1);
  room.handle('a', {type: 'chat', text: 'just for Ben', to: 'b'}, 2);
  assert.equal(room.handle('a', {type: 'chat', text: 'to nobody', to: 'zz'}, 3).replies[0].msg.type, 'error');
  const seen = (id: string | null) => stateFor(room.state, id).chat!.map(c => c.text);
  assert.deepEqual(seen('a'), ['hi all', 'just for Ben']);
  assert.deepEqual(seen('b'), ['hi all', 'just for Ben']);
  assert.deepEqual(seen('c'), ['hi all']);
  assert.deepEqual(seen(null), ['hi all']);
});

test("each AI's live state: thinking, working on an edit, waiting for its person, and done", () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  const ai = () => room.state.members[0].ai;
  room.handle('a', {type: 'ai_state', state: 'thinking'}, 1);
  assert.equal(ai()?.state, 'thinking');
  room.handle('a', {type: 'activity', text: 'edited src/App.tsx', ai: true}, 2);
  assert.deepEqual(ai(), {state: 'working', detail: 'edited src/App.tsx', at: 2});
  room.handle('a', {type: 'activity', text: 'brought in 2 files'}, 3); // from the app, not the AI
  assert.equal(ai()?.state, 'working');
  room.handle('a', {type: 'ai_state', state: 'waiting', detail: 'Claude needs your permission to use Bash'}, 4);
  assert.equal(ai()?.detail, 'Claude needs your permission to use Bash');
  room.handle('a', {type: 'ai_state', state: 'waiting', detail: 'token: sk-ant-abcdefghijklmnopqrstuvwxyz'}, 5);
  assert.equal(ai()?.detail, undefined); // secret-looking details are dropped
  room.handle('a', {type: 'ai_state', state: 'idle'}, 6);
  assert.equal(ai()?.state, 'idle');
  room.disconnect('a', false, 7);
  assert.equal(ai(), undefined);
});

test('the board: add tasks and bugs, take the next one that suits your role, finish or give back', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle('b', {type: 'set_role', role: 'Backend'}, 1);
  assert.equal(room.state.members[1].role, 'Backend');
  assert.equal(room.handle('b', {type: 'set_role', role: 'Tests', member: 'a'}, 1).replies[0].msg.type, 'error'); // only the host sets others
  room.handle('a', {type: 'board_add', title: 'Trip list page', kind: 'task', role: 'Frontend'}, 2);
  room.handle('a', {type: 'board_add', title: 'Sign-in API', kind: 'task', role: 'Backend'}, 3);
  room.handle('a', {type: 'board_add', title: 'Dates show a day off', kind: 'bug'}, 4);
  assert.equal(room.handle('a', {type: 'board_add', title: 'key sk-ant-abcdefghijklmnopqrstuvwxyz', kind: 'task'}, 4).replies[0].msg.type, 'error');
  // Ben (Backend): bugs first, then his role; never the Frontend task.
  room.handle('b', {type: 'board_take'}, 5);
  const t1 = room.state.board!.find(t => t.owner === 'b')!;
  assert.equal(t1.title, 'Dates show a day off');
  assert.equal(room.state.members[1].task, 'Dates show a day off');
  room.handle('b', {type: 'board_done', id: t1.id}, 6);
  assert.equal(t1.status, 'done');
  assert.equal(room.state.members[1].task, null);
  room.handle('b', {type: 'board_take'}, 7);
  const t2 = room.state.board!.find(t => t.owner === 'b' && t.status === 'doing')!;
  assert.equal(t2.title, 'Sign-in API');
  assert.equal(room.handle('b', {type: 'board_take'}, 8).replies[0].msg.type, 'error'); // only the Frontend task is left
  room.handle('b', {type: 'board_drop', id: t2.id}, 9);
  assert.equal(t2.status, 'todo');
  // Someone leaving puts their task back.
  room.handle('b', {type: 'board_take', id: t2.id}, 10);
  room.handle('b', {type: 'leave'}, 11);
  assert.equal(t2.status, 'todo');
  assert.equal(t2.owner, undefined);
});

test('clash warning: the same file, or the same folder, as someone else', async () => {
  const {clashes} = await import('@crewsync/shared');
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  room.handle('b', {type: 'set_task', task: 'Trips', files: ['src/pages/Trips.tsx']}, 1);
  room.handle('b', {type: 'claim', paths: ['src/api/trips.ts'], reason: 'api', minutes: 10}, 1);
  const c = clashes(room.state, 'a', ['src/pages/Trips.tsx', 'src/api/users.ts', 'README.md']);
  assert.deepEqual(c.map(x => `${x.who}:${x.path}:${x.same}`), ['b:src/pages/Trips.tsx:file', 'b:src/api/trips.ts:folder']);
  assert.deepEqual(clashes(room.state, 'a', ['docs/x.md']), []);
});

test('invite links: only a proper code and an https relay (or this laptop) are accepted', async () => {
  const {inviteLink, parseAppLink} = await import('@crewsync/shared');
  assert.equal(inviteLink('https://r.example/', 'ABCD-EFG-HJK'), 'https://r.example/join/ABCD-EFG-HJK');
  const link = (relay: string, code = 'abcdefghjk') => parseAppLink(`crewsync://join?code=${code}&relay=${encodeURIComponent(relay)}`);
  assert.deepEqual(link('https://r.example'), {code: 'ABCD-EFG-HJK', relay: 'https://r.example'});
  assert.deepEqual(parseAppLink('crewsync://join/?code=ABCD-EFG-HJK&relay=https%3A%2F%2Fr.example'), {code: 'ABCD-EFG-HJK', relay: 'https://r.example'});
  assert.equal(link('http://127.0.0.1:8787')?.relay, 'http://127.0.0.1:8787');
  for (const bad of ['http://r.example', 'file:///c:/x', 'https://user:pw@r.example', 'nonsense']) assert.equal(link(bad), null, bad);
  assert.equal(link('https://r.example', 'NOPE'), null);
  assert.equal(parseAppLink('crewsync://other?code=ABCD-EFG-HJK&relay=https://r.example'), null);
});

test('the join page opens the app with the code and never contains anything but a well-formed one', async () => {
  const {joinPage} = await import('../src/join-page');
  const good = await joinPage('https://r.example', 'ABCD-EFG-HJK').text();
  assert.match(good, /href="crewsync:\/\/join\?code=ABCD-EFG-HJK&amp;relay=https%3A%2F%2Fr\.example"/);
  assert.equal(joinPage('https://r.example', null).status, 404);
});
