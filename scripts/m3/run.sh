#!/usr/bin/env bash
# Runs one real, headless Claude Code session as a test person, with the real
# CrewSync plugin loaded (hooks: edit guard + room reminder).
# Usage: [TOOLS=...] [NO_MCP=1] scripts/m3/run.sh <ana|ben> <out-name> "<prompt>"
set -e
who=$1; out=$2; prompt=$3
ROOT=/c/dev/crewsync
base=$ROOT/test-folders/$who
mkdir -p $ROOT/test-folders/evidence
cd "$base/project"
export CREWSYNC_HOME=$(cygpath -m "$base/home")
TOOLS=${TOOLS:-mcp__crewsync__room_status,mcp__crewsync__set_task,mcp__crewsync__add_note,mcp__crewsync__read_notes,mcp__crewsync__claim_files,mcp__crewsync__release_files,Read,Glob,Grep,Write,Edit}
if [ -n "$NO_MCP" ]; then mcp='{"mcpServers":{}}'; else mcp="$base/mcp.json"; fi
claude -p "$prompt" \
  --plugin-dir "$(cygpath -m "$ROOT/packages/claude-plugin")" \
  --mcp-config "$mcp" --strict-mcp-config \
  --setting-sources project \
  --allowedTools "$TOOLS" \
  --output-format stream-json --verbose \
  > "$ROOT/test-folders/evidence/$out.jsonl" 2> "$ROOT/test-folders/evidence/$out.err" < /dev/null
echo "done: $out"
