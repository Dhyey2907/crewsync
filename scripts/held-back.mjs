// Proof for: ordinary code and .env.example reach the crew, a file with the real key is kept back and says so,
// a bare key can't be sent, the Git page makes a repository, and taking a task offers to start your AI. No AI needed.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, EV, finish, fresh, host, join, project, seen, until, wait} from './g9-lib.mjs';
const KEY = '0f3b9c1d2e4a5f60718293a4b5c6d7e8';
fresh('ana', 'ben');
const ana = await host('ana', 'Ana (test)');
const ben = await join(ana, 'ben', 'Ben (test)');
const page = (w, name) => w.win.getByRole('button', {name: new RegExp(`^${name}( \\d+)?$`)}).first().click();
const save = (name, text) => writeFileSync(`${project('ana')}/${name}`, text);
const bens = name => existsSync(`${project('ben')}/${name}`) && readFileSync(`${project('ben')}/${name}`, 'utf8');

save('.env', `WEATHER_API_KEY=${KEY}\n`);
for (const w of [ana, ben]) {
  await page(w, 'File sharing');
  await btn(w, 'Share files').click();
}
await ben.win.getByRole('switch', {name: /^Bring in changes automatically/}).click();
await wait(500);

save('server.mjs', 'const apiKey = loadApiKey();\nfetch(url + apiKey);\n');
save('.env.example', 'WEATHER_API_KEY=\n');
check('Code that loads a key reaches Ben', await until(() => bens('server.mjs'), 15000));
check('.env.example reaches Ben', await until(() => bens('.env.example'), 15000));
save('notes.md', `our key: ${KEY}\n`);
await page(ana, 'Room');
check('The Room page says a file did not go out', await seen(ana, /notes\.md did not go to your crew/));
await ana.win.screenshot({path: `${EV}/held-room.png`});
await btn(ana, 'See why').click();
check('File sharing says why without being opened first', await seen(ana, 'notes.md: contains a value from your .env file'));
await ana.win.screenshot({path: `${EV}/held-files.png`});
check('Ben has neither that file nor .env', !bens('notes.md') && !bens('.env'));
save('notes.md', 'our key is in .env\n');
check('It goes out once the key is gone, and the warning leaves', (await until(() => bens('notes.md'), 15000)) && (await until(async () => !(await ana.win.getByText(/notes\.md:/).count()))));

await page(ana, 'Chat');
const box = ana.win.getByRole('textbox', {name: 'Message the room'});
const refused = async text => {
  await box.fill(text);
  const said = await ana.win.getByText(/looks like (a key|a value from your \.env file)/).first().waitFor({timeout: 4000}).then(() => true, () => false);
  await box.press('Enter');
  await wait(700);
  await box.fill('');
  return said;
};
check('The key by itself is refused', await refused(KEY));
await box.fill(`use ${KEY}`);
await ana.win.screenshot({path: `${EV}/held-chat.png`});
check('An unknown key by itself is refused too', await refused('aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v'));
await box.fill('commit 087a2b1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b is fine');
await box.press('Enter');
await page(ben, 'Chat');
check('A commit id still goes through', await seen(ben, /commit 087a2b1f0e9d/));
check('Ben never saw a key', !(await ben.win.locator('body').innerText()).match(/0f3b9c1d|aB3dE5fG/));

await page(ana, 'Git');
await btn(ana, 'Make it a repository').waitFor();
await ana.win.screenshot({path: `${EV}/held-git-before.png`});
await btn(ana, 'Make it a repository').click();
check('The Git page shows the new repository at once', await seen(ana, 'On branch main'));
check('.env is left out of it', !(await ana.win.getByText('.env', {exact: true}).count()) && /^\.env$/m.test(readFileSync(`${project('ana')}/.gitignore`, 'utf8')));
await ana.win.screenshot({path: `${EV}/held-git-after.png`});

await page(ana, 'Board');
await btn(ana, 'Add a task').first().click();
await ana.win.getByRole('textbox', {name: 'Task', exact: true}).last().fill('Make the header smaller');
await btn(ana, 'Add it').click();
await btn(ana, 'Take it').first().click();
const start = ana.win.getByRole('dialog').getByText('Start your AI on this');
check('Taking a task offers to start your AI', await start.waitFor({timeout: 8000}).then(() => true, () => false));
await wait(400);
await ana.win.screenshot({path: `${EV}/held-take.png`});
await btn(ana, 'Not now').click();
check('Not now keeps the task yours', await btn(ana, 'Start my AI on it').isVisible());
await finish(ana, ben);
