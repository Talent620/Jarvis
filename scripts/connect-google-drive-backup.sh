#!/usr/bin/env bash
# JARVIS 7.0 — Jednorazowe podłączenie Google Drive do automatycznej kopii w chmurze (rclone).
# Użycie: bash ~/Jarvis-latest/scripts/connect-google-drive-backup.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if ! command -v rclone >/dev/null 2>&1; then
  echo "❌ Brak rclone. Zainstaluj: sudo apt-get update && sudo apt-get install -y rclone"
  exit 1
fi

echo "▶ Konfiguruję połączenie z Twoim Dyskiem Google (scope: drive.file — bezpieczny dostęp tylko do plików JARVIS-a)..."
echo "   Za chwilę otworzy się przeglądarka, żeby zalogować się na Twoje konto Google."
rclone config delete gdrive >/dev/null 2>&1 || true
rclone config create gdrive drive scope drive.file

echo "▶ Tworzę folder JARVIS_IMMORTAL_BACKUP na Dysku Google..."
rclone mkdir gdrive:JARVIS_IMMORTAL_BACKUP

echo "▶ Wysyłam pierwszą pełną kopię JARVIS 7.0 na Dysk Google..."
node "$REPO_DIR/scripts/cloud-sync.mjs" --reason gdrive-connected

echo "✅ Gotowe! Od teraz każde wdrożenie i commit zaktualizują także Twój Dysk Google!"
