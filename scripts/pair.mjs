// Proof for pair mode: off, asked, the number, typing, and every way it ends. Ben owns the terminal, Ana is the guest.
import {existsSync, readFileSync} from 'node:fs';
import {btn, check, EV, finish, fresh, host, idOf, join, post, project, seen, until, wait} from './g9-lib.mjs';
fresh('ana', 'ben');
const ana = await host('ana', 'Ana (test)');
const ben = await join(ana, 'ben', 'Ben (test)');
// Read along with what Ana's CrewSync sends, as the relay could, to copy the secret number of a request.
let ask = '';
ana.win.on('websocket', ws => ws.on('framesent', f => { ask = /"pair_ask","ask":"([0-9a-f]{32})"/.exec(String(f.payload))?.[1] ?? ask; }));
await ana.win.reload();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
if (await btn(ben, 'Show terminal').isVisible()) await btn(ben, 'Show terminal').click(); await wait(2500);
await ben.win.locator('.xterm').first().click();
await ben.win.keyboard.type('echo hello\r'); await wait(1200);
await ana.win.getByRole('button', {name: /^Terminals/}).first().click();
const made = f => existsSync(`${project('ben')}/${f}`);
const view = w => w.win.evaluate(() => window.crewsync.pair.view());
/** What a changed or cheating CrewSync could do: type without the window's permission. */
const sneak = f => ana.win.evaluate(f => window.crewsync.pair.type(`Set-Content ${f} x\r`), f);
const askType = () => btn(ana, 'Ask to type').click();
const number = () => until(async () => (await view(ana)).mine?.number);
const field = () => ben.win.getByRole('textbox', {name: 'Their number'});
const start = async () => {
  await askType();
  const n = await number();
  await field().fill(n); await wait(1100);
  await btn(ben, 'Allow typing').click();
  return until(async () => (await view(ana)).mine?.state === 'on');
};
const ended = async (name, file, words) => {
  const over = await until(async () => !(await view(ben)).guest, 20000);
  await sneak(file); await wait(1500);
  check(name, over && !made(file) && (!words || (await seen(ben, words))), JSON.stringify((await view(ben)).last));
  await until(async () => !(await view(ana)).mine);
  await wait(300);
};

await askType();
check('Off to start with: Ana is told he takes no requests', await seen(ana, "Ben (test) doesn't take requests"));
check('And Ben is not bothered', !(await ben.win.getByText('wants to type').count()));
await btn(ben, 'App settings').click();
await ben.win.getByRole('switch', {name: 'Teammates can ask to type in my terminal'}).click(); await wait(400);
if (await btn(ben, 'Your AI').isVisible()) await btn(ben, 'Your AI').click(); // his terminal in sight

await askType();
check('Ben is asked, by name', await seen(ben, 'Ana (test) wants to type in your terminal'));
check('In plain words what it allows', await seen(ben, /run commands, read, change and delete your files/));
const n = await number();
check('Ana has a number to read out', /^\d{6}$/.test(n ?? '') && (await seen(ana, `${n?.slice(0, 3)} ${n?.slice(3)}`)));
await wait(1100);
await ben.win.screenshot({path: `${EV}/pair-asked.png`});
await sneak('before-yes.txt'); await wait(1200);
check('Before the yes nothing gets through', !made('before-yes.txt'));
await field().fill(n === '111111' ? '222222' : '111111'); await btn(ben, 'Allow typing').click();
check('A wrong number is refused', (await seen(ben, 'That is not the number')) && !(await view(ben)).guest);
await field().fill(n); await btn(ben, 'Allow typing').click();
check('The right one lets her in', await until(async () => (await view(ben)).guest?.name === 'Ana (test)'));

const hers = ana.win.locator('.xterm').first();
await until(() => ana.win.getByText('live, you can type here').count());
await hers.click();
await ana.win.keyboard.type('Set-Content typed.txt "by Ana"\r', {delay: 25});
check('What she types runs on his laptop', await until(() => made('typed.txt') && readFileSync(`${project('ben')}/typed.txt`, 'utf8').trim() === 'by Ana'));
check('And only there', !existsSync(`${project('ana')}/typed.txt`));
await ana.win.keyboard.type('oops'); await ana.win.keyboard.press('Control+c'); await ana.win.keyboard.press('ArrowUp'); await wait(600);
check('Arrow keys and Ctrl+C work', !!(await until(async () => /typed\.txt/.test((await ben.win.locator('.xterm-rows').first().innerText()).split('\n').filter(l => l.trim()).at(-1)))));
await ana.win.keyboard.press('Control+c');
await ana.win.screenshot({path: `${EV}/pair-guest.png`});
const sign = 'Ana (test) can type in your terminal';
let everywhere = true;
for (const tab of [/^Board/, /^Terminals/, /^Room$/]) { await ben.win.getByRole('button', {name: tab}).first().click(); await wait(200); everywhere &&= await ben.win.getByText(sign).first().isVisible(); }
check('Ben sees the sign on every tab', everywhere);
await ben.win.screenshot({path: `${EV}/pair-owner.png`});

// Someone in the room pretending to be Ana, straight through the relay.
await post('ana', {type: 'peer', to: idOf('ben'), payload: {kind: 'pair_type', ask, seq: 999, data: 'Set-Content forged.txt x\r', sig: 'AAAA'}}); await wait(1000);
check('A message without her signature does nothing', ask.length === 32 && !made('forged.txt') && !!(await view(ben)).guest);

await btn(ben, 'Stop now').click();
await ended('Stop now stops it at once', 'after-stop.txt', 'can no longer type in your terminal');
check('It can start again', await start());
await btn(ana, 'Stop typing there').click();
await ended('Ana can stop too', 'after-own-stop.txt');
await start();
await ben.app.evaluate(() => { const real = performance.now.bind(performance); performance.now = () => real() + 5 * 60_000 + 1000; });
await ended('It ends when the time is up', 'after-time.txt', 'The time was up');
await start();
await ben.app.evaluate(({powerMonitor}) => void powerMonitor.emit('lock-screen'));
await ended('It ends when Ben locks his laptop', 'after-lock.txt');
await start();
await btn(ben, 'App settings').click();
await ben.win.getByRole('switch', {name: 'Teammates can ask to type in my terminal'}).click();
await ended('It ends when he turns the switch off', 'after-switch.txt');
await ben.win.getByRole('switch', {name: 'Teammates can ask to type in my terminal'}).click(); await wait(400);
await btn(ben, 'Room settings').click();
await start();
await ben.win.getByRole('switch', {name: 'Let the room watch my terminal'}).click();
await ended('It ends when he stops sharing his terminal', 'after-share.txt');
await ben.win.getByRole('switch', {name: 'Let the room watch my terminal'}).click(); await wait(500);
if (await btn(ben, 'Your AI').isVisible()) await btn(ben, 'Your AI').click();
await ben.win.locator('.xterm').first().click(); await ben.win.keyboard.type('echo back\r'); await wait(1200);
await start();
await ana.win.context().setOffline(true).catch(() => {});
await ana.app.evaluate(() => { setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50); });
check('It ends when her laptop drops off', await until(async () => !(await view(ben)).guest, 25000), JSON.stringify((await view(ben)).last));
check('His terminal still works', await (async () => { await ben.win.locator('.xterm').first().click(); await ben.win.keyboard.type('Set-Content still.txt x\r'); return until(() => made('still.txt')); })());
await finish(ben);
