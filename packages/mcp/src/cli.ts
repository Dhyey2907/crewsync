#!/usr/bin/env -S npx tsx
// CrewSync MCP server. Any AI tool that speaks MCP (Claude Code, Gemini CLI,
// OpenCode, ...) starts this over stdio inside a project folder.
// Tools so far: room_status (milestone 0), set_task (milestone 1).
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {z} from 'zod';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {loadIdentity, loadRoomConfig, projectDir} from './config';
import {RelayClient} from './relay-client';
import {describeRoom} from './describe';
import type {ServerMessage} from '@crewsync/shared';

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

const transport = new StdioServerTransport();
await server.connect(transport);

const stop = () => {
  relay?.close();
  process.exit(0);
};
process.stdin.on('close', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
