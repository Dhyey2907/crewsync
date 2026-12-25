// The room's rules, kept apart from Cloudflare so they can be tested in plain Node.
import {setBridge} from './bridge';
import {
  LOG_LIMIT,
  terminalEnd,
  CHECK_LIMIT, looksSecret,
  MAX_CLAIM_MINUTES,
  normalizePath,
  sameIssue,
  type ClaimConflict,
  type ClientMessage,
  type Member,
  type RoomState,
  type ServerMessage,
} from '@crewsync/shared';
import {react, threadFor} from './chat';
import {handlePoll, trimChat} from './polls';
import {handleProfile, Photos} from './profile';
import {countActivity, countFinished, countHandoff, countUsage, forgetUsage, handleTracking, rememberTask, worked} from './tracking';
import {setGitStatus} from './git-status';
import {forgetMember, guardrails} from './guardrails';
import {endLends, handleExtras} from './extras';
import {captureLeaving, handleTeamwork, syncPipelines} from './teamwork';

/** What handle() returns: replies to send, who this connection now belongs to, and anyone to disconnect. */
export type Handled = {replies: Reply[]; memberId: string | null; close?: string; closeAll?: string[]};

export type Reply = {to: 'sender' | 'all' | 'others' | {member: string}; msg: ServerMessage};

const NOTE_LIMIT = 300;
const HANDOFF_LIMIT = 100;
const CHAT_LIMIT = 300;
const BACKUP_CHARS = 16_000;
const BOARD_LIMIT = 300;
let counter = 0;
const newId = (now: number) => `${now.toString(36)}-${(counter++).toString(36)}`;

export class RoomCore {
  state: RoomState;
  /** Recent terminal output per person: memory only, never saved, gone when the relay restarts. */
  terms = new Map<string, string>();
  photos = new Photos();
  /** For the teamwork rules: the time of the message being handled, new ids, and the room's log. */
  private now = 0;
  private tools = {newId: () => newId(this.now), log: (by: string, text: string) => this.log(by, text, this.now)};

  constructor(roomId: string, saved?: RoomState) {
    this.state = saved ?? {roomId, members: [], claims: [], notes: [], handoffs: [], log: []};
    this.state.handoffs ??= []; // rooms saved before handoffs existed
    this.state.allowed ??= [];
    this.state.chat ??= [];
    this.state.backups ??= {};
    this.state.left ??= [];
    this.state.board ??= [];
    // Rooms made before hosts existed: the earliest person still in the room hosts it.
    if (!this.state.host || !this.isMember(this.state.host)) this.state.host = this.state.members.find(m => !m.hasLeft)?.id;
  }

  isHost(id: string): boolean {
    return this.state.host === id;
  }

  /** May this member make invite codes? */
  mayInvite(id: string): string | null {
    if (this.state.closed) return 'This room was closed by its host.';
    if (!this.isMember(id)) return 'Only people in the room can invite others';
    if (this.state.hostOnlyInvites && !this.isHost(id)) return 'Only the host can invite people to this room';
    return null;
  }

  /**
   * Take someone out of the room (they left, or the host removed them): claims released, open handoffs
   * closed, terminal and backup dropped, and they need a new invite to come back. If they hosted the room,
   * hosting passes to whoever has been in it longest, preferring people online.
   */
  private drop(id: string, now: number) {
    endLends(this.state, id);
    const m = this.member(id)!;
    captureLeaving(this.state, m, 'left', now);
    Object.assign(m, {hasLeft: true, online: false, task: null, files: [], lastSeen: now});
    this.state.claims = this.state.claims.filter(c => c.owner !== id);
    for (const h of this.state.handoffs) {
      if (h.status === 'open' && (h.from === id || h.to === id)) {
        h.status = 'declined';
        h.answeredAt = now;
      }
    }
    for (const t of this.state.board!) {
      if (t.status === 'doing' && t.owner === id) {
        t.status = 'todo';
        delete t.owner;
      }
    }
    for (const s of this.state.extras?.swaps ?? []) if (s.state === 'waiting' && (s.from === id || s.to === id)) Object.assign(s, {state: 'no', answeredAt: now});
    forgetMember(this.state, id);
    this.terms.delete(id);
    delete this.state.backups![id];
    delete m.usage;
    forgetUsage(this.state, id);
    delete m.ai;
    this.photos.set(id, null);
    delete m.photo;
    delete m.status;
    delete m.git;
    this.state.allowed = this.state.allowed!.filter(x => x !== id);
    if (!this.state.left!.includes(id)) this.state.left!.push(id);
    if (this.state.host === id) {
      const rest = this.state.members.filter(x => !x.hasLeft);
      const next = rest.find(x => x.online) ?? rest[0];
      this.state.host = next?.id;
      if (next) this.log(next.id, 'is now the host', now);
    }
  }

  /** Turn a new, empty room into an invite-only room (called by "Create a room"). */
  makeInviteOnly(): boolean {
    if (this.state.members.length || this.state.inviteOnly) return false;
    this.state.inviteOnly = true;
    return true;
  }

  isMember(id: string): boolean {
    return this.state.members.some(m => m.id === id && !m.hasLeft);
  }

  /** An invite was redeemed: let this person in (again). */
  allow(memberId: string) {
    if (!this.state.allowed!.includes(memberId)) this.state.allowed!.push(memberId);
    this.state.left = this.state.left!.filter(id => id !== memberId);
  }

  /** Who may say hello: anyone in an open room; in an invite-only room the first person (creator), members and invited people. */
  private mayJoin(id: string): string | null {
    if (this.state.closed) return 'This room was closed by its host.';
    if (this.state.left!.includes(id)) return 'You left this room. Ask someone in it for a new invite to come back.';
    if (!this.state.inviteOnly) return null;
    if (this.isMember(id) || this.state.allowed!.includes(id)) return null;
    if (this.state.members.length === 0) return null; // the creator
    return 'This room is invite only. Ask someone in it for an invite code.';
  }

  /** Drop claims that have run out. Returns true if anything changed. */
  expire(now: number): boolean {
    const before = this.state.claims.length;
    this.state.claims = this.state.claims.filter(c => c.expiresAt > now);
    return this.state.claims.length !== before;
  }

  private log(by: string, text: string, now: number) {
    this.state.log.push({id: newId(now), by, text, at: now});
    if (this.state.log.length > LOG_LIMIT) this.state.log.splice(0, this.state.log.length - LOG_LIMIT);
  }

  private member(id: string): Member | undefined {
    return this.state.members.find(m => m.id === id);
  }

  private snapshot(): Reply {
    syncPipelines(this.state, this.now, this.tools);
    return {to: 'all', msg: {type: 'state', state: this.state}};
  }

  /** Handle one message from the connection that belongs to `memberId` (null before hello). */
  handle(memberId: string | null, msg: ClientMessage, now: number): Handled {
    this.expire(now);
    this.now = now;
    if (msg.type === 'ping') return {replies: [{to: 'sender', msg: {type: 'pong'}}], memberId};

    if (msg.type === 'hello') {
      const refused = this.mayJoin(msg.member.id);
      if (refused) return {replies: [{to: 'sender', msg: {type: 'error', message: refused}}], memberId: null};
      const existing = this.member(msg.member.id);
      delete this.state.teamwork?.leavings?.[msg.member.id]; // they are back
      if (existing) {
        if (existing.hasLeft) this.log(msg.member.id, 'joined the room again', now);
        Object.assign(existing, {name: msg.member.name, agent: msg.member.agent, ...(msg.member.system ? {system: msg.member.system} : {}), online: true, lastSeen: now, hasLeft: false});
      } else {
        this.state.members.push({...msg.member, task: null, files: [], online: true, lastSeen: now});
        this.log(msg.member.id, 'joined the room', now);
      }
      if (!this.state.host || !this.isMember(this.state.host)) {
        this.state.host = msg.member.id;
      }
      const replies: Reply[] = [this.snapshot()];
      for (const [from, data] of this.terms) {
        if (from !== msg.member.id && data) replies.push({to: 'sender', msg: {type: 'term', from, data}});
      }
      return {replies, memberId: msg.member.id};
    }

    if (!memberId) return {replies: [{to: 'sender', msg: {type: 'error', message: 'Say hello first'}}], memberId};
    const me = this.member(memberId);
    if (!me || me.hasLeft) {
      return {replies: [{to: 'sender', msg: {type: 'error', message: 'You left this room. Ask someone in it for a new invite to come back.'}}], memberId: null};
    }
    me.lastSeen = now;

    switch (msg.type) {
      case 'set_task': {
        if (msg.task) worked(this.state, now);
        else rememberTask(this.state, memberId, me.task);
        me.task = msg.task;
        me.files = msg.files.map(normalizePath);
        this.log(memberId, msg.task ? `started: ${msg.task}` : 'finished their task', now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'claim': {
        const minutes = Math.max(1, Math.min(MAX_CLAIM_MINUTES, msg.minutes));
        const granted: string[] = [];
        const conflicts: ClaimConflict[] = [];
        for (const raw of msg.paths) {
          const path = normalizePath(raw);
          const held = this.state.claims.find(c => c.path === path);
          if (held && held.owner !== memberId) {
            conflicts.push({...held, ownerName: this.member(held.owner)?.name ?? held.owner});
            continue;
          }
          // Claiming again extends a claim but never shortens it (an auto-claim must not cut a longer one).
          if (held) held.expiresAt = Math.max(held.expiresAt, now + minutes * 60_000);
          else this.state.claims.push({path, owner: memberId, reason: msg.reason, expiresAt: now + minutes * 60_000});
          granted.push(path);
        }
        if (granted.length) this.log(memberId, `claimed ${granted.join(', ')}`, now);
        const replies: Reply[] = [{to: 'sender', msg: {type: 'claim_result', granted, conflicts}}];
        if (granted.length) replies.push(this.snapshot());
        return {replies, memberId};
      }
      case 'release': {
        const paths = new Set(msg.paths.map(normalizePath));
        const before = this.state.claims.length;
        this.state.claims = this.state.claims.filter(c => !(c.owner === memberId && paths.has(c.path)));
        if (this.state.claims.length !== before) this.log(memberId, `released ${[...paths].join(', ')}`, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'add_note': {
        const secret = looksSecret(msg.text);
        if (secret) {
          return {replies: [{to: 'sender', msg: {type: 'error', message: `Note not shared: it looks like it contains ${secret}.`}}], memberId};
        }
        if (this.state.notes.length >= NOTE_LIMIT) this.state.notes.shift();
        this.state.notes.push({id: newId(now), kind: msg.kind, text: msg.text, by: memberId, at: now});
        this.log(memberId, `wrote a note: ${msg.text}`, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'handoff': {
        const to = this.member(msg.to);
        if (!to) return {replies: [{to: 'sender', msg: {type: 'error', message: 'Nobody with that id is in the room'}}], memberId};
        if (msg.to === memberId) return {replies: [{to: 'sender', msg: {type: 'error', message: 'You cannot hand a task to yourself'}}], memberId};
        const secret = looksSecret(`${msg.task}\n${msg.done}\n${msg.next}`);
        if (secret) return {replies: [{to: 'sender', msg: {type: 'error', message: `Handoff not sent: it looks like it contains ${secret}.`}}], memberId};
        this.state.handoffs.push({
          id: newId(now),
          from: memberId,
          to: msg.to,
          task: msg.task,
          done: msg.done,
          next: msg.next,
          files: msg.files.map(normalizePath),
          status: 'open',
          at: now,
          ...(msg.model ? {model: msg.model} : {}),
        });
        if (this.state.handoffs.length > HANDOFF_LIMIT) this.state.handoffs.shift();
        this.log(memberId, `handed "${msg.task}" to ${to.name}`, now);
        countHandoff(this.state, msg.task, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'handoff_answer': {
        const h = this.state.handoffs.find(x => x.id === msg.id);
        if (!h || h.to !== memberId || h.status !== 'open') {
          return {replies: [{to: 'sender', msg: {type: 'error', message: 'No open handoff for you with that id'}}], memberId};
        }
        h.status = msg.accept ? 'accepted' : 'declined';
        h.answeredAt = now;
        const from = this.member(h.from);
        if (msg.accept) {
          // The task, its files and the giver's claims on them move to the person taking it over.
          me.task = h.task;
          me.files = [...h.files];
          for (const c of this.state.claims) {
            if (c.owner === h.from && h.files.includes(c.path)) {
              c.owner = memberId;
              c.reason = `taken over: ${h.task}`;
              c.expiresAt = Math.max(c.expiresAt, now + 60 * 60_000);
            }
          }
          if (from && from !== me && from.task === h.task) {
            from.task = null;
            from.files = [];
          }
          this.log(memberId, `took over "${h.task}" from ${from?.name ?? h.from}`, now);
        } else {
          this.log(memberId, `turned down "${h.task}" from ${from?.name ?? h.from}`, now);
        }
        return {replies: [this.snapshot()], memberId};
      }
      case 'chat': {
        const secret = looksSecret(msg.text);
        if (secret) return {replies: [{to: 'sender', msg: {type: 'error', message: `Message not sent: it looks like it contains ${secret}.`}}], memberId};
        const place = threadFor(this.state, memberId, msg);
        if ('error' in place) return {replies: [{to: 'sender', msg: {type: 'error', message: place.error}}], memberId};
        const {to, thread} = place;
        if (to && (to === memberId || !this.isMember(to))) {
          return {replies: [{to: 'sender', msg: {type: 'error', message: 'That person is not in the room'}}], memberId};
        }
        // Someone's AI can only be written to where that person can read it too.
        if (msg.forAi && (msg.forAi === memberId || !this.isMember(msg.forAi) || (to && to !== msg.forAi))) {
          return {replies: [{to: 'sender', msg: {type: 'error', message: 'That person is not in this conversation'}}], memberId};
        }
        this.state.chat!.push({id: newId(now), by: memberId, text: msg.text.trim(), at: now, ...(msg.forAi ? {forAi: msg.forAi} : {}), ...(msg.ai ? {ai: true} : {}), ...(to ? {to} : {}), ...(thread ? {thread} : {})});
        trimChat(this.state, CHAT_LIMIT);
        return {replies: [this.snapshot()], memberId};
      }
      case 'ai_receipt': {
        const c = this.state.chat!.find(x => x.id === msg.id && x.forAi === memberId);
        if (!c) return {replies: [{to: 'sender', msg: {type: 'error', message: 'No message for your AI with that id'}}], memberId};
        c.aiReceipt = msg.receipt;
        return {replies: [this.snapshot()], memberId};
      }
      case 'react': {
        const error = react(this.state, memberId, msg);
        return {replies: [error ? {to: 'sender', msg: {type: 'error', message: error}} : this.snapshot()], memberId};
      }
      case 'pin':
      case 'poll_add':
      case 'poll_vote':
      case 'poll_close':
      case 'poll_remove':
      case 'poll_to_note': {
        const r = handlePoll(this.state, memberId, msg, newId(now), now);
        if ('error' in r) return {replies: [{to: 'sender', msg: {type: 'error', message: r.error}}], memberId};
        if (r.note) return this.handle(memberId, {type: 'add_note', kind: 'decision', text: r.note}, now);
        if (r.log) this.log(memberId, r.log, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'set_status':
      case 'set_photo':
      case 'get_photo': {
        const r = handleProfile(this.state, this.photos, me, msg, newId(now));
        if ('error' in r) return {replies: [{to: 'sender', msg: {type: 'error', message: r.error}}], memberId};
        return {replies: r.changed ? [this.snapshot()] : r.reply ? [{to: 'sender', msg: r.reply}] : [], memberId};
      }
      case 'ai_backup': {
        // Keep only the newest turns, within a size cap, with secret-looking turns dropped.
        const lines: Array<{role: 'person' | 'ai'; text: string}> = [];
        let size = 0;
        for (const l of [...msg.lines].reverse()) {
          if (looksSecret(l.text)) continue;
          size += l.text.length;
          if (size > BACKUP_CHARS) break;
          lines.unshift(l);
        }
        this.state.backups![memberId] = {at: now, lines};
        return {replies: [this.snapshot()], memberId};
      }
      case 'ai_backup_clear': {
        delete this.state.backups![memberId];
        return {replies: [this.snapshot()], memberId};
      }
      case 'usage': {
        countUsage(this.state, me, msg, now);
        me.usage = {tokens: msg.tokens, at: now, ...(msg.costUSD !== undefined ? {costUSD: msg.costUSD} : {})};
        return {replies: [this.snapshot()], memberId};
      }
      case 'leave': {
        // Everything this person shared stops: claims released, open handoffs closed, terminal withdrawn.
        this.log(memberId, 'left the room', now);
        this.drop(memberId, now);
        return {replies: [{to: 'others', msg: {type: 'term_stop', from: memberId}}, this.snapshot()], memberId: null};
      }
      case 'close_room': {
        if (!this.isHost(memberId)) return {replies: [{to: 'sender', msg: {type: 'error', message: 'Only the host can close the room'}}], memberId};
        // Nothing stays behind on the relay but the fact that this room is closed.
        const everyone = this.state.members.map(m => m.id);
        for (const id of everyone) this.photos.set(id, null);
        this.terms.clear();
        this.state = {roomId: this.state.roomId, members: [], claims: [], notes: [], handoffs: [], log: [], allowed: [], chat: [], backups: {}, left: [], board: [], inviteOnly: true, closed: true};
        return {replies: [{to: 'all', msg: {type: 'removed', by: memberId, closed: true}}], memberId: null, closeAll: everyone};
      }
      case 'board_check_add':
      case 'board_check':
      case 'board_check_remove': {
        const no = (message: string): Handled => ({replies: [{to: 'sender', msg: {type: 'error', message}}], memberId});
        const t = this.state.board!.find(x => x.id === msg.id);
        if (!t) return no('That task is gone');
        if (msg.type === 'board_check_add') {
          const secret = looksSecret(msg.texts.join('\n'));
          if (secret) return no(`Not added: it looks like it contains ${secret}.`);
          if ((t.checks?.length ?? 0) + msg.texts.length > CHECK_LIMIT) return no(`A task can have ${CHECK_LIMIT} steps at most`);
          t.checks = [...(t.checks ?? []), ...msg.texts.map(text => ({id: newId(now), text, done: false}))];
          return {replies: [this.snapshot()], memberId};
        }
        const item = t.checks?.find(c => c.id === msg.item);
        if (!item) return no('That step is gone');
        if (msg.type === 'board_check') {
          item.done = msg.done;
          if (msg.done) item.by = memberId;
          else delete item.by;
        } else {
          if (t.by !== memberId && t.owner !== memberId && !this.isHost(memberId)) return no('Only whoever added the task, whoever is on it, or the host can remove a step');
          t.checks = t.checks!.filter(c => c !== item);
          if (!t.checks.length) delete t.checks;
        }
        return {replies: [this.snapshot()], memberId};
      }
      case 'board_add': {
        const secret = looksSecret(`${msg.title}\n${msg.detail ?? ''}\n${(msg.checks ?? []).join('\n')}`);
        if (secret) return {replies: [{to: 'sender', msg: {type: 'error', message: `Not added: it looks like it contains ${secret}.`}}], memberId};
        if (this.state.board!.some(t => t.status !== 'done' && sameIssue(t.issue, msg.issue))) return {replies: [{to: 'sender', msg: {type: 'error', message: 'That issue is already on the board'}}], memberId};
        this.state.board!.push({id: newId(now), title: msg.title, kind: msg.kind, status: 'todo', by: memberId, at: now, ...(msg.detail ? {detail: msg.detail} : {}), ...(msg.role ? {role: msg.role} : {}), ...(msg.issue ? {issue: msg.issue} : {}), ...(msg.model ? {model: msg.model} : {}), ...(msg.small ? {small: true} : {}), ...(msg.fixes && this.state.board!.some(t => t.id === msg.fixes && t.status === 'done') ? {fixes: msg.fixes} : {}), ...(msg.checks?.length ? {checks: msg.checks.map(text => ({id: newId(now), text, done: false}))} : {})});
        // Done items go first when the board is full; open ones are kept.
        while (this.state.board!.length > BOARD_LIMIT) {
          const i = this.state.board!.findIndex(t => t.status === 'done');
          this.state.board!.splice(i >= 0 ? i : 0, 1);
        }
        this.log(memberId, msg.kind === 'bug' ? `reported a bug: ${msg.title}` : `added a task: ${msg.title}`, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'board_take': {
        const free = this.state.board!.filter(t => t.status === 'todo');
        // A task from a GitHub issue is a stranger's text: only taken when someone picks it, never as "the next one".
        const fits = (t: (typeof free)[number]) => !t.issue && (!t.role || !me.role || t.role === me.role);
        const pick = msg.id
          ? free.find(t => t.id === msg.id)
          : [...free.filter(t => t.kind === 'bug' && fits(t)), ...free.filter(t => t.kind === 'task' && fits(t))][0];
        if (!pick) return {replies: [{to: 'sender', msg: {type: 'error', message: msg.id ? 'That task is taken or gone' : 'Nothing free on the board for you right now'}}], memberId};
        pick.status = 'doing';
        pick.owner = memberId;
        me.task = pick.title;
        this.log(memberId, `took ${pick.kind === 'bug' ? 'the bug' : 'the task'}: ${pick.title}`, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'board_done':
      case 'board_drop':
      case 'board_remove': {
        const t = this.state.board!.find(x => x.id === msg.id);
        if (!t) return {replies: [{to: 'sender', msg: {type: 'error', message: 'That task is gone'}}], memberId};
        if (msg.type === 'board_remove') {
          if (t.by !== memberId && !this.isHost(memberId)) return {replies: [{to: 'sender', msg: {type: 'error', message: 'Only whoever added it, or the host, can remove it'}}], memberId};
          this.state.board = this.state.board!.filter(x => x.id !== t.id);
          this.log(memberId, `removed "${t.title}" from the board`, now);
          return {replies: [this.snapshot()], memberId};
        }
        if (t.owner !== memberId && !this.isHost(memberId)) return {replies: [{to: 'sender', msg: {type: 'error', message: "That isn't your task"}}], memberId};
        const owner = t.owner ? this.member(t.owner) : undefined;
        if (owner && owner.task === t.title) {
          owner.task = null;
          owner.files = [];
        }
        if (msg.type === 'board_done') {
          countFinished(this.state, t, now);
          if (msg.result && !looksSecret(msg.result)) t.result = msg.result;
          if (msg.proof && !(msg.proof.text && looksSecret(msg.proof.text))) t.proof = msg.proof;
          t.status = 'done';
          if (owner) t.agent = owner.agent;
          t.doneAt = now;
          this.log(memberId, `finished: ${t.title}`, now);
        } else {
          if (t.status === 'done' && t.pipe) return {replies: [{to: 'sender', msg: {type: 'error', message: 'A finished pipeline step cannot go back'}}], memberId};
          t.status = 'todo';
          // It was finished and is not any more: what it came to no longer counts.
          for (const k of ['owner', 'doneAt', 'result', 'proof', 'agent'] as const) delete t[k];
          this.log(memberId, `put "${t.title}" back on the board`, now);
        }
        return {replies: [this.snapshot()], memberId};
      }
      case 'set_role': {
        const target = msg.member ? this.member(msg.member) : me;
        if (!target || target.hasLeft) return {replies: [{to: 'sender', msg: {type: 'error', message: 'That person is not in the room'}}], memberId};
        if (target.id !== memberId && !this.isHost(memberId)) return {replies: [{to: 'sender', msg: {type: 'error', message: "Only the host can set someone else's role"}}], memberId};
        if (msg.role) target.role = msg.role;
        else delete target.role;
        this.log(memberId, target.id === memberId ? (msg.role ? `is now ${msg.role}` : 'has no role now') : `made ${target.name} ${msg.role ?? 'role-free'}`, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'remove_member':
      case 'make_host':
      case 'host_only_invites': {
        if (!this.isHost(memberId)) return {replies: [{to: 'sender', msg: {type: 'error', message: 'Only the host can do that'}}], memberId};
        if (msg.type === 'host_only_invites') {
          this.state.hostOnlyInvites = msg.on;
          this.log(memberId, msg.on ? 'made inviting host only' : 'let everyone invite people', now);
          return {replies: [this.snapshot()], memberId};
        }
        const target = this.member(msg.member);
        if (!target || target.hasLeft || msg.member === memberId) {
          return {replies: [{to: 'sender', msg: {type: 'error', message: 'That person is not in the room'}}], memberId};
        }
        if (msg.type === 'make_host') {
          this.state.host = msg.member;
          this.log(memberId, `made ${target.name} the host`, now);
          return {replies: [this.snapshot()], memberId};
        }
        this.log(memberId, `removed ${target.name} from the room`, now);
        this.drop(msg.member, now);
        return {
          replies: [
            {to: {member: msg.member}, msg: {type: 'removed', by: memberId}},
            {to: 'all', msg: {type: 'term_stop', from: msg.member}},
            this.snapshot(),
          ],
          memberId,
          close: msg.member,
        };
      }
      case 'bridge': {
        const said = setBridge(this.state, memberId, msg);
        if (said.error) return {replies: [{to: 'sender', msg: {type: 'error', message: said.error}}], memberId};
        if (said.log) this.log(memberId, said.log, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'goal_set':
      case 'goal_clear':
      case 'goal_reached':
      case 'track':
      case 'usage_share': {
        const refused = handleTracking(this.state, me, msg, now, text => this.log(memberId, text, now));
        return {replies: [refused ? {to: 'sender', msg: {type: 'error', message: refused}} : this.snapshot()], memberId};
      }
      case 'set_rules':
      case 'remove_note':
      case 'protect':
      case 'access_ask':
      case 'access_answer':
      case 'undo_ask':
      case 'undo_answer': {
        const c = {
          state: this.state,
          me: memberId,
          isHost: this.isHost(memberId),
          isMember: (id: string) => this.isMember(id),
          name: (id: string) => this.member(id)?.name ?? id,
          log: (text: string) => this.log(memberId, text, now),
          newId: () => newId(now),
          snapshot: () => this.snapshot(),
        };
        return {replies: guardrails(c, msg, now), memberId};
      }
      case 'pipeline_start':
      case 'pipeline_stop':
      case 'pipeline_retry':
      case 'expert_open':
      case 'expert_ask':
      case 'expert_answer':
      case 'prompt_save':
      case 'prompt_remove':
      case 'take_over': {
        const refused = handleTeamwork(this.state, me, msg, now, this.tools);
        return {replies: [refused ? {to: 'sender', msg: {type: 'error', message: refused}} : this.snapshot()], memberId};
      }
      case 'skill_save':
      case 'shelf_add':
      case 'shelf_remove':
      case 'plan_post':
      case 'plan_answer':
      case 'plan_remove':
      case 'told_add':
      case 'told_remove':
      case 'swap_ask':
      case 'swap_answer':
      case 'skill_remove':
      case 'lend_start':
      case 'lend_stop':
      case 'ai_stuck':
      case 'ai_unstuck':
      case 'tour_save':
      case 'tour_clear':
      case 'draw_add':
      case 'draw_undo':
      case 'draw_clear': {
        const refused = handleExtras(this.state, me, msg, now, this.tools, this.isHost(memberId));
        return {replies: [refused ? {to: 'sender', msg: {type: 'error', message: refused}} : this.snapshot()], memberId};
      }
      case 'peer': {
        // File sharing between laptops: passed along as is, never stored or logged.
        if (msg.to) {
          if (!this.isMember(msg.to)) return {replies: [{to: 'sender', msg: {type: 'error', message: 'That person is not in the room'}}], memberId};
          return {replies: [{to: {member: msg.to}, msg: {type: 'peer', from: memberId, payload: msg.payload}}], memberId};
        }
        return {replies: [{to: 'others', msg: {type: 'peer', from: memberId, payload: msg.payload}}], memberId};
      }
      case 'term': {
        const buf = (this.terms.get(memberId) ?? '') + msg.data;
        this.terms.set(memberId, terminalEnd(buf));
        return {replies: [{to: 'others', msg: {type: 'term', from: memberId, data: msg.data}}], memberId};
      }
      case 'term_stop': {
        this.terms.delete(memberId);
        return {replies: [{to: 'others', msg: {type: 'term_stop', from: memberId}}], memberId};
      }
      case 'ai_state': {
        if (msg.state === 'off') {
          delete me.ai;
          return {replies: [this.snapshot()], memberId};
        }
        me.ai = {state: msg.state, at: now, ...(msg.detail && !looksSecret(msg.detail) ? {detail: msg.detail} : {})};
        return {replies: [this.snapshot()], memberId};
      }
      case 'git_status':
      case 'git_status_off': {
        setGitStatus(me, msg, now);
        return {replies: [this.snapshot()], memberId};
      }
      case 'activity': {
        if (msg.ai) me.ai = {state: 'working', detail: msg.text, at: now};
        this.log(memberId, msg.text, now);
        countActivity(this.state, msg.text, now);
        return {replies: [this.snapshot()], memberId};
      }
    }
  }

  /** A connection closed. */
  disconnect(memberId: string, stillConnected: boolean, now: number): Reply[] {
    const me = this.member(memberId);
    if (!me || stillConnected || me.hasLeft) return [];
    this.now = now;
    captureLeaving(this.state, me, 'offline', now);
    me.online = false;
    me.lastSeen = now;
    delete me.ai;
    delete me.stuck;
    this.log(memberId, 'went offline', now);
    return [this.snapshot()];
  }
}
