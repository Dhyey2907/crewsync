// Unused files, "What if I change this?", and errors from the running app.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, inPage, makeApp, open, P, roomOf, standIn, typed, until, wait} from './_g2-common.mjs';
const A = 'ana4';
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/more-${name}.png`}); };
makeApp(A, 5397);
const root = P(A);
mkdirSync(`${root}/src`, {recursive: true});
for (const [f, t] of Object.entries({
  'src/money.js': 'export const inr = n => n;\n', 'src/card.js': "import {inr} from './money.js';\nexport const card = inr;\n", 'src/shop.js': "import {card} from './card.js';\nexport default card;\n",
  'src/money.test.js': "import {inr} from './money.js';\ninr(1);\n", 'src/OldBanner.js': '// nobody needs this\n', 'public/shop.html': '<script type="module" src="../src/shop.js"></script>',
})) writeFileSync(`${root}/${f}`, t);
writeFileSync(`${root}/public/app.js`, "setTimeout(() => { throw new Error('trips is not ready') }, 300);\nconsole.error('Price missing?', 'Goa');\n");
const ana = await open(A, standIn());
ana.win.setDefaultTimeout(9000); ana.win.on('pageerror', e => check(`page error: ${e.message}`, false));
await ana.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
await createRoom(ana, 'Ana');
const r = roomOf(A);
const set = c => ana.win.evaluate(x => window.crewsync.laptop.set(x), c);
const tab = async t => btn(ana, t).or(ana.win.getByRole('tab', {name: t})).first().click();

// ---- unused ----
await tab('Explore');
await ana.win.getByRole('radio', {name: 'Unused files'}).click();
check('The file nothing mentions is found', await sees(ana, 'src/OldBanner.js'));
check('and only that one', !(await ana.win.getByText('src/card.js').count()) && await sees(ana, /^1 file,/));
await shot(ana, 'unused');
await btn(ana, 'Have my AI check them').click();
check('The AI checks first and deletes nothing', await until(() => /look unused.*src\/OldBanner\.js.*Do not delete/.test(typed(A)), 25000));

// ---- what if ----
await ana.win.getByRole('radio', {name: 'Map'}).click();
await ana.win.getByRole('button', {name: 'src/money.js', exact: true}).click();
await btn(ana, 'What if I change this?').click();
check('It says how far a change reaches', await sees(ana, 'A change here can reach 4 other files.'));
check('straight away and through others', await sees(ana, /^Straight away: .*src\/card\.js/) && await sees(ana, /^Through those: src\/shop\.js, public\/shop\.html/));
check('with the page to look at and the test', await sees(ana, 'Look at afterwards: public/shop.html') && await sees(ana, 'Tests that cover it: src/money.test.js'));
await shot(ana, 'whatif');
await ana.win.getByRole('textbox', {name: 'What would you change? (optional)'}).fill('show paise too');
await btn(ana, 'Ask my AI what could break').click();
check('The AI thinks it through without changing anything', await until(() => /LINE .*changing src\/money\.js like this: show paise too\. Do not change any files yet/.test(typed(A)), 15000));

// ---- errors ----
await tab('Browser');
await btn(ana, 'Start the app').click();
check('Errors of the running app are collected', await sees(ana, '2 errors', 25000));
await inPage(ana, "for (let i = 0; i < 5; i++) console.error('Price missing?', 'Goa')");
await btn(ana, '2 errors').click();
const d = ana.win.getByRole('dialog');
check('with what, where, and how often', await d.getByText('Error: trips is not ready').isVisible() && await until(() => d.getByText(/On \/, from \/app\.js:2, \d times/).or(d.getByText(/6 times|5 times/)).first().isVisible()));
await shot(ana, 'errors');
const row = d.getByRole('button', {name: 'Put on the board'}).first();
await row.click();
const card = await until(async () => (await r.state()).board?.find(t => t.kind === 'bug'));
check('One click makes a bug on the board', !!card && /Page: \//.test(card.detail), card?.title);
check('and it says so', await until(() => d.getByRole('button', {name: 'On the board', exact: true}).first().isVisible()));
await d.getByRole('button', {name: 'Fix with my AI'}).last().click();
check('Or the AI fixes it', await until(() => /LINE .*My running app reports this error.*Find the cause/.test(typed(A)), 15000));
await set({autoBugs: true});
await inPage(ana, "console.error('Something new broke')");
check('Switched on, new errors go to the board by themselves', await until(async () => (await r.state()).board.some(t => /Something new broke/.test(t.title))));
const before = (await r.state()).board.length;
await inPage(ana, "console.error('Something new broke')"); await wait(1200);
check('but never twice', (await r.state()).board.length === before);
await set({errorCatcher: false, unused: false, whatIf: false});
check('Switched off, the button is gone', await until(async () => !(await ana.win.getByRole('button', {name: /^\d errors?$/}).count())));
await tab('Explore');
check('and the page too', !(await ana.win.getByRole('radio', {name: 'Unused files'}).count()));
check('Nothing in the project was touched', readFileSync(`${root}/src/OldBanner.js`, 'utf8') === '// nobody needs this\n');
await finish(ana);
