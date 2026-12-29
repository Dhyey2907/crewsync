// Early warnings between laptops (clashing changes, broken contracts, package versions, missing settings), test runs on
// a friend's laptop, and the files of swapped tasks. Uses file sharing's way to and from the room; the relay stores
// none of it. The four warnings are off until this person switches them on, for one room at a time.
import {execFile} from 'node:child_process';
import {app, ipcMain, type BrowserWindow} from 'electron';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {BUNDLE_BYTES, editClashes, missingSettings, parseAhead, versionGaps, type AheadPayload, type AheadStatus, type EditClash, type MissingSetting, type Shape, type VersionGap} from '@crewsync/shared';
import {FileSync} from '../files';
import {Rules} from '../project-ipc';
import {bundleParts, sizeOf, Slices, type BundleFile} from './bundle';
import {addEmpty, installCommand, installed, settingNames} from './laptop';
import {brokenShapes, hasShapes, offers, say, stillBroken, usesOf, type Sig, type Use} from './shapes';
import {packFiles, unpackFiles, type SwapResult} from './swap-files';
import {TryOut, type AskIn, type AskOut, type TryDraft} from './tryout';
import {atStart, unfinished, type Unfinished} from './unfinished';
import {privateDir} from '../../../../packages/claude-plugin/hooks/private-dir.mjs';

export type AheadSettings = {clash: boolean; contract: boolean; versions: boolean; secrets: boolean; tryout: boolean};
const DEFAULTS: AheadSettings = {clash: false, contract: false, versions: false, secrets: false, tryout: true};
export type Broken = {who: string; shape: Shape; use: Use; uses: number; /** Their change is in this copy already. */ arrived: boolean};
export type AheadView = {
  settings: AheadSettings;
  hasGit: boolean;
  /** Which of the four each teammate shares. */
  on: Record<string, Record<'clash' | 'contract' | 'versions' | 'secrets', boolean>>;
  clashes: EditClash[];
  broken: Broken[];
  gaps: VersionGap[];
  missing: MissingSetting[];
  incoming: AskIn[];
  asked: AskOut[];
  swapped: SwapResult | null;
};
type Saved = Partial<AheadSettings> & {roomId?: string; ignored?: string[]; plan?: {to: string; paths: string[]} | null; plans?: Record<string, string[]>; swaps?: Record<string, 'sent' | 'got' | 'both'>};

const SCAN_MS = Number(process.env.CREWSYNC_SCAN_MS) || 9000;

export function startAhead(o: {
  project: () => string;
  room: () => {roomId: string; sharing?: boolean} | null;
  myId: () => string | undefined;
  window: () => BrowserWindow | null;
  env: () => Record<string, string>;
  /** Writes files after a restore point. */
  write: (label: string, files: Array<{path: string; data: Buffer | null}>) => void;
  /** Types a command into the person's own terminal, where they see it run. */
  type: (command: string) => {ok: boolean; error?: string};
  exe: (tool: string) => string;
  quote: (s: string) => string;
}) {
  const project = o.project();
  const file = join(privateDir(project), 'ahead.json');
  const roomId = () => (o.room()?.sharing === false ? null : (o.room()?.roomId ?? null));
  const rules = new Rules(project);
  const reader = new FileSync(project, () => {}, () => {}, () => {}); // only for its rules on single files; never started
  const people = new Map<string, AheadStatus>();
  const NONE: AheadStatus = {edits: null, shapes: null, installed: null, names: null};
  let mine: AheadStatus = NONE;
  let work: Unfinished | null = null;
  let hasGit = true;
  let broken: Broken[] = [];
  let sent = '';
  let forRoom = roomId();
  let swapped: SwapResult | null = null;

  const saved = (): Saved => {
    try {
      const s = JSON.parse(readFileSync(file, 'utf8')) as Saved;
      return s.roomId && s.roomId === o.room()?.roomId ? s : {};
    } catch {
      return {};
    }
  };
  const save = (c: Partial<Saved>) => {
    const id = o.room()?.roomId;
    if (!id) return;
    mkdirSync(privateDir(project), {recursive: true});
    writeFileSync(file, JSON.stringify({...saved(), ...c, roomId: id}, null, 2));
  };
  const settings = (): AheadSettings => {
    const s = saved();
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, s[k as keyof AheadSettings] ?? v])) as AheadSettings;
  };

  const toWindow = (channel: string, ...a: unknown[]) => {
    const w = o.window();
    if (w && !w.isDestroyed()) w.webContents.send(channel, ...a);
  };
  const send = (payload: AheadPayload, to?: string) => void (roomId() && toWindow('crewsync:files-send', payload, to));
  const tell = () => toWindow('crewsync:ahead-changed');
  const share = (to?: string, always = false) => {
    const key = JSON.stringify(mine);
    // Someone who has everything off says so once, not at every start.
    if (to ? key === JSON.stringify(NONE) : key === sent || (always && key === JSON.stringify(NONE) && !sent)) return;
    if (!to) sent = key;
    send({kind: 'a_status', ...mine}, to);
  };
  const tryout = new TryOut(project, o.env, reader, send, tell, () => settings().tryout && !!roomId());

  // ---- looking at this laptop ----

  const shapeCache = new Map<string, {key: string; shapes: Shape[]}>();
  async function myShapes(u: Unfinished): Promise<Shape[]> {
    const out: Shape[] = [];
    for (const f of u.files) {
      if (f.base === 'new' || !hasShapes(f.path)) continue;
      const key = `${f.base} ${f.edits.map(e => e.print).join()}`;
      let c = shapeCache.get(f.path);
      if (c?.key !== key) {
        const before = await atStart(project, u.base, f.path);
        let after: string | null = null;
        try {
          after = readFileSync(join(project, f.path), 'utf8');
        } catch {
          // removed
        }
        if (!before || before.length > 400_000 || (after?.length ?? 0) > 400_000) continue;
        c = {key, shapes: brokenShapes(f.path, before.toString('utf8'), after)};
        shapeCache.set(f.path, c);
      }
      out.push(...c.shapes);
    }
    return out.slice(0, 100);
  }

  /** Where my own code uses what a teammate changed. */
  async function findBroken(): Promise<Broken[]> {
    const wanted = [...people].flatMap(([who, s]) => (s.shapes ?? []).map(shape => ({who, shape}))).flatMap(w => {
      let sig: Sig | undefined;
      try {
        sig = offers(w.shape.path, readFileSync(join(project, w.shape.path), 'utf8')).get(w.shape.name);
      } catch {
        // the file is not here
      }
      const now = sig ? say(w.shape.name, sig) : null;
      // Anything else is another version altogether.
      return now === w.shape.before ? [{...w, sig, arrived: false}] : now === w.shape.after ? [{...w, sig, arrived: true}] : [];
    });
    const touched = new Set(work?.files.map(f => f.path));
    if (!wanted.length) return [];
    const all = rules.files(8000);
    const known = new Set(all);
    const found = new Map<string, Broken>();
    let n = 0;
    for (const path of all) {
      if (!hasShapes(path)) continue;
      if (++n % 150 === 0) await new Promise(r => setImmediate(r));
      let text: string;
      try {
        if (statSync(join(project, path)).size > 400_000) continue;
        text = readFileSync(join(project, path), 'utf8');
      } catch {
        continue;
      }
      for (const {who, shape, sig, arrived} of wanted) {
        const stem = shape.path.slice(shape.path.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
        if (path === shape.path || (!/^(index|__init__)$/.test(stem) && !text.includes(stem))) continue;
        const use = usesOf(path, text, shape.path, shape.name, known);
        if (!use || (arrived && !stillBroken(sig, use, touched.has(path)))) continue;
        const key = `${who} ${shape.path} ${shape.name}`;
        const b = found.get(key);
        if (b) b.uses++;
        else found.set(key, {who, shape, use, uses: 1, arrived});
      }
    }
    return [...found.values()].slice(0, 50);
  }

  let isScanning = false;
  let again = false;
  async function scan(): Promise<void> {
    if (isScanning) return void (again = true);
    isScanning = true;
    try {
      do {
        again = false;
        const id = roomId();
        if (id !== forRoom) {
          forRoom = id;
          people.clear();
          tryout.stopAll();
          swapped = null;
          sent = '';
        }
        const s = settings();
        const before = JSON.stringify([mine, broken, hasGit]);
        work = id && (s.clash || s.contract) ? await unfinished(project, id, p => rules.allows(p)) : null;
        if (id && (s.clash || s.contract)) hasGit = !!work;
        const next: AheadStatus = {
          edits: id && s.clash ? (work?.files ?? []) : null,
          shapes: id && s.contract ? (work ? await myShapes(work) : []) : null,
          installed: id && s.versions ? installed(project) : null,
          names: id && s.secrets ? settingNames(project) : null,
        };
        const found = id && s.contract ? await findBroken() : [];
        if (id !== roomId()) again = true;
        else {
          mine = next;
          broken = found;
          if (id) share();
          if (JSON.stringify([mine, broken, hasGit]) !== before) tell();
        }
      } while (again);
    } finally {
      isScanning = false;
    }
  }
  const isWatching = () => {
    const s = settings();
    return s.clash || s.contract || s.versions || s.secrets;
  };
  const timer = setInterval(() => void ((isWatching() || roomId() !== forRoom) && scan()), SCAN_MS);

  // ---- swapped tasks ----

  const slices = new Slices();
  const early = new Map<string, {from: string; files: BundleFile[]}>(); // arrived before this window heard of the yes
  const agreed = new Map<string, string>(); // swap id -> the other person
  const mark = (id: string, what: 'sent' | 'got') => {
    const swaps = saved().swaps ?? {};
    save({swaps: Object.fromEntries([...Object.entries(swaps).filter(([k]) => k !== id), [id, swaps[id] && swaps[id] !== what ? 'both' : what] as const].slice(-20)) as Saved['swaps']});
  };
  const done = (id: string, what: 'sent' | 'got') => [what, 'both'].includes(saved().swaps?.[id] ?? '');
  const getFiles = (id: string, from: string, files: BundleFile[]) => {
    if (!done(id, 'got')) {
      swapped = unpackFiles(project, from, files, reader, w => o.write('Before the files of a swapped task', w));
      mark(id, 'got');
      toWindow('crewsync:ahead-swapped', swapped);
      tell();
    }
    send({kind: 't_state', id, state: 'done'}, from);
  };
  const giveFiles = async (id: string, to: string) => {
    if (done(id, 'sent')) return;
    const paths = saved().plans?.[id] ?? [];
    const u = paths.length ? await unfinished(project, forRoom ?? '', p => rules.allows(p)) : null;
    const files = u ? await packFiles(project, u, paths, reader) : [];
    if (sizeOf(files) > BUNDLE_BYTES) toWindow('crewsync:ahead-too-big');
    if (!files.length || sizeOf(files) > BUNDLE_BYTES) return mark(id, 'sent'); // nothing to send
    for (const p of bundleParts(id, 'swap', files)) send(p, to);
  };

  // ---- from the room ----

  ipcMain.on('crewsync:files-connected', () => {
    send({kind: 'a_hello'});
    void scan().then(() => share(undefined, true));
  });
  ipcMain.on('crewsync:files-peer', (_e, from: string, raw: unknown) => {
    const p = parseAhead(raw);
    if (!p || from === o.myId() || !roomId()) return;
    switch (p.kind) {
      case 'a_hello':
        share(from);
        for (const [id, who] of agreed) if (who === from) void giveFiles(id, from);
        return;
      case 'a_status':
        people.set(from, {edits: p.edits, shapes: p.shapes, installed: p.installed, names: p.names});
        tell();
        if (settings().contract) void scan();
        return;
      case 't_ask':
        return tryout.onAsk(from, p);
      case 't_need':
        return tryout.onNeed(from, p);
      case 't_state':
        if (agreed.get(p.id) === from && p.state === 'done') return mark(p.id, 'sent');
        return tryout.onState(from, p);
      case 't_stop':
        return tryout.stop(p.id, from);
      case 'b_part': {
        const files = slices.take(from, p);
        if (!files) return;
        if (p.what === 'try') return void tryout.onFiles(from, p.id, files);
        if (files === 'damaged') return;
        if (agreed.get(p.id) === from) getFiles(p.id, from, files);
        else {
          if (early.size >= 3) early.clear();
          early.set(p.id, {from, files});
        }
      }
    }
  });

  // ---- from the window ----

  const others = () => [...people].map(([who, s]) => ({who, ...s}));
  ipcMain.handle('crewsync:ahead-view', (): AheadView => {
    const s = settings();
    const ignored = new Set(saved().ignored ?? []);
    return {
      settings: s,
      hasGit,
      on: Object.fromEntries([...people].map(([who, x]) => [who, {clash: !!x.edits, contract: !!x.shapes, versions: !!x.installed, secrets: !!x.names}])),
      clashes: s.clash ? editClashes(mine.edits, others()) : [],
      broken: s.contract ? broken : [],
      gaps: s.versions ? versionGaps(mine.installed, others()) : [],
      missing: s.secrets ? missingSettings(mine.names, others()).filter(m => !ignored.has(m.name)) : [],
      incoming: tryout.incoming,
      asked: tryout.out,
      swapped,
    };
  });
  ipcMain.handle('crewsync:ahead-set', async (_e, c: Partial<AheadSettings>) => {
    save(Object.fromEntries(Object.entries(c).filter(([k, v]) => k in DEFAULTS && typeof v === 'boolean')));
    if (c.tryout === false) for (const a of tryout.incoming) tryout.stop(a.id);
    await scan();
    tell();
  });
  ipcMain.handle('crewsync:ahead-install', (_e, i: {dir: string; want?: {name: string; version: string}}) => {
    const r = installCommand(project, i, o.exe, o.quote);
    return 'error' in r ? {ok: false, error: r.error} : {...o.type(r.command), command: r.command};
  });
  ipcMain.handle('crewsync:ahead-add-setting', async (_e, name: string, to: string) => {
    const r = addEmpty(project, String(name), String(to));
    if (!r.ok) return r;
    await scan();
    const isHidden = await new Promise<boolean>(yes => execFile('git', ['check-ignore', '-q', r.file!], {cwd: project, windowsHide: true}, e => yes(!e || (e as {code?: unknown}).code !== 1)));
    return {...r, isHidden};
  });
  ipcMain.handle('crewsync:ahead-ignore-setting', (_e, name: string) => (save({ignored: [...new Set([...(saved().ignored ?? []), String(name)])].slice(-200)}), tell()));
  ipcMain.handle('crewsync:ahead-try-prepare', (): TryDraft => (roomId() ? tryout.prepare(rules.files(20_000)) : {ok: false, error: 'Not in a room'}));
  ipcMain.handle('crewsync:ahead-try-send', (_e, id: string, to: string) => tryout.ask(id, to));
  ipcMain.handle('crewsync:ahead-try-answer', (_e, id: string, ok: boolean) => tryout.answer(id, ok === true));
  ipcMain.handle('crewsync:ahead-try-stop', (_e, id: string) => tryout.stop(id));
  /** The files that would go along when this person swaps their task. */
  ipcMain.handle('crewsync:ahead-swap-files', async (): Promise<{hasGit: boolean; files: string[]; left: string[]}> => {
    const u = await unfinished(project, forRoom ?? '', p => rules.allows(p));
    const ok = (p: string) => !existsSync(join(project, p)) || 'data' in (reader.readShareable(p) ?? {why: ''});
    return {hasGit: !!u, files: (u?.files ?? []).map(f => f.path).filter(ok), left: (u?.files ?? []).map(f => f.path).filter(p => !ok(p))};
  });
  ipcMain.handle('crewsync:ahead-swap-plan', (_e, to: string, paths: string[]) => save({plan: {to: String(to), paths: (Array.isArray(paths) ? paths : []).map(String).slice(0, 200)}}));
  /** Both said yes: my files go to them, and theirs may come in. */
  ipcMain.handle('crewsync:ahead-swap-go', async (_e, id: string, other: string) => {
    if (agreed.has(id)) return;
    agreed.set(id, other);
    // What was ticked goes with this swap and no later one.
    const {plan, plans} = saved();
    if (!done(id, 'sent') && plan?.to === other && !plans?.[id]) save({plan: null, plans: Object.fromEntries([...Object.entries(plans ?? {}), [id, plan.paths] as const].slice(-5))});
    const e = early.get(id);
    early.delete(id);
    if (e?.from === other) getFiles(id, other, e.files);
    await giveFiles(id, other);
  });

  app.on('before-quit', () => {
    clearInterval(timer);
    tryout.stopAll();
  });
}
