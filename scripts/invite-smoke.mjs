// Live check of rooms, invites and leaving against a running relay.
const SLOW = /127\.0\.0\.1|localhost/.test(process.argv[2] ?? 'http://127.0.0.1') ? 1 : 5; // an online relay is further away
const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const post = (path, body) => fetch(base + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body ?? {})}).then(async r => ({status: r.status, body: await r.json()}));
const ws = (roomId, member) => new Promise(res => {
  const s = new WebSocket(`${base.replace(/^http/, 'ws')}/rooms/${roomId}/ws`);
  const inbox = [];
  s.onmessage = e => inbox.push(JSON.parse(e.data));
  s.onclose = e => inbox.push({type: 'closed', code: e.code});
  s.onopen = () => {
    s.send(JSON.stringify({type: 'hello', version: 1, member}));
    setTimeout(() => res({s, inbox}), 300 * SLOW);
  };
});
const wait = ms => new Promise(r => setTimeout(r, ms * SLOW));
const checks = [];
const check = (name, ok) => { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };
const id = Date.now().toString(36);
const ana = {id: `ana-${id}`, name: 'Ana', agent: 'claude-code'};
const ben = {id: `ben-${id}`, name: 'Ben', agent: 'claude-code'};
const eve = {id: `eve-${id}`, name: 'Eve', agent: 'claude-code'};

const {body: created} = await post('/rooms');
check(`room created with a random id (${created.roomId})`, /^room-[a-z0-9]{16}$/.test(created.roomId));
const a = await ws(created.roomId, ana);
check('the creator joins', a.inbox.some(m => m.type === 'state'));
const e1 = await ws(created.roomId, eve);
check('a stranger without an invite is refused', e1.inbox.some(m => m.type === 'error' && /invite only/.test(m.message)));
const notMember = await fetch(`${base}/rooms/${created.roomId}/state`).then(r => r.status);
check('the room state is hidden from non-members', notMember === 403);
const strangerInvite = await post(`/rooms/${created.roomId}/invite`, {memberId: eve.id});
check('a stranger cannot make invites', strangerInvite.status === 403);
const {body: inv} = await post(`/rooms/${created.roomId}/invite`, {memberId: ana.id});
check(`a member makes a code (${inv.code})`, /^[A-Z2-9]{4}-[A-Z2-9]{3}-[A-Z2-9]{3}$/.test(inv.code));
const redeemed = await post(`/invites/${inv.code.toLowerCase().replace(/-/g, ' ')}/redeem`, {memberId: ben.id});
check('Ben redeems it (typed in lower case with spaces) and gets the room', redeemed.body.roomId === created.roomId);
const again = await post(`/invites/${inv.code}/redeem`, {memberId: eve.id});
check('the same code does not work twice', again.status === 410);
const bogus = await post('/invites/ABCD-EFG-HJK/redeem', {memberId: eve.id});
check('a made-up code does not work', bogus.status === 404);
const b = await ws(created.roomId, ben);
check('Ben joins with the invite', b.inbox.some(m => m.type === 'state' && m.state.members.some(x => x.id === ben.id)));
b.s.send(JSON.stringify({type: 'claim', paths: ['src/a.ts'], reason: 'x', minutes: 30}));
b.s.send(JSON.stringify({type: 'term', data: 'secret work'}));
await wait(300);
const t0 = Date.now();
b.s.send(JSON.stringify({type: 'leave'}));
await wait(400);
const last = [...a.inbox].reverse().find(m => m.type === 'state').state;
const benNow = last.members.find(x => x.id === ben.id);
check(`Ana sees Ben leave at once (${Date.now() - t0} ms), his claim released`, benNow.hasLeft === true && last.claims.length === 0);
check("Ana's window is told to stop showing Ben's terminal", a.inbox.some(m => m.type === 'term_stop' && m.from === ben.id));
check("Ben's connection is closed by the relay", b.inbox.some(m => m.type === 'closed'));
const back = await ws(created.roomId, ben);
check('Ben cannot come back without a new invite', back.inbox.some(m => m.type === 'error' && /left this room/.test(m.message)));
for (const c of [a, e1, back]) c.s.close();
console.log(checks.every(Boolean) ? 'PASS' : 'FAIL');
process.exit(checks.every(Boolean) ? 0 : 1);
