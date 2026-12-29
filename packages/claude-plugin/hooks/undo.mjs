// Keeps the version of each file from before this person's AI changed it, so CrewSync can undo the change.
// Everything stays on this laptop, in .crewsync/undo. Runs three times:
// - UserPromptSubmit: a new turn begins (changes are undone per turn)
// - PreToolUse: copy the files the tool is about to change
// - PostToolUse: note what they became; nothing is kept if nothing changed
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {guardSettings} from './guardrails.mjs';
import {findProject, forGemini, loadRoom, readStdin, toProjectPath} from './room.mjs';
import {shellWrites} from './shell-writes.mjs';
import {privateDir} from './private-dir.mjs';

const MAX_BYTES = 2_000_000;
const MAX_FILES = 50;
const SECRET_FILE = /(^|\/)(\.env(\..*)?|id_rsa[^/]*|id_ed25519[^/]*|[^/]+\.(pem|key|p12|pfx|keystore|jks))$/i;
const SECRET_WORDS = /password|passwd|secret|token|api[_-]?key|\bsk-/i;

const input = await readStdin();
const project = findProject(input.cwd);
if (!project || !loadRoom(project) || !guardSettings(project).undo) process.exit(0);

const dir = join(privateDir(project), 'undo');
const at = (...p) => join(dir, ...p);
const sha = b => createHash('sha256').update(b).digest('hex');
const safe = s => String(s ?? '').replace(/[^\w-]/g, '').slice(-60);
const session = safe(input.session_id) || 'session';
const event = input.hook_event_name;

function prepare() {
  if (existsSync(at('blobs'))) return;
  for (const d of ['blobs', 'pending', 'changes', 'turns']) mkdirSync(at(d), {recursive: true});
  writeFileSync(at('.gitignore'), '*\n'); // never into Git, whatever the project ignores
}

/** The file now: its hash, null when it isn't there, undefined when it can't be kept. */
function version(path, keep) {
  const file = join(project, ...path.split('/'));
  let st;
  try {
    st = statSync(file);
  } catch {
    return null;
  }
  if (!st.isFile() || st.size > MAX_BYTES) return undefined;
  const data = readFileSync(file);
  const hash = sha(data);
  if (keep && !existsSync(at('blobs', hash))) writeFileSync(at('blobs', hash), data);
  return hash;
}

try {
  if (event === 'UserPromptSubmit' || event === 'BeforeAgent') {
    prepare();
    const said = String(input.prompt ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
    writeFileSync(at('turns', `${session}.json`), JSON.stringify({id: `${Date.now().toString(36)}-${session.slice(-6)}`, at: Date.now(), text: SECRET_WORDS.test(said) ? '' : said}));
    process.exit(0);
  }

  const t = input.tool_input ?? {};
  // Claude Code numbers each tool call; without a number, the same input means the same call.
  const id = safe(input.tool_use_id) || sha(JSON.stringify(t)).slice(0, 24);
  const pending = at('pending', `${id}.json`);

  if (event === 'PreToolUse' || event === 'BeforeTool') {
    const file = t.file_path ?? t.notebook_path;
    const isPowerShell = input.tool_name === 'PowerShell' || (forGemini && process.platform === 'win32');
    const home = p => p.replace(/^~(?=\/|$)/, homedir());
    const named = file
      ? [file]
      : typeof t.command === 'string'
        ? shellWrites(t.command, isPowerShell).targets.map(x => resolve(input.cwd ?? project, home(x.dir), home(x.path)))
        : [];
    const paths = [...new Set(named.map(f => toProjectPath(project, f)))].filter(p => p && !/^\.(crewsync|git)\//.test(p) && !SECRET_FILE.test(p)).slice(0, MAX_FILES);
    if (!paths.length) process.exit(0);
    prepare();
    const files = paths.map(path => ({path, before: version(path, true)})).filter(f => f.before !== undefined);
    if (files.length) writeFileSync(pending, JSON.stringify({files}));
    process.exit(0);
  }

  // PostToolUse / AfterTool
  if (!existsSync(pending)) process.exit(0);
  const {files} = JSON.parse(readFileSync(pending, 'utf8'));
  rmSync(pending, {force: true});
  const changed = files.map(f => ({...f, after: version(f.path, false)})).filter(f => f.after !== undefined && f.after !== f.before);
  if (!changed.length) process.exit(0);
  let turn = {id: session, at: Date.now(), text: ''};
  try {
    turn = JSON.parse(readFileSync(at('turns', `${session}.json`), 'utf8'));
  } catch {
    // no turn noted: everything in this session is one
  }
  const now = Date.now();
  writeFileSync(at('changes', `${now}-${id.slice(-20)}.json`), JSON.stringify({id: `${now}-${id.slice(-20)}`, at: now, turn, files: changed}));
} catch {
  // keeping a copy must never get in the way of work
}
process.exit(0);
