// Stop hook (Claude Code): runs when Claude finishes a turn.
// - Usage: reports what this session has used so far (cost and tokens), for the room's usage meter.
// - Backup: only if the person switched "Back up my AI chat" on (room settings aiBackup: true), sends the
//   last few turns of their chat, text only (no tool output), so the room keeps it if their laptop dies.
import {readFileSync} from 'node:fs';
import {findProject, loadIdentity, loadRoom, readStdin, send} from './room.mjs';

const input = await readStdin();
const project = findProject(input.cwd);
const room = project && loadRoom(project);
const me = loadIdentity();
if (!room || !room.sharing || !me || !input.transcript_path) process.exit(0);

let entries = [];
try {
  entries = readFileSync(input.transcript_path, 'utf8').split('\n').filter(Boolean).map(l => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  }).filter(Boolean);
} catch {
  process.exit(0);
}

const jobs = room.aiStatus ? [send(room, me, {type: 'ai_state', state: 'idle'})] : [];
// Tokens: counted from each of Claude's replies (one reply is stored in several pieces, so count each once).
// Cost: Claude Code writes its cost record just after this hook runs, so it is the previous turn's figure,
// and missing on a session's first turn.
const seen = new Set();
let tokens = 0;
for (const e of entries) {
  const u = e.type === 'assistant' ? e.message?.usage : null;
  const id = e.message?.id ?? e.uuid;
  if (!u || seen.has(id)) continue;
  seen.add(id);
  tokens += (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
}
const cost = entries.filter(e => e.type === 'cost-state').pop();
if (tokens || cost) {
  // Which session this is and when it began, so the room can tell sessions side by side apart.
  const since = Date.parse(entries.find(e => e.timestamp)?.timestamp ?? '');
  const session = {...(input.session_id ? {session: String(input.session_id).slice(0, 36)} : {}), ...(since ? {since} : {})};
  jobs.push(send(room, me, {type: 'usage', tokens, ...session, ...(cost ? {costUSD: Number(cost.totalCostUSD) || 0} : {})}));
}

if (room.aiBackup) {
  const lines = [];
  for (const e of entries) {
    const content = e.message?.content;
    if (e.type === 'user' && typeof content === 'string' && !e.isMeta) lines.push({role: 'person', text: content});
    if (e.type === 'user' && Array.isArray(content)) {
      const t = content.filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (t.trim()) lines.push({role: 'person', text: t});
    }
    if (e.type === 'assistant' && Array.isArray(content)) {
      const t = content.filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (t.trim()) lines.push({role: 'ai', text: t});
    }
  }
  const recent = lines
    .filter(l => !l.text.startsWith('<') || l.role === 'ai') // skip system-ish wrappers like <command-name>
    .slice(-12)
    .map(l => ({role: l.role, text: l.text.slice(0, 3000)}));
  if (recent.length) jobs.push(send(room, me, {type: 'ai_backup', lines: recent}));
}

try {
  await Promise.all(jobs);
} catch {
  // the room is unreachable: never get in the way
}
process.exit(0);
