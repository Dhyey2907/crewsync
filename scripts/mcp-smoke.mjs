// Starts the CrewSync MCP server the way an AI tool would (stdio), in a throwaway
// project folder joined to a room on the local relay, and calls room_status.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {outsideDir} from '../packages/claude-plugin/hooks/private-dir.mjs';

const relay = process.argv[2] ?? 'http://127.0.0.1:8787';
const base = resolve('test-folders', `mcp-smoke-${Date.now().toString(36)}`);
const project = join(base, 'project');
const home = join(base, 'home');
mkdirSync(outsideDir(project, home), {recursive: true});
mkdirSync(home, {recursive: true});
writeFileSync(join(outsideDir(project, home), 'room.json'), JSON.stringify({relay, roomId: 'smoke-room', sharing: true}));
writeFileSync(join(home, 'identity.json'), JSON.stringify({id: 'smoke-tester', name: 'Smoke Tester', agent: 'claude-code'}));

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['--import', 'tsx', resolve('packages/mcp/src/cli.ts')],
  cwd: project,
  env: {...process.env, CREWSYNC_HOME: home},
});
const client = new Client({name: 'smoke', version: '0'});
await client.connect(transport);
const tools = await client.listTools();
console.log('tools:', tools.tools.map(t => t.name).join(', '));
await client.callTool({name: 'set_task', arguments: {task: 'Smoke test task', files: ['src/smoke.ts']}});
await client.callTool({name: 'add_note', arguments: {kind: 'decision', text: 'Smoke decision note'}});
const secret = await client.callTool({name: 'add_note', arguments: {kind: 'discovery', text: 'token: sk-ant-abcdefghijklmnopqrstuv'}});
const notes = await client.callTool({name: 'read_notes', arguments: {search: 'smoke'}});
console.log('secret refused:', !!secret.isError, '| read_notes:', notes.content[0].text);
const claim = await client.callTool({name: 'claim_files', arguments: {paths: ['src/smoke.ts'], reason: 'smoke', minutes: 5}});
const release = await client.callTool({name: 'release_files', arguments: {paths: ['src/smoke.ts']}});
console.log('claim:', claim.content[0].text, '| release:', release.content[0].text);
const log = await client.callTool({name: 'ask_log', arguments: {person: 'Smoke', hours: 1}});
const self = await client.callTool({name: 'hand_off', arguments: {to: 'Smoke Tester', task: 'x task', done: 'a', next: 'b'}});
console.log('ask_log lines:', log.content[0].text.split('\n').length, '| hand to yourself refused:', !!self.isError);
const res = await client.callTool({name: 'room_status', arguments: {}});
console.log(res.content[0].text);
await client.close();
const out = res.content[0].text;
const ok = out.includes('Smoke Tester (you)') && out.includes('task: Smoke test task; files: src/smoke.ts')
  && log.content[0].text.includes('Smoke Tester started: Smoke test task') && !!self.isError
  && claim.content[0].text.startsWith('Claimed') && release.content[0].text.startsWith('Released')
  && !!secret.isError && notes.content[0].text.includes('Smoke decision note') && !out.includes('sk-ant');
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
