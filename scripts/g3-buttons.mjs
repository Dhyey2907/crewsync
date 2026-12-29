// Proof for the buttons and switches the other two proofs don't click: every switch, "No", "Allow for an hour",
// "Undo the rest", "Undo anyway", "Put back", a teammate's leftover file, "Keep this version", and leaving. No AI.
import {existsSync, readdirSync} from 'node:fs';
import {aiEdit as edit, aiPrompt as prompt, hook} from './_g3-hooks.mjs';
import {check, EV, get, getOwn, P, put, twoWindows, until, wait} from './_g3-lib.mjs';
import {priv} from './private.mjs';

const {ana, ben, state, home, finish} = await twoWindows({'one.ts': '1\n', 'two.ts': '2\n', 'db/a.sql': 'a\n', 'db/b.sql': 'b\n', 'db/c.sql': 'c\n', 'db/d.sql': 'd\n', 'CLAUDE.md': 'mine\n'});
const aiEdit = (...a) => edit(home, ...a);
const aiPrompt = (...a) => prompt(home, ...a);
const reminded = who => hook(home, who, 'remind', {hook_event_name: 'UserPromptSubmit', prompt: 'hi'}) ?? '';
const started = who => hook(home, who, 'start', {hook_event_name: 'SessionStart', source: 'startup'}) ?? '';
const flip = async (w, name) => {
  const s = w.win.getByRole('switch', {name: new RegExp(`^${name}`)});
  const was = await s.isChecked();
  await s.click();
  await until(async () => (await s.isChecked()) !== was);
  await wait(400);
};
const BRAIN = '.claude/rules/crewsync-brain.md';

try {
  await ana.btn('Notes').click();
  await ana.win.getByRole('textbox', {name: 'New note'}).fill('We launch in Lisbon');
  await ana.btn('Share note').click();
  await ana.btn('Rules').click();
  await ana.btn('Write rules').click();
  await ana.win.getByRole('textbox', {name: 'Rules for every AI'}).fill('Write comments in French');
  await ana.btn('Save rules').click();
  await ana.win.getByRole('textbox', {name: 'Folder or file'}).fill('db');
  await ana.btn('Protect it').click();
  await until(async () => (await state()).protected?.length === 1);
  await ben.btn('Read the rules').click();

  // The switches under Rules.
  check('Rules reach the AI', /French/.test(reminded('ben')));
  await flip(ben, 'My AI follows the room rules');
  check('Rules switched off: the AI no longer gets them', !/French/.test(reminded('ben')));
  if (await ana.btn('Room').isVisible()) await ana.btn('Room').click(); // the new layout has the log on the Room page
  check('And the crew sees it', await ana.sees(/switched off the room rules for their AI/));
  await until(() => getOwn('ben', 'project-brain.md'));
  check('The brain reaches a starting AI', /Lisbon/.test(started('ben')));
  await flip(ben, 'Also keep it as a file in the project');
  check('Kept as a project file', !!(await until(() => get('ben', BRAIN)?.includes('Lisbon'))));
  await ben.win.screenshot({path: `${EV}/g3-switches-ben.png`});
  await flip(ben, 'Give my AI the project brain');
  check('Brain switched off: file and folders gone, nothing at the start', (await until(() => !existsSync(`${P('ben')}/.claude`))) && !/Lisbon/.test(started('ben')));
  await flip(ben, 'Give my AI the project brain');
  check('Switched on again: the file is back', !!(await until(() => get('ben', BRAIN))));

  // The host's other two answers.
  aiEdit('ben', 'db/a.sql', 'x\n');
  await ana.win.getByText(/wants to change db\/a.sql/).first().waitFor();
  await ana.btn('No').click();
  check('Ben hears the no', await ben.sees(/The host said no to your AI changing db\/a.sql/));
  await ben.win.screenshot({path: `${EV}/g3-no-ben.png`});
  check('And the file stays closed', !!aiEdit('ben', 'db/a.sql', 'x\n') && get('ben', 'db/a.sql') === 'a\n');
  await ben.btn('Close').click();
  aiEdit('ben', 'db/b.sql', 'x\n');
  await ana.win.getByText(/wants to change db\/b.sql/).first().waitFor();
  await ana.btn('Allow for an hour').click();
  await until(async () => (await state()).access?.every(r => r.status !== 'open'));
  check('For an hour: twice in a row, and the rest of the folder', !aiEdit('ben', 'db/b.sql', 'x\n') && !aiEdit('ben', 'db/b.sql', 'y\n') && !aiEdit('ben', 'db/c.sql', 'x\n'));
  check("The host's own AI is stopped", !!aiEdit('ana', 'db/d.sql', 'z\n'));
  await flip(ana, 'Stop my AI at protected folders');
  check('Unless Ana switches that off', !aiEdit('ana', 'db/d.sql', 'z\n'));

  // Undo: the rest, anyway, put back, switched off.
  await ana.btn('Undo and look back').click();
  aiPrompt('ana', 'Change both');
  aiEdit('ana', 'one.ts', 'ai 1\n');
  aiEdit('ana', 'two.ts', 'ai 2\n');
  put('ana', 'two.ts', 'ai 2 and mine\n');
  await ana.sees('Change both');
  await wait(1000);
  await ana.btn('Undo').first().click();
  await ana.btn('Undo the rest').click();
  check('Undo the rest: only the untouched file', !!(await until(() => get('ana', 'one.ts') === '1\n')) && get('ana', 'two.ts') === 'ai 2 and mine\n');
  await wait(800);
  await ana.btn('Undo').first().click();
  await ana.btn('Undo anyway').click();
  check('Undo anyway: the other one too', await until(() => get('ana', 'two.ts') === '2\n'));
  await wait(800);
  await ana.btn('Put back').first().click();
  check("Put back: the AI's version again", await until(() => get('ana', 'one.ts') === 'ai 1\n'), JSON.stringify([get('ana', 'one.ts'), get('ana', 'two.ts')]));
  await ana.win.screenshot({path: `${EV}/g3-putback-ana.png`});
  await flip(ana, 'Keep versions so I can undo');
  aiPrompt('ana', 'Not recorded');
  aiEdit('ana', 'one.ts', 'ai 3\n');
  await wait(1200);
  check('Undo switched off: nothing is kept', (await ana.win.getByText('Not recorded').count()) === 0);
  await flip(ana, 'Keep versions so I can undo');

  // A file the AI made, at a teammate who decides for himself.
  for (const w of [ana, ben]) {
    await w.btn('File sharing').click();
    await w.btn('Share files').click();
    await w.win.getByText('Bring in changes automatically').waitFor();
  }
  await ben.win.getByText('Bring in changes automatically').click();
  await wait(1500);
  aiPrompt('ana', 'Add two files');
  aiEdit('ana', 'new1.ts', '1\n');
  aiEdit('ana', 'new2.ts', '2\n');
  await until(() => get('ben', 'new1.ts') && get('ben', 'new2.ts'));
  await ben.win.getByText('Bring in changes automatically').click();
  await wait(800);
  await ana.btn('Undo and look back').click();
  await ana.sees('Add two files');
  await ana.btn('Undo').first().click();
  check('Ben is asked, not overruled', (await ben.sees(/deleted new1.ts/)) && !!get('ben', 'new1.ts'));
  await ben.win.screenshot({path: `${EV}/g3-leftover-ben.png`});
  await ben.btn('Keep mine').first().click();
  await until(async () => (await ben.btn('Remove mine too').count()) === 1);
  await ben.btn('Remove mine too').click();
  check('One kept, one removed', await until(() => [get('ben', 'new1.ts'), get('ben', 'new2.ts')].filter(Boolean).length === 1));

  // Time machine: keep an old version; switch it off.
  put('ana', 'one.ts', 'old\n');
  await wait(6000);
  aiEdit('ana', 'mark.ts', 'm\n');
  await wait(6000);
  put('ana', 'one.ts', 'newest\n');
  await wait(6000);
  const row = ana.win.getByRole('listitem').filter({hasText: /wrote mark.ts/}).filter({has: ana.win.getByRole('button', {name: 'Look', exact: true})});
  await row.first().getByRole('button', {name: 'Look'}).click();
  await until(() => get('ana', 'one.ts') === 'old\n');
  await ana.btn('Keep this version').click();
  check('Keep this version: the old one is current', (await until(() => !existsSync(`${priv(P('ana'))}/time/away.json`))) && get('ana', 'one.ts') === 'old\n');
  await wait(1500);
  await flip(ana, 'Keep snapshots for the time machine');
  await ana.btn('Delete the snapshots').click();
  await wait(1000);
  const left = existsSync(`${priv(P('ana'))}/time`) ? readdirSync(`${priv(P('ana'))}/time`, {recursive: true}).join(' ') : '';
  check('Switched off and deleted', !/[0-9a-f]{20}/.test(left), left.slice(0, 200));
  check('No old message or size stays behind', (await ana.win.getByText(/as (it was|they were) then/).count()) === 0 && (await ana.sees(/0 snapshots, 0 MB/)));
  await ana.win.screenshot({path: `${EV}/g3-timeoff-ana.png`});

  // Leaving takes the brain file along and nothing of Ben's.
  check('Ben still has the brain file', !!get('ben', BRAIN));
  await ben.btn('Room settings').click();
  await ben.btn('Leave room').click();
  await ben.btn('Leave').click();
  check('Leaving removes the brain file, not CLAUDE.md', (await until(() => !existsSync(`${P('ben')}/.claude`))) && get('ben', 'CLAUDE.md') === 'mine\n');
} catch (err) {
  check('The script ran to the end', false, String(err).slice(0, 500));
  await ana.win.screenshot({path: `${EV}/g3-error-ana.png`}).catch(() => {});
  await ben.win.screenshot({path: `${EV}/g3-error-ben.png`}).catch(() => {});
}
await finish();
