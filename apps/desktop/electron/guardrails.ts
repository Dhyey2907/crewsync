// Room rules, project brain, protected folders, undo and the time machine in the main process: this person's
// switches (in .crewsync/room.json, where the hooks read them too) and the files each feature keeps.
import {ipcMain} from 'electron';
import {rmSync} from 'node:fs';
import {join} from 'node:path';
import type {Member, Note, PeerPayload} from '@crewsync/shared';
import {Brain} from './brain';
import type {FileSync} from './files';
import {TimeMachine} from './time';
import {Undo} from './undo';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

/** Optional keys in room.json. Missing means the default below. */
export type GuardrailSettings = {
  followRules?: boolean;
  rulesSeen?: number;
  guardProtected?: boolean;
  brain?: boolean;
  brainFile?: boolean;
  undo?: boolean;
  timeMachine?: boolean;
};
const DEFAULTS: Required<GuardrailSettings> = {followRules: true, rulesSeen: 0, guardProtected: true, brain: true, brainFile: false, undo: true, timeMachine: true};

type Room = GuardrailSettings & {sharing?: boolean};

export type GuardrailHost<R extends Room> = {
  projectDir: () => string;
  readRoom: () => R | null;
  writeRoom: (room: R) => void;
  /** The file-sharing engine, made if needed but not switched on. */
  files: () => FileSync;
  syncFiles: () => void;
  /** To the window. */
  tell: (channel: string, ...args: unknown[]) => void;
};

export function setupGuardrails<R extends Room>(host: GuardrailHost<R>) {
  let made: {project: string; brain: Brain; undo: Undo; time: TimeMachine} | null = null;
  const changed = () => host.tell('crewsync:guard-changed');
  /** The parts for this project, made when first needed (the project is known only once the app is ready). */
  const parts = () => {
    const project = host.projectDir();
    if (made?.project !== project) {
      made?.time.stop();
      made = {
        project,
        brain: new Brain(project),
        undo: new Undo(project, host.files, files => host.files().withdraw(files)),
        time: new TimeMachine(project, host.files, host.syncFiles, changed),
      };
    }
    return made!;
  };
  const settings = (): Required<GuardrailSettings> => {
    const r = host.readRoom();
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, r?.[k as keyof GuardrailSettings] ?? v])) as Required<GuardrailSettings>;
  };

  let last: {notes: Note[]; members: Member[]} | null = null;
  const updateBrain = () => {
    if (last && host.readRoom()) parts().brain.update(last.notes, last.members, settings());
  };

  /** Called whenever the room settings may have changed. */
  const sync = () => {
    const {time, undo} = parts();
    // While the project is rewound the machine stays reachable, also when it was switched off meanwhile.
    if (host.readRoom() && settings().timeMachine) time.start();
    else time.stop();
    if (host.readRoom()) {
      try {
        undo.prune();
      } catch {
        // tidying can wait
      }
    }
  };

  ipcMain.handle('crewsync:guard-settings', () => settings());
  ipcMain.handle('crewsync:guard-set', (_e, change: Record<string, unknown>) => {
    const room = host.readRoom();
    if (!room) return false;
    const next: Record<string, unknown> = {...room};
    for (const [k, v] of Object.entries(DEFAULTS)) if (typeof change[k] === typeof v) next[k] = change[k];
    host.writeRoom(next as R);
    updateBrain();
    changed();
    return true;
  });
  // The window has the room; the brain file is kept from what it hears.
  ipcMain.on('crewsync:guard-room', (_e, notes: Note[], members: Member[]) => {
    last = {notes, members};
    updateBrain();
  });
  ipcMain.handle('crewsync:guard-brain', () => ({text: parts().brain.text(), blocked: parts().brain.blocked()}));

  const act = <T>(work: () => T): T | {ok: false; done: 0; since: []; error: string} => {
    if (parts().time.away()) return {ok: false, done: 0, since: [], error: 'Come back to now first: the project is rewound.'};
    const r = work();
    changed();
    return r;
  };
  const say = (text: string) => host.tell('crewsync:files-activity', text);
  ipcMain.handle('crewsync:undo-list', () => ({turns: parts().undo.list(), leftovers: parts().undo.leftovers()}));
  ipcMain.handle('crewsync:undo-turn', (_e, id: string, mode: 'ask' | 'rest' | 'all') =>
    act(() => {
      const r = parts().undo.undoTurn(id, mode === 'rest' || mode === 'all' ? mode : 'ask');
      if (r.ok) say(`undid what their AI did (${r.done} file${r.done > 1 ? 's' : ''})`);
      return r;
    }),
  );
  ipcMain.handle('crewsync:undo-put-back', (_e, id: string) =>
    act(() => {
      const r = parts().undo.putBack(id);
      if (r.ok) say(`put their AI's change back (${r.done} file${r.done > 1 ? 's' : ''})`);
      return r;
    }),
  );
  // A teammate asked for one change to be undone. The relay's log line says how it ended.
  ipcMain.handle('crewsync:undo-for', (_e, path: string, at: number, mode: 'ask' | 'all') =>
    act(() => {
      const id = parts().undo.find(path, at);
      return id ? parts().undo.undoOne(id, path, mode === 'all' ? 'all' : 'ask') : {ok: false, done: 0, since: [], error: `CrewSync has no earlier copy of ${path} on this laptop.`};
    }),
  );
  ipcMain.handle('crewsync:undo-leftover', (_e, path: string, remove: boolean) =>
    act(() => {
      parts().undo.answerLeftover(path, remove === true);
      return {ok: true, done: 1, since: []};
    }),
  );
  ipcMain.on('crewsync:files-peer', (_e, from: string, payload: PeerPayload) => {
    if (payload?.kind !== 'withdrawn' || !host.files().enabled) return;
    parts().undo.withdrawn(from, payload.files);
    changed();
  });

  ipcMain.handle('crewsync:time-view', () => parts().time.view());
  ipcMain.handle('crewsync:time-go', async (_e, moment: number) => (settings().timeMachine && Number.isFinite(moment) ? parts().time.goTo(moment) : {ok: false, error: 'The time machine is off.'}));
  ipcMain.handle('crewsync:time-back', async (_e, keep: boolean) => parts().time.comeBack(keep === true));
  ipcMain.handle('crewsync:time-clear', () => parts().time.clear());

  return {
    sync,
    away: () => !!parts().time.away(),
    /** Before the room is left: come back to now, and take our own files out of the project. */
    leave: async () => {
      const p = parts();
      if (p.time.away()) await p.time.comeBack();
      p.time.stop();
      p.brain.remove();
      last = null;
      rmSync(join(privateDir(p.project), 'guardrails.json'), {force: true});
    },
  };
}
