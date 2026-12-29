// Proof for "point and change": two real windows; with AI=1 the last step uses real Claude Code.
import {existsSync, readFileSync} from 'node:fs';
import {btn, check, clickInPage, createRoom, finish, inPage, invite, join, makeApp, open, P, pageUrl, roomOf, shoot, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const AI = process.env.AI === '1';
makeApp('g2-ana', 5422);
makeApp('g2-ben', 5423);
const ana = await open('g2-ana', AI ? {CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'} : {});
await createRoom(ana, 'Ana (test)');
const ben = await open('g2-ben');
await join(ben, 'Ben (test)', await invite(ana));
const room = roomOf('g2-ana');

await btn(ana, 'Browser').click();
await btn(ana, 'Start project').click();
check('the preview starts the app and the Browser tab shows it', await until(async () => (await inPage(ana, 'document.title')) === 'Trip planner', 30000), await pageUrl(ana));
const address = ana.win.getByRole('textbox', {name: 'Address'});
await address.fill('https://example.com');
await address.press('Enter');
check('an address outside this laptop is refused', await ana.win.getByText('Only addresses on this laptop open here').waitFor({timeout: 5000}).then(() => true, () => false));
await clickInPage(ana, 'a[href^="https://example.com"]');
await wait(800);
check('a link that leaves the app is not followed', /localhost:5422/.test(await pageUrl(ana)));
check('the page has no way into CrewSync', await inPage(ana, 'typeof window.crewsync === "undefined" && typeof require === "undefined" && typeof process === "undefined"'));

await btn(ana, 'Pick').click();
await wait(500);
await clickInPage(ana, 'h1');
await ana.win.getByRole('textbox', {name: 'What to change at 1'}).waitFor({timeout: 10000});
await wait(500);
await clickInPage(ana, 'form button');
await ana.win.getByRole('textbox', {name: 'What to change at 2'}).waitFor({timeout: 10000});
await wait(500);
await clickInPage(ana, 'a[href="/about"]');
await ana.win.getByRole('textbox', {name: 'What to change at 3'}).waitFor({timeout: 10000});
check('three places are marked, and the clicks did not reach the page', /5422\/$/.test(await pageUrl(ana)));
const send1 = ana.win.getByRole('button', {name: /^Send .* to my AI$/});
check('nothing can be sent before you say what to change', await send1.isDisabled());
await ana.win.getByRole('textbox', {name: 'What to change at 1'}).fill('Fix the typo: it should say "Trip planner"');
await ana.win.getByRole('textbox', {name: 'What to change at 2'}).fill('Make this button green');
await ana.win.getByRole('textbox', {name: 'What to change at 3'}).fill('Call this link "About us"');
await shoot(ana, 'g2-pick');
const marks = await ana.app.evaluate(({}, dir) => process.getBuiltinModule('node:fs').readdirSync(dir), `${priv(P('g2-ana'))}/marks`);
check('each mark has a cropped screenshot and a details file', marks.filter(f => f.endsWith('.png')).length === 3 && marks.filter(f => f.endsWith('.md')).length === 3);

// A menu opened over the page must stay visible.
await btn(ana, 'Hand to…').click();
await wait(700);
await shoot(ana, 'g2-menu');

// Only mark 2 goes to Ben, mark 3 to the board.
await ana.win.keyboard.press('Escape');
const tick = n => ana.win.getByRole('checkbox', {name: new RegExp(`^${n}\\. `)});
await tick(1).uncheck({force: true});
await tick(3).uncheck({force: true});
await btn(ana, 'Hand to…').click();
await ana.win.getByRole('menuitem', {name: 'Ben (test)'}).click();
const h = await until(async () => (await room.state()).handoffs.find(x => /Make this button green/.test(x.next)));
check('a mark handed to Ben tells him what and where', h && /<button> with text 'Add trip'/.test(h.next) && /selector/.test(h.next), h?.task);
check('Ben sees it as a handoff', await ben.win.getByText(/In the app: Make this button green/).first().waitFor({timeout: 10000}).then(() => true, () => false));
await tick(2).check({force: true}); // the link is now number 2
await btn(ana, 'Put on the board').click();
check('a mark put on the board is a task', await until(async () => (await room.state()).board.some(t => /About us/.test(t.title) && /<a>/.test(t.detail))));
check('what was sent leaves the list, the rest stays', (await ana.win.getByRole('textbox', {name: /^What to change at/}).count()) === 1);

if (AI) {
  await tick(1).check({force: true});
  await send1.click();
  const term = () => ana.win.locator('.xterm-rows').first().innerText().catch(() => '');
  const page = `${P('g2-ana')}/public/index.html`;
  const t0 = Date.now();
  const done = await until(async () => {
    if (/Yes, I trust this folder/.test(await term())) {
      await ana.win.locator('.xterm').first().click();
      await ana.win.keyboard.press('ArrowDown');
      await ana.win.keyboard.press('Enter');
      await wait(3000);
    }
    return /<h1>Trip planner<\/h1>/.test(readFileSync(page, 'utf8'));
  }, 240000);
  check('Claude found the heading and changed the file', done, `${Math.round((Date.now() - t0) / 1000)} s`);
  await wait(4000);
  await btn(ana, 'Reload').click();
  check('the page shows the new heading after a reload', await until(async () => (await inPage(ana, 'document.querySelector("h1").textContent')) === 'Trip planner'));
  await shoot(ana, 'g2-ai-changed');
}

// Switching the feature off takes the tab and the page away.
await btn(ana, 'App settings').click();
await ana.win.getByRole('switch', {name: 'Browser tab'}).click();
check('switched off: no Browser tab, no page', (await until(async () => (await btn(ana, 'Browser').count()) === 0)) && (await pageUrl(ana)) === null);
await finish(ana, ben);
