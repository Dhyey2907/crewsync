// The real hooks against a local relay: an AI whose person wants plans checked changes nothing before the yes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {getState, send} from '../hooks/room.mjs';

const hook = n => fileURLToPath(new URL(`../hooks/${n}.mjs`, import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'crewsync-plan-'));
const relay = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8787';
const room = {relay, roomId: `plan-${Date.now().toString(36)}`, sharing: true};
const project = join(base, 'project');
mkdirSync(join(project, '.crewsync'), {recursive: true});
writeFileSync(join(project, '.crewsync', 'room.json'), JSON.stringify(room));
const homes = {};
for (const [id, name] of [['ana', 'Ana'], ['ben', 'Ben']]) {
  homes[id] = join(base, id);
  mkdirSync(homes[id]);
  writeFileSync(join(homes[id], 'identity.json'), JSON.stringify({id: `${id}-${room.roomId}`, name, agent: 'claude-code'}));
}
const as = async (who, m) => {
  process.env.CREWSYNC_HOME = homes[who];
  const me = JSON.parse(readFileSync(join(homes[who], 'identity.json'), 'utf8'));
  await send(room, me, m);
  return getState(room, me);
};
const run = (name, input, env = {}) => {
  const r = spawnSync(process.execPath, [hook(name)], {input: JSON.stringify({cwd: project, ...input}), env: {...process.env, CREWSYNC_HOME: homes.ana, CREWSYNC_PROJECT: '', ...env}, encoding: 'utf8', timeout: 20_000});
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const why = out => (out ? JSON.parse(out).hookSpecificOutput.permissionDecisionReason : null);
const edit = {tool_name: 'Edit', tool_input: {file_path: join(project, 'a.ts')}};
const bash = command => ({tool_name: 'Bash', tool_input: {command}});
const plans = on => writeFileSync(join(homes.ana, 'laptop-settings.json'), JSON.stringify({planCheck: on}));

test('changes wait for the plan, and go on after a yes', async () => {
  plans(true);
  await as('ana', {type: 'activity', text: 'here'});
  assert.equal(why(run('guard', edit)), null, 'alone in the room: nobody to ask');
  await as('ben', {type: 'activity', text: 'here'});
  assert.match(why(run('guard', edit)), /post_plan/);
  assert.match(why(run('guard', bash('echo hi > a.ts'))), /post_plan/);
  assert.equal(why(run('guard', bash('npm test && ls'))), null, 'looking and testing go on');
  let st = await as('ana', {type: 'plan_post', title: 'Header', text: '1. Make it blue'});
  assert.match(why(run('guard', edit)), /no answer yet/);
  st = await as('ben', {type: 'plan_answer', id: st.extras.plans.at(-1).id, ok: false, note: 'Green please'});
  assert.match(why(run('guard', edit)), /Green please/);
  st = await as('ana', {type: 'plan_post', title: 'Header', text: '1. Make it green'});
  await as('ben', {type: 'plan_answer', id: st.extras.plans.at(-1).id, ok: true});
  assert.equal(why(run('guard', edit)), null);
  assert.match(run('remind', {prompt: 'build a page'}), /post_plan/);
});

test('switched off, nothing waits', async () => {
  plans(false);
  await as('ana', {type: 'plan_post', title: 'Again', text: 'waiting'});
  assert.equal(why(run('guard', edit)), null);
  assert.doesNotMatch(run('remind', {prompt: 'build a page'}), /post_plan/);
});

test('the limit is kept on the laptop, and their own status line still shows', () => {
  const conf = join(base, 'claude');
  mkdirSync(conf);
  const line = join(base, 'line.mjs');
  writeFileSync(line, "let s='';for await(const c of process.stdin)s+=c;console.log('mine '+JSON.parse(s).model.display_name)");
  writeFileSync(join(conf, 'settings.json'), JSON.stringify({statusLine: {type: 'command', command: `node "${line.replaceAll('\\', '/')}"`}}));
  const input = {model: {display_name: 'Haiku'}, workspace: {project_dir: project}, rate_limits: {five_hour: {used_percentage: 91.4, resets_at: 1800000000}}};
  assert.equal(run('limit', input, {CLAUDE_CONFIG_DIR: conf}).trim(), 'mine Haiku');
  const kept = JSON.parse(readFileSync(join(project, '.crewsync', 'limit.json'), 'utf8'));
  assert.deepEqual([kept.five, kept.week], [{used: 91, resets: 1800000000000}, null]);
});
