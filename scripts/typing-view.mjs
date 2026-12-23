// Proof that a teammate's task text can't run anything when CrewSync types it into your terminal: a real
// window and a real PowerShell, with a pretend "claude" that only writes down what it was given.
import {_electron as electron} from 'playwright';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {delimiter} from 'node:path';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const RELAY = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8810';
const DIR = `${ROOT}/test-folders/ana`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
rmSync(DIR, {recursive: true, force: true});
mkdirSync(`${DIR}/project`, {recursive: true});
mkdirSync(`${DIR}/bin`, {recursive: true});
writeFileSync(`${DIR}/bin/fake.mjs`, `import {appendFileSync} from 'node:fs'; appendFileSync(${JSON.stringify(`${DIR}/given.txt`)}, JSON.stringify(process.argv.slice(2)) + '\\n');`);
writeFileSync(`${DIR}/bin/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
  env: {...process.env, [pathName]: `${DIR}/bin`.replace(/\//g, '\\') + delimiter + process.env[pathName], CREWSYNC_RELAY: RELAY, CREWSYNC_PROJECT: `${DIR}/project`, CREWSYNC_HOME: `${DIR}/home`}});
const win = await app.firstWindow();
await win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await win.getByRole('button', {name: 'Continue', exact: true}).click();
await win.getByRole('button', {name: 'Create a room', exact: true}).click();
await win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await wait(5000);
const given = () => (existsSync(`${DIR}/given.txt`) ? readFileSync(`${DIR}/given.txt`, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
const feed = async text => {
  const before = given().length;
  const r = await win.evaluate(t => window.crewsync.feedAi('mine', t), text);
  for (let i = 0; i < 60 && given().length === before; i++) await wait(250);
  await wait(1500); // back at the prompt
  return {r, args: given()[before] ?? []};
};
const hit = n => existsSync(`${DIR}/project/${n}`);
const one = await feed('fix the map\u2019; New-Item HIT1.txt; \u2018 thanks');
check('A curly quote in a task stays text', one.r.started && !hit('HIT1.txt') && /New-Item HIT1/.test(one.args[0]), one.args[0]);
const two = await feed('fix the list\u0003New-Item HIT2.txt #');
check('A hidden Ctrl+C in a task is not pressed', two.r.started && !hit('HIT2.txt') && two.args[0] === 'fix the list New-Item HIT2.txt #', two.args[0]);
const three = await feed("don't break Ana's \"map\"");
check('Ordinary quotes arrive, and the options after them too', three.args[0] === "don't break Ana's 'map'" && three.args.includes('--mcp-config') && three.args.includes('--plugin-dir'), three.args[0]);
await app.close();
console.log(`${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
