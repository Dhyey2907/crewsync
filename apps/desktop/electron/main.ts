// CrewSync desktop: Electron main process. Owns real terminals (node-pty)
// and reads the project's room settings; the window only draws.
import {suggestedFolder} from './project-folders';
import {setUpProjects, writeRoomInto} from './project-ipc';
import {app, BrowserWindow, dialog, ipcMain, safeStorage, screen, shell} from 'electron';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import ignore from 'ignore';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {FileSync} from './files';
import {answers, devScripts, freePort, isSameServer, portUser, saysTaken, scriptToRun, serversOf, withPort, type Server, type ServerCard} from './dev-server';
import {projectsIn} from './project-folders';
import {checkSetup, reach} from './doctor';
import {parseSummary, Speech, SUMMARY_PROMPT} from './speech';
import {privateFolder} from './private-folder';
import {detectAgents, removeGeminiSettings, writeGeminiSettings} from './agents';
import {inviteLink, parseAppLink, parsePlan, planPrompt, type PeerPayload, type TeamworkSettings} from '@crewsync/shared';
import {teamworkMain, type FeedHow, type StartOptions} from './teamwork';
import {isAsking, withModel} from './ai-text';
import {coverProjectSecrets, holdsProjectSecret} from '../../../packages/mcp/src/env-file';
import {memberKey} from '../../../packages/mcp/src/member-key';
import {Updates} from './updates';
import {registerPhones} from './phones';
import {registerBridge, systemVault} from './bridge';
import {codesignInfo, firstPrompt, isIdle, npmTool, pickShell, quote, selfTestLine, shellPath, typedLine, whyNoUpdates, withEnv} from './platform';
import {CrewBrowser} from './browser';
import {setUpAppShare} from './app-share-window';
import {setUpPictures} from './pictures-window';
import {Activity} from './awake';
import {askNoTools} from './quality/ai';
import {cleanRewrite, clearerPrompt} from './clearer';
import {setUpCare} from './care-ipc';
import {setUpChatFiles} from './chat-files-window';
import {crewFolder, privatePath, settleProject} from './private-folder';
import {setUpCalls} from './calls';
import {setUpExtras} from './extras-ipc';
import {AppErrors} from './app-errors';
import {limitSettings, setUpMore} from './more-ipc';
import {claudeProgram, pathWithClaude} from './programs';
import {startAhead} from './ahead';
import {parseSplit, splitPrompt} from './split';
import {freshStart} from './fresh';
import {registerGit} from './git-ipc';
import {setupGuardrails, type GuardrailSettings} from './guardrails';
import {startQuality} from './quality';
import {LaptopSettingsFile} from './laptop-settings';
import {followPower} from './low-power';
import {windowColor} from './look';
import {Crew} from './crew';
import {startHere, takeHandedOver} from './start';
import {homedir} from 'node:os';
import {basename, dirname, join, relative, resolve, sep} from 'node:path';
import type {IPty} from 'node-pty';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

// Node-pty is loaded lazily so a missing native add-on shows an error in the
// window instead of stopping the app.
let ptyModule: typeof import('node-pty') | null = null;
function pty() {
  ptyModule ??= require('node-pty') as typeof import('node-pty');
  return ptyModule;
}

// The project folder: set by CREWSYNC_PROJECT, the folder the app was started in during development,
// or (installed app) the last project opened, else a CrewSync folder in the person's home folder.
// Nothing is asked at start; "Open another project" in the window switches folders.
let projectDir = resolve(process.env.CREWSYNC_PROJECT ?? process.cwd());
const crewsyncHome = resolve(process.env.CREWSYNC_HOME ?? join(homedir(), '.crewsync'));

const laptop = new LaptopSettingsFile(crewsyncHome);
const lastProjectFile = () => join(crewsyncHome, 'last-project.json');

function rememberProject(dir: string) {
  mkdirSync(crewsyncHome, {recursive: true});
  writeFileSync(lastProjectFile(), JSON.stringify({dir}));
}

const FIRST_PROJECT = 'My first project';
const handed = takeHandedOver();
function pickStartProject() {
  if (handed.dir) {
    projectDir = handed.dir;
    return rememberProject(projectDir);
  }
  if (process.env.CREWSYNC_PROJECT || !app.isPackaged) return;
  // One folder for all projects, there from the first start. The person can choose another one.
  if (!laptop.get().projectsFolder) {
    const folder = suggestedFolder(homedir());
    mkdirSync(folder, {recursive: true});
    laptop.set({projectsFolder: folder});
  }
  const last = readJson<{dir: string}>(lastProjectFile())?.dir;
  if (last && existsSync(last)) {
    projectDir = last;
    return;
  }
  // Nothing opened before: start in a first project there.
  projectDir = join(laptop.get().projectsFolder!, FIRST_PROJECT);
  mkdirSync(projectDir, {recursive: true});
  rememberProject(projectDir);
}

// Switching project without having several open: remember the folder and start CrewSync again in it
// (terminals, file sharing and the room all belong to one folder, so a clean restart is the safe way).
function restartIn(dir: string) {
  rememberProject(dir);
  // The installed app is told the folder once; a run that was given its folder needs it handed on.
  if (process.env.CREWSYNC_PROJECT || !app.isPackaged) process.env.CREWSYNC_PROJECT = dir;
  else process.env.CREWSYNC_OPEN_PROJECT = dir;
  for (const t of terminals.values()) t.kill();
  // An invite link that was waiting for an answer comes along to the new folder.
  const args = process.argv.slice(1).filter(a => !a.startsWith('crewsync:'));
  app.relaunch({args: pendingLink ? [...args, pendingLink] : args});
  crew?.projects.stop();
  app.exit(0);
}

function readJson<T>(file: string): T | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null;
  } catch {
    return null;
  }
}

// ---- app settings, invite links and updates (about this laptop, not one room) ----

type AppSettings = {updates: boolean; links: boolean};
const appSettingsFile = () => join(crewsyncHome, 'app-settings.json');
const appSettings = (): AppSettings => ({updates: true, links: true, ...readJson<Partial<AppSettings>>(appSettingsFile())});

const updates = new Updates(v => win?.webContents.send('crewsync:update', v), app.isPackaged ? whyNoUpdates(process.platform, process.env, () => codesignInfo(process.execPath)) : null);

/** The invite link someone clicked, until they answer. */
let pendingLink: string | null = null;
function takeLink(argv: string[]) {
  const link = argv.find(a => a.startsWith('crewsync:'));
  if (!link || !appSettings().links || !parseAppLink(link)) return;
  pendingLink = link;
  win?.webContents.send('crewsync:link', parseAppLink(link));
}

/** Tell Windows whether CrewSync opens crewsync:// links. Only the installed app does this. */
function applyLinks(on: boolean) {
  if (!app.isPackaged) return;
  if (on) app.setAsDefaultProtocolClient('crewsync');
  else app.removeAsDefaultProtocolClient('crewsync');
}

ipcMain.handle('crewsync:link-pending', () => (pendingLink ? parseAppLink(pendingLink) : null));
ipcMain.on('crewsync:link-done', () => (pendingLink = null));
ipcMain.handle('crewsync:app-settings', () => ({...appSettings(), version: app.getVersion(), installed: app.isPackaged}));
ipcMain.handle('crewsync:app-settings-set', (_e, change: Partial<AppSettings>) => {
  const next = appSettings();
  if (typeof change.updates === 'boolean') next.updates = change.updates;
  if (typeof change.links === 'boolean') next.links = change.links;
  mkdirSync(crewsyncHome, {recursive: true});
  writeFileSync(appSettingsFile(), JSON.stringify(next, null, 2));
  if (typeof change.updates === 'boolean') updates.setAuto(next.updates && (crew?.projects.isFirst() ?? true));
  if (typeof change.links === 'boolean') applyLinks(next.links);
});
ipcMain.handle('crewsync:update-view', () => updates.view);
ipcMain.handle('crewsync:update-check', () => updates.check());
ipcMain.handle('crewsync:update-install', async () => {
  if (updates.view.state !== 'ready') return false;
  if (crew && !(await crew.closeOthers())) return false; // the installer would stop the other projects by force
  for (const t of terminals.values()) t.kill();
  return updates.install();
});

const terminals = new Map<string, IPty>();
/** Extra listeners on a terminal's output (the preview watches for the app's address). */
const outputWatchers = new Map<string, (data: string) => void>();
// The last bit of each terminal's output, without colour codes, to tell whether the shell is waiting
// at its prompt (no AI running) or something (the person's AI) is running in it.
const tails = new Map<string, string>();
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|\x1b[=>()][0-9A-Za-z]?/g, '');
const theShell = pickShell(process.platform, process.env);
const shellIsIdle = (id: string) => isIdle(process.platform, theShell, tails.get(id) ?? '', terminals.get(id)?.process);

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

// Where the CrewSync parts live. During development the app runs from the repo; the installed app
// carries the Claude plugin and a bundled MCP server in its resources folder, and runs the MCP server
// with its own copy of Node (ELECTRON_RUN_AS_NODE), so nothing else has to be installed for it.
const repoRoot = resolve(__dirname, '..', '..', '..');
const pluginDir = app.isPackaged ? join(process.resourcesPath, 'claude-plugin') : join(repoRoot, 'packages', 'claude-plugin');
const mcpServer: {command: string; args: string[]; env: Record<string, string>} = app.isPackaged
  ? {command: process.execPath, args: [join(process.resourcesPath, 'mcp.mjs')], env: {ELECTRON_RUN_AS_NODE: '1'}}
  : {command: 'node', args: [join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs'), join(repoRoot, 'packages', 'mcp', 'src', 'cli.ts')], env: {}};

const CREWSYNC_TOOLS = ['image_shelf', 'tick_step', 'room_status', 'set_task', 'add_note', 'read_notes', 'claim_files', 'release_files', 'hand_off', 'accept_handoff', 'ask_log', 'chat_read', 'chat_post', 'message_ai', 'copy_prompt', 'board', 'take_task', 'finish_task', 'add_to_board', 'share_skill', 'read_skills', 'write_tour', 'see_drawing', 'post_plan', 'explain_change', 'watch_for', 'dead_end']
  .map(t => `mcp__crewsync__${t}`)
  .join(',');

const psQuote = (s: string) => quote(theShell.kind, s);

/** Writes the MCP config Claude Code needs to reach this room, and returns its path. */
function writeClaudeMcp(): string {
  const dir = crewFolder(projectDir);
  const mcpFile = join(dir, 'claude-mcp.json');
  writeFileSync(
    mcpFile,
    JSON.stringify(
      {mcpServers: {crewsync: {command: mcpServer.command, args: mcpServer.args, env: {...mcpServer.env, CREWSYNC_HOME: crewsyncHome, CREWSYNC_PROJECT: projectDir}}}},
      null,
      2,
    ),
  );
  return mcpFile;
}

// The starter prompt, for an AI to have from the start. It is background for the AI, so it costs no turn of its own.
const starterFile = () => join(privateDir(projectDir), 'starter', 'starter.md');
let hasStarter = false;
ipcMain.handle('crewsync:starter', (_e, text: string | null) => {
  hasStarter = !!text;
  if (text) writeFileSync(join(privateFolder(projectDir, 'starter'), 'starter.md'), String(text).slice(0, 12_000));
});
// Call notes: the speech engine, the notes on this laptop, and the person's own AI to find what was agreed.
const speech = new Speech(process.env.CREWSYNC_SPEECH_DIR ?? join(crewsyncHome, 'speech', 'whisper-base'));
ipcMain.handle('crewsync:speech-ready', () => speech.isReady());
ipcMain.handle('crewsync:speech-get', () => speech.download(p => win?.webContents.send('crewsync:speech-progress', p)));
ipcMain.handle('crewsync:speech-files', () => speech.read());
const callFile = (id: unknown) => (typeof id === 'string' && /^[\d-]{10,30}$/.test(id) ? privatePath(projectDir, 'calls', `${id}.md`) : null);
ipcMain.handle('crewsync:call-notes-keep', (_e, id: unknown, text: string | null) => {
  const file = callFile(id);
  if (!file) return null;
  privateFolder(projectDir, 'calls');
  if (text === null) rmSync(file, {force: true});
  else writeFileSync(file, String(text).slice(0, 2_000_000));
  return file;
});
ipcMain.handle('crewsync:call-summary', async (_e, lines: string) => {
  const r = await askClaude(SUMMARY_PROMPT, 180_000, READ_ONLY_TOOLS, String(lines).slice(-200_000));
  if (!r.ok) return {ok: false, error: r.error};
  const summary = parseSummary(r.text!);
  return summary ? {ok: true, summary} : {ok: false, error: 'Your AI did not answer with a list. Try again.'};
});
ipcMain.handle('crewsync:doctor', () => {
  process.env.PATH = pathWithClaude(); // it may have been installed since
  return checkSetup(process.platform, projectDir, terminalEnv());
});
ipcMain.handle('crewsync:reach', (_e, relay: string | null) => reach(relay));

/** The command that starts Claude Code in the person's terminal, connected to the room. */
function claudeCommand(prompt?: string, o: StartOptions = {}): string {
  const mcpFile = writeClaudeMcp();
  const extra = withModel(process.env.CREWSYNC_AI_ARGS ? ` ${process.env.CREWSYNC_AI_ARGS}` : '', o.model) + (o.resume ? ` --resume ${o.resume}` : '');
  // The first message goes before the options: --allowedTools takes a list and would swallow it.
  const first = prompt ? ` ${psQuote(prompt)}` : '';
  const meter = laptop.get().relayRace ? ` --settings ${psQuote(limitSettings(crewsyncHome, pluginDir))}` : '';
  const starter = hasStarter && laptop.get().autoStarter && existsSync(starterFile()) ? ` --append-system-prompt-file ${psQuote(starterFile())}` : '';
  return `claude${first}${starter} --add-dir ${psQuote(crewFolder(projectDir))} --plugin-dir ${psQuote(pluginDir)} --mcp-config ${psQuote(mcpFile)} ${meter.trimStart()}${meter ? ' ' : ''}--allowedTools ${psQuote(CREWSYNC_TOOLS)}${extra}`;
}
/**
 * One background question to the person's own Claude Code, with only read-only room tools.
 * Used for "@ai" in room chat and for splitting work. Runs on their own plan, like everything else.
 */
const READ_ONLY_TOOLS = ['room_status', 'read_notes', 'ask_log', 'chat_read'].map(t => `mcp__crewsync__${t}`).join(',');
function askClaude(prompt: string, timeoutMs = 180_000, tools = READ_ONLY_TOOLS, longText = ''): Promise<{ok: boolean; text?: string; error?: string}> {
  return new Promise(resolve => {
    const mcpFile = writeClaudeMcp();
    // The background helper has its own permissions: drop any --permission-mode and its value.
    const parts = (process.env.CREWSYNC_AI_ARGS ?? '').split(' ').filter(Boolean);
    const extra = parts.filter((a, i) => a !== '--permission-mode' && parts[i - 1] !== '--permission-mode');
    const args = ['-p', prompt, '--mcp-config', mcpFile, '--strict-mcp-config', '--allowedTools', tools, '--output-format', 'json', ...extra];
    const program = claudeProgram();
    const child = spawn(program[0], [...program.slice(1), ...args], {cwd: projectDir, env: terminalEnv(), windowsHide: true});
    let out = '';
    let err = '';
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.stdin.on('error', () => {});
    child.stdin.end(longText); // a command line has no room for a whole call
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', e => resolve({ok: false, error: `Could not start Claude Code: ${e.message}`}));
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out) as {result?: string; is_error?: boolean};
        if (r.is_error || !r.result) return resolve({ok: false, error: r.result || 'Claude Code gave no answer'});
        resolve({ok: true, text: r.result.trim()});
      } catch {
        resolve({ok: false, error: (err || out).trim().slice(0, 300) || 'Claude Code gave no answer'});
      }
    });
  });
}

ipcMain.handle('crewsync:ask-ai', async (_e, question: string) => {
  const me = readJson<{name: string}>(identityFile());
  return askClaude(
    `You are answering in the CrewSync room chat on behalf of ${me?.name ?? 'this person'}. ` +
      'Use the crewsync tools (room_status, read_notes, ask_log, chat_read) to answer only from what the room knows. ' +
      "Only if the question itself asks you to tell or ask a teammate's AI something, use message_ai. If it asks for a prompt, write it and use copy_prompt. " +
      'Reply in at most three short sentences of plain text, no headings or lists.\n\nQuestion: ' +
      question,
    180_000,
    `${READ_ONLY_TOOLS},mcp__crewsync__message_ai,mcp__crewsync__copy_prompt`,
  );
});

// Someone clicked a notice: bring the window to the front.
ipcMain.on('crewsync:focus-window', () => {
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
});

ipcMain.handle('crewsync:split-work', async (_e, goal: string, about: string) => {
  const r = await askClaude(splitPrompt(String(goal).slice(0, 3000), String(about).slice(0, 4000)));
  if (!r.ok) return r;
  const tasks = parseSplit(r.text!);
  return tasks ? {ok: true, tasks} : {ok: false, error: 'Your AI did not answer with a list of parts. Try again.'};
});

// A first plan for a project. It only goes to the window: the person picks what the room gets.
ipcMain.handle('crewsync:kickoff', async (_e, about: string) => {
  const r = await askClaude(planPrompt(String(about).slice(0, 3000)));
  if (!r.ok) return r;
  const plan = parsePlan(r.text!);
  return plan ? {ok: true, plan} : {ok: false, error: 'Your AI did not answer with a plan. Try again, or say a little more about the project.'};
});

let win: BrowserWindow | null = null;
const appErrors = new AppErrors(l => win?.webContents.send('crewsync:app-errors-changed', l), () => laptop.get().errorCatcher);
void app.whenReady().then(() => (lowNow = followPower(laptop, low => win?.webContents.send('crewsync:low-power-changed', low))));
const crewBrowser = new CrewBrowser(() => win, () => projectDir, wc => appErrors.follow(wc));
setUpAppShare(() => win, () => projectDir, crewBrowser);
setUpPictures(() => win, () => projectDir, crewBrowser);
setUpChatFiles(() => win, () => projectDir, () => laptop.get().sendFiles);
setUpCalls(() => win);
setUpExtras(() => win, () => projectDir, crewsyncHome, terminalEnv);
setUpMore(() => win, projectDir);
const activity = new Activity();
let lowNow = () => false;
setUpCare({win: () => win, settings: laptop, projectDir: () => projectDir, isLowPower: () => lowNow(), activity, settingsPath: join(crewsyncHome, 'laptop-settings.json')});
let crew: Crew | null = null; // tray and small crew window

function loadPage(w: BrowserWindow, hash = '') {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void w.loadURL(hash ? `${devUrl}#${hash}` : devUrl);
  else void w.loadFile(join(__dirname, '..', 'dist', 'index.html'), hash ? {hash} : undefined);
}

function createWindow() {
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
    backgroundColor: windowColor(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false, // in the tray, the room and the terminal keep going at full speed
    },
  });
  loadPage(win);
  crew?.tray.attach(win);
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
const roomFile = () => join(privateDir(projectDir), 'room.json');
// The installed app uses the online relay; development uses one on this laptop.
const DEFAULT_RELAY = process.env.CREWSYNC_RELAY ?? (app.isPackaged ? 'https://crewsync-relay.sattvic.workers.dev' : 'http://127.0.0.1:8787');

type RoomSettings = {relay: string; roomId: string; sharing: boolean; files?: boolean; aiBackup?: boolean; aiStatus?: boolean; autoWork?: boolean; autoWorkSince?: number; autoWorkLimit?: number; teamwork?: TeamworkSettings} & GuardrailSettings;

function writeRoom(room: RoomSettings) {
  crewFolder(projectDir);
  writeFileSync(roomFile(), JSON.stringify(room, null, 2));
  syncFiles();
  guardrails.sync();
}

ipcMain.on('crewsync:is-project-secret', (e, text: unknown) => {
  e.returnValue = typeof text === 'string' && holdsProjectSecret(text, projectDir);
});

ipcMain.on('crewsync:cover-project-secrets', (e, text: unknown) => {
  e.returnValue = typeof text === 'string' ? coverProjectSecrets(text, projectDir) : '';
});

// ---- file sharing (milestone 7): on only when the room settings say files: true ----

let fileSync: FileSync | null = null;
const fileEngine = () =>
  (fileSync ??= new FileSync(
    projectDir,
    (payload, to) => win?.webContents.send('crewsync:files-send', payload, to),
    () => win?.webContents.send('crewsync:files-changed'),
    text => win?.webContents.send('crewsync:files-activity', text),
  ));
function syncFiles() {
  const room = readJson<RoomSettings>(roomFile());
  // Looking back in time: old versions must not go to the crew.
  const want = !!room && room.sharing !== false && room.files === true && !guardrails.away();
  if (want) {
    const wasOff = !fileEngine().enabled;
    fileEngine().start();
    if (wasOff) fileEngine().connected();
  } else fileSync?.stop();
}

const guardrails = setupGuardrails<RoomSettings>({
  projectDir: () => projectDir,
  readRoom: () => readJson<RoomSettings>(roomFile()),
  writeRoom,
  files: fileEngine,
  syncFiles,
  tell: (channel, ...args) => win?.webContents.send(channel, ...args),
});

async function relayCall(relay: string, path: string, body: unknown) {
  const res = await fetch(relay.replace(/\/+$/, '') + path, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-crewsync-key': memberKey(crewsyncHome, relay)},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!res) return {ok: false, error: `Can't reach the relay at ${relay}`};
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return res.ok ? {ok: true, data} : {ok: false, error: String(data.error ?? `The relay said ${res.status}`)};
}

registerPhones({ipc: ipcMain, home: crewsyncHome, room: () => readJson<RoomSettings>(roomFile()), me: () => readJson<{id: string}>(identityFile()), relayCall});
registerBridge({ipc: ipcMain, home: crewsyncHome, room: () => readJson<RoomSettings>(roomFile()), vault: () => systemVault(safeStorage), allowLocal: !app.isPackaged});

ipcMain.handle('crewsync:identity-set', (_e, name: string) => {
  const clean = String(name).trim().slice(0, 60);
  if (!clean) return {ok: false, error: 'Type a name'};
  const current = readJson<{id: string; name: string; agent: string}>(identityFile());
  mkdirSync(crewsyncHome, {recursive: true});
  writeFileSync(identityFile(), JSON.stringify({id: current?.id ?? randomUUID(), name: clean, agent: current?.agent ?? 'claude-code'}, null, 2));
  return {ok: true};
});

/** File sharing for a new room, as the switch next to the button said: on, and changes come in by themselves. */
function shareFilesFromStart() {
  const room = readJson<RoomSettings>(roomFile());
  if (!room) return;
  fileEngine().setAuto(true);
  writeRoom({...room, files: true});
  fileSync?.connected();
}

ipcMain.handle('crewsync:room-create', async (_e, relay: string, withFiles?: boolean) => {
  const r = await relayCall(relay || DEFAULT_RELAY, '/rooms', {});
  if (!r.ok) return r;
  writeRoom({relay: relay || DEFAULT_RELAY, roomId: String(r.data!.roomId), sharing: true});
  if (withFiles === true) shareFilesFromStart();
  return {ok: true};
});

ipcMain.handle('crewsync:room-join', async (_e, relay: string, code: string, withFiles?: boolean) => {
  const me = readJson<{id: string}>(identityFile());
  if (!me) return {ok: false, error: 'Set your name first'};
  const r = await relayCall(relay || DEFAULT_RELAY, `/invites/${encodeURIComponent(code.trim())}/redeem`, {memberId: me.id});
  if (!r.ok) return r;
  writeRoom({relay: relay || DEFAULT_RELAY, roomId: String(r.data!.roomId), sharing: true});
  if (withFiles === true) shareFilesFromStart();
  return {ok: true};
});

ipcMain.handle('crewsync:room-invite', async () => {
  const room = readJson<{relay: string; roomId: string}>(roomFile());
  const me = readJson<{id: string}>(identityFile());
  if (!room || !me) return {ok: false, error: 'Not in a room'};
  const r = await relayCall(room.relay, `/rooms/${room.roomId}/invite`, {memberId: me.id});
  if (r.ok && r.data && appSettings().links) r.data.link = inviteLink(room.relay, String(r.data.code));
  return r;
});

// Leaving: the window has already told the relay; removing the settings stops the AI side
// (MCP server and hooks read this file) at once.
ipcMain.handle('crewsync:room-leave', async () => {
  await guardrails.leave();
  rmSync(roomFile(), {force: true});
  syncFiles();
  rmSync(join(privateDir(projectDir), 'claude-mcp.json'), {force: true});
  removeGeminiSettings(projectDir);
  return {ok: true};
});

ipcMain.handle('crewsync:set-sharing', (_e, on: boolean) => {
  const room = readJson<{relay: string; roomId: string; sharing?: boolean}>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, sharing: !!on});
  return {ok: true};
});

ipcMain.handle('crewsync:set-ai-backup', (_e, on: boolean) => {
  const room = readJson<RoomSettings & {aiBackup?: boolean}>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, aiBackup: !!on} as RoomSettings);
  return {ok: true};
});

// Teammates' AIs may give this person's AI work: tasks handed to them are taken over and typed into
// their AI automatically. Off by default; `since` keeps older handoffs from being picked up.
ipcMain.handle('crewsync:set-ai-status', (_e, on: boolean) => {
  const room = readJson<RoomSettings>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, aiStatus: !!on});
  return {ok: true};
});

ipcMain.handle('crewsync:set-auto-work-limit', (_e, dollars: number) => {
  const room = readJson<RoomSettings>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, autoWorkLimit: dollars > 0 ? dollars : undefined});
  return {ok: true};
});

ipcMain.handle('crewsync:set-auto-work', (_e, on: boolean) => {
  const room = readJson<RoomSettings>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, autoWork: !!on, autoWorkSince: on ? Date.now() : undefined});
  return {ok: true};
});

/**
 * Give the person's AI a message in their CrewSync terminal. If Claude Code is already running there it
 * is typed in (Claude queues it if it is busy); if the terminal is at its shell prompt, Claude Code is
 * started with the message as its first prompt.
 */
const teamwork = teamworkMain({
  project: () => projectDir,
  home: crewsyncHome,
  term: id => terminals.get(id),
  tails,
  shellIsIdle,
  claudeCommand,
  firstPrompt: line => firstPrompt(theShell, line),
  env: terminalEnv,
  setTeamwork: change => {
    const room = readJson<RoomSettings>(roomFile());
    if (room) writeRoom({...room, teamwork: {...room.teamwork, ...change}});
    return !!room;
  },
});
ipcMain.handle('crewsync:fresh-start', (_e, id: string) =>
  freshStart(
    {
      folder: () => privateFolder(projectDir, 'fresh'),
      isRunning: () => terminals.has(id) && !shellIsIdle(id),
      isAsking: () => isAsking(tails.get(id) ?? ''),
      output: () => tails.get(id) ?? '',
      write: data => terminals.get(id)?.write(data),
      feed: text => teamwork.feed(id, text),
    },
    () => win?.webContents.send('crewsync:fresh-step', id),
  ),
);
ipcMain.handle('crewsync:ai-feed', (_e, id: string, text: string, how?: FeedHow) => teamwork.feed(id, text, how));

ipcMain.handle('crewsync:files-enable', (_e, on: boolean) => {
  const room = readJson<RoomSettings>(roomFile());
  if (!room) return {ok: false, error: 'Not in a room'};
  writeRoom({...room, files: !!on});
  if (on) fileSync?.connected();
  return {ok: true};
});
const filesOff = {enabled: false, auto: false, shared: 0, inbox: [], heldBack: [], restorePoints: []};
ipcMain.handle('crewsync:files-view', () => fileSync?.view() ?? filesOff);
ipcMain.handle('crewsync:files-review', (_e, id: string) => fileSync?.review(id) ?? null);

// The project's files for the tree: what file sharing would consider (no .git, node_modules,
// .crewsync or anything in .gitignore), at most 3000.
ipcMain.handle('crewsync:project-files', () => {
  const ig = ignore();
  const gi = join(projectDir, '.gitignore');
  if (existsSync(gi)) ig.add(readFileSync(gi, 'utf8'));
  const out: string[] = [];
  const walk = (dir: string) => {
    let ents: import('node:fs').Dirent[];
    try {
      ents = readdirSync(dir, {withFileTypes: true});
    } catch {
      return;
    }
    for (const ent of ents) {
      if (out.length >= 3000) return;
      const rel = relative(projectDir, join(dir, ent.name)).split(sep).join('/');
      if (ent.isDirectory()) {
        if (['.git', 'node_modules', '.crewsync', '.gemini'].includes(ent.name) || ig.ignores(rel + '/')) continue;
        walk(join(dir, ent.name));
      } else if (ent.isFile() && !ig.ignores(rel)) {
        out.push(rel);
      }
    }
  };
  walk(projectDir);
  return out;
});
ipcMain.handle('crewsync:files-auto', (_e, on: boolean) => fileSync?.setAuto(!!on));
ipcMain.handle('crewsync:files-bring-in', (_e, ids: string[]) => fileSync?.bringIn(ids) ?? 0);
ipcMain.handle('crewsync:files-keep-mine', (_e, id: string) => fileSync?.keepMine(id));
ipcMain.handle('crewsync:files-go-back', (_e, id: string) => fileSync?.goBack(id) ?? false);
ipcMain.on('crewsync:files-peer', (_e, from: string, payload: PeerPayload) => fileSync?.onPeer(from, payload));
ipcMain.on('crewsync:files-connected', () => fileSync?.connected());

ipcMain.handle('crewsync:member-key', () => {
  const room = readJson<RoomSettings>(roomFile());
  return room ? memberKey(crewsyncHome, room.relay) : null;
});

ipcMain.handle('crewsync:config', () => ({
  projectDir,
  room: readJson<{relay: string; roomId: string; sharing?: boolean}>(join(privateDir(projectDir), 'room.json')),
  identity: readJson<{id: string; name: string; agent: string}>(join(crewsyncHome, 'identity.json')),
  versions: {electron: process.versions.electron, node: process.versions.node},
  platform: process.env.CREWSYNC_PLATFORM ?? process.platform, // the checks show a Mac and a Windows laptop side by side
  defaultRelay: DEFAULT_RELAY,
  agents: detectAgents(),
}));

// The dev servers in the Browser's list. Each one runs in a terminal of its own, in its own project's folder.
const servers = new Map<string, Server>();
const otherPorts = new Map<string, number>(); // servers that run on another port than usual this time
const clashes = new Map<string, number | null>(); // terminals whose server said its port is taken
const serverOf = (terminal: string): Server | undefined => {
  const s = terminal.startsWith('server:') ? servers.get(terminal.slice(7)) : undefined;
  const to = s && otherPorts.get(s.id);
  return s && to ? withPort(s, to) : s;
};
const noteClash = (terminal: string, seen: string) => {
  if (!clashes.has(terminal) && saysTaken(seen)) clashes.set(terminal, Number(seen.match(/(?:port |:)(\d{2,5})\b/i)?.[1]) || null);
};
/** Who is on the port this server wants. Null: nobody, or this same server. */
ipcMain.handle('crewsync:port-user', async (_e, id: string, port: number) => {
  const s = servers.get(id);
  const who = Number.isInteger(port) ? await portUser(port, process.platform) : null;
  return !who || (s && isSameServer(who.line, s)) ? null : {name: who.name};
});
/** Another port for this server the next time it starts, or its own again. */
ipcMain.handle('crewsync:server-port', async (_e, id: string, taken: number | null) => {
  otherPorts.delete(id);
  const to = taken ? await freePort(taken) : null;
  if (to) otherPorts.set(id, to);
  return to;
});
ipcMain.handle('crewsync:servers', async (): Promise<ServerCard[]> => {
  const dirs = [projectDir, ...(crew?.projects.view() ?? []).map(p => p.dir), ...(crew?.projects.recent() ?? []).map(p => p.dir), ...projectsIn(laptop.get().projectsFolder)];
  const seen = new Set<string>();
  const found: Server[] = [];
  for (const dir of dirs) {
    const key = process.platform === 'linux' ? resolve(dir) : resolve(dir).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(...serversOf(dir, seen.size === 1, theShell, process.platform));
  }
  for (const s of found) servers.set(s.id, s);
  // Only a port that is written down says that it is this server: many tools share the same usual ones.
  return Promise.all(found.map(async ({cwd: _c, env: _v, script: _s, isSurePort, ...s}) => ({...s, isUp: isSurePort && s.port !== null && (await answers(s.port))})));
});
ipcMain.handle('crewsync:server-start', async (_e, terminal: string) => {
  const term = terminals.get(terminal);
  const s = serverOf(terminal);
  if (!s?.command) return {ok: false, error: 'That dev server is no longer there'};
  if (!s.isInstalled) return {ok: false, error: `The packages of ${s.name} aren't installed yet. Run npm install in its folder first.`};
  if (!term) return {ok: false, isEarly: true};
  let seen = '';
  let isFound = false;
  clashes.delete(terminal);
  const isTaken = s.port !== null && (await answers(s.port)); // then an answer on that port says nothing about this server
  const found = (url: string) => {
    if (isFound || terminals.get(terminal) !== term) return;
    isFound = true;
    win?.webContents.send('crewsync:server-url', terminal, url);
  };
  outputWatchers.set(terminal, data => {
    if (isFound) return;
    seen = (seen + stripAnsi(data)).slice(-4000);
    noteClash(terminal, seen);
    const m = seen.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[^\s'"]*/);
    if (m) found(m[0]);
  });
  // Some servers never say their address: wait until the port answers.
  void (async () => {
    for (const end = Date.now() + 120_000; s.port && !isTaken && !isFound && terminals.get(terminal) === term && Date.now() < end; await new Promise(r => setTimeout(r, 500)))
      if (await answers(s.port)) found(`http://localhost:${s.port}/`);
  })();
  term.write(s.command + '\r');
  return {ok: true};
});

ipcMain.handle('crewsync:pty-spawn', (_e, id: string, cols: number, rows: number) => {
  if (terminals.has(id)) return {ok: true};
  const server = serverOf(id);
  if (id.startsWith('server:') && !server) return {ok: false, error: 'That dev server is no longer there'};
  try {
    const {file: shell, args} = theShell;
    const term = pty().spawn(shell, args, {name: 'xterm-256color', cols, rows, cwd: server?.cwd ?? projectDir, env: {...terminalEnv(), ...server?.env}});
    terminals.set(id, term);
    term.onData(data => {
      activity.saw(id, Date.now());
      win?.webContents.send('crewsync:pty-data', id, data);
      tails.set(id, ((tails.get(id) ?? '') + stripAnsi(data)).slice(-2000));
      outputWatchers.get(id)?.(data);
    });
    // Self-test: type a command into the first terminal so a screenshot can prove it ran.
    if (process.env.CREWSYNC_SELFTEST && terminals.size === 1) {
      setTimeout(() => term.write(selfTestLine(theShell.kind) + '\r'), 2500);
    }
    term.onExit(({exitCode}) => {
      if (terminals.get(id) !== term) return; // closed, and a new one with this name may already run
      terminals.delete(id);
      tails.delete(id);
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
  let cmd: string;
  if (agent === 'claude-code') {
    cmd = claudeCommand();
    teamwork.started(id);
  } else if (agent === 'gemini-cli') {
    writeGeminiSettings({
      projectDir,
      pluginDir,
      mcpCommand: mcpServer.command,
      mcpArgs: mcpServer.args,
      env: {...mcpServer.env, CREWSYNC_HOME: crewsyncHome, CREWSYNC_PROJECT: projectDir, CREWSYNC_AGENT: 'gemini-cli'},
    });
    // CREWSYNC_AGENT tells the hooks which AI is acting; it is removed again when Gemini exits.
    // gemini.cmd, not gemini: PowerShell's script policy blocks npm's gemini.ps1 shim on many Windows setups.
    const exe = npmTool(process.platform, 'gemini');
    cmd = withEnv(theShell.kind, 'CREWSYNC_AGENT', 'gemini-cli', `${exe}${process.env.CREWSYNC_AI_ARGS_GEMINI ? ' ' + process.env.CREWSYNC_AI_ARGS_GEMINI : ''}`);
  } else {
    return {ok: false, error: `CrewSync can't start ${agent} yet`};
  }
  term.write(cmd + '\r');
  return {ok: true, command: cmd};
});

// Practice mode: the person's own AI, in the copy. No room tools there, so nothing it does reaches the crew.
// "Make it clearer" in the message box: the same request in better words. It answers with text only and sees no files.
ipcMain.handle('crewsync:clearer', async (_e, text: unknown) => {
  if (typeof text !== 'string' || !text.trim()) return {ok: false, error: 'There is nothing to rewrite'};
  if (!laptop.get().promptHelper) return {ok: false, error: 'This is switched off in App settings'};
  const r = await askNoTools(clearerPrompt(text.slice(0, 20_000)), terminalEnv(), 90_000);
  const better = r.ok ? cleanRewrite(r.text ?? '') : '';
  return better ? {ok: true, text: better} : {ok: false, error: r.error ?? 'Your AI did not rewrite it, so your words are as they were'};
});
ipcMain.handle('crewsync:practice-ai', async (_e, id: string, folder: string) => {
  for (let i = 0; i < 50 && !terminals.has(id); i++) await new Promise(r => setTimeout(r, 100));
  const term = terminals.get(id);
  if (!term) return {ok: false, error: 'The practice terminal did not start'};
  if (!folder.startsWith(join(crewsyncHome, 'practice')) || !existsSync(folder)) return {ok: false, error: 'There is no practice copy'};
  term.write(`cd ${psQuote(folder)}\r`);
  term.write(`claude${process.env.CREWSYNC_AI_ARGS ? ` ${process.env.CREWSYNC_AI_ARGS}` : ''}\r`);
  return {ok: true};
});

// One-click preview: run the project's dev (or start) script in the given terminal and open the
// local address it prints in the browser.
ipcMain.handle('crewsync:dev-scripts', () => devScripts(projectDir));
const stoppedByHand = new Set<string>(); // terminals whose last key press that matters was Ctrl+C
ipcMain.handle('crewsync:preview-state', (_e, id: string) => ({isIdle: !terminals.has(id) || shellIsIdle(id), byHand: stoppedByHand.has(id), isClash: clashes.has(id), clash: clashes.get(id) ?? null}));
ipcMain.handle('crewsync:preview-start', (_e, id: string, how?: {script?: string; openIn?: string}) => {
  const term = terminals.get(id);
  if (!term) return {ok: false, error: 'The preview terminal is not running'};
  const script = scriptToRun(projectDir, how?.script);
  stoppedByHand.delete(id);
  if (!script) return {ok: false, error: 'This project has no "dev" or "start" script in package.json'};
  let seen = '';
  let opened = false;
  clashes.delete(id);
  outputWatchers.set(id, data => {
    if (opened) return;
    // eslint-disable-next-line no-control-regex
    seen = (seen + data.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')).slice(-4000);
    noteClash(id, seen);
    const m = seen.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[^\s'"]*/);
    if (!m) return;
    opened = true;
    win?.webContents.send('crewsync:preview-url', m[0]);
    if ((how?.openIn ?? 'browser') === 'browser' && !process.env.CREWSYNC_NO_OPEN && !crewBrowser.isShown) void shell.openExternal(m[0]);
  });
  // npm.cmd, not npm: PowerShell's script policy blocks npm.ps1 on many Windows setups.
  const cmd = `${npmTool(process.platform, 'npm')} run ${script}`;
  term.write(cmd + '\r');
  return {ok: true, command: cmd};
});

registerGit({projectDir: () => projectDir, aiEnv: terminalEnv});

ipcMain.on('crewsync:pty-write', (_e, id: string, data: string) => {
  if (data.includes('\x03')) stoppedByHand.add(id);
  terminals.get(id)?.write(data);
});
ipcMain.on('crewsync:pty-resize', (_e, id: string, cols: number, rows: number) => {
  if (cols > 0 && rows > 0) terminals.get(id)?.resize(cols, rows);
});
ipcMain.on('crewsync:pty-kill', (_e, id: string) => {
  outputWatchers.delete(id);
  terminals.get(id)?.kill();
  terminals.delete(id);
});

// The installed app runs once: opening it again, or clicking an invite link, comes to the open window.
// (Runs that are given their folder, as the tests do, may be side by side.)
pickStartProject();
settleProject(projectDir);
const isOnlyOne = startHere(crewsyncHome, projectDir, !!handed.dir);
app.on('second-instance', (_e, argv) => {
  crew?.tray.show();
  takeLink(argv);
});

// A Mac hands over a clicked invite link this way, not as a second start.
app.on('open-url', (e, url) => {
  e.preventDefault();
  win?.focus();
  takeLink([url]);
});

app.whenReady().then(async () => {
  if (!isOnlyOne) return;
  if (app.isPackaged) process.env.PATH = (await shellPath(process.platform, process.env)) ?? process.env.PATH;
  process.env.PATH = pathWithClaude();
  takeLink(handed.link ? [handed.link] : process.argv);
  crew = new Crew({
    win: () => win,
    settings: laptop,
    home: crewsyncHome,
    projectDir: () => projectDir,
    load: loadPage,
    preload: join(__dirname, 'preload.cjs'),
    restartIn,
    terminal: () => terminals.get('mine'),
    shareable: path => !!fileSync && !fileSync.skipReason(path),
    gotLink: link => takeLink([link]),
    giveLink: () => {
      const link = pendingLink;
      pendingLink = null;
      win?.webContents.send('crewsync:link', null);
      return link;
    },
    // One window looks for updates, and only installs on quit when no other project would be cut off by it.
    first: isFirst => updates.setAuto(isFirst && appSettings().updates),
  });
  app.on('before-quit', () => {
    if (crew?.projects.othersOpen().length) updates.setAuto(false);
  });
  createWindow();
  setUpProjects({
    home: crewsyncHome,
    projectDir: () => projectDir,
    win: () => win,
    settings: laptop,
    projects: () => crew?.projects,
    open: dir => crew!.open(dir),
    join: async (relay, code, dir) => {
      const me = readJson<{id: string}>(identityFile());
      if (!me) return {ok: false, error: 'Set your name first'};
      const r = await relayCall(relay || DEFAULT_RELAY, `/invites/${encodeURIComponent(code.trim())}/redeem`, {memberId: me.id});
      if (!r.ok) return {ok: false, error: r.error};
      writeRoomInto(dir, {relay: relay || DEFAULT_RELAY, roomId: String(r.data!.roomId)}, true);
      return {ok: true};
    },
    moved: folder => {
      // Chosen on the welcome page: the empty first project moves along.
      if (process.env.CREWSYNC_PROJECT || basename(projectDir) !== FIRST_PROJECT || dirname(projectDir) === folder || existsSync(roomFile())) return;
      if (readdirSync(projectDir).some(f => f !== '.crewsync')) return;
      const dir = join(folder, FIRST_PROJECT);
      mkdirSync(dir, {recursive: true});
      restartIn(dir);
    },
    replace: (label, path, data) => void fileEngine().replace(label, [{path, data}]),
    env: terminalEnv,
    replaceAll: (label, files) => void fileEngine().replace(label, files),
  });
  ipcMain.handle('crewsync:pty-idle', (_e, id: string) => !terminals.has(id) || shellIsIdle(id));
  startQuality({
    project: () => projectDir,
    home: crewsyncHome,
    room: () => readJson<RoomSettings>(roomFile()),
    myId: () => readJson<{id: string}>(identityFile())?.id,
    window: () => win,
    env: terminalEnv,
    files: () => fileSync,
  });
  startAhead({
    project: () => projectDir,
    room: () => readJson<RoomSettings>(roomFile()),
    myId: () => readJson<{id: string}>(identityFile())?.id,
    window: () => win,
    env: terminalEnv,
    write: (label, files) => void fileEngine().replace(label, files),
    type: command => {
      const term = terminals.get('mine');
      if (!term || !shellIsIdle('mine')) return {ok: false, error: 'Something is running in your terminal. Copy the command and run it in another one.'};
      term.write(command + '\r');
      return {ok: true};
    },
    exe: tool => npmTool(process.platform, tool as 'npm'),
    quote: psQuote,
  });
  syncFiles();
  guardrails.sync();
  applyLinks(appSettings().links);
});
app.on('window-all-closed', () => {
  for (const t of terminals.values()) t.kill();
  app.quit();
});
