#!/usr/bin/env node
/**
 * Skan sekretów — blokuje commit/dodanie realnych kluczy API.
 * Domyślnie skanuje TYLKO dodane linie ze staging (git diff --cached); z flagą --all
 * skanuje wszystkie śledzone pliki. Progi długości dobrane tak, by NIE blokować
 * placeholderów (np. "sk-or-v1-abc"), prefiksów w detekcji ("sk-ant-") ani docsów.
 *
 * Pominięcie pojedynczej linii: dopisz komentarz  secret-scan-allow
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const git = (args) => execFileSync("git", args, {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
  windowsHide: true,
});

const PATTERNS = [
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
// Pliki samego skanera i dokumentacji wzorców pomijamy; testy są skanowane (fikcyjne próbki oznaczaj: secret-scan-allow).
const SKIP = [/scripts\/secret-scan\.mjs$/, /SECURITY\.md$/, /\.githooks\//];

const all = process.argv.includes("--all");
const lines = [];
try {
  if (all) {
    const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
    for (const f of files) {
      if (SKIP.some((re) => re.test(f))) continue;
      let body = "";
      try { body = readFileSync(f, "utf8"); } catch { continue; }
      body.split("\n").forEach((text, i) => lines.push({ file: f, n: i + 1, text }));
    }
  } else {
    // Dodane linie ze staging (format: +treść, z nagłówkami plików).
    const diff = git(["diff", "--cached", "--unified=0", "--no-color"]);
    let file = "";
    for (const raw of diff.split("\n")) {
      if (raw.startsWith("+++ b/")) { file = raw.slice(6); continue; }
      if (raw.startsWith("+") && !raw.startsWith("+++")) lines.push({ file, n: 0, text: raw.slice(1) });
    }
  }
} catch (e) {
  console.error("🚫 secret-scan: nie udało się odczytać gita (fail-closed):", e.message);
  process.exit(2);
}

const hits = [];
for (const { file, n, text } of lines) {
  if (SKIP.some((re) => re.test(file))) continue;
  if (/secret-scan-allow/.test(text)) continue;
  for (const p of PATTERNS) {
    if (p.re.test(text)) hits.push({ file, n, name: p.name, text: text.trim().slice(0, 100) });
  }
}

if (hits.length) {
  console.error("\n🚫 SKAN SEKRETÓW: wykryto potencjalne klucze API — commit zablokowany.\n");
  for (const h of hits) console.error(`  • [${h.name}] ${h.file}${h.n ? ":" + h.n : ""}\n      ${h.text}`);
  console.error("\nUsuń sekret z kodu (użyj env/sekretów BFF). Jeśli to fałszywy alarm, dopisz w linii: secret-scan-allow\n");
  process.exit(1);
}
console.log("✅ Skan sekretów: czysto.");
process.exit(0);
