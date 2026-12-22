// Milestone 4 proof: two CrewSync windows open at once (Ana and Ben). Each clicks
// "Start Claude Code", answers Claude's folder-trust question, types a task, and the
// other window should show their terminal and their steps live.
// Run from a folder where Playwright is installed:  node m4-two-windows.mjs
import {_electron as electron} from 'playwright';

const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EVID = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));

async function open(who) {
  const base = `${ROOT}/test-folders/${who}`;
  const app = await electron.launch({
    executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`,
    args: ['.'],
    cwd: `${ROOT}/apps/desktop`,
    colorScheme: 'dark',
    env: {
      ...process.env,
      CREWSYNC_PROJECT: `${base}/project`,
      CREWSYNC_HOME: `${base}/home`,
      // Test only: accept file edits without asking, so the run doesn't stop on a prompt.
      CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5',
      // Test only: pin the model the headless proofs used (the default here needs usage credits).
    },
  });
  const win = await app.firstWindow();
  await win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  return {who, app, win};
}

// Text currently drawn in this window's own terminal (the bottom panel).
const ownTerminalText = w => w.win.locator('.xterm-rows').last().innerText().catch(() => '');

async function startClaude(w, task) {
  await w.win.getByRole('button', {name: 'Start Claude Code'}).click();
  const term = w.win.locator('.xterm').last();
  // Wait for Claude's first screen; accept the folder-trust question if it appears.
  for (let i = 0; i < 60; i++) {
    const t = await ownTerminalText(w);
    if (/Yes, I trust this folder/.test(t)) {
      // "No, exit" is selected by default: move to "Yes, I trust this folder" first.
      await term.click();
      await w.win.keyboard.press('ArrowDown');
      await w.win.keyboard.press('Enter');
      await wait(3000);
      continue;
    }
    if (/for shortcuts|shift\+tab to cycle|Try "/.test(t) && !/trust this folder/.test(t)) break;
    await wait(1000);
  }
  await term.click();
  await w.win.keyboard.type(task, {delay: 15});
  await wait(500);
  await w.win.keyboard.press('Enter');
  await wait(4000);
  const after = await ownTerminalText(w);
  console.log(`${w.who}: task sent (shown in Claude: ${after.replace(/\s+/g, ' ').includes(task.slice(0, 24))})`);
}

const ana = await open('ana');
const ben = await open('ben');
console.log('both windows connected');

await startClaude(ana, "Add a short footer to src/pages/Home.tsx that says 'Made by the crew'.");
await startClaude(ben, 'Create src/lib/format.ts with a function formatRupees(n) that formats whole rupees like ₹1,200.');

// Let both Claudes work at the same time, then look at each window.
for (let t = 0; t < 12; t++) {
  await wait(10000);
  const log = await ben.win.getByText('Activity', {exact: true}).isVisible().catch(() => false);
  process.stdout.write(`.${log ? '' : '?'}`);
}
console.log();

for (const [w, other] of [[ben, 'Ana'], [ana, 'Ben']]) {
  await w.win.getByRole('button', {name: /^Room$/}).click();
  await wait(800);
  await w.win.screenshot({path: `${EVID}/m4-${w.who}-room.png`});
  await w.win.getByRole('button', {name: /^Terminals/}).click();
  await wait(1500);
  await w.win.screenshot({path: `${EVID}/m4-${w.who}-terminals.png`});
  const watched = await w.win.locator('.xterm-rows').first().innerText().catch(() => '');
  console.log(`${w.who}'s window shows ${other}'s terminal: ${watched.trim().length > 0} (${watched.replace(/\s+/g, ' ').slice(0, 160)}...)`);
}

// Stop both Claudes politely and close the windows.
for (const w of [ana, ben]) {
  await w.win.locator('.xterm').last().click();
  await w.win.keyboard.type('/exit', {delay: 20});
  await w.win.keyboard.press('Enter');
}
await wait(3000);
await ana.app.close();
await ben.app.close();
console.log('closed');
