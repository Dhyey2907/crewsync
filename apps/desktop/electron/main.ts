// CrewSync desktop: Electron main process. Owns real terminals (node-pty)
// and reads the project's room settings; the window only draws.
import {app, BrowserWindow, ipcMain, nativeTheme, screen} from 'electron';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import type {IPty} from 'node-pty';

// Node-pty is loaded lazily so a missing native add-on shows an error in the
// window instead of stopping the app.
let ptyModule: typeof import('node-pty') | null = null;
function pty() {
  ptyModule ??= require('node-pty') as typeof import('node-pty');
  return ptyModule;
}

const projectDir = resolve(process.env.CREWSYNC_PROJECT ?? process.cwd());
const crewsyncHome = resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));

function readJson<T>(file: string): T | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null;
  } catch {
    return null;
  }
}

const terminals = new Map<string, IPty>();

/**
 * The environment for terminals: this app's environment, minus the markers a Claude Code
 * session puts on its child processes (present when CrewSync itself was opened from one),
 * so the AI started here behaves like one started from a normal terminal.
 */
function terminalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID|CLAUDE_AGENT_SDK|CLAUDE_EFFORT|CLAUDE_PREVIEW_)/.test(k)) continue;
    env[k] = v;
  }
  env.CREWSYNC_HOME = crewsyncHome;
  return env;
}

// Where the CrewSync parts live. During development the app runs from the repo.
const repoRoot = resolve(__dirname, '..', '..', '..');
const pluginDir = join(repoRoot, 'packages', 'claude-plugin');
const mcpCli = join(repoRoot, 'packages', 'mcp', 'src', 'cli.ts');
const tsxCli = join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');

const CREWSYNC_TOOLS = ['room_status', 'set_task', 'add_note', 'read_notes', 'claim_files', 'release_files']
  .map(t => `mcp__crewsync__${t}`)
  .join(',');

const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Writes the MCP config Claude Code needs to reach this room, and returns the command that starts Claude. */
function claudeCommand(): string {
  const dir = join(projectDir, '.crewsync');
  mkdirSync(dir, {recursive: true});
  const mcpFile = join(dir, 'claude-mcp.json');
  writeFileSync(
    mcpFile,
    JSON.stringify(
      {mcpServers: {crewsync: {command: process.execPath.endsWith('electron.exe') ? 'node' : process.execPath, args: [tsxCli, mcpCli], env: {CREWSYNC_HOME: crewsyncHome, CREWSYNC_PROJECT: projectDir}}}},
      null,
      2,
    ),
  );
  const extra = process.env.CREWSYNC_AI_ARGS ? ` ${process.env.CREWSYNC_AI_ARGS}` : '';
  return `claude --plugin-dir ${psQuote(pluginDir)} --mcp-config ${psQuote(mcpFile)} --allowedTools ${psQuote(CREWSYNC_TOOLS)}${extra}`;
}
let win: BrowserWindow | null = null;

function createWindow() {
  // The app is dark-only for now; light mode is not designed yet.
  nativeTheme.themeSource = 'dark';
  // Test windows go on screen 1 (the primary display).
  const primary = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    x: primary.x + 60,
    y: primary.y + 40,
    width: Math.min(1440, primary.width - 120),
    height: Math.min(900, primary.height - 80),
    minWidth: 900,
    minHeight: 560,
    title: 'CrewSync',
    backgroundColor: '#161618',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '..', 'dist', 'index.html'));
  // Self-test: save a picture of the window, then quit.
  const shot = process.env.CREWSYNC_SCREENSHOT;
  if (shot) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const img = await win!.webContents.capturePage();
        writeFileSync(shot, img.toPNG());
        app.quit();
      }, Number(process.env.CREWSYNC_SCREENSHOT_DELAY ?? 7000));
    });
  }
  win.on('closed', () => {
    win = null;
  });
}

ipcMain.handle('crewsync:config', () => ({
  projectDir,
  room: readJson<{relay: string; roomId: string; sharing?: boolean}>(join(projectDir, '.crewsync', 'room.json')),
  identity: readJson<{id: string; name: string; agent: string}>(join(crewsyncHome, 'identity.json')),
  versions: {electron: process.versions.electron, node: process.versions.node},
}));

ipcMain.handle('crewsync:pty-spawn', (_e, id: string, cols: number, rows: number) => {
  if (terminals.has(id)) return {ok: true};
  try {
    const shell = process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || 'bash';
    const args = process.platform === 'win32' ? ['-NoLogo'] : [];
    const term = pty().spawn(shell, args, {name: 'xterm-256color', cols, rows, cwd: projectDir, env: terminalEnv()});
    terminals.set(id, term);
    term.onData(data => win?.webContents.send('crewsync:pty-data', id, data));
    // Self-test: type a command into the first terminal so a screenshot can prove it ran.
    if (process.env.CREWSYNC_SELFTEST && terminals.size === 1) {
      setTimeout(() => term.write('Write-Output ("crewsync terminal ok: " + (6*7))\r'), 2500);
    }
    term.onExit(({exitCode}) => {
      terminals.delete(id);
      win?.webContents.send('crewsync:pty-exit', id, exitCode);
    });
    return {ok: true, shell};
  } catch (err) {
    return {ok: false, error: String(err)};
  }
});

// Start the person's AI inside their own terminal, connected to the room.
ipcMain.handle('crewsync:ai-start', (_e, id: string, agent: string) => {
  const term = terminals.get(id);
  if (!term) return {ok: false, error: 'The terminal is not running'};
  if (agent !== 'claude-code') return {ok: false, error: `${agent} arrives in milestone 8`};
  const cmd = claudeCommand();
  term.write(cmd + '\r');
  return {ok: true, command: cmd};
});

ipcMain.on('crewsync:pty-write', (_e, id: string, data: string) => terminals.get(id)?.write(data));
ipcMain.on('crewsync:pty-resize', (_e, id: string, cols: number, rows: number) => {
  if (cols > 0 && rows > 0) terminals.get(id)?.resize(cols, rows);
});
ipcMain.on('crewsync:pty-kill', (_e, id: string) => {
  terminals.get(id)?.kill();
  terminals.delete(id);
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  for (const t of terminals.values()) t.kill();
  app.quit();
});
