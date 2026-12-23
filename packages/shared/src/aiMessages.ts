// Messages meant for a teammate's AI: "@Ben's AI fix the header". They are ordinary chat messages the whole
// room can read, plus who they are for and what became of them. Whether that AI acts is decided on its
// person's own laptop, never here.
import type {ChatMessage, Member, RoomState} from './protocol';

/** asking: its person is being asked. started: typed into their AI. The rest: nothing was typed. */
export const AI_RECEIPTS = ['asking', 'started', 'refused', 'limit', 'off', 'failed'] as const;
export type AiReceipt = (typeof AI_RECEIPTS)[number];

/** How many messages in a row two AIs may write each other in one thread before a person has to step in. */
export const AI_TURNS = 6;

/** "@Ben's AI ...", "@Ben ai ...": whose AI, and the message without that start. Longer names win. */
export function forTeammatesAi(text: string, members: Member[], myId: string | undefined): {id: string; name: string; text: string} | null {
  const t = text.trim();
  if (!/^[@＠]/.test(t)) return null;
  const rest = t.slice(1);
  const people = members.filter(m => m.id !== myId && !m.hasLeft).sort((a, b) => b.name.length - a.name.length);
  for (const m of people) {
    if (!rest.toLowerCase().startsWith(m.name.toLowerCase())) continue;
    const after = rest.slice(m.name.length).match(/^(?:['’`]?s)?[\s-]+ai(?![\p{L}\p{N}_])[\s,:]*([\s\S]*)$/iu);
    if (after) return {id: m.id, name: m.name, text: after[1].trim()};
  }
  return null;
}

/** AI messages at the end of this thread with no person in between, this message included. */
export function aiTurns(state: Pick<RoomState, 'chat'>, message: ChatMessage): number {
  const root = message.thread ?? message.id;
  const all = (state.chat ?? []).filter(c => c.id === root || c.thread === root);
  let n = 0;
  for (let i = all.findIndex(c => c.id === message.id); i >= 0 && all[i].ai; i--) n++;
  return n;
}
