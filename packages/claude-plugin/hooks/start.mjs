// SessionStart hook: gives the AI the project brain once, when it starts. Changes no file.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {brainText} from './brain.mjs';
import {guardSettings} from './guardrails.mjs';
import {findProject, getState, loadIdentity, loadRoom, readStdin} from './room.mjs';
import {privateDir} from './private-dir.mjs';

const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
if (!room || !room.sharing) process.exit(0);
const settings = guardSettings(project);
// Kept as a file in the project, Claude Code has already loaded it by itself.
if (!settings.brain || settings.brainFile) process.exit(0);

let text = '';
let state = null;
try {
  state = await getState(room, loadIdentity());
} catch {
  // the room can't be reached
}
if (state) text = brainText(state.notes, state.members);
else {
  // The copy CrewSync kept last is better than nothing.
  try {
    text = readFileSync(join(privateDir(project), 'project-brain.md'), 'utf8');
  } catch {
    // none yet
  }
}
if (text) process.stdout.write(JSON.stringify({hookSpecificOutput: {hookEventName: 'SessionStart', additionalContext: text}}));
