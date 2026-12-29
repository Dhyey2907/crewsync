// Calls and window sharing (with a pretend microphone), the drawing board, the image shelf, phone and tablet side by
// side, and the look check. PUBLIC=1 also makes a real public link for a harmless test page, and takes it down.
import {existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {_electron as electron} from 'playwright-core';
import {btn, check, createRoom, EV, finish, inPage, invite, join, makeApp, P, ROOT, roomOf, id, standIn, toAi, tool, typed, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/extras-${name}.png`}); };
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const claude = standIn();
const openLoud = async who => {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: [`--user-data-dir=${ROOT}/test-folders/${who}/profile`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '.'], cwd: `${ROOT}/apps/desktop`,
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_NO_OPEN: '1', ...claude}});
  const win = await app.firstWindow();
  return {who, app, win};
};
makeApp('ana', 5391); makeApp('ben', 5392);
const root = P('ana');
writeFileSync(`${root}/public/trips.html`, '<!doctype html><title>Trips</title><nav><a href="/">Home</a></nav><h1>Trips</h1><div style="width:1500px;background:#eee">A very wide table</div><img src="/gone.png" alt="map">');
const index = readFileSync(`${root}/public/index.html`, 'utf8');
writeFileSync(`${root}/public/index.html`, index.replace('</body>', '<a href="/trips.html">Trips</a> <a href="/logout">Log out</a></body>'));

const ana = await openLoud('ana'), ben = await openLoud('ben');
for (const w of [ana, ben]) { w.win.setDefaultTimeout(9000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840)); }
await createRoom(ana, 'Ana');
await join(ben, 'Ben', await invite(ana));
const r = roomOf('ana');

// ---- call ----
check('Nobody is in a call by itself', !(await ana.win.getByText(/in a call/i).count()));
await btn(ana, 'Start a call').click();
check('Ana is in, alone', await sees(ana, 'In a call: only you so far'));
check('Ben sees it and is not put in', await sees(ben, 'Ana is in a call'));
await btn(ben, 'Join call').click();
check('Ben is in', await sees(ben, 'In a call: Ana'));
const flows = w => w.win.evaluate(async () => {
  const a = document.querySelector('audio');
  if (!a?.srcObject) return false;
  const c = new AudioContext(), n = c.createAnalyser(), d = new Float32Array(2048);
  c.createMediaStreamSource(a.srcObject).connect(n);
  let top = 0;
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 60)); n.getFloatTimeDomainData(d); top = Math.max(top, ...d.map(Math.abs)); }
  await c.close();
  return top > 0.01;
});
await until(async () => !(await ben.win.getByText('Connecting…').count()) && (await ben.win.locator('audio').count()) > 0, 20000);
check("Ben really hears Ana's sound", await flows(ben));
check('and Ana hears Ben', await flows(ana));
await btn(ana, 'Mute').click();
await wait(800);
check('Muted: Ben hears nothing', (await flows(ben)) === false);
await btn(ana, 'Unmute').click();
await btn(ana, 'Show a window…').click();
await ana.win.getByRole('button', {name: /^Show .*/}).filter({has: ana.win.locator('img')}).first().waitFor({timeout: 20000});
await ana.win.getByRole('button', {name: /^Show (Entire screen|Screen 1)/i}).first().click();
check('Ana is told that a window is shown', await sees(ana, 'Everyone in the call sees the window you picked.', 15000));
check('Ben gets the moving picture', await until(() => ben.win.locator('video').first().evaluate(v => v.videoWidth > 100 && v.currentTime > 0.3), 20000));
await btn(ana, 'Stop showing').click();
check('It ends for Ben when Ana stops', await until(async () => (await ben.win.locator('video').count()) === 0));
check('The room itself keeps nothing about the call', !/sdp|candidate|"call"/.test(JSON.stringify(await r.state())));
await btn(ben, 'Leave call').click();
check('Ana sees that Ben left', await sees(ana, 'In a call: only you so far'));
await btn(ana, 'Leave call').click();
check('and nothing is left of it', await until(async () => !(await ben.win.getByText(/in a call/i).count()) && !(await ana.win.locator('audio').count())));

// ---- drawing ----
await btn(ana, 'Drawing').click(); await btn(ben, 'Drawing').click();
const sheet = ana.win.getByRole('img', {name: /Drawing board/});
const drag = async (x1, y1, x2, y2) => { const b = await sheet.boundingBox(); await ana.win.mouse.move(b.x + x1, b.y + y1); await ana.win.mouse.down(); await ana.win.mouse.move(b.x + (x1 + x2) / 2, b.y + y2, {steps: 6}); await ana.win.mouse.move(b.x + x2, b.y + y2, {steps: 6}); await ana.win.mouse.up(); await wait(300); };
await drag(60, 60, 260, 160);
await ana.win.getByRole('radio', {name: 'Box'}).click();
await drag(300, 60, 460, 200);
await ana.win.getByRole('radio', {name: 'Words'}).click();
await ana.win.getByRole('textbox', {name: 'Words to place'}).fill('Map goes here');
const b = await sheet.boundingBox();
await ana.win.mouse.click(b.x + 310, b.y + 120);
check('Ben sees the drawing', await sees(ben, 'Map goes here') && await ben.win.getByRole('img', {name: 'Drawing board with 3 parts'}).isVisible());
await shot(ben, 'drawing');
check("Each laptop has a picture for its AI", await until(() => ['ana', 'ben'].every(w => existsSync(`${priv(P(w))}/drawing.png`) && statSync(`${priv(P(w))}/drawing.png`).size > 3000)));
const drawn = await tool('ben', 'see_drawing', {});
check("Ben's AI can look at it", drawn.includes('[image]') && drawn.includes('Map goes here'));
await btn(ana, 'Undo mine').click();
check('Undo takes back the last one', await until(async () => await ben.win.getByRole('img', {name: 'Drawing board with 2 parts'}).isVisible()));

// ---- shelf ----
await btn(ana, 'Teamwork').click();
await ana.win.getByRole('radio', {name: 'Images'}).click();
await ana.win.locator('input[type=file][aria-label="Image file"]').setInputFiles({name: 'Trip logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="28" fill="#7c6cf0"/></svg>')});
await btn(ana, 'Put it on the shelf').click();
check('The logo is on the shelf', await until(async () => await ana.win.getByRole('img', {name: 'Trip logo'}).isVisible()));
const kept = () => { const d = `${priv(P('ben'))}/shelf`; return existsSync(d) ? readdirSync(d).filter(f => f.startsWith('trip-logo')) : []; };
check("It arrives on Ben's laptop by itself", await until(() => kept().length === 1, 15000), kept().join());
const listed = await tool('ben', 'image_shelf', {name: 'trip logo'});
check("Ben's AI can see and use it", listed.includes('[image]') && listed.includes('shelf/trip-logo'));
await shot(ana, 'shelf');
await btn(ana, 'Remove Trip logo').click();
check('Removed: gone from both', await until(() => kept().length === 0));

// ---- devices ----
await toAi(ana);
await btn(ana, 'Browser').click();
await btn(ana, 'Start project').click();
await until(async () => (await inPage(ana, 'document.title')) === 'Trip planner', 30000);
const more = async name => { await btn(ana, 'More').click(); await ana.win.getByRole('menuitem', {name}).click(); };
await more('Phone and tablet side by side');
check('Phone and tablet stand side by side', await until(async () => (await inPage(ana, '[...document.querySelectorAll("iframe")].map(f => f.contentWindow.innerWidth).join()')) === '390,820', 15000));
check('with the same app in both', (await inPage(ana, '[...document.querySelectorAll("iframe")].every(f => f.contentDocument.title === "Trip planner")')) === true);
await shot(ana, 'devices');
await more('Back to one screen');
check('and back', await until(async () => (await inPage(ana, 'document.title')) === 'Trip planner' && (await inPage(ana, 'document.querySelectorAll("iframe").length')) === 0));

// ---- look check ----
await btn(ana, 'Start Claude Code').click();
await until(() => /START/.test(typed('ana')));
await wait(1200);
await more('Look check with my AI');
check('The look check ends', await sees(ana, /^Looked at 3 pages and noticed/, 60000));
const asked = () => typed('ana');
await until(() => /Look check/.test(asked()));
check('The wide table and the missing picture are found', /wider than the screen/.test(asked()) && /(picture is missing|404 for)[^\n]*gone\.png/.test(asked()));
check('It did not log out', !/logout/.test(asked()));
const look = readdirSync(`${priv(root)}/look`).filter(f => f.endsWith('.jpg'));
check('The AI has a picture of each page on both screens', look.length === 6 && look.every(f => statSync(`${priv(root)}/look/${f}`).size > 2000), look.join());

// ---- public link ----
await more('Public link…');
check('It says who can open it before anything is made', await sees(ana, /Anyone who has the address/));
if (process.env.PUBLIC) {
  await btn(ana, 'Make the link').click();
  const link = ana.win.getByText(/^https:\/\/\S+$/).first();
  check('A public address comes up', await link.waitFor({timeout: 45000}).then(() => true, () => false));
  const url = await link.innerText().catch(() => '');
  const get = p => fetch(url + p, {headers: {accept: 'text/html'}}).then(async x => ({status: x.status, text: await x.text()}), e => ({status: 0, text: String(e)}));
  if (url) {
    check('The app opens through it from outside', await until(async () => /Trip planner/.test((await get('/')).text), 20000));
    check('Hidden files do not', (await get('/.env')).status === 403);
    await shot(ana, 'public-link');
    await ana.win.getByRole('dialog').getByRole('button', {name: 'Stop the link', exact: true}).click();
    await wait(1500);
    check('Stopped: the address is dead', !/Trip planner/.test((await get('/')).text));
  }
}
await finish(ana, ben);
