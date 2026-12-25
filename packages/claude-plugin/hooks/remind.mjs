// UserPromptSubmit hook: reminds Claude it works in a shared room, once per prompt.
import {findProject, forGemini, getState, laptopChoice, laptopSwitch, loadIdentity, loadRoom, readStdin, send} from './room.mjs';
import {guardSettings, rulesText} from './guardrails.mjs';

const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
if (!room || !room.sharing) process.exit(0);

const context =
  `This project is in the CrewSync room "${room.roomId}" with other people and their AIs. ` +
  'Before starting, call the crewsync room_status tool and take it into account: do not redo work someone else is doing, and follow the shared notes. ' +
  'When you start a task, call crewsync set_task with the task and the files you expect to touch, and claim_files for the files you will edit. ' +
  'Files claimed by someone else are blocked: do not edit them. ' +
  'Record decisions, discoveries and finished work with crewsync add_note, and release_files when done. ' +
  (laptopSwitch('told') ? 'When a change people will notice is finished, tell the room once with crewsync explain_change, in plain words. ' : '') +
  'If you have to stop before a task is finished, pass it on with crewsync hand_off. To answer what someone else did, use crewsync ask_log.';

// Said right when it matters: a tool's own description is only seen once the AI looks for that tool.
const asksForPrompt = /\bprompts?\b/i.test(input.prompt ?? '') && !String(input.prompt).startsWith('CrewSync:') && laptopSwitch('copyPrompts');
const clipboard = asksForPrompt
  ? ' If the user asks you to write a prompt, also call crewsync copy_prompt with it in the same turn, so it lands in their clipboard; still show it in your answer.'
  : '';

// Mention anything handed to this person, so the AI offers to take it over.
let waiting = '';
const me = loadIdentity();
if (me) {
  // The room sees this AI start thinking about the new prompt.
  const thinking = room.aiStatus ? send(room, me, {type: 'ai_state', state: 'thinking'}).catch(() => {}) : null;
  try {
    const state = await getState(room, me);
    const name = id => state?.members?.find(m => m.id === id)?.name ?? id;
    const role = state?.members?.find(m => m.id === me.id)?.role;
    waiting += rulesText(state, guardSettings(project));
    if (laptopChoice('planCheck') && state?.members?.some(m => m.id !== me.id && !m.hasLeft) && !String(input.prompt).startsWith('CrewSync:'))
      waiting += ' This person wants plans checked first: if this prompt asks for something new to be built or changed, call crewsync post_plan with your plan and end your turn before you change any file. The answer is typed to you.';
    const systems = (state?.members ?? []).filter(m => m.system && !m.hasLeft);
    if (new Set(systems.map(m => m.system)).size > 1)
      waiting += ` People here use different computers (${systems.map(m => `${m.name}: ${{mac: 'Mac', windows: 'Windows', linux: 'Linux'}[m.system]}`).join(', ')}): give each of them commands and paths for their system, and keep what you commit working on all of them.`;
    if (role) waiting += ` Your role in this crew: ${role}. Prefer work that fits it.`;
    const open = (state?.handoffs ?? []).filter(h => h.to === me.id && h.status === 'open');
    if (open.length) {
      waiting +=
        ' Waiting for you: ' +
        open.map(h => `${name(h.from)} handed you "${h.task}" (handoff id ${h.id})`).join('; ') +
        '. Tell the user, and use crewsync accept_handoff if they want you to take it over.';
    }
  } catch {
    // relay unreachable: the reminder still goes out without this part
  }
  await thinking;
}

process.stdout.write(
  JSON.stringify({hookSpecificOutput: {hookEventName: forGemini ? 'BeforeAgent' : 'UserPromptSubmit', additionalContext: context + clipboard + waiting}}),
);
