// Proof for project health ("Check everyone"), the dependency guard and bug snapshots.
// Two real windows, no AI. Run where Playwright is installed, with CREWSYNC_ROOT and CREWSYNC_RELAY set.
import {_electron as electron} from 'playwright';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const T = `${ROOT}/test-folders/g4`;
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${T}/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
const seen = (loc, ms = 15000) => loc.first().waitFor({timeout: ms}).then(() => true, () => false);

rmSync(T, {recursive: true, force: true});
mkdirSync(EV, {recursive: true});
const pkg = (who, extra = {}, test = 'node test.cjs') => writeFileSync(`${P(who)}/package.json`, JSON.stringify({name: 'trips', private: true, scripts: {build: 'node build.cjs', test}, dependencies: {dayjs: '1.11.0', ...extra}}, null, 2) + '\n');
for (const who of ['ana', 'ben']) {
  mkdirSync(`${P(who)}/src`, {recursive: true});
  mkdirSync(`${T}/${who}/home`, {recursive: true});
  pkg(who);
  writeFileSync(`${P(who)}/.gitignore`, '.env\n');
  writeFileSync(`${P(who)}/.env`, `DB_PASSWORD=${who}-very-secret-77\n`);
  writeFileSync(`${P(who)}/build.cjs`, "require('fs').appendFileSync('ran.log', 'build '); setTimeout(() => console.log('built'), 1500);\n");
  writeFileSync(`${P(who)}/test.cjs`, who === 'ana'
    ? "require('fs').appendFileSync('ran.log', 'test '); console.log('3 tests passed');\n"
    : "require('fs').appendFileSync('ran.log', 'test ');\nconsole.log('ok 1 - lists trips');\nconsole.error('not ok 2 - counts trips');\nconsole.error('  Error: expected 3 trips but got 2');\nconsole.error('  at src/count.ts:4');\nconsole.log('used password ben-very-secret-77');\nprocess.exit(1);\n");
}
writeFileSync(`${P('ben')}/src/count.ts`, 'export const count = (trips: string[]) => trips.length - 1;\n');
const ran = who => { try { return readFileSync(`${P(who)}/ran.log`, 'utf8').trim(); } catch { return ''; } };

async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${T}/${who}/home`, CREWSYNC_NO_OPEN: '1'}});
  const win = await app.firstWindow();
  win.setDefaultTimeout(15000);
  return {app, win};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const tab = (w, name) => w.win.getByRole('button', {name: new RegExp(`^${name}(?! settings)`)}).first();
const flip = (w, label) => w.win.getByText(label, {exact: true}).click();
const shot = async (w, name) => { await wait(600); await w.win.screenshot({path: `${EV}/${name}.png`}); }; // dialogs fade in

let ana, ben;
try {
  ana = await open('ana');
  await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
  await btn(ana, 'Continue').click();
  await ana.win.getByRole('switch', {name: /^Share files with the room/}).click(); // these checks turn sharing on themselves
  await btn(ana, 'Create a room').click();
  await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  await btn(ana, 'Invite').click();
  const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await btn(ana, 'Done').click();
  ben = await open('ben');
  await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
  await btn(ben, 'Continue').click();
  await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await ben.win.getByRole('switch', {name: /^Share files with the room/}).click(); // these checks turn sharing on themselves
  await btn(ben, 'Join').click();
  await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});

  // ---- 1. Project health ----
  await tab(ana, 'Project health').click();
  await tab(ben, 'Project health').click();
  await btn(ana, 'Check everyone').click();
  check("Nobody allowed it: Ana sees that Ben hasn't", await seen(ana.win.getByText("Hasn't allowed checks on their laptop")));
  await wait(3000);
  check('And nothing ran on either laptop', !ran('ana') && !ran('ben'));
  await shot(ana, 'g4-health-off');
  const allow = "Let my crew run this project's checks on my laptop";
  await flip(ana, allow);
  await flip(ben, allow);
  check('Ana sees that Ben allows it now', await seen(ana.win.getByText('Allowed, not checked yet').nth(1)));
  await btn(ana, 'Check everyone').click();
  check('Ana sees Ben\'s laptop working', await seen(ana.win.getByText(/Build running/).nth(1), 8000));
  const red = await seen(ana.win.getByText(/Build passed .* Tests failed/), 40000);
  const green = await seen(ana.win.getByText(/Build passed .* Tests passed/), 40000);
  check('One press: Ana green, Ben red', red && green);
  check("The failing part of Ben's tests is readable on Ana's screen", await seen(ana.win.getByText('expected 3 trips but got 2')));
  const text = await ana.win.locator('body').innerText();
  check("Ben's password in his output is blanked out", !text.includes('very-secret') && text.includes('[hidden]'));
  check('Ben sees the same about Ana', await seen(ben.win.getByText(/Build passed .* Tests passed/)));
  check('Each ran once, only its own build and test', ran('ana') === 'build test' && ran('ben') === 'build test', `${ran('ana')} / ${ran('ben')}`);
  await shot(ana, 'g4-health-ana');
  await shot(ben, 'g4-health-ben');

  // The command on Ben's laptop changes: nothing runs until he has seen it.
  pkg('ben', {}, 'node other.cjs');
  writeFileSync(`${P('ben')}/other.cjs`, "require('fs').appendFileSync('ran.log', 'other ');\n");
  check('A changed command waits for Ben, and Ana sees that', await seen(ana.win.getByText(/The build or test command changed on their laptop/)));
  await wait(9000); // past the pause between requests from others
  await btn(ana, 'Check everyone').click();
  await wait(6000);
  check('Pressing again runs nothing new at Ben', ran('ben') === 'build test', ran('ben'));
  await shot(ben, 'g4-health-changed');
  await btn(ben, 'Allow these').click();
  await wait(6000);
  await btn(ana, 'Check everyone').click();
  for (let i = 0; i < 30 && !ran('ben').endsWith('other'); i++) await wait(500);
  check('After his OK it runs, with the new command', ran('ben') === 'build test build other', ran('ben'));

  // ---- 2. Dependency guard ----
  await flip(ana, 'Warn about package clashes');
  await flip(ben, 'Warn about package clashes');
  await wait(3500);
  pkg('ana', {zod: '^3.23.0', axios: '1.7.0'});
  pkg('ben', {zod: '^4.0.0', axios: '1.7.0'}, 'node other.cjs');
  check('Ana is warned about two versions of zod', await seen(ana.win.getByText(/You picked \^3\.23\.0, Ben \(test\) picked \^4\.0\.0/)));
  check('Ben is warned too', await seen(ben.win.getByText(/You picked \^4\.0\.0, Ana \(test\) picked \^3\.23\.0/)));
  check('The same version on both sides is only mentioned', await seen(ana.win.getByText(/both have 1\.7\.0 now/)));
  await ana.win.getByText('Packages and settings', {exact: true}).scrollIntoViewIfNeeded();
  await shot(ana, 'g4-packages-ana');
  await tab(ana, 'Room').click();
  check('The Room tab says it as well', await seen(ana.win.getByText('Two different versions of a package')));
  await shot(ana, 'g4-packages-room');
  pkg('ben', {zod: '^3.23.0', axios: '1.7.0'}, 'node other.cjs');
  check('When Ben picks the same version the warning goes', await ana.win.getByText('Two different versions of a package').waitFor({state: 'detached', timeout: 15000}).then(() => true, () => false));

  // ---- 5. Bug snapshot ----
  const before = readdirSync(P('ana'), {recursive: true}).filter(f => !String(f).startsWith('.crewsync')).sort().join();
  await btn(ben, 'Send a bug snapshot').click();
  const d = ben.win.getByRole('dialog');
  await d.getByRole('textbox', {name: 'What goes wrong'}).fill('Error: expected 3 trips but got 2\nwith password ben-very-secret-77');
  await d.getByRole('textbox', {name: /Steps to see it/}).fill('1. npm test');
  await d.getByText('Pick files').click();
  await ben.win.getByRole('option', {name: 'src/count.ts'}).click();
  await ben.win.keyboard.press('Escape');
  await shot(ben, 'g4-snapshot-write');
  await d.getByRole('button', {name: 'Look at it first'}).click();
  check('Ben sees exactly what goes out before sending', await seen(d.getByText('This is exactly what Ana (test) gets')) && await seen(d.getByText('trips.length - 1')));
  const preview = await d.innerText();
  check('His password is already blanked out there', preview.includes('[hidden]') && !preview.includes('very-secret'));
  await shot(ben, 'g4-snapshot-preview');
  check('Nothing has reached Ana yet', !existsSync(`${T}/ana/home/snapshots`));
  await d.getByRole('button', {name: 'Send to Ana (test)'}).click();
  check('Ben is told it arrived', await seen(ben.win.getByText('Ana (test) has your snapshot.')));
  check('Ana gets a notice in the room', await seen(ana.win.getByText('Ben (test) sent you a bug snapshot')));
  await shot(ana, 'g4-snapshot-notice');
  await btn(ana, 'Show').click();
  await btn(ana, 'Look at it').click();
  const a = ana.win.getByRole('dialog');
  check('She can read the error, the steps and the file', await seen(a.getByText('expected 3 trips but got 2')) && await seen(a.getByText('1. npm test')) && await seen(a.getByText('trips.length - 1')));
  await shot(ana, 'g4-snapshot-open');
  const box = `${T}/ana/home/snapshots`;
  const [dir] = readdirSync(box);
  check('It lies in a separate folder', readFileSync(`${box}/${dir}/files/src/count.ts`, 'utf8') === readFileSync(`${P('ben')}/src/count.ts`, 'utf8'));
  const after = readdirSync(P('ana'), {recursive: true}).filter(f => !String(f).startsWith('.crewsync')).sort().join();
  check("Ana's project is untouched", before === after);
} catch (e) {
  check('The script got to the end', false, String(e).slice(0, 600));
  if (ana) await shot(ana, 'g4-fail-ana').catch(() => {});
  if (ben) await shot(ben, 'g4-fail-ben').catch(() => {});
} finally {
  await ben?.app.close().catch(() => {});
  await ana?.app.close().catch(() => {});
}
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
process.exit(results.every(Boolean) ? 0 : 1);
