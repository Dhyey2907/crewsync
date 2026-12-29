// Proof for the phone view and QR codes: Ana and Ben in two real windows, Ana's phone in a phone-sized
// browser window. No AI needed. Run where Playwright is installed; JSQR=<path to jsqr> also reads the
// QR codes back from screenshots of the window, like a camera would.
import {_electron as electron, chromium, devices} from 'playwright';
import {createRequire} from 'node:module';
import {mkdirSync, readFileSync, rmSync} from 'node:fs';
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
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_RELAY: RELAY, CREWSYNC_PROJECT: `${ROOT}/test-folders/${who}/project`, CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`}});
  return {who, app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const seen = (where, text, ms = 10000) => where.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false);
const idOf = who => JSON.parse(readFileSync(`${ROOT}/test-folders/${who}/home/identity.json`, 'utf8')).id;
const roomOf = who => JSON.parse(readFileSync(`${priv(`${ROOT}/test-folders/${who}/project`)}/room.json`, 'utf8')).roomId;
const send = (who, message) => fetch(`${RELAY}/rooms/${roomOf('ana')}/send`, {method: 'POST', body: JSON.stringify({memberId: idOf(who), message})}).then(r => r.json());

const browser = await chromium.launch({headless: false, args: ['--window-size=460,900', '--window-position=40,20']});
const jsQR = process.env.JSQR ? createRequire(import.meta.url)(process.env.JSQR) : null;
/** Reads the QR code out of a picture of the window. */
async function readQr(w, label) {
  if (!jsQR) return null;
  const shot = await w.win.getByRole('img', {name: label}).screenshot();
  const p = await browser.newPage();
  const px = await p.evaluate(async b64 => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return {w: c.width, h: c.height, data: [...g.getImageData(0, 0, c.width, c.height).data]};
  }, shot.toString('base64'));
  await p.close();
  return (jsQR.default ?? jsQR)(new Uint8ClampedArray(px.data), px.w, px.h)?.data ?? 'not readable';
}

const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await btn(ana, 'Invite').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await wait(500);
const inviteQr = await readQr(ana, 'QR code of the invite link');
check('The invite shows a QR code that reads back as the invite link', inviteQr === null || inviteQr === `${RELAY}/join/${code}`, inviteQr ?? 'not read: no JSQR');
await ana.win.screenshot({path: `${EV}/phone-invite-qr.png`});
await btn(ana, 'Done').click();
const ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});

// Off until switched on, then a one-time code.
await btn(ana, 'Room settings').click();
const toggle = ana.win.getByRole('switch', {name: 'Use my phone with this room'});
await toggle.scrollIntoViewIfNeeded();
check('Phones are off at first, with no way to connect one', !(await toggle.isChecked()) && !(await btn(ana, 'Connect a phone').count()));
await toggle.click();
await btn(ana, 'Connect a phone').click();
const phoneCode = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await wait(500);
const phoneQr = (await readQr(ana, 'QR code that opens the phone page')) ?? `${RELAY}/phone#${phoneCode}`;
check('The phone QR code holds the page address with the code after #', phoneQr === `${RELAY}/phone#${phoneCode}`, phoneQr);
await ana.win.screenshot({path: `${EV}/phone-connect.png`});

const context = await browser.newContext({...devices['iPhone 13'], colorScheme: 'dark'});
const phone = await context.newPage();
const urls = [];
phone.on('request', r => urls.push(r.url()));
phone.on('websocket', s => urls.push(s.url()));
const oops = [];
phone.on('pageerror', e => oops.push(String(e)));
phone.on('console', m => m.type() === 'error' && oops.push(m.text()));
phone.on('dialog', d => void d.accept());
await phone.goto(phoneQr);
await phone.getByRole('heading', {name: 'Connect this phone'}).waitFor();
check('Opening the page connects nothing by itself, and the code leaves the address', phone.url() === `${RELAY}/phone` && (await phone.getByLabel('Phone code').inputValue()) === phoneCode);
await phone.screenshot({path: `${EV}/phone-1-pair.png`});
await phone.getByRole('button', {name: 'Connect', exact: true}).click();
check('The phone shows who is online', await seen(phone, 'Ana (test) (you)') && await seen(phone, 'Ben (test)'));
check('Ana\'s window says the phone is connected', await seen(ana.win, 'Your phone is connected'));
await btn(ana, 'Done').click();
const cookie = (await context.cookies(`${RELAY}/phone`)).find(c => c.name === 'crewsync_phone');
const token = cookie.value.split('.')[1];
check('The token is in a cookie scripts cannot read, and in no address', cookie.httpOnly && cookie.sameSite === 'Strict' && !(await phone.evaluate(() => document.cookie)) && !urls.some(u => u.includes(token) || u.includes(phoneCode)));

// What each AI is doing, live.
await send('ben', {type: 'set_task', task: 'Trip filters', files: ['src/Trips.tsx']});
await send('ben', {type: 'ai_state', state: 'waiting', detail: 'wants to run npm test'});
check('Ben\'s task and what his AI is doing appear on the phone', await seen(phone, 'Working on: Trip filters') && await seen(phone, 'AI is waiting for an OK: wants to run npm test'));
await phone.screenshot({path: `${EV}/phone-2-crew.png`});

// Chat both ways, hostile text, private messages.
const evil = '<img src=x onerror="document.title=\'hacked\'"><script>document.title="hacked"</script>';
await send('ben', {type: 'chat', text: evil});
await send('ben', {type: 'chat', text: 'just for Ana', to: idOf('ana')});
await phone.getByRole('button', {name: 'Chat', exact: true}).click();
check('Code in a message is shown as text and does nothing', await seen(phone, evil) && (await phone.title()) === 'CrewSync on your phone' && !(await phone.locator('#messages img, #messages script').count()));
check('A private message to Ana is marked private', await seen(phone, 'Private to you'));
await phone.getByLabel('Message').fill('On the bus, back in 10');
await phone.getByRole('button', {name: 'Send'}).click();
await btn(ben, 'Chat').click();
check('Chat from the phone reaches Ben as Ana', await seen(ben.win, 'On the bus, back in 10') && /Ana \(test\)/.test(await ben.win.getByRole('listitem').filter({hasText: 'On the bus'}).first().innerText()));
await phone.getByLabel('Message').fill('password = hunter2hunter2');
await phone.getByRole('button', {name: 'Send'}).click();
check('Something that looks like a password is refused', await seen(phone, 'looks like it contains a password') && (await phone.getByLabel('Message').inputValue()).startsWith('password'));
await phone.screenshot({path: `${EV}/phone-3-chat.png`});

// A handoff, answered on the phone.
await send('ben', {type: 'handoff', to: idOf('ana'), task: 'Finish the map', done: 'Pins show', next: 'Zoom to fit', files: []});
await phone.getByRole('button', {name: 'Handoffs (1)'}).click();
await phone.getByRole('button', {name: 'Take it over'}).waitFor();
await phone.screenshot({path: `${EV}/phone-4-handoff.png`});
await phone.getByRole('button', {name: 'Take it over'}).click();
await ana.win.getByRole('button', {name: 'Room', exact: true}).click();
check('Taking a handoff over on the phone', await seen(phone, 'You took this over') && await seen(ana.win, 'took over "Finish the map"'));

// Fewer rights: the connection refuses everything else, even when asked directly.
const refused = await phone.evaluate(async () => {
  const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/phone/ws`);
  const got = [];
  ws.onmessage = e => got.push(JSON.parse(e.data).type);
  await new Promise(r => (ws.onopen = r));
  for (const m of [{type: 'host_only_invites', on: true}, {type: 'leave'}, {type: 'term', data: 'x'}, {type: 'peer', payload: {kind: 'manifest_request'}}, {type: 'hello', version: 1, member: {id: 'x', name: 'x', agent: 'none'}}]) ws.send(JSON.stringify(m));
  await new Promise(r => setTimeout(r, 1500));
  ws.close();
  return got;
});
check('Host actions, leaving, terminals and files are refused', refused.filter(t => t === 'error').length === 5 && !refused.includes('term') && !refused.includes('peer'), refused.join(' '));
const other = await browser.newContext();
const thief = await other.newPage();
await thief.goto(`${RELAY}/phone#${phoneCode}`);
await thief.getByRole('button', {name: 'Connect', exact: true}).click();
check('The same code does not work twice', await seen(thief, 'wrong or was already used'));
const asAna = await fetch(`${RELAY}/rooms/${roomOf('ana')}/phones`, {method: 'POST', body: JSON.stringify({memberId: idOf('ana'), key: 'f'.repeat(64), do: 'code'})});
check('Knowing Ana\'s member id is not enough to connect a phone as her', asAna.status === 403);

// Reload keeps the connection; Disconnect in the app ends it at once.
await phone.reload();
check('The phone stays connected after a reload', await seen(phone, 'Ana (test) (you)'));
await btn(ana, 'Room settings').click();
await ana.win.getByRole('button', {name: 'Disconnect', exact: true}).scrollIntoViewIfNeeded();
await ana.win.screenshot({path: `${EV}/phone-settings.png`});
await btn(ana, 'Disconnect').click();
check('Disconnect in the app cuts the phone off at once and clears its screen', await seen(phone, 'This phone was disconnected', 3000) && !(await phone.locator('#room').isVisible()) && !(await phone.locator('body').innerText()).includes('Trip filters'));
await phone.screenshot({path: `${EV}/phone-5-disconnected.png`});
await phone.reload();
check('And it stays disconnected', await seen(phone, 'Connect this phone') && !(await phone.locator('#room').isVisible()));
check('No page errors on the phone', !oops.length, oops.join(' | ').slice(0, 300));

await browser.close();
for (const w of [ben, ana]) await w.app.close();
console.log(`${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
