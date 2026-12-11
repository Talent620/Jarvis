#!/usr/bin/env bash
# ==============================================================================
# JARVIS — Jednokomendowy instalator gotowy na Ubuntu Desktop / Server
#
# Wariant 1 (pełna instalacja źródłowa + skrót + Live Voice + Google Colab CLI):
#   curl -fsSL https://raw.githubusercontent.com/Talent620/Jarvis/main/scripts/install-ubuntu-ready.sh | bash
#
# Wariant 2 (szybka paczka .deb z GitHub Releases + weryfikacja SHA-256):
#   curl -fsSL https://raw.githubusercontent.com/Talent620/Jarvis/main/scripts/install-ubuntu-ready.sh | bash -s -- --deb
# ==============================================================================
set -Eeuo pipefail

REPO_URL="${JARVIS_REPO_URL:-https://github.com/Talent620/Jarvis.git}"
TARGET_DIR="${JARVIS_DIR:-$HOME/Jarvis}"
BRANCH="${JARVIS_BRANCH:-main}"
MODE="source"
DEB_FILE=""
AUTO_START=0
NO_BUILD=0
NO_SHORTCUT=0

usage() {
  cat <<'EOF'
JARVIS Ubuntu Ready Installer

Usage:
  bash scripts/install-ubuntu-ready.sh [options]

Options:
  --deb             Download and install latest JARVIS.deb from GitHub Releases (verifies SHA-256 when published).
  --file <path.deb> Install or upgrade JARVIS directly from a local JARVIS.deb file (implies --deb).
  --dir <path>      Target directory for source install (default: $HOME/Jarvis).
  --branch <name>   Git branch to clone/update (default: main).
  --start           Start ./scripts/start-jarvis-live.sh --lan immediately after setup.
  --no-build        Skip npm run build (source mode only).
  --no-shortcut     Skip creating desktop application menu shortcut.
  -h, --help        Show this help message.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deb) MODE="deb"; shift ;;
    -f|--file)
      MODE="deb"
      DEB_FILE="${2:?Missing path for --file}"
      shift 2
      ;;
    --dir)
      TARGET_DIR="${2:?Missing path for --dir}"
      shift 2
      ;;
    --branch)
      BRANCH="${2:?Missing branch for --branch}"
      shift 2
      ;;
    --start) AUTO_START=1; shift ;;
    --no-build) NO_BUILD=1; shift ;;
    --no-shortcut) NO_SHORTCUT=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "❌ Nieznana opcja: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "❌ Ten instalator jest przeznaczony wyłącznie dla Ubuntu/Linux." >&2
  exit 1
fi

run_priv() {
  if [[ "${EUID:-$(id -u)}" -eq 0 ]]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    echo "❌ Wymagane uprawnienia administratora (sudo) dla: $*" >&2
    exit 1
  fi
}

ensure_env_template() {
  local env_dir="$HOME/.config/jarvis"
  local env_file="$env_dir/.env"
  mkdir -p "$env_dir"
  chmod 700 "$env_dir"
  if [[ ! -f "$env_file" ]]; then
    cat >"$env_file" <<'EOF'
# JARVIS — lokalny plik kluczy API (wczytywany automatycznie przy starcie + synchronizowany z APK po QR)
# Wklej tylko te, które chcesz mieć od razu gotowe (Colab i Kaggle możesz też podpiąć 1 kliknięciem w aplikacji):
# GEMINI_API_KEY=
# OPENROUTER_API_KEY=
# GROQ_API_KEY=
# CEREBRAS_API_KEY=
# MISTRAL_API_KEY=
# KAGGLE_USERNAME=
# KAGGLE_API_TOKEN=
EOF
    chmod 600 "$env_file"
    echo "✅ Utworzono bezpieczny szablon kluczy: $env_file (0600)"
  fi
}

install_colab_cli_best_effort() {
  if command -v colab >/dev/null 2>&1 || [[ -x "$HOME/.local/bin/colab" ]]; then
    echo "✅ google-colab-cli już zainstalowane."
    return 0
  fi
  if command -v uv >/dev/null 2>&1; then
    uv tool install google-colab-cli >/dev/null 2>&1 && {
      echo "✅ Zainstalowano google-colab-cli przez uv."
      return 0
    } || true
  fi
  if command -v pip3 >/dev/null 2>&1; then
    pip3 install --user --upgrade google-colab-cli >/dev/null 2>&1 && {
      echo "✅ Zainstalowano google-colab-cli przez pip3 --user."
      return 0
    } || true
  fi
  echo "ℹ Pominięto instalację google-colab-cli (zainstalujesz 1 kliknięciem w JARVIS)."
}

# Sterowanie oknami/pulpitem (OMNI-PILOT): wmctrl + xdotool (X11/XWayland) oraz JARVIS GNOME Bridge (Wayland).
# Best-effort — brak sudo lub GNOME nie przerywa instalacji. Mostek instaluje się w ~/.local (bez roota).
install_desktop_control_best_effort() {
  local bridge_dir="${1:-}"
  if command -v apt-get >/dev/null 2>&1; then
    local missing=()
    command -v wmctrl >/dev/null 2>&1 || missing+=(wmctrl)
    command -v xdotool >/dev/null 2>&1 || missing+=(xdotool)
    if [[ "${#missing[@]}" -gt 0 ]]; then
      run_priv apt-get install -y "${missing[@]}" >/dev/null 2>&1 \
        && echo "✅ Zainstalowano narzędzia sterowania oknami: ${missing[*]}" \
        || echo "ℹ Pominięto ${missing[*]} (zainstaluj: sudo apt install -y ${missing[*]})."
    fi
  fi
  if command -v gnome-shell >/dev/null 2>&1 && [[ -n "$bridge_dir" ]] && [[ -f "$bridge_dir/install.sh" ]] && [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    if bash "$bridge_dir/install.sh" >/dev/null 2>&1; then
      echo "✅ JARVIS GNOME Bridge (okna/monitory/przyciąganie na Wayland) zainstalowany/zaktualizowany — po pierwszej instalacji wyloguj i zaloguj się ponownie."
    else
      echo "ℹ Nie udało się zainstalować JARVIS GNOME Bridge — uruchom ręcznie: bash \"$bridge_dir/install.sh\""
    fi
  fi
}

if [[ "$MODE" == "deb" ]]; then
  TMP_DIR="$(mktemp -d)"
  chmod 755 "$TMP_DIR"
  trap 'rm -rf "$TMP_DIR"' EXIT

  if [[ -n "$DEB_FILE" ]]; then
    if [[ ! -f "$DEB_FILE" ]]; then
      echo "❌ Plik .deb nie istnieje: $DEB_FILE" >&2
      exit 1
    fi
    cp "$DEB_FILE" "$TMP_DIR/JARVIS.deb"
    chmod 644 "$TMP_DIR/JARVIS.deb"
    echo "📦 Używam lokalnej paczki: $DEB_FILE"
  else
    echo "🚀 Pobieranie najnowszej paczki JARVIS (.deb) z GitHub Releases..."
    if ! command -v curl >/dev/null 2>&1; then
      run_priv apt-get update -qq || true
      run_priv apt-get install -y curl
    fi
    DEB_URL="https://github.com/Talent620/Jarvis/releases/latest/download/JARVIS.deb"
    META_URL="https://github.com/Talent620/Jarvis/releases/latest/download/linux.json"
    curl -fsSL "$DEB_URL" -o "$TMP_DIR/JARVIS.deb"
    chmod 644 "$TMP_DIR/JARVIS.deb"

    if curl -fsSL "$META_URL" -o "$TMP_DIR/linux.json" 2>/dev/null; then
      EXPECTED_SHA=""
      if command -v python3 >/dev/null 2>&1; then
        EXPECTED_SHA="$(python3 -c '
import json, sys
d = json.load(open(sys.argv[1]))
print(d.get("debSha256") or d.get("sha256") or "")
' "$TMP_DIR/linux.json" 2>/dev/null || true)"
      fi
      if [[ -n "$EXPECTED_SHA" ]] && command -v sha256sum >/dev/null 2>&1; then
        ACTUAL_SHA="$(sha256sum "$TMP_DIR/JARVIS.deb" | awk '{print $1}')"
        if [[ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]]; then
          echo "❌ Błąd sumy kontrolnej SHA-256 paczki JARVIS.deb ($ACTUAL_SHA != $EXPECTED_SHA)" >&2
          exit 1
        fi
        echo "✅ Zweryfikowano SHA-256 paczki JARVIS.deb: $ACTUAL_SHA"
      fi
    fi
  fi

  WAS_RUNNING=0
  if command -v pgrep >/dev/null 2>&1 && pgrep -f "([/]opt/JARVIS/|[J]ARVIS.*\.AppImage)" >/dev/null 2>&1; then
    WAS_RUNNING=1
    echo "🔄 Zamykam działającą starszą wersję JARVIS przed aktualizacją..."
    pkill -TERM -f "([/]opt/JARVIS/|[J]ARVIS.*\.AppImage)" >/dev/null 2>&1 || true
    sleep 1
  fi

  run_priv apt-get update -qq || true
  if ! run_priv apt-get install -y --reinstall --allow-downgrades "$TMP_DIR/JARVIS.deb"; then
    echo "⚠ apt-get install zwrócił błąd — instaluję bezpośrednio przez dpkg -i..."
    run_priv dpkg -i "$TMP_DIR/JARVIS.deb" || run_priv apt-get install -f -y
  fi
  ensure_env_template
  install_colab_cli_best_effort
  install_desktop_control_best_effort "/opt/JARVIS/resources/scripts/jarvis-gnome-bridge"

  JARVIS_BIN=""
  for cand in /opt/JARVIS/jarvis-ai-assistant /usr/bin/jarvis-ai-assistant /opt/JARVIS/jarvis; do
    if [[ -x "$cand" ]]; then
      JARVIS_BIN="$cand"
      break
    fi
  done

  if [[ "$WAS_RUNNING" -eq 1 || "$AUTO_START" -eq 1 ]] && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]] && [[ -n "$JARVIS_BIN" ]]; then
    SANDBOX_FLAG=""
    if [[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" == "1" ]]; then
      SANDBOX_FLAG="--no-sandbox"
    fi
    nohup "$JARVIS_BIN" ${SANDBOX_FLAG:+"$SANDBOX_FLAG"} >/tmp/jarvis-desktop.log 2>&1 </dev/null &
    echo "🚀 Zaktualizowany JARVIS uruchomiony ($JARVIS_BIN)!"
  fi

  echo ""
  echo "✅ JARVIS Desktop (.deb) zainstalowany!"
  echo "   Uruchom z menu aplikacji jako „JARVIS AI” lub w terminalu: jarvis-ai-assistant"
  echo "   Wskazówka Google Colab: w oknie JARVIS kliknij „🔐 Zaloguj przez Google (1 klik — bez Client ID)”."
  exit 0
fi

# Tryb źródłowy (pełne repozytorium: Desktop + serwer Live Voice :3230 + QR Sync na Android APK)
if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  run_priv apt-get update -qq
  run_priv apt-get install -y git curl ca-certificates
fi

if [[ -d "$TARGET_DIR/.git" ]]; then
  echo "🔄 Aktualizacja istniejącego repozytorium w: $TARGET_DIR"
  git -C "$TARGET_DIR" fetch origin "$BRANCH"
  if [[ -z "$(git -C "$TARGET_DIR" status --porcelain)" ]]; then
    git -C "$TARGET_DIR" checkout "$BRANCH" >/dev/null 2>&1 || git -C "$TARGET_DIR" checkout -b "$BRANCH" "origin/$BRANCH"
    git -C "$TARGET_DIR" pull --ff-only origin "$BRANCH"
  else
    echo "⚠ Wykryto lokalne niezapisane zmiany w $TARGET_DIR — pomijam git pull, zachowuję Twoje pliki."
  fi
else
  echo "📥 Klonowanie JARVIS ($BRANCH) do: $TARGET_DIR"
  git clone --branch "$BRANCH" "$REPO_URL" "$TARGET_DIR"
fi

cd "$TARGET_DIR"
bash scripts/bootstrap-ubuntu.sh --install

if [[ ! -d "$TARGET_DIR/node_modules" ]]; then
  npm ci
fi

if [[ "$NO_BUILD" -eq 0 ]]; then
  echo "🔨 Budowanie produkcyjnego pakietu JARVIS..."
  npm run build
fi

ensure_env_template
install_colab_cli_best_effort
install_desktop_control_best_effort "$TARGET_DIR/scripts/jarvis-gnome-bridge"

if [[ "$NO_SHORTCUT" -eq 0 && -x "$TARGET_DIR/scripts/start-jarvis-live.sh" ]]; then
  "$TARGET_DIR/scripts/start-jarvis-live.sh" --install-shortcut || true
fi

echo ""
echo "======================================================================"
echo "✅ JARVIS v$(node -e 'console.log(require("./package.json").version)') GOTOWY NA UBUNTU!"
echo "======================================================================"
echo "1. Uruchom PC + parowanie z telefonem Android APK:"
echo "   cd \"$TARGET_DIR\" && ./scripts/start-jarvis-live.sh --lan"
echo "2. Logowanie Google (Colab + Drive + Gemini — bez Client ID):"
echo "   W aplikacji kliknij „🔐 Zaloguj przez Google (1 klik — bez Client ID)”."
echo "3. Synchronizacja z Android APK:"
echo "   Zeskanuj kod QR z ekranu JARVIS — automatycznie skopiuje Colab, Kaggle i klucze z ~/.config/jarvis/.env."
echo "======================================================================"

if [[ "$AUTO_START" -eq 1 ]]; then
  exec "$TARGET_DIR/scripts/start-jarvis-live.sh" --lan
fi
