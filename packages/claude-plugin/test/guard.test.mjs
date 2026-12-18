// Runs the real guard hook the way Claude Code does (JSON on stdin) against the local relay.
// Needs the relay on 127.0.0.1:8787 (npm run relay).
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

function setup(relay = 'http://127.0.0.1:8787') {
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
