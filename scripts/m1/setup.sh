#!/usr/bin/env bash
# Two test people, each with their own project folder, identity and MCP config.
set -e
ROOT=/c/dev/crewsync
ROOM=${1:-m1-proof}
for p in ana:Ana ben:Ben; do
  id=${p%%:*}; name=${p##*:}
  base=$ROOT/test-folders/$id
  rm -rf "$base"; mkdir -p "$base/project/.crewsync" "$base/project/src/pages" "$base/home"
  echo "{\"relay\":\"http://127.0.0.1:8787\",\"roomId\":\"$ROOM\",\"sharing\":true}" > "$base/project/.crewsync/room.json"
  echo "{\"id\":\"test-$id\",\"name\":\"$name (test)\",\"agent\":\"claude-code\"}" > "$base/home/identity.json"
  echo "export default function Home() { return null; }" > "$base/project/src/pages/Home.tsx"
  # The MCP config Claude Code loads for this person (Windows paths for node).
  winroot=$(cygpath -m "$ROOT"); winbase=$(cygpath -m "$base")
  cat > "$base/mcp.json" <<JSON
{"mcpServers": {"crewsync": {
  "command": "node",
  "args": ["--import", "tsx", "$winroot/packages/mcp/src/cli.ts"],
  "env": {"CREWSYNC_HOME": "$winbase/home", "CREWSYNC_PROJECT": "$winbase/project"}
}}}
JSON
done
echo "set up room $ROOM"
