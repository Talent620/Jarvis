#!/usr/bin/env node
/**
 * ETAP 0 — Diagnostyka „Król Jarvis” (100% prywatności, tylko odczyt!).
 *
 * NIGDY nie czyta ani nie wypisuje treści prywatnych rozmów, argumentów narzędzi (`argumenty`/`wynik`),
 * maili, zawartości `MEMORY.md` ani wierszy baz danych. Zbiera wyłącznie:
 *   - zagregowane liczniki z audit.jsonl (`narzedzie`, `status`, `ryzyko`, `czas`),
 *   - zagregowane klasy błędów z jarvis-errors.jsonl (`module`, `errorCode`, `occurrenceCount`, `lastSeenAt`),
 *   - inwentaryzację 8 kopii kodu, launcherów, ~/.config/*jarvis*, magazynów pamięci i portu Postgres :5432.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { pathToFileURL } from "node:url";

const HOME = os.homedir();
const DEFAULT_LATEST = path.join(HOME, "Jarvis-latest");

const KNOWN_ERROR_PATTERNS = [
  { id: "settings_panel_chunk", labelPl: "Ładowanie ekranu Ustawienia (SettingsPanel)", re: /SettingsPanel|Loading chunk.*Settings|dynamically imported module.*Settings/i },
  { id: "indexeddb_unavailable", labelPl: "IndexedDB nie odpowiada / awaryjny localStorage", re: /IndexedDB|IDBDatabase|InvalidStateError/i },
  { id: "memory_server_unhealthy", labelPl: "Serwer pamięci długoterminowej timeout/unhealthy", re: /memory.?server|unhealthy|serwer pami/i },
  { id: "ref_is_not_defined", labelPl: "ReferenceError: X is not defined", re: /is not defined/i },
  { id: "locality_blocked", labelPl: "LOCALITY_BLOCKED (Ollama bez potwierdzenia lokalności)", re: /LOCALITY_BLOCKED/i },
  { id: "context_4096_overflow", labelPl: "Przekroczenie okna kontekstu (np. 4096)", re: /\b4096\b|context.?length|exceeds.*context/i },
  { id: "provider_silent", labelPl: "Dostawca AI milczy / niedostępny", re: /milczy|żaden dostawca|no provider|provider.*unavailable/i },
];

function dirSizeBytesShallow(dirPath) {
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dirPath, e.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isFile()) total += st.size;
      } catch {
        // ignore unreadable entries
      }
    }
  } catch {
    return 0;
  }
  return total;
}

function checkTcpPort(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* ignore */ }
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(false));
    sock.once("error", () => done(false));
    sock.connect(port, host);
  });
}

function analyzeAuditLog(auditPath) {
  const out = {
    exists: fs.existsSync(auditPath),
    total: 0,
    uniqueTools: 0,
    range: { first: null, last: null },
    statuses: {},
    risks: {},
    topTools: [],
  };
  if (!out.exists) return out;

  const tools = new Map();
  const lines = fs.readFileSync(auditPath, "utf8").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    out.total += 1;
    const tool = String(obj.narzedzie || obj.tool || "unknown");
    const status = String(obj.status || "unknown");
    const risk = String(obj.ryzyko || obj.risk || "unknown");
    const ts = obj.czas ? String(obj.czas) : "";
    if (ts) {
      if (!out.range.first || ts < out.range.first) out.range.first = ts;
      if (!out.range.last || ts > out.range.last) out.range.last = ts;
    }
    out.statuses[status] = (out.statuses[status] || 0) + 1;
    out.risks[risk] = (out.risks[risk] || 0) + 1;

    const prev = tools.get(tool) || { tool, total: 0, ok: 0, error: 0, denied: 0 };
    prev.total += 1;
    if (status === "ok") prev.ok += 1;
    else if (status === "error") prev.error += 1;
    else if (status === "denied") prev.denied += 1;
    tools.set(tool, prev);
  }
  out.uniqueTools = tools.size;
  out.topTools = [...tools.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, 15);
  return out;
}

function analyzeErrorLog(errPath) {
  const out = {
    exists: fs.existsSync(errPath),
    lines: 0,
    badLines: 0,
    range: { first: null, last: null },
    patterns: KNOWN_ERROR_PATTERNS.map((p) => ({ id: p.id, labelPl: p.labelPl, count: 0, lastSeenAt: null })),
    topModules: [],
  };
  if (!out.exists) return out;

  const mods = new Map();
  const lines = fs.readFileSync(errPath, "utf8").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      out.badLines += 1;
      continue;
    }
    out.lines += 1;
    const cnt = Math.max(1, Number(obj.occurrenceCount || obj.count || 1) || 1);
    const ts = String(obj.lastSeenAt || obj.timestamp || "");
    if (ts) {
      if (!out.range.first || ts < out.range.first) out.range.first = ts;
      if (!out.range.last || ts > out.range.last) out.range.last = ts;
    }
    const mod = String(obj.module || obj.source || "unknown");
    const mRec = mods.get(mod) || { module: mod, count: 0, lastSeenAt: "" };
    mRec.count += cnt;
    if (ts > mRec.lastSeenAt) mRec.lastSeenAt = ts;
    mods.set(mod, mRec);

    const hay = `${obj.module || ""} ${obj.errorCode || ""} ${obj.message || ""}`;
    for (let i = 0; i < KNOWN_ERROR_PATTERNS.length; i += 1) {
      if (KNOWN_ERROR_PATTERNS[i].re.test(hay)) {
        out.patterns[i].count += cnt;
        if (ts && (!out.patterns[i].lastSeenAt || ts > out.patterns[i].lastSeenAt)) {
          out.patterns[i].lastSeenAt = ts;
        }
      }
    }
  }
  out.topModules = [...mods.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  return out;
}

function listFiles(dirPath, suffix) {
  try {
    return fs.readdirSync(dirPath).filter((f) => f.endsWith(suffix));
  } catch {
    return [];
  }
}

function inventoryCopies(latestRoot) {
  const latestLib = new Set(listFiles(path.join(latestRoot, "src", "lib"), ".ts"));
  const latestComp = new Set(listFiles(path.join(latestRoot, "src", "components"), ".tsx"));

  const aiSpace = "/mnt/ai_space";
  let voiceCandidates = [];
  try {
    voiceCandidates = fs.readdirSync(aiSpace)
      .filter((n) => n.startsWith("JARVIS_VOICE_CANDIDATE"))
      .map((n) => path.join(aiSpace, n));
  } catch {
    voiceCandidates = [];
  }

  const copyPaths = [
    latestRoot,
    path.join(HOME, "JARVIS_7", "JARVIS_7_SCALONY_2026-12-22"),
    path.join(HOME, "JARVIS-GEMINI-LITE"),
    path.join(aiSpace, "JARVIS_CODE_FREE_20261008"),
    path.join(aiSpace, "JARVIS_MISSION_20260912", "INTEGRATION", "JARVIS"),
    ...voiceCandidates,
    path.join(aiSpace, "JARVIS_CHAT_TERMINAL_20261003"),
    path.join(aiSpace, "JARVIS_UDOO_NEXUS"),
  ];

  return copyPaths.map((cp) => {
    const exists = fs.existsSync(cp);
    if (!exists) return { path: cp, exists: false, version: null, uniqueLibCount: 0, uniqueCompCount: 0, sampleUniqueLib: [], sampleUniqueComp: [] };
    let version = "no-package-json";
    const pkgPath = path.join(cp, "package.json");
    if (fs.existsSync(pkgPath)) {
      try {
        version = JSON.parse(fs.readFileSync(pkgPath, "utf8")).version || "?";
      } catch {
        version = "parse-error";
      }
    }
    const libFiles = listFiles(path.join(cp, "src", "lib"), ".ts");
    const compFiles = listFiles(path.join(cp, "src", "components"), ".tsx");
    const uniqueLib = libFiles.filter((f) => !latestLib.has(f)).sort();
    const uniqueComp = compFiles.filter((f) => !latestComp.has(f)).sort();
    return {
      path: cp,
      exists: true,
      version,
      uniqueLibCount: uniqueLib.length,
      uniqueCompCount: uniqueComp.length,
      sampleUniqueLib: uniqueLib.slice(0, 12),
      sampleUniqueComp: uniqueComp.slice(0, 12),
    };
  });
}

function inventoryConfigs() {
  const cfgRoot = path.join(HOME, ".config");
  try {
    return fs.readdirSync(cfgRoot)
      .filter((n) => /jarvis/i.test(n))
      .sort()
      .map((n) => {
        const full = path.join(cfgRoot, n);
        return { name: n, path: full, shallowBytes: dirSizeBytesShallow(full) };
      });
  } catch {
    return [];
  }
}

function inventoryMemoryStores(latestRoot) {
  const candidates = [
    path.join(HOME, ".config", "jarvis", "doc-brain-fts5.db"),
    path.join(HOME, ".config", "jarvis-ai-assistant", "jarvis-live", "memory.sqlite"),
    path.join(HOME, ".config", "jarvis-ai-assistant", "jarvis-live", "jarvis_neg_knowledge.sqlite"),
    path.join(HOME, ".config", "jarvis-ai-assistant", "jarvis-forge", "quota.sqlite"),
    path.join(HOME, ".config", "jarvis-ai-assistant", "goals", "goals-v1.json"),
    path.join(HOME, ".config", "jarvis-ai-assistant", "durable-monitors", "goals-v1.json"),
    path.join(HOME, ".openjarvis", "MEMORY.md"),
    path.join(latestRoot, ".jarvis-forge", "memory.sqlite"),
    path.join(latestRoot, ".jarvis-forge", "memory.json"),
    path.join(latestRoot, "project-memory", "CURRENT_STATE.json"),
  ];
  return candidates.map((p) => {
    try {
      const st = fs.statSync(p);
      return { path: p, exists: true, bytes: st.size };
    } catch {
      return { path: p, exists: false, bytes: 0 };
    }
  });
}

export async function runKingdomDiagnostics(latestRoot = DEFAULT_LATEST) {
  const auditPath = path.join(HOME, ".config", "jarvis-ai-assistant", "logs", "audit.jsonl");
  const errPath = path.join(HOME, ".config", "jarvis-ai-assistant", "logs", "jarvis-errors.jsonl");
  const jarvisStartBin = path.join(HOME, ".local", "bin", "jarvis-start");
  const jarvisAliasBin = path.join(HOME, ".local", "bin", "jarvis");
  const autostartDesktop = path.join(HOME, ".config", "autostart", "jarvis.desktop");

  const [postgresOpen, ollamaOpen, forgeOpen] = await Promise.all([
    checkTcpPort("127.0.0.1", 5432),
    checkTcpPort("127.0.0.1", 11434),
    checkTcpPort("127.0.0.1", 3220),
  ]);

  let autostartExec = null;
  try {
    const raw = fs.readFileSync(autostartDesktop, "utf8");
    const m = /^Exec=(.+)$/m.exec(raw);
    autostartExec = m ? m[1].trim() : null;
  } catch {
    autostartExec = null;
  }

  let jarvisBinTarget = null;
  try {
    if (fs.existsSync(jarvisAliasBin)) {
      const st = fs.lstatSync(jarvisAliasBin);
      jarvisBinTarget = st.isSymbolicLink() ? fs.readlinkSync(jarvisAliasBin) : "regular-file";
    }
  } catch {
    jarvisBinTarget = null;
  }

  const appTsx = path.join(latestRoot, "src", "App.tsx");
  let rawLazyCount = 0;
  try {
    const src = fs.readFileSync(appTsx, "utf8");
    const matches = src.match(/\blazy\s*\(\s*\(\s*\)\s*=>\s*import\(/g);
    rawLazyCount = matches ? matches.length : 0;
  } catch {
    rawLazyCount = -1;
  }

  return {
    generatedAt: new Date().toISOString(),
    latestRoot,
    privacyGuarantee: "ONLY aggregate counts, tool names, statuses, error classes, file sizes and module names.",
    audit: analyzeAuditLog(auditPath),
    errors: analyzeErrorLog(errPath),
    copies: inventoryCopies(latestRoot),
    configDirs: inventoryConfigs(),
    memoryStores: inventoryMemoryStores(latestRoot),
    launchers: {
      jarvisStartExists: fs.existsSync(jarvisStartBin),
      jarvisBinExists: fs.existsSync(jarvisAliasBin),
      jarvisBinTarget,
      openJarvisCollision: Boolean(jarvisBinTarget && jarvisBinTarget.includes("openjarvis")),
      autostartExec,
    },
    services: { postgresOpen, ollamaOpen, forgeOpen },
    codeChecks: {
      appTsxRawLazyCount: rawLazyCount,
    },
  };
}

async function main() {
  const asJson = process.argv.includes("--json");
  const report = await runKingdomDiagnostics();
  if (asJson) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return;
  }
  const lines = [
    "=== MAPA KRÓLESTWA — DIAGNOSTYKA ZAGREGOWANA (0 treści prywatnych) ===",
    `Audit: ${report.audit.total} akcji, ${report.audit.uniqueTools} narzędzi (${report.audit.range.first || "?"} .. ${report.audit.range.last || "?"})`,
    `Statusy: ${JSON.stringify(report.audit.statuses)}`,
    `Błędy: ${report.errors.lines} linii (${report.errors.badLines} uszkodzonych)`,
    ...report.errors.patterns.map((p) => `  - ${p.labelPl}: ${p.count} (ostatnio: ${p.lastSeenAt || "brak"})`),
    `Kopie kodu: ${report.copies.filter((c) => c.exists).length}/${report.copies.length}`,
    `Foldery ~/.config/*jarvis*: ${report.configDirs.length}`,
    `Usługi: Postgres=${report.services.postgresOpen} Ollama=${report.services.ollamaOpen} Forge=${report.services.forgeOpen}`,
    `Kolizja ~/.local/bin/jarvis (OpenJarvis): ${report.launchers.openJarvisCollision} (${report.launchers.jarvisBinTarget || "brak"})`,
    `Autostart Exec: ${report.launchers.autostartExec || "brak"}`,
    `Surowe lazy() w src/App.tsx: ${report.codeChecks.appTsxRawLazyCount}`,
  ];
  process.stdout.write(lines.join("\n") + "\n");
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  void main();
}
