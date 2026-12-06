#!/usr/bin/env bash
set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_ROOT="${XDG_STATE_HOME:-$HOME/.local/state}/jarvis-cloud-desktop"
LOG_ROOT="$STATE_ROOT/logs"
PID_ROOT="$STATE_ROOT/pids"
COLAB_CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}/jarvis/cloud-desktop-colab.env"
SYSTEMD_UNIT="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/jarvis-cloud-desktop.service"
UI_PORT="${JARVIS_UI_PORT:-4173}"
LIVE_PORT="${JARVIS_LIVE_PORT:-3230}"
FORGE_PORT="${FORGE_PORT:-3220}"
PRIVATE_PORT="${CLOUDPC_PRIVATE_PROXY_PORT:-4174}"
CLOUDPC_BUILD_MARKER="$REPO_ROOT/dist/cloud-desktop-build.json"
MAX_RESTARTS=3
WINDOW_SECONDS=300

mkdir -p "$LOG_ROOT" "$PID_ROOT"
chmod 700 "$STATE_ROOT" "$LOG_ROOT" "$PID_ROOT"

usage() {
  cat <<'EOF'
Jarvis Cloud Desktop — lokalny launcher

Użycie: scripts/jarvis-cloud-desktop.sh {start|status|stop|logs|doctor|install-autostart|pair-code|serve-private|unserve-private|watch}

start              uruchamia lokalny Forge, Live Voice i UI (bez GPU/tunelu publicznego)
status             pokazuje stan lokalnych usług i konfigurację Colaba bez sekretów
stop               zatrzymuje wyłącznie procesy uruchomione przez ten launcher
doctor             sprawdza wymagania bez uruchamiania usług
logs [service]     pokazuje i śledzi logi (ui|forge|live|private|all)
install-autostart  instaluje usługę systemd użytkownika
serve-private      wystawia UI i API tylko w tailnecie przez Tailscale Serve + HTTPS
unserve-private    wyłącza wyłącznie trasę Tailscale Serve utworzoną dla Jarvis
pair-code          generuje jednorazowy kod parowania panelu Cloud Control (10 min)
connect-colab      pobiera ukryty kod parowania i zapisuje go lokalnie z trybem 0600
disconnect-colab   usuwa wyłącznie lokalny plik parowania Colab
watch              tryb usługi systemd z ograniczonym watchdogiem
EOF
}

load_colab_config() {
  [[ -f "$COLAB_CONFIG" && ! -L "$COLAB_CONFIG" ]] || return 0
  local owner mode key value
  owner="$(stat -c '%u' "$COLAB_CONFIG" 2>/dev/null || echo invalid)"
  mode="$(stat -c '%a' "$COLAB_CONFIG" 2>/dev/null || echo invalid)"
  if [[ "$owner" != "$(id -u)" || ! "$mode" =~ ^[0-7]{3,4}$ ]] || (( (8#$mode & 077) != 0 )); then
    echo "Ostrzeżenie: ignoruję parowanie Colab, ponieważ plik nie należy do bieżącego użytkownika lub ma zbyt szerokie uprawnienia." >&2
    return 0
  fi
  while IFS='=' read -r key value || [[ -n "$key$value" ]]; do
    case "$key" in
      JARVIS_COLAB_URL)
        [[ "$value" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ || "$value" =~ ^http://(127\.0\.0\.1|localhost)(:[0-9]+)?$ ]] && export JARVIS_COLAB_URL="$value"
        ;;
      JARVIS_COLAB_TOKEN)
        [[ "$value" =~ ^[A-Za-z0-9._~-]{24,}$ ]] && export JARVIS_COLAB_TOKEN="$value"
        ;;
      JARVIS_COLAB_MAX_CU)
        [[ "$value" =~ ^[0-9]+([.][0-9]+)?$ ]] && export JARVIS_COLAB_MAX_CU="$value"
        ;;
      ""|\#*) ;;
      *) echo "Ostrzeżenie: ignoruję nieobsługiwane pole w lokalnym pliku Colab." >&2 ;;
    esac
  done <"$COLAB_CONFIG"
}

load_colab_config

health_ok() {
  curl -fsS --max-time 2 "$1" >/dev/null 2>&1
}

port_open() {
  if command -v ss >/dev/null 2>&1; then
    ss -ltn "sport = :$1" 2>/dev/null | tail -n +2 | grep -q .
  else
    return 1
  fi
}

pid_file() { printf '%s/%s.pid' "$PID_ROOT" "$1"; }
log_file() { printf '%s/%s.log' "$LOG_ROOT" "$1"; }

owned_process() {
  local name="$1" pid_file_path pid cmdline
  pid_file_path="$(pid_file "$name")"
  [[ -r "$pid_file_path" ]] || return 1
  pid="$(cat "$pid_file_path" 2>/dev/null || true)"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  cmdline="$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null || true)"
  case "$name" in
    forge) [[ "$cmdline" == *"$REPO_ROOT/forge/server.mjs"* || "$cmdline" == *"forge/server.mjs"* ]] ;;
    live) [[ "$cmdline" == *"$REPO_ROOT/live-voice/server.mjs"* || "$cmdline" == *"live-voice/server.mjs"* ]] ;;
    ui) [[ "$cmdline" == *"vite preview"* && "$cmdline" == *"$REPO_ROOT"* ]] ;;
    private) [[ "$cmdline" == *"$REPO_ROOT/scripts/cloudpc-private-proxy.mjs"* ]] ;;
    control) [[ "$cmdline" == *"$REPO_ROOT/scripts/cloudpc-control-server.mjs"* ]] ;;
    *) return 1 ;;
  esac
}

repo_build_in_progress() {
  local pid proc_cwd
  command -v pgrep >/dev/null 2>&1 || return 1
  while IFS= read -r pid; do
    [[ "$pid" =~ ^[0-9]+$ && "$pid" != "$$" ]] || continue
    proc_cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
    [[ "$proc_cwd" == "$REPO_ROOT" ]] && return 0
  done < <(pgrep -f '[n]pm run build|[t]sc -b|[v]ite build' 2>/dev/null || true)
  return 1
}

wait_for_repo_build() {
  local elapsed=0
  echo "Wykryto build Jarvisa w toku; nie uruchamiam drugiego. Czekam na jego wynik..."
  while repo_build_in_progress && (( elapsed < 300 )); do
    sleep 1
    elapsed=$((elapsed + 1))
  done
  if [[ -s "$REPO_ROOT/dist/index.html" ]]; then
    echo "Build Jarvisa zakończony; używam dist/index.html."
    return 0
  fi
  echo "BŁĄD: build Jarvisa nie zakończył się poprawnie lub przekroczył 300 s. Sprawdź log builda." >&2
  return 1
}

build_cloud_desktop() {
  echo "Buduję prywatny interfejs Cloud Desktop (bez aktywacji licencyjnej domyślnie)..."
  (cd "$REPO_ROOT" && npm run build:cloud-desktop)
  [[ -f "$CLOUDPC_BUILD_MARKER" ]] || {
    echo "BŁĄD: build nie utworzył znacznika trybu Cloud Desktop." >&2
    return 1
  }
}

start_one() {
  local name="$1" port="$2" url="$3"; shift 3
  local pid_path log_path pid
  pid_path="$(pid_file "$name")"
  log_path="$(log_file "$name")"
  if health_ok "$url"; then
    echo "OK: $name już odpowiada na $url"
    return 0
  fi
  if port_open "$port"; then
    echo "BŁĄD: port $port jest zajęty, ale oczekiwana usługa $name nie odpowiada. Nie nadpisuję procesu." >&2
    return 1
  fi
  if owned_process "$name"; then
    echo "Ponawiam oczekiwanie na usługę $name (PID $(cat "$pid_path"))..."
  else
    rm -f -- "$pid_path"
    (
      cd "$REPO_ROOT"
      nohup "$@" >>"$log_path" 2>&1 </dev/null &
      echo $! >"$pid_path"
    )
    chmod 600 "$pid_path" "$log_path"
    # Give env/nohup time to exec the service before validating its command line.
    sleep 0.2
  fi
  local attempt=0
  for _ in {1..30}; do
    attempt=$((attempt + 1))
    if health_ok "$url"; then
      echo "OK: $name działa na $url"
      return 0
    fi
    if ! owned_process "$name"; then
      pid="$(cat "$pid_path" 2>/dev/null || true)"
      if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null && (( attempt < 5 )); then
        sleep 0.2
        continue
      fi
      echo "BŁĄD: proces $name zakończył się. Log: $log_path" >&2
      return 1
    fi
    sleep 0.5
  done
  echo "BŁĄD: timeout startu $name. Log: $log_path" >&2
  return 1
}

start_services() {
  [[ -x "$REPO_ROOT/node_modules/.bin/vite" ]] || {
    echo "Brak node_modules. Uruchom npm ci w $REPO_ROOT." >&2
    return 1
  }
  if [[ ! -f "$REPO_ROOT/dist/index.html" || ! -f "$CLOUDPC_BUILD_MARKER" ]]; then
    if repo_build_in_progress; then
      wait_for_repo_build
      [[ -f "$CLOUDPC_BUILD_MARKER" ]] || build_cloud_desktop
    else
      build_cloud_desktop
    fi
  fi
  start_one forge "$FORGE_PORT" "http://127.0.0.1:$FORGE_PORT/api/health" \
    env FORGE_PORT="$FORGE_PORT" node "$REPO_ROOT/forge/server.mjs"
  start_one live "$LIVE_PORT" "http://127.0.0.1:$LIVE_PORT/api/health" \
    env JARVIS_LIVE_PORT="$LIVE_PORT" node "$REPO_ROOT/live-voice/server.mjs"
  start_one ui "$UI_PORT" "http://127.0.0.1:$UI_PORT/" \
    "$REPO_ROOT/node_modules/.bin/vite" preview --host 127.0.0.1 --port "$UI_PORT" --strictPort
  start_one control "${CLOUDPC_CONTROL_PORT:-4175}" "http://127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175}/_cloudpc/control/health" \
    env CLOUDPC_CONTROL_PORT="${CLOUDPC_CONTROL_PORT:-4175}" node "$REPO_ROOT/scripts/cloudpc-control-server.mjs"
  start_one private "$PRIVATE_PORT" "http://127.0.0.1:$PRIVATE_PORT/_cloudpc/health" \
    env CLOUDPC_PRIVATE_PROXY_PORT="$PRIVATE_PORT" CLOUDPC_CONTROL_PORT="${CLOUDPC_CONTROL_PORT:-4175}" JARVIS_UI_PORT="$UI_PORT" FORGE_PORT="$FORGE_PORT" JARVIS_LIVE_PORT="$LIVE_PORT" \
    node "$REPO_ROOT/scripts/cloudpc-private-proxy.mjs"
  if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]] && command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://127.0.0.1:$UI_PORT/" >/dev/null 2>&1 || true
  fi
  echo "JARVIS Cloud Desktop: http://127.0.0.1:$UI_PORT/"
  echo "ARTUR CLOUD CONTROL: http://127.0.0.1:$PRIVATE_PORT/"
  echo "Cloud Control API:    http://127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175}/_cloudpc/control/health"
  echo "Forge (loopback):     http://127.0.0.1:$FORGE_PORT/api/health"
  echo "Live Voice (loopback): http://127.0.0.1:$LIVE_PORT/api/health"
  echo "Colab GPU nie jest uruchamiany przez launcher."
}

stop_one() {
  local name="$1" pid_path pid
  pid_path="$(pid_file "$name")"
  if ! owned_process "$name"; then
    rm -f -- "$pid_path"
    echo "STOP: $name nie jest procesem launchera"
    return 0
  fi
  pid="$(cat "$pid_path")"
  kill -TERM "$pid" 2>/dev/null || true
  for _ in {1..20}; do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f -- "$pid_path"
      echo "STOP: $name zakończony"
      return 0
    fi
    sleep 0.25
  done
  if owned_process "$name"; then
    kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f -- "$pid_path"
  echo "STOP: wysłano sygnał zakończenia do $name"
}

status() {
  for pair in "forge:$FORGE_PORT/api/health" "live:$LIVE_PORT/api/health" "ui:$UI_PORT/"; do
    name="${pair%%:*}"; path="${pair#*:}"
    if health_ok "http://127.0.0.1:$path"; then
      printf 'online  %-6s http://127.0.0.1:%s\n' "$name" "${path%%/*}"
    else
      printf 'offline %-6s port=%s\n' "$name" "${path%%/*}"
    fi
  done
  if health_ok "http://127.0.0.1:$PRIVATE_PORT/_cloudpc/health"; then
    echo "online  private proxy / Cloud Control 127.0.0.1:$PRIVATE_PORT"
  else
    echo "offline private 127.0.0.1:$PRIVATE_PORT"
  fi
  if health_ok "http://127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175}/_cloudpc/control/health"; then
    echo "online  control API 127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175}"
  else
    echo "offline control API 127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175} (instaluj: npm run jarvis:cloud-desktop -- install-autostart)"
  fi
  if [[ -n "${JARVIS_COLAB_URL:-}" && -n "${JARVIS_COLAB_TOKEN:-}" ]]; then
    echo "Colab  skonfigurowany (status sieci sprawdź przez Jarvis → Ustawienia → Colab); token ukryty"
  else
    echo "Colab  niepodłączony; lokalny Jarvis działa bez GPU"
  fi
  if command -v tailscale >/dev/null 2>&1; then
    local ts_version ts_status ts_summary
    ts_version="$(tailscale version 2>/dev/null | head -n 1 || true)"
    if ts_status="$(tailscale status --json 2>/dev/null)"; then
      ts_summary="$(printf '%s' "$ts_status" | python3 -c 'import json,sys; d=json.load(sys.stdin); s=d.get("Self",{}); p=d.get("Peer",{}); print((str(s.get("DNSName", "unknown")).rstrip(".")), sum(1 for x in p.values() if x.get("Online")))' 2>/dev/null || true)"
      echo "S22    Tailscale ${ts_version:-zainstalowany}; stan tailnetu: ${ts_summary:-nieznany} (host, aktywne peer-y); Serve: $(private_serve_status | grep -q "127.0.0.1:$PRIVATE_PORT" && echo aktywny || echo nieaktywny)"
    else
      echo "S22    Tailscale ${ts_version:-zainstalowany}, ale brak aktywnego logowania do tailnetu"
    fi
  else
    echo "S22    brak Tailscale; zdalny panel prywatny nie jest skonfigurowany"
  fi
}

doctor() {
  local failed=0
  check() { if eval "$2" >/dev/null 2>&1; then echo "OK   $1"; else echo "BRAK $1"; failed=1; fi; }
  check "Node.js 22+" '[[ $(node -p "Number(process.versions.node.split(\".\")[0])") -ge 22 ]]'
  check "npm" 'command -v npm'
  check "Git" 'command -v git'
  check "curl" 'command -v curl'
  check "zależności npm" '[[ -x "$REPO_ROOT/node_modules/.bin/vite" ]]'
  check "zbudowane UI" '[[ -f "$REPO_ROOT/dist/index.html" ]]'
  check "tryb Cloud Desktop bez klucza" '[[ -f "$CLOUDPC_BUILD_MARKER" ]]'
  check "UI preview loopback" 'health_ok "http://127.0.0.1:$UI_PORT/"'
  check "Forge loopback" 'health_ok "http://127.0.0.1:$FORGE_PORT/api/health"'
  check "Live Voice loopback" 'health_ok "http://127.0.0.1:$LIVE_PORT/api/health"'
  check "prywatny proxy loopback" 'health_ok "http://127.0.0.1:$PRIVATE_PORT/_cloudpc/health"'
  check "Cloud Control API" 'curl -fsS --max-time 2 "http://127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175}/_cloudpc/control/health"'
  if command -v nvidia-smi >/dev/null 2>&1; then nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null || true; else echo "INFO GPU laptop: brak nvidia-smi (worker Colab sprawdza GPU osobno)"; fi
  if command -v tailscale >/dev/null 2>&1; then echo "INFO S22: Tailscale zainstalowany; sprawdź tailnet i Serve ręcznie"; else echo "INFO S22: wymagane prywatne połączenie Tailscale, obecnie niedostępne"; fi
  return "$failed"
}

private_serve_status() {
  command -v tailscale >/dev/null 2>&1 || return 1
  tailscale serve status 2>/dev/null || true
}

serve_private() {
  if ! command -v tailscale >/dev/null 2>&1; then
    echo "Brak Tailscale CLI. Zainstaluj i zaloguj oba urządzenia do prywatnego tailnetu, potem ponów." >&2
    return 1
  fi
  local status_json dns_name
  if ! status_json="$(tailscale status --json 2>/dev/null)"; then
    echo "Tailscale nie jest połączony. Zaloguj laptop do tailnetu i ponów." >&2
    return 1
  fi
  dns_name="$(printf '%s' "$status_json" | python3 -c 'import json,sys; print(str(json.load(sys.stdin).get("Self",{}).get("DNSName", "")).rstrip("."))' 2>/dev/null || true)"
  if [[ ! "$dns_name" =~ \.ts\.net$ ]]; then
    echo "Tailscale nie zwrócił aktywnej nazwy MagicDNS *.ts.net. Nie włączam Serve." >&2
    return 1
  fi
  local current
  current="$(private_serve_status)"
  if [[ "$current" == *"127.0.0.1:$PRIVATE_PORT"* ]]; then
    echo "Prywatny panel już wskazuje na Jarvis proxy 127.0.0.1:$PRIVATE_PORT."
    return 0
  fi
  if [[ "$current" == *"proxy http://"* || "$current" == *"|--"* ]]; then
    echo "Tailscale Serve ma już inną konfigurację. Nie zmieniam jej; usuń konflikt ręcznie lub wybierz osobny tailnet." >&2
    return 1
  fi
  start_services
  start_one private "$PRIVATE_PORT" "http://127.0.0.1:$PRIVATE_PORT/_cloudpc/health" \
    env CLOUDPC_PRIVATE_PROXY_PORT="$PRIVATE_PORT" JARVIS_UI_PORT="$UI_PORT" FORGE_PORT="$FORGE_PORT" JARVIS_LIVE_PORT="$LIVE_PORT" \
    node "$REPO_ROOT/scripts/cloudpc-private-proxy.mjs"
  if ! tailscale serve --bg --https=443 "http://127.0.0.1:$PRIVATE_PORT"; then
    return 1
  fi
  if [[ -n "$dns_name" ]]; then
    echo "Panel Jarvis dostępny w tailnecie: https://$dns_name/"
  else
    echo "Tailscale Serve uruchomiony. Odczytaj prywatny adres przez: tailscale serve status"
  fi
  echo "To jest prywatny dostęp tailnet, nie Tailscale Funnel. Nie udostępniaj linku poza zaufanymi urządzeniami."
}

logs() {
  local selection="${2:-all}"
  local files=() name
  case "$selection" in
    all) for name in ui forge live private; do files+=("$(log_file "$name")"); done ;;
    ui|forge|live|private) files+=("$(log_file "$selection")") ;;
    *) echo "Nieznany log service: $selection (wybierz ui|forge|live|private|all)." >&2; return 2 ;;
  esac
  local existing=() file
  for file in "${files[@]}"; do [[ -f "$file" ]] && existing+=("$file"); done
  if (( ${#existing[@]} == 0 )); then
    echo "Brak logów wybranej usługi w $LOG_ROOT."
    return 0
  fi
  tail -n 100 -F -- "${existing[@]}"
}

unserve_private() {
  if ! command -v tailscale >/dev/null 2>&1; then
    echo "Brak Tailscale CLI; lokalny proxy pozostaje uruchomiony."
    return 0
  fi
  local current
  current="$(private_serve_status)"
  if [[ "$current" == *"127.0.0.1:$PRIVATE_PORT"* ]]; then
    tailscale serve --https=443 off
  else
    echo "Nie znaleziono trasy Jarvis Tailscale Serve; nie zmieniam konfiguracji."
  fi
}

connect_colab() {
  local pairing budget
  if [[ -t 0 ]]; then
    read -r -s -p "Wklej kod jarvis-colab:// (wartość nie będzie wyświetlona): " pairing
    printf '\n'
    read -r -p "Maksymalny budżet tej sesji Colab (CU, 1–120): " budget
  else
    IFS= read -r pairing || { echo "Brak kodu parowania Colab na stdin." >&2; return 2; }
    IFS= read -r budget || { echo "Brak limitu CU na stdin." >&2; unset pairing; return 2; }
  fi
  if ! printf '%s\n%s\n' "$pairing" "$budget" | python3 "$REPO_ROOT/scripts/store-colab-pairing.py"; then
    unset pairing
    unset budget
    return 1
  fi
  unset pairing
  unset budget
  load_colab_config
  if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 && systemctl --user is-active --quiet jarvis-cloud-desktop.service; then
    systemctl --user restart jarvis-cloud-desktop.service
  elif owned_process forge; then
    stop_one forge
    start_one forge "$FORGE_PORT" "http://127.0.0.1:$FORGE_PORT/api/health" \
      env FORGE_PORT="$FORGE_PORT" node "$REPO_ROOT/forge/server.mjs"
  else
    start_services
  fi
  echo "Colab zapisany. Forge użyje go wyłącznie w polityce allow_paid i z JARVIS_COLAB_MAX_CU."
}

disconnect_colab() {
  if [[ -L "$COLAB_CONFIG" ]]; then
    echo "Odmowa usunięcia: plik parowania jest dowiązaniem symbolicznym." >&2
    return 1
  fi
  rm -f -- "$COLAB_CONFIG"
  unset JARVIS_COLAB_URL JARVIS_COLAB_TOKEN JARVIS_COLAB_MAX_CU
  if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 && systemctl --user is-active --quiet jarvis-cloud-desktop.service; then
    systemctl --user restart jarvis-cloud-desktop.service
  elif owned_process forge; then
    stop_one forge
    start_one forge "$FORGE_PORT" "http://127.0.0.1:$FORGE_PORT/api/health" \
      env FORGE_PORT="$FORGE_PORT" node "$REPO_ROOT/forge/server.mjs"
  fi
  echo "Usunięto lokalne parowanie Colab; pozostałe usługi pozostają uruchomione."
}

install_autostart() {
  local unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  local config_dir="${XDG_CONFIG_HOME:-$HOME/.config}/jarvis"
  if [[ -L "$config_dir" ]]; then
    echo "Odmowa instalacji: katalog konfiguracji Jarvis jest dowiązaniem symbolicznym." >&2
    return 1
  fi
  mkdir -p "$config_dir"
  chmod 700 "$config_dir"
  mkdir -p "$unit_dir"
  if [[ ! -e "$unit_dir/jarvis-cloud-desktop.service" && ! -L "$unit_dir/jarvis-cloud-desktop.service" ]]; then
    cat >"$unit_dir/jarvis-cloud-desktop.service" <<EOF
[Unit]
Description=Jarvis Cloud Desktop local services
After=default.target

[Service]
Type=simple
Environment=PATH=$PATH
Environment=HOME=$HOME
Environment=XDG_CONFIG_HOME=${XDG_CONFIG_HOME:-$HOME/.config}
Environment=XDG_STATE_HOME=${XDG_STATE_HOME:-$HOME/.local/state}
ExecStart=/bin/bash $REPO_ROOT/scripts/jarvis-cloud-desktop.sh watch
ExecStop=/usr/bin/env JARVIS_SYSTEMD_EXEC_STOP=1 /bin/bash $REPO_ROOT/scripts/jarvis-cloud-desktop.sh stop
Restart=on-failure
RestartSec=10
TimeoutStopSec=15

[Install]
WantedBy=default.target
EOF
    chmod 600 "$unit_dir/jarvis-cloud-desktop.service"
  else
    echo "Zachowuję istniejący unit jarvis-cloud-desktop.service bez zmian."
  fi
  if [[ ! -e "$unit_dir/jarvis-cloud-control.service" && ! -L "$unit_dir/jarvis-cloud-control.service" ]]; then
    local node_bin; node_bin="$(command -v node)"
    cat >"$unit_dir/jarvis-cloud-control.service" <<EOF
[Unit]
Description=Jarvis Cloud Control local API
After=default.target

[Service]
Type=simple
Environment=PATH=$PATH
Environment=HOME=$HOME
Environment=XDG_CONFIG_HOME=${XDG_CONFIG_HOME:-$HOME/.config}
Environment=XDG_STATE_HOME=${XDG_STATE_HOME:-$HOME/.local/state}
ExecStart=$node_bin $REPO_ROOT/scripts/cloudpc-control-server.mjs
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$STATE_ROOT
ReadWritePaths=${XDG_CONFIG_HOME:-$HOME/.config}/jarvis
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
TimeoutStopSec=5

[Install]
WantedBy=default.target
EOF
    chmod 600 "$unit_dir/jarvis-cloud-control.service"
  else
    echo "Zachowuję istniejący jarvis-cloud-control.service bez zmian."
  fi
  if ! command -v systemctl >/dev/null 2>&1 || ! systemctl --user show-environment >/dev/null 2>&1; then
    echo "Utworzono unit, ale systemd --user nie jest dostępny w tej sesji: $unit_dir/jarvis-cloud-desktop.service"
    return 1
  fi
  systemctl --user daemon-reload
  systemctl --user enable --now jarvis-cloud-control.service
  if ! systemctl --user is-active --quiet jarvis-cloud-desktop.service; then
    systemctl --user enable --now jarvis-cloud-desktop.service
  fi
}

watchdog() {
  declare -a restart_times=()
  start_services
  while true; do
    sleep 15
    local missing=0
    health_ok "http://127.0.0.1:$FORGE_PORT/api/health" || missing=1
    health_ok "http://127.0.0.1:$LIVE_PORT/api/health" || missing=1
    health_ok "http://127.0.0.1:$UI_PORT/" || missing=1
    health_ok "http://127.0.0.1:${CLOUDPC_CONTROL_PORT:-4175}/_cloudpc/control/health" || missing=1
    health_ok "http://127.0.0.1:$PRIVATE_PORT/_cloudpc/health" || missing=1
    if command -v tailscale >/dev/null 2>&1 && [[ "$(private_serve_status)" == *"127.0.0.1:$PRIVATE_PORT"* ]]; then
      health_ok "http://127.0.0.1:$PRIVATE_PORT/_cloudpc/health" || missing=1
    fi
    if (( missing )); then
      local now; now="$(date +%s)"
      restart_times+=("$now")
      local recent=()
      local t; for t in "${restart_times[@]}"; do (( now - t <= WINDOW_SECONDS )) && recent+=("$t"); done
      restart_times=("${recent[@]}")
      if (( ${#restart_times[@]} > MAX_RESTARTS )); then
        echo "Watchdog zatrzymany: przekroczono $MAX_RESTARTS prób w ${WINDOW_SECONDS}s. Sprawdź logi." >&2
        return 1
      fi
      echo "Watchdog: próba odzyskania usług ${#restart_times[@]}/$MAX_RESTARTS"
      start_services || true
    fi
  done
}

command="${1:-status}"
case "$command" in
  start)
    if [[ -f "$SYSTEMD_UNIT" ]] && command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
      systemctl --user start jarvis-cloud-desktop.service
      systemctl --user is-active --quiet jarvis-cloud-desktop.service || {
        echo "BŁĄD: user service jarvis-cloud-desktop.service nie uruchomił się." >&2
        exit 1
      }
      echo "JARVIS Cloud Desktop uruchomiony przez systemd --user."
    else
      start_services
    fi
    ;;
  status) status ;;
  stop)
    if [[ "${JARVIS_SYSTEMD_EXEC_STOP:-}" != "1" && -f "$SYSTEMD_UNIT" ]] && command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 && systemctl --user is-active --quiet jarvis-cloud-desktop.service; then
      systemctl --user stop jarvis-cloud-desktop.service
      echo "STOP: wyłączono usługę systemd i lokalny Cloud Desktop."
    else
      if [[ "${JARVIS_SYSTEMD_EXEC_STOP:-}" != "1" ]]; then unserve_private || true; fi
      stop_one private
      stop_one ui
      stop_one live
      stop_one forge
      if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 && systemctl --user is-active --quiet jarvis-cloud-control.service; then
        echo "STOP: pozostawiam Cloud Control API działające w osobnym user unit"
      else
        stop_one control
      fi
    fi
    ;;
  logs) logs "$@" ;;
  doctor) doctor ;;
  install-autostart) install_autostart ;;
  pair-code) node "$REPO_ROOT/scripts/cloudpc-pair-code.mjs" ;;
  connect-colab) connect_colab ;;
  disconnect-colab) disconnect_colab ;;
  serve-private) serve_private ;;
  unserve-private) unserve_private ;;
  watch) watchdog ;;
  -h|--help|help) usage ;;
  *) usage >&2; exit 2 ;;
esac
