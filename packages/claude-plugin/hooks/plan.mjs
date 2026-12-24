// "Check my AI's plan first": while that is on, this person's AI changes no files until its plan got a yes.
import {resolve} from 'node:path';
import {laptopChoice, toProjectPath} from './room.mjs';
import {shellWrites} from './shell-writes.mjs';

const alone = (state, me) => !(state?.members ?? []).some(m => m.id !== me.id && !m.hasLeft);

/** Why this change has to wait, or null. Without the room there is nobody to ask, so nothing waits. */
export function planStop({project, me, state, file, command, cwd, isPowerShell}) {
  if (!state || !laptopChoice('planCheck') || alone(state, me)) return null;
  if (command !== undefined) {
    // Only commands that plainly write into the project; tests and look-ups go on.
    const {targets} = shellWrites(command, isPowerShell);
    if (!targets.some(t => (p => p && !p.startsWith('.crewsync/'))(toProjectPath(project, resolve(cwd, t.dir, t.path))))) return null;
  } else if (!(p => p && !p.startsWith('.crewsync/'))(toProjectPath(project, file))) return null;
  const plan = (state.extras?.plans ?? []).findLast(p => p.by === me.id);
  if (plan?.state === 'ok') return null;
  if (!plan) return 'CrewSync: this person wants plans checked by a teammate first, so this change was stopped. Call the crewsync post_plan tool with what you are going to do, then end your turn. The answer is typed to you.';
  if (plan.state === 'waiting') return `CrewSync: your plan "${plan.title}" has no answer yet, so this change was stopped. Do not work around this. End your turn: the answer is typed to you.`;
  return `CrewSync: a teammate asked for a change in your plan "${plan.title}"${plan.note ? `: ${plan.note}` : ''}. Adjust it, call post_plan again and end your turn.`;
}
