// Goal, milestones and daily totals: what the room keeps about them. Totals are small on purpose (the
// whole room state goes to everyone on every change): eight weeks of days, a few files per day, and
// everything together under TRACK_BYTES.
import {
  addDays,
  dayIn,
  isSafeSharedPath,
  looksSecret,
  normalizePath,
  streak,
  type BoardTask,
  type DayTotals,
  type Member,
  type MilestoneKind,
  type RoomState,
  type TrackingMessage,
  type UsageSession,
} from '@crewsync/shared';

const DAYS_KEPT = 56;
const TASKS_KEPT = 14; // days for which "what it was used on" is kept
const FILES_TODAY = 40;
const FILES_KEPT = 5; // per finished day
const SESSIONS_KEPT = 20;
const TRACK_BYTES = 40_000;
const STREAKS = [3, 5, 7, 14, 21, 30, 50];
const BUGS_FOR_MILESTONE = 3; // so that one small bug, reported and fixed, isn't an event
const DAY_MS = 86_400_000;

type Say = (text: string) => void;

/** Names and paths come from others, so never let one reach an object's prototype. */
function bump(into: Record<string, number>, key: string, by: number) {
  if (key !== '__proto__') into[key] = (Object.hasOwn(into, key) ? into[key] : 0) + by;
}

const top = (r: Record<string, number>, n: number) => Object.fromEntries(Object.entries(r).sort((a, b) => b[1] - a[1]).slice(0, n));

function milestone(state: RoomState, kind: MilestoneKind, text: string, now: number) {
  state.milestones = [...(state.milestones ?? []), {id: `${kind}-${now.toString(36)}`, kind, text, at: now}].slice(-20);
}

/** Someone worked: today's totals, started if this is the day's first work. Null while totals are off. */
export function worked(state: RoomState, now: number): DayTotals | null {
  const track = state.track;
  if (!track) return null;
  const today = dayIn(track.tz, now);
  if (!track.days[today]) {
    // A new day: earlier days shrink to what the charts need, and the oldest go.
    for (const [day, totals] of Object.entries(track.days)) {
      if (day <= addDays(today, -DAYS_KEPT)) {
        delete track.days[day];
        continue;
      }
      if (totals.files) totals.files = top(totals.files, FILES_KEPT);
      if (day <= addDays(today, -TASKS_KEPT)) for (const u of Object.values(totals.usage ?? {})) delete u.on;
    }
    track.days[today] = {};
    const n = streak(track.days, today);
    if (STREAKS.includes(n)) {
      milestone(state, 'streak', `${n} days in a row with work on this project`, now);
    }
  }
  while (JSON.stringify(track.days).length > TRACK_BYTES) {
    const oldest = Object.keys(track.days).sort()[0];
    if (oldest === today) break;
    delete track.days[oldest];
  }
  return track.days[today];
}

/** An AI's report of an edit counts for the busiest files; every report counts as work. */
export function countActivity(state: RoomState, text: string, now: number) {
  const m = text.match(/^(edited|wrote|ran:) (.+)$/s);
  const day = m && worked(state, now);
  if (!day || m[1] === 'ran:') return;
  const path = normalizePath(m[2]);
  if (path.length > 120 || path === 'a file outside the project' || !isSafeSharedPath(path) || looksSecret(path)) return;
  day.files ??= {};
  if (Object.hasOwn(day.files, path) || Object.keys(day.files).length < FILES_TODAY) bump(day.files, path, 1);
}

export function countHandoff(state: RoomState, task: string, now: number) {
  const day = worked(state, now);
  if (day && !/^report:/i.test(task)) day.handoffs = (day.handoffs ?? 0) + 1; // a report back isn't new work
}

/** A board item is about to be marked done (call it before the change, so finishing twice counts once). */
export function countFinished(state: RoomState, t: BoardTask, now: number) {
  if (t.status === 'done') return;
  const day = worked(state, now);
  if (day) {
    if (t.kind === 'bug') day.bugs = (day.bugs ?? 0) + 1;
    else day.tasks = (day.tasks ?? 0) + 1;
  }
  if (t.owner) rememberTask(state, t.owner, t.title);
  if (t.kind !== 'bug') return;
  const others = (state.board ?? []).filter(x => x.kind === 'bug' && x.id !== t.id);
  if (others.some(x => x.status !== 'done')) return;
  const last = (state.milestones ?? []).findLast(m => m.kind === 'bugs')?.at ?? 0;
  const fixed = 1 + others.filter(x => (x.doneAt ?? 0) > last).length;
  if (fixed >= BUGS_FOR_MILESTONE) {
    milestone(state, 'bugs', `The bug list is clear: ${fixed} fixed, none open`, now);
  }
}

/** The task someone just stopped having: their AI reports its use a moment later, and it belongs to that task. */
export function rememberTask(state: RoomState, id: string, task: string | null) {
  const mine = state.track && Object.hasOwn(state.track.meters, id) ? state.track.meters[id] : undefined;
  if (mine && task) mine.task = task;
}

/**
 * Add what is new in a session's running total to today, for people who chose to be in the report.
 * A session that began before they chose (or that we can't place) only sets the starting point.
 */
export function countUsage(state: RoomState, me: Member, msg: {tokens: number; costUSD?: number} & UsageSession, now: number) {
  const track = state.track;
  if (!track || !Object.hasOwn(track.sharing, me.id)) return;
  const mine = (track.meters[me.id] ??= {sessions: {}});
  const id = msg.session ?? 'default';
  const prev = Object.hasOwn(mine.sessions, id) ? mine.sessions[id] : undefined;
  let tokens = 0;
  let cost: number | undefined;
  let costNow = msg.costUSD ?? prev?.costUSD;
  if (prev && (msg.session || msg.tokens >= prev.tokens)) {
    tokens = Math.max(0, msg.tokens - prev.tokens);
    if (msg.costUSD !== undefined && prev.costUSD !== undefined) cost = Math.max(0, msg.costUSD - prev.costUSD);
  } else {
    // No session id (an older plugin): a total that dropped means a new session.
    const began = prev ? now : msg.since;
    if (began !== undefined && began >= track.sharing[me.id] && now - began < DAY_MS) {
      tokens = msg.tokens;
      cost = msg.costUSD;
      costNow ??= 0; // cost arrives a turn late: count it from zero when it does
    }
  }
  mine.sessions[id] = {tokens: msg.tokens, at: now, ...(costNow !== undefined ? {costUSD: costNow} : {})};
  const ids = Object.keys(mine.sessions);
  if (ids.length > SESSIONS_KEPT) delete mine.sessions[ids.sort((a, b) => mine.sessions[a].at - mine.sessions[b].at)[0]];

  const task = (me.task ?? mine.task ?? 'No task set').slice(0, 60);
  delete mine.task;
  if (!tokens && !cost) return;
  const day = worked(state, now);
  if (!day) return;
  day.usage ??= {};
  const u = (day.usage[me.id] ??= {tokens: 0});
  u.tokens += tokens;
  if (cost !== undefined) u.costUSD = (u.costUSD ?? 0) + cost;
  u.on ??= {};
  bump(u.on, Object.hasOwn(u.on, task) || Object.keys(u.on).length < 5 ? task : 'Other work', tokens);
}

/** Someone left, or doesn't want their AI use in the report any more: take out what it holds of them. */
export function forgetUsage(state: RoomState, id: string) {
  const track = state.track;
  if (!track) return;
  delete track.sharing[id];
  delete track.meters[id];
  for (const totals of Object.values(track.days)) {
    if (!totals.usage) continue;
    delete totals.usage[id];
    if (!Object.keys(totals.usage).length) delete totals.usage;
  }
}

/** The goal and the switches. Returns why not, or null when done. */
export function handleTracking(state: RoomState, me: Member, msg: TrackingMessage, now: number, say: Say): string | null {
  if (msg.type === 'usage_share') {
    if (!msg.on) {
      forgetUsage(state, me.id);
      return null;
    }
    if (!state.track) return 'The host has to turn on daily totals first';
    if (me.id !== '__proto__' && !Object.hasOwn(state.track.sharing, me.id)) state.track.sharing[me.id] = now;
    return null;
  }
  if (state.host !== me.id) return 'Only the host can do that';
  switch (msg.type) {
    case 'goal_set': {
      const secret = looksSecret(msg.text);
      if (secret) return `Goal not set: it looks like it contains ${secret}.`;
      // Changing the words or the date keeps the progress so far; a goal after a reached one starts fresh.
      const old = state.goal && !state.goal.reachedAt ? state.goal : null;
      state.goal = {text: msg.text, tz: msg.tz, by: me.id, at: old?.at ?? now, ...(msg.date ? {date: msg.date} : {})};
      say(old ? `changed the goal: ${msg.text}` : `set the goal: ${msg.text}`);
      return null;
    }
    case 'goal_clear':
      if (state.goal) say('took the goal away');
      delete state.goal;
      return null;
    case 'goal_reached':
      if (!state.goal || state.goal.reachedAt) return 'There is no open goal';
      state.goal.reachedAt = now;
      milestone(state, 'goal', `Goal reached: ${state.goal.text}`, now);
      say(`marked the goal as reached: ${state.goal.text}`);
      return null;
    case 'track':
      if (msg.on === !!state.track) return null;
      if (msg.on) state.track = {tz: msg.tz, since: now, days: {}, sharing: {}, meters: {}};
      else delete state.track;
      say(msg.on ? 'turned on daily totals' : 'turned off daily totals and erased them');
      return null;
  }
}
