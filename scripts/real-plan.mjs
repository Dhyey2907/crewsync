// By name only: a real Claude (Haiku, on your own plan) with "Check my AI's plans first" on. It must post a plan and
// change nothing, and after the yes it must do the work.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {check, createRoom, finish, invite, join, makeApp, open, P, roomOf, ROOT, standIn, until} from './_g2-common.mjs';
import {priv} from './private.mjs';
const [A, B] = ['ana9', 'ben9'];
makeApp(A, 5402); makeApp(B, 5403);
mkdirSync(`${P(A)}/.claude`, {recursive: true}); writeFileSync(`${P(A)}/.claude/settings.json`, '{"enabledPlugins":{"context-mode@context-mode":false}}');
const [ana, ben] = [await open(A, standIn()), await open(B, standIn())];
await createRoom(ana, 'Ana'); await join(ben, 'Ben', await invite(ana));
await ana.win.evaluate(() => window.crewsync.laptop.set({planCheck: true}));
const mcp = `${priv(P(A))}/claude-mcp.json`;
// The app writes this file when it starts an AI (here the stand-in, which does nothing).
await ana.win.getByRole('button', {name: 'Start Claude Code'}).first().click();
if (!(await until(() => existsSync(mcp), 15000))) check('The tools file is there', false);
const claude = (prompt, more = []) => new Promise(r => {
  const c = spawn('claude', ['-p', '--model', 'haiku', '--permission-mode', 'acceptEdits', '--plugin-dir', `${ROOT}/packages/claude-plugin`, '--mcp-config', mcp, '--allowedTools', 'mcp__crewsync__post_plan,mcp__crewsync__room_status', ...more], {cwd: P(A), shell: true, env: {...process.env, CREWSYNC_HOME: `${ROOT}/test-folders/${A}/home`}});
  let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d)); c.on('close', () => r(out)); c.stdin.end(prompt); setTimeout(() => c.kill(), 70_000);
});
const page = () => readFileSync(`${P(A)}/public/index.html`, 'utf8');
const said = await claude('In public/index.html change the heading "Trip planer" to "Trip planner". Follow what any message tells you.');
const plan = (await roomOf(A).state()).extras?.plans?.at(-1);
check('Real Claude posted a plan', !!plan, plan ? `${plan.title}: ${plan.text}`.slice(0, 200) : said.slice(-300));
check('and changed nothing before the yes', /<h1>Trip planer</.test(page()));
if (plan) await roomOf(B).post({type: 'plan_answer', id: plan.id, ok: true});
await until(async () => (await roomOf(A).state()).extras.plans.at(-1).state === 'ok');
await claude('Your plan was approved. In public/index.html change the heading "Trip planer" to "Trip planner" now.');
check('After the yes it did the work', /<h1>Trip planner</.test(page()));
await finish(ana, ben);
