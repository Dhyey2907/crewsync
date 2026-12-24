// Proof for light mode and accent colours: every screen in light, with real terminal output, and a
// contrast check of all visible text in light and dark with every accent. No AI needed.
import {readFileSync, writeFileSync} from 'node:fs';
import {btn, check, EV, finish, fresh, home, host, join, post, project, seen, until, wait} from './g9-lib.mjs';
fresh('ana', 'ben');
for (const w of ['ana', 'ben']) writeFileSync(`${project(w)}/README.md`, '# Trip planner\n');
const ana = await host('ana', 'Ana (test)');
const ben = await join(ana, 'ben', 'Ben (test)');

const audit = w => w.win.evaluate(() => {
  const ctx = Object.assign(document.createElement('canvas'), {width: 1, height: 1}).getContext('2d', {willReadFrequently: true});
  const rgba = c => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bad = [];
  let n = 0;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || !el.checkVisibility({opacityProperty: true, visibilityProperty: true}) || el.closest('.xterm,[disabled],[aria-disabled=true],style,script')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue;
    const stack = [];
    for (let e = el; e; e = e.parentElement) stack.push(rgba(getComputedStyle(e).backgroundColor));
    let bg = [...(matchMedia('(prefers-color-scheme: dark)').matches ? [27, 27, 27] : [255, 255, 255]), 1];
    for (const c of stack.reverse()) bg = over(c, bg);
    const cs = getComputedStyle(el);
    const fg = over(rgba(cs.color), bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    n++;
    if (ratio < 4.5) bad.push(`${walk.currentNode.data.trim().slice(0, 30)}: ${ratio.toFixed(2)}`);
  }
  return {n, bad: [...new Set(bad)]};
});
const pick = async (w, label, option) => { await w.win.getByLabel(label).first().click(); await w.win.getByRole('option', {name: option, exact: true}).click(); await wait(400); };
const scheme = w => w.win.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

check('CrewSync still starts dark', await scheme(ana) === 'dark');
// Something on every screen.
await post('ben', {type: 'set_task', task: 'Trip filters', files: ['src/Trips.tsx']});
await post('ben', {type: 'ai_state', state: 'waiting', detail: 'wants to run npm test'});
await post('ana', {type: 'set_task', task: 'Map page', files: ['src/Map.tsx']});
await post('ana', {type: 'claim', paths: ['README.md'], reason: 'rewriting the intro', minutes: 20});
await post('ben', {type: 'add_note', kind: 'decision', text: 'Trips are sorted by date'});
await post('ben', {type: 'chat', text: 'Morning! I start on the filters.'});
await post('ben', {type: 'board_add', title: 'Empty state is blank', kind: 'bug'});
await post('ben', {type: 'handoff', to: JSON.parse(readFileSync(`${home('ana')}/identity.json`)).id, task: 'Finish the map', done: 'Markers', next: 'Zoom', files: []});

await btn(ana, 'App settings').click();
await pick(ana, 'Light or dark', 'Light');
check('Light turns the window light', await until(async () => await scheme(ana) === 'light'));
check("Ben's window stays dark", await scheme(ben) === 'dark');

// A terminal with every colour, then all screens.
if (await btn(ana, 'Show terminal').isVisible()) await btn(ana, 'Show terminal').click();
await wait(2500);
await ana.win.locator('.xterm').first().click();
await ana.win.keyboard.type('30..37 + 90..97 | % { Write-Host -NoNewline "$([char]27)[$($_)m color$_ $([char]27)[0m" }; Write-Host "$([char]27)[38;2;255;220;120m made for dark $([char]27)[0m"');
await ana.win.keyboard.press('Enter');
await wait(2000);
const term = () => ana.win.locator('.xterm').first().evaluate(e => getComputedStyle(e.querySelector('.xterm-viewport') ?? e).backgroundColor + ' ' + getComputedStyle(e.querySelector('.xterm-scrollable-element') ?? e).backgroundColor);
check('The terminal follows the look', /rgb\((241, 241, 241|251, 250, 247)\)/.test(await term()), await term());
await ana.win.screenshot({path: `${EV}/look-light-terminal.png`});
await btn(ana, 'Hide terminal').click();

const views = ['Chat', 'Notes', 'Project files', 'File sharing', 'Claims', 'App settings'];
let bad = [], n = 0;
const go = async (accent, mode, shots) => {
  for (const v of views) {
    await btn(ana, v).first().click(); await wait(350);
    const a = await audit(ana); n += a.n; bad.push(...a.bad.map(b => `${mode}/${accent}/${v}: ${b}`));
    if (shots) await ana.win.screenshot({path: `${EV}/look-${mode}-${v.toLowerCase().replace(' ', '-')}.png`});
  }
  for (const t of ['Board', 'Terminals', 'Room']) {
    await ana.win.getByRole('button', {name: new RegExp(`^${t}`)}).first().click(); await wait(350);
    const a = await audit(ana); n += a.n; bad.push(...a.bad.map(b => `${mode}/${accent}/${t}: ${b}`));
    if (shots) await ana.win.screenshot({path: `${EV}/look-${mode}-${t.toLowerCase()}.png`});
  }
};
await go('Violet', 'light', true);
for (const accent of ['Blue', 'Green', 'Rose', 'Amber']) {
  await btn(ana, 'App settings').first().click();
  await pick(ana, 'Accent colour', accent);
  const a = await audit(ana); n += a.n; bad.push(...a.bad.map(b => `light/${accent}: ${b}`));
  await ana.win.screenshot({path: `${EV}/look-light-${accent.toLowerCase()}.png`});
}
await pick(ana, 'Light or dark', 'Dark');
await go('Amber', 'dark', false);
check('All text has a contrast of at least 4.5', bad.length === 0, `${n} texts; ${[...new Set(bad)].slice(0, 25).join(' | ')}`);
check('The choice is kept for next time', JSON.parse(readFileSync(`${home('ana')}/laptop-settings.json`, 'utf8')).accent === 'amber');
await finish(ben, ana);
