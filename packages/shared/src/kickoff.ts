// Starting a project: a plan (first tasks, notes, roles) that comes from the person's AI or from a
// template. A plan is only a proposal: the person edits and ticks it, and the ticked parts go to the room
// as the same messages the board and the notes already use.
import {looksSecret, ROLES, type ClientMessage, type NoteKind} from './protocol';

export type PlanTask = {title: string; detail?: string; role?: string; kind: 'task' | 'bug'};
export type PlanNote = {kind: NoteKind; text: string};
export type PlanRole = {person: string; role: string};
export type Plan = {tasks: PlanTask[]; notes: PlanNote[]; roles: PlanRole[]};

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []).filter(x => x && typeof x === 'object') as Array<Record<string, unknown>>;
const role = (v: unknown) => ROLES.find(r => typeof v === 'string' && r.toLowerCase() === v.trim().toLowerCase());

/** Read a plan out of an AI's answer. Anything that doesn't fit is left out; null if no tasks are left. */
export function parsePlan(answer: string): Plan | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(answer.match(/\{[\s\S]*\}/)?.[0] ?? '') as Record<string, unknown>;
  } catch {
    return null;
  }
  const tasks = list(raw.tasks, 12)
    .map(t => {
      const detail = text(t.detail, 1000);
      const r = role(t.role);
      return {title: text(t.title, 200), kind: 'task' as const, ...(detail ? {detail} : {}), ...(r ? {role: r} : {})};
    })
    .filter(t => t.title);
  const notes = list(raw.notes, 8)
    .map(n => ({kind: (['decision', 'discovery', 'dont-redo'].includes(n.kind as string) ? n.kind : 'decision') as NoteKind, text: text(n.text, 1000)}))
    .filter(n => n.text);
  const roles = list(raw.roles, 20).flatMap(r => {
    const person = text(r.person, 60);
    const to = role(r.role);
    return person && to ? [{person, role: to}] : [];
  });
  return tasks.length ? {tasks, notes, roles} : null;
}

/** What the person's AI is asked. It answers with JSON; nothing it says reaches the room by itself. */
export function planPrompt(description: string): string {
  return (
    'Help a small team kick off a project. First call the crewsync room_status tool once to see who is in the room and what is already on the board. ' +
    'Then propose 4 to 8 small first tasks that can be worked on side by side, 2 to 4 short notes worth agreeing on from the start, and a role for each person in the room. ' +
    `Roles are only: ${ROLES.join(', ')}. Do not repeat tasks already on the board. Use plain words. Do not write or change any files. ` +
    'Answer with only this JSON object, no other text: ' +
    '{"tasks":[{"title":"<short task>","detail":"<one sentence: what done looks like>","role":"<role it suits>"}],' +
    '"notes":[{"kind":"decision","text":"<one sentence>"}],' +
    '"roles":[{"person":"<exact name from room_status>","role":"<role>"}]}.\n\nThe project: ' +
    description
  );
}

/** What a plan looks like as messages to the room. Things that look like keys are never sent. */
export function planMessages(plan: {tasks: PlanTask[]; notes: PlanNote[]; roles: Array<{member: string; role: string}>}, myId: string): ClientMessage[] {
  const out: ClientMessage[] = [];
  for (const r of plan.roles) out.push({type: 'set_role', role: r.role, ...(r.member === myId ? {} : {member: r.member})});
  for (const n of plan.notes) if (n.text.trim() && !looksSecret(n.text)) out.push({type: 'add_note', kind: n.kind, text: n.text.trim()});
  for (const t of plan.tasks) {
    if (!t.title.trim() || looksSecret(`${t.title}\n${t.detail ?? ''}`)) continue;
    out.push({type: 'board_add', title: t.title.trim(), kind: t.kind, ...(t.detail ? {detail: t.detail} : {}), ...(t.role ? {role: t.role} : {})});
  }
  return out;
}

export type RoomTemplate = Plan & {id: string; name: string; about: string};

const task = (title: string, r: (typeof ROLES)[number], detail: string): PlanTask => ({title, role: r, detail, kind: 'task'});
const rule = (t: string): PlanNote => ({kind: 'decision', text: `Rule: ${t}`});

/** Starting points that need no AI. Rules are plain notes: people and their AIs read them, nothing enforces them. */
export const TEMPLATES: RoomTemplate[] = [
  {
    id: 'hackathon',
    name: 'Hackathon',
    about: 'A short sprint to one working demo.',
    tasks: [
      task('Agree on the one thing the demo must show', 'Docs', 'One sentence everyone agrees on, added as a note.'),
      task('Set up the project so everyone can run it', 'Backend', 'One command starts it on every laptop.'),
      task('Build the main screen', 'Frontend', 'The screen the demo opens on, with made-up data at first.'),
      task('Build the part that does the work', 'Backend', 'The main screen shows real results instead of made-up data.'),
      task('Make it look finished', 'Design', 'Name, colours and text are the same on every screen.'),
      task('Run the whole demo twice, start to finish', 'Tests', 'Anything that breaks goes on the board as a bug.'),
      task('Write the two-minute pitch', 'Docs', 'What it is, who it is for, and what you show.'),
    ],
    notes: [
      rule('if it is not in the demo, it waits until after.'),
      rule('the project must always run. Fix a broken start before anything else.'),
      {kind: 'decision', text: 'Roles in this room: Frontend, Backend, Design. Whoever is free takes tests and the pitch.'},
    ],
    roles: [],
  },
  {
    id: 'school',
    name: 'School project',
    about: 'Shared work with a hand-in date, split fairly.',
    tasks: [
      task('Write down what the assignment asks for', 'Docs', 'Every requirement as a short list in the project.'),
      task('Agree on who does which part', 'Docs', 'Each part has one name next to it.'),
      task('Make a first rough version of every part', 'Backend', 'Rough is fine; nothing is missing.'),
      task('Put the parts together', 'Frontend', 'It reads or runs as one piece.'),
      task('Check it against the assignment', 'Tests', 'Every requirement ticked off, gaps added to the board.'),
      task('Write the report and list the sources', 'Docs', 'Everything taken from elsewhere is named.'),
      task('Hand it in a day early', 'Docs', 'Someone else has opened the handed-in version and it works.'),
    ],
    notes: [
      rule('everyone can explain every part, also the parts an AI helped with.'),
      rule("check what the school allows with AI, and say where you used it."),
      rule('write down where text, pictures and code came from as you go.'),
    ],
    roles: [],
  },
  {
    id: 'side-project',
    name: 'Side project',
    about: 'Something of your own, at an easy pace.',
    tasks: [
      task('Describe the project in five lines', 'Docs', 'What it does and who it is for, in the README.'),
      task('Pick the smallest version worth using', 'Design', 'A short list of what is in, and what is not yet.'),
      task('Set up the project so everyone can run it', 'Backend', 'The steps are in the README.'),
      task('Build that smallest version', 'Frontend', 'One of you can use it for real.'),
      task('Add a few tests for the part that matters most', 'Tests', 'They run with one command.'),
      task('Show it to one person outside the crew', 'Design', 'What confused them goes on the board.'),
    ],
    notes: [
      rule('small steps: a task should fit in one evening.'),
      rule('leave the project working when you stop, and hand over anything half done.'),
    ],
    roles: [],
  },
];
