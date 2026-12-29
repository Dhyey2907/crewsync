// A project folder holds only the project; an older project is tidied when it opens; a deleted file goes for everyone.
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {btn, check, EV, finish, fresh, host, join, open, project, seen, until, wait} from './g9-lib.mjs';
import {priv} from './private.mjs';

const [A, B] = ['tidy-a', 'tidy-b'];
fresh(A, B);
const a = p => `${project(A)}/${p}`, b = p => `${project(B)}/${p}`;
const list = who => readdirSync(project(who)).sort().join(' ');
writeFileSync(a('index.html'), '<h1>Trips</h1>');
mkdirSync(a('old'));
for (const f of ['one.js', 'two.js']) writeFileSync(a(`old/${f}`), f);
let ana = await host(A, 'Ana');
const ben = await join(ana, B, 'Ben');
check('Joined, and nothing of CrewSync is in the folders', list(A) === 'index.html old' && list(B) === '', `${list(A)} | ${list(B)}`);
check('It lies in the CrewSync folder', existsSync(`${priv(project(A))}/room.json`));

for (const w of [ana, ben]) await w.win.evaluate(async () => { await window.crewsync.files.enable(true); await window.crewsync.files.setAuto(true); });
check('Files arrive', await until(() => existsSync(b('old/two.js')) && existsSync(b('index.html')), 15000), list(B));
check('Still only the project', list(B) === 'index.html old', list(B));
await wait(1500);
rmSync(a('old'), {recursive: true});
check('Deleted by Ana: gone at Ben too', await until(() => !existsSync(b('old/one.js')) && !existsSync(b('old/two.js')), 12000));
await btn(ben, 'Room').click();
check('The room says so', await seen(ben, /deleted 2 files/));
const points = await ben.win.evaluate(() => window.crewsync.files.view().then(v => v.restorePoints));
check('Ben has a restore point', points.some(p => /deleted/.test(p.label)), points[0]?.label);
check('The rest stays', existsSync(b('index.html')));

// A project of version 0.8.0: CrewSync's files are in the project.
await ana.app.close();
renameSync(priv(project(A)), a('.crewsync'));
const room = JSON.parse(readFileSync(a('.crewsync/room.json'), 'utf8')).roomId;
ana = await open(A);
check('An older project opens in its room', await seen(ana, 'Connected', 20000));
check('and is tidy now', list(A) === 'index.html' && JSON.parse(readFileSync(`${priv(project(A))}/room.json`, 'utf8')).roomId === room, list(A));

await btn(ana, 'project').click(); // the project's name, top left
const own = btn(ana, "This project's files");
check('The Projects page opens the folders', await own.waitFor({timeout: 6000}).then(() => true, () => false));
check('and shows where projects go', (await btn(ana, 'Open').count()) > 0);
await wait(500);
await ana.win.screenshot({path: `${EV}/clean-projects.png`});
await finish(ana, ben);
