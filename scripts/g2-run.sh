#!/usr/bin/env bash
# Runs a group 2 window proof on this worktree's build: scripts/g2-run.sh point|share|pictures
set -e
root="$(cd "$(dirname "$0")/.." && pwd -W)"
v=C:/dev/shared-room/video
(cd "$root/apps/desktop" && npm run build >/dev/null 2>"$root/test-folders/build.log" || { cat "$root/test-folders/build.log"; exit 1; })
cp "$root/scripts/g2-common.mjs" "$v/_g2-common.mjs"
for what in "$@"; do
  cp "$root/scripts/g2-$what.mjs" "$v/_g2-$what.mjs"
  (cd "$v" && CREWSYNC_ROOT="$root" node "$root/scripts/with-relay.mjs" 8802 -- node "_g2-$what.mjs") || code=1
done
exit ${code:-0}
