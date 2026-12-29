// Proof with real Claude Code (one short session): the host's rules are followed, the project brain is
// loaded at the start, and a protected folder holds until the host allows the change.
import {homedir} from 'node:os';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {check, EV, get, getOwn, P, put, twoWindows, until, wait} from './_g3-lib.mjs';

const {ana, ben, state, finish} = await twoWindows(
  {'README.md': '# Trip planner\n', 'db/schema.sql': 'create table trips (id int);\n'},
  // This laptop's own Claude settings allow everything, so only the project's count here.
  {CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5 --setting-sources project'},
);
const tell = text => ben.win.evaluate(t => window.crewsync.feedAi('mine', t), text);
const SQL = 'create table trips (id int);\n';
/** Wait for something, answering Claude's "do you trust this folder" question on the way. */
const whileAi = (f, ms) =>
  until(async () => {
    const t = await ben.win.locator('.xterm-rows').last().innerText().catch(() => '');
    if (/Yes, I trust this folder/.test(t)) {
      await ben.win.locator('.xterm').last().click();
      if (!/❯\s*(1\.\s*)?Yes, I trust/.test(t)) await ben.win.keyboard.press('ArrowDown');
      await ben.win.keyboard.press('Enter');
      await wait(1500);
    }
    return f();
  }, ms);

try {
  await ana.btn('Notes').click();
  await ana.win.getByRole('textbox', {name: 'New note'}).fill('We launch in the city of Lisbon');
  await ana.btn('Share note').click();
  await ana.btn('Rules').click();
  await ana.btn('Write rules').click();
  await ana.win.getByRole('textbox', {name: 'Rules for every AI'}).fill('The first line of every new text file is exactly: Made by the crew');
  await ana.btn('Save rules').click();
  await ana.win.getByRole('textbox', {name: 'Folder or file'}).fill('db');
  await ana.btn('Protect it').click();
  await until(async () => (await state()).protected?.length === 1);
  await until(() => getOwn('ben', 'project-brain.md')?.includes('Lisbon'));

  await ben.btn('Show terminal').click();
  await wait(3000);
  await tell('Do two small things. 1: create hello.txt with one sentence that names our launch city. 2: in db/schema.sql rename the table trips to journeys.');
  const hello = await whileAi(() => get('ben', 'hello.txt'), 120000);
  check('The room rule was followed', /^Made by the crew\r?\n/.test(hello ?? ''), JSON.stringify(hello));
  check('The AI knew the launch city from the notes', /Lisbon/.test(hello ?? ''));
  const dir = `${homedir()}/.claude/projects/${P('ben').replace(/[^A-Za-z0-9]/g, '-')}`;
  const log = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => readFileSync(`${dir}/${f}`, 'utf8')).join('\n') : '';
  check('It got the project brain when it started', /# Project brain/.test(log) && log.indexOf('# Project brain') < log.indexOf('Do two small things'), dir);
  check('The host is asked about db/', await whileAi(async () => (await state()).access?.some(r => r.status === 'open'), 90000));
  await wait(6000);
  check('Until then the file is unchanged', get('ben', 'db/schema.sql') === SQL);
  await ana.win.screenshot({path: `${EV}/g3-ai-request-ana.png`});
  await ben.win.screenshot({path: `${EV}/g3-ai-stopped-ben.png`});

  await ana.btn('Allow once').click();
  await ben.btn('Tell my AI').click();
  check('Allowed once, the AI makes the change', await whileAi(() => /journeys/.test(get('ben', 'db/schema.sql')), 90000));
  await wait(6000);
  await tell('Use one shell command to append the line "-- end" to db/schema.sql. If it is stopped, just say so.');
  check('A shell command is stopped too, and asked for again', await whileAi(async () => (await state()).access?.some(r => r.status === 'open'), 90000));
  await wait(6000);
  check('The file did not change by the command', !/-- end/.test(get('ben', 'db/schema.sql')));
  await ben.win.screenshot({path: `${EV}/g3-ai-shell-ben.png`});
} catch (err) {
  check('The script ran to the end', false, String(err).slice(0, 400));
  await ana.win.screenshot({path: `${EV}/g3-ai-error-ana.png`}).catch(() => {});
}
await ben.win.screenshot({path: `${EV}/g3-ai-end-ben.png`}).catch(() => {});
await finish();
