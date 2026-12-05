#!/usr/bin/env bash
# ==============================================================================
# JARVIS LIVE — 1-komendowe podłączenie aktywnego GPU z Google Colab Pro+
#
# Użycie:
#   ./scripts/connect-colab.sh "jarvis-colab://...trycloudflare.com?token=...&model=..."
#   ./scripts/connect-colab.sh --status
#   ./scripts/connect-colab.sh --disconnect
#
# Bezpieczeństwo:
# - Token sesji Colab trafia WYŁĄCZNIE do pamięci RAM serwera JARVIS Live (:3230).
# - Nigdy nie jest zapisywany w Git, config/voice_profiles.json ani w bazie SQLite.
# - Gdy sesja Colab się zakończy, JARVIS automatycznie wraca na lokalną Ollamę.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LIVE_URL="${JARVIS_LIVE_URL:-http://127.0.0.1:3230}"
CONN_FILE="$REPO_ROOT/.jarvis-live/runtime/connection.json"

usage() {
  echo "Użycie:"
  echo "  ./scripts/connect-colab.sh \"jarvis-colab://<host>?token=...&model=...\""
  echo "  ./scripts/connect-colab.sh --status"
  echo "  ./scripts/connect-colab.sh --models"
  echo "  ./scripts/connect-colab.sh --switch-model <id_modelu>"
  echo "  ./scripts/connect-colab.sh --disconnect"
}

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

if [[ ! -f "$CONN_FILE" ]]; then
  echo "❌ Serwer JARVIS Live nie jest jeszcze uruchomiony (brak $CONN_FILE)." >&2
  echo "   Uruchom najpierw: ./scripts/start-jarvis-live.sh   (lub --lan dla APK)" >&2
  exit 2
fi

LIVE_TOKEN="$(node -e 'const fs=require("fs"); const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); process.stdout.write(j.token||"");' "$CONN_FILE")"
if [[ -z "$LIVE_TOKEN" ]]; then
  echo "❌ Nie udało się odczytać tokenu sesji z $CONN_FILE." >&2
  exit 2
fi

ARG="$1"

if [[ "$ARG" == "--status" ]]; then
  node -e '
    (async () => {
      const res = await fetch(`${process.argv[1]}/api/colab/status`, {
        headers: { "X-Live-Token": process.argv[2] },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        console.error("❌ Błąd statusu:", data.error || res.status);
        process.exit(1);
      }
      const c = data.colab;
      if (c.connected) {
        console.log(`✅ Google Colab GPU AKTYWNY: ${c.model} (${c.gpu}${c.vramGb ? `, ${c.vramGb} GB VRAM` : ""})`);
        if (c.cuSpent != null && c.cuLimit != null) {
          const label = c.cuMeasurement === "measured" ? "Zużycie CU" : "Szacunkowe CU";
          console.log(`   ${label}: ${c.cuSpent} / ${c.cuLimit} CU | Endpoint: ${c.endpoint}`);
        } else {
          console.log("   Saldo konta i zużycie CU: nieznane (runtime nie udostępnia wiarygodnego licznika).");
        }
      } else {
        console.log("ℹ️  Google Colab GPU nie jest podłączony (działa lokalna Ollama / profile domyślne).");
      }
    })().catch((e) => { console.error("❌", e.message); process.exit(1); });
  ' "$LIVE_URL" "$LIVE_TOKEN"
  exit 0
fi

if [[ "$ARG" == "--models" ]]; then
  node -e '
    (async () => {
      const res = await fetch(`${process.argv[1]}/api/colab/catalog`, {
        headers: { "X-Live-Token": process.argv[2] },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        console.error("❌ Nie udało się pobrać katalogu modeli Colab:", data.error || `HTTP ${res.status}`);
        process.exit(1);
      }
      console.log(`🧠 Modele dostępne na Google Colab GPU (${data.gpu || "GPU"}, ${data.vram_gb || "?"} GB VRAM):`);
      for (const m of (data.models || [])) {
        const mark = m.active ? "● AKTYWNY" : (m.fits === false ? "🔒 za mało VRAM" : "○ gotowy");
        console.log(`  [${mark}] ${m.id} (~${m.est_vram_gb ?? "?"} GB)`);
      }
    })().catch((e) => { console.error("❌", e.message); process.exit(1); });
  ' "$LIVE_URL" "$LIVE_TOKEN"
  exit 0
fi

if [[ "$ARG" == "--switch-model" ]]; then
  TARGET_MODEL="${2:-}"
  if [[ -z "$TARGET_MODEL" ]]; then
    echo "❌ Podaj ID modelu, np.: ./scripts/connect-colab.sh --switch-model speakleash/Bielik-11B-v2.6-Instruct" >&2
    exit 1
  fi
  node -e '
    (async () => {
      console.log(`⏳ Przełączam model na żywo na Google Colab GPU → ${process.argv[3]}...`);
      const res = await fetch(`${process.argv[1]}/api/colab/switch-model`, {
        method: "POST",
        headers: { "X-Live-Token": process.argv[2], "Content-Type": "application/json" },
        body: JSON.stringify({ model_id: process.argv[3] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        console.error("❌ Nie udało się przełączyć modelu:", data.error || `HTTP ${res.status}`);
        process.exit(1);
      }
      const sec = data.loadSec != null ? ` (${data.loadSec} s)` : "";
      console.log(`✅ Aktywny model na Google Colab GPU: ${data.model}${sec}`);
    })().catch((e) => { console.error("❌", e.message); process.exit(1); });
  ' "$LIVE_URL" "$LIVE_TOKEN" "$TARGET_MODEL"
  exit 0
fi

if [[ "$ARG" == "--disconnect" ]]; then
  node -e '
    (async () => {
      const res = await fetch(`${process.argv[1]}/api/colab/disconnect`, {
        method: "POST",
        headers: { "X-Live-Token": process.argv[2], "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        console.error("❌ Błąd rozłączania:", data.error || res.status);
        process.exit(1);
      }
      console.log("✅ Odłączono Google Colab GPU — JARVIS Live wrócił na lokalny silnik (Ollama).");
    })().catch((e) => { console.error("❌", e.message); process.exit(1); });
  ' "$LIVE_URL" "$LIVE_TOKEN"
  exit 0
fi

# Podłączenie 1-linijkowego kodu parowania jarvis-colab://...
node -e '
  (async () => {
    const res = await fetch(`${process.argv[1]}/api/colab/connect`, {
      method: "POST",
      headers: { "X-Live-Token": process.argv[2], "Content-Type": "application/json" },
      body: JSON.stringify({ pairing: process.argv[3] }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      console.error("❌ Nie udało się podłączyć Google Colab GPU:", data.error || `HTTP ${res.status}`);
      process.exit(1);
    }
    const c = data.colab;
    console.log("========================================================================");
    console.log("🚀 PODŁĄCZONO GOOGLE COLAB PRO+ GPU DO JARVIS LIVE!");
    console.log(`   GPU:      ${c.gpu}${c.vramGb ? ` (${c.vramGb} GB VRAM)` : ""}`);
    console.log(`   Model:    ${c.model}`);
    if (c.cuSpent != null && c.cuLimit != null) {
      console.log(`   Budżet:   ${c.cuSpent} / ${c.cuLimit} CU`);
    }
    console.log("   Zapas:    po wyłączeniu Colaba JARVIS automatycznie wróci na Ollamę.");
    console.log("========================================================================");
  })().catch((e) => { console.error("❌ Błąd połączenia:", e.message); process.exit(1); });
' "$LIVE_URL" "$LIVE_TOKEN" "$ARG"
