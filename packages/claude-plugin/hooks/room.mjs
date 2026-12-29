// Shared helpers for the CrewSync hooks. Plain Node, no dependencies, so the
// hooks start fast and work wherever Claude Code runs.
import {createHmac, randomBytes} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {privateDir} from './private-dir.mjs';

export async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  try {
    return JSON.parse(data || '{}');
  } catch {
    return {};
  }
}

/** The project folder that is in a room, searching up from `start`. */
export function findProject(start) {
  if (process.env.CREWSYNC_PROJECT) return resolve(process.env.CREWSYNC_PROJECT);
  let dir = resolve(start || process.cwd());
  for (;;) {
    if (existsSync(join(privateDir(dir), 'room.json'))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function loadRoom(project) {
  try {
    const raw = JSON.parse(readFileSync(join(privateDir(project), 'room.json'), 'utf8'));
    if (!raw.relay || !raw.roomId) return null;
    return {relay: String(raw.relay).replace(/\/+$/, ''), roomId: raw.roomId, sharing: raw.sharing !== false, aiBackup: raw.aiBackup === true, aiStatus: raw.aiStatus !== false};
  } catch {
    return null;
  }
}

export function loadIdentity() {
  const home = resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));
  try {
    const me = JSON.parse(readFileSync(join(home, 'identity.json'), 'utf8'));
    // The AI in use right now (set when CrewSync starts Gemini CLI, for example).
    if (process.env.CREWSYNC_AGENT) me.agent = process.env.CREWSYNC_AGENT;
    return me;
  } catch {
    return null;
  }
}

/** Whether a switch from App settings is on. They are on until the person turns them off. */
export function laptopSwitch(name) {
  const home = resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));
  try {
    return JSON.parse(readFileSync(join(home, 'laptop-settings.json'), 'utf8'))?.[name] !== false;
  } catch {
    return true;
  }
}

/** A switch that is off until this person turns it on. */
export function laptopChoice(name) {
  try {
    return JSON.parse(readFileSync(join(resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync')), 'laptop-settings.json'), 'utf8'))?.[name] === true;
  } catch {
    return false;
  }
}

/**
 * Which AI tool is running this hook. Claude Code is the default; Gemini CLI hooks pass --for=gemini.
 * The two read the same input fields but expect different answers.
 */
export const forGemini = process.argv.includes('--for=gemini');

/** Project-relative path with forward slashes, or null if outside the project. */
export function toProjectPath(project, file) {
  const abs = isAbsolute(file) ? file : resolve(project, file);
  const rel = relative(project, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel;
}

async function call(url, init, wait = 3000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), wait);
  try {
    const res = await fetch(url, {...init, signal: ctl.signal});
    return {status: res.status, body: await res.json().catch(() => null)};
  } finally {
    clearTimeout(t);
  }
}

/** The room's state. In an invite-only room, only members can read it, so pass who is asking. */
/** Proves to the relay that this laptop speaks for `me`: the same as packages/mcp/src/member-key.ts. */
export function memberKey(relay) {
  const home = resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));
  const file = join(home, 'member-secret');
  const read = () => {
    try {
      return readFileSync(file, 'utf8').trim();
    } catch {
      return '';
    }
  };
  if (!/^[0-9a-f]{64}$/.test(read())) {
    try {
      writeFileSync(file, randomBytes(32).toString('hex'), {flag: 'wx', mode: 0o600});
    } catch {
      // someone else just made it
    }
  }
  return createHmac('sha256', read()).update(relay.replace(/\/+$/, '').toLowerCase()).digest('hex');
}

export async function getState(room, me) {
  const who = me?.id ? `?member=${encodeURIComponent(me.id)}` : '';
  const r = await call(`${room.relay}/rooms/${room.roomId}/state${who}`, me?.id ? {headers: {'x-crewsync-key': memberKey(room.relay)}} : undefined);
  return r.status === 200 ? r.body : null;
}

/** Puts a question on this person's own phones and waits a while: {allow}, {none} without a phone, or {} for no answer yet. */
export async function ask(room, me, question) {
  const r = await call(`${room.relay}/rooms/${room.roomId}/phone-ask`, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-crewsync-key': memberKey(room.relay)},
    body: JSON.stringify({memberId: me.id, ...question}),
  }, 30_000);
  return r.body ?? {error: `status ${r.status}`};
}

/** Send one message as `me`; says hello first if the relay doesn't know us yet. */
export async function send(room, me, message) {
  const post = body =>
    call(`${room.relay}/rooms/${room.roomId}/send`, {
      method: 'POST',
      headers: {'content-type': 'application/json', 'x-crewsync-key': memberKey(room.relay)},
      body: JSON.stringify(body),
    });
  let r = await post({memberId: me.id, message});
  if (r.status === 403) {
    await post({memberId: me.id, message: {type: 'hello', version: 1, member: {id: me.id, name: me.name, agent: me.agent ?? 'claude-code'}}});
    r = await post({memberId: me.id, message});
  }
  return r.body?.replies ?? [];
}
