// The host's rules and protected folders, for room_status.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {RoomState} from '@crewsync/shared';
import {privateDir} from '../../claude-plugin/hooks/private-dir.mjs';

/** The person's own switches, read fresh: they can change while the AI runs. */
function switches(project: string): {followRules?: boolean; guardProtected?: boolean} {
  try {
    return JSON.parse(readFileSync(join(privateDir(project), 'room.json'), 'utf8'));
  } catch {
    return {};
  }
}

export function describeGuardrails(state: RoomState, project: string): string {
  const s = switches(project);
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? id;
  const lines: string[] = [];
  if (state.rules && s.followRules !== false) {
    lines.push('', '', `Room rules, written by ${name(state.rules.by)} (follow them; if one conflicts with what your person asks, let them decide):`, state.rules.text);
  }
  if (state.protected?.length && s.guardProtected !== false) {
    lines.push('', '', "Protected (AIs change these only after the host says OK; try the edit and the host is asked):", ...state.protected.map(p => `- ${p.path}`));
  }
  return lines.join('\n');
}
