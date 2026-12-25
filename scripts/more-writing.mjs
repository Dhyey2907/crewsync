// With your AI: talking to it, a clearer message, tidy code, README, .env.example, and staying awake.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, ROOT, roomOf, standIn, typed, until, wait} from './_g2-common.mjs';
const text = (w, t, ms = 9000) => w.win.getByText(t).filter({visible: true}).first().waitFor({timeout: ms}).then(() => true, () => false);
const set = (w, c) => w.win.evaluate(c => window.crewsync.laptop.set(c), c);
const goto = async (w, name) => { await btn(w, name).or(w.win.getByRole('button', {name: new RegExp(`^${name}`)})).filter({visible: true}).first().click(); };
const prepare = async w => {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
};
const shot = async (w, n) => { await wait(400); await w.win.screenshot({path: `${EV}/writing-${n}.png`}); };
const step = async (w, name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); await shot(w, `failed-${name.replace(/ /g, '-')}`); await w.win.keyboard.press('Escape'); await w.win.keyboard.press('Escape'); } };

makeApp('wr-a', 5605);
const ENGINE = `${ROOT}/test-folders/speech-engine`;
const VOICE = `${ROOT}/test-folders/voices/ana.wav`;
const canTalk = existsSync(ENGINE) && existsSync(VOICE);
const ai = standIn({name: 'writing-bin', ask: `if (q.includes('<message>')) { console.log(JSON.stringify({result: '<rewritten>Make the header of public/index.html smaller.\\nOpen: how small?</rewritten>'})); process.exit(); } if (q.includes('README.md')) { console.log(JSON.stringify({result: '# Trip planner\\n\\nPlan a trip with friends.\\n\\n' + (q.includes('not-for-anyone') ? 'LEAKED' : 'Run npm run dev.')})); process.exit(); }`, onLine: "if (line.includes('work hard')) { let i = 0; const t = setInterval(() => { console.log('working ' + i++); if (i > 24) clearInterval(t); }, 700); }"});
const a = await open('wr-a', {CREWSYNC_LAYOUT: 'new', ...ai, ...(canTalk ? {CREWSYNC_SPEECH_DIR: ENGINE} : {})}, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(canTalk ? [`--use-file-for-fake-audio-capture=${VOICE}`] : [])]);
await prepare(a);
await createRoom(a, 'Ana');
const box = () => a.win.locator('[contenteditable="true"], textarea').filter({visible: true}).last();
const words = () => box().evaluate(e => e.value ?? e.innerText);

await step(a, 'a clearer message', async () => {
  await goto(a, 'Your AI');
  await box().click();
  await a.win.keyboard.type('the header its too big make it smaller pls');
  await btn(a, 'Make it clearer').click();
  check('The clearer words are in the box', await until(async () => (await words()).includes('Open: how small?'), 15000), (await words()).slice(0, 60));
  await shot(a, 'clearer');
  check('Nothing was sent to the terminal', !typed('wr-a').includes('LINE Make the header'));
  await btn(a, 'Put mine back').click();
  check('Your own words come back', await until(async () => (await words()).includes('its too big'), 5000));
  await box().fill('');
});
await step(a, 'talking', async () => {
  if (!canTalk) return check('Talking (skipped: no speech engine in test-folders)', true);
  await btn(a, 'Talk').click();
  check('The first time it explains itself', await text(a, /the sound is not kept/));
  await shot(a, 'talk');
  await btn(a, 'Start talking').click();
  check('Words appear in the box', await until(async () => /postgres/i.test(await words()), 45000), (await words()).slice(0, 80));
  await btn(a, 'Stop talking').click();
  await shot(a, 'talked');
  await wait(1500);
  await box().fill('');
});
await step(a, 'staying awake', async () => {
  const on = () => a.win.evaluate(() => window.crewsync.care.isAwake());
  // The first line starts the AI, the second is typed into it.
  await a.win.evaluate(() => window.crewsync.feedAi('mine', 'hello')).catch(() => {});
  await until(() => typed('wr-a').includes('START'), 12000);
  await wait(1500);
  await a.win.evaluate(() => window.crewsync.feedAi('mine', 'work hard')).catch(() => {});
  if (!(await until(() => typed('wr-a').includes('LINE work hard'), 12000))) check('The stand-in AI got the line', false);
  check('The laptop stays awake while the AI works', await until(on, 16000));
  check('And it says so', await text(a, 'Staying awake while your AI works'));
  await shot(a, 'awake');
  await set(a, {keepAwake: false});
  check('Off means off', !(await on()));
  await set(a, {keepAwake: true});
  check('It may sleep again afterwards', await until(async () => !(await on()), 45000));
});
await step(a, 'tidy code', async () => {
  writeFileSync(`${P('wr-a')}/messy.js`, 'const a = {b:"c"  };\nfunction  f( ){return a}\n');
  writeFileSync(`${P('wr-a')}/.prettierrc`, '{"singleQuote": true}');
  await goto(a, 'Project files');
  await a.win.getByText('messy.js').filter({visible: true}).first().click();
  await btn(a, 'Tidy up').click();
  const code = () => a.win.locator('.cm-content').innerText();
  check('The code is lined up the way the project says', await until(async () => (await code()).includes("{ b: 'c' }"), 10000), (await code()).slice(0, 60));
  await shot(a, 'tidy');
  await a.win.locator('.cm-content').click();
  await a.win.keyboard.press('Control+z');
  check('Ctrl+Z takes it back', await until(async () => (await code()).includes('{b:"c"  }'), 5000));
  await set(a, {tidyOnSave: true, autosave: false});
  await wait(500);
  await a.win.keyboard.press('Control+End');
  await a.win.keyboard.type('// end');
  await a.win.keyboard.press('Control+s');
  check('Saving tidies when you ask for it', await until(() => readFileSync(`${P('wr-a')}/messy.js`, 'utf8').includes("{ b: 'c' }"), 8000));
});
await step(a, 'names and README', async () => {
  writeFileSync(`${P('wr-a')}/config.js`, 'export const url = process.env.TRIPS_URL;\n');
  await goto(a, 'Project files');
  await btn(a, 'Make .env.example').click();
  const shown = await a.win.getByRole('textbox', {name: 'What the file will say'}).inputValue();
  check('It lists names, never values', shown.includes('TOKEN=\n') && shown.includes('TRIPS_URL=') && !shown.includes('not-for-anyone'));
  await shot(a, 'env');
  await btn(a, 'Save 2 names').click();
  check('The file is there', await until(() => existsSync(`${P('wr-a')}/.env.example`), 5000));
  await btn(a, 'Write a README').click();
  check('A draft opens', await text(a, 'Plan a trip with friends.', 20000));
  await shot(a, 'readme');
  check('Your AI saw no secrets', !(await a.win.getByText('LEAKED').count()));
  check('Nothing is saved yet', !existsSync(`${P('wr-a')}/README.md`));
  await btn(a, 'Save it').click();
  check('Until you say so', await until(() => existsSync(`${P('wr-a')}/README.md`), 5000));
});
await finish(a);
