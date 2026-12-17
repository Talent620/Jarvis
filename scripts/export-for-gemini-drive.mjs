#!/usr/bin/env node
/**
 * JARVIS 7.0 — Eksporter czystego repozytorium dla Gemini w przeglądarce (Google Drive)
 *
 * Tworzy 7 czytelnych, przeskanowanych anty-wyciekowo plików w katalogu docelowym:
 *   00_START_INSTRUKCJA_I_PROMPT_DLA_GEMINI.md
 *   01_KOD_RDZEN_BRAIN_ROUTERY_BEZPIECZENSTWO.txt
 *   02_KOD_COLAB_MODAL_IOT_LAB_BIZNES.txt
 *   03_KOD_ELECTRON_LINUX_MCP_PORTABLE.txt
 *   04_KOD_INTERFEJS_UI_KOMPONENTY_STYLE.txt
 *   05_DOKUMENTACJA_I_TESTY_PODSUMOWANIE.txt
 *   JARVIS_7_FULL_SOURCE_CLEAN_2026-12-17.zip
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function argVal(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const OUT_DIR = path.resolve(argVal("--out", "/tmp/jarvis-gemini-drive-export"));
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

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

// Bezpieczne fragmentaryczne sygnatury 6 podanych kluczy właściciela (nigdy nie mogą trafić na Drive!)
const OWNER_PREFIX_FINGERPRINTS = [
  "dvRp" + "yc3o",
  "xai-" + "jwSN",
  "csk-" + "4xtv",
  "nvapi-" + "Gh_o",
  "nvapi-" + "PTOZ",
  "mstrl_" + "28FI",
];

function assertTextClean(label, text) {
  for (const fp of OWNER_PREFIX_FINGERPRINTS) {
    if (text.includes(fp)) {
      throw new Error(`BLOKADA ANTY-WYCIEKOWA: Wykryto fragment klucza właściciela (${fp}) w: ${label}`);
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
  "QA",
  "release",
  "coverage",
  ".vite",
  ".cache",
  "playwright-report",
  "test-results",
]);

function isExcludedRel(rel) {
  const norm = rel.split(path.sep).join("/");
  const base = path.basename(norm);
  if (/^\.env/i.test(base)) return true;
  if (/\.(jvs|jvault|sqlite|db|db-wal|db-shm|log|pid|png|jpg|jpeg|webp|mp4|webm|wav|mp3|ogg|zip|tar|gz|AppImage|deb|exe|apk)$/i.test(base)) {
    return true;
  }
  const parts = norm.split("/");
  return parts.some((p) => EXCLUDED_DIRS.has(p));
}

function collectCleanTextFiles(dirAbs, baseRel = "", out = []) {
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const rel = baseRel ? `${baseRel}/${ent.name}` : ent.name;
    if (isExcludedRel(rel)) continue;
    const abs = path.join(dirAbs, ent.name);
    if (ent.isDirectory()) {
      collectCleanTextFiles(abs, rel, out);
    } else if (ent.isFile()) {
      out.push({ rel, abs });
    }
  }
  return out;
}

const allTextFiles = collectCleanTextFiles(REPO_ROOT);

// Najpierw przeskanuj wszystkie zbierane pliki źródłowe
const fileContents = new Map();
for (const f of allTextFiles) {
  const stat = fs.statSync(f.abs);
  if (stat.size > 1_500_000) continue; // pomiń ogromne zrzuty JSON/binarne
  if (f.rel === "src/generated/knowledge-index.json") continue; // generowany indeks kodu
  const txt = fs.readFileSync(f.abs, "utf8");
  assertTextClean(f.rel, txt);
  fileContents.set(f.rel, txt);
}

function renderBundle(rels, title) {
  const chunks = [`# ${title}\n# Liczba plików: ${rels.length}\n# Data eksportu: ${new Date().toISOString()}\n\n`];
  for (const rel of rels) {
    const body = fileContents.get(rel);
    if (body === undefined) continue;
    chunks.push(`=== FILE: ${rel} ===\n${body}\n\n`);
  }
  return chunks.join("");
}

const coreBrainRe = /^src\/lib\/(brain|credentialVault|keys|store|aiHelpers|providers\/|autocore\/|modelRouter|modelHub|frontierCascadeRouter|unifiedLlmGateway|readinessGate|permissions|riskGuard|camel|security|secretsVault|autonomousTasks|multiStepEngine|agentRun|agentPlanner|goalRuntime|conversationSession|liveVoice|voice|omniReflex|localToolCommands|liveDirectorEngine)/;
const allRels = Array.from(fileContents.keys());

const part1Rels = allRels.filter((r) => coreBrainRe.test(r));
const part2Rels = allRels.filter((r) => r.startsWith("src/lib/") && !coreBrainRe.test(r));
const part3Rels = allRels.filter(
  (r) =>
    r.startsWith("electron/") ||
    r.startsWith("portable/") ||
    r.startsWith("scripts/") ||
    ["package.json", "tsconfig.json", "vite.config.ts", "index.html"].includes(r),
);
const part4Rels = allRels.filter(
  (r) => r === "src/App.tsx" || r === "src/main.tsx" || r === "src/types.ts" || r.startsWith("src/components/") || r.startsWith("src/styles/"),
);
const part5Rels = allRels.filter((r) => r.startsWith("docs/") || r.startsWith("tests/") || r.endsWith(".md"));

const gitHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
const gitBranch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();

const promptMd = `# JARVIS 7.0 — Pakiet Analityczny Całego Systemu dla Google Gemini
- **Gałąź / Commit:** \`${gitBranch}\` @ \`${gitHead}\`
- **Platforma docelowa:** Dell OptiPlex 7010 (Intel Core i5-3570S bez AVX2, 8 GB DDR3 RAM, Intel HD Graphics 2500, Ubuntu 24.04 LXQt X11, system na USB 3.0)
- **Zasada bezpieczeństwa:** Wszystkie klucze API (\`.env\`), sejfy \`.jvs/.jvault\`, tokeny OAuth i pliki środowiskowe zostały **wykluczone i zweryfikowane bramką anty-wyciekową** przed eksportem.

## Spis paczek w folderze na Google Drive
1. \`00_START_INSTRUKCJA_I_PROMPT_DLA_GEMINI.md\` — ten przewodnik i gotowy prompt analityczny.
2. \`01_KOD_RDZEN_BRAIN_ROUTERY_BEZPIECZENSTWO.txt\` (${part1Rels.length} plików) — \`brain.ts\`, \`CredentialVault\`, katalog modeli/providerów 2026, routery, \`RiskGuard\`, \`LiveDirector\`, \`localToolCommands\`, silniki autonomii i głosu.
3. \`02_KOD_COLAB_MODAL_IOT_LAB_BIZNES.txt\` (${part2Rels.length} plików) — bezprzeglądarkowy \`colabAutoLauncher\`, \`colabZeroTouchDiscovery\`, Electronic Lab, IoT/Druk 3D, ImPULS BI, Skills/MCP, pamięć.
4. \`03_KOD_ELECTRON_LINUX_MCP_PORTABLE.txt\` (${part3Rels.length} plików) — proces główny Electron, \`colab-auto.cjs\`, \`linux-system.cjs\`, \`desktop-pilot.cjs\`, \`laptop-mcp-server.mjs\`, \`omni-bridge.cjs\`.
5. \`04_KOD_INTERFEJS_UI_KOMPONENTY_STYLE.txt\` (${part4Rels.length} plików) — \`App.tsx\`, \`AdaptiveCommandCenter\`, \`ShowcaseWorkspace\`, \`ColabAutoControlCard\`, panele i style.
6. \`05_DOKUMENTACJA_I_TESTY_PODSUMOWANIE.txt\` (${part5Rels.length} plików) — dokumentacja architektoniczna \`docs/\` oraz pełny zestaw testów \`tests/\`.
7. \`JARVIS_7_FULL_SOURCE_CLEAN_2026-12-17.zip\` — kompletne czyste archiwum ZIP wszystkich plików źródłowych projektu.

---

## Gotowy Master Prompt (wklej bezpośrednio w przeglądarce Gemini po wskazaniu powyższych plików)

\`\`\`text
Przeanalizuj załączone paczki kompletnego kodu systemu JARVIS 7.0 (Adaptive Command Center v3 + Live Director WOW + Zero-Leak Multi-Provider Vault + Bezprzeglądarkowy Google Colab + Electron/Linux X11/MCP).

Kontekst sprzętu docelowego: Dell OptiPlex 7010 (Core i5-3570S bez AVX2, 8 GB DDR3 RAM, Intel HD 2500, Ubuntu 24.04 LXQt X11, USB 3.0).

Proszę o głęboką, inżynierską analizę w 5 punktach (po polsku, z odniesieniem wyłącznie do realnych plików i symboli z załączonego kodu):
1. Architektura i przepływ sterowania (App -> localToolCommands / brain -> CredentialVault -> RiskGuard -> Electron IPC / MCP).
2. Ocena bezpieczeństwa i separacji sekretów (~/.config/jarvis/.env vs Chromium storage vs sanitizeFailReason vs RiskGuard).
3. Ocena odporności i ergonomii bezprzeglądarkowego Google Colab (colabAutoLauncher.ts + electron/colab-auto.cjs + ColabAutoControlCard.tsx) oraz routingu multi-provider z rotacją kluczy (NVIDIA NIM Qwen4/Nemotron, Cohere, Cerebras, xAI, Mistral).
4. Identyfikacja ukrytych wąskich gardeł wydajnościowych (RAM 8 GB / USB 3.0 / główny wątek Electron / i915 HD 2500) lub potencjalnych ryzyk wyścigów/błędów brzegowych.
5. Konkretna lista 5–8 najwyżej punktowanych ulepszeń gotowych do wdrożenia w kolejnej iteracji.
\`\`\`
`;

const outputs = [
  ["00_START_INSTRUKCJA_I_PROMPT_DLA_GEMINI.md", promptMd],
  ["01_KOD_RDZEN_BRAIN_ROUTERY_BEZPIECZENSTWO.txt", renderBundle(part1Rels, "01 · RDZEŃ BRAIN, ROUTERY, SEJF, BEZPIECZEŃSTWO, AUTONOMIA")],
  ["02_KOD_COLAB_MODAL_IOT_LAB_BIZNES.txt", renderBundle(part2Rels, "02 · MODUŁY DOMENOWE: COLAB HEADLESS, MODAL, ELECTRONIC LAB, IOT, IMPULS")],
  ["03_KOD_ELECTRON_LINUX_MCP_PORTABLE.txt", renderBundle(part3Rels, "03 · ELECTRON MAIN/PRELOAD, LINUX SYSTEM, MCP SERVER, SCRIPTS")],
  ["04_KOD_INTERFEJS_UI_KOMPONENTY_STYLE.txt", renderBundle(part4Rels, "04 · INTERFEJS UI, KOMPONENTY REACT I STYLE OBSIDIAN SOVEREIGN")],
  ["05_DOKUMENTACJA_I_TESTY_PODSUMOWANIE.txt", renderBundle(part5Rels, "05 · DOKUMENTACJA ARCHITEKTONICZNA I TESTY WERYFIKACYJNE")],
];

for (const [name, content] of outputs) {
  assertTextClean(name, content);
  fs.writeFileSync(path.join(OUT_DIR, name), content, "utf8");
}

// Zbuduj czysty ZIP całego repozytorium z jawnym wykluczeniem sekretów/cache/binariów
const zipPath = path.join(OUT_DIR, "JARVIS_7_FULL_SOURCE_CLEAN_2026-12-17.zip");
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
    "QA/*",
    "release/*",
    "coverage/*",
    ".vite/*",
    ".cache/*",
    "playwright-report/*",
    "test-results/*",
    ".env",
    ".env.*",
    "**/.env",
    "**/.env.*",
    "*.jvs",
    "*.jvault",
    "**/*.jvs",
    "**/*.jvault",
    "*.sqlite",
    "*.db",
    "**/*.sqlite",
    "**/*.db",
  ],
  { cwd: REPO_ROOT },
);

// Twarda weryfikacja zawartości ZIP — zero .env / .jvs / .jvault w archiwum
const zipList = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" });
for (const entry of zipList.split(/\r?\n/)) {
  const e = entry.trim();
  if (!e) continue;
  const base = path.basename(e);
  if (/^\.env/i.test(base) || /\.(jvs|jvault|sqlite|db)$/i.test(base) || /(^|\/)\.git\//.test(e) || /(^|\/)node_modules\//.test(e)) {
    throw new Error(`BLOKADA ANTY-WYCIEKOWA ZIP: Niedozwolony wpis w archiwum: ${e}`);
  }
}

console.log(`✅ Eksport gotowy w ${OUT_DIR}:`);
for (const f of fs.readdirSync(OUT_DIR).sort()) {
  const sz = fs.statSync(path.join(OUT_DIR, f)).size;
  console.log(`  - ${f} (${(sz / 1024).toFixed(1)} KB)`);
}
