// The AI tools CrewSync can start in your terminal, and the settings each one needs to join the room.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export type AgentId = 'claude-code' | 'gemini-cli';
export type AgentInfo = {id: AgentId; name: string; installed: boolean};

const COMMANDS: Record<AgentId, {name: string; exe: string}> = {
  'claude-code': {name: 'Claude Code', exe: 'claude'},
  'gemini-cli': {name: 'Gemini CLI', exe: 'gemini'},
};

/** Which AI tools are on this laptop (looked up once per call). */
export function detectAgents(): AgentInfo[] {
  return (Object.keys(COMMANDS) as AgentId[]).map(id => {
    let installed = false;
    try {
      execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [COMMANDS[id].exe], {stdio: 'ignore', timeout: 5000});
      installed = true;
    } catch {
      installed = false;
    }
    return {id, name: COMMANDS[id].name, installed};
  });
}

const MARK = 'crewsync'; // our entries are recognisable by this, so we can update and remove only ours

type HookEntry = {matcher?: string; hooks: Array<{type: string; command: string; timeout?: number}>};
type GeminiSettings = {mcpServers?: Record<string, unknown>; hooks?: Record<string, HookEntry[]>; [k: string]: unknown};

function geminiFile(projectDir: string) {
  return join(projectDir, '.gemini', 'settings.json');
}

function readSettings(file: string): GeminiSettings {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as GeminiSettings;
  } catch {
    return {};
  }
}

const isOurs = (e: HookEntry) => e.hooks?.some(h => h.command.includes(MARK) && h.command.includes('--for=gemini'));

/**
 * Gemini CLI reads project settings from <project>/.gemini/settings.json (it refuses a settings file
 * in a folder an administrator doesn't own, so a private file is not an option). We merge our MCP
 * server and hooks into it, keeping anything already there.
 */
export function writeGeminiSettings(o: {projectDir: string; pluginDir: string; mcpCommand?: string; mcpArgs: string[]; env: Record<string, string>}) {
  const file = geminiFile(o.projectDir);
  const s = readSettings(file);
  const hook = (name: string) => ({
    type: 'command',
    command: `node "${join(o.pluginDir, 'hooks', name).replace(/\\/g, '/')}" --for=gemini`,
    timeout: 10000,
  });
  s.mcpServers = {...(s.mcpServers ?? {}), [MARK]: {command: o.mcpCommand ?? 'node', args: o.mcpArgs, env: o.env, trust: true}};
  const ours: Record<string, HookEntry> = {
    BeforeTool: {matcher: 'write_file|replace|run_shell_command', hooks: [hook('guard.mjs'), hook('undo.mjs')]},
    AfterTool: {matcher: 'write_file|replace|run_shell_command', hooks: [hook('activity.mjs'), hook('undo.mjs')]},
    BeforeAgent: {hooks: [hook('remind.mjs'), hook('undo.mjs')]},
    SessionStart: {hooks: [hook('start.mjs')]},
  };
  s.hooks = s.hooks ?? {};
  for (const [event, entry] of Object.entries(ours)) {
    s.hooks[event] = [...(s.hooks[event] ?? []).filter(e => !isOurs(e)), entry];
  }
  mkdirSync(join(o.projectDir, '.gemini'), {recursive: true});
  writeFileSync(file, JSON.stringify(s, null, 2));
  return file;
}

/** Leaving the room: take our entries out again, and the file too if nothing else is left in it. */
export function removeGeminiSettings(projectDir: string) {
  const file = geminiFile(projectDir);
  if (!existsSync(file)) return;
  const s = readSettings(file);
  if (s.mcpServers) delete s.mcpServers[MARK];
  if (s.mcpServers && !Object.keys(s.mcpServers).length) delete s.mcpServers;
  for (const event of Object.keys(s.hooks ?? {})) {
    s.hooks![event] = s.hooks![event].filter(e => !isOurs(e));
    if (!s.hooks![event].length) delete s.hooks![event];
  }
  if (s.hooks && !Object.keys(s.hooks).length) delete s.hooks;
  if (Object.keys(s).length) writeFileSync(file, JSON.stringify(s, null, 2));
  else rmSync(file, {force: true});
}
