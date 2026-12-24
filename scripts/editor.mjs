// Proof for the code editor: open, type, save, changes from outside, conflicts, claims, cursors, drafts. No AI needed.
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, EV, finish, fresh, home, host, idOf, join, open, post, project, seen, until, wait} from './g9-lib.mjs';
fresh('ana', 'ben');
const START = 'const trip = {\n  days: 3,\n  city: "Porto",\n};\n\nexport function cost(perDay) {\n  return trip.days * perDay;\n}\n';
for (const w of ['ana', 'ben']) {
  writeFileSync(`${project(w)}/trip.ts`, START);
  writeFileSync(`${project(w)}/notes.md`, '# Notes\r\none\r\n');
  writeFileSync(`${project(w)}/.env`, 'A=1\n');
}
writeFileSync(`${project('ana')}/picture.dat`, Buffer.from([1, 0, 2, 0, 255]));
const disk = (f, w = 'ana') => readFileSync(`${project(w)}/${f}`, 'utf8');
// These checks are about saving by hand; saving by itself is in eight.mjs.
for (const w of ['ana', 'ben']) { mkdirSync(home(w), {recursive: true}); writeFileSync(`${home(w)}/laptop-settings.json`, JSON.stringify({autosave: false})); }
let ana = await host('ana', 'Ana (test)');
const ben = await join(ana, 'ben', 'Ben (test)');
const openFile = async (w, f) => {
  // Other panels list file names too: only the Project files panel opens them.
  if (!(await w.win.getByText("Show who's on which file").first().isVisible())) { await btn(w, 'Project files').click(); await w.win.getByText('.env', {exact: true}).first().waitFor(); await wait(300); }
  await w.win.getByText(f, {exact: true}).locator('visible=true').first().click().catch(async e => { await w.win.screenshot({path: `${EV}/editor-stuck.png`}); throw e; });
};
const ed = (w, f) => w.win.locator(`[aria-label="Editing ${f}"]`);
const textIn = async (w, f) => (await ed(w, f).locator('.cm-line').allInnerTexts()).map(l => l.replace(/\n$/, '')).join('\n');
// The new layout shows one tool at a time at the right.
const back = async (w, f) => { if (!(await ed(w, f).first().isVisible()) && await btn(w, 'Editor').isVisible()) await btn(w, 'Editor').click(); };
const goTo = async (w, f, line) => { await back(w, f); await ed(w, f).locator('.cm-line').nth(line).click(); await w.win.keyboard.press('End'); };

await openFile(ana, 'trip.ts');
check('A click on a file opens it', await until(async () => (await ed(ana, 'trip.ts').count()) && (await textIn(ana, 'trip.ts')).includes('perDay')));
await goTo(ana, 'trip.ts', 1);
await ana.win.keyboard.type(' // three');
check('It says it is not saved, and the file is untouched', (await seen(ana, /Not saved yet/)) && disk('trip.ts') === START);
await ana.win.keyboard.press('Control+s');
check('Ctrl+S saves', await until(() => disk('trip.ts').includes('days: 3, // three')));
await openFile(ana, 'notes.md');
await goTo(ana, 'notes.md', 1); await ana.win.keyboard.type(' more'); await ana.win.keyboard.press('Control+s');
check('Windows line endings stay as they were', await until(() => disk('notes.md') === '# Notes\r\none more\r\n'), JSON.stringify(disk('notes.md')));
await openFile(ana, 'picture.dat');
check('A file that is not text is refused in words', await seen(ana, "This isn't a plain text file"));
await btn(ana, 'Close file').last().click();
const outside = await ana.win.evaluate(() => Promise.all(['../../ben/project/trip.ts', 'C:/Windows/win.ini', '.git/config', '.crewsync/room.json'].map(p => window.crewsync.editor.open(p))));
check('Nothing outside the project, or in its private folders, opens', outside.every(o => !o.ok), JSON.stringify(outside.map(o => o.ok)));

// Someone else (an AI, file sharing) changes the file.
await openFile(ana, 'trip.ts');
await post('ben', {type: 'activity', text: 'edited trip.ts'});
writeFileSync(`${project('ana')}/trip.ts`, disk('trip.ts').replace('"Porto"', '"Lisbon"'));
check('A change on disk comes in by itself, marked', await until(async () => (await textIn(ana, 'trip.ts')).includes('Lisbon') && (await ed(ana, 'trip.ts').locator('.cm-came-in').count()) === 1));
check('It says who made it', await seen(ana, "Ben (test)'s changes came in"));
await ana.win.screenshot({path: `${EV}/editor-came-in.png`});
await goTo(ana, 'trip.ts', 6); await ana.win.keyboard.type(' // mine');
writeFileSync(`${project('ana')}/trip.ts`, disk('trip.ts').replace('Lisbon', 'Faro'));
check('Changes in different places are combined', await until(async () => { const t = await textIn(ana, 'trip.ts'); return t.includes('Faro') && t.includes('// mine'); }));
await ana.win.keyboard.press('Control+s');
check('Saving keeps both', await until(() => disk('trip.ts').includes('Faro') && disk('trip.ts').includes('// mine')));

await goTo(ana, 'trip.ts', 2); await ana.win.keyboard.type(' // by Ana');
writeFileSync(`${project('ana')}/trip.ts`, disk('trip.ts').replace('"Faro",', '"Braga",'));
check('The same line on both sides asks', await seen(ana, 'This file changed on the same lines you are editing'));
await ana.win.screenshot({path: `${EV}/editor-conflict.png`});
await ana.win.keyboard.press('Control+s'); await wait(800);
check('Nothing is written over before the choice', disk('trip.ts').includes('Braga') && !disk('trip.ts').includes('by Ana'));
await btn(ana, 'Keep mine').click();
check('Keep mine saves mine and keeps a copy of theirs', await until(async () => { if (!disk('trip.ts').includes('by Ana')) return false; const n = await ana.win.getByText('is kept in').first().innerText().catch(() => ''); const f = n.split('is kept in ')[1]?.trim(); return f && existsSync(f) && readFileSync(f, 'utf8').includes('Braga'); }));
await goTo(ana, 'trip.ts', 2); await ana.win.keyboard.type('!');
writeFileSync(`${project('ana')}/trip.ts`, disk('trip.ts').replace('// by Ana', '// by AI'));
await seen(ana, 'This file changed on the same lines you are editing');
await btn(ana, 'Use the new version').click();
check('Use the new version shows theirs', await until(async () => (await textIn(ana, 'trip.ts')).includes('// by AI')));
await goTo(ana, 'trip.ts', 0); await ana.win.keyboard.press('Control+z');
check('And Ctrl+Z brings mine back', await until(async () => (await textIn(ana, 'trip.ts')).includes('// by Ana!')));
await ana.win.keyboard.press('Control+y'); await wait(300);

// Cursors: off until switched on, and never for files that aren't shared.
for (const w of [ana, ben]) { await btn(w, 'File sharing').click(); await btn(w, 'Share files').click(); }
await ben.win.getByRole('button', {name: /^Bring all \d+ in$/}).click();
check('What Ana saved reaches Ben through file sharing', await until(() => disk('trip.ts', 'ben') === disk('trip.ts')));
await ben.win.getByText('Bring in changes automatically').click(); await wait(500);
await openFile(ben, 'trip.ts');
check('Ben has the file open too', await until(() => ed(ben, 'trip.ts').count()));
await goTo(ana, 'trip.ts', 0); await ana.win.keyboard.type(' // shared'); await ana.win.keyboard.press('Control+s');
check('A save shows up in the file Ben has open', await until(async () => (await textIn(ben, 'trip.ts')).includes('// shared'), 20000));
await goTo(ana, 'trip.ts', 5); await wait(1500);
check('Nobody sees my cursor while the switch is off', !(await ben.win.locator('.cm-mate').count()));
await ana.win.getByRole('switch', {name: 'Show my crew where I am'}).first().click();
await goTo(ana, 'trip.ts', 5);
check('With it on, Ben sees where Ana is, with her name', await until(async () => (await ben.win.locator('.cm-mate-name').allInnerTexts()).join() === 'Ana (test)'));
await ben.win.screenshot({path: `${EV}/editor-cursor.png`});
await ana.win.evaluate(() => window.crewsync.editor.cursor({kind: 'cursor', path: '.env', line: 1, col: 0, toLine: 1, toCol: 0}));
check('In a file like .env she is nowhere', await until(async () => !(await ben.win.locator('.cm-mate').count())));
await goTo(ana, 'trip.ts', 4);
check('Back in the shared file she is there again', await until(() => ben.win.locator('.cm-mate').count()));
await ana.win.getByRole('switch', {name: 'Show my crew where I am'}).first().click();
check('Switching it off takes the cursor away', await until(async () => !(await ben.win.locator('.cm-mate').count())));

// Claims.
await post('ben', {type: 'claim', paths: ['trip.ts'], reason: 'moving things around', minutes: 5});
check('A file someone claimed says so', await seen(ana, 'Ben (test) claimed trip.ts'));
const before = await textIn(ana, 'trip.ts');
await ed(ana, 'trip.ts').locator('.cm-line').first().click(); await ana.win.keyboard.type('zzz'); await wait(300);
check('And can only be read', (await textIn(ana, 'trip.ts')) === before);
await ana.win.screenshot({path: `${EV}/editor-claimed.png`});
await post('ben', {type: 'release', paths: ['trip.ts']});
await until(async () => !(await ana.win.getByText('Ben (test) claimed trip.ts').count()));
await btn(ana, 'Claim for 30 min').first().click();
check('Claiming from the editor locks it for Ben', (await seen(ben, 'Ana (test) claimed trip.ts')) && await until(async () => (await ed(ben, 'trip.ts').getAttribute('contenteditable')) === 'false' || (await ed(ben, 'trip.ts').getAttribute('aria-readonly')) === 'true'));
await ben.win.screenshot({path: `${EV}/editor-claimed-ben.png`});

// Typed, not saved, and the app dies.
await openFile(ana, 'notes.md');
await goTo(ana, 'notes.md', 1); await ana.win.keyboard.type(' unsaved words'); await wait(1200);
const dead = new Promise(r => ana.app.process().once('exit', r));
await ana.app.evaluate(() => { setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50); }); await dead;
check('A crash leaves the file alone', !disk('notes.md').includes('unsaved'));
await wait(1500);
ana = await open('ana');
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await openFile(ana, 'notes.md');
check('What was typed is back after a crash', (await seen(ana, 'It is back here')) && (await textIn(ana, 'notes.md')).includes('unsaved words'));
await btn(ana, 'Close file').first().click();
check('Closing asks about what is not saved', await seen(ana, 'Save before closing?'));
await btn(ana, 'Throw away').click(); await wait(500);
await ana.win.evaluate(() => window.crewsync.laptop.set({colorMode: undefined, mode: 'light'}));
await openFile(ana, 'trip.ts'); await wait(1200);
await ana.win.screenshot({path: `${EV}/editor-light.png`});
await ana.win.evaluate(() => window.crewsync.laptop.set({editor: false})); await wait(500);
check('With the editor off, files do not open', !(await btn(ana, 'Editor').count()) && !(await ana.win.evaluate(() => window.crewsync.editor.open('trip.ts'))).ok);
await finish(ben, ana);
