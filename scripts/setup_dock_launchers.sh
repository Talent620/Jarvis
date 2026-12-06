#!/usr/bin/env bash
# Skrypt instalujący skróty agentów na lewym pasku Docka GNOME
# ASUS K53 / AMD A6-3420M / Ubuntu 22.04 LTS

set -euo pipefail

APPS_DIR="$HOME/.local/share/applications"
mkdir -p "$APPS_DIR"
export PATH="$HOME/.local/bin:$PATH"

echo "=== [1/4] Sprawdzanie dostępności narzędzi w systemie ==="
check_tool() {
    local name="$1"
    local bin="$2"
    if command -v "$bin" >/dev/null 2>&1; then
        echo "  [✓] $name: zainstalowany ($(command -v "$bin"))"
    else
        echo "  [✗] $name: NIEZAINSTALOWANY (brak w PATH)"
    fi
}

check_tool "OpenAI Codex" "codex"
check_tool "Claude Code" "claude"
check_tool "Aider" "aider"
echo "  [i] Google Antigravity: CPU brak AVX -> Dedykowany Web Dashboard"
echo "  [i] Gemini AI Studio: Web Dashboard"

echo
echo "=== [2/4] Kopiowanie launcherów do $APPS_DIR ==="
cp launcher/jarvis-*.desktop "$APPS_DIR/"
chmod +x "$APPS_DIR"/jarvis-*.desktop

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" 2>/dev/null || true
fi

echo
echo "=== [3/4] Kopia zapasowa konfiguracji Docka GNOME ==="
CURRENT_FAVORITES=$(gsettings get org.gnome.shell favorite-apps 2>/dev/null || echo "[]")
BACKUP_FILE="$HOME/.gnome_dock_favorites.backup_$(date +%Y%m%d_%H%M%S)"
echo "$CURRENT_FAVORITES" > "$BACKUP_FILE"
echo "  Kopia zapisana w: $BACKUP_FILE"

echo
echo "=== [4/4] Aktualizacja lewego docka (GNOME favorite-apps) ==="
python3 - << 'EOF'
import subprocess
import ast
import sys

new_apps = [
    "jarvis-codex.desktop",
    "jarvis-antigravity.desktop",
    "jarvis-claude.desktop",
    "jarvis-gemini.desktop",
    "jarvis-aider.desktop"
]

try:
    raw = subprocess.check_output(["gsettings", "get", "org.gnome.shell", "favorite-apps"]).decode().strip()
    current = ast.literal_eval(raw)
    if not isinstance(current, list):
        current = []
except Exception:
    current = []

added = []
for app in new_apps:
    if app not in current:
        current.append(app)
        added.append(app)

formatted = "[" + ", ".join(f"'{x}'" for x in current) + "]"
try:
    subprocess.check_call(["gsettings", "set", "org.gnome.shell", "favorite-apps", formatted])
    if added:
        print(f"  Pomyślnie dodano do Docka: {added}")
    else:
        print("  Wszystkie skróty były już obecne w Docku.")
except Exception as err:
    print(f"  Ostrzeżenie: Nie udało się zaktualizować gsettings: {err}", file=sys.stderr)
EOF

echo
echo "Konfiguracja Docka ukończona pomyślnie."
