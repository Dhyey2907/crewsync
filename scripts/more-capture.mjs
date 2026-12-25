// Quick capture: the keys, the small window, and what arrives with a friend.
import {execFileSync} from 'node:child_process';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, roomOf, until, wait} from './_g2-common.mjs';
makeApp('cp-a', 5573);
makeApp('cp-b', 5574);
const env = {CREWSYNC_LAYOUT: 'new'};
const [a, b] = await Promise.all([open('cp-a', {...env, CREWSYNC_CAPTURE_KEYS: '1'}), open('cp-b', env)]);
for (const w of [a, b]) {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
}
await createRoom(a, 'Ana');
await join(b, 'Ben', await invite(a));
const r = roomOf('cp-a');
const shot = async (n, w = a.win) => { await wait(500); await w.screenshot({path: `${EV}/capture-${n}.png`}); };
const text = (t, w = a, ms = 12000) => w.win.getByText(t).filter({visible: true}).first().waitFor({timeout: ms}).then(() => true, () => false);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); await shot(`failed-${name.replace(/ /g, '-')}`); await a.win.keyboard.press('Escape'); } };
const set = (w, c) => w.win.evaluate(c => window.crewsync.laptop.set(c), c);
const goto = async (w, name) => { await btn(w, name).or(w.win.getByRole('button', {name: new RegExp(`^${name}`)})).first().click(); };

await step('quick capture', async () => {
  const state = await a.win.evaluate(() => window.crewsync.capture.state());
  check('The keys are taken', state.isOn, state.error ?? state.keys);
  const small = () => a.app.windows().find(w => w.url().includes('#capture'));
  // Only pressed when CrewSync has them, so no other program gets them.
  if (state.isOn) execFileSync('powershell', ['-NoProfile', '-Command', "(New-Object -ComObject WScript.Shell).SendKeys('^%c')"]);
  check('The keys open the small window from anywhere', await until(small, 6000));
  if (!small()) await a.win.evaluate(() => window.crewsync.capture.open());
  let c = await until(small);
  c.setDefaultTimeout(9000);
  const b2 = name => c.getByRole('button', {name, exact: true});
  await c.getByRole('textbox', {name: "What's on your mind?"}).fill('Make the header smaller');
  await shot('capture', c);
  await c.keyboard.press('Control+Enter').catch(() => {});
  check('The thought is in the room chat', await until(async () => (await r.state()).chat?.some(m => m.text === 'Make the header smaller')));
  check('The small window closes itself', await until(() => !small(), 6000));

  await a.win.evaluate(() => window.crewsync.capture.open());
  c = await until(small);
  c.setDefaultTimeout(9000);
  await b2('Add my screen').click();
  const size = await until(() => c.evaluate(() => document.querySelector('img')?.naturalWidth || 0), 9000);
  check('A picture of the screen is taken on the click', size > 600, String(size));
  await b2('Leave the picture out').click();
  // From here a plain blue picture, so this person's own screen goes nowhere.
  await a.app.evaluate(({desktopCapturer, nativeImage}) => {
    const n = 800 * 500 * 4, px = Buffer.alloc(n);
    for (let i = 0; i < n; i += 4) px.set([200, 120, 40, 255], i);
    desktopCapturer.getSources = async () => [{display_id: '', thumbnail: nativeImage.createFromBitmap(px, {width: 800, height: 500})}];
  });
  await b2('Add my screen').click();
  await c.locator('img').waitFor();
  await c.getByRole('textbox', {name: "What's on your mind?"}).fill('Fix this colour\nIt is too blue');
  await c.getByRole('combobox', {name: 'Where'}).click();
  await c.getByRole('option', {name: /Board/}).click();
  await shot('capture-picture', c);
  await b2('Send').click();
  check('It is a task on the board', await until(async () => (await r.state()).board?.some(t => t.title === 'Fix this colour' && /too blue/.test(t.detail) && /picture is in the chat/.test(t.detail))));
  await goto(b, 'Room');
  await goto(b, 'Chat');
  check('A friend gets the picture', await until(() => b.win.evaluate(() => [...document.images].some(i => i.naturalWidth === 800)), 15000));

  await a.win.evaluate(() => window.crewsync.capture.open());
  c = await until(small);
  await c.getByRole('textbox', {name: "What's on your mind?"}).fill('the key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD');
  check('Something secret can not be sent', await until(() => b2('Send').isDisabled(), 4000));
  await c.keyboard.press('Escape').catch(() => {}); // the window goes away under it
  check('Escape closes it', await until(() => !small(), 5000));
  await set(a, {quickCapture: false});
  await wait(500);
  check('Off gives the keys back', !(await a.win.evaluate(() => window.crewsync.capture.state())).isOn);
  await a.win.evaluate(() => window.crewsync.capture.open());
  await wait(800);
  check('Off means no window', !small());
});
await finish(a, b);
