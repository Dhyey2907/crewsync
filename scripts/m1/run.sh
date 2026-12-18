#!/usr/bin/env bash
# Runs one real, headless Claude Code session as a test person.
# Usage: [TOOLS=...] scripts/m1/run.sh <ana|ben> <out-name> "<prompt>"
set -e
who=$1; out=$2; prompt=$3
base=/c/dev/crewsync/test-folders/$who
mkdir -p /c/dev/crewsync/test-folders/evidence
cd "$base/project"
# Stands in for the CrewSync plugin's start-of-task reminder (the plugin itself is milestone 3).
REMIND="You are working in a shared CrewSync room with other people and their AIs. Before you start any task, call the crewsync room_status tool and take it into account: do not redo work someone else is doing, and follow the shared notes. When you start a task, call crewsync set_task with a short task description and the files you expect to touch. When the team makes a decision, you find out something others will need, or work is finished and must not be built again, record it with crewsync add_note."
claude -p "$prompt" \
  --mcp-config "$base/mcp.json" --strict-mcp-config \
  --setting-sources project \
  --allowedTools "${TOOLS:-mcp__crewsync__room_status,mcp__crewsync__set_task,mcp__crewsync__add_note,mcp__crewsync__read_notes,Read,Glob,Grep}" \
  --append-system-prompt "$REMIND" \
  --output-format stream-json --verbose \
  > "/c/dev/crewsync/test-folders/evidence/$out.jsonl" 2> "/c/dev/crewsync/test-folders/evidence/$out.err"
echo "done: $out"
