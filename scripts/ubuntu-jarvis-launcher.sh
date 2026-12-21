#!/usr/bin/env bash
# JARVIS 7.0 — Dynamiczny launcher Ubuntu (automatyczna detekcja GPU + GNOME Keyring + RAM /dev/shm)
set -u

REPO_DIR="${JARVIS_REPO_DIR:-/home/ubuntu/Jarvis-latest}"
cd "$REPO_DIR" || exit 1
[ -f dist/index.html ] || npm run build

export DISPLAY="${DISPLAY:-:0}"

# 1. Lekki katalog w RAM (ochrona nośnika USB 3.0)
mkdir -p /dev/shm/jarvis-runtime
chmod 700 /dev/shm/jarvis-runtime 2>/dev/null || true

# 2. Aktywacja systemowego pęku kluczy Secret Service na LXQt / Openbox (jeśli zainstalowany)
if command -v gnome-keyring-daemon >/dev/null 2>&1 && [ -z "${GNOME_KEYRING_CONTROL:-}" ]; then
  eval "$(gnome-keyring-daemon --start --components=secrets 2>/dev/null)" || true
  export GNOME_KEYRING_CONTROL="${GNOME_KEYRING_CONTROL:-}"
fi

# 3. Dynamiczna detekcja GPU (bezpieczny fallback dla Intel HD 2500, pełna akceleracja na nowym PC!)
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
if [[ "${NODE_OPTIONS:-}" != *"dns-result-order=ipv4first"* ]]; then
  export NODE_OPTIONS="${NODE_OPTIONS:+${NODE_OPTIONS} }--dns-result-order=ipv4first --no-network-family-autoselection"
fi
exec ./node_modules/.bin/electron . "${GPU_FLAGS[@]}" "$@"
