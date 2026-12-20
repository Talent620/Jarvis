#!/usr/bin/env node
/**
 * JARVIS 7.0 — Generator pakietu migracyjnego na nowy komputer (zero sekretów w paczce!).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

function buildInstallScript() {
  return `#!/usr/bin/env bash
set -euo pipefail

echo "⚡ JARVIS 7.0 — Automatyczny instalator na nowym komputerze"
REPO_DIR="\${1:-$PWD}"

if [ ! -f "$REPO_DIR/package.json" ]; then
  echo "Użycie: bash install-on-new-pc.sh /sciezka/do/Jarvis-latest"
  exit 1
fi

echo "1) Instaluję narzędzia systemowe (pdftotext, wmctrl, xdotool, scrot, python3)..."
if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq poppler-utils wmctrl xdotool scrot python3 python3-pip tesseract-ocr tesseract-ocr-pol || true
fi

if ! command -v edge-tts >/dev/null 2>&1; then
  pip3 install --user --break-system-packages edge-tts 2>/dev/null || pip3 install --user edge-tts || true
fi

echo "2) Sprawdzam instrukcje CPU (AVX2) i GPU..."
HAS_AVX2=0
if grep -qm1 '\\bavx2\\b' /proc/cpuinfo 2>/dev/null; then
  HAS_AVX2=1
  echo "   ✅ Wykryto AVX2 — pełna wydajność i wsparcie lokalnej Ollamy!"
else
  echo "   ℹ️ Brak AVX2 — tryb oszczędny Eco Legacy."
fi

GPU_FLAGS="--ozone-platform=x11"
if command -v lspci >/dev/null 2>&1 && lspci -nn | grep -iqE "nvidia|geforce|rtx|gtx|radeon rx|arc a"; then
  echo "   ✅ Wykryto dedykowane GPU — włączam pełną akcelerację sprzętową!"
else
  echo "   ℹ️ Zintegrowane GPU — bezpieczny start z X11."
fi

echo "3) Instaluję zależności Node i buduję JARVIS-a..."
cd "$REPO_DIR"
npm ci
JARVIS_LICENSE_REQUIRED=false npm run build

echo "4) Tworzę dynamiczny launcher ~/.local/bin/jarvis-start, usługę systemd --user oraz skrót pulpitu..."
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.config/jarvis" /dev/shm/jarvis-runtime
if [ -f "$REPO_DIR/scripts/ubuntu-jarvis-launcher.sh" ]; then
  cp "$REPO_DIR/scripts/ubuntu-jarvis-launcher.sh" "$HOME/.local/bin/jarvis-start"
  sed -i "s|/home/ubuntu/Jarvis-latest|$REPO_DIR|g" "$HOME/.local/bin/jarvis-start"
else
  cat > "$HOME/.local/bin/jarvis-start" <<EOF
#!/usr/bin/env bash
cd "$REPO_DIR"
exec npx electron . --no-sandbox $GPU_FLAGS "\\$@"
EOF
fi
chmod +x "$HOME/.local/bin/jarvis-start"

if [ -f "$REPO_DIR/scripts/install-ubuntu-systemd.sh" ]; then
  bash "$REPO_DIR/scripts/install-ubuntu-systemd.sh" "$REPO_DIR" || true
fi

cat > "$HOME/.local/share/applications/jarvis.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=JARVIS AI Assistant
Comment=Autonomiczny asystent JARVIS 7.0
Exec=$HOME/.local/bin/jarvis-start
Terminal=false
Categories=Utility;Development;
EOF

if ! command -v tailscale >/dev/null 2>&1; then
  echo "🌐 Wskazówka: aby łączyć telefon Android APK spoza domu (LTE/5G, 0 otwartych portów), zainstaluj Tailscale:"
  echo "   curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up"
fi

if [ "$HAS_AVX2" = "1" ] && ! command -v ollama >/dev/null 2>&1; then
  echo "💡 Wskazówka: ten komputer ma AVX2! Możesz opcjonalnie zainstalować lokalną Ollamę:"
  echo "   curl -fsSL https://ollama.com/install.sh | sh && ollama pull qwen2.5:14b"
fi

echo "✅ Gotowe! Skopiuj swój plik ~/.config/jarvis/.env (jeśli przenosisz klucze) i uruchom: jarvis-start"
`;
}

function buildInstructionMd() {
  return `# Migracja JARVIS 7.0 na nowy komputer (4 proste kroki)

Ten pakiet **NIE zawiera żadnych Twoich kluczy API ani haseł**.

1. **Skopiuj repozytorium** \`Jarvis-latest\` na nowy komputer (np. przez \`git clone\` lub dysk USB).
2. **Przenieś bezpiecznie swoje klucze** (osobno, na pendrive):
   - \`~/.config/jarvis/.env\` → \`~/.config/jarvis/.env\` (uprawnienia: \`chmod 600 ~/.config/jarvis/.env\`)
   - opcjonalnie \`~/.config/jarvis/telegram-bridge.json\` (jeśli sparowałeś już Telegrama).
3. **Uruchom instalator:**
   \`\`\`bash
   bash install-on-new-pc.sh ~/Jarvis-latest
   \`\`\`
4. **Uruchom JARVIS-a:**
   \`\`\`bash
   ~/.local/bin/jarvis-start
   \`\`\`

### Co JARVIS zrobi sam na nowym komputerze?
- Wykryje RAM, liczbę rdzeni, \`AVX2\`, dedykowane GPU oraz NVMe i automatycznie przełączy się na profil **STANDARD_PC**, **WORKSTATION_PRO** albo **SOVEREIGN_BEAST**!
- Automatycznie podniesie limity indeksu **Mózgu Plików FTS5** (z \`600\` do \`1500 / 3000 / 6000\` plików i do \`300\` PDF-ów na przebieg) oraz włączy pełną akcelerację GPU.
- Jeśli nowy PC ma \`AVX2\` i min. 16 GB RAM, możesz opcjonalnie doinstalować \`ollama pull qwen2.5:14b\` jako potężny offline fallback.
`;
}

export function buildMigrationPack(opts = {}) {
  const defaultOut = path.join(os.homedir(), "Pulpit", "JARVIS_MIGRACJA_NOWY_PC");
  const outDir = opts.outputDir ? path.resolve(String(opts.outputDir)) : defaultOut;
  fs.mkdirSync(outDir, { recursive: true, mode: 0o755 });
  const shPath = path.join(outDir, "install-on-new-pc.sh");
  const mdPath = path.join(outDir, "MIGRACJA_INSTRUKCJA_PL.md");
  fs.writeFileSync(shPath, buildInstallScript(), { mode: 0o755 });
  fs.writeFileSync(mdPath, buildInstructionMd(), { mode: 0o644 });
  return {
    ok: true,
    outputDir: outDir,
    files: [shPath, mdPath],
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const target = process.argv[2] || undefined;
  const res = buildMigrationPack({ outputDir: target });
  console.log("✅ Wygenerowano pakiet migracyjny:", res.outputDir);
  for (const f of res.files) console.log("  -", f);
}
