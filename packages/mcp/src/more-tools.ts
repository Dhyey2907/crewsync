// Tools for plans a crew checks first, changes told in plain words, and waiting for something in the room.
import {appendFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import type {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {z} from 'zod';
import {deadEndText, deadEndsFor, looksSecret, normalizePath, PLAN_TEXT, planOf, TOLD_TEXT, type RoomState, type ServerMessage} from '@crewsync/shared';
import {loadLaptopSettings, projectDir} from './config';
import type {RelayClient} from './relay-client';
import {privateDir} from '../../claude-plugin/hooks/private-dir.mjs';

type Reply = {content: Array<{type: 'text'; text: string}>; isError?: boolean};
type Tools = {
  server: McpServer;
  me: {id: string};
  unavailable: () => Reply | null;
  relay: () => RelayClient | null;
  isStateWhere: (ok: (st: RoomState) => boolean) => (m: ServerMessage) => m is Extract<ServerMessage, {type: 'state'}>;
  text: (t: string, isError?: boolean) => Reply;
};

/** What to wait for, checked by the app against the room: a board task, a file nobody holds any more, or a person. */
export type Watch = {kind: 'task' | 'file' | 'person'; id: string; label: string; then: string};

/** Finds what the AI means in the room, or says why it can't be waited for. */
export function findWatch(state: RoomState, myId: string, a: {task?: string; file?: string; person?: string; then: string}): Watch | string {
  const then = a.then.trim();
  if ([a.task, a.file, a.person].filter(Boolean).length !== 1) return 'Give exactly one of task, file or person.';
  if (a.task) {
    const q = a.task.toLowerCase();
    const open = (state.board ?? []).filter(t => t.status !== 'done');
    const hit = open.find(t => t.id === a.task) ?? open.find(t => t.title.toLowerCase() === q) ?? open.find(t => t.title.toLowerCase().includes(q));
    if (hit) return {kind: 'task', id: hit.id, label: `"${hit.title}" is done`, then};
    if ((state.board ?? []).some(t => t.id === a.task || t.title.toLowerCase().includes(q))) return 'That task is done already, so you can go on.';
    return `No open task like that on the board. Open ones: ${open.map(t => t.title).join('; ') || 'none'}.`;
  }
  if (a.file) {
    const path = normalizePath(a.file);
    const held = state.claims.find(c => c.path === path && c.owner !== myId);
    return held ? {kind: 'file', id: path, label: `${path} is free`, then} : `Nobody else holds ${path}, so you can go on.`;
  }
  const q = a.person!.toLowerCase();
  const p = state.members.find(m => !m.hasLeft && m.id !== myId && m.name.toLowerCase().includes(q));
  if (!p) return 'Nobody like that in the room.';
  return p.online ? `${p.name} is online already.` : {kind: 'person', id: p.id, label: `${p.name} is online`, then};
}

/** A line for the AI when others already tried something like this and it did not work. */
export function deadEndWarning(state: RoomState, about: string, files: string[] = []): string {
  if (loadLaptopSettings().deadEnds === false) return '';
  const known = deadEndsFor(state.notes, about, files);
  return known.length ? `\n\nAlready tried in this room without success. Don't try these again unless something changed:\n${known.map(n => `- ${n.text}`).join('\n')}` : '';
}

export function addMoreTools({server, me, unavailable, relay, isStateWhere, text}: Tools) {
  server.registerTool(
    'post_plan',
    {
      title: 'Post a plan for the crew to check',
      description:
        'Shares what you are going to do before you change files, so a teammate can say yes or ask for a change. Call it when the person wants plans checked first, or asks you to have a plan checked. ' +
        'Then end your turn: the answer is typed to you. Plain words, the steps in order, and which files.',
      inputSchema: {title: z.string().min(2).max(120), plan: z.string().min(10).max(PLAN_TEXT).describe('The steps, in plain Markdown')},
    },
    async ({title, plan}) => {
      const why = unavailable();
      if (why) return why;
      const r = relay()!;
      if (!r.state!.members.some(m => m.id !== me.id && !m.hasLeft)) return text('Nobody else is in the room, so there is nobody to check it. Show the plan to the person you work for, then go ahead.');
      try {
        await r.request({type: 'plan_post', title, text: plan}, isStateWhere(st => planOf(st.extras?.plans, me.id)?.text === plan.trim()));
      } catch (err) {
        return text(r.lastError ?? String(err), true);
      }
      return text('Your crew can see it now. End your turn here and change no files: the answer is typed to you as soon as someone gives it.');
    },
  );

  server.registerTool(
    'explain_change',
    {
      title: 'Say in plain words what changed',
      description:
        'Tells the whole room what is different now, in one to three sentences someone who does not code understands: what you see or can do now, not how it was made. Call it once when a change is finished. Never put keys or passwords in it.',
      inputSchema: {what: z.string().min(5).max(TOLD_TEXT), files: z.array(z.string().max(400)).max(40).default([]).describe('Files that changed, from the project folder')},
    },
    async ({what, files}) => {
      const why = unavailable();
      if (why) return why;
      if (loadLaptopSettings().told === false) return text('The person switched this off, so nothing was shared. Just tell them yourself.');
      const r = relay()!;
      try {
        await r.request({type: 'told_add', text: what, files}, isStateWhere(st => !!st.extras?.told?.some(t => t.by === me.id && t.text === what.trim())));
      } catch (err) {
        return text(r.lastError ?? String(err), true);
      }
      return text('Shared with the room.');
    },
  );

  server.registerTool(
    'dead_end',
    {
      title: 'Note something that did not work',
      description:
        "Tells every AI in the room what you tried that failed, so none of them tries it again. Call it when you give up on a way of doing something after really trying it: a library that doesn't fit, a fix that didn't fix it, a setting that breaks something else. Not for small typos. Never put keys or passwords in it.",
      inputSchema: {
        tried: z.string().min(5).max(250).describe('What you tried, concretely'),
        why: z.string().min(5).max(250).describe('Why it failed, with the error if there was one'),
        files: z.array(z.string().max(200)).max(5).default([]),
      },
    },
    async ({tried, why: failed, files}) => {
      const why = unavailable();
      if (why) return why;
      if (loadLaptopSettings().deadEnds === false) return text('The person switched dead ends off, so nothing was shared.');
      const note = deadEndText(tried, failed, files.map(normalizePath)).slice(0, 600);
      const secret = looksSecret(note);
      if (secret) return text(`Not shared: it looks like it contains ${secret}. Leave that out.`, true);
      const r = relay()!;
      try {
        await r.request({type: 'add_note', kind: 'dont-redo', text: note}, isStateWhere(st => st.notes.some(n => n.by === me.id && n.text === note)));
      } catch (err) {
        return text(r.lastError ?? String(err), true);
      }
      return text('Noted for the whole room. Go on with another way.');
    },
  );

  server.registerTool(
    'watch_for',
    {
      title: 'Be told when something is ready',
      description:
        'Waits for one thing in the room and then types your next step to you: a board task being finished, a file nobody else holds any more, or a teammate coming online. Give exactly one of task, file or person. Do not check again and again yourself.',
      inputSchema: {
        task: z.string().max(200).optional().describe('Id or words of a task on the board'),
        file: z.string().max(400).optional(),
        person: z.string().max(60).optional(),
        then: z.string().min(3).max(500).describe('What you will do once it is ready'),
      },
    },
    async a => {
      const why = unavailable();
      if (why) return why;
      if (loadLaptopSettings().watching === false) return text('The person switched waiting off. Ask them to tell you when it is ready.');
      const found = findWatch(relay()!.state!, me.id, a);
      if (typeof found === 'string') return text(found);
      try {
        // The app picks this up; nothing goes to the room.
        const dir = privateDir(projectDir());
        mkdirSync(dir, {recursive: true});
        appendFileSync(join(dir, 'watch.jsonl'), JSON.stringify({...found, at: Date.now()}) + '\n');
      } catch (err) {
        return text(`Could not hand it to CrewSync: ${(err as Error).message}`, true);
      }
      return text(`CrewSync waits until ${found.label} and then types your next step to you. Carry on with something else, or end your turn.`);
    },
  );
}
