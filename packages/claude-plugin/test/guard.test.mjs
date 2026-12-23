// Runs the real guard hook the way Claude Code does (JSON on stdin) against the local relay.
// Needs the relay on 127.0.0.1:8787 (npm run relay).
import {memberKey} from '../../mcp/src/member-key.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const guard = fileURLToPath(new URL('../hooks/guard.mjs', import.meta.url));
const remind = fileURLToPath(new URL('../hooks/remind.mjs', import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'crewsync-guard-'));
const roomId = `guard-${Date.now().toString(36)}`;

const RELAY = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8787';
function setup(relay = RELAY) {
  const project = join(base, `project-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(project, '.crewsync'), {recursive: true});
  writeFileSync(join(project, '.crewsync', 'room.json'), JSON.stringify({relay, roomId, sharing: true}));
  return project;
}
function person(id, name) {
  const home = join(base, `home-${id}`);
  mkdirSync(home, {recursive: true});
  writeFileSync(join(home, 'identity.json'), JSON.stringify({id, name, agent: 'claude-code'}));
  return home;
}
function run(script, home, input) {
  const r = spawnSync(process.execPath, [script], {input: JSON.stringify(input), env: {...process.env, CREWSYNC_HOME: home, CREWSYNC_PROJECT: ''}, encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

const project = setup();
const ana = person(`ana-${roomId}`, 'Ana');
const ben = person(`ben-${roomId}`, 'Ben');
const edit = (file, cwd = project) => ({hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd, tool_input: {file_path: join(project, file)}});

test('first editor gets the file claimed and the edit allowed', () => {
  assert.equal(run(guard, ana, edit('src/Home.tsx')), null);
});

test('second person is blocked and told who holds the file', () => {
  const out = run(guard, ben, edit('src/Home.tsx'));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /claimed by Ana/);
});

test('the holder can keep editing; other files stay free', () => {
  assert.equal(run(guard, ana, edit('src/Home.tsx')), null);
  assert.equal(run(guard, ben, edit('server/trips.ts')), null);
});

test('files outside the project are never blocked', () => {
  const out = run(guard, ben, {tool_name: 'Write', cwd: project, tool_input: {file_path: join(base, 'elsewhere.txt')}});
  assert.equal(out, null);
});

test('an unreachable relay never blocks work', () => {
  const offline = setup('http://127.0.0.1:9');
  const out = run(guard, ben, {tool_name: 'Edit', cwd: offline, tool_input: {file_path: join(offline, 'src/Home.tsx')}});
  assert.equal(out, null);
});

test('the reminder names the room', () => {
  const out = run(remind, ana, {hook_event_name: 'UserPromptSubmit', cwd: join(project, 'src'), prompt: 'hi'});
  assert.match(out.hookSpecificOutput.additionalContext, new RegExp(roomId));
});

test('each edit and command shows up in the room log, with secrets hidden', async () => {
  const activity = fileURLToPath(new URL('../hooks/activity.mjs', import.meta.url));
  run(activity, ana, {tool_name: 'Edit', cwd: project, tool_input: {file_path: join(project, 'src/Home.tsx')}});
  run(activity, ana, {tool_name: 'Bash', cwd: project, tool_input: {command: 'API_KEY=sk-ant-abcdefghijklmnopqrstuvwxyz npm test'}});
  run(activity, ana, {tool_name: 'Read', cwd: project, tool_input: {file_path: join(project, 'src/Home.tsx')}});
  const state = await fetch(`${RELAY}/rooms/${roomId}/state`).then(r => r.json());
  const lines = state.log.filter(l => l.by === `ana-${roomId}`).map(l => l.text);
  assert.ok(lines.includes('edited src/Home.tsx'), lines.join(' | '));
  assert.ok(lines.some(l => l.startsWith('ran: API_KEY=[hidden] npm test')), lines.join(' | '));
  assert.ok(!lines.some(l => l.includes('Read') || l.includes('sk-ant')));
});

test('the reminder mentions a task handed to you', async () => {
  const post = (memberId, message) =>
    fetch(`${RELAY}/rooms/${roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json', 'x-crewsync-key': memberKey(memberId.startsWith('ana') ? ana : ben, RELAY)}, body: JSON.stringify({memberId, message})});
  await post(`ben-${roomId}`, {type: 'hello', version: 1, member: {id: `ben-${roomId}`, name: 'Ben', agent: 'claude-code'}});
  await post(`ana-${roomId}`, {type: 'handoff', to: `ben-${roomId}`, task: 'Trips page', done: 'markup', next: 'budget column', files: []});
  const out = run(remind, ben, {hook_event_name: 'UserPromptSubmit', cwd: project, prompt: 'hi'});
  assert.match(out.hookSpecificOutput.additionalContext, /Ana handed you "Trips page"/);
  const ana2 = run(remind, ana, {hook_event_name: 'UserPromptSubmit', cwd: project, prompt: 'hi'});
  assert.doesNotMatch(ana2.hookSpecificOutput.additionalContext, /Waiting for you/);
});

test('for Gemini CLI the guard answers in its format, and its file tools are reported', async () => {
  const r = spawnSync(process.execPath, [guard, '--for=gemini'], {
    input: JSON.stringify({hook_event_name: 'BeforeTool', tool_name: 'write_file', cwd: project, tool_input: {file_path: join(project, 'src/Home.tsx'), content: 'x'}}),
    env: {...process.env, CREWSYNC_HOME: ben, CREWSYNC_PROJECT: '', CREWSYNC_AGENT: 'gemini-cli'},
    encoding: 'utf8',
  });
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, 'deny');
  assert.match(out.reason, /claimed by Ana/);
  const activity = fileURLToPath(new URL('../hooks/activity.mjs', import.meta.url));
  spawnSync(process.execPath, [activity, '--for=gemini'], {
    input: JSON.stringify({tool_name: 'replace', cwd: project, tool_input: {file_path: join(project, 'server/api.ts')}}),
    env: {...process.env, CREWSYNC_HOME: ben, CREWSYNC_PROJECT: '', CREWSYNC_AGENT: 'gemini-cli'},
  });
  const state = await fetch(`${RELAY}/rooms/${roomId}/state`).then(r2 => r2.json());
  assert.ok(state.log.some(l => l.by === `ben-${roomId}` && l.text === 'edited server/api.ts'));
});

test('at the end of a turn: usage is reported, and the chat is backed up only when switched on', async () => {
  const turnEnd = fileURLToPath(new URL('../hooks/turn-end.mjs', import.meta.url));
  const transcript = join(base, 'transcript.jsonl');
  writeFileSync(transcript, [
    {type: 'user', message: {content: 'add a members table'}},
    {type: 'assistant', message: {id: 'm1', usage: {input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 70}, content: [{type: 'text', text: 'Added trip_members.'}]}},
    {type: 'assistant', message: {id: 'm1', usage: {input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 70}, content: [{type: 'tool_use', name: 'Write'}]}},
    {type: 'user', message: {content: [{type: 'tool_result', content: 'file written'}]}},
    {type: 'cost-state', totalCostUSD: 0.5, modelUsage: {m: {inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 70, cacheCreationInputTokens: 0}}},
  ].map(x => JSON.stringify(x)).join('\n'));
  const state = () => fetch(`${RELAY}/rooms/${roomId}/state`).then(r => r.json());
  run(turnEnd, ana, {hook_event_name: 'Stop', cwd: project, transcript_path: transcript});
  let s = await state();
  const anaM = s.members.find(m => m.id === `ana-${roomId}`);
  assert.deepEqual([anaM.usage.costUSD, anaM.usage.tokens], [0.5, 100]);
  assert.equal(s.backups?.[`ana-${roomId}`], undefined, 'no backup while the switch is off');
  writeFileSync(join(project, '.crewsync', 'room.json'), JSON.stringify({relay: RELAY, roomId, sharing: true, aiBackup: true}));
  run(turnEnd, ana, {hook_event_name: 'Stop', cwd: project, transcript_path: transcript});
  s = await state();
  assert.deepEqual(s.backups[`ana-${roomId}`].lines, [{role: 'person', text: 'add a members table'}, {role: 'ai', text: 'Added trip_members.'}]);
});

test('the clipboard reminder comes only when a prompt is asked for, and not when switched off', () => {
  const project = setup('http://127.0.0.1:9');
  const home = person('clip', 'Clip');
  const said = prompt => run(remind, home, {cwd: project, prompt}).hookSpecificOutput.additionalContext;
  assert.match(said('write me a prompt for a logo'), /copy_prompt/);
  assert.doesNotMatch(said('fix the header'), /copy_prompt/);
  writeFileSync(join(home, 'laptop-settings.json'), JSON.stringify({copyPrompts: false}));
  assert.doesNotMatch(said('write me a prompt for a logo'), /copy_prompt/);
});
