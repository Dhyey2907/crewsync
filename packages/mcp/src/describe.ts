// Turns room state into short plain text an AI can act on.
import type {RoomState} from '@crewsync/shared';

const ago = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export function describeRoom(state: RoomState, myId: string, now: number): string {
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? id;
  const lines: string[] = [`CrewSync room "${state.roomId}"`, ''];

  lines.push('People:');
  for (const m of state.members) {
    const who = `${m.id === myId ? `${m.name} (you)` : m.name}${m.id === state.host ? ' [host]' : ''}`;
    const where = m.online ? 'online' : `offline, last seen ${ago(now - m.lastSeen)}`;
    lines.push(`- ${who}, ${m.agent}, ${where}`);
    lines.push(`  task: ${m.task ?? 'none'}${m.files.length ? `; files: ${m.files.join(', ')}` : ''}`);
  }

  const claims = state.claims.filter(c => c.expiresAt > now);
  lines.push('', 'Claimed files (do not edit files someone else claimed; pick other work or ask them):');
  if (!claims.length) lines.push('- none');
  for (const c of claims) {
    const mins = Math.max(1, Math.round((c.expiresAt - now) / 60_000));
    lines.push(`- ${c.path}: ${name(c.owner)}${c.owner === myId ? ' (you)' : ''}, for "${c.reason}", ${mins} min left`);
  }

  const waiting = (state.handoffs ?? []).filter(h => h.to === myId && h.status === 'open');
  if (waiting.length) {
    lines.push('', 'Handed to you (call accept_handoff to take one over, with its full context):');
    for (const h of waiting) lines.push(`- [${h.id}] "${h.task}" from ${name(h.from)} (${ago(now - h.at)})`);
  }
  const sent = (state.handoffs ?? []).filter(h => h.from === myId && h.status === 'open');
  for (const h of sent) lines.push(`- You handed "${h.task}" to ${name(h.to)}; not taken over yet.`);

  lines.push('', 'Shared notes:');
  if (!state.notes.length) lines.push('- none');
  for (const n of state.notes) lines.push(`- [${n.kind}] ${n.text} (${name(n.by)})`);

  const recent = state.log.slice(-8);
  if (recent.length) {
    lines.push('', 'Recent activity:');
    for (const l of recent) lines.push(`- ${name(l.by)} ${l.text} (${ago(now - l.at)})`);
  }
  return lines.join('\n');
}
