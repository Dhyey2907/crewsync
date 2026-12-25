// "Many visitors": opens the person's own running app like many people at once and says how it copes. Only ever an
// address on this laptop, only opening pages, and never a link that logs out or deletes something.
import http from 'node:http';
import https from 'node:https';
import {localAddress} from '@crewsync/shared';
import {isRisky} from './link-check';

export type CrowdPage = {path: string; opened: number; failed: number; typical: number; slow: number; why?: string};
export type CrowdReport =
  | {ok: true; visitors: number; seconds: number; opened: number; failed: number; alone: number; typical: number; slow: number; pages: CrowdPage[]; verdict: 'fine' | 'slow' | 'errors'}
  | {ok: false; error: string};
export const CROWDS = [10, 50, 100];
const PAGES = 12;

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const middle = (all: number[], at: number) => (all.length ? Math.round([...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * at))]) : 0);

type Got = {ms: number; why?: string; text: string; type: string; to?: string};
function open(url: string, agent: http.Agent, keep = false): Promise<Got> {
  const at = performance.now();
  return new Promise(done => {
    let text = '';
    const end = (why?: string, r?: http.IncomingMessage) => done({ms: performance.now() - at, why, text, type: r?.headers['content-type'] ?? '', to: r?.headers.location});
    const req = (url.startsWith('https') ? https : http).get(url, {agent, headers: {accept: 'text/html,*/*'}, ...(url.startsWith('https') ? {rejectUnauthorized: false} : {})}, r => {
      r.on('data', (d: Buffer) => keep && text.length < 2_000_000 && (text += d.toString('utf8')));
      r.on('end', () => end((r.statusCode ?? 0) >= 400 ? `answered with an error (${r.statusCode})` : undefined, r));
      r.on('error', () => end('the answer broke off'));
    });
    req.setTimeout(15_000, () => req.destroy(new Error('late')));
    req.on('error', (e: Error & {code?: string}) => end(e.message === 'late' ? 'no answer within 15 seconds' : e.code === 'ECONNREFUSED' ? 'the app refused the visit' : 'the app dropped the visit'));
  });
}

/** Same-site links in a page's own text. Pages an app only draws in the browser are not in there. */
export function linksIn(html: string, page: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)[^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1].replace(/&amp;/g, '&');
    if (!URL.canParse(href, page)) continue;
    const u = new URL(href, page);
    u.hash = '';
    if (u.origin === new URL(page).origin && !isRisky(u.href, m[2])) out.add(u.href);
  }
  return [...out];
}

export async function manyVisitors(address: string, count: number, isStopped: () => boolean, ms = Number(process.env.CREWSYNC_CROWD_MS) || 10_000): Promise<CrowdReport> {
  const start = localAddress(address);
  if (!start) return {ok: false, error: 'Open your running app first. This only works on an app on this laptop.'};
  if (!CROWDS.includes(count)) return {ok: false, error: 'Pick 10, 50 or 100 visitors'};
  const agent = new (start.startsWith('https') ? https : http).Agent({keepAlive: true, maxSockets: Infinity}) as http.Agent;
  try {
    // One visitor alone first: which pages there are, and how fast it is with nobody else.
    const pages = [start.replace(/#.*$/, '')];
    const alone: number[] = [];
    for (let i = 0; i < pages.length && i < PAGES; i++) {
      if (isStopped()) return {ok: false, error: 'Stopped'};
      const r = await open(pages[i], agent, true);
      if (i === 0 && r.why && !/error \(/.test(r.why)) return {ok: false, error: "The app isn't running at that address"};
      if (r.to && pages.length < PAGES && URL.canParse(r.to, pages[i]) && new URL(r.to, pages[i]).origin === new URL(start).origin) pages.push(new URL(r.to, pages[i]).href);
      for (const l of /html/.test(r.type) ? linksIn(r.text, pages[i]) : []) if (pages.length < PAGES && !pages.includes(l)) pages.push(l);
      alone.push((await open(pages[i], agent)).ms); // the second time, so building the page once doesn't count
    }
    const seen = pages.map(() => ({ms: [] as number[], failed: 0, why: undefined as string | undefined}));
    const from = Date.now();
    await Promise.all(
      Array.from({length: count}, async (_, v) => {
        await wait(Math.random() * Math.min(1000, ms / 4)); // people don't all click in the same instant
        for (let n = v; Date.now() - from < ms && !isStopped(); n++) {
          const s = seen[n % pages.length];
          const r = await open(pages[n % pages.length], agent);
          s.ms.push(r.ms);
          if (r.why) (s.failed++, (s.why ??= r.why));
          await wait(200 + Math.random() * 600);
        }
      }),
    );
    if (isStopped()) return {ok: false, error: 'Stopped'};
    const all = seen.flatMap(s => s.ms);
    const failed = seen.reduce((n, s) => n + s.failed, 0);
    const one = middle(alone, 0.5);
    const slow = middle(all, 0.95);
    return {
      ok: true, visitors: count, seconds: Math.round((Date.now() - from) / 1000), opened: all.length, failed, alone: one, typical: middle(all, 0.5), slow,
      verdict: failed ? 'errors' : slow > 1000 && slow > one * 2 ? 'slow' : 'fine',
      pages: seen.map((s, i) => ({path: new URL(pages[i]).pathname + new URL(pages[i]).search, opened: s.ms.length, failed: s.failed, typical: middle(s.ms, 0.5), slow: middle(s.ms, 0.95), ...(s.why ? {why: s.why} : {})})).sort((a, b) => b.failed - a.failed || b.slow - a.slow),
    };
  } finally {
    agent.destroy();
  }
}
