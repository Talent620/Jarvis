#!/usr/bin/env bash
set -euo pipefail

UUID="jarvis-gnome-bridge@talent620.github.io"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"

mkdir -p "${DEST_DIR}"
cp -f "${SRC_DIR}/metadata.json" "${DEST_DIR}/metadata.json"
cp -f "${SRC_DIR}/extension.js" "${DEST_DIR}/extension.js"

echo "Zainstalowano pliki rozszerzenia w: ${DEST_DIR}"
if command -v gnome-extensions >/dev/null 2>&1; then
  gnome-extensions enable "${UUID}" || echo "Uwaga: uruchom ponownie sesję GNOME (wyloguj i zaloguj), aby GNOME Shell załadował nowe rozszerzenie."
else
  echo "Brak polecenia gnome-extensions — po ponownym zalogowaniu włącz rozszerzenie JARVIS GNOME Bridge."
fi
