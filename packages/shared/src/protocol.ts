// Message formats between the relay and everything that talks to it
// (the MCP server, the Claude Code hooks and the desktop app).
// Two people first, but nothing here assumes only two.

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
  hasLeft?: boolean; // left the room; kept only so their name shows in the history
  /** What this person's AI has used in its current session, as the AI tool reports it. */
  usage?: {costUSD?: number; tokens: number; at: number};
};

export type ChatMessage = {
  id: string;
  by: string; // member id
  text: string;
  at: number;
  ai?: boolean; // written by that person's AI (for example an @ai answer), not by them
  to?: string; // a private message: only the writer and this member see it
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
  inviteOnly?: boolean;
  allowed?: string[]; // member ids let in by an invite
  left?: string[]; // member ids who left; they need a new invite to come back
  host?: string; // member id of the host: the room's creator unless they handed it on
  hostOnlyInvites?: boolean; // only the host may make invite codes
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

// ---- client -> relay ----

export type ClientMessage =
  | {type: 'hello'; version: number; member: Pick<Member, 'id' | 'name' | 'agent'>}
  | {type: 'set_task'; task: string | null; files: string[]}
  | {type: 'claim'; paths: string[]; reason: string; minutes: number}
  | {type: 'release'; paths: string[]}
  | {type: 'add_note'; kind: NoteKind; text: string}
  | {type: 'activity'; text: string}
  | {type: 'handoff'; to: string; task: string; done: string; next: string; files: string[]}
  | {type: 'handoff_answer'; id: string; accept: boolean}
  | {type: 'term'; data: string} // a chunk of this person's terminal output, already redacted
  | {type: 'term_stop'} // this person stopped sharing their terminal
  | {type: 'peer'; to?: string; payload: PeerPayload} // passed straight to others (or one person); never stored
  | {type: 'chat'; text: string; ai?: boolean; to?: string}
  | {type: 'ai_backup'; lines: Array<{role: 'person' | 'ai'; text: string}>} // replaces this person's backup
  | {type: 'ai_backup_clear'}
  | {type: 'usage'; costUSD?: number; tokens: number}
  | {type: 'leave'} // stop being in this room: claims released, handoffs closed, reconnects refused
  | {type: 'remove_member'; member: string} // host only: take someone out of the room
  | {type: 'make_host'; member: string} // host only: hand hosting to someone else
  | {type: 'host_only_invites'; on: boolean} // host only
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
  | {type: 'removed'; by: string} // the host took you out of the room; your connection closes next
  | {type: 'pong'};

/** Most terminal output sent in one message, and kept per person for latecomers. */
export const TERM_CHUNK_LIMIT = 16_000;
export const TERM_BUFFER_LIMIT = 32_000;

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
      return {type: 'hello', version: Number(m.version) || 0, member: {id: mem.id as string, name: mem.name as string, agent: mem.agent as AgentKind}};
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
      return {type: 'activity', text: m.text as string};
    case 'handoff':
      if (!str(m.to, 64) || !str(m.task, 300) || !str(m.done, 2000) || !str(m.next, 2000) || !strArr(m.files)) return null;
      return {type: 'handoff', to: m.to as string, task: m.task as string, done: m.done as string, next: m.next as string, files: m.files as string[]};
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
    case 'chat':
      if (!str(m.text, 4000) || !(m.text as string).trim()) return null;
      if (m.to !== undefined && !str(m.to, 64)) return null;
      return {type: 'chat', text: m.text as string, ...(m.ai === true ? {ai: true} : {}), ...(typeof m.to === 'string' ? {to: m.to} : {})};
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
      return {type: 'usage', tokens: m.tokens, ...(m.costUSD !== undefined ? {costUSD: m.costUSD} : {})};
    case 'leave':
      return {type: 'leave'};
    case 'remove_member':
    case 'make_host':
      return str(m.member, 64) ? {type: m.type, member: m.member as string} : null;
    case 'host_only_invites':
      return typeof m.on === 'boolean' ? {type: 'host_only_invites', on: m.on} : null;
    case 'ping':
      return {type: 'ping'};
    default:
      return null;
  }
}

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
    [/\b(?:password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*\S{6,}/i, 'a password or key'],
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
    .replace(/\b((?:password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*)\S{6,}/gi, '$1[hidden]');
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
  /** "Tell me what you have": sent when someone connects or turns file sharing on. */
  | {kind: 'manifest_request'}
  /** The files this person shares, by hash. */
  | {kind: 'manifest'; files: FileEntry[]}
  /** "Send me these." */
  | {kind: 'file_request'; paths: string[]}
  /** One slice of one file version. prevHash is the version the sender changed (null if new to them). */
  | {kind: 'file'; path: string; hash: string; prevHash: string | null; size: number; chunk: number; chunks: number; data: string; reason: 'changed' | 'catch-up'};

/** sha256 hex is 64 characters; paths must stay inside the project. */
export function isSafeSharedPath(p: string): boolean {
  if (!p || p.length > 400 || p.includes('\0')) return false;
  const n = normalizePath(p);
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) return false;
  return !n.split('/').some(part => part === '..' || part === '');
}
