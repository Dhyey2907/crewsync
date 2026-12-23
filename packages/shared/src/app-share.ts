// "Share your running app": page requests from a teammate, passed through the room to one port on the
// sharer's laptop. The relay only passes these along (peer messages); both ends check what they get.
import {normalizePath} from './protocol';

export type AppRequest = {kind: 'app_req'; share: string; id: string; method: string; path: string; headers: Record<string, string>; body?: string};
export type AppResponse = {kind: 'app_res'; share: string; id: string; status: number; headers: Array<[string, string]>; chunk: number; chunks: number; data: string};
export type AppSharePayload =
  /** Sent when someone connects: "is anyone sharing their app?" */
  | {kind: 'app_ask'}
  /** Someone started (share id set) or stopped sharing. */
  | {kind: 'app_share'; share: string | null; title: string}
  | AppRequest
  /** One slice of an answer; the whole is gzip, then base64. */
  | AppResponse;

export const APP_REQUEST_LIMIT = 250_000; // bytes in one request (a form or a small upload)
export const APP_RESPONSE_LIMIT = 8_000_000; // bytes in one answer, before it is packed
export const APP_CHUNK = 192_000;
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9-]{4,64}$/.test(v);
const headerOk = (k: unknown, v: unknown) => str(k, 100) && /^[a-z0-9-]+$/.test(k) && str(v, 8000) && !/[\r\n\0]/.test(v);

/** Checks a message from another laptop; null unless it is one of ours and well-formed. */
export function parseAppPayload(raw: unknown): AppSharePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.kind) {
    case 'app_ask':
      return {kind: 'app_ask'};
    case 'app_share':
      if (!(m.share === null || isId(m.share)) || !str(m.title, 100)) return null;
      return {kind: 'app_share', share: m.share, title: m.title};
    case 'app_req': {
      const h = m.headers as Record<string, unknown> | null;
      if (!isId(m.share) || !isId(m.id) || !METHODS.includes(m.method as string)) return null;
      if (!str(m.path, 8000) || !h || typeof h !== 'object' || Object.keys(h).length > 60) return null;
      if (!Object.entries(h).every(([k, v]) => headerOk(k, v))) return null;
      if (m.body !== undefined && !str(m.body, APP_REQUEST_LIMIT * 1.4)) return null;
      return {kind: 'app_req', share: m.share, id: m.id, method: m.method as string, path: m.path, headers: h as Record<string, string>, ...(m.body ? {body: m.body as string} : {})};
    }
    case 'app_res': {
      const h = m.headers as Array<[unknown, unknown]>;
      if (!isId(m.share) || !isId(m.id) || !Number.isInteger(m.status) || (m.status as number) < 200 || (m.status as number) > 599) return null;
      if (!Array.isArray(h) || h.length > 60 || !h.every(x => Array.isArray(x) && headerOk(x[0], x[1]))) return null;
      if (!Number.isInteger(m.chunk) || !Number.isInteger(m.chunks) || !str(m.data, APP_CHUNK * 1.4)) return null;
      const [chunk, chunks] = [m.chunk as number, m.chunks as number];
      if (chunk < 0 || chunk >= chunks || chunks > Math.ceil(APP_RESPONSE_LIMIT / APP_CHUNK) + 1) return null;
      return {kind: 'app_res', share: m.share, id: m.id, status: m.status as number, headers: h as Array<[string, string]>, chunk, chunks, data: m.data};
    }
    default:
      return null;
  }
}

/**
 * May a teammate ask the shared app for this path? Development servers hand out more than the app: env
 * files, keys, the git folder, files elsewhere on the laptop, and "open this file in my editor". Those
 * are refused before the app is asked. Returns why, or null when it's fine.
 */
export function refusedAppPath(path: string, projectDir: string): string | null {
  if (!path.startsWith('/') || path.startsWith('//')) return 'not a path';
  if (/[^\x21-\x7e]/.test(path)) return 'badly written address';
  let p = path;
  // Decoded until nothing changes, so %252e%252e can't hide anything.
  for (let i = 0; i < 6; i++) {
    let next: string;
    try {
      next = decodeURIComponent(p);
    } catch {
      return 'badly written address';
    }
    if (next === p) break;
    if (i === 5) return 'badly written address';
    p = next;
  }
  if (/[\0\r\n]/.test(p)) return 'badly written address';
  const lower = p.replace(/\\/g, '/').toLowerCase();
  // The whole address is looked at, query included: some servers take a file name there.
  const parts = lower.split(/[/?&=#:]+/).filter(Boolean);
  if (parts.includes('..')) return 'leaves the app';
  if (parts.some(s => /^\.(env|git|ssh|aws|npmrc|netrc|crewsync|claude|gemini)/.test(s) || /\.(pem|key|p12|pfx|keystore)$/.test(s) || /^id_(rsa|ed25519|ecdsa)/.test(s))) return 'private file';
  if (/^\/(__open|__nextjs_|__inspect|__devtools|webpack-dev-server|_next\/mcp|__vite_|@id\/__x00__.*env)/.test(lower)) return 'development tool';
  if (lower.startsWith('/@fs/')) {
    const file = normalizePath(lower.slice(5).split(/[?#]/)[0]).replace(/^\/+/, '');
    const root = normalizePath(projectDir).toLowerCase().replace(/^\/+/, '');
    if (!file.startsWith(`${root}/`)) return 'file outside the project';
  }
  return null;
}

const SKIP_REQUEST = /^(host|connection|keep-alive|upgrade|transfer-encoding|te|trailer|content-length|accept-encoding|origin|referer|forwarded|x-forwarded-.*|x-real-ip|proxy-.*|sec-.*|x-crewsync-.*|expect)$/;
/** The headers of a page request that go along to the sharer's app. */
export function requestHeaders(h: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    const key = k.toLowerCase();
    const value = Array.isArray(v) ? v.join(', ') : v;
    if (value !== undefined && !SKIP_REQUEST.test(key) && headerOk(key, value) && Object.keys(out).length < 60) out[key] = value;
  }
  return out;
}

const KEEP_RESPONSE = ['content-type', 'cache-control', 'etag', 'last-modified', 'location', 'set-cookie', 'vary', 'content-language', 'content-disposition', 'content-security-policy', 'x-content-type-options'];
/** The headers of the app's answer that go back; addresses of the app itself become plain paths. */
export function responseHeaders(h: Record<string, string | string[] | undefined>, appOrigin: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const key of KEEP_RESPONSE) {
    const v = h[key];
    for (let value of v === undefined ? [] : Array.isArray(v) ? v : [v]) {
      if (key === 'location' && URL.canParse(value, appOrigin)) {
        const u = new URL(value, appOrigin);
        if (u.origin === new URL(appOrigin).origin) value = u.pathname + u.search + u.hash;
      }
      if (key === 'set-cookie') value = value.replace(/;\s*(domain=[^;]*|secure)(?=;|$)/gi, '');
      if (headerOk(key, value) && out.length < 60) out.push([key, value]);
    }
  }
  return out;
}

/** Hides keys that should never reach a browser. Login tokens stay: signing in to the shared app needs them. */
export function hideKeys(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[private key hidden]')
    .replace(/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/g, '[key hidden]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[key hidden]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, '[token hidden]')
    .replace(/\bxox[abposr]-[A-Za-z0-9-]{20,}/g, '[token hidden]');
}
