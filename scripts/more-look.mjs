// Votes between two windows, the colour sets and the text size.
import {writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, roomOf, tool, until, wait} from './_g2-common.mjs';
makeApp('lk-a', 5571);
makeApp('lk-b', 5572);
const env = {CREWSYNC_LAYOUT: 'new'};
const [a, b] = await Promise.all([open('lk-a', env), open('lk-b', env)]);
for (const w of [a, b]) {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
}
await createRoom(a, 'Ana');
await join(b, 'Ben', await invite(a));
const r = roomOf('lk-a');
const shot = async (n, w = a.win) => { await wait(500); await w.screenshot({path: `${EV}/look-${n}.png`}); };
const text = (t, w = a, ms = 12000) => w.win.getByText(t).filter({visible: true}).first().waitFor({timeout: ms}).then(() => true, () => false);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); await shot(`failed-${name.replace(/ /g, '-')}`); await a.win.keyboard.press('Escape'); } };
const set = (w, c) => w.win.evaluate(c => window.crewsync.laptop.set(c), c);
const color = () => a.win.evaluate(() => { const i = document.createElement('i'); i.style.color = 'var(--color-background-body)'; document.querySelector('[data-astryx-theme]').append(i); const c = getComputedStyle(i).color; i.remove(); return c; });
const goto = async (w, name) => { await btn(w, name).or(w.win.getByRole('button', {name: new RegExp(`^${name}`)})).first().click(); };

// Some sections are open to begin with.
const section = async name => { const s = a.win.getByRole('button', {name}).first(); if ((await s.getAttribute('aria-expanded')) !== 'true') await s.click(); };

await step('votes', async () => {
  await goto(a, 'Chat');
  await btn(a, 'Start a vote').click();
  await a.win.getByRole('textbox', {name: 'Question'}).fill('Blue or green buttons?');
  await a.win.getByRole('textbox', {name: 'Choice 1'}).fill('Blue');
  await a.win.getByRole('textbox', {name: 'Choice 2'}).fill('Green');
  await btn(a, 'Start the vote').click();
  await goto(b, 'Chat');
  check('A friend sees the vote', await text('Blue or green buttons?', b));
  await btn(b, 'Vote for Green').click();
  await btn(a, 'Vote for Green').click();
  check('Both votes count', await text('2 votes'));
  await shot('vote');
  await btn(a, 'End the vote').click();
  await btn(a, 'Make it a decision').click();
  check('It is saved as a decision', await text('Saved as a decision in Notes.'));
  check('AIs read the decision', /Green/.test(JSON.stringify((await r.state()).notes ?? (await r.state()).memory ?? '')) || /Green/.test(JSON.stringify(await tool('lk-b', 'read_memory').catch(() => ''))));
  await goto(a, 'App settings');
  await section(/^Chat and pictures/);
  await a.win.getByRole('switch', {name: /vote/i}).first().click();
  await goto(a, 'Chat');
  check('Votes can be off', await until(async () => (await btn(a, 'Start a vote').count()) === 0, 5000));
});

await step('colour sets', async () => {
  await set(a, {mode: 'dark'});
  await a.win.emulateMedia({colorScheme: 'dark'});
  const before = await color();
  await goto(a, 'App settings');
  await section(/^Look and window/);
  await a.win.getByRole('combobox', {name: 'Colour set'}).click();
  await a.win.getByRole('option', {name: /^Slate/}).click();
  check('Slate changes the pages', await until(async () => (await color()) === 'rgb(30, 34, 39)', 5000), `${before} to ${await color()}`);
  await shot('slate-dark');
  await set(a, {theme: 'forest', mode: 'light'});
  await a.win.emulateMedia({colorScheme: 'light'});
  check('Forest has a light side', await until(async () => (await color()) === 'rgb(246, 249, 245)', 5000), await color());
  await shot('forest-light');
  await set(a, {theme: 'sand', mode: 'dark'});
  await a.win.emulateMedia({colorScheme: 'dark'});
  await goto(a, 'Room');
  await shot('sand-dark');
  await set(a, {theme: 'paper'});
  check('Paper is the usual look again', await until(async () => (await color()) === before, 5000), await color());
});

await step('text size', async () => {
  const wide = () => a.win.evaluate(() => innerWidth);
  const before = await wide();
  await set(a, {textSize: 140});
  check('Everything grows', await until(async () => Math.abs(before / (await wide()) - 1.4) < 0.02, 5000), `${before} to ${await wide()}`);
  check('Nothing falls off the side', await a.win.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  // A page picture from outside is cut off when zoomed, so the window takes its own.
  const real = async n => { await wait(700); writeFileSync(`${EV}/look-${n}.png`, Buffer.from(await a.app.evaluate(async ({BrowserWindow}) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64')), 'base64')); };
  await real('size-140');
  await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(900, 620));
  check('Also in the smallest window', await until(() => a.win.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 4000));
  check('Invite stays in reach', await until(() => btn(a, 'Invite').evaluate(e => e.getBoundingClientRect().right <= innerWidth), 4000));
  await real('size-140-small');
  await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
  await set(a, {textSize: 100});
  check('And goes back', await until(async () => (await wide()) === before, 5000));
});

await finish(a, b);
