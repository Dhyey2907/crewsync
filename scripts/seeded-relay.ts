// A stand-in relay for window tests that need a past: the real room rules (RoomCore), starting from a
// room state read from a file, kept in memory. For tests on this laptop only.
//   node --import tsx scripts/seeded-relay.ts <state.json> <port>
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {parseClientMessage, stateFor, type RoomState, type ServerMessage} from '../packages/shared/src/index';
import {RoomCore, type Reply} from '../packages/relay/src/room-core';

const {WebSocketServer} = createRequire(import.meta.url)('ws') as {WebSocketServer: new (o: object) => any};
const seed = JSON.parse(readFileSync(process.argv[2], 'utf8')) as RoomState;
const core = new RoomCore(seed.roomId, seed);
const sockets = new Map<any, string | null>();

const say = (ws: any, m: ServerMessage) => ws.send(JSON.stringify(m.type === 'state' ? {type: 'state', state: stateFor(m.state, sockets.get(ws) ?? null)} : m));
function deliver(replies: Reply[], sender: any) {
  for (const r of replies) {
    if (r.to === 'sender') sender && say(sender, r.msg);
    else for (const [ws, id] of sockets) if (r.to === 'all' || (r.to === 'others' ? ws !== sender : id === (r.to as {member: string}).member)) say(ws, r.msg);
  }
}

const server = createServer((req, res) => {
  let body = '';
  req.on('data', d => (body += d));
  req.on('end', () => {
    if (req.url?.includes('/send')) {
      const {memberId, message} = JSON.parse(body) as {memberId: string; message: unknown};
      const msg = parseClientMessage(JSON.stringify(message));
      if (msg) deliver(core.handle(memberId, msg, Date.now()).replies, null);
      res.statusCode = msg ? 200 : 400;
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(core.state));
  });
});
new WebSocketServer({server}).on('connection', (ws: any) => {
  sockets.set(ws, null);
  ws.on('message', (d: Buffer) => {
    const msg = parseClientMessage(String(d));
    if (!msg) return say(ws, {type: 'error', message: 'bad message'});
    const {replies, memberId} = core.handle(sockets.get(ws) ?? null, msg, Date.now());
    sockets.set(ws, memberId);
    deliver(replies, ws);
  });
  ws.on('close', () => {
    const id = sockets.get(ws);
    sockets.delete(ws);
    if (id) deliver(core.disconnect(id, [...sockets.values()].includes(id), Date.now()), null);
  });
});
server.listen(Number(process.argv[3]), '127.0.0.1', () => console.log('ready'));
