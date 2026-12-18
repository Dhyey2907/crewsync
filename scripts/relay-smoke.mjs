// Live check against a running relay: two members join, one claims a file,
// the other is refused and told who holds it. Usage: node scripts/relay-smoke.mjs [baseUrl]
const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const room = `smoke-${Date.now().toString(36)}`;
const ws = (url) => new Promise((res, rej) => {
  const s = new WebSocket(url);
  const inbox = [];
  s.onmessage = e => inbox.push(JSON.parse(e.data));
  s.onopen = () => res({s, inbox});
  s.onerror = rej;
});
const wsUrl = base.replace(/^http/, 'ws') + `/rooms/${room}/ws`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const a = await ws(wsUrl);
const b = await ws(wsUrl);
a.s.send(JSON.stringify({type: 'hello', version: 1, member: {id: 'a', name: 'Test A', agent: 'claude-code'}}));
await wait(200);
b.s.send(JSON.stringify({type: 'hello', version: 1, member: {id: 'b', name: 'Test B', agent: 'claude-code'}}));
await wait(200);
a.s.send(JSON.stringify({type: 'claim', paths: ['src/App.tsx'], reason: 'layout', minutes: 5}));
await wait(200);
b.s.send(JSON.stringify({type: 'claim', paths: ['src/App.tsx'], reason: 'fix', minutes: 5}));
await wait(300);
const lastState = [...a.inbox].reverse().find(m => m.type === 'state')?.state;
const bResult = b.inbox.find(m => m.type === 'claim_result');
const http = await fetch(`${base}/rooms/${room}/state`).then(r => r.json());
console.log('A sees members:', lastState.members.map(m => m.name).join(', '));
console.log('Claims:', lastState.claims.map(c => `${c.path} by ${c.owner}`).join(', '));
console.log('B claim result:', JSON.stringify(bResult));
console.log('HTTP state members:', http.members.length, 'claims:', http.claims.length);
a.s.close(); b.s.close();
const ok = lastState.members.length === 2 && bResult.granted.length === 0 && bResult.conflicts[0]?.ownerName === 'Test A';
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
