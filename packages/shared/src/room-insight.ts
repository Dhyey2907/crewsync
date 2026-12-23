// What the room's own log can tell without asking an AI: who knows a part of the code best, what happened
// while you were away, and roughly what a task will use.
import {LOG_LIMIT, type RoomState} from './protocol';
import type {ModelName} from './models';

const STOP = new Set(
  ('the and for with that this from what when where which does how why who are was were has have can could should would will into ' +
    'about there their they you your our not but use used using work works working file files code project task make made step').split(' '),
);
/** The words of a text that say what it is about. */
export function topicWords(text: string): string[] {
  const w = text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(w.filter(x => !STOP.has(x)).map(x => (x.length > 3 ? x.replace(/s$/, '') : x)))];
}

const editedFile = (line: string) => line.match(/^(?:edited|wrote|changed) (?!a note: |a file outside the project)(\S.*)$/)?.[1];

// ---------- who knows this part of the code best ----------

export type Expert = {id: string; score: number; why: string};

/** Everyone the room connects to this question, best first, each with the reason in plain words. */
export function findExperts(state: RoomState, question: string, askerId: string): Expert[] {
  const paths = (question.match(/[\w@.-]*[/\\][\w@./\\-]*\w|\b[\w-]+\.[A-Za-z]\w{0,5}\b/g) ?? []).map(p =>
    p.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase(),
  );
  const about = topicWords(question);
  const hitsPath = (file: string) => {
    const f = file.toLowerCase();
    if (paths.some(p => f === p || f.endsWith(`/${p}`) || f.startsWith(`${p}/`) || f.includes(`/${p}/`))) return 3;
    const parts = topicWords(file.replace(/\.\w+$/, ''));
    return about.some(a => parts.includes(a)) ? 2 : 0;
  };
  const hitsText = (t: string) => {
    const w = topicWords(t);
    return about.filter(a => w.includes(a)).length;
  };
  const out: Expert[] = [];
  for (const m of state.members) {
    if (m.hasLeft || m.id === askerId) continue;
    const edits = new Map<string, number>();
    const tasks = new Set<string>();
    let score = 0;
    for (const l of state.log) {
      if (l.by !== m.id) continue;
      const file = editedFile(l.text);
      const near = file ? hitsPath(file) : 0;
      if (file && near) {
        edits.set(file, (edits.get(file) ?? 0) + 1);
        score += near;
      }
      const task = (l.text.match(/^(?:started|finished|took the task|took the bug): (.+)$/) ?? l.text.match(/^took over "(.+)" from /))?.[1];
      if (task && !tasks.has(task) && hitsText(task)) {
        score += 2 * Math.min(2, hitsText(task));
        tasks.add(task);
      }
    }
    const claims = state.claims.filter(c => c.owner === m.id && hitsPath(c.path)).map(c => c.path);
    const on = m.files.filter(f => hitsPath(f) && !claims.includes(f));
    score += 3 * claims.length + 2 * on.length;
    if (!score) continue;
    const top = [...edits].sort((a, b) => b[1] - a[1]).slice(0, 2);
    const why = [
      ...top.map(([f, n]) => `changed ${f}${n > 1 ? ` ${n} times` : ''}`),
      ...(claims.length ? [`has claimed ${claims.slice(0, 2).join(' and ')}`] : []),
      ...(on.length ? [`is working on ${on.slice(0, 2).join(' and ')}`] : []),
      ...(tasks.size ? [`had the task "${[...tasks].pop()}"`] : []),
    ].join(', ');
    out.push({id: m.id, score, why: why.slice(0, 400)});
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------- catching up ----------

export type CatchUp = {since: number; groups: Array<{title: string; items: string[]}>; hasGap: boolean};

/** What happened in the room since `since`, from the room's own log (no AI). Null if nothing did. */
export function catchUp(state: RoomState, myId: string, since: number): CatchUp | null {
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? 'Someone'));
  const t = state.teamwork ?? {};
  const log = state.log.filter(l => l.at > since && l.by !== myId);
  const groups: CatchUp['groups'] = [];
  const add = (title: string, items: string[], max = 6) => {
    const u = [...new Set(items)];
    if (u.length) groups.push({title, items: u.length > max ? [...u.slice(0, max), `and ${u.length - max} more`] : u});
  };
  const myName = state.members.find(m => m.id === myId)?.name;
  add('For you', [
    ...state.handoffs.filter(h => h.to === myId && h.status === 'open' && h.at > since).map(h => `${name(h.from)} handed you "${h.task}"`),
    ...log
      .filter(l => myName && l.text.startsWith('took over "') && l.text.endsWith(` from ${myName}`))
      .map(l => `${name(l.by)} ${l.text.slice(0, -myName!.length)}you`),
    ...(t.questions ?? [])
      .filter(q => q.from === myId && (q.answeredAt ?? 0) > since)
      .map(q => `${name(q.to)}'s AI ${q.status === 'answered' ? 'answered' : "couldn't answer"} "${q.question}"`),
    ...(t.pipelines ?? [])
      .filter(p => p.by === myId && p.status === 'running' && p.steps.some(s => s.status === 'stuck'))
      .map(p => `Your pipeline "${p.title}" is stuck`),
  ]);
  add('Finished', [
    ...log.filter(l => l.text.startsWith('finished: ')).map(l => `${name(l.by)}: ${l.text.slice(10)}`),
    ...(t.pipelines ?? []).filter(p => p.status === 'done' && (p.endedAt ?? 0) > since).map(p => `The pipeline "${p.title}"`),
  ]);
  add('Decided and found out', state.notes.filter(n => n.at > since && n.by !== myId).map(n => `${n.text} (${name(n.by)})`));
  const files = new Map<string, Set<string>>();
  for (const l of log) {
    const f = editedFile(l.text);
    if (f) files.set(l.by, (files.get(l.by) ?? new Set<string>()).add(f));
  }
  add('Files changed', [...files].map(([by, f]) => `${name(by)}: ${[...f].slice(0, 5).join(', ')}${f.size > 5 ? ` and ${f.size - 5} more` : ''}`));
  add('New on the board', (state.board ?? []).filter(b => b.at > since && b.by !== myId && b.status === 'todo').map(b => `${b.kind === 'bug' ? 'Bug: ' : ''}${b.title}`));
  add('People', log.filter(l => /^(joined the room|left the room|removed .+ from the room)/.test(l.text)).map(l => `${name(l.by)} ${l.text}`));
  const chat = (state.chat ?? []).filter(c => c.at > since && c.by !== myId).length;
  if (chat) add('Chat', [`${chat} new ${chat === 1 ? 'message' : 'messages'}`]);
  // The room keeps a limited log: say so when it no longer reaches back far enough.
  return groups.length ? {since, groups, hasGap: state.log.length >= LOG_LIMIT && state.log[0].at > since} : null;
}

// ---------- what a task may use ----------

/** What one task used on this laptop. Titles: every name it went by (the board's and the AI's own). */
export type TaskCost = {titles: string[]; tokens: number; costUSD?: number; model?: ModelName; at: number};
export type CostLog = {tasks: TaskCost[]; pending: string[]; ready?: boolean; last?: {at: number; tokens: number; costUSD?: number; task?: number}};
export const emptyCostLog: CostLog = {tasks: [], pending: []};

/**
 * Follows this person's task and their AI's usage reports. A report comes at the end of each turn, so its
 * tokens belong to the tasks seen since the report before; its dollars are one turn late (see turn-end.mjs),
 * so they belong to that earlier task. Returns the same object when nothing changed.
 */
export function trackCost(log: CostLog, me: {task: string | null; usage?: {tokens: number; costUSD?: number; at: number}}, model: ModelName | null): CostLog {
  let next = log;
  if (me.task && !log.pending.includes(me.task)) next = {...next, pending: [...next.pending, me.task].slice(-6)};
  const u = me.usage;
  if (!u) return next.ready ? next : {...next, ready: true};
  if (next.last?.at === u.at) return next;
  // The very first report seen may be old news from before CrewSync started counting.
  const counts = !!next.last || !!next.ready;
  const tasks = next.tasks.map(t => ({...t}));
  const isNew = !next.last || u.tokens < next.last.tokens;
  const dTokens = isNew ? u.tokens : u.tokens - next.last!.tokens;
  let index = -1;
  if (counts && next.pending.length && dTokens > 0) {
    index = tasks.findIndex((t, i) => i >= tasks.length - 5 && u.at - t.at < 6 * 3600_000 && t.titles.some(x => next.pending.includes(x)));
    if (index < 0) index = tasks.push({titles: [], tokens: 0, at: u.at, ...(model ? {model} : {})}) - 1;
    const t = tasks[index];
    t.titles = [...new Set([...t.titles, ...next.pending])].slice(-6);
    t.tokens += dTokens;
    t.at = u.at;
  }
  const before = next.last?.task;
  if (!isNew && before !== undefined && tasks[before] && u.costUSD !== undefined) {
    const d = u.costUSD - (next.last!.costUSD ?? 0);
    if (d > 0) tasks[before].costUSD = (tasks[before].costUSD ?? 0) + d;
  }
  const cut = Math.max(0, tasks.length - 200);
  return {
    tasks: tasks.slice(cut),
    pending: me.task ? [me.task] : [],
    ready: true,
    last: {at: u.at, tokens: u.tokens, ...(u.costUSD !== undefined ? {costUSD: u.costUSD} : {}), ...(index >= cut ? {task: index - cut} : {})},
  };
}

export type CostGuess = {from: 'similar' | 'any' | 'none'; count: number; tokens?: [number, number]; costUSD?: [number, number]};

/** A rough range from what similar tasks used on this laptop, or 'none' when there is nothing to go by. */
export function guessCost(tasks: TaskCost[], text: string, model: ModelName | null): CostGuess {
  const w = topicWords(text);
  const isLike = (t: TaskCost) => {
    const tw = topicWords(t.titles.join(' '));
    const shared = w.filter(x => tw.includes(x)).length;
    return shared >= Math.min(2, w.length) && shared / Math.max(1, Math.min(w.length, tw.length)) >= 0.4;
  };
  const range = (n: number[], lo: number, hi: number): [number, number] | undefined => (n.length ? [Math.min(...n) * lo, Math.max(...n) * hi] : undefined);
  const costs = (t: TaskCost[]) => t.flatMap(x => x.costUSD ?? []);
  let set = w.length ? tasks.filter(isLike) : [];
  const sameModel = set.filter(t => (t.model ?? null) === model);
  if (sameModel.length) set = sameModel;
  if (set.length) return {from: 'similar', count: set.length, tokens: range(set.map(t => t.tokens), 0.6, 1.7), costUSD: range(costs(set), 0.6, 1.7)};
  if (tasks.length < 3) return {from: 'none', count: tasks.length};
  return {from: 'any', count: tasks.length, tokens: range(tasks.map(t => t.tokens), 1, 1), costUSD: range(costs(tasks), 1, 1)};
}

const tok = (t: number) => (t >= 1_000_000 ? `${(t / 1_000_000).toFixed(1)}M` : t >= 1000 ? `${Math.round(t / 1000)}k` : String(Math.round(t)));
const usd = (d: number) => `$${Math.max(0.01, d).toFixed(2)}`;
export function guessText(g: CostGuess): string {
  if (g.from === 'none' || !g.tokens) return 'No guess: your AI has not finished enough tasks on this laptop to go by.';
  const amount = `${g.costUSD ? `${usd(g.costUSD[0])} to ${usd(g.costUSD[1])}, ` : ''}${tok(g.tokens[0])} to ${tok(g.tokens[1])} tokens`;
  return g.from === 'similar'
    ? `Rough guess: ${amount}, from ${g.count} similar ${g.count === 1 ? 'task' : 'tasks'} on this laptop. It can be well off.`
    : `Nothing similar to go by. Your last ${g.count} tasks used ${amount} each, so take this as a feeling for the size only.`;
}
