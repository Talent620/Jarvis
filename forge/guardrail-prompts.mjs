/**
 * JARVIS FORGE 9.0 — Stałe Prompty Ochronne dla Darmowych Modeli & Walidator Bezpieczeństwa Worktree.
 *
 * Chroni repozytorium przed typowymi błędami słabszych lub darmowych modeli (kasowanie eksportów,
 * łamanie kontraktu ES2019, dodawanie blur/oklab w CSS, wycieki sekretów).
 */
import fs from "node:fs";
import path from "node:path";
import { atomicWriteFile, scanSecretsInText } from "./security.mjs";
import { CLI_HARNESS_SWE_PLAYBOOK } from "./coding-knowledge.mjs";

export const DEFAULT_GUARDRAILS = [
  {
    id: "surgical_diff",
    label: "Minimalny chirurgiczny diff",
    description: "Nie przepisuj całych plików, nie usuwaj istniejących eksportów, tras API ani atrybutów data-testid.",
    enabled: true,
    promptLine: "Rób minimalny, chirurgiczny diff. Nie usuwaj istniejących eksportów, tras API, handlerów IPC ani atrybutów data-testid.",
  },
  {
    id: "es2019_skia_safe",
    label: "Kontrakt ES2019 + Zero-Blur / Zero-Oklab",
    description: "W src/ zero lookbehind, \\p{...}, .replaceAll(), .at(); w src/styles/ zero backdrop-filter: blur i in oklab/oklch.",
    enabled: true,
    promptLine: "Zachowaj 100% kompatybilności ES2019 w src/ (zero lookbehind, \\p{...}, flagi /u, .replaceAll(), .at()). W CSS zero backdrop-filter: blur, zero in oklab/oklch oraz zero :has(/:where(.",
  },
  {
    id: "zero_secret_leak",
    label: "Zero wycieków sekretów & shell: false",
    description: "Żadnych kluczy API, tokenów OAuth ani haseł w kodzie/logach; podprocesy uruchamiaj wyłącznie przez shell: false.",
    enabled: true,
    promptLine: "Nigdy nie zapisuj kluczy API, tokenów OAuth ani haseł w kodzie, testach lub logach. Każde wywołanie podprocesu musi używać shell: false i sanityzowanego środowiska.",
  },
  {
    id: "proof_before_done",
    label: "Dowód wykonania przed zakończeniem",
    description: "Sprawdź importy, typy oraz przypadki brzegowe; nie deklaruj sukcesu bez pokrycia w rzeczywistym stanie plików.",
    enabled: true,
    promptLine: "Przed zakończeniem zweryfikuj importy, typy i przypadki brzegowe. Nie twierdź, że testy przeszły, jeśli ich nie uruchomiłeś.",
  },
  {
    id: "polish_ux",
    label: "Polskie komunikaty UI i podsumowania",
    description: "Wszystkie etykiety interfejsu, komunikaty błędów i podsumowania zmian pisz naturalną polszczyzną.",
    enabled: true,
    promptLine: "Wszystkie komunikaty UI, opisy błędów, komentarze pomocnicze i końcowe podsumowanie zmian pisz po polsku.",
  },
];

export const REPO_PRIVACY_POLICIES = new Set([
  "eea_safe_free",
  "public_sandbox",
  "private_client_repo",
]);

function configPathForRepo(repoRoot) {
  return path.join(path.resolve(repoRoot), ".jarvis-forge", "guardrails.json");
}

function normalizeRules(inputRules) {
  if (!Array.isArray(inputRules)) {
    return DEFAULT_GUARDRAILS.map((r) => ({ ...r }));
  }
  const byId = new Map();
  for (const item of inputRules) {
    if (item && typeof item.id === "string") {
      byId.set(item.id, Boolean(item.enabled));
    }
  }
  return DEFAULT_GUARDRAILS.map((def) => ({
    ...def,
    enabled: byId.has(def.id) ? byId.get(def.id) : def.enabled,
  }));
}

export function loadGuardrailConfig(repoRoot) {
  const filePath = configPathForRepo(repoRoot);
  const fallback = {
    rules: DEFAULT_GUARDRAILS.map((r) => ({ ...r })),
    customPromptText: "",
    repoPrivacyPolicy: "eea_safe_free",
    privacyAllowlist: [],
    updatedAt: null,
  };
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const policy = REPO_PRIVACY_POLICIES.has(String(raw?.repoPrivacyPolicy || ""))
      ? String(raw.repoPrivacyPolicy)
      : "eea_safe_free";
    const allowlist = Array.isArray(raw?.privacyAllowlist)
      ? raw.privacyAllowlist.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean).slice(0, 20)
      : [];
    return {
      rules: normalizeRules(raw?.rules),
      customPromptText: String(raw?.customPromptText || "").slice(0, 4000),
      repoPrivacyPolicy: policy,
      privacyAllowlist: allowlist,
      updatedAt: raw?.updatedAt || null,
    };
  } catch {
    return fallback;
  }
}

export function saveGuardrailConfig(repoRoot, patch = {}) {
  const cur = loadGuardrailConfig(repoRoot);
  const nextPolicy = patch.repoPrivacyPolicy && REPO_PRIVACY_POLICIES.has(String(patch.repoPrivacyPolicy))
    ? String(patch.repoPrivacyPolicy)
    : cur.repoPrivacyPolicy;
  const nextAllowlist = Array.isArray(patch.privacyAllowlist)
    ? patch.privacyAllowlist.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean).slice(0, 20)
    : cur.privacyAllowlist;

  let nextRules = cur.rules;
  if (Array.isArray(patch.enabledRuleIds)) {
    const enabledSet = new Set(patch.enabledRuleIds.map((x) => String(x)));
    nextRules = DEFAULT_GUARDRAILS.map((def) => ({
      ...def,
      enabled: enabledSet.has(def.id),
    }));
  } else if (Array.isArray(patch.rules)) {
    nextRules = normalizeRules(patch.rules);
  }

  const next = {
    rules: nextRules,
    customPromptText: typeof patch.customPromptText === "string"
      ? patch.customPromptText.slice(0, 4000)
      : cur.customPromptText,
    repoPrivacyPolicy: nextPolicy,
    privacyAllowlist: nextAllowlist,
    updatedAt: new Date().toISOString(),
  };

  const filePath = configPathForRepo(repoRoot);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  atomicWriteFile(filePath, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  return next;
}

export function buildGuardrailPromptBlock(config) {
  const cfg = config || { rules: DEFAULT_GUARDRAILS, customPromptText: "" };
  const activeLines = (cfg.rules || DEFAULT_GUARDRAILS)
    .filter((r) => r && r.enabled && r.promptLine)
    .map((r, idx) => `${idx + 1}. [${r.id}] ${r.promptLine}`);
  const custom = String(cfg.customPromptText || "").trim();
  if (!activeLines.length && !custom) return "";
  const parts = ["[STAŁE ZASADY OCHRONNE JARVIS FORGE]"];
  if (activeLines.length) parts.push(...activeLines);
  if (custom) parts.push(`Dodatkowa instrukcja właściciela:\n${custom}`);
  parts.push("[KONIEC ZASAD OCHRONNYCH]");
  parts.push("");
  parts.push(CLI_HARNESS_SWE_PLAYBOOK);
  return parts.join("\n");
}

/**
 * Zwaliduj zmienione pliki w izolowanym git worktree przed udostępnieniem łatki jako READY_TO_APPLY.
 */
export function validateWorktreeSafety(worktreePath, changedFiles = []) {
  const violations = [];
  for (const entry of changedFiles) {
    const rel = typeof entry === "string" ? entry : String(entry?.path || "");
    const action = typeof entry === "object" && entry?.action ? entry.action : "modified";
    if (!rel || action === "deleted") continue;
    const abs = path.join(worktreePath, rel);
    if (!fs.existsSync(abs)) continue;
    let stat;
    try { stat = fs.statSync(abs); } catch { continue; }
    if (!stat.isFile() || stat.size > 1_500_000) continue;
    let content = "";
    try { content = fs.readFileSync(abs, "utf8"); } catch { continue; }

    // 1. Skan sekretów
    const secHits = scanSecretsInText(content);
    if (secHits && secHits.length > 0) {
      violations.push({ file: rel, rule: "zero_secret_leak", detail: `Wykryto potencjalny sekret (${secHits[0]})` });
    }

    // 2. Kontrakt ES2019 w src/*.ts|tsx|js|jsx (ignorując testy i pliki deklaracji)
    const normRel = rel.replace(/\\/g, "/");
    if (normRel.startsWith("src/") && /\.(ts|tsx|js|jsx|mjs)$/.test(normRel) && !/\.d\.ts$/.test(normRel)) {
      if (/\(\?<[=!]/.test(content)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolony lookbehind (?<= / (?<! w src/ (ES2019)." });
      }
      if (/\\p\{/.test(content)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolona klasa Unicode \\p{...} w src/ (ES2019)." });
      }
      if (/\.replaceAll\(/.test(content)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolone .replaceAll() w src/ (ES2019)." });
      }
      if (/\.at\(/.test(content)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolone .at() w src/ (ES2019)." });
      }
    }

    // 3. Zero-Blur / Zero-Oklab / Zero-CSS4 w src/styles/*.css
    if (normRel.startsWith("src/styles/") && normRel.endsWith(".css")) {
      const stripped = content.replace(/\/\*[\s\S]*?\*\//g, "");
      if (/(?:-webkit-)?backdrop-filter\s*:\s*blur/i.test(stripped)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolone backdrop-filter: blur w src/styles/." });
      }
      if (/\bin\s+oklab\b|\bin\s+oklch\b/i.test(stripped)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolona interpolacja in oklab/oklch w src/styles/ (błąd BGR Skia)." });
      }
      if (/:has\(|:where\(/.test(stripped)) {
        violations.push({ file: rel, rule: "es2019_skia_safe", detail: "Niedozwolony selektor :has( lub :where( w src/styles/." });
      }
    }
  }
  return {
    ok: violations.length === 0,
    violations,
  };
}
