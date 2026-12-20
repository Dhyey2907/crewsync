// Gemini settings are merged into the project's own .gemini/settings.json and taken out again on leave.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {removeGeminiSettings, writeGeminiSettings} from '../electron/agents';

const opts = (projectDir: string) => ({projectDir, pluginDir: 'C:/dev/crewsync/packages/claude-plugin', mcpArgs: ['tsx', 'cli.ts'], env: {CREWSYNC_AGENT: 'gemini-cli'}});

test('writes the MCP server and three hooks, keeping what was already there, without duplicates', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-agents-'));
  mkdirSync(join(dir, '.gemini'));
  writeFileSync(join(dir, '.gemini', 'settings.json'), JSON.stringify({theme: 'dark', mcpServers: {mine: {command: 'x'}}, hooks: {BeforeTool: [{matcher: 'run_shell_command', hooks: [{type: 'command', command: 'my-own-hook'}]}]}}));
  writeGeminiSettings(opts(dir));
  writeGeminiSettings(opts(dir)); // starting Gemini twice must not add our hooks twice
  const s = JSON.parse(readFileSync(join(dir, '.gemini', 'settings.json'), 'utf8'));
  assert.equal(s.theme, 'dark');
  assert.deepEqual(Object.keys(s.mcpServers).sort(), ['crewsync', 'mine']);
  assert.equal(s.mcpServers.crewsync.trust, true);
  assert.equal(s.hooks.BeforeTool.length, 2);
  assert.match(s.hooks.BeforeTool[1].hooks[0].command, /guard\.mjs" --for=gemini$/);
  assert.equal(s.hooks.AfterTool.length, 1);
  assert.equal(s.hooks.BeforeAgent.length, 1);
  removeGeminiSettings(dir);
  const after = JSON.parse(readFileSync(join(dir, '.gemini', 'settings.json'), 'utf8'));
  assert.deepEqual(after, {theme: 'dark', mcpServers: {mine: {command: 'x'}}, hooks: {BeforeTool: [{matcher: 'run_shell_command', hooks: [{type: 'command', command: 'my-own-hook'}]}]}});
});

test('a settings file CrewSync created alone is deleted on leave', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-agents-'));
  writeGeminiSettings(opts(dir));
  removeGeminiSettings(dir);
  assert.equal(existsSync(join(dir, '.gemini', 'settings.json')), false);
});
