// An "AI" without an AI: its edits go through CrewSync's real hooks, called the way Claude Code calls them.
import {spawnSync} from 'node:child_process';
import {P, put, ROOT} from './_g3-lib.mjs';

let n = 0;
/** Run one hook in this person's project; gives back what it says to the AI, if anything. */
export function hook(home, who, name, input) {
  const r = spawnSync('node', [`${ROOT}/packages/claude-plugin/hooks/${name}.mjs`], {
    input: JSON.stringify({cwd: P(who), session_id: `s-${who}`, ...input}),
    env: {...process.env, CREWSYNC_HOME: home(who), CREWSYNC_PROJECT: ''},
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`${name}: ${r.stderr}`);
  const out = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  return out?.permissionDecisionReason ?? out?.additionalContext ?? null;
}

/** One AI edit in this person's project. Returns the reason if the guard stopped it. */
export function aiEdit(home, who, path, text) {
  const id = `toolu_g3_${++n}`;
  const run = (name, event) => hook(home, who, name, {hook_event_name: event, tool_name: 'Write', tool_use_id: id, tool_input: {file_path: `${P(who)}/${path}`}});
  const no = run('guard', 'PreToolUse');
  if (no) return no;
  run('undo', 'PreToolUse');
  put(who, path, text);
  run('undo', 'PostToolUse');
  run('activity', 'PostToolUse');
  return null;
}
export const aiPrompt = (home, who, prompt) => hook(home, who, 'undo', {hook_event_name: 'UserPromptSubmit', prompt});
