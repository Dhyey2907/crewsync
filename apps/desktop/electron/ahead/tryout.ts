// "Test on their laptop": a friend's laptop builds my version in a folder of its own and runs the project's build and
// tests there. They see every command first and say yes each time. Their own files are never touched; packages they
// have installed are used, so nothing is downloaded.
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {BUNDLE_BYTES, TRY_FILES, type AheadPayload, type CheckRun, type TryCommand, type TryFile} from '@crewsync/shared';
import type {FileSync} from '../files';
import {privateFolder} from '../private-folder';
import {HealthCheck} from '../quality/health';
import {bundleParts, sizeOf, type BundleFile} from './bundle';
import {privateDir} from '../../../../packages/claude-plugin/hooks/private-dir.mjs';

export type AskIn = {id: string; from: string; commands: TryCommand[]; total: number; changed: number; state: 'waiting' | 'getting' | 'running'};
export type AskOut = {id: string; to: string; at: number; files: number; state: 'asking' | 'asked' | 'no' | 'running' | 'done' | 'failed'; why?: string; run?: CheckRun};
export type TryDraft = {ok: true; id: string; commands: TryCommand[]; files: number} | {ok: false; error: string};

const MESSAGE = 380_000; // a little under what the room lets through at once
const RC = /(^|\/)\.(npmrc|yarnrc(\.yml)?|pnpmfile\.cjs)$/i; // these can change what a command does: everyone uses their own
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Every command npm would run for "build" and "test", in order. */
export function commandsOf(dir: string): TryCommand[] {
  let scripts: Record<string, unknown> = {};
  try {
    scripts = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {scripts?: Record<string, unknown>}).scripts ?? {};
  } catch {
    // none
  }
  const get = (n: string) => (typeof scripts[n] === 'string' && (scripts[n] as string).trim() && !/no test specified/.test(scripts[n] as string) ? (scripts[n] as string) : null);
  return ['build', 'test'].flatMap(n => (get(n) ? [`pre${n}`, n, `post${n}`] : [])).flatMap(name => (get(name) ? [{name, run: get(name)!}] : []));
}
const same = (a: TryCommand[], b: TryCommand[]) => JSON.stringify(a) === JSON.stringify(b);

export class TryOut {
  private drafts = new Map<string, {commands: TryCommand[]; files: TryFile[]}>();
  private asked = new Map<string, TryFile[]>(); // by my own question
  private pending = new Map<string, {ask: AskIn; files: TryFile[]; need: Set<string>}>();
  private check: HealthCheck | null = null;
  out: AskOut[] = [];

  constructor(
    private project: string,
    private env: () => Record<string, string>,
    private rules: FileSync,
    private send: (p: AheadPayload, to?: string) => void,
    private changed: () => void,
    private isOn: () => boolean,
    private limitMs?: number,
  ) {
    rmSync(join(privateDir(project), 'try'), {recursive: true, force: true}); // left over from a crash
  }

  get incoming(): AskIn[] {
    return [...this.pending.values()].map(p => p.ask);
  }

  // ---- asking ----

  prepare(paths: string[]): TryDraft {
    const commands = commandsOf(this.project);
    if (!commands.length) return {ok: false, error: 'This project has no build or test script in package.json, so there is nothing to run.'};
    const files: TryFile[] = [];
    for (const path of paths) {
      const f = RC.test(path) ? null : this.rules.readShareable(path);
      if (f && 'hash' in f) files.push({path, hash: f.hash});
    }
    const id = randomUUID();
    if (files.length > TRY_FILES || JSON.stringify(files).length + JSON.stringify(commands).length > MESSAGE) return {ok: false, error: `This project has too many files to send this way (${files.length}).`};
    this.drafts.set(id, {commands, files});
    return {ok: true, id, commands, files: files.length};
  }

  ask(id: string, to: string) {
    const d = this.drafts.get(id);
    if (!d) return;
    this.drafts.clear();
    this.asked.set(id, d.files);
    this.out = [{id, to, at: Date.now(), files: d.files.length, state: 'asking' as const}, ...this.out].slice(0, 5);
    this.send({kind: 't_ask', id, ...d}, to);
    this.changed();
    setTimeout(() => this.out.find(o => o.id === id)?.state === 'asking' && this.set(id, {state: 'failed', why: 'No answer from their laptop. It may be offline, or on an older CrewSync.'}), 15_000);
  }

  private set(id: string, c: Partial<AskOut>) {
    this.out = this.out.map(o => (o.id === id ? {...o, ...c} : o));
    if (c.state && ['no', 'done', 'failed'].includes(c.state)) this.asked.delete(id);
    this.changed();
  }

  /** They said yes and miss these files. */
  onNeed(from: string, p: Extract<AheadPayload, {kind: 't_need'}>) {
    const mine = this.out.find(o => o.id === p.id && o.to === from);
    const files = new Map((this.asked.get(p.id) ?? []).map(f => [f.path, f.hash]));
    if (!mine || !files.size || !p.paths.every(x => files.has(x))) return;
    const stop = (why: string) => (this.send({kind: 't_stop', id: p.id}, from), this.set(p.id, {state: 'failed', why}));
    const bundle: BundleFile[] = [];
    for (const path of p.paths) {
      const f = this.rules.readShareable(path);
      if (!f || !('hash' in f) || f.hash !== files.get(path)) return stop(`${path} changed after you asked. Ask again.`);
      bundle.push({path, data: f.data, was: null});
    }
    if (sizeOf(bundle) > BUNDLE_BYTES) return stop('Your version differs too much from theirs to send it this way (over 8 MB).');
    this.set(p.id, {state: 'running'});
    for (const part of bundleParts(p.id, 'try', bundle)) this.send(part, from);
  }

  onState(from: string, p: Extract<AheadPayload, {kind: 't_state'}>) {
    const mine = this.out.find(o => o.id === p.id && o.to === from);
    if (!mine || ['no', 'done', 'failed'].includes(mine.state)) return;
    this.set(p.id, {state: p.state, ...(p.why ? {why: p.why} : {}), ...(p.run ? {run: p.run} : {})});
  }

  // ---- being asked ----

  onAsk(from: string, p: Extract<AheadPayload, {kind: 't_ask'}>) {
    const no = (why: string) => this.send({kind: 't_state', id: p.id, state: 'no', why}, from);
    if (!this.isOn()) return no('They switched this off on their laptop.');
    if (this.pending.size) return no('Their laptop is already busy with another test.');
    const seen = new Set(p.files.map(f => f.path.toLowerCase()));
    if (seen.size !== p.files.length || p.files.some(f => RC.test(f.path) || this.rules.refuses(f.path))) return no('It holds a file that is never shared.');
    const need = p.files.filter(f => {
      const m = this.rules.readShareable(f.path);
      return !m || !('hash' in m) || m.hash !== f.hash;
    });
    this.pending.set(p.id, {ask: {id: p.id, from, commands: p.commands, total: p.files.length, changed: need.length, state: 'waiting'}, files: p.files, need: new Set(need.map(f => f.path))});
    this.send({kind: 't_state', id: p.id, state: 'asked'}, from);
    this.changed();
  }

  answer(id: string, ok: boolean) {
    const p = this.pending.get(id);
    if (!p || p.ask.state !== 'waiting') return;
    if (!ok) {
      this.pending.delete(id);
      this.send({kind: 't_state', id, state: 'no'}, p.ask.from);
      return this.changed();
    }
    p.ask.state = 'getting';
    this.send({kind: 't_need', id, paths: [...p.need]}, p.ask.from);
    this.changed();
    setTimeout(() => this.pending.get(id)?.ask.state === 'getting' && this.end(id, 'Their files did not arrive.'), 60_000);
  }

  private end(id: string, why: string) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    this.send({kind: 't_state', id, state: 'failed', why}, p.ask.from);
    this.changed();
  }

  async onFiles(from: string, id: string, got: BundleFile[] | 'damaged') {
    const p = this.pending.get(id);
    if (!p || p.ask.from !== from || p.ask.state !== 'getting') return;
    const wanted = new Map(p.files.map(f => [f.path, f.hash]));
    if (got === 'damaged' || got.length !== p.need.size || got.some(f => !f.data || !p.need.has(f.path) || sha256(f.data) !== wanted.get(f.path))) return this.end(id, 'The files were damaged on the way. Ask again.');
    p.ask.state = 'running';
    this.send({kind: 't_state', id, state: 'running'}, from);
    this.changed();
    // The packages installed here are found one folder up, through a link that goes away with it.
    const place = join(privateFolder(this.project, 'try'), id);
    const dir = join(place, 'app');
    try {
      const packages = join(this.project, 'node_modules');
      mkdirSync(dir, {recursive: true});
      if (existsSync(packages)) symlinkSync(packages, join(place, 'node_modules'), 'junction');
      const theirs = new Map(got.map(f => [f.path, f.data!]));
      for (const [path, hash] of wanted) {
        let data = theirs.get(path);
        if (!data) {
          const m = this.rules.readShareable(path);
          if (!m || !('hash' in m) || m.hash !== hash) return this.end(id, `${path} changed on their laptop meanwhile. Ask again.`);
          data = m.data;
        }
        const to = join(dir, ...path.split('/'));
        mkdirSync(dirname(to), {recursive: true});
        writeFileSync(to, data);
      }
      const rc = join(this.project, '.npmrc');
      if (existsSync(rc)) writeFileSync(join(dir, '.npmrc'), readFileSync(rc));
      const asShown = () => same(commandsOf(dir), p.ask.commands);
      if (!asShown()) return this.end(id, 'The commands were not the ones they were shown, so nothing ran.');
      this.check = new HealthCheck(dir, this.env, () => {}, this.limitMs);
      await this.check.start(id, from, asShown);
      const run = this.check.run!;
      if (!this.pending.delete(id)) return;
      this.send({kind: 't_state', id, state: 'done', run}, from);
    } catch (e) {
      this.end(id, `It could not be set up on their laptop: ${(e as Error).message}`.slice(0, 280));
    } finally {
      this.check = null;
      this.changed();
      try {
        rmSync(place, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
      } catch {
        // still held by something it started: cleared at the next start
      }
    }
  }

  /** The person who asked takes it back, or whoever's laptop it is stops it. */
  stop(id: string, by?: string) {
    const p = this.pending.get(id);
    if (p) {
      if (by !== undefined && by !== p.ask.from) return;
      this.pending.delete(id);
      if (by === undefined) this.send({kind: 't_state', id, state: 'failed', why: 'They stopped it on their laptop.'}, p.ask.from);
      this.check?.stop('Stopped.');
      return this.changed();
    }
    const mine = by === undefined ? this.out.find(o => o.id === id) : undefined;
    if (mine && !['no', 'done', 'failed'].includes(mine.state)) {
      this.send({kind: 't_stop', id}, mine.to);
      this.set(id, {state: 'failed', why: 'You stopped it.'});
    }
  }

  stopAll() {
    for (const id of [...this.pending.keys()]) this.stop(id);
    this.asked.clear();
    this.out = [];
  }
}
