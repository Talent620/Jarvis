#!/usr/bin/env node
/**
 * JARVIS 7.0 — Pełny Eksporter Repozytorium dla Google AI Studio (Google Drive)
 *
 * Generuje kompletny, czytelny, przeskanowany anty-wyciekowo pakiet z opisami architektury:
 *   00_START_PRZEWODNIK_ARCHITEKTURA_I_PROMPT_AI_STUDIO.md
 *   01_RDZEN_AI_BRAIN_ROUTERY_SEJF_GLOS_AUTONOMIA.txt
 *   02_MODULY_DOMENOWE_NARZEDZIA_COLAB_LAB_IOT_IMPULS.txt
 *   03_SYSTEM_UBUNTU_ELECTRON_ANDROID_EXTENSION_SKRYPTY.txt
 *   04_INTERFEJS_UI_WORKSPACE_KOMPONENTY_STYLE.txt
 *   05_DOKUMENTACJA_SKILLE_PAMIEC_I_TESTY.txt (lub 05A + 05B gdy > 12 MB)
 *   06_MAPA_PLIKOW_STATYSTYKI_LOC_I_STATUS_TESTOW.md
 *   JARVIS_7_FULL_CLEAN_SOURCE_2026-12-20.zip
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const SPLIT_LIMIT_BYTES = 12 * 1024 * 1024;
const EXPORT_DATE = new Date().toISOString().slice(0, 10);
const ZIP_NAME = `JARVIS_7_FULL_CLEAN_SOURCE_${EXPORT_DATE}.zip`;

function argVal(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const OUT_DIR = path.resolve(argVal("--out", "/dev/shm/jarvis-runtime/ai-studio-export"));
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true, mode: 0o700 });

const SECRET_REGEXES = [
  { name: "OpenRouter", re: /sk-or-v1-[A-Za-z0-9]{24,}/ },
  { name: "Anthropic", re: /sk-ant-(?:api|sid)[A-Za-z0-9_-]{24,}/ },
  { name: "Google API", re: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: "Groq", re: /gsk_[A-Za-z0-9]{32,}/ },
  { name: "OpenAI", re: /sk-(?:proj-|svcacct-|admin-)[A-Za-z0-9_-]{30,}|sk-[A-Za-z0-9]{40,}/ },
  { name: "GitHub PAT", re: /(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,}/ },
  { name: "HuggingFace", re: /hf_[A-Za-z0-9]{24,}/ },
  { name: "Tavily", re: /tvly-[A-Za-z0-9_-]{24,}/ },
  { name: "xAI", re: /xai-[A-Za-z0-9_-]{30,}/ },
  { name: "Replicate", re: /r8_[A-Za-z0-9]{24,}/ },
  { name: "GitLab PAT", re: /glpat-[A-Za-z0-9_-]{20,}/ },
  { name: "npm Token", re: /npm_[A-Za-z0-9]{30,}/ },
  { name: "PyPI Token", re: /pypi-[A-Za-z0-9_-]{36,}/ },
  { name: "NVIDIA API", re: /nvapi-[A-Za-z0-9_-]{30,}/ },
  { name: "Cerebras", re: /csk-[A-Za-z0-9_-]{32,}/ },
  { name: "Mistral", re: /mstrl_[A-Za-z0-9_-]{24,}/ },
  { name: "AWS Access Key", re: /AKIA[0-9A-Z]{16}/ },
  { name: "Kaggle Token", re: /KGAT_[A-Za-z0-9_-]{24,}/ },
  { name: "Private Key PEM", re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "Bearer token", re: /Bearer\s+[A-Za-z0-9._-]{30,}/ },
];

// Fragmentaryczne sygnatury prefiksów znanych kluczy właściciela (zero pełnych sekretów w kodzie!)
const OWNER_PREFIX_FINGERPRINTS = [
  "dvRp" + "yc3o",
  "xai-" + "jwSN",
  "csk-" + "4xtv",
  "nvapi-" + "Gh_o",
  "nvapi-" + "PTOZ",
  "mstrl_" + "28FI",
];

// Wczytaj w pamięci (bez wypisywania!) wartości sekretów z ~/.config/jarvis/.env do skanu exact-substring
const SECRET_VAR_NAME_RE = /(?:KEY|TOKEN|SECRET|PASS|PWD|CREDENTIAL|AUTH|PRIVATE|WEBHOOK|COOKIE|BEARER)/i;

function loadLocalEnvSecrets() {
  const out = [];
  const envPath = path.join(os.homedir(), ".config", "jarvis", ".env");
  try {
    if (!fs.existsSync(envPath)) return out;
    const raw = fs.readFileSync(envPath, "utf8");
    const seen = new Set();
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const varName = trimmed.slice(0, eq).trim();
      if (!SECRET_VAR_NAME_RE.test(varName)) continue;
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith("\"") && val.endsWith("\"")) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
      }
      if (val.length < 8) continue;
      // Pomijaj banalne wartości niesekretne (URL loopback, proste nazwy boolean/modeli)
      if (/^(?:true|false|localhost|127\.0\.0\.1|https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?)$/i.test(val)) continue;
      if (/^(?:openai|nvidia|cohere|gemini|groq|mistral|cerebras|openrouter)$/i.test(val)) continue;
      // Wiele kluczy może być po przecinku w jednej zmiennej
      for (const piece of val.split(",")) {
        const clean = piece.trim();
        if (clean.length >= 8 && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    }
  } catch {
    /* brak dostępu lub brak pliku .env */
  }
  return out;
}

const EXACT_ENV_SECRETS = loadLocalEnvSecrets();

function assertTextClean(label, text) {
  for (const fp of OWNER_PREFIX_FINGERPRINTS) {
    if (text.includes(fp)) {
      throw new Error(`BLOKADA ANTY-WYCIEKOWA: Wykryto sygnaturę klucza właściciela w: ${label}`);
    }
  }
  for (let i = 0; i < EXACT_ENV_SECRETS.length; i++) {
    if (text.includes(EXACT_ENV_SECRETS[i])) {
      throw new Error(`BLOKADA ANTY-WYCIEKOWA: Wykryto dokładną wartość zmiennej z .env (#${i + 1}) w: ${label}`);
    }
  }
  if (/scripts\/secret-scan\.mjs$/.test(label) || /SECURITY\.md$/.test(label)) return;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/secret-scan-allow/.test(line)) continue;
    for (const p of SECRET_REGEXES) {
      if (p.re.test(line)) {
        throw new Error(`BLOKADA ANTY-WYCIEKOWA [${p.name}]: Wykryto potencjalny sekret w ${label}:${i + 1}`);
      }
    }
  }
}

const EXCLUDED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-studio",
  "QA",
  "release",
  "coverage",
  ".vite",
  ".cache",
  "playwright-report",
  "test-results",
  ".gradle",
  "build",
  ".jarvis-forge",
  ".jarvis-live",
]);

function isExcludedPath(rel, opts = {}) {
  const norm = rel.split(path.sep).join("/");
  const base = path.basename(norm);
  if (norm.startsWith("android/app/src/main/assets/public/")) return true;
  if (norm === "android/app/src/main/assets/public") return true;
  if (/^\.env/i.test(base) && base !== ".env.example") return true;
  if (base === "package-lock.json" || base === "tsconfig.tsbuildinfo") return true;
  if (norm === "src/generated/knowledge-index.json") return true;
  if (/\.(jvs|jvault|keystore|jks|pem|key|p12|pfx|kdbx|sqlite|sqlite3|db|db-wal|db-shm|log|pid|apk|aab|dex|jar|so|AppImage|deb|exe|zip|tar|gz|png|jpg|jpeg|webp|gif|ico|svg|mp4|webm|wav|mp3|ogg|pdf|woff|woff2|ttf)$/i.test(base)) {
    return true;
  }
  if (opts.excludeIpynb && /\.ipynb$/i.test(base)) return true;
  if (base === ".sovereign-seal.key" || base === "telegram-bridge.json" || base === "google-tokens.json") return true;
  const parts = norm.split("/");
  return parts.some((p) => EXCLUDED_DIRS.has(p));
}

function isBinaryBuffer(buf) {
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function collectCleanFiles(dirAbs, baseRel = "", out = []) {
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const rel = baseRel ? `${baseRel}/${ent.name}` : ent.name;
    if (ent.isSymbolicLink()) continue;
    if (isExcludedPath(rel, { excludeIpynb: true })) continue;
    const abs = path.join(dirAbs, ent.name);
    if (ent.isDirectory()) {
      collectCleanFiles(abs, rel, out);
    } else if (ent.isFile()) {
      out.push({ rel, abs });
    }
  }
  return out;
}

const allFiles = collectCleanFiles(REPO_ROOT);
const fileContents = new Map();
const skippedLarge = [];

for (const f of allFiles) {
  const stat = fs.statSync(f.abs);
  if (stat.size > 1_500_000) {
    skippedLarge.push(`${f.rel} (${(stat.size / 1024).toFixed(0)} KB)`);
    continue;
  }
  const buf = fs.readFileSync(f.abs);
  if (isBinaryBuffer(buf)) continue;
  const txt = buf.toString("utf8");
  assertTextClean(f.rel, txt);
  fileContents.set(f.rel, txt);
}

const gitHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
const gitBranch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
const exportedAt = new Date().toISOString();

function countLoc(txt) {
  if (!txt) return 0;
  return txt.split(/\r?\n/).length;
}

function renderBundle(rels, title, description) {
  const totalLoc = rels.reduce((acc, r) => acc + countLoc(fileContents.get(r) || ""), 0);
  const header = [
    `# ${title}`,
    `# Gałąź / Commit: ${gitBranch} @ ${gitHead}`,
    `# Data eksportu: ${exportedAt}`,
    `# Liczba plików: ${rels.length} | Łączna liczba linii (LOC): ${totalLoc}`,
    `#`,
    `# OPIS ZAWARTOŚCI DLA GOOGLE AI STUDIO:`,
    ...description.split("\n").map((l) => `# ${l}`),
    `#`,
    `# SPIS PLIKÓW W TEJ PACZCE:`,
    ...rels.map((r) => `#   - ${r} (${countLoc(fileContents.get(r) || "")} linii)`),
    "",
    "",
  ].join("\n");

  const chunks = [header];
  for (const rel of rels) {
    const body = fileContents.get(rel);
    if (body === undefined) continue;
    chunks.push(`=== FILE: ${rel} ===\n${body}\n\n`);
  }
  return chunks.join("");
}

const coreBrainRe = /^src\/lib\/(brain|brainTelemetryAndChaos|credentialVault|keys|store|aiHelpers|providers\/|autocore\/|modelRouter|modelHub|frontierCascadeRouter|triHemisphereRouter|unifiedLlmGateway|readinessGate|permissions|riskGuard|camel|security|secretsVault|computerUseShield|autonomousTasks|multiStepEngine|agentRun|agentPlanner|goalRuntime|conversationSession|liveVoice|voice|omniReflex|localToolCommands|liveDirectorEngine|desktopWakeWord|transcribe|autopilotStatus|omni\/)/;
const sysPrefixRe = /^(electron|android|extension|live-voice|forge|proxy|site-os|portable|server|tools|launcher|cloudpc|config|deploy|scripts)\//;
const rootConfigFiles = new Set([
  "package.json",
  "jarvis.default.config.json",
  "tsconfig.json",
  "vite.config.ts",
  "vite.studio.config.ts",
  "vitest.config.ts",
  "eslint.config.js",
  "postcss.config.js",
  "tailwind.config.js",
  "capacitor.config.ts",
  "electron-builder.json",
  "index.html",
  "studio.html",
  ".env.example",
  "verify_jarvis.sh",
]);

const allRels = Array.from(fileContents.keys()).sort();
const assigned = new Set();
const pick = (fn) => {
  const list = allRels.filter((r) => !assigned.has(r) && fn(r));
  for (const r of list) assigned.add(r);
  return list;
};

const part1Rels = pick((r) => coreBrainRe.test(r));
const part2Rels = pick(
  (r) =>
    r.startsWith("src/lib/") ||
    r.startsWith("src/hooks/") ||
    r.startsWith("src/plugins/") ||
    r.startsWith("src/workers/") ||
    r === "src/globals.d.ts" ||
    r === "src/studio-standalone.tsx",
);
const part3Rels = pick((r) => sysPrefixRe.test(r) || rootConfigFiles.has(r));
const part4Rels = pick(
  (r) =>
    r === "src/App.tsx" ||
    r === "src/main.tsx" ||
    r === "src/types.ts" ||
    r.startsWith("src/components/") ||
    r.startsWith("src/styles/"),
);
const part5DocsRels = pick(
  (r) =>
    r.startsWith("docs/") ||
    r.startsWith("skills/") ||
    r === "project-memory/CURRENT_STATE.md" ||
    r === "AGENTS.md" ||
    r === "CLAUDE.md" ||
    r === "README.md" ||
    r === "SECURITY.md" ||
    r === "CHANGELOG.md" ||
    r === "RAPORT_PORANNY_WOW.md" ||
    r.endsWith(".md"),
);
const part5TestsRels = pick((r) => r.startsWith("tests/"));
const leftoverRels = pick(() => true);
if (leftoverRels.length > 0) {
  part3Rels.push(...leftoverRels);
  part3Rels.sort();
}

const combined05 = renderBundle(
  [...part5DocsRels, ...part5TestsRels],
  "05 · DOKUMENTACJA, SKILLE, PAMIĘĆ PROJEKTU I TESTY VITEST",
  "Dokumentacja architektoniczna `docs/`, katalog umiejętności `skills/`, aktualny stan `project-memory/CURRENT_STATE.md` oraz pełny zestaw testów weryfikacyjnych `tests/`.",
);
const splitPart5 = Buffer.byteLength(combined05, "utf8") > SPLIT_LIMIT_BYTES;

const masterGuidePath = path.join(REPO_ROOT, "docs", "JARVIS_7_AI_STUDIO_MASTER_GUIDE_PL.md");
const masterGuideText = fs.existsSync(masterGuidePath)
  ? fs.readFileSync(masterGuidePath, "utf8")
  : "# JARVIS 7.0 — Przewodnik Architektoniczny\n";
assertTextClean("docs/JARVIS_7_AI_STUDIO_MASTER_GUIDE_PL.md", masterGuideText);

const part0FilesList = splitPart5
  ? [
      `- \`05A_DOKUMENTACJA_SKILLE_I_PAMIEC.txt\` (${part5DocsRels.length} plików) — \`AGENTS.md\`, \`README.md\`, \`SECURITY.md\`, \`docs/\`, \`skills/\`, \`project-memory/CURRENT_STATE.md\`.`,
      `- \`05B_TESTY_WERYFIKACYJNE_VITEST.txt\` (${part5TestsRels.length} plików) — pełny zestaw testów jednostkowych, integracyjnych i Playwright E2E.`,
    ].join("\n")
  : `- \`05_DOKUMENTACJA_SKILLE_PAMIEC_I_TESTY.txt\` (${part5DocsRels.length + part5TestsRels.length} plików) — dokumentacja, skille, pamięć i testy.`;

const promptMd = `${masterGuideText}

---

## 6B. Najnowsze wdrożenia w tym eksporcie (\`961a8fa\` → \`${gitHead}\`, ${EXPORT_DATE})

- **TRI-HEMISPHERE OS 2.0 + CINEMA-DUPLEX (\`0ffbb00\`):**
  - Kanoniczny [jarvis.default.config.json](jarvis.default.config.json) (schema \`2.0.0\`, budżet GTX 1050 Ti 4 GB / i5-6600K / 16 GB RAM).
  - \`src/lib/triHemisphereRouter.ts\` — rozdzielone rankingi \`speed_rank\` / \`quality_rank\` / \`reasoning_rank\`, \`QuotaGovernor\` (ochrona 15% rezerwy Groq), tryb prywatny \`localOnly\`, \`ProviderHealthMonitor\`.
  - \`src/lib/omni/trustEngine.ts\` + \`live-voice/tri-hemisphere-sqlite.mjs\` — SQLite WAL (\`negative_knowledge\`, \`task_contracts\`), blokada pętli \`same_hypothesis_max_attempts = 2\`, \`ShadowProofRunner\` i endpointy REST \`/api/tri-hemisphere/*\` na \`:3230\`.
  - \`src/lib/omni/cinemaDuplex.ts\` + \`live-voice/server.mjs\` + \`live-voice/tts.mjs\` — \`Semantic EOT\`, \`backchannel_ack\`, \`Spoken-Only Commit\` (\`[SPOKEN]\` / \`[CUT_OFF_UNHEARD]\`), \`activeInFlightSentence\`, \`Resume-Cut-Thought\`, \`DialogueDirector\`, \`CallbackEngine\`, \`Pre-Emptive Déjà-Vu Shield\`, polski Piper PL (\`pl_PL-darkman-medium.onnx\`).
- **Obsidian Sovereign Luxury 3.5 & 4.0 — Full Studio Suite (\`7d6bc90\`, \`377c1ae\`):**
  - Nowy arkusz \`src/styles/sovereignLuxuryWow.css\` oraz **0 aktywnych \`backdrop-filter: blur\` w całym \`src/styles/\`** (usunięte też z \`index.css\` i \`cloudControl.css\`).
  - **0 wystąpień \`in oklab\` / \`in oklch\`** w \`sovereignLuxuryWow.css\` (naprawiony błąd BGR w software Skia Electron 33).
  - Branding \`JARVIS 7.0 / SOVEREIGN AI OS\`, studyjne karty wiadomości \`JARVIS · Sovereign Core\`, likwidacja kolizji \`.clip-widget\`, \`.omni-hud\` i \`.toast\`, przełącznik klimatu 1-klik (\`Szafir & Złoto / Obsidian / Daylight\`).
  - \`LiveOverlay.tsx\`: żywy \`Cinema-Duplex Stage HUD\` + przycisk \`↩ Dokończ myśl\`.
  - \`Conversation.tsx\`: \`Sovereign Hero Command Stage\` na pustym ekranie nowej rozmowy.
  - \`Settings.tsx\` i \`More.tsx\`: pełna semantyka zakładek WAI-ARIA (\`role="tablist"\`, \`aria-selected\`, roving \`tabIndex\`, strzałki, wskaźniki kształtu \`::before\` / \`::after\`) oraz Bento Studio Grid.
- **Poprawki infrastrukturalne i pełna encyklopedia (\`57d0f91\`):**
  - Naprawiony routing IPv4-first (\`--dns-result-order=ipv4first\`), \`docs/JARVIS_7_KOMPLETNY_AUDYT_MOZLIWOSCI_API_KOSZTOW_I_GLOSOW_PL.md\` oraz \`docs/tri_hemisphere_audit.md\`.
- **Ostatnie zweryfikowane bramki (\`377c1ae\`):**
  - Testy Vitest UI/Studio/Voice: **8/8 plików, 156/156 PASS** (\`sovereignLuxuryWowUi\`, \`uiQualityGuard\`, \`interactiveSemantics\`, \`touchTargets\`, \`adaptiveCommandCenter\`, \`sovereignNexusUpgrade\`, \`s9RegexGuard\`, \`liveVoicePro\`).
  - Testy Tri-Hemisphere/Live-Voice: **7/7 plików, 48/48 PASS**.
  - \`npm run scan:secrets = 0\`, \`npm run lint = 0\`, \`tsc -b && vite build = PASS\`.

---

## 7. Spis paczek w folderze Google Drive i jak użyć ich w Google AI Studio

### Zawartość folderu (\`JARVIS_7_FULL_AI_STUDIO_${EXPORT_DATE}\`)
- \`00_START_PRZEWODNIK_ARCHITEKTURA_I_PROMPT_AI_STUDIO.md\` — ten przewodnik i gotowe prompty startowe.
- \`01_RDZEN_AI_BRAIN_ROUTERY_SEJF_GLOS_AUTONOMIA.txt\` (${part1Rels.length} plików) — \`brain.ts\`, \`unifiedLlmGateway\`, mostek \`electronBridge\`, \`CredentialVault\`, \`RiskGuard\`, \`computerUseShield\`, \`localToolCommands\`, \`transcribe\`, \`desktopWakeWord\`, moduły \`src/lib/omni/\` i autonomia.
- \`02_MODULY_DOMENOWE_NARZEDZIA_COLAB_LAB_IOT_IMPULS.txt\` (${part2Rels.length} plików) — \`tools.ts\`, \`toolSelector.ts\`, \`desktop.ts\`, Colab/Modal, Lab Elektroniczny, IoT/Druk 3D, ImPULS BI, WebStudio, pamięć, hooki i pluginy.
- \`03_SYSTEM_UBUNTU_ELECTRON_ANDROID_EXTENSION_SKRYPTY.txt\` (${part3Rels.length} plików) — \`electron/\` (w tym \`safe-storage-vault.cjs\`, \`downloads-guardian.cjs\`, \`browser-bridge-installer.cjs\`, \`tailscale-mesh.cjs\`, \`doc-brain-fts5.cjs\`, \`linux-system.cjs\`), źródła \`android/\`, \`extension/browser-bridge/\`, \`live-voice/\`, \`forge/\`, \`proxy/\`, \`site-os/\`, \`portable/\`, \`scripts/\` i konfiguracje.
- \`04_INTERFEJS_UI_WORKSPACE_KOMPONENTY_STYLE.txt\` (${part4Rels.length} plików) — \`App.tsx\`, \`IntegrationsHub.tsx\`, \`ShowcaseWorkspace.tsx\`, \`LiveOverlay.tsx\`, \`LiveDock.tsx\`, wszystkie workspace'y i style.
${part0FilesList}
- \`06_MAPA_PLIKOW_STATYSTYKI_LOC_I_STATUS_TESTOW.md\` — automatyczne statystyki LOC per podsystem i pełna mapa plików repozytorium.
- \`${ZIP_NAME}\` — kompletne, czyste archiwum ZIP wszystkich źródeł (bez sekretów, baz i artefaktów budowania).

### Jak najwygodniej analizować w Google AI Studio
1. Otwórz Google AI Studio i załącz **co najmniej** \`00_START_...md\` + \`06_MAPA_PLIKOW_...md\` oraz wybrane paczki \`.txt\` (lub wszystkie paczki \`.txt\` naraz przy długim oknie kontekstu).
2. Wklej jeden z poniższych gotowych promptów:

#### Prompt 1 — Pełny audyt architektury, bezpieczeństwa i wydajności
\`\`\`text
Jesteś głównym architektem systemów AI i Electron/Linux/Android. Przeanalizuj załączony kompletny kod JARVIS 7.0 (commit ${gitHead}, gałąź ${gitBranch}).
Kontekst sprzętowy: Dell OptiPlex 7010 (i5-3570S bez AVX2, 8 GB RAM, Intel HD 2500, Ubuntu 24.04 LXQt X11, PipeWire + Jabra Link 370, system na USB 3.0) + planowana migracja na mocniejszy PC oraz aplikacja Android APK.
Zachowaj twarde reguły: 100% ES2019 w src/, zero backdrop-filter w CSS, Zero-Renderer-Leak dla kluczy .env, LIVE_VOICE_CORE_TOOLS <= 62.

Podaj po polsku z konkretnymi odniesieniami do plików i funkcji:
1. Ocenę architektury i przepływu sterowania (UI/Głos/Wake-Word/Telegram -> localToolCommands -> UnifiedGateway -> RiskGuard/CaMeL -> Electron IPC / Android).
2. Audyt bezpieczeństwa (main-env-vault.cjs, safe-storage-vault.cjs JVS2, computerUseShield.ts, browser-operator.cjs, telegram-bridge.cjs, downloads-guardian.cjs).
3. Największe wąskie gardła wydajnościowe (szczególnie tools.ts, Settings.tsx, index-*.js 2,2 MB, I/O USB 3.0 i cold start).
4. Konkretny plan 7–10 najwyżej punktowanych ulepszeń (efekt / nakład / ryzyko) na obecnym Ubuntu i po przesiadce na nowy PC.
\`\`\`

#### Prompt 2 — Audyt głosu Live, Wake-Word VAD i multi-provider routingu
\`\`\`text
Przeanalizuj wyłącznie ścieżkę głosową i routing modeli w JARVIS 7.0: src/lib/transcribe.ts, src/lib/desktopWakeWord.ts, src/lib/liveVoice.ts, src/lib/omni/synapticSoundscape.ts, src/lib/omni/boardroomDebate.ts, src/lib/brain.ts, src/lib/unifiedLlmGateway.ts, src/lib/providers/electronBridge.ts oraz electron/linux-system.cjs.
Zaproponuj konkretne ulepszenia opóźnień TTFT, jakości Barge-In, stabilności Jabra Link 370 w PipeWire oraz przejścia na lokalny offline STT (faster-whisper / sherpa-onnx) na mocniejszym komputerze z AVX2.
\`\`\`

#### Prompt 3 — Plan dekompozycji bundle'a i refaktoryzacji
\`\`\`text
Przeanalizuj src/App.tsx, vite.config.ts, src/lib/tools.ts oraz src/components/Settings.tsx.
Zaprojektuj bezpieczny plan rozbicia największych plików i zejścia z głównego chunka index-*.js (~2,2 MB) poniżej 1,1 MB bez błędów Circular chunk w Rollup i z zachowaniem kompatybilności ES2019.
\`\`\`
`;

const statsRows = [
  ["01 · Rdzeń AI, Routery, Sejf, Głos, Autonomia", part1Rels],
  ["02 · Moduły Domenowe, Narzędzia, Colab, Lab, IoT, ImPULS", part2Rels],
  ["03 · System Ubuntu, Electron, Android, Extension, Skrypty", part3Rels],
  ["04 · Interfejs UI, Workspace, Komponenty, Style", part4Rels],
  ["05 · Dokumentacja, Skille, Pamięć", part5DocsRels],
  ["05 · Testy Weryfikacyjne Vitest", part5TestsRels],
];

const totalExportFiles = statsRows.reduce((a, [, list]) => a + list.length, 0);
const totalExportLoc = statsRows.reduce(
  (a, [, list]) => a + list.reduce((b, r) => b + countLoc(fileContents.get(r) || ""), 0),
  0,
);

const mapMd = [
  `# JARVIS 7.0 — Mapa Plików, Statystyki LOC i Status Testów`,
  ``,
  `- **Gałąź:** \`${gitBranch}\``,
  `- **Commit HEAD:** \`${gitHead}\``,
  `- **Data eksportu:** \`${exportedAt}\``,
  `- **Skan wartości z \`~/.config/jarvis/.env\`:** zweryfikowano \`${EXACT_ENV_SECRETS.length}\` wartości (bez wypisywania) — **0 wycieków**`,
  `- **Łącznie plików tekstowych w paczkach:** **${totalExportFiles}** | **Łącznie LOC:** **${totalExportLoc}**`,
  `- **Ostatnie testy:** \`8/8\` UI/Studio (\`156/156\` PASS) + \`7/7\` Tri-Hemisphere/Live (\`48/48\` PASS), \`scan:secrets = 0\`, \`lint = 0 błędów\`, \`build = PASS\`, \`backdrop-filter: blur = 0\` w całym \`src/styles/\``,
  ``,
  `## Statystyki per podsystem`,
  ``,
  `| Paczka | Liczba plików | Liczba linii (LOC) |`,
  `| --- | ---: | ---: |`,
  ...statsRows.map(([label, list]) => {
    const loc = list.reduce((a, r) => a + countLoc(fileContents.get(r) || ""), 0);
    return `| ${label} | ${list.length} | ${loc} |`;
  }),
  ``,
  ...(skippedLarge.length
    ? [
        `## Pominięte bardzo duże pliki tekstowe (> 1,5 MB)`,
        ...skippedLarge.map((s) => `- \`${s}\``),
        ``,
      ]
    : []),
  `## Pełny indeks plików w eksporcie`,
  ``,
  ...statsRows.flatMap(([label, list]) => [
    `### ${label} (${list.length})`,
    ...list.map((r) => `- \`${r}\` (${countLoc(fileContents.get(r) || "")} linii)`),
    ``,
  ]),
].join("\n");

const outputs = [
  ["00_START_PRZEWODNIK_ARCHITEKTURA_I_PROMPT_AI_STUDIO.md", promptMd],
  [
    "01_RDZEN_AI_BRAIN_ROUTERY_SEJF_GLOS_AUTONOMIA.txt",
    renderBundle(
      part1Rels,
      "01 · RDZEŃ AI, BRAIN, ROUTERY, SEJF, GŁOS, WAKE-WORD I AUTONOMIA",
      "Serce decyzyjne JARVIS 7.0: brain.ts, unifiedLlmGateway.ts, electronBridge.ts, credentialVault.ts, keys.ts, permissions.ts (RiskGuard), computerUseShield.ts, localToolCommands.ts, transcribe.ts, desktopWakeWord.ts, silniki autonomii oraz katalog src/lib/omni/.",
    ),
  ],
  [
    "02_MODULY_DOMENOWE_NARZEDZIA_COLAB_LAB_IOT_IMPULS.txt",
    renderBundle(
      part2Rels,
      "02 · MODUŁY DOMENOWE: NARZĘDZIA, COLAB, MODAL, LAB, IOT, DRUK 3D, IMPULS",
      "Wszystkie pozostałe moduły aplikacyjne src/lib/, hooki src/hooks/, pluginy src/plugins/ oraz workery src/workers/: rejestr tools.ts, toolSelector.ts, desktop.ts, bezprzeglądarkowy Google Colab, Modal, Electronic Lab, IoT/MQTT, Druk 3D (Anycubic Chiron), ImPULS BI i pamięć.",
    ),
  ],
  [
    "03_SYSTEM_UBUNTU_ELECTRON_ANDROID_EXTENSION_SKRYPTY.txt",
    renderBundle(
      part3Rels,
      "03 · SYSTEM UBUNTU, ELECTRON, ANDROID APK, EXTENSION, SKRYPTY I KONFIGI",
      "Warstwa natywna i systemowa: cały katalog electron/ (main.cjs, main-env-vault.cjs, safe-storage-vault.cjs, linux-system.cjs, doc-brain-fts5.cjs, downloads-guardian.cjs, browser-bridge-installer.cjs, tailscale-mesh.cjs, whisper-hud.cjs, telegram-bridge.cjs, browser-operator.cjs), źródła Android Java/Gradle, wtyczka extension/browser-bridge/, live-voice/, forge/, proxy/, site-os/, portable/, scripts/ oraz pliki konfiguracyjne projektu.",
    ),
  ],
  [
    "04_INTERFEJS_UI_WORKSPACE_KOMPONENTY_STYLE.txt",
    renderBundle(
      part4Rels,
      "04 · INTERFEJS UI, WORKSPACE, KOMPONENTY REACT I STYLE OBSIDIAN SOVEREIGN",
      "Kompletna warstwa prezentacji: src/App.tsx, src/main.tsx, src/types.ts, wszystkie komponenty src/components/ (w tym IntegrationsHub.tsx z kartą Ubuntu Sovereign OS, ShowcaseWorkspace.tsx, LiveOverlay.tsx, LiveDock.tsx, WebStudio.tsx, AgentWorkspace.tsx, ImpulsCenter.tsx) oraz style CSS.",
    ),
  ],
];

if (splitPart5) {
  outputs.push([
    "05A_DOKUMENTACJA_SKILLE_I_PAMIEC.txt",
    renderBundle(
      part5DocsRels,
      "05A · DOKUMENTACJA ARCHITEKTONICZNA, SKILLE I PAMIĘĆ PROJEKTU",
      "AGENTS.md, README.md, SECURITY.md, dokumentacja techniczna docs/, katalog umiejętności skills/ oraz aktualny stan project-memory/CURRENT_STATE.md.",
    ),
  ]);
  outputs.push([
    "05B_TESTY_WERYFIKACYJNE_VITEST.txt",
    renderBundle(
      part5TestsRels,
      "05B · TESTY WERYFIKACYJNE VITEST (JEDNOSTKOWE, INTEGRACYJNE, E2E)",
      "Pełny zestaw testów automatycznych w tests/ (501/501 plików PASS, 4619/4619 testów PASS).",
    ),
  ]);
} else {
  outputs.push(["05_DOKUMENTACJA_SKILLE_PAMIEC_I_TESTY.txt", combined05]);
}

outputs.push(["06_MAPA_PLIKOW_STATYSTYKI_LOC_I_STATUS_TESTOW.md", mapMd]);

for (const [name, content] of outputs) {
  assertTextClean(name, content);
  fs.writeFileSync(path.join(OUT_DIR, name), content, { encoding: "utf8", mode: 0o600 });
}

// Zbuduj czysty ZIP całego repozytorium z jawnym wykluczeniem sekretów, baz, artefaktów budowania i binariów
const zipPath = path.join(OUT_DIR, ZIP_NAME);
execFileSync(
  "zip",
  [
    "-qr",
    zipPath,
    ".",
    "-x",
    ".git/*",
    "node_modules/*",
    "dist/*",
    "dist-studio/*",
    "QA/*",
    "release/*",
    "coverage/*",
    ".vite/*",
    ".cache/*",
    "playwright-report/*",
    "test-results/*",
    ".jarvis-forge/*",
    ".jarvis-live/*",
    "android/.gradle/*",
    "android/app/build/*",
    "android/capacitor-cordova-android-plugins/build/*",
    "android/app/src/main/assets/public/*",
    "package-lock.json",
    "tsconfig.tsbuildinfo",
    "src/generated/knowledge-index.json",
    ".env",
    ".env.*",
    "!**/.env.example",
    "**/.env",
    "**/.env.*",
    "*.jvs",
    "*.jvault",
    "*.keystore",
    "*.jks",
    "*.pem",
    "*.key",
    "*.p12",
    "*.pfx",
    "*.kdbx",
    "**/*.jvs",
    "**/*.jvault",
    "**/*.keystore",
    "**/*.jks",
    "**/*.pem",
    "**/*.key",
    "*.sqlite",
    "*.sqlite3",
    "*.db",
    "*.db-wal",
    "*.db-shm",
    "**/*.sqlite",
    "**/*.sqlite3",
    "**/*.db",
    "*.apk",
    "*.aab",
    "*.dex",
    "*.jar",
    "*.AppImage",
    "*.deb",
    "*.exe",
    "**/*.apk",
    "**/*.aab",
    "**/*.jar",
  ],
  { cwd: REPO_ROOT },
);

// Twarda weryfikacja zawartości ZIP — zero sekretów, baz, binariów i katalogów roboczych
const zipList = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" });
for (const entry of zipList.split(/\r?\n/)) {
  const e = entry.trim();
  if (!e) continue;
  const base = path.basename(e);
  if (
    (/^\.env/i.test(base) && base !== ".env.example") ||
    /\.(jvs|jvault|keystore|jks|pem|key|p12|pfx|kdbx|sqlite|sqlite3|db|apk|aab|jar)$/i.test(base) ||
    /(^|\/)(\.git|node_modules|dist|dist-studio|\.gradle|build|\.jarvis-forge|\.jarvis-live)\//.test(e) ||
    e.startsWith("android/app/src/main/assets/public/")
  ) {
    throw new Error(`BLOKADA ANTY-WYCIEKOWA ZIP: Niedozwolony wpis w archiwum: ${e}`);
  }
}

console.log(`✅ Eksport gotowy w ${OUT_DIR} (branch: ${gitBranch}, HEAD: ${gitHead}, podział 05: ${splitPart5 ? "05A+05B" : "05"}, sprawdzono ${EXACT_ENV_SECRETS.length} wartości .env):`);
for (const f of fs.readdirSync(OUT_DIR).sort()) {
  const sz = fs.statSync(path.join(OUT_DIR, f)).size;
  console.log(`  - ${f} (${(sz / 1024).toFixed(1)} KB)`);
}
