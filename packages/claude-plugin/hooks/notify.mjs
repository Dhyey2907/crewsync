// Notification hook: Claude Code says it needs the person, for example to allow a command or an edit.
// The room (and the person's own CrewSync window) sees that this AI is waiting for its person.
import {findProject, loadIdentity, loadRoom, readStdin, send} from './room.mjs';

const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
const me = loadIdentity();
if (!room || !room.sharing || !room.aiStatus || !me) process.exit(0);

const message = String(input.message ?? '').slice(0, 200);
// "Claude is waiting for your input" comes a while after every answer: that is not a request for help.
const needsOk = /permission|approve|allow|confirm/i.test(message);
try {
  await send(room, me, needsOk ? {type: 'ai_state', state: 'waiting', detail: message} : {type: 'ai_state', state: 'idle'});
} catch {
  // the room is unreachable: never get in the way of work
}
process.exit(0);
