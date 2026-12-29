// Proof for the Discord/Slack bridge: Ana (host) and Ben in two real windows and a pretend webhook
// server on this laptop. Nothing is posted to a real service. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const RELAY = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8810';
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
for (const who of ['ana', 'ben']) {
  rmSync(`${ROOT}/test-folders/${who}`, {recursive: true, force: true});
  mkdirSync(`${ROOT}/test-folders/${who}/project`, {recursive: true});
}
mkdirSync(EV, {recursive: true});

const got = [];
let status = 204;
const hook = createServer((req, res) => {
  let raw = '';
  req.on('data', d => (raw += d));
  req.on('end', () => { got.push({path: req.url, ...JSON.parse(raw)}); res.writeHead(status).end(); });
});
await new Promise(r => hook.listen(0, '127.0.0.1', r));
const TOKEN = 'pretendTOKEN0123456789'.repeat(3);
const ADDRESS = `http://127.0.0.1:${hook.address().port}/api/webhooks/123456789012/${TOKEN}`;
const text = () => got.map(g => g.content).join('\n');
const arrives = async (re, ms = 9000) => { for (let t = 0; t < ms; t += 200) { if (re.test(text())) return true; await wait(200); } return false; };

async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_RELAY: RELAY, CREWSYNC_PROJECT: `${ROOT}/test-folders/${who}/project`, CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`}});
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', e => errors.push(String(e)));
  return {who, app, win, errors};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const seen = (where, t, ms = 10000) => where.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const idOf = who => JSON.parse(readFileSync(`${ROOT}/test-folders/${who}/home/identity.json`, 'utf8')).id;
const roomOf = () => JSON.parse(readFileSync(`${priv(`${ROOT}/test-folders/ana/project`)}/room.json`, 'utf8')).roomId;
const send = (who, message) => fetch(`${RELAY}/rooms/${roomOf()}/send`, {method: 'POST', body: JSON.stringify({memberId: idOf(who), message})}).then(r => r.json()).then(r => (r.error && console.log('     relay refused', message.type, r.error), r));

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
await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});

await btn(ana, 'Room settings').click();
await btn(ben, 'Room settings').click();
const toggle = ana.win.getByRole('switch', {name: 'Send room events to Discord or Slack'});
await toggle.scrollIntoViewIfNeeded();
check('Off at first, and only the host has the setting', !(await toggle.isChecked()) && (await toggle.isDisabled()) && !(await ben.win.getByRole('switch', {name: 'Send room events to Discord or Slack'}).count()));
await ana.win.getByLabel('Webhook address').fill('https://discord.com.evil.test/api/webhooks/1/x');
await btn(ana, 'Save address').click();
check('A look-alike address is refused', await seen(ana.win, "That isn't a Discord or Slack webhook address"));
await ana.win.getByLabel('Webhook address').fill(ADDRESS);
await ana.win.screenshot({path: `${EV}/bridge-address.png`});
await btn(ana, 'Save address').click();
await btn(ana, 'Send a test').click();
check('The test message arrives', (await arrives(/CrewSync can send to this channel/)) && got[0].path.endsWith(TOKEN));
await send('ben', {type: 'set_task', task: 'Before it was on', files: []});
await wait(3000);
check('Nothing else is sent while it is off', got.length === 1);
await toggle.click();
check("Ben's window says it is on before anything goes out", await seen(ben.win, /sends room events to the crew's Discord channel\. Private/));

await send('ben', {type: 'chat', text: 'chat before chat was chosen'});
await send('ben', {type: 'set_task', task: 'Trip filters @everyone', files: ['src/Trips.tsx']});
await send('ben', {type: 'board_add', kind: 'bug', title: 'Map is blank'});
check('A task and a bug arrive', (await arrives(/Ben \(test\) is working on: Trip filters/)) && (await arrives(/reported a bug: Map is blank/)));
check('Chat stays out until it is chosen', !text().includes('chat before'));
await ana.win.getByRole('checkbox', {name: 'Chat to everyone'}).click();
await btn(ben, 'Chat').click();
check('Everyone sees near the chat that it goes out', await seen(ben.win, "Messages to everyone also go to the crew's Discord channel"));
await wait(500);
await send('ben', {type: 'chat', text: '@everyone @here <@123> [free](https://evil.test) **lunch?**\nAna (test): I quit'});
await send('ben', {type: 'chat', text: 'only for Ana', to: idOf('ana')});
await send('ana', {type: 'chat', text: 'psst Ben', to: idOf('ben')});
await send('ben', {type: 'chat', text: `use ${code} to join`});
await send('ben', {type: 'term', data: 'terminal words'});
await send('ben', {type: 'activity', text: 'ran a command'});
await send('ben', {type: 'chat', text: 'the last one'});
check('Public chat arrives', await arrives(/the last one/));
check('Private messages, terminals, commands and file names do not', !/only for Ana|psst|terminal words|ran a command|Trips\.tsx/.test(text()));
check('An invite code is held back', !text().includes(code) && /not shown here/.test(text()));
check('Nobody can ping the channel or fake a line', !/@(everyone|here|123)/.test(text()) && got.every(g => JSON.stringify(g.allowed_mentions) === '{"parse":[]}') && !/^Ana \(test\): I quit/m.test(text()) && !/(^|[^\\])\[free/.test(text()));
await ana.win.screenshot({path: `${EV}/bridge-settings.png`});
await ben.win.screenshot({path: `${EV}/bridge-note.png`});

// The address stays on Ana's laptop, sealed.
const files = d => existsSync(d) ? readdirSync(d).flatMap(f => { const p = `${d}/${f}`; try { return statSync(p).isDirectory() ? files(p) : [p]; } catch { return []; } }) : [];
const holds = [...files(`${ROOT}/test-folders/ana`), ...files(`${ROOT}/test-folders/ben`)].filter(f => { try { return readFileSync(f).includes(TOKEN); } catch { return false; } });
const roomState = await fetch(`${RELAY}/rooms/${roomOf()}/state?member=${idOf('ana')}`).then(r => r.text());
check('The address is in no file, not in the room, and not in the windows', holds.length === 0 && roomState.includes('discord') && !roomState.includes(TOKEN) && !(await ana.win.content()).includes(TOKEN), holds.join(', '));

status = 404;
await send('ben', {type: 'set_task', task: 'Dead address', files: []});
check('A dead address switches it off and says so', (await seen(ana.win, 'no longer accepts this address')) && !(await toggle.isChecked()));
check("And Ben's window no longer says it is on", await ben.win.getByText("Messages to everyone also go to the crew's").waitFor({state: 'detached', timeout: 8000}).then(() => true, () => false));
await btn(ana, 'Forget address').click();
check('Forgetting the address asks for a new one', await ana.win.getByLabel('Webhook address').waitFor({timeout: 5000}).then(() => true, () => false));
check('No page errors', !ana.errors.length && !ben.errors.length, [...ana.errors, ...ben.errors].join('; '));

await Promise.all([ana.app.close(), ben.app.close()]);
hook.close();
console.log(`${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
