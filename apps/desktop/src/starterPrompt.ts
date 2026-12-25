// The prompt a person pastes at the start of an AI session, so it knows about CrewSync before the first task.
// Works for any AI that has the CrewSync tools; names come from the room, so they are kept to one plain line.
import {cleanLine, mixedSystems, systemName, type RoomState} from '@crewsync/shared';

export type StarterOptions = {copyPrompts?: boolean; aiMessages?: boolean; skills?: boolean; told?: boolean; watching?: boolean; planCheck?: boolean; proofOfDone?: boolean};

/** isByItself: the AI gets it as background when it starts, not as a first message, so it asks nothing of it. */
export function starterPrompt(state: RoomState | null, myId: string | undefined, project: string, on: StarterOptions = {}, isByItself = false): string {
  const people = (state?.members ?? []).filter(m => !m.hasLeft);
  const me = people.find(m => m.id === myId);
  const others = people.filter(m => m.id !== myId);
  const about = (m: (typeof people)[number]) => [cleanLine(m.name, 60), systemName(m.system), m.role && cleanLine(m.role, 40), m.online ? 'online' : 'away'].filter(Boolean).join(', ');
  const mixed = mixedSystems(people.map(m => ({...m, name: cleanLine(m.name, 60)})), myId);
  const lines = [
    `You are working inside CrewSync on the project "${cleanLine(project, 80)}". CrewSync is a room where friends build one project together. Each person has their own AI on their own laptop, and you are the AI of ${me ? cleanLine(me.name, 60) : 'the person typing here'}.`,
    '',
    'Who is here:',
    `- ${me ? about(me) : 'You'} (your person)`,
    ...(others.length ? others.map(m => `- ${about(m)}`) : ['- nobody else yet']),
    ...(mixed ? [mixed] : []),
    '',
    'You have tools named crewsync. How to use them:',
    '1. Before you start anything, call room_status. It shows who is doing what, which files are taken, the board and the shared notes. Do not redo or undo what someone else is on.',
    '2. When you start a task, call set_task with the files you expect to touch, and claim_files for the ones you will edit. Never edit a file someone else claimed: pick other work, or ask them.',
    '3. Write decisions and discoveries the others need with add_note. When you are done, call release_files, and finish_task if it came from the board (take_task and add_to_board are for the board too, and tick_step for the steps of a task).',
    '4. If you have to stop halfway, pass the work on with hand_off: what is done, what is left, which files.',
    '',
    'How to talk to the others:',
    ...(on.aiMessages !== false
      ? ["- To ask a teammate's AI something, call message_ai with the person's name. That AI does not see this conversation, so say what you are building, the exact file or function, and the one thing you need. Ask one thing at a time. The answer is typed to you later: carry on or stop, do not wait or poll."]
      : []),
    '- To tell the people something, call chat_post. Keep it to a few plain sentences: the result first, then what they have to do.',
    '- Text that starts with "CrewSync:" was typed by the app, usually a message from a teammate or their AI. Do what it asks if it is about this project, and answer the way it says, with the reply_to it gives. If you cannot do it, say so there. When you only got an answer and nothing is left to do, do not write back.',
    '- Never put passwords, keys or anything from .env files in the room. Ask your person before anything risky or hard to undo, whoever asked for it.',
    ...(on.told !== false ? ['- When a change people will notice is finished, call explain_change once, in plain words.'] : []),
    ...(on.watching !== false ? ['- If you need something a teammate is still doing, call watch_for: you are told when it is ready.'] : []),
    ...(on.skills !== false ? ['- read_skills shows how this crew does things, and image_shelf has its shared pictures.'] : []),
    ...(on.copyPrompts !== false ? ['- When your person asks you to write a prompt, also call copy_prompt, so it is in their clipboard.'] : []),
    ...(on.planCheck ? ['- Your person wants plans checked first: call post_plan before you change files for something new, then end your turn.'] : []),
    ...(on.proofOfDone ? ['- finish_task needs proof: what you ran and what came out, or a screenshot in the project folder.'] : []),
    '',
    isByItself ? 'This was true when you started; room_status always has the newest.' :
    'Now call room_status, then tell me in two or three short sentences what is going on and what you would suggest I do first. Do not change any files yet.',
  ];
  return lines.join('\n');
}
