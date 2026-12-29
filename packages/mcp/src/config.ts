// Where the MCP server learns which room it is in and who it is.
//
// Project settings live in room.json in the project's private folder (hooks/private-dir.mjs; never shared):
//   {"relay": "http://127.0.0.1:8787", "roomId": "trip-planner", "sharing": true}
// The person's identity lives in <CREWSYNC_HOME or ~/.crewsync>/identity.json:
//   {"id": "...", "name": "Ana", "agent": "claude-code"}
// CREWSYNC_HOME lets two test identities live on one laptop.
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {AgentKind} from '@crewsync/shared';
import {privateDir} from '../../claude-plugin/hooks/private-dir.mjs';

export type RoomConfig = {relay: string; roomId: string; sharing: boolean};
export type Identity = {id: string; name: string; agent: AgentKind};

export function projectDir(): string {
  return resolve(process.env.CREWSYNC_PROJECT ?? process.cwd());
}

export function crewsyncHome(): string {
  return resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));
}

export function loadRoomConfig(dir = projectDir()): RoomConfig | null {
  const file = join(privateDir(dir), 'room.json');
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<RoomConfig>;
  if (!raw.relay || !raw.roomId) return null;
  return {relay: raw.relay.replace(/\/+$/, ''), roomId: raw.roomId, sharing: raw.sharing !== false};
}

export function loadIdentity(home = crewsyncHome()): Identity {
  const file = join(home, 'identity.json');
  if (existsSync(file)) {
    const me = JSON.parse(readFileSync(file, 'utf8')) as Identity;
    // The AI in use right now (CrewSync sets this when it starts Gemini CLI, for example).
    if (process.env.CREWSYNC_AGENT) me.agent = process.env.CREWSYNC_AGENT as AgentKind;
    return me;
  }
  mkdirSync(home, {recursive: true});
  const identity: Identity = {
    id: randomUUID(),
    name: process.env.CREWSYNC_NAME ?? process.env.USERNAME ?? process.env.USER ?? 'Me',
    agent: (process.env.CREWSYNC_AGENT as AgentKind) ?? 'claude-code',
  };
  writeFileSync(file, JSON.stringify(identity, null, 2));
  return identity;
}

/** The switches from App settings; empty when CrewSync never saved any. */
export function loadLaptopSettings(home = crewsyncHome()): Record<string, unknown> {
  try {
    return (JSON.parse(readFileSync(join(home, 'laptop-settings.json'), 'utf8')) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
}
