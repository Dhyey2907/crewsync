// Message formats between the relay and everything that talks to it
// (the MCP server, the Claude Code hooks and the desktop app).
// Two people first, but nothing here assumes only two.

import {AI_RECEIPTS, type AiReceipt} from './aiMessages';
import type {BridgeNotice, BridgeService} from './bridge';
import {parseReact, type Reactions, type ReactMessage} from './chat';
import {parsePollMessage, type Pin, type Poll, type PollMessage} from './polls';
import {parseProfileMessage, type PhotoMessage, type ProfileMessage} from './profile';
import {parseTrackingMessage, parseUsageSession, type Milestone, type RoomGoal, type Track, type TrackingMessage, type UsageSession} from './tracking';
import {parseIssueRef, type IssueRef} from './github';
import {parseGitStatus, type GitStatus, type GitStatusMessage} from './git-status';
import {parseGuardrailMessage, type AccessRequest, type AccessResult, type GuardrailMessage, type ProtectedPath, type RoomRules, type UndoRequest} from './guardrails';
import type {QualityPayload} from './quality';
import {isModel, type ModelName} from './models';
import {parseExtras, type CallMessage, type ExtrasMessage, type ExtrasState} from './extras';
import {SYSTEMS, type System} from './laptop';
import {parseTeamwork, type TeamworkMessage, type TeamworkState} from './teamwork';

export const PROTOCOL_VERSION = 1;

export type AgentKind =
  | 'claude-code'
  | 'gemini-cli'
  | 'opencode'
  | 'codex'
  | 'qwen-code'
  | 'goose'
  | 'aider'
  | 'other'
  | 'none';

/** One person (and their AI) in a room. */
export type Member = {
  id: string; // stable per laptop identity
  name: string;
  agent: AgentKind;
  task: string | null;
  files: string[]; // project-relative paths the AI is working on
  online: boolean;
  lastSeen: number; // ms since epoch
  system?: System; // Mac, Windows or Linux; missing for older versions of CrewSync
  hasLeft?: boolean; // left the room; kept only so their name shows in the history
  /** What this person's AI has used in its current session, as the AI tool reports it. */
  role?: string; // Frontend, Backend, Tests…: their AI is told, and the board offers them matching tasks first
  /** What this person's AI is doing right now, reported by its hooks. */
  ai?: AiState;
  stuck?: {text: string; at: number}; // their AI keeps failing at the same thing
  usage?: {costUSD?: number; tokens: number; at: number};
  status?: string; // a few words this person wrote, like "back at 6"
  photo?: string; // the version of their photo; the picture is asked for with get_photo
  git?: GitStatus; // branch and counts, only while this person shares them
};

/** A task or a bug on the room's board. */
/** picture: one of the room's pictures, on the laptop of whoever finished the task. */
export type Proof = {text?: string; picture?: string};

export type BoardTask = {
  id: string;
  title: string;
  detail?: string;
  kind: 'task' | 'bug';
  role?: string; // who it suits best
  status: 'todo' | 'doing' | 'done';
  owner?: string; // member id, while doing or once done
  by: string; // who put it on the board
  at: number;
  doneAt?: number;
  issue?: IssueRef; // comes from a GitHub issue: its text is a stranger's
  model?: ModelName; // a suggestion: whoever takes it decides
  result?: string; // what came out of it, in the words of whoever finished it
  pipe?: string; // the pipeline this is a step of
  proof?: Proof; // how whoever finished it knows that it works
  small?: boolean; // a tiny fix: goes to whichever AI takes small fixes and is free
  fixes?: string; // repairs this finished task, which was not right after all
  agent?: string; // the AI that finished it
  checks?: TaskCheck[]; // small steps to tick off
};
/** One step of a task. by: who ticked it. */
export type TaskCheck = {id: string; text: string; done: boolean; by?: string};
export const CHECK_LIMIT = 20;
export const CHECK_CHARS = 200;

const cleanChecks = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= CHECK_LIMIT && v.every(x => typeof x === 'string' && x.length <= CHECK_CHARS) ? (v as string[]).map(x => x.trim()).filter(Boolean) : null;

export const ROLES = ['Frontend', 'Backend', 'Tests', 'Design', 'Docs'] as const;

/** Files someone else is on that this person's files would clash with: the same file, or the same folder. */
export function clashes(state: RoomState, memberId: string, files: string[]): Array<{who: string; path: string; same: 'file' | 'folder'}> {
  const mine = files.map(f => normalizePath(f));
  const folder = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : null);
  const out: Array<{who: string; path: string; same: 'file' | 'folder'}> = [];
  const seen = new Set<string>();
  const theirs: Array<{who: string; path: string}> = [];
  for (const m of state.members) if (m.id !== memberId && !m.hasLeft) for (const f of m.files) theirs.push({who: m.id, path: f});
  for (const c of state.claims) if (c.owner !== memberId) theirs.push({who: c.owner, path: c.path});
  for (const t of theirs) {
    for (const f of mine) {
      const same = t.path === f ? 'file' : folder(t.path) && folder(t.path) === folder(f) ? 'folder' : null;
      const key = `${t.who}|${t.path}|${same}`;
      if (same && !seen.has(key)) {
        seen.add(key);
        out.push({who: t.who, path: t.path, same});
      }
    }
  }
  return out.sort((a, b) => (a.same === b.same ? 0 : a.same === 'file' ? -1 : 1));
}

export type AiStateName = 'thinking' | 'working' | 'waiting' | 'idle';
export type AiState = {state: AiStateName; detail?: string; at: number};

export type ChatMessage = {
  id: string;
  by: string; // member id
  text: string;
  at: number;
  ai?: boolean; // written by that person's AI (for example an @ai answer), not by them
  to?: string; // a private message: only the writer and this member see it
  thread?: string; // a reply: the id of the message that started the thread
  forAi?: string; // meant for this member's AI
  aiReceipt?: AiReceipt; // what became of it on that member's laptop
  reactions?: Reactions;
};

/** The last few turns of someone's AI chat, kept by the room only if they switched backups on. */
export type AiBackup = {at: number; lines: Array<{role: 'person' | 'ai'; text: string}>};

export type Claim = {
  path: string; // project-relative, forward slashes
  owner: string; // member id
  reason: string;
  expiresAt: number; // ms since epoch
};

export type NoteKind = 'decision' | 'discovery' | 'dont-redo';

export type Note = {
  id: string;
  kind: NoteKind;
  text: string;
  by: string; // member id
  at: number;
};

export type LogEntry = {
  id: string;
  by: string; // member id
  text: string;
  at: number;
};

/** A half-finished task passed from one person to another, with what the next AI needs to carry on. */
export type Handoff = {
  id: string;
  from: string; // member id
  to: string; // member id
  task: string;
  done: string; // what is finished so far
  next: string; // what is left to do
  files: string[]; // project-relative paths involved
  status: 'open' | 'accepted' | 'declined';
  at: number;
  answeredAt?: number;
  model?: ModelName; // a suggestion: the person whose AI it is decides
  pipe?: string; // the pipeline this is a step of
};

export type RoomState = {
  roomId: string;
  members: Member[];
  claims: Claim[];
  notes: Note[];
  handoffs: Handoff[]; // newest last, capped
  log: LogEntry[]; // newest last, capped
  chat?: ChatMessage[]; // newest last, capped
  backups?: Record<string, AiBackup>; // by member id
  /** Rooms made with "Create a room" only let in their creator and people with an invite. */
  closed?: boolean; // the host closed it for good; nothing is left in it
  inviteOnly?: boolean;
  allowed?: string[]; // member ids let in by an invite
  left?: string[]; // member ids who left; they need a new invite to come back
  host?: string; // member id of the host: the room's creator unless they handed it on
  board?: BoardTask[]; // the room's tasks and bugs, oldest first, capped
  hostOnlyInvites?: boolean; // only the host may make invite codes
  bridge?: BridgeNotice; // the host's app sends events to the crew's channel (never its address)
  pins?: Pin[]; // pinned chat messages (never private ones), capped
  polls?: Poll[]; // oldest first, capped
  goal?: RoomGoal;
  milestones?: Milestone[]; // newest last, capped
  track?: Track; // small daily totals, only while the host keeps them on
  rules?: RoomRules; // what the host wants every AI to follow
  protected?: ProtectedPath[]; // AIs may change these only after the host says OK
  access?: AccessRequest[]; // AIs asking to change something protected, newest last
  undos?: UndoRequest[]; // people asking each other to undo an AI's change, newest last
  extras?: ExtrasState; // shared skills, lent AIs, the project tour, the drawing board
  teamwork?: TeamworkState; // pipelines, expert questions, shared prompts, what people left unfinished
};

/**
 * What one member may see of the room: private messages between other people are left out.
 * Pass no member for a reader outside the room (open rooms only): then no private message is shown.
 */
export function stateFor(state: RoomState, memberId: string | null): RoomState {
  if (!state.chat?.some(c => c.to)) return state;
  return {...state, chat: state.chat.filter(c => !c.to || (memberId !== null && (c.to === memberId || c.by === memberId)))};
}

export const INVITE_HOURS = 24;

/** Invite codes look like TRIP-7K2-QX9: easy to read out, no 0/O or 1/I. */
export function isValidInviteCode(code: string): boolean {
  return /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/.test(code);
}
export function normalizeInviteCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{3})(.{3})$/, '$1-$2-$3');
}

/**
 * The code while it is being typed: the dashes come by themselves. A pasted invite link works too.
 * `before` is what was there, so a dash that was just deleted doesn't come straight back.
 */
export function typedInviteCode(text: string, before = ''): string {
  const link = text.match(/\/join\/([A-Za-z0-9-]+)/) ?? text.match(/[?&]code=([A-Za-z0-9-]+)/);
  const raw = (link ? link[1] : text).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const code = [raw.slice(0, 4), raw.slice(4, 7), raw.slice(7)].filter(Boolean).join('-');
  return (raw.length === 4 || raw.length === 7) && text.length > before.length ? `${code}-` : code;
}

/** The link people click: a small page on the relay that opens CrewSync with the code. */
export const inviteLink = (relay: string, code: string) => `${relay.replace(/\/+$/, '')}/join/${code}`;

/**
 * What a crewsync://join link asks for, or null if it isn't one we accept. The relay has to be https
 * (or this laptop, for development). Anyone can write such a link, so the app always asks before joining.
 */
export function parseAppLink(link: string): {code: string; relay: string} | null {
  let u: URL;
  let relay: URL;
  try {
    u = new URL(link);
    relay = new URL(u.searchParams.get('relay') ?? '');
  } catch {
    return null;
  }
  if (u.protocol !== 'crewsync:' || (u.hostname || u.pathname.replace(/\//g, '')) !== 'join') return null;
  const local = relay.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(relay.hostname);
  if ((relay.protocol !== 'https:' && !local) || relay.username || relay.password) return null;
  const code = normalizeInviteCode(u.searchParams.get('code') ?? '');
  return isValidInviteCode(code) ? {code, relay: relay.origin} : null;
}

// ---- client -> relay ----

export type ClientMessage =
  | {type: 'hello'; version: number; member: Pick<Member, 'id' | 'name' | 'agent' | 'system'>; key?: string} // key: proves it is them, never passed on
  | {type: 'set_task'; task: string | null; files: string[]}
  | {type: 'claim'; paths: string[]; reason: string; minutes: number}
  | {type: 'release'; paths: string[]}
  | {type: 'add_note'; kind: NoteKind; text: string}
  | {type: 'activity'; text: string; ai?: boolean} // ai: done by this person's AI, which is now working
  | {type: 'ai_state'; state: AiStateName | 'off'; detail?: string} // off: stop showing this AI's state
  | {type: 'handoff'; to: string; task: string; done: string; next: string; files: string[]; model?: ModelName}
  | TeamworkMessage
  | ExtrasMessage
  | {type: 'handoff_answer'; id: string; accept: boolean}
  | {type: 'term'; data: string} // a chunk of this person's terminal output, already redacted
  | {type: 'term_stop'} // this person stopped sharing their terminal
  | {type: 'peer'; to?: string; payload: PeerPayload} // passed straight to others (or one person); never stored
  | {type: 'chat'; forAi?: string; text: string; ai?: boolean; to?: string; thread?: string}
  | {type: 'ai_receipt'; id: string; receipt: AiReceipt} // only from the person whose AI it was for
  | ReactMessage
  | PollMessage
  | ProfileMessage
  | {type: 'ai_backup'; lines: Array<{role: 'person' | 'ai'; text: string}>} // replaces this person's backup
  | {type: 'ai_backup_clear'}
  | ({type: 'usage'; costUSD?: number; tokens: number} & UsageSession)
  | TrackingMessage
  | {type: 'leave'} // stop being in this room: claims released, handoffs closed, reconnects refused
  | {type: 'remove_member'; member: string} // host only: take someone out of the room
  | {type: 'board_add'; title: string; detail?: string; kind: 'task' | 'bug'; role?: string; issue?: IssueRef; model?: ModelName; small?: boolean; fixes?: string; checks?: string[]}
  | {type: 'board_check_add'; id: string; texts: string[]} // steps for a task
  | {type: 'board_check'; id: string; item: string; done: boolean}
  | {type: 'board_check_remove'; id: string; item: string}
  | {type: 'close_room'} // host only: everyone leaves and the relay forgets what was in it
  | {type: 'board_take'; id?: string} // no id: the next free task, matching this person's role first, bugs first
  | {type: 'board_done'; id: string; result?: string; proof?: Proof}
  | {type: 'board_drop'; id: string} // give a task back: it is free again
  | {type: 'board_remove'; id: string} // whoever added it, or the host
  | {type: 'set_role'; role: string | null; member?: string} // your own role; the host may set anyone's
  | {type: 'make_host'; member: string} // host only: hand hosting to someone else
  | {type: 'host_only_invites'; on: boolean} // host only
  | {type: 'bridge'; service: BridgeService | null; chat: boolean} // host only: tell everyone a bridge is on (null: off)
  | GitStatusMessage
  | GuardrailMessage
  | {type: 'ping'};

// ---- relay -> client ----

export type ClaimConflict = {path: string; owner: string; ownerName: string; reason: string; expiresAt: number};

export type ServerMessage =
  | {type: 'state'; state: RoomState}
  | {type: 'claim_result'; granted: string[]; conflicts: ClaimConflict[]}
  | {type: 'term'; from: string; data: string}
  | {type: 'term_stop'; from: string}
  | {type: 'peer'; from: string; payload: PeerPayload}
  | {type: 'error'; message: string}
  | PhotoMessage
  | AccessResult
  | {type: 'removed'; by: string; closed?: boolean} // the host took you out of the room; your connection closes next
  | {type: 'pong'};

/** Most terminal output sent in one message, and kept per person for latecomers. */
export const TERM_CHUNK_LIMIT = 16_000;
export const TERM_BUFFER_LIMIT = 32_000;
/** Every message of a shared terminal starts with its size. */
const TERM_START = /\x1b\[8;\d+;\d+t/;
/** The end of what a terminal sent, starting at a whole message: cut in the middle, it would draw rubbish. */
export function terminalEnd(data: string, limit = TERM_BUFFER_LIMIT): string {
  if (data.length <= limit) return data;
  const end = data.slice(-limit);
  const at = end.search(TERM_START);
  return at > 0 ? end.slice(at) : end;
}

export const LOG_LIMIT = 200;
export const MAX_CLAIM_MINUTES = 240;

/** Make a path comparable across Windows and macOS/Linux. */
export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').trim();
}

/** Room ids are short and URL-safe. */
export function isValidRoomId(id: string): boolean {
  return /^[A-Za-z0-9-]{3,64}$/.test(id);
}

export function parseClientMessage(raw: string): ClientMessage | null {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object' || typeof (msg as {type?: unknown}).type !== 'string') return null;
  const m = msg as Record<string, unknown>;
  const str = (v: unknown, max = 500) => typeof v === 'string' && v.length <= max;
  const strArr = (v: unknown) => Array.isArray(v) && v.length <= 200 && v.every(x => str(x, 400));
  switch (m.type) {
    case 'hello': {
      const mem = m.member as Record<string, unknown> | undefined;
      if (!mem || !str(mem.id, 64) || !str(mem.name, 60) || !str(mem.agent, 30)) return null;
      return {type: 'hello', version: Number(m.version) || 0, member: {id: mem.id as string, name: mem.name as string, agent: mem.agent as AgentKind, ...((SYSTEMS as readonly unknown[]).includes(mem.system) ? {system: mem.system as System} : {})}, ...(typeof m.key === 'string' && /^[0-9a-f]{64}$/.test(m.key) ? {key: m.key} : {})};
    }
    case 'set_task':
      if (!(m.task === null || str(m.task)) || !strArr(m.files)) return null;
      return {type: 'set_task', task: m.task as string | null, files: m.files as string[]};
    case 'claim':
      if (!strArr(m.paths) || !str(m.reason) || typeof m.minutes !== 'number') return null;
      return {type: 'claim', paths: m.paths as string[], reason: m.reason as string, minutes: m.minutes};
    case 'release':
      if (!strArr(m.paths)) return null;
      return {type: 'release', paths: m.paths as string[]};
    case 'add_note':
      if (!['decision', 'discovery', 'dont-redo'].includes(m.kind as string) || !str(m.text, 2000)) return null;
      return {type: 'add_note', kind: m.kind as NoteKind, text: m.text as string};
    case 'activity':
      if (!str(m.text)) return null;
      return {type: 'activity', text: m.text as string, ...(m.ai === true ? {ai: true} : {})};
    case 'ai_state':
      if (!['thinking', 'working', 'waiting', 'idle', 'off'].includes(m.state as string)) return null;
      if (m.detail !== undefined && !str(m.detail, 300)) return null;
      return {type: 'ai_state', state: m.state as AiStateName | 'off', ...(typeof m.detail === 'string' ? {detail: m.detail} : {})};
    case 'handoff':
      if (!str(m.to, 64) || !str(m.task, 300) || !str(m.done, 2000) || !str(m.next, 2000) || !strArr(m.files)) return null;
      return {type: 'handoff', to: m.to as string, task: m.task as string, done: m.done as string, next: m.next as string, files: m.files as string[], ...(isModel(m.model) ? {model: m.model} : {})};
    case 'handoff_answer':
      if (!str(m.id, 64) || typeof m.accept !== 'boolean') return null;
      return {type: 'handoff_answer', id: m.id as string, accept: m.accept};
    case 'term':
      if (typeof m.data !== 'string' || m.data.length > TERM_CHUNK_LIMIT) return null;
      return {type: 'term', data: m.data};
    case 'term_stop':
      return {type: 'term_stop'};
    case 'peer': {
      if (m.to !== undefined && !str(m.to, 64)) return null;
      const payload = m.payload as {kind?: unknown} | undefined;
      if (!payload || typeof payload !== 'object' || typeof payload.kind !== 'string') return null;
      if (raw.length > PEER_MESSAGE_LIMIT) return null;
      return {type: 'peer', ...(m.to ? {to: m.to as string} : {}), payload: payload as PeerPayload};
    }
    case 'ai_receipt':
      if (!str(m.id, 64) || !(AI_RECEIPTS as readonly unknown[]).includes(m.receipt)) return null;
      return {type: 'ai_receipt', id: m.id as string, receipt: m.receipt as AiReceipt};
    case 'chat':
      if (m.forAi !== undefined && !str(m.forAi, 64)) return null;
      if (!str(m.text, 4000) || !(m.text as string).trim()) return null;
      if (m.to !== undefined && !str(m.to, 64)) return null;
      if (m.thread !== undefined && !str(m.thread, 64)) return null;
      return {type: 'chat', text: m.text as string, ...(typeof m.forAi === 'string' ? {forAi: m.forAi} : {}), ...(m.ai === true ? {ai: true} : {}), ...(typeof m.to === 'string' ? {to: m.to} : {}), ...(typeof m.thread === 'string' ? {thread: m.thread} : {})};
    case 'react':
      return parseReact(m);
    case 'pin':
    case 'poll_add':
    case 'poll_vote':
    case 'poll_close':
    case 'poll_remove':
    case 'poll_to_note':
      return parsePollMessage(m);
    case 'set_status':
    case 'set_photo':
    case 'get_photo':
      return parseProfileMessage(m);
    case 'ai_backup': {
      const lines = m.lines as Array<{role?: unknown; text?: unknown}>;
      if (!Array.isArray(lines) || lines.length > 40) return null;
      if (!lines.every(l => (l.role === 'person' || l.role === 'ai') && str(l.text, 4000))) return null;
      return {type: 'ai_backup', lines: lines as Array<{role: 'person' | 'ai'; text: string}>};
    }
    case 'ai_backup_clear':
      return {type: 'ai_backup_clear'};
    case 'usage':
      if (typeof m.tokens !== 'number' || m.tokens < 0) return null;
      if (m.costUSD !== undefined && (typeof m.costUSD !== 'number' || m.costUSD < 0)) return null;
      return {type: 'usage', tokens: m.tokens, ...(m.costUSD !== undefined ? {costUSD: m.costUSD} : {}), ...parseUsageSession(m)};
    case 'leave':
    case 'close_room':
      return {type: m.type};
    case 'board_check_add': {
      const texts = cleanChecks(m.texts);
      return str(m.id, 64) && texts?.length ? {type: 'board_check_add', id: m.id as string, texts} : null;
    }
    case 'board_check':
      return str(m.id, 64) && str(m.item, 64) && typeof m.done === 'boolean' ? {type: 'board_check', id: m.id as string, item: m.item as string, done: m.done} : null;
    case 'board_check_remove':
      return str(m.id, 64) && str(m.item, 64) ? {type: 'board_check_remove', id: m.id as string, item: m.item as string} : null;
    case 'board_add':
      if (!str(m.title, 200) || !(m.title as string).trim() || (m.detail !== undefined && !str(m.detail, 2000))) return null;
      if (m.kind !== 'task' && m.kind !== 'bug') return null;
      if (m.role !== undefined && !str(m.role, 40)) return null;
      if (parseIssueRef(m.issue) === null) return null;
      if (m.checks !== undefined && !cleanChecks(m.checks)) return null;
      return {type: 'board_add', title: (m.title as string).trim(), kind: m.kind, ...(typeof m.detail === 'string' && m.detail.trim() ? {detail: m.detail.trim()} : {}), ...(typeof m.role === 'string' && m.role ? {role: m.role} : {}), ...(m.issue ? {issue: parseIssueRef(m.issue)!} : {}), ...(isModel(m.model) ? {model: m.model} : {}), ...(m.small === true ? {small: true} : {}), ...(typeof m.fixes === 'string' && str(m.fixes, 64) ? {fixes: m.fixes} : {}), ...(cleanChecks(m.checks)?.length ? {checks: cleanChecks(m.checks)!} : {})};
    case 'board_take':
      if (m.id !== undefined && !str(m.id, 64)) return null;
      return {type: 'board_take', ...(typeof m.id === 'string' ? {id: m.id} : {})};
    case 'board_done':
      if (m.result !== undefined && !str(m.result, 2000)) return null;
      return str(m.id, 64) ? {type: 'board_done', id: m.id as string, ...cleanProof(m.proof), ...(typeof m.result === 'string' && m.result.trim() ? {result: m.result.trim()} : {})} : null;
    case 'board_drop':
    case 'board_remove':
      return str(m.id, 64) ? {type: m.type, id: m.id as string} : null;
    case 'set_role':
      if (m.role !== null && !str(m.role, 40)) return null;
      if (m.member !== undefined && !str(m.member, 64)) return null;
      return {type: 'set_role', role: m.role === null || !(m.role as string).trim() ? null : (m.role as string).trim(), ...(typeof m.member === 'string' ? {member: m.member} : {})};
    case 'remove_member':
    case 'make_host':
      return str(m.member, 64) ? {type: m.type, member: m.member as string} : null;
    case 'host_only_invites':
      return typeof m.on === 'boolean' ? {type: 'host_only_invites', on: m.on} : null;
    case 'bridge':
      if (m.service !== null && m.service !== 'discord' && m.service !== 'slack') return null;
      return typeof m.chat === 'boolean' ? {type: 'bridge', service: m.service, chat: m.chat} : null;
    case 'git_status':
    case 'git_status_off':
      return parseGitStatus(m);
    case 'set_rules':
    case 'remove_note':
    case 'protect':
    case 'access_ask':
    case 'access_answer':
    case 'undo_ask':
    case 'undo_answer':
      return parseGuardrailMessage(m);
    case 'ping':
      return {type: 'ping'};
    default:
      return parseTrackingMessage(m) ?? parseTeamwork(m) ?? parseExtras(m);
  }
}

/** Names that say a secret follows: also inside longer ones, such as DB_PASSWORD or $env:API_KEY. */
export const SECRET_NAME = '(?:password|passwd|passphrase|pwd|secret|(?<![a-z])pass|api[_-]?key|access[_-]?key|private[_-]?key|token)';

/**
 * Catches text that looks like a key, token or password before it is shared.
 * Not perfect: a guard against accidents, not a security boundary.
 */
export function looksSecret(text: string): string | null {
  const checks: Array<[RegExp, string]> = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
    [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'an API key'],
    [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, 'an AWS key'],
    [/\bgh[pousr]_[A-Za-z0-9]{30,}\b/, 'a GitHub token'],
    [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
    [/\bAIza[0-9A-Za-z_-]{30,}\b/, 'a Google API key'],
    [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'a login token (JWT)'],
    [/\bgithub_pat_\w{20,}/, 'a GitHub token'],
    [/\bBearer [A-Za-z0-9._~+/=-]{16,}/i, 'a login token'],
    [/:\/\/[^\s/:@]*:[^\s/@]{3,}@/, 'a password in a web address'],
    [new RegExp(SECRET_NAME + String.raw`["'\`]?\s*(?:=>|:=|[:=])\s*\S{6,}`, 'i'), 'a password or key'],
  ];
  for (const [re, what] of checks) if (re.test(text)) return what;
  return null;
}

/**
 * Blanks out things that look like keys, tokens or passwords in terminal output
 * before it is shared. Like looksSecret, a guard against accidents, not a guarantee.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private key hidden]')
    .replace(/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, '[key hidden]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[key hidden]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, '[token hidden]')
    .replace(/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '[token hidden]')
    .replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[key hidden]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[token hidden]')
    .replace(/\bgithub_pat_\w{20,}/g, '[token hidden]')
    .replace(/(\bBearer )[A-Za-z0-9._~+/=-]{16,}/gi, '$1[hidden]')
    .replace(/(:\/\/[^\s/:@]*:)[^\s/@]{3,}(?=@)/g, '$1[hidden]')
    .replace(new RegExp(String.raw`(${SECRET_NAME}["'\`]?\s*(?:=>|:=|[:=])\s*)(?:"[^"\n]{4,}"|'[^'\n]{4,}'|\S{6,})`, 'gi'), '$1[hidden]');
}

// ---- file sharing between laptops (milestone 7) ----
// The relay only passes these along; it never stores or reads them.

/** Largest single message the relay accepts, and the file-content slice sent per message. */
export const PEER_MESSAGE_LIMIT = 400_000;
export const FILE_CHUNK_BYTES = 192_000;
/** Files bigger than this are not shared. */
export const FILE_SIZE_LIMIT = 2_000_000;

export type FileEntry = {path: string; hash: string; size: number};

export type PeerPayload =
  | CallMessage
  | import('./replay').ReplayMessage
  | import('./cursor').CursorMessage
  | import('./pair').PairMessage
  /** "Tell me what you have": sent when someone connects or turns file sharing on. */
  | {kind: 'manifest_request'}
  /** The files this person shares, by hash. */
  | {kind: 'manifest'; files: FileEntry[]}
  /** "Send me these." */
  | {kind: 'file_request'; paths: string[]}
  /** One slice of one file version. prevHash is the version the sender changed (null if new to them). */
  | {kind: 'file'; path: string; hash: string; prevHash: string | null; size: number; chunk: number; chunks: number; data: string; reason: 'changed' | 'catch-up'}
  /** An AI's change was undone and the file it had made is gone: `was` is the version that went. */
  | {kind: 'withdrawn'; files: Array<{path: string; was: string}>}
  /** Project health, dependency guard and bug snapshots (quality.ts). */
  | QualityPayload;

/** sha256 hex is 64 characters; paths must stay inside the project. */
export function isSafeSharedPath(p: string): boolean {
  if (!p || p.length > 400 || p.includes('\0')) return false;
  const n = normalizePath(p);
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) return false;
  return !n.split('/').some(part => part === '..' || part === '');
}

/** Proof that arrived in a message, or nothing: a task can always be finished without. */
function cleanProof(raw: unknown): {proof?: Proof} {
  const p = (raw ?? {}) as Record<string, unknown>;
  const text = typeof p.text === 'string' ? p.text.trim().slice(0, 1000) : '';
  const picture = typeof p.picture === 'string' && /^[0-9a-f]{32}$/.test(p.picture) ? p.picture : '';
  return text || picture ? {proof: {...(text ? {text} : {}), ...(picture ? {picture} : {})}} : {};
}
