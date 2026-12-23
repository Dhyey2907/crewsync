// Proof for undo and the time machine in two real windows, no AI: the "AI's" edits go through the real hooks,
// called the way Claude Code calls them. Also checks the rules, brain and protected folder screens.
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {check, EV, get, P, put, ROOT, twoWindows, until, wait} from './_g3-lib.mjs';

const {ana, ben, state, home, finish} = await twoWindows({'app.ts': 'export const title = "Trips";\n', 'db/schema.sql': 'create table trips;\n', '.gitignore': 'dist/\n', '.env': 'A=1\n'});
let n = 0;
/** One AI edit in this person's project. Returns the reason if the guard stopped it. */
function aiEdit(who, path, text) {
  const id = `toolu_g3_${++n}`;
  const hook = (name, event) =>
    spawnSync('node', [`${ROOT}/packages/claude-plugin/hooks/${name}.mjs`], {
      input: JSON.stringify({cwd: P(who), session_id: `s-${who}`, hook_event_name: event, tool_name: 'Write', tool_use_id: id, tool_input: {file_path: `${P(who)}/${path}`}}),
      env: {...process.env, CREWSYNC_HOME: home(who), CREWSYNC_PROJECT: ''},
      encoding: 'utf8',
    }).stdout;
  const no = hook('guard', 'PreToolUse');
  if (no) return JSON.parse(no).hookSpecificOutput.permissionDecisionReason;
  hook('undo', 'PreToolUse');
  put(who, path, text);
  hook('undo', 'PostToolUse');
  hook('activity', 'PostToolUse');
  return null;
}
const aiPrompt = (who, prompt) =>
  spawnSync('node', [`${ROOT}/packages/claude-plugin/hooks/undo.mjs`], {input: JSON.stringify({cwd: P(who), session_id: `s-${who}`, hook_event_name: 'UserPromptSubmit', prompt}), env: {...process.env, CREWSYNC_HOME: home(who), CREWSYNC_PROJECT: ''}});

try {
  // Rules, brain and protection through the windows.
  await ana.btn('Rules').click();
  await ana.btn('Write rules').click();
  await ana.win.getByRole('textbox', {name: 'Rules for every AI'}).fill('Never touch the database\nWrite comments in English');
  await ana.btn('Save rules').click();
  check('Ben is told this room has rules', await ben.sees(/This room has rules, written by Ana/));
  await ben.win.screenshot({path: `${EV}/g3-rules-new-ben.png`});
  await ben.btn('Read the rules').click();
  check('Ben can read them but not edit them', (await ben.sees('Never touch the database')) && (await ben.btn('Edit rules').count()) === 0);
  check('Once read, the notice goes', await until(async () => (await ben.win.getByText(/This room has rules/).count()) === 0));
  await ana.win.getByRole('textbox', {name: 'Folder or file'}).fill('db');
  await ana.btn('Protect it').click();
  await until(async () => (await state()).protected?.length === 1);
  const stopped = aiEdit('ben', 'db/schema.sql', 'drop table trips;\n');
  check("Ben's AI is stopped at db/", /protected/.test(stopped ?? '') && /create/.test(get('ben', 'db/schema.sql')));
  check('Ana gets the request', await ana.sees(/AI wants to change db\/schema.sql/));
  await ana.win.screenshot({path: `${EV}/g3-request-ana.png`});
  await ana.btn('Allow once').click();
  check('Ben hears the answer', await ben.sees(/Your AI may change db\/schema.sql once/));
  await ben.win.screenshot({path: `${EV}/g3-answer-ben.png`});
  await ben.btn('Close').click();

  // File sharing on for both, automatic at Ben's.
  for (const w of [ana, ben]) {
    await w.btn('File sharing').click();
    await w.btn('Share files').click();
    await w.win.getByText('Bring in changes automatically').waitFor();
  }
  await ben.win.getByText('Bring in changes automatically').click();
  await wait(1500);

  // Undo.
  aiPrompt('ana', 'Make the title nicer');
  aiEdit('ana', 'app.ts', 'export const title = "My lovely trips";\n');
  aiEdit('ana', 'extra.ts', 'export const extra = 1;\n');
  check("Ben has Ana's AI's change", await until(() => get('ben', 'app.ts')?.includes('lovely') && get('ben', 'extra.ts')));
  const moment = Date.now();
  await wait(5000); // someone looks at the change before undoing it
  await ana.btn('Undo and look back').click();
  check('The request is listed', await ana.sees('Make the title nicer'));
  await ana.win.screenshot({path: `${EV}/g3-undo-ana.png`});
  await ana.btn('Undo').first().click();
  check('Undone at Ana, also the file the AI made', await until(() => get('ana', 'app.ts')?.includes('"Trips"') && get('ana', 'extra.ts') === null));
  check('And at Ben, through file sharing', await until(() => get('ben', 'app.ts')?.includes('"Trips"') && get('ben', 'extra.ts') === null));

  // A file changed since: ask first.
  aiPrompt('ana', 'Change the title again');
  aiEdit('ana', 'app.ts', 'export const title = "AI title";\n');
  await wait(1500);
  put('ana', 'app.ts', 'export const title = "AI title, and mine";\n');
  await ana.sees('Change the title again');
  await wait(1000);
  await ana.btn('Undo').first().click();
  check('A file changed since is not undone without asking', (await ana.sees(/Changed again since: app.ts/)) && get('ana', 'app.ts').includes('and mine'));
  await ana.win.screenshot({path: `${EV}/g3-undo-ask-ana.png`});
  await ana.btn('Cancel').click();

  // Ben asks Ana to undo her AI's change.
  aiPrompt('ana', 'Add a footer');
  aiEdit('ana', 'footer.ts', 'export const footer = "bye";\n');
  await until(() => get('ben', 'footer.ts'));
  await ben.btn('Undo and look back').click();
  await ben.btn('Ask to undo').first().click();
  check('Ana is asked', await ana.sees(/asks you to undo your AI's change to footer.ts/));
  await ana.win.screenshot({path: `${EV}/g3-undo-request-ana.png`});
  await ana.btn('Undo it').click();
  check('It is gone at both', await until(() => get('ana', 'footer.ts') === null && get('ben', 'footer.ts') === null));
  check('The room knows', (await state()).undos.at(-1).status === 'done');

  // Time machine.
  await wait(6000);
  put('ana', '.env', 'A=2\n');
  const now = get('ana', 'app.ts');
  const benHas = get('ben', 'app.ts');
  const list = ana.win.getByRole('listitem').filter({hasText: /wrote extra.ts/}).filter({has: ana.win.getByRole('button', {name: 'Look', exact: true})});
  if (!(await list.count())) await ana.btn('Show older').last().click();
  await list.first().scrollIntoViewIfNeeded();
  await ana.win.screenshot({path: `${EV}/g3-time-ana.png`});
  await list.first().getByRole('button', {name: 'Look'}).click();
  check('The project is as it was then', await until(() => get('ana', 'app.ts')?.includes('lovely') && get('ana', 'extra.ts')), `${Math.round((Date.now() - moment) / 1000)} s back`);
  check('A clear notice says so', await ana.sees(/You are looking at the project as it was at/));
  check('.env is left alone', get('ana', '.env') === 'A=2\n');
  await ana.win.screenshot({path: `${EV}/g3-away-ana.png`});
  check('An AI edit is stopped meanwhile', /rewound/.test(aiEdit('ana', 'app.ts', 'x') ?? ''));
  await wait(2500);
  check('Nothing old went to Ben', get('ben', 'app.ts') === benHas && get('ben', 'extra.ts') === null);
  await ana.btn('Come back to now').first().click();
  check('Back to now, exactly', await until(() => get('ana', 'app.ts') === now && get('ana', 'extra.ts') === null && !existsSync(`${P('ana')}/.crewsync/time/away.json`)));
  await wait(2500);
  check('File sharing is on again', (put('ana', 'after.ts', '1\n'), await until(() => get('ben', 'after.ts'))));
  await ana.win.screenshot({path: `${EV}/g3-back-ana.png`});
} catch (err) {
  check('The script ran to the end', false, String(err).slice(0, 400));
  await ana.win.screenshot({path: `${EV}/g3-error-ana.png`}).catch(() => {});
  await ben.win.screenshot({path: `${EV}/g3-error-ben.png`}).catch(() => {});
}
await finish();
