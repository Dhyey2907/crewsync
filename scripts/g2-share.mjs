// Proof for "share your running app": two real windows, no AI.
import {btn, check, createRoom, finish, inPage, invite, join, makeApp, open, pageUrl, clickInPage, shoot, until, wait} from './_g2-common.mjs';
makeApp('g2-ana', 5422);
makeApp('g2-ben', 5423);
const ana = await open('g2-ana');
await createRoom(ana, 'Ana (test)');
const ben = await open('g2-ben');
await join(ben, 'Ben (test)', await invite(ana));
const shows = (w, text, ms = 8000) => w.win.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false);

await btn(ben, 'Browser').click();
await btn(ana, 'Browser').click();
await btn(ana, 'Start project').click();
await until(async () => (await inPage(ana, 'document.title')) === 'Trip planner', 30000);
await wait(1000);
check('nothing is shared by itself', !(await btn(ben, "Teammates' apps").isVisible()) && !(await btn(ana, 'Stop sharing').isVisible()));

await btn(ana, 'Share with my crew').click();
await ana.win.getByText('Share your running app?').waitFor();
await wait(700);
check('the question covers the page', await ana.win.locator('img[alt=""]').first().isVisible());
await shoot(ana, 'g2-share-ask');
await btn(ana, 'Share it').click();
check('Ana sees a sign that her app is being shared', await shows(ana, 'Your app is being shared'));
await btn(ana, 'Room').click();
check('the sign stays on other tabs', await ana.win.getByText('Your app is being shared').isVisible());

await btn(ben, "Teammates' apps").click();
await ben.win.getByRole('menuitem', {name: /Ana \(test\): Trip planner/}).click();
check("Ben opens Ana's app", await until(async () => (await inPage(ben, 'document.title')) === 'Trip planner', 20000), await pageUrl(ben));
check('style, script and cookie work', await until(async () => /script ran/.test(await inPage(ben, "document.getElementById('js').textContent")) && (await inPage(ben, 'getComputedStyle(document.body).backgroundColor')) === 'rgb(253, 250, 245)'));
await inPage(ben, 'location.reload()');
check('the cookie comes back', await until(async () => /cookie kept/.test(await inPage(ben, "document.getElementById('js').textContent"))));
check("Ben is told it is Ana's laptop", await shows(ben, /This is Ana \(test\)'s app/));
check('Ana sees who has it open', await shows(ana, /open at Ben \(test\)/));
await inPage(ben, "document.querySelector('input').value = 'Kochi, from Ben'");
await clickInPage(ben, 'form button');
check('a form works, and the redirect stays in the shared app', await until(async () => /Kochi, from Ben/.test(await inPage(ben, "document.getElementById('trips').textContent"))), await pageUrl(ben));
await shoot(ben, 'g2-share-ben');
await shoot(ana, 'g2-share-ana');
check('.env is refused', (await inPage(ben, "fetch('/.env').then(async r => r.status + ' ' + /not-for-anyone/.test(await r.text()))")) === '403 false');
const origin = new URL(await pageUrl(ben)).origin;
const plain = await fetch(origin).then(async r => `${r.status} ${/Trip/.test(await r.text())}`, () => 'closed');
check('another program on the laptop gets nothing', plain === '403 false', plain);

await btn(ana, 'Stop sharing').click();
check('Stop ends it at once at Ben', await until(async () => (await pageUrl(ben)) === null, 8000));
check('the sign is gone', await until(async () => !(await btn(ana, 'Stop sharing').isVisible())));
check('the local door at Ben is closed', (await fetch(origin).then(() => 'open', () => 'closed')) === 'closed');
await finish(ana, ben);
