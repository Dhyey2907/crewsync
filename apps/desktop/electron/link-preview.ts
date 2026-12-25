// The title of a page someone linked to in chat. Off until the person switches it on, because this laptop then
// visits the page. It never reaches into the home or office network: every address is checked where the
// connection is made, also after a redirect, so a link can not be used to poke at a router or a dev server.
import {lookup as dnsLookup} from 'node:dns';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {isIP, type LookupFunction} from 'node:net';

export type LinkPreview = {title: string; about: string; site: string};

const MOST = 300_000; // bytes; the head of a page is near its start
const PATIENCE = 6000;
const REDIRECTS = 3;

/** Only addresses on the public internet. */
export function isPublicAddress(ip: string): boolean {
  const v4 = (s: string) => {
    const [a, b, c] = s.split('.').map(Number);
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // shared by providers
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  };
  if (isIP(ip) === 4) return v4(ip);
  if (isIP(ip) !== 6) return false;
  // 2000::/3 is the public part; the ranges in it that carry an old-style address inside are left out.
  const first = parseInt(ip.split(':')[0] || '0', 16);
  if (first < 0x2000 || first > 0x3fff || first === 0x2002) return false;
  return !/^2001:(0{0,4}:|db8:)/i.test(ip);
}

/** An address this laptop may visit for a preview, or null. */
export function previewUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  try {
    const u = new URL(raw);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.port || u.username || u.password) return null;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) ? !isPublicAddress(host) : !host.includes('.') || /\.(local|localhost|internal|lan|home|arpa|test)\.?$/i.test(host)) return null;
    return u;
  } catch {
    return null;
  }
}

export const publicOnly: LookupFunction = (host, options, done) => {
  dnsLookup(host, {all: true, family: (options as {family?: number}).family ?? 0}, (err, list) => {
    const all = Array.isArray(list) ? list : [];
    if (err || !all.length || !all.every(a => isPublicAddress(a.address))) return done(err ?? (new Error('not a public address') as NodeJS.ErrnoException), '', 4);
    if ((options as {all?: boolean}).all) (done as unknown as (e: null, l: typeof all) => void)(null, all);
    else done(null, all[0].address, all[0].family);
  });
};

const NAMED: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c'};
const words = (s: string, most: number) => {
  const plain = s
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{1,10}));/gi, (all, dec, hex, name) => {
      if (name) return NAMED[String(name).toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
    })
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > most ? `${plain.slice(0, most - 1).trimEnd()}\u2026` : plain;
};

/** What a page says about itself. */
export function readHead(html: string, host: string): LinkPreview | null {
  const meta: Record<string, string> = {};
  for (const tag of html.match(/<meta\s[^>]{1,3000}>/gi) ?? []) {
    const get = (n: string) => tag.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find(x => x !== undefined);
    const key = (get('property') ?? get('name') ?? '').toLowerCase();
    const value = get('content');
    if (key && value && !(key in meta)) meta[key] = value;
  }
  const title = words(meta['og:title'] ?? html.match(/<title[^>]*>([^<]{1,2000})/i)?.[1] ?? '', 140);
  if (!title) return null;
  return {title, about: words(meta['og:description'] ?? meta.description ?? '', 220), site: host.replace(/^www\./, '')};
}

type Page = {html: string} | {to: string} | null;
function visit(u: URL, lookup: LookupFunction): Promise<Page> {
  return new Promise(resolve => {
    const ask = u.protocol === 'https:' ? httpsRequest : httpRequest;
    const timer = setTimeout(() => (req.destroy(), resolve(null)), PATIENCE);
    const end = (p: Page) => (clearTimeout(timer), resolve(p));
    const req = ask(u, {lookup, agent: false, headers: {accept: 'text/html', 'accept-encoding': 'identity', 'user-agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)'}}, res => {
      const code = res.statusCode ?? 0;
      if (code >= 300 && code < 400 && res.headers.location) return void (res.destroy(), end({to: res.headers.location}));
      if (code !== 200 || !/^text\/html|^application\/xhtml/i.test(res.headers['content-type'] ?? '')) return void (res.destroy(), end(null));
      const parts: Buffer[] = [];
      let size = 0;
      const finish = () => {
        const data = Buffer.concat(parts);
        const set = (res.headers['content-type'] ?? '').match(/charset=["']?([\w-]+)/i)?.[1] ?? data.subarray(0, 2000).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8';
        let html: string;
        try {
          html = new TextDecoder(set).decode(data);
        } catch {
          html = data.toString('utf8');
        }
        end({html});
      };
      res.on('data', (d: Buffer) => {
        parts.push(d);
        if ((size += d.length) > MOST) (res.destroy(), finish());
      });
      res.on('end', finish);
      res.on('error', () => end(null));
    });
    req.on('error', () => end(null));
    req.end();
  });
}

export async function linkPreview(raw: unknown, lookup: LookupFunction = publicOnly): Promise<LinkPreview | null> {
  let u = previewUrl(raw);
  for (let i = 0; u && i <= REDIRECTS; i++) {
    const page = await visit(u, lookup);
    if (!page) return null;
    if ('html' in page) return readHead(page.html, u.hostname);
    try {
      u = previewUrl(new URL(page.to, u).href);
    } catch {
      return null;
    }
  }
  return null;
}

/** Remembers what it saw, so a chat full of links visits each page once. */
export class LinkPreviews {
  private seen = new Map<string, Promise<LinkPreview | null>>();
  constructor(private get: (url: string) => Promise<LinkPreview | null> = linkPreview) {}
  of(raw: unknown): Promise<LinkPreview | null> {
    const u = previewUrl(raw);
    if (!u) return Promise.resolve(null);
    u.hash = '';
    let p = this.seen.get(u.href);
    if (!p) {
      if (this.seen.size >= 200) this.seen.delete(this.seen.keys().next().value!);
      this.seen.set(u.href, (p = this.get(u.href).catch(() => null)));
    }
    return p;
  }
}
