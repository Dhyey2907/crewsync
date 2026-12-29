#!/bin/bash
# Every window proof on one build and one relay, one after the other (this laptop has little memory):
#   node scripts/test-lock.mjs all -- bash scripts/all-windows.sh [proof ...]     NO_BUILD=1 skips the build
# Proofs joined with + have folders of their own and run side by side.
# Each proof's output lands in test-folders/all/<proof>.log; this prints one line per proof.
cd "$(dirname "$0")/.."
export CREWSYNC_ROOT="$(pwd -W 2>/dev/null || pwd)" CREWSYNC_RELAY=http://127.0.0.1:8830 NO_AI=1 CREWSYNC_NO_TOUR=1 CREWSYNC_FULL_SIDEBAR=1
V=C:/dev/shared-room/video; L=test-folders/all; mkdir -p $L
if [ -z "$NO_BUILD" ]; then (cd apps/desktop && npm run build > ../../$L/build.log 2>&1) || { tail -30 $L/build.log; exit 1; }; fi
(cd packages/relay && exec node ../../node_modules/wrangler/bin/wrangler.js dev --local --port 8830 --inspector-port 9830 --ip 127.0.0.1 > ../../$L/relay.log 2>&1) &
RELAY=$!
trap 'taskkill //PID $(cat /proc/$RELAY/winpid 2>/dev/null) //T //F > /dev/null 2>&1' EXIT
for i in $(seq 80); do curl -s -m 1 $CREWSYNC_RELAY/health > /dev/null && break; sleep 0.5; done
[ $# = 0 ] && set -- member-keys layout more-tray more-seven more-servers more-nine more-ai more-clash more-visitors more-around+more-writing more-share-files more-look+more-capture more-call-notes extras-ai extras-see extras-together call-again more-plans+more-wait more-friends+more-safety more-links+more-page more-video+more-share eight g2-point g2-share g2-pictures g3-look-back g3-buttons quality-room chat-people g6-teamwork kickoff-templates tracking-seeded git-github look mini projects replay pair editor bridge-view phone-view typing-view host-team settings-fold
for f in scripts/*.mjs; do cp $f "$V/_$(basename $f)"; done; cp scripts/private.mjs $V/private.mjs
one() {
  local s=$1 dir file AS t=$SECONDS code
  case $s in layout|extras-*|more-*|eight|ai-to-ai|real-*|call-again|g2-*|chat-people|quality-*|g6-*|kickoff-*|tracking-*|git-github|bridge-view|phone-view|typing-view|host-team|g3-*) dir=$V; file=_$s.mjs;; *) dir=.; file=scripts/$s.mjs;; esac
  AS="--import file:///$CREWSYNC_ROOT/scripts/as-member.mjs"; [ $s = member-keys ] && AS=
  (cd $dir && timeout ${LIMIT:-240} node $AS $file) > $L/$s.log 2>&1; code=$?
  echo "$s: exit $code, $((SECONDS-t)) s | ok $(grep -ciE '^ *(ok|pass|✓|√)\b|^(ok|PASS)' $L/$s.log), bad $(grep -cE '^ *(FAIL|not ok|✗|✖|NO )' $L/$s.log)"
}
for group in "$@"; do
  pids=
  for s in ${group//+/ }; do one $s & pids="$pids $!"; done
  wait $pids
done
