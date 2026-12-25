// Fresh start: the AI writes down where it is, its session is emptied, and it carries on from that note. The note
// stays on this laptop, in .crewsync/fresh. Works with AIs that know /clear (Claude Code and Gemini CLI).
import {existsSync, readdirSync, rmSync, statSync} from 'node:fs';
import {join} from 'node:path';

type Term = {
  folder: () => string;
  isRunning: () => boolean;
  isAsking: () => boolean;
  output: () => string;
  write: (data: string) => void;
  feed: (text: string) => Promise<{ok: boolean; error?: string}>;
};
const KEEP = 10;

export const summaryPrompt = (file: string) =>
  `This session is about to be emptied so you can go on with a clear head. Write everything you will need to ${file}: what the person wants (in their own words where it matters), what is finished, what you were doing just now, what is left in order, decisions and why, files that matter, what you tried that did not work, and how to run and test it. Leave out keys and passwords. Change nothing else, then stop.`;
export const carryOnPrompt = (file: string) => `Read ${file}: it is your own note from the session before this one. Say in two sentences where you are, then carry on with what is left. If nothing is left, say so and wait.`;

const busy = new Set<string>();

export async function freshStart(t: Term, onSummary: () => void, times = {step: 500, quiet: 3000, limit: 10 * 60_000}): Promise<{ok: boolean; error?: string; file?: string}> {
  if (!t.isRunning()) return {ok: false, error: 'Your AI is not running in this terminal'};
  const dir = t.folder();
  if (busy.has(dir)) return {ok: false, error: 'A fresh start is already on its way'};
  busy.add(dir);
  try {
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}.md`;
    const file = join(dir, name);
    const asked = await t.feed(summaryPrompt(`.crewsync/fresh/${name}`));
    if (!asked.ok) return asked;
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const written = () => existsSync(file) && statSync(file).size > 40;
    // Ready when the note is there and nothing has moved on the screen for a while.
    let last = '';
    let since = Date.now();
    for (const end = Date.now() + times.limit; ; await wait(times.step)) {
      if (!t.isRunning()) return {ok: false, error: 'Your AI stopped before its summary was ready, so nothing was cleared'};
      if (Date.now() > end) return {ok: false, error: 'Your AI wrote no summary, so nothing was cleared'};
      const now = t.output();
      if (now !== last || t.isAsking()) {
        last = now;
        since = Date.now();
      }
      if (written() && Date.now() - since >= times.quiet) break;
    }
    onSummary();
    t.write('/clear');
    await wait(times.step);
    t.write('\r');
    await wait(times.quiet);
    for (const old of readdirSync(dir).filter(f => f.endsWith('.md')).sort().slice(0, -KEEP)) rmSync(join(dir, old), {force: true});
    const r = await t.feed(carryOnPrompt(`.crewsync/fresh/${name}`));
    return r.ok ? {ok: true, file: `.crewsync/fresh/${name}`} : r;
  } finally {
    busy.delete(dir);
  }
}
