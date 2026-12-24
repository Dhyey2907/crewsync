// The room's rules for plans and for changes told in plain words.
import {looksSecret, normalizePath, PLAN_LIMIT, TOLD_LIMIT, type Member, type MoreMessage, type RoomState} from '@crewsync/shared';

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
  }
}
