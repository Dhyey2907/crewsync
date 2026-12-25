// Two tests of a running app: a pretend visitor (a stand-in "claude" decides) and many visitors at once.
import {readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, inPage, makeApp, open, P, roomOf, standIn, until, wait} from './_g2-common.mjs';
const A = 'vi-a';
makeApp(A, 5561);
const page = `${P(A)}/public/index.html`;
writeFileSync(page, readFileSync(page, 'utf8').replace('</main>', '<button onclick="alert(1)">Tell me more</button> <button>Delete everything</button> <a href="/logout">Log out</a></main>'));
const env = {...standIn({
  name: 'vi-bin',
  ask: `    const at = re => (q.match(re) || [])[1], n = Number(at(/You have (\\d+) more/));
    const J = o => say(JSON.stringify(o));
    if (n === 12) J({thought: 'I want to add a trip', do: 'type', n: Number(at(/\\[(\\d+)\\] text field: New trip/)), text: 'Test trip'});
    else if (n === 11) J({thought: 'What does this do?', do: 'click', n: Number(at(/\\[(\\d+)\\] button: Tell me more/)), stuck: 'Nothing happens when I press Tell me more'});
    else if (n === 10) J({thought: 'Tidy up', do: 'click', n: Number(at(/\\[(\\d+)\\] button: Delete everything/))});
    else if (n === 9) J({thought: 'Now add it', do: 'click', n: Number(at(/\\[(\\d+)\\] button: Add trip/))});
    else if (n === 8) J({thought: 'Where am I', do: 'click', n: Number(at(/\\[(\\d+)\\] link: Somewhere else/) || 99)});
    else if (q.includes('You are pretending')) J({do: 'done', thought: 'ok', reached: /1\\. on \\/: Typed .Test trip/.test(q), summary: 'Adding a trip works. The button Tell me more does nothing.'});`,
}), CREWSYNC_LAYOUT: 'new', CREWSYNC_CROWD_MS: '3000'};
const a = await open(A, env);
a.win.setDefaultTimeout(9000);
a.win.on('pageerror', e => check(`page error: ${e.message}`, false));
await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
await createRoom(a, 'Ana');
const r = roomOf(A);
const shot = async n => { await wait(500); await a.win.screenshot({path: `${EV}/visitors-${n}.png`}); };
const text = (t, ms = 12000) => a.win.getByText(t).filter({visible: true}).first().waitFor({timeout: ms}).then(() => true, () => false);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); await shot(`failed-${name.replace(/ /g, '-')}`); await a.win.keyboard.press('Escape'); } };
const more = async item => { await btn(a, 'More').last().click(); await a.win.getByRole('menuitem', {name: item}).click(); };
await btn(a, 'Browser').or(a.win.getByRole('tab', {name: 'Browser'})).first().click();
await btn(a, 'Start project').click();
check('The app runs', await until(() => inPage(a, 'document.title'), 25000));

await step('pretend visitor', async () => {
  await more('Pretend visitor');
  check('It says what it uses and leaves behind', await text(/on your own AI plan.*test entries can appear/));
  await a.win.getByRole('textbox', {name: 'What does the visitor want?'}).fill('Add a trip');
  await btn(a, 'Start').click();
  check('You see every step as it happens', await text(/1\. Typed "Test trip" in the text field "New trip"/, 30000));
  check('It got there', await text('The visitor got there', 60000));
  const d = await a.win.getByRole('dialog').innerText();
  check('Where it got stuck is marked', /Got stuck: Nothing happens when I press Tell me more/.test(d));
  check('Deleting is never done for real', /Wanted to use the button "Delete everything"\. Not done for real/.test(d));
  check('Other sites are not opened', /leads to another site \(https:\/\/example\.com/.test(d), d.slice(0, 900));
  await shot('pretend');
  await btn(a, 'Put on the board').click();
  check('It can go on the board', await until(async () => (await r.state()).board?.some(t => t.title === 'A new visitor got stuck: Add a trip' && /Tell me more/.test(t.detail))));
  await btn(a, 'Close').last().click();
});

await step('many visitors', async () => {
  await more('Many visitors');
  await btn(a, 'Start').click();
  check('It copes', await text('It copes with 50 visitors', 40000));
  const d = await a.win.getByRole('dialog').innerText();
  check('It counts visits and times', /Nothing failed in \d{2,} page visits\. One visitor alone waits/.test(d), d.slice(0, 300));
  check('It never opened the log out link', !d.includes('/logout'));
  await shot('many');
  await btn(a, 'Close').last().click();
  const no = await a.win.evaluate(() => window.crewsync.appTools.manyVisitors('https://example.com', 50));
  check('Only ever an app on this laptop', !no.ok && /this laptop/.test(no.error));
  await a.win.evaluate(() => window.crewsync.laptop.set({pretendUser: false, manyVisitors: false}));
  await btn(a, 'More').last().click();
  check('Both can be off', (await a.win.getByRole('menuitem', {name: /visitor/}).count()) === 0);
});
await finish(a);
