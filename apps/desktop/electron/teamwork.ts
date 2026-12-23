// Group 6 in the main process: which model the person's AI runs on, putting a shared prompt in the input
// box, answering a teammate's question, and what this laptop remembers (task costs, when you were last here).
import {ipcMain} from 'electron';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {IPty} from 'node-pty';
import {emptyCostLog, isModel, type CostLog, type ModelName, type TeamworkSettings} from '@crewsync/shared';
import {cleanSettings, isAsking, oneLine, resumeId} from './ai-text';
import {answerQuestion, expertPrompt} from './expert';

export type StartOptions = {model?: ModelName | null; resume?: string};
/** model: undefined leaves the AI on whatever it runs on, null means the person's usual model. */
export type FeedHow = {model?: ModelName | null; isFree?: boolean};
export type FeedResult = {ok: boolean; started?: boolean; error?: string; note?: string};
export type LocalData = {costs: CostLog; seen: Record<string, number>};

type Deps = {
  project: () => string;
  home: string;
  term: (id: string) => IPty | undefined;
  tails: Map<string, string>;
  shellIsIdle: (id: string) => boolean;
  claudeCommand: (prompt?: string, o?: StartOptions) => string;
  firstPrompt: (line: string) => string; // made safe for this laptop's shell (platform.ts)
  env: () => Record<string, string>;
  setTeamwork: (change: TeamworkSettings) => boolean;
};

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
export function teamworkMain(d: Deps) {
  /** The model each terminal's Claude was started with by CrewSync (null: the usual one). */
  const running = new Map<string, ModelName | null>();

  /** Claude has no per-session model command that leaves the person's default alone, so it is started again on the same chat. */
  async function restart(id: string, line: string, model: ModelName | null): Promise<boolean> {
    const term = d.term(id)!;
    d.tails.set(id, '');
    term.write('/exit');
    await wait(500);
    term.write('\r');
    for (let i = 0; i < 60 && !d.shellIsIdle(id); i++) await wait(250);
    if (!d.shellIsIdle(id)) return false;
    const resume = resumeId(d.tails.get(id) ?? '');
    running.set(id, model);
    term.write(d.claudeCommand(d.firstPrompt(line), {model, ...(resume ? {resume} : {})}) + '\r');
    return true;
  }

  async function feed(id: string, text: string, how: FeedHow = {}): Promise<FeedResult> {
    const term = d.term(id);
    if (!term) return {ok: false, error: 'Your terminal is not running'};
    const line = oneLine(text);
    // While the AI asks its person something, the Enter below would answer for them. Wait until they have.
    for (let i = 0; !d.shellIsIdle(id) && isAsking(d.tails.get(id) ?? ''); i++) {
      if (i > 600) return {ok: false, error: 'Your AI was waiting for your answer, so nothing was typed'};
      await wait(1000);
      if (!d.term(id)) return {ok: false, error: 'Your terminal is not running'};
    }
    if (d.shellIsIdle(id)) {
      running.set(id, how.model ?? null);
      // Windows PowerShell 5 splits a native program's argument at double quotes, so they become single ones.
      term.write(d.claudeCommand(d.firstPrompt(line), {model: how.model}) + '\r');
      return {ok: true, started: true};
    }
    let note: string | undefined;
    if (how.model !== undefined && how.model !== (running.get(id) ?? null)) {
      if (how.isFree && running.has(id) && !isAsking(d.tails.get(id) ?? '') && (await restart(id, line, how.model))) return {ok: true, started: true};
      note = 'Your AI was busy or could not be restarted, so this runs on the model it already uses.';
    }
    term.write(line);
    // A short pause so the AI's input box takes the text as typed, not as part of a paste with Enter.
    await wait(400);
    if (isAsking(d.tails.get(id) ?? '')) return {ok: false, error: 'Your AI just asked you something. Answer it, then press Enter to send the message'};
    term.write('\r');
    return {ok: true, started: false, note};
  }

  ipcMain.handle('crewsync:teamwork-set', (_e, change: TeamworkSettings) =>
    d.setTeamwork(cleanSettings(change)) ? {ok: true} : {ok: false, error: 'Not in a room'},
  );

  // Puts a prompt in the AI's input box and stops there: the person reads it and presses Enter.
  ipcMain.handle('crewsync:prompt-insert', (_e, id: string, text: string) => {
    const term = d.term(id);
    if (!term) return {ok: false, error: 'Your terminal is not running'};
    if (d.shellIsIdle(id) || !running.has(id)) return {ok: false, error: 'Start your AI from CrewSync first, then use the prompt'};
    if (isAsking(d.tails.get(id) ?? '')) return {ok: false, error: 'Your AI is asking you something. Answer that first.'};
    const line = oneLine(text);
    // As the first character, ! / # and @ mean something else to Claude Code than text.
    term.write(/^[!/#@&]/.test(line) ? ` ${line}` : line);
    return {ok: true};
  });

  ipcMain.handle(
    'crewsync:expert-answer',
    async (_e, q: {question: string; asker: string; me: string; room: string; model?: string; budget: number}) => {
      const usual = (process.env.CREWSYNC_AI_ARGS ?? '').match(/--model[ =](\S+)/)?.[1];
      return answerQuestion({
        project: d.project(),
        prompt: expertPrompt(q),
        model: isModel(q.model) ? q.model : usual,
        budget: Math.min(1, Math.max(0.05, Number(q.budget) || 0.5)),
        env: d.env(),
      });
    },
  );

  const dataFile = join(d.home, 'teamwork.json');
  const load = (): LocalData => {
    try {
      const x = JSON.parse(readFileSync(dataFile, 'utf8')) as Partial<LocalData>;
      return {costs: {...emptyCostLog, ...x.costs}, seen: x.seen ?? {}};
    } catch {
      return {costs: emptyCostLog, seen: {}};
    }
  };
  ipcMain.handle('crewsync:teamwork-data', load);
  ipcMain.on('crewsync:teamwork-save', (_e, change: Partial<LocalData>) => {
    const now = load();
    mkdirSync(d.home, {recursive: true});
    writeFileSync(dataFile, JSON.stringify({costs: change.costs ?? now.costs, seen: {...now.seen, ...change.seen}}));
  });

  return {feed, started: (id: string) => running.set(id, null)};
}
