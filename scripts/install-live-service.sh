#!/usr/bin/env bash
# JARVIS LIVE — Instalator i weryfikator stałej usługi systemowej (systemd --user, autostart po restarcie).
# Użycie:
#   bash scripts/install-live-service.sh              # instaluje i uruchamia usługę
#   bash scripts/install-live-service.sh --status     # pokazuje status usługi i /api/health
#   bash scripts/install-live-service.sh --verify     # restartuje usługę i sprawdza gotowość po starcie
#   bash scripts/install-live-service.sh --uninstall  # zatrzymuje i usuwa usługę
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UNIT_NAME="jarvis-live.service"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
NODE_BIN="$(command -v node || true)"
PORT="${JARVIS_LIVE_PORT:-3230}"
MODE="${1:---install}"

probe_health() {
  local tries="${1:-15}"
  for _ in $(seq 1 "$tries"); do
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" 2>/dev/null; then
      echo ""
      return 0
    fi
    sleep 0.4
  done
  return 1
}

case "$MODE" in
  --uninstall)
    systemctl --user disable --now "$UNIT_NAME" 2>/dev/null || true
    rm -f "$UNIT_DIR/$UNIT_NAME"
    systemctl --user daemon-reload 2>/dev/null || true
    echo "✅ Usunięto usługę $UNIT_NAME."
    exit 0
    ;;
  --status)
    systemctl --user status "$UNIT_NAME" --no-pager || true
    echo "--- /api/health ---"
    probe_health 3 || echo "⚠️  Endpoint http://127.0.0.1:${PORT}/api/health nie odpowiada."
    exit 0
    ;;
  --verify)
    echo "🔄 Restartuję $UNIT_NAME w celu weryfikacji automatycznego startu i odtworzenia SQLite..."
    systemctl --user restart "$UNIT_NAME"
    if probe_health 20; then
      echo "✅ Usługa $UNIT_NAME wstała poprawnie i odpowiada na porcie ${PORT}."
      exit 0
    else
      echo "❌ Usługa $UNIT_NAME nie potwierdziła gotowości. Sprawdź logi: journalctl --user -u $UNIT_NAME -n 40" >&2
      exit 1
    fi
    ;;
  --install|*)
    if [ -z "$NODE_BIN" ]; then
      echo "❌ Nie znaleziono binarki node w PATH. Zainstaluj Node.js >= 22." >&2
      exit 1
    fi
    mkdir -p "$UNIT_DIR"
    sed \
      -e "s|%h/Talent620/Jarvis|$ROOT|g" \
      -e "s|/usr/bin/env node|$NODE_BIN|g" \
      -e "s|JARVIS_LIVE_PORT=3230|JARVIS_LIVE_PORT=${PORT}|g" \
      "$ROOT/deploy/systemd/$UNIT_NAME" > "$UNIT_DIR/$UNIT_NAME"

    echo "📝 Zapisano unit: $UNIT_DIR/$UNIT_NAME"
    if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
      systemctl --user daemon-reload
      systemctl --user enable --now "$UNIT_NAME"
      if probe_health 20; then
        echo "✅ Usługa $UNIT_NAME zainstalowana, włączona przy starcie i działa na 127.0.0.1:${PORT}."
        echo "ℹ️  Aby usługa startowała nawet przed zalogowaniem do GUI, wykonaj raz: sudo loginctl enable-linger $USER"
      else
        echo "⚠️  Unit zainstalowany, ale /api/health nie odpowiedział na czas. Sprawdź: journalctl --user -u $UNIT_NAME -n 40" >&2
        exit 1
      fi
    else
      echo "ℹ️  Brak aktywnej magistrali systemd --user w tej sesji (np. kontener/VM headless)."
      echo "    Plik usługi jest gotowy w $UNIT_DIR/$UNIT_NAME."
      echo "    Na fizycznym Ubuntu uruchom: systemctl --user daemon-reload && systemctl --user enable --now $UNIT_NAME"
    fi
    ;;
esac
