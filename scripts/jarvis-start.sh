#!/usr/bin/env bash
# ==============================================================================
# JARVIS — Kanoniczny launcher pulpitu Ubuntu (zjednoczony „Jarvis z Przyszłości”)
#
# Obsługuje:
#   jarvis-start                    → pełny kokpit desktopowy (auto-start :3230 Live + :3220 Forge)
#   jarvis-start --voice | --live   → start od razu z aktywną rozmową głosową (Gemini Live / Jarvis Live)
#   jarvis-start --forge            → start z otwartym oknem Jarvis Forge 24/7
#   jarvis-start start --desktop    → wsteczna kompatybilność ze starymi skrótami (ignoruje stare flagi)
# ==============================================================================
set -u

REPO_DIR="${JARVIS_REPO_DIR:-$HOME/Jarvis-latest}"
cd "$REPO_DIR" || exit 1

# 1. Pełny PATH dla sesji GNOME (aby CLI gemini, claude, codex, ollama były zawsze widoczne!)
export PATH="$HOME/.npm-global/bin:$HOME/.local/bin:$HOME/.local/ollama/bin:$PATH"

# 2. Bezpieczna synchronizacja darmowych kluczy (0,00 PLN, chmod 600, zero logowania sekretów)
if command -v node >/dev/null 2>&1 && [ -f "$REPO_DIR/scripts/sync-local-free-keys.mjs" ]; then
  node "$REPO_DIR/scripts/sync-local-free-keys.mjs" >/dev/null 2>&1 || true
fi

# 3. Zbuduj dist/ tylko jeśli jeszcze nie istnieje (lokalny build desktopowy bez wymogu licencji)
if [ ! -f dist/index.html ]; then
  JARVIS_LICENSE_REQUIRED=false npm run build
fi

# 4. Wykryj aktywny wyświetlacz X11/Wayland
if [ -z "${DISPLAY:-}" ] && [ -d /tmp/.X11-unix ]; then
  FIRST_X="$(ls -1 /tmp/.X11-unix/ 2>/dev/null | grep -E '^X[0-9]+$' | sort -tX -k2 -n | head -1 || true)"
  if [ -n "$FIRST_X" ]; then
    export DISPLAY=":${FIRST_X#X}"
  fi
fi
export DISPLAY="${DISPLAY:-:0}"

# 5. Lekki katalog w RAM (ochrona SSD/USB)
mkdir -p /dev/shm/jarvis-runtime
chmod 700 /dev/shm/jarvis-runtime 2>/dev/null || true

# 6. Systemowy pęk kluczy Secret Service (jeśli dostępny)
if command -v gnome-keyring-daemon >/dev/null 2>&1 && [ -z "${GNOME_KEYRING_CONTROL:-}" ]; then
  eval "$(gnome-keyring-daemon --start --components=secrets 2>/dev/null)" || true
  export GNOME_KEYRING_CONTROL="${GNOME_KEYRING_CONTROL:-}"
fi

# 7. Nieblokujące rozgrzanie modelu lokalnego Ollama (keep_alive=30m) — zero 29s ciszy przy 1. turze głosowej
(
  if curl -fsS --max-time 1 "http://127.0.0.1:11434/api/tags" >/dev/null 2>&1; then
    curl -fsS --max-time 25 -X POST "http://127.0.0.1:11434/api/generate" \
      -H "Content-Type: application/json" \
      -d '{"model":"qwen3:4b-instruct-2507-q4_K_M","prompt":"","keep_alive":"30m"}' \
      >/dev/null 2>&1 || true
  fi
) &

# 8. Przekaż zgodne flagi (ignorując stare `start` / `--desktop` z OpenJarvisa)
APP_ARGS=()
for arg in "$@"; do
  case "$arg" in
    start|--desktop) ;;
    --voice|--live|--forge) APP_ARGS+=("$arg") ;;
    *) APP_ARGS+=("$arg") ;;
  esac
done

# 9. Dynamiczna detekcja GPU
GPU_MODE="${JARVIS_GPU_MODE:-auto}"
GPU_LINE=""
if command -v lspci >/dev/null 2>&1; then
  GPU_LINE="$(lspci 2>/dev/null | grep -iE 'VGA|3D|Display' || true)"
fi
if echo "$GPU_LINE" | grep -iqE 'Intel' && echo "$GPU_LINE" | grep -iqE 'HD Graphics (2000|2500|3000)|IvyBridge|SandyBridge'; then
  export LIBVA_DRIVER_NAME="${LIBVA_DRIVER_NAME:-i965}"
fi
if [ "$GPU_MODE" = "auto" ]; then
  if echo "$GPU_LINE" | grep -iqE 'HD Graphics 2500|HD Graphics 2000|HD Graphics 3000|IvyBridge|SandyBridge|llvmpipe|SVGA'; then
    GPU_MODE="software"
  elif [ -n "$GPU_LINE" ]; then
    GPU_MODE="hardware"
  else
    GPU_MODE="software"
  fi
fi

if [ "$GPU_MODE" = "software" ]; then
  GPU_FLAGS=(--no-sandbox --disable-gpu --disable-gpu-compositing --ozone-platform=x11)
else
  GPU_FLAGS=(--no-sandbox --enable-gpu-rasterization --enable-zero-copy --ignore-gpu-blocklist --enable-features=VaapiVideoDecoder --ozone-platform-hint=auto)
fi

export JARVIS_DETECTED_GPU_MODE="$GPU_MODE"
export JARVIS_UNRESTRICTED_AUTONOMY="${JARVIS_UNRESTRICTED_AUTONOMY:-1}"
export MAX_DAILY_BUDGET_USD="0"

MEM_TOTAL_MB="$(awk '/^MemTotal:/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)"
if [ "${MEM_TOTAL_MB:-0}" -gt 0 ] && [ "$MEM_TOTAL_MB" -le 4800 ]; then
  GPU_FLAGS+=(--js-flags=--max-old-space-size=768)
fi
if [[ "${NODE_OPTIONS:-}" != *"dns-result-order=ipv4first"* ]]; then
  export NODE_OPTIONS="${NODE_OPTIONS:+${NODE_OPTIONS} }--dns-result-order=ipv4first --no-network-family-autoselection"
fi

exec ./node_modules/.bin/electron . --class=jarvis-ai-assistant "${GPU_FLAGS[@]}" "${APP_ARGS[@]}"
