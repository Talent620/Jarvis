/**
 * JARVIS 7.0 — Universal Skills Manager (13 domen + Skill Builder + RiskGuard)
 *
 * Wczytuje wbudowane manifesty i opisy z katalogu `skills/`, waliduje je przez Zod,
 * pilnuje blokady eskalacji uprawnień i obsługuje instalację, aktualizację,
 * usuwanie, testowanie oraz Kreator Umiejętności (Skill Builder).
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { z } from "zod";
import { invokeAction, listActions, type GatewayActionContext, type GatewayRiskLevel } from "./capabilityGateway";

export const SKILL_DOMAINS = [
  "linux",
  "browser",
  "coding",
  "documents",
  "multimedia",
  "security",
  "research",
  "electronics",
  "workshop",
  "business",
  "automation",
  "iot",
  "3d-printing",
] as const;

export type SkillDomain = (typeof SKILL_DOMAINS)[number];

const RISK_LEVELS = ["READ", "LOCAL_REVERSIBLE", "SYSTEM", "EXTERNAL", "FINANCIAL", "DESTRUCTIVE"] as const;

const RISK_RANK: Record<GatewayRiskLevel, number> = {
  READ: 1,
  LOCAL_REVERSIBLE: 2,
  SYSTEM: 3,
  EXTERNAL: 4,
  FINANCIAL: 5,
  DESTRUCTIVE: 6,
};

export const SkillInputSchema = z.object({
  name: z.string().min(1),
  type: z.enum(["string", "number", "boolean", "object"]),
  required: z.boolean().optional().default(false),
  description: z.string().optional().default(""),
});

export const SkillManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(2),
  version: z.string().regex(/^\d+\.\d+\.\d+/),
  domain: z.enum(SKILL_DOMAINS),
  description: z.string().min(5),
  inputs: z.array(SkillInputSchema).default([]),
  requiredTools: z.array(z.string()).default([]),
  riskLevel: z.enum(RISK_LEVELS),
  dependencies: z.array(z.string()).default([]),
  successCriteria: z.string().min(3),
  hardwareSkill: z.boolean().default(false),
  hardwareVerified: z.boolean().default(false),
  changelog: z.array(z.string()).default([]),
});

export type SkillManifest = z.infer<typeof SkillManifestSchema>;

export interface SkillRecord {
  manifest: SkillManifest;
  markdown: string;
  builtin: boolean;
  enabled: boolean;
  installedAt: number;
  lastVerifiedAt?: number;
  lastVerifyOk?: boolean;
  lastVerifyNote?: string;
}

export interface SkillHistoryEntry {
  id: string;
  at: number;
  skillId: string;
  status: "EXECUTED" | "BLOCKED" | "VERIFIED" | "ERROR";
  detail: string;
}

// @ts-expect-error Vite AST statyczny glob dla wbudowanych manifestów w skills/
const RAW_MANIFESTS: Record<string, unknown> = import.meta.glob("../../skills/**/manifest.json", { eager: true });
// @ts-expect-error Vite AST statyczny glob dla opisów SKILL.md w skills/
const RAW_MARKDOWNS: Record<string, unknown> = import.meta.glob("../../skills/**/SKILL.md", { query: "?raw", import: "default", eager: true });

const STORAGE_CUSTOM_KEY = "jarvis.skills.custom.v1";
const STORAGE_STATE_KEY = "jarvis.skills.state.v1";
const STORAGE_HIST_KEY = "jarvis.skills.history.v1";

let customSkillsCache: Record<string, SkillRecord> = {};
let stateCache: Record<string, { enabled: boolean; lastVerifiedAt?: number; lastVerifyOk?: boolean; lastVerifyNote?: string }> = {};
let historyCache: SkillHistoryEntry[] = [];
const subs = new Set<() => void>();

function notify(): void {
  subs.forEach((cb) => {
    try {
      cb();
    } catch {
      /* ignore */
    }
  });
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

function saveJsonStorage(key: string, val: unknown): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    /* ignore */
  }
}

function hydrateFromStorage(): void {
  customSkillsCache = loadJsonStorage<Record<string, SkillRecord>>(STORAGE_CUSTOM_KEY, {});
  stateCache = loadJsonStorage(STORAGE_STATE_KEY, {});
  historyCache = loadJsonStorage<SkillHistoryEntry[]>(STORAGE_HIST_KEY, []);
}

hydrateFromStorage();

function loadBuiltinRecords(): SkillRecord[] {
  const out: SkillRecord[] = [];
  const manifestPaths = Object.keys(RAW_MANIFESTS).sort();
  for (let i = 0; i < manifestPaths.length; i++) {
    const mPath = manifestPaths[i];
    const modVal = RAW_MANIFESTS[mPath];
    const rawObj = (modVal && typeof modVal === "object" && "default" in (modVal as Record<string, unknown>))
      ? (modVal as { default: unknown }).default
      : modVal;
    const parsed = SkillManifestSchema.safeParse(rawObj);
    if (!parsed.success) continue;
    const mdPath = mPath.replace(/manifest\.json$/, "SKILL.md");
    const rawMd = RAW_MARKDOWNS[mdPath];
    const mdStr = typeof rawMd === "string"
      ? rawMd
      : (rawMd && typeof rawMd === "object" && "default" in (rawMd as Record<string, unknown>))
        ? String((rawMd as { default: unknown }).default || "")
        : `# ${parsed.data.name}`;
    const st = stateCache[parsed.data.id];
    out.push({
      manifest: parsed.data,
      markdown: mdStr,
      builtin: true,
      enabled: st ? st.enabled !== false : true,
      installedAt: 0,
      lastVerifiedAt: st?.lastVerifiedAt,
      lastVerifyOk: st?.lastVerifyOk,
      lastVerifyNote: st?.lastVerifyNote,
    });
  }
  return out;
}

export function subscribeSkills(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

export function listSkills(domain?: SkillDomain | "all"): SkillRecord[] {
  const builtins = loadBuiltinRecords();
  const byId = new Map<string, SkillRecord>();
  for (let i = 0; i < builtins.length; i++) {
    byId.set(builtins[i].manifest.id, builtins[i]);
  }
  const customKeys = Object.keys(customSkillsCache);
  for (let i = 0; i < customKeys.length; i++) {
    const rec = customSkillsCache[customKeys[i]];
    if (rec && SkillManifestSchema.safeParse(rec.manifest).success) {
      const st = stateCache[rec.manifest.id];
      byId.set(rec.manifest.id, {
        ...rec,
        enabled: st ? st.enabled !== false : rec.enabled !== false,
        lastVerifiedAt: st?.lastVerifiedAt ?? rec.lastVerifiedAt,
        lastVerifyOk: st?.lastVerifyOk ?? rec.lastVerifyOk,
        lastVerifyNote: st?.lastVerifyNote ?? rec.lastVerifyNote,
      });
    }
  }
  const all = Array.from(byId.values());
  if (!domain || domain === "all") return all;
  return all.filter((s) => s.manifest.domain === domain);
}

export function searchSkills(query: string, domain: SkillDomain | "all" = "all"): SkillRecord[] {
  const q = String(query || "").toLowerCase().trim();
  const base = listSkills(domain);
  if (!q) return base;
  return base.filter((s) =>
    s.manifest.id.toLowerCase().indexOf(q) >= 0 ||
    s.manifest.name.toLowerCase().indexOf(q) >= 0 ||
    s.manifest.description.toLowerCase().indexOf(q) >= 0 ||
    s.manifest.domain.toLowerCase().indexOf(q) >= 0,
  );
}

export function getSkill(skillId: string): SkillRecord | undefined {
  return listSkills().find((s) => s.manifest.id === skillId);
}

function appendHistory(entry: Omit<SkillHistoryEntry, "id" | "at">): void {
  const rec: SkillHistoryEntry = {
    id: `sk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    ...entry,
  };
  historyCache = [rec, ...historyCache].slice(0, 100);
  saveJsonStorage(STORAGE_HIST_KEY, historyCache);
  notify();
}

export function listSkillHistory(): SkillHistoryEntry[] {
  return historyCache.slice();
}

export function setSkillEnabled(skillId: string, enabled: boolean): boolean {
  const found = getSkill(skillId);
  if (!found) return false;
  stateCache[skillId] = { ...(stateCache[skillId] || { enabled: true }), enabled };
  saveJsonStorage(STORAGE_STATE_KEY, stateCache);
  notify();
  return true;
}

/**
 * Instaluje lokalną lub jawną paczkę Skilla po rygorystycznej walidacji Zod.
 * Zakaz automatycznego uruchamiania skryptów z niezaufanych URL w sieci.
 */
export function installSkillPackage(pkg: {
  manifest: unknown;
  markdown: string;
  sourceUrl?: string;
}): { ok: boolean; skill?: SkillRecord; error?: string } {
  if (pkg.sourceUrl && /^https?:\/\//i.test(pkg.sourceUrl) && !/^https:\/\/(localhost|127\.0\.0\.1)/i.test(pkg.sourceUrl)) {
    return {
      ok: false,
      error: "UNTRUSTED_REMOTE_SKILL_BLOCKED: zabronione jest pobieranie i wykonywanie niezweryfikowanego kodu skilli z Internetu.",
    };
  }
  const parsed = SkillManifestSchema.safeParse(pkg.manifest);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Nieprawidłowy manifest Skilla: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
    };
  }
  // Bezpieczeństwo sprzętu: nowo instalowany skill sprzętowy startuje zawsze z hardwareVerified=false
  const cleanManifest: SkillManifest = parsed.data.hardwareSkill
    ? { ...parsed.data, hardwareVerified: false }
    : parsed.data;

  const rec: SkillRecord = {
    manifest: cleanManifest,
    markdown: String(pkg.markdown || `# ${cleanManifest.name}`),
    builtin: false,
    enabled: true,
    installedAt: Date.now(),
  };
  customSkillsCache[cleanManifest.id] = rec;
  saveJsonStorage(STORAGE_CUSTOM_KEY, customSkillsCache);
  notify();
  return { ok: true, skill: rec };
}

export function updateSkill(skillId: string, patch: { version?: string; description?: string; markdown?: string; changelogNote?: string }): { ok: boolean; error?: string } {
  const cur = getSkill(skillId);
  if (!cur) return { ok: false, error: "Nie znaleziono Skilla." };
  const nextManifest: SkillManifest = {
    ...cur.manifest,
    version: patch.version || cur.manifest.version,
    description: patch.description || cur.manifest.description,
    changelog: patch.changelogNote ? [patch.changelogNote, ...cur.manifest.changelog] : cur.manifest.changelog,
  };
  const check = SkillManifestSchema.safeParse(nextManifest);
  if (!check.success) return { ok: false, error: check.error.issues.map((i) => i.message).join("; ") };

  customSkillsCache[skillId] = {
    ...cur,
    manifest: check.data,
    markdown: patch.markdown !== undefined ? patch.markdown : cur.markdown,
    builtin: cur.builtin,
  };
  saveJsonStorage(STORAGE_CUSTOM_KEY, customSkillsCache);
  notify();
  return { ok: true };
}

export function removeSkill(skillId: string): { ok: boolean; error?: string } {
  const cur = getSkill(skillId);
  if (!cur) return { ok: false, error: "Nie znaleziono Skilla." };
  if (cur.builtin && !customSkillsCache[skillId]) {
    return { ok: false, error: "Wbudowane Skille można wyłączyć, nie usunąć trwale z paczki." };
  }
  delete customSkillsCache[skillId];
  delete stateCache[skillId];
  saveJsonStorage(STORAGE_CUSTOM_KEY, customSkillsCache);
  saveJsonStorage(STORAGE_STATE_KEY, stateCache);
  notify();
  return { ok: true };
}

/**
 * Kreator Umiejętności (Skill Builder): generuje manifest, SKILL.md oraz reguły bezpieczeństwa.
 * Twarda zasada: nigdy nie oznacza Skilla sprzętowego jako zweryfikowanego przed potwierdzeniem fizycznego sprzętu.
 */
export function buildSkillPackage(spec: {
  id: string;
  name: string;
  domain: SkillDomain;
  description: string;
  requiredTools?: string[];
  riskLevel?: GatewayRiskLevel;
  hardwareSkill?: boolean;
}): { ok: boolean; manifest?: SkillManifest; markdown?: string; error?: string } {
  const cleanId = String(spec.id || spec.name || "skill")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "custom-skill";

  const isHardware = Boolean(
    spec.hardwareSkill ||
    spec.domain === "iot" ||
    spec.domain === "3d-printing" ||
    /drukark|chiron|marlin|esp32|mqtt|serial|octoprint/i.test(`${spec.name} ${spec.description}`),
  );

  const manifestCandidate = {
    id: cleanId,
    name: spec.name,
    version: "1.0.0",
    domain: spec.domain,
    description: spec.description,
    inputs: [{ name: "query", type: "string" as const, required: false, description: "Parametr wejściowy zadania" }],
    requiredTools: spec.requiredTools || [],
    riskLevel: spec.riskLevel || (isHardware ? "SYSTEM" : "LOCAL_REVERSIBLE"),
    dependencies: isHardware ? ["hardware-handshake"] : [],
    successCriteria: isHardware
      ? "Wymaga potwierdzenia połączenia fizycznego przed sterowaniem sprzętem."
      : "Poprawna walidacja kontraktu i wyjście bez błędów.",
    hardwareSkill: isHardware,
    hardwareVerified: false, // NIGDY true przed potwierdzeniem fizycznego połączenia
    changelog: ["1.0.0: Wygenerowano przez JARVIS Skill Builder"],
  };

  const markdown = [
    `# ${manifestCandidate.name}`,
    "",
    manifestCandidate.description,
    "",
    "## Bezpieczeństwo i Uprawnienia",
    `- Poziom RiskGuard: \`${manifestCandidate.riskLevel}\``,
    isHardware
      ? "- **Status sprzętowy:** `NIEZWERYFIKOWANY FIZYCZNIE (hardwareVerified: false)` — potwierdź port/połączenie przed użyciem na realnym urządzeniu."
      : "- Narzędzie lokalne zgodne z bramką Capability Gateway.",
    "",
    "## Kryteria poprawności",
    `- ${manifestCandidate.successCriteria}`,
  ].join("\n");

  const installed = installSkillPackage({ manifest: manifestCandidate, markdown });
  if (!installed.ok || !installed.skill) return { ok: false, error: installed.error };
  return { ok: true, manifest: installed.skill.manifest, markdown: installed.skill.markdown };
}

export function confirmHardwareHandshake(skillId: string, confirmedConnected: boolean): boolean {
  const cur = getSkill(skillId);
  if (!cur || !confirmedConnected) return false;
  customSkillsCache[skillId] = {
    ...cur,
    manifest: { ...cur.manifest, hardwareVerified: true },
  };
  saveJsonStorage(STORAGE_CUSTOM_KEY, customSkillsCache);
  notify();
  return true;
}

export function verifySkill(skillId: string): { ok: boolean; checks: string[]; warning?: string } {
  const cur = getSkill(skillId);
  if (!cur) return { ok: false, checks: ["Nie znaleziono Skilla."] };

  const checks: string[] = [];
  const valid = SkillManifestSchema.safeParse(cur.manifest).success;
  checks.push(valid ? "Schema Zod manifestu: OK" : "Schema Zod manifestu: BŁĄD");
  checks.push(cur.markdown.trim().length >= 10 ? "Instrukcja SKILL.md: OK" : "Instrukcja SKILL.md: pusta");

  const ok = valid && cur.markdown.trim().length >= 10;
  let warning: string | undefined;

  if (cur.manifest.hardwareSkill && !cur.manifest.hardwareVerified) {
    warning = "Skill sprzętowy NIE JEST zweryfikowany do sterowania fizycznego (brak potwierdzenia połączenia).";
    checks.push("Połączenie fizyczne: NIEPOTWIERDZONE (bezpieczny tryb offline)");
  }

  stateCache[skillId] = {
    ...(stateCache[skillId] || { enabled: cur.enabled }),
    enabled: cur.enabled,
    lastVerifiedAt: Date.now(),
    lastVerifyOk: ok,
    lastVerifyNote: warning || "Zweryfikowano kontrakt Skilla",
  };
  saveJsonStorage(STORAGE_STATE_KEY, stateCache);
  appendHistory({
    skillId,
    status: "VERIFIED",
    detail: warning || "Weryfikacja zakończona pomyślnie",
  });
  return { ok, checks, warning };
}

export async function executeSkill(
  skillId: string,
  opts: {
    requestedRisk?: GatewayRiskLevel;
    gatewayActionId?: string;
    input?: unknown;
    ctx?: GatewayActionContext;
  } = {},
): Promise<{ ok: boolean; status: string; message: string; result?: unknown }> {
  const cur = getSkill(skillId);
  if (!cur) {
    return { ok: false, status: "NOT_FOUND", message: `Nie znaleziono Skilla „${skillId}”.` };
  }
  if (!cur.enabled) {
    appendHistory({ skillId, status: "BLOCKED", detail: "Skill jest wyłączony" });
    return { ok: false, status: "DISABLED", message: `Skill „${cur.manifest.name}” jest wyłączony.` };
  }

  // Egzekwowanie poziomu ryzyka — blokada eskalacji uprawnień
  const declaredRank = RISK_RANK[cur.manifest.riskLevel];
  const reqRisk = opts.requestedRisk || cur.manifest.riskLevel;
  const reqRank = RISK_RANK[reqRisk];
  if (reqRank > declaredRank) {
    const msg = `SKILL_PRIVILEGE_ESCALATION_BLOCKED: Skill „${skillId}” ma poziom ${cur.manifest.riskLevel}, nie może wykonać operacji ${reqRisk}.`;
    appendHistory({ skillId, status: "BLOCKED", detail: msg });
    return { ok: false, status: "PRIVILEGE_ESCALATION_BLOCKED", message: msg };
  }

  if (opts.gatewayActionId) {
    const act = listActions().find((a) => a.id === opts.gatewayActionId);
    if (act && RISK_RANK[act.risk] > declaredRank) {
      const msg = `SKILL_PRIVILEGE_ESCALATION_BLOCKED: akcja „${act.id}” (${act.risk}) przekracza uprawnienia Skilla (${cur.manifest.riskLevel}).`;
      appendHistory({ skillId, status: "BLOCKED", detail: msg });
      return { ok: false, status: "PRIVILEGE_ESCALATION_BLOCKED", message: msg };
    }
    const gwRes = await invokeAction(opts.gatewayActionId, opts.input, opts.ctx || { origin: "chat" });
    appendHistory({
      skillId,
      status: gwRes.ok ? "EXECUTED" : "BLOCKED",
      detail: gwRes.message || gwRes.status,
    });
    return {
      ok: gwRes.ok,
      status: gwRes.status,
      message: gwRes.message || (gwRes.ok ? "Wykonano akcję Skilla." : "Zablokowano przez RiskGuard."),
      result: gwRes.result,
    };
  }

  appendHistory({ skillId, status: "EXECUTED", detail: `Wykonano lokalnie (${cur.manifest.domain})` });
  return {
    ok: true,
    status: "EXECUTED",
    message: `Skill „${cur.manifest.name}” (${cur.manifest.domain}) wykonany zgodnie z manifestem ${cur.manifest.version}.`,
    result: { skillId, hardwareVerified: cur.manifest.hardwareVerified },
  };
}

export function resetSkillsManagerForTests(): void {
  customSkillsCache = {};
  stateCache = {};
  historyCache = [];
  saveJsonStorage(STORAGE_CUSTOM_KEY, {});
  saveJsonStorage(STORAGE_STATE_KEY, {});
  saveJsonStorage(STORAGE_HIST_KEY, []);
  notify();
}
