// Look check: goes through the running app in a window nobody sees, takes pictures on a phone and on a big screen,
// notes what is plainly broken, and leaves the judging to this person's own AI. It follows links and tabs, never
// buttons that could change something. Everything stays in .crewsync/look on this laptop.
import {BrowserWindow, session} from 'electron';
import {randomUUID} from 'node:crypto';
import {readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {cleanLine, localAddress} from '@crewsync/shared';
import {privateFolder, privatePath} from './private-folder';
import {chooseStops, lookPrompt, type LookPage} from './look-prompt';

const SIZES = [
  {name: 'phone', width: 390, height: 844},
  {name: 'desktop', width: 1280, height: 800},
] as const;
const PAGES = 8;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Runs in the page: what can be seen to be wrong without judging taste. */
const INSPECT = `(() => {
  const out = [], name = e => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/)[0] : '')).slice(0, 60);
  const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > w + 2) {
    const wide = [...document.body.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > w + 2; }).slice(-1)[0];
    out.push('The page is wider than the screen' + (wide ? ', because of ' + name(wide) : ''));
  }
  for (const i of [...document.images].filter(i => i.complete && !i.naturalWidth && i.getAttribute('src')).slice(0, 5)) out.push('A picture is missing: ' + i.getAttribute('src').slice(0, 80));
  const bare = [...document.querySelectorAll('button, a[href]')].filter(e => e.getClientRects().length && !e.innerText.trim() && !e.getAttribute('aria-label') && !e.title && !e.querySelector('img[alt]:not([alt=""]), svg title')).length;
  if (bare) out.push(bare + (bare === 1 ? ' button or link has' : ' buttons or links have') + ' no name');
  if (!document.body.innerText.trim() && !document.querySelector('img, canvas, svg, video')) out.push('The page is empty');
  return out;
})()`;
const LINKS = `[...document.querySelectorAll('a[href]')].map(a => ({href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 60)}))`;
const TABS = `[...document.querySelectorAll('[role=tab], nav button, aside button')].filter(b => b.getClientRects().length && !b.disabled).map(b => (b.innerText || b.getAttribute('aria-label') || '').trim().slice(0, 60))`;

export async function lookCheck(address: string, projectDir: string, isStopped: () => boolean): Promise<{ok: true; pages: LookPage[]; prompt: string} | {ok: false; error: string}> {
  const start = localAddress(address);
  if (!start) return {ok: false, error: 'Open your running app first'};
  const origin = new URL(start).origin;
  const ses = session.fromPartition(`crewsync-look-${randomUUID()}`);
  ses.setPermissionRequestHandler((_w, _p, answer) => answer(false));
  ses.on('will-download', e => e.preventDefault());
  ses.setCertificateVerifyProc((req, answer) => answer(localAddress(`https://${req.hostname}`) ? 0 : -3));
  let problems: string[] = [];
  const note = (s: string) => {
    const line = cleanLine(s, 200);
    if (line && problems.length < 12 && !problems.includes(line)) problems.push(line);
  };
  ses.webRequest.onBeforeRequest((d, answer) => answer({cancel: d.resourceType === 'mainFrame' && (!URL.canParse(d.url) || new URL(d.url).origin !== origin)}));
  ses.webRequest.onCompleted(d => d.statusCode >= 400 && note(`${d.statusCode} for ${d.url.replace(origin, '')}`));
  const win = new BrowserWindow({show: false, width: 1280, height: 800, webPreferences: {session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true}});
  const wc = win.webContents;
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({action: 'deny'}));
  wc.on('will-prevent-unload', e => e.preventDefault());
  wc.on('console-message', e => e.level === 'error' && note(`Error in the page: ${e.message}`));
  const run = <T,>(code: string, or: T): Promise<T> => Promise.race([wc.executeJavaScript(code, true).catch(() => or) as Promise<T>, wait(5000).then(() => or)]);
  const go = async (url: string) => {
    await Promise.race([wc.loadURL(url).catch(() => {}), wait(15_000)]);
    await wait(700);
  };
  try {
    const dir = privateFolder(projectDir, 'look');
    for (const f of readdirSync(dir)) if (/^\d+-(phone|desktop)\.jpg$/.test(f)) rmSync(join(dir, f), {force: true});
    const pages: LookPage[] = [];
    const look = async (title: string, path: string, open: () => Promise<void>) => {
      problems = [];
      const pictures: string[] = [];
      for (const s of SIZES) {
        if (isStopped()) return;
        win.setContentSize(s.width, s.height);
        await open();
        for (const p of await run<string[]>(INSPECT, [])) note(`${p} (${s.name})`);
        const shot = await wc.capturePage().catch(() => null);
        if (!shot || shot.isEmpty()) continue;
        const file = `${pages.length + 1}-${s.name}.jpg`;
        writeFileSync(join(dir, file), shot.resize({width: s.width}).toJPEG(80));
        pictures.push(privatePath(projectDir, 'look', file));
      }
      pages.push({title: cleanLine(title, 80) || path, path, pictures, problems});
    };
    await go(start);
    if (!(await run<boolean>('!!document.body', false)) || wc.getURL().startsWith('chrome-error')) return {ok: false, error: "The app isn't running at that address"};
    const stops = chooseStops(start, await run<Array<{href: string; text: string}>>(LINKS, []), await run<string[]>(TABS, []), PAGES - 1);
    await look(wc.getTitle() || 'First page', new URL(start).pathname, () => go(start));
    for (const s of stops) {
      if (isStopped()) return {ok: false, error: 'Stopped'};
      if ('href' in s) await look(s.text, new URL(s.href).pathname + new URL(s.href).search, () => go(s.href));
      else
        await look(s.tab, `${new URL(start).pathname} after pressing "${cleanLine(s.tab, 60)}"`, async () => {
          await go(start);
          await run(`[...document.querySelectorAll('[role=tab], nav button, aside button')].find(b => (b.innerText || b.getAttribute('aria-label') || '').trim().slice(0, 60) === ${JSON.stringify(s.tab)})?.click()`, null);
          await wait(600);
        });
    }
    if (isStopped()) return {ok: false, error: 'Stopped'};
    return {ok: true, pages, prompt: lookPrompt(pages)};
  } finally {
    win.destroy();
  }
}
