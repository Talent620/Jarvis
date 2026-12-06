#!/usr/bin/env bash
# ==============================================================================
# JARVIS Ubuntu & Android APK Master Doctor (1 komenda: audyt / setup / naprawa / ADB)
#
# Użycie:
#   ./scripts/jarvis-ubuntu-doctor.sh --check    # pełny raport Ubuntu + usługi + ADB
#   ./scripts/jarvis-ubuntu-doctor.sh --setup    # 1-komendowa konfiguracja Ubuntu + OMNI-PILOT + JARVIS Live
#   ./scripts/jarvis-ubuntu-doctor.sh --fix      # samonaprawa: lint, build, secret-scan, restart lokalnych usług
#   ./scripts/jarvis-ubuntu-doctor.sh --apk-adb [sciezka.apk] # instalacja APK + adb reverse dla telefonu po USB
# ==============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
MODE="${1:---check}"

usage() {
  cat <<'EOF'
JARVIS Ubuntu & Android APK Doctor

Użycie:
  ./scripts/jarvis-ubuntu-doctor.sh --check              Sprawdź środowisko Ubuntu, pakiety OMNI-PILOT, porty i ADB
  ./scripts/jarvis-ubuntu-doctor.sh --setup              Zainstaluj brakujące pakiety Ubuntu, zależności npm i zbuduj projekt
  ./scripts/jarvis-ubuntu-doctor.sh --fix                Bezpieczna samonaprawa: skan sekretów, build, weryfikacja usług
  ./scripts/jarvis-ubuntu-doctor.sh --apk-adb [apk]      Zainstaluj APK na telefonie po USB i ustaw mostek adb reverse
EOF
}

check_cmd() {
  local name="$1" role="$2"
  if command -v "$name" >/dev/null 2>&1; then
    printf '  ✅ %-14s %s (%s)\n' "$name" "$(command -v "$name")" "$role"
    return 0
  else
    printf '  ⚠️  %-14s BRAK (%s)\n' "$name" "$role"
    return 1
  fi
}

check_port() {
  local port="$1" label="$2"
  if curl -fsS --max-time 1 "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1 \
     || curl -fsS --max-time 1 "http://127.0.0.1:${port}/api/tags" >/dev/null 2>&1 \
     || curl -fsS --max-time 1 "http://127.0.0.1:${port}/health" >/dev/null 2>&1; then
    printf '  🟢 %-24s aktywny na 127.0.0.1:%s\n' "$label" "$port"
  else
    printf '  ⚪ %-24s wyłączony (port %s)\n' "$label" "$port"
  fi
}

run_check() {
  echo "=========================================================================="
  echo "🩺 JARVIS Ubuntu & Android APK Doctor — Raport Środowiska"
  echo "=========================================================================="
  echo "System: $(uname -srm) | Sesja: ${XDG_SESSION_TYPE:-nieznana} | Repo: $REPO_ROOT"
  echo ""
  echo "1) Rdzeń narzędzi:"
  check_cmd node "wymagane Node >=20" || true
  check_cmd npm "menedżer pakietów" || true
  check_cmd git "kontrola wersji" || true
  check_cmd python3 "skrypty / AT-SPI2" || true
  echo ""
  echo "2) Sterowanie pulpitem Ubuntu (OMNI-PILOT) i telefonem (ADB):"
  check_cmd xdotool "kursor / klawiatura X11" || true
  check_cmd wmctrl "okna Ubuntu" || true
  check_cmd playerctl "sterowanie mediami" || true
  check_cmd tesseract "OCR ekranu offline" || true
  check_cmd ollama "lokalny mózg AI" || true
  check_cmd adb "mostek USB do Android APK" || true
  echo ""
  echo "3) Aktywne lokalne usługi JARVIS:"
  check_port 11434 "Ollama (Lokalny LLM)"
  check_port 3210 "Site OS (Kreator Stron)"
  check_port 3220 "Jarvis Forge (Autopilot)"
  check_port 3230 "JARVIS Live Voice"
  if command -v xdg-mime >/dev/null 2>&1; then
    local handler
    handler="$(xdg-mime query default x-scheme-handler/jarvis-colab 2>/dev/null || true)"
    if [[ -n "$handler" ]]; then
      printf '  ✅ %-24s zarejestrowany (%s)\n' "Deep-link jarvis-colab://" "$handler"
    else
      printf '  ℹ️  %-24s niezarejestrowany (zainstaluj JARVIS.deb dla 1-klik z przeglądarki)\n' "Deep-link jarvis-colab://"
    fi
  fi
  echo ""
  if command -v adb >/dev/null 2>&1; then
    echo "4) Podłączone telefony Android (ADB):"
    adb devices -l | sed 's/^/  /' || true
  fi
  echo "=========================================================================="
  echo "Wskazówka: użyj --setup (instalacja), --fix (samonaprawa) lub --apk-adb (telefon USB)."
}

run_setup() {
  echo "🚀 Konfiguracja środowiska Ubuntu dla JARVIS (OMNI-PILOT + Live + Forge)..."
  if [[ "$(uname -s)" == "Linux" ]] && command -v apt-get >/dev/null 2>&1; then
    local sudo_cmd=()
    [[ "${EUID:-$(id -u)}" -eq 0 ]] || sudo_cmd=(sudo)
    "${sudo_cmd[@]}" apt-get update -qq
    "${sudo_cmd[@]}" apt-get install -y \
      xdotool wmctrl playerctl tesseract-ocr tesseract-ocr-pol adb curl jq python3-gi gir1.2-atspi-2.0 || true
  fi
  if [[ -x "$REPO_ROOT/scripts/bootstrap-ubuntu.sh" ]]; then
    bash "$REPO_ROOT/scripts/bootstrap-ubuntu.sh" --project-only
  else
    (cd "$REPO_ROOT" && npm ci && npm run build)
  fi
  echo "✅ Środowisko Ubuntu gotowe! Uruchom: ./scripts/start-jarvis-live.sh --lan"
}

run_fix() {
  echo "🩹 Autonomiczna samonaprawa repozytorium i usług JARVIS..."
  cd "$REPO_ROOT"
  rm -rf node_modules/.vite
  node scripts/secret-scan.mjs --all
  npm run lint
  npm run build
  echo "✅ Kod i build JARVIS-a zweryfikowane (0 błędów)."
  if command -v systemctl >/dev/null 2>&1 && systemctl --user list-unit-files jarvis-live.service >/dev/null 2>&1; then
    echo "🔄 Restartuję usługę użytkownika jarvis-live.service…"
    systemctl --user restart jarvis-live.service || true
  fi
  run_check
}

run_apk_adb() {
  if ! command -v adb >/dev/null 2>&1; then
    echo "❌ Brak pakietu adb. Zainstaluj go komendą: ./scripts/jarvis-ubuntu-doctor.sh --setup" >&2
    exit 1
  fi
  local dev_count
  dev_count="$(adb devices | awk 'NR>1 && $2=="device" {c++} END {print c+0}')"
  if [[ "$dev_count" -lt 1 ]]; then
    echo "⚠️  Nie wykryto podłączonego telefonu Android z włączonym Debugowaniem USB." >&2
    adb devices -l
    exit 1
  fi
  local apk_path="${2:-}"
  if [[ -n "$apk_path" ]]; then
    if [[ ! -f "$apk_path" ]]; then
      echo "❌ Nie znaleziono pliku APK: $apk_path" >&2
      exit 1
    fi
    echo "📦 Instaluję APK ($apk_path) na telefonie przez ADB…"
    adb install -r "$apk_path"
  fi
  echo "🔗 Ustawiam szybki tunel USB (adb reverse) dla Live (:3230), Forge (:3220), Site OS (:3210) i Ollamy (:11434)…"
  adb reverse tcp:3230 tcp:3230 || true
  adb reverse tcp:3220 tcp:3220 || true
  adb reverse tcp:3210 tcp:3210 || true
  adb reverse tcp:11434 tcp:11434 || true
  echo "✅ Gotowe! Telefon ma teraz bezpośredni dostęp 0 ms do usług Ubuntu pod 127.0.0.1."
}

case "$MODE" in
  --check) run_check ;;
  --setup) run_setup ;;
  --fix) run_fix ;;
  --apk-adb) run_apk_adb "$@" ;;
  -h|--help) usage ;;
  *) echo "❌ Nieznana opcja: $MODE" >&2; usage; exit 2 ;;
esac
