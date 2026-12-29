// Remembers, on this laptop only, which request led to which lines: "Why is this here?" in the editor reads it.
// Runs when the person writes to their AI (keeps the request) and after an edit (keeps the lines it wrote).
import {appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hideSecrets} from './hide.mjs';
import {findProject, laptopSwitch, readStdin, toProjectPath} from './room.mjs';
import {privateDir} from './private-dir.mjs';

const MAX = 3_000_000;
const input = await readStdin();
const project = findProject(input.cwd);
if (!project || laptopSwitch('why') === false) process.exit(0);
const dir = privateDir(project);
const asked = join(dir, 'asked.json');
const log = join(dir, 'why.jsonl');
try {
  mkdirSync(dir, {recursive: true});
  if (input.hook_event_name === 'UserPromptSubmit') {
    writeFileSync(asked, JSON.stringify({session: input.session_id, text: hideSecrets(String(input.prompt ?? '')).slice(0, 600)}));
    process.exit(0);
  }
  const t = input.tool_input ?? {};
  const path = toProjectPath(project, t.file_path ?? t.notebook_path);
  if (!path || path.startsWith('.crewsync') || /(^|\/)\.env/i.test(path)) process.exit(0);
  const written = [t.new_string, t.content, t.new_source, ...(t.edits ?? []).map(e => e?.new_string)].filter(x => typeof x === 'string').join('\n');
  const lines = [...new Set(written.split('\n').map(l => l.trim()).filter(l => l.length > 2))].slice(0, 400).map(l => l.slice(0, 200));
  let ask = null;
  try {
    const a = JSON.parse(readFileSync(asked, 'utf8'));
    if (a.session === input.session_id) ask = a.text;
  } catch {
    // no request known: started from a file, or before this version
  }
  appendFileSync(log, JSON.stringify({at: Date.now(), path, ask, lines}) + '\n');
  if (statSync(log).size > MAX) {
    const all = readFileSync(log, 'utf8').trimEnd().split('\n');
    writeFileSync(log, all.slice(Math.floor(all.length / 2)).join('\n') + '\n');
  }
} catch {
  // never get in the way of work
}
process.exit(0);
