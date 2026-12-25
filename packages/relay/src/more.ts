// The room's rules for plans and for changes told in plain words.
import {looksSecret, normalizePath, PLAN_LIMIT, SWAP_LIMIT, TOLD_LIMIT, type Member, type MoreMessage, type RoomState} from '@crewsync/shared';

type Tools = {newId: () => string; log: (by: string, text: string) => void};

export function handleMore(state: RoomState, me: Member, m: MoreMessage, now: number, tools: Tools, isHost: boolean): string | null {
  const x = (state.extras ??= {});
  const name = (id: string) => state.members.find(p => p.id === id)?.name ?? 'Someone';
  switch (m.type) {
    case 'plan_post': {
      const secret = looksSecret(`${m.title}\n${m.text}`);
      if (secret) return `Not shared: it looks like it has ${secret} in it.`;
      x.plans = (x.plans ?? []).filter(p => !(p.by === me.id && p.state === 'waiting'));
      x.plans.push({id: tools.newId(), by: me.id, title: m.title, text: m.text, at: now, state: 'waiting'});
      while (x.plans.length > PLAN_LIMIT) {
        const i = x.plans.findIndex(p => p.state !== 'waiting');
        x.plans.splice(Math.max(i, 0), 1);
      }
      tools.log(me.id, `has a plan to check: ${m.title}`);
      return null;
    }
    case 'plan_answer': {
      const p = x.plans?.find(k => k.id === m.id);
      if (!p) return 'That plan is gone already.';
      if (p.state !== 'waiting') return `${p.answerBy === me.id ? 'You' : name(p.answerBy ?? '')} answered that plan already.`;
      if (p.by === me.id && !m.ok) return 'That is your own plan. Tell your AI what to change.';
      if (m.note && looksSecret(m.note)) return 'Not sent: that looks like a key or a password.';
      Object.assign(p, {state: m.ok ? 'ok' : 'change', answerBy: me.id, answeredAt: now, ...(m.note ? {note: m.note} : {})});
      tools.log(me.id, p.by === me.id ? `went ahead with "${p.title}" without waiting` : m.ok ? `said yes to ${name(p.by)}'s plan "${p.title}"` : `asked for a change in ${name(p.by)}'s plan "${p.title}"`);
      return null;
    }
    case 'plan_remove': {
      const p = x.plans?.find(k => k.id === m.id);
      if (!p) return null;
      if (p.by !== me.id && !isHost) return 'Only whoever posted it, or the host, can remove a plan.';
      x.plans = x.plans!.filter(k => k !== p);
      return null;
    }
    case 'told_add': {
      const secret = looksSecret(m.text);
      if (secret) return `Not shared: it looks like it has ${secret} in it.`;
      x.told = [...(x.told ?? []), {id: tools.newId(), by: me.id, text: m.text, files: [...new Set(m.files.map(normalizePath))], at: now}].slice(-TOLD_LIMIT);
      return null;
    }
    case 'told_remove': {
      const t = x.told?.find(k => k.id === m.id);
      if (!t) return null;
      if (t.by !== me.id && !isHost) return 'Only whoever wrote it, or the host, can remove that.';
      x.told = x.told!.filter(k => k !== t);
      return null;
    }
    case 'swap_ask': {
      const them = state.members.find(p => p.id === m.to && !p.hasLeft);
      if (!them || them === me) return 'That person is not in the room.';
      if (!me.task) return 'You have no task to swap right now.';
      if (!them.task) return `${them.name} has no task to swap right now.`;
      if (looksSecret(m.note)) return 'Not sent: that looks like a key or a password.';
      if (x.swaps?.some(s => s.state === 'waiting' && [s.from, s.to].some(p => p === me.id || p === them.id))) return 'One of you already has a swap waiting for an answer.';
      x.swaps = [...(x.swaps ?? []), {id: tools.newId(), from: me.id, to: them.id, at: now, state: 'waiting' as const, task: me.task, forTask: them.task, note: m.note}].slice(-SWAP_LIMIT);
      tools.log(me.id, `asked ${them.name} to swap tasks`);
      return null;
    }
    case 'swap_answer': {
      const s = x.swaps?.find(k => k.id === m.id);
      if (!s || s.state !== 'waiting') return 'That swap is not waiting any more.';
      if (s.to !== me.id && !(s.from === me.id && !m.ok)) return 'Only the person who was asked can say yes.';
      if (m.note && looksSecret(m.note)) return 'Not sent: that looks like a key or a password.';
      const from = state.members.find(p => p.id === s.from);
      const end = (yes: boolean) => Object.assign(s, {state: yes ? 'yes' : 'no', answeredAt: now, ...(m.note ? {answer: m.note} : {})});
      if (!m.ok) {
        end(false);
        tools.log(me.id, s.from === me.id ? 'took back the question to swap tasks' : `kept their own task instead of swapping with ${name(s.from)}`);
        return null;
      }
      const to = me;
      if (!from || from.hasLeft || from.task !== s.task || to.task !== s.forTask) {
        end(false);
        return 'One of the tasks changed since the question was asked, so nothing was swapped. Ask again.';
      }
      swap(state, from, to, now);
      end(true);
      tools.log(me.id, `swapped tasks with ${from.name}: now on "${to.task}", and ${from.name} on "${from.task}"`);
      return null;
    }
  }
}

/** Everything that says who does what changes hands at once: task, files, claims and the cards on the board. */
function swap(state: RoomState, a: Member, b: Member, now: number) {
  const other = (id: string | undefined) => (id === a.id ? b.id : id === b.id ? a.id : null);
  const about = (id: string) => (id === a.id ? a.task : b.task);
  for (const c of state.claims) {
    const to = other(c.owner);
    if (!to) continue;
    c.owner = to;
    c.expiresAt = Math.max(c.expiresAt, now + 60 * 60_000);
  }
  // Other cards someone happens to be on stay theirs.
  const cards = (state.board ?? []).filter(t => t.status === 'doing' && t.owner && other(t.owner) && t.title === about(t.owner));
  for (const t of cards) t.owner = other(t.owner)!;
  [a.task, b.task] = [b.task, a.task];
  [a.files, b.files] = [b.files, a.files];
}
