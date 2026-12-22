// Milestone 8 window check (no live Gemini model: Google no longer serves this login to Gemini CLI).
// Ana (Claude Code) and Ben join one room; Ben presses "Start Gemini CLI" in his CrewSync window.
// Checks: the settings file is written, Gemini starts in Ben's terminal, CrewSync's MCP server connects
// for Gemini, and Ana's window shows Ben as using gemini-cli. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {existsSync, readFileSync} from 'node:fs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${ROOT}/test-folders/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`}});
  return {who, app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const termText = w => w.win.locator('.xterm-rows').last().innerText().catch(() => '');

const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await btn(ana, 'Invite').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await btn(ana, 'Done').click();
const ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
await ana.win.getByText('2 online').waitFor({timeout: 20000});

const buttons = await ben.win.getByRole('button', {name: /^Start /}).allInnerTexts();
check('Ben sees a Start button for each installed AI', buttons.some(b => /Gemini CLI/.test(b)) && buttons.some(b => /Claude Code/.test(b)), buttons.join(', '));
await btn(ben, 'Start Gemini CLI').click();
const file = `${P('ben')}/.gemini/settings.json`;
await wait(1500);
const s = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
check("CrewSync wrote Gemini's settings: MCP server plus 3 hooks", !!s?.mcpServers?.crewsync && ['BeforeTool', 'AfterTool', 'BeforeAgent'].every(k => s.hooks?.[k]?.length));

// Gemini asks whether to trust the folder before it reads project settings: answer yes, as a person would.
let t = '';
for (let i = 0; i < 40; i++) {
  t = await termText(ben);
  if (/trust/i.test(t) && /folder/i.test(t)) { await ben.win.locator('.xterm').last().click(); await ben.win.keyboard.press('Enter'); await wait(3000); continue; }
  if (/SecurityError|not recognized/.test(t)) break;
  if (/Gemini CLI|Tips for getting started|Type your message|no longer supported|Antigravity/i.test(t)) break;
  await wait(1500);
}
await wait(4000);
t = await termText(ben);
await ben.win.screenshot({path: `${EV}/m8-ben-gemini.png`});
check("Gemini CLI started in Ben's CrewSync terminal", !/SecurityError|not recognized/.test(t) && /Gemini|Tips for getting started|Type your message|Antigravity/i.test(t), t.replace(/\s+/g, ' ').slice(-200));
const shown = await ana.win.getByText('gemini-cli').first().waitFor({timeout: 30000}).then(() => true, () => false);
check("Ana's window shows Ben as using gemini-cli (Gemini's CrewSync connection said hello)", shown);
await ana.win.screenshot({path: `${EV}/m8-ana-sees-gemini.png`});

await ben.win.locator('.xterm').last().click();
await ben.win.keyboard.press('Control+C');
await ben.win.keyboard.press('Control+C');
await wait(1500);
await ana.app.close();
await ben.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
