// One question to the person's own Claude Code with no tools at all: it can't read files, edit, run
// commands or reach the room. Used where the question contains code from someone else, which is untrusted.
// It runs outside the project folder and without the person's own settings, hooks, plugins or MCP servers,
// so a "allow everything" setting on this laptop changes nothing.
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {claudeProgram} from '../programs';

export type AiAnswer = {ok: boolean; text?: string; error?: string; costUSD?: number};

/** Extra arguments the tests set, without anything that would widen what Claude may do. */
export function safeExtraArgs(raw: string | undefined): string[] {
  const parts = (raw ?? '').split(' ').filter(Boolean);
  const i = parts.indexOf('--model');
  return i >= 0 && parts[i + 1] ? ['--model', parts[i + 1]] : [];
}

export const noToolArgs = (raw?: string) => [
  '-p', '--tools', '', '--strict-mcp-config', '--safe-mode', '--permission-mode', 'default', '--no-session-persistence', '--output-format', 'json', ...safeExtraArgs(raw),
];

export function askNoTools(prompt: string, env: Record<string, string>, timeoutMs = 240_000): Promise<AiAnswer> {
  return new Promise(resolve => {
    const cwd = join(tmpdir(), 'crewsync-ai');
    mkdirSync(cwd, {recursive: true});
    const program = claudeProgram();
    const child = spawn(program[0], [...program.slice(1), ...noToolArgs(process.env.CREWSYNC_AI_ARGS)], {cwd, env, windowsHide: true});
    let out = '';
    let err = '';
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.stdin.on('error', () => {}); // it ended before reading everything; the close below reports it
    child.stdin.end(prompt); // not an argument: Windows cuts those at 32,000 characters
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.kill();
    }, timeoutMs);
    child.on('error', e => {
      clearTimeout(timer);
      resolve({ok: false, error: `Could not start Claude Code: ${e.message}`});
    });
    child.on('close', () => {
      clearTimeout(timer);
      if (late) return resolve({ok: false, error: 'Your AI took too long to answer.'});
      try {
        const r = JSON.parse(out) as {result?: string; is_error?: boolean; total_cost_usd?: number};
        const costUSD = typeof r.total_cost_usd === 'number' ? r.total_cost_usd : undefined;
        if (r.is_error || !r.result) return resolve({ok: false, error: r.result || 'Claude Code gave no answer', costUSD});
        resolve({ok: true, text: r.result.trim(), costUSD});
      } catch {
        resolve({ok: false, error: (err || out).trim().slice(0, 300) || 'Claude Code gave no answer'});
      }
    });
  });
}
