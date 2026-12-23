// UserPromptSubmit hook: reminds Claude it works in a shared room, once per prompt.
import {findProject, forGemini, getState, loadIdentity, loadRoom, readStdin, send} from './room.mjs';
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
  'If you have to stop before a task is finished, pass it on with crewsync hand_off. To answer what someone else did, use crewsync ask_log.';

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
  JSON.stringify({hookSpecificOutput: {hookEventName: forGemini ? 'BeforeAgent' : 'UserPromptSubmit', additionalContext: context + waiting}}),
);
