// The secret values in a project's own .env files, so text that holds one can be stopped before it is shared.
// Read on this laptop only and never written anywhere. Used by the AI's tools and by the desktop app.
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {envSecrets, holdsSecret} from '@crewsync/shared';

const EXAMPLE = /^\.env\.(example|sample|template|dist)$/i;
const SKIP = new Set(['node_modules', '.git', '.crewsync', 'dist', 'build', 'out', '.next', 'target', 'venv', '.venv']);
const FRESH_MS = 2000;

/** .env files in the project folder and up to two folders down, such as apps/web/.env. */
function envFiles(dir: string, depth = 2, budget = {left: 120}): string[] {
  if (budget.left-- <= 0) return [];
  try {
    return readdirSync(dir, {withFileTypes: true}).flatMap(e =>
      e.isFile() ? (/^\.env(\..+)?$/i.test(e.name) && !EXAMPLE.test(e.name) ? [join(dir, e.name)] : []) : e.isDirectory() && depth > 0 && !SKIP.has(e.name) ? envFiles(join(dir, e.name), depth - 1, budget) : [],
    );
  } catch {
    return []; // a folder that can't be read
  }
}

let last: {project: string; at: number; values: string[]} | null = null;

export function projectSecrets(project: string, now = Date.now()): string[] {
  if (last && last.project === project && now - last.at < FRESH_MS) return last.values;
  const values = new Set<string>();
  for (const f of envFiles(project)) {
    try {
      if (statSync(f).size <= 200_000) for (const v of envSecrets(readFileSync(f, 'utf8'))) values.add(v);
    } catch {
      // gone or unreadable: the other checks still apply
    }
  }
  last = {project, at: now, values: [...values]};
  return last.values;
}

/** The text with every such value starred out, just as long as before (for a shared terminal). */
export const coverProjectSecrets = (text: string, project: string) => projectSecrets(project).reduce((t, s) => t.split(s).join('*'.repeat(s.length)), text);

export const holdsProjectSecret = (text: string, project: string) => holdsSecret(text, projectSecrets(project));
