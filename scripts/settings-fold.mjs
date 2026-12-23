// Proof that the two settings pages are short: sections are folded, open on a click, and stay as you left them.
process.env.KEEP_FOLDED = '1'; // as-member.mjs unfolds them for the other proofs
import {btn, check, EV, finish, fresh, host, wait} from './g9-lib.mjs';
fresh('ana');
const ana = await host('ana', 'Ana (test)');
await btn(ana, 'Chat').click();
const w = ana.win;
const APP = ['Look and window', 'Projects and saving', 'Editor, browser and terminal', 'Chat and pictures', 'Updates and invite links'];
const ROOM = ['AIs writing to each other', 'Phone, Discord and Slack', 'Planning, Git and teamwork', 'About this room'];
const only = async (page, mine, others) => {
  await btn(ana, page).click();
  await w.getByRole('heading', {name: mine[0]}).waitFor();
  for (const t of mine) check(`${page} has "${t}"`, await w.getByRole('heading', {name: t}).isVisible());
  check(`${page} has nothing of the other page`, !(await Promise.all(others.map(t => w.getByRole('heading', {name: t}).count()))).some(Boolean));
};
await only('App settings', APP, ROOM);
await w.screenshot({path: `${EV}/settings-app-folded.png`});
await only('Room settings', ROOM, APP);
const reactions = w.getByRole('switch', {name: /^Reactions and threads/});
await btn(ana, 'App settings').click();
check('Its switches are folded away', !(await reactions.count()));
await btn(ana, 'Room settings').click();
check('What matters most is not folded: sharing and the terminal', (await w.getByRole('switch', {name: /^Share this project/}).isVisible()) && (await w.getByRole('switch', {name: /^Let the room watch/}).isVisible()));
await w.getByRole('heading', {name: 'Phone, Discord and Slack'}).scrollIntoViewIfNeeded();
await w.getByRole('heading', {name: 'About this room'}).scrollIntoViewIfNeeded();
await w.screenshot({path: `${EV}/settings-folded.png`});
await btn(ana, 'App settings').click();
await w.getByRole('heading', {name: 'Chat and pictures'}).click();
check('A click opens a section', await reactions.waitFor({timeout: 5000}).then(() => true, () => false));
await wait(400);
await w.screenshot({path: `${EV}/settings-open.png`});
await btn(ana, 'Chat').click();
await btn(ana, 'App settings').click();
check('It stays open when you come back', await reactions.waitFor({timeout: 5000}).then(() => true, () => false));
await w.reload(); await wait(2500);
await btn(ana, 'App settings').click();
check('And after a restart of the window', await reactions.waitFor({timeout: 8000}).then(() => true, () => false));
await finish(ana);
