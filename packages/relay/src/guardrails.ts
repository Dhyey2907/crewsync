// The relay's side of room rules, protected folders and undo requests. Called from one case in room-core.
import {covers, looksSecret, PROTECTED_LIMIT, type AccessResult, type GuardrailMessage, type RoomState} from '@crewsync/shared';
import type {Reply} from './room-core';

const REQUEST_LIMIT = 100;
const HOUR = 3_600_000;
/** After a "No", asking again for the same thing is answered with that No for a while. */
const NO_LASTS = 10 * 60_000;

export type GuardrailContext = {
  state: RoomState;
  me: string;
  isHost: boolean;
  isMember: (id: string) => boolean;
  name: (id: string) => string;
  log: (text: string) => void;
  newId: () => string;
  snapshot: () => Reply;
};

const list = (paths: string[]) => (paths.length > 3 ? `${paths.slice(0, 3).join(', ')} and ${paths.length - 3} more` : paths.join(', '));

export function guardrails(c: GuardrailContext, msg: GuardrailMessage, now: number): Reply[] {
  const {state} = c;
  const no = (message: string): Reply[] => [{to: 'sender', msg: {type: 'error', message}}];
  switch (msg.type) {
    case 'set_rules': {
      if (!c.isHost) return no('Only the host can change the room rules');
      const secret = looksSecret(msg.text);
      if (secret) return no(`Rules not saved: they look like they contain ${secret}.`);
      if (msg.text === (state.rules?.text ?? '')) return [c.snapshot()];
      c.log(!msg.text ? 'took the room rules away' : state.rules ? 'changed the room rules' : 'wrote room rules');
      if (msg.text) state.rules = {text: msg.text, by: c.me, at: now};
      else delete state.rules;
      return [c.snapshot()];
    }
    case 'remove_note': {
      const n = state.notes.find(x => x.id === msg.id);
      if (!n) return no('That note is gone');
      if (n.by !== c.me && !c.isHost) return no('Only whoever wrote it, or the host, can remove it');
      state.notes = state.notes.filter(x => x.id !== n.id);
      c.log(`removed a note: ${n.text.slice(0, 120)}`);
      return [c.snapshot()];
    }
    case 'protect': {
      if (!c.isHost) return no('Only the host can protect folders');
      const now0 = state.protected ?? [];
      const has = now0.some(p => p.path.toLowerCase() === msg.path.toLowerCase());
      if (msg.on === has) return [c.snapshot()];
      if (msg.on && now0.length >= PROTECTED_LIMIT) return no(`At most ${PROTECTED_LIMIT} protected folders`);
      state.protected = msg.on ? [...now0, {path: msg.path, by: c.me, at: now}] : now0.filter(p => p.path.toLowerCase() !== msg.path.toLowerCase());
      // A question about something no longer protected needs no answer.
      state.access = (state.access ?? []).filter(r => r.status !== 'open' || r.paths.some(p => state.protected!.some(e => covers(e.path, p))));
      c.log(msg.on ? `protected ${msg.path}: AIs need the host's OK to change it` : `stopped protecting ${msg.path}`);
      return [c.snapshot()];
    }
    case 'access_ask': {
      const entries = state.protected ?? [];
      const hit = msg.paths.filter(p => entries.some(e => covers(e.path, p)));
      const folders = [...new Set(hit.flatMap(p => entries.filter(e => covers(e.path, p)).map(e => e.path)))];
      const result = (r: Omit<AccessResult, 'type' | 'folders' | 'host'>): Reply => ({
        to: 'sender',
        msg: {type: 'access_result', folders, ...(state.host ? {host: c.name(state.host)} : {}), ...r},
      });
      if (!hit.length) return [result({allowed: true})];
      const mine = (state.access ?? []).filter(r => r.by === c.me && (r.until ?? 0) > now);
      const once = mine.filter(r => r.status === 'once');
      const spent = new Set<string>();
      const allowed = hit.every(p => {
        if (mine.some(r => r.status === 'hour' && r.folders.some(f => covers(f, p)))) return true;
        const o = once.find(r => r.paths.some(x => x.toLowerCase() === p.toLowerCase()));
        if (o) spent.add(o.id);
        return !!o;
      });
      if (allowed) {
        for (const r of once) if (spent.has(r.id)) r.status = 'used';
        return spent.size ? [result({allowed: true}), c.snapshot()] : [result({allowed: true})];
      }
      const same = (r: {paths: string[]}) => hit.every(p => r.paths.some(x => x.toLowerCase() === p.toLowerCase()));
      if (mine.some(r => r.status === 'no' && same(r))) return [result({allowed: false, why: 'no'})];
      if ((state.access ?? []).some(r => r.by === c.me && r.status === 'open' && same(r))) return [result({allowed: false, why: 'asked'})];
      const what = looksSecret(msg.what) ? 'a command' : msg.what;
      state.access = [...(state.access ?? []), {id: c.newId(), by: c.me, paths: hit, folders, what, at: now, status: 'open' as const}].slice(-REQUEST_LIMIT);
      c.log(`asked the host to let their AI change ${list(hit)}, which is protected`);
      return [result({allowed: false, why: 'asked'}), c.snapshot()];
    }
    case 'access_answer': {
      if (!c.isHost) return no('Only the host can answer that');
      const r = (state.access ?? []).find(x => x.id === msg.id);
      if (!r || r.status !== 'open') return no('That request was already answered');
      r.status = msg.answer;
      r.answeredAt = now;
      r.until = now + (msg.answer === 'no' ? NO_LASTS : HOUR);
      const whose = r.by === c.me ? 'their own AI' : `${c.name(r.by)}'s AI`;
      c.log(
        msg.answer === 'no' ? `said no to ${whose} changing ${list(r.paths)}` : msg.answer === 'once' ? `let ${whose} change ${list(r.paths)} once` : `let ${whose} change ${list(r.folders)} for an hour`,
      );
      return [c.snapshot()];
    }
    case 'undo_ask': {
      if (msg.to === c.me || !c.isMember(msg.to)) return no('That person is not in the room');
      const open = (state.undos ?? []).some(u => u.from === c.me && u.to === msg.to && u.path === msg.path && u.changedAt === msg.changedAt && u.status === 'open');
      if (open) return [c.snapshot()];
      state.undos = [...(state.undos ?? []), {id: c.newId(), from: c.me, to: msg.to, path: msg.path, changedAt: msg.changedAt, at: now, status: 'open' as const}].slice(-REQUEST_LIMIT);
      c.log(`asked ${c.name(msg.to)} to undo their AI's change to ${msg.path}`);
      return [c.snapshot()];
    }
    case 'undo_answer': {
      const u = (state.undos ?? []).find(x => x.id === msg.id);
      if (!u || u.to !== c.me || u.status !== 'open') return no('That request was already answered');
      u.status = msg.done ? 'done' : 'no';
      c.log(msg.done ? `undid their AI's change to ${u.path}, as ${c.name(u.from)} asked` : `kept their AI's change to ${u.path}`);
      return [c.snapshot()];
    }
  }
}

/** Someone left: their questions, and questions to them, go with them. */
export function forgetMember(state: RoomState, id: string) {
  if (state.access) state.access = state.access.filter(r => r.by !== id);
  if (state.undos) state.undos = state.undos.filter(u => u.from !== id && u.to !== id);
}
