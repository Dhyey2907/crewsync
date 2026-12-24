// What a connected phone may see and do. A phone acts as one person in one room, with fewer rights than
// their laptop: it reads this trimmed view, writes chat and answers handoffs. Nothing else is accepted.
import {activeBridge} from './bridge';
import {looksSecret, stateFor, type RoomState} from './protocol';

export const PHONE_CODE_MINUTES = 10;
/** A phone that hasn't been used for this long is disconnected. */
export const PHONE_IDLE_DAYS = 30;
export const PHONE_LIMIT = 5; // phones per person
export const PHONE_CHAT_CHARS = 2000;

/** What the app shows about a connected phone. Never contains its token. */
export type PhoneInfo = {id: string; name: string; connectedAt: number; lastSeen: number; online: boolean};

export type PhoneView = {
  asks?: PhoneAsk[];
  me: string;
  chatGoesTo?: 'Discord' | 'Slack'; // public chat is passed on to the crew's channel
  people: Array<{id: string; name: string; online: boolean; lastSeen: number; host: boolean; role?: string; task: string | null; ai?: {state: string; detail?: string; at: number}}>;
  chat: Array<{id: string; by: string; name: string; text: string; at: number; ai?: true; to?: string; toName?: string}>;
  /** Handoffs given to this person: open ones, and the last few they answered. */
  handoffs: Array<{id: string; from: string; task: string; done: string; next: string; status: 'open' | 'accepted' | 'declined'; at: number}>;
};

/** What this person's own AI wants to do and may not without an OK. Only their own phones see it; never stored. */
export type PhoneAsk = {id: string; title: string; detail: string; at: number};

/** Built field by field, so anything added to the room later stays off phones until someone decides otherwise. */
export function phoneView(full: RoomState, memberId: string): PhoneView {
  const state = stateFor(full, memberId); // leaves out other people's private messages
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'Someone who left';
  const mine = (state.handoffs ?? []).filter(h => h.to === memberId);
  return {
    me: memberId,
    people: state.members
      .filter(m => !m.hasLeft)
      .map(m => ({
        id: m.id,
        name: m.name,
        online: m.online,
        lastSeen: m.lastSeen,
        host: state.host === m.id,
        ...(m.role ? {role: m.role} : {}),
        task: m.task,
        ...(m.ai ? {ai: {state: m.ai.state, at: m.ai.at, ...(m.ai.detail ? {detail: m.ai.detail} : {})}} : {}),
      })),
    ...(activeBridge(state)?.chat ? {chatGoesTo: activeBridge(state)?.service === 'discord' ? ('Discord' as const) : ('Slack' as const)} : {}),
    chat: (state.chat ?? []).slice(-100).map(c => ({
      id: c.id,
      by: c.by,
      name: name(c.by),
      text: c.text,
      at: c.at,
      ...(c.ai ? {ai: true as const} : {}),
      ...(c.to ? {to: c.to, toName: name(c.to)} : {}),
    })),
    handoffs: [...mine.filter(h => h.status === 'open'), ...mine.filter(h => h.status !== 'open').slice(-5)].map(h => ({
      id: h.id,
      from: name(h.from),
      task: h.task,
      done: h.done,
      next: h.next,
      status: h.status,
      at: h.at,
    })),
  };
}

/** The only things a phone may ask for. */
export type PhoneMessage = {type: 'chat'; text: string; to?: string} | {type: 'handoff_answer'; id: string; accept: boolean} | {type: 'ask_answer'; id: string; allow: boolean} | {type: 'ping'};

/** Checks a phone's message and rebuilds it from known fields only. Null: refuse it. */
export function parsePhoneMessage(raw: unknown): PhoneMessage | null {
  if (typeof raw !== 'string' || raw.length > 12_000) return null;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'ping') return {type: 'ping'};
  if (m.type === 'chat') {
    if (typeof m.text !== 'string' || !m.text.trim() || m.text.length > PHONE_CHAT_CHARS) return null;
    if (m.to !== undefined && (typeof m.to !== 'string' || !m.to || m.to.length > 64)) return null;
    return {type: 'chat', text: m.text, ...(m.to ? {to: m.to as string} : {})};
  }
  if (m.type === 'ask_answer') {
    if (typeof m.id !== 'string' || m.id.length > 64 || typeof m.allow !== 'boolean') return null;
    return {type: 'ask_answer', id: m.id, allow: m.allow};
  }
  if (m.type === 'handoff_answer') {
    if (typeof m.id !== 'string' || m.id.length > 64 || typeof m.accept !== 'boolean') return null;
    return {type: 'handoff_answer', id: m.id, accept: m.accept};
  }
  return null;
}

/** A phone's name as its owner sees it in the app: plain text, short, nothing secret-looking. */
export function phoneName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 40) : '';
  return s && !looksSecret(s) ? s : 'Phone';
}

/** The address in the phone QR code. The code sits after #, which browsers never send to a server. */
export const phoneLink = (relay: string, code: string) => `${relay.replace(/\/+$/, '')}/phone#${code}`;
