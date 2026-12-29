// The pretend terminals: a tiny shell that knows a few commands, and the demo AI once it is started.
import {act, ANA} from './room';
import {APP_URL, DIR, files, uncommitted} from './project';
import {DemoClaude} from './claude';
import {signal, wait} from './wire';

export const data = signal<[id: string, data: string]>();
export const exited = signal<[id: string, code: number]>();
export const serverUrl = signal<[terminal: string, url: string]>();
/** The app started with the button in the header or the Browser tab. */
export const previewUrl = signal<[url: string]>();
export const serverChanged = signal<[isUp: boolean]>();

const PROMPT = `PS ${DIR}> `;
const dim = (t: string) => `\x1b[2m${t}\x1b[22m`;
const green = (t: string) => `\x1b[32m${t}\x1b[39m`;

export let isServerUp = false;
export const setServer = (on: boolean) => {
  isServerUp = on;
  serverChanged.emit(on);
};

export class PretendTerminal {
  claude: DemoClaude | null = null;
  private line = '';
  private past: string[] = [];
  private at = 0;
  private isBusy = false;
  private isServer = false;

  constructor(readonly id: string, public cols: number) {
    setTimeout(() => this.say(`${dim('A pretend terminal. Type help to see what it knows.')}\r\n\r\n${PROMPT}`), 150);
  }
  say = (text: string) => data.emit(this.id, text);
  end() {
    this.claude?.stop();
    if (this.isServer) this.stopServer();
  }
  get isIdle() {
    return !this.claude && !this.isBusy && !this.isServer;
  }

  resize(cols: number) {
    this.cols = cols;
    this.claude?.resize(cols);
  }

  write(input: string) {
    if (this.claude) return this.claude.write(input);
    if (input === '\x03') {
      const wasServer = this.isServer;
      if (wasServer) this.stopServer();
      this.line = '';
      return this.say(`^C\r\n${PROMPT}`);
    }
    if (this.isBusy || this.isServer) return;
    if (input === '\x1b[A' || input === '\x1b[B') {
      this.at = Math.max(0, Math.min(this.past.length, this.at + (input === '\x1b[A' ? -1 : 1)));
      return this.replace(this.past[this.at] ?? '');
    }
    if (input.startsWith('\x1b') && !input.startsWith('\x1b[200~')) return;
    for (const c of input.replace(/\x1b\[20[01]~/g, '')) {
      if (c === '\r' || c === '\n') {
        this.say('\r\n');
        const line = this.line.trim();
        this.line = '';
        void this.run(line);
        return;
      }
      if (c === '\x7f' || c === '\b') {
        if (this.line) this.say('\b \b');
        this.line = this.line.slice(0, -1);
      } else if (c >= ' ') {
        this.line += c;
        this.say(c);
      }
    }
  }
  private replace(line: string) {
    this.say(`\r\x1b[K${PROMPT}${line}`);
    this.line = line;
  }

  async run(line: string) {
    if (line) this.at = this.past.push(line);
    this.isBusy = true;
    await this.command(line);
    this.isBusy = false;
    if (!this.claude && !this.isServer) this.say(PROMPT);
  }
  /** Something else presses the keys, like the Start button. */
  async type(line: string) {
    this.say(line + '\r\n');
    await this.run(line);
  }

  private async command(line: string) {
    const [name = '', ...rest] = line.split(/\s+/);
    if (!line) return;
    if (name === 'help') {
      return this.say(['claude          start the demo of Claude Code', 'npm run dev     start the trip planner', 'npm test        run its tests', 'dir             list the files', 'type <file>     show a file', 'git status      what is not committed', 'cls             clear the screen', ''].join('\r\n'));
    }
    if (name === 'cls' || name === 'clear') return this.say('\x1b[2J\x1b[3J\x1b[H');
    if (name === 'dir' || name === 'ls') return this.say([...files.keys()].sort().join('\r\n') + '\r\n');
    if (name === 'type' || name === 'cat') {
      const text = files.get(rest.join(' ').replaceAll('\\', '/'));
      return this.say(text === undefined ? 'There is no file with that name\r\n' : text.replaceAll('\n', '\r\n'));
    }
    if (line.startsWith('git status')) {
      const changed = uncommitted();
      return this.say(`On branch main\r\n${changed.length ? changed.map(p => `  \x1b[31mmodified: ${p}\x1b[39m`).join('\r\n') : 'Nothing to commit, everything is saved in git'}\r\n`);
    }
    if (line === 'npm test' || line === 'node --test') {
      await wait(500);
      return this.say(testResult() + '\r\n');
    }
    if (line === 'npm run dev' || line === 'node server.mjs') return this.startServer();
    if (name === 'claude') {
      this.claude = new DemoClaude(this.cols, this.say, () => {
        this.claude = null;
        act(ANA, {type: 'ai_state', state: 'off'});
        this.say(PROMPT);
      });
      return;
    }
    this.say(`${name} isn't in this preview. Type help to see what is\r\n`);
  }

  async startServer() {
    this.say(`\r\n> trip-planner@1.0.0 dev\r\n> node server.mjs\r\n\r\n`);
    this.isServer = true;
    await wait(500);
    this.say(`Trip planner: \x1b[36m${APP_URL}\x1b[39m\r\n`);
    setServer(true);
    if (this.id === 'preview') previewUrl.emit(APP_URL);
    else serverUrl.emit(this.id, APP_URL);
  }
  stopServer() {
    this.isServer = false;
    setServer(false);
  }
}

/** The tests, really worked out from the files as they are now. */
export function testResult(): string {
  const source = (files.get('src/costs.mjs') ?? '').replace(/^export /gm, '');
  const tests = files.get('test/costs.test.mjs') ?? '';
  const lines: string[] = [];
  let failed = 0;
  try {
    const run = new Function('test', 'assert', `${source}\n${tests.replace(/^import .*$/gm, '')}`);
    run(
      (name: string, body: () => void) => {
        try {
          body();
          lines.push(`${green('✔')} ${name}`);
        } catch (e) {
          failed++;
          lines.push(`\x1b[31m✖ ${name}\x1b[39m ${dim(e instanceof Error ? e.message : String(e))}`);
        }
      },
      {
        equal(a: unknown, b: unknown) {
          if (a !== b) throw new Error(`${String(a)} is not ${String(b)}`);
        },
      },
    );
  } catch (e) {
    return `\x1b[31mThe tests could not run: ${e instanceof Error ? e.message : String(e)}\x1b[39m`;
  }
  return [...lines, dim(`${lines.length - failed} passed, ${failed} failed`)].join('\r\n');
}

const terminals = new Map<string, PretendTerminal>();
export const pty = {
  get: (id: string) => terminals.get(id),
  spawn(id: string, cols: number) {
    if (!terminals.has(id)) terminals.set(id, new PretendTerminal(id, cols));
  },
  kill(id: string) {
    terminals.get(id)?.end();
    terminals.delete(id);
  },
};
