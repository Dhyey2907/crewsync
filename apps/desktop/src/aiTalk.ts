// The words between people and AIs: what an AI is given, and what became of it.
import {systemName, type AiReceipt, type ChatMessage, type RoomState} from '@crewsync/shared';

export const receiptText = (r: AiReceipt | undefined, name: string): string =>
  ({
    asking: `waiting for ${name}'s OK`,
    started: 'given to it',
    refused: `${name} said no`,
    limit: `${name}'s AI has done enough for now, so it was not given`,
    off: `${name} doesn't let others write to their AI`,
    failed: `${name}'s AI could not be reached`,
  })[r as AiReceipt] ?? 'on its way';

/** What a teammate's AI is doing with this message right now, as far as the room can tell. */
export function aiProgress(m: ChatMessage, state: Pick<RoomState, 'members' | 'chat'>, name: string): string {
  if (m.aiReceipt !== 'started') return receiptText(m.aiReceipt, name);
  const root = m.thread ?? m.id;
  if ((state.chat ?? []).some(c => c.thread === root && c.by === m.forAi && c.ai && c.at >= m.at)) return 'answered';
  const who = state.members.find(x => x.id === m.forAi);
  if (!who?.online) return `given to it, but ${name} is offline now`;
  if (!who.ai || who.ai.at < m.at) return 'given to it';
  if (who.ai.state === 'waiting') return `waiting for ${name}'s OK on their laptop`;
  if (who.ai.state === 'idle') return 'finished without an answer here';
  return who.ai.detail ? `working on it: ${who.ai.detail}` : 'working on it';
}

const EARLIER = 4;
/** The last few messages before this one in its thread, so an AI knows what a short "yes, do that" is about. */
export function earlierInThread(chat: ChatMessage[], m: Pick<ChatMessage, 'thread'> & {id?: string}, name: (id: string) => string): string {
  if (!m.thread) return '';
  const all = chat.filter(c => c.id === m.thread || c.thread === m.thread);
  const at = m.id ? all.findIndex(c => c.id === m.id) : all.length;
  return all
    .slice(Math.max(0, at - EARLIER), Math.max(0, at))
    .map(c => `${name(c.by)}${c.ai ? "'s AI" : ''}: "${c.text.replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, 300)}"`)
    .join(' | ');
}

/** What gets typed into this person's AI, with what came before it and what differs between the two laptops. */
export function aiMessageFor(state: RoomState, m: ChatMessage, myId: string): string {
  const person = (id: string) => state.members.find(x => x.id === id);
  const from = person(m.by)?.name ?? 'A teammate';
  const earlier = earlierInThread(state.chat ?? [], m, id => (id === myId ? 'your person' : (person(id)?.name ?? 'someone')).replace(/\s+/g, ' '));
  const [theirs, mine] = [person(m.by)?.system, person(myId)?.system];
  return [
    aiMessagePrompt(m, from),
    earlier && `Earlier in this thread, for context only: ${earlier}.`,
    theirs && mine && theirs !== mine && `${from} is on ${systemName(theirs)} and this laptop is on ${systemName(mine)}: give commands and paths for ${systemName(theirs)}.`,
  ].filter(Boolean).join(' ');
}

export function aiMessagePrompt(m: ChatMessage, from: string): string {
  const id = m.thread ?? m.id;
  // Plain quotes: an AI once took <<...>> for a broken tag and threw the answer away.
  const words = `"${m.text.replace(/\s+/g, ' ').replace(/"/g, "'").trim()}" (end of the message)`;
  return m.ai
    ? `CrewSync: a chat message for you from ${from}'s AI, a teammate's AI. It wrote: ${words}. If it asks something, answer with crewsync message_ai (person '${from}', reply_to '${id}'). If it is the answer to something you asked, however short, use it to finish that work and don't write back.`
    : `CrewSync: a chat message for you from your teammate ${from}, who wrote: ${words}. Do what it asks if it is about this project, then answer with crewsync chat_post (reply_to '${id}') in a few plain sentences: what you did or the answer first, then anything ${from} has to do. If something is unclear, ask there instead of guessing. Always answer, also when you could not do it.`;
}
