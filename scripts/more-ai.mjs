// Splitting a big job, the AI scorecard, dead ends and a fresh start. A stand-in "claude" answers, so no AI plan is used.
import {existsSync, readdirSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, id, invite, join, makeApp, open, P, roomOf, standIn, toAi, tool, typed, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
makeApp('ai-a', 5541); makeApp('ai-b', 5542);
const env = {...standIn({
  name: 'ai-bin',
  ask: `if (q.includes('Cut the job below')) say('Sure: [{"person":"Ana","task":"Login page","detail":"Build the form.","role":"Frontend","why":"Knows forms"},{"person":"Ben","task":"Login API","detail":"Check the password.","role":"Backend","why":"Knows the server"},{"person":"Ben","task":"Login tests","detail":"Cover both.","role":"Tests","why":"Has time"},{"person":"Anyone","task":"Write the docs","detail":"One page.","role":"Docs","why":"Small"}]')`,
  onLine: `const m = line.match(/Write everything you will need to (\\S+\\.md)/); if (m) setTimeout(() => { fs.writeFileSync(m[1], 'We were building the login page. The form is done, the checks are left.'); console.log('written'); }, 1500);`,
}), CREWSYNC_LAYOUT: 'new'};
const [a, b] = await Promise.all([open('ai-a', env), open('ai-b', env)]);
for (const w of [a, b]) {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
}
const shot = async (n, w = a) => { await wait(500); await w.win.screenshot({path: `${EV}/ai-${n}.png`}); };
const seen = (l, ms = 9000) => l.first().waitFor({timeout: ms}).then(() => true, () => false);
const text = (t, ms, w = a) => seen(w.win.getByText(t).filter({visible: true}), ms);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 2).join(' ')}`, false); await shot(`failed-${name.replace(/ /g, '-')}`); await a.win.keyboard.press('Escape'); } };
await createRoom(a, 'Ana');
await join(b, 'Ben', await invite(a));
const r = roomOf('ai-a'), rb = roomOf('ai-b');

await step('split', async () => {
  await btn(a, 'Split work').click();
  const d = a.win.getByRole('dialog');
  await d.getByRole('textbox', {name: 'What to build'}).fill('A login');
  await btn(a, 'Split it').click();
  check('The AI cuts the job into four parts', await until(async () => (await d.getByRole('textbox', {name: /^Part \d/}).count()) === 4));
  await d.getByRole('textbox', {name: 'Part 1', exact: true}).fill('Login page with a form');
  await shot('split');
  await btn(a, 'Send to everyone').click();
  const s = await until(async () => { const s = await r.state(); return s.board?.length === 2 && s; });
  check('Your part is your task, with your own words', s?.members.find(m => m.name === 'Ana')?.task === 'Login page with a form');
  check('A friend gets one handoff', s?.handoffs?.filter(h => h.to === id('ai-b')).length === 1 && s.handoffs[0].task === 'Login API');
  check('The rest waits on the board', s?.board.map(t => t.title).join() === 'Login tests,Write the docs' && /Suggested for Ben/.test(s.board[0].detail));
});

await step('scorecard', async () => {
  const done = async (room, title) => {
    await room.post({type: 'board_add', kind: 'task', title});
    const t = await until(async () => (await r.state()).board.find(x => x.title === title));
    await room.post({type: 'board_take', id: t.id}); await room.post({type: 'board_done', id: t.id});
  };
  for (const t of ['Menu page', 'Cart page', 'Shop page']) await done(rb, t);
  for (const t of ['Help page', 'News page', 'About page']) await done(r, t);
  await a.win.getByRole('button', {name: /^Board/}).first().click();
  await a.win.locator('[id^="task-"]').filter({hasText: 'News page'}).getByRole('button', {name: 'It needed a fix'}).click();
  const d = a.win.getByRole('dialog');
  check('The fix starts from the task', (await d.getByRole('textbox', {name: "What's wrong"}).inputValue()) === 'Fix: News page');
  await d.getByRole('button', {name: 'Report it'}).click();
  check('The bug belongs to the task', await until(async () => { const b = (await r.state()).board; return b.at(-1).fixes === b.find(t => t.title === 'News page').id; }));
  check('The card says so', await text(/needed a fix/));
  await btn(a, 'Progress').first().click();
  check('It names the best AI for the work', await text(/Frontend: Ben's Claude Code did best so far \(3 finished, none needed a fix\)/));
  check('It says how much it is based on', await text(/Counted from 6 finished tasks/));
  await a.win.getByText('AI scorecard').first().scrollIntoViewIfNeeded();
  await shot('scorecard');
});

await step('dead ends', async () => {
  check('An AI can note a dead end', /Noted for the whole room/.test(await tool('ai-b', 'dead_end', {tried: 'Resizing pictures in the browser with canvas.', why: 'Safari runs out of memory on big photos.', files: ['src/resize.ts']})));
  check('A key in it is refused', /Not shared/.test(await tool('ai-b', 'dead_end', {tried: 'Calling the API directly', why: 'It wants ghp_0123456789abcdefghijklmnopqrstuvwxyz each time'})));
  const said = await tool('ai-a', 'set_task', {task: 'Resize big pictures with canvas', files: []});
  check("Another person's AI is warned", /Already tried[\s\S]*Safari/.test(said), said.slice(0, 120));
  check('But not about other work', !/Already tried/.test(await tool('ai-a', 'set_task', {task: 'Write the footer', files: []})));
  await btn(a, 'Notes').first().click();
  check('The list is in the notes', (await text('Dead ends')) && (await text(/^Resizing pictures in the browser/)));
  await a.win.getByRole('radio', {name: 'Dead end'}).click();
  await a.win.getByPlaceholder('What was tried').fill('Sending mail from the browser.');
  await a.win.getByPlaceholder('Why it did not work').fill('Blocked by the mail server.');
  await shot('dead-ends');
  await btn(a, 'Share note').click();
  check('You can add one yourself', await until(async () => (await r.state()).notes.some(n => n.text === 'Dead end: Sending mail from the browser. Why it failed: Blocked by the mail server.' && n.kind === 'dont-redo')));
});

await step('fresh start', async () => {
  await toAi(a);
  const more = async () => { await btn(a, 'More terminal actions').click(); await a.win.getByRole('menuitem', {name: 'Fresh start for my AI'}).click(); };
  await more();
  check('Without an AI it says so', await text(/not running in this terminal/));
  await btn(a, 'Start Claude Code').click();
  await until(() => /START/.test(typed('ai-a')));
  await wait(1500);
  await more();
  check('It says nothing is emptied yet', await text(/only emptied after that/));
  await shot('fresh');
  check('Then it carries on', await text(/Fresh start done/, 30000));
  const lines = typed('ai-a').split('\n').filter(l => l.startsWith('LINE')).slice(-3);
  check('Summary, empty, carry on: in that order', /Write everything/.test(lines[0]) && lines[1] === 'LINE /clear' && /^LINE Read \S+\/fresh\/\S+\.md/.test(lines[2]), lines.map(l => l.slice(0, 40)).join(' | '));
  const dir = `${priv(P('ai-a'))}/fresh`;
  check('The note stays on this laptop, out of Git', existsSync(`${dir}/.gitignore`) && readdirSync(dir).some(f => f.endsWith('.md')));
});

await step('switches', async () => {
  await a.win.evaluate(() => window.crewsync.laptop.set({splitWork: false, scorecard: false, deadEnds: false, freshStart: false}));
  check('Split work can be off', await until(async () => (await btn(a, 'Split work').count()) === 0));
  check('Dead ends too', /switched dead ends off/.test(await tool('ai-a', 'dead_end', {tried: 'something here', why: 'something there'})));
});
await finish(a, b);
