// My own list, changes in plain words with "Explain it to me", and one search box for everything.
import {execFileSync} from 'node:child_process';
import {writeFileSync, mkdirSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, roomOf, standIn, tool, typed, until, wait} from './_g2-common.mjs';
const A = 'ana3', B = 'ben3';
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/more-${name}.png`}); };
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const claude = standIn();
makeApp(A, 5395); makeApp(B, 5396);
mkdirSync(`${P(A)}/src`, {recursive: true});
writeFileSync(`${P(A)}/src/prices.js`, 'export const list = [];\n// Prices are in rupees\nexport const tax = 0.18;\n');
writeFileSync(`${P(A)}/.gitignore`, 'secret-notes.txt\n');
writeFileSync(`${P(A)}/secret-notes.txt`, 'rupees hidden\n');
writeFileSync(`${P(A)}/.env`, 'RUPEES=hidden\n');
const git = (...a) => execFileSync('git', ['-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', ...a], {cwd: P(A), stdio: 'ignore'});
git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'Show prices in rupees');
const ana = await open(A, claude), ben = await open(B, claude);
for (const w of [ana, ben]) { w.win.setDefaultTimeout(9000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840)); }
await createRoom(ana, 'Ana');
await join(ben, 'Ben', await invite(ana));
const r = roomOf(A);
const set = (w, c) => w.win.evaluate(x => window.crewsync.laptop.set(x), c);
const go = async (w, tab, page) => { await btn(w, tab).or(w.win.getByRole('tab', {name: tab})).first().click(); await w.win.getByRole('radio', {name: page}).click(); };

// ---- my list ----
await go(ana, 'Teamwork', 'My list');
const add = async t => { await ana.win.getByRole('textbox', {name: 'Add to my list'}).fill(t); await ana.win.keyboard.press('Enter'); };
await add('Buy a domain name'); await add('Make the logo rounder'); await add('password: hunter2secret99');
check('The list keeps what I write', await sees(ana, 'Make the logo rounder'));
await ana.win.getByRole('checkbox', {name: 'Buy a domain name'}).click();
await btn(ana, 'Put "Make the logo rounder" on the board').click();
check('One click puts an item on the board', await until(async () => (await r.state()).board?.some(t => t.title === 'Make the logo rounder')));
await btn(ana, 'Put "password: hunter2secret99" on the board').click();
check('A password is not put there', await sees(ana, /Not shared: that looks like/) && !JSON.stringify(await r.state()).includes('hunter2'));
check('Nobody else gets the list', !JSON.stringify(await r.state()).includes('domain name'));
await shot(ana, 'list');
await ana.win.reload(); await sees(ana, 'Connected');
await go(ana, 'Teamwork', 'My list');
check('It is still there after a restart, ticked', await ana.win.getByRole('checkbox', {name: 'Buy a domain name'}).isChecked());

// ---- what changed ----
check('An AI can tell a change', /Shared with the room/.test(await tool(B, 'explain_change', {what: 'The start page now shows how many days each trip takes.', files: ['public/index.html']})));
await go(ana, 'Explore', 'What changed');
check("Ana reads Ben's change in plain words", await sees(ana, 'The start page now shows how many days each trip takes.'));
check('and what is saved in Git', await sees(ana, 'Show prices in rupees'));
await ana.win.getByRole('combobox', {name: 'Explain things to me'}).click();
await ana.win.getByRole('option', {name: 'I know a little'}).click();
await shot(ana, 'changes');
await ana.win.getByRole('button', {name: /^Explain to me: The start page/}).click();
check('Her own AI is asked to teach it at her level', await until(() => /(START|LINE) .*Teach me a change Ben made.*I know a little about code.*Do not change any files/.test(typed(A)), 25000));
await ana.win.getByRole('button', {name: /^Explain to me: Show prices/}).click();
check('A commit too, with its files', await until(() => /LINE .*saved in Git.*src\/prices\.js/.test(typed(A)), 15000));
check('It never went to the room', !JSON.stringify(await r.state()).includes('Teach me'));
check('A key in a change is refused', /key|password|secret/i.test(await tool(B, 'explain_change', {what: 'The new key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'})) && !JSON.stringify(await r.state()).includes('sk-ant'));

// ---- search ----
const find = async q => { await btn(ana, 'Search the room').click(); await ana.win.getByRole('dialog').getByRole('textbox', {name: 'Search'}).fill(q); await wait(1200); };
await find('rupees');
const dialog = ana.win.getByRole('dialog');
check('Search looks inside files', await dialog.getByText('// Prices are in rupees').isVisible() && await dialog.getByText('File · src/prices.js, line 2').isVisible());
check('Never in .env or ignored files', !(await dialog.getByText(/hidden/i).count()));
await shot(ana, 'search');
await dialog.getByText('// Prices are in rupees').click();
check('A click opens the file at that line', await until(async () => (await ana.win.locator('.cm-activeLine').first().innerText()) === '// Prices are in rupees'));
await shot(ana, 'line');
await find('days each trip');
check('It finds changes', await dialog.getByText(/^What changed · Ben/).isVisible());
await ana.win.keyboard.press('Escape');
await find('domain');
check('and my own list', await dialog.getByText(/^My list/).isVisible());
await dialog.getByText('Buy a domain name').click();
check('A click goes there', await until(() => ana.win.getByRole('textbox', {name: 'Add to my list'}).isVisible()));
await set(ana, {searchFiles: false, todo: false, told: false, teachMe: false});
await find('rupees');
check('Switched off, files are not searched', !(await dialog.getByText('File · src/prices.js, line 2').count()));
await ana.win.keyboard.press('Escape');
check('and the list and the page are gone', !(await ana.win.getByRole('radio', {name: 'My list'}).count()));
await btn(ana, 'Explore').or(ana.win.getByRole('tab', {name: 'Explore'})).first().click();
check('What changed is gone too', !(await ana.win.getByRole('radio', {name: 'What changed'}).count()));
await finish(ana, ben);
