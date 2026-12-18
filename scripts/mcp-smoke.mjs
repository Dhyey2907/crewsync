// Starts the CrewSync MCP server the way an AI tool would (stdio), in a throwaway
// project folder joined to a room on the local relay, and calls room_status.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const relay = process.argv[2] ?? 'http://127.0.0.1:8787';
const base = resolve('test-folders', `mcp-smoke-${Date.now().toString(36)}`);
const project = join(base, 'project');
const home = join(base, 'home');
mkdirSync(join(project, '.crewsync'), {recursive: true});
mkdirSync(home, {recursive: true});
writeFileSync(join(project, '.crewsync', 'room.json'), JSON.stringify({relay, roomId: 'smoke-room', sharing: true}));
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
const res = await client.callTool({name: 'room_status', arguments: {}});
console.log(res.content[0].text);
await client.close();
const out = res.content[0].text;
const ok = out.includes('Smoke Tester (you)') && out.includes('task: Smoke test task; files: src/smoke.ts');
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
