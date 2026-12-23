// Reading and writing the project's CHANGELOG.md. The window shows the change first; the file is written only
// when the person accepts, and only if it is still the file they were shown.
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createTwoFilesPatch} from 'diff';
import {addToChangelog, changelogItems, looksSecret, type ChangelogItem} from '@crewsync/shared';

export type ChangelogDraft = {file: string; exists: boolean; items: ChangelogItem[]; error?: string};
export type ChangelogPreview = {ok: boolean; error?: string; patch?: string; basedOn?: string};

const print = (text: string | null) => (text === null ? 'none' : createHash('sha256').update(text).digest('hex'));

export class Changelog {
  constructor(private project: string) {}

  /** The project's own spelling ("Changelog.md"), or CHANGELOG.md. */
  name(): string {
    try {
      return readdirSync(this.project).find(n => n.toLowerCase() === 'changelog.md') ?? 'CHANGELOG.md';
    } catch {
      return 'CHANGELOG.md';
    }
  }
  private read(): {text: string | null; error?: string} {
    const file = join(this.project, this.name());
    if (!existsSync(file)) return {text: null};
    const st = lstatSync(file);
    if (!st.isFile()) return {text: null, error: `${this.name()} isn't an ordinary file, so CrewSync leaves it alone.`};
    if (st.size > 2_000_000) return {text: null, error: `${this.name()} is over 2 MB, so CrewSync leaves it alone.`};
    const data = readFileSync(file);
    const text = data.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(data)) return {text: null, error: `${this.name()} isn't saved as UTF-8 text, so writing it could damage it. Save it as UTF-8 first.`};
    return {text};
  }

  draft(tasks: Array<{title: string; kind: 'task' | 'bug'}>, commits: string[]): ChangelogDraft {
    const {text, error} = this.read();
    const items = changelogItems({tasks, commits, existing: text ?? ''}).filter(i => !looksSecret(i.text));
    return {file: this.name(), exists: text !== null, items, ...(error ? {error} : {})};
  }

  private next(heading: string, items: ChangelogItem[]): {old: string | null; text: string; error?: string} {
    const {text: old, error} = this.read();
    return {old, text: addToChangelog(old ?? '', heading, items), ...(error ? {error} : {})};
  }

  preview(heading: string, items: ChangelogItem[]): ChangelogPreview {
    if (!items.length) return {ok: false, error: 'Tick at least one line.'};
    const {old, text, error} = this.next(heading, items);
    if (error) return {ok: false, error};
    return {ok: true, basedOn: print(old), patch: createTwoFilesPatch(this.name(), this.name(), old ?? '', text, old === null ? 'new file' : 'now', 'with your changes', {context: 3})};
  }

  write(heading: string, items: ChangelogItem[], basedOn: string): {ok: boolean; error?: string} {
    if (!items.length) return {ok: false, error: 'Tick at least one line.'};
    const {old, text, error} = this.next(heading, items);
    if (error) return {ok: false, error};
    if (print(old) !== basedOn) return {ok: false, error: `${this.name()} changed since you looked. Look at the change again.`};
    writeFileSync(join(this.project, this.name()), text);
    return {ok: true};
  }
}

/** Items that came from the window, checked before use. */
export function cleanItems(items: unknown): ChangelogItem[] {
  if (!Array.isArray(items)) return [];
  return (items as ChangelogItem[])
    .filter(i => i && ['Added', 'Changed', 'Fixed'].includes(i.kind) && typeof i.text === 'string' && i.text.trim() && !/[\r\n]/.test(i.text))
    .slice(0, 300)
    .map(i => ({kind: i.kind, text: i.text.slice(0, 300), from: i.from}));
}
