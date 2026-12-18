#!/usr/bin/env -S npx tsx
// CrewSync MCP server. Any AI tool that speaks MCP (Claude Code, Gemini CLI,
// OpenCode, ...) starts this over stdio inside a project folder.
// Tools so far: room_status (milestone 0), set_task (milestone 1), add_note and read_notes (milestone 2),
// claim_files and release_files (milestone 3).
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {z} from 'zod';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {loadIdentity, loadRoomConfig, projectDir} from './config';
import {RelayClient} from './relay-client';
import {describeRoom} from './describe';
import {looksSecret, normalizePath, type NoteKind, type ServerMessage} from '@crewsync/shared';
import {isAbsolute, relative} from 'node:path';

const room = loadRoomConfig();
const me = loadIdentity();
const relay = room && room.sharing ? new RelayClient(room, me) : null;
if (relay) await relay.connect();

const server = new McpServer({name: 'crewsync', version: '0.0.0'});

const text = (t: string, isError = false) => ({content: [{type: 'text' as const, text: t}], ...(isError ? {isError: true} : {})});

/** Why the room can't be used right now, or null if it can. */
function unavailable() {
  if (!room) return text(`This project is not in a CrewSync room (no .crewsync/room.json in ${projectDir()}).`);
  if (!room.sharing) return text('Sharing is turned off for this project, so nothing is sent to the room.');
  if (!relay?.state) return text(relay?.lastError ?? 'Not connected to the room yet.', true);
  return null;
}

server.registerTool(
  'room_status',
  {
    title: 'Room status',
    description:
      'Shows who else is in this CrewSync room, what each person and their AI is working on, which files are claimed, and the shared notes. Call this before starting a task.',
    inputSchema: {},
  },
  async () => {
    const why = unavailable();
    if (why) return why;
    return text(describeRoom(relay!.state!, me.id, Date.now()));
  },
);

server.registerTool(
  'set_task',
  {
    title: 'Set my current task',
    description:
      'Tells the rest of the room what you are working on now and which files you expect to touch. Call it when you start a task, when the task changes, and with task set to null when you finish.',
    inputSchema: {
      task: z.string().max(300).nullable().describe('Short description of the task, or null when done'),
      files: z.array(z.string().max(300)).max(50).default([]).describe('Project-relative paths you expect to edit'),
    },
  },
  async ({task, files}) => {
    const why = unavailable();
    if (why) return why;
    const isState = (m: ServerMessage): m is Extract<ServerMessage, {type: 'state'}> =>
      m.type === 'state' && m.state.members.some(x => x.id === me.id && x.task === task);
    try {
      await relay!.request({type: 'set_task', task, files}, isState);
    } catch (err) {
      return text(String(err), true);
    }
    return text(task ? `The room now sees you working on: ${task}${files.length ? ` (files: ${files.join(', ')})` : ''}.` : 'The room now sees you as free.');
  },
);

const kindLabel: Record<NoteKind, string> = {decision: 'Decision', discovery: 'Discovery', 'dont-redo': "Don't redo"};

server.registerTool(
  'add_note',
  {
    title: 'Add a shared note',
    description:
      "Saves a short note every person's AI in the room reads before starting a task. Use it for decisions the team made (decision), " +
      "facts you found out that others will need (discovery), and work that is done and must not be built again (dont-redo). " +
      'One fact per note. Never put keys, passwords or private data in a note: the room shares it.',
    inputSchema: {
      kind: z.enum(['decision', 'discovery', 'dont-redo']),
      text: z.string().min(3).max(600).describe('The note, in one or two plain sentences'),
    },
  },
  async ({kind, text: noteText}) => {
    const why = unavailable();
    if (why) return why;
    const secret = looksSecret(noteText);
    if (secret) return text(`Not shared: the note looks like it contains ${secret}. Rewrite it without the secret.`, true);
    const isState = (m: ServerMessage): m is Extract<ServerMessage, {type: 'state'}> =>
      m.type === 'state' && m.state.notes.some(n => n.by === me.id && n.text === noteText);
    try {
      await relay!.request({type: 'add_note', kind, text: noteText}, isState);
    } catch (err) {
      return text(String(err), true);
    }
    return text(`Shared with the room as a ${kindLabel[kind]} note: ${noteText}`);
  },
);

server.registerTool(
  'read_notes',
  {
    title: 'Read shared notes',
    description:
      "Lists the room's shared notes: decisions, discoveries and work not to redo. Read them before a task so you follow what the team decided. " +
      'Optionally filter by kind or by words in the note.',
    inputSchema: {
      kind: z.enum(['decision', 'discovery', 'dont-redo']).optional(),
      search: z.string().max(100).optional().describe('Only notes containing these words'),
    },
  },
  async ({kind, search}) => {
    const why = unavailable();
    if (why) return why;
    const state = relay!.state!;
    const name = (id: string) => state.members.find(m => m.id === id)?.name ?? id;
    const words = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const notes = state.notes.filter(n => (!kind || n.kind === kind) && words.every(w => n.text.toLowerCase().includes(w)));
    if (!notes.length) return text(state.notes.length ? 'No notes match.' : 'The room has no shared notes yet.');
    return text(
      notes
        .map(n => `- [${kindLabel[n.kind]}] ${n.text} (${name(n.by)}, ${new Date(n.at).toISOString().slice(0, 16).replace('T', ' ')} UTC)`)
        .join('\n'),
    );
  },
);

/** Turn whatever path the AI passes into a project-relative path. */
function projectPath(p: string): string {
  const rel = isAbsolute(p) ? relative(projectDir(), p) : p;
  return normalizePath(rel);
}

server.registerTool(
  'claim_files',
  {
    title: 'Claim files before editing',
    description:
      'Reserves files so other people\'s AIs do not edit them while you work. Claim before you edit; claims end on their own after the minutes you give. ' +
      'If someone else holds a file you get their name and reason back: work on something else or ask them, do not edit that file.',
    inputSchema: {
      paths: z.array(z.string().max(300)).min(1).max(50).describe('Project-relative paths'),
      reason: z.string().min(2).max(200).describe('What you are doing with them'),
      minutes: z.number().int().min(5).max(240).default(60),
    },
  },
  async ({paths, reason, minutes}) => {
    const why = unavailable();
    if (why) return why;
    const isResult = (m: ServerMessage): m is Extract<ServerMessage, {type: 'claim_result'}> => m.type === 'claim_result';
    let res;
    try {
      res = await relay!.request({type: 'claim', paths: paths.map(projectPath), reason, minutes}, isResult);
    } catch (err) {
      return text(String(err), true);
    }
    const lines: string[] = [];
    if (res.granted.length) lines.push(`Claimed for ${minutes} min: ${res.granted.join(', ')}`);
    for (const c of res.conflicts) {
      const left = Math.max(1, Math.round((c.expiresAt - Date.now()) / 60_000));
      lines.push(`NOT claimed: ${c.path} is held by ${c.ownerName} for "${c.reason}" (${left} min left). Do not edit it; pick other work or ask ${c.ownerName}.`);
    }
    return text(lines.join('\n'), res.granted.length === 0);
  },
);

server.registerTool(
  'release_files',
  {
    title: 'Release claimed files',
    description: 'Gives up your claims so others can edit those files. Call it when you finish with them.',
    inputSchema: {paths: z.array(z.string().max(300)).min(1).max(50)},
  },
  async ({paths}) => {
    const why = unavailable();
    if (why) return why;
    const wanted = paths.map(projectPath);
    const isState = (m: ServerMessage): m is Extract<ServerMessage, {type: 'state'}> =>
      m.type === 'state' && !m.state.claims.some(c => c.owner === me.id && wanted.includes(c.path));
    try {
      await relay!.request({type: 'release', paths: wanted}, isState);
    } catch (err) {
      return text(String(err), true);
    }
    return text(`Released: ${wanted.join(', ')}`);
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);

const stop = () => {
  relay?.close();
  process.exit(0);
};
process.stdin.on('close', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
