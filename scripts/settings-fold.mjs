// Proof that "Sharing and settings" is short: sections are folded, open on a click, and stay as you left them.
process.env.KEEP_FOLDED = '1'; // as-member.mjs unfolds them for the other proofs
import {btn, check, EV, finish, fresh, host, wait} from './g9-lib.mjs';
fresh('ana');
const ana = await host('ana', 'Ana (test)');
await btn(ana, 'Chat').click();
await btn(ana, 'Sharing').click();
const w = ana.win;
const titles = ['Phone, Discord and Slack', 'Chat and pictures', 'Planning, Git and teamwork', 'Editor, browser and terminal', 'This laptop', 'About this room'];
for (const t of titles) check(`"${t}" is there`, await w.getByRole('heading', {name: t}).isVisible());
const reactions = w.getByRole('switch', {name: /^Reactions and threads/});
check('Its switches are folded away', !(await reactions.count()));
check('What matters most is not folded: sharing and the terminal', (await w.getByRole('switch', {name: /^Share this project/}).isVisible()) && (await w.getByRole('switch', {name: /^Let the room watch/}).isVisible()));
await w.getByRole('heading', {name: 'Phone, Discord and Slack'}).scrollIntoViewIfNeeded();
await w.getByRole('heading', {name: 'About this room'}).scrollIntoViewIfNeeded();
await w.screenshot({path: `${EV}/settings-folded.png`});
await w.getByRole('heading', {name: 'Chat and pictures'}).click();
check('A click opens a section', await reactions.waitFor({timeout: 5000}).then(() => true, () => false));
await wait(400);
await w.screenshot({path: `${EV}/settings-open.png`});
await btn(ana, 'Chat').click();
await btn(ana, 'Sharing').click();
check('It stays open when you come back', await reactions.waitFor({timeout: 5000}).then(() => true, () => false));
await w.reload(); await wait(2500);
await btn(ana, 'Sharing').click();
check('And after a restart of the window', await reactions.waitFor({timeout: 8000}).then(() => true, () => false));
await finish(ana);
