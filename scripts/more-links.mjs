// Broken links and pictures, and slow internet, on a real running app.
import {mkdirSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, inPage, makeApp, open, P, roomOf, shoot, standIn, typed, until, wait} from './_g2-common.mjs';
const A = 'ana5';
makeApp(A, 5398);
const root = P(A);
writeFileSync(`${root}/public/index.html`, `<!doctype html><meta charset="utf-8"><title>Trip planner</title><link rel="stylesheet" href="/style.css">
<main><h1 id="top-of-page">Trip planner</h1><nav><a href="/about">About</a> <a href="/prices.html">Prices</a> <a href="/gone.html">Old offers</a> <a href="#">Coming soon</a> <a href="#top-of-page">Up</a> <a href="#nowhere">Reviews</a> <a href="/logout">Log out</a> <a href="mailto:a@example.com">Mail</a></nav>
<img src="/goa.svg" alt="Goa"><img src="/missing.png" alt="Pune"></main>`);
writeFileSync(`${root}/public/prices.html`, '<title>Prices</title><h1>Prices</h1><a href="/deep.html">More</a><a href="/">Home</a>');
writeFileSync(`${root}/public/goa.svg`, '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>');
let server = (await import('node:fs')).readFileSync(`${root}/server.mjs`, 'utf8');
server = server.replace("js: 'text/javascript'", "js: 'text/javascript', svg: 'image/svg+xml'").replace("  const path = req.url.split('?')[0];", "  const path = req.url.split('?')[0];\n  if (path === '/logout') writeFileSync('logged-out.txt', 'yes');\n").replace("import {readFileSync}", "import {readFileSync, writeFileSync}");
writeFileSync(`${root}/server.mjs`, server);
const ana = await open(A, standIn());
ana.win.setDefaultTimeout(9000); ana.win.on('pageerror', e => check(`page error: ${e.message}`, false));
await ana.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
await createRoom(ana, 'Ana');
const r = roomOf(A);
const set = c => ana.win.evaluate(x => window.crewsync.laptop.set(x), c);
const sees = (t, ms = 9000) => ana.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const more = async item => { await btn(ana, 'More').last().click(); await ana.win.getByRole('menuitem', {name: item}).click(); };
await btn(ana, 'Browser').or(ana.win.getByRole('tab', {name: 'Browser'})).first().click();
await btn(ana, 'Start the app').click();
check('The app runs', await until(() => inPage(ana, 'document.title'), 25000));

// ---- links ----
await more('Find broken links');
check('Broken links and pictures are counted', await sees('5 broken links and pictures', 45000));
const d = ana.win.getByRole('dialog');
const text = await d.innerText();
check('a page that is gone', /\/gone\.html\s+There is nothing at this address\. On \/, link "Old offers"/.test(text));
check('also one found only through another page', /\/deep\.html\s+There is nothing at this address\. On \/prices\.html/.test(text));
check('a picture', /\/missing\.png\s+The picture does not load/.test(text));
check('a place that does not exist, and a link to nowhere', /#nowhere\s+That place on the page/.test(text) && /Coming soon\s+The link goes nowhere yet/.test(text));
check('Working ones are not listed', !/about|goa\.svg|top-of-page|mailto/i.test(text));
check('The log out link was never opened', !(await import('node:fs')).existsSync(`${root}/logged-out.txt`));
await wait(400); await ana.win.screenshot({path: `${EV}/more-links.png`});
await d.getByRole('button', {name: 'Put on the board'}).click();
const card = await until(async () => (await r.state()).board?.find(t => /broken links/.test(t.title)));
check('One click makes one bug of it', !!card && /gone\.html/.test(card.detail), card?.title);
await d.getByRole('button', {name: 'Fix with my AI'}).click();
check('Or the AI fixes them', await until(() => /(START|LINE) .*broken links and pictures.*\/gone\.html.*Find each in the code/.test(typed(A)), 25000));

// ---- slow internet ----
const loadTime = async () => { await btn(ana, 'Load the page again').click(); await wait(300); return until(() => inPage(ana, "(() => { const n = performance.getEntriesByType('navigation')[0]; return n?.loadEventEnd ? Math.round(n.loadEventEnd - n.startTime) : 0; })()"), 20000); };
const pick = async name => { await ana.win.getByRole('combobox', {name: 'Internet of this page'}).click(); await ana.win.getByRole('option', {name}).click(); };
await more('Slow internet');
const fast = await loadTime();
await pick(/^Slow, like/);
check('A sign says it is slow', await sees('Slow internet is on for this page.'));
const slow = await loadTime();
check('The page really gets slower', slow > 700 && slow > fast * 3, `${fast} ms, then ${slow} ms`);
await shoot(ana, 'more-slow');
await pick('No internet at all');
await btn(ana, 'Load the page again').click();
check('No internet: the page cannot load', await sees(/^The page didn't open|INTERNET_DISCONNECTED|See your app here|Nothing is running/, 12000));
await ana.win.evaluate(() => window.crewsync.appTools.speed('normal'));
await btn(ana, 'Reload').click();
check('Back to normal it loads again', await until(() => inPage(ana, 'document.title').then(t => t === 'Trip planner'), 12000));
await ana.win.evaluate(() => window.crewsync.appTools.speed('slow'));
await sees('Slow internet is on for this page.');
await set({linkCheck: false, slowNet: false});
check('Switched off, the page is fast again', await until(async () => !(await ana.win.getByText('Slow internet is on for this page.').count())));
await btn(ana, 'More').last().click();
check('and both are gone from the menu', !(await ana.win.getByRole('menuitem', {name: /broken links|Slow internet/}).count()) && !!(await ana.win.getByRole('menuitem', {name: 'Change words'}).count()));
await finish(ana);
