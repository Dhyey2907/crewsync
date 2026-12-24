// Broken link finder: walks through the person's own running app in a window nobody sees and checks every link and
// picture. It only opens pages, never presses buttons, and leaves links that log out or delete something alone.
import {BrowserWindow, net, session, type Session} from 'electron';
import {randomUUID} from 'node:crypto';
import {cleanLine, localAddress} from '@crewsync/shared';

export type LinkProblem = {what: 'page' | 'site' | 'picture' | 'place' | 'empty'; target: string; text: string; page: string; why: string};
export type LinkReport = {ok: true; pages: number; links: number; pictures: number; problems: LinkProblem[]; left: number; noInternet: boolean} | {ok: false; error: string};
type Found = {links: Array<{href: string; raw: string; text: string}>; pictures: Array<{src: string; ok: boolean}>; ids: string[]; title: string};

const PAGES = 30;
const SITES = 80;
const LOOK = `({
  title: document.title + ' ' + (document.querySelector('h1')?.innerText ?? ''),
  links: [...document.querySelectorAll('a[href]')].slice(0, 500).map(a => ({href: a.href, raw: a.getAttribute('href'), text: (a.innerText || a.getAttribute('aria-label') || a.querySelector('img')?.alt || '').trim().slice(0, 60)})),
  pictures: [...document.images].filter(i => i.getAttribute('src') && !i.src.startsWith('data:')).map(i => ({src: i.src, ok: !i.complete || i.naturalWidth > 0})),
  ids: [...document.querySelectorAll('[id], a[name]')].slice(0, 5000).map(e => e.id || e.getAttribute('name')),
})`;
/** Opening these could change something. */
export const isRisky = (href: string, text: string) => /log-?_?out|sign-?_?out|delete|remove|destroy|unsubscribe|deactivate/i.test(`${href} ${text}`);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** What one status means, or null when the link is fine or it can't be told. */
export function whyBroken(status: number): string | null {
  if (status === 404 || status === 410) return 'There is nothing at this address';
  return status >= 500 ? `The app answers with an error (${status})` : null;
}
async function ask(ses: Session, url: string): Promise<number | 'gone' | 'quiet'> {
  const once = async (method: string) => {
    const stop = AbortSignal.timeout(8000);
    const r = await ses.fetch(url, {method, signal: stop, credentials: 'omit'});
    void r.body?.cancel().catch(() => {});
    return r.status;
  };
  try {
    const s = await once('HEAD');
    return s < 400 ? s : await once('GET'); // many servers don't know HEAD
  } catch (e) {
    return /NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|CONNECTION_REFUSED/.test(String(e)) ? 'gone' : 'quiet';
  }
}

export async function linkCheck(address: string, isStopped: () => boolean): Promise<LinkReport> {
  const start = localAddress(address);
  if (!start) return {ok: false, error: 'Open your running app first'};
  const origin = new URL(start).origin;
  const ses = session.fromPartition(`crewsync-links-${randomUUID()}`);
  ses.setPermissionRequestHandler((_w, _p, answer) => answer(false));
  ses.on('will-download', e => e.preventDefault());
  ses.setCertificateVerifyProc((req, answer) => answer(localAddress(`https://${req.hostname}`) ? 0 : -3));
  ses.webRequest.onBeforeRequest((d, answer) => answer({cancel: d.resourceType === 'mainFrame' && (!URL.canParse(d.url) || new URL(d.url).origin !== origin)}));
  let status = 0;
  ses.webRequest.onCompleted(d => void (d.resourceType === 'mainFrame' && (status = d.statusCode)));
  const win = new BrowserWindow({show: false, width: 1280, height: 900, webPreferences: {session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true}});
  const wc = win.webContents;
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({action: 'deny'}));
  wc.on('will-prevent-unload', e => e.preventDefault());
  const problems = new Map<string, LinkProblem>();
  const add = (p: LinkProblem) => problems.size < 200 && !problems.has(`${p.what} ${p.target}`) && problems.set(`${p.what} ${p.target}`, {...p, target: cleanLine(p.target.replace(origin, ''), 200), text: cleanLine(p.text, 60)});
  const bare = (u: string) => u.replace(/#.*$/, '');
  const ids = new Map<string, Set<string>>();
  const from = new Map<string, {page: string; text: string}>([[bare(start), {page: '/', text: 'First page'}]]);
  const places: Array<{url: string; id: string; page: string; text: string}> = [];
  const sites = new Map<string, {page: string; text: string}>();
  const pictures = new Set<string>();
  const queue = [bare(start)];
  let done = 0;
  let links = 0;
  try {
    while (queue.length && done < PAGES) {
      if (isStopped()) return {ok: false, error: 'Stopped'};
      const url = queue.shift()!;
      const at = from.get(url)!;
      status = 0;
      await Promise.race([wc.loadURL(url).catch(() => {}), wait(12_000)]);
      await wait(350); // what the page builds by itself
      const f = (await Promise.race([wc.executeJavaScript(LOOK, true).catch(() => null), wait(4000).then(() => null)])) as Found | null;
      if (done === 0 && (!f || wc.getURL().startsWith('chrome-error'))) return {ok: false, error: "The app isn't running at that address"};
      done++;
      const page = new URL(url).pathname;
      // Apps that draw pages themselves answer 200 for everything, so the page's own words count too.
      const why = whyBroken(status) ?? (f && done > 1 && /\b404\b|page not found/i.test(f.title) ? 'The page says it was not found' : null);
      if (why) add({what: 'page', target: url, text: at.text, page: at.page, why});
      if (!f || why) continue;
      ids.set(url, new Set(f.ids));
      for (const p of f.pictures) {
        pictures.add(p.src);
        if (!p.ok) add({what: 'picture', target: p.src, text: '', page, why: 'The picture does not load'});
      }
      for (const l of f.links) {
        links++;
        if (l.raw === '#' || l.raw === '') {
          add({what: 'empty', target: `${l.text || 'A link'} on ${page}`, text: l.text, page, why: 'The link goes nowhere yet'});
          continue;
        }
        if (!URL.canParse(l.href) || isRisky(l.href, l.text)) continue;
        const u = new URL(l.href);
        if (u.origin === origin) {
          const to = bare(l.href);
          if (u.hash.length > 1 && !/^#[!/]/.test(u.hash)) places.push({url: to, id: decodeURIComponent(u.hash.slice(1)), page, text: l.text});
          if (!from.has(to)) (from.set(to, {page, text: l.text}), queue.push(to));
        } else if (/^https?:$/.test(u.protocol) && !sites.has(bare(l.href))) sites.set(bare(l.href), {page, text: l.text});
      }
    }
    for (const p of places) if (ids.has(p.url) && p.id !== 'top' && !ids.get(p.url)!.has(p.id)) add({what: 'place', target: `${p.url}#${p.id}`, text: p.text, page: p.page, why: 'That place on the page does not exist'});
    // Pages beyond the first ones are only asked for, and other sites are asked whether the address exists.
    const isOnline = net.isOnline();
    const rest = [...queue.map(u => ({u, what: 'page' as const, ...from.get(u)!})), ...(isOnline ? [...sites].slice(0, SITES).map(([u, a]) => ({u, what: 'site' as const, ...a})) : [])];
    const left = Math.max(0, sites.size - (isOnline ? SITES : 0)) + Math.max(0, queue.length - 200);
    await Promise.all(
      Array.from({length: 6}, async () => {
        for (let r = rest.shift(); r && !isStopped(); r = rest.shift()) {
          const s = await ask(ses, r.u);
          const why = s === 'gone' ? 'The site cannot be found' : s === 'quiet' ? null : r.what === 'site' ? (s === 404 || s === 410 ? whyBroken(s) : null) : whyBroken(s);
          if (why) add({what: r.what, target: r.u, text: r.text, page: r.page, why});
        }
      }),
    );
    if (isStopped()) return {ok: false, error: 'Stopped'};
    return {ok: true, pages: done, links, pictures: pictures.size, problems: [...problems.values()], left, noInternet: !isOnline && sites.size > 0};
  } finally {
    win.destroy();
  }
}
