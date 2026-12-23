// Relay rules for pinned messages and votes. Private messages can't be pinned.
import {findMessage, looksSecret, mayEndPoll, PIN_LIMIT, POLL_LIMIT, pollNote, type PollMessage, type RoomState} from '@crewsync/shared';
import {GONE} from './chat';

const short = (t: string) => (t.length > 80 ? `${t.slice(0, 77)}...` : t);

/** log: a line for "What's happening". note: text for a new Decision note. */
export type PollOutcome = {error: string} | {log?: string; note?: string};

export function handlePoll(state: RoomState, memberId: string, msg: PollMessage, id: string, now: number): PollOutcome {
  if (msg.type === 'pin') {
    const pins = state.pins ?? [];
    if (!msg.on) {
      state.pins = pins.filter(p => p.id !== msg.id);
      return {};
    }
    const c = findMessage(state, msg.id, memberId);
    if (!c) return {error: GONE};
    if (c.to) return {error: "Private messages can't be pinned: everyone would see them"};
    if (pins.some(p => p.id === msg.id)) return {};
    if (pins.length >= PIN_LIMIT) return {error: `${PIN_LIMIT} messages are pinned already. Unpin one first.`};
    state.pins = [...pins, {id: msg.id, by: memberId, at: now}];
    return {log: `pinned a message: ${short(c.text)}`};
  }

  if (msg.type === 'poll_add') {
    const secret = looksSecret([msg.question, ...msg.options].join('\n'));
    if (secret) return {error: `Vote not started: it looks like it contains ${secret}.`};
    const polls = [...(state.polls ?? [])];
    if (polls.length >= POLL_LIMIT) {
      const oldest = polls.findIndex(p => p.closedAt);
      if (oldest < 0) return {error: `${POLL_LIMIT} votes are open already. End one first.`};
      polls.splice(oldest, 1);
    }
    state.polls = [...polls, {id, by: memberId, question: msg.question, options: msg.options, votes: {}, at: now}];
    return {log: `started a vote: ${short(msg.question)}`};
  }

  const p = state.polls?.find(x => x.id === msg.id);
  if (!p) return {error: 'That vote is gone'};
  switch (msg.type) {
    case 'poll_vote':
      if (p.closedAt) return {error: 'That vote has ended'};
      if (msg.option === null) delete p.votes[memberId];
      else if (msg.option >= p.options.length) return {error: 'That is not one of the choices'};
      else p.votes = {...p.votes, [memberId]: msg.option};
      return {};
    case 'poll_close':
      if (!mayEndPoll(state, p, memberId)) return {error: 'Only whoever started the vote, or the host, can end it'};
      if (p.closedAt) return {};
      p.closedAt = now;
      return {log: `ended the vote: ${short(p.question)}`};
    case 'poll_remove':
      if (!mayEndPoll(state, p, memberId)) return {error: 'Only whoever started the vote, or the host, can remove it'};
      state.polls = state.polls!.filter(x => x !== p);
      return {log: `removed the vote: ${short(p.question)}`};
    case 'poll_to_note': {
      if (!p.closedAt) return {error: 'End the vote first'};
      if (p.noted) return {error: 'That vote is already a note'};
      const note = pollNote(p);
      if (!note) return {error: "Nothing was decided: it's a tie, or nobody voted"};
      p.noted = true;
      return {note};
    }
  }
}

/** Keep the newest messages, plus the pinned ones. */
export function trimChat(state: RoomState, limit: number) {
  const pinned = new Set((state.pins ?? []).map(p => p.id));
  const old = state.chat!.length - limit;
  if (old > 0) state.chat = state.chat!.filter((c, i) => i >= old || pinned.has(c.id));
}
