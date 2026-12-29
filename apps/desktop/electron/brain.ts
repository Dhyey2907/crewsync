// The project brain on this laptop: a readable copy of the room's notes in .crewsync/project-brain.md and,
// only when the person asks for it, a file of our own that Claude Code loads by itself in this project.
// The person's CLAUDE.md is never opened.
import {existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import type {Member, Note} from '@crewsync/shared';
import {BRAIN_MARK, brainText} from '../../../packages/claude-plugin/hooks/brain.mjs';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

/** Claude Code reads every file in .claude/rules when it starts in a project. */
export const BRAIN_FILE = '.claude/rules/crewsync-brain.md';

const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null);

export class Brain {
  private copy: string;
  private file: string;
  constructor(project: string) {
    this.copy = join(privateDir(project), 'project-brain.md');
    this.file = join(project, ...BRAIN_FILE.split('/'));
  }

  /** Bring both files in line with the notes and the two switches. */
  update(notes: Note[], members: Member[], o: {brain: boolean; brainFile: boolean}) {
    const text = brainText(notes, members);
    this.keep(this.copy, o.brain ? text : '');
    this.keep(this.file, o.brain && o.brainFile ? text : '');
  }

  /** The text as the AI gets it. */
  text(): string {
    return (read(this.copy) ?? '').replace(`${BRAIN_MARK}\n\n`, '');
  }

  /** Is there someone else's file where ours would go? */
  blocked(): boolean {
    const now = read(this.file);
    return now !== null && !now.startsWith(BRAIN_MARK);
  }

  /** Switched off, or the room was left: take our files out again, and folders only they were in. */
  remove() {
    this.keep(this.copy, '');
    this.keep(this.file, '');
  }

  private keep(file: string, text: string) {
    const now = read(file);
    if (now !== null && !now.startsWith(BRAIN_MARK)) return; // not ours
    if (!text) {
      if (now === null) return;
      rmSync(file, {force: true});
      if (file !== this.file) return;
      for (const dir of [dirname(file), dirname(dirname(file))]) {
        if (readdirSync(dir).length) return;
        rmdirSync(dir);
      }
      return;
    }
    const next = `${BRAIN_MARK}\n\n${text}`;
    if (now === next) return;
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, next);
  }
}
