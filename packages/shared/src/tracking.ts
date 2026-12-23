// Goal, milestones and small daily totals: the messages, the shapes the room keeps, and the date sums.
//
// Days are calendar days in one time zone per room (track.tz), so everyone sees the same totals. A goal's
// date ends at midnight in the time zone it was set in (goal.tz), wherever the reader is.
import type {BoardTask, RoomState} from './protocol';

/** What the room is working towards. date is a calendar date (YYYY-MM-DD) in tz. */
export type RoomGoal = {text: string; date?: string; tz: string; by: string; at: number; reachedAt?: number};

export type MilestoneKind = 'goal' | 'bugs' | 'streak';
export type Milestone = {id: string; kind: MilestoneKind; text: string; at: number};

/** One person's AI use on one day, and what they were working on (last two weeks only). */
export type DayUsage = {tokens: number; costUSD?: number; on?: Record<string, number>}; // on: tokens by task
export type DayTotals = {
  tasks?: number; // finished
  bugs?: number; // finished
  handoffs?: number;
  files?: Record<string, number>; // edits by AIs, the busiest few
  usage?: Record<string, DayUsage>; // by member id, only people who chose to be in the report
};

/** Daily totals, kept only while the host has them on. A day is here if anyone worked that day. */
export type Track = {
  tz: string;
  since: number;
  days: Record<string, DayTotals>;
  /** Who shares their AI use in the report, and since when. */
  sharing: Record<string, number>;
  /** By member id: the last running total of each AI session, so only what is new gets counted. */
  meters: Record<string, {sessions: Record<string, {tokens: number; costUSD?: number; at: number}>; task?: string}>;
};

export type TrackingMessage =
  | {type: 'goal_set'; text: string; date?: string; tz: string} // host only
  | {type: 'goal_clear'} // host only
  | {type: 'goal_reached'} // host only
  | {type: 'track'; on: boolean; tz: string} // host only: keep daily totals; off erases them
  | {type: 'usage_share'; on: boolean}; // your own AI use in the report; off erases what it holds of you

/** Added to the usage report so sessions side by side aren't mixed up: a short id, and when it began. */
export type UsageSession = {session?: string; since?: number};

export const isTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', {timeZone: tz});
    return true;
  } catch {
    return false;
  }
};

export function isDay(d: unknown): d is string {
  if (typeof d !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

export function parseTrackingMessage(m: Record<string, unknown>): TrackingMessage | null {
  switch (m.type) {
    case 'goal_set':
      if (typeof m.text !== 'string' || !m.text.trim() || m.text.length > 300 || !isTimeZone(m.tz)) return null;
      if (m.date !== undefined && !isDay(m.date)) return null;
      return {type: 'goal_set', text: m.text.trim(), tz: m.tz, ...(m.date ? {date: m.date as string} : {})};
    case 'goal_clear':
    case 'goal_reached':
      return {type: m.type};
    case 'track':
      return typeof m.on === 'boolean' && isTimeZone(m.tz) ? {type: 'track', on: m.on, tz: m.tz} : null;
    case 'usage_share':
      return typeof m.on === 'boolean' ? {type: 'usage_share', on: m.on} : null;
    default:
      return null;
  }
}

export function parseUsageSession(m: Record<string, unknown>): UsageSession {
  return {
    ...(typeof m.session === 'string' && /^[A-Za-z0-9-]{4,40}$/.test(m.session) ? {session: m.session} : {}),
    ...(typeof m.since === 'number' && Number.isFinite(m.since) && m.since > 0 ? {since: m.since} : {}),
  };
}

// ---- dates ----

const formats = new Map<string, Intl.DateTimeFormat>();
/** The calendar day (YYYY-MM-DD) it is at this moment in this time zone. */
export function dayIn(tz: string, at: number): string {
  let f = formats.get(tz);
  if (!f) formats.set(tz, (f = new Intl.DateTimeFormat('en-US', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'})));
  const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** The Monday of the week this day is in. */
export const weekStart = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** The moment this day is over in this time zone. Searched for, so clock changes come out right. */
export function endOfDay(day: string, tz: string): number {
  const mid = Date.parse(`${addDays(day, 1)}T00:00:00Z`);
  let lo = mid - 16 * 3_600_000; // still this day (or before) everywhere
  let hi = mid + 16 * 3_600_000; // the next day everywhere
  while (hi - lo > 1) {
    const m = Math.floor((lo + hi) / 2);
    if (dayIn(tz, m) > day) hi = m;
    else lo = m;
  }
  return hi;
}

// ---- goal ----

/** The board tasks and bugs that count for the goal: open ones, and those finished since it was set. */
export function goalTasks(board: BoardTask[] | undefined, goal: RoomGoal): {done: number; total: number} {
  const counted = (board ?? []).filter(t => t.status !== 'done' || (t.doneAt ?? 0) >= goal.at);
  return {done: counted.filter(t => t.status === 'done').length, total: counted.length};
}

export type GoalView = {done: number; total: number; daysLeft?: number; endsAt?: number; nudge?: string};

/** Where the goal stands right now, with a gentle line when it is slipping. */
export function goalView(state: Pick<RoomState, 'goal' | 'board'>, now: number): GoalView | null {
  const goal = state.goal;
  if (!goal) return null;
  const {done, total} = goalTasks(state.board, goal);
  const view: GoalView = {done, total};
  if (!goal.date) return view;
  view.endsAt = endOfDay(goal.date, goal.tz);
  view.daysLeft = daysBetween(dayIn(goal.tz, now), goal.date);
  if (goal.reachedAt) return view;
  const left = total - done;
  const open = left === 1 ? '1 task is' : `${left} tasks are`;
  if (now >= view.endsAt) {
    view.nudge = left ? `The date has passed and ${open} still open. Pick a new date, or trim the list to what matters.` : 'The date has passed. Mark the goal as reached, or pick a new date.';
    return view;
  }
  const time = (now - goal.at) / Math.max(1, view.endsAt - goal.at);
  if (!total) {
    if (time > 0.25) view.nudge = 'There are no tasks on the board for this goal yet. Adding a few makes it easier to start.';
  } else if (left && view.daysLeft <= 1) {
    view.nudge = `${view.daysLeft === 0 ? 'Today is the day' : 'One day to go'} and ${open} still open. Which ones can wait?`;
  } else if (time > 0.25 && done / total < time - 0.2) {
    view.nudge = `${Math.round(time * 100)}% of the time has gone and ${Math.round((done / total) * 100)}% of the tasks are done. It may help to split up the big ones, or move the date.`;
  }
  return view;
}

// ---- reading the totals ----

/** How many days in a row anyone in the crew worked, counting back from today (or yesterday, if today is still quiet). */
export function streak(days: Track['days'], today: string): number {
  let d = days[today] ? today : addDays(today, -1);
  let n = 0;
  while (days[d]) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** Every day from `from` to `to`, quiet ones included, for charts. */
export function dayRange(track: Track, from: string, to: string): Array<{day: string; totals: DayTotals}> {
  const out: Array<{day: string; totals: DayTotals}> = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({day: d, totals: track.days[d] ?? {}});
  return out;
}

export function busiestFiles(range: Array<{totals: DayTotals}>, max = 8): Array<{path: string; edits: number}> {
  const sum = new Map<string, number>();
  for (const {totals} of range) for (const [p, n] of Object.entries(totals.files ?? {})) sum.set(p, (sum.get(p) ?? 0) + n);
  return [...sum].map(([path, edits]) => ({path, edits})).sort((a, b) => b.edits - a.edits || a.path.localeCompare(b.path)).slice(0, max);
}

export type UsageRow = {id: string; tokens: number; costUSD?: number; on: Array<{task: string; tokens: number}>};

/** Who used how much between two days, in the order people joined: a report, not a ranking. */
export function usageReport(state: Pick<RoomState, 'members' | 'track'>, from: string, to: string): {rows: UsageRow[]; tokens: number; costUSD?: number; notIn: number} {
  const track = state.track;
  const here = state.members.filter(m => !m.hasLeft);
  const rows: UsageRow[] = [];
  for (const m of here) {
    if (!track?.sharing[m.id]) continue;
    const row: UsageRow = {id: m.id, tokens: 0, on: []};
    const on = new Map<string, number>();
    for (const {totals} of dayRange(track, from, to)) {
      const u = Object.hasOwn(totals.usage ?? {}, m.id) ? totals.usage![m.id] : undefined;
      if (!u) continue;
      row.tokens += u.tokens;
      if (u.costUSD !== undefined) row.costUSD = (row.costUSD ?? 0) + u.costUSD;
      for (const [t, n] of Object.entries(u.on ?? {})) on.set(t, (on.get(t) ?? 0) + n);
    }
    row.on = [...on].map(([task, tokens]) => ({task, tokens})).sort((a, b) => b.tokens - a.tokens).slice(0, 3);
    rows.push(row);
  }
  const costs = rows.filter(r => r.costUSD !== undefined);
  return {
    rows,
    tokens: rows.reduce((n, r) => n + r.tokens, 0),
    ...(costs.length ? {costUSD: costs.reduce((n, r) => n + r.costUSD!, 0)} : {}),
    notIn: here.length - rows.length,
  };
}
