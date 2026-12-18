// UserPromptSubmit hook: reminds Claude it works in a shared room, once per prompt.
import {findProject, loadRoom, readStdin} from './room.mjs';

const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
if (!room || !room.sharing) process.exit(0);

const context =
  `This project is in the CrewSync room "${room.roomId}" with other people and their AIs. ` +
  'Before starting, call the crewsync room_status tool and take it into account: do not redo work someone else is doing, and follow the shared notes. ' +
  'When you start a task, call crewsync set_task with the task and the files you expect to touch, and claim_files for the files you will edit. ' +
  'Files claimed by someone else are blocked: do not edit them. ' +
  'Record decisions, discoveries and finished work with crewsync add_note, and release_files when done.';

process.stdout.write(JSON.stringify({hookSpecificOutput: {hookEventName: 'UserPromptSubmit', additionalContext: context}}));
