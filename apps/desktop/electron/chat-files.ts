// Files people send in chat, kept in .crewsync/chat-files on each laptop. Nothing arrives unasked: this laptop
// asks for the pieces of a file someone named in chat, and keeps it only when its fingerprint matches the name.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync} from 'node:fs';
import {basename, isAbsolute, join, relative} from 'node:path';
import {CHAT_FILE_CHUNK, CHAT_FILE_LIMIT, chatFileChunks, cleanFileName, isChatFileRef, looksSecret, parseChatFilePayload, type ChatFilePayload, type ChatFileRef} from '@crewsync/shared';
import {SECRET_FILE} from './files';
import {privateFolder, pruneFolder} from './private-folder';
import {crewsyncHome, privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

const KEEP = 40;
const AT_ONCE = 4;
type Getting = {from: string; parts: Array<Buffer | undefined>; got: number; next: number; touch: () => void; done: (ok: boolean) => void};
export type Got = {ok: true} | {ok: false; error: string};
export type Offered = {ok: true; file: ChatFileRef} | {ok: false; error: string};

const isText = (b: Buffer) => !b.subarray(0, 8000).includes(0);
const idOf = (data: Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 32);

export class ChatFiles {
  private getting = new Map<string, Getting>();
  private asking = new Map<string, Promise<Got>>();

  constructor(
    private projectDir: () => string,
    private send: (payload: ChatFilePayload, to: string) => void,
    /** Does Git leave this file out? Asked for the folder the file is in, inside this project or not. */
    private isIgnored: (file: string) => Promise<boolean>,
    private progress: (id: string, part: number) => void = () => {},
    private patience = 10_000,
  ) {}

  /** Where a file is on this laptop. */
  path(id: string) {
    return join(privateDir(this.projectDir()), 'chat-files', `${id}.bin`);
  }
  has(id: string) {
    return /^[0-9a-f]{32}$/.test(id) && existsSync(this.path(id));
  }

  private keep(data: Buffer): string {
    const id = idOf(data);
    const dir = privateFolder(this.projectDir(), 'chat-files');
    writeFileSync(join(dir, `${id}.bin`), data);
    pruneFolder(dir, KEEP);
    return id;
  }

  /** Gets a file ready to send. Refuses what must never leave this laptop. */
  async offer(given: string): Promise<Offered> {
    const no = (error: string): Offered => ({ok: false, error});
    let file: string;
    try {
      file = realpathSync(given); // a link counts as the file it points to
    } catch {
      return no('That file is not there any more');
    }
    const name = cleanFileName(basename(given));
    const at = statSync(file);
    if (at.isDirectory()) return no('Folders can not be sent. Zip it first, or share the project files.');
    if (!at.isFile()) return no('That is not a file CrewSync can send');
    if (!at.size) return no(`${name} is empty`);
    if (at.size > CHAT_FILE_LIMIT) return no(`${name} is too big. The most is ${CHAT_FILE_LIMIT / 1_000_000} MB.`);
    if (SECRET_FILE.test(basename(given)) || SECRET_FILE.test(basename(file))) return no(`${name} can hold keys or passwords, so it is never sent`);
    const inProject = relative(realpathSync(this.projectDir()), file);
    if (!inProject.startsWith('..') && !isAbsolute(inProject) && /^(\.git|\.crewsync|\.gemini)([\\/]|$)/.test(inProject)) return no(`${name} belongs to this laptop only, so it is not sent`);
    // CrewSync's own files: which rooms this person is in, their settings, restore points.
    const inOurs = existsSync(crewsyncHome()) ? relative(realpathSync(crewsyncHome()), file) : '..';
    if (!inOurs.startsWith('..') && !isAbsolute(inOurs)) return no(`${name} belongs to this laptop only, so it is not sent`);
    if ((await this.isIgnored(file)) || (file !== given && (await this.isIgnored(given)))) return no(`${name} is in .gitignore, so it is never sent`);
    const data = readFileSync(file);
    if (data.length !== at.size) return no(`${name} is changing right now. Try again.`);
    const secret = isText(data) && looksSecret(data.toString('utf8'));
    if (secret) return no(`${name} looks like it contains ${secret}, so it is not sent`);
    return {ok: true, file: {id: this.keep(data), size: data.length, name}};
  }

  /** The file with this name, from this laptop or else from one of these people, asked in turn. */
  get(ref: unknown, people: string[]): Promise<Got> {
    if (!isChatFileRef(ref)) return Promise.resolve({ok: false, error: 'Not a file'});
    if (this.has(ref.id)) return Promise.resolve({ok: true});
    let run = this.asking.get(ref.id);
    if (!run) this.asking.set(ref.id, (run = this.fetch(ref, people.slice(0, 20)).finally(() => this.asking.delete(ref.id))));
    return run;
  }

  private async fetch(ref: ChatFileRef, people: string[]): Promise<Got> {
    const chunks = chatFileChunks(ref.size);
    for (const from of people) {
      const ok = await new Promise<boolean>(resolve => {
        let timer: ReturnType<typeof setTimeout>;
        const done = (v: boolean) => {
          clearTimeout(timer);
          this.getting.delete(ref.id);
          resolve(v);
        };
        const touch = () => {
          clearTimeout(timer);
          timer = setTimeout(() => done(false), this.patience);
        };
        const g: Getting = {from, parts: Array(chunks).fill(undefined), got: 0, next: 0, touch, done};
        this.getting.set(ref.id, g);
        touch();
        while (g.next < Math.min(AT_ONCE, chunks)) this.send({kind: 'cf_ask', id: ref.id, chunk: g.next++}, from);
      });
      if (ok) return {ok: true};
      this.progress(ref.id, 0);
    }
    return {ok: false, error: 'Nobody online has this file right now. Try again when whoever sent it is here.'};
  }

  onPeer(from: string, payload: unknown) {
    const m = parseChatFilePayload(payload);
    if (!m) return;
    if (m.kind === 'cf_ask') {
      if (!this.has(m.id)) return this.send({kind: 'cf_no', id: m.id}, from);
      const file = this.path(m.id);
      const at = m.chunk * CHAT_FILE_CHUNK;
      const size = statSync(file).size;
      if (at >= size) return;
      const data = Buffer.alloc(Math.min(CHAT_FILE_CHUNK, size - at));
      const fd = openSync(file, 'r');
      try {
        readSync(fd, data, 0, data.length, at);
      } finally {
        closeSync(fd);
      }
      return this.send({kind: 'cf', id: m.id, chunk: m.chunk, data: data.toString('base64')}, from);
    }
    const g = this.getting.get(m.id);
    if (!g || g.from !== from) return;
    if (m.kind === 'cf_no') return g.done(false);
    if (m.chunk >= g.parts.length || g.parts[m.chunk]) return;
    g.parts[m.chunk] = Buffer.from(m.data, 'base64');
    g.got++;
    g.touch();
    this.progress(m.id, g.got / g.parts.length);
    if (g.got < g.parts.length) {
      if (g.next < g.parts.length) this.send({kind: 'cf_ask', id: m.id, chunk: g.next++}, from);
      return;
    }
    const data = Buffer.concat(g.parts as Buffer[]);
    const isRight = idOf(data) === m.id;
    if (isRight) this.keep(data);
    g.done(isRight);
  }

  /** Copies a file out of CrewSync, to where the person chose. */
  saveTo(id: string, dest: string) {
    writeFileSync(dest, readFileSync(this.path(id)));
    // Marked as coming from someone else, so Windows warns before running it, as with a download.
    if (process.platform === 'win32') {
      try {
        writeFileSync(`${dest}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
      } catch {
        // a drive that can not hold the mark, such as a USB stick
      }
    } else if (process.platform === 'darwin') {
      const at = Math.floor(Date.now() / 1000).toString(16);
      execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', `0081;${at};CrewSync;`, dest], () => {}); // the same mark on a Mac
    }
  }
}
