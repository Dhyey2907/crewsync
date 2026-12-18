// Drives the real CrewSync window as a person: opens Notes, types a note, shares it,
// and saves a screenshot. Uses Playwright's Electron support.
import {_electron as electron} from 'playwright';
const [who = 'ana', text, shot] = process.argv.slice(2);
const base = `C:/dev/crewsync/test-folders/${who}`;
const app = await electron.launch({
  executablePath: 'C:/dev/crewsync/node_modules/electron/dist/electron.exe',
  args: ['.'],
  cwd: 'C:/dev/crewsync/apps/desktop',
  env: {...process.env, CREWSYNC_PROJECT: `${base}/project`, CREWSYNC_HOME: `${base}/home`},
  colorScheme: 'dark', // Playwright otherwise forces light mode on the window
});
const win = await app.firstWindow();
await win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await win.getByRole('button', {name: 'Notes', exact: true}).click();
// A secret is refused before it can be shared.
await win.getByRole('textbox', {name: 'New note'}).fill('the api key is sk-ant-abcdefghijklmnopqrstuvwxyz');
const blocked = await win.getByRole('button', {name: 'Share note'}).isDisabled();
await win.getByRole('radio', {name: 'Decision'}).click();
await win.getByRole('textbox', {name: 'New note'}).fill(text);
await win.getByRole('button', {name: 'Share note'}).click();
await win.getByText(text, {exact: true}).waitFor({timeout: 10000});
await win.waitForTimeout(500);
if (shot) await win.screenshot({path: shot});
console.log(`secret blocked: ${blocked}; note shown in the window: yes`);
await app.close();
