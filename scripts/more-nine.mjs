// Start groups, taken ports, before and after, the starter prompt by itself, proof of done, terminal quotes, the setup
// check and the connection check. A stand-in "claude" is used, so no AI plan is.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, pageUrl, ROOT, roomOf, standIn, tool, typed, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const up = port => fetch(`http://127.0.0.1:${port}/`).then(r => r.ok, () => false);
makeApp('nine-a', 5531); makeApp('nine-b', 5532);
const quiet = (name, port) => ({name, runtimeExecutable: 'node', runtimeArgs: ['quiet.mjs', String(port)], port});
writeFileSync(`${P('nine-a')}/quiet.mjs`, "import {createServer} from 'node:http';\ncreateServer((q, r) => r.setHeader('content-type', 'text/html').end('<title>q</title><h1>port ' + process.argv[2] + '</h1>')).listen(+process.argv[2], '127.0.0.1');\n");
mkdirSync(`${P('nine-a')}/.claude`);
writeFileSync(`${P('nine-a')}/.claude/launch.json`, JSON.stringify({configurations: [{name: 'website', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5531}, quiet('api', 5533), quiet('admin', 5535)]}));
const other = spawn(process.execPath, ['-e', "require('http').createServer((q,r)=>r.end('someone else')).listen(5535,'127.0.0.1')"], {stdio: 'ignore'});
process.on('exit', () => other.kill());

const env = {...standIn(), CREWSYNC_LAYOUT: 'new'};
const [a, b] = await Promise.all([open('nine-a', env), open('nine-b', env)]);
for (const w of [a, b]) {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
}
const shot = async n => { await wait(500); await a.win.screenshot({path: `${EV}/nine-${n}.png`}); };
const seen = (l, ms = 9000) => l.first().waitFor({timeout: ms}).then(() => true, () => false);
const text = (t, ms) => seen(a.win.getByText(t).filter({visible: true}), ms);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 2).join(' ')}`, false); await a.win.screenshot({path: `${EV}/nine-failed-${name.replace(/ /g, '-')}.png`}); await a.win.keyboard.press('Escape'); } };
await createRoom(a, 'Ana');
await join(b, 'Ben', await invite(a));
await a.win.keyboard.press('Escape');

await step('starter', async () => {
  await btn(a, 'Your AI').first().click();
  await until(() => existsSync(`${priv(P('nine-a'))}/starter/starter.md`));
  await btn(a, 'Start Claude Code').click();
  check('The AI is started with the prompt', await until(() => /--append-system-prompt-file \S*starter\.md/.test(typed('nine-a').replace(/\\/g, '/'))));
  const p = () => readFileSync(`${priv(P('nine-a'))}/starter/starter.md`, 'utf8');
  check('It names the crew', await until(() => /Ben/.test(p()) && /room_status/.test(p())));
});

await step('groups', async () => {
  await btn(a, 'Browser').first().click();
  await btn(a, 'Start several together').click();
  for (const n of ['website', 'api']) await a.win.getByRole('checkbox', {name: n}).click();
  await a.win.getByRole('textbox', {name: 'Name of the group'}).fill('Everything');
  await shot('group-form');
  await btn(a, 'Save the group').click();
  await shot('group');
  await btn(a, 'Start all of Everything').click();
  check('One button starts both', await until(async () => (await up(5531)) && (await up(5533)), 30000));
  check('The first one is the page you see', await until(async () => /:5531/.test(await pageUrl(a))));
});

await step('before and after', async () => {
  const more = async item => { await btn(a, 'More').last().click(); await a.win.getByRole('menuitem', {name: item, exact: true}).click(); };
  await wait(800);
  await more('Remember how it looks now');
  check('It remembers the page', await text(/Remembered how this page looks/));
  const file = `${P('nine-a')}/public/style.css`;
  writeFileSync(file, readFileSync(file, 'utf8') + 'body{background:#1d3b53!important;color:#fff!important}');
  await btn(a, 'Reload').click();
  await wait(1200);
  await more('Before and after');
  const d = a.win.getByRole('dialog').filter({hasText: 'Before and after'});
  check('Both pictures are there', await seen(d.getByAltText('The page before')));
  const src = await d.locator('img').evaluateAll(all => all.map(i => i.src));
  check('And they differ', src.length === 2 && src[0] !== src[1]);
  const box = await d.getByAltText('The page now').boundingBox();
  await a.win.mouse.move(box.x + box.width / 2, box.y + 100); await a.win.mouse.down(); await a.win.mouse.move(box.x + box.width * 0.3, box.y + 110, {steps: 4}); await a.win.mouse.up();
  check('Dragging moves the line', /70%|69%|71%/.test(await d.getByAltText('The page before').evaluate(i => i.style.clipPath)));
  await shot('before-after');
  await d.getByRole('button', {name: 'Close'}).first().click();
  // By itself, when the AI begins.
  const r = roomOf('nine-a');
  await r.post({type: 'ai_state', state: 'idle'}); await wait(500);
  await r.post({type: 'ai_state', state: 'thinking'}); await wait(1500);
  await more('Before and after');
  check('It also remembers by itself when your AI begins', await text(/before your AI started/));
  await d.getByRole('button', {name: 'Close'}).first().click();
});

await step('taken port', async () => {
  await btn(a, 'Dev servers').click();
  await btn(a, 'Start admin').click().catch(() => btn(a, 'Open admin').click());
  check('It says the port is taken, and by what', (await text('Port 5535 is taken')) && (await text(/node is using it/)));
  await shot('taken');
  await btn(a, 'Use a free port').click();
  check('It runs on a free one', await until(async () => { const u = await pageUrl(a); return /:55(3[6-9]|4\d)/.test(u) && (await (await fetch(u)).text()).includes('port 55'); }, 25000), await pageUrl(a));
  check('The other program is left alone', (await (await fetch('http://127.0.0.1:5535/')).text()) === 'someone else');
});

await step('proof', async () => {
  const r = roomOf('nine-a');
  await r.post({type: 'board_add', title: 'Fix the title', kind: 'task'});
  const task = await until(async () => (await r.state()).board?.find(t => t.title === 'Fix the title')?.id);
  await tool('nine-a', 'take_task', {id: task});
  check('Without proof the task stays open', /wants proof/.test(await tool('nine-a', 'finish_task', {id: task})));
  writeFileSync(`${P('nine-a')}/done.png`, readFileSync(`${EV}/nine-before-after.png`));
  const said = await tool('nine-a', 'finish_task', {id: task, proof: 'npm test: 14 passed', screenshot: 'done.png'});
  check('With proof it is done', /Marked done/.test(said), said.slice(0, 90));
  await btn(b, 'Board').first().click();
  check('A friend sees the proof', await seen(b.win.getByText('npm test: 14 passed')));
  check('And the screenshot', await seen(b.win.getByRole('main').getByAltText('Picture').or(b.win.getByAltText('Picture')), 15000));
  await wait(500); await b.win.screenshot({path: `${EV}/nine-proof.png`});
});

await step('quote', async () => {
  await btn(b, 'Your AI').first().click();
  const term = b.win.locator('.xterm').filter({visible: true}).first();
  await term.click();
  await b.win.keyboard.type('echo "two tests failed"'); await b.win.keyboard.press('Enter');
  await btn(a, 'Terminals').first().click();
  const rows = a.win.locator('.xterm').filter({visible: true}).filter({hasText: 'two tests failed'}).first();
  await rows.waitFor();
  const out = rows.locator('.xterm-rows > div').filter({hasText: /^two tests failed/}).last();
  await out.waitFor();
  const line = await out.boundingBox();
  await a.win.mouse.move(line.x + 3, line.y + line.height / 2); await a.win.mouse.down(); await a.win.mouse.move(line.x + 300, line.y + line.height / 2, {steps: 6}); await a.win.mouse.up();
  await shot('quote');
  await btn(a, 'Quote in chat').click();
  const chat = a.win.getByRole('textbox', {name: 'Message the room'});
  check('The lines are in the chat box', /From Ben's terminal:\n> two tests failed/.test(await until(() => chat.inputValue())));
  await chat.press('End'); await chat.pressSequentially('What broke here?');
  await btn(a, 'Send').first().click();
  check('The room gets them', await text(/What broke here\?/));
  await shot('quote-sent');
});

await step('connection', async () => {
  await btn(a, 'Check the connection').first().click();
  check('All is well', await text('Everything works', 20000));
  await shot('connection');
  await b.app.close();
  await until(async () => (await roomOf('nine-a').state()).members.some(m => m.name === 'Ben' && !m.online), 20000);
  await btn(a, 'Check again').click();
  check('A friend who is gone is named', await text(/Ben isn't connected/, 20000));
  await a.win.getByRole('dialog').getByRole('button', {name: 'Close'}).last().click();
});

await step('setup', async () => {
  await btn(a, 'App settings').first().click();
  await a.win.getByRole('button', {name: /^Setup check/}).click();
  await btn(a, 'Check this laptop').click();
  check('It looks at this laptop', await text(/This laptop is ready\.|things? needs? you\./, 25000));
  check('Git and Node are found', (await seen(a.win.getByText('Git', {exact: true}))) && (await text('Node.js')));
  await shot('setup');
});
await finish(a);
