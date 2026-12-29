// Shared skills, lending an AI, the stuck alarm, practice mode, and answering your AI from your phone.
// A stand-in "claude" notes what gets typed into it, so no AI plan is used.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {delimiter} from 'node:path';
import {chromium} from 'playwright';
import {btn, check, createRoom, EV, finish, id, invite, join, makeApp, open, P, ROOT, roomOf, toAi, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const BIN = `${ROOT}/test-folders/layout-bin`;
mkdirSync(BIN, {recursive: true});
writeFileSync(`${BIN}/fake.mjs`, `import {appendFileSync} from 'node:fs';
const log = t => appendFileSync(process.env.CREWSYNC_HOME + '/typed.txt', t + '\\n');
log('START ' + process.cwd() + ' ' + process.argv.slice(2).join(' '));
console.log('stand-in AI is ready');
let line = '';
process.stdin.setRawMode?.(true);
process.stdin.on('data', d => { for (const c of d.toString()) if (c === '\\r' || c === '\\n') { log('LINE ' + line); console.log('> ' + line); line = ''; } else line += c; });
`);
writeFileSync(`${BIN}/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
const env = {[pathName]: BIN.replace(/\//g, '\\') + delimiter + process.env[pathName]};
const typed = who => { try { return readFileSync(`${ROOT}/test-folders/${who}/home/typed.txt`, 'utf8'); } catch { return ''; } };
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/extras-${name}.png`}); };
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
/** Runs one of CrewSync's hooks the way Claude Code does. */
const hook = (name, who, input) => new Promise(done => {
  const c = spawn(process.execPath, [`${ROOT}/packages/claude-plugin/hooks/${name}.mjs`], {env: {...process.env, CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_PROJECT: ''}});
  let out = '';
  c.stdout.on('data', d => (out += d));
  c.on('close', () => done(out));
  c.stdin.end(JSON.stringify({session_id: 's1', cwd: P(who).replace(/\//g, '\\'), ...input}));
});
/** One call to the room tools an AI gets. */
async function tool(who, name, args = {}) {
  const req = createRequire(`${ROOT}/packages/mcp/package.json`);
  const {Client} = await import(`file:///${req.resolve('@modelcontextprotocol/sdk/client/index.js').replace(/\\/g, '/')}`);
  const {StdioClientTransport} = await import(`file:///${req.resolve('@modelcontextprotocol/sdk/client/stdio.js').replace(/\\/g, '/')}`);
  const client = new Client({name: 'check', version: '1'});
  await client.connect(new StdioClientTransport({command: 'node', args: [`${ROOT}/node_modules/tsx/dist/cli.mjs`, `${ROOT}/packages/mcp/src/cli.ts`], env: {...process.env, CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_PROJECT: P(who)}}));
  await wait(1500);
  const r = await client.callTool({name, arguments: args});
  await client.close();
  return r.content.map(c => c.text ?? `[${c.type}]`).join('\n');
}

makeApp('ana', 5391); makeApp('ben', 5392);
const ana = await open('ana', env), ben = await open('ben', env);
for (const w of [ana, ben]) { w.win.setDefaultTimeout(9000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840)); }
await createRoom(ana, 'Ana');
await join(ben, 'Ben', await invite(ana));
const r = roomOf('ana');

// ---- skills ----
await btn(ana, 'Teamwork').click();
await ana.win.getByRole('radio', {name: 'Skills'}).click();
await btn(ana, 'Write a skill').click();
await ana.win.getByRole('textbox', {name: 'Name'}).fill('Release');
await ana.win.getByRole('textbox', {name: /When to use it/}).fill('When a version is ready.\nRun the tests.\nThen tag it.');
await shot(ana, 'skill-form');
await btn(ana, 'Share with the room').click();
await btn(ben, 'Teamwork').click();
await ben.win.getByRole('radio', {name: 'Skills'}).click();
check('A skill Ana writes shows for Ben', await sees(ben, 'Release'));
await shot(ben, 'skills');
check("Ben's AI can look it up, and is told who wrote it", /written by Ana[\s\S]*Then tag it/.test(await tool('ben', 'read_skills', {name: 'release'})));
await tool('ben', 'share_skill', {name: 'Colours', steps: 'Always use the tokens, never hex values.'});
check("What Ben's AI shares shows for Ana", await sees(ana, 'Colours'));

// ---- lending ----
await ben.win.getByRole('radio', {name: 'Borrow an AI'}).click();
await btn(ben, 'Lend to Ana').click();
check('Ben always sees that their AI is lent', await sees(ben, 'Your AI is lent to Ana'));
await shot(ben, 'lent');
await toAi(ben);
await btn(ben, 'Start Claude Code').click();
await until(() => /START/.test(typed('ben')));
await wait(1200);
await toAi(ana);
const sendTo = async (w, name, text) => {
  if (!(await btn(w, 'Your AI').isVisible())) {
    // The classic layout: the chat has its own "To".
    const box = w.win.getByRole('textbox', {name: 'Message the room'});
    if (!(await box.isVisible())) await btn(w, 'Chat').click();
    await w.win.getByRole('combobox', {name: 'To', exact: true}).click();
    await w.win.getByRole('option', {name}).first().click();
    await box.fill(text);
    return btn(w, 'Send').last().click();
  }
  await w.win.getByRole('combobox', {name: 'Send to'}).or(w.win.getByRole('button', {name: /^Send to/})).first().click();
  await w.win.getByRole('option', {name}).first().click();
  await w.win.getByPlaceholder(/^Message /).or(w.win.getByRole('textbox', {name: /^Message|message/})).first().click();
  await w.win.keyboard.type(text);
  await w.win.keyboard.press('Enter');
};
await sendTo(ana, /Ben's AI/, 'please check the header');
check("Ana's message starts Ben's AI without asking Ben", await until(() => /please check the header/.test(typed('ben'))));
await btn(ben, 'Take it back').click();
check('Taking it back ends it at once', await until(async () => !(await r.state()).extras.lends.length));
await wait(800);
await sendTo(ana, /Ben's AI/, 'and the footer');
check('Now Ben is asked again', await sees(ben, /Ana wants to write to your AI/));
check('and nothing was typed', !/and the footer/.test(typed('ben')));
await btn(ben, 'No').click();

// ---- stuck ----
for (let i = 0; i < 3; i++) await hook('stuck', 'ben', {hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: {command: 'npm test'}});
check('Ben is told their AI is stuck', await sees(ben, 'Your AI looks stuck'));
check('Ana sees it too', await sees(ana, "Ben's AI looks stuck"));
await shot(ben, 'stuck');
await btn(ben, "Ask Ana's AI").click();
check("One click asks Ana's AI", await until(async () => (await r.state()).chat.some(c => c.forAi === id('ana') && /npm test/.test(c.text))));
await hook('stuck', 'ben', {hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {command: 'npm test'}});
check('It goes away when the command works', await until(async () => !(await r.state()).members.find(m => m.id === id('ben')).stuck));

// ---- practice ----
await btn(ana, 'Practice').click();
await btn(ana, 'Start practising').click();
const copyOf = () => { const d = `${ROOT}/test-folders/ana/home/practice`; return existsSync(d) ? `${d}/${readdirSync(d)[0]}/project` : null; };
check("Ana's AI starts inside the copy", await until(() => /START .*practice/.test(typed('ana')), 20000), typed('ana').slice(0, 120));
writeFileSync(`${copyOf()}/idea.txt`, 'try this\n');
check('A change in the copy is listed', await sees(ana, 'idea.txt'));
check('The project itself has not changed', !existsSync(`${P('ana')}/idea.txt`));
await ana.win.getByRole('checkbox', {name: /idea\.txt/}).click();
await btn(ana, 'Look at it').click();
check('It can be looked at first', await sees(ana, /try this/));
await shot(ana, 'practice');
await ana.win.getByRole('dialog').getByRole('button', {name: 'Close', exact: true}).last().click();
await btn(ana, 'Accept 1').click();
check('Accepting puts it in the project', await until(() => existsSync(`${P('ana')}/idea.txt`)));
check('The copy has no secrets and no room', !existsSync(`${copyOf()}/.env`) && !existsSync(`${priv(copyOf())}`));

// ---- the phone ----
const settings = async (w, page, section) => { await btn(w, page).click(); const s = w.win.getByRole('button', {name: new RegExp(`^${section}`)}); if ((await s.getAttribute('aria-expanded')) !== 'true') await s.click(); };
await btn(ana, 'Room settings').click();
const use = ana.win.getByRole('switch', {name: 'Use my phone with this room'});
await use.scrollIntoViewIfNeeded();
await use.click();
const answers = ana.win.getByRole('switch', {name: "Answer my AI's questions from my phone"});
await answers.waitFor();
check('Answering from the phone is off at first', !(await answers.isChecked()));
const ask = command => hook('phone-ask', 'ana', {hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: {command}});
check('While it is off nothing is asked', (await ask('npm install')) === '');
await answers.click();
await btn(ana, 'Connect a phone').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
const browser = await chromium.launch({headless: true});
const phone = await browser.newPage({viewport: {width: 390, height: 780}});
await phone.goto(`${process.env.CREWSYNC_RELAY}/phone#${code}`);
await phone.getByRole('button', {name: 'Connect', exact: true}).click();
await phone.getByRole('button', {name: 'Crew'}).waitFor({timeout: 9000});
const first = ask('npm install left-pad');
await phone.getByText('npm install left-pad').waitFor({timeout: 9000});
await phone.screenshot({path: `${EV}/extras-phone.png`});
await phone.getByRole('button', {name: 'Allow once'}).click();
check('Allow once on the phone lets the AI go on', /"behavior":"allow"/.test(await first));
const second = ask('rm -rf build');
await phone.getByRole('button', {name: 'No', exact: true}).click({timeout: 9000});
check('No on the phone stops it', /"behavior":"deny"/.test(await second));
check("Ben never sees what was asked", !JSON.stringify(await r.state()).includes('left-pad'));
await browser.close();
await ana.win.keyboard.press('Escape');

// ---- off switches ----
await settings(ben, 'App settings', 'AI helpers');
await shot(ben, 'switches');
await ben.win.getByRole('switch', {name: 'Shared skills'}).click();
await ben.win.getByRole('switch', {name: 'Practice mode'}).click();
check('Practice mode off: its place in the sidebar is gone', await until(async () => !(await btn(ben, 'Practice').count())));
await btn(ben, 'Teamwork').click();
check('Skills off: the page is gone', !(await ben.win.getByRole('radio', {name: 'Skills'}).count()));
await finish(ana, ben);
