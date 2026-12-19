#!/usr/bin/env bash
# ==============================================================================
# JARVIS DUAL-CORTEX — Autonomiczny Głosowy System Operacyjny (Ubuntu 24.04 + Android)
#
# Użycie:
#   ./scripts/jarvis-dual-cortex.sh start             # Uruchamia pełny stos (Live LAN + UI + Ollama + kod QR/parowania)
#   ./scripts/jarvis-dual-cortex.sh --check           # Głęboka diagnostyka Ubuntu (Wayland/X11, PipeWire, AT-SPI2, ADB, porty)
#   ./scripts/jarvis-dual-cortex.sh --setup           # Instaluje pakiety apt Ubuntu 24.04 + zależności npm
#   ./scripts/jarvis-dual-cortex.sh --setup-uinput    # Nadaje bezpieczne uprawnienia /dev/uinput dla grupy input (Wayland)
#   ./scripts/jarvis-dual-cortex.sh --update          # Bezpieczna aktualizacja repozytorium i buildu (gdy czyste drzewo Git)
#   ./scripts/jarvis-dual-cortex.sh install-service   # Instaluje i włącza usługę systemd --user jarvis-dual-cortex.service
# ==============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CMD="${1:-start}"
LIVE_PORT="${JARVIS_LIVE_PORT:-3230}"
UI_PORT="${JARVIS_UI_PORT:-4173}"
OLLAMA_URL="${OLLAMA_HOST:-http://127.0.0.1:11434}"
export JARVIS_UNRESTRICTED_AUTONOMY="${JARVIS_UNRESTRICTED_AUTONOMY:-1}"

export PATH="$HOME/.local/bin:$HOME/.local/ollama/bin:/opt/android-sdk/platform-tools:$PATH"

probe_cmd() {
  local c="$1" desc="$2"
  if command -v "$c" >/dev/null 2>&1; then
    printf '  [OK]   %-14s %s (%s)\n' "$c" "$(command -v "$c")" "$desc"
    return 0
  fi
  printf '  [BRAK] %-14s (%s)\n' "$c" "$desc"
  return 1
}

run_check() {
  echo "=========================================================================="
  echo "  JARVIS DUAL-CORTEX — Diagnostyka Ubuntu + Android"
  echo "=========================================================================="
  local sess="${XDG_SESSION_TYPE:-unset}"
  if [[ "$sess" == "unset" && -n "${WAYLAND_DISPLAY:-}" ]]; then sess="wayland"; fi
  if [[ "$sess" == "unset" && -n "${DISPLAY:-}" ]]; then sess="x11"; fi
  echo "OS: $(grep PRETTY_NAME /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '"' || uname -srm)"
  echo "Sesja: $sess | Desktop: ${XDG_CURRENT_DESKTOP:-unset} | DISPLAY=${DISPLAY:-unset} | WAYLAND_DISPLAY=${WAYLAND_DISPLAY:-unset}"
  echo ""
  echo "1) Warstwa sterowania Ubuntu (Wayland / X11 / AT-SPI2):"
  probe_cmd node "Node.js >= 22" || true
  probe_cmd python3 "AT-SPI2 bridge" || true
  probe_cmd xdotool "Input X11" || true
  probe_cmd wmctrl "Okna X11" || true
  probe_cmd wtype "Klawiatura Wayland" || true
  probe_cmd ydotool "Kursor Wayland (uinput)" || true
  probe_cmd wl-copy "Schowek Wayland" || true
  probe_cmd xclip "Schowek X11" || true
  probe_cmd gdbus "DBus / GNOME / MPRIS" || true
  probe_cmd systemctl "Usługi systemd --user" || true
  if python3 -c "import gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi" >/dev/null 2>&1 \
     || /usr/bin/python3 -c "import gi; gi.require_version('Atspi','2.0'); from gi.repository import Atspi" >/dev/null 2>&1; then
    echo "  [OK]   python3-gi + gir1.2-atspi-2.0 (Semantyczne drzewo UI)"
  else
    echo "  [BRAK] python3-gi / gir1.2-atspi-2.0"
  fi
  if [[ -w /dev/uinput ]]; then
    echo "  [OK]   /dev/uinput zapisywalny dla $USER"
  else
    echo "  [INFO] /dev/uinput brak lub tylko root (na Waylandzie dla ydotool uruchom --setup-uinput)"
  fi
  echo ""
  echo "2) Audio (PipeWire / PulseAudio) i Słuchawki:"
  probe_cmd wpctl "PipeWire" || true
  probe_cmd pactl "PulseAudio" || true
  probe_cmd playerctl "Sterowanie mediami MPRIS" || true
  echo ""
  echo "3) Warstwa Android (ADB / Sieć):"
  probe_cmd adb "Mostek USB / Wireless ADB" || true
  probe_cmd tailscale "Bezpieczny tunel prywatny" || true
  if command -v adb >/dev/null 2>&1; then
    adb devices -l 2>/dev/null | sed 's/^/  /' || true
  fi
  echo ""
  echo "4) Porty lokalne Dual-Cortex:"
  if curl -fsS --max-time 1 "http://127.0.0.1:${LIVE_PORT}/api/health" >/dev/null 2>&1; then
    echo "  [ONLINE] JARVIS Live + Dual-Cortex :${LIVE_PORT}"
  else
    echo "  [OFF]    JARVIS Live + Dual-Cortex :${LIVE_PORT}"
  fi
}

run_setup() {
  echo "Instaluję wymagane narzędzia Ubuntu 24.04 dla Dual-Cortex..."
  if command -v apt-get >/dev/null 2>&1; then
    local sudo_cmd=()
    [[ "${EUID:-$(id -u)}" -eq 0 ]] || sudo_cmd=(sudo)
    "${sudo_cmd[@]}" apt-get update
    "${sudo_cmd[@]}" apt-get install -y \
      wmctrl xclip wl-clipboard wtype ydotool pulseaudio-utils wireplumber \
      python3-gi gir1.2-atspi-2.0 scrot jq || true
  fi
  cd "$REPO_ROOT"
  npm ci
  JARVIS_LICENSE_REQUIRED=false npm run build
  echo "Gotowe! Uruchom: ./scripts/jarvis-dual-cortex.sh start"
}

run_setup_uinput() {
  local rule_file="/etc/udev/rules.d/80-jarvis-uinput.rules"
  local sudo_cmd=()
  [[ "${EUID:-$(id -u)}" -eq 0 ]] || sudo_cmd=(sudo)
  echo 'KERNEL=="uinput", GROUP="input", MODE="0660"' | "${sudo_cmd[@]}" tee "$rule_file" >/dev/null
  "${sudo_cmd[@]}" usermod -aG input "$USER" || true
  "${sudo_cmd[@]}" udevadm control --reload-rules || true
  "${sudo_cmd[@]}" udevadm trigger /dev/uinput 2>/dev/null || true
  echo "Dodano regułę $rule_file i przypisano $USER do grupy input (przeloguj sesję GUI, aby zadziałało)."
}

install_service() {
  local node_bin unit_dir unit_src
  node_bin="$(command -v node || true)"
  [[ -n "$node_bin" ]] || { echo "Brak node w PATH." >&2; exit 1; }
  unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  unit_src="$REPO_ROOT/deploy/systemd/jarvis-dual-cortex.service"
  mkdir -p "$unit_dir"
  sed \
    -e "s|%h/Talent620/Jarvis|$REPO_ROOT|g" \
    -e "s|/usr/bin/env node|$node_bin|g" \
    -e "s|JARVIS_LIVE_PORT=3230|JARVIS_LIVE_PORT=${LIVE_PORT}|g" \
    "$unit_src" > "$unit_dir/jarvis-dual-cortex.service"
  echo "Zapisano unit: $unit_dir/jarvis-dual-cortex.service"
  if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
    systemctl --user daemon-reload
    systemctl --user enable --now jarvis-dual-cortex.service
    echo "Usługa jarvis-dual-cortex.service aktywna i uruchomiona!"
  else
    echo "Brak sesji systemd --user w tym środowisku (unit zapisany na dysku)."
  fi
}

start_all() {
  cd "$REPO_ROOT"
  if command -v dbus-update-activation-environment >/dev/null 2>&1 && [[ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ]]; then
    dbus-update-activation-environment --systemd DISPLAY WAYLAND_DISPLAY XDG_SESSION_TYPE XDG_CURRENT_DESKTOP 2>/dev/null || true
  fi

  local LIVE_PID="" UI_PID=""
  cleanup() {
    [[ -n "$UI_PID" ]] && kill "$UI_PID" 2>/dev/null || true
    [[ -n "$LIVE_PID" ]] && kill "$LIVE_PID" 2>/dev/null || true
  }
  trap cleanup EXIT INT TERM

  if ! curl -fsS --max-time 1 "${OLLAMA_URL%/}/api/tags" >/dev/null 2>&1 && command -v ollama >/dev/null 2>&1; then
    nohup ollama serve >"/tmp/jarvis-ollama.log" 2>&1 &
  fi

  local ALLOW_LAN="${JARVIS_ALLOW_LAN:-0}"
  if [[ "${2:-}" == "--lan" ]]; then ALLOW_LAN=1; fi
  local LIVE_LAN_FLAG=()
  local UI_BIND_HOST="127.0.0.1"
  if [[ "$ALLOW_LAN" == "1" ]]; then
    LIVE_LAN_FLAG=(--lan)
    UI_BIND_HOST="0.0.0.0"
  fi

  if ! curl -fsS --max-time 1 "http://127.0.0.1:${LIVE_PORT}/api/health" >/dev/null 2>&1; then
    if [[ "$ALLOW_LAN" == "1" ]]; then
      JARVIS_LIVE_ALLOW_LAN=1 JARVIS_LIVE_PORT="$LIVE_PORT" node live-voice/server.mjs --lan >"/tmp/jarvis-live-server.log" 2>&1 &
    else
      JARVIS_LIVE_ALLOW_LAN=0 JARVIS_LIVE_PORT="$LIVE_PORT" node live-voice/server.mjs >"/tmp/jarvis-live-server.log" 2>&1 &
    fi
    LIVE_PID=$!
    for _ in $(seq 1 30); do
      if curl -fsS --max-time 1 "http://127.0.0.1:${LIVE_PORT}/api/health" >/dev/null 2>&1; then break; fi
      sleep 0.3
    done
  fi

  if [[ ! -f "$REPO_ROOT/dist/index.html" ]]; then
    JARVIS_LICENSE_REQUIRED=false npm run build
  fi

  echo "================================================================"
  echo "  JARVIS DUAL-CORTEX AKTYWNY (Bind: ${UI_BIND_HOST}:${UI_PORT})"
  echo "================================================================"
  if [[ "$ALLOW_LAN" == "1" && -f "$REPO_ROOT/.jarvis-live/runtime/connection.json" ]]; then
    node -e '
      const fs = require("node:fs");
      const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      for (const u of (c.lanUrls || [c.url])) {
        console.log("  Telefon Android APK / PWA: " + u + "#token=" + c.token);
      }
    ' "$REPO_ROOT/.jarvis-live/runtime/connection.json"
  fi
  echo "  Panel Lokalny: http://127.0.0.1:${UI_PORT}"
  echo "  Naciśnij Ctrl+C, aby zamknąć sesję."

  npx vite preview --host "$UI_BIND_HOST" --port "$UI_PORT" --strictPort >"/tmp/jarvis-dual-cortex-ui.log" 2>&1 &
  UI_PID=$!
  if command -v xdg-open >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    xdg-open "http://127.0.0.1:${UI_PORT}" >/dev/null 2>&1 || true
  fi
  wait "$UI_PID"
}

run_update() {
  cd "$REPO_ROOT"
  echo "Sprawdzam stan repozytorium przed aktualizacją JARVIS Dual-Cortex..."
  if ! command -v git >/dev/null 2>&1; then
    echo "Brak polecenia git w PATH." >&2
    exit 1
  fi
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    echo "Wykryto lokalne niezatwierdzone zmiany w plikach śledzonych — przerywam, aby ich nie nadpisać." >&2
    git status --short --untracked-files=no >&2
    exit 1
  fi
  git pull --ff-only
  npm ci
  JARVIS_LICENSE_REQUIRED=false npm run build
  echo "✅ Zaktualizowano JARVIS i zbudowano świeżą wersję! Uruchom: ./scripts/jarvis-dual-cortex.sh start"
}

case "$CMD" in
  --check|status) run_check ;;
  --setup|setup) run_setup ;;
  --setup-uinput) run_setup_uinput ;;
  --update|update) run_update ;;
  install-service) install_service ;;
  start) start_all ;;
  -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) echo "Nieznana komenda: $CMD (użyj: start | --check | --setup | --setup-uinput | --update | install-service)" >&2; exit 2 ;;
esac
