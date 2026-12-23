// Sending room events to the crew's Discord or Slack channel. The host's app does the sending; the
// webhook address (which is a password in itself) stays on the host's laptop. The room only knows that a
// bridge is on, so everyone can see where public chat goes.
import {looksSecret, redactSecrets, stateFor, type RoomState} from './protocol';

export type BridgeService = 'discord' | 'slack';
export const BRIDGE_EVENTS = ['chat', 'people', 'tasks', 'handoffs', 'board', 'notes'] as const;
export type BridgeEvent = (typeof BRIDGE_EVENTS)[number];

/** What the room shows everyone about the bridge. It counts only while `by` is still the host. */
export type BridgeNotice = {service: BridgeService; chat: boolean; by: string};
export const activeBridge = (state: RoomState): BridgeNotice | null => (state.bridge && state.bridge.by === state.host ? state.bridge : null);

/** Which service a pasted webhook address belongs to, or null when it isn't one we send to. */
export function webhookService(address: string, allowLocal = false): BridgeService | null {
  let u: URL;
  try {
    u = new URL(address.trim());
  } catch {
    return null;
  }
  const local = allowLocal && u.protocol === 'http:' && u.hostname === '127.0.0.1';
  if ((u.protocol !== 'https:' && !local) || u.username || u.password || (!local && u.port) || u.search || u.hash) return null;
  if ((local || /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(u.hostname)) && /^\/api\/webhooks\/\d{5,30}\/[\w-]{20,120}$/.test(u.pathname)) return 'discord';
  if ((local || u.hostname === 'hooks.slack.com') && /^\/services\/T\w+\/B\w+\/\w{10,60}$/.test(u.pathname)) return 'slack';
  return null;
}

/** Things that are fine inside the room but not in another service: keys, sign-ins inside addresses, invite codes. */
export function hasOutsideSecret(text: string): boolean {
  return (
    !!looksSecret(text) ||
    redactSecrets(text) !== text ||
    /\/api\/webhooks\/\d+\/|hooks\.slack\.com\/services\//i.test(text) ||
    /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]*:[^\s/@]+@/i.test(text) || // name:password@ in an address
    /\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}\b/i.test(text) || // an invite or phone code
    /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}|\bglpat-[\w-]{15,}|\bnpm_[A-Za-z0-9]{30,}|\bgithub_pat_\w{20,}/.test(text) ||
    /\b(?:bearer|authorization)\b\s*:?\s*\S{12,}/i.test(text) ||
    // Long unbroken mixes of letters and digits are far more often a key than a word.
    (text.match(/[A-Za-z0-9+/_=-]{32,}/g) ?? []).some(w => /\d/.test(w) && /[a-z]/.test(w) && /[A-Z]/.test(w))
  );
}

const HELD_BACK = '(not shown here: it may contain something secret)';
/** One line, short, or a note instead of the text when it looks secret. */
function outside(text: string, max = 600): string {
  if (hasOutsideSecret(text)) return HELD_BACK;
  // eslint-disable-next-line no-control-regex
  const one = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/ {2,}/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/**
 * What happened between two states of the room, as plain lines for the channel. Only what the room shows
 * to everyone is looked at (`stateFor` with no reader), so private messages can't get here. Terminals,
 * file names, AI commands and AI chat backups are never used.
 */
export function bridgeLines(before: RoomState, after: RoomState, events: readonly BridgeEvent[]): string[] {
  const on = new Set(events);
  const a = stateFor(before, null);
  const b = stateFor(after, null);
  const lines: Array<{at: number; text: string}> = [];
  const add = (at: number, text: string) => lines.push({at, text});
  const name = (id: string) => outside(b.members.find(m => m.id === id)?.name ?? 'Someone', 60);
  const fresh = <T extends {id: string; at: number}>(now: T[] | undefined, was: T[] | undefined) => {
    const known = new Set((was ?? []).map(x => x.id));
    // Lists are capped: older entries can't come back, but don't rely on it.
    const newest = Math.max(0, ...(was ?? []).map(x => x.at));
    return (now ?? []).filter(x => !known.has(x.id) && x.at >= newest);
  };

  if (on.has('chat')) for (const c of fresh(b.chat, a.chat)) if (!c.to) add(c.at, `${name(c.by)}${c.ai ? "'s AI" : ''}: ${outside(c.text, 1200)}`);
  if (on.has('notes')) for (const n of fresh(b.notes, a.notes)) add(n.at, `${name(n.by)} wrote a note: ${outside(n.text)}`);
  if (on.has('people')) {
    for (const m of b.members) {
      const was = a.members.find(x => x.id === m.id);
      if (!m.hasLeft && (!was || was.hasLeft)) add(m.lastSeen, `${name(m.id)} joined the room`);
      if (m.hasLeft && was && !was.hasLeft) add(m.lastSeen, `${name(m.id)} is no longer in the room`);
    }
    if (b.host && a.host && b.host !== a.host) add(Date.now(), `${name(b.host)} is now the host`);
  }
  if (on.has('tasks'))
    for (const m of b.members) {
      const was = a.members.find(x => x.id === m.id);
      if (m.task && m.task !== was?.task) add(m.lastSeen, `${name(m.id)} is working on: ${outside(m.task)}`);
      else if (!m.task && was?.task && !m.hasLeft) add(m.lastSeen, `${name(m.id)} finished or stopped: ${outside(was.task)}`);
    }
  if (on.has('handoffs')) {
    for (const h of fresh(b.handoffs, a.handoffs)) add(h.at, `${name(h.from)} handed a task to ${name(h.to)}: ${outside(h.task)}`);
    for (const h of b.handoffs ?? []) {
      const was = (a.handoffs ?? []).find(x => x.id === h.id);
      if (was?.status === 'open' && h.status !== 'open') add(h.answeredAt ?? h.at, `${name(h.to)} ${h.status === 'accepted' ? 'took over' : 'turned down'}: ${outside(h.task)}`);
    }
  }
  if (on.has('board')) {
    for (const t of fresh(b.board, a.board)) add(t.at, `${name(t.by)} ${t.kind === 'bug' ? 'reported a bug' : 'added a task'}: ${outside(t.title)}`);
    for (const t of b.board ?? []) {
      const was = (a.board ?? []).find(x => x.id === t.id);
      if (was && was.status !== 'done' && t.status === 'done') add(t.doneAt ?? t.at, `${name(t.owner ?? t.by)} finished: ${outside(t.title)}`);
    }
  }
  return lines.sort((x, y) => x.at - y.at).map(l => l.text);
}

/** "@everyone" and friends must stay plain words: an invisible character after the @ breaks them. */
const noMentions = (s: string) => s.replace(/[@＠]/g, '@\u200b');

/** The body to post. Markup is escaped and mentions are switched off in the service's own way as well. */
export function webhookBody(service: BridgeService, lines: string[]): Record<string, unknown> {
  if (service === 'slack') {
    // In Slack only <...> makes a mention, a link or a channel; escaping these three characters is its own rule.
    const text = lines.map(l => noMentions(l).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).join('\n');
    return {text, mrkdwn: false, parse: 'none', link_names: false, unfurl_links: false, unfurl_media: false};
  }
  const content = lines.map(l => noMentions(l).replace(/[\\*`~|[\]<>]/g, '\\$&')).join('\n');
  return {content, username: 'CrewSync', allowed_mentions: {parse: []}, flags: 4}; // 4: no link previews
}

/** Groups waiting lines into messages that fit (Discord takes 2000 characters). */
export function batchLines(service: BridgeService, lines: string[], max = 1900): string[][] {
  const out: string[][] = [];
  let size = Infinity;
  for (const line of lines) {
    const body = webhookBody(service, [line]);
    const n = String(body.content ?? body.text).length + 1;
    if (size + n > max) {
      out.push([]);
      size = 0;
    }
    // A single line of only markup could double in length; cut it rather than have it refused.
    out[out.length - 1].push(n > max ? `${line.slice(0, Math.floor(max / 5) - 1)}…` : line);
    size += n;
  }
  return out;
}
