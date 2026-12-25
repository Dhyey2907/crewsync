// Which system someone's laptop runs, so people and AIs write commands and paths that work for everyone.
import type {Member} from './protocol';

export const SYSTEMS = ['mac', 'windows', 'linux'] as const;
export type System = (typeof SYSTEMS)[number];

export const systemOf = (platform: string): System | undefined => (platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : platform === 'linux' ? 'linux' : undefined);
export const systemName = (s: System | undefined): string | null => (s === 'mac' ? 'Mac' : s === 'windows' ? 'Windows' : s === 'linux' ? 'Linux' : null);

/** What an AI has to know when the crew isn't all on the same system, or '' when it makes no difference. */
export function mixedSystems(members: Array<Pick<Member, 'id' | 'name' | 'system' | 'hasLeft'>>, myId: string | undefined): string {
  const known = members.filter(m => m.system && !m.hasLeft);
  if (new Set(known.map(m => m.system)).size < 2) return '';
  const list = known.map(m => `${m.name}${m.id === myId ? ' (your person)' : ''}: ${systemName(m.system)}`).join(', ');
  return `People here use different computers (${list}). Give a teammate commands and paths for their system, and keep scripts, paths and file names you commit working on all of them.`;
}
