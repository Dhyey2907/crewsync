#!/bin/bash
# Build, start group 9's own relay on 8809, run the given window proofs, stop the relay. Run through the lock:
#   node scripts/test-lock.mjs group-9 -- bash scripts/g9-run.sh look mini
export CREWSYNC_ROOT="$(cd "$(dirname "$0")/.." && pwd -W 2>/dev/null || pwd)"
export CREWSYNC_RELAY=http://127.0.0.1:8809
cd "$CREWSYNC_ROOT"
if [ -z "$NO_BUILD" ]; then (cd apps/desktop && npm run build > "$CREWSYNC_ROOT/test-folders/build.log" 2>&1) || { tail -30 test-folders/build.log; exit 1; }; fi
(cd packages/relay && exec node ../../node_modules/wrangler/bin/wrangler.js dev --local --port 8809 --ip 127.0.0.1 > "$CREWSYNC_ROOT/test-folders/relay.log" 2>&1) &
RELAY=$!
for i in $(seq 60); do curl -s $CREWSYNC_RELAY/health > /dev/null && break; sleep 0.5; done
code=0
for s in "$@"; do echo "== $s"; timeout 170 node "scripts/$s.mjs" || code=1; done
WPID=$(cat /proc/$RELAY/winpid 2>/dev/null); [ -n "$WPID" ] && taskkill //PID $WPID //T //F > /dev/null 2>&1
kill $RELAY 2>/dev/null
exit $code
