// A demo of what Claude Code does inside CrewSync. It is a script with a few answers: no AI, no login, no
// connection. What it does in the room is real, though: it claims files, gets stopped by Ben's claim, changes
// the pretend project and marks tasks done, all through the same room rules the app uses.
import type {ClientMessage} from '@crewsync/shared';
import {act, ANA, BEN, benFinishes, state} from './room';
import {files, write} from './project';
import {testResult} from './terminal';
import {wait} from './wire';

const dim = (t: string) => `\x1b[2m${t}\x1b[22m`;
const bold = (t: string) => `\x1b[1m${t}\x1b[22m`;
const cyan = (t: string) => `\x1b[36m${t}\x1b[39m`;
const red = (t: string) => `\x1b[31m${t}\x1b[39m`;
const green = (t: string) => `\x1b[32m${t}\x1b[39m`;
const bare = (t: string) => t.replace(/\x1b\[[0-9;]*m/g, '');

const IDEAS = ['Round the trip total to the nearest 10', 'Make the headings green', 'What is Ben working on?', 'Run the tests'];
class Stopped extends Error {}

const ROUNDED = `/** What a whole trip costs, to the nearest 10 rupees. */
export function total(trip) {
  const sum = Object.values(trip.costs).reduce((sum, cost) => sum + cost, 0);
  return Math.round(sum / 10) * 10;
}
`;

export class DemoClaude {
  private input = '';
  private queue: string[] = [];
  private isWorking = false;
  private isStopped = false;
  private label = '';
  private footerLines = 0;
  private cursorLine = 0;
  private choice: {question: string; options: string[]; at: number; done: (n: number) => void} | null = null;
  private lastEsc = 0;
  private allowEdits = false;
  private isGone = false;

  constructor(private cols: number, private out: (text: string) => void, private onExit: () => void) {
    this.print(
      `\r\n${bold('Claude Code')} ${dim('demo')}\r\n${dim('A pretend session. No AI is running and nobody is signed in.')}\r\n\r\nTry one of these, or type its number:\r\n${IDEAS.map((t, i) => `  ${cyan(String(i + 1))}  ${t}`).join('\r\n')}\r\n`,
    );
    this.tell('idle');
  }

  resize(cols: number) {
    this.clear();
    this.cols = cols;
    this.draw();
  }
  stop() {
    this.isGone = true;
    this.isStopped = true;
  }

  // The input box stays under everything printed: take it away, print, draw it again.
  private clear() {
    if (this.footerLines) this.out(`\r${this.cursorLine ? `\x1b[${this.cursorLine}A` : ''}\x1b[J`);
    this.footerLines = 0;
    this.cursorLine = 0;
  }
  private draw() {
    if (this.isGone) return;
    const width = Math.max(20, this.cols - 1);
    const cut = (t: string) => (bare(t).length > width ? `${bare(t).slice(0, width - 1)}…` : t);
    const lines: string[] = [''];
    let cursor: number;
    if (this.choice) {
      lines.push(cut(bold(this.choice.question)));
      this.choice.options.forEach((o, i) => lines.push(cut(i === this.choice!.at ? cyan(`> ${i + 1}. ${o}`) : `  ${i + 1}. ${o}`)));
      lines.push(dim(cut('Arrows and Enter, or a number. Esc to stop')));
      cursor = lines.length - 1;
    } else {
      if (this.isWorking) lines.push(cut(`${cyan('*')} ${this.label} ${dim('(Esc to stop)')}`), '');
      lines.push(dim('─'.repeat(width)));
      const shown = this.input.length > width - 4 ? `…${this.input.slice(-(width - 5))}` : this.input;
      lines.push(`> ${shown}`);
      cursor = lines.length - 1;
      lines.push(dim('─'.repeat(width)), dim(cut('Enter to send, Ctrl+C twice to leave')));
    }
    const caret = this.choice ? '\x1b[?25l' : '\x1b[?25h';
    const up = lines.length - 1 - cursor;
    const column = this.choice ? 0 : bare(lines[cursor]!).length;
    this.out(`${caret}${lines.join('\r\n')}${up ? `\x1b[${up}A` : ''}\r${column ? `\x1b[${column}C` : ''}`);
    this.footerLines = lines.length;
    this.cursorLine = cursor;
  }
  private print(text: string) {
    this.clear();
    this.out(text);
    this.draw();
  }
  private redraw() {
    this.clear();
    this.draw();
  }

  write(input: string) {
    if (input === '\x03') {
      if (this.isWorking || this.choice) return this.interrupt();
      if (this.input) {
        this.input = '';
        return this.redraw();
      }
      if (Date.now() - this.lastEsc < 1500) return this.leave();
      this.lastEsc = Date.now();
      return this.print(`${dim('Press Ctrl+C again to leave')}\r\n`);
    }
    if (input === '\x1b') return this.interrupt();
    if (this.choice) {
      const c = this.choice;
      if (input === '\x1b[A' || input === '\x1b[B') {
        c.at = (c.at + (input === '\x1b[A' ? c.options.length - 1 : 1)) % c.options.length;
        return this.redraw();
      }
      const n = Number(input);
      if (input === '\r' || (n >= 1 && n <= c.options.length)) {
        this.choice = null;
        c.done(input === '\r' ? c.at : n - 1);
      }
      return;
    }
    const isPaste = input.startsWith('\x1b[200~');
    if (input.startsWith('\x1b') && !isPaste) return;
    const text = input.replace(/\x1b\[20[01]~/g, '');
    if (!isPaste && text.endsWith('\r')) {
      this.input += text.slice(0, -1).replace(/[\r\n]+/g, ' ');
      const asked = this.input.trim();
      this.input = '';
      if (!asked) return this.redraw();
      return this.ask(asked);
    }
    for (const c of text) {
      if (c === '\x7f' || c === '\b') this.input = this.input.slice(0, -1);
      else this.input += c === '\r' || c === '\n' ? ' ' : c >= ' ' ? c : '';
    }
    this.redraw();
  }

  private interrupt() {
    if (!this.isWorking && !this.choice) return;
    this.isStopped = true;
    const c = this.choice;
    this.choice = null;
    c?.done(-1);
    this.redraw();
  }
  private leave() {
    this.clear();
    this.out(`\x1b[?25h${dim('The demo has ended')}\r\n`);
    this.stop();
    this.onExit();
  }

  ask(text: string) {
    if (/^\/?(exit|quit)$/i.test(text)) return this.leave();
    this.print(`\r\n${dim('>')} ${text}\r\n`);
    if (this.isWorking) {
      this.queue.push(text);
      return this.print(`${dim('  I will do that next')}\r\n`);
    }
    void this.go(text);
  }

  private async go(text: string) {
    this.isWorking = true;
    this.isStopped = false;
    this.label = 'Thinking';
    this.tell('thinking');
    this.redraw();
    try {
      await this.pause(1100);
      await this.answer(IDEAS[Number(text) - 1] ?? text);
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
      if (this.isGone) return;
      const mine = state().claims.filter(c => c.owner === ANA).map(c => c.path);
      if (mine.length) act(ANA, {type: 'release', paths: mine});
      act(ANA, {type: 'set_task', task: null, files: []});
      this.print(`${red('  Stopped')}\r\n`);
    }
    this.isWorking = false;
    this.tell('idle');
    this.redraw();
    const next = this.queue.shift();
    if (next) void this.go(next);
  }

  private async pause(ms: number) {
    await wait(matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.min(ms, 200) : ms);
    if (this.isStopped) throw new Stopped();
  }
  private tell(status: 'thinking' | 'working' | 'waiting' | 'idle', detail?: string) {
    act(ANA, {type: 'ai_state', state: status, ...(detail ? {detail} : {})});
  }
  /** One paragraph, a line at a time, wrapped here so the input box under it stays in place. */
  private async say(text: string) {
    const width = Math.max(20, Math.min(this.cols - 3, 92));
    const lines: string[] = [];
    for (const word of text.split(' ')) {
      const last = lines.at(-1);
      if (last === undefined || last.length + word.length + 1 > width) lines.push(word);
      else lines[lines.length - 1] = `${last} ${word}`;
    }
    this.print('\r\n');
    for (const line of lines) {
      this.print(`${line}\r\n`);
      await this.pause(140);
    }
  }
  private async tool(name: string, what: string, result: string, ms = 700) {
    this.label = `${name} ${what}`;
    this.tell('working', this.label);
    this.redraw();
    await this.pause(ms);
    this.print(`\r\n${green('•')} ${bold(name)} ${what}\r\n${result.split('\r\n').map((l, i) => `  ${i ? ' ' : dim('└')} ${l}`).join('\r\n')}\r\n`);
  }
  private async pick(question: string, options: string[]) {
    this.tell('waiting', question);
    const n = await new Promise<number>(done => {
      this.choice = {question, options, at: 0, done};
      this.redraw();
    });
    if (n < 0 || this.isStopped) throw new Stopped();
    this.redraw();
    return n;
  }
  private async mayEdit(path: string) {
    if (this.allowEdits) return true;
    const n = await this.pick(`Make this change to ${path}?`, ['Yes', 'Yes, and do not ask again in this session', 'No']);
    if (n === 1) this.allowEdits = true;
    if (n === 2) await this.say('Okay, I left the file as it was.');
    return n < 2;
  }
  private claim(path: string, reason: string) {
    act(ANA, {type: 'claim', paths: [path], reason, minutes: 30});
    const holder = state().claims.find(c => c.path === path);
    return holder && holder.owner !== ANA ? holder : null;
  }
  private room = (msg: ClientMessage) => act(ANA, msg);

  private async answer(text: string) {
    if (/round|total|nearest|cost/i.test(text)) return this.round();
    if (/heading|style|css|colou?r|green|dark/i.test(text)) return this.style();
    if (/\bben\b|working on|who|crew|team/i.test(text)) return this.crew();
    if (/test/i.test(text)) {
      await this.tool('Run', 'npm test', testResult(), 1100);
      return this.say('That is every test in the project, run against the files as they are now.');
    }
    if (/^\/|help|what can/i.test(text)) return this.say(`This demo knows four things: ${IDEAS.map((t, i) => `${i + 1}. ${t}`).join('; ')}.`);
    await this.say(`I am only a script, so I can't do that one. In the real app this is your own Claude Code, with your own login, and it would. Here, try 1, 2, 3 or 4.`);
  }

  private async round() {
    const path = 'src/costs.mjs';
    const task = state().board?.find(t => t.title.startsWith('Round the trip total'));
    if ((files.get(path) ?? '').includes('/ 10) * 10')) return this.say('The total is already rounded to the nearest 10. Open the Browser tab to see it.');
    await this.say('I will check with the crew first, so nobody is in the same file.');
    if (task && task.status === 'todo') this.room({type: 'board_take', id: task.id});
    const holder = this.claim(path, 'Rounding the trip total');
    this.room({type: 'set_task', task: 'Round the trip total to the nearest 10', files: [path]});
    await this.tool('CrewSync', `claim ${path}`, holder ? red('Someone else has it') : 'It is yours for 30 minutes. Ben can see that');
    if (holder) return this.say('Someone has that file right now, so I will leave it alone.');
    await this.tool('Read', path, `${(files.get(path) ?? '').split('\n').length - 1} lines`);
    this.print(`\r\n${green('•')} ${bold('Edit')} ${path}\r\n${red('  - return Object.values(trip.costs).reduce(…);')}\r\n${green('  + const sum = Object.values(trip.costs).reduce(…);')}\r\n${green('  + return Math.round(sum / 10) * 10;')}\r\n`);
    if (await this.mayEdit(path)) {
      const now = files.get(path) ?? '';
      const from = now.indexOf('/** What a whole trip');
      const to = now.indexOf('\n}\n', from);
      if (from < 0 || to < 0) {
        await this.say('You changed this file yourself, and this script only knows the version it came with.');
      } else {
        write(path, now.slice(0, from) + ROUNDED + now.slice(to + 3), 'ai');
        write('test/costs.test.mjs', `${files.get('test/costs.test.mjs') ?? ''}test('rounds the total to the nearest 10', () => {\n  assert.equal(total({costs: {stay: 604}}), 600);\n  assert.equal(total({costs: {stay: 605}}), 610);\n});\n`, 'ai');
        this.room({type: 'activity', text: 'changed src/costs.mjs and test/costs.test.mjs', ai: true});
        await this.tool('Run', 'npm test', testResult(), 1100);
        this.room({type: 'add_note', kind: 'decision', text: 'Trip totals are rounded to the nearest 10 rupees'});
        if (task) this.room({type: 'board_done', id: task.id, result: 'The total is rounded to the nearest 10, with a test for it'});
        await this.tool('CrewSync', 'give the file back', 'Task done, and a note for Ben about the rounding');
        await this.say('Done. Goa is now Rs 14,080. Open the Browser tab to see it, or the Board to see the task finished.');
      }
    }
    this.room({type: 'release', paths: [path]});
    this.room({type: 'set_task', task: null, files: []});
  }

  private async style() {
    const path = 'public/style.css';
    await this.say('Let me see if the stylesheet is free.');
    const holder = this.claim(path, 'Green headings');
    if (holder) {
      const minutes = Math.max(1, Math.round((holder.expiresAt - Date.now()) / 60_000));
      await this.tool('CrewSync', `claim ${path}`, `${red('Ben has this file')} for ${holder.reason.toLowerCase()}, up to ${minutes} more minutes`);
      const n = await this.pick('Ben has style.css. What now?', ['Ask Ben to tell us when it is free', 'Leave it']);
      if (n === 1) return this.say('Okay. I did not touch the file.');
      this.room({type: 'chat', text: 'Can you tell us when style.css is free? We want green headings', ai: true});
      void benFinishes(4000);
      this.label = 'Waiting for Ben to finish with style.css';
      this.tell('waiting', this.label);
      this.redraw();
      while (state().claims.some(c => c.path === path && c.owner === BEN)) await this.pause(400);
      const again = this.claim(path, 'Green headings');
      if (again) return this.say('Someone else took it first, so I will leave it alone.');
      await this.tool('CrewSync', `claim ${path}`, 'Ben is done. It is yours for 30 minutes');
    } else {
      await this.tool('CrewSync', `claim ${path}`, 'It is yours for 30 minutes. Ben can see that');
    }
    const now = files.get(path) ?? '';
    if (/^h1 \{[^}]*color: #0b6b57/m.test(now)) {
      this.room({type: 'release', paths: [path]});
      return this.say('The headings are already green.');
    }
    this.print(`\r\n${green('•')} ${bold('Edit')} ${path}\r\n${green('  + h1, h2 { color: #0b6b57; }')}\r\n`);
    if (await this.mayEdit(path)) {
      write(path, now.replace(/^h1 \{ /m, 'h1 { color: #0b6b57; ').replace(/^article h2 \{ /m, 'article h2 { color: #0b6b57; '), 'ai');
      this.room({type: 'activity', text: 'changed public/style.css', ai: true});
      await this.say('Done, on top of what Ben did. Neither of you overwrote the other. Open the Browser tab to see it.');
    }
    this.room({type: 'release', paths: [path]});
  }

  private async crew() {
    const room = state();
    await this.tool('CrewSync', 'who is here', room.members.filter(m => !m.hasLeft).map(m => `${m.name}: ${m.online ? (m.task ?? 'here, nothing right now') : 'away'}`).join('\r\n'));
    const theirs = room.claims.filter(c => c.owner === BEN).map(c => c.path);
    const ben = room.members.find(m => m.id === BEN);
    await this.say(!ben || ben.hasLeft ? 'Ben is not in the room any more.' : theirs.length ? `Ben is on "${ben.task ?? 'something'}" and has ${theirs.join(' and ')}, so I will stay out of there.` : 'Ben has no files claimed right now.');
  }
}
