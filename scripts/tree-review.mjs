// Proof for the live file tree and reviewing a teammate's change. Two real windows, no AI needed.
// Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${ROOT}/test-folders/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`}});
  return {app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const id = who => JSON.parse(readFileSync(`${ROOT}/test-folders/${who}/home/identity.json`, 'utf8')).id;

// Ana's project has a few files; Ben starts with the same App.tsx.
mkdirSync(`${P('ana')}/src/pages`, {recursive: true});
writeFileSync(`${P('ana')}/README.md`, '# Trip planner\n');
writeFileSync(`${P('ana')}/src/App.tsx`, "export default function App() {\n  return <h1>Trips</h1>;\n}\n");
writeFileSync(`${P('ana')}/src/pages/Trips.tsx`, 'export const Trips = () => null;\n');

const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await btn(ana, 'Invite').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await btn(ana, 'Done').click();
const ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});

// Ben's AI claims and edits Trips.tsx (sent the way his hooks would).
const room = JSON.parse(readFileSync(`${priv(P('ana'))}/room.json`, 'utf8'));
const post = (who, message) => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})});
await post('ben', {type: 'claim', paths: ['src/pages/Trips.tsx'], reason: 'trip filters', minutes: 20});
await post('ben', {type: 'activity', text: 'edited src/pages/Trips.tsx', ai: true});
await btn(ana, 'Project files').click();
const tree = await ana.win.getByText('Ben (test) claimed it: trip filters').waitFor({timeout: 15000}).then(() => true, () => false);
check("Ana's file tree shows Ben on Trips.tsx, opened down to it", tree && await ana.win.getByText('Trips.tsx', {exact: true}).isVisible());
await ana.win.screenshot({path: `${EV}/tree-ana.png`});
await ana.win.getByText("Show who's on which file").click();
await wait(500);
check('The switch hides who is on which file', (await ana.win.getByText('Ben (test) claimed it: trip filters').count()) === 0);
await ana.win.getByText("Show who's on which file").click();

// File sharing on both; Ben brings in Ana's files, then changes App.tsx.
for (const w of [ana, ben]) {
  await btn(w, 'File sharing').click();
  await btn(w, 'Share files').click().catch(() => w.win.getByText('Share files with this room').click());
  await wait(1500);
}
await ben.win.getByRole('button', {name: 'Bring in'}).first().waitFor({timeout: 20000});
while (await ben.win.getByRole('button', {name: 'Bring in'}).count()) { await ben.win.getByRole('button', {name: 'Bring in'}).first().click(); await wait(700); }
await wait(1500);
writeFileSync(`${P('ben')}/src/App.tsx`, "export default function App() {\n  return <h1>Trips with friends</h1>;\n}\n");
await ana.win.getByRole('button', {name: 'Review'}).first().waitFor({timeout: 20000});
await ana.win.getByRole('button', {name: 'Review'}).first().click();
const dlg = ana.win.getByRole('dialog');
const diff = await dlg.getByText('Trips with friends').first().waitFor({timeout: 10000}).then(() => true, () => false);
check("Review shows Ben's change line by line", diff && await dlg.getByText("Ben (test)'s change to src/App.tsx").isVisible());
await ana.win.screenshot({path: `${EV}/review-ana.png`});
await dlg.getByRole('button', {name: 'Say no, keep mine'}).click();
await wait(1500);
check('Saying no keeps Ana\'s file as it was', readFileSync(`${P('ana')}/src/App.tsx`, 'utf8').includes('<h1>Trips</h1>'));

await ben.app.close(); await ana.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
