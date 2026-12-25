#!/usr/bin/env bash
# JARVIS 7.0 — Jedno polecenie do wdrożenia + automatycznej kopii w chmurze.
# Użycie: bash scripts/deploy-jarvis.sh [--restart] [--include-public]
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

DO_RESTART=0
INCLUDE_PUBLIC=0
for arg in "$@"; do
  case "$arg" in
    --restart) DO_RESTART=1 ;;
    --include-public) INCLUDE_PUBLIC=1 ;;
  esac
done

echo "▶ [1/4] Buduję JARVIS 7.0 (limit sterty V8 dla 3,8 GB RAM)..."
NODE_OPTIONS="--max-old-space-size=1536" npm run build

echo "▶ [2/4] Skan bezpieczeństwa (sekrety)..."
node scripts/secret-scan.mjs --all

echo "▶ [3/4] Aktualizuję launcher ~/.local/bin/jarvis-start i skrót aplikacji..."
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
cp "$REPO_DIR/scripts/ubuntu-jarvis-launcher.sh" "$HOME/.local/bin/jarvis-start"
chmod +x "$HOME/.local/bin/jarvis-start"
cat > "$HOME/.local/share/applications/jarvis.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=JARVIS 7.0 AI Assistant
Comment=Autonomiczny asystent JARVIS 7.0 (Future Core)
Exec=$HOME/.local/bin/jarvis-start
Terminal=false
Categories=Utility;Development;
EOF

echo "▶ [4/4] Wysyłam nieśmiertelną kopię do chmury (GitHub Private + Google Drive + USB)..."
SYNC_ARGS=(--reason deploy)
if [ "$INCLUDE_PUBLIC" = "1" ]; then
  SYNC_ARGS+=(--include-public)
fi
node scripts/cloud-sync.mjs "${SYNC_ARGS[@]}"

if [ "$DO_RESTART" = "1" ]; then
  echo "▶ Restartuję JARVIS 7.0..."
  pkill -f '/Jarvis-latest/node_modules/.bin/electron' 2>/dev/null || true
  pkill -f '/Jarvis-latest/node_modules/electron/dist/electron' 2>/dev/null || true
  pkill -f 'mount_[J]ARVIS' 2>/dev/null || true
  sleep 3
  if [ -z "${DISPLAY:-}" ] && [ -d /tmp/.X11-unix ]; then
    FIRST_X="$(ls -1 /tmp/.X11-unix/ 2>/dev/null | grep -E '^X[0-9]+$' | sort -tX -k2 -n | head -1 || true)"
    [ -n "$FIRST_X" ] && export DISPLAY=":${FIRST_X#X}"
  fi
  export DISPLAY="${DISPLAY:-:1}"
  setsid nohup "$HOME/.local/bin/jarvis-start" > /tmp/jarvis-latest-run.log 2>&1 < /dev/null &
  disown || true
  echo "✅ JARVIS 7.0 uruchomiony na DISPLAY=$DISPLAY (log: /tmp/jarvis-latest-run.log)"
fi

echo "✅ Wdrożenie i kopia w chmurze zakończone!"
