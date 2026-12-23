# Runs one of group 6's window proofs against its own relay (port 8806): bash scripts/g6-run.sh g6-teamwork
# Call it through scripts/test-lock.mjs. Stops only the relay it started.
set -e
cd "$(dirname "$0")/.."
export CREWSYNC_ROOT="$(pwd -W 2>/dev/null || pwd)" CREWSYNC_RELAY=http://127.0.0.1:8806
[ "$2" = nobuild ] || npm run build -w @crewsync/desktop > /tmp/g6-build.log 2>&1 || { tail -20 /tmp/g6-build.log; exit 1; }
(cd packages/relay && exec node ../../node_modules/wrangler/bin/wrangler.js dev --local --port 8806 --ip 127.0.0.1 > /tmp/g6-relay.log 2>&1) &
relay=$!
trap 'taskkill //T //F //PID $(cat /proc/$relay/winpid 2>/dev/null) > /dev/null 2>&1 || kill $relay' EXIT
for i in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:8806/ && break; sleep 1; done
cp "scripts/$1.mjs" "C:/dev/shared-room/video/_$1.mjs"
cd C:/dev/shared-room/video && node "_$1.mjs"
