// PostToolUse hook: tells the room, in one short line, what this person's Claude just did
// (edited a file, ran a command). Reads, searches and CrewSync's own tools are not reported.
import {findProject, loadIdentity, loadRoom, readStdin, send, toProjectPath} from './room.mjs';

const hide = s =>
  s
    .replace(/\b((?:password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*)\S+/gi, '$1[hidden]')
    .replace(/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, '[key hidden]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[key hidden]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, '[token hidden]');

const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
const me = loadIdentity();
if (!room || !room.sharing || !me) process.exit(0);

const t = input.tool_input ?? {};
const file = t.file_path ?? t.notebook_path;
let text = null;
switch (input.tool_name) {
  // Gemini CLI's file tools
  case 'replace':
    text = `edited ${toProjectPath(project, file) ?? 'a file outside the project'}`;
    break;
  case 'write_file':
    text = `wrote ${toProjectPath(project, file) ?? 'a file outside the project'}`;
    break;
  case 'run_shell_command': {
    const cmd = hide(String(t.command ?? '').split('\n')[0]).slice(0, 80);
    text = cmd ? `ran: ${cmd}` : null;
    break;
  }
  case 'Edit':
  case 'MultiEdit':
  case 'NotebookEdit':
    text = `edited ${toProjectPath(project, file) ?? 'a file outside the project'}`;
    break;
  case 'Write':
    text = `wrote ${toProjectPath(project, file) ?? 'a file outside the project'}`;
    break;
  case 'Bash':
  case 'PowerShell': {
    const cmd = hide(String(t.command ?? '').split('\n')[0]).slice(0, 80);
    text = cmd ? `ran: ${cmd}` : null;
    break;
  }
}
if (!text) process.exit(0);
try {
  await send(room, me, {type: 'activity', text, ...(room.aiStatus ? {ai: true} : {})});
} catch {
  // the room is unreachable: never get in the way of work
}
process.exit(0);
