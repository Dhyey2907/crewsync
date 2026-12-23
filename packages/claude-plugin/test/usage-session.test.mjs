// The turn-end hook says which session its usage belongs to and when that session began. Needs no relay.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('usage carries the session id and start, and counts a reply stored in pieces once', async () => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', d => (body += d));
    req.on('end', () => {
      got.push(JSON.parse(body));
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-usage-'));
  mkdirSync(join(dir, 'project', '.crewsync'), {recursive: true});
  mkdirSync(join(dir, 'home'));
  writeFileSync(join(dir, 'project', '.crewsync', 'room.json'), JSON.stringify({relay: `http://127.0.0.1:${server.address().port}`, roomId: 'room-usage-test', sharing: true}));
  writeFileSync(join(dir, 'home', 'identity.json'), JSON.stringify({id: 'ana', name: 'Ana', agent: 'claude-code'}));
  const reply = {type: 'assistant', timestamp: '2026-12-20T10:01:00.000Z', message: {id: 'm1', usage: {input_tokens: 10, output_tokens: 5}, content: []}};
  const transcript = join(dir, 'chat.jsonl');
  writeFileSync(transcript, [{type: 'user', timestamp: '2026-12-20T10:00:00.000Z', message: {content: 'hi'}}, reply, reply].map(e => JSON.stringify(e)).join('\n'));

  const hook = spawn(process.execPath, [fileURLToPath(new URL('../hooks/turn-end.mjs', import.meta.url))], {env: {...process.env, CREWSYNC_HOME: join(dir, 'home')}});
  hook.stdin.end(JSON.stringify({cwd: join(dir, 'project'), transcript_path: transcript, session_id: '0b9d3c52-6f0e-4c1f-9a55-2f1f6f1d7a10'}));
  await new Promise(r => hook.on('exit', r));
  server.close();
  const usage = got.map(g => g.message ?? g).find(m => m.type === 'usage');
  assert.deepEqual(usage, {type: 'usage', tokens: 15, session: '0b9d3c52-6f0e-4c1f-9a55-2f1f6f1d7a10', since: Date.parse('2026-12-20T10:00:00.000Z')});
});
