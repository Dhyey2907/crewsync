// Group 4 in the main process: project health, dependency guard, merge helper, AI reviews, bug snapshots.
// Hooked in with one call from main.ts. It uses file sharing's way to and from the room.
import {app, ipcMain, shell, type BrowserWindow} from 'electron';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createTwoFilesPatch} from 'diff';
import {parseQuality, redactSecrets, type BugSnapshot, type CheckPermission, type CheckRun, type DepChange, type QualityPayload} from '@crewsync/shared';
import {FileSync} from '../files';
import {askNoTools} from './ai';
import {DepGuard} from './deps';
import {HealthCheck, projectCommands} from './health';
import {MERGE_LIMIT, mergePrompt, mergeText, parseMergeAnswer} from './merge';
import {ReceivedChanges, reviewPrompt} from './reviews';
import {secretValues} from './safe-text';
import {prepareSnapshot, SnapshotBox, snapshotParts, type SavedSnapshot, type SnapshotDraft} from './snapshots';
import {privateDir} from '../../../../packages/claude-plugin/hooks/private-dir.mjs';

/** This person's own switches, for this room only: joining another room starts from the defaults again. */
export type QualitySettings = {
  checks: boolean; // others may start this project's build and tests here
  depGuard: boolean; // share changed package names and versions
  merge: boolean;
  mergeAi: boolean; // the merge helper may use this person's AI
  reviews: boolean; // this person's AI reviews what teammates finish
  reviewsSince: number;
  snapshots: boolean;
};
const DEFAULTS: QualitySettings = {checks: false, depGuard: false, merge: true, mergeAi: false, reviews: false, reviewsSince: 0, snapshots: true};

export type PersonQuality = {checks: CheckPermission; run: CheckRun | null; deps: DepChange[] | null; heardAt: number};
export type QualityView = {
  settings: QualitySettings;
  me: PersonQuality;
  commands: {build: string | null; test: string | null};
  people: Record<string, PersonQuality>;
  askedAt: number; // when "Check everyone" was last pressed here
  snapshots: SavedSnapshot[];
};
export type MergeView = {ok: boolean; error?: string; path?: string; clashes?: number; tooBig?: boolean; patch?: string; byAi?: boolean; warning?: string; costUSD?: number};
export type ReviewResult = {ok: boolean; nothing?: boolean; text?: string; files?: string[]; cut?: boolean; error?: string; costUSD?: number};

const REMOTE_GAP_MS = 10_000; // someone else can't make this laptop run checks over and over without a pause

export function startQuality(o: {
  project: () => string;
  home: string;
  room: () => {roomId: string; sharing?: boolean} | null;
  myId: () => string | undefined;
  window: () => BrowserWindow | null;
  env: () => Record<string, string>;
  files: () => FileSync | null;
}) {
  const project = o.project();
  const file = join(privateDir(project), 'quality.json');
  const roomId = () => o.room()?.roomId ?? null;
  const people = new Map<string, PersonQuality>();
  const received = new ReceivedChanges();
  let forRoom = roomId();
  let runRoom = forRoom;
  let askedAt = 0;
  let lastRemoteRun = 0;
  let sentStatus = '';

  // ---- settings ----
  type Saved = Partial<QualitySettings> & {roomId?: string; checksPrint?: string};
  const saved = (): Saved => {
    try {
      const s = JSON.parse(readFileSync(file, 'utf8')) as Saved;
      return s.roomId && s.roomId === roomId() ? s : {};
    } catch {
      return {};
    }
  };
  const settings = (): QualitySettings => {
    const s = saved();
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, s[k as keyof QualitySettings] ?? v])) as QualitySettings;
  };
  const change = (c: Partial<QualitySettings>) => {
    if (!roomId()) return;
    const s: Saved = {...saved(), roomId: roomId()!};
    for (const k of ['checks', 'depGuard', 'merge', 'mergeAi', 'reviews', 'snapshots'] as const) if (typeof c[k] === 'boolean') s[k] = c[k];
    // Allowing means: these commands, as they are now.
    if (c.checks === true) s.checksPrint = projectCommands(project).print;
    if (c.checks === false) health.stop('Stopped: checks were turned off on this laptop.');
    if (c.reviews === true) s.reviewsSince = Date.now();
    if (c.reviews === false) received.clear();
    mkdirSync(privateDir(project), {recursive: true});
    writeFileSync(file, JSON.stringify(s, null, 2));
    FileSync.keepCommon = s.merge ?? DEFAULTS.merge;
    look();
  };

  // ---- to the room and the window ----
  const send = (payload: QualityPayload, to?: string) => o.window()?.webContents.send('crewsync:files-send', payload, to);
  const tellWindow = () => o.window()?.webContents.send('crewsync:quality-changed');
  const permission = (): CheckPermission => {
    const s = saved();
    if (!s.checks) return 'off';
    const c = projectCommands(project);
    if (c.print !== s.checksPrint) return 'changed';
    return c.build || c.test ? 'ready' : 'none';
  };
  const mine = (): PersonQuality => ({checks: permission(), run: runRoom === roomId() ? health.run : null, deps: settings().depGuard ? deps.changes() : null, heardAt: Date.now()});
  const status = (): QualityPayload => {
    const {checks, run, deps: d} = mine();
    return {kind: 'q_status', checks, run, deps: d};
  };
  const share = (to?: string, always = false) => {
    if (!roomId()) return;
    const s = status();
    const key = JSON.stringify(s);
    if (!to && !always && key === sentStatus) return;
    if (!to) sentStatus = key;
    send(s, to);
  };

  const health = new HealthCheck(project, o.env, () => {
    share();
    tellWindow();
  });
  const deps = new DepGuard(project, p => o.files()?.commonHash(p) ?? null);
  // Only for reading files by file sharing's rules; it is never started.
  const rules = new FileSync(project, () => {}, () => {}, () => {});
  const box = new SnapshotBox(join(o.home, 'snapshots'), p => rules.refuses(p));

  function look() {
    if (roomId() !== forRoom) {
      forRoom = roomId();
      people.clear();
      received.clear();
      askedAt = 0;
      health.stop('Stopped: this laptop left the room.');
    }
    // What a check found belongs to the room it ran for.
    if (runRoom !== forRoom && !health.busy) {
      health.run = null;
      runRoom = forRoom;
    }
    if (o.room()?.sharing === false) health.stop('Stopped: sharing was paused on this laptop.');
    if (settings().depGuard) deps.check();
    const before = sentStatus;
    share();
    if (sentStatus !== before) tellWindow();
  }
  FileSync.keepCommon = settings().merge;
  FileSync.onReceived = (from, path, before, after) => {
    if (settings().reviews) received.add(from, path, before, after);
  };
  const timer = setInterval(look, 3000);

  const runHere = (id: string, by: string): boolean => {
    if (permission() !== 'ready' || health.busy) return false;
    void health.start(id, by, () => permission() === 'ready');
    return true;
  };

  // ---- from the room ----
  ipcMain.on('crewsync:files-connected', () => {
    look();
    send({kind: 'q_hello'});
    share(undefined, true);
  });
  ipcMain.on('crewsync:files-peer', (_e, from: string, raw: unknown) => {
    const p = parseQuality(raw);
    if (!p || from === o.myId() || !roomId()) return;
    switch (p.kind) {
      case 'q_hello':
        share(from);
        return;
      case 'q_status':
        people.set(from, {checks: p.checks, run: p.run, deps: p.deps, heardAt: Date.now()});
        tellWindow();
        return;
      case 'q_check':
        // The pause counts from a check that really ran, not from a request this laptop didn't allow.
        if (Date.now() - lastRemoteRun > REMOTE_GAP_MS && runHere(p.id, from)) lastRemoteRun = Date.now();
        share(from);
        return;
      case 'q_snapshot': {
        const answer = settings().snapshots
          ? box.take(from, names.get(from) ?? 'a teammate', roomId()!, p)
          : p.part === p.parts - 1
            ? {ok: false, why: 'they turned bug snapshots off'}
            : null;
        if (!answer) return;
        send({kind: 'q_snapshot_answer', id: p.id, ...answer}, from);
        if (answer.ok) {
          o.window()?.webContents.send('crewsync:quality-snapshot', from);
          tellWindow();
        }
        return;
      }
      case 'q_snapshot_answer':
        waiting.get(p.id)?.(from, {ok: p.ok, ...(p.why ? {why: p.why} : {})});
        return;
    }
  });

  // ---- from the window ----
  const names = new Map<string, string>();
  ipcMain.on('crewsync:quality-names', (_e, list: Array<[string, string]>) => {
    names.clear();
    for (const [id, name] of list) names.set(String(id), String(name));
  });
  ipcMain.handle('crewsync:quality-view', (): QualityView => {
    const c = projectCommands(project);
    return {settings: settings(), me: mine(), commands: {build: c.build, test: c.test}, people: Object.fromEntries(people), askedAt, snapshots: box.list(roomId())};
  });
  ipcMain.handle('crewsync:quality-set', (_e, c: Partial<QualitySettings>) => change(c));
  ipcMain.handle('crewsync:quality-check', () => {
    askedAt = Date.now();
    const id = randomUUID();
    send({kind: 'q_check', id});
    runHere(id, o.myId() ?? '');
    tellWindow();
  });
  ipcMain.handle('crewsync:quality-check-stop', () => health.stop('Stopped by its owner.'));
  ipcMain.handle('crewsync:quality-settle', (_e, name: string) => {
    deps.settle(String(name));
    look();
  });

  // ---- merge helper ----
  const merges = new Map<string, {path: string; from: string; base: string | null; mine: string; theirs: string; merged?: string}>();
  const finished = (id: string, merged: string, byAi: boolean, costUSD?: number): MergeView => {
    const m = merges.get(id)!;
    m.merged = merged;
    const patch = createTwoFilesPatch(`yours/${m.path}`, `merged/${m.path}`, m.mine, merged, '', '', {context: 3}).split('\n').filter(l => !/^=+$/.test(l)).join('\n');
    let warning: string | undefined;
    if (/\.json$/i.test(m.path)) {
      const reads = (s: string) => {
        try {
          return JSON.parse(s), true;
        } catch {
          return false;
        }
      };
      if (reads(m.mine) && !reads(merged)) warning = 'The merged file is no longer valid JSON. Better not save this one.';
    }
    return {ok: true, path: m.path, clashes: 0, patch: merged === m.mine ? '' : patch, byAi, ...(warning ? {warning} : {}), ...(costUSD !== undefined ? {costUSD} : {})};
  };
  ipcMain.handle('crewsync:quality-merge', (_e, id: string): MergeView => {
    if (!settings().merge) return {ok: false, error: 'The merge helper is off'};
    const m = o.files()?.mergeInputs(id) ?? {error: 'File sharing is off'};
    if ('error' in m) return {ok: false, error: m.error};
    merges.set(id, m);
    const r = mergeText(m.base, m.mine, m.theirs);
    if (!r.clashes) return finished(id, r.join(), false);
    return {ok: true, path: m.path, clashes: r.clashes, tooBig: mergePrompt(m.path, r.parts, 'theirs').length > MERGE_LIMIT};
  });
  ipcMain.handle('crewsync:quality-merge-ai', async (_e, id: string, them: string): Promise<MergeView> => {
    const m = merges.get(id);
    if (!m || !settings().mergeAi) return {ok: false, error: 'Merging with your AI is off'};
    const r = mergeText(m.base, m.mine, m.theirs);
    const prompt = mergePrompt(m.path, r.parts, String(them).slice(0, 60));
    if (prompt.length > MERGE_LIMIT) return {ok: false, error: 'This file is too long for the AI to merge'};
    const a = await askNoTools(prompt, o.env());
    if (!a.ok) return {ok: false, error: a.error, costUSD: a.costUSD};
    const lines = parseMergeAnswer(a.text!, r.clashes);
    if (!lines) return {ok: false, error: "Your AI's answer didn't cover every place, so nothing was merged. Try again.", costUSD: a.costUSD};
    if (merges.get(id) !== m) return {ok: false, error: 'That merge was closed', costUSD: a.costUSD};
    return finished(id, r.join(lines), true, a.costUSD);
  });
  ipcMain.handle('crewsync:quality-merge-save', (_e, id: string) => {
    const m = merges.get(id);
    const f = o.files();
    if (!f || m?.merged === undefined) return {ok: false, error: 'Nothing to save'};
    const r = f.saveMerge(id, m.merged, m.mine);
    if (r.ok) {
      merges.delete(id);
      if (/(^|\/)package\.json$/.test(m.path)) deps.rebase(m.path, m.theirs);
      look();
    }
    return r;
  });
  ipcMain.on('crewsync:quality-merge-close', (_e, id: string) => merges.delete(id));

  // ---- AI reviews ----
  ipcMain.handle('crewsync:quality-review', async (_e, from: string, name: string, task: string): Promise<ReviewResult> => {
    if (!settings().reviews) return {ok: false, error: 'Reviews are off'};
    const {files, patch, cut} = received.take(from);
    if (!files.length) return {ok: false, nothing: true};
    const a = await askNoTools(reviewPrompt(String(name).slice(0, 60), String(task), patch, cut), o.env());
    if (!settings().reviews) return {ok: false, error: 'Reviews were turned off', costUSD: a.costUSD};
    return a.ok ? {ok: true, files, cut, text: redactSecrets(a.text!).slice(0, 3000), costUSD: a.costUSD} : {ok: false, files, error: a.error, costUSD: a.costUSD};
  });

  // ---- bug snapshots ----
  let draft: SnapshotDraft | null = null;
  const waiting = new Map<string, (from: string, a: {ok: boolean; why?: string}) => void>();
  ipcMain.handle('crewsync:quality-snapshot-prepare', (_e, input: {error: string; steps: string; terminal: string; files: string[]}): SnapshotDraft => {
    draft = prepareSnapshot(project, input, p => rules.readShareable(p), secretValues(project, o.env()));
    return draft;
  });
  // Sends exactly the draft the person looked at; the files are not read again.
  ipcMain.handle('crewsync:quality-snapshot-send', (_e, id: string, to: string): Promise<{ok: boolean; why?: string}> => {
    if (!settings().snapshots || !draft || draft.id !== id) return Promise.resolve({ok: false, why: 'look at it again first'});
    const s: BugSnapshot = draft.snapshot;
    const sendId = randomUUID();
    return new Promise(resolve => {
      const done = (a: {ok: boolean; why?: string}) => {
        clearTimeout(late);
        waiting.delete(sendId);
        resolve(a);
      };
      const late = setTimeout(() => done({ok: false, why: "no answer from their laptop (it may be offline, or on an older CrewSync)"}), 20_000);
      waiting.set(sendId, (from, a) => from === to && done(a));
      for (const p of snapshotParts(sendId, s)) send(p, to);
    });
  });
  ipcMain.handle('crewsync:quality-snapshot-open', (_e, id: string) => {
    const s = box.open(String(id));
    tellWindow();
    return s;
  });
  ipcMain.handle('crewsync:quality-snapshot-remove', (_e, id: string) => {
    box.remove(String(id));
    tellWindow();
  });
  ipcMain.handle('crewsync:quality-snapshot-folder', (_e, id: string) => {
    const s = box.open(String(id));
    if (s && existsSync(s.folder) && !process.env.CREWSYNC_NO_OPEN) void shell.openPath(s.folder);
  });

  const quit = () => {
    clearInterval(timer);
    health.stop('Stopped: CrewSync closed.');
  };
  app.on('before-quit', quit);
  process.on('exit', quit);
}
