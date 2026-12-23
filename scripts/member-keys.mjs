// Tries to pose as someone else in a room, every way the relay can be spoken to. Needs a running relay
// (CREWSYNC_RELAY). No window and no AI: `node scripts/member-keys.mjs`.
import {randomBytes} from 'node:crypto';
const RELAY = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8787';
const newKey = () => randomBytes(32).toString('hex');
let failed = 0;
const check = (ok, what) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`), ok || failed++);
const call = async (path, body, key, method = 'POST') => {
  const r = await fetch(RELAY + path, {method, headers: {'content-type': 'application/json', ...(key ? {'x-crewsync-key': key} : {})}, ...(method === 'POST' ? {body: JSON.stringify(body)} : {})});
  return {status: r.status, body: await r.json().catch(() => null)};
};
const socket = (roomId, id, key, then) =>
  new Promise(done => {
    const ws = new WebSocket(`${RELAY.replace(/^http/, 'ws')}/rooms/${roomId}/ws`);
    const got = [];
    ws.onmessage = e => got.push(JSON.parse(e.data));
    ws.onopen = () => {
      ws.send(JSON.stringify({type: 'hello', version: 1, member: {id, name: id, agent: 'claude-code'}, ...(key ? {key} : {})}));
      if (then) ws.send(JSON.stringify(then)); // straight after, without waiting
    };
    setTimeout(() => done({ws, got}), 900);
  });

const host = newKey(), friend = newKey();
const {roomId} = (await call('/rooms', {})).body;
const h = await socket(roomId, 'host-1', host, {type: 'chat', text: 'first words'});
check(h.got.some(m => m.type === 'state'), 'the host gets in');
check(JSON.stringify(h.got).includes('first words'), 'a message sent right after hello is not lost');
check(!JSON.stringify(h.got).includes(host), 'the key is never sent back to the room');
const invite = async () => (await call(`/rooms/${roomId}/invite`, {memberId: 'host-1'}, host)).body.code;
const code = await invite();
check(!!code, 'the host can invite');
check((await call(`/invites/${code}/redeem`, {memberId: 'host-1'}, friend)).status === 403, 'an invite cannot be used to come in as the host');
check((await call(`/invites/${code}/redeem`, {memberId: 'friend-1'}, friend)).status === 200, 'that try did not use the invite up: the friend joins with it');
const f = await socket(roomId, 'friend-1', friend);
check(f.got.some(m => m.type === 'state'), 'the friend gets in');

for (const [name, key] of [['their own key', friend], ['no key', null], ['a made-up key', newKey()]]) {
  const s = await socket(roomId, 'host-1', key, {type: 'chat', text: `posing with ${name}`});
  check(s.got.every(m => m.type === 'error'), `friend posing as the host over the live connection with ${name}: refused`);
  s.ws.close();
  check((await call(`/rooms/${roomId}/send`, {memberId: 'host-1', message: {type: 'chat', text: `posing with ${name}`}}, key)).status === 403, `... over HTTP with ${name}: refused`);
  check((await call(`/rooms/${roomId}/state?member=host-1`, null, key, 'GET')).status === 403, `... reading the host's view with ${name}: refused`);
  check((await call(`/rooms/${roomId}/invite`, {memberId: 'host-1'}, key)).status === 403, `... inviting as the host with ${name}: refused`);
  check((await call(`/rooms/${roomId}/phones`, {memberId: 'host-1', key: newKey(), do: 'on'}, key)).status === 403, `... connecting a phone as the host with ${name}: refused`);
}
check((await call(`/rooms/${roomId}/send`, {memberId: 'friend-1', message: {type: 'hello', version: 1, member: {id: 'host-1', name: 'x', agent: 'other'}}}, friend)).status === 403, 'a hello for the host inside a message from the friend: refused');
const seen = JSON.stringify((await call(`/rooms/${roomId}/state?member=host-1`, null, host, 'GET')).body);
check(seen.includes('first words') && !seen.includes('posing with'), 'the host still reads the room, and nothing forged is in it');

await call(`/rooms/${roomId}/send`, {memberId: 'host-1', message: {type: 'remove_member', member: 'friend-1'}}, host);
const again = newKey();
check((await call(`/invites/${await invite()}/redeem`, {memberId: 'friend-1'}, again)).status === 200, 'removed by the host and invited again: a new key counts');
// An older CrewSync sends no key: it still works, until that person updates.
const old = (await call('/rooms', {})).body.roomId;
const o = await socket(old, 'old-1', null);
check(o.got.some(m => m.type === 'state') && (await call(`/rooms/${old}/state?member=old-1`, null, null, 'GET')).status === 200, 'an older app without a key still works');
for (const s of [h, f, o]) s.ws.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
