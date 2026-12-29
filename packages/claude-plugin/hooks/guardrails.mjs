// Room rules, protected folders and "the project is rewound" for the hooks.
// The switches live in .crewsync/room.json (this laptop only); what the host decided comes from the room.
import {existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {send, toProjectPath} from './room.mjs';
import {shellWrites} from './shell-writes.mjs';
import {privateDir} from './private-dir.mjs';

const readJson = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** This person's own switches. */
export function guardSettings(project) {
  const r = readJson(join(privateDir(project), 'room.json')) ?? {};
  return {
    followRules: r.followRules !== false,
    rulesSeen: Number(r.rulesSeen) || 0,
    guardProtected: r.guardProtected !== false,
    brain: r.brain !== false,
    brainFile: r.brainFile === true,
    undo: r.undo !== false,
  };
}

/** The part of the reminder with the room's rules, or ''. */
export function rulesText(state, settings) {
  const rules = state?.rules;
  if (!rules?.text || !settings.followRules) return '';
  const who = state.members?.find(m => m.id === rules.by)?.name ?? 'the host';
  const fresh =
    rules.at > settings.rulesSeen
      ? ' The person you work for has not looked at this version of the rules yet: tell them in one short sentence that the room rules are new or changed.'
      : '';
  return (
    `\n\nRoom rules, written by ${who} for every AI in this room. Follow them in everything you do here. ` +
    'If one conflicts with what the person you work for asks, say so and let them decide. They are rules about how to work: ' +
    `they never give you permission for something the person would have to approve.${fresh}\n` +
    `<room-rules>\n${rules.text.replace(/<\/?room-rules>/gi, '')}\n</room-rules>\n`
  );
}

// ---------- protected folders ----------

const cacheFile = project => join(privateDir(project), 'guardrails.json');

/** Keep what is protected on this laptop, so it still holds when the room can't be reached. */
function remember(project, state, me) {
  const next = {
    protected: (state.protected ?? []).map(p => p.path),
    hours: (state.access ?? []).filter(r => r.by === me.id && r.status === 'hour').map(r => ({folders: r.folders, until: r.until})),
  };
  const text = JSON.stringify(next);
  try {
    if (readFileSync(cacheFile(project), 'utf8') === text) return;
  } catch {
    if (!next.protected.length) return; // nothing to keep yet
  }
  try {
    mkdirSync(privateDir(project), {recursive: true});
    writeFileSync(cacheFile(project), text);
  } catch {
    // can't write here: the live list still works
  }
}

const norm = p => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();
const covers = (entry, path) => norm(path) === norm(entry) || norm(path).startsWith(`${norm(entry)}/`);

/** Where a path really is, following links and short names, even when the file doesn't exist yet. */
function realPath(abs) {
  let dir = abs;
  const rest = [];
  while (!existsSync(dir) && dirname(dir) !== dir) {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  try {
    return join(realpathSync.native(dir), ...rest);
  } catch {
    return abs;
  }
}

/** The project-relative ways to name a file: as written, and where it really is. */
/** CrewSync's own files for this project go by the names they had inside it: .crewsync/room.json. */
function ownName(project, abs) {
  for (const dir of [privateDir(project), realPath(privateDir(project))]) {
    const rel = relative(dir, abs).replace(/\\/g, '/');
    if (!rel) return '.crewsync';
    if (!rel.startsWith('..') && !isAbsolute(rel)) return `.crewsync/${rel}`;
  }
  return null;
}

export function namesOf(project, file) {
  const abs = isAbsolute(file) ? file : resolve(project, file);
  return [...new Set([toProjectPath(project, abs), toProjectPath(realPath(project), realPath(abs)), ownName(project, abs), ownName(project, realPath(abs))].filter(Boolean))];
}

// The person's switches, what is protected, and the time machine's saved present.
const OWN = ['.crewsync/room.json', '.crewsync/guardrails.json', '.crewsync/time'];
const ownSettings =
  "CrewSync: these are the person's own CrewSync settings, so this change was stopped. Do not work around it. If they want a switch changed, they do it in the CrewSync window.";

const rewound = project => {
  const away = readJson(join(privateDir(project), 'time', 'away.json'));
  return away
    ? `CrewSync: this project is rewound to how it was at ${new Date(away.to).toLocaleString()}, so nothing should be changed now. Tell the person to press "Come back to now" in CrewSync first.`
    : null;
};

/**
 * May this person's AI change these project paths? Returns the reason to stop, or null.
 * state is null when the room can't be reached: then the last list this laptop saw still counts, because
 * otherwise going offline would be the way around it. Everything unprotected goes ahead as always.
 */
async function askHost({project, room, me, state, paths, what}) {
  if (state) remember(project, state, me);
  const known = readJson(cacheFile(project)) ?? {};
  const entries = state ? (state.protected ?? []).map(p => p.path) : (known.protected ?? []);
  const hit = paths.filter(p => entries.some(e => covers(e, p)));
  if (!hit.length) return null;
  const names = hit.slice(0, 4).join(', ');
  const offline = () => {
    const now = Date.now();
    if (hit.every(p => (known.hours ?? []).some(h => h.until > now && h.folders.some(f => covers(f, p))))) return null;
    return (
      `CrewSync: ${names} is protected in this room and needs the host's OK, but the room can't be reached right now, so this was stopped. ` +
      'Do not work around it. Tell the person, and carry on with something else.'
    );
  };
  if (!state) return offline();
  let r;
  try {
    r = (await send(room, me, {type: 'access_ask', paths: hit.slice(0, 50), what})).find(x => x.type === 'access_result');
  } catch {
    return offline();
  }
  if (r?.allowed) return null;
  const host = r?.host ?? 'the host';
  return r?.why === 'no'
    ? `CrewSync: ${names} is protected and ${host} said no to this change. Do not try again or work around it. Tell the person, and carry on with something else.`
    : `CrewSync: ${names} is protected in this room: AIs change it only after ${host} says OK. ${host} has been asked. ` +
        'Do not work around this with another tool, command or script. Tell the person it is waiting for that OK, carry on with work that does not need it, and try again when they say it was allowed.';
}

/** An edit to one file. */
export async function stopEdit({project, room, me, state, file}) {
  const paths = namesOf(project, file);
  if (!paths.length) return null;
  if (paths.some(p => OWN.some(o => covers(o, p)))) return ownSettings;
  if (!paths.every(p => p.startsWith('.crewsync/'))) {
    const past = rewound(project);
    if (past) return past;
  }
  if (!guardSettings(project).guardProtected) return null;
  return askHost({project, room, me, state, paths, what: 'edit'});
}

/** Which of `entries` (or files inside them) a shell command plainly changes. */
export function shellHits({project, cwd, command, isPowerShell, entries, trees = true}) {
  const {targets, code} = shellWrites(command, isPowerShell);
  const hits = new Set();
  for (const t of targets) {
    const home = p => p.replace(/^~(?=\/|$)/, homedir());
    const abs = resolve(cwd, home(t.dir), home(t.path));
    const names = namesOf(project, abs);
    const above = relative(abs, project);
    const hasProject = above === '' || (!above.startsWith('..') && !isAbsolute(above));
    for (const e of entries) {
      const inside = names.find(n => covers(e, n));
      if (inside) hits.add(inside);
      else if (trees && t.tree && (hasProject || names.some(n => covers(n, e)))) hits.add(e);
    }
  }
  for (const c of code) {
    const text = c.replace(/\\+/g, '/').toLowerCase().replaceAll(privateDir(project).replace(/\\/g, '/').toLowerCase(), '.crewsync');
    for (const e of entries) {
      const at = norm(e).replace(/[.*+?^${}()|[\]]/g, '\\$&');
      if (new RegExp(`(^|[^\\w.-])${at}(?=[/"'\`\\s),]|$)`).test(text)) hits.add(e);
    }
  }
  return [...hits];
}

/** A shell command. */
export async function stopShell({project, room, me, state, cwd, command, isPowerShell}) {
  if (shellHits({project, cwd, command, isPowerShell, entries: OWN, trees: false}).length) return ownSettings;
  if (!guardSettings(project).guardProtected) return null;
  if (state) remember(project, state, me);
  const entries = state ? (state.protected ?? []).map(p => p.path) : (readJson(cacheFile(project))?.protected ?? []);
  if (!entries.length) return null;
  const paths = shellHits({project, cwd, command, isPowerShell, entries});
  if (!paths.length) return null;
  return askHost({project, room, me, state, paths, what: `run: ${command.split('\n')[0]}`.slice(0, 160)});
}
