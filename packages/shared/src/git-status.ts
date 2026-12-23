// What a person's card may say about their Git work: a branch name and counts, nothing else.
// Shared only when they switch it on.

export type GitStatus = {
  branch: string; // '' when not on a branch
  changed: number; // files with changes that aren't committed
  unpushed: number | null; // commits not pushed yet; null when there is nowhere to push to
  at: number;
};

export type GitStatusMessage = {type: 'git_status'; branch: string; changed: number; unpushed: number | null} | {type: 'git_status_off'};

const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1_000_000;

/** Checks a git_status message; anything beyond the branch and the counts is dropped. */
export function parseGitStatus(m: Record<string, unknown>): GitStatusMessage | null {
  if (m.type === 'git_status_off') return {type: 'git_status_off'};
  // eslint-disable-next-line no-control-regex
  if (typeof m.branch !== 'string' || m.branch.length > 200 || /[\x00-\x1f\x7f]/.test(m.branch)) return null;
  if (!count(m.changed) || !(m.unpushed === null || count(m.unpushed))) return null;
  return {type: 'git_status', branch: m.branch, changed: m.changed as number, unpushed: m.unpushed as number | null};
}

/** "main · 2 files to commit · 1 commit to push" */
export function gitLine(g: Pick<GitStatus, 'branch' | 'changed' | 'unpushed'>): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts = [g.branch || 'not on a branch'];
  if (g.changed) parts.push(`${n(g.changed, 'file', 'files')} to commit`);
  if (g.unpushed) parts.push(`${n(g.unpushed, 'commit', 'commits')} to push`);
  if (!g.changed && !g.unpushed) parts.push(g.unpushed === null ? 'all committed' : 'all committed and pushed');
  return parts.join(' · ');
}
