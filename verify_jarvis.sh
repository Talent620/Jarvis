#!/usr/bin/env bash
set -uo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
LOG_DIR="$HOME/.jarvis_omega_runtime/verify-jarvis"
mkdir -p "$LOG_DIR"
RUN_STAMP="$(date +%Y%m%d-%H%M%S)"
LOG="$LOG_DIR/verify-$RUN_STAMP.log"
cd "$ROOT" || exit 1
fail() { echo "FAIL: $*" | tee -a "$LOG"; exit 1; }
echo "verify start $(date -Is)" | tee "$LOG"
python3 -m compileall -q -x '/(node_modules|\.git|dist|build|\.cache|__pycache__)/' . >>"$LOG" 2>&1 || fail 'Python compileall'
npm run memory:check >>"$LOG" 2>&1 || fail 'memory:check (secret-scan/lint/test/build)'
npm run build:studio >>"$LOG" 2>&1 || fail 'build:studio'
PORT="$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')"
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$PORT" --strictPort >>"$LOG" 2>&1 &
DEV_PID=$!
cleanup_dev() { kill "$DEV_PID" 2>/dev/null || true; wait "$DEV_PID" 2>/dev/null || true; }
trap cleanup_dev EXIT INT TERM
DEV_OK=0
for _ in $(seq 1 30); do
  if python3 -c 'import sys,urllib.request; urllib.request.urlopen(sys.argv[1],timeout=2).read(32)' "http://127.0.0.1:$PORT/" >/dev/null 2>&1; then DEV_OK=1; break; fi
  sleep 1
done
[ "$DEV_OK" -eq 1 ] || fail 'Vite dev-server smoke'
cleanup_dev
trap - EXIT INT TERM
npm run memory:sync >>"$LOG" 2>&1 || fail 'memory:sync'
echo "PASS verify end $(date -Is) log=$LOG" | tee -a "$LOG"
