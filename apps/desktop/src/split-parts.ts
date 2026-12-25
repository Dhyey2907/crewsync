// The parts of a split job, and what goes to the room for them.
import type {ClientMessage, Member} from '@crewsync/shared';

export type Part = {isOn: boolean; to: string; task: string; detail: string; role: string; why: string};

export const matchPerson = (people: Member[], name: string): string => {
  const n = name.trim().toLowerCase();
  if (!n || n === 'anyone') return '';
  return (people.find(m => m.name.toLowerCase() === n) ?? people.find(m => m.name.toLowerCase().startsWith(n)))?.id ?? '';
};

/** What goes to the room for the chosen parts. Someone's first part is handed to them; more would only push the first away. */
export function partMessages(parts: Part[], myId: string, iAmBusy: boolean, goal: string, name: (id: string) => string): ClientMessage[] {
  const out: ClientMessage[] = [];
  const has = new Set<string>(iAmBusy ? [myId] : []);
  for (const p of parts.filter(x => x.isOn && x.task.trim().length > 2)) {
    const task = p.task.trim();
    const isFirst = !!p.to && !has.has(p.to);
    if (p.to) has.add(p.to);
    if (isFirst && p.to === myId) out.push({type: 'set_task', task, files: []});
    else if (isFirst) out.push({type: 'handoff', to: p.to, task, done: `Not started yet. Split from: ${goal}`.slice(0, 2000), next: (p.detail || task).slice(0, 2000), files: []});
    else out.push({type: 'board_add', kind: 'task', title: task, detail: [p.detail, p.to ? `Suggested for ${name(p.to)}.` : '', `Part of: ${goal}`].filter(Boolean).join('\n').slice(0, 2000), ...(p.role ? {role: p.role} : {})});
  }
  return out;
}
