// The Browser's list of dev servers: over several projects, with ports, play, stop and "See all".
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, makeApp, open, pageUrl, ROOT, until, wait} from './_g2-common.mjs';
const at = who => `${ROOT}/test-folders/${who}/project`;
const up = port => fetch(`http://127.0.0.1:${port}/`).then(r => r.ok, () => false);
makeApp('servers-a', 5511); makeApp('servers-b', 5512);
const quiet = (name, port) => ({name, runtimeExecutable: 'node', runtimeArgs: ['quiet.mjs', String(port)], port}); // never says its address
writeFileSync(`${at('servers-b')}/quiet.mjs`, "import {createServer} from 'node:http';\ncreateServer((q, r) => r.setHeader('content-type', 'text/html').end('<title>quiet one</title><h1>quiet</h1>')).listen(+process.argv[2], '127.0.0.1');\n");
mkdirSync(`${at('servers-b')}/.claude`);
writeFileSync(`${at('servers-b')}/.claude/launch.json`, JSON.stringify({configurations: [
  {name: 'trip-planner', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5512},
  quiet('velora', 5513), quiet('overline-site', 5514), quiet('portfolio', 5515), quiet('dashboard', 5516),
  {name: 'broken', runtimeExecutable: 'node', runtimeArgs: ['not-there.mjs'], port: 5517},
]}));
mkdirSync(`${ROOT}/test-folders/servers-a/home`, {recursive: true});
writeFileSync(`${ROOT}/test-folders/servers-a/home/recent-projects.json`, JSON.stringify([at('servers-b').replace(/\//g, '\\')]));

const a = await open('servers-a', {CREWSYNC_LAYOUT: 'new'});
a.win.setDefaultTimeout(9000);
a.win.on('pageerror', e => check(`page error: ${e.message}`, false));
await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
const shot = async n => { await wait(500); await a.win.screenshot({path: `${EV}/servers-${n}.png`}); };
const has = name => btn(a, name).first().waitFor().then(() => true, () => false);
await createRoom(a, 'Ana');
await btn(a, 'Browser').first().click();
check('The list has this project and the other one', (await has('Start project')) && (await has('Start velora')));
check('With their ports', await a.win.getByText(':5513', {exact: true}).isVisible());
check('Five at first', (await a.win.getByRole('button', {name: /^Start /}).count()) - (await a.win.getByRole('button', {name: /^Start Claude/}).count()) - (await a.win.getByRole('button', {name: 'Start several together'}).count()) === 5);
await shot('list');
await btn(a, 'See all').click();
check('See all shows the rest', await has('Start broken'));
await btn(a, 'See fewer').click();

await btn(a, 'Start velora').click();
check('Play starts it in its own folder, though it never says its address', await until(() => up(5513), 25000));
check('And shows it in the browser', await until(async () => /:5513/.test(await pageUrl(a))));
await btn(a, 'Dev servers').click();
check('The list opens over the page too', await has('Stop velora'));
await shot('over-page');
await btn(a, 'Start project').click();
check('A second one runs next to it', (await until(() => up(5511), 25000)) && (await up(5513)));
await btn(a, 'Dev servers').click();
await btn(a, 'Stop velora').click();
check('Stop really stops it', await until(async () => !(await up(5513))));
check('The other one goes on', await up(5511));
check('Then it can be started again', await has('Start velora'));
await btn(a, 'See all').click();
await btn(a, 'Start broken').click();
check('One that fails says so', await until(() => a.win.getByText(/broken stopped/).first().isVisible(), 20000));
await finish(a);
