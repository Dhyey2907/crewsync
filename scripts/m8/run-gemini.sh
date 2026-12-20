#!/usr/bin/env bash
# Runs one real, headless Gemini CLI session as a test person, connected to the room the way the
# CrewSync app connects it: a settings file in .crewsync with the MCP server and the hooks.
# Usage: [NO_MCP=1] scripts/m8/run-gemini.sh <ana|ben> <out-name> "<prompt>"
set -e
who=$1; out=$2; prompt=$3
ROOT=/c/dev/crewsync
base=$ROOT/test-folders/$who
W() { cygpath -m "$1"; }
mkdir -p "$ROOT/test-folders/evidence" "$base/project/.crewsync"
node --input-type=module -e "
import {geminiSettings} from 'file:///$(W $ROOT)/packages/claude-plugin/gemini-settings.mjs';
import {writeFileSync} from 'node:fs';
const s = geminiSettings({
  pluginDir: '$(W $ROOT)/packages/claude-plugin',
  mcpCommand: 'node',
  mcpArgs: ['$(W $ROOT)/node_modules/tsx/dist/cli.mjs', '$(W $ROOT)/packages/mcp/src/cli.ts'],
  env: {CREWSYNC_HOME: '$(W $base)/home', CREWSYNC_PROJECT: '$(W $base)/project', CREWSYNC_AGENT: 'gemini-cli'},
});
if (process.env.NO_MCP) delete s.mcpServers;
writeFileSync('$(W $base)/project/.crewsync/gemini-settings.json', JSON.stringify(s, null, 2));
"
cd "$base/project"
export GEMINI_CLI_SYSTEM_SETTINGS_PATH="$(W "$base/project/.crewsync/gemini-settings.json")"
export CREWSYNC_HOME="$(W "$base/home")" CREWSYNC_AGENT=gemini-cli
gemini -p "$prompt" --approval-mode yolo -o stream-json > "$ROOT/test-folders/evidence/$out.jsonl" 2> "$ROOT/test-folders/evidence/$out.err" < /dev/null || true
echo "done: $out"
