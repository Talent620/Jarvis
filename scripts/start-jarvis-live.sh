#!/usr/bin/env bash
# ==============================================================================
# JARVIS LIVE — Jednokomendowy starter gotowego Jarvisa (Ubuntu PC + Android APK)
#
# Użycie:
#   ./scripts/start-jarvis-live.sh                     # Start lokalny (PC: Ollama + :3230 + UI)
#   ./scripts/start-jarvis-live.sh --lan               # Start dla PC + telefonu Android APK (Wi-Fi/Tailscale)
#   ./scripts/start-jarvis-live.sh --install-shortcut  # Utwórz klikalną ikonę „JARVIS Live” w menu/Pulpicie Ubuntu
#   ./scripts/start-jarvis-live.sh --no-open           # Bez automatycznego otwierania przeglądarki
# ==============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UI_PORT="${JARVIS_UI_PORT:-4173}"
LIVE_PORT="${JARVIS_LIVE_PORT:-3230}"
OLLAMA_URL="${OLLAMA_HOST:-http://127.0.0.1:11434}"
ALLOW_LAN=0
OPEN_BROWSER=1
INSTALL_SHORTCUT=0

for arg in "$@"; do
  case "$arg" in
    --lan|--apk) ALLOW_LAN=1 ;;
    --no-open) OPEN_BROWSER=0 ;;
    --install-shortcut) INSTALL_SHORTCUT=1 ;;
    -h|--help)
      sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Nieznana opcja: $arg (użyj --help)" >&2
      exit 2
      ;;
  esac
done

install_desktop_shortcut() {
  local app_dir="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  mkdir -p "$app_dir"
  local desktop_file="$app_dir/jarvis-live.desktop"
  cat >"$desktop_file" <<EOF
[Desktop Entry]
Type=Application
Name=JARVIS Live
Comment=Naturalny polski asystent głosowy AI (PC + Android APK)
Exec=bash -lc 'cd "$REPO_ROOT" && ./scripts/start-jarvis-live.sh --lan'
Path=$REPO_ROOT
Terminal=true
Categories=Utility;AudioVideo;Development;
StartupNotify=true
EOF
  chmod +x "$desktop_file"
  if [[ -d "$HOME/Desktop" ]]; then
    cp "$desktop_file" "$HOME/Desktop/JARVIS-Live.desktop"
    chmod +x "$HOME/Desktop/JARVIS-Live.desktop"
  elif [[ -d "$HOME/Pulpit" ]]; then
    cp "$desktop_file" "$HOME/Pulpit/JARVIS-Live.desktop"
    chmod +x "$HOME/Pulpit/JARVIS-Live.desktop"
  fi
  echo "✅ Utworzono klikalny skrót „JARVIS Live” w: $desktop_file"
  echo "   Teraz możesz uruchamiać całego Jarvisa (PC + APK) jednym kliknięciem ikony!"
}

if [[ "$INSTALL_SHORTCUT" == "1" ]]; then
  install_desktop_shortcut
  exit 0
fi

cd "$REPO_ROOT"
export PATH="$HOME/.local/ollama/bin:$HOME/.local/bin:$PATH"

LIVE_PID=""
UI_PID=""
cleanup() {
  if [[ -n "$UI_PID" ]]; then kill "$UI_PID" 2>/dev/null || true; fi
  if [[ -n "$LIVE_PID" ]]; then kill "$LIVE_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT INT TERM

echo "================================================================"
echo "  ⚡ JARVIS LIVE — Gotowy start (Ubuntu PC + Android APK)"
echo "================================================================"

# 1. Sprawdź i uruchom lokalną Ollamę (jeśli zainstalowana i nie działa)
if curl -fsS --max-time 2 "${OLLAMA_URL%/}/api/tags" >/dev/null 2>&1; then
  echo "✅ [1/3] Lokalna Ollama już działa (${OLLAMA_URL})"
elif command -v ollama >/dev/null 2>&1; then
  echo "▶  [1/3] Uruchamiam lokalną Ollamę w tle..."
  nohup ollama serve >"/tmp/jarvis-ollama.log" 2>&1 &
  for _ in $(seq 1 20); do
    if curl -fsS --max-time 1 "${OLLAMA_URL%/}/api/tags" >/dev/null 2>&1; then
      echo "✅ [1/3] Lokalna Ollama gotowa (${OLLAMA_URL})"
      break
    fi
    sleep 0.5
  done
else
  echo "ℹ  [1/3] Nie wykryto lokalnej Ollamy — JARVIS użyje skonfigurowanych kluczy chmurowych/Colab."
  echo "         (Do 100% darmowego trybu bez limitu zainstaluj: curl -fsSL https://ollama.com/install.sh | sh)"
fi

# 2. Sprawdź i uruchom JARVIS Live Voice Engine (:3230)
if curl -fsS --max-time 2 "http://127.0.0.1:${LIVE_PORT}/api/health" >/dev/null 2>&1; then
  echo "✅ [2/3] Silnik JARVIS Live Voice już działa na :${LIVE_PORT}"
  if [[ "$ALLOW_LAN" == "1" ]]; then
    if ! curl -fsS --max-time 2 "http://127.0.0.1:${LIVE_PORT}/api/health" | grep -q '"allowLan":true'; then
      echo "⚠  Uwaga: działający proces na :${LIVE_PORT} jest w trybie loopback-only (bez LAN dla APK)."
      echo "   Zatrzymaj go (np. systemctl --user stop jarvis-live.service) i uruchom ponownie z --lan."
    fi
  fi
else
  echo "▶  [2/3] Uruchamiam silnik JARVIS Live Voice (:${LIVE_PORT})..."
  if [[ "$ALLOW_LAN" == "1" ]]; then
    JARVIS_LIVE_ALLOW_LAN=1 JARVIS_LIVE_PORT="$LIVE_PORT" node live-voice/server.mjs --lan >"/tmp/jarvis-live-server.log" 2>&1 &
  else
    JARVIS_LIVE_PORT="$LIVE_PORT" node live-voice/server.mjs >"/tmp/jarvis-live-server.log" 2>&1 &
  fi
  LIVE_PID=$!
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 1 "http://127.0.0.1:${LIVE_PORT}/api/health" >/dev/null 2>&1; then
      echo "✅ [2/3] JARVIS Live Voice gotowy na http://127.0.0.1:${LIVE_PORT}"
      break
    fi
    sleep 0.3
  done
fi

# Jeśli aktywowano --lan, wyświetl gotowy 1-linijkowy kod parowania dla telefonu Android APK
if [[ "$ALLOW_LAN" == "1" && -f "$REPO_ROOT/.jarvis-live/runtime/connection.json" ]]; then
  echo ""
  echo "📱 === PAROWANIE TELEFONU ANDROID (APK) — 1 WKLEJENIE ==="
  node -e '
    const fs = require("node:fs");
    const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const urls = Array.isArray(c.lanUrls) && c.lanUrls.length ? c.lanUrls : [c.url];
    for (const u of urls) {
      console.log("   Wklej w APK → Ustawienia → 🗣 Głos → Adres JARVIS Live:");
      console.log("   " + u + "#token=" + c.token);
    }
  ' "$REPO_ROOT/.jarvis-live/runtime/connection.json"
  echo "   (Połączenie działa tylko w Twojej domowej sieci Wi-Fi lub Tailscale + 256-bit token)"
  echo ""
fi

# 3. Uruchom interfejs JARVIS (buduj dist/ tylko jeśli jeszcze nie istnieje)
if [[ ! -f "$REPO_ROOT/dist/index.html" ]]; then
  echo "▶  [3/3] Pierwsze uruchomienie — buduję interfejs produkcyjny Ubuntu (dist/)..."
  JARVIS_LICENSE_REQUIRED=false npm run build
fi

UI_URL="http://127.0.0.1:${UI_PORT}"
echo "▶  [3/3] Uruchamiam interfejs JARVIS na ${UI_URL} (naciśnij Ctrl+C, aby zamknąć)..."
npx vite preview --host 127.0.0.1 --port "$UI_PORT" --strictPort >"/tmp/jarvis-live-ui.log" 2>&1 &
UI_PID=$!

for _ in $(seq 1 25); do
  if curl -fsS --max-time 1 "$UI_URL" >/dev/null 2>&1; then
    echo "✅ [3/3] JARVIS gotowy! Otwórz: ${UI_URL} (tryb głosowy: przycisk mikrofonu lub Ctrl+Alt+V)"
    break
  fi
  sleep 0.3
done

if [[ "$OPEN_BROWSER" == "1" ]] && command -v xdg-open >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
  xdg-open "$UI_URL" >/dev/null 2>&1 || true
fi

wait "$UI_PID"
