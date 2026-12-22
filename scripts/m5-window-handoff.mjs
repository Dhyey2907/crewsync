// Milestone 5 window check: Ana hands her task off with the dialog, Ben takes it over with the button.
// Run from a folder where Playwright is installed.
import {_electron as electron} from 'playwright';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
async function open(who) {
  const base = `${ROOT}/test-folders/${who}`;
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${base}/project`, CREWSYNC_HOME: `${base}/home`}});
  const win = await app.firstWindow();
  await win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  return {app, win};
}
const ana = await open('ana');
const ben = await open('ben');
await ana.win.getByRole('button', {name: 'Hand off my task'}).click();
await ana.win.getByRole('textbox', {name: "What's done"}).fill('Route and empty page component exist.');
await ana.win.getByRole('textbox', {name: "What's next"}).fill('Show the trip title, dates and budget; add a back link.');
await ana.win.waitForTimeout(400);
await ana.win.screenshot({path: `${ROOT}/test-folders/evidence/m5-ana-dialog.png`});
await ana.win.getByRole('dialog').getByRole('button', {name: 'Hand off', exact: true}).click();
await ben.win.getByText('handed you "Trip detail page"').waitFor({timeout: 10000});
await ben.win.getByRole('button', {name: 'Take it over'}).click();
await ben.win.getByText('handed you "Trip detail page"').waitFor({state: 'detached', timeout: 10000});
await ben.win.waitForTimeout(600);
await ben.win.screenshot({path: `${ROOT}/test-folders/evidence/m5-ben-took-over.png`});
const state = await fetch('http://127.0.0.1:8787/rooms/m5-room/state').then(r => r.json());
const benM = state.members.find(m => m.id === 'test-ben');
const claim = state.claims.find(c => c.path === 'src/pages/Trip.tsx');
console.log(`Ben's task: ${benM.task} | claim on src/pages/Trip.tsx now held by: ${claim?.owner}`);
await ana.app.close();
await ben.app.close();
