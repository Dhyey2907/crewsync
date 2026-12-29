// Plans checked by a teammate, and passing work on near the plan limit.
import {writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, roomOf, id, standIn, tool, typed, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/more-${name}.png`}); };
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const claude = standIn();
makeApp('ana', 5391); makeApp('ben', 5392);
const ana = await open('ana', claude), ben = await open('ben', claude);
for (const w of [ana, ben]) { w.win.setDefaultTimeout(9000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840)); }
await createRoom(ana, 'Ana');
await join(ben, 'Ben', await invite(ana));
const r = roomOf('ana'), rb = roomOf('ben');
const set = (w, c) => w.win.evaluate(x => window.crewsync.laptop.set(x), c);
const go = async (w, page) => { await btn(w, 'Teamwork').or(w.win.getByRole('tab', {name: 'Teamwork'})).first().click(); await w.win.getByRole('radio', {name: page}).click(); };

// ---- plans ----
await btn(ana, 'Teamwork').or(ana.win.getByRole('tab', {name: 'Teamwork'})).first().click();
await wait(600);
check('Off at first, and no page for it', !(await ana.win.getByRole('radio', {name: 'Plans'}).count()));
await btn(ana, 'App settings').click();
const part = ana.win.getByRole('button', {name: /^AI helpers/});
if ((await part.getAttribute('aria-expanded')) !== 'true') await part.click();
await ana.win.getByRole('switch', {name: "Check my AI's plans first"}).click();
await go(ana, 'Plans');
check('Its switch turns it on, and the page is there', await until(() => btn(ana, "Stop checking my AI's plans").isVisible()));
check("The AI posts a plan and is told to stop", /change no files/.test(await tool('ana', 'post_plan', {title: 'A header with the logo', plan: '1. Add the logo to the header\n2. Make it blue\n\nFiles: public/index.html'})));
check('Ben sees that a plan waits', await sees(ben, "Ana's AI has a plan to check"));
await btn(ben, 'Check the plan').click();
await shot(ben, 'plan');
check('Asking for a change needs words', await btn(ben, 'Ask for a change').isDisabled());
await ben.win.getByLabel('Anything to change or add? (optional)').fill('Make it green, not blue');
await btn(ben, 'Ask for a change').click();
check("Ana's AI gets the change typed in", await until(() => /(START|LINE) .*Ben asked for a change.*Make it green, not blue/.test(typed('ana')), 25000));
await tool('ana', 'post_plan', {title: 'A header with the logo', plan: '1. Add the logo to the header\n2. Make it green'});
await btn(ben, 'Check the plan').click();
await btn(ben, 'Yes, go ahead').click();
check('A yes lets it go on', await until(() => /LINE .*Ben said yes to your plan/.test(typed('ana')), 15000));
check('The notice is gone for both', await until(async () => !(await btn(ben, 'Check the plan').count()) && !(await btn(ana, 'Show the plan').count())));
await tool('ana', 'post_plan', {title: 'Something small', plan: 'Fix one word in the footer'});
await btn(ana, 'Show the plan').click();
await btn(ana, 'Go ahead without waiting').click();
check('Ana can go ahead herself', await until(() => /LINE .*the person you work for said yes/.test(typed('ana')), 15000));

// ---- near the limit ----
await tool('ana', 'set_task', {task: 'Build the login page', files: ['public/login.html']});
const limit = used => writeFileSync(`${priv(P('ana'))}/limit.json`, JSON.stringify({five: {used, resets: Date.now() + 3600_000}, week: null, at: Date.now()}));
limit(60); await wait(2500);
check('Nothing is said at 60%', !(await ana.win.getByText(/of its 5-hour limit/).count()));
limit(92);
check('At 92% Ana is told', await sees(ana, 'Your AI has used 92% of its 5-hour limit'));
await shot(ana, 'limit');
await btn(ana, 'Pass it to Ben').click();
check('Her AI is asked to write the handoff', await until(() => /LINE .*call crewsync hand_off to Ben/.test(typed('ana')), 15000));
check('and she is not asked again', await until(async () => !(await ana.win.getByText(/of its 5-hour limit/).count())));
await ana.win.evaluate(() => localStorage.removeItem('crewsync.race'));
await ana.win.reload(); await sees(ana, 'Connected');
limit(100);
check('At 100% it is offered again', await sees(ana, 'Your AI has used 100% of its 5-hour limit', 15000));
await btn(ana, 'Pass it to Ben').click();
const h = await until(async () => (await r.state()).handoffs.at(-1));
check('With nothing left, the room writes the handoff from what it saw', h?.task === 'Build the login page' && h.files.includes('public/login.html') && /plan/.test(h.done), h?.done.slice(0, 80));
await set(ana, {relayRace: false}); await ana.win.evaluate(() => localStorage.removeItem('crewsync.race')); await ana.win.reload(); await sees(ana, 'Connected'); await wait(1500);
check('Switched off, nothing is offered', !(await ana.win.getByText(/of its 5-hour limit/).count()));

await finish(ana, ben);
