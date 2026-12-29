// Notes of a call, with real speech: two windows, two voices, the real speech engine, and a real AI for the summary.
// The voices are made by Windows itself. The speech engine (80 MB) is fetched once through the app's own button.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readdirSync, readFileSync} from 'node:fs';
import {_electron as electron} from 'playwright-core';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, P, ROOT, roomOf, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';

const [A, B] = ['notes-a', 'notes-b'];
const SPEECH = `${ROOT}/test-folders/speech-engine`;
const VOICES = `${ROOT}/test-folders/voices`;
mkdirSync(VOICES, {recursive: true});
const voice = (name, who, text) => {
  const file = `${VOICES}/${name}.wav`;
  if (!existsSync(file)) execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; try { $s.SelectVoice('${who}') } catch {}; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${file}', $f); $p = New-Object System.Speech.Synthesis.PromptBuilder; $p.AppendText('${text}'); $p.AppendBreak([TimeSpan]::FromSeconds(4)); $s.Speak($p); $s.Dispose()`]);
  return file;
};
const sounds = {
  [A]: voice('ana', 'Microsoft Zira Desktop', 'We decided to use Postgres for the database.'),
  [B]: voice('ben', 'Microsoft David Desktop', 'I will write the login page before Friday.'),
};
const open = async who => {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, colorScheme: 'dark', cwd: `${ROOT}/apps/desktop`,
    args: [`--user-data-dir=${ROOT}/test-folders/${who}/profile`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${sounds[who]}`, process.env.CREWSYNC_ASAR ?? '.'],
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_NO_OPEN: '1', CREWSYNC_SPEECH_DIR: SPEECH, CREWSYNC_AI_ARGS: '--model haiku'}});
  const win = await app.firstWindow();
  win.setDefaultTimeout(9000);
  win.on('pageerror', e => console.log(`[${who}] page error: ${e.message}`));
  win.on('console', m => m.type() === 'error' && console.log(`[${who}] ${m.text().slice(0, 300)}`));
  return {who, app, win};
};
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const shot = (w, name) => w.win.screenshot({path: `${EV}/call-${name}.png`});
const file = who => { const d = `${priv(P(who))}/calls`; const f = existsSync(d) && readdirSync(d).find(f => f.endsWith('.md')); return f ? readFileSync(`${d}/${f}`, 'utf8') : ''; };

makeApp(A, 5561); makeApp(B, 5562);
const [a, b] = await Promise.all([open(A), open(B)]);
await createRoom(a, 'Ana'); await join(b, 'Ben', await invite(a));
await btn(a, 'Start a call').click();
await btn(b, 'Join call').click();
await btn(a, 'Take notes…').click();
await shot(a, 'ask');
const get = btn(a, 'Download it');
if (await get.isVisible()) {
  const t = Date.now();
  await get.click();
  await sees(a, /Downloading \d+%/);
  await shot(a, 'download');
  check('The speech engine arrives with one press', await until(async () => !(await a.win.getByText(/needs a free speech engine|Downloading/).count()), 150000), `${((Date.now() - t) / 1000) | 0} s`);
}
await btn(a, 'Ask everyone').click();
check('Ana waits for Ben', await sees(a, 'Notes start when Ben agrees.'));
check('Ben is asked', await sees(b, 'Ana would like to write down this call.'));
await wait(3000);
check('Nothing is written before Ben agrees', !file(A) && !file(B));
await btn(b, 'Look and agree…').click();
await shot(b, 'agree');
await btn(b, 'I agree').click();
check('Both see that notes are taken', (await sees(a, /Notes are being taken/)) && (await sees(b, /Notes are being taken/)));
const t = Date.now();
const hasBoth = who => /postgres/i.test(file(who)) && /log.?in page/i.test(file(who));
check('Both voices are written down on both laptops', await until(() => hasBoth(A) && hasBoth(B), 60000), `${((Date.now() - t) / 1000) | 0} s`);
check('Each line has the right name', /^Me: .*Postgres/im.test(file(A)) && /^Ben: .*log.?in page/im.test(file(A)) && /^Ana: .*Postgres/im.test(file(B)) && /^Me: .*log.?in page/im.test(file(B)));
check('The relay never got a word of it', !/postgres/i.test(JSON.stringify(await roomOf(A).state())));
await shot(a, 'running');
await btn(b, 'Stop the notes').click();
check('Ben stops it for both', await sees(a, 'Ben said no to notes from here on.'));
await wait(1000); // saving
const [n1, n2] = [file(A), file(B)];
await wait(12000); // each voice says its sentence every 7 seconds
check('After that nothing is added', file(A) === n1 && file(B) === n2);
console.log(n1.trim().split('\n').slice(2, 8).map(l => `  ${l}`).join('\n'));
await btn(a, 'Leave call').click();
await btn(a, /^Open the notes/).click();
await shot(a, 'notes');
await btn(a, 'Find decisions and tasks').click();
check('Her own AI finds the decision and the task', await until(async () => (await a.win.getByRole('checkbox').count()) >= 2, 90000));
await shot(a, 'found');
await btn(a, 'Add to the room').click();
const added = await until(async () => { const s = JSON.stringify(await roomOf(B).state()); return /postgres/i.test(s) && /log.?in page/i.test(s); });
check('What she picked is in the room for Ben', !!added);
await btn(a, 'Delete the notes').click();
check('Deleted means gone', await until(() => !file(A)) && !!file(B));
await finish(a, b);
