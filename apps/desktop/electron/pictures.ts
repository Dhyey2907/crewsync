// Pictures in chat, kept in .crewsync/pictures on each laptop. Nothing arrives unasked: this laptop asks for
// a picture someone named in chat, and takes only an answer whose fingerprint matches the name.
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isPictureId, parsePicturePayload, PICTURE_CHUNK, PICTURE_LIMIT, pictureType, type PicturePayload} from '@crewsync/shared';
import {privateFolder, privatePath, pruneFolder} from './private-folder';

const KEEP = 200;
type Waiting = {from: string; parts: string[]; got: number; done: (ok: boolean) => void};
export type Picture = {ok: true; src: string; path: string} | {ok: false; error: string};

export class Pictures {
  private waiting = new Map<string, Waiting>();
  private asking = new Map<string, Promise<Picture>>();

  constructor(
    private projectDir: () => string,
    private send: (payload: PicturePayload, to: string) => void,
    private patience = 10_000,
  ) {}

  private find(id: string): Picture | null {
    for (const type of ['png', 'jpg'] as const) {
      const path = privatePath(this.projectDir(), 'pictures', `${id}.${type}`);
      const file = path;
      if (existsSync(file)) return {ok: true, path, src: `data:image/${type === 'jpg' ? 'jpeg' : 'png'};base64,${readFileSync(file).toString('base64')}`};
    }
    return null;
  }

  /** Keep a picture; its name comes from its content. */
  keep(data: Buffer): {ok: true; id: string; path: string} | {ok: false; error: string} {
    const type = pictureType(data);
    if (!type) return {ok: false, error: 'That is not a picture CrewSync can send (PNG or JPEG)'};
    if (data.length > PICTURE_LIMIT) return {ok: false, error: 'That picture is too big to send'};
    const id = createHash('sha256').update(data).digest('hex').slice(0, 32);
    const dir = privateFolder(this.projectDir(), 'pictures');
    writeFileSync(join(dir, `${id}.${type}`), data);
    pruneFolder(dir, KEEP);
    return {ok: true, id, path: privatePath(this.projectDir(), 'pictures', `${id}.${type}`)};
  }

  /** The picture with this name, from this laptop or else from one of these people, asked in turn. */
  get(id: string, people: string[]): Promise<Picture> {
    if (!isPictureId(id)) return Promise.resolve({ok: false, error: 'Not a picture'});
    const here = this.find(id);
    if (here) return Promise.resolve(here);
    let run = this.asking.get(id);
    if (!run) this.asking.set(id, (run = this.fetch(id, people.slice(0, 20)).finally(() => this.asking.delete(id))));
    return run;
  }

  private async fetch(id: string, people: string[]): Promise<Picture> {
    for (const from of people) {
      const ok = await new Promise<boolean>(resolve => {
        const timer = setTimeout(() => done(false), this.patience);
        const done = (v: boolean) => {
          clearTimeout(timer);
          this.waiting.delete(id);
          resolve(v);
        };
        this.waiting.set(id, {from, parts: [], got: 0, done});
        this.send({kind: 'pic_ask', id}, from);
      });
      const got = ok && this.find(id);
      if (got) return got;
    }
    return {ok: false, error: 'Nobody online has this picture right now'};
  }

  onPeer(from: string, payload: unknown) {
    const m = parsePicturePayload(payload);
    if (!m) return;
    if (m.kind === 'pic_ask') {
      const p = this.find(m.id);
      if (!p?.ok) return;
      const data = Buffer.from(p.src.slice(p.src.indexOf(',') + 1), 'base64');
      const chunks = Math.ceil(data.length / PICTURE_CHUNK);
      for (let chunk = 0; chunk < chunks; chunk++) this.send({kind: 'pic', id: m.id, chunk, chunks, data: data.subarray(chunk * PICTURE_CHUNK, (chunk + 1) * PICTURE_CHUNK).toString('base64')}, from);
      return;
    }
    const w = this.waiting.get(m.id);
    if (!w || w.from !== from || w.parts[m.chunk] !== undefined) return;
    w.parts[m.chunk] = m.data;
    if (++w.got < m.chunks) return;
    const data = Buffer.concat(w.parts.map(x => Buffer.from(x, 'base64')));
    const isRight = createHash('sha256').update(data).digest('hex').startsWith(m.id);
    w.done(isRight && this.keep(data).ok);
  }
}
