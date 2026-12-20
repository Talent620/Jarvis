#!/usr/bin/env bash
# JARVIS 7.0 — Instalator usługi systemd --user (cichy start w zasobniku systemowym --tray + auto-restart)
set -euo pipefail

UNIT_DIR="$HOME/.config/systemd/user"
UNIT_FILE="$UNIT_DIR/jarvis.service"
LAUNCHER="$HOME/.local/bin/jarvis-start"
REPO_DIR="${1:-/home/ubuntu/Jarvis-latest}"

mkdir -p "$UNIT_DIR" "$HOME/.local/bin" /dev/shm/jarvis-runtime
chmod 700 /dev/shm/jarvis-runtime 2>/dev/null || true

if [ -f "$REPO_DIR/scripts/ubuntu-jarvis-launcher.sh" ]; then
  cp "$REPO_DIR/scripts/ubuntu-jarvis-launcher.sh" "$LAUNCHER"
  chmod +x "$LAUNCHER"
fi

cat > "$UNIT_FILE" <<EOF
[Unit]
Description=JARVIS 7.0 Autonomous Assistant (Sovereign OS Tray Daemon)
After=graphical-session.target pipewire.service wireplumber.service
PartOf=graphical-session.target

[Service]
Type=simple
Environment=DISPLAY=:0
Environment=JARVIS_REPO_DIR=$REPO_DIR
ExecStartPre=/bin/mkdir -p /dev/shm/jarvis-runtime
ExecStart=$LAUNCHER --tray
Restart=on-failure
RestartSec=4
StandardOutput=append:/dev/shm/jarvis-runtime/jarvis-systemd.log
StandardError=append:/dev/shm/jarvis-runtime/jarvis-systemd.log

[Install]
WantedBy=graphical-session.target
EOF

echo "✅ Zapisano jednostkę systemd --user: $UNIT_FILE"
if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload || true
  echo "ℹ️ Aby włączyć autostart przez systemd zamiast skryptu LXQt:"
  echo "   systemctl --user enable --now jarvis.service"
fi
