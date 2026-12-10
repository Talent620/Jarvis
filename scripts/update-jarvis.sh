#!/usr/bin/env bash
set -euo pipefail

# JARVIS — Bezpieczna 1-poleceniowa aktualizacja Desktop/Ubuntu (z zachowaniem brudnych zmian w stash)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BRANCH="main"
AUTO_START=0

while [ $# -gt 0 ]; do
  case "$1" in
    --start)
      AUTO_START=1
      shift
      ;;
    --branch)
      BRANCH="${2:-main}"
      shift 2
      ;;
    *)
      shift
      ;;
  esac
done

cd "$REPO_ROOT"
echo "🔄 JARVIS Updater — katalog: $REPO_ROOT (gałąź docelowa: $BRANCH)"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "❌ Katalog $REPO_ROOT nie jest repozytorium Git."
  exit 1
fi

STASHED=0
if [ -n "$(git status --porcelain)" ]; then
  STASH_MSG="jarvis-auto-update-$(date +%Y%m%d-%H%M%S)"
  echo "📦 Zapisuję niezapisane zmiany lokalne do git stash ($STASH_MSG)..."
  git stash push -u -m "$STASH_MSG"
  STASHED=1
fi

echo "⬇ Pobieram najnowszą wersję z origin/$BRANCH..."
git fetch origin "$BRANCH"
CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD || echo "")"
if [ "$CURRENT_BRANCH" != "$BRANCH" ]; then
  git checkout "$BRANCH"
fi
git pull --ff-only origin "$BRANCH"

if [ -f package-lock.json ]; then
  echo "📦 Instaluję zależności (npm ci)..."
  npm ci
else
  echo "📦 Instaluję zależności (npm install)..."
  npm install
fi

echo "🏗 Buduję paczkę produkcyjną JARVIS (npm run build)..."
npm run build

if [ -x "$REPO_ROOT/scripts/jarvis-ubuntu-doctor.sh" ]; then
  echo "🩺 Uruchamiam kontrolę systemu (jarvis-ubuntu-doctor.sh --check)..."
  "$REPO_ROOT/scripts/jarvis-ubuntu-doctor.sh" --check || true
fi

# Aktualizuj JARVIS GNOME Bridge (sterowanie oknami na Wayland) — tylko w przestrzeni użytkownika, best-effort.
if command -v gnome-shell >/dev/null 2>&1 && [ -f "$REPO_ROOT/scripts/jarvis-gnome-bridge/install.sh" ]; then
  echo "🪟 Aktualizuję JARVIS GNOME Bridge (okna, monitory, przyciąganie)..."
  bash "$REPO_ROOT/scripts/jarvis-gnome-bridge/install.sh" || echo "ℹ Mostek GNOME pominięty — uruchom ręcznie: bash scripts/jarvis-gnome-bridge/install.sh"
fi

if [ "$STASHED" -eq 1 ]; then
  echo "ℹ Twoje poprzednie niezapisane zmiany są bezpieczne w: git stash list"
fi

echo "✅ JARVIS zaktualizowany do: $(git rev-parse --short HEAD) ($(node -p "require('./package.json').version" 2>/dev/null || echo 'unknown'))"

if [ "$AUTO_START" -eq 1 ]; then
  echo "🚀 Uruchamiam serwer JARVIS Live Voice w trybie LAN + Tailscale..."
  exec "$REPO_ROOT/scripts/start-jarvis-live.sh" --lan
fi
