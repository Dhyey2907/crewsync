// The changelog writer's rules, without files or windows: what could go in, and where it goes. Everything
// that is already in the file stays as it is; new lines are only added.

export type ChangelogKind = 'Added' | 'Changed' | 'Fixed';
export type ChangelogItem = {kind: ChangelogKind; text: string; from: 'board' | 'commit'};

const ORDER: ChangelogKind[] = ['Added', 'Changed', 'Fixed'];
export const DEFAULT_CHANGELOG_HEADING = 'Unreleased';

/** One plain line: no line breaks or control characters, and nothing Markdown would turn into HTML. */
export function changelogLine(text: string): string {
  // eslint-disable-next-line no-control-regex
  const t = text.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\\?</g, '\\<').slice(0, 300);
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Commits people don't read a changelog for. */
const HOUSEKEEPING = /^(chore|ci|build|test|tests|docs|style|refactor)(\([^)]*\))?!?:/i;

function fromCommit(subject: string): ChangelogItem | null {
  if (HOUSEKEEPING.test(subject) || /^(merge|revert|fixup!|squash!|wip)\b/i.test(subject) || /\bchangelog\b/i.test(subject)) return null;
  const m = subject.match(/^(\w+)(\([^)]*\))?!?:\s*(.+)$/);
  const type = m?.[1].toLowerCase();
  const typed = type === 'feat' || type === 'fix' || type === 'perf';
  const text = changelogLine(typed ? m![3] : subject);
  const kind: ChangelogKind = type === 'feat' || /^(add|new|introduce)\b/i.test(text) ? 'Added' : type === 'fix' || /^fix/i.test(text) ? 'Fixed' : 'Changed';
  return text ? {kind, text, from: 'commit'} : null;
}

/**
 * What could be added: finished tasks and bugs from the board first, then commits, leaving out anything the
 * file already says and commits that only repeat a task.
 */
export function changelogItems(o: {tasks: Array<{title: string; kind: 'task' | 'bug'}>; commits: string[]; existing: string}): ChangelogItem[] {
  const seen = new Set(o.existing.split(/\r?\n/).map(l => same(l.replace(/^\s*[-*+]\s+/, ''))));
  const out: ChangelogItem[] = [];
  const add = (item: ChangelogItem | null) => {
    const key = item && same(item.text);
    if (!item || !key || seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };
  for (const t of o.tasks) {
    const text = changelogLine(t.title);
    add({kind: t.kind === 'bug' ? 'Fixed' : /^(add|new|create|build|introduce)\b/i.test(text) ? 'Added' : 'Changed', text, from: 'board'});
  }
  for (const c of o.commits) add(fromCommit(c));
  return out;
}

const headingName = (line: string) => line.replace(/^##\s+/, '').replace(/^\[([^\]]*)\](\([^)]*\))?/, '$1').trim().toLowerCase();

/**
 * The file with the items added under "## <heading>". The section is made at the top (above the newest one)
 * if it isn't there; items join the "### Added" and so on that already exist. No existing line changes.
 */
export function addToChangelog(old: string, heading: string, items: ChangelogItem[]): string {
  if (!items.length) return old;
  const eol = old.includes('\r\n') ? '\r\n' : '\n';
  const title = heading.replace(/[\r\n#]+/g, ' ').trim() || DEFAULT_CHANGELOG_HEADING;
  if (!old.trim()) old = `# Changelog${eol}`;
  const lines = old.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();

  // Headings inside code blocks aren't headings.
  let fenced = false;
  const isHeading = lines.map(l => {
    if (/^\s*(```|~~~)/.test(l)) fenced = !fenced;
    return !fenced && /^#{1,6}\s/.test(l);
  });
  const next = (from: number, depth: number) => {
    for (let i = from; i < lines.length; i++) if (isHeading[i] && lines[i].match(/^#+/)![0].length <= depth) return i;
    return lines.length;
  };
  // Link definitions at the very end ("[1.0.0]: https://…") stay at the end.
  const lastText = (from: number, to: number) => {
    let i = to;
    while (i > from && (lines[i - 1].trim() === '' || (to === lines.length && /^\[[^\]]+\]:\s/.test(lines[i - 1])))) i--;
    return i;
  };

  const put: Array<{at: number; text: string[]}> = [];
  const groups = ORDER.map(kind => ({kind, bullets: items.filter(i => i.kind === kind).map(i => `- ${i.text}`)})).filter(g => g.bullets.length);
  const start = lines.findIndex((l, i) => isHeading[i] && /^##\s/.test(l) && headingName(l) === headingName(`## ${title}`));
  if (start >= 0) {
    const end = next(start + 1, 2);
    const fresh: string[] = [];
    for (const g of groups) {
      const sub = lines.findIndex((l, i) => i > start && i < end && isHeading[i] && l.replace(/^###\s+/, '').trim().toLowerCase() === g.kind.toLowerCase());
      if (sub < 0) {
        fresh.push('', `### ${g.kind}`, ...g.bullets);
        continue;
      }
      const at = lastText(sub + 1, next(sub + 1, 3));
      // An empty "### Added" right on top of the next heading gets a line of air.
      put.push({at, text: at === sub + 1 && lines[at]?.trim() ? [...g.bullets, ''] : g.bullets});
    }
    if (fresh.length) put.push({at: lastText(start + 1, end), text: fresh});
  } else {
    const first = lines.findIndex((l, i) => isHeading[i] && /^##\s/.test(l));
    const at = first >= 0 ? first : lastText(0, lines.length);
    const block = [`## ${title}`, ...groups.flatMap(g => ['', `### ${g.kind}`, ...g.bullets])];
    put.push({at, text: first >= 0 ? [...block, ''] : ['', ...block]});
  }
  // From the bottom up, so earlier places keep their line numbers. Same place: keep the order they were made in.
  put.map((p, i) => ({...p, i})).sort((a, b) => b.at - a.at || b.i - a.i).forEach(p => lines.splice(p.at, 0, ...p.text));
  return lines.join(eol) + eol;
}
