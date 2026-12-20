// CrewSync desktop: Electron main process. Owns real terminals (node-pty)
// and reads the project's room settings; the window only draws.
import {app, BrowserWindow, ipcMain, nativeTheme, screen} from 'electron';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {FileSync} from './files';
import type {PeerPayload} from '@crewsync/shared';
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

// ---- identity and room settings (all local files; the relay only gets what each call needs) ----

const identityFile = () => join(crewsyncHome, 'identity.json');
const roomFile = () => join(projectDir, '.crewsync', 'room.json');
const DEFAULT_RELAY = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8787';

type RoomSettings = {relay: string; roomId: string; sharing: boolean; files?: boolean};

function writeRoom(room: RoomSettings) {
  mkdirSync(join(projectDir, '.crewsync'), {recursive: true});
  writeFileSync(roomFile(), JSON.stringify(room, null, 2));
  syncFiles();
}

// ---- file sharing (milestone 7): on only when the room settings say files: true ----

let fileSync: FileSync | null = null;
function syncFiles() {
  const room = readJson<RoomSettings>(roomFile());
  const want = !!room && room.sharing !== false && room.files === true;
  if (want && !fileSync) {
    fileSync = new FileSync(
      projectDir,
      (payload, to) => win?.webContents.send('crewsync:files-send', payload, to),
      () => win?.webContents.send('crewsync:files-changed'),
      text => win?.webContents.send('crewsync:files-activity', text),
    );
  }
  if (want) fileSync!.start();
  else fileSync?.stop();
}

async function relayCall(relay: string, path: string, body: unknown) {
  const res = await fetch(relay.replace(/\/+$/, '') + path, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!res) return {ok: false, error: `Can't reach the relay at ${relay}`};
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return res.ok ? {ok: true, data} : {ok: false, error: String(data.error ?? `The relay said ${res.status}`)};
}

ipcMain.handle('crewsync:identity-set', (_e, name: string) => {
  const clean = String(name).trim().slice(0, 60);
  if (!clean) return {ok: false, error: 'Type a name'};
  const current = readJson<{id: string; name: string; agent: string}>(identityFile());
  mkdirSync(crewsyncHome, {recursive: true});
  writeFileSync(identityFile(), JSON.stringify({id: current?.id ?? randomUUID(), name: clean, agent: current?.agent ?? 'claude-code'}, null, 2));
  return {ok: true};
});

ipcMain.handle('crewsync:room-create', async (_e, relay: string) => {
  const r = await relayCall(relay || DEFAULT_RELAY, '/rooms', {});
  if (!r.ok) return r;
  writeRoom({relay: relay || DEFAULT_RELAY, roomId: String(r.data!.roomId), sharing: true});
  return {ok: true};
});

ipcMain.handle('crewsync:room-join', async (_e, relay: string, code: string) => {
  const me = readJson<{id: string}>(identityFile());
  if (!me) return {ok: false, error: 'Set your name first'};
  const r = await relayCall(relay || DEFAULT_RELAY, `/invites/${encodeURIComponent(code.trim())}/redeem`, {memberId: me.id});
  if (!r.ok) return r;
  writeRoom({relay: relay || DEFAULT_RELAY, roomId: String(r.data!.roomId), sharing: true});
  return {ok: true};
});

ipcMain.handle('crewsync:room-invite', async () => {
  const room = readJson<{relay: string; roomId: string}>(roomFile());
  const me = readJson<{id: string}>(identityFile());
  if (!room || !me) return {ok: false, error: 'Not in a room'};
  return relayCall(room.relay, `/rooms/${room.roomId}/invite`, {memberId: me.id});
});

// Leaving: the window has already told the relay; removing the settings stops the AI side
// (MCP server and hooks read this file) at once.
ipcMain.handle('crewsync:room-leave', () => {
  rmSync(roomFile(), {force: true});
  syncFiles();
  rmSync(join(projectDir, '.crewsync', 'claude-mcp.json'), {force: true});
  return {ok: true};
});

ipcMain.handle('crewsync:set-sharing', (_e, on: boolean) => {
  const room = readJson<{relay: string; roomId: string; sharing?: boolean}>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, sharing: !!on});
  return {ok: true};
});

ipcMain.handle('crewsync:files-enable', (_e, on: boolean) => {
  const room = readJson<RoomSettings>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, files: !!on});
  if (on) fileSync?.connected();
  return {ok: true};
});
const filesOff = {enabled: false, auto: false, shared: 0, inbox: [], heldBack: [], restorePoints: []};
ipcMain.handle('crewsync:files-view', () => fileSync?.view() ?? filesOff);
ipcMain.handle('crewsync:files-auto', (_e, on: boolean) => fileSync?.setAuto(!!on));
ipcMain.handle('crewsync:files-bring-in', (_e, ids: string[]) => fileSync?.bringIn(ids) ?? 0);
ipcMain.handle('crewsync:files-keep-mine', (_e, id: string) => fileSync?.keepMine(id));
ipcMain.handle('crewsync:files-go-back', (_e, id: string) => fileSync?.goBack(id) ?? false);
ipcMain.on('crewsync:files-peer', (_e, from: string, payload: PeerPayload) => fileSync?.onPeer(from, payload));
ipcMain.on('crewsync:files-connected', () => fileSync?.connected());

ipcMain.handle('crewsync:config', () => ({
  projectDir,
  room: readJson<{relay: string; roomId: string; sharing?: boolean}>(join(projectDir, '.crewsync', 'room.json')),
  identity: readJson<{id: string; name: string; agent: string}>(join(crewsyncHome, 'identity.json')),
  versions: {electron: process.versions.electron, node: process.versions.node},
  defaultRelay: DEFAULT_RELAY,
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

app.whenReady().then(() => {
  createWindow();
  syncFiles();
});
app.on('window-all-closed', () => {
  for (const t of terminals.values()) t.kill();
  app.quit();
});
