// "Tell me when", and the line for small fixes. Has folders of its own, so it can run next to more-plans.
import {writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, roomOf, id, standIn, tool, typed, until, wait} from './_g2-common.mjs';
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/more-${name}.png`}); };
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const claude = standIn();
makeApp('ana2', 5393); makeApp('ben2', 5394);
const ana = await open('ana2', claude), ben = await open('ben2', claude);
for (const w of [ana, ben]) { w.win.setDefaultTimeout(9000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840)); }
await createRoom(ana, 'Ana');
await join(ben, 'Ben', await invite(ana));
const r = roomOf('ana2'), rb = roomOf('ben2');
const set = (w, c) => w.win.evaluate(x => window.crewsync.laptop.set(x), c);
const go = async (w, page) => { await btn(w, 'Teamwork').or(w.win.getByRole('tab', {name: 'Teamwork'})).first().click(); await w.win.getByRole('radio', {name: page}).click(); };

// ---- tell me when ----
await rb.post({type: 'board_add', title: 'Login page by Ben', kind: 'task'});
await until(async () => (await r.state()).board?.length);
check('The AI can wait for a task', /waits until "Login page by Ben" is done/.test(await tool('ana2', 'watch_for', {task: 'login page', then: 'connect the header to it'})));
await go(ana, 'Tell me when');
check('It shows what is waited for', await sees(ana, 'Until "Login page by Ben" is done'));
const task = (await r.state()).board[0].id;
await rb.post({type: 'board_take', id: task});
await wait(800);
check('Taking it is not enough', !/connect the header to it/.test(typed('ana2')));
await rb.post({type: 'board_done', id: task});
check('Done: the AI carries on by itself', await until(() => /(START|LINE) .*["']Login page by Ben["'] is done\. You can go on now with: connect the header to it/.test(typed('ana2')), 15000));
check('and it is off the list', await until(async () => !(await ana.win.getByText('Until "Login page by Ben" is done').count())));
await rb.post({type: 'claim', paths: ['public/style.css'], reason: 'colours', minutes: 5});
await until(async () => (await r.state()).claims.some(c => c.path === 'public/style.css'));
await ana.win.getByRole('combobox', {name: 'Tell me when'}).click();
await ana.win.getByRole('option', {name: 'A file is free'}).click();
await ana.win.getByRole('combobox', {name: 'Which file'}).click();
await ana.win.getByRole('option', {name: 'public/style.css'}).click();
await ana.win.getByLabel('Then my AI does this (optional)').fill('make the buttons round');
await btn(ana, 'Wait for it').click();
check('Ana waits for a file herself', await sees(ana, 'Until public/style.css is free'));
await shot(ana, 'waiting');
await rb.post({type: 'release', paths: ['public/style.css']});
check('Free: her AI goes on', await until(() => /LINE .*public\/style\.css is free.*make the buttons round/.test(typed('ana2')), 15000));
// The work it was for is over before the file is free: nothing is typed any more.
await r.post({type: 'board_add', title: 'Round buttons', kind: 'task'});
const mine = await until(async () => (await r.state()).board.find(t => t.title === 'Round buttons')?.id);
await r.post({type: 'board_take', id: mine});
await rb.post({type: 'claim', paths: ['public/old.css'], reason: 'colours', minutes: 5});
await until(async () => (await r.state()).claims.some(c => c.path === 'public/old.css'));
await wait(800);
await tool('ana2', 'watch_for', {file: 'public/old.css', then: 'finish the old buttons'});
check('Her AI waits for another file', await sees(ana, 'Until public/old.css is free'));
await r.post({type: 'board_done', id: mine});
check('Its task is finished: off the list', await until(async () => !(await ana.win.getByText('Until public/old.css is free').count())));
await rb.post({type: 'release', paths: ['public/old.css']});
await wait(2500);
check('and nothing about it is typed', !/finish the old buttons/.test(typed('ana2')));
await set(ana, {watching: false});
check('Switched off, the page is gone', await until(async () => !(await ana.win.getByRole('radio', {name: 'Tell me when'}).count())));
check('and the AI is told so', /switched waiting off/.test(await tool('ana2', 'watch_for', {person: 'Ben', then: 'say hello'})));

// ---- small fixes ----
for (const w of [ana, ben]) await btn(w, 'Board').or(w.win.getByRole('tab', {name: /^Board/})).first().click();
await ana.win.getByRole('textbox', {name: 'Small fix'}).fill('Fix the typo in the heading');
await ana.win.keyboard.press('Enter');
check('A small fix is one line and Enter', await sees(ben, 'Fix the typo in the heading'));
await wait(1500);
check('Nobody takes it by itself unless they said so', (await r.state()).board.find(t => t.small)?.status === 'todo');
await rb.post({type: 'board_add', title: 'A big job', kind: 'task'});
await ben.win.getByRole('switch', {name: 'My AI takes small fixes'}).click();
check("Ben's free AI takes it", await until(() => /(START|LINE) .*Fix the typo in the heading/.test(typed('ben2')), 25000));
await shot(ben, 'small');
await rb.post({type: 'board_done', id: (await r.state()).board.find(t => t.small).id});
await wait(7000);
check('and leaves the big job alone', (await r.state()).board.find(t => t.title === 'A big job').status === 'todo' && !/A big job/.test(typed('ben2')));
await set(ana, {smallLane: false});
check('Switched off, the line is gone', await until(async () => !(await ana.win.getByRole('textbox', {name: 'Small fix'}).count())));
await finish(ana, ben);
